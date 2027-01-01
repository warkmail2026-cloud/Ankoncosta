import { FreeChatTransport, NearbyMessagePacket, NearbyPeerRecord } from '../types';
import {
  decryptLocalJson,
  encryptLocalJson,
  isEncryptedLocalEnvelope,
} from './nearbyCryptoService';

export interface AndroidPermissionStatus {
  granted: boolean;
  permissions: string[];
  platform: 'native-android' | 'web-browser';
  message: string;
}

export interface NativeTransportState {
  bluetoothAvailable: boolean;
  bluetoothEnabled: boolean;
  wifiDirectAvailable: boolean;
  permissionsGranted: boolean;
  discoveryActive: boolean;
  connectedPeersCount: number;
  batteryOptimizationIgnored: boolean;
}

export interface NativeConnectionRequestPayload {
  requestId: string;
  peerId: string;
  senderUid: string;
  senderName: string;
  transport: string;
  ecdhPublicKeyJwk?: JsonWebKey;
  fingerprint?: string;
}

export interface NexusNativeNearbyBridge {
  isSupported?: () => boolean;
  hasPermissions?: () => boolean;
  requestPermissions?: () => Promise<AndroidPermissionStatus | boolean | string>;
  getTransportState?: () => string;
  requestIgnoreBatteryOptimizations?: () => boolean;
  startDiscovery?: (selfUid: string, selfName: string) => Promise<void> | void;
  stopDiscovery?: () => Promise<void> | void;
  connectToPeer?: (peerId: string, transport: string, handshakeJson: string) => boolean;
  respondConnectionRequest?: (peerId: string, accepted: boolean, handshakeJson: string) => boolean;
  disconnectPeer?: (peerId: string) => void;
  sendPacket?: (packetJson: string) => Promise<boolean> | boolean;
  getDiscoveredPeers?: () => string;
}

declare global {
  interface Window {
    NexusNativeNearby?: NexusNativeNearbyBridge;
    __nexusOnNativePeerDiscovered?: (payload: string | NearbyPeerRecord) => void;
    __nexusOnNativePacketReceived?: (payload: string | NearbyMessagePacket) => void;
    __nexusOnNativeConnectionRequest?: (payload: string | NativeConnectionRequestPayload) => void;
    __nexusOnNativeConnectionState?: (
      payload:
        | string
        | {
            peerId: string;
            connectionState: NearbyPeerRecord['connectionState'];
            consentStatus?: NearbyPeerRecord['consentStatus'];
            ecdhPublicKeyJwk?: JsonWebKey;
          }
    ) => void;
    __nexusOnNativeError?: (payload: string | { source: string; code: string; message: string }) => void;
  }
}

export const ANDROID_NEARBY_PERMISSIONS = [
  'android.permission.BLUETOOTH_SCAN',
  'android.permission.BLUETOOTH_CONNECT',
  'android.permission.BLUETOOTH_ADVERTISE',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.NEARBY_WIFI_DEVICES',
  'android.permission.ACCESS_WIFI_STATE',
  'android.permission.CHANGE_WIFI_STATE',
] as const;

export interface NearbyCapabilityReport {
  nativeAndroidBridge: boolean;
  webBluetooth: boolean;
  webrtcP2P: boolean;
  broadcastChannel: boolean;
  secureContext: boolean;
  wifiDirectDirectApi: boolean;
  matrix: Array<{
    id: string;
    label: string;
    availableHere: boolean;
    runtime: 'Web Browser' | 'Native Android Wrapper';
    detail: string;
  }>;
}

export function isNativeBridgeAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = window.NexusNativeNearby;
  if (!bridge) return false;
  if (typeof bridge.isSupported === 'function') {
    try {
      return Boolean(bridge.isSupported());
    } catch {
      return false;
    }
  }
  return typeof bridge.startDiscovery === 'function';
}

export function getNativeTransportState(): NativeTransportState | null {
  if (!isNativeBridgeAvailable() || !window.NexusNativeNearby?.getTransportState) {
    return null;
  }
  try {
    const raw = window.NexusNativeNearby.getTransportState();
    return JSON.parse(raw) as NativeTransportState;
  } catch {
    return null;
  }
}

