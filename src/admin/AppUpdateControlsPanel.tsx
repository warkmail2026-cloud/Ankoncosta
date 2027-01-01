import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  History,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Rocket,
  Save,
  Send,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  AppUpdateConfig,
  AppUpdateReleaseRecord,
  ManagedAppRecord,
  SystemConfig,
} from '../types';
import {
  APP_BUILD_ID,
  APP_BUILT_AT,
  APP_SHORT_BUILD_ID,
  APP_VERSION,
  compareSemver,
  normalizeSemver,
} from '../version';
import {
  invalidateOutdatedAppCaches,
  useAppUpdate,
} from '../services/appUpdateService';
import {
  AdminUpdatePushStats,
  cancelScheduledRelease,
  fetchAdminUpdatePushStats,
  processDueScheduledReleases,
  publishAppUpdateRelease,
  saveDraftOrScheduledRelease,
  sendAdminTestUpdateNotification,
  subscribeAppUpdateReleases,
} from '../services/appUpdateHistoryService';
import {
  buildPrimaryAppFallback,
  deleteManagedApp,
  PRIMARY_APP_ID,
  sanitizeManagedAppId,
  saveManagedApp,
  subscribeManagedApps,
} from '../services/managedAppsService';
import {
  ApkReleaseConfig,
  ApkReleaseStatus,
  DEFAULT_APK_RELEASE_CONFIG,
  fetchApkReleaseConfig,
  fetchApkReleaseStatus,
  formatApkFileSize,
  saveApkReleaseConfig,
} from '../services/apkInstallService';

interface AppUpdateControlsPanelProps {
  systemConfig: SystemConfig;
  totalRegisteredUsers?: number;
  onSaveSystemConfig: (nextConfig: SystemConfig) => Promise<void>;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void>;
}

const PLATFORM_LABELS: Record<ManagedAppRecord['platform'], string> = {
  web_pwa: 'Web / PWA',
  android: 'Android',
  ios: 'iOS',
  desktop: 'Desktop',
};

