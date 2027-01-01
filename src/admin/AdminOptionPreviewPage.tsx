import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  Bot,
  CheckCircle2,
  Compass,
  CreditCard,
  Eye,
  Flame,
  Gamepad2,
  Headphones,
  Landmark,
  Lock,
  MapPin,
  MessageSquare,
  Monitor,
  Moon,
  Navigation,
  PawPrint,
  Phone,
  Power,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  Timer,
  ToggleRight,
  Users,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type {
  AdminSectionId,
  AppAnimationConfig,
  AppBrandingConfig,
  DiscoveredOptionItem,
  FeatureFlagsConfig,
  FreeChatGlobalConfig,
  PetSystemConfig,
  ScreenTimeGlobalConfig,
  SleepModeGlobalConfig,
  SplashScreenConfig,
  SystemConfig,
} from '../types';
import {
  getGuideForAdminSection,
  getGuideForLiveOption,
  type AdminGuideLang,
  type SettingGuideEntry,
} from './adminGuideKnowledge';
import type { IndividualAdminBoxItem } from './adminIndividualOptionIndex';

export type PreviewViewport = 'mobile' | 'desktop';
export type PreviewSimMode = 'live' | 'sim_on' | 'sim_off';

export interface AdminOptionPreviewPageProps {
  lang: AdminGuideLang;
  box?: IndividualAdminBoxItem | null;
  liveOption?: DiscoveredOptionItem | null;
  sectionId?: AdminSectionId | null;
  sectionLabel?: string;
  sectionSubtitle?: string;
  systemConfig: SystemConfig;
  branding?: AppBrandingConfig;
  splashConfig?: SplashScreenConfig;
  animationConfig?: AppAnimationConfig;
  featureFlags?: FeatureFlagsConfig;
  freeChatConfig?: FreeChatGlobalConfig;
  screenTimeConfig?: ScreenTimeGlobalConfig;
  sleepModeConfig?: SleepModeGlobalConfig;
  petSystemConfig?: PetSystemConfig;
  canToggle?: boolean;
  toggling?: boolean;
  onToggleLive?: () => void;
  onOpenFullSection?: (sec: AdminSectionId) => void;
  onClose?: () => void;
}

type PreviewSceneKind =
  | 'maintenance'
  | 'maps_discover'
  | 'marketplace'
  | 'screen_time'
  | 'sleep_mode'
  | 'pet'
  | 'splash_branding'
  | 'animations'
  | 'audio_calls'
  | 'security_auth'
  | 'ai_assistant'
  | 'chats_free'
  | 'notifications_welcome'
  | 'bank_payments'
  | 'games_leaderboard'
  | 'users_hierarchy'
  | 'system_ops';

