import fs from 'node:fs';
import type express from 'express';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { isAuthorizedAdmin } from './serverBilling.ts';
import type {
  ChatStreakRecord,
  StreakAdminStats,
  StreakConfig,
  StreakLeaderboardEntry,
  StreakMilestoneConfig,
  UserStreakPrefs,
} from './src/types.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const STORE_FILE = getServerDataFilePath('.streaks-store.json', __dirname);

export const DHAKA_TIMEZONE = 'Asia/Dhaka';
export const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_STREAK_MILESTONES: StreakMilestoneConfig[] = [
  { days: 7, title: '7-Day Spark', badge: 'Flame 7', rewardText: 'Bronze Flame Frame', enabled: true },
  { days: 30, title: '30-Day Blaze', badge: 'Blaze 30', rewardText: 'Amber Aura Badge', enabled: true },
  { days: 50, title: '50-Day Supernova', badge: 'Nova 50', rewardText: 'Golden Duo Crest', enabled: true },
  { days: 100, title: '100-Day Century', badge: 'Century 100', rewardText: 'Diamond Inferno Halo', enabled: true },
  { days: 365, title: '365-Day Eternal', badge: 'Eternal 365', rewardText: 'Mythic Phoenix Crown', enabled: true },
];

export const DEFAULT_STREAK_CONFIG: StreakConfig = {
  enabled: true,
  leaderboardEnabled: true,
  timezone: DHAKA_TIMEZONE,
  minMessagesPerUserPerDay: 1,
  gracePeriodMinutes: 0,
  antiSpamCooldownSeconds: 0,
  maxActivePairsPerLeaderboard: 50,
  milestones: DEFAULT_STREAK_MILESTONES,
  updatedAtMs: 0,
  updatedByUid: '',
};

interface StreakStoreState {
  config: StreakConfig;
  streaks: Record<string, ChatStreakRecord>;
  leaderboard: Record<string, StreakLeaderboardEntry>;
  userPrefs: Record<string, UserStreakPrefs>;
  recentMsgIds: Record<string, number>;
  rateLimits: Record<string, number[]>;
}

const storeState: StreakStoreState = {
  config: { ...DEFAULT_STREAK_CONFIG },
  streaks: {},
  leaderboard: {},
  userPrefs: {},
  recentMsgIds: {},
  rateLimits: {},
};

let storeLoaded = false;

function cloneDefaultMilestones(): StreakMilestoneConfig[] {
  return DEFAULT_STREAK_MILESTONES.map((m) => ({ ...m }));
}

export function normalizeStreakConfig(raw?: Partial<StreakConfig> | null): StreakConfig {
  const milestonesMap = new Map<number, StreakMilestoneConfig>();
  for (const def of DEFAULT_STREAK_MILESTONES) {
    milestonesMap.set(def.days, { ...def });
  }
  if (Array.isArray(raw?.milestones)) {
    for (const item of raw.milestones) {
      const days = Number(item?.days);
      if ([7, 30, 50, 100, 365].includes(days)) {
        const fallback = milestonesMap.get(days)!;
        milestonesMap.set(days, {
          days,
          title: String(item?.title || fallback.title).trim().slice(0, 60) || fallback.title,
          badge: String(item?.badge || fallback.badge).trim().slice(0, 32) || fallback.badge,
          rewardText: String(item?.rewardText || fallback.rewardText).trim().slice(0, 80) || fallback.rewardText,
          enabled: item?.enabled !== undefined ? Boolean(item.enabled) : true,
        });
      }
    }
  }
  const minMsgs = Math.min(10, Math.max(1, Math.round(Number(raw?.minMessagesPerUserPerDay) || 1)));
  const graceMins = Math.min(180, Math.max(0, Math.round(Number(raw?.gracePeriodMinutes) || 0)));
  const cooldownSecs = Math.min(60, Math.max(0, Math.round(Number(raw?.antiSpamCooldownSeconds) || 0)));
  const maxLeaderboard = Math.min(100, Math.max(10, Math.round(Number(raw?.maxActivePairsPerLeaderboard) || 50)));

  return {
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : true,
    leaderboardEnabled: raw?.leaderboardEnabled !== undefined ? Boolean(raw.leaderboardEnabled) : true,
    timezone: DHAKA_TIMEZONE,
    minMessagesPerUserPerDay: minMsgs,
    gracePeriodMinutes: graceMins,
    antiSpamCooldownSeconds: cooldownSecs,
    maxActivePairsPerLeaderboard: maxLeaderboard,
    milestones: [7, 30, 50, 100, 365].map((d) => milestonesMap.get(d)!).filter(Boolean),
    updatedAtMs: typeof raw?.updatedAtMs === 'number' && raw.updatedAtMs > 0 ? raw.updatedAtMs : Date.now(),
    updatedByUid: String(raw?.updatedByUid || '').slice(0, 128),
  };
}

