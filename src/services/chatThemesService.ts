import {
  addDoc,
  collection,
  deleteField,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  sanitizeUploadFileName,
  startResumableStorageUpload,
  validateMediaUpload,
} from './resumableMediaUpload';
import {
  compressChatWallpaperFile,
  isSafeCustomImageUrl,
} from './experienceCenterService';
import type { ChatCustomizationPrefs, PerChatUniversePrefs } from '../types';

// ---------------------------------------------------------------------------
// Core Types
// ---------------------------------------------------------------------------

export type NexusThemeCategory =
  | 'Classic'
  | 'Nature'
  | 'Neon'
  | 'Minimal'
  | 'Luxury'
  | 'Gaming'
  | 'Animated'
  | 'Seasonal';

export const NEXUS_THEME_CATEGORIES: NexusThemeCategory[] = [
  'Classic',
  'Nature',
  'Neon',
  'Minimal',
  'Luxury',
  'Gaming',
  'Animated',
  'Seasonal',
];

export type NexusThemeFontId =
  | 'default'
  | 'rounded'
  | 'serif'
  | 'mono'
  | 'modern'
  | 'handwriting';

export type NexusEmojiStyleId =
  | 'native'
  | 'large'
  | 'compact'
  | 'bouncy';

export type NexusThemeAnimationId =
  | 'none'
  | 'aurora'
  | 'bubbles'
  | 'starfield'
  | 'fireflies'
  | 'snow'
  | 'neon_pulse'
  | 'gradient_drift';

export type NexusThemeTier = 'free' | 'vip';

export interface NexusChatThemeItem {
  id: string;
  name: string;
  category: NexusThemeCategory;
  tier: NexusThemeTier;
  xpCost?: number;
  description: string;
  previewEmoji: string;
  isLight?: boolean;
  published: boolean;
  isBuiltIn?: boolean;
  backgroundColor: string;
  backgroundCss: string;
  headerColor: string;
  headerTextColor?: string;
  sentBubbleColor: string;
  sentTextColor?: string;
  receivedBubbleColor: string;
  receivedTextColor?: string;
  accentColor: string;
  fontStyle?: NexusThemeFontId;
  emojiStyle?: NexusEmojiStyleId;
  animationEffect?: NexusThemeAnimationId;
  wallpaperUrl?: string;
  wallpaperOpacity?: number; // 0..100
  wallpaperBrightness?: number; // 40..140
  estimatedBytes?: number;
  updatedAtMs?: number;
  updatedByUid?: string;
}

export interface NexusBuiltInWallpaper {
  id: string;
  name: string;
  category: NexusThemeCategory;
  backgroundCss: string;
  baseColor: string;
  isLight?: boolean;
  tier: NexusThemeTier;
  enabled?: boolean;
}

export interface SharedChatThemeRecord {
  status: 'pending' | 'approved' | 'declined';
  proposedByUid: string;
  proposedByName: string;
  approvedByUid?: string;
  approvedByName?: string;
  proposedAtMs: number;
  updatedAtMs: number;
  theme: {
    presetThemeId?: string;
    themeName?: string;
    gradientPresetId?: string;
    customBgColor?: string;
    customWallpaperUrl?: string;
    wallpaperBrightness?: number;
    wallpaperOpacity?: number;
    sentBubbleColor?: string;
    receivedBubbleColor?: string;
    headerColor?: string;
    fontStyle?: NexusThemeFontId;
    fontSize?: 'Small' | 'Medium' | 'Large';
    emojiStyle?: NexusEmojiStyleId;
    animationEffect?: NexusThemeAnimationId;
  };
}

export interface ThemeFontOptionConfig {
  id: NexusThemeFontId;
  label: string;
  sample: string;
  cssFamily: string;
  enabled: boolean;
}

export interface ChatThemesAdminConfig {
  // Box 1: Theme System Settings
  systemEnabled: boolean;
  allowIndividualChatThemes: boolean;
  defaultThemeId: string;
  maintenanceBanner: string;
  // Box 2: Free Theme Manager
  freeThemesEnabled: boolean;
  disabledFreeThemeIds: string[];
  // Box 3: VIP Theme Manager
  vipThemesEnabled: boolean;
  disabledVipThemeIds: string[];
  requireActiveSubscriptionForVip: boolean;
  // Box 4: Theme Upload Center
  uploadsEnabled: boolean;
  maxUploadSizeMb: number;
  // Box 5: Wallpaper Manager
  wallpapersEnabled: boolean;
  allowCustomGalleryUpload: boolean;
  allowBuiltInWallpapers: boolean;
  disabledWallpaperIds: string[];
  // Box 6: Gradient Theme Manager
  gradientsEnabled: boolean;
  allowCustomGradients: boolean;
  // Box 7: Animated Theme Manager
  animatedThemesEnabled: boolean;
  disabledAnimations: NexusThemeAnimationId[];
  // Box 8: Custom Font Manager
  customFontsEnabled: boolean;
  disabledFonts: NexusThemeFontId[];
  // Box 9: Theme Pricing & XP
  pricingEnabled: boolean;
  vipBadgeRequired: boolean;
  defaultVipXpPrice: number;
  xpUnlockNotice: string;
  // Box 10: User Theme Permissions
  permissionsEnabled: boolean;
  allowBubbleColorChange: boolean;
  allowHeaderColorChange: boolean;
  allowTextSizeChange: boolean;
  allowEmojiStyleChange: boolean;
  allowFreeUsersCustomColors: boolean;
  // Box 11: Shared Theme Settings
  sharedThemesEnabled: boolean;
  requirePeerApprovalForShared: boolean;
  allowGroupsSharedTheme: boolean;
  // Box 12: Theme Usage Analytics
  analyticsEnabled: boolean;
  // Box 13: Theme Reports
  reportsEnabled: boolean;
  // Box 14: Theme Storage Monitor
  storageMonitorEnabled: boolean;
  storageWarningThresholdMb: number;
  // Box 15: Theme Performance Monitor
  performanceMonitorEnabled: boolean;
  forceReducedMotionOnLowEnd: boolean;
  maxParticleCount: number;
  enableOfflineCache: boolean;
  // Meta
  updatedAtMs: number;
  updatedByUid?: string;
}

export interface ThemeUsageAnalyticsSnapshot {
  sampledUsers: number;
  totalPerChatCustomizations: number;
  customWallpaperCount: number;
  estimatedWallpaperBytes: number;
  themeCounts: Record<string, number>;
  animationCounts: Record<string, number>;
  fontCounts: Record<string, number>;
  fetchedAtMs: number;
}

export interface ThemeReportRecord {
  id: string;
  reporterUid: string;
  reporterName?: string;
  themeId?: string;
  themeName?: string;
  reason: string;
  status: string;
  createdAtMs: number;
}

export interface ResolvedExtendedChatTheme {
  activeTheme: NexusChatThemeItem | null;
  containerStyle: Record<string, string>;
  wallpaperImageStyle: Record<string, string> | null;
  wallpaperOverlayOpacity: number;
  headerStyle: Record<string, string>;
  headerTextColor?: string;
  sentBubbleColor?: string;
  sentTextColor?: string;
  receivedBubbleColor?: string;
  receivedTextColor?: string;
  accentColor: string;
  fontFamilyCss: string;
  fontStyleId: NexusThemeFontId;
  textSizeClass: string;
  emojiStyleId: NexusEmojiStyleId;
  animationEffect: NexusThemeAnimationId;
  animationSuppressedReason?: 'admin_disabled' | 'reduced_motion' | 'low_end';
  isLightTheme: boolean;
}

