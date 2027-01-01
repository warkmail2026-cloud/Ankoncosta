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
import { ManagedAppRecord, SystemConfig } from '../types';
import { APP_VERSION, normalizeSemver } from '../version';

const COLLECTION_NAME = 'app_update_apps';
export const PRIMARY_APP_ID = 'cwf_web_pwa';

export function buildPrimaryAppFallback(systemConfig?: SystemConfig): ManagedAppRecord {
  const cfg = systemConfig?.appUpdateConfig || {};
  const currentVersion = APP_VERSION;
  const latestVersion = normalizeSemver(cfg.releaseVersion) || APP_VERSION;
  const minRequiredVersion =
    normalizeSemver(cfg.minRequiredVersion) || (cfg.mandatory ? latestVersion : '1.0.0');

  return {
    id: PRIMARY_APP_ID,
    appId: PRIMARY_APP_ID,
    appName: (systemConfig?.appName || 'NEXUS CHAT PRO').trim().slice(0, 60) || 'NEXUS CHAT PRO',
    platform: 'web_pwa',
    packageId: 'app.chatwithfriend.pwa',
    currentVersion,
    latestVersion,
    minRequiredVersion,
    updateUrl: cfg.updateUrl || '',
    fcmTopic: cfg.fcmTopic || 'app_updates_cwf_web_pwa',
    latestTitle: cfg.latestTitle || '',
    description: cfg.description || '',
    releaseNotes: cfg.releaseNotes || '',
    releaseDate: cfg.releaseDate || new Date().toISOString().slice(0, 10),
    mandatory: Boolean(cfg.mandatory),
    notificationsEnabled: cfg.notificationsEnabled !== false,
    autoApplyWhenIdle: Boolean(cfg.autoApplyWhenIdle),
    isPrimary: true,
    updatedAtMs: Number(cfg.updatedAtMs || Date.now()),
  };
}

export function sanitizeManagedAppId(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_\-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

function mapManagedAppDoc(id: string, data: Record<string, unknown>): ManagedAppRecord {
  const platformRaw = String(data.platform || 'web_pwa');
  const platform: ManagedAppRecord['platform'] =
    platformRaw === 'android' || platformRaw === 'ios' || platformRaw === 'desktop'
      ? platformRaw
      : 'web_pwa';
  const appId = sanitizeManagedAppId(String(data.appId || id)) || id;

  return {
    id,
    appId,
    appName: String(data.appName || appId).slice(0, 80),
    platform,
    packageId: typeof data.packageId === 'string' ? data.packageId.slice(0, 120) : '',
    currentVersion: normalizeSemver(String(data.currentVersion || APP_VERSION)) || APP_VERSION,
    latestVersion: normalizeSemver(String(data.latestVersion || APP_VERSION)) || APP_VERSION,
    minRequiredVersion: normalizeSemver(String(data.minRequiredVersion || '1.0.0')) || '1.0.0',
    updateUrl: typeof data.updateUrl === 'string' ? data.updateUrl.slice(0, 500) : '',
    fcmTopic: String(data.fcmTopic || `app_updates_${appId}`).slice(0, 100),
    latestTitle: typeof data.latestTitle === 'string' ? data.latestTitle.slice(0, 120) : '',
    description: typeof data.description === 'string' ? data.description.slice(0, 400) : '',
    releaseNotes: typeof data.releaseNotes === 'string' ? data.releaseNotes.slice(0, 1000) : '',
    releaseDate: typeof data.releaseDate === 'string' ? data.releaseDate.slice(0, 40) : '',
    mandatory: Boolean(data.mandatory),
    notificationsEnabled: data.notificationsEnabled !== false,
    autoApplyWhenIdle: Boolean(data.autoApplyWhenIdle),
    isPrimary: Boolean(data.isPrimary) || appId === PRIMARY_APP_ID,
    updatedAtMs: Math.max(0, Number(data.updatedAtMs) || 0),
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
  };
}

export function subscribeManagedApps(
  onData: (apps: ManagedAppRecord[]) => void
): () => void {
  const q = query(collection(db, COLLECTION_NAME), orderBy('updatedAtMs', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) =>
        mapManagedAppDoc(d.id, d.data() as Record<string, unknown>)
      );
      items.sort((a, b) => {
        if (a.isPrimary && !b.isPrimary) return -1;
        if (!a.isPrimary && b.isPrimary) return 1;
        return (b.updatedAtMs || 0) - (a.updatedAtMs || 0);
      });
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, COLLECTION_NAME);
      } catch {
        // Non-fatal fallback
      }
    }
  );
}

export async function saveManagedApp(
  app: Omit<ManagedAppRecord, 'id' | 'updatedAtMs'> & { id?: string; updatedAtMs?: number }
): Promise<ManagedAppRecord> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Administrator authentication is required.');
  }

  const appId = sanitizeManagedAppId(app.appId || app.id || app.appName);
  if (!appId) {
    throw new Error('Enter a valid App ID (letters, numbers, underscores, or hyphens).');
  }

  const nowMs = Date.now();
  const safeUpdateUrl = String(app.updateUrl || '').trim().slice(0, 500);
  if (safeUpdateUrl && !/^https?:\/\//i.test(safeUpdateUrl) && !safeUpdateUrl.startsWith('/')) {
    throw new Error('Update URL must start with https://, http://, or /');
  }

  const record: ManagedAppRecord = {
    id: appId,
    appId,
    appName: app.appName.trim().slice(0, 80) || appId,
    platform: app.platform || 'web_pwa',
    packageId: (app.packageId || '').trim().slice(0, 120),
    currentVersion: normalizeSemver(app.currentVersion) || '1.0.0',
    latestVersion: normalizeSemver(app.latestVersion) || '1.0.0',
    minRequiredVersion: normalizeSemver(app.minRequiredVersion) || '1.0.0',
    updateUrl: safeUpdateUrl,
    fcmTopic:
      (app.fcmTopic || `app_updates_${appId}`)
        .trim()
        .replace(/[^a-zA-Z0-9\-_.~%]/g, '_')
        .slice(0, 100) || `app_updates_${appId}`,
    latestTitle: (app.latestTitle || '').trim().slice(0, 120),
    description: (app.description || '').trim().slice(0, 400),
    releaseNotes: (app.releaseNotes || '').trim().slice(0, 1000),
    releaseDate: (app.releaseDate || new Date().toISOString().slice(0, 10)).trim().slice(0, 40),
    mandatory: Boolean(app.mandatory),
    notificationsEnabled: app.notificationsEnabled !== false,
    autoApplyWhenIdle: Boolean(app.autoApplyWhenIdle),
    isPrimary: Boolean(app.isPrimary) || appId === PRIMARY_APP_ID,
    updatedAtMs: nowMs,
    updatedByUid: user.uid,
  };

  const docPath = `${COLLECTION_NAME}/${appId}`;
  const ref = doc(db, COLLECTION_NAME, appId);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        ...record,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...record,
        updatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }

  return record;
}

export async function deleteManagedApp(appId: string): Promise<void> {
  const cleanId = sanitizeManagedAppId(appId);
  if (!cleanId || cleanId === PRIMARY_APP_ID) {
    throw new Error('The primary web app entry cannot be deleted.');
  }
  const docPath = `${COLLECTION_NAME}/${cleanId}`;
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function ensurePrimaryAppSeeded(systemConfig: SystemConfig): Promise<ManagedAppRecord> {
  const fallback = buildPrimaryAppFallback(systemConfig);
  return saveManagedApp(fallback);
}
