import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DEFAULT_WELCOME_NOTICE,
  WelcomeNoticeAnimation,
  WelcomeNoticeConfig,
  WelcomeNoticeCtaAction,
  WelcomeNoticeFrequency,
  WelcomeNoticeTheme,
} from '../types';

function cleanTheme(val: unknown): WelcomeNoticeTheme {
  if (val === 'midnight' || val === 'gold' || val === 'crimson') return val;
  return 'emerald';
}

function cleanAnimation(val: unknown): WelcomeNoticeAnimation {
  if (val === 'float' || val === 'slide' || val === 'zoom') return val;
  return 'spring';
}

function cleanFrequency(val: unknown): WelcomeNoticeFrequency {
  if (val === 'every_login' || val === 'always') return val;
  return 'once_per_version';
}

function cleanCtaAction(val: unknown): WelcomeNoticeCtaAction {
  if (val === 'updates' || val === 'communities' || val === 'tiktok' || val === 'settings') {
    return val;
  }
  return 'dismiss';
}

export function normalizeWelcomeNotice(raw?: Record<string, unknown> | null): WelcomeNoticeConfig {
  if (!raw) return DEFAULT_WELCOME_NOTICE;
  const ver = Number(raw.version);
  return {
    enabled: Boolean(raw.enabled),
    title: typeof raw.title === 'string' ? raw.title : '',
    message: typeof raw.message === 'string' ? raw.message : '',
    badgeText: typeof raw.badgeText === 'string' ? raw.badgeText : '',
    ctaLabel: typeof raw.ctaLabel === 'string' && raw.ctaLabel.trim() ? raw.ctaLabel : 'Got it',
    ctaAction: cleanCtaAction(raw.ctaAction),
    theme: cleanTheme(raw.theme),
    animationStyle: cleanAnimation(raw.animationStyle),
    showFrequency: cleanFrequency(raw.showFrequency),
    imageUrl: typeof raw.imageUrl === 'string' ? raw.imageUrl : '',
    version: Number.isFinite(ver) && ver >= 1 ? Math.round(ver) : 1,
    updatedAtMs: typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : undefined,
    updatedByEmail: typeof raw.updatedByEmail === 'string' ? raw.updatedByEmail : undefined,
  };
}

export function subscribeWelcomeNotice(
  onData: (notice: WelcomeNoticeConfig) => void
): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'welcome_notice'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_WELCOME_NOTICE);
        return;
      }
      onData(normalizeWelcomeNotice(snap.data() as Record<string, unknown>));
    },
    () => {
      onData(DEFAULT_WELCOME_NOTICE);
    }
  );
}

export async function saveWelcomeNoticeToFirestore(
  notice: WelcomeNoticeConfig,
  adminEmail?: string
): Promise<void> {
  const path = 'app_config/welcome_notice';
  const payload: Record<string, unknown> = {
    enabled: Boolean(notice.enabled),
    title: notice.title.trim().slice(0, 120),
    message: notice.message.trim().slice(0, 800),
    badgeText: notice.badgeText.trim().slice(0, 40),
    ctaLabel: (notice.ctaLabel.trim() || 'Got it').slice(0, 40),
    ctaAction: cleanCtaAction(notice.ctaAction),
    theme: cleanTheme(notice.theme),
    animationStyle: cleanAnimation(notice.animationStyle),
    showFrequency: cleanFrequency(notice.showFrequency),
    version: Math.max(1, Math.min(100000, Math.round(Number(notice.version) || 1))),
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  };

  const cleanImage = (notice.imageUrl || '').trim().slice(0, 1000);
  if (cleanImage) {
    payload.imageUrl = cleanImage;
  }
  if (adminEmail && adminEmail.trim()) {
    payload.updatedByEmail = adminEmail.trim().slice(0, 120);
  }

  try {
    await setDoc(doc(db, 'app_config', 'welcome_notice'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function getWelcomeNoticeToken(notice: WelcomeNoticeConfig): string {
  return `${notice.version}_${notice.updatedAtMs || 0}`;
}

export function shouldShowWelcomeNotice(
  notice: WelcomeNoticeConfig,
  uid: string,
  shownThisMountToken: string | null
): boolean {
  if (!notice.enabled) return false;
  if (!notice.title.trim() && !notice.message.trim()) return false;
  if (!uid) return false;

  const token = getWelcomeNoticeToken(notice);
  if (notice.showFrequency !== 'always' && shownThisMountToken === token) {
    return false;
  }

  if (notice.showFrequency === 'always') {
    return shownThisMountToken !== token;
  }
  if (notice.showFrequency === 'every_login') {
    try {
      return sessionStorage.getItem(`cwf_welcome_session_${uid}_${token}`) !== '1';
    } catch {
      return true;
    }
  }
  try {
    return localStorage.getItem(`cwf_welcome_seen_${uid}_${token}`) !== '1';
  } catch {
    return true;
  }
}

export function markWelcomeNoticeSeen(notice: WelcomeNoticeConfig, uid: string): void {
  if (!uid) return;
  const token = getWelcomeNoticeToken(notice);
  try {
    if (notice.showFrequency === 'once_per_version') {
      localStorage.setItem(`cwf_welcome_seen_${uid}_${token}`, '1');
    } else if (notice.showFrequency === 'every_login') {
      sessionStorage.setItem(`cwf_welcome_session_${uid}_${token}`, '1');
    }
  } catch {
    // Ignore storage unavailability
  }
}

export function resetWelcomeNoticeSeen(uid: string): void {
  if (!uid) return;
  try {
    const lsKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(`cwf_welcome_seen_${uid}_`)) lsKeys.push(k);
    }
    lsKeys.forEach((k) => localStorage.removeItem(k));

    const ssKeys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(`cwf_welcome_session_${uid}_`)) ssKeys.push(k);
    }
    ssKeys.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // Ignore storage unavailability
  }
}