export function requestAndroidBatteryExemption(): boolean {
  if (!isNativeBridgeAvailable() || !window.NexusNativeNearby?.requestIgnoreBatteryOptimizations) {
    return false;
  }
  try {
    return Boolean(window.NexusNativeNearby.requestIgnoreBatteryOptimizations());
  } catch {
    return false;
  }
}

export function detectNearbyCapabilities(): NearbyCapabilityReport {
  const hasWindow = typeof window !== 'undefined';
  const hasNav = typeof navigator !== 'undefined';
  const secureContext = hasWindow ? Boolean(window.isSecureContext) : false;
  const nativeAndroidBridge = isNativeBridgeAvailable();
  const webBluetooth = Boolean(
    hasNav &&
      'bluetooth' in navigator &&
      typeof (navigator as Navigator & { bluetooth?: { requestDevice?: unknown } }).bluetooth
        ?.requestDevice === 'function'
  );
  const webrtcP2P = Boolean(hasWindow && typeof window.RTCPeerConnection === 'function');
  const broadcastChannel = Boolean(hasWindow && typeof window.BroadcastChannel === 'function');

  return {
    nativeAndroidBridge,
    webBluetooth,
    webrtcP2P,
    broadcastChannel,
    secureContext,
    wifiDirectDirectApi: nativeAndroidBridge,
    matrix: [
      {
        id: 'web_webrtc',
        label: 'Offline Local WebRTC P2P',
        availableHere: webrtcP2P,
        runtime: 'Web Browser',
        detail: webrtcP2P
          ? 'Available: E2EE browser-to-browser DataChannel over same Wi-Fi/hotspot without internet.'
          : 'RTCPeerConnection is unavailable in this browser.',
      },
      {
        id: 'web_ble',
        label: 'Web Bluetooth GATT Scan',
        availableHere: webBluetooth && secureContext,
        runtime: 'Web Browser',
        detail:
          webBluetooth && secureContext
            ? 'Available on supported Chromium browsers over HTTPS to inspect nearby BLE GATT devices.'
            : 'Requires Chrome/Edge/Android WebView over HTTPS. Standard Safari/Firefox do not expose Web Bluetooth.',
      },
      {
        id: 'native_wifi_direct',
        label: 'Wi-Fi Direct (WifiP2pManager)',
        availableHere: nativeAndroidBridge,
        runtime: 'Native Android Wrapper',
        detail: nativeAndroidBridge
          ? 'Connected to native Android WifiP2pManager & TCP socket bridge.'
          : 'Requires native Android APK bridge (NexusNativeNearby). Standard web browsers cannot access Wi-Fi Direct.',
      },
      {
        id: 'native_ble_mesh',
        label: 'Bluetooth RFCOMM & Android Nearby',
        availableHere: nativeAndroidBridge,
        runtime: 'Native Android Wrapper',
        detail: nativeAndroidBridge
          ? 'Connected to native Android Bluetooth RFCOMM bridge.'
          : 'Requires native Android APK permissions (BLUETOOTH_SCAN, BLUETOOTH_CONNECT, NEARBY_WIFI_DEVICES).',
      },
    ],
  };
}

