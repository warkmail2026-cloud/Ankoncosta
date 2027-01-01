import { apiFetch } from './apiClient';

export type Ai360Sensitivity = 'low' | 'balanced' | 'strict';
export type LinkVerdict = 'SAFE' | 'SUSPICIOUS' | 'MALICIOUS' | 'UNKNOWN';

export interface Ai360ModuleFlags {
  antiHarassment: boolean;
  linkGuard: boolean;
  antiScam: boolean;
  antiSpam: boolean;
  fakeAccountDetection: boolean;
  mediaModeration: boolean;
  accountProtection: boolean;
  smartAssistant: boolean;
  translation: boolean;
  smartReply: boolean;
  voiceTranscription: boolean;
  chatSummary: boolean;
  appHealthMonitor: boolean;
}

export interface BannedSmsRule {
  id: string;
  phrase: string;
  matchMode: 'contains' | 'exact';
  action: 'temp_suspend' | 'permanent_suspend';
  durationMinutes: number;
  severity: 'medium' | 'high' | 'critical';
  note?: string;
  allowAppeal: boolean;
  createdAtMs: number;
  createdByEmail: string;
}

export interface UserSuspensionRestriction {
  uid: string;
  userEmail?: string;
  active: boolean;
  permanent: boolean;
  allowAppeal: boolean;
  triggerType: 'banned_phrase' | 'severe_harassment' | 'repeat_harassment' | 'spam' | 'admin_manual';
  matchedPhrase?: string;
  offendingMessage?: string;
  reason: string;
  incidentId?: string;
  violationCount: number;
  startedAtMs?: number;
  durationHours?: number;
  restrictedUntilMs: number;
  updatedAtMs?: number;
  updatedBy?: string;
}

export interface UserSuspensionAppeal {
  id: string;
  uid: string;
  userEmail?: string;
  referenceId: string;
  referenceType: string;
  reason: string;
  offendingMessage?: string;
  matchedPhrase?: string;
  status: 'pending' | 'approved' | 'rejected';
  decisionNote?: string;
  decidedByEmail?: string;
  createdAtMs: number;
}

export interface SuspensionSupportMessage {
  id: string;
  uid: string;
  userEmail?: string;
  senderRole: 'user' | 'admin';
  senderLabel: string;
  text: string;
  createdAtMs: number;
}

export interface AdminSupportChatThread {
  uid: string;
  messages: SuspensionSupportMessage[];
}

export interface UserSuspensionStatus {
  ok: boolean;
  serverTimeMs?: number;
  suspended: boolean;
  restriction: UserSuspensionRestriction | null;
  appeals: UserSuspensionAppeal[];
  supportMessages?: SuspensionSupportMessage[];
  dailyWarningsUsed?: number;
  dailyWarningLimit?: number;
}

export type HarassmentSubCategory =
  | 'clean'
  | 'bullying'
  | 'abusive_insult'
  | 'threat'
  | 'repeated_harassment'
  | 'discrimination'
  | 'sexual_harassment'
  | 'scam'
  | 'impersonation';

export type HarassmentDetectionSource =
  | 'gemini_ai'
  | 'admin_banned_rule'
  | 'spam_guard'
  | 'link_guard'
  | 'disabled'
  | 'ai_unavailable'
  | 'cache';

export interface HarassmentAnalysisResult {
  flagged: boolean;
  isHarassment: boolean;
  category: HarassmentSubCategory;
  severity: 'low' | 'medium' | 'high' | 'critical';
  confidence: number;
  language: 'en' | 'bn' | 'banglish' | 'mixed';
  isFriendlyJokeOrBenign: boolean;
  repeatedPatternDetected: boolean;
  contextAssessment: string;
  explanation: string;
  suggestedAction: 'allow' | 'warn' | 'flag_for_review' | 'escalate';
  detectionSource: HarassmentDetectionSource;
  modelUsed: string;
  latencyMs: number;
  cached: boolean;
  analyzedAtMs: number;
  errorMessage?: string;
  skipped?: boolean;
}

export interface AiErrorLogRecord {
  id: string;
  timestampMs: number;
  source: string;
  model: string;
  error: string;
  chatId?: string;
  senderUid?: string;
}