function resolvePreviewSceneKind(keyHay: string): PreviewSceneKind {
  const k = keyHay.toLowerCase();
  if (k.includes('maintenance') || k.includes('quota_guard') || k.includes('quota guard') || k.includes('emergency')) {
    return 'maintenance';
  }
  if (k.includes('discover') || k.includes('map') || k.includes('place') || k.includes('route')) {
    return 'maps_discover';
  }
  if (k.includes('marketplace') || k.includes('seller') || k.includes('shop') || k.includes('product') || k.includes('store')) {
    return 'marketplace';
  }
  if (k.includes('screen_time') || k.includes('screen time') || k.includes('screentime') || k.includes('limit')) {
    return 'screen_time';
  }
  if (k.includes('sleep') || k.includes('bedtime') || k.includes('quiet') || k.includes('wake')) {
    return 'sleep_mode';
  }
  if (k.includes('pet') || k.includes('streak') || k.includes('flame') || k.includes('friendship')) {
    return 'pet';
  }
  if (k.includes('splash') || k.includes('branding') || k.includes('logo') || k.includes('email') || k.includes('smtp') || k.includes('app_info')) {
    return 'splash_branding';
  }
  if (k.includes('animat') || k.includes('seasonal') || k.includes('motion') || k.includes('theme') || k.includes('dynamic_ui') || k.includes('custom')) {
    return 'animations';
  }
  if (k.includes('audio') || k.includes('music') || k.includes('voice') || k.includes('call') || k.includes('ringtone') || k.includes('sound')) {
    return 'audio_calls';
  }
  if (k.includes('security') || k.includes('privacy') || k.includes('auth') || k.includes('lock') || k.includes('legal') || k.includes('passkey') || k.includes('2fa') || k.includes('device')) {
    return 'security_auth';
  }
  if (k.includes('ai') || k.includes('meta_ai') || k.includes('doctor') || k.includes('support') || k.includes('bot') || k.includes('gemini')) {
    return 'ai_assistant';
  }
  if (k.includes('chat') || k.includes('free_chat') || k.includes('unlimited') || k.includes('story') || k.includes('stories') || k.includes('video') || k.includes('tiktok') || k.includes('communit') || k.includes('upload') || k.includes('message')) {
    return 'chats_free';
  }
  if (k.includes('notif') || k.includes('welcome') || k.includes('announc') || k.includes('push') || k.includes('badge')) {
    return 'notifications_welcome';
  }
  if (k.includes('bank') || k.includes('pay') || k.includes('plan') || k.includes('billing') || k.includes('vip') || k.includes('wallet')) {
    return 'bank_payments';
  }
  if (k.includes('game') || k.includes('leaderboard') || k.includes('arcade') || k.includes('quiz') || k.includes('xp')) {
    return 'games_leaderboard';
  }
  if (k.includes('user') || k.includes('verif') || k.includes('hierarch') || k.includes('role') || k.includes('admin') || k.includes('report') || k.includes('audit') || k.includes('mod')) {
    return 'users_hierarchy';
  }
  return 'system_ops';
}