export async function requestAndroidNearbyPermissions(): Promise<AndroidPermissionStatus> {
  if (!isNativeBridgeAvailable() || !window.NexusNativeNearby) {
    return {
      granted: false,
      permissions: [...ANDROID_NEARBY_PERMISSIONS],
      platform: 'web-browser',
      message:
        'Running in a standard web browser. Native Android runtime permissions (BLUETOOTH_SCAN, BLUETOOTH_CONNECT, NEARBY_WIFI_DEVICES, ACCESS_FINE_LOCATION) only prompt inside the Android APK.',
    };
  }

  try {
    if (typeof window.NexusNativeNearby.requestPermissions === 'function') {
      const res = await window.NexusNativeNearby.requestPermissions();
      if (typeof res === 'string') {
        try {
          return JSON.parse(res) as AndroidPermissionStatus;
        } catch {
          return {
            granted: false,
            permissions: [...ANDROID_NEARBY_PERMISSIONS],
            platform: 'native-android',
            message: res,
          };
        }
      }
      if (typeof res === 'boolean') {
        return {
          granted: res,
          permissions: [...ANDROID_NEARBY_PERMISSIONS],
          platform: 'native-android',
          message: res
            ? 'Android Nearby & Bluetooth permissions granted.'
            : 'Android permissions were denied by user.',
        };
      }
      return res;
    }
    const already = Boolean(window.NexusNativeNearby.hasPermissions?.());
    return {
      granted: already,
      permissions: [...ANDROID_NEARBY_PERMISSIONS],
      platform: 'native-android',
      message: already
        ? 'Android Nearby permissions are active.'
        : 'Native bridge does not expose requestPermissions().',
    };
  } catch (err) {
    return {
      granted: false,
      permissions: [...ANDROID_NEARBY_PERMISSIONS],
      platform: 'native-android',
      message: err instanceof Error ? err.message : 'Failed to request Android permissions.',
    };
  }
}

export async function scanWebBluetoothPeer(): Promise<{
  peer: NearbyPeerRecord;
  gattConnected: boolean;
  serviceNote: string;
}> {
  if (typeof navigator === 'undefined' || !('bluetooth' in navigator)) {
    throw new Error(
      'Web Bluetooth is not supported on this browser/OS. Use Chrome/Edge over HTTPS or the Native Android app.'
    );
  }
  const ble = (
    navigator as Navigator & {
      bluetooth: {
        requestDevice: (opts: {
          acceptAllDevices?: boolean;
          optionalServices?: string[];
        }) => Promise<{
          id: string;
          name?: string;
          gatt?: { connected: boolean; connect: () => Promise<unknown> };
        }>;
      };
    }
  ).bluetooth;

  const device = await ble.requestDevice({
    acceptAllDevices: true,
    optionalServices: [
      'battery_service',
      'device_information',
      '0000ffe0-0000-1000-8000-00805f9b34fb',
    ],
  });

  let gattConnected = false;
  let serviceNote = 'Paired via Web Bluetooth discovery';
  if (device.gatt) {
    try {
      await device.gatt.connect();
      gattConnected = Boolean(device.gatt.connected);
      serviceNote = gattConnected
        ? 'BLE GATT session connected (peripheral services active)'
        : 'Device selected; peripheral refused GATT connection';
    } catch {
      serviceNote =
        'Device discovered via Bluetooth picker; peer does not advertise a custom Nexus BLE GATT service.';
    }
  }

  return {
    peer: {
      peerId: `ble_${device.id || Date.now().toString(36)}`,
      name: device.name?.trim() || 'Bluetooth Device',
      transport: 'web_bluetooth',
      connected: gattConnected,
      connectionState: gattConnected ? 'connected' : 'discovered',
      consentStatus: gattConnected ? 'accepted' : undefined,
      lastSeenMs: Date.now(),
      note: serviceNote,
    },
    gattConnected,
    serviceNote,
  };
}

export async function startNativeNearbyDiscovery(
  selfUid: string,
  selfName: string
): Promise<boolean> {
  if (!isNativeBridgeAvailable() || !window.NexusNativeNearby?.startDiscovery) {
    return false;
  }
  await window.NexusNativeNearby.startDiscovery(selfUid, selfName);
  return true;
}

export async function stopNativeNearbyDiscovery(): Promise<void> {
  if (isNativeBridgeAvailable() && window.NexusNativeNearby?.stopDiscovery) {
    await window.NexusNativeNearby.stopDiscovery();
  }
}

export function connectNativePeer(
  peerId: string,
  transport: string,
  handshake: {
    requestId: string;
    senderUid: string;
    senderName: string;
    ecdhPublicKeyJwk: JsonWebKey;
    fingerprint: string;
  }
): boolean {
  if (!isNativeBridgeAvailable() || !window.NexusNativeNearby?.connectToPeer) {
    return false;
  }
  return Boolean(
    window.NexusNativeNearby.connectToPeer(
      peerId,
      transport,
      JSON.stringify({ kind: 'connect_request', ...handshake })
    )
  );
}

