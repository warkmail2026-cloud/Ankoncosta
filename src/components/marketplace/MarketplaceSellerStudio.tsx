import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  BarChart3,
  Bell,
  Briefcase,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  Clock,
  Crown,
  DollarSign,
  FileText,
  Flag,
  Gift,
  Globe,
  Headphones,
  ImagePlus,
  Link2,
  Loader2,
  MailCheck,
  MailWarning,
  Menu,
  MessageCircle,
  Navigation,
  Package,
  Pencil,
  Percent,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Tag,
  Trash2,
  TrendingUp,
  Truck,
  Upload,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { auth, sendEmailVerificationSmart } from '../../firebase';
import { notifyMarketplaceIdentityChanged } from '../../services/marketplaceIdentityService';
import { SellerPaymentProCard } from './SellerPaymentProCard';
import type { MarketplaceChatProductMeta, Message } from '../../types';
import {
  getPrivateChatId,
  markPrivateMessagesStatus,
  sendChatMessage,
  subscribeLatestMessages,
  subscribePeerPresence,
  subscribePrivateChats,
  subscribeUserChatEntries,
  upsertUserChatPreferences,
  type PeerPresenceDoc,
  type PrivateChatDoc,
  type UserChatEntryDoc,
} from '../../services/chatService';
import type {
  MarketplaceCategory,
  MarketplaceCoupon,
  MarketplaceCurrency,
  MarketplaceDispute,
  MarketplaceLedgerEntry,
  MarketplaceOrderStatus,
  MarketplaceProduct,
  MarketplaceReview,
  MarketplaceSeller,
  MarketplaceSellerApplication,
  MarketplaceSellerEarningsResponse,
  MarketplaceSellerPublicContact,
  MarketplaceSellerWithdrawalRequest,
  MarketplaceSocialLinkItem,
  MarketplaceVariantOption,
  MarketplaceVerificationDoc,
  MarketplaceWithdrawalMethod,
} from '../../types/marketplace';
import {
  calcDiscountPreview,
  categorizeProductWithAi,
  compressMarketplaceImage,
  createSellerCoupon,
  createSellerProduct,
  deleteSellerProduct,
  fetchSellerDashboard,
  fetchSellerEarnings,
  fetchSellerEligibility,
  fetchSellerWithdrawals,
  formatMarketplacePrice,
  replyToStoreReview,
  reportReviewFake,
  requestSellerWithdrawal,
  respondSellerDispute,
  saveSellerSocialProfile,
  type SellerCustomerRow,
  type SellerOrderRow,
  submitSellerApplication,
  updateSellerOrderStatus,
  updateSellerProduct,
  updateSellerSettings,
  updateSellerStore,
  verifySellerContactEmail,
  type AiCategorySuggestionResponse,
} from '../../services/marketplaceService';
import {
  safelyDeleteUnreferencedStorageImages,
  validateAndNormalizeImageUrl,
} from '../../services/marketplaceProductMediaService';
import { ProductImageManager } from './ProductImageManager';
import { MarketplaceOrderTrackerModal } from './MarketplaceOrderTrackerModal';
import { MarketplaceInvoiceModal, type MarketplaceDocumentMode } from './MarketplaceInvoiceModal';
import { DarazVoucherTicket } from './DarazVoucherTicket';
import { SellerReturnsPanel } from './SellerReturnsPanel';
import { SellerCustomerContactCard, SellerOrderQuickContactChips } from './SellerCustomerContactCard';
import { SellerSocialContactBar } from './SellerSocialContactBar';

export type StudioTab =
  | 'overview'
  | 'products'
  | 'orders'
  | 'returns'
  | 'messages'
  | 'account'
  | 'customers'
  | 'reviews'
  | 'coupons'
  | 'wallet'
  | 'disputes'
  | 'store';

export type AccountSubTab = 'store' | 'account' | 'settings';

