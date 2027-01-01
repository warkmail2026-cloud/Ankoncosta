import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { marketplaceAuth, signOutMarketplace } from '../../services/marketplaceFirebase';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Bell,
  BookOpen,
  Bot,
  Camera,
  Car,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Crown,
  Dumbbell,
  Flame,
  Gamepad2,
  Gift,
  Grid,
  Headphones,
  History,
  Home,
  Laptop,
  LogOut,
  MessageCircle,
  Moon,
  Package,
  QrCode,
  Radio,
  Scale,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Sofa,
  Sparkles,
  Store,
  Sun,
  Tag,
  TicketPercent,
  Truck,
  User,
  UtensilsCrossed,
  X,
  Zap,
} from 'lucide-react';
import { auth, authPersistenceReady } from '../../firebase';
import { useBackOverlay } from '../../contexts/NavigationContext';
import {
  subscribePrivateChats,
  subscribeUserChatEntries,
  type PrivateChatDoc,
  type UserChatEntryDoc,
} from '../../services/chatService';
import type {
  MarketplaceAd,
  MarketplaceBootstrapResponse,
  MarketplaceCartItem,
  MarketplaceCurrency,
  MarketplaceProduct,
  MarketplaceSeller,
} from '../../types/marketplace';
import {
  addToCartApi,
  claimVoucherApi,
  fetchAffiliateMe,
  fetchBuyerProfile,
  fetchCart,
  fetchCoinsSummary,
  fetchLiveShoppingSessions,
  fetchMarketplaceAccountSummary,
  fetchMarketplaceBootstrap,
  fetchMarketplaceProducts,
  fetchVoucherCenter,
  formatMarketplacePrice,
  toggleWishlistProduct,
  trackAffiliateClick,
  updateBuyerProfile,
  type LiveSessionWithProducts,
  type MarketplaceAccountSummaryResponse,
  type VoucherCenterItem,
} from '../../services/marketplaceService';
import { COUNTRY_OPTIONS, validateLocalPhone } from '../../services/firebaseUserService';
import { MarketplaceAuthPortal } from './MarketplaceAuthPortal';
import { MarketplaceProductCard } from './MarketplaceProductCard';
import { MarketplaceProductDetail } from './MarketplaceProductDetail';
import { MarketplaceCartCheckout } from './MarketplaceCartCheckout';
import { DarazVoucherTicket } from './DarazVoucherTicket';
import {
  MarketplaceBuyerAccount,
  type AccountSection,
  type OrderFilterType,
} from './MarketplaceBuyerAccount';
import { MarketplaceStorefront } from './MarketplaceStorefrontModal';
import {
  MarketplaceSellerStudio,
  type AccountSubTab,
  type StudioTab,
} from './MarketplaceSellerStudio';
import { MarketplaceDeliveryPanel } from './MarketplaceDeliveryPanel';
import { MarketplaceAdminPanel } from '../../admin/MarketplaceAdminPanel';
import { MarketplaceChatView, type MarketplaceChatLaunchTarget } from './MarketplaceChatView';
import {
  MarketplaceAffiliateModal,
  MarketplaceAiToolsModal,
  MarketplaceCoinsModal,
  MarketplaceCompareModal,
  MarketplaceGiftCenterModal,
  MarketplaceOfficialMallModal,
  MarketplaceVoucherCenterModal,
} from './MarketplaceDiscoveryModals';
import { MarketplaceLiveShoppingModal } from './MarketplaceLiveShoppingModal';
import { MarketplaceEntryIntro } from './MarketplaceEntryIntro';
import { MarketplaceDeliveryStory } from './MarketplaceDeliveryStory';
import { MarketplaceOrderVerifyModal } from './MarketplaceOrderVerifyModal';
import { MarketplaceInvoiceModal } from './MarketplaceInvoiceModal';
import { MarketplaceAdStrip } from './MarketplaceAdStrip';

interface NexusMarketplaceProModalProps {
  isOpen: boolean;
  onClose: () => void;
  userName: string;
  userEmail: string;
  userAvatar?: string;
  onOpenBank?: () => void;
  onOpenSubscription?: () => void;
  onStartSellerChat: (seller: { uid: string; name: string; contextText?: string }) => void;
  initialRoute?: {
    view: 'tab' | 'store' | 'product' | 'seller_studio' | 'delivery_panel';
    sellerId?: string;
    productId?: string;
    tab?: 'home' | 'categories' | 'search' | 'cart' | 'account';
  } | null;
}

type BottomTab = 'home' | 'categories' | 'search' | 'cart' | 'account';
type HomeCatalogTab =
  | 'recommended'
  | 'best_selling'
  | 'new_arrivals'
  | 'top_rated'
  | 'official_mall'
  | 'followed'
  | 'recent';
type MarketplaceNavStep =
  | { view: 'tab'; tab: BottomTab; buyerSection?: AccountSection; buyerOrderFilter?: OrderFilterType }
  | { view: 'product'; productId: string }
  | { view: 'store'; sellerId: string }
  | { view: 'seller_studio'; tab: StudioTab; accountSubTab: AccountSubTab; showAddProduct?: boolean }
  | { view: 'chat'; target?: MarketplaceChatLaunchTarget | null }
  | { view: 'delivery_panel' }
  | { view: 'admin_panel' };

function areNavStepsEqual(a: MarketplaceNavStep, b: MarketplaceNavStep): boolean {
  if (a.view !== b.view) return false;
  switch (a.view) {
    case 'tab':
      return (
        b.view === 'tab' &&
        a.tab === b.tab &&
        (a.buyerSection || 'overview') === (b.buyerSection || 'overview') &&
        (a.buyerOrderFilter || 'all') === (b.buyerOrderFilter || 'all')
      );
    case 'product':
      return b.view === 'product' && a.productId === b.productId;
    case 'store':
      return b.view === 'store' && a.sellerId === b.sellerId;
    case 'seller_studio':
      return (
        b.view === 'seller_studio' &&
        a.tab === b.tab &&
        a.accountSubTab === b.accountSubTab &&
        Boolean(a.showAddProduct) === Boolean(b.showAddProduct)
      );
    case 'chat':
      return (
        b.view === 'chat' &&
        (a.target?.peerUid || '') === (b.target?.peerUid || '') &&
        (a.target?.product?.productId || '') === (b.target?.product?.productId || '') &&
        (a.target?.orderContext?.orderId || '') === (b.target?.orderContext?.orderId || '')
      );
    case 'delivery_panel':
    case 'admin_panel':
      return true;
    default:
      return false;
  }
}

const SEARCH_HISTORY_KEY = 'nx_mkt_search_history_v1';
const PORTAL_MODE_KEY = 'nx_mkt_portal_mode_v1';
const AFFILIATE_REF_KEY = 'nx_mkt_ref_code';
const MAX_SEARCH_HISTORY = 8;

function loadSavedPortalMode(): 'buyer' | 'seller' | 'admin' | null {
  try {
    const val = localStorage.getItem(PORTAL_MODE_KEY);
    return val === 'buyer' || val === 'seller' || val === 'admin' ? val : null;
  } catch {
    return null;
  }
}

function persistPortalMode(mode: 'buyer' | 'seller' | 'admin' | null) {
  try {
    if (mode) localStorage.setItem(PORTAL_MODE_KEY, mode);
    else localStorage.removeItem(PORTAL_MODE_KEY);
  } catch {
    // ignore storage quota errors
  }
}

function loadSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, MAX_SEARCH_HISTORY) : [];
  } catch {
    return [];
  }
}

function saveSearchHistory(list: string[]) {
  try {
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list.slice(0, MAX_SEARCH_HISTORY)));
  } catch {
    // ignore storage quota errors
  }
}

function resolveCategoryIcon(iconName?: string, id?: string): React.ComponentType<{ className?: string }> {
  const key = `${iconName || ''} ${id || ''}`.toLowerCase();
  if (key.includes('mobile') || key.includes('smartphone') || key.includes('phone')) return Smartphone;
  if (key.includes('laptop') || key.includes('elec') || key.includes('comp') || key.includes('tech')) return Laptop;
  if (key.includes('fashion') || key.includes('cloth') || key.includes('shirt')) return Shirt;
  if (key.includes('sofa') || key.includes('home') || key.includes('living') || key.includes('furn')) return Sofa;
  if (key.includes('beauty') || key.includes('cosmetic') || key.includes('spark')) return Sparkles;
  if (key.includes('kitchen') || key.includes('dining') || key.includes('utensil') || key.includes('cook')) return UtensilsCrossed;
  if (key.includes('sport') || key.includes('fit') || key.includes('gym') || key.includes('dumb')) return Dumbbell;
  if (key.includes('grocer') || key.includes('food') || key.includes('basket')) return ShoppingBasket;
  if (key.includes('auto') || key.includes('car') || key.includes('bike') || key.includes('motor')) return Car;
  if (key.includes('book') || key.includes('stationer') || key.includes('office')) return BookOpen;
  if (key.includes('game') || key.includes('toy') || key.includes('digital')) return Gamepad2;
  if (key.includes('bag') || key.includes('watch') || key.includes('access')) return ShoppingBag;
  if (key.includes('headphone') || key.includes('audio')) return Headphones;
  if (key.includes('camera')) return Camera;
  return Tag;
}

