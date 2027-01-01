import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { DiscoverProfile } from '../types';
import { ensureFriendshipDoc } from './friendshipHubService';

export const FB_FRIEND_EDGE_KIND = 'facebook_friend' as const;

export type FriendRelationshipState =
  | 'none'
  | 'friends'
  | 'outgoing_pending'
  | 'incoming_pending';

export interface FriendProfileLite {
  uid: string;
  fullName: string;
  username: string;
  avatarUrl?: string;
  avatarColor: string;
}

export interface FacebookFriendEdge {
  id: string;
  edgeKind: typeof FB_FRIEND_EDGE_KIND;
  followerUid: string; // Request sender UID (matches discover_follows create rule)
  targetUid: string; // Request recipient UID
  memberUids: [string, string];
  followerName: string;
  followerUsername: string;
  followerAvatarUrl?: string;
  followerAvatarColor: string;
  targetName: string;
  targetUsername: string;
  targetAvatarUrl?: string;
  targetAvatarColor: string;
  status: 'pending' | 'accepted';
  createdAtMs: number;
  updatedAtMs: number;
  acceptedAtMs?: number;
}

export interface FriendRelationshipInfo {
  state: FriendRelationshipState;
  edge: FacebookFriendEdge | null;
}

export interface MutualFriendsSummary {
  count: number;
  friends: FriendProfileLite[];
}

export function isFacebookFriendEdge(data: Record<string, unknown> | undefined | null): boolean {
  return Boolean(data && data.edgeKind === FB_FRIEND_EDGE_KIND);
}

function sanitizeIdPart(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
}

export function makeFbFriendEdgeId(uid1: string, uid2: string): string {
  const [a, b] = [sanitizeIdPart(uid1), sanitizeIdPart(uid2)].sort();
  return `fb_fr__${a}__${b}`;
}

function toMs(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: unknown }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function isOfflineError(error: unknown): boolean {
  const code = String((error as { code?: unknown })?.code || '');
  const msg = String((error as { message?: unknown })?.message || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    msg.includes('offline') ||
    msg.includes('network')
  );
}

function normalizeEdge(id: string, d: Record<string, unknown>): FacebookFriendEdge | null {
  if (!isFacebookFriendEdge(d)) return null;
  const followerUid = String(d.followerUid || '').trim();
  const targetUid = String(d.targetUid || '').trim();
  if (!followerUid || !targetUid || followerUid === targetUid) return null;
  const sortedPair = [followerUid, targetUid].sort() as [string, string];
  const rawMembers = Array.isArray(d.memberUids)
    ? d.memberUids.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const memberUids: [string, string] =
    rawMembers.length === 2 ? [rawMembers[0], rawMembers[1]] : sortedPair;

  return {
    id: String(d.id || id),
    edgeKind: FB_FRIEND_EDGE_KIND,
    followerUid,
    targetUid,
    memberUids,
    followerName: String(d.followerName || 'Nexus User'),
    followerUsername: String(d.followerUsername || ''),
    followerAvatarUrl:
      typeof d.followerAvatarUrl === 'string' && d.followerAvatarUrl
        ? d.followerAvatarUrl
        : undefined,
    followerAvatarColor:
      typeof d.followerAvatarColor === 'string' && d.followerAvatarColor
        ? d.followerAvatarColor
        : '#00A884',
    targetName: String(d.targetName || 'Nexus User'),
    targetUsername: String(d.targetUsername || ''),
    targetAvatarUrl:
      typeof d.targetAvatarUrl === 'string' && d.targetAvatarUrl ? d.targetAvatarUrl : undefined,
    targetAvatarColor:
      typeof d.targetAvatarColor === 'string' && d.targetAvatarColor
        ? d.targetAvatarColor
        : '#00A884',
    status: d.status === 'accepted' ? 'accepted' : 'pending',
    createdAtMs: typeof d.createdAtMs === 'number' ? d.createdAtMs : toMs(d.createdAt),
    updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : toMs(d.updatedAt),
    acceptedAtMs: typeof d.acceptedAtMs === 'number' ? d.acceptedAtMs : undefined,
  };
}

