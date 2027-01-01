import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { apiFetch } from './apiClient';
import {
  AppUpdateConfig,
  AppUpdateReleaseRecord,
  ManagedAppRecord,
  SystemConfig,
  UserUpdateReceiptRecord,
} from '../types';
import { saveSystemConfigToFirestore } from './firebaseUserService';
import {
  buildPrimaryAppFallback,
  PRIMARY_APP_ID,
  sanitizeManagedAppId,
  saveManagedApp,
} from './managedAppsService';
import { normalizeSemver } from '../version';

export interface AdminUpdatePushStats {
  registeredPushUsers: number;
  registeredPushDevices: number;
  releasesNotifiedCount: number;
  totalDeliveredDevices: number;
  recentDispatches: Array<{
    releaseId: string;
    appId?: string;
    version: string;
    title: string;
    targetedUsers: number;
    targetedDevices: number;
    deliveredDevices: number;
    failedDevices: number;
    skippedDuplicates: number;
    sentAtMs: number;
  }>;
}

export interface PublishAppUpdateResult {
  release: AppUpdateReleaseRecord;
  pushResult: {
    notificationsEnabled: boolean;
    targetedUsers: number;
    targetedDevices: number;
    deliveredDevices: number;
    failedDevices: number;
    expiredRemoved: number;
    skippedDuplicates: number;
  };
  pushWarning?: string;
}

const VALID_RELEASE_STATUSES = new Set<AppUpdateReleaseRecord['status']>([
  'draft',
  'scheduled',
  'published',
  'cancelled',
  'archived',
]);

function mapReleaseDoc(id: string, data: Record<string, unknown>): AppUpdateReleaseRecord {
  const pubMs =
    typeof data.publishedAtMs === 'number'
      ? data.publishedAtMs
      : data.createdAt instanceof Timestamp
        ? data.createdAt.toMillis()
        : Date.now();
  const rawStatus = String(data.status || 'published') as AppUpdateReleaseRecord['status'];
  const status: AppUpdateReleaseRecord['status'] = VALID_RELEASE_STATUSES.has(rawStatus)
    ? rawStatus
    : 'published';
  const appId = sanitizeManagedAppId(String(data.appId || PRIMARY_APP_ID)) || PRIMARY_APP_ID;

  return {
    id: String(data.id || id),
    appId,
    appName: typeof data.appName === 'string' ? data.appName.slice(0, 80) : undefined,
    version: String(data.version || '1.0.0').replace(/^v/i, '').slice(0, 40),
    minRequiredVersion:
      typeof data.minRequiredVersion === 'string'
        ? normalizeSemver(data.minRequiredVersion).slice(0, 40)
        : undefined,
    title: String(data.title || 'App Update').slice(0, 120),
    description: String(data.description || '').slice(0, 400),
    releaseNotes: String(data.releaseNotes || '').slice(0, 1000),
    releaseDate: String(data.releaseDate || '').slice(0, 40),
    updateUrl: typeof data.updateUrl === 'string' ? data.updateUrl.slice(0, 500) : '',
    fcmTopic:
      typeof data.fcmTopic === 'string' && data.fcmTopic.trim()
        ? data.fcmTopic.slice(0, 100)
        : `app_updates_${appId}`,
    notificationsEnabled: data.notificationsEnabled !== false,
    forceUpdate: Boolean(data.forceUpdate),
    autoApplyWhenIdle: Boolean(data.autoApplyWhenIdle),
    maintenanceMode: Boolean(data.maintenanceMode),
    status,
    scheduledAtMs: typeof data.scheduledAtMs === 'number' ? data.scheduledAtMs : undefined,
    publishedAtMs: pubMs,
    publishedByUid: String(data.publishedByUid || ''),
    publishedByEmail: typeof data.publishedByEmail === 'string' ? data.publishedByEmail : undefined,
    targetedUsers: Math.max(0, Number(data.targetedUsers) || 0),
    targetedDevices: Math.max(0, Number(data.targetedDevices) || 0),
    deliveredDevices: Math.max(0, Number(data.deliveredDevices) || 0),
    failedDevices: Math.max(0, Number(data.failedDevices) || 0),
    skippedDuplicates: Math.max(0, Number(data.skippedDuplicates) || 0),
    updatedAtMs: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : pubMs,
  };
}

