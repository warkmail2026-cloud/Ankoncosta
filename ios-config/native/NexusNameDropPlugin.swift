import Foundation
import Capacitor
import CoreNFC
import MultipeerConnectivity
import UIKit

/**
 * NEXUS NAME DROP PRO — Native iOS Capacitor Plugin
 * Provides platform-approved iOS proximity & sharing capabilities:
 * - MultipeerConnectivity (`MCNearbyServiceAdvertiser` + `MCNearbyServiceBrowser`) exchanging ONLY opaque 6-char session short codes (zero PII)
 * - CoreNFC (`NFCNDEFReaderSession`) when NDEF reading is supported on iPhone hardware
 * - Native Taptic/Haptic Engine feedback (`UIImpactFeedbackGenerator`, `UINotificationFeedbackGenerator`)
 * Note: Cross-platform iPhone <-> Android pairing automatically pairs via QR / Ephemeral HTTPS Link / 6-char Code.
 */
@objc(NexusNameDropPlugin)
public class NexusNameDropPlugin: CAPPlugin, MCNearbyServiceAdvertiserDelegate, MCNearbyServiceBrowserDelegate, MCSessionDelegate, NFCNDEFReaderSessionDelegate {
    private let serviceType = "nexus-nd"
    private var peerID: MCPeerID?
    private var mcSession: MCSession?
    private var advertiser: MCNearbyServiceAdvertiser?
    private var browser: MCNearbyServiceBrowser?
    private var nfcSession: NFCNDEFReaderSession?
    private var activeShortCode: String = ""

    @objc func getCapabilities(_ call: CAPPluginCall) {
        let nfcAvailable: Bool
        if #available(iOS 13.0, *) {
            nfcAvailable = NFCNDEFReaderSession.readingAvailable
        } else {
            nfcAvailable = false
        }
        call.resolve([
            "platform": "ios_native",
            "nfcHardware": nfcAvailable,
            "nfcEnabled": nfcAvailable,
            "multipeerSupported": true,
            "crossPlatformMethod": "qr_or_link"
        ])
    }

    @objc func triggerHaptic(_ call: CAPPluginCall) {
        let style = call.getString("style") ?? "medium"
        DispatchQueue.main.async {
            if style == "success" {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } else if style == "error" {
                UINotificationFeedbackGenerator().notificationOccurred(.error)
            } else {
                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            }
            call.resolve()
        }
    }

    @objc func startNearbyDiscovery(_ call: CAPPluginCall) {
        let code = (call.getString("shortCode") ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        stopDiscoveryInternal()
        activeShortCode = code

        let localPeer = MCPeerID(displayName: UIDevice.current.name)
        peerID = localPeer
        let session = MCSession(peer: localPeer, securityIdentity: nil, encryptionPreference: .required)
        session.delegate = self
        mcSession = session

        let discoveryInfo: [String: String]? = code.isEmpty ? nil : ["sc": code]
        let adv = MCNearbyServiceAdvertiser(peer: localPeer, discoveryInfo: discoveryInfo, serviceType: serviceType)
        adv.delegate = self
        adv.startAdvertisingPeer()
        advertiser = adv

        let br = MCNearbyServiceBrowser(peer: localPeer, serviceType: serviceType)
        br.delegate = self
        br.startBrowsingForPeers()
        browser = br

        call.resolve(["started": true])
    }

    @objc func stopNearbyDiscovery(_ call: CAPPluginCall) {
        stopDiscoveryInternal()
        call.resolve(["stopped": true])
    }

    @objc func startNfcScan(_ call: CAPPluginCall) {
        guard #available(iOS 13.0, *), NFCNDEFReaderSession.readingAvailable else {
            call.reject("NFC reading is not supported on this iPhone.")
            return
        }
        DispatchQueue.main.async {
            self.nfcSession?.invalidate()
            let session = NFCNDEFReaderSession(delegate: self, queue: nil, invalidateAfterFirstRead: true)
            session.alertMessage = "Hold your iPhone near a NEXUS NameDrop NFC tag or device."
            session.begin()
            self.nfcSession = session
            call.resolve(["started": true])
        }
    }

    private func stopDiscoveryInternal() {
        advertiser?.stopAdvertisingPeer()
        advertiser = nil
        browser?.stopBrowsingForPeers()
        browser = nil
        mcSession?.disconnect()
        mcSession = nil
        activeShortCode = ""
    }

    private func emitToWeb(eventName: String, detail: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: detail),
              let json = String(data: data, encoding: .utf8) else { return }
        DispatchQueue.main.async {
            self.bridge?.eval(js: "window.dispatchEvent(new CustomEvent('\(eventName)', { detail: \(json) }));")
        }
    }

    public func browser(_ browser: MCNearbyServiceBrowser, foundPeer peerID: MCPeerID, withDiscoveryInfo info: [String : String]?) {
        guard let code = info?["sc"], !code.isEmpty, code != activeShortCode else { return }
        emitToWeb(eventName: "nexus-namedrop-ble-peer", detail: [
            "shortCode": code,
            "transport": "nearby_ble"
        ])
    }

    public func browser(_ browser: MCNearbyServiceBrowser, lostPeer peerID: MCPeerID) {}
    public func advertiser(_ advertiser: MCNearbyServiceAdvertiser, didReceiveInvitationFromPeer peerID: MCPeerID, withContext context: Data?, invitationHandler: @escaping (Bool, MCSession?) -> Void) {
        invitationHandler(false, nil)
    }
    public func session(_ session: MCSession, peer peerID: MCPeerID, didChange state: MCSessionState) {}
    public func session(_ session: MCSession, didReceive data: Data, fromPeer peerID: MCPeerID) {}
    public func session(_ session: MCSession, didReceive stream: InputStream, withName streamName: String, fromPeer peerID: MCPeerID) {}
    public func session(_ session: MCSession, didStartReceivingResourceWithName resourceName: String, fromPeer peerID: MCPeerID, with progress: Progress) {}
    public func session(_ session: MCSession, didFinishReceivingResourceWithName resourceName: String, fromPeer peerID: MCPeerID, at localURL: URL?, withError error: Error?) {}

    public func readerSession(_ session: NFCNDEFReaderSession, didInvalidateWithError error: Error) {
        nfcSession = nil
    }

    public func readerSession(_ session: NFCNDEFReaderSession, didDetectNDEFs messages: [NFCNDEFMessage]) {
        for message in messages {
            for record in message.records {
                if let url = record.wellKnownTypeURIPayload()?.absoluteString,
                   url.contains("nxnd=") || url.hasPrefix("nexus-namedrop://") {
                    emitToWeb(eventName: "nexus-namedrop-nfc-token", detail: [
                        "raw": url,
                        "transport": "nfc"
                    ])
                    return
                }
            }
        }
    }
}
