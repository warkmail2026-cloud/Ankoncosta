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
import {
  computePetLevelState,
  evaluateChatMessagePetXp,
  evaluatePetXpGain,
  getEffectiveXpConfig,
  getPetDateKey,
  PET_ACHIEVEMENT_DEFS,
} from './src/services/petXpEngine.ts';
import {
  DEFAULT_PET_SYSTEM_CONFIG,
  type PetSystemConfig,
  type PetXpProfileRecord,
  type PetXpTransactionRecord,
  type UserPetOverride,
  type VirtualPetSpecies,
} from './src/types.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const STORE_FILE = getServerDataFilePath('.pet-xp-store.json', __dirname);

interface PetXpStoreState {
  config: PetSystemConfig;
  profiles: Record<string, PetXpProfileRecord>;
  transactions: Record<string, PetXpTransactionRecord>;
  userOverrides: Record<string, UserPetOverride>;
  recentMessageIds: Record<string, { uid: string; xpDelta: number; chatId: string; isGroup: boolean; recipientUid?: string; createdAtMs: number; revoked?: boolean }>;
  lastChatPeerSenders: Record<string, Record<string, number>>; // chatId -> { uid -> lastSentAtMs }
}

const storeState: PetXpStoreState = {
  config: DEFAULT_PET_SYSTEM_CONFIG,
  profiles: {},
  transactions: {},
  userOverrides: {},
  recentMessageIds: {},
  lastChatPeerSenders: {},
};

let storeLoaded = false;

function loadStoreFromDisk(): void {
  if (storeLoaded) return;
  storeLoaded = true;
  try {
    if (!fs.existsSync(STORE_FILE)) return;
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PetXpStoreState>;
    if (parsed.config && typeof parsed.config === 'object') {
      storeState.config = { ...DEFAULT_PET_SYSTEM_CONFIG, ...parsed.config };
    }
    if (parsed.profiles && typeof parsed.profiles === 'object') storeState.profiles = parsed.profiles;
    if (parsed.transactions && typeof parsed.transactions === 'object') storeState.transactions = parsed.transactions;
    if (parsed.userOverrides && typeof parsed.userOverrides === 'object') storeState.userOverrides = parsed.userOverrides;
    if (parsed.recentMessageIds && typeof parsed.recentMessageIds === 'object') storeState.recentMessageIds = parsed.recentMessageIds;
    if (parsed.lastChatPeerSenders && typeof parsed.lastChatPeerSenders === 'object') {
      storeState.lastChatPeerSenders = parsed.lastChatPeerSenders;
    }
  } catch {
    // Fallback cleanly to default empty state
  }
}

function saveStoreToDisk(): void {
  try {
    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
    for (const [k, rec] of Object.entries(storeState.recentMessageIds)) {
      if (!rec || rec.createdAtMs < cutoff) delete storeState.recentMessageIds[k];
    }
    const txEntries = Object.entries(storeState.transactions).sort(
      (a, b) => (b[1]?.createdAtMs || 0) - (a[1]?.createdAtMs || 0)
    );
    if (txEntries.length > 600) {
      storeState.transactions = Object.fromEntries(txEntries.slice(0, 600));
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(storeState, null, 2), { mode: 0o600 });
  } catch {
    // Ignore read-only disk environments
  }
}

// Per-UID async serialization queue preventing concurrent race conditions inside Express
const uidQueues = new Map<string, Promise<unknown>>();
function runSerializedForUid<T>(uid: string, task: () => Promise<T>): Promise<T> {
  const prev = uidQueues.get(uid) || Promise.resolve();
  const next = prev.then(task, task);
  uidQueues.set(
    uid,
    next.catch(() => {})
  );
  return next;
}

function extractBearerToken(header: unknown): string {
  if (typeof header !== 'string') return '';
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  return m?.[1]?.trim() || '';
}

function getFirestoreDocsBaseUrl(): string | null {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId || '(default)')}/documents`;
}

function fromFirestoreValue(val: Record<string, unknown> | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return String(val.stringValue ?? '');
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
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

function toFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, Record<string, unknown>> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function getFirestoreDocRest(
  docPath: string,
  userToken?: string
): Promise<{ exists: boolean; data?: Record<string, unknown> }> {
  const baseUrl = getFirestoreDocsBaseUrl();
  if (!baseUrl) return { exists: false };
  const token = (await getOptionalServiceAccountAccessToken().catch(() => '')) || userToken || '';
  if (!token) return { exists: false };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  try {
    const encodedPath = docPath.split('/').map((seg) => encodeURIComponent(seg)).join('/');
    const res = await fetch(`${baseUrl}/${encodedPath}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: ctrl.signal,
    });
    if (!res.ok) return { exists: false };
    const parsed = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsed.fields || {})) {
      out[k] = fromFirestoreValue(v);
    }
    return { exists: true, data: out };
  } catch {
    return { exists: false };
  } finally {
    clearTimeout(timer);
  }
}