export function respondNativeConnectionRequest(
  peerId: string,
  accepted: boolean,
  handshake: {
    requestId: string;
    senderUid: string;
    senderName: string;
    ecdhPublicKeyJwk: JsonWebKey;
    fingerprint: string;
  }
): boolean {
  if (!isNativeBridgeAvailable() || !window.NexusNativeNearby?.respondConnectionRequest) {
    return false;
  }
  return Boolean(
    window.NexusNativeNearby.respondConnectionRequest(
      peerId,
      accepted,
      JSON.stringify({ kind: 'connect_response', accepted, ...handshake })
    )
  );
}

export function disconnectNativePeer(peerId: string): void {
  if (isNativeBridgeAvailable() && window.NexusNativeNearby?.disconnectPeer) {
    window.NexusNativeNearby.disconnectPeer(peerId);
  }
}

export async function sendNativeNearbyPacket(packet: NearbyMessagePacket): Promise<boolean> {
  if (!isNativeBridgeAvailable() || !window.NexusNativeNearby?.sendPacket) {
    return false;
  }
  const res = await window.NexusNativeNearby.sendPacket(JSON.stringify(packet));
  return Boolean(res);
}

export function subscribeNativeNearbyEvents(handlers: {
  onPeer: (peer: NearbyPeerRecord) => void;
  onPacket: (packet: NearbyMessagePacket) => void;
  onConnectionRequest?: (req: NativeConnectionRequestPayload) => void;
  onConnectionState?: (state: {
    peerId: string;
    connectionState: NearbyPeerRecord['connectionState'];
    consentStatus?: NearbyPeerRecord['consentStatus'];
    ecdhPublicKeyJwk?: JsonWebKey;
  }) => void;
  onError?: (err: { source: string; code: string; message: string }) => void;
}): () => void {
  if (typeof window === 'undefined') return () => {};
  const prevPeer = window.__nexusOnNativePeerDiscovered;
  const prevPacket = window.__nexusOnNativePacketReceived;
  const prevReq = window.__nexusOnNativeConnectionRequest;
  const prevState = window.__nexusOnNativeConnectionState;
  const prevErr = window.__nexusOnNativeError;

  window.__nexusOnNativePeerDiscovered = (payload) => {
    try {
      const parsed =
        typeof payload === 'string' ? (JSON.parse(payload) as NearbyPeerRecord) : payload;
      if (parsed && parsed.peerId) {
        handlers.onPeer(parsed);
      }
    } catch {
      // ignore malformed native payload
    }
  };

  window.__nexusOnNativePacketReceived = (payload) => {
    try {
      const parsed =
        typeof payload === 'string' ? (JSON.parse(payload) as NearbyMessagePacket) : payload;
      if (parsed && parsed.packetId) {
        handlers.onPacket(parsed);
      }
    } catch {
      // ignore malformed native payload
    }
  };

  window.__nexusOnNativeConnectionRequest = (payload) => {
    try {
      const parsed =
        typeof payload === 'string'
          ? (JSON.parse(payload) as NativeConnectionRequestPayload)
          : payload;
      if (parsed && parsed.peerId) {
        handlers.onConnectionRequest?.(parsed);
      }
    } catch {
      // ignore
    }
  };

  window.__nexusOnNativeConnectionState = (payload) => {
    try {
      const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
      if (parsed && parsed.peerId) {
        handlers.onConnectionState?.(parsed);
      }
    } catch {
      // ignore
    }
  };

  window.__nexusOnNativeError = (payload) => {
    try {
      const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
      if (parsed && parsed.message) {
        handlers.onError?.(parsed);
      }
    } catch {
      // ignore
    }
  };

  return () => {
    window.__nexusOnNativePeerDiscovered = prevPeer;
    window.__nexusOnNativePacketReceived = prevPacket;
    window.__nexusOnNativeConnectionRequest = prevReq;
    window.__nexusOnNativeConnectionState = prevState;
    window.__nexusOnNativeError = prevErr;
  };
}

