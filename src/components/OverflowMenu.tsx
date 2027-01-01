import React, { useRef, useState } from 'react';
import {
  Bell,
  MoreVertical,
  Settings,
  UserCircle2,
  Users,
  Star,
  ShieldCheck,
  LogOut,
  QrCode,
  Music,
  VolumeX,
  Clock,
  Download,
  Landmark,
  Lock,
  Share2,
  Mail,
  LayoutGrid,
  Radio,
  Sparkles,
  ShoppingBag,
  Box,
} from 'lucide-react';
import { DynamicIconName } from '../types';
import { DynamicIcon } from './DynamicIcon';
import { PortalDropdown } from './PortalDropdown';

export interface DynamicOverflowMenuItem {
  id: string;
  label: string;
  iconName: DynamicIconName;
  badgeText?: string;
  onClick: () => void;
}

interface OverflowMenuProps {
  onOpenSettings: () => void;
  onOpenProfile: () => void;
  onOpenNewGroup: () => void;
  onOpenStarred: () => void;
  onOpenAdmin: () => void;
  showAdmin?: boolean;
  onOpenQrConnect?: () => void;
  onOpenNotifications?: () => void;
  unreadNotifCount?: number;
  dynamicMenuItems?: DynamicOverflowMenuItem[];
  onLogout?: () => void;
  showMusicToggle?: boolean;
  musicEnabled?: boolean;
  onToggleMusic?: () => void;
  onOpenScheduledMessages?: () => void;
  onOpenVaultSettings?: () => void;
  onOpenNexusBank?: () => void;
  onOpenMarketplace?: () => void;
  onOpenMusic?: () => void;
  onOpenMail?: () => void;
  onOpenSuperApp?: () => void;
  onOpenSmartMatch?: () => void;
  onOpenNameDrop?: () => void;
  onOpenDownloadCenter?: () => void;
  onOpenShareApp?: () => void;
  onOpen3DStudio?: () => void;
}

