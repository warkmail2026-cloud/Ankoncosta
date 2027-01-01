export type BadgeLifecycleStatus = 'none' | 'active' | 'expired' | 'suspended' | 'revoked';

export type FeatureAccessLevel =
  | 'everyone'
  | 'free_only'
  | 'paid_only'
  | 'vip_only'
  | 'premium_only'
  | 'selected_plans'
  | 'disabled';

export type SettingPermissionMode =
  | 'admin_controlled'
  | 'user_toggle'
  | 'vip_toggle'
  | 'read_only'
  | 'locked'
  | 'disabled';

export interface FeatureAccessPolicy {
  key: string;
  label: string;
  description: string;
  category: 'themes' | 'ai' | 'privacy' | 'games' | 'cloud' | 'chat' | 'support' | 'settings';
  accessLevel: FeatureAccessLevel;
  allowedPlans: string[];
  permissionMode: SettingPermissionMode;
  lockedMessage?: string;
  updatedAtMs?: number;
  updatedByUid?: string;
}

export interface EvaluatedFeatureEntitlement {
  key: string;
  label: string;
  allowed: boolean;
  canToggle: boolean;
  accessLevel: FeatureAccessLevel;
  permissionMode: SettingPermissionMode;
  requiredLabel: string;
  recommendedPlanId: string;
  reason: string;
}

export interface PurchasedTermsSnapshot {
  planId: string;
  planName: string;
  priceBdt: number;
  currencyCode: string;
  durationDays: number;
  includedFeatureKeys: string[];
  blueVerified: boolean;
  vipBadge: boolean;
  purchasedAtMs: number;
}

export interface SubscriptionBadgeFields {
  planId: string;
  status: string;
  expiresAtMs: number;
  blueVerified?: boolean;
  vipBadge?: boolean;
  verifiedAtMs?: number;
  badgeStatus?: BadgeLifecycleStatus;
  badgeStartedAtMs?: number;
  badgeExpiresAtMs?: number;
  badgePurchaseDateMs?: number;
  badgeSource?: 'subscription' | 'blue_badge_plan' | 'admin_grant';
  badgeSuspendedReason?: string;
}

export const VALID_ACCESS_LEVELS = new Set<FeatureAccessLevel>([
  'everyone',
  'free_only',
  'paid_only',
  'vip_only',
  'premium_only',
  'selected_plans',
  'disabled',
]);

export const VALID_PERMISSION_MODES = new Set<SettingPermissionMode>([
  'admin_controlled',
  'user_toggle',
  'vip_toggle',
  'read_only',
  'locked',
  'disabled',
]);

export const VALID_POLICY_CATEGORIES = new Set<FeatureAccessPolicy['category']>([
  'themes',
  'ai',
  'privacy',
  'games',
  'cloud',
  'chat',
  'support',
  'settings',
]);