export function getPeerFromEdge(edge: FacebookFriendEdge, myUid: string): FriendProfileLite {
  if (edge.followerUid === myUid) {
    return {
      uid: edge.targetUid,
      fullName: edge.targetName || 'Nexus User',
      username: edge.targetUsername || '',
      avatarUrl: edge.targetAvatarUrl,
      avatarColor: edge.targetAvatarColor || '#00A884',
    };
  }
  return {
    uid: edge.followerUid,
    fullName: edge.followerName || 'Nexus User',
    username: edge.followerUsername || '',
    avatarUrl: edge.followerAvatarUrl,
    avatarColor: edge.followerAvatarColor || '#00A884',
  };
}

export function buildAcceptedFriendsMap(
  myUid: string,
  edges: FacebookFriendEdge[]
): Map<string, FriendProfileLite> {
  const map = new Map<string, FriendProfileLite>();
  for (const edge of edges) {
    if (edge.status !== 'accepted') continue;
    const peer = getPeerFromEdge(edge, myUid);
    if (peer.uid && peer.uid !== myUid) {
      map.set(peer.uid, peer);
    }
  }
  return map;
}

export function getFriendRelationship(
  myUid: string,
  targetUid: string,
  edges: FacebookFriendEdge[]
): FriendRelationshipInfo {
  if (!myUid || !targetUid || myUid === targetUid) {
    return { state: 'none', edge: null };
  }
  const canonicalId = makeFbFriendEdgeId(myUid, targetUid);
  const edge =
    edges.find(
      (e) =>
        e.id === canonicalId ||
        (e.followerUid === myUid && e.targetUid === targetUid) ||
        (e.followerUid === targetUid && e.targetUid === myUid)
    ) || null;
  if (!edge) return { state: 'none', edge: null };
  if (edge.status === 'accepted') return { state: 'friends', edge };
  if (edge.followerUid === myUid) return { state: 'outgoing_pending', edge };
  return { state: 'incoming_pending', edge };
}