function mapReceiptDoc(id: string, data: Record<string, unknown>): UserUpdateReceiptRecord {
  const rawStatus = String(data.status || 'delivered');
  const status: UserUpdateReceiptRecord['status'] =
    rawStatus === 'updated' ? 'updated' : rawStatus === 'read' ? 'read' : 'delivered';
  return {
    id: String(data.id || id),
    uid: String(data.uid || ''),
    releaseId: String(data.releaseId || ''),
    appId: typeof data.appId === 'string' ? data.appId : undefined,
    version: String(data.version || '1.0.0').slice(0, 40),
    title: String(data.title || '').slice(0, 120),
    status,
    deliveredAtMs: Math.max(0, Number(data.deliveredAtMs) || 0),
    readAtMs: Math.max(0, Number(data.readAtMs) || 0),
    updatedAtMs: Math.max(0, Number(data.updatedAtMs) || 0),
  };
}

export function subscribeAppUpdateReleases(
  onData: (releases: AppUpdateReleaseRecord[]) => void,
  maxItems = 40,
  appIdFilter?: string
): () => void {
  const path = 'app_update_releases';
  const q = query(
    collection(db, path),
    orderBy('publishedAtMs', 'desc'),
    limit(Math.max(1, Math.min(80, maxItems)))
  );
  return onSnapshot(
    q,
    (snap) => {
      let items = snap.docs.map((d) =>
        mapReleaseDoc(d.id, d.data() as Record<string, unknown>)
      );
      if (appIdFilter) {
        const cleanFilter = sanitizeManagedAppId(appIdFilter) || PRIMARY_APP_ID;
        items = items.filter((rel) => {
          const relAppId = sanitizeManagedAppId(rel.appId || PRIMARY_APP_ID) || PRIMARY_APP_ID;
          return relAppId === cleanFilter;
        });
      }
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Non-fatal UI fallback when temporarily unauthenticated or offline
      }
    }
  );
}

export function subscribeUserUpdateReceipts(
  uid: string,
  onData: (receipts: Record<string, UserUpdateReceiptRecord>) => void
): () => void {
  if (!uid) {
    onData({});
    return () => {};
  }
  const path = 'user_update_receipts';
  const q = query(collection(db, path), where('uid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, UserUpdateReceiptRecord> = {};
      for (const d of snap.docs) {
        const rec = mapReceiptDoc(d.id, d.data() as Record<string, unknown>);
        if (rec.releaseId) {
          map[rec.releaseId] = rec;
        }
      }
      onData(map);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Non-fatal fallback
      }
    }
  );
}

