import type {
  BadgeLifecycleStatus,
  EvaluatedFeatureEntitlement,
  FeatureAccessPolicy,
  SubscriptionPlanId,
  UserSubscriptionRecord,
} from '../types';

export const CLIENT_DEFAULT_ACCESS_POLICIES: Record<string, FeatureAccessPolicy> = {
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

export function resolveClientBadgeStatus(
  sub: Partial<UserSubscriptionRecord> | null | undefined,
  nowMs = Date.now()
): { status: BadgeLifecycleStatus; active: boolean; expiresAtMs: number } {
  if (!sub) return { status: 'none', active: false, expiresAtMs: 0 };
  const exp = typeof sub.badgeExpiresAtMs === 'number' && sub.badgeExpiresAtMs > 0 ? sub.badgeExpiresAtMs : 0;
  if (sub.badgeStatus === 'suspended') return { status: 'suspended', active: false, expiresAtMs: exp };
  if (sub.badgeStatus === 'revoked') return { status: 'revoked', active: false, expiresAtMs: exp };
  if (sub.badgeStatus === 'active') {
    if (exp > 0 && exp <= nowMs) return { status: 'expired', active: false, expiresAtMs: exp };
    return { status: 'active', active: true, expiresAtMs: exp };
  }
  if (sub.badgeStatus === 'expired') return { status: 'expired', active: false, expiresAtMs: exp };

  const activePaid =
    sub.status === 'active' &&
    Boolean(sub.planId && sub.planId !== 'free') &&
    (!sub.expiresAtMs || sub.expiresAtMs <= 0 || sub.expiresAtMs > nowMs);
  if (activePaid && sub.blueVerified !== false) {
    return { status: 'active', active: true, expiresAtMs: sub.expiresAtMs || 0 };
  }
  return { status: 'none', active: false, expiresAtMs: 0 };
}

export function evaluateClientPolicy(
  policy: FeatureAccessPolicy,
  effectivePlanId: SubscriptionPlanId,
  isSubActive: boolean
): EvaluatedFeatureEntitlement {
  const plan = isSubActive ? String(effectivePlanId || 'free').toLowerCase() : 'free';
  const isPaidTier = plan !== 'free' && plan !== 'blue_badge';
  const isVipTier = plan === 'vip';
  const isPremiumTier = plan === 'premium' || plan === 'vip';

  let allowed = true;
  let requiredLabel = 'All Users';
  let recommendedPlanId: SubscriptionPlanId = 'vip';
  let reason = '';

  switch (policy.accessLevel) {
    case 'everyone':
      allowed = true;
      break;
    case 'free_only':
      allowed = plan === 'free';
      requiredLabel = 'Free Plan';
      recommendedPlanId = 'free';
      if (!allowed) reason = 'Reserved for Free Plan accounts.';
      break;
    case 'paid_only':
      allowed = isPaidTier;
      requiredLabel = 'PAID PLAN ONLY';
      recommendedPlanId = 'paid';
      if (!allowed) reason = policy.lockedMessage || 'Upgrade to Paid, VIP, or Premium to unlock this feature.';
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
      if (!allowed) reason = policy.lockedMessage || `Available on: ${policy.allowedPlans.join(', ').toUpperCase()}.`;
      break;
    case 'disabled':
      allowed = false;
      requiredLabel = 'DISABLED BY ADMIN';
      recommendedPlanId = 'vip';
      reason = 'Disabled by an administrator.';
      break;
  }

  let canToggle = allowed;
  if (policy.permissionMode === 'disabled') {
    allowed = false;
    canToggle = false;
    requiredLabel = 'DISABLED BY ADMIN';
    reason = 'Disabled by administrator.';
  } else if (
    policy.permissionMode === 'locked' ||
    policy.permissionMode === 'read_only' ||
    policy.permissionMode === 'admin_controlled'
  ) {
    canToggle = false;
  } else if (policy.permissionMode === 'vip_toggle') {
    canToggle = allowed && isVipTier;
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