interface MarketplaceSellerStudioProps {
  categories: MarketplaceCategory[];
  currency: MarketplaceCurrency;
  exchangeRate: number;
  activeTab?: StudioTab;
  activeAccountSubTab?: AccountSubTab;
  showAddProductProp?: boolean;
  onNavigate?: (next: { tab: StudioTab; accountSubTab?: AccountSubTab; showAddProduct?: boolean }) => void;
  onBack: () => void;
  onOpenSubscription?: () => void;
  onOpenLiveHost?: (seller: MarketplaceSeller, sellerProducts: MarketplaceProduct[]) => void;
  onOpenSupport?: () => void;
  onCatalogMutated?: () => void;
  onChatBuyer?: (
    buyerUid: string,
    buyerName: string,
    contextText?: string,
    meta?: {
      orderId?: string;
      groupId?: string;
      product?: MarketplaceChatProductMeta;
    }
  ) => void;
  onToast: (msg: string) => void;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read document file.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

function formatRelativeTime(ms: number): string {
  const diffMin = Math.max(1, Math.floor((Date.now() - ms) / 60_000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} day${diffDay > 1 ? 's' : ''} ago`;
}

export const MarketplaceSellerStudio: React.FC<MarketplaceSellerStudioProps> = ({
  categories,
  currency,
  exchangeRate,
  activeTab: controlledTab,
  activeAccountSubTab: controlledAccountSubTab,
  showAddProductProp,
  onNavigate,
  onBack,
  onOpenSubscription,
  onOpenLiveHost,
  onOpenSupport,
  onCatalogMutated,
  onChatBuyer,
  onToast,
}) => {
  const [loading, setLoading] = useState(true);
  const [isVip, setIsVip] = useState(false);
  const [planId, setPlanId] = useState('free');
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [emailVerified, setEmailVerified] = useState(false);
  const [requireVip, setRequireVip] = useState(true);
  const [requireVerifiedEmail, setRequireVerifiedEmail] = useState(true);
  const [allowResubmit, setAllowResubmit] = useState(true);
  const [seller, setSeller] = useState<MarketplaceSeller | null>(null);
  const [application, setApplication] = useState<MarketplaceSellerApplication | null>(null);
  const [showResubmitForm, setShowResubmitForm] = useState(false);

  // Dashboard data
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [orders, setOrders] = useState<SellerOrderRow[]>([]);
  const [customers, setCustomers] = useState<SellerCustomerRow[]>([]);
  const [reviews, setReviews] = useState<MarketplaceReview[]>([]);
  const [ledger, setLedger] = useState<MarketplaceLedgerEntry[]>([]);
  const [coupons, setCoupons] = useState<MarketplaceCoupon[]>([]);
  const [disputes, setDisputes] = useState<MarketplaceDispute[]>([]);
  const [withdrawals, setWithdrawals] = useState<MarketplaceSellerWithdrawalRequest[]>([]);
  const [earningsData, setEarningsData] = useState<MarketplaceSellerEarningsResponse | null>(null);
  const [commissionFilter, setCommissionFilter] = useState<
    'all' | 'pending' | 'processing' | 'delivered' | 'settlement_pending' | 'completed' | 'refunded'
  >('all');
  const [trackerTarget, setTrackerTarget] = useState<{ orderId: string; groupId: string } | null>(null);
  const [docTarget, setDocTarget] = useState<{ orderId: string; groupId: string; mode: MarketplaceDocumentMode } | null>(null);
  const [dispatchDrafts, setDispatchDrafts] = useState<
    Record<string, { courierName: string; trackingNumber: string; locationName: string; deliveryMethod: string; estDays: string }>
  >({});
  const [analytics, setAnalytics] = useState({
    totalProducts: 0,
    activeProducts: 0,
    totalOrders: 0,
    pendingOrders: 0,
    deliveredOrders: 0,
    grossRevenueBdt: 0,
    totalCommissionBdt: 0,
    netEarningsBdt: 0,
    pendingBalanceBdt: 0,
  });
  const [internalTab, setInternalTab] = useState<StudioTab>('overview');
  const [internalAccountSubTab, setInternalAccountSubTab] = useState<AccountSubTab>('account');
  const [internalShowAddProduct, setInternalShowAddProduct] = useState(false);

  const tab = controlledTab ?? internalTab;
  const accountSubTab = controlledAccountSubTab ?? internalAccountSubTab;
  const showAddProduct = showAddProductProp ?? internalShowAddProduct;

  const setTab = (next: StudioTab, sub?: AccountSubTab, nextAddProduct?: boolean) => {
    if (onNavigate) {
      onNavigate({
        tab: next,
        accountSubTab: sub ?? accountSubTab,
        showAddProduct: nextAddProduct ?? false,
      });
    } else {
      setInternalTab(next);
      if (sub) setInternalAccountSubTab(sub);
      if (typeof nextAddProduct === 'boolean') setInternalShowAddProduct(nextAddProduct);
    }
  };

  const setAccountSubTab = (next: AccountSubTab) => {
    if (onNavigate) {
      onNavigate({ tab: 'account', accountSubTab: next, showAddProduct: false });
    } else {
      setInternalAccountSubTab(next);
    }
  };

  const setShowAddProduct = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(showAddProduct) : next;
    if (onNavigate) {
      onNavigate({ tab: 'products', accountSubTab, showAddProduct: resolved });
    } else {
      setInternalShowAddProduct(resolved);
    }
  };

  // Real-time Seller Chat Inbox state (backed by NEXUS CHAT PRO Firebase chats)
  const [sellerChats, setSellerChats] = useState<PrivateChatDoc[]>([]);
  const [sellerChatEntries, setSellerChatEntries] = useState<Record<string, UserChatEntryDoc>>({});
  const [selectedInboxBuyerUid, setSelectedInboxBuyerUid] = useState<string>('');
  const [selectedBuyerPresence, setSelectedBuyerPresence] = useState<PeerPresenceDoc | null>(null);
  const [quickReplyText, setQuickReplyText] = useState('');
  const [sendingQuickReply, setSendingQuickReply] = useState(false);
  const [inboxMessages, setInboxMessages] = useState<Message[]>([]);
  const [loadingInboxMessages, setLoadingInboxMessages] = useState(false);

  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [perfModalOpen, setPerfModalOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  // Seller Withdrawal modal
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [wdAmount, setWdAmount] = useState('500');
  const [wdMethod, setWdMethod] = useState<MarketplaceWithdrawalMethod>('bkash');
  const [wdAccount, setWdAccount] = useState('');
  const [wdIdemKey, setWdIdemKey] = useState(() => `wd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const [submittingWd, setSubmittingWd] = useState(false);

  // Seller settings drafts
  const [setStoreName, setSetStoreName] = useState('');
  const [setDesc, setSetDesc] = useState('');
  const [setPhone, setSetPhone] = useState('');
  const [setCity, setSetCity] = useState('');
  const [setBkash, setSetBkash] = useState('');
  const [setNagad, setSetNagad] = useState('');
  const [setBank, setSetBank] = useState('');
  const [setDeliveryZones, setSetDeliveryZones] = useState('');
  const [setReturnPolicy, setSetReturnPolicy] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Application form state
  const [appOwnerName, setAppOwnerName] = useState(auth.currentUser?.displayName || '');
  const [appStoreName, setAppStoreName] = useState('');
  const [appCategory, setAppCategory] = useState(categories[0]?.id || 'electronics');
  const [appDesc, setAppDesc] = useState('');
  const [appAddress, setAppAddress] = useState('');
  const [appCity, setAppCity] = useState('Dhaka');
  const [appPhone, setAppPhone] = useState('');
  const [appLogo, setAppLogo] = useState('');
  const [appCover, setAppCover] = useState('');
  const [appDocs, setAppDocs] = useState<Array<Pick<MarketplaceVerificationDoc, 'label' | 'fileName' | 'mimeType' | 'dataOrUrl'>>>([]);
  const [submittingApp, setSubmittingApp] = useState(false);
  const [sendingVerify, setSendingVerify] = useState(false);
  const [refreshingVerify, setRefreshingVerify] = useState(false);

  // Product upload / edit state
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [removedProductImageUrls, setRemovedProductImageUrls] = useState<string[]>([]);
  const [productsError, setProductsError] = useState('');
  const [pName, setPName] = useState('');
  const [pShort, setPShort] = useState('');
  const [pFull, setPFull] = useState('');
  const [pOrig, setPOrig] = useState('2500');
  const [pSell, setPSell] = useState('2000');
  const [pCat, setPCat] = useState(categories[0]?.id || 'auto');
  const [pSubcat, setPSubcat] = useState('');
  const [aiCatBusy, setAiCatBusy] = useState(false);
  const [aiCatHint, setAiCatHint] = useState<AiCategorySuggestionResponse | null>(null);
  const [pBrand, setPBrand] = useState('');
  const [pStock, setPStock] = useState('15');
  const [pWarranty, setPWarranty] = useState('6 months seller warranty');
  const [pDeliveryDays, setPDeliveryDays] = useState('2–5 days');
  const [pVideoUrl, setPVideoUrl] = useState('');
  const [pImages, setPImages] = useState<string[]>([]);
  const [pVariantsText, setPVariantsText] = useState('');
  const [pSpecsText, setPSpecsText] = useState('');
  const [pBuyMoreMin, setPBuyMoreMin] = useState('');
  const [pBuyMorePct, setPBuyMorePct] = useState('');
  const [pGiftEligible, setPGiftEligible] = useState(false);
  const [pContactOverrideEnabled, setPContactOverrideEnabled] = useState(false);
  const [pCoPhone, setPCoPhone] = useState('');
  const [pCoWhatsapp, setPCoWhatsapp] = useState('');
  const [pCoEmail, setPCoEmail] = useState('');
  const [pCoMessenger, setPCoMessenger] = useState('');
  const [pCoFbPage, setPCoFbPage] = useState('');
  const [pCoInstagram, setPCoInstagram] = useState('');
  const [pCoTelegram, setPCoTelegram] = useState('');
  const [pCoWebsite, setPCoWebsite] = useState('');
  const [pCoNexusChat, setPCoNexusChat] = useState(true);
  const [savingProduct, setSavingProduct] = useState(false);

  // Seller Contact & Social Profile Information state
  const [ciSellerName, setCiSellerName] = useState('');
  const [ciStoreName, setCiStoreName] = useState('');
  const [ciEmail, setCiEmail] = useState('');
  const [ciWhatsapp, setCiWhatsapp] = useState('');
  const [ciMessenger, setCiMessenger] = useState('');
  const [ciPhone, setCiPhone] = useState('');
  const [ciAddress, setCiAddress] = useState('');
  const [ciFbPage, setCiFbPage] = useState('');
  const [ciFbProfile, setCiFbProfile] = useState('');
  const [ciInstagram, setCiInstagram] = useState('');
  const [ciTelegram, setCiTelegram] = useState('');
  const [ciYoutube, setCiYoutube] = useState('');
  const [ciWebsite, setCiWebsite] = useState('');
  const [ciExtraLinks, setCiExtraLinks] = useState<MarketplaceSocialLinkItem[]>([]);
  const [ciShowEmail, setCiShowEmail] = useState(true);
  const [ciShowWhatsapp, setCiShowWhatsapp] = useState(true);
  const [ciShowMessenger, setCiShowMessenger] = useState(true);
  const [ciShowPhone, setCiShowPhone] = useState(false);
  const [ciShowAddress, setCiShowAddress] = useState(false);
  const [ciShowFbPage, setCiShowFbPage] = useState(true);
  const [ciShowFbProfile, setCiShowFbProfile] = useState(true);
  const [ciShowInstagram, setCiShowInstagram] = useState(true);
  const [ciShowTelegram, setCiShowTelegram] = useState(true);
  const [ciShowYoutube, setCiShowYoutube] = useState(true);
  const [ciShowWebsite, setCiShowWebsite] = useState(true);
  const [ciShowNexusChat, setCiShowNexusChat] = useState(true);
  const [savingContact, setSavingContact] = useState(false);
  const [verifyingContactEmail, setVerifyingContactEmail] = useState(false);

  // Coupon / Daraz Store Voucher state
  const [cTitle, setCTitle] = useState('');
  const [cCode, setCCode] = useState('');
  const [cType, setCType] = useState<'percent' | 'fixed_bdt'>('percent');
  const [cVal, setCVal] = useState('10');
  const [cMin, setCMin] = useState('500');
  const [cMaxDisc, setCMaxDisc] = useState('');
  const [cDays, setCDays] = useState('14');
  const [cAccent, setCAccent] = useState<'orange' | 'emerald' | 'purple' | 'dark'>('orange');

  // Seller order filters, detail card, reject modal & review reply state
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | 'pending' | 'processing' | 'shipped' | 'completed' | 'cancelled' | 'returned'>('all');
  const [detailOrder, setDetailOrder] = useState<SellerOrderRow | null>(null);
  const [rejectTarget, setRejectTarget] = useState<{ groupId: string; orderId: string; buyerName: string } | null>(null);
  const [rejectReason, setRejectReason] = useState('Out of stock');
  const [rejectNote, setRejectNote] = useState('');
  const [submittingReject, setSubmittingReject] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [savingReplyId, setSavingReplyId] = useState<string | null>(null);
  const [reviewFilterRating, setReviewFilterRating] = useState<'all' | 'low'>('all');
  const [reportingReviewId, setReportingReviewId] = useState<string | null>(null);

  const prefillFromApp = (app: MarketplaceSellerApplication | null) => {
    if (!app) return;
    setAppOwnerName(app.ownerName || auth.currentUser?.displayName || '');
    setAppStoreName(app.storeName || '');
    setAppCategory(app.storeCategory || categories[0]?.id || 'electronics');
    setAppDesc(app.storeDescription || '');
    setAppAddress(app.storeAddress || '');
    setAppCity(app.city || 'Dhaka');
    setAppPhone(app.phone || '');
    setAppLogo(app.logoUrl || '');
    setAppCover(app.coverUrl || '');
    setAppDocs(
      (app.verificationDocs || []).map((d) => ({
        label: d.label,
        fileName: d.fileName,
        mimeType: d.mimeType,
        dataOrUrl: d.dataOrUrl,
      }))
    );
  };

  const syncSettingsDraft = (s: MarketplaceSeller) => {
    setSetStoreName(s.storeName || '');
    setSetDesc(s.description || '');
    setSetPhone(s.phone || '');
    setSetCity(s.city || '');
    setSetBkash(s.payoutBkashNumber || '');
    setSetNagad(s.payoutNagadNumber || '');
    setSetBank(s.payoutBankDetails || '');
    setSetDeliveryZones(s.deliveryZonesText || 'Dhaka Metro, Nationwide Courier');
    setSetReturnPolicy(s.returnPolicySummary || '7-day easy return for damaged or wrong items.');
    if (!wdAccount && s.payoutBkashNumber) setWdAccount(s.payoutBkashNumber);
    const ci = s.contactInfo;
    const pc = s.publicContact;
    setCiSellerName(ci?.sellerName || s.ownerName || '');
    setCiStoreName(ci?.storeName || s.storeName || '');
    setCiEmail(ci?.businessEmail || s.ownerEmail || '');
    setCiWhatsapp(ci?.whatsappNumber || s.phone || '');
    setCiMessenger(ci?.messengerLink || '');
    setCiPhone(ci?.businessPhone || s.phone || '');
    setCiAddress(ci?.storeAddress || '');
    setCiFbPage(ci?.facebookPageUrl || pc?.facebookPageUrl || '');
    setCiFbProfile(ci?.facebookProfileUrl || pc?.facebookProfileUrl || '');
    setCiInstagram(ci?.instagramUrl || pc?.instagramUrl || '');
    setCiTelegram(ci?.telegramUrl || pc?.telegramUrl || '');
    setCiYoutube(ci?.youtubeUrl || pc?.youtubeUrl || '');
    setCiWebsite(ci?.websiteUrl || pc?.websiteUrl || '');
    setCiExtraLinks(Array.isArray(ci?.additionalSocialLinks) ? ci.additionalSocialLinks : Array.isArray(pc?.additionalSocialLinks) ? pc.additionalSocialLinks : []);
    setCiShowEmail(ci?.showEmail ?? true);
    setCiShowWhatsapp(ci?.showWhatsapp ?? true);
    setCiShowMessenger(ci?.showMessenger ?? true);
    setCiShowPhone(ci?.showPhone ?? false);
    setCiShowAddress(ci?.showAddress ?? false);
    setCiShowFbPage(ci?.showFacebookPage ?? true);
    setCiShowFbProfile(ci?.showFacebookProfile ?? true);
    setCiShowInstagram(ci?.showInstagram ?? true);
    setCiShowTelegram(ci?.showTelegram ?? true);
    setCiShowYoutube(ci?.showYoutube ?? true);
    setCiShowWebsite(ci?.showWebsite ?? true);
    setCiShowNexusChat(pc?.nexusChatEnabled ?? true);
  };

  const refreshAll = async (): Promise<MarketplaceProduct[]> => {
    setLoading(true);
    setProductsError('');
    try {
      const elig = await fetchSellerEligibility();
      setIsVip(elig.isVip);
      setPlanId(elig.planId);
      setRegisteredEmail(elig.email || auth.currentUser?.email || '');
      setEmailVerified(Boolean(elig.emailVerified ?? auth.currentUser?.emailVerified));
      setRequireVip(elig.requireVipForSeller === true);
      setRequireVerifiedEmail(elig.requireVerifiedEmailForSeller !== false);
      setAllowResubmit(elig.allowRejectedSellerResubmit !== false);
      setSeller(elig.seller);
      setApplication(elig.application);

      if (elig.application && (elig.application.status === 'INFO_REQUESTED' || elig.application.status === 'REJECTED')) {
        prefillFromApp(elig.application);
      }

      const canLoadDash = Boolean(
        elig.seller && ['approved', 'vip_grace', 'suspended', 'banned', 'deactivated'].includes(elig.seller.status)
      );
      if (canLoadDash) {
        const [dash, wdRes, earnRes] = await Promise.all([
          fetchSellerDashboard(),
          fetchSellerWithdrawals().catch(() => ({ ok: true, withdrawals: [] })),
          fetchSellerEarnings().catch(() => null),
        ]);
        setSeller(dash.seller);
        syncSettingsDraft(dash.seller);
        setApplication(dash.application || elig.application);
        setProducts(dash.products);
        setOrders(dash.orders);
        setCustomers(dash.customers || []);
        setReviews(dash.reviews || []);
        setLedger(earnRes?.ledger?.length ? earnRes.ledger : dash.ledger);
        setCoupons(dash.coupons);
        setDisputes(dash.disputes);
        setAnalytics(dash.analytics);
        setEarningsData(earnRes);
        if (earnRes?.payoutConfig?.enabledMethods?.length) {
          setWdMethod((prev) =>
            earnRes.payoutConfig.enabledMethods.includes(prev) ? prev : earnRes.payoutConfig.enabledMethods[0]
          );
        }
        setWithdrawals(
          earnRes?.withdrawals && earnRes.withdrawals.length >= (wdRes.withdrawals || []).length
            ? earnRes.withdrawals
            : wdRes.withdrawals || []
        );
        return dash.products;
      }
      return [];
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load Seller Center.';
      setProductsError(msg);
      onToast(msg);
      return [];
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live auto-check when seller application is pending/under review so Admin approval
  // immediately unlocks full Seller Studio access with zero manual refresh.
  useEffect(() => {
    const activeSeller = Boolean(seller && (seller.status === 'approved' || seller.status === 'vip_grace'));
    const shouldPoll =
      !activeSeller && (application?.status === 'PENDING' || application?.status === 'INFO_REQUESTED');
    if (!shouldPoll) return;

    let cancelled = false;
    const pollApproval = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      try {
        const elig = await fetchSellerEligibility();
        if (cancelled) return;
        const nowApproved = Boolean(
          elig.seller && (elig.seller.status === 'approved' || elig.seller.status === 'vip_grace')
        );
        if (nowApproved) {
          notifyMarketplaceIdentityChanged();
          onToast('Congratulations! Admin approved your store — full Seller Studio access is now unlocked!');
          await refreshAll();
        } else if (elig.application?.status && elig.application.status !== application?.status) {
          setApplication(elig.application);
          setSeller(elig.seller);
          notifyMarketplaceIdentityChanged();
        }
      } catch {
        // silent background poll
      }
    };

    const timer = window.setInterval(() => {
      void pollApproval();
    }, 6000);
    const onFocus = () => {
      void pollApproval();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seller?.status, application?.status]);

  const handleSendVerifyEmail = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setSendingVerify(true);
    try {
      auth.useDeviceLanguage();
      await sendEmailVerificationSmart(user);
      onToast(`Verification link sent to ${user.email || registeredEmail}. Check Inbox & Spam.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setSendingVerify(false);
    }
  };

  const handleRefreshVerify = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setRefreshingVerify(true);
    try {
      await user.reload();
      await user.getIdToken(true);
      await refreshAll();
      onToast(user.emailVerified ? 'Email verified!' : 'Still unverified — open the email link first.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Refresh failed.');
    } finally {
      setRefreshingVerify(false);
    }
  };

  const handleImageFiles = async (files: FileList | null, target: 'product' | 'logo' | 'cover') => {
    if (!files?.length) return;
    try {
      if (target === 'logo') {
        setAppLogo(await compressMarketplaceImage(files[0], 400, 0.8));
      } else if (target === 'cover') {
        setAppCover(await compressMarketplaceImage(files[0], 1200, 0.78));
      } else {
        const compressed = await Promise.all(
          Array.from(files).slice(0, 6).map((f) => compressMarketplaceImage(f, 900, 0.76))
        );
        setPImages((prev) => [...prev, ...compressed].slice(0, 8));
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Image upload failed.');
    }
  };

  const handleVerificationDocs = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      const next: Array<Pick<MarketplaceVerificationDoc, 'label' | 'fileName' | 'mimeType' | 'dataOrUrl'>> = [];
      for (const file of Array.from(files).slice(0, Math.max(0, 5 - appDocs.length))) {
        const isImg = file.type.startsWith('image/');
        const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        if (!isImg && !isPdf) {
          onToast(`Skipped "${file.name}". Only images (JPG/PNG/WebP) or PDF files are allowed.`);
          continue;
        }
        if (isImg) {
          const dataUrl = await compressMarketplaceImage(file, 1000, 0.78);
          next.push({
            label: appDocs.length + next.length === 0 ? 'ID / Trade License' : `Document ${appDocs.length + next.length + 1}`,
            fileName: file.name,
            mimeType: 'image/webp',
            dataOrUrl: dataUrl,
          });
        } else {
          if (file.size > 600 * 1024) {
            onToast(`PDF "${file.name}" exceeds 600 KB limit.`);
            continue;
          }
          const dataUrl = await fileToDataUrl(file);
          next.push({
            label: appDocs.length + next.length === 0 ? 'Business / ID PDF' : `Document ${appDocs.length + next.length + 1}`,
            fileName: file.name,
            mimeType: 'application/pdf',
            dataOrUrl: dataUrl,
          });
        }
      }
      if (next.length > 0) {
        setAppDocs((prev) => [...prev, ...next].slice(0, 5));
        onToast(`${next.length} verification document(s) attached.`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Document upload failed.');
    }
  };

  const handleSubmitApplication = async () => {
    if (!appOwnerName.trim() || !appPhone.trim() || !appStoreName.trim() || !appDesc.trim() || !appAddress.trim()) {
      onToast('Please complete Owner Name, Phone, Store Name, Description, and Store Address.');
      return;
    }
    setSubmittingApp(true);
    try {
      const res = await submitSellerApplication({
        ownerName: appOwnerName.trim(),
        phone: appPhone.trim(),
        storeName: appStoreName.trim(),
        storeCategory: appCategory || 'electronics',
        storeDescription: appDesc.trim(),
        storeAddress: appAddress.trim(),
        city: appCity.trim(),
        logoUrl: appLogo || undefined,
        coverUrl: appCover || undefined,
        verificationDocs: appDocs,
      });
      setApplication(res.application);
      setShowResubmitForm(false);
      notifyMarketplaceIdentityChanged();
      onToast(`Seller application ${res.application.applicationId} submitted for Admin review.`);
      void refreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Application failed.');
    } finally {
      setSubmittingApp(false);
    }
  };

  const resetProductForm = () => {
    setEditingProductId(null);
    setRemovedProductImageUrls([]);
    setPName('');
    setPBrand('');
    setPCat('auto');
    setPSubcat('');
    setAiCatHint(null);
    setPOrig('2500');
    setPSell('2000');
    setPStock('15');
    setPShort('');
    setPFull('');
    setPWarranty('6 months seller warranty');
    setPDeliveryDays('2–5 days');
    setPVideoUrl('');
    setPImages([]);
    setPVariantsText('');
    setPSpecsText('');
    setPBuyMoreMin('');
    setPBuyMorePct('');
    setPGiftEligible(false);
    setPContactOverrideEnabled(false);
    setPCoPhone('');
    setPCoWhatsapp('');
    setPCoEmail('');
    setPCoMessenger('');
    setPCoFbPage('');
    setPCoInstagram('');
    setPCoTelegram('');
    setPCoWebsite('');
    setPCoNexusChat(true);
  };

  const startEditProduct = (p: MarketplaceProduct) => {
    setEditingProductId(p.id);
    setRemovedProductImageUrls([]);
    setPName(p.name || '');
    setPBrand(p.brand || '');
    setPCat(p.categoryId || 'auto');
    setPSubcat(p.subcategory || '');
    setAiCatHint(null);
    setPOrig(String(p.originalPriceBdt || p.sellingPriceBdt || 0));
    setPSell(String(p.sellingPriceBdt || 0));
    setPStock(String(p.stockQty ?? 0));
    setPShort(p.shortDescription || '');
    setPFull(p.fullDescription || '');
    setPWarranty(p.warrantyInfo || '');
    setPDeliveryDays(p.estimatedDeliveryDays || '2–5 days');
    setPVideoUrl(p.videoUrl || '');
    setPImages(Array.isArray(p.images) ? [...p.images] : []);
    setPVariantsText(
      (p.variants || [])
        .map((v) => `${v.type}:${v.value}`)
        .join(', ')
    );
    setPSpecsText(
      Object.entries(p.specifications || {})
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n')
    );
    const tier = (p.buyMoreTiers || [])[0];
    setPBuyMoreMin(tier ? String(tier.minQty) : '');
    setPBuyMorePct(tier ? String(tier.discountPercent) : '');
    setPGiftEligible(Boolean(p.isGiftEligible));
    const co = p.contactOverride;
    setPContactOverrideEnabled(Boolean(co));
    setPCoPhone(co?.phone || '');
    setPCoWhatsapp(co?.whatsappNumber || '');
    setPCoEmail(co?.email || '');
    setPCoMessenger(co?.messengerLink || '');
    setPCoFbPage(co?.facebookPageUrl || '');
    setPCoInstagram(co?.instagramUrl || '');
    setPCoTelegram(co?.telegramUrl || '');
    setPCoWebsite(co?.websiteUrl || '');
    setPCoNexusChat(co?.nexusChatEnabled !== false);
    setShowAddProduct(true);
  };

  const handleDetectCategoryWithAi = async () => {
    if (aiCatBusy) return;
    if (pName.trim().length < 2) {
      onToast('Enter a product name first so AI can analyze it.');
      return;
    }
    setAiCatBusy(true);
    try {
      const specs: Record<string, string> = {};
      pSpecsText.split('\n').forEach((line) => {
        const idx = line.indexOf(':');
        if (idx > 0) specs[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      });
      const firstDataImg = pImages.find((u) => u.startsWith('data:image/'));
      const res = await categorizeProductWithAi({
        name: pName.trim(),
        shortDescription: pShort.trim(),
        fullDescription: pFull.trim(),
        brand: pBrand.trim(),
        specifications: specs,
        imageDataUrl: firstDataImg,
      });
      setAiCatHint(res);
      if (res.categoryId && res.categoryId !== 'uncategorized') {
        setPCat(res.categoryId);
        setPSubcat(res.subcategory || '');
        onToast(
          res.needsReview
            ? `Suggested ${res.categoryId} (${Math.round(res.confidence * 100)}%) — please confirm.`
            : `AI assigned ${res.categoryId}${res.subcategory ? ` → ${res.subcategory}` : ''} (${Math.round(res.confidence * 100)}%).`
        );
      } else {
        setPCat('uncategorized');
        setPSubcat('');
        onToast('No confident match found — product can be sent to Admin review queue.');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'AI category detection failed.');
    } finally {
      setAiCatBusy(false);
    }
  };

  const handleSaveProduct = async () => {
    if (savingProduct) return;
    const orig = Number(pOrig);
    const sell = Number(pSell);
    if (!pName.trim() || !Number.isFinite(sell) || sell <= 0) {
      onToast('Product name and valid selling price are required.');
      return;
    }
    if (pImages.length === 0) {
      onToast('Please add at least one product image (HTTPS URL, Gallery, or Camera).');
      return;
    }
    let cleanVideoUrl = pVideoUrl.trim();
    if (cleanVideoUrl) {
      const checkVideo = validateAndNormalizeImageUrl(cleanVideoUrl);
      if (!checkVideo.valid) {
        onToast(`Video URL: ${checkVideo.error || 'Must be a valid HTTPS URL.'}`);
        return;
      }
      cleanVideoUrl = checkVideo.url;
    }

    const variants: MarketplaceVariantOption[] = pVariantsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((pair, idx) => {
        const [rawType, rawVal] = pair.split(':');
        const type = ['color', 'size', 'model', 'storage'].includes((rawType || '').trim().toLowerCase())
          ? ((rawType || '').trim().toLowerCase() as MarketplaceVariantOption['type'])
          : 'custom';
        return {
          id: `v_${idx}_${Date.now()}`,
          type,
          label: type,
          value: (rawVal || rawType || '').trim(),
          priceDeltaBdt: 0,
        };
      });
    const specifications: Record<string, string> = {};
    pSpecsText.split('\n').forEach((line) => {
      const idx = line.indexOf(':');
      if (idx > 0) {
        specifications[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
    });

    const buyMoreTiers: Array<{ minQty: number; discountPercent: number }> = [];
    if (Number(pBuyMoreMin) >= 2 && Number(pBuyMorePct) >= 1) {
      buyMoreTiers.push({
        minQty: Math.floor(Number(pBuyMoreMin)),
        discountPercent: Math.min(60, Number(pBuyMorePct)),
      });
    }

    const contactOverridePayload: MarketplaceSellerPublicContact | null = pContactOverrideEnabled
      ? {
          phone: pCoPhone.trim() || undefined,
          whatsappNumber: pCoWhatsapp.trim() || undefined,
          email: pCoEmail.trim() || undefined,
          messengerLink: pCoMessenger.trim() || undefined,
          facebookPageUrl: pCoFbPage.trim() || undefined,
          instagramUrl: pCoInstagram.trim() || undefined,
          telegramUrl: pCoTelegram.trim() || undefined,
          websiteUrl: pCoWebsite.trim() || undefined,
          nexusChatEnabled: pCoNexusChat,
        }
      : null;

    const payload = {
      name: pName.trim(),
      shortDescription: pShort.trim(),
      fullDescription: pFull.trim(),
      originalPriceBdt: orig > 0 ? orig : sell,
      sellingPriceBdt: sell,
      categoryId: pCat,
      subcategory: pSubcat.trim(),
      brand: pBrand.trim(),
      stockQty: Math.max(0, Number(pStock || 0)),
      warrantyInfo: pWarranty.trim(),
      estimatedDeliveryDays: pDeliveryDays.trim(),
      videoUrl: cleanVideoUrl,
      images: pImages,
      variants,
      specifications,
      buyMoreTiers,
      isGiftEligible: pGiftEligible,
      contactOverride: contactOverridePayload,
    };

    const pendingRemovedUrls = [...removedProductImageUrls];
    setSavingProduct(true);
    try {
      const res = editingProductId
        ? await updateSellerProduct(editingProductId, payload)
        : await createSellerProduct(payload);
      const savedStatus = res.product?.status;
      onToast(
        editingProductId
          ? 'Product updated and synced permanently to Firestore!'
          : savedStatus === 'pending_approval'
            ? 'Product submitted for Admin approval.'
            : savedStatus === 'out_of_stock'
              ? 'Product saved as Out of Stock (visible to buyers).'
              : 'Product published live to Marketplace!'
      );
      resetProductForm();
      setShowAddProduct(false);
      const updatedProducts = await refreshAll();
      if (pendingRemovedUrls.length > 0) {
        void safelyDeleteUnreferencedStorageImages(pendingRemovedUrls, updatedProducts);
      }
      onCatalogMutated?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleSaveSellerSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await updateSellerSettings({
        storeName: setStoreName.trim() || undefined,
        description: setDesc.trim(),
        phone: setPhone.trim(),
        city: setCity.trim(),
        payoutBkashNumber: setBkash.trim(),
        payoutNagadNumber: setNagad.trim(),
        payoutBankDetails: setBank.trim(),
        deliveryZonesText: setDeliveryZones.trim(),
        returnPolicySummary: setReturnPolicy.trim(),
      });
      setSeller(res.seller);
      onToast('Store & delivery settings saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveSellerContact = async () => {
    if (savingContact) return;
    setSavingContact(true);
    try {
      const cleanedExtras = ciExtraLinks
        .filter((l) => l.label.trim() && l.url.trim())
        .map((l) => ({ id: l.id, label: l.label.trim(), url: l.url.trim() }));
      const res = await saveSellerSocialProfile({
        sellerName: ciSellerName.trim(),
        storeName: ciStoreName.trim(),
        businessEmail: ciEmail.trim(),
        whatsappNumber: ciWhatsapp.trim(),
        messengerLink: ciMessenger.trim(),
        businessPhone: ciPhone.trim(),
        storeAddress: ciAddress.trim(),
        facebookPageUrl: ciFbPage.trim(),
        facebookProfileUrl: ciFbProfile.trim(),
        instagramUrl: ciInstagram.trim(),
        telegramUrl: ciTelegram.trim(),
        youtubeUrl: ciYoutube.trim(),
        websiteUrl: ciWebsite.trim(),
        additionalSocialLinks: cleanedExtras,
        showEmail: ciShowEmail,
        showWhatsapp: ciShowWhatsapp,
        showMessenger: ciShowMessenger,
        showPhone: ciShowPhone,
        showAddress: ciShowAddress,
        showFacebookPage: ciShowFbPage,
        showFacebookProfile: ciShowFbProfile,
        showInstagram: ciShowInstagram,
        showTelegram: ciShowTelegram,
        showYoutube: ciShowYoutube,
        showWebsite: ciShowWebsite,
        nexusChatEnabled: ciShowNexusChat,
      });
      if (res.seller) {
        setSeller(res.seller);
        syncSettingsDraft(res.seller);
      }
      onToast(
        res.canPublish?.ok
          ? 'Contact & social profile saved! Buyers can now reach you directly from product pages.'
          : 'Contact & social links saved. Verify your email or await Admin verification to publish.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save contact & social profile.');
    } finally {
      setSavingContact(false);
    }
  };

  const handleVerifySellerContactEmail = async () => {
    if (verifyingContactEmail) return;
    setVerifyingContactEmail(true);
    try {
      const res = await verifySellerContactEmail();
      setSeller(res.seller);
      onToast('Business email verified successfully!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Email verification could not be confirmed yet.');
    } finally {
      setVerifyingContactEmail(false);
    }
  };

  const handleRequestWithdrawal = async () => {
    const minWd = Math.max(50, Number(earningsData?.payoutConfig?.minWithdrawalBdt ?? 100));
    const enabledMethods =
      earningsData?.payoutConfig?.enabledMethods && earningsData.payoutConfig.enabledMethods.length > 0
        ? earningsData.payoutConfig.enabledMethods
        : (['bkash', 'nagad', 'rocket', 'bank_transfer'] as MarketplaceWithdrawalMethod[]);
    const available = earningsData?.summary?.availableBalanceBdt ?? seller?.walletBalanceBdt ?? 0;
    const amt = Number(wdAmount || 0);
    if (!enabledMethods.includes(wdMethod)) {
      onToast(`${wdMethod.replace(/_/g, ' ')} withdrawals are currently disabled by Admin.`);
      return;
    }
    if (!Number.isFinite(amt) || amt < minWd || wdAccount.trim().length < 5) {
      onToast(`Minimum withdrawal is ৳${minWd} with a valid account number/details.`);
      return;
    }
    if (amt > available) {
      onToast(`Requested amount (৳${amt}) exceeds your available balance (৳${available}).`);
      return;
    }
    setSubmittingWd(true);
    try {
      await requestSellerWithdrawal({
        amountBdt: amt,
        method: wdMethod,
        accountDetails: wdAccount.trim(),
        idempotencyKey: wdIdemKey,
      });
      onToast(`Withdrawal request of ৳${amt} submitted for Admin payout.`);
      setWdIdemKey(`wd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
      setWithdrawOpen(false);
      void refreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Withdrawal failed.');
    } finally {
      setSubmittingWd(false);
    }
  };

  const currentUid = auth.currentUser?.uid || '';

  useEffect(() => {
    if (!currentUid) return;
    const unsubChats = subscribePrivateChats(currentUid, setSellerChats);
    const unsubEntries = subscribeUserChatEntries(currentUid, setSellerChatEntries);
    return () => {
      unsubChats();
      unsubEntries();
    };
  }, [currentUid]);

  const customerMapByUid = useMemo(() => {
    const map = new Map<string, SellerCustomerRow>();
    customers.forEach((c) => map.set(c.uid, c));
    return map;
  }, [customers]);

  const inboxConversations = useMemo(() => {
    if (!currentUid) return [];
    return sellerChats
      .map((chat) => {
        const peerUid = chat.participantIds.find((p) => p !== currentUid) || '';
        if (!peerUid) return null;
        const entry = sellerChatEntries[chat.id];
        if (entry?.deletedAtMs && entry.deletedAtMs >= (chat.lastMessageAtMs || 0)) return null;
        const customerInfo = customerMapByUid.get(peerUid);
        const buyerName =
          customerInfo?.name ||
          chat.participantNames?.[peerUid] ||
          'NEXUS Buyer';
        const buyerAvatar = chat.participantAvatars?.[peerUid] || undefined;
        const unreadCount = Math.max(0, entry?.unreadCount || 0);
        const isMarketplace = Boolean(
          chat.marketplaceContext?.isMarketplace ||
            chat.lastMessageType === 'product_share' ||
            chat.lastMessageText?.startsWith('Product:') ||
            customerInfo
        );
        return {
          chatId: chat.id,
          buyerUid: peerUid,
          buyerName,
          buyerAvatar,
          lastMessageText: chat.lastMessageText || 'Conversation started',
          lastMessageAtMs: chat.lastMessageAtMs || 0,
          unreadCount,
          isMarketplace,
          marketplaceContext: chat.marketplaceContext || null,
          customerInfo,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => {
        if (a.isMarketplace !== b.isMarketplace) return a.isMarketplace ? -1 : 1;
        return b.lastMessageAtMs - a.lastMessageAtMs;
      });
  }, [sellerChats, sellerChatEntries, customerMapByUid, currentUid]);

  const unreadMessagesCount = useMemo(
    () => inboxConversations.reduce((sum, c) => sum + c.unreadCount, 0),
    [inboxConversations]
  );

  const activeInboxItem = useMemo(() => {
    if (inboxConversations.length === 0) return null;
    return (
      inboxConversations.find((c) => c.buyerUid === selectedInboxBuyerUid) ||
      inboxConversations[0]
    );
  }, [inboxConversations, selectedInboxBuyerUid]);

  useEffect(() => {
    if (tab !== 'messages' || !activeInboxItem?.buyerUid || !currentUid) {
      setSelectedBuyerPresence(null);
      setInboxMessages([]);
      setLoadingInboxMessages(false);
      return;
    }
    let cancelled = false;
    const chatId = getPrivateChatId(currentUid, activeInboxItem.buyerUid);
    const clearedAtMs = sellerChatEntries[chatId]?.clearedAtMs || 0;
    const hasUnread = (sellerChatEntries[chatId]?.unreadCount || 0) > 0;
    setLoadingInboxMessages(true);
    const unsubPresence = subscribePeerPresence(activeInboxItem.buyerUid, (pres) => {
      if (!cancelled) setSelectedBuyerPresence(pres);
    });
    const unsubMsgs = subscribeLatestMessages({
      chatId,
      isGroup: false,
      currentUid,
      clearedAtMs,
      pageSize: 30,
      onData: (res) => {
        if (cancelled) return;
        setInboxMessages(res.messages);
        setLoadingInboxMessages(false);
        if (res.messages.some((m) => !m.isMe && m.status !== 'read')) {
          void markPrivateMessagesStatus({
            chatId,
            currentUid,
            participantIds: [currentUid, activeInboxItem.buyerUid],
            messages: res.messages,
            targetStatus: 'read',
          }).catch(() => {});
        }
        if (hasUnread) {
          void upsertUserChatPreferences(currentUid, chatId, false, {
            unreadCount: 0,
            manualUnread: false,
            lastReadAtMs: Date.now(),
          }).catch(() => {});
        }
      },
    });
    return () => {
      cancelled = true;
      unsubPresence();
      unsubMsgs();
    };
  }, [tab, activeInboxItem?.buyerUid, currentUid]);

  const handleSendQuickReply = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || !currentUid || !activeInboxItem || sendingQuickReply) return;
    setSendingQuickReply(true);
    try {
      const chatId = getPrivateChatId(currentUid, activeInboxItem.buyerUid);
      await sendChatMessage({
        chatId,
        isGroup: false,
        senderUid: currentUid,
        senderName: seller?.storeName || auth.currentUser?.displayName || 'Seller',
        senderAvatarUrl: seller?.logoUrl || '',
        chatName: activeInboxItem.buyerName,
        recipientUid: activeInboxItem.buyerUid,
        participantIds: [currentUid, activeInboxItem.buyerUid],
        text: clean,
        type: 'text',
        marketplaceContext: {
          isMarketplace: true,
          sellerId: seller?.sellerId,
          sellerUid: currentUid,
          storeName: seller?.storeName,
          lastProductId: activeInboxItem.marketplaceContext?.lastProductId,
          lastProductName: activeInboxItem.marketplaceContext?.lastProductName,
          lastProductPriceBdt: activeInboxItem.marketplaceContext?.lastProductPriceBdt,
          lastProductImage: activeInboxItem.marketplaceContext?.lastProductImage,
          lastOrderId: activeInboxItem.marketplaceContext?.lastOrderId,
        },
      });
      setQuickReplyText('');
      await upsertUserChatPreferences(currentUid, chatId, false, {
        unreadCount: 0,
        manualUnread: false,
        lastReadAtMs: Date.now(),
      }).catch(() => {});
      onToast(`Reply sent to ${activeInboxItem.buyerName}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSendingQuickReply(false);
    }
  };

  const discountPreview = calcDiscountPreview(Number(pOrig), Number(pSell));
  const lowStockProducts = useMemo(() => products.filter((p) => p.stockQty <= 5 && p.status === 'active'), [products]);
  const notificationCount =
    analytics.pendingOrders +
    disputes.filter((d) => d.status === 'open').length +
    lowStockProducts.length +
    unreadMessagesCount;

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl p-6">
        <div className="h-64 animate-pulse rounded-3xl bg-slate-200 dark:bg-[#111B21]" />
      </div>
    );
  }

  const isSellerActive = Boolean(seller && (seller.status === 'approved' || seller.status === 'vip_grace'));
  const isSellerSuspended = Boolean(
    seller && (seller.status === 'suspended' || seller.status === 'banned' || seller.status === 'deactivated')
  );
  const emailBlocked = requireVerifiedEmail && !emailVerified;
  const vipBlocked = requireVip && !isVip;

  // ── GATE: Not yet approved (or waiting for review / info / rejected) ─────
  if (!isSellerActive && !isSellerSuspended) {
    const appStatus = application?.status;
    const shouldShowPendingCard = appStatus === 'PENDING' && !showResubmitForm;
    const shouldShowRejectedCard = appStatus === 'REJECTED' && !showResubmitForm;

    return (
      <div className="min-h-full bg-gradient-to-b from-slate-50 via-white to-slate-100 pb-28 dark:from-[#070B14] dark:via-[#0B1120] dark:to-[#070B14]">
        {/* Premium Seller Center Hero */}
        <div className="relative overflow-hidden bg-gradient-to-br from-[#0F172A] via-[#1E1B4B] to-[#312E81] px-4 pb-14 pt-5 text-white shadow-xl sm:px-6">
          <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-[#F85606]/30 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-blue-500/25 blur-3xl" />
          <div className="relative mx-auto max-w-3xl">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
              >
                <ArrowLeft className="h-4 w-4" /> Back to Marketplace
              </button>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10.5px] font-bold text-orange-200 backdrop-blur-sm">
                <Sparkles className="h-3.5 w-3.5 text-[#FF8A3D]" /> Verified Seller Program
              </span>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#F85606] to-[#FF8A3D] text-white shadow-lg shadow-orange-500/35 ring-4 ring-white/15">
                <Store className="h-7 w-7" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <h1 className="font-[var(--font-display)] text-2xl font-black tracking-tight text-white sm:text-3xl">
                  Grow Your Brand on <span className="text-orange-300">NEXUS</span>
                </h1>
                <p className="max-w-xl text-xs leading-relaxed text-indigo-100/90 sm:text-sm">
                  Submit your store request in minutes. Once Admin approves, your full Seller Studio, products, orders, chat, and payout wallet unlock automatically.
                </p>
              </div>
            </div>

            {/* 4 Premium Benefit Chips */}
            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[
                { icon: BadgeCheck, title: 'Verified Badge', sub: 'Instant buyer trust' },
                { icon: Package, title: 'Unlimited Listings', sub: 'Fast product studio' },
                { icon: Wallet, title: 'Secure Payouts', sub: 'bKash, Nagad & Bank' },
                { icon: BarChart3, title: 'Live Analytics', sub: 'Sales & order insights' },
              ].map(({ icon: Icon, title, sub }) => (
                <div
                  key={title}
                  className="rounded-xl border border-white/12 bg-white/10 p-2.5 backdrop-blur-md"
                >
                  <Icon className="h-4 w-4 text-orange-300" />
                  <p className="mt-1.5 text-[11px] font-bold text-white">{title}</p>
                  <p className="text-[10px] text-indigo-200/85">{sub}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="relative z-10 mx-auto -mt-7 max-w-3xl space-y-4 px-4 sm:px-6">
          {shouldShowPendingCard && application && (
            <div className="space-y-4 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xl shadow-slate-900/5 dark:border-[#24323B] dark:bg-[#111B21]">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-purple-600 text-white shadow-md shadow-purple-500/25">
                    <Clock className="h-6 w-6" />
                  </div>
                  <div>
                    <h2 className="font-[var(--font-display)] text-lg font-extrabold text-slate-900 dark:text-white">
                      Seller Request Under Review
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                      Application ID: <strong className="font-mono text-[#F85606]">{application.applicationId}</strong> • Submitted{' '}
                      {new Date(application.submittedAtMs).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[10.5px] font-extrabold uppercase text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  Auto-checking
                </span>
              </div>

              {/* 3-Step Approval Timeline */}
              <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-100 bg-slate-50 p-3.5 text-center text-[11px] dark:border-[#202C33] dark:bg-[#0B141A]">
                <div className="space-y-1">
                  <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 text-xs font-black text-white">
                    ✓
                  </div>
                  <p className="font-bold text-slate-900 dark:text-white">Request Sent</p>
                </div>
                <div className="space-y-1">
                  <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-purple-600 text-xs font-black text-white ring-4 ring-purple-500/15">
                    2
                  </div>
                  <p className="font-bold text-slate-900 dark:text-white">Admin Review</p>
                </div>
                <div className="space-y-1">
                  <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-full bg-slate-200 text-xs font-black text-slate-500 dark:bg-[#202C33]">
                    3
                  </div>
                  <p className="font-bold text-slate-500 dark:text-slate-400">Auto-Unlock</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 rounded-2xl bg-slate-50 p-4 text-xs dark:bg-[#0B141A] sm:grid-cols-2">
                <p><span className="text-slate-500">Store:</span> <strong>{application.storeName}</strong></p>
                <p><span className="text-slate-500">Category:</span> <strong className="capitalize">{application.storeCategory}</strong></p>
                <p><span className="text-slate-500">Owner:</span> <strong>{application.ownerName}</strong></p>
                <p><span className="text-slate-500">Phone:</span> <strong>{application.phone}</strong></p>
                <p className="sm:col-span-2"><span className="text-slate-500">Address:</span> {application.storeAddress}{application.city ? `, ${application.city}` : ''}</p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Leave this screen open — full Seller Studio unlocks automatically the moment Admin approves.
                </p>
                <button
                  type="button"
                  onClick={() => void refreshAll()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#F85606] to-[#FF7A2F] px-4 py-2 text-xs font-extrabold text-white shadow-md shadow-orange-500/20"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Check Status Now
                </button>
              </div>
            </div>
          )}

          {shouldShowRejectedCard && application && (
            <div className="space-y-4 rounded-3xl border border-rose-200 bg-white p-6 shadow-xl dark:border-rose-500/40 dark:bg-[#111B21]">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-500">
                  <XCircle className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="font-[var(--font-display)] text-lg font-bold text-slate-900 dark:text-white">
                    Seller Application Needs Updates
                  </h2>
                  <p className="text-xs text-slate-500">ID: <span className="font-mono">{application.applicationId}</span> • {application.storeName}</p>
                </div>
              </div>
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-300">
                <p className="font-bold">Admin Note:</p>
                <p className="mt-1">{application.rejectionReason || 'Application did not meet verification requirements.'}</p>
              </div>
              {allowResubmit && (
                <button
                  type="button"
                  onClick={() => setShowResubmitForm(true)}
                  className="rounded-xl bg-gradient-to-r from-[#F85606] to-[#FF7A2F] px-5 py-2.5 text-xs font-extrabold text-white shadow-md shadow-orange-500/20"
                >
                  Update Details &amp; Resubmit Request
                </button>
              )}
            </div>
          )}

          {!shouldShowPendingCard && !shouldShowRejectedCard && (
            <div className="space-y-5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xl shadow-slate-900/5 dark:border-[#24323B] dark:bg-[#111B21]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-[#202C33]">
                <div>
                  <h2 className="font-[var(--font-display)] text-lg font-extrabold text-slate-900 dark:text-white">
                    {appStatus === 'INFO_REQUESTED' ? `Update Request (${application?.applicationId})` : 'Submit Seller Account Request'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                    Once approved by Admin, your full seller dashboard &amp; tools unlock automatically.
                  </p>
                </div>
                <span className="rounded-full bg-indigo-50 px-3 py-1 text-[10.5px] font-bold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                  Takes ~2 mins
                </span>
              </div>

              {appStatus === 'INFO_REQUESTED' && application?.infoRequestMessage && (
                <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300">
                  <p className="font-bold">Admin Requested Additional Information:</p>
                  <p className="mt-1">{application.infoRequestMessage}</p>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div className={`rounded-2xl border p-3.5 ${emailVerified ? 'border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-500/5' : 'border-amber-500/40 bg-amber-50/80 dark:bg-amber-500/10'}`}>
                  <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                    {emailVerified ? <MailCheck className="h-4 w-4 text-emerald-600" /> : <MailWarning className="h-4 w-4 text-amber-500" />}
                    Email Verification: {emailVerified ? 'Verified' : 'Unverified'}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                    {registeredEmail || 'No email'} {requireVerifiedEmail ? '(Required by Admin)' : '(Optional)'}
                  </p>
                  {!emailVerified && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <button type="button" disabled={sendingVerify} onClick={() => void handleSendVerifyEmail()} className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-[#0B141A]">
                        {sendingVerify ? 'Sending...' : 'Send Link'}
                      </button>
                      <button type="button" disabled={refreshingVerify} onClick={() => void handleRefreshVerify()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold dark:border-[#2A3942]">
                        <RefreshCw className={`h-3 w-3 ${refreshingVerify ? 'animate-spin' : ''}`} /> Refresh
                      </button>
                    </div>
                  )}
                </div>

                <div className={`rounded-2xl border p-3.5 ${isVip || !requireVip ? 'border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-500/5' : 'border-amber-500/40 bg-amber-50/80 dark:bg-amber-500/10'}`}>
                  <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                    <Crown className={`h-4 w-4 ${isVip ? 'text-emerald-600' : 'text-amber-500'}`} />
                    Plan Status: <span className="uppercase">{planId}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                    {requireVip ? (isVip ? 'Active VIP verified server-side.' : 'Active VIP subscription required.') : 'Open to all verified buyers.'}
                  </p>
                  {vipBlocked && onOpenSubscription && (
                    <button type="button" onClick={onOpenSubscription} className="mt-2 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-[#0B141A]">
                      Upgrade to VIP
                    </button>
                  )}
                </div>
              </div>

              {!emailBlocked && !vipBlocked && (
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Owner Legal Name *</span>
                      <input value={appOwnerName} onChange={(e) => setAppOwnerName(e.target.value)} placeholder="Your full legal name" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 outline-none focus:border-indigo-500 focus:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]" />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Account Email</span>
                      <input value={registeredEmail} readOnly className="w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-slate-500 dark:border-[#2A3942] dark:bg-[#0B141A]/60" />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Business Phone (+880...) *</span>
                      <input value={appPhone} onChange={(e) => setAppPhone(e.target.value)} placeholder="e.g. 017XXXXXXXX" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 outline-none focus:border-indigo-500 focus:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]" />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Store Name *</span>
                      <input value={appStoreName} onChange={(e) => setAppStoreName(e.target.value)} placeholder="e.g. Dhaka Gadget Hub" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 outline-none focus:border-indigo-500 focus:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]" />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Primary Category</span>
                      <select value={appCategory} onChange={(e) => setAppCategory(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 outline-none focus:border-indigo-500 dark:border-[#2A3942] dark:bg-[#0B141A]">
                        {(categories.length ? categories : [{ id: 'electronics', name: 'Electronics' }]).map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">City</span>
                      <input value={appCity} onChange={(e) => setAppCity(e.target.value)} placeholder="e.g. Dhaka" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 outline-none focus:border-indigo-500 focus:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]" />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Full Store / Pickup Address *</span>
                    <input value={appAddress} onChange={(e) => setAppAddress(e.target.value)} placeholder="House, road, area, district" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 outline-none focus:border-indigo-500 focus:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">About Your Store *</span>
                    <textarea value={appDesc} onChange={(e) => setAppDesc(e.target.value)} rows={3} placeholder="Tell Admin about the products you sell, authenticity guarantee, and stock..." className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 outline-none focus:border-indigo-500 focus:bg-white dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  </label>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-indigo-300 bg-indigo-50/40 p-3.5 font-bold text-indigo-700 transition hover:bg-indigo-50 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300">
                      {appLogo ? <img src={appLogo} alt="logo" className="h-9 w-9 rounded-xl object-cover shadow-sm" /> : <ImagePlus className="h-4 w-4" />}
                      <span>{appLogo ? 'Change Store Logo' : 'Upload Store Logo'}</span>
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleImageFiles(e.target.files, 'logo')} />
                    </label>
                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-purple-300 bg-purple-50/40 p-3.5 font-bold text-purple-700 transition hover:bg-purple-50 dark:border-purple-500/30 dark:bg-purple-500/10 dark:text-purple-300">
                      {appCover ? <img src={appCover} alt="cover" className="h-9 w-16 rounded-xl object-cover shadow-sm" /> : <ImagePlus className="h-4 w-4" />}
                      <span>{appCover ? 'Change Cover Banner' : 'Upload Cover Banner'}</span>
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleImageFiles(e.target.files, 'cover')} />
                    </label>
                  </div>

                  <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-[#2A3942] dark:bg-[#0B141A]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">Verification Documents</p>
                        <p className="text-[11px] text-slate-500">NID / Trade License — private, visible only to Admin.</p>
                      </div>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm">
                        <Upload className="h-3.5 w-3.5" /> Add Document
                        <input type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => void handleVerificationDocs(e.target.files)} />
                      </label>
                    </div>
                    {appDocs.map((doc, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#202C33] dark:bg-[#111B21]">
                        <span className="truncate text-[11px] font-semibold">{doc.label} — {doc.fileName}</span>
                        <button type="button" onClick={() => setAppDocs((prev) => prev.filter((_, i) => i !== idx))} className="p-1 text-rose-500">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={submittingApp}
                    onClick={() => void handleSubmitApplication()}
                    className="w-full rounded-2xl bg-gradient-to-r from-[#F85606] via-[#FF6A1F] to-[#7C3AED] px-4 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-orange-500/25 transition hover:opacity-95 disabled:opacity-60"
                  >
                    {submittingApp ? 'Submitting Request...' : 'Submit Seller Account Request'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── APPROVED / SUSPENDED SELLER CENTER & STORE PROFILE ─────────────────────
  const safeSeller = seller!;
  const bottomActive =
    tab === 'overview'
      ? 'overview'
      : tab === 'products'
        ? 'products'
        : tab === 'orders'
          ? 'orders'
          : 'account';

  return (
    <div className="flex min-h-full flex-col bg-[#F4F6F8] pb-24 dark:bg-[#0B141A]">
      {/* ── SCREENSHOT MIDDLE PANEL HEADER (NEXUS Seller Center) vs RIGHT PANEL (Store Profile) ── */}
      {tab === 'account' ? (
        <div className="relative overflow-hidden bg-gradient-to-br from-[#0F172A] via-[#1E1B4B] to-[#312E81] px-4 pb-8 pt-4 text-white shadow-lg sm:px-6">
          <div className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full bg-[#F85606]/25 blur-3xl" />
          <div className="pointer-events-none absolute -right-4 top-6 opacity-15">
            <Crown className="h-32 w-32 text-orange-300" />
          </div>
          <div className="mx-auto max-w-4xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setTab('overview')}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <h1 className="font-[var(--font-display)] text-lg font-extrabold">Store Profile</h1>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}/?store=${encodeURIComponent(safeSeller.sellerId)}`;
                    void navigator.clipboard?.writeText(url).catch(() => {});
                    onToast('Store share link copied!');
                  }}
                  aria-label="Share Store"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
                >
                  <Share2 className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setAccountSubTab('settings')}
                  aria-label="Store Settings"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
                >
                  <Settings className="h-4.5 w-4.5" />
                </button>
              </div>
            </div>

            <div className="mt-5 flex items-center gap-4">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[#25D366] bg-[#061812] text-2xl font-black text-amber-300 shadow-lg">
                {safeSeller.logoUrl ? (
                  <img src={safeSeller.logoUrl} alt={safeSeller.storeName} className="h-full w-full object-cover" />
                ) : (
                  safeSeller.storeName.slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="truncate font-[var(--font-display)] text-xl font-extrabold text-white">
                    {safeSeller.storeName}
                  </h2>
                  {safeSeller.verifiedBadge && <BadgeCheck className="h-5 w-5 shrink-0 text-sky-400" />}
                </div>
                <p className="text-xs text-emerald-100/90">
                  {safeSeller.isOfficialStore ? 'Official NEXUS Mall Store' : 'Premium Seller'}
                </p>
                <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-amber-300 tabular-nums">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                  {(safeSeller.ratingAvg || 4.8).toFixed(1)} ({reviews.length} Reviews)
                </p>
                <div className="mt-1.5">
                  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#25D366] px-2.5 py-0.5 text-[10px] font-black text-[#061812]">
                    <CheckCircle2 className="h-3 w-3" /> {isSellerActive ? 'Verified Seller' : safeSeller.status.toUpperCase()}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <header className="sticky top-0 z-20 bg-gradient-to-r from-[#0F172A] via-[#1E1B4B] to-[#312E81] px-4 py-3 text-white shadow-md sm:px-6">
          <div className="mx-auto flex max-w-5xl items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to Buyer Marketplace"
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              >
                <ArrowLeft className="h-4.5 w-4.5" />
              </button>
              <div>
                <p className="font-[var(--font-display)] text-base font-black tracking-tight text-white">
                  NEXUS <span className="font-semibold text-orange-300">Seller Center</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {onOpenLiveHost && isSellerActive && (
                <button
                  type="button"
                  onClick={() => onOpenLiveHost(safeSeller, products)}
                  className="hidden items-center gap-1.5 whitespace-nowrap rounded-xl bg-rose-600 px-3 py-1.5 text-[11px] font-extrabold text-white shadow hover:bg-rose-700 sm:inline-flex"
                >
                  <Radio className="h-3.5 w-3.5 animate-pulse" /> Go Live
                </button>
              )}
              <button
                type="button"
                onClick={() => setNotifDrawerOpen((v) => !v)}
                aria-label="Seller Notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              >
                <Bell className="h-4.5 w-4.5" />
                {notificationCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white tabular-nums">
                    {notificationCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Quick Menu"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              >
                <Menu className="h-4.5 w-4.5" />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Notification Dropdown Drawer */}
      {notifDrawerOpen && (
        <div className="mx-auto mt-2 w-full max-w-5xl px-3 sm:px-5">
          <div className="rounded-2xl border border-amber-200 bg-white p-4 text-xs shadow-lg dark:border-[#2A3942] dark:bg-[#111B21]">
            <div className="mb-2 flex items-center justify-between">
              <p className="font-extrabold text-slate-900 dark:text-white">Seller Action Alerts</p>
              <button type="button" onClick={() => setNotifDrawerOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setTab('messages');
                  setNotifDrawerOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl bg-emerald-50 px-3 py-2 text-left dark:bg-[#25D366]/10"
              >
                <span>Unread Customer Messages</span>
                <strong className="text-emerald-700 dark:text-[#25D366] tabular-nums">{unreadMessagesCount}</strong>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('orders');
                  setNotifDrawerOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl bg-sky-50 px-3 py-2 text-left dark:bg-sky-500/10"
              >
                <span>Pending / To-Ship Orders</span>
                <strong className="text-sky-700 dark:text-sky-300 tabular-nums">{analytics.pendingOrders}</strong>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('disputes');
                  setNotifDrawerOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl bg-rose-50 px-3 py-2 text-left dark:bg-rose-500/10"
              >
                <span>Open Buyer Disputes</span>
                <strong className="text-rose-600 tabular-nums">{disputes.filter((d) => d.status === 'open').length}</strong>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('products');
                  setNotifDrawerOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl bg-amber-50 px-3 py-2 text-left dark:bg-amber-500/10"
              >
                <span>Low Stock Products (≤ 5 units)</span>
                <strong className="text-amber-700 dark:text-amber-300 tabular-nums">{lowStockProducts.length}</strong>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Menu Drawer */}
      {menuOpen && (
        <div className="mx-auto mt-2 w-full max-w-5xl px-3 sm:px-5">
          <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-xs shadow-lg dark:border-[#2A3942] dark:bg-[#111B21]">
            {(
              [
                { id: 'overview', label: 'Dashboard' },
                { id: 'products', label: `Products (${products.length})` },
                { id: 'orders', label: `Orders (${orders.length})` },
                { id: 'returns', label: 'Returns & Refunds' },
                { id: 'messages', label: `Customer Messages${unreadMessagesCount > 0 ? ` (${unreadMessagesCount})` : ''}` },
                { id: 'customers', label: `Customers (${customers.length})` },
                { id: 'reviews', label: `Reviews (${reviews.length})` },
                { id: 'coupons', label: 'Coupons' },
                { id: 'wallet', label: 'Earnings & Withdrawals' },
                { id: 'disputes', label: `Disputes (${disputes.length})` },
                { id: 'account', label: 'Store Profile & Settings' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setMenuOpen(false);
                }}
                className={`whitespace-nowrap rounded-xl px-3 py-1.5 font-bold ${
                  tab === item.id ? 'bg-[#061812] text-white dark:bg-[#25D366] dark:text-[#061812]' : 'bg-slate-100 text-slate-700 dark:bg-[#0B141A] dark:text-slate-300'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Suspended Warning */}
      {isSellerSuspended && (
        <div className="mx-auto mt-3 w-full max-w-5xl px-3 sm:px-5">
          <div className="flex items-start gap-2.5 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-300">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-bold">Seller Store Currently {safeSeller.status.toUpperCase()}</p>
              <p>{safeSeller.statusReason || 'Suspended by Admin review.'} Historical orders and wallet ledger remain accessible.</p>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="mx-auto w-full max-w-5xl flex-1 space-y-4 px-3 pt-4 sm:px-5">
        {tab === 'overview' && (
          <>
            {/* Elevated White Store Header Card (Matches Screenshot Middle Panel) */}
            <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.04)] dark:border-[#24323B] dark:bg-[#111B21]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[#25D366] bg-[#061812] text-sm font-black text-amber-300 shadow">
                    {safeSeller.logoUrl ? (
                      <img src={safeSeller.logoUrl} alt={safeSeller.storeName} className="h-full w-full object-cover" />
                    ) : (
                      safeSeller.storeName.slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="truncate text-base font-extrabold text-slate-900 dark:text-white">
                        {safeSeller.storeName}
                      </h2>
                      {safeSeller.verifiedBadge && <BadgeCheck className="h-4.5 w-4.5 shrink-0 text-sky-500" />}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#25D366]/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-[#25D366]">
                        <CheckCircle2 className="h-3 w-3" /> Verified Seller
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 tabular-nums">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                        {(safeSeller.ratingAvg || 4.8).toFixed(1)} ({reviews.length} Reviews)
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('account', 'settings')}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:border-[#25D366] dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-200"
                >
                  Edit Store <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </section>

            {/* 2x3 Pastel Metric Grid (Matches Screenshot Middle Panel) */}
            <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[
                {
                  label: 'Total Products',
                  val: String(analytics.totalProducts),
                  icon: Package,
                  cardCls: 'bg-orange-50/90 border-orange-100 dark:bg-orange-500/10 dark:border-orange-500/20',
                  iconCls: 'bg-orange-500 text-white',
                  onClick: () => setTab('products'),
                },
                {
                  label: 'Total Orders',
                  val: String(analytics.totalOrders),
                  icon: ShoppingBag,
                  cardCls: 'bg-sky-50/90 border-sky-100 dark:bg-sky-500/10 dark:border-sky-500/20',
                  iconCls: 'bg-blue-600 text-white',
                  onClick: () => setTab('orders'),
                },
                {
                  label: 'Total Sales',
                  val: formatMarketplacePrice(analytics.grossRevenueBdt, currency, exchangeRate),
                  icon: BarChart3,
                  cardCls: 'bg-emerald-50/90 border-emerald-100 dark:bg-emerald-500/10 dark:border-emerald-500/20',
                  iconCls: 'bg-emerald-600 text-white',
                  onClick: () => setPerfModalOpen(true),
                },
                {
                  label: 'Available Balance',
                  val: formatMarketplacePrice(safeSeller.walletBalanceBdt, currency, exchangeRate),
                  icon: Wallet,
                  cardCls: 'bg-violet-50/90 border-violet-100 dark:bg-violet-500/10 dark:border-violet-500/20',
                  iconCls: 'bg-violet-600 text-white',
                  onClick: () => setTab('wallet'),
                },
                {
                  label: 'Pending Payment',
                  val: formatMarketplacePrice(analytics.pendingBalanceBdt, currency, exchangeRate),
                  icon: Clock,
                  cardCls: 'bg-amber-50/90 border-amber-100 dark:bg-amber-500/10 dark:border-amber-500/20',
                  iconCls: 'bg-orange-500 text-white',
                  onClick: () => setTab('wallet'),
                },
                {
                  label: 'Completed Orders',
                  val: String(analytics.deliveredOrders),
                  icon: CheckCircle2,
                  cardCls: 'bg-green-50/90 border-green-100 dark:bg-green-500/10 dark:border-green-500/20',
                  iconCls: 'bg-emerald-600 text-white',
                  onClick: () => setTab('orders'),
                },
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.label}
                    type="button"
                    onClick={m.onClick}
                    className={`flex flex-col items-start gap-2 rounded-2xl border p-3.5 text-left transition hover:shadow-sm ${m.cardCls}`}
                  >
                    <span className={`flex h-8 w-8 items-center justify-center rounded-xl shadow-sm ${m.iconCls}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{m.label}</p>
                      <p className="mt-0.5 text-base font-black text-slate-900 tabular-nums dark:text-white">
                        {m.val}
                      </p>
                    </div>
                  </button>
                );
              })}
            </section>

            {analytics.pendingOrders > 0 && (
              <button
                type="button"
                onClick={() => {
                  setOrderStatusFilter('pending');
                  setTab('orders');
                }}
                className="flex w-full items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-left shadow-sm transition hover:bg-red-100/80 dark:border-red-500/40 dark:bg-red-500/10"
              >
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-8 min-w-[2rem] items-center justify-center rounded-full bg-red-600 px-2 text-xs font-black text-white shadow-sm tabular-nums animate-pulse">
                    {analytics.pendingOrders}
                  </span>
                  <div>
                    <p className="text-xs font-extrabold text-red-700 dark:text-red-300">
                      {analytics.pendingOrders} New {analytics.pendingOrders === 1 ? 'Order' : 'Orders'} Waiting
                    </p>
                    <p className="text-[11px] text-red-600/80 dark:text-red-200/80">
                      Accept, pack, or reject pending orders right away.
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-red-600 dark:text-red-300" />
              </button>
            )}

            {/* Dark Emerald Seller Performance Banner */}
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-[#061812] via-[#0B2D20] to-[#124B34] px-4 py-3.5 text-white shadow-md">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-300">
                  <Crown className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-emerald-200">Seller Performance</p>
                  <p className="text-sm font-extrabold text-white">
                    {analytics.deliveredOrders >= 5 ? 'Excellent Performance!' : 'Active Verified Store'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPerfModalOpen(true)}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl border border-emerald-400/40 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20"
              >
                <TrendingUp className="h-3.5 w-3.5 text-amber-300" /> View Details <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </section>

            {/* Quick Actions 4-column Grid */}
            <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-[0_1px_4px_rgba(0,0,0,0.04)] dark:border-[#24323B] dark:bg-[#111B21]">
              <h3 className="mb-3 text-[15px] font-extrabold text-slate-900 dark:text-white">Quick Actions</h3>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {[
                  {
                    label: 'My Products',
                    icon: Package,
                    bg: 'bg-orange-100 text-orange-600 dark:bg-orange-500/20',
                    onClick: () => setTab('products'),
                  },
                  {
                    label: 'Add Product',
                    icon: Plus,
                    bg: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20',
                    onClick: () => setTab('products', accountSubTab, true),
                  },
                  {
                    label: 'Manage Orders',
                    icon: FileText,
                    badge: analytics.pendingOrders,
                    badgeColor: 'bg-red-600',
                    bg: 'bg-blue-100 text-blue-600 dark:bg-blue-500/20',
                    onClick: () => setTab('orders'),
                  },
                  {
                    label: 'Customer Messages',
                    icon: MessageCircle,
                    badge: unreadMessagesCount,
                    bg: 'bg-emerald-100 text-emerald-700 dark:bg-[#25D366]/20 dark:text-[#25D366]',
                    onClick: () => setTab('messages'),
                  },
                  {
                    label: 'Sales Reports',
                    icon: BarChart3,
                    bg: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20',
                    onClick: () => setPerfModalOpen(true),
                  },
                  {
                    label: 'Shipping',
                    icon: Truck,
                    bg: 'bg-sky-100 text-sky-600 dark:bg-sky-500/20',
                    onClick: () => setTab('orders'),
                  },
                  {
                    label: 'Reviews',
                    icon: Star,
                    bg: 'bg-amber-100 text-amber-500 dark:bg-amber-500/20',
                    onClick: () => setTab('reviews'),
                  },
                  {
                    label: 'Coupons',
                    icon: Tag,
                    bg: 'bg-rose-100 text-rose-500 dark:bg-rose-500/20',
                    onClick: () => setTab('coupons'),
                  },
                  {
                    label: 'Withdrawals',
                    icon: Wallet,
                    bg: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20',
                    onClick: () => setWithdrawOpen(true),
                  },
                  {
                    label: 'Customers',
                    icon: Users,
                    bg: 'bg-teal-100 text-teal-600 dark:bg-teal-500/20',
                    onClick: () => setTab('customers'),
                  },
                  {
                    label: 'Live Shopping',
                    icon: Radio,
                    bg: 'bg-rose-100 text-rose-600 dark:bg-rose-500/20',
                    onClick: () => {
                      if (onOpenLiveHost) onOpenLiveHost(safeSeller, products);
                      else onToast('Open Live Shopping from main bar.');
                    },
                  },
                  {
                    label: 'Disputes',
                    icon: AlertTriangle,
                    bg: 'bg-yellow-100 text-amber-600 dark:bg-amber-500/20',
                    onClick: () => setTab('disputes'),
                  },
                  {
                    label: 'Store Settings',
                    icon: Settings,
                    bg: 'bg-slate-100 text-slate-700 dark:bg-slate-700/40 dark:text-slate-200',
                    onClick: () => setTab('account', 'settings'),
                  },
                ].map((q) => {
                  const Icon = q.icon;
                  return (
                    <button
                      key={q.label}
                      type="button"
                      onClick={q.onClick}
                      className="relative flex flex-col items-center gap-1.5 rounded-xl bg-slate-50/70 p-2 text-center transition hover:bg-slate-100 dark:bg-[#0B141A] dark:hover:bg-[#1B2730]"
                    >
                      <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${q.bg}`}>
                        <Icon className="h-4.5 w-4.5" />
                      </span>
                      {'badge' in q && typeof q.badge === 'number' && q.badge > 0 && (
                        <span className={`absolute right-1.5 top-1.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full px-1 text-[9px] font-bold text-white tabular-nums ${'badgeColor' in q && q.badgeColor ? q.badgeColor : 'bg-[#F85606]'}`}>
                          {q.badge}
                        </span>
                      )}
                      <span className="text-[10.5px] font-semibold leading-tight text-slate-700 dark:text-slate-200">
                        {q.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Recent Orders Card */}
            <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-[0_1px_4px_rgba(0,0,0,0.04)] dark:border-[#24323B] dark:bg-[#111B21]">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-[15px] font-extrabold text-slate-900 dark:text-white">Recent Orders</h3>
                <button
                  type="button"
                  onClick={() => setTab('orders')}
                  className="inline-flex items-center gap-0.5 text-xs font-bold text-slate-500 hover:text-[#F85606]"
                >
                  See All <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              {orders.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">No store orders received yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#202C33]">
                  {orders.slice(0, 5).map((g) => {
                    const thumb = g.items[0]?.image;
                    const badgeCls =
                      g.status === 'delivered'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                        : ['shipped', 'out_for_delivery'].includes(g.status)
                          ? 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
                          : 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300';
                    return (
                      <button
                        key={g.groupId}
                        type="button"
                        onClick={() => setTab('orders')}
                        className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition hover:bg-slate-50/70 dark:hover:bg-[#18242C]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 dark:bg-[#0B141A]">
                            {thumb ? (
                              <img src={thumb} alt={g.items[0]?.name} className="h-full w-full object-cover" />
                            ) : (
                              <Package className="h-5 w-5 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                                #{g.orderId.slice(-8)}
                              </span>
                              <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold capitalize ${badgeCls}`}>
                                {g.status.replace(/_/g, ' ')}
                              </span>
                              {g.isGift && (
                                <span className="rounded-md bg-pink-100 px-1.5 py-0.5 text-[9px] font-bold text-pink-700">
                                  Gift
                                </span>
                              )}
                            </div>
                            <p className="truncate text-[11px] text-slate-500">
                              {g.items.map((i) => i.name).join(', ')}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-xs font-extrabold text-slate-900 tabular-nums dark:text-white">
                            {formatMarketplacePrice(g.subtotalBdt, currency, exchangeRate)}
                          </p>
                          <p className="text-[10px] text-slate-400">{formatRelativeTime(g.orderCreatedAtMs)}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {/* ── ACCOUNT / STORE PROFILE TAB (Matches Screenshot Right Panel) ─────── */}
        {tab === 'account' && (
          <div className="-mt-4 rounded-t-3xl bg-white p-4 shadow-sm dark:bg-[#111B21]">
            {/* 3 Segmented Underline Sub-Tabs: Store | Account | Settings */}
            <div className="mb-4 grid grid-cols-3 border-b border-slate-100 text-center text-xs font-bold dark:border-[#24323B]">
              {(
                [
                  { id: 'store', label: 'Store' },
                  { id: 'account', label: 'Account' },
                  { id: 'settings', label: 'Settings' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setAccountSubTab(st.id)}
                  className={`border-b-2 pb-3 transition ${
                    accountSubTab === st.id
                      ? 'border-[#F85606] text-slate-900 dark:text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-600'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {accountSubTab === 'store' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5 dark:border-[#24323B] dark:bg-[#0B141A]">
                    <p className="text-slate-500">Active Products</p>
                    <p className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums dark:text-white">
                      {analytics.activeProducts}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5 dark:border-[#24323B] dark:bg-[#0B141A]">
                    <p className="text-slate-500">Followers</p>
                    <p className="mt-1 text-lg font-extrabold text-emerald-700 tabular-nums dark:text-[#25D366]">
                      {safeSeller.followersCount}
                    </p>
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-100 p-4 dark:border-[#24323B]">
                  <p className="font-bold text-slate-900 dark:text-white">Store Bio &amp; Location</p>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">{safeSeller.description || 'Verified seller store on NEXUS Marketplace.'}</p>
                  <p className="mt-2 text-slate-500">
                    City: <strong>{safeSeller.city || 'Dhaka'}</strong> • Phone: <strong>{safeSeller.phone || 'Not set'}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('products')}
                  className="w-full rounded-xl bg-[#061812] py-2.5 font-bold text-white dark:bg-[#25D366] dark:text-[#061812]"
                >
                  Manage Catalog ({products.length} items)
                </button>
              </div>
            )}

            {accountSubTab === 'account' && (
              <div className="space-y-4">
                {/* 2 KPI Cards: Total Sales & Total Orders */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-3.5 dark:border-[#24323B] dark:bg-[#0B141A]">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-600 dark:bg-blue-500/20">
                      <BarChart3 className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500">Total Sales</p>
                      <p className="truncate text-sm font-black text-slate-900 tabular-nums dark:text-white">
                        {formatMarketplacePrice(analytics.grossRevenueBdt, currency, exchangeRate)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-3.5 dark:border-[#24323B] dark:bg-[#0B141A]">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20">
                      <ShoppingBag className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500">Total Orders</p>
                      <p className="truncate text-sm font-black text-slate-900 tabular-nums dark:text-white">
                        {analytics.totalOrders}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Vertical Management Menu */}
                <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-100 dark:divide-[#202C33] dark:border-[#24323B]">
                  {[
                    { label: 'My Products', icon: Package, color: 'text-orange-500', onClick: () => setTab('products') },
                    { label: 'Manage Orders', icon: FileText, color: 'text-orange-500', onClick: () => setTab('orders') },
                    {
                      label: `Customer Messages${unreadMessagesCount > 0 ? ` (${unreadMessagesCount} unread)` : ''}`,
                      icon: MessageCircle,
                      color: 'text-emerald-600',
                      onClick: () => setTab('messages'),
                    },
                    { label: 'Store Promotions & Deals', icon: Percent, color: 'text-amber-500', onClick: () => setTab('coupons') },
                    { label: 'Coupons & Discounts', icon: Tag, color: 'text-rose-500', onClick: () => setTab('coupons') },
                    { label: 'Customer Reviews', icon: Star, color: 'text-amber-500', onClick: () => setTab('reviews') },
                    { label: 'My Earnings', icon: DollarSign, color: 'text-amber-500', onClick: () => setTab('wallet') },
                    { label: 'Withdrawal Requests', icon: Wallet, color: 'text-emerald-600', onClick: () => setWithdrawOpen(true) },
                    { label: 'Transaction History', icon: TrendingUp, color: 'text-emerald-600', onClick: () => setTab('wallet') },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={item.onClick}
                        className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-semibold text-slate-800 transition hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-[#18242C]"
                      >
                        <span className="flex items-center gap-3">
                          <Icon className={`h-4.5 w-4.5 ${item.color}`} />
                          {item.label}
                        </span>
                        <ChevronRight className="h-4 w-4 text-slate-400" />
                      </button>
                    );
                  })}
                </div>

                {/* Settings Shortcut Section */}
                <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-100 dark:divide-[#202C33] dark:border-[#24323B]">
                  {[
                    { label: 'Store Information', icon: Store, color: 'text-orange-500' },
                    { label: 'Business Information', icon: Briefcase, color: 'text-orange-500' },
                    { label: 'Delivery Settings', icon: Truck, color: 'text-amber-500' },
                    { label: 'Return Policy', icon: RotateCcw, color: 'text-rose-500' },
                    { label: 'Notification Settings', icon: Bell, color: 'text-orange-500' },
                    { label: 'Security Settings', icon: ShieldCheck, color: 'text-amber-500' },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => setAccountSubTab('settings')}
                        className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-semibold text-slate-800 transition hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-[#18242C]"
                      >
                        <span className="flex items-center gap-3">
                          <Icon className={`h-4.5 w-4.5 ${item.color}`} />
                          {item.label}
                        </span>
                        <ChevronRight className="h-4 w-4 text-slate-400" />
                      </button>
                    );
                  })}
                </div>

                {/* Bottom Green Support Banner */}
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-500/30 dark:bg-emerald-500/10">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 text-white">
                      <Headphones className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white">Need Help?</p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">Contact Seller Support</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenSupport) onOpenSupport();
                      else onToast('Seller Support ticket channel ready via NEXUS Support.');
                    }}
                    className="whitespace-nowrap rounded-xl bg-[#0D7A3E] px-4 py-2 text-xs font-bold text-white hover:bg-[#096130]"
                  >
                    Contact
                  </button>
                </div>
              </div>
            )}

            {accountSubTab === 'settings' && (
              <div className="space-y-3 text-xs">
                <p className="font-extrabold text-slate-900 dark:text-white">Store &amp; Payout Settings (Real BDT)</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-500">Store Name</span>
                    <input value={setStoreName} onChange={(e) => setSetStoreName(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-500">Phone Number</span>
                    <input value={setPhone} onChange={(e) => setSetPhone(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-500">City</span>
                    <input value={setCity} onChange={(e) => setSetCity(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-500">Payout bKash Number</span>
                    <input value={setBkash} onChange={(e) => setSetBkash(e.target.value)} placeholder="017XXXXXXXX" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-500">Payout Nagad Number</span>
                    <input value={setNagad} onChange={(e) => setSetNagad(e.target.value)} placeholder="018XXXXXXXX" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-500">Bank Account Details</span>
                    <input value={setBank} onChange={(e) => setSetBank(e.target.value)} placeholder="Bank, Branch & A/C No." className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-500">Delivery Zones</span>
                  <input value={setDeliveryZones} onChange={(e) => setSetDeliveryZones(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-500">Return Policy Summary</span>
                  <textarea value={setReturnPolicy} onChange={(e) => setSetReturnPolicy(e.target.value)} rows={2} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-500">Store Bio</span>
                  <textarea value={setDesc} onChange={(e) => setSetDesc(e.target.value)} rows={2} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                </label>
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => void handleSaveSellerSettings()}
                  className="rounded-xl bg-[#0D7A3E] px-5 py-2.5 font-bold text-white disabled:opacity-50"
                >
                  {savingSettings ? 'Saving...' : 'Save Settings'}
                </button>

                {/* Mandatory Seller Contact & Social Media Profile Card */}
                <div className="mt-5 space-y-4 rounded-2xl border border-emerald-500/30 bg-emerald-50/40 p-4 dark:border-emerald-500/20 dark:bg-emerald-950/15">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                        Seller Contact &amp; Social Media Profile
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                        Shown with official icons right below product details so buyers can call, message, or follow your store.
                      </p>
                    </div>
                    <span
                      className={`rounded-lg px-2.5 py-1 text-[10px] font-bold uppercase ${
                        seller?.contactInfo?.verificationStatus === 'verified'
                          ? 'bg-emerald-600 text-white'
                          : seller?.contactInfo?.verificationStatus === 'rejected'
                            ? 'bg-rose-600 text-white'
                            : 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {seller?.contactInfo?.verificationStatus || 'unverified'}
                    </span>
                  </div>

                  {seller?.contactInfo?.verificationStatus === 'rejected' && seller.contactInfo.adminRejectedReason && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300">
                      Admin rejection note: {seller.contactInfo.adminRejectedReason}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-600 dark:text-slate-300">Seller Name *</span>
                      <input value={ciSellerName} onChange={(e) => setCiSellerName(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-600 dark:text-slate-300">Store Name *</span>
                      <input value={ciStoreName} onChange={(e) => setCiStoreName(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-600 dark:text-slate-300">
                        Business Email * {seller?.contactInfo?.businessEmailVerified && <span className="text-emerald-600">(Verified)</span>}
                      </span>
                      <input type="email" value={ciEmail} onChange={(e) => setCiEmail(e.target.value)} placeholder="store@example.com" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-600 dark:text-slate-300">WhatsApp Business Number</span>
                      <input value={ciWhatsapp} onChange={(e) => setCiWhatsapp(e.target.value)} placeholder="+8801XXXXXXXXX" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-600 dark:text-slate-300">Facebook Messenger Link</span>
                      <input value={ciMessenger} onChange={(e) => setCiMessenger(e.target.value)} placeholder="https://m.me/yourpage" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-600 dark:text-slate-300">Business Phone Number</span>
                      <input value={ciPhone} onChange={(e) => setCiPhone(e.target.value)} placeholder="+8801XXXXXXXXX" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                    </label>
                  </div>

                  {/* Social Media Channels */}
                  <div className="space-y-2 rounded-xl border border-slate-200/80 bg-white/80 p-3 dark:border-[#24323B] dark:bg-[#0B141A]/60">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      <Globe className="h-3.5 w-3.5 text-emerald-600" /> Social Media &amp; Store Channels (Optional HTTPS Links)
                    </p>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <label className="space-y-1">
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Facebook Page URL</span>
                        <input value={ciFbPage} onChange={(e) => setCiFbPage(e.target.value)} placeholder="https://facebook.com/yourshop" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Facebook Profile URL</span>
                        <input value={ciFbProfile} onChange={(e) => setCiFbProfile(e.target.value)} placeholder="https://facebook.com/owner.name" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Instagram URL</span>
                        <input value={ciInstagram} onChange={(e) => setCiInstagram(e.target.value)} placeholder="https://instagram.com/yourshop" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Telegram Channel / Handle URL</span>
                        <input value={ciTelegram} onChange={(e) => setCiTelegram(e.target.value)} placeholder="https://t.me/yourshop" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">YouTube Channel URL</span>
                        <input value={ciYoutube} onChange={(e) => setCiYoutube(e.target.value)} placeholder="https://youtube.com/@yourshop" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Official Store Website</span>
                        <input value={ciWebsite} onChange={(e) => setCiWebsite(e.target.value)} placeholder="https://yourstore.com" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                      </label>
                    </div>

                    {/* Additional Custom Social Links */}
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          Custom Links ({ciExtraLinks.length}/4)
                        </span>
                        {ciExtraLinks.length < 4 && (
                          <button
                            type="button"
                            onClick={() =>
                              setCiExtraLinks((prev) => [
                                ...prev,
                                { id: `sl_${Date.now()}_${prev.length}`, label: '', url: '' },
                              ])
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 px-2.5 py-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300"
                          >
                            <Plus className="h-3 w-3" /> Add Custom Link
                          </button>
                        )}
                      </div>
                      {ciExtraLinks.map((lnk, idx) => (
                        <div key={lnk.id || idx} className="flex flex-wrap items-center gap-2">
                          <input
                            value={lnk.label}
                            onChange={(e) =>
                              setCiExtraLinks((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, label: e.target.value } : it))
                              )
                            }
                            placeholder="Label (e.g. TikTok)"
                            className="w-36 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-[#2A3942] dark:bg-[#111B21]"
                          />
                          <input
                            value={lnk.url}
                            onChange={(e) =>
                              setCiExtraLinks((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, url: e.target.value } : it))
                              )
                            }
                            placeholder="https://..."
                            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-[#2A3942] dark:bg-[#111B21]"
                          />
                          <button
                            type="button"
                            onClick={() => setCiExtraLinks((prev) => prev.filter((_, i) => i !== idx))}
                            className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10"
                            title="Remove link"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">Store Address (Optional)</span>
                    <input value={ciAddress} onChange={(e) => setCiAddress(e.target.value)} placeholder="Shop/Road, Area, City" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  </label>

                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Public Visibility on Product Pages</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-2 text-[11px]">
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input type="checkbox" checked={ciShowNexusChat} onChange={(e) => setCiShowNexusChat(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" /> NEXUS Chat
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input type="checkbox" checked={ciShowPhone} onChange={(e) => setCiShowPhone(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" /> Phone
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input type="checkbox" checked={ciShowWhatsapp} onChange={(e) => setCiShowWhatsapp(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" /> WhatsApp
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input type="checkbox" checked={ciShowMessenger} onChange={(e) => setCiShowMessenger(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" /> Messenger
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input type="checkbox" checked={ciShowEmail} onChange={(e) => setCiShowEmail(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" /> Email
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input type="checkbox" checked={ciShowFbPage} onChange={(e) => setCiShowFbPage(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" /> FB Page
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input type="checkbox" checked={ciShowFbProfile} onChange={(e) => setCiShowFbProfile(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" /> FB Profile
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input type="checkbox" checked={ciShowInstagram} onChange={(e) => setCiShowInstagram(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" /> Instagram
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input type="checkbox" checked={ciShowTelegram} onChange={(e) => setCiShowTelegram(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" /> Telegram
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input type="checkbox" checked={ciShowYoutube} onChange={(e) => setCiShowYoutube(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" /> YouTube
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input type="checkbox" checked={ciShowWebsite} onChange={(e) => setCiShowWebsite(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" /> Website
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input type="checkbox" checked={ciShowAddress} onChange={(e) => setCiShowAddress(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" /> Address
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={savingContact}
                      onClick={() => void handleSaveSellerContact()}
                      className="rounded-xl bg-[#0B3E2E] px-4 py-2.5 font-bold text-white disabled:opacity-50"
                    >
                      {savingContact ? 'Saving...' : 'Save Contact & Social Profile'}
                    </button>
                    {!seller?.contactInfo?.businessEmailVerified && (
                      <button
                        type="button"
                        disabled={verifyingContactEmail}
                        onClick={() => void handleVerifySellerContactEmail()}
                        className="rounded-xl border border-emerald-600 px-4 py-2.5 font-bold text-emerald-700 disabled:opacity-50 dark:text-emerald-300"
                      >
                        {verifyingContactEmail ? 'Checking...' : 'Verify Business Email'}
                      </button>
                    )}
                    {(seller?.contactInfo?.changeHistory?.length || 0) > 0 && (
                      <span className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                        {seller!.contactInfo!.changeHistory!.length} logged change{seller!.contactInfo!.changeHistory!.length === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>

                  {/* Live Buyer Preview */}
                  <div className="pt-2">
                    <p className="mb-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
                      Live Product Page Preview
                    </p>
                    <SellerSocialContactBar
                      seller={seller}
                      effectiveContact={{
                        email: ciShowEmail ? ciEmail.trim() || undefined : undefined,
                        emailVerified: seller?.contactInfo?.businessEmailVerified,
                        whatsappNumber: ciShowWhatsapp ? ciWhatsapp.trim() || undefined : undefined,
                        messengerLink: ciShowMessenger ? ciMessenger.trim() || undefined : undefined,
                        phone: ciShowPhone ? ciPhone.trim() || undefined : undefined,
                        storeAddress: ciShowAddress ? ciAddress.trim() || undefined : undefined,
                        facebookPageUrl: ciShowFbPage ? ciFbPage.trim() || undefined : undefined,
                        facebookProfileUrl: ciShowFbProfile ? ciFbProfile.trim() || undefined : undefined,
                        instagramUrl: ciShowInstagram ? ciInstagram.trim() || undefined : undefined,
                        telegramUrl: ciShowTelegram ? ciTelegram.trim() || undefined : undefined,
                        youtubeUrl: ciShowYoutube ? ciYoutube.trim() || undefined : undefined,
                        websiteUrl: ciShowWebsite ? ciWebsite.trim() || undefined : undefined,
                        additionalSocialLinks: ciExtraLinks.filter((l) => l.label.trim() && l.url.trim()),
                        nexusChatEnabled: ciShowNexusChat,
                        verificationStatus: seller?.contactInfo?.verificationStatus,
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── PRODUCTS TAB ───────────────────────────────────────────────────── */}
        {tab === 'products' && (
          <div className="space-y-4">
            {productsError && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                <span>{productsError}</span>
                <button
                  type="button"
                  onClick={() => void refreshAll()}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1 font-bold text-white"
                >
                  <RefreshCw className="h-3 w-3" /> Retry
                </button>
              </div>
            )}

            {!isSellerSuspended && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-500 dark:text-[#8696A0]">
                  {products.length} product{products.length === 1 ? '' : 's'} synced permanently to Firestore
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (showAddProduct) {
                      resetProductForm();
                      setShowAddProduct(false);
                    } else {
                      resetProductForm();
                      setShowAddProduct(true);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A]"
                >
                  {showAddProduct ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  {showAddProduct ? 'Close Form' : 'Add Product'}
                </button>
              </div>
            )}

            {showAddProduct && !isSellerSuspended && (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#24323B] dark:bg-[#111B21]">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {editingProductId ? 'Edit Product Listing' : 'New Product Listing'}
                  </h3>
                  {editingProductId && (
                    <button
                      type="button"
                      onClick={() => {
                        resetProductForm();
                        setShowAddProduct(false);
                      }}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>
                {!editingProductId && (() => {
                  const ci = seller?.contactInfo;
                  const contactReady = Boolean(
                    ci &&
                      ci.sellerName &&
                      ci.storeName &&
                      ci.businessEmail &&
                      ci.verificationStatus !== 'rejected' &&
                      (ci.adminVerified ||
                        ci.businessEmailVerified ||
                        ci.whatsappVerified ||
                        ci.messengerVerified ||
                        ci.phoneVerified)
                  );
                  if (contactReady) return null;
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                      <span>
                        Complete &amp; verify your mandatory Seller Contact Information before publishing products.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddProduct(false);
                          setTab('account');
                          setAccountSubTab('settings');
                        }}
                        className="rounded-lg bg-amber-600 px-3 py-1 font-bold text-white"
                      >
                        Setup Contact
                      </button>
                    </div>
                  );
                })()}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Product Name *" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  <input value={pBrand} onChange={(e) => setPBrand(e.target.value)} placeholder="Brand" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  <div className="flex gap-2">
                    <select
                      value={pCat}
                      onChange={(e) => {
                        setPCat(e.target.value);
                        setPSubcat('');
                      }}
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                    >
                      <option value="auto">Auto-detect Category with AI</option>
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      <option value="uncategorized">Uncategorized (Admin Review)</option>
                    </select>
                    <button
                      type="button"
                      disabled={aiCatBusy}
                      onClick={() => void handleDetectCategoryWithAi()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50"
                    >
                      {aiCatBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                      AI Detect
                    </button>
                  </div>
                  {(() => {
                    const matched = categories.find((c) => c.id === pCat);
                    return (
                      <select
                        value={pSubcat}
                        onChange={(e) => setPSubcat(e.target.value)}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
                      >
                        <option value="">Subcategory (Optional / Auto)</option>
                        {(matched?.subcategories || []).map((sub) => (
                          <option key={sub} value={sub}>{sub}</option>
                        ))}
                      </select>
                    );
                  })()}
                  <input value={pStock} onChange={(e) => setPStock(e.target.value)} type="number" min="0" placeholder="Stock Quantity *" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  <input value={pOrig} onChange={(e) => setPOrig(e.target.value)} type="number" min="0" placeholder="Original Price (BDT)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  <input value={pSell} onChange={(e) => setPSell(e.target.value)} type="number" min="1" placeholder="Selling Price (BDT) *" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                </div>
                {aiCatHint && (
                  <div className={`rounded-xl border px-3 py-2 text-[11px] ${aiCatHint.needsReview ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'}`}>
                    <span className="font-bold">AI Category ({Math.round(aiCatHint.confidence * 100)}% confidence):</span>{' '}
                    {aiCatHint.reason}
                    {aiCatHint.needsReview && ' Please confirm or manually select the best category.'}
                  </div>
                )}
                <p className="text-xs font-semibold text-emerald-700 dark:text-[#25D366] tabular-nums">
                  Auto discount: {discountPreview > 0 ? `${discountPreview}% OFF` : 'No discount'}
                </p>
                <input value={pShort} onChange={(e) => setPShort(e.target.value)} placeholder="Short description" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <textarea value={pFull} onChange={(e) => setPFull(e.target.value)} rows={3} placeholder="Full description" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input value={pVariantsText} onChange={(e) => setPVariantsText(e.target.value)} placeholder="Variants (e.g. color:Black, size:L)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  <input value={pVideoUrl} onChange={(e) => setPVideoUrl(e.target.value)} placeholder="Optional video HTTPS URL" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  <input value={pWarranty} onChange={(e) => setPWarranty(e.target.value)} placeholder="Warranty info" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  <input value={pDeliveryDays} onChange={(e) => setPDeliveryDays(e.target.value)} placeholder="Delivery estimate (e.g. 2-5 days)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  <input value={pBuyMoreMin} onChange={(e) => setPBuyMoreMin(e.target.value)} type="number" min="2" placeholder="Buy More Save More min qty (e.g. 2)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                  <input value={pBuyMorePct} onChange={(e) => setPBuyMorePct(e.target.value)} type="number" min="1" max="50" placeholder="Buy More discount % (e.g. 5)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <input type="checkbox" checked={pGiftEligible} onChange={(e) => setPGiftEligible(e.target.checked)} className="h-4 w-4 accent-[#25D366]" />
                  Feature this product in NEXUS Gift Center
                </label>
                <textarea value={pSpecsText} onChange={(e) => setPSpecsText(e.target.value)} rows={2} placeholder="Specs (one per line, e.g. Battery: 5000mAh)" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#2A3942] dark:bg-[#0B141A]/60">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={pContactOverrideEnabled}
                      onChange={(e) => setPContactOverrideEnabled(e.target.checked)}
                      className="h-4 w-4 accent-[#0D7A3E]"
                    />
                    <Link2 className="h-3.5 w-3.5 text-emerald-600" />
                    Override Shop Contact &amp; Social Links for This Product (Optional)
                  </label>
                  {!pContactOverrideEnabled ? (
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                      Inherits your verified Shop Contact &amp; Social Media settings automatically.
                    </p>
                  ) : (
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input value={pCoPhone} onChange={(e) => setPCoPhone(e.target.value)} placeholder="Direct Phone (+8801...)" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#111B21]" />
                        <input value={pCoWhatsapp} onChange={(e) => setPCoWhatsapp(e.target.value)} placeholder="WhatsApp Number (+8801...)" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#111B21]" />
                        <input value={pCoEmail} onChange={(e) => setPCoEmail(e.target.value)} placeholder="Support Email" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#111B21]" />
                        <input value={pCoMessenger} onChange={(e) => setPCoMessenger(e.target.value)} placeholder="Messenger URL (https://m.me/...)" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#111B21]" />
                        <input value={pCoFbPage} onChange={(e) => setPCoFbPage(e.target.value)} placeholder="Facebook Page URL" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#111B21]" />
                        <input value={pCoInstagram} onChange={(e) => setPCoInstagram(e.target.value)} placeholder="Instagram URL" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#111B21]" />
                        <input value={pCoTelegram} onChange={(e) => setPCoTelegram(e.target.value)} placeholder="Telegram URL (https://t.me/...)" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#111B21]" />
                        <input value={pCoWebsite} onChange={(e) => setPCoWebsite(e.target.value)} placeholder="Product Page Website URL" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#111B21]" />
                      </div>
                      <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        <input type="checkbox" checked={pCoNexusChat} onChange={(e) => setPCoNexusChat(e.target.checked)} className="h-3.5 w-3.5 accent-[#0D7A3E]" />
                        Show NEXUS Direct Chat button on this product
                      </label>
                    </div>
                  )}
                </div>
                <ProductImageManager
                  images={pImages}
                  onChange={setPImages}
                  onTrackRemovedUrl={(url) => setRemovedProductImageUrls((prev) => [...prev, url])}
                  onToast={onToast}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    disabled={savingProduct}
                    type="button"
                    onClick={() => void handleSaveProduct()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-5 py-2.5 text-xs font-bold text-[#0B141A] disabled:opacity-50"
                  >
                    {savingProduct && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {savingProduct
                      ? editingProductId
                        ? 'Saving Changes...'
                        : 'Publishing...'
                      : editingProductId
                        ? 'Save Changes'
                        : 'Publish Product'}
                  </button>
                  {editingProductId && (
                    <button
                      type="button"
                      onClick={() => {
                        resetProductForm();
                        setShowAddProduct(false);
                      }}
                      className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold dark:border-[#2A3942]"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2">
              {products.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-12 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
                  <Package className="mx-auto h-7 w-7 text-slate-300 dark:text-slate-600" />
                  <p className="mt-2 font-semibold text-slate-700 dark:text-slate-200">No products listed yet.</p>
                  <p className="mt-1 text-[11px]">Publish your first product with up to 12 photos or HTTPS image URLs.</p>
                  {!isSellerSuspended && !showAddProduct && (
                    <button
                      type="button"
                      onClick={() => {
                        resetProductForm();
                        setShowAddProduct(true);
                      }}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A]"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add First Product
                    </button>
                  )}
                </div>
              ) : (
                products.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {p.images[0] ? (
                        <img src={p.images[0]} alt={p.name} referrerPolicy="no-referrer" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-[#0B141A]">
                          <ImagePlus className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-bold text-slate-900 dark:text-white">{p.name}</p>
                        <p className="text-slate-500 tabular-nums">
                          {formatMarketplacePrice(p.sellingPriceBdt, currency, exchangeRate)} • Stock: {p.stockQty} • Sold: {p.soldCount} • {p.images.length} photo{p.images.length === 1 ? '' : 's'} • <span className="uppercase">{p.status}</span>
                        </p>
                      </div>
                    </div>
                    {!isSellerSuspended && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEditProduct(p)}
                          aria-label={`Edit ${p.name}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-[#F85606] hover:text-[#F85606] dark:border-[#2A3942] dark:text-slate-200"
                        >
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await deleteSellerProduct(p.id);
                              onToast('Product removed.');
                              const updated = await refreshAll();
                              void safelyDeleteUnreferencedStorageImages(p.images || [], updated);
                              onCatalogMutated?.();
                            } catch (err) {
                              onToast(err instanceof Error ? err.message : 'Unable to delete product.');
                            }
                          }}
                          aria-label={`Delete ${p.name}`}
                          className="rounded-lg p-2 text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ── ORDERS TAB ─────────────────────────────────────────────────────── */}
        {tab === 'orders' && (() => {
          const isPendingSt = (s: string) => ['pending', 'pending_payment', 'payment_verification'].includes(s);
          const isProcSt = (s: string) => ['confirmed', 'processing', 'packaging', 'ready_to_ship', 'pickup_scheduled'].includes(s);
          const isShipSt = (s: string) =>
            [
              'picked_up',
              'shipped',
              'in_transit',
              'arrived_sorting_center',
              'departed_sorting_center',
              'arrived_destination_hub',
              'out_for_delivery',
            ].includes(s);
          const isCompSt = (s: string) => s === 'delivered';
          const isCancSt = (s: string) => ['cancelled', 'rejected', 'failed_delivery'].includes(s);
          const isRetSt = (s: string) =>
            [
              'return_requested',
              'return_approved',
              'return_in_transit',
              'returned',
              'returned_to_seller',
              'refund_pending',
              'refunded',
              'disputed',
            ].includes(s);

          const counts = {
            all: orders.length,
            pending: orders.filter((o) => isPendingSt(o.status)).length,
            processing: orders.filter((o) => isProcSt(o.status)).length,
            shipped: orders.filter((o) => isShipSt(o.status)).length,
            completed: orders.filter((o) => isCompSt(o.status)).length,
            cancelled: orders.filter((o) => isCancSt(o.status)).length,
            returned: orders.filter((o) => isRetSt(o.status)).length,
          };

          const filteredOrders = orders.filter((o) => {
            if (orderStatusFilter === 'all') return true;
            if (orderStatusFilter === 'pending') return isPendingSt(o.status);
            if (orderStatusFilter === 'processing') return isProcSt(o.status);
            if (orderStatusFilter === 'shipped') return isShipSt(o.status);
            if (orderStatusFilter === 'completed') return isCompSt(o.status);
            if (orderStatusFilter === 'cancelled') return isCancSt(o.status);
            if (orderStatusFilter === 'returned') return isRetSt(o.status);
            return true;
          });

          return (
            <div className="space-y-3">
              {/* Orders Header with RED New Orders badge */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-[#24323B] dark:bg-[#111B21]">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">Store Orders</h2>
                  {counts.pending > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-black text-white tabular-nums">
                      <span className="h-1.5 w-1.5 rounded-full bg-white" />
                      {counts.pending} New {counts.pending === 1 ? 'Order' : 'Orders'}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void refreshAll()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-50 dark:border-[#2A3942] dark:text-slate-300"
                >
                  <RefreshCw className="h-3 w-3" /> Refresh
                </button>
              </div>

              {/* Status Filter Tabs */}
              <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'pending', label: 'New / Pending' },
                    { id: 'processing', label: 'Processing' },
                    { id: 'shipped', label: 'Shipped' },
                    { id: 'completed', label: 'Completed' },
                    { id: 'cancelled', label: 'Cancelled' },
                    { id: 'returned', label: 'Returned' },
                  ] as const
                ).map((ft) => {
                  const active = orderStatusFilter === ft.id;
                  const c = counts[ft.id];
                  return (
                    <button
                      key={ft.id}
                      type="button"
                      onClick={() => setOrderStatusFilter(ft.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                        active
                          ? 'border-[#F85606] bg-[#F85606] text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-orange-300 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-300'
                      }`}
                    >
                      <span>{ft.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-black tabular-nums ${
                          active
                            ? 'bg-white/25 text-white'
                            : ft.id === 'pending' && c > 0
                              ? 'bg-red-600 text-white'
                              : 'bg-slate-100 text-slate-600 dark:bg-[#1D2A32] dark:text-slate-300'
                        }`}
                      >
                        {c}
                      </span>
                    </button>
                  );
                })}
              </div>

              {filteredOrders.length === 0 ? (
                <p className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
                  No orders in this category yet.
                </p>
              ) : (
                filteredOrders.map((g) => {
                  const draft = dispatchDrafts[g.groupId] || {
                    courierName: g.courierName || '',
                    trackingNumber: g.trackingNumber || '',
                    locationName: g.latestLocationName || '',
                    deliveryMethod: g.deliveryMethod || 'seller_delivery',
                    estDays: '3',
                  };
                  const setDraft = (patch: Partial<typeof draft>) =>
                    setDispatchDrafts((prev) => ({ ...prev, [g.groupId]: { ...draft, ...patch } }));
                  const isNew = isPendingSt(g.status);
                  return (
                    <div
                      key={g.groupId}
                      className={`space-y-3 rounded-2xl border bg-white p-4 text-xs dark:bg-[#111B21] ${
                        isNew ? 'border-red-300 shadow-[0_0_0_1px_rgba(220,38,38,0.12)] dark:border-red-500/50' : 'border-slate-200 dark:border-[#24323B]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {g.buyerAvatar ? (
                            <img src={g.buyerAvatar} alt={g.buyerName} className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-slate-200 dark:ring-[#2A3942]" />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600/15 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                              {(g.buyerName || 'C').slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isNew && (
                                <span className="rounded bg-red-600 px-1.5 py-0.5 text-[9.5px] font-black uppercase text-white">
                                  New
                                </span>
                              )}
                              <span className="font-mono font-bold text-slate-900 dark:text-white">{g.groupId}</span>
                              <span className="text-slate-500">Order: {g.orderId}</span>
                              <span className="text-[11px] text-slate-400">
                                · {new Date(g.orderCreatedAtMs || g.updatedAtMs).toLocaleString()}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300">
                              Buyer: <strong className="text-slate-900 dark:text-white">{g.buyerName}</strong> ·{' '}
                              {[g.shippingAddress.area, g.shippingAddress.upazilaThana, g.shippingAddress.district, g.shippingAddress.division].filter(Boolean).join(', ')}
                            </p>
                          </div>
                          {g.isGift && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-pink-100 px-2 py-0.5 text-[10px] font-bold text-pink-700 dark:bg-pink-500/20 dark:text-pink-300">
                              <Gift className="h-3 w-3" /> Gift Order · Recipient: {g.giftDetails?.recipientName || 'Recipient'} ({g.giftDetails?.recipientPhoneMasked || 'Protected'})
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="mr-1 font-bold text-emerald-700 dark:text-[#25D366] tabular-nums">
                            Net: {formatMarketplacePrice(g.sellerNetEarningsBdt, currency, exchangeRate)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setDetailOrder(g)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0B3E2E] px-2.5 py-1 text-[10px] font-bold text-white hover:bg-[#06281E]"
                          >
                            <Users className="h-3 w-3 text-[#25D366]" /> Order &amp; Contact
                          </button>
                          <button type="button" onClick={() => setTrackerTarget({ orderId: g.orderId, groupId: g.groupId })} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold dark:border-[#2A3942]">
                            <Navigation className="h-3 w-3" /> Track
                          </button>
                          <button type="button" onClick={() => setDocTarget({ orderId: g.orderId, groupId: g.groupId, mode: 'invoice' })} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold dark:border-[#2A3942]">
                            <FileText className="h-3 w-3" /> Invoice
                          </button>
                          <button type="button" onClick={() => setDocTarget({ orderId: g.orderId, groupId: g.groupId, mode: 'packing_slip' })} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold dark:border-[#2A3942]">
                            Slip
                          </button>
                          <button type="button" onClick={() => setDocTarget({ orderId: g.orderId, groupId: g.groupId, mode: 'shipping_label' })} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold dark:border-[#2A3942]">
                            <Tag className="h-3 w-3" /> Label
                          </button>
                        </div>
                      </div>
                      <SellerOrderQuickContactChips
                        order={g}
                        sellerId={safeSeller.sellerId}
                        sellerOwnerUid={safeSeller.ownerUid}
                        sellerStoreName={safeSeller.storeName}
                        onChatBuyer={onChatBuyer}
                      />
                      <p className="text-slate-600 dark:text-slate-300">
                        {g.items.map((i) => {
                          const vars = Object.entries(i.selectedVariants || {}).map(([k, v]) => `${k}: ${v}`).join(', ');
                          return `${i.name}${vars ? ` (${vars})` : ''} ×${i.quantity}`;
                        }).join(' • ')} •{' '}
                        <strong className="uppercase">{g.paymentMethod === 'cod' ? 'COD' : g.paymentMethod}</strong> ({g.paymentStatus.replace(/_/g, ' ')}) • Status:{' '}
                        <strong className={`uppercase ${isCancSt(g.status) ? 'text-red-600 dark:text-red-300' : 'text-emerald-700 dark:text-[#25D366]'}`}>
                          {g.status.replace(/_/g, ' ')}
                        </strong>
                      </p>
                      {(g.cancelReason || g.sellerRejectedReason) && (
                        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                          <strong>Reason:</strong> {g.sellerRejectedReason || g.cancelReason}
                        </p>
                      )}
                      {g.giftDetails?.giftMessage && (
                        <p className="rounded-xl bg-pink-50 px-3 py-1.5 text-[11px] text-pink-800 dark:bg-pink-500/10 dark:text-pink-200">
                          Gift Note ({g.giftDetails.giftWrapping ? 'Include Gift Wrap' : 'Standard Wrap'}): &ldquo;{g.giftDetails.giftMessage}&rdquo;
                        </p>
                      )}

                      <div className="grid grid-cols-1 gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-4 dark:bg-[#0B141A]">
                        <input value={draft.courierName} onChange={(e) => setDraft({ courierName: e.target.value })} placeholder="Courier (Pathao, Steadfast...)" className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]" />
                        <input value={draft.trackingNumber} onChange={(e) => setDraft({ trackingNumber: e.target.value })} placeholder="Tracking number" className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]" />
                        <input value={draft.locationName} onChange={(e) => setDraft({ locationName: e.target.value })} placeholder="Scan hub / location" className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]" />
                        <select value={draft.deliveryMethod} onChange={(e) => setDraft({ deliveryMethod: e.target.value })} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]">
                          <option value="seller_delivery">Seller Delivery</option>
                          <option value="nexus_delivery">NEXUS Delivery</option>
                        </select>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {(['confirmed', 'processing', 'packaging', 'ready_to_ship', 'pickup_scheduled', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'] as MarketplaceOrderStatus[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={async () => {
                              if (st === 'cancelled') {
                                setRejectReason('Out of stock');
                                setRejectNote('');
                                setRejectTarget({ groupId: g.groupId, orderId: g.orderId, buyerName: g.buyerName });
                                return;
                              }
                              try {
                                await updateSellerOrderStatus(g.groupId, {
                                  status: st,
                                  courierName: draft.courierName || undefined,
                                  trackingNumber: draft.trackingNumber || undefined,
                                  locationName: draft.locationName || undefined,
                                  deliveryMethod: draft.deliveryMethod,
                                  estimatedDeliveryMs: st === 'shipped' ? Date.now() + Math.max(1, Number(draft.estDays || 3)) * 86400_000 : undefined,
                                });
                                onToast(`Package updated to ${st.replace(/_/g, ' ')}.`);
                                void refreshAll();
                              } catch (err) {
                                onToast(err instanceof Error ? err.message : 'Unable to update status.');
                              }
                            }}
                            className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold capitalize ${
                              g.status === st
                                ? 'border-[#25D366] bg-[#25D366] text-[#0B141A]'
                                : st === 'cancelled'
                                  ? 'border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-500/40 dark:text-rose-300'
                                  : 'border-slate-200 hover:border-[#F85606] dark:border-[#2A3942]'
                            }`}
                          >
                            {st === 'confirmed' ? 'Accept' : st === 'cancelled' ? 'Reject' : st.replace(/_/g, ' ')}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          );
        })()}

        {/* ── SELLER CHAT INBOX (CUSTOMER MESSAGES) ──────────────────────────── */}
        {tab === 'messages' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]">
              <div>
                <h2 className="font-[var(--font-display)] text-base font-extrabold text-slate-900 dark:text-white">
                  Seller Chat Inbox
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                  <strong className="text-emerald-700 dark:text-[#25D366] tabular-nums">
                    {unreadMessagesCount}
                  </strong>{' '}
                  unread · {inboxConversations.length} conversation(s) synced live with NEXUS Messenger
                </p>
              </div>
              {onChatBuyer && activeInboxItem && (
                <button
                  type="button"
                  onClick={() =>
                    onChatBuyer(
                      activeInboxItem.buyerUid,
                      activeInboxItem.buyerName,
                      activeInboxItem.marketplaceContext?.lastProductName ||
                        activeInboxItem.marketplaceContext?.lastOrderId ||
                        `Store Inquiry — ${safeSeller.storeName}`,
                      {
                        orderId: activeInboxItem.marketplaceContext?.lastOrderId,
                        product: activeInboxItem.marketplaceContext?.lastProductId
                          ? {
                              productId: activeInboxItem.marketplaceContext.lastProductId,
                              name: activeInboxItem.marketplaceContext.lastProductName || 'Product',
                              priceBdt: activeInboxItem.marketplaceContext.lastProductPriceBdt || 0,
                              image: activeInboxItem.marketplaceContext.lastProductImage,
                              sellerId: safeSeller.sellerId,
                              sellerUid: safeSeller.ownerUid,
                              storeName: safeSeller.storeName,
                            }
                          : undefined,
                      }
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#061812] shadow-sm hover:bg-[#1EC058]"
                >
                  <MessageCircle className="h-4 w-4" /> Open Full Chat
                </button>
              )}
            </div>

            {inboxConversations.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white py-14 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
                No customer inquiries yet. Buyers can tap &ldquo;Chat Seller&rdquo; on your products or store page to message you here.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                {/* Recent Conversations List */}
                <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-[#202C33] dark:border-[#24323B] dark:bg-[#111B21] lg:col-span-5">
                  <div className="bg-slate-50 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-[#0B141A] dark:text-[#8696A0]">
                    Recent Conversations
                  </div>
                  <div className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto dark:divide-[#202C33]">
                    {inboxConversations.map((conv) => {
                      const selected = activeInboxItem?.buyerUid === conv.buyerUid;
                      return (
                        <button
                          key={conv.chatId}
                          type="button"
                          onClick={() => setSelectedInboxBuyerUid(conv.buyerUid)}
                          className={`flex w-full items-center gap-3 px-4 py-3 text-left transition ${
                            selected
                              ? 'bg-emerald-50/70 dark:bg-[#1F2C33]'
                              : 'hover:bg-slate-50 dark:hover:bg-[#18242C]'
                          }`}
                        >
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-500/15 text-xs font-extrabold text-emerald-700 dark:text-[#25D366]">
                            {conv.buyerAvatar ? (
                              <img
                                src={conv.buyerAvatar}
                                alt={conv.buyerName}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              conv.buyerName.slice(0, 2).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                                {conv.buyerName}
                              </span>
                              <span className="shrink-0 text-[10px] text-slate-400 tabular-nums">
                                {conv.lastMessageAtMs ? formatRelativeTime(conv.lastMessageAtMs) : ''}
                              </span>
                            </div>
                            {conv.marketplaceContext?.lastProductName && (
                              <p className="truncate text-[10px] font-semibold text-[#F85606]">
                                {conv.marketplaceContext.lastProductName}
                              </p>
                            )}
                            <div className="mt-0.5 flex items-center justify-between gap-2">
                              <p className="truncate text-[11px] text-slate-500 dark:text-[#8696A0]">
                                {conv.lastMessageText}
                              </p>
                              {conv.unreadCount > 0 && (
                                <span className="flex h-4 min-w-[1rem] shrink-0 items-center justify-center rounded-full bg-[#F85606] px-1 text-[9px] font-bold text-white tabular-nums">
                                  {conv.unreadCount}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Buyer Profile, Related Product & Quick Reply */}
                {activeInboxItem && (
                  <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21] lg:col-span-7">
                    {/* Buyer Profile Summary (Strict Privacy: No private phone or email shown) */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-[#202C33]">
                      <div className="flex items-center gap-3">
                        <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-500/15 text-sm font-extrabold text-emerald-700 dark:text-[#25D366]">
                          {activeInboxItem.buyerAvatar ? (
                            <img
                              src={activeInboxItem.buyerAvatar}
                              alt={activeInboxItem.buyerName}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            activeInboxItem.buyerName.slice(0, 2).toUpperCase()
                          )}
                          {selectedBuyerPresence?.online && (
                            <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-[#25D366] dark:border-[#111B21]" />
                          )}
                        </div>
                        <div>
                          <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                            {activeInboxItem.buyerName}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                            {selectedBuyerPresence?.online
                              ? 'Online'
                              : selectedBuyerPresence?.lastSeenText || 'Offline'}{' '}
                            {activeInboxItem.customerInfo
                              ? `· ${activeInboxItem.customerInfo.ordersCount} store order(s) · ${formatMarketplacePrice(activeInboxItem.customerInfo.totalSpentBdt, currency, exchangeRate)} spent`
                              : '· Prospective Buyer'}
                          </p>
                        </div>
                      </div>
                      {onChatBuyer && (
                        <button
                          type="button"
                          onClick={() =>
                            onChatBuyer(
                              activeInboxItem.buyerUid,
                              activeInboxItem.buyerName,
                              activeInboxItem.marketplaceContext?.lastProductName ||
                                activeInboxItem.marketplaceContext?.lastOrderId,
                              {
                                orderId: activeInboxItem.marketplaceContext?.lastOrderId,
                                product: activeInboxItem.marketplaceContext?.lastProductId
                                  ? {
                                      productId: activeInboxItem.marketplaceContext.lastProductId,
                                      name: activeInboxItem.marketplaceContext.lastProductName || 'Product',
                                      priceBdt: activeInboxItem.marketplaceContext.lastProductPriceBdt || 0,
                                      image: activeInboxItem.marketplaceContext.lastProductImage,
                                      sellerId: safeSeller.sellerId,
                                      sellerUid: safeSeller.ownerUid,
                                      storeName: safeSeller.storeName,
                                    }
                                  : undefined,
                              }
                            )
                          }
                          className="rounded-xl border border-[#25D366]/50 bg-[#25D366]/10 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-[#25D366]"
                        >
                          Open Thread
                        </button>
                      )}
                    </div>

                    {/* Related Product or Order */}
                    {(activeInboxItem.marketplaceContext?.lastProductName ||
                      activeInboxItem.marketplaceContext?.lastOrderId) && (
                      <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 dark:bg-[#0B141A]">
                        {activeInboxItem.marketplaceContext.lastProductImage ? (
                          <img
                            src={activeInboxItem.marketplaceContext.lastProductImage}
                            alt={activeInboxItem.marketplaceContext.lastProductName || 'Product'}
                            referrerPolicy="no-referrer"
                            className="h-12 w-12 shrink-0 rounded-lg object-cover"
                          />
                        ) : (
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#F85606]/10 text-[#F85606]">
                            <ShoppingBag className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 text-xs">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Related Item / Order
                          </p>
                          <p className="truncate font-bold text-slate-900 dark:text-white">
                            {activeInboxItem.marketplaceContext.lastProductName ||
                              `Order ${activeInboxItem.marketplaceContext.lastOrderId}`}
                          </p>
                          {activeInboxItem.marketplaceContext.lastProductPriceBdt ? (
                            <p className="font-bold text-[#F85606] tabular-nums">
                              {formatMarketplacePrice(
                                activeInboxItem.marketplaceContext.lastProductPriceBdt,
                                currency,
                                exchangeRate
                              )}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    )}

                    {/* Live Conversation Thread */}
                    <div className="max-h-72 space-y-2 overflow-y-auto rounded-xl border border-slate-100 bg-[#EFEAE2]/70 p-3 text-xs dark:border-[#202C33] dark:bg-[#0B141A]">
                      {loadingInboxMessages ? (
                        <div className="flex items-center justify-center py-8 text-[11px] text-slate-500">
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading messages...
                        </div>
                      ) : inboxMessages.length === 0 ? (
                        <p className="py-6 text-center text-[11px] text-slate-500 dark:text-[#8696A0]">
                          {activeInboxItem.lastMessageText || 'No messages yet.'}
                        </p>
                      ) : (
                        inboxMessages.map((msg) => (
                          <div
                            key={msg.id}
                            className={`flex ${msg.isMe ? 'justify-end' : 'justify-start'}`}
                          >
                            <div
                              className={`max-w-[82%] rounded-2xl px-3 py-2 shadow-xs ${
                                msg.isMe
                                  ? 'rounded-tr-sm bg-[#D9FDD3] text-slate-900 dark:bg-[#005C4B] dark:text-white'
                                  : 'rounded-tl-sm bg-white text-slate-900 dark:bg-[#202C33] dark:text-slate-100'
                              }`}
                            >
                              {msg.marketplaceProduct && (
                                <p className="mb-1 rounded-lg bg-[#F85606]/10 px-2 py-1 text-[10px] font-bold text-[#F85606]">
                                  {msg.marketplaceProduct.name} · ৳{msg.marketplaceProduct.priceBdt}
                                </p>
                              )}
                              {msg.type === 'image' && msg.mediaUrl && (
                                <img
                                  src={msg.mediaUrl}
                                  alt={msg.fileName || 'Photo'}
                                  referrerPolicy="no-referrer"
                                  className="mb-1 max-h-36 rounded-lg object-cover"
                                />
                              )}
                              {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}
                              <div className="mt-0.5 flex items-center justify-end gap-1 text-[9.5px] opacity-70 tabular-nums">
                                <span>{msg.timestamp}</span>
                                {msg.isMe && (
                                  msg.status === 'read' ? (
                                    <CheckCheck className="h-3 w-3 text-[#53BDEB]" />
                                  ) : msg.status === 'delivered' ? (
                                    <CheckCheck className="h-3 w-3" />
                                  ) : (
                                    <Check className="h-3 w-3" />
                                  )
                                )}
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {/* Quick Reply Presets + Direct Reply Composer */}
                    <div className="space-y-2.5">
                      <p className="text-[11px] font-bold text-slate-500 dark:text-[#8696A0]">
                        Quick Replies (1-Tap Send)
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          'Yes, this item is currently in stock!',
                          'Thank you! Your order is confirmed.',
                          'We are packing your parcel for dispatch today.',
                          'Please share a photo so we can assist right away.',
                        ].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            disabled={sendingQuickReply}
                            onClick={() => void handleSendQuickReply(preset)}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-[#25D366] hover:bg-emerald-50 disabled:opacity-50 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-200"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSendQuickReply(quickReplyText);
                        }}
                        className="flex gap-2 pt-1"
                      >
                        <input
                          value={quickReplyText}
                          onChange={(e) => setQuickReplyText(e.target.value)}
                          placeholder={`Quick reply to ${activeInboxItem.buyerName}...`}
                          className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-[#25D366] dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                        <button
                          type="submit"
                          disabled={sendingQuickReply || !quickReplyText.trim()}
                          className="rounded-xl bg-[#0D7A3E] px-4 py-2 text-xs font-bold text-white hover:bg-[#096130] disabled:opacity-50"
                        >
                          {sendingQuickReply ? 'Sending...' : 'Send Reply'}
                        </button>
                      </form>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ── CUSTOMERS, REVIEWS, COUPONS, WALLET, DISPUTES ──────────────────── */}
        {tab === 'customers' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {customers.length === 0 ? (
              <p className="col-span-full rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
                No store customers yet.
              </p>
            ) : (
              customers.map((c) => (
                <div key={c.uid} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{c.name}</p>
                    <p className="text-slate-500 tabular-nums">
                      {c.ordersCount} order(s) • Spent {formatMarketplacePrice(c.totalSpentBdt, currency, exchangeRate)}
                    </p>
                  </div>
                  {onChatBuyer && (
                    <button type="button" onClick={() => onChatBuyer(c.uid, c.name, `Store Support — ${safeSeller.storeName}`)} className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#25D366]/15 px-3 py-2 text-[11px] font-bold text-emerald-800 dark:text-[#25D366]">
                      <MessageCircle className="h-3.5 w-3.5" /> Message
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'reviews' && (() => {
          const avgStars =
            reviews.length > 0
              ? (reviews.reduce((sum, item) => sum + Number(item.rating || 0), 0) / reviews.length).toFixed(1)
              : (safeSeller.ratingAvg || 0).toFixed(1);
          const visibleReviews =
            reviewFilterRating === 'low' ? reviews.filter((item) => item.rating <= 2) : reviews;
          return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Verified Buyer Reviews ({reviews.length})
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                    Store Average: <strong className="text-amber-500">★ {avgStars}</strong> · Sellers can reply publicly or report abusive/fake reviews to Admin.
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setReviewFilterRating('all')}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-bold ${
                      reviewFilterRating === 'all'
                        ? 'bg-[#0B3E2E] text-white'
                        : 'border border-slate-200 text-slate-600 dark:border-[#2A3942] dark:text-slate-300'
                    }`}
                  >
                    All ({reviews.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewFilterRating('low')}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-bold ${
                      reviewFilterRating === 'low'
                        ? 'bg-rose-600 text-white'
                        : 'border border-slate-200 text-slate-600 dark:border-[#2A3942] dark:text-slate-300'
                    }`}
                  >
                    1–2★ Critical ({reviews.filter((x) => x.rating <= 2).length})
                  </button>
                </div>
              </div>

              {visibleReviews.length === 0 ? (
                <p className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
                  No reviews match this filter.
                </p>
              ) : (
                visibleReviews.map((r) => {
                  const draft = replyDrafts[r.id] ?? r.sellerReply ?? '';
                  return (
                    <div key={r.id} className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {r.buyerAvatar ? (
                            <img src={r.buyerAvatar} alt={r.buyerName} className="h-7 w-7 rounded-full object-cover" />
                          ) : (
                            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/15 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                              {(r.buyerName || 'B').slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <span className="font-bold text-slate-900 dark:text-white">
                              {r.buyerName} • <span className="text-amber-500">★ {r.rating}/5</span>
                            </span>
                            {r.verifiedPurchase && (
                              <span className="ml-2 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300">
                                Verified Delivery
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-500">{new Date(r.createdAtMs).toLocaleDateString()}</span>
                          <button
                            type="button"
                            disabled={reportingReviewId === r.id}
                            onClick={async () => {
                              setReportingReviewId(r.id);
                              try {
                                await reportReviewFake(r.id, 'Flagged by seller for Admin moderation review');
                                onToast('Review reported to Admin moderation queue.');
                                void refreshAll();
                              } catch (err) {
                                onToast(err instanceof Error ? err.message : 'Unable to report review.');
                              } finally {
                                setReportingReviewId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-500/30 dark:text-rose-300"
                          >
                            <Flag className="h-3 w-3" /> {r.flaggedFake ? 'Reported' : 'Report'}
                          </button>
                        </div>
                      </div>

                      {(r.qualityRating || r.packagingRating || r.deliveryRating) && (
                        <div className="flex flex-wrap gap-2 text-[10.5px] text-slate-500 dark:text-[#8696A0]">
                          {r.qualityRating && <span>Quality: <strong>{r.qualityRating}/5</strong></span>}
                          {r.packagingRating && <span>Packaging: <strong>{r.packagingRating}/5</strong></span>}
                          {r.deliveryRating && <span>Delivery: <strong>{r.deliveryRating}/5</strong></span>}
                        </div>
                      )}

                      {r.title && <p className="font-semibold text-slate-800 dark:text-slate-100">{r.title}</p>}
                      <p className="text-slate-600 dark:text-slate-300">{r.comment}</p>

                      {((r.photos && r.photos.length > 0) || (r.videos && r.videos.length > 0)) && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {(r.photos || []).slice(0, 6).map((url, idx) => (
                            <img key={idx} src={url} alt="Review evidence" className="h-14 w-14 rounded-lg border border-slate-200 object-cover dark:border-[#2A3942]" />
                          ))}
                          {(r.videos || []).slice(0, 2).map((vUrl, idx) => (
                            <video key={idx} src={vUrl} controls className="h-14 w-24 rounded-lg border border-slate-200 bg-black object-cover dark:border-[#2A3942]" />
                          ))}
                        </div>
                      )}

                      {r.sellerReply && (
                        <div className="rounded-xl border border-orange-200 bg-orange-50/70 px-3 py-2 text-[11px] text-slate-700 dark:border-[#F85606]/30 dark:bg-[#F85606]/10 dark:text-slate-200">
                          <span className="font-bold text-[#F85606]">Your reply:</span> {r.sellerReply}
                        </div>
                      )}
                      <div className="flex gap-2 pt-1">
                        <input
                          value={draft}
                          onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          placeholder={r.sellerReply ? 'Update your reply...' : 'Reply publicly to this review...'}
                          className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-[#F85606] dark:border-[#2A3942] dark:bg-[#0B141A]"
                        />
                        <button
                          type="button"
                          disabled={savingReplyId === r.id || !draft.trim()}
                          onClick={async () => {
                            setSavingReplyId(r.id);
                            try {
                              await replyToStoreReview(r.id, draft.trim());
                              onToast('Reply posted.');
                              void refreshAll();
                            } catch (err) {
                              onToast(err instanceof Error ? err.message : 'Unable to post reply.');
                            } finally {
                              setSavingReplyId(null);
                            }
                          }}
                          className="shrink-0 rounded-xl bg-[#F85606] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#E04E05] disabled:opacity-50"
                        >
                          {savingReplyId === r.id ? 'Saving...' : r.sellerReply ? 'Update Reply' : 'Post Reply'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          );
        })()}

        {tab === 'coupons' && (
          <div className="space-y-4">
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Create Daraz-Style Store Voucher</h3>
                <span className="text-[11px] text-slate-500">Shown in Voucher Center & Checkout</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                <input value={cTitle} onChange={(e) => setCTitle(e.target.value)} placeholder="Title (e.g. Eid Flash Offer)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={cCode} onChange={(e) => setCCode(e.target.value.toUpperCase())} placeholder="CODE (SAVE10)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <select value={cType} onChange={(e) => setCType(e.target.value as 'percent' | 'fixed_bdt')} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]">
                  <option value="percent">Percent Off (%)</option>
                  <option value="fixed_bdt">Flat Discount (৳)</option>
                </select>
                <input value={cVal} onChange={(e) => setCVal(e.target.value)} type="number" placeholder={cType === 'percent' ? 'Percent off' : 'BDT off'} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={cMin} onChange={(e) => setCMin(e.target.value)} type="number" placeholder="Min spend (BDT)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={cMaxDisc} onChange={(e) => setCMaxDisc(e.target.value)} type="number" placeholder="Max cap (optional)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <input value={cDays} onChange={(e) => setCDays(e.target.value)} type="number" placeholder="Valid days (14)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]" />
                <select value={cAccent} onChange={(e) => setCAccent(e.target.value as 'orange' | 'emerald' | 'purple' | 'dark')} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]">
                  <option value="orange">Daraz Orange</option>
                  <option value="emerald">Teal / Free Delivery</option>
                  <option value="purple">Violet Campaign</option>
                  <option value="dark">VIP Dark</option>
                </select>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await createSellerCoupon({
                      title: cTitle.trim() || `${safeSeller.storeName} Voucher`,
                      code: cCode,
                      discountType: cType,
                      discountValue: Number(cVal),
                      minOrderAmountBdt: Number(cMin),
                      maxDiscountBdt: cMaxDisc ? Number(cMaxDisc) : undefined,
                      durationDays: Number(cDays || 14),
                      accentTheme: cAccent,
                    } as any);
                    setCCode('');
                    setCTitle('');
                    setCMaxDisc('');
                    onToast('Store voucher published.');
                    void refreshAll();
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Voucher failed.');
                  }
                }}
                className="rounded-xl bg-[#F85606] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#E04E05]"
              >
                Publish Store Voucher
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {coupons.map((c) => (
                <DarazVoucherTicket
                  key={c.id}
                  coupon={{ ...c, storeName: safeSeller.storeName }}
                  currency={currency}
                  exchangeRate={exchangeRate}
                />
              ))}
            </div>
          </div>
        )}

        {tab === 'wallet' && (
          <div className="space-y-4">
            <SellerPaymentProCard sellerId={auth.currentUser?.uid} />
            {/* Available Balance & Settlement Policy Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-slate-500">Available Seller Balance</p>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-[#0B141A] dark:text-slate-300">
                    Rule: {earningsData?.payoutConfig?.effectiveCommissionLabel || 'Platform Default'}
                  </span>
                </div>
                <p className="mt-0.5 text-2xl font-black text-emerald-700 tabular-nums dark:text-[#25D366]">
                  {formatMarketplacePrice(
                    earningsData?.summary?.availableBalanceBdt ?? safeSeller.walletBalanceBdt,
                    currency,
                    exchangeRate
                  )}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Min payout: ৳{earningsData?.payoutConfig?.minWithdrawalBdt ?? 100} · Release:{' '}
                  {earningsData?.payoutConfig?.scheduleMode === 'manual'
                    ? 'Manual Admin Settlement'
                    : earningsData?.payoutConfig?.scheduleMode === 'instant'
                      ? 'Instant on Delivery (COD requires courier settlement)'
                      : `Auto after ${earningsData?.payoutConfig?.holdHours ?? 24}h post-delivery`}
                </p>
              </div>
              <button
                type="button"
                disabled={isSellerSuspended}
                onClick={() => {
                  setWdIdemKey(`wd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
                  setWithdrawOpen(true);
                }}
                className="rounded-xl bg-[#0D7A3E] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#096130] disabled:opacity-50"
              >
                Request Payout (bKash / Nagad / Bank)
              </button>
            </div>

            {/* 6-Card Financial KPI Grid */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[
                {
                  label: 'Total Sales',
                  val: formatMarketplacePrice(
                    earningsData?.summary?.totalSalesBdt ?? analytics.grossRevenueBdt,
                    currency,
                    exchangeRate
                  ),
                  tone: 'text-slate-900 dark:text-white',
                },
                {
                  label: 'Admin Commission Deducted',
                  val: formatMarketplacePrice(
                    earningsData?.summary?.adminCommissionDeductedBdt ?? analytics.totalCommissionBdt,
                    currency,
                    exchangeRate
                  ),
                  tone: 'text-rose-600 dark:text-rose-400',
                },
                {
                  label: 'Net Earnings',
                  val: formatMarketplacePrice(
                    earningsData?.summary?.netEarningsBdt ?? analytics.netEarningsBdt,
                    currency,
                    exchangeRate
                  ),
                  tone: 'text-emerald-700 dark:text-[#25D366]',
                },
                {
                  label: 'Pending Balance',
                  val: formatMarketplacePrice(
                    earningsData?.summary?.pendingBalanceBdt ?? analytics.pendingBalanceBdt,
                    currency,
                    exchangeRate
                  ),
                  tone: 'text-amber-600 dark:text-amber-300',
                },
                {
                  label: 'Available Balance',
                  val: formatMarketplacePrice(
                    earningsData?.summary?.availableBalanceBdt ?? safeSeller.walletBalanceBdt,
                    currency,
                    exchangeRate
                  ),
                  tone: 'text-emerald-700 dark:text-[#25D366]',
                },
                {
                  label: 'Paid Withdrawals',
                  val: formatMarketplacePrice(
                    earningsData?.summary?.paidWithdrawalsBdt ?? 0,
                    currency,
                    exchangeRate
                  ),
                  tone: 'text-sky-700 dark:text-sky-300',
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-2xl border border-slate-200 bg-white p-3.5 text-xs dark:border-[#24323B] dark:bg-[#111B21]"
                >
                  <p className="text-[11px] font-medium text-slate-500">{kpi.label}</p>
                  <p className={`mt-1 text-base font-black tabular-nums ${kpi.tone}`}>{kpi.val}</p>
                </div>
              ))}
            </div>

            {/* Order-by-Order Commission & Settlement Log */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-extrabold text-slate-900 dark:text-white">
                    Order Commission Breakdown ({(earningsData?.records || []).length})
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Calculated automatically on eligible product subtotal (shipping &amp; gift wrap excluded).
                  </p>
                </div>
                <select
                  value={commissionFilter}
                  onChange={(e) => setCommissionFilter(e.target.value as any)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold dark:border-[#2A3942] dark:bg-[#0B141A]"
                >
                  <option value="all">All Stages</option>
                  <option value="pending">Pending</option>
                  <option value="processing">Processing</option>
                  <option value="delivered">Delivered</option>
                  <option value="settlement_pending">Settlement Pending</option>
                  <option value="completed">Completed (Settled)</option>
                  <option value="refunded">Refunded / Cancelled</option>
                </select>
              </div>

              {!earningsData?.records?.length ? (
                <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-slate-500 dark:border-[#2A3942]">
                  No commission records yet. Completed and active orders will track here automatically.
                </p>
              ) : (
                <div className="space-y-2">
                  {earningsData.records
                    .filter((rec) =>
                      commissionFilter === 'all'
                        ? true
                        : commissionFilter === 'refunded'
                          ? rec.status === 'refunded' || rec.status === 'cancelled'
                          : rec.status === commissionFilter
                    )
                    .map((rec) => {
                      const statusCls =
                        rec.status === 'completed'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : rec.status === 'settlement_pending' || rec.status === 'delivered'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                            : rec.status === 'refunded' || rec.status === 'cancelled'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-700/40 dark:text-slate-200';
                      return (
                        <div
                          key={rec.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-[#202C33] dark:bg-[#0B141A]"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                #{rec.orderId.slice(-8)}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400">({rec.groupId})</span>
                              <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${statusCls}`}>
                                {rec.status.replace(/_/g, ' ')}
                              </span>
                              {rec.paymentMethod === 'cod' && (
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                    rec.codSettled
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                      : 'bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300'
                                  }`}
                                >
                                  {rec.codSettled ? 'COD Settled' : rec.codCollected ? 'COD Collected (Pending Settlement)' : 'COD Pending'}
                                </span>
                              )}
                            </div>
                            <p className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-200">
                              {rec.itemNames.join(', ')}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              Rule: {rec.commissionSource} ({rec.commissionType === 'percent' ? `${rec.commissionRateValue}%` : `৳${rec.commissionRateValue}/unit`})
                              {rec.releaseAtMs && rec.status === 'settlement_pending'
                                ? ` · Release ETA: ${new Date(rec.releaseAtMs).toLocaleString()}`
                                : rec.settledAtMs
                                  ? ` · Settled ${new Date(rec.settledAtMs).toLocaleDateString()}`
                                  : ''}
                            </p>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <p className="text-[11px] text-slate-500">
                              Sub: {formatMarketplacePrice(rec.eligibleSubtotalBdt, currency, exchangeRate)} · Comm:{' '}
                              <span className="font-semibold text-rose-600 dark:text-rose-400">
                                -{formatMarketplacePrice(rec.commissionAmountBdt, currency, exchangeRate)}
                              </span>
                            </p>
                            <p className="text-sm font-black text-emerald-700 dark:text-[#25D366]">
                              Net: {formatMarketplacePrice(rec.netSellerEarningsBdt, currency, exchangeRate)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Withdrawal Requests */}
            {withdrawals.length > 0 && (
              <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
                <div className="flex items-center justify-between">
                  <p className="font-extrabold text-slate-900 dark:text-white">
                    Withdrawal Requests ({withdrawals.length})
                  </p>
                  {earningsData?.summary?.pendingWithdrawalsBdt ? (
                    <span className="text-[11px] font-bold text-amber-600 tabular-nums">
                      In Review: {formatMarketplacePrice(earningsData.summary.pendingWithdrawalsBdt, currency, exchangeRate)}
                    </span>
                  ) : null}
                </div>
                {withdrawals.map((w) => {
                  const wdBadge =
                    w.status === 'paid'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : w.status === 'rejected'
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                        : 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300';
                  return (
                    <div
                      key={w.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-[#0B141A]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-bold text-slate-800 dark:text-slate-100">
                          {w.method.replace(/_/g, ' ').toUpperCase()} • {w.accountDetails}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          Requested {new Date(w.createdAtMs).toLocaleString()}
                          {w.paidAtMs ? ` · Paid ${new Date(w.paidAtMs).toLocaleString()}` : ''}
                        </p>
                        {w.transactionReference && (
                          <p className="font-mono text-[10px] font-semibold text-emerald-700 dark:text-[#25D366]">
                            Payout Ref: {w.transactionReference}
                          </p>
                        )}
                        {w.adminNote && <p className="text-[10px] text-slate-500">Admin Note: {w.adminNote}</p>}
                      </div>
                      <div className="text-right tabular-nums">
                        <p className="font-extrabold text-slate-900 dark:text-white">
                          {formatMarketplacePrice(w.amountBdt, currency, exchangeRate)}
                        </p>
                        <span className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${wdBadge}`}>
                          {w.status}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Complete Wallet Transaction Ledger */}
            <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
              <p className="font-extrabold text-slate-900 dark:text-white">Complete Transaction History</p>
              {ledger.length === 0 ? (
                <p className="py-4 text-center text-slate-500">No wallet ledger transactions recorded yet.</p>
              ) : (
                ledger.map((l) => {
                  const isCredit = l.netEffectBdt >= 0;
                  return (
                    <div
                      key={l.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-[#202C33] dark:bg-[#0B141A]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900 dark:text-white">{l.description}</p>
                        <p className="text-[10px] text-slate-400">
                          {l.type.replace(/_/g, ' ').toUpperCase()} · {new Date(l.createdAtMs).toLocaleString()}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 font-bold tabular-nums ${
                          isCredit ? 'text-emerald-700 dark:text-[#25D366]' : 'text-rose-500'
                        }`}
                      >
                        {isCredit ? '+' : '-'}
                        {formatMarketplacePrice(Math.abs(l.netEffectBdt), currency, exchangeRate)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {tab === 'returns' && (
          <SellerReturnsPanel
            currency={currency}
            exchangeRate={exchangeRate}
            onToast={onToast}
          />
        )}

        {tab === 'disputes' && (
          <div className="space-y-3">
            {disputes.length === 0 ? (
              <p className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">No open buyer disputes.</p>
            ) : (
              disputes.map((d) => (
                <div key={d.id} className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
                  <p className="font-bold text-slate-900 dark:text-white">{d.productName} • {d.orderId} ({d.status})</p>
                  <p className="text-slate-600 dark:text-slate-300">{d.reason}</p>
                  {!d.sellerResponse && (
                    <button
                      type="button"
                      onClick={async () => {
                        await respondSellerDispute(d.id, 'We received your request and are reviewing the parcel evidence.');
                        onToast('Response submitted.');
                        void refreshAll();
                      }}
                      className="rounded-lg bg-[#25D366] px-3 py-1.5 text-[11px] font-bold text-[#0B141A]"
                    >
                      Acknowledge &amp; Respond
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Fixed 4-Tab Seller Bottom Navigation (Dashboard | Products | Orders | Account) */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(0,0,0,0.05)] dark:border-[#202C33] dark:bg-[#111B21]">
        <div className="mx-auto grid max-w-xl grid-cols-4">
          {(
            [
              { id: 'overview', label: 'Dashboard', icon: BarChart3 },
              { id: 'products', label: 'Products', icon: Package },
              { id: 'orders', label: 'Orders', icon: FileText, badge: analytics.pendingOrders },
              { id: 'account', label: 'Account', icon: Store },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = bottomActive === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-bold transition ${
                  active ? 'text-[#F85606]' : 'text-slate-500 hover:text-slate-700 dark:text-[#8696A0]'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
                {'badge' in item && item.badge > 0 && (
                  <span className="absolute right-[26%] top-1.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-black text-white shadow-sm tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Reject Order Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-[135] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-4 backdrop-blur-[2px]">
          <div className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto ios-scroll rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#2A3942] dark:bg-[#111B21]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Reject Order · {rejectTarget.groupId}</h3>
                <p className="text-[11px] text-slate-500">Buyer {rejectTarget.buyerName} will be notified immediately with this reason.</p>
              </div>
              <button type="button" onClick={() => setRejectTarget(null)} className="rounded-lg p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              {['Out of stock', 'Damaged inventory found', 'Unable to deliver to area', 'Pricing error', 'Other reason'].map((r) => (
                <label key={r} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs ${rejectReason === r ? 'border-red-500 bg-red-50 font-semibold text-red-700 dark:bg-red-500/10 dark:text-red-300' : 'border-slate-200 dark:border-[#2A3942]'}`}>
                  <input type="radio" name="sellerRejectReason" checked={rejectReason === r} onChange={() => setRejectReason(r)} className="accent-red-600" />
                  <span>{r}</span>
                </label>
              ))}
            </div>
            <textarea
              rows={2}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="Optional note for the buyer..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectTarget(null)} className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-500">
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingReject}
                onClick={async () => {
                  if (rejectReason === 'Other reason' && !rejectNote.trim()) {
                    onToast('Please enter a rejection note.');
                    return;
                  }
                  const fullNote = rejectNote.trim() ? `${rejectReason} — ${rejectNote.trim()}` : rejectReason;
                  setSubmittingReject(true);
                  try {
                    await updateSellerOrderStatus(rejectTarget.groupId, { status: 'cancelled', note: fullNote });
                    onToast('Order rejected and buyer notified.');
                    setRejectTarget(null);
                    void refreshAll();
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Unable to reject order.');
                  } finally {
                    setSubmittingReject(false);
                  }
                }}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {submittingReject ? 'Rejecting...' : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Performance Details Modal */}
      {perfModalOpen && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-4">
          <div className="my-auto max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto ios-scroll rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#2A3942] dark:bg-[#111B21]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Seller Performance Report</h3>
              <button type="button" onClick={() => setPerfModalOpen(false)} className="rounded-lg p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B141A]">
                <p className="text-slate-500">Gross Revenue</p>
                <p className="mt-1 font-extrabold tabular-nums">{formatMarketplacePrice(analytics.grossRevenueBdt, currency, exchangeRate)}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B141A]">
                <p className="text-slate-500">Platform Commission</p>
                <p className="mt-1 font-extrabold tabular-nums">{formatMarketplacePrice(analytics.totalCommissionBdt, currency, exchangeRate)}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B141A]">
                <p className="text-slate-500">Net Earnings</p>
                <p className="mt-1 font-extrabold text-emerald-700 tabular-nums dark:text-[#25D366]">{formatMarketplacePrice(analytics.netEarningsBdt, currency, exchangeRate)}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B141A]">
                <p className="text-slate-500">Store Rating</p>
                <p className="mt-1 font-extrabold text-amber-500 tabular-nums">★ {(safeSeller.ratingAvg || 4.8).toFixed(1)} ({reviews.length})</p>
              </div>
            </div>
            <button type="button" onClick={() => setPerfModalOpen(false)} className="w-full rounded-xl bg-[#061812] py-2.5 text-xs font-bold text-white dark:bg-[#25D366] dark:text-[#061812]">
              Close
            </button>
          </div>
        </div>
      )}

      {/* Seller Withdrawal Modal */}
      {withdrawOpen && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/60 p-4">
          <div className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto ios-scroll rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#2A3942] dark:bg-[#111B21]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Withdraw Seller Earnings (BDT)</h3>
              <button type="button" onClick={() => setWithdrawOpen(false)} className="rounded-lg p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 tabular-nums">
              Available Balance:{' '}
              <strong className="text-emerald-700 dark:text-[#25D366]">
                ৳{earningsData?.summary?.availableBalanceBdt ?? safeSeller.walletBalanceBdt}
              </strong>{' '}
              (Min ৳{earningsData?.payoutConfig?.minWithdrawalBdt ?? 100})
            </p>
            <input
              value={wdAmount}
              onChange={(e) => setWdAmount(e.target.value)}
              type="number"
              min={earningsData?.payoutConfig?.minWithdrawalBdt ?? 100}
              placeholder="Amount in BDT"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
            />
            <select
              value={wdMethod}
              onChange={(e) => {
                const next = e.target.value as MarketplaceWithdrawalMethod;
                setWdMethod(next);
                if (next === 'bkash' && safeSeller.payoutBkashNumber) setWdAccount(safeSeller.payoutBkashNumber);
                else if (next === 'nagad' && safeSeller.payoutNagadNumber) setWdAccount(safeSeller.payoutNagadNumber);
                else if (next === 'bank_transfer' && safeSeller.payoutBankDetails) setWdAccount(safeSeller.payoutBankDetails);
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
            >
              {(earningsData?.payoutConfig?.enabledMethods?.length
                ? earningsData.payoutConfig.enabledMethods
                : (['bkash', 'nagad', 'rocket', 'bank_transfer'] as MarketplaceWithdrawalMethod[])
              ).map((m) => (
                <option key={m} value={m}>
                  {m === 'bkash'
                    ? 'bKash Personal/Merchant'
                    : m === 'nagad'
                      ? 'Nagad'
                      : m === 'rocket'
                        ? 'Rocket'
                        : 'Bank Transfer'}
                </option>
              ))}
            </select>
            <input
              value={wdAccount}
              onChange={(e) => setWdAccount(e.target.value)}
              placeholder="Account number / bank details"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setWithdrawOpen(false)} className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-500">
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingWd}
                onClick={() => void handleRequestWithdrawal()}
                className="rounded-xl bg-[#0D7A3E] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {submittingWd ? 'Submitting...' : 'Submit Withdrawal'}
              </button>
            </div>
          </div>
        </div>
      )}

      {trackerTarget && (
        <MarketplaceOrderTrackerModal
          orderId={trackerTarget.orderId}
          initialGroupId={trackerTarget.groupId}
          onClose={() => setTrackerTarget(null)}
          onToast={onToast}
        />
      )}

      {docTarget && (
        <MarketplaceInvoiceModal
          orderId={docTarget.orderId}
          groupId={docTarget.groupId}
          initialMode={docTarget.mode}
          onClose={() => setDocTarget(null)}
          onToast={onToast}
          onTrackOrder={(oid, gid) => setTrackerTarget({ orderId: oid, groupId: gid || docTarget.groupId })}
        />
      )}

      {detailOrder && (
        <SellerCustomerContactCard
          order={detailOrder}
          currency={currency}
          exchangeRate={exchangeRate}
          sellerId={safeSeller.sellerId}
          sellerOwnerUid={safeSeller.ownerUid}
          sellerStoreName={safeSeller.storeName}
          onClose={() => setDetailOrder(null)}
          onChatBuyer={onChatBuyer}
          onOpenTracker={(oid, gid) => {
            setDetailOrder(null);
            setTrackerTarget({ orderId: oid, groupId: gid });
          }}
          onOpenInvoice={(oid, gid, mode) => {
            setDetailOrder(null);
            setDocTarget({ orderId: oid, groupId: gid, mode });
          }}
        />
      )}
    </div>
  );
};
