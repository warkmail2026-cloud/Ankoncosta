import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { apiFetch } from './apiClient';
import {
  AdminRoleMatrix,
  AppBrandingConfig,
  CustomFeatureRecord,
  DEFAULT_ADMIN_ROLES,
  DEFAULT_APP_BRANDING,
  DEFAULT_FEATURE_FLAGS,
  FeatureCategoryKey,
  FeatureControlEntry,
  FeatureFlagsConfig,
  FeatureUsageDailyRecord,
  UserFeatureOverrideRecord,
} from '../types';
import { sanitizeDestinationTarget } from './dynamicUiService';

export interface FeatureMetaDescriptor {
  category: FeatureCategoryKey;
  key: string;
  label: string;
  description: string;
  supportsLimit?: boolean;
  supportsMaxSize?: boolean;
}

export const FEATURE_CATALOG_META: FeatureMetaDescriptor[] = [
  // CHAT (14)
  { category: 'chat', key: 'privateMessaging', label: 'Private Messaging', description: 'One-to-one direct conversations', supportsLimit: true },
  { category: 'chat', key: 'groupMessaging', label: 'Group Messaging', description: 'Multi-participant group chats', supportsLimit: true },
  { category: 'chat', key: 'voiceMessages', label: 'Voice Messages', description: 'Hold-to-record voice notes & audio clips', supportsMaxSize: true },
  { category: 'chat', key: 'imageSharing', label: 'Image Sharing', description: 'Photo attachments & camera captures', supportsMaxSize: true },
  { category: 'chat', key: 'videoSharing', label: 'Video Sharing', description: 'Video file uploads in chats', supportsMaxSize: true },
  { category: 'chat', key: 'fileSharing', label: 'File Sharing', description: 'Documents, PDFs & general files', supportsMaxSize: true },
  { category: 'chat', key: 'messageReactions', label: 'Message Reactions', description: 'Emoji reaction pills on messages' },
  { category: 'chat', key: 'messageEditing', label: 'Message Editing', description: 'Edit previously sent text messages' },
  { category: 'chat', key: 'messageDeletion', label: 'Message Deletion', description: 'Delete for everyone / delete for me' },
  { category: 'chat', key: 'messageForwarding', label: 'Message Forwarding', description: 'Forward messages across conversations', supportsLimit: true },
  { category: 'chat', key: 'readReceipts', label: 'Read Receipts', description: 'Blue double checkmarks when read' },
  { category: 'chat', key: 'typingIndicators', label: 'Typing Indicators', description: 'Live "typing..." state in threads' },
  { category: 'chat', key: 'onlineStatus', label: 'Online Status', description: 'Real-time online indicator & 6-min grace window' },
  { category: 'chat', key: 'lastSeen', label: 'Last Seen', description: 'Timestamp visibility when offline' },

  // CALLS (3)
  { category: 'calls', key: 'voiceCalls', label: 'Voice Calls', description: 'Real-time WebRTC audio calling' },
  { category: 'calls', key: 'videoCalls', label: 'Video Calls', description: 'Real-time WebRTC video calling with camera switch' },
  { category: 'calls', key: 'groupCalls', label: 'Group Calls', description: 'Multi-peer audio/video group rooms', supportsLimit: true },

  // STATUS (6)
  { category: 'status', key: 'imageStories', label: 'Image Stories', description: '24h/48h/72h expiring photo updates', supportsMaxSize: true, supportsLimit: true },
  { category: 'status', key: 'videoStories', label: 'Video Stories', description: 'Expiring short video updates', supportsMaxSize: true, supportsLimit: true },
  { category: 'status', key: 'audioStories', label: 'Audio Stories', description: 'Voice & music status cards', supportsMaxSize: true, supportsLimit: true },
  { category: 'status', key: 'textStories', label: 'Text Stories', description: 'Styled background text status cards', supportsLimit: true },
  { category: 'status', key: 'storyReactions', label: 'Story Reactions', description: 'Emoji reactions on friends’ stories' },
  { category: 'status', key: 'storyReplies', label: 'Story Replies', description: 'Direct private replies to stories' },

  // SOCIAL (9)
  { category: 'social', key: 'communities', label: 'Communities', description: 'Topic communities & announcement channels' },
  { category: 'social', key: 'userSearch', label: 'User Search', description: 'Search registered users by @username or phone' },
  { category: 'social', key: 'userProfiles', label: 'User Profiles', description: 'Inspect friend public profiles & bios' },
  { category: 'social', key: 'contacts', label: 'Contacts', description: 'Save & manage friend contact list', supportsLimit: true },
  { category: 'social', key: 'tiktokFeed', label: 'TikTok Video Feed', description: 'Vertical embedded TikTok video feed tab' },
  { category: 'social', key: 'videoComments', label: 'Video Comments', description: 'Comment threads on vertical videos' },
  { category: 'social', key: 'videoLikes', label: 'Video Likes', description: 'Like & save videos in feed' },
  { category: 'social', key: 'followingSystem', label: 'Following System', description: 'Follow / unfollow creators' },
  { category: 'social', key: 'discover', label: 'Nexus Discover', description: 'Social discovery feed, public profiles, suggested friends & communities' },

  // OFFLINE (3)
  { category: 'offline', key: 'offlineChatCache', label: 'Offline Chat Cache', description: 'Persist recent conversations locally when offline' },
  { category: 'offline', key: 'pendingMessageQueue', label: 'Pending Message Queue', description: 'Queue outbound text messages during disconnects', supportsLimit: true },
  { category: 'offline', key: 'automaticSync', label: 'Automatic Synchronization', description: 'Auto-flush queued messages on reconnect' },

  // NEXT-GEN EXPERIENCE (10)
  { category: 'nextgen', key: 'aiCompanion', label: 'Nexus AI Companion', description: 'Opt-in reply suggestions, smart writing/rewriting & conversation summaries', supportsLimit: true },
  { category: 'nextgen', key: 'livePresence', label: 'Live Presence System', description: 'Online, Busy, Away, Invisible real-time status & Last Seen visibility' },
  { category: 'nextgen', key: 'messageTranslator', label: 'Instant Message Translator', description: 'Translate incoming/outgoing messages across Bangla, English & global languages', supportsLimit: true },
  { category: 'nextgen', key: 'voiceToText', label: 'Voice to Text', description: 'Transcribe voice notes into readable text while keeping audio playback intact', supportsLimit: true, supportsMaxSize: true },
  { category: 'nextgen', key: 'scheduledMessages', label: 'Scheduled Messages', description: 'Schedule future message delivery with server-verified duplicate protection', supportsLimit: true },
  { category: 'nextgen', key: 'personalChatUniverse', label: 'Personal Chat Universe', description: 'Per-conversation wallpapers, colors, bubble styles & notification sounds' },
  { category: 'nextgen', key: 'memoryLane', label: 'Memory Lane', description: 'Timeline, date jump, media/link/file filter & memory bookmarks inside chats' },
  { category: 'nextgen', key: 'smartGroupPolls', label: 'Smart Group Polls & Events', description: 'Group polls with expiration timers plus scheduled group events & RSVPs' },
  { category: 'nextgen', key: 'privateChatVault', label: 'Private Chat Vault', description: 'Lock selected conversations with biometric passkey or salted PBKDF2 PIN' },
  { category: 'nextgen', key: 'nexusConnectQr', label: 'Nexus Connect QR', description: 'Camera QR scanner FAB, direct profile jump, token regeneration & revocation' },

  // FRIENDSHIP, AI FRIEND & PERSONAL SPACES (20)
  { category: 'friendship', key: 'timeCapsule', label: 'Time Capsule', description: 'Schedule locked text & photo messages for future dates with envelope animations' },
  { category: 'friendship', key: 'ourJourney', label: 'Our Journey Timeline', description: 'Automatic friendship duration counter, milestones & shared memories' },
  { category: 'friendship', key: 'digitalGarden', label: 'Digital Garden & Extensions', description: 'Two-friend shared garden with themes, unlockable plants & achievements' },
  { category: 'friendship', key: 'virtualPet', label: 'Shared Virtual Pet', description: 'Adopt, feed, play & unlock accessories for a synchronized friend pet' },
  { category: 'friendship', key: 'listenTogether', label: 'Listen Together', description: 'Synchronized music listening rooms with shared queue & playback sync' },
  { category: 'friendship', key: 'specialCountdown', label: 'Special Countdown', description: 'Anniversary, birthday & meetup countdown widgets with milestone reminders' },
  { category: 'friendship', key: 'friendshipQuiz', label: 'Friendship Quiz', description: 'Daily friendship prompts & custom quizzes with hidden-until-both-answer reveals' },
  { category: 'friendship', key: 'sharedGoals', label: 'Shared Goals', description: 'Collaborative friend checklists, target dates & milestone progress tracking' },
  { category: 'friendship', key: 'digitalLetter', label: 'Digital Letters', description: 'Craft expressive envelope letters with custom fonts and animated opening' },
  { category: 'friendship', key: 'surpriseGift', label: 'Surprise Gifts', description: 'Send animated digital gift boxes with custom greeting cards' },
  { category: 'friendship', key: 'messageInBottle', label: 'Message in a Bottle', description: 'Drift hidden surprise notes to friends with animated bottle reveal' },
  { category: 'friendship', key: 'memoryScrapbook', label: 'Memory Scrapbook', description: 'Curate albums with favorite messages, photos, voice clips & notes' },
  { category: 'friendship', key: 'moodCalendar', label: 'Mood Calendar', description: 'Daily mood tracker & monthly grid with optional friend sharing toggle' },
  { category: 'friendship', key: 'secretDiary', label: 'Secret Diary', description: 'PIN/Passkey-locked personal journal with photo entries & private search' },
  { category: 'friendship', key: 'voiceDiary', label: 'Voice Diary', description: 'Private personal voice recordings stored securely in your account' },
  { category: 'friendship', key: 'aiMemorySearch', label: 'AI Memory Search', description: 'Opt-in AI search & summaries across your own chats and saved memories' },
  { category: 'friendship', key: 'customChatEffects', label: 'Custom Chat Effects', description: 'Celebration send animations (confetti, hearts, fireworks) with disable toggle' },
  { category: 'friendship', key: 'memoryNotifications', label: 'On This Day Memories', description: 'Resurface saved memories from past dates with user notification toggle' },
  { category: 'friendship', key: 'profileVisitors', label: 'Profile Visitors', description: 'See who visited your profile with strict privacy opt-out controls' },
  { category: 'friendship', key: 'customProfileBadges', label: 'Custom Profile Badges', description: 'Display admin-created custom profile & role badges on profiles' },
];

