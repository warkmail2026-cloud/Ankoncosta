import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  ChatCustomizationPrefs,
  ChatThemeCategory,
  ChatThemePreset,
  ChatWallpaperPatternId,
  CompanionPrivacyConfig,
  DEFAULT_CHAT_CUSTOMIZATION,
  DEFAULT_COMPANION_PRIVACY,
  DEFAULT_EXPERIENCE_CENTER_CONFIG,
  DEFAULT_PRIVATE_VAULT_CONFIG,
  DEFAULT_TRANSLATOR_PREFS,
  DEFAULT_USER_EXPERIENCE_PREFS,
  ExperienceBubbleStyleId,
  ExperienceCenterConfig,
  ExperienceChatBackgroundId,
  ExperienceCornerStyleId,
  ExperienceSoundItem,
  ExperienceThemeId,
  MemoryBookmarkRecord,
  PerChatUniversePrefs,
  PrivateVaultConfig,
  SoundEventCategory,
  TranslatorPrefs,
  UserExperiencePrefs,
  VoiceGenderOption,
  VoiceLangCode,
} from '../types';

export const BUILTIN_EXPERIENCE_SOUNDS: ExperienceSoundItem[] = [
  // Incoming message sounds
  {
    id: 'preset_incoming_emerald',
    name: 'Emerald Drop',
    category: 'incoming',
    sourceType: 'preset',
    audioUrl: 'preset:incoming_emerald',
    enabled: true,
    isDefault: true,
    createdAtMs: 1,
  },
  {
    id: 'preset_incoming_crystal',
    name: 'Crystal Ping',
    category: 'incoming',
    sourceType: 'preset',
    audioUrl: 'preset:incoming_crystal',
    enabled: true,
    isDefault: false,
    createdAtMs: 2,
  },
  {
    id: 'preset_incoming_aurora',
    name: 'Aurora Bell',
    category: 'incoming',
    sourceType: 'preset',
    audioUrl: 'preset:incoming_aurora',
    enabled: true,
    isDefault: false,
    createdAtMs: 3,
  },
  // Outgoing message sounds
  {
    id: 'preset_outgoing_tick',
    name: 'Crisp Send Pop',
    category: 'outgoing',
    sourceType: 'preset',
    audioUrl: 'preset:outgoing_tick',
    enabled: true,
    isDefault: true,
    createdAtMs: 4,
  },
  {
    id: 'preset_outgoing_whoosh',
    name: 'Soft Swoop',
    category: 'outgoing',
    sourceType: 'preset',
    audioUrl: 'preset:outgoing_whoosh',
    enabled: true,
    isDefault: false,
    createdAtMs: 5,
  },
  // Group notification sounds
  {
    id: 'preset_group_chime',
    name: 'Nexus Group Chord',
    category: 'group',
    sourceType: 'preset',
    audioUrl: 'preset:group_chime',
    enabled: true,
    isDefault: true,
    createdAtMs: 6,
  },
  {
    id: 'preset_group_pulse',
    name: 'Cyan Triad',
    category: 'group',
    sourceType: 'preset',
    audioUrl: 'preset:group_pulse',
    enabled: true,
    isDefault: false,
    createdAtMs: 7,
  },
  // Call notification sounds
  {
    id: 'preset_call_nexus',
    name: 'Nexus Emerald Ring',
    category: 'call',
    sourceType: 'preset',
    audioUrl: 'preset:call_nexus',
    enabled: true,
    isDefault: true,
    createdAtMs: 8,
  },
  {
    id: 'preset_call_marimba',
    name: 'Warm Marimba',
    category: 'call',
    sourceType: 'preset',
    audioUrl: 'preset:call_marimba',
    enabled: true,
    isDefault: false,
    createdAtMs: 9,
  },
  // Admin announcement sounds
  {
    id: 'preset_announce_beacon',
    name: 'Broadcast Beacon',
    category: 'announcement',
    sourceType: 'preset',
    audioUrl: 'preset:announce_beacon',
    enabled: true,
    isDefault: true,
    createdAtMs: 10,
  },
  {
    id: 'preset_announce_fanfare',
    name: 'Priority Alert',
    category: 'announcement',
    sourceType: 'preset',
    audioUrl: 'preset:announce_fanfare',
    enabled: true,
    isDefault: false,
    createdAtMs: 11,
  },
];

export const CHAT_THEME_CATEGORIES: ChatThemeCategory[] = [
  'Dark',
  'Nature',
  'Minimal',
  'Gradient',
  'Abstract',
  'Premium',
  'Solid Color',
];