export function subscribeMyFriendEdges(
  myUid: string,
  onChange: (edges: FacebookFriendEdge[]) => void
): () => void {
  if (!myUid) {
    onChange([]);
    return () => {};
  }

  let outgoing = new Map<string, FacebookFriendEdge>();
  let incoming = new Map<string, FacebookFriendEdge>();

  const emit = () => {
    const merged = new Map<string, FacebookFriendEdge>();
    outgoing.forEach((v, k) => merged.set(k, v));
    incoming.forEach((v, k) => merged.set(k, v));
    const list = Array.from(merged.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    onChange(list);
  };

  const outQ = query(
    collection(db, 'discover_follows'),
    where('followerUid', '==', myUid),
    limit(400)
  );
  const inQ = query(
    collection(db, 'discover_follows'),
    where('targetUid', '==', myUid),
    limit(400)
  );

  const unsubOut = onSnapshot(
    outQ,
    (snap) => {
      const next = new Map<string, FacebookFriendEdge>();
      snap.docs.forEach((d) => {
        const mapped = normalizeEdge(d.id, d.data() as Record<string, unknown>);
        if (mapped) next.set(mapped.id, mapped);
      });
      outgoing = next;
      emit();
    },
    (err) => {
      if (!isOfflineError(err)) {
        console.warn('[facebookFriends] outgoing listener error:', err);
      }
    }
  );

  const unsubIn = onSnapshot(
    inQ,
    (snap) => {
      const next = new Map<string, FacebookFriendEdge>();
      snap.docs.forEach((d) => {
        const mapped = normalizeEdge(d.id, d.data() as Record<string, unknown>);
        if (mapped) next.set(mapped.id, mapped);
      });
      incoming = next;
      emit();
    },
    (err) => {
      if (!isOfflineError(err)) {
        console.warn('[facebookFriends] incoming listener error:', err);
      }
    }
  );

  return () => {
    unsubOut();
    unsubIn();
  };
}

export async function fetchFriendEdgeBetween(
  uid1: string,
  uid2: string
): Promise<FacebookFriendEdge | null> {
  if (!uid1 || !uid2 || uid1 === uid2) return null;
  const edgeId = makeFbFriendEdgeId(uid1, uid2);
  try {
    const snap = await getDoc(doc(db, 'discover_follows', edgeId));
    if (!snap.exists()) return null;
    return normalizeEdge(snap.id, snap.data() as Record<string, unknown>);
  } catch (err) {
    if (isOfflineError(err)) return null;
    throw err;
  }
}

// ===== SESSION CACHE FOR ACCEPTED FRIENDS (QUOTA-SAFE MUTUAL FRIENDS) =====
const ACCEPTED_CACHE_TTL_MS = 2 * 60 * 1000;
const acceptedFriendsCache = new Map<
  string,
  { atMs: number; friends: Map<string, FriendProfileLite> }
>();

export function invalidateFriendCacheFor(...uids: Array<string | undefined | null>): void {
  for (const uid of uids) {
    if (uid) acceptedFriendsCache.delete(uid);
  }
}

export async function fetchAcceptedFriendsMapForUser(
  uid: string,
  forceRefresh = false
): Promise<Map<string, FriendProfileLite>> {
  if (!uid) return new Map();
  const cached = acceptedFriendsCache.get(uid);
  if (!forceRefresh && cached && Date.now() - cached.atMs < ACCEPTED_CACHE_TTL_MS) {
    return cached.friends;
  }

  try {
    const q = query(
      collection(db, 'discover_follows'),
      where('memberUids', 'array-contains', uid),
      limit(300)
    );
    const snap = await getDocs(q);
    const map = new Map<string, FriendProfileLite>();
    snap.docs.forEach((d) => {
      const edge = normalizeEdge(d.id, d.data() as Record<string, unknown>);
      if (!edge || edge.status !== 'accepted') return;
      const peer = getPeerFromEdge(edge, uid);
      if (peer.uid && peer.uid !== uid) {
        map.set(peer.uid, peer);
      }
    });
    acceptedFriendsCache.set(uid, { atMs: Date.now(), friends: map });
    return map;
  } catch (err) {
    if (isOfflineError(err)) return new Map();
    // Fallback to dual single-field query if array-contains fails
    try {
      const [outSnap, inSnap] = await Promise.all([
        getDocs(query(collection(db, 'discover_follows'), where('followerUid', '==', uid), limit(250))),
        getDocs(query(collection(db, 'discover_follows'), where('targetUid', '==', uid), limit(250))),
      ]);
      const map = new Map<string, FriendProfileLite>();
      [...outSnap.docs, ...inSnap.docs].forEach((d) => {
        const edge = normalizeEdge(d.id, d.data() as Record<string, unknown>);
        if (!edge || edge.status !== 'accepted') return;
        const peer = getPeerFromEdge(edge, uid);
        if (peer.uid && peer.uid !== uid) {
          map.set(peer.uid, peer);
        }
      });
      acceptedFriendsCache.set(uid, { atMs: Date.now(), friends: map });
      return map;
    } catch {
      return new Map();
    }
  }
}

export function intersectMutualFriends(
  myFriendMap: Map<string, FriendProfileLite>,
  targetFriendMap: Map<string, FriendProfileLite>,
  myUid: string,
  targetUid: string
): MutualFriendsSummary {
  const friends: FriendProfileLite[] = [];
  if (myFriendMap.size === 0 || targetFriendMap.size === 0) {
    return { count: 0, friends };
  }
  const [smaller, larger] =
    myFriendMap.size <= targetFriendMap.size
      ? [myFriendMap, targetFriendMap]
      : [targetFriendMap, myFriendMap];

  smaller.forEach((profile, uid) => {
    if (uid === myUid || uid === targetUid) return;
    if (larger.has(uid)) {
      friends.push(myFriendMap.get(uid) || profile);
    }
  });

  friends.sort((a, b) => a.fullName.localeCompare(b.fullName));
  return { count: friends.length, friends };
}

export async function computeMutualFriendsForTarget(
  myUid: string,
  targetUid: string,
  knownMyFriendMap?: Map<string, FriendProfileLite>
): Promise<MutualFriendsSummary> {
  if (!myUid || !targetUid || myUid === targetUid) {
    return { count: 0, friends: [] };
  }
  const [myMap, targetMap] = await Promise.all([
    knownMyFriendMap ? Promise.resolve(knownMyFriendMap) : fetchAcceptedFriendsMapForUser(myUid),
    fetchAcceptedFriendsMapForUser(targetUid),
  ]);
  return intersectMutualFriends(myMap, targetMap, myUid, targetUid);
}

export async function computeMutualFriendsBatch(
  myUid: string,
  myFriendMap: Map<string, FriendProfileLite>,
  targetUids: string[],
  concurrency = 6
): Promise<Record<string, MutualFriendsSummary>> {
  const result: Record<string, MutualFriendsSummary> = {};
  if (!myUid || myFriendMap.size === 0 || targetUids.length === 0) return result;

  const uniqueTargets = Array.from(
    new Set(targetUids.filter((id) => Boolean(id) && id !== myUid))
  ).slice(0, 60);

  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, uniqueTargets.length) }, async () => {
    while (idx < uniqueTargets.length) {
      const current = uniqueTargets[idx++];
      try {
        const targetMap = await fetchAcceptedFriendsMapForUser(current);
        result[current] = intersectMutualFriends(myFriendMap, targetMap, myUid, current);
      } catch {
        result[current] = { count: 0, friends: [] };
      }
    }
  });
  await Promise.all(workers);
  return result;
}

