import React from 'react';
import { DesktopOS, PWAPlatform } from '../hooks/usePWAInstall';
import { DownloadCenterModal } from './DownloadCenterModal';

interface PWAInstallModalProps {
  open: boolean;
  appName?: string;
  logoUrl?: string;
  platform: PWAPlatform;
  desktopOS: DesktopOS;
  browserName?: string;
  isIOS: boolean;
  isIOSInAppOrOtherBrowser: boolean;
  isInIframe: boolean;
  hasNativePrompt: boolean;
  isInstalled: boolean;
  isStandalonePwa?: boolean;
  isNativeApkShell?: boolean;
  onNativeInstall: () => Promise<'accepted' | 'dismissed' | 'guide' | 'installed'>;
  onShareApp?: () => void;
  onClose: () => void;
}

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({
  open,
  appName = 'NEXUS CHAT PRO',
  logoUrl,
  platform,
  desktopOS,
  browserName,
  isIOS,
  isIOSInAppOrOtherBrowser,
  isInIframe,
  hasNativePrompt,
  isInstalled,
  isStandalonePwa,
  isNativeApkShell,
  onNativeInstall,
  onShareApp,
  onClose,
}) => {
  return (
    <DownloadCenterModal
      open={open}
      appName={appName}
      logoUrl={logoUrl}
      platform={platform}
      desktopOS={desktopOS}
      browserName={browserName}
      isIOS={isIOS}
      isIOSInAppOrOtherBrowser={isIOSInAppOrOtherBrowser}
      isInIframe={isInIframe}
      hasNativePrompt={hasNativePrompt}
      isInstalled={isInstalled}
      isStandalonePwa={isStandalonePwa}
      isNativeApkShell={isNativeApkShell}
      onNativeInstall={onNativeInstall}
      onShareApp={onShareApp}
      onClose={onClose}
    />
  );
};
