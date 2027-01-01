import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { apiFetch, parseApiJson } from './apiClient';
import {
  BadgeLifecycleStatus,
  EvaluatedFeatureEntitlement,
  FeatureAccessPolicy,
  ManualPaymentRequestRecord,
  PaymentAuditLogRecord,
  PlanBillingCycle,
  PlanPaymentGlobalConfig,
  PlanPaymentMethod,
  PlanTierConfig,
  SubscriptionDurationKey,
  SubscriptionPlanId,
  UserSubscriptionRecord,
} from '../types';

export interface AiQuotaStatus {
  uid: string;
  dayKey: string;
  monthKey: string;
  textToday: number;
  textThisMonth: number;
  imageToday: number;
  updatedAtMs: number;
}

export interface BillingStatusResponse {
  ok: boolean;
  nowMs: number;
  subscription: UserSubscriptionRecord;
  quota: AiQuotaStatus;
  activePlanTier: PlanTierConfig;
  enabledFeatureKeys: string[];
  accessPolicies?: Record<string, FeatureAccessPolicy>;
  entitlements?: Record<string, EvaluatedFeatureEntitlement>;
  effectiveBadge?: { status: BadgeLifecycleStatus; active: boolean; expiresAtMs: number };
  expiringSoon: boolean;
  msRemaining: number;
  config: PlanPaymentGlobalConfig;
  requests: ManualPaymentRequestRecord[];
}

export interface PublicPlanBadgeEntry {
  planId: SubscriptionPlanId;
  planName?: string;
  vipBadge: boolean;
  blueVerified: boolean;
  badgeStatus?: BadgeLifecycleStatus;
  badgeExpiresAtMs?: number;
  expiresAtMs?: number;
}

export interface AdminBillingOverviewResponse {
  ok: boolean;
  nowMs?: number;
  config: PlanPaymentGlobalConfig;
  requests: ManualPaymentRequestRecord[];
  subscriptions: UserSubscriptionRecord[];
  auditLogs: PaymentAuditLogRecord[];
  syncWarning?: string;
  summary: {
    pendingCount: number;
    approvedCount: number;
    rejectedCount: number;
    approvedTotalBdt: number;
    bkashApprovedBdt: number;
    nagadApprovedBdt: number;
    customApprovedBdt?: number;
    methodBreakdown?: Record<string, number>;
    planRevenueBreakdown?: Record<string, number>;
    expiredUsersCount?: number;
    revokedUsersCount?: number;
    blueBadgeUsersCount?: number;
    paidUsersCount: number;
    vipUsersCount: number;
    premiumUsersCount?: number;
    freeUsersCount?: number;
    activeSubscriptionsCount?: number;
    blueVerifiedUsersCount?: number;
    totalVerifiedUsers?: number;
    activeBlueBadges?: number;
    expiredBlueBadges?: number;
    suspendedBadges?: number;
    revokedBadges?: number;
    pendingBadgeApps?: number;
    newlyVerifiedCount?: number;
  };
}

export const DURATION_PRESETS: Array<{
  key: SubscriptionDurationKey;
  days: number;
  label: string;
  shortLabel: string;
  badge?: string;
}> = [
  { key: '7d', days: 7, label: '7 Days', shortLabel: '7d' },
  { key: '15d', days: 15, label: '15 Days', shortLabel: '15d' },
  { key: '30d', days: 30, label: '30 Days', shortLabel: '30d', badge: 'Popular' },
  { key: '90d', days: 90, label: '90 Days', shortLabel: '90d', badge: 'Save 8%' },
  { key: '180d', days: 180, label: '180 Days', shortLabel: '180d', badge: 'Save 15%' },
  { key: '365d', days: 365, label: '365 Days', shortLabel: '1y', badge: 'Best Value' },
  { key: 'custom', days: 0, label: 'Custom Duration', shortLabel: 'Custom' },
];

