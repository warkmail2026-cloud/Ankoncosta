import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { getTrustedServerNowMs } from './connectivityService';
import {
  type ChatStreakRecord,
  DEFAULT_CLIENT_STREAK_CONFIG,
  type StreakAdminStats,
  type StreakConfig,
  type StreakLeaderboardEntry,
  type UserStreakPrefs,
} from '../types';

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const POS_CACHE_PREFIX = 'nexus_streak_prefs_';
let cachedServerTimeDeltaMs = 0;

export const STREAK_EVENT_UPDATED = 'nexus:streak-updated';
export const STREAK_EVENT_MILESTONE = 'nexus:streak-milestone';
export const STREAK_EVENT_BROKEN = 'nexus:streak-broken';

export function getEstimatedDhakaNowMs(): number {
  return getTrustedServerNowMs() + cachedServerTimeDeltaMs;
}

export function getDhakaDateKeyClient(
  nowMs: number = getEstimatedDhakaNowMs(),
  gracePeriodMinutes = 0
): string {
  const graceMs = Math.min(180, Math.max(0, Math.round(gracePeriodMinutes || 0))) * 60 * 1000;
  const adjusted = new Date(nowMs - graceMs + DHAKA_OFFSET_MS);
  const y = adjusted.getUTCFullYear();
  const m = String(adjusted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(adjusted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDateDiffDaysClient(olderKey: string, newerKey: string): number {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(olderKey || ''));
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(newerKey || ''));
  if (!m1 || !m2) return 9999;
  const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.round((t2 - t1) / DAY_MS);
}

export function getDhakaCountdownText(nowMs: number = getEstimatedDhakaNowMs()): string {
  const dhakaNow = nowMs + DHAKA_OFFSET_MS;
  const elapsed = ((dhakaNow % DAY_MS) + DAY_MS) % DAY_MS;
  const remainingMs = Math.max(0, DAY_MS - elapsed);
  const hours = Math.floor(remainingMs / (60 * 60 * 1000));
  const mins = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
  return `${hours}h ${mins}m left (Asia/Dhaka)`;
}

export function normalizeStreakForDhakaToday(
  record: ChatStreakRecord,
  todayKey: string
): ChatStreakRecord {
  if (!record.lastCompletedDateKey || record.currentStreak <= 0) {
    return record;
  }
  const gap = getDateDiffDaysClient(record.lastCompletedDateKey, todayKey);
  if (gap > 1) {
    return {
      ...record,
      currentStreak: 0,
      status: 'broken',
      brokenFromStreak: record.brokenFromStreak || record.currentStreak,
      brokenAtDateKey: record.brokenAtDateKey || todayKey,
    };
  }
  if (record.lastCompletedDateKey === todayKey) {
    return { ...record, status: 'active' };
  }
  return { ...record, status: 'at_risk' };
}

export function loadLocalStreakPrefs(uid: string): UserStreakPrefs {
  const fallback: UserStreakPrefs = {
    uid,
    floatingPosX: 0.88,
    floatingPosY: 0.72,
    hiddenFloating: false,
    celebratedMilestones: [],
    updatedAtMs: Date.now(),
  };
  if (!uid || typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(`${POS_CACHE_PREFIX}${uid}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<UserStreakPrefs>;
    return {
      uid,
      floatingPosX:
        typeof parsed.floatingPosX === 'number' && Number.isFinite(parsed.floatingPosX)
          ? Math.min(0.98, Math.max(0.02, parsed.floatingPosX))
          : fallback.floatingPosX,
      floatingPosY:
        typeof parsed.floatingPosY === 'number' && Number.isFinite(parsed.floatingPosY)
          ? Math.min(0.98, Math.max(0.02, parsed.floatingPosY))
          : fallback.floatingPosY,
      hiddenFloating: Boolean(parsed.hiddenFloating),
      celebratedMilestones: Array.isArray(parsed.celebratedMilestones)
        ? parsed.celebratedMilestones.map(String)
        : [],
      updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : Date.now(),
    };
  } catch {
    return fallback;
  }
}

export function cacheLocalStreakPrefs(uid: string, prefs: UserStreakPrefs): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${POS_CACHE_PREFIX}${uid}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return { 'Content-Type': 'application/json' };
  try {
    const token = await user.getIdToken();
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  } catch {
    return { 'Content-Type': 'application/json' };
  }
}

export async function fetchServerStreakConfig(): Promise<StreakConfig> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/streaks/config', { headers, cache: 'no-store' });
    if (!res.ok) return DEFAULT_CLIENT_STREAK_CONFIG;
    const data = (await res.json()) as {
      ok?: boolean;
      config?: StreakConfig;
      serverNowMs?: number;
    };
    if (typeof data.serverNowMs === 'number' && data.serverNowMs > 0) {
      cachedServerTimeDeltaMs = data.serverNowMs - getTrustedServerNowMs();
    }
    return data.config || DEFAULT_CLIENT_STREAK_CONFIG;
  } catch {
    return DEFAULT_CLIENT_STREAK_CONFIG;
  }
}

export function subscribeStreakConfig(onData: (config: StreakConfig) => void): () => void {
  let active = true;
  void fetchServerStreakConfig().then((cfg) => {
    if (active) onData(cfg);
  });

  const unsub = onSnapshot(
    doc(db, 'app_config', 'streak_config'),
    (snap) => {
      if (!active) return;
      if (snap.exists()) {
        const d = snap.data() as Partial<StreakConfig>;
        onData({
          ...DEFAULT_CLIENT_STREAK_CONFIG,
          ...d,
          milestones: Array.isArray(d.milestones) && d.milestones.length > 0
            ? d.milestones
            : DEFAULT_CLIENT_STREAK_CONFIG.milestones,
        });
      }
    },
    () => {
      // Fallback already hydrated from server REST
    }
  );

  return () => {
    active = false;
    unsub();
  };
}

export function subscribeUserChatStreaks(
  uid: string,
  config: StreakConfig,
  onData: (streaks: ChatStreakRecord[]) => void
): () => void {
  if (!uid) {
    onData([]);
    return () => {};
  }

  let active = true;
  const mergeMap = new Map<string, ChatStreakRecord>();

  const emit = () => {
    if (!active) return;
    const todayKey = getDhakaDateKeyClient(getEstimatedDhakaNowMs(), config.gracePeriodMinutes);
    const list = Array.from(mergeMap.values())
      .map((s) => normalizeStreakForDhakaToday(s, todayKey))
      .sort((a, b) => (b.currentStreak - a.currentStreak) || (b.longestStreak - a.longestStreak) || (b.updatedAtMs - a.updatedAtMs));
    onData(list);
  };

  // Hydrate initial authoritative state from backend REST
  void (async () => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/streaks/mine', { headers, cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; streaks?: ChatStreakRecord[] };
      if (Array.isArray(data.streaks)) {
        for (const item of data.streaks) {
          if (item?.chatId) mergeMap.set(item.chatId, item);
        }
        emit();
      }
    } catch {
      // Non-blocking
    }
  })();

  const onLocalUpdate = (ev: Event) => {
    const detail = (ev as CustomEvent<{ streak?: ChatStreakRecord }>).detail;
    if (detail?.streak?.chatId) {
      mergeMap.set(detail.streak.chatId, detail.streak);
      emit();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(STREAK_EVENT_UPDATED, onLocalUpdate);
  }

  const q = query(
    collection(db, 'chat_streaks'),
    where('participantIds', 'array-contains', uid)
  );

  const unsubFs = onSnapshot(
    q,
    (snap) => {
      for (const d of snap.docs) {
        const rec = d.data() as ChatStreakRecord;
        if (rec?.chatId) {
          const existing = mergeMap.get(rec.chatId);
          if (!existing || (rec.updatedAtMs || 0) >= (existing.updatedAtMs || 0)) {
            mergeMap.set(rec.chatId, rec);
          }
        }
      }
      emit();
    },
    () => {
      // Ignore transient snapshot permission errors
    }
  );

  return () => {
    active = false;
    unsubFs();
    if (typeof window !== 'undefined') {
      window.removeEventListener(STREAK_EVENT_UPDATED, onLocalUpdate);
    }
  };
}

export function subscribeUserStreakPrefs(
  uid: string,
  onData: (prefs: UserStreakPrefs) => void
): () => void {
  if (!uid) return () => {};
  let active = true;
  const local = loadLocalStreakPrefs(uid);
  onData(local);

  const unsub = onSnapshot(
    doc(db, 'user_streak_prefs', uid),
    (snap) => {
      if (!active || !snap.exists()) return;
      const remote = snap.data() as UserStreakPrefs;
      const merged: UserStreakPrefs = {
        ...local,
        ...remote,
        uid,
        floatingPosX: Math.min(0.98, Math.max(0.02, Number(remote.floatingPosX ?? local.floatingPosX))),
        floatingPosY: Math.min(0.98, Math.max(0.02, Number(remote.floatingPosY ?? local.floatingPosY))),
        celebratedMilestones: Array.isArray(remote.celebratedMilestones)
          ? remote.celebratedMilestones
          : local.celebratedMilestones,
      };
      cacheLocalStreakPrefs(uid, merged);
      onData(merged);
    },
    () => {
      // Keep local preference if offline
    }
  );

  return () => {
    active = false;
    unsub();
  };
}

export async function saveUserStreakPrefs(
  uid: string,
  patch: Partial<UserStreakPrefs>
): Promise<UserStreakPrefs> {
  const prev = loadLocalStreakPrefs(uid);
  const next: UserStreakPrefs = {
    uid,
    floatingPosX: Math.min(0.98, Math.max(0.02, Number(patch.floatingPosX ?? prev.floatingPosX))),
    floatingPosY: Math.min(0.98, Math.max(0.02, Number(patch.floatingPosY ?? prev.floatingPosY))),
    hiddenFloating: patch.hiddenFloating !== undefined ? Boolean(patch.hiddenFloating) : prev.hiddenFloating,
    celebratedMilestones: Array.isArray(patch.celebratedMilestones)
      ? patch.celebratedMilestones.slice(0, 80)
      : prev.celebratedMilestones,
    updatedAtMs: Date.now(),
  };

  cacheLocalStreakPrefs(uid, next);

  // Persist to Firestore & backend asynchronously
  void setDoc(doc(db, 'user_streak_prefs', uid), next, { merge: true }).catch(() => {});
  try {
    const headers = await getAuthHeaders();
    await fetch('/api/streaks/preferences', {
      method: 'POST',
      headers,
      body: JSON.stringify(next),
    });
  } catch {
    // Non-blocking fallback handled by localStorage + Firestore
  }
  return next;
}

const BROKEN_ACK_PREFIX = 'nexus_streak_broken_ack_';

function readBrokenAckMap(uid: string): Record<string, string> {
  if (!uid || typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${BROKEN_ACK_PREFIX}${uid}`);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function isBrokenStreakDismissedLocally(uid: string, chatId: string, dateKey: string): boolean {
  if (!uid || !chatId || !dateKey) return false;
  const map = readBrokenAckMap(uid);
  return map[chatId] === dateKey;
}

export function markBrokenStreakDismissedLocally(uid: string, chatId: string, dateKey: string): void {
  if (!uid || !chatId || !dateKey || typeof window === 'undefined') return;
  try {
    const map = readBrokenAckMap(uid);
    map[chatId] = dateKey;
    window.localStorage.setItem(`${BROKEN_ACK_PREFIX}${uid}`, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export async function acknowledgeBrokenStreak(chatId: string, dateKey: string, uid?: string): Promise<void> {
  const effectiveUid = uid || auth.currentUser?.uid || '';
  if (effectiveUid && chatId && dateKey) {
    markBrokenStreakDismissedLocally(effectiveUid, chatId, dateKey);
  }
  try {
    const headers = await getAuthHeaders();
    await fetch('/api/streaks/ack-broken', {
      method: 'POST',
      headers,
      body: JSON.stringify({ chatId, dateKey }),
    });
  } catch {
    // Non-blocking; local dismissal already persisted
  }
}

/**
 * Non-blocking streak hook triggered after private message commit.
 * Strictly preserves WhatsApp-grade instant message delivery.
 */
export async function recordPrivateChatStreakActivityNonBlocking(params: {
  chatId: string;
  senderUid: string;
  senderName: string;
  senderAvatarUrl?: string;
  recipientUid: string;
  recipientName?: string;
  recipientAvatarUrl?: string;
  messageId: string;
}): Promise<void> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/streaks/record-message', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        chatId: params.chatId,
        recipientUid: params.recipientUid,
        messageId: params.messageId,
        senderName: params.senderName,
        senderAvatarUrl: params.senderAvatarUrl || '',
        recipientName: params.recipientName || 'Friend',
        recipientAvatarUrl: params.recipientAvatarUrl || '',
      }),
    });

    if (res.ok) {
      const json = (await res.json()) as {
        ok?: boolean;
        disabled?: boolean;
        incremented?: boolean;
        milestoneReached?: number | null;
        justBroken?: boolean;
        streak?: ChatStreakRecord;
        dhakaDateKey?: string;
      };
      if (json.disabled) return;
      if (json.streak && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(STREAK_EVENT_UPDATED, { detail: { streak: json.streak } })
        );
        if (json.incremented && json.milestoneReached) {
          window.dispatchEvent(
            new CustomEvent(STREAK_EVENT_MILESTONE, {
              detail: {
                streak: json.streak,
                milestoneDays: json.milestoneReached,
              },
            })
          );
        }
        if (json.justBroken && json.streak.brokenFromStreak > 0) {
          window.dispatchEvent(
            new CustomEvent(STREAK_EVENT_BROKEN, {
              detail: { streak: json.streak },
            })
          );
        }
      }
      return;
    }
  } catch {
    // Fall through to resilient Firestore transaction only if API is unreachable
  }

  // Fallback Firestore transaction for offline/preview resilience
  try {
    const sorted = [params.senderUid, params.recipientUid].sort();
    const userAId = sorted[0];
    const userBId = sorted[1];
    const todayKey = getDhakaDateKeyClient();
    const streakRef = doc(db, 'chat_streaks', params.chatId);
    let updatedDoc: ChatStreakRecord | null = null;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(streakRef);
      const nowMs = Date.now();
      const existing = snap.exists() ? (snap.data() as ChatStreakRecord) : null;
      const rolled = existing ? normalizeStreakForDhakaToday(existing, todayKey) : null;
      const prevCounts = rolled?.lastActivityDateKey === todayKey
        ? { ...(rolled.todayCounts || {}) }
        : { [userAId]: 0, [userBId]: 0 };
      prevCounts[params.senderUid] = Math.min(999, Number(prevCounts[params.senderUid] || 0) + 1);
      const cA = Number(prevCounts[userAId] || 0);
      const cB = Number(prevCounts[userBId] || 0);
      const both = cA >= 1 && cB >= 1;

      let currentStreak = rolled?.currentStreak || 0;
      let longestStreak = rolled?.longestStreak || 0;
      let lastCompleted = rolled?.lastCompletedDateKey || '';
      let totalMutual = rolled?.totalMutualDays || 0;
      let milestonesReached = Array.isArray(rolled?.milestonesReached) ? [...rolled.milestonesReached] : [];

      if (both && lastCompleted !== todayKey) {
        if (lastCompleted && getDateDiffDaysClient(lastCompleted, todayKey) === 1 && currentStreak > 0) {
          currentStreak += 1;
        } else {
          currentStreak = 1;
        }
        lastCompleted = todayKey;
        totalMutual += 1;
        if (currentStreak > longestStreak) longestStreak = currentStreak;
        for (const m of [7, 30, 50, 100, 365]) {
          if (currentStreak === m && !milestonesReached.includes(m)) milestonesReached.push(m);
        }
      }

      const nextDoc: ChatStreakRecord = {
        id: params.chatId,
        chatId: params.chatId,
        participantIds: [userAId, userBId],
        userAId,
        userBId,
        participantNames: {
          ...(rolled?.participantNames || {}),
          [params.senderUid]: params.senderName.slice(0, 80),
          ...(params.recipientName ? { [params.recipientUid]: params.recipientName.slice(0, 80) } : {}),
        },
        participantAvatars: {
          ...(rolled?.participantAvatars || {}),
          [params.senderUid]: (params.senderAvatarUrl || '').slice(0, 65536),
          ...(params.recipientAvatarUrl ? { [params.recipientUid]: params.recipientAvatarUrl.slice(0, 65536) } : {}),
        },
        currentStreak,
        longestStreak,
        lastCompletedDateKey: lastCompleted,
        lastActivityDateKey: todayKey,
        todayCounts: prevCounts,
        recentDays: {
          ...(rolled?.recentDays || {}),
          [todayKey]: { countA: cA, countB: cB, completed: both },
        },
        milestonesReached,
        brokenFromStreak: rolled?.brokenFromStreak || 0,
        brokenAtDateKey: rolled?.brokenAtDateKey || '',
        totalMutualDays: totalMutual,
        status: both ? 'active' : currentStreak > 0 ? 'at_risk' : 'pending_today',
        updatedAtMs: nowMs,
      };
      tx.set(streakRef, nextDoc);
      updatedDoc = nextDoc;
    });
    if (updatedDoc && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(STREAK_EVENT_UPDATED, { detail: { streak: updatedDoc } }));
    }
  } catch {
    // Non-blocking safeguard
  }
}

