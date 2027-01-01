import {
  DEFAULT_PET_SYSTEM_CONFIG,
  type PetAccessoryCatalogItem,
  type PetDailyMissionItem,
  type PetEvolutionStageConfig,
  type PetEvolutionStageId,
  type PetSystemConfig,
  type PetXpConfig,
  type PetXpProfileRecord,
  type PetXpTransactionRecord,
  type PetXpTxSource,
} from '../types.ts';

export const DEFAULT_PET_XP_CONFIG: PetXpConfig = DEFAULT_PET_SYSTEM_CONFIG.xpConfig!;
export const DEFAULT_PET_EVOLUTION_STAGES: PetEvolutionStageConfig[] =
  DEFAULT_PET_SYSTEM_CONFIG.evolutionStages!;
export const DEFAULT_PET_ACCESSORIES_CATALOG: PetAccessoryCatalogItem[] =
  DEFAULT_PET_SYSTEM_CONFIG.evolutionAccessories!;

export function getPetDateKey(nowMs: number = Date.now()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(nowMs));
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    return new Date(nowMs).toISOString().slice(0, 10);
  }
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

export function getEffectiveXpConfig(config?: Partial<PetSystemConfig> | null): PetXpConfig {
  const raw: Partial<PetXpConfig> = config?.xpConfig || {};
  const def = DEFAULT_PET_XP_CONFIG;
  return {
    xpEnabled: raw.xpEnabled !== undefined ? Boolean(raw.xpEnabled) : def.xpEnabled,
    levelProgressionEnabled:
      raw.levelProgressionEnabled !== undefined
        ? Boolean(raw.levelProgressionEnabled)
        : def.levelProgressionEnabled,
    levelRewardsEnabled:
      raw.levelRewardsEnabled !== undefined
        ? Boolean(raw.levelRewardsEnabled)
        : Boolean(def.levelRewardsEnabled ?? true),
    maxLevel: Math.round(clamp(Number(raw.maxLevel ?? def.maxLevel), 10, 100)),
    progressionSpeedMultiplier: clamp(
      Number(raw.progressionSpeedMultiplier ?? def.progressionSpeedMultiplier),
      0.5,
      2.5
    ),
    chatXpEnabled:
      raw.chatXpEnabled !== undefined ? Boolean(raw.chatXpEnabled) : def.chatXpEnabled,
    messageXp: Math.round(clamp(Number(raw.messageXp ?? def.messageXp), 0, 20)),
    replyBonusXp: Math.round(clamp(Number(raw.replyBonusXp ?? def.replyBonusXp), 0, 20)),
    twoWayBonusXp: Math.round(clamp(Number(raw.twoWayBonusXp ?? def.twoWayBonusXp), 0, 25)),
    firstFriendBonusXp: Math.round(
      clamp(Number(raw.firstFriendBonusXp ?? def.firstFriendBonusXp), 0, 30)
    ),
    dailyChatBonusXp: Math.round(
      clamp(Number(raw.dailyChatBonusXp ?? def.dailyChatBonusXp), 0, 30)
    ),
    minMessageLength: Math.round(
      clamp(Number(raw.minMessageLength ?? def.minMessageLength), 1, 50)
    ),
    chatXpCooldownSec: Math.round(
      clamp(Number(raw.chatXpCooldownSec ?? def.chatXpCooldownSec), 2, 300)
    ),
    duplicateWindowSec: Math.round(
      clamp(Number(raw.duplicateWindowSec ?? def.duplicateWindowSec), 10, 3600)
    ),
    burstWindowSec: Math.round(clamp(Number(raw.burstWindowSec ?? def.burstWindowSec), 5, 120)),
    burstMaxMessages: Math.round(
      clamp(Number(raw.burstMaxMessages ?? def.burstMaxMessages), 2, 30)
    ),
    touchXp: Math.round(clamp(Number(raw.touchXp ?? def.touchXp), 0, 10)),
    feedXp: Math.round(clamp(Number(raw.feedXp ?? def.feedXp), 0, 30)),
    playXp: Math.round(clamp(Number(raw.playXp ?? def.playXp), 0, 30)),
    napXp: Math.round(clamp(Number(raw.napXp ?? def.napXp), 0, 30)),
    hugXp: Math.round(clamp(Number(raw.hugXp ?? def.hugXp), 0, 30)),
    dailyLoginXp: Math.round(clamp(Number(raw.dailyLoginXp ?? def.dailyLoginXp), 0, 30)),
    dailyMissionXp: Math.round(clamp(Number(raw.dailyMissionXp ?? def.dailyMissionXp), 0, 30)),
    achievementXp: Math.round(clamp(Number(raw.achievementXp ?? def.achievementXp), 0, 30)),
    streakBonusXp: Math.round(clamp(Number(raw.streakBonusXp ?? def.streakBonusXp), 0, 30)),
    specialEventXp: Math.round(clamp(Number(raw.specialEventXp ?? def.specialEventXp), 0, 30)),
    xpCooldownSec: Math.round(clamp(Number(raw.xpCooldownSec ?? def.xpCooldownSec), 2, 300)),
    dailyXpLimit: Math.round(clamp(Number(raw.dailyXpLimit ?? def.dailyXpLimit), 10, 1000)),
    maxXpPerAction: Math.round(clamp(Number(raw.maxXpPerAction ?? def.maxXpPerAction), 1, 30)),
    suspiciousTapWindowSec: Math.round(
      clamp(Number(raw.suspiciousTapWindowSec ?? def.suspiciousTapWindowSec), 2, 30)
    ),
    suspiciousTapThreshold: Math.round(
      clamp(Number(raw.suspiciousTapThreshold ?? def.suspiciousTapThreshold), 5, 50)
    ),
    specialEventActive: Boolean(raw.specialEventActive ?? def.specialEventActive),
    specialEventLabel: String(raw.specialEventLabel || def.specialEventLabel).slice(0, 64),
  };
}

