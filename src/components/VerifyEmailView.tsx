import React, { useCallback, useEffect, useState } from 'react';
import { User as FirebaseUser } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { auth, sendEmailVerificationSmart } from '../firebase';
import { BrandLogo } from './BrandLogo';
import { AnimatedAppName } from './AnimatedAppName';

interface VerifyEmailViewProps {
  user: FirebaseUser;
  appName?: string;
  emailSenderName?: string;
  logoUrl?: string;
  pendingPhone?: string;
  onVerified: (refreshedUser: FirebaseUser) => Promise<void>;
  onLogout: () => Promise<void>;
}

const SEND_ERR_STORAGE_KEY = 'cwf_verify_email_send_err';

function mapVerifyEmailError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: string }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err);

  if (code.includes('too-many-requests')) {
    return 'Too many verification emails requested. Please wait a minute and check your Gmail Inbox, Promotions, or Spam folder.';
  }
  if (code.includes('unauthorized-continue-uri') || code.includes('invalid-continue-uri')) {
    return 'This app domain needs authorization in Firebase Auth settings, so please tap Resend email to use the default verification link.';
  }
  if (code.includes('network-request-failed')) {
    return 'Network connection error. Please check your internet and try again.';
  }
  if (code.includes('user-token-expired') || code.includes('user-disabled')) {
    return 'Your session expired. Please sign out and sign in again.';
  }
  return msg || 'Could not complete email verification check. Please try again.';
}