// ---------------------------------------------------------------------------
// Fonts, Animations & Built-in Wallpapers
// ---------------------------------------------------------------------------

export const THEME_FONT_OPTIONS: ThemeFontOptionConfig[] = [
  {
    id: 'default',
    label: 'Default Sans',
    sample: 'Clean & balanced',
    cssFamily: 'var(--font-sans)',
    enabled: true,
  },
  {
    id: 'modern',
    label: 'Modern Display',
    sample: 'Crisp Messenger look',
    cssFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
    enabled: true,
  },
  {
    id: 'rounded',
    label: 'Soft Rounded',
    sample: 'Friendly & warm',
    cssFamily: 'ui-rounded, "SF Pro Rounded", "Quicksand", system-ui, sans-serif',
    enabled: true,
  },
  {
    id: 'serif',
    label: 'Editorial Serif',
    sample: 'Classic & refined',
    cssFamily: 'Georgia, "Times New Roman", serif',
    enabled: true,
  },
  {
    id: 'mono',
    label: 'Cyber Mono',
    sample: 'Tech & terminal',
    cssFamily: 'var(--font-mono)',
    enabled: true,
  },
  {
    id: 'handwriting',
    label: 'Casual Note',
    sample: 'Playful personal style',
    cssFamily: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive',
    enabled: true,
  },
];

export const THEME_ANIMATION_OPTIONS: Array<{
  id: NexusThemeAnimationId;
  label: string;
  description: string;
  tier: NexusThemeTier;
}> = [
  { id: 'none', label: 'Static', description: 'Zero background motion (best battery)', tier: 'free' },
  { id: 'gradient_drift', label: 'Gradient Drift', description: 'Slow silky color shift', tier: 'free' },
  { id: 'bubbles', label: 'Floating Bubbles', description: 'Gentle rising translucent orbs', tier: 'free' },
  { id: 'aurora', label: 'Northern Aurora', description: 'Smooth shimmering light ribbons', tier: 'vip' },
  { id: 'starfield', label: 'Starfield', description: 'Subtle twinkling night sky', tier: 'vip' },
  { id: 'fireflies', label: 'Forest Fireflies', description: 'Warm drifting glow specks', tier: 'vip' },
  { id: 'snow', label: 'Winter Snowfall', description: 'Soft falling flakes', tier: 'free' },
  { id: 'neon_pulse', label: 'Neon Pulse', description: 'Low-intensity cyber horizon glow', tier: 'vip' },
];

export const THEME_EMOJI_STYLE_OPTIONS: Array<{
  id: NexusEmojiStyleId;
  label: string;
  description: string;
}> = [
  { id: 'native', label: 'Native Standard', description: 'Balanced OS emoji rendering' },
  { id: 'large', label: 'Expressive Large', description: 'Bigger inline & solo emoji' },
  { id: 'compact', label: 'Compact Clean', description: 'Tighter classic chat alignment' },
  { id: 'bouncy', label: 'Animated Pop', description: 'Subtle hover/entry lift on emoji' },
];

export const BUILT_IN_WALLPAPERS: NexusBuiltInWallpaper[] = [
  {
    id: 'wp_obsidian_dots',
    name: 'Obsidian Dots',
    category: 'Classic',
    baseColor: '#0B141A',
    backgroundCss:
      'radial-gradient(rgba(134,150,160,0.14) 1px, transparent 1px), radial-gradient(rgba(37,211,102,0.08) 1px, transparent 1px), linear-gradient(180deg, #0B141A 0%, #091015 100%)',
    tier: 'free',
    enabled: true,
  },
  {
    id: 'wp_emerald_mist',
    name: 'Emerald Mist',
    category: 'Nature',
    baseColor: '#071F19',
    backgroundCss:
      'radial-gradient(circle at 20% 20%, rgba(16,185,129,0.22), transparent 45%), radial-gradient(circle at 80% 75%, rgba(6,182,212,0.18), transparent 48%), linear-gradient(160deg, #051612 0%, #0A2721 100%)',
    tier: 'free',
    enabled: true,
  },
  {
    id: 'wp_ocean_breeze',
    name: 'Ocean Breeze',
    category: 'Nature',
    baseColor: '#062030',
    backgroundCss:
      'radial-gradient(circle at 15% 85%, rgba(14,165,233,0.26), transparent 50%), radial-gradient(circle at 85% 15%, rgba(45,212,191,0.18), transparent 45%), linear-gradient(180deg, #041522 0%, #092B3E 100%)',
    tier: 'free',
    enabled: true,
  },
  {
    id: 'wp_minimal_paper',
    name: 'Warm Paper',
    category: 'Minimal',
    baseColor: '#F3EFE7',
    backgroundCss:
      'radial-gradient(rgba(15,23,42,0.05) 1px, transparent 1px), linear-gradient(180deg, #F7F3EC 0%, #ECE6DA 100%)',
    isLight: true,
    tier: 'free',
    enabled: true,
  },
  {
    id: 'wp_minimal_sky',
    name: 'Cloud Horizon',
    category: 'Minimal',
    baseColor: '#E8F2F8',
    backgroundCss:
      'radial-gradient(circle at 80% 20%, rgba(56,189,248,0.2), transparent 45%), linear-gradient(180deg, #F2F8FC 0%, #DCEBF5 100%)',
    isLight: true,
    tier: 'free',
    enabled: true,
  },
  {
    id: 'wp_neon_grid',
    name: 'Cyber Grid',
    category: 'Neon',
    baseColor: '#09061A',
    backgroundCss:
      'linear-gradient(rgba(168,85,247,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(6,182,212,0.12) 1px, transparent 1px), radial-gradient(circle at 50% 0%, rgba(236,72,153,0.25), transparent 55%), #09061A',
    tier: 'vip',
    enabled: true,
  },
  {
    id: 'wp_luxury_velvet',
    name: 'Royal Velvet',
    category: 'Luxury',
    baseColor: '#160B1E',
    backgroundCss:
      'radial-gradient(circle at 20% 25%, rgba(234,179,8,0.16), transparent 46%), radial-gradient(circle at 85% 80%, rgba(168,85,247,0.18), transparent 48%), linear-gradient(160deg, #0E0713 0%, #1E1028 100%)',
    tier: 'vip',
    enabled: true,
  },
  {
    id: 'wp_gaming_carbon',
    name: 'Tactical Carbon',
    category: 'Gaming',
    baseColor: '#0A0D12',
    backgroundCss:
      'repeating-linear-gradient(45deg, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 2px, transparent 2px, transparent 8px), radial-gradient(circle at 85% 15%, rgba(244,63,94,0.22), transparent 45%), #0A0D12',
    tier: 'vip',
    enabled: true,
  },
  {
    id: 'wp_seasonal_frost',
    name: 'Winter Frost',
    category: 'Seasonal',
    baseColor: '#0C1B2A',
    backgroundCss:
      'radial-gradient(circle at 30% 10%, rgba(186,230,253,0.22), transparent 45%), linear-gradient(180deg, #091522 0%, #102A42 100%)',
    tier: 'free',
    enabled: true,
  },
  {
    id: 'wp_seasonal_sunset',
    name: 'Festival Amber',
    category: 'Seasonal',
    baseColor: '#221118',
    backgroundCss:
      'radial-gradient(circle at 80% 15%, rgba(251,146,60,0.28), transparent 45%), radial-gradient(circle at 15% 85%, rgba(244,63,94,0.22), transparent 50%), linear-gradient(160deg, #1B0D14 0%, #2C1622 100%)',
    tier: 'free',
    enabled: true,
  },
];

