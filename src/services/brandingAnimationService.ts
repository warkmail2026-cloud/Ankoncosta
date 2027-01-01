import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType, storage } from '../firebase';
import {
  AppAnimationConfig,
  AppBrandingConfig,
  AppLoaderStyle,
  AppLoadingControlConfig,
  AppNameAnimationStyle,
  BrandingSnapshotRecord,
  ChatAnimationLibraryStyle,
  ChatIndividualAnimationItem,
  ChatListAnimationConfig,
  DEFAULT_APP_ANIMATION_CONFIG,
  DEFAULT_APP_LOADING_CONTROL,
  DEFAULT_CHAT_LIST_ANIMATION_CONFIG,
  DEFAULT_GLOBAL_ANIMATION_SLOTS,
  DEFAULT_MICRO_INTERACTION_CONTROL,
  DEFAULT_MOTION_SYSTEM_CONFIG,
  DEFAULT_PAGE_BACKGROUND,
  GlobalAnimationSlotConfig,
  GlobalAnimationSlotKey,
  GlobalAnimationSlotStyle,
  GlobalAnimationSlotsMap,
  MicroInteractionControlConfig,
  MotionSystemConfig,
  PageBackgroundConfig,
  SplashScreenConfig,
} from '../types';
import { compressImageFile } from './chatMediaService';

function toMillis(val: unknown): number {
  if (!val) return Date.now();
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    try {
      return (val as { toMillis: () => number }).toMillis();
    } catch {
      return Date.now();
    }
  }
  return Date.now();
}

function normalizePageBg(raw: unknown): PageBackgroundConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PAGE_BACKGROUND };
  const r = raw as Record<string, unknown>;
  const effect =
    r.effect === 'gradient-wave' ||
    r.effect === 'particles' ||
    r.effect === 'floating-orbs' ||
    r.effect === 'stars'
      ? r.effect
      : 'none';
  return {
    effect,
    imageUrl: typeof r.imageUrl === 'string' ? r.imageUrl.slice(0, 400000) : '',
    gradientCss: typeof r.gradientCss === 'string' ? r.gradientCss.slice(0, 300) : '',
    blurPx: typeof r.blurPx === 'number' ? Math.min(24, Math.max(0, r.blurPx)) : 0,
    opacity: typeof r.opacity === 'number' ? Math.min(1, Math.max(0.05, r.opacity)) : 0.35,
    speed: typeof r.speed === 'number' ? Math.min(3, Math.max(0.25, r.speed)) : 1,
    intensity: typeof r.intensity === 'number' ? Math.min(100, Math.max(10, r.intensity)) : 50,
  };
}

const VALID_SLOT_STYLES: GlobalAnimationSlotStyle[] = [
  'none',
  'fade',
  'slide-up',
  'slide-left',
  'zoom',
  'spring-pop',
  'bounce-funny',
  'glow-pulse',
];

export function normalizeGlobalAnimationSlots(raw: unknown): GlobalAnimationSlotsMap {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const result = {} as GlobalAnimationSlotsMap;
  (Object.keys(DEFAULT_GLOBAL_ANIMATION_SLOTS) as GlobalAnimationSlotKey[]).forEach((slotKey) => {
    const def = DEFAULT_GLOBAL_ANIMATION_SLOTS[slotKey];
    const item = src[slotKey] && typeof src[slotKey] === 'object'
      ? (src[slotKey] as Record<string, unknown>)
      : {};
    const styleStr = String(item.style || def.style) as GlobalAnimationSlotStyle;
    const config: GlobalAnimationSlotConfig = {
      enabled: typeof item.enabled === 'boolean' ? item.enabled : def.enabled,
      style: VALID_SLOT_STYLES.includes(styleStr) ? styleStr : def.style,
      speed:
        typeof item.speed === 'number' && Number.isFinite(item.speed)
          ? Math.min(2.5, Math.max(0.4, item.speed))
          : def.speed,
      durationMs:
        typeof item.durationMs === 'number' && Number.isFinite(item.durationMs)
          ? Math.min(1000, Math.max(80, item.durationMs))
          : def.durationMs,
    };
    result[slotKey] = config;
  });
  return result;
}

const VALID_LOADER_STYLES: AppLoaderStyle[] = [
  'spinner',
  'dots',
  'pulse-ring',
  'orbit',
  'bar',
  'skeleton',
];

