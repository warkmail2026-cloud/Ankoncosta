import React, { useEffect, useState } from 'react';
import { BadgeCheck, Crown, Gem } from 'lucide-react';
import type { SubscriptionPlanId } from '../types';
import {
  formatPlanCountdown,
  resolvePlanDisplayLabel,
} from '../services/planPaymentService';

interface SubscriptionPlanTagProps {
  planId?: SubscriptionPlanId | null;
  planName?: string | null;
  expiresAtMs?: number | null;
  onClick?: () => void;
  className?: string;
  align?: 'start' | 'center';
}

export const SubscriptionPlanTag: React.FC<SubscriptionPlanTagProps> = ({
  planId,
  planName,
  expiresAtMs = 0,
  onClick,
  className = '',
  align = 'start',
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const exp = Number(expiresAtMs || 0);
    if (!exp || exp <= 0) return;

    const remaining = exp - Date.now();
    if (remaining <= 0) return;

    // Trigger exact disappearance right when expiry arrives, plus keep countdown fresh
    const exactTimer = window.setTimeout(
      () => setNowMs(Date.now()),
      Math.min(2_147_000_000, remaining + 40)
    );
    const minuteTimer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => {
      window.clearTimeout(exactTimer);
      window.clearInterval(minuteTimer);
    };
  }, [expiresAtMs, planId, planName]);

  if (!planId || planId === 'free') return null;

  const exp = Number(expiresAtMs || 0);
  if (exp > 0 && nowMs >= exp) return null;

  const label = resolvePlanDisplayLabel(planId, planName);
  if (!label) return null;

  const expiryText = exp > 0 ? formatPlanCountdown(exp, nowMs) : '';

  const Icon =
    planId === 'vip' ? Crown : planId === 'blue_badge' ? BadgeCheck : Gem;

  const toneClass =
    planId === 'vip'
      ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
      : planId === 'blue_badge'
        ? 'border-[#1877F2]/30 bg-[#1877F2]/10 text-[#1877F2] dark:text-[#60A5FA]'
        : 'border-[#25D366]/30 bg-[#25D366]/10 text-[#008069] dark:text-[#25D366]';

  const iconColorClass =
    planId === 'vip'
      ? 'text-amber-500 dark:text-amber-400'
      : planId === 'blue_badge'
        ? 'text-[#1877F2] dark:text-[#60A5FA]'
        : 'text-[#00A884] dark:text-[#25D366]';

  const content = (
    <>
      <Icon className={`w-3 h-3 shrink-0 ${iconColorClass}`} aria-hidden="true" />
      <span className="truncate">{label}</span>
      {expiryText && expiryText !== 'Expired' && (
        <span className="opacity-75 font-normal shrink-0">· {expiryText}</span>
      )}
    </>
  );

  const baseClass = `inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium leading-tight max-w-full ${toneClass} ${
    align === 'center' ? 'justify-center' : ''
  } ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={exp > 0 ? `${label} · Expires ${new Date(exp).toLocaleString()}` : label}
        className={`${baseClass} hover:brightness-110 transition-all cursor-pointer`}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      title={exp > 0 ? `${label} · Expires ${new Date(exp).toLocaleString()}` : label}
      className={baseClass}
    >
      {content}
    </span>
  );
};
