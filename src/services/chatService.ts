import {
  get as rtdbGet,
  onDisconnect,
  onValue,
  ref as rtdbRef,
  remove as rtdbRemove,
  serverTimestamp as rtdbServerTimestamp,
  set as rtdbSet,
  update as rtdbUpdate,
} from 'firebase/database';
import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  checkMessageSafetyPreSend,
  isLocalAccountSuspended,
  setLocalAccountSuspended,
} from './ai360Service';
import { recordPrivateChatStreakActivityNonBlocking } from './streakService';
import {
  recordChatPetXpNonBlocking,
  revokeDeletedMessagePetXpNonBlocking,
} from './chatPetXpClient';
import { auth, db, handleFirestoreError, OperationType, rtdb } from '../firebase';
import {
  BlockedUserRecord,
  CallRecord,
  Community,
  CommunityGroup,
  Conversation,
  DisappearingTimerOption,
  GroupEventData,
  GroupMemberInfo,
  LocationData,
  MarketplaceChatContextMeta,
  MarketplaceChatProductMeta,
  Message,
  MessageType,
  PinnedMessageInfo,
  PollData,
  PresenceStatusMode,
  PublicUserRecord,
  ReceiptStatus,
  ReplyReference,
  StatusContact,
  StatusItem,
  UserProfile,
} from '../types';
import {
  formatLastSeenLabel,
  formatTimestampLabel,
  getOrCreateDeviceId,
  isPresenceOnline,
  PeerVisibilityPermissions,
  resolvePeerPrivacyPolicy,
} from './firebaseUserService';
import {
  closeLocalChatNotifications,
  dispatchPushForMessage,
} from './notificationService';
import {
  blockPairCache,
  coalesceRequest,
  invalidateBlockPairCache,
  isMissingIndexError,
  recordFirestoreOp,
  trackFirestoreListener,
} from './firestoreCache';
import { getTrustedServerNowMs } from './connectivityService';
import {
  reportFirebaseFailure,
  reportFirebaseSuccess,
  shouldThrottleNonCriticalWrites,
} from './firebaseResilienceService';

export interface PrivateChatDoc {
  id: string;
  participantIds: string[];
  participantNames: Record<string, string>;
  participantUsernames: Record<string, string>;
  participantAvatars: Record<string, string>;
  participantColors: Record<string, string>;
  lastMessageText: string;
  lastMessageId?: string;
  lastMessageType: MessageType;
  lastMessageSenderId: string;
  lastMessageStatus: ReceiptStatus;
  lastMessageAtMs: number;
  disappearingTimer?: DisappearingTimerOption;
  pinnedMessage?: PinnedMessageInfo | null;
  sharedTheme?: import('./chatThemesService').SharedChatThemeRecord | null;
  marketplaceContext?: MarketplaceChatContextMeta | null;
}

export interface GroupChatDoc {
  id: string;
  name: string;
  description: string;
  avatarUrl?: string;
  avatarColor: string;
  createdBy: string;
  memberIds: string[];
  adminIds: string[];
  memberProfiles: Record<
    string,
    {
      fullName: string;
      username: string;
      avatarUrl?: string;
      avatarColor: string;
    }
  >;
  lastMessageText: string;
  lastMessageId?: string;
  lastMessageType: MessageType;
  lastMessageSenderId: string;
  lastMessageSenderName: string;
  lastMessageAtMs: number;
  disappearingTimer?: DisappearingTimerOption;
  pinnedMessage?: PinnedMessageInfo | null;
  sharedTheme?: import('./chatThemesService').SharedChatThemeRecord | null;
}

export interface UserChatEntryDoc {
  uid: string;
  chatId: string;
  isGroup: boolean;
  pinned: boolean;
  archived: boolean;
  muted: boolean;
  favorite: boolean;
  unreadCount: number;
  manualUnread?: boolean;
  clearedAtMs: number;
  deletedAtMs?: number;
  lastReadAtMs: number;
}