export function normalizeLoadingControl(raw: unknown): AppLoadingControlConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const styleStr = String(src.loaderStyle || DEFAULT_APP_LOADING_CONTROL.loaderStyle) as AppLoaderStyle;
  const accentRaw = typeof src.accentColor === 'string' ? src.accentColor.trim() : '';
  const cornerPosRaw = String(src.cornerPosition || 'top-right');
  const cornerPosition: NonNullable<AppLoadingControlConfig['cornerPosition']> =
    cornerPosRaw === 'top-left' ||
    cornerPosRaw === 'bottom-right' ||
    cornerPosRaw === 'bottom-left' ||
    cornerPosRaw === 'top-right'
      ? cornerPosRaw
      : 'top-right';
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_APP_LOADING_CONTROL.enabled,
    loaderStyle: VALID_LOADER_STYLES.includes(styleStr)
      ? styleStr
      : DEFAULT_APP_LOADING_CONTROL.loaderStyle,
    loadingText:
      typeof src.loadingText === 'string'
        ? src.loadingText.trim().slice(0, 80)
        : DEFAULT_APP_LOADING_CONTROL.loadingText,
    showPercentage:
      typeof src.showPercentage === 'boolean'
        ? src.showPercentage
        : DEFAULT_APP_LOADING_CONTROL.showPercentage,
    skeletonShimmer:
      typeof src.skeletonShimmer === 'boolean'
        ? src.skeletonShimmer
        : DEFAULT_APP_LOADING_CONTROL.skeletonShimmer,
    skeletonSpeed:
      typeof src.skeletonSpeed === 'number' && Number.isFinite(src.skeletonSpeed)
        ? Math.min(2.5, Math.max(0.5, src.skeletonSpeed))
        : DEFAULT_APP_LOADING_CONTROL.skeletonSpeed,
    pullToRefreshAnim:
      typeof src.pullToRefreshAnim === 'boolean'
        ? src.pullToRefreshAnim
        : DEFAULT_APP_LOADING_CONTROL.pullToRefreshAnim,
    accentColor: /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(accentRaw)
      ? accentRaw
      : DEFAULT_APP_LOADING_CONTROL.accentColor,
    cornerLogoEnabled:
      typeof src.cornerLogoEnabled === 'boolean'
        ? src.cornerLogoEnabled
        : DEFAULT_APP_LOADING_CONTROL.cornerLogoEnabled,
    cornerPosition,
    cornerLabel:
      typeof src.cornerLabel === 'string'
        ? src.cornerLabel.trim().slice(0, 32)
        : DEFAULT_APP_LOADING_CONTROL.cornerLabel,
  };
}

export function normalizeInteractionControl(raw: unknown): MicroInteractionControlConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rippleRaw = typeof src.rippleColor === 'string' ? src.rippleColor.trim() : '';
  return {
    ripplesEnabled:
      typeof src.ripplesEnabled === 'boolean'
        ? src.ripplesEnabled
        : DEFAULT_MICRO_INTERACTION_CONTROL.ripplesEnabled,
    rippleColor: /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(rippleRaw)
      ? rippleRaw
      : DEFAULT_MICRO_INTERACTION_CONTROL.rippleColor,
    rippleDurationMs:
      typeof src.rippleDurationMs === 'number' && Number.isFinite(src.rippleDurationMs)
        ? Math.min(800, Math.max(200, Math.round(src.rippleDurationMs)))
        : DEFAULT_MICRO_INTERACTION_CONTROL.rippleDurationMs,
    iconHoverEnabled:
      typeof src.iconHoverEnabled === 'boolean'
        ? src.iconHoverEnabled
        : DEFAULT_MICRO_INTERACTION_CONTROL.iconHoverEnabled,
    messageSendEffect:
      typeof src.messageSendEffect === 'boolean'
        ? src.messageSendEffect
        : DEFAULT_MICRO_INTERACTION_CONTROL.messageSendEffect,
    likeHeartBurst:
      typeof src.likeHeartBurst === 'boolean'
        ? src.likeHeartBurst
        : DEFAULT_MICRO_INTERACTION_CONTROL.likeHeartBurst,
    badgePulseEnabled:
      typeof src.badgePulseEnabled === 'boolean'
        ? src.badgePulseEnabled
        : DEFAULT_MICRO_INTERACTION_CONTROL.badgePulseEnabled,
    cardStaggerEnabled:
      typeof src.cardStaggerEnabled === 'boolean'
        ? src.cardStaggerEnabled
        : DEFAULT_MICRO_INTERACTION_CONTROL.cardStaggerEnabled,
    globalSpeedMultiplier:
      typeof src.globalSpeedMultiplier === 'number' && Number.isFinite(src.globalSpeedMultiplier)
        ? Math.min(2, Math.max(0.5, Math.round(src.globalSpeedMultiplier * 100) / 100))
        : DEFAULT_MICRO_INTERACTION_CONTROL.globalSpeedMultiplier,
  };
}