async function patchFirestoreDocRest(
  docPath: string,
  data: Record<string, unknown>,
  tokenOverride?: string
): Promise<boolean> {
  const baseUrl = getFirestoreDocsBaseUrl();
  if (!baseUrl) return false;
  const serviceToken = await getOptionalServiceAccountAccessToken().catch(() => '');
  const token = serviceToken || tokenOverride || '';
  if (!token) return false;

  const fields: Record<string, Record<string, unknown>> = {};
  const fieldPaths: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
      fieldPaths.push(k);
    }
  }
  const updateMask = fieldPaths.map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const encodedPath = docPath.split('/').map((seg) => encodeURIComponent(seg)).join('/');
  const url = `${baseUrl}/${encodedPath}${updateMask ? `?${updateMask}` : ''}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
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

async function hydrateConfigFromFirestore(userToken?: string): Promise<PetSystemConfig> {
  loadStoreFromDisk();
  const snap = await getFirestoreDocRest('app_config/pet_system_config', userToken);
  if (snap.exists && snap.data) {
    storeState.config = { ...DEFAULT_PET_SYSTEM_CONFIG, ...(snap.data as Partial<PetSystemConfig>) };
    saveStoreToDisk();
  }
  return storeState.config;
}

async function syncProfileToFirestoreIfPermitted(
  profile: PetXpProfileRecord,
  txRecord?: PetXpTransactionRecord
): Promise<void> {
  const svcToken = await getOptionalServiceAccountAccessToken().catch(() => '');
  if (!svcToken) return; // Strict Firestore rules block direct client writes; Cloud Functions/Service Account write authoritatively
  await patchFirestoreDocRest(`pet_xp_profiles/${profile.uid}`, profile as unknown as Record<string, unknown>, svcToken);
  if (txRecord) {
    await patchFirestoreDocRest(`pet_xp_transactions/${txRecord.id}`, txRecord as unknown as Record<string, unknown>, svcToken);
  }
}

async function syncChatPetStateToFirestoreIfPermitted(params: {
  chatId: string;
  isGroup: boolean;
  senderUid: string;
  recipientUid?: string;
  xp: number;
  level: number;
  evolutionStage: string;
  note: string;
  nowMs: number;
  todayKey: string;
  dailyXpEarned: number;
}): Promise<void> {
  const svcToken = await getOptionalServiceAccountAccessToken().catch(() => '');
  if (!svcToken) return;
  const candidatePaths: string[] = [];
  if (params.isGroup) {
    candidatePaths.push(`groupChats/${params.chatId}/pet/state`);
  } else {
    if (params.recipientUid && params.recipientUid !== params.senderUid) {
      const pair = [params.senderUid, params.recipientUid].sort().join('_');
      candidatePaths.push(`friendships/${pair}/pet/state`);
    }
    candidatePaths.push(`chats/${params.chatId}/pet/state`);
  }

  for (const petPath of candidatePaths) {
    const existing = await getFirestoreDocRest(petPath, svcToken);
    if (existing.exists && existing.data) {
      await patchFirestoreDocRest(
        petPath,
        {
          xp: params.xp,
          level: params.level,
          evolutionStage: params.evolutionStage,
          totalXpEarned: params.xp,
          dailyXpDate: params.todayKey,
          dailyXpEarned: params.dailyXpEarned,
          lastXpAtMs: params.nowMs,
          lastActionType: 'chat_message',
          lastInteractionBy: params.note.slice(0, 120),
          lastInteractionAtMs: params.nowMs,
          updatedAtMs: params.nowMs,
          xpVersion: 3,
        },
        svcToken
      );
      break;
    }
  }
}

function buildDefaultProfile(uid: string, displayName?: string, email?: string): PetXpProfileRecord {
  const todayKey = getPetDateKey();
  return {
    uid,
    displayName: (displayName || '').slice(0, 80),
    email: (email || '').slice(0, 120),
    petName: 'Mochi',
    species: 'cat',
    totalXp: 0,
    level: 1,
    evolutionStage: 'baby',
    dailyDateKey: todayKey,
    dailyXpEarned: 0,
    dailyTouchCount: 0,
    dailyCareCount: 0,
    dailyPlayCount: 0,
    dailyChatMessagesXp: 0,
    totalChatMessagesXp: 0,
    dailyClaimedRewards: [],
    unlockedAchievementIds: [],
    claimedAchievementIds: [],
    achievementHistory: [],
    lastXpAtMs: 0,
    lastTouchAtMs: 0,
    lastCareAtMs: 0,
    recentMessageTimestamps: [],
    friendBonusPairs: [],
    twoWayChatCooldownMap: {},
    suspiciousCount: 0,
    updatedAtMs: Date.now(),
  };
}

export function registerPetXpRoutes(app: express.Application): void {
  app.get('/api/pet-xp/profile', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const token = extractBearerToken(req.headers.authorization);
      const config = await hydrateConfigFromFirestore(token);
      loadStoreFromDisk();

      const ovSnap = await getFirestoreDocRest(`user_pet_overrides/${authUser.uid}`, token);
      if (ovSnap.exists && ovSnap.data) {
        storeState.userOverrides[authUser.uid] = ovSnap.data as unknown as UserPetOverride;
      }

      // Sync from Firestore pet_xp_profiles if newer (e.g. Cloud Function wrote it)
      const fsProfSnap = await getFirestoreDocRest(`pet_xp_profiles/${authUser.uid}`, token);
      let profile = storeState.profiles[authUser.uid] || null;
      if (fsProfSnap.exists && fsProfSnap.data) {
        const fsProf = fsProfSnap.data as unknown as PetXpProfileRecord;
        if (!profile || Number(fsProf.updatedAtMs || 0) >= Number(profile.updatedAtMs || 0)) {
          profile = fsProf;
          storeState.profiles[authUser.uid] = fsProf;
          saveStoreToDisk();
        }
      }
      if (!profile) {
        profile = buildDefaultProfile(authUser.uid, undefined, authUser.email);
      }

      const levelState = computePetLevelState(profile.totalXp, config);
      const txs = Object.values(storeState.transactions)
        .filter((t) => t.uid === authUser.uid)
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 30);

      res.json({
        ok: true,
        profile,
        levelState,
        xpConfig: getEffectiveXpConfig(config),
        userOverride: storeState.userOverrides[authUser.uid] || null,
        transactions: txs,
      });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/pet-xp/record-message', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const token = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        messageId?: string;
        chatId?: string;
        isGroup?: boolean;
        recipientUid?: string;
        messageType?: string;
        text?: string;
        replyToSenderId?: string;
        senderName?: string;
        petName?: string;
        species?: VirtualPetSpecies;
      };

      const messageId = String(body.messageId || '').trim().slice(0, 128);
      const chatId = String(body.chatId || '').trim().slice(0, 160);
      const isGroup = Boolean(body.isGroup);
      const recipientUid = String(body.recipientUid || '').trim().slice(0, 128);
      const messageType = String(body.messageType || 'text').trim().slice(0, 32);
      const text = String(body.text || '').slice(0, 4000);
      const replyToSenderId = String(body.replyToSenderId || '').trim().slice(0, 128);

      if (!messageId || !chatId) {
        res.status(400).json({ ok: false, error: 'messageId and chatId are required.' });
        return;
      }

      const config = await hydrateConfigFromFirestore(token);
      const ovSnap = await getFirestoreDocRest(`user_pet_overrides/${authUser.uid}`, token);
      if (ovSnap.exists && ovSnap.data) {
        storeState.userOverrides[authUser.uid] = ovSnap.data as unknown as UserPetOverride;
      }

      const outcome = await runSerializedForUid(authUser.uid, async () => {
        loadStoreFromDisk();
        const nowMs = Date.now();
        const todayKey = getPetDateKey(nowMs);
        const txKey = `msg_${messageId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

        const existingMsg = storeState.recentMessageIds[txKey] || storeState.transactions[txKey];
        const existingProfile =
          storeState.profiles[authUser.uid] ||
          buildDefaultProfile(authUser.uid, body.senderName, authUser.email);

        // Verify peer participation & whether peer spoke recently in this chat
        const chatPeerMap = storeState.lastChatPeerSenders[chatId] || {};
        if (!isGroup && recipientUid && recipientUid !== authUser.uid) {
          // Track reciprocal speaking window (e.g. peer spoke within last 12 hours)
          // Note: client also sees this in chat doc; server checks local/REST state
        }
        const recentPeerTime = Object.entries(chatPeerMap).find(
          ([uid, ts]) => uid !== authUser.uid && nowMs - ts < 12 * 60 * 60 * 1000
        );
        const twoWayCooldownLast =
          existingProfile.twoWayChatCooldownMap?.[chatId] || 0;
        const peerRecentlySpokeInChat = Boolean(recentPeerTime) && nowMs - twoWayCooldownLast > 5 * 60 * 1000;

        // Check chat doc via REST as fallback for two-way peer activity
        let restPeerSpoke = false;
        if (!peerRecentlySpokeInChat && nowMs - twoWayCooldownLast > 5 * 60 * 1000) {
          const chatPath = isGroup ? `groupChats/${chatId}` : `chats/${chatId}`;
          const chatSnap = await getFirestoreDocRest(chatPath, token);
          if (chatSnap.exists && chatSnap.data) {
            const lastSender = String(chatSnap.data.lastMessageSenderId || chatSnap.data.senderId || '');
            if (lastSender && lastSender !== authUser.uid) {
              restPeerSpoke = true;
            }
          }
        }

        // Record current sender timestamp for partner's two-way detection
        if (!storeState.lastChatPeerSenders[chatId]) storeState.lastChatPeerSenders[chatId] = {};
        storeState.lastChatPeerSenders[chatId][authUser.uid] = nowMs;

        const pairKey = !isGroup && recipientUid ? [authUser.uid, recipientUid].sort().join('_') : '';
        const isFirstConversationWithFriend = Boolean(
          pairKey && !(existingProfile.friendBonusPairs || []).includes(pairKey)
        );
        const sameDay = existingProfile.dailyDateKey === todayKey;
        const prevClaimed = sameDay ? [...(existingProfile.dailyClaimedRewards || [])] : [];
        const isFirstDailyChat = !prevClaimed.includes('daily_chat_bonus');
        const userOv = storeState.userOverrides[authUser.uid];

        const evalRes = evaluateChatMessagePetXp({
          messageId,
          chatId,
          senderUid: authUser.uid,
          recipientUid: isGroup ? 'group' : recipientUid,
          isGroup,
          messageType,
          text,
          isDeleted: false,
          isAutomated: messageId.startsWith('sched_'),
          isDuplicateMessageId: Boolean(existingMsg),
          hasReplyToOtherSender: Boolean(replyToSenderId && replyToSenderId !== authUser.uid),
          peerRecentlySpokeInChat: peerRecentlySpokeInChat || restPeerSpoke,
          isFirstConversationWithFriend,
          isFirstDailyChat,
          userXpDisabled: Boolean(userOv?.xpDisabled),
          previousXp: existingProfile.totalXp,
          previousLevel: existingProfile.level,
          dailyXpDate: existingProfile.dailyDateKey,
          dailyXpEarned: existingProfile.dailyXpEarned,
          lastXpAtMs: existingProfile.lastXpAtMs,
          lastMessageHash: existingProfile.lastMessageHash,
          lastMessageHashAtMs: existingProfile.lastMessageHashAtMs,
          recentMessageTimestamps: existingProfile.recentMessageTimestamps,
          nowMs,
          todayKey,
          config,
        });

        const nextProfile: PetXpProfileRecord = {
          ...existingProfile,
          displayName: (body.senderName || existingProfile.displayName || '').slice(0, 80),
          email: (authUser.email || existingProfile.email || '').slice(0, 120),
          petName: (body.petName || existingProfile.petName || 'Mochi').slice(0, 32),
          species: body.species || existingProfile.species || 'cat',
          totalXp: evalRes.allowed ? evalRes.newXp : existingProfile.totalXp,
          level: evalRes.allowed ? evalRes.newLevel : existingProfile.level,
          evolutionStage: evalRes.allowed ? evalRes.newStage : existingProfile.evolutionStage,
          dailyDateKey: todayKey,
          dailyXpEarned: evalRes.allowed
            ? evalRes.dailyXpEarned
            : sameDay
              ? existingProfile.dailyXpEarned
              : 0,
          dailyChatMessagesXp:
            (sameDay ? existingProfile.dailyChatMessagesXp || 0 : 0) +
            (evalRes.allowed ? evalRes.xpAwarded : 0),
          totalChatMessagesXp:
            (existingProfile.totalChatMessagesXp || 0) + (evalRes.allowed ? evalRes.xpAwarded : 0),
          dailyClaimedRewards:
            evalRes.allowed && isFirstDailyChat
              ? Array.from(new Set([...prevClaimed, 'daily_chat_bonus'])).slice(0, 32)
              : prevClaimed,
          lastXpAtMs: evalRes.allowed ? nowMs : existingProfile.lastXpAtMs,
          lastMessageHash: evalRes.messageHash,
          lastMessageHashAtMs: nowMs,
          recentMessageTimestamps: evalRes.recentTimestamps,
          friendBonusPairs:
            evalRes.allowed && isFirstConversationWithFriend && pairKey
              ? Array.from(new Set([...(existingProfile.friendBonusPairs || []), pairKey])).slice(-200)
              : existingProfile.friendBonusPairs || [],
          twoWayChatCooldownMap:
            evalRes.allowed && (peerRecentlySpokeInChat || restPeerSpoke)
              ? { ...(existingProfile.twoWayChatCooldownMap || {}), [chatId]: nowMs }
              : existingProfile.twoWayChatCooldownMap || {},
          suspiciousCount:
            (existingProfile.suspiciousCount || 0) + (evalRes.isSuspicious ? 1 : 0),
          lastSuspiciousAtMs: evalRes.isSuspicious ? nowMs : existingProfile.lastSuspiciousAtMs,
          updatedAtMs: nowMs,
        };

        let txRecord: PetXpTransactionRecord | undefined;
        if (evalRes.allowed || evalRes.isSuspicious) {
          txRecord = {
            id: txKey,
            uid: authUser.uid,
            userEmail: (authUser.email || '').slice(0, 120),
            displayName: nextProfile.displayName,
            chatId,
            messageId,
            petName: nextProfile.petName,
            source:
              evalRes.components[0]?.source || 'chat_message',
            components: evalRes.components.map((c) => `${c.source}:${c.xp}`),
            xpDelta: evalRes.xpAwarded,
            previousXp: existingProfile.totalXp,
            newXp: nextProfile.totalXp,
            previousLevel: evalRes.previousLevel,
            newLevel: nextProfile.level,
            dateKey: todayKey,
            status: evalRes.status,
            reason: evalRes.reason.slice(0, 160),
            actorUid: authUser.uid,
            createdAtMs: nowMs,
          };
          storeState.transactions[txKey] = txRecord;
        }

        if (evalRes.allowed) {
          storeState.recentMessageIds[txKey] = {
            uid: authUser.uid,
            xpDelta: evalRes.xpAwarded,
            chatId,
            isGroup,
            recipientUid,
            createdAtMs: nowMs,
          };
        }
        storeState.profiles[authUser.uid] = nextProfile;
        saveStoreToDisk();

        if (evalRes.allowed || evalRes.isSuspicious) {
          void syncProfileToFirestoreIfPermitted(nextProfile, txRecord);
        }
        if (evalRes.allowed) {
          void syncChatPetStateToFirestoreIfPermitted({
            chatId,
            isGroup,
            senderUid: authUser.uid,
            recipientUid,
            xp: nextProfile.totalXp,
            level: nextProfile.level,
            evolutionStage: nextProfile.evolutionStage,
            note: `${nextProfile.displayName || 'User'} chatted (+${evalRes.xpAwarded} XP)`,
            nowMs,
            todayKey,
            dailyXpEarned: nextProfile.dailyXpEarned,
          });
        }

        const levelState = computePetLevelState(nextProfile.totalXp, config);
        return {
          evaluated: evalRes,
          profile: nextProfile,
          levelState,
          transaction: txRecord || null,
        };
      });

      res.json({ ok: true, ...outcome });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/pet-xp/revoke-message', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const token = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as { messageId?: string; chatId?: string };
      const messageId = String(body.messageId || '').trim().slice(0, 128);
      if (!messageId) {
        res.status(400).json({ ok: false, error: 'messageId is required.' });
        return;
      }

      const config = await hydrateConfigFromFirestore(token);
      const out = await runSerializedForUid(authUser.uid, async () => {
        loadStoreFromDisk();
        const txKey = `msg_${messageId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        const msgEntry = storeState.recentMessageIds[txKey];
        if (!msgEntry || msgEntry.uid !== authUser.uid || msgEntry.revoked || msgEntry.xpDelta <= 0) {
          return { revoked: false, xpDeducted: 0, profile: storeState.profiles[authUser.uid] || null };
        }
        const nowMs = Date.now();
        // Revoke XP earned if message is deleted
        const existingProfile = storeState.profiles[authUser.uid];
        if (!existingProfile) {
          return { revoked: false, xpDeducted: 0, profile: null };
        }
        const prevXp = Math.max(0, existingProfile.totalXp);
        const deduct = Math.min(prevXp, msgEntry.xpDelta);
        const nextXp = Math.max(0, prevXp - deduct);
        const lvState = computePetLevelState(nextXp, config);
        const todayKey = getPetDateKey(nowMs);
        const nextProfile: PetXpProfileRecord = {
          ...existingProfile,
          totalXp: nextXp,
          level: lvState.level,
          evolutionStage: lvState.evolutionStage.id,
          dailyXpEarned:
            existingProfile.dailyDateKey === todayKey
              ? Math.max(0, (existingProfile.dailyXpEarned || 0) - deduct)
              : existingProfile.dailyXpEarned,
          updatedAtMs: nowMs,
        };
        msgEntry.revoked = true;
        const revokeTxId = `rev_${messageId.replace(/[^a-zA-Z0-9_-]/g, '_')}_${nowMs}`;
        const txRecord: PetXpTransactionRecord = {
          id: revokeTxId,
          uid: authUser.uid,
          userEmail: existingProfile.email,
          displayName: existingProfile.displayName,
          chatId: msgEntry.chatId,
          messageId,
          petName: existingProfile.petName,
          source: 'chat_revoke',
          xpDelta: -deduct,
          previousXp: prevXp,
          newXp: nextXp,
          previousLevel: existingProfile.level,
          newLevel: lvState.level,
          dateKey: todayKey,
          status: 'revoked',
          reason: 'Message deleted for everyone — Pet XP revoked',
          actorUid: authUser.uid,
          createdAtMs: nowMs,
        };
        storeState.profiles[authUser.uid] = nextProfile;
        storeState.transactions[revokeTxId] = txRecord;
        saveStoreToDisk();
        void syncProfileToFirestoreIfPermitted(nextProfile, txRecord);
        void syncChatPetStateToFirestoreIfPermitted({
          chatId: msgEntry.chatId,
          isGroup: msgEntry.isGroup,
          senderUid: authUser.uid,
          recipientUid: msgEntry.recipientUid,
          xp: nextProfile.totalXp,
          level: nextProfile.level,
          evolutionStage: nextProfile.evolutionStage,
          note: 'Deleted message XP revoked',
          nowMs,
          todayKey,
          dailyXpEarned: nextProfile.dailyXpEarned,
        });
        return { revoked: true, xpDeducted: deduct, profile: nextProfile, levelState: lvState };
      });
      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/pet-xp/claim-bonus', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const token = extractBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        source?: PetXpTransactionRecord['source'];
        chatId?: string;
        petName?: string;
        species?: VirtualPetSpecies;
        displayName?: string;
        deterministicTxId?: string;
        rewardKeyForDay?: string;
        achievementMeta?: { id: string; title: string; emoji: string; rewardXp?: number };
      };
      const source = body.source || 'daily_mission';
      if (
        source !== 'daily_mission' &&
        source !== 'daily_login' &&
        source !== 'daily_care' &&
        source !== 'achievement' &&
        source !== 'streak_bonus' &&
        source !== 'special_event'
      ) {
        res.status(400).json({ ok: false, error: 'Unsupported bonus source.' });
        return;
      }

      const config = await hydrateConfigFromFirestore(token);
      const outcome = await runSerializedForUid(authUser.uid, async () => {
        loadStoreFromDisk();
        const nowMs = Date.now();
        const todayKey = getPetDateKey(nowMs);
        const rawTxId =
          body.deterministicTxId ||
          `bonus_${authUser.uid}_${source}_${body.rewardKeyForDay || todayKey}`;
        const txId = rawTxId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);

        const existingProfile =
          storeState.profiles[authUser.uid] ||
          buildDefaultProfile(authUser.uid, body.displayName, authUser.email);

        if (storeState.transactions[txId]) {
          const xpCfg = getEffectiveXpConfig(config);
          const sameDay = existingProfile.dailyDateKey === todayKey;
          const st = computePetLevelState(existingProfile.totalXp, config);
          return {
            allowed: false,
            status: 'rejected_disabled' as const,
            xpAwarded: 0,
            newXp: existingProfile.totalXp,
            newLevel: st.level,
            previousLevel: st.level,
            leveledUp: false,
            evolved: false,
            previousStage: st.evolutionStage.id,
            newStage: st.evolutionStage.id,
            dailyXpEarned: sameDay ? existingProfile.dailyXpEarned : 0,
            dailyXpRemaining: Math.max(
              0,
              xpCfg.dailyXpLimit - (sameDay ? existingProfile.dailyXpEarned : 0)
            ),
            cooldownRemainingSec: 0,
            message: 'Reward already claimed!',
            profile: existingProfile,
          };
        }

        // Verify server-side eligibility for milestones / chat missions
        const sameDay = existingProfile.dailyDateKey === todayKey;
        if (source === 'achievement' && body.achievementMeta?.id) {
          const achDef = PET_ACHIEVEMENT_DEFS.find((a) => a.id === body.achievementMeta!.id);
          if (achDef?.minLevel && existingProfile.level < achDef.minLevel) {
            const st = computePetLevelState(existingProfile.totalXp, config);
            return {
              allowed: false,
              status: 'rejected_disabled' as const,
              xpAwarded: 0,
              newXp: existingProfile.totalXp,
              newLevel: st.level,
              previousLevel: st.level,
              leveledUp: false,
              evolved: false,
              previousStage: st.evolutionStage.id,
              newStage: st.evolutionStage.id,
              dailyXpEarned: sameDay ? existingProfile.dailyXpEarned : 0,
              dailyXpRemaining: Math.max(0, getEffectiveXpConfig(config).dailyXpLimit),
              cooldownRemainingSec: 0,
              message: `Reach Level ${achDef.minLevel} via genuine chats first.`,
              profile: existingProfile,
            };
          }
        }
        if (body.rewardKeyForDay === 'touch_5' && (sameDay ? existingProfile.dailyChatMessagesXp || 0 : 0) < 20) {
          const st = computePetLevelState(existingProfile.totalXp, config);
          return {
            allowed: false,
            status: 'rejected_disabled' as const,
            xpAwarded: 0,
            newXp: existingProfile.totalXp,
            newLevel: st.level,
            previousLevel: st.level,
            leveledUp: false,
            evolved: false,
            previousStage: st.evolutionStage.id,
            newStage: st.evolutionStage.id,
            dailyXpEarned: sameDay ? existingProfile.dailyXpEarned : 0,
            dailyXpRemaining: Math.max(0, getEffectiveXpConfig(config).dailyXpLimit),
            cooldownRemainingSec: 0,
            message: 'Earn 20 Chat XP from genuine messages today first.',
            profile: existingProfile,
          };
        }

        const ov = storeState.userOverrides[authUser.uid];
        const evalRes = evaluatePetXpGain({
          previousXp: existingProfile.totalXp,
          previousLevel: existingProfile.level,
          dailyXpDate: existingProfile.dailyDateKey,
          dailyXpEarned: existingProfile.dailyXpEarned,
          lastXpAtMs: existingProfile.lastXpAtMs,
          nowMs,
          todayKey,
          source,
          config,
          userXpDisabled: Boolean(ov?.xpDisabled),
          bypassCooldown: true,
        });

        const prevClaimed = sameDay ? [...(existingProfile.dailyClaimedRewards || [])] : [];
        if (evalRes.allowed && body.rewardKeyForDay && !prevClaimed.includes(body.rewardKeyForDay)) {
          prevClaimed.push(body.rewardKeyForDay);
        }
        const prevAchIds = [...(existingProfile.unlockedAchievementIds || [])];
        const prevClaimedAch = [...(existingProfile.claimedAchievementIds || [])];
        const prevAchHist = [...(existingProfile.achievementHistory || [])];
        if (evalRes.allowed && body.achievementMeta?.id) {
          if (!prevAchIds.includes(body.achievementMeta.id)) prevAchIds.push(body.achievementMeta.id);
          if (!prevClaimedAch.includes(body.achievementMeta.id)) prevClaimedAch.push(body.achievementMeta.id);
          prevAchHist.unshift({
            id: body.achievementMeta.id,
            title: body.achievementMeta.title,
            emoji: body.achievementMeta.emoji,
            rewardXp: evalRes.xpAwarded,
            unlockedAtMs: nowMs,
          });
        }

        const nextProfile: PetXpProfileRecord = {
          ...existingProfile,
          displayName: (body.displayName || existingProfile.displayName || '').slice(0, 80),
          petName: (body.petName || existingProfile.petName || 'Mochi').slice(0, 32),
          species: body.species || existingProfile.species || 'cat',
          totalXp: evalRes.allowed ? evalRes.newXp : existingProfile.totalXp,
          level: evalRes.allowed ? evalRes.newLevel : existingProfile.level,
          evolutionStage: evalRes.allowed ? evalRes.newStage : evalRes.previousStage,
          dailyDateKey: todayKey,
          dailyXpEarned: evalRes.allowed
            ? evalRes.dailyXpEarned
            : sameDay
              ? existingProfile.dailyXpEarned
              : 0,
          dailyClaimedRewards: prevClaimed.slice(0, 32),
          unlockedAchievementIds: prevAchIds.slice(0, 64),
          claimedAchievementIds: prevClaimedAch.slice(0, 64),
          achievementHistory: prevAchHist.slice(0, 40),
          updatedAtMs: nowMs,
        };

        let txRecord: PetXpTransactionRecord | undefined;
        if (evalRes.allowed) {
          txRecord = {
            id: txId,
            uid: authUser.uid,
            userEmail: existingProfile.email,
            displayName: nextProfile.displayName,
            chatId: (body.chatId || '').slice(0, 128),
            petName: nextProfile.petName,
            source,
            xpDelta: evalRes.xpAwarded,
            previousXp: existingProfile.totalXp,
            newXp: evalRes.newXp,
            previousLevel: existingProfile.level,
            newLevel: evalRes.newLevel,
            dateKey: todayKey,
            status: 'approved',
            reason: evalRes.message.slice(0, 120),
            actorUid: authUser.uid,
            createdAtMs: nowMs,
          };
          storeState.profiles[authUser.uid] = nextProfile;
          storeState.transactions[txId] = txRecord;
          saveStoreToDisk();
          void syncProfileToFirestoreIfPermitted(nextProfile, txRecord);
        }

        return {
          ...evalRes,
          profile: nextProfile,
          transactionId: evalRes.allowed ? txId : undefined,
        };
      });

      res.json({ ok: true, ...outcome });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.get('/api/pet-xp/admin/overview', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const token = extractBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, token))) {
        res.status(403).json({ ok: false, error: 'Admin permission required.' });
        return;
      }
      loadStoreFromDisk();
      const profiles = Object.values(storeState.profiles).sort((a, b) => b.totalXp - a.totalXp);
      const transactions = Object.values(storeState.transactions)
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 200);
      res.json({
        ok: true,
        profiles,
        transactions,
        userOverrides: Object.values(storeState.userOverrides),
      });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/pet-xp/admin/adjust', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const token = extractBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, token))) {
        res.status(403).json({ ok: false, error: 'Admin permission required.' });
        return;
      }
      const body = (req.body || {}) as {
        targetUid?: string;
        targetDisplayName?: string;
        targetEmail?: string;
        deltaXp?: number;
        resetAll?: boolean;
        reason?: string;
        syncExactTotalXp?: number;
        xpDisabled?: boolean;
      };
      const targetUid = String(body.targetUid || '').trim();
      if (!targetUid) {
        res.status(400).json({ ok: false, error: 'targetUid is required.' });
        return;
      }
      const config = await hydrateConfigFromFirestore(token);

      const profile = await runSerializedForUid(targetUid, async () => {
        loadStoreFromDisk();
        const nowMs = Date.now();
        const todayKey = getPetDateKey(nowMs);
        const prev =
          storeState.profiles[targetUid] ||
          buildDefaultProfile(targetUid, body.targetDisplayName, body.targetEmail);

        const prevXp = Math.max(0, prev.totalXp);
        const newXp =
          typeof body.syncExactTotalXp === 'number'
            ? Math.max(0, Math.round(body.syncExactTotalXp))
            : body.resetAll
              ? 0
              : Math.max(0, Math.min(10000000, prevXp + Math.round(Number(body.deltaXp || 0))));

        const lvState = computePetLevelState(newXp, config);
        const nextProfile: PetXpProfileRecord = {
          ...prev,
          displayName: (body.targetDisplayName || prev.displayName || '').slice(0, 80),
          email: (body.targetEmail || prev.email || '').slice(0, 120),
          totalXp: newXp,
          level: body.resetAll ? 1 : lvState.level,
          evolutionStage: body.resetAll ? 'baby' : lvState.evolutionStage.id,
          dailyDateKey: body.resetAll ? todayKey : prev.dailyDateKey,
          dailyXpEarned: body.resetAll ? 0 : prev.dailyXpEarned,
          dailyChatMessagesXp: body.resetAll ? 0 : prev.dailyChatMessagesXp || 0,
          totalChatMessagesXp: body.resetAll ? 0 : prev.totalChatMessagesXp || 0,
          friendBonusPairs: body.resetAll ? [] : prev.friendBonusPairs || [],
          suspiciousCount: body.resetAll ? 0 : prev.suspiciousCount,
          updatedAtMs: nowMs,
        };

        if (typeof body.xpDisabled === 'boolean') {
          const curOv = storeState.userOverrides[targetUid] || {
            uid: targetUid,
            enabled: true,
            updatedAtMs: nowMs,
          };
          storeState.userOverrides[targetUid] = {
            ...curOv,
            xpDisabled: body.xpDisabled,
            updatedAtMs: nowMs,
            updatedByUid: authUser.uid,
          };
        }

        const txId = `adm_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
        const txRecord: PetXpTransactionRecord = {
          id: txId,
          uid: targetUid,
          userEmail: nextProfile.email,
          displayName: nextProfile.displayName,
          petName: nextProfile.petName,
          source: body.resetAll ? 'admin_reset' : (body.deltaXp || 0) >= 0 ? 'admin_add' : 'admin_deduct',
          xpDelta: newXp - prevXp,
          previousXp: prevXp,
          newXp,
          previousLevel: prev.level,
          newLevel: nextProfile.level,
          dateKey: todayKey,
          status: 'approved',
          reason: String(body.reason || 'Admin XP adjustment').slice(0, 160),
          actorUid: authUser.uid,
          createdAtMs: nowMs,
        };

        storeState.profiles[targetUid] = nextProfile;
        storeState.transactions[txId] = txRecord;
        saveStoreToDisk();

        // Sync Firestore with admin token or service token
        await patchFirestoreDocRest(`pet_xp_profiles/${targetUid}`, nextProfile as unknown as Record<string, unknown>, token);
        await patchFirestoreDocRest(`pet_xp_transactions/${txId}`, txRecord as unknown as Record<string, unknown>, token);

        return nextProfile;
      });

      res.json({ ok: true, profile });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });
}

