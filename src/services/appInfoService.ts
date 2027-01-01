import { deleteDoc, doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { AppInfoConfig, DEFAULT_APP_INFO_CONFIG } from '../types';
import { APP_VERSION } from '../version';

const APP_INFO_PATH = 'app_config/app_info';

function sanitizeSafeUrl(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s.slice(0, 500);
  return '';
}

function sanitizeLogoUrl(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return DEFAULT_APP_INFO_CONFIG.appLogoUrl;
  if (s.startsWith('/') || /^https?:\/\//i.test(s) || /^data:image\/[a-zA-Z0-9+.-]+;base64,/i.test(s)) {
    return s.slice(0, 400000);
  }
  return DEFAULT_APP_INFO_CONFIG.appLogoUrl;
}

export function normalizeAppInfoConfig(
  raw?: Record<string, unknown> | Partial<AppInfoConfig> | null
): AppInfoConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_APP_INFO_CONFIG,
      appVersion: APP_VERSION,
    };
  }
  const d = raw as Record<string, unknown>;
  const whatsNewRaw = Array.isArray(d.whatsNewItems)
    ? d.whatsNewItems
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim().slice(0, 300))
        .slice(0, 30)
    : DEFAULT_APP_INFO_CONFIG.whatsNewItems;

  return {
    appLogoUrl: sanitizeLogoUrl(d.appLogoUrl),
    appName:
      typeof d.appName === 'string' && d.appName.trim()
        ? d.appName.trim().slice(0, 80)
        : DEFAULT_APP_INFO_CONFIG.appName,
    appVersion:
      typeof d.appVersion === 'string' && d.appVersion.trim()
        ? d.appVersion.trim().slice(0, 40)
        : APP_VERSION,
    appDescription:
      typeof d.appDescription === 'string'
        ? d.appDescription.slice(0, 1200)
        : DEFAULT_APP_INFO_CONFIG.appDescription,
    developerName:
      typeof d.developerName === 'string'
        ? d.developerName.slice(0, 120)
        : DEFAULT_APP_INFO_CONFIG.developerName,
    developerEmail:
      typeof d.developerEmail === 'string'
        ? d.developerEmail.trim().slice(0, 120)
        : DEFAULT_APP_INFO_CONFIG.developerEmail,
    developerWebsite: sanitizeSafeUrl(d.developerWebsite) || (typeof d.developerWebsite === 'string' && !d.developerWebsite.trim() ? '' : DEFAULT_APP_INFO_CONFIG.developerWebsite),
    releaseDate:
      typeof d.releaseDate === 'string'
        ? d.releaseDate.trim().slice(0, 40)
        : DEFAULT_APP_INFO_CONFIG.releaseDate,
    latestUpdatesSummary:
      typeof d.latestUpdatesSummary === 'string'
        ? d.latestUpdatesSummary.slice(0, 1500)
        : DEFAULT_APP_INFO_CONFIG.latestUpdatesSummary,
    whatsNewItems: whatsNewRaw,
    privacyPolicyText:
      typeof d.privacyPolicyText === 'string'
        ? d.privacyPolicyText.slice(0, 8000)
        : DEFAULT_APP_INFO_CONFIG.privacyPolicyText,
    termsConditionsText:
      typeof d.termsConditionsText === 'string'
        ? d.termsConditionsText.slice(0, 8000)
        : DEFAULT_APP_INFO_CONFIG.termsConditionsText,
    contactSupportEmail:
      typeof d.contactSupportEmail === 'string'
        ? d.contactSupportEmail.trim().slice(0, 120)
        : DEFAULT_APP_INFO_CONFIG.contactSupportEmail,
    contactSupportPhone:
      typeof d.contactSupportPhone === 'string'
        ? d.contactSupportPhone.trim().slice(0, 40)
        : '',
    contactSupportUrl: sanitizeSafeUrl(d.contactSupportUrl),
    officialWebsite: sanitizeSafeUrl(d.officialWebsite),
    copyrightText:
      typeof d.copyrightText === 'string'
        ? d.copyrightText.slice(0, 200)
        : DEFAULT_APP_INFO_CONFIG.copyrightText,
    published: typeof d.published === 'boolean' ? d.published : true,
    updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : 0,
    updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : undefined,
    updatedByEmail: typeof d.updatedByEmail === 'string' ? d.updatedByEmail : undefined,
  };
}

export function subscribeToAppInfo(
  onData: (config: AppInfoConfig) => void
): () => void {
  const ref = doc(db, 'app_config', 'app_info');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(normalizeAppInfoConfig(null));
        return;
      }
      onData(normalizeAppInfoConfig(snap.data() as Record<string, unknown>));
    },
    (error) => {
      console.warn('App info listener transient error:', error);
      onData(normalizeAppInfoConfig(null));
    }
  );
}

export async function saveAppInfoConfig(
  input: AppInfoConfig,
  adminUid: string,
  adminEmail?: string
): Promise<AppInfoConfig> {
  const normalized = normalizeAppInfoConfig(input);
  const now = Date.now();
  const effectiveUid = (auth.currentUser?.uid || adminUid || '').trim();
  const effectiveEmail = (auth.currentUser?.email || adminEmail || '').slice(0, 120);
  const payload: Record<string, unknown> = {
    appLogoUrl: normalized.appLogoUrl,
    appName: normalized.appName,
    appVersion: normalized.appVersion,
    appDescription: normalized.appDescription,
    developerName: normalized.developerName,
    developerEmail: normalized.developerEmail || '',
    developerWebsite: normalized.developerWebsite || '',
    releaseDate: normalized.releaseDate,
    latestUpdatesSummary: normalized.latestUpdatesSummary,
    whatsNewItems: normalized.whatsNewItems,
    privacyPolicyText: normalized.privacyPolicyText,
    termsConditionsText: normalized.termsConditionsText,
    contactSupportEmail: normalized.contactSupportEmail,
    contactSupportPhone: normalized.contactSupportPhone || '',
    contactSupportUrl: normalized.contactSupportUrl || '',
    officialWebsite: normalized.officialWebsite,
    copyrightText: normalized.copyrightText,
    published: Boolean(normalized.published),
    updatedAtMs: now,
    updatedByUid: effectiveUid,
    updatedByEmail: effectiveEmail,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'app_config', 'app_info'), payload);
    return {
      ...normalized,
      updatedAtMs: now,
      updatedByUid: adminUid,
      updatedByEmail: adminEmail,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, APP_INFO_PATH);
    throw error;
  }
}

export async function resetAppInfoConfig(
  adminUid: string,
  adminEmail?: string
): Promise<AppInfoConfig> {
  try {
    await deleteDoc(doc(db, 'app_config', 'app_info'));
  } catch {
    // Fallback to overwriting with defaults if delete fails
  }
  return saveAppInfoConfig(
    {
      ...DEFAULT_APP_INFO_CONFIG,
      appVersion: APP_VERSION,
      published: true,
    },
    adminUid,
    adminEmail
  );
}
