import React from 'react';
import {
  MessageSquareText,
  CircleDashed,
  Compass,
  Clapperboard,
  Users,
  Phone,
} from 'lucide-react';
import { AppBrandingConfig, FeatureFlagsConfig, MainTab } from '../types';
import { canUseFeature } from '../services/featureService';
import { getTranslations } from '../i18n/translations';
import { RollingNumber } from '../motion/motionPrimitives';

interface BottomNavProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  unreadChatsCount: number;
  unviewedUpdatesCount: number;
  missedCallsCount: number;
  enableDiscover?: boolean;
  enableTikTok?: boolean;
  enableCommunities?: boolean;
  featureFlags?: FeatureFlagsConfig;
  branding?: AppBrandingConfig;
  language?: string;
  isAdminUser?: boolean;
  isVerifiedUser?: boolean;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onSelectTab,
  unreadChatsCount,
  unviewedUpdatesCount,
  missedCallsCount,
  enableDiscover = true,
  enableTikTok = true,
  enableCommunities = true,
  featureFlags,
  branding,
  language,
  isAdminUser = false,
  isVerifiedUser = false,
}) => {
  const t = getTranslations(language);
  const fCtx = { isAdmin: isAdminUser, isVerified: isVerifiedUser };
  const discoverGate = canUseFeature(featureFlags, 'social', 'discover', fCtx);
  const tikTokGate = canUseFeature(featureFlags, 'social', 'tiktokFeed', fCtx);
  const commGate = canUseFeature(featureFlags, 'social', 'communities', fCtx);
  const voiceCallGate = canUseFeature(featureFlags, 'calls', 'voiceCalls', fCtx);
  const videoCallGate = canUseFeature(featureFlags, 'calls', 'videoCalls', fCtx);
  const groupCallGate = canUseFeature(featureFlags, 'calls', 'groupCalls', fCtx);
  const anyStatusVisible =
    canUseFeature(featureFlags, 'status', 'textStories', fCtx).visible ||
    canUseFeature(featureFlags, 'status', 'imageStories', fCtx).visible ||
    canUseFeature(featureFlags, 'status', 'videoStories', fCtx).visible ||
    canUseFeature(featureFlags, 'status', 'audioStories', fCtx).visible;

  const mods = branding?.enabledModules;
  const showUpdates = (mods ? mods.updates : true) && anyStatusVisible;
  const showDiscover = enableDiscover && (mods ? mods.discover !== false : true) && discoverGate.visible;
  const showTikTok = enableTikTok && (mods ? mods.tiktok : true) && tikTokGate.visible;
  const showCommunities = enableCommunities && (mods ? mods.communities : true) && commGate.visible;
  const showCalls =
    (mods ? mods.calls : true) &&
    (voiceCallGate.visible || videoCallGate.visible || groupCallGate.visible);

  const navItems: Array<{
    id: MainTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    hasDot?: boolean;
    hidden?: boolean;
  }> = [
    {
      id: 'chats',
      label: t.chats,
      icon: MessageSquareText,
      badge: unreadChatsCount,
    },
    {
      id: 'updates',
      label: t.updates,
      icon: CircleDashed,
      hasDot: unviewedUpdatesCount > 0,
      hidden: !showUpdates,
    },
    {
      id: 'discover',
      label: t.discover,
      icon: Compass,
      hidden: !showDiscover,
    },
    {
      id: 'tiktok',
      label: t.tiktok,
      icon: Clapperboard,
      hidden: !showTikTok,
    },
    {
      id: 'communities',
      label: t.communities,
      icon: Users,
      hidden: !showCommunities,
    },
    {
      id: 'calls',
      label: t.calls,
      icon: Phone,
      badge: missedCallsCount,
      hidden: !showCalls,
    },
  ];

  const visibleItems = navItems.filter((item) => !item.hidden);

  return (
    <nav
      aria-label="Primary navigation"
      className="w-full max-w-full overflow-hidden bg-white/95 dark:bg-[#111B21]/95 backdrop-blur-md border-t border-slate-200 dark:border-[#222E35] px-1 pt-1.5 safe-bottom-bar safe-x select-none z-30 shrink-0"
    >
      <div
        className="grid items-center w-full"
        style={{ gridTemplateColumns: `repeat(${visibleItems.length}, minmax(0, 1fr))` }}
      >
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const iconAnimClass =
            item.id === 'chats'
              ? 'nx-icon-chat'
              : item.id === 'calls'
                ? 'nx-icon-phone'
                : 'transition-transform duration-200 group-hover:scale-110';
          return (
            <button
              key={item.id}
              type="button"
              data-guide-target={`nav-${item.id}`}
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className="group flex flex-col items-center justify-center min-w-0 min-h-[48px] py-1 px-0.5 rounded-xl overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] transition-colors"
            >
              <div
                className={`relative flex items-center justify-center w-11 sm:w-14 h-7 rounded-full transition-all duration-150 ${
                  isActive
                    ? 'bg-[#25D366]/20 text-[#00A884] dark:bg-[#005C4B]/75 dark:text-[#25D366] shadow-[0_0_16px_rgba(37,211,102,0.22)]'
                    : 'text-slate-600 dark:text-[#8696A0] group-hover:bg-slate-100 dark:group-hover:bg-[#202C33]'
                }`}
              >
                <span key={isActive ? `${item.id}_active` : item.id} className={isActive ? 'animate-nav-bounce inline-flex' : 'inline-flex'}>
                  <Icon className={`w-5 h-5 ${iconAnimClass}`} />
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className="animate-badge-pop absolute -top-1 right-0.5 sm:right-1.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#25D366] text-[#0B141A] text-[10px] font-bold flex items-center justify-center tabular-nums leading-none"
                  >
                    <RollingNumber
                      value={item.badge > 99 ? 99 : item.badge}
                      suffix={item.badge > 99 ? '+' : ''}
                    />
                  </span>
                )}
                {item.hasDot && (
                  <span className="animate-badge-pop absolute top-0.5 right-2 sm:right-3 w-2 h-2 rounded-full bg-[#25D366]" />
                )}
              </div>
              <span
                className={`mt-1 text-[10px] sm:text-[11px] leading-tight whitespace-nowrap truncate max-w-full px-0.5 transition-colors ${
                  isActive
                    ? 'font-semibold text-slate-900 dark:text-[#E9EDEF]'
                    : 'font-medium text-slate-600 dark:text-[#8696A0]'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