// ---------------------------------------------------------------------------
// Curated Built-in Theme Catalog (ALL 8 Categories, Free + VIP)
// ---------------------------------------------------------------------------

export const DEFAULT_NEXUS_CHAT_THEMES: NexusChatThemeItem[] = [
  // Classic
  {
    id: 'nx_classic_dark',
    name: 'NEXUS Classic',
    category: 'Classic',
    tier: 'free',
    description: 'Balanced emerald dark palette tailored for daily messaging.',
    previewEmoji: '💬',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#0B141A',
    backgroundCss: 'linear-gradient(180deg, #0B141A 0%, #0E1A22 100%)',
    headerColor: '#1F2C34',
    headerTextColor: '#E9EDEF',
    sentBubbleColor: '#005C4B',
    sentTextColor: '#E9EDEF',
    receivedBubbleColor: '#202C33',
    receivedTextColor: '#E9EDEF',
    accentColor: '#25D366',
    fontStyle: 'default',
    emojiStyle: 'native',
    animationEffect: 'none',
  },
  {
    id: 'nx_classic_light',
    name: 'Daylight Classic',
    category: 'Classic',
    tier: 'free',
    description: 'Warm sand canvas with crisp emerald outgoing bubbles.',
    previewEmoji: '☀️',
    isLight: true,
    published: true,
    isBuiltIn: true,
    backgroundColor: '#EFEAE2',
    backgroundCss: 'linear-gradient(180deg, #F3EEE6 0%, #EAE3D8 100%)',
    headerColor: '#008069',
    headerTextColor: '#FFFFFF',
    sentBubbleColor: '#D9FDD3',
    sentTextColor: '#111B21',
    receivedBubbleColor: '#FFFFFF',
    receivedTextColor: '#111B21',
    accentColor: '#00A884',
    fontStyle: 'default',
    emojiStyle: 'native',
    animationEffect: 'none',
  },
  {
    id: 'nx_classic_ocean',
    name: 'Messenger Blue',
    category: 'Classic',
    tier: 'free',
    description: 'Signature deep sapphire Messenger aesthetic.',
    previewEmoji: '💙',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#0A1628',
    backgroundCss: 'linear-gradient(160deg, #081221 0%, #0F2340 100%)',
    headerColor: '#0E294B',
    headerTextColor: '#F1F5F9',
    sentBubbleColor: '#006AFF',
    sentTextColor: '#FFFFFF',
    receivedBubbleColor: '#1B2D45',
    receivedTextColor: '#E2E8F0',
    accentColor: '#38BDF8',
    fontStyle: 'modern',
    emojiStyle: 'native',
    animationEffect: 'none',
  },
  // Nature
  {
    id: 'nx_nature_emerald',
    name: 'Rainforest Canopy',
    category: 'Nature',
    tier: 'free',
    description: 'Lush mossy greens with peaceful misty depth.',
    previewEmoji: '🌿',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#061A15',
    backgroundCss:
      'radial-gradient(circle at 20% 25%, rgba(16,185,129,0.22), transparent 48%), linear-gradient(165deg, #051612 0%, #0B2D24 100%)',
    headerColor: '#0A2921',
    headerTextColor: '#ECFDF5',
    sentBubbleColor: '#047857',
    sentTextColor: '#FFFFFF',
    receivedBubbleColor: '#122E27',
    receivedTextColor: '#E2F8F0',
    accentColor: '#34D399',
    fontStyle: 'rounded',
    emojiStyle: 'native',
    animationEffect: 'none',
  },
  {
    id: 'nx_nature_sunset',
    name: 'Canyon Sunset',
    category: 'Nature',
    tier: 'free',
    description: 'Warm amber dusk drifting into plum twilight.',
    previewEmoji: '🌅',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#1E1118',
    backgroundCss:
      'radial-gradient(circle at 80% 18%, rgba(251,146,60,0.28), transparent 46%), linear-gradient(180deg, #1E1118 0%, #2C1520 100%)',
    headerColor: '#2E1621',
    headerTextColor: '#FFF7ED',
    sentBubbleColor: '#C2410C',
    sentTextColor: '#FFFFFF',
    receivedBubbleColor: '#331D28',
    receivedTextColor: '#FDE8E8',
    accentColor: '#FB923C',
    fontStyle: 'modern',
    emojiStyle: 'large',
    animationEffect: 'none',
  },
  {
    id: 'nx_nature_firefly',
    name: 'Firefly Woods',
    category: 'Nature',
    tier: 'vip',
    xpCost: 300,
    description: 'Animated golden fireflies glowing across midnight pines.',
    previewEmoji: '🪲',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#071412',
    backgroundCss:
      'radial-gradient(circle at 30% 80%, rgba(132,204,22,0.16), transparent 50%), linear-gradient(180deg, #050E0D 0%, #0D241E 100%)',
    headerColor: '#0A1F1A',
    headerTextColor: '#ECFCCB',
    sentBubbleColor: '#3F6212',
    sentTextColor: '#F7FEE7',
    receivedBubbleColor: '#132B25',
    receivedTextColor: '#ECFDF5',
    accentColor: '#A3E635',
    fontStyle: 'rounded',
    emojiStyle: 'bouncy',
    animationEffect: 'fireflies',
  },
  // Neon
  {
    id: 'nx_neon_cyber',
    name: 'Cyberpunk Pulse',
    category: 'Neon',
    tier: 'vip',
    xpCost: 500,
    description: 'Electric magenta & cyan glow built for night owls.',
    previewEmoji: '⚡',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#09061A',
    backgroundCss:
      'radial-gradient(circle at 18% 15%, rgba(236,72,153,0.28), transparent 45%), radial-gradient(circle at 82% 85%, rgba(6,182,212,0.24), transparent 45%), #09061A',
    headerColor: '#140C2E',
    headerTextColor: '#F5F3FF',
    sentBubbleColor: '#9333EA',
    sentTextColor: '#FFFFFF',
    receivedBubbleColor: '#1A173B',
    receivedTextColor: '#E0E7FF',
    accentColor: '#22D3EE',
    fontStyle: 'mono',
    emojiStyle: 'bouncy',
    animationEffect: 'neon_pulse',
  },
  {
    id: 'nx_neon_vapor',
    name: 'Neon Lagoon',
    category: 'Neon',
    tier: 'free',
    description: 'Vivid aqua ribbons over deep indigo glass.',
    previewEmoji: '💎',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#071326',
    backgroundCss:
      'linear-gradient(155deg, #061428 0%, #0D2245 55%, #072A33 100%)',
    headerColor: '#0B1E3B',
    headerTextColor: '#ECFEFF',
    sentBubbleColor: '#0891B2',
    sentTextColor: '#FFFFFF',
    receivedBubbleColor: '#152A4A',
    receivedTextColor: '#E0F2FE',
    accentColor: '#06B6D4',
    fontStyle: 'modern',
    emojiStyle: 'native',
    animationEffect: 'none',
  },
  // Minimal
  {
    id: 'nx_minimal_slate',
    name: 'Pure Slate',
    category: 'Minimal',
    tier: 'free',
    description: 'Distraction-free neutral charcoal focus theme.',
    previewEmoji: '🖤',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#0F1318',
    backgroundCss: 'linear-gradient(180deg, #0F1318 0%, #141920 100%)',
    headerColor: '#161C24',
    headerTextColor: '#F1F5F9',
    sentBubbleColor: '#2B3544',
    sentTextColor: '#F8FAFC',
    receivedBubbleColor: '#1B222C',
    receivedTextColor: '#E2E8F0',
    accentColor: '#94A3B8',
    fontStyle: 'modern',
    emojiStyle: 'compact',
    animationEffect: 'none',
  },
  {
    id: 'nx_minimal_cream',
    name: 'Ivory Minimal',
    category: 'Minimal',
    tier: 'free',
    description: 'Airy editorial paper layout with soft contrast.',
    previewEmoji: '🤍',
    isLight: true,
    published: true,
    isBuiltIn: true,
    backgroundColor: '#F8F6F1',
    backgroundCss: 'linear-gradient(180deg, #FCFBF8 0%, #F2EEE7 100%)',
    headerColor: '#FFFFFF',
    headerTextColor: '#18181B',
    sentBubbleColor: '#18181B',
    sentTextColor: '#FAFAFA',
    receivedBubbleColor: '#FFFFFF',
    receivedTextColor: '#18181B',
    accentColor: '#52525B',
    fontStyle: 'serif',
    emojiStyle: 'compact',
    animationEffect: 'none',
  },
  // Luxury
  {
    id: 'nx_luxury_gold',
    name: 'Obsidian Gold',
    category: 'Luxury',
    tier: 'vip',
    xpCost: 800,
    description: 'Matte onyx canvas finished with warm champagne gold.',
    previewEmoji: '👑',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#0B0A08',
    backgroundCss:
      'radial-gradient(circle at 80% 15%, rgba(234,179,8,0.18), transparent 46%), linear-gradient(160deg, #080706 0%, #17130C 100%)',
    headerColor: '#16120B',
    headerTextColor: '#FEF9C3',
    sentBubbleColor: '#854D0E',
    sentTextColor: '#FEFCE8',
    receivedBubbleColor: '#1E1A14',
    receivedTextColor: '#F5F5F4',
    accentColor: '#FACC15',
    fontStyle: 'serif',
    emojiStyle: 'native',
    animationEffect: 'starfield',
  },
  {
    id: 'nx_luxury_royal',
    name: 'Royal Amethyst',
    category: 'Luxury',
    tier: 'vip',
    xpCost: 650,
    description: 'Deep velvet plum paired with silk violet highlights.',
    previewEmoji: '💜',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#14091E',
    backgroundCss:
      'radial-gradient(circle at 20% 20%, rgba(168,85,247,0.22), transparent 48%), linear-gradient(160deg, #100719 0%, #241236 100%)',
    headerColor: '#1C0E2B',
    headerTextColor: '#FAF5FF',
    sentBubbleColor: '#6D28D9',
    sentTextColor: '#FFFFFF',
    receivedBubbleColor: '#26173A',
    receivedTextColor: '#F3E8FF',
    accentColor: '#C084FC',
    fontStyle: 'serif',
    emojiStyle: 'native',
    animationEffect: 'none',
  },
  // Gaming
  {
    id: 'nx_gaming_crimson',
    name: 'Arena Crimson',
    category: 'Gaming',
    tier: 'free',
    description: 'High-contrast tactical carbon with crimson team bubbles.',
    previewEmoji: '🎮',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#0E0A0D',
    backgroundCss:
      'radial-gradient(circle at 85% 20%, rgba(244,63,94,0.24), transparent 48%), linear-gradient(180deg, #0D090C 0%, #191016 100%)',
    headerColor: '#1C1016',
    headerTextColor: '#FFE4E6',
    sentBubbleColor: '#BE123C',
    sentTextColor: '#FFFFFF',
    receivedBubbleColor: '#231921',
    receivedTextColor: '#F8FAFC',
    accentColor: '#FB7185',
    fontStyle: 'mono',
    emojiStyle: 'bouncy',
    animationEffect: 'none',
  },
  {
    id: 'nx_gaming_esports',
    name: 'Esports Matrix',
    category: 'Gaming',
    tier: 'vip',
    xpCost: 450,
    description: 'HUD green glow with sleek mono typography.',
    previewEmoji: '🕹️',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#060F0B',
    backgroundCss:
      'radial-gradient(circle at 50% 0%, rgba(34,197,94,0.2), transparent 50%), linear-gradient(180deg, #050D09 0%, #0A1B13 100%)',
    headerColor: '#091A12',
    headerTextColor: '#DCFCE7',
    sentBubbleColor: '#15803D',
    sentTextColor: '#F0FDF4',
    receivedBubbleColor: '#10241A',
    receivedTextColor: '#DCFCE7',
    accentColor: '#4ADE80',
    fontStyle: 'mono',
    emojiStyle: 'bouncy',
    animationEffect: 'neon_pulse',
  },
  // Animated
  {
    id: 'nx_anim_aurora',
    name: 'Aurora Drift',
    category: 'Animated',
    tier: 'vip',
    xpCost: 550,
    description: 'Weightless northern lights rippling quietly behind chats.',
    previewEmoji: '🌌',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#06121C',
    backgroundCss:
      'linear-gradient(135deg, #06131E 0%, #0D2D36 50%, #191B3A 100%)',
    headerColor: '#0A1E2B',
    headerTextColor: '#ECFEFF',
    sentBubbleColor: '#0F766E',
    sentTextColor: '#FFFFFF',
    receivedBubbleColor: '#142938',
    receivedTextColor: '#E0F2FE',
    accentColor: '#2DD4BF',
    fontStyle: 'modern',
    emojiStyle: 'native',
    animationEffect: 'aurora',
  },
  {
    id: 'nx_anim_bubbles',
    name: 'Bubble Soda',
    category: 'Animated',
    tier: 'free',
    description: 'Playful rising translucent bubbles with soft indigo tint.',
    previewEmoji: '🫧',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#0B162C',
    backgroundCss:
      'linear-gradient(160deg, #091326 0%, #16234B 55%, #1E1842 100%)',
    headerColor: '#101D38',
    headerTextColor: '#EEF2FF',
    sentBubbleColor: '#4F46E5',
    sentTextColor: '#FFFFFF',
    receivedBubbleColor: '#1C2A4D',
    receivedTextColor: '#E0E7FF',
    accentColor: '#818CF8',
    fontStyle: 'rounded',
    emojiStyle: 'large',
    animationEffect: 'bubbles',
  },
  {
    id: 'nx_anim_starfield',
    name: 'Midnight Galaxy',
    category: 'Animated',
    tier: 'vip',
    xpCost: 500,
    description: 'Softly twinkling deep-space stars built with GPU CSS.',
    previewEmoji: '✨',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#050814',
    backgroundCss:
      'radial-gradient(circle at 75% 20%, rgba(99,102,241,0.22), transparent 45%), linear-gradient(180deg, #04060F 0%, #0B1028 100%)',
    headerColor: '#0B1024',
    headerTextColor: '#EEF2FF',
    sentBubbleColor: '#4338CA',
    sentTextColor: '#FFFFFF',
    receivedBubbleColor: '#151B36',
    receivedTextColor: '#E2E8F0',
    accentColor: '#A5B4FC',
    fontStyle: 'modern',
    emojiStyle: 'native',
    animationEffect: 'starfield',
  },
  // Seasonal
  {
    id: 'nx_season_snow',
    name: 'Winter Snow',
    category: 'Seasonal',
    tier: 'free',
    description: 'Cozy arctic blue night with gentle falling snowflakes.',
    previewEmoji: '❄️',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#0B1B2B',
    backgroundCss:
      'radial-gradient(circle at 50% 0%, rgba(186,230,253,0.22), transparent 50%), linear-gradient(180deg, #091522 0%, #122B42 100%)',
    headerColor: '#0E2235',
    headerTextColor: '#F0F9FF',
    sentBubbleColor: '#0369A1',
    sentTextColor: '#FFFFFF',
    receivedBubbleColor: '#16314A',
    receivedTextColor: '#E0F2FE',
    accentColor: '#7DD3FC',
    fontStyle: 'rounded',
    emojiStyle: 'large',
    animationEffect: 'snow',
  },
  {
    id: 'nx_season_rose',
    name: 'Valentine Rose',
    category: 'Seasonal',
    tier: 'free',
    description: 'Soft rose velvet paired with floating glow gradients.',
    previewEmoji: '🌹',
    published: true,
    isBuiltIn: true,
    backgroundColor: '#210D16',
    backgroundCss:
      'radial-gradient(circle at 25% 25%, rgba(244,63,94,0.26), transparent 46%), linear-gradient(160deg, #1B0A12 0%, #311424 100%)',
    headerColor: '#290F1C',
    headerTextColor: '#FFF1F2',
    sentBubbleColor: '#E11D48',
    sentTextColor: '#FFFFFF',
    receivedBubbleColor: '#361828',
    receivedTextColor: '#FFE4E6',
    accentColor: '#FDA4AF',
    fontStyle: 'handwriting',
    emojiStyle: 'large',
    animationEffect: 'gradient_drift',
  },
];