export function getEffectiveEvolutionStages(
  config?: Partial<PetSystemConfig> | null
): PetEvolutionStageConfig[] {
  if (Array.isArray(config?.evolutionStages) && config.evolutionStages.length > 0) {
    return config.evolutionStages.map((s) => ({
      ...s,
      minLevel: Math.round(clamp(Number(s.minLevel), 1, 100)),
      maxLevel: Math.round(clamp(Number(s.maxLevel), 1, 100)),
      scaleFactor: clamp(Number(s.scaleFactor ?? 1), 0.85, 1.2),
    }));
  }
  return DEFAULT_PET_EVOLUTION_STAGES;
}

export function getEffectiveAccessoriesCatalog(
  config?: Partial<PetSystemConfig> | null
): PetAccessoryCatalogItem[] {
  if (Array.isArray(config?.evolutionAccessories) && config.evolutionAccessories.length > 0) {
    return config.evolutionAccessories;
  }
  return DEFAULT_PET_ACCESSORIES_CATALOG;
}

export function getXpNeededForLevel(
  level: number,
  config?: Partial<PetSystemConfig> | null
): number {
  const lv = Math.round(clamp(level, 1, 100));
  if (lv <= 1) return 0;

  const override = config?.levelXpOverrides?.[String(lv)];
  if (typeof override === 'number' && Number.isFinite(override) && override >= 10) {
    return Math.round(clamp(override, 10, 50000));
  }

  const xpCfg = getEffectiveXpConfig(config);
  const speed = xpCfg.progressionSpeedMultiplier || 1;
  const base = 40 + (lv - 1) * 10 + Math.pow(lv - 1, 1.82) * 0.65;
  return Math.max(25, Math.round(base / speed));
}

export function getTotalXpRequiredForLevel(
  targetLevel: number,
  config?: Partial<PetSystemConfig> | null
): number {
  const maxLv = getEffectiveXpConfig(config).maxLevel;
  const lv = Math.round(clamp(targetLevel, 1, maxLv));
  let sum = 0;
  for (let i = 2; i <= lv; i += 1) {
    sum += getXpNeededForLevel(i, config);
  }
  return sum;
}

