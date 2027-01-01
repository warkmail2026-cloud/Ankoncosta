import QRCode from 'qrcode';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { apiFetch } from './apiClient';
import type {
  NameDropAbuseReport,
  NameDropAdminConfig,
  NameDropAdminStats,
  NameDropExchangedCard,
  NameDropFieldSelection,
  NameDropHistoryRecord,
  NameDropPlatformType,
  NameDropSessionView,
  NameDropShareIntent,
  NameDropTransportMethod,
  PublicUserRecord,
  UserProfile,
} from '../types';

export interface NameDropDeviceCapabilities {
  os: 'android' | 'ios' | 'desktop';
  runtime: 'native_apk' | 'native_ios' | 'pwa' | 'web';
  platformType: NameDropPlatformType;
  nfcSupported: boolean;
  nfcEnabled: boolean;
  webNfcSupported: boolean;
  nearbyBleSupported: boolean;
  blePermissionsGranted: boolean;
  wifiDirectSupported: boolean;
  cameraQrSupported: boolean;
  shareSheetSupported: boolean;
  recommendedTransport: NameDropTransportMethod;
  explanation: string;
}

interface AndroidNameDropNativeBridge {
  getCapabilitiesJson?: () => string;
  openNfcSettings?: () => boolean;
  startNfcSession?: (pairingUrl: string) => boolean;
  stopNfcSession?: () => void;
  startBleDiscovery?: (shortCode: string) => boolean;
  stopBleDiscovery?: () => void;
  stopAll?: () => void;
}

interface AndroidNativeAppBridge {
  isNativeApk?: () => boolean;
}

interface IosCapacitorNameDropPlugin {
  getCapabilities?: () => Promise<{
    nfcHardware?: boolean;
    nfcEnabled?: boolean;
    multipeerSupported?: boolean;
  }>;
  triggerHaptic?: (opts: { style: 'medium' | 'success' | 'error' }) => Promise<void>;
  startNearbyDiscovery?: (opts: { shortCode: string }) => Promise<{ started?: boolean }>;
  stopNearbyDiscovery?: () => Promise<{ stopped?: boolean }>;
  startNfcScan?: () => Promise<{ started?: boolean }>;
}

interface WebNdefRecordLike {
  recordType?: string;
  data?: DataView;
}

interface WebNdefReadingEventLike {
  message?: {
    records?: WebNdefRecordLike[];
  };
}

interface WebNdefReaderLike {
  scan: (opts?: { signal?: AbortSignal }) => Promise<void>;
  write: (msg: { records: Array<{ recordType: string; data: string }> }) => Promise<void>;
  addEventListener: (type: string, listener: (ev: WebNdefReadingEventLike) => void) => void;
}

function getAndroidBridge(): AndroidNameDropNativeBridge | undefined {
  return (window as unknown as { NexusNativeNameDrop?: AndroidNameDropNativeBridge })
    .NexusNativeNameDrop;
}

function getIosPlugin(): IosCapacitorNameDropPlugin | undefined {
  const cap = (window as unknown as { Capacitor?: { Plugins?: { NexusNameDrop?: IosCapacitorNameDropPlugin }; isNativePlatform?: () => boolean } }).Capacitor;
  return cap?.Plugins?.NexusNameDrop;
}

