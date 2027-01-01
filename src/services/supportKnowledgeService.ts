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
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { apiFetch, parseApiJson } from './apiClient';
import {
  AdminAiControlAction,
  AdminVisibilityConfig,
  AiAssistantPersonality,
  AiSupportAssistantConfig,
  AppBrandingConfig,
  AppInfoConfig,
  DEFAULT_ADMIN_VISIBILITY_CONFIG,
  DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG,
  DiscoverModuleConfig,
  FeatureFlagsConfig,
  KnowledgeBaseArticle,
  KnowledgeBaseCategory,
  SupportConversationDoc,
  SupportMessageRecord,
  SupportRequestPriority,
  SupportRequestRecord,
  SupportRequestStatus,
  SystemConfig,
  UserAdminVisibilityRule,
} from '../types';
import {
  isPrimarySuperAdminEmail,
  PRIMARY_SUPER_ADMIN_EMAIL,
} from './firebaseUserService';

export const SUPPORT_AI_CONTACT_ID = 'nexus_ai_support_assistant';

export const KNOWLEDGE_CATEGORY_META: Record<
  KnowledgeBaseCategory,
  { label: string; description: string }
> = {
  messaging: {
    label: 'Messaging System',
    description: '1:1 & group chats, large emojis, replies, reactions, voice/file sharing, and stories.',
  },
  discover: {
    label: 'Discover',
    description: 'Vertical video reels, Spotify music connection, creators, likes, and notifications.',
  },
  ai_features: {
    label: 'AI Features',
    description: 'NEXUS AI PRO chat assistant, NEXUS AI SUPPORT, image understanding, and safety limits.',
  },
  user_profiles: {
    label: 'User Profiles',
    description: 'Profile photos, display names, usernames (@handles), bios, stories, and public modals.',
  },
  privacy: {
    label: 'Privacy Settings',
    description: 'Last seen, online status, read receipts, story privacy, and blocking controls.',
  },
  security: {
    label: 'Security Features',
    description: 'Passkeys (WebAuthn), two-step verification, active devices, and end-to-end safety.',
  },
  notifications: {
    label: 'Notifications',
    description: 'Push notifications, FCM browser/PWA alerts, muted chats, and sound/badge settings.',
  },
  app_updates: {
    label: 'App Updates',
    description: 'Checking versions, mandatory vs optional updates, release notes, and About App info.',
  },
  account: {
    label: 'Account Management',
    description: 'Sign-in, email verification, data export, multi-device sync, and account recovery.',
  },
  help_articles: {
    label: 'Admin-Managed Help Articles',
    description: 'Custom announcements, FAQs, troubleshooting playbooks, and policy guides.',
  },
};

export interface SuperAdminDirectoryUser {
  uid: string;
  name: string;
  username: string;
  email: string;
  avatar: string;
  avatarColor?: string;
  status: string;
  online: boolean;
}

export interface MyAdminVisibilityAccess {
  config: AdminVisibilityConfig;
  adminProfileVisible: boolean;
  adminChatVisible: boolean;
  isSuperAdmin: boolean;
}

function sanitizeId(raw: string, fallbackPrefix = 'kb'): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  return clean || `${fallbackPrefix}_${Date.now().toString(36)}`;
}

// ============================================================
// SUPER ADMIN VISIBILITY CONFIG & PER-USER GMAIL RULES
// ============================================================

function normalizeSuperAdminUids(
  existingUids: unknown,
  ...extraUids: Array<string | string[] | undefined | null>
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const pushUid = (candidate: unknown) => {
    if (typeof candidate !== 'string') return;
    const clean = candidate.trim().slice(0, 128);
    if (!clean || seen.has(clean) || result.length >= 10) return;
    seen.add(clean);
    result.push(clean);
  };
  if (Array.isArray(existingUids)) {
    for (const item of existingUids) {
      pushUid(item);
    }
  }
  for (const extra of extraUids) {
    if (Array.isArray(extra)) {
      for (const item of extra) {
        pushUid(item);
      }
    } else {
      pushUid(extra);
    }
  }
  return result;
}

export function subscribeAdminVisibilityConfig(
  onData: (cfg: AdminVisibilityConfig) => void
): () => void {
  const ref = doc(db, 'app_config', 'admin_visibility');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_ADMIN_VISIBILITY_CONFIG });
        return;
      }
      const d = snap.data() as Partial<AdminVisibilityConfig>;
      const superAdminUid = typeof d.superAdminUid === 'string' ? d.superAdminUid.trim() : '';
      const superAdminUids = normalizeSuperAdminUids(d.superAdminUids, superAdminUid);
      const officialTitleRaw = typeof d.officialTitle === 'string' ? d.officialTitle.trim() : '';
      onData({
        superAdminUid,
        superAdminUids,
        superAdminEmail:
          typeof d.superAdminEmail === 'string' && d.superAdminEmail
            ? d.superAdminEmail
            : PRIMARY_SUPER_ADMIN_EMAIL,
        superAdminDisplayName:
          typeof d.superAdminDisplayName === 'string' && d.superAdminDisplayName
            ? d.superAdminDisplayName
            : DEFAULT_ADMIN_VISIBILITY_CONFIG.superAdminDisplayName,
        superAdminBio:
          typeof d.superAdminBio === 'string'
            ? d.superAdminBio
            : DEFAULT_ADMIN_VISIBILITY_CONFIG.superAdminBio,
        superAdminBadge:
          typeof d.superAdminBadge === 'string' && d.superAdminBadge
            ? d.superAdminBadge
            : 'SUPER ADMIN',
        officialBadgeEnabled: d.officialBadgeEnabled !== false,
        officialTitle:
          officialTitleRaw.slice(0, 50) ||
          DEFAULT_ADMIN_VISIBILITY_CONFIG.officialTitle ||
          'OFFICIAL NEXUS ADMIN',
        defaultAdminProfileVisible: d.defaultAdminProfileVisible !== false,
        defaultAdminChatVisible: d.defaultAdminChatVisible === true,
        updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : 0,
        updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : '',
      });
    },
    () => {
      onData({ ...DEFAULT_ADMIN_VISIBILITY_CONFIG });
    }
  );
}