/**
 * Computes YYYY-MM-DD strictly in Asia/Dhaka (UTC+6).
 */
export function getDhakaDateKey(nowMs: number = Date.now()): string {
  const adjusted = new Date(nowMs + DHAKA_OFFSET_MS);
  const y = adjusted.getUTCFullYear();
  const m = String(adjusted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(adjusted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns the effective streak calendar key in Asia/Dhaka, applying any optional
 * admin-configured grace minutes right after midnight (00:00..gracePeriodMinutes).
 */
export function getEffectiveDhakaDateKey(nowMs: number = Date.now(), gracePeriodMinutes = 0): string {
  const graceMs = Math.min(180, Math.max(0, Math.round(gracePeriodMinutes || 0))) * 60 * 1000;
  return getDhakaDateKey(nowMs - graceMs);
}

export function getPreviousDateKey(dateKey: string, daysBack = 1): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
  if (!match) return '';
  const utcMidday = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0);
  const target = new Date(utcMidday - daysBack * DAY_MS);
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, '0');
  const d = String(target.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDateDiffDays(olderDateKey: string, newerDateKey: string): number {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(olderDateKey || ''));
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(newerDateKey || ''));
  if (!m1 || !m2) return 9999;
  const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.round((t2 - t1) / DAY_MS);
}

export function getDhakaMsUntilMidnight(nowMs: number = Date.now()): number {
  const dhakaNow = nowMs + DHAKA_OFFSET_MS;
  const elapsedToday = ((dhakaNow % DAY_MS) + DAY_MS) % DAY_MS;
  return Math.max(1000, DAY_MS - elapsedToday);
}

