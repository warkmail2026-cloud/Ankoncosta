import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  DEFAULT_GLOBAL_UNLIMITED_CHAT_CONFIG,
  GlobalUnlimitedChatConfig,
  PendingMessageSyncRecord,
  UNLIMITED_CHAT_72H_MS,
  UnlimitedChatAccessStatus,
  UserChatAccessRecord,
} from '../types';
import { logAdminActivity } from './adminGovernanceService';
import { getTrustedServerNowMs } from './connectivityService';
import { isPrimarySuperAdminEmail } from './firebaseUserService';

export const GLOBAL_UNLIMITED_CHAT_DOC = doc(db, 'unlimited_chat_config', 'global');

function assertVerifiedSuperAdmin(): { uid: string; email: string } {
  const current = auth.currentUser;
  if (!current || !isPrimarySuperAdminEmail(current.email) || !current.emailVerified) {
    throw new Error('Only the verified permanent Super Admin can manage 72-Hour Unlimited Chat.');
  }
  return { uid: current.uid, email: current.email || '' };
}

export function normalizeGlobalUnlimitedConfig(
  raw?: Partial<GlobalUnlimitedChatConfig> | null
): GlobalUnlimitedChatConfig {
  if (!raw) return DEFAULT_GLOBAL_UNLIMITED_CHAT_CONFIG;
  return {
    id: 'global',
    enabled: Boolean(raw.enabled),
    status:
      raw.status === 'ACTIVE' ||
      raw.status === 'EXPIRED' ||
      raw.status === 'DISABLED' ||
      raw.status === 'NOT_ACTIVATED'
        ? raw.status
        : 'NOT_ACTIVATED',
    activatedAtMs: typeof raw.activatedAtMs === 'number' ? raw.activatedAtMs : 0,
    expiresAtMs: typeof raw.expiresAtMs === 'number' ? raw.expiresAtMs : 0,
    durationHours: typeof raw.durationHours === 'number' ? raw.durationHours : 72,
    activatedByUid: typeof raw.activatedByUid === 'string' ? raw.activatedByUid : '',
    activatedByEmail: typeof raw.activatedByEmail === 'string' ? raw.activatedByEmail : '',
    updatedAtMs: typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : 0,
    note: typeof raw.note === 'string' ? raw.note : '',
  };
}