export function detectNameDropCapabilities(): NameDropDeviceCapabilities {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isAndroid = /android/i.test(ua);
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const os: 'android' | 'ios' | 'desktop' = isAndroid ? 'android' : isIos ? 'ios' : 'desktop';

  const androidAppBridge = (window as unknown as { NexusNativeApp?: AndroidNativeAppBridge })
    .NexusNativeApp;
  const androidNameDropBridge = getAndroidBridge();
  const isNativeApk = Boolean(androidAppBridge?.isNativeApk?.() || androidNameDropBridge);

  const capObj = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } }).Capacitor;
  const isNativeIos = Boolean(capObj?.isNativePlatform?.() && capObj?.getPlatform?.() === 'ios');

  const isStandalonePwa =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true);

  const runtime: NameDropDeviceCapabilities['runtime'] = isNativeApk
    ? 'native_apk'
    : isNativeIos
      ? 'native_ios'
      : isStandalonePwa
        ? 'pwa'
        : 'web';

  const platformType: NameDropPlatformType = isNativeApk
    ? 'android_apk'
    : isNativeIos
      ? 'ios_native'
      : os === 'android'
        ? 'android_web'
        : os === 'ios'
          ? 'ios_web'
          : 'desktop_web';

  let nfcHardware = false;
  let nfcEnabled = false;
  let nearbyBleSupported = false;
  let blePermissionsGranted = false;
  let wifiDirectSupported = false;

  if (androidNameDropBridge?.getCapabilitiesJson) {
    try {
      const parsed = JSON.parse(androidNameDropBridge.getCapabilitiesJson()) as {
        nfcHardware?: boolean;
        nfcEnabled?: boolean;
        bluetoothEnabled?: boolean;
        blePermissionsGranted?: boolean;
        wifiDirectSupported?: boolean;
      };
      nfcHardware = Boolean(parsed.nfcHardware);
      nfcEnabled = Boolean(parsed.nfcEnabled);
      nearbyBleSupported = Boolean(parsed.bluetoothEnabled);
      blePermissionsGranted = Boolean(parsed.blePermissionsGranted);
      wifiDirectSupported = Boolean(parsed.wifiDirectSupported);
    } catch {
      // ignore native bridge JSON parse error
    }
  }

  const webNfcSupported = typeof window !== 'undefined' && 'NDEFReader' in window && window.isSecureContext;
  if (webNfcSupported) {
    nfcHardware = true;
    nfcEnabled = true;
  }

  if (isNativeIos) {
    nearbyBleSupported = true;
    blePermissionsGranted = true;
  }

  const cameraQrSupported =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  const shareSheetSupported =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  let recommendedTransport: NameDropTransportMethod = 'qr';
  let explanation = '';

  if (isNativeApk && nfcHardware && nfcEnabled) {
    recommendedTransport = 'nfc';
    explanation =
      'Android APK detected with NFC & BLE active. Tap Android phones back-to-back or scan QR to pair with iPhone.';
  } else if (isNativeApk) {
    recommendedTransport = nearbyBleSupported ? 'nearby_ble' : 'qr';
    explanation = nfcHardware
      ? 'NFC hardware is present but disabled in Android Settings. Enable NFC, use Nearby BLE, or share QR with any phone.'
      : 'Use Nearby BLE or instant QR Code to pair with nearby Android and iPhone devices.';
  } else if (webNfcSupported) {
    recommendedTransport = 'nfc';
    explanation =
      'Chrome Web NFC is available on this Android device. For iPhones or non-NFC phones, use Camera QR or Pairing Code.';
  } else if (os === 'ios' && isNativeIos) {
    recommendedTransport = 'nearby_ble';
    explanation =
      'Native iOS Multipeer & CoreNFC active for iPhones. Use QR Scan or Pairing Link for seamless iPhone-to-Android sharing.';
  } else if (os === 'ios') {
    recommendedTransport = 'qr';
    explanation =
      'iOS Safari/PWA blocks passive background NFC & Bluetooth discovery. Use Camera QR Scan or Pairing Link for instant NameDrop.';
  } else {
    recommendedTransport = 'qr';
    explanation =
      'Standard desktop web browsers cannot detect physical phone proximity directly. Use QR Code or the 6-character Pairing Code.';
  }

  return {
    os,
    runtime,
    platformType,
    nfcSupported: nfcHardware,
    nfcEnabled,
    webNfcSupported,
    nearbyBleSupported,
    blePermissionsGranted,
    wifiDirectSupported,
    cameraQrSupported,
    shareSheetSupported,
    recommendedTransport,
    explanation,
  };
}

export function triggerNameDropHaptic(style: 'pulse' | 'success' | 'error' = 'pulse'): void {
  const iosPlugin = getIosPlugin();
  if (iosPlugin?.triggerHaptic) {
    void iosPlugin.triggerHaptic({
      style: style === 'pulse' ? 'medium' : style,
    }).catch(() => {});
  }
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (style === 'success') {
      navigator.vibrate([30, 40, 65]);
    } else if (style === 'error') {
      navigator.vibrate([70, 50, 70]);
    } else {
      navigator.vibrate(28);
    }
  } catch {
    // ignore browser vibration restriction
  }
}

