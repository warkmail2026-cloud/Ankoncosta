import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../firebase';
import type {
  BadgeLifecycleStatus,
  EvaluatedFeatureEntitlement,
  FeatureAccessPolicy,
  SubscriptionPlanId,
  UserSubscriptionRecord,
} from '../types';
import {
  BillingStatusResponse,
  fetchBillingStatus,
  isSubscriptionActive,
} from '../services/planPaymentService';
import {
  CLIENT_DEFAULT_ACCESS_POLICIES,
  evaluateClientPolicy,
  resolveClientBadgeStatus,
} from '../services/entitlementEvaluator';

interface EntitlementContextValue {
  loading: boolean;
  uid: string | null;
  subscription: UserSubscriptionRecord | null;
  effectivePlanId: SubscriptionPlanId;
  isActivePaid: boolean;
  isVip: boolean;
  isPremium: boolean;
  badgeStatus: BadgeLifecycleStatus;
  hasBlueBadge: boolean;
  badgeExpiresAtMs: number;
  accessPolicies: Record<string, FeatureAccessPolicy>;
  entitlements: Record<string, EvaluatedFeatureEntitlement>;
  billingStatus: BillingStatusResponse | null;
  refresh: () => Promise<void>;
  checkAccess: (featureKey: string) => EvaluatedFeatureEntitlement;
  openUpgrade: (planId?: SubscriptionPlanId) => void;
}

const DEFAULT_CONTEXT: EntitlementContextValue = {
  loading: true,
  uid: null,
  subscription: null,
  effectivePlanId: 'free',
  isActivePaid: false,
  isVip: false,
  isPremium: false,
  badgeStatus: 'none',
  hasBlueBadge: false,
  badgeExpiresAtMs: 0,
  accessPolicies: CLIENT_DEFAULT_ACCESS_POLICIES,
  entitlements: {},
  billingStatus: null,
  refresh: async () => {},
  checkAccess: (featureKey: string) => {
    const policy = CLIENT_DEFAULT_ACCESS_POLICIES[featureKey];
    if (!policy) {
      return {
        key: featureKey,
        label: featureKey,
        allowed: true,
        canToggle: true,
        accessLevel: 'everyone',
        permissionMode: 'user_toggle',
        requiredLabel: 'All Users',
        recommendedPlanId: 'vip',
        reason: '',
      };
    }
    return evaluateClientPolicy(policy, 'free', false);
  },
  openUpgrade: () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus:open-upgrade-modal', { detail: { planId: 'vip' } }));
    }
  },
};

const EntitlementContext = createContext<EntitlementContextValue>(DEFAULT_CONTEXT);