export const DEFAULT_FEATURE_ACCESS_POLICIES: Record<string, FeatureAccessPolicy> = {
  premium_themes: {
    key: 'premium_themes',
    label: 'Premium Themes & Wallpapers',
    description: 'Unlock exclusive chat wallpapers, dark palettes, and accent themes.',
    category: 'themes',
    accessLevel: 'everyone',
    allowedPlans: ['paid', 'vip', 'premium'],
    permissionMode: 'user_toggle',
  },
  profile_frames: {
    key: 'profile_frames',
    label: 'Profile Frames & Borders',
    description: 'Decorate profile avatars with glowing animated frames.',
    category: 'themes',
    accessLevel: 'everyone',
    allowedPlans: ['vip', 'premium'],
    permissionMode: 'user_toggle',
  },
  profile_animations: {
    key: 'profile_animations',
    label: 'Profile Animation Effects',
    description: 'Enable entrance, aurora, and floating effects on profile cards.',
    category: 'themes',
    accessLevel: 'vip_only',
    allowedPlans: ['vip', 'premium'],
    permissionMode: 'vip_toggle',
    lockedMessage: 'This feature is exclusively available to NEXUS VIP members.',
  },
  exclusive_chat_animations: {
    key: 'exclusive_chat_animations',
    label: 'Exclusive Chat Animations',
    description: 'Special message arrival springs, bubble effects, and snow/particle themes.',
    category: 'chat',
    accessLevel: 'everyone',
    allowedPlans: ['paid', 'vip', 'premium'],
    permissionMode: 'user_toggle',
  },
  ai_assistant: {
    key: 'ai_assistant',
    label: 'NEXUS AI Assistant',
    description: 'Access advanced AI chat assistant and higher daily prompt quotas.',
    category: 'ai',
    accessLevel: 'everyone',
    allowedPlans: ['paid', 'vip', 'premium'],
    permissionMode: 'user_toggle',
  },
  ai_companion: {
    key: 'ai_companion',
    label: 'AI Companion Mode',
    description: 'Personalized AI companion conversations and memory profiles.',
    category: 'ai',
    accessLevel: 'everyone',
    allowedPlans: ['vip', 'premium'],
    permissionMode: 'user_toggle',
  },
  smart_reply: {
    key: 'smart_reply',
    label: 'AI Smart Reply Suggestions',
    description: 'Instant one-tap contextual AI reply suggestions inside chats.',
    category: 'ai',
    accessLevel: 'everyone',
    allowedPlans: ['paid', 'vip', 'premium'],
    permissionMode: 'user_toggle',
  },
  advanced_privacy: {
    key: 'advanced_privacy',
    label: 'Advanced Privacy Controls',
    description: 'Ghost browsing, enhanced app lock, and granular visibility controls.',
    category: 'privacy',
    accessLevel: 'everyone',
    allowedPlans: ['paid', 'vip', 'premium'],
    permissionMode: 'user_toggle',
  },
  read_receipt_control: {
    key: 'read_receipt_control',
    label: 'Read Receipt & Seen Stealth',
    description: 'Hide blue ticks and online status independently per chat.',
    category: 'privacy',
    accessLevel: 'everyone',
    allowedPlans: ['vip', 'premium'],
    permissionMode: 'user_toggle',
  },
  premium_games: {
    key: 'premium_games',
    label: 'Premium Games & Tournaments',
    description: 'Exclusive arena modes, VIP tournaments, and custom rooms.',
    category: 'games',
    accessLevel: 'everyone',
    allowedPlans: ['paid', 'vip', 'premium'],
    permissionMode: 'user_toggle',
  },
  game_rewards: {
    key: 'game_rewards',
    label: 'Bonus Game XP Rewards',
    description: 'Earn boosted XP and exclusive collectibles from game wins.',
    category: 'games',
    accessLevel: 'everyone',
    allowedPlans: ['paid', 'vip', 'premium'],
    permissionMode: 'user_toggle',
  },
  nexus_cloud: {
    key: 'nexus_cloud',
    label: 'NEXUS Cloud Drive',
    description: 'Store and organize cloud backups, notes, and media files.',
    category: 'cloud',
    accessLevel: 'everyone',
    allowedPlans: ['paid', 'vip', 'premium'],
    permissionMode: 'user_toggle',
  },
  premium_storage: {
    key: 'premium_storage',
    label: 'Premium Storage Quota',
    description: 'Expanded attachment size limits and long-term cloud retention.',
    category: 'cloud',
    accessLevel: 'paid_only',
    allowedPlans: ['paid', 'vip', 'premium'],
    permissionMode: 'admin_controlled',
  },
  exclusive_chat_features: {
    key: 'exclusive_chat_features',
    label: 'Exclusive Chat Features',
    description: 'Pinned VIP banners, priority delivery badges, and custom voice cards.',
    category: 'chat',
    accessLevel: 'everyone',
    allowedPlans: ['vip', 'premium'],
    permissionMode: 'user_toggle',
  },
  vip_support: {
    key: 'vip_support',
    label: 'VIP Priority Support',
    description: 'Fast-lane Admin & support queue response priority.',
    category: 'support',
    accessLevel: 'vip_only',
    allowedPlans: ['vip', 'premium'],
    permissionMode: 'admin_controlled',
    lockedMessage: 'Priority VIP Support is exclusively available to NEXUS VIP members.',
  },
  premium_settings: {
    key: 'premium_settings',
    label: 'Premium Settings & Customization',
    description: 'Fine-tune advanced app layout, motion, and experimental controls.',
    category: 'settings',
    accessLevel: 'everyone',
    allowedPlans: ['paid', 'vip', 'premium'],
    permissionMode: 'user_toggle',
  },
};