export interface PeerPresenceDoc {
  uid: string;
  online: boolean;
  rawOnline?: boolean;
  statusMode?: PresenceStatusMode;
  lastActiveAtMs?: number;
  lastSeenText: string;
}

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (ts instanceof Timestamp) return ts.toMillis();
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function formatMessageTime(ms: number): string {
  if (!ms) return 'Now';
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  if (sameDay) return timeStr;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${timeStr}`;
}

export function getPrivateChatId(uidA: string, uidB: string): string {
  const sorted = [uidA, uidB].sort();
  return `chat_${sorted[0]}_${sorted[1]}`;
}

export function getBlockDocId(blockerUid: string, blockedUid: string): string {
  return `blk_${blockerUid}_${blockedUid}`;
}

function cleanMessageType(val: unknown): MessageType {
  if (
    val === 'voice' ||
    val === 'audio' ||
    val === 'image' ||
    val === 'video' ||
    val === 'document' ||
    val === 'tiktok_share' ||
    val === 'product_share' ||
    val === 'poll' ||
    val === 'location' ||
    val === 'event'
  ) {
    return val;
  }
  return 'text';
}

function cleanMarketplaceProductMeta(raw: unknown): MarketplaceChatProductMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const productId = typeof p.productId === 'string' ? p.productId.trim() : '';
  const name = typeof p.name === 'string' ? p.name.trim() : '';
  if (!productId && !name) return null;
  return {
    productId: productId.slice(0, 120),
    name: (name || 'Marketplace Product').slice(0, 200),
    priceBdt: Number.isFinite(Number(p.priceBdt)) ? Math.max(0, Number(p.priceBdt)) : 0,
    ...(Number.isFinite(Number(p.originalPriceBdt)) && Number(p.originalPriceBdt) > 0
      ? { originalPriceBdt: Number(p.originalPriceBdt) }
      : {}),
    ...(typeof p.image === 'string' && p.image ? { image: p.image.slice(0, 150000) } : {}),
    ...(typeof p.sellerId === 'string' && p.sellerId ? { sellerId: p.sellerId.slice(0, 120) } : {}),
    ...(typeof p.sellerUid === 'string' && p.sellerUid ? { sellerUid: p.sellerUid.slice(0, 128) } : {}),
    ...(typeof p.storeName === 'string' && p.storeName ? { storeName: p.storeName.slice(0, 120) } : {}),
    ...(typeof p.orderId === 'string' && p.orderId ? { orderId: p.orderId.slice(0, 120) } : {}),
    ...(typeof p.groupId === 'string' && p.groupId ? { groupId: p.groupId.slice(0, 120) } : {}),
  };
}

function cleanMarketplaceContextMeta(raw: unknown): MarketplaceChatContextMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  if (!c.isMarketplace && !c.sellerId && !c.storeName && !c.lastProductId && !c.lastOrderId) {
    return null;
  }
  return {
    isMarketplace: true,
    ...(typeof c.sellerId === 'string' && c.sellerId ? { sellerId: c.sellerId.slice(0, 120) } : {}),
    ...(typeof c.sellerUid === 'string' && c.sellerUid ? { sellerUid: c.sellerUid.slice(0, 128) } : {}),
    ...(typeof c.storeName === 'string' && c.storeName ? { storeName: c.storeName.slice(0, 120) } : {}),
    ...(typeof c.lastProductId === 'string' && c.lastProductId ? { lastProductId: c.lastProductId.slice(0, 120) } : {}),
    ...(typeof c.lastProductName === 'string' && c.lastProductName ? { lastProductName: c.lastProductName.slice(0, 200) } : {}),
    ...(Number.isFinite(Number(c.lastProductPriceBdt)) && Number(c.lastProductPriceBdt) > 0
      ? { lastProductPriceBdt: Number(c.lastProductPriceBdt) }
      : {}),
    ...(typeof c.lastProductImage === 'string' && c.lastProductImage ? { lastProductImage: c.lastProductImage.slice(0, 150000) } : {}),
    ...(typeof c.lastOrderId === 'string' && c.lastOrderId ? { lastOrderId: c.lastOrderId.slice(0, 120) } : {}),
  };
}

function cleanPinnedMessage(raw: unknown): PinnedMessageInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (!p.id) return null;
  return {
    id: String(p.id || ''),
    senderId: String(p.senderId || ''),
    senderName: String(p.senderName || 'User'),
    text: String(p.text || ''),
    type: cleanMessageType(p.type),
    pinnedByUid: String(p.pinnedByUid || ''),
    pinnedAtMs: Number(p.pinnedAtMs) || Date.now(),
  };
}

function cleanDisappearingTimer(val: unknown): DisappearingTimerOption {
  if (val === '24 hours' || val === '7 days' || val === '90 days') return val;
  return 'Off';
}

function cleanReceiptStatus(val: unknown): ReceiptStatus {
  if (val === 'delivered' || val === 'read') return val;
  return 'sent';
}

function mapDocToMessage(
  docId: string,
  d: Record<string, unknown>,
  currentUid: string
): Message & { deletedForList: string[]; starredByList: string[] } {
  const createdAtMs = toMillis(d.createdAt) || toMillis(d.createdAtMs) || getTrustedServerNowMs();
  const senderId = String(d.senderId || '');
  const deletedForList = Array.isArray(d.deletedFor) ? d.deletedFor.map(String) : [];
  const starredByList = Array.isArray(d.starredBy) ? d.starredBy.map(String) : [];

  let replyTo: ReplyReference | null = null;
  if (d.replyTo && typeof d.replyTo === 'object') {
    const r = d.replyTo as Record<string, unknown>;
    replyTo = {
      id: String(r.id || ''),
      senderId: String(r.senderId || ''),
      senderName: String(r.senderName || 'User'),
      text: String(r.text || ''),
      type: cleanMessageType(r.type),
    };
  }

  let pollData: PollData | null = null;
  if (d.pollData && typeof d.pollData === 'object') {
    const p = d.pollData as Record<string, unknown>;
    const rawOptions = Array.isArray(p.options) ? p.options : [];
    const expiresAtMs =
      typeof p.expiresAtMs === 'number' && Number.isFinite(p.expiresAtMs) && p.expiresAtMs > 0
        ? p.expiresAtMs
        : undefined;
    pollData = {
      question: String(p.question || ''),
      allowMultiple: Boolean(p.allowMultiple),
      options: rawOptions
        .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
        .map((o, idx) => ({
          id: String(o.id || `opt_${idx}`),
          text: String(o.text || ''),
          votes: Array.isArray(o.votes) ? o.votes.map(String) : [],
        })),
      expiresAtMs,
      closed: Boolean(p.closed) || Boolean(expiresAtMs && Date.now() >= expiresAtMs),
    };
  }

  let eventData: GroupEventData | null = null;
  if (d.eventData && typeof d.eventData === 'object') {
    const e = d.eventData as Record<string, unknown>;
    const r = (e.rsvps && typeof e.rsvps === 'object' ? e.rsvps : {}) as Record<string, unknown>;
    eventData = {
      id: String(e.id || docId),
      title: String(e.title || 'Group Event'),
      description: typeof e.description === 'string' ? e.description : '',
      location: typeof e.location === 'string' ? e.location : '',
      eventAtMs: Number(e.eventAtMs) || Date.now(),
      reminderMinutesBefore:
        typeof e.reminderMinutesBefore === 'number' ? e.reminderMinutesBefore : 15,
      createdBy: String(e.createdBy || senderId),
      rsvps: {
        going: Array.isArray(r.going) ? r.going.map(String) : [],
        maybe: Array.isArray(r.maybe) ? r.maybe.map(String) : [],
        declined: Array.isArray(r.declined) ? r.declined.map(String) : [],
      },
    };
  }

  let locationData: LocationData | null = null;
  if (d.locationData && typeof d.locationData === 'object') {
    const l = d.locationData as Record<string, unknown>;
    locationData = {
      lat: Number(l.lat) || 0,
      lng: Number(l.lng) || 0,
      label: String(l.label || 'Shared location'),
    };
  }

  const rawReactions =
    d.reactions && typeof d.reactions === 'object'
      ? (d.reactions as Record<string, unknown>)
      : {};
  const reactions: Record<string, string[]> = {};
  Object.entries(rawReactions).forEach(([emoji, list]) => {
    if (Array.isArray(list) && list.length > 0) {
      reactions[emoji] = list.map(String);
    }
  });

  return {
    id: String(d.id || docId),
    senderId,
    senderName: String(d.senderName || 'User'),
    text: String(d.text || ''),
    timestamp: formatMessageTime(createdAtMs),
    createdAtMs,
    isMe: senderId === currentUid,
    status: cleanReceiptStatus(d.status),
    type: cleanMessageType(d.type),
    duration: typeof d.duration === 'string' && d.duration ? d.duration : undefined,
    mediaUrl: typeof d.mediaUrl === 'string' && d.mediaUrl ? d.mediaUrl : undefined,
    fileName: typeof d.fileName === 'string' && d.fileName ? d.fileName : undefined,
    fileSize: typeof d.fileSize === 'number' && d.fileSize > 0 ? d.fileSize : undefined,
    mimeType: typeof d.mimeType === 'string' && d.mimeType ? d.mimeType : undefined,
    sharedVideoTitle:
      typeof d.sharedVideoTitle === 'string' && d.sharedVideoTitle
        ? d.sharedVideoTitle
        : undefined,
    sharedVideoCreator:
      typeof d.sharedVideoCreator === 'string' && d.sharedVideoCreator
        ? d.sharedVideoCreator
        : undefined,
    marketplaceProduct: cleanMarketplaceProductMeta(d.marketplaceProduct),
    pollData,
    eventData,
    locationData,
    replyTo,
    forwarded: Boolean(d.forwarded),
    reactions,
    edited: Boolean(d.edited),
    deletedForAll: Boolean(d.deletedForAll),
    starred: starredByList.includes(currentUid),
    ...(typeof d.clientMsgId === 'string' && d.clientMsgId ? { clientMsgId: d.clientMsgId } : {}),
    deletedForList,
    starredByList,
  };
}

export function getDisappearingTtlMs(timer?: DisappearingTimerOption): number {
  switch (timer) {
    case '24 hours':
      return 24 * 60 * 60 * 1000;
    case '7 days':
      return 7 * 24 * 60 * 60 * 1000;
    case '90 days':
      return 90 * 24 * 60 * 60 * 1000;
    default:
      return 0;
  }
}

export async function ensurePrivateChat(
  currentUser: UserProfile,
  peerUser: PublicUserRecord,
  defaultDisappearingTimer: DisappearingTimerOption = 'Off'
): Promise<string> {
  const myUid = currentUser.uid || currentUser.id;
  const chatId = getPrivateChatId(myUid, peerUser.uid);
  const path = `chats/${chatId}`;

  try {
    const snap = await getDoc(doc(db, 'chats', chatId));
    if (!snap.exists()) {
      const sorted = [myUid, peerUser.uid].sort();
      const chatPayload: Record<string, unknown> = {
        id: chatId,
        participantIds: sorted,
        participantNames: {
          [myUid]: currentUser.name.slice(0, 80),
          [peerUser.uid]: peerUser.fullName.slice(0, 80),
        },
        participantUsernames: {
          [myUid]: currentUser.username.slice(0, 60),
          [peerUser.uid]: peerUser.username.slice(0, 60),
        },
        participantAvatars: {
          [myUid]: (currentUser.avatar || '').slice(0, 65536),
          [peerUser.uid]: (peerUser.avatarUrl || '').slice(0, 65536),
        },
        participantColors: {
          [myUid]: currentUser.avatarColor || '#00A884',
          [peerUser.uid]: peerUser.avatarColor || '#2563EB',
        },
        lastMessageText: `Started a chat with ${peerUser.fullName}`.slice(0, 500),
        lastMessageType: 'text',
        lastMessageSenderId: myUid,
        lastMessageStatus: 'sent',
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (defaultDisappearingTimer !== 'Off') {
        chatPayload.disappearingTimer = defaultDisappearingTimer;
      }
      await setDoc(doc(db, 'chats', chatId), chatPayload);
    }
    return chatId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribePrivateChats(
  uid: string,
  onData: (chats: PrivateChatDoc[]) => void
): () => void {
  if (!uid || auth.currentUser?.uid !== uid) {
    onData([]);
    return () => {};
  }
  const path = 'chats';
  const tracker = trackFirestoreListener(`private_chats:${uid}`, 'chats', path);
  const q = query(collection(db, 'chats'), where('participantIds', 'array-contains', uid), limit(120));
  const unsub = onSnapshot(
    q,
    (snapshot) => {
      const changed = typeof snapshot.docChanges === 'function' ? snapshot.docChanges().length : snapshot.docs.length;
      tracker.onDelivery(Math.max(1, changed || snapshot.docs.length));
      const items: PrivateChatDoc[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data({ serverTimestamps: 'estimate' });
        return {
          id: String(d.id || docSnap.id),
          participantIds: Array.isArray(d.participantIds) ? d.participantIds.map(String) : [],
          participantNames: (d.participantNames as Record<string, string>) || {},
          participantUsernames: (d.participantUsernames as Record<string, string>) || {},
          participantAvatars: (d.participantAvatars as Record<string, string>) || {},
          participantColors: (d.participantColors as Record<string, string>) || {},
          lastMessageText: String(d.lastMessageText || ''),
          lastMessageId: typeof d.lastMessageId === 'string' && d.lastMessageId ? d.lastMessageId : undefined,
          lastMessageType: cleanMessageType(d.lastMessageType),
          lastMessageSenderId: String(d.lastMessageSenderId || ''),
          lastMessageStatus: cleanReceiptStatus(d.lastMessageStatus),
          lastMessageAtMs:
            toMillis(d.lastMessageAt) || (docSnap.metadata.hasPendingWrites ? Date.now() : 0),
          disappearingTimer: cleanDisappearingTimer(d.disappearingTimer),
          pinnedMessage: cleanPinnedMessage(d.pinnedMessage),
          sharedTheme: d.sharedTheme || null,
          marketplaceContext: cleanMarketplaceContextMeta(d.marketplaceContext),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.error(e);
      }
    }
  );
  return () => {
    unsub();
    tracker.dispose();
  };
}

export function subscribeGroupChats(
  uid: string,
  onData: (groups: GroupChatDoc[]) => void
): () => void {
  const path = 'groupChats';
  const tracker = trackFirestoreListener(`group_chats:${uid}`, 'chats', path);
  const q = query(collection(db, 'groupChats'), where('memberIds', 'array-contains', uid), limit(80));
  const unsub = onSnapshot(
    q,
    (snapshot) => {
      const changed = typeof snapshot.docChanges === 'function' ? snapshot.docChanges().length : snapshot.docs.length;
      tracker.onDelivery(Math.max(1, changed || snapshot.docs.length));
      const items: GroupChatDoc[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data({ serverTimestamps: 'estimate' });
        return {
          id: String(d.id || docSnap.id),
          name: String(d.name || 'Group Chat'),
          description: String(d.description || ''),
          avatarUrl: typeof d.avatarUrl === 'string' && d.avatarUrl ? d.avatarUrl : undefined,
          avatarColor: String(d.avatarColor || '#00A884'),
          createdBy: String(d.createdBy || ''),
          memberIds: Array.isArray(d.memberIds) ? d.memberIds.map(String) : [],
          adminIds: Array.isArray(d.adminIds) ? d.adminIds.map(String) : [],
          memberProfiles:
            (d.memberProfiles as GroupChatDoc['memberProfiles']) || {},
          lastMessageText: String(d.lastMessageText || ''),
          lastMessageId: typeof d.lastMessageId === 'string' && d.lastMessageId ? d.lastMessageId : undefined,
          lastMessageType: cleanMessageType(d.lastMessageType),
          lastMessageSenderId: String(d.lastMessageSenderId || ''),
          lastMessageSenderName: String(d.lastMessageSenderName || ''),
          lastMessageAtMs:
            toMillis(d.lastMessageAt) || (docSnap.metadata.hasPendingWrites ? Date.now() : 0),
          disappearingTimer: cleanDisappearingTimer(d.disappearingTimer),
          pinnedMessage: cleanPinnedMessage(d.pinnedMessage),
          sharedTheme: d.sharedTheme || null,
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.error(e);
      }
    }
  );
  return () => {
    unsub();
    tracker.dispose();
  };
}

export function subscribeUserChatEntries(
  uid: string,
  onData: (entries: Record<string, UserChatEntryDoc>) => void
): () => void {
  if (!uid || auth.currentUser?.uid !== uid) {
    onData({});
    return () => {};
  }
  const path = `userChats/${uid}/items`;
  const tracker = trackFirestoreListener(`user_chat_entries:${uid}`, 'chats', path);
  const unsub = onSnapshot(
    query(collection(db, 'userChats', uid, 'items'), limit(200)),
    (snapshot) => {
      const changed = typeof snapshot.docChanges === 'function' ? snapshot.docChanges().length : snapshot.docs.length;
      tracker.onDelivery(Math.max(1, changed || snapshot.docs.length));
      const map: Record<string, UserChatEntryDoc> = {};
      snapshot.docs.forEach((docSnap) => {
        const d = docSnap.data();
        const chatId = String(d.chatId || docSnap.id);
        map[chatId] = {
          uid: String(d.uid || uid),
          chatId,
          isGroup: Boolean(d.isGroup),
          pinned: Boolean(d.pinned),
          archived: Boolean(d.archived),
          muted: Boolean(d.muted),
          favorite: Boolean(d.favorite),
          unreadCount: Number(d.unreadCount) || 0,
          manualUnread: Boolean(d.manualUnread),
          clearedAtMs: Number(d.clearedAtMs) || 0,
          deletedAtMs: Number(d.deletedAtMs) || 0,
          lastReadAtMs: Number(d.lastReadAtMs) || 0,
        };
      });
      onData(map);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.error(e);
      }
    }
  );
  return () => {
    unsub();
    tracker.dispose();
  };
}

const legacyBlocksCacheMap = new Map<string, { fetchedAtMs: number; list: BlockedUserRecord[] }>();
const legacyBlockedByCacheMap = new Map<string, { fetchedAtMs: number; set: Set<string> }>();
const LEGACY_BLOCKS_TTL_MS = 10 * 60_000;

export function subscribeBlockedUsers(
  uid: string,
  onData: (blocks: BlockedUserRecord[]) => void
): () => void {
  if (!uid || auth.currentUser?.uid !== uid) {
    onData([]);
    return () => {};
  }
  const path = 'blockedUsers';
  const tracker = trackFirestoreListener(`blocked_users:${uid}`, 'users', path);
  const mapSnap = (docs: QueryDocumentSnapshot<DocumentData>[]): BlockedUserRecord[] =>
    docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        blockerUid: String(d.blockerUid || uid),
        blockedUid: String(d.blockedUid || ''),
        blockedName: String(d.blockedName || 'User'),
        blockedUsername: String(d.blockedUsername || '@user'),
        createdAtText: formatTimestampLabel(d.createdAt),
      };
    });

  let canonicalList: BlockedUserRecord[] = [];
  let legacyList: BlockedUserRecord[] = legacyBlocksCacheMap.get(uid)?.list || [];
  let knownBlockedUids = new Set<string>();
  let disposed = false;

  const emitMerged = () => {
    if (disposed) return;
    const merged = new Map<string, BlockedUserRecord>();
    legacyList.forEach((b) => merged.set(b.blockedUid, b));
    canonicalList.forEach((b) => merged.set(b.blockedUid, b));
    const nextList = Array.from(merged.values());
    knownBlockedUids.forEach((otherUid) => invalidateBlockPairCache(uid, otherUid));
    nextList.forEach((b) => invalidateBlockPairCache(uid, b.blockedUid));
    knownBlockedUids = new Set(nextList.map((b) => b.blockedUid));
    onData(nextList);
  };

  const unsubCanonical = onSnapshot(
    query(collection(db, 'blockedUsers'), where('blockerUid', '==', uid), limit(150)),
    (snapshot) => {
      tracker.onDelivery(Math.max(1, snapshot.docs.length));
      canonicalList = mapSnap(snapshot.docs);
      emitMerged();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.error(e);
      }
    }
  );

  // One-time cached check for legacy user_blocks instead of keeping a permanent duplicate listener
  const cachedLegacy = legacyBlocksCacheMap.get(uid);
  if (!cachedLegacy || Date.now() - cachedLegacy.fetchedAtMs > LEGACY_BLOCKS_TTL_MS) {
    void getDocs(query(collection(db, 'user_blocks'), where('blockerUid', '==', uid), limit(80)))
      .then((snap) => {
        if (disposed) return;
        recordFirestoreOp('read', Math.max(1, snap.docs.length), 'users');
        legacyList = mapSnap(snap.docs);
        legacyBlocksCacheMap.set(uid, { fetchedAtMs: Date.now(), list: legacyList });
        emitMerged();
      })
      .catch(() => {
        // Ignore legacy fallback errors
      });
  }

  return () => {
    disposed = true;
    unsubCanonical();
    tracker.dispose();
  };
}

export function subscribeBlockedByOthers(
  uid: string,
  onData: (blockerUids: Set<string>) => void
): () => void {
  if (!uid || auth.currentUser?.uid !== uid) {
    onData(new Set());
    return () => {};
  }
  const tracker = trackFirestoreListener(`blocked_by_others:${uid}`, 'users', 'blockedUsers:reverse');
  let canonicalSet = new Set<string>();
  let legacySet = legacyBlockedByCacheMap.get(uid)?.set || new Set<string>();
  let knownBlockerUids = new Set<string>();
  let disposed = false;

  const emit = () => {
    if (disposed) return;
    const combined = new Set<string>([...canonicalSet, ...legacySet]);
    knownBlockerUids.forEach((otherUid) => invalidateBlockPairCache(uid, otherUid));
    combined.forEach((otherUid) => invalidateBlockPairCache(uid, otherUid));
    knownBlockerUids = combined;
    onData(combined);
  };

  const unsub1 = onSnapshot(
    query(collection(db, 'blockedUsers'), where('blockedUid', '==', uid), limit(150)),
    (snap) => {
      tracker.onDelivery(Math.max(1, snap.docs.length));
      canonicalSet = new Set(snap.docs.map((d) => String(d.data().blockerUid || '')));
      emit();
    },
    () => {
      // Ignore transient listener errors
    }
  );

  const cachedLegacy = legacyBlockedByCacheMap.get(uid);
  if (!cachedLegacy || Date.now() - cachedLegacy.fetchedAtMs > LEGACY_BLOCKS_TTL_MS) {
    void getDocs(query(collection(db, 'user_blocks'), where('blockedUid', '==', uid), limit(80)))
      .then((snap) => {
        if (disposed) return;
        recordFirestoreOp('read', Math.max(1, snap.docs.length), 'users');
        legacySet = new Set(snap.docs.map((d) => String(d.data().blockerUid || '')));
        legacyBlockedByCacheMap.set(uid, { fetchedAtMs: Date.now(), set: legacySet });
        emit();
      })
      .catch(() => {
        // Ignore legacy fallback errors
      });
  }

  return () => {
    disposed = true;
    unsub1();
    tracker.dispose();
  };
}

function cleanPresenceMode(val: unknown): PresenceStatusMode {
  if (val === 'busy' || val === 'away' || val === 'invisible') return val;
  return 'online';
}

const lastPresenceFirestoreWriteMap = new Map<
  string,
  { atMs: number; online: boolean; mode: PresenceStatusMode }
>();
const PRESENCE_FIRESTORE_HEARTBEAT_MS = 5 * 60_000;

export async function setRealtimePresence(
  uid: string,
  online: boolean,
  statusMode: PresenceStatusMode = 'online'
): Promise<void> {
  if (!uid) return;
  const nowMs = Date.now();
  const mode = cleanPresenceMode(statusMode);
  const effectiveOnline = Boolean(online) && mode !== 'invisible';
  const path = `presence/${uid}`;

  // RTDB handles fast real-time presence heartbeats without Firestore write cost
  if (rtdb) {
    try {
      await rtdbUpdate(rtdbRef(rtdb, `presence/${uid}`), {
        uid,
        online: effectiveOnline,
        statusMode: mode,
        lastActiveAtMs: mode === 'invisible' ? 0 : rtdbServerTimestamp(),
        disconnectedAtMs: effectiveOnline ? 0 : rtdbServerTimestamp(),
        multiDevice: true,
      });
    } catch {
      // RTDB rules may need deployment via Firebase CLI
    }
  }

  // Only write Firestore presence/{uid} on state transitions or every 5 minutes, and skip when quota throttled
  const prevFs = lastPresenceFirestoreWriteMap.get(uid);
  const stateChanged =
    !prevFs || prevFs.online !== effectiveOnline || prevFs.mode !== mode;
  if (
    !stateChanged &&
    nowMs - (prevFs?.atMs || 0) < PRESENCE_FIRESTORE_HEARTBEAT_MS
  ) {
    return;
  }
  if (effectiveOnline && shouldThrottleNonCriticalWrites('firestore') && !stateChanged) {
    return;
  }

  lastPresenceFirestoreWriteMap.set(uid, { atMs: nowMs, online: effectiveOnline, mode });
  try {
    await setDoc(doc(db, 'presence', uid), {
      uid,
      online: effectiveOnline,
      statusMode: mode,
      lastActiveAtMs: mode === 'invisible' ? 0 : nowMs,
      disconnectedAtMs: effectiveOnline ? 0 : nowMs,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    recordFirestoreOp('write', 1, 'presence');
  } catch (error) {
    console.warn(`Presence update skipped at ${path}:`, error);
  }
}

function getRealtimePresenceConnectionId(uid: string): string {
  const baseDev = getOrCreateDeviceId(uid).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'dev';
  try {
    const key = `nexus_rtdb_tab_conn_${uid}`;
    const existing = sessionStorage.getItem(key);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const rand = Math.random().toString(36).slice(2, 10);
    const created = `${baseDev}_${rand}`.slice(0, 60);
    sessionStorage.setItem(key, created);
    return created;
  } catch {
    return `${baseDev}_${Date.now().toString(36)}`.slice(0, 60);
  }
}

function detectShortPresencePlatform(): string {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  return 'web';
}

export function attachRtdbPresenceListener(
  uid: string,
  statusMode: PresenceStatusMode = 'online'
): () => void {
  if (!uid || !rtdb) {
    return () => {};
  }
  const mode = cleanPresenceMode(statusMode);
  const visible = mode !== 'invisible';
  const connId = getRealtimePresenceConnectionId(uid);
  const platform = detectShortPresencePlatform();
  const connectedRef = rtdbRef(rtdb, '.info/connected');
  const userStatusRef = rtdbRef(rtdb, `presence/${uid}`);
  const connRef = rtdbRef(rtdb, `presence/${uid}/connections/${connId}`);
  const allConnsRef = rtdbRef(rtdb, `presence/${uid}/connections`);

  const publishActiveState = async () => {
    const nowMs = Date.now();
    await rtdbSet(connRef, {
      online: visible,
      lastActiveAtMs: visible ? nowMs : 0,
      platform,
    });
    await rtdbUpdate(userStatusRef, {
      uid,
      online: visible,
      statusMode: mode,
      lastActiveAtMs: visible ? nowMs : 0,
      disconnectedAtMs: visible ? 0 : nowMs,
      multiDevice: true,
    });
  };

  let isConnected = false;
  const unsub = onValue(
    connectedRef,
    (snap) => {
      isConnected = snap.val() === true;
      if (!isConnected) return;
      onDisconnect(connRef)
        .remove()
        .then(() =>
          onDisconnect(userStatusRef).update({
            online: false,
            disconnectedAtMs: rtdbServerTimestamp(),
          })
        )
        .then(() => publishActiveState())
        .catch(() => {
          // Graceful fallback if RTDB rules aren't deployed yet
        });
    },
    () => {
      // Non-fatal RTDB listener warning
    }
  );

  // Keep presence & connection alive across sibling disconnects and browser visibility restores
  const heartbeatIv = window.setInterval(() => {
    if (!isConnected || !visible) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void publishActiveState().catch(() => {});
  }, 25_000);

  const handleVisibility = () => {
    if (!isConnected) return;
    if (document.visibilityState === 'visible') {
      void publishActiveState().catch(() => {});
    }
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  return () => {
    unsub();
    window.clearInterval(heartbeatIv);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
    void (async () => {
      try {
        await rtdbRemove(connRef);
        const snap = await rtdbGet(allConnsRef);
        const connsVal = snap.val() as Record<string, { online?: boolean }> | null;
        const anyOtherOnline = connsVal
          ? Object.values(connsVal).some((c) => Boolean(c && c.online === true))
          : false;
        const nowMs = Date.now();
        await rtdbUpdate(userStatusRef, {
          uid,
          online: visible ? anyOtherOnline : false,
          statusMode: mode,
          lastActiveAtMs: visible ? nowMs : 0,
          disconnectedAtMs: anyOtherOnline && visible ? 0 : nowMs,
          multiDevice: true,
        });
      } catch {
        // Ignore cleanup errors
      }
    })();
  };
}

export function subscribePeerPresence(
  peerUid: string,
  onData: (presence: PeerPresenceDoc) => void
): () => void {
  const path = `presence/${peerUid}`;
  let fsData: {
    online: boolean;
    statusMode: PresenceStatusMode;
    lastActiveAtMs: number;
    lastSeen: unknown;
  } | null = null;
  let rtdbData: {
    online: boolean;
    statusMode?: PresenceStatusMode;
    lastActiveAtMs: number;
  } | null = null;

  const emitCombined = () => {
    const mode = cleanPresenceMode(rtdbData?.statusMode || fsData?.statusMode);
    if (mode === 'invisible') {
      onData({
        uid: peerUid,
        online: false,
        rawOnline: false,
        statusMode: 'invisible',
        lastActiveAtMs: 0,
        lastSeenText: '',
      });
      return;
    }
    const fsActiveMs = fsData?.lastActiveAtMs || toMillis(fsData?.lastSeen);
    const rtdbActiveMs = rtdbData?.lastActiveAtMs || 0;
    const rawOnline = rtdbData ? Boolean(rtdbData.online) : Boolean(fsData?.online);
    const bestActiveMs = Math.max(fsActiveMs, rtdbActiveMs);
    const online = isPresenceOnline(rawOnline, bestActiveMs, fsData?.lastSeen);
    const lastSeenText = formatLastSeenLabel(rawOnline, fsData?.lastSeen, bestActiveMs);
    onData({
      uid: peerUid,
      online,
      rawOnline,
      statusMode: mode,
      lastActiveAtMs: bestActiveMs,
      lastSeenText,
    });
  };

  const unsubFs = onSnapshot(
    doc(db, 'presence', peerUid),
    (snap) => {
      if (!snap.exists()) {
        fsData = null;
      } else {
        const d = snap.data();
        fsData = {
          online: Boolean(d.online),
          statusMode: cleanPresenceMode(d.statusMode),
          lastActiveAtMs: Number(d.lastActiveAtMs) || toMillis(d.lastSeen),
          lastSeen: d.lastSeen,
        };
      }
      emitCombined();
    },
    (error) => {
      // Permission denied is expected when a peer restricts Last Seen & Online privacy
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      if (msg.includes('permission') || msg.includes('insufficient')) {
        fsData = null;
        onData({
          uid: peerUid,
          online: false,
          rawOnline: false,
          statusMode: 'online',
          lastActiveAtMs: 0,
          lastSeenText: '',
        });
        return;
      }
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        console.error(e);
      }
    }
  );

  let unsubRtdb: (() => void) | null = null;
  if (rtdb) {
    try {
      unsubRtdb = onValue(
        rtdbRef(rtdb, `presence/${peerUid}`),
        (snap) => {
          const val = snap.val() as {
            online?: boolean;
            statusMode?: PresenceStatusMode;
            lastActiveAtMs?: number;
            disconnectedAtMs?: number;
            multiDevice?: boolean;
            connections?: Record<string, { online?: boolean; lastActiveAtMs?: number }>;
          } | null;
          if (!val) {
            rtdbData = null;
          } else {
            const connList = val.connections ? Object.values(val.connections) : [];
            const activeConnOnline = connList.some((c) => Boolean(c && c.online === true));
            const maxConnActiveMs = connList.reduce(
              (acc, c) => Math.max(acc, Number(c?.lastActiveAtMs) || 0),
              0
            );
            const effectiveRtdbOnline =
              connList.length > 0
                ? activeConnOnline
                : val.multiDevice
                  ? false
                  : Boolean(val.online);
            rtdbData = {
              online: effectiveRtdbOnline,
              statusMode: val.statusMode,
              lastActiveAtMs: Math.max(
                Number(val.lastActiveAtMs) || 0,
                Number(val.disconnectedAtMs) || 0,
                maxConnActiveMs
              ),
            };
          }
          reportFirebaseSuccess('rtdb');
          emitCombined();
        },
        (rtdbErr) => {
          // Isolate RTDB outage from breaking Firestore chats
          reportFirebaseFailure('rtdb', rtdbErr, `rtdb:presence/${peerUid}`);
        }
      );
    } catch (rtdbCatch) {
      reportFirebaseFailure('rtdb', rtdbCatch, `rtdb:presence/${peerUid}`);
    }
  }

  return () => {
    unsubFs();
    if (unsubRtdb) unsubRtdb();
  };
}

export function subscribeTypingState(
  chatId: string,
  currentUid: string,
  nameLookup: (uid: string) => string,
  onData: (typingUserNames: string[]) => void
): () => void {
  const path = `typing/${chatId}`;
  let latestMap: Record<string, number> = {};
  let expiryTimer: number | null = null;

  const evaluateTyping = () => {
    if (expiryTimer !== null) {
      window.clearTimeout(expiryTimer);
      expiryTimer = null;
    }
    const now = Date.now();
    const activeEntries = Object.entries(latestMap).filter(
      ([uid, ts]) => uid !== currentUid && typeof ts === 'number' && now - ts < 6500
    );
    onData(activeEntries.map(([uid]) => nameLookup(uid)));

    if (activeEntries.length > 0) {
      const oldestActiveTs = Math.min(...activeEntries.map(([, ts]) => ts));
      const msUntilExpire = Math.max(400, 6550 - (now - oldestActiveTs));
      expiryTimer = window.setTimeout(evaluateTyping, msUntilExpire);
    }
  };

  const unsub = onSnapshot(
    doc(db, 'typing', chatId),
    (snap) => {
      if (!snap.exists()) {
        latestMap = {};
        evaluateTyping();
        return;
      }
      const d = snap.data();
      latestMap = (d.typingUsers as Record<string, number>) || {};
      evaluateTyping();
    },
    (error) => {
      if (error instanceof Error && !error.message.includes('permission')) {
        reportFirebaseFailure('firestore', error, path);
        console.warn(`Typing listener (${path}):`, error);
      }
      latestMap = {};
      evaluateTyping();
    }
  );

  return () => {
    unsub();
    if (expiryTimer !== null) {
      window.clearTimeout(expiryTimer);
    }
  };
}

const activeTypingStateMap = new Map<string, number>();

export async function setTypingState(
  chatId: string,
  participantIds: string[],
  currentUid: string,
  isTyping: boolean
): Promise<void> {
  if (!chatId || !currentUid || participantIds.length === 0) return;
  const cacheKey = `${chatId}:${currentUid}`;
  const now = Date.now();
  const prevSentAt = activeTypingStateMap.get(cacheKey) || 0;

  if (!isTyping) {
    if (prevSentAt === 0) return;
    activeTypingStateMap.delete(cacheKey);
  } else {
    // Throttle typing heartbeats to once every 2.5 seconds per chat
    if (now - prevSentAt < 2500) return;
    activeTypingStateMap.set(cacheKey, now);
  }

  const docRef = doc(db, 'typing', chatId);
  try {
    await setDoc(
      docRef,
      {
        chatId,
        participantIds: participantIds.slice(0, 100),
        typingUsers: {
          [currentUid]: isTyping ? now : 0,
        },
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-critical typing error shouldn't interrupt messaging
  }
}

export interface MessagesSubscriptionResult {
  messages: Message[];
  hasMore: boolean;
  oldestDoc: QueryDocumentSnapshot<DocumentData> | null;
}

export function subscribeLatestMessages(params: {
  chatId: string;
  isGroup: boolean;
  currentUid: string;
  clearedAtMs?: number;
  pageSize?: number;
  onData: (result: MessagesSubscriptionResult) => void;
}): () => void {
  const { chatId, isGroup, currentUid, clearedAtMs = 0, pageSize = 60, onData } = params;
  const colRef = isGroup
    ? collection(db, 'groupChats', chatId, 'groupMessages')
    : collection(db, 'chats', chatId, 'messages');

  if (isGroup) {
    const tracker = trackFirestoreListener(`msgs:group:${chatId}`, 'messages', `groupChats/${chatId}/groupMessages`);
    const q = query(colRef, orderBy('createdAt', 'desc'), limit(pageSize));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const changed = typeof snapshot.docChanges === 'function' ? snapshot.docChanges().length : snapshot.docs.length;
        tracker.onDelivery(Math.max(1, changed || snapshot.docs.length));
        const mapped = snapshot.docs
          .map((docSnap) =>
            mapDocToMessage(
              docSnap.id,
              docSnap.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
              currentUid
            )
          )
          .filter(
            (m) =>
              !m.deletedForList.includes(currentUid) &&
              (m.createdAtMs || 0) >= clearedAtMs
          )
          .map(({ deletedForList: _d, starredByList: _s, ...msg }) => msg)
          .reverse();

        const oldestDoc =
          snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null;

        onData({
          messages: mapped,
          hasMore: snapshot.docs.length >= pageSize,
          oldestDoc,
        });
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, `groupChats/${chatId}/groupMessages`);
        } catch (e) {
          console.error(e);
        }
      }
    );
    return () => {
      unsub();
      tracker.dispose();
    };
  }

  const msgTracker = trackFirestoreListener(`msgs:private:${chatId}`, 'messages', `chats/${chatId}/messages`);
  const aiTracker = trackFirestoreListener(`msgs:ai:${chatId}`, 'messages', `chats/${chatId}/ai_replies`);

  let unsubCurrent: (() => void) | null = null;
  let unsubAiReplies: (() => void) | null = null;
  let disposed = false;
  let latestPrivateMsgs: Message[] = [];
  let latestAiMsgs: Message[] = [];
  let latestHasMore = false;
  let latestOldestDoc: QueryDocumentSnapshot<DocumentData> | null = null;

  const emitMergedPrivate = () => {
    if (disposed) return;
    const merged = [...latestPrivateMsgs, ...latestAiMsgs].sort(
      (a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0)
    );
    onData({
      messages: merged,
      hasMore: latestHasMore,
      oldestDoc: latestOldestDoc,
    });
  };

  unsubAiReplies = onSnapshot(
    query(collection(db, 'chats', chatId, 'ai_replies'), limit(40)),
    (snap) => {
      const changed = typeof snap.docChanges === 'function' ? snap.docChanges().length : snap.docs.length;
      if (changed > 0) aiTracker.onDelivery(changed);
      latestAiMsgs = snap.docs
        .filter((d) => d.id !== 'state')
        .map((docSnap) => {
          const data = docSnap.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>;
          const createdAtMs =
            typeof data.createdAtMs === 'number' && data.createdAtMs > 0
              ? data.createdAtMs
              : toMillis(data.createdAt) || Date.now();
          const senderId = typeof data.senderId === 'string' ? data.senderId : 'official_admin_ai';
          return {
            id: docSnap.id,
            senderId,
            senderName:
              typeof data.senderName === 'string' ? data.senderName : 'Nexus Admin AI Assistant',
            text: typeof data.text === 'string' ? data.text : '',
            timestamp: formatMessageTime(createdAtMs),
            createdAtMs,
            isMe: senderId === currentUid,
            status: 'read' as ReceiptStatus,
            type: 'text' as MessageType,
            aiAutoReply: true,
            assistantLabel:
              typeof data.assistantLabel === 'string'
                ? data.assistantLabel
                : 'Nexus Admin AI Assistant',
            aiJobId: typeof data.aiJobId === 'string' ? data.aiJobId : undefined,
          };
        })
        .filter((m) => m.text.length > 0 && (m.createdAtMs || 0) >= clearedAtMs);
      emitMergedPrivate();
    },
    () => {
      // Ignore AI reply subcollection error gracefully
    }
  );

  const attachPrivateListener = (ordered: boolean) => {
    const q = ordered
      ? query(colRef, orderBy('createdAt', 'desc'), limit(pageSize))
      : query(colRef, limit(pageSize));

    unsubCurrent = onSnapshot(
      q,
      (snapshot) => {
        const changed = typeof snapshot.docChanges === 'function' ? snapshot.docChanges().length : snapshot.docs.length;
        msgTracker.onDelivery(Math.max(1, changed || snapshot.docs.length));
        const mapped = snapshot.docs
          .map((docSnap) =>
            mapDocToMessage(
              docSnap.id,
              docSnap.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
              currentUid
            )
          )
          .filter(
            (m) =>
              !m.deletedForList.includes(currentUid) &&
              (m.createdAtMs || 0) >= clearedAtMs
          );

        if (ordered) {
          latestPrivateMsgs = mapped
            .map(({ deletedForList: _d, starredByList: _s, ...msg }) => msg)
            .reverse();
          latestHasMore = snapshot.docs.length >= pageSize;
          latestOldestDoc =
            snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null;
          emitMergedPrivate();
        } else {
          latestPrivateMsgs = mapped
            .sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0))
            .map(({ deletedForList: _d, starredByList: _s, ...msg }) => msg);
          latestHasMore = false;
          latestOldestDoc = null;
          emitMergedPrivate();
        }
      },
      (error) => {
        if (ordered && isMissingIndexError(error) && !disposed) {
          if (unsubCurrent) unsubCurrent();
          attachPrivateListener(false);
          return;
        }
        try {
          handleFirestoreError(error, OperationType.LIST, `chats/${chatId}/messages`);
        } catch (e) {
          console.error(e);
        }
      }
    );
  };

  attachPrivateListener(true);

  return () => {
    disposed = true;
    if (unsubCurrent) unsubCurrent();
    if (unsubAiReplies) unsubAiReplies();
    msgTracker.dispose();
    aiTracker.dispose();
  };
}

export async function fetchOlderMessagesPage(params: {
  chatId: string;
  isGroup: boolean;
  currentUid: string;
  oldestDoc: QueryDocumentSnapshot<DocumentData>;
  clearedAtMs?: number;
  pageSize?: number;
}): Promise<MessagesSubscriptionResult> {
  const { chatId, isGroup, currentUid, oldestDoc, clearedAtMs = 0, pageSize = 35 } = params;
  const colRef = isGroup
    ? collection(db, 'groupChats', chatId, 'groupMessages')
    : collection(db, 'chats', chatId, 'messages');

  const q = query(colRef, orderBy('createdAt', 'desc'), startAfter(oldestDoc), limit(pageSize));

  const snapshot = await getDocs(q);
  const mapped = snapshot.docs
    .map((docSnap) =>
      mapDocToMessage(
        docSnap.id,
        docSnap.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
        currentUid
      )
    )
    .filter(
      (m) =>
        !m.deletedForList.includes(currentUid) &&
        (m.createdAtMs || 0) >= clearedAtMs
    )
    .map(({ deletedForList: _d, starredByList: _s, ...msg }) => msg)
    .reverse();

  const nextOldest =
    snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null;

  return {
    messages: mapped,
    hasMore: snapshot.docs.length >= pageSize,
    oldestDoc: nextOldest,
  };
}

function summarizeMessagePreview(params: {
  type: MessageType;
  text: string;
  fileName?: string;
}): string {
  const { type, text, fileName } = params;
  if (type === 'image') return text && text !== 'Photo' ? `Photo: ${text}` : 'Photo';
  if (type === 'video') return text && text !== 'Video' ? `Video: ${text}` : 'Video';
  if (type === 'document') return `Document: ${fileName || text || 'File'}`;
  if (type === 'audio') return `Audio: ${fileName || text || 'Track'}`;
  if (type === 'voice') return 'Voice message';
  if (type === 'tiktok_share') return `Shared reel: ${text}`;
  if (type === 'product_share') return text ? `Product: ${text}` : 'Shared marketplace product';
  if (type === 'poll') return `Poll: ${text}`;
  if (type === 'event') return `Event: ${text}`;
  if (type === 'location') return `Location: ${text}`;
  return text;
}

export async function sendChatMessage(params: {
  chatId: string;
  isGroup: boolean;
  senderUid: string;
  senderName: string;
  senderAvatarUrl?: string;
  peerAvatarUrl?: string;
  chatName?: string;
  recipientUid?: string;
  participantIds: string[];
  text: string;
  type?: MessageType;
  mediaUrl?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  duration?: string;
  replyTo?: ReplyReference | null;
  pollData?: PollData | null;
  eventData?: GroupEventData | null;
  locationData?: LocationData | null;
  forwarded?: boolean;
  sharedVideoTitle?: string;
  sharedVideoCreator?: string;
  marketplaceProduct?: MarketplaceChatProductMeta | null;
  marketplaceContext?: MarketplaceChatContextMeta | null;
  clientMsgId?: string;
}): Promise<string> {
  const {
    chatId,
    isGroup,
    senderUid,
    senderName,
    senderAvatarUrl = '',
    peerAvatarUrl = '',
    chatName = '',
    recipientUid = '',
    participantIds,
    text,
    type = 'text',
    mediaUrl = '',
    fileName = '',
    fileSize = 0,
    mimeType = '',
    duration = '',
    replyTo = null,
    pollData = null,
    eventData = null,
    locationData = null,
    forwarded = false,
    sharedVideoTitle = '',
    sharedVideoCreator = '',
    marketplaceProduct = null,
    marketplaceContext = null,
    clientMsgId,
  } = params;

  const cleanClient = typeof clientMsgId === 'string'
    ? clientMsgId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60)
    : '';
  const messageId = cleanClient
    ? cleanClient.startsWith('msg_') || cleanClient.startsWith('sched_')
      ? cleanClient.slice(0, 64)
      : `msg_${cleanClient}`.slice(0, 64)
    : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const cleanText = text.trim().slice(0, 4000);

  // Instant 0ms local suspension block so WhatsApp-speed sending never waits for network AI checks
  if (isLocalAccountSuspended()) {
    throw new Error('Your account is currently suspended and cannot send messages.');
  }

  const runBackgroundSafetyGuard = (msgId: string, bodyText: string) => {
    if (!bodyText || clientMsgId?.startsWith('sched_')) return;
    void checkMessageSafetyPreSend({
      chatId,
      text: bodyText,
      clientMsgId: msgId,
    }).then((guard) => {
      if (!guard || typeof window === 'undefined') return;
      if (guard.suspended) {
        setLocalAccountSuspended(true);
        window.dispatchEvent(
          new CustomEvent('nexus:account-suspended', {
            detail: guard,
          })
        );
        return;
      }
      if (guard.action === 'warned' || (!guard.allowed && guard.userNotice)) {
        window.dispatchEvent(
          new CustomEvent('nexus:harassment-warning', {
            detail: guard,
          })
        );
      }
    }).catch(() => {
      // Background safety check never breaks message delivery UX
    });
  };

  const previewText = summarizeMessagePreview({ type, text: cleanText, fileName }).slice(0, 500);

  const batch = writeBatch(db);
  let privateOtherUid = '';

  if (isGroup) {
    const msgRef = doc(db, 'groupChats', chatId, 'groupMessages', messageId);
    const payload: Record<string, unknown> = {
      id: messageId,
      groupId: chatId,
      senderId: senderUid,
      senderName: senderName.slice(0, 80) || 'Member',
      text: cleanText,
      type,
      mediaUrl: mediaUrl.slice(0, 350000),
      fileName: fileName.slice(0, 200),
      fileSize: Math.max(0, Math.round(fileSize)),
      mimeType: mimeType.slice(0, 100),
      duration: duration.slice(0, 20),
      forwarded: Boolean(forwarded),
      sharedVideoTitle: sharedVideoTitle.slice(0, 300),
      sharedVideoCreator: sharedVideoCreator.slice(0, 100),
      reactions: {},
      edited: false,
      deletedForAll: false,
      deletedFor: [],
      starredBy: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (replyTo) {
      payload.replyTo = {
        id: String(replyTo.id || '').slice(0, 64),
        senderId: String(replyTo.senderId || '').slice(0, 128),
        senderName: String(replyTo.senderName || 'Member').slice(0, 80),
        text: String(replyTo.text || '').slice(0, 300),
        type: cleanMessageType(replyTo.type),
      };
    }
    if (pollData) {
      payload.pollData = {
        question: pollData.question.slice(0, 300),
        allowMultiple: Boolean(pollData.allowMultiple),
        options: pollData.options.slice(0, 12).map((o, idx) => ({
          id: String(o.id || `opt_${idx}`).slice(0, 40),
          text: String(o.text || '').slice(0, 140),
          votes: Array.isArray(o.votes) ? o.votes.slice(0, 100) : [],
        })),
        ...(typeof pollData.expiresAtMs === 'number' && pollData.expiresAtMs > 0
          ? { expiresAtMs: pollData.expiresAtMs }
          : {}),
      };
    }
    if (eventData) {
      payload.eventData = {
        id: String(eventData.id || messageId).slice(0, 64),
        title: String(eventData.title || 'Group Event').slice(0, 160),
        description: String(eventData.description || '').slice(0, 500),
        location: String(eventData.location || '').slice(0, 160),
        eventAtMs: Number(eventData.eventAtMs) || Date.now(),
        reminderMinutesBefore: Number(eventData.reminderMinutesBefore ?? 15),
        createdBy: String(eventData.createdBy || senderUid).slice(0, 128),
        rsvps: {
          going: Array.isArray(eventData.rsvps?.going) ? eventData.rsvps.going.slice(0, 200) : [senderUid],
          maybe: Array.isArray(eventData.rsvps?.maybe) ? eventData.rsvps.maybe.slice(0, 200) : [],
          declined: Array.isArray(eventData.rsvps?.declined) ? eventData.rsvps.declined.slice(0, 200) : [],
        },
      };
    }
    if (locationData) {
      payload.locationData = {
        lat: Number(locationData.lat) || 0,
        lng: Number(locationData.lng) || 0,
        label: String(locationData.label || 'Shared location').slice(0, 200),
      };
    }

    batch.set(msgRef, payload);
    batch.update(doc(db, 'groupChats', chatId), {
      lastMessageText: previewText,
      lastMessageId: messageId,
      lastMessageType: type,
      lastMessageSenderId: senderUid,
      lastMessageSenderName: senderName.slice(0, 80) || 'Member',
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    const otherUid = recipientUid || participantIds.find((p) => p !== senderUid) || '';
    if (!otherUid || otherUid === senderUid) {
      throw new Error('Missing recipient for private chat.');
    }
    privateOtherUid = otherUid;

    const sortedParticipants = [senderUid, otherUid].sort();
    const chatRef = doc(db, 'chats', chatId);
    const [blocked, chatSnap] = await Promise.all([
      isChatBlockedBetween(senderUid, otherUid, { bypassCache: false }),
      getDoc(chatRef).catch((readErr) => {
        console.error('[SendMessage Error] Failed reading chat state:', { chatId, senderUid, otherUid }, readErr);
        throw new Error(
          readErr instanceof Error && readErr.message
            ? `Unable to verify conversation state: ${readErr.message}`
            : 'Unable to verify conversation state.'
        );
      }),
    ]);

    if (blocked) {
      throw new Error('Unable to send message');
    }

    let messageParticipants = sortedParticipants;
    let needsChatCreate = false;
    const chatUpdatePayload: Record<string, unknown> = {
      lastMessageText: previewText,
      lastMessageId: messageId,
      lastMessageType: type,
      lastMessageSenderId: senderUid,
      lastMessageStatus: 'sent',
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const sanitizedProductMeta = cleanMarketplaceProductMeta(marketplaceProduct);
    const mergedMarketContext = cleanMarketplaceContextMeta(
      marketplaceContext ||
        (sanitizedProductMeta
          ? {
              isMarketplace: true,
              sellerId: sanitizedProductMeta.sellerId,
              sellerUid: sanitizedProductMeta.sellerUid,
              storeName: sanitizedProductMeta.storeName,
              lastProductId: sanitizedProductMeta.productId,
              lastProductName: sanitizedProductMeta.name,
              lastProductPriceBdt: sanitizedProductMeta.priceBdt,
              lastProductImage: sanitizedProductMeta.image,
              lastOrderId: sanitizedProductMeta.orderId,
            }
          : null)
    );
    if (mergedMarketContext) {
      chatUpdatePayload.marketplaceContext = mergedMarketContext;
    }

    if (!chatSnap.exists()) {
      needsChatCreate = true;
    } else {
      const chatData = chatSnap.data();
      const rawParticipants = Array.isArray(chatData.participantIds)
        ? chatData.participantIds.map(String)
        : [];
      if (
        rawParticipants.length === 2 &&
        rawParticipants.includes(senderUid) &&
        rawParticipants.includes(otherUid)
      ) {
        messageParticipants = rawParticipants;
      }
      if (!chatData.participantNames || typeof chatData.participantNames !== 'object') {
        chatUpdatePayload.participantNames = {
          [senderUid]: senderName.slice(0, 80) || 'User',
          [otherUid]: (chatName || 'Friend').slice(0, 80),
        };
      }
      if (!chatData.participantUsernames || typeof chatData.participantUsernames !== 'object') {
        chatUpdatePayload.participantUsernames = {
          [senderUid]: `@${senderUid.slice(0, 8)}`,
          [otherUid]: `@${otherUid.slice(0, 8)}`,
        };
      }
      if (!chatData.participantAvatars || typeof chatData.participantAvatars !== 'object') {
        chatUpdatePayload.participantAvatars = {
          [senderUid]: (senderAvatarUrl || '').slice(0, 65536),
          [otherUid]: (peerAvatarUrl || '').slice(0, 65536),
        };
      }
      if (!chatData.participantColors || typeof chatData.participantColors !== 'object') {
        chatUpdatePayload.participantColors = {
          [senderUid]: '#00A884',
          [otherUid]: '#2563EB',
        };
      }
    }

    if (needsChatCreate) {
      try {
        await setDoc(chatRef, {
          id: chatId,
          participantIds: sortedParticipants,
          participantNames: {
            [senderUid]: senderName.slice(0, 80) || 'User',
            [otherUid]: (chatName || 'Friend').slice(0, 80),
          },
          participantUsernames: {
            [senderUid]: `@${senderUid.slice(0, 8)}`,
            [otherUid]: `@${otherUid.slice(0, 8)}`,
          },
          participantAvatars: {
            [senderUid]: (senderAvatarUrl || '').slice(0, 65536),
            [otherUid]: (peerAvatarUrl || '').slice(0, 65536),
          },
          participantColors: {
            [senderUid]: '#00A884',
            [otherUid]: '#2563EB',
          },
          lastMessageText: previewText,
          lastMessageId: messageId,
          lastMessageType: type,
          lastMessageSenderId: senderUid,
          lastMessageStatus: 'sent',
          lastMessageAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          ...(mergedMarketContext ? { marketplaceContext: mergedMarketContext } : {}),
        });
      } catch (createErr) {
        const createMsg = createErr instanceof Error ? createErr.message.toLowerCase() : '';
        console.error('[SendMessage Error] Failed creating private chat:', { chatId, senderUid, otherUid }, createErr);
        if (createMsg.includes('permission') || createMsg.includes('insufficient')) {
          const blockedOnCreate = await isChatBlockedBetween(senderUid, otherUid, {
            bypassCache: true,
          }).catch(() => false);
          if (blockedOnCreate) {
            throw new Error('Unable to send message');
          }
          throw new Error('Could not start conversation. Verify your account or permissions and try again.');
        }
        throw new Error('Unable to initialize conversation. Please try again.');
      }
    }

    const msgRef = doc(db, 'chats', chatId, 'messages', messageId);
    const payload: Record<string, unknown> = {
      id: messageId,
      chatId,
      senderId: senderUid,
      recipientId: otherUid,
      senderName: senderName.slice(0, 80) || 'User',
      participantIds: messageParticipants,
      text: cleanText,
      type,
      mediaUrl: mediaUrl.slice(0, 350000),
      fileName: fileName.slice(0, 200),
      fileSize: Math.max(0, Math.round(fileSize)),
      mimeType: mimeType.slice(0, 100),
      duration: duration.slice(0, 20),
      forwarded: Boolean(forwarded),
      sharedVideoTitle: sharedVideoTitle.slice(0, 300),
      sharedVideoCreator: sharedVideoCreator.slice(0, 100),
      reactions: {},
      edited: false,
      deletedForAll: false,
      deletedFor: [],
      starredBy: [],
      status: 'sent',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (replyTo) {
      payload.replyTo = {
        id: String(replyTo.id || '').slice(0, 64),
        senderId: String(replyTo.senderId || '').slice(0, 128),
        senderName: String(replyTo.senderName || 'User').slice(0, 80),
        text: String(replyTo.text || '').slice(0, 300),
        type: cleanMessageType(replyTo.type),
      };
    }
    if (pollData) {
      payload.pollData = {
        question: pollData.question.slice(0, 300),
        allowMultiple: Boolean(pollData.allowMultiple),
        options: pollData.options.slice(0, 12).map((o, idx) => ({
          id: String(o.id || `opt_${idx}`).slice(0, 40),
          text: String(o.text || '').slice(0, 140),
          votes: Array.isArray(o.votes) ? o.votes.slice(0, 100) : [],
        })),
        ...(typeof pollData.expiresAtMs === 'number' && pollData.expiresAtMs > 0
          ? { expiresAtMs: pollData.expiresAtMs }
          : {}),
      };
    }
    if (locationData) {
      payload.locationData = {
        lat: Number(locationData.lat) || 0,
        lng: Number(locationData.lng) || 0,
        label: String(locationData.label || 'Shared location').slice(0, 200),
      };
    }

    if (sanitizedProductMeta) {
      payload.marketplaceProduct = sanitizedProductMeta;
    }

    batch.set(msgRef, payload);
    if (!needsChatCreate) {
      batch.update(chatRef, chatUpdatePayload);
    }
  }

  try {
    await batch.commit();
    runBackgroundSafetyGuard(messageId, cleanText);
    if (!isGroup && privateOtherUid && !cleanClient.startsWith('sched_')) {
      void recordPrivateChatStreakActivityNonBlocking({
        chatId,
        senderUid,
        senderName,
        senderAvatarUrl,
        recipientUid: privateOtherUid,
        recipientName: chatName || 'Friend',
        messageId,
      });
    }
    if (!cleanClient.startsWith('sched_') && (isGroup || (privateOtherUid && privateOtherUid !== senderUid))) {
      void recordChatPetXpNonBlocking({
        messageId,
        chatId,
        isGroup,
        senderUid,
        recipientUid: privateOtherUid || undefined,
        messageType: type,
        text: cleanText,
        replyToSenderId: replyTo?.senderId,
        senderName,
      });
    }
    void dispatchPushForMessage({
      chatId,
      isGroup,
      messageId,
      messageType: type,
      previewText,
      senderName,
      senderAvatarUrl,
      chatName,
      timestampMs: Date.now(),
    });
    return messageId;
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    const isPermOrExists =
      msg.includes('permission') || msg.includes('insufficient') || msg.includes('already');
    if (cleanClient && isPermOrExists) {
      const targetMsgRef = isGroup
        ? doc(db, 'groupChats', chatId, 'groupMessages', messageId)
        : doc(db, 'chats', chatId, 'messages', messageId);
      const serverExisting = await getDocFromServer(targetMsgRef).catch(() => null);
      if (serverExisting && serverExisting.exists()) {
        return messageId;
      }
    }
    if (!isGroup && privateOtherUid && (msg.includes('permission') || msg.includes('insufficient'))) {
      const blockedNow = await isChatBlockedBetween(senderUid, privateOtherUid, {
        bypassCache: true,
      }).catch(() => false);
      if (blockedNow) {
        throw new Error('Unable to send message');
      }
    }
    console.error(
      '[SendMessage Error]',
      isGroup ? `groupChats/${chatId}/groupMessages/${messageId}` : `chats/${chatId}/messages/${messageId}`,
      error
    );
    if (msg.includes('permission') || msg.includes('insufficient')) {
      throw new Error(
        isGroup
          ? 'Could not send group message. Check your group membership or verification status.'
          : 'Message could not be delivered. Please verify your account and try again.'
      );
    }
    throw error instanceof Error ? error : new Error('Message failed to send. Please try again.');
  }
}

export async function editOwnMessage(params: {
  chatId: string;
  isGroup: boolean;
  messageId: string;
  newText: string;
}): Promise<void> {
  const { chatId, isGroup, messageId, newText } = params;
  const cleanText = newText.trim().slice(0, 4000);
  if (!cleanText) return;

  if (isLocalAccountSuspended()) {
    throw new Error('Your account is currently suspended and cannot edit messages.');
  }

  const docRef = isGroup
    ? doc(db, 'groupChats', chatId, 'groupMessages', messageId)
    : doc(db, 'chats', chatId, 'messages', messageId);

  try {
    await updateDoc(docRef, {
      text: cleanText,
      edited: true,
      updatedAt: serverTimestamp(),
    });
    // Analyze edited text asynchronously so editing feels instant like WhatsApp
    void checkMessageSafetyPreSend({
      chatId,
      text: cleanText,
      clientMsgId: `edit_${messageId}_${Date.now()}`,
    }).then((guard) => {
      if (!guard || typeof window === 'undefined') return;
      if (guard.suspended) {
        setLocalAccountSuspended(true);
        window.dispatchEvent(
          new CustomEvent('nexus:account-suspended', {
            detail: guard,
          })
        );
        return;
      }
      if (guard.action === 'warned' || (!guard.allowed && guard.userNotice)) {
        window.dispatchEvent(
          new CustomEvent('nexus:harassment-warning', {
            detail: guard,
          })
        );
      }
    }).catch(() => {
      // Ignore background safety check failure
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docRef.path);
  }
}

export async function deleteMessageForEveryone(params: {
  chatId: string;
  isGroup: boolean;
  messageId: string;
}): Promise<void> {
  const { chatId, isGroup, messageId } = params;
  const docRef = isGroup
    ? doc(db, 'groupChats', chatId, 'groupMessages', messageId)
    : doc(db, 'chats', chatId, 'messages', messageId);

  try {
    await updateDoc(docRef, {
      text: 'This message was deleted',
      mediaUrl: '',
      deletedForAll: true,
      updatedAt: serverTimestamp(),
    });
    void revokeDeletedMessagePetXpNonBlocking({ chatId, messageId });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docRef.path);
  }

  // Keep parent conversation pinnedMessage and lastMessageText in sync
  try {
    const parentRef = isGroup ? doc(db, 'groupChats', chatId) : doc(db, 'chats', chatId);
    const msgCol = isGroup
      ? collection(db, 'groupChats', chatId, 'groupMessages')
      : collection(db, 'chats', chatId, 'messages');
    const [parentSnap, latestSnap] = await Promise.all([
      getDoc(parentRef),
      getDocs(query(msgCol, orderBy('createdAt', 'desc'), limit(1))),
    ]);
    if (!parentSnap.exists()) return;
    const parentData = parentSnap.data() as {
      pinnedMessage?: { id?: string } | null;
    };
    const parentPatch: Record<string, unknown> = {};
    if (parentData.pinnedMessage?.id === messageId) {
      parentPatch.pinnedMessage = null;
    }
    const latestDoc = latestSnap.docs[0];
    if (latestDoc && latestDoc.id === messageId) {
      parentPatch.lastMessageText = 'This message was deleted';
      parentPatch.lastMessageType = 'text';
      parentPatch.updatedAt = serverTimestamp();
    }
    if (Object.keys(parentPatch).length > 0) {
      await updateDoc(parentRef, parentPatch);
    }
  } catch {
    // non-fatal: message doc already marked deletedForAll
  }
}

export async function deleteMessageForSelf(params: {
  chatId: string;
  isGroup: boolean;
  messageId: string;
  uid: string;
}): Promise<void> {
  const { chatId, isGroup, messageId, uid } = params;
  const docRef = isGroup
    ? doc(db, 'groupChats', chatId, 'groupMessages', messageId)
    : doc(db, 'chats', chatId, 'messages', messageId);

  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return;
    const prev = Array.isArray(snap.data().deletedFor)
      ? snap.data().deletedFor.map(String)
      : [];
    if (prev.includes(uid)) return;
    await updateDoc(docRef, {
      deletedFor: [...prev, uid],
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docRef.path);
  }
}

export async function toggleMessageReaction(params: {
  chatId: string;
  isGroup: boolean;
  messageId: string;
  emoji: string;
  uid: string;
}): Promise<void> {
  const { chatId, isGroup, messageId, uid } = params;
  const emoji = String(params.emoji || '').trim();
  if (!emoji || !uid || !chatId || !messageId) return;

  const docRef = isGroup
    ? doc(db, 'groupChats', chatId, 'groupMessages', messageId)
    : doc(db, 'chats', chatId, 'messages', messageId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists()) return;
      const rawReactions = snap.data().reactions;
      const currentReactions: Record<string, string[]> = {};

      if (rawReactions && typeof rawReactions === 'object') {
        Object.entries(rawReactions as Record<string, unknown>).forEach(([key, val]) => {
          if (Array.isArray(val)) {
            const unique = Array.from(new Set(val.map(String).filter(Boolean)));
            if (unique.length > 0) currentReactions[key] = unique;
          }
        });
      }

      const alreadyReactedSameEmoji = (currentReactions[emoji] || []).includes(uid);

      // Strictly enforce at most one active reaction per user per message
      Object.keys(currentReactions).forEach((key) => {
        const filtered = currentReactions[key].filter((u) => u !== uid);
        if (filtered.length > 0) currentReactions[key] = filtered;
        else delete currentReactions[key];
      });

      if (!alreadyReactedSameEmoji) {
        currentReactions[emoji] = [...(currentReactions[emoji] || []), uid];
      }

      tx.update(docRef, {
        reactions: currentReactions,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docRef.path);
  }
}

export async function toggleMessageStarred(params: {
  chatId: string;
  isGroup: boolean;
  messageId: string;
  uid: string;
}): Promise<void> {
  const { chatId, isGroup, messageId, uid } = params;
  const docRef = isGroup
    ? doc(db, 'groupChats', chatId, 'groupMessages', messageId)
    : doc(db, 'chats', chatId, 'messages', messageId);

  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return;
    const rawStarred = snap.data().starredBy;
    const prev: string[] = Array.isArray(rawStarred) ? rawStarred.map(String) : [];
    const next = prev.includes(uid) ? prev.filter((u) => u !== uid) : [...prev, uid];
    await updateDoc(docRef, {
      starredBy: next,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docRef.path);
  }
}

export async function markPrivateMessagesStatus(params: {
  chatId: string;
  currentUid: string;
  participantIds: string[];
  messages: Message[];
  targetStatus: 'delivered' | 'read';
  readReceiptsEnabled?: boolean;
}): Promise<void> {
  const {
    chatId,
    currentUid,
    participantIds,
    messages,
    targetStatus,
    readReceiptsEnabled = true,
  } = params;

  const effectiveStatus: 'delivered' | 'read' =
    targetStatus === 'read' && !readReceiptsEnabled ? 'delivered' : targetStatus;

  const toUpdate = messages.filter((m) => {
    if (m.isMe) return false;
    if (effectiveStatus === 'delivered') return m.status === 'sent';
    return m.status !== 'read';
  });

  if (toUpdate.length === 0 && effectiveStatus !== 'read') return;

  return coalesceRequest(`receipt:${chatId}:${currentUid}:${effectiveStatus}:${toUpdate.length}`, async () => {
    try {
      const batch = writeBatch(db);
      toUpdate.slice(0, 50).forEach((m) => {
        batch.update(doc(db, 'chats', chatId, 'messages', m.id), {
          status: effectiveStatus,
          updatedAt: serverTimestamp(),
        });
      });

      const chatSnap = await getDoc(doc(db, 'chats', chatId));
      const chatData = chatSnap.exists() ? chatSnap.data() : null;
      const shouldSyncSummary =
        Boolean(chatData) &&
        chatData?.lastMessageSenderId !== currentUid &&
        chatData?.lastMessageStatus !== effectiveStatus &&
        (effectiveStatus === 'read' || chatData?.lastMessageStatus === 'sent');

      if (toUpdate.length > 0 || shouldSyncSummary) {
        if (shouldSyncSummary) {
          batch.update(doc(db, 'chats', chatId), {
            lastMessageStatus: effectiveStatus,
            updatedAt: serverTimestamp(),
          });
        }
      }

      const nowMs = Date.now();
      const statusId = `${chatId}_${currentUid}`;
      batch.set(doc(db, 'messageStatus', statusId), {
        id: statusId,
        chatId,
        uid: currentUid,
        participantIds: participantIds.slice(0, 100),
        lastDeliveredMs: nowMs,
        lastReadMs: effectiveStatus === 'read' ? nowMs : 0,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (err) {
      console.warn('Receipt status sync warning:', err);
    }
  });
}

export async function markPrivateChatDeliveredFromSummary(
  chatId: string,
  currentUid: string,
  participantIds: string[]
): Promise<void> {
  return coalesceRequest(`deliver_summary:${chatId}:${currentUid}`, async () => {
    try {
      const colRef = collection(db, 'chats', chatId, 'messages');
      let msgsSnap;
      try {
        msgsSnap = await getDocs(
          query(colRef, orderBy('createdAt', 'desc'), limit(25))
        );
      } catch (qErr) {
        if (!isMissingIndexError(qErr)) throw qErr;
        msgsSnap = await getDocs(query(colRef, limit(25)));
      }

      const pendingDelivered = msgsSnap.docs.filter((d) => {
        const data = d.data();
        return String(data.senderId || '') !== currentUid && data.status === 'sent';
      });

      const batch = writeBatch(db);
      pendingDelivered.slice(0, 25).forEach((d) => {
        batch.update(d.ref, {
          status: 'delivered',
          updatedAt: serverTimestamp(),
        });
      });

      batch.update(doc(db, 'chats', chatId), {
        lastMessageStatus: 'delivered',
        updatedAt: serverTimestamp(),
      });

      const statusId = `${chatId}_${currentUid}`;
      batch.set(doc(db, 'messageStatus', statusId), {
        id: statusId,
        chatId,
        uid: currentUid,
        participantIds: participantIds.slice(0, 100),
        lastDeliveredMs: Date.now(),
        lastReadMs: 0,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch {
      // Ignore transient delivery watermark failures
    }
  });
}

export async function upsertUserChatPreferences(
  uid: string,
  chatId: string,
  isGroup: boolean,
  updates: Partial<
    Pick<
      UserChatEntryDoc,
      | 'pinned'
      | 'archived'
      | 'muted'
      | 'favorite'
      | 'unreadCount'
      | 'manualUnread'
      | 'clearedAtMs'
      | 'deletedAtMs'
      | 'lastReadAtMs'
    >
  >,
  existing?: UserChatEntryDoc
): Promise<void> {
  const path = `userChats/${uid}/items/${chatId}`;
  const docRef = doc(db, 'userChats', uid, 'items', chatId);
  try {
    const payload: UserChatEntryDoc = {
      uid,
      chatId,
      isGroup,
      pinned: updates.pinned ?? existing?.pinned ?? false,
      archived: updates.archived ?? existing?.archived ?? false,
      muted: updates.muted ?? existing?.muted ?? false,
      favorite: updates.favorite ?? existing?.favorite ?? false,
      unreadCount: Math.max(0, updates.unreadCount ?? existing?.unreadCount ?? 0),
      manualUnread: updates.manualUnread ?? existing?.manualUnread ?? false,
      clearedAtMs: Math.max(0, updates.clearedAtMs ?? existing?.clearedAtMs ?? 0),
      deletedAtMs: Math.max(0, updates.deletedAtMs ?? existing?.deletedAtMs ?? 0),
      lastReadAtMs: Math.max(0, updates.lastReadAtMs ?? existing?.lastReadAtMs ?? 0),
    };
    await setDoc(docRef, {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    if (updates.unreadCount === 0) {
      void closeLocalChatNotifications(chatId);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteChatForUser(
  uid: string,
  chatId: string,
  isGroup: boolean,
  existing?: UserChatEntryDoc
): Promise<void> {
  const nowMs = getTrustedServerNowMs();
  await upsertUserChatPreferences(
    uid,
    chatId,
    isGroup,
    {
      pinned: false,
      archived: false,
      unreadCount: 0,
      manualUnread: false,
      clearedAtMs: nowMs,
      deletedAtMs: nowMs,
      lastReadAtMs: nowMs,
    },
    existing
  );
}

export async function togglePinMessageInFirestore(params: {
  chatId: string;
  isGroup: boolean;
  pinnedMessage: PinnedMessageInfo | null;
}): Promise<void> {
  const { chatId, isGroup, pinnedMessage } = params;
  const docRef = isGroup ? doc(db, 'groupChats', chatId) : doc(db, 'chats', chatId);
  try {
    await updateDoc(docRef, {
      pinnedMessage: pinnedMessage
        ? {
            id: pinnedMessage.id.slice(0, 64),
            senderId: pinnedMessage.senderId.slice(0, 128),
            senderName: pinnedMessage.senderName.slice(0, 80),
            text: pinnedMessage.text.slice(0, 300),
            type: pinnedMessage.type,
            pinnedByUid: pinnedMessage.pinnedByUid.slice(0, 128),
            pinnedAtMs: Number(pinnedMessage.pinnedAtMs) || Date.now(),
          }
        : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docRef.path);
  }
}

export async function voteOnPollInFirestore(params: {
  chatId: string;
  isGroup: boolean;
  messageId: string;
  optionId: string;
  uid: string;
}): Promise<void> {
  const { chatId, isGroup, messageId, optionId, uid } = params;
  const docRef = isGroup
    ? doc(db, 'groupChats', chatId, 'groupMessages', messageId)
    : doc(db, 'chats', chatId, 'messages', messageId);

  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return;
    const rawPoll = snap.data().pollData as PollData | undefined;
    if (!rawPoll || !Array.isArray(rawPoll.options)) return;
    if (
      rawPoll.closed ||
      (typeof rawPoll.expiresAtMs === 'number' && rawPoll.expiresAtMs > 0 && Date.now() >= rawPoll.expiresAtMs)
    ) {
      throw new Error('This poll has expired and voting is closed.');
    }

    const allowMultiple = Boolean(rawPoll.allowMultiple);
    const nextOptions = rawPoll.options.map((opt) => {
      const votes = Array.isArray(opt.votes) ? opt.votes.map(String) : [];
      const hasVoted = votes.includes(uid);
      if (opt.id === optionId) {
        return {
          ...opt,
          votes: hasVoted ? votes.filter((v) => v !== uid) : [...votes, uid],
        };
      }
      if (!allowMultiple && hasVoted) {
        return {
          ...opt,
          votes: votes.filter((v) => v !== uid),
        };
      }
      return { ...opt, votes };
    });

    await updateDoc(docRef, {
      pollData: {
        question: String(rawPoll.question || ''),
        allowMultiple,
        options: nextOptions,
        ...(typeof rawPoll.expiresAtMs === 'number' && rawPoll.expiresAtMs > 0
          ? { expiresAtMs: rawPoll.expiresAtMs }
          : {}),
      },
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('expired')) throw error;
    handleFirestoreError(error, OperationType.UPDATE, docRef.path);
  }
}

export async function rsvpGroupEventInFirestore(params: {
  chatId: string;
  messageId: string;
  uid: string;
  choice: 'going' | 'maybe' | 'declined';
}): Promise<void> {
  const { chatId, messageId, uid, choice } = params;
  const docRef = doc(db, 'groupChats', chatId, 'groupMessages', messageId);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return;
    const rawEvent = snap.data().eventData as GroupEventData | undefined;
    if (!rawEvent) return;

    const cleanList = (arr?: string[]) =>
      Array.isArray(arr) ? arr.map(String).filter((id) => id !== uid) : [];
    const going = cleanList(rawEvent.rsvps?.going);
    const maybe = cleanList(rawEvent.rsvps?.maybe);
    const declined = cleanList(rawEvent.rsvps?.declined);

    if (choice === 'going') going.push(uid);
    else if (choice === 'maybe') maybe.push(uid);
    else declined.push(uid);

    await updateDoc(docRef, {
      eventData: {
        ...rawEvent,
        rsvps: {
          going: going.slice(0, 200),
          maybe: maybe.slice(0, 200),
          declined: declined.slice(0, 200),
        },
      },
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docRef.path);
  }
}

export async function updateChatDisappearingTimer(params: {
  chatId: string;
  isGroup: boolean;
  timer: DisappearingTimerOption;
}): Promise<void> {
  const { chatId, isGroup, timer } = params;
  const docRef = isGroup ? doc(db, 'groupChats', chatId) : doc(db, 'chats', chatId);
  try {
    await updateDoc(docRef, {
      disappearingTimer: timer,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docRef.path);
  }
}

export async function isChatBlockedBetween(
  uidA: string,
  uidB: string,
  options?: { bypassCache?: boolean }
): Promise<boolean> {
  if (!uidA || !uidB || uidA === uidB) return false;
  const sortedPair = uidA < uidB ? `${uidA}:${uidB}` : `${uidB}:${uidA}`;
  if (!options?.bypassCache) {
    const cached = blockPairCache.get(sortedPair);
    if (typeof cached === 'boolean') return cached;
  }

  const requestKey = `${options?.bypassCache ? 'block_pair_fresh' : 'block_pair'}:${sortedPair}`;
  return coalesceRequest(requestKey, async () => {
    const ids = [
      ['blockedUsers', getBlockDocId(uidA, uidB)],
      ['blockedUsers', getBlockDocId(uidB, uidA)],
      ['user_blocks', getBlockDocId(uidA, uidB)],
      ['user_blocks', getBlockDocId(uidB, uidA)],
    ] as const;

    let hadError = false;
    const snaps = await Promise.all(
      ids.map(([col, id]) =>
        getDoc(doc(db, col, id)).catch(() => {
          hadError = true;
          return null;
        })
      )
    );
    const blocked = snaps.some((s) => Boolean(s && s.exists()));
    if (blocked || !hadError) {
      blockPairCache.set(sortedPair, blocked);
    }
    return blocked;
  });
}

export async function blockUserInFirestore(params: {
  blockerUid: string;
  blockedUid: string;
  blockedName: string;
  blockedUsername: string;
}): Promise<void> {
  const { blockerUid, blockedUid, blockedName, blockedUsername } = params;
  const blockId = getBlockDocId(blockerUid, blockedUid);
  const path = `blockedUsers/${blockId}`;
  const payload = {
    id: blockId,
    blockerUid,
    blockedUid,
    blockedName: blockedName.slice(0, 80),
    blockedUsername: blockedUsername.slice(0, 60),
    createdAt: serverTimestamp(),
  };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'blockedUsers', blockId), payload);
    batch.set(doc(db, 'user_blocks', blockId), payload);
    await batch.commit();
    invalidateBlockPairCache(blockerUid, blockedUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function unblockUserInFirestore(
  blockerUid: string,
  blockedUid: string
): Promise<void> {
  const blockId = getBlockDocId(blockerUid, blockedUid);
  const path = `blockedUsers/${blockId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'blockedUsers', blockId));
    batch.delete(doc(db, 'user_blocks', blockId));
    await batch.commit();
    invalidateBlockPairCache(blockerUid, blockedUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Group Chat Management
export async function createGroupChatInFirestore(params: {
  name: string;
  description: string;
  avatarUrl?: string;
  avatarColor?: string;
  creator: UserProfile;
  initialMembers: PublicUserRecord[];
  defaultDisappearingTimer?: DisappearingTimerOption;
}): Promise<string> {
  const {
    name,
    description,
    avatarUrl = '',
    avatarColor = '#00A884',
    creator,
    initialMembers,
    defaultDisappearingTimer = 'Off',
  } = params;
  const myUid = creator.uid || creator.id;
  const groupId = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const memberIdsSet = new Set<string>([myUid]);
  const memberProfiles: GroupChatDoc['memberProfiles'] = {
    [myUid]: {
      fullName: creator.name.slice(0, 80),
      username: creator.username.slice(0, 60),
      avatarUrl: (creator.avatar || '').slice(0, 65536),
      avatarColor: creator.avatarColor || '#00A884',
    },
  };

  const restrictedNames: string[] = [];
  for (const m of initialMembers) {
    if (memberIdsSet.size >= 100 || memberIdsSet.has(m.uid)) continue;
    const perms = await resolvePeerPrivacyPolicy(m.uid, myUid);
    if (!perms.canAddToGroup) {
      restrictedNames.push(m.fullName);
      continue;
    }
    memberIdsSet.add(m.uid);
    memberProfiles[m.uid] = {
      fullName: m.fullName.slice(0, 80),
      username: m.username.slice(0, 60),
      avatarUrl: (m.avatarUrl || '').slice(0, 65536),
      avatarColor: m.avatarColor || '#2563EB',
    };
  }

  if (restrictedNames.length > 0 && memberIdsSet.size === 1) {
    throw new Error(
      `Cannot add ${restrictedNames.join(', ')} due to their group privacy settings.`
    );
  }

  const cleanName = name.trim().slice(0, 80);
  if (!cleanName) throw new Error('Group name is required.');

  const path = `groupChats/${groupId}`;
  try {
    const groupPayload: Record<string, unknown> = {
      id: groupId,
      name: cleanName,
      description: description.trim().slice(0, 300),
      avatarUrl: avatarUrl.slice(0, 65536),
      avatarColor: avatarColor.slice(0, 20),
      createdBy: myUid,
      memberIds: Array.from(memberIdsSet),
      adminIds: [myUid],
      memberProfiles,
      lastMessageText: `${creator.name} created group "${cleanName}"`.slice(0, 500),
      lastMessageType: 'text',
      lastMessageSenderId: myUid,
      lastMessageSenderName: creator.name.slice(0, 80),
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (defaultDisappearingTimer !== 'Off') {
      groupPayload.disappearingTimer = defaultDisappearingTimer;
    }
    await setDoc(doc(db, 'groupChats', groupId), groupPayload);
    return groupId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateGroupMetadataInFirestore(
  groupId: string,
  updates: { name: string; description: string; avatarUrl?: string }
): Promise<void> {
  const path = `groupChats/${groupId}`;
  try {
    const payload: Record<string, unknown> = {
      name: updates.name.trim().slice(0, 80) || 'Group Chat',
      description: updates.description.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    };
    if (updates.avatarUrl !== undefined) {
      payload.avatarUrl = updates.avatarUrl.slice(0, 65536);
    }
    await updateDoc(doc(db, 'groupChats', groupId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addMemberToGroupInFirestore(
  groupId: string,
  user: PublicUserRecord
): Promise<void> {
  const path = `groupChats/${groupId}`;
  const viewerUid = auth.currentUser?.uid;
  const perms = await resolvePeerPrivacyPolicy(user.uid, viewerUid);
  if (!perms.canAddToGroup) {
    throw new Error(
      `${user.fullName}'s group privacy setting (${perms.groupPrivacy}) prevents adding them directly.`
    );
  }

  try {
    const snap = await getDoc(doc(db, 'groupChats', groupId));
    if (!snap.exists()) throw new Error('Group no longer exists.');
    const d = snap.data();
    const memberIds: string[] = Array.isArray(d.memberIds) ? d.memberIds.map(String) : [];
    if (memberIds.includes(user.uid)) return;
    if (memberIds.length >= 100) throw new Error('Group member limit (100) reached.');

    const memberProfiles = { ...((d.memberProfiles as GroupChatDoc['memberProfiles']) || {}) };
    memberProfiles[user.uid] = {
      fullName: user.fullName.slice(0, 80),
      username: user.username.slice(0, 60),
      avatarUrl: (user.avatarUrl || '').slice(0, 65536),
      avatarColor: user.avatarColor || '#2563EB',
    };

    await updateDoc(doc(db, 'groupChats', groupId), {
      memberIds: [...memberIds, user.uid],
      memberProfiles,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeMemberFromGroupInFirestore(
  groupId: string,
  targetUid: string
): Promise<void> {
  const path = `groupChats/${groupId}`;
  try {
    const snap = await getDoc(doc(db, 'groupChats', groupId));
    if (!snap.exists()) return;
    const d = snap.data();
    const memberIds: string[] = Array.isArray(d.memberIds) ? d.memberIds.map(String) : [];
    const adminIds: string[] = Array.isArray(d.adminIds) ? d.adminIds.map(String) : [];
    const nextMembers = memberIds.filter((id) => id !== targetUid);
    let nextAdmins = adminIds.filter((id) => id !== targetUid);

    if (nextMembers.length === 0) {
      throw new Error('Cannot remove the last member from a group.');
    }
    if (nextAdmins.length === 0) {
      nextAdmins = [nextMembers[0]];
    }

    const memberProfiles = { ...((d.memberProfiles as GroupChatDoc['memberProfiles']) || {}) };
    delete memberProfiles[targetUid];

    await updateDoc(doc(db, 'groupChats', groupId), {
      memberIds: nextMembers,
      adminIds: nextAdmins,
      memberProfiles,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleGroupAdminRoleInFirestore(
  groupId: string,
  targetUid: string,
  makeAdmin: boolean
): Promise<void> {
  const path = `groupChats/${groupId}`;
  try {
    const snap = await getDoc(doc(db, 'groupChats', groupId));
    if (!snap.exists()) return;
    const d = snap.data();
    const adminIds: string[] = Array.isArray(d.adminIds) ? d.adminIds.map(String) : [];
    let nextAdmins = makeAdmin
      ? Array.from(new Set([...adminIds, targetUid]))
      : adminIds.filter((id) => id !== targetUid);

    if (nextAdmins.length === 0) {
      throw new Error('A group must have at least one admin.');
    }

    await updateDoc(doc(db, 'groupChats', groupId), {
      adminIds: nextAdmins.slice(0, 50),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function buildGroupMemberList(
  group: GroupChatDoc,
  peerVerifiedMap: Record<string, boolean> = {}
): GroupMemberInfo[] {
  return group.memberIds.map((uid) => {
    const prof = group.memberProfiles[uid];
    return {
      uid,
      fullName: prof?.fullName || 'Member',
      username: prof?.username || '@member',
      avatarUrl: prof?.avatarUrl || undefined,
      avatarColor: prof?.avatarColor || '#00A884',
      isAdmin: group.adminIds.includes(uid),
      verified: Boolean(peerVerifiedMap[uid]),
    };
  });
}

export function mergeConversationsFromFirestore(params: {
  myUid: string;
  privateChats: PrivateChatDoc[];
  groupChats: GroupChatDoc[];
  userEntries: Record<string, UserChatEntryDoc>;
  presenceMap: Record<string, PeerPresenceDoc>;
  typingMap: Record<string, string[]>;
  messagesMap: Record<string, Message[]>;
  hasMoreMap: Record<string, boolean>;
  blockedUids: Set<string>;
  blockedByPeerUids?: Set<string>;
  readReceiptsEnabled?: boolean;
  viewerLastSeenSetting?: 'Everyone' | 'My contacts' | 'Nobody';
  peerPrivacyMap?: Record<string, PeerVisibilityPermissions>;
  peerVerifiedMap?: Record<string, boolean>;
}): Conversation[] {
  const {
    myUid,
    privateChats,
    groupChats,
    userEntries,
    presenceMap,
    typingMap,
    messagesMap,
    hasMoreMap,
    blockedUids,
    blockedByPeerUids = new Set<string>(),
    readReceiptsEnabled = true,
    viewerLastSeenSetting = 'My contacts',
    peerPrivacyMap = {},
    peerVerifiedMap = {},
  } = params;

  const nowMs = Date.now();

  const privConvs: Conversation[] = privateChats
    .filter((c) => {
      const entry = userEntries[c.id];
      if (!entry?.deletedAtMs) return true;
      return c.lastMessageAtMs > entry.deletedAtMs || Boolean(entry.manualUnread);
    })
    .map((c) => {
      const peerUid = c.participantIds.find((p) => p !== myUid) || myUid;
      const entry = userEntries[c.id];
      const clearedAtMs = Math.max(entry?.clearedAtMs || 0, entry?.deletedAtMs || 0);
      const lastReadAtMs = entry?.lastReadAtMs || 0;
      const disappearingTtlMs = getDisappearingTtlMs(c.disappearingTimer);
      const loadedMsgs = messagesMap[c.id] || [];
      const visibleMsgs = loadedMsgs
        .filter(
          (m) =>
            (m.createdAtMs || 0) >= clearedAtMs &&
            (disappearingTtlMs === 0 || !m.createdAtMs || nowMs - m.createdAtMs <= disappearingTtlMs)
        )
        .map((m) =>
          !readReceiptsEnabled && m.status === 'read'
            ? { ...m, status: 'delivered' as ReceiptStatus }
            : m
        );

      const peerPerms = peerPrivacyMap[peerUid];
      const canSeeLastSeen =
        viewerLastSeenSetting === 'Nobody' ? false : (peerPerms ? peerPerms.canSeeLastSeen : true);
      const canSeePhoto = peerPerms ? peerPerms.canSeeProfilePhoto : true;

      const peerPresence = presenceMap[peerUid];
      const peerIsInvisible = peerPresence?.statusMode === 'invisible';
      const effectivePeerOnline =
        canSeeLastSeen && peerPresence && !peerIsInvisible
          ? isPresenceOnline(
              Boolean(peerPresence.rawOnline),
              peerPresence.lastActiveAtMs,
              peerPresence.lastActiveAtMs
            )
          : false;
      const effectiveLastSeen =
        canSeeLastSeen && !peerIsInvisible
          ? peerPresence
            ? formatLastSeenLabel(
                Boolean(peerPresence.rawOnline),
                peerPresence.lastActiveAtMs,
                peerPresence.lastActiveAtMs
              )
            : 'offline'
          : '';

      const unreadFromLoaded = visibleMsgs.filter(
        (m) => !m.isMe && (m.createdAtMs || 0) > lastReadAtMs
      ).length;
      const hasUnreadSummary =
        c.lastMessageSenderId !== myUid &&
        c.lastMessageAtMs > lastReadAtMs &&
        c.lastMessageAtMs > clearedAtMs;
      const computedUnread = Math.max(unreadFromLoaded, hasUnreadSummary ? 1 : 0);
      const unreadCount = Math.max(computedUnread, entry?.manualUnread ? 1 : 0);

      const typingNames = typingMap[c.id] || [];
      const clearedSummary = clearedAtMs > 0 && c.lastMessageAtMs <= clearedAtMs;
      const effectiveSummaryStatus =
        !readReceiptsEnabled && c.lastMessageStatus === 'read'
          ? 'delivered'
          : c.lastMessageStatus;

      return {
        id: c.id,
        name: c.participantNames[peerUid] || 'Friend',
        peerUid,
        peerUsername: c.participantUsernames[peerUid] || '@friend',
        verified: Boolean(peerVerifiedMap[peerUid]),
        avatar: canSeePhoto ? c.participantAvatars[peerUid] || undefined : undefined,
        avatarColor: c.participantColors[peerUid] || '#00A884',
        isGroup: false,
        participantIds: c.participantIds,
        isFavorite: entry?.favorite || false,
        isPinned: entry?.pinned || false,
        isArchived: entry?.archived || false,
        isMuted: entry?.muted || false,
        manualUnread: Boolean(entry?.manualUnread),
        disappearingTimer: c.disappearingTimer || 'Off',
        pinnedMessage: c.pinnedMessage || null,
        sharedTheme: c.sharedTheme || null,
        isBlocked: blockedUids.has(peerUid),
        blockedByPeer: blockedByPeerUids.has(peerUid),
        isOnline: effectivePeerOnline,
        presenceStatus: canSeeLastSeen && peerPresence ? peerPresence.statusMode : undefined,
        lastSeen: effectiveLastSeen,
        unreadCount,
        lastMessageText: clearedSummary ? 'Chat history cleared' : c.lastMessageText,
        lastMessageTime: formatMessageTime(c.lastMessageAtMs),
        lastMessageAtMs: c.lastMessageAtMs,
        lastMessageIsMe: c.lastMessageSenderId === myUid && !clearedSummary,
        lastMessageStatus: effectiveSummaryStatus,
        lastMessageType: clearedSummary ? 'text' : c.lastMessageType,
        typing: typingNames.length > 0,
        typingUserNames: typingNames,
        hasMoreMessages: hasMoreMap[c.id] || false,
        messages: visibleMsgs,
      };
    });

  const groupConvs: Conversation[] = groupChats
    .filter((g) => {
      const entry = userEntries[g.id];
      if (!entry?.deletedAtMs) return true;
      return g.lastMessageAtMs > entry.deletedAtMs || Boolean(entry.manualUnread);
    })
    .map((g) => {
      const entry = userEntries[g.id];
      const clearedAtMs = Math.max(entry?.clearedAtMs || 0, entry?.deletedAtMs || 0);
      const lastReadAtMs = entry?.lastReadAtMs || 0;
      const disappearingTtlMs = getDisappearingTtlMs(g.disappearingTimer);
      const loadedMsgs = messagesMap[g.id] || [];
      const visibleMsgs = loadedMsgs.filter(
        (m) =>
          (m.createdAtMs || 0) >= clearedAtMs &&
          (disappearingTtlMs === 0 || !m.createdAtMs || nowMs - m.createdAtMs <= disappearingTtlMs)
      );

      const unreadFromLoaded = visibleMsgs.filter(
        (m) => !m.isMe && (m.createdAtMs || 0) > lastReadAtMs
      ).length;
      const hasUnreadSummary =
        g.lastMessageSenderId !== myUid &&
        g.lastMessageAtMs > lastReadAtMs &&
        g.lastMessageAtMs > clearedAtMs;
      const computedUnread = Math.max(unreadFromLoaded, hasUnreadSummary ? 1 : 0);
      const unreadCount = Math.max(computedUnread, entry?.manualUnread ? 1 : 0);

      const typingNames = typingMap[g.id] || [];
      const clearedSummary = clearedAtMs > 0 && g.lastMessageAtMs <= clearedAtMs;

      const previewPrefix =
        !clearedSummary && g.lastMessageSenderId && g.lastMessageSenderId !== myUid
          ? `${g.lastMessageSenderName || 'Member'}: `
          : '';

      return {
        id: g.id,
        name: g.name,
        description: g.description,
        createdBy: g.createdBy,
        avatar: g.avatarUrl,
        avatarColor: g.avatarColor,
        isGroup: true,
        participantIds: g.memberIds,
        adminIds: g.adminIds,
        members: buildGroupMemberList(g, peerVerifiedMap),
        membersCount: g.memberIds.length,
        isFavorite: entry?.favorite || false,
        isPinned: entry?.pinned || false,
        isArchived: entry?.archived || false,
        isMuted: entry?.muted || false,
        manualUnread: Boolean(entry?.manualUnread),
        disappearingTimer: g.disappearingTimer || 'Off',
        pinnedMessage: g.pinnedMessage || null,
        sharedTheme: g.sharedTheme || null,
        unreadCount,
        lastMessageText: clearedSummary
          ? 'Chat history cleared'
          : `${previewPrefix}${g.lastMessageText}`,
        lastMessageTime: formatMessageTime(g.lastMessageAtMs),
        lastMessageAtMs: g.lastMessageAtMs,
        lastMessageIsMe: g.lastMessageSenderId === myUid && !clearedSummary,
        lastMessageStatus: 'delivered',
        lastMessageType: clearedSummary ? 'text' : g.lastMessageType,
        typing: typingNames.length > 0,
        typingUserNames: typingNames,
        hasMoreMessages: hasMoreMap[g.id] || false,
        messages: visibleMsgs,
      };
    });

  return [...privConvs, ...groupConvs].sort((a, b) => {
    const pinDiff = Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned));
    if (pinDiff !== 0) return pinDiff;
    return (b.lastMessageAtMs || 0) - (a.lastMessageAtMs || 0);
  });
}

export async function archiveAllChatsForUser(
  uid: string,
  conversations: Conversation[],
  userEntries: Record<string, UserChatEntryDoc>,
  archived: boolean
): Promise<void> {
  await Promise.all(
    conversations.map((c) =>
      upsertUserChatPreferences(
        uid,
        c.id,
        c.isGroup,
        { archived },
        userEntries[c.id]
      )
    )
  );
}

export async function clearAllChatsForUser(
  uid: string,
  conversations: Conversation[],
  userEntries: Record<string, UserChatEntryDoc>
): Promise<void> {
  const nowMs = getTrustedServerNowMs();
  await Promise.all(
    conversations.map((c) =>
      upsertUserChatPreferences(
        uid,
        c.id,
        c.isGroup,
        { clearedAtMs: nowMs, unreadCount: 0, manualUnread: false, lastReadAtMs: nowMs },
        userEntries[c.id]
      )
    )
  );
}

export async function deleteAllChatsForUser(
  uid: string,
  conversations: Conversation[],
  userEntries: Record<string, UserChatEntryDoc>
): Promise<void> {
  await Promise.all(
    conversations.map((c) => deleteChatForUser(uid, c.id, c.isGroup, userEntries[c.id]))
  );
}

export function buildRealChatBackupPayload(params: {
  profile: UserProfile;
  conversations: Conversation[];
}): { json: string; sizeBytes: number; formattedLabel: string } {
  const exported = {
    app: 'NEXUS CHAT PRO',
    exportedAtIso: new Date().toISOString(),
    user: {
      uid: params.profile.uid || params.profile.id,
      name: params.profile.name,
      username: params.profile.username,
    },
    conversationCount: params.conversations.length,
    conversations: params.conversations.map((c) => ({
      id: c.id,
      name: c.name,
      isGroup: c.isGroup,
      lastMessageAtMs: c.lastMessageAtMs || 0,
      messages: c.messages.map((m) => ({
        id: m.id,
        senderName: m.senderName || (m.isMe ? params.profile.name : c.name),
        type: m.type || 'text',
        text: m.text,
        timestamp: m.timestamp,
        createdAtMs: m.createdAtMs || 0,
      })),
    })),
  };
  const json = JSON.stringify(exported, null, 2);
  const sizeBytes = new Blob([json]).size;
  const sizeLabel =
    sizeBytes < 1024
      ? `${sizeBytes} B`
      : sizeBytes < 1024 * 1024
        ? `${(sizeBytes / 1024).toFixed(1)} KB`
        : `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`;
  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return {
    json,
    sizeBytes,
    formattedLabel: `Today at ${timeStr} (${sizeLabel})`,
  };
}

// Persisted Call Logs
export function subscribeCallLogs(
  uid: string,
  onData: (calls: CallRecord[]) => void
): () => void {
  const path = 'call_logs';
  const q = query(collection(db, 'call_logs'), where('uid', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => {
          const data = d.data();
          const createdAtMs = toMillis(data.createdAt);
          const direction: CallRecord['direction'] =
            data.direction === 'incoming' || data.direction === 'missed'
              ? data.direction
              : 'outgoing';
          const callType: CallRecord['callType'] =
            data.callType === 'video' ? 'video' : 'audio';
          return {
            createdAtMs,
            record: {
              id: String(data.id || d.id),
              contactName: String(data.contactName || 'Friend'),
              avatar: typeof data.avatarUrl === 'string' && data.avatarUrl ? data.avatarUrl : undefined,
              avatarColor: String(data.avatarColor || '#00A884'),
              direction,
              callType,
              timestamp: formatTimestampLabel(data.createdAt),
              duration: typeof data.duration === 'string' && data.duration ? data.duration : undefined,
              isGroupCall: Boolean(data.isGroupCall),
            } as CallRecord,
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .map((x) => x.record);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.error(e);
      }
    }
  );
}

export async function saveCallLogToFirestore(params: {
  uid: string;
  contactName: string;
  avatar?: string;
  avatarColor?: string;
  direction: CallRecord['direction'];
  callType: CallRecord['callType'];
  duration?: string;
  isGroupCall?: boolean;
}): Promise<void> {
  const id = `call_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `call_logs/${id}`;
  try {
    await setDoc(doc(db, 'call_logs', id), {
      id,
      uid: params.uid,
      contactName: params.contactName.trim().slice(0, 80) || 'Friend',
      avatarUrl: (params.avatar || '').slice(0, 65536),
      avatarColor: (params.avatarColor || '#00A884').slice(0, 20),
      direction: params.direction,
      callType: params.callType,
      duration: (params.duration || '').slice(0, 30),
      isGroupCall: Boolean(params.isGroupCall),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearCallLogsInFirestore(uid: string): Promise<void> {
  const path = 'call_logs';
  try {
    const snap = await getDocs(query(collection(db, 'call_logs'), where('uid', '==', uid), limit(450)));
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Persisted Communities
export function subscribeCommunities(
  currentUid: string,
  onData: (communities: Community[]) => void
): () => void {
  const path = 'communities';
  return onSnapshot(
    query(collection(db, 'communities'), limit(60)),
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => {
          const data = d.data();
          const memberIds = Array.isArray(data.memberIds) ? data.memberIds.map(String) : [];
          const createdBy = typeof data.createdBy === 'string' ? data.createdBy : memberIds[0] || '';
          const adminIds = Array.isArray(data.adminIds)
            ? data.adminIds.map(String)
            : createdBy
              ? [createdBy]
              : [];
          const rawGroups = Array.isArray(data.groups) ? data.groups : [];
          const groups: CommunityGroup[] = rawGroups
            .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === 'object'))
            .map((g, idx) => ({
              id: String(g.id || `cg_${idx}`),
              name: String(g.name || 'General'),
              avatarColor: String(g.avatarColor || '#00A884'),
              lastMessage: String(g.lastMessage || ''),
              lastMessageTime: String(g.lastMessageTime || 'Now'),
              unreadCount: Number(g.unreadCount) || 0,
              membersCount: Number(g.membersCount) || memberIds.length || 1,
              isAnnouncement: Boolean(g.isAnnouncement),
            }));
          return {
            createdAtMs: toMillis(data.createdAt),
            community: {
              id: String(data.id || d.id),
              name: String(data.name || 'Community'),
              description: String(data.description || ''),
              avatarColor: String(data.avatarColor || '#00A884'),
              membersCount: memberIds.length || 1,
              createdAt: formatTimestampLabel(data.createdAt),
              isJoined: memberIds.includes(currentUid),
              inviteLink: String(data.inviteLink || ''),
              groups,
              createdBy,
              memberIds,
              adminIds,
              isPublic: typeof data.isPublic === 'boolean' ? data.isPublic : true,
              category: typeof data.category === 'string' && data.category ? data.category : 'General',
              coverUrl: typeof data.coverUrl === 'string' ? data.coverUrl : undefined,
              suspended: Boolean(data.suspended),
            } as Community,
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .map((x) => x.community);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.error(e);
      }
    }
  );
}

export async function createCommunityInFirestore(params: {
  uid: string;
  name: string;
  description: string;
  initialGroupName: string;
  isPublic?: boolean;
  category?: string;
}): Promise<string | undefined> {
  const id = `com_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanName = params.name.trim().slice(0, 80) || 'Community';
  const cleanSlug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || id;
  const cleanCategory = (params.category || 'General').trim().slice(0, 40) || 'General';
  const path = `communities/${id}`;
  try {
    await setDoc(doc(db, 'communities', id), {
      id,
      name: cleanName,
      description: params.description.trim().slice(0, 300),
      avatarColor: '#00A884',
      createdBy: params.uid,
      memberIds: [params.uid],
      adminIds: [params.uid],
      isPublic: typeof params.isPublic === 'boolean' ? params.isPublic : true,
      category: cleanCategory,
      suspended: false,
      inviteLink: `https://chatwithfriend.app/c/${cleanSlug}`.slice(0, 200),
      groups: [
        {
          id: `cg_ann_${Date.now()}`,
          name: 'Announcements',
          avatarColor: '#00A884',
          lastMessage: `Welcome to ${cleanName}`,
          lastMessageTime: 'Now',
          unreadCount: 0,
          membersCount: 1,
          isAnnouncement: true,
        },
        {
          id: `cg_${Date.now()}`,
          name: params.initialGroupName.trim().slice(0, 60) || 'General Hangout',
          avatarColor: '#2563EB',
          lastMessage: 'Community group created',
          lastMessageTime: 'Now',
          unreadCount: 0,
          membersCount: 1,
          isAnnouncement: false,
        },
      ],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleJoinCommunityInFirestore(
  communityId: string,
  uid: string
): Promise<void> {
  const path = `communities/${communityId}`;
  try {
    const snap = await getDoc(doc(db, 'communities', communityId));
    if (!snap.exists()) return;
    const data = snap.data();
    const rawMembers = data.memberIds;
    const memberIds: string[] = Array.isArray(rawMembers) ? rawMembers.map(String) : [];
    const alreadyMember = memberIds.includes(uid);
    if (!alreadyMember && Boolean(data.suspended)) {
      throw new Error('This community is currently suspended by platform administration.');
    }
    if (!alreadyMember && data.isPublic === false) {
      throw new Error('This community is private and cannot be joined from Discover.');
    }
    const nextMembers = alreadyMember
      ? memberIds.filter((id) => id !== uid)
      : [...memberIds, uid];
    if (nextMembers.length === 0) return;
    await updateDoc(doc(db, 'communities', communityId), {
      memberIds: nextMembers.slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCommunityMetadataInFirestore(
  communityId: string,
  patch: {
    name?: string;
    description?: string;
    category?: string;
    isPublic?: boolean;
  }
): Promise<void> {
  const path = `communities/${communityId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof patch.name === 'string' && patch.name.trim()) {
    payload.name = patch.name.trim().slice(0, 80);
  }
  if (typeof patch.description === 'string') {
    payload.description = patch.description.trim().slice(0, 300);
  }
  if (typeof patch.category === 'string' && patch.category.trim()) {
    payload.category = patch.category.trim().slice(0, 40);
  }
  if (typeof patch.isPublic === 'boolean') {
    payload.isPublic = patch.isPublic;
  }
  try {
    await updateDoc(doc(db, 'communities', communityId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function kickCommunityMemberInFirestore(
  communityId: string,
  targetUid: string
): Promise<void> {
  const path = `communities/${communityId}`;
  try {
    const snap = await getDoc(doc(db, 'communities', communityId));
    if (!snap.exists()) return;
    const data = snap.data();
    const createdBy = String(data.createdBy || '');
    if (targetUid === createdBy) return;
    const memberIds: string[] = Array.isArray(data.memberIds) ? data.memberIds.map(String) : [];
    const adminIds: string[] = Array.isArray(data.adminIds) ? data.adminIds.map(String) : [];
    await updateDoc(doc(db, 'communities', communityId), {
      memberIds: memberIds.filter((id) => id !== targetUid),
      adminIds: adminIds.filter((id) => id !== targetUid),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleCommunityAdminInFirestore(
  communityId: string,
  targetUid: string
): Promise<void> {
  const path = `communities/${communityId}`;
  try {
    const snap = await getDoc(doc(db, 'communities', communityId));
    if (!snap.exists()) return;
    const data = snap.data();
    const createdBy = String(data.createdBy || '');
    if (targetUid === createdBy) return;
    const currentAdmins: string[] = Array.isArray(data.adminIds)
      ? data.adminIds.map(String)
      : createdBy
        ? [createdBy]
        : [];
    const nextAdmins = currentAdmins.includes(targetUid)
      ? currentAdmins.filter((id) => id !== targetUid)
      : [...currentAdmins, targetUid];
    await updateDoc(doc(db, 'communities', communityId), {
      adminIds: nextAdmins.slice(0, 50),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setCommunitySuspendedInFirestore(
  communityId: string,
  suspended: boolean
): Promise<void> {
  const path = `communities/${communityId}`;
  try {
    await updateDoc(doc(db, 'communities', communityId), {
      suspended: Boolean(suspended),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCommunityFromFirestore(communityId: string): Promise<void> {
  const path = `communities/${communityId}`;
  try {
    await deleteDoc(doc(db, 'communities', communityId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Fetch peer statuses for active contacts
export async function fetchPeerStatusesForUids(
  peers: Array<{ uid: string; name: string; avatar?: string; avatarColor: string }>,
  viewedIds: Set<string>
): Promise<StatusContact[]> {
  const results = await Promise.all(
    peers.slice(0, 25).map(async (peer) => {
      try {
        const snap = await getDoc(doc(db, 'user_status', peer.uid));
        if (!snap.exists()) return null;
        const d = snap.data();
        const items: StatusItem[] = Array.isArray(d.items) ? d.items : [];
        if (items.length === 0) return null;
        return {
          id: peer.uid,
          name: peer.name,
          avatar: peer.avatar,
          avatarColor: peer.avatarColor,
          isMe: false,
          viewed: viewedIds.has(peer.uid),
          lastUpdated: String(d.lastUpdatedText || 'Today'),
          items,
        } as StatusContact;
      } catch {
        return null;
      }
    })
  );
  return results.filter((r): r is StatusContact => Boolean(r));
}