export interface FriendActorInput {
  uid: string;
  name: string;
  username: string;
  avatar?: string;
  avatarColor: string;
}

export async function sendFacebookFriendRequest(params: {
  fromUser: FriendActorInput;
  toProfile: Pick<
    DiscoverProfile,
    'uid' | 'fullName' | 'username' | 'avatarUrl' | 'avatarColor'
  >;
}): Promise<FacebookFriendEdge> {
  const { fromUser, toProfile } = params;
  if (!fromUser.uid || !toProfile.uid || fromUser.uid === toProfile.uid) {
    throw new Error('You cannot send a friend request to yourself.');
  }
  if (!auth.currentUser || auth.currentUser.uid !== fromUser.uid) {
    throw new Error('Please sign in to send friend requests.');
  }

  const edgeId = makeFbFriendEdgeId(fromUser.uid, toProfile.uid);
  const edgeRef = doc(db, 'discover_follows', edgeId);
  const existingSnap = await getDoc(edgeRef);

  if (existingSnap.exists()) {
    const existing = normalizeEdge(existingSnap.id, existingSnap.data() as Record<string, unknown>);
    if (existing) {
      if (existing.status === 'accepted') return existing;
      // If peer already sent us a pending request, accept it like Facebook
      if (existing.followerUid === toProfile.uid && existing.targetUid === fromUser.uid) {
        return acceptFacebookFriendRequest(existing, fromUser);
      }
      // Already sent by us
      return existing;
    }
  }

  const now = Date.now();
  const memberUids = [fromUser.uid, toProfile.uid].sort() as [string, string];
  const payload: Record<string, unknown> = {
    id: edgeId,
    edgeKind: FB_FRIEND_EDGE_KIND,
    followerUid: fromUser.uid,
    targetUid: toProfile.uid,
    memberUids,
    followerName: fromUser.name || 'Nexus User',
    followerUsername: fromUser.username || '',
    followerAvatarUrl: fromUser.avatar || '',
    followerAvatarColor: fromUser.avatarColor || '#00A884',
    targetName: toProfile.fullName || 'Nexus User',
    targetUsername: toProfile.username || '',
    targetAvatarUrl: toProfile.avatarUrl || '',
    targetAvatarColor: toProfile.avatarColor || '#00A884',
    status: 'pending',
    createdAtMs: now,
    updatedAtMs: now,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(edgeRef, payload);
  invalidateFriendCacheFor(fromUser.uid, toProfile.uid);

  return {
    id: edgeId,
    edgeKind: FB_FRIEND_EDGE_KIND,
    followerUid: fromUser.uid,
    targetUid: toProfile.uid,
    memberUids,
    followerName: fromUser.name || 'Nexus User',
    followerUsername: fromUser.username || '',
    followerAvatarUrl: fromUser.avatar || undefined,
    followerAvatarColor: fromUser.avatarColor || '#00A884',
    targetName: toProfile.fullName || 'Nexus User',
    targetUsername: toProfile.username || '',
    targetAvatarUrl: toProfile.avatarUrl || undefined,
    targetAvatarColor: toProfile.avatarColor || '#00A884',
    status: 'pending',
    createdAtMs: now,
    updatedAtMs: now,
  };
}

export async function acceptFacebookFriendRequest(
  edge: FacebookFriendEdge,
  currentUser: FriendActorInput
): Promise<FacebookFriendEdge> {
  if (!auth.currentUser || auth.currentUser.uid !== currentUser.uid) {
    throw new Error('Please sign in to accept friend requests.');
  }
  if (edge.targetUid !== currentUser.uid && edge.followerUid !== currentUser.uid) {
    throw new Error('You can only accept friend requests sent to you.');
  }

  const now = Date.now();
  const edgeRef = doc(db, 'discover_follows', edge.id);
  const patch: Record<string, unknown> = {
    status: 'accepted',
    acceptedAtMs: now,
    updatedAtMs: now,
    updatedAt: serverTimestamp(),
  };
  if (edge.targetUid === currentUser.uid) {
    patch.targetName = currentUser.name || edge.targetName || 'Nexus User';
    patch.targetUsername = currentUser.username || edge.targetUsername || '';
    patch.targetAvatarUrl = currentUser.avatar || edge.targetAvatarUrl || '';
    patch.targetAvatarColor = currentUser.avatarColor || edge.targetAvatarColor || '#00A884';
  }
  await updateDoc(edgeRef, patch);
  invalidateFriendCacheFor(edge.followerUid, edge.targetUid);

  // Non-fatally link with existing Friendship Hub (pet/garden/quiz)
  const peer = getPeerFromEdge(edge, currentUser.uid);
  void ensureFriendshipDoc({
    myUid: currentUser.uid,
    myName: currentUser.name || 'Nexus User',
    peerUid: peer.uid,
    peerName: peer.fullName || 'Nexus User',
  }).catch(() => {});

  return {
    ...edge,
    status: 'accepted',
    acceptedAtMs: now,
    updatedAtMs: now,
    ...(edge.targetUid === currentUser.uid
      ? {
          targetName: currentUser.name || edge.targetName,
          targetUsername: currentUser.username || edge.targetUsername,
          targetAvatarUrl: currentUser.avatar || edge.targetAvatarUrl,
          targetAvatarColor: currentUser.avatarColor || edge.targetAvatarColor,
        }
      : {}),
  };
}

export async function removeFacebookFriendEdge(
  edgeId: string,
  uid1?: string,
  uid2?: string
): Promise<void> {
  if (!edgeId) return;
  if (!auth.currentUser) {
    throw new Error('Please sign in to manage friends.');
  }
  await deleteDoc(doc(db, 'discover_follows', edgeId));
  invalidateFriendCacheFor(uid1, uid2);
}