export const CHAT_THEME_GALLERY: ChatThemePreset[] = [
  // Dark
  {
    id: 'nexus_obsidian',
    name: 'Obsidian Default',
    category: 'Dark',
    subtitle: 'Signature dark obsidian & emerald',
    backgroundColor: '#0B141A',
    backgroundCss: 'radial-gradient(circle at 20% 15%, rgba(37,211,102,0.08), transparent 55%), #0B141A',
    sentBubbleColor: '#005C4B',
    receivedBubbleColor: '#202C33',
    accent: '#25D366',
  },
  {
    id: 'midnight_slate',
    name: 'Midnight Ink',
    category: 'Dark',
    subtitle: 'Deep charcoal slate with teal ink',
    backgroundColor: '#090D16',
    backgroundCss: 'linear-gradient(160deg, #090D16 0%, #111827 100%)',
    sentBubbleColor: '#0F5132',
    receivedBubbleColor: '#1E293B',
    accent: '#10B981',
  },
  {
    id: 'amoled_pitch',
    name: 'AMOLED Pitch',
    category: 'Dark',
    subtitle: 'Pure battery-saving black OLED canvas',
    backgroundColor: '#000000',
    backgroundCss: '#000000',
    sentBubbleColor: '#064E3B',
    receivedBubbleColor: '#171717',
    accent: '#25D366',
  },
  // Nature
  {
    id: 'emerald_forest',
    name: 'Emerald Canopy',
    category: 'Nature',
    subtitle: 'Misty rainforest moss & pine glow',
    backgroundColor: '#061A14',
    backgroundCss: 'linear-gradient(155deg, #051610 0%, #0C2E21 55%, #071915 100%)',
    sentBubbleColor: '#047857',
    receivedBubbleColor: '#122B23',
    accent: '#34D399',
  },
  {
    id: 'deep_ocean',
    name: 'Deep Pacific',
    category: 'Nature',
    subtitle: 'Calm marine twilight waters',
    backgroundColor: '#071826',
    backgroundCss: 'linear-gradient(170deg, #071826 0%, #0B2A3E 55%, #081C24 100%)',
    sentBubbleColor: '#0E7490',
    receivedBubbleColor: '#132B3A',
    accent: '#22D3EE',
  },
  {
    id: 'aurora_pine',
    name: 'Northern Aurora',
    category: 'Nature',
    subtitle: 'Arctic sky greens & northern dusk',
    backgroundColor: '#08181A',
    backgroundCss:
      'radial-gradient(ellipse at top right, rgba(37,211,102,0.22), transparent 55%), radial-gradient(ellipse at bottom left, rgba(6,182,212,0.18), transparent 55%), #08151C',
    sentBubbleColor: '#065F46',
    receivedBubbleColor: '#14262E',
    accent: '#25D366',
  },
  // Minimal
  {
    id: 'daylight_linen',
    name: 'Daylight Linen',
    category: 'Minimal',
    subtitle: 'Warm classic paper light canvas',
    backgroundColor: '#EFEAE2',
    backgroundCss: '#EFEAE2',
    sentBubbleColor: '#D9FDD3',
    receivedBubbleColor: '#FFFFFF',
    accent: '#00A884',
    isLight: true,
  },
  {
    id: 'nordic_mist',
    name: 'Nordic Mist',
    category: 'Minimal',
    subtitle: 'Cool crisp alabaster minimal look',
    backgroundColor: '#F1F5F9',
    backgroundCss: '#F1F5F9',
    sentBubbleColor: '#CCFBF1',
    receivedBubbleColor: '#FFFFFF',
    accent: '#0D9488',
    isLight: true,
  },
  {
    id: 'graphite_clean',
    name: 'Graphite Mono',
    category: 'Minimal',
    subtitle: 'Neutral matte dark grey minimalism',
    backgroundColor: '#14171A',
    backgroundCss: '#14171A',
    sentBubbleColor: '#1F4B3E',
    receivedBubbleColor: '#23272B',
    accent: '#25D366',
  },
  // Gradient
  {
    id: 'emerald_horizon',
    name: 'Emerald Horizon',
    category: 'Gradient',
    subtitle: 'Lush dark-jade gradient wave',
    backgroundColor: '#071F18',
    backgroundCss: 'linear-gradient(135deg, #07131A 0%, #0A2E25 50%, #091B26 100%)',
    sentBubbleColor: '#005C4B',
    receivedBubbleColor: '#182830',
    accent: '#25D366',
  },
  {
    id: 'sunset_dusk',
    name: 'Velvet Dusk',
    category: 'Gradient',
    subtitle: 'Warm plum & twilight ember blend',
    backgroundColor: '#1A1024',
    backgroundCss: 'linear-gradient(145deg, #160F24 0%, #2A1635 55%, #1A1320 100%)',
    sentBubbleColor: '#6D28D9',
    receivedBubbleColor: '#261B33',
    accent: '#A78BFA',
  },
  {
    id: 'cyber_teal',
    name: 'Cyber Teal',
    category: 'Gradient',
    subtitle: 'Electric aqua-to-midnight gradient',
    backgroundColor: '#071923',
    backgroundCss: 'linear-gradient(135deg, #06141F 0%, #0B3342 50%, #071E26 100%)',
    sentBubbleColor: '#0F766E',
    receivedBubbleColor: '#162A36',
    accent: '#2DD4BF',
  },
  // Abstract
  {
    id: 'prism_mesh',
    name: 'Prism Mesh',
    category: 'Abstract',
    subtitle: 'Multi-node neon ambient mesh',
    backgroundColor: '#0A111D',
    backgroundCss:
      'radial-gradient(circle at 15% 20%, rgba(16,185,129,0.20), transparent 40%), radial-gradient(circle at 85% 75%, rgba(56,189,248,0.18), transparent 45%), #0B111C',
    sentBubbleColor: '#047857',
    receivedBubbleColor: '#1B2536',
    accent: '#34D399',
  },
  {
    id: 'geometric_matrix',
    name: 'Emerald Matrix',
    category: 'Abstract',
    subtitle: 'Subtle cybernetic grid glow',
    backgroundColor: '#07130F',
    backgroundCss:
      'repeating-linear-gradient(90deg, rgba(37,211,102,0.04) 0 1px, transparent 1px 28px), repeating-linear-gradient(0deg, rgba(37,211,102,0.04) 0 1px, transparent 1px 28px), #07130F',
    sentBubbleColor: '#005C4B',
    receivedBubbleColor: '#13241F',
    accent: '#25D366',
  },
  {
    id: 'cosmos_nebula',
    name: 'Cosmos Nebula',
    category: 'Abstract',
    subtitle: 'Deep space indigo & emerald stardust',
    backgroundColor: '#0B0D1F',
    backgroundCss:
      'radial-gradient(circle at 75% 25%, rgba(139,92,246,0.22), transparent 42%), radial-gradient(circle at 25% 80%, rgba(16,185,129,0.18), transparent 42%), #0B0D1F',
    sentBubbleColor: '#4338CA',
    receivedBubbleColor: '#1A1E36',
    accent: '#818CF8',
  },
  // Premium
  {
    id: 'royal_gold_obsidian',
    name: 'Obsidian & Gold',
    category: 'Premium',
    subtitle: 'Executive dark velvet with warm gold trim',
    backgroundColor: '#0F0D0A',
    backgroundCss:
      'radial-gradient(circle at 80% 15%, rgba(245,158,11,0.15), transparent 48%), #0E0C0A',
    sentBubbleColor: '#78350F',
    receivedBubbleColor: '#1F1B16',
    accent: '#FBBF24',
  },
  {
    id: 'emerald_vip',
    name: 'Emerald Luxe Pro',
    category: 'Premium',
    subtitle: 'Signature NEXUS VIP emerald glass',
    backgroundColor: '#051510',
    backgroundCss:
      'linear-gradient(150deg, #04130E 0%, #0A291E 50%, #05130E 100%)',
    sentBubbleColor: '#006B56',
    receivedBubbleColor: '#132620',
    accent: '#00E676',
  },
  {
    id: 'sapphire_executive',
    name: 'Sapphire Velvet',
    category: 'Premium',
    subtitle: 'Rich cobalt velvet with crisp contrast',
    backgroundColor: '#081229',
    backgroundCss:
      'linear-gradient(160deg, #071024 0%, #10234A 52%, #071024 100%)',
    sentBubbleColor: '#1D4ED8',
    receivedBubbleColor: '#16223D',
    accent: '#60A5FA',
  },
  // Solid Color
  {
    id: 'solid_emerald',
    name: 'Solid Deep Jade',
    category: 'Solid Color',
    subtitle: 'Flat deep forest jade',
    backgroundColor: '#0A221B',
    backgroundCss: '#0A221B',
    sentBubbleColor: '#005C4B',
    receivedBubbleColor: '#143329',
    accent: '#25D366',
  },
  {
    id: 'solid_cobalt',
    name: 'Solid Navy Night',
    category: 'Solid Color',
    subtitle: 'Uniform deep ocean navy',
    backgroundColor: '#0F172A',
    backgroundCss: '#0F172A',
    sentBubbleColor: '#0369A1',
    receivedBubbleColor: '#1E293B',
    accent: '#38BDF8',
  },
  {
    id: 'solid_mint',
    name: 'Solid Soft Mint',
    category: 'Solid Color',
    subtitle: 'Clean bright pastel mint canvas',
    backgroundColor: '#ECFDF5',
    backgroundCss: '#ECFDF5',
    sentBubbleColor: '#A7F3D0',
    receivedBubbleColor: '#FFFFFF',
    accent: '#059669',
    isLight: true,
  },
];

export function pickRandomChatTheme(excludeId?: string): ChatThemePreset {
  const pool = excludeId
    ? CHAT_THEME_GALLERY.filter((t) => t.id !== excludeId)
    : CHAT_THEME_GALLERY;
  const list = pool.length > 0 ? pool : CHAT_THEME_GALLERY;
  return list[Math.floor(Math.random() * list.length)];
}

export function isSafeCustomImageUrl(raw?: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/')
  );
}