// ---------------------------------------------------------------------------
// Default Admin Configuration (ALL 15 separate boxes)
// ---------------------------------------------------------------------------

export const DEFAULT_CHAT_THEMES_ADMIN_CONFIG: ChatThemesAdminConfig = {
  // 1
  systemEnabled: true,
  allowIndividualChatThemes: true,
  defaultThemeId: 'nx_classic_dark',
  maintenanceBanner: '',
  // 2
  freeThemesEnabled: true,
  disabledFreeThemeIds: [],
  // 3
  vipThemesEnabled: true,
  disabledVipThemeIds: [],
  requireActiveSubscriptionForVip: true,
  // 4
  uploadsEnabled: true,
  maxUploadSizeMb: 5,
  // 5
  wallpapersEnabled: true,
  allowCustomGalleryUpload: true,
  allowBuiltInWallpapers: true,
  disabledWallpaperIds: [],
  // 6
  gradientsEnabled: true,
  allowCustomGradients: true,
  // 7
  animatedThemesEnabled: true,
  disabledAnimations: [],
  // 8
  customFontsEnabled: true,
  disabledFonts: [],
  // 9
  pricingEnabled: true,
  vipBadgeRequired: true,
  defaultVipXpPrice: 500,
  xpUnlockNotice: 'VIP themes unlock automatically with an active NEXUS VIP subscription.',
  // 10
  permissionsEnabled: true,
  allowBubbleColorChange: true,
  allowHeaderColorChange: true,
  allowTextSizeChange: true,
  allowEmojiStyleChange: true,
  allowFreeUsersCustomColors: true,
  // 11
  sharedThemesEnabled: true,
  requirePeerApprovalForShared: true,
  allowGroupsSharedTheme: true,
  // 12
  analyticsEnabled: true,
  // 13
  reportsEnabled: true,
  // 14
  storageMonitorEnabled: true,
  storageWarningThresholdMb: 100,
  // 15
  performanceMonitorEnabled: true,
  forceReducedMotionOnLowEnd: true,
  maxParticleCount: 16,
  enableOfflineCache: true,
  updatedAtMs: 0,
};

