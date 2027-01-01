import { useCallback, useEffect, useState } from 'react';
import { isPackagedAppOrigin } from '../services/apiClient';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type PWAPlatform = 'ios' | 'android' | 'desktop';
export type DesktopOS = 'windows' | 'mac' | 'linux' | 'other';

declare global {
  interface Window {
    __cwfDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

const BANNER_DISMISSED_KEY = 'cwf_install_banner_dismissed_v3';

interface PlatformInfo {
  platform: PWAPlatform;
  desktopOS: DesktopOS;
  browserName: string;
  isIOS: boolean;
  isAndroid: boolean;
  isDesktop: boolean;
  isSafari: boolean;
  isIOSInAppOrOtherBrowser: boolean;
  isInIframe: boolean;
}

function detectBrowserName(ua: string, isIOS: boolean): string {
  if (/FBAN|FBAV|Instagram|Line|MicroMessenger|wv\)/i.test(ua)) return 'In-App Browser';
  if (/Edg|EdgiOS|EdgA/i.test(ua)) return 'Microsoft Edge';
  if (/SamsungBrowser/i.test(ua)) return 'Samsung Internet';
  if (/OPR|Opera|OPiOS/i.test(ua)) return 'Opera';
  if (/Firefox|FxiOS/i.test(ua)) return 'Firefox';
  if (/CriOS|Chrome|Chromium/i.test(ua)) return 'Google Chrome';
  if (/Safari/i.test(ua) || isIOS) return 'Safari';
  return 'Web Browser';
}

function detectPlatform(): PlatformInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      platform: 'desktop',
      desktopOS: 'other',
      browserName: 'Web Browser',
      isIOS: false,
      isAndroid: false,
      isDesktop: true,
      isSafari: false,
      isIOSInAppOrOtherBrowser: false,
      isInIframe: false,
    };
  }

  const ua = navigator.userAgent || '';
  const maxTouchPoints = navigator.maxTouchPoints || 0;
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  const isAndroid = !isIOS && /Android/i.test(ua);
  const isDesktop = !isIOS && !isAndroid;

  const isSafari =
    /Safari/i.test(ua) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Chromium|Edg|Firefox|SamsungBrowser|FBAN|FBAV|Instagram|Line|MicroMessenger/i.test(
      ua
    );

  let desktopOS: DesktopOS = 'other';
  if (isDesktop) {
    if (/Win/i.test(ua)) desktopOS = 'windows';
    else if (/Mac/i.test(ua)) desktopOS = 'mac';
    else if (/Linux|X11/i.test(ua)) desktopOS = 'linux';
  }

  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }

  return {
    platform: isIOS ? 'ios' : isAndroid ? 'android' : 'desktop',
    desktopOS,
    browserName: detectBrowserName(ua, isIOS),
    isIOS,
    isAndroid,
    isDesktop,
    isSafari,
    isIOSInAppOrOtherBrowser: isIOS && !isSafari,
    isInIframe,
  };
}

function checkIsStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const standaloneMatch = window.matchMedia?.('(display-mode: standalone)')?.matches;
    const navStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    return Boolean(standaloneMatch || navStandalone);
  } catch {
    return false;
  }
}

function checkIsNativeApkShell(): boolean {
  if (typeof window === 'undefined') return false;
  return isPackagedAppOrigin();
}

