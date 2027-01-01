import React, { useMemo, useRef, useState } from 'react';
import { Fingerprint, KeyRound, Lock, Phone, ShieldCheck } from 'lucide-react';
import { auth } from '../firebase';
import { PasskeyCredentialRecord, UserProfile } from '../types';
import {
  BiometricCapabilities,
  verifySensitiveActionAuth,
} from '../services/securityCenterService';
import { useScrollRestoration } from '../hooks/useScrollRestoration';

interface DeviceVerificationViewProps {
  uid: string;
  profile: UserProfile;
  userEmail: string;
  userPhone: string;
  deviceName: string;
  ipAddress: string;
  isSuspiciousIp: boolean;
  appLockPinHash?: string;
  totpEnabled: boolean;
  passkeys: PasskeyCredentialRecord[];
  bioCaps: BiometricCapabilities | null;
  onVerified: (methodLabel: string) => Promise<void> | void;
  onLogout: () => Promise<void> | void;
}

type AltMethod = 'pin' | 'totp' | 'password' | 'google' | 'phone';

export const DeviceVerificationView: React.FC<DeviceVerificationViewProps> = ({
  uid,
  profile,
  userEmail,
  userPhone,
  deviceName,
  ipAddress,
  isSuspiciousIp,
  appLockPinHash,
  totpEnabled,
  passkeys,
  bioCaps,
  onVerified,
  onLogout,
}) => {
  const hasPasswordProvider = Boolean(
    auth.currentUser?.providerData?.some((p) => p.providerId === 'password')
  );
  const hasGoogleProvider = Boolean(
    auth.currentUser?.providerData?.some((p) => p.providerId === 'google.com')
  );

  const availableMethods = useMemo<AltMethod[]>(() => {
    const list: AltMethod[] = [];
    if (totpEnabled) list.push('totp');
    if (appLockPinHash) list.push('pin');
    if (userEmail && hasPasswordProvider) list.push('password');
    if (hasGoogleProvider) list.push('google');
    if (list.length === 0 && userPhone) list.push('phone');
    return list;
  }, [totpEnabled, appLockPinHash, userEmail, hasPasswordProvider, hasGoogleProvider, userPhone]);

  const [selectedMethod, setSelectedMethod] = useState<AltMethod>(
    () => availableMethods[0] || (hasGoogleProvider ? 'google' : 'password')
  );
  const [secretInput, setSecretInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canOfferPasskey = passkeys.length > 0 && Boolean(bioCaps?.canUseGet);
  const verifyScrollRef = useRef<HTMLDivElement>(null);
  useScrollRestoration([], verifyScrollRef);

  const handlePasskeyVerify = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await verifySensitiveActionAuth({
        uid,
        method: 'passkey',
        passkeys,
      });
      await onVerified('Passkey');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Passkey verification could not be completed. Use another verification option below.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAltSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await verifySensitiveActionAuth({
        uid,
        method: selectedMethod,
        secret: secretInput,
        appLockPinHash,
        expectedPhone: userPhone,
      });
      const label =
        selectedMethod === 'totp'
          ? 'Authenticator 2FA'
          : selectedMethod === 'pin'
            ? 'App Lock PIN'
            : selectedMethod === 'password'
              ? 'Account Password'
              : selectedMethod === 'google'
                ? 'Google Sign-In'
                : 'Phone Confirmation';
      await onVerified(label);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed. Please check your input.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={verifyScrollRef} className="fixed inset-0 z-[90] h-dvh w-full max-w-full overflow-y-auto overflow-x-hidden ios-scroll safe-top safe-bottom-bar safe-x bg-[#0B141A] text-[#E9EDEF] flex flex-col items-center p-5 sm:p-6 text-center">
      <div className="my-auto w-full max-w-xs flex flex-col items-center py-4">
      <div className="w-16 h-16 rounded-full bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center mb-5 shrink-0">
        <ShieldCheck className="w-7 h-7 text-[#25D366]" />
      </div>

      <h2 className="text-xl font-display font-bold">Verify New Device</h2>
      <p className="text-sm text-[#8696A0] mt-1.5 max-w-xs break-words">
        New sign-in detected for {profile.name} on <span className="text-[#E9EDEF] font-medium">{deviceName}</span>.
      </p>
      {(isSuspiciousIp || (ipAddress && ipAddress !== 'unknown' && ipAddress !== 'client-direct')) && (
        <p className="text-[11px] text-[#8696A0] mt-1">
          {isSuspiciousIp ? 'Unrecognized IP: ' : 'IP: '}
          <span className="font-mono text-[#D1D7DB]">{ipAddress}</span>
        </p>
      )}

      <div className="w-full max-w-xs mt-6 space-y-3">
        {canOfferPasskey && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePasskeyVerify()}
            className="w-full py-3 px-4 rounded-full bg-[#202C33] border border-[#2A3942] text-[#E9EDEF] font-semibold text-xs flex items-center justify-center gap-2 hover:bg-[#2A3942] transition-colors disabled:opacity-50"
          >
            <Fingerprint className="w-4 h-4 text-[#25D366]" />
            <span>Verify with Fingerprint / Face Lock Passkey</span>
          </button>
        )}

        {availableMethods.length > 1 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
            {availableMethods.map((m) => {
              const active = selectedMethod === m;
              const label =
                m === 'totp'
                  ? '2FA Code'
                  : m === 'pin'
                    ? 'PIN'
                    : m === 'password'
                      ? 'Password'
                      : m === 'google'
                        ? 'Google'
                        : 'Phone';
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setSelectedMethod(m);
                    setSecretInput('');
                    setError(null);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/40'
                      : 'bg-[#111B21] text-[#8696A0] border border-[#2A3942] hover:text-[#E9EDEF]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        <form onSubmit={handleAltSubmit} className="space-y-3">
          {selectedMethod === 'pin' && (
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              autoFocus
              value={secretInput}
              onChange={(e) => {
                setSecretInput(e.target.value.replace(/[^\d]/g, ''));
                setError(null);
              }}
              placeholder="Enter App Lock PIN"
              aria-label="App Lock PIN"
              className="w-full h-11 px-4 rounded-2xl bg-[#111B21] border border-[#2A3942] text-center text-base tracking-[0.35em] text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
            />
          )}

          {selectedMethod === 'totp' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-center gap-1.5 text-xs text-[#8696A0]">
                <KeyRound className="w-3.5 h-3.5 text-[#25D366]" />
                <span>6-digit Authenticator or Backup Code</span>
              </div>
              <input
                type="text"
                autoFocus
                value={secretInput}
                onChange={(e) => {
                  setSecretInput(e.target.value);
                  setError(null);
                }}
                placeholder="123456 or AAAAA-BBBBB"
                aria-label="Authenticator verification code"
                className="w-full h-11 px-4 rounded-2xl bg-[#111B21] border border-[#2A3942] text-center text-sm font-mono text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>
          )}

          {selectedMethod === 'password' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-center gap-1.5 text-xs text-[#8696A0]">
                <Lock className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Confirm your account password</span>
              </div>
              <input
                type="password"
                autoFocus
                value={secretInput}
                onChange={(e) => {
                  setSecretInput(e.target.value);
                  setError(null);
                }}
                placeholder="Enter account password"
                aria-label="Account password"
                className="w-full h-11 px-4 rounded-2xl bg-[#111B21] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>
          )}

          {selectedMethod === 'phone' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-center gap-1.5 text-xs text-[#8696A0]">
                <Phone className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Confirm linked phone number</span>
              </div>
              <input
                type="tel"
                autoFocus
                value={secretInput}
                onChange={(e) => {
                  setSecretInput(e.target.value);
                  setError(null);
                }}
                placeholder="+8801XXXXXXXXX"
                aria-label="Linked phone number"
                className="w-full h-11 px-4 rounded-2xl bg-[#111B21] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={busy || (selectedMethod !== 'google' && !secretInput.trim())}
            className="w-full py-3 rounded-full bg-[#25D366] text-[#0B141A] font-semibold text-sm hover:bg-[#20bd5a] transition-colors disabled:opacity-50"
          >
            {busy
              ? 'Verifying...'
              : selectedMethod === 'google'
                ? 'Verify with Google Sign-In'
                : 'Trust This Device'}
          </button>
        </form>

        {error && (
          <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
            {error}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={() => void onLogout()}
        className="mt-5 text-xs text-[#8696A0] hover:text-[#E9EDEF] transition-colors py-2"
      >
        Log out
      </button>
      </div>
    </div>
  );
};