export async function compressChatWallpaperFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, WebP).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas compression unavailable.');
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    if (dataUrl.length > 420_000) {
      throw new Error('Wallpaper image is too large even after compression. Try a smaller image.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface ChatWallpaperGradientPreset {
  id: string;
  name: string;
  subtitle: string;
  backgroundCss: string;
  baseColor: string;
  accent: string;
  sentBubbleColor?: string;
  receivedBubbleColor?: string;
  isLight?: boolean;
}

export const CHAT_WALLPAPER_GRADIENT_PRESETS: ChatWallpaperGradientPreset[] = [
  {
    id: 'grad_emerald_aurora',
    name: 'Emerald Aurora',
    subtitle: 'Deep teal-jade night glow',
    backgroundCss: 'linear-gradient(145deg, #061418 0%, #0A3229 52%, #071923 100%)',
    baseColor: '#071F1A',
    accent: '#25D366',
    sentBubbleColor: '#005C4B',
    receivedBubbleColor: '#16282E',
  },
  {
    id: 'grad_facebook_blue',
    name: 'Royal Verified',
    subtitle: 'Sapphire cobalt gradient',
    backgroundCss: 'linear-gradient(150deg, #081226 0%, #102C5C 52%, #0A1836 100%)',
    baseColor: '#0A1836',
    accent: '#1877F2',
    sentBubbleColor: '#1D4ED8',
    receivedBubbleColor: '#15223D',
  },
  {
    id: 'grad_velvet_dusk',
    name: 'Velvet Dusk',
    subtitle: 'Violet plum & midnight mist',
    backgroundCss: 'linear-gradient(145deg, #130C21 0%, #2D1645 52%, #170E24 100%)',
    baseColor: '#1A102B',
    accent: '#A855F7',
    sentBubbleColor: '#6D28D9',
    receivedBubbleColor: '#241838',
  },
  {
    id: 'grad_cyber_cyan',
    name: 'Cyber Horizon',
    subtitle: 'Electric aqua to indigo',
    backgroundCss: 'linear-gradient(135deg, #051624 0%, #093B52 50%, #101A3B 100%)',
    baseColor: '#071E2E',
    accent: '#22D3EE',
    sentBubbleColor: '#0E7490',
    receivedBubbleColor: '#13273B',
  },
  {
    id: 'grad_crimson_ember',
    name: 'Crimson Ember',
    subtitle: 'Warm rosewood & charcoal',
    backgroundCss: 'linear-gradient(155deg, #170A12 0%, #3B1224 52%, #160D17 100%)',
    baseColor: '#210D18',
    accent: '#F43F5E',
    sentBubbleColor: '#9F1239',
    receivedBubbleColor: '#2B1522',
  },
  {
    id: 'grad_golden_obsidian',
    name: 'Amber Noir',
    subtitle: 'Obsidian bronze & warm gold',
    backgroundCss: 'linear-gradient(145deg, #0F0D09 0%, #291D0B 50%, #12100E 100%)',
    baseColor: '#15120C',
    accent: '#F59E0B',
    sentBubbleColor: '#92400E',
    receivedBubbleColor: '#221C14',
  },
  {
    id: 'grad_northern_lights',
    name: 'Northern Lights',
    subtitle: 'Emerald & violet aurora sweep',
    backgroundCss:
      'radial-gradient(circle at 18% 18%, rgba(16,185,129,0.28), transparent 48%), radial-gradient(circle at 82% 82%, rgba(99,102,241,0.26), transparent 48%), linear-gradient(160deg, #07121A 0%, #0B1B2B 100%)',
    baseColor: '#091622',
    accent: '#34D399',
    sentBubbleColor: '#047857',
    receivedBubbleColor: '#172336',
  },
  {
    id: 'grad_ocean_silk',
    name: 'Ocean Silk',
    subtitle: 'Deep abyssal blue & turquoise',
    backgroundCss: 'linear-gradient(165deg, #04131E 0%, #0A2E42 54%, #061A26 100%)',
    baseColor: '#071F2E',
    accent: '#38BDF8',
    sentBubbleColor: '#0369A1',
    receivedBubbleColor: '#122A3A',
  },
  {
    id: 'grad_mint_daylight',
    name: 'Mint Daylight',
    subtitle: 'Crisp sky & pastel sage',
    backgroundCss: 'linear-gradient(145deg, #ECFDF5 0%, #E0F2FE 55%, #F0FDF4 100%)',
    baseColor: '#ECFDF5',
    accent: '#059669',
    sentBubbleColor: '#A7F3D0',
    receivedBubbleColor: '#FFFFFF',
    isLight: true,
  },
  {
    id: 'grad_lavender_cloud',
    name: 'Lavender Cloud',
    subtitle: 'Soft periwinkle & rose mist',
    backgroundCss: 'linear-gradient(145deg, #F5F3FF 0%, #EDE9FE 50%, #FCE7F3 100%)',
    baseColor: '#F5F3FF',
    accent: '#7C3AED',
    sentBubbleColor: '#DDD6FE',
    receivedBubbleColor: '#FFFFFF',
    isLight: true,
  },
];

export const CHAT_WALLPAPER_PATTERNS: Array<{
  id: ChatWallpaperPatternId;
  label: string;
  description: string;
}> = [
  { id: 'none', label: 'None', description: 'Solid or clean gradient' },
  { id: 'dots', label: 'Polka Dots', description: 'Crisp minimalist micro dots' },
  { id: 'grid', label: 'Cyber Grid', description: 'Precision architectural lines' },
  { id: 'waves', label: 'Silk Waves', description: 'Flowing organic wave arcs' },
  { id: 'diamonds', label: 'Diamonds', description: 'Subtle geometric lattice' },
  { id: 'stars', label: 'Starlight', description: 'Night sky sparkles' },
  { id: 'hexagon', label: 'Hex Mesh', description: 'Tech honeycomb cells' },
];

export function buildWallpaperPatternDataUri(
  patternId: ChatWallpaperPatternId,
  color = '#25D366',
  opacityPct = 14
): string {
  if (!patternId || patternId === 'none') return '';
  const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(color.trim()) ? color.trim() : '#25D366';
  const alpha = Math.max(0.03, Math.min(0.65, (Number(opacityPct) || 14) / 100));
  let inner = '';
  let viewBox = '0 0 40 40';
  switch (patternId) {
    case 'dots':
      viewBox = '0 0 28 28';
      inner = `<circle cx="7" cy="7" r="1.6" fill="${safeColor}" fill-opacity="${alpha}"/><circle cx="21" cy="21" r="1.6" fill="${safeColor}" fill-opacity="${alpha}"/>`;
      break;
    case 'grid':
      viewBox = '0 0 32 32';
      inner = `<path d="M32 0H0v32" fill="none" stroke="${safeColor}" stroke-opacity="${alpha}" stroke-width="1"/>`;
      break;
    case 'waves':
      viewBox = '0 0 48 24';
      inner = `<path d="M0 12 Q12 2 24 12 T48 12" fill="none" stroke="${safeColor}" stroke-opacity="${alpha}" stroke-width="1.35"/><path d="M0 24 Q12 14 24 24 T48 24" fill="none" stroke="${safeColor}" stroke-opacity="${Math.max(0.03, alpha * 0.75)}" stroke-width="1"/>`;
      break;
    case 'diamonds':
      viewBox = '0 0 36 36';
      inner = `<path d="M18 2 L34 18 L18 34 L2 18 Z" fill="none" stroke="${safeColor}" stroke-opacity="${alpha}" stroke-width="1.1"/>`;
      break;
    case 'stars':
      viewBox = '0 0 48 48';
      inner = `<path d="M12 6 L13.4 10.6 L18 12 L13.4 13.4 L12 18 L10.6 13.4 L6 12 L10.6 10.6 Z" fill="${safeColor}" fill-opacity="${alpha}"/><circle cx="34" cy="30" r="1.3" fill="${safeColor}" fill-opacity="${alpha}"/><circle cx="38" cy="12" r="1" fill="${safeColor}" fill-opacity="${Math.max(0.03, alpha * 0.8)}"/>`;
      break;
    case 'hexagon':
      viewBox = '0 0 44 38';
      inner = `<path d="M11 0 L22 0 L27.5 9.5 L22 19 L11 19 L5.5 9.5 Z M33 19 L44 19 M0 19 L5.5 19 M27.5 9.5 L33 19 L27.5 28.5 L22 19 M11 19 L5.5 28.5 L11 38 L22 38 L27.5 28.5" fill="none" stroke="${safeColor}" stroke-opacity="${alpha}" stroke-width="1"/>`;
      break;
    default:
      return '';
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${inner}</svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

export function resolveChatThemeAppearance(prefs?: ChatCustomizationPrefs | null): {
  preset: ChatThemePreset | null;
  gradientPreset: ChatWallpaperGradientPreset | null;
  containerStyle: Record<string, string>;
  sentBubbleColor?: string;
  receivedBubbleColor?: string;
  isLightTheme?: boolean;
} {
  if (!prefs) {
    return { preset: null, gradientPreset: null, containerStyle: {} };
  }
  const preset =
    (prefs.presetThemeId
      ? CHAT_THEME_GALLERY.find((t) => t.id === prefs.presetThemeId)
      : undefined) || null;
  const gradientPreset =
    (prefs.gradientPresetId
      ? CHAT_WALLPAPER_GRADIENT_PRESETS.find((g) => g.id === prefs.gradientPresetId)
      : undefined) || null;

  const containerStyle: Record<string, string> = {};
  const patternId = prefs.patternId || 'none';
  const patternScale = Math.max(20, Math.min(72, Number(prefs.patternScale) || 36));
  const patternUri =
    patternId !== 'none'
      ? buildWallpaperPatternDataUri(patternId, prefs.patternColor || '#25D366', prefs.patternOpacity ?? 14)
      : '';

  if (prefs.customWallpaperUrl && isSafeCustomImageUrl(prefs.customWallpaperUrl)) {
    containerStyle.backgroundImage = `linear-gradient(rgba(11,20,26,0.35), rgba(11,20,26,0.35)), url("${prefs.customWallpaperUrl}")`;
    containerStyle.backgroundSize = 'cover';
    containerStyle.backgroundPosition = 'center';
  } else {
    let baseCss = '';
    let baseColor = '';
    if (gradientPreset) {
      baseCss = gradientPreset.backgroundCss;
      baseColor = gradientPreset.baseColor;
    } else if (prefs.customBgColor && /^#[0-9a-fA-F]{3,8}$/.test(prefs.customBgColor.trim())) {
      baseColor = prefs.customBgColor.trim();
      baseCss = baseColor;
    } else if (preset) {
      baseColor = preset.backgroundColor;
      baseCss = preset.backgroundCss || preset.backgroundColor;
    } else if (patternUri) {
      baseColor = '#0B141A';
      baseCss = baseColor;
    }

    if (patternUri) {
      containerStyle.backgroundColor = baseColor || '#0B141A';
      if (baseCss && (baseCss.includes('gradient') || baseCss.includes('url('))) {
        containerStyle.backgroundImage = `${patternUri}, ${baseCss}`;
        containerStyle.backgroundRepeat = 'repeat, no-repeat';
        containerStyle.backgroundSize = `${patternScale}px ${patternScale}px, cover`;
      } else {
        containerStyle.backgroundImage = patternUri;
        containerStyle.backgroundRepeat = 'repeat';
        containerStyle.backgroundSize = `${patternScale}px ${patternScale}px`;
      }
    } else if (baseCss) {
      containerStyle.background = baseCss;
    }
  }

  return {
    preset,
    gradientPreset,
    containerStyle,
    sentBubbleColor:
      prefs.sentBubbleColor && /^#[0-9a-fA-F]{3,8}$/.test(prefs.sentBubbleColor.trim())
        ? prefs.sentBubbleColor.trim()
        : gradientPreset?.sentBubbleColor || preset?.sentBubbleColor,
    receivedBubbleColor:
      prefs.receivedBubbleColor && /^#[0-9a-fA-F]{3,8}$/.test(prefs.receivedBubbleColor.trim())
        ? prefs.receivedBubbleColor.trim()
        : gradientPreset?.receivedBubbleColor || preset?.receivedBubbleColor,
    isLightTheme: Boolean(
      (gradientPreset?.isLight || (preset?.isLight && !gradientPreset)) &&
        !prefs.customBgColor &&
        !prefs.customWallpaperUrl
    ),
  };
}

export const EXPERIENCE_THEME_CATALOG: Array<{
  id: ExperienceThemeId;
  label: string;
  subtitle: string;
  accent: string;
  previewBg: string;
  isLight?: boolean;
}> = [
  {
    id: 'nexus_dark',
    label: 'Nexus Obsidian Dark',
    subtitle: 'Signature deep obsidian with emerald accents',
    accent: '#25D366',
    previewBg: '#0B141A',
  },
  {
    id: 'emerald_pro',
    label: 'Emerald Matrix Pro',
    subtitle: 'Rich forest-emerald glow accents & high contrast',
    accent: '#00E676',
    previewBg: '#061511',
  },
  {
    id: 'cyan_cyber',
    label: 'Cyan Aurora Glass',
    subtitle: 'Electric cyan highlight with cool midnight tone',
    accent: '#06B6D4',
    previewBg: '#07131E',
  },
  {
    id: 'light_clean',
    label: 'Daylight Minimal',
    subtitle: 'Bright crisp daylight canvas with teal emerald',
    accent: '#00A884',
    previewBg: '#F4F7F9',
    isLight: true,
  },
];

const LOCAL_PREFS_PREFIX = 'cwf_exp_prefs_v1_';
const audioElementCache = new Map<string, HTMLAudioElement>();
let activeSoundElement: HTMLAudioElement | null = null;

export function isSafeSoundUrl(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('preset:') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:audio/') ||
    trimmed.startsWith('/')
  );
}

export async function readAndValidateAudioFile(
  file: File
): Promise<{ dataUrl: string; sizeBytes: number; mimeType: string }> {
  const MAX_RAW_BYTES = 340 * 1024;
  const MAX_DATA_URI_CHARS = 480_000;
  const isAudioExt = /\.(mp3|wav|ogg|m4a|aac|webm|opus)$/i.test(file.name);
  if (!file.type.startsWith('audio/') && !isAudioExt) {
    throw new Error('Please upload an audio file (MP3, WAV, OGG, M4A, AAC, or WebM).');
  }
  if (file.size > MAX_RAW_BYTES) {
    throw new Error('Audio file must be 340 KB or smaller for instant real-time sync.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected audio file.'));
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Invalid audio file format.'));
    };
    reader.readAsDataURL(file);
  });
  if (!dataUrl.startsWith('data:audio/') && isAudioExt) {
    const idx = dataUrl.indexOf(',');
    const normalized = idx > 0 ? `data:audio/mpeg;base64,${dataUrl.slice(idx + 1)}` : dataUrl;
    if (normalized.length > MAX_DATA_URI_CHARS) {
      throw new Error('Encoded audio file exceeds cloud limit (480 KB). Use a shorter clip.');
    }
    return { dataUrl: normalized, sizeBytes: file.size, mimeType: 'audio/mpeg' };
  }
  if (dataUrl.length > MAX_DATA_URI_CHARS) {
    throw new Error('Encoded audio file exceeds cloud limit (480 KB). Use a shorter clip.');
  }
  return {
    dataUrl,
    sizeBytes: file.size,
    mimeType: file.type || 'audio/mpeg',
  };
}