// ---------------------------------------------------------------------------
// Local Offline Caching
// ---------------------------------------------------------------------------

const LS_CONFIG_KEY = 'nx_chat_themes_config_v1';
const LS_CATALOG_KEY = 'nx_chat_themes_catalog_v1';

function readJsonCache<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJsonCache(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function normalizeChatThemesAdminConfig(
  raw?: Partial<ChatThemesAdminConfig> | null
): ChatThemesAdminConfig {
  const d = DEFAULT_CHAT_THEMES_ADMIN_CONFIG;
  if (!raw) return { ...d };
  return {
    systemEnabled: typeof raw.systemEnabled === 'boolean' ? raw.systemEnabled : d.systemEnabled,
    allowIndividualChatThemes:
      typeof raw.allowIndividualChatThemes === 'boolean'
        ? raw.allowIndividualChatThemes
        : d.allowIndividualChatThemes,
    defaultThemeId:
      typeof raw.defaultThemeId === 'string' && raw.defaultThemeId.trim()
        ? raw.defaultThemeId.trim()
        : d.defaultThemeId,
    maintenanceBanner:
      typeof raw.maintenanceBanner === 'string' ? raw.maintenanceBanner.slice(0, 200) : '',
    freeThemesEnabled:
      typeof raw.freeThemesEnabled === 'boolean' ? raw.freeThemesEnabled : d.freeThemesEnabled,
    disabledFreeThemeIds: Array.isArray(raw.disabledFreeThemeIds)
      ? raw.disabledFreeThemeIds.filter((x) => typeof x === 'string')
      : [],
    vipThemesEnabled:
      typeof raw.vipThemesEnabled === 'boolean' ? raw.vipThemesEnabled : d.vipThemesEnabled,
    disabledVipThemeIds: Array.isArray(raw.disabledVipThemeIds)
      ? raw.disabledVipThemeIds.filter((x) => typeof x === 'string')
      : [],
    requireActiveSubscriptionForVip:
      typeof raw.requireActiveSubscriptionForVip === 'boolean'
        ? raw.requireActiveSubscriptionForVip
        : d.requireActiveSubscriptionForVip,
    uploadsEnabled:
      typeof raw.uploadsEnabled === 'boolean' ? raw.uploadsEnabled : d.uploadsEnabled,
    maxUploadSizeMb: Math.max(1, Math.min(15, Number(raw.maxUploadSizeMb) || d.maxUploadSizeMb)),
    wallpapersEnabled:
      typeof raw.wallpapersEnabled === 'boolean' ? raw.wallpapersEnabled : d.wallpapersEnabled,
    allowCustomGalleryUpload:
      typeof raw.allowCustomGalleryUpload === 'boolean'
        ? raw.allowCustomGalleryUpload
        : d.allowCustomGalleryUpload,
    allowBuiltInWallpapers:
      typeof raw.allowBuiltInWallpapers === 'boolean'
        ? raw.allowBuiltInWallpapers
        : d.allowBuiltInWallpapers,
    disabledWallpaperIds: Array.isArray(raw.disabledWallpaperIds)
      ? raw.disabledWallpaperIds.filter((x) => typeof x === 'string')
      : [],
    gradientsEnabled:
      typeof raw.gradientsEnabled === 'boolean' ? raw.gradientsEnabled : d.gradientsEnabled,
    allowCustomGradients:
      typeof raw.allowCustomGradients === 'boolean'
        ? raw.allowCustomGradients
        : d.allowCustomGradients,
    animatedThemesEnabled:
      typeof raw.animatedThemesEnabled === 'boolean'
        ? raw.animatedThemesEnabled
        : d.animatedThemesEnabled,
    disabledAnimations: Array.isArray(raw.disabledAnimations)
      ? (raw.disabledAnimations.filter((x) => typeof x === 'string') as NexusThemeAnimationId[])
      : [],
    customFontsEnabled:
      typeof raw.customFontsEnabled === 'boolean' ? raw.customFontsEnabled : d.customFontsEnabled,
    disabledFonts: Array.isArray(raw.disabledFonts)
      ? (raw.disabledFonts.filter((x) => typeof x === 'string') as NexusThemeFontId[])
      : [],
    pricingEnabled:
      typeof raw.pricingEnabled === 'boolean' ? raw.pricingEnabled : d.pricingEnabled,
    vipBadgeRequired:
      typeof raw.vipBadgeRequired === 'boolean' ? raw.vipBadgeRequired : d.vipBadgeRequired,
    defaultVipXpPrice: Math.max(0, Math.min(50000, Number(raw.defaultVipXpPrice) || d.defaultVipXpPrice)),
    xpUnlockNotice:
      typeof raw.xpUnlockNotice === 'string' && raw.xpUnlockNotice.trim()
        ? raw.xpUnlockNotice.slice(0, 240)
        : d.xpUnlockNotice,
    permissionsEnabled:
      typeof raw.permissionsEnabled === 'boolean' ? raw.permissionsEnabled : d.permissionsEnabled,
    allowBubbleColorChange:
      typeof raw.allowBubbleColorChange === 'boolean'
        ? raw.allowBubbleColorChange
        : d.allowBubbleColorChange,
    allowHeaderColorChange:
      typeof raw.allowHeaderColorChange === 'boolean'
        ? raw.allowHeaderColorChange
        : d.allowHeaderColorChange,
    allowTextSizeChange:
      typeof raw.allowTextSizeChange === 'boolean'
        ? raw.allowTextSizeChange
        : d.allowTextSizeChange,
    allowEmojiStyleChange:
      typeof raw.allowEmojiStyleChange === 'boolean'
        ? raw.allowEmojiStyleChange
        : d.allowEmojiStyleChange,
    allowFreeUsersCustomColors:
      typeof raw.allowFreeUsersCustomColors === 'boolean'
        ? raw.allowFreeUsersCustomColors
        : d.allowFreeUsersCustomColors,
    sharedThemesEnabled:
      typeof raw.sharedThemesEnabled === 'boolean'
        ? raw.sharedThemesEnabled
        : d.sharedThemesEnabled,
    requirePeerApprovalForShared:
      typeof raw.requirePeerApprovalForShared === 'boolean'
        ? raw.requirePeerApprovalForShared
        : d.requirePeerApprovalForShared,
    allowGroupsSharedTheme:
      typeof raw.allowGroupsSharedTheme === 'boolean'
        ? raw.allowGroupsSharedTheme
        : d.allowGroupsSharedTheme,
    analyticsEnabled:
      typeof raw.analyticsEnabled === 'boolean' ? raw.analyticsEnabled : d.analyticsEnabled,
    reportsEnabled:
      typeof raw.reportsEnabled === 'boolean' ? raw.reportsEnabled : d.reportsEnabled,
    storageMonitorEnabled:
      typeof raw.storageMonitorEnabled === 'boolean'
        ? raw.storageMonitorEnabled
        : d.storageMonitorEnabled,
    storageWarningThresholdMb: Math.max(
      10,
      Math.min(5000, Number(raw.storageWarningThresholdMb) || d.storageWarningThresholdMb)
    ),
    performanceMonitorEnabled:
      typeof raw.performanceMonitorEnabled === 'boolean'
        ? raw.performanceMonitorEnabled
        : d.performanceMonitorEnabled,
    forceReducedMotionOnLowEnd:
      typeof raw.forceReducedMotionOnLowEnd === 'boolean'
        ? raw.forceReducedMotionOnLowEnd
        : d.forceReducedMotionOnLowEnd,
    maxParticleCount: Math.max(4, Math.min(36, Number(raw.maxParticleCount) || d.maxParticleCount)),
    enableOfflineCache:
      typeof raw.enableOfflineCache === 'boolean' ? raw.enableOfflineCache : d.enableOfflineCache,
    updatedAtMs: typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : 0,
    updatedByUid: typeof raw.updatedByUid === 'string' ? raw.updatedByUid : undefined,
  };
}

export function mergeThemeCatalog(customThemes: NexusChatThemeItem[]): NexusChatThemeItem[] {
  const byId = new Map<string, NexusChatThemeItem>();
  for (const t of DEFAULT_NEXUS_CHAT_THEMES) {
    byId.set(t.id, t);
  }
  for (const ct of customThemes) {
    if (!ct?.id || !ct.name) continue;
    byId.set(ct.id, ct);
  }
  return Array.from(byId.values());
}

// ---------------------------------------------------------------------------
// Firestore Subscriptions & Admin Writes (Reuses app_config/*)
// ---------------------------------------------------------------------------

export function getCachedChatThemesConfig(): ChatThemesAdminConfig {
  return normalizeChatThemesAdminConfig(readJsonCache<Partial<ChatThemesAdminConfig>>(LS_CONFIG_KEY));
}

export function getCachedCustomChatThemes(): NexusChatThemeItem[] {
  const cached = readJsonCache<{ items?: NexusChatThemeItem[] }>(LS_CATALOG_KEY);
  return Array.isArray(cached?.items) ? cached.items : [];
}

export function subscribeChatThemesConfig(
  onChange: (cfg: ChatThemesAdminConfig) => void
): () => void {
  const ref = doc(db, 'app_config', 'chat_themes_config');
  return onSnapshot(
    ref,
    (snap) => {
      const normalized = normalizeChatThemesAdminConfig(
        snap.exists() ? (snap.data() as Partial<ChatThemesAdminConfig>) : null
      );
      if (normalized.enableOfflineCache) {
        writeJsonCache(LS_CONFIG_KEY, normalized);
      }
      onChange(normalized);
    },
    () => {
      onChange(getCachedChatThemesConfig());
    }
  );
}

export async function saveChatThemesConfig(
  config: ChatThemesAdminConfig,
  adminUid: string
): Promise<ChatThemesAdminConfig> {
  const payload = normalizeChatThemesAdminConfig({
    ...config,
    updatedAtMs: Date.now(),
    updatedByUid: adminUid,
  });
  await setDoc(doc(db, 'app_config', 'chat_themes_config'), payload, { merge: true });
  writeJsonCache(LS_CONFIG_KEY, payload);
  return payload;
}

export function subscribeChatThemesCatalog(
  onChange: (customItems: NexusChatThemeItem[]) => void
): () => void {
  const ref = doc(db, 'app_config', 'chat_themes_catalog');
  return onSnapshot(
    ref,
    (snap) => {
      const data = snap.exists() ? (snap.data() as { items?: NexusChatThemeItem[] }) : {};
      const items = Array.isArray(data?.items)
        ? data.items.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string')
        : [];
      writeJsonCache(LS_CATALOG_KEY, { items });
      onChange(items);
    },
    () => {
      onChange(getCachedCustomChatThemes());
    }
  );
}

export async function saveChatThemesCatalog(
  items: NexusChatThemeItem[],
  adminUid: string
): Promise<void> {
  const cleaned = items.slice(0, 80).map((item) => ({
    ...item,
    updatedAtMs: Date.now(),
    updatedByUid: adminUid,
  }));
  await setDoc(
    doc(db, 'app_config', 'chat_themes_catalog'),
    {
      items: cleaned,
      updatedAtMs: Date.now(),
      updatedByUid: adminUid,
    },
    { merge: true }
  );
  writeJsonCache(LS_CATALOG_KEY, { items: cleaned });
}

// ---------------------------------------------------------------------------
// Real Wallpaper Upload (Reuses existing /expansion_media/{uid}/{fileName})
// ---------------------------------------------------------------------------

export async function uploadThemeWallpaperAsset(params: {
  file: File;
  uid: string;
  maxSizeMb?: number;
  onProgress?: (pct: number) => void;
}): Promise<{ url: string; usedFallback: boolean; bytes: number }> {
  const { file, uid, maxSizeMb = 5, onProgress } = params;
  const maxAllowed = Math.max(1, Math.min(15, maxSizeMb));
  const check = validateMediaUpload({
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    category: 'photo',
    maxSizeMbOverride: maxAllowed,
    ownerUid: uid,
    currentAuthUid: uid,
  });
  if (!check.ok) {
    throw new Error(check.error || 'Please choose a valid JPG, PNG, or WebP image.');
  }

  // Always optimize first for fast Android WebView loading & lower storage cost
  let compressedDataUrl = '';
  try {
    compressedDataUrl = await compressChatWallpaperFile(file);
  } catch {
    compressedDataUrl = '';
  }

  // Try uploading optimized blob to existing permitted Storage path
  try {
    let uploadFile: File | Blob = file;
    let fileExt = 'jpg';
    if (compressedDataUrl.startsWith('data:image/')) {
      const resp = await fetch(compressedDataUrl);
      const blob = await resp.blob();
      if (blob.size > 0 && blob.size < file.size) {
        uploadFile = blob;
      }
    } else {
      const rawExt = (file.name.split('.').pop() || 'jpg').toLowerCase();
      fileExt = rawExt === 'png' || rawExt === 'webp' ? rawExt : 'jpg';
    }

    const safeName = sanitizeUploadFileName(
      `theme_wp_${Date.now()}.${fileExt}`,
      `theme_wp_${Date.now()}.jpg`
    );
    const storagePath = `expansion_media/${uid}/${safeName}`;

    const uploadRes = await startResumableStorageUpload({
      storagePath,
      file: uploadFile,
      fileName: safeName,
      ownerUid: uid,
      contentType: uploadFile.type || 'image/jpeg',
      onProgress: (p) => onProgress?.(p.percent),
    });

    return {
      url: uploadRes.downloadUrl,
      usedFallback: false,
      bytes: uploadFile.size,
    };
  } catch {
    // Graceful fallback: compressed inline data URL so user never hits a dead end
    if (compressedDataUrl && compressedDataUrl.length <= 290000) {
      onProgress?.(100);
      return {
        url: compressedDataUrl,
        usedFallback: true,
        bytes: Math.round((compressedDataUrl.length * 3) / 4),
      };
    }
    throw new Error('Could not upload wallpaper right now. Please try a smaller image.');
  }
}

// ---------------------------------------------------------------------------
// Shared Chat Theme (stored directly on chats/{chatId} or groupChats/{id})
// ---------------------------------------------------------------------------

function chatDocRef(chatId: string, isGroup: boolean) {
  return doc(db, isGroup ? 'groupChats' : 'chats', chatId);
}

export async function proposeSharedChatTheme(params: {
  chatId: string;
  isGroup: boolean;
  proposerUid: string;
  proposerName: string;
  requireApproval: boolean;
  theme: SharedChatThemeRecord['theme'];
}): Promise<void> {
  const now = Date.now();
  const payload: SharedChatThemeRecord = {
    status: params.requireApproval ? 'pending' : 'approved',
    proposedByUid: params.proposerUid,
    proposedByName: params.proposerName,
    ...(params.requireApproval
      ? {}
      : {
          approvedByUid: params.proposerUid,
          approvedByName: params.proposerName,
        }),
    proposedAtMs: now,
    updatedAtMs: now,
    theme: params.theme,
  };
  await updateDoc(chatDocRef(params.chatId, params.isGroup), {
    sharedTheme: payload,
  });
}

export async function respondSharedChatTheme(params: {
  chatId: string;
  isGroup: boolean;
  existing: SharedChatThemeRecord;
  responderUid: string;
  responderName: string;
  accept: boolean;
}): Promise<void> {
  const updated: SharedChatThemeRecord = {
    ...params.existing,
    status: params.accept ? 'approved' : 'declined',
    approvedByUid: params.responderUid,
    approvedByName: params.responderName,
    updatedAtMs: Date.now(),
  };
  await updateDoc(chatDocRef(params.chatId, params.isGroup), {
    sharedTheme: updated,
  });
}

export async function restoreDefaultSharedChatTheme(params: {
  chatId: string;
  isGroup: boolean;
}): Promise<void> {
  await updateDoc(chatDocRef(params.chatId, params.isGroup), {
    sharedTheme: deleteField(),
  });
}

// ---------------------------------------------------------------------------
// Real Theme Reports (Reuses existing /reports collection!)
// ---------------------------------------------------------------------------

export async function submitThemeIssueReport(params: {
  reporterUid: string;
  reporterName?: string;
  themeId: string;
  themeName: string;
  reason: string;
}): Promise<void> {
  const trimmed = params.reason.trim();
  const fullReason = `[Theme: ${params.themeName || params.themeId}] ${trimmed}`.slice(0, 490);
  if (fullReason.length < 3) {
    throw new Error('Please describe the theme issue.');
  }
  await addDoc(collection(db, 'reports'), {
    reporterUid: params.reporterUid,
    reporterName: params.reporterName || 'User',
    reportCategory: 'chat_theme',
    themeId: params.themeId,
    themeName: params.themeName,
    reason: fullReason,
    status: 'Pending',
    createdAtMs: Date.now(),
  });
}

export async function fetchThemeReports(): Promise<ThemeReportRecord[]> {
  try {
    const q = query(
      collection(db, 'reports'),
      where('reportCategory', '==', 'chat_theme'),
      limit(80)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          reporterUid: String(data.reporterUid || ''),
          reporterName: typeof data.reporterName === 'string' ? data.reporterName : 'User',
          themeId: typeof data.themeId === 'string' ? data.themeId : undefined,
          themeName: typeof data.themeName === 'string' ? data.themeName : undefined,
          reason: String(data.reason || ''),
          status: String(data.status || 'Pending'),
          createdAtMs: typeof data.createdAtMs === 'number' ? data.createdAtMs : 0,
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch {
    const qFallback = query(collection(db, 'reports'), orderBy('createdAtMs', 'desc'), limit(80));
    const snap = await getDocs(qFallback);
    return snap.docs
      .filter((d) => {
        const data = d.data() as Record<string, unknown>;
        return (
          data.reportCategory === 'chat_theme' ||
          String(data.reason || '').startsWith('[Theme:')
        );
      })
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          reporterUid: String(data.reporterUid || ''),
          reporterName: typeof data.reporterName === 'string' ? data.reporterName : 'User',
          themeId: typeof data.themeId === 'string' ? data.themeId : undefined,
          themeName: typeof data.themeName === 'string' ? data.themeName : undefined,
          reason: String(data.reason || ''),
          status: String(data.status || 'Pending'),
          createdAtMs: typeof data.createdAtMs === 'number' ? data.createdAtMs : 0,
        };
      });
  }
}