export function resolveDurationPriceAndDays(
  planCfg: PlanTierConfig | undefined,
  globalCfg: PlanPaymentGlobalConfig | undefined,
  durationKey: SubscriptionDurationKey,
  customDays?: number
): { priceBdt: number; days: number; cycle: PlanBillingCycle; perDayBdt: number } {
  if (!planCfg || planCfg.id === 'free') {
    return { priceBdt: 0, days: 0, cycle: 'monthly', perDayBdt: 0 };
  }
  const baseMonthly = Math.max(1, planCfg.monthlyPriceBdt || 199);
  const dailyRate = baseMonthly / Math.max(1, planCfg.monthlyDurationDays || 30);
  const overrides = planCfg.durationPricesBdt || {};

  if (durationKey === 'custom') {
    const minD = globalCfg?.customDurationMinDays ?? 3;
    const maxD = globalCfg?.customDurationMaxDays ?? 730;
    const raw = Number(customDays || planCfg.customDurationDays || 15);
    const days = Math.max(minD, Math.min(maxD, Math.round(raw)));
    const priceBdt =
      typeof overrides.custom === 'number' && overrides.custom > 0 && !customDays
        ? overrides.custom
        : days === planCfg.customDurationDays && planCfg.customPriceBdt > 0
          ? planCfg.customPriceBdt
          : Math.max(1, Math.round(dailyRate * days));
    return { priceBdt, days, cycle: 'custom', perDayBdt: Math.round((priceBdt / Math.max(1, days)) * 10) / 10 };
  }

  const presetDays =
    durationKey === '7d'
      ? 7
      : durationKey === '15d'
        ? 15
        : durationKey === '30d'
          ? 30
          : durationKey === '90d'
            ? 90
            : durationKey === '180d'
              ? 180
              : 365;
  const override = overrides[durationKey];
  const priceBdt =
    typeof override === 'number' && override > 0
      ? override
      : durationKey === '30d'
        ? planCfg.monthlyPriceBdt
        : durationKey === '365d'
          ? planCfg.yearlyPriceBdt
          : durationKey === '90d'
            ? Math.round(dailyRate * 90 * 0.92)
            : durationKey === '180d'
              ? Math.round(dailyRate * 180 * 0.85)
              : Math.max(1, Math.round(dailyRate * presetDays));
  const cycle: PlanBillingCycle =
    durationKey === '365d' ? 'yearly' : durationKey === '30d' ? 'monthly' : 'custom';
  return { priceBdt, days: presetDays, cycle, perDayBdt: Math.round((priceBdt / presetDays) * 10) / 10 };
}

export function downloadSubscriptionReceipt(
  req: ManualPaymentRequestRecord,
  planName: string
): void {
  const receiptId = req.receiptNumber || `NX-${req.id.slice(-8).toUpperCase()}`;
  const days = req.agreedDurationDays || (req.billingCycle === 'yearly' ? 365 : 30);
  const agreedPrice = req.agreedPriceBdt || req.amountBdt;
  const lines = [
    '====================================================',
    '        NEXUS CHAT PRO — SUBSCRIPTION RECEIPT       ',
    '====================================================',
    `Receipt Number  : ${receiptId}`,
    `Request ID      : ${req.id}`,
    `Status          : ${req.status.toUpperCase()}`,
    `Subscriber      : ${req.userName}${req.userHandle ? ` (${req.userHandle})` : ''}`,
    `Email           : ${req.userEmail || '—'}`,
    `Plan            : ${req.planNameSnapshot || planName}`,
    `Duration        : ${days} days (${req.durationKey || req.billingCycle})`,
    `Agreed Price    : ${formatBdt(agreedPrice)}`,
    `Amount Paid     : ${formatBdt(req.amountBdt)}`,
    `Payment Method  : ${(req.methodLabel || req.method).toUpperCase()}`,
    `Sender Number   : ${req.senderNumber}`,
    `Transaction ID  : ${req.transactionIdNorm}`,
    `Payment Date    : ${req.paymentDateStr}`,
    `Submitted At    : ${new Date(req.createdAtMs).toISOString()}`,
    ...(req.reviewedAtMs ? [`Reviewed At     : ${new Date(req.reviewedAtMs).toISOString()}`] : []),
    ...(req.rejectionReason ? [`Rejection Note  : ${req.rejectionReason}`] : []),
    '----------------------------------------------------',
    'Price changes never modify an existing agreed plan.',
    '====================================================',
  ].join('\n');

  const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nexus-subscription-receipt-${receiptId}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function formatBdt(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `৳${safe.toLocaleString('en-US')}`;
}

export function formatPlanCountdown(expiresAtMs: number, nowMs = Date.now()): string {
  if (!expiresAtMs || expiresAtMs <= 0) return 'No expiration';
  const diff = expiresAtMs - nowMs;
  if (diff <= 0) return 'Expired';
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  const mins = Math.floor((diff % 3_600_000) / 60_000);
  if (days >= 1) return `${days}d ${hours}h left`;
  if (hours >= 1) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}

export function formatPlanDate(ms: number | undefined | null): string {
  if (!ms || ms <= 0) return '—';
  try {
    return new Date(ms).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '—';
  }
}

export function isSubscriptionActive(
  sub: Pick<UserSubscriptionRecord, 'planId' | 'status' | 'expiresAtMs'> | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!sub || sub.status !== 'active') return false;
  if (!sub.planId || sub.planId === 'free') return false;
  if (sub.expiresAtMs > 0 && sub.expiresAtMs <= nowMs) return false;
  return true;
}