function playSynthPreset(presetId: string, volume = 0.8): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const peak = Math.max(0.02, Math.min(0.18, volume * 0.14));

    const playTone = (
      type: OscillatorType,
      freqStart: number,
      freqEnd: number,
      startOffset: number,
      duration: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now + startOffset);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(40, freqEnd),
          now + startOffset + duration
        );
      }
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.linearRampToValueAtTime(peak, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    switch (presetId) {
      case 'preset:outgoing_tick':
        playTone('triangle', 520, 760, 0, 0.08);
        break;
      case 'preset:outgoing_whoosh':
        playTone('sine', 420, 880, 0, 0.11);
        break;
      case 'preset:incoming_crystal':
        playTone('sine', 987.77, 987.77, 0, 0.12);
        playTone('sine', 1318.51, 1318.51, 0.09, 0.18);
        break;
      case 'preset:incoming_aurora':
        playTone('sine', 587.33, 880, 0, 0.16);
        playTone('triangle', 1174.66, 1174.66, 0.11, 0.22);
        break;
      case 'preset:group_chime':
        playTone('sine', 523.25, 523.25, 0, 0.14);
        playTone('sine', 659.25, 659.25, 0.07, 0.15);
        playTone('sine', 783.99, 783.99, 0.14, 0.22);
        break;
      case 'preset:group_pulse':
        playTone('triangle', 493.88, 659.25, 0, 0.12);
        playTone('sine', 783.99, 987.77, 0.1, 0.2);
        break;
      case 'preset:call_nexus':
        playTone('sine', 659.25, 659.25, 0, 0.18);
        playTone('sine', 880, 880, 0.16, 0.28);
        break;
      case 'preset:call_marimba':
        playTone('sine', 523.25, 523.25, 0, 0.14);
        playTone('sine', 659.25, 659.25, 0.12, 0.14);
        playTone('sine', 783.99, 783.99, 0.24, 0.22);
        break;
      case 'preset:announce_beacon':
        playTone('triangle', 587.33, 587.33, 0, 0.14);
        playTone('sine', 880, 1046.5, 0.12, 0.28);
        break;
      case 'preset:announce_fanfare':
        playTone('sine', 523.25, 523.25, 0, 0.1);
        playTone('sine', 783.99, 783.99, 0.09, 0.12);
        playTone('sine', 1046.5, 1046.5, 0.18, 0.28);
        break;
      case 'preset:incoming_emerald':
      default:
        playTone('sine', 660, 980, 0, 0.18);
        break;
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    // Ignore autoplay restriction before user interaction
  }
}