export async function updateThemeReportStatus(
  reportId: string,
  status: 'Resolved' | 'Dismissed' | 'Pending'
): Promise<void> {
  await updateDoc(doc(db, 'reports', reportId), {
    status,
    updatedAtMs: Date.now(),
  });
}

// ---------------------------------------------------------------------------
// Real Theme Usage Analytics (Bounded Admin Read)
// ---------------------------------------------------------------------------

export async function fetchThemeUsageAnalytics(): Promise<ThemeUsageAnalyticsSnapshot> {
  const snap = await getDocs(query(collection(db, 'user_experience'), limit(120)));
  let totalPerChatCustomizations = 0;
  let customWallpaperCount = 0;
  let estimatedWallpaperBytes = 0;
  const themeCounts: Record<string, number> = {};
  const animationCounts: Record<string, number> = {};
  const fontCounts: Record<string, number> = {};

  snap.forEach((docSnap) => {
    const data = docSnap.data() as {
      chatUniverses?: Record<string, PerChatUniversePrefs>;
    };
    const universes = data?.chatUniverses || {};
    for (const pref of Object.values(universes)) {
      if (!pref || typeof pref !== 'object') continue;
      totalPerChatCustomizations += 1;
      const tId = pref.presetThemeId || 'custom';
      themeCounts[tId] = (themeCounts[tId] || 0) + 1;
      if (pref.animationEffect && pref.animationEffect !== 'none') {
        animationCounts[pref.animationEffect] = (animationCounts[pref.animationEffect] || 0) + 1;
      }
      if (pref.fontStyle && pref.fontStyle !== 'default') {
        fontCounts[pref.fontStyle] = (fontCounts[pref.fontStyle] || 0) + 1;
      }
      if (pref.customWallpaperUrl) {
        customWallpaperCount += 1;
        if (pref.customWallpaperUrl.startsWith('data:')) {
          estimatedWallpaperBytes += Math.round((pref.customWallpaperUrl.length * 3) / 4);
        } else {
          // Conservative average for compressed Storage wallpaper
          estimatedWallpaperBytes += 140 * 1024;
        }
      }
    }
  });

  return {
    sampledUsers: snap.size,
    totalPerChatCustomizations,
    customWallpaperCount,
    estimatedWallpaperBytes,
    themeCounts,
    animationCounts,
    fontCounts,
    fetchedAtMs: Date.now(),
  };
}