export function isPublicPlanBadgeActive(
  entry: PublicPlanBadgeEntry | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!entry) return false;
  if (entry.badgeStatus === 'suspended' || entry.badgeStatus === 'revoked' || entry.badgeStatus === 'expired') {
    return false;
  }
  const badgeExp = Number(entry.badgeExpiresAtMs || entry.expiresAtMs || 0);
  if (entry.badgeStatus === 'active' && entry.blueVerified) {
    return badgeExp <= 0 || badgeExp > nowMs;
  }
  if (!entry.planId || entry.planId === 'free') return false;
  if (entry.expiresAtMs && entry.expiresAtMs > 0 && entry.expiresAtMs <= nowMs) return false;
  return Boolean(entry.blueVerified !== false || entry.vipBadge);
}

export function resolvePlanDisplayLabel(
  planId: SubscriptionPlanId | undefined | null,
  customName?: string | null
): string {
  if (!planId || planId === 'free') return '';
  const cleaned = typeof customName === 'string' ? customName.trim() : '';
  const base =
    cleaned && cleaned.toLowerCase() !== 'free'
      ? cleaned
      : planId === 'vip'
        ? 'VIP'
        : planId === 'premium'
          ? 'Premium'
          : planId === 'blue_badge'
            ? 'Blue Badge'
            : String(planId).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  if (/\bplan$/i.test(base)) return base;
  return `${base} Plan`;
}

export function isSubscriptionActiveWithBlueBadge(
  sub:
    | Pick<
        UserSubscriptionRecord,
        'planId' | 'status' | 'expiresAtMs' | 'blueVerified' | 'badgeStatus' | 'badgeExpiresAtMs'
      >
    | null
    | undefined,
  nowMs = Date.now()
): boolean {
  if (!sub) return false;
  if (sub.badgeStatus === 'suspended' || sub.badgeStatus === 'revoked' || sub.badgeStatus === 'expired') {
    return false;
  }
  if (sub.badgeStatus === 'active') {
    const exp = Number(sub.badgeExpiresAtMs || 0);
    return exp <= 0 || exp > nowMs;
  }
  if (!isSubscriptionActive(sub, nowMs)) return false;
  return sub.blueVerified !== false;
}

export function notifyBillingUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexus:billing-updated'));
  }
}

export function hasPlanFeature(
  status: BillingStatusResponse | null | undefined,
  featureKey: string
): boolean {
  if (!status) return false;
  return status.enabledFeatureKeys.includes(featureKey);
}

export async function fetchBillingStatus(options?: { silent?: boolean }): Promise<BillingStatusResponse> {
  const res = await apiFetch('/api/billing/status', {
    withAuth: true,
    cache: 'no-store',
    timeoutMs: 15_000,
    silent: options?.silent,
  });
  const data = await parseApiJson<BillingStatusResponse & { error?: string }>(
    res,
    'Failed to load subscription status.'
  );
  if (!data.ok) {
    throw new Error(data.error || 'Failed to load subscription status.');
  }
  return data;
}