export const AdminOptionPreviewPage: React.FC<AdminOptionPreviewPageProps> = ({
  lang,
  box,
  liveOption,
  sectionId,
  sectionLabel,
  sectionSubtitle,
  systemConfig,
  branding,
  splashConfig,
  animationConfig,
  freeChatConfig,
  screenTimeConfig,
  sleepModeConfig,
  petSystemConfig,
  canToggle = false,
  toggling = false,
  onToggleLive,
  onOpenFullSection,
  onClose,
}) => {
  const isBn = lang === 'bn';
  const [viewport, setViewport] = useState<PreviewViewport>('mobile');
  const [simMode, setSimMode] = useState<PreviewSimMode>('live');

  const meta = useMemo(() => {
    const targetSection = box?.targetAdminSection || liveOption?.targetAdminSection || sectionId || null;
    const rawTitle = box?.title || liveOption?.label || sectionLabel || (targetSection ? targetSection.replace(/_/g, ' ') : 'Admin Option');
    const guide: SettingGuideEntry =
      box?.guide ||
      (liveOption
        ? getGuideForLiveOption(liveOption)
        : targetSection
          ? getGuideForAdminSection(targetSection, rawTitle)
          : {
              title: rawTitle,
              shortBn: sectionSubtitle || 'লাইভ ইউজার প্রিভিউ',
              shortEn: sectionSubtitle || 'Dedicated user-side preview for this Admin module.',
              whatBn: sectionSubtitle || 'ইউজার অ্যাপে এই অপশনের আসল প্রভাব এখানে লাইভ প্রিভিউ হয়।',
              whatEn: sectionSubtitle || 'Preview how this setting looks and behaves for users.',
              howItWorksBn: 'লাইভ অবস্থায় বা Simulate ON/OFF করে দুই অবস্থাই যাচাই করুন।',
              howItWorksEn: 'Switch between Live, Simulated ON, and Simulated OFF to verify user experience.',
              onEffectBn: 'এই অপশন চালু থাকলে ইউজাররা ফিচারটি সম্পূর্ণভাবে ব্যবহার করতে পারবে।',
              onEffectEn: 'Enabled for connected users in real time.',
              offEffectBn: 'বন্ধ থাকলে ফিচারটি ইউজার অ্যাপে সীমিত বা লুকানো থাকবে।',
              offEffectEn: 'Disabled or restricted inside user app screens.',
              whenToUseBn: 'সেটিংস সেভ করার আগে ইউজার স্ক্রিন দেখতে ব্যবহার করুন।',
              whenToUseEn: 'Use before publishing changes to confirm exact user UI behavior.',
              exampleBn: 'লাইভ বা Simulate ON/OFF বাটনে চাপ দিন।',
              exampleEn: 'Tap Live State, Simulate ON, or Simulate OFF above the canvas.',
              severity: 'low' as const,
              keywords: [rawTitle.toLowerCase()],
            });

    const toggleable = Boolean(box?.toggleable ?? liveOption?.toggleable ?? false);
    const liveActive =
      box?.enabledValue !== undefined
        ? Boolean(box.enabledValue)
        : liveOption?.enabledValue !== undefined
          ? Boolean(liveOption.enabledValue)
          : (box?.status || liveOption?.status) === 'active' || true;

    const hay = `${box?.id || ''} ${liveOption?.id || ''} ${liveOption?.key || ''} ${targetSection || ''} ${rawTitle} ${box?.subcategory || liveOption?.subcategory || ''}`;
    const scene = resolvePreviewSceneKind(hay);

    return {
      title: rawTitle,
      subtitle:
        (isBn ? guide.shortBn : guide.shortEn) ||
        sectionSubtitle ||
        box?.categoryTitle ||
        'Admin Preview',
      categoryLabel: box?.categoryTitle || liveOption?.subcategory || 'Admin Module',
      sourcePath: box?.sourcePath || liveOption?.sourcePath || (targetSection ? `admin/section/${targetSection}` : 'admin/preview'),
      targetSection,
      toggleable,
      liveActive,
      guide,
      scene,
    };
  }, [box, liveOption, sectionId, sectionLabel, sectionSubtitle, isBn]);

  const effectiveOn =
    simMode === 'sim_on' ? true : simMode === 'sim_off' ? false : meta.liveActive;

  const appName = branding?.appName || systemConfig.appName || 'NEXUS CHAT PRO';

  const renderSceneBody = () => {
    switch (meta.scene) {
      case 'maintenance': {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-[#1F2C34] p-4 space-y-3 text-center">
            <div className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center border border-amber-500/40 bg-amber-500/10 text-amber-400">
              {effectiveOn ? <Lock className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5 text-[#25D366]" />}
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                {effectiveOn ? 'Dedicated Maintenance Page (User Locked)' : 'App Online — Normal Access'}
              </p>
              <h4 className="text-sm font-bold text-[#E9EDEF] mt-1">
                {effectiveOn
                  ? systemConfig.maintenanceTitle || 'APP TEMPORARILY UNDER MAINTENANCE'
                  : `${appName} is Live`}
              </h4>
              <p className="text-[11px] text-[#AEBAC1] mt-1 leading-relaxed">
                {effectiveOn
                  ? systemConfig.maintenanceMessage ||
                    'ADMIN is performing important updates. The app is temporarily paused and will notify you once live.'
                  : 'All users can freely open chats, discover, maps, marketplace, and calls.'}
              </p>
            </div>
            {effectiveOn && (
              <>
                <div className="grid grid-cols-3 gap-1.5 max-w-[210px] mx-auto pt-1">
                  {[
                    { v: systemConfig.maintenanceTimerEnabled ? '00' : '--', l: 'HRS' },
                    { v: systemConfig.maintenanceTimerEnabled ? '15' : '--', l: 'MIN' },
                    { v: systemConfig.maintenanceTimerEnabled ? '00' : '--', l: 'SEC' },
                  ].map((u) => (
                    <div key={u.l} className="rounded-lg bg-[#111B21] border border-[#222E35] py-1.5">
                      <div className="text-sm font-mono font-bold text-[#E9EDEF]">{u.v}</div>
                      <div className="text-[8px] text-[#8696A0]">{u.l}</div>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl bg-[#25D366]/10 border border-[#25D366]/35 p-2 text-[10.5px] text-[#25D366] font-semibold">
                  Admin Account View: Shows Maintenance Page + &ldquo;Enter App (Admin Bypass)&rdquo; button
                </div>
              </>
            )}
          </div>
        );
      }

      case 'maps_discover': {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] overflow-hidden space-y-2.5 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#E9EDEF]">
                <Compass className="w-4 h-4 text-[#25D366]" />
                <span>Discover &amp; Google Maps</span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  effectiveOn
                    ? 'bg-[#25D366]/15 text-[#25D366]'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {effectiveOn ? 'Visible to Users' : 'Locked / Disabled'}
              </span>
            </div>
            {effectiveOn ? (
              <>
                <div className="flex items-center gap-1 text-[10px]">
                  <span className="px-2 py-1 rounded-lg bg-[#182229] text-[#AEBAC1]">Posts</span>
                  <span className="px-2 py-1 rounded-lg bg-[#182229] text-[#AEBAC1]">Reels</span>
                  <span className="px-2 py-1 rounded-lg bg-[#25D366] text-[#0B141A] font-bold inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3" /> Maps &amp; Places
                  </span>
                </div>
                <div className="rounded-xl bg-gradient-to-br from-[#132630] via-[#0F1E26] to-[#11241E] border border-[#25D366]/25 p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#E9EDEF] inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#25D366]" />
                      Nearby Places &amp; Directions
                    </span>
                    <span className="text-[10px] font-mono text-[#25D366]">Routes Ready</span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-[#0B141A]/85 px-2.5 py-2 text-[10.5px]">
                    <span className="text-[#D1D7DB] truncate">Route: Current GPS → Cafe Hub</span>
                    <span className="text-[#25D366] font-bold inline-flex items-center gap-1 shrink-0">
                      <Navigation className="w-3 h-3" /> 12 min
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-200 text-center">
                Discover &amp; Maps tab displays administrator restriction notice to users.
              </div>
            )}
          </div>
        );
      }

      case 'marketplace': {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#E9EDEF] inline-flex items-center gap-1.5">
                <Store className="w-4 h-4 text-[#25D366]" />
                NEXUS Marketplace Pro
              </span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${effectiveOn ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-slate-700/60 text-slate-300'}`}>
                {effectiveOn ? 'Active' : 'Paused'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {['Verified Seller Store', 'Escrow Protection'].map((item) => (
                <div key={item} className={`rounded-xl border p-2.5 ${effectiveOn ? 'bg-[#111B21] border-[#25D366]/30' : 'bg-[#111B21]/50 border-[#222E35] opacity-60'}`}>
                  <p className="text-[11px] font-semibold text-[#E9EDEF]">{item}</p>
                  <p className="text-[10px] text-[#8696A0] mt-0.5">
                    {effectiveOn ? 'Live in Marketplace' : 'Hidden by Admin'}
                  </p>
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'screen_time': {
        const limitMin = screenTimeConfig?.defaultDailyLimitMinutes ?? 120;
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-amber-500/30 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-300 inline-flex items-center gap-1.5">
                <Timer className="w-4 h-4" />
                Digital Wellbeing / Screen Time
              </span>
              <span className="text-[10px] font-mono text-[#E9EDEF]">{limitMin}m / day</span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#182229] overflow-hidden">
              <div className={`h-full rounded-full ${effectiveOn ? 'w-[82%] bg-amber-400' : 'w-[15%] bg-[#25D366]'}`} />
            </div>
            <p className="text-[11px] text-[#D1D7DB]">
              {effectiveOn
                ? 'User sees live Screen Time soft warning banner & auto-lock when daily budget finishes.'
                : 'No daily screen-time lock enforced for users.'}
            </p>
          </div>
        );
      }

      case 'sleep_mode': {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-indigo-500/35 p-3.5 space-y-2 text-center">
            <Moon className={`w-6 h-6 mx-auto ${effectiveOn ? 'text-indigo-300' : 'text-[#667781]'}`} />
            <p className="text-xs font-bold text-[#E9EDEF]">
              {effectiveOn ? 'Sleep Mode Quiet Window Active' : 'Sleep Mode Off'}
            </p>
            <p className="text-[11px] text-[#8696A0]">
              {effectiveOn
                ? `Schedule ${sleepModeConfig?.defaultBedtime || '23:00'} – ${sleepModeConfig?.defaultWakeTime || '06:30'} · Mutes alerts & dims interface.`
                : 'Users receive notifications 24/7 with full brightness.'}
            </p>
          </div>
        );
      }

      case 'pet': {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-pink-500/30 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-9 h-9 rounded-xl bg-pink-500/15 text-pink-300 flex items-center justify-center">
                  <PawPrint className="w-4 h-4" />
                </span>
                <div>
                  <p className="text-xs font-bold text-[#E9EDEF]">Chat Virtual Pet &amp; Streaks</p>
                  <p className="text-[10px] text-[#8696A0]">
                    {petSystemConfig?.xpConfig?.messageXp ? `+${petSystemConfig.xpConfig.messageXp} XP/msg` : 'Lv.7 Companion'} ·{' '}
                    <span className="text-amber-400 inline-flex items-center gap-0.5">
                      <Flame className="w-3 h-3" /> 14-day streak
                    </span>
                  </p>
                </div>
              </div>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${effectiveOn ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-rose-500/15 text-rose-300'}`}>
                {effectiveOn ? 'Active' : 'Hidden'}
              </span>
            </div>
            <p className="text-[11px] text-[#AEBAC1]">
              {effectiveOn
                ? 'Floating pet & XP progress appear inside chat headers and friendship modal.'
                : 'Pet XP badges and floating buddy are turned off.'}
            </p>
          </div>
        );
      }

      case 'splash_branding': {
        return (
          <div
            className="rounded-2xl border border-[#2A3942] p-4 text-center space-y-2"
            style={{ backgroundColor: splashConfig?.backgroundColor || '#0B141A' }}
          >
            <div className="w-11 h-11 rounded-2xl mx-auto bg-[#25D366]/15 border border-[#25D366]/40 flex items-center justify-center text-[#25D366] font-black text-base">
              {appName.slice(0, 2).toUpperCase()}
            </div>
            <p className="text-sm font-bold text-white">{appName}</p>
            <p className="text-[11px] text-[#8696A0]">
              {effectiveOn
                ? branding?.tagline || 'Custom Splash, Brand Identity & Email Sender Active'
                : 'Using fallback default platform identity'}
            </p>
          </div>
        );
      }

      case 'animations': {
        return (
          <div className="rounded-2xl bg-gradient-to-br from-[#0E1E25] via-[#111B21] to-[#162820] border border-[#25D366]/35 p-4 space-y-2 text-center">
            <Sparkles className={`w-6 h-6 mx-auto ${effectiveOn ? 'text-[#25D366] animate-pulse' : 'text-[#667781]'}`} />
            <p className="text-xs font-bold text-[#E9EDEF]">
              {effectiveOn ? 'Dynamic Animations & Visual Themes ON' : 'Reduced Motion / Animations OFF'}
            </p>
            <p className="text-[11px] text-[#AEBAC1]">
              Effect: {animationConfig?.globalBackground?.effect || 'particles'} ·{' '}
              {effectiveOn ? 'Smooth transitions & ambient layers rendered' : 'Static crisp dark surfaces'}
            </p>
          </div>
        );
      }

      case 'audio_calls': {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center">
                <Headphones className="w-4.5 h-4.5" />
              </div>
              <div>
                <p className="text-xs font-bold text-[#E9EDEF]">Audio, Voice &amp; Calls</p>
                <p className="text-[11px] text-[#8696A0]">
                  {effectiveOn ? 'HD Voice, Video Calls & BGM enabled' : 'Audio / Call option restricted'}
                </p>
              </div>
            </div>
            <Phone className={`w-4 h-4 ${effectiveOn ? 'text-[#25D366]' : 'text-rose-400'}`} />
          </div>
        );
      }

      case 'security_auth': {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-emerald-500/30 p-3.5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-[#25D366] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#E9EDEF]">
                {effectiveOn ? 'Security Protection Enforced' : 'Policy Optional / Relaxed'}
              </p>
              <p className="text-[11px] text-[#8696A0]">
                {effectiveOn
                  ? 'App Lock, Passkeys, Privacy & Auth rules are actively protecting user sessions.'
                  : 'Security gate is currently relaxed or off.'}
              </p>
            </div>
          </div>
        );
      }

      case 'ai_assistant': {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#25D366] inline-flex items-center gap-1.5">
                <Bot className="w-4 h-4" />
                NEXUS AI Engine
              </span>
              <span className={`text-[10px] font-bold ${effectiveOn ? 'text-[#25D366]' : 'text-rose-300'}`}>
                {effectiveOn ? 'Online' : 'Offline'}
              </span>
            </div>
            <div className="rounded-xl bg-[#182229] p-2.5 text-[11px] text-[#E9EDEF]">
              {effectiveOn
                ? '“Hello! AI replies, translation, Smart Doctor diagnostics & Support AI are ready.”'
                : 'AI assistant & automated responses are currently paused by Admin.'}
            </div>
          </div>
        );
      }

      case 'chats_free': {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-[#E9EDEF]">
              <span className="inline-flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-[#25D366]" />
                Messaging &amp; Social Stream
              </span>
              <span className="text-[10px] text-[#25D366]">
                {effectiveOn
                  ? freeChatConfig?.freeChatEnabled
                    ? 'Free-Chat Ready'
                    : 'Active'
                  : 'Restricted'}
              </span>
            </div>
            <div className="space-y-1.5">
              <div className="ml-auto max-w-[82%] rounded-2xl rounded-tr-sm bg-[#005C4B] px-3 py-1.5 text-[11px] text-white">
                {effectiveOn
                  ? 'Real-time messages, polls, stories, reels & places cards work live!'
                  : 'This chat/social capability is disabled for regular users.'}
              </div>
            </div>
          </div>
        );
      }

      case 'notifications_welcome': {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-sky-500/35 p-3.5 flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-300 flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#E9EDEF]">
                {effectiveOn ? 'User Notification / Notice Active' : 'Notifications Silenced'}
              </p>
              <p className="text-[11px] text-[#AEBAC1] mt-0.5">
                {effectiveOn
                  ? 'Appears in user notification tray, push alerts, or onboarding welcome modal.'
                  : 'Notice banner and automated push dispatch are turned off.'}
              </p>
            </div>
          </div>
        );
      }

      case 'bank_payments': {
        return (
          <div className="rounded-2xl bg-gradient-to-br from-[#0F2329] to-[#111B21] border border-emerald-500/35 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#E9EDEF] inline-flex items-center gap-1.5">
                <Landmark className="w-4 h-4 text-[#25D366]" />
                NEXUS Bank &amp; Plans
              </span>
              <CreditCard className="w-4 h-4 text-[#25D366]" />
            </div>
            <p className="text-sm font-mono font-bold text-[#25D366]">
              {effectiveOn ? 'Wallet, Transfers & Verified Plans Live' : 'Payments Paused by Admin'}
            </p>
          </div>
        );
      }

      case 'games_leaderboard': {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-violet-500/35 p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-violet-500/15 text-violet-300 flex items-center justify-center">
                <Gamepad2 className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-[#E9EDEF]">NEXUS Games &amp; Leaderboard</p>
                <p className="text-[11px] text-[#8696A0]">
                  {effectiveOn ? 'Multiplayer rooms & live rankings active' : 'Games Hub hidden from users'}
                </p>
              </div>
            </div>
            <Zap className={`w-4 h-4 ${effectiveOn ? 'text-amber-400' : 'text-[#667781]'}`} />
          </div>
        );
      }

      case 'users_hierarchy': {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center">
                <Users className="w-4.5 h-4.5" />
              </div>
              <div>
                <p className="text-xs font-bold text-[#E9EDEF] inline-flex items-center gap-1">
                  <span>User Roles, Badges &amp; Moderation</span>
                  {effectiveOn && <BadgeCheck className="w-3.5 h-3.5 text-sky-400" />}
                </p>
                <p className="text-[11px] text-[#8696A0]">
                  {effectiveOn
                    ? 'Verified badge, RBAC hierarchy & report actions active.'
                    : 'Moderation / badge option disabled.'}
                </p>
              </div>
            </div>
          </div>
        );
      }

      default: {
        return (
          <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                <Wrench className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#E9EDEF] truncate">{meta.title}</p>
                <p className="text-[11px] text-[#8696A0] truncate">
                  {effectiveOn
                    ? 'Option active across connected user clients'
                    : 'Option inactive / turned OFF for users'}
                </p>
              </div>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                effectiveOn ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-rose-500/15 text-rose-300'
              }`}
            >
              {effectiveOn ? 'ACTIVE' : 'OFF'}
            </span>
          </div>
        );
      }
    }
  };

  return (
    <div className="rounded-2xl bg-[#111B21] border border-[#22303A] overflow-hidden space-y-4 p-4 sm:p-5">
      {/* Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#222E35]">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="px-2 py-0.5 rounded-md bg-[#25D366]/15 border border-[#25D366]/35 text-[10px] font-bold uppercase tracking-wider text-[#25D366] inline-flex items-center gap-1">
              <Eye className="w-3 h-3" />
              <span>{isBn ? 'অপশন প্রিভিউ পেজ' : 'Option Preview Page'}</span>
            </span>
            <span className="px-2 py-0.5 rounded-md bg-[#182229] text-[10px] font-semibold text-[#AEBAC1]">
              {meta.categoryLabel}
            </span>
          </div>
          <h3 className="text-base sm:text-lg font-bold text-[#E9EDEF] leading-snug">
            {meta.title}
          </h3>
          <p className="text-xs text-[#8696A0]">{meta.subtitle}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {meta.toggleable && onToggleLive && (
            <button
              type="button"
              disabled={!canToggle || toggling}
              onClick={onToggleLive}
              className={`h-9 px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                meta.liveActive
                  ? 'bg-[#25D366] text-[#0B141A] hover:bg-[#1ebe5d]'
                  : 'bg-[#182229] border border-[#2A3942] text-[#E9EDEF] hover:bg-[#202C33]'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{toggling ? '...' : meta.liveActive ? 'Live: ON' : 'Live: OFF'}</span>
            </button>
          )}
          {meta.targetSection && onOpenFullSection && (
            <button
              type="button"
              onClick={() => onOpenFullSection(meta.targetSection!)}
              className="h-9 px-3 rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#25D366] inline-flex items-center gap-1.5"
            >
              <span>{isBn ? 'কন্ট্রোল খুলুন' : 'Open Controls'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="w-9 h-9 rounded-xl bg-[#182229] hover:bg-[#202C33] text-[#AEBAC1] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Toolbar: Viewport & State Simulator */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center rounded-xl bg-[#0B141A] border border-[#222E35] p-1 gap-1">
          <button
            type="button"
            onClick={() => setViewport('mobile')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors ${
              viewport === 'mobile'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'text-[#8696A0] hover:text-[#E9EDEF]'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Mobile 375px</span>
          </button>
          <button
            type="button"
            onClick={() => setViewport('desktop')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors ${
              viewport === 'desktop'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'text-[#8696A0] hover:text-[#E9EDEF]'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Desktop</span>
          </button>
        </div>

        <div className="inline-flex items-center rounded-xl bg-[#0B141A] border border-[#222E35] p-1 gap-1">
          {(
            [
              { id: 'live', label: isBn ? 'লাইভ অবস্থা' : 'Live State' },
              { id: 'sim_on', label: isBn ? 'ON প্রিভিউ' : 'Simulate ON' },
              { id: 'sim_off', label: isBn ? 'OFF প্রিভিউ' : 'Simulate OFF' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSimMode(item.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                simMode === item.id
                  ? 'bg-[#182229] text-[#25D366] border border-[#25D366]/40'
                  : 'text-[#8696A0] hover:text-[#E9EDEF]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Simulated Device Frame */}
      <div className="rounded-2xl bg-[#080F14] border border-[#1F2C34] p-4 sm:p-5 flex justify-center">
        <div
          className={`w-full transition-all duration-200 ${
            viewport === 'mobile'
              ? 'max-w-[360px] rounded-[26px] border-[3px] border-[#22303A] bg-[#111B21] p-3.5 shadow-2xl'
              : 'max-w-full rounded-2xl border border-[#22303A] bg-[#111B21] p-4 shadow-xl'
          }`}
        >
          {/* Mock App Status Bar */}
          <div className="flex items-center justify-between text-[10px] text-[#8696A0] pb-2.5 mb-3 border-b border-[#1F2C34]">
            <span className="font-bold text-[#25D366] truncate">{appName}</span>
            <span className="inline-flex items-center gap-1 font-mono">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  effectiveOn ? 'bg-[#25D366]' : 'bg-rose-400'
                }`}
              />
              {simMode === 'live'
                ? meta.liveActive
                  ? 'LIVE ON'
                  : 'LIVE OFF'
                : effectiveOn
                  ? 'SIMULATED ON'
                  : 'SIMULATED OFF'}
            </span>
          </div>

          {/* Interactive Scene Body */}
          {renderSceneBody()}
        </div>
      </div>

      {/* Exact User Impact Summary: ON vs OFF */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div
          className={`rounded-xl border p-3 space-y-1 transition-all ${
            effectiveOn
              ? 'bg-emerald-500/10 border-[#25D366]/50'
              : 'bg-emerald-500/[0.04] border-emerald-500/20 opacity-75'
          }`}
        >
          <p className="text-[11px] font-bold text-[#25D366] flex items-center gap-1.5">
            <ToggleRight className="w-3.5 h-3.5" />
            <span>{isBn ? 'ON থাকলে ইউজার যা দেখবে' : 'User Experience When ON'}</span>
          </p>
          <p className="text-[11.5px] text-[#D1D7DB] leading-relaxed">
            {isBn ? meta.guide.onEffectBn : meta.guide.onEffectEn}
          </p>
        </div>

        <div
          className={`rounded-xl border p-3 space-y-1 transition-all ${
            !effectiveOn
              ? 'bg-rose-500/10 border-rose-500/50'
              : 'bg-rose-500/[0.04] border-rose-500/20 opacity-75'
          }`}
        >
          <p className="text-[11px] font-bold text-rose-300 flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{isBn ? 'OFF থাকলে ইউজার যা দেখবে' : 'User Experience When OFF'}</span>
          </p>
          <p className="text-[11.5px] text-[#D1D7DB] leading-relaxed">
            {isBn ? meta.guide.offEffectBn : meta.guide.offEffectEn}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between text-[10px] text-[#667781] pt-1 border-t border-[#1F2C34]">
        <span className="font-mono truncate">{meta.sourcePath}</span>
        <span>{simMode !== 'live' ? 'Preview simulation only (no DB write)' : 'Reflecting live config'}</span>
      </div>
    </div>
  );
};