export function mergeFeatureFlags(raw?: Record<string, unknown> | null): FeatureFlagsConfig {
  if (!raw) return DEFAULT_FEATURE_FLAGS;
  const mergeCat = <T extends Record<string, FeatureControlEntry>>(
    defaults: T,
    incoming?: Record<string, unknown>
  ): T => {
    const out: Record<string, FeatureControlEntry> = {};
    for (const k of Object.keys(defaults)) {
      const inc = incoming && typeof incoming[k] === 'object' ? (incoming[k] as Partial<FeatureControlEntry>) : {};
      out[k] = { ...defaults[k], ...inc };
    }
    return out as T;
  };
  return {
    chat: mergeCat(DEFAULT_FEATURE_FLAGS.chat, raw.chat as Record<string, unknown> | undefined),
    calls: mergeCat(DEFAULT_FEATURE_FLAGS.calls, raw.calls as Record<string, unknown> | undefined),
    status: mergeCat(DEFAULT_FEATURE_FLAGS.status, raw.status as Record<string, unknown> | undefined),
    social: mergeCat(DEFAULT_FEATURE_FLAGS.social, raw.social as Record<string, unknown> | undefined),
    offline: mergeCat(DEFAULT_FEATURE_FLAGS.offline, raw.offline as Record<string, unknown> | undefined),
    nextgen: mergeCat(DEFAULT_FEATURE_FLAGS.nextgen, raw.nextgen as Record<string, unknown> | undefined),
    friendship: mergeCat(
      DEFAULT_FEATURE_FLAGS.friendship!,
      raw.friendship as Record<string, unknown> | undefined
    ),
    updatedAtMs: typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : undefined,
  };
}

