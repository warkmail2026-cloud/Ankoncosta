import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, storage } from '../firebase';
import { apiFetch } from './apiClient';
import { compressImageFile } from './chatMediaService';

function sanitizeStorageName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64) || 'voice';
}
import {
  Conversation,
  CustomBadgeDefinition,
  MemoryAlbumRecord,
  MoodCalendarEntry,
  MoodType,
  OnThisDayMemoryItem,
  ProfileVisitorRecord,
  SecretDiaryEntry,
  UserAssignedBadges,
  VoiceDiaryEntry,
} from '../types';

export const MOOD_OPTIONS: Array<{ id: MoodType; emoji: string; label: string; color: string }> = [
  { id: 'happy', emoji: '😊', label: 'Happy', color: '#25D366' },
  { id: 'excited', emoji: '🤩', label: 'Excited', color: '#F59E0B' },
  { id: 'grateful', emoji: '🙏', label: 'Grateful', color: '#EC4899' },
  { id: 'calm', emoji: '😌', label: 'Calm', color: '#0EA5E9' },
  { id: 'focused', emoji: '🎯', label: 'Focused', color: '#8B5CF6' },
  { id: 'tired', emoji: '😴', label: 'Tired', color: '#64748B' },
  { id: 'sad', emoji: '😔', label: 'Low', color: '#6366F1' },
  { id: 'stressed', emoji: '😵‍💫', label: 'Stressed', color: '#EF4444' },
];

// ===== PROFILE VISITORS =====
export async function recordProfileVisit(params: {
  targetUid: string;
  visitorUid: string;
  visitorName: string;
  visitorUsername: string;
  visitorAvatarUrl?: string;
  visitorAvatarColor?: string;
  visitorShowsVisits: boolean;
  targetAllowsVisitors?: boolean;
}): Promise<void> {
  if (
    !params.targetUid ||
    !params.visitorUid ||
    params.targetUid === params.visitorUid ||
    !params.visitorShowsVisits ||
    params.targetAllowsVisitors === false
  ) {
    return;
  }
  const record: ProfileVisitorRecord = {
    id: params.visitorUid,
    targetUid: params.targetUid,
    visitorUid: params.visitorUid,
    visitorName: (params.visitorName || 'Friend').slice(0, 64),
    visitorUsername: (params.visitorUsername || 'user').slice(0, 40),
    visitorAvatarUrl: params.visitorAvatarUrl?.slice(0, 65000),
    visitorAvatarColor: params.visitorAvatarColor || '#25D366',
    visitedAtMs: Date.now(),
  };
  await setDoc(
    doc(db, 'users', params.targetUid, 'profile_visitors', params.visitorUid),
    { ...record, updatedAt: serverTimestamp() },
    { merge: true }
  );
}

export function subscribeProfileVisitors(
  uid: string,
  onUpdate: (items: ProfileVisitorRecord[]) => void
): () => void {
  if (!uid) return () => {};
  const q = query(
    collection(db, 'users', uid, 'profile_visitors'),
    orderBy('visitedAtMs', 'desc'),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as ProfileVisitorRecord));
    },
    () => {}
  );
}

export async function deleteProfileVisitor(uid: string, visitorUid: string): Promise<void> {
  await deleteDoc(doc(db, 'users', uid, 'profile_visitors', visitorUid));
}

// ===== CUSTOM PROFILE BADGES =====
export function subscribeCustomBadges(
  onUpdate: (badges: CustomBadgeDefinition[]) => void
): () => void {
  const q = query(collection(db, 'custom_badges'), orderBy('createdAtMs', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as CustomBadgeDefinition));
    },
    () => {}
  );
}

export function subscribeUserAssignedBadges(
  uid: string,
  onUpdate: (badgeIds: string[]) => void
): () => void {
  if (!uid) return () => {};
  return onSnapshot(
    doc(db, 'user_badges', uid),
    (snap) => {
      if (!snap.exists()) {
        onUpdate([]);
        return;
      }
      const data = snap.data() as UserAssignedBadges;
      onUpdate(Array.isArray(data.badgeIds) ? data.badgeIds : []);
    },
    () => {}
  );
}