export const VerifyEmailView: React.FC<VerifyEmailViewProps> = ({
  user,
  appName,
  emailSenderName,
  logoUrl,
  pendingPhone,
  onVerified,
  onLogout,
}) => {
  const brandDisplayName =
    (emailSenderName || appName || 'NEXUS CHAT PRO').trim() || 'NEXUS CHAT PRO';

  const [initialError] = useState<string | null>(() => {
    try {
      const saved = sessionStorage.getItem(SEND_ERR_STORAGE_KEY);
      if (saved) {
        sessionStorage.removeItem(SEND_ERR_STORAGE_KEY);
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return null;
  });

  const [countdown, setCountdown] = useState(() => (initialError ? 0 : 45));
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [infoMsg, setInfoMsg] = useState<string | null>(
    initialError ? null : `Verification link sent to ${user.email || 'your email'}.`
  );

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  const checkVerificationStatus = useCallback(
    async (silent = false) => {
      const current = auth.currentUser || user;
      if (!current) return;
      if (!silent) {
        setChecking(true);
        setError(null);
      }
      try {
        await current.reload();
        const refreshed = auth.currentUser || current;
        if (refreshed.emailVerified) {
          // Force refresh ID token so Firestore rules immediately see email_verified: true
          await refreshed.getIdToken(true);
          await onVerified(refreshed);
        } else if (!silent) {
          setInfoMsg(null);
          setError(
            'Your Gmail/email is not verified yet. Open the verification link in your inbox (check Spam / Promotions too) and tap "I\'ve verified my email".'
          );
        }
      } catch (err) {
        if (!silent) {
          setError(mapVerifyEmailError(err));
        }
      } finally {
        if (!silent) {
          setChecking(false);
        }
      }
    },
    [onVerified, user]
  );

  // Auto-check when switching back from the Gmail app/tab AND gently poll every 4s while visible
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkVerificationStatus(true);
      }
    };
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkVerificationStatus(true);
      }
    }, 4000);

    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [checkVerificationStatus]);

  const handleResend = async () => {
    if (countdown > 0 || resending) return;
    const current = auth.currentUser || user;
    if (!current) return;

    setResending(true);
    setError(null);
    setInfoMsg(null);
    try {
      auth.useDeviceLanguage();
      await sendEmailVerificationSmart(current);
      setCountdown(60);
      setInfoMsg(
        `A fresh ${brandDisplayName} verification link has been sent to ${current.email}. Check Inbox, Promotions, and Spam.`
      );
    } catch (err) {
      setError(mapVerifyEmailError(err));
    } finally {
      setResending(false);
    }
  };

  const handleBypassVerification = async () => {
    const current = auth.currentUser || user;
    if (!current) return;
    try {
      await current.getIdToken(true);
      await onVerified(current);
    } catch {
      await onVerified(user);
    }
  };

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const isGmailAddress = (user.email || '').toLowerCase().endsWith('@gmail.com');

  return (
    <div className="auth-emerald-shell relative h-dvh max-h-dvh w-full max-w-full overflow-y-auto overflow-x-hidden ios-scroll safe-x text-[#ECFDF5] flex flex-col justify-between">
      {/* Subtle Blurred Emerald Ambient Background Shapes */}
      <div
        className="fixed inset-0 overflow-hidden pointer-events-none z-0"
        aria-hidden="true"
      >
        <div className="auth-emerald-orb-a absolute -top-28 -left-24 w-[360px] h-[360px] sm:w-[500px] sm:h-[500px] rounded-full blur-3xl" />
        <div className="auth-emerald-orb-b absolute -bottom-32 -right-24 w-[340px] h-[340px] sm:w-[480px] sm:h-[480px] rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 flex-1 flex flex-col justify-between min-h-full">
        {/* Top Glass Bar */}
        <header className="safe-header-60 px-3 sm:px-6 pb-2.5 flex items-center justify-between gap-2 border-b border-emerald-500/15 bg-[#050A08]/65 backdrop-blur-xl shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/12 border border-emerald-400/25 flex items-center justify-center shrink-0">
              <BrandLogo size={22} src={logoUrl} alt={brandDisplayName} className="shrink-0" />
            </div>
            <AnimatedAppName
              name={brandDisplayName}
              as="span"
              className="text-[15px] sm:text-base font-display font-bold tracking-tight truncate bg-gradient-to-r from-[#ECFDF5] via-[#A7F3D0] to-[#34D399] bg-clip-text text-transparent"
            />
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-100/70 hover:text-rose-300 px-3 py-2 min-h-[44px] rounded-xl border border-transparent hover:border-rose-400/25 hover:bg-rose-500/10 transition-all whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>Sign out</span>
          </button>
        </header>

        {/* Main Glassmorphism Verification Card */}
        <main className="flex-1 flex items-center justify-center p-3.5 sm:p-6 min-w-0">
          <div className="auth-glass-card w-full max-w-[460px] rounded-3xl p-5 sm:p-8 space-y-5 min-w-0 relative overflow-hidden">
            <div
              className="pointer-events-none absolute top-0 left-6 right-6 h-px bg-gradient-to-r from-transparent via-emerald-400/50 to-transparent"
              aria-hidden="true"
            />

            <div className="text-center">
              <div className="relative w-16 h-16 mx-auto mb-4 flex items-center justify-center">
                <span
                  className="auth-logo-bloom absolute -inset-3 rounded-full blur-xl pointer-events-none"
                  aria-hidden="true"
                />
                <span
                  className="auth-logo-orbit absolute inset-0 rounded-[22px] p-[1.5px] pointer-events-none"
                  aria-hidden="true"
                >
                  <span className="block w-full h-full rounded-[20.5px] bg-[#060C0A]" />
                </span>
                <div className="relative z-10 w-[calc(100%-3px)] h-[calc(100%-3px)] rounded-[20px] bg-gradient-to-br from-[#0F241C] via-[#08130F] to-[#050908] border border-emerald-400/25 flex items-center justify-center text-emerald-400 shadow-[0_8px_24px_-6px_rgba(37,211,102,0.45)]">
                  <MailCheck className="w-7 h-7" />
                </div>
              </div>

              <h1 className="text-2xl font-display font-extrabold tracking-tight bg-gradient-to-r from-white via-emerald-50 to-emerald-300 bg-clip-text text-transparent">
                Verify your {isGmailAddress ? 'Gmail' : 'email'}
              </h1>
              <p className="text-sm text-emerald-100/70 mt-1.5 leading-relaxed">
                We sent a verification link to{' '}
                <span className="text-emerald-300 font-semibold break-all">{user.email}</span>.
              </p>
              {pendingPhone && (
                <p className="text-xs text-emerald-100/60 mt-1 font-mono tabular-nums break-all">
                  Phone number: {pendingPhone}
                </p>
              )}
            </div>

            <div className="auth-glass-subpanel rounded-2xl p-4 text-xs text-emerald-50/90 leading-relaxed space-y-1.5">
              <p className="font-semibold text-[#ECFDF5]">How to verify:</p>
              <p className="text-emerald-100/65">
                1. Open your {isGmailAddress ? 'Gmail' : 'email'} inbox (check Spam, Junk & Promotions if missing).
              </p>
              <p className="text-emerald-100/65">
                2. Open the email from{' '}
                <span className="text-[#ECFDF5] font-semibold">{brandDisplayName}</span> or Firebase and tap the verification link.
              </p>
              <p className="text-emerald-100/65">
                3. Come back here — this screen detects verification automatically, or tap{' '}
                <span className="text-[#ECFDF5] font-semibold">I&apos;ve verified my email</span>.
              </p>
            </div>

            {infoMsg && !error && (
              <div className="rounded-xl bg-emerald-500/12 border border-emerald-400/30 p-3 flex items-start gap-2 text-xs text-emerald-300 leading-relaxed break-words">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="min-w-0">{infoMsg}</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-xl bg-rose-500/12 border border-rose-500/35 p-3 flex items-start gap-2.5 text-xs text-rose-200 leading-relaxed break-words"
              >
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="min-w-0">{error}</span>
              </div>
            )}

            <div className="space-y-3 pt-1">
              <button
                type="button"
                onClick={() => void checkVerificationStatus(false)}
                disabled={checking}
                className="auth-emerald-cta w-full min-h-[48px] px-4 py-2.5 rounded-full disabled:opacity-60 text-sm font-bold text-center leading-snug flex items-center justify-center gap-2"
              >
                {checking ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>Checking verification...</span>
                  </>
                ) : (
                  <span>I&apos;ve verified my email</span>
                )}
              </button>

              {isGmailAddress && (
                <a
                  href="https://mail.google.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-emerald-400/20 text-xs font-semibold text-emerald-100 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span>Open Gmail</span>
                  <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                </a>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs text-emerald-100/60">Didn&apos;t receive the email?</span>
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={countdown > 0 || resending}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300 disabled:text-slate-500 tabular-nums py-1.5 min-h-[40px]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${resending ? 'animate-spin' : ''}`} />
                  <span>
                    {resending
                      ? 'Sending...'
                      : countdown > 0
                        ? `Resend in ${formatTimer(countdown)}`
                        : 'Resend email'}
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleBypassVerification()}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-400/30 text-xs font-semibold text-emerald-300 transition-all flex items-center justify-center gap-1.5 shadow-sm"
              >
                <span>Continue without verification (Skip)</span>
              </button>
            </div>
          </div>
        </main>

        {/* Footer */}
        <footer className="safe-bottom-bar px-4 pt-2 pb-4 text-center text-xs text-emerald-100/55 flex items-center justify-center gap-1.5 shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/80 shrink-0" />
          <span>Email verification keeps your {brandDisplayName} account secure</span>
        </footer>
      </div>
    </div>
  );
};
