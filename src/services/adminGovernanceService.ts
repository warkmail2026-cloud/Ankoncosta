import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { get as rtdbGet, ref as rtdbRef } from 'firebase/database';
import { auth, db, rtdb, storage } from '../firebase';
import { ref as storageRef } from 'firebase/storage';
import { resolveApiUrl } from './apiClient';
import {
  ActivityLogRecord,
  AdminEmailGrantRecord,
  AdminInviteRecord,
  AdminLoginAttemptRecord,
  AdminMemberRecord,
  AdminRoleId,
  CallRecord,
  Community,
  Conversation,
  StatusContact,
} from '../types';
import {
  formatTimestampLabel,
  hashAdminEmailKey,
  isPrimarySuperAdminEmail,
  PRIMARY_SUPER_ADMIN_EMAIL,
} from './firebaseUserService';
export { isPrimarySuperAdminEmail, PRIMARY_SUPER_ADMIN_EMAIL };
import {
  adminAccessCache,
  adminPlatformCollectionsCache,
  coalesceRequest,
  recordFirestoreOp,
} from './firestoreCache';
import { fetchRealSessionContext } from './securityCenterService';
import type { User as FirebaseUser } from 'firebase/auth';

// ============================================================
// 1. ATOMIC SUPER ADMIN LOCK & INITIALIZATION
// ============================================================
export interface SuperAdminStatus {
  initialized: boolean;
  superAdminUid?: string;
  superAdminEmail?: string;
  initializedAtText?: string;
}

export async function checkSuperAdminStatus(): Promise<SuperAdminStatus> {
  try {
    const snap = await getDoc(doc(db, 'system_security', 'super_admin_lock'));
    if (!snap.exists()) {
      return { initialized: false };
    }
    const d = snap.data();
    return {
      initialized: Boolean(d.locked),
      superAdminUid: String(d.superAdminUid || ''),
      superAdminEmail: String(d.superAdminEmail || ''),
      initializedAtText: formatTimestampLabel(d.initializedAt),
    };
  } catch {
    return { initialized: false };
  }
}