function resolveCategoryAccent(id?: string): string {
  const key = (id || '').toLowerCase();
  if (key.includes('mobile')) return 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300';
  if (key.includes('elec')) return 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300';
  if (key.includes('fashion')) return 'bg-pink-50 text-pink-600 dark:bg-pink-500/15 dark:text-pink-300';
  if (key.includes('home')) return 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300';
  if (key.includes('beauty')) return 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300';
  if (key.includes('kitchen')) return 'bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300';
  if (key.includes('sport')) return 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300';
  if (key.includes('grocer')) return 'bg-lime-50 text-lime-700 dark:bg-lime-500/15 dark:text-lime-300';
  if (key.includes('auto')) return 'bg-slate-100 text-slate-700 dark:bg-slate-700/40 dark:text-slate-200';
  if (key.includes('book')) return 'bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-300';
  return 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-[#32E36E]';
}

function useFlashCountdown(targetEndMs: number | null, active: boolean, serverOffsetMs = 0) {
  const [remainingMs, setRemainingMs] = useState(0);

  useEffect(() => {
    if (!active) return;
    const computeRemaining = () => {
      const now = Date.now() + serverOffsetMs;
      let end = targetEndMs && targetEndMs > now ? targetEndMs : 0;
      if (!end) {
        // Next local midnight fallback for continuous daily flash sale rhythm
        const nextMidnight = new Date(now);
        nextMidnight.setHours(24, 0, 0, 0);
        end = nextMidnight.getTime();
      }
      setRemainingMs(Math.max(0, end - now));
    };
    computeRemaining();
    const timer = window.setInterval(computeRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [targetEndMs, active, serverOffsetMs]);

  const totalSec = Math.floor(remainingMs / 1000);
  const hh = String(Math.floor(totalSec / 3600) % 100).padStart(2, '0');
  const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  return { hh, mm, ss };
}

export const NexusMarketplaceProModal: React.FC<NexusMarketplaceProModalProps> = ({
  isOpen,
  onClose,
  userName,
  userEmail,
  userAvatar,
  onOpenBank: _unusedOnOpenBank,
  onOpenSubscription,
  onStartSellerChat,
  initialRoute,
}) => {
  const [navStack, setNavStack] = useState<MarketplaceNavStep[]>([{ view: 'tab', tab: 'home' }]);
  const [homeCatalogTab, setHomeCatalogTab] = useState<HomeCatalogTab>('recommended');
  const [showLaunchVeil, setShowLaunchVeil] = useState(false);
  const [currency, setCurrency] = useState<MarketplaceCurrency>('BDT');
  // Daraz-inspired clean light shopping surface by default, toggleable to dark mode
  const [localDark, setLocalDark] = useState<boolean>(false);

  const [bootstrap, setBootstrap] = useState<MarketplaceBootstrapResponse | null>(null);
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [cartItems, setCartItems] = useState<MarketplaceCartItem[]>([]);
  const [wishlistedIds, setWishlistedIds] = useState<string[]>([]);
  const [savedAddresses, setSavedAddresses] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => (typeof window !== 'undefined' ? loadSearchHistory() : []));
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [sortBy, setSortBy] = useState('newest');
  const [searchSection, setSearchSection] = useState('');
  const [minPriceInput, setMinPriceInput] = useState('');
  const [maxPriceInput, setMaxPriceInput] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchRetryTick, setSearchRetryTick] = useState(0);
  const [searchResults, setSearchResults] = useState<MarketplaceProduct[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [bannerIdx, setBannerIdx] = useState(0);
  const [secondaryBannerIdx, setSecondaryBannerIdx] = useState(0);
  const [bannerPaused, setBannerPaused] = useState(false);
  const [voucherServerOffsetMs, setVoucherServerOffsetMs] = useState(0);
  const [followedSellerIds, setFollowedSellerIds] = useState<string[]>([]);
  const [recentProductIds, setRecentProductIds] = useState<string[]>([]);
  const [toast, setToast] = useState('');
  const [failedStoreLogos, setFailedStoreLogos] = useState<Record<string, boolean>>({});
  const searchBoxRef = useRef<HTMLDivElement>(null);

  // Strict Firebase Auth & role-verified portal state
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(marketplaceAuth.currentUser);
  const [accountSummary, setAccountSummary] = useState<MarketplaceAccountSummaryResponse | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [portalMode, setPortalMode] = useState<'buyer' | 'seller' | 'admin' | null>(() =>
    typeof window !== 'undefined' ? loadSavedPortalMode() : null
  );
  const [showSellerStatusGate, setShowSellerStatusGate] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [sellerBannerDismissed, setSellerBannerDismissed] = useState(false);
  const [missingMobileInput, setMissingMobileInput] = useState('');
  const [missingMobileError, setMissingMobileError] = useState('');
  const [savingMissingMobile, setSavingMissingMobile] = useState(false);
  const lastUidRef = useRef<string | null>(marketplaceAuth.currentUser?.uid || null);
  const mainScrollRef = useRef<HTMLElement>(null);

  // Live Unified Chat Inbox Counters
  const [liveChats, setLiveChats] = useState<PrivateChatDoc[]>([]);
  const [liveChatEntries, setLiveChatEntries] = useState<Record<string, UserChatEntryDoc>>({});
  const chatHydratedRef = useRef(false);
  const lastIncomingMsgTsRef = useRef(0);

  // Pro Max Feature States
  const [coinsBalance, setCoinsBalance] = useState(0);
  const [claimedVoucherCodes, setClaimedVoucherCodes] = useState<string[]>([]);
  const [homeVouchers, setHomeVouchers] = useState<VoucherCenterItem[]>([]);
  const [claimingVoucherCode, setClaimingVoucherCode] = useState<string | null>(null);
  const [myAffiliateCode, setMyAffiliateCode] = useState<string | null>(null);
  const [liveSessions, setLiveSessions] = useState<LiveSessionWithProducts[]>([]);
  const [compareProducts, setCompareProducts] = useState<MarketplaceProduct[]>([]);
  const [checkoutGiftMode, setCheckoutGiftMode] = useState(false);
  const [openModal, setOpenModal] = useState<
    null | 'coins' | 'vouchers' | 'mall' | 'gifts' | 'affiliate' | 'compare' | 'ai_assistant' | 'ai_image'
  >(null);
  const [voucherModalFilter, setVoucherModalFilter] = useState<'all' | 'free_delivery' | 'wallet'>('all');
  const [liveModalState, setLiveModalState] = useState<{
    open: boolean;
    mode: 'watch' | 'host';
    sessionId?: string | null;
    seller?: MarketplaceSeller | null;
    sellerProducts?: MarketplaceProduct[];
  }>({ open: false, mode: 'watch' });
  const [entryIntroOpen, setEntryIntroOpen] = useState(false);
  const introCheckedSessionRef = useRef(false);
  const [verifyModalState, setVerifyModalState] = useState<{
    open: boolean;
    token?: string;
    code?: string;
  }>({ open: false });
  const verifyParamHandledRef = useRef(false);
  const [quickInvoiceOrderId, setQuickInvoiceOrderId] = useState<string | null>(null);

  // Trigger Entry Animation Intro once per session when entering Marketplace (if Admin enabled)
  useEffect(() => {
    if (!isOpen || !bootstrap || introCheckedSessionRef.current) return;
    introCheckedSessionRef.current = true;
    if (bootstrap.config.entryIntroEnabled === false) return;
    try {
      const seen = window.sessionStorage.getItem('nexus_mkt_intro_seen_v1');
      if (!seen) {
        setEntryIntroOpen(true);
      }
    } catch {
      setEntryIntroOpen(true);
    }
  }, [isOpen, bootstrap]);

  // Open safe Order Verification modal automatically if launched with ?verifyOrder=...
  useEffect(() => {
    if (!isOpen || verifyParamHandledRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get('verifyOrder') || '').trim();
    if (!raw) return;
    verifyParamHandledRef.current = true;
    const isCode = /^NX-\d{8}-\d+/i.test(raw) || /^MKT-/i.test(raw);
    setVerifyModalState({
      open: true,
      token: isCode ? undefined : raw,
      code: isCode ? raw.toUpperCase() : undefined,
    });
  }, [isOpen]);

  const markIntroSeen = useCallback(() => {
    setEntryIntroOpen(false);
    try {
      window.sessionStorage.setItem('nexus_mkt_intro_seen_v1', '1');
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const currentStep = navStack[navStack.length - 1] || ({ view: 'tab', tab: 'home' } as MarketplaceNavStep);
  const activeTab: BottomTab = currentStep.view === 'tab' ? currentStep.tab : 'home';

  const pushNav = useCallback((step: MarketplaceNavStep) => {
    setNavStack((prev) => {
      const top = prev[prev.length - 1];
      if (top && areNavStepsEqual(top, step)) return prev;
      return [...prev, step];
    });
  }, []);

  const replaceTopNav = useCallback((step: MarketplaceNavStep) => {
    setNavStack((prev) => {
      if (prev.length <= 1) return [step];
      const below = prev[prev.length - 2];
      if (below && areNavStepsEqual(below, step)) return prev.slice(0, -1);
      return [...prev.slice(0, -1), step];
    });
  }, []);

  const resetNav = useCallback((step: MarketplaceNavStep) => {
    setNavStack([step]);
  }, []);

  const clearPrivateMarketplaceState = useCallback(() => {
    setBootstrap(null);
    setProducts([]);
    setCartItems([]);
    setWishlistedIds([]);
    setSavedAddresses([]);
    setSearchResults([]);
    setSuggestions([]);
    setAccountSummary(null);
    setShowSellerStatusGate(false);
    setMaintenanceMessage('');
    setCoinsBalance(0);
    setClaimedVoucherCodes([]);
    setHomeVouchers([]);
    setClaimingVoucherCode(null);
    setMyAffiliateCode(null);
    setLiveSessions([]);
    setCompareProducts([]);
    setLiveChats([]);
    setLiveChatEntries({});
    chatHydratedRef.current = false;
    lastIncomingMsgTsRef.current = 0;
    setOpenModal(null);
    setLiveModalState({ open: false, mode: 'watch' });
    setNavStack([{ view: 'tab', tab: 'home' }]);
  }, []);

  const [primaryChatUid, setPrimaryChatUid] = useState<string>(() => auth.currentUser?.uid || '');

  useEffect(() => {
    const unsubPrimary = onAuthStateChanged(auth, (user) => {
      setPrimaryChatUid(user?.uid || '');
    });
    return () => {
      unsubPrimary();
    };
  }, []);

  useEffect(() => {
    let active = true;
    let unsub: (() => void) | null = null;
    unsub = onAuthStateChanged(marketplaceAuth, (user) => {
      if (!active) return;
      const nextUid = user?.uid || null;
      if (lastUidRef.current && lastUidRef.current !== nextUid) {
        // Never allow previous buyer/seller state to bleed into another account
        clearPrivateMarketplaceState();
      }
      lastUidRef.current = nextUid;
      setFirebaseUser(user);
      if (!user) {
        clearPrivateMarketplaceState();
        setPortalMode(null);
        persistPortalMode(null);
      }
      setAuthReady(true);
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, [clearPrivateMarketplaceState]);

  const currentBuyerSection =
    currentStep.view === 'tab' && currentStep.tab === 'account' ? currentStep.buyerSection || 'overview' : '';
  const currentBuyerOrderFilter =
    currentStep.view === 'tab' && currentStep.tab === 'account' ? currentStep.buyerOrderFilter || 'all' : '';

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [currentStep.view, activeTab, currentBuyerSection, currentBuyerOrderFilter]);

  const loadAccountSummary = useCallback(async (): Promise<MarketplaceAccountSummaryResponse | null> => {
    if (!marketplaceAuth.currentUser) {
      setAccountSummary(null);
      return null;
    }
    setAccountLoading(true);
    try {
      const res = await fetchMarketplaceAccountSummary();
      setAccountSummary(res);
      return res;
    } catch {
      return null;
    } finally {
      setAccountLoading(false);
    }
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 3200);
  }, []);

  // Subscribe to real NEXUS CHAT PRO private chats using PRIMARY Firebase auth UID
  // (never the secondary marketplace-auth UID, which lacks permission on primary Firestore).
  useEffect(() => {
    if (!isOpen || !primaryChatUid) {
      chatHydratedRef.current = false;
      setLiveChats([]);
      setLiveChatEntries({});
      return;
    }
    const uid = primaryChatUid;
    const unsubChats = subscribePrivateChats(uid, (chats) => {
      setLiveChats(chats);
      let newestTs = 0;
      let newestSender = '';
      chats.forEach((c) => {
        const ts = c.lastMessageAtMs || 0;
        if (c.lastMessageSenderId && c.lastMessageSenderId !== uid && ts > newestTs) {
          newestTs = ts;
          const peerUid = (c.participantIds || []).find((p) => p !== uid) || '';
          newestSender = c.participantNames?.[peerUid] || c.marketplaceContext?.storeName || 'New Message';
        }
      });
      if (!chatHydratedRef.current) {
        chatHydratedRef.current = true;
        lastIncomingMsgTsRef.current = newestTs;
      } else if (newestTs > lastIncomingMsgTsRef.current) {
        lastIncomingMsgTsRef.current = newestTs;
        if (currentStep.view !== 'chat') {
          showToast(`New message from ${newestSender}`);
        }
      }
    });
    const unsubEntries = subscribeUserChatEntries(uid, (entries) => {
      setLiveChatEntries(entries);
    });
    return () => {
      unsubChats();
      unsubEntries();
    };
  }, [currentStep.view, isOpen, primaryChatUid, showToast]);

  const unreadChatCount = useMemo(() => {
    if (!primaryChatUid) return 0;
    const uid = primaryChatUid;
    return liveChats.reduce((sum, chat) => {
      const entry = liveChatEntries[chat.id];
      if (entry?.archived || (entry?.deletedAtMs && entry.deletedAtMs >= (chat.lastMessageAtMs || 0))) {
        return sum;
      }
      if (entry && typeof entry.unreadCount === 'number' && entry.unreadCount > 0) {
        return sum + entry.unreadCount;
      }
      if (
        chat.lastMessageSenderId &&
        chat.lastMessageSenderId !== uid &&
        (chat.lastMessageAtMs || 0) > (entry?.lastReadAtMs || 0)
      ) {
        return sum + 1;
      }
      return sum;
    }, 0);
  }, [liveChatEntries, liveChats, primaryChatUid]);

  const canStepBack =
    navStack.length > 1 || openModal !== null || liveModalState.open || searchDropdownOpen;

  const persistHistoryTerm = useCallback((term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setSearchHistory((prev) => {
      const next = [clean, ...prev.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_SEARCH_HISTORY);
      saveSearchHistory(next);
      return next;
    });
  }, []);

  const removeHistoryTerm = useCallback((term: string) => {
    setSearchHistory((prev) => {
      const next = prev.filter((x) => x !== term);
      saveSearchHistory(next);
      return next;
    });
  }, []);

  const clearHistory = useCallback(() => {
    setSearchHistory([]);
    saveSearchHistory([]);
  }, []);

  const runSearch = useCallback(
    (term: string, opts?: { category?: string; sort?: string }) => {
      const clean = term.trim();
      setSearchQuery(clean);
      if (clean) persistHistoryTerm(clean);
      if (opts?.category !== undefined) setSelectedCategory(opts.category);
      if (opts?.sort !== undefined) setSortBy(opts.sort);
      setSearchDropdownOpen(false);
      pushNav({ view: 'tab', tab: 'search' });
    },
    [persistHistoryTerm, pushNav]
  );

  const refreshCatalog = useCallback(async () => {
    if (!marketplaceAuth.currentUser) return;
    setMaintenanceMessage('');
    setCatalogError('');
    setCatalogLoading(true);
    try {
      const [boot, prod] = await Promise.all([
        fetchMarketplaceBootstrap(),
        fetchMarketplaceProducts({ limit: 200, sort: 'newest' }),
      ]);
      setBootstrap(boot);
      if (typeof boot.serverTimeMs === 'number' && boot.serverTimeMs > 0) {
        setVoucherServerOffsetMs(boot.serverTimeMs - Date.now());
      }
      setProducts(prod.items);
      setCurrency(boot.config.defaultCurrency || 'BDT');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load marketplace.';
      if (msg.toLowerCase().includes('maintenance')) {
        setMaintenanceMessage(msg);
      } else {
        setCatalogError(msg);
        showToast(msg);
      }
      setCatalogLoading(false);
      return;
    } finally {
      setCatalogLoading(false);
    }
    try {
      const [cart, bp, coinsRes, vRes, affRes, liveRes] = await Promise.all([
        fetchCart(),
        fetchBuyerProfile(),
        fetchCoinsSummary().catch(() => null),
        fetchVoucherCenter().catch(() => null),
        fetchAffiliateMe().catch(() => null),
        fetchLiveShoppingSessions().catch(() => null),
      ]);
      setCartItems(cart.items);
      setWishlistedIds(bp.buyer.wishlistProductIds || []);
      setSavedAddresses(bp.buyer.addresses || []);
      setFollowedSellerIds(bp.buyer.followedSellerIds || []);
      setRecentProductIds(bp.buyer.recentlyViewedProductIds || []);
      if (coinsRes) setCoinsBalance(coinsRes.balance);
      if (vRes) {
        if (typeof vRes.serverTimeMs === 'number' && vRes.serverTimeMs > 0) {
          setVoucherServerOffsetMs(vRes.serverTimeMs - Date.now());
        }
        setClaimedVoucherCodes(vRes.claimedCodes || []);
        setHomeVouchers(vRes.vouchers || []);
      }
      if (affRes?.account?.referralCode) setMyAffiliateCode(affRes.account.referralCode);
      if (liveRes?.sessions) setLiveSessions(liveRes.sessions);
    } catch {
      // Loading auth session
    }
  }, [showToast]);

  const handleStepBack = useCallback(() => {
    if (searchDropdownOpen) {
      setSearchDropdownOpen(false);
      return;
    }
    if (openModal !== null) {
      setOpenModal(null);
      return;
    }
    if (liveModalState.open) {
      setLiveModalState({ open: false, mode: 'watch' });
      void refreshCatalog();
      return;
    }
    if (navStack.length > 1) {
      setNavStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
      return;
    }
    onClose();
  }, [liveModalState.open, navStack.length, onClose, openModal, refreshCatalog, searchDropdownOpen]);

  useBackOverlay(isOpen, handleStepBack, 'nexus_marketplace_pro');

  const applyPortalDestination = useCallback(
    async (chosenPortal: 'buyer' | 'seller' | 'admin') => {
      const summary = await loadAccountSummary();
      if (chosenPortal === 'admin') {
        if (summary?.isAdmin) {
          persistPortalMode('admin');
          setPortalMode('admin');
          setShowSellerStatusGate(false);
          setMaintenanceMessage('');
          pushNav({ view: 'admin_panel' });
        } else {
          persistPortalMode('buyer');
          setPortalMode('buyer');
          showToast('Admin access denied. Only authorized Admin accounts can access Admin Login.');
          await refreshCatalog();
          resetNav({ view: 'tab', tab: 'home' });
        }
        return;
      }
      persistPortalMode(chosenPortal);
      setPortalMode(chosenPortal);
      const sellerApproved = Boolean(
        summary &&
          (summary.isAdmin ||
            (summary.seller && (summary.seller.status === 'approved' || summary.seller.status === 'vip_grace')))
      );
      if (chosenPortal === 'seller') {
        if (sellerApproved) {
          setShowSellerStatusGate(false);
          await refreshCatalog();
          pushNav({ view: 'seller_studio', tab: 'overview', accountSubTab: 'account' });
        } else {
          setShowSellerStatusGate(true);
        }
      } else {
        setShowSellerStatusGate(false);
        await refreshCatalog();
        resetNav({ view: 'tab', tab: 'home' });
      }
    },
    [loadAccountSummary, pushNav, refreshCatalog, resetNav, showToast]
  );

  useEffect(() => {
    if (!isOpen || !firebaseUser) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const refParam = (params.get('ref') || '').trim().toUpperCase();
      if (refParam && /^[A-Z0-9_-]{4,24}$/.test(refParam)) {
        const prev = localStorage.getItem(AFFILIATE_REF_KEY);
        localStorage.setItem(AFFILIATE_REF_KEY, refParam);
        if (prev !== refParam) {
          void trackAffiliateClick(refParam);
        }
      }
    } catch {
      // ignore invalid URL search
    }
  }, [firebaseUser, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setShowLaunchVeil(false);
      return;
    }
    if (!authReady || !firebaseUser) {
      setShowLaunchVeil(false);
      return;
    }
    setShowLaunchVeil(true);
    const veilTimer = window.setTimeout(() => setShowLaunchVeil(false), 620);

    void (async () => {
      const summary = await loadAccountSummary();
      const sellerApproved = Boolean(
        summary &&
          (summary.isAdmin ||
            (summary.seller && (summary.seller.status === 'approved' || summary.seller.status === 'vip_grace')))
      );
      const savedMode = loadSavedPortalMode();
      const wantsSeller = initialRoute?.view === 'seller_studio' || savedMode === 'seller';
      const wantsAdmin = savedMode === 'admin' && Boolean(summary?.isAdmin);

      if (initialRoute) {
        if (initialRoute.view === 'store' && initialRoute.sellerId) {
          setShowSellerStatusGate(false);
          await refreshCatalog();
          setNavStack([{ view: 'tab', tab: 'home' }, { view: 'store', sellerId: initialRoute.sellerId }]);
        } else if (initialRoute.view === 'product' && initialRoute.productId) {
          setShowSellerStatusGate(false);
          await refreshCatalog();
          setNavStack([{ view: 'tab', tab: 'home' }, { view: 'product', productId: initialRoute.productId }]);
        } else if (initialRoute.view === 'seller_studio') {
          if (sellerApproved) {
            setShowSellerStatusGate(false);
            await refreshCatalog();
            setNavStack([
              { view: 'tab', tab: 'home' },
              { view: 'seller_studio', tab: 'overview', accountSubTab: 'account' },
            ]);
          } else {
            setShowSellerStatusGate(true);
          }
        } else if (initialRoute.view === 'delivery_panel') {
          setShowSellerStatusGate(false);
          await refreshCatalog();
          setNavStack([{ view: 'tab', tab: 'home' }, { view: 'delivery_panel' }]);
        } else {
          setShowSellerStatusGate(false);
          await refreshCatalog();
          const targetTab = initialRoute.tab || 'home';
          setNavStack(
            targetTab === 'home'
              ? [{ view: 'tab', tab: 'home' }]
              : [{ view: 'tab', tab: 'home' }, { view: 'tab', tab: targetTab }]
          );
        }
      } else if (wantsAdmin) {
        setShowSellerStatusGate(false);
        setNavStack([{ view: 'tab', tab: 'home' }, { view: 'admin_panel' }]);
      } else if (wantsSeller) {
        if (sellerApproved) {
          setShowSellerStatusGate(false);
          await refreshCatalog();
          setNavStack([
            { view: 'tab', tab: 'home' },
            { view: 'seller_studio', tab: 'overview', accountSubTab: 'account' },
          ]);
        } else {
          setShowSellerStatusGate(true);
        }
      } else {
        setShowSellerStatusGate(false);
        await refreshCatalog();
        setNavStack([{ view: 'tab', tab: 'home' }]);
      }
    })();

    return () => window.clearTimeout(veilTimer);
  }, [authReady, firebaseUser, initialRoute, isOpen, loadAccountSummary, refreshCatalog]);

  const handleMarketplaceSignOut = useCallback(async () => {
    try {
      persistPortalMode(null);
      setPortalMode(null);
      clearPrivateMarketplaceState();
      await signOutMarketplace();
      showToast('Signed out securely.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to sign out.');
    }
  }, [clearPrivateMarketplaceState, showToast]);

  const allBanners = useMemo(() => bootstrap?.config.banners || [], [bootstrap?.config.banners]);
  const heroBannersList = useMemo(() => allBanners.filter((b) => b.placement !== 'secondary'), [allBanners]);
  const secondaryBannersList = useMemo(() => allBanners.filter((b) => b.placement === 'secondary'), [allBanners]);

  useEffect(() => {
    if (!isOpen || heroBannersList.length <= 1 || bannerPaused) return;
    const t = setInterval(() => {
      setBannerIdx((i) => (i + 1) % heroBannersList.length);
    }, 5000);
    return () => clearInterval(t);
  }, [heroBannersList.length, isOpen, bannerPaused]);

  useEffect(() => {
    if (!isOpen || secondaryBannersList.length <= 1) return;
    const t = setInterval(() => {
      setSecondaryBannerIdx((i) => (i + 1) % secondaryBannersList.length);
    }, 5500);
    return () => clearInterval(t);
  }, [secondaryBannersList.length, isOpen]);

  // Close search dropdown when clicking outside
  useEffect(() => {
    if (!searchDropdownOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [searchDropdownOpen]);

  // Fetch search results and live suggestions (strictly authenticated)
  useEffect(() => {
    if (!firebaseUser) return;
    const shouldFetch =
      activeTab === 'search' ||
      selectedCategory !== 'all' ||
      Boolean(searchSection) ||
      (searchDropdownOpen && searchQuery.trim().length > 0);
    if (!shouldFetch) return;
    let active = true;
    const parsedMin = Number(minPriceInput);
    const parsedMax = Number(maxPriceInput);
    setSearchLoading(true);
    setSearchError('');
    const timer = setTimeout(() => {
      fetchMarketplaceProducts({
        q: searchQuery.trim() || undefined,
        category: selectedCategory !== 'all' ? selectedCategory : undefined,
        section: searchSection || undefined,
        minPrice: Number.isFinite(parsedMin) && parsedMin > 0 ? parsedMin : undefined,
        maxPrice: Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : undefined,
        sort: sortBy,
        limit: 120,
      })
        .then((res) => {
          if (!active) return;
          setSearchResults(res.items);
          setSuggestions(res.suggestions || []);
        })
        .catch((err) => {
          if (!active) return;
          setSearchError(err instanceof Error ? err.message : 'Unable to load products.');
        })
        .finally(() => {
          if (!active) return;
          setSearchLoading(false);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    firebaseUser,
    activeTab,
    searchQuery,
    selectedCategory,
    searchSection,
    minPriceInput,
    maxPriceInput,
    sortBy,
    searchDropdownOpen,
    searchRetryTick,
  ]);

  const handleToggleWishlist = async (productId: string) => {
    try {
      const res = await toggleWishlistProduct(productId);
      setWishlistedIds(res.wishlistProductIds);
      showToast(res.wishlisted ? 'Saved to wishlist.' : 'Removed from wishlist.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sign in to save wishlist items.');
    }
  };

  const handleChatProductSeller = (product: MarketplaceProduct) => {
    if (!product.sellerOwnerUid) {
      showToast('Seller contact is unavailable for this item.');
      return;
    }
    if (firebaseUser && product.sellerOwnerUid === firebaseUser.uid) {
      showToast('This is your own product listing. Opening Marketplace Chat to reply to buyers.');
      pushNav({ view: 'chat', target: null });
      return;
    }
    pushNav({
      view: 'chat',
      target: {
        peerUid: product.sellerOwnerUid,
        peerName: product.sellerStoreName,
        sellerId: product.sellerId,
        storeName: product.sellerStoreName,
        verifiedSeller: product.sellerVerified || product.sellerIsOfficial,
        roleLabel: 'Verified Seller',
        contextText: `Product Inquiry: ${product.name}`,
        product: {
          productId: product.id,
          name: product.name,
          priceBdt: product.sellingPriceBdt,
          originalPriceBdt: product.originalPriceBdt,
          image: product.images?.[0],
          sellerId: product.sellerId,
          sellerUid: product.sellerOwnerUid,
          storeName: product.sellerStoreName,
        },
      },
    });
  };

  const handleAddToCart = async (
    product: MarketplaceProduct,
    quantity = 1,
    variants: Record<string, string> = {}
  ) => {
    // Daraz-style variant guard: if quick-adding a product with options, open detail selector first
    if (
      Object.keys(variants).length === 0 &&
      Array.isArray(product.variants) &&
      product.variants.length > 0
    ) {
      pushNav({ view: 'product', productId: product.id });
      showToast('Please choose product options (color / size) first.');
      return;
    }
    try {
      const res = await addToCartApi(product.id, quantity, variants);
      setCartItems(res.items);
      showToast(`Added "${product.name}" to cart.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add item.');
    }
  };

  const handleBuyNow = async (
    product: MarketplaceProduct,
    quantity: number,
    variants: Record<string, string>
  ) => {
    await handleAddToCart(product, quantity, variants);
    if (
      Object.keys(variants).length > 0 ||
      !Array.isArray(product.variants) ||
      product.variants.length === 0
    ) {
      pushNav({ view: 'tab', tab: 'cart' });
    }
  };

  const exchangeRate = bootstrap?.config.exchangeRateUsdToBdt || 120;
  const heroBanners = heroBannersList.length > 0 ? heroBannersList : allBanners;
  const activeBanner = heroBanners[bannerIdx % Math.max(1, heroBanners.length)];
  const activeSecondaryBanner =
    secondaryBannersList.length > 0
      ? secondaryBannersList[secondaryBannerIdx % secondaryBannersList.length]
      : null;
  const allBannersActive = allBanners;
  void allBannersActive;
  const activeAds = useMemo(
    () => (Array.isArray(bootstrap?.config.ads) ? bootstrap.config.ads.filter((a) => a.active) : []),
    [bootstrap?.config.ads]
  );
  const handleAdAction = useCallback(
    (ad: MarketplaceAd) => {
      if (ad.targetType === 'product' && ad.targetValue) {
        pushNav({ view: 'product', productId: ad.targetValue });
      } else if (ad.targetType === 'store' && ad.targetValue) {
        pushNav({ view: 'store', sellerId: ad.targetValue });
      } else if (ad.targetType === 'category' && ad.targetValue) {
        runSearch('', { category: ad.targetValue, sort: 'popular' });
      } else if (ad.targetType === 'vouchers') {
        setOpenModal('vouchers');
      } else if (ad.targetType === 'mall') {
        setOpenModal('mall');
      } else {
        runSearch('', { sort: 'discount', category: 'all' });
      }
    },
    [pushNav, runSearch]
  );
  const cartCount = useMemo(() => cartItems.reduce((s, i) => s + i.quantity, 0), [cartItems]);

  const flashCampaignEndMs = useMemo(() => {
    const serverNow = Date.now() + voucherServerOffsetMs;
    const camp = (bootstrap?.campaigns || []).find((c) => c.type === 'flash_sale' && c.endsAtMs > serverNow);
    return camp?.endsAtMs || null;
  }, [bootstrap?.campaigns, voucherServerOffsetMs]);

  const flashTimer = useFlashCountdown(
    flashCampaignEndMs,
    isOpen && currentStep.view === 'tab' && activeTab === 'home',
    voucherServerOffsetMs
  );

  const flashSaleItems = useMemo(
    () => products.filter((p) => p.isFlashSale || (p.hasValidDiscount && p.discountPercent >= 10)).slice(0, 10),
    [products]
  );
  const bestSellingItems = useMemo(
    () => [...products].sort((a, b) => b.soldCount - a.soldCount || b.ratingAvg - a.ratingAvg),
    [products]
  );
  const newArrivalItems = useMemo(
    () => [...products].sort((a, b) => b.createdAtMs - a.createdAtMs),
    [products]
  );
  const topRatedItems = useMemo(
    () => [...products].sort((a, b) => b.ratingAvg - a.ratingAvg || b.reviewCount - a.reviewCount),
    [products]
  );
  const officialMallItems = useMemo(
    () => products.filter((p) => p.sellerIsOfficial),
    [products]
  );
  const followedSellerItems = useMemo(
    () => products.filter((p) => followedSellerIds.includes(p.sellerId)),
    [products, followedSellerIds]
  );
  const recentlyViewedItems = useMemo(() => {
    if (!recentProductIds.length) return [];
    const byId = new Map(products.map((p) => [p.id, p]));
    return recentProductIds.map((id) => byId.get(id)).filter((p): p is MarketplaceProduct => Boolean(p));
  }, [products, recentProductIds]);
  const recommendedItems = useMemo(() => {
    const scored = [...products].sort((a, b) => {
      const scoreA = (a.isTrending ? 5 : 0) + (a.sellerIsOfficial ? 3 : 0) + a.ratingAvg + (a.discountPercent > 0 ? 1 : 0);
      const scoreB = (b.isTrending ? 5 : 0) + (b.sellerIsOfficial ? 3 : 0) + b.ratingAvg + (b.discountPercent > 0 ? 1 : 0);
      return scoreB - scoreA;
    });
    return scored;
  }, [products]);

  const activeCatalogGrid =
    homeCatalogTab === 'best_selling'
      ? bestSellingItems
      : homeCatalogTab === 'new_arrivals'
        ? newArrivalItems
        : homeCatalogTab === 'top_rated'
          ? topRatedItems
          : homeCatalogTab === 'official_mall'
            ? officialMallItems
            : homeCatalogTab === 'followed'
              ? followedSellerItems
              : homeCatalogTab === 'recent'
                ? recentlyViewedItems
                : recommendedItems;

  const categoryPreviewImage = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of products) {
      if (p.categoryId && !map[p.categoryId] && p.images?.[0]) {
        map[p.categoryId] = p.images[0];
      }
    }
    return map;
  }, [products]);

  const combinedStores = useMemo(() => {
    return [...(bootstrap?.officialStores || []), ...(bootstrap?.featuredStores || [])]
      .filter((s, idx, arr) => arr.findIndex((x) => x.sellerId === s.sellerId) === idx)
      .slice(0, 10);
  }, [bootstrap?.officialStores, bootstrap?.featuredStores]);

  if (!isOpen) return null;

  const effectiveUserName = userName || firebaseUser?.displayName || firebaseUser?.email?.split('@')[0] || 'NEXUS User';
  const effectiveUserEmail = userEmail || firebaseUser?.email || '';

  // Strict Authentication Gate: Zero products, stores, or flash sales rendered before login!
  if (!authReady) {
    return (
      <div className={localDark ? 'dark fixed inset-0 z-[95] h-dvh max-h-dvh overflow-hidden' : 'fixed inset-0 z-[95] h-dvh max-h-dvh overflow-hidden'}>
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#F5F5F5] text-slate-800 dark:bg-[#0B141A] dark:text-slate-100">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#00A859] text-white shadow">
            <ShoppingBag className="h-6 w-6 animate-pulse" />
          </div>
          <p className="text-xs font-semibold text-slate-500 dark:text-[#8696A0]">
            Verifying marketplace session...
          </p>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div className={localDark ? 'dark fixed inset-0 z-[95] h-dvh max-h-dvh overflow-hidden' : 'fixed inset-0 z-[95] h-dvh max-h-dvh overflow-hidden'}>
        <MarketplaceAuthPortal
          initialMode={initialRoute?.view === 'seller_studio' ? 'seller' : 'buyer'}
          firebaseUser={null}
          onAuthenticated={(chosen) => applyPortalDestination(chosen)}
          onClose={onClose}
          onToast={showToast}
        />
      </div>
    );
  }

  if (showSellerStatusGate && !accountLoading) {
    return (
      <div className={localDark ? 'dark fixed inset-0 z-[95] h-dvh max-h-dvh overflow-hidden' : 'fixed inset-0 z-[95] h-dvh max-h-dvh overflow-hidden'}>
        <MarketplaceAuthPortal
          initialMode="seller"
          firebaseUser={firebaseUser}
          accountSummary={accountSummary}
          sellerStatusMode
          onAuthenticated={(chosen) => applyPortalDestination(chosen)}
          onRefreshAccount={async () => {
            const summary = await loadAccountSummary();
            const ok = Boolean(
              summary &&
                (summary.isAdmin ||
                  (summary.seller && (summary.seller.status === 'approved' || summary.seller.status === 'vip_grace')))
            );
            if (ok) {
              setShowSellerStatusGate(false);
              showToast('Congratulations! Your seller account is approved — full Seller Studio unlocked!');
              await refreshCatalog();
              pushNav({ view: 'seller_studio', tab: 'overview', accountSubTab: 'account' });
            }
          }}
          onSwitchToBuyer={() => void applyPortalDestination('buyer')}
          onClose={onClose}
          onToast={showToast}
        />
      </div>
    );
  }

  return (
    <div className={localDark ? 'dark fixed inset-0 z-[95] h-dvh max-h-dvh overflow-hidden nx-marketplace-backdrop-enter' : 'fixed inset-0 z-[95] h-dvh max-h-dvh overflow-hidden nx-marketplace-backdrop-enter'}>
      <div className="relative flex h-full max-h-dvh w-full flex-col overflow-hidden bg-[#F5F5F5] text-slate-900 dark:bg-[#0B141A] dark:text-slate-100 nx-marketplace-shell-enter">
        {showLaunchVeil && (
          <div className="absolute inset-0 z-[140] flex flex-col items-center justify-center bg-gradient-to-br from-[#F85606] via-[#E54500] to-[#B83200] nx-marketplace-launch-veil">
            <div className="flex flex-col items-center gap-3 nx-marketplace-launch-emblem">
              <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-white text-[#F85606] shadow-[0_12px_40px_rgba(0,0,0,0.22)]">
                <ShoppingBag className="h-8 w-8" />
              </div>
              <p className="font-[var(--font-display)] text-xl font-extrabold tracking-tight text-white">
                NEXUS MARKET
              </p>
              <p className="text-[11px] font-medium text-orange-100">
                Loading verified stores &amp; daily flash deals...
              </p>
            </div>
          </div>
        )}

        {/* Dark Emerald NEXUS Marketplace Header matching reference design */}
        <header className="shrink-0 bg-gradient-to-b from-[#06281E] via-[#093829] to-[#0B3E2E] px-3 pb-3 pt-2.5 text-white shadow-md sm:px-4">
          <div className="mx-auto max-w-7xl space-y-2.5">
            {/* Top Row: Crown N Brand + Notification Bell + Cart + Discreet Controls */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {canStepBack && (
                  <button
                    type="button"
                    onClick={handleStepBack}
                    aria-label="Go back one step"
                    title="Back"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white backdrop-blur transition hover:bg-white/20"
                  >
                    <ArrowLeft className="h-4.5 w-4.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    resetNav({ view: 'tab', tab: 'home' });
                    setSearchDropdownOpen(false);
                  }}
                  className="flex shrink-0 items-center gap-2 text-left"
                >
                  <div className="relative flex h-10 w-10 items-center justify-center rounded-xl">
                    <Crown className="absolute -top-0.5 h-3.5 w-3.5 fill-[#FFD700] text-[#FFD700] drop-shadow" />
                    <span className="mt-1.5 font-[var(--font-display)] text-3xl font-black italic leading-none tracking-tighter text-[#32E36E] drop-shadow-[0_2px_6px_rgba(50,227,110,0.45)]">
                      N
                    </span>
                  </div>
                  <div>
                    <p className="font-[var(--font-display)] text-[17px] font-black leading-none tracking-wide text-white">
                      NEXUS
                    </p>
                    <p className="mt-0.5 text-[11px] font-bold leading-none text-[#32E36E]">
                      Marketplace
                    </p>
                  </div>
                </button>
              </div>

              {/* Right Header Icons */}
              <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                <button
                  type="button"
                  onClick={() => setCurrency((c) => (c === 'BDT' ? 'USD' : 'BDT'))}
                  className="hidden rounded-lg bg-white/10 px-2 py-1.5 text-[11px] font-bold tabular-nums text-emerald-100 hover:bg-white/20 sm:inline-flex"
                >
                  {currency}
                </button>
                <button
                  type="button"
                  onClick={() => setLocalDark((d) => !d)}
                  aria-label="Toggle theme"
                  className="hidden rounded-lg bg-white/10 p-2 text-white hover:bg-white/20 sm:inline-flex"
                >
                  {localDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
                {(accountSummary?.isAdmin ||
                  accountSummary?.seller ||
                  accountSummary?.application ||
                  accountSummary?.policies?.sellerRegistrationEnabled === true) && (
                  <button
                    type="button"
                    onClick={() => void applyPortalDestination('seller')}
                    className="hidden items-center gap-1.5 rounded-lg bg-[#32E36E] px-3 py-1.5 text-xs font-extrabold text-[#06281E] shadow-sm transition hover:bg-[#49EB7E] md:inline-flex"
                  >
                    <Store className="h-3.5 w-3.5" /> Seller Center
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setVerifyModalState({ open: true })}
                  aria-label="Verify Order Code or QR"
                  title="Verify Order Code or QR"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-[#F5D67B] transition hover:bg-white/10"
                >
                  <QrCode className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSearchDropdownOpen(false);
                    pushNav({ view: 'chat', target: null });
                  }}
                  aria-label="Open Notifications & Messages"
                  title="Notifications & Messages"
                  className="relative flex h-9 w-9 items-center justify-center rounded-xl text-white transition hover:bg-white/10"
                >
                  <Bell className="h-5 w-5" />
                  {unreadChatCount > 0 && (
                    <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-[#EF4444] px-1 text-[9.5px] font-extrabold text-white tabular-nums shadow">
                      {unreadChatCount > 99 ? '99+' : unreadChatCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => pushNav({ view: 'tab', tab: 'cart' })}
                  aria-label="Open Cart"
                  title="Shopping Cart"
                  className="relative flex h-9 w-9 items-center justify-center rounded-xl text-white transition hover:bg-white/10"
                >
                  <ShoppingCart className="h-5 w-5" />
                  {cartCount > 0 && (
                    <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-[#EF4444] px-1 text-[9.5px] font-extrabold text-white tabular-nums shadow">
                      {cartCount > 99 ? '99+' : cartCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleMarketplaceSignOut()}
                  aria-label="Sign out of Marketplace"
                  title={`Sign out (${effectiveUserEmail || portalMode || 'Account'})`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/20"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Marketplace"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>
            </div>

            {/* Full-Width White Rounded Search Bar (matching reference) */}
            <div ref={searchBoxRef} className="relative w-full">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runSearch(searchQuery);
                }}
                className="relative flex items-center"
              >
                <button
                  type="submit"
                  aria-label="Submit search"
                  className="absolute left-3 text-slate-400 transition hover:text-[#0B3E2E]"
                >
                  <Search className="h-4.5 w-4.5" />
                </button>
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={() => setSearchDropdownOpen(true)}
                  placeholder="Search in NEXUS..."
                  aria-label="Search marketplace products"
                  className="w-full rounded-xl bg-white py-2.5 pl-10 pr-24 text-[13.5px] font-medium text-slate-900 placeholder:text-slate-400 shadow-sm outline-none focus:ring-2 focus:ring-[#32E36E]/60 dark:bg-[#111B21] dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search text"
                    className="absolute right-[72px] rounded-full p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpenModal('ai_assistant')}
                  aria-label="AI Shopping Assistant"
                  title="AI Shopping Assistant"
                  className="absolute right-[38px] rounded-lg p-1.5 text-emerald-600 transition hover:bg-emerald-50 dark:text-[#32E36E] dark:hover:bg-[#202C33]"
                >
                  <Bot className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpenModal('ai_image')}
                  aria-label="Visual Photo Search"
                  title="Visual Photo Search"
                  className="absolute right-2 rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-[#0B3E2E] dark:text-slate-300 dark:hover:bg-[#202C33]"
                >
                  <Camera className="h-4.5 w-4.5" />
                </button>
              </form>

              {searchDropdownOpen && (
                <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-[110] overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-800 shadow-xl dark:border-[#24323B] dark:bg-[#111B21] dark:text-slate-100">
                  {suggestions.length > 0 && searchQuery.trim() && (
                    <div className="border-b border-slate-100 p-2 dark:border-[#202C33]">
                      <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Suggestions
                      </p>
                      {suggestions.slice(0, 6).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => runSearch(s)}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-emerald-50 dark:hover:bg-[#202C33]"
                        >
                          <Search className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          <span className="truncate">{s}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchHistory.length > 0 && (
                    <div className="p-2">
                      <div className="flex items-center justify-between px-2 pb-1">
                        <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          <History className="h-3 w-3" /> Recent Searches
                        </p>
                        <button
                          type="button"
                          onClick={clearHistory}
                          className="text-[10px] font-semibold text-emerald-700 hover:underline dark:text-[#32E36E]"
                        >
                          Clear all
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5 px-1.5 pt-1">
                        {searchHistory.map((term) => (
                          <div
                            key={term}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:bg-[#202C33] dark:text-slate-200"
                          >
                            <button
                              type="button"
                              onClick={() => runSearch(term)}
                              className="max-w-[160px] truncate hover:text-emerald-700"
                            >
                              {term}
                            </button>
                            <button
                              type="button"
                              onClick={() => removeHistoryTerm(term)}
                              aria-label={`Remove ${term} from search history`}
                              className="text-slate-400 hover:text-rose-500"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {searchHistory.length === 0 && (!searchQuery.trim() || suggestions.length === 0) && (
                    <div className="p-3 text-center text-xs text-slate-500 dark:text-[#8696A0]">
                      Type a product name, brand, or category to search.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Scrollable Content Canvas */}
        <main ref={mainScrollRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden ios-scroll overscroll-y-contain">
          {currentStep.view === 'admin_panel' && accountSummary?.isAdmin ? (
            <div className="mx-auto max-w-7xl space-y-4 p-4 pb-24">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#061812] p-4 text-white shadow-md">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-[var(--font-display)] text-base font-extrabold">
                      NEXUS Marketplace Admin Control Center
                    </h2>
                    <p className="text-[11px] text-emerald-200">
                      Signed in as authorized Admin ({effectiveUserEmail})
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void applyPortalDestination('buyer')}
                    className="rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25"
                  >
                    Buyer View
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleMarketplaceSignOut()}
                    className="rounded-xl bg-rose-500/80 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-600"
                  >
                    Sign Out
                  </button>
                </div>
              </div>
              <MarketplaceAdminPanel onCatalogChanged={() => void refreshCatalog()} />
            </div>
          ) : maintenanceMessage && !accountSummary?.isAdmin ? (
            <div className="mx-auto flex max-w-lg flex-col items-center justify-center px-6 py-20 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-amber-500/15 text-amber-500">
                <ShieldAlert className="h-8 w-8" />
              </div>
              <h2 className="mt-4 font-[var(--font-display)] text-xl font-extrabold text-slate-900 dark:text-white">
                Marketplace Under Scheduled Maintenance
              </h2>
              <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{maintenanceMessage}</p>
              <button
                type="button"
                onClick={() => void refreshCatalog()}
                className="mt-5 rounded-xl bg-[#F85606] px-5 py-2.5 text-xs font-bold text-white"
              >
                Check Status Again
              </button>
            </div>
          ) : currentStep.view === 'chat' ? (
            <MarketplaceChatView
              currentUser={{
                uid: primaryChatUid,
                name: effectiveUserName,
                avatar: userAvatar || auth.currentUser?.photoURL || firebaseUser.photoURL || undefined,
              }}
              initialTarget={currentStep.target || null}
              catalogProducts={products}
              currency={currency}
              exchangeRate={exchangeRate}
              onBack={handleStepBack}
              onOpenProduct={(pid) => pushNav({ view: 'product', productId: pid })}
              onOpenStore={(sid) => pushNav({ view: 'store', sellerId: sid })}
              onOpenInMessenger={(target) => {
                onClose();
                onStartSellerChat(target);
              }}
              onToast={showToast}
            />
          ) : currentStep.view === 'product' ? (
            <MarketplaceProductDetail
              productId={currentStep.productId}
              currency={currency}
              exchangeRate={exchangeRate}
              wishlistedIds={wishlistedIds}
              comparedIds={compareProducts.map((c) => c.id)}
              myAffiliateCode={myAffiliateCode}
              onBack={handleStepBack}
              onOpenProduct={(pid) => pushNav({ view: 'product', productId: pid })}
              onOpenStore={(sid) => pushNav({ view: 'store', sellerId: sid })}
              onToggleWishlist={handleToggleWishlist}
              onToggleCompare={(prod) => {
                setCompareProducts((prev) => {
                  const exists = prev.some((x) => x.id === prod.id);
                  if (exists) {
                    showToast('Removed from Compare.');
                    return prev.filter((x) => x.id !== prod.id);
                  }
                  if (prev.length >= 4) {
                    showToast('You can compare up to 4 products.');
                    return prev;
                  }
                  showToast('Added to Compare.');
                  return [...prev, prod];
                });
              }}
              onAddToCart={handleAddToCart}
              onBuyNow={handleBuyNow}
              onBuyAsGift={async (prod, qty, variants) => {
                await handleAddToCart(prod, qty, variants);
                setCheckoutGiftMode(true);
                pushNav({ view: 'tab', tab: 'cart' });
              }}
              onAskSeller={(seller: MarketplaceSeller, product: MarketplaceProduct) => {
                pushNav({
                  view: 'chat',
                  target: {
                    peerUid: seller.ownerUid,
                    peerName: seller.storeName,
                    peerAvatar: seller.logoUrl,
                    sellerId: seller.sellerId,
                    storeName: seller.storeName,
                    verifiedSeller: seller.verifiedBadge,
                    roleLabel: 'Verified Seller',
                    contextText: `Product Inquiry: ${product.name}`,
                    product: {
                      productId: product.id,
                      name: product.name,
                      priceBdt: product.sellingPriceBdt,
                      originalPriceBdt: product.originalPriceBdt,
                      image: product.images?.[0],
                      sellerId: seller.sellerId,
                      sellerUid: seller.ownerUid,
                      storeName: seller.storeName,
                    },
                  },
                });
              }}
              onToast={showToast}
            />
          ) : currentStep.view === 'store' ? (
            <MarketplaceStorefront
              sellerId={currentStep.sellerId}
              currency={currency}
              exchangeRate={exchangeRate}
              wishlistedIds={wishlistedIds}
              onBack={handleStepBack}
              onOpenProduct={(pid) => pushNav({ view: 'product', productId: pid })}
              onToggleWishlist={handleToggleWishlist}
              onQuickAddCart={(prod) => void handleAddToCart(prod, 1, {})}
              onAskSeller={(seller) => {
                pushNav({
                  view: 'chat',
                  target: {
                    peerUid: seller.ownerUid,
                    peerName: seller.storeName,
                    peerAvatar: seller.logoUrl,
                    sellerId: seller.sellerId,
                    storeName: seller.storeName,
                    verifiedSeller: seller.verifiedBadge,
                    roleLabel: 'Verified Seller',
                  },
                });
              }}
              onToast={showToast}
            />
          ) : currentStep.view === 'seller_studio' ? (
            <MarketplaceSellerStudio
              categories={bootstrap?.config.categories || []}
              currency={currency}
              exchangeRate={exchangeRate}
              activeTab={currentStep.tab}
              activeAccountSubTab={currentStep.accountSubTab}
              showAddProductProp={Boolean(currentStep.showAddProduct)}
              onNavigate={({ tab, accountSubTab, showAddProduct }) => {
                pushNav({
                  view: 'seller_studio',
                  tab,
                  accountSubTab: accountSubTab || 'account',
                  showAddProduct,
                });
              }}
              onBack={() => {
                handleStepBack();
                void refreshCatalog();
              }}
              onOpenSubscription={() => {
                onClose();
                onOpenSubscription?.();
              }}
              onOpenLiveHost={(s, sellerProds) =>
                setLiveModalState({ open: true, mode: 'host', seller: s, sellerProducts: sellerProds })
              }
              onOpenSupport={() => {
                onClose();
                onStartSellerChat({
                  uid: '__support__',
                  name: 'NEXUS Marketplace Support',
                  contextText: 'Seller Center Support Request',
                });
              }}
              onCatalogMutated={() => void refreshCatalog()}
              onChatBuyer={(buyerUid, buyerName, contextText, meta) => {
                pushNav({
                  view: 'chat',
                  target: {
                    peerUid: buyerUid,
                    peerName: buyerName,
                    roleLabel: 'Buyer',
                    contextText,
                    product: meta?.product || null,
                    orderContext: meta?.orderId
                      ? {
                          orderId: meta.orderId,
                          groupId: meta.groupId,
                        }
                      : null,
                  },
                });
              }}
              onToast={showToast}
            />
          ) : currentStep.view === 'delivery_panel' ? (
            <MarketplaceDeliveryPanel
              defaultName={userName}
              onBack={handleStepBack}
              onToast={showToast}
            />
          ) : activeTab === 'home' ? (
            (() => {
              const DEFAULT_ORDER = [
                'hero_banner',
                'quick_access',
                'flash_sale',
                'secondary_banner',
                'top_categories',
                'buyer_protection',
                'vouchers',
                'live_shopping',
                'stores',
                'discovery',
              ];
              const configuredOrder = bootstrap?.config.homepageSectionOrder || [];
              const orderedSections = [
                ...configuredOrder.filter((k) => DEFAULT_ORDER.includes(k)),
                ...DEFAULT_ORDER.filter((k) => !configuredOrder.includes(k)),
              ];
              const enabledMap = bootstrap?.config.enabledHomeSections || {};
              const isEnabled = (key: string) => enabledMap[key] !== false;

              const renderSection = (key: string) => {
                if (!isEnabled(key)) return null;

                switch (key) {
                  case 'hero_banner':
                    return (
                      <React.Fragment key={key}>
                        {accountSummary?.policies?.sellerRegistrationEnabled === true &&
                          !accountSummary?.seller &&
                          !accountSummary?.isAdmin &&
                          !sellerBannerDismissed && (
                            <div className="bg-[#083024] px-3 pt-2 sm:px-4">
                              <div className="mx-auto flex h-9 max-w-7xl items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-[#0B3E2E] px-3 text-xs text-white">
                                <span className="truncate font-semibold">
                                  Seller registrations are now open on NEXUS Marketplace
                                </span>
                                <div className="flex shrink-0 items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void applyPortalDestination('seller')}
                                    className="whitespace-nowrap rounded-md bg-[#32E36E] px-2.5 py-1 text-[11px] font-extrabold text-[#06281E] hover:bg-[#49EB7E]"
                                  >
                                    Apply as Seller
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setSellerBannerDismissed(true)}
                                    aria-label="Dismiss seller registration banner"
                                    className="rounded p-0.5 text-emerald-200 hover:bg-white/10"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        <section className="bg-gradient-to-b from-[#0B3E2E] via-[#072B20] to-[#062219] px-3 pb-3 pt-1 sm:px-4">
                          <div className="mx-auto max-w-7xl">
                            <div
                              onMouseEnter={() => setBannerPaused(true)}
                              onMouseLeave={() => setBannerPaused(false)}
                              className="group relative min-h-[170px] overflow-hidden rounded-2xl bg-gradient-to-br from-[#064E3B] via-[#0F763B] to-[#22C55E] p-5 text-white shadow-lg sm:min-h-[210px] sm:p-7"
                            >
                              {activeBanner?.imageUrl && (
                                <img
                                  src={activeBanner.imageUrl}
                                  alt={activeBanner.title}
                                  referrerPolicy="no-referrer"
                                  className="absolute inset-0 h-full w-full object-cover"
                                />
                              )}
                              <div
                                className={`pointer-events-none absolute inset-0 ${
                                  activeBanner?.imageUrl
                                    ? 'bg-gradient-to-r from-[#042419]/90 via-[#063826]/65 to-transparent'
                                    : 'bg-[radial-gradient(circle_at_85%_20%,rgba(255,215,0,0.32),transparent_45%)]'
                                }`}
                              />
                              {heroBanners.length > 1 && (
                                <div className="absolute right-3 top-3 z-20 flex items-center gap-1 opacity-80 transition group-hover:opacity-100">
                                  <button
                                    type="button"
                                    onClick={() => setBannerIdx((i) => (i - 1 + heroBanners.length) % heroBanners.length)}
                                    aria-label="Previous slide"
                                    className="flex h-7 w-7 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur hover:bg-black/55"
                                  >
                                    <ChevronLeft className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setBannerIdx((i) => (i + 1) % heroBanners.length)}
                                    aria-label="Next slide"
                                    className="flex h-7 w-7 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur hover:bg-black/55"
                                  >
                                    <ChevronRight className="h-4 w-4" />
                                  </button>
                                </div>
                              )}
                              <div className="relative z-10 flex max-w-lg flex-col justify-center space-y-2 pb-4">
                                <p className="text-[11px] font-black uppercase tracking-widest text-emerald-100">
                                  NEXUS
                                </p>
                                <h1 className="font-[var(--font-display)] text-2xl font-black italic leading-tight tracking-tight drop-shadow sm:text-4xl">
                                  <span className="text-[#FFE600]">
                                    {activeBanner?.title || 'Mega Sale'}
                                  </span>
                                </h1>
                                <p className="text-xs font-semibold text-emerald-50 sm:text-sm">
                                  {activeBanner?.subtitle || 'Shop Smart, Save More'}
                                </p>
                                <div className="pt-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (activeBanner?.targetValue === 'seller_onboarding') {
                                        void applyPortalDestination('seller');
                                      } else if (activeBanner?.targetValue === 'vouchers') {
                                        setOpenModal('vouchers');
                                      } else if (activeBanner?.targetValue === 'mall') {
                                        setOpenModal('mall');
                                      } else {
                                        runSearch('', { sort: 'discount', category: 'all' });
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 rounded-full bg-[#FFE600] px-4 py-1.5 text-xs font-black text-[#06281E] shadow-md transition hover:bg-[#FFF04D]"
                                  >
                                    {activeBanner?.discountBadge || activeBanner?.ctaLabel || 'Up to 80% OFF'}{' '}
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                              {heroBanners.length > 1 && (
                                <div className="absolute bottom-2.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5">
                                  {heroBanners.map((b, idx) => (
                                    <button
                                      key={b.id}
                                      type="button"
                                      onClick={() => setBannerIdx(idx)}
                                      aria-label={`Banner slide ${idx + 1}`}
                                      className={`h-1.5 rounded-full transition-all ${
                                        idx === bannerIdx % heroBanners.length
                                          ? 'w-5 bg-white'
                                          : 'w-1.5 bg-white/45'
                                      }`}
                                    />
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </section>
                        {bootstrap?.config.deliveryStoryEnabled !== false && (
                          <MarketplaceDeliveryStory
                            onReplayFullIntro={
                              bootstrap?.config.entryIntroEnabled !== false
                                ? () => setEntryIntroOpen(true)
                                : undefined
                            }
                          />
                        )}
                        <MarketplaceAdStrip ads={activeAds} placement="home_top" onAction={handleAdAction} />
                      </React.Fragment>
                    );

                  case 'quick_access':
                    return (
                      <section key={key} className="bg-gradient-to-b from-[#062219] to-[#062219] px-3 pb-3 sm:px-4">
                        <div className="mx-auto max-w-7xl rounded-2xl bg-white px-2 py-3.5 shadow-sm dark:bg-[#111B21]">
                          <div className="grid grid-cols-6 gap-1 sm:gap-2">
                            {[
                              {
                                label: 'Flash Sale',
                                icon: Tag,
                                color: 'bg-gradient-to-br from-[#FF6B00] to-[#FF9500] text-white',
                                onClick: () => runSearch('', { sort: 'discount', category: 'all' }),
                              },
                              {
                                label: 'Voucher Center',
                                icon: TicketPercent,
                                color: 'bg-gradient-to-br from-[#EF4444] to-[#DC2626] text-white',
                                onClick: () => setOpenModal('vouchers'),
                              },
                              {
                                label: 'Games',
                                icon: Gamepad2,
                                color: 'bg-gradient-to-br from-[#7C3AED] to-[#6366F1] text-white',
                                onClick: () => setOpenModal('coins'),
                              },
                              {
                                label: 'NEXUS Mall',
                                icon: Crown,
                                color: 'bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white',
                                onClick: () => setOpenModal('mall'),
                              },
                              {
                                label: 'Free Shipping',
                                icon: Truck,
                                color: 'bg-gradient-to-br from-[#16A34A] to-[#22C55E] text-white',
                                onClick: () => setOpenModal('vouchers'),
                              },
                              {
                                label: 'Rewards',
                                icon: Gift,
                                color: 'bg-gradient-to-br from-[#EC4899] to-[#F43F5E] text-white',
                                onClick: () => setOpenModal('gifts'),
                              },
                            ].map((item) => {
                              const Icon = item.icon;
                              return (
                                <button
                                  key={item.label}
                                  type="button"
                                  onClick={item.onClick}
                                  className="flex flex-col items-center gap-1.5 rounded-xl p-1 text-center transition hover:bg-slate-50 dark:hover:bg-[#202C33]"
                                >
                                  <span className={`flex h-11 w-11 items-center justify-center rounded-full shadow-sm sm:h-12 sm:w-12 ${item.color}`}>
                                    <Icon className="h-5 w-5 sm:h-5.5 sm:w-5.5" />
                                  </span>
                                  <span className="line-clamp-2 text-[10px] font-bold leading-tight text-slate-800 sm:text-[11px] dark:text-slate-100">
                                    {item.label}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </section>
                    );

                  case 'flash_sale':
                    if (flashSaleItems.length === 0) return null;
                    return (
                      <section key={key} className="bg-[#062219] px-3 pb-3 sm:px-4">
                        <div className="mx-auto max-w-7xl overflow-hidden rounded-2xl bg-gradient-to-r from-[#FF3B1F] via-[#FF7A18] to-[#FFB347] p-3 shadow-md">
                          <div className="mb-2.5 flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                              <h2 className="inline-flex items-center gap-1 text-[17px] font-black tracking-tight text-white drop-shadow-sm sm:text-xl">
                                <Zap className="h-5 w-5 fill-white text-white" /> Flash Sale
                              </h2>
                              <div className="inline-flex items-center gap-1">
                                <span className="rounded-md bg-[#8B0000] px-1.5 py-0.5 font-mono text-xs font-black text-white tabular-nums shadow-inner">
                                  {flashTimer.hh}
                                </span>
                                <span className="text-xs font-black text-white">:</span>
                                <span className="rounded-md bg-[#8B0000] px-1.5 py-0.5 font-mono text-xs font-black text-white tabular-nums shadow-inner">
                                  {flashTimer.mm}
                                </span>
                                <span className="text-xs font-black text-white">:</span>
                                <span className="rounded-md bg-[#8B0000] px-1.5 py-0.5 font-mono text-xs font-black text-white tabular-nums shadow-inner">
                                  {flashTimer.ss}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => runSearch('', { sort: 'discount', category: 'all' })}
                              className="inline-flex shrink-0 items-center gap-0.5 text-xs font-extrabold text-[#111827] hover:underline"
                            >
                              See All <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="flex gap-2.5 overflow-x-auto pb-0.5">
                            {flashSaleItems.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => pushNav({ view: 'product', productId: p.id })}
                                className="flex w-[112px] shrink-0 flex-col overflow-hidden rounded-xl bg-white p-2 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md sm:w-[138px] dark:bg-[#111B21]"
                              >
                                <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-slate-50 dark:bg-[#0B141A]">
                                  {p.images?.[0] ? (
                                    <img
                                      src={p.images[0]}
                                      alt={p.name}
                                      referrerPolicy="no-referrer"
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    <div className="flex h-full w-full items-center justify-center text-slate-300">
                                      <ShoppingBag className="h-7 w-7" />
                                    </div>
                                  )}
                                  {p.discountPercent > 0 && (
                                    <span className="absolute bottom-1 right-1 rounded-md bg-[#EF4444] px-1.5 py-0.5 text-[9.5px] font-black text-white tabular-nums shadow">
                                      -{Math.round(p.discountPercent)}%
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1.5 truncate text-[12.5px] font-black text-slate-900 tabular-nums dark:text-white">
                                  {formatMarketplacePrice(p.sellingPriceBdt, currency, exchangeRate)}
                                </p>
                                {p.originalPriceBdt > p.sellingPriceBdt && (
                                  <p className="truncate text-[10px] font-semibold text-slate-400 line-through tabular-nums">
                                    {formatMarketplacePrice(p.originalPriceBdt, currency, exchangeRate)}
                                  </p>
                                )}
                              </button>
                            ))}
                          </div>
                        </div>
                      </section>
                    );

                  case 'secondary_banner':
                    return (
                      <React.Fragment key={key}>
                      <section className="bg-gradient-to-b from-[#062219] to-[#083024] px-3 pb-3.5 sm:px-4">
                        <div className="mx-auto max-w-7xl">
                          <div className="relative min-h-[126px] overflow-hidden rounded-2xl bg-gradient-to-r from-[#0A5E42] via-[#10B981] to-[#FF7A18] p-4 text-white shadow-md sm:min-h-[150px] sm:p-6">
                            {activeSecondaryBanner?.imageUrl && (
                              <img
                                src={activeSecondaryBanner.imageUrl}
                                alt={activeSecondaryBanner.title}
                                referrerPolicy="no-referrer"
                                className="absolute inset-0 h-full w-full object-cover"
                              />
                            )}
                            <div
                              className={`pointer-events-none absolute inset-0 ${
                                activeSecondaryBanner?.imageUrl
                                  ? 'bg-gradient-to-r from-[#06281E]/85 via-[#0B5A3E]/55 to-transparent'
                                  : 'bg-[radial-gradient(circle_at_80%_50%,rgba(255,255,255,0.18),transparent_50%)]'
                              }`}
                            />
                            <div className="relative z-10 max-w-md space-y-1.5">
                              <h2 className="font-[var(--font-display)] text-xl font-black italic leading-tight sm:text-2xl">
                                {activeSecondaryBanner?.title || 'Best Deals Just for You'}
                              </h2>
                              <p className="text-xs font-semibold text-emerald-50 sm:text-sm">
                                {activeSecondaryBanner?.subtitle || 'Save Big on Top Brands'}
                              </p>
                              <div className="pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (activeSecondaryBanner?.targetValue === 'mall') {
                                      setOpenModal('mall');
                                    } else if (activeSecondaryBanner?.targetValue === 'vouchers') {
                                      setOpenModal('vouchers');
                                    } else {
                                      runSearch('', { sort: 'discount', category: 'all' });
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full bg-[#FFE600] px-4 py-1.5 text-xs font-black text-[#06281E] shadow transition hover:bg-[#FFF04D]"
                                >
                                  {activeSecondaryBanner?.ctaLabel || 'Shop Now'}{' '}
                                  <ChevronRight className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                            {secondaryBannersList.length > 1 && (
                              <div className="absolute bottom-2.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5">
                                {secondaryBannersList.map((b, idx) => (
                                  <button
                                    key={b.id}
                                    type="button"
                                    onClick={() => setSecondaryBannerIdx(idx)}
                                    aria-label={`Promo banner ${idx + 1}`}
                                    className={`h-1.5 rounded-full transition-all ${
                                      idx === secondaryBannerIdx % secondaryBannersList.length
                                        ? 'w-5 bg-white'
                                        : 'w-1.5 bg-white/45'
                                    }`}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </section>
                        <MarketplaceAdStrip ads={activeAds} placement="home_mid" onAction={handleAdAction} />
                      </React.Fragment>
                    );

                  case 'top_categories':
                    if ((bootstrap?.config.categories || []).length === 0) return null;
                    return (
                      <section key={key} className="bg-white px-3 pb-3 pt-4 sm:px-4 dark:bg-[#0B141A]">
                        <div className="mx-auto max-w-7xl">
                          <div className="mb-3 flex items-center justify-between">
                            <h2 className="inline-flex items-center gap-2 text-[16px] font-black text-slate-900 dark:text-white">
                              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#E6F8EA] text-[#16A34A] dark:bg-emerald-500/20">
                                <Grid className="h-4 w-4" />
                              </span>
                              Top Categories
                            </h2>
                            <button
                              type="button"
                              onClick={() => pushNav({ view: 'tab', tab: 'categories' })}
                              className="inline-flex items-center gap-0.5 text-xs font-bold text-slate-700 hover:text-emerald-700 dark:text-slate-300"
                            >
                              See All <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="flex gap-2.5 overflow-x-auto pb-1">
                            {(bootstrap?.config.categories || []).map((c) => {
                              const CatIcon = resolveCategoryIcon(c.iconName, c.id);
                              const mediaSrc = c.imageUrl || categoryPreviewImage[c.id];
                              const accentCls = resolveCategoryAccent(c.id);
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => runSearch('', { category: c.id })}
                                  title={c.productCount ? `${c.name} (${c.productCount} products)` : c.name}
                                  className="group flex w-[76px] shrink-0 flex-col items-center gap-1.5 text-center sm:w-[92px]"
                                >
                                  <div className={`relative flex h-[68px] w-[68px] items-center justify-center overflow-hidden rounded-xl border border-slate-100 p-1.5 transition group-hover:border-emerald-400 sm:h-[76px] sm:w-[76px] dark:border-[#24323B] ${mediaSrc ? 'bg-[#F4F6F8] dark:bg-[#111B21]' : accentCls}`}>
                                    {mediaSrc ? (
                                      <img
                                        src={mediaSrc}
                                        alt={c.name}
                                        referrerPolicy="no-referrer"
                                        className="h-full w-full rounded-lg object-cover transition group-hover:scale-105"
                                      />
                                    ) : (
                                      <CatIcon className="h-7 w-7 transition group-hover:scale-110" />
                                    )}
                                  </div>
                                  <span className="line-clamp-2 text-[10.5px] font-bold leading-tight text-slate-800 dark:text-slate-200">
                                    {c.name}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </section>
                    );

                  case 'buyer_protection':
                    return (
                      <section key={key} className="bg-white px-3 pb-4 pt-1 sm:px-4 dark:bg-[#0B141A]">
                        <div className="mx-auto max-w-7xl">
                          <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#E6F8EA] px-3 py-3 dark:bg-[#0C261B]">
                            <div className="flex min-w-0 items-center gap-2">
                              <ShieldCheck className="h-8 w-8 shrink-0 fill-[#16A34A] text-white" />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-black text-[#06281E] sm:text-[13px] dark:text-emerald-200">
                                  NEXUS Buyer Protection
                                </p>
                                <p className="truncate text-[10px] font-semibold text-emerald-800 dark:text-emerald-300/80">
                                  Shop with Confidence
                                </p>
                              </div>
                            </div>
                            <div className="hidden h-7 w-px bg-emerald-300/70 sm:block dark:bg-emerald-700/60" />
                            <div className="hidden items-center gap-1.5 sm:flex">
                              <Package className="h-4.5 w-4.5 text-[#06281E] dark:text-emerald-300" />
                              <span className="text-[11px] font-bold text-[#06281E] dark:text-emerald-200">
                                Easy Return
                              </span>
                            </div>
                            <div className="hidden h-7 w-px bg-emerald-300/70 sm:block dark:bg-emerald-700/60" />
                            <div className="hidden items-center gap-1.5 sm:flex">
                              <Headphones className="h-4.5 w-4.5 text-[#06281E] dark:text-emerald-300" />
                              <span className="text-[11px] font-bold text-[#06281E] dark:text-emerald-200">
                                24/7 Support
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => pushNav({ view: 'tab', tab: 'account', buyerSection: 'help' })}
                              aria-label="Learn about Buyer Protection and Support"
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#16A34A] text-white shadow transition hover:bg-[#15803D]"
                            >
                              <ArrowRight className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </section>
                    );

                  case 'vouchers': {
                    if (homeVouchers.length === 0) return null;
                    const claimedUpperSet = new Set(claimedVoucherCodes.map((c) => c.toUpperCase()));
                    const unclaimedHomeVouchers = homeVouchers.filter(
                      (v) => !v.claimed && !claimedUpperSet.has(v.code.toUpperCase()) && !v.isUsedUpByMe
                    );
                    return (
                      <section key={key} className="px-3 pt-3 sm:px-4">
                        <div className="mx-auto max-w-7xl rounded-2xl bg-white p-3.5 shadow-[0_1px_4px_rgba(0,0,0,0.04)] dark:bg-[#111B21]">
                          <div className="mb-2.5 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <TicketPercent className="h-4.5 w-4.5 text-[#F85606]" />
                              <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">
                                Collectible Vouchers
                              </h2>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setVoucherModalFilter(unclaimedHomeVouchers.length === 0 ? 'wallet' : 'all');
                                setOpenModal('vouchers');
                              }}
                              className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#F85606] hover:underline"
                            >
                              {unclaimedHomeVouchers.length === 0 ? `My Wallet (${claimedUpperSet.size})` : 'View All'}{' '}
                              <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          {unclaimedHomeVouchers.length === 0 ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs dark:border-emerald-500/30 dark:bg-emerald-500/10">
                              <span className="font-semibold text-emerald-800 dark:text-[#25D366]">
                                All available vouchers have already been claimed to your wallet!
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setVoucherModalFilter('wallet');
                                  setOpenModal('vouchers');
                                }}
                                className="rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                              >
                                View My Wallet ({claimedUpperSet.size})
                              </button>
                            </div>
                          ) : (
                            <div className="flex gap-2.5 overflow-x-auto pb-1">
                              {unclaimedHomeVouchers.slice(0, 10).map((v) => (
                                <DarazVoucherTicket
                                  key={v.id}
                                  compact
                                  serverOffsetMs={voucherServerOffsetMs}
                                  coupon={{
                                    ...v,
                                    claimed: false,
                                    storeName: v.sellerStoreName,
                                    isFreeDelivery: v.scope === 'free_delivery',
                                  }}
                                  currency={currency}
                                  exchangeRate={exchangeRate}
                                  claiming={claimingVoucherCode === v.code}
                                  onAction={async () => {
                                    setClaimingVoucherCode(v.code);
                                    try {
                                      const res = await claimVoucherApi(v.code);
                                      if (typeof res.serverTimeMs === 'number' && res.serverTimeMs > 0) {
                                        setVoucherServerOffsetMs(res.serverTimeMs - Date.now());
                                      }
                                      const nextCodes = res.claimedCodes || [...claimedVoucherCodes, v.code.toUpperCase()];
                                      const nextSet = new Set(nextCodes.map((c) => c.toUpperCase()));
                                      setClaimedVoucherCodes(nextCodes);
                                      setHomeVouchers((prev) =>
                                        prev.map((hv) => ({
                                          ...hv,
                                          claimed: Boolean(hv.claimed) || nextSet.has(hv.code.toUpperCase()),
                                        }))
                                      );
                                      showToast(`Voucher ${v.code} claimed! Find it anytime in My Wallet.`);
                                    } catch (err) {
                                      const msg = err instanceof Error ? err.message : 'Unable to claim voucher.';
                                      showToast(msg);
                                      if (msg.toLowerCase().includes('already claimed')) {
                                        setClaimedVoucherCodes((prev) =>
                                          Array.from(new Set([...prev, v.code.toUpperCase()]))
                                        );
                                        setHomeVouchers((prev) =>
                                          prev.map((hv) =>
                                            hv.code.toUpperCase() === v.code.toUpperCase() ? { ...hv, claimed: true } : hv
                                          )
                                        );
                                      }
                                    } finally {
                                      setClaimingVoucherCode(null);
                                    }
                                  }}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      </section>
                    );
                  }

                  case 'live_shopping':
                    if (liveSessions.length === 0) return null;
                    return (
                      <section key={key} className="px-3 pt-3 sm:px-4">
                        <div className="mx-auto max-w-7xl rounded-2xl border border-rose-200 bg-gradient-to-r from-rose-50 via-orange-50 to-amber-50 p-3.5 dark:border-rose-500/30 dark:from-[#1F1218] dark:to-[#111B21]">
                          <div className="mb-2 flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-rose-600 dark:text-rose-400">
                              <Radio className="h-4 w-4 animate-pulse" /> LIVE SHOPPING NOW ({liveSessions.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => setLiveModalState({ open: true, mode: 'watch' })}
                              className="text-xs font-bold text-[#F85606] hover:underline"
                            >
                              Watch All
                            </button>
                          </div>
                          <div className="flex gap-2.5 overflow-x-auto pb-1">
                            {liveSessions.map((sess) => (
                              <button
                                key={sess.sessionId}
                                type="button"
                                onClick={() =>
                                  setLiveModalState({ open: true, mode: 'watch', sessionId: sess.sessionId })
                                }
                                className="flex w-60 shrink-0 items-center gap-2.5 rounded-xl bg-white p-2.5 text-left shadow-sm dark:bg-[#0B141A]"
                              >
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
                                  <Radio className="h-5 w-5" />
                                </div>
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-bold text-slate-900 dark:text-white">{sess.title}</p>
                                  <p className="truncate text-[10px] text-slate-500">
                                    {sess.sellerStoreName} • {sess.viewerCount} watching
                                  </p>
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      </section>
                    );

                  case 'stores':
                    if (combinedStores.length === 0) return null;
                    return (
                      <section key={key} className="px-3 pt-3 sm:px-4">
                        <div className="mx-auto max-w-7xl rounded-2xl bg-white p-3.5 shadow-[0_1px_4px_rgba(0,0,0,0.04)] dark:bg-[#111B21]">
                          <div className="mb-2.5 flex items-center justify-between">
                            <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">
                              Official &amp; Verified Stores
                            </h2>
                            <button
                              type="button"
                              onClick={() => setOpenModal('mall')}
                              className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-700 hover:underline dark:text-[#32E36E]"
                            >
                              Visit Mall <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="flex gap-2.5 overflow-x-auto pb-1">
                            {combinedStores.map((s) => (
                              <div
                                key={s.sellerId}
                                className="flex w-[224px] shrink-0 items-center justify-between gap-2 rounded-xl border border-slate-100 bg-[#FAFAFA] p-2.5 transition hover:border-emerald-400/60 dark:border-[#24323B] dark:bg-[#0B141A]"
                              >
                                <button
                                  type="button"
                                  onClick={() => pushNav({ view: 'store', sellerId: s.sellerId })}
                                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                                >
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-[#32E36E]">
                                    {s.logoUrl && !failedStoreLogos[s.sellerId] ? (
                                      <img
                                        src={s.logoUrl}
                                        alt={s.storeName}
                                        referrerPolicy="no-referrer"
                                        onError={() => setFailedStoreLogos((prev) => ({ ...prev, [s.sellerId]: true }))}
                                        className="h-full w-full object-cover"
                                      />
                                    ) : (
                                      <Store className="h-5 w-5" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1">
                                      <span className="truncate text-xs font-bold text-slate-900 dark:text-white">{s.storeName}</span>
                                      {s.verifiedBadge && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />}
                                    </div>
                                    <p className="text-[10.5px] text-slate-500 dark:text-[#8696A0]">
                                      {s.totalProductsCount} items • {s.followersCount} followers
                                    </p>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (firebaseUser && s.ownerUid === firebaseUser.uid) {
                                      pushNav({ view: 'chat', target: null });
                                      return;
                                    }
                                    pushNav({
                                      view: 'chat',
                                      target: {
                                        peerUid: s.ownerUid,
                                        peerName: s.storeName,
                                        peerAvatar: s.logoUrl,
                                        sellerId: s.sellerId,
                                        storeName: s.storeName,
                                        verifiedSeller: s.verifiedBadge,
                                        roleLabel: 'Verified Seller',
                                      },
                                    });
                                  }}
                                  aria-label={`Chat with ${s.storeName}`}
                                  title={`Chat with ${s.storeName}`}
                                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 transition hover:bg-emerald-600 hover:text-white dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-[#32E36E]"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      </section>
                    );

                  case 'discovery':
                    return (
                      <React.Fragment key={key}>
                      <MarketplaceAdStrip ads={activeAds} placement="inline_feed" onAction={handleAdAction} />
                      <section className="px-3 pt-4 sm:px-4">
                        <div className="mx-auto max-w-7xl space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex gap-1.5 overflow-x-auto pb-1">
                              {(
                                [
                                  { id: 'recommended', label: 'Recommended For You' },
                                  { id: 'best_selling', label: 'Best Selling' },
                                  { id: 'new_arrivals', label: 'New Arrivals' },
                                  { id: 'top_rated', label: 'Top Rated' },
                                  { id: 'official_mall', label: 'Official Mall' },
                                  { id: 'followed', label: 'Followed Sellers' },
                                  { id: 'recent', label: 'Recently Viewed' },
                                ] as const
                              ).map((t) => (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() => setHomeCatalogTab(t.id)}
                                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                                    homeCatalogTab === t.id
                                      ? 'bg-[#0B3E2E] text-[#32E36E] shadow-sm'
                                      : 'bg-white text-slate-600 hover:bg-emerald-50 dark:bg-[#111B21] dark:text-slate-300 dark:hover:bg-[#202C33]'
                                  }`}
                                >
                                  {t.label}
                                </button>
                              ))}
                            </div>
                            {products.length > 0 && (
                              <button
                                type="button"
                                onClick={() => pushNav({ view: 'tab', tab: 'search' })}
                                className="inline-flex items-center gap-0.5 text-xs font-bold text-emerald-700 hover:underline dark:text-[#32E36E]"
                              >
                                View all <ChevronRight className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>

                          {catalogError && products.length === 0 ? (
                            <div className="rounded-2xl border border-rose-200 bg-white p-8 text-center dark:border-rose-500/30 dark:bg-[#111B21]">
                              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{catalogError}</p>
                              <button
                                type="button"
                                onClick={() => void refreshCatalog()}
                                className="mt-3 rounded-xl bg-[#0B3E2E] px-5 py-2 text-xs font-bold text-[#32E36E]"
                              >
                                Retry Loading Products
                              </button>
                            </div>
                          ) : catalogLoading && products.length === 0 ? (
                            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                              {Array.from({ length: 12 }).map((_, idx) => (
                                <div key={idx} className="h-60 animate-pulse rounded-xl bg-white dark:bg-[#111B21]" />
                              ))}
                            </div>
                          ) : products.length === 0 ? (
                            <div className="rounded-2xl border border-dashed border-emerald-200 bg-white p-10 text-center dark:border-[#2A3942] dark:bg-[#111B21]">
                              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E6F8EA] text-[#16A34A] dark:bg-emerald-500/15">
                                <Store className="h-6 w-6" />
                              </div>
                              <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
                                No live products yet
                              </h3>
                              <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-[#8696A0]">
                                Zero placeholder products are shown here. Live products appear once approved sellers publish inventory.
                              </p>
                              {(accountSummary?.isAdmin ||
                                accountSummary?.seller ||
                                accountSummary?.application ||
                                accountSummary?.policies?.sellerRegistrationEnabled === true) && (
                                <button
                                  type="button"
                                  onClick={() => void applyPortalDestination('seller')}
                                  className="mt-5 rounded-xl bg-[#0B3E2E] px-6 py-2.5 text-xs font-bold text-[#32E36E] shadow-sm hover:bg-[#093829]"
                                >
                                  Open Seller Center
                                </button>
                              )}
                            </div>
                          ) : activeCatalogGrid.length === 0 ? (
                            <div className="rounded-2xl bg-white p-8 text-center text-xs text-slate-500 dark:bg-[#111B21] dark:text-[#8696A0]">
                              {homeCatalogTab === 'followed'
                                ? 'Follow stores to see their latest products here.'
                                : homeCatalogTab === 'recent'
                                  ? 'Browse products to build your recently viewed list.'
                                  : 'No matching products in this tab yet.'}
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                              {activeCatalogGrid.map((p) => (
                                <MarketplaceProductCard
                                  key={p.id}
                                  product={p}
                                  currency={currency}
                                  exchangeRate={exchangeRate}
                                  wishlisted={wishlistedIds.includes(p.id)}
                                  onOpen={(id) => pushNav({ view: 'product', productId: id })}
                                  onToggleWishlist={handleToggleWishlist}
                                  onQuickAddCart={(prod) => void handleAddToCart(prod, 1, {})}
                                  onChatSeller={handleChatProductSeller}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      </section>
                      </React.Fragment>
                    );

                  default:
                    return null;
                }
              };

              return (
                <div className="pb-24">
                  {orderedSections.map((key) => renderSection(key))}
                  <div className="pt-3">
                    <MarketplaceAdStrip ads={activeAds} placement="home_bottom" onAction={handleAdAction} />
                  </div>
                </div>
              );
            })()
          ) : activeTab === 'categories' ? (
            <div className="mx-auto max-w-5xl space-y-4 p-4 pb-24 md:p-6">
              <div className="flex items-center justify-between">
                <h1 className="font-[var(--font-display)] text-lg font-extrabold text-slate-900 dark:text-white">
                  All Categories
                </h1>
                <button
                  type="button"
                  onClick={() => runSearch('', { category: 'all' })}
                  className="text-xs font-bold text-[#F85606] hover:underline"
                >
                  Browse All Products
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(bootstrap?.config.categories || []).map((c) => {
                  const CatIcon = resolveCategoryIcon(c.iconName, c.id);
                  const mediaSrc = c.imageUrl || categoryPreviewImage[c.id];
                  const accentCls = resolveCategoryAccent(c.id);
                  return (
                    <div
                      key={c.id}
                      className="flex flex-col gap-3 rounded-2xl border border-slate-200/70 bg-white p-4 text-left shadow-[0_1px_4px_rgba(0,0,0,0.03)] transition hover:border-emerald-400/70 dark:border-[#24323B] dark:bg-[#111B21]"
                    >
                      <button
                        type="button"
                        onClick={() => runSearch('', { category: c.id })}
                        className="flex items-start gap-3.5 text-left"
                      >
                        <div className={`flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl ${mediaSrc ? 'bg-[#F4F6F8] dark:bg-[#0B141A]' : accentCls}`}>
                          {mediaSrc ? (
                            <img
                              src={mediaSrc}
                              alt={c.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <CatIcon className="h-6 w-6" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{c.name}</p>
                            {typeof c.productCount === 'number' && (
                              <span className="shrink-0 text-[11px] font-semibold text-slate-400 dark:text-[#8696A0]">
                                {c.productCount} items
                              </span>
                            )}
                          </div>
                          {c.description && (
                            <p className="mt-0.5 line-clamp-1 text-xs text-slate-500 dark:text-[#8696A0]">
                              {c.description}
                            </p>
                          )}
                        </div>
                      </button>
                      {c.subcategories.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5 dark:border-[#24323B]">
                          {c.subcategories.map((sub) => (
                            <button
                              key={sub}
                              type="button"
                              onClick={() => runSearch(sub, { category: c.id })}
                              className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-emerald-100 hover:text-emerald-800 dark:bg-[#1A262E] dark:text-slate-300 dark:hover:bg-emerald-500/20 dark:hover:text-emerald-300"
                            >
                              {sub}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : activeTab === 'search' ? (
            <div className="mx-auto max-w-7xl space-y-3.5 p-3 pb-24 sm:p-4 md:p-5">
              <div className="space-y-2.5 rounded-2xl bg-white p-3 shadow-[0_1px_4px_rgba(0,0,0,0.04)] dark:bg-[#111B21]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedCategory}
                      onChange={(e) => setSelectedCategory(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-[#F85606] dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-100"
                    >
                      <option value="all">All Categories</option>
                      {(bootstrap?.config.categories || []).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-[#F85606] dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-100"
                    >
                      <option value="newest">Newest</option>
                      <option value="price_asc">Price: Low to High</option>
                      <option value="price_desc">Price: High to Low</option>
                      <option value="popular">Best Selling</option>
                      <option value="rating">Top Rated</option>
                      <option value="discount">Biggest Discount</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      value={minPriceInput}
                      onChange={(e) => setMinPriceInput(e.target.value)}
                      placeholder="Min ৳"
                      aria-label="Minimum price"
                      className="w-20 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-[#F85606] dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-100"
                    />
                    <input
                      type="number"
                      min="0"
                      value={maxPriceInput}
                      onChange={(e) => setMaxPriceInput(e.target.value)}
                      placeholder="Max ৳"
                      aria-label="Maximum price"
                      className="w-20 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-[#F85606] dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-100"
                    />
                    {(searchQuery || selectedCategory !== 'all' || searchSection || minPriceInput || maxPriceInput) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSelectedCategory('all');
                          setSearchSection('');
                          setMinPriceInput('');
                          setMaxPriceInput('');
                        }}
                        className="rounded-lg bg-orange-50 px-2.5 py-1.5 text-[11px] font-bold text-[#F85606] dark:bg-[#F85606]/15"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">
                    {searchLoading ? 'Searching...' : `${searchResults.length} results`}
                  </span>
                </div>

                {/* Daraz-style quick filter chips */}
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: '', label: 'All Deals' },
                    { id: 'flash_sale', label: 'Flash Sale' },
                    { id: 'best_sellers', label: 'Best Sellers' },
                    { id: 'deals', label: 'Discounted' },
                    { id: 'new_arrivals', label: 'New Arrivals' },
                    { id: 'daily_deals', label: 'Daily Deals' },
                  ].map((chip) => (
                    <button
                      key={chip.id || 'all'}
                      type="button"
                      onClick={() => setSearchSection(chip.id)}
                      className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        searchSection === chip.id
                          ? 'border-[#F85606] bg-[#F85606] text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-[#F85606]/50 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-300'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>

              {suggestions.length > 0 && searchQuery.trim() && (
                <div className="flex flex-wrap gap-1.5">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => runSearch(s)}
                      className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium hover:border-[#F85606] hover:text-[#F85606] dark:border-[#2A3942] dark:bg-[#111B21]"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}

              {searchError ? (
                <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 py-10 text-center space-y-3">
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-300">{searchError}</p>
                  <button
                    type="button"
                    onClick={() => setSearchRetryTick((t) => t + 1)}
                    className="rounded-xl bg-[#F85606] px-4 py-2 text-xs font-bold text-white"
                  >
                    Retry Search
                  </button>
                </div>
              ) : searchLoading && searchResults.length === 0 ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {Array.from({ length: 10 }).map((_, idx) => (
                    <div key={idx} className="h-60 animate-pulse rounded-xl bg-white dark:bg-[#111B21]" />
                  ))}
                </div>
              ) : searchResults.length === 0 ? (
                <div className="rounded-2xl bg-white py-14 text-center shadow-[0_1px_4px_rgba(0,0,0,0.04)] dark:bg-[#111B21]">
                  <Search className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
                  <p className="mt-2 text-xs font-medium text-slate-500 dark:text-[#8696A0]">
                    No products match your search filters yet.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {searchResults.map((p) => (
                    <MarketplaceProductCard
                      key={p.id}
                      product={p}
                      currency={currency}
                      exchangeRate={exchangeRate}
                      wishlisted={wishlistedIds.includes(p.id)}
                      onOpen={(id) => pushNav({ view: 'product', productId: id })}
                      onToggleWishlist={handleToggleWishlist}
                      onQuickAddCart={(prod) => void handleAddToCart(prod, 1, {})}
                      onChatSeller={handleChatProductSeller}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : activeTab === 'cart' && bootstrap ? (
            <MarketplaceCartCheckout
              items={cartItems}
              config={bootstrap.config}
              gateways={bootstrap.gateways}
              currency={currency}
              savedAddresses={savedAddresses}
              defaultName={effectiveUserName}
              defaultEmail={effectiveUserEmail}
              coinsBalance={coinsBalance}
              claimedVoucherCodes={claimedVoucherCodes}
              onVoucherClaimed={(codes) => {
                const upperSet = new Set(codes.map((c) => c.toUpperCase()));
                setClaimedVoucherCodes(codes);
                setHomeVouchers((prev) =>
                  prev.map((hv) => ({ ...hv, claimed: Boolean(hv.claimed) || upperSet.has(hv.code.toUpperCase()) }))
                );
              }}
              catalogProducts={products}
              initialGiftMode={checkoutGiftMode}
              onCartChange={setCartItems}
              onOrderComplete={() => {
                setCheckoutGiftMode(false);
                void refreshCatalog();
                showToast('Order placed! View it in Account → My Orders.');
              }}
              onContinueShopping={() => pushNav({ view: 'tab', tab: 'home' })}
              onViewOrders={() =>
                pushNav({ view: 'tab', tab: 'account', buyerSection: 'orders', buyerOrderFilter: 'all' })
              }
              onToast={showToast}
            />
          ) : (
            <MarketplaceBuyerAccount
              currency={currency}
              exchangeRate={exchangeRate}
              userName={effectiveUserName}
              userEmail={effectiveUserEmail}
              userAvatar={userAvatar}
              coinsBalance={coinsBalance}
              activeSection={
                currentStep.view === 'tab' && currentStep.tab === 'account'
                  ? currentStep.buyerSection || 'overview'
                  : 'overview'
              }
              activeOrderFilter={
                currentStep.view === 'tab' && currentStep.tab === 'account'
                  ? currentStep.buyerOrderFilter || 'all'
                  : 'all'
              }
              onSectionChange={(section, orderFilter) => {
                pushNav({
                  view: 'tab',
                  tab: 'account',
                  buyerSection: section,
                  buyerOrderFilter: orderFilter || 'all',
                });
              }}
              onOrderFilterChange={(filter) => {
                replaceTopNav({
                  view: 'tab',
                  tab: 'account',
                  buyerSection: 'orders',
                  buyerOrderFilter: filter,
                });
              }}
              onSectionBack={handleStepBack}
              onBackHome={handleStepBack}
              onOpenProduct={(id) => pushNav({ view: 'product', productId: id })}
              onOpenStore={(sid) => pushNav({ view: 'store', sellerId: sid })}
              onOpenSellerStudio={() => void applyPortalDestination('seller')}
              onOpenDeliveryPanel={() => pushNav({ view: 'delivery_panel' })}
              onOpenMarketplaceInbox={() => pushNav({ view: 'chat', target: null })}
              onOpenCoins={() => setOpenModal('coins')}
              onOpenVouchers={() => setOpenModal('vouchers')}
              onOpenAffiliate={() => setOpenModal('affiliate')}
              onOpenGiftCenter={() => setOpenModal('gifts')}
              onOpenCompare={() => setOpenModal('compare')}
              onOpenSubscription={() => {
                onClose();
                onOpenSubscription?.();
              }}
              onOpenSupport={() => {
                onClose();
                onStartSellerChat({
                  uid: '__support__',
                  name: 'NEXUS Marketplace Support',
                  contextText: 'Buyer Customer Support Inquiry',
                });
              }}
              onToggleWishlist={handleToggleWishlist}
              onAskSellerByUid={(sellerUid, sellerName, refText, meta) => {
                pushNav({
                  view: 'chat',
                  target: {
                    peerUid: sellerUid,
                    peerName: meta?.storeName || sellerName,
                    sellerId: meta?.sellerId,
                    storeName: meta?.storeName || sellerName,
                    roleLabel: 'Verified Seller',
                    contextText: refText,
                    product: meta?.product || null,
                    orderContext: meta?.orderId
                      ? {
                          orderId: meta.orderId,
                          groupId: meta.groupId,
                          storeName: meta.storeName,
                        }
                      : null,
                  },
                });
              }}
              onToast={showToast}
            />
          )}
        </main>

        {/* Floating Compare Tray Pill */}
        {compareProducts.length > 0 &&
          currentStep.view !== 'admin_panel' &&
          currentStep.view !== 'chat' && (
          <button
            type="button"
            onClick={() => setOpenModal('compare')}
            className="fixed bottom-20 right-4 z-[110] inline-flex items-center gap-2 rounded-full bg-[#061812] px-4 py-2.5 text-xs font-extrabold text-white shadow-xl ring-2 ring-[#25D366]/60 hover:bg-[#0D2E22]"
          >
            <Scale className="h-4 w-4 text-[#25D366]" /> Compare ({compareProducts.length})
          </button>
        )}

        {/* Fixed 5-Tab Dark Emerald Bottom Navigation matching reference design */}
        {currentStep.view !== 'admin_panel' &&
          currentStep.view !== 'seller_studio' &&
          currentStep.view !== 'chat' && (
          <nav className="shrink-0 border-t border-white/10 bg-[#081F19] px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_14px_rgba(0,0,0,0.22)]">
            <div className="mx-auto grid max-w-2xl grid-cols-5">
              {([
                { id: 'home', label: 'Home', icon: Home },
                { id: 'categories', label: 'Categories', icon: Grid },
                { id: 'cart', label: 'Cart', icon: ShoppingCart, badge: cartCount },
                { id: 'orders', label: 'Orders', icon: Package },
                { id: 'account', label: 'Account', icon: User },
              ] as const).map((item) => {
                const Icon = item.icon;
                const isOrdersView =
                  currentStep.view === 'tab' &&
                  currentStep.tab === 'account' &&
                  currentStep.buyerSection === 'orders';
                const active =
                  item.id === 'orders'
                    ? isOrdersView
                    : item.id === 'account'
                      ? currentStep.view === 'tab' && activeTab === 'account' && !isOrdersView
                      : currentStep.view === 'tab' && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSearchDropdownOpen(false);
                      if (item.id === 'orders') {
                        pushNav({
                          view: 'tab',
                          tab: 'account',
                          buyerSection: 'orders',
                          buyerOrderFilter: 'all',
                        });
                      } else {
                        pushNav({ view: 'tab', tab: item.id });
                      }
                    }}
                    className={`relative flex flex-col items-center gap-0.5 py-2.5 text-[10.5px] font-bold transition ${
                      active ? 'text-[#32E36E]' : 'text-slate-300/80 hover:text-white'
                    }`}
                  >
                    <Icon className={`h-5 w-5 ${active ? 'fill-[#32E36E]/20' : ''}`} />
                    <span>{item.label}</span>
                    {active && (
                      <span className="absolute bottom-0.5 h-[3px] w-10 rounded-full bg-[#32E36E]" />
                    )}
                    {'badge' in item && item.badge && item.badge > 0 ? (
                      <span className="absolute right-[22%] top-1.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-[#EF4444] px-1 text-[9px] font-black text-white tabular-nums shadow">
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </nav>
        )}

        {/* Pro Max Feature Modals */}
        {openModal === 'coins' && (
          <MarketplaceCoinsModal
            onClose={() => setOpenModal(null)}
            currency={currency}
            exchangeRateUsdToBdt={exchangeRate}
            onCoinsUpdated={(b) => setCoinsBalance(b)}
            onToast={showToast}
          />
        )}
        {openModal === 'vouchers' && (
          <MarketplaceVoucherCenterModal
            onClose={() => {
              setOpenModal(null);
              setVoucherModalFilter('all');
            }}
            initialFilter={voucherModalFilter}
            currency={currency}
            exchangeRateUsdToBdt={exchangeRate}
            onVoucherClaimed={(codes) => {
              const upperSet = new Set(codes.map((c) => c.toUpperCase()));
              setClaimedVoucherCodes(codes);
              setHomeVouchers((prev) =>
                prev.map((hv) => ({ ...hv, claimed: Boolean(hv.claimed) || upperSet.has(hv.code.toUpperCase()) }))
              );
            }}
            onApplyVoucherCode={() => {
              setOpenModal(null);
              setVoucherModalFilter('all');
              void refreshCatalog();
              pushNav({ view: 'tab', tab: 'cart' });
            }}
            onToast={showToast}
          />
        )}
        {openModal === 'mall' && (
          <MarketplaceOfficialMallModal
            onClose={() => setOpenModal(null)}
            currency={currency}
            exchangeRateUsdToBdt={exchangeRate}
            onOpenStore={(sid) => {
              setOpenModal(null);
              pushNav({ view: 'store', sellerId: sid });
            }}
            onOpenProduct={(p) => {
              setOpenModal(null);
              pushNav({ view: 'product', productId: p.id });
            }}
            onToast={showToast}
          />
        )}
        {openModal === 'gifts' && (
          <MarketplaceGiftCenterModal
            onClose={() => setOpenModal(null)}
            currency={currency}
            exchangeRateUsdToBdt={exchangeRate}
            onOpenProduct={(p) => {
              setOpenModal(null);
              pushNav({ view: 'product', productId: p.id });
            }}
            onSendAsGift={(p) => {
              setOpenModal(null);
              setCheckoutGiftMode(true);
              void handleBuyNow(p, 1, {});
            }}
            onToast={showToast}
          />
        )}
        {openModal === 'affiliate' && (
          <MarketplaceAffiliateModal
            onClose={() => setOpenModal(null)}
            currency={currency}
            exchangeRateUsdToBdt={exchangeRate}
            onToast={showToast}
          />
        )}
        {openModal === 'compare' && (
          <MarketplaceCompareModal
            onClose={() => setOpenModal(null)}
            products={compareProducts}
            currency={currency}
            exchangeRateUsdToBdt={exchangeRate}
            onRemoveCompare={(id) => setCompareProducts((prev) => prev.filter((x) => x.id !== id))}
            onAddToCart={(p) => void handleAddToCart(p, 1, {})}
            onOpenProduct={(p) => {
              setOpenModal(null);
              pushNav({ view: 'product', productId: p.id });
            }}
            onToast={showToast}
          />
        )}
        {(openModal === 'ai_assistant' || openModal === 'ai_image') && (
          <MarketplaceAiToolsModal
            initialTab={openModal === 'ai_image' ? 'image' : 'assistant'}
            onClose={() => setOpenModal(null)}
            currency={currency}
            exchangeRateUsdToBdt={exchangeRate}
            onOpenProduct={(p) => {
              setOpenModal(null);
              pushNav({ view: 'product', productId: p.id });
            }}
            onAddToCart={(p) => void handleAddToCart(p, 1, {})}
            onToast={showToast}
          />
        )}
        {liveModalState.open && (
          <MarketplaceLiveShoppingModal
            currentUserUid={firebaseUser.uid}
            currentUserName={effectiveUserName}
            seller={liveModalState.seller || accountSummary?.seller || null}
            sellerProducts={liveModalState.sellerProducts || []}
            isAdmin={Boolean(accountSummary?.isAdmin)}
            initialMode={liveModalState.mode}
            initialSessionId={liveModalState.sessionId || null}
            currency={currency}
            exchangeRateUsdToBdt={exchangeRate}
            onAddToCart={(p) => void handleAddToCart(p, 1, {})}
            onBuyNow={(p) => void handleBuyNow(p, 1, {})}
            onClose={() => {
              setLiveModalState({ open: false, mode: 'watch' });
              void refreshCatalog();
            }}
            onToast={showToast}
          />
        )}

        {entryIntroOpen && (
          <MarketplaceEntryIntro
            isOpen={entryIntroOpen}
            onComplete={markIntroSeen}
            onSkip={markIntroSeen}
          />
        )}

        {verifyModalState.open && (
          <MarketplaceOrderVerifyModal
            initialToken={verifyModalState.token}
            initialCode={verifyModalState.code}
            onClose={() => setVerifyModalState({ open: false })}
            onOpenInvoice={(oid) => setQuickInvoiceOrderId(oid)}
          />
        )}

        {quickInvoiceOrderId && (
          <MarketplaceInvoiceModal
            orderId={quickInvoiceOrderId}
            onClose={() => setQuickInvoiceOrderId(null)}
            onToast={showToast}
            onVerifyOrder={(code) => setVerifyModalState({ open: true, code })}
          />
        )}

        {/* Mandatory Post-Auth Non-OTP Mobile Number Gate */}
        {firebaseUser &&
          !accountLoading &&
          accountSummary &&
          !accountSummary.isAdmin &&
          !accountSummary.buyer?.phone && (
            <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (savingMissingMobile) return;
                  setMissingMobileError('');
                  const cleaned = missingMobileInput.trim().replace(/[\s\-().]/g, '');
                  const candidate = cleaned.startsWith('+880')
                    ? cleaned.slice(4)
                    : cleaned.startsWith('880') && cleaned.length >= 12
                      ? cleaned.slice(3)
                      : cleaned;
                  const check = validateLocalPhone(COUNTRY_OPTIONS[0], candidate);
                  if (!check.valid) {
                    setMissingMobileError(check.error || 'Enter a valid Bangladesh mobile number (+880).');
                    return;
                  }
                  setSavingMissingMobile(true);
                  try {
                    await updateBuyerProfile({ phone: check.e164 });
                    await Promise.all([loadAccountSummary(), refreshCatalog()]);
                    showToast('Mobile number saved.');
                  } catch (err) {
                    setMissingMobileError(err instanceof Error ? err.message : 'Unable to save mobile number.');
                  } finally {
                    setSavingMissingMobile(false);
                  }
                }}
                className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#24323B] dark:bg-[#111B21]"
              >
                <div className="space-y-1">
                  <h2 className="font-[var(--font-display)] text-base font-extrabold text-slate-900 dark:text-white">
                    Complete Your Mobile Number
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                    A valid Bangladesh mobile number is required for delivery tracking and courier handovers. Saved immediately with no OTP step.
                  </p>
                </div>
                {missingMobileError && (
                  <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                    {missingMobileError}
                  </p>
                )}
                <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus-within:border-[#00A859] dark:border-[#2A3942] dark:bg-[#0B141A]">
                  <span className="flex items-center border-r border-slate-200 bg-slate-100 px-3 text-xs font-bold text-slate-600 dark:border-[#2A3942] dark:bg-[#162127] dark:text-slate-300">
                    +880
                  </span>
                  <input
                    type="tel"
                    required
                    autoFocus
                    value={missingMobileInput}
                    onChange={(e) => {
                      setMissingMobileInput(e.target.value);
                      if (missingMobileError) setMissingMobileError('');
                    }}
                    placeholder="01XXXXXXXXX"
                    className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-xs outline-none tabular-nums"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleMarketplaceSignOut()}
                    className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-[#8696A0]"
                  >
                    Sign Out
                  </button>
                  <button
                    type="submit"
                    disabled={savingMissingMobile}
                    className="rounded-xl bg-[#00A859] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#008E4B] disabled:opacity-60"
                  >
                    {savingMissingMobile ? 'Saving...' : 'Save & Continue'}
                  </button>
                </div>
              </form>
            </div>
          )}

        {/* Transient Toast */}
        {toast && (
          <div className="pointer-events-none fixed bottom-20 left-1/2 z-[145] -translate-x-1/2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-xl dark:bg-[#202C33]">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
};