export function normalizeAccessPolicies(raw: unknown): Record<string, FeatureAccessPolicy> {
  const out: Record<string, FeatureAccessPolicy> = {};
  for (const [k, def] of Object.entries(DEFAULT_FEATURE_ACCESS_POLICIES)) {
    out[k] = { ...def, allowedPlans: [...def.allowedPlans] };
  }
  if (!raw || typeof raw !== 'object') return out;
  const src = raw as Record<string, unknown>;
  for (const [rawKey, rawVal] of Object.entries(src)) {
    const key = String(rawKey || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{2,64}$/.test(key) || !rawVal || typeof rawVal !== 'object') continue;
    const v = rawVal as Record<string, unknown>;
    const base = out[key] || {
      key,
      label: typeof v.label === 'string' && v.label.trim() ? v.label.trim().slice(0, 80) : key.replace(/_/g, ' '),
      description: typeof v.description === 'string' ? v.description.trim().slice(0, 220) : '',
      category: 'settings' as const,
      accessLevel: 'everyone' as const,
      allowedPlans: ['vip'],
      permissionMode: 'user_toggle' as const,
    };
    const accessLevel = VALID_ACCESS_LEVELS.has(v.accessLevel as FeatureAccessLevel)
      ? (v.accessLevel as FeatureAccessLevel)
      : base.accessLevel;
    const permissionMode = VALID_PERMISSION_MODES.has(v.permissionMode as SettingPermissionMode)
      ? (v.permissionMode as SettingPermissionMode)
      : base.permissionMode;
    const category = VALID_POLICY_CATEGORIES.has(v.category as FeatureAccessPolicy['category'])
      ? (v.category as FeatureAccessPolicy['category'])
      : base.category;
    const allowedPlans = Array.isArray(v.allowedPlans)
      ? Array.from(
          new Set(
            v.allowedPlans
              .map((p) => String(p || '').trim().toLowerCase())
              .filter((p) => /^[a-z0-9_]{2,40}$/.test(p))
          )
        )
      : base.allowedPlans;
    out[key] = {
      key,
      label: typeof v.label === 'string' && v.label.trim() ? v.label.trim().slice(0, 80) : base.label,
      description: typeof v.description === 'string' ? v.description.trim().slice(0, 220) : base.description,
      category,
      accessLevel,
      allowedPlans,
      permissionMode,
      ...(typeof v.lockedMessage === 'string' && v.lockedMessage.trim()
        ? { lockedMessage: v.lockedMessage.trim().slice(0, 240) }
        : base.lockedMessage
          ? { lockedMessage: base.lockedMessage }
          : {}),
      ...(Number.isFinite(Number(v.updatedAtMs)) ? { updatedAtMs: Number(v.updatedAtMs) } : {}),
      ...(typeof v.updatedByUid === 'string' && v.updatedByUid ? { updatedByUid: v.updatedByUid } : {}),
    };
  }
  return out;
}

/**
 * Evaluates independent Blue Verified Badge lifecycle.
 * Badge validity can remain active or expire/suspend completely independently of VIP plan validity.
 */
