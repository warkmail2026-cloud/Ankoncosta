import React, { useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  Mail,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Ticket,
} from 'lucide-react';
import { auth, db, sendEmailVerificationSmart } from '../firebase';
import { sendBrandedPasswordReset } from '../services/authMailService';
import { verifyAdminAccess } from '../services/firebaseUserService';
import {
  checkSuperAdminStatus,
  initializeSuperAdminAtomic,
  isPrimarySuperAdminEmail,
  PRIMARY_SUPER_ADMIN_EMAIL,
  recordAdminLoginAttempt,
  redeemAdminInvite,
  SuperAdminStatus,
  syncDelegatedAdminFromGrant,
} from '../services/adminGovernanceService';
import {
  getBiometricCapabilities,
  verifyPasskeyAssertion,
  verifyUserTotpOrBackupCode,
} from '../services/securityCenterService';
import { PasskeyCredentialRecord } from '../types';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { BrandLogo } from './BrandLogo';
import { useScrollRestoration } from '../hooks/useScrollRestoration';
import { useBackOverlay } from '../contexts/NavigationContext';

interface AdminLoginViewProps {
  appName?: string;
  emailSenderName?: string;
  onLoginSuccess: () => void;
  onBackToApp: () => void;
}

type AdminAuthStep = 'credentials' | 'verify-email' | '2fa-challenge';
type AdminAuthMode = 'signin' | 'super_init' | 'invite';

function mapAdminAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: string }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err);

  if (
    code.includes('invalid-credential') ||
    code.includes('wrong-password') ||
    code.includes('user-not-found')
  ) {
    return 'Invalid administrator email or password.';
  }
  if (code.includes('email-already-in-use')) {
    return 'This email already has an account. Sign in with "Admin Sign In" or use an existing session.';
  }
  if (code.includes('weak-password')) {
    return 'Password must be at least 6 characters long.';
  }
  if (code.includes('operation-not-allowed')) {
    return 'Email/Password sign-in provider is not enabled in Firebase Authentication.';
  }
  if (code.includes('too-many-requests')) {
    return 'Too many attempts. Please wait a few minutes and try again.';
  }
  return msg || 'Unable to authenticate as administrator.';
}