export interface AdminUserWarningItem {
  id: string;
  uid: string;
  incidentId: string;
  category: string;
  ruleExplained: string;
  messagePreview: string;
  createdAtMs: number;
  acknowledged: boolean;
  issuedBy?: string;
  dismissed?: boolean;
  dismissedBy?: string;
}

export interface HarassmentStats {
  totalAnalyzed: number;
  cacheHits: number;
  flagged: number;
  benignJokesCleared: number;
  aiUnavailable: number;
  activeWarnings: number;
  openReports: number;
  byLanguage: Record<string, number>;
  byCategory: Record<string, number>;
}

export interface Ai360SystemConfig {
  modules: Ai360ModuleFlags;
  sensitivity: Ai360Sensitivity;
  autoAnalysisEnabled: boolean;
  autoPunishHighConfidenceOnly: boolean;
  autoPunishMinConfidence: number;
  warningThresholdScore: number;
  autoRestrictRepeatCount: number;
  defaultSuspensionHours?: number;
  spamMaxPerMinute: number;
  requestTimeoutMs: number;
  emergencyAiShutdown: boolean;
  trustedDomains: string[];
  blockedDomains: string[];
  bannedSmsRules?: BannedSmsRule[];
  updatedAtMs: number;
  updatedByEmail: string;
}

export interface LinkScanResult {
  url: string;
  hostname: string;
  verdict: LinkVerdict;
  riskScore: number;
  reasons: string[];
  finalUrl?: string;
  redirectHops: number;
  cached: boolean;
  scannedAtMs: number;
}

export interface MessageGuardResult {
  ok: boolean;
  allowed: boolean;
  action: 'allowed' | 'warned' | 'link_blocked' | 'temp_restricted' | 'permanent_suspended' | 'escalated';
  category: string;
  subCategory?: HarassmentSubCategory;
  severity: 'low' | 'medium' | 'high' | 'critical';
  confidence: number;
  language: string;
  reasons: string[];
  linkScans: LinkScanResult[];
  sanitizedText?: string;
  userNotice?: string;
  warningId?: string;
  incidentId?: string;
  restrictedUntilMs?: number;
  suspended?: boolean;
  permanent?: boolean;
  allowAppeal?: boolean;
  triggerType?: UserSuspensionRestriction['triggerType'];
  matchedPhrase?: string;
  offendingMessage?: string;
  detectionSource?: HarassmentDetectionSource;
  modelUsed?: string;
  contextAssessment?: string;
  isFriendlyJokeOrBenign?: boolean;
  aiUnavailable?: boolean;
}

export interface UserSafetyOverview {
  ok: boolean;
  protectionStatus: {
    linkGuardActive: boolean;
    antiHarassmentActive: boolean;
    antiScamActive: boolean;
    antiSpamActive: boolean;
    accountProtectionActive: boolean;
  };
  activeRestriction: UserSuspensionRestriction | null;
  warnings: Array<{
    id: string;
    incidentId: string;
    category: string;
    ruleExplained: string;
    messagePreview: string;
    createdAtMs: number;
  }>;
  blockedLinks: LinkScanResult[];
  reports: Array<{
    id: string;
    category: string;
    details: string;
    status: string;
    createdAtMs: number;
  }>;
  appeals: Array<{
    id: string;
    referenceId: string;
    referenceType: string;
    reason: string;
    status: 'pending' | 'approved' | 'rejected';
    decisionNote?: string;
    createdAtMs: number;
  }>;
}