export interface PetLevelState {
  level: number;
  maxLevel: number;
  totalXp: number;
  currentLevelStartXp: number;
  nextLevelXpTotal: number;
  xpIntoCurrentLevel: number;
  xpNeededForNextLevel: number;
  xpRemainingToNextLevel: number;
  progressPct: number;
  isMaxLevel: boolean;
  evolutionStage: PetEvolutionStageConfig;
}

export function getEvolutionStageForLevel(
  level: number,
  config?: Partial<PetSystemConfig> | null
): PetEvolutionStageConfig {
  const stages = getEffectiveEvolutionStages(config);
  const lv = Math.round(clamp(level, 1, 100));
  return (
    stages.find((s) => lv >= s.minLevel && lv <= s.maxLevel) ||
    (lv > (stages[stages.length - 1]?.maxLevel ?? 50) ? stages[stages.length - 1] : stages[0])
  );
}

export function computePetLevelState(
  totalXp: number,
  config?: Partial<PetSystemConfig> | null
): PetLevelState {
  const xpCfg = getEffectiveXpConfig(config);
  const maxLevel = xpCfg.maxLevel;
  const safeXp = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));

  let level = 1;
  let cumulative = 0;
  while (level < maxLevel) {
    const needNext = getXpNeededForLevel(level + 1, config);
    if (safeXp >= cumulative + needNext) {
      cumulative += needNext;
      level += 1;
    } else {
      break;
    }
  }

  const isMaxLevel = level >= maxLevel;
  const xpNeededForNextLevel = isMaxLevel ? 0 : getXpNeededForLevel(level + 1, config);
  const xpIntoCurrentLevel = Math.max(0, safeXp - cumulative);
  const xpRemainingToNextLevel = isMaxLevel
    ? 0
    : Math.max(0, xpNeededForNextLevel - xpIntoCurrentLevel);
  const progressPct = isMaxLevel
    ? 100
    : Math.round(clamp((xpIntoCurrentLevel / Math.max(1, xpNeededForNextLevel)) * 100, 0, 100));

  return {
    level,
    maxLevel,
    totalXp: safeXp,
    currentLevelStartXp: cumulative,
    nextLevelXpTotal: cumulative + xpNeededForNextLevel,
    xpIntoCurrentLevel,
    xpNeededForNextLevel,
    xpRemainingToNextLevel,
    progressPct,
    isMaxLevel,
    evolutionStage: getEvolutionStageForLevel(level, config),
  };
}

export interface PetAchievementDefinition {
  id: string;
  title: string;
  description: string;
  emoji: string;
  minLevel?: number;
  minTouches?: number;
  rewardXpOverride?: number;
}

export const PET_ACHIEVEMENT_DEFS: PetAchievementDefinition[] = [
  {
    id: 'first_adopt',
    title: 'First Friend',
    description: 'Adopt your first chat companion',
    emoji: '🐾',
    rewardXpOverride: 15,
  },
  {
    id: 'reach_lv5',
    title: 'Rising Bond',
    description: 'Reach Pet Level 5 through genuine chats',
    emoji: '🌱',
    minLevel: 5,
    rewardXpOverride: 20,
  },
  {
    id: 'reach_lv11',
    title: 'Advanced Evolution',
    description: 'Evolve into an Advanced Pet (Lv.11)',
    emoji: '⚡',
    minLevel: 11,
    rewardXpOverride: 25,
  },
  {
    id: 'reach_lv20',
    title: 'Trusted Companion',
    description: 'Reach Pet Level 20 with friends',
    emoji: '💫',
    minLevel: 20,
    rewardXpOverride: 25,
  },
  {
    id: 'reach_lv26',
    title: 'Elite Evolution',
    description: 'Evolve into an Elite Pet (Lv.26)',
    emoji: '💎',
    minLevel: 26,
    rewardXpOverride: 30,
  },
  {
    id: 'reach_lv41',
    title: 'Legendary Evolution',
    description: 'Evolve into a Legendary Pet (Lv.41)',
    emoji: '👑',
    minLevel: 41,
    rewardXpOverride: 30,
  },
  {
    id: 'reach_lv50',
    title: 'Mythic Max Level',
    description: 'Reach Pet Master Level 50',
    emoji: '🏆',
    minLevel: 50,
    rewardXpOverride: 30,
  },
];

