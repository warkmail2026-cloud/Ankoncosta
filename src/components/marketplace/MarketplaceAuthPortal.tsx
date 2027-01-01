import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MailCheck,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  Upload,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  auth,
  sendEmailVerificationSmart,
  signInWithFacebookSmart,
  signInWithGoogleSmart,
} from '../../firebase';
import { sendBrandedPasswordReset } from '../../services/authMailService';
import {
  COUNTRY_OPTIONS,
  savePendingRegistrationPhone,
  validateLocalPhone,
} from '../../services/firebaseUserService';
import { evaluatePasswordStrength, mapFirebaseAuthError } from '../PhoneLoginView';
import {
  fetchMarketplaceAccountSummary,
  fetchMarketplacePublicInfo,
  submitSellerApplication,
  updateBuyerProfile,
  type MarketplaceAccountSummaryResponse,
  type MarketplacePublicInfo,
} from '../../services/marketplaceService';
import type { MarketplaceVerificationDoc } from '../../types/marketplace';
import { MarketplaceAuthScreens } from './MarketplaceAuthScreens';
import {
  applyMarketplacePersistence,
  marketplaceAuth,
  signOutMarketplace,
} from '../../services/marketplaceFirebase';

export type MarketplacePortalMode = 'welcome' | 'buyer' | 'seller' | 'admin';
type AuthSubTab = 'login' | 'signup' | 'forgot';

const BD_COUNTRY = COUNTRY_OPTIONS[0]; // Bangladesh (+880)