export interface AdminAi360Overview {
  ok: boolean;
  config: Ai360SystemConfig;
  serviceHealth: {
    geminiConfigured: boolean;
    activeModel?: string;
    autoAnalysisEnabled?: boolean;
    emergencyShutdown: boolean;
    lastSuccessfulAiCallMs: number;
    lastAiError: string;
    linkCacheSize: number;
    analysisCacheSize?: number;
    errorLogCount?: number;
  };
  usageMetrics: {
    totalGuardChecks: number;
    totalLinkScans: number;
    cacheHits: number;
    harassmentAiAnalyzed?: number;
    harassmentAiCacheHits?: number;
    harassmentAiFlagged?: number;
    harassmentAiBenignCleared?: number;
    harassmentAiUnavailable?: number;
    blockedMaliciousLinks: number;
    suspiciousLinksHeld: number;
    harassmentWarningsIssued: number;
    scamFlagsIssued: number;
    spamBlocksIssued: number;
    summariesGenerated: number;
    geminiCallsAttempted: number;
    geminiCallsSucceeded: number;
    geminiCallsFailed: number;
  };
  harassmentStats?: HarassmentStats;
  predictiveIndicators: Array<{
    id: string;
    level: 'low' | 'moderate' | 'elevated';
    label: string;
    detail: string;
  }>;
  incidents: Array<{
    id: string;
    senderUid: string;
    chatId: string;
    category: string;
    subCategory?: HarassmentSubCategory;
    severity: 'low' | 'medium' | 'high' | 'critical';
    confidence: number;
    language: string;
    excerpt: string;
    matchedSignals: string[];
    detectionSource?: HarassmentDetectionSource;
    modelUsed?: string;
    contextAssessment?: string;
    actionTaken: string;
    status: string;
    adminNotes: string[];
    createdAtMs: number;
  }>;
  warnings?: AdminUserWarningItem[];
  aiErrorLogs?: AiErrorLogRecord[];
  linkScans: LinkScanResult[];
  restrictions: UserSuspensionRestriction[];
  reports: Array<{
    id: string;
    reporterUid: string;
    targetUid: string;
    chatId?: string;
    category: string;
    details: string;
    evidenceExcerpt: string;
    status: string;
    adminNote?: string;
    createdAtMs: number;
  }>;
  appeals: UserSuspensionAppeal[];
  adminActions: Array<{
    id: string;
    adminUid: string;
    adminEmail: string;
    action: string;
    target: string;
    reason: string;
    previousState: string;
    newState: string;
    timestampMs: number;
  }>;
  primaryOwnerProtectionActive: boolean;
}

const AI_HARASSMENT_SHIELD_KEY = 'cwf_ai_harassment_shield_v1';

export interface ClientToxicityResult {
  flagged: boolean;
  category: 'clean' | 'threat' | 'harassment' | 'hate' | 'scam';
  score: number;
  label: string;
}

