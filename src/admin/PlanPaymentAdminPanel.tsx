import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BadgeCheck,
  CalendarRange,
  CheckCircle2,
  Clock,
  CreditCard,
  Crown,
  Download,
  Eye,
  Filter,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  Tag,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  CustomPaymentChannelConfig,
  AdminUser,
  FeatureAccessLevel,
  FeatureAccessPolicy,
  ManualPaymentRequestRecord,
  ManualPaymentStatus,
  PlanFeatureDefinition,
  PlanPaymentGlobalConfig,
  PlanPaymentMethod,
  PlanTierConfig,
  SettingPermissionMode,
  SubscriptionDurationKey,
  SubscriptionPlanId,
} from '../types';
import {
  AdminBillingOverviewResponse,
  downloadSubscriptionReceipt,
  DURATION_PRESETS as SUB_DURATION_PRESETS,
  fetchAdminBillingOverview,
  formatBdt,
  formatPlanCountdown,
  formatPlanDate,
  isSubscriptionActiveWithBlueBadge,
  manageAdminUserBadge,
  manageAdminUserSubscription,
  reviewManualPaymentRequest,
  saveAdminAccessPolicy,
  saveAdminBillingConfig,
  sweepExpiredSubscriptions,
} from '../services/planPaymentService';
import { CLIENT_DEFAULT_ACCESS_POLICIES } from '../services/entitlementEvaluator';
import { PlanTierLogo, VerifiedBadge, VipBadge } from '../components/VerifiedBadge';
import { PaymentBrandId, PaymentMethodLogo } from '../components/checkout/PaymentMethodLogos';
import { BlueBadgePurchaseModal } from '../components/BlueBadgePurchaseModal';
import { NexusCheckoutAdminPanel } from './NexusCheckoutAdminPanel';

const VALID_BRANDS = new Set<string>([
  'stripe',
  'visa',
  'mastercard',
  'amex',
  'paypal',
  'bank_transfer',
  'bkash',
  'bkash_personal',
  'bkash_agent',
  'bkash_merchant',
  'nagad',
  'nagad_personal',
  'nagad_agent',
  'nagad_merchant',
  'rocket',
  'nexus_nxc',
  'nexus_xp',
]);

function toPaymentBrand(method: string): PaymentBrandId {
  const m = String(method || '').toLowerCase();
  if (m === 'bank_nxc') return 'nexus_nxc';
  if (m === 'bank_xp') return 'nexus_xp';
  if (VALID_BRANDS.has(m)) return m as PaymentBrandId;
  return 'bank_transfer';
}

interface PlanPaymentAdminPanelProps {
  users: AdminUser[];
  isSuperAdmin: boolean;
  onNotifyToast: (msg: string, isError?: boolean) => void;
  requireSensitiveConfirm: (label: string, run: () => Promise<void>) => void;
}

type AdminBillingTab =
  | 'plans'
  | 'pricing'
  | 'durations'
  | 'channels'
  | 'requests'
  | 'active_subs'
  | 'expired_subs'
  | 'badges'
  | 'access_control'
  | 'analytics'
  | 'features'
  | 'settings';

const DURATION_PRESETS = [7, 15, 30, 90, 180, 365] as const;

