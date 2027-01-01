import type { SystemConfig } from '../types';

export const DEFAULT_MAINTENANCE_TITLE = 'App Temporarily Closed for Maintenance';

export const DEFAULT_MAINTENANCE_MESSAGE =
  'The Admin is performing some important work on the app, so the app is temporarily closed. You will be notified once the app is back online. Thank you.';

export const MAINT_SEEN_COMPLETED_KEY = 'nx_maint_seen_completed_at';
export const MAINT_JUST_RESTARTED_KEY = 'nx_maint_just_restarted_flag';

export interface MaintenanceCountdownParts {
  days: string;
  hours: string;
  minutes: string;
  seconds: string;
  daysNum: number;
  totalSeconds: number;
  expired: boolean;
}

export function isMaintenanceTimerExpired(
  config: Partial<SystemConfig>,
  nowMs: number = Date.now()
): boolean {
  if (!config.maintenanceTimerEnabled) return false;
  if (config.maintenanceAutoResume === false) return false;
  const end = Number(config.maintenanceEndTimeMs || 0);
  return end > 0 && nowMs >= end;
}

export function isMaintenanceEffectivelyActive(
  config: Partial<SystemConfig>,
  nowMs: number = Date.now()
): boolean {
  if (!config.maintenanceMode) return false;
  if (isMaintenanceTimerExpired(config, nowMs)) return false;
  return true;
}

export function formatCountdownParts(remainingMs: number): MaintenanceCountdownParts {
  const clamped = Math.max(0, remainingMs);
  const totalSeconds = Math.ceil(clamped / 1000);
  const daysNum = Math.floor(totalSeconds / 86400);
  const hoursNum = Math.floor((totalSeconds % 86400) / 3600);
  const minutesNum = Math.floor((totalSeconds % 3600) / 60);
  const secondsNum = totalSeconds % 60;
  return {
    days: String(daysNum).padStart(2, '0'),
    hours: String(hoursNum).padStart(2, '0'),
    minutes: String(minutesNum).padStart(2, '0'),
    seconds: String(secondsNum).padStart(2, '0'),
    daysNum,
    totalSeconds,
    expired: remainingMs <= 0,
  };
}

export function formatCountdownCompact(remainingMs: number): string {
  const p = formatCountdownParts(remainingMs);
  if (p.daysNum > 0) return `${p.days}d ${p.hours}h ${p.minutes}m ${p.seconds}s`;
  return `${p.hours}:${p.minutes}:${p.seconds}`;
}