export async function fetchPublicPlanBadges(): Promise<Record<string, PublicPlanBadgeEntry>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {};
  }
  try {
    const res = await apiFetch('/api/billing/badges', {
      withAuth: true,
      cache: 'no-store',
      timeoutMs: 12_000,
      silent: true,
    });
    const data = await parseApiJson<{
      ok?: boolean;
      badges?: Record<string, Partial<PublicPlanBadgeEntry>>;
    }>(res, 'Unable to load plan badges.');
    if (!data.ok || !data.badges) return {};
    const out: Record<string, PublicPlanBadgeEntry> = {};
    const nowMs = Date.now();
    for (const [uid, entry] of Object.entries(data.badges)) {
      const planId = (entry?.planId || 'free') as SubscriptionPlanId;
      const expiresAtMs = typeof entry?.expiresAtMs === 'number' ? entry.expiresAtMs : 0;
      if (planId === 'free' || (expiresAtMs > 0 && expiresAtMs <= nowMs)) {
        continue;
      }
      const blueVerified =
        typeof entry?.blueVerified === 'boolean'
          ? entry.blueVerified
          : planId === 'blue_badge' || planId === 'paid' || planId === 'vip';
      out[uid] = {
        planId,
        planName:
          typeof entry?.planName === 'string' && entry.planName.trim()
            ? entry.planName.trim()
            : undefined,
        vipBadge: Boolean(entry?.vipBadge && planId === 'vip'),
        blueVerified,
        expiresAtMs,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function subscribePublicPlanBadgeForUser(
  uid: string,
  onChange: (entry: PublicPlanBadgeEntry | null) => void
): () => void {
  if (!uid) {
    onChange(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'public_plan_badges', uid),
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      const data = snap.data() as Partial<PublicPlanBadgeEntry> & {
        planId?: string;
        planName?: string;
      };
      const rawPlanId = String(data.planId || 'free').trim().toLowerCase();
      const planId: SubscriptionPlanId = rawPlanId || 'free';
      const nowMs = Date.now();
      const badgeStatus = data.badgeStatus;
      const badgeExp = Number(data.badgeExpiresAtMs || data.expiresAtMs || 0);
      const planExp = Number(data.expiresAtMs || 0);
      const badgeExplicitlyOff =
        badgeStatus === 'suspended' || badgeStatus === 'revoked' || badgeStatus === 'expired';
      const independentBadgeActive =
        !badgeExplicitlyOff &&
        badgeStatus === 'active' &&
        Boolean(data.blueVerified) &&
        (badgeExp <= 0 || badgeExp > nowMs);
      const activePlan = planId !== 'free' && (planExp <= 0 || planExp > nowMs);
      const blueVerified = independentBadgeActive || (!badgeExplicitlyOff && activePlan && data.blueVerified !== false);
      const vipBadge = activePlan && Boolean(data.vipBadge && planId === 'vip');
      if (!blueVerified && !vipBadge) {
        onChange(null);
        return;
      }
      onChange({
        planId: activePlan ? planId : 'free',
        planName:
          typeof data.planName === 'string' && data.planName.trim()
            ? data.planName.trim()
            : undefined,
        vipBadge,
        blueVerified,
        badgeStatus,
        badgeExpiresAtMs: badgeExp,
        expiresAtMs: planExp,
      });
    },
    () => {
      // Ignore transient permission errors
    }
  );
}

export async function submitManualPaymentRequest(payload: {
  planId: Exclude<SubscriptionPlanId, 'free'>;
  billingCycle: PlanBillingCycle;
  durationKey?: SubscriptionDurationKey;
  customDurationDays?: number;
  method: PlanPaymentMethod;
  senderNumber: string;
  transactionId: string;
  amountBdt: number;
  paymentDateStr: string;
  note?: string;
  userName?: string;
  userHandle?: string;
}): Promise<ManualPaymentRequestRecord> {
  const res = await apiFetch('/api/billing/manual-submit', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{
    ok?: boolean;
    request?: ManualPaymentRequestRecord;
    error?: string;
  }>(res, 'Unable to submit payment request.');
  if (!data.ok || !data.request) {
    throw new Error(data.error || 'Unable to submit payment request.');
  }
  return data.request;
}

export async function paySubscriptionWithBank(payload: {
  planId: Exclude<SubscriptionPlanId, 'free'>;
  billingCycle: PlanBillingCycle;
  walletMethod: 'bank_nxc' | 'bank_xp';
  userName?: string;
}): Promise<{
  ok: boolean;
  subscription: UserSubscriptionRecord;
  nxcCharged: number;
  xpCharged: number;
}> {
  const res = await apiFetch('/api/billing/pay-with-bank', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{
    ok?: boolean;
    subscription?: UserSubscriptionRecord;
    nxcCharged?: number;
    xpCharged?: number;
    error?: string;
  }>(res, 'Unable to pay subscription with NEXUS BANK.');
  if (!data.ok || !data.subscription) {
    throw new Error(data.error || 'Unable to pay subscription with NEXUS BANK.');
  }
  return {
    ok: true,
    subscription: data.subscription,
    nxcCharged: data.nxcCharged || 0,
    xpCharged: data.xpCharged || 0,
  };
}

export async function fetchAdminBillingOverview(): Promise<AdminBillingOverviewResponse> {
  const res = await apiFetch('/api/billing/admin/overview', {
    withAuth: true,
    cache: 'no-store',
  });
  const data = await parseApiJson<AdminBillingOverviewResponse & { error?: string }>(
    res,
    'Unable to load admin billing overview.'
  );
  if (!data.ok) {
    throw new Error(data.error || 'Unable to load admin billing overview.');
  }
  return data;
}

export async function saveAdminBillingConfig(
  config: PlanPaymentGlobalConfig
): Promise<PlanPaymentGlobalConfig> {
  const res = await apiFetch('/api/billing/admin/config', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ config }),
  });
  const data = await parseApiJson<{
    ok?: boolean;
    config?: PlanPaymentGlobalConfig;
    error?: string;
  }>(res, 'Unable to save subscription configuration.');
  if (!data.ok || !data.config) {
    throw new Error(data.error || 'Unable to save subscription configuration.');
  }
  return data.config;
}

export async function reviewManualPaymentRequest(payload: {
  requestId: string;
  decision: 'approve' | 'reject';
  rejectionReason?: string;
}): Promise<{
  request: ManualPaymentRequestRecord;
  subscription?: UserSubscriptionRecord;
}> {
  const res = await apiFetch('/api/billing/admin/review', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{
    ok?: boolean;
    request?: ManualPaymentRequestRecord;
    subscription?: UserSubscriptionRecord;
    error?: string;
  }>(res, 'Unable to review payment request.');
  if (!data.ok || !data.request) {
    throw new Error(data.error || 'Unable to review payment request.');
  }
  return { request: data.request, subscription: data.subscription };
}

export async function manageAdminUserSubscription(payload: {
  targetUid: string;
  targetEmail?: string;
  targetName?: string;
  action: 'grant' | 'extend' | 'revoke' | 'expire' | 'suspend' | 'restore';
  planId?: SubscriptionPlanId;
  durationDays?: number;
  reason?: string;
}): Promise<UserSubscriptionRecord> {
  const res = await apiFetch('/api/billing/admin/subscription', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{
    ok?: boolean;
    subscription?: UserSubscriptionRecord;
    error?: string;
  }>(res, 'Unable to update user subscription.');
  if (!data.ok || !data.subscription) {
    throw new Error(data.error || 'Unable to update user subscription.');
  }
  notifyBillingUpdated();
  return data.subscription;
}

export async function manageAdminUserBadge(payload: {
  targetUid: string;
  targetEmail?: string;
  targetName?: string;
  action: 'grant' | 'extend' | 'suspend' | 'restore' | 'revoke';
  durationDays?: number;
  reason?: string;
}): Promise<UserSubscriptionRecord> {
  const res = await apiFetch('/api/billing/admin/badge', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{
    ok?: boolean;
    subscription?: UserSubscriptionRecord;
    error?: string;
  }>(res, 'Unable to update Blue Verified Badge.');
  if (!data.ok || !data.subscription) {
    throw new Error(data.error || 'Unable to update Blue Verified Badge.');
  }
  notifyBillingUpdated();
  return data.subscription;
}

export async function saveAdminAccessPolicy(payload: {
  key?: string;
  policy?: Partial<FeatureAccessPolicy>;
  policies?: Record<string, FeatureAccessPolicy>;
}): Promise<Record<string, FeatureAccessPolicy>> {
  const res = await apiFetch('/api/billing/admin/access-policy', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{
    ok?: boolean;
    accessPolicies?: Record<string, FeatureAccessPolicy>;
    error?: string;
  }>(res, 'Unable to save access policy.');
  if (!data.ok || !data.accessPolicies) {
    throw new Error(data.error || 'Unable to save access policy.');
  }
  notifyBillingUpdated();
  return data.accessPolicies;
}

export async function sweepExpiredSubscriptions(): Promise<{
  sweptCount: number;
  expiredUids: string[];
}> {
  const res = await apiFetch('/api/billing/admin/sweep-expired', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({}),
  });
  const data = await parseApiJson<{
    ok?: boolean;
    sweptCount?: number;
    expiredUids?: string[];
    error?: string;
  }>(res, 'Unable to run auto-expiry sweep.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to run auto-expiry sweep.');
  }
  notifyBillingUpdated();
  return {
    sweptCount: data.sweptCount ?? 0,
    expiredUids: data.expiredUids || [],
  };
}