export const OverflowMenu: React.FC<OverflowMenuProps> = ({
  onOpenSettings,
  onOpenProfile,
  onOpenNewGroup,
  onOpenStarred,
  onOpenAdmin,
  showAdmin = false,
  onOpenQrConnect,
  onOpenNotifications,
  unreadNotifCount = 0,
  dynamicMenuItems = [],
  onLogout,
  showMusicToggle = false,
  musicEnabled = true,
  onToggleMusic,
  onOpenScheduledMessages,
  onOpenVaultSettings,
  onOpenNexusBank,
  onOpenMarketplace,
  onOpenMusic,
  onOpenMail,
  onOpenSuperApp,
  onOpenSmartMatch,
  onOpenNameDrop,
  onOpenDownloadCenter,
  onOpenShareApp,
  onOpen3DStudio,
}) => {
  const [open, setOpen] = useState(false);
  const triggerBtnRef = useRef<HTMLButtonElement>(null);

  const menuItems: Array<{
    key: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    action: () => void;
    accent?: boolean;
    badge?: string | number;
  }> = [
    { key: 'new_group', label: 'New group', icon: Users, action: onOpenNewGroup },
    { key: 'profile', label: 'Profile', icon: UserCircle2, action: onOpenProfile },
    ...(onOpenQrConnect
      ? [{ key: 'qr', label: 'QR Connect', icon: QrCode, action: onOpenQrConnect }]
      : []),
    ...(onOpenNameDrop
      ? [{ key: 'namedrop', label: 'NEXUS NameDrop Pro', icon: Radio, action: onOpenNameDrop }]
      : []),
    { key: 'starred', label: 'Starred messages', icon: Star, action: onOpenStarred },
    ...(onOpenScheduledMessages
      ? [{ key: 'scheduled', label: 'Scheduled messages', icon: Clock, action: onOpenScheduledMessages }]
      : []),
    ...(onOpenVaultSettings
      ? [{ key: 'vault', label: 'Private Chat Vault', icon: Lock, action: onOpenVaultSettings }]
      : []),
    ...(onOpenNotifications
      ? [
          {
            key: 'notifications',
            label: 'Notifications',
            icon: Bell,
            action: onOpenNotifications,
            badge: unreadNotifCount > 0 ? unreadNotifCount : undefined,
          },
        ]
      : []),
    ...(showMusicToggle && onToggleMusic
      ? [
          {
            key: 'music',
            label: musicEnabled ? 'Mute background music' : 'Play background music',
            icon: musicEnabled ? VolumeX : Music,
            action: onToggleMusic,
          },
        ]
      : []),
    ...dynamicMenuItems.map((d) => ({
      key: `dyn_${d.id}`,
      label: d.label,
      icon: (props: { className?: string }) => (
        <DynamicIcon name={d.iconName} className={props.className} />
      ),
      action: d.onClick,
      badge: d.badgeText,
    })),
    ...(onOpenMusic
      ? [{ key: 'nexus_music', label: 'NEXUS Music Pro', icon: Music, action: onOpenMusic }]
      : []),
    ...(onOpenNexusBank
      ? [{ key: 'nexus_bank', label: 'NEXUS BANK', icon: Landmark, action: onOpenNexusBank }]
      : []),
    ...(onOpenMail
      ? [{ key: 'nexus_mail', label: 'NEXUS Unified Mail', icon: Mail, action: onOpenMail }]
      : []),
    ...(onOpenSmartMatch
      ? [{ key: 'smart_match', label: 'Smart Search & Match', icon: Sparkles, action: onOpenSmartMatch }]
      : []),
    ...(onOpenSuperApp
      ? [{ key: 'nexus_super_app', label: 'NEXUS Super App (10)', icon: LayoutGrid, action: onOpenSuperApp }]
      : []),
    ...(onOpenDownloadCenter
      ? [{ key: 'download_center', label: 'Download / Install App', icon: Download, action: onOpenDownloadCenter }]
      : []),
    ...(onOpenShareApp
      ? [{ key: 'share_app', label: 'Share app link', icon: Share2, action: onOpenShareApp }]
      : []),
    ...(onOpenMarketplace
      ? [{ key: 'nexus_marketplace', label: 'NEXUS Marketplace', icon: ShoppingBag, action: onOpenMarketplace }]
      : []),
    ...(onOpen3DStudio
      ? [{ key: 'nexus_3d_studio', label: 'NEXUS 3D Studio', icon: Box, action: onOpen3DStudio }]
      : []),
    { key: 'settings', label: 'Settings', icon: Settings, action: onOpenSettings },
    ...(showAdmin
      ? [{ key: 'admin', label: 'Admin panel', icon: ShieldCheck, action: onOpenAdmin, accent: true }]
      : []),
  ];

  return (
    <div className="relative">
      <button
        ref={triggerBtnRef}
        type="button"
        data-no-ripple="true"
        data-no-sink="true"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        aria-label="More options"
        aria-expanded={open}
        aria-haspopup="menu"
        className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33] transition-colors"
      >
        <MoreVertical className="w-5 h-5 nx-icon-menu" />
        {unreadNotifCount > 0 && (
          <span className="animate-badge-pop absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-[#25D366]" />
        )}
      </button>

      <PortalDropdown
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerBtnRef}
        className="w-56 py-1.5 rounded-xl bg-white dark:bg-[#233138] border border-slate-200 dark:border-[#2A3942] shadow-xl"
      >
        {menuItems.map((item) => {
          const Icon = item.icon;
          const itemIconClass =
            item.key === 'profile'
              ? 'nx-icon-profile'
              : item.key === 'qr'
                ? 'nx-icon-qr'
                : item.key === 'notifications'
                  ? 'nx-icon-bell'
                  : item.key === 'settings'
                    ? 'nx-icon-settings'
                    : '';
          return (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.action();
              }}
              className={`w-full flex items-center justify-between gap-2 px-4 py-2.5 text-sm text-left transition-colors hover:bg-slate-100 dark:hover:bg-[#182229] ${
                item.accent
                  ? 'text-[#00A884] dark:text-[#25D366] font-medium border-t border-slate-200/70 dark:border-[#2A3942] mt-1 pt-2.5'
                  : 'text-slate-800 dark:text-[#E9EDEF]'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 opacity-85 ${itemIconClass}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span className="animate-badge-pop px-1.5 py-0.5 rounded-full bg-[#25D366] text-[#0B141A] text-[10px] font-bold tabular-nums shrink-0">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        {onLogout && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-left text-rose-500 hover:bg-slate-100 dark:hover:bg-[#182229] transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span className="truncate">Log out</span>
          </button>
        )}
      </PortalDropdown>
    </div>
  );
};
