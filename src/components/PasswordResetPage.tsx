import React, { useEffect, useMemo, useState } from 'react';
import {
  applyActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { auth, db, sendEmailVerificationSmart } from '../firebase';
import { sendBrandedPasswordReset } from '../services/authMailService';
import {
  marketplaceAuth,
  refreshMarketplaceEmailVerification,
  resendMarketplaceEmailVerification,
} from '../services/marketplaceFirebase';
import { getKnownProfileForEmail } from '../utils/authProfileCache';
import { AmbientBackdrop } from './AmbientBackdrop';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { CelebrationConfetti } from './CelebrationConfetti';
import { PasswordResetEmailTemplate } from './PasswordResetEmailTemplate';

export interface PasswordResetPageProps {
  mode: 'resetPassword' | 'verifyEmail';
  oobCode: string;
  appName: string;
  emailSenderName: string;
  logoUrl?: string;
  supportEmail?: string;
  passwordMinLength?: number;
  currentProfileName?: string | null;
  currentProfileAvatar?: string | null;
  currentProfileAvatarColor?: string | null;
  currentUserEmail?: string | null;
  onComplete: () => void;
}

interface ResolvedAccountInfo {
  email: string;
  name: string | null;
  avatar?: string;
  avatarColor?: string;
}

export const PasswordResetPage: React.FC<PasswordResetPageProps> = ({
  mode,
  oobCode,
  appName,
  emailSenderName,
  logoUrl,
  supportEmail,
  passwordMinLength = 6,
  currentProfileName,
  currentProfileAvatar,
  currentProfileAvatarColor,
  currentUserEmail,
  onComplete,
}) => {
  const effectiveBrand = (emailSenderName || appName || 'NEXUS CHAT PRO').trim();
  const minLen = Math.max(6, Math.min(32, passwordMinLength || 6));

  const [verifying, setVerifying] = useState(Boolean(oobCode));
  const [codeError, setCodeError] = useState<string | null>(null);
  const [accountInfo, setAccountInfo] = useState<ResolvedAccountInfo | null>(null);

  // Set new password fields
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [resetDone, setResetDone] = useState(false);

  // Email verify completion state
  const [emailVerifiedDone, setEmailVerifiedDone] = useState(false);

  // Resend reset form fallback when link expired / missing oobCode
  const [resendEmail, setResendEmail] = useState('');
  const [resending, setResending] = useState(false);
  const [resendSuccess, setResendSuccess] = useState<string | null>(null);
  const [showTemplatePreview, setShowTemplatePreview] = useState(false);

  useEffect(() => {
    let active = true;

    const resolveNameForEmail = async (email: string): Promise<ResolvedAccountInfo> => {
      const normalized = email.trim().toLowerCase();
      const queryName =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('name')?.trim()
          : '';

      // 1. Live signed-in user matches this email
      const currentAuth = auth.currentUser;
      if (currentAuth && currentAuth.email?.trim().toLowerCase() === normalized) {
        let fetchedName = (currentProfileName || currentAuth.displayName || '').trim();
        let fetchedAvatar = currentProfileAvatar || currentAuth.photoURL || undefined;
        let fetchedColor = currentProfileAvatarColor || undefined;

        if (!fetchedName) {
          try {
            const snap = await getDoc(doc(db, 'users', currentAuth.uid));
            if (snap.exists()) {
              const data = snap.data() as {
                fullName?: string;
                avatarUrl?: string;
                avatarColor?: string;
              };
              if (data.fullName) fetchedName = data.fullName.trim();
              if (data.avatarUrl) fetchedAvatar = data.avatarUrl;
              if (data.avatarColor) fetchedColor = data.avatarColor;
            }
          } catch {
            // Safe fallback if Firestore read blocked
          }
        }
        if (fetchedName) {
          return {
            email,
            name: fetchedName,
            avatar: fetchedAvatar,
            avatarColor: fetchedColor || '#00A884',
          };
        }
      }

      // 2. Cached profile hint for this email on this browser
      const cached = getKnownProfileForEmail(email);
      if (cached?.name) {
        return {
          email,
          name: cached.name,
          avatar: cached.avatar,
          avatarColor: cached.avatarColor || '#00A884',
        };
      }

      // 3. Explicit query name fallback if present
      if (queryName) {
        return { email, name: queryName.slice(0, 60), avatarColor: '#00A884' };
      }

      return { email, name: null, avatarColor: '#00A884' };
    };

    const runVerification = async () => {
      if (!oobCode) {
        setVerifying(false);
        if (currentUserEmail) {
          const resolved = await resolveNameForEmail(currentUserEmail);
          if (active) {
            setAccountInfo(resolved);
            setResendEmail(currentUserEmail);
          }
        }
        return;
      }

      setVerifying(true);
      setCodeError(null);
      try {
        if (mode === 'verifyEmail') {
          let verifiedOk = false;
          try {
            await applyActionCode(auth, oobCode);
            if (auth.currentUser) {
              await auth.currentUser.reload().catch(() => {});
              await auth.currentUser.getIdToken(true).catch(() => {});
            }
            verifiedOk = true;
          } catch (primaryErr) {
            // Try secondary Marketplace Firebase project in case the verification link came from there
            try {
              await applyActionCode(marketplaceAuth, oobCode);
              if (marketplaceAuth.currentUser) {
                await refreshMarketplaceEmailVerification(marketplaceAuth.currentUser).catch(() => {});
              }
              verifiedOk = true;
            } catch {
              // If user is already verified on either project (e.g. clicked link twice), show success
              const primaryVerified = Boolean(auth.currentUser?.emailVerified);
              const marketVerified = Boolean(marketplaceAuth.currentUser?.emailVerified);
              if (primaryVerified || marketVerified) {
                verifiedOk = true;
              } else {
                throw primaryErr;
              }
            }
          }
          if (verifiedOk && active) {
            setEmailVerifiedDone(true);
          }
        } else {
          const email = await verifyPasswordResetCode(auth, oobCode);
          const resolved = await resolveNameForEmail(email);
          if (active) {
            setAccountInfo(resolved);
            setResendEmail(email);
          }
        }
      } catch (err) {
        if (!active) return;
        const code = (err as { code?: string })?.code || '';
        const isVerify = mode === 'verifyEmail';
        if (code.includes('expired-action-code')) {
          setCodeError(
            isVerify
              ? 'This email verification link has expired. Request a fresh verification link below.'
              : 'This password reset link has expired. Request a fresh link below to continue.'
          );
        } else if (code.includes('invalid-action-code')) {
          setCodeError(
            isVerify
              ? 'This email verification link has already been used or is invalid. If your account is not verified yet, send a fresh link below.'
              : 'This password reset link has already been used or is invalid. Request a new link below.'
          );
        } else {
          setCodeError(
            err instanceof Error
              ? err.message
              : isVerify
                ? 'Unable to verify your email link.'
                : 'Unable to verify your reset link.'
          );
        }
      } finally {
        if (active) setVerifying(false);
      }
    };

    void runVerification();
    return () => {
      active = false;
    };
  }, [
    mode,
    oobCode,
    currentProfileName,
    currentProfileAvatar,
    currentProfileAvatarColor,
    currentUserEmail,
  ]);

  const strength = useMemo(() => {
    if (!newPassword) return { score: 0, label: 'Enter password', color: 'bg-[#2A3942]' };
    let score = 0;
    if (newPassword.length >= minLen) score += 1;
    if (newPassword.length >= 10) score += 1;
    if (/[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword)) score += 1;
    if (/\d/.test(newPassword) || /[^A-Za-z0-9]/.test(newPassword)) score += 1;
    if (score <= 1) return { score: 1, label: 'Weak', color: 'bg-rose-500' };
    if (score === 2) return { score: 2, label: 'Fair', color: 'bg-amber-400' };
    if (score === 3) return { score: 3, label: 'Good', color: 'bg-[#53BDEB]' };
    return { score: 4, label: 'Strong', color: 'bg-[#25D366]' };
  }, [newPassword, minLen]);

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (newPassword.length < minLen) {
      setSubmitError(`Password must be at least ${minLen} characters long.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setSubmitError('Passwords do not match. Please re-enter carefully.');
      return;
    }

    setSubmitting(true);
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
      setResetDone(true);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code.includes('weak-password')) {
        setSubmitError('Password is too weak. Add uppercase letters, numbers, or symbols.');
      } else if (code.includes('expired-action-code') || code.includes('invalid-action-code')) {
        setCodeError('Your reset link expired before saving. Request a fresh link below.');
      } else {
        setSubmitError(
          err instanceof Error ? err.message : 'Could not update password. Please try again.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendResetLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setResendSuccess(null);
    const clean = resendEmail.trim();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setSubmitError('Please enter a valid email address.');
      return;
    }

    setResending(true);
    try {
      const result = await sendBrandedPasswordReset(clean, effectiveBrand);
      setResendSuccess(
        `A password reset link for ${result.appName} (${result.purpose}) has been sent to ${clean}. Check your Gmail Inbox or Spam folder.`
      );
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to send password reset email.'
      );
    } finally {
      setResending(false);
    }
  };

  const displayName = accountInfo?.name;

  return (
    <div className="min-h-dvh w-full max-w-full overflow-y-auto overflow-x-hidden safe-top safe-bottom-bar safe-x bg-[#0B141A] text-[#E9EDEF] relative flex flex-col items-center justify-center p-4 sm:p-6">
      <AmbientBackdrop variant="auth" />
      <CelebrationConfetti active={resetDone || emailVerifiedDone} />

      <div className="relative z-10 w-full max-w-md space-y-4 animate-panel-slide">
        {/* Top Brand Row */}
        <div className="flex items-center justify-between px-1">
          <button
            type="button"
            onClick={onComplete}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8696A0] hover:text-[#E9EDEF] transition-colors min-h-[36px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to {appName}</span>
          </button>

          <div className="flex items-center gap-2">
            <BrandLogo size={24} src={logoUrl} alt={appName} />
            <span className="text-xs font-display font-bold text-[#E9EDEF] truncate max-w-[160px]">
              {effectiveBrand}
            </span>
          </div>
        </div>

        {/* Main Glass Card */}
        <div className="rounded-3xl bg-[#111B21]/95 backdrop-blur-xl border border-[#222E35] shadow-2xl shadow-black/50 p-5 sm:p-7 space-y-5">
          {verifying ? (
            <div className="py-10 flex flex-col items-center text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center text-[#25D366]">
                <Loader2 className="w-7 h-7 animate-spin" />
              </div>
              <h1 className="text-lg font-display font-bold text-[#E9EDEF]">
                {mode === 'verifyEmail' ? 'Verifying your email...' : 'Checking your reset link...'}
              </h1>
              <p className="text-xs text-[#8696A0]">
                Securing your {effectiveBrand} session
              </p>
            </div>
          ) : mode === 'verifyEmail' && emailVerifiedDone ? (
            <div className="py-4 flex flex-col items-center text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-[#25D366]/15 border border-[#25D366]/40 flex items-center justify-center text-[#25D366] animate-avatar-zoom">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h1 className="text-xl font-display font-bold text-[#E9EDEF]">
                  Email Verified!
                </h1>
                <p className="text-sm text-[#8696A0] mt-1.5 leading-relaxed">
                  Your {effectiveBrand} email address is now verified and your account is ready.
                </p>
              </div>
              <button
                type="button"
                onClick={onComplete}
                className="w-full h-11 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
              >
                <span>Continue to {appName}</span>
              </button>
            </div>
          ) : resetDone ? (
            <div className="py-4 flex flex-col items-center text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-[#25D366]/15 border border-[#25D366]/40 flex items-center justify-center text-[#25D366] animate-avatar-zoom">
                <ShieldCheck className="w-8 h-8" />
              </div>
              <div>
                <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#25D366]/15 text-[#25D366] text-[11px] font-semibold mb-2">
                  <Sparkles className="w-3 h-3" />
                  <span>Password Updated</span>
                </div>
                <h1 className="text-xl font-display font-bold text-[#E9EDEF]">
                  {displayName ? `You're all set, ${displayName}!` : 'Password reset complete!'}
                </h1>
                <p className="text-xs sm:text-sm text-[#8696A0] mt-1.5 leading-relaxed">
                  Your new password has been saved for{' '}
                  <span className="text-[#E9EDEF] font-medium">
                    {accountInfo?.email || 'your account'}
                  </span>
                  . Sign in anytime using your updated credentials.
                </p>
              </div>
              <button
                type="button"
                onClick={onComplete}
                className="w-full h-11 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#25D366]/20 transition-all active:scale-[0.98]"
              >
                <span>Continue to Sign In</span>
              </button>
            </div>
          ) : oobCode && !codeError && mode === 'resetPassword' ? (
            <>
              {/* Header & Dynamic User Profile Card */}
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center text-[#25D366] shrink-0">
                    <KeyRound className="w-5 h-5" />
                  </div>
                  <div>
                    <h1 className="text-lg sm:text-xl font-display font-bold text-[#E9EDEF] leading-tight">
                      Set a New Password
                    </h1>
                    <p className="text-xs text-[#8696A0]">
                      App: <span className="text-[#25D366] font-semibold">{effectiveBrand}</span> · Applied for Password Reset
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-[#0B141A] border border-[#222E35] px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[#8696A0]">
                    Application: <strong className="text-[#25D366]">{effectiveBrand}</strong>
                  </span>
                  <span className="text-[#8696A0]">
                    Applied For: <strong className="text-[#E9EDEF]">Account Password Reset</strong>
                  </span>
                </div>

                {/* Dynamically Displays User Name & Avatar from Profile if Available */}
                {accountInfo && (
                  <div className="rounded-2xl bg-[#0B141A]/90 border border-[#202C33] p-3.5 flex items-center gap-3 animate-fade-in">
                    <Avatar
                      name={displayName || accountInfo.email}
                      src={accountInfo.avatar}
                      color={accountInfo.avatarColor || '#00A884'}
                      size="sm"
                      className="animate-avatar-zoom"
                    />
                    <div className="min-w-0 flex-1">
                      {displayName ? (
                        <>
                          <p className="text-sm font-semibold text-[#E9EDEF] truncate">
                            {displayName}
                          </p>
                          <p className="text-xs text-[#8696A0] truncate">
                            {accountInfo.email}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-xs text-[#8696A0]">Resetting password for</p>
                          <p className="text-sm font-semibold text-[#E9EDEF] truncate">
                            {accountInfo.email}
                          </p>
                        </>
                      )}
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 text-[#25D366] text-[10px] font-semibold shrink-0">
                      Verified Link
                    </span>
                  </div>
                )}
              </div>

              <form onSubmit={handleConfirmReset} className="space-y-4">
                {/* New Password */}
                <div>
                  <label
                    htmlFor="reset-new-password"
                    className="block text-xs font-semibold text-[#E9EDEF] mb-1.5"
                  >
                    New Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="reset-new-password"
                      type={showNewPwd ? 'text' : 'password'}
                      autoFocus
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        setSubmitError(null);
                      }}
                      placeholder={`At least ${minLen} characters`}
                      className="w-full h-11 pl-10 pr-11 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder:text-[#8696A0]/60 focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPwd((v) => !v)}
                      aria-label={showNewPwd ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[#8696A0] hover:text-[#E9EDEF]"
                    >
                      {showNewPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {/* Strength Indicator */}
                  <div className="mt-2 space-y-1">
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 2, 3, 4].map((lvl) => (
                        <div
                          key={lvl}
                          className={`h-1.5 rounded-full transition-colors duration-300 ${
                            strength.score >= lvl ? strength.color : 'bg-[#202C33]'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#8696A0]">
                        Min {minLen} chars · mix letters &amp; numbers
                      </span>
                      <span
                        className={`font-semibold ${
                          strength.score >= 3
                            ? 'text-[#25D366]'
                            : strength.score === 2
                              ? 'text-amber-400'
                              : 'text-[#8696A0]'
                        }`}
                      >
                        {strength.label}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Confirm Password */}
                <div>
                  <label
                    htmlFor="reset-confirm-password"
                    className="block text-xs font-semibold text-[#E9EDEF] mb-1.5"
                  >
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="reset-confirm-password"
                      type={showConfirmPwd ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        setSubmitError(null);
                      }}
                      placeholder="Re-enter your new password"
                      className="w-full h-11 pl-10 pr-11 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder:text-[#8696A0]/60 focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPwd((v) => !v)}
                      aria-label={showConfirmPwd ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[#8696A0] hover:text-[#E9EDEF]"
                    >
                      {showConfirmPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {confirmPassword && newPassword === confirmPassword && (
                    <p className="text-[11px] text-[#25D366] flex items-center gap-1 mt-1">
                      <Check className="w-3.5 h-3.5" />
                      <span>Passwords match</span>
                    </p>
                  )}
                </div>

                {submitError && (
                  <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{submitError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || !newPassword || !confirmPassword}
                  className="w-full h-11 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#25D366]/20 transition-all active:scale-[0.98]"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>{submitting ? 'Updating Password...' : 'Save New Password'}</span>
                </button>
              </form>
            </>
          ) : mode === 'verifyEmail' ? (
            /* Expired / Invalid Verification Link State */
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-lg font-display font-bold text-[#E9EDEF]">
                    Email Verification Link
                  </h1>
                  <p className="text-xs text-[#8696A0]">
                    Verify your Gmail address for {effectiveBrand}
                  </p>
                </div>
              </div>

              {codeError && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{codeError}</span>
                </div>
              )}

              {submitError && (
                <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl p-2.5">
                  {submitError}
                </p>
              )}

              {resendSuccess && (
                <p className="text-xs text-[#25D366] bg-[#25D366]/10 border border-[#25D366]/25 rounded-xl p-2.5">
                  {resendSuccess}
                </p>
              )}

              <button
                type="button"
                disabled={resending}
                onClick={async () => {
                  setSubmitError(null);
                  setResendSuccess(null);
                  setResending(true);
                  try {
                    if (auth.currentUser && !auth.currentUser.emailVerified) {
                      auth.useDeviceLanguage();
                      await sendEmailVerificationSmart(auth.currentUser);
                      setResendSuccess(
                        `Fresh verification link sent to ${auth.currentUser.email}. Check Inbox, Promotions & Spam.`
                      );
                    } else if (
                      marketplaceAuth.currentUser &&
                      !marketplaceAuth.currentUser.emailVerified
                    ) {
                      await resendMarketplaceEmailVerification(marketplaceAuth.currentUser);
                      setResendSuccess(
                        `Fresh verification link sent to ${marketplaceAuth.currentUser.email}. Check Inbox, Promotions & Spam.`
                      );
                    } else if (auth.currentUser?.emailVerified || marketplaceAuth.currentUser?.emailVerified) {
                      setEmailVerifiedDone(true);
                    } else {
                      setSubmitError('Please sign in first to send a fresh verification link.');
                    }
                  } catch (err) {
                    setSubmitError(
                      err instanceof Error ? err.message : 'Unable to resend verification email.'
                    );
                  } finally {
                    setResending(false);
                  }
                }}
                className="w-full h-11 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-60 text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
              >
                {resending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                <span>{resending ? 'Sending...' : 'Send Fresh Verification Email'}</span>
              </button>

              <button
                type="button"
                onClick={onComplete}
                className="w-full h-10 rounded-full bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] transition-colors"
              >
                Back to {appName}
              </button>
            </div>
          ) : (
            /* Invalid / Expired Link or Request Fresh Reset Link */
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-lg font-display font-bold text-[#E9EDEF]">
                    Reset Your Password
                  </h1>
                  <p className="text-xs text-[#8696A0]">
                    {codeError
                      ? 'Request a fresh reset email below'
                      : `Receive a reset link in Gmail for ${effectiveBrand}`}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-[#0B141A] border border-[#222E35] px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[#8696A0]">
                  App: <strong className="text-[#25D366]">{effectiveBrand}</strong>
                </span>
                <span className="text-[#8696A0]">
                  Applied For: <strong className="text-[#E9EDEF]">Password Reset</strong>
                </span>
              </div>

              {codeError && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{codeError}</span>
                </div>
              )}

              <form onSubmit={handleSendResetLink} className="space-y-3">
                <div>
                  <label
                    htmlFor="resend-reset-email"
                    className="block text-xs font-semibold text-[#E9EDEF] mb-1.5"
                  >
                    Account Email Address
                  </label>
                  <input
                    id="resend-reset-email"
                    type="email"
                    value={resendEmail}
                    onChange={(e) => {
                      setResendEmail(e.target.value);
                      setSubmitError(null);
                    }}
                    placeholder="you@example.com"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder:text-[#8696A0]/60 focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                  />
                </div>

                {submitError && (
                  <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl p-2.5">
                    {submitError}
                  </p>
                )}

                {resendSuccess && (
                  <p className="text-xs text-[#25D366] bg-[#25D366]/10 border border-[#25D366]/25 rounded-xl p-2.5">
                    {resendSuccess}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={resending}
                  className="w-full h-11 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                >
                  {resending && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{resending ? 'Sending link...' : 'Send Password Reset Email'}</span>
                </button>
              </form>
            </div>
          )}

          {/* Optional Collapsible Email Template Preview */}
          <div className="pt-2 border-t border-[#202C33]">
            <button
              type="button"
              onClick={() => setShowTemplatePreview((prev) => !prev)}
              className="w-full text-[11px] font-medium text-[#8696A0] hover:text-[#25D366] flex items-center justify-center gap-1 py-1 transition-colors"
            >
              <span>
                {showTemplatePreview
                  ? 'Hide Password Reset email preview'
                  : 'Preview Password Reset email format'}
              </span>
            </button>

            {showTemplatePreview && (
              <div className="mt-2 animate-fade-in">
                <PasswordResetEmailTemplate
                  appName={appName}
                  senderName={effectiveBrand}
                  recipientName={displayName}
                  recipientEmail={accountInfo?.email || resendEmail || undefined}
                  supportEmail={supportEmail}
                  logoUrl={logoUrl}
                  compact
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