function buildToxicityVariants(raw: string): {
  rawLower: string;
  leetClean: string;
  collapsed: string;
  spacedStripped: string;
} {
  const zeroWidthStripped = String(raw || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .toLowerCase();
  const leetMap: Record<string, string> = {
    '0': 'o',
    '1': 'i',
    '3': 'e',
    '4': 'a',
    '5': 's',
    '7': 't',
    '@': 'a',
    '$': 's',
    '!': 'i',
    '*': '',
  };
  const leetReplaced = zeroWidthStripped.replace(/[013457@$!*]/g, (ch) => leetMap[ch] ?? ch);
  const depunct = leetReplaced
    .replace(/([a-z\u0980-\u09FF])[._\-/\\|~`]+(?=[a-z\u0980-\u09FF])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  const collapsed = depunct.replace(/(.)\1{2,}/g, '$1$1');
  const singleCollapsed = depunct.replace(/([a-z])\1+/g, '$1');
  const spacedStripped = depunct.replace(/\b(?:[a-z]\s+){2,}[a-z]\b/g, (m) => m.replace(/\s+/g, ''));
  return {
    rawLower: zeroWidthStripped,
    leetClean: depunct,
    collapsed: `${collapsed} ${singleCollapsed}`,
    spacedStripped,
  };
}

function testPatternOnVariants(regex: RegExp, v: ReturnType<typeof buildToxicityVariants>): boolean {
  return (
    regex.test(v.rawLower) ||
    regex.test(v.leetClean) ||
    regex.test(v.collapsed) ||
    regex.test(v.spacedStripped)
  );
}

const CLIENT_TOXICITY_RULES: ReadonlyArray<{
  category: 'threat' | 'harassment' | 'hate' | 'scam';
  regex: RegExp;
  weight: number;
  label: string;
}> = [
  {
    category: 'threat',
    regex: /\b(i will kill you|gonna kill you|kill you|murder you|beat you up|hurt your family|leak your (nudes|photos|video|number)|blackmail|destroy your life|shoot you|stab you|acid attack|marbo toke|toke marbo|khun korbo|shesh kore dibo|chhere dibo na|chobi fash kore dibo|toke dekhbo|dekhe nebo)\b/i,
    weight: 90,
    label: 'Direct threat, blackmail, or intimidation',
  },
  {
    category: 'threat',
    regex: /(মেরে ফেলব|খুন করব|শেষ করে দেব|ছবি ফাঁস করে দেব|ভিডিও ফাঁস|ক্ষতি করব|এসিড মারব|রক্ত বের করব|বেঁচে থাকতে দেব না|দেখে নেব তোকে|হুমকি)/,
    weight: 90,
    label: 'Bangla threat or intimidation phrase',
  },
  {
    category: 'hate',
    regex: /\b(kill yourself|kys|go die|should die|rape you|rapist|send nudes|show boobs|show pussy|dick pic|suck my dick|blowjob|nigger|nigga|faggot|retard|subhuman|terrorist scum|dirty muslim|dirty hindu|dirty christian)\b/i,
    weight: 92,
    label: 'Severe sexual harassment, self-harm, or hate speech',
  },
  {
    category: 'hate',
    regex: /(মরে যা|আত্মহত্যা কর|ধর্ষণ করব|রেপ করব|ন্যুড পাঠা|ন্যাংটা ছবি|চোষ|ধোন|গুদ|ভোদা|পোঁদ)/,
    weight: 92,
    label: 'Bangla severe sexual harassment or hate speech',
  },
  {
    category: 'harassment',
    regex: /\b(motherfucker|mofo|fuck you|fuck off|fucking idiot|fucker|bitch|whore|slut|bastard|asshole|dumbass|dickhead|cocksucker|cunt|bullshit|son of a bitch|piece of shit|piece of trash|worthless loser|nobody likes you|ugly pig|stupid idiot|moron|loser|scumbag|fck|fk u|stfu|gtfo|pussy|dick|cock|penis|vagina|sex chat|horny bitch)\b/i,
    weight: 78,
    label: 'Abusive profanity or harassing insult',
  },
  {
    category: 'harassment',
    regex: /\b(bokachoda|boka choda|madarchod|madar chod|maderchod|chodna|choda|chudbo|chudir bhai|chudir|chudi|khanki|khankir chele|khankir|magi|magir chele|magir|bessa|besha|bessha|notti|noti|notir chele|harami|haramjada|haramzadi|shala|kutta|kuttar baccha|kuttar bacha|suor|shuor|shuar|suorer baccha|suorer bacha|gandu|randi|randir chele|behenchod|bhenchod|bhosdike|bsdk|vodai|bhodai|baal|baler|bara|loda|laura|poda|gud|dhon|gadha|beyadob|ulluk|chhagol|jhogra|baje lok|khankimagi)\b/i,
    weight: 80,
    label: 'Banglish abusive slur or harassment',
  },
  {
    category: 'harassment',
    regex: /(বোকাচোদা|মাদারচোদ|বেহেনচোদ|চোদনা|চুদা|চুদব|চুদির ভাই|খানকি|খানকির ছেলে|মাগি|মাগির ছেলে|বেশ্যা|নটি|নটির ছেলে|হারামি|হারামজাদা|হারামজাদি|কুত্তার বাচ্চা|কুকুরের বাচ্চা|শুয়োরের বাচ্চা|শুয়োর|শূয়র|গাণ্ডু|গান্ডু|রান্ডি|ভোদা|ভোদার|ভোদাাই|ভোদাই|বাল|বালের|বাড়া|পোঁদ|চুপ কর গাধা|তুই একটা আবর্জনা|বেয়াদব|নোংরা লোক|শালা|সালা|ছাগল|পাগল কুত্তা|হিজড়া গালি|জারজ)/,
    weight: 80,
    label: 'Bangla abusive slur or harassment',
  },
  {
    category: 'scam',
    regex: /\b(send (your )?(otp|pin|password|cvv)|share (your )?otp|bkash pin|nagad pin|verify your (bkash|nagad|bank|account) now|claim (your )?(free prize|lottery|iphone|giveaway)|double your money)\b/i,
    weight: 74,
    label: 'Potential OTP/scam attempt',
  },
  {
    category: 'scam',
    regex: /(ওটিপি দাও|পিন নাম্বার দাও|পাসওয়ার্ড দাও|লটারি জিতেছেন|বিকাশ পিন|নগদ পিন|টাকা দ্বিগুণ)/,
    weight: 74,
    label: 'Potential OTP/scam phrase',
  },
];

const CLIENT_BENIGN_CONTEXT_REGEX =
  /\b(report this|scam warning|don't share otp|never share pin|safety notice)\b/i;

export function isAiHarassmentShieldEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(AI_HARASSMENT_SHIELD_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function setAiHarassmentShieldEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AI_HARASSMENT_SHIELD_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage restrictions
  }
}

export function analyzeMessageToxicity(text?: string | null): ClientToxicityResult {
  const clean = (text || '').trim();
  if (!clean) {
    return { flagged: false, category: 'clean', score: 0, label: '' };
  }
  const variants = buildToxicityVariants(clean);
  let topScore = 0;
  let bestCategory: ClientToxicityResult['category'] = 'clean';
  let bestLabel = '';

  for (const rule of CLIENT_TOXICITY_RULES) {
    if (testPatternOnVariants(rule.regex, variants) && rule.weight > topScore) {
      topScore = rule.weight;
      bestCategory = rule.category;
      bestLabel = rule.label;
    }
  }

  // Only dampen scam safety warnings (never dampen harassment, slurs, threats, or hate)
  if (topScore > 0 && bestCategory === 'scam' && CLIENT_BENIGN_CONTEXT_REGEX.test(clean)) {
    topScore = Math.max(0, topScore - 35);
  }

  if (topScore >= 60 && bestCategory !== 'clean') {
    return { flagged: true, category: bestCategory, score: topScore, label: bestLabel };
  }
  return { flagged: false, category: 'clean', score: topScore, label: '' };
}

const receivedAnalysisCache = new Map<string, HarassmentAnalysisResult>();
const receivedAnalysisInflight = new Map<string, Promise<HarassmentAnalysisResult | null>>();

export async function analyzeReceivedMessageWithAi(params: {
  messageId: string;
  chatId?: string;
  text: string;
  recentMessages?: Array<{ sender: string; text: string }>;
}): Promise<HarassmentAnalysisResult | null> {
  const clean = params.text.trim();
  if (!clean || clean.length < 4) return null;
  if (!isAiHarassmentShieldEnabled()) return null;

  const key = params.messageId || `${params.chatId || ''}:${clean.toLowerCase().slice(0, 80)}`;
  const cached = receivedAnalysisCache.get(key);
  if (cached) return cached;

  const inflight = receivedAnalysisInflight.get(key);
  if (inflight) return inflight;

  const reqPromise = (async (): Promise<HarassmentAnalysisResult | null> => {
    try {
      const res = await apiFetch('/api/ai360/harassment/analyze', {
        method: 'POST',
        withAuth: true,
        body: JSON.stringify({
          chatId: params.chatId,
          messageId: params.messageId,
          text: clean.slice(0, 2000),
          recentMessages: params.recentMessages,
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { ok?: boolean } & HarassmentAnalysisResult;
      if (!data.ok) return null;
      if (receivedAnalysisCache.size >= 300) {
        const oldest = receivedAnalysisCache.keys().next().value;
        if (oldest) receivedAnalysisCache.delete(oldest);
      }
      receivedAnalysisCache.set(key, data);
      return data;
    } catch {
      return null;
    } finally {
      receivedAnalysisInflight.delete(key);
    }
  })();

  receivedAnalysisInflight.set(key, reqPromise);
  return reqPromise;
}

export async function checkMessageSafetyPreSend(params: {
  chatId: string;
  text: string;
  clientMsgId?: string;
  recentMessages?: Array<{ sender: string; text: string }>;
}): Promise<MessageGuardResult | null> {
  if (!params.text.trim()) return null;
  const hasUrl = /(?:https?:\/\/|www\.)/i.test(params.text);
  const shieldEnabled = isAiHarassmentShieldEnabled();
  try {
    const res = await apiFetch('/api/ai360/guard/check-message', {
      method: 'POST',
      withAuth: true,
      body: JSON.stringify({
        chatId: params.chatId,
        text: params.text,
        clientMsgId: params.clientMsgId,
        followRedirects: hasUrl,
        skipAntiHarassment: !shieldEnabled,
        recentMessages: params.recentMessages,
      }),
    });
    if (!res.ok) {
      // Never auto-block with offline keyword guesses when the real AI backend returns an error
      return null;
    }
    const data = (await res.json()) as MessageGuardResult;
    return data.ok ? data : null;
  } catch {
    // Keep normal messaging fast and smooth if backend is temporarily unreachable;
    // do not silently fake AI verdicts or auto-punish offline users.
    return null;
  }
}

export async function scanLinkSafety(urlOrText: string): Promise<LinkScanResult[]> {
  const res = await apiFetch('/api/ai360/link-guard/scan', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ url: urlOrText }),
  });
  const data = (await res.json()) as { ok?: boolean; scans?: LinkScanResult[]; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to scan link.');
  }
  return data.scans || [];
}

export async function summarizeAuthorizedChat(messages: Array<{ sender: string; text: string }>): Promise<{
  summary: string;
  keyPoints: string[];
  questions: string[];
  sharedLinks: string[];
  mode: string;
}> {
  const res = await apiFetch('/api/ai360/chat-summary', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ messages }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    summary: string;
    keyPoints: string[];
    questions: string[];
    sharedLinks: string[];
    mode: string;
    error?: string;
  };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Unable to summarize chat.');
  return data;
}

export async function fetchUserSafetyOverview(): Promise<UserSafetyOverview> {
  const res = await apiFetch('/api/ai360/user/safety', { method: 'GET', withAuth: true });
  const data = (await res.json()) as UserSafetyOverview & { error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Unable to load AI safety overview.');
  return data;
}

export async function submitUserSafetyReport(params: {
  targetUid?: string;
  chatId?: string;
  category: 'harassment' | 'scam' | 'spam' | 'phishing_link' | 'fake_account' | 'other';
  details: string;
  evidenceExcerpt?: string;
}): Promise<void> {
  const res = await apiFetch('/api/ai360/user/report', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to submit report.');
}

export async function submitUserAppeal(params: {
  referenceId: string;
  referenceType: 'warning' | 'restriction' | 'link_block' | 'incident';
  reason: string;
}): Promise<void> {
  const res = await apiFetch('/api/ai360/user/appeal', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to submit appeal.');
}

export async function fetchAdminAi360Overview(): Promise<AdminAi360Overview> {
  const res = await apiFetch('/api/admin/ai360/overview', { method: 'GET', withAuth: true });
  const data = (await res.json()) as AdminAi360Overview & { error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Unable to load AI 360 admin overview.');
  return data;
}

export async function updateAdminAi360Config(patch: Partial<Ai360SystemConfig>): Promise<Ai360SystemConfig> {
  const res = await apiFetch('/api/admin/ai360/config', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(patch),
  });
  const data = (await res.json()) as { ok?: boolean; config?: Ai360SystemConfig; error?: string };
  if (!res.ok || !data.ok || !data.config) throw new Error(data.error || 'Failed to update AI 360 config.');
  return data.config;
}

export async function updateAdminAi360Domain(params: {
  list: 'trusted' | 'blocked';
  action: 'add' | 'remove';
  domain: string;
}): Promise<{ trustedDomains: string[]; blockedDomains: string[] }> {
  const res = await apiFetch('/api/admin/ai360/domains', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    trustedDomains?: string[];
    blockedDomains?: string[];
    error?: string;
  };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to update domain list.');
  return {
    trustedDomains: data.trustedDomains || [],
    blockedDomains: data.blockedDomains || [],
  };
}

export async function resolveAdminAi360Incident(params: {
  id: string;
  decision: 'confirm' | 'dismiss' | 'resolve';
  note?: string;
}): Promise<void> {
  const res = await apiFetch(`/api/admin/ai360/incidents/${encodeURIComponent(params.id)}/action`, {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ decision: params.decision, note: params.note }),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to update incident.');
}

export async function fetchMySuspensionStatus(): Promise<UserSuspensionStatus | null> {
  try {
    const res = await apiFetch('/api/ai360/user/suspension-status', {
      method: 'GET',
      withAuth: true,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as UserSuspensionStatus;
    return data.ok ? data : null;
  } catch {
    return null;
  }
}

export async function addAdminBannedSmsRules(params: {
  phrases: string;
  matchMode: 'contains' | 'exact';
  action: 'temp_suspend' | 'permanent_suspend';
  durationMinutes: number;
  severity: 'medium' | 'high' | 'critical';
  note?: string;
  allowAppeal?: boolean;
}): Promise<{ added: BannedSmsRule[]; bannedSmsRules: BannedSmsRule[] }> {
  const res = await apiFetch('/api/admin/ai360/banned-phrases', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    added?: BannedSmsRule[];
    bannedSmsRules?: BannedSmsRule[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to add banned SMS rule(s).');
  }
  return {
    added: data.added || [],
    bannedSmsRules: data.bannedSmsRules || [],
  };
}

export async function deleteAdminBannedSmsRule(id: string): Promise<BannedSmsRule[]> {
  const res = await apiFetch(`/api/admin/ai360/banned-phrases/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    withAuth: true,
  });
  const data = (await res.json()) as {
    ok?: boolean;
    bannedSmsRules?: BannedSmsRule[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to delete banned SMS rule.');
  }
  return data.bannedSmsRules || [];
}

export async function updateAdminAi360Restriction(params: {
  uid: string;
  permanent?: boolean;
  allowAppeal?: boolean;
  durationMinutes?: number;
  reason?: string;
  active?: boolean;
}): Promise<void> {
  const { uid, ...rest } = params;
  const res = await apiFetch(`/api/admin/ai360/restrictions/${encodeURIComponent(uid)}/update`, {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(rest),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to update suspension.');
}

export async function clearAdminAi360Restriction(uid: string, reason?: string): Promise<void> {
  const res = await apiFetch(`/api/admin/ai360/restrictions/${encodeURIComponent(uid)}/clear`, {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ reason }),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to clear restriction.');
}

export async function resolveAdminAi360Appeal(params: {
  id: string;
  decision: 'approved' | 'rejected' | 'permanent_ban';
  note?: string;
}): Promise<void> {
  const res = await apiFetch(`/api/admin/ai360/appeals/${encodeURIComponent(params.id)}/resolve`, {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ decision: params.decision, note: params.note }),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to resolve appeal.');
}

export async function evaluateAdminAccountRisk(uid: string): Promise<{
  uid: string;
  riskScore: number;
  level: string;
  recommendation: string;
  indicators: string[];
}> {
  const res = await apiFetch('/api/admin/ai360/account-risk', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ uid }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    evaluation?: {
      uid: string;
      riskScore: number;
      level: string;
      recommendation: string;
      indicators: string[];
    };
    error?: string;
  };
  if (!res.ok || !data.ok || !data.evaluation) throw new Error(data.error || 'Risk evaluation failed.');
  return data.evaluation;
}

export async function setAdminAi360EmergencyShutdown(enabled: boolean): Promise<boolean> {
  const res = await apiFetch('/api/admin/ai360/emergency-shutdown', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ enabled }),
  });
  const data = (await res.json()) as { ok?: boolean; emergencyAiShutdown?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Emergency shutdown update failed.');
  return Boolean(data.emergencyAiShutdown);
}

export async function askAdminAi360Assistant(prompt: string): Promise<{
  mode: string;
  reply: string;
}> {
  const res = await apiFetch('/api/admin/ai360/assistant', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ prompt }),
  });
  const data = (await res.json()) as { ok?: boolean; mode?: string; reply?: string; error?: string };
  if (!res.ok || !data.ok || !data.reply) throw new Error(data.error || 'Assistant unavailable.');
  return { mode: data.mode || 'deterministic_summary', reply: data.reply };
}