export function stopExperienceAudioPreview(): void {
  if (activeSoundElement) {
    try {
      activeSoundElement.pause();
      activeSoundElement.currentTime = 0;
    } catch {
      // ignore
    }
    activeSoundElement = null;
  }
}

function getCachedAudioElement(url: string): HTMLAudioElement {
  const existing = audioElementCache.get(url);
  if (existing) {
    existing.currentTime = 0;
    return existing;
  }
  if (audioElementCache.size >= 24) {
    const oldestKey = audioElementCache.keys().next().value;
    if (oldestKey) audioElementCache.delete(oldestKey);
  }
  const el = new Audio(url);
  el.preload = 'auto';
  audioElementCache.set(url, el);
  return el;
}

export async function previewExperienceSoundItem(
  item: ExperienceSoundItem,
  volume = 0.85
): Promise<boolean> {
  if (!item || !isSafeSoundUrl(item.audioUrl)) return false;
  stopExperienceAudioPreview();
  if (item.audioUrl.startsWith('preset:')) {
    playSynthPreset(item.audioUrl, volume);
    return true;
  }
  try {
    const el = getCachedAudioElement(item.audioUrl);
    el.volume = Math.max(0, Math.min(1, volume));
    activeSoundElement = el;
    await el.play();
    return true;
  } catch {
    return false;
  }
}

export function resolveSelectedSoundItem(
  category: SoundEventCategory,
  userPrefs: UserExperiencePrefs,
  globalConfig: ExperienceCenterConfig,
  customSounds: ExperienceSoundItem[]
): ExperienceSoundItem | null {
  const allSounds = [
    ...customSounds.filter((s) => s.enabled),
    ...BUILTIN_EXPERIENCE_SOUNDS,
  ];
  const userPickId = userPrefs.selectedSounds?.[category];
  if (userPickId === 'silent') return null;
  if (userPickId) {
    const foundUser = allSounds.find((s) => s.id === userPickId && s.category === category);
    if (foundUser) return foundUser;
  }
  const adminDefaultId = globalConfig.defaultSoundIds?.[category];
  if (adminDefaultId === 'silent') return null;
  if (adminDefaultId) {
    const foundAdmin = allSounds.find((s) => s.id === adminDefaultId && s.category === category);
    if (foundAdmin) return foundAdmin;
  }
  const catDefault = allSounds.find((s) => s.category === category && s.isDefault);
  return catDefault || allSounds.find((s) => s.category === category) || null;
}

export function playExperienceSound(
  category: SoundEventCategory,
  userPrefs: UserExperiencePrefs,
  globalConfig: ExperienceCenterConfig,
  customSounds: ExperienceSoundItem[],
  volume = 0.82
): boolean {
  const item = resolveSelectedSoundItem(category, userPrefs, globalConfig, customSounds);
  if (!item) return false;
  if (item.audioUrl.startsWith('preset:')) {
    playSynthPreset(item.audioUrl, volume);
    return true;
  }
  try {
    const el = getCachedAudioElement(item.audioUrl);
    el.volume = Math.max(0, Math.min(1, volume));
    void el.play().catch(() => {
      // Fallback to default synth if audio playback fails
      const fallback = BUILTIN_EXPERIENCE_SOUNDS.find((s) => s.category === category);
      if (fallback) playSynthPreset(fallback.audioUrl, volume);
    });
    return true;
  } catch {
    return false;
  }
}

export function startExperienceCallRingLoop(
  userPrefs: UserExperiencePrefs,
  globalConfig: ExperienceCenterConfig,
  customSounds: ExperienceSoundItem[]
): (() => void) | null {
  const item = resolveSelectedSoundItem('call', userPrefs, globalConfig, customSounds);
  if (!item) return () => {};
  if (item.audioUrl.startsWith('preset:')) {
    return null; // Caller falls back cleanly to standard WebRTC ringtone loop
  }
  let stopped = false;
  const el = new Audio(item.audioUrl);
  el.loop = true;
  el.volume = 0.85;
  void el.play().catch(() => {});
  return () => {
    if (stopped) return;
    stopped = true;
    try {
      el.pause();
      el.currentTime = 0;
    } catch {
      // ignore
    }
  };
}