export const AdminLoginView: React.FC<AdminLoginViewProps> = ({
  appName,
  emailSenderName,
  onLoginSuccess,
  onBackToApp,
}) => {
  const effectiveEmailBrand =
    (emailSenderName || appName || 'NEXUS CHAT PRO').trim() || 'NEXUS CHAT PRO';
  const [superStatus, setSuperStatus] = useState<SuperAdminStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [mode, setMode] = useState<AdminAuthMode>('signin');
  const [step, setStep] = useState<AdminAuthStep>('credentials');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [pendingAdminUser, setPendingAdminUser] = useState<FirebaseUser | null>(null);
  const [pendingInviteId, setPendingInviteId] = useState<string | null>(null);
  const [totpCodeInput, setTotpCodeInput] = useState('');
  const [hasTotpEnabled, setHasTotpEnabled] = useState(false);
  const [adminPasskeys, setAdminPasskeys] = useState<PasskeyCredentialRecord[]>([]);
  const [bioCaps, setBioCaps] = useState<Awaited<ReturnType<typeof getBiometricCapabilities>> | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const adminLoginScrollRef = useRef<HTMLDivElement>(null);
  useScrollRestoration([mode, step, statusLoading], adminLoginScrollRef);

  useBackOverlay(
    mode === 'invite' && step === 'credentials',
    () => {
      setMode('signin');
      setError(null);
      setInfoMsg(null);
    },
    'admin-login-invite-mode'
  );
  useBackOverlay(
    step !== 'credentials' && !loading,
    () => {
      setStep('credentials');
      setError(null);
      setInfoMsg(null);
    },
    'admin-login-step'
  );

  useEffect(() => {
    void getBiometricCapabilities().then(setBioCaps);
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const status = await checkSuperAdminStatus();
      if (!mounted) return;
      setSuperStatus(status);
      if (!status.initialized) {
        setMode('super_init');
      } else {
        setMode('signin');
      }
      setStatusLoading(false);
    };
    void load();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  const check2FAAndComplete = async (user: FirebaseUser) => {
    const [secSnap, pkSnap] = await Promise.all([
      getDoc(doc(db, 'user_security', user.uid)).catch(() => null),
      getDocs(query(collection(db, 'user_passkeys'), where('uid', '==', user.uid))).catch(() => null),
    ]);

    const totpOn = Boolean(secSnap?.exists() && secSnap.data()?.totpEnabled);
    const pks: PasskeyCredentialRecord[] = (pkSnap?.docs || []).map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uid: String(data.uid || user.uid),
        credentialIdB64: String(data.credentialIdB64 || ''),
        publicKeyB64: String(data.publicKeyB64 || ''),
        label: String(data.label || 'Passkey'),
        authenticatorType: data.authenticatorType === 'cross-platform' ? 'cross-platform' : 'platform',
        transports: Array.isArray(data.transports) ? data.transports.map(String) : [],
        rpId: String(data.rpId || ''),
        createdAtMs: Number(data.createdAtMs || 0),
        createdAtText: '',
      };
    });

    const caps = await getBiometricCapabilities();
    setBioCaps(caps);

    if (totpOn || (pks.length > 0 && caps.canUseGet)) {
      setHasTotpEnabled(totpOn);
      setAdminPasskeys(pks);
      setPendingAdminUser(user);
      setStep('2fa-challenge');
      setInfoMsg('Second-factor verification is enabled for this administrator account.');
      return;
    }

    await recordAdminLoginAttempt({
      email: user.email || '',
      uid: user.uid,
      success: true,
      method: 'password',
    });
    onLoginSuccess();
  };

  const checkAdminAndProceed = async (user: FirebaseUser) => {
    const isAdmin = await verifyAdminAccess(user.uid);
    if (isAdmin) {
      await check2FAAndComplete(user);
      return;
    }

    // Auto-sync delegated Gmail admin access if Super Admin granted this email
    const syncedMember = await syncDelegatedAdminFromGrant(user).catch(() => null);
    if (syncedMember && syncedMember.active) {
      await check2FAAndComplete(user);
      return;
    }

    // If super admin lock is NOT yet initialized, only allow ankoncosta65@gmail.com
    const latestSuper = await checkSuperAdminStatus();
    if (!latestSuper.initialized && isPrimarySuperAdminEmail(user.email)) {
      if (!user.emailVerified && user.email) {
        setPendingAdminUser(user);
        setStep('verify-email');
        setInfoMsg(`Verify ${user.email} before locking Super Admin ownership.`);
        return;
      }
      await initializeSuperAdminAtomic({
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || displayName || 'Super Admin',
      });
      setSuperStatus({ initialized: true, superAdminUid: user.uid, superAdminEmail: user.email || '' });
      onLoginSuccess();
      return;
    }

    await recordAdminLoginAttempt({
      email: user.email || '',
      uid: user.uid,
      success: false,
      method: 'password',
      reason: 'Not in authorized admins roster or delegated Gmail grants',
    });
    await signOut(auth);
    setError(
      'Access denied. Admin Panel is restricted to verified primary Super Admins and authorized delegated administrators.'
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter both your email and password.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'super_init') {
        if (!isPrimarySuperAdminEmail(trimmedEmail)) {
          setError('Super Admin initialization is restricted exclusively to authorized Super Admin accounts.');
          return;
        }
        const latestStatus = await checkSuperAdminStatus();
        if (latestStatus.initialized) {
          setSuperStatus(latestStatus);
          setMode('signin');
          setError('Super Admin has already been initialized. Please sign in or use an Admin Invite Token.');
          return;
        }

        let user: FirebaseUser;
        try {
          const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
          user = cred.user;
        } catch {
          const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
          user = cred.user;
          try {
            auth.useDeviceLanguage();
            await sendEmailVerificationSmart(user);
            setCountdown(60);
          } catch {
            // Optional email verification retry below
          }
          setPendingAdminUser(user);
          setStep('verify-email');
          setInfoMsg(`Verification link sent to ${trimmedEmail}. Verify your inbox, then tap "Verify & Complete Admin Setup".`);
          return;
        }

        if (!user.emailVerified && user.email) {
          setPendingAdminUser(user);
          setStep('verify-email');
          setInfoMsg(`Verify ${trimmedEmail} before locking Super Admin ownership.`);
          return;
        }

        await initializeSuperAdminAtomic({
          uid: user.uid,
          email: user.email || trimmedEmail,
          displayName: displayName.trim() || user.displayName || 'Super Admin',
        });
        setSuperStatus({ initialized: true, superAdminUid: user.uid, superAdminEmail: user.email || trimmedEmail });
        onLoginSuccess();
        return;
      }

      if (mode === 'invite') {
        const cleanInvite = inviteToken.trim();
        if (!cleanInvite) {
          setError('Enter the Admin Invite Token issued by your Super Admin.');
          return;
        }
        let user: FirebaseUser;
        try {
          const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
          user = cred.user;
        } catch {
          const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
          user = cred.user;
        }
        if (!user.emailVerified && user.email) {
          try {
            auth.useDeviceLanguage();
            await sendEmailVerificationSmart(user);
            setCountdown(60);
          } catch {
            // Resend button available in verify-email step
          }
          setPendingInviteId(cleanInvite);
          setPendingAdminUser(user);
          setStep('verify-email');
          setInfoMsg(`Verification link sent to ${user.email}. Verify your email first, then tap "Verify & Complete Admin Setup" to redeem your invite.`);
          return;
        }
        await redeemAdminInvite({
          inviteId: cleanInvite,
          uid: user.uid,
          email: user.email || trimmedEmail,
          displayName: displayName.trim() || user.displayName || 'Invited Admin',
        });
        await recordAdminLoginAttempt({
          email: trimmedEmail,
          uid: user.uid,
          success: true,
          method: 'invite_setup',
        });
        onLoginSuccess();
        return;
      }

      // Standard sign-in
      const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
      await checkAdminAndProceed(cred.user);
    } catch (err) {
      setError(mapAdminAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleInitWithCurrentUser = async () => {
    const current = auth.currentUser;
    if (!current || !isPrimarySuperAdminEmail(current.email)) {
      setError('Only an authorized primary Super Admin account can initialize Super Admin.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const latest = await checkSuperAdminStatus();
      if (latest.initialized) {
        setSuperStatus(latest);
        setMode('signin');
        setError('Super Admin is already locked.');
        return;
      }
      await initializeSuperAdminAtomic({
        uid: current.uid,
        email: current.email || `${current.uid}@chatwithfriend.local`,
        displayName: displayName.trim() || current.displayName || 'Super Admin',
      });
      setSuperStatus({
        initialized: true,
        superAdminUid: current.uid,
        superAdminEmail: current.email || '',
      });
      onLoginSuccess();
    } catch (err) {
      setError(mapAdminAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyTotpChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = pendingAdminUser || auth.currentUser;
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const ok = await verifyUserTotpOrBackupCode(user.uid, totpCodeInput);
      if (!ok) {
        await recordAdminLoginAttempt({
          email: user.email || '',
          uid: user.uid,
          success: false,
          method: 'totp',
          reason: 'Invalid TOTP / backup code',
        });
        setError('Invalid 6-digit authenticator code or backup recovery code.');
        return;
      }
      await recordAdminLoginAttempt({
        email: user.email || '',
        uid: user.uid,
        success: true,
        method: 'totp',
      });
      onLoginSuccess();
    } catch (err) {
      setError(mapAdminAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyPasskeyChallenge = async () => {
    const user = pendingAdminUser || auth.currentUser;
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const caps = await getBiometricCapabilities();
      setBioCaps(caps);
      if (!caps.canUseGet) {
        throw new Error(
          caps.reasonIfUnavailable ||
            'Passkeys are unavailable in this browser or embedded preview. Use your authenticator code.'
        );
      }
      await verifyPasskeyAssertion(adminPasskeys);
      await recordAdminLoginAttempt({
        email: user.email || '',
        uid: user.uid,
        success: true,
        method: 'passkey',
      });
      onLoginSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Passkey verification failed.');
      void getBiometricCapabilities().then(setBioCaps);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setInfoMsg(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Enter your administrator email first, then tap Forgot password.');
      return;
    }
    setLoading(true);
    try {
      const result = await sendBrandedPasswordReset(trimmedEmail, effectiveEmailBrand);
      setInfoMsg(
        `Password reset link sent to ${trimmedEmail} for ${result.appName} (Applied for: ${result.purpose}).`
      );
    } catch (err) {
      setError(mapAdminAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyAndEnter = async () => {
    const current = auth.currentUser || pendingAdminUser;
    if (!current) return;
    setLoading(true);
    setError(null);
    try {
      await current.reload();
      const refreshed = auth.currentUser || current;
      if (!refreshed.emailVerified) {
        setInfoMsg(null);
        setError('Email is not verified yet. Open the verification link sent to your inbox first.');
        return;
      }
      await refreshed.getIdToken(true);
      if (pendingInviteId) {
        const cleanInvite = pendingInviteId.trim();
        await redeemAdminInvite({
          inviteId: cleanInvite,
          uid: refreshed.uid,
          email: refreshed.email || email.trim(),
          displayName: displayName.trim() || refreshed.displayName || 'Invited Admin',
        });
        await recordAdminLoginAttempt({
          email: refreshed.email || email.trim(),
          uid: refreshed.uid,
          success: true,
          method: 'invite_setup',
        });
        setPendingInviteId(null);
        onLoginSuccess();
        return;
      }
      await checkAdminAndProceed(refreshed);
    } catch (err) {
      setError(mapAdminAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (countdown > 0 || loading) return;
    const current = auth.currentUser || pendingAdminUser;
    if (!current) return;
    setLoading(true);
    setError(null);
    try {
      auth.useDeviceLanguage();
      await sendEmailVerificationSmart(current);
      setCountdown(60);
      setInfoMsg(`Verification email from ${effectiveEmailBrand} sent to ${current.email}.`);
    } catch (err) {
      setError(mapAdminAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const currentFirebaseUser = auth.currentUser;

  return (
    <div ref={adminLoginScrollRef} className="h-dvh max-h-dvh w-full max-w-full overflow-y-auto overflow-x-hidden ios-scroll safe-x safe-bottom-bar bg-[#0B141A] text-[#E9EDEF] flex flex-col">
      <header className="safe-header-60 px-3 sm:px-6 pb-2 flex items-center justify-between gap-2 border-b border-[#202C33] shrink-0">
        <button
          type="button"
          onClick={onBackToApp}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#8696A0] hover:text-[#E9EDEF] min-h-[44px] px-2 rounded-xl transition-colors min-w-0"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span className="truncate">Back to App</span>
        </button>
        <span className="text-[11px] sm:text-xs font-mono text-[#25D366] whitespace-nowrap shrink-0">
          NEXUS ADMIN PRO
        </span>
      </header>

      <div className="flex-1 flex items-center justify-center p-3.5 sm:p-6 min-w-0">
        <div className="w-full max-w-md rounded-3xl bg-[#111B21] border border-[#222E35] p-4 sm:p-8 shadow-2xl min-w-0">
          {statusLoading ? (
            <div className="py-12 text-center space-y-3">
              <RefreshCw className="w-6 h-6 text-[#25D366] animate-spin mx-auto" />
              <p className="text-xs text-[#8696A0]">Checking Super Admin initialization lock...</p>
            </div>
          ) : step === '2fa-challenge' ? (
            <div className="space-y-5">
              <div className="text-center">
                <div className="w-14 h-14 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center text-[#25D366] mx-auto mb-3">
                  <KeyRound className="w-7 h-7" />
                </div>
                <h1 className="text-xl font-display font-bold">Admin 2FA Verification</h1>
                <p className="text-xs text-[#8696A0] mt-1">
                  Verify your identity for {pendingAdminUser?.email}
                </p>
              </div>

              {error && (
                <div role="alert" className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {hasTotpEnabled && (
                <form onSubmit={handleVerifyTotpChallenge} className="space-y-3">
                  <label className="block text-xs font-medium text-[#8696A0]">
                    6-Digit Authenticator Code or Backup Code
                  </label>
                  <input
                    type="text"
                    required
                    value={totpCodeInput}
                    onChange={(e) => setTotpCodeInput(e.target.value)}
                    placeholder="123456 or AAAAA-BBBBB"
                    className="w-full h-11 px-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-center text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-semibold disabled:opacity-60"
                  >
                    {loading ? 'Verifying...' : 'Verify TOTP & Enter Console'}
                  </button>
                </form>
              )}

              {adminPasskeys.length > 0 && bioCaps?.canUseGet && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleVerifyPasskeyChallenge()}
                  className="w-full h-11 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-sm font-semibold text-[#E9EDEF] flex items-center justify-center gap-2"
                >
                  <Fingerprint className="w-4 h-4 text-[#25D366]" />
                  <span>Verify with Registered Passkey</span>
                </button>
              )}

              <button
                type="button"
                onClick={async () => {
                  await signOut(auth);
                  setStep('credentials');
                  setPendingAdminUser(null);
                  setError(null);
                }}
                className="w-full text-xs text-[#8696A0] hover:text-[#E9EDEF] pt-1"
              >
                Cancel & sign in with another account
              </button>
            </div>
          ) : step === 'verify-email' ? (
            <div className="space-y-5">
              <div className="flex flex-col items-center text-center">
                <div className="w-14 h-14 rounded-2xl bg-[#005C4B]/40 border border-[#25D366]/25 flex items-center justify-center text-[#25D366] mb-4">
                  <MailCheck className="w-7 h-7" />
                </div>
                <h1 className="text-2xl font-display font-bold text-[#E9EDEF]">Verify Admin Email</h1>
                <p className="text-sm text-[#8696A0] mt-1.5 leading-relaxed">
                  Confirm ownership of{' '}
                  <span className="text-[#25D366] font-medium break-all">
                    {pendingAdminUser?.email || email}
                  </span>
                </p>
              </div>

              {infoMsg && !error && (
                <div className="rounded-xl bg-[#25D366]/10 border border-[#25D366]/25 p-3 flex items-start gap-2 text-xs text-[#25D366] leading-relaxed">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {error && (
                <div role="alert" className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleVerifyAndEnter}
                disabled={loading}
                className="w-full h-11 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-60 text-[#0B141A] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{loading ? 'Verifying...' : 'Verify & Complete Admin Setup'}</span>
              </button>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={countdown > 0 || loading}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#25D366] disabled:text-[#8696A0] tabular-nums"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>{countdown > 0 ? `Resend in ${countdown}s` : 'Resend email'}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await signOut(auth);
                    setPendingAdminUser(null);
                    setStep('credentials');
                    setError(null);
                    setInfoMsg(null);
                  }}
                  className="text-xs font-medium text-[#8696A0] hover:text-[#E9EDEF]"
                >
                  Use another account
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-col items-center text-center mb-5">
                <div className="w-14 h-14 rounded-2xl bg-[#202C33] border border-[#2A3942] flex items-center justify-center mb-4">
                  <BrandLogo size={32} />
                </div>
                <h1 className="text-2xl font-display font-bold tracking-tight text-[#E9EDEF]">
                  {superStatus?.initialized ? 'NEXUS ADMIN PRO' : 'Initialize Super Admin'}
                </h1>
                <p className="text-xs text-[#8696A0] mt-1">
                  {superStatus?.initialized
                    ? 'Protected RBAC control panel. Public registration is permanently locked.'
                    : 'One-time bootstrap: the first authorized account becomes permanent Super Admin.'}
                </p>
              </div>

              {superStatus?.initialized ? (
                <div className="grid grid-cols-2 p-1 rounded-2xl bg-[#0B141A] border border-[#222E35] mb-5">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
                      setError(null);
                      setInfoMsg(null);
                    }}
                    className={`h-9 rounded-xl text-xs font-semibold transition-colors ${
                      mode === 'signin'
                        ? 'bg-[#25D366] text-[#0B141A]'
                        : 'text-[#8696A0] hover:text-[#E9EDEF]'
                    }`}
                  >
                    Admin Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('invite');
                      setError(null);
                      setInfoMsg(null);
                    }}
                    className={`h-9 rounded-xl text-xs font-semibold transition-colors ${
                      mode === 'invite'
                        ? 'bg-[#25D366] text-[#0B141A]'
                        : 'text-[#8696A0] hover:text-[#E9EDEF]'
                    }`}
                  >
                    Accept Invite Token
                  </button>
                </div>
              ) : (
                currentFirebaseUser && (
                  <div className="mb-4 p-3.5 rounded-2xl bg-[#25D366]/10 border border-[#25D366]/30 space-y-2.5">
                    <p className="text-xs text-[#E9EDEF] leading-relaxed">
                      Signed in as{' '}
                      <span className="font-mono text-[#25D366]">
                        {currentFirebaseUser.email || currentFirebaseUser.uid}
                      </span>
                      . Lock this account as the platform Super Admin?
                    </p>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void handleInitWithCurrentUser()}
                      className="w-full h-10 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>Lock Current Account as Super Admin</span>
                    </button>
                  </div>
                )
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {mode === 'invite' && (
                  <div>
                    <label className="block text-xs font-medium text-[#8696A0] mb-1">
                      Invite Token
                    </label>
                    <div className="relative flex items-center">
                      <Ticket className="w-4 h-4 text-[#8696A0] absolute left-3.5 pointer-events-none" />
                      <input
                        type="text"
                        required
                        value={inviteToken}
                        onChange={(e) => setInviteToken(e.target.value)}
                        placeholder="inv_..."
                        className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                      />
                    </div>
                  </div>
                )}

                {(mode === 'super_init' || mode === 'invite') && (
                  <div>
                    <label className="block text-xs font-medium text-[#8696A0] mb-1">
                      Administrator Name
                    </label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your Admin Name"
                      className="w-full h-11 px-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1">
                    Admin email
                  </label>
                  <div className="relative flex items-center">
                    <Mail className="w-4 h-4 text-[#8696A0] absolute left-3.5 pointer-events-none" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="admin@domain.com"
                      className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder:text-[#8696A0]/60 focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-[#8696A0]">Password</label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={handleForgotPassword}
                        disabled={loading}
                        className="text-xs font-medium text-[#25D366] hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative flex items-center">
                    <Lock className="w-4 h-4 text-[#8696A0] absolute left-3.5 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="Enter password"
                      className="w-full h-11 pl-10 pr-11 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder:text-[#8696A0]/60 focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#8696A0] hover:text-[#E9EDEF]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {infoMsg && !error && (
                  <div className="rounded-xl bg-[#25D366]/10 border border-[#25D366]/25 p-3 flex items-start gap-2 text-xs text-[#25D366] leading-relaxed">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{infoMsg}</span>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-60 text-[#0B141A] text-sm font-semibold flex items-center justify-center gap-2 text-center leading-snug transition-colors mt-2"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {loading
                      ? 'Authenticating...'
                      : mode === 'super_init'
                        ? 'Create & Lock Super Admin'
                        : mode === 'invite'
                          ? 'Redeem Invite & Sign In'
                          : 'Sign in to NEXUS ADMIN PRO'}
                  </span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