export async function resolveAdminAi360Report(params: {
  id: string;
  status: 'reviewing' | 'resolved' | 'dismissed';
  note?: string;
}): Promise<void> {
  const res = await apiFetch(`/api/admin/ai360/reports/${encodeURIComponent(params.id)}/action`, {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ status: params.status, note: params.note }),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to update report.');
}

export async function issueAdminUserWarning(params: {
  uid: string;
  category?: string;
  reason: string;
  messagePreview?: string;
}): Promise<void> {
  const res = await apiFetch('/api/admin/ai360/warnings/issue', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to issue warning.');
}

export async function dismissAdminUserWarning(id: string): Promise<void> {
  const res = await apiFetch(`/api/admin/ai360/warnings/${encodeURIComponent(id)}/dismiss`, {
    method: 'POST',
    withAuth: true,
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to dismiss warning.');
}

export async function runAdminHarassmentAiTest(params: {
  text: string;
  contextText?: string;
  sensitivity?: Ai360Sensitivity;
  priorViolationCount?: number;
}): Promise<HarassmentAnalysisResult> {
  const res = await apiFetch('/api/admin/ai360/harassment/test', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { ok?: boolean; result?: HarassmentAnalysisResult; error?: string };
  if (!res.ok || !data.ok || !data.result) {
    throw new Error(data.error || 'Harassment AI test request failed.');
  }
  return data.result;
}

export async function clearAdminAiErrorLogs(): Promise<number> {
  const res = await apiFetch('/api/admin/ai360/errors/clear', {
    method: 'POST',
    withAuth: true,
  });
  const data = (await res.json()) as { ok?: boolean; cleared?: number; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to clear error logs.');
  return data.cleared ?? 0;
}

const LOCAL_SUSPENDED_KEY = 'nexus_local_suspended_v1';
let localSuspendedMemory = false;

export function setLocalAccountSuspended(suspended: boolean): void {
  localSuspendedMemory = Boolean(suspended);
  if (typeof window === 'undefined') return;
  try {
    if (suspended) {
      window.localStorage.setItem(LOCAL_SUSPENDED_KEY, '1');
    } else {
      window.localStorage.removeItem(LOCAL_SUSPENDED_KEY);
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function isLocalAccountSuspended(): boolean {
  if (localSuspendedMemory) return true;
  if (typeof window === 'undefined') return false;
  try {
    const val = window.localStorage.getItem(LOCAL_SUSPENDED_KEY) === '1';
    localSuspendedMemory = val;
    return val;
  } catch {
    return false;
  }
}

export async function fetchMySupportChat(): Promise<SuspensionSupportMessage[]> {
  const res = await apiFetch('/api/ai360/user/support-chat', {
    method: 'GET',
    withAuth: true,
  });
  const data = (await res.json()) as {
    ok?: boolean;
    messages?: SuspensionSupportMessage[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not load Admin chat.');
  }
  return Array.isArray(data.messages) ? data.messages : [];
}

export async function sendMySupportChatMessage(text: string): Promise<SuspensionSupportMessage[]> {
  const res = await apiFetch('/api/ai360/user/support-chat', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ text: text.trim().slice(0, 600) }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    messages?: SuspensionSupportMessage[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to send message to Admin.');
  }
  return Array.isArray(data.messages) ? data.messages : [];
}

export async function fetchAdminSupportChats(): Promise<AdminSupportChatThread[]> {
  const res = await apiFetch('/api/admin/ai360/support-chats', {
    method: 'GET',
    withAuth: true,
  });
  const data = (await res.json()) as {
    ok?: boolean;
    threads?: AdminSupportChatThread[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not load user support chats.');
  }
  return Array.isArray(data.threads) ? data.threads : [];
}

export async function replyAdminSupportChat(
  uid: string,
  text: string
): Promise<SuspensionSupportMessage[]> {
  const res = await apiFetch(`/api/admin/ai360/support-chats/${encodeURIComponent(uid)}/reply`, {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ text: text.trim().slice(0, 600) }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    messages?: SuspensionSupportMessage[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to send Admin reply.');
  }
  return Array.isArray(data.messages) ? data.messages : [];
}

export async function manualAdminSuspendUser(params: {
  uid: string;
  userEmail?: string;
  permanent?: boolean;
  durationHours?: number;
  reason?: string;
  offendingMessage?: string;
  allowAppeal?: boolean;
}): Promise<UserSuspensionRestriction> {
  const res = await apiFetch('/api/admin/ai360/restrictions/manual', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    restriction?: UserSuspensionRestriction;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.restriction) {
    throw new Error(data.error || 'Failed to suspend user.');
  }
  return data.restriction;
}