export async function ensureSuperAdminVisibilityBootstrapped(params: {
  uid: string;
  email: string;
  displayName?: string;
}): Promise<void> {
  if (!isPrimarySuperAdminEmail(params.email) || !auth.currentUser?.emailVerified) {
    return;
  }
  const ref = doc(db, 'app_config', 'admin_visibility');
  const snap = await getDoc(ref);
  const existing = snap.exists() ? (snap.data() as Partial<AdminVisibilityConfig>) : null;
  const existingUids = normalizeSuperAdminUids(existing?.superAdminUids, existing?.superAdminUid);
  const hasCurrentUidInList = existingUids.includes(params.uid);
  const hasOfficialFields =
    typeof existing?.officialBadgeEnabled === 'boolean' &&
    typeof existing?.officialTitle === 'string' &&
    existing.officialTitle.trim().length > 0;

  if (existing && existing.superAdminUid === params.uid && hasCurrentUidInList && hasOfficialFields) {
    return;
  }

  const nextUids = normalizeSuperAdminUids(existingUids, params.uid);
  const resolvedEmail = (auth.currentUser.email || params.email || PRIMARY_SUPER_ADMIN_EMAIL)
    .trim()
    .toLowerCase();
  const now = Date.now();
  await setDoc(ref, {
    superAdminUid: (existing?.superAdminUid || params.uid).slice(0, 128),
    superAdminUids: nextUids,
    superAdminEmail: (existing?.superAdminEmail || resolvedEmail).slice(0, 120),
    superAdminDisplayName: (
      existing?.superAdminDisplayName ||
      params.displayName ||
      'Super Admin'
    )
      .trim()
      .slice(0, 80),
    superAdminBio: (
      existing?.superAdminBio || DEFAULT_ADMIN_VISIBILITY_CONFIG.superAdminBio
    )
      .trim()
      .slice(0, 240),
    superAdminBadge: (existing?.superAdminBadge || 'SUPER ADMIN').trim().slice(0, 40),
    officialBadgeEnabled: existing ? existing.officialBadgeEnabled !== false : true,
    officialTitle: (
      existing?.officialTitle ||
      DEFAULT_ADMIN_VISIBILITY_CONFIG.officialTitle ||
      'OFFICIAL NEXUS ADMIN'
    )
      .trim()
      .slice(0, 50),
    defaultAdminProfileVisible: existing ? existing.defaultAdminProfileVisible !== false : true,
    defaultAdminChatVisible: existing ? existing.defaultAdminChatVisible === true : false,
    updatedAtMs: now,
    updatedByUid: params.uid.slice(0, 128),
    updatedAt: serverTimestamp(),
  });
}

export async function saveAdminVisibilityConfig(
  next: Omit<AdminVisibilityConfig, 'updatedAtMs' | 'updatedByUid' | 'superAdminEmail'> & {
    syncPublicProfile?: boolean;
  }
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isPrimarySuperAdminEmail(user.email) || !user.emailVerified) {
    throw new Error('Only a verified primary Super Admin can modify Super Admin visibility settings.');
  }
  const resolvedEmail = (user.email || PRIMARY_SUPER_ADMIN_EMAIL).trim().toLowerCase();
  const ref = doc(db, 'app_config', 'admin_visibility');
  const existingSnap = await getDoc(ref);
  const existing = existingSnap.exists()
    ? (existingSnap.data() as Partial<AdminVisibilityConfig>)
    : null;
  const superAdminUid = (next.superAdminUid || existing?.superAdminUid || user.uid).slice(0, 128);
  const superAdminUids = normalizeSuperAdminUids(
    next.superAdminUids,
    existing?.superAdminUids,
    superAdminUid,
    user.uid
  );
  const cleanDisplayName = (next.superAdminDisplayName || 'Super Admin').trim().slice(0, 80);
  const cleanBio = (next.superAdminBio || '').trim().slice(0, 240);
  const cleanBadge = (next.superAdminBadge || 'SUPER ADMIN').trim().slice(0, 40);
  const cleanOfficialTitle = (
    next.officialTitle ||
    DEFAULT_ADMIN_VISIBILITY_CONFIG.officialTitle ||
    'OFFICIAL NEXUS ADMIN'
  )
    .trim()
    .slice(0, 50);

  await setDoc(ref, {
    superAdminUid,
    superAdminUids,
    superAdminEmail: resolvedEmail.slice(0, 120),
    superAdminDisplayName: cleanDisplayName,
    superAdminBio: cleanBio,
    superAdminBadge: cleanBadge,
    officialBadgeEnabled: next.officialBadgeEnabled !== false,
    officialTitle: cleanOfficialTitle,
    defaultAdminProfileVisible: Boolean(next.defaultAdminProfileVisible),
    defaultAdminChatVisible: Boolean(next.defaultAdminChatVisible),
    updatedAtMs: Date.now(),
    updatedByUid: user.uid.slice(0, 128),
    updatedAt: serverTimestamp(),
  });

  if (next.syncPublicProfile && cleanDisplayName.length >= 2) {
    const userRef = doc(db, 'users', user.uid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      await updateDoc(userRef, {
        fullName: cleanDisplayName.slice(0, 60),
        about: cleanBio.slice(0, 160),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    const discoverRef = doc(db, 'discover_profiles', user.uid);
    const discoverSnap = await getDoc(discoverRef);
    if (discoverSnap.exists()) {
      await updateDoc(discoverRef, {
        fullName: cleanDisplayName.slice(0, 60),
        about: cleanBio.slice(0, 220),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }
}

export function subscribeAllUserVisibilityRules(
  onData: (rules: Record<string, UserAdminVisibilityRule>) => void
): () => void {
  return onSnapshot(
    collection(db, 'admin_visibility_users'),
    (snap) => {
      const map: Record<string, UserAdminVisibilityRule> = {};
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Partial<UserAdminVisibilityRule>;
        if (!d.uid) return;
        map[d.uid] = {
          uid: d.uid,
          email: typeof d.email === 'string' ? d.email : '',
          displayName: typeof d.displayName === 'string' ? d.displayName : '',
          adminProfileVisible: d.adminProfileVisible !== false,
          adminChatVisible: d.adminChatVisible === true,
          updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : 0,
          updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : '',
        };
      });
      onData(map);
    },
    () => {
      onData({});
    }
  );
}

export function subscribeMyAdminVisibilityAccess(
  uid: string,
  userEmail: string | null | undefined,
  onData: (access: MyAdminVisibilityAccess) => void
): () => void {
  const isSuper = isPrimarySuperAdminEmail(userEmail) && Boolean(auth.currentUser?.emailVerified);
  let latestConfig: AdminVisibilityConfig = { ...DEFAULT_ADMIN_VISIBILITY_CONFIG };
  let latestUserRule: UserAdminVisibilityRule | null = null;

  const emit = () => {
    if (isSuper) {
      onData({
        config: latestConfig,
        adminProfileVisible: true,
        adminChatVisible: true,
        isSuperAdmin: true,
      });
      return;
    }
    onData({
      config: latestConfig,
      adminProfileVisible: latestUserRule
        ? latestUserRule.adminProfileVisible
        : latestConfig.defaultAdminProfileVisible,
      adminChatVisible: latestUserRule
        ? latestUserRule.adminChatVisible
        : latestConfig.defaultAdminChatVisible,
      isSuperAdmin: false,
    });
  };

  const unsubConfig = subscribeAdminVisibilityConfig((cfg) => {
    latestConfig = cfg;
    emit();
  });

  const unsubRule = onSnapshot(
    doc(db, 'admin_visibility_users', uid),
    (snap) => {
      if (!snap.exists()) {
        latestUserRule = null;
      } else {
        const d = snap.data() as Partial<UserAdminVisibilityRule>;
        latestUserRule = {
          uid,
          email: typeof d.email === 'string' ? d.email : '',
          displayName: typeof d.displayName === 'string' ? d.displayName : '',
          adminProfileVisible: d.adminProfileVisible !== false,
          adminChatVisible: d.adminChatVisible === true,
          updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : 0,
          updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : '',
        };
      }
      emit();
    },
    () => {
      latestUserRule = null;
      emit();
    }
  );

  return () => {
    unsubConfig();
    unsubRule();
  };
}

export async function setUserVisibilityRule(params: {
  targetUid: string;
  email: string;
  displayName: string;
  adminProfileVisible: boolean;
  adminChatVisible: boolean;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isPrimarySuperAdminEmail(user.email) || !user.emailVerified) {
    throw new Error('Only a verified primary Super Admin can configure per-user Admin visibility.');
  }
  const ref = doc(db, 'admin_visibility_users', params.targetUid);
  await setDoc(ref, {
    uid: params.targetUid.slice(0, 128),
    email: params.email.trim().toLowerCase().slice(0, 120),
    displayName: (params.displayName || 'User').trim().slice(0, 80),
    adminProfileVisible: Boolean(params.adminProfileVisible),
    adminChatVisible: Boolean(params.adminChatVisible),
    updatedAtMs: Date.now(),
    updatedByUid: user.uid.slice(0, 128),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteUserVisibilityRule(targetUid: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isPrimarySuperAdminEmail(user.email) || !user.emailVerified) {
    throw new Error('Only a verified primary Super Admin can remove custom visibility rules.');
  }
  await deleteDoc(doc(db, 'admin_visibility_users', targetUid));
}

export async function fetchRegisteredUsersWithGmailForSuperAdmin(
  maxUsers = 150
): Promise<SuperAdminDirectoryUser[]> {
  const current = auth.currentUser;
  if (!current || !isPrimarySuperAdminEmail(current.email) || !current.emailVerified) {
    throw new Error('Only a verified primary Super Admin can search private Gmail directory records.');
  }
  const usersSnap = await getDocs(query(collection(db, 'users'), limit(maxUsers)));
  const rows = await Promise.all(
    usersSnap.docs.map(async (uDoc) => {
      const data = uDoc.data() as Record<string, unknown>;
      const privSnap = await getDoc(doc(db, 'users', uDoc.id, 'private', 'info')).catch(() => null);
      const priv = privSnap?.exists() ? (privSnap.data() as Record<string, unknown>) : {};
      const resolvedName =
        (typeof data.fullName === 'string' && data.fullName.trim()) ||
        (typeof data.name === 'string' && data.name.trim()) ||
        'App User';
      const resolvedAvatar =
        (typeof data.avatarUrl === 'string' && data.avatarUrl.trim()) ||
        (typeof data.avatar === 'string' && data.avatar.trim()) ||
        '';
      return {
        uid: uDoc.id,
        name: resolvedName,
        username: typeof data.username === 'string' ? data.username : '',
        email: typeof priv.email === 'string' ? priv.email.trim().toLowerCase() : '',
        avatar: resolvedAvatar,
        avatarColor: typeof data.avatarColor === 'string' ? data.avatarColor : '#00A884',
        status: typeof data.status === 'string' ? data.status : 'active',
        online: Boolean(data.online),
      };
    })
  );
  return rows.sort((a, b) => (a.email || a.name).localeCompare(b.email || b.name));
}

// ============================================================
// AI SUPPORT CONFIG & KNOWLEDGE BASE
// ============================================================

export function subscribeAiSupportConfig(
  onData: (cfg: AiSupportAssistantConfig) => void
): () => void {
  const ref = doc(db, 'app_config', 'ai_support_config');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG });
        return;
      }
      const d = snap.data() as Partial<AiSupportAssistantConfig>;
      onData({
        aiSupportEnabled: d.aiSupportEnabled !== false,
        autoReplyEnabled: d.autoReplyEnabled !== false,
        assistantName:
          typeof d.assistantName === 'string' && d.assistantName.trim()
            ? d.assistantName.trim()
            : DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG.assistantName,
        assistantBadge:
          typeof d.assistantBadge === 'string' && d.assistantBadge.trim()
            ? d.assistantBadge.trim()
            : DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG.assistantBadge,
        welcomeMessage:
          typeof d.welcomeMessage === 'string' && d.welcomeMessage.trim()
            ? d.welcomeMessage.trim()
            : DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG.welcomeMessage,
        escalationEnabled: d.escalationEnabled !== false,
        aiPersonality:
          d.aiPersonality === 'funny' || d.aiPersonality === 'friendly'
            ? d.aiPersonality
            : 'professional',
        updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : 0,
        updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : '',
      });
    },
    () => {
      onData({ ...DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG });
    }
  );
}