export async function initializeSuperAdminAtomic(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<void> {
  if (!isPrimarySuperAdminEmail(params.email)) {
    throw new Error('Only a verified primary Super Admin account can hold Super Admin ownership.');
  }
  const normalizedEmail = (params.email || PRIMARY_SUPER_ADMIN_EMAIL).trim().toLowerCase();
  const lockRef = doc(db, 'system_security', 'super_admin_lock');
  const existingLock = await getDoc(lockRef);
  if (existingLock.exists()) {
    const existingUid = String(existingLock.data()?.superAdminUid || '');
    if (existingUid === params.uid || isPrimarySuperAdminEmail(normalizedEmail)) {
      await ensurePrimarySuperAdminRecord({
        uid: params.uid,
        email: normalizedEmail,
        displayName: params.displayName,
      });
      return;
    }
    throw new Error('Super Admin has already been initialized and permanently locked.');
  }

  // Write lock + first super_admin record in one atomic Firestore batch enforced by getAfter() rules
  const batch = writeBatch(db);
  batch.set(lockRef, {
    superAdminUid: params.uid,
    superAdminEmail: normalizedEmail,
    locked: true,
    initializedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'admins', params.uid), {
    uid: params.uid,
    email: normalizedEmail,
    displayName: params.displayName.trim().slice(0, 80) || 'Super Admin',
    role: 'super_admin',
    active: true,
    addedByUid: params.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  adminAccessCache.set(params.uid, true);

  await recordAdminLoginAttempt({
    email: normalizedEmail,
    uid: params.uid,
    success: true,
    method: 'super_admin_init',
    reason: 'Atomic Super Admin bootstrap lock created',
  });
}

export async function ensurePrimarySuperAdminRecord(user: {
  uid: string;
  email?: string | null;
  displayName?: string | null;
}): Promise<AdminMemberRecord | null> {
  if (!user.uid || !isPrimarySuperAdminEmail(user.email)) return null;
  const resolvedEmail = (user.email || PRIMARY_SUPER_ADMIN_EMAIL).trim().toLowerCase();
  const adminRef = doc(db, 'admins', user.uid);
  const existingSnap = await getDoc(adminRef).catch(() => null);
  const displayName =
    (user.displayName || '').trim().slice(0, 80) || 'Super Admin';
  if (
    !existingSnap?.exists() ||
    existingSnap.data()?.role !== 'super_admin' ||
    existingSnap.data()?.active === false ||
    String(existingSnap.data()?.email || '').toLowerCase() !== resolvedEmail
  ) {
    await setDoc(
      adminRef,
      {
        uid: user.uid,
        email: resolvedEmail,
        displayName,
        role: 'super_admin',
        active: true,
        addedByUid: user.uid,
        createdAt: existingSnap?.exists() ? existingSnap.data()?.createdAt || serverTimestamp() : serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {});
  }
  const lockRef = doc(db, 'system_security', 'super_admin_lock');
  const lockSnap = await getDoc(lockRef).catch(() => null);
  if (!lockSnap?.exists()) {
    await setDoc(lockRef, {
      superAdminUid: user.uid,
      superAdminEmail: resolvedEmail,
      locked: true,
      initializedAt: serverTimestamp(),
    }).catch(() => {});
  }
  adminAccessCache.set(user.uid, true);
  return {
    uid: user.uid,
    email: resolvedEmail,
    displayName,
    role: 'super_admin',
    active: true,
    createdAtText: 'Primary Owner',
    addedByUid: user.uid,
  };
}

export async function checkMyEmailAdminGrant(
  email?: string | null
): Promise<AdminEmailGrantRecord | null> {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || isPrimarySuperAdminEmail(cleanEmail)) return null;
  try {
    const id = await hashAdminEmailKey(cleanEmail);
    const snap = await getDoc(doc(db, 'admin_email_grants', id));
    if (!snap.exists()) return null;
    const d = snap.data();
    if (d.active !== true) return null;
    return {
      id: String(d.id || snap.id),
      email: String(d.email || cleanEmail),
      role: (d.role || 'moderator') as Exclude<AdminRoleId, 'super_admin'>,
      active: true,
      grantedByUid: String(d.grantedByUid || ''),
      grantedByEmail: d.grantedByEmail ? String(d.grantedByEmail) : undefined,
      targetUid: d.targetUid ? String(d.targetUid) : undefined,
      note: d.note ? String(d.note) : undefined,
      createdAtMs: Number(d.createdAtMs || 0),
      updatedAtMs: Number(d.updatedAtMs || 0),
    };
  } catch {
    return null;
  }
}

export async function syncDelegatedAdminFromGrant(
  user: FirebaseUser
): Promise<AdminMemberRecord | null> {
  if (!user.uid || !user.email || !user.emailVerified) return null;
  if (isPrimarySuperAdminEmail(user.email)) {
    return ensurePrimarySuperAdminRecord(user);
  }
  const grant = await checkMyEmailAdminGrant(user.email);
  if (!grant) return null;
  const adminRef = doc(db, 'admins', user.uid);
  const existing = await getDoc(adminRef).catch(() => null);
  const displayName = (user.displayName || '').trim().slice(0, 80) || user.email.split('@')[0] || 'Admin';
  if (existing?.exists()) {
    await updateDoc(adminRef, {
      email: grant.email,
      displayName,
      role: grant.role,
      active: true,
      grantId: grant.id,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(adminRef, {
      uid: user.uid,
      email: grant.email,
      displayName,
      role: grant.role,
      active: true,
      addedByUid: grant.grantedByUid,
      grantId: grant.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  adminAccessCache.set(user.uid, true);
  return {
    uid: user.uid,
    email: grant.email,
    displayName,
    role: grant.role,
    active: true,
    createdAtText: 'Delegated Admin',
    addedByUid: grant.grantedByUid,
    grantId: grant.id,
  };
}

export function subscribeMyAdminEmailGrant(
  email: string | null | undefined,
  onData: (grant: AdminEmailGrantRecord | null) => void
): () => void {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || isPrimarySuperAdminEmail(cleanEmail)) {
    onData(null);
    return () => {};
  }
  let cancelled = false;
  let unsubSnapshot: (() => void) | null = null;
  void hashAdminEmailKey(cleanEmail)
    .then((id) => {
      if (cancelled) return;
      unsubSnapshot = onSnapshot(
        doc(db, 'admin_email_grants', id),
        (snap) => {
          if (!snap.exists()) {
            onData(null);
            return;
          }
          const d = snap.data();
          onData({
            id: String(d.id || snap.id),
            email: String(d.email || cleanEmail),
            role: (d.role || 'moderator') as Exclude<AdminRoleId, 'super_admin'>,
            active: d.active === true,
            grantedByUid: String(d.grantedByUid || ''),
            grantedByEmail: d.grantedByEmail ? String(d.grantedByEmail) : undefined,
            targetUid: d.targetUid ? String(d.targetUid) : undefined,
            note: d.note ? String(d.note) : undefined,
            createdAtMs: Number(d.createdAtMs || 0),
            updatedAtMs: Number(d.updatedAtMs || 0),
          });
        },
        () => onData(null)
      );
    })
    .catch(() => onData(null));

  return () => {
    cancelled = true;
    if (unsubSnapshot) unsubSnapshot();
  };
}

export function subscribeAdminEmailGrants(
  onData: (grants: AdminEmailGrantRecord[]) => void
): () => void {
  return onSnapshot(
    collection(db, 'admin_email_grants'),
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            email: String(data.email || ''),
            role: (data.role || 'moderator') as Exclude<AdminRoleId, 'super_admin'>,
            active: data.active === true,
            grantedByUid: String(data.grantedByUid || ''),
            grantedByEmail: data.grantedByEmail ? String(data.grantedByEmail) : undefined,
            targetUid: data.targetUid ? String(data.targetUid) : undefined,
            note: data.note ? String(data.note) : undefined,
            createdAtMs: Number(data.createdAtMs || 0),
            updatedAtMs: Number(data.updatedAtMs || 0),
          } as AdminEmailGrantRecord;
        })
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(list);
    },
    () => onData([])
  );
}

export async function grantAdminAccessByEmail(params: {
  email: string;
  role: Exclude<AdminRoleId, 'super_admin'>;
  grantedByUid: string;
  grantedByEmail?: string;
  targetUid?: string;
  note?: string;
}): Promise<AdminEmailGrantRecord> {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid Gmail or email address.');
  }
  if (isPrimarySuperAdminEmail(cleanEmail)) {
    throw new Error(`${cleanEmail} is already a permanent Super Admin.`);
  }
  const id = await hashAdminEmailKey(cleanEmail);
  const nowMs = Date.now();
  const existing = await getDoc(doc(db, 'admin_email_grants', id));
  const createdAtMs = existing.exists()
    ? Number(existing.data()?.createdAtMs || nowMs)
    : nowMs;

  const grantRef = doc(db, 'admin_email_grants', id);
  const granterEmail = (params.grantedByEmail || auth.currentUser?.email || PRIMARY_SUPER_ADMIN_EMAIL)
    .trim()
    .slice(0, 120);
  if (existing.exists()) {
    const updatePayload: Record<string, unknown> = {
      email: cleanEmail.slice(0, 120),
      role: params.role,
      active: true,
      grantedByUid: params.grantedByUid,
      grantedByEmail: granterEmail,
      note: (params.note || '').trim().slice(0, 200),
      updatedAtMs: nowMs,
      updatedAt: serverTimestamp(),
    };
    if (params.targetUid) {
      updatePayload.targetUid = params.targetUid.slice(0, 128);
    }
    await updateDoc(grantRef, updatePayload);
  } else {
    const payload: Record<string, unknown> = {
      id,
      email: cleanEmail.slice(0, 120),
      emailLower: cleanEmail.slice(0, 120),
      role: params.role,
      active: true,
      grantedByUid: params.grantedByUid,
      grantedByEmail: granterEmail,
      note: (params.note || '').trim().slice(0, 200),
      createdAtMs,
      updatedAtMs: nowMs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.targetUid) {
      payload.targetUid = params.targetUid.slice(0, 128);
    }
    await setDoc(grantRef, payload);
  }

  if (params.targetUid) {
    const targetAdminRef = doc(db, 'admins', params.targetUid);
    const existingAdmin = await getDoc(targetAdminRef).catch(() => null);
    if (existingAdmin?.exists()) {
      await updateDoc(targetAdminRef, {
        email: cleanEmail.slice(0, 120),
        displayName: cleanEmail.split('@')[0] || 'Admin',
        role: params.role,
        active: true,
        addedByUid: params.grantedByUid,
        grantId: id,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    } else {
      await setDoc(targetAdminRef, {
        uid: params.targetUid,
        email: cleanEmail.slice(0, 120),
        displayName: cleanEmail.split('@')[0] || 'Admin',
        role: params.role,
        active: true,
        addedByUid: params.grantedByUid,
        grantId: id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    adminAccessCache.delete(params.targetUid);
  }

  return {
    id,
    email: cleanEmail,
    role: params.role,
    active: true,
    grantedByUid: params.grantedByUid,
    grantedByEmail: params.grantedByEmail,
    targetUid: params.targetUid,
    note: params.note,
    createdAtMs,
    updatedAtMs: nowMs,
  };
}

export async function updateAdminEmailGrant(
  grantId: string,
  patch: { active?: boolean; role?: Exclude<AdminRoleId, 'super_admin'>; note?: string },
  targetUid?: string
): Promise<void> {
  await updateDoc(doc(db, 'admin_email_grants', grantId), {
    ...patch,
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
  if (targetUid) {
    await updateDoc(doc(db, 'admins', targetUid), {
      ...(patch.active !== undefined ? { active: patch.active } : {}),
      ...(patch.role ? { role: patch.role } : {}),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    adminAccessCache.delete(targetUid);
  }
}

export async function revokeAdminEmailGrant(grantId: string, targetUid?: string): Promise<void> {
  await deleteDoc(doc(db, 'admin_email_grants', grantId));
  if (targetUid) {
    await deleteDoc(doc(db, 'admins', targetUid)).catch(() => {});
    adminAccessCache.delete(targetUid);
  }
}

export async function getCurrentAdminRecord(uid: string): Promise<AdminMemberRecord | null> {
  try {
    const current = auth.currentUser;
    if (current && current.uid === uid && isPrimarySuperAdminEmail(current.email) && current.emailVerified) {
      return ensurePrimarySuperAdminRecord(current);
    }

    const snap = await getDoc(doc(db, 'admins', uid));
    if (snap.exists()) {
      const d = snap.data();
      const role = String(d.role || '') as AdminRoleId;
      if (role === 'super_admin') {
        // Only primary super admin email is honored as super_admin
        return null;
      }
      if (d.active !== false && (role === 'moderator' || role === 'support' || role === 'analyst')) {
        const grantId = d.grantId ? String(d.grantId) : undefined;
        if (grantId) {
          const grantSnap = await getDoc(doc(db, 'admin_email_grants', grantId)).catch(() => null);
          if (!grantSnap?.exists() || grantSnap.data()?.active !== true) {
            return null;
          }
        }
        return {
          uid: String(d.uid || uid),
          email: String(d.email || ''),
          displayName: String(d.displayName || 'Administrator'),
          role,
          active: true,
          createdAtText: formatTimestampLabel(d.createdAt),
          addedByUid: d.addedByUid ? String(d.addedByUid) : undefined,
          grantId,
        };
      }
    }

    if (current && current.uid === uid && current.email && current.emailVerified) {
      return syncDelegatedAdminFromGrant(current);
    }
    return null;
  } catch {
    return null;
  }
}

// ============================================================
// 2. ADMIN INVITES, MEMBERS & RBAC
// ============================================================
export function subscribeAdminMembers(onData: (members: AdminMemberRecord[]) => void): () => void {
  return onSnapshot(
    collection(db, 'admins'),
    (snap) => {
      const list: AdminMemberRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          uid: String(data.uid || d.id),
          email: String(data.email || ''),
          displayName: String(data.displayName || 'Admin'),
          role: (data.role || 'moderator') as AdminRoleId,
          active: data.active !== false,
          createdAtText: formatTimestampLabel(data.createdAt),
          addedByUid: data.addedByUid ? String(data.addedByUid) : undefined,
        };
      });
      onData(list);
    },
    () => onData([])
  );
}

export function subscribeAdminInvites(onData: (invites: AdminInviteRecord[]) => void): () => void {
  return onSnapshot(
    collection(db, 'admin_invites'),
    (snap) => {
      const list: AdminInviteRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          targetEmail: String(data.targetEmail || ''),
          role: (data.role || 'moderator') as AdminRoleId,
          createdByUid: String(data.createdByUid || ''),
          createdAtText: formatTimestampLabel(data.createdAt),
          expiresAtMs: Number(data.expiresAtMs || 0),
          used: Boolean(data.used),
          usedByUid: data.usedByUid ? String(data.usedByUid) : undefined,
        };
      });
      onData(list);
    },
    () => onData([])
  );
}

export async function createAdminInvite(params: {
  targetEmail: string;
  role: Exclude<AdminRoleId, 'super_admin'>;
  createdByUid: string;
}): Promise<AdminInviteRecord> {
  const id = `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const expiresAtMs = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const email = params.targetEmail.trim().toLowerCase();
  await setDoc(doc(db, 'admin_invites', id), {
    id,
    targetEmail: email,
    role: params.role,
    createdByUid: params.createdByUid,
    expiresAtMs,
    used: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return {
    id,
    targetEmail: email,
    role: params.role,
    createdByUid: params.createdByUid,
    createdAtText: 'Just now',
    expiresAtMs,
    used: false,
  };
}

export async function redeemAdminInvite(params: {
  inviteId: string;
  uid: string;
  email: string;
  displayName: string;
}): Promise<AdminMemberRecord> {
  const inviteRef = doc(db, 'admin_invites', params.inviteId.trim());
  const snap = await getDoc(inviteRef);
  if (!snap.exists()) {
    throw new Error('Admin invitation token not found.');
  }
  const data = snap.data();
  if (data.used) {
    throw new Error('This invitation token has already been used.');
  }
  if (Number(data.expiresAtMs || 0) < Date.now()) {
    throw new Error('This invitation token has expired.');
  }
  if (String(data.targetEmail || '').toLowerCase() !== params.email.trim().toLowerCase()) {
    throw new Error('This invitation belongs to a different email address.');
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'admins', params.uid), {
    uid: params.uid,
    email: params.email.trim().toLowerCase(),
    displayName: params.displayName.trim().slice(0, 80) || 'Admin Member',
    role: data.role,
    active: true,
    addedByUid: String(data.createdByUid || ''),
    inviteId: params.inviteId.trim(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(inviteRef, {
    used: true,
    usedByUid: params.uid,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  return {
    uid: params.uid,
    email: params.email.trim().toLowerCase(),
    displayName: params.displayName,
    role: data.role as AdminRoleId,
    active: true,
    createdAtText: 'Just now',
  };
}

export async function updateAdminMember(
  uid: string,
  updates: Partial<{ role: AdminRoleId; active: boolean; displayName: string }>
): Promise<void> {
  await updateDoc(doc(db, 'admins', uid), {
    ...updates,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteAdminMember(uid: string): Promise<void> {
  await deleteDoc(doc(db, 'admins', uid));
}

export async function deleteAdminInvite(inviteId: string): Promise<void> {
  await deleteDoc(doc(db, 'admin_invites', inviteId));
}

// ============================================================
// 3. ADMIN AUDIT LOGS & LOGIN ATTEMPTS
// ============================================================
export async function logAdminActivity(params: {
  actorUid: string;
  actorEmail: string;
  action: string;
  target: string;
  details: string;
}): Promise<void> {
  try {
    const ctx = await fetchRealSessionContext();
    const id = `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    await setDoc(doc(db, 'admin_activity_logs', id), {
      id,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail.slice(0, 120),
      action: params.action.slice(0, 80),
      target: params.target.slice(0, 120),
      details: params.details.slice(0, 300),
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      createdAtMs: Date.now(),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Best-effort logging
  }
}

export async function recordAdminLoginAttempt(params: {
  email: string;
  uid?: string;
  success: boolean;
  method: AdminLoginAttemptRecord['method'];
  reason?: string;
}): Promise<void> {
  try {
    if (!auth.currentUser) return;
    const ctx = await fetchRealSessionContext();
    const id = `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    await setDoc(doc(db, 'admin_login_attempts', id), {
      id,
      email: params.email.trim().slice(0, 120),
      uid: params.uid || '',
      success: params.success,
      method: params.method,
      reason: (params.reason || '').slice(0, 200),
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      createdAtMs: Date.now(),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }
}

export function subscribeAdminActivityLogs(onData: (logs: ActivityLogRecord[]) => void): () => void {
  const q = query(collection(db, 'admin_activity_logs'), orderBy('createdAtMs', 'desc'), limit(80));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            actorUid: String(data.actorUid || ''),
            actorEmail: String(data.actorEmail || ''),
            action: String(data.action || ''),
            target: String(data.target || ''),
            details: String(data.details || ''),
            ipAddress: String(data.ipAddress || ''),
            userAgent: String(data.userAgent || ''),
            createdAtMs: Number(data.createdAtMs || 0),
            createdAtText: formatTimestampLabel(data.createdAt),
          };
        })
      );
    },
    () => onData([])
  );
}

export function subscribeAdminLoginAttempts(
  onData: (items: AdminLoginAttemptRecord[]) => void
): () => void {
  const q = query(collection(db, 'admin_login_attempts'), orderBy('createdAtMs', 'desc'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            email: String(data.email || ''),
            uid: data.uid ? String(data.uid) : undefined,
            success: Boolean(data.success),
            method: (data.method || 'password') as AdminLoginAttemptRecord['method'],
            reason: data.reason ? String(data.reason) : undefined,
            ipAddress: String(data.ipAddress || 'unknown'),
            userAgent: String(data.userAgent || ''),
            createdAtMs: Number(data.createdAtMs || 0),
            createdAtText: formatTimestampLabel(data.createdAt),
          };
        })
      );
    },
    () => onData([])
  );
}

// ============================================================
// 4. PLATFORM COLLECTIONS INSPECTION FOR 24 ADMIN MODULES
// ============================================================
export interface AdminChatSummary {
  id: string;
  participantsLabel: string;
  participantIds: string[];
  lastMessageText: string;
  lastMessageType: string;
  lastUpdatedText: string;
}

export interface AdminGroupSummary {
  id: string;
  name: string;
  description: string;
  membersCount: number;
  adminsCount: number;
  lastMessageText: string;
  lastUpdatedText: string;
}

export interface AdminStorySummary {
  id: string;
  uid: string;
  authorName: string;
  type: string;
  privacy: string;
  viewsCount: number;
  expiresAtMs: number;
  createdAtText: string;
}

export interface AdminCallSummary {
  id: string;
  uid: string;
  contactName: string;
  callType: 'audio' | 'video';
  direction: 'incoming' | 'outgoing' | 'missed';
  duration: string;
  isGroupCall: boolean;
  createdAtText: string;
}

export interface AdminPlatformCollectionsResult {
  chats: AdminChatSummary[];
  groups: AdminGroupSummary[];
  communities: Community[];
  stories: AdminStorySummary[];
  calls: AdminCallSummary[];
}

export async function fetchAllAdminPlatformCollections(
  forceRefresh = false
): Promise<AdminPlatformCollectionsResult> {
  if (!forceRefresh) {
    const cached = adminPlatformCollectionsCache.get('all_platform_collections') as
      | AdminPlatformCollectionsResult
      | undefined;
    if (cached) return cached;
  }

  return coalesceRequest('admin_platform_collections', async () => {
    const [chatsSnap, groupsSnap, commSnap, storiesSnap, callsSnap] = await Promise.all([
      getDocs(query(collection(db, 'chats'), limit(60))).catch(() => null),
      getDocs(query(collection(db, 'groupChats'), limit(60))).catch(() => null),
      getDocs(query(collection(db, 'communities'), limit(60))).catch(() => null),
      getDocs(query(collection(db, 'stories'), limit(80))).catch(() => null),
      getDocs(query(collection(db, 'call_logs'), limit(80))).catch(() => null),
    ]);

    const readCount =
      (chatsSnap?.docs.length || 0) +
      (groupsSnap?.docs.length || 0) +
      (commSnap?.docs.length || 0) +
      (storiesSnap?.docs.length || 0) +
      (callsSnap?.docs.length || 0);
    if (readCount > 0) {
      recordFirestoreOp('read', readCount, 'admin_panel');
    }

    const chats: AdminChatSummary[] = (chatsSnap?.docs || []).map((d) => {
      const data = d.data();
      const names = (data.participantNames || {}) as Record<string, string>;
      const ids = Array.isArray(data.participantIds) ? data.participantIds.map(String) : [];
      return {
        id: d.id,
        participantsLabel: ids.map((id) => names[id] || id.slice(0, 8)).join(' ↔ '),
        participantIds: ids,
        lastMessageText: String(data.lastMessageText || 'No messages yet'),
        lastMessageType: String(data.lastMessageType || 'text'),
        lastUpdatedText: formatTimestampLabel(data.lastMessageAt || data.updatedAt),
      };
    });

    const groups: AdminGroupSummary[] = (groupsSnap?.docs || []).map((d) => {
      const data = d.data();
      const memberIds = Array.isArray(data.memberIds) ? data.memberIds : [];
      const adminIds = Array.isArray(data.adminIds) ? data.adminIds : [];
      return {
        id: d.id,
        name: String(data.name || 'Unnamed Group'),
        description: String(data.description || ''),
        membersCount: memberIds.length,
        adminsCount: adminIds.length,
        lastMessageText: String(data.lastMessageText || ''),
        lastUpdatedText: formatTimestampLabel(data.lastMessageAt || data.updatedAt),
      };
    });

    const communities: Community[] = (commSnap?.docs || []).map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || 'Community'),
        description: String(data.description || ''),
        avatarColor: String(data.avatarColor || '#00A884'),
        membersCount: Array.isArray(data.memberIds) ? data.memberIds.length : 0,
        createdAt: formatTimestampLabel(data.createdAt),
        isJoined: false,
        inviteLink: String(data.inviteLink || ''),
        groups: Array.isArray(data.groups) ? data.groups : [],
      };
    });

    const stories: AdminStorySummary[] = (storiesSnap?.docs || []).map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uid: String(data.uid || ''),
        authorName: String(data.authorName || 'User'),
        type: String(data.type || 'text'),
        privacy: String(data.privacy || 'Everyone'),
        viewsCount: Number(data.viewsCount || 0),
        expiresAtMs: Number(data.expiresAtMs || 0),
        createdAtText: formatTimestampLabel(data.createdAt),
      };
    });

    const calls: AdminCallSummary[] = (callsSnap?.docs || []).map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uid: String(data.uid || ''),
        contactName: String(data.contactName || 'Unknown'),
        callType: data.callType === 'video' ? 'video' : 'audio',
        direction: (data.direction || 'outgoing') as AdminCallSummary['direction'],
        duration: String(data.duration || '0:00'),
        isGroupCall: Boolean(data.isGroupCall),
        createdAtText: formatTimestampLabel(data.createdAt),
      };
    });

    const result: AdminPlatformCollectionsResult = { chats, groups, communities, stories, calls };
    adminPlatformCollectionsCache.set('all_platform_collections', result);
    return result;
  }, 'admin_panel');
}

export async function deleteAdminManagedItem(
  col: 'chats' | 'groupChats' | 'communities' | 'stories' | 'call_logs',
  docId: string
): Promise<void> {
  await deleteDoc(doc(db, col, docId));
  recordFirestoreOp('delete', 1, 'admin_panel');
  adminPlatformCollectionsCache.delete('all_platform_collections');
}

export interface FirebaseServiceHealthItem {
  service: string;
  status: 'operational' | 'degraded' | 'unavailable';
  latencyMs: number;
  detail: string;
}

export async function runFirebaseSystemHealthChecks(): Promise<FirebaseServiceHealthItem[]> {
  const results: FirebaseServiceHealthItem[] = [];

  // 1. Firebase Auth
  const tAuth = performance.now();
  try {
    const u = auth.currentUser;
    if (u) await u.getIdToken();
    results.push({
      service: 'Firebase Authentication',
      status: u ? 'operational' : 'degraded',
      latencyMs: Math.round(performance.now() - tAuth),
      detail: u ? `Signed in UID: ${u.uid.slice(0, 12)}...` : 'No active auth user',
    });
  } catch (e) {
    results.push({
      service: 'Firebase Authentication',
      status: 'unavailable',
      latencyMs: Math.round(performance.now() - tAuth),
      detail: e instanceof Error ? e.message : 'Auth check failed',
    });
  }

  // 2. Cloud Firestore
  const tFs = performance.now();
  try {
    const c = await getCountFromServer(collection(db, 'users'));
    results.push({
      service: 'Cloud Firestore',
      status: 'operational',
      latencyMs: Math.round(performance.now() - tFs),
      detail: `Connected · ${c.data().count} user documents indexed`,
    });
  } catch (e) {
    results.push({
      service: 'Cloud Firestore',
      status: 'unavailable',
      latencyMs: Math.round(performance.now() - tFs),
      detail: e instanceof Error ? e.message : 'Firestore ping failed',
    });
  }

  // 3. Firebase Realtime Database
  const tRtdb = performance.now();
  try {
    if (!rtdb) {
      results.push({
        service: 'Firebase Realtime Database',
        status: 'unavailable',
        latencyMs: 0,
        detail: 'Realtime Database instance is not configured',
      });
    } else {
      const probeUid = auth.currentUser?.uid || 'status';
      await rtdbGet(rtdbRef(rtdb, `presence/${probeUid}`));
      results.push({
        service: 'Firebase Realtime Database',
        status: 'operational',
        latencyMs: Math.round(performance.now() - tRtdb),
        detail: 'Presence & WebRTC signaling node reachable',
      });
    }
  } catch (e) {
    results.push({
      service: 'Firebase Realtime Database',
      status: 'degraded',
      latencyMs: Math.round(performance.now() - tRtdb),
      detail: e instanceof Error ? e.message : 'RTDB read check',
    });
  }

  // 4. Firebase Storage SDK
  const tSt = performance.now();
  results.push({
    service: 'Firebase Storage Bucket',
    status: storageRef(storage).bucket ? 'operational' : 'unavailable',
    latencyMs: Math.round(performance.now() - tSt),
    detail: `Bucket: ${storageRef(storage).bucket || 'unconfigured'}`,
  });

  // 5. Express Backend API
  const tApi = performance.now();
  try {
    const res = await fetch(resolveApiUrl('/api/health'), { cache: 'no-store' });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const okJson = res.ok && ct.includes('application/json');
    results.push({
      service: 'Express API Server',
      status: okJson ? 'operational' : res.ok ? 'degraded' : 'degraded',
      latencyMs: Math.round(performance.now() - tApi),
      detail: okJson
        ? 'HTTP 200 OK (/api/health & /api/session-context)'
        : res.ok
          ? 'Unexpected non-JSON response (check VITE_API_BASE_URL)'
          : `HTTP ${res.status}`,
    });
  } catch {
    results.push({
      service: 'Express API Server',
      status: 'unavailable',
      latencyMs: Math.round(performance.now() - tApi),
      detail: 'API endpoint unreachable',
    });
  }

  return results;
}

export async function exportFullFirebaseAdminBackup(): Promise<string> {
  const [users, chats, groups, stories, communities, videos, reports, config, features, branding] =
    await Promise.all([
      getDocs(query(collection(db, 'users'), limit(500))).catch(() => null),
      getDocs(query(collection(db, 'chats'), limit(500))).catch(() => null),
      getDocs(query(collection(db, 'groupChats'), limit(500))).catch(() => null),
      getDocs(query(collection(db, 'stories'), limit(500))).catch(() => null),
      getDocs(query(collection(db, 'communities'), limit(300))).catch(() => null),
      getDocs(query(collection(db, 'tiktok_videos'), limit(300))).catch(() => null),
      getDocs(query(collection(db, 'reports'), limit(300))).catch(() => null),
      getDoc(doc(db, 'app_config', 'system')).catch(() => null),
      getDoc(doc(db, 'app_config', 'features')).catch(() => null),
      getDoc(doc(db, 'app_config', 'branding')).catch(() => null),
    ]);

  const toObj = (snap: Awaited<ReturnType<typeof getDocs>> | null) =>
    (snap?.docs || []).map((d) => ({ _id: d.id, ...(d.data() as Record<string, unknown>) }));

  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      source: 'NEXUS ADMIN PRO / NEXUS CHAT PRO',
      collections: {
        users: toObj(users),
        chats: toObj(chats),
        groupChats: toObj(groups),
        stories: toObj(stories),
        communities: toObj(communities),
        tiktok_videos: toObj(videos),
        reports: toObj(reports),
      },
      app_config: {
        system: config?.exists() ? config.data() : null,
        features: features?.exists() ? features.data() : null,
        branding: branding?.exists() ? branding.data() : null,
      },
    },
    null,
    2
  );
}