export function openNativeNfcSettings(): boolean {
  return Boolean(getAndroidBridge()?.openNfcSettings?.());
}

export function startNativeProximitySensors(params: {
  shortCode: string;
  pairingUrl: string;
  allowNfc: boolean;
  allowNearby: boolean;
}): { nfcStarted: boolean; nearbyStarted: boolean } {
  let nfcStarted = false;
  let nearbyStarted = false;

  const androidBridge = getAndroidBridge();
  if (androidBridge) {
    if (params.allowNfc && androidBridge.startNfcSession) {
      nfcStarted = androidBridge.startNfcSession(params.pairingUrl);
    }
    if (params.allowNearby && androidBridge.startBleDiscovery && params.shortCode) {
      nearbyStarted = androidBridge.startBleDiscovery(params.shortCode);
    }
  }

  const iosPlugin = getIosPlugin();
  if (iosPlugin) {
    if (params.allowNearby && iosPlugin.startNearbyDiscovery && params.shortCode) {
      void iosPlugin.startNearbyDiscovery({ shortCode: params.shortCode }).catch(() => {});
      nearbyStarted = true;
    }
  }

  return { nfcStarted, nearbyStarted };
}

export function stopNativeProximitySensors(): void {
  try {
    getAndroidBridge()?.stopAll?.();
  } catch {
    // ignore
  }
  try {
    void getIosPlugin()?.stopNearbyDiscovery?.().catch(() => {});
  } catch {
    // ignore
  }
}

export async function triggerIosCoreNfcScan(): Promise<boolean> {
  const iosPlugin = getIosPlugin();
  if (!iosPlugin?.startNfcScan) return false;
  try {
    await iosPlugin.startNfcScan();
    return true;
  } catch {
    return false;
  }
}

export async function startWebNfcScan(
  signal: AbortSignal,
  onRawToken: (raw: string) => void
): Promise<boolean> {
  const NDEFReaderCtor = (window as unknown as { NDEFReader?: new () => WebNdefReaderLike }).NDEFReader;
  if (!NDEFReaderCtor || !window.isSecureContext) return false;
  const reader = new NDEFReaderCtor();
  reader.addEventListener('reading', (event) => {
    const records = event?.message?.records || [];
    for (const rec of records) {
      if (!rec.data) continue;
      try {
        const text = new TextDecoder().decode(rec.data);
        if (text && (text.includes('nxnd=') || text.startsWith('nd1.') || text.startsWith('nexus-namedrop://'))) {
          onRawToken(text.trim());
          return;
        }
      } catch {
        // ignore decode error on unrecognized record
      }
    }
  });
  await reader.scan({ signal });
  return true;
}