export async function fetchStreakLeaderboard(friendUids: string[]): Promise<{
  leaderboardEnabled: boolean;
  global: StreakLeaderboardEntry[];
  friends: StreakLeaderboardEntry[];
  myRank: number | null;
}> {
  try {
    const headers = await getAuthHeaders();
    const qs = friendUids.length > 0 ? `?friendUids=${encodeURIComponent(friendUids.slice(0, 80).join(','))}` : '';
    const res = await fetch(`/api/streaks/leaderboard${qs}`, { headers, cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as {
        ok?: boolean;
        leaderboardEnabled?: boolean;
        global?: StreakLeaderboardEntry[];
        friends?: StreakLeaderboardEntry[];
        myRank?: number | null;
      };
      if (json.ok && ((json.global && json.global.length > 0) || json.leaderboardEnabled === false)) {
        return {
          leaderboardEnabled: json.leaderboardEnabled !== false,
          global: json.global || [],
          friends: json.friends || [],
          myRank: json.myRank ?? null,
        };
      }
    }
  } catch {
    // Fallback to Firestore query below
  }

  try {
    const q = query(collection(db, 'streak_leaderboard'), orderBy('activeMaxStreak', 'desc'), limit(50));
    const snap = await getDocs(q);
    const all = snap.docs
      .map((d) => d.data() as StreakLeaderboardEntry)
      .filter((e) => (e.longestStreak || 0) > 0 || (e.activeMaxStreak || 0) > 0)
      .map((e, idx) => ({ ...e, rank: idx + 1 }));
    const friendSet = new Set(friendUids);
    const uid = auth.currentUser?.uid || '';
    if (uid) friendSet.add(uid);
    const friends = all
      .filter((e) => friendSet.has(e.uid))
      .map((e, idx) => ({ ...e, rank: idx + 1 }));
    const myRankIdx = all.findIndex((e) => e.uid === uid);
    return {
      leaderboardEnabled: true,
      global: all,
      friends,
      myRank: myRankIdx >= 0 ? myRankIdx + 1 : null,
    };
  } catch {
    return { leaderboardEnabled: true, global: [], friends: [], myRank: null };
  }
}

export async function fetchStreakAdminOverview(): Promise<{
  config: StreakConfig;
  stats: StreakAdminStats;
  pairs: ChatStreakRecord[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/streaks/admin/overview', { headers, cache: 'no-store' });
  const json = (await res.json()) as {
    ok?: boolean;
    error?: string;
    config?: StreakConfig;
    stats?: StreakAdminStats;
    pairs?: ChatStreakRecord[];
  };
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Failed to load streak admin overview.');
  }
  return {
    config: json.config || DEFAULT_CLIENT_STREAK_CONFIG,
    stats: json.stats!,
    pairs: json.pairs || [],
  };
}

export async function saveStreakAdminConfig(patch: Partial<StreakConfig>): Promise<StreakConfig> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/streaks/admin/config', {
    method: 'POST',
    headers,
    body: JSON.stringify(patch),
  });
  const json = (await res.json()) as { ok?: boolean; error?: string; config?: StreakConfig };
  if (!res.ok || !json.ok || !json.config) {
    throw new Error(json.error || 'Failed to save streak configuration.');
  }
  return json.config;
}

export async function manageStreakPairAdmin(params: {
  chatId: string;
  action: 'reset' | 'set';
  newStreak?: number;
}): Promise<{ streak: ChatStreakRecord; stats: StreakAdminStats }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/streaks/admin/manage-pair', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const json = (await res.json()) as {
    ok?: boolean;
    error?: string;
    streak?: ChatStreakRecord;
    stats?: StreakAdminStats;
  };
  if (!res.ok || !json.ok || !json.streak) {
    throw new Error(json.error || 'Failed to update streak record.');
  }
  return { streak: json.streak, stats: json.stats! };
}