export function evaluateUnlimitedChatStatus(
  globalConfig: GlobalUnlimitedChatConfig,
  userAccess: UserChatAccessRecord | null,
  serverNowMs: number = getTrustedServerNowMs()
): {
  status: UnlimitedChatAccessStatus;
  expiresAtMs: number;
  activatedAtMs: number;
  remainingMs: number;
  remainingFormatted: string;
  source: 'user' | 'global' | 'none';
} {
  // Check user-specific grant first if present and enabled
  if (userAccess && userAccess.enabled) {
    if (userAccess.status === 'DISABLED') {
      return {
        status: 'DISABLED',
        expiresAtMs: userAccess.expiresAtMs,
        activatedAtMs: userAccess.activatedAtMs,
        remainingMs: 0,
        remainingFormatted: 'Disabled by Super Admin',
        source: 'user',
      };
    }
    if (userAccess.expiresAtMs > 0) {
      if (serverNowMs >= userAccess.expiresAtMs || userAccess.status === 'EXPIRED') {
        return {
          status: 'EXPIRED',
          expiresAtMs: userAccess.expiresAtMs,
          activatedAtMs: userAccess.activatedAtMs,
          remainingMs: 0,
          remainingFormatted: 'Expired',
          source: 'user',
        };
      }
      const remainingMs = Math.max(0, userAccess.expiresAtMs - serverNowMs);
      return {
        status: 'ACTIVE',
        expiresAtMs: userAccess.expiresAtMs,
        activatedAtMs: userAccess.activatedAtMs,
        remainingMs,
        remainingFormatted: formatRemainingCountdown(remainingMs),
        source: 'user',
      };
    }
  }

  // Fallback to global configuration
  if (!globalConfig.enabled) {
    if (globalConfig.status === 'DISABLED') {
      return {
        status: 'DISABLED',
        expiresAtMs: globalConfig.expiresAtMs,
        activatedAtMs: globalConfig.activatedAtMs,
        remainingMs: 0,
        remainingFormatted: 'Disabled',
        source: 'global',
      };
    }
    return {
      status: globalConfig.expiresAtMs > 0 && serverNowMs >= globalConfig.expiresAtMs ? 'EXPIRED' : 'NOT_ACTIVATED',
      expiresAtMs: globalConfig.expiresAtMs,
      activatedAtMs: globalConfig.activatedAtMs,
      remainingMs: 0,
      remainingFormatted: globalConfig.expiresAtMs > 0 ? 'Expired' : 'Not Activated',
      source: 'global',
    };
  }

  if (globalConfig.expiresAtMs > 0) {
    if (serverNowMs >= globalConfig.expiresAtMs || globalConfig.status === 'EXPIRED') {
      return {
        status: 'EXPIRED',
        expiresAtMs: globalConfig.expiresAtMs,
        activatedAtMs: globalConfig.activatedAtMs,
        remainingMs: 0,
        remainingFormatted: 'Expired',
        source: 'global',
      };
    }
    const remainingMs = Math.max(0, globalConfig.expiresAtMs - serverNowMs);
    return {
      status: 'ACTIVE',
      expiresAtMs: globalConfig.expiresAtMs,
      activatedAtMs: globalConfig.activatedAtMs,
      remainingMs,
      remainingFormatted: formatRemainingCountdown(remainingMs),
      source: 'global',
    };
  }

  return {
    status: 'NOT_ACTIVATED',
    expiresAtMs: 0,
    activatedAtMs: 0,
    remainingMs: 0,
    remainingFormatted: 'Not Activated',
    source: 'none',
  };
}

export function formatRemainingCountdown(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return '0 Minutes Remaining';
  }
  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);

  const parts: string[] = [];
  if (days > 0) parts.push(`${days} ${days === 1 ? 'Day' : 'Days'}`);
  if (hours > 0 || days > 0) parts.push(`${hours} ${hours === 1 ? 'Hour' : 'Hours'}`);
  parts.push(`${minutes} ${minutes === 1 ? 'Minute' : 'Minutes'}`);
  return `${parts.join(' ')} Remaining`;
}

export function subscribeGlobalUnlimitedConfig(
  callback: (cfg: GlobalUnlimitedChatConfig) => void
): () => void {
  return onSnapshot(
    GLOBAL_UNLIMITED_CHAT_DOC,
    (snap) => {
      callback(
        snap.exists()
          ? normalizeGlobalUnlimitedConfig(snap.data() as Partial<GlobalUnlimitedChatConfig>)
          : DEFAULT_GLOBAL_UNLIMITED_CHAT_CONFIG
      );
    },
    (err) => {
      console.warn('Global Unlimited Chat config listener:', err.message);
      callback(DEFAULT_GLOBAL_UNLIMITED_CHAT_CONFIG);
    }
  );
}

export function subscribeMyUserChatAccess(
  uid: string,
  callback: (record: UserChatAccessRecord | null) => void
): () => void {
  if (!uid) {
    callback(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'user_chat_access', uid),
    (snap) => {
      if (!snap.exists()) {
        callback(null);
        return;
      }
      callback(snap.data() as UserChatAccessRecord);
    },
    () => {
      callback(null);
    }
  );
}

export function subscribeAllUserChatAccess(
  callback: (records: UserChatAccessRecord[]) => void
): () => void {
  const q = query(collection(db, 'user_chat_access'), orderBy('updatedAtMs', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => d.data() as UserChatAccessRecord);
      callback(rows);
    },
    (err) => {
      console.warn('All user_chat_access listener:', err.message);
      callback([]);
    }
  );
}

