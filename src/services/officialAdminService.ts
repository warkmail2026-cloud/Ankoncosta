import { isPrimarySuperAdminEmail } from './firebaseUserService';
import { AdminVisibilityConfig } from '../types';

export interface OfficialAdminDisplayMeta {
  enabled: boolean;
  pillText: string;
  titleText: string;
  customBadgeLabel: string;
  displayName: string;
  bio: string;
}

export function getOfficialAdminUidSet(
  cfg?: AdminVisibilityConfig | null,
  currentAuthUid?: string | null,
  currentAuthEmail?: string | null
): Set<string> {
  const uids = new Set<string>();
  if (cfg?.superAdminUid && typeof cfg.superAdminUid === 'string' && cfg.superAdminUid.trim()) {
    uids.add(cfg.superAdminUid.trim());
  }
  if (Array.isArray(cfg?.superAdminUids)) {
    for (const candidate of cfg.superAdminUids) {
      if (typeof candidate === 'string' && candidate.trim()) {
        uids.add(candidate.trim());
      }
    }
  }
  if (
    currentAuthUid &&
    currentAuthEmail &&
    isPrimarySuperAdminEmail(currentAuthEmail)
  ) {
    uids.add(currentAuthUid.trim());
  }
  return uids;
}

export function isOfficialAdminAccount(
  targetUid?: string | null,
  cfg?: AdminVisibilityConfig | null,
  currentAuthUid?: string | null,
  currentAuthEmail?: string | null
): boolean {
  const cleanTarget = String(targetUid || '').trim();
  if (!cleanTarget) return false;
  if (cfg?.officialBadgeEnabled === false) return false;
  const uidSet = getOfficialAdminUidSet(cfg, currentAuthUid, currentAuthEmail);
  return uidSet.has(cleanTarget);
}

export function getOfficialAdminDisplayMeta(
  cfg?: AdminVisibilityConfig | null
): OfficialAdminDisplayMeta {
  return {
    enabled: cfg?.officialBadgeEnabled !== false,
    pillText: 'OFFICIAL',
    titleText: (cfg?.officialTitle || '').trim() || 'OFFICIAL NEXUS ADMIN',
    customBadgeLabel: (cfg?.superAdminBadge || '').trim() || 'SUPER ADMIN',
    displayName: (cfg?.superAdminDisplayName || '').trim() || 'Super Admin',
    bio: (cfg?.superAdminBio || '').trim() || 'Official NEXUS CHAT PRO Super Administrator',
  };
}