export async function saveAiSupportConfig(
  next: Omit<AiSupportAssistantConfig, 'updatedAtMs' | 'updatedByUid'>
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin authentication required.');
  await setDoc(doc(db, 'app_config', 'ai_support_config'), {
    aiSupportEnabled: Boolean(next.aiSupportEnabled),
    autoReplyEnabled: Boolean(next.autoReplyEnabled),
    assistantName: (next.assistantName || 'NEXUS AI SUPPORT').trim().slice(0, 60),
    assistantBadge: (next.assistantBadge || 'Verified AI Assistant').trim().slice(0, 60),
    welcomeMessage: (next.welcomeMessage || DEFAULT_AI_SUPPORT_ASSISTANT_CONFIG.welcomeMessage)
      .trim()
      .slice(0, 800),
    escalationEnabled: Boolean(next.escalationEnabled),
    aiPersonality:
      next.aiPersonality === 'funny' || next.aiPersonality === 'friendly'
        ? next.aiPersonality
        : 'professional',
    updatedAtMs: Date.now(),
    updatedByUid: user.uid.slice(0, 128),
    updatedAt: serverTimestamp(),
  });
}

export function subscribeKnowledgeBase(
  isAdminMode: boolean,
  onData: (articles: KnowledgeBaseArticle[]) => void
): () => void {
  const colRef = collection(db, 'app_knowledge_base');
  const q = isAdminMode
    ? query(colRef, limit(120))
    : query(colRef, where('published', '==', true), limit(80));

  return onSnapshot(
    q,
    (snap) => {
      const items: KnowledgeBaseArticle[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Partial<KnowledgeBaseArticle>;
        items.push({
          id: d.id || docSnap.id,
          category: (d.category as KnowledgeBaseCategory) || 'help_articles',
          title: typeof d.title === 'string' ? d.title : '',
          summary: typeof d.summary === 'string' ? d.summary : '',
          content: typeof d.content === 'string' ? d.content : '',
          keywords: Array.isArray(d.keywords)
            ? d.keywords.map((k) => String(k)).slice(0, 30)
            : [],
          published: Boolean(d.published),
          autoSynced: Boolean(d.autoSynced),
          sourceKey: typeof d.sourceKey === 'string' ? d.sourceKey : '',
          createdAtMs: typeof d.createdAtMs === 'number' ? d.createdAtMs : 0,
          updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : 0,
          updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : '',
          updatedByEmail: typeof d.updatedByEmail === 'string' ? d.updatedByEmail : '',
        });
      });
      items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(items);
    },
    () => {
      onData([]);
    }
  );
}