export function diffSystemConfigChanges(
  prev: SystemConfig,
  next: SystemConfig
): string[] {
  const labels: string[] = [];
  const push = (label: string) => {
    const clean = label.trim().slice(0, 120);
    if (clean && !labels.includes(clean)) labels.push(clean);
  };

  if ((prev.appName || '') !== (next.appName || '')) {
    push(`App Name updated to "${next.appName}"`);
  }
  if ((prev.emailSenderName || '') !== (next.emailSenderName || '')) {
    push(`Email Sender Name updated`);
  }
  if (Boolean(prev.allowNewRegistrations) !== Boolean(next.allowNewRegistrations)) {
    push(`New User Registrations: ${next.allowNewRegistrations ? 'Enabled' : 'Disabled'}`);
  }
  if ((prev.enableDiscoverTab ?? true) !== (next.enableDiscoverTab ?? true)) {
    push(`Discover Tab: ${next.enableDiscoverTab ? 'Enabled' : 'Hidden'}`);
  }
  if (Boolean(prev.enableTikTokTab) !== Boolean(next.enableTikTokTab)) {
    push(`Reels / Video Tab: ${next.enableTikTokTab ? 'Enabled' : 'Hidden'}`);
  }
  if (Boolean(prev.enableCommunitiesTab) !== Boolean(next.enableCommunitiesTab)) {
    push(`Communities Tab: ${next.enableCommunitiesTab ? 'Enabled' : 'Hidden'}`);
  }
  if (Number(prev.maxUploadSizeMb || 0) !== Number(next.maxUploadSizeMb || 0)) {
    push(`Max Upload Size set to ${next.maxUploadSizeMb} MB`);
  }
  if (Number(prev.messageRetentionDays || 0) !== Number(next.messageRetentionDays || 0)) {
    push(`Message Retention set to ${next.messageRetentionDays} days`);
  }
  if ((prev.requireEmailVerification ?? true) !== (next.requireEmailVerification ?? true)) {
    push(`Email Verification: ${next.requireEmailVerification ? 'Required' : 'Optional'}`);
  }
  if (Number(prev.passwordMinLength || 6) !== Number(next.passwordMinLength || 6)) {
    push(`Minimum Password Length set to ${next.passwordMinLength}`);
  }
  if (Number(prev.adminSessionTimeoutMin || 60) !== Number(next.adminSessionTimeoutMin || 60)) {
    push('Admin Session Timeout updated');
  }
  if (
    (prev.turnServers || '') !== (next.turnServers || '') ||
    (prev.turnUsername || '') !== (next.turnUsername || '') ||
    (prev.turnCredential || '') !== (next.turnCredential || '')
  ) {
    push('Voice/Video Call Server (TURN) updated');
  }
  if (
    (prev.bgMusicUrl || '') !== (next.bgMusicUrl || '') ||
    Boolean(prev.bgMusicAutoPlay) !== Boolean(next.bgMusicAutoPlay) ||
    Number(prev.bgMusicVolume ?? 0.4) !== Number(next.bgMusicVolume ?? 0.4)
  ) {
    push('Background Music settings updated');
  }
  if (
    Boolean(prev.welcomeVoiceEnabled) !== Boolean(next.welcomeVoiceEnabled) ||
    (prev.welcomeVoiceMode || 'tts') !== (next.welcomeVoiceMode || 'tts') ||
    (prev.welcomeVoiceText || '') !== (next.welcomeVoiceText || '') ||
    (prev.welcomeVoiceUrl || '') !== (next.welcomeVoiceUrl || '') ||
    (prev.welcomeVoiceLang || 'en-US') !== (next.welcomeVoiceLang || 'en-US')
  ) {
    push('Welcome Voice settings updated');
  }
  if (JSON.stringify(prev.splashConfig || {}) !== JSON.stringify(next.splashConfig || {})) {
    push('Splash Screen design updated');
  }
  if (
    (prev.appUpdateConfig?.releaseVersion || '') !== (next.appUpdateConfig?.releaseVersion || '') ||
    (prev.appUpdateConfig?.latestTitle || '') !== (next.appUpdateConfig?.latestTitle || '') ||
    (prev.appUpdateConfig?.releaseNotes || '') !== (next.appUpdateConfig?.releaseNotes || '') ||
    Boolean(prev.appUpdateConfig?.mandatory) !== Boolean(next.appUpdateConfig?.mandatory)
  ) {
    const v = next.appUpdateConfig?.releaseVersion?.trim();
    push(v ? `App Update v${v} settings updated` : 'App Update settings updated');
  }
  if ((prev.publicBackendUrl || '') !== (next.publicBackendUrl || '')) {
    push('Backend API endpoint updated');
  }

  return labels;
}

export function mergeMaintenanceChanges(
  existing: string[] | undefined,
  additions: string[]
): string[] {
  const out: string[] = [];
  for (const raw of [...(existing || []), ...additions]) {
    const clean = String(raw || '').trim().slice(0, 120);
    if (clean && !out.includes(clean)) out.push(clean);
    if (out.length >= 25) break;
  }
  return out;
}

export function buildMaintenanceCompleteMessage(changes: string[]): string {
  const clean = (changes || []).map((c) => c.trim()).filter(Boolean);
  if (clean.length === 0) {
    return 'Maintenance is complete and the app is back online! Thank you for your patience.';
  }
  const bulletList = clean.slice(0, 10).map((item) => `• ${item}`).join('\n');
  const moreCount = clean.length - 10;
  return `Maintenance is complete and the app is back online!\n\nUpdated settings:\n${bulletList}${
    moreCount > 0 ? `\n• +${moreCount} more updates` : ''
  }`;
}

export function toDatetimeLocalValue(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