export async function writeWebNfcUrl(url: string): Promise<void> {
  const NDEFReaderCtor = (window as unknown as { NDEFReader?: new () => WebNdefReaderLike }).NDEFReader;
  if (!NDEFReaderCtor || !window.isSecureContext) {
    throw new Error('Web NFC writing is only supported on Chrome Android over HTTPS.');
  }
  const reader = new NDEFReaderCtor();
  await reader.write({
    records: [{ recordType: 'url', data: url }],
  });
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required to use NEXUS NameDrop Pro.');
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export const DEFAULT_NAMEDROP_FIELD_SELECTION: NameDropFieldSelection = {
  photo: true,
  displayName: true,
  nexusId: true,
  username: true,
  phone: false,
  email: false,
  bio: true,
  profileLink: true,
  qrCard: true,
};

export function buildParticipantProfilePayload(
  profile: UserProfile,
  uid: string,
  isVerified: boolean
) {
  const handle = (profile.username || `user_${uid.slice(0, 6)}`).replace(/^@+/, '');
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://nexuschatx.app';
  return {
    uid,
    nexusId: `NX-${uid.slice(0, 8).toUpperCase()}`,
    displayName: profile.name || 'NEXUS Member',
    username: `@${handle}`,
    avatarUrl: profile.avatar || '',
    avatarColor: profile.avatarColor || '#00A884',
    verified: Boolean(isVerified || profile.verified),
    bio: profile.about || '',
    phone: profile.phone || '',
    email: profile.email || '',
    profileLink: `${origin}/?user=${encodeURIComponent(handle)}`,
    qrToken: `u:${uid}`,
  };
}

export async function fetchNameDropPublicConfig(): Promise<NameDropAdminConfig> {
  const resp = await apiFetch('/api/namedrop/config');
  const data = (await resp.json()) as { ok?: boolean; config?: NameDropAdminConfig; error?: string };
  if (!resp.ok || !data.ok || !data.config) {
    throw new Error(data.error || 'Failed to load NameDrop settings.');
  }
  return data.config;
}

export async function createNameDropSession(params: {
  profile: UserProfile;
  uid: string;
  isVerified: boolean;
  platform: NameDropPlatformType;
  transport: NameDropTransportMethod;
  intent: NameDropShareIntent;
  selectedFields: NameDropFieldSelection;
}): Promise<NameDropSessionView> {
  const headers = await getBearerHeaders();
  const origin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const resp = await apiFetch('/api/namedrop/session/create', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      platform: params.platform,
      transport: params.transport,
      intent: params.intent,
      selectedFields: params.selectedFields,
      origin,
      profile: buildParticipantProfilePayload(params.profile, params.uid, params.isVerified),
    }),
  });
  const data = (await resp.json()) as { ok?: boolean; session?: NameDropSessionView; error?: string };
  if (!resp.ok || !data.ok || !data.session) {
    throw new Error(data.error || 'Could not start NameDrop session.');
  }
  return data.session;
}

export async function joinNameDropSession(params: {
  rawInput: string;
  profile: UserProfile;
  uid: string;
  isVerified: boolean;
  platform: NameDropPlatformType;
  transport?: NameDropTransportMethod;
  intent: NameDropShareIntent;
  selectedFields: NameDropFieldSelection;
}): Promise<NameDropSessionView> {
  const headers = await getBearerHeaders();
  const origin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const resp = await apiFetch('/api/namedrop/session/join', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      rawInput: params.rawInput,
      platform: params.platform,
      transport: params.transport,
      intent: params.intent,
      selectedFields: params.selectedFields,
      origin,
      profile: buildParticipantProfilePayload(params.profile, params.uid, params.isVerified),
    }),
  });
  const data = (await resp.json()) as { ok?: boolean; session?: NameDropSessionView; error?: string };
  if (!resp.ok || !data.ok || !data.session) {
    throw new Error(data.error || 'Unable to connect to NameDrop session.');
  }
  return data.session;
}

export async function updateNameDropSelection(params: {
  sessionId: string;
  intent: NameDropShareIntent;
  selectedFields: NameDropFieldSelection;
}): Promise<NameDropSessionView> {
  const headers = await getBearerHeaders();
  const resp = await apiFetch(
    `/api/namedrop/session/${encodeURIComponent(params.sessionId)}/selection`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        intent: params.intent,
        selectedFields: params.selectedFields,
      }),
    }
  );
  const data = (await resp.json()) as { ok?: boolean; session?: NameDropSessionView; error?: string };
  if (!resp.ok || !data.ok || !data.session) {
    throw new Error(data.error || 'Unable to update shared fields.');
  }
  return data.session;
}

export async function respondToNameDropSession(params: {
  sessionId: string;
  action: 'approve' | 'reject';
  intent?: NameDropShareIntent;
  selectedFields?: NameDropFieldSelection;
  reason?: string;
}): Promise<NameDropSessionView> {
  const headers = await getBearerHeaders();
  const resp = await apiFetch(
    `/api/namedrop/session/${encodeURIComponent(params.sessionId)}/respond`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: params.action,
        intent: params.intent,
        selectedFields: params.selectedFields,
        reason: params.reason,
      }),
    }
  );
  const data = (await resp.json()) as { ok?: boolean; session?: NameDropSessionView; error?: string };
  if (!resp.ok || !data.ok || !data.session) {
    throw new Error(data.error || 'Unable to confirm NameDrop exchange.');
  }
  return data.session;
}