export async function saveKnowledgeArticle(
  article: Omit<
    KnowledgeBaseArticle,
    'id' | 'createdAtMs' | 'updatedAtMs' | 'updatedByUid' | 'updatedByEmail'
  > & { id?: string; createdAtMs?: number }
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin authentication required.');
  const id = sanitizeId(article.id || article.title, 'kb');
  const ref = doc(db, 'app_knowledge_base', id);
  const existingSnap = await getDoc(ref).catch(() => null);
  const now = Date.now();
  const cleanKeywords = (article.keywords || [])
    .map((k) => k.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 30);

  if (existingSnap && existingSnap.exists()) {
    const existingData = existingSnap.data();
    await setDoc(ref, {
      id,
      category: article.category,
      title: article.title.trim().slice(0, 140),
      summary: (article.summary || '').trim().slice(0, 360),
      content: article.content.trim().slice(0, 6000),
      keywords: cleanKeywords,
      published: Boolean(article.published),
      autoSynced: Boolean(article.autoSynced),
      sourceKey: (article.sourceKey || '').trim().slice(0, 80),
      createdAtMs:
        typeof existingData.createdAtMs === 'number' ? existingData.createdAtMs : now,
      updatedAtMs: now,
      updatedByUid: user.uid.slice(0, 128),
      updatedByEmail: (user.email || '').slice(0, 120),
      createdAt: existingData.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      id,
      category: article.category,
      title: article.title.trim().slice(0, 140),
      summary: (article.summary || '').trim().slice(0, 360),
      content: article.content.trim().slice(0, 6000),
      keywords: cleanKeywords,
      published: Boolean(article.published),
      autoSynced: Boolean(article.autoSynced),
      sourceKey: (article.sourceKey || '').trim().slice(0, 80),
      createdAtMs: article.createdAtMs || now,
      updatedAtMs: now,
      updatedByUid: user.uid.slice(0, 128),
      updatedByEmail: (user.email || '').slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  return id;
}

export async function deleteKnowledgeArticle(articleId: string): Promise<void> {
  await deleteDoc(doc(db, 'app_knowledge_base', articleId));
}

export async function syncAppKnowledgeFromState(params: {
  systemConfig: SystemConfig;
  branding: AppBrandingConfig;
  featureFlags: FeatureFlagsConfig;
  discoverConfig: DiscoverModuleConfig;
  appInfo: AppInfoConfig;
}): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin authentication required.');

  const { systemConfig, branding, featureFlags, discoverConfig, appInfo } = params;
  const appName = branding.appName || appInfo.appName || 'NEXUS CHAT PRO';

  const baselineDocs: Array<{
    id: string;
    category: KnowledgeBaseCategory;
    sourceKey: string;
    title: string;
    summary: string;
    content: string;
    keywords: string[];
  }> = [
    {
      id: 'kb_auto_messaging',
      category: 'messaging',
      sourceKey: 'system:messaging',
      title: `${appName} Messaging, Emojis & Chat Stories`,
      summary: 'How 1:1 chats, group chats, large WhatsApp-style emojis, and Stories work.',
      content: `Messaging in ${appName}: Send real-time 1:1 and group messages, voice notes, images, and files. Sending 1 to 4 emojis alone renders large WhatsApp-style emojis, while mixed text+emojis use standard font size. Long-press or open message actions to react, reply, forward, edit, or delete. Stories posted by contacts appear directly inside your Chats list like Instagram/WhatsApp.`,
      keywords: ['chat', 'emoji', 'stories', 'reply', 'forward', 'group', 'voice'],
    },
    {
      id: 'kb_auto_discover',
      category: 'discover',
      sourceKey: 'system:discover',
      title: 'Discover Reels, Creators & Spotify Music',
      summary: 'Browse vertical videos, connect Spotify playback, and manage Discover alerts.',
      content: `Discover Tab status: ${discoverConfig.discoverEnabled ? 'Enabled' : 'Disabled'}. Video Uploads & Reels are ${
        discoverConfig.videoUploadEnabled ? 'Enabled' : 'Disabled'
      }; Music Tab is ${
        discoverConfig.musicEnabled ? 'Enabled' : 'Disabled'
      } (Spotify integration ${
        discoverConfig.spotifyEnabled ? 'Active' : 'Disabled'
      }). Open Discover from the main navigation bar to watch vertical clips, save/like reels, or link your Spotify account inside the Music tab.`,
      keywords: ['discover', 'videos', 'reels', 'spotify', 'music'],
    },
    {
      id: 'kb_auto_ai_features',
      category: 'ai_features',
      sourceKey: 'system:ai_features',
      title: 'NEXUS AI PRO & Smart Support Assistant',
      summary: 'Using NEXUS AI PRO in Chats and contacting NEXUS AI SUPPORT.',
      content: `NEXUS AI PRO is available right from your Chats list for everyday questions and image understanding—and you can delete its thread from your chat list anytime without affecting other chats. For technical troubleshooting or help when the Super Admin is offline, open NEXUS AI SUPPORT from Chats or Settings > Help.`,
      keywords: ['nexus ai pro', 'ai support', 'assistant', 'delete ai chat'],
    },
    {
      id: 'kb_auto_user_profiles',
      category: 'user_profiles',
      sourceKey: 'system:user_profiles',
      title: 'User Profiles, @Usernames & Contact Visibility',
      summary: 'Updating your avatar, display name, unique username, and bio.',
      content: `Open Settings > Profile to customize your photo, display name, @username, and bio. Your online/last-seen indicator follows your Privacy settings. When Super Admin visibility is restricted, direct Admin chat or profile viewing may be routed through NEXUS AI SUPPORT.`,
      keywords: ['profile', 'avatar', 'username', 'bio', 'admin visibility'],
    },
    {
      id: 'kb_auto_privacy',
      category: 'privacy',
      sourceKey: 'system:privacy',
      title: 'Privacy Controls, Read Receipts & Blocking',
      summary: 'Manage who sees your last seen, profile photo, and story updates.',
      content: `Go to Settings > Privacy to configure Last Seen & Online visibility, Profile Photo audience, Read Receipts (Currently globally ${
        featureFlags.chat.readReceipts.state === 'enabled' ? 'Available' : 'Restricted'
      }), Story audience, and Blocked Users list.`,
      keywords: ['privacy', 'read receipts', 'block', 'last seen', 'online'],
    },
    {
      id: 'kb_auto_security',
      category: 'security',
      sourceKey: 'system:security',
      title: 'Account Security, Passkeys & Verification',
      summary: 'Protect your account with Passkeys, PIN/2FA, and verified email.',
      content: `Open Settings > Account / Security to register biometric Passkeys (WebAuthn), verify your email address, and review active devices. Never share verification links or one-time codes with anyone, including support agents.`,
      keywords: ['security', 'passkey', '2fa', 'verification', 'devices'],
    },
    {
      id: 'kb_auto_notifications',
      category: 'notifications',
      sourceKey: 'system:notifications',
      title: 'Push Notifications & PWA Alerts',
      summary: 'Enable real-time FCM notifications on web and home-screen PWA.',
      content: `Push notifications are ${
        systemConfig.appUpdateConfig?.notificationsEnabled !== false ? 'Enabled' : 'Paused'
      }. Go to Settings > Notifications to enable push alerts for messages, Discover activity, and App Updates. Install ${appName} to your home screen as a PWA for background alerts even when the tab is closed.`,
      keywords: ['notifications', 'fcm', 'push', 'pwa', 'sound'],
    },
    {
      id: 'kb_auto_app_updates',
      category: 'app_updates',
      sourceKey: 'system:app_updates',
      title: `${appName} Updates & About App Information`,
      summary: `Current app version ${appInfo.appVersion} and how Firebase updates work.`,
      content: `Current published version: ${appInfo.appVersion} (Release Date: ${appInfo.releaseDate}). Open Settings > About App to inspect Developer Info, Release Notes, Privacy Policy, Terms & Conditions, and official website (${appInfo.officialWebsite}). The app checks Firebase automatically for optional or mandatory updates.`,
      keywords: ['updates', 'version', 'about app', 'release notes', 'changelog'],
    },
    {
      id: 'kb_auto_account',
      category: 'account',
      sourceKey: 'system:account',
      title: 'Account Management, Sign-In & Support Escalation',
      summary: 'Managing your Gmail login, session refresh, and human admin help.',
      content: `Your account authenticates securely via Firebase Auth. If you encounter account issues, sign-in errors, or moderation questions, message NEXUS AI SUPPORT or tap "Request Human Admin" inside the support chat to create a tracked ticket for the Super Admin.`,
      keywords: ['account', 'login', 'gmail', 'support ticket', 'human admin'],
    },
    {
      id: 'kb_auto_help_guide',
      category: 'help_articles',
      sourceKey: 'system:help_articles',
      title: `Quick Troubleshooting Guide for ${appName}`,
      summary: 'Common fixes for sync, Spotify, camera/mic permissions, and audio.',
      content: `1) Messages not syncing: Check internet connection and refresh once. 2) Push alerts missing: Verify browser Notification permission in Settings > Notifications. 3) Welcome voice plays once per launch as configured by Admin. 4) Need urgent help? Describe your problem to NEXUS AI SUPPORT and an Admin ticket will be created automatically.`,
      keywords: ['help', 'troubleshoot', 'fix', 'faq', 'welcome voice'],
    },
  ];

  let synced = 0;
  for (const item of baselineDocs) {
    await saveKnowledgeArticle({
      id: item.id,
      category: item.category,
      title: item.title,
      summary: item.summary,
      content: item.content,
      keywords: item.keywords,
      published: true,
      autoSynced: true,
      sourceKey: item.sourceKey,
    });
    synced += 1;
  }
  return synced;
}

// ============================================================
// SUPPORT CONVERSATIONS, MESSAGES & ESCALATION TICKETS
// ============================================================

export function subscribeSupportConversation(
  uid: string,
  onData: (conv: SupportConversationDoc | null) => void
): () => void {
  return onSnapshot(
    doc(db, 'support_conversations', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as SupportConversationDoc);
    },
    () => onData(null)
  );
}

export function subscribeSupportMessages(
  uid: string,
  onData: (messages: SupportMessageRecord[]) => void
): () => void {
  const q = query(
    collection(db, 'support_conversations', uid, 'messages'),
    where('uid', '==', uid),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: SupportMessageRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Partial<SupportMessageRecord>;
        list.push({
          id: d.id || docSnap.id,
          uid: d.uid || uid,
          senderRole:
            d.senderRole === 'admin' || d.senderRole === 'ai' ? d.senderRole : 'user',
          senderUid: d.senderUid || '',
          senderName: d.senderName || 'User',
          senderBadge: d.senderBadge || '',
          text: d.text || '',
          imageDataUrl: d.imageDataUrl || '',
          escalated: Boolean(d.escalated),
          requestId: d.requestId || '',
          createdAtMs: typeof d.createdAtMs === 'number' ? d.createdAtMs : 0,
        });
      });
      list.sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(list);
    },
    () => onData([])
  );
}