export function buildDailyMissions(
  profile: Partial<PetXpProfileRecord> | null | undefined,
  config?: Partial<PetSystemConfig> | null,
  dateKey: string = getPetDateKey()
): PetDailyMissionItem[] {
  const xpCfg = getEffectiveXpConfig(config);
  const sameDay = profile?.dailyDateKey === dateKey;
  const claimed = new Set<string>(sameDay ? profile?.dailyClaimedRewards || [] : []);
  const chatXpToday = sameDay ? Number(profile?.dailyChatMessagesXp || 0) : 0;
  const careCount = sameDay ? Number(profile?.dailyCareCount || 0) : 0;
  const playCount = sameDay ? Number(profile?.dailyPlayCount || 0) : 0;

  return [
    {
      id: 'daily_login',
      title: 'Daily Chat Bonus',
      description: 'Send a real message to earn your daily bonus',
      target: 1,
      progress: chatXpToday > 0 || claimed.has('daily_chat_bonus') ? 1 : 0,
      rewardXp: xpCfg.dailyChatBonusXp,
      claimed: claimed.has('daily_chat_bonus') || claimed.has('daily_login'),
    },
    {
      id: 'daily_care',
      title: 'Daily Pet Care',
      description: 'Feed or tuck in your pet today',
      target: 1,
      progress: Math.min(1, careCount),
      rewardXp: Math.max(0, xpCfg.feedXp),
      claimed: claimed.has('daily_care'),
    },
    {
      id: 'touch_5',
      title: 'Genuine Conversations',
      description: 'Earn 20 Chat XP from real conversations today',
      target: 20,
      progress: Math.min(20, chatXpToday),
      rewardXp: xpCfg.dailyMissionXp,
      claimed: claimed.has('touch_5'),
    },
    {
      id: 'play_combo',
      title: 'Bond & Play',
      description: 'Play or hug your pet 2 times today',
      target: 2,
      progress: Math.min(2, playCount),
      rewardXp: xpCfg.dailyMissionXp,
      claimed: claimed.has('play_combo'),
    },
  ];
}

export interface EvaluateXpParams {
  previousXp: number;
  previousLevel: number;
  dailyXpDate: string;
  dailyXpEarned: number;
  lastXpAtMs: number;
  nowMs: number;
  todayKey: string;
  source: PetXpTxSource;
  config: PetSystemConfig;
  userXpDisabled?: boolean;
  isAdminOverride?: boolean;
  adminDeltaXp?: number;
  bypassCooldown?: boolean;
}

export interface EvaluateXpResult {
  allowed: boolean;
  status: PetXpTransactionRecord['status'];
  xpAwarded: number;
  newXp: number;
  newLevel: number;
  previousLevel: number;
  leveledUp: boolean;
  evolved: boolean;
  previousStage: PetEvolutionStageId;
  newStage: PetEvolutionStageId;
  dailyXpEarned: number;
  dailyXpRemaining: number;
  cooldownRemainingSec: number;
  message: string;
}

export function getRewardXpForSource(
  source: PetXpTxSource,
  config: PetSystemConfig
): number {
  const c = getEffectiveXpConfig(config);
  switch (source) {
    case 'chat_message':
      return c.messageXp;
    case 'chat_reply':
      return c.replyBonusXp;
    case 'chat_twoway':
      return c.twoWayBonusXp;
    case 'chat_new_friend':
      return c.firstFriendBonusXp;
    case 'chat_daily_bonus':
      return c.dailyChatBonusXp;
    case 'touch':
      return c.touchXp;
    case 'feed':
      return c.feedXp;
    case 'play':
      return c.playXp;
    case 'nap':
      return c.napXp;
    case 'hug':
      return c.hugXp;
    case 'daily_login':
      return c.dailyLoginXp;
    case 'daily_care':
      return c.feedXp;
    case 'daily_mission':
      return c.dailyMissionXp;
    case 'achievement':
      return c.achievementXp;
    case 'streak_bonus':
      return c.streakBonusXp;
    case 'special_event':
      return c.specialEventActive ? c.specialEventXp : 0;
    case 'adopt':
      return 0;
    default:
      return 0;
  }
}