export function resolveEffectiveBadge(
  sub: SubscriptionBadgeFields | null | undefined,
  nowMs = Date.now()
): {
  status: BadgeLifecycleStatus;
  active: boolean;
  expiresAtMs: number;
  expiredJustNow: boolean;
} {
  if (!sub) {
    return { status: 'none', active: false, expiresAtMs: 0, expiredJustNow: false };
  }

  const explicitStatus = sub.badgeStatus;
  const hasIndependentExpiry = typeof sub.badgeExpiresAtMs === 'number' && sub.badgeExpiresAtMs > 0;

  if (explicitStatus === 'suspended') {
    return {
      status: 'suspended',
      active: false,
      expiresAtMs: hasIndependentExpiry ? sub.badgeExpiresAtMs! : 0,
      expiredJustNow: false,
    };
  }
  if (explicitStatus === 'revoked') {
    return { status: 'revoked', active: false, expiresAtMs: sub.badgeExpiresAtMs || 0, expiredJustNow: false };
  }

  if (explicitStatus === 'active') {
    if (hasIndependentExpiry && sub.badgeExpiresAtMs! <= nowMs) {
      return {
        status: 'expired',
        active: false,
        expiresAtMs: sub.badgeExpiresAtMs!,
        expiredJustNow: true,
      };
    }
    return {
      status: 'active',
      active: true,
      expiresAtMs: hasIndependentExpiry ? sub.badgeExpiresAtMs! : 0,
      expiredJustNow: false,
    };
  }

  if (explicitStatus === 'expired') {
    return {
      status: 'expired',
      active: false,
      expiresAtMs: hasIndependentExpiry ? sub.badgeExpiresAtMs! : sub.expiresAtMs || 0,
      expiredJustNow: false,
    };
  }

  // Legacy record fallback: derive from subscription state
  const subPaidActive =
    sub.status === 'active' &&
    Boolean(sub.planId && sub.planId !== 'free') &&
    (sub.expiresAtMs === 0 || sub.expiresAtMs > nowMs);
  if (subPaidActive && sub.blueVerified !== false) {
    return {
      status: 'active',
      active: true,
      expiresAtMs: sub.expiresAtMs || 0,
      expiredJustNow: false,
    };
  }
  if (sub.status === 'expired' && (sub.verifiedAtMs || 0) > 0) {
    return { status: 'expired', active: false, expiresAtMs: sub.expiresAtMs || 0, expiredJustNow: false };
  }
  if (sub.status === 'revoked' && (sub.verifiedAtMs || 0) > 0) {
    return { status: 'revoked', active: false, expiresAtMs: sub.expiresAtMs || 0, expiredJustNow: false };
  }
  return { status: 'none', active: false, expiresAtMs: 0, expiredJustNow: false };
}