let activeEvalContext: {
  uid?: string;
  isAdmin?: boolean;
  isVerified?: boolean;
  override?: UserFeatureOverrideRecord | null;
} = {};

export function setActiveFeatureEvalContext(ctx: {
  uid?: string;
  isAdmin?: boolean;
  isVerified?: boolean;
  override?: UserFeatureOverrideRecord | null;
}): void {
  activeEvalContext = ctx;
}

export function canUseFeature(
  flags: FeatureFlagsConfig | undefined,
  category: FeatureCategoryKey,
  key: string,
  ctx?: {
    uid?: string;
    isAdmin?: boolean;
    isVerified?: boolean;
    override?: UserFeatureOverrideRecord | null;
  }
): { allowed: boolean; visible: boolean; reason?: string; entry: FeatureControlEntry } {
  const effective = flags || DEFAULT_FEATURE_FLAGS;
  const catObj = effective[category] as Record<string, FeatureControlEntry>;
  const defaultCatObj = DEFAULT_FEATURE_FLAGS[category] as Record<string, FeatureControlEntry>;
  const entry = catObj?.[key] || defaultCatObj[key] || { state: 'enabled', permission: 'all', visibility: 'visible' };

  const uid = ctx?.uid || activeEvalContext.uid;
  const isAdmin = ctx?.isAdmin ?? activeEvalContext.isAdmin;
  const isVerified = ctx?.isVerified ?? activeEvalContext.isVerified;
  const override = ctx?.override !== undefined ? ctx.override : activeEvalContext.override;

  if (isAdmin) {
    return { allowed: true, visible: true, entry };
  }

  // Per-user explicit overrides take highest priority for non-admins
  if (override) {
    const qualifiedKey = `${category}.${key}`;
    const hasKey = (list: string[]) => list.includes(key) || list.includes(qualifiedKey);
    if (hasKey(override.hiddenFeatures)) {
      return {
        allowed: false,
        visible: false,
        reason: 'Hidden for your account by an administrator.',
        entry,
      };
    }
    if (hasKey(override.blockedFeatures)) {
      return {
        allowed: false,
        visible: entry.visibility !== 'hidden',
        reason: 'This feature has been restricted for your account.',
        entry,
      };
    }
    if (hasKey(override.allowedFeatures) && entry.state !== 'disabled') {
      return {
        allowed: true,
        visible: true,
        entry,
      };
    }
  }

  if (uid && Array.isArray(entry.hiddenForUids) && entry.hiddenForUids.includes(uid)) {
    return {
      allowed: false,
      visible: false,
      reason: 'Hidden for your account by an administrator.',
      entry,
    };
  }

  if (entry.state === 'disabled') {
    return {
      allowed: false,
      visible: false,
      reason: entry.reason || 'This feature has been disabled by the administrator.',
      entry,
    };
  }
  if (entry.state === 'suspended') {
    return {
      allowed: false,
      visible: entry.visibility !== 'hidden',
      reason: entry.reason || 'This feature is temporarily suspended by the administrator.',
      entry,
    };
  }
  if (entry.permission === 'admins_only') {
    return {
      allowed: false,
      visible: false,
      reason: 'Restricted to administrators only.',
      entry,
    };
  }
  if (entry.permission === 'verified_only' && !isVerified) {
    return {
      allowed: false,
      visible: entry.visibility !== 'hidden',
      reason: 'Only verified accounts can use this feature right now.',
      entry,
    };
  }
  if (entry.permission === 'selected_users') {
    const isChosen = Boolean(uid && Array.isArray(entry.allowedUids) && entry.allowedUids.includes(uid));
    if (!isChosen) {
      return {
        allowed: false,
        visible: false,
        reason: 'Available only to selected users.',
        entry,
      };
    }
  }

  return { allowed: true, visible: entry.visibility !== 'hidden', entry };
}