export function subscribeAllSupportConversations(
  onData: (convs: SupportConversationDoc[]) => void
): () => void {
  return onSnapshot(
    query(collection(db, 'support_conversations'), limit(120)),
    (snap) => {
      const list: SupportConversationDoc[] = [];
      snap.forEach((d) => {
        list.push(d.data() as SupportConversationDoc);
      });
      list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(list);
    },
    () => onData([])
  );
}

export function subscribeAllSupportRequests(
  onData: (reqs: SupportRequestRecord[]) => void
): () => void {
  return onSnapshot(
    query(collection(db, 'support_requests'), limit(120)),
    (snap) => {
      const list: SupportRequestRecord[] = [];
      snap.forEach((d) => {
        list.push(d.data() as SupportRequestRecord);
      });
      list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(list);
    },
    () => onData([])
  );
}

export function subscribeMySupportRequests(
  uid: string,
  onData: (reqs: SupportRequestRecord[]) => void
): () => void {
  return onSnapshot(
    query(collection(db, 'support_requests'), where('uid', '==', uid), limit(30)),
    (snap) => {
      const list: SupportRequestRecord[] = [];
      snap.forEach((d) => {
        list.push(d.data() as SupportRequestRecord);
      });
      list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(list);
    },
    () => onData([])
  );
}

