import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Fingerprint,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Usb,
  X,
} from 'lucide-react';
import {
  PasskeyCredentialRecord,
  SecurityEventRecord,
  SecuritySessionRecord,
  TotpStatusRecord,
} from '../types';
import {
  acknowledgeSecurityEvent,
  BiometricCapabilities,
  BiometricKind,
  buildTotpUri,
  changeAccountPasswordWithReauth,
  disableTotpForUser,
  enableTotpForUser,
  fetchWebAuthnServerConfig,
  generateBase32Secret,
  generateQrDataUrl,
  getBiometricCapabilities,
  PRODUCTION_PASSKEY_ORIGIN,
  registerPasskeyCredential,
  removePasskeyCredential,
  renamePasskeyCredential,
  revokeAllOtherSessions,
  setPasskeyEnabledForUser,
  WebAuthnServerConfig,
  subscribeSecurityEvents,
  subscribeSecuritySessions,
  subscribeUserPasskeys,
  subscribeUserSecurity,
  syncAllPasskeysToServerIndex,
  verifyPasskeyAssertion,
  verifySensitiveActionAuth,
} from '../services/securityCenterService';
import { auth } from '../firebase';
import { useBackOverlay } from '../contexts/NavigationContext';
import { Ai360UserSafetySection } from './Ai360UserSafetySection';

interface SecurityCenterViewProps {
  uid: string;
  email: string;
  displayName: string;
  title?: string;
  appLockPinHash?: string;
  userPhone?: string;
  passkeyEnabled?: boolean;
  onTogglePasskeyEnabled?: (enabled: boolean) => Promise<void> | void;
}

type RemoveAuthMethod = 'pin' | 'totp' | 'password' | 'passkey' | 'google' | 'phone';