export const EntitlementProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [uid, setUid] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [billingStatus, setBillingStatus] = useState<BillingStatusResponse | null>(null);
  const [liveSubDoc, setLiveSubDoc] = useState<UserSubscriptionRecord | null>(null);
  const [accessPolicies, setAccessPolicies] = useState<Record<string, FeatureAccessPolicy>>(
    CLIENT_DEFAULT_ACCESS_POLICIES
  );
  const [nowTick, setNowTick] = useState(() => Date.now());

  const refresh = useCallback(async () => {
    if (!auth.currentUser) {
      setBillingStatus(null);
      setLiveSubDoc(null);
      setLoading(false);
      return;
    }
    try {
      const status = await fetchBillingStatus({ silent: true });
      setBillingStatus(status);
      if (status.subscription) setLiveSubDoc(status.subscription);
      if (status.accessPolicies) {
        setAccessPolicies({
          ...CLIENT_DEFAULT_ACCESS_POLICIES,
          ...status.accessPolicies,
        });
      }
      setNowTick(Date.now());
    } catch {
      // Keep last server-verified snapshot on transient network hiccup; never grant fake VIP
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      if (!user) {
        setUid(null);
        setBillingStatus(null);
        setLiveSubDoc(null);
        setLoading(false);
        return;
      }
      setUid(user.uid);
      setLoading(true);
      void refresh();
    });
    return () => unsubAuth();
  }, [refresh]);

  // Real-time Firestore listener for user's own subscription + global access policies
  useEffect(() => {
    if (!uid) return;
    const unsubSub = onSnapshot(
      doc(db, 'user_subscriptions', uid),
      (snap) => {
        if (snap.exists()) {
          setLiveSubDoc(snap.data() as UserSubscriptionRecord);
          setNowTick(Date.now());
        } else {
          setLiveSubDoc(null);
        }
      },
      () => {}
    );
    const unsubCfg = onSnapshot(
      doc(db, 'app_config', 'plan_payment_config'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { accessPolicies?: Record<string, FeatureAccessPolicy> };
          if (data?.accessPolicies && typeof data.accessPolicies === 'object') {
            setAccessPolicies({
              ...CLIENT_DEFAULT_ACCESS_POLICIES,
              ...data.accessPolicies,
            });
          }
        }
      },
      () => {}
    );
    return () => {
      unsubSub();
      unsubCfg();
    };
  }, [uid]);

  // Listen for immediate unlock events triggered after approval/purchase/admin grant
  useEffect(() => {
    const onUpdated = () => {
      void refresh();
    };
    window.addEventListener('nexus:billing-updated', onUpdated);
    return () => window.removeEventListener('nexus:billing-updated', onUpdated);
  }, [refresh]);

  // Periodic minute ticker so expired plans/badges lock automatically without reload
  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const effectiveSubscription = liveSubDoc || billingStatus?.subscription || null;
  const isActivePaid = isSubscriptionActive(effectiveSubscription, nowTick);
  const effectivePlanId: SubscriptionPlanId = isActivePaid ? effectiveSubscription!.planId : 'free';
  const isVip = isActivePaid && effectivePlanId === 'vip';
  const isPremium = isActivePaid && (effectivePlanId === 'premium' || effectivePlanId === 'vip');

  const badge = useMemo(
    () => resolveClientBadgeStatus(effectiveSubscription, nowTick),
    [effectiveSubscription, nowTick]
  );

  const entitlements = useMemo(() => {
    const out: Record<string, EvaluatedFeatureEntitlement> = {};
    for (const [k, policy] of Object.entries(accessPolicies)) {
      out[k] = evaluateClientPolicy(policy, effectivePlanId, isActivePaid);
    }
    return out;
  }, [accessPolicies, effectivePlanId, isActivePaid]);

  const checkAccess = useCallback(
    (featureKey: string): EvaluatedFeatureEntitlement => {
      const existing = entitlements[featureKey];
      if (existing) return existing;
      const policy = accessPolicies[featureKey] || CLIENT_DEFAULT_ACCESS_POLICIES[featureKey];
      if (!policy) {
        return {
          key: featureKey,
          label: featureKey,
          allowed: true,
          canToggle: true,
          accessLevel: 'everyone',
          permissionMode: 'user_toggle',
          requiredLabel: 'All Users',
          recommendedPlanId: 'vip',
          reason: '',
        };
      }
      return evaluateClientPolicy(policy, effectivePlanId, isActivePaid);
    },
    [entitlements, accessPolicies, effectivePlanId, isActivePaid]
  );

  const openUpgrade = useCallback((planId: SubscriptionPlanId = 'vip') => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus:open-upgrade-modal', { detail: { planId } }));
    }
  }, []);

  const value = useMemo<EntitlementContextValue>(
    () => ({
      loading,
      uid,
      subscription: effectiveSubscription,
      effectivePlanId,
      isActivePaid,
      isVip,
      isPremium,
      badgeStatus: badge.status,
      hasBlueBadge: badge.active,
      badgeExpiresAtMs: badge.expiresAtMs,
      accessPolicies,
      entitlements,
      billingStatus,
      refresh,
      checkAccess,
      openUpgrade,
    }),
    [
      loading,
      uid,
      effectiveSubscription,
      effectivePlanId,
      isActivePaid,
      isVip,
      isPremium,
      badge.status,
      badge.active,
      badge.expiresAtMs,
      accessPolicies,
      entitlements,
      billingStatus,
      refresh,
      checkAccess,
      openUpgrade,
    ]
  );

  return <EntitlementContext.Provider value={value}>{children}</EntitlementContext.Provider>;
};

export function useEntitlements(): EntitlementContextValue {
  return useContext(EntitlementContext);
}

export function useFeatureAccess(featureKey: string): EvaluatedFeatureEntitlement & {
  openUpgrade: (planId?: SubscriptionPlanId) => void;
} {
  const ctx = useEntitlements();
  const res = ctx.checkAccess(featureKey);
  return {
    ...res,
    openUpgrade: () => ctx.openUpgrade(res.recommendedPlanId || 'vip'),
  };
}
