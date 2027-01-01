import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ConfirmationResult,
  createUserWithEmailAndPassword,
  RecaptchaVerifier,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signOut,
  updateProfile,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  Fingerprint,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  auth,
  sendEmailVerificationSmart,
  signInWithGoogleSmart,
} from '../firebase';
import { sendBrandedPasswordReset } from '../services/authMailService';
import {
  COUNTRY_OPTIONS,
  CountryOption,
  savePendingRegistrationPhone,
  validateLocalPhone,
} from '../services/firebaseUserService';
import {
  BiometricCapabilities,
  clearPendingPasskeyGate,
  getBiometricCapabilities,
  getUserPasskeyRequirement,
  loginPreflightCheck,
  logSecurityEvent,
  markCurrentDeviceTrusted,
  PRODUCTION_PASSKEY_ORIGIN,
  recordTrustedLoginSession,
  reportLoginAttemptResult,
  setPendingPasskeyGate,
  updatePasskeyLastUsedAfterLogin,
  usePendingPasskeyGate,
  verifyPasskeyAssertion,
  verifyPublicLoginPasskey,
  verifyUserTotpOrBackupCode,
} from '../services/securityCenterService';
import type { PasskeyCredentialRecord } from '../types';
import { BrandLogo } from './BrandLogo';
import { AnimatedAppName } from './AnimatedAppName';
import { useScrollRestoration } from '../hooks/useScrollRestoration';
import { useBackOverlay } from '../contexts/NavigationContext';

interface PhoneLoginViewProps {
  onOpenAdminLogin: () => void;
  onCompletePasswordLogin?: (user: FirebaseUser) => Promise<void> | void;
  appName?: string;
  emailSenderName?: string;
  logoUrl?: string;
  allowNewRegistrations?: boolean;
  passwordMinLength?: number;
  isAppInstalled?: boolean;
  entranceReady?: boolean;
  hasDynamicBackground?: boolean;
  onTriggerInstall?: () => Promise<void> | void;
}

type AuthMode = 'signin' | 'signup';
type AuthMethod = 'email' | 'phone';
type EntrancePhase = 'empty' | 'falling' | 'merging' | 'revealing' | 'ready';

export function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: string }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err);

  if (code.includes('email-already-in-use')) {
    return 'An account with this email already exists. Please Sign In instead.';
  }
  if (code.includes('invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (code.includes('weak-password')) {
    return 'Password is too weak. Please use at least 6 characters.';
  }
  if (
    code.includes('invalid-credential') ||
    code.includes('wrong-password') ||
    code.includes('user-not-found')
  ) {
    return 'Incorrect email or password. Please check your credentials and try again.';
  }
  if (code.includes('user-disabled')) {
    return 'This account has been disabled. Contact support or an administrator.';
  }
  if (code.includes('invalid-phone-number')) {
    return 'Please enter a valid phone number for the selected country.';
  }
  if (code.includes('missing-phone-number')) {
    return 'Please enter your phone number to continue.';
  }
  if (code.includes('too-many-requests')) {
    return 'Too many attempts. Please wait a few minutes and try again.';
  }
  if (code.includes('invalid-verification-code')) {
    return 'The 6-digit OTP code is incorrect. Please check your SMS and try again.';
  }
  if (code.includes('code-expired')) {
    return 'This OTP code has expired. Tap Resend OTP to receive a new code.';
  }
  if (code.includes('quota-exceeded')) {
    return 'SMS quota exceeded for this Firebase project. Please try again later.';
  }
  if (code.includes('operation-not-allowed') || code.includes('configuration-not-found')) {
    return 'This sign-in method is not enabled in Firebase Console yet. Enable Email/Password and Phone providers in Firebase Authentication > Sign-in method.';
  }
  if (code.includes('unauthorized-domain')) {
    return 'This app domain is not authorized in Firebase Authentication > Settings > Authorized domains.';
  }
  if (code.includes('captcha-check-failed')) {
    return 'reCAPTCHA check failed. Please retry sending the verification code.';
  }
  if (code.includes('popup-closed-by-user')) {
    return 'Google sign-in popup was closed before completing. Please try again.';
  }
  if (code.includes('popup-blocked')) {
    return 'Pop-up was blocked by your browser. Allow pop-ups for this site and try Google Sign-In again.';
  }
  if (code.includes('account-exists-with-different-credential')) {
    return 'An account already exists with this email using Email & Password. Sign in with your password above first.';
  }
  if (msg.toLowerCase().includes('already been rendered')) {
    return 'Verification session refreshed. Please tap Send OTP again.';
  }
  return msg || 'Authentication failed. Please try again.';
}

export interface PasswordValidationSummary {
  minLen: number;
  hasMinLen: boolean;
  hasLetter: boolean;
  hasNumberOrSymbol: boolean;
  hasMixedCase: boolean;
  passwordsMatch: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Enter password' | 'Weak' | 'Fair' | 'Good' | 'Strong';
}

