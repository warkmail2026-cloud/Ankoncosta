import React from 'react';
import {
  Activity,
  BadgeCheck,
  Bell,
  Bot,
  Boxes,
  Clock,
  Cpu,
  CreditCard,
  Database,
  Download,
  Eye,
  Flame,
  Gamepad2,
  Globe,
  HardDrive,
  Headphones,
  Heart,
  Image,
  KeyRound,
  Layers,
  LayoutGrid,
  Link2,
  Lock,
  Mail,
  MessageCircle,
  MessageSquare,
  Mic,
  Moon,
  Palette,
  PawPrint,
  PhoneCall,
  QrCode,
  Rocket,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Timer,
  ToggleRight,
  UserCheck,
  UserPlus,
  Users,
  Video,
  Volume2,
  Wand2,
  Wrench,
  Zap,
} from 'lucide-react';
import type {
  AdminCategoryHubConfig,
  AdminSectionId,
  DiscoveredOptionItem,
  DiscoveredOptionStatus,
} from '../types';
import {
  ADMIN_BOX_CATEGORIES,
  getCategoryDefById,
  getCategoryIdForSection,
  resolveCategoryIdForLiveOption,
} from './adminCategoryRegistry';
import {
  getGuideForAdminSection,
  getGuideForLiveOption,
  isSensitiveLiveOption,
  type SettingGuideEntry,
} from './adminGuideKnowledge';
import type { AdminNavPanelItem } from './AdminCategoryBoxDashboard';

export type IndividualOptionTypeTag =
  | 'panel'
  | 'switch'
  | 'feature'
  | 'game'
  | 'ai'
  | 'expansion'
  | 'config'
  | 'user_screen';

export interface IndividualAdminBoxItem {
  id: string;
  kind: 'panel' | 'option';
  typeTag: IndividualOptionTypeTag;
  typeLabelEn: string;
  typeLabelBn: string;
  title: string;
  shortBn: string;
  shortEn: string;
  categoryId: string;
  categoryTitle: string;
  subcategory: string;
  status: DiscoveredOptionStatus;
  statusReason?: string;
  icon: React.ComponentType<{ className?: string }>;
  iconToneClass: string;
  toggleable: boolean;
  enabledValue?: boolean;
  sensitive: boolean;
  badge?: number;
  sourcePath: string;
  guide: SettingGuideEntry;
  targetAdminSection?: AdminSectionId;
  rawPanel?: AdminNavPanelItem;
  rawOption?: DiscoveredOptionItem;
  searchText: string;
}

/**
 * Picks a unique, semantically accurate Lucide icon + subtle dark-theme accent tint
 * for any discovered live option so adjacent cards stay visually distinct and scannable.
 */