export async function adminSaveCustomBadge(
  badge: Omit<CustomBadgeDefinition, 'createdAtMs' | 'updatedAtMs'> & { createdAtMs?: number }
): Promise<void> {
  const now = Date.now();
  await setDoc(doc(db, 'custom_badges', badge.id), {
    ...badge,
    createdAtMs: badge.createdAtMs || now,
    updatedAtMs: now,
    updatedAt: serverTimestamp(),
  });
}

export async function adminDeleteCustomBadge(badgeId: string): Promise<void> {
  await deleteDoc(doc(db, 'custom_badges', badgeId));
}

export async function adminAssignBadgesToUser(
  targetUid: string,
  badgeIds: string[],
  adminUid: string
): Promise<void> {
  await setDoc(doc(db, 'user_badges', targetUid), {
    uid: targetUid,
    badgeIds: badgeIds.slice(0, 16),
    updatedAtMs: Date.now(),
    updatedByUid: adminUid,
    updatedAt: serverTimestamp(),
  });
}

// ===== SECRET DIARY (PIN + BIOMETRIC PROTECTED ON CLIENT) =====
export function getSecretDiaryPinStorageKey(uid: string): string {
  return `cwf_secret_diary_pin_${uid}`;
}

export function subscribeSecretDiary(
  uid: string,
  onUpdate: (entries: SecretDiaryEntry[]) => void
): () => void {
  if (!uid) return () => {};
  const q = query(
    collection(db, 'users', uid, 'secret_diary'),
    orderBy('updatedAtMs', 'desc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as SecretDiaryEntry));
    },
    () => {}
  );
}

export async function saveSecretDiaryEntry(params: {
  uid: string;
  id?: string;
  title: string;
  content: string;
  mood?: MoodType;
  photoFile?: File | null;
  existingPhotoUrl?: string;
}): Promise<void> {
  const id = params.id || `dry_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  let photoUrl = params.existingPhotoUrl;
  if (params.photoFile) {
    const compressed = await compressImageFile(params.photoFile, 960, 0.78);
    try {
      const resp = await fetch(compressed);
      const blob = await resp.blob();
      const sRef = ref(storage, `diary_media/${params.uid}/${id}_${Date.now()}.jpg`);
      await uploadBytes(sRef, blob, { contentType: 'image/jpeg' });
      photoUrl = await getDownloadURL(sRef);
    } catch {
      photoUrl = compressed.slice(0, 340_000);
    }
  }
  const now = Date.now();
  const payload: Record<string, unknown> = {
    id,
    uid: params.uid,
    title: params.title.trim().slice(0, 120),
    content: params.content.trim().slice(0, 20_000),
    createdAtMs: now,
    updatedAtMs: now,
    updatedAt: serverTimestamp(),
  };
  if (photoUrl) payload.photoUrl = photoUrl;
  if (params.mood) payload.mood = params.mood;
  await setDoc(doc(db, 'users', params.uid, 'secret_diary', id), payload, { merge: true });
}

export async function deleteSecretDiaryEntry(uid: string, id: string): Promise<void> {
  await deleteDoc(doc(db, 'users', uid, 'secret_diary', id));
}

// ===== VOICE DIARY =====
export function subscribeVoiceDiary(
  uid: string,
  onUpdate: (entries: VoiceDiaryEntry[]) => void
): () => void {
  if (!uid) return () => {};
  const q = query(
    collection(db, 'users', uid, 'voice_diary'),
    orderBy('recordedAtMs', 'desc'),
    limit(80)
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as VoiceDiaryEntry));
    },
    () => {}
  );
}

export async function saveVoiceDiaryRecording(params: {
  uid: string;
  title: string;
  description?: string;
  audioBlob: Blob;
  durationSec: number;
}): Promise<VoiceDiaryEntry> {
  const id = `vdy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const ext = params.audioBlob.type.includes('mp4')
    ? 'm4a'
    : params.audioBlob.type.includes('ogg')
      ? 'ogg'
      : 'webm';
  const safeTitle = sanitizeStorageName(params.title || 'voice-note');
  const storagePath = `voice_diary/${params.uid}/${id}_${safeTitle}.${ext}`;
  const storageRef = ref(storage, storagePath);
  await uploadBytes(storageRef, params.audioBlob, {
    contentType: params.audioBlob.type || 'audio/webm',
  });
  const audioUrl = await getDownloadURL(storageRef);

  const now = Date.now();
  const entry: VoiceDiaryEntry = {
    id,
    uid: params.uid,
    title: params.title.trim().slice(0, 120),
    description: params.description?.trim().slice(0, 500) || '',
    audioUrl,
    storagePath,
    durationSec: Math.max(1, Math.round(params.durationSec)),
    recordedAtMs: now,
    createdAtMs: now,
  };
  await setDoc(doc(db, 'users', params.uid, 'voice_diary', id), {
    ...entry,
    updatedAt: serverTimestamp(),
  });
  return entry;
}