// ---------------------------------------------------------------------------
// Device Performance & Reduced-Motion Detection
// ---------------------------------------------------------------------------

export function checkPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function detectLowEndDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number; hardwareConcurrency?: number };
  const lowMemory = typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2;
  const lowCpu = typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2;
  return lowMemory || lowCpu;
}

// ---------------------------------------------------------------------------
// Extended Theme Style Resolver (safe hex, brightness, opacity, fonts, FX)
// ---------------------------------------------------------------------------

function safeHex(val?: string | null): string {
  const s = typeof val === 'string' ? val.trim() : '';
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : '';
}

export function getFontCssFamily(fontId?: NexusThemeFontId): string {
  const found = THEME_FONT_OPTIONS.find((f) => f.id === fontId);
  return found ? found.cssFamily : 'var(--font-sans)';
}

export function resolveExtendedChatTheme(params: {
  prefs?: Partial<PerChatUniversePrefs & ChatCustomizationPrefs> | null;
  sharedTheme?: SharedChatThemeRecord | null;
  catalog: NexusChatThemeItem[];
  config: ChatThemesAdminConfig;
  appTextSize?: 'Small' | 'Medium' | 'Large';
  forcePreviewAnimation?: boolean;
}): ResolvedExtendedChatTheme {
  const { prefs, sharedTheme, catalog, config, appTextSize, forcePreviewAnimation = false } = params;

  // Individual theme overrides shared theme unless user has no custom override or explicitly chooses shared
  const useShared =
    config.sharedThemesEnabled &&
    sharedTheme?.status === 'approved' &&
    Boolean(sharedTheme.theme) &&
    (prefs?.useSharedTheme === true || (!prefs?.presetThemeId && !prefs?.customBgColor && !prefs?.customWallpaperUrl && !prefs?.gradientPresetId));

  const src = useShared ? sharedTheme!.theme : prefs || {};
  const activeTheme =
    (src.presetThemeId ? catalog.find((t) => t.id === src.presetThemeId) : undefined) || null;

  const wallpaperUrl =
    config.wallpapersEnabled && src.customWallpaperUrl && isSafeCustomImageUrl(src.customWallpaperUrl)
      ? src.customWallpaperUrl
      : '';
  const brightness = Math.max(40, Math.min(140, Number(src.wallpaperBrightness) || activeTheme?.wallpaperBrightness || 100));
  const opacityPct = Math.max(15, Math.min(100, Number(src.wallpaperOpacity) || activeTheme?.wallpaperOpacity || 100));

  const containerStyle: Record<string, string> = {};
  let wallpaperImageStyle: Record<string, string> | null = null;
  let wallpaperOverlayOpacity = 0;

  if (wallpaperUrl) {
    containerStyle.backgroundColor = safeHex(src.customBgColor) || activeTheme?.backgroundColor || '#0B141A';
    wallpaperImageStyle = {
      backgroundImage: `url("${wallpaperUrl}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      opacity: String(opacityPct / 100),
      filter: brightness === 100 ? 'none' : `brightness(${brightness}%)`,
    };
    wallpaperOverlayOpacity = activeTheme?.isLight ? 0.12 : 0.34;
  } else if (safeHex(src.customBgColor)) {
    containerStyle.background = safeHex(src.customBgColor);
  } else if (activeTheme) {
    containerStyle.background = activeTheme.backgroundCss || activeTheme.backgroundColor;
  }

  const headerColor =
    safeHex(src.headerColor) || activeTheme?.headerColor || '';
  const headerStyle: Record<string, string> = headerColor
    ? { background: headerColor, borderBottomColor: 'rgba(255,255,255,0.12)' }
    : {};

  const sentBubbleColor =
    safeHex(src.sentBubbleColor) || activeTheme?.sentBubbleColor || undefined;
  const receivedBubbleColor =
    safeHex(src.receivedBubbleColor) || activeTheme?.receivedBubbleColor || undefined;

  const requestedFont = (src.fontStyle as NexusThemeFontId) || activeTheme?.fontStyle || 'default';
  const fontDisabled =
    !config.customFontsEnabled || config.disabledFonts.includes(requestedFont);
  const fontStyleId: NexusThemeFontId = fontDisabled ? 'default' : requestedFont;

  const chosenSize = src.fontSize || appTextSize || 'Medium';
  const textSizeClass =
    chosenSize === 'Small'
      ? 'text-[13px]'
      : chosenSize === 'Large'
        ? 'text-[16.5px]'
        : 'text-[14.5px]';

  const emojiStyleId: NexusEmojiStyleId =
    config.allowEmojiStyleChange && src.emojiStyle
      ? (src.emojiStyle as NexusEmojiStyleId)
      : activeTheme?.emojiStyle || 'native';

  const requestedAnim: NexusThemeAnimationId =
    (src.animationEffect as NexusThemeAnimationId) || activeTheme?.animationEffect || 'none';

  let animationEffect: NexusThemeAnimationId = requestedAnim;
  let animationSuppressedReason: ResolvedExtendedChatTheme['animationSuppressedReason'];

  if (requestedAnim !== 'none') {
    if (!config.animatedThemesEnabled || config.disabledAnimations.includes(requestedAnim)) {
      animationEffect = 'none';
      animationSuppressedReason = 'admin_disabled';
    } else if (!forcePreviewAnimation && (prefs?.reducedMotion || checkPrefersReducedMotion())) {
      animationEffect = 'none';
      animationSuppressedReason = 'reduced_motion';
    } else if (
      !forcePreviewAnimation &&
      config.forceReducedMotionOnLowEnd &&
      detectLowEndDevice()
    ) {
      animationEffect = 'none';
      animationSuppressedReason = 'low_end';
    }
  }

  return {
    activeTheme,
    containerStyle,
    wallpaperImageStyle,
    wallpaperOverlayOpacity,
    headerStyle,
    headerTextColor: activeTheme?.headerTextColor,
    sentBubbleColor,
    sentTextColor: activeTheme?.sentTextColor,
    receivedBubbleColor,
    receivedTextColor: activeTheme?.receivedTextColor,
    accentColor: activeTheme?.accentColor || '#25D366',
    fontFamilyCss: getFontCssFamily(fontStyleId),
    fontStyleId,
    textSizeClass,
    emojiStyleId,
    animationEffect,
    animationSuppressedReason,
    isLightTheme: Boolean(activeTheme?.isLight && !safeHex(src.customBgColor) && !wallpaperUrl),
  };
}