export function normalizeMotionSystemConfig(raw: unknown): MotionSystemConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const pRaw =
    src.principles && typeof src.principles === 'object'
      ? (src.principles as Record<string, unknown>)
      : {};
  const def = DEFAULT_MOTION_SYSTEM_CONFIG;
  const clampNum = (val: unknown, fallback: number, min: number, max: number, round = false) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const clamped = Math.min(max, Math.max(min, n));
    return round ? Math.round(clamped) : Math.round(clamped * 100) / 100;
  };
  const obj = (v: unknown) =>
    v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const sRaw = obj(pRaw.sinkSpring);
  const plRaw = obj(pRaw.pullResistance);
  const rRaw = obj(pRaw.rollingDigits);
  const lRaw = obj(pRaw.liftReorder);
  const eRaw = obj(pRaw.easeOutNav);
  const dRaw = obj(pRaw.drawWinSuccess);

  return {
    masterEnabled: typeof src.masterEnabled === 'boolean' ? src.masterEnabled : def.masterEnabled,
    speedMultiplier: clampNum(src.speedMultiplier, def.speedMultiplier, 0.5, 2.0),
    intensity: clampNum(src.intensity, def.intensity, 0.25, 1.5),
    respectReducedMotion:
      typeof src.respectReducedMotion === 'boolean'
        ? src.respectReducedMotion
        : def.respectReducedMotion,
    principles: {
      sinkSpring: {
        enabled:
          typeof sRaw.enabled === 'boolean' ? sRaw.enabled : def.principles.sinkSpring.enabled,
        pressScale: clampNum(sRaw.pressScale, def.principles.sinkSpring.pressScale, 0.9, 0.98),
      },
      pullResistance: {
        enabled:
          typeof plRaw.enabled === 'boolean'
            ? plRaw.enabled
            : def.principles.pullResistance.enabled,
        ratio: clampNum(plRaw.ratio, def.principles.pullResistance.ratio, 0.2, 0.55),
      },
      rollingDigits: {
        enabled:
          typeof rRaw.enabled === 'boolean' ? rRaw.enabled : def.principles.rollingDigits.enabled,
        staggerMs: clampNum(rRaw.staggerMs, def.principles.rollingDigits.staggerMs, 40, 160, true),
        durationMs: clampNum(
          rRaw.durationMs,
          def.principles.rollingDigits.durationMs,
          250,
          950,
          true
        ),
      },
      liftReorder: {
        enabled:
          typeof lRaw.enabled === 'boolean' ? lRaw.enabled : def.principles.liftReorder.enabled,
        liftScale: clampNum(lRaw.liftScale, def.principles.liftReorder.liftScale, 1.02, 1.08),
        slideMs: clampNum(lRaw.slideMs, def.principles.liftReorder.slideMs, 120, 350, true),
      },
      easeOutNav: {
        enabled:
          typeof eRaw.enabled === 'boolean' ? eRaw.enabled : def.principles.easeOutNav.enabled,
        durationMs: clampNum(
          eRaw.durationMs,
          def.principles.easeOutNav.durationMs,
          180,
          600,
          true
        ),
      },
      drawWinSuccess: {
        enabled:
          typeof dRaw.enabled === 'boolean' ? dRaw.enabled : def.principles.drawWinSuccess.enabled,
        durationMs: clampNum(
          dRaw.durationMs,
          def.principles.drawWinSuccess.durationMs,
          250,
          800,
          true
        ),
      },
    },
  };
}

const VALID_CHAT_ANIM_STYLES: ChatAnimationLibraryStyle[] = [
  'none',
  'fade',
  'slide',
  'scale',
  'smooth-bounce',
  'soft-pop',
  'subtle-glow',
  'smooth-reveal',
];