export const SecurityCenterView: React.FC<SecurityCenterViewProps> = ({
  uid,
  email,
  displayName,
  title = 'Security Center',
  appLockPinHash,
  userPhone,
  passkeyEnabled,
  onTogglePasskeyEnabled,
}) => {
  const [totpStatus, setTotpStatus] = useState<
    TotpStatusRecord & { minValidSessionMs: number; passkeyEnabled?: boolean }
  >({
    enabled: false,
    remainingBackupCodes: 0,
    minValidSessionMs: 0,
  });
  const [passkeys, setPasskeys] = useState<PasskeyCredentialRecord[]>([]);
  const [sessions, setSessions] = useState<SecuritySessionRecord[]>([]);
  const [events, setEvents] = useState<SecurityEventRecord[]>([]);
  const [bioCaps, setBioCaps] = useState<BiometricCapabilities | null>(null);

  // TOTP enrollment state
  const [setupSecret, setSetupSecret] = useState('');
  const [setupQrUrl, setSetupQrUrl] = useState('');
  const [totpInput, setTotpInput] = useState('');
  const [generatedBackupCodes, setGeneratedBackupCodes] = useState<string[]>([]);
  const [totpBusy, setTotpBusy] = useState(false);

  // Passkey state
  const [passkeyKind, setPasskeyKind] = useState<BiometricKind>('fingerprint');
  const [passkeyLabel, setPasskeyLabel] = useState('Fingerprint Passkey');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyFailed, setPasskeyFailed] = useState(false);
  const [webAuthnConfig, setWebAuthnConfig] = useState<WebAuthnServerConfig | null>(null);
  const [pendingDeletePasskey, setPendingDeletePasskey] = useState<PasskeyCredentialRecord | null>(null);
  const [editingPasskeyId, setEditingPasskeyId] = useState<string | null>(null);
  const [editingPasskeyLabel, setEditingPasskeyLabel] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [removeAuthMethod, setRemoveAuthMethod] = useState<RemoveAuthMethod>('pin');
  const [removeAuthSecret, setRemoveAuthSecret] = useState('');
  const [removeAuthError, setRemoveAuthError] = useState<string | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  useBackOverlay(
    Boolean(pendingDeletePasskey) && !removeBusy,
    () => {
      setPendingDeletePasskey(null);
      setRemoveAuthSecret('');
      setRemoveAuthError(null);
    },
    'security-delete-passkey'
  );

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [refreshingStatus, setRefreshingStatus] = useState(false);

  const handleRefreshPasskeyStatus = async () => {
    setRefreshingStatus(true);
    try {
      const [caps, cfg] = await Promise.all([
        getBiometricCapabilities(),
        fetchWebAuthnServerConfig(),
      ]);
      setBioCaps(caps);
      setWebAuthnConfig(cfg);
      if (uid && passkeys.length > 0) {
        const synced = await syncAllPasskeysToServerIndex(uid, passkeys, true);
        if (synced.ok) {
          showNotice(
            'ok',
            synced.cloudSynced > 0
              ? `Synced ${synced.synced} passkey${synced.synced === 1 ? '' : 's'} to server & cloud index.`
              : `Passkeys refreshed (${synced.synced} indexed locally; configure Firebase Service Account on Netlify for cross-container cloud login lookup).`
          );
        } else {
          showNotice('err', 'Could not sync passkeys to the server right now. Check your connection.');
        }
      } else {
        showNotice('ok', 'Passkey diagnostics refreshed.');
      }
    } finally {
      setRefreshingStatus(false);
    }
  };

  useEffect(() => {
    void getBiometricCapabilities().then(setBioCaps);
    void fetchWebAuthnServerConfig().then(setWebAuthnConfig);
  }, []);

  useEffect(() => {
    if (!uid) return;
    const unsubSec = subscribeUserSecurity(uid, setTotpStatus);
    const unsubPk = subscribeUserPasskeys(
      uid,
      (list) => {
        setPasskeys(list);
        if (list.length > 0) {
          void syncAllPasskeysToServerIndex(uid, list);
        }
      },
      () => {
        showNotice('err', 'Unable to load passkeys from database right now.');
      }
    );
    const unsubSess = subscribeSecuritySessions(uid, setSessions);
    const unsubEv = subscribeSecurityEvents(uid, setEvents);
    return () => {
      unsubSec();
      unsubPk();
      unsubSess();
      unsubEv();
    };
  }, [uid]);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setStatusBanner({ type, text });
    window.setTimeout(() => {
      setStatusBanner((cur) => (cur?.text === text ? null : cur));
    }, 5000);
  };

  const handleStartTotpSetup = async () => {
    const secret = generateBase32Secret(20);
    const uri = buildTotpUri({ secretBase32: secret, accountLabel: email || uid });
    const qrUrl = await generateQrDataUrl(uri);
    setSetupSecret(secret);
    setSetupQrUrl(qrUrl);
    setTotpInput('');
    setGeneratedBackupCodes([]);
  };

  const handleVerifyAndEnableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupSecret || !totpInput.trim()) return;
    setTotpBusy(true);
    try {
      const { backupCodes } = await enableTotpForUser({
        uid,
        secretBase32: setupSecret,
        verificationCode: totpInput.trim(),
      });
      setGeneratedBackupCodes(backupCodes);
      setSetupSecret('');
      setSetupQrUrl('');
      setTotpInput('');
      showNotice('ok', 'Two-Factor Authentication (TOTP) enabled. Save your backup recovery codes now.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to verify authenticator code.');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleDisableTotp = async () => {
    setTotpBusy(true);
    try {
      await disableTotpForUser(uid);
      setGeneratedBackupCodes([]);
      showNotice('ok', 'Two-Factor Authentication disabled.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to disable 2FA.');
    } finally {
      setTotpBusy(false);
    }
  };

  const hasPasswordProvider = Boolean(
    auth.currentUser?.providerData?.some((p) => p.providerId === 'password')
  );
  const hasGoogleProvider = Boolean(
    auth.currentUser?.providerData?.some((p) => p.providerId === 'google.com')
  );
  const availableRemoveMethods: RemoveAuthMethod[] = [
    ...(appLockPinHash ? (['pin'] as RemoveAuthMethod[]) : []),
    ...(totpStatus.enabled ? (['totp'] as RemoveAuthMethod[]) : []),
    ...(hasPasswordProvider ? (['password'] as RemoveAuthMethod[]) : []),
    ...(hasGoogleProvider ? (['google'] as RemoveAuthMethod[]) : []),
    ...(bioCaps?.canUseGet && passkeys.length > 0 ? (['passkey'] as RemoveAuthMethod[]) : []),
    ...(!appLockPinHash &&
    !totpStatus.enabled &&
    !hasPasswordProvider &&
    !hasGoogleProvider &&
    (userPhone || auth.currentUser?.phoneNumber)
      ? (['phone'] as RemoveAuthMethod[])
      : []),
  ];

  const handleOpenRemovePasskey = (pk: PasskeyCredentialRecord) => {
    setPendingDeletePasskey(pk);
    setRemoveAuthMethod(availableRemoveMethods[0] || 'password');
    setRemoveAuthSecret('');
    setRemoveAuthError(null);
  };

  const handleStartRenamePasskey = (pk: PasskeyCredentialRecord) => {
    setEditingPasskeyId(pk.id);
    setEditingPasskeyLabel(pk.label);
  };

  const handleSaveRenamePasskey = async (pk: PasskeyCredentialRecord) => {
    const trimmed = editingPasskeyLabel.trim();
    if (!trimmed) {
      showNotice('err', 'Passkey name cannot be empty.');
      return;
    }
    if (trimmed === pk.label) {
      setEditingPasskeyId(null);
      return;
    }
    setRenameBusy(true);
    try {
      const updated = await renamePasskeyCredential(
        uid,
        pk.id,
        pk.label,
        trimmed,
        pk.credentialIdB64
      );
      setEditingPasskeyId(null);
      showNotice('ok', `Passkey renamed to "${updated}".`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to rename passkey.');
    } finally {
      setRenameBusy(false);
    }
  };

  const handleConfirmRemovePasskey = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!pendingDeletePasskey || removeBusy) return;
    setRemoveBusy(true);
    setRemoveAuthError(null);
    try {
      await verifySensitiveActionAuth({
        uid,
        method: removeAuthMethod,
        secret: removeAuthSecret,
        appLockPinHash,
        passkeys,
        expectedPhone: userPhone,
      });
      await removePasskeyCredential(
        uid,
        pendingDeletePasskey.id,
        pendingDeletePasskey.label,
        pendingDeletePasskey.credentialIdB64
      );
      showNotice('ok', `Passkey "${pendingDeletePasskey.label}" removed.`);
      setPendingDeletePasskey(null);
      setRemoveAuthSecret('');
    } catch (err) {
      setRemoveAuthError(
        err instanceof Error ? err.message : 'Authentication failed. Passkey was not removed.'
      );
      void getBiometricCapabilities().then(setBioCaps);
    } finally {
      setRemoveBusy(false);
    }
  };

  const handleRegisterPasskey = async (
    authType: 'platform' | 'cross-platform' | 'any',
    explicitKind?: BiometricKind
  ) => {
    setPasskeyBusy(true);
    setPasskeyFailed(false);
    const kindToUse: BiometricKind =
      explicitKind ||
      (authType === 'cross-platform'
        ? 'security_key'
        : passkeyKind === 'security_key'
          ? 'fingerprint'
          : passkeyKind);
    const fallbackLabel =
      authType === 'any'
        ? 'Google Password Manager Passkey'
        : kindToUse === 'face'
          ? 'Face Lock Passkey'
          : kindToUse === 'fingerprint'
            ? 'Fingerprint Passkey'
            : authType === 'platform'
              ? 'Biometric Passkey'
              : 'Security Key';
    try {
      await registerPasskeyCredential({
        uid,
        email,
        displayName,
        label: passkeyLabel.trim() || fallbackLabel,
        authenticatorType: authType,
        biometricKind: kindToUse,
        existingCredentials: passkeys,
      });
      showNotice('ok', `${fallbackLabel} verified and saved securely via WebAuthn.`);
      void getBiometricCapabilities().then(setBioCaps);
      void fetchWebAuthnServerConfig().then(setWebAuthnConfig);
    } catch (err) {
      setPasskeyFailed(true);
      showNotice(
        'err',
        err instanceof Error
          ? err.message
          : 'Passkey registration could not be completed on this device.'
      );
      void getBiometricCapabilities().then(setBioCaps);
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleTestPasskey = async () => {
    setPasskeyBusy(true);
    setPasskeyFailed(false);
    try {
      const verified = await verifyPasskeyAssertion(passkeys);
      showNotice('ok', `Passkey "${verified.label}" verified successfully via WebAuthn.`);
      void fetchWebAuthnServerConfig().then(setWebAuthnConfig);
    } catch (err) {
      setPasskeyFailed(true);
      showNotice('err', err instanceof Error ? err.message : 'Passkey verification failed.');
      void getBiometricCapabilities().then(setBioCaps);
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleRevokeAllOtherDevices = async () => {
    try {
      await revokeAllOtherSessions(uid);
      showNotice('ok', 'Signed out from all other devices and invalidated older sessions.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to revoke sessions.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      showNotice('err', 'New password must be at least 6 characters.');
      return;
    }
    setPwBusy(true);
    try {
      await changeAccountPasswordWithReauth(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      showNotice('ok', 'Password updated securely after reauthentication.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Password change failed (verify your current password).');
    } finally {
      setPwBusy(false);
    }
  };

  const unacknowledgedAlerts = events.filter((e) => !e.acknowledged);

  return (
    <div className="space-y-5">
      {/* Header Summary Card */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center text-[#25D366] shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-display font-bold text-[#E9EDEF]">{title}</h2>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Real RFC 6238 2FA, WebAuthn hardware passkeys, active session tracking & suspicious login protection.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`px-2.5 py-1 rounded-full font-semibold ${
              totpStatus.enabled
                ? 'bg-[#25D366]/15 text-[#25D366]'
                : 'bg-amber-500/15 text-amber-400'
            }`}
          >
            {totpStatus.enabled ? '2FA Active' : '2FA Off'}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-[#202C33] text-[#E9EDEF] font-semibold">
            {passkeys.length} Passkey{passkeys.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {statusBanner && (
        <div
          className={`rounded-xl px-4 py-3 text-xs flex items-center gap-2 border ${
            statusBanner.type === 'ok'
              ? 'bg-[#25D366]/10 border-[#25D366]/30 text-[#25D366]'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          {statusBanner.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* Unacknowledged Suspicious Alerts */}
      {unacknowledgedAlerts.length > 0 && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
            <ShieldAlert className="w-4 h-4" />
            <span>Security Alerts ({unacknowledgedAlerts.length})</span>
          </div>
          {unacknowledgedAlerts.slice(0, 3).map((ev) => (
            <div
              key={ev.id}
              className="flex items-center justify-between gap-3 bg-[#111B21]/80 rounded-xl p-3 text-xs"
            >
              <div className="min-w-0">
                <p className="font-semibold text-[#E9EDEF]">{ev.summary}</p>
                <p className="text-[#8696A0] mt-0.5">
                  IP: {ev.ipAddress} · {ev.deviceName} · {ev.createdAtText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void acknowledgeSecurityEvent(ev.id)}
                className="px-2.5 py-1 rounded-lg bg-[#202C33] text-[#25D366] font-semibold shrink-0"
              >
                Dismiss
              </button>
            </div>
          ))}
        </div>
      )}

      {/* A. TWO-FACTOR AUTHENTICATION (REAL TOTP + QR + BACKUP CODES) */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-[#25D366]" />
            <div>
              <h3 className="text-sm font-bold text-[#E9EDEF]">Two-Factor Authentication (Authenticator App)</h3>
              <p className="text-xs text-[#8696A0]">
                Standard TOTP codes (Google Authenticator, Authy, 1Password) + single-use SHA-256 recovery codes
              </p>
            </div>
          </div>
          {totpStatus.enabled ? (
            <button
              type="button"
              disabled={totpBusy}
              onClick={() => void handleDisableTotp()}
              className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-xs font-semibold disabled:opacity-50"
            >
              Disable 2FA
            </button>
          ) : (
            !setupQrUrl && (
              <button
                type="button"
                onClick={() => void handleStartTotpSetup()}
                className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold"
              >
                Set up Authenticator
              </button>
            )
          )}
        </div>

        {totpStatus.enabled && (
          <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3.5 flex items-center justify-between text-xs">
            <span className="text-[#D1D7DB]">Authenticator app verification is active.</span>
            <span className="text-[#25D366] font-mono tabular-nums">
              {totpStatus.remainingBackupCodes || 0} backup codes remaining
            </span>
          </div>
        )}

        {setupQrUrl && (
          <form onSubmit={handleVerifyAndEnableTotp} className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-4 space-y-4">
            <div className="flex flex-col sm:flex-row items-center gap-4">
              <img
                src={setupQrUrl}
                alt="TOTP Authenticator QR Code"
                className="w-40 h-40 rounded-xl bg-white p-2 shrink-0"
              />
              <div className="space-y-2 flex-1 min-w-0">
                <p className="text-xs font-semibold text-[#E9EDEF]">1. Scan QR Code in your Authenticator App</p>
                <p className="text-xs text-[#8696A0]">
                  Or enter this secret key manually:
                </p>
                <div className="flex items-center gap-2">
                  <code className="px-2.5 py-1.5 rounded-lg bg-[#202C33] text-[#25D366] text-xs font-mono break-all">
                    {setupSecret}
                  </code>
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard?.writeText(setupSecret)}
                    className="p-2 rounded-lg bg-[#202C33] text-[#E9EDEF] hover:bg-[#2A3942]"
                    title="Copy secret"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs font-semibold text-[#E9EDEF] pt-1">2. Enter the 6-digit code to verify</p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={totpInput}
                    onChange={(e) => setTotpInput(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="000000"
                    className="w-32 sm:w-36 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono tracking-widest text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                  />
                  <button
                    type="submit"
                    disabled={totpBusy || totpInput.length !== 6}
                    className="h-10 px-4 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-50"
                  >
                    {totpBusy ? 'Verifying...' : 'Verify & Enable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSetupQrUrl('');
                      setSetupSecret('');
                    }}
                    className="h-10 px-3 rounded-xl bg-[#202C33] text-xs text-[#8696A0]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}

        {generatedBackupCodes.length > 0 && (
          <div className="rounded-xl bg-[#25D366]/10 border border-[#25D366]/30 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#25D366]">
                Save Your Single-Use Backup Recovery Codes (shown once)
              </p>
              <button
                type="button"
                onClick={() => void navigator.clipboard?.writeText(generatedBackupCodes.join('\n'))}
                className="px-2.5 py-1 rounded-lg bg-[#111B21] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1"
              >
                <Copy className="w-3 h-3" />
                Copy All
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {generatedBackupCodes.map((code) => (
                <code
                  key={code}
                  className="px-2.5 py-1.5 rounded-lg bg-[#111B21] text-center text-xs font-mono text-[#E9EDEF]"
                >
                  {code}
                </code>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* B & C. REAL PASSKEYS & BIOMETRIC SECURITY */}
      {(() => {
        const isPasskeyVerificationActive =
          passkeys.length > 0 &&
          (typeof passkeyEnabled === 'boolean'
            ? passkeyEnabled
            : typeof totpStatus.passkeyEnabled === 'boolean'
              ? totpStatus.passkeyEnabled
              : true);

        const handleTogglePasskeySwitch = async () => {
          const next = !isPasskeyVerificationActive;
          if (passkeys.length === 0) {
            showNotice('err', 'Register at least one Passkey first before enabling login verification.');
            return;
          }
          setPasskeyBusy(true);
          try {
            if (onTogglePasskeyEnabled) {
              await onTogglePasskeyEnabled(next);
            } else {
              await setPasskeyEnabledForUser(uid, next);
              showNotice(
                'ok',
                next
                  ? 'Passkey verification enabled for sign-in.'
                  : 'Passkey verification paused. Email & password login will proceed directly.'
              );
            }
          } catch (err) {
            showNotice('err', err instanceof Error ? err.message : 'Unable to update Passkey setting.');
          } finally {
            setPasskeyBusy(false);
          }
        };

        return (
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <Fingerprint className="w-5 h-5 text-[#53BDEB]" />
            <div>
              <h3 className="text-sm font-bold text-[#E9EDEF]">Passkeys & Biometric Security (Optional)</h3>
              <p className="text-xs text-[#8696A0]">
                Optional device fingerprint, Face ID, Windows Hello, or hardware FIDO2 USB security key
              </p>
            </div>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              passkeyFailed
                ? 'bg-rose-500/15 text-rose-300'
                : passkeys.length > 0
                  ? isPasskeyVerificationActive
                    ? 'bg-[#25D366]/15 text-[#25D366]'
                    : 'bg-amber-500/15 text-amber-300'
                  : bioCaps && !bioCaps.canUseCreate
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'bg-[#202C33] text-[#8696A0]'
            }`}
          >
            {passkeyFailed
              ? 'Verification Failed'
              : passkeys.length > 0
                ? isPasskeyVerificationActive
                  ? `Registered (${passkeys.length})`
                  : `Registered · Paused`
                : bioCaps && !bioCaps.canUseCreate
                  ? 'Unsupported Environment'
                  : 'Not Registered'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl bg-[#0B141A] border border-[#2A3942] px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#E9EDEF]">
              Require Passkey Verification on Sign-In
            </p>
            <p className="text-[11px] text-[#8696A0]">
              {passkeys.length === 0
                ? 'Optional — add a Passkey below when ready. Email & password login works directly without one.'
                : isPasskeyVerificationActive
                  ? 'After entering your email and password, this account asks for your Passkey.'
                  : 'Paused — your registered Passkeys remain saved, but sign-in will not prompt for one.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={isPasskeyVerificationActive}
            disabled={passkeyBusy}
            onClick={() => void handleTogglePasskeySwitch()}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 ${
              isPasskeyVerificationActive
                ? 'bg-[#25D366] border-[#25D366]'
                : 'bg-[#202C33] border-[#2A3942]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                isPasskeyVerificationActive ? 'translate-x-5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {bioCaps && (
          <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3 text-xs space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-wrap gap-x-3 gap-y-1.5 min-w-0">
                <span className={bioCaps.canUseCreate ? 'text-[#25D366]' : 'text-amber-400'}>
                  Environment: {bioCaps.shortStatusLabel}
                </span>
                <span className={bioCaps.secureContext ? 'text-[#25D366]' : 'text-rose-400'}>
                  HTTPS: {bioCaps.secureContext ? 'Verified' : 'Missing'}
                </span>
                <span className={bioCaps.platformAuthenticatorAvailable ? 'text-[#25D366]' : 'text-[#8696A0]'}>
                  Google Password Manager / Biometric: {bioCaps.platformAuthenticatorAvailable ? 'Detected' : 'Unavailable'}
                </span>
                <span className={bioCaps.androidWebViewDetected ? 'text-amber-300' : bioCaps.nativeAndroidBiometric ? 'text-[#25D366]' : 'text-[#8696A0]'}>
                  Android: {bioCaps.nativeAndroidBiometric ? 'Native Bridge' : bioCaps.androidWebViewDetected ? 'WebView (Open in Chrome/PWA)' : 'Browser / PWA'}
                </span>
                <span className="text-[#53BDEB] font-mono">
                  RP ID: {typeof window !== 'undefined' && window.location.hostname ? window.location.hostname : (webAuthnConfig?.configuredRpId || 'this domain')}
                </span>
                {webAuthnConfig && (
                  <>
                    <span className={webAuthnConfig.challengeSecretConfigured ? 'text-[#25D366]' : 'text-amber-300'}>
                      Challenge Secret: {webAuthnConfig.challengeSecretConfigured ? 'Configured' : 'Set WEBAUTHN_CHALLENGE_SECRET'}
                    </span>
                    <span className={webAuthnConfig.passwordlessSignInReady ? 'text-[#25D366]' : 'text-amber-300'}>
                      Passkey Sign-In Token: {webAuthnConfig.passwordlessSignInReady ? 'Ready' : 'Needs Service Account Env'}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                disabled={refreshingStatus}
                onClick={() => void handleRefreshPasskeyStatus()}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-semibold text-[#E9EDEF] disabled:opacity-50"
                title="Refresh status and sync passkeys"
              >
                <RefreshCw className={`w-3 h-3 ${refreshingStatus ? 'animate-spin' : ''}`} />
                <span>{passkeys.length > 0 ? 'Sync' : 'Refresh'}</span>
              </button>
            </div>
            {bioCaps.reasonIfUnavailable && (
              <p className="text-[#AEBAC1] leading-relaxed pt-0.5">
                {bioCaps.reasonIfUnavailable.replaceAll(PRODUCTION_PASSKEY_ORIGIN, typeof window !== 'undefined' ? window.location.origin : 'this app URL')}
              </p>
            )}
            {(!bioCaps.canUseCreate || bioCaps.androidWebViewDetected || bioCaps.environmentLabel === 'iframe-restricted') && typeof window !== 'undefined' && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A84FF]/15 border border-[#0A84FF]/40 px-3 py-1.5 text-[11px] font-semibold text-[#60A5FA] hover:bg-[#0A84FF]/25 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open This App in Chrome Tab</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(window.location.href);
                    showNotice('ok', 'Current app link copied! Paste it in Chrome to register your Passkey on this app.');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#202C33] border border-[#2A3942] px-3 py-1.5 text-[11px] font-semibold text-[#E9EDEF] hover:bg-[#2A3942] transition-colors"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy App Link</span>
                </button>
              </div>
            )}
          </div>
        )}

        <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'fingerprint' as const, text: 'Fingerprint', defaultName: 'Fingerprint Passkey' },
                  { id: 'face' as const, text: 'Face Lock', defaultName: 'Face Lock Passkey' },
                  { id: 'biometric' as const, text: 'Device Biometric', defaultName: 'Biometric Passkey' },
                ]
              ).map((kindOpt) => {
                const active = passkeyKind === kindOpt.id;
                return (
                  <button
                    key={kindOpt.id}
                    type="button"
                    onClick={() => {
                      setPasskeyKind(kindOpt.id);
                      if (
                        !passkeyLabel.trim() ||
                        passkeyLabel === 'Fingerprint Passkey' ||
                        passkeyLabel === 'Face Lock Passkey' ||
                        passkeyLabel === 'Biometric Passkey' ||
                        passkeyLabel === 'This Device Biometric'
                      ) {
                        setPasskeyLabel(kindOpt.defaultName);
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                      active
                        ? 'bg-[#25D366]/15 border-[#25D366]/50 text-[#25D366]'
                        : 'bg-[#0B141A] border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]'
                    }`}
                  >
                    {kindOpt.text}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={passkeyLabel}
                onChange={(e) => setPasskeyLabel(e.target.value)}
                placeholder="Passkey device name (e.g. Pixel / Google Password Manager)"
                className="flex-1 min-w-0 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
              <button
                type="button"
                disabled={passkeyBusy}
                onClick={() => void handleRegisterPasskey('any', passkeyKind === 'security_key' ? 'biometric' : passkeyKind)}
                className="h-10 px-3.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Fingerprint className="w-4 h-4" />
                <span>
                  {passkeyBusy
                    ? 'Verifying...'
                    : passkeys.length > 0
                      ? 'Add Google Passkey'
                      : 'Add Passkey'}
                </span>
              </button>
              <button
                type="button"
                disabled={passkeyBusy}
                onClick={() => void handleRegisterPasskey('platform', passkeyKind === 'security_key' ? 'fingerprint' : passkeyKind)}
                className="h-10 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Smartphone className="w-4 h-4 text-[#25D366]" />
                <span>This Device</span>
              </button>
              <button
                type="button"
                disabled={passkeyBusy}
                onClick={() => void handleRegisterPasskey('cross-platform', 'security_key')}
                className="h-10 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Usb className="w-4 h-4 text-[#53BDEB]" />
                <span>Security Key</span>
              </button>
            </div>
          </div>

        {passkeys.length === 0 ? (
          <p className="text-xs text-[#8696A0]">
            No passkeys registered. Passkeys are completely optional — you can continue using your App Lock PIN and account password.
          </p>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#8696A0]">Registered Passkeys</span>
              {bioCaps?.canUseGet && (
                <button
                  type="button"
                  disabled={passkeyBusy}
                  onClick={() => void handleTestPasskey()}
                  className="text-xs font-semibold text-[#25D366] hover:underline disabled:opacity-50"
                >
                  Verify Passkey Now
                </button>
              )}
            </div>
            {passkeys.map((pk) => {
              const kindBadge =
                pk.biometricKind === 'fingerprint'
                  ? 'Fingerprint'
                  : pk.biometricKind === 'face'
                    ? 'Face Lock'
                    : pk.authenticatorType === 'platform'
                      ? 'Device Biometric'
                      : 'External Key';
              const isRenaming = editingPasskeyId === pk.id;
              return (
              <div
                key={pk.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0B141A] border border-[#2A3942]"
              >
                <div className="min-w-0 flex-1">
                  {isRenaming ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        maxLength={80}
                        value={editingPasskeyLabel}
                        onChange={(e) => setEditingPasskeyLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveRenamePasskey(pk);
                          } else if (e.key === 'Escape') {
                            setEditingPasskeyId(null);
                          }
                        }}
                        autoFocus
                        className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#202C33] border border-[#25D366]/60 text-xs text-[#E9EDEF] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={renameBusy}
                        onClick={() => void handleSaveRenamePasskey(pk)}
                        aria-label="Save passkey name"
                        className="p-1.5 rounded-lg bg-[#25D366]/20 text-[#25D366] hover:bg-[#25D366]/30"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={renameBusy}
                        onClick={() => setEditingPasskeyId(null)}
                        aria-label="Cancel passkey rename"
                        className="p-1.5 rounded-lg bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="text-xs font-semibold text-[#E9EDEF] truncate">{pk.label}</p>
                      <p className="text-[11px] text-[#8696A0] truncate">
                        {kindBadge}
                        {pk.deviceName ? ` · ${pk.deviceName}` : ''}
                        {pk.platform ? ` (${pk.platform})` : ''}
                        {pk.rpId ? ` · ${pk.rpId}` : ''}
                        {' · Added '}
                        {pk.createdAtText}
                        {pk.lastUsedText ? ` · Last used ${pk.lastUsedText}` : ' · Never used yet'}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-[#202C33] text-[10px] font-mono text-[#8696A0]">
                          {pk.authenticatorType === 'cross-platform' ? 'Hardware / Cross-Device' : 'Platform Passkey'}
                        </span>
                        {pk.transports.length > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#202C33] text-[10px] font-mono text-[#8696A0]">
                            {pk.transports.join(', ')}
                          </span>
                        )}
                        <span className="px-1.5 py-0.5 rounded bg-[#202C33] text-[10px] font-mono text-[#25D366]">
                          {(pk.signCount || 0) > 0 ? `Counter #${pk.signCount}` : 'Synced Passkey'}
                        </span>
                        {pk.rpId && typeof window !== 'undefined' && pk.rpId !== window.location.hostname && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-[10px] font-semibold text-amber-300">
                            Different domain
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
                {!isRenaming && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartRenamePasskey(pk)}
                      aria-label={`Rename passkey ${pk.label}`}
                      className="p-2 rounded-lg text-[#AEBAC1] hover:text-[#E9EDEF] hover:bg-[#202C33]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenRemovePasskey(pk)}
                      aria-label={`Remove passkey ${pk.label}`}
                      className="p-2 rounded-lg text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
              );
            })}

            {pendingDeletePasskey && (
              <form
                onSubmit={handleConfirmRemovePasskey}
                className="rounded-xl bg-[#0B141A] border border-rose-500/35 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#E9EDEF]">
                    Authenticate to remove "{pendingDeletePasskey.label}"
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingDeletePasskey(null);
                      setRemoveAuthSecret('');
                      setRemoveAuthError(null);
                    }}
                    className="text-xs text-[#8696A0] hover:text-[#E9EDEF]"
                  >
                    Cancel
                  </button>
                </div>

                {availableRemoveMethods.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {availableRemoveMethods.map((m) => {
                      const active = removeAuthMethod === m;
                      const label =
                        m === 'pin'
                          ? 'PIN'
                          : m === 'totp'
                            ? '2FA Code'
                            : m === 'password'
                              ? 'Password'
                              : m === 'google'
                                ? 'Google'
                                : m === 'passkey'
                                  ? 'Passkey'
                                  : 'Phone';
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setRemoveAuthMethod(m);
                            setRemoveAuthSecret('');
                            setRemoveAuthError(null);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                            active
                              ? 'bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/40'
                              : 'bg-[#202C33] text-[#8696A0]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {removeAuthMethod === 'passkey' || removeAuthMethod === 'google' ? (
                  <button
                    type="button"
                    disabled={removeBusy}
                    onClick={() => void handleConfirmRemovePasskey()}
                    className="w-full h-9 rounded-xl bg-rose-500 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {removeBusy
                      ? 'Verifying...'
                      : removeAuthMethod === 'google'
                        ? 'Verify with Google & Remove'
                        : 'Verify with Passkey & Remove'}
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type={removeAuthMethod === 'totp' || removeAuthMethod === 'phone' ? 'text' : 'password'}
                      inputMode={removeAuthMethod === 'pin' ? 'numeric' : undefined}
                      maxLength={removeAuthMethod === 'pin' ? 6 : undefined}
                      value={removeAuthSecret}
                      onChange={(e) => {
                        setRemoveAuthSecret(
                          removeAuthMethod === 'pin'
                            ? e.target.value.replace(/[^\d]/g, '')
                            : e.target.value
                        );
                        setRemoveAuthError(null);
                      }}
                      placeholder={
                        removeAuthMethod === 'pin'
                          ? 'Enter App Lock PIN'
                          : removeAuthMethod === 'totp'
                            ? '6-digit 2FA or backup code'
                            : removeAuthMethod === 'password'
                              ? 'Enter account password'
                              : 'Confirm linked phone number'
                      }
                      className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                    <button
                      type="submit"
                      disabled={removeBusy || !removeAuthSecret.trim()}
                      className="h-9 px-3.5 rounded-xl bg-rose-500 text-white text-xs font-bold disabled:opacity-50"
                    >
                      {removeBusy ? '...' : 'Confirm Delete'}
                    </button>
                  </div>
                )}

                {removeAuthError && <p className="text-[11px] text-rose-400">{removeAuthError}</p>}
              </form>
            )}
          </div>
        )}
      </div>
        );
      })()}

      {/* D. ACTIVE SESSIONS, LOGOUT ALL DEVICES & PASSWORD */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <Laptop className="w-5 h-5 text-[#25D366]" />
            <div>
              <h3 className="text-sm font-bold text-[#E9EDEF]">Active Sessions & Devices</h3>
              <p className="text-xs text-[#8696A0]">
                Real requester IPs & browser devices signed in to this account
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleRevokeAllOtherDevices()}
            className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-xs font-semibold flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout All Other Devices</span>
          </button>
        </div>

        <div className="space-y-2">
          {sessions.length === 0 ? (
            <p className="text-xs text-[#8696A0]">Recording current session details...</p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0B141A] border border-[#2A3942]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Smartphone className="w-4 h-4 text-[#25D366] shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-semibold text-[#E9EDEF] truncate">{s.deviceName}</p>
                      {s.revoked && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 font-semibold">
                          Revoked
                        </span>
                      )}
                      {s.suspicious && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold">
                          New IP
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#8696A0] truncate">
                      IP: {s.ipAddress} · Last active {s.lastActiveText}
                    </p>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Password Change with Reauthentication */}
        <form onSubmit={handleChangePassword} className="pt-3 border-t border-[#202C33] space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#E9EDEF]">
            <Lock className="w-3.5 h-3.5 text-[#25D366]" />
            <span>Change Account Password (Requires Reauthentication)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (6+ chars)"
              className="h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
            />
            <button
              type="submit"
              disabled={pwBusy || !currentPassword || !newPassword}
              className="h-10 px-4 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-50"
            >
              {pwBusy ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>
      </div>

      {/* Recent Login History & Security Log */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#E9EDEF]">Recent Security Activity & Login History</h3>
        {events.length === 0 ? (
          <p className="text-xs text-[#8696A0]">No security events recorded yet.</p>
        ) : (
          <div className="space-y-1.5 max-h-60 overflow-y-auto custom-scrollbar">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[#0B141A] text-xs"
              >
                <div className="min-w-0">
                  <p className="text-[#E9EDEF] font-medium truncate">{ev.summary}</p>
                  <p className="text-[11px] text-[#8696A0] truncate">
                    {ev.ipAddress} · {ev.deviceName}
                  </p>
                </div>
                <span className="text-[11px] text-[#8696A0] shrink-0 tabular-nums">
                  {ev.createdAtText}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      {/* NEXUS CHAT AI 360 Safety Center (Link Guard, Warnings, Reports & Appeals) */}
      <Ai360UserSafetySection />
    </div>
  );
};