export async function recordUserUpdateReceipt(params: {
  uid: string;
  release: { id: string; appId?: string; version: string; title: string };
  status: 'delivered' | 'read' | 'updated';
}): Promise<void> {
  const { uid, release, status } = params;
  if (!uid || !release.id) return;
  const cleanUid = uid.trim();
  const cleanRelId = release.id.trim().replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const receiptId = `ur_${cleanUid}_${cleanRelId}`.slice(0, 270);
  const path = `user_update_receipts/${receiptId}`;
  const docRef = doc(db, 'user_update_receipts', receiptId);
  const nowMs = Date.now();

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      const prev = mapReceiptDoc(existingSnap.id, existingSnap.data() as Record<string, unknown>);
      const rank = { delivered: 1, read: 2, updated: 3 };
      const nextStatus = rank[status] >= rank[prev.status] ? status : prev.status;
      if (
        prev.status === nextStatus &&
        (nextStatus !== 'read' || prev.readAtMs > 0) &&
        (nextStatus !== 'updated' || prev.updatedAtMs > 0)
      ) {
        return;
      }
      await updateDoc(docRef, {
        status: nextStatus,
        readAtMs:
          prev.readAtMs > 0
            ? prev.readAtMs
            : status === 'read' || status === 'updated'
              ? nowMs
              : 0,
        updatedAtMs:
          prev.updatedAtMs > 0 ? prev.updatedAtMs : status === 'updated' ? nowMs : 0,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    await setDoc(docRef, {
      id: receiptId,
      uid: cleanUid,
      releaseId: cleanRelId,
      appId: sanitizeManagedAppId(release.appId || PRIMARY_APP_ID) || PRIMARY_APP_ID,
      version: String(release.version || '1.0.0').replace(/^v/i, '').slice(0, 40) || '1.0.0',
      title: String(release.title || 'App Update').slice(0, 120),
      status,
      deliveredAtMs: nowMs,
      readAtMs: status === 'read' || status === 'updated' ? nowMs : 0,
      updatedAtMs: status === 'updated' ? nowMs : 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, path);
    } catch {
      // Never break user update/app flow on receipt write failure
    }
  }
}

export async function fetchAdminUpdatePushStats(): Promise<AdminUpdatePushStats | null> {
  if (!auth.currentUser) return null;
  const res = await apiFetch('/api/admin/app-updates/stats', {
    method: 'GET',
    withAuth: true,
    json: false,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || 'Unable to load update delivery stats.');
  }
  return (await res.json()) as AdminUpdatePushStats;
}

export async function sendAdminTestUpdateNotification(params: {
  appId?: string;
  appName?: string;
  version: string;
  title: string;
  description: string;
  forceUpdate: boolean;
  updateUrl?: string;
  fcmTopic?: string;
}): Promise<{ attempted: number; delivered: number; expiredRemoved: number }> {
  const res = await apiFetch('/api/admin/app-updates/test-push', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    attempted?: number;
    delivered?: number;
    expiredRemoved?: number;
  };
  if (!res.ok) {
    throw new Error(body.error || 'Unable to send test notification.');
  }
  return {
    attempted: Number(body.attempted || 0),
    delivered: Number(body.delivered || 0),
    expiredRemoved: Number(body.expiredRemoved || 0),
  };
}

export async function saveDraftOrScheduledRelease(params: {
  app: ManagedAppRecord;
  version: string;
  minRequiredVersion?: string;
  title: string;
  description: string;
  releaseNotes: string;
  releaseDate: string;
  updateUrl?: string;
  fcmTopic?: string;
  notificationsEnabled: boolean;
  forceUpdate: boolean;
  autoApplyWhenIdle: boolean;
  maintenanceMode: boolean;
  status: 'draft' | 'scheduled';
  scheduledAtMs?: number;
  existingReleaseId?: string;
}): Promise<AppUpdateReleaseRecord> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Administrator authentication is required.');
  }
  const cleanVersion = normalizeSemver(params.version);
  if (!cleanVersion) {
    throw new Error('Enter a valid semantic app version (e.g. 2.28.0).');
  }
  if (params.status === 'scheduled' && (!params.scheduledAtMs || params.scheduledAtMs <= Date.now() - 60_000)) {
    throw new Error('Select a valid future date & time for the scheduled update.');
  }

  const cleanMinVer = normalizeSemver(params.minRequiredVersion) || (params.forceUpdate ? cleanVersion : '1.0.0');
  const cleanTitle = params.title.trim().slice(0, 120) || `Update v${cleanVersion}`;
  const cleanDescription = params.description.trim().slice(0, 400);
  const cleanNotes = params.releaseNotes.trim().slice(0, 1000);
  const cleanDate = (params.releaseDate || new Date().toISOString().slice(0, 10)).trim().slice(0, 40);
  const appId = sanitizeManagedAppId(params.app.appId || PRIMARY_APP_ID) || PRIMARY_APP_ID;
  const fcmTopic =
    (params.fcmTopic || params.app.fcmTopic || `app_updates_${appId}`)
      .trim()
      .slice(0, 100);
  const nowMs = Date.now();
  const safeVerSlug = cleanVersion.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 24) || 'rel';
  const releaseId = params.existingReleaseId?.trim() || `rel_${nowMs}_${safeVerSlug}`;
  const relPath = `app_update_releases/${releaseId}`;

  const payload = {
    id: releaseId,
    appId,
    appName: (params.app.appName || appId).slice(0, 80),
    version: cleanVersion,
    minRequiredVersion: cleanMinVer,
    title: cleanTitle,
    description: cleanDescription,
    releaseNotes: cleanNotes,
    releaseDate: cleanDate,
    updateUrl: (params.updateUrl || params.app.updateUrl || '').trim().slice(0, 500),
    fcmTopic,
    notificationsEnabled: Boolean(params.notificationsEnabled),
    forceUpdate: Boolean(params.forceUpdate),
    autoApplyWhenIdle: Boolean(params.autoApplyWhenIdle),
    maintenanceMode: Boolean(params.maintenanceMode),
    status: params.status,
    scheduledAtMs: params.status === 'scheduled' ? params.scheduledAtMs : 0,
    publishedAtMs: params.status === 'scheduled' && params.scheduledAtMs ? params.scheduledAtMs : nowMs,
    publishedByUid: user.uid,
    publishedByEmail: (user.email || '').slice(0, 120),
    targetedUsers: 0,
    targetedDevices: 0,
    deliveredDevices: 0,
    failedDevices: 0,
    skippedDuplicates: 0,
    updatedAtMs: nowMs,
    updatedAt: serverTimestamp(),
    ...(params.existingReleaseId ? {} : { createdAt: serverTimestamp() }),
  };

  try {
    await setDoc(doc(db, 'app_update_releases', releaseId), payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, relPath);
  }

  return mapReleaseDoc(releaseId, payload);
}