export function canUseCustomFeature(
  feature: CustomFeatureRecord,
  ctx?: {
    uid?: string;
    isAdmin?: boolean;
    isVerified?: boolean;
    override?: UserFeatureOverrideRecord | null;
  }
): { allowed: boolean; visible: boolean; reason?: string } {
  const uid = ctx?.uid || activeEvalContext.uid;
  const isAdmin = ctx?.isAdmin ?? activeEvalContext.isAdmin;
  const isVerified = ctx?.isVerified ?? activeEvalContext.isVerified;
  const override = ctx?.override !== undefined ? ctx.override : activeEvalContext.override;

  if (isAdmin) {
    return { allowed: true, visible: true };
  }
  if (override) {
    const qualifiedCustomKey = `custom.${feature.key}`;
    const hasCustomKey = (list: string[]) =>
      list.includes(feature.key) || list.includes(qualifiedCustomKey);
    if (hasCustomKey(override.hiddenFeatures)) {
      return { allowed: false, visible: false, reason: 'Hidden for your account.' };
    }
    if (hasCustomKey(override.blockedFeatures)) {
      return { allowed: false, visible: feature.visibility !== 'hidden', reason: 'Restricted for your account.' };
    }
    if (hasCustomKey(override.allowedFeatures) && feature.state !== 'disabled') {
      return { allowed: true, visible: true };
    }
  }
  if (uid && Array.isArray(feature.hiddenForUids) && feature.hiddenForUids.includes(uid)) {
    return { allowed: false, visible: false, reason: 'Hidden for your account.' };
  }
  if (feature.state === 'disabled') {
    return { allowed: false, visible: false, reason: feature.reason || 'Disabled by administrator.' };
  }
  if (feature.state === 'suspended') {
    return {
      allowed: false,
      visible: feature.visibility !== 'hidden',
      reason: feature.reason || 'Temporarily suspended by administrator.',
    };
  }
  if (feature.permission === 'admins_only') {
    return { allowed: false, visible: false, reason: 'Admins only.' };
  }
  if (feature.permission === 'verified_only' && !isVerified) {
    return { allowed: false, visible: feature.visibility !== 'hidden', reason: 'Verified accounts only.' };
  }
  if (feature.permission === 'selected_users') {
    const isChosen = Boolean(uid && Array.isArray(feature.allowedUids) && feature.allowedUids.includes(uid));
    if (!isChosen) {
      return { allowed: false, visible: false, reason: 'Selected users only.' };
    }
  }
  return { allowed: true, visible: feature.visibility !== 'hidden' };
}

