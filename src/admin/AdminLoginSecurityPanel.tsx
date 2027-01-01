import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import {
  AdminSecurityLoginPolicy,
  AdminSecurityOverviewResponse,
  fetchAdminSecurityOverview,
  unblockLoginGuardKey,
  updateAdminSecurityPolicy,
} from '../services/securityCenterService';

interface AdminLoginSecurityPanelProps {
  isSuperAdmin: boolean;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void>;
}

export const AdminLoginSecurityPanel: React.FC<AdminLoginSecurityPanelProps> = ({
  isSuperAdmin,
}) => {
  const [overview, setOverview] = useState<AdminSecurityOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [unblockingKey, setUnblockingKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<AdminSecurityLoginPolicy>({
    maxFailedAttempts: 5,
    lockoutDurationSec: 300,
    captchaAfterFailures: 3,
    enforceCaptchaOnSuspicious: true,
    alertOnNewDevice: true,
    updatedAtMs: 0,
  });

  const loadOverview = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    setError('');
    try {
      const data = await fetchAdminSecurityOverview();
      setOverview(data);
      setDraft(data.policy);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load login protection telemetry.'
      );
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  if (!isSuperAdmin) {
    return null;
  }

  const handleSavePolicy = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const updated = await updateAdminSecurityPolicy({
        maxFailedAttempts: draft.maxFailedAttempts,
        lockoutDurationSec: draft.lockoutDurationSec,
        captchaAfterFailures: draft.captchaAfterFailures,
        enforceCaptchaOnSuspicious: draft.enforceCaptchaOnSuspicious,
        alertOnNewDevice: draft.alertOnNewDevice,
      });
      setDraft(updated);
      setOverview((prev) => (prev ? { ...prev, policy: updated } : prev));
      setNotice('Brute-force lockout & CAPTCHA threshold policy updated.');
      window.setTimeout(() => setNotice(''), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save protection policy.');
    } finally {
      setSaving(false);
    }
  };

  const handleUnblock = async (key: string) => {
    setUnblockingKey(key);
    setError('');
    try {
      await unblockLoginGuardKey(key);
      await loadOverview();
      setNotice('Temporary sign-in restriction cleared.');
      window.setTimeout(() => setNotice(''), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear lockout.');
    } finally {
      setUnblockingKey(null);
    }
  };

  return (
    <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[#25D366]" />
          <div>
            <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
              Brute-Force Protection, CAPTCHA &amp; Suspicious Login Defense
            </h3>
            <p className="text-xs text-[#8696A0]">
              Server-enforced 5-attempt progressive lockouts, anti-bot verification &amp; active blocks
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadOverview()}
          className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Telemetry</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl bg-[#25D366]/10 border border-[#25D366]/30 p-3 text-xs text-[#25D366] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Protection Capabilities Badges */}
      {overview && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35]">
            <p className="text-[#8696A0]">CAPTCHA Engine</p>
            <p className="font-semibold text-[#25D366] mt-0.5">
              {overview.capabilities.turnstileConfigured
                ? 'Cloudflare Turnstile + Server Fallback'
                : 'Built-in HMAC Server Challenge Active'}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35]">
            <p className="text-[#8696A0]">Tracked Failed Buckets</p>
            <p className="font-semibold text-[#E9EDEF] mt-0.5 tabular-nums">
              {overview.activeLocks.length} active
            </p>
          </div>
          <div className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35]">
            <p className="text-[#8696A0]">WebAuthn Passkeys</p>
            <p className="font-semibold text-[#53BDEB] mt-0.5">
              {overview.capabilities.webAuthnReady ? 'Cryptographic Server Verify Ready' : 'Disabled'}
            </p>
          </div>
        </div>
      )}

      {/* Configurable Policy Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <label className="text-xs text-[#8696A0]">
          Lockout threshold (failed attempts)
          <input
            type="number"
            min={3}
            max={12}
            value={draft.maxFailedAttempts}
            onChange={(e) =>
              setDraft((p) => ({
                ...p,
                maxFailedAttempts: Math.max(3, Math.min(12, Number(e.target.value) || 5)),
              }))
            }
            className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
          />
        </label>

        <label className="text-xs text-[#8696A0]">
          Base lockout window (seconds)
          <input
            type="number"
            min={60}
            max={3600}
            step={30}
            value={draft.lockoutDurationSec}
            onChange={(e) =>
              setDraft((p) => ({
                ...p,
                lockoutDurationSec: Math.max(60, Math.min(3600, Number(e.target.value) || 300)),
              }))
            }
            className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
          />
        </label>

        <label className="text-xs text-[#8696A0]">
          Require CAPTCHA after failures
          <input
            type="number"
            min={2}
            max={10}
            value={draft.captchaAfterFailures}
            onChange={(e) =>
              setDraft((p) => ({
                ...p,
                captchaAfterFailures: Math.max(2, Math.min(10, Number(e.target.value) || 3)),
              }))
            }
            className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-xs text-[#E9EDEF]">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.enforceCaptchaOnSuspicious}
              onChange={(e) =>
                setDraft((p) => ({ ...p, enforceCaptchaOnSuspicious: e.target.checked }))
              }
              className="w-4 h-4 accent-[#25D366]"
            />
            <span>Enforce CAPTCHA on repeated failures</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.alertOnNewDevice}
              onChange={(e) =>
                setDraft((p) => ({ ...p, alertOnNewDevice: e.target.checked }))
              }
              className="w-4 h-4 accent-[#25D366]"
            />
            <span>Log unrecognized IP / new device alerts</span>
          </label>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSavePolicy()}
          className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{saving ? 'Saving...' : 'Save Brute-Force Policy'}</span>
        </button>
      </div>

      {/* Active Lockouts */}
      <div className="space-y-2 pt-2 border-t border-[#222E35]">
        <h4 className="text-xs font-bold text-[#E9EDEF]">Active Temporary Lockouts &amp; Watchlist</h4>
        {!overview || overview.activeLocks.length === 0 ? (
          <p className="text-xs text-[#8696A0]">No active sign-in lockouts right now.</p>
        ) : (
          <div className="space-y-2">
            {overview.activeLocks.map((item) => (
              <div
                key={item.key}
                className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#E9EDEF]">{item.maskedEmail}</span>
                    {item.locked && (
                      <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-semibold">
                        Locked · {item.remainingLockSec}s left
                      </span>
                    )}
                    {!item.locked && item.suspicious && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold">
                        CAPTCHA Active
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#8696A0] mt-0.5">
                    IP: {item.ipAddress} · Failed attempts: {item.failCount}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={unblockingKey === item.key}
                  onClick={() => void handleUnblock(item.key)}
                  className="px-3 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#25D366] inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>{unblockingKey === item.key ? 'Clearing...' : 'Unblock'}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Server Threat Telemetry */}
      {overview && overview.recentEvents.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-[#222E35]">
          <h4 className="text-xs font-bold text-[#E9EDEF] flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
            <span>Recent Security Defense Events</span>
          </h4>
          <div className="space-y-1.5 max-h-52 overflow-y-auto custom-scrollbar">
            {overview.recentEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[#0B141A] text-xs"
              >
                <div className="min-w-0">
                  <p className="text-[#E9EDEF] font-medium truncate">
                    {ev.maskedTarget} — {ev.detail}
                  </p>
                  <p className="text-[11px] text-[#8696A0]">
                    {ev.kind} · IP: {ev.ipAddress}
                  </p>
                </div>
                <span className="text-[11px] text-[#8696A0] shrink-0 tabular-nums">
                  {new Date(ev.createdAtMs).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