export function usePWAInstall() {
  const [platformInfo] = useState<PlatformInfo>(() => detectPlatform());
  const [isNativeApkShell, setIsNativeApkShell] = useState<boolean>(() => checkIsNativeApkShell());
  const [isStandalonePwa, setIsStandalonePwa] = useState<boolean>(() => checkIsStandalonePwa());
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() => {
    if (typeof window === 'undefined') return null;
    return window.__cwfDeferredInstallPrompt || null;
  });
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [guideModalOpen, setGuideModalOpen] = useState(false);

  const isInstalled = isNativeApkShell || isStandalonePwa;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (window.__cwfDeferredInstallPrompt) {
      setDeferredPrompt(window.__cwfDeferredInstallPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEv = e as BeforeInstallPromptEvent;
      window.__cwfDeferredInstallPrompt = promptEv;
      setDeferredPrompt(promptEv);
    };

    const handleAppInstalled = () => {
      window.__cwfDeferredInstallPrompt = null;
      setDeferredPrompt(null);
      setIsStandalonePwa(true);
    };

    const mql = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayModeChange = () => {
      setIsStandalonePwa(checkIsStandalonePwa());
      setIsNativeApkShell(checkIsNativeApkShell());
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    mql?.addEventListener?.('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mql?.removeEventListener?.('change', handleDisplayModeChange);
    };
  }, []);

  const dismissBanner = useCallback(() => {
    setBannerDismissed(true);
    try {
      localStorage.setItem(BANNER_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const openInstallGuide = useCallback(() => {
    setGuideModalOpen(true);
  }, []);

  const closeInstallGuide = useCallback(() => {
    setGuideModalOpen(false);
  }, []);

  const triggerNativePwaInstall = useCallback(async (): Promise<
    'accepted' | 'dismissed' | 'guide' | 'installed'
  > => {
    if (checkIsStandalonePwa() || checkIsNativeApkShell()) {
      setIsStandalonePwa(checkIsStandalonePwa());
      setIsNativeApkShell(checkIsNativeApkShell());
      return 'installed';
    }

    const promptEv = deferredPrompt || window.__cwfDeferredInstallPrompt;
    if (!promptEv || typeof promptEv.prompt !== 'function') {
      return 'guide';
    }

    try {
      await promptEv.prompt();
      const choice = await promptEv.userChoice;
      window.__cwfDeferredInstallPrompt = null;
      setDeferredPrompt(null);
      if (choice?.outcome === 'accepted') {
        setIsStandalonePwa(true);
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'guide';
    }
  }, [deferredPrompt]);

  const triggerInstall = useCallback(async (): Promise<
    'accepted' | 'dismissed' | 'guide' | 'installed'
  > => {
    setIsStandalonePwa(checkIsStandalonePwa());
    setIsNativeApkShell(checkIsNativeApkShell());
    setGuideModalOpen(true);
    return 'guide';
  }, []);

  const hasNativePrompt = Boolean(deferredPrompt);

  const desktopLabel =
    platformInfo.desktopOS === 'windows'
      ? 'Windows'
      : platformInfo.desktopOS === 'mac'
        ? 'macOS'
        : platformInfo.desktopOS === 'linux'
          ? 'Linux'
          : 'Desktop';

  const installSubtitle = isNativeApkShell
    ? 'Running Native Android App — tap to check APK updates'
    : isStandalonePwa
      ? 'Installed Web App — tap to manage APK or device installs'
      : platformInfo.isAndroid
        ? hasNativePrompt
          ? '1-Click Web App Install & Android APK available'
          : 'Download Android APK or install Web App'
        : platformInfo.isIOS
          ? 'Add to iPhone/iPad Home Screen (Safari)'
          : hasNativePrompt
            ? `1-Click Install for ${desktopLabel} & Android APK`
            : `Install ${desktopLabel} App or download Android APK`;

  const platformBadge = isInstalled
    ? 'Installed'
    : platformInfo.isAndroid
      ? 'Android · APK'
      : platformInfo.isIOS
        ? 'iOS App'
        : `${desktopLabel} App`;

  return {
    ...platformInfo,
    isInstalled,
    isStandalonePwa,
    isNativeApkShell,
    hasNativePrompt,
    bannerDismissed,
    guideModalOpen,
    installSubtitle,
    platformBadge,
    dismissBanner,
    openInstallGuide,
    closeInstallGuide,
    triggerInstall,
    triggerNativePwaInstall,
  };
}