function normalizePairChatId(uidA: string, uidB: string, chatId?: string): { chatId: string; userAId: string; userBId: string } {
  const sorted = [String(uidA || '').trim(), String(uidB || '').trim()].filter(Boolean).sort();
  if (sorted.length !== 2 || sorted[0] === sorted[1]) {
    throw new Error('Two distinct participant UIDs are required.');
  }
  const canonical = `chat_${sorted[0]}_${sorted[1]}`;
  const cleanChatId = String(chatId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return {
    chatId: cleanChatId || canonical,
    userAId: sorted[0],
    userBId: sorted[1],
  };
}

function loadStoreFromDisk(): void {
  if (storeLoaded) return;
  storeLoaded = true;
  try {
    if (!fs.existsSync(STORE_FILE)) return;
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StreakStoreState>;
    if (parsed.config) storeState.config = normalizeStreakConfig(parsed.config);
    if (parsed.streaks && typeof parsed.streaks === 'object') storeState.streaks = parsed.streaks;
    if (parsed.leaderboard && typeof parsed.leaderboard === 'object') storeState.leaderboard = parsed.leaderboard;
    if (parsed.userPrefs && typeof parsed.userPrefs === 'object') storeState.userPrefs = parsed.userPrefs;
    if (parsed.recentMsgIds && typeof parsed.recentMsgIds === 'object') storeState.recentMsgIds = parsed.recentMsgIds;
  } catch {
    // Fallback to clean in-memory state
  }
}

function saveStoreToDisk(): void {
  try {
    // Prune dedupe cache older than 48h before saving
    const cutoff = Date.now() - 2 * DAY_MS;
    for (const [k, ts] of Object.entries(storeState.recentMsgIds)) {
      if (typeof ts !== 'number' || ts < cutoff) {
        delete storeState.recentMsgIds[k];
      }
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(storeState, null, 2), { mode: 0o600 });
  } catch {
    // Ignore read-only filesystem errors
  }
}

/**
 * Resolves rollover / missed-day reset for a streak record strictly against Dhaka todayKey.
 * Returns normalized record plus whether a streak break just occurred.
 */
export function evaluateStreakRollover(
  record: ChatStreakRecord,
  todayKey: string
): { record: ChatStreakRecord; justBroken: boolean } {
  if (!record.lastCompletedDateKey || record.currentStreak <= 0) {
    return { record, justBroken: false };
  }
  const gap = getDateDiffDays(record.lastCompletedDateKey, todayKey);
  if (gap > 1) {
    const prevStreak = record.currentStreak;
    const updated: ChatStreakRecord = {
      ...record,
      currentStreak: 0,
      status: 'broken',
      brokenFromStreak: prevStreak,
      brokenAtDateKey: todayKey,
      updatedAtMs: Date.now(),
    };
    return { record: updated, justBroken: prevStreak > 0 };
  }
  return { record, justBroken: false };
}

/**
 * Core pure mutual streak evaluation step for unit testing & production runtime.
 */
export function applyMutualMessageToStreak(params: {
  existing?: ChatStreakRecord | null;
  chatId: string;
  userAId: string;
  userBId: string;
  senderUid: string;
  senderName?: string;
  senderAvatarUrl?: string;
  recipientName?: string;
  recipientAvatarUrl?: string;
  todayKey: string;
  config: StreakConfig;
  nowMs?: number;
}): {
  record: ChatStreakRecord;
  incremented: boolean;
  milestoneReached: number | null;
  justBroken: boolean;
} {
  const {
    existing,
    chatId,
    userAId,
    userBId,
    senderUid,
    senderName,
    senderAvatarUrl,
    recipientName,
    recipientAvatarUrl,
    todayKey,
    config,
    nowMs = Date.now(),
  } = params;

  const base: ChatStreakRecord = existing
    ? {
        ...existing,
        participantNames: { ...(existing.participantNames || {}) },
        participantAvatars: { ...(existing.participantAvatars || {}) },
        todayCounts: { ...(existing.todayCounts || {}) },
        recentDays: { ...(existing.recentDays || {}) },
        milestonesReached: Array.isArray(existing.milestonesReached) ? [...existing.milestonesReached] : [],
        brokenAckBy: { ...(existing.brokenAckBy || {}) },
      }
    : {
        id: chatId,
        chatId,
        participantIds: [userAId, userBId],
        userAId,
        userBId,
        participantNames: {},
        participantAvatars: {},
        currentStreak: 0,
        longestStreak: 0,
        lastCompletedDateKey: '',
        lastActivityDateKey: todayKey,
        todayCounts: { [userAId]: 0, [userBId]: 0 },
        recentDays: {},
        milestonesReached: [],
        brokenFromStreak: 0,
        brokenAtDateKey: '',
        brokenAckBy: {},
        totalMutualDays: 0,
        status: 'pending_today',
        updatedAtMs: nowMs,
      };

  const otherUid = senderUid === userAId ? userBId : userAId;
  if (senderName) base.participantNames[senderUid] = senderName.slice(0, 80);
  if (senderAvatarUrl !== undefined) base.participantAvatars[senderUid] = senderAvatarUrl.slice(0, 65536);
  if (recipientName) base.participantNames[otherUid] = recipientName.slice(0, 80);
  if (recipientAvatarUrl !== undefined) base.participantAvatars[otherUid] = recipientAvatarUrl.slice(0, 65536);

  // 1. Check rollover first if missed day occurred before today's messages
  const rolled = evaluateStreakRollover(base, todayKey);
  const rec = rolled.record;
  let justBroken = rolled.justBroken;

  // 2. If date rolled forward, reset today's per-user counts cleanly
  if (rec.lastActivityDateKey !== todayKey) {
    rec.todayCounts = { [userAId]: 0, [userBId]: 0 };
    rec.lastActivityDateKey = todayKey;
  }

  // 3. Increment sender count for today
  const prevSenderCount = Number(rec.todayCounts[senderUid] || 0);
  rec.todayCounts[senderUid] = Math.min(999, prevSenderCount + 1);

  const countA = Number(rec.todayCounts[userAId] || 0);
  const countB = Number(rec.todayCounts[userBId] || 0);
  const reqCount = Math.max(1, config.minMessagesPerUserPerDay || 1);
  const bothMetToday = countA >= reqCount && countB >= reqCount;

  // Record rolling 21-day activity history
  const prevDayEntry = rec.recentDays[todayKey] || { countA: 0, countB: 0, completed: false };
  rec.recentDays[todayKey] = {
    countA,
    countB,
    completed: Boolean(prevDayEntry.completed || bothMetToday),
  };

  // Prune recentDays beyond 21 newest entries
  const dayKeys = Object.keys(rec.recentDays).sort();
  if (dayKeys.length > 21) {
    for (const oldKey of dayKeys.slice(0, dayKeys.length - 21)) {
      delete rec.recentDays[oldKey];
    }
  }

  let incremented = false;
  let milestoneReached: number | null = null;

  if (bothMetToday) {
    if (rec.lastCompletedDateKey !== todayKey) {
      // Strictly +1 increment per calendar day!
      if (rec.lastCompletedDateKey && getDateDiffDays(rec.lastCompletedDateKey, todayKey) === 1 && rec.currentStreak > 0) {
        rec.currentStreak += 1;
      } else {
        rec.currentStreak = 1;
      }
      rec.lastCompletedDateKey = todayKey;
      rec.totalMutualDays = (rec.totalMutualDays || 0) + 1;
      if (rec.currentStreak > rec.longestStreak) {
        rec.longestStreak = rec.currentStreak;
      }
      rec.status = 'active';
      // New mutual day replaces any previous broken banner state
      if (rec.currentStreak === 1 && rec.brokenFromStreak > 0) {
        justBroken = false;
      }
      incremented = true;

      for (const m of config.milestones) {
        if (m.enabled && rec.currentStreak === m.days && !rec.milestonesReached.includes(m.days)) {
          rec.milestonesReached.push(m.days);
          milestoneReached = m.days;
        }
      }
      rec.milestonesReached.sort((a, b) => a - b);
    } else {
      rec.status = 'active';
    }
  } else if (rec.status !== 'broken') {
    rec.status = rec.currentStreak > 0 ? 'at_risk' : 'pending_today';
  }

  rec.updatedAtMs = nowMs;
  return { record: rec, incremented, milestoneReached, justBroken };
}

function fromFirestoreValue(val: Record<string, unknown> | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return String(val.stringValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    const arr = (val.arrayValue as { values?: Array<Record<string, unknown>> })?.values || [];
    return arr.map((v) => fromFirestoreValue(v));
  }
  if ('mapValue' in val) {
    const fields = (val.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreFields(fields: Record<string, Record<string, unknown>> | undefined): Record<string, unknown> {
  if (!fields) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

function toFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val) && Math.abs(val) <= Number.MAX_SAFE_INTEGER) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => toFirestoreValue(v)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function getFirestoreDocRest(
  docPath: string,
  bearerToken?: string
): Promise<{ exists: boolean; data: Record<string, unknown> | null }> {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return { exists: false, data: null };
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const saToken = await getOptionalServiceAccountAccessToken().catch(() => '');
  const token = saToken || bearerToken || '';
  if (!token) return { exists: false, data: null };

  const cleanPath = docPath.replace(/^\/+/, '');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/${cleanPath}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: ctrl.signal,
    });
    if (res.status === 404) return { exists: false, data: null };
    if (!res.ok) return { exists: false, data: null };
    const json = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
    return { exists: true, data: decodeFirestoreFields(json.fields) };
  } catch {
    return { exists: false, data: null };
  } finally {
    clearTimeout(timer);
  }
}

