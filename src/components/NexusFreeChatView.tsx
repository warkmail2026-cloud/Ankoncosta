import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BatteryCharging,
  Bluetooth,
  Check,
  CheckCheck,
  Clock,
  CloudUpload,
  Copy,
  Gauge,
  Globe2,
  Loader2,
  Lock,
  MessageSquarePlus,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unplug,
  UserPlus,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import {
  FREE_CHAT_EXPIRED_MESSAGE,
  AppSettings,
  FreeChatGlobalConfig,
  FreeChatMessageRecord,
  FreeChatPendingItem,
  FreeChatThreadDoc,
  NearbyMessagePacket,
  NearbyPeerRecord,
  PublicUserRecord,
  UserProfile,
} from '../types';
import {
  computePayloadBytes,
  enqueueFreeChatPending,
  flushFreeChatPending,
  FreeChatQuotaError,
  generateClientMsgId,
  getCachedFreeChatThreads,
  getFreeChatPending,
  getFreeChatThreadId,
  hydrateCachedFreeChatThreadsEncrypted,
  hydrateFreeChatPendingEncrypted,
  lookupFreeChatPeer,
  markFreeChatMessagesRead,
  removeFreeChatPending,
  reportFreeChatSystemError,
  reportNearbyDeviceTelemetry,
  sendFreeChatMessage,
  subscribeFreeChatMessages,
  subscribeFreeChatThreads,
  syncNearbyPacketToFirebase,
} from '../services/freeChatService';
import {
  acceptLocalOfferAndCreateAnswer,
  ANDROID_NEARBY_PERMISSIONS,
  completeLocalAnswerPairing,
  connectNativePeer,
  createLocalOfferPairing,
  detectNearbyCapabilities,
  disconnectNativePeer,
  getNativeTransportState,
  hydrateEncryptedNearbyCache,
  loadNearbyLocalCache,
  LocalWebRtcSession,
  NativeConnectionRequestPayload,
  NativeTransportState,
  openLocalNearbyChannel,
  requestAndroidBatteryExemption,
  requestAndroidNearbyPermissions,
  respondNativeConnectionRequest,
  saveNearbyLocalCache,
  scanWebBluetoothPeer,
  sendNativeNearbyPacket,
  startNativeNearbyDiscovery,
  stopNativeNearbyDiscovery,
  subscribeNativeNearbyEvents,
} from '../services/nativeNearbyBridge';
import {
  decryptNearbyText,
  derivePeerSharedKey,
  encryptNearbyText,
  getOrCreateIdentitySession,
  NearbyIdentitySession,
} from '../services/nearbyCryptoService';
import { formatBytes, getNetworkUsage, NetworkUsageStats } from '../services/networkUsageService';
import { useScrollRestoration } from '../hooks/useScrollRestoration';
import { useNavigation } from '../contexts/NavigationContext';

type FreeChatTab = 'chat' | 'nearby' | 'saver' | 'zero_rated';

interface NexusFreeChatViewProps {
  profile: UserProfile;
  authUid: string;
  isOnline: boolean;
  appSettings: AppSettings;
  freeChatConfig: FreeChatGlobalConfig;
  onUpdateAppSettings: (next: AppSettings) => Promise<void> | void;
  onPendingCountChange?: (count: number) => void;
  onBack: () => void;
}

