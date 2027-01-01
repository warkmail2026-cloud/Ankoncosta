import { AppSettings, MessageType } from '../types';

export interface NetworkUsageStats {
  sentMessages: number;
  receivedMessages: number;
  sentBytes: number;
  receivedBytes: number;
  mediaUploadedBytes: number;
  mediaDownloadedBytes: number;
  callBytes: number;
  savedBytes: number;
  lastResetAtMs: number;
}

const DEFAULT_USAGE = (): NetworkUsageStats => ({
  sentMessages: 0,
  receivedMessages: 0,
  sentBytes: 0,
  receivedBytes: 0,
  mediaUploadedBytes: 0,
  mediaDownloadedBytes: 0,
  callBytes: 0,
  savedBytes: 0,
  lastResetAtMs: Date.now(),
});

function storageKey(uid: string): string {
  return `cwf_network_usage_${uid || 'anon'}`;
}

export function getNetworkUsage(uid: string): NetworkUsageStats {
  if (typeof localStorage === 'undefined') return DEFAULT_USAGE();
  try {
    const raw = localStorage.getItem(storageKey(uid));
    if (!raw) return DEFAULT_USAGE();
    const parsed = JSON.parse(raw) as Partial<NetworkUsageStats>;
    return {
      sentMessages: Number(parsed.sentMessages || 0),
      receivedMessages: Number(parsed.receivedMessages || 0),
      sentBytes: Number(parsed.sentBytes || 0),
      receivedBytes: Number(parsed.receivedBytes || 0),
      mediaUploadedBytes: Number(parsed.mediaUploadedBytes || 0),
      mediaDownloadedBytes: Number(parsed.mediaDownloadedBytes || 0),
      callBytes: Number(parsed.callBytes || 0),
      savedBytes: Number(parsed.savedBytes || 0),
      lastResetAtMs: Number(parsed.lastResetAtMs || Date.now()),
    };
  } catch {
    return DEFAULT_USAGE();
  }
}

export function recordNetworkUsage(
  uid: string,
  delta: Partial<Omit<NetworkUsageStats, 'lastResetAtMs'>>
): NetworkUsageStats {
  const current = getNetworkUsage(uid);
  const next: NetworkUsageStats = {
    sentMessages: current.sentMessages + Math.max(0, Number(delta.sentMessages || 0)),
    receivedMessages: current.receivedMessages + Math.max(0, Number(delta.receivedMessages || 0)),
    sentBytes: current.sentBytes + Math.max(0, Number(delta.sentBytes || 0)),
    receivedBytes: current.receivedBytes + Math.max(0, Number(delta.receivedBytes || 0)),
    mediaUploadedBytes: current.mediaUploadedBytes + Math.max(0, Number(delta.mediaUploadedBytes || 0)),
    mediaDownloadedBytes:
      current.mediaDownloadedBytes + Math.max(0, Number(delta.mediaDownloadedBytes || 0)),
    callBytes: current.callBytes + Math.max(0, Number(delta.callBytes || 0)),
    savedBytes: current.savedBytes + Math.max(0, Number(delta.savedBytes || 0)),
    lastResetAtMs: current.lastResetAtMs || Date.now(),
  };
  try {
    localStorage.setItem(storageKey(uid), JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function recordBytesSaved(uid: string, savedBytes: number): NetworkUsageStats {
  if (!Number.isFinite(savedBytes) || savedBytes <= 0) {
    return getNetworkUsage(uid);
  }
  return recordNetworkUsage(uid, { savedBytes });
}

export function resetNetworkUsage(uid: string): NetworkUsageStats {
  const fresh = DEFAULT_USAGE();
  try {
    localStorage.setItem(storageKey(uid), JSON.stringify(fresh));
  } catch {
    // ignore
  }
  return fresh;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export type ConnectionKind = 'wifi' | 'cellular' | 'unknown';

export function detectConnectionKind(): ConnectionKind {
  if (typeof navigator === 'undefined') return 'unknown';
  const nav = navigator as Navigator & {
    connection?: { type?: string; effectiveType?: string; saveData?: boolean };
  };
  const conn = nav.connection;
  if (!conn) return 'wifi';
  if (conn.type === 'cellular') return 'cellular';
  if (conn.type === 'wifi' || conn.type === 'ethernet') return 'wifi';
  // On mobile browsers where conn.type is omitted, check saveData or slow effectiveType
  if (conn.saveData || conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g') {
    return 'cellular';
  }
  return 'wifi';
}

export function shouldAutoDownloadMedia(
  msgType: MessageType,
  storage: AppSettings['storage']
): boolean {
  if (msgType !== 'image' && msgType !== 'video' && msgType !== 'audio' && msgType !== 'voice' && msgType !== 'document') {
    return true;
  }
  if (storage.dataSaverEnabled || storage.loadMediaOnTapOnly) {
    return false;
  }
  const kind = detectConnectionKind();
  const isPhoto = msgType === 'image';

  if (kind === 'cellular') {
    if (storage.autoDownloadMobile === 'None') return false;
    if (storage.autoDownloadMobile === 'Photos') return isPhoto;
    return true;
  }

  // Wi-Fi / Desktop Ethernet default
  if (storage.autoDownloadWifi === 'None') return false;
  if (storage.autoDownloadWifi === 'Photos only') return isPhoto;
  return true;
}

export function estimateLocalCacheBytes(uid: string): number {
  if (typeof localStorage === 'undefined') return 0;
  let total = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.includes(uid) || k.startsWith('cwf_')) {
        const val = localStorage.getItem(k) || '';
        total += (k.length + val.length) * 2;
      }
    }
  } catch {
    return 0;
  }
  return total;
}