async function upsertUserSupportConversation(params: {
  uid: string;
  userName: string;
  userHandle: string;
  userEmail: string;
  lastMessageText: string;
  lastSenderRole: 'user' | 'ai';
  status?: 'open' | 'escalated' | 'resolved';
  incrementUnreadAdmin?: boolean;
}): Promise<SupportConversationDoc> {
  const ref = doc(db, 'support_conversations', params.uid);
  const existing = await getDoc(ref).catch(() => null);
  const now = Date.now();
  const cleanPreview = params.lastMessageText.trim().slice(0, 480) || '[Attachment]';

  if (!existing || !existing.exists()) {
    const created: SupportConversationDoc = {
      uid: params.uid,
      userName: (params.userName || 'App User').trim().slice(0, 80),
      userHandle: (params.userHandle || '').trim().slice(0, 60),
      userEmail: (params.userEmail || '').trim().slice(0, 120),
      handlerMode: 'ai',
      activeAdminUid: '',
      activeAdminName: '',
      status: params.status || 'open',
      lastMessageText: cleanPreview,
      lastSenderRole: params.lastSenderRole,
      unreadForAdmin: params.incrementUnreadAdmin ? 1 : 0,
      unreadForUser: 0,
      createdAtMs: now,
      updatedAtMs: now,
    };
    await setDoc(ref, {
      ...created,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return created;
  }

  const prev = existing.data() as SupportConversationDoc;
  const nextStatus =
    params.status || (prev.status === 'resolved' ? 'open' : prev.status || 'open');
  const nextUnreadAdmin = params.incrementUnreadAdmin
    ? (prev.unreadForAdmin || 0) + 1
    : prev.unreadForAdmin || 0;

  await updateDoc(ref, {
    userName: (params.userName || prev.userName || 'App User').trim().slice(0, 80),
    userHandle: (params.userHandle || prev.userHandle || '').trim().slice(0, 60),
    userEmail: (params.userEmail || prev.userEmail || '').trim().slice(0, 120),
    status: nextStatus,
    lastMessageText: cleanPreview,
    lastSenderRole: params.lastSenderRole,
    unreadForAdmin: nextUnreadAdmin,
    unreadForUser: 0,
    updatedAtMs: now,
    updatedAt: serverTimestamp(),
  });

  return {
    ...prev,
    status: nextStatus,
    lastMessageText: cleanPreview,
    lastSenderRole: params.lastSenderRole,
    unreadForAdmin: nextUnreadAdmin,
    unreadForUser: 0,
    updatedAtMs: now,
  };
}

export async function createOrRefreshSupportTicket(params: {
  uid: string;
  userName: string;
  userEmail: string;
  subject: string;
  summary: string;
  reason: string;
  priority?: SupportRequestPriority;
  lastMessageText: string;
}): Promise<string> {
  const existingQ = query(
    collection(db, 'support_requests'),
    where('uid', '==', params.uid),
    limit(15)
  );
  const existingSnap = await getDocs(existingQ).catch(() => null);
  const openDoc = existingSnap?.docs.find((d) => {
    const st = (d.data() as SupportRequestRecord).status;
    return st === 'pending' || st === 'in_progress';
  });

  const now = Date.now();
  if (openDoc) {
    await updateDoc(openDoc.ref, {
      lastMessageText: params.lastMessageText.trim().slice(0, 480) || '[Support Update]',
      summary: params.summary.trim().slice(0, 1100),
      reason: params.reason.trim().slice(0, 380),
      priority: params.priority || 'normal',
      updatedAtMs: now,
      updatedAt: serverTimestamp(),
    });
    return openDoc.id;
  }

  const reqId = `sreq_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, 'support_requests', reqId), {
    id: reqId,
    uid: params.uid,
    userName: (params.userName || 'App User').trim().slice(0, 80),
    userEmail: (params.userEmail || '').trim().slice(0, 120),
    subject: (params.subject || 'Support Request').trim().slice(0, 140),
    summary: (params.summary || params.reason || '').trim().slice(0, 1100),
    reason: (params.reason || '').trim().slice(0, 380),
    priority: params.priority || 'normal',
    status: 'pending' as SupportRequestStatus,
    assignedAdminUid: '',
    lastMessageText: params.lastMessageText.trim().slice(0, 480) || '[Support Request]',
    createdAtMs: now,
    updatedAtMs: now,
    resolvedAtMs: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return reqId;
}

export interface SupportConversationMemoryState {
  uid: string;
  userName: string;
  summaryFacts: string[];
  lastTopic: string;
  preferredLanguage: string;
  platform: string;
  appVersion: string;
  turnCount: number;
  updatedAtMs: number;
}

export async function fetchMySupportMemory(): Promise<SupportConversationMemoryState | null> {
  try {
    const res = await apiFetch('/api/ai/support-memory', {
      method: 'GET',
      withAuth: true,
      json: false,
      timeoutMs: 12_000,
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { memory?: SupportConversationMemoryState };
    return payload.memory || null;
  } catch {
    return null;
  }
}

export async function clearMySupportMemory(): Promise<void> {
  await apiFetch('/api/ai/support-memory', {
    method: 'DELETE',
    withAuth: true,
    json: false,
    timeoutMs: 12_000,
  }).catch(() => {});
}

export async function saveSupportUserMessageOnly(params: {
  uid: string;
  userName: string;
  userHandle: string;
  userEmail: string;
  text: string;
  imageDataUrl?: string;
}): Promise<{ handlerMode: 'ai' | 'human_admin'; messageId: string }> {
  const cleanText = params.text.trim().slice(0, 6000);
  const cleanImg =
    params.imageDataUrl && params.imageDataUrl.length <= 340_000 ? params.imageDataUrl : '';
  if (!cleanText && !cleanImg) {
    throw new Error('Please enter a message or attach an image.');
  }

  const now = Date.now();
  const userMsgId = `smsg_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const userMsg: SupportMessageRecord = {
    id: userMsgId,
    uid: params.uid,
    senderRole: 'user',
    senderUid: params.uid,
    senderName: (params.userName || 'You').trim().slice(0, 80),
    senderBadge: '',
    text: cleanText,
    imageDataUrl: cleanImg,
    escalated: false,
    requestId: '',
    createdAtMs: now,
  };

  await setDoc(doc(db, 'support_conversations', params.uid, 'messages', userMsgId), {
    ...userMsg,
    createdAt: serverTimestamp(),
  });

  const convState = await upsertUserSupportConversation({
    uid: params.uid,
    userName: params.userName,
    userHandle: params.userHandle,
    userEmail: params.userEmail,
    lastMessageText: cleanText || '[Screenshot]',
    lastSenderRole: 'user',
    incrementUnreadAdmin: true,
  });

  return { handlerMode: convState.handlerMode, messageId: userMsgId };
}

export async function sendUserSupportMessage(params: {
  uid: string;
  userName: string;
  userHandle: string;
  userEmail: string;
  text: string;
  imageDataUrl?: string;
  history: SupportMessageRecord[];
  assistantConfig: AiSupportAssistantConfig;
  forceAi?: boolean;
  activeContext?: {
    appVersion?: string;
    platform?: string;
    userHandle?: string;
    openTickets?: Array<{ id?: string; subject?: string; status?: string }>;
  };
}): Promise<{
  aiReplied: boolean;
  escalated: boolean;
  requestId?: string;
  adminOnline?: boolean;
  notice?: string;
  memoryFacts?: string[];
  lastTopic?: string;
  rememberedTurns?: number;
  followUpSuggestions?: string[];
}> {
  const cleanText = params.text.trim().slice(0, 6000);
  const cleanImg =
    params.imageDataUrl && params.imageDataUrl.length <= 340_000 ? params.imageDataUrl : '';
  if (!cleanText && !cleanImg) {
    throw new Error('Please enter a message or attach an image.');
  }

  const now = Date.now();
  const userMsgId = `smsg_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const userMsg: SupportMessageRecord = {
    id: userMsgId,
    uid: params.uid,
    senderRole: 'user',
    senderUid: params.uid,
    senderName: (params.userName || 'You').trim().slice(0, 80),
    senderBadge: '',
    text: cleanText,
    imageDataUrl: cleanImg,
    escalated: false,
    requestId: '',
    createdAtMs: now,
  };

  await setDoc(doc(db, 'support_conversations', params.uid, 'messages', userMsgId), {
    ...userMsg,
    createdAt: serverTimestamp(),
  });

  const convState = await upsertUserSupportConversation({
    uid: params.uid,
    userName: params.userName,
    userHandle: params.userHandle,
    userEmail: params.userEmail,
    lastMessageText: cleanText || '[Screenshot]',
    lastSenderRole: 'user',
    incrementUnreadAdmin: true,
  });

  if (convState.handlerMode === 'human_admin') {
    return {
      aiReplied: false,
      escalated: false,
      notice: 'Delivered directly to the Super Admin.',
    };
  }

  if (!params.assistantConfig.aiSupportEnabled) {
    return {
      aiReplied: false,
      escalated: false,
      notice: 'AI Support is currently disabled. Your message is queued for the Super Admin.',
    };
  }

  const res = await apiFetch('/api/ai/support-chat', {
    method: 'POST',
    withAuth: true,
    timeoutMs: 32_000,
    body: JSON.stringify({
      message: cleanText,
      imageDataUrl: cleanImg || undefined,
      userName: params.userName,
      forceAi: Boolean(params.forceAi),
      activeContext: params.activeContext,
      history: params.history.slice(-24).map((m) => ({
        role: m.senderRole === 'user' ? 'user' : 'assistant',
        text: m.text.slice(0, 1200),
      })),
    }),
  });

  const data = await parseApiJson<{
    ok?: boolean;
    reply?: string;
    needsEscalation?: boolean;
    escalationData?: {
      subject: string;
      reason: string;
      summary: string;
      priority: SupportRequestPriority;
    } | null;
    memoryFacts?: string[];
    lastTopic?: string;
    rememberedTurns?: number;
    followUpSuggestions?: string[];
    assistantName?: string;
    assistantBadge?: string;
    adminOnline?: boolean;
    skippedForHumanAdmin?: boolean;
    autoReplyDisabled?: boolean;
    error?: string;
  }>(res, 'Support AI request failed.');

  if (data.skippedForHumanAdmin) {
    return { aiReplied: false, escalated: false, adminOnline: data.adminOnline };
  }

  if (data.autoReplyDisabled || !data.reply) {
    return {
      aiReplied: false,
      escalated: false,
      adminOnline: data.adminOnline,
      notice: 'Automatic AI replies are paused. Your message is saved for Admin review.',
    };
  }

  let createdReqId = '';
  if (data.needsEscalation && data.escalationData) {
    createdReqId = await createOrRefreshSupportTicket({
      uid: params.uid,
      userName: params.userName,
      userEmail: params.userEmail,
      subject: data.escalationData.subject,
      summary: data.escalationData.summary,
      reason: data.escalationData.reason,
      priority: data.escalationData.priority,
      lastMessageText: cleanText || '[Screenshot]',
    });
  }

  const aiNow = Date.now();
  const aiMsgId = `smsg_${aiNow.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, 'support_conversations', params.uid, 'messages', aiMsgId), {
    id: aiMsgId,
    uid: params.uid,
    senderRole: 'ai',
    senderUid: params.uid,
    senderName: (data.assistantName || params.assistantConfig.assistantName || 'NEXUS AI SUPPORT')
      .trim()
      .slice(0, 80),
    senderBadge: (data.assistantBadge || params.assistantConfig.assistantBadge || 'Verified AI Assistant')
      .trim()
      .slice(0, 60),
    text: data.reply.trim().slice(0, 6000),
    imageDataUrl: '',
    escalated: Boolean(createdReqId),
    requestId: createdReqId,
    createdAtMs: aiNow,
    createdAt: serverTimestamp(),
  });

  await upsertUserSupportConversation({
    uid: params.uid,
    userName: params.userName,
    userHandle: params.userHandle,
    userEmail: params.userEmail,
    lastMessageText: data.reply.trim().slice(0, 480),
    lastSenderRole: 'ai',
    status: createdReqId ? 'escalated' : 'open',
    incrementUnreadAdmin: false,
  });

  return {
    aiReplied: true,
    escalated: Boolean(createdReqId),
    requestId: createdReqId || undefined,
    adminOnline: data.adminOnline,
    memoryFacts: Array.isArray(data.memoryFacts) ? data.memoryFacts : undefined,
    lastTopic: typeof data.lastTopic === 'string' ? data.lastTopic : undefined,
    rememberedTurns: typeof data.rememberedTurns === 'number' ? data.rememberedTurns : undefined,
    followUpSuggestions: Array.isArray(data.followUpSuggestions)
      ? data.followUpSuggestions
      : undefined,
  };
}

export async function escalateSupportToHumanAdmin(params: {
  uid: string;
  userName: string;
  userHandle: string;
  userEmail: string;
  subject: string;
  reason: string;
  history: SupportMessageRecord[];
}): Promise<string> {
  const lastUserText =
    [...params.history].reverse().find((m) => m.senderRole === 'user')?.text ||
    params.reason ||
    'User requested Human Admin assistance';
  const summary = params.history
    .slice(-5)
    .map((m) => `${m.senderName}: ${m.text.slice(0, 160)}`)
    .join('\n')
    .slice(0, 1100);

  const reqId = await createOrRefreshSupportTicket({
    uid: params.uid,
    userName: params.userName,
    userEmail: params.userEmail,
    subject: params.subject,
    summary: summary || params.reason,
    reason: params.reason,
    priority: 'high',
    lastMessageText: lastUserText,
  });

  await upsertUserSupportConversation({
    uid: params.uid,
    userName: params.userName,
    userHandle: params.userHandle,
    userEmail: params.userEmail,
    lastMessageText: `Escalated to Human Admin (${reqId})`,
    lastSenderRole: 'user',
    status: 'escalated',
    incrementUnreadAdmin: true,
  });

  const now = Date.now();
  const sysId = `smsg_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, 'support_conversations', params.uid, 'messages', sysId), {
    id: sysId,
    uid: params.uid,
    senderRole: 'ai',
    senderUid: params.uid,
    senderName: 'NEXUS AI SUPPORT',
    senderBadge: 'Verified AI Assistant',
    text: `Your support request (#${reqId}) has been escalated to the Super Admin team. You will receive a direct reply right here as soon as an Admin reviews your case.`,
    imageDataUrl: '',
    escalated: true,
    requestId: reqId,
    createdAtMs: now,
    createdAt: serverTimestamp(),
  });

  return reqId;
}