export const PlanPaymentAdminPanel: React.FC<PlanPaymentAdminPanelProps> = ({
  users,
  isSuperAdmin,
  onNotifyToast,
  requireSensitiveConfirm,
}) => {
  const [overview, setOverview] = useState<AdminBillingOverviewResponse | null>(null);
  const [draftConfig, setDraftConfig] = useState<PlanPaymentGlobalConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>('');
  const [inlineNotice, setInlineNotice] = useState<{ msg: string; isError?: boolean } | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminBillingTab>('requests');

  // Keep latest toast callback & draft state in refs so loadOverview stays identity-stable
  const onNotifyToastRef = useRef(onNotifyToast);
  useEffect(() => {
    onNotifyToastRef.current = onNotifyToast;
  }, [onNotifyToast]);

  const notifyPanel = useCallback((msg: string, isError = false) => {
    setInlineNotice({ msg, isError });
    onNotifyToastRef.current(msg, isError);
  }, []);

  // Requests Filter & Detail State
  const [statusFilter, setStatusFilter] = useState<'all' | ManualPaymentStatus>('pending');
  const [methodFilter, setMethodFilter] = useState<'all' | PlanPaymentMethod>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [selectedRequest, setSelectedRequest] = useState<ManualPaymentRequestRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);

  // Dynamic Feature Builder State
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [newFeatLabel, setNewFeatLabel] = useState('');
  const [newFeatDesc, setNewFeatDesc] = useState('');
  const [newFeatCat, setNewFeatCat] = useState<PlanFeatureDefinition['category']>('custom');
  const [newFeatPlans, setNewFeatPlans] = useState<SubscriptionPlanId[]>(['paid', 'vip']);

  // Custom Subscription Plan Builder State
  const [newPlanName, setNewPlanName] = useState('');
  const [newPlanTagline, setNewPlanTagline] = useState('');
  const [newPlanMonthlyPrice, setNewPlanMonthlyPrice] = useState('399');
  const [newPlanBadgeLabel, setNewPlanBadgeLabel] = useState('PRO');
  const [newPlanBlueVerified, setNewPlanBlueVerified] = useState(true);
  const [newPlanVipBadge, setNewPlanVipBadge] = useState(false);

  // Subscriber Management State
  const [subTargetUid, setSubTargetUid] = useState('');
  const [subGrantPlan, setSubGrantPlan] = useState<SubscriptionPlanId>('paid');
  const [subDurationDays, setSubDurationDays] = useState(30);
  const [subActionBusy, setSubActionBusy] = useState(false);
  const [subFilterMode, setSubFilterMode] = useState<
    'all' | 'blue_verified' | 'paid' | 'vip' | 'premium' | 'suspended' | 'expiring' | 'expired'
  >('all');
  const [subSearchQuery, setSubSearchQuery] = useState('');
  const [historyUid, setHistoryUid] = useState<string | null>(null);
  const [badgeActionBusyUid, setBadgeActionBusyUid] = useState<string | null>(null);
  const [policySearchQuery, setPolicySearchQuery] = useState('');
  const [policySavingKey, setPolicySavingKey] = useState<string | null>(null);
  const [draftPolicies, setDraftPolicies] = useState<Record<string, FeatureAccessPolicy>>({});

  // Custom Payment Channel Builder State
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelNumber, setNewChannelNumber] = useState('');
  const [newChannelType, setNewChannelType] = useState('Personal');
  const [newChannelTitle, setNewChannelTitle] = useState('NEXUS CHAT PRO');
  const [newChannelColor, setNewChannelColor] = useState('#1877F2');
  const [newChannelInstructions, setNewChannelInstructions] = useState(
    'Send the exact BDT amount, then submit your sender details and Transaction ID.'
  );

  const isDirty = useMemo(() => {
    if (!draftConfig || !overview?.config) return false;
    return JSON.stringify(draftConfig) !== JSON.stringify(overview.config);
  }, [draftConfig, overview?.config]);

  const isDirtyRef = useRef(false);
  useEffect(() => {
    isDirtyRef.current = isDirty;
  }, [isDirty]);

  const loadOverview = useCallback(async (opts?: { forceResetDraft?: boolean }) => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await fetchAdminBillingOverview();
      setOverview(data);
      if (opts?.forceResetDraft || !isDirtyRef.current) {
        const nextCfg = JSON.parse(JSON.stringify(data.config)) as PlanPaymentGlobalConfig;
        setDraftConfig(nextCfg);
        setDraftPolicies({
          ...CLIENT_DEFAULT_ACCESS_POLICIES,
          ...(nextCfg.accessPolicies || {}),
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load payment admin data.';
      setLoadError(message);
      notifyPanel(message, true);
    } finally {
      setLoading(false);
    }
  }, [notifyPanel]);

  useEffect(() => {
    void loadOverview({ forceResetDraft: true });
  }, [loadOverview]);

  const handleSaveConfig = (nextCfg: PlanPaymentGlobalConfig, label = 'Update Plan & Payment Configuration') => {
    requireSensitiveConfirm(label, async () => {
      setSavingConfig(true);
      try {
        const saved = await saveAdminBillingConfig(nextCfg);
        setDraftConfig(JSON.parse(JSON.stringify(saved)) as PlanPaymentGlobalConfig);
        setOverview((prev) => (prev ? { ...prev, config: saved } : prev));
        isDirtyRef.current = false;
        notifyPanel(
          nextCfg.paymentSystemEnabled !== overview?.config.paymentSystemEnabled
            ? saved.paymentSystemEnabled
              ? 'Live manual payments are now ACTIVE.'
              : 'Preparation Mode enabled. User payment submissions are paused.'
            : 'Plans & payment configuration saved to Firebase.'
        );
        await loadOverview({ forceResetDraft: true });
      } catch (err) {
        notifyPanel(err instanceof Error ? err.message : 'Failed to save configuration.', true);
      } finally {
        setSavingConfig(false);
      }
    });
  };

  const handleTogglePreparationMode = () => {
    if (!draftConfig) return;
    const nextEnabled = !draftConfig.paymentSystemEnabled;
    const cleanLen = (val: string) => val.replace(/[\s\-()]/g, '').length;
    if (nextEnabled) {
      const hasCustom = (draftConfig.customMethods || []).some(
        (m) => m.enabled && m.accountNumber.trim().length >= 4
      );
      const hasAccount =
        (draftConfig.bkash.enabled && cleanLen(draftConfig.bkash.accountNumber) >= 8) ||
        (draftConfig.nagad.enabled && cleanLen(draftConfig.nagad.accountNumber) >= 8) ||
        hasCustom;
      if (!hasAccount) {
        notifyPanel(
          'Enter at least one official bKash, Nagad, or Custom payment account in Payment Channels before activating live payments.',
          true
        );
        setActiveTab('channels');
        return;
      }
    }
    const nextCfg: PlanPaymentGlobalConfig = {
      ...draftConfig,
      paymentSystemEnabled: nextEnabled,
    };
    handleSaveConfig(
      nextCfg,
      nextEnabled ? 'Activate Live Manual Payment System' : 'Pause Payments (Enable Preparation Mode)'
    );
  };

  const handleReviewRequest = (
    req: ManualPaymentRequestRecord,
    decision: 'approve' | 'reject',
    reasonText?: string
  ) => {
    requireSensitiveConfirm(
      decision === 'approve'
        ? `Approve ${req.method.toUpperCase()} payment (${formatBdt(req.amountBdt)}) for ${req.userName}`
        : `Reject ${req.method.toUpperCase()} payment (${req.transactionIdNorm})`,
      async () => {
        setReviewBusyId(req.id);
        try {
          await reviewManualPaymentRequest({
            requestId: req.id,
            decision,
            rejectionReason: reasonText?.trim() || undefined,
          });
          notifyPanel(
            decision === 'approve'
              ? `Approved & activated ${req.planId.toUpperCase()} plan for ${req.userName}.`
              : `Payment request ${req.transactionIdNorm} rejected.`
          );
          setSelectedRequest(null);
          setRejectReason('');
          await loadOverview();
        } catch (err) {
          notifyPanel(err instanceof Error ? err.message : 'Payment review failed.', true);
        } finally {
          setReviewBusyId(null);
        }
      }
    );
  };

  const handleManageSubscription = (
    action: 'grant' | 'extend' | 'revoke' | 'expire' | 'suspend' | 'restore',
    targetUid: string,
    durationDaysOverride?: number
  ) => {
    const matchedUser = users.find((u) => u.id === targetUid);
    const matchedSub = overview?.subscriptions.find((s) => s.uid === targetUid);
    if (!targetUid) {
      notifyPanel('Select a user first.', true);
      return;
    }
    const effectiveDays = durationDaysOverride ?? subDurationDays;
    requireSensitiveConfirm(
      `${action.toUpperCase()} subscription for ${matchedUser?.name || matchedSub?.displayName || targetUid}`,
      async () => {
        setSubActionBusy(true);
        try {
          await manageAdminUserSubscription({
            targetUid,
            targetEmail: matchedUser?.email || matchedSub?.email || undefined,
            targetName: matchedUser?.name || matchedSub?.displayName || undefined,
            action,
            planId: subGrantPlan,
            durationDays: effectiveDays,
          });
          notifyPanel(`Subscription action "${action}" completed.`);
          await loadOverview();
        } catch (err) {
          notifyPanel(err instanceof Error ? err.message : 'Subscription update failed.', true);
        } finally {
          setSubActionBusy(false);
        }
      }
    );
  };

  const handleManageBadge = (
    action: 'grant' | 'extend' | 'suspend' | 'restore' | 'revoke',
    targetUid: string,
    durationDaysOverride = 30
  ) => {
    const matchedUser = users.find((u) => u.id === targetUid);
    const matchedSub = overview?.subscriptions.find((s) => s.uid === targetUid);
    if (!targetUid) {
      notifyPanel('Select a user first.', true);
      return;
    }
    requireSensitiveConfirm(
      `${action.toUpperCase()} Blue Verified Badge for ${matchedUser?.name || matchedSub?.displayName || targetUid}`,
      async () => {
        setBadgeActionBusyUid(targetUid);
        try {
          await manageAdminUserBadge({
            targetUid,
            targetEmail: matchedUser?.email || matchedSub?.email || undefined,
            targetName: matchedUser?.name || matchedSub?.displayName || undefined,
            action,
            durationDays: durationDaysOverride,
            reason:
              action === 'suspend'
                ? 'Suspended by Admin'
                : action === 'revoke'
                  ? 'Revoked by Admin'
                  : undefined,
          });
          notifyPanel(`Blue Badge "${action}" completed.`);
          await loadOverview();
        } catch (err) {
          notifyPanel(err instanceof Error ? err.message : 'Badge update failed.', true);
        } finally {
          setBadgeActionBusyUid(null);
        }
      }
    );
  };

  const handleSaveSinglePolicy = async (key: string, policy: FeatureAccessPolicy) => {
    setPolicySavingKey(key);
    try {
      await saveAdminAccessPolicy({ key, policy });
      notifyPanel(`Saved access policy for "${policy.label}".`);
      await loadOverview();
    } catch (err) {
      notifyPanel(err instanceof Error ? err.message : 'Failed to save access policy.', true);
    } finally {
      setPolicySavingKey(null);
    }
  };

  const handleSaveAllPolicies = () => {
    requireSensitiveConfirm('Publish all Feature & Setting Access Control policies', async () => {
      setPolicySavingKey('__all__');
      try {
        await saveAdminAccessPolicy({ policies: draftPolicies });
        notifyPanel('All Feature & Setting Access Control policies saved and applied.');
        await loadOverview();
      } catch (err) {
        notifyPanel(err instanceof Error ? err.message : 'Failed to save policies.', true);
      } finally {
        setPolicySavingKey(null);
      }
    });
  };

  const handleSweepExpired = () => {
    requireSensitiveConfirm('Run Auto-Expiry Sweep (move overdue subscribers to Free Plan)', async () => {
      setSubActionBusy(true);
      try {
        const result = await sweepExpiredSubscriptions();
        notifyPanel(
          result.sweptCount > 0
            ? `Auto-expiry complete: ${result.sweptCount} overdue subscriber(s) returned to Free Plan.`
            : 'Auto-expiry check complete: no overdue active subscriptions found.'
        );
        await loadOverview();
      } catch (err) {
        notifyPanel(err instanceof Error ? err.message : 'Auto-expiry sweep failed.', true);
      } finally {
        setSubActionBusy(false);
      }
    });
  };

  const handleAddCustomFeature = () => {
    if (!draftConfig || !newFeatLabel.trim()) return;
    const key = newFeatLabel
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 40);
    if (!key) return;
    if (draftConfig.features.some((f) => f.key === key)) {
      onNotifyToast('A feature with a matching key already exists.', true);
      return;
    }
    const maxSort = draftConfig.features.reduce((acc, f) => Math.max(acc, f.sortOrder), 0);
    const created: PlanFeatureDefinition = {
      id: `feat_${key}_${Date.now().toString(36)}`,
      key,
      label: newFeatLabel.trim().slice(0, 80),
      description: newFeatDesc.trim().slice(0, 180),
      category: newFeatCat,
      enabled: true,
      plans: [...newFeatPlans],
      sortOrder: maxSort + 10,
      isSystem: false,
    };
    setDraftConfig({
      ...draftConfig,
      features: [...draftConfig.features, created],
    });
    setNewFeatLabel('');
    setNewFeatDesc('');
  };

  const handleAddCustomMethod = () => {
    if (!draftConfig || !newChannelName.trim() || !newChannelNumber.trim()) {
      notifyPanel('Enter a channel name and receiving account number/ID.', true);
      return;
    }
    const baseId = newChannelName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 24);
    const id = baseId && baseId !== 'bkash' && baseId !== 'nagad' ? baseId : `method_${Date.now().toString(36)}`;
    const existing = draftConfig.customMethods || [];
    if (existing.some((m) => m.id === id)) {
      notifyPanel('A custom payment method with that ID already exists.', true);
      return;
    }
    const nextChannel: CustomPaymentChannelConfig = {
      id,
      name: newChannelName.trim().slice(0, 40),
      enabled: true,
      accountNumber: newChannelNumber.trim().slice(0, 64),
      accountType: newChannelType.trim().slice(0, 32) || 'Personal',
      accountTitle: newChannelTitle.trim().slice(0, 80) || 'NEXUS CHAT PRO',
      instructions:
        newChannelInstructions.trim().slice(0, 600) ||
        'Send the exact BDT amount and submit your Transaction ID.',
      accentColor: /^#[0-9a-fA-F]{3,8}$/.test(newChannelColor.trim())
        ? newChannelColor.trim()
        : '#1877F2',
    };
    setDraftConfig({
      ...draftConfig,
      customMethods: [...existing, nextChannel],
    });
    setNewChannelName('');
    setNewChannelNumber('');
    notifyPanel(`Added custom method "${nextChannel.name}". Click Save Payment Channels to publish.`);
  };

  const toggleFeaturePlan = (featId: string, planId: SubscriptionPlanId) => {
    if (!draftConfig) return;
    setDraftConfig({
      ...draftConfig,
      features: draftConfig.features.map((f) => {
        if (f.id !== featId) return f;
        const exists = f.plans.includes(planId);
        return {
          ...f,
          plans: exists ? f.plans.filter((p) => p !== planId) : [...f.plans, planId],
        };
      }),
    });
  };

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (overview?.requests || []).filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (methodFilter !== 'all' && r.method !== methodFilter) return false;
      if (dateFilter && r.paymentDateStr !== dateFilter) return false;
      if (q) {
        const hay = `${r.userName} ${r.userEmail} ${r.senderNumber} ${r.transactionIdNorm} ${r.planId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [overview?.requests, statusFilter, methodFilter, dateFilter, searchQuery]);

  if (loading && !overview) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-2 text-[#8696A0]">
        <Loader2 className="w-6 h-6 animate-spin text-[#25D366]" />
        <p className="text-xs">Loading Plans &amp; Payment Command Center...</p>
      </div>
    );
  }

  if (!draftConfig || !overview) {
    return (
      <div className="p-6 rounded-2xl bg-[#202C33] border border-[#2A3942] text-center space-y-3">
        <p className="text-sm font-semibold text-[#E9EDEF]">Unable to load Plans &amp; Payments</p>
        {loadError && (
          <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2 max-w-md mx-auto">
            {loadError}
          </p>
        )}
        <button
          type="button"
          onClick={() => void loadOverview({ forceResetDraft: true })}
          className="px-4 py-2 rounded-xl bg-[#00A884] text-white text-xs font-semibold"
        >
          Reload
        </button>
      </div>
    );
  }

  const { summary } = overview;

  return (
    <div className="space-y-5">
      {/* Inline Status / Error Feedback */}
      {inlineNotice && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-3 ${
            inlineNotice.isError
              ? 'bg-rose-500/15 border border-rose-500/35 text-rose-300'
              : 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300'
          }`}
        >
          <span>{inlineNotice.msg}</span>
          <button
            type="button"
            onClick={() => setInlineNotice(null)}
            className="p-1 rounded-lg hover:bg-black/20"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Firestore Sync Warning if partial */}
      {overview.syncWarning && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-200 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{overview.syncWarning}</span>
        </div>
      )}

      {/* Unsaved Draft Banner */}
      {isDirty && (
        <div className="rounded-xl bg-[#00A884]/15 border border-[#25D366]/45 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold text-[#E9EDEF]">
            You have unsaved configuration edits (bKash/Nagad, pricing, or feature matrix).
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() =>
                setDraftConfig(JSON.parse(JSON.stringify(overview.config)) as PlanPaymentGlobalConfig)
              }
              className="px-3 py-1.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-medium text-[#AEBAC1] hover:text-white"
            >
              Discard
            </button>
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => handleSaveConfig(draftConfig, 'Save All Plan & Payment Configuration Changes')}
              className="px-4 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d] disabled:opacity-50"
            >
              {savingConfig ? 'Saving...' : 'Save All Changes'}
            </button>
          </div>
        </div>
      )}

      {/* Preparation Mode Global Control Header */}
      <div
        className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 ${
          draftConfig.paymentSystemEnabled
            ? 'bg-[#202C33] border-[#25D366]/45'
            : 'bg-[#202C33] border-amber-500/45'
        }`}
      >
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base font-bold text-[#E9EDEF]">
              Bangladesh Manual Payment System
            </h3>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider ${
                draftConfig.paymentSystemEnabled
                  ? 'bg-[#25D366]/15 text-[#25D366]'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {draftConfig.paymentSystemEnabled ? 'LIVE PAYMENTS ACTIVE' : 'PREPARATION MODE ON'}
            </span>
          </div>
          <p className="text-xs text-[#AEBAC1] max-w-2xl">
            {draftConfig.paymentSystemEnabled
              ? 'Users can submit manual bKash & Nagad verification requests. Plans remain pending until Super Admin approves.'
              : 'Preparation Mode is ON by default. Manual payment submissions remain locked until Super Admin configures bKash/Nagad numbers and flips Live Payments ON.'}
          </p>
          {!isSuperAdmin && (
            <p className="text-[11px] text-amber-300/90 pt-0.5">
              Note: Only a verified Super Admin can activate or pause Live Payments.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowPreviewModal(true)}
            className="px-3 py-2 rounded-xl bg-[#1877F2]/15 border border-[#1877F2]/40 text-xs font-bold text-[#60A5FA] hover:bg-[#1877F2]/25 inline-flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Preview Purchase UI</span>
          </button>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="px-3 py-2 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs font-medium text-[#E9EDEF] hover:border-[#25D366]/45 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={!isSuperAdmin || savingConfig}
            onClick={handleTogglePreparationMode}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50 ${
              draftConfig.paymentSystemEnabled
                ? 'bg-amber-500 text-[#0B141A] hover:bg-amber-400'
                : 'bg-[#25D366] text-[#0B141A] hover:bg-[#1ebe5d]'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>
              {draftConfig.paymentSystemEnabled
                ? 'Pause (Preparation Mode)'
                : 'Activate Live Payments'}
            </span>
          </button>
        </div>
      </div>

      {/* Revenue & Plan KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#8696A0]">Approved Revenue</p>
          <p className="text-2xl font-bold text-[#E9EDEF] tabular-nums mt-1">
            {formatBdt(summary.approvedTotalBdt)}
          </p>
          <p className="text-[11px] text-[#AEBAC1] mt-1 tabular-nums">
            bKash {formatBdt(summary.bkashApprovedBdt)} · Nagad {formatBdt(summary.nagadApprovedBdt)}
            {(summary.customApprovedBdt || 0) > 0
              ? ` · Other ${formatBdt(summary.customApprovedBdt || 0)}`
              : ''}
          </p>
        </div>
        <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#8696A0]">Pending Review</p>
          <p className="text-2xl font-bold text-sky-400 tabular-nums mt-1">
            {summary.pendingCount}
          </p>
          <p className="text-[11px] text-[#AEBAC1] mt-1 tabular-nums">
            {summary.approvedCount} approved · {summary.rejectedCount} rejected
          </p>
        </div>
        <div className="rounded-2xl bg-[#202C33] border border-[#1877F2]/40 p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#60A5FA] flex items-center gap-1">
            <VerifiedBadge size="xs" /> Blue Verified
          </p>
          <p className="text-2xl font-bold text-[#60A5FA] tabular-nums mt-1">
            {summary.activeBlueBadges ?? summary.blueVerifiedUsersCount}
          </p>
          <p className="text-[11px] text-[#AEBAC1] mt-1 tabular-nums">
            {summary.suspendedBadges ?? 0} suspended · {summary.expiredBlueBadges ?? 0} expired
          </p>
        </div>
        <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#8696A0]">Active Paid Users</p>
          <p className="text-2xl font-bold text-[#25D366] tabular-nums mt-1">
            {summary.paidUsersCount}
          </p>
          <p className="text-[11px] text-[#AEBAC1] mt-1 tabular-nums">
            Free {summary.freeUsersCount ?? 0} · Premium {summary.premiumUsersCount ?? 0}
          </p>
        </div>
        <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#8696A0]">Active VIP Users</p>
          <p className="text-2xl font-bold text-amber-400 tabular-nums mt-1">
            {summary.vipUsersCount}
          </p>
          <p className="text-[11px] text-[#AEBAC1] mt-1 tabular-nums">
            Total active {summary.activeSubscriptionsCount ?? (summary.paidUsersCount + summary.vipUsersCount + (summary.premiumUsersCount ?? 0))}
          </p>
        </div>
      </div>

      {/* 12-Category Subscription Admin Navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#2A3942] pb-3">
        {(
          [
            { id: 'plans', label: 'Plan Management', icon: Crown },
            { id: 'pricing', label: 'Pricing Management', icon: Tag },
            { id: 'durations', label: 'Duration Management', icon: CalendarRange },
            { id: 'channels', label: 'Payment Methods', icon: CreditCard },
            { id: 'requests', label: `Payment Approval (${summary.pendingCount})`, icon: CheckCircle2 },
            { id: 'active_subs', label: `Active Subscribers (${summary.activeSubscriptionsCount ?? (summary.paidUsersCount + summary.vipUsersCount + (summary.premiumUsersCount ?? 0))})`, icon: UserCheck },
            { id: 'expired_subs', label: `Expired Subscribers (${summary.expiredUsersCount ?? 0})`, icon: UserX },
            { id: 'badges', label: `Verified Badges (${summary.activeBlueBadges ?? summary.blueVerifiedUsersCount})`, icon: BadgeCheck },
            { id: 'access_control', label: 'Access Control (VIP)', icon: Lock },
            { id: 'analytics', label: 'Analytics', icon: BarChart3 },
            { id: 'features', label: 'Custom Plans', icon: Sliders },
            { id: 'settings', label: 'Subscription Settings', icon: Settings },
          ] as Array<{ id: AdminBillingTab; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id === 'active_subs') setSubFilterMode('all');
                if (tab.id === 'expired_subs') setSubFilterMode('expired');
                if (tab.id === 'badges') setSubFilterMode('blue_verified');
              }}
              className={`px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                active
                  ? 'bg-[#00A884] text-white'
                  : 'bg-[#202C33] text-[#AEBAC1] border border-[#2A3942] hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: MANUAL PAYMENT VERIFICATION QUEUE */}
      {activeTab === 'requests' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-4 flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-xl bg-[#111B21] p-1 border border-[#2A3942]">
              {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                    statusFilter === st ? 'bg-[#00A884] text-white' : 'text-[#8696A0] hover:text-white'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search TrxID, sender number, user email..."
                  className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                />
              </div>
              <select
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value as 'all' | PlanPaymentMethod)}
                aria-label="Filter payment method"
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="all">All Methods</option>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                {(draftConfig.customMethods || []).map((cm) => (
                  <option key={cm.id} value={cm.id}>
                    {cm.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                aria-label="Filter by payment date"
                className="h-9 px-2.5 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
              {dateFilter && (
                <button
                  type="button"
                  onClick={() => setDateFilter('')}
                  className="p-2 rounded-lg bg-[#111B21] text-[#8696A0] hover:text-white"
                  title="Clear date filter"
                >
                  <Filter className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] overflow-hidden">
            {filteredRequests.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#8696A0]">
                No manual payment requests match the current filter.
              </div>
            ) : (
              <div className="divide-y divide-[#2A3942]">
                {filteredRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#182229]/60"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <PaymentMethodLogo brand={toPaymentBrand(req.method)} className="w-10 h-6 shrink-0" />
                        <span className="text-sm font-bold text-[#E9EDEF]">{req.userName}</span>
                        <span className="text-xs text-[#8696A0]">{req.userEmail}</span>
                        <span className="text-[11px] font-semibold text-[#60A5FA]">
                          {req.planNameSnapshot || (req.planId === 'blue_badge' ? 'Blue Badge' : req.planId.toUpperCase())}
                          {req.agreedDurationDays ? ` · ${req.agreedDurationDays}d` : ` (${req.billingCycle})`}
                        </span>
                      </div>
                      <p className="text-xs text-[#AEBAC1] tabular-nums">
                        {req.methodLabel || req.method.toUpperCase()} · TrxID:{' '}
                        <span className="font-mono font-bold text-[#E9EDEF]">{req.transactionIdNorm}</span>{' '}
                        · Sender: <span className="font-mono">{req.senderNumber}</span> · Date: {req.paymentDateStr}
                        {req.receiptNumber ? ` · #${req.receiptNumber}` : ''}
                      </p>
                      {req.note && <p className="text-[11px] text-[#8696A0]">Note: {req.note}</p>}
                      {req.rejectionReason && (
                        <p className="text-[11px] text-rose-400">Rejected: {req.rejectionReason}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <div className="text-right tabular-nums">
                        <p className="text-base font-bold text-[#E9EDEF]">
                          {formatBdt(req.agreedPriceBdt ?? req.amountBdt)}
                        </p>
                        <p className="text-[10px] uppercase font-bold text-[#8696A0]">{req.status}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => downloadSubscriptionReceipt(req, req.planNameSnapshot || req.planId.toUpperCase())}
                        className="p-2 rounded-xl bg-[#111B21] border border-[#2A3942] text-[#AEBAC1] hover:text-white"
                        aria-label="Download receipt"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {req.status === 'pending' ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={reviewBusyId === req.id}
                            onClick={() => handleReviewRequest(req, 'approve')}
                            className="px-3 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d] disabled:opacity-50 inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            disabled={reviewBusyId === req.id}
                            onClick={() => {
                              setSelectedRequest(req);
                              setRejectReason('');
                            }}
                            className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-400 text-xs font-bold hover:bg-rose-500/25 inline-flex items-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedRequest(req)}
                          className="px-3 py-1.5 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#AEBAC1] hover:text-white"
                        >
                          Details
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PAYMENT CHANNELS (bKash, Nagad & Admin Custom Methods) */}
      {activeTab === 'channels' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-5 space-y-3">
            <label className="block text-xs font-semibold text-[#E9EDEF]">
              Preparation Mode User Banner Notice
            </label>
            <textarea
              rows={2}
              value={draftConfig.preparationNotice}
              onChange={(e) =>
                setDraftConfig({ ...draftConfig, preparationNotice: e.target.value })
              }
              className="w-full p-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {(['bkash', 'nagad'] as const).map((method) => {
              const ch = draftConfig[method];
              const label = method === 'bkash' ? 'bKash' : 'Nagad';
              return (
                <div
                  key={method}
                  className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-5 space-y-3.5"
                >
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-[#E9EDEF]">{label} Receiving Account</h4>
                    <label className="inline-flex items-center gap-2 text-xs text-[#AEBAC1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ch.enabled}
                        onChange={(e) =>
                          setDraftConfig({
                            ...draftConfig,
                            [method]: { ...ch, enabled: e.target.checked },
                          })
                        }
                        className="accent-[#25D366]"
                      />
                      <span>Enabled</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[#8696A0] mb-1">
                        Official {label} Number
                      </label>
                      <input
                        type="text"
                        value={ch.accountNumber}
                        onChange={(e) =>
                          setDraftConfig({
                            ...draftConfig,
                            [method]: { ...ch, accountNumber: e.target.value },
                          })
                        }
                        placeholder="01XXXXXXXXX"
                        className="w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#8696A0] mb-1">Account Type</label>
                      <select
                        value={ch.accountType}
                        onChange={(e) =>
                          setDraftConfig({
                            ...draftConfig,
                            [method]: {
                              ...ch,
                              accountType: e.target.value as 'Personal' | 'Merchant' | 'Agent',
                            },
                          })
                        }
                        className="w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                      >
                        <option value="Personal">Personal</option>
                        <option value="Merchant">Merchant</option>
                        <option value="Agent">Agent</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#8696A0] mb-1">Account Title</label>
                    <input
                      type="text"
                      value={ch.accountTitle}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          [method]: { ...ch, accountTitle: e.target.value },
                        })
                      }
                      className="w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#8696A0] mb-1">
                      Step-by-Step User Instructions
                    </label>
                    <textarea
                      rows={3}
                      value={ch.instructions}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          [method]: { ...ch, instructions: e.target.value },
                        })
                      }
                      className="w-full p-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Admin-Configured Custom Payment Methods */}
          <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-5 space-y-4">
            <div>
              <h4 className="text-sm font-bold text-[#E9EDEF]">
                Custom Admin Payment Methods (Rocket, Upay, Bank, Card, etc.)
              </h4>
              <p className="text-[11px] text-[#8696A0] mt-0.5">
                Add additional receiving methods displayed alongside bKash &amp; Nagad in the Purchase Blue Badge flow.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <input
                type="text"
                value={newChannelName}
                onChange={(e) => setNewChannelName(e.target.value)}
                placeholder="Method name (e.g. Rocket)"
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
              <input
                type="text"
                value={newChannelNumber}
                onChange={(e) => setNewChannelNumber(e.target.value)}
                placeholder="Account / Number / Wallet ID"
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
              />
              <input
                type="text"
                value={newChannelType}
                onChange={(e) => setNewChannelType(e.target.value)}
                placeholder="Type (Personal, Bank, etc.)"
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
              <input
                type="text"
                value={newChannelTitle}
                onChange={(e) => setNewChannelTitle(e.target.value)}
                placeholder="Account Title"
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={newChannelColor}
                  onChange={(e) => setNewChannelColor(e.target.value)}
                  aria-label="Channel accent color"
                  className="w-9 h-9 rounded-lg bg-[#111B21] border border-[#2A3942] cursor-pointer shrink-0"
                />
                <button
                  type="button"
                  onClick={handleAddCustomMethod}
                  className="flex-1 h-9 px-3 rounded-xl bg-[#1877F2] text-white text-xs font-bold inline-flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Method</span>
                </button>
              </div>
            </div>
            <input
              type="text"
              value={newChannelInstructions}
              onChange={(e) => setNewChannelInstructions(e.target.value)}
              placeholder="Step-by-step instructions for users..."
              className="w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
            />

            {(draftConfig.customMethods || []).length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                {(draftConfig.customMethods || []).map((cm) => (
                  <div
                    key={cm.id}
                    className="rounded-xl bg-[#111B21] border border-[#2A3942] p-3.5 space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: cm.accentColor || '#1877F2' }}
                        />
                        <input
                          type="text"
                          value={cm.name}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              customMethods: (draftConfig.customMethods || []).map((item) =>
                                item.id === cm.id ? { ...item, name: e.target.value } : item
                              ),
                            })
                          }
                          className="font-bold text-[#E9EDEF] bg-transparent focus:outline-none min-w-0"
                        />
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <label className="inline-flex items-center gap-1 text-[11px] text-[#AEBAC1] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={cm.enabled}
                            onChange={(e) =>
                              setDraftConfig({
                                ...draftConfig,
                                customMethods: (draftConfig.customMethods || []).map((item) =>
                                  item.id === cm.id ? { ...item, enabled: e.target.checked } : item
                                ),
                              })
                            }
                            className="accent-[#25D366]"
                          />
                          <span>On</span>
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setDraftConfig({
                              ...draftConfig,
                              customMethods: (draftConfig.customMethods || []).filter(
                                (item) => item.id !== cm.id
                              ),
                            })
                          }
                          aria-label={`Delete ${cm.name}`}
                          className="p-1 rounded-lg text-rose-400 hover:bg-rose-500/15"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={cm.accountNumber}
                        onChange={(e) =>
                          setDraftConfig({
                            ...draftConfig,
                            customMethods: (draftConfig.customMethods || []).map((item) =>
                              item.id === cm.id ? { ...item, accountNumber: e.target.value } : item
                            ),
                          })
                        }
                        placeholder="Account / Number"
                        className="h-8 px-2.5 rounded-lg bg-[#202C33] border border-[#2A3942] font-mono text-[#E9EDEF]"
                      />
                      <input
                        type="text"
                        value={cm.accountType}
                        onChange={(e) =>
                          setDraftConfig({
                            ...draftConfig,
                            customMethods: (draftConfig.customMethods || []).map((item) =>
                              item.id === cm.id ? { ...item, accountType: e.target.value } : item
                            ),
                          })
                        }
                        placeholder="Account Type"
                        className="h-8 px-2.5 rounded-lg bg-[#202C33] border border-[#2A3942] text-[#E9EDEF]"
                      />
                    </div>
                    <input
                      type="text"
                      value={cm.instructions}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          customMethods: (draftConfig.customMethods || []).map((item) =>
                            item.id === cm.id ? { ...item, instructions: e.target.value } : item
                          ),
                        })
                      }
                      placeholder="Instructions..."
                      className="w-full h-8 px-2.5 rounded-lg bg-[#202C33] border border-[#2A3942] text-[#AEBAC1]"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => handleSaveConfig(draftConfig, 'Save All Payment Channel Settings')}
              className="px-5 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d] disabled:opacity-50"
            >
              {savingConfig ? 'Saving...' : 'Save Payment Channels'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: PLANS, PRICING & AI QUOTAS */}
      {activeTab === 'plans' && (
        <div className="space-y-4">
          {/* Create Custom Subscription Plan */}
          <div className="rounded-2xl bg-[#202C33] border border-[#25D366]/35 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-[#E9EDEF]">+ Create Custom Subscription Plan</h4>
              <span className="text-[11px] text-[#8696A0]">Click Save Configuration after adding or editing</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <input
                type="text"
                value={newPlanName}
                onChange={(e) => setNewPlanName(e.target.value)}
                placeholder="Plan name (e.g. Creator Gold)"
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-[#E9EDEF]"
              />
              <input
                type="text"
                value={newPlanTagline}
                onChange={(e) => setNewPlanTagline(e.target.value)}
                placeholder="Short tagline"
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-[#E9EDEF]"
              />
              <input
                type="number"
                min={1}
                value={newPlanMonthlyPrice}
                onChange={(e) => setNewPlanMonthlyPrice(e.target.value)}
                placeholder="Monthly price (BDT)"
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-[#E9EDEF] tabular-nums"
              />
              <input
                type="text"
                value={newPlanBadgeLabel}
                onChange={(e) => setNewPlanBadgeLabel(e.target.value)}
                placeholder="Badge label (e.g. GOLD)"
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-[#E9EDEF]"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-4 text-[#AEBAC1]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPlanBlueVerified}
                    onChange={(e) => setNewPlanBlueVerified(e.target.checked)}
                    className="accent-[#25D366]"
                  />
                  <span>Includes Blue Verified Badge</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPlanVipBadge}
                    onChange={(e) => setNewPlanVipBadge(e.target.checked)}
                    className="accent-amber-400"
                  />
                  <span>Includes VIP Crown Badge</span>
                </label>
              </div>
              <button
                type="button"
                onClick={() => {
                  const cleanName = newPlanName.trim();
                  if (cleanName.length < 2) {
                    notifyPanel('Enter a valid plan name (at least 2 characters).', true);
                    return;
                  }
                  const slug = cleanName
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '_')
                    .replace(/^_+|_+$/g, '')
                    .slice(0, 32);
                  if (!slug || slug.length < 2 || draftConfig.plans[slug]) {
                    notifyPanel('Plan slug is invalid or already exists.', true);
                    return;
                  }
                  const monthly = Math.max(1, Math.round(Number(newPlanMonthlyPrice) || 299));
                  const nextTier: PlanTierConfig = {
                    id: slug,
                    name: cleanName,
                    tagline: newPlanTagline.trim() || 'Custom NEXUS membership plan',
                    enabled: true,
                    monthlyPriceBdt: monthly,
                    yearlyPriceBdt: monthly * 10,
                    customPriceBdt: Math.max(1, Math.round(monthly / 2)),
                    monthlyDurationDays: 30,
                    yearlyDurationDays: 365,
                    customDurationDays: 15,
                    aiTextDailyLimit: 250,
                    aiTextMonthlyLimit: 5000,
                    aiImageDailyQuota: 20,
                    badgeLabel: newPlanBadgeLabel.trim().toUpperCase() || 'PRO',
                    isCustom: true,
                    blueVerified: newPlanBlueVerified,
                    vipBadge: newPlanVipBadge,
                  };
                  setDraftConfig({
                    ...draftConfig,
                    plans: {
                      ...draftConfig.plans,
                      [slug]: nextTier,
                    },
                  });
                  setNewPlanName('');
                  setNewPlanTagline('');
                  notifyPanel(`Added custom plan "${cleanName}" (${slug}). Click Save Configuration to publish it live.`);
                }}
                className="h-9 px-4 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold"
              >
                Add Plan
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from(
              new Set([
                'free',
                'blue_badge',
                'paid',
                'vip',
                ...Object.keys(draftConfig.plans || {}),
              ])
            ).map((pid) => {
              const tier = draftConfig.plans[pid] || {
                id: pid,
                name: pid === 'blue_badge' ? 'Blue Badge' : pid,
                tagline: '',
                enabled: true,
                monthlyPriceBdt: pid === 'blue_badge' ? 299 : pid === 'paid' ? 199 : pid === 'vip' ? 499 : 0,
                yearlyPriceBdt: pid === 'blue_badge' ? 2990 : pid === 'paid' ? 1990 : pid === 'vip' ? 4990 : 0,
                customPriceBdt: pid === 'blue_badge' ? 150 : pid === 'paid' ? 110 : pid === 'vip' ? 269 : 0,
                monthlyDurationDays: 30,
                yearlyDurationDays: 365,
                customDurationDays: 15,
                aiTextDailyLimit: 100,
                aiTextMonthlyLimit: 2000,
                aiImageDailyQuota: 10,
                badgeLabel: pid === 'blue_badge' ? 'Verified' : pid === 'paid' ? 'Plus' : pid === 'vip' ? 'VIP' : 'Starter',
              };
              return (
                <div
                  key={pid}
                  className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-[#E9EDEF] uppercase">{tier.name || pid}</h4>
                    {pid !== 'free' && (
                      <label className="inline-flex items-center gap-1.5 text-xs text-[#AEBAC1]">
                        <input
                          type="checkbox"
                          checked={tier.enabled}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              plans: {
                                ...draftConfig.plans,
                                [pid]: { ...tier, enabled: e.target.checked },
                              },
                            })
                          }
                          className="accent-[#25D366]"
                        />
                        <span>Enabled</span>
                      </label>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#8696A0] mb-1">Display Name</label>
                    <input
                      type="text"
                      value={tier.name}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          plans: { ...draftConfig.plans, [pid]: { ...tier, name: e.target.value } },
                        })
                      }
                      className="w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#8696A0] mb-1">Tagline</label>
                    <input
                      type="text"
                      value={tier.tagline}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          plans: { ...draftConfig.plans, [pid]: { ...tier, tagline: e.target.value } },
                        })
                      }
                      className="w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#8696A0] mb-1">Highlight Label</label>
                    <input
                      type="text"
                      value={tier.highlightLabel || ''}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          plans: {
                            ...draftConfig.plans,
                            [pid]: { ...tier, highlightLabel: e.target.value },
                          },
                        })
                      }
                      placeholder="e.g., Popular / Best Value"
                      className="w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                    />
                  </div>

                  {pid !== 'free' && (
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div>
                        <label className="block text-[11px] text-[#8696A0] mb-1">Monthly (৳)</label>
                        <input
                          type="number"
                          value={tier.monthlyPriceBdt}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              plans: {
                                ...draftConfig.plans,
                                [pid]: { ...tier, monthlyPriceBdt: Number(e.target.value) || 0 },
                              },
                            })
                          }
                          className="w-full h-9 px-2.5 rounded-xl bg-[#111B21] border border-[#2A3942] text-[#E9EDEF] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#8696A0] mb-1">Days (Monthly)</label>
                        <input
                          type="number"
                          value={tier.monthlyDurationDays}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              plans: {
                                ...draftConfig.plans,
                                [pid]: { ...tier, monthlyDurationDays: Number(e.target.value) || 30 },
                              },
                            })
                          }
                          className="w-full h-9 px-2.5 rounded-xl bg-[#111B21] border border-[#2A3942] text-[#E9EDEF] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#8696A0] mb-1">Yearly (৳)</label>
                        <input
                          type="number"
                          value={tier.yearlyPriceBdt}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              plans: {
                                ...draftConfig.plans,
                                [pid]: { ...tier, yearlyPriceBdt: Number(e.target.value) || 0 },
                              },
                            })
                          }
                          className="w-full h-9 px-2.5 rounded-xl bg-[#111B21] border border-[#2A3942] text-[#E9EDEF] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#8696A0] mb-1">Days (Yearly)</label>
                        <input
                          type="number"
                          value={tier.yearlyDurationDays}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              plans: {
                                ...draftConfig.plans,
                                [pid]: { ...tier, yearlyDurationDays: Number(e.target.value) || 365 },
                              },
                            })
                          }
                          className="w-full h-9 px-2.5 rounded-xl bg-[#111B21] border border-[#2A3942] text-[#E9EDEF] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#8696A0] mb-1">Custom (৳)</label>
                        <input
                          type="number"
                          value={tier.customPriceBdt}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              plans: {
                                ...draftConfig.plans,
                                [pid]: { ...tier, customPriceBdt: Number(e.target.value) || 0 },
                              },
                            })
                          }
                          className="w-full h-9 px-2.5 rounded-xl bg-[#111B21] border border-[#2A3942] text-[#E9EDEF] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#8696A0] mb-1">Days (Custom)</label>
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          value={tier.customDurationDays}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              plans: {
                                ...draftConfig.plans,
                                [pid]: { ...tier, customDurationDays: Math.max(1, Number(e.target.value) || 15) },
                              },
                            })
                          }
                          className="w-full h-9 px-2.5 rounded-xl bg-[#111B21] border border-[#2A3942] text-[#E9EDEF] tabular-nums"
                        />
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {[7, 15, 90, 180].map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() =>
                                setDraftConfig({
                                  ...draftConfig,
                                  plans: {
                                    ...draftConfig.plans,
                                    [pid]: { ...tier, customDurationDays: d },
                                  },
                                })
                              }
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                tier.customDurationDays === d
                                  ? 'bg-[#00A884] text-white'
                                  : 'bg-[#111B21] text-[#8696A0] hover:text-white'
                              }`}
                            >
                              {d}d
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-[#2A3942] grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <label className="block text-[10px] text-[#8696A0] mb-1">
                        AI Text/Day (-1 ∞)
                      </label>
                      <input
                        type="number"
                        value={tier.aiTextDailyLimit}
                        onChange={(e) =>
                          setDraftConfig({
                            ...draftConfig,
                            plans: {
                              ...draftConfig.plans,
                              [pid]: { ...tier, aiTextDailyLimit: Number(e.target.value) },
                            },
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-[#E9EDEF] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#8696A0] mb-1">
                        AI Text/Mo (-1 ∞)
                      </label>
                      <input
                        type="number"
                        value={tier.aiTextMonthlyLimit}
                        onChange={(e) =>
                          setDraftConfig({
                            ...draftConfig,
                            plans: {
                              ...draftConfig.plans,
                              [pid]: { ...tier, aiTextMonthlyLimit: Number(e.target.value) },
                            },
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-[#E9EDEF] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#8696A0] mb-1">
                        AI Image/Day
                      </label>
                      <input
                        type="number"
                        value={tier.aiImageDailyQuota}
                        onChange={(e) =>
                          setDraftConfig({
                            ...draftConfig,
                            plans: {
                              ...draftConfig.plans,
                              [pid]: { ...tier, aiImageDailyQuota: Number(e.target.value) },
                            },
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-[#E9EDEF] tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => handleSaveConfig(draftConfig, 'Save Plan Pricing, Durations & AI Quotas')}
              className="px-5 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d] disabled:opacity-50"
            >
              {savingConfig ? 'Saving...' : 'Save Plans & Quotas'}
            </button>
          </div>
        </div>
      )}

      {/* TAB: PRICING MANAGEMENT (7-Duration Matrix + Price-Lock Safeguard) */}
      {activeTab === 'pricing' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/35 p-4 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#25D366] shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <p className="font-bold text-[#E9EDEF]">Price-Lock Safeguard Active</p>
              <p className="text-[#AEBAC1]">
                Updating prices here applies strictly to future purchases. Existing subscribers keep their agreed price and duration locked forever.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {Array.from(
              new Set([
                'blue_badge',
                'paid',
                'vip',
                ...Object.keys(draftConfig.plans || {}).filter((k) => k !== 'free'),
              ])
            ).map((pid) => {
              const tier = draftConfig.plans[pid];
              if (!tier) return null;
              const matrix = tier.durationPricesBdt || {};
              return (
                <div key={pid} className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <PlanTierLogo planId={pid} size="sm" />
                      <div>
                        <h4 className="text-sm font-bold text-[#E9EDEF]">{tier.name}</h4>
                        <p className="text-[11px] text-[#8696A0]">
                          Base monthly: {formatBdt(tier.monthlyPriceBdt)} · Yearly: {formatBdt(tier.yearlyPriceBdt)}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                    {SUB_DURATION_PRESETS.map((preset) => {
                      const val = matrix[preset.key] ?? '';
                      return (
                        <div key={preset.key}>
                          <label className="block text-[10.5px] font-semibold text-[#8696A0] mb-1">
                            {preset.shortLabel} (৳)
                          </label>
                          <input
                            type="number"
                            min={0}
                            placeholder="Auto"
                            value={val}
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              const nextMatrix = { ...matrix };
                              if (raw === '') {
                                delete nextMatrix[preset.key];
                              } else {
                                nextMatrix[preset.key] = Math.max(0, Math.round(Number(raw) || 0));
                              }
                              setDraftConfig({
                                ...draftConfig,
                                plans: {
                                  ...draftConfig.plans,
                                  [pid]: {
                                    ...tier,
                                    durationPricesBdt: nextMatrix,
                                  },
                                },
                              });
                            }}
                            className="w-full h-9 px-2.5 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => handleSaveConfig(draftConfig, 'Save 7-Duration Pricing Matrix')}
              className="px-5 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d] disabled:opacity-50"
            >
              {savingConfig ? 'Saving...' : 'Save Pricing Matrix'}
            </button>
          </div>
        </div>
      )}

      {/* TAB: DURATION MANAGEMENT */}
      {activeTab === 'durations' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-5 space-y-4">
            <div>
              <h4 className="text-sm font-bold text-[#E9EDEF]">Enabled Subscription Durations</h4>
              <p className="text-[11px] text-[#8696A0]">
                Choose which validity options appear to users on the Duration &amp; Checkout screens.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
              {SUB_DURATION_PRESETS.map((preset) => {
                const enabledList: SubscriptionDurationKey[] =
                  draftConfig.enabledDurations && draftConfig.enabledDurations.length > 0
                    ? draftConfig.enabledDurations
                    : SUB_DURATION_PRESETS.map((p) => p.key);
                const checked = enabledList.includes(preset.key);
                return (
                  <label
                    key={preset.key}
                    className={`rounded-xl border p-3 flex flex-col gap-1 cursor-pointer transition-colors ${
                      checked
                        ? 'bg-[#00A884]/15 border-[#00A884] text-[#E9EDEF]'
                        : 'bg-[#111B21] border-[#2A3942] text-[#8696A0]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">{preset.shortLabel}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? Array.from(new Set([...enabledList, preset.key]))
                            : enabledList.filter((k) => k !== preset.key);
                          if (next.length === 0) return;
                          setDraftConfig({ ...draftConfig, enabledDurations: next });
                        }}
                        className="accent-[#25D366]"
                      />
                    </div>
                    <span className="text-[10.5px] opacity-80">{preset.label}</span>
                  </label>
                );
              })}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#2A3942]">
              <div>
                <label className="block text-[11px] text-[#8696A0] mb-1">Custom Duration Min (Days)</label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={draftConfig.customDurationMinDays ?? 3}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      customDurationMinDays: Math.max(1, Math.min(365, Math.round(Number(e.target.value) || 3))),
                    })
                  }
                  className="w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8696A0] mb-1">Custom Duration Max (Days)</label>
                <input
                  type="number"
                  min={7}
                  max={1825}
                  value={draftConfig.customDurationMaxDays ?? 730}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      customDurationMaxDays: Math.max(7, Math.min(1825, Math.round(Number(e.target.value) || 730))),
                    })
                  }
                  className="w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                />
              </div>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => handleSaveConfig(draftConfig, 'Save Duration Presets & Custom Limits')}
              className="px-5 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d] disabled:opacity-50"
            >
              {savingConfig ? 'Saving...' : 'Save Duration Settings'}
            </button>
          </div>
        </div>
      )}

      {/* TAB: SUBSCRIPTION ANALYTICS (Real Server Data Only) */}
      {activeTab === 'analytics' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
            <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8696A0]">Verified Revenue</p>
              <p className="text-2xl font-bold text-[#25D366] mt-1">
                {formatBdt(summary.approvedTotalBdt)}
              </p>
              <p className="text-[11px] text-[#AEBAC1] mt-1">
                {summary.approvedCount} approved payments
              </p>
            </div>
            <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8696A0]">Active Paid + VIP</p>
              <p className="text-2xl font-bold text-[#60A5FA] mt-1">
                {summary.blueVerifiedUsersCount}
              </p>
              <p className="text-[11px] text-[#AEBAC1] mt-1">
                Paid {summary.paidUsersCount} · VIP {summary.vipUsersCount}
              </p>
            </div>
            <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8696A0]">Pending / Rejected</p>
              <p className="text-2xl font-bold text-amber-400 mt-1">{summary.pendingCount}</p>
              <p className="text-[11px] text-[#AEBAC1] mt-1">
                {summary.rejectedCount} rejected
              </p>
            </div>
            <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8696A0]">Expired / Revoked</p>
              <p className="text-2xl font-bold text-rose-400 mt-1">
                {(summary.expiredUsersCount ?? 0) + (summary.revokedUsersCount ?? 0)}
              </p>
              <p className="text-[11px] text-[#AEBAC1] mt-1">
                Expired {summary.expiredUsersCount ?? 0} · Revoked {summary.revokedUsersCount ?? 0}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-5 space-y-3">
              <h4 className="text-sm font-bold text-[#E9EDEF]">Revenue by Plan</h4>
              {Object.entries(summary.planRevenueBreakdown || {}).length === 0 ? (
                <p className="text-xs text-[#8696A0]">No approved revenue recorded yet.</p>
              ) : (
                <div className="space-y-2.5 tabular-nums">
                  {Object.entries(summary.planRevenueBreakdown || {}).map(([planKey, amount]) => {
                    const max = Math.max(1, summary.approvedTotalBdt);
                    const pct = Math.min(100, Math.round((Number(amount) / max) * 100));
                    return (
                      <div key={planKey} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-semibold text-[#E9EDEF] capitalize">
                            {planKey.replace('_', ' ')}
                          </span>
                          <span className="text-[#AEBAC1]">
                            {formatBdt(Number(amount))} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#111B21] overflow-hidden">
                          <div className="h-full bg-[#25D366] rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-5 space-y-3">
              <h4 className="text-sm font-bold text-[#E9EDEF]">Revenue by Payment Channel</h4>
              <div className="space-y-2.5 tabular-nums">
                {Object.entries(summary.methodBreakdown || {
                  bkash: summary.bkashApprovedBdt,
                  nagad: summary.nagadApprovedBdt,
                  other: summary.customApprovedBdt || 0,
                }).map(([methodKey, amount]) => {
                  const max = Math.max(1, summary.approvedTotalBdt);
                  const pct = Math.min(100, Math.round((Number(amount) / max) * 100));
                  return (
                    <div key={methodKey} className="space-y-1">
                      <div className="flex justify-between text-xs items-center">
                        <span className="font-semibold text-[#E9EDEF] flex items-center gap-2 uppercase">
                          <PaymentMethodLogo brand={toPaymentBrand(methodKey)} className="w-9 h-6 shrink-0" />
                          {methodKey}
                        </span>
                        <span className="text-[#AEBAC1]">
                          {formatBdt(Number(amount))} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#111B21] overflow-hidden">
                        <div className="h-full bg-[#1877F2] rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: DYNAMIC FEATURE MATRIX BUILDER */}
      {activeTab === 'features' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[#E9EDEF]">Add Custom Feature to Matrix</h4>
                <p className="text-[11px] text-[#8696A0]">
                  Create new platform perks and dynamically assign them across Free, Blue Badge, Paid, and VIP.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPreviewModal(true)}
                className="px-3 py-2 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] hover:border-[#25D366] inline-flex items-center gap-1.5"
              >
                <Eye className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Preview User Plan Matrix</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="text"
                value={newFeatLabel}
                onChange={(e) => setNewFeatLabel(e.target.value)}
                placeholder="Feature name (e.g., Custom Voice Cloning)"
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
              <input
                type="text"
                value={newFeatDesc}
                onChange={(e) => setNewFeatDesc(e.target.value)}
                placeholder="Short description..."
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
              <select
                value={newFeatCat}
                onChange={(e) =>
                  setNewFeatCat(e.target.value as PlanFeatureDefinition['category'])
                }
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="custom">Custom</option>
                <option value="messaging">Messaging</option>
                <option value="customization">Customization</option>
                <option value="ai">AI &amp; Smart Tools</option>
                <option value="storage">Storage &amp; Backup</option>
                <option value="priority">VIP &amp; Priority</option>
              </select>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[11px] text-[#AEBAC1]">
                  {(['free', 'blue_badge', 'paid', 'vip'] as SubscriptionPlanId[]).map((pid) => (
                    <label key={pid} className="inline-flex items-center gap-1 uppercase cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newFeatPlans.includes(pid)}
                        onChange={(e) =>
                          setNewFeatPlans((prev) =>
                            e.target.checked ? [...prev, pid] : prev.filter((p) => p !== pid)
                          )
                        }
                        className="accent-[#25D366]"
                      />
                      <span>{pid}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleAddCustomFeature}
                  className="h-9 px-3 rounded-xl bg-[#00A884] text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#2A3942] text-[11px] uppercase tracking-wider text-[#8696A0]">
                    <th className="py-3 px-4">Feature</th>
                    <th className="py-3 px-3 text-center">Active</th>
                    <th className="py-3 px-3 text-center">Free</th>
                    <th className="py-3 px-3 text-center text-[#60A5FA]">Blue Badge</th>
                    <th className="py-3 px-3 text-center">Paid</th>
                    <th className="py-3 px-3 text-center text-amber-400">VIP</th>
                    <th className="py-3 px-4 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2A3942]">
                  {draftConfig.features.map((feat) => (
                    <tr key={feat.id} className="hover:bg-[#182229]/60">
                      <td className="py-3 px-4">
                        <input
                          type="text"
                          value={feat.label}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              features: draftConfig.features.map((f) =>
                                f.id === feat.id ? { ...f, label: e.target.value } : f
                              ),
                            })
                          }
                          className="w-full bg-transparent font-semibold text-[#E9EDEF] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={feat.description}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              features: draftConfig.features.map((f) =>
                                f.id === feat.id ? { ...f, description: e.target.value } : f
                              ),
                            })
                          }
                          placeholder="Benefit description..."
                          className="w-full bg-transparent text-[11px] text-[#8696A0] focus:outline-none mt-0.5"
                        />
                      </td>
                      <td className="py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={feat.enabled}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              features: draftConfig.features.map((f) =>
                                f.id === feat.id ? { ...f, enabled: e.target.checked } : f
                              ),
                            })
                          }
                          className="accent-[#25D366]"
                        />
                      </td>
                      {(['free', 'blue_badge', 'paid', 'vip'] as SubscriptionPlanId[]).map((pid) => (
                        <td key={pid} className="py-3 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={feat.plans.includes(pid)}
                            onChange={() => toggleFeaturePlan(feat.id, pid)}
                            className="accent-[#25D366]"
                          />
                        </td>
                      ))}
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setDraftConfig({
                              ...draftConfig,
                              features: draftConfig.features.filter((f) => f.id !== feat.id),
                            })
                          }
                          className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15"
                          title="Delete feature"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => handleSaveConfig(draftConfig, 'Publish Dynamic Feature Matrix Changes')}
              className="px-5 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d] disabled:opacity-50"
            >
              {savingConfig ? 'Saving...' : 'Save Feature Matrix'}
            </button>
          </div>
        </div>
      )}

      {/* TAB: ACTIVE SUBSCRIBERS / EXPIRED SUBSCRIBERS / VERIFIED BADGES */}
      {(activeTab === 'active_subs' || activeTab === 'expired_subs' || activeTab === 'badges') && (
        <div className="space-y-4">
          {activeTab === 'badges' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <div className="rounded-xl bg-[#202C33] border border-[#2A3942] p-3">
                <p className="text-[10px] uppercase tracking-wider text-[#8696A0]">Total Verified</p>
                <p className="text-xl font-bold text-[#E9EDEF] tabular-nums mt-1">
                  {summary.totalVerifiedUsers ?? summary.blueVerifiedUsersCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#202C33] border border-[#1877F2]/40 p-3">
                <p className="text-[10px] uppercase tracking-wider text-[#60A5FA] flex items-center gap-1">
                  <VerifiedBadge size="xs" /> Active Badges
                </p>
                <p className="text-xl font-bold text-[#60A5FA] tabular-nums mt-1">
                  {summary.activeBlueBadges ?? summary.blueVerifiedUsersCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#202C33] border border-[#2A3942] p-3">
                <p className="text-[10px] uppercase tracking-wider text-amber-400">Expired Badges</p>
                <p className="text-xl font-bold text-amber-300 tabular-nums mt-1">
                  {summary.expiredBlueBadges ?? 0}
                </p>
              </div>
              <div className="rounded-xl bg-[#202C33] border border-rose-500/30 p-3">
                <p className="text-[10px] uppercase tracking-wider text-rose-400">Suspended Badges</p>
                <p className="text-xl font-bold text-rose-300 tabular-nums mt-1">
                  {summary.suspendedBadges ?? 0}
                </p>
              </div>
              <div className="rounded-xl bg-[#202C33] border border-sky-500/30 p-3">
                <p className="text-[10px] uppercase tracking-wider text-sky-400">Pending Apps</p>
                <p className="text-xl font-bold text-sky-300 tabular-nums mt-1">
                  {summary.pendingBadgeApps ?? summary.pendingCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#202C33] border border-[#25D366]/35 p-3">
                <p className="text-[10px] uppercase tracking-wider text-[#25D366]">Newly Verified (7d)</p>
                <p className="text-xl font-bold text-[#25D366] tabular-nums mt-1">
                  {summary.newlyVerifiedCount ?? 0}
                </p>
              </div>
            </div>
          )}

          {activeTab === 'expired_subs' && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-[#E9EDEF]">Automatic Subscription Expiry Sweep</h4>
                <p className="text-xs text-[#AEBAC1]">
                  Moves overdue active subscribers back to the Free Plan, preserves independent active Blue Badges, and records an audit entry.
                </p>
              </div>
              <button
                type="button"
                disabled={subActionBusy}
                onClick={handleSweepExpired}
                className="px-4 py-2 rounded-xl bg-amber-500 text-[#0B141A] text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${subActionBusy ? 'animate-spin' : ''}`} />
                <span>Run Auto-Expiry Sweep</span>
              </button>
            </div>
          )}

          <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-5 space-y-3">
            <h4 className="text-sm font-bold text-[#E9EDEF]">
              {activeTab === 'badges'
                ? 'Manual Grant / Revoke Blue Verified & VIP Badges'
                : 'Manual Grant / Renew / Extend / Revoke User Plan & Badge'}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={subTargetUid}
                onChange={(e) => setSubTargetUid(e.target.value)}
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="">Select user...</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email || u.handle})
                  </option>
                ))}
              </select>
              <select
                value={subGrantPlan}
                onChange={(e) => setSubGrantPlan(e.target.value as SubscriptionPlanId)}
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="free">Free (No Blue Badge)</option>
                <option value="blue_badge">Blue Badge (Activates Facebook-style Blue Verified Badge)</option>
                <option value="paid">Paid (Includes Blue Badge + Extra Features)</option>
                <option value="vip">VIP (Includes Blue Badge + Gold VIP Crown)</option>
                {Object.values(draftConfig.plans || {})
                  .filter((p) => p && p.id !== 'free' && p.id !== 'blue_badge' && p.id !== 'paid' && p.id !== 'vip')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Custom Plan · {p.enabled ? 'Active' : 'Disabled'})
                    </option>
                  ))}
              </select>
              <div className="space-y-1.5">
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={subDurationDays}
                  onChange={(e) => setSubDurationDays(Math.max(1, Number(e.target.value) || 30))}
                  placeholder="Duration days"
                  className="w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                />
                <div className="flex flex-wrap gap-1">
                  {DURATION_PRESETS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSubDurationDays(d)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        subDurationDays === d
                          ? 'bg-[#00A884] text-white'
                          : 'bg-[#111B21] text-[#8696A0] hover:text-white'
                      }`}
                    >
                      {d}d
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2 self-start">
                <button
                  type="button"
                  disabled={!subTargetUid || subActionBusy}
                  onClick={() => handleManageSubscription('grant', subTargetUid)}
                  className="flex-1 h-9 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-50"
                >
                  Grant Plan
                </button>
                <button
                  type="button"
                  disabled={!subTargetUid || subActionBusy}
                  onClick={() => handleManageSubscription('extend', subTargetUid)}
                  className="flex-1 h-9 rounded-xl bg-[#00A884] text-white text-xs font-bold disabled:opacity-50"
                >
                  Extend +{subDurationDays}d
                </button>
              </div>
            </div>
          </div>

          {/* Filter Bar for Verified Holders & Subscribers */}
          <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'blue_verified', label: 'Blue Verified' },
                  { id: 'paid', label: 'Paid' },
                  { id: 'vip', label: 'VIP' },
                  { id: 'premium', label: 'Premium' },
                  { id: 'suspended', label: 'Suspended' },
                  { id: 'expiring', label: 'Expiring ≤5d' },
                  { id: 'expired', label: 'Expired / Revoked' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSubFilterMode(f.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                    subFilterMode === f.id
                      ? 'bg-[#1877F2] text-white'
                      : 'bg-[#111B21] text-[#AEBAC1] hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={subSearchQuery}
                onChange={(e) => setSubSearchQuery(e.target.value)}
                placeholder="Search subscriber name, email, uid..."
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] overflow-hidden">
            {(() => {
              const nowMs = overview.nowMs || Date.now();
              const q = subSearchQuery.trim().toLowerCase();
              const filteredSubs = overview.subscriptions.filter((sub) => {
                const isVerifiedNow = isSubscriptionActiveWithBlueBadge(sub, nowMs);
                const planActive =
                  sub.status === 'active' &&
                  sub.planId !== 'free' &&
                  (!sub.expiresAtMs || sub.expiresAtMs > nowMs);
                const badgeSuspended = sub.badgeStatus === 'suspended';
                if (subFilterMode === 'blue_verified' && !isVerifiedNow) return false;
                if (subFilterMode === 'paid' && !(sub.planId === 'paid' && planActive)) return false;
                if (subFilterMode === 'vip' && !(sub.planId === 'vip' && planActive)) return false;
                if (subFilterMode === 'premium' && !(sub.planId === 'premium' && planActive)) return false;
                if (subFilterMode === 'suspended' && !(sub.status === 'suspended' || badgeSuspended)) return false;
                if (
                  subFilterMode === 'expiring' &&
                  !(planActive && sub.expiresAtMs > nowMs && sub.expiresAtMs - nowMs <= 5 * 86400000)
                ) {
                  return false;
                }
                if (subFilterMode === 'expired' && (planActive || isVerifiedNow)) return false;
                if (q) {
                  const hay = `${sub.displayName || ''} ${sub.email || ''} ${sub.uid} ${sub.planId} ${sub.badgeStatus || ''}`.toLowerCase();
                  if (!hay.includes(q)) return false;
                }
                return true;
              });

              if (filteredSubs.length === 0) {
                return (
                  <div className="p-8 text-center text-xs text-[#8696A0]">
                    No subscribers match this filter.
                  </div>
                );
              }

              return (
                <div className="divide-y divide-[#2A3942]">
                  {filteredSubs.map((sub) => {
                    const isVerifiedNow = isSubscriptionActiveWithBlueBadge(sub, nowMs);
                    const planActive =
                      sub.status === 'active' &&
                      sub.planId !== 'free' &&
                      (!sub.expiresAtMs || sub.expiresAtMs > nowMs);
                    const userHistoryOpen = historyUid === sub.uid;
                    const userReqs = overview.requests.filter((r) => r.uid === sub.uid);
                    const matchedUser = users.find((u) => u.id === sub.uid);
                    const badgeStatusLabel =
                      sub.badgeStatus || (isVerifiedNow ? 'active' : 'none');
                    const isBadgeBusy = badgeActionBusyUid === sub.uid;

                    return (
                      <div key={sub.uid} className="p-4 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            {sub.avatarUrl || matchedUser?.avatar ? (
                              <img
                                src={sub.avatarUrl || matchedUser?.avatar}
                                alt={sub.displayName || sub.uid}
                                referrerPolicy="no-referrer"
                                className="w-9 h-9 rounded-full object-cover shrink-0 border border-[#2A3942]"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-[#1877F2]/20 text-[#60A5FA] font-bold flex items-center justify-center shrink-0">
                                {(sub.displayName || sub.email || sub.uid).charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-[#E9EDEF]">
                                  {sub.displayName || matchedUser?.name || sub.uid}
                                </span>
                                {isVerifiedNow && <VerifiedBadge size="xs" />}
                                {sub.vipBadge && planActive && <VipBadge size="xs" />}
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    sub.status === 'suspended'
                                      ? 'bg-rose-500/20 text-rose-300'
                                      : sub.planId === 'vip' && planActive
                                        ? 'bg-amber-500/20 text-amber-300'
                                        : sub.planId === 'premium' && planActive
                                          ? 'bg-purple-500/20 text-purple-300'
                                          : (sub.planId === 'paid' || sub.planId === 'blue_badge') && planActive
                                            ? 'bg-[#1877F2]/20 text-[#60A5FA]'
                                            : 'bg-[#111B21] text-[#8696A0]'
                                  }`}
                                >
                                  {sub.planNameSnapshot || (sub.planId === 'blue_badge' ? 'Blue Badge' : sub.planId)} · {sub.status}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    badgeStatusLabel === 'active'
                                      ? 'bg-[#1877F2]/20 text-[#60A5FA]'
                                      : badgeStatusLabel === 'suspended'
                                        ? 'bg-rose-500/20 text-rose-300'
                                        : badgeStatusLabel === 'expired'
                                          ? 'bg-amber-500/20 text-amber-300'
                                          : 'bg-[#111B21] text-[#8696A0]'
                                  }`}
                                >
                                  Badge: {badgeStatusLabel}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#8696A0] tabular-nums">
                                {sub.email || sub.uid} · UID: <span className="font-mono text-[#AEBAC1]">{sub.uid.slice(0, 10)}</span> · Plan:{' '}
                                <span className="text-[#AEBAC1]">
                                  {sub.startedAtMs > 0 ? formatPlanDate(sub.startedAtMs) : '—'}
                                </span>{' '}
                                →{' '}
                                <span className="text-[#AEBAC1]">
                                  {sub.expiresAtMs > 0 ? formatPlanDate(sub.expiresAtMs) : 'None'}
                                </span>
                                {sub.expiresAtMs > 0 && planActive
                                  ? ` (${formatPlanCountdown(sub.expiresAtMs, nowMs)})`
                                  : ''}
                              </p>
                              {(sub.badgePurchaseDateMs || sub.badgeStartedAtMs || sub.badgeExpiresAtMs) && (
                                <p className="text-[10.5px] text-[#8696A0] tabular-nums">
                                  Badge Purchased:{' '}
                                  <span className="text-[#AEBAC1]">
                                    {sub.badgePurchaseDateMs ? formatPlanDate(sub.badgePurchaseDateMs) : '—'}
                                  </span>{' '}
                                  · Activated:{' '}
                                  <span className="text-[#AEBAC1]">
                                    {sub.badgeStartedAtMs ? formatPlanDate(sub.badgeStartedAtMs) : '—'}
                                  </span>{' '}
                                  · Badge Expiry:{' '}
                                  <span className="text-[#AEBAC1]">
                                    {sub.badgeExpiresAtMs ? formatPlanDate(sub.badgeExpiresAtMs) : 'Lifetime/With Plan'}
                                  </span>
                                  {sub.badgeSource ? ` · Source: ${sub.badgeSource}` : ''}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setHistoryUid(userHistoryOpen ? null : sub.uid)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-[#AEBAC1] hover:text-white font-semibold"
                            >
                              History ({userReqs.length})
                            </button>
                            {activeTab === 'badges' ? (
                              <>
                                {!isVerifiedNow && badgeStatusLabel !== 'suspended' && (
                                  <button
                                    type="button"
                                    disabled={isBadgeBusy}
                                    onClick={() => handleManageBadge('grant', sub.uid, 30)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#1877F2] text-white font-semibold disabled:opacity-50"
                                  >
                                    Grant +30d
                                  </button>
                                )}
                                {isVerifiedNow && (
                                  <button
                                    type="button"
                                    disabled={isBadgeBusy}
                                    onClick={() => handleManageBadge('extend', sub.uid, 30)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#111B21] border border-[#1877F2]/40 text-[#60A5FA] font-semibold disabled:opacity-50"
                                  >
                                    Badge +30d
                                  </button>
                                )}
                                {badgeStatusLabel === 'suspended' ? (
                                  <button
                                    type="button"
                                    disabled={isBadgeBusy}
                                    onClick={() => handleManageBadge('restore', sub.uid)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#25D366]/20 text-[#25D366] font-semibold disabled:opacity-50"
                                  >
                                    Restore Badge
                                  </button>
                                ) : isVerifiedNow ? (
                                  <button
                                    type="button"
                                    disabled={isBadgeBusy}
                                    onClick={() => handleManageBadge('suspend', sub.uid)}
                                    className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 font-semibold disabled:opacity-50"
                                  >
                                    Suspend Badge
                                  </button>
                                ) : null}
                                {(isVerifiedNow || badgeStatusLabel === 'suspended') && (
                                  <button
                                    type="button"
                                    disabled={isBadgeBusy}
                                    onClick={() => handleManageBadge('revoke', sub.uid)}
                                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 text-rose-400 font-semibold disabled:opacity-50"
                                  >
                                    Revoke Badge
                                  </button>
                                )}
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={subActionBusy}
                                  onClick={() => handleManageSubscription('extend', sub.uid, 30)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-[#25D366] font-semibold disabled:opacity-50"
                                >
                                  +30d
                                </button>
                                {sub.status === 'suspended' ? (
                                  <button
                                    type="button"
                                    disabled={subActionBusy}
                                    onClick={() => handleManageSubscription('restore', sub.uid)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#25D366]/20 text-[#25D366] font-semibold disabled:opacity-50"
                                  >
                                    Restore
                                  </button>
                                ) : planActive ? (
                                  <button
                                    type="button"
                                    disabled={subActionBusy}
                                    onClick={() => handleManageSubscription('suspend', sub.uid)}
                                    className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 font-semibold disabled:opacity-50"
                                  >
                                    Suspend
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  disabled={subActionBusy}
                                  onClick={() => handleManageSubscription('expire', sub.uid)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-amber-400 font-semibold disabled:opacity-50"
                                >
                                  Expire
                                </button>
                                <button
                                  type="button"
                                  disabled={subActionBusy}
                                  onClick={() => handleManageSubscription('revoke', sub.uid)}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 text-rose-400 font-semibold disabled:opacity-50"
                                >
                                  Revoke
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {userHistoryOpen && (
                          <div className="rounded-xl bg-[#111B21] border border-[#2A3942] p-3 space-y-2">
                            <p className="text-[11px] font-bold text-[#E9EDEF]">
                              Payment History for {sub.displayName || sub.uid}
                            </p>
                            {userReqs.length === 0 ? (
                              <p className="text-[11px] text-[#8696A0]">
                                Activated via Admin manual grant/adjustment (no manual payment submission records).
                              </p>
                            ) : (
                              <div className="space-y-1.5">
                                {userReqs.map((r) => (
                                  <div
                                    key={r.id}
                                    className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-t border-[#2A3942]/70 pt-1.5 tabular-nums"
                                  >
                                    <span className="text-[#AEBAC1]">
                                      {r.methodLabel || r.method.toUpperCase()} · {r.planId.toUpperCase()} ({r.billingCycle}) ·{' '}
                                      <span className="font-mono text-[#E9EDEF]">{r.transactionIdNorm}</span>
                                    </span>
                                    <span className="font-bold text-[#E9EDEF]">
                                      {formatBdt(r.amountBdt)} ·{' '}
                                      <span
                                        className={
                                          r.status === 'approved'
                                            ? 'text-[#25D366]'
                                            : r.status === 'rejected'
                                              ? 'text-rose-400'
                                              : 'text-sky-400'
                                        }
                                      >
                                        {r.status}
                                      </span>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* TAB: CENTRALIZED FEATURE & SETTING ACCESS CONTROL (VIP MATRIX) */}
      {activeTab === 'access_control' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#202C33] border border-amber-500/35 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-400" />
                <span>Centralized Feature &amp; Setting Access Control</span>
              </h4>
              <p className="text-xs text-[#AEBAC1] mt-0.5">
                Control who can access or toggle every feature and setting across Free, Paid, VIP, Premium, and Custom plans. Changes apply instantly in real time without app restart.
              </p>
            </div>
            <button
              type="button"
              disabled={policySavingKey === '__all__'}
              onClick={handleSaveAllPolicies}
              className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d] disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              {policySavingKey === '__all__' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Save All Policies</span>
            </button>
          </div>

          <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-3.5 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-[#8696A0]" />
            <input
              type="text"
              value={policySearchQuery}
              onChange={(e) => setPolicySearchQuery(e.target.value)}
              placeholder="Search feature or setting (e.g. animations, AI, themes, privacy)..."
              className="w-full h-8 bg-transparent text-xs text-[#E9EDEF] focus:outline-none"
            />
          </div>

          <div className="space-y-2.5">
            {Object.entries({ ...CLIENT_DEFAULT_ACCESS_POLICIES, ...draftPolicies })
              .filter(([key, pol]) => {
                const q = policySearchQuery.trim().toLowerCase();
                if (!q) return true;
                return (
                  key.toLowerCase().includes(q) ||
                  pol.label.toLowerCase().includes(q) ||
                  pol.category.toLowerCase().includes(q)
                );
              })
              .map(([key, pol]) => {
                const isSaving = policySavingKey === key || policySavingKey === '__all__';
                const allPlans = Object.values(draftConfig.plans || {});
                return (
                  <div
                    key={key}
                    className="rounded-2xl bg-[#202C33] border border-[#2A3942] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#E9EDEF]">{pol.label}</span>
                          <span className="px-2 py-0.5 rounded bg-[#111B21] text-[10px] font-semibold text-[#8696A0] uppercase">
                            {pol.category}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8696A0] mt-0.5">{pol.description || key}</p>
                      </div>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleSaveSinglePolicy(key, pol)}
                        className="px-3 py-1.5 rounded-lg bg-[#00A884] text-white text-xs font-semibold hover:bg-[#008f6f] disabled:opacity-50"
                      >
                        {policySavingKey === key ? 'Saving...' : 'Save'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="space-y-1 text-[11px] text-[#AEBAC1]">
                        <span className="font-semibold">Access Level</span>
                        <select
                          value={pol.accessLevel}
                          onChange={(e) => {
                            const nextLevel = e.target.value as FeatureAccessLevel;
                            setDraftPolicies((prev) => ({
                              ...prev,
                              [key]: { ...pol, accessLevel: nextLevel },
                            }));
                          }}
                          className="w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                        >
                          <option value="everyone">Everyone (Unlocked)</option>
                          <option value="free_only">Free Only</option>
                          <option value="paid_only">Paid Only (Paid / VIP / Premium)</option>
                          <option value="vip_only">VIP Only</option>
                          <option value="premium_only">Premium Only</option>
                          <option value="selected_plans">Selected Plans Only</option>
                          <option value="disabled">Disabled (Everyone)</option>
                        </select>
                      </label>

                      <label className="space-y-1 text-[11px] text-[#AEBAC1]">
                        <span className="font-semibold">Permission Mode</span>
                        <select
                          value={pol.permissionMode}
                          onChange={(e) => {
                            const nextMode = e.target.value as SettingPermissionMode;
                            setDraftPolicies((prev) => ({
                              ...prev,
                              [key]: { ...pol, permissionMode: nextMode },
                            }));
                          }}
                          className="w-full h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                        >
                          <option value="user_toggle">User Toggle (ON/OFF allowed)</option>
                          <option value="vip_toggle">VIP Toggle (Only VIP can toggle)</option>
                          <option value="admin_controlled">Admin Controlled</option>
                          <option value="read_only">Read Only</option>
                          <option value="locked">Locked</option>
                          <option value="disabled">Disabled</option>
                        </select>
                      </label>
                    </div>

                    {pol.accessLevel === 'selected_plans' && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {allPlans.map((plan) => {
                          const checked = (pol.allowedPlans || []).includes(plan.id);
                          return (
                            <button
                              key={plan.id}
                              type="button"
                              onClick={() => {
                                const current = pol.allowedPlans || [];
                                const next = checked
                                  ? current.filter((id) => id !== plan.id)
                                  : [...current, plan.id];
                                setDraftPolicies((prev) => ({
                                  ...prev,
                                  [key]: { ...pol, allowedPlans: next },
                                }));
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                                checked
                                  ? 'bg-[#1877F2]/25 border-[#1877F2] text-[#60A5FA]'
                                  : 'bg-[#111B21] border-[#2A3942] text-[#8696A0]'
                              }`}
                            >
                              {checked ? '✓ ' : ''}
                              {plan.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* TAB: SUBSCRIPTION SETTINGS (Merchant APIs + Audit Trail) */}
      {activeTab === 'settings' && (
        <div className="space-y-5">
          <NexusCheckoutAdminPanel
            isSuperAdmin={isSuperAdmin}
            onNotifyToast={notifyPanel}
            requireSensitiveConfirm={requireSensitiveConfirm}
          />

          <div className="rounded-2xl bg-[#202C33] border border-[#2A3942] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#2A3942] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#25D366]" />
              <h4 className="text-sm font-bold text-[#E9EDEF]">Billing &amp; Subscription Audit Logs</h4>
            </div>
            {overview.auditLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#8696A0]">
                No billing or subscription audit logs recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-[#2A3942]">
                {overview.auditLogs.map((log) => (
                  <div key={log.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="px-1.5 py-0.5 rounded bg-[#111B21] text-[#25D366] font-mono text-[10px] mr-2">
                        {log.action}
                      </span>
                      <span className="text-[#E9EDEF]">{log.details}</span>
                      <p className="text-[11px] text-[#8696A0] mt-0.5">
                        Actor: {log.actorEmail || log.actorUid}
                      </p>
                    </div>
                    <span className="text-[11px] text-[#8696A0] tabular-nums">
                      {new Date(log.createdAtMs).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reject / Details Modal */}
      {selectedRequest && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#202C33] border border-[#2A3942] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#E9EDEF]">
                {selectedRequest.status === 'pending'
                  ? 'Reject Manual Payment Request'
                  : 'Payment Submission Details'}
              </h4>
              <button
                type="button"
                onClick={() => setSelectedRequest(null)}
                className="p-1.5 rounded-lg text-[#8696A0] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl bg-[#111B21] p-3.5 text-xs space-y-1 text-[#AEBAC1]">
              <p>User: {selectedRequest.userName} ({selectedRequest.userEmail})</p>
              <p>Method: {selectedRequest.method.toUpperCase()} · Amount: {formatBdt(selectedRequest.amountBdt)}</p>
              <p>Sender: {selectedRequest.senderNumber} · TrxID: {selectedRequest.transactionIdNorm}</p>
              <p>Plan: {selectedRequest.planId.toUpperCase()} ({selectedRequest.billingCycle})</p>
            </div>
            {selectedRequest.status === 'pending' ? (
              <>
                <div>
                  <label className="block text-[11px] text-[#8696A0] mb-1">
                    Optional Rejection Reason (shown to user)
                  </label>
                  <textarea
                    rows={3}
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="e.g., Transaction ID not found or amount mismatch"
                    className="w-full p-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRequest(null)}
                    className="px-4 py-2 rounded-xl bg-[#111B21] text-xs text-[#AEBAC1]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={reviewBusyId === selectedRequest.id}
                    onClick={() => handleReviewRequest(selectedRequest, 'reject', rejectReason)}
                    className="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold"
                  >
                    Confirm Reject
                  </button>
                </div>
              </>
            ) : (
              <div className="text-xs text-[#8696A0]">
                Reviewed by: {selectedRequest.reviewedByEmail || 'Admin'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Live Interactive Purchase & Blue Badge Preview Modal */}
      {showPreviewModal && (
        <BlueBadgePurchaseModal
          isOpen
          previewMode
          onClose={() => setShowPreviewModal(false)}
          billingStatus={{
            ok: true,
            msRemaining: 0,
            nowMs: overview.nowMs || Date.now(),
            config: draftConfig,
            subscription: {
              uid: 'admin_preview',
              planId: 'free',
              status: 'active',
              startedAtMs: overview.nowMs || Date.now(),
              expiresAtMs: 0,
              billingCycle: 'monthly',
              vipBadge: false,
              blueVerified: false,
              verifiedAtMs: 0,
              updatedAtMs: overview.nowMs || Date.now(),
            },
            activePlanTier: draftConfig.plans.free,
            enabledFeatureKeys: draftConfig.features
              .filter((f) => f.enabled)
              .map((f) => f.key),
            quota: {
              uid: 'admin_preview',
              dayKey: '',
              monthKey: '',
              textToday: 0,
              textThisMonth: 0,
              imageToday: 0,
              updatedAtMs: overview.nowMs || Date.now(),
            },
            requests: [],
            expiringSoon: false,
          }}
          userName="Verified Member Preview"
          userHandle="@verified_preview"
          userAvatarColor="#1877F2"
          initialPlan="paid"
          onRefresh={async () => {}}
        />
      )}
    </div>
  );
};