function pickOptionIcon(opt: DiscoveredOptionItem): {
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
} {
  const hay = `${opt.id} ${opt.key} ${opt.label} ${opt.subcategory}`.toLowerCase();

  if (opt.id.startsWith('screen_time:') || hay.includes('screen time')) {
    return { icon: Timer, tone: 'bg-amber-500/15 text-amber-300 border-amber-500/25' };
  }
  if (opt.id.startsWith('sleep_mode:') || hay.includes('sleep') || hay.includes('bedtime')) {
    return { icon: Moon, tone: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25' };
  }
  if (opt.id.startsWith('pet_xp:') || hay.includes('pet') || hay.includes('paw')) {
    return { icon: PawPrint, tone: 'bg-pink-500/15 text-pink-300 border-pink-500/25' };
  }
  if (opt.source === 'game_catalog' || hay.includes('game') || hay.includes('tournament')) {
    return { icon: Gamepad2, tone: 'bg-violet-500/15 text-violet-300 border-violet-500/25' };
  }
  if (hay.includes('streak') || hay.includes('fire')) {
    return { icon: Flame, tone: 'bg-orange-500/15 text-orange-300 border-orange-500/25' };
  }
  if (hay.includes('badge') || hay.includes('verif')) {
    return { icon: BadgeCheck, tone: 'bg-sky-500/15 text-sky-300 border-sky-500/25' };
  }
  if (hay.includes('payment') || hay.includes('billing') || hay.includes('bkash') || hay.includes('nagad') || hay.includes('bank') || hay.includes('plan')) {
    return { icon: CreditCard, tone: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25' };
  }
  if (hay.includes('harassment') || hay.includes('scam') || hay.includes('spam') || hay.includes('firewall') || hay.includes('linkguard') || hay.includes('link guard')) {
    return { icon: ShieldAlert, tone: 'bg-rose-500/15 text-rose-300 border-rose-500/25' };
  }
  if (hay.includes('passkey') || hay.includes('2fa') || hay.includes('totp') || hay.includes('pin') || hay.includes('vault')) {
    return { icon: KeyRound, tone: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/25' };
  }
  if (hay.includes('security') || hay.includes('privacy') || hay.includes('shield') || hay.includes('legal') || hay.includes('terms')) {
    return { icon: ShieldCheck, tone: 'bg-emerald-500/15 text-[#25D366] border-emerald-500/25' };
  }
  if (hay.includes('ai360') || hay.includes('ai ') || hay.includes('meta ai') || hay.includes('companion') || hay.includes('assistant') || hay.includes('bot')) {
    return { icon: Bot, tone: 'bg-teal-500/15 text-teal-300 border-teal-500/25' };
  }
  if (hay.includes('video call') || hay.includes('video')) {
    return { icon: Video, tone: 'bg-blue-500/15 text-blue-300 border-blue-500/25' };
  }
  if (hay.includes('voice') || hay.includes('mic') || hay.includes('transcrib')) {
    return { icon: Mic, tone: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25' };
  }
  if (hay.includes('call') || hay.includes('turn')) {
    return { icon: PhoneCall, tone: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25' };
  }
  if (hay.includes('audio') || hay.includes('sound') || hay.includes('music') || hay.includes('ringtone') || hay.includes('tone')) {
    return { icon: Volume2, tone: 'bg-amber-500/15 text-amber-300 border-amber-500/25' };
  }
  if (hay.includes('anim') || hay.includes('seasonal') || hay.includes('spark') || hay.includes('effect') || hay.includes('splash')) {
    return { icon: Sparkles, tone: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/25' };
  }
  if (hay.includes('theme') || hay.includes('wallpaper') || hay.includes('appear') || hay.includes('color') || hay.includes('ui')) {
    return { icon: Palette, tone: 'bg-purple-500/15 text-purple-300 border-purple-500/25' };
  }
  if (hay.includes('notif') || hay.includes('alert') || hay.includes('push') || hay.includes('notice') || hay.includes('bell')) {
    return { icon: Bell, tone: 'bg-amber-500/15 text-amber-300 border-amber-500/25' };
  }
  if (hay.includes('email') || hay.includes('mail')) {
    return { icon: Mail, tone: 'bg-sky-500/15 text-sky-300 border-sky-500/25' };
  }
  if (hay.includes('qr')) {
    return { icon: QrCode, tone: 'bg-slate-500/20 text-slate-200 border-slate-500/30' };
  }
  if (hay.includes('storage') || hay.includes('upload') || hay.includes('r2') || hay.includes('backup')) {
    return { icon: HardDrive, tone: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/25' };
  }
  if (hay.includes('firebase') || hay.includes('database') || hay.includes('backend') || hay.includes('api')) {
    return { icon: Database, tone: 'bg-amber-500/15 text-amber-300 border-amber-500/25' };
  }
  if (hay.includes('download') || hay.includes('apk') || hay.includes('pwa') || hay.includes('update')) {
    return { icon: Download, tone: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25' };
  }
  if (hay.includes('registration') || hay.includes('signup') || hay.includes('invite')) {
    return { icon: UserPlus, tone: 'bg-emerald-500/15 text-[#25D366] border-emerald-500/25' };
  }
  if (hay.includes('user') || hay.includes('contact') || hay.includes('friend')) {
    return { icon: Users, tone: 'bg-blue-500/15 text-blue-300 border-blue-500/25' };
  }
  if (hay.includes('group') || hay.includes('communit')) {
    return { icon: LayoutGrid, tone: 'bg-teal-500/15 text-teal-300 border-teal-500/25' };
  }
  if (hay.includes('chat') || hay.includes('message') || hay.includes('reply') || hay.includes('forward') || hay.includes('typing')) {
    return { icon: MessageCircle, tone: 'bg-emerald-500/15 text-[#25D366] border-emerald-500/25' };
  }
  if (hay.includes('story') || hay.includes('status') || hay.includes('photo') || hay.includes('image') || hay.includes('media')) {
    return { icon: Image, tone: 'bg-pink-500/15 text-pink-300 border-pink-500/25' };
  }
  if (hay.includes('support') || hay.includes('help') || hay.includes('feedback') || hay.includes('faq')) {
    return { icon: Headphones, tone: 'bg-sky-500/15 text-sky-300 border-sky-500/25' };
  }
  if (hay.includes('mainten') || hay.includes('repair') || hay.includes('doctor')) {
    return { icon: Wrench, tone: 'bg-rose-500/15 text-rose-300 border-rose-500/25' };
  }
  if (hay.includes('link') || hay.includes('url')) {
    return { icon: Link2, tone: 'bg-blue-500/15 text-blue-300 border-blue-500/25' };
  }
  if (hay.includes('translat') || hay.includes('language') || hay.includes('global') || hay.includes('timezone')) {
    return { icon: Globe, tone: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25' };
  }
  if (hay.includes('visib') || hay.includes('hidden') || hay.includes('last seen') || hay.includes('receipt')) {
    return { icon: Eye, tone: 'bg-slate-500/20 text-slate-200 border-slate-500/30' };
  }
  if (hay.includes('retention') || hay.includes('timer') || hay.includes('timeout') || hay.includes('disappear') || hay.includes('cooldown')) {
    return { icon: Clock, tone: 'bg-amber-500/15 text-amber-300 border-amber-500/25' };
  }
  if (hay.includes('lock') || hay.includes('password') || hay.includes('block') || hay.includes('restrict')) {
    return { icon: Lock, tone: 'bg-rose-500/15 text-rose-300 border-rose-500/25' };
  }
  if (hay.includes('expan') || hay.includes('studio')) {
    return { icon: Rocket, tone: 'bg-emerald-500/15 text-[#25D366] border-emerald-500/25' };
  }
  if (hay.includes('heart') || hay.includes('mood') || hay.includes('sanctuary')) {
    return { icon: Heart, tone: 'bg-pink-500/15 text-pink-300 border-pink-500/25' };
  }
  if (hay.includes('star') || hay.includes('feature') || hay.includes('vip')) {
    return { icon: Star, tone: 'bg-amber-500/15 text-amber-300 border-amber-500/25' };
  }
  if (hay.includes('device') || hay.includes('mobile') || hay.includes('offline')) {
    return { icon: Smartphone, tone: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/25' };
  }
  if (hay.includes('analytics') || hay.includes('activity') || hay.includes('health') || hay.includes('log')) {
    return { icon: Activity, tone: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25' };
  }
  if (hay.includes('ai')) {
    return { icon: Cpu, tone: 'bg-teal-500/15 text-teal-300 border-teal-500/25' };
  }
  if (opt.source === 'user_setting') {
    return { icon: UserCheck, tone: 'bg-sky-500/15 text-sky-300 border-sky-500/25' };
  }
  if (opt.source === 'expansion_feature') {
    return { icon: Wand2, tone: 'bg-violet-500/15 text-violet-300 border-violet-500/25' };
  }
  if (opt.source === 'feature_flag') {
    return { icon: Layers, tone: 'bg-emerald-500/15 text-[#25D366] border-emerald-500/25' };
  }
  if (opt.toggleable) {
    return { icon: ToggleRight, tone: 'bg-emerald-500/15 text-[#25D366] border-emerald-500/25' };
  }
  if (opt.source === 'system_setting') {
    return { icon: Settings, tone: 'bg-slate-500/20 text-slate-200 border-slate-500/30' };
  }
  return { icon: Zap, tone: 'bg-emerald-500/15 text-[#25D366] border-emerald-500/25' };
}

function getOptionTypeMeta(opt: DiscoveredOptionItem): {
  tag: IndividualOptionTypeTag;
  en: string;
  bn: string;
} {
  if (opt.source === 'game_catalog') return { tag: 'game', en: 'Game', bn: 'গেম' };
  if (opt.id.startsWith('ai360:')) return { tag: 'ai', en: 'AI Module', bn: 'AI মডিউল' };
  if (opt.source === 'expansion_feature') return { tag: 'expansion', en: 'Expansion', bn: 'এক্সপানশন' };
  if (opt.source === 'feature_flag') return { tag: 'feature', en: 'Feature Flag', bn: 'ফিচার ফ্ল্যাগ' };
  if (opt.source === 'user_setting') return { tag: 'user_screen', en: 'User Screen', bn: 'ইউজার স্ক্রিন' };
  if (opt.toggleable) return { tag: 'switch', en: 'Live Switch', bn: 'লাইভ সুইচ' };
  return { tag: 'config', en: 'Setting', bn: 'সেটিংস' };
}

const PANEL_TONES = [
  'bg-emerald-500/15 text-[#25D366] border-emerald-500/25',
  'bg-sky-500/15 text-sky-300 border-sky-500/25',
  'bg-indigo-500/15 text-indigo-300 border-indigo-500/25',
  'bg-amber-500/15 text-amber-300 border-amber-500/25',
  'bg-teal-500/15 text-teal-300 border-teal-500/25',
];

function getPanelTone(categoryId: string): string {
  switch (categoryId) {
    case 'user_management':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/25';
    case 'communication':
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/25';
    case 'ai_automation':
    case 'ai_management':
      return 'bg-teal-500/15 text-teal-300 border-teal-500/25';
    case 'finance_payments':
    case 'billing_plans':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/25';
    case 'games_arcade':
    case 'games_entertainment':
    case 'games_streaks':
      return 'bg-violet-500/15 text-violet-300 border-violet-500/25';
    case 'pet_music':
    case 'pet_control':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/25';
    case 'appearance_customization':
    case 'app_appearance':
      return 'bg-purple-500/15 text-purple-300 border-purple-500/25';
    case 'security_permissions':
    case 'security_passkeys':
      return 'bg-emerald-500/15 text-[#25D366] border-emerald-500/25';
    case 'system_deployment':
    case 'firebase_database':
      return 'bg-orange-500/15 text-orange-300 border-orange-500/25';
    case 'support_content':
      return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25';
    case 'nexus_namedrop_pro':
      return 'bg-emerald-500/15 text-[#25D366] border-emerald-500/30';
    default:
      return PANEL_TONES[Math.abs(categoryId.length) % PANEL_TONES.length];
  }
}

/**
 * Builds a complete, strictly deduplicated list where EVERY SINGLE Admin panel,
 * feature flag, toggle, game, AI module, Screen Time setting, Sleep Mode setting,
 * Pet XP setting, expansion module, and user setting screen gets its OWN separate box.
 */
export function buildIndividualAdminBoxes(
  navItems: AdminNavPanelItem[],
  allOptions: DiscoveredOptionItem[],
  hubConfig: AdminCategoryHubConfig
): IndividualAdminBoxItem[] {
  const seenIds = new Set<string>();
  const seenTitleInCat = new Set<string>();
  const boxes: IndividualAdminBoxItem[] = [];

  const validCategoryIds = new Set<string>([
    ...ADMIN_BOX_CATEGORIES.map((c) => c.id),
    ...(hubConfig.customCategories || []).map((c) => c.id),
  ]);

  const getCategoryTitle = (catId: string): string => {
    const ov = hubConfig.categoryOverrides?.[catId];
    if (ov?.name) return ov.name;
    const def = getCategoryDefById(catId);
    if (def) return def.title;
    const custom = (hubConfig.customCategories || []).find((c) => c.id === catId);
    return custom?.name || 'General & Features';
  };

  // 1. One dedicated box for every discovered non-overview Admin Panel / Section
  for (const panel of navItems) {
    if (panel.id === 'overview') continue;
    const boxId = `panel:${panel.id}`;
    if (seenIds.has(boxId)) continue;
    seenIds.add(boxId);

    const categoryId = getCategoryIdForSection(panel.id);
    const titleKey = `panel::${categoryId}::${panel.label.trim().toLowerCase()}`;
    if (seenTitleInCat.has(titleKey)) continue;
    seenTitleInCat.add(titleKey);
    const categoryTitle = getCategoryTitle(categoryId);
    const catDef = getCategoryDefById(categoryId);
    const catSearchExtra = catDef
      ? `${catDef.titleBn} ${catDef.shortTitleBn} ${catDef.highlightsEn.join(' ')} ${catDef.highlightsBn.join(' ')} ${catDef.keywords.join(' ')}`
      : '';
    const guide = getGuideForAdminSection(panel.id, panel.label);

    boxes.push({
      id: boxId,
      kind: 'panel',
      typeTag: 'panel',
      typeLabelEn: 'Admin Panel',
      typeLabelBn: 'অ্যাডমিন প্যানেল',
      title: panel.label,
      shortBn: guide.shortBn,
      shortEn: guide.shortEn || panel.subtitle,
      categoryId,
      categoryTitle,
      subcategory: panel.category || categoryTitle,
      status: 'active',
      icon: panel.icon || Boxes,
      iconToneClass: getPanelTone(categoryId),
      toggleable: false,
      sensitive: Boolean(guide.sensitive),
      badge: panel.badge,
      sourcePath: `AdminDashboard -> section="${panel.id}"`,
      guide,
      targetAdminSection: panel.id,
      rawPanel: panel,
      searchText: `${panel.label} ${panel.subtitle} ${categoryTitle} ${catSearchExtra} ${panel.id} ${guide.shortBn} ${guide.shortEn} ${guide.keywords.join(' ')}`.toLowerCase(),
    });
  }

  // 2. One dedicated box for every discovered live option, switch, feature flag, game, config, etc.
  for (const opt of allOptions) {
    // Skip admin_section duplicates since step 1 already created a dedicated box for each Admin panel
    if (opt.source === 'admin_section') continue;
    if (seenIds.has(opt.id)) continue;
    seenIds.add(opt.id);

    const categoryId = resolveCategoryIdForLiveOption(opt, hubConfig, validCategoryIds);
    const titleKey = `option::${categoryId}::${opt.label.trim().toLowerCase()}`;
    if (seenTitleInCat.has(titleKey)) continue;
    seenTitleInCat.add(titleKey);
    const categoryTitle = getCategoryTitle(categoryId);
    const catDef = getCategoryDefById(categoryId);
    const catSearchExtra = catDef
      ? `${catDef.titleBn} ${catDef.shortTitleBn} ${catDef.keywords.join(' ')}`
      : '';
    const guide = getGuideForLiveOption(opt);
    const { icon, tone } = pickOptionIcon(opt);
    const typeMeta = getOptionTypeMeta(opt);

    boxes.push({
      id: opt.id,
      kind: 'option',
      typeTag: typeMeta.tag,
      typeLabelEn: typeMeta.en,
      typeLabelBn: typeMeta.bn,
      title: opt.label,
      shortBn: guide.shortBn,
      shortEn: guide.shortEn || opt.description,
      categoryId,
      categoryTitle,
      subcategory: opt.subcategory || categoryTitle,
      status: opt.status,
      statusReason: opt.statusReason,
      icon,
      iconToneClass: tone,
      toggleable: opt.toggleable,
      enabledValue: opt.enabledValue,
      sensitive: isSensitiveLiveOption(opt),
      sourcePath: opt.sourcePath,
      guide,
      targetAdminSection: opt.targetAdminSection,
      rawOption: opt,
      searchText: `${opt.label} ${opt.description} ${opt.key} ${opt.id} ${categoryTitle} ${catSearchExtra} ${opt.subcategory} ${opt.sourcePath} ${guide.shortBn} ${guide.shortEn} ${opt.domainTokens.join(' ')} ${guide.keywords.join(' ')}`.toLowerCase(),
    });
  }

  // Ensure 100% unique readable display titles across every rendered Admin box
  const seenTitles = new Map<string, number>();
  for (const b of boxes) {
    const base = b.title.trim().toLowerCase();
    seenTitles.set(base, (seenTitles.get(base) || 0) + 1);
  }
  const usedFinal = new Set<string>();
  for (const b of boxes) {
    const base = b.title.trim().toLowerCase();
    if ((seenTitles.get(base) || 0) > 1) {
      let candidate = `${b.title} (${b.subcategory && b.subcategory.toLowerCase() !== base ? b.subcategory : b.typeLabelEn})`;
      if (usedFinal.has(candidate.toLowerCase())) {
        candidate = `${b.title} (${b.typeLabelEn} · ${b.id.split(':').pop() || b.categoryTitle})`;
      }
      b.title = candidate;
      b.searchText = `${candidate.toLowerCase()} ${b.searchText}`;
    }
    usedFinal.add(b.title.trim().toLowerCase());
  }

  return boxes;
}

// Keep unused icon imports intentionally absent from runtime warnings by referencing fallback mapping
export const FALLBACK_ADMIN_ICONS = {
  MessageSquare,
  Shield,
};