export function evaluatePasswordStrength(
  password: string,
  confirmPassword: string,
  passwordMinLength = 6
): PasswordValidationSummary {
  const minLen = Math.max(6, passwordMinLength || 6);
  const hasMinLen = password.length >= minLen;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumberOrSymbol = /[\d!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?~`]/.test(password);
  const hasMixedCase = /[a-z]/.test(password) && /[A-Z]/.test(password);
  const passwordsMatch = password.length >= minLen && confirmPassword === password;

  if (!password) {
    return {
      minLen,
      hasMinLen: false,
      hasLetter: false,
      hasNumberOrSymbol: false,
      hasMixedCase: false,
      passwordsMatch: false,
      score: 0,
      label: 'Enter password',
    };
  }

  let points = 0;
  if (hasMinLen) points += 1;
  if (hasLetter && hasNumberOrSymbol) points += 1;
  if (hasMixedCase || password.length >= minLen + 2) points += 1;
  if (password.length >= 10 && hasNumberOrSymbol && hasMixedCase) points += 1;

  const score = Math.max(1, Math.min(4, points)) as 1 | 2 | 3 | 4;
  const labelMap: Record<1 | 2 | 3 | 4, PasswordValidationSummary['label']> = {
    1: 'Weak',
    2: 'Fair',
    3: 'Good',
    4: 'Strong',
  };

  return {
    minLen,
    hasMinLen,
    hasLetter,
    hasNumberOrSymbol,
    hasMixedCase,
    passwordsMatch,
    score,
    label: labelMap[score],
  };
}

export const PhoneLoginView: React.FC<PhoneLoginViewProps> = ({
  onOpenAdminLogin: _onOpenAdminLogin,
  onCompletePasswordLogin,
  appName = 'NEXUS CHAT PRO',
  emailSenderName,
  logoUrl,
  allowNewRegistrations = true,
  passwordMinLength = 6,
  isAppInstalled = false,
  entranceReady = true,
  hasDynamicBackground = false,
  onTriggerInstall,
}) => {
  const effectiveEmailBrand =
    (emailSenderName || appName || 'NEXUS CHAT PRO').trim() || 'NEXUS CHAT PRO';
  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [authMethod, setAuthMethod] = useState<AuthMethod>('email');

  const [entrancePhase, setEntrancePhase] = useState<EntrancePhase>('ready');

  // Email + Password + Phone Sign Up / Sign In state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Phone number state (Bangladesh +880 default)
  const [selectedCountry, setSelectedCountry] = useState<CountryOption>(COUNTRY_OPTIONS[0]);
  const [localPhone, setLocalPhone] = useState('');

  // Phone OTP step state
  const [otpStep, setOtpStep] = useState<'phone' | 'otp'>('phone');
  const [fullE164, setFullE164] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [countdown, setCountdown] = useState(0);

  const [loading, setLoading] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [bioCaps, setBioCaps] = useState<BiometricCapabilities | null>(null);
  const [lockoutSecRemaining, setLockoutSecRemaining] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');

  // Conditional Post-Password Passkey Verification State + TOTP 2FA Gate
  const pendingPasskeyGate = usePendingPasskeyGate();
  const [pendingPasskeyCreds, setPendingPasskeyCreds] = useState<PasskeyCredentialRecord[]>([]);
  const [passkeyStepEmail, setPasskeyStepEmail] = useState('');
  const [passkeyStepBusy, setPasskeyStepBusy] = useState(false);
  const [passkeyStepError, setPasskeyStepError] = useState<string | null>(null);
  const [passkeyTotpCode, setPasskeyTotpCode] = useState('');

  const confirmationRef = useRef<ConfirmationResult | null>(null);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaHostRef = useRef<HTMLDivElement | null>(null);
  const recaptchaSeqRef = useRef(0);
  const sendingOtpRef = useRef(false);
  const loginScrollRef = useRef<HTMLDivElement>(null);
  useScrollRestoration([authMode, authMethod, otpStep, pendingPasskeyGate.phase], loginScrollRef);

  useEffect(() => {
    void getBiometricCapabilities().then(setBioCaps);
  }, []);

  useEffect(() => {
    if (pendingPasskeyGate.phase !== 'passkey_required') return;
    const currentUser = auth.currentUser;
    if (!currentUser) {
      clearPendingPasskeyGate();
      return;
    }
    if (pendingPasskeyCreds.length > 0) return;

    let cancelled = false;
    void getUserPasskeyRequirement(currentUser.uid).then((req) => {
      if (cancelled) return;
      if (!req.required) {
        clearPendingPasskeyGate();
        void onCompletePasswordLogin?.(currentUser);
        return;
      }
      setPendingPasskeyCreds(req.credentials);
      setPasskeyStepEmail(pendingPasskeyGate.email || currentUser.email || '');
    });
    return () => {
      cancelled = true;
    };
  }, [
    pendingPasskeyGate.phase,
    pendingPasskeyGate.email,
    pendingPasskeyCreds.length,
    onCompletePasswordLogin,
  ]);

  const passwordStrength = useMemo(
    () => evaluatePasswordStrength(password, confirmPassword, passwordMinLength),
    [password, confirmPassword, passwordMinLength]
  );

  useBackOverlay(
    authMode === 'signup' && otpStep === 'phone',
    () => setAuthMode('signin'),
    'login-signup-mode'
  );
  useBackOverlay(
    otpStep === 'otp' && !loading,
    () => setOtpStep('phone'),
    'login-otp-step'
  );

  const destroyRecaptcha = () => {
    if (recaptchaRef.current) {
      try {
        recaptchaRef.current.clear();
      } catch {
        // ignore cleanup errors
      }
      recaptchaRef.current = null;
    }
    if (recaptchaHostRef.current) {
      recaptchaHostRef.current.replaceChildren();
    }
  };

  useEffect(() => {
    return () => {
      destroyRecaptcha();
    };
  }, []);

  useEffect(() => {
    if (entranceReady && entrancePhase !== 'ready') {
      setEntrancePhase('ready');
    }
  }, [entranceReady, entrancePhase]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  useEffect(() => {
    if (lockoutSecRemaining <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSecRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSecRemaining]);

  const clearFeedback = () => {
    if (error) setError(null);
    if (infoMsg) setInfoMsg(null);
  };

  const handleInputFocusScroll = (
    e: React.FocusEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    const target = e.currentTarget;
    window.setTimeout(() => {
      target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 140);
  };

  const ensureRecaptcha = (): RecaptchaVerifier => {
    destroyRecaptcha();
    const host = recaptchaHostRef.current;
    if (!host) {
      throw new Error('Verification container not ready. Please try again.');
    }
    recaptchaSeqRef.current += 1;
    const freshMount = document.createElement('div');
    freshMount.id = `cwf-recaptcha-${recaptchaSeqRef.current}`;
    host.appendChild(freshMount);

    const verifier = new RecaptchaVerifier(auth, freshMount, {
      size: 'invisible',
      'expired-callback': () => {
        destroyRecaptcha();
      },
      'error-callback': () => {
        destroyRecaptcha();
      },
    });
    recaptchaRef.current = verifier;
    return verifier;
  };

  // Email + Phone + Password Sign Up OR Email + Password Sign In
  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (authMode === 'signup') {
      if (!allowNewRegistrations) {
        setError('New account registrations are currently paused by the administrator.');
        return;
      }
      const phoneCheck = validateLocalPhone(selectedCountry, localPhone);
      if (!phoneCheck.valid) {
        setError(phoneCheck.error || 'Please enter a valid phone number.');
        return;
      }
      const minLen = Math.max(6, passwordMinLength || 6);
      if (password.length < minLen) {
        setError(`Password must be at least ${minLen} characters long.`);
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match. Please re-enter your password.');
        return;
      }

      setLoading(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        savePendingRegistrationPhone(cred.user.uid, phoneCheck.e164);
        if (!cred.user.displayName) {
          const emailPrefix = cleanEmail.split('@')[0] || '';
          const derivedName = emailPrefix
            .replace(/[._-]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/\b\w/g, (ch) => ch.toUpperCase())
            .slice(0, 60);
          if (derivedName.length >= 2) {
            await updateProfile(cred.user, { displayName: derivedName }).catch(() => {});
          }
        }
        try {
          auth.useDeviceLanguage();
          await sendEmailVerificationSmart(cred.user);
          try {
            sessionStorage.removeItem('cwf_verify_email_send_err');
          } catch {
            // ignore
          }
        } catch (verifyErr) {
          console.warn('Initial verification email send warning:', verifyErr);
          const msg =
            verifyErr instanceof Error
              ? verifyErr.message
              : 'Could not send the initial verification email. Please tap Resend email.';
          try {
            sessionStorage.setItem('cwf_verify_email_send_err', msg);
          } catch {
            // ignore
          }
        }
        // onAuthStateChanged in App.tsx detects !user.emailVerified -> opens VerifyEmailView
      } catch (err) {
        setError(mapFirebaseAuthError(err));
      } finally {
        setLoading(false);
      }
    } else {
      if (!password) {
        setError('Please enter your password.');
        return;
      }
      if (lockoutSecRemaining > 0) {
        setError(`Sign-in is temporarily restricted. Please wait ${lockoutSecRemaining}s.`);
        return;
      }
      setLoading(true);
      try {
        const preflight = await loginPreflightCheck({
          email: cleanEmail,
        });
        if (!preflight.allowed && preflight.locked) {
          if (preflight.retryAfterSec) {
            setLockoutSecRemaining(preflight.retryAfterSec);
          }
          setError(
            preflight.error || 'Too many failed sign-in attempts. Please wait before trying again.'
          );
          return;
        }

        // Hold authenticated workspace routing until we verify whether this account requires Passkey verification
        setPendingPasskeyGate({ active: true, phase: 'checking' });

        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        await reportLoginAttemptResult({ email: cleanEmail, outcome: 'success' });
        setLockoutSecRemaining(0);

        if (!cred.user.emailVerified) {
          clearPendingPasskeyGate();
          await onCompletePasswordLogin?.(cred.user);
          return;
        }

        const passkeyReq = await getUserPasskeyRequirement(cred.user.uid);
        if (!passkeyReq.required) {
          // No Passkey registered or Passkeys disabled -> complete Email & Password login directly
          clearPendingPasskeyGate();
          await onCompletePasswordLogin?.(cred.user);
          return;
        }

        // Passkey IS registered & enabled -> require server-verified WebAuthn passkey challenge
        setPendingPasskeyCreds(passkeyReq.credentials);
        setPasskeyStepEmail(cleanEmail);
        setPasskeyStepError(null);
        setPendingPasskeyGate({
          active: true,
          phase: 'passkey_required',
          uid: cred.user.uid,
          email: cleanEmail,
        });
      } catch (err) {
        clearPendingPasskeyGate();
        const track = await reportLoginAttemptResult({ email: cleanEmail, outcome: 'failure' });
        if (track.locked && track.retryAfterSec) {
          setLockoutSecRemaining(track.retryAfterSec);
          setError(
            `Too many failed sign-in attempts. Access temporarily restricted for ${track.retryAfterSec}s.`
          );
        } else {
          const baseErr = mapFirebaseAuthError(err);
          const remMsg =
            typeof track.remainingBeforeLock === 'number' && track.remainingBeforeLock > 0 && track.remainingBeforeLock <= 2
              ? ` (${track.remainingBeforeLock} attempt${track.remainingBeforeLock === 1 ? '' : 's'} remaining before temporary lockout)`
              : '';
          setError(`${baseErr}${remMsg}`);
        }
      } finally {
        setLoading(false);
      }
    }
  };

  const handleVerifyConditionalPasskey = async () => {
    const user = auth.currentUser;
    if (!user) {
      clearPendingPasskeyGate();
      setPasskeyStepError('Session expired. Please sign in with your email and password again.');
      return;
    }
    if (passkeyStepBusy) return;
    setPasskeyStepBusy(true);
    setPasskeyStepError(null);
    try {
      let creds = pendingPasskeyCreds;
      if (creds.length === 0) {
        const refreshed = await getUserPasskeyRequirement(user.uid);
        if (!refreshed.required) {
          clearPendingPasskeyGate();
          await onCompletePasswordLogin?.(user);
          return;
        }
        creds = refreshed.credentials;
        setPendingPasskeyCreds(creds);
      }

      const verifiedCred = await verifyPasskeyAssertion(creds);
      await logSecurityEvent(
        user.uid,
        'login',
        `Verified password login using passkey "${verifiedCred.label}".`
      ).catch(() => {});
      await markCurrentDeviceTrusted(user.uid, 'Passkey').catch(() => {});
      clearPendingPasskeyGate();
      setPendingPasskeyCreds([]);
      setPasskeyStepError(null);
      await onCompletePasswordLogin?.(user);
    } catch (err) {
      setPasskeyStepError(
        err instanceof Error
          ? err.message
          : 'Passkey verification failed. Please try again or cancel to sign out.'
      );
      void getBiometricCapabilities().then(setBioCaps);
    } finally {
      setPasskeyStepBusy(false);
    }
  };

  const handleCancelConditionalPasskey = async () => {
    if (passkeyStepBusy) return;
    setPasskeyStepBusy(true);
    try {
      await signOut(auth).catch(() => {});
    } finally {
      clearPendingPasskeyGate();
      setPendingPasskeyCreds([]);
      setPasskeyStepEmail('');
      setPasskeyStepError(null);
      setPasskeyStepBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (googleBusy || loading || passkeyBusy) return;
    if (authMode === 'signup' && !allowNewRegistrations) {
      setError('New account registrations are currently paused by the administrator.');
      return;
    }
    setError(null);
    setInfoMsg(null);
    setGoogleBusy(true);
    try {
      await signInWithGoogleSmart();
      // onAuthStateChanged in App.tsx handles verified session & ProfileSetup/Chats
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleVerifyPasskeyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user) {
      clearPendingPasskeyGate();
      setPasskeyStepError('Session expired. Please sign in again.');
      return;
    }
    const clean = passkeyTotpCode.trim();
    if (!clean) {
      setPasskeyStepError('Enter the 6-digit authenticator code or backup code.');
      return;
    }
    setPasskeyStepBusy(true);
    setPasskeyStepError(null);
    try {
      const ok = await verifyUserTotpOrBackupCode(user.uid, clean);
      if (!ok) {
        setPasskeyStepError('Invalid 6-digit authenticator code or backup recovery code.');
        return;
      }
      await markCurrentDeviceTrusted(user.uid, 'Passkey + 2FA').catch(() => {});
      void recordTrustedLoginSession({ activityType: 'passkey_login', force: true });
      clearPendingPasskeyGate();
      setPasskeyTotpCode('');
      await onCompletePasswordLogin?.(user);
    } catch (err) {
      setPasskeyStepError(
        err instanceof Error ? err.message : 'Unable to verify authenticator code.'
      );
    } finally {
      setPasskeyStepBusy(false);
    }
  };

  const handleBiometricPasskeyUnlock = async () => {
    if (passkeyBusy || loading || googleBusy) return;
    setError(null);
    setInfoMsg(null);
    setPasskeyBusy(true);
    try {
      const caps = await getBiometricCapabilities();
      setBioCaps(caps);

      const emailHint = email.trim();
      const verified = await verifyPublicLoginPasskey(emailHint || undefined);

      if (verified.requiresServiceAccount && !verified.user) {
        setInfoMsg(
          `Passkey "${verified.label}" verified cryptographically on ${verified.rpId}. Configure Firebase Service Account credentials on the server to enable direct one-tap passkey login, or continue below with Password / Google.`
        );
        return;
      }

      if (verified.user) {
        void updatePasskeyLastUsedAfterLogin(
          verified.user.uid,
          verified.credentialIdB64,
          verified.signCount
        );
        if (verified.requiresTotp) {
          setPasskeyStepEmail(verified.user.email || emailHint || 'this account');
          setPasskeyTotpCode('');
          setPasskeyStepError(null);
          return;
        }
        await markCurrentDeviceTrusted(verified.user.uid, `Passkey (${verified.label})`).catch(() => {});
        void recordTrustedLoginSession({ activityType: 'passkey_login', force: true });
        await onCompletePasswordLogin?.(verified.user);
      }
    } catch (err) {
      const errName =
        typeof err === 'object' && err !== null && 'name' in err
          ? String((err as { name?: string }).name || '')
          : '';
      if (errName === 'NotAllowedError') {
        setError(
          'No matching passkey was selected or the prompt timed out. Sign in with Password, Phone OTP, or Google first and add a Passkey in Settings > Security.'
        );
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Passkey verification failed. Use Email & Password, Phone OTP, or Google Sign-In.'
        );
      }
    } finally {
      setPasskeyBusy(false);
    }
  };

  const dispatchResetEmail = async (targetEmail: string) => {
    setError(null);
    setInfoMsg(null);
    const cleanEmail = targetEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError('Please enter a valid Gmail or email address.');
      return;
    }
    setLoading(true);
    try {
      const result = await sendBrandedPasswordReset(cleanEmail, effectiveEmailBrand);
      setEmail(cleanEmail);
      setForgotMode(false);
      setInfoMsg(
        `Password reset link sent to ${cleanEmail} for ${result.appName} (Applied for: ${result.purpose}). Check your Gmail Inbox or Spam folder.`
      );
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setInfoMsg(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setForgotEmail(cleanEmail);
      setForgotMode(true);
      return;
    }
    await dispatchResetEmail(cleanEmail);
  };

  // Phone OTP Flow
  const sendOtp = async (targetE164: string) => {
    if (sendingOtpRef.current) return;
    sendingOtpRef.current = true;
    setError(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const verifier = ensureRecaptcha();
      const result = await signInWithPhoneNumber(auth, targetE164, verifier);
      confirmationRef.current = result;
      setOtpStep('otp');
      setCountdown(60);
      setInfoMsg(`Verification code sent to ${targetE164}`);
    } catch (err) {
      destroyRecaptcha();
      setError(mapFirebaseAuthError(err));
    } finally {
      sendingOtpRef.current = false;
      setLoading(false);
    }
  };

  const handlePhoneOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const phoneCheck = validateLocalPhone(selectedCountry, localPhone);
    if (!phoneCheck.valid) {
      setError(phoneCheck.error || `Please enter a valid phone number for ${selectedCountry.name}.`);
      return;
    }
    setFullE164(phoneCheck.e164);
    await sendOtp(phoneCheck.e164);
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanOtp = otpCode.replace(/[^\d]/g, '');
    if (cleanOtp.length !== 6) {
      setError('Please enter the 6-digit verification code sent to your phone.');
      return;
    }
    if (!confirmationRef.current) {
      setError('Verification session expired. Please request a new OTP.');
      return;
    }
    setLoading(true);
    try {
      await confirmationRef.current.confirm(cleanOtp);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (countdown > 0 || loading || !fullE164) return;
    setOtpCode('');
    await sendOtp(fullE164);
  };

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const renderAnimatedLogoShowcase = (compact = false) => (
    <div className={`relative mx-auto flex items-center justify-center ${compact ? 'w-14 h-14 mb-3.5' : 'w-16 h-16 mb-4'}`}>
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
      <div className="relative z-10 w-[calc(100%-3px)] h-[calc(100%-3px)] rounded-[20px] bg-gradient-to-br from-[#0F241C] via-[#08130F] to-[#050908] border border-emerald-400/25 flex items-center justify-center shadow-[0_8px_24px_-6px_rgba(37,211,102,0.45)]">
        <BrandLogo size={compact ? 30 : 34} src={logoUrl} alt={appName} />
      </div>
    </div>
  );

  const renderPhoneField = (inputId: string) => (
    <div className="space-y-3">
      <div>
        <label
          htmlFor={`${inputId}-country`}
          className="block text-xs font-medium text-emerald-100/75 mb-1.5"
        >
          Country
        </label>
        <div className="relative">
          <select
            id={`${inputId}-country`}
            value={selectedCountry.code}
            onFocus={handleInputFocusScroll}
            onChange={(e) => {
              const found = COUNTRY_OPTIONS.find((c) => c.code === e.target.value);
              if (found) setSelectedCountry(found);
            }}
            className="auth-input-glass w-full min-w-0 h-11 pl-3.5 pr-9 rounded-xl text-sm font-medium text-[#ECFDF5] appearance-none truncate"
          >
            {COUNTRY_OPTIONS.map((c) => (
              <option key={`${c.code}-${c.dial}`} value={c.code} className="bg-[#09120F] text-[#ECFDF5]">
                {c.name} ({c.dial})
              </option>
            ))}
          </select>
          <ChevronDown className="w-4 h-4 text-emerald-300/60 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      <div>
        <label
          htmlFor={inputId}
          className="block text-xs font-medium text-emerald-100/75 mb-1.5"
        >
          Phone number
        </label>
        <div className="flex items-center gap-2 min-w-0">
          <div className="auth-input-glass h-11 px-3 sm:px-3.5 rounded-xl flex items-center justify-center text-sm font-mono font-semibold text-emerald-400 shrink-0 tabular-nums">
            {selectedCountry.dial}
          </div>
          <input
            id={inputId}
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            required
            value={localPhone}
            onFocus={handleInputFocusScroll}
            onChange={(e) => {
              setLocalPhone(e.target.value);
              clearFeedback();
            }}
            placeholder={selectedCountry.example}
            className="auth-input-glass flex-1 min-w-0 w-full h-11 px-3.5 sm:px-4 rounded-xl text-[15px] font-mono tabular-nums text-[#ECFDF5] placeholder:text-slate-400/45"
          />
        </div>
      </div>
    </div>
  );

  const strengthBarColors: Record<0 | 1 | 2 | 3 | 4, string> = {
    0: 'bg-white/10',
    1: 'bg-rose-400',
    2: 'bg-amber-400',
    3: 'bg-emerald-400',
    4: 'bg-[#25D366]',
  };

  const strengthTextColors: Record<0 | 1 | 2 | 3 | 4, string> = {
    0: 'text-slate-400',
    1: 'text-rose-300',
    2: 'text-amber-300',
    3: 'text-emerald-300',
    4: 'text-[#34D399]',
  };

  return (
    <div
      ref={loginScrollRef}
      className={`relative h-dvh max-h-dvh w-full max-w-full overflow-y-auto overflow-x-hidden ios-scroll safe-x text-[#ECFDF5] flex flex-col justify-between ${
        hasDynamicBackground ? 'bg-[#040807]/80 backdrop-blur-sm' : 'auth-emerald-shell'
      }`}
    >
      {/* Subtle Blurred Emerald Ambient Background Shapes */}
      {!hasDynamicBackground && (
        <div
          className="fixed inset-0 overflow-hidden pointer-events-none z-0"
          aria-hidden="true"
        >
          <div className="auth-emerald-orb-a absolute -top-28 -left-24 w-[360px] h-[360px] sm:w-[500px] sm:h-[500px] rounded-full blur-3xl" />
          <div className="auth-emerald-orb-b absolute -bottom-32 -right-24 w-[340px] h-[340px] sm:w-[480px] sm:h-[480px] rounded-full blur-3xl" />
          <div className="auth-emerald-orb-c absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[300px] h-[300px] sm:w-[460px] sm:h-[460px] rounded-full blur-3xl" />
        </div>
      )}

      {/* Dedicated non-reused reCAPTCHA host node */}
      <div
        ref={recaptchaHostRef}
        className="fixed bottom-0 left-0 w-0 h-0 overflow-hidden opacity-0 pointer-events-none"
        aria-hidden="true"
      />

      {/* Complete Authentication UI */}
      <div className="relative z-10 flex-1 flex flex-col justify-between min-h-full opacity-100">
        {/* Top Glass Header Bar */}
        <header className="safe-header-60 px-3 sm:px-6 pb-2.5 flex items-center justify-between gap-2 border-b border-emerald-500/15 bg-[#050A08]/65 backdrop-blur-xl shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/12 border border-emerald-400/25 flex items-center justify-center shrink-0 shadow-[0_0_16px_-4px_rgba(37,211,102,0.45)]">
              <BrandLogo size={22} src={logoUrl} alt={appName} className="shrink-0" />
            </div>
            <AnimatedAppName
              name={appName}
              as="span"
              className="text-[15px] sm:text-base font-display font-bold tracking-tight truncate bg-gradient-to-r from-[#ECFDF5] via-[#A7F3D0] to-[#34D399] bg-clip-text text-transparent"
            />
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isAppInstalled && onTriggerInstall && (
              <button
                type="button"
                onClick={() => void onTriggerInstall()}
                className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[11px] sm:text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 hover:border-emerald-400/55 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span className="max-[359px]:hidden">Install App</span>
                <span className="min-[360px]:hidden">Get App</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Glassmorphism Auth Card */}
        <main className="flex-1 flex items-center justify-center p-3.5 sm:p-6 min-w-0">
          <div
            key={`${authMode}-${otpStep}`}
            className={`${
              authMode === 'signup' ? 'cwf-slot-target-signup' : 'cwf-slot-target-login'
            } auth-glass-card w-full max-w-[460px] rounded-3xl p-5 sm:p-8 transition-all duration-200 min-w-0 relative overflow-hidden`}
          >
            {/* Subtle top glass rim sheen */}
            <div
              className="pointer-events-none absolute top-0 left-6 right-6 h-px bg-gradient-to-r from-transparent via-emerald-400/50 to-transparent"
              aria-hidden="true"
            />

            {pendingPasskeyGate.phase === 'totp_required' ? (
              <form onSubmit={handleVerifyPasskeyTotp} className="space-y-5">
                <div className="text-center">
                  {renderAnimatedLogoShowcase(true)}
                  <h1 className="text-xl sm:text-2xl font-display font-bold text-[#ECFDF5]">
                    2-Step Authenticator Verification
                  </h1>
                  <p className="text-xs sm:text-sm text-emerald-100/70 mt-1.5 leading-relaxed">
                    Passkey verified for{' '}
                    <span className="font-semibold text-emerald-300 break-all">
                      {passkeyStepEmail || pendingPasskeyGate.email || auth.currentUser?.email || 'this account'}
                    </span>
                    . Enter your 6-digit authenticator or recovery code to continue.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="passkey-totp-input"
                    className="block text-xs font-medium text-emerald-100/75 mb-1.5"
                  >
                    Authenticator or backup code
                  </label>
                  <input
                    id="passkey-totp-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={12}
                    autoFocus
                    required
                    value={passkeyTotpCode}
                    onFocus={handleInputFocusScroll}
                    onChange={(e) => {
                      setPasskeyTotpCode(e.target.value);
                      setPasskeyStepError(null);
                    }}
                    placeholder="000000"
                    className="auth-input-glass w-full min-w-0 h-13 px-4 rounded-2xl text-center text-lg font-mono font-bold tracking-[0.25em] text-[#ECFDF5] placeholder:text-emerald-200/25"
                  />
                </div>

                {passkeyStepError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-rose-500/12 border border-rose-500/35 p-3 flex items-start gap-2.5 text-xs text-rose-200 leading-relaxed break-words"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span className="min-w-0">{passkeyStepError}</span>
                  </div>
                )}

                <div className="space-y-2.5">
                  <button
                    type="submit"
                    disabled={passkeyStepBusy || !passkeyTotpCode.trim()}
                    className="auth-emerald-cta w-full min-h-[48px] px-4 py-2.5 rounded-full disabled:opacity-55 text-sm font-bold flex items-center justify-center gap-2"
                  >
                    {passkeyStepBusy ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>Verifying 2FA Code...</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        <span>Confirm &amp; Sign In</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={passkeyStepBusy}
                    onClick={() => void handleCancelConditionalPasskey()}
                    className="auth-glass-subpanel w-full min-h-[44px] px-4 py-2 rounded-full border border-white/10 hover:border-rose-400/35 text-xs font-semibold text-emerald-100/80 hover:text-rose-200 flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    <span>Cancel &amp; Use Another Account</span>
                  </button>
                </div>
              </form>
            ) : pendingPasskeyGate.phase === 'passkey_required' ? (
              <div className="space-y-5">
                <div className="text-center">
                  {renderAnimatedLogoShowcase(true)}
                  <h1 className="text-xl sm:text-2xl font-display font-bold text-[#ECFDF5]">
                    Passkey Verification Required
                  </h1>
                  <p className="text-xs sm:text-sm text-emerald-100/70 mt-1.5 leading-relaxed">
                    Your password for{' '}
                    <span className="font-semibold text-emerald-300 break-all">
                      {passkeyStepEmail || pendingPasskeyGate.email || auth.currentUser?.email || 'this account'}
                    </span>{' '}
                    is verified. Confirm with your registered Passkey to finish signing in.
                  </p>
                </div>

                <div className="auth-glass-subpanel rounded-2xl p-4 space-y-2 border border-emerald-400/25">
                  <div className="flex items-center gap-2.5 text-xs font-semibold text-emerald-300">
                    <Fingerprint className="w-4 h-4 shrink-0" />
                    <span>
                      {pendingPasskeyCreds.length > 0
                        ? `${pendingPasskeyCreds.length} registered passkey${pendingPasskeyCreds.length === 1 ? '' : 's'} active`
                        : 'Loading registered passkey...'}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-100/65 leading-relaxed">
                    Use your device Fingerprint, Face ID, Windows Hello, or hardware security key to approve this sign-in.
                  </p>
                  {bioCaps && !bioCaps.canUseGet && (
                    <p className="text-[11px] text-amber-300 leading-relaxed pt-1">
                      {bioCaps.reasonIfUnavailable ||
                        'Passkey prompts are unavailable in this browser or embedded preview. Open the app in a standalone browser tab to verify.'}
                    </p>
                  )}
                </div>

                {passkeyStepError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-rose-500/12 border border-rose-500/35 p-3 flex items-start gap-2.5 text-xs text-rose-200 leading-relaxed break-words"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span className="min-w-0">{passkeyStepError}</span>
                  </div>
                )}

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={passkeyStepBusy || (bioCaps !== null && !bioCaps.canUseGet)}
                    onClick={() => void handleVerifyConditionalPasskey()}
                    className="auth-emerald-cta w-full min-h-[48px] px-4 py-2.5 rounded-full disabled:opacity-55 text-sm font-bold flex items-center justify-center gap-2"
                  >
                    {passkeyStepBusy ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>Verifying Passkey...</span>
                      </>
                    ) : (
                      <>
                        <Fingerprint className="w-4 h-4 shrink-0" />
                        <span>Verify with Passkey</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={passkeyStepBusy}
                    onClick={() => void handleCancelConditionalPasskey()}
                    className="auth-glass-subpanel w-full min-h-[44px] px-4 py-2 rounded-full border border-white/10 hover:border-rose-400/35 text-xs font-semibold text-emerald-100/80 hover:text-rose-200 flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    <span>Cancel &amp; Use Another Account</span>
                  </button>
                </div>
              </div>
            ) : authMethod === 'phone' && otpStep === 'otp' ? (
              <>
                <div className="mb-5 sm:mb-6">
                  <button
                    type="button"
                    onClick={() => {
                      destroyRecaptcha();
                      setOtpStep('phone');
                      setOtpCode('');
                      clearFeedback();
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-100/70 hover:text-emerald-300 mb-3 py-1.5 min-h-[40px] transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4 shrink-0" />
                    <span>Change number</span>
                  </button>

                  {renderAnimatedLogoShowcase(true)}

                  <h1 className="text-xl sm:text-2xl font-display font-bold text-center text-[#ECFDF5] break-words">
                    Verify {fullE164}
                  </h1>
                  <p className="text-xs sm:text-sm text-emerald-100/65 text-center mt-1.5 leading-relaxed">
                    Enter the 6-digit SMS code sent to your phone number.
                  </p>
                </div>

                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div>
                    <label
                      htmlFor="otp-input"
                      className="block text-xs font-medium text-emerald-100/75 mb-1.5"
                    >
                      6-digit verification code
                    </label>
                    <input
                      id="otp-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      autoFocus
                      required
                      value={otpCode}
                      onFocus={handleInputFocusScroll}
                      onChange={(e) => {
                        setOtpCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6));
                        clearFeedback();
                      }}
                      placeholder="• • • • • •"
                      className="auth-input-glass w-full min-w-0 h-14 px-3 sm:px-4 rounded-2xl text-center text-xl sm:text-2xl font-mono font-bold tracking-[0.3em] sm:tracking-[0.45em] text-[#ECFDF5] placeholder:text-emerald-200/25 tabular-nums"
                    />
                  </div>

                  {infoMsg && !error && (
                    <div className="rounded-xl bg-emerald-500/12 border border-emerald-400/30 p-3 flex items-center gap-2 text-xs text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{infoMsg}</span>
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="rounded-xl bg-rose-500/12 border border-rose-500/35 p-3 flex items-start gap-2.5 text-xs text-rose-200 leading-relaxed"
                    >
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading || otpCode.length !== 6}
                    className="auth-emerald-cta w-full min-h-[48px] px-4 rounded-full disabled:opacity-50 text-sm font-bold flex items-center justify-center gap-2"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>Verifying...</span>
                      </>
                    ) : (
                      <span>Verify OTP</span>
                    )}
                  </button>

                  <div className="flex items-center justify-between pt-2">
                    <span className="text-xs text-emerald-100/60">Didn&apos;t receive SMS?</span>
                    <button
                      type="button"
                      onClick={handleResendOtp}
                      disabled={countdown > 0 || loading}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300 disabled:text-slate-500 tabular-nums min-h-[36px]"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                      <span>
                        {countdown > 0 ? `Resend OTP in ${formatTimer(countdown)}` : 'Resend OTP'}
                      </span>
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <>
                {/* Centerpiece Animated Logo + Welcome Copy */}
                <div className="text-center mb-5">
                  {renderAnimatedLogoShowcase(false)}

                  <h1 className="text-2xl sm:text-[27px] font-display font-extrabold tracking-tight bg-gradient-to-r from-white via-emerald-50 to-emerald-300 bg-clip-text text-transparent">
                    {authMode === 'signup' ? 'Create Your Account' : 'Welcome Back'}
                  </h1>
                  <p className="text-xs sm:text-[13px] text-emerald-100/68 mt-1.5 leading-relaxed max-w-xs mx-auto">
                    {authMode === 'signup'
                      ? 'Register securely with your email, phone number & verified password.'
                      : 'Sign in to continue your journey.'}
                  </p>
                </div>

                {/* Sign In / Sign Up Segmented Toggle */}
                <div className="auth-glass-subpanel grid grid-cols-2 gap-1 p-1 rounded-2xl mb-4">
                  <button
                    type="button"
                    onClick={() => {
                      destroyRecaptcha();
                      setAuthMode('signin');
                      clearFeedback();
                    }}
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-xs sm:text-[13px] font-semibold transition-all text-center leading-tight ${
                      authMode === 'signin'
                        ? 'auth-emerald-cta'
                        : 'text-emerald-100/65 hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    disabled={!allowNewRegistrations}
                    onClick={() => {
                      if (!allowNewRegistrations) return;
                      destroyRecaptcha();
                      setAuthMode('signup');
                      setAuthMethod('email');
                      setOtpStep('phone');
                      clearFeedback();
                    }}
                    title={!allowNewRegistrations ? 'New registrations disabled by administrator' : 'Sign Up'}
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-xs sm:text-[13px] font-semibold transition-all disabled:opacity-40 text-center leading-tight ${
                      authMode === 'signup'
                        ? 'auth-emerald-cta'
                        : 'text-emerald-100/65 hover:text-white'
                    }`}
                  >
                    {allowNewRegistrations ? 'Sign Up' : 'Sign Up Paused'}
                  </button>
                </div>

                {/* Email & Password / Phone OTP Auth Method Switch */}
                <div className="grid grid-cols-2 gap-2 mb-5">
                  <button
                    type="button"
                    onClick={() => {
                      destroyRecaptcha();
                      setAuthMethod('email');
                      setOtpStep('phone');
                      clearFeedback();
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] py-2 rounded-xl text-xs font-semibold border transition-all ${
                      authMethod === 'email'
                        ? 'bg-emerald-500/16 border-emerald-400/50 text-emerald-300 shadow-[0_0_20px_-8px_rgba(37,211,102,0.5)]'
                        : 'bg-white/[0.02] border-white/10 text-emerald-100/60 hover:text-white hover:border-emerald-400/25'
                    }`}
                  >
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span>Email &amp; Password</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      destroyRecaptcha();
                      setAuthMethod('phone');
                      setOtpStep('phone');
                      clearFeedback();
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] py-2 rounded-xl text-xs font-semibold border transition-all ${
                      authMethod === 'phone'
                        ? 'bg-emerald-500/16 border-emerald-400/50 text-emerald-300 shadow-[0_0_20px_-8px_rgba(37,211,102,0.5)]'
                        : 'bg-white/[0.02] border-white/10 text-emerald-100/60 hover:text-white hover:border-emerald-400/25'
                    }`}
                  >
                    <Phone className="w-3.5 h-3.5 shrink-0" />
                    <span>Phone OTP</span>
                  </button>
                </div>

                {authMethod === 'email' ? (
                  forgotMode ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void dispatchResetEmail(forgotEmail);
                      }}
                      className="space-y-3.5 rounded-2xl bg-emerald-500/[0.06] border border-emerald-400/25 p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-[#ECFDF5]">
                            Reset Password via Gmail
                          </p>
                          <p className="text-[11px] text-emerald-100/75 mt-0.5">
                            App: <span className="font-semibold text-emerald-300">{effectiveEmailBrand}</span> · Purpose: Account Password Reset
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotMode(false);
                            clearFeedback();
                          }}
                          className="text-xs font-semibold text-emerald-300 hover:underline shrink-0"
                        >
                          Back
                        </button>
                      </div>

                      <div>
                        <label
                          htmlFor="forgot-reset-email"
                          className="block text-xs font-medium text-emerald-100/75 mb-1.5"
                        >
                          Your Account Gmail / Email
                        </label>
                        <div className="relative flex items-center">
                          <Mail className="w-4 h-4 text-emerald-300/60 absolute left-3.5 pointer-events-none" />
                          <input
                            id="forgot-reset-email"
                            type="email"
                            autoComplete="email"
                            autoFocus
                            required
                            value={forgotEmail}
                            onFocus={handleInputFocusScroll}
                            onChange={(e) => {
                              setForgotEmail(e.target.value);
                              clearFeedback();
                            }}
                            placeholder="yourname@gmail.com"
                            className="auth-input-glass w-full min-w-0 h-11 pl-10 pr-4 rounded-xl text-sm text-[#ECFDF5] placeholder:text-slate-400/45"
                          />
                        </div>
                      </div>

                      {error && (
                        <div
                          role="alert"
                          className="rounded-xl bg-rose-500/12 border border-rose-500/35 p-3 flex items-start gap-2.5 text-xs text-rose-200 leading-relaxed break-words"
                        >
                          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                          <span className="min-w-0">{error}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={loading}
                        className="auth-emerald-cta w-full min-h-[46px] px-4 py-2.5 rounded-full font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                      >
                        {loading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Mail className="w-4 h-4" />
                        )}
                        <span>{loading ? 'Sending Reset Link...' : 'Send Reset Link to Gmail'}</span>
                      </button>
                    </form>
                  ) : (
                  <form onSubmit={handleEmailAuthSubmit} className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="auth-email"
                        className="block text-xs font-medium text-emerald-100/75 mb-1.5"
                      >
                        Email address
                      </label>
                      <div className="relative flex items-center">
                        <Mail className="w-4 h-4 text-emerald-300/60 absolute left-3.5 pointer-events-none" />
                        <input
                          id="auth-email"
                          type="email"
                          autoComplete="email"
                          required
                          value={email}
                          onFocus={handleInputFocusScroll}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            clearFeedback();
                          }}
                          placeholder="you@example.com"
                          className="auth-input-glass w-full min-w-0 h-11 pl-10 pr-4 rounded-xl text-sm text-[#ECFDF5] placeholder:text-slate-400/45"
                        />
                      </div>
                    </div>

                    {authMode === 'signup' && renderPhoneField('signup-phone')}

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="auth-password"
                          className="block text-xs font-medium text-emerald-100/75"
                        >
                          Password
                        </label>
                        {authMode === 'signin' && (
                          <button
                            type="button"
                            onClick={handleForgotPassword}
                            disabled={loading}
                            className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 hover:underline shrink-0 py-0.5 min-h-[32px]"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <div className="relative flex items-center">
                        <Lock className="w-4 h-4 text-emerald-300/60 absolute left-3.5 pointer-events-none" />
                        <input
                          id="auth-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                          required
                          minLength={Math.max(6, passwordMinLength || 6)}
                          value={password}
                          onFocus={handleInputFocusScroll}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            clearFeedback();
                          }}
                          placeholder={
                            authMode === 'signup'
                              ? `At least ${Math.max(6, passwordMinLength || 6)} characters`
                              : 'Enter your password'
                          }
                          className="auth-input-glass w-full min-w-0 h-11 pl-10 pr-12 rounded-xl text-sm text-[#ECFDF5] placeholder:text-slate-400/45"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-0.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-emerald-100/60 hover:text-emerald-300 transition-colors"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {authMode === 'signup' && (
                      <>
                        <div>
                          <label
                            htmlFor="auth-confirm-password"
                            className="block text-xs font-medium text-emerald-100/75 mb-1.5"
                          >
                            Confirm password
                          </label>
                          <div className="relative flex items-center">
                            <Lock className="w-4 h-4 text-emerald-300/60 absolute left-3.5 pointer-events-none" />
                            <input
                              id="auth-confirm-password"
                              type={showConfirmPassword ? 'text' : 'password'}
                              autoComplete="new-password"
                              required
                              minLength={Math.max(6, passwordMinLength || 6)}
                              value={confirmPassword}
                              onFocus={handleInputFocusScroll}
                              onChange={(e) => {
                                setConfirmPassword(e.target.value);
                                clearFeedback();
                              }}
                              placeholder="Re-enter your password"
                              className="auth-input-glass w-full min-w-0 h-11 pl-10 pr-12 rounded-xl text-sm text-[#ECFDF5] placeholder:text-slate-400/45"
                            />
                            <button
                              type="button"
                              onClick={() => setShowConfirmPassword((prev) => !prev)}
                              aria-label={
                                showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                              }
                              className="absolute right-0.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-emerald-100/60 hover:text-emerald-300 transition-colors"
                            >
                              {showConfirmPassword ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Live Password Validation Indicator */}
                        <div
                          className="auth-glass-subpanel rounded-2xl p-3 space-y-2.5"
                          aria-live="polite"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-emerald-100/70 font-medium">
                              Password strength
                            </span>
                            <span className={`font-semibold ${strengthTextColors[passwordStrength.score]}`}>
                              {passwordStrength.label}
                            </span>
                          </div>

                          <div className="grid grid-cols-4 gap-1.5">
                            {[1, 2, 3, 4].map((level) => (
                              <span
                                key={level}
                                className={`h-1.5 rounded-full transition-colors duration-200 ${
                                  passwordStrength.score >= level
                                    ? strengthBarColors[passwordStrength.score]
                                    : 'bg-white/10'
                                }`}
                              />
                            ))}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                            <div
                              className={`flex items-center gap-1.5 ${
                                passwordStrength.hasMinLen ? 'text-emerald-300' : 'text-slate-400'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>At least {passwordStrength.minLen} characters</span>
                            </div>
                            <div
                              className={`flex items-center gap-1.5 ${
                                passwordStrength.hasLetter && passwordStrength.hasNumberOrSymbol
                                  ? 'text-emerald-300'
                                  : 'text-slate-400'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Letters &amp; numbers</span>
                            </div>
                            <div
                              className={`flex items-center gap-1.5 sm:col-span-2 ${
                                confirmPassword.length === 0
                                  ? 'text-slate-400'
                                  : passwordStrength.passwordsMatch
                                    ? 'text-emerald-300'
                                    : 'text-rose-300'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {confirmPassword.length === 0
                                  ? 'Confirm password matches'
                                  : passwordStrength.passwordsMatch
                                    ? 'Passwords match'
                                    : 'Passwords do not match yet'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </>
                    )}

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

                    <button
                      type="submit"
                      disabled={loading || (authMode === 'signin' && lockoutSecRemaining > 0)}
                      className="auth-emerald-cta w-full min-h-[48px] px-4 py-2.5 rounded-full disabled:opacity-60 text-sm font-bold text-center leading-snug flex items-center justify-center gap-2 mt-1.5"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>
                            {authMode === 'signup'
                              ? 'Creating account & sending verification...'
                              : 'Signing in...'}
                          </span>
                        </>
                      ) : (
                        <span>
                          {authMode === 'signup' ? 'Create Account & Verify Email' : 'Sign In'}
                        </span>
                      )}
                    </button>
                  </form>
                  )
                ) : (
                  <form onSubmit={handlePhoneOtpSubmit} className="space-y-4">
                    {renderPhoneField('phone-input')}

                    {error && (
                      <div
                        role="alert"
                        className="rounded-xl bg-rose-500/12 border border-rose-500/35 p-3 flex items-start gap-2.5 text-xs text-rose-200 leading-relaxed break-words"
                      >
                        <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                        <span className="min-w-0">{error}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading || googleBusy || passkeyBusy}
                      className="auth-emerald-cta w-full min-h-[48px] px-4 py-2.5 rounded-full disabled:opacity-60 text-sm font-bold text-center leading-snug flex items-center justify-center gap-2 mt-2"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>Sending verification code...</span>
                        </>
                      ) : (
                        <span>Send OTP</span>
                      )}
                    </button>
                  </form>
                )}

                {/* Quick Google Sign-In & Biometric Passkey (Fingerprint / Face Lock) */}
                <div className="mt-5 pt-4 border-t border-emerald-500/15 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => void handleGoogleSignIn()}
                    disabled={loading || googleBusy || passkeyBusy}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-full bg-white text-slate-900 hover:bg-slate-100 disabled:opacity-60 text-sm font-semibold flex items-center justify-center gap-2.5 shadow-sm transition-colors"
                  >
                    {googleBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0 text-slate-700" />
                    ) : (
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#EA4335"
                          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                        />
                        <path
                          fill="#4285F4"
                          d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.7 2.87c2.16-1.99 3.72-4.92 3.72-8.69z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.7-2.87c-.98.66-2.23 1.06-3.58 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                        />
                      </svg>
                    )}
                    <span>{googleBusy ? 'Connecting Google...' : 'Continue with Google'}</span>
                  </button>

                  {(bioCaps?.canUseGet || bioCaps?.nativeAndroidBiometric) ? (
                    <button
                      type="button"
                      onClick={() => void handleBiometricPasskeyUnlock()}
                      disabled={loading || googleBusy || passkeyBusy}
                      className="auth-glass-subpanel w-full min-h-[44px] px-4 py-2 rounded-full border border-emerald-400/25 hover:border-emerald-400/50 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                    >
                      {passkeyBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0 text-emerald-400" />
                      ) : (
                        <Fingerprint className="w-4 h-4 shrink-0 text-emerald-400" />
                      )}
                      <span>
                        {passkeyBusy
                          ? 'Checking Fingerprint / Face Lock...'
                          : 'Sign in with Passkey (Fingerprint / Face Lock)'}
                      </span>
                    </button>
                  ) : bioCaps && (bioCaps.environmentLabel === 'iframe-restricted' || bioCaps.androidWebViewDetected) && typeof window !== 'undefined' ? (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full px-3 py-2 rounded-full bg-amber-500/10 border border-amber-400/25 text-[11px] font-medium text-amber-200 text-center block hover:bg-amber-500/15 transition-colors"
                    >
                      Open this app directly in Chrome tab to use Passkey sign-in
                    </a>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </main>

        {/* Footer */}
        <footer className="safe-bottom-bar px-4 pt-2 pb-4 text-center text-xs text-emerald-100/55 flex items-center justify-center gap-1.5 shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/80 shrink-0" />
          <span>Secured by {effectiveEmailBrand} Authentication</span>
        </footer>
      </div>
    </div>
  );
};
