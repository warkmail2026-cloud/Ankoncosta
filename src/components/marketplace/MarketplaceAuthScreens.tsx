import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  User,
  X,
  Zap,
} from 'lucide-react';
import {
  MARKETPLACE_SECONDARY_PROJECT_ID,
  marketplaceAuth,
  resendMarketplaceEmailVerification,
  sendMarketplacePasswordReset,
  signInMarketplaceWithEmail,
  signInMarketplaceWithGoogle,
  signUpMarketplaceWithEmail,
  upsertMarketplaceUserProfile,
} from '../../services/marketplaceFirebase';
import { apiFetch } from '../../services/apiClient';
import { getMarketplaceIdToken } from '../../services/marketplaceFirebase';

export type MarketplaceAuthScreenMode = 'login' | 'signup' | 'forgot' | 'otp';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface PasswordStrengthResult {
  score: number; // 0..4
  label: string;
  barColor: string;
  checks: {
    length: boolean;
    upper: boolean;
    number: boolean;
    symbol: boolean;
  };
}

function evaluateStrength(pw: string): PasswordStrengthResult {
  const checks = {
    length: pw.length >= 8,
    upper: /[A-Z]/.test(pw),
    number: /\d/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw),
  };
  const score = [checks.length, checks.upper, checks.number, checks.symbol].filter(Boolean).length;
  if (!pw) return { score: 0, label: '', barColor: 'bg-slate-200', checks };
  if (score <= 1) return { score: 1, label: 'Weak', barColor: 'bg-rose-500', checks };
  if (score === 2) return { score: 2, label: 'Fair', barColor: 'bg-amber-500', checks };
  if (score === 3) return { score: 3, label: 'Good', barColor: 'bg-blue-500', checks };
  return { score: 4, label: 'Strong', barColor: 'bg-emerald-500', checks };
}

function mapAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  if (code.includes('email-already-in-use')) {
    return 'This email is already registered. Please sign in instead.';
  }
  if (code.includes('invalid-credential') || code.includes('wrong-password')) {
    return 'Incorrect email or password. Please double-check and try again.';
  }
  if (code.includes('user-not-found')) {
    return 'No account found with this email. Please create an account first.';
  }
  if (code.includes('weak-password')) {
    return 'Password is too weak. Use at least 8 characters with numbers and letters.';
  }
  if (code.includes('invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (code.includes('too-many-requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (code.includes('popup-closed-by-user')) {
    return 'Google sign-in popup was closed before completing login.';
  }
  if (code.includes('popup-blocked')) {
    return 'Your browser blocked the sign-in popup. Please allow popups and retry.';
  }
  if (code.includes('operation-not-allowed')) {
    return `This sign-in method is not enabled yet in Firebase Console (${MARKETPLACE_SECONDARY_PROJECT_ID}).`;
  }
  if (code.includes('unauthorized-domain')) {
    return `Add this app domain to Authorized Domains in Firebase Console (${MARKETPLACE_SECONDARY_PROJECT_ID}).`;
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return 'Authentication failed. Please try again.';
}

const GoogleGlyph: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

interface MarketplaceAuthScreensProps {
  initialScreen?: MarketplaceAuthScreenMode;
  onAuthenticated: (portal: 'buyer' | 'seller' | 'admin') => Promise<void> | void;
  onOpenSellerLogin?: () => void;
  onClose?: () => void;
  onToast?: (msg: string) => void;
}

export const MarketplaceAuthScreens: React.FC<MarketplaceAuthScreensProps> = ({
  initialScreen = 'login',
  onAuthenticated,
  onOpenSellerLogin,
  onClose,
  onToast,
}) => {
  const [screen, setScreen] = useState<MarketplaceAuthScreenMode>(initialScreen);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [shakeKey, setShakeKey] = useState(0);

  // Login fields
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Signup fields
  const [fullName, setFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Forgot password field
  const [forgotEmail, setForgotEmail] = useState('');

  // OTP verification state
  const [otpEmail, setOtpEmail] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [otpChannel, setOtpChannel] = useState<'email_otp' | 'firebase_link'>('firebase_link');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  const strength = useMemo(() => evaluateStrength(signupPassword), [signupPassword]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = window.setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [otpCooldown]);

  const clearAlerts = () => {
    setError('');
    setSuccessMsg('');
  };

  const triggerError = (msg: string) => {
    setError(msg);
    setSuccessMsg('');
    setShakeKey((k) => k + 1);
  };

  const switchScreen = (next: MarketplaceAuthScreenMode) => {
    clearAlerts();
    setScreen(next);
  };

  const registerPhoneAliasSafe = async (phoneNumber: string, email: string) => {
    const cleanPhone = phoneNumber.trim();
    if (!cleanPhone) return;
    try {
      await apiFetch('/api/marketplace/auth/register-phone-alias', {
        method: 'POST',
        withAuth: true,
        bearerTokenProvider: getMarketplaceIdToken,
        body: JSON.stringify({ phoneNumber: cleanPhone, email: email.trim() }),
      });
    } catch {
      // Non-fatal phone login alias sync
    }
  };

  const sendOtpForEmail = async (targetEmail: string) => {
    try {
      const res = await apiFetch('/api/marketplace/auth/otp/send', {
        method: 'POST',
        body: JSON.stringify({ email: targetEmail }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        deliveryChannel?: 'email_otp' | 'firebase_link';
        message?: string;
        error?: string;
      };
      if (json.ok) {
        setOtpChannel(json.deliveryChannel === 'email_otp' ? 'email_otp' : 'firebase_link');
        setOtpCooldown(30);
        if (json.message) setSuccessMsg(json.message);
      }
    } catch {
      setOtpChannel('firebase_link');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || googleBusy) return;
    clearAlerts();

    const identifier = loginIdentifier.trim();
    if (!identifier) {
      triggerError('Please enter your email address or phone number.');
      return;
    }
    if (!loginPassword) {
      triggerError('Please enter your password.');
      return;
    }

    setBusy(true);
    try {
      let resolvedEmail = identifier;
      if (!identifier.includes('@')) {
        const res = await apiFetch('/api/marketplace/auth/resolve-login-identifier', {
          method: 'POST',
          body: JSON.stringify({ identifier }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          email?: string;
          error?: string;
        };
        if (!res.ok || !data.email) {
          throw new Error(data.error || 'No account found for that phone number.');
        }
        resolvedEmail = data.email;
      }

      if (!EMAIL_RE.test(resolvedEmail)) {
        throw new Error('Please enter a valid email address or registered phone number.');
      }

      await signInMarketplaceWithEmail({
        email: resolvedEmail,
        password: loginPassword,
        rememberMe,
      });

      setSuccessMsg('Signed in successfully! Taking you to the Marketplace...');
      onToast?.('Welcome back to NEXUS Marketplace!');
      await onAuthenticated('buyer');
    } catch (err) {
      triggerError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || googleBusy) return;
    clearAlerts();

    const cleanName = fullName.trim();
    const cleanEmail = signupEmail.trim();
    const cleanPhone = signupPhone.trim();

    if (cleanName.length < 2) {
      triggerError('Please enter your full name.');
      return;
    }
    if (!EMAIL_RE.test(cleanEmail)) {
      triggerError('Please enter a valid email address.');
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 8) {
      triggerError('Please enter a valid phone number.');
      return;
    }
    if (signupPassword.length < 8) {
      triggerError('Password must be at least 8 characters long.');
      return;
    }
    if (signupPassword !== confirmPassword) {
      triggerError('Passwords do not match. Please re-enter carefully.');
      return;
    }

    setBusy(true);
    try {
      const result = await signUpMarketplaceWithEmail({
        fullName: cleanName,
        email: cleanEmail,
        phoneNumber: cleanPhone,
        password: signupPassword,
        rememberMe,
      });

      await registerPhoneAliasSafe(cleanPhone, cleanEmail);
      setOtpEmail(cleanEmail);
      setOtpDigits(['', '', '', '', '', '']);
      await sendOtpForEmail(cleanEmail);
      setScreen('otp');
      if (result.firestoreWarning) {
        setSuccessMsg('Account created! Please verify your email below to continue.');
      } else {
        setSuccessMsg('Account created and profile saved! Verify your email below.');
      }
      onToast?.('Account created! Complete verification to continue.');
    } catch (err) {
      triggerError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (busy || googleBusy) return;
    clearAlerts();
    setGoogleBusy(true);
    try {
      const { user } = await signInMarketplaceWithGoogle(rememberMe);
      setSuccessMsg(`Welcome, ${user.displayName || user.email || 'Shopper'}! Redirecting...`);
      onToast?.('Signed in with Google!');
      await onAuthenticated('buyer');
    } catch (err) {
      triggerError(mapAuthError(err));
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    clearAlerts();
    const cleanEmail = forgotEmail.trim();
    if (!EMAIL_RE.test(cleanEmail)) {
      triggerError('Please enter a valid registered email address.');
      return;
    }
    setBusy(true);
    try {
      await sendMarketplacePasswordReset(cleanEmail);
      setSuccessMsg(`Password reset link sent to ${cleanEmail}. Check your inbox and spam folder.`);
      onToast?.('Password reset email sent!');
    } catch (err) {
      triggerError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOtpDigitChange = (idx: number, rawVal: string) => {
    const digitsOnly = rawVal.replace(/\D/g, '');
    if (!digitsOnly) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[idx] = '';
        return next;
      });
      return;
    }
    if (digitsOnly.length > 1) {
      const sliced = digitsOnly.slice(0, 6).split('');
      setOtpDigits((prev) => {
        const next = [...prev];
        for (let i = 0; i < 6; i++) {
          next[i] = sliced[i] || '';
        }
        return next;
      });
      const focusIdx = Math.min(5, sliced.length - 1);
      otpRefs.current[focusIdx]?.focus();
      return;
    }
    setOtpDigits((prev) => {
      const next = [...prev];
      next[idx] = digitsOnly;
      return next;
    });
    if (idx < 5) {
      otpRefs.current[idx + 1]?.focus();
    }
  };

  const handleOtpVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    clearAlerts();
    const code = otpDigits.join('');
    if (code.length !== 6) {
      triggerError('Please enter all 6 digits of your verification code.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/marketplace/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ email: otpEmail, code }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        verified?: boolean;
        error?: string;
      };
      if (!res.ok || !json.verified) {
        throw new Error(json.error || 'Invalid verification code.');
      }
      if (marketplaceAuth.currentUser) {
        await upsertMarketplaceUserProfile({
          user: marketplaceAuth.currentUser,
          authProvider: 'password',
          phoneVerified: true,
        }).catch(() => {});
      }
      setSuccessMsg('Verified successfully! Entering Marketplace...');
      onToast?.('Account verified! Welcome to NEXUS Marketplace.');
      await onAuthenticated('buyer');
    } catch (err) {
      triggerError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckFirebaseLink = async () => {
    if (busy) return;
    clearAlerts();
    setBusy(true);
    try {
      const user = marketplaceAuth.currentUser;
      if (!user) throw new Error('Please sign in again to verify your account.');
      await user.reload();
      await user.getIdToken(true);
      await upsertMarketplaceUserProfile({
        user,
        authProvider: 'password',
        accountStatus: user.emailVerified ? 'active' : 'pending_verification',
      }).catch(() => {});
      if (user.emailVerified) {
        setSuccessMsg('Email verified! Redirecting to Marketplace...');
        onToast?.('Email verified!');
        await onAuthenticated('buyer');
      } else {
        setSuccessMsg('Continuing to Marketplace — remember to click the verification link in your inbox!');
        await onAuthenticated('buyer');
      }
    } catch (err) {
      triggerError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (otpCooldown > 0 || busy) return;
    clearAlerts();
    setBusy(true);
    try {
      await resendMarketplaceEmailVerification(marketplaceAuth.currentUser).catch(() => {});
      await sendOtpForEmail(otpEmail);
      setOtpCooldown(30);
    } catch (err) {
      triggerError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-dvh w-full items-center justify-center overflow-x-hidden overflow-y-auto bg-white px-4 py-6 text-slate-900 sm:px-6 lg:px-8">
      {/* Subtle Animated Ambient Blue & Purple Gradient Orbs */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <motion.div
          animate={{ x: [0, 32, -18, 0], y: [0, -24, 18, 0], scale: [1, 1.08, 0.96, 1] }}
          transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-gradient-to-br from-blue-400/25 via-indigo-400/20 to-purple-400/25 blur-3xl sm:h-[28rem] sm:w-[28rem]"
        />
        <motion.div
          animate={{ x: [0, -28, 22, 0], y: [0, 26, -16, 0], scale: [1, 0.94, 1.08, 1] }}
          transition={{ duration: 19, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -bottom-28 -right-24 h-96 w-96 rounded-full bg-gradient-to-tr from-purple-400/25 via-violet-400/20 to-blue-400/25 blur-3xl sm:h-[32rem] sm:w-[32rem]"
        />
      </div>

      {/* Close button */}
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close authentication"
          className="fixed right-4 top-4 z-30 flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/80 bg-white/90 text-slate-600 shadow-sm transition-all hover:scale-105 hover:bg-slate-50 hover:text-slate-900 sm:right-6 sm:top-6"
        >
          <X className="h-5 w-5" />
        </button>
      )}

      {/* Main Responsive Split Container */}
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 grid w-full max-w-5xl overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_24px_80px_-20px_rgba(79,70,229,0.18)] lg:grid-cols-12"
      >
        {/* Left Gradient Brand Hero Panel (desktop/tablet) */}
        <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-blue-600 via-indigo-600 to-purple-700 p-10 text-white lg:col-span-5 lg:flex">
          {/* Decorative animated rings */}
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 48, repeat: Infinity, ease: 'linear' }}
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full border border-white/15"
          />
          <motion.div
            animate={{ rotate: -360 }}
            transition={{ duration: 60, repeat: Infinity, ease: 'linear' }}
            className="pointer-events-none absolute -bottom-28 -left-24 h-80 w-80 rounded-full border border-white/10"
          />

          <div className="relative z-10 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/20 shadow-lg ring-1 ring-white/30">
              <ShoppingBag className="h-6 w-6 text-white" />
            </div>
            <div>
              <div className="text-lg font-extrabold tracking-tight">NEXUS Market</div>
              <div className="text-[11px] font-medium text-blue-100/90">
                Premium E-Commerce Platform
              </div>
            </div>
          </div>

          <div className="relative z-10 my-10 space-y-4">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-white ring-1 ring-white/25">
              <Sparkles className="h-3.5 w-3.5" />
              Next-Gen Shopping Security
            </div>
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight">
              Shop smarter with effortless, secure access.
            </h1>
            <p className="text-sm leading-relaxed text-blue-100/90">
              Sign in to track orders in real time, unlock exclusive flash deals, save favorites, and check out in seconds.
            </p>
          </div>

          <div className="relative z-10 grid gap-3">
            {[
              { icon: ShieldCheck, title: 'Buyer Protection', sub: 'Encrypted checkout & safe returns' },
              { icon: Truck, title: 'Express Delivery', sub: 'Live parcel tracking across Bangladesh' },
              { icon: Zap, title: 'Instant Rewards', sub: 'Earn coins & vouchers on every order' },
            ].map((item, i) => (
              <motion.div
                key={item.title}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.18 + i * 0.08, duration: 0.4 }}
                className="flex items-center gap-3 rounded-2xl bg-white/12 p-3 ring-1 ring-white/15"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20">
                  <item.icon className="h-4.5 w-4.5 text-white" />
                </div>
                <div>
                  <div className="text-xs font-bold text-white">{item.title}</div>
                  <div className="text-[11px] text-blue-100/85">{item.sub}</div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>

        {/* Right Clean White Form Panel */}
        <div className="flex flex-col justify-center bg-white p-6 sm:p-9 lg:col-span-7 lg:p-11">
          {/* Compact mobile brand header */}
          <div className="mb-6 flex items-center justify-center gap-2.5 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-purple-600 text-white shadow-md shadow-indigo-500/25">
              <ShoppingBag className="h-5 w-5" />
            </div>
            <div className="text-left">
              <div className="bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-lg font-extrabold tracking-tight text-transparent">
                NEXUS Market
              </div>
              <div className="text-[11px] font-medium text-slate-500">
                Secure Account Portal
              </div>
            </div>
          </div>

          {/* Animated Login / Sign Up Sliding Pill Switcher */}
          {(screen === 'login' || screen === 'signup') && (
            <div className="mx-auto mb-6 grid w-full max-w-sm grid-cols-2 rounded-2xl bg-slate-100/90 p-1.5 ring-1 ring-slate-200/70">
              {(['login', 'signup'] as const).map((tab) => {
                const active = screen === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => switchScreen(tab)}
                    className={`relative rounded-xl py-2.5 text-xs font-bold transition-colors sm:text-sm ${
                      active ? 'text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="authActiveTabPill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 shadow-md shadow-indigo-500/25"
                      />
                    )}
                    <span className="relative z-10">
                      {tab === 'login' ? 'Sign In' : 'Create Account'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Animated Alert Banners */}
          <AnimatePresence mode="wait">
            {error && (
              <motion.div
                key={`err-${shakeKey}`}
                initial={{ opacity: 0, y: -6, x: -6 }}
                animate={{ opacity: 1, y: 0, x: [0, -6, 6, -4, 4, 0] }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.32 }}
                className="mb-4 flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-medium text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                <span>{error}</span>
              </motion.div>
            )}
            {successMsg && !error && (
              <motion.div
                key="success-banner"
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6 }}
                className="mb-4 flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-medium text-emerald-700"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>{successMsg}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Animated Screen Views */}
          <AnimatePresence mode="wait">
            {/* ==================== 1. LOGIN PAGE ==================== */}
            {screen === 'login' && (
              <motion.div
                key="screen-login"
                initial={{ opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 16 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="mb-5">
                  <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">
                    Welcome back
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 sm:text-sm">
                    Sign in with your email or phone number to continue shopping.
                  </p>
                </div>

                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      Email or Phone Number
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        autoComplete="username"
                        value={loginIdentifier}
                        onChange={(e) => setLoginIdentifier(e.target.value)}
                        placeholder="you@example.com or +8801XXXXXXXXX"
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-3 pl-10 pr-4 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/12"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-700">Password</label>
                      <button
                        type="button"
                        onClick={() => {
                          setForgotEmail(loginIdentifier.includes('@') ? loginIdentifier : '');
                          switchScreen('forgot');
                        }}
                        className="text-xs font-semibold text-indigo-600 transition-colors hover:text-purple-700"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type={showLoginPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-3 pl-10 pr-11 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/12"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((s) => !s)}
                        aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 transition-colors hover:text-slate-700"
                      >
                        {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 accent-indigo-600"
                    />
                    Remember me on this device
                  </label>

                  <motion.button
                    whileTap={{ scale: 0.985 }}
                    type="submit"
                    disabled={busy || googleBusy}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition-all hover:shadow-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-65"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Signing in...
                      </>
                    ) : (
                      <>
                        Sign In to Marketplace
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </motion.button>
                </form>

                <div className="my-5 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-200" />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Or continue with
                  </span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>

                <motion.button
                  whileTap={{ scale: 0.985 }}
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={busy || googleBusy}
                  className="flex w-full items-center justify-center gap-2.5 rounded-2xl border border-slate-200 bg-white py-3 text-sm font-semibold text-slate-700 shadow-sm transition-all hover:border-slate-300 hover:bg-slate-50 disabled:opacity-60"
                >
                  {googleBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                  ) : (
                    <GoogleGlyph className="h-4.5 w-4.5" />
                  )}
                  Continue with Google
                </motion.button>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    New here?{' '}
                    <button
                      type="button"
                      onClick={() => switchScreen('signup')}
                      className="font-bold text-indigo-600 hover:text-purple-700"
                    >
                      Create an account
                    </button>
                  </span>
                  {onOpenSellerLogin && (
                    <button
                      type="button"
                      onClick={onOpenSellerLogin}
                      className="font-semibold text-slate-600 underline decoration-slate-300 underline-offset-4 hover:text-indigo-600"
                    >
                      Seller / Admin Portal
                    </button>
                  )}
                </div>
              </motion.div>
            )}

            {/* ==================== 2. SIGN UP PAGE ==================== */}
            {screen === 'signup' && (
              <motion.div
                key="screen-signup"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="mb-4">
                  <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">
                    Create your account
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 sm:text-sm">
                    Join NEXUS Market for faster checkout, tracking, and exclusive deals.
                  </p>
                </div>

                <form onSubmit={handleSignup} className="space-y-3.5">
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Full Name
                      </label>
                      <div className="relative">
                        <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          autoComplete="name"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Your full name"
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-2.5 pl-10 pr-3 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/12"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Phone Number
                      </label>
                      <div className="relative">
                        <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="tel"
                          autoComplete="tel"
                          value={signupPhone}
                          onChange={(e) => setSignupPhone(e.target.value)}
                          placeholder="+8801XXXXXXXXX"
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-2.5 pl-10 pr-3 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/12"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="email"
                        autoComplete="email"
                        value={signupEmail}
                        onChange={(e) => setSignupEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-2.5 pl-10 pr-3 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/12"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Password
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type={showSignupPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={signupPassword}
                          onChange={(e) => setSignupPassword(e.target.value)}
                          placeholder="Create password"
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-2.5 pl-10 pr-10 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/12"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignupPassword((s) => !s)}
                          aria-label="Toggle password visibility"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-700"
                        >
                          {showSignupPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Confirm Password
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-2.5 pl-10 pr-10 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/12"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((s) => !s)}
                          aria-label="Toggle confirm password visibility"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-700"
                        >
                          {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Animated Password Strength Indicator */}
                  {signupPassword.length > 0 && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="overflow-hidden rounded-2xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5"
                    >
                      <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold">
                        <span className="text-slate-500">Password strength</span>
                        <span
                          className={
                            strength.score <= 1
                              ? 'text-rose-600'
                              : strength.score === 2
                                ? 'text-amber-600'
                                : strength.score === 3
                                  ? 'text-blue-600'
                                  : 'text-emerald-600'
                          }
                        >
                          {strength.label}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {[1, 2, 3, 4].map((seg) => (
                          <motion.div
                            key={seg}
                            initial={false}
                            animate={{ opacity: strength.score >= seg ? 1 : 0.3 }}
                            className={`h-1.5 rounded-full transition-colors ${
                              strength.score >= seg ? strength.barColor : 'bg-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-medium text-slate-500">
                        {[
                          { ok: strength.checks.length, label: '8+ chars' },
                          { ok: strength.checks.upper, label: 'Uppercase' },
                          { ok: strength.checks.number, label: 'Number' },
                          { ok: strength.checks.symbol, label: 'Symbol' },
                        ].map((item) => (
                          <span
                            key={item.label}
                            className={`inline-flex items-center gap-1 ${
                              item.ok ? 'text-emerald-600' : 'text-slate-400'
                            }`}
                          >
                            <Check className="h-3 w-3" />
                            {item.label}
                          </span>
                        ))}
                      </div>
                    </motion.div>
                  )}

                  <motion.button
                    whileTap={{ scale: 0.985 }}
                    type="submit"
                    disabled={busy || googleBusy}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition-all hover:shadow-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-65"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Creating account...
                      </>
                    ) : (
                      <>
                        Create Free Account
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </motion.button>
                </form>

                <div className="my-4 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-200" />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Or sign up with
                  </span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>

                <motion.button
                  whileTap={{ scale: 0.985 }}
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={busy || googleBusy}
                  className="flex w-full items-center justify-center gap-2.5 rounded-2xl border border-slate-200 bg-white py-3 text-sm font-semibold text-slate-700 shadow-sm transition-all hover:border-slate-300 hover:bg-slate-50 disabled:opacity-60"
                >
                  {googleBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                  ) : (
                    <GoogleGlyph className="h-4.5 w-4.5" />
                  )}
                  Continue with Google
                </motion.button>

                <p className="mt-4 text-center text-xs text-slate-500">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchScreen('login')}
                    className="font-bold text-indigo-600 hover:text-purple-700"
                  >
                    Sign in
                  </button>
                </p>
              </motion.div>
            )}

            {/* ==================== 3. FORGOT PASSWORD ==================== */}
            {screen === 'forgot' && (
              <motion.div
                key="screen-forgot"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.28 }}
              >
                <button
                  type="button"
                  onClick={() => switchScreen('login')}
                  className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-indigo-600"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Sign In
                </button>
                <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-purple-600 text-white shadow-md shadow-indigo-500/25">
                  <KeyRound className="h-6 w-6" />
                </div>
                <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">
                  Reset your password
                </h2>
                <p className="mt-1 text-xs text-slate-500 sm:text-sm">
                  Enter your account email and we will send a secure password reset link.
                </p>
                <form onSubmit={handleForgotSubmit} className="mt-5 space-y-4">
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-3 pl-10 pr-4 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/12"
                    />
                  </div>
                  <motion.button
                    whileTap={{ scale: 0.985 }}
                    type="submit"
                    disabled={busy}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-purple-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 disabled:opacity-65"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Send Reset Link
                  </motion.button>
                </form>
              </motion.div>
            )}

            {/* ==================== 4. OTP & EMAIL VERIFICATION ==================== */}
            {screen === 'otp' && (
              <motion.div
                key="screen-otp"
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.28 }}
              >
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-purple-600 text-white shadow-md shadow-indigo-500/25">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">
                  Verify your account
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 sm:text-sm">
                  {otpChannel === 'email_otp'
                    ? `Enter the 6-digit verification code we sent to ${otpEmail}.`
                    : `We sent a Firebase verification link to ${otpEmail}. Open the link in your inbox, or enter a 6-digit OTP if configured.`}
                </p>

                {otpChannel === 'email_otp' && (
                  <form onSubmit={handleOtpVerify} className="mt-5 space-y-5">
                    <div className="flex justify-center gap-2 sm:gap-3">
                      {otpDigits.map((digit, i) => (
                        <input
                          key={i}
                          ref={(el) => {
                            otpRefs.current[i] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={digit}
                          onChange={(e) => handleOtpDigitChange(i, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Backspace' && !otpDigits[i] && i > 0) {
                              otpRefs.current[i - 1]?.focus();
                            }
                          }}
                          className="h-12 w-11 rounded-2xl border border-slate-200 bg-slate-50 text-center text-lg font-extrabold text-indigo-700 outline-none transition-all focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/15 sm:h-14 sm:w-12"
                        />
                      ))}
                    </div>
                    <motion.button
                      whileTap={{ scale: 0.985 }}
                      type="submit"
                      disabled={busy}
                      className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-purple-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 disabled:opacity-65"
                    >
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Verify Code & Enter Marketplace
                    </motion.button>
                  </form>
                )}

                <div className="mt-4 flex flex-col gap-2.5">
                  <motion.button
                    whileTap={{ scale: 0.985 }}
                    type="button"
                    disabled={busy}
                    onClick={handleCheckFirebaseLink}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-purple-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 disabled:opacity-65"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                    Continue to Marketplace
                  </motion.button>
                  <button
                    type="button"
                    disabled={otpCooldown > 0 || busy}
                    onClick={handleResendVerification}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-indigo-600 transition-colors hover:text-purple-700 disabled:text-slate-400"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {otpCooldown > 0
                      ? `Resend available in ${otpCooldown}s`
                      : 'Resend verification email'}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
};