export const NexusFreeChatView: React.FC<NexusFreeChatViewProps> = ({
  profile,
  authUid,
  isOnline,
  appSettings,
  freeChatConfig,
  onUpdateAppSettings,
  onPendingCountChange,
  onBack,
}) => {
  const nav = useNavigation();
  const activeTab: FreeChatTab =
    nav.currentRoute.surface === 'free-chat'
      ? ((nav.currentRoute.freeChatTab as FreeChatTab) || 'chat')
      : 'chat';
  const setActiveTab = useCallback(
    (nextTab: FreeChatTab) => {
      nav.navigate({
        surface: 'free-chat',
        freeChatTab: nextTab,
        freeChatPeerUid:
          nextTab === 'chat' ? nav.currentRoute.freeChatPeerUid ?? null : null,
      });
    },
    [nav]
  );

  // Low-data real-time threads & messages
  const [threads, setThreads] = useState<FreeChatThreadDoc[]>(() =>
    getCachedFreeChatThreads(authUid)
  );
  const peerCacheRef = useRef<
    Map<string, { uid: string; name: string; color: string }>
  >(new Map());
  const activePeerUid =
    nav.currentRoute.surface === 'free-chat' && activeTab === 'chat'
      ? nav.currentRoute.freeChatPeerUid ?? null
      : null;
  const selectedThreadId = useMemo(
    () => (activePeerUid && authUid ? getFreeChatThreadId(authUid, activePeerUid) : ''),
    [activePeerUid, authUid]
  );
  const selectedPeer = useMemo(() => {
    if (!activePeerUid) return null;
    const cached = peerCacheRef.current.get(activePeerUid);
    if (cached) return cached;
    const thread = threads.find((t) => t.participantIds.includes(activePeerUid));
    if (thread) {
      return {
        uid: activePeerUid,
        name: thread.participantNames[activePeerUid] || 'Nexus User',
        color: thread.participantColors[activePeerUid] || '#25D366',
      };
    }
    return {
      uid: activePeerUid,
      name: 'Nexus User',
      color: '#25D366',
    };
  }, [activePeerUid, threads]);
  const [messages, setMessages] = useState<FreeChatMessageRecord[]>([]);
  useScrollRestoration([activeTab, Boolean(selectedPeer)]);
  const [composerText, setComposerText] = useState('');
  const [sending, setSending] = useState(false);

  // Contact / @username search
  const [peerQuery, setPeerQuery] = useState('');
  const [peerResults, setPeerResults] = useState<PublicUserRecord[]>([]);
  const [searchingPeers, setSearchingPeers] = useState(false);

  // Pending retry queue
  const [pendingQueue, setPendingQueue] = useState<FreeChatPendingItem[]>(() =>
    getFreeChatPending(authUid)
  );
  const [syncingQueue, setSyncingQueue] = useState(false);

  // Toast feedback
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Network usage metrics
  const [usage, setUsage] = useState<NetworkUsageStats>(() => getNetworkUsage(authUid));

  // Nearby offline state
  const nearbyCaps = useMemo(() => detectNearbyCapabilities(), []);
  const [nearbyPeers, setNearbyPeers] = useState<NearbyPeerRecord[]>(
    () => loadNearbyLocalCache(authUid).peers
  );
  const [nearbyMessages, setNearbyMessages] = useState<NearbyMessagePacket[]>(
    () => loadNearbyLocalCache(authUid).messages
  );
  const [nearbyInput, setNearbyInput] = useState('');
  const [selectedNearbyPeerId, setSelectedNearbyPeerId] = useState<string>('');
  const [scanningBle, setScanningBle] = useState(false);
  const [nativeDiscoveryActive, setNativeDiscoveryActive] = useState(false);
  const [androidPermStatus, setAndroidPermStatus] = useState<string>('');
  const [nativeTransportState, setNativeTransportState] = useState<NativeTransportState | null>(() =>
    getNativeTransportState()
  );
  const [pendingConsentRequests, setPendingConsentRequests] = useState<
    NativeConnectionRequestPayload[]
  >([]);
  const [lastCloudSyncAtMs, setLastCloudSyncAtMs] = useState<number>(0);
  const [syncingNearbyCloud, setSyncingNearbyCloud] = useState<boolean>(false);
  const [quotaExpiredError, setQuotaExpiredError] = useState<string | null>(null);

  // Per-session ECDH P-256 identity & per-peer AES-256-GCM keys
  const identityRef = useRef<NearbyIdentitySession | null>(null);
  const [selfFingerprint, setSelfFingerprint] = useState<string>('');
  const peerSharedKeysRef = useRef<Map<string, { aesKey: CryptoKey; safetyCode: string }>>(
    new Map()
  );
  const [safetyCodeByPeer, setSafetyCodeByPeer] = useState<Record<string, string>>({});

  // Local WebRTC P2P offer/answer offline pairing
  const rtcSessionRef = useRef<LocalWebRtcSession | null>(null);
  const [rtcState, setRtcState] = useState<'idle' | 'offering' | 'answering' | 'connected'>(
    'idle'
  );
  const [rtcOfferOut, setRtcOfferOut] = useState('');
  const [rtcAnswerOut, setRtcAnswerOut] = useState('');
  const [rtcRemoteCodeIn, setRtcRemoteCodeIn] = useState('');

  // BroadcastChannel local peer bus
  const localBusRef = useRef<ReturnType<typeof openLocalNearbyChannel> | null>(null);
  const syncingNearbyRef = useRef(false);

  // Zero-rated carrier inspection
  const [carrierStatus, setCarrierStatus] = useState<{
    loading: boolean;
    checkedAtMs: number;
    zeroRatedActive: boolean;
    partnerName: string;
    endpointUrl: string;
    disclaimer: string;
  }>({
    loading: false,
    checkedAtMs: 0,
    zeroRatedActive: Boolean(
      freeChatConfig.zeroRatedPartnerEnabled && freeChatConfig.activeAgreementVerified
    ),
    partnerName: freeChatConfig.zeroRatedPartnerName || '',
    endpointUrl: freeChatConfig.zeroRatedEndpointUrl || '',
    disclaimer: freeChatConfig.zeroRatedNotes,
  });

  const endRef = useRef<HTMLDivElement | null>(null);

  const notify = useCallback((kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text });
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 4000);
    return () => window.clearTimeout(t);
  }, [feedback]);

  useEffect(() => {
    onPendingCountChange?.(pendingQueue.length);
  }, [pendingQueue.length, onPendingCountChange]);

  // Subscribe to Free Chat threads (capped at 30)
  useEffect(() => {
    if (!authUid) return;
    const unsub = subscribeFreeChatThreads(authUid, (list) => {
      setThreads(list);
    });
    return unsub;
  }, [authUid]);

  // Subscribe to active thread messages (capped at 35 latest lightweight payloads)
  useEffect(() => {
    if (!selectedThreadId) {
      setMessages([]);
      return;
    }
    const unsub = subscribeFreeChatMessages(selectedThreadId, 35, (msgs) => {
      setMessages(msgs);
      if (isOnline && authUid) {
        void markFreeChatMessagesRead(selectedThreadId, authUid, msgs);
      }
      setUsage(getNetworkUsage(authUid));
    });
    return unsub;
  }, [selectedThreadId, isOnline, authUid]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, pendingQueue.length]);

  // Auto-flush queue when internet returns
  const handleSyncQueue = useCallback(async () => {
    if (!authUid || syncingQueue) return;
    const current = getFreeChatPending(authUid);
    if (current.length === 0) {
      setPendingQueue([]);
      return;
    }
    setSyncingQueue(true);
    try {
      const res = await flushFreeChatPending({
        selfUid: authUid,
        selfName: profile.name || 'Nexus User',
        selfColor: profile.avatarColor || '#25D366',
        maxChars: freeChatConfig.maxFreeMessageChars || 500,
      });
      setPendingQueue(res.remaining);
      setUsage(getNetworkUsage(authUid));
      if (res.sentCount > 0) {
        notify('ok', `Synced ${res.sentCount} queued Free Chat message(s).`);
      }
    } finally {
      setSyncingQueue(false);
    }
  }, [authUid, syncingQueue, profile.name, profile.avatarColor, freeChatConfig.maxFreeMessageChars, notify]);

  useEffect(() => {
    if (isOnline && pendingQueue.length > 0 && freeChatConfig.freeChatEnabled) {
      void handleSyncQueue();
    }
  }, [isOnline, pendingQueue.length, freeChatConfig.freeChatEnabled, handleSyncQueue]);

  // Hydrate encrypted local caches & create ECDH identity session
  useEffect(() => {
    if (!authUid) return;
    let cancelled = false;
    void (async () => {
      const [encThreads, encPending, encNearby] = await Promise.all([
        hydrateCachedFreeChatThreadsEncrypted(authUid),
        hydrateFreeChatPendingEncrypted(authUid),
        hydrateEncryptedNearbyCache(authUid),
      ]);
      if (cancelled) return;
      if (encThreads.length > 0) setThreads((prev) => (prev.length > 0 ? prev : encThreads));
      if (encPending.length > 0) setPendingQueue((prev) => (prev.length > 0 ? prev : encPending));
      if (encNearby.peers.length > 0) {
        setNearbyPeers((prev) => (prev.length > 0 ? prev : encNearby.peers));
      }
      if (encNearby.messages.length > 0) {
        setNearbyMessages((prev) => (prev.length > 0 ? prev : encNearby.messages));
      }

      try {
        const idSession = await getOrCreateIdentitySession(authUid);
        if (!cancelled) {
          identityRef.current = idSession;
          setSelfFingerprint(idSession.identityFingerprint);
        }
      } catch {
        // Ignore if Web Crypto is disabled in insecure context
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authUid]);

  const establishPeerSharedKey = useCallback(
    async (peerId: string, peerPubJwk?: JsonWebKey) => {
      if (!peerPubJwk) return null;
      try {
        const identity = identityRef.current || (await getOrCreateIdentitySession(authUid));
        identityRef.current = identity;
        const derived = await derivePeerSharedKey(
          identity.ecdhKeyPair.privateKey,
          identity.ecdhPublicJwk,
          peerPubJwk
        );
        peerSharedKeysRef.current.set(peerId, derived);
        setSafetyCodeByPeer((prev) => ({ ...prev, [peerId]: derived.safetyCode }));
        return derived;
      } catch (err) {
        void reportFreeChatSystemError({
          source: 'crypto',
          code: 'ECDH_DERIVE_FAILED',
          message: err instanceof Error ? err.message : 'Failed E2EE key derivation.',
        });
        return null;
      }
    },
    [authUid]
  );

  // Flush queued undelivered packets when a nearby peer connects or reconnects
  const flushQueuedNearbyForPeer = useCallback(
    async (peerId: string) => {
      const targetPeer = nearbyPeers.find((p) => p.peerId === peerId);
      if (!targetPeer?.connected) return;
      const queued = nearbyMessages.filter(
        (m) => m.direction === 'out' && m.status === 'queued' && m.peerId === peerId
      );
      if (queued.length === 0) return;

      for (const pkt of queued) {
        let wirePacket: NearbyMessagePacket = pkt;
        const keyEntry = peerSharedKeysRef.current.get(peerId);
        if (keyEntry) {
          try {
            const aad = `${pkt.packetId}|${pkt.senderUid}`;
            const { iv, ciphertext } = await encryptNearbyText(keyEntry.aesKey, pkt.text, aad);
            wirePacket = {
              ...pkt,
              text: '[Encrypted Nearby Payload]',
              encrypted: true,
              iv,
              ciphertext,
            };
          } catch {
            // Keep packet queued if encryption fails
            continue;
          }
        }
        let sent = false;
        if (
          (targetPeer.transport === 'webrtc_local' || rtcState === 'connected') &&
          rtcSessionRef.current
        ) {
          sent = rtcSessionRef.current.sendText(wirePacket);
        } else if (
          (targetPeer.transport === 'native_bluetooth' ||
            targetPeer.transport === 'native_wifi_direct' ||
            targetPeer.transport === 'native_android_nearby') &&
          nearbyCaps.nativeAndroidBridge
        ) {
          sent = await sendNativeNearbyPacket(wirePacket);
        } else if (localBusRef.current) {
          sent = localBusRef.current.sendPacket(wirePacket);
        }

        if (sent) {
          setNearbyMessages((prev) =>
            prev.map((m) => (m.packetId === pkt.packetId ? { ...m, status: 'sent' } : m))
          );
        }
      }
    },
    [nearbyPeers, nearbyMessages, rtcState, nearbyCaps.nativeAndroidBridge]
  );

  // Sync eligible nearby messages to Firebase when internet returns (deduplicated via packetId)
  const handleSyncNearbyToCloud = useCallback(async () => {
    if (!authUid || !isOnline || syncingNearbyRef.current || !freeChatConfig.freeChatEnabled) {
      return;
    }
    const eligible = nearbyMessages.filter(
      (m) =>
        m.direction === 'out' &&
        !m.syncedToCloud &&
        m.recipientUid &&
        m.recipientUid !== authUid &&
        !m.recipientUid.startsWith('peer_') &&
        !m.recipientUid.startsWith('ble_')
    );
    if (eligible.length === 0) return;

    syncingNearbyRef.current = true;
    setSyncingNearbyCloud(true);
    let syncedCount = 0;
    try {
      for (const pkt of eligible.slice(0, 20)) {
        const peerObj = nearbyPeers.find(
          (p) => p.peerId === pkt.peerId || p.nexusUid === pkt.recipientUid
        );
        try {
          const res = await syncNearbyPacketToFirebase({
            selfUid: authUid,
            selfName: profile.name || 'Nexus User',
            selfColor: profile.avatarColor || '#25D366',
            packet: pkt,
            peerDisplayName: peerObj?.name || 'Nearby Peer',
            maxChars: freeChatConfig.maxFreeMessageChars || 500,
          });
          if (res.synced) {
            syncedCount += 1;
            setNearbyMessages((prev) =>
              prev.map((m) =>
                m.packetId === pkt.packetId
                  ? { ...m, syncedToCloud: true, syncStatus: 'synced' }
                  : m
              )
            );
          }
        } catch (err) {
          setNearbyMessages((prev) =>
            prev.map((m) =>
              m.packetId === pkt.packetId
                ? {
                    ...m,
                    syncStatus: 'sync_error',
                    errorNote: err instanceof Error ? err.message : 'Sync failed',
                  }
                : m
            )
          );
          void reportFreeChatSystemError({
            source: 'sync',
            code: 'NEARBY_CLOUD_SYNC_ERR',
            message: err instanceof Error ? err.message : 'Nearby cloud sync error',
          });
        }
      }
      if (syncedCount > 0) {
        setLastCloudSyncAtMs(Date.now());
        notify('ok', `Synced ${syncedCount} nearby message(s) cleanly to Firebase.`);
      }
    } finally {
      syncingNearbyRef.current = false;
      setSyncingNearbyCloud(false);
    }
  }, [
    authUid,
    isOnline,
    freeChatConfig.freeChatEnabled,
    freeChatConfig.maxFreeMessageChars,
    nearbyMessages,
    nearbyPeers,
    profile.name,
    profile.avatarColor,
    notify,
  ]);

  useEffect(() => {
    if (isOnline && freeChatConfig.freeChatEnabled) {
      void handleSyncNearbyToCloud();
    }
  }, [isOnline, freeChatConfig.freeChatEnabled, nearbyMessages.length, handleSyncNearbyToCloud]);

  // Nearby: open BroadcastChannel + Native Android bridge listener
  useEffect(() => {
    if (!authUid || !freeChatConfig.offlineNearbyEnabled) return;

    const upsertPeer = (peer: NearbyPeerRecord) => {
      setNearbyPeers((prev) => {
        const idx = prev.findIndex((p) => p.peerId === peer.peerId);
        if (idx >= 0) {
          const copy = [...prev];
          // Preserve active consent/connection state on passive discovery updates
          const existing = copy[idx];
          copy[idx] = {
            ...existing,
            ...peer,
            connected: peer.connected || existing.connected,
            connectionState:
              existing.connectionState === 'connected' ? 'connected' : peer.connectionState,
            consentStatus: existing.consentStatus || peer.consentStatus,
            lastSeenMs: Date.now(),
          };
          return copy;
        }
        return [peer, ...prev];
      });
      if (peer.ecdhPublicKeyJwk) {
        void establishPeerSharedKey(peer.peerId, peer.ecdhPublicKeyJwk);
      }
    };

    const handleIncomingNearbyPacket = async (packet: NearbyMessagePacket) => {
      let plainPacket: NearbyMessagePacket = {
        ...packet,
        direction: 'in',
        status: 'delivered',
      };
      if (packet.encrypted && packet.iv && packet.ciphertext) {
        const keyEntry =
          peerSharedKeysRef.current.get(packet.peerId) ||
          peerSharedKeysRef.current.get(packet.senderUid);
        if (!keyEntry) {
          void reportFreeChatSystemError({
            source: 'crypto',
            code: 'MISSING_SESSION_KEY',
            message: `Received encrypted packet ${packet.packetId} before session key was derived.`,
          });
          plainPacket = {
            ...plainPacket,
            text: '[Unable to decrypt: peer session key not active]',
          };
        } else {
          try {
            const aad = `${packet.packetId}|${packet.senderUid}`;
            const decryptedText = await decryptNearbyText(
              keyEntry.aesKey,
              packet.iv,
              packet.ciphertext,
              aad
            );
            plainPacket = {
              ...plainPacket,
              text: decryptedText,
              encrypted: true,
            };
          } catch {
            void reportFreeChatSystemError({
              source: 'crypto',
              code: 'AES_GCM_DECRYPT_FAILED',
              message: `Tamper check or decryption failed for packet ${packet.packetId}.`,
            });
            plainPacket = {
              ...plainPacket,
              text: '[Decryption failed: integrity check rejected]',
            };
          }
        }
      }
      setNearbyMessages((prev) =>
        prev.some((m) => m.packetId === plainPacket.packetId) ? prev : [...prev, plainPacket]
      );
    };

    const markPacketDelivered = (packetId: string) => {
      setNearbyMessages((prev) =>
        prev.map((m) =>
          m.packetId === packetId ? { ...m, status: 'delivered', ackedAtMs: Date.now() } : m
        )
      );
    };

    const bus = openLocalNearbyChannel(authUid, profile.name || 'Nexus User', {
      onPeer: upsertPeer,
      onConnectionRequest: (req) => {
        setPendingConsentRequests((prev) =>
          prev.some((r) => r.peerId === req.peerId) ? prev : [req, ...prev]
        );
        if (req.ecdhPublicKeyJwk) {
          void establishPeerSharedKey(req.peerId, req.ecdhPublicKeyJwk);
        }
      },
      onConnectionResponse: (res) => {
        if (res.ecdhPublicKeyJwk) {
          void establishPeerSharedKey(res.peerId, res.ecdhPublicKeyJwk);
        }
        setNearbyPeers((prev) =>
          prev.map((p) =>
            p.peerId === res.peerId
              ? {
                  ...p,
                  connected: res.accepted,
                  connectionState: res.accepted ? 'connected' : 'disconnected',
                  consentStatus: res.accepted ? 'accepted' : 'declined',
                  encryptedReady: res.accepted && Boolean(res.ecdhPublicKeyJwk),
                }
              : p
          )
        );
        notify(
          res.accepted ? 'ok' : 'err',
          res.accepted
            ? 'Nearby peer accepted connection with E2EE verified.'
            : 'Nearby peer declined connection request.'
        );
      },
      onPeerDisconnected: (peerId) => {
        setNearbyPeers((prev) =>
          prev.map((p) =>
            p.peerId === peerId
              ? { ...p, connected: false, connectionState: 'disconnected' }
              : p
          )
        );
      },
      onPacket: (pkt) => void handleIncomingNearbyPacket(pkt),
      onAck: markPacketDelivered,
    });
    localBusRef.current = bus;

    const announceWithKey = () => {
      const id = identityRef.current;
      bus.announce(
        id
          ? { ecdhPublicKeyJwk: id.ecdhPublicJwk, fingerprint: id.identityFingerprint }
          : undefined
      );
    };
    announceWithKey();
    const intervalId = window.setInterval(announceWithKey, 8000);

    const unsubNative = subscribeNativeNearbyEvents({
      onPeer: upsertPeer,
      onPacket: (pkt) => void handleIncomingNearbyPacket(pkt),
      onConnectionRequest: (req) => {
        setPendingConsentRequests((prev) =>
          prev.some((r) => r.peerId === req.peerId) ? prev : [req, ...prev]
        );
        if (req.ecdhPublicKeyJwk) {
          void establishPeerSharedKey(req.peerId, req.ecdhPublicKeyJwk);
        }
      },
      onConnectionState: (st) => {
        if (st.ecdhPublicKeyJwk) {
          void establishPeerSharedKey(st.peerId, st.ecdhPublicKeyJwk);
        }
        setNearbyPeers((prev) =>
          prev.map((p) =>
            p.peerId === st.peerId
              ? {
                  ...p,
                  connected: st.connectionState === 'connected',
                  connectionState: st.connectionState,
                  consentStatus: st.consentStatus || p.consentStatus,
                  encryptedReady:
                    st.connectionState === 'connected' && Boolean(st.ecdhPublicKeyJwk || safetyCodeByPeer[st.peerId]),
                }
              : p
          )
        );
        setNativeTransportState(getNativeTransportState());
      },
      onError: (err) => {
        notify('err', err.message);
        const mappedSource =
          err.source === 'bluetooth' || err.source === 'wifi_direct' || err.source === 'crypto'
            ? err.source
            : 'nearby_bridge';
        void reportFreeChatSystemError({
          source: mappedSource,
          code: err.code,
          message: err.message,
        });
      },
    });

    return () => {
      window.clearInterval(intervalId);
      bus.close();
      localBusRef.current = null;
      unsubNative();
      void stopNativeNearbyDiscovery();
    };
  }, [
    authUid,
    profile.name,
    freeChatConfig.offlineNearbyEnabled,
    establishPeerSharedKey,
    notify,
  ]);

  // Auto-flush any queued packets whenever a peer becomes connected
  useEffect(() => {
    const connectedPeers = nearbyPeers.filter((p) => p.connected);
    for (const p of connectedPeers) {
      void flushQueuedNearbyForPeer(p.peerId);
    }
  }, [nearbyPeers, flushQueuedNearbyForPeer]);

  // Periodically report live Nearby/Sync stats to Admin telemetry when online
  useEffect(() => {
    if (!authUid || !isOnline) return;
    const sendStatus = () => {
      const outPkts = nearbyMessages.filter((m) => m.direction === 'out');
      const inPkts = nearbyMessages.filter((m) => m.direction === 'in');
      const activeTransports = Array.from(
        new Set(nearbyPeers.filter((p) => p.connected).map((p) => p.transport))
      );
      if (rtcState === 'connected' && !activeTransports.includes('webrtc_local')) {
        activeTransports.push('webrtc_local');
      }
      const nState = getNativeTransportState();
      setNativeTransportState(nState);
      void reportNearbyDeviceTelemetry({
        deviceId: `dev_${authUid.slice(0, 12)}`,
        displayName: profile.name || 'Nexus User',
        bluetoothEnabled: Boolean(nState?.bluetoothEnabled || nearbyCaps.webBluetooth),
        wifiDirectEnabled: Boolean(nState?.wifiDirectAvailable),
        webrtcAvailable: nearbyCaps.webrtcP2P,
        discoveryActive: Boolean(nativeDiscoveryActive || nState?.discoveryActive),
        connectedPeersCount: nearbyPeers.filter((p) => p.connected).length,
        activeTransports,
        offlinePacketsSent: outPkts.length,
        offlinePacketsReceived: inPkts.length,
        pendingSyncCount:
          pendingQueue.length +
          outPkts.filter(
            (m) =>
              !m.syncedToCloud &&
              Boolean(m.recipientUid) &&
              !m.recipientUid?.startsWith('peer_')
          ).length,
        syncedCount: outPkts.filter((m) => m.syncedToCloud).length,
        lastSyncAtMs: lastCloudSyncAtMs,
      });
    };
    sendStatus();
    const timer = window.setInterval(sendStatus, 25_000);
    return () => window.clearInterval(timer);
  }, [
    authUid,
    isOnline,
    profile.name,
    nearbyPeers,
    nearbyMessages,
    rtcState,
    nativeDiscoveryActive,
    pendingQueue.length,
    lastCloudSyncAtMs,
    nearbyCaps.webBluetooth,
    nearbyCaps.webrtcP2P,
  ]);

  useEffect(() => {
    if (!authUid) return;
    saveNearbyLocalCache(authUid, nearbyPeers, nearbyMessages);
  }, [authUid, nearbyPeers, nearbyMessages]);

  useEffect(() => {
    return () => {
      rtcSessionRef.current?.close();
    };
  }, []);

  const handleSearchPeers = async (qText: string) => {
    setPeerQuery(qText);
    if (!qText.trim()) {
      setPeerResults([]);
      return;
    }
    setSearchingPeers(true);
    try {
      const found = await lookupFreeChatPeer(authUid, qText);
      setPeerResults(found);
    } finally {
      setSearchingPeers(false);
    }
  };

  const selectThreadOrPeer = (peer: { uid: string; name: string; color: string }) => {
    peerCacheRef.current.set(peer.uid, peer);
    nav.navigate({
      surface: 'free-chat',
      freeChatTab: 'chat',
      freeChatPeerUid: peer.uid,
    });
    setPeerQuery('');
    setPeerResults([]);
  };

  const handleSendFreeMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedPeer || !authUid || sending) return;
    if (!freeChatConfig.freeChatEnabled) {
      notify('err', 'NEXUS FREE CHAT is currently disabled by Admin.');
      return;
    }
    const text = composerText.trim();
    const maxChars = freeChatConfig.maxFreeMessageChars || 500;
    if (!text) return;
    if (text.length > maxChars) {
      notify('err', `Message exceeds ${maxChars} characters limit.`);
      return;
    }

    const clientMsgId = generateClientMsgId();
    const threadId = getFreeChatThreadId(authUid, selectedPeer.uid);
    setComposerText('');

    if (!isOnline) {
      const next = enqueueFreeChatPending(authUid, {
        clientMsgId,
        threadId,
        recipientUid: selectedPeer.uid,
        recipientName: selectedPeer.name,
        recipientColor: selectedPeer.color,
        text,
        transport: 'cloud',
        createdAtMs: Date.now(),
        retryCount: 0,
        lastError: 'Waiting for internet connection',
      });
      setPendingQueue(next);
      notify('ok', 'Offline: saved to local queue and will send automatically when online.');
      return;
    }

    setSending(true);
    try {
      await sendFreeChatMessage({
        selfUid: authUid,
        selfName: profile.name || 'Nexus User',
        selfColor: profile.avatarColor || '#25D366',
        peerUid: selectedPeer.uid,
        peerName: selectedPeer.name,
        peerColor: selectedPeer.color,
        text,
        clientMsgId,
        transport: 'cloud',
        maxChars,
      });
      setQuotaExpiredError(null);
      setUsage(getNetworkUsage(authUid));
    } catch (err) {
      if (err instanceof FreeChatQuotaError || (err instanceof Error && err.message === FREE_CHAT_EXPIRED_MESSAGE)) {
        setQuotaExpiredError(FREE_CHAT_EXPIRED_MESSAGE);
        notify('err', FREE_CHAT_EXPIRED_MESSAGE);
        void reportFreeChatSystemError({
          source: 'allowance',
          code: 'QUOTA_EXPIRED',
          message: err.message,
        });
      } else {
        const next = enqueueFreeChatPending(authUid, {
          clientMsgId,
          threadId,
          recipientUid: selectedPeer.uid,
          recipientName: selectedPeer.name,
          recipientColor: selectedPeer.color,
          text,
          transport: 'cloud',
          createdAtMs: Date.now(),
          retryCount: 1,
          lastError: err instanceof Error ? err.message : 'Network error',
        });
        setPendingQueue(next);
        notify('err', 'Message saved offline and will sync automatically.');
        void reportFreeChatSystemError({
          source: 'free_chat_send',
          code: 'SEND_RETRY_QUEUED',
          message: err instanceof Error ? err.message : 'Send retry queued',
        });
      }
    } finally {
      setSending(false);
    }
  };

  // Nearby handlers: Permissions, Connect/Consent, Disconnect/Reconnect, WebRTC, and Encrypted Send
  const handleConnectPeerWithConsent = async (peer: NearbyPeerRecord) => {
    const id = identityRef.current || (await getOrCreateIdentitySession(authUid));
    identityRef.current = id;
    const reqId = `req_${Date.now().toString(36)}`;
    const handshake = {
      requestId: reqId,
      senderUid: authUid,
      senderName: profile.name || 'Nexus User',
      ecdhPublicKeyJwk: id.ecdhPublicJwk,
      fingerprint: id.identityFingerprint,
    };

    if (peer.ecdhPublicKeyJwk) {
      await establishPeerSharedKey(peer.peerId, peer.ecdhPublicKeyJwk);
    }

    let initiated = false;
    if (
      (peer.transport === 'native_bluetooth' ||
        peer.transport === 'native_wifi_direct' ||
        peer.transport === 'native_android_nearby') &&
      nearbyCaps.nativeAndroidBridge
    ) {
      initiated = connectNativePeer(peer.peerId, peer.transport, handshake);
    } else if (peer.transport === 'broadcast_local' && localBusRef.current) {
      initiated = localBusRef.current.sendConnectRequest({
        targetUid: peer.nexusUid || peer.peerId,
        requestId: reqId,
        ecdhPublicKeyJwk: id.ecdhPublicJwk,
        fingerprint: id.identityFingerprint,
      });
    } else if (peer.transport === 'webrtc_local' && rtcState === 'connected') {
      initiated = true;
    }

    if (initiated) {
      setSelectedNearbyPeerId(peer.peerId);
      setNearbyPeers((prev) =>
        prev.map((p) =>
          p.peerId === peer.peerId
            ? {
                ...p,
                connectionState: p.transport === 'webrtc_local' ? 'connected' : 'connecting',
                consentStatus: p.transport === 'webrtc_local' ? 'accepted' : 'pending_out',
              }
            : p
        )
      );
      notify('ok', `Connection request sent to ${peer.name} (awaiting user consent).`);
    } else {
      notify('err', 'Unable to initiate transport connection to this peer.');
    }
  };

  const handleRespondConsentRequest = async (
    req: NativeConnectionRequestPayload,
    accepted: boolean
  ) => {
    setPendingConsentRequests((prev) => prev.filter((r) => r.peerId !== req.peerId));
    const id = identityRef.current || (await getOrCreateIdentitySession(authUid));
    identityRef.current = id;

    if (accepted && req.ecdhPublicKeyJwk) {
      await establishPeerSharedKey(req.peerId, req.ecdhPublicKeyJwk);
    }

    if (
      (req.transport === 'native_bluetooth' ||
        req.transport === 'native_wifi_direct' ||
        req.transport === 'native_android_nearby') &&
      nearbyCaps.nativeAndroidBridge
    ) {
      respondNativeConnectionRequest(req.peerId, accepted, {
        requestId: req.requestId,
        senderUid: authUid,
        senderName: profile.name || 'Nexus User',
        ecdhPublicKeyJwk: id.ecdhPublicJwk,
        fingerprint: id.identityFingerprint,
      });
    } else if (localBusRef.current) {
      localBusRef.current.sendConnectResponse({
        targetUid: req.senderUid || req.peerId,
        requestId: req.requestId,
        accepted,
        ecdhPublicKeyJwk: id.ecdhPublicJwk,
        fingerprint: id.identityFingerprint,
      });
    }

    setNearbyPeers((prev) => {
      const exists = prev.some((p) => p.peerId === req.peerId);
      const updatedPeer: NearbyPeerRecord = {
        peerId: req.peerId,
        nexusUid: req.senderUid,
        name: req.senderName || 'Nearby Peer',
        transport:
          req.transport === 'native_bluetooth' ||
          req.transport === 'native_wifi_direct' ||
          req.transport === 'native_android_nearby'
            ? req.transport
            : 'broadcast_local',
        connected: accepted,
        connectionState: accepted ? 'connected' : 'disconnected',
        consentStatus: accepted ? 'accepted' : 'declined',
        ecdhPublicKeyJwk: req.ecdhPublicKeyJwk,
        fingerprint: req.fingerprint,
        encryptedReady: accepted && Boolean(req.ecdhPublicKeyJwk),
        lastSeenMs: Date.now(),
      };
      if (!exists) return [updatedPeer, ...prev];
      return prev.map((p) => (p.peerId === req.peerId ? { ...p, ...updatedPeer } : p));
    });

    if (accepted) {
      setSelectedNearbyPeerId(req.peerId);
      notify('ok', `Connected securely with ${req.senderName} (AES-256-GCM active).`);
    } else {
      notify('err', `Declined connection from ${req.senderName}.`);
    }
  };

  const handleDisconnectPeer = (peer: NearbyPeerRecord) => {
    if (peer.transport === 'webrtc_local') {
      rtcSessionRef.current?.close();
      rtcSessionRef.current = null;
      setRtcState('idle');
    } else if (
      (peer.transport === 'native_bluetooth' ||
        peer.transport === 'native_wifi_direct' ||
        peer.transport === 'native_android_nearby') &&
      nearbyCaps.nativeAndroidBridge
    ) {
      disconnectNativePeer(peer.peerId);
    } else if (localBusRef.current) {
      localBusRef.current.sendDisconnect(peer.nexusUid || peer.peerId);
    }
    setNearbyPeers((prev) =>
      prev.map((p) =>
        p.peerId === peer.peerId
          ? { ...p, connected: false, connectionState: 'disconnected' }
          : p
      )
    );
    notify('ok', `Disconnected from ${peer.name}. Undelivered messages queue locally until reconnect.`);
  };

  const handleScanBluetooth = async () => {
    setScanningBle(true);
    try {
      const res = await scanWebBluetoothPeer();
      setNearbyPeers((prev) => {
        const filtered = prev.filter((p) => p.peerId !== res.peer.peerId);
        return [res.peer, ...filtered];
      });
      setSelectedNearbyPeerId(res.peer.peerId);
      notify('ok', `${res.peer.name}: ${res.serviceNote}`);
    } catch (err) {
      notify(
        'err',
        err instanceof Error ? err.message : 'Bluetooth scan cancelled or unsupported.'
      );
      void reportFreeChatSystemError({
        source: 'bluetooth',
        code: 'WEB_BLE_SCAN_ERR',
        message: err instanceof Error ? err.message : 'Web BLE scan failed',
      });
    } finally {
      setScanningBle(false);
    }
  };

  const handleToggleNativeDiscovery = async () => {
    const perm = await requestAndroidNearbyPermissions();
    setAndroidPermStatus(perm.message);
    if (!perm.granted) {
      notify('err', perm.message);
      return;
    }
    if (nativeDiscoveryActive) {
      await stopNativeNearbyDiscovery();
      setNativeDiscoveryActive(false);
      notify('ok', 'Stopped Native Android Nearby discovery.');
    } else {
      const started = await startNativeNearbyDiscovery(authUid, profile.name || 'Nexus User');
      setNativeDiscoveryActive(started);
      setNativeTransportState(getNativeTransportState());
      notify(
        started ? 'ok' : 'err',
        started
          ? 'Scanning via Android Bluetooth & Wi-Fi Direct...'
          : 'Native Android bridge not detected in this browser.'
      );
    }
  };

  const handleCreateOffer = async () => {
    try {
      rtcSessionRef.current?.close();
      const id = identityRef.current || (await getOrCreateIdentitySession(authUid));
      identityRef.current = id;
      const { session, offerCode } = await createLocalOfferPairing({
        onOpen: () => {
          setRtcState('connected');
          session.sendRaw({
            kind: 'key_exchange',
            senderUid: authUid,
            senderName: profile.name || 'Nexus User',
            ecdhPublicKeyJwk: id.ecdhPublicJwk,
            fingerprint: id.identityFingerprint,
          });
          setNearbyPeers((prev) => [
            {
              peerId: 'webrtc_local_peer',
              name: 'Nearby P2P Peer (Local Wi-Fi)',
              transport: 'webrtc_local',
              connected: true,
              connectionState: 'connected',
              consentStatus: 'accepted',
              lastSeenMs: Date.now(),
              note: 'Direct offline WebRTC DataChannel open',
            },
            ...prev.filter((p) => p.peerId !== 'webrtc_local_peer'),
          ]);
          setSelectedNearbyPeerId('webrtc_local_peer');
          notify('ok', 'Direct offline WebRTC peer connected.');
        },
        onClose: () => {
          setRtcState('idle');
          setNearbyPeers((prev) =>
            prev.map((p) =>
              p.peerId === 'webrtc_local_peer'
                ? { ...p, connected: false, connectionState: 'disconnected' }
                : p
            )
          );
        },
        onHandshake: (hs) => {
          void establishPeerSharedKey('webrtc_local_peer', hs.ecdhPublicKeyJwk).then(() => {
            setNearbyPeers((prev) =>
              prev.map((p) =>
                p.peerId === 'webrtc_local_peer'
                  ? {
                      ...p,
                      nexusUid: hs.senderUid,
                      name: hs.senderName || p.name,
                      fingerprint: hs.fingerprint,
                      encryptedReady: true,
                    }
                  : p
              )
            );
          });
        },
        onAck: (packetId) => {
          setNearbyMessages((prev) =>
            prev.map((m) =>
              m.packetId === packetId ? { ...m, status: 'delivered', ackedAtMs: Date.now() } : m
            )
          );
        },
        onError: (reason) => {
          notify('err', reason);
          void reportFreeChatSystemError({ source: 'webrtc', code: 'RTC_ERR', message: reason });
        },
        onMessage: async (packet) => {
          let finalPacket: NearbyMessagePacket = {
            ...packet,
            direction: 'in',
            status: 'delivered',
          };
          if (packet.encrypted && packet.iv && packet.ciphertext) {
            const keyEntry = peerSharedKeysRef.current.get('webrtc_local_peer');
            if (keyEntry) {
              try {
                const aad = `${packet.packetId}|${packet.senderUid}`;
                finalPacket.text = await decryptNearbyText(
                  keyEntry.aesKey,
                  packet.iv,
                  packet.ciphertext,
                  aad
                );
              } catch {
                finalPacket.text = '[Decryption error]';
              }
            }
          }
          setNearbyMessages((prev) =>
            prev.some((m) => m.packetId === finalPacket.packetId) ? prev : [...prev, finalPacket]
          );
        },
      });
      rtcSessionRef.current = session;
      setRtcOfferOut(offerCode);
      setRtcAnswerOut('');
      setRtcState('offering');
      notify('ok', 'Offline pairing Offer generated. Share code with nearby peer.');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to create WebRTC offer.');
    }
  };

  const handleAcceptOffer = async () => {
    if (!rtcRemoteCodeIn.trim()) return;
    try {
      rtcSessionRef.current?.close();
      const id = identityRef.current || (await getOrCreateIdentitySession(authUid));
      identityRef.current = id;
      const { session, answerCode } = await acceptLocalOfferAndCreateAnswer(rtcRemoteCodeIn, {
        onOpen: () => {
          setRtcState('connected');
          session.sendRaw({
            kind: 'key_exchange',
            senderUid: authUid,
            senderName: profile.name || 'Nexus User',
            ecdhPublicKeyJwk: id.ecdhPublicJwk,
            fingerprint: id.identityFingerprint,
          });
          setNearbyPeers((prev) => [
            {
              peerId: 'webrtc_local_peer',
              name: 'Nearby P2P Peer (Local Wi-Fi)',
              transport: 'webrtc_local',
              connected: true,
              connectionState: 'connected',
              consentStatus: 'accepted',
              lastSeenMs: Date.now(),
              note: 'Direct offline WebRTC DataChannel open',
            },
            ...prev.filter((p) => p.peerId !== 'webrtc_local_peer'),
          ]);
          setSelectedNearbyPeerId('webrtc_local_peer');
          notify('ok', 'Direct offline WebRTC peer connected.');
        },
        onClose: () => {
          setRtcState('idle');
          setNearbyPeers((prev) =>
            prev.map((p) =>
              p.peerId === 'webrtc_local_peer'
                ? { ...p, connected: false, connectionState: 'disconnected' }
                : p
            )
          );
        },
        onHandshake: (hs) => {
          void establishPeerSharedKey('webrtc_local_peer', hs.ecdhPublicKeyJwk).then(() => {
            setNearbyPeers((prev) =>
              prev.map((p) =>
                p.peerId === 'webrtc_local_peer'
                  ? {
                      ...p,
                      nexusUid: hs.senderUid,
                      name: hs.senderName || p.name,
                      fingerprint: hs.fingerprint,
                      encryptedReady: true,
                    }
                  : p
              )
            );
          });
        },
        onAck: (packetId) => {
          setNearbyMessages((prev) =>
            prev.map((m) =>
              m.packetId === packetId ? { ...m, status: 'delivered', ackedAtMs: Date.now() } : m
            )
          );
        },
        onError: (reason) => {
          notify('err', reason);
          void reportFreeChatSystemError({ source: 'webrtc', code: 'RTC_ERR', message: reason });
        },
        onMessage: async (packet) => {
          let finalPacket: NearbyMessagePacket = {
            ...packet,
            direction: 'in',
            status: 'delivered',
          };
          if (packet.encrypted && packet.iv && packet.ciphertext) {
            const keyEntry = peerSharedKeysRef.current.get('webrtc_local_peer');
            if (keyEntry) {
              try {
                const aad = `${packet.packetId}|${packet.senderUid}`;
                finalPacket.text = await decryptNearbyText(
                  keyEntry.aesKey,
                  packet.iv,
                  packet.ciphertext,
                  aad
                );
              } catch {
                finalPacket.text = '[Decryption error]';
              }
            }
          }
          setNearbyMessages((prev) =>
            prev.some((m) => m.packetId === finalPacket.packetId) ? prev : [...prev, finalPacket]
          );
        },
      });
      rtcSessionRef.current = session;
      setRtcAnswerOut(answerCode);
      setRtcState('answering');
      notify('ok', 'Answer generated. Send this code back to the host peer.');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Invalid pairing offer code.');
    }
  };

  const handleCompleteAnswer = async () => {
    if (!rtcSessionRef.current || !rtcRemoteCodeIn.trim()) return;
    try {
      await completeLocalAnswerPairing(rtcSessionRef.current, rtcRemoteCodeIn);
      notify('ok', 'Pairing code applied; opening encrypted DataChannel...');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to apply answer code.');
    }
  };

  const handleSendNearbyMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nearbyInput.trim();
    if (!clean) return;

    const targetPeer = nearbyPeers.find((p) => p.peerId === selectedNearbyPeerId) || null;
    const targetPeerId = targetPeer?.peerId || 'nearby_broadcast';
    const packetId = generateClientMsgId();
    const recipientUid = targetPeer?.nexusUid || undefined;

    const basePacket: NearbyMessagePacket = {
      packetId,
      senderUid: authUid,
      senderName: profile.name || 'Nexus User',
      recipientUid,
      peerId: targetPeerId,
      text: clean,
      encrypted: false,
      transport:
        targetPeer?.transport === 'native_bluetooth'
          ? 'nearby_ble'
          : targetPeer?.transport === 'webrtc_local' || rtcState === 'connected'
            ? 'nearby_webrtc'
            : 'nearby_wifi',
      direction: 'out',
      status: 'sending',
      syncStatus: recipientUid ? 'pending_cloud' : 'not_applicable',
      syncedToCloud: false,
      byteSize: computePayloadBytes(clean),
      createdAtMs: Date.now(),
    };

    let delivered = false;
    let encryptedUsed = false;

    if (targetPeer?.connected) {
      let wirePacket: NearbyMessagePacket = basePacket;
      const keyEntry = peerSharedKeysRef.current.get(targetPeer.peerId);
      if (keyEntry) {
        const aad = `${packetId}|${authUid}`;
        const { iv, ciphertext } = await encryptNearbyText(keyEntry.aesKey, clean, aad);
        wirePacket = {
          ...basePacket,
          text: '[Encrypted Nearby Payload]',
          encrypted: true,
          iv,
          ciphertext,
        };
        encryptedUsed = true;
      }

      if (targetPeer.transport === 'webrtc_local' && rtcSessionRef.current && rtcState === 'connected') {
        delivered = rtcSessionRef.current.sendText(wirePacket);
      } else if (
        (targetPeer.transport === 'native_bluetooth' ||
          targetPeer.transport === 'native_wifi_direct' ||
          targetPeer.transport === 'native_android_nearby') &&
        nearbyCaps.nativeAndroidBridge
      ) {
        delivered = await sendNativeNearbyPacket(wirePacket);
      } else if (targetPeer.transport === 'broadcast_local' && localBusRef.current) {
        delivered = localBusRef.current.sendPacket(wirePacket);
      }
    }

    setNearbyMessages((prev) => [
      ...prev,
      {
        ...basePacket,
        encrypted: encryptedUsed,
        status: delivered ? 'sent' : 'queued',
      },
    ]);
    setNearbyInput('');

    if (!delivered) {
      notify(
        'ok',
        targetPeer && !targetPeer.connected
          ? `Peer disconnected: message queued encrypted locally and will send when ${targetPeer.name} reconnects.`
          : 'No connected peer selected: packet queued safely until connection opens.'
      );
    }
  };

  const checkCarrierReadiness = async () => {
    setCarrierStatus((s) => ({ ...s, loading: true }));
    try {
      const { auth } = await import('../firebase');
      const { resolveApiUrl } = await import('../services/apiClient');
      const token = (await auth.currentUser?.getIdToken().catch(() => '')) || '';
      const res = await fetch(resolveApiUrl('/api/free-chat/carrier-config'), {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        zeroRated?: {
          activeAgreementVerified?: boolean;
          partnerName?: string;
          endpointUrl?: string;
          disclaimer?: string;
        };
      };
      setCarrierStatus({
        loading: false,
        checkedAtMs: Date.now(),
        zeroRatedActive: Boolean(json.zeroRated?.activeAgreementVerified),
        partnerName: String(json.zeroRated?.partnerName || ''),
        endpointUrl: String(json.zeroRated?.endpointUrl || ''),
        disclaimer: String(
          json.zeroRated?.disclaimer || freeChatConfig.zeroRatedNotes
        ),
      });
    } catch {
      setCarrierStatus((s) => ({
        ...s,
        loading: false,
        checkedAtMs: Date.now(),
        disclaimer: 'Could not reach carrier readiness endpoint while offline.',
      }));
    }
  };

  const dataSaverEnabled = Boolean(appSettings.storage.dataSaverEnabled);
  const activeThreadPending = useMemo(
    () =>
      pendingQueue.filter(
        (p) => !selectedThreadId || p.threadId === selectedThreadId
      ),
    [pendingQueue, selectedThreadId]
  );

  const toggleStorageFlag = (
    key:
      | 'dataSaverEnabled'
      | 'compressImagesAggressive'
      | 'loadMediaOnTapOnly'
      | 'reduceBackgroundSync',
    val: boolean
  ) => {
    const nextStorage = { ...appSettings.storage, [key]: val };
    if (key === 'dataSaverEnabled' && val) {
      nextStorage.compressImagesAggressive = true;
      nextStorage.loadMediaOnTapOnly = true;
      nextStorage.reduceBackgroundSync = true;
    }
    void onUpdateAppSettings({
      ...appSettings,
      storage: nextStorage,
    });
  };

  const renderStatusTicks = (status: FreeChatMessageRecord['status']) => {
    if (status === 'read') {
      return <CheckCheck className="w-3.5 h-3.5 text-[#53BDEB]" />;
    }
    if (status === 'delivered') {
      return <CheckCheck className="w-3.5 h-3.5 text-[#8696A0]" />;
    }
    if (status === 'queued' || status === 'sending') {
      return <Clock className="w-3.5 h-3.5 text-amber-400" />;
    }
    return <Check className="w-3.5 h-3.5 text-[#8696A0]" />;
  };

  return (
    <div className="h-[100dvh] w-full max-w-full overflow-hidden bg-[#0B141A] text-[#E9EDEF] flex flex-col">
      {/* Top Bar */}
      <header className="nx-edge-header z-30 bg-[#111B21]/95 backdrop-blur-md border-b border-[#222E35] py-3 sm:px-5">
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => nav.goBack()}
              aria-label="Back to Nexus Chat"
              className="w-11 h-11 rounded-full bg-[#202C33] hover:bg-[#2A3942] flex items-center justify-center text-[#E9EDEF] transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-[#25D366] shrink-0" />
                <h1 className="text-base sm:text-lg font-display font-bold truncate">
                  NEXUS FREE CHAT
                </h1>
              </div>
              <p className="text-xs text-[#8696A0] truncate">
                {isOnline
                  ? 'Hybrid Online · Unlimited free app messaging'
                  : 'Offline Mode · Bluetooth / Wi-Fi Direct Nearby active'}
                {dataSaverEnabled ? ' · Data Saver ON' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {freeChatConfig.dataSaverAllowed && (
              <button
                type="button"
                onClick={() => toggleStorageFlag('dataSaverEnabled', !dataSaverEnabled)}
                className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
                  dataSaverEnabled
                    ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                    : 'bg-[#202C33] border-[#2A3942] text-[#E9EDEF]'
                }`}
              >
                <Gauge className="w-4 h-4" />
                <span>Data Saver {dataSaverEnabled ? 'ON' : 'OFF'}</span>
              </button>
            )}
            <div
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                isOnline
                  ? 'bg-[#25D366]/10 border-[#25D366]/30 text-[#25D366]'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isOnline ? 'Online' : 'Offline'}</span>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="w-full mt-3 flex gap-2 overflow-x-auto no-scrollbar">
          {[
            { id: 'chat' as FreeChatTab, label: 'Low-Data Chat', icon: MessageSquarePlus },
            { id: 'nearby' as FreeChatTab, label: 'Offline Nearby', icon: Bluetooth },
            {
              id: 'saver' as FreeChatTab,
              label: 'Data Saver',
              icon: Gauge,
            },
            { id: 'zero_rated' as FreeChatTab, label: 'Zero-Rated', icon: Globe2 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-[#182229] text-[#8696A0] hover:text-[#E9EDEF] hover:bg-[#202C33]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {feedback && (
        <div className="w-full px-4 pt-3 safe-x">
          <div
            className={`px-4 py-2.5 rounded-xl text-xs font-semibold border ${
              feedback.kind === 'err'
                ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                : 'bg-[#25D366]/15 border-[#25D366]/30 text-[#25D366]'
            }`}
          >
            {feedback.text}
          </div>
        </div>
      )}

      {quotaExpiredError && (
        <div className="w-full px-4 pt-3 safe-x">
          <div className="px-4 py-3 rounded-xl text-xs font-bold border bg-rose-500/15 border-rose-500/35 text-rose-200 flex items-center justify-between gap-2">
            <span>{FREE_CHAT_EXPIRED_MESSAGE}</span>
            {freeChatConfig.offlineNearbyEnabled && (
              <button
                type="button"
                onClick={() => setActiveTab('nearby')}
                className="px-3 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-[11px] font-bold shrink-0"
              >
                Use Offline Nearby Chat
              </button>
            )}
          </div>
        </div>
      )}

      {!freeChatConfig.freeChatEnabled && (
        <div className="max-w-3xl mx-auto p-6 mt-6 rounded-2xl bg-[#111B21] border border-[#222E35] text-center space-y-2">
          <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
          <h2 className="text-base font-display font-bold">
            NEXUS FREE CHAT is Paused by Admin
          </h2>
          <p className="text-xs text-[#8696A0]">
            Real-time Free Chat messaging is temporarily disabled in Admin Settings. You can still
            inspect queued messages or manage Smart Data Saver preferences.
          </p>
        </div>
      )}

      {/* Main Content Workspace */}
      <main className="nx-fullscreen-scroll p-3 sm:p-4 custom-scrollbar">
        {/* TAB 1: LOW-DATA REAL-TIME CHAT */}
        {activeTab === 'chat' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-full">
            {/* Left Pane: Contacts & Threads */}
            <section
              className={`lg:col-span-4 rounded-2xl bg-[#111B21] border border-[#222E35] flex flex-col overflow-hidden ${
                selectedPeer ? 'hidden lg:flex' : 'flex'
              }`}
            >
              <div className="p-3.5 border-b border-[#222E35] space-y-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={peerQuery}
                    onChange={(e) => void handleSearchPeers(e.target.value)}
                    placeholder="Find contact or @username..."
                    className="w-full h-11 pl-10 pr-3 rounded-xl bg-[#0B141A] border border-[#222E35] text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
                  />
                </div>
                {searchingPeers && (
                  <p className="text-[11px] text-[#8696A0] flex items-center gap-1.5">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Searching username index & saved contacts...</span>
                  </p>
                )}
                {peerResults.length > 0 && (
                  <div className="rounded-xl bg-[#0B141A] border border-[#222E35] divide-y divide-[#222E35] max-h-52 overflow-y-auto">
                    {peerResults.map((u) => (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() =>
                          selectThreadOrPeer({
                            uid: u.uid,
                            name: u.fullName,
                            color: u.avatarColor || '#25D366',
                          })
                        }
                        className="w-full min-h-[44px] px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-[#182229] text-left"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#E9EDEF] truncate">
                            {u.fullName}
                          </p>
                          <p className="text-xs text-[#8696A0] truncate">{u.username}</p>
                        </div>
                        <UserPlus className="w-4 h-4 text-[#25D366] shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-[#222E35]">
                {threads.length === 0 ? (
                  <div className="p-6 text-center space-y-2">
                    <Zap className="w-7 h-7 text-[#25D366] mx-auto opacity-80" />
                    <p className="text-sm font-semibold text-[#E9EDEF]">
                      No Free Chat threads yet
                    </p>
                    <p className="text-xs text-[#8696A0] leading-relaxed">
                      Search a contact or exact @username above to start an ultra-lightweight
                      text conversation (~100 bytes/msg).
                    </p>
                  </div>
                ) : (
                  threads.map((t) => {
                    const otherUid =
                      t.participantIds.find((id) => id !== authUid) || authUid;
                    const name = t.participantNames[otherUid] || 'Nexus User';
                    const color = t.participantColors[otherUid] || '#25D366';
                    const active = selectedThreadId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() =>
                          selectThreadOrPeer({ uid: otherUid, name, color })
                        }
                        className={`w-full min-h-[56px] px-4 py-3 flex items-center gap-3 text-left transition-colors ${
                          active ? 'bg-[#202C33]' : 'hover:bg-[#182229]'
                        }`}
                      >
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-[#0B141A] shrink-0"
                          style={{ backgroundColor: color }}
                        >
                          {name.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-[#E9EDEF] truncate">
                              {name}
                            </p>
                            <span className="text-[11px] text-[#8696A0] tabular-nums shrink-0">
                              {t.lastMessageAtMs
                                ? new Date(t.lastMessageAtMs).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : ''}
                            </span>
                          </div>
                          <p className="text-xs text-[#8696A0] truncate mt-0.5">
                            {t.lastMessageText || 'Ready for low-data messaging'}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* Right Pane: Active Low-Data Thread */}
            <section
              className={`lg:col-span-8 rounded-2xl bg-[#111B21] border border-[#222E35] flex flex-col min-h-[520px] max-h-[76vh] overflow-hidden ${
                selectedPeer ? 'flex' : 'hidden lg:flex'
              }`}
            >
              {!selectedPeer ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center">
                    <Zap className="w-7 h-7" />
                  </div>
                  <h2 className="text-lg font-display font-bold">
                    Free Hybrid Messaging · Zero Subscription Fees
                  </h2>
                  <p className="text-xs text-[#8696A0] max-w-md leading-relaxed">
                    Chat online with no artificial message caps, or switch to Offline Nearby
                    (Bluetooth / Wi-Fi Direct / WebRTC) when mobile data is down. Standard SMS
                    and cellular data plans are billed separately by your telecom provider.
                  </p>
                </div>
              ) : (
                <>
                  <div className="px-4 py-3 bg-[#182229] border-b border-[#222E35] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => nav.goBack()}
                        className="lg:hidden w-10 h-10 rounded-full bg-[#202C33] flex items-center justify-center"
                        aria-label="Back to thread list"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <div
                        className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold text-[#0B141A] shrink-0"
                        style={{ backgroundColor: selectedPeer.color }}
                      >
                        {selectedPeer.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{selectedPeer.name}</p>
                        <p className="text-[11px] text-[#8696A0]">
                          Text-only low-data thread · Max {freeChatConfig.maxFreeMessageChars} chars
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-[#25D366] tabular-nums">
                      {formatBytes(usage.sentBytes)} sent
                    </span>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#0B141A]">
                    {messages.map((m) => {
                      const mine = m.senderUid === authUid;
                      return (
                        <div
                          key={m.id}
                          className={`flex ${mine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                              mine
                                ? 'bg-[#005C4B] text-[#E9EDEF] rounded-br-sm'
                                : 'bg-[#202C33] text-[#E9EDEF] rounded-bl-sm'
                            }`}
                          >
                            <p className="whitespace-pre-wrap break-words">{m.text}</p>
                            <div className="flex items-center justify-end gap-1.5 mt-1 text-[10px] text-[#8696A0] tabular-nums">
                              <span>{m.byteSize} B</span>
                              <span>·</span>
                              <span>
                                {new Date(m.createdAtMs || Date.now()).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                              {mine && renderStatusTicks(m.status)}
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {activeThreadPending.map((q) => (
                      <div key={q.clientMsgId} className="flex justify-end">
                        <div className="max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm bg-[#202C33] border border-amber-500/30 text-[#E9EDEF] rounded-br-sm">
                          <p className="whitespace-pre-wrap break-words">{q.text}</p>
                          <div className="flex items-center justify-end gap-1.5 mt-1 text-[10px] text-amber-300">
                            <Clock className="w-3 h-3" />
                            <span>Queued locally · Auto-retries online</span>
                          </div>
                        </div>
                      </div>
                    ))}
                    <div ref={endRef} />
                  </div>

                  <form
                    onSubmit={(e) => void handleSendFreeMessage(e)}
                    className="p-3 bg-[#182229] border-t border-[#222E35] flex items-center gap-2.5"
                  >
                    <div className="flex-1 relative">
                      <input
                        type="text"
                        maxLength={freeChatConfig.maxFreeMessageChars || 500}
                        value={composerText}
                        onChange={(e) => setComposerText(e.target.value)}
                        placeholder={
                          isOnline
                            ? 'Write lightweight message...'
                            : 'Offline: message will queue safely...'
                        }
                        className="w-full h-11 px-4 pr-16 rounded-xl bg-[#0B141A] border border-[#222E35] text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-[#8696A0] tabular-nums">
                        {computePayloadBytes(composerText)}B
                      </span>
                    </div>
                    <button
                      type="submit"
                      disabled={!composerText.trim() || sending || !freeChatConfig.freeChatEnabled}
                      aria-label="Send Free Chat message"
                      className="w-11 h-11 rounded-xl bg-[#25D366] hover:bg-[#1EC65B] text-[#0B141A] flex items-center justify-center transition-colors disabled:opacity-40 shrink-0"
                    >
                      {sending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                    </button>
                  </form>
                </>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: OFFLINE NEARBY CHAT (BLUETOOTH + WI-FI DIRECT + WEBRTC E2EE) */}
        {activeTab === 'nearby' && (
          <div className="space-y-4">
            {!freeChatConfig.offlineNearbyEnabled ? (
              <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
                Offline Nearby Chat is currently turned off by Admin.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left Column: Radios, Permissions, Battery Optimization & E2EE Identity */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-display font-bold">Nearby Radios & E2EE</h2>
                        <p className="text-[11px] text-[#8696A0] tabular-nums">
                          Device ID: {selfFingerprint || 'Initializing E2EE...'}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold text-[#25D366]">
                        {nearbyCaps.nativeAndroidBridge ? 'Android Native APK' : 'Web Browser'}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleScanBluetooth()}
                        disabled={scanningBle || !nearbyCaps.webBluetooth}
                        className="min-h-[44px] px-3.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-45"
                      >
                        <Bluetooth className="w-4 h-4 text-sky-400" />
                        <span>
                          {scanningBle ? 'Scanning BLE...' : 'Scan Bluetooth (Web BLE)'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleNativeDiscovery()}
                        className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 ${
                          nativeDiscoveryActive
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#202C33] border-[#2A3942] text-[#E9EDEF]'
                        }`}
                      >
                        <Smartphone className="w-4 h-4 text-[#25D366]" />
                        <span>
                          {nativeDiscoveryActive
                            ? 'Stop BT / Wi-Fi Direct'
                            : 'Scan BT & Wi-Fi Direct'}
                        </span>
                      </button>
                    </div>

                    {androidPermStatus && (
                      <p className="text-[11px] text-amber-300 leading-relaxed">
                        {androidPermStatus}
                      </p>
                    )}

                    {nearbyCaps.nativeAndroidBridge && (
                      <div className="p-2.5 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#E9EDEF] flex items-center gap-1.5">
                            <BatteryCharging className="w-3.5 h-3.5 text-[#25D366]" />
                            <span>
                              Battery Optimization:{' '}
                              {nativeTransportState?.batteryOptimizationIgnored
                                ? 'Unrestricted'
                                : 'Standard'}
                            </span>
                          </p>
                          <p className="text-[10px] text-[#8696A0]">
                            BT Radio: {nativeTransportState?.bluetoothEnabled ? 'On' : 'Off'} ·
                            Wi-Fi Direct:{' '}
                            {nativeTransportState?.wifiDirectAvailable ? 'Ready' : 'Unavailable'}
                          </p>
                        </div>
                        {!nativeTransportState?.batteryOptimizationIgnored && (
                          <button
                            type="button"
                            onClick={() => {
                              requestAndroidBatteryExemption();
                              setNativeTransportState(getNativeTransportState());
                            }}
                            className="min-h-[36px] px-2.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-semibold text-[#E9EDEF] shrink-0"
                          >
                            Allow Background
                          </button>
                        )}
                      </div>
                    )}

                    {/* WebRTC Offline Pairing (Zero Internet, Local Wi-Fi / Hotspot) */}
                    <div className="pt-2 border-t border-[#222E35] space-y-2.5">
                      <p className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5">
                        <Radio className="w-3.5 h-3.5 text-[#25D366]" />
                        <span>Offline Direct P2P Pairing (Local Wi-Fi / Hotspot)</span>
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCreateOffer()}
                          className="min-h-[44px] px-3 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
                        >
                          Create Offer Code
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAcceptOffer()}
                          disabled={!rtcRemoteCodeIn.trim()}
                          className="min-h-[44px] px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-semibold disabled:opacity-45"
                        >
                          Join with Offer
                        </button>
                        {rtcState === 'offering' && (
                          <button
                            type="button"
                            onClick={() => void handleCompleteAnswer()}
                            disabled={!rtcRemoteCodeIn.trim()}
                            className="min-h-[44px] px-3 rounded-xl bg-sky-500/20 border border-sky-500/40 text-sky-300 text-xs font-semibold disabled:opacity-45"
                          >
                            Apply Peer Answer
                          </button>
                        )}
                      </div>

                      {(rtcOfferOut || rtcAnswerOut) && (
                        <div className="p-2.5 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-[#25D366]">
                              {rtcAnswerOut ? 'Your Answer Code' : 'Your Offer Code'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(rtcAnswerOut || rtcOfferOut);
                                notify('ok', 'Pairing code copied.');
                              }}
                              className="text-[11px] text-[#8696A0] hover:text-[#E9EDEF] inline-flex items-center gap-1"
                            >
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </button>
                          </div>
                          <p className="text-[10px] font-mono text-[#8696A0] break-all max-h-16 overflow-y-auto">
                            {rtcAnswerOut || rtcOfferOut}
                          </p>
                        </div>
                      )}

                      <textarea
                        rows={2}
                        value={rtcRemoteCodeIn}
                        onChange={(e) => setRtcRemoteCodeIn(e.target.value)}
                        placeholder="Paste peer Offer or Answer code here for offline P2P..."
                        className="w-full p-2.5 rounded-xl bg-[#0B141A] border border-[#222E35] text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
                      />
                    </div>
                  </div>

                  {/* Platform Capability & Telecom Honesty Card */}
                  <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-2.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
                      Web vs Native Android Capabilities
                    </h3>
                    {nearbyCaps.matrix.map((m) => (
                      <div
                        key={m.id}
                        className="p-2.5 rounded-xl bg-[#0B141A] border border-[#222E35] space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#E9EDEF]">{m.label}</span>
                          <span
                            className={
                              m.availableHere ? 'text-[#25D366] font-semibold' : 'text-amber-400'
                            }
                          >
                            {m.availableHere ? 'Supported' : m.runtime}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8696A0] leading-relaxed">{m.detail}</p>
                      </div>
                    ))}
                    <p className="text-[10px] text-[#8696A0] leading-relaxed">
                      Android permissions contract: {ANDROID_NEARBY_PERMISSIONS.join(', ')}. Normal SMS & cellular telecom rates remain separate; nationwide offline messaging without internet or an active telecom agreement is not possible.
                    </p>
                  </div>
                </div>

                {/* Right Column: Consent Requests, Discovered Peers (Connect/Disconnect) & Encrypted Nearby Chat */}
                <div className="lg:col-span-7 rounded-2xl bg-[#111B21] border border-[#222E35] flex flex-col min-h-[520px] overflow-hidden">
                  {/* Incoming Connection Consent Prompt */}
                  {pendingConsentRequests.length > 0 && (
                    <div className="p-3.5 bg-[#182229] border-b border-[#25D366]/40 space-y-2">
                      {pendingConsentRequests.map((req) => (
                        <div
                          key={req.peerId}
                          className="flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-[#E9EDEF] flex items-center gap-1.5">
                              <ShieldCheck className="w-4 h-4 text-[#25D366]" />
                              <span>Connection Request: {req.senderName}</span>
                            </p>
                            <p className="text-[11px] text-[#8696A0] tabular-nums">
                              Transport: {req.transport} · Peer Key: {req.fingerprint || 'ECDH P-256'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleRespondConsentRequest(req, true)}
                              className="min-h-[40px] px-3.5 rounded-xl bg-[#25D366] text-[#0B141A] font-bold"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRespondConsentRequest(req, false)}
                              className="min-h-[40px] px-3.5 rounded-xl bg-[#202C33] hover:bg-rose-500/20 text-rose-300 font-semibold"
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="p-3.5 border-b border-[#222E35] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-display font-bold">
                        Discovered Nearby Devices ({nearbyPeers.length})
                      </h3>
                      <div className="flex items-center gap-2 text-[11px]">
                        {isOnline && (
                          <button
                            type="button"
                            disabled={syncingNearbyCloud}
                            onClick={() => void handleSyncNearbyToCloud()}
                            className="min-h-[32px] px-2.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <CloudUpload className="w-3.5 h-3.5 text-[#25D366]" />
                            <span>
                              {syncingNearbyCloud ? 'Syncing...' : 'Sync Nearby to Cloud'}
                            </span>
                          </button>
                        )}
                        <span className="text-[#8696A0] tabular-nums">
                          {nearbyPeers.filter((p) => p.connected).length} connected
                        </span>
                      </div>
                    </div>

                    {nearbyPeers.length === 0 ? (
                      <p className="text-xs text-[#8696A0]">
                        No nearby devices discovered yet. Tap Scan BT & Wi-Fi Direct inside the Android APK, pair via WebRTC local Wi-Fi, scan Web BLE, or open a second browser tab.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-44 overflow-y-auto">
                        {nearbyPeers.map((p) => {
                          const safety = safetyCodeByPeer[p.peerId];
                          const isSelected = selectedNearbyPeerId === p.peerId;
                          const queuedCount = nearbyMessages.filter(
                            (m) => m.direction === 'out' && m.status === 'queued' && m.peerId === p.peerId
                          ).length;
                          return (
                            <div
                              key={p.peerId}
                              onClick={() => setSelectedNearbyPeerId(p.peerId)}
                              className={`p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#25D366]/10 border-[#25D366]'
                                  : 'bg-[#0B141A] border-[#222E35] hover:border-[#2A3942]'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#E9EDEF] truncate">
                                  {p.name}
                                </p>
                                <p className="text-[10px] text-[#8696A0] tabular-nums">
                                  {p.transport} ·{' '}
                                  {p.connected
                                    ? 'Connected Encrypted'
                                    : p.connectionState === 'connecting'
                                      ? 'Awaiting Consent...'
                                      : 'Disconnected / Ready'}
                                  {safety ? ` · Safety Code: ${safety}` : ''}
                                  {queuedCount > 0 ? ` · ${queuedCount} queued` : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {p.connected ? (
                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      handleDisconnectPeer(p);
                                    }}
                                    className="min-h-[36px] px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[11px] font-semibold inline-flex items-center gap-1"
                                  >
                                    <Unplug className="w-3 h-3" />
                                    <span>Disconnect</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      void handleConnectPeerWithConsent(p);
                                    }}
                                    className="min-h-[36px] px-3 rounded-lg bg-[#25D366] hover:bg-[#1EC65B] text-[#0B141A] text-[11px] font-bold"
                                  >
                                    {p.connectionState === 'disconnected' ? 'Reconnect' : 'Connect'}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex-1 p-4 space-y-2.5 overflow-y-auto bg-[#0B141A]">
                    {nearbyMessages.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-[#8696A0] text-center py-12">
                        Nearby messages use ECDH P-256 + AES-256-GCM encryption, store undelivered packets locally if disconnected, and sync deduplicated to Firebase when internet returns.
                      </div>
                    ) : (
                      nearbyMessages.map((pkt) => (
                        <div
                          key={pkt.packetId}
                          className={`flex ${
                            pkt.direction === 'out' ? 'justify-end' : 'justify-start'
                          }`}
                        >
                          <div
                            className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm ${
                              pkt.direction === 'out'
                                ? 'bg-[#005C4B] text-[#E9EDEF]'
                                : 'bg-[#202C33] text-[#E9EDEF]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[10px] text-[#25D366] font-semibold">
                                {pkt.senderName}
                              </p>
                              {pkt.encrypted && (
                                <Lock
                                  className="w-3 h-3 text-[#25D366]"
                                  aria-label="Encrypted AES-256-GCM"
                                />
                              )}
                            </div>
                            <p className="whitespace-pre-wrap break-words mt-0.5">{pkt.text}</p>
                            <p className="text-[10px] text-[#8696A0] mt-1 text-right tabular-nums">
                              {pkt.transport} · {pkt.status}
                              {pkt.syncedToCloud
                                ? ' · Synced to Firebase'
                                : pkt.syncStatus === 'pending_cloud'
                                  ? ' · Pending Cloud Sync'
                                  : ''}
                            </p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <form
                    onSubmit={(e) => void handleSendNearbyMessage(e)}
                    className="p-3 bg-[#182229] border-t border-[#222E35] flex items-center gap-2"
                  >
                    <input
                      type="text"
                      maxLength={500}
                      value={nearbyInput}
                      onChange={(e) => setNearbyInput(e.target.value)}
                      placeholder={
                        selectedNearbyPeerId
                          ? 'Send E2EE offline nearby message...'
                          : 'Select or connect a nearby device above...'
                      }
                      className="flex-1 h-11 px-4 rounded-xl bg-[#0B141A] border border-[#222E35] text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
                    />
                    <button
                      type="submit"
                      disabled={!nearbyInput.trim()}
                      className="w-11 h-11 rounded-xl bg-[#25D366] text-[#0B141A] flex items-center justify-center disabled:opacity-40"
                      aria-label="Send nearby packet"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: SMART DATA SAVER & MESSAGE QUEUE */}
        {activeTab === 'saver' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-6 rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-display font-bold">Smart Data Saver</h2>
                  <p className="text-xs text-[#8696A0] mt-0.5">
                    Conserves mobile data across both regular Chats and NEXUS FREE CHAT.
                  </p>
                </div>
                <span className="text-xs font-bold text-[#25D366] tabular-nums">
                  {formatBytes(usage.savedBytes)} saved
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35]">
                  <p className="text-[#8696A0]">Sent Data</p>
                  <p className="font-bold text-sm tabular-nums mt-0.5">
                    {formatBytes(usage.sentBytes + usage.mediaUploadedBytes)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35]">
                  <p className="text-[#8696A0]">Received</p>
                  <p className="font-bold text-sm tabular-nums mt-0.5">
                    {formatBytes(usage.receivedBytes + usage.mediaDownloadedBytes)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35]">
                  <p className="text-[#8696A0]">Compressed Saved</p>
                  <p className="font-bold text-sm text-[#25D366] tabular-nums mt-0.5">
                    {formatBytes(usage.savedBytes)}
                  </p>
                </div>
              </div>

              {[
                {
                  key: 'dataSaverEnabled' as const,
                  title: 'Enable Smart Data Saver',
                  subtitle:
                    'Stops auto-downloads, compresses outgoing photos, and minimizes background sync.',
                  checked: Boolean(appSettings.storage.dataSaverEnabled),
                },
                {
                  key: 'loadMediaOnTapOnly' as const,
                  title: 'Load Media Only on Tap',
                  subtitle:
                    'Incoming images, videos, voice notes, and files remain paused until tapped.',
                  checked: Boolean(
                    appSettings.storage.loadMediaOnTapOnly ??
                      appSettings.storage.dataSaverEnabled
                  ),
                },
                {
                  key: 'compressImagesAggressive' as const,
                  title: 'Compress Images Before Upload',
                  subtitle: 'Resize photos to 640px JPEG (~56% quality) before Storage upload.',
                  checked: Boolean(
                    appSettings.storage.compressImagesAggressive ??
                      appSettings.storage.dataSaverEnabled
                  ),
                },
                {
                  key: 'reduceBackgroundSync' as const,
                  title: 'Reduce Background Sync & Typing Pings',
                  subtitle: 'Suppress real-time typing writes and extra background listeners.',
                  checked: Boolean(
                    appSettings.storage.reduceBackgroundSync ??
                      appSettings.storage.dataSaverEnabled
                  ),
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-4 py-2.5 border-t border-[#222E35]"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#E9EDEF]">{item.title}</p>
                    <p className="text-xs text-[#8696A0] mt-0.5">{item.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.checked}
                    disabled={!freeChatConfig.dataSaverAllowed}
                    onClick={() => toggleStorageFlag(item.key, !item.checked)}
                    className={`relative w-12 h-7 rounded-full transition-colors shrink-0 disabled:opacity-40 ${
                      item.checked ? 'bg-[#25D366]' : 'bg-[#2A3942]'
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white transition-transform ${
                        item.checked ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              ))}
            </div>

            <div className="lg:col-span-6 rounded-2xl bg-[#111B21] border border-[#222E35] p-5 flex flex-col">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#222E35]">
                <div>
                  <h2 className="text-base font-display font-bold">
                    Offline Message Queue ({pendingQueue.length})
                  </h2>
                  <p className="text-xs text-[#8696A0]">
                    Idempotent client IDs ensure zero duplicate messages on retry.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSyncQueue()}
                  disabled={!isOnline || syncingQueue || pendingQueue.length === 0}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingQueue ? 'animate-spin' : ''}`} />
                  <span>Sync All</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-[#222E35] mt-2">
                {pendingQueue.length === 0 ? (
                  <div className="py-12 text-center space-y-2">
                    <ShieldCheck className="w-7 h-7 text-[#25D366] mx-auto" />
                    <p className="text-sm font-semibold">All messages synchronized</p>
                    <p className="text-xs text-[#8696A0]">
                      Messages written while offline stay here until safely delivered to Firestore.
                    </p>
                  </div>
                ) : (
                  pendingQueue.map((item) => (
                    <div
                      key={item.clientMsgId}
                      className="py-3 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#25D366]">
                          To {item.recipientName}
                        </p>
                        <p className="text-sm text-[#E9EDEF] break-words mt-0.5">{item.text}</p>
                        <p className="text-[11px] text-[#8696A0] mt-1">
                          Retries: {item.retryCount} · {item.lastError || 'Queued'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = removeFreeChatPending(authUid, item.clientMsgId);
                          setPendingQueue(next);
                        }}
                        aria-label="Discard queued message"
                        className="w-10 h-10 rounded-xl bg-[#202C33] hover:bg-rose-500/20 text-[#8696A0] hover:text-rose-300 flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: ZERO-RATED CARRIER READINESS */}
        {activeTab === 'zero_rated' && (
          <div className="max-w-3xl mx-auto rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                  <Globe2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-display font-bold">
                    Zero-Rated Mobile Operator Architecture
                  </h2>
                  <p className="text-xs text-[#8696A0] mt-0.5">
                    Checks live server readiness at /api/free-chat/carrier-config.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void checkCarrierReadiness()}
                disabled={carrierStatus.loading}
                className="min-h-[44px] px-4 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold inline-flex items-center gap-2"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${carrierStatus.loading ? 'animate-spin' : ''}`}
                />
                <span>Check Carrier Status</span>
              </button>
            </div>

            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-4 flex items-start gap-3 text-xs text-amber-200 leading-relaxed">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-amber-100">Carrier Billing Transparency</p>
                <p className="mt-1">
                  No app can grant free internet on cellular networks without an active commercial
                  zero-rating partnership with your mobile operator. Without a verified agreement,
                  standard mobile data or Wi-Fi charges apply (mitigated here via Smart Data Saver).
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35]">
                <p className="text-[#8696A0]">Operator Agreement Status</p>
                <p
                  className={`text-sm font-bold mt-1 ${
                    carrierStatus.zeroRatedActive ? 'text-[#25D366]' : 'text-amber-300'
                  }`}
                >
                  {carrierStatus.zeroRatedActive
                    ? `Verified (${carrierStatus.partnerName})`
                    : 'Not Active — Standard Data Mode'}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35]">
                <p className="text-[#8696A0]">Configured Gateway</p>
                <p className="text-sm font-bold text-[#E9EDEF] mt-1 truncate">
                  {carrierStatus.endpointUrl || 'Awaiting operator whitelisting'}
                </p>
              </div>
            </div>

            <p className="text-xs text-[#8696A0] leading-relaxed">
              {carrierStatus.disclaimer}
            </p>
          </div>
        )}
      </main>
    </div>
  );
};