export function subscribePendingMessageSyncCount(
  callback: (count: number, records: PendingMessageSyncRecord[]) => void
): () => void {
  const q = query(collection(db, 'pending_message_sync'), orderBy('syncedAtMs', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const records = snap.docs.slice(0, 100).map((d) => d.data() as PendingMessageSyncRecord);
      callback(snap.size, records);
    },
    () => {
      callback(0, []);
    }
  );
}

export async function recordPendingSyncSuccess(params: {
  uid: string;
  chatId: string;
  clientMsgId: string;
  createdAtMs: number;
}): Promise<void> {
  if (!params.uid || !params.clientMsgId) return;
  const cleanMsg = params.clientMsgId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const docId = `${params.uid}_${cleanMsg}`.slice(0, 120);
  try {
    await setDoc(doc(db, 'pending_message_sync', docId), {
      id: docId,
      uid: params.uid,
      chatId: params.chatId,
      clientMsgId: cleanMsg,
      status: 'sent',
      createdAtMs: params.createdAtMs,
      syncedAtMs: getTrustedServerNowMs(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Telemetry only; never block actual message delivery
  }
}

export async function activateGlobal72HourAccess(note?: string): Promise<void> {
  const admin = assertVerifiedSuperAdmin();
  const now = getTrustedServerNowMs();
  const expiresAtMs = now + UNLIMITED_CHAT_72H_MS;
  try {
    await setDoc(
      GLOBAL_UNLIMITED_CHAT_DOC,
      {
        id: 'global',
        enabled: true,
        status: 'ACTIVE',
        activatedAtMs: now,
        expiresAtMs,
        durationHours: 72,
        activatedByUid: admin.uid,
        activatedByEmail: admin.email,
        updatedAtMs: now,
        updatedAt: serverTimestamp(),
        note: (note || '').slice(0, 200),
      },
      { merge: true }
    );
    await logAdminActivity({
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'unlimited_chat_global_activated',
      target: 'Global 72-Hour Unlimited Chat',
      details: `Activated 72h Unlimited Chat globally (expires ${new Date(expiresAtMs).toISOString()}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'unlimited_chat_config/global');
  }
}

export async function setGlobalUnlimitedEnabled(enabled: boolean): Promise<void> {
  const admin = assertVerifiedSuperAdmin();
  const now = getTrustedServerNowMs();
  try {
    await setDoc(
      GLOBAL_UNLIMITED_CHAT_DOC,
      {
        id: 'global',
        enabled,
        status: enabled ? 'ACTIVE' : 'DISABLED',
        activatedByUid: admin.uid,
        activatedByEmail: admin.email,
        updatedAtMs: now,
        updatedAt: serverTimestamp(),
        ...(enabled ? { activatedAtMs: now, expiresAtMs: now + UNLIMITED_CHAT_72H_MS, durationHours: 72 } : {}),
      },
      { merge: true }
    );
    await logAdminActivity({
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'unlimited_chat_global_toggled',
      target: 'Global Unlimited Chat',
      details: `${enabled ? 'Enabled' : 'Disabled'} Global Unlimited Chat.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'unlimited_chat_config/global');
  }
}

export async function extendGlobalUnlimitedAccess(
  currentExpiresAtMs: number,
  extraHours: number
): Promise<void> {
  const admin = assertVerifiedSuperAdmin();
  const now = getTrustedServerNowMs();
  const baseMs = Math.max(now, currentExpiresAtMs || 0);
  const nextExpiresAtMs = baseMs + Math.max(1, extraHours) * 3_600_000;
  try {
    await updateDoc(GLOBAL_UNLIMITED_CHAT_DOC, {
      enabled: true,
      status: 'ACTIVE',
      expiresAtMs: nextExpiresAtMs,
      updatedAtMs: now,
      updatedAt: serverTimestamp(),
    });
    await logAdminActivity({
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'unlimited_chat_global_extended',
      target: 'Global Unlimited Chat',
      details: `Extended Global Unlimited Chat by +${extraHours}h.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'unlimited_chat_config/global');
  }
}

export async function revokeGlobalUnlimitedAccess(): Promise<void> {
  const admin = assertVerifiedSuperAdmin();
  const now = getTrustedServerNowMs();
  try {
    await setDoc(
      GLOBAL_UNLIMITED_CHAT_DOC,
      {
        id: 'global',
        enabled: false,
        status: 'DISABLED',
        expiresAtMs: now,
        updatedAtMs: now,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await logAdminActivity({
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'unlimited_chat_global_revoked',
      target: 'Global Unlimited Chat',
      details: 'Revoked Global 72-Hour Unlimited Chat access.',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'unlimited_chat_config/global');
  }
}

export async function activateUser72HourAccess(params: {
  uid: string;
  email: string;
  displayName?: string;
  hours?: number;
  note?: string;
}): Promise<void> {
  const admin = assertVerifiedSuperAdmin();
  const now = getTrustedServerNowMs();
  const hours = Math.max(1, params.hours || 72);
  const expiresAtMs = now + hours * 3_600_000;
  const path = `user_chat_access/${params.uid}`;
  try {
    await setDoc(
      doc(db, 'user_chat_access', params.uid),
      {
        uid: params.uid,
        email: params.email.trim().toLowerCase().slice(0, 120),
        displayName: (params.displayName || '').slice(0, 80),
        enabled: true,
        status: 'ACTIVE',
        activatedAtMs: now,
        expiresAtMs,
        grantedByUid: admin.uid,
        grantedByEmail: admin.email,
        updatedAtMs: now,
        updatedAt: serverTimestamp(),
        note: (params.note || '').slice(0, 200),
      },
      { merge: true }
    );
    await logAdminActivity({
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'unlimited_chat_user_activated',
      target: params.email || params.uid,
      details: `Activated ${hours}h Unlimited Chat access for ${params.email || params.uid}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function extendUserUnlimitedAccess(params: {
  uid: string;
  email: string;
  currentExpiresAtMs: number;
  extraHours: number;
}): Promise<void> {
  const admin = assertVerifiedSuperAdmin();
  const now = getTrustedServerNowMs();
  const baseMs = Math.max(now, params.currentExpiresAtMs || 0);
  const nextExpires = baseMs + Math.max(1, params.extraHours) * 3_600_000;
  const path = `user_chat_access/${params.uid}`;
  try {
    await updateDoc(doc(db, 'user_chat_access', params.uid), {
      enabled: true,
      status: 'ACTIVE',
      expiresAtMs: nextExpires,
      updatedAtMs: now,
      updatedAt: serverTimestamp(),
    });
    await logAdminActivity({
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'unlimited_chat_user_extended',
      target: params.email || params.uid,
      details: `Extended Unlimited Chat by +${params.extraHours}h for ${params.email || params.uid}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function revokeUserUnlimitedAccess(params: {
  uid: string;
  email: string;
}): Promise<void> {
  const admin = assertVerifiedSuperAdmin();
  const now = getTrustedServerNowMs();
  const path = `user_chat_access/${params.uid}`;
  try {
    await setDoc(
      doc(db, 'user_chat_access', params.uid),
      {
        uid: params.uid,
        email: params.email.trim().toLowerCase().slice(0, 120),
        enabled: false,
        status: 'DISABLED',
        expiresAtMs: now,
        grantedByUid: admin.uid,
        grantedByEmail: admin.email,
        updatedAtMs: now,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await logAdminActivity({
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'unlimited_chat_user_revoked',
      target: params.email || params.uid,
      details: `Revoked Unlimited Chat access for ${params.email || params.uid}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function expireOutdatedUserRecordsInBatch(records: UserChatAccessRecord[]): Promise<void> {
  const current = auth.currentUser;
  if (!current || !isPrimarySuperAdminEmail(current.email) || !current.emailVerified) return;
  const now = getTrustedServerNowMs();
  const expired = records.filter((r) => r.status === 'ACTIVE' && r.expiresAtMs > 0 && now >= r.expiresAtMs);
  if (expired.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const r of expired.slice(0, 50)) {
      batch.update(doc(db, 'user_chat_access', r.uid), {
        status: 'EXPIRED',
        updatedAtMs: now,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch {
    // Non-critical housekeeping sweep
  }
}