const GENERIC_STORE_CATEGORIES = [
  { id: 'electronics', label: 'Electronics & Gadgets' },
  { id: 'fashion', label: 'Fashion & Apparel' },
  { id: 'home', label: 'Home & Living' },
  { id: 'beauty', label: 'Health & Beauty' },
  { id: 'groceries', label: 'Groceries & Essentials' },
  { id: 'sports', label: 'Sports & Outdoors' },
  { id: 'gaming', label: 'Gaming & Digital' },
  { id: 'accessories', label: 'Bags, Watches & Accessories' },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

function normalizePhoneCandidate(raw: string): string {
  const trimmed = raw.trim().replace(/[\s\-().]/g, '');
  if (!trimmed) return '';
  if (trimmed.startsWith('+880')) return trimmed.slice(4);
  if (trimmed.startsWith('880') && trimmed.length >= 12) return trimmed.slice(3);
  return trimmed;
}

interface MarketplaceAuthPortalProps {
  initialMode?: MarketplacePortalMode;
  firebaseUser: FirebaseUser | null;
  accountSummary?: MarketplaceAccountSummaryResponse | null;
  sellerStatusMode?: boolean;
  onAuthenticated: (portal: 'buyer' | 'seller' | 'admin') => Promise<void> | void;
  onClose?: () => void;
  onRefreshAccount?: () => Promise<void> | void;
  onSwitchToBuyer?: () => void;
  onToast?: (msg: string) => void;
}

export const MarketplaceAuthPortal: React.FC<MarketplaceAuthPortalProps> = ({
  initialMode = 'welcome',
  firebaseUser,
  accountSummary,
  sellerStatusMode = false,
  onAuthenticated,
  onClose,
  onRefreshAccount,
  onSwitchToBuyer,
  onToast,
}) => {
  const [mode, setMode] = useState<MarketplacePortalMode>(initialMode === 'welcome' ? 'buyer' : initialMode);
  const [subTab, setSubTab] = useState<AuthSubTab>('login');
  const [publicInfo, setPublicInfo] = useState<MarketplacePublicInfo | null>(null);

  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [facebookBusy, setFacebookBusy] = useState(false);
  const [error, setError] = useState('');
  const [duplicateEmailHint, setDuplicateEmailHint] = useState(false);
  const [notice, setNotice] = useState('');

  // Login credentials & preferences
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Buyer registration + profile / address
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [buyerDivision, setBuyerDivision] = useState('Dhaka');
  const [buyerArea, setBuyerArea] = useState('');
  const [buyerStreet, setBuyerStreet] = useState('');
  const [showAddressFields, setShowAddressFields] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showTermsPreview, setShowTermsPreview] = useState(false);

  // Mandatory Post-OAuth Mobile Collection (Zero OTP)
  const [oauthMobileGate, setOauthMobileGate] = useState<{
    portal: 'buyer' | 'seller';
    provider: 'google' | 'facebook';
  } | null>(null);
  const [oauthMobileInput, setOauthMobileInput] = useState('');
  const draftHydratedRef = useRef<string | null>(null);

  // Seller registration
  const [sellerName, setSellerName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [storeCategory, setStoreCategory] = useState('electronics');
  const [storePhone, setStorePhone] = useState('');
  const [storeCity, setStoreCity] = useState('Dhaka');
  const [storeAddress, setStoreAddress] = useState('');
  const [storeDescription, setStoreDescription] = useState('');
  const [sellerDocs, setSellerDocs] = useState<
    Array<Pick<MarketplaceVerificationDoc, 'label' | 'fileName' | 'mimeType' | 'dataOrUrl'>>
  >([]);

  // Verification / seller gate helper state
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string | null>(null);
  const [refreshingStatus, setRefreshingStatus] = useState(false);

  const signupPhoneValidation = useMemo(() => {
    if (!buyerPhone.trim()) return null;
    return validateLocalPhone(BD_COUNTRY, normalizePhoneCandidate(buyerPhone));
  }, [buyerPhone]);

  const oauthMobileValidation = useMemo(() => {
    if (!oauthMobileInput.trim()) return null;
    return validateLocalPhone(BD_COUNTRY, normalizePhoneCandidate(oauthMobileInput));
  }, [oauthMobileInput]);

  const passwordStrength = useMemo(
    () => evaluatePasswordStrength(password, confirmPassword, 6),
    [password, confirmPassword]
  );

  const isAnySubmitting = busy || googleBusy || facebookBusy || refreshingStatus;

  useEffect(() => {
    setMode(initialMode === 'welcome' ? 'buyer' : initialMode);
    setError('');
    setNotice('');
    setDuplicateEmailHint(false);
    setOauthMobileGate(null);
  }, [initialMode]);

  useEffect(() => {
    void fetchMarketplacePublicInfo().then((info) => {
      if (info) setPublicInfo(info);
    });
  }, []);

  // Auto-check approval status every 6s (and on tab focus) when a seller application is pending
  // so Admin approval immediately unlocks full Seller Studio access without manual refresh.
  useEffect(() => {
    if (!sellerStatusMode || !firebaseUser || !onRefreshAccount) return;
    const sStatus = accountSummary?.seller?.status || null;
    const aStatus = accountSummary?.application?.status || null;
    const shouldPoll =
      sStatus === 'pending' || aStatus === 'PENDING' || aStatus === 'INFO_REQUESTED';
    if (!shouldPoll) return;

    let cancelled = false;
    const checkApproval = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      try {
        await onRefreshAccount();
      } catch {
        // silent background check
      }
    };

    const intervalId = window.setInterval(() => {
      void checkApproval();
    }, 6000);
    const onFocus = () => {
      void checkApproval();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [
    sellerStatusMode,
    firebaseUser,
    accountSummary?.seller?.status,
    accountSummary?.application?.status,
    onRefreshAccount,
  ]);

  useEffect(() => {
    const app = accountSummary?.application;
    if (!app) return;
    if (draftHydratedRef.current === app.applicationId) return;
    draftHydratedRef.current = app.applicationId;
    if (app.ownerName) setSellerName(app.ownerName);
    if (app.storeName) setStoreName(app.storeName);
    if (app.storeCategory) setStoreCategory(app.storeCategory);
    if (app.phone) setStorePhone(normalizePhoneCandidate(app.phone));
    if (app.city) setStoreCity(app.city);
    if (app.storeAddress) setStoreAddress(app.storeAddress);
    if (app.storeDescription) setStoreDescription(app.storeDescription);
    if (Array.isArray(app.verificationDocs) && app.verificationDocs.length > 0) {
      setSellerDocs(app.verificationDocs);
    }
  }, [accountSummary?.application]);

  const notify = (msg: string) => {
    setNotice(msg);
    onToast?.(msg);
  };

  const resetFeedback = () => {
    setError('');
    setNotice('');
    setDuplicateEmailHint(false);
  };

  const switchPortalAndTab = (nextMode: MarketplacePortalMode, nextTab: AuthSubTab) => {
    setMode(nextMode);
    setSubTab(nextTab);
    setOauthMobileGate(null);
    resetFeedback();
  };

  const applySessionPersistence = async () => {
    await applyMarketplacePersistence(rememberMe);
  };

  const completeOAuthLogin = async (
    portal: 'buyer' | 'seller' | 'admin',
    provider: 'google' | 'facebook',
    user: FirebaseUser
  ) => {
    if (portal === 'admin') {
      const summary = await fetchMarketplaceAccountSummary();
      if (!summary.isAdmin) {
        setError('Access denied: This account does not have NEXUS Admin authorization.');
        return;
      }
      await onAuthenticated('admin');
      return;
    }

    await updateBuyerProfile({
      displayName: user.displayName || undefined,
      email: user.email || undefined,
      authProvider: provider,
    }).catch(() => {});

    const summary = await fetchMarketplaceAccountSummary().catch(() => null);
    if (summary && !summary.isAdmin && !summary.buyer?.phone) {
      setOauthMobileInput('');
      setOauthMobileGate({ portal, provider });
      notify('One quick step: add your Bangladesh mobile number (+880) to continue.');
      return;
    }
    await onAuthenticated(portal);
  };

  const handleGoogleSignIn = async (portal: 'buyer' | 'seller' | 'admin') => {
    if (isAnySubmitting) return;
    resetFeedback();
    setGoogleBusy(true);
    try {
      await applySessionPersistence();
      const cred = await signInWithGoogleSmart();
      if (!cred) {
        return;
      }
      await completeOAuthLogin(portal, 'google', cred.user);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code.includes('account-exists-with-different-credential')) {
        setError('An account already exists with this email via another login provider. Sign in with that method first.');
      } else {
        setError(mapFirebaseAuthError(err));
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleFacebookSignIn = async (portal: 'buyer' | 'seller' | 'admin') => {
    if (isAnySubmitting) return;
    resetFeedback();
    setFacebookBusy(true);
    try {
      await applySessionPersistence();
      const cred = await signInWithFacebookSmart();
      if (!cred) {
        return;
      }
      await completeOAuthLogin(portal, 'facebook', cred.user);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code.includes('account-exists-with-different-credential')) {
        setError('An account already exists with this email using Google or Email/Password. Please sign in with that provider.');
      } else {
        setError(mapFirebaseAuthError(err));
      }
    } finally {
      setFacebookBusy(false);
    }
  };

  const handleOAuthMobileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oauthMobileGate || isAnySubmitting) return;
    resetFeedback();
    const check = validateLocalPhone(BD_COUNTRY, normalizePhoneCandidate(oauthMobileInput));
    if (!check.valid) {
      setError(check.error || 'Please enter a valid Bangladesh mobile number (+880).');
      return;
    }
    setBusy(true);
    try {
      if (auth.currentUser?.uid) {
        savePendingRegistrationPhone(auth.currentUser.uid, check.e164);
      }
      await updateBuyerProfile({
        phone: check.e164,
        authProvider: oauthMobileGate.provider,
      });
      const targetPortal = oauthMobileGate.portal;
      setOauthMobileGate(null);
      notify('Mobile number saved!');
      await onAuthenticated(targetPortal);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save mobile number.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAnySubmitting) return;
    resetFeedback();
    const cleanEmail = email.trim();
    if (!EMAIL_RE.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    setBusy(true);
    try {
      const result = await sendBrandedPasswordReset(cleanEmail, 'NEXUS MARKETPLACE');
      notify(
        `Password reset link sent to ${cleanEmail} for ${result.appName}. Check your inbox and spam folder.`
      );
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAnySubmitting) return;
    resetFeedback();

    const targetEmail = email.trim();
    if (!EMAIL_RE.test(targetEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setBusy(true);
    try {
      await applySessionPersistence();
      await signInWithEmailAndPassword(marketplaceAuth, targetEmail, password);
      if (mode === 'admin') {
        const summary = await fetchMarketplaceAccountSummary();
        if (!summary.isAdmin) {
          setError('Access denied: This account does not have Admin privileges on NEXUS Marketplace.');
          return;
        }
        await onAuthenticated('admin');
        return;
      }
      await onAuthenticated(mode === 'seller' ? 'seller' : 'buyer');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBuyerSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAnySubmitting) return;
    resetFeedback();

    if (buyerName.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    const cleanEmail = email.trim();
    if (!EMAIL_RE.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    const phoneCheck = validateLocalPhone(BD_COUNTRY, normalizePhoneCandidate(buyerPhone));
    if (!phoneCheck.valid) {
      setError(phoneCheck.error || 'Please enter a valid Bangladesh mobile number (+880).');
      return;
    }
    if (!passwordStrength.hasMinLen) {
      setError(`Password must be at least ${passwordStrength.minLen} characters.`);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match. Please re-enter carefully.');
      return;
    }
    if (!acceptedTerms) {
      setError('Please accept the Terms & Conditions and Privacy Policy to continue.');
      return;
    }

    setBusy(true);
    try {
      await applySessionPersistence();
      const cred = await createUserWithEmailAndPassword(marketplaceAuth, cleanEmail, password);
      await updateProfile(cred.user, { displayName: buyerName.trim() }).catch(() => {});
      savePendingRegistrationPhone(cred.user.uid, phoneCheck.e164);
      await sendEmailVerificationSmart(cred.user).catch(() => {});

      const hasAddress = Boolean(buyerArea.trim() && buyerStreet.trim());
      await updateBuyerProfile({
        displayName: buyerName.trim(),
        email: cleanEmail,
        authProvider: 'email',
        phone: phoneCheck.e164,
        addresses: hasAddress
          ? [
              {
                id: `addr_${Date.now()}`,
                label: 'Home',
                recipientName: buyerName.trim(),
                phone: phoneCheck.e164,
                email: cleanEmail,
                division: buyerDivision.trim() || 'Dhaka',
                city: buyerDivision.trim() || 'Dhaka',
                area: buyerArea.trim(),
                streetAddress: buyerStreet.trim(),
                country: 'Bangladesh',
                isDefault: true,
              },
            ]
          : undefined,
      }).catch(() => {});

      setPendingVerifyEmail(cred.user.email || cleanEmail);
      notify('Account created! A verification email has been sent to your inbox.');
      await onAuthenticated('buyer');
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code.includes('email-already-in-use')) {
        setDuplicateEmailHint(true);
      }
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSellerDraft = async () => {
    if (isAnySubmitting) return;
    resetFeedback();
    if (publicInfo?.sellerRegistrationEnabled !== true && !accountSummary?.isAdmin) {
      setError('Seller registration is currently closed by Administration.');
      return;
    }
    if (!auth.currentUser) {
      setError('Please sign in first (or create a buyer account) to save a seller application draft.');
      return;
    }
    const phoneCheck = storePhone.trim()
      ? validateLocalPhone(BD_COUNTRY, normalizePhoneCandidate(storePhone))
      : null;
    if (phoneCheck && !phoneCheck.valid) {
      setError(phoneCheck.error || 'Please enter a valid Bangladesh mobile number (+880).');
      return;
    }
    setBusy(true);
    try {
      await submitSellerApplication({
        action: 'draft',
        saveAsDraft: true,
        ownerName: sellerName.trim() || auth.currentUser.displayName || 'Seller',
        phone: phoneCheck?.e164 || '',
        storeName: storeName.trim(),
        storeCategory,
        storeDescription: storeDescription.trim(),
        storeAddress: storeAddress.trim(),
        city: storeCity.trim() || 'Dhaka',
        verificationDocs: sellerDocs,
      });
      await onRefreshAccount?.();
      notify('Seller application draft saved! You can resume anytime while registration is open.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save draft.');
    } finally {
      setBusy(false);
    }
  };

  const handleSellerSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAnySubmitting) return;
    resetFeedback();

    if (publicInfo?.sellerRegistrationEnabled !== true && !accountSummary?.isAdmin) {
      setError('Seller registration is currently closed by Administration. Only approved sellers can log in.');
      return;
    }
    if (sellerName.trim().length < 2) {
      setError('Please enter the seller / owner name.');
      return;
    }
    if (storeName.trim().length < 3) {
      setError('Store name must be at least 3 characters.');
      return;
    }
    if (!firebaseUser) {
      if (!EMAIL_RE.test(email.trim())) {
        setError('Please enter a valid business email address.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }
    const sellerPhoneCheck = validateLocalPhone(BD_COUNTRY, normalizePhoneCandidate(storePhone));
    if (!sellerPhoneCheck.valid) {
      setError(sellerPhoneCheck.error || 'Please enter a valid Bangladesh mobile number (+880).');
      return;
    }
    if (storeAddress.trim().length < 5) {
      setError('Please enter your full store address.');
      return;
    }
    if (storeDescription.trim().length < 10) {
      setError('Please describe your store and business (at least 10 characters).');
      return;
    }
    if (!acceptedTerms) {
      setError('Please accept the NEXUS Seller Terms & Marketplace Policy.');
      return;
    }

    setBusy(true);
    try {
      await applySessionPersistence();
      let currentUser = marketplaceAuth.currentUser;
      if (!currentUser) {
        const cred = await createUserWithEmailAndPassword(marketplaceAuth, email.trim(), password);
        currentUser = cred.user;
        await updateProfile(cred.user, { displayName: sellerName.trim() }).catch(() => {});
        savePendingRegistrationPhone(cred.user.uid, sellerPhoneCheck.e164);
        await updateBuyerProfile({
          displayName: sellerName.trim(),
          email: email.trim(),
          authProvider: 'email',
          phone: sellerPhoneCheck.e164,
        }).catch(() => {});
        await sendEmailVerificationSmart(cred.user).catch(() => {});
      }

      const summary = await fetchMarketplaceAccountSummary().catch(() => null);
      const emailReq =
        publicInfo?.requireVerifiedEmailForSeller ?? summary?.policies.requireVerifiedEmailForSeller ?? true;
      const vipReq = publicInfo?.requireVipForSeller ?? summary?.policies.requireVipForSeller ?? true;

      if (emailReq && !currentUser.emailVerified && !summary?.isAdmin) {
        setPendingVerifyEmail(currentUser.email || email.trim());
        notify('Seller account registered. Please verify your email before submitting for Admin approval.');
        await onAuthenticated('seller');
        return;
      }

      if (vipReq && !summary?.isVip && !summary?.isAdmin) {
        notify('Seller account registered. Active VIP membership is required before store approval.');
        await onAuthenticated('seller');
        return;
      }

      await submitSellerApplication({
        action: 'submit',
        saveAsDraft: false,
        ownerName: sellerName.trim(),
        phone: sellerPhoneCheck.e164,
        storeName: storeName.trim(),
        storeCategory,
        storeDescription: storeDescription.trim(),
        storeAddress: storeAddress.trim(),
        city: storeCity.trim() || 'Dhaka',
        verificationDocs: sellerDocs,
      });
      notify('Seller application submitted! Your store is Pending Admin Approval.');
      await onAuthenticated('seller');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAttachDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1_500_000) {
      setError('Document must be smaller than 1.5 MB.');
      return;
    }
    try {
      const dataOrUrl = await fileToDataUrl(file);
      setSellerDocs((prev) => [
        ...prev.slice(0, 4),
        {
          label: sellerDocs.length === 0 ? 'Business / NID Proof' : `Document ${prev.length + 1}`,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          dataOrUrl,
        },
      ]);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach file.');
    }
  };

  const handleResendVerification = async () => {
    const user = marketplaceAuth.currentUser || auth.currentUser;
    if (!user || isAnySubmitting) return;
    resetFeedback();
    setBusy(true);
    try {
      await sendEmailVerificationSmart(user);
      notify(`Verification link resent to ${user.email}. Check Inbox, Promotions & Spam.`);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (isAnySubmitting) return;
    setRefreshingStatus(true);
    resetFeedback();
    try {
      const target = marketplaceAuth.currentUser || auth.currentUser;
      if (target) {
        await target.reload();
        await target.getIdToken(true);
      }
      await onRefreshAccount?.();
      if (target?.emailVerified) {
        notify('Email verified successfully!');
      } else if (target) {
        setError('Your email is not verified yet. Open the verification link in Gmail first.');
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setRefreshingStatus(false);
    }
  };

  const handleLogout = async () => {
    if (isAnySubmitting) return;
    setBusy(true);
    try {
      try {
        localStorage.removeItem('nx_mkt_portal_mode_v1');
      } catch {
        // ignore storage errors
      }
      await signOutMarketplace();
      setMode('buyer');
      setSubTab('login');
      setPendingVerifyEmail(null);
      notify('Signed out securely.');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  // Authenticated Seller Status Gate (Pending / Rejected / Suspended / Not Yet Approved)
  if (sellerStatusMode && firebaseUser && accountSummary) {
    const appStatus = accountSummary.application?.status || null;
    const sellerStatus = accountSummary.seller?.status || null;
    const isSuspended =
      sellerStatus === 'suspended' || sellerStatus === 'banned' || sellerStatus === 'deactivated';
    const isRejected = sellerStatus === 'rejected' || appStatus === 'REJECTED';
    const isPending = sellerStatus === 'pending' || appStatus === 'PENDING' || appStatus === 'INFO_REQUESTED';
    const isDraft = appStatus === 'DRAFT';

    const statusTitle = isSuspended
      ? 'Seller Store Suspended'
      : isRejected
        ? 'Seller Application Rejected'
        : isPending
          ? 'Seller Application Pending Approval'
          : isDraft
            ? 'Resume Seller Application Draft'
            : 'Complete Your Seller Application';

    const statusDesc = isSuspended
      ? accountSummary.seller?.statusReason ||
        'Your store has been temporarily suspended by Admin. Selling, product editing, and order fulfillment are disabled until reactivated.'
      : isRejected
        ? accountSummary.application?.rejectionReason ||
          'Your seller application was not approved by Admin. Review the notes below before reapplying.'
        : isPending
          ? `Your application (${accountSummary.application?.applicationId || 'Pending'}) is under Admin review. You cannot publish or sell products until approved.`
          : isDraft
            ? 'Your store application draft is saved. Complete your store details and submit for Admin review.'
            : 'Submit your store name, contact info, address, and business details to request Admin approval.';

    const stepSubmitted = isPending || isRejected || isSuspended;
    const stepReviewActive = isPending;
    const stepApproved = false;

    return (
      <div className="h-full w-full overflow-y-auto overflow-x-hidden ios-scroll overscroll-y-contain bg-gradient-to-b from-slate-50 via-white to-slate-100 text-slate-900 dark:from-[#070B14] dark:via-[#0B1120] dark:to-[#070B14] dark:text-slate-100">
        {/* Premium Hero Banner */}
        <div className="relative overflow-hidden bg-gradient-to-br from-[#0F172A] via-[#1E1B4B] to-[#312E81] px-4 pb-12 pt-5 text-white shadow-xl sm:px-6">
          <div className="pointer-events-none absolute -right-16 -top-16 h-60 w-60 rounded-full bg-[#F85606]/30 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -left-12 h-56 w-56 rounded-full bg-blue-500/25 blur-3xl" />
          <div className="relative mx-auto max-w-2xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#F85606] to-[#FF8A3D] text-white shadow-lg shadow-orange-500/30 ring-2 ring-white/15">
                  <Store className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-[var(--font-display)] text-sm font-black tracking-wide text-white">
                    NEXUS <span className="text-orange-300">Seller Center</span>
                  </p>
                  <p className="text-[11px] text-indigo-200/90">
                    {firebaseUser.email || firebaseUser.phoneNumber}
                  </p>
                </div>
              </div>
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Marketplace"
                  className="rounded-xl border border-white/15 bg-white/10 p-2 text-white backdrop-blur-sm transition hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-4">
              <div
                className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ring-4 ring-white/10 ${
                  isSuspended || isRejected
                    ? 'bg-rose-500/25 text-rose-200'
                    : isPending
                      ? 'bg-amber-400/20 text-amber-200'
                      : 'bg-emerald-400/20 text-emerald-200'
                }`}
              >
                {isSuspended ? (
                  <ShieldAlert className="h-7 w-7" />
                ) : isRejected ? (
                  <XCircle className="h-7 w-7" />
                ) : isPending ? (
                  <Clock className="h-7 w-7" />
                ) : (
                  <Store className="h-7 w-7" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-orange-200 backdrop-blur-sm">
                  {isPending && (
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />
                  )}
                  Status: {sellerStatus || appStatus || 'Apply Now'}
                </span>
                <h1 className="font-[var(--font-display)] text-xl font-black tracking-tight text-white sm:text-2xl">
                  {statusTitle}
                </h1>
                <p className="text-xs leading-relaxed text-indigo-100/85">{statusDesc}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 mx-auto -mt-6 max-w-2xl space-y-4 px-4 pb-12 sm:px-6">
          {/* 3-Step Live Approval Progress Card */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-lg shadow-slate-900/5 dark:border-[#24323B] dark:bg-[#111B21]">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                Seller Approval Journey
              </p>
              {isPending && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                  Auto-checking approval
                </span>
              )}
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[11px]">
              <div className="space-y-1.5">
                <div
                  className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full font-black ${
                    stepSubmitted
                      ? 'bg-emerald-500 text-white shadow-sm'
                      : 'bg-gradient-to-br from-[#F85606] to-[#FF8A3D] text-white shadow-sm'
                  }`}
                >
                  {stepSubmitted ? '✓' : '1'}
                </div>
                <p className="font-bold text-slate-900 dark:text-white">Submit Request</p>
                <p className="text-[10px] text-slate-500">Store info &amp; docs</p>
              </div>
              <div className="space-y-1.5">
                <div
                  className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full font-black ${
                    stepReviewActive
                      ? 'bg-gradient-to-br from-blue-600 to-purple-600 text-white shadow-md shadow-purple-500/30 ring-4 ring-purple-500/15'
                      : isRejected
                        ? 'bg-rose-500 text-white'
                        : 'bg-slate-200 text-slate-500 dark:bg-[#202C33]'
                  }`}
                >
                  {isRejected ? '!' : '2'}
                </div>
                <p className="font-bold text-slate-900 dark:text-white">Admin Review</p>
                <p className="text-[10px] text-slate-500">
                  {isPending ? 'Under review now' : isRejected ? 'Action needed' : 'Fast verification'}
                </p>
              </div>
              <div className="space-y-1.5">
                <div
                  className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full font-black ${
                    stepApproved
                      ? 'bg-emerald-500 text-white'
                      : 'bg-slate-200 text-slate-500 dark:bg-[#202C33]'
                  }`}
                >
                  3
                </div>
                <p className="font-bold text-slate-900 dark:text-white">Full Access</p>
                <p className="text-[10px] text-slate-500">Auto-unlocked</p>
              </div>
            </div>

            {firebaseUser.email && !firebaseUser.emailVerified && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <MailCheck className="h-4 w-4" /> Verify your email to speed up seller verification.
                </span>
                <button
                  type="button"
                  disabled={isAnySubmitting}
                  onClick={handleResendVerification}
                  className="rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-bold text-white disabled:opacity-50"
                >
                  Resend Link
                </button>
              </div>
            )}

            {notice && (
              <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                {notice}
              </p>
            )}
            {error && (
              <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                {error}
              </p>
            )}

            <div className="mt-5 flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={refreshingStatus}
                onClick={handleRefreshVerification}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#F85606] to-[#FF7A2F] px-4 py-2.5 text-xs font-extrabold text-white shadow-md shadow-orange-500/20 transition hover:opacity-95 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingStatus ? 'animate-spin' : ''}`} />
                {refreshingStatus ? 'Checking...' : 'Check Approval Status'}
              </button>
              {onSwitchToBuyer && (
                <button
                  type="button"
                  onClick={onSwitchToBuyer}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-200"
                >
                  <ShoppingBag className="h-3.5 w-3.5" /> Browse as Buyer
                </button>
              )}
              <button
                type="button"
                disabled={isAnySubmitting}
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-4 py-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </button>
            </div>
          </div>

          {!isPending && !isSuspended && (
            publicInfo?.sellerRegistrationEnabled !== true && !accountSummary.isAdmin ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center dark:border-amber-500/30 dark:bg-amber-500/10">
                <ShieldAlert className="mx-auto h-8 w-8 text-amber-600 dark:text-amber-400" />
                <h2 className="mt-2 text-sm font-bold text-amber-950 dark:text-amber-100">
                  Seller Registration is Temporarily Closed
                </h2>
                <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
                  New store registration is currently closed by Marketplace Administration. Your buyer account remains fully active.
                </p>
              </div>
            ) : (
              <form
                onSubmit={handleSellerSignup}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-[#24323B] dark:bg-[#111B21]"
              >
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isRejected ? 'Resubmit Seller Application' : 'Submit Seller Application'}
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    required
                    value={sellerName}
                    onChange={(e) => setSellerName(e.target.value)}
                    placeholder="Owner / Seller Name"
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                  />
                  <input
                    required
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="Store Name"
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                  />
                  <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus-within:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]">
                    <span className="flex items-center border-r border-slate-200 bg-slate-100 px-2.5 text-xs font-bold text-slate-600 dark:border-[#2A3942] dark:bg-[#162127] dark:text-slate-300">
                      +880
                    </span>
                    <input
                      required
                      type="tel"
                      value={storePhone}
                      onChange={(e) => setStorePhone(e.target.value)}
                      placeholder="1XXXXXXXXX"
                      className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-xs outline-none"
                    />
                  </div>
                  <select
                    value={storeCategory}
                    onChange={(e) => setStoreCategory(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                  >
                    {GENERIC_STORE_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    value={storeCity}
                    onChange={(e) => setStoreCity(e.target.value)}
                    placeholder="City"
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                  />
                  <input
                    required
                    value={storeAddress}
                    onChange={(e) => setStoreAddress(e.target.value)}
                    placeholder="Full Store Address"
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                  />
                </div>
                <textarea
                  required
                  rows={3}
                  value={storeDescription}
                  onChange={(e) => setStoreDescription(e.target.value)}
                  placeholder="Tell Admin about your business, product lines, and fulfillment capacity..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                />
                <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-[#00A859]"
                  />
                  <span className="text-slate-600 dark:text-slate-300">
                    I agree to the <strong>NEXUS Seller Policy</strong>, truthful stock reporting, and escrow settlement rules.
                  </span>
                </label>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-[11px] font-semibold text-slate-600 hover:border-[#00A859] dark:border-[#2A3942] dark:text-slate-300">
                    <Upload className="h-3.5 w-3.5 text-[#00A859]" />
                    Attach ID / Trade Doc ({sellerDocs.length}/5)
                    <input type="file" accept="image/*,application/pdf" onChange={handleAttachDoc} className="hidden" />
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isAnySubmitting}
                      onClick={() => void handleSaveSellerDraft()}
                      className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-200 disabled:opacity-60"
                    >
                      Save Draft
                    </button>
                    <button
                      type="submit"
                      disabled={isAnySubmitting}
                      className="rounded-xl bg-[#00A859] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#008E4B] disabled:opacity-60"
                    >
                      {busy ? 'Submitting...' : 'Submit for Admin Approval'}
                    </button>
                  </div>
                </div>
              </form>
            )
          )}
        </div>
      </div>
    );
  }

  const isSellerRegistrationClosed = publicInfo?.sellerRegistrationEnabled !== true;

  const passwordStrengthColor =
    passwordStrength.score >= 4
      ? 'bg-[#00A859]'
      : passwordStrength.score === 3
        ? 'bg-emerald-500'
        : passwordStrength.score === 2
          ? 'bg-amber-500'
          : 'bg-rose-500';

  if (!sellerStatusMode && mode === 'buyer') {
    return (
      <div className="h-full w-full overflow-y-auto overflow-x-hidden ios-scroll overscroll-y-contain bg-white">
        <MarketplaceAuthScreens
          initialScreen={subTab === 'signup' ? 'signup' : subTab === 'forgot' ? 'forgot' : 'login'}
          onAuthenticated={onAuthenticated}
          onOpenSellerLogin={() => switchPortalAndTab('seller', 'login')}
          onClose={onClose}
          onToast={onToast}
        />
      </div>
    );
  }

  return (
    <div className="h-full w-full overflow-y-auto overflow-x-hidden ios-scroll overscroll-y-contain bg-[#F6F8F7] text-slate-900 dark:bg-[#0B141A] dark:text-slate-100">
      <div className="flex min-h-full flex-col">
        {/* Top Navigation Bar */}
        <header className="sticky top-0 z-20 shrink-0 border-b border-emerald-900/15 bg-gradient-to-r from-[#06281E] via-[#0B3E2E] to-[#0D4A37] px-4 py-3 text-white shadow-sm">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => switchPortalAndTab('buyer', 'login')}
              className="flex items-center gap-2.5 text-left transition hover:opacity-95"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#00A859] shadow-sm">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <div>
                <p className="font-[var(--font-display)] text-base font-extrabold leading-none tracking-tight text-white">
                  NEXUS <span className="text-[#32E36E]">MARKETPLACE</span>
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-emerald-100/90">
                  Trusted Shopping &bull; Bangladesh
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {mode !== 'seller' && (
                <button
                  type="button"
                  onClick={() => switchPortalAndTab('seller', 'login')}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-white/25"
                >
                  <Store className="h-3.5 w-3.5 text-[#32E36E]" />
                  <span className="hidden xs:inline">Seller Center</span>
                </button>
              )}

              {mode !== 'admin' && (
                <button
                  type="button"
                  onClick={() => switchPortalAndTab('admin', 'login')}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-black/25 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-black/35"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#32E36E]" />
                  <span className="hidden sm:inline">Admin</span>
                </button>
              )}

              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Marketplace"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 text-white transition hover:bg-white/25"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Centered Responsive Body (never top-clips when overflowing) */}
        <main className="mx-auto my-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
            {/* Desktop E-Commerce Brand & Value Column */}
            <aside className="hidden space-y-6 lg:col-span-5 lg:block">
              <div className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-[#00A859]">
                  NEXUS E-Commerce Platform
                </p>
                <h1 className="font-[var(--font-display)] text-3xl font-extrabold leading-tight tracking-tight text-slate-900 dark:text-white text-balance">
                  Shop verified brands, track deliveries live, and save every day.
                </h1>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  Sign in with your existing NEXUS account or create a buyer account in seconds to access Flash Sales, Voucher Center, and Buyer Escrow Protection.
                </p>
              </div>

              <div className="space-y-3.5 border-t border-slate-200 pt-5 dark:border-[#24323B]">
                {[
                  {
                    icon: BadgeCheck,
                    title: '100% Authentic Sellers',
                    desc: 'Admin-verified stores with transparent product ratings and reviews.',
                  },
                  {
                    icon: ShieldCheck,
                    title: 'Escrow Buyer Protection',
                    desc: 'Paid via bKash, Nagad, Rocket, Cards or COD — protected until delivered.',
                  },
                  {
                    icon: Truck,
                    title: 'Real-Time Courier Tracking',
                    desc: 'Instant order timeline updates and 7-day hassle-free returns.',
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.title} className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#00A859] dark:bg-emerald-500/15 dark:text-[#32E36E]">
                        <Icon className="h-4.5 w-4.5" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white">{item.title}</p>
                        <p className="text-xs text-slate-500 dark:text-[#8696A0]">{item.desc}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </aside>

            {/* Primary Auth Card */}
            <section className="lg:col-span-7">
              <div className="mx-auto w-full max-w-lg rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_8px_30px_rgba(6,40,30,0.06)] sm:p-8 dark:border-[#24323B] dark:bg-[#111B21]">
                {/* Card Header & Quick Switcher */}
                <div className="mb-5 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="font-[var(--font-display)] text-lg font-extrabold text-slate-900 sm:text-xl dark:text-white">
                      {mode === 'buyer'
                        ? subTab === 'login'
                          ? 'Sign in to Marketplace'
                          : subTab === 'signup'
                            ? 'Create Buyer Account'
                            : 'Reset Password'
                        : mode === 'seller'
                          ? subTab === 'signup'
                            ? 'Register Your Store'
                            : 'Seller Center Login'
                          : 'Admin Sign In'}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8696A0]">
                      {mode === 'buyer'
                        ? 'Your NEXUS Chat & Marketplace accounts stay seamlessly connected.'
                        : mode === 'seller'
                          ? 'Manage orders, stock, and earnings in real time.'
                          : 'Authorized NEXUS Marketplace administrators only.'}
                    </p>
                  </div>

                  {(mode === 'seller' || mode === 'admin') && (
                    <button
                      type="button"
                      onClick={() => switchPortalAndTab('buyer', 'login')}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#00A859] hover:underline"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" /> Buyer Login
                    </button>
                  )}
                </div>

                {/* Seller Closed Notice */}
                {mode === 'seller' && isSellerRegistrationClosed && (
                  <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div>
                        <p className="font-bold">Seller Registration Temporarily Paused</p>
                        <p className="mt-0.5 text-[11px] leading-relaxed">
                          New store registrations are closed right now. Existing approved sellers can sign in below.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Segmented Sub-Tab Switcher */}
                <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-[#0B141A]">
                  {mode === 'buyer' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => switchPortalAndTab('buyer', 'login')}
                        className={`min-h-[38px] rounded-lg text-xs font-bold transition ${
                          subTab === 'login'
                            ? 'bg-white text-[#06281E] shadow-sm dark:bg-[#202C33] dark:text-[#32E36E]'
                            : 'text-slate-600 hover:text-slate-900 dark:text-[#8696A0]'
                        }`}
                      >
                        Login
                      </button>
                      <button
                        type="button"
                        onClick={() => switchPortalAndTab('buyer', 'signup')}
                        className={`min-h-[38px] rounded-lg text-xs font-bold transition ${
                          subTab === 'signup'
                            ? 'bg-white text-[#06281E] shadow-sm dark:bg-[#202C33] dark:text-[#32E36E]'
                            : 'text-slate-600 hover:text-slate-900 dark:text-[#8696A0]'
                        }`}
                      >
                        Create Account
                      </button>
                    </>
                  ) : mode === 'seller' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => switchPortalAndTab('seller', 'login')}
                        className={`min-h-[38px] rounded-lg text-xs font-bold transition ${
                          subTab === 'login'
                            ? 'bg-white text-[#06281E] shadow-sm dark:bg-[#202C33] dark:text-[#32E36E]'
                            : 'text-slate-600 hover:text-slate-900 dark:text-[#8696A0]'
                        }`}
                      >
                        Seller Sign In
                      </button>
                      {!isSellerRegistrationClosed ? (
                        <button
                          type="button"
                          onClick={() => switchPortalAndTab('seller', 'signup')}
                          className={`min-h-[38px] rounded-lg text-xs font-bold transition ${
                            subTab === 'signup'
                              ? 'bg-white text-[#06281E] shadow-sm dark:bg-[#202C33] dark:text-[#32E36E]'
                              : 'text-slate-600 hover:text-slate-900 dark:text-[#8696A0]'
                          }`}
                        >
                          Register Store
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => switchPortalAndTab('seller', 'forgot')}
                          className={`min-h-[38px] rounded-lg text-xs font-bold transition ${
                            subTab === 'forgot'
                              ? 'bg-white text-[#06281E] shadow-sm dark:bg-[#202C33] dark:text-[#32E36E]'
                              : 'text-slate-600 hover:text-slate-900 dark:text-[#8696A0]'
                          }`}
                        >
                          Reset Password
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => switchPortalAndTab('admin', 'login')}
                        className={`min-h-[38px] rounded-lg text-xs font-bold transition ${
                          subTab === 'login'
                            ? 'bg-white text-[#06281E] shadow-sm dark:bg-[#202C33] dark:text-[#32E36E]'
                            : 'text-slate-600 hover:text-slate-900 dark:text-[#8696A0]'
                        }`}
                      >
                        Admin Login
                      </button>
                      <button
                        type="button"
                        onClick={() => switchPortalAndTab('admin', 'forgot')}
                        className={`min-h-[38px] rounded-lg text-xs font-bold transition ${
                          subTab === 'forgot'
                            ? 'bg-white text-[#06281E] shadow-sm dark:bg-[#202C33] dark:text-[#32E36E]'
                            : 'text-slate-600 hover:text-slate-900 dark:text-[#8696A0]'
                        }`}
                      >
                        Forgot Password
                      </button>
                    </>
                  )}
                </div>

                {/* Email Verification Banner if triggered */}
                {pendingVerifyEmail && (
                  <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                    <p className="font-bold">Verification email sent to {pendingVerifyEmail}</p>
                    <p className="mt-0.5 text-[11px]">Open the link in your inbox, then tap refresh to verify.</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={isAnySubmitting}
                        onClick={handleResendVerification}
                        className="rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
                      >
                        Resend Email
                      </button>
                      <button
                        type="button"
                        disabled={refreshingStatus}
                        onClick={handleRefreshVerification}
                        className="rounded-lg border border-amber-400 px-3 py-1.5 text-[11px] font-bold"
                      >
                        {refreshingStatus ? 'Checking...' : "I've Verified"}
                      </button>
                    </div>
                  </div>
                )}

                {/* Alert Messages */}
                {error && (
                  <div
                    role="alert"
                    className="mb-4 space-y-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                    {duplicateEmailHint && (
                      <button
                        type="button"
                        onClick={() => {
                          setEmail(email.trim());
                          switchPortalAndTab('buyer', 'login');
                        }}
                        className="font-bold text-[#00A859] hover:underline"
                      >
                        Sign in with this email instead &rarr;
                      </button>
                    )}
                  </div>
                )}
                {notice && (
                  <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{notice}</span>
                  </div>
                )}

                {/* POST-OAUTH MANDATORY MOBILE NUMBER GATE (ZERO OTP) */}
                {oauthMobileGate ? (
                  <form onSubmit={handleOAuthMobileSubmit} className="space-y-4">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200">
                      <p className="font-bold">Complete Your Mobile Number</p>
                      <p className="mt-0.5 text-[11px]">
                        Enter your Bangladesh mobile number for delivery updates and order coordination.
                      </p>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Mobile Number (Bangladesh +880)*
                        </label>
                        {oauthMobileValidation && (
                          <span
                            className={`text-[11px] font-semibold tabular-nums ${
                              oauthMobileValidation.valid ? 'text-[#00A859]' : 'text-rose-500'
                            }`}
                          >
                            {oauthMobileValidation.valid ? oauthMobileValidation.e164 : 'Invalid format'}
                          </span>
                        )}
                      </div>
                      <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus-within:border-[#00A859] focus-within:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]">
                        <span className="flex items-center gap-1 border-r border-slate-200 bg-slate-100 px-3 text-xs font-bold text-slate-700 dark:border-[#2A3942] dark:bg-[#162127] dark:text-slate-200">
                          <span>BD</span>
                          <span className="text-[#00A859]">+880</span>
                        </span>
                        <input
                          type="tel"
                          required
                          autoComplete="tel"
                          value={oauthMobileInput}
                          onChange={(e) => {
                            setOauthMobileInput(e.target.value);
                            if (error) setError('');
                          }}
                          placeholder="01XXXXXXXXX"
                          className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-xs outline-none"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isAnySubmitting}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#00A859] py-3 text-xs font-extrabold uppercase tracking-wider text-white shadow-sm transition hover:bg-[#008E4B] disabled:opacity-60"
                    >
                      {busy ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Saving Mobile...</span>
                        </>
                      ) : (
                        <>
                          <Phone className="h-4 w-4" />
                          <span>Save &amp; Continue</span>
                        </>
                      )}
                    </button>
                  </form>
                ) : subTab === 'login' ? (
                  /* 1. LOGIN TAB */
                  <form onSubmit={handleLoginSubmit} className="space-y-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Email Address*
                      </label>
                      <div className="relative flex overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus-within:border-[#00A859] focus-within:bg-white dark:border-[#2A3942] dark:bg-[#0B141A] dark:focus-within:border-[#00A859]">
                        <span className="flex items-center pl-3.5 text-slate-400">
                          <Mail className="h-4 w-4" />
                        </span>
                        <input
                          type="email"
                          required
                          autoComplete="username"
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            if (error) setError('');
                          }}
                          placeholder={
                            mode === 'admin'
                              ? 'admin@domain.com'
                              : mode === 'seller'
                                ? 'seller@store.com'
                                : 'you@example.com'
                          }
                          className="min-w-0 flex-1 bg-transparent py-3 pl-2.5 pr-3.5 text-xs outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Password*
                      </label>
                      <div className="relative">
                        <Lock className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (error) setError('');
                          }}
                          placeholder="Enter your password"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-10 text-xs outline-none transition focus:border-[#00A859] focus:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="h-4 w-4 rounded accent-[#00A859]"
                        />
                        <span>Remember me</span>
                      </label>

                      <button
                        type="button"
                        onClick={() => switchPortalAndTab(mode, 'forgot')}
                        className="text-xs font-bold text-[#00A859] hover:underline"
                      >
                        Forgot password?
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={isAnySubmitting}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#00A859] py-3 text-xs font-extrabold uppercase tracking-wider text-white shadow-sm transition-all duration-150 hover:bg-[#008E4B] active:scale-[0.99] disabled:opacity-60"
                    >
                      {busy ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Signing In...</span>
                        </>
                      ) : (
                        <span>
                          {mode === 'admin'
                            ? 'Verify & Open Admin Panel'
                            : mode === 'seller'
                              ? 'Sign In to Seller Center'
                              : 'Sign In'}
                        </span>
                      )}
                    </button>

                    <div className="relative my-3 text-center">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-slate-200 dark:border-[#24323B]" />
                      </div>
                      <span className="relative bg-white px-3 text-[11px] font-semibold text-slate-400 dark:bg-[#111B21]">
                        Or continue with
                      </span>
                    </div>

                    <div className={mode === 'admin' ? 'space-y-2' : 'grid grid-cols-1 gap-2 sm:grid-cols-2'}>
                      <button
                        type="button"
                        disabled={isAnySubmitting}
                        onClick={() => void handleGoogleSignIn(mode === 'admin' ? 'admin' : mode === 'seller' ? 'seller' : 'buyer')}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-60 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-200 dark:hover:bg-[#202C33]"
                      >
                        {googleBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin text-[#00A859]" />
                        ) : (
                          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                            />
                            <path
                              fill="#EA4335"
                              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                            />
                          </svg>
                        )}
                        <span className="truncate">{googleBusy ? 'Connecting...' : 'Google'}</span>
                      </button>

                      {mode !== 'admin' && (
                        <button
                          type="button"
                          disabled={isAnySubmitting}
                          onClick={() => void handleFacebookSignIn(mode === 'seller' ? 'seller' : 'buyer')}
                          className="flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl border border-[#1877F2]/30 bg-[#1877F2] px-3 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#166FE5] disabled:opacity-60"
                        >
                          {facebookBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin text-white" />
                          ) : (
                            <svg className="h-4 w-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                              <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                            </svg>
                          )}
                          <span className="truncate">{facebookBusy ? 'Connecting...' : 'Facebook'}</span>
                        </button>
                      )}
                    </div>

                    {mode === 'buyer' && (
                      <p className="pt-1 text-center text-xs text-slate-500 dark:text-[#8696A0]">
                        New to NEXUS Marketplace?{' '}
                        <button
                          type="button"
                          onClick={() => switchPortalAndTab('buyer', 'signup')}
                          className="font-bold text-[#00A859] hover:underline"
                        >
                          Create Account
                        </button>
                      </p>
                    )}
                  </form>
                ) : subTab === 'signup' && mode === 'buyer' ? (
                  /* 2. BUYER SIGN UP TAB */
                  <form onSubmit={handleBuyerSignup} className="space-y-3.5">

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Full Name*
                      </label>
                      <div className="relative">
                        <User className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          required
                          autoComplete="name"
                          value={buyerName}
                          onChange={(e) => {
                            setBuyerName(e.target.value);
                            if (error) setError('');
                          }}
                          placeholder="First and last name"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3.5 text-xs outline-none transition focus:border-[#00A859] focus:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Mobile Number (Bangladesh +880)*
                        </label>
                        {signupPhoneValidation && (
                          <span
                            className={`text-[11px] font-semibold ${
                              signupPhoneValidation.valid ? 'text-[#00A859]' : 'text-rose-500'
                            }`}
                          >
                            {signupPhoneValidation.valid ? signupPhoneValidation.e164 : 'Invalid format'}
                          </span>
                        )}
                      </div>
                      <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus-within:border-[#00A859] focus-within:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]">
                        <span className="flex items-center gap-1 border-r border-slate-200 bg-slate-100 px-3 text-xs font-bold text-slate-700 dark:border-[#2A3942] dark:bg-[#162127] dark:text-slate-200">
                          <span>BD</span>
                          <span className="text-[#00A859]">+880</span>
                        </span>
                        <input
                          type="tel"
                          required
                          autoComplete="tel"
                          value={buyerPhone}
                          onChange={(e) => {
                            setBuyerPhone(e.target.value);
                            if (error) setError('');
                          }}
                          placeholder="01XXXXXXXXX"
                          className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-xs outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Email Address*
                      </label>
                      <div className="relative">
                        <Mail className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            setDuplicateEmailHint(false);
                            if (error) setError('');
                          }}
                          placeholder="you@example.com"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3.5 text-xs outline-none transition focus:border-[#00A859] focus:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Password*
                        </label>
                        <div className="relative">
                          <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input
                            type={showPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (error) setError('');
                            }}
                            placeholder="Min 6 characters"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-9 text-xs outline-none transition focus:border-[#00A859] focus:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                          >
                            {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Confirm Password*
                        </label>
                        <div className="relative">
                          <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input
                            type={showConfirmPassword ? 'text' : 'password'}
                            required
                            autoComplete="new-password"
                            value={confirmPassword}
                            onChange={(e) => {
                              setConfirmPassword(e.target.value);
                              if (error) setError('');
                            }}
                            placeholder="Repeat password"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-9 text-xs outline-none transition focus:border-[#00A859] focus:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                          >
                            {showConfirmPassword ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {password.length > 0 && (
                      <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-[#24323B] dark:bg-[#0B141A]">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-600 dark:text-slate-300">
                            Password strength
                          </span>
                          <span
                            className={`font-bold ${
                              passwordStrength.score >= 3
                                ? 'text-[#00A859]'
                                : passwordStrength.score === 2
                                  ? 'text-amber-600'
                                  : 'text-rose-500'
                            }`}
                          >
                            {passwordStrength.label}
                          </span>
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                          {[1, 2, 3, 4].map((step) => (
                            <span
                              key={step}
                              className={`h-1.5 rounded-full transition-colors ${
                                passwordStrength.score >= step
                                  ? passwordStrengthColor
                                  : 'bg-slate-200 dark:bg-[#24323B]'
                              }`}
                            />
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5 text-[11px]">
                          <span className={passwordStrength.hasMinLen ? 'text-[#00A859] font-semibold' : 'text-slate-400'}>
                            {passwordStrength.hasMinLen ? '✓' : '·'} 6+ chars
                          </span>
                          <span className={passwordStrength.hasLetter ? 'text-[#00A859] font-semibold' : 'text-slate-400'}>
                            {passwordStrength.hasLetter ? '✓' : '·'} Letter
                          </span>
                          <span className={passwordStrength.hasNumberOrSymbol ? 'text-[#00A859] font-semibold' : 'text-slate-400'}>
                            {passwordStrength.hasNumberOrSymbol ? '✓' : '·'} Number/Symbol
                          </span>
                          {confirmPassword.length > 0 && (
                            <span
                              className={
                                passwordStrength.passwordsMatch
                                  ? 'text-[#00A859] font-semibold'
                                  : 'text-rose-500 font-semibold'
                              }
                            >
                              {passwordStrength.passwordsMatch ? '✓ Passwords match' : 'Passwords do not match'}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Optional Delivery Address Accordion */}
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-[#24323B] dark:bg-[#0B141A]">
                      <button
                        type="button"
                        onClick={() => setShowAddressFields((v) => !v)}
                        className="flex w-full items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200"
                      >
                        <span>Default Delivery Address (Optional)</span>
                        <span className="text-[#00A859]">{showAddressFields ? 'Hide' : 'Add'}</span>
                      </button>
                      {showAddressFields && (
                        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            value={buyerDivision}
                            onChange={(e) => setBuyerDivision(e.target.value)}
                            placeholder="Division / City (e.g. Dhaka)"
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#111B21]"
                          />
                          <input
                            value={buyerArea}
                            onChange={(e) => setBuyerArea(e.target.value)}
                            placeholder="Area / Thana (e.g. Dhanmondi)"
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#111B21]"
                          />
                          <input
                            value={buyerStreet}
                            onChange={(e) => setBuyerStreet(e.target.value)}
                            placeholder="House / Road / Flat Details"
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none focus:border-[#00A859] sm:col-span-2 dark:border-[#2A3942] dark:bg-[#111B21]"
                          />
                        </div>
                      )}
                    </div>

                    {/* Terms & Conditions */}
                    <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-[#24323B] dark:bg-[#0B141A]">
                      <label className="flex cursor-pointer items-start gap-2.5 text-xs">
                        <input
                          type="checkbox"
                          checked={acceptedTerms}
                          onChange={(e) => {
                            setAcceptedTerms(e.target.checked);
                            if (error) setError('');
                          }}
                          className="mt-0.5 h-4 w-4 rounded accent-[#00A859]"
                        />
                        <span className="leading-relaxed text-slate-600 dark:text-slate-300">
                          I accept the{' '}
                          <button
                            type="button"
                            onClick={() => setShowTermsPreview((v) => !v)}
                            className="font-bold text-[#00A859] hover:underline"
                          >
                            NEXUS Marketplace Terms &amp; Privacy Policy
                          </button>
                          .
                        </span>
                      </label>
                      {showTermsPreview && (
                        <p className="border-t border-slate-200 pt-2 text-[11px] leading-relaxed text-slate-500 dark:border-[#24323B] dark:text-[#8696A0]">
                          Your Firebase account stays secured with encrypted credentials. Orders include Buyer Escrow Protection, 7-day eligible returns, and transparent refund processing per Admin policy.
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={isAnySubmitting}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#00A859] py-3 text-xs font-extrabold uppercase tracking-wider text-white shadow-sm transition-all duration-150 hover:bg-[#008E4B] active:scale-[0.99] disabled:opacity-60"
                    >
                      {busy ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Creating Account...</span>
                        </>
                      ) : (
                        <>
                          <Check className="h-4 w-4" />
                          <span>Create Account</span>
                        </>
                      )}
                    </button>

                    <div className="relative my-2 text-center">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-slate-200 dark:border-[#24323B]" />
                      </div>
                      <span className="relative bg-white px-3 text-[11px] font-semibold text-slate-400 dark:bg-[#111B21]">
                        Or sign up with
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        disabled={isAnySubmitting}
                        onClick={() => void handleGoogleSignIn('buyer')}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-60 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-200 dark:hover:bg-[#202C33]"
                      >
                        {googleBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin text-[#00A859]" />
                        ) : (
                          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                            />
                            <path
                              fill="#EA4335"
                              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                            />
                          </svg>
                        )}
                        <span className="truncate">Google</span>
                      </button>

                      <button
                        type="button"
                        disabled={isAnySubmitting}
                        onClick={() => void handleFacebookSignIn('buyer')}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl border border-[#1877F2]/30 bg-[#1877F2] px-3 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#166FE5] disabled:opacity-60"
                      >
                        {facebookBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin text-white" />
                        ) : (
                          <svg className="h-4 w-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                          </svg>
                        )}
                        <span className="truncate">Facebook</span>
                      </button>
                    </div>

                    <p className="pt-1 text-center text-xs text-slate-500 dark:text-[#8696A0]">
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => switchPortalAndTab('buyer', 'login')}
                        className="font-bold text-[#00A859] hover:underline"
                      >
                        Sign In
                      </button>
                    </p>
                  </form>
                ) : subTab === 'signup' && mode === 'seller' ? (
                  /* 3. SELLER REGISTRATION TAB */
                  isSellerRegistrationClosed ? (
                    <div className="space-y-4 py-4 text-center">
                      <ShieldAlert className="mx-auto h-12 w-12 text-amber-500" />
                      <h3 className="text-base font-bold text-slate-800 dark:text-white">
                        Seller Registration is Currently Closed
                      </h3>
                      <p className="mx-auto max-w-sm text-xs leading-relaxed text-slate-600 dark:text-[#8696A0]">
                        New merchant registrations have been temporarily paused by Administration. Existing sellers can log in directly.
                      </p>
                      <button
                        type="button"
                        onClick={() => switchPortalAndTab('seller', 'login')}
                        className="rounded-xl bg-[#00A859] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#008E4B]"
                      >
                        Go to Seller Login
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleSellerSignup} className="space-y-3">
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                        New seller stores start as <strong>Pending Approval</strong>. Admin reviews store applications before products go live.
                      </div>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <input
                          required
                          value={sellerName}
                          onChange={(e) => setSellerName(e.target.value)}
                          placeholder="Owner / Seller Name"
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                        <input
                          required
                          value={storeName}
                          onChange={(e) => setStoreName(e.target.value)}
                          placeholder="Store Name"
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                      </div>
                      {!firebaseUser && (
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <input
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="Business Email"
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type={showPassword ? 'text' : 'password'}
                              required
                              minLength={6}
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder="Password"
                              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                            />
                            <input
                              type={showPassword ? 'text' : 'password'}
                              required
                              minLength={6}
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                              placeholder="Confirm"
                              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                            />
                          </div>
                        </div>
                      )}
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus-within:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]">
                          <span className="flex items-center border-r border-slate-200 bg-slate-100 px-2.5 text-xs font-bold text-slate-600 dark:border-[#2A3942] dark:bg-[#162127] dark:text-slate-300">
                            +880
                          </span>
                          <input
                            required
                            type="tel"
                            value={storePhone}
                            onChange={(e) => setStorePhone(e.target.value)}
                            placeholder="1XXXXXXXXX"
                            className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-xs outline-none"
                          />
                        </div>
                        <select
                          value={storeCategory}
                          onChange={(e) => setStoreCategory(e.target.value)}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                        >
                          {GENERIC_STORE_CATEGORIES.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <input
                          value={storeCity}
                          onChange={(e) => setStoreCity(e.target.value)}
                          placeholder="City"
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                        <input
                          required
                          value={storeAddress}
                          onChange={(e) => setStoreAddress(e.target.value)}
                          placeholder="Full Store Address"
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                      </div>
                      <textarea
                        required
                        rows={2}
                        value={storeDescription}
                        onChange={(e) => setStoreDescription(e.target.value)}
                        placeholder="Business & product details (min 10 chars)"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]"
                      />
                      <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]">
                        <input
                          type="checkbox"
                          checked={acceptedTerms}
                          onChange={(e) => setAcceptedTerms(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded accent-[#00A859]"
                        />
                        <span className="text-slate-600 dark:text-slate-300">
                          I accept the NEXUS Marketplace Seller Terms &amp; Order Fulfillment Policy.
                        </span>
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-[#00A859] dark:border-[#2A3942] dark:text-slate-300">
                        <Upload className="h-3.5 w-3.5 text-[#00A859]" />
                        Attach Business / ID Doc ({sellerDocs.length}/5)
                        <input type="file" accept="image/*,application/pdf" onChange={handleAttachDoc} className="hidden" />
                      </label>
                      <button
                        type="submit"
                        disabled={isAnySubmitting}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#00A859] py-3 text-xs font-extrabold uppercase tracking-wider text-white shadow-sm hover:bg-[#008E4B] disabled:opacity-60"
                      >
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        <span>{busy ? 'Submitting...' : 'Register Seller & Submit Application'}</span>
                      </button>
                    </form>
                  )
                ) : (
                  /* 4. FORGOT PASSWORD TAB */
                  <form onSubmit={handleForgotPassword} className="space-y-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Registered Email Address*
                      </label>
                      <div className="relative">
                        <Mail className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            if (error) setError('');
                          }}
                          placeholder="Enter your registered email"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-3.5 text-xs outline-none transition focus:border-[#00A859] focus:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isAnySubmitting}
                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#00A859] py-3 text-xs font-extrabold uppercase tracking-wider text-white shadow-sm transition hover:bg-[#008E4B] disabled:opacity-60"
                    >
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                      <span>{busy ? 'Sending Reset Link...' : 'Send Password Reset Link'}</span>
                    </button>

                    <div className="pt-1 text-center">
                      <button
                        type="button"
                        onClick={() => switchPortalAndTab(mode, 'login')}
                        className="text-xs font-bold text-[#00A859] hover:underline"
                      >
                        &larr; Back to Sign In
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Mobile Trust Strip & Portal Links */}
              <div className="mx-auto mt-6 max-w-lg space-y-4">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:hidden">
                  {[
                    { icon: BadgeCheck, label: 'Verified Stores' },
                    { icon: ShieldCheck, label: 'Escrow Safe' },
                    { icon: Truck, label: 'Fast Delivery' },
                    { icon: RefreshCw, label: 'Easy Returns' },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={item.label}
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 dark:border-[#24323B] dark:bg-[#111B21] dark:text-slate-200"
                      >
                        <Icon className="h-3.5 w-3.5 text-[#00A859]" />
                        <span>{item.label}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-slate-500 dark:text-[#8696A0]">
                  {mode !== 'buyer' && (
                    <button
                      type="button"
                      onClick={() => switchPortalAndTab('buyer', 'login')}
                      className="inline-flex items-center gap-1 font-semibold transition hover:text-[#00A859]"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" /> Buyer Portal
                    </button>
                  )}
                  {mode !== 'seller' && (
                    <button
                      type="button"
                      onClick={() => switchPortalAndTab('seller', 'login')}
                      className="inline-flex items-center gap-1 font-semibold transition hover:text-[#00A859]"
                    >
                      <Store className="h-3.5 w-3.5" /> Seller Center
                    </button>
                  )}
                  {mode !== 'admin' && (
                    <button
                      type="button"
                      onClick={() => switchPortalAndTab('admin', 'login')}
                      className="inline-flex items-center gap-1 font-semibold transition hover:text-[#00A859]"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" /> Admin Portal
                    </button>
                  )}
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
};