export async function cancelScheduledRelease(releaseId: string): Promise<void> {
  const cleanId = releaseId.trim();
  if (!cleanId) return;
  const relPath = `app_update_releases/${cleanId}`;
  try {
    await updateDoc(doc(db, 'app_update_releases', cleanId), {
      status: 'cancelled',
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, relPath);
  }
}

export async function publishAppUpdateRelease(params: {
  systemConfig: SystemConfig;
  app?: ManagedAppRecord;
  existingReleaseId?: string;
  version: string;
  minRequiredVersion?: string;
  title: string;
  description: string;
  releaseNotes: string;
  releaseDate: string;
  updateUrl?: string;
  fcmTopic?: string;
  notificationsEnabled: boolean;
  forceUpdate: boolean;
  autoApplyWhenIdle: boolean;
  maintenanceMode: boolean;
}): Promise<PublishAppUpdateResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Administrator authentication is required to publish updates.');
  }

  const targetApp = params.app || buildPrimaryAppFallback(params.systemConfig);
  const appId = sanitizeManagedAppId(targetApp.appId || PRIMARY_APP_ID) || PRIMARY_APP_ID;
  const appName = (targetApp.appName || params.systemConfig.appName || 'NEXUS CHAT PRO').trim().slice(0, 80);

  const cleanVersion = normalizeSemver(params.version);
  if (!cleanVersion) {
    throw new Error('Please enter a valid semantic app version (e.g. 2.28.0).');
  }
  const cleanMinVersion =
    normalizeSemver(params.minRequiredVersion) ||
    normalizeSemver(targetApp.minRequiredVersion) ||
    (params.forceUpdate ? cleanVersion : '1.0.0');
  const cleanTitle = params.title.trim().slice(0, 120) || `Update v${cleanVersion}`;
  const cleanDescription = params.description.trim().slice(0, 400);
  const cleanNotes = params.releaseNotes.trim().slice(0, 1000);
  const cleanDate = (params.releaseDate || new Date().toISOString().slice(0, 10)).trim().slice(0, 40);
  const cleanUpdateUrl = (params.updateUrl ?? targetApp.updateUrl ?? '').trim().slice(0, 500);
  const cleanFcmTopic = (params.fcmTopic || targetApp.fcmTopic || `app_updates_${appId}`).trim().slice(0, 100);

  const safeVerSlug = cleanVersion.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 24) || 'rel';
  const nowMs = Date.now();
  const releaseId = params.existingReleaseId?.trim() || `rel_${nowMs}_${safeVerSlug}`;
  const relPath = `app_update_releases/${releaseId}`;

  // 1. Write / promote release document in Firestore
  const releasePayload = {
    id: releaseId,
    appId,
    appName,
    version: cleanVersion,
    minRequiredVersion: cleanMinVersion,
    title: cleanTitle,
    description: cleanDescription,
    releaseNotes: cleanNotes,
    releaseDate: cleanDate,
    updateUrl: cleanUpdateUrl,
    fcmTopic: cleanFcmTopic,
    notificationsEnabled: Boolean(params.notificationsEnabled),
    forceUpdate: Boolean(params.forceUpdate),
    autoApplyWhenIdle: Boolean(params.autoApplyWhenIdle),
    maintenanceMode: Boolean(params.maintenanceMode),
    status: 'published' as const,
    scheduledAtMs: 0,
    publishedAtMs: nowMs,
    publishedByUid: user.uid,
    publishedByEmail: (user.email || '').slice(0, 120),
    targetedUsers: 0,
    targetedDevices: 0,
    deliveredDevices: 0,
    failedDevices: 0,
    skippedDuplicates: 0,
    updatedAtMs: nowMs,
    updatedAt: serverTimestamp(),
    ...(params.existingReleaseId ? {} : { createdAt: serverTimestamp() }),
  };

  try {
    await setDoc(doc(db, 'app_update_releases', releaseId), releasePayload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, relPath);
  }

  // 2. Sync Managed App document in app_update_apps/{appId}
  await saveManagedApp({
    ...targetApp,
    id: appId,
    appId,
    appName,
    latestVersion: cleanVersion,
    minRequiredVersion: cleanMinVersion,
    updateUrl: cleanUpdateUrl,
    fcmTopic: cleanFcmTopic,
    latestTitle: cleanTitle,
    description: cleanDescription,
    releaseNotes: cleanNotes,
    releaseDate: cleanDate,
    mandatory: Boolean(params.forceUpdate),
    notificationsEnabled: Boolean(params.notificationsEnabled),
    autoApplyWhenIdle: Boolean(params.autoApplyWhenIdle),
  });

  // 3. If primary app, sync active update policy + maintenance mode in app_config/system
  if (appId === PRIMARY_APP_ID || targetApp.isPrimary) {
    const currentNonce = Number(params.systemConfig.appUpdateConfig?.forceSyncNonce || 0);
    const nextUpdateCfg: AppUpdateConfig = {
      appId,
      releaseVersion: `v${cleanVersion}`,
      minRequiredVersion: `v${cleanMinVersion}`,
      latestTitle: cleanTitle,
      description: cleanDescription,
      releaseNotes: cleanNotes,
      releaseDate: cleanDate,
      updateUrl: cleanUpdateUrl,
      fcmTopic: cleanFcmTopic,
      notificationsEnabled: Boolean(params.notificationsEnabled),
      activeReleaseId: releaseId,
      autoApplyWhenIdle: Boolean(params.autoApplyWhenIdle),
      mandatory: Boolean(params.forceUpdate),
      forceSyncNonce: currentNonce + 1,
      updatedAtMs: nowMs,
    };
    const nextSystemConfig: SystemConfig = {
      ...params.systemConfig,
      maintenanceMode: Boolean(params.maintenanceMode),
      appUpdateConfig: nextUpdateCfg,
    };
    await saveSystemConfigToFirestore(nextSystemConfig);
  }

  // 4. Dispatch real Web Push / topic notifications to subscribed users (deduplicated per releaseId)
  let pushResult = {
    notificationsEnabled: Boolean(params.notificationsEnabled),
    targetedUsers: 0,
    targetedDevices: 0,
    deliveredDevices: 0,
    failedDevices: 0,
    expiredRemoved: 0,
    skippedDuplicates: 0,
  };
  let pushWarning: string | undefined;

  if (params.notificationsEnabled) {
    try {
      const res = await apiFetch('/api/admin/app-updates/publish-push', {
        method: 'POST',
        withAuth: true,
        body: JSON.stringify({
          releaseId,
          appId,
          appName,
          version: cleanVersion,
          title: cleanTitle,
          description: cleanDescription,
          releaseNotes: cleanNotes,
          releaseDate: cleanDate,
          updateUrl: cleanUpdateUrl,
          fcmTopic: cleanFcmTopic,
          forceUpdate: Boolean(params.forceUpdate),
          notificationsEnabled: true,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<typeof pushResult> & {
        error?: string;
      };
      if (!res.ok) {
        pushWarning = json.error || 'Push dispatch returned an error.';
      } else {
        pushResult = {
          notificationsEnabled: json.notificationsEnabled !== false,
          targetedUsers: Number(json.targetedUsers || 0),
          targetedDevices: Number(json.targetedDevices || 0),
          deliveredDevices: Number(json.deliveredDevices || 0),
          failedDevices: Number(json.failedDevices || 0),
          expiredRemoved: Number(json.expiredRemoved || 0),
          skippedDuplicates: Number(json.skippedDuplicates || 0),
        };
      }
    } catch (err) {
      pushWarning = err instanceof Error ? err.message : 'Unable to trigger push notifications.';
    }

    // Persist real delivery telemetry back to the release document
    try {
      await updateDoc(doc(db, 'app_update_releases', releaseId), {
        targetedUsers: pushResult.targetedUsers,
        targetedDevices: pushResult.targetedDevices,
        deliveredDevices: pushResult.deliveredDevices,
        failedDevices: pushResult.failedDevices,
        skippedDuplicates: pushResult.skippedDuplicates,
        updatedAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, relPath);
      } catch {
        // Ignore telemetry update failure if release itself published cleanly
      }
    }
  }

  return {
    release: {
      id: releaseId,
      appId,
      appName,
      version: cleanVersion,
      minRequiredVersion: cleanMinVersion,
      title: cleanTitle,
      description: cleanDescription,
      releaseNotes: cleanNotes,
      releaseDate: cleanDate,
      updateUrl: cleanUpdateUrl,
      fcmTopic: cleanFcmTopic,
      notificationsEnabled: Boolean(params.notificationsEnabled),
      forceUpdate: Boolean(params.forceUpdate),
      autoApplyWhenIdle: Boolean(params.autoApplyWhenIdle),
      maintenanceMode: Boolean(params.maintenanceMode),
      status: 'published',
      publishedAtMs: nowMs,
      publishedByUid: user.uid,
      publishedByEmail: (user.email || '').slice(0, 120),
      targetedUsers: pushResult.targetedUsers,
      targetedDevices: pushResult.targetedDevices,
      deliveredDevices: pushResult.deliveredDevices,
      failedDevices: pushResult.failedDevices,
      skippedDuplicates: pushResult.skippedDuplicates,
      updatedAtMs: nowMs,
    },
    pushResult,
    pushWarning,
  };
}

export async function processDueScheduledReleases(params: {
  releases: AppUpdateReleaseRecord[];
  apps: ManagedAppRecord[];
  systemConfig: SystemConfig;
}): Promise<AppUpdateReleaseRecord[]> {
  const nowMs = Date.now();
  const due = params.releases.filter(
    (rel) => rel.status === 'scheduled' && (rel.scheduledAtMs || 0) > 0 && (rel.scheduledAtMs || 0) <= nowMs
  );
  const promoted: AppUpdateReleaseRecord[] = [];
  for (const rel of due) {
    const app =
      params.apps.find((a) => a.appId === (rel.appId || PRIMARY_APP_ID)) ||
      buildPrimaryAppFallback(params.systemConfig);
    try {
      const res = await publishAppUpdateRelease({
        systemConfig: params.systemConfig,
        app,
        existingReleaseId: rel.id,
        version: rel.version,
        minRequiredVersion: rel.minRequiredVersion,
        title: rel.title,
        description: rel.description,
        releaseNotes: rel.releaseNotes,
        releaseDate: rel.releaseDate,
        updateUrl: rel.updateUrl,
        fcmTopic: rel.fcmTopic,
        notificationsEnabled: rel.notificationsEnabled,
        forceUpdate: rel.forceUpdate,
        autoApplyWhenIdle: rel.autoApplyWhenIdle,
        maintenanceMode: rel.maintenanceMode,
      });
      promoted.push(res.release);
    } catch {
      // Non-fatal retry on next tick
    }
  }
  return promoted;
}