// ============================================================
// PROTECTED NEARBY CACHE (AES-256-GCM Encrypted Envelope)
// ============================================================

export function loadNearbyLocalCache(uid: string): {
  peers: NearbyPeerRecord[];
  messages: NearbyMessagePacket[];
} {
  if (!uid || typeof localStorage === 'undefined') return { peers: [], messages: [] };
  try {
    const raw = localStorage.getItem(`nexus_nearby_cache_v1_${uid}`);
    if (!raw || isEncryptedLocalEnvelope(raw)) return { peers: [], messages: [] };
    const parsed = JSON.parse(raw) as {
      peers?: NearbyPeerRecord[];
      messages?: NearbyMessagePacket[];
    };
    return {
      peers: Array.isArray(parsed.peers) ? parsed.peers.slice(0, 30) : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages.slice(-80) : [],
    };
  } catch {
    return { peers: [], messages: [] };
  }
}

export async function hydrateEncryptedNearbyCache(uid: string): Promise<{
  peers: NearbyPeerRecord[];
  messages: NearbyMessagePacket[];
}> {
  if (!uid || typeof localStorage === 'undefined') return { peers: [], messages: [] };
  try {
    const raw = localStorage.getItem(`nexus_nearby_cache_v1_${uid}`);
    if (!raw) return { peers: [], messages: [] };
    const parsed = await decryptLocalJson<{
      peers?: NearbyPeerRecord[];
      messages?: NearbyMessagePacket[];
    }>(uid, raw);
    return {
      peers: Array.isArray(parsed?.peers) ? parsed.peers.slice(0, 30) : [],
      messages: Array.isArray(parsed?.messages) ? parsed.messages.slice(-80) : [],
    };
  } catch {
    return { peers: [], messages: [] };
  }
}

export function saveNearbyLocalCache(
  uid: string,
  peers: NearbyPeerRecord[],
  messages: NearbyMessagePacket[]
): void {
  if (!uid || typeof localStorage === 'undefined') return;
  const slimPayload = {
    peers: peers.slice(0, 30),
    messages: messages.slice(-80),
  };
  void encryptLocalJson(uid, slimPayload)
    .then((sealed) => {
      try {
        localStorage.setItem(`nexus_nearby_cache_v1_${uid}`, sealed);
      } catch {
        // ignore quota errors
      }
    })
    .catch(() => {
      // ignore encryption failure
    });
}

// ============================================================
// LOCAL-ONLY WEBRTC P2P DATACHANNEL (E2EE + CONSENT)
// ============================================================

export interface LocalWebRtcSession {
  pc: RTCPeerConnection;
  channel: RTCDataChannel | null;
  sendRaw: (payload: unknown) => boolean;
  sendText: (packet: NearbyMessagePacket) => boolean;
  close: () => void;
}

function encodeSignalPayload(desc: RTCSessionDescriptionInit): string {
  const json = JSON.stringify({ type: desc.type, sdp: desc.sdp });
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function decodeSignalPayload(code: string): RTCSessionDescriptionInit {
  const clean = code.trim();
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  const json = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(json) as RTCSessionDescriptionInit;
  if (!parsed || !parsed.type || !parsed.sdp) {
    throw new Error('Invalid pairing code.');
  }
  return parsed;
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 2500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    }, timeoutMs);
    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