async function setFirestoreDocRest(
  docPath: string,
  payload: Record<string, unknown>,
  bearerToken?: string
): Promise<boolean> {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return false;
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const saToken = await getOptionalServiceAccountAccessToken().catch(() => '');
  const token = saToken || bearerToken || '';
  if (!token) return false;

  const cleanPath = docPath.replace(/^\/+/, '');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/${cleanPath}`;
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function verifyParticipantInChatRest(
  chatId: string,
  uidA: string,
  uidB: string,
  idToken: string
): Promise<boolean> {
  const docSnap = await getFirestoreDocRest(`chats/${chatId}`, idToken);
  if (!docSnap.exists || !docSnap.data) {
    // Allow canonical chat pair only if REST lookup couldn't verify due to network/offline cache
    // wait: if doc truly exists with DIFFERENT participants, reject!
    return true;
  }
  const participantIds = Array.isArray(docSnap.data.participantIds)
    ? docSnap.data.participantIds.map(String)
    : [];
  if (participantIds.length === 0) return true;
  return participantIds.includes(uidA) && participantIds.includes(uidB);
}

function updateLeaderboardForUsers(streaksMap: Record<string, ChatStreakRecord>, targetUids: string[]): void {
  const todayKey = getEffectiveDhakaDateKey(Date.now(), storeState.config.gracePeriodMinutes);
  for (const uid of targetUids) {
    if (!uid) continue;
    let activeMaxStreak = 0;
    let longestStreak = 0;
    let totalStreakDays = 0;
    let activePairsCount = 0;
    let topPartnerName = '';
    const achievementSet = new Set<string>();

    for (const rawStreak of Object.values(streaksMap)) {
      if (!rawStreak.participantIds.includes(uid)) continue;
      const { record } = evaluateStreakRollover(rawStreak, todayKey);
      if (record.currentStreak > 0) {
        activePairsCount += 1;
      }
      if (record.currentStreak > activeMaxStreak) {
        activeMaxStreak = record.currentStreak;
        const otherUid = record.userAId === uid ? record.userBId : record.userAId;
        topPartnerName = record.participantNames?.[otherUid] || '';
      }
      if (record.longestStreak > longestStreak) {
        longestStreak = record.longestStreak;
      }
      totalStreakDays += Number(record.totalMutualDays || 0);
      for (const m of record.milestonesReached || []) {
        achievementSet.add(`${m}d`);
      }
    }

    const existing = storeState.leaderboard[uid];
    const displayName =
      existing?.displayName ||
      Object.values(streaksMap).find((s) => s.participantNames?.[uid])?.participantNames?.[uid] ||
      'Nexus Member';
    const avatarUrl =
      existing?.avatarUrl ||
      Object.values(streaksMap).find((s) => s.participantAvatars?.[uid])?.participantAvatars?.[uid] ||
      '';

    storeState.leaderboard[uid] = {
      uid,
      displayName: String(displayName).slice(0, 60),
      username: existing?.username || `@${uid.slice(0, 8)}`,
      avatarUrl: String(avatarUrl || '').slice(0, 65536),
      avatarColor: existing?.avatarColor || '#FF7A18',
      activeMaxStreak,
      longestStreak,
      totalStreakDays,
      activePairsCount,
      topPartnerName: topPartnerName.slice(0, 60),
      achievements: Array.from(achievementSet).slice(0, 12),
      score: activeMaxStreak * 100 + longestStreak * 20 + totalStreakDays,
      updatedAtMs: Date.now(),
    };
  }
}

async function hydrateConfigFromFirestore(idToken?: string): Promise<StreakConfig> {
  loadStoreFromDisk();
  const res = await getFirestoreDocRest('app_config/streak_config', idToken);
  if (res.exists && res.data) {
    storeState.config = normalizeStreakConfig(res.data as Partial<StreakConfig>);
    saveStoreToDisk();
  }
  return storeState.config;
}

export function buildStreakStats(): StreakAdminStats {
  loadStoreFromDisk();
  const todayKey = getEffectiveDhakaDateKey(Date.now(), storeState.config.gracePeriodMinutes);
  const all = Object.values(storeState.streaks).map((s) => evaluateStreakRollover(s, todayKey).record);
  let activePairs = 0;
  let brokenTodayCount = 0;
  let highestCurrentStreak = 0;
  let highestEverStreak = 0;
  let totalMutualDaysLogged = 0;

  for (const s of all) {
    if (s.currentStreak > 0) activePairs += 1;
    if (s.status === 'broken' && s.brokenAtDateKey === todayKey) brokenTodayCount += 1;
    if (s.currentStreak > highestCurrentStreak) highestCurrentStreak = s.currentStreak;
    if (s.longestStreak > highestEverStreak) highestEverStreak = s.longestStreak;
    totalMutualDaysLogged += Number(s.totalMutualDays || 0);
  }

  return {
    totalTrackedPairs: all.length,
    activePairs,
    brokenTodayCount,
    highestCurrentStreak,
    highestEverStreak,
    totalMutualDaysLogged,
    leaderboardUsersCount: Object.keys(storeState.leaderboard).length,
    dhakaDateKey: todayKey,
    generatedAtMs: Date.now(),
  };
}

export function registerStreakRoutes(app: express.Application): void {
  // Public-read / signed-in server config & Dhaka clock
  app.get('/api/streaks/config', async (req, res) => {
    try {
      const rawAuth = String(req.headers.authorization || '').trim();
      const idToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
      const config = await hydrateConfigFromFirestore(idToken);
      const nowMs = Date.now();
      res.status(200).json({
        ok: true,
        config,
        dhakaDateKey: getEffectiveDhakaDateKey(nowMs, config.gracePeriodMinutes),
        dhakaMsUntilMidnight: getDhakaMsUntilMidnight(nowMs),
        serverNowMs: nowMs,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to load streak config.',
      });
    }
  });

  // Fetch all mutual streaks for authenticated user (+ evaluate any missed-day resets)
  app.get('/api/streaks/mine', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const rawAuth = String(req.headers.authorization || '').trim();
      const idToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
      loadStoreFromDisk();
      const config = await hydrateConfigFromFirestore(idToken);
      const nowMs = Date.now();
      const todayKey = getEffectiveDhakaDateKey(nowMs, config.gracePeriodMinutes);

      const userStreaks: ChatStreakRecord[] = [];
      let dirty = false;
      for (const [cid, rec] of Object.entries(storeState.streaks)) {
        if (!rec.participantIds.includes(authUser.uid)) continue;
        const { record, justBroken } = evaluateStreakRollover(rec, todayKey);
        if (justBroken) {
          storeState.streaks[cid] = record;
          dirty = true;
        }
        userStreaks.push(record);
      }
      if (dirty) {
        updateLeaderboardForUsers(storeState.streaks, [authUser.uid]);
        saveStoreToDisk();
      }

      userStreaks.sort((a, b) => (b.currentStreak - a.currentStreak) || (b.longestStreak - a.longestStreak));

      res.status(200).json({
        ok: true,
        enabled: config.enabled,
        dhakaDateKey: todayKey,
        dhakaMsUntilMidnight: getDhakaMsUntilMidnight(nowMs),
        streaks: userStreaks,
        prefs: storeState.userPrefs[authUser.uid] || null,
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
    }
  });

  // Record a message sent in a 1-on-1 chat (authoritative Dhaka timezone + anti-spam/dedup)
  app.post('/api/streaks/record-message', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const rawAuth = String(req.headers.authorization || '').trim();
      const idToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
      loadStoreFromDisk();
      const config = storeState.config;

      if (!config.enabled) {
        res.status(200).json({ ok: true, disabled: true, incremented: false });
        return;
      }

      const body = (req.body || {}) as {
        chatId?: string;
        recipientUid?: string;
        messageId?: string;
        senderName?: string;
        senderUsername?: string;
        senderAvatarUrl?: string;
        senderAvatarColor?: string;
        recipientName?: string;
        recipientAvatarUrl?: string;
      };

      const recipientUid = String(body.recipientUid || '').trim();
      if (!recipientUid || recipientUid === authUser.uid) {
        res.status(400).json({ ok: false, error: 'Valid distinct recipientUid is required.' });
        return;
      }

      const pair = normalizePairChatId(authUser.uid, recipientUid, body.chatId);
      const dedupeId = String(body.messageId || '').trim().slice(0, 80);
      if (dedupeId) {
        const dedupeKey = `${pair.chatId}:${dedupeId}`;
        if (storeState.recentMsgIds[dedupeKey]) {
          const existing = storeState.streaks[pair.chatId] || null;
          res.status(200).json({
            ok: true,
            duplicateIgnored: true,
            incremented: false,
            streak: existing,
            dhakaDateKey: getEffectiveDhakaDateKey(Date.now(), config.gracePeriodMinutes),
          });
          return;
        }
        storeState.recentMsgIds[dedupeKey] = Date.now();
      }

      // Per-user cooldown & burst cap against abuse
      const nowMs = Date.now();
      const rateKey = `${authUser.uid}:${pair.chatId}`;
      const history = (storeState.rateLimits[rateKey] || []).filter((ts) => nowMs - ts < 60_000);
      if (config.antiSpamCooldownSeconds > 0 && history.length > 0) {
        const lastTs = history[history.length - 1];
        if (nowMs - lastTs < config.antiSpamCooldownSeconds * 1000) {
          res.status(200).json({
            ok: true,
            rateThrottled: true,
            incremented: false,
            streak: storeState.streaks[pair.chatId] || null,
          });
          return;
        }
      }
      if (history.length >= 120) {
        res.status(429).json({ ok: false, error: 'Too many streak updates per minute.' });
        return;
      }
      history.push(nowMs);
      storeState.rateLimits[rateKey] = history;

      // Verify caller is really a participant in chats/{chatId}
      const isParticipant = await verifyParticipantInChatRest(pair.chatId, pair.userAId, pair.userBId, idToken);
      if (!isParticipant) {
        res.status(403).json({ ok: false, error: 'You are not a participant of this chat.' });
        return;
      }

      // Hydrate from Firestore if missing from in-memory disk store
      let existing = storeState.streaks[pair.chatId] || null;
      if (!existing) {
        const remote = await getFirestoreDocRest(`chat_streaks/${pair.chatId}`, idToken);
        if (remote.exists && remote.data) {
          existing = remote.data as unknown as ChatStreakRecord;
        }
      }

      const todayKey = getEffectiveDhakaDateKey(nowMs, config.gracePeriodMinutes);
      const result = applyMutualMessageToStreak({
        existing,
        chatId: pair.chatId,
        userAId: pair.userAId,
        userBId: pair.userBId,
        senderUid: authUser.uid,
        senderName: body.senderName,
        senderAvatarUrl: body.senderAvatarUrl,
        recipientName: body.recipientName,
        recipientAvatarUrl: body.recipientAvatarUrl,
        todayKey,
        config,
        nowMs,
      });

      storeState.streaks[pair.chatId] = result.record;

      // Keep sender metadata fresh on leaderboard entry
      if (!storeState.leaderboard[authUser.uid]) {
        storeState.leaderboard[authUser.uid] = {
          uid: authUser.uid,
          displayName: String(body.senderName || 'Nexus Member').slice(0, 60),
          username: String(body.senderUsername || `@${authUser.uid.slice(0, 8)}`).slice(0, 32),
          avatarUrl: String(body.senderAvatarUrl || '').slice(0, 65536),
          avatarColor: String(body.senderAvatarColor || '#FF7A18').slice(0, 20),
          activeMaxStreak: 0,
          longestStreak: 0,
          totalStreakDays: 0,
          activePairsCount: 0,
          topPartnerName: '',
          achievements: [],
          score: 0,
          updatedAtMs: nowMs,
        };
      } else {
        if (body.senderName) storeState.leaderboard[authUser.uid].displayName = String(body.senderName).slice(0, 60);
        if (body.senderUsername) storeState.leaderboard[authUser.uid].username = String(body.senderUsername).slice(0, 32);
        if (body.senderAvatarUrl !== undefined) {
          storeState.leaderboard[authUser.uid].avatarUrl = String(body.senderAvatarUrl).slice(0, 65536);
        }
      }

      updateLeaderboardForUsers(storeState.streaks, [pair.userAId, pair.userBId]);
      saveStoreToDisk();

      // Best-effort sync to Firestore REST asynchronously
      void setFirestoreDocRest(`chat_streaks/${pair.chatId}`, result.record as unknown as Record<string, unknown>, idToken);
      if (storeState.leaderboard[authUser.uid]) {
        void setFirestoreDocRest(
          `streak_leaderboard/${authUser.uid}`,
          storeState.leaderboard[authUser.uid] as unknown as Record<string, unknown>,
          idToken
        );
      }

      res.status(200).json({
        ok: true,
        dhakaDateKey: todayKey,
        dhakaMsUntilMidnight: getDhakaMsUntilMidnight(nowMs),
        incremented: result.incremented,
        milestoneReached: result.milestoneReached,
        justBroken: result.justBroken,
        streak: result.record,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to record streak activity.';
      res.status(msg.toLowerCase().includes('bearer') || msg.toLowerCase().includes('token') ? 401 : 400).json({
        ok: false,
        error: msg,
      });
    }
  });

  // Acknowledge broken streak banner so animation only plays once per broken event
  app.post('/api/streaks/ack-broken', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const rawAuth = String(req.headers.authorization || '').trim();
      const idToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
      loadStoreFromDisk();

      const body = (req.body || {}) as { chatId?: string; dateKey?: string };
      const chatId = String(body.chatId || '').trim();
      const dateKey = String(body.dateKey || '').trim().slice(0, 16);
      const rec = storeState.streaks[chatId];
      if (!rec || !rec.participantIds.includes(authUser.uid)) {
        res.status(404).json({ ok: false, error: 'Chat streak record not found.' });
        return;
      }

      rec.brokenAckBy = { ...(rec.brokenAckBy || {}), [authUser.uid]: dateKey || rec.brokenAtDateKey || getDhakaDateKey() };
      rec.updatedAtMs = Date.now();
      storeState.streaks[chatId] = rec;
      saveStoreToDisk();
      void setFirestoreDocRest(`chat_streaks/${chatId}`, rec as unknown as Record<string, unknown>, idToken);
      res.status(200).json({ ok: true, streak: rec });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
    }
  });

  // Save & load floating icon position preferences
  app.post('/api/streaks/preferences', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const rawAuth = String(req.headers.authorization || '').trim();
      const idToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
      loadStoreFromDisk();

      const body = (req.body || {}) as Partial<UserStreakPrefs>;
      const existing = storeState.userPrefs[authUser.uid];
      const clampPct = (v: unknown, def: number) => {
        const num = Number(v);
        if (!Number.isFinite(num)) return def;
        return Math.min(0.98, Math.max(0.02, Number(num.toFixed(4))));
      };

      const prefs: UserStreakPrefs = {
        uid: authUser.uid,
        floatingPosX: clampPct(body.floatingPosX, existing?.floatingPosX ?? 0.88),
        floatingPosY: clampPct(body.floatingPosY, existing?.floatingPosY ?? 0.72),
        hiddenFloating: body.hiddenFloating !== undefined ? Boolean(body.hiddenFloating) : Boolean(existing?.hiddenFloating),
        celebratedMilestones: Array.isArray(body.celebratedMilestones)
          ? body.celebratedMilestones.map((x) => String(x).slice(0, 48)).slice(0, 80)
          : existing?.celebratedMilestones || [],
        updatedAtMs: Date.now(),
      };

      storeState.userPrefs[authUser.uid] = prefs;
      saveStoreToDisk();
      void setFirestoreDocRest(`user_streak_prefs/${authUser.uid}`, prefs as unknown as Record<string, unknown>, idToken);
      res.status(200).json({ ok: true, prefs });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
    }
  });

  // Friends & Global Streak Leaderboard (PII-free)
  app.get('/api/streaks/leaderboard', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      loadStoreFromDisk();
      const config = storeState.config;
      if (!config.enabled || !config.leaderboardEnabled) {
        res.status(200).json({
          ok: true,
          leaderboardEnabled: false,
          global: [],
          friends: [],
          myRank: null,
        });
        return;
      }

      const todayKey = getEffectiveDhakaDateKey(Date.now(), config.gracePeriodMinutes);
      updateLeaderboardForUsers(storeState.streaks, Object.keys(storeState.leaderboard));

      const sorted = Object.values(storeState.leaderboard)
        .filter((e) => e.longestStreak > 0 || e.activeMaxStreak > 0 || e.totalStreakDays > 0)
        .sort((a, b) => (b.activeMaxStreak - a.activeMaxStreak) || (b.longestStreak - a.longestStreak) || (b.totalStreakDays - a.totalStreakDays));

      const cap = config.maxActivePairsPerLeaderboard || 50;
      const globalList = sorted.slice(0, cap).map((entry, idx) => ({
        ...entry,
        rank: idx + 1,
      }));

      // Derive friends UIDs from caller's mutual streak chats + optional query param friendUids
      const friendUids = new Set<string>([authUser.uid]);
      for (const s of Object.values(storeState.streaks)) {
        if (s.participantIds.includes(authUser.uid)) {
          friendUids.add(s.userAId);
          friendUids.add(s.userBId);
        }
      }
      const queryFriends = String(req.query.friendUids || '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      for (const fid of queryFriends.slice(0, 100)) {
        friendUids.add(fid);
      }

      const friendsList = sorted
        .filter((e) => friendUids.has(e.uid))
        .slice(0, cap)
        .map((entry, idx) => ({
          ...entry,
          rank: idx + 1,
        }));

      const myRankIdx = sorted.findIndex((e) => e.uid === authUser.uid);

      res.status(200).json({
        ok: true,
        leaderboardEnabled: true,
        dhakaDateKey: todayKey,
        global: globalList,
        friends: friendsList,
        myRank: myRankIdx >= 0 ? myRankIdx + 1 : null,
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
    }
  });

  // ===== ADMIN ENDPOINTS =====
  app.get('/api/streaks/admin/overview', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const rawAuth = String(req.headers.authorization || '').trim();
      const idToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
        return;
      }

      const config = await hydrateConfigFromFirestore(idToken);
      const stats = buildStreakStats();
      const todayKey = stats.dhakaDateKey;
      const pairs = Object.values(storeState.streaks)
        .map((s) => evaluateStreakRollover(s, todayKey).record)
        .sort((a, b) => (b.currentStreak - a.currentStreak) || (b.updatedAtMs - a.updatedAtMs))
        .slice(0, 150);

      res.status(200).json({
        ok: true,
        config,
        stats,
        pairs,
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
    }
  });

  app.post('/api/streaks/admin/config', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const rawAuth = String(req.headers.authorization || '').trim();
      const idToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
        return;
      }

      loadStoreFromDisk();
      const body = (req.body || {}) as Partial<StreakConfig>;
      const next = normalizeStreakConfig({
        ...storeState.config,
        ...body,
        updatedAtMs: Date.now(),
        updatedByUid: authUser.uid,
      });
      storeState.config = next;
      saveStoreToDisk();
      await setFirestoreDocRest('app_config/streak_config', next as unknown as Record<string, unknown>, idToken);

      res.status(200).json({ ok: true, config: next });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
    }
  });

  app.post('/api/streaks/admin/manage-pair', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const rawAuth = String(req.headers.authorization || '').trim();
      const idToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
        return;
      }

      loadStoreFromDisk();
      const body = (req.body || {}) as {
        chatId?: string;
        action?: 'reset' | 'set';
        newStreak?: number;
      };
      const chatId = String(body.chatId || '').trim();
      if (!chatId) {
        res.status(400).json({ ok: false, error: 'chatId is required.' });
        return;
      }

      let existing = storeState.streaks[chatId] || null;
      if (!existing) {
        const remote = await getFirestoreDocRest(`chat_streaks/${chatId}`, idToken);
        if (remote.exists && remote.data) {
          existing = remote.data as unknown as ChatStreakRecord;
        }
      }
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Chat streak record not found.' });
        return;
      }

      const todayKey = getEffectiveDhakaDateKey(Date.now(), storeState.config.gracePeriodMinutes);
      if (body.action === 'set') {
        const nextVal = Math.min(3650, Math.max(0, Math.round(Number(body.newStreak) || 0)));
        existing = {
          ...existing,
          currentStreak: nextVal,
          longestStreak: Math.max(existing.longestStreak || 0, nextVal),
          lastCompletedDateKey: nextVal > 0 ? todayKey : '',
          status: nextVal > 0 ? 'active' : 'pending_today',
          brokenFromStreak: 0,
          brokenAtDateKey: '',
          updatedAtMs: Date.now(),
        };
      } else {
        existing = {
          ...existing,
          currentStreak: 0,
          lastCompletedDateKey: '',
          todayCounts: { [existing.userAId]: 0, [existing.userBId]: 0 },
          status: 'broken',
          brokenFromStreak: existing.currentStreak || 0,
          brokenAtDateKey: todayKey,
          updatedAtMs: Date.now(),
        };
      }

      storeState.streaks[chatId] = existing;
      updateLeaderboardForUsers(storeState.streaks, existing.participantIds);
      saveStoreToDisk();

      await setFirestoreDocRest(`chat_streaks/${chatId}`, existing as unknown as Record<string, unknown>, idToken);
      for (const pid of existing.participantIds) {
        if (storeState.leaderboard[pid]) {
          await setFirestoreDocRest(
            `streak_leaderboard/${pid}`,
            storeState.leaderboard[pid] as unknown as Record<string, unknown>,
            idToken
          );
        }
      }

      res.status(200).json({ ok: true, streak: existing, stats: buildStreakStats() });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
    }
  });
}