export async function getServerPetSystemConfig(userToken?: string): Promise<PetSystemConfig> {
  return hydrateConfigFromFirestore(userToken);
}

export async function saveServerPetSystemConfig(
  nextConfig: PetSystemConfig,
  userToken?: string
): Promise<PetSystemConfig> {
  loadStoreFromDisk();
  storeState.config = { ...DEFAULT_PET_SYSTEM_CONFIG, ...nextConfig };
  saveStoreToDisk();
  await patchFirestoreDocRest(
    'app_config/pet_system_config',
    storeState.config as unknown as Record<string, unknown>,
    userToken
  ).catch(() => false);
  return storeState.config;
}

export function getUserPetXpProfileServer(uid: string): {
  profile: PetXpProfileRecord;
  override: UserPetOverride | null;
} {
  loadStoreFromDisk();
  const profile = storeState.profiles[uid] || buildDefaultProfile(uid);
  const override = storeState.userOverrides[uid] || null;
  return { profile, override };
}

export async function awardBonusPetXpServer(params: {
  uid: string;
  displayName?: string;
  email?: string;
  petName?: string;
  species?: VirtualPetSpecies;
  deltaXp: number;
  source: PetXpTransactionRecord['source'];
  reason: string;
  userToken?: string;
  respectDailyLimit?: boolean;
}): Promise<{
  profile: PetXpProfileRecord;
  xpAwarded: number;
  leveledUp: boolean;
  evolved: boolean;
}> {
  const cleanUid = String(params.uid || '').trim();
  const rawDelta = Math.max(0, Math.round(Number(params.deltaXp) || 0));
  const config = await hydrateConfigFromFirestore(params.userToken);

  return runSerializedForUid(cleanUid, async () => {
    loadStoreFromDisk();
    const nowMs = Date.now();
    const todayKey = getPetDateKey(nowMs);
    const prev = storeState.profiles[cleanUid] || buildDefaultProfile(cleanUid, params.displayName, params.email);
    const sameDay = prev.dailyDateKey === todayKey;
    const earnedToday = sameDay ? prev.dailyXpEarned : 0;
    const xpCfg = getEffectiveXpConfig(config);
    const ov = storeState.userOverrides[cleanUid];

    if (ov?.xpDisabled || !xpCfg.xpEnabled) {
      return { profile: prev, xpAwarded: 0, leveledUp: false, evolved: false };
    }

    const remainingDaily = Math.max(0, xpCfg.dailyXpLimit - earnedToday);
    const awarded =
      params.respectDailyLimit === false
        ? rawDelta
        : Math.min(rawDelta, Math.max(0, remainingDaily));
    if (awarded <= 0) {
      return { profile: prev, xpAwarded: 0, leveledUp: false, evolved: false };
    }

    const prevState = computePetLevelState(prev.totalXp, config);
    const nextTotalXp = prev.totalXp + awarded;
    const nextState = computePetLevelState(nextTotalXp, config);
    const nextProfile: PetXpProfileRecord = {
      ...prev,
      displayName: (params.displayName || prev.displayName || '').slice(0, 80),
      email: (params.email || prev.email || '').slice(0, 120),
      petName: (params.petName || prev.petName || 'Mochi').slice(0, 32),
      species: params.species || prev.species || 'cat',
      totalXp: nextTotalXp,
      level: nextState.level,
      evolutionStage: nextState.evolutionStage.id,
      dailyDateKey: todayKey,
      dailyXpEarned: earnedToday + awarded,
      lastXpAtMs: nowMs,
      updatedAtMs: nowMs,
    };

    const txId = `pet_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
    const txRecord: PetXpTransactionRecord = {
      id: txId,
      uid: cleanUid,
      userEmail: nextProfile.email,
      displayName: nextProfile.displayName,
      petName: nextProfile.petName,
      source: params.source,
      xpDelta: awarded,
      previousXp: prev.totalXp,
      newXp: nextTotalXp,
      previousLevel: prevState.level,
      newLevel: nextState.level,
      dateKey: todayKey,
      status: 'approved',
      reason: String(params.reason || 'Pet Universe activity').slice(0, 140),
      actorUid: cleanUid,
      createdAtMs: nowMs,
    };

    storeState.profiles[cleanUid] = nextProfile;
    storeState.transactions[txId] = txRecord;
    saveStoreToDisk();
    void syncProfileToFirestoreIfPermitted(nextProfile, txRecord);

    return {
      profile: nextProfile,
      xpAwarded: awarded,
      leveledUp: nextState.level > prevState.level,
      evolved: nextState.evolutionStage.id !== prevState.evolutionStage.id,
    };
  });
}

export async function setExactUserPetXpServer(params: {
  targetUid: string;
  actorUid: string;
  exactXp?: number;
  resetAll?: boolean;
  reason?: string;
  adminToken?: string;
}): Promise<PetXpProfileRecord> {
  const config = await hydrateConfigFromFirestore(params.adminToken);
  return runSerializedForUid(params.targetUid, async () => {
    loadStoreFromDisk();
    const nowMs = Date.now();
    const todayKey = getPetDateKey(nowMs);
    const prev = storeState.profiles[params.targetUid] || buildDefaultProfile(params.targetUid);
    const newXp = params.resetAll ? 0 : Math.max(0, Math.round(Number(params.exactXp ?? prev.totalXp)));
    const st = computePetLevelState(newXp, config);
    const nextProfile: PetXpProfileRecord = {
      ...prev,
      totalXp: newXp,
      level: params.resetAll ? 1 : st.level,
      evolutionStage: params.resetAll ? 'baby' : st.evolutionStage.id,
      dailyDateKey: params.resetAll ? todayKey : prev.dailyDateKey,
      dailyXpEarned: params.resetAll ? 0 : prev.dailyXpEarned,
      suspiciousCount: params.resetAll ? 0 : prev.suspiciousCount,
      updatedAtMs: nowMs,
    };
    const txId = `adm_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
    const txRecord: PetXpTransactionRecord = {
      id: txId,
      uid: params.targetUid,
      displayName: nextProfile.displayName,
      petName: nextProfile.petName,
      source: params.resetAll ? 'admin_reset' : newXp >= prev.totalXp ? 'admin_add' : 'admin_deduct',
      xpDelta: newXp - prev.totalXp,
      previousXp: prev.totalXp,
      newXp,
      previousLevel: prev.level,
      newLevel: nextProfile.level,
      dateKey: todayKey,
      status: 'approved',
      reason: String(params.reason || 'Admin Control Center update').slice(0, 140),
      actorUid: params.actorUid,
      createdAtMs: nowMs,
    };
    storeState.profiles[params.targetUid] = nextProfile;
    storeState.transactions[txId] = txRecord;
    saveStoreToDisk();
    await patchFirestoreDocRest(`pet_xp_profiles/${params.targetUid}`, nextProfile as unknown as Record<string, unknown>, params.adminToken).catch(() => false);
    await patchFirestoreDocRest(`pet_xp_transactions/${txId}`, txRecord as unknown as Record<string, unknown>, params.adminToken).catch(() => false);
    return nextProfile;
  });
}

export function listAllPetXpAdminSnapshot(): {
  profiles: PetXpProfileRecord[];
  transactions: PetXpTransactionRecord[];
  userOverrides: UserPetOverride[];
} {
  loadStoreFromDisk();
  return {
    profiles: Object.values(storeState.profiles),
    transactions: Object.values(storeState.transactions).sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 300),
    userOverrides: Object.values(storeState.userOverrides),
  };
}