export async function deleteVoiceDiaryEntry(uid: string, entry: VoiceDiaryEntry): Promise<void> {
  if (entry.storagePath) {
    await deleteObject(ref(storage, entry.storagePath)).catch(() => {});
  }
  await deleteDoc(doc(db, 'users', uid, 'voice_diary', entry.id));
}

// ===== MOOD CALENDAR =====
export function subscribeMoodCalendar(
  uid: string,
  onUpdate: (entries: MoodCalendarEntry[]) => void
): () => void {
  if (!uid) return () => {};
  const q = query(
    collection(db, 'users', uid, 'mood_calendar'),
    orderBy('updatedAtMs', 'desc'),
    limit(120)
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as MoodCalendarEntry));
    },
    () => {}
  );
}

export async function saveMoodCalendarEntry(params: {
  uid: string;
  dateKey: string;
  mood: MoodType;
  note?: string;
  sharedWithFriends: boolean;
}): Promise<void> {
  const moodMeta = MOOD_OPTIONS.find((m) => m.id === params.mood) || MOOD_OPTIONS[0];
  const entry: MoodCalendarEntry = {
    dateKey: params.dateKey,
    uid: params.uid,
    mood: params.mood,
    emoji: moodMeta.emoji,
    note: params.note?.trim().slice(0, 500) || '',
    sharedWithFriends: params.sharedWithFriends,
    updatedAtMs: Date.now(),
  };
  await setDoc(doc(db, 'users', params.uid, 'mood_calendar', params.dateKey), {
    ...entry,
    updatedAt: serverTimestamp(),
  });
}

export async function fetchFriendLatestSharedMoods(
  friendUids: string[]
): Promise<Array<MoodCalendarEntry & { friendUid: string }>> {
  const results: Array<MoodCalendarEntry & { friendUid: string }> = [];
  const sample = friendUids.slice(0, 12);
  await Promise.all(
    sample.map(async (fUid) => {
      try {
        const q = query(
          collection(db, 'users', fUid, 'mood_calendar'),
          where('sharedWithFriends', '==', true),
          orderBy('updatedAtMs', 'desc'),
          limit(1)
        );
        const snap = await getDocs(q);
        if (!snap.empty) {
          const item = snap.docs[0].data() as MoodCalendarEntry;
          results.push({ ...item, friendUid: fUid });
        }
      } catch {
        // Ignore unavailable friend mood queries
      }
    })
  );
  return results.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

// ===== MEMORY SCRAPBOOK =====
export function subscribeMemoryAlbums(
  uid: string,
  onUpdate: (albums: MemoryAlbumRecord[]) => void
): () => void {
  if (!uid) return () => {};
  const q = query(
    collection(db, 'users', uid, 'memory_albums'),
    orderBy('updatedAtMs', 'desc'),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as MemoryAlbumRecord));
    },
    () => {}
  );
}