export function subscribeFeatureFlags(onData: (flags: FeatureFlagsConfig) => void): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'features'),
    (snap) => {
      onData(snap.exists() ? mergeFeatureFlags(snap.data() as Record<string, unknown>) : DEFAULT_FEATURE_FLAGS);
    },
    () => {
      onData(DEFAULT_FEATURE_FLAGS);
    }
  );
}

export async function saveFeatureFlagsToFirestore(flags: FeatureFlagsConfig): Promise<void> {
  await setDoc(doc(db, 'app_config', 'features'), {
    chat: flags.chat,
    calls: flags.calls,
    status: flags.status,
    social: flags.social,
    offline: flags.offline,
    nextgen: flags.nextgen || DEFAULT_FEATURE_FLAGS.nextgen,
    friendship: flags.friendship || DEFAULT_FEATURE_FLAGS.friendship,
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}

export function getCachedAppBranding(): AppBrandingConfig {
  try {
    const raw = localStorage.getItem('cwf_branding_cache');
    if (!raw) return DEFAULT_APP_BRANDING;
    return { ...DEFAULT_APP_BRANDING, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_APP_BRANDING;
  }
}

export async function invalidateBrandingBrowserCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cacheNames = await window.caches.keys();
    await Promise.all(
      cacheNames.map(async (name) => {
        const cache = await window.caches.open(name);
        const requests = await cache.keys();
        await Promise.all(
          requests.map(async (req) => {
            if (
              /\/manifest\.(?:webmanifest|json)|\/api\/app-icon|\/pwa-(?:192x192|512x512|maskable-512x512)\.png|\/apple-touch-icon\.png|\/cwf-logo\.svg|\/favicon\.ico/i.test(
                req.url
              )
            ) {
              await cache.delete(req);
            }
          })
        );
      })
    );
  } catch {
    // Non-fatal cache invalidation
  }
}

export function subscribeAppBranding(onData: (branding: AppBrandingConfig) => void): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'branding'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_APP_BRANDING);
        return;
      }
      const d = snap.data() as Partial<AppBrandingConfig>;
      const merged: AppBrandingConfig = {
        ...DEFAULT_APP_BRANDING,
        ...d,
        emailSenderName:
          typeof d.emailSenderName === 'string' && d.emailSenderName.trim()
            ? d.emailSenderName.trim().slice(0, 60)
            : typeof d.appName === 'string' && d.appName.trim()
              ? d.appName.trim().slice(0, 60)
              : DEFAULT_APP_BRANDING.emailSenderName,
        androidIconUrl: typeof d.androidIconUrl === 'string' ? d.androidIconUrl : '',
        companyName: typeof d.companyName === 'string' ? d.companyName : DEFAULT_APP_BRANDING.companyName,
        companyTagline: typeof d.companyTagline === 'string' ? d.companyTagline : DEFAULT_APP_BRANDING.companyTagline,
        brandingSubtitle: typeof d.brandingSubtitle === 'string' ? d.brandingSubtitle : DEFAULT_APP_BRANDING.brandingSubtitle,
        developerName: typeof d.developerName === 'string' ? d.developerName : DEFAULT_APP_BRANDING.developerName,
        footerText: typeof d.footerText === 'string' ? d.footerText : DEFAULT_APP_BRANDING.footerText,
        companyLogoUrl: typeof d.companyLogoUrl === 'string' ? d.companyLogoUrl : DEFAULT_APP_BRANDING.companyLogoUrl,
        publicBackendUrl: typeof d.publicBackendUrl === 'string' ? d.publicBackendUrl.trim().slice(0, 300) : '',
        enabledModules: {
          ...DEFAULT_APP_BRANDING.enabledModules,
          ...(d.enabledModules || {}),
        },
      };
      try {
        localStorage.setItem('cwf_branding_cache', JSON.stringify(merged));
      } catch {
        // Ignore storage restriction
      }
      onData(merged);
    },
    () => {
      onData(getCachedAppBranding());
    }
  );
}