export function normalizeExperienceCenterConfig(
  raw?: Partial<ExperienceCenterConfig> | null
): ExperienceCenterConfig {
  const d = DEFAULT_EXPERIENCE_CENTER_CONFIG;
  const validLang = (v: unknown): VoiceLangCode => (v === 'bn-BD' ? 'bn-BD' : 'en-US');
  const validGender = (v: unknown): VoiceGenderOption => (v === 'male' ? 'male' : 'female');
  const validThemes: ExperienceThemeId[] = Array.isArray(raw?.availableThemes)
    ? raw!.availableThemes.filter(
        (t): t is ExperienceThemeId =>
          t === 'nexus_dark' || t === 'emerald_pro' || t === 'cyan_cyber' || t === 'light_clean'
      )
    : d.availableThemes;

  return {
    welcomeVoiceEnabled:
      typeof raw?.welcomeVoiceEnabled === 'boolean'
        ? raw.welcomeVoiceEnabled
        : d.welcomeVoiceEnabled,
    welcomeVoiceMode: raw?.welcomeVoiceMode === 'url' ? 'url' : 'tts',
    welcomeVoiceText:
      typeof raw?.welcomeVoiceText === 'string' && raw.welcomeVoiceText.trim()
        ? raw.welcomeVoiceText.slice(0, 320)
        : d.welcomeVoiceText,
    welcomeVoiceUrl: typeof raw?.welcomeVoiceUrl === 'string' ? raw.welcomeVoiceUrl.slice(0, 500) : '',
    welcomeVoiceLang: validLang(raw?.welcomeVoiceLang),
    welcomeVoiceGender: validGender(raw?.welcomeVoiceGender),
    welcomeVoiceVolume:
      typeof raw?.welcomeVoiceVolume === 'number' && Number.isFinite(raw.welcomeVoiceVolume)
        ? Math.max(0, Math.min(1, raw.welcomeVoiceVolume))
        : d.welcomeVoiceVolume,
    goodbyeVoiceEnabled:
      typeof raw?.goodbyeVoiceEnabled === 'boolean'
        ? raw.goodbyeVoiceEnabled
        : d.goodbyeVoiceEnabled,
    goodbyeVoiceMode: raw?.goodbyeVoiceMode === 'url' ? 'url' : 'tts',
    goodbyeVoiceText:
      typeof raw?.goodbyeVoiceText === 'string' && raw.goodbyeVoiceText.trim()
        ? raw.goodbyeVoiceText.slice(0, 320)
        : d.goodbyeVoiceText,
    goodbyeVoiceUrl: typeof raw?.goodbyeVoiceUrl === 'string' ? raw.goodbyeVoiceUrl.slice(0, 500) : '',
    goodbyeVoiceLang: validLang(raw?.goodbyeVoiceLang),
    goodbyeVoiceGender: validGender(raw?.goodbyeVoiceGender),
    goodbyeVoiceVolume:
      typeof raw?.goodbyeVoiceVolume === 'number' && Number.isFinite(raw.goodbyeVoiceVolume)
        ? Math.max(0, Math.min(1, raw.goodbyeVoiceVolume))
        : d.goodbyeVoiceVolume,
    aiVoiceAssistantEnabled:
      typeof raw?.aiVoiceAssistantEnabled === 'boolean'
        ? raw.aiVoiceAssistantEnabled
        : d.aiVoiceAssistantEnabled,
    soundStudioEnabled:
      typeof raw?.soundStudioEnabled === 'boolean'
        ? raw.soundStudioEnabled
        : d.soundStudioEnabled,
    digitalIdentityEnabled:
      typeof raw?.digitalIdentityEnabled === 'boolean'
        ? raw.digitalIdentityEnabled
        : d.digitalIdentityEnabled,
    chatCustomizationEnabled:
      typeof raw?.chatCustomizationEnabled === 'boolean'
        ? raw.chatCustomizationEnabled
        : d.chatCustomizationEnabled,
    availableThemes: validThemes.length > 0 ? validThemes : d.availableThemes,
    defaultSoundIds: {
      ...d.defaultSoundIds,
      ...(raw?.defaultSoundIds || {}),
    },
    defaultChatCustomization: normalizeChatCustomization(raw?.defaultChatCustomization),
    updatedAtMs: typeof raw?.updatedAtMs === 'number' ? raw.updatedAtMs : 0,
    updatedByUid: typeof raw?.updatedByUid === 'string' ? raw.updatedByUid : undefined,
  };
}

export function normalizeChatCustomization(
  raw?: Partial<ChatCustomizationPrefs> | null
): ChatCustomizationPrefs {
  const d = DEFAULT_CHAT_CUSTOMIZATION;
  const validBg = (v: unknown): ExperienceChatBackgroundId =>
    v === 'emerald_glass' ||
    v === 'cyan_aurora' ||
    v === 'midnight_grid' ||
    v === 'obsidian_pure'
      ? v
      : 'default';
  const validBubble = (v: unknown): ExperienceBubbleStyleId =>
    v === 'glass' || v === 'pill' || v === 'minimal' ? v : 'classic';
  const validCorner = (v: unknown): ExperienceCornerStyleId =>
    v === 'soft' || v === 'sharp' ? v : 'rounded';
  const validTheme = (v: unknown): ExperienceThemeId =>
    v === 'emerald_pro' || v === 'cyan_cyber' || v === 'light_clean'
      ? v
      : 'nexus_dark';
  const safeHex = (v: unknown): string => {
    const s = typeof v === 'string' ? v.trim() : '';
    return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : '';
  };
  const validCat = (v: unknown): ChatThemeCategory =>
    CHAT_THEME_CATEGORIES.includes(v as ChatThemeCategory) ? (v as ChatThemeCategory) : 'Dark';

  const validPattern = (v: unknown): ChatWallpaperPatternId =>
    v === 'dots' ||
    v === 'grid' ||
    v === 'waves' ||
    v === 'diamonds' ||
    v === 'stars' ||
    v === 'hexagon'
      ? v
      : 'none';

  return {
    backgroundStyle: validBg(raw?.backgroundStyle),
    bubbleStyle: validBubble(raw?.bubbleStyle),
    cornerStyle: validCorner(raw?.cornerStyle),
    fontSize:
      raw?.fontSize === 'Small' || raw?.fontSize === 'Large' ? raw.fontSize : 'Medium',
    showTimestamps:
      typeof raw?.showTimestamps === 'boolean' ? raw.showTimestamps : d.showTimestamps,
    compactSpacing:
      typeof raw?.compactSpacing === 'boolean' ? raw.compactSpacing : d.compactSpacing,
    themeId: validTheme(raw?.themeId),
    presetThemeId:
      typeof raw?.presetThemeId === 'string' && raw.presetThemeId.trim()
        ? raw.presetThemeId.trim().slice(0, 64)
        : d.presetThemeId,
    category: validCat(raw?.category),
    customBgColor: safeHex(raw?.customBgColor),
    customWallpaperUrl:
      typeof raw?.customWallpaperUrl === 'string' &&
      isSafeCustomImageUrl(raw.customWallpaperUrl) &&
      raw.customWallpaperUrl.length <= 450_000
        ? raw.customWallpaperUrl.trim()
        : '',
    gradientPresetId:
      typeof raw?.gradientPresetId === 'string' && raw.gradientPresetId.trim()
        ? raw.gradientPresetId.trim().slice(0, 64)
        : '',
    patternId: validPattern(raw?.patternId),
    patternColor: safeHex(raw?.patternColor) || d.patternColor || '#25D366',
    patternOpacity:
      typeof raw?.patternOpacity === 'number' && Number.isFinite(raw.patternOpacity)
        ? Math.max(4, Math.min(60, Math.round(raw.patternOpacity)))
        : d.patternOpacity ?? 14,
    patternScale:
      typeof raw?.patternScale === 'number' && Number.isFinite(raw.patternScale)
        ? Math.max(20, Math.min(72, Math.round(raw.patternScale)))
        : d.patternScale ?? 36,
    sentBubbleColor: safeHex(raw?.sentBubbleColor),
    receivedBubbleColor: safeHex(raw?.receivedBubbleColor),
    headerColor: safeHex(raw?.headerColor),
    fontStyle:
      raw?.fontStyle === 'rounded' ||
      raw?.fontStyle === 'serif' ||
      raw?.fontStyle === 'mono' ||
      raw?.fontStyle === 'modern' ||
      raw?.fontStyle === 'handwriting'
        ? raw.fontStyle
        : 'default',
    emojiStyle:
      raw?.emojiStyle === 'large' ||
      raw?.emojiStyle === 'compact' ||
      raw?.emojiStyle === 'bouncy'
        ? raw.emojiStyle
        : 'native',
    wallpaperBrightness:
      typeof raw?.wallpaperBrightness === 'number' && Number.isFinite(raw.wallpaperBrightness)
        ? Math.max(40, Math.min(140, Math.round(raw.wallpaperBrightness)))
        : 100,
    wallpaperOpacity:
      typeof raw?.wallpaperOpacity === 'number' && Number.isFinite(raw.wallpaperOpacity)
        ? Math.max(15, Math.min(100, Math.round(raw.wallpaperOpacity)))
        : 100,
    animationEffect:
      raw?.animationEffect === 'aurora' ||
      raw?.animationEffect === 'bubbles' ||
      raw?.animationEffect === 'starfield' ||
      raw?.animationEffect === 'fireflies' ||
      raw?.animationEffect === 'snow' ||
      raw?.animationEffect === 'neon_pulse' ||
      raw?.animationEffect === 'gradient_drift'
        ? raw.animationEffect
        : 'none',
    reducedMotion: typeof raw?.reducedMotion === 'boolean' ? raw.reducedMotion : false,
  };
}