export function normalizeChatListAnimationItem(
  raw: unknown,
  fallback: ChatIndividualAnimationItem
): ChatIndividualAnimationItem {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const r = raw as Record<string, unknown>;
  const style = String(r.style || fallback.style) as ChatAnimationLibraryStyle;
  return {
    id: fallback.id,
    name: typeof r.name === 'string' ? r.name : fallback.name,
    enabled: typeof r.enabled === 'boolean' ? r.enabled : fallback.enabled,
    style: VALID_CHAT_ANIM_STYLES.includes(style) ? style : fallback.style,
    speed:
      typeof r.speed === 'number' && Number.isFinite(r.speed)
        ? Math.min(2.5, Math.max(0.25, r.speed))
        : fallback.speed,
    durationMs:
      typeof r.durationMs === 'number' && Number.isFinite(r.durationMs)
        ? Math.min(2000, Math.max(50, r.durationMs))
        : fallback.durationMs,
    intensity:
      typeof r.intensity === 'number' && Number.isFinite(r.intensity)
        ? Math.min(100, Math.max(5, r.intensity))
        : fallback.intensity,
  };
}

export function normalizeChatListAnimationsConfig(raw: unknown): ChatListAnimationConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CHAT_LIST_ANIMATION_CONFIG };
  const r = raw as Record<string, unknown>;
  return {
    enabled:
      typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_CHAT_LIST_ANIMATION_CONFIG.enabled,
    itemEntrance: normalizeChatListAnimationItem(
      r.itemEntrance,
      DEFAULT_CHAT_LIST_ANIMATION_CONFIG.itemEntrance
    ),
    chatOpenTransition: normalizeChatListAnimationItem(
      r.chatOpenTransition,
      DEFAULT_CHAT_LIST_ANIMATION_CONFIG.chatOpenTransition
    ),
    chatCloseTransition: normalizeChatListAnimationItem(
      r.chatCloseTransition,
      DEFAULT_CHAT_LIST_ANIMATION_CONFIG.chatCloseTransition
    ),
    newMessageArrival: normalizeChatListAnimationItem(
      r.newMessageArrival,
      DEFAULT_CHAT_LIST_ANIMATION_CONFIG.newMessageArrival
    ),
    unreadBadge: normalizeChatListAnimationItem(
      r.unreadBadge,
      DEFAULT_CHAT_LIST_ANIMATION_CONFIG.unreadBadge
    ),
    onlineStatus: normalizeChatListAnimationItem(
      r.onlineStatus,
      DEFAULT_CHAT_LIST_ANIMATION_CONFIG.onlineStatus
    ),
    profilePicTransition: normalizeChatListAnimationItem(
      r.profilePicTransition,
      DEFAULT_CHAT_LIST_ANIMATION_CONFIG.profilePicTransition
    ),
    itemPress: normalizeChatListAnimationItem(
      r.itemPress,
      DEFAULT_CHAT_LIST_ANIMATION_CONFIG.itemPress
    ),
    swipeAction: normalizeChatListAnimationItem(
      r.swipeAction,
      DEFAULT_CHAT_LIST_ANIMATION_CONFIG.swipeAction
    ),
    messagePreviewUpdate: normalizeChatListAnimationItem(
      r.messagePreviewUpdate,
      DEFAULT_CHAT_LIST_ANIMATION_CONFIG.messagePreviewUpdate
    ),
    typingIndicator: normalizeChatListAnimationItem(
      r.typingIndicator,
      DEFAULT_CHAT_LIST_ANIMATION_CONFIG.typingIndicator
    ),
    scrollSheen: normalizeChatListAnimationItem(
      r.scrollSheen,
      DEFAULT_CHAT_LIST_ANIMATION_CONFIG.scrollSheen
    ),
    updatedAtMs: typeof r.updatedAtMs === 'number' ? r.updatedAtMs : Date.now(),
  };
}