const MEDIA_ELIGIBLE_TYPES = new Set([
  'image',
  'video',
  'audio',
  'file',
  'location',
  'sticker',
  'poll',
  'event',
  'call',
]);

export function normalizeChatMessageText(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function hashMessageText(normalized: string): string {
  let h = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function isGibberishOrRepeatedCharSpam(normalized: string): boolean {
  if (!normalized) return false;
  const compact = normalized.replace(/\s+/g, '');
  if (!compact) return true;
  if (/^(.)\1{4,}$/.test(compact)) return true;
  if (compact.length >= 8 && new Set(compact.split('')).size <= 2) return true;
  return false;
}

export interface EvaluateChatMessageXpParams {
  messageId: string;
  chatId: string;
  senderUid: string;
  recipientUid?: string;
  isGroup: boolean;
  messageType: string;
  text: string;
  isDeleted?: boolean;
  isAutomated?: boolean;
  isDuplicateMessageId?: boolean;
  hasReplyToOtherSender?: boolean;
  peerRecentlySpokeInChat?: boolean;
  isFirstConversationWithFriend?: boolean;
  isFirstDailyChat?: boolean;
  userXpDisabled?: boolean;
  previousXp: number;
  previousLevel: number;
  dailyXpDate: string;
  dailyXpEarned: number;
  lastXpAtMs: number;
  lastMessageHash?: string;
  lastMessageHashAtMs?: number;
  recentMessageTimestamps?: number[];
  nowMs: number;
  todayKey: string;
  config: PetSystemConfig;
}

export interface EvaluateChatMessageXpResult {
  allowed: boolean;
  status: PetXpTransactionRecord['status'];
  isSuspicious: boolean;
  xpAwarded: number;
  components: Array<{ source: PetXpTxSource; label: string; xp: number }>;
  newXp: number;
  newLevel: number;
  previousLevel: number;
  leveledUp: boolean;
  evolved: boolean;
  previousStage: PetEvolutionStageId;
  newStage: PetEvolutionStageId;
  dailyXpEarned: number;
  dailyXpRemaining: number;
  cooldownRemainingSec: number;
  messageHash: string;
  recentTimestamps: number[];
  reason: string;
}

export function evaluateChatMessagePetXp(
  p: EvaluateChatMessageXpParams
): EvaluateChatMessageXpResult {
  const xpCfg = getEffectiveXpConfig(p.config);
  const prevXp = Math.max(0, Math.floor(Number(p.previousXp || 0)));
  const prevLvState = computePetLevelState(prevXp, p.config);
  const prevLevel = Math.max(
    1,
    Math.min(xpCfg.maxLevel, Math.max(p.previousLevel || 1, prevLvState.level))
  );
  const prevStage = getEvolutionStageForLevel(prevLevel, p.config).id;
  const currentDaily =
    p.dailyXpDate === p.todayKey ? Math.max(0, Math.floor(p.dailyXpEarned || 0)) : 0;
  const remainingToday = Math.max(0, xpCfg.dailyXpLimit - currentDaily);

  const normalizedText = normalizeChatMessageText(p.text);
  const msgHash = hashMessageText(normalizedText || p.messageType || 'empty');
  const burstCutoff = p.nowMs - xpCfg.burstWindowSec * 1000;
  const prunedTimestamps = (p.recentMessageTimestamps || []).filter((ts) => ts >= burstCutoff);
  const nextTimestamps = [...prunedTimestamps, p.nowMs].slice(-25);

  const reject = (
    status: PetXpTransactionRecord['status'],
    reason: string,
    isSuspicious = false,
    cooldownRemainingSec = 0
  ): EvaluateChatMessageXpResult => ({
    allowed: false,
    status,
    isSuspicious,
    xpAwarded: 0,
    components: [],
    newXp: prevXp,
    newLevel: prevLevel,
    previousLevel: prevLevel,
    leveledUp: false,
    evolved: false,
    previousStage: prevStage,
    newStage: prevStage,
    dailyXpEarned: currentDaily,
    dailyXpRemaining: remainingToday,
    cooldownRemainingSec,
    messageHash: msgHash,
    recentTimestamps: nextTimestamps,
    reason,
  });

  if (!xpCfg.xpEnabled || !xpCfg.chatXpEnabled || p.userXpDisabled) {
    return reject(
      'rejected_disabled',
      p.userXpDisabled ? 'Pet XP suspended for user.' : 'Chat-based Pet XP is disabled.'
    );
  }
  if (!p.messageId || !p.senderUid || !p.chatId) {
    return reject('rejected_disabled', 'Missing required message metadata.');
  }
  if (p.isDuplicateMessageId) {
    return reject('rejected_disabled', 'Duplicate messageId prevented.');
  }
  if (p.isDeleted) {
    return reject('revoked', 'Deleted messages do not grant Pet XP.');
  }
  if (
    p.isAutomated ||
    p.messageId.startsWith('sched_') ||
    p.senderUid === 'meta_ai' ||
    p.senderUid.startsWith('bot_')
  ) {
    return reject('rejected_disabled', 'Automated or scheduled messages do not earn Pet XP.');
  }
  if (!p.isGroup && (!p.recipientUid || p.senderUid === p.recipientUid)) {
    return reject('flagged_spam', 'Self-messaging cannot earn Pet XP.', true);
  }

  const isMedia = MEDIA_ELIGIBLE_TYPES.has(String(p.messageType || '').toLowerCase());
  const isTextMeaningful = normalizedText.length >= xpCfg.minMessageLength;
  if (!isMedia && !isTextMeaningful) {
    return reject('rejected_disabled', 'Message too short for Pet XP.');
  }
  if (isTextMeaningful && isGibberishOrRepeatedCharSpam(normalizedText)) {
    return reject('flagged_spam', 'Repeated character spam blocked.', true);
  }
  if (
    isTextMeaningful &&
    p.lastMessageHash &&
    p.lastMessageHash === msgHash &&
    p.lastMessageHashAtMs &&
    p.nowMs - p.lastMessageHashAtMs < xpCfg.duplicateWindowSec * 1000
  ) {
    return reject('flagged_spam', 'Repeated identical message spam blocked.', true);
  }
  if (prunedTimestamps.length >= xpCfg.burstMaxMessages) {
    return reject('flagged_spam', 'Rapid message burst detected.', true);
  }

  if (p.lastXpAtMs > 0) {
    const elapsedMs = p.nowMs - p.lastXpAtMs;
    const cooldownMs = xpCfg.chatXpCooldownSec * 1000;
    if (elapsedMs < cooldownMs) {
      const waitSec = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
      return reject('rejected_cooldown', `Chat XP cooldown (${waitSec}s remaining).`, false, waitSec);
    }
  }

  if (remainingToday <= 0) {
    return reject(
      'rejected_daily_cap',
      `Daily Chat Pet XP cap reached (${xpCfg.dailyXpLimit} XP).`
    );
  }

  const components: Array<{ source: PetXpTxSource; label: string; xp: number }> = [];
  if (xpCfg.messageXp > 0) {
    components.push({
      source: 'chat_message',
      label: 'Genuine chat message',
      xp: xpCfg.messageXp,
    });
  }
  if (p.hasReplyToOtherSender && xpCfg.replyBonusXp > 0 && (isTextMeaningful || isMedia)) {
    components.push({
      source: 'chat_reply',
      label: 'Meaningful reply bonus',
      xp: xpCfg.replyBonusXp,
    });
  }
  if (p.peerRecentlySpokeInChat && xpCfg.twoWayBonusXp > 0) {
    components.push({
      source: 'chat_twoway',
      label: 'Two-way conversation bonus',
      xp: xpCfg.twoWayBonusXp,
    });
  }
  if (!p.isGroup && p.isFirstConversationWithFriend && xpCfg.firstFriendBonusXp > 0) {
    components.push({
      source: 'chat_new_friend',
      label: 'First chat with new friend',
      xp: xpCfg.firstFriendBonusXp,
    });
  }
  if (p.isFirstDailyChat && xpCfg.dailyChatBonusXp > 0) {
    components.push({
      source: 'chat_daily_bonus',
      label: 'Daily chat activity bonus',
      xp: xpCfg.dailyChatBonusXp,
    });
  }

  const rawSum = components.reduce((acc, c) => acc + c.xp, 0);
  let xpAwarded = Math.min(rawSum, xpCfg.maxXpPerAction, 30, remainingToday);
  if (xpAwarded <= 0) {
    return reject('rejected_disabled', 'No eligible chat XP configured.');
  }

  let newXp = prevXp + xpAwarded;
  let newLevel = prevLevel;

  if (xpCfg.levelProgressionEnabled) {
    const computed = computePetLevelState(newXp, p.config);
    if (computed.level > prevLevel + 1) {
      newLevel = Math.min(xpCfg.maxLevel, prevLevel + 1);
      const capXp = getTotalXpRequiredForLevel(newLevel + 1, p.config) - 1;
      newXp = Math.max(prevXp, Math.min(newXp, capXp));
      xpAwarded = Math.max(0, newXp - prevXp);
    } else {
      newLevel = Math.min(xpCfg.maxLevel, Math.max(prevLevel, computed.level));
    }
  }

  const newStage = getEvolutionStageForLevel(newLevel, p.config).id;
  const nextDaily = currentDaily + xpAwarded;

  return {
    allowed: xpAwarded > 0,
    status: 'approved',
    isSuspicious: false,
    xpAwarded,
    components,
    newXp,
    newLevel,
    previousLevel: prevLevel,
    leveledUp: newLevel > prevLevel,
    evolved: newStage !== prevStage,
    previousStage: prevStage,
    newStage,
    dailyXpEarned: nextDaily,
    dailyXpRemaining: Math.max(0, xpCfg.dailyXpLimit - nextDaily),
    cooldownRemainingSec: 0,
    messageHash: msgHash,
    recentTimestamps: nextTimestamps,
    reason:
      newLevel > prevLevel
        ? `Level Up to Lv.${newLevel} (${components.map((c) => c.label).join(' + ')})`
        : components.map((c) => `${c.label} (+${c.xp})`).join(', '),
  };
}

export function evaluatePetXpGain(p: EvaluateXpParams): EvaluateXpResult {
  const xpCfg = getEffectiveXpConfig(p.config);
  const prevXp = Math.max(0, Math.floor(Number(p.previousXp || 0)));
  const prevLvState = computePetLevelState(prevXp, p.config);
  const prevLevel = Math.max(
    1,
    Math.min(xpCfg.maxLevel, Math.max(p.previousLevel || 1, prevLvState.level))
  );
  const prevStage = getEvolutionStageForLevel(prevLevel, p.config).id;
  const currentDaily =
    p.dailyXpDate === p.todayKey ? Math.max(0, Math.floor(p.dailyXpEarned || 0)) : 0;

  if (p.isAdminOverride && typeof p.adminDeltaXp === 'number') {
    const newXp = Math.max(0, Math.min(10000000, prevXp + Math.round(p.adminDeltaXp)));
    const nextState = computePetLevelState(newXp, p.config);
    return {
      allowed: true,
      status: 'approved',
      xpAwarded: newXp - prevXp,
      newXp,
      newLevel: nextState.level,
      previousLevel: prevLevel,
      leveledUp: nextState.level > prevLevel,
      evolved: nextState.evolutionStage.id !== prevStage,
      previousStage: prevStage,
      newStage: nextState.evolutionStage.id,
      dailyXpEarned: currentDaily,
      dailyXpRemaining: Math.max(0, xpCfg.dailyXpLimit - currentDaily),
      cooldownRemainingSec: 0,
      message:
        p.adminDeltaXp >= 0
          ? `Admin added +${newXp - prevXp} XP`
          : `Admin deducted ${prevXp - newXp} XP`,
    };
  }

  if (!xpCfg.xpEnabled || p.userXpDisabled) {
    return {
      allowed: false,
      status: 'rejected_disabled',
      xpAwarded: 0,
      newXp: prevXp,
      newLevel: prevLevel,
      previousLevel: prevLevel,
      leveledUp: false,
      evolved: false,
      previousStage: prevStage,
      newStage: prevStage,
      dailyXpEarned: currentDaily,
      dailyXpRemaining: Math.max(0, xpCfg.dailyXpLimit - currentDaily),
      cooldownRemainingSec: 0,
      message: p.userXpDisabled
        ? 'Pet XP is disabled for this account.'
        : 'Pet XP system is currently paused.',
    };
  }

  if (!p.bypassCooldown && p.lastXpAtMs > 0) {
    const elapsedMs = p.nowMs - p.lastXpAtMs;
    const cooldownMs = xpCfg.xpCooldownSec * 1000;
    if (elapsedMs < cooldownMs) {
      const waitSec = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
      return {
        allowed: false,
        status: 'rejected_cooldown',
        xpAwarded: 0,
        newXp: prevXp,
        newLevel: prevLevel,
        previousLevel: prevLevel,
        leveledUp: false,
        evolved: false,
        previousStage: prevStage,
        newStage: prevStage,
        dailyXpEarned: currentDaily,
        dailyXpRemaining: Math.max(0, xpCfg.dailyXpLimit - currentDaily),
        cooldownRemainingSec: waitSec,
        message: `Cooldown active (${waitSec}s left).`,
      };
    }
  }

  const remainingToday = Math.max(0, xpCfg.dailyXpLimit - currentDaily);
  if (remainingToday <= 0) {
    return {
      allowed: false,
      status: 'rejected_daily_cap',
      xpAwarded: 0,
      newXp: prevXp,
      newLevel: prevLevel,
      previousLevel: prevLevel,
      leveledUp: false,
      evolved: false,
      previousStage: prevStage,
      newStage: prevStage,
      dailyXpEarned: currentDaily,
      dailyXpRemaining: 0,
      cooldownRemainingSec: 0,
      message: `Daily XP limit reached (${xpCfg.dailyXpLimit} XP/day). Come back tomorrow!`,
    };
  }

  const baseReward = Math.min(getRewardXpForSource(p.source, p.config), xpCfg.maxXpPerAction, 30);
  if (baseReward <= 0) {
    return {
      allowed: false,
      status: 'rejected_disabled',
      xpAwarded: 0,
      newXp: prevXp,
      newLevel: prevLevel,
      previousLevel: prevLevel,
      leveledUp: false,
      evolved: false,
      previousStage: prevStage,
      newStage: prevStage,
      dailyXpEarned: currentDaily,
      dailyXpRemaining: remainingToday,
      cooldownRemainingSec: 0,
      message: 'No XP reward configured for this action.',
    };
  }

  let xpAwarded = Math.min(baseReward, remainingToday);
  let newXp = prevXp + xpAwarded;
  let newLevel = prevLevel;

  if (xpCfg.levelProgressionEnabled) {
    const computed = computePetLevelState(newXp, p.config);
    if (computed.level > prevLevel + 1) {
      newLevel = Math.min(xpCfg.maxLevel, prevLevel + 1);
      const capXp = getTotalXpRequiredForLevel(newLevel + 1, p.config) - 1;
      newXp = Math.max(prevXp, Math.min(newXp, capXp));
      xpAwarded = Math.max(0, newXp - prevXp);
    } else {
      newLevel = Math.min(xpCfg.maxLevel, Math.max(prevLevel, computed.level));
    }
  }

  const newStage = getEvolutionStageForLevel(newLevel, p.config).id;
  const nextDaily = currentDaily + xpAwarded;

  return {
    allowed: xpAwarded > 0,
    status: 'approved',
    xpAwarded,
    newXp,
    newLevel,
    previousLevel: prevLevel,
    leveledUp: newLevel > prevLevel,
    evolved: newStage !== prevStage,
    previousStage: prevStage,
    newStage,
    dailyXpEarned: nextDaily,
    dailyXpRemaining: Math.max(0, xpCfg.dailyXpLimit - nextDaily),
    cooldownRemainingSec: 0,
    message:
      newLevel > prevLevel ? `Level Up! Reached Lv.${newLevel}!` : `+${xpAwarded} XP earned!`,
  };
}
