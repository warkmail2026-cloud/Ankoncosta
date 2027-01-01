import { fsGetDoc } from './serverAi.ts';

const AVATAR_CACHE_TTL_MS = 3 * 60 * 1000;
const AVATAR_MISS_TTL_MS = 30 * 1000;

interface CachedAvatarEntry {
  url: string;
  fetchedAtMs: number;
}

const avatarCache = new Map<string, CachedAvatarEntry>();

export function sanitizeGameAvatar(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('data:image/')) {
    const markerIdx = trimmed.indexOf(';base64,');
    if (markerIdx === -1) return '';
    const b64Payload = trimmed.slice(markerIdx + 8);
    // Legacy bug truncated avatars to 500 chars; also reject broken tiny/unpadded or oversized blobs without slicing
    if (trimmed.length === 500 || b64Payload.length < 64 || trimmed.length > 120_000) {
      return '';
    }
    if (trimmed.length <= 520 && b64Payload.length % 4 !== 0) {
      return '';
    }
    return trimmed;
  }

  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  ) {
    return trimmed.slice(0, 2000);
  }

  return '';
}

function pickAvatarFromDoc(docData: Record<string, unknown> | null): string {
  if (!docData) return '';
  return (
    sanitizeGameAvatar(docData.avatarUrl) ||
    sanitizeGameAvatar(docData.avatar) ||
    sanitizeGameAvatar(docData.photoURL)
  );
}

async function resolveSingleFirestoreAvatar(uid: string, idToken: string): Promise<string> {
  if (!uid || !idToken) return '';
  const now = Date.now();
  const cached = avatarCache.get(uid);
  if (cached) {
    const ttl = cached.url ? AVATAR_CACHE_TTL_MS : AVATAR_MISS_TTL_MS;
    if (now - cached.fetchedAtMs < ttl) {
      return cached.url;
    }
  }

  try {
    const [gamingDoc, userDoc] = await Promise.all([
      fsGetDoc(`gaming_profiles/${uid}`, idToken).catch(() => null),
      fsGetDoc(`users/${uid}`, idToken).catch(() => null),
    ]);

    let resolved = pickAvatarFromDoc(gamingDoc) || pickAvatarFromDoc(userDoc);
    if (!resolved) {
      const statsDoc = await fsGetDoc(`game_user_stats/${uid}`, idToken).catch(() => null);
      resolved = pickAvatarFromDoc(statsDoc);
    }

    avatarCache.set(uid, { url: resolved, fetchedAtMs: now });
    return resolved;
  } catch {
    return '';
  }
}

export async function enrichRowsWithFirestoreAvatars<
  T extends { uid: string; avatar?: string },
>(
  rows: T[],
  idToken: string,
  statsMap?: Record<string, { avatar?: string }>,
  onStoreMutated?: () => void
): Promise<T[]> {
  if (!Array.isArray(rows) || rows.length === 0) return rows;

  const normalized = rows.map((row) => {
    const direct = sanitizeGameAvatar(row.avatar);
    const fromStats = sanitizeGameAvatar(statsMap?.[row.uid]?.avatar);
    return {
      ...row,
      avatar: direct || fromStats || '',
    };
  });

  if (!idToken) return normalized;

  const missingUids = Array.from(
    new Set(
      normalized
        .slice(0, 30)
        .filter((r) => !r.avatar && r.uid)
        .map((r) => r.uid)
    )
  ).slice(0, 25);

  if (missingUids.length === 0) {
    return normalized;
  }

  const resolvedPairs = await Promise.all(
    missingUids.map(async (uid) => ({
      uid,
      url: await resolveSingleFirestoreAvatar(uid, idToken),
    }))
  );

  const resolvedMap = new Map<string, string>();
  let storeChanged = false;
  for (const item of resolvedPairs) {
    if (item.url) {
      resolvedMap.set(item.uid, item.url);
      if (statsMap && statsMap[item.uid] && !sanitizeGameAvatar(statsMap[item.uid].avatar)) {
        statsMap[item.uid].avatar = item.url;
        storeChanged = true;
      }
    }
  }

  if (storeChanged && onStoreMutated) {
    onStoreMutated();
  }

  return normalized.map((row) => {
    if (row.avatar) return row;
    const found = resolvedMap.get(row.uid);
    return found ? { ...row, avatar: found } : row;
  });
}