export function normalizeUserExperiencePrefs(
  uid: string,
  raw?: Partial<UserExperiencePrefs> | null
): UserExperiencePrefs {
  const d = DEFAULT_USER_EXPERIENCE_PREFS;
  const rawUniverses =
    raw?.chatUniverses && typeof raw.chatUniverses === 'object' ? raw.chatUniverses : {};
  const chatUniverses: Record<string, PerChatUniversePrefs> = {};
  for (const [cid, entry] of Object.entries(rawUniverses)) {
    if (!cid || cid.length > 140 || !entry || typeof entry !== 'object') continue;
    chatUniverses[cid] = {
      ...normalizeChatCustomization(entry),
      chatId: cid,
      soundId: typeof entry.soundId === 'string' ? entry.soundId.slice(0, 80) : undefined,
      useSharedTheme: typeof entry.useSharedTheme === 'boolean' ? entry.useSharedTheme : undefined,
      updatedAtMs: typeof entry.updatedAtMs === 'number' ? entry.updatedAtMs : 0,
    };
  }

  const companionPrivacy: CompanionPrivacyConfig = {
    allowChatReadOnInvoke: Boolean(raw?.companionPrivacy?.allowChatReadOnInvoke),
    allowReplySuggestions:
      raw?.companionPrivacy?.allowReplySuggestions !== undefined
        ? Boolean(raw.companionPrivacy.allowReplySuggestions)
        : DEFAULT_COMPANION_PRIVACY.allowReplySuggestions,
    allowWriteAssist:
      raw?.companionPrivacy?.allowWriteAssist !== undefined
        ? Boolean(raw.companionPrivacy.allowWriteAssist)
        : DEFAULT_COMPANION_PRIVACY.allowWriteAssist,
    allowConversationSummary: Boolean(raw?.companionPrivacy?.allowConversationSummary),
    updatedAtMs:
      typeof raw?.companionPrivacy?.updatedAtMs === 'number'
        ? raw.companionPrivacy.updatedAtMs
        : 0,
  };

  const translatorPrefs: TranslatorPrefs = {
    preferredLanguage:
      typeof raw?.translatorPrefs?.preferredLanguage === 'string' &&
      raw.translatorPrefs.preferredLanguage.trim()
        ? raw.translatorPrefs.preferredLanguage.trim().slice(0, 16)
        : DEFAULT_TRANSLATOR_PREFS.preferredLanguage,
    autoShowOriginal:
      raw?.translatorPrefs?.autoShowOriginal !== undefined
        ? Boolean(raw.translatorPrefs.autoShowOriginal)
        : DEFAULT_TRANSLATOR_PREFS.autoShowOriginal,
  };

  const memoryBookmarks: MemoryBookmarkRecord[] = Array.isArray(raw?.memoryBookmarks)
    ? raw!.memoryBookmarks
        .filter((b): b is MemoryBookmarkRecord => Boolean(b && b.id && b.chatId && b.messageId))
        .slice(0, 200)
        .map((b) => ({
          id: String(b.id).slice(0, 80),
          chatId: String(b.chatId).slice(0, 128),
          messageId: String(b.messageId).slice(0, 80),
          preview: String(b.preview || '').slice(0, 200),
          type: b.type || 'text',
          mediaUrl: typeof b.mediaUrl === 'string' ? b.mediaUrl.slice(0, 400) : undefined,
          createdAtMs: Number(b.createdAtMs) || 0,
          note: typeof b.note === 'string' ? b.note.slice(0, 160) : undefined,
        }))
    : [];

  const vaultConfig: PrivateVaultConfig = {
    lockedChatIds: Array.isArray(raw?.vaultConfig?.lockedChatIds)
      ? Array.from(new Set(raw!.vaultConfig!.lockedChatIds.map((id) => String(id).slice(0, 128)))).slice(0, 200)
      : [],
    pinHash:
      typeof raw?.vaultConfig?.pinHash === 'string' ? raw.vaultConfig.pinHash.slice(0, 128) : undefined,
    pinSalt:
      typeof raw?.vaultConfig?.pinSalt === 'string' ? raw.vaultConfig.pinSalt.slice(0, 64) : undefined,
    biometricEnabled: Boolean(raw?.vaultConfig?.biometricEnabled),
    recoveryHint:
      typeof raw?.vaultConfig?.recoveryHint === 'string'
        ? raw.vaultConfig.recoveryHint.slice(0, 100)
        : DEFAULT_PRIVATE_VAULT_CONFIG.recoveryHint,
    updatedAtMs:
      typeof raw?.vaultConfig?.updatedAtMs === 'number' ? raw.vaultConfig.updatedAtMs : 0,
  };

  return {
    uid: uid || raw?.uid || '',
    welcomeVoiceEnabled:
      typeof raw?.welcomeVoiceEnabled === 'boolean'
        ? raw.welcomeVoiceEnabled
        : d.welcomeVoiceEnabled,
    goodbyeVoiceEnabled:
      typeof raw?.goodbyeVoiceEnabled === 'boolean'
        ? raw.goodbyeVoiceEnabled
        : d.goodbyeVoiceEnabled,
    voiceLang: raw?.voiceLang === 'bn-BD' ? 'bn-BD' : 'en-US',
    voiceGender: raw?.voiceGender === 'male' ? 'male' : 'female',
    aiVoiceAutoSpeak:
      typeof raw?.aiVoiceAutoSpeak === 'boolean' ? raw.aiVoiceAutoSpeak : d.aiVoiceAutoSpeak,
    selectedSounds: {
      ...d.selectedSounds,
      ...(raw?.selectedSounds || {}),
    },
    chatCustomization: normalizeChatCustomization(raw?.chatCustomization),
    chatUniverses,
    companionPrivacy,
    translatorPrefs,
    memoryBookmarks,
    vaultConfig,
    updatedAtMs: typeof raw?.updatedAtMs === 'number' ? raw.updatedAtMs : 0,
  };
}