export async function takeOverSupportThread(params: {
  targetUid: string;
  adminName: string;
  requestId?: string;
}): Promise<void> {
  const admin = auth.currentUser;
  if (!admin) throw new Error('Admin authentication required.');
  const now = Date.now();
  await updateDoc(doc(db, 'support_conversations', params.targetUid), {
    handlerMode: 'human_admin',
    activeAdminUid: admin.uid,
    activeAdminName: (params.adminName || 'Super Admin').trim().slice(0, 80),
    status: 'open',
    unreadForAdmin: 0,
    updatedAtMs: now,
    updatedAt: serverTimestamp(),
  });
  if (params.requestId) {
    await updateDoc(doc(db, 'support_requests', params.requestId), {
      status: 'in_progress',
      assignedAdminUid: admin.uid,
      updatedAtMs: now,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }
}

export async function handBackSupportToAi(targetUid: string): Promise<void> {
  await updateDoc(doc(db, 'support_conversations', targetUid), {
    handlerMode: 'ai',
    activeAdminUid: '',
    activeAdminName: '',
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}

export async function sendAdminSupportReply(params: {
  targetUid: string;
  adminName: string;
  adminBadge: string;
  text: string;
  requestId?: string;
}): Promise<void> {
  const admin = auth.currentUser;
  if (!admin) throw new Error('Admin authentication required.');
  const cleanText = params.text.trim().slice(0, 6000);
  if (!cleanText) throw new Error('Please enter a reply.');

  const now = Date.now();
  const msgId = `smsg_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  await setDoc(doc(db, 'support_conversations', params.targetUid, 'messages', msgId), {
    id: msgId,
    uid: params.targetUid,
    senderRole: 'admin',
    senderUid: admin.uid,
    senderName: (params.adminName || 'Super Admin').trim().slice(0, 80),
    senderBadge: (params.adminBadge || 'SUPER ADMIN').trim().slice(0, 60),
    text: cleanText,
    imageDataUrl: '',
    escalated: false,
    requestId: params.requestId || '',
    createdAtMs: now,
    createdAt: serverTimestamp(),
  });

  await updateDoc(doc(db, 'support_conversations', params.targetUid), {
    handlerMode: 'human_admin',
    activeAdminUid: admin.uid,
    activeAdminName: (params.adminName || 'Super Admin').trim().slice(0, 80),
    status: 'open',
    lastMessageText: cleanText.slice(0, 480),
    lastSenderRole: 'admin',
    unreadForAdmin: 0,
    unreadForUser: 1,
    updatedAtMs: now,
    updatedAt: serverTimestamp(),
  });

  if (params.requestId) {
    await updateDoc(doc(db, 'support_requests', params.requestId), {
      status: 'in_progress',
      assignedAdminUid: admin.uid,
      lastMessageText: cleanText.slice(0, 480),
      updatedAtMs: now,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }
}

export async function resolveSupportRequest(params: {
  requestId?: string;
  targetUid: string;
}): Promise<void> {
  const now = Date.now();
  if (params.requestId) {
    await updateDoc(doc(db, 'support_requests', params.requestId), {
      status: 'resolved',
      resolvedAtMs: now,
      updatedAtMs: now,
      updatedAt: serverTimestamp(),
    });
  }
  await updateDoc(doc(db, 'support_conversations', params.targetUid), {
    handlerMode: 'ai',
    activeAdminUid: '',
    activeAdminName: '',
    status: 'resolved',
    unreadForAdmin: 0,
    updatedAtMs: now,
    updatedAt: serverTimestamp(),
  }).catch(() => {});
}

export async function markSupportThreadReadByUser(uid: string): Promise<void> {
  const ref = doc(db, 'support_conversations', uid);
  const snap = await getDoc(ref).catch(() => null);
  if (!snap || !snap.exists()) return;
  const data = snap.data() as Partial<SupportConversationDoc>;
  if ((data.unreadForUser || 0) <= 0) return;
  await updateDoc(ref, {
    unreadForUser: 0,
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  }).catch(() => {});
}

export async function clearMySupportThread(uid: string): Promise<void> {
  const msgSnap = await getDocs(
    query(collection(db, 'support_conversations', uid, 'messages'), where('uid', '==', uid))
  );
  const batch = writeBatch(db);
  msgSnap.forEach((d) => batch.delete(d.ref));
  batch.delete(doc(db, 'support_conversations', uid));
  await batch.commit();
  await clearMySupportMemory();
}

export async function callAdminAiAssistantApi(params: {
  mode: 'chat' | 'draft_reply' | 'generate_kb';
  personality?: AiAssistantPersonality;
  prompt: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  appControlState?: Record<string, unknown>;
  ticketContext?: {
    userName?: string;
    userEmail?: string;
    subject?: string;
    reason?: string;
    transcript?: string;
  };
}): Promise<{
  reply: string;
  pendingActions?: AdminAiControlAction[];
  kbDraft?: {
    category?: KnowledgeBaseCategory;
    title?: string;
    summary?: string;
    content?: string;
    keywords?: string[];
  };
  model?: string;
  provider?: string;
}> {
  const res = await apiFetch('/api/ai/admin-assistant', {
    method: 'POST',
    withAuth: true,
    timeoutMs: 32_000,
    body: JSON.stringify(params),
  });
  const rawText = await res.text().catch(() => '');
  let data: {
    ok?: boolean;
    reply?: string;
    pendingActions?: AdminAiControlAction[];
    kbDraft?: {
      category?: KnowledgeBaseCategory;
      title?: string;
      summary?: string;
      content?: string;
      keywords?: string[];
    };
    model?: string;
    provider?: string;
    error?: unknown;
  } = {};
  try {
    if (rawText) {
      data = JSON.parse(rawText) as typeof data;
    }
  } catch {
    // Malformed or truncated response
  }
  if (!res.ok) {
    const errObj =
      data.error && typeof data.error === 'object' ? (data.error as Record<string, unknown>) : null;
    const nestedErr =
      errObj?.error && typeof errObj.error === 'object' ? (errObj.error as Record<string, unknown>) : null;
    const errRaw =
      typeof data.error === 'string'
        ? data.error
        : typeof nestedErr?.message === 'string'
          ? nestedErr.message
          : typeof errObj?.message === 'string'
            ? errObj.message
            : rawText;
    const lower = errRaw.toLowerCase();
    if (
      res.status === 503 ||
      lower.includes('503') ||
      lower.includes('high demand') ||
      lower.includes('unavailable') ||
      lower.includes('overloaded')
    ) {
      throw new Error('AI Assistant is experiencing temporary high demand right now. Please try again in a moment.');
    }
    if (errRaw.trim().startsWith('{') || errRaw.includes('"error"')) {
      throw new Error(`Admin AI service is temporarily unavailable (${res.status}). Please retry.`);
    }
    throw new Error(errRaw || `Admin AI request failed (${res.status}).`);
  }
  return {
    reply: data.reply || '',
    pendingActions: Array.isArray(data.pendingActions) ? data.pendingActions : [],
    kbDraft: data.kbDraft,
    model: data.model,
    provider: data.provider,
  };
}