export async function processAppDownloadLogoFile(
  file: File,
  options?: { safeZonePadding?: boolean; backgroundColor?: string }
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, WebP, or SVG).');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Logo file must be 5 MB or smaller.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read the selected logo file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unable to decode this image file.'));
      img.onload = () => {
        const sizes = [512, 384, 256, 192];
        const srcW = img.naturalWidth || 512;
        const srcH = img.naturalHeight || 512;
        const paddingRatio = options?.safeZonePadding ? 0.78 : 1;

        for (const dim of sizes) {
          const canvas = document.createElement('canvas');
          canvas.width = dim;
          canvas.height = dim;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Image optimization is unavailable in this browser.'));
            return;
          }
          ctx.clearRect(0, 0, dim, dim);
          if (options?.backgroundColor) {
            ctx.fillStyle = options.backgroundColor;
            ctx.fillRect(0, 0, dim, dim);
          }
          const targetBox = dim * paddingRatio;
          const scale = Math.min(targetBox / srcW, targetBox / srcH);
          const drawW = Math.max(1, Math.round(srcW * scale));
          const drawH = Math.max(1, Math.round(srcH * scale));
          const offsetX = Math.floor((dim - drawW) / 2);
          const offsetY = Math.floor((dim - drawH) / 2);
          ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

          const pngDataUrl = canvas.toDataURL('image/png');
          if (pngDataUrl.length <= 300000) {
            resolve(pngDataUrl);
            return;
          }
        }

        reject(
          new Error(
            'Uploaded image is too complex to fit within the 300 KB app icon limit. Please use a simpler PNG/SVG or paste an HTTPS logo URL.'
          )
        );
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function processAndroidLauncherIconFile(
  file: File,
  options?: { adaptiveSafeZone?: boolean; backdropHex?: string }
): Promise<string> {
  return processAppDownloadLogoFile(file, {
    safeZonePadding: options?.adaptiveSafeZone ?? true,
    backgroundColor: options?.backdropHex,
  });
}

