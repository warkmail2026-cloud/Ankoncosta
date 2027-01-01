import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';

export const MAX_NICKNAME_LENGTH = 40;

export type NicknameMap = Record<string, string>;

export interface ResolvedNickname {
  displayName: string;
  originalName: string;
  nickname: string;
  hasCustomNickname: boolean;
}

const NICKNAME_CACHE_PREFIX = 'cwf_nicknames_v1_';

export function sanitizeNicknameInput(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, MAX_NICKNAME_LENGTH);
}

export function resolveDisplayNameWithNickname(
  targetUid: string | undefined | null,
  originalName: string,
  nicknamesMap?: NicknameMap | null
): ResolvedNickname {
  const safeOriginal = (originalName || '').trim() || 'User';
  const uidKey = (targetUid || '').trim();
  const custom = uidKey && nicknamesMap ? sanitizeNicknameInput(nicknamesMap[uidKey] || '') : '';
  if (custom) {
    return {
      displayName: custom,
      originalName: safeOriginal,
      nickname: custom,
      hasCustomNickname: true,
    };
  }
  return {
    displayName: safeOriginal,
    originalName: safeOriginal,
    nickname: '',
    hasCustomNickname: false,
  };
}

export function getCachedUserNicknames(ownerUid: string): NicknameMap {
  if (!ownerUid || typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${NICKNAME_CACHE_PREFIX}${ownerUid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: NicknameMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string') {
        const clean = sanitizeNicknameInput(v);
        if (clean) out[k] = clean;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveCachedUserNicknames(ownerUid: string, map: NicknameMap): void {
  if (!ownerUid || typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${NICKNAME_CACHE_PREFIX}${ownerUid}`, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function subscribeUserNicknames(
  ownerUid: string,
  onData: (map: NicknameMap) => void,
  onError?: (err: Error) => void
): () => void {
  if (!ownerUid) {
    onData({});
    return () => {};
  }

  const cached = getCachedUserNicknames(ownerUid);
  if (Object.keys(cached).length > 0) {
    onData(cached);
  }

  const colRef = collection(db, 'users', ownerUid, 'nicknames');
  return onSnapshot(
    colRef,
    (snapshot) => {
      const next: NicknameMap = {};
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const targetUid =
          typeof data?.targetUid === 'string' && data.targetUid.trim()
            ? data.targetUid.trim()
            : docSnap.id;
        const nickname = typeof data?.nickname === 'string' ? sanitizeNicknameInput(data.nickname) : '';
        if (targetUid && targetUid !== ownerUid && nickname) {
          next[targetUid] = nickname;
        }
      });
      saveCachedUserNicknames(ownerUid, next);
      onData(next);
    },
    (error) => {
      if (onError) {
        onError(error instanceof Error ? error : new Error('Failed to load local nicknames.'));
      }
    }
  );
}

export async function clearUserNickname(ownerUid: string, targetUid: string): Promise<void> {
  const cleanOwner = ownerUid.trim();
  const cleanTarget = targetUid.trim();
  if (!cleanOwner || !cleanTarget) {
    throw new Error('Missing user ID to clear nickname.');
  }
  await deleteDoc(doc(db, 'users', cleanOwner, 'nicknames', cleanTarget));
  const cached = getCachedUserNicknames(cleanOwner);
  if (cleanTarget in cached) {
    delete cached[cleanTarget];
    saveCachedUserNicknames(cleanOwner, cached);
  }
}

export async function setUserNickname(
  ownerUid: string,
  targetUid: string,
  rawNickname: string
): Promise<string> {
  const cleanOwner = ownerUid.trim();
  const cleanTarget = targetUid.trim();
  if (!cleanOwner || !cleanTarget) {
    throw new Error('Missing user ID to set nickname.');
  }
  if (cleanOwner === cleanTarget) {
    throw new Error('You cannot set a contact nickname on your own account.');
  }

  const cleanNickname = sanitizeNicknameInput(rawNickname);
  if (!cleanNickname) {
    await clearUserNickname(cleanOwner, cleanTarget);
    return '';
  }

  const ref = doc(db, 'users', cleanOwner, 'nicknames', cleanTarget);
  let existingCreatedAt: Timestamp | null = null;
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const rawCreatedAt = existingSnap.data()?.createdAt;
      if (rawCreatedAt && typeof rawCreatedAt === 'object' && 'toMillis' in rawCreatedAt) {
        existingCreatedAt = rawCreatedAt as Timestamp;
      }
    }
  } catch {
    // Proceed with serverTimestamp if initial read cannot resolve
  }

  // Matches strict Firestore rule `isValidUserNickname` (exact 6 keys)
  await setDoc(ref, {
    uid: cleanOwner,
    targetUid: cleanTarget,
    nickname: cleanNickname,
    updatedAtMs: Date.now(),
    createdAt: existingCreatedAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const cached = getCachedUserNicknames(cleanOwner);
  cached[cleanTarget] = cleanNickname;
  saveCachedUserNicknames(cleanOwner, cached);

  return cleanNickname;
}

export async function clearAllLocalNicknames(ownerUid: string): Promise<number> {
  const cleanOwner = ownerUid.trim();
  if (!cleanOwner) {
    throw new Error('Sign in required to clear local nicknames.');
  }

  const colRef = collection(db, 'users', cleanOwner, 'nicknames');
  const snap = await getDocs(colRef);
  if (snap.empty) {
    saveCachedUserNicknames(cleanOwner, {});
    return 0;
  }

  const docs = snap.docs;
  const CHUNK_SIZE = 450;
  for (let i = 0; i < docs.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    docs.slice(i, i + CHUNK_SIZE).forEach((d) => {
      batch.delete(d.ref);
    });
    await batch.commit();
  }

  saveCachedUserNicknames(cleanOwner, {});
  return docs.length;
}