export async function fetchNameDropSessionState(sessionId: string): Promise<NameDropSessionView> {
  const headers = await getBearerHeaders();
  const resp = await apiFetch(`/api/namedrop/session/${encodeURIComponent(sessionId)}`, {
    headers,
  });
  const data = (await resp.json()) as { ok?: boolean; session?: NameDropSessionView; error?: string };
  if (!resp.ok || !data.ok || !data.session) {
    throw new Error(data.error || 'Session unavailable.');
  }
  return data.session;
}

export async function submitNameDropAbuseReport(params: {
  sessionId: string;
  reportedUid: string;
  reason: string;
  transport: NameDropTransportMethod;
}): Promise<void> {
  const headers = await getBearerHeaders();
  const resp = await apiFetch('/api/namedrop/report', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await resp.json()) as { ok?: boolean; error?: string };
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Unable to submit report.');
  }
}

export function subscribeNameDropSessionStream(
  sessionId: string,
  onUpdate: (session: NameDropSessionView) => void,
  onError?: (err: Error) => void
): () => void {
  const controller = new AbortController();
  let stopped = false;

  const connect = async () => {
    try {
      const user = auth.currentUser;
      if (!user) return;
      const token = await user.getIdToken();
      const resp = await apiFetch(`/api/namedrop/session/${encodeURIComponent(sessionId)}/stream`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      });
      if (!resp.ok || !resp.body) {
        throw new Error('Live stream unavailable.');
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';
        for (const evt of events) {
          const lines = evt.split('\n');
          for (const line of lines) {
            if (line.startsWith('data: ')) {
              try {
                const parsed = JSON.parse(line.slice(6)) as NameDropSessionView;
                onUpdate(parsed);
              } catch {
                // ignore malformed SSE chunk
              }
            }
          }
        }
      }
    } catch (err) {
      if (stopped || controller.signal.aborted) return;
      onError?.(err instanceof Error ? err : new Error('Connection interrupted.'));
    }
  };

  void connect();

  // Lightweight safety poll every 2.5s only while active in case intermediate proxy buffers SSE
  const intervalId = window.setInterval(() => {
    if (stopped) return;
    void fetchNameDropSessionState(sessionId)
      .then((view) => {
        if (!stopped) onUpdate(view);
      })
      .catch(() => {});
  }, 2500);

  return () => {
    stopped = true;
    window.clearInterval(intervalId);
    controller.abort();
  };
}