export function normalizeAppAnimationConfig(raw: Record<string, unknown>): AppAnimationConfig {
  const logoRaw = (raw.logo as Record<string, unknown>) || {};
  const btnRaw = (raw.buttons as Record<string, unknown>) || {};
  const pageRaw = (raw.pageTransition as Record<string, unknown>) || {};
  const bgPerPageRaw = (raw.pageBackgrounds as Record<string, unknown>) || {};
  const pageBackgrounds: Partial<Record<'auth' | 'chats' | 'updates' | 'discover' | 'communities' | 'settings' | 'profile', PageBackgroundConfig>> = {};
  for (const key of ['auth', 'chats', 'updates', 'discover', 'communities', 'settings', 'profile'] as const) {
    if (bgPerPageRaw[key]) {
      pageBackgrounds[key] = normalizePageBg(bgPerPageRaw[key]);
    }
  }

  const nameAnimRaw = (raw.appNameAnim as Record<string, unknown>) || {};
  const validNameStyles: AppNameAnimationStyle[] = [
    'none',
    'slide',
    'push',
    'fade',
    'bounce',
    'zoom',
    'glow',
    'pulse',
    'wave',
    'typewriter',
    'flip',
    'shimmer',
  ];
  const defaultNameAnim = DEFAULT_APP_ANIMATION_CONFIG.appNameAnim || {
    enabled: false,
    style: 'none' as AppNameAnimationStyle,
    speed: 1,
    direction: 'left' as const,
  };

  return {
    enabled:
      typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_APP_ANIMATION_CONFIG.enabled,
    lightweightMode:
      typeof raw.lightweightMode === 'boolean'
        ? raw.lightweightMode
        : DEFAULT_APP_ANIMATION_CONFIG.lightweightMode,
    respectReducedMotion:
      typeof raw.respectReducedMotion === 'boolean'
        ? raw.respectReducedMotion
        : DEFAULT_APP_ANIMATION_CONFIG.respectReducedMotion,
    logo: {
      enabled:
        typeof logoRaw.enabled === 'boolean'
          ? logoRaw.enabled
          : DEFAULT_APP_ANIMATION_CONFIG.logo.enabled,
      style: (['none', 'pulse', 'float', 'spin-slow', 'glow', 'bounce', 'breathe'].includes(
        String(logoRaw.style || '')
      )
        ? String(logoRaw.style)
        : DEFAULT_APP_ANIMATION_CONFIG.logo.style) as AppAnimationConfig['logo']['style'],
      sizeScale:
        typeof logoRaw.sizeScale === 'number'
          ? Math.min(1.6, Math.max(0.6, logoRaw.sizeScale))
          : DEFAULT_APP_ANIMATION_CONFIG.logo.sizeScale,
      position: (['left', 'center', 'floating'].includes(String(logoRaw.position || ''))
        ? String(logoRaw.position)
        : DEFAULT_APP_ANIMATION_CONFIG.logo.position) as AppAnimationConfig['logo']['position'],
      speed:
        typeof logoRaw.speed === 'number'
          ? Math.min(3, Math.max(0.25, logoRaw.speed))
          : DEFAULT_APP_ANIMATION_CONFIG.logo.speed,
    },
    appNameAnim: {
      enabled:
        typeof nameAnimRaw.enabled === 'boolean' ? nameAnimRaw.enabled : defaultNameAnim.enabled,
      style: (validNameStyles.includes(String(nameAnimRaw.style || '') as AppNameAnimationStyle)
        ? String(nameAnimRaw.style)
        : defaultNameAnim.style) as AppNameAnimationStyle,
      speed:
        typeof nameAnimRaw.speed === 'number'
          ? Math.min(3, Math.max(0.25, nameAnimRaw.speed))
          : defaultNameAnim.speed,
      direction: (['left', 'right', 'up', 'down'].includes(String(nameAnimRaw.direction || ''))
        ? String(nameAnimRaw.direction)
        : defaultNameAnim.direction) as 'left' | 'right' | 'up' | 'down',
    },
    globalBackground: normalizePageBg(raw.globalBackground),
    pageBackgrounds,
    buttons: {
      enabled:
        typeof btnRaw.enabled === 'boolean'
          ? btnRaw.enabled
          : DEFAULT_APP_ANIMATION_CONFIG.buttons.enabled,
      style: (['none', 'smooth-lift', 'glow', 'ripple', 'float', 'spring'].includes(
        String(btnRaw.style || '')
      )
        ? String(btnRaw.style)
        : DEFAULT_APP_ANIMATION_CONFIG.buttons.style) as AppAnimationConfig['buttons']['style'],
      durationMs:
        typeof btnRaw.durationMs === 'number'
          ? Math.min(1200, Math.max(80, btnRaw.durationMs))
          : DEFAULT_APP_ANIMATION_CONFIG.buttons.durationMs,
      intensity:
        typeof btnRaw.intensity === 'number'
          ? Math.min(100, Math.max(10, btnRaw.intensity))
          : DEFAULT_APP_ANIMATION_CONFIG.buttons.intensity,
    },
    pageTransition: {
      enabled:
        typeof pageRaw.enabled === 'boolean'
          ? pageRaw.enabled
          : DEFAULT_APP_ANIMATION_CONFIG.pageTransition.enabled,
      style: (['none', 'fade', 'slide', 'zoom', 'smooth-up'].includes(
        String(pageRaw.style || '')
      )
        ? String(pageRaw.style)
        : DEFAULT_APP_ANIMATION_CONFIG.pageTransition.style) as AppAnimationConfig['pageTransition']['style'],
      durationMs:
        typeof pageRaw.durationMs === 'number'
          ? Math.min(1000, Math.max(80, pageRaw.durationMs))
          : DEFAULT_APP_ANIMATION_CONFIG.pageTransition.durationMs,
    },
    globalAnimations: normalizeGlobalAnimationSlots(raw.globalAnimations),
    loadingControl: normalizeLoadingControl(raw.loadingControl),
    interactionControl: normalizeInteractionControl(raw.interactionControl),
    chatListAnimations: normalizeChatListAnimationsConfig(raw.chatListAnimations),
    motionSystem: normalizeMotionSystemConfig(raw.motionSystem),
    rules: Array.isArray(raw.rules) ? (raw.rules as AppAnimationConfig['rules']).slice(0, 24) : [],
    updatedAtMs: typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : toMillis(raw.updatedAt),
  };
}