export const AppUpdateControlsPanel: React.FC<AppUpdateControlsPanelProps> = ({
  systemConfig,
  totalRegisteredUsers = 0,
  onSaveSystemConfig,
  onAuditLog,
}) => {
  const update = useAppUpdate();
  const primaryFallback = useMemo(() => buildPrimaryAppFallback(systemConfig), [systemConfig]);

  // Multi-App Registry state
  const [managedApps, setManagedApps] = useState<ManagedAppRecord[]>([]);
  const [selectedAppId, setSelectedAppId] = useState<string>(PRIMARY_APP_ID);

  // Add/Edit Managed App Modal
  const [appModalOpen, setAppModalOpen] = useState(false);
  const [editingAppMode, setEditingAppMode] = useState<'create' | 'edit'>('create');
  const [appFormId, setAppFormId] = useState('');
  const [appFormName, setAppFormName] = useState('');
  const [appFormPlatform, setAppFormPlatform] = useState<ManagedAppRecord['platform']>('android');
  const [appFormPackageId, setAppFormPackageId] = useState('');
  const [appFormCurrentVer, setAppFormCurrentVer] = useState('1.0.0');
  const [appFormLatestVer, setAppFormLatestVer] = useState('1.0.0');
  const [appFormMinVer, setAppFormMinVer] = useState('1.0.0');
  const [appFormUpdateUrl, setAppFormUpdateUrl] = useState('');
  const [appFormFcmTopic, setAppFormFcmTopic] = useState('');
  const [savingApp, setSavingApp] = useState(false);

  // Release form state (bound to selected app)
  const [editingReleaseId, setEditingReleaseId] = useState<string | null>(null);
  const [versionInput, setVersionInput] = useState(
    normalizeSemver(systemConfig.appUpdateConfig?.releaseVersion) || APP_VERSION
  );
  const [minRequiredVersionInput, setMinRequiredVersionInput] = useState(
    normalizeSemver(systemConfig.appUpdateConfig?.minRequiredVersion) || '1.0.0'
  );
  const [titleInput, setTitleInput] = useState(systemConfig.appUpdateConfig?.latestTitle || '');
  const [descriptionInput, setDescriptionInput] = useState(
    systemConfig.appUpdateConfig?.description || ''
  );
  const [releaseNotes, setReleaseNotes] = useState(
    systemConfig.appUpdateConfig?.releaseNotes || ''
  );
  const [releaseDate, setReleaseDate] = useState(
    systemConfig.appUpdateConfig?.releaseDate || new Date().toISOString().slice(0, 10)
  );
  const [updateUrlInput, setUpdateUrlInput] = useState(
    systemConfig.appUpdateConfig?.updateUrl || ''
  );
  const [fcmTopicInput, setFcmTopicInput] = useState(
    systemConfig.appUpdateConfig?.fcmTopic || `app_updates_${PRIMARY_APP_ID}`
  );
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    systemConfig.appUpdateConfig?.notificationsEnabled !== false
  );
  const [autoApplyWhenIdle, setAutoApplyWhenIdle] = useState(
    Boolean(systemConfig.appUpdateConfig?.autoApplyWhenIdle)
  );
  const [mandatory, setMandatory] = useState(Boolean(systemConfig.appUpdateConfig?.mandatory));
  const [maintenanceMode, setMaintenanceMode] = useState(Boolean(systemConfig.maintenanceMode));
  const [scheduleDateTime, setScheduleDateTime] = useState('');

  const [allReleases, setAllReleases] = useState<AppUpdateReleaseRecord[]>([]);
  const [pushStats, setPushStats] = useState<AdminUpdatePushStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);

  const [publishing, setPublishing] = useState(false);
  const [schedulingBusy, setSchedulingBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [purgingCache, setPurgingCache] = useState(false);
  const [busyReleaseId, setBusyReleaseId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  // Android Signed APK Release Manager State
  const [apkCfg, setApkCfg] = useState<ApkReleaseConfig>(DEFAULT_APK_RELEASE_CONFIG);
  const [apkLiveStatus, setApkLiveStatus] = useState<ApkReleaseStatus | null>(null);
  const [savingApk, setSavingApk] = useState(false);
  const [checkingApk, setCheckingApk] = useState(false);

  useEffect(() => {
    const unsubApps = subscribeManagedApps(setManagedApps);
    const unsubRels = subscribeAppUpdateReleases(setAllReleases, 60);
    return () => {
      unsubApps();
      unsubRels();
    };
  }, []);

  const mergedApps = useMemo<ManagedAppRecord[]>(() => {
    const hasPrimary = managedApps.some((a) => a.appId === PRIMARY_APP_ID);
    return hasPrimary ? managedApps : [primaryFallback, ...managedApps];
  }, [managedApps, primaryFallback]);

  const activeApp = useMemo<ManagedAppRecord>(() => {
    return (
      mergedApps.find((a) => a.appId === selectedAppId) ||
      mergedApps[0] ||
      primaryFallback
    );
  }, [mergedApps, selectedAppId, primaryFallback]);

  const appReleases = useMemo(() => {
    return allReleases.filter((r) => (r.appId || PRIMARY_APP_ID) === activeApp.appId);
  }, [allReleases, activeApp.appId]);

  const queuedReleases = useMemo(
    () => appReleases.filter((r) => r.status === 'scheduled' || r.status === 'draft'),
    [appReleases]
  );

  const historyReleases = useMemo(
    () => appReleases.filter((r) => r.status === 'published' || r.status === 'cancelled' || r.status === 'archived'),
    [appReleases]
  );

  // Sync release form when active app changes (and not actively editing a scheduled item)
  useEffect(() => {
    if (editingReleaseId) return;
    setVersionInput(activeApp.latestVersion || APP_VERSION);
    setMinRequiredVersionInput(activeApp.minRequiredVersion || '1.0.0');
    setTitleInput(activeApp.latestTitle || '');
    setDescriptionInput(activeApp.description || '');
    setReleaseNotes(activeApp.releaseNotes || '');
    setReleaseDate(activeApp.releaseDate || new Date().toISOString().slice(0, 10));
    setUpdateUrlInput(activeApp.updateUrl || '');
    setFcmTopicInput(activeApp.fcmTopic || `app_updates_${activeApp.appId}`);
    setNotificationsEnabled(activeApp.notificationsEnabled !== false);
    setAutoApplyWhenIdle(Boolean(activeApp.autoApplyWhenIdle));
    setMandatory(Boolean(activeApp.mandatory));
    if (activeApp.appId === PRIMARY_APP_ID) {
      setMaintenanceMode(Boolean(systemConfig.maintenanceMode));
    }
  }, [activeApp, systemConfig.maintenanceMode, editingReleaseId]);

  // Process any due scheduled updates when admin opens/watches this panel
  useEffect(() => {
    const hasDue = allReleases.some(
      (r) => r.status === 'scheduled' && (r.scheduledAtMs || 0) > 0 && (r.scheduledAtMs || 0) <= Date.now()
    );
    if (!hasDue) return;
    void processDueScheduledReleases({
      releases: allReleases,
      apps: mergedApps,
      systemConfig,
    });
  }, [allReleases, mergedApps, systemConfig]);

  const refreshPushStats = async () => {
    setLoadingStats(true);
    try {
      const stats = await fetchAdminUpdatePushStats();
      setPushStats(stats);
    } catch {
      // Non-fatal
    } finally {
      setLoadingStats(false);
    }
  };

  const refreshApkStatus = async () => {
    setCheckingApk(true);
    try {
      const [cfg, live] = await Promise.all([
        fetchApkReleaseConfig(),
        fetchApkReleaseStatus().catch(() => null),
      ]);
      setApkCfg(cfg);
      if (live) setApkLiveStatus(live);
    } finally {
      setCheckingApk(false);
    }
  };

  useEffect(() => {
    void refreshPushStats();
    void refreshApkStatus();
  }, []);

  const handleSaveApkReleaseConfig = async () => {
    setSavingApk(true);
    try {
      await saveApkReleaseConfig(apkCfg);
      if (onAuditLog) {
        await onAuditLog(
          'save_apk_release_config',
          'app_config/apk_release',
          `v${apkCfg.versionName} (code ${apkCfg.versionCode}), enabled=${apkCfg.enabled}`
        );
      }
      await refreshApkStatus();
      showToast('Signed APK release configuration saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save APK configuration.', 'error');
    } finally {
      setSavingApk(false);
    }
  };

  const showToast = (message: string, kind: 'success' | 'error' = 'success') => {
    setToast({ kind, message });
    window.setTimeout(() => setToast(null), 5000);
  };

  const openCreateAppModal = () => {
    setEditingAppMode('create');
    setAppFormId('');
    setAppFormName('');
    setAppFormPlatform('android');
    setAppFormPackageId('');
    setAppFormCurrentVer('1.0.0');
    setAppFormLatestVer('1.0.0');
    setAppFormMinVer('1.0.0');
    setAppFormUpdateUrl('');
    setAppFormFcmTopic('');
    setAppModalOpen(true);
  };

  const openEditAppModal = (app: ManagedAppRecord) => {
    setEditingAppMode('edit');
    setAppFormId(app.appId);
    setAppFormName(app.appName);
    setAppFormPlatform(app.platform);
    setAppFormPackageId(app.packageId || '');
    setAppFormCurrentVer(app.currentVersion);
    setAppFormLatestVer(app.latestVersion);
    setAppFormMinVer(app.minRequiredVersion);
    setAppFormUpdateUrl(app.updateUrl || '');
    setAppFormFcmTopic(app.fcmTopic);
    setAppModalOpen(true);
  };

  const handleSaveManagedAppForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = sanitizeManagedAppId(appFormId || appFormName);
    if (!cleanId) {
      showToast('Enter a valid App ID or App Name.', 'error');
      return;
    }
    setSavingApp(true);
    try {
      const saved = await saveManagedApp({
        ...(editingAppMode === 'edit' ? activeApp : {}),
        appId: cleanId,
        appName: appFormName.trim() || cleanId,
        platform: appFormPlatform,
        packageId: appFormPackageId.trim(),
        currentVersion: normalizeSemver(appFormCurrentVer) || '1.0.0',
        latestVersion: normalizeSemver(appFormLatestVer) || '1.0.0',
        minRequiredVersion: normalizeSemver(appFormMinVer) || '1.0.0',
        updateUrl: appFormUpdateUrl.trim(),
        fcmTopic: appFormFcmTopic.trim() || `app_updates_${cleanId}`,
        mandatory: editingAppMode === 'edit' ? activeApp.mandatory : false,
        notificationsEnabled: editingAppMode === 'edit' ? activeApp.notificationsEnabled : true,
        isPrimary: cleanId === PRIMARY_APP_ID,
      });
      setSelectedAppId(saved.appId);
      setAppModalOpen(false);
      if (onAuditLog) {
        await onAuditLog(
          editingAppMode === 'create' ? 'create_managed_app' : 'update_managed_app',
          `app_update_apps/${saved.appId}`,
          `${saved.appName} (${saved.platform}) latest=v${saved.latestVersion}, min=v${saved.minRequiredVersion}`
        );
      }
      showToast(`${saved.appName} saved to Firestore!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save app configuration.', 'error');
    } finally {
      setSavingApp(false);
    }
  };

  const handleDeleteApp = async (app: ManagedAppRecord) => {
    if (app.appId === PRIMARY_APP_ID) return;
    try {
      await deleteManagedApp(app.appId);
      setSelectedAppId(PRIMARY_APP_ID);
      if (onAuditLog) {
        await onAuditLog('delete_managed_app', `app_update_apps/${app.appId}`, `Removed ${app.appName}`);
      }
      showToast(`Deleted app entry "${app.appName}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete app entry.', 'error');
    }
  };

  const handlePublishUpdate = async () => {
    const cleanVer = normalizeSemver(versionInput);
    if (!cleanVer) {
      showToast('Enter a valid semantic version such as 2.28.0.', 'error');
      return;
    }
    const cleanMinVer = normalizeSemver(minRequiredVersionInput) || (mandatory ? cleanVer : '1.0.0');
    const cleanTitle = titleInput.trim() || `Update v${cleanVer}`;
    setPublishing(true);
    try {
      const res = await publishAppUpdateRelease({
        systemConfig,
        app: activeApp,
        existingReleaseId: editingReleaseId || undefined,
        version: cleanVer,
        minRequiredVersion: cleanMinVer,
        title: cleanTitle,
        description: descriptionInput.trim(),
        releaseNotes: releaseNotes.trim(),
        releaseDate: releaseDate || new Date().toISOString().slice(0, 10),
        updateUrl: updateUrlInput.trim(),
        fcmTopic: fcmTopicInput.trim() || activeApp.fcmTopic,
        notificationsEnabled,
        forceUpdate: mandatory,
        autoApplyWhenIdle,
        maintenanceMode,
      });

      setEditingReleaseId(null);
      setScheduleDateTime('');

      if (onAuditLog) {
        await onAuditLog(
          'publish_app_update',
          `app_update_releases/${res.release.id}`,
          `[${activeApp.appId}] v${cleanVer} (min v${cleanMinVer}, ${cleanTitle}), force=${mandatory}, notify=${notificationsEnabled}, delivered=${res.pushResult.deliveredDevices}`
        );
      }

      await Promise.all([update.checkForUpdates(), refreshPushStats()]);

      if (res.pushWarning) {
        showToast(
          `Release v${cleanVer} published for ${activeApp.appName}, but push dispatch reported: ${res.pushWarning}`,
          'error'
        );
      } else if (!notificationsEnabled) {
        showToast(`Release v${cleanVer} published for ${activeApp.appName} (push notifications disabled).`);
      } else {
        showToast(
          `Published v${cleanVer} (${activeApp.appName})! Delivered to ${res.pushResult.deliveredDevices}/${res.pushResult.targetedDevices} device(s) across ${res.pushResult.targetedUsers} user(s).`
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to publish update.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handleSaveDraftOrSchedule = async (status: 'draft' | 'scheduled') => {
    const cleanVer = normalizeSemver(versionInput);
    if (!cleanVer) {
      showToast('Enter a valid semantic version such as 2.28.0.', 'error');
      return;
    }
    let scheduledAtMs: number | undefined;
    if (status === 'scheduled') {
      if (!scheduleDateTime) {
        showToast('Pick a schedule date & time first.', 'error');
        return;
      }
      scheduledAtMs = new Date(scheduleDateTime).getTime();
      if (!Number.isFinite(scheduledAtMs) || scheduledAtMs <= Date.now()) {
        showToast('Scheduled date & time must be in the future.', 'error');
        return;
      }
    }
    setSchedulingBusy(true);
    try {
      const saved = await saveDraftOrScheduledRelease({
        app: activeApp,
        version: cleanVer,
        minRequiredVersion: normalizeSemver(minRequiredVersionInput) || '1.0.0',
        title: titleInput.trim() || `Update v${cleanVer}`,
        description: descriptionInput.trim(),
        releaseNotes: releaseNotes.trim(),
        releaseDate: releaseDate || new Date().toISOString().slice(0, 10),
        updateUrl: updateUrlInput.trim(),
        fcmTopic: fcmTopicInput.trim() || activeApp.fcmTopic,
        notificationsEnabled,
        forceUpdate: mandatory,
        autoApplyWhenIdle,
        maintenanceMode,
        status,
        scheduledAtMs,
        existingReleaseId: editingReleaseId || undefined,
      });
      setEditingReleaseId(null);
      setScheduleDateTime('');
      if (onAuditLog) {
        await onAuditLog(
          status === 'scheduled' ? 'schedule_app_update' : 'draft_app_update',
          `app_update_releases/${saved.id}`,
          `[${activeApp.appId}] v${cleanVer} (${status})`
        );
      }
      showToast(
        status === 'scheduled'
          ? `Scheduled v${cleanVer} for ${new Date(scheduledAtMs || 0).toLocaleString()}.`
          : `Saved draft v${cleanVer} for ${activeApp.appName}.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save release.', 'error');
    } finally {
      setSchedulingBusy(false);
    }
  };

  const handlePublishQueuedReleaseNow = async (rel: AppUpdateReleaseRecord) => {
    setBusyReleaseId(rel.id);
    try {
      const res = await publishAppUpdateRelease({
        systemConfig,
        app: activeApp,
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
      await Promise.all([update.checkForUpdates(), refreshPushStats()]);
      showToast(
        `Published queued release v${res.release.version}! Delivered to ${res.pushResult.deliveredDevices} device(s).`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to publish queued release.', 'error');
    } finally {
      setBusyReleaseId(null);
    }
  };

  const handleCancelQueuedRelease = async (rel: AppUpdateReleaseRecord) => {
    setBusyReleaseId(rel.id);
    try {
      await cancelScheduledRelease(rel.id);
      if (editingReleaseId === rel.id) {
        setEditingReleaseId(null);
        setScheduleDateTime('');
      }
      showToast(`Cancelled scheduled release v${rel.version}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to cancel release.', 'error');
    } finally {
      setBusyReleaseId(null);
    }
  };

  const handleLoadQueuedReleaseIntoEditor = (rel: AppUpdateReleaseRecord) => {
    setEditingReleaseId(rel.id);
    setVersionInput(rel.version);
    setMinRequiredVersionInput(rel.minRequiredVersion || '1.0.0');
    setTitleInput(rel.title);
    setDescriptionInput(rel.description);
    setReleaseNotes(rel.releaseNotes);
    setReleaseDate(rel.releaseDate || new Date().toISOString().slice(0, 10));
    setUpdateUrlInput(rel.updateUrl || '');
    setFcmTopicInput(rel.fcmTopic || activeApp.fcmTopic);
    setNotificationsEnabled(rel.notificationsEnabled);
    setForceSafe(rel);
    if (rel.scheduledAtMs) {
      const localDt = new Date(rel.scheduledAtMs - new Date().getTimezoneOffset() * 60_000)
        .toISOString()
        .slice(0, 16);
      setScheduleDateTime(localDt);
    }
  };

  const setForceSafe = (rel: AppUpdateReleaseRecord) => {
    setMandatory(Boolean(rel.forceUpdate));
    setAutoApplyWhenIdle(Boolean(rel.autoApplyWhenIdle));
    setMaintenanceMode(Boolean(rel.maintenanceMode));
  };

  const handleSaveSettingsOnly = async () => {
    setSaving(true);
    try {
      const cleanVer = normalizeSemver(versionInput) || activeApp.latestVersion || APP_VERSION;
      const cleanMinVer = normalizeSemver(minRequiredVersionInput) || '1.0.0';
      await saveManagedApp({
        ...activeApp,
        latestVersion: cleanVer,
        minRequiredVersion: cleanMinVer,
        updateUrl: updateUrlInput.trim(),
        fcmTopic: fcmTopicInput.trim() || activeApp.fcmTopic,
        latestTitle: titleInput.trim().slice(0, 120),
        description: descriptionInput.trim().slice(0, 400),
        releaseNotes: releaseNotes.trim().slice(0, 1000),
        releaseDate: (releaseDate || new Date().toISOString().slice(0, 10)).slice(0, 40),
        notificationsEnabled,
        autoApplyWhenIdle,
        mandatory,
      });

      if (activeApp.appId === PRIMARY_APP_ID) {
        const currentNonce = Number(systemConfig.appUpdateConfig?.forceSyncNonce || 0);
        const nextUpdateCfg: AppUpdateConfig = {
          ...systemConfig.appUpdateConfig,
          appId: activeApp.appId,
          releaseVersion: `v${cleanVer}`,
          minRequiredVersion: `v${cleanMinVer}`,
          latestTitle: titleInput.trim().slice(0, 120),
          description: descriptionInput.trim().slice(0, 400),
          releaseNotes: releaseNotes.trim().slice(0, 1000),
          releaseDate: (releaseDate || new Date().toISOString().slice(0, 10)).slice(0, 40),
          updateUrl: updateUrlInput.trim().slice(0, 500),
          fcmTopic: fcmTopicInput.trim() || activeApp.fcmTopic,
          notificationsEnabled,
          autoApplyWhenIdle,
          mandatory,
          forceSyncNonce: currentNonce,
          updatedAtMs: Date.now(),
        };
        await onSaveSystemConfig({
          ...systemConfig,
          maintenanceMode,
          appUpdateConfig: nextUpdateCfg,
        });
      }

      if (onAuditLog) {
        await onAuditLog(
          'save_app_update_policy',
          `app_update_apps/${activeApp.appId}`,
          `[${activeApp.appId}] v${cleanVer}, min=v${cleanMinVer}, force=${mandatory}, maint=${maintenanceMode}`
        );
      }
      showToast(`Update policy for ${activeApp.appName} saved to Firestore.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save update policy.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSendTestNotification = async () => {
    setTestingPush(true);
    try {
      const cleanVer = normalizeSemver(versionInput) || APP_VERSION;
      const res = await sendAdminTestUpdateNotification({
        appId: activeApp.appId,
        appName: activeApp.appName,
        version: cleanVer,
        title: titleInput.trim() || `Test Update v${cleanVer}`,
        description:
          descriptionInput.trim() ||
          releaseNotes.trim() ||
          'Preview of the Update Now push notification on this device.',
        forceUpdate: mandatory,
        updateUrl: updateUrlInput.trim(),
        fcmTopic: fcmTopicInput.trim() || activeApp.fcmTopic,
      });

      if (res.attempted === 0) {
        showToast(
          'No push subscription found for this admin account yet. Enable push notifications in App Settings -> Notifications first.',
          'error'
        );
      } else if (res.delivered > 0) {
        showToast(
          `Test notification (${activeApp.appName}) delivered to ${res.delivered}/${res.attempted} admin device(s).`
        );
      } else {
        showToast(
          `Attempted ${res.attempted} device(s) but 0 delivered (${res.expiredRemoved} expired removed).`,
          'error'
        );
      }
      await refreshPushStats();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to send test notification.', 'error');
    } finally {
      setTestingPush(false);
    }
  };

  const handlePurgeStaticCaches = async () => {
    setPurgingCache(true);
    try {
      const count = await invalidateOutdatedAppCaches();
      await update.checkForUpdates();
      showToast(
        count > 0
          ? `Cleared ${count} static asset cache bucket(s). Auth & user data preserved.`
          : 'Static caches are already clean. Auth & user data preserved.'
      );
    } finally {
      setPurgingCache(false);
    }
  };

  const latestReleasedVer =
    normalizeSemver(historyReleases.find((r) => r.status === 'published')?.version) ||
    normalizeSemver(activeApp.latestVersion) ||
    update.latestVersion;
  const hasPendingReleaseDiff = compareSemver(latestReleasedVer, activeApp.currentVersion || APP_VERSION) > 0;

  const swLabel =
    update.swStatus === 'waiting'
      ? 'New Service Worker Ready'
      : update.swStatus === 'active'
        ? 'Active & Synced'
        : update.swStatus === 'updating'
          ? 'Activating...'
          : update.swStatus === 'unsupported'
            ? 'Direct Network Mode'
            : update.swStatus === 'unregistered'
              ? 'Network Fallback Mode'
              : 'Initializing...';

  return (
    <div className="max-w-5xl space-y-5">
      {/* Multi-App Selector Strip */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#25D366]" />
            <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
              Managed Applications ({mergedApps.length})
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openEditAppModal(activeApp)}
              className="px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1"
            >
              <Edit3 className="w-3.5 h-3.5 text-[#8696A0]" />
              <span>Edit App</span>
            </button>
            <button
              type="button"
              onClick={openCreateAppModal}
              className="px-3 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add App</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {mergedApps.map((app) => {
            const selected = app.appId === activeApp.appId;
            return (
              <button
                key={app.appId}
                type="button"
                onClick={() => {
                  setEditingReleaseId(null);
                  setScheduleDateTime('');
                  setSelectedAppId(app.appId);
                }}
                className={`px-3.5 py-2 rounded-xl border text-left transition-colors flex items-center gap-2 ${
                  selected
                    ? 'bg-[#25D366]/15 border-[#25D366]/60 text-[#E9EDEF]'
                    : 'bg-[#0B141A] border-[#222E35] text-[#8696A0] hover:text-[#E9EDEF] hover:border-[#2A3942]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold truncate max-w-[140px]">
                      {app.appName}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-[#202C33] text-[10px] font-mono text-[#25D366]">
                      {PLATFORM_LABELS[app.platform]}
                    </span>
                  </div>
                  <p className="text-[10px] font-mono text-[#8696A0] truncate mt-0.5">
                    {app.appId} · v{app.latestVersion}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Overview & Telemetry Cards */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
              <Rocket className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-display font-bold truncate">
                {activeApp.appName} · Update Manager
              </h2>
              <p className="text-xs text-[#8696A0]">
                Firebase-centralized releases, min-version enforcement, scheduled rollouts, and topic push alerts.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingStats}
              onClick={() => void refreshPushStats()}
              className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
              <span>Refresh Stats</span>
            </button>

            <button
              type="button"
              disabled={update.isChecking}
              onClick={() => void update.checkForUpdates()}
              className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#25D366] flex items-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${update.isChecking ? 'animate-spin' : ''}`} />
              <span>{update.isChecking ? 'Checking...' : 'Check Server Build'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 min-w-0">
            <p className="text-[11px] text-[#8696A0] uppercase tracking-wider font-semibold">
              {activeApp.appId === PRIMARY_APP_ID ? 'Live Client Version' : 'Configured Current'}
            </p>
            <p className="text-lg font-display font-bold text-[#E9EDEF] mt-1">
              v{activeApp.appId === PRIMARY_APP_ID ? APP_VERSION : activeApp.currentVersion}
            </p>
            <p className="text-[11px] font-mono text-[#25D366] truncate mt-0.5">
              Min required: v{activeApp.minRequiredVersion || '1.0.0'}
            </p>
          </div>

          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 min-w-0">
            <p className="text-[11px] text-[#8696A0] uppercase tracking-wider font-semibold">
              Latest Released Version
            </p>
            <p className="text-lg font-display font-bold text-[#E9EDEF] mt-1">
              v{latestReleasedVer}
            </p>
            <p
              className={`text-[11px] font-medium truncate mt-0.5 ${
                hasPendingReleaseDiff || update.updateAvailable
                  ? 'text-amber-400'
                  : 'text-[#8696A0]'
              }`}
            >
              {hasPendingReleaseDiff
                ? 'Update pending on older clients'
                : update.updateAvailable
                  ? 'New build detected'
                  : 'Synced with current'}
            </p>
          </div>

          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 min-w-0">
            <p className="text-[11px] text-[#8696A0] uppercase tracking-wider font-semibold flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Registered Users</span>
            </p>
            <p className="text-lg font-display font-bold text-[#E9EDEF] mt-1">
              {totalRegisteredUsers.toLocaleString()}
            </p>
            <p className="text-[11px] text-[#8696A0] truncate mt-0.5">
              {pushStats
                ? `${pushStats.registeredPushUsers} push user(s) · ${pushStats.registeredPushDevices} device(s)`
                : 'Loading push devices...'}
            </p>
          </div>

          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 min-w-0">
            <p className="text-[11px] text-[#8696A0] uppercase tracking-wider font-semibold">
              Push Delivery Stats
            </p>
            <p className="text-lg font-display font-bold text-[#E9EDEF] mt-1">
              {(pushStats?.totalDeliveredDevices ?? 0).toLocaleString()} sent
            </p>
            <p className="text-[11px] text-[#8696A0] truncate mt-0.5">
              Topic: {activeApp.fcmTopic}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono text-[#8696A0] break-all">
            Build ID: <strong className="text-[#E9EDEF]">{APP_SHORT_BUILD_ID}</strong> ({APP_BUILD_ID}) · Built{' '}
            {new Date(APP_BUILT_AT).toLocaleString()}
          </span>
          <span className="flex items-center gap-2 text-[#25D366] font-medium">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{update.checkResultMessage || swLabel}</span>
          </span>
        </div>

        {update.updateAvailable && activeApp.appId === PRIMARY_APP_ID && (
          <div className="rounded-xl bg-[#25D366]/10 border border-[#25D366]/35 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#25D366] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>Update Ready on This Client (v{update.latestVersion})</span>
              </p>
              <p className="text-xs text-[#E9EDEF]/85 mt-0.5">
                Tap Update Now to clear outdated static caches and load the latest release without signing out.
              </p>
            </div>
            <button
              type="button"
              disabled={update.isUpdating}
              onClick={() => void update.applyUpdate()}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-60"
            >
              {update.isUpdating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{update.isUpdating ? 'Updating...' : 'Update Now'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Android Signed APK Release Manager */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-display font-bold truncate">
                Android Signed APK Release Manager
              </h3>
              <p className="text-xs text-[#8696A0]">
                Direct .apk package hosting, SHA-256 verification, and signed release URL settings synced with Download Center.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                apkLiveStatus?.available
                  ? 'bg-[#25D366]/15 text-[#25D366]'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {apkLiveStatus?.available
                ? `Ready · ${apkLiveStatus.source === 'local_file' ? formatApkFileSize(apkLiveStatus.fileSizeBytes) : 'External HTTPS APK'}`
                : 'No Binary Hosted Yet'}
            </span>
            <button
              type="button"
              disabled={checkingApk}
              onClick={() => void refreshApkStatus()}
              className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingApk ? 'animate-spin' : ''}`} />
              <span>Probe /api/apk/status</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1">APK Version Name</label>
            <input
              type="text"
              value={apkCfg.versionName}
              onChange={(e) => setApkCfg((prev) => ({ ...prev, versionName: e.target.value }))}
              placeholder="2.27.0"
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1">APK Version Code</label>
            <input
              type="number"
              value={apkCfg.versionCode}
              onChange={(e) =>
                setApkCfg((prev) => ({ ...prev, versionCode: Number(e.target.value || 1) }))
              }
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1">Min Android SDK</label>
            <input
              type="number"
              min={21}
              max={36}
              value={apkCfg.minAndroidSdk}
              onChange={(e) =>
                setApkCfg((prev) => ({ ...prev, minAndroidSdk: Number(e.target.value || 26) }))
              }
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1">
              External Signed APK HTTPS URL (Optional if using public/downloads/*.apk)
            </label>
            <input
              type="url"
              value={apkCfg.externalApkUrl}
              onChange={(e) => setApkCfg((prev) => ({ ...prev, externalApkUrl: e.target.value }))}
              placeholder="https://github.com/your-org/app/releases/download/v2.27.0/chat-with-friend.apk"
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1">
              SHA-256 Release Checksum (64 hex chars)
            </label>
            <input
              type="text"
              maxLength={64}
              value={apkCfg.sha256}
              onChange={(e) => setApkCfg((prev) => ({ ...prev, sha256: e.target.value }))}
              placeholder="Auto-computed for local APK or paste SHA-256 from CI"
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#8696A0] mb-1">
            APK Release Notes
          </label>
          <textarea
            rows={2}
            value={apkCfg.releaseNotes}
            onChange={(e) => setApkCfg((prev) => ({ ...prev, releaseNotes: e.target.value }))}
            placeholder="Signed release highlights shown inside Download & Install APK dialog..."
            className="w-full p-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] resize-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={apkCfg.enabled}
                onChange={(e) => setApkCfg((prev) => ({ ...prev, enabled: e.target.checked }))}
                className="accent-[#25D366]"
              />
              <span className="text-[#E9EDEF]">Enable Direct APK Download</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={apkCfg.signingVerified}
                onChange={(e) =>
                  setApkCfg((prev) => ({ ...prev, signingVerified: e.target.checked }))
                }
                className="accent-[#25D366]"
              />
              <span className="text-[#E9EDEF]">Mark Release Signature Verified</span>
            </label>
          </div>

          <button
            type="button"
            disabled={savingApk}
            onClick={() => void handleSaveApkReleaseConfig()}
            className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] flex items-center gap-1.5 disabled:opacity-60"
          >
            {savingApk ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{savingApk ? 'Saving APK Config...' : 'Save APK Release'}</span>
          </button>
        </div>

        <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3 text-[11px] font-mono text-[#8696A0]">
          Build &amp; sign command: <span className="text-[#25D366]">./scripts/build-signed-apk.sh</span> or trigger GitHub Actions <span className="text-[#E9EDEF]">.github/workflows/build-signed-apk.yml</span>
        </div>
      </div>

      {/* Publish / Schedule Release Form */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-display font-bold flex items-center gap-2">
              <span>
                {editingReleaseId ? 'Edit Draft / Scheduled Release' : 'Release Configuration & Push Broadcast'}
              </span>
              {editingReleaseId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingReleaseId(null);
                    setScheduleDateTime('');
                  }}
                  className="px-2 py-0.5 rounded-lg bg-[#202C33] text-[11px] font-medium text-[#8696A0] hover:text-[#E9EDEF]"
                >
                  Cancel Edit
                </button>
              )}
            </h3>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Publish immediately, save a draft, or schedule a release for {activeApp.appName}. Enforces mandatory dialog if user version is below Min Required Version.
            </p>
          </div>
          {maintenanceMode && (
            <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-[11px] font-semibold text-amber-300 flex items-center gap-1">
              <Wrench className="w-3 h-3" />
              <span>Maintenance Mode Active</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
              Latest Version *
            </label>
            <input
              type="text"
              maxLength={40}
              value={versionInput}
              onChange={(e) => setVersionInput(e.target.value)}
              placeholder="e.g. 2.28.0"
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
              Min Required Version
            </label>
            <input
              type="text"
              maxLength={40}
              value={minRequiredVersionInput}
              onChange={(e) => setMinRequiredVersionInput(e.target.value)}
              placeholder="e.g. 2.25.0"
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
              Update Title *
            </label>
            <input
              type="text"
              maxLength={120}
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder="e.g. Security & UI Upgrade"
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" />
              <span>Release Date</span>
            </label>
            <input
              type="date"
              value={releaseDate}
              onChange={(e) => setReleaseDate(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5 flex items-center gap-1">
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Update URL (Store / APK / Web)</span>
            </label>
            <input
              type="url"
              maxLength={500}
              value={updateUrlInput}
              onChange={(e) => setUpdateUrlInput(e.target.value)}
              placeholder="Optional: https://play.google.com/..."
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
              FCM / Push Topic
            </label>
            <input
              type="text"
              maxLength={100}
              value={fcmTopicInput}
              onChange={(e) => setFcmTopicInput(e.target.value)}
              placeholder="app_updates_cwf_web_pwa"
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              <span>Schedule Future Rollout (Optional)</span>
            </label>
            <input
              type="datetime-local"
              value={scheduleDateTime}
              onChange={(e) => setScheduleDateTime(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
            Update Description (Shown in Push Notification &amp; Update Popup)
          </label>
          <textarea
            rows={2}
            maxLength={400}
            value={descriptionInput}
            onChange={(e) => setDescriptionInput(e.target.value)}
            placeholder="Brief summary shown directly in user push notifications and popup..."
            className="w-full p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] resize-none focus:outline-none focus:border-[#25D366]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
            Release Notes (Detailed Changelog in Update History &amp; Force Update Screen)
          </label>
          <textarea
            rows={3}
            maxLength={1000}
            value={releaseNotes}
            onChange={(e) => setReleaseNotes(e.target.value)}
            placeholder={'• Faster message delivery\n• Improved PWA offline caching\n• Bug fixes and UI polish'}
            className="w-full p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] resize-none focus:outline-none focus:border-[#25D366]"
          />
        </div>

        {/* Rollout Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#E9EDEF] flex items-center gap-1.5">
                <Bell className="w-4 h-4 text-[#25D366] shrink-0" />
                <span>Update Notifications</span>
              </p>
              <p className="text-xs text-[#8696A0] mt-0.5">
                Automatically push notification to topic devices when publishing.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={notificationsEnabled}
              onClick={() => setNotificationsEnabled((prev) => !prev)}
              className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${
                notificationsEnabled ? 'bg-[#25D366]' : 'bg-[#2A3942]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                  notificationsEnabled ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#E9EDEF] flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Force Update (Mandatory Modal)</span>
              </p>
              <p className="text-xs text-[#8696A0] mt-0.5">
                Non-dismissible popup blocking outdated versions until updated.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={mandatory}
              onClick={() => setMandatory((prev) => !prev)}
              className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${
                mandatory ? 'bg-amber-400' : 'bg-[#2A3942]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                  mandatory ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#E9EDEF] flex items-center gap-1.5">
                <Wrench className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Maintenance Mode</span>
              </p>
              <p className="text-xs text-[#8696A0] mt-0.5">
                Show the system maintenance notice across user workspaces.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={maintenanceMode}
              onClick={() => setMaintenanceMode((prev) => !prev)}
              className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${
                maintenanceMode ? 'bg-amber-500' : 'bg-[#2A3942]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                  maintenanceMode ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#E9EDEF]">Auto-Apply on Idle</p>
              <p className="text-xs text-[#8696A0] mt-0.5">
                Auto-reload after countdown when user is idle (paused during calls).
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoApplyWhenIdle}
              onClick={() => setAutoApplyWhenIdle((prev) => !prev)}
              className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${
                autoApplyWhenIdle ? 'bg-[#25D366]' : 'bg-[#2A3942]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                  autoApplyWhenIdle ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#222E35]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={purgingCache}
              onClick={() => void handlePurgeStaticCaches()}
              className="px-3.5 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] disabled:opacity-50"
            >
              {purgingCache ? 'Clearing Caches...' : 'Clear Static Caches'}
            </button>

            <button
              type="button"
              disabled={testingPush}
              onClick={() => void handleSendTestNotification()}
              className="px-3.5 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#25D366] flex items-center gap-1.5 disabled:opacity-50"
            >
              {testingPush ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>{testingPush ? 'Sending Test...' : 'Send Test Push'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving || publishing || schedulingBusy}
              onClick={() => void handleSaveSettingsOnly()}
              className="px-3.5 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5 text-[#25D366]" />
              )}
              <span>{saving ? 'Saving...' : 'Save Policy'}</span>
            </button>

            <button
              type="button"
              disabled={saving || publishing || schedulingBusy}
              onClick={() => void handleSaveDraftOrSchedule('draft')}
              className="px-3.5 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5 text-[#8696A0]" />
              <span>Save Draft</span>
            </button>

            <button
              type="button"
              disabled={saving || publishing || schedulingBusy || !scheduleDateTime}
              onClick={() => void handleSaveDraftOrSchedule('scheduled')}
              className="px-3.5 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-semibold text-amber-300 flex items-center gap-1.5 disabled:opacity-45"
            >
              {schedulingBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Clock className="w-3.5 h-3.5" />
              )}
              <span>Schedule</span>
            </button>

            <button
              type="button"
              disabled={saving || publishing || schedulingBusy}
              onClick={() => void handlePublishUpdate()}
              className="px-4 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] flex items-center gap-1.5 disabled:opacity-50"
            >
              {publishing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Radio className="w-3.5 h-3.5" />
              )}
              <span>{publishing ? 'Publishing...' : 'Publish Now'}</span>
            </button>
          </div>
        </div>

        {toast && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 border ${
              toast.kind === 'error'
                ? 'bg-rose-500/10 border-rose-500/35 text-rose-300'
                : 'bg-[#25D366]/10 border-[#25D366]/35 text-[#25D366]'
            }`}
          >
            {toast.kind === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <Check className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        )}
      </div>

      {/* Scheduled & Draft Releases Queue */}
      {queuedReleases.length > 0 && (
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-400" />
              <h3 className="text-base font-display font-bold">
                Draft &amp; Scheduled Releases ({queuedReleases.length})
              </h3>
            </div>
          </div>
          <div className="space-y-2.5">
            {queuedReleases.map((rel) => {
              const busy = busyReleaseId === rel.id;
              return (
                <div
                  key={rel.id}
                  className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          rel.status === 'scheduled'
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                            : 'bg-[#202C33] text-[#8696A0]'
                        }`}
                      >
                        {rel.status}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 text-[11px] font-mono font-bold text-[#25D366]">
                        v{rel.version}
                      </span>
                      <span className="text-sm font-bold text-[#E9EDEF] truncate">{rel.title}</span>
                    </div>
                    {rel.status === 'scheduled' && rel.scheduledAtMs ? (
                      <p className="text-[11px] text-amber-300">
                        Scheduled for {new Date(rel.scheduledAtMs).toLocaleString()}
                      </p>
                    ) : (
                      <p className="text-[11px] text-[#8696A0]">Saved as draft</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleLoadQueuedReleaseIntoEditor(rel)}
                      className="px-3 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-medium text-[#E9EDEF]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCancelQueuedRelease(rel)}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-xs font-medium text-rose-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePublishQueuedReleaseNow(rel)}
                      className="px-3.5 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] flex items-center gap-1"
                    >
                      {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Radio className="w-3 h-3" />}
                      <span>Publish Now</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Per-App Update Release History */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#25D366]" />
            <h3 className="text-base font-display font-bold">
              {activeApp.appName} Release History
            </h3>
          </div>
          <span className="text-xs text-[#8696A0]">{historyReleases.length} release(s)</span>
        </div>

        {historyReleases.length === 0 ? (
          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
            No published releases yet for {activeApp.appName}. Use &ldquo;Publish Now&rdquo; above to create the first release record and broadcast notifications.
          </div>
        ) : (
          <div className="space-y-3">
            {historyReleases.map((rel) => (
              <div
                key={rel.id}
                className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 border border-[#25D366]/30 text-[11px] font-mono font-bold text-[#25D366]">
                      v{rel.version}
                    </span>
                    <span className="text-sm font-bold text-[#E9EDEF] truncate">
                      {rel.title}
                    </span>
                    {rel.status === 'cancelled' && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 text-[10px] font-semibold">
                        Cancelled
                      </span>
                    )}
                    {rel.forceUpdate && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px] font-semibold">
                        Force Update
                      </span>
                    )}
                    {rel.minRequiredVersion && rel.minRequiredVersion !== '1.0.0' && (
                      <span className="px-2 py-0.5 rounded-full bg-[#202C33] text-[#E9EDEF] text-[10px] font-mono">
                        Min v{rel.minRequiredVersion}
                      </span>
                    )}
                    {rel.maintenanceMode && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 text-[10px] font-semibold">
                        Maintenance
                      </span>
                    )}
                    {!rel.notificationsEnabled && (
                      <span className="px-2 py-0.5 rounded-full bg-[#202C33] text-[#8696A0] text-[10px] font-semibold">
                        Silent Release
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-[#8696A0] shrink-0">
                    {rel.releaseDate} · {new Date(rel.publishedAtMs).toLocaleString()}
                  </span>
                </div>

                {rel.description && (
                  <p className="text-xs text-[#E9EDEF]/85 break-words">{rel.description}</p>
                )}
                {rel.releaseNotes && (
                  <p className="text-xs text-[#8696A0] whitespace-pre-line break-words">
                    {rel.releaseNotes}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-4 pt-1.5 border-t border-[#222E35] text-[11px] text-[#8696A0]">
                  <span>
                    Users notified: <strong className="text-[#E9EDEF]">{rel.targetedUsers}</strong>
                  </span>
                  <span>
                    Delivered devices:{' '}
                    <strong className="text-[#25D366]">{rel.deliveredDevices}</strong> /{' '}
                    {rel.targetedDevices}
                  </span>
                  {rel.failedDevices > 0 && (
                    <span>
                      Failed: <strong className="text-rose-400">{rel.failedDevices}</strong>
                    </span>
                  )}
                  {rel.skippedDuplicates > 0 && (
                    <span>
                      Duplicates prevented:{' '}
                      <strong className="text-[#E9EDEF]">{rel.skippedDuplicates}</strong>
                    </span>
                  )}
                  {rel.publishedByEmail && (
                    <span className="ml-auto truncate">By {rel.publishedByEmail}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Managed App Modal */}
      {appModalOpen && (
        <div
          onClick={() => !savingApp && setAppModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => void handleSaveManagedAppForm(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-3xl bg-[#111B21] border border-[#2A3942] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-[#E9EDEF]">
                {editingAppMode === 'create' ? 'Add Managed Application' : `Edit ${activeApp.appName}`}
              </h3>
              <button
                type="button"
                disabled={savingApp}
                onClick={() => setAppModalOpen(false)}
                className="p-1.5 rounded-full text-[#8696A0] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">
                  Unique App ID *
                </label>
                <input
                  type="text"
                  required
                  disabled={editingAppMode === 'edit'}
                  value={appFormId}
                  onChange={(e) => setAppFormId(e.target.value)}
                  placeholder="e.g. cwf_android_app"
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">
                  App Name *
                </label>
                <input
                  type="text"
                  required
                  value={appFormName}
                  onChange={(e) => setAppFormName(e.target.value)}
                  placeholder="NEXUS CHAT PRO Android"
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">
                  Platform
                </label>
                <select
                  value={appFormPlatform}
                  onChange={(e) => setAppFormPlatform(e.target.value as ManagedAppRecord['platform'])}
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="web_pwa">Web / PWA</option>
                  <option value="android">Android</option>
                  <option value="ios">iOS</option>
                  <option value="desktop">Desktop</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">
                  Package / Bundle ID
                </label>
                <input
                  type="text"
                  value={appFormPackageId}
                  onChange={(e) => setAppFormPackageId(e.target.value)}
                  placeholder="app.chatwithfriend.android"
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">
                  Current Version
                </label>
                <input
                  type="text"
                  value={appFormCurrentVer}
                  onChange={(e) => setAppFormCurrentVer(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">
                  Latest Version
                </label>
                <input
                  type="text"
                  value={appFormLatestVer}
                  onChange={(e) => setAppFormLatestVer(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">
                  Min Required Version
                </label>
                <input
                  type="text"
                  value={appFormMinVer}
                  onChange={(e) => setAppFormMinVer(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">
                  FCM / Push Topic
                </label>
                <input
                  type="text"
                  value={appFormFcmTopic}
                  onChange={(e) => setAppFormFcmTopic(e.target.value)}
                  placeholder="app_updates_android"
                  className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1">
                Update Store / Download URL
              </label>
              <input
                type="url"
                value={appFormUpdateUrl}
                onChange={(e) => setAppFormUpdateUrl(e.target.value)}
                placeholder="https://play.google.com/store/apps/details?id=..."
                className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#222E35]">
              {editingAppMode === 'edit' && activeApp.appId !== PRIMARY_APP_ID ? (
                <button
                  type="button"
                  disabled={savingApp}
                  onClick={() => {
                    setAppModalOpen(false);
                    void handleDeleteApp(activeApp);
                  }}
                  className="px-3 py-2 rounded-xl bg-rose-500/15 text-rose-300 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete App</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingApp}
                  onClick={() => setAppModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingApp}
                  className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold flex items-center gap-1.5"
                >
                  {savingApp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save App</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