export async function saveAppBrandingToFirestore(branding: AppBrandingConfig): Promise<void> {
  const cleanAppName = (branding.appName || '').trim().slice(0, 60) || 'NEXUS CHAT PRO';
  const cleanEmailSenderName =
    (branding.emailSenderName ?? cleanAppName).trim().slice(0, 60) || cleanAppName;
  const sanitized: AppBrandingConfig = {
    ...DEFAULT_APP_BRANDING,
    ...branding,
    appName: cleanAppName,
    emailSenderName: cleanEmailSenderName,
    tagline: (branding.tagline || '').trim().slice(0, 160),
    accentColor: (branding.accentColor || '').trim().slice(0, 20) || '#25D366',
    logoUrl: (branding.logoUrl || '').trim().slice(0, 400000) || '/pwa-192x192.png',
    androidIconUrl: (branding.androidIconUrl ?? '').trim().slice(0, 400000),
    supportEmail: (branding.supportEmail || '').trim().slice(0, 120),
    termsUrl: (branding.termsUrl || '').trim().slice(0, 500),
    privacyUrl: (branding.privacyUrl || '').trim().slice(0, 500),
    companyName: (branding.companyName ?? '').trim().slice(0, 80),
    companyTagline: (branding.companyTagline ?? '').trim().slice(0, 140),
    brandingSubtitle: (branding.brandingSubtitle ?? '').trim().slice(0, 80),
    developerName: (branding.developerName ?? '').trim().slice(0, 80),
    footerText: (branding.footerText ?? '').trim().slice(0, 160),
    companyLogoUrl: (branding.companyLogoUrl ?? '').trim().slice(0, 1000),
    publicBackendUrl: (branding.publicBackendUrl ?? '').trim().slice(0, 300),
    enabledModules: {
      ...DEFAULT_APP_BRANDING.enabledModules,
      ...(branding.enabledModules || {}),
    },
    updatedAtMs: Date.now(),
  };
  try {
    localStorage.setItem('cwf_branding_cache', JSON.stringify(sanitized));
  } catch {
    // Ignore
  }
  const brandingDocPayload: Record<string, unknown> = {
    appName: sanitized.appName,
    emailSenderName: sanitized.emailSenderName || sanitized.appName,
    tagline: sanitized.tagline,
    accentColor: sanitized.accentColor,
    logoUrl: sanitized.logoUrl,
    androidIconUrl: sanitized.androidIconUrl || '',
    supportEmail: sanitized.supportEmail,
    termsUrl: sanitized.termsUrl,
    privacyUrl: sanitized.privacyUrl,
    companyName: sanitized.companyName || '',
    companyTagline: sanitized.companyTagline || '',
    brandingSubtitle: sanitized.brandingSubtitle || '',
    developerName: sanitized.developerName || '',
    footerText: sanitized.footerText || '',
    companyLogoUrl: sanitized.companyLogoUrl || '',
    enabledModules: sanitized.enabledModules,
    updatedAtMs: sanitized.updatedAtMs,
    updatedAt: serverTimestamp(),
  };
  if (sanitized.publicBackendUrl) {
    brandingDocPayload.publicBackendUrl = sanitized.publicBackendUrl;
  }
  await setDoc(doc(db, 'app_config', 'branding'), brandingDocPayload);

  await invalidateBrandingBrowserCaches();

  // Notify backend immediately to clear in-memory PWA manifest/icon cache
  try {
    if (auth.currentUser) {
      void apiFetch('/api/branding-cache/refresh', {
        method: 'POST',
        withAuth: true,
        json: false,
        timeoutMs: 10_000,
      }).catch(() => {});
    }
  } catch {
    // Non-fatal
  }
}

export function subscribeAdminRoleMatrix(onData: (roles: AdminRoleMatrix) => void): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'roles'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_ADMIN_ROLES);
        return;
      }
      const d = snap.data() as Partial<AdminRoleMatrix>;
      onData({
        super_admin: { ...DEFAULT_ADMIN_ROLES.super_admin, ...(d.super_admin || {}) },
        moderator: { ...DEFAULT_ADMIN_ROLES.moderator, ...(d.moderator || {}) },
        support: { ...DEFAULT_ADMIN_ROLES.support, ...(d.support || {}) },
        analyst: { ...DEFAULT_ADMIN_ROLES.analyst, ...(d.analyst || {}) },
      });
    },
    () => {
      onData(DEFAULT_ADMIN_ROLES);
    }
  );
}

export async function saveAdminRoleMatrixToFirestore(roles: AdminRoleMatrix): Promise<void> {
  await setDoc(doc(db, 'app_config', 'roles'), {
    super_admin: roles.super_admin,
    moderator: roles.moderator,
    support: roles.support,
    analyst: roles.analyst,
    updatedAt: serverTimestamp(),
  });
}

// ===== CUSTOM FEATURES & PER-USER OVERRIDES =====
export function subscribeCustomFeatures(
  onData: (features: CustomFeatureRecord[]) => void
): () => void {
  return onSnapshot(
    collection(db, 'custom_features'),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as CustomFeatureRecord)
        .filter((f) => Boolean(f && f.id && f.label))
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onData(list);
    },
    () => onData([])
  );
}