export async function createMemoryAlbum(params: {
  uid: string;
  title: string;
  description?: string;
  sharedWithUids?: string[];
}): Promise<MemoryAlbumRecord> {
  const id = `alb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const now = Date.now();
  const album: MemoryAlbumRecord = {
    id,
    uid: params.uid,
    title: params.title.trim().slice(0, 100),
    description: params.description?.trim().slice(0, 400),
    sharedWithUids: (params.sharedWithUids || []).slice(0, 40),
    items: [],
    createdAtMs: now,
    updatedAtMs: now,
  };
  await setDoc(doc(db, 'users', params.uid, 'memory_albums', id), {
    ...album,
    updatedAt: serverTimestamp(),
  });
  return album;
}

export async function addItemToMemoryAlbum(params: {
  uid: string;
  album: MemoryAlbumRecord;
  title: string;
  text: string;
  type: 'note' | 'photo' | 'message';
  photoFile?: File | null;
}): Promise<void> {
  let mediaUrl: string | undefined;
  if (params.photoFile) {
    mediaUrl = await compressImageFile(params.photoFile, 900, 0.78);
    if (mediaUrl.length > 260_000) {
      mediaUrl = await compressImageFile(params.photoFile, 640, 0.65);
    }
  }
  const newItem = {
    itemId: `mi_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    type: mediaUrl ? ('photo' as const) : params.type,
    title: params.title.trim().slice(0, 80),
    text: params.text.trim().slice(0, 1200),
    mediaUrl: mediaUrl?.slice(0, 260_000),
    capturedAtMs: Date.now(),
  };
  const nextItems = [newItem, ...(params.album.items || [])].slice(0, 60);
  await setDoc(
    doc(db, 'users', params.uid, 'memory_albums', params.album.id),
    {
      ...params.album,
      items: nextItems,
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function updateMemoryAlbumSharing(
  uid: string,
  album: MemoryAlbumRecord,
  sharedWithUids: string[]
): Promise<void> {
  await setDoc(
    doc(db, 'users', uid, 'memory_albums', album.id),
    {
      ...album,
      sharedWithUids: sharedWithUids.slice(0, 40),
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function deleteMemoryAlbum(uid: string, albumId: string): Promise<void> {
  await deleteDoc(doc(db, 'users', uid, 'memory_albums', albumId));
}

// ===== ON THIS DAY MEMORIES =====
export function computeOnThisDayFromConversations(
  conversations: Conversation[],
  bookmarks: Array<{ id: string; text: string; senderName: string; createdAtMs: number; chatId: string }> = []
): OnThisDayMemoryItem[] {
  const now = new Date();
  const month = now.getMonth();
  const day = now.getDate();
  const year = now.getFullYear();
  const results: OnThisDayMemoryItem[] = [];

  for (const conv of conversations) {
    for (const msg of conv.messages || []) {
      const ts = msg.createdAtMs || 0;
      if (!ts) continue;
      const dt = new Date(ts);
      if (dt.getMonth() === month && dt.getDate() === day && dt.getFullYear() < year) {
        results.push({
          id: msg.id,
          source: 'album',
          title: `Memory with ${conv.name}`,
          preview: msg.text || (msg.fileName ? `Shared ${msg.fileName}` : 'Shared a memory'),
          yearsAgo: Math.max(1, year - dt.getFullYear()),
          mediaUrl: msg.type === 'image' ? msg.mediaUrl : undefined,
          originalDateMs: ts,
          chatId: conv.id,
        });
      }
    }
  }

  for (const bm of bookmarks) {
    const dt = new Date(bm.createdAtMs);
    if (dt.getMonth() === month && dt.getDate() === day && dt.getFullYear() < year) {
      results.push({
        id: bm.id,
        source: 'bookmark',
        title: `Saved from ${bm.senderName}`,
        preview: bm.text,
        yearsAgo: Math.max(1, year - dt.getFullYear()),
        originalDateMs: bm.createdAtMs,
        chatId: bm.chatId,
      });
    }
  }

  return results.slice(0, 8);
}

// ===== AI MEMORY SEARCH =====
export async function searchMemoriesWithAi(params: {
  query: string;
  mode?: 'search' | 'summarize';
  memories: Array<{ source: string; title: string; snippet: string; dateLabel?: string }>;
}): Promise<{ answer: string; model?: string }> {
  const res = await apiFetch('/api/ai/memory-search', {
    method: 'POST',
    withAuth: true,
    timeoutMs: 25_000,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    answer?: string;
    model?: string;
    error?: string;
  };
  if (!res.ok || !data.answer) {
    throw new Error(data.error || 'Could not search your memories right now.');
  }
  return { answer: data.answer, model: data.model };
}
