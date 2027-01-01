import React from 'react';
import { Crown, Lock, Sparkles } from 'lucide-react';
import type { SubscriptionPlanId } from '../types';
import { useFeatureAccess } from '../contexts/EntitlementContext';

interface VipFeatureLockCardProps {
  featureKey: string;
  compact?: boolean;
  onUpgrade?: (planId?: SubscriptionPlanId) => void;
  className?: string;
}

export const VipFeatureLockCard: React.FC<VipFeatureLockCardProps> = ({
  featureKey,
  compact = false,
  onUpgrade,
  className = '',
}) => {
  const access = useFeatureAccess(featureKey);
  if (access.allowed) return null;

  const isDisabled = access.accessLevel === 'disabled' || access.permissionMode === 'disabled';
  const handleUpgrade = () => {
    if (onUpgrade) onUpgrade(access.recommendedPlanId || 'vip');
    else access.openUpgrade(access.recommendedPlanId || 'vip');
  };

  if (compact) {
    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs ${className}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="font-bold text-amber-300 uppercase tracking-wide">
            {access.requiredLabel}
          </span>
          <span className="text-[#AEBAC1] truncate hidden sm:inline">
            {access.reason}
          </span>
        </div>
        {!isDisabled && (
          <button
            type="button"
            onClick={handleUpgrade}
            className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 text-[#0B141A] text-[11px] font-black uppercase tracking-wide hover:brightness-110 transition shrink-0"
          >
            Upgrade to VIP
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl border border-amber-500/40 bg-gradient-to-br from-[#1C1608] via-[#111B21] to-[#0B141A] p-4 sm:p-5 text-center space-y-3 shadow-lg ${className}`}
    >
      <div className="mx-auto w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center">
        <Lock className="w-5 h-5 text-amber-400" />
      </div>
      <div className="space-y-1">
        <p className="inline-flex items-center gap-1.5 text-xs font-black tracking-wider uppercase text-amber-300">
          <Crown className="w-3.5 h-3.5" />
          <span>{access.requiredLabel}</span>
        </p>
        <p className="text-sm font-semibold text-[#E9EDEF]">{access.label}</p>
        <p className="text-xs text-[#AEBAC1] max-w-md mx-auto">
          {access.reason || 'This feature is exclusively available to NEXUS VIP members.'}
        </p>
      </div>
      {!isDisabled && (
        <button
          type="button"
          onClick={handleUpgrade}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#FDE047] via-amber-400 to-amber-500 text-[#0B141A] text-xs font-black uppercase tracking-wider shadow-[0_6px_20px_rgba(245,158,11,0.3)] hover:brightness-110 transition"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Upgrade to VIP</span>
        </button>
      )}
    </div>
  );
};

interface VipSettingRowProps {
  featureKey: string;
  children: (state: { allowed: boolean; canToggle: boolean; disabled: boolean }) => React.ReactNode;
  onUpgrade?: (planId?: SubscriptionPlanId) => void;
  className?: string;
}

export const VipSettingRow: React.FC<VipSettingRowProps> = ({
  featureKey,
  children,
  onUpgrade,
  className = '',
}) => {
  const access = useFeatureAccess(featureKey);
  const disabled = !access.allowed || !access.canToggle;

  return (
    <div className={`space-y-2 ${className}`}>
      <div className={disabled ? 'opacity-65 pointer-events-none select-none' : ''}>
        {children({ allowed: access.allowed, canToggle: access.canToggle, disabled })}
      </div>
      {!access.allowed && (
        <VipFeatureLockCard
          featureKey={featureKey}
          compact
          onUpgrade={onUpgrade}
        />
      )}
    </div>
  );
};