export async function saveCustomFeature(
  input: Omit<CustomFeatureRecord, 'id' | 'createdAtMs' | 'updatedAtMs'> & {
    id?: string;
    createdAtMs?: number;
  }
): Promise<string> {
  const id = (input.id || `cf_${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9_-]/g, '_');
  const key =
    (input.key || input.label)
      .replace(/[^a-zA-Z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 64) || `custom_${Date.now().toString(36)}`;
  const safeDest = sanitizeDestinationTarget(input.destinationType, input.destinationValue);
  if (input.destinationType === 'external_url' && !safeDest) {
    throw new Error('External URL must start with https:// or http://');
  }
  const now = Date.now();
  const ref = doc(db, 'custom_features', id);
  const existing = await getDoc(ref);
  const payload: Record<string, unknown> = {
    id,
    key,
    category: input.category || 'custom',
    label: input.label.trim().slice(0, 80),
    description: (input.description || '').trim().slice(0, 300),
    iconName: input.iconName || 'Sparkles',
    state: input.state || 'enabled',
    permission: input.permission || 'all',
    visibility: input.visibility || 'visible',
    allowedUids: Array.isArray(input.allowedUids) ? input.allowedUids.slice(0, 200) : [],
    hiddenForUids: Array.isArray(input.hiddenForUids) ? input.hiddenForUids.slice(0, 200) : [],
    destinationType: input.destinationType || 'none',
    destinationValue: safeDest,
    updatedAtMs: now,
    updatedAt: serverTimestamp(),
  };
  if (input.reason && input.reason.trim()) {
    payload.reason = input.reason.trim().slice(0, 240);
  }
  if (existing.exists()) {
    await updateDoc(ref, payload);
  } else {
    payload.createdByUid = input.createdByUid || auth.currentUser?.uid || '';
    payload.createdAtMs = input.createdAtMs || now;
    payload.createdAt = serverTimestamp();
    await setDoc(ref, payload);
  }
  return id;
}

export async function deleteCustomFeature(id: string): Promise<void> {
  await deleteDoc(doc(db, 'custom_features', id));
}

export function subscribeUserFeatureOverride(
  uid: string | undefined,
  onData: (override: UserFeatureOverrideRecord | null) => void
): () => void {
  if (!uid) {
    onData(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'user_feature_overrides', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserFeatureOverrideRecord) : null);
    },
    () => onData(null)
  );
}

export function subscribeAllUserFeatureOverrides(
  onData: (map: Record<string, UserFeatureOverrideRecord>) => void
): () => void {
  return onSnapshot(
    collection(db, 'user_feature_overrides'),
    (snap) => {
      const next: Record<string, UserFeatureOverrideRecord> = {};
      snap.docs.forEach((d) => {
        const rec = d.data() as UserFeatureOverrideRecord;
        if (rec && rec.uid) next[rec.uid] = rec;
      });
      onData(next);
    },
    () => onData({})
  );
}

export async function saveUserFeatureOverride(
  override: Omit<UserFeatureOverrideRecord, 'updatedAtMs'>
): Promise<void> {
  await setDoc(doc(db, 'user_feature_overrides', override.uid), {
    uid: override.uid,
    allowedFeatures: Array.from(new Set(override.allowedFeatures)).slice(0, 100),
    blockedFeatures: Array.from(new Set(override.blockedFeatures)).slice(0, 100),
    hiddenFeatures: Array.from(new Set(override.hiddenFeatures)).slice(0, 100),
    ...(override.customNote?.trim() ? { customNote: override.customNote.trim().slice(0, 300) } : {}),
    updatedByUid: override.updatedByUid,
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}

// ===== REAL FEATURE USAGE ANALYTICS =====
const pendingFeatureCounts = new Map<string, number>();
let featureFlushTimer: number | null = null;

export function recordRealFeatureUsage(featureKey: string): void {
  const cleanKey = featureKey.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 50);
  if (!cleanKey || !auth.currentUser) return;
  pendingFeatureCounts.set(cleanKey, (pendingFeatureCounts.get(cleanKey) || 0) + 1);
  if (featureFlushTimer !== null) return;
  featureFlushTimer = window.setTimeout(() => {
    featureFlushTimer = null;
    void flushRealFeatureUsage();
  }, 6000);
}

async function flushRealFeatureUsage(): Promise<void> {
  if (!auth.currentUser || pendingFeatureCounts.size === 0) return;
  const dateKey = new Date().toISOString().slice(0, 10);
  const snapshot = Array.from(pendingFeatureCounts.entries());
  pendingFeatureCounts.clear();

  let total = 0;
  const countsPatch: Record<string, unknown> = {};
  for (const [k, n] of snapshot) {
    total += n;
    countsPatch[k] = increment(n);
  }
  try {
    await setDoc(
      doc(db, 'feature_usage_daily', dateKey),
      {
        dateKey,
        totalEvents: increment(total),
        counts: countsPatch,
        updatedAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Analytics write is best-effort and never blocks user actions
  }
}

export async function fetchFeatureUsageDailyHistory(): Promise<FeatureUsageDailyRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'feature_usage_daily'), orderBy('dateKey', 'desc'), limit(90))
    );
    return snap.docs
      .map((d) => d.data() as FeatureUsageDailyRecord)
      .filter((r) => Boolean(r && r.dateKey))
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  } catch {
    return [];
  }
}