export function evaluateAccessPolicy(
  policy: FeatureAccessPolicy,
  effectivePlanId: string,
  isSubActive: boolean
): EvaluatedFeatureEntitlement {
  const plan = isSubActive ? String(effectivePlanId || 'free').toLowerCase() : 'free';
  const isPaidTier = plan !== 'free' && plan !== 'blue_badge';
  const isVipTier = plan === 'vip';
  const isPremiumTier = plan === 'premium' || plan === 'vip';

  let allowed = true;
  let requiredLabel = 'All Users';
  let recommendedPlanId = 'vip';
  let reason = '';

  switch (policy.accessLevel) {
    case 'everyone':
      allowed = true;
      requiredLabel = 'All Users';
      break;
    case 'free_only':
      allowed = plan === 'free';
      requiredLabel = 'Free Plan';
      recommendedPlanId = 'free';
      if (!allowed) reason = 'This option is reserved for Free Plan accounts.';
      break;
    case 'paid_only':
      allowed = isPaidTier;
      requiredLabel = 'PAID PLAN ONLY';
      recommendedPlanId = 'paid';
      if (!allowed) reason = policy.lockedMessage || 'Upgrade to a Paid, VIP, or Premium plan to unlock this feature.';
      break;
    case 'vip_only':
      allowed = isVipTier;
      requiredLabel = 'VIP PLAN ONLY';
      recommendedPlanId = 'vip';
      if (!allowed) reason = policy.lockedMessage || 'This feature is exclusively available to NEXUS VIP members.';
      break;
    case 'premium_only':
      allowed = isPremiumTier;
      requiredLabel = 'PREMIUM PLAN ONLY';
      recommendedPlanId = 'premium';
      if (!allowed) reason = policy.lockedMessage || 'Upgrade to NEXUS Premium or VIP to unlock this feature.';
      break;
    case 'selected_plans':
      allowed = policy.allowedPlans.map((p) => p.toLowerCase()).includes(plan);
      requiredLabel = policy.allowedPlans.length > 0 ? `${policy.allowedPlans.map((p) => p.toUpperCase()).join(' / ')} ONLY` : 'RESTRICTED';
      recommendedPlanId = policy.allowedPlans[0] || 'vip';
      if (!allowed) reason = policy.lockedMessage || `Available exclusively on: ${policy.allowedPlans.join(', ').toUpperCase()}.`;
      break;
    case 'disabled':
      allowed = false;
      requiredLabel = 'DISABLED BY ADMIN';
      recommendedPlanId = 'vip';
      reason = 'This feature has been disabled for everyone by an administrator.';
      break;
  }

  let canToggle = allowed;
  if (policy.permissionMode === 'disabled') {
    allowed = false;
    canToggle = false;
    requiredLabel = 'DISABLED BY ADMIN';
    reason = 'Disabled by administrator.';
  } else if (policy.permissionMode === 'locked' || policy.permissionMode === 'read_only' || policy.permissionMode === 'admin_controlled') {
    canToggle = false;
  } else if (policy.permissionMode === 'vip_toggle') {
    canToggle = allowed && isVipTier;
  } else if (policy.permissionMode === 'user_toggle') {
    canToggle = allowed;
  }

  return {
    key: policy.key,
    label: policy.label,
    allowed,
    canToggle,
    accessLevel: policy.accessLevel,
    permissionMode: policy.permissionMode,
    requiredLabel,
    recommendedPlanId,
    reason,
  };
}

export function evaluateAllEntitlements(
  sub: SubscriptionBadgeFields | null | undefined,
  policies: Record<string, FeatureAccessPolicy> | undefined,
  nowMs = Date.now()
): Record<string, EvaluatedFeatureEntitlement> {
  const isSubActive = Boolean(
    sub &&
      sub.status === 'active' &&
      sub.planId !== 'free' &&
      (sub.expiresAtMs === 0 || sub.expiresAtMs > nowMs)
  );
  const plan = isSubActive ? sub!.planId : 'free';
  const merged = normalizeAccessPolicies(policies);
  const out: Record<string, EvaluatedFeatureEntitlement> = {};
  for (const [k, policy] of Object.entries(merged)) {
    out[k] = evaluateAccessPolicy(policy, plan, isSubActive);
  }
  return out;
}

export function buildPurchasedTermsSnapshot(params: {
  planId: string;
  planName: string;
  priceBdt: number;
  currencyCode?: string;
  durationDays: number;
  features: Array<{ key: string; enabled: boolean; plans: string[] }>;
  blueVerified: boolean;
  vipBadge: boolean;
  nowMs?: number;
}): PurchasedTermsSnapshot {
  const includedFeatureKeys = params.features
    .filter((f) => f.enabled && f.plans.includes(params.planId))
    .map((f) => f.key);
  return {
    planId: params.planId,
    planName: params.planName,
    priceBdt: Math.max(0, Math.round(params.priceBdt)),
    currencyCode: params.currencyCode || 'BDT',
    durationDays: Math.max(1, Math.round(params.durationDays)),
    includedFeatureKeys,
    blueVerified: params.blueVerified,
    vipBadge: params.vipBadge,
    purchasedAtMs: params.nowMs || Date.now(),
  };
}