export function subscribeToBrandingAnimationsConfig(
  callback: (cfg: AppAnimationConfig) => void
): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'branding_animations'),
    (snap) => {
      if (!snap.exists()) {
        callback({ ...DEFAULT_APP_ANIMATION_CONFIG });
        return;
      }
      callback(normalizeAppAnimationConfig(snap.data()));
    },
    () => callback({ ...DEFAULT_APP_ANIMATION_CONFIG })
  );
}

export async function saveMotionSystemViaBackend(
  config: AppAnimationConfig
): Promise<MotionSystemConfig> {
  const cleanMotion = normalizeMotionSystemConfig(config.motionSystem);
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  if (!token) {
    throw new Error('Authentication required to update motion controls.');
  }
  const res = await fetch('/api/admin/motion-config', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      motionSystem: cleanMotion,
      enabled: Boolean(config.enabled && cleanMotion.masterEnabled),
      respectReducedMotion: Boolean(cleanMotion.respectReducedMotion),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    motionSystem?: MotionSystemConfig;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Server rejected motion configuration update.');
  }
  return normalizeMotionSystemConfig(data.motionSystem || cleanMotion);
}

export async function saveBrandingAnimationsConfig(config: AppAnimationConfig): Promise<void> {
  const path = 'app_config/branding_animations';
  const cleanMotion = normalizeMotionSystemConfig(config.motionSystem);
  const payload = {
    enabled: Boolean(config.enabled && cleanMotion.masterEnabled),
    lightweightMode: Boolean(config.lightweightMode),
    respectReducedMotion: Boolean(config.respectReducedMotion && cleanMotion.respectReducedMotion),
    logo: config.logo || DEFAULT_APP_ANIMATION_CONFIG.logo,
    appNameAnim: config.appNameAnim || DEFAULT_APP_ANIMATION_CONFIG.appNameAnim,
    globalBackground: config.globalBackground || DEFAULT_APP_ANIMATION_CONFIG.globalBackground,
    pageBackgrounds: config.pageBackgrounds || {},
    buttons: config.buttons || DEFAULT_APP_ANIMATION_CONFIG.buttons,
    pageTransition: config.pageTransition || DEFAULT_APP_ANIMATION_CONFIG.pageTransition,
    globalAnimations: normalizeGlobalAnimationSlots(config.globalAnimations),
    loadingControl: normalizeLoadingControl(config.loadingControl),
    interactionControl: normalizeInteractionControl(config.interactionControl),
    chatListAnimations: normalizeChatListAnimationsConfig(config.chatListAnimations),
    motionSystem: cleanMotion,
    rules: Array.isArray(config.rules) ? config.rules.slice(0, 24) : [],
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'app_config', 'branding_animations'), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveChatListAnimationsConfig(
  chatListAnimations: ChatListAnimationConfig
): Promise<void> {
  const path = 'app_config/branding_animations';
  const cleanChatAnimations = normalizeChatListAnimationsConfig(chatListAnimations);
  try {
    await setDoc(
      doc(db, 'app_config', 'branding_animations'),
      {
        chatListAnimations: cleanChatAnimations,
        updatedAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function uploadBrandingMediaAsset(
  uid: string,
  file: File,
  kind: 'logo' | 'bg' | 'splash'
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Only image assets are supported.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Asset exceeds 10 MB limit.');
  }
  // Prepare instant client-side compressed asset so adding backgrounds never stalls behind a slow loader
  const maxDim = kind === 'logo' ? 512 : 960;
  let inlineDataUrl = '';
  try {
    inlineDataUrl = await compressImageFile(file, maxDim, 0.78);
    if (inlineDataUrl.length > 360000) {
      inlineDataUrl = await compressImageFile(file, 720, 0.62);
    }
  } catch {
    inlineDataUrl = '';
  }

  const safeName = (file.name || 'asset.png').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
  const path = `branding_assets/${uid}/${kind}_${Date.now()}_${safeName}`;
  try {
    return await new Promise<string>((resolve, reject) => {
      const storageRef = ref(storage, path);
      const task = uploadBytesResumable(storageRef, file, { contentType: file.type || 'image/png' });
      const timer = window.setTimeout(() => {
        try {
          task.cancel();
        } catch {
          // ignore
        }
        reject(new Error('Storage upload timed out.'));
      }, 2200);
      task.on(
        'state_changed',
        () => {},
        (err) => {
          window.clearTimeout(timer);
          reject(err);
        },
        async () => {
          window.clearTimeout(timer);
          try {
            resolve(await getDownloadURL(task.snapshot.ref));
          } catch (e) {
            reject(e);
          }
        }
      );
    });
  } catch {
    if (inlineDataUrl && inlineDataUrl.length <= 360000) {
      return inlineDataUrl;
    }
    const fallbackData = await compressImageFile(file, 640, 0.56);
    if (fallbackData.length <= 380000) return fallbackData;
    throw new Error('Image is too large after compression. Please use a smaller image.');
  }
}

export async function createBrandingSnapshot(params: {
  label: string;
  branding: AppBrandingConfig;
  splashConfig: SplashScreenConfig;
  animationConfig: AppAnimationConfig;
  createdByEmail?: string;
}): Promise<BrandingSnapshotRecord> {
  const uid = auth.currentUser?.uid || 'admin';
  const nowMs = Date.now();
  const revTs = String(Math.max(0, 9999999999999 - nowMs)).padStart(13, '0');
  const id = `bs_${revTs}_${Math.random().toString(36).slice(2, 6)}`;
  const record: Record<string, unknown> = {
    id,
    label: (params.label || 'Branding & Animation Snapshot').slice(0, 80),
    branding: params.branding,
    splashConfig: params.splashConfig,
    animationConfig: params.animationConfig,
    createdByUid: uid,
    createdByEmail: (params.createdByEmail || '').slice(0, 120),
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'branding_history', id), record);
    return {
      id,
      label: String(record.label),
      branding: params.branding,
      splashConfig: params.splashConfig,
      animationConfig: params.animationConfig,
      createdByUid: uid,
      createdByEmail: params.createdByEmail,
      createdAtMs: nowMs,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `branding_history/${id}`);
  }
}

export async function fetchBrandingSnapshots(maxCount = 20): Promise<BrandingSnapshotRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'branding_history'), limit(maxCount)));
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          label: String(data.label || 'Saved Snapshot'),
          branding: data.branding as AppBrandingConfig,
          splashConfig: data.splashConfig as SplashScreenConfig,
          animationConfig: normalizeAppAnimationConfig(
            (data.animationConfig as Record<string, unknown>) || {}
          ),
          createdByUid: String(data.createdByUid || ''),
          createdByEmail: typeof data.createdByEmail === 'string' ? data.createdByEmail : undefined,
          createdAtMs:
            typeof data.createdAtMs === 'number' ? data.createdAtMs : toMillis(data.createdAt),
        } as BrandingSnapshotRecord;
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'branding_history');
  }
}