export function getCachedUserExperiencePrefs(uid: string): UserExperiencePrefs {
  if (!uid) return DEFAULT_USER_EXPERIENCE_PREFS;
  try {
    const raw = localStorage.getItem(`${LOCAL_PREFS_PREFIX}${uid}`);
    if (!raw) return normalizeUserExperiencePrefs(uid, null);
    return normalizeUserExperiencePrefs(uid, JSON.parse(raw) as Partial<UserExperiencePrefs>);
  } catch {
    return normalizeUserExperiencePrefs(uid, null);
  }
}

export function cacheUserExperiencePrefs(prefs: UserExperiencePrefs): void {
  if (!prefs.uid) return;
  try {
    localStorage.setItem(`${LOCAL_PREFS_PREFIX}${prefs.uid}`, JSON.stringify(prefs));
  } catch {
    // ignore storage limits
  }
}

export function subscribeExperienceCenterConfig(
  onUpdate: (cfg: ExperienceCenterConfig) => void
): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'experience_center'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_EXPERIENCE_CENTER_CONFIG);
        return;
      }
      onUpdate(normalizeExperienceCenterConfig(snap.data() as Partial<ExperienceCenterConfig>));
    },
    () => {
      onUpdate(DEFAULT_EXPERIENCE_CENTER_CONFIG);
    }
  );
}

export async function saveExperienceCenterConfig(
  cfg: ExperienceCenterConfig,
  adminUid: string
): Promise<ExperienceCenterConfig> {
  const effectiveUid = (auth.currentUser?.uid || adminUid || '').trim();
  const normalized = normalizeExperienceCenterConfig({
    ...cfg,
    updatedAtMs: Date.now(),
    updatedByUid: effectiveUid,
  });
  const path = 'app_config/experience_center';
  try {
    await setDoc(doc(db, 'app_config', 'experience_center'), {
      ...normalized,
      updatedByUid: effectiveUid,
      updatedAt: serverTimestamp(),
    });
    return normalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }
}

export function subscribeExperienceSounds(
  onUpdate: (items: ExperienceSoundItem[]) => void
): () => void {
  const q = query(collection(db, 'experience_sounds'), orderBy('createdAtMs', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => {
          const data = d.data() as Partial<ExperienceSoundItem>;
          return {
            id: data.id || d.id,
            name: String(data.name || 'Custom Sound'),
            category: (data.category || 'incoming') as SoundEventCategory,
            sourceType: (data.sourceType || 'url') as ExperienceSoundItem['sourceType'],
            audioUrl: String(data.audioUrl || ''),
            enabled: data.enabled !== false,
            isDefault: Boolean(data.isDefault),
            sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : undefined,
            createdAtMs: typeof data.createdAtMs === 'number' ? data.createdAtMs : 0,
            createdByUid: typeof data.createdByUid === 'string' ? data.createdByUid : undefined,
          } as ExperienceSoundItem;
        })
        .filter((s) => isSafeSoundUrl(s.audioUrl));
      onUpdate(items);
    },
    () => {
      onUpdate([]);
    }
  );
}

export async function saveExperienceSound(
  sound: ExperienceSoundItem,
  adminUid: string
): Promise<void> {
  const effectiveUid = (auth.currentUser?.uid || adminUid || '').trim();
  const cleanId = sound.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `snd_${Date.now()}`;
  const path = `experience_sounds/${cleanId}`;
  const ref = doc(db, 'experience_sounds', cleanId);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        name: sound.name.trim().slice(0, 80) || 'Custom Sound',
        category: sound.category,
        sourceType: sound.sourceType,
        audioUrl: sound.audioUrl.trim(),
        enabled: sound.enabled !== false,
        isDefault: Boolean(sound.isDefault),
        sizeBytes: typeof sound.sizeBytes === 'number' ? sound.sizeBytes : 0,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: cleanId,
        name: sound.name.trim().slice(0, 80) || 'Custom Sound',
        category: sound.category,
        sourceType: sound.sourceType,
        audioUrl: sound.audioUrl.trim(),
        enabled: sound.enabled !== false,
        isDefault: Boolean(sound.isDefault),
        sizeBytes: typeof sound.sizeBytes === 'number' ? sound.sizeBytes : 0,
        createdAtMs: sound.createdAtMs || Date.now(),
        createdByUid: effectiveUid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }
}

export async function deleteExperienceSound(soundId: string): Promise<void> {
  const path = `experience_sounds/${soundId}`;
  try {
    await deleteDoc(doc(db, 'experience_sounds', soundId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    throw err;
  }
}

export function subscribeUserExperiencePrefs(
  uid: string,
  onUpdate: (prefs: UserExperiencePrefs) => void
): () => void {
  if (!uid) {
    onUpdate(DEFAULT_USER_EXPERIENCE_PREFS);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'user_experience', uid),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(getCachedUserExperiencePrefs(uid));
        return;
      }
      const normalized = normalizeUserExperiencePrefs(
        uid,
        snap.data() as Partial<UserExperiencePrefs>
      );
      cacheUserExperiencePrefs(normalized);
      onUpdate(normalized);
    },
    () => {
      onUpdate(getCachedUserExperiencePrefs(uid));
    }
  );
}

export async function saveUserExperiencePrefs(
  uid: string,
  prefs: UserExperiencePrefs
): Promise<UserExperiencePrefs> {
  const normalized = normalizeUserExperiencePrefs(uid, {
    ...prefs,
    uid,
    updatedAtMs: Date.now(),
  });
  cacheUserExperiencePrefs(normalized);
  const path = `user_experience/${uid}`;
  try {
    await setDoc(doc(db, 'user_experience', uid), {
      ...normalized,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
  return normalized;
}

export function buildExperienceAssistantPromptContext(lang: VoiceLangCode): string {
  const langInstruction =
    lang === 'bn-BD'
      ? 'Respond naturally in concise, friendly Bengali (Bangla) unless the user specifically asks in English. Keep spoken responses clear and under 4 sentences.'
      : 'Respond naturally in concise, clear English (unless the user writes in Bengali). Keep spoken responses crisp and under 4 sentences.';
  return [
    '[NEXUS EXPERIENCE CENTER VOICE ASSISTANT]',
    langInstruction,
    'Help the user understand NEXUS CHAT PRO features accurately:',
    '- Chats & Groups: real-time encrypted messaging, typing wave indicators, disappearing messages, polls, location sharing, reactions, pinned messages.',
    '- NEXUS FREE CHAT: ultra-low-data text messaging, offline pending queue with auto-sync, Smart Data Saver, and Nearby Offline Chat (Web Bluetooth / local peer discovery).',
    '- Discover & Moments: 24-hour status stories, Discover vertical reels & posts, close friends lists.',
    '- Calls: real-time WebRTC audio & video calls with custom ringtones.',
    '- Experience Center: AI Welcome & Goodbye Voices (English & Bengali, Male & Female), Voice AI Assistant, Sound Studio, Digital Identity QR Card, and Chat Studio (custom backgrounds, bubble styles, corners, and themes).',
    '- Privacy & Security: App Lock PIN/passkey, Two-Step Verification, blocked contacts, and QR Connect.',
  ].join('\n');
}