export async function createLocalOfferPairing(handlers: {
  onOpen: () => void;
  onClose: () => void;
  onMessage: (packet: NearbyMessagePacket) => void;
  onHandshake?: (payload: {
    kind: 'key_exchange';
    senderUid: string;
    senderName: string;
    ecdhPublicKeyJwk: JsonWebKey;
    fingerprint: string;
  }) => void;
  onAck?: (packetId: string) => void;
  onError?: (reason: string) => void;
}): Promise<{ session: LocalWebRtcSession; offerCode: string }> {
  const pc = new RTCPeerConnection({ iceServers: [] });
  const channel = pc.createDataChannel('nexus-free-nearby', { ordered: true });

  channel.onopen = () => handlers.onOpen();
  channel.onclose = () => handlers.onClose();
  channel.onerror = () => handlers.onError?.('WebRTC data channel error.');
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
      handlers.onClose();
    }
  };
  channel.onmessage = (ev) => {
    try {
      const parsed = JSON.parse(String(ev.data)) as
        | { kind: 'ack'; packetId: string }
        | {
            kind: 'key_exchange';
            senderUid: string;
            senderName: string;
            ecdhPublicKeyJwk: JsonWebKey;
            fingerprint: string;
          }
        | NearbyMessagePacket;
      if ('kind' in parsed && parsed.kind === 'ack' && parsed.packetId) {
        handlers.onAck?.(parsed.packetId);
        return;
      }
      if ('kind' in parsed && parsed.kind === 'key_exchange') {
        handlers.onHandshake?.(parsed);
        return;
      }
      const packet = parsed as NearbyMessagePacket;
      if (packet && packet.packetId) {
        handlers.onMessage(packet);
        if (channel.readyState === 'open') {
          channel.send(JSON.stringify({ kind: 'ack', packetId: packet.packetId }));
        }
      }
    } catch {
      // ignore invalid packet
    }
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitForIceGathering(pc);

  const localDesc = pc.localDescription || offer;
  const offerCode = encodeSignalPayload({
    type: localDesc.type,
    sdp: localDesc.sdp,
  });

  const session: LocalWebRtcSession = {
    pc,
    channel,
    sendRaw: (payload) => {
      if (channel.readyState !== 'open') return false;
      channel.send(JSON.stringify(payload));
      return true;
    },
    sendText: (packet) => {
      if (channel.readyState !== 'open') return false;
      channel.send(JSON.stringify(packet));
      return true;
    },
    close: () => {
      try {
        channel.close();
      } catch {
        // ignore
      }
      try {
        pc.close();
      } catch {
        // ignore
      }
    },
  };

  return { session, offerCode };
}

export async function completeLocalAnswerPairing(
  session: LocalWebRtcSession,
  answerCode: string
): Promise<void> {
  const answerDesc = decodeSignalPayload(answerCode);
  await session.pc.setRemoteDescription(new RTCSessionDescription(answerDesc));
}

export async function acceptLocalOfferAndCreateAnswer(
  offerCode: string,
  handlers: {
    onOpen: () => void;
    onClose: () => void;
    onMessage: (packet: NearbyMessagePacket) => void;
    onHandshake?: (payload: {
      kind: 'key_exchange';
      senderUid: string;
      senderName: string;
      ecdhPublicKeyJwk: JsonWebKey;
      fingerprint: string;
    }) => void;
    onAck?: (packetId: string) => void;
    onError?: (reason: string) => void;
  }
): Promise<{ session: LocalWebRtcSession; answerCode: string }> {
  const offerDesc = decodeSignalPayload(offerCode);
  const pc = new RTCPeerConnection({ iceServers: [] });

  let activeChannel: RTCDataChannel | null = null;
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
      handlers.onClose();
    }
  };
  pc.ondatachannel = (ev) => {
    activeChannel = ev.channel;
    session.channel = ev.channel;
    ev.channel.onopen = () => handlers.onOpen();
    ev.channel.onclose = () => handlers.onClose();
    ev.channel.onerror = () => handlers.onError?.('WebRTC data channel error.');
    ev.channel.onmessage = (msgEv) => {
      try {
        const parsed = JSON.parse(String(msgEv.data)) as
          | { kind: 'ack'; packetId: string }
          | {
              kind: 'key_exchange';
              senderUid: string;
              senderName: string;
              ecdhPublicKeyJwk: JsonWebKey;
              fingerprint: string;
            }
          | NearbyMessagePacket;
        if ('kind' in parsed && parsed.kind === 'ack' && parsed.packetId) {
          handlers.onAck?.(parsed.packetId);
          return;
        }
        if ('kind' in parsed && parsed.kind === 'key_exchange') {
          handlers.onHandshake?.(parsed);
          return;
        }
        const packet = parsed as NearbyMessagePacket;
        if (packet && packet.packetId) {
          handlers.onMessage(packet);
          if (ev.channel.readyState === 'open') {
            ev.channel.send(JSON.stringify({ kind: 'ack', packetId: packet.packetId }));
          }
        }
      } catch {
        // ignore invalid packet
      }
    };
  };

  const session: LocalWebRtcSession = {
    pc,
    channel: null,
    sendRaw: (payload) => {
      if (!activeChannel || activeChannel.readyState !== 'open') return false;
      activeChannel.send(JSON.stringify(payload));
      return true;
    },
    sendText: (packet) => {
      if (!activeChannel || activeChannel.readyState !== 'open') return false;
      activeChannel.send(JSON.stringify(packet));
      return true;
    },
    close: () => {
      try {
        activeChannel?.close();
      } catch {
        // ignore
      }
      try {
        pc.close();
      } catch {
        // ignore
      }
    },
  };

  await pc.setRemoteDescription(new RTCSessionDescription(offerDesc));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await waitForIceGathering(pc);

  const localDesc = pc.localDescription || answer;
  const answerCode = encodeSignalPayload({
    type: localDesc.type,
    sdp: localDesc.sdp,
  });

  return { session, answerCode };
}