export async function generateNameDropQrDataUrl(qrLink: string): Promise<string> {
  return await QRCode.toDataURL(qrLink, {
    width: 320,
    margin: 2,
    color: {
      dark: '#0B141A',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'M',
  });
}

export function subscribeNameDropHistory(
  uid: string,
  onData: (records: NameDropHistoryRecord[]) => void
): () => void {
  const q = query(
    collection(db, 'users', uid, 'namedrop_history'),
    orderBy('connectedAtMs', 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: NameDropHistoryRecord[] = snapshot.docs.map((d) => {
        const raw = d.data() as Partial<NameDropHistoryRecord>;
        return {
          id: raw.id || d.id,
          uid: raw.uid || uid,
          peerUid: raw.peerUid || '',
          peerNexusId: raw.peerNexusId || '',
          displayName: raw.displayName || 'NEXUS Contact',
          username: raw.username || '@friend',
          avatarUrl: raw.avatarUrl || undefined,
          avatarColor: raw.avatarColor || '#00A884',
          verified: Boolean(raw.verified),
          bio: raw.bio || undefined,
          phone: raw.phone || undefined,
          email: raw.email || undefined,
          profileLink: raw.profileLink || undefined,
          transport: raw.transport || 'qr',
          direction: raw.direction || 'mutual',
          sharedFields: Array.isArray(raw.sharedFields) ? raw.sharedFields : [],
          connectedAtMs: Number(raw.connectedAtMs) || Date.now(),
        };
      });
      onData(list);
    },
    () => {}
  );
}

export async function saveNameDropHistoryRecord(
  uid: string,
  sessionId: string,
  card: NameDropExchangedCard,
  transport: NameDropTransportMethod,
  direction: 'sent' | 'received' | 'mutual'
): Promise<void> {
  const id = `nd_${sessionId}`;
  const docPayload: Record<string, unknown> = {
    id,
    uid,
    peerUid: card.uid,
    peerNexusId: card.nexusId,
    displayName: card.displayName.slice(0, 80),
    username: card.username.slice(0, 60),
    avatarColor: card.avatarColor || '#00A884',
    verified: Boolean(card.verified),
    transport,
    direction,
    sharedFields: card.sharedFields,
    connectedAtMs: card.exchangedAtMs || Date.now(),
  };
  if (card.avatarUrl && card.avatarUrl.length <= 65000) docPayload.avatarUrl = card.avatarUrl;
  if (card.bio) docPayload.bio = card.bio.slice(0, 220);
  if (card.phone) docPayload.phone = card.phone.slice(0, 40);
  if (card.email) docPayload.email = card.email.slice(0, 120);
  if (card.profileLink) docPayload.profileLink = card.profileLink.slice(0, 240);

  await setDoc(doc(db, 'users', uid, 'namedrop_history', id), docPayload);
}

export async function deleteNameDropHistoryRecord(uid: string, recordId: string): Promise<void> {
  await deleteDoc(doc(db, 'users', uid, 'namedrop_history', recordId));
}

export function exchangedCardToPublicUserRecord(card: NameDropExchangedCard): PublicUserRecord {
  const cleanUser = card.username.replace(/^@+/, '');
  return {
    uid: card.uid,
    fullName: card.displayName,
    username: card.username.startsWith('@') ? card.username : `@${cleanUser}`,
    usernameLower: cleanUser.toLowerCase(),
    avatarUrl: card.avatarUrl,
    avatarColor: card.avatarColor || '#00A884',
    about: card.bio || '',
    verified: Boolean(card.verified),
    online: false,
    lastSeenText: 'Connected via NameDrop',
    createdAtText: new Date(card.exchangedAtMs).toLocaleDateString(),
    profileComplete: true,
  };
}

// =========================================================================
// ADMIN API HELPERS
// =========================================================================
export async function fetchNameDropAdminDashboard(): Promise<{
  config: NameDropAdminConfig;
  stats: NameDropAdminStats;
  reports: NameDropAbuseReport[];
}> {
  const headers = await getBearerHeaders();
  const resp = await apiFetch('/api/namedrop/admin/dashboard', { headers });
  const data = (await resp.json()) as {
    ok?: boolean;
    config?: NameDropAdminConfig;
    stats?: NameDropAdminStats;
    reports?: NameDropAbuseReport[];
    error?: string;
  };
  if (!resp.ok || !data.ok || !data.config || !data.stats) {
    throw new Error(data.error || 'Failed to load NameDrop admin dashboard.');
  }
  return {
    config: data.config,
    stats: data.stats,
    reports: data.reports || [],
  };
}

export async function saveNameDropAdminConfig(
  patch: Partial<NameDropAdminConfig>
): Promise<NameDropAdminConfig> {
  const headers = await getBearerHeaders();
  const resp = await apiFetch('/api/namedrop/admin/config', {
    method: 'PUT',
    headers,
    body: JSON.stringify(patch),
  });
  const data = (await resp.json()) as {
    ok?: boolean;
    config?: NameDropAdminConfig;
    error?: string;
  };
  if (!resp.ok || !data.ok || !data.config) {
    throw new Error(data.error || 'Failed to save NameDrop config.');
  }
  return data.config;
}

export async function updateNameDropAbuseReportStatus(
  reportId: string,
  status: 'resolved' | 'dismissed' | 'open'
): Promise<void> {
  const headers = await getBearerHeaders();
  const resp = await apiFetch(
    `/api/namedrop/admin/reports/${encodeURIComponent(reportId)}/status`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ status }),
    }
  );
  const data = (await resp.json()) as { ok?: boolean; error?: string };
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Failed to update report status.');
  }
}