// ============================================================
// LOCAL BROADCASTCHANNEL BUS (Consent + ECDH + Disconnect/Reconnect)
// ============================================================

const LOCAL_BC_NAME = 'nexus_free_chat_local_v1';

export type LocalBusEvent =
  | {
      kind: 'presence';
      peerId: string;
      name: string;
      ts: number;
      ecdhPublicKeyJwk?: JsonWebKey;
      fingerprint?: string;
    }
  | {
      kind: 'connect_request';
      requestId: string;
      fromUid: string;
      fromName: string;
      targetUid: string;
      ecdhPublicKeyJwk?: JsonWebKey;
      fingerprint?: string;
    }
  | {
      kind: 'connect_response';
      requestId: string;
      fromUid: string;
      fromName: string;
      targetUid: string;
      accepted: boolean;
      ecdhPublicKeyJwk?: JsonWebKey;
      fingerprint?: string;
    }
  | { kind: 'disconnect'; fromUid: string; targetUid: string }
  | { kind: 'packet'; packet: NearbyMessagePacket; transport: FreeChatTransport }
  | { kind: 'ack'; packetId: string; senderUid: string };

export function openLocalNearbyChannel(
  selfUid: string,
  selfName: string,
  handlers: {
    onPeer: (peer: NearbyPeerRecord) => void;
    onConnectionRequest: (req: NativeConnectionRequestPayload) => void;
    onConnectionResponse: (res: {
      peerId: string;
      accepted: boolean;
      ecdhPublicKeyJwk?: JsonWebKey;
      fingerprint?: string;
    }) => void;
    onPeerDisconnected: (peerId: string) => void;
    onPacket: (packet: NearbyMessagePacket) => void;
    onAck?: (packetId: string) => void;
  }
): {
  announce: (cryptoInfo?: { ecdhPublicKeyJwk: JsonWebKey; fingerprint: string }) => void;
  sendConnectRequest: (params: {
    targetUid: string;
    requestId: string;
    ecdhPublicKeyJwk?: JsonWebKey;
    fingerprint?: string;
  }) => boolean;
  sendConnectResponse: (params: {
    targetUid: string;
    requestId: string;
    accepted: boolean;
    ecdhPublicKeyJwk?: JsonWebKey;
    fingerprint?: string;
  }) => boolean;
  sendDisconnect: (targetUid: string) => void;
  sendPacket: (packet: NearbyMessagePacket) => boolean;
  close: () => void;
} {
  if (typeof window === 'undefined' || typeof window.BroadcastChannel !== 'function') {
    return {
      announce: () => {},
      sendConnectRequest: () => false,
      sendConnectResponse: () => false,
      sendDisconnect: () => {},
      sendPacket: () => false,
      close: () => {},
    };
  }

  const bc = new BroadcastChannel(LOCAL_BC_NAME);
  bc.onmessage = (ev) => {
    const data = ev.data as LocalBusEvent | undefined;
    if (!data) return;
    if (data.kind === 'presence' && data.peerId !== selfUid) {
      handlers.onPeer({
        peerId: data.peerId,
        nexusUid: data.peerId,
        name: data.name || 'Local Peer',
        transport: 'broadcast_local',
        connected: false,
        connectionState: 'discovered',
        ecdhPublicKeyJwk: data.ecdhPublicKeyJwk,
        fingerprint: data.fingerprint,
        lastSeenMs: data.ts || Date.now(),
        note: 'Discovered on local device · Tap Connect with permission',
      });
    } else if (data.kind === 'connect_request' && data.targetUid === selfUid) {
      handlers.onConnectionRequest({
        requestId: data.requestId,
        peerId: data.fromUid,
        senderUid: data.fromUid,
        senderName: data.fromName || 'Nearby User',
        transport: 'broadcast_local',
        ecdhPublicKeyJwk: data.ecdhPublicKeyJwk,
        fingerprint: data.fingerprint,
      });
    } else if (data.kind === 'connect_response' && data.targetUid === selfUid) {
      handlers.onConnectionResponse({
        peerId: data.fromUid,
        accepted: data.accepted,
        ecdhPublicKeyJwk: data.ecdhPublicKeyJwk,
        fingerprint: data.fingerprint,
      });
    } else if (data.kind === 'disconnect' && data.targetUid === selfUid) {
      handlers.onPeerDisconnected(data.fromUid);
    } else if (data.kind === 'packet' && data.packet.senderUid !== selfUid) {
      handlers.onPacket({
        ...data.packet,
        direction: 'in',
        status: 'delivered',
      });
      try {
        bc.postMessage({ kind: 'ack', packetId: data.packet.packetId, senderUid: selfUid });
      } catch {
        // ignore
      }
    } else if (data.kind === 'ack' && data.senderUid !== selfUid) {
      handlers.onAck?.(data.packetId);
    }
  };

  return {
    announce: (cryptoInfo) => {
      try {
        bc.postMessage({
          kind: 'presence',
          peerId: selfUid,
          name: selfName,
          ts: Date.now(),
          ecdhPublicKeyJwk: cryptoInfo?.ecdhPublicKeyJwk,
          fingerprint: cryptoInfo?.fingerprint,
        } satisfies LocalBusEvent);
      } catch {
        // ignore
      }
    },
    sendConnectRequest: ({ targetUid, requestId, ecdhPublicKeyJwk, fingerprint }) => {
      try {
        bc.postMessage({
          kind: 'connect_request',
          requestId,
          fromUid: selfUid,
          fromName: selfName,
          targetUid,
          ecdhPublicKeyJwk,
          fingerprint,
        } satisfies LocalBusEvent);
        return true;
      } catch {
        return false;
      }
    },
    sendConnectResponse: ({ targetUid, requestId, accepted, ecdhPublicKeyJwk, fingerprint }) => {
      try {
        bc.postMessage({
          kind: 'connect_response',
          requestId,
          fromUid: selfUid,
          fromName: selfName,
          targetUid,
          accepted,
          ecdhPublicKeyJwk,
          fingerprint,
        } satisfies LocalBusEvent);
        return true;
      } catch {
        return false;
      }
    },
    sendDisconnect: (targetUid) => {
      try {
        bc.postMessage({
          kind: 'disconnect',
          fromUid: selfUid,
          targetUid,
        } satisfies LocalBusEvent);
      } catch {
        // ignore
      }
    },
    sendPacket: (packet) => {
      try {
        bc.postMessage({
          kind: 'packet',
          packet,
          transport: 'nearby_webrtc',
        } satisfies LocalBusEvent);
        return true;
      } catch {
        return false;
      }
    },
    close: () => bc.close(),
  };
}
