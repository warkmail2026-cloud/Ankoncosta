import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Award,
  Bell,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Copy,
  CreditCard,
  Crown,
  FileText,
  Filter,
  Gamepad2,
  Gift,
  History,
  Home,
  Info,
  KeyRound,
  Landmark,
  Layers,
  Loader2,
  Lock,
  Palette,
  QrCode,
  RefreshCw,
  ScanLine,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Trophy,
  Unlock,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  DEFAULT_NEXUS_BANK_CONFIG,
  NexusBankAccount,
  NexusBankCard,
  NexusBankCatalogCard,
  NexusBankConfig,
  NexusBankNotification,
  NexusBankPurchase,
  NexusBankTransaction,
  NexusCardCategory,
  SubscriptionPlanId,
} from '../../types';
import {
  computeDiscountedPrice,
  convertXpToBankBalance,
  createBankIdempotencyKey,
  executeNexusP2PTransfer,
  fetchNexusBankWorkspace,
  formatBankCurrency,
  formatBankDateTime,
  formatCardValidityRemaining,
  markBankNotificationRead,
  NexusBankRecipientItem,
  revealBankCardNumber,
  searchBankRecipients,
  subscribeNexusBankRealtime,
  toggleBankCardLock,
  updateBankCardAppearance,
  updateBankSettings,
} from '../../services/nexusBankService';
import {
  BillingStatusResponse,
  formatBdt,
  formatPlanCountdown,
  formatPlanDate,
} from '../../services/planPaymentService';
import { NexusBankCardVisual } from './NexusBankCardVisual';
import {
  NexusCardCheckoutModal,
  NexusCardCheckoutSuccessPayload,
} from './NexusCardCheckoutModal';
import {
  NexusBankQrModal,
  NexusBankQrModalMode,
  ScannedBankTransferIntent,
} from './NexusBankQrModal';
import { NexusBankStatementModal } from './NexusBankStatementModal';
import { NexusBankDepositModal } from './NexusBankDepositModal';
import { useBackOverlay } from '../../contexts/NavigationContext';

type BottomNavTab = 'home' | 'cards' | 'transfer' | 'rewards' | 'profile';
type CardsSubTab = 'my_cards' | 'store';
type TransferSubTab = 'send' | 'receive' | 'history';
type RewardsSectionFocus = 'xp_wallet' | 'gaming' | 'subscriptions';

interface NexusBankViewProps {
  isOpen: boolean;
  onClose: () => void;
  currentUid: string;
  currentName: string;
  currentEmail?: string;
  currentAvatar?: string;
  currentVerified?: boolean;
  isAdmin?: boolean;
  billingStatus?: BillingStatusResponse | null;
  onOpenAdminBank?: () => void;
  onOpenSubscriptionModal?: (initialPlan?: Exclude<SubscriptionPlanId, 'free'>) => void;
  onOpenSubscriptionDashboard?: () => void;
  onOpenGameHub?: () => void;
  onOpenPrivacySettings?: () => void;
  onOpenSecurityPasskeys?: () => void;
}

const TX_PAGE_SIZE = 10;

export const NexusBankView: React.FC<NexusBankViewProps> = ({
  isOpen,
  onClose,
  currentUid,
  currentName,
  currentEmail = '',
  currentAvatar = '',
  currentVerified = false,
  isAdmin = false,
  billingStatus = null,
  onOpenAdminBank,
  onOpenSubscriptionModal,
  onOpenSubscriptionDashboard,
  onOpenGameHub,
  onOpenPrivacySettings,
  onOpenSecurityPasskeys,
}) => {
  const [bottomTab, setBottomTab] = useState<BottomNavTab>('home');
  const [cardsSubTab, setCardsSubTab] = useState<CardsSubTab>('my_cards');
  const [transferSubTab, setTransferSubTab] = useState<TransferSubTab>('send');
  const [rewardsFocus, setRewardsFocus] = useState<RewardsSectionFocus>('xp_wallet');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);

  const [config, setConfig] = useState<NexusBankConfig>(DEFAULT_NEXUS_BANK_CONFIG);
  const [account, setAccount] = useState<NexusBankAccount | null>(null);
  const [catalog, setCatalog] = useState<NexusBankCatalogCard[]>([]);
  const [cards, setCards] = useState<NexusBankCard[]>([]);
  const [purchases, setPurchases] = useState<NexusBankPurchase[]>([]);
  const [transactions, setTransactions] = useState<NexusBankTransaction[]>([]);
  const [notifications, setNotifications] = useState<NexusBankNotification[]>([]);

  // Card Selection, Lock & Customization
  const [selectedCardId, setSelectedCardId] = useState<string>('');
  const [editNickname, setEditNickname] = useState('');
  const [editAccent, setEditAccent] = useState('default');
  const [editShowQr, setEditShowQr] = useState(true);
  const [savingAppearance, setSavingAppearance] = useState(false);
  const [togglingLockCardId, setTogglingLockCardId] = useState<string | null>(null);

  // Store Filters & Checkout Modal
  const [storeCategory, setStoreCategory] = useState<'all' | NexusCardCategory>('all');
  const [showCompareTiers, setShowCompareTiers] = useState(false);
  const [buyModalCard, setBuyModalCard] = useState<NexusBankCatalogCard | null>(null);
  const [renewModalCard, setRenewModalCard] = useState<NexusBankCard | null>(null);

  // QR & Statement Modals
  const [qrModalState, setQrModalState] = useState<{ open: boolean; mode: NexusBankQrModalMode }>({
    open: false,
    mode: 'scan',
  });
  const [statementOpen, setStatementOpen] = useState(false);
  const [depositModalOpen, setDepositModalOpen] = useState(false);

  // Transactions Filters & Detail Modal
  const [txSearch, setTxSearch] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState<string>('all');
  const [txStatusFilter, setTxStatusFilter] = useState<string>('all');
  const [txDateFilter, setTxDateFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [txPage, setTxPage] = useState(1);
  const [selectedTx, setSelectedTx] = useState<NexusBankTransaction | null>(null);

  // XP Conversion
  const [xpInput, setXpInput] = useState<string>('100');
  const [convertingXp, setConvertingXp] = useState(false);

  // Settings Busy
  const [savingSettings, setSavingSettings] = useState(false);

  // P2P Transfer State
  const [recipientQuery, setRecipientQuery] = useState('');
  const [recipientList, setRecipientList] = useState<NexusBankRecipientItem[]>([]);
  const [searchingRecipients, setSearchingRecipients] = useState(false);
  const [selectedRecipient, setSelectedRecipient] = useState<NexusBankRecipientItem | null>(null);
  const [p2pCurrency, setP2pCurrency] = useState<'nxc' | 'xp'>('xp');
  const [p2pAmount, setP2pAmount] = useState('100');
  const [p2pNote, setP2pNote] = useState('');
  const [isGiftPreset, setIsGiftPreset] = useState(false);
  const [transferringP2p, setTransferringP2p] = useState(false);

  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const profileNotificationsRef = useRef<HTMLDivElement | null>(null);

  const scrollTop = useCallback(() => {
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const notify = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  }, []);

  const checkoutOpen = Boolean(buyModalCard || renewModalCard);
  const anySubModalOpen =
    checkoutOpen || Boolean(selectedTx) || qrModalState.open || statementOpen || depositModalOpen;
  useBackOverlay(
    isOpen && checkoutOpen,
    () => {
      setBuyModalCard(null);
      setRenewModalCard(null);
    },
    'nexus-bank-buy'
  );
  useBackOverlay(isOpen && Boolean(selectedTx), () => setSelectedTx(null), 'nexus-bank-tx');
  useBackOverlay(isOpen && depositModalOpen, () => setDepositModalOpen(false), 'nexus-bank-deposit');
  useBackOverlay(isOpen && !anySubModalOpen, onClose, 'nexus-bank-view');

  useEffect(() => {
    const q = recipientQuery.trim();
    if (q.length < 2) {
      setRecipientList([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearchingRecipients(true);
      try {
        const list = await searchBankRecipients(q);
        setRecipientList(list);
      } catch {
        setRecipientList([]);
      } finally {
        setSearchingRecipients(false);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [recipientQuery]);

  const loadWorkspace = useCallback(
    async (silent = false) => {
      if (!currentUid) return;
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setErrorMsg('');
      try {
        const res = await fetchNexusBankWorkspace();
        setConfig(res.config);
        setAccount(res.account);
        setCatalog(res.catalog);
        setCards(res.cards);
        setPurchases(res.purchases);
        setTransactions(res.transactions);
        setNotifications(res.notifications);
        if (res.cards.length > 0) {
          const def =
            res.cards.find((c) => c.cardId === res.account.activeCardId) ||
            res.cards.find((c) => c.isDefault) ||
            res.cards[0];
          setSelectedCardId((prev) =>
            prev && res.cards.some((c) => c.cardId === prev) ? prev : def.cardId
          );
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load NEXUS BANK.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [currentUid]
  );

  useEffect(() => {
    if (!isOpen || !currentUid) return;
    void loadWorkspace(false);
    const unsub = subscribeNexusBankRealtime(currentUid, {
      onConfig: setConfig,
      onCatalog: setCatalog,
      onAccount: (acc) =>
        setAccount((prev) => (prev && prev.updatedAtMs > acc.updatedAtMs ? prev : acc)),
      onCards: (items) => {
        if (items.length > 0) setCards(items);
      },
      onPurchases: (items) => {
        if (items.length > 0) setPurchases(items);
      },
      onTransactions: (items) => {
        if (items.length > 0) setTransactions(items);
      },
      onNotifications: (items) => {
        if (items.length > 0) setNotifications(items);
      },
    });
    return unsub;
  }, [isOpen, currentUid, loadWorkspace]);

  const activeCard = useMemo(() => {
    if (cards.length === 0) return null;
    return (
      cards.find((c) => c.cardId === selectedCardId) ||
      cards.find((c) => c.isDefault) ||
      cards[0]
    );
  }, [cards, selectedCardId]);

  useEffect(() => {
    if (!activeCard) return;
    setEditNickname(activeCard.nicknameLabel || activeCard.title);
    setEditAccent(activeCard.customAccent || 'default');
    setEditShowQr(activeCard.showQrOnCard !== false);
  }, [activeCard?.cardId]);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const filteredCatalog = useMemo(() => {
    return catalog.filter((c) => (storeCategory === 'all' ? true : c.category === storeCategory));
  }, [catalog, storeCategory]);

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    return transactions.filter((t) => {
      if (txTypeFilter === 'xp_all') {
        if (
          t.xpDelta === 0 &&
          t.type !== 'xp_conversion' &&
          t.type !== 'xp_reward' &&
          !(t.type === 'p2p_send' && t.currency === 'XP') &&
          !(t.type === 'p2p_receive' && t.currency === 'XP')
        ) {
          return false;
        }
      } else if (txTypeFilter === 'p2p_all') {
        if (t.type !== 'p2p_send' && t.type !== 'p2p_receive') return false;
      } else if (txTypeFilter === 'subscription_all') {
        if (t.type !== 'subscription_purchase' && t.type !== 'subscription_renewal') return false;
      } else if (txTypeFilter !== 'all' && t.type !== txTypeFilter) {
        return false;
      }
      if (txStatusFilter !== 'all' && t.status !== txStatusFilter) return false;
      if (txDateFilter === 'today' && t.createdAtMs < startOfToday.getTime()) return false;
      if (txDateFilter === '7d' && now - t.createdAtMs > 7 * 86_400_000) return false;
      if (txDateFilter === '30d' && now - t.createdAtMs > 30 * 86_400_000) return false;
      if (q) {
        const hay = `${t.txId} ${t.description} ${t.counterparty} ${t.referenceId} ${t.type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, txSearch, txTypeFilter, txStatusFilter, txDateFilter]);

  const totalTxPages = Math.max(1, Math.ceil(filteredTransactions.length / TX_PAGE_SIZE));
  const pagedTransactions = useMemo(() => {
    const safePage = Math.min(txPage, totalTxPages);
    const start = (safePage - 1) * TX_PAGE_SIZE;
    return filteredTransactions.slice(start, start + TX_PAGE_SIZE);
  }, [filteredTransactions, txPage, totalTxPages]);

  const xpTransactions = useMemo(
    () =>
      transactions.filter(
        (t) =>
          t.xpDelta !== 0 ||
          t.type === 'xp_conversion' ||
          t.type === 'xp_reward' ||
          t.currency === 'XP'
      ),
    [transactions]
  );

  if (!isOpen) return null;

  const currencySymbol = config.currencySymbol || 'NXC';
  const currencyCode = config.currencyCode || 'NXC';
  const resolvedAccount: NexusBankAccount = account || {
    uid: currentUid,
    displayName: currentName,
    email: currentEmail,
    avatarUrl: currentAvatar,
    verified: currentVerified,
    balance: 0,
    currencyCode,
    currencySymbol,
    totalCredited: 0,
    totalDebited: 0,
    xpEarnedTotal: 0,
    xpAdminBonus: 0,
    xpConvertedTotal: 0,
    xpSpentTotal: 0,
    xpAvailable: 0,
    level: 1,
    activeCardId: '',
    status: 'active',
    notificationsEnabled: true,
    txAlertsEnabled: true,
    promoAlertsEnabled: true,
    memberSinceYear: new Date().getFullYear(),
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };

  const parsedXpAmount = Math.max(0, Math.floor(Number(xpInput) || 0));
  const previewCreditsFromXp =
    Math.round((parsedXpAmount / Math.max(1, config.xpPerCredit)) * 100) / 100;

  // Live Transfer Fee Breakdown (matches serverBank.ts exactly)
  const activeFeeFixed =
    p2pCurrency === 'nxc' ? config.nxcFeeFixed || 0 : config.xpFeeFixed || 0;
  const activeFeePercent =
    p2pCurrency === 'nxc' ? config.nxcFeePercent || 0 : config.xpFeePercent || 0;
  const rawTransferAmt = Math.max(0, Number(p2pAmount) || 0);
  const numericTransferAmt =
    p2pCurrency === 'xp'
      ? Math.round(rawTransferAmt)
      : Math.round(rawTransferAmt * 100) / 100;
  const calculatedTransferFee =
    p2pCurrency === 'xp'
      ? Math.max(0, Math.round(activeFeeFixed + (numericTransferAmt * activeFeePercent) / 100))
      : Math.round((activeFeeFixed + (numericTransferAmt * activeFeePercent) / 100) * 100) / 100;
  const totalTransferDeduction =
    p2pCurrency === 'xp'
      ? Math.round(numericTransferAmt + calculatedTransferFee)
      : Math.round((numericTransferAmt + calculatedTransferFee) * 100) / 100;

  // Subscription metadata derived cleanly from billingStatus
  const activeSubscription = billingStatus?.subscription;
  const activePlanName =
    billingStatus?.activePlanTier?.name ||
    (activeSubscription?.planId === 'vip'
      ? 'VIP Pass'
      : activeSubscription?.planId === 'blue_badge'
        ? 'Blue Verified'
        : 'Standard Member');
  const hasPaidSubscription =
    Boolean(activeSubscription) &&
    activeSubscription!.planId !== 'free' &&
    activeSubscription!.status === 'active' &&
    (!activeSubscription!.expiresAtMs || activeSubscription!.expiresAtMs > Date.now());
  const membershipDisplay = hasPaidSubscription
    ? `Lv.${resolvedAccount.level} • ${activePlanName}`
    : `Level ${resolvedAccount.level} Member`;

  const cardStatusText = !activeCard
    ? 'NOT ISSUED'
    : activeCard.status === 'suspended' && activeCard.lockedByUser
      ? 'LOCKED'
      : activeCard.status.toUpperCase();

  // Navigation Helpers
  const goHome = () => {
    setBottomTab('home');
    scrollTop();
  };

  const goCards = (sub: CardsSubTab = 'my_cards') => {
    setCardsSubTab(sub);
    setBottomTab('cards');
    scrollTop();
  };

  const goTransfer = (
    sub: TransferSubTab,
    options?: {
      currency?: 'nxc' | 'xp';
      gift?: boolean;
      txFilter?: string;
    }
  ) => {
    setTransferSubTab(sub);
    if (options?.currency) setP2pCurrency(options.currency);
    setIsGiftPreset(Boolean(options?.gift));
    if (options?.gift && !p2pNote.trim()) {
      setP2pNote('Gift XP');
    } else if (!options?.gift && p2pNote === 'Gift XP') {
      setP2pNote('');
    }
    if (options?.txFilter) {
      setTxTypeFilter(options.txFilter);
      setTxPage(1);
    }
    setBottomTab('transfer');
    scrollTop();
  };

  const goRewards = (focus: RewardsSectionFocus = 'xp_wallet') => {
    setRewardsFocus(focus);
    setBottomTab('rewards');
    scrollTop();
  };

  const goProfile = (scrollToAlerts = false) => {
    setBottomTab('profile');
    if (scrollToAlerts) {
      window.setTimeout(() => {
        profileNotificationsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    } else {
      scrollTop();
    }
  };

  // Handlers
  const handleRevealCardNumber = useCallback(async (cardId: string): Promise<string> => {
    try {
      const res = await revealBankCardNumber(cardId);
      return res.cardNumberFormatted;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to reveal virtual card number.', 'error');
      throw err;
    }
  }, []);

  const handleToggleCardLock = async (card: NexusBankCard | null) => {
    if (!card) {
      notify('Acquire a virtual card in the Card Store first.', 'error');
      goCards('store');
      return;
    }
    if (togglingLockCardId) return;
    const isSelfLocked = card.status === 'suspended' && Boolean(card.lockedByUser);
    if (card.status !== 'active' && !isSelfLocked) {
      notify(`Card cannot be toggled while status is ${card.status}.`, 'error');
      return;
    }
    const targetLocked = card.status === 'active';
    setTogglingLockCardId(card.cardId);
    try {
      const res = await toggleBankCardLock(card.cardId, targetLocked);
      setCards((prev) => prev.map((c) => (c.cardId === res.card.cardId ? res.card : c)));
      if (res.notification) {
        setNotifications((prev) => [res.notification!, ...prev]);
      }
      notify(
        targetLocked
          ? `${card.cardIdCode} locked. Unlock anytime from your dashboard.`
          : `${card.cardIdCode} unlocked and active.`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update card lock state.', 'error');
    } finally {
      setTogglingLockCardId(null);
    }
  };

  const handleExecuteP2pTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecipient || transferringP2p) return;
    const rawAmt = parseFloat(p2pAmount);
    const amt =
      p2pCurrency === 'xp' ? Math.round(rawAmt) : Math.round(rawAmt * 100) / 100;
    if (isNaN(amt) || amt <= 0) {
      notify('Please enter a valid transfer amount.', 'error');
      return;
    }
    setTransferringP2p(true);
    try {
      const finalNote = isGiftPreset && !p2pNote.trim() ? 'Gift XP' : p2pNote;
      const res = await executeNexusP2PTransfer({
        recipientUid: selectedRecipient.uid,
        currency: p2pCurrency,
        amount: amt,
        note: finalNote,
      });
      setAccount(res.senderAccount);
      notify(
        `Sent ${amt.toLocaleString()} ${p2pCurrency.toUpperCase()} to ${selectedRecipient.displayName}.`,
        'success'
      );
      setSelectedRecipient(null);
      setRecipientQuery('');
      setP2pAmount('100');
      setP2pNote('');
      setIsGiftPreset(false);
      void loadWorkspace(true);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Transfer failed.', 'error');
    } finally {
      setTransferringP2p(false);
    }
  };

  const handleConvertXp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (convertingXp) return;
    setConvertingXp(true);
    try {
      const key = createBankIdempotencyKey('xpconv');
      const res = await convertXpToBankBalance(parsedXpAmount, key);
      setAccount(res.account);
      setTransactions((prev) => [
        res.transaction,
        ...prev.filter((t) => t.txId !== res.transaction.txId),
      ]);
      setNotifications((prev) => [res.notification, ...prev]);
      notify(res.notification.message, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'XP conversion failed.', 'error');
    } finally {
      setConvertingXp(false);
    }
  };

  const handleCheckoutSuccess = (res: NexusCardCheckoutSuccessPayload) => {
    setAccount(res.account);
    if (res.catalogCard) {
      setCatalog((prev) =>
        prev.map((c) => (c.catalogId === res.catalogCard!.catalogId ? res.catalogCard! : c))
      );
    }
    setPurchases((prev) => [
      res.purchase,
      ...prev.filter((p) => p.purchaseId !== res.purchase.purchaseId),
    ]);
    setTransactions((prev) => [
      res.transaction,
      ...prev.filter((t) => t.txId !== res.transaction.txId),
    ]);
    setNotifications((prev) => [res.notification, ...prev]);
    if (res.card) {
      setCards((prev) => {
        const exists = prev.some((c) => c.cardId === res.card!.cardId);
        return exists
          ? prev.map((c) => (c.cardId === res.card!.cardId ? res.card! : c))
          : [res.card!, ...prev];
      });
      setSelectedCardId(res.card.cardId);
    }
    setBuyModalCard(null);
    setRenewModalCard(null);
    notify(res.notification.message, 'success');
    if (res.card && res.purchase.approvalStatus === 'approved') {
      goCards('my_cards');
    }
  };

  const handleSaveCardAppearance = async (makeDefault = false) => {
    if (!activeCard || savingAppearance) return;
    setSavingAppearance(true);
    try {
      const res = await updateBankCardAppearance(activeCard.cardId, {
        nicknameLabel: editNickname,
        customAccent: editAccent,
        showQrOnCard: editShowQr,
        ...(makeDefault ? { isDefault: true } : {}),
      });
      setCards((prev) =>
        prev.map((c) => {
          if (c.cardId === res.card.cardId) return res.card;
          return makeDefault ? { ...c, isDefault: false } : c;
        })
      );
      if (res.account) setAccount(res.account);
      notify(makeDefault ? 'Default card updated.' : 'Card appearance saved.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save card appearance.', 'error');
    } finally {
      setSavingAppearance(false);
    }
  };

  const handleToggleSetting = async (
    field: 'notificationsEnabled' | 'txAlertsEnabled' | 'promoAlertsEnabled',
    val: boolean
  ) => {
    if (savingSettings) return;
    setSavingSettings(true);
    try {
      const res = await updateBankSettings({ [field]: val });
      setAccount(res.account);
      notify('Banking preferences updated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save preferences.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleMarkNotifRead = async (notifId: string) => {
    try {
      const res = await markBankNotificationRead(notifId);
      setNotifications((prev) => prev.map((n) => (n.notifId === notifId ? res.notification : n)));
    } catch {
      // ignore non-critical read error
    }
  };

  const handleMarkAllNotifsRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    await Promise.all(unread.slice(0, 15).map((n) => handleMarkNotifRead(n.notifId)));
  };

  const handleScannedIntent = (intent: ScannedBankTransferIntent) => {
    setQrModalState({ open: false, mode: 'scan' });
    setSelectedRecipient(intent.recipient);
    setP2pCurrency(intent.currency);
    if (intent.amount) setP2pAmount(intent.amount);
    if (intent.note) setP2pNote(intent.note);
    setIsGiftPreset(false);
    setTransferSubTab('send');
    setBottomTab('transfer');
    scrollTop();
    notify(`Recipient loaded: ${intent.recipient.displayName}`, 'success');
  };

  // Service Hub definitions for Home Dashboard
  const serviceSections: Array<{
    title: string;
    subtitle: string;
    items: Array<{
      label: string;
      sub: string;
      icon: React.ComponentType<{ className?: string }>;
      onClick: () => void;
    }>;
  }> = [
    {
      title: 'Wallet & Transfers',
      subtitle: 'XP wallet balances, P2P sends, requests, gifts & ledger records',
      items: [
        {
          label: 'XP Wallet',
          sub: `${resolvedAccount.xpAvailable.toLocaleString()} XP`,
          icon: Coins,
          onClick: () => goRewards('xp_wallet'),
        },
        {
          label: 'Send XP',
          sub: 'Instant P2P transfer',
          icon: ArrowUpRight,
          onClick: () => goTransfer('send', { currency: 'xp', gift: false }),
        },
        {
          label: 'Receive XP',
          sub: 'Share UID & QR',
          icon: ArrowDownLeft,
          onClick: () => goTransfer('receive'),
        },
        {
          label: 'XP Request',
          sub: 'Generate payment QR',
          icon: QrCode,
          onClick: () => setQrModalState({ open: true, mode: 'request_xp' }),
        },
        {
          label: 'Gift XP',
          sub: 'Send XP to friends',
          icon: Gift,
          onClick: () => goTransfer('send', { currency: 'xp', gift: true }),
        },
        {
          label: 'XP Transaction History',
          sub: `${xpTransactions.length} XP entries`,
          icon: History,
          onClick: () => goTransfer('history', { txFilter: 'xp_all' }),
        },
      ],
    },
    {
      title: 'Card Services',
      subtitle: 'Virtual card controls, tier store, QR payments & digital statements',
      items: [
        {
          label: 'My Virtual Card',
          sub: activeCard ? activeCard.cardIdCode : 'Acquire card',
          icon: CreditCard,
          onClick: () => goCards('my_cards'),
        },
        {
          label: 'Card Store',
          sub: `${catalog.length} tiers available`,
          icon: Store,
          onClick: () => goCards('store'),
        },
        {
          label: activeCard?.status === 'suspended' && activeCard.lockedByUser ? 'Unlock Card' : 'Card Lock / Unlock',
          sub: activeCard ? cardStatusText : 'Requires card',
          icon: activeCard?.status === 'suspended' && activeCard.lockedByUser ? Unlock : Lock,
          onClick: () => void handleToggleCardLock(activeCard),
        },
        {
          label: 'Card Details',
          sub: activeCard ? `${activeCard.category.toUpperCase()} • ${activeCard.last4}` : 'View metadata',
          icon: Layers,
          onClick: () => goCards('my_cards'),
        },
        {
          label: 'QR Payment',
          sub: 'My QR & scanner',
          icon: ScanLine,
          onClick: () => setQrModalState({ open: true, mode: 'my_qr' }),
        },
        {
          label: 'Digital Statement',
          sub: 'View & export TXT/CSV',
          icon: FileText,
          onClick: () => setStatementOpen(true),
        },
      ],
    },
    {
      title: 'Subscription Services',
      subtitle: 'Membership plans, Blue Verified, VIP upgrades & billing records',
      items: [
        {
          label: 'Buy Subscription',
          sub: 'Blue Badge & VIP',
          icon: ShoppingBag,
          onClick: () =>
            onOpenSubscriptionModal ? onOpenSubscriptionModal('blue_badge') : goRewards('subscriptions'),
        },
        {
          label: 'My Subscription',
          sub: activePlanName,
          icon: Crown,
          onClick: () =>
            onOpenSubscriptionDashboard ? onOpenSubscriptionDashboard() : goRewards('subscriptions'),
        },
        {
          label: 'Subscription History',
          sub: `${billingStatus?.requests?.length || 0} billing records`,
          icon: History,
          onClick: () => goRewards('subscriptions'),
        },
        {
          label: 'Upgrade Membership',
          sub: 'Unlock VIP perks',
          icon: Award,
          onClick: () =>
            onOpenSubscriptionModal ? onOpenSubscriptionModal('vip') : goRewards('subscriptions'),
        },
        {
          label: 'Subscription Rewards',
          sub: 'Active plan perks',
          icon: Sparkles,
          onClick: () => goRewards('subscriptions'),
        },
      ],
    },
    {
      title: 'Gaming & Rewards',
      subtitle: 'Game Hub XP earnings, tournament prizes & reward ledger',
      items: [
        {
          label: 'Game Hub',
          sub: 'Play & earn XP',
          icon: Gamepad2,
          onClick: () => (onOpenGameHub ? onOpenGameHub() : goRewards('gaming')),
        },
        {
          label: 'Tournament Rewards',
          sub: `+${config.gameXpRewards?.tournamentWin ?? 0} XP win prize`,
          icon: Trophy,
          onClick: () => goRewards('gaming'),
        },
        {
          label: 'Game XP Purchase',
          sub: 'Redeem XP in store',
          icon: Store,
          onClick: () => goCards('store'),
        },
        {
          label: 'Gaming Transactions',
          sub: 'Esports & match XP',
          icon: History,
          onClick: () => goTransfer('history', { txFilter: 'xp_reward' }),
        },
        {
          label: 'Banking Rewards',
          sub: `${config.xpPerCredit} XP = 1 ${currencyCode}`,
          icon: Sparkles,
          onClick: () => goRewards('xp_wallet'),
        },
      ],
    },
    {
      title: 'Account & Security',
      subtitle: 'Profile ledger details, privacy rules, alerts & passkey protection',
      items: [
        {
          label: 'Account Details',
          sub: `UID: ${resolvedAccount.uid.slice(0, 8)}…`,
          icon: UserCheck,
          onClick: () => goProfile(false),
        },
        {
          label: 'Privacy & Security',
          sub: 'Visibility & safety',
          icon: Shield,
          onClick: () => (onOpenPrivacySettings ? onOpenPrivacySettings() : goProfile(false)),
        },
        {
          label: 'Notifications',
          sub: `${unreadNotifications} unread alerts`,
          icon: Bell,
          onClick: () => goProfile(true),
        },
        {
          label: 'Login & Passkey Settings',
          sub: 'Biometrics & 2FA',
          icon: KeyRound,
          onClick: () => (onOpenSecurityPasskeys ? onOpenSecurityPasskeys() : goProfile(false)),
        },
      ],
    },
  ];

  const isCardSelfLocked = Boolean(activeCard?.status === 'suspended' && activeCard?.lockedByUser);

  return (
    <div className="nx-fullscreen-shell z-[1150] bg-[#060A0F] text-slate-100">
      {/* ===== COMPACT TOP BANKING BAR ===== */}
      <header className="nx-edge-header bg-[#0A1017]/95 border-b border-slate-800/80 py-2 sm:py-3 sm:px-6 min-h-14 sm:min-h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to NEXUS CHAT"
            className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 flex items-center justify-center text-slate-200 transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center shrink-0">
            <Landmark className="w-5 h-5 text-[#25D366]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm sm:text-base font-display font-bold tracking-tight text-white truncate">
                NEXUS BANK
              </h1>
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${
                  resolvedAccount.status === 'active'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-[#25D366]'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                {resolvedAccount.status === 'active' ? 'Active' : resolvedAccount.status}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate hidden sm:block">
              {resolvedAccount.displayName} &bull; {membershipDisplay}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {isAdmin && onOpenAdminBank && (
            <button
              type="button"
              onClick={onOpenAdminBank}
              className="hidden md:inline-flex items-center gap-1.5 px-3 h-10 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-semibold hover:bg-amber-500/20 transition-colors"
            >
              <ShieldCheck className="w-4 h-4" /> Admin
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadWorkspace(true)}
            disabled={refreshing}
            aria-label="Refresh banking ledger"
            className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 flex items-center justify-center text-slate-300 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => goProfile(true)}
            aria-label="Banking notifications"
            className="relative w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 flex items-center justify-center text-slate-200 transition-colors"
          >
            <Bell className="w-4 h-4" />
            {unreadNotifications > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#25D366] text-slate-950 text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => goProfile(false)}
            aria-label="Banking profile"
            className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-500/50 overflow-hidden flex items-center justify-center shrink-0"
          >
            {resolvedAccount.avatarUrl || currentAvatar ? (
              <img
                src={resolvedAccount.avatarUrl || currentAvatar}
                alt={resolvedAccount.displayName}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-xs font-bold text-[#25D366]">
                {(resolvedAccount.displayName || 'NX').slice(0, 2).toUpperCase()}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Toast Feedback */}
      {toast && (
        <div className="fixed top-16 right-4 z-[1250] max-w-sm">
          <div
            className={`px-4 py-3 rounded-xl border shadow-2xl flex items-center gap-2.5 text-xs font-semibold ${
              toast.tone === 'success'
                ? 'bg-[#0B1F17] border-emerald-500/45 text-emerald-200'
                : 'bg-[#220B11] border-rose-500/45 text-rose-200'
            }`}
          >
            {toast.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{toast.msg}</span>
          </div>
        </div>
      )}

      {/* ===== MAIN SCROLLABLE BANK WORKSPACE ===== */}
      <main ref={mainScrollRef} className="nx-fullscreen-scroll custom-scrollbar">
        <div className="w-full px-3.5 sm:px-6 py-4 sm:py-6 space-y-5 pb-8">
          {!config.enabled && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-100">
                <p className="font-bold text-sm">NEXUS BANK Maintenance Notice</p>
                <p className="mt-0.5 text-amber-200/85">{config.maintenanceMessage}</p>
              </div>
            </div>
          )}

          {resolvedAccount.status !== 'active' && (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/35 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="text-xs text-rose-100">
                <p className="font-bold text-sm">
                  Account Status: {resolvedAccount.status.toUpperCase()}
                </p>
                <p className="mt-0.5 text-rose-200/85">
                  Outgoing transfers, purchases, and XP conversions are paused while your account status is{' '}
                  {resolvedAccount.status}. Contact an Administrator for review.
                </p>
              </div>
            </div>
          )}

          {config.enabled && (config.specialOfferText || config.promoDiscountPercent > 0) && (
            <div className="px-4 py-3 rounded-2xl bg-[#0C151D] border border-emerald-500/25 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-emerald-200 font-semibold">
                <Sparkles className="w-4 h-4 text-[#25D366] shrink-0" />
                <span>
                  {config.specialOfferText ||
                    `Limited Store Offer: ${config.promoDiscountPercent}% off virtual cards`}
                </span>
              </div>
              {config.promoDiscountPercent > 0 && (
                <button
                  type="button"
                  onClick={() => goCards('store')}
                  className="px-3 py-1.5 rounded-lg bg-[#25D366] text-slate-950 font-bold text-[11px]"
                >
                  {config.promoDiscountPercent}% OFF STORE
                </button>
              )}
            </div>
          )}

          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
              <Loader2 className="w-7 h-7 animate-spin text-[#25D366]" />
              <p className="text-xs font-medium">Loading your verified NEXUS BANK ledger...</p>
            </div>
          ) : errorMsg ? (
            <div className="p-6 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-center space-y-3">
              <div className="mx-auto w-10 h-10 rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-300">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <p className="text-sm font-bold text-rose-100">
                {errorMsg.toLowerCase().includes('maintenance') || errorMsg.toLowerCase().includes('paused')
                  ? 'Backend Maintenance Protection Active'
                  : errorMsg.toLowerCase().includes('auth') || errorMsg.toLowerCase().includes('401') || errorMsg.toLowerCase().includes('token')
                    ? 'Session Verification Needed'
                    : 'Unable to Reach NEXUS BANK Backend'}
              </p>
              <p className="text-xs text-rose-200/90 max-w-md mx-auto">{errorMsg}</p>
              <p className="text-[11px] text-slate-400">
                Your balances, cards, XP, and transaction history remain safely stored.
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void loadWorkspace(false)}
                  className="px-4 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold transition"
                >
                  Retry Connection
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* =========================================================
                  1. HOME TAB — UNIFIED DIGITAL BANKING DASHBOARD
                 ========================================================= */}
              {bottomTab === 'home' && (
                <div className="space-y-6">
                  {/* TOP BALANCE & VIRTUAL CARD PREVIEW HERO */}
                  <section className="p-4 sm:p-6 rounded-2xl bg-[#0B1219] border border-slate-800/90 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-800/80">
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Available XP Balance
                        </div>
                        <div className="text-3xl sm:text-4xl font-mono tabular-nums font-bold text-[#25D366]">
                          {resolvedAccount.xpAvailable.toLocaleString()}{' '}
                          <span className="text-base sm:text-lg font-sans font-semibold text-emerald-300">
                            XP
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                          <span>
                            {currencyCode} Wallet:{' '}
                            <strong className="text-white font-mono">
                              {formatBankCurrency(resolvedAccount.balance, currencySymbol)}
                            </strong>
                          </span>
                          <span>&bull;</span>
                          <span>Rate: {config.xpPerCredit} XP = 1 {currencyCode}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDepositModalOpen(true)}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/25 text-xs font-bold transition-colors flex items-center gap-1.5"
                        >
                          <Coins className="w-4 h-4 text-[#25D366]" /> + Add Money
                        </button>
                        <button
                          type="button"
                          onClick={() => goTransfer('send', { currency: 'xp' })}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold hover:bg-emerald-400 transition-colors flex items-center gap-1.5"
                        >
                          <Send className="w-3.5 h-3.5" /> Transfer XP
                        </button>
                        <button
                          type="button"
                          onClick={() => setQrModalState({ open: true, mode: 'my_qr' })}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-100 text-xs font-semibold hover:border-emerald-500/50 transition-colors flex items-center gap-1.5"
                        >
                          <QrCode className="w-4 h-4 text-[#25D366]" /> Card QR
                        </button>
                      </div>
                    </div>

                    {/* MY NEXUS CARD PROMINENT SECTION */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                      <div className="lg:col-span-6 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                            My NEXUS Card
                          </h2>
                          <button
                            type="button"
                            onClick={() => goCards(activeCard ? 'my_cards' : 'store')}
                            className="text-xs font-semibold text-[#25D366] hover:underline"
                          >
                            {activeCard ? 'Manage Cards' : 'Open Card Store'} &rarr;
                          </button>
                        </div>

                        {activeCard ? (
                          <>
                            <NexusBankCardVisual
                              card={activeCard}
                              ownerAvatar={resolvedAccount.avatarUrl || currentAvatar}
                              ownerVerified={resolvedAccount.verified || currentVerified}
                              xpBalance={resolvedAccount.xpAvailable}
                              level={resolvedAccount.level}
                              availableBalance={resolvedAccount.balance}
                              currencyCode={currencyCode}
                              defaultMasked
                              onRevealNumber={handleRevealCardNumber}
                            />
                            {cards.length > 1 && (
                              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                                {cards.map((c) => (
                                  <button
                                    key={c.cardId}
                                    type="button"
                                    onClick={() => setSelectedCardId(c.cardId)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap transition-colors ${
                                      activeCard.cardId === c.cardId
                                        ? 'bg-[#25D366]/15 border-[#25D366]/50 text-[#25D366]'
                                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                                    }`}
                                  >
                                    {c.category.toUpperCase()} &bull; {c.last4}
                                  </button>
                                ))}
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="space-y-3">
                            <div className="opacity-85">
                              <NexusBankCardVisual
                                card={{
                                  category: 'silver',
                                  ownerName: resolvedAccount.displayName,
                                  cardNumberFormatted: '4928 2030 •••• ••••',
                                  cardIdCode: 'PREVIEW-ID',
                                  memberSince: String(resolvedAccount.memberSinceYear),
                                  status: 'pending',
                                  nicknameLabel: 'VIRTUAL PREVIEW CARD',
                                }}
                                ownerAvatar={resolvedAccount.avatarUrl || currentAvatar}
                                ownerVerified={resolvedAccount.verified || currentVerified}
                                xpBalance={resolvedAccount.xpAvailable}
                                level={resolvedAccount.level}
                                availableBalance={resolvedAccount.balance}
                                currencyCode={currencyCode}
                                compact
                                allowFlip={false}
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => goCards('store')}
                              className="w-full min-h-[44px] rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold hover:bg-emerald-400 transition-colors flex items-center justify-center gap-2"
                            >
                              <Store className="w-4 h-4" /> Unlock Virtual Card in Store
                            </button>
                          </div>
                        )}
                      </div>

                      {/* CARDHOLDER METADATA & QR / LOCK CONTROLS */}
                      <div className="lg:col-span-6 space-y-3">
                        <div className="grid grid-cols-2 gap-2.5 text-xs">
                          <div className="p-3 rounded-xl bg-[#070B10] border border-slate-800/80">
                            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                              Cardholder Name
                            </span>
                            <span className="font-bold text-white truncate block mt-0.5">
                              {activeCard?.ownerName || resolvedAccount.displayName}
                            </span>
                          </div>
                          <div className="p-3 rounded-xl bg-[#070B10] border border-slate-800/80">
                            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                              Unique Card ID
                            </span>
                            <span className="font-mono font-bold text-[#25D366] truncate block mt-0.5">
                              {activeCard?.cardIdCode || 'NO ACTIVE CARD'}
                            </span>
                          </div>
                          <div className="p-3 rounded-xl bg-[#070B10] border border-slate-800/80">
                            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                              Available XP
                            </span>
                            <span className="font-mono tabular-nums font-bold text-white block mt-0.5">
                              {resolvedAccount.xpAvailable.toLocaleString()} XP
                            </span>
                          </div>
                          <div className="p-3 rounded-xl bg-[#070B10] border border-slate-800/80">
                            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                              Card Status
                            </span>
                            <span
                              className={`font-bold uppercase block mt-0.5 ${
                                cardStatusText === 'ACTIVE'
                                  ? 'text-[#25D366]'
                                  : cardStatusText === 'LOCKED'
                                    ? 'text-amber-400'
                                    : 'text-slate-300'
                              }`}
                            >
                              {cardStatusText}
                            </span>
                          </div>
                          <div className="col-span-2 p-3 rounded-xl bg-[#070B10] border border-slate-800/80 flex items-center justify-between gap-2">
                            <div>
                              <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                                Membership Level
                              </span>
                              <span className="font-bold text-white mt-0.5 block">
                                {membershipDisplay}
                                {activeCard ? ` • ${activeCard.category.toUpperCase()} Tier` : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setQrModalState({ open: true, mode: 'my_qr' })}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-[#25D366] text-xs font-bold flex items-center gap-1.5 shrink-0"
                            >
                              <QrCode className="w-4 h-4" /> QR Access
                            </button>
                          </div>
                        </div>

                        {activeCard && (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={togglingLockCardId === activeCard.cardId}
                              onClick={() => void handleToggleCardLock(activeCard)}
                              className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                                isCardSelfLocked
                                  ? 'bg-[#25D366] text-slate-950 border-[#25D366]'
                                  : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-amber-500/50'
                              }`}
                            >
                              {togglingLockCardId === activeCard.cardId ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : isCardSelfLocked ? (
                                <Unlock className="w-4 h-4" />
                              ) : (
                                <Lock className="w-4 h-4 text-amber-400" />
                              )}
                              <span>{isCardSelfLocked ? 'Unlock Card' : 'Lock Card'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setStatementOpen(true)}
                              className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 hover:border-emerald-500/50 text-xs font-semibold flex items-center justify-center gap-1.5"
                            >
                              <FileText className="w-4 h-4 text-[#25D366]" />
                              <span>Statement</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </section>

                  {/* QUICK ACTIONS (6 BANKING SHORTCUTS) */}
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        Quick Actions
                      </h2>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                      {(
                        [
                          {
                            label: 'Add Money',
                            icon: Coins,
                            onClick: () => setDepositModalOpen(true),
                          },
                          {
                            label: 'Scan QR',
                            icon: ScanLine,
                            onClick: () => setQrModalState({ open: true, mode: 'scan' }),
                          },
                          {
                            label: 'Gift XP',
                            icon: Gift,
                            onClick: () => goTransfer('send', { currency: 'xp', gift: true }),
                          },
                          {
                            label: 'Request XP',
                            icon: QrCode,
                            onClick: () => setQrModalState({ open: true, mode: 'request_xp' }),
                          },
                          {
                            label: isCardSelfLocked ? 'Unlock Card' : 'Card Lock',
                            icon: isCardSelfLocked ? Unlock : Lock,
                            onClick: () => void handleToggleCardLock(activeCard),
                          },
                          {
                            label: 'XP Transfer',
                            icon: ArrowRightLeft,
                            onClick: () => goTransfer('send', { currency: 'xp', gift: false }),
                          },
                        ] as const
                      ).map((action) => {
                        const Icon = action.icon;
                        return (
                          <button
                            key={action.label}
                            type="button"
                            onClick={action.onClick}
                            className="min-h-[76px] p-3 rounded-2xl bg-[#0B1219] border border-slate-800/90 hover:border-[#25D366]/60 hover:bg-[#0F1922] active:scale-[0.98] transition-all flex flex-col items-center justify-center gap-2 text-center"
                          >
                            <div className="w-9 h-9 rounded-xl bg-[#25D366]/12 border border-[#25D366]/25 flex items-center justify-center text-[#25D366]">
                              <Icon className="w-4 h-4" />
                            </div>
                            <span className="text-[11px] font-semibold text-slate-100 leading-tight">
                              {action.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* CATEGORIZED BANKING SERVICES */}
                  <section className="space-y-4">
                    {serviceSections.map((group) => (
                      <div
                        key={group.title}
                        className="p-4 sm:p-5 rounded-2xl bg-[#0B1219] border border-slate-800/90 space-y-3"
                      >
                        <div>
                          <h3 className="text-sm font-bold text-white">{group.title}</h3>
                          <p className="text-[11px] text-slate-400">{group.subtitle}</p>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                          {group.items.map((item) => {
                            const Icon = item.icon;
                            return (
                              <button
                                key={item.label}
                                type="button"
                                onClick={item.onClick}
                                className="min-h-[74px] p-3 rounded-xl bg-[#070B10] border border-slate-800/80 hover:border-[#25D366]/55 hover:bg-[#0D161F] active:scale-[0.99] transition-all text-left flex flex-col justify-between gap-2"
                              >
                                <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-[#25D366]">
                                  <Icon className="w-4 h-4" />
                                </div>
                                <div>
                                  <div className="text-xs font-semibold text-white leading-snug">
                                    {item.label}
                                  </div>
                                  <div className="text-[10px] text-slate-400 truncate mt-0.5">
                                    {item.sub}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </section>

                  {/* COMPACT RECENT TRANSACTIONS PREVIEW */}
                  <section className="p-4 sm:p-5 rounded-2xl bg-[#0B1219] border border-slate-800/90 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-white">Recent Ledger Activity</h3>
                      <button
                        type="button"
                        onClick={() => goTransfer('history', { txFilter: 'all' })}
                        className="text-xs font-semibold text-[#25D366] hover:underline"
                      >
                        View All &rarr;
                      </button>
                    </div>
                    {transactions.length === 0 ? (
                      <p className="text-xs text-slate-500 py-5 text-center">
                        No transactions recorded yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-800/70">
                        {transactions.slice(0, 5).map((tx) => (
                          <button
                            key={tx.txId}
                            type="button"
                            onClick={() => setSelectedTx(tx)}
                            className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-900/50 rounded-lg px-2 transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate">
                                {tx.description}
                              </div>
                              <div className="text-[11px] text-slate-400 truncate">
                                {formatBankDateTime(tx.createdAtMs)} &bull; {tx.type.replace(/_/g, ' ')}
                              </div>
                            </div>
                            <div
                              className={`text-xs font-mono tabular-nums font-bold shrink-0 ${
                                tx.amount >= 0 && tx.xpDelta >= 0
                                  ? 'text-[#25D366]'
                                  : 'text-rose-300'
                              }`}
                            >
                              {tx.amount !== 0
                                ? `${tx.amount > 0 ? '+' : ''}${formatBankCurrency(tx.amount, tx.currency)}`
                                : `${tx.xpDelta > 0 ? '+' : ''}${tx.xpDelta} XP`}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}

              {/* =========================================================
                  2. MY CARDS TAB — VIRTUAL CARDS + CARD STORE
                 ========================================================= */}
              {bottomTab === 'cards' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCardsSubTab('my_cards')}
                        className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                          cardsSubTab === 'my_cards'
                            ? 'bg-[#25D366] text-slate-950'
                            : 'bg-slate-900 text-slate-300 border border-slate-800 hover:text-white'
                        }`}
                      >
                        My Virtual Cards ({cards.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setCardsSubTab('store')}
                        className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                          cardsSubTab === 'store'
                            ? 'bg-[#25D366] text-slate-950'
                            : 'bg-slate-900 text-slate-300 border border-slate-800 hover:text-white'
                        }`}
                      >
                        Card Store ({catalog.length})
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStatementOpen(true)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-200 hover:border-emerald-500/50 flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#25D366]" /> Digital Statement
                    </button>
                  </div>

                  {cardsSubTab === 'my_cards' && (
                    <div className="space-y-6">
                      {cards.length === 0 ? (
                        <div className="p-10 rounded-2xl bg-[#0B1219] border border-slate-800 text-center space-y-4">
                          <CreditCard className="w-10 h-10 text-slate-500 mx-auto" />
                          <div>
                            <h2 className="text-base font-bold text-white">No Bank Cards Owned Yet</h2>
                            <p className="text-xs text-slate-400 mt-1">
                              Visit the Card Store to unlock a Silver, Gold, or Black NEXUS BANK card.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setCardsSubTab('store')}
                            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold"
                          >
                            Open Card Store
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center gap-2">
                            {cards.map((c) => (
                              <button
                                key={c.cardId}
                                type="button"
                                onClick={() => setSelectedCardId(c.cardId)}
                                className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
                                  activeCard?.cardId === c.cardId
                                    ? 'bg-[#25D366]/15 border-[#25D366] text-emerald-200'
                                    : 'bg-[#0B1219] border-slate-800 text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                <span>{c.title}</span>
                                <span className="font-mono text-[11px] opacity-80">•••• {c.last4}</span>
                                {c.isDefault && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-[#25D366] text-[9px] font-bold">
                                    DEFAULT
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>

                          {activeCard && (
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                              <div className="lg:col-span-6 space-y-4">
                                <NexusBankCardVisual
                                  card={activeCard}
                                  ownerAvatar={resolvedAccount.avatarUrl || currentAvatar}
                                  ownerVerified={resolvedAccount.verified || currentVerified}
                                  xpBalance={resolvedAccount.xpAvailable}
                                  level={resolvedAccount.level}
                                  availableBalance={resolvedAccount.balance}
                                  currencyCode={currencyCode}
                                  defaultMasked
                                  onRevealNumber={handleRevealCardNumber}
                                />

                                <div className="grid grid-cols-2 gap-2.5">
                                  <button
                                    type="button"
                                    disabled={togglingLockCardId === activeCard.cardId}
                                    onClick={() => void handleToggleCardLock(activeCard)}
                                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                                      isCardSelfLocked
                                        ? 'bg-[#25D366] text-slate-950 border-[#25D366]'
                                        : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-amber-500/50'
                                    }`}
                                  >
                                    {togglingLockCardId === activeCard.cardId ? (
                                      <Loader2 className="w-4 h-4 animate-spin" />
                                    ) : isCardSelfLocked ? (
                                      <Unlock className="w-4 h-4" />
                                    ) : (
                                      <Lock className="w-4 h-4 text-amber-400" />
                                    )}
                                    {isCardSelfLocked ? 'Unlock Card' : 'Lock Card'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setQrModalState({ open: true, mode: 'my_qr' })}
                                    className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 hover:border-emerald-500/50 text-xs font-semibold flex items-center justify-center gap-1.5"
                                  >
                                    <QrCode className="w-4 h-4 text-[#25D366]" /> QR Payment
                                  </button>
                                </div>

                                <div className="p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-3">
                                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                    Active Tier Benefits ({activeCard.category.toUpperCase()})
                                  </h3>
                                  <ul className="space-y-2">
                                    {(activeCard.benefits || []).map((b, i) => (
                                      <li key={i} className="flex items-start gap-2 text-xs text-slate-200">
                                        <Check className="w-4 h-4 text-[#25D366] shrink-0 mt-0.5" />
                                        <span>{b}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              </div>

                              <div className="lg:col-span-6 space-y-4">
                                <div className="p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-3">
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <h3 className="text-sm font-bold text-white">
                                      Card Details &amp; Validity
                                    </h3>
                                    <div className="flex items-center gap-2">
                                      <span
                                        className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase ${
                                          activeCard.status === 'active'
                                            ? 'bg-emerald-500/15 text-[#25D366]'
                                            : activeCard.status === 'pending' ||
                                                activeCard.status === 'expired' ||
                                                isCardSelfLocked
                                              ? 'bg-amber-500/15 text-amber-300'
                                              : 'bg-rose-500/15 text-rose-300'
                                        }`}
                                      >
                                        {cardStatusText}
                                      </span>
                                      {activeCard.status !== 'revoked' &&
                                        activeCard.status !== 'suspended' && (
                                          <button
                                            type="button"
                                            onClick={() => setRenewModalCard(activeCard)}
                                            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors ${
                                              activeCard.status === 'expired' ||
                                              (activeCard.expiresAtMs &&
                                                activeCard.expiresAtMs - Date.now() < 14 * 86_400_000)
                                                ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                                                : 'bg-emerald-500/15 border border-emerald-500/35 text-[#25D366] hover:bg-emerald-500/25'
                                            }`}
                                          >
                                            <RefreshCw className="w-3 h-3" />
                                            {activeCard.status === 'expired'
                                              ? 'Renew Card'
                                              : 'Extend Validity'}
                                          </button>
                                        )}
                                    </div>
                                  </div>
                                  <dl className="grid grid-cols-2 gap-3 text-xs">
                                    <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                                      <dt className="text-[11px] text-slate-400">Card ID</dt>
                                      <dd className="font-mono font-bold text-white mt-0.5">
                                        {activeCard.cardIdCode}
                                      </dd>
                                    </div>
                                    <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                                      <dt className="text-[11px] text-slate-400">Category</dt>
                                      <dd className="font-bold text-amber-300 uppercase mt-0.5">
                                        {activeCard.category}
                                      </dd>
                                    </div>
                                    <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                                      <dt className="text-[11px] text-slate-400">Valid Thru</dt>
                                      <dd className="font-mono font-bold text-white mt-0.5">
                                        {activeCard.expiryDate}
                                        {activeCard.expiresAtMs ? (
                                          <span className="block text-[10px] font-sans text-[#25D366] mt-0.5">
                                            {formatCardValidityRemaining(activeCard.expiresAtMs)}
                                          </span>
                                        ) : null}
                                      </dd>
                                    </div>
                                    <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                                      <dt className="text-[11px] text-slate-400">Issued On</dt>
                                      <dd className="font-medium text-slate-200 mt-0.5">
                                        {formatBankDateTime(activeCard.issuedAtMs)}
                                      </dd>
                                    </div>
                                  </dl>
                                </div>

                                <div className="p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-4">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <Palette className="w-4 h-4 text-[#25D366]" />
                                      <h3 className="text-sm font-bold text-white">
                                        Customize Card Appearance
                                      </h3>
                                    </div>
                                    {activeCard.status !== 'active' && (
                                      <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 text-[10px] font-bold uppercase">
                                        Active Card Required
                                      </span>
                                    )}
                                  </div>

                                  {activeCard.status !== 'active' && (
                                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200 flex items-center justify-between gap-2">
                                      <span className="flex items-center gap-1.5">
                                        <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                        {isCardSelfLocked
                                          ? 'Unlock your card above to edit appearance.'
                                          : `Customization is disabled while this card is ${activeCard.status}.`}
                                      </span>
                                      {activeCard.status === 'expired' && (
                                        <button
                                          type="button"
                                          onClick={() => setRenewModalCard(activeCard)}
                                          className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-bold shrink-0"
                                        >
                                          Renew Now
                                        </button>
                                      )}
                                    </div>
                                  )}

                                  <label className="block text-xs text-slate-300">
                                    Card Label
                                    <input
                                      type="text"
                                      maxLength={40}
                                      disabled={activeCard.status !== 'active'}
                                      value={editNickname}
                                      onChange={(e) => setEditNickname(e.target.value)}
                                      className="mt-1.5 w-full h-11 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white disabled:opacity-50"
                                    />
                                  </label>

                                  <div>
                                    <span className="block text-xs text-slate-300 mb-2">Trim Accent</span>
                                    <div className="flex flex-wrap gap-2">
                                      {[
                                        { id: 'default', label: 'Classic Metallic' },
                                        { id: 'emerald', label: 'Emerald Edge' },
                                        { id: 'royal', label: 'Royal Blue' },
                                        { id: 'crimson', label: 'Crimson Gold' },
                                      ].map((opt) => (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          disabled={activeCard.status !== 'active'}
                                          onClick={() => setEditAccent(opt.id)}
                                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border disabled:opacity-50 ${
                                            editAccent === opt.id
                                              ? 'bg-[#25D366]/20 border-[#25D366] text-emerald-200'
                                              : 'bg-slate-900 border-slate-700 text-slate-400'
                                          }`}
                                        >
                                          {opt.label}
                                        </button>
                                      ))}
                                    </div>
                                  </div>

                                  <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                                    <span>Display QR verification badge on card</span>
                                    <input
                                      type="checkbox"
                                      disabled={activeCard.status !== 'active'}
                                      checked={editShowQr}
                                      onChange={(e) => setEditShowQr(e.target.checked)}
                                      className="w-4 h-4 accent-[#25D366] disabled:opacity-50"
                                    />
                                  </label>

                                  <div className="flex flex-wrap gap-2 pt-1">
                                    <button
                                      type="button"
                                      disabled={savingAppearance || activeCard.status !== 'active'}
                                      onClick={() => void handleSaveCardAppearance(false)}
                                      className="min-h-[42px] px-4 py-2 rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold disabled:opacity-50"
                                    >
                                      {savingAppearance ? 'Saving...' : 'Save Appearance'}
                                    </button>
                                    {!activeCard.isDefault && activeCard.status === 'active' && (
                                      <button
                                        type="button"
                                        disabled={savingAppearance}
                                        onClick={() => void handleSaveCardAppearance(true)}
                                        className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold hover:bg-slate-700"
                                      >
                                        Set as Default Card
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {cardsSubTab === 'store' && (
                    <div className="space-y-6">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h2 className="text-base font-bold text-white">NEXUS BANK Card Store</h2>
                          <p className="text-xs text-slate-400">
                            Only verified editions published by NEXUS Administration appear here.
                          </p>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          {(['all', 'silver', 'gold', 'black'] as const).map((cat) => (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => setStoreCategory(cat)}
                              className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold uppercase border ${
                                storeCategory === cat
                                  ? 'bg-[#25D366] text-slate-950 border-[#25D366] font-bold'
                                  : 'bg-[#0B1219] border-slate-800 text-slate-300'
                              }`}
                            >
                              {cat}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setShowCompareTiers((v) => !v)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-amber-300 flex items-center gap-1.5"
                          >
                            <Layers className="w-3.5 h-3.5" />
                            {showCompareTiers ? 'Hide Comparison' : 'Compare Tiers'}
                          </button>
                        </div>
                      </div>

                      {showCompareTiers && (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          {(['silver', 'gold', 'black'] as NexusCardCategory[]).map((cat) => (
                            <div
                              key={cat}
                              className="p-4 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-2.5"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold uppercase text-sm text-white flex items-center gap-1.5">
                                  <Crown className="w-4 h-4 text-amber-400" /> {cat} CARD
                                </span>
                                <span className="text-[10px] font-semibold text-slate-400">
                                  {config.upgradeRequirements[cat]?.label}
                                </span>
                              </div>
                              <ul className="space-y-1.5 text-xs text-slate-300">
                                {(config.categoryBenefits[cat] || []).map((b, i) => (
                                  <li key={i} className="flex items-start gap-1.5">
                                    <Check className="w-3.5 h-3.5 text-[#25D366] shrink-0 mt-0.5" />
                                    <span>{b}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      )}

                      {filteredCatalog.length === 0 ? (
                        <div className="p-10 rounded-2xl bg-[#0B1219] border border-slate-800 text-center space-y-2">
                          <Store className="w-9 h-9 text-slate-500 mx-auto" />
                          <p className="text-sm font-bold text-white">No Published Cards in Store</p>
                          <p className="text-xs text-slate-400">
                            Cards appear here once NEXUS Administrators publish Silver, Gold, or Black editions.
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                          {filteredCatalog.map((item) => {
                            const pricing = computeDiscountedPrice(
                              item.priceCredits,
                              item.xpPrice,
                              item.discountPercent,
                              config.promoDiscountPercent
                            );
                            const tierEnabled =
                              (item.category === 'silver' && config.silverEnabled) ||
                              (item.category === 'gold' && config.goldEnabled) ||
                              (item.category === 'black' && config.blackEnabled);
                            const ownedCount = cards.filter(
                              (c) => c.catalogId === item.catalogId && c.status !== 'revoked'
                            ).length;
                            const pendingCount = purchases.filter(
                              (p) => p.catalogId === item.catalogId && p.approvalStatus === 'pending'
                            ).length;
                            const limitReached =
                              ownedCount + pendingCount >= Math.max(1, item.maxPerUser || 1);
                            const canBuy =
                              config.enabled &&
                              tierEnabled &&
                              item.available &&
                              item.stockRemaining > 0 &&
                              !limitReached &&
                              resolvedAccount.status === 'active';

                            return (
                              <div
                                key={item.catalogId}
                                className="p-4 rounded-2xl bg-[#0B1219] border border-slate-800 flex flex-col justify-between gap-4"
                              >
                                <div className="space-y-3">
                                  <NexusBankCardVisual
                                    card={{
                                      category: item.category,
                                      ownerName: resolvedAccount.displayName,
                                      cardNumberFormatted: '4928 •••• •••• 8888',
                                      cardIdCode: item.badgeText || `${item.category.toUpperCase()} EDITION`,
                                      memberSince: String(resolvedAccount.memberSinceYear),
                                      title: item.title,
                                      nicknameLabel: item.title,
                                    }}
                                    ownerAvatar={resolvedAccount.avatarUrl || currentAvatar}
                                    ownerVerified={resolvedAccount.verified || currentVerified}
                                    xpBalance={resolvedAccount.xpAvailable}
                                    level={resolvedAccount.level}
                                    availableBalance={resolvedAccount.balance}
                                    currencyCode={currencyCode}
                                    compact
                                    allowFlip={false}
                                  />

                                  <div className="flex items-start justify-between gap-2">
                                    <div>
                                      <h3 className="text-sm font-bold text-white">{item.title}</h3>
                                      <p className="text-[11px] text-slate-400">{item.subtitle}</p>
                                    </div>
                                    {pricing.effectiveDiscount > 0 && (
                                      <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/35 text-amber-300 text-[10px] font-bold shrink-0">
                                        -{pricing.effectiveDiscount}%
                                      </span>
                                    )}
                                  </div>

                                  {item.description && (
                                    <p className="text-xs text-slate-400 line-clamp-2">{item.description}</p>
                                  )}

                                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
                                    <span>
                                      Stock:{' '}
                                      <strong className="text-slate-200 tabular-nums">
                                        {item.stockRemaining}/{item.stockTotal}
                                      </strong>
                                    </span>
                                    <span>
                                      Limit: <strong className="text-slate-200">{item.maxPerUser}/user</strong>
                                    </span>
                                  </div>
                                </div>

                                <div className="space-y-2.5 pt-2 border-t border-slate-800">
                                  <div className="flex items-center justify-between text-xs">
                                    <div>
                                      <span className="text-slate-400 block text-[10px]">Credit Price</span>
                                      <span className="font-mono font-bold text-[#25D366]">
                                        {formatBankCurrency(pricing.credits, currencySymbol)}
                                      </span>
                                    </div>
                                    <div className="text-right">
                                      <span className="text-slate-400 block text-[10px]">XP Price</span>
                                      <span className="font-mono font-bold text-amber-300">
                                        {item.xpPrice > 0
                                          ? `${pricing.xp.toLocaleString()} XP`
                                          : 'Credits only'}
                                      </span>
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    disabled={!canBuy}
                                    onClick={() => setBuyModalCard(item)}
                                    className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 transition-colors"
                                  >
                                    {!tierEnabled
                                      ? `${item.category.toUpperCase()} Tier Paused`
                                      : item.stockRemaining <= 0
                                        ? 'Out of Stock'
                                        : !item.available
                                          ? 'Unavailable'
                                          : limitReached
                                            ? 'Already Owned / Pending'
                                            : 'Purchase Card'}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {purchases.length > 0 && (
                        <div className="p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-3">
                          <h3 className="text-sm font-bold text-white">
                            Your Card Requests &amp; Purchases
                          </h3>
                          <div className="space-y-2">
                            {purchases.map((p) => (
                              <div
                                key={p.purchaseId}
                                className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <div className="space-y-0.5">
                                  <div className="font-bold text-white flex items-center gap-2 flex-wrap">
                                    <span>{p.cardTitle}</span>
                                    <span className="text-[10px] uppercase text-slate-400">
                                      ({p.category})
                                    </span>
                                    {p.purchaseKind === 'renewal' && (
                                      <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-bold uppercase">
                                        Renewal
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    {formatBankDateTime(p.createdAtMs)} &bull;{' '}
                                    {p.paymentMethod === 'xp'
                                      ? `${p.xpPaid.toLocaleString()} XP`
                                      : p.amountBdt
                                        ? `৳${p.amountBdt.toLocaleString()} BDT (${p.paymentMethod.toUpperCase()}${p.externalTrxIdNorm ? ` · ${p.externalTrxIdNorm}` : ''})`
                                        : formatBankCurrency(p.priceCredits, currencySymbol)}
                                    {p.rejectionReason ? ` — ${p.rejectionReason}` : ''}
                                  </div>
                                </div>
                                <span
                                  className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase ${
                                    p.transactionStatus === 'refunded'
                                      ? 'bg-purple-500/15 text-purple-300'
                                      : p.approvalStatus === 'approved'
                                        ? 'bg-emerald-500/15 text-[#25D366]'
                                        : p.approvalStatus === 'pending'
                                          ? 'bg-amber-500/15 text-amber-300'
                                          : 'bg-rose-500/15 text-rose-300'
                                  }`}
                                >
                                  {p.transactionStatus === 'refunded' ? 'refunded' : p.approvalStatus}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* =========================================================
                  3. TRANSFER TAB — SEND/GIFT, RECEIVE/REQUEST, FULL LEDGER
                 ========================================================= */}
              {bottomTab === 'transfer' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {(
                        [
                          { id: 'send', label: isGiftPreset ? 'Gift XP / Send' : 'Send Money / XP' },
                          { id: 'receive', label: 'Receive & Request' },
                          { id: 'history', label: 'Transaction History' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setTransferSubTab(tab.id)}
                          className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                            transferSubTab === tab.id
                              ? 'bg-[#25D366] text-slate-950'
                              : 'bg-slate-900 text-slate-300 border border-slate-800 hover:text-white'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setQrModalState({ open: true, mode: 'scan' })}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-[#25D366] text-xs font-bold flex items-center gap-1.5"
                    >
                      <ScanLine className="w-4 h-4" /> Scan QR to Pay
                    </button>
                  </div>

                  {transferSubTab === 'send' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                      <div className="lg:col-span-7 p-5 sm:p-6 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-5">
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-sm font-bold text-white flex items-center gap-2">
                            {isGiftPreset ? (
                              <Gift className="w-4 h-4 text-[#25D366]" />
                            ) : (
                              <ArrowRightLeft className="w-4 h-4 text-[#25D366]" />
                            )}
                            {isGiftPreset ? 'Gift XP to Friend' : 'Peer-to-Peer Transfer'}
                          </h2>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !isGiftPreset;
                              setIsGiftPreset(next);
                              if (next) {
                                setP2pCurrency('xp');
                                if (!p2pNote.trim()) setP2pNote('Gift XP');
                              } else if (p2pNote === 'Gift XP') {
                                setP2pNote('');
                              }
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                              isGiftPreset
                                ? 'bg-[#25D366]/15 border-[#25D366]/45 text-[#25D366]'
                                : 'bg-slate-900 border-slate-700 text-slate-300'
                            }`}
                          >
                            {isGiftPreset ? 'Gift Mode Active' : 'Switch to Gift XP'}
                          </button>
                        </div>

                        <form onSubmit={handleExecuteP2pTransfer} className="space-y-4">
                          <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-300">
                              Select Currency / Wallet
                            </label>
                            <div className="grid grid-cols-2 gap-3">
                              <button
                                type="button"
                                onClick={() => setP2pCurrency('xp')}
                                className={`min-h-[52px] p-3 rounded-xl border text-left flex items-center justify-between transition-colors ${
                                  p2pCurrency === 'xp'
                                    ? 'bg-[#25D366]/15 border-[#25D366] text-emerald-200 font-bold'
                                    : 'bg-slate-900 border-slate-800 text-slate-400'
                                }`}
                              >
                                <div className="flex items-center gap-2">
                                  <Sparkles className="w-4 h-4 text-[#25D366]" />
                                  <span className="text-xs">XP Wallet</span>
                                </div>
                                <span className="font-mono text-xs tabular-nums">
                                  {resolvedAccount.xpAvailable.toLocaleString()} XP
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setP2pCurrency('nxc')}
                                className={`min-h-[52px] p-3 rounded-xl border text-left flex items-center justify-between transition-colors ${
                                  p2pCurrency === 'nxc'
                                    ? 'bg-[#25D366]/15 border-[#25D366] text-emerald-200 font-bold'
                                    : 'bg-slate-900 border-slate-800 text-slate-400'
                                }`}
                              >
                                <div className="flex items-center gap-2">
                                  <Wallet className="w-4 h-4 text-[#25D366]" />
                                  <span className="text-xs">{currencyCode} Wallet</span>
                                </div>
                                <span className="font-mono text-xs tabular-nums">
                                  {resolvedAccount.balance} {currencyCode}
                                </span>
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5 relative">
                            <label className="text-xs font-semibold text-slate-300">
                              Recipient (User ID or Name)
                            </label>
                            {selectedRecipient ? (
                              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/35 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-9 h-9 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center font-bold text-[#25D366] text-xs shrink-0">
                                    {selectedRecipient.displayName.slice(0, 2).toUpperCase()}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-xs font-bold text-white flex items-center gap-1.5 truncate">
                                      <span className="truncate">{selectedRecipient.displayName}</span>
                                      {selectedRecipient.verified && (
                                        <span className="w-3.5 h-3.5 rounded-full bg-[#25D366] text-slate-950 text-[9px] flex items-center justify-center font-bold shrink-0">
                                          ✓
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[10px] font-mono text-slate-400 truncate">
                                      UID: {selectedRecipient.uid} &bull; Level {selectedRecipient.level}
                                    </div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setSelectedRecipient(null)}
                                  className="text-xs text-rose-400 hover:underline font-semibold shrink-0"
                                >
                                  Change
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="relative">
                                  <Search className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
                                  <input
                                    type="text"
                                    value={recipientQuery}
                                    onChange={(e) => setRecipientQuery(e.target.value)}
                                    placeholder="Search by name, email or user ID (min 2 chars)..."
                                    className="w-full h-11 pl-10 pr-4 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#25D366]"
                                  />
                                  {searchingRecipients && (
                                    <Loader2 className="absolute right-3.5 top-3.5 w-4 h-4 text-[#25D366] animate-spin" />
                                  )}
                                </div>
                                {recipientList.length > 0 && (
                                  <div className="absolute left-0 right-0 top-full mt-1 bg-[#080D13] border border-slate-800 rounded-xl shadow-2xl max-h-56 overflow-y-auto z-20 divide-y divide-slate-800/60">
                                    {recipientList.map((rec) => (
                                      <div
                                        key={rec.uid}
                                        onClick={() => {
                                          setSelectedRecipient(rec);
                                          setRecipientQuery('');
                                          setRecipientList([]);
                                        }}
                                        className="p-3 hover:bg-slate-800/60 flex items-center justify-between cursor-pointer transition-colors"
                                      >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-xs font-bold text-slate-200 shrink-0">
                                            {rec.displayName.slice(0, 2).toUpperCase()}
                                          </div>
                                          <div className="min-w-0">
                                            <div className="text-xs font-semibold text-white truncate">
                                              {rec.displayName}
                                            </div>
                                            <div className="text-[10px] text-slate-400 font-mono truncate">
                                              ID: {rec.uid}
                                            </div>
                                          </div>
                                        </div>
                                        <span className="text-[10px] text-[#25D366] font-semibold bg-emerald-500/10 px-2 py-0.5 rounded shrink-0">
                                          Select
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </>
                            )}
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-300">
                              Transfer Amount ({p2pCurrency === 'nxc' ? currencyCode : 'XP'})
                            </label>
                            <input
                              type="number"
                              min="1"
                              step={p2pCurrency === 'nxc' ? '0.01' : '1'}
                              max={
                                p2pCurrency === 'nxc'
                                  ? resolvedAccount.balance
                                  : resolvedAccount.xpAvailable
                              }
                              value={p2pAmount}
                              onChange={(e) => setP2pAmount(e.target.value)}
                              className="w-full h-11 px-4 rounded-xl bg-slate-900 border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-[#25D366]"
                            />
                            <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                              <span>
                                Rate Fee: {activeFeeFixed} {p2pCurrency.toUpperCase()} + {activeFeePercent}%
                              </span>
                              <span>
                                Available:{' '}
                                {p2pCurrency === 'nxc'
                                  ? `${resolvedAccount.balance} ${currencyCode}`
                                  : `${resolvedAccount.xpAvailable.toLocaleString()} XP`}
                              </span>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-300">
                              Transfer Note (Optional)
                            </label>
                            <input
                              type="text"
                              maxLength={180}
                              value={p2pNote}
                              onChange={(e) => setP2pNote(e.target.value)}
                              placeholder="e.g. Gift XP, tournament reward split..."
                              className="w-full h-11 px-4 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#25D366]"
                            />
                          </div>

                          {/* Pre-confirmation Fee & Deduction Breakdown */}
                          <div className="p-3.5 rounded-xl bg-[#070B10] border border-slate-800 space-y-1.5 text-xs">
                            <div className="flex justify-between text-slate-400">
                              <span>Transfer Amount</span>
                              <span className="font-mono text-white tabular-nums">
                                {numericTransferAmt.toLocaleString()} {p2pCurrency.toUpperCase()}
                              </span>
                            </div>
                            <div className="flex justify-between text-slate-400">
                              <span>Platform Transfer Fee</span>
                              <span className="font-mono text-slate-200 tabular-nums">
                                {calculatedTransferFee.toLocaleString()} {p2pCurrency.toUpperCase()}
                              </span>
                            </div>
                            <div className="flex justify-between pt-1.5 border-t border-slate-800 font-bold">
                              <span className="text-slate-200">Total Deduction</span>
                              <span className="font-mono text-[#25D366] tabular-nums">
                                {totalTransferDeduction.toLocaleString()} {p2pCurrency.toUpperCase()}
                              </span>
                            </div>
                          </div>

                          <button
                            type="submit"
                            disabled={transferringP2p || !selectedRecipient}
                            className="w-full min-h-[46px] py-3 rounded-xl bg-[#25D366] text-slate-950 font-bold text-xs hover:bg-emerald-400 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                          >
                            {transferringP2p && <Loader2 className="w-4 h-4 animate-spin" />}
                            <span>
                              Confirm &amp; Send {numericTransferAmt.toLocaleString()}{' '}
                              {p2pCurrency.toUpperCase()}
                            </span>
                          </button>
                        </form>
                      </div>

                      <div className="lg:col-span-5 space-y-4">
                        <div className="p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-3">
                          <h3 className="text-sm font-bold text-white flex items-center gap-2">
                            <ShieldCheck className="w-4 h-4 text-[#25D366]" />
                            P2P Transfer Guarantee
                          </h3>
                          <p className="text-xs text-slate-300 leading-relaxed">
                            Peer-to-peer transfers are processed atomically on the NEXUS BANK ledger with transparent fee disclosure before submission.
                          </p>
                          <div className="space-y-2 pt-2 border-t border-slate-800 text-xs text-slate-400 tabular-nums">
                            <div className="flex justify-between">
                              <span>Min Transfer:</span>
                              <span className="font-mono text-white">
                                {config.minTransferAmount || 1} {currencyCode}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span>Max Transfer:</span>
                              <span className="font-mono text-white">
                                {(config.maxTransferAmount || 50000).toLocaleString()} {currencyCode}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span>Daily Transfer Limit:</span>
                              <span className="font-mono text-white">
                                {(config.dailyTransferLimit || 100000).toLocaleString()} {currencyCode}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {transferSubTab === 'receive' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div className="p-6 rounded-2xl bg-[#0B1219] border border-slate-800 text-center space-y-4">
                        <div className="w-14 h-14 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center mx-auto text-[#25D366]">
                          <Wallet className="w-7 h-7" />
                        </div>
                        <div>
                          <h2 className="text-base font-bold text-white">Receive via User ID</h2>
                          <p className="text-xs text-slate-400 mt-1">
                            Share your NEXUS User ID so friends can send NXC or XP directly to your wallet.
                          </p>
                        </div>
                        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
                          <div className="text-[10px] uppercase font-semibold text-slate-400">
                            Your NEXUS User ID
                          </div>
                          <div className="text-sm font-mono font-bold text-[#25D366] select-all break-all">
                            {resolvedAccount.uid}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(resolvedAccount.uid);
                              notify('User ID copied to clipboard.', 'success');
                            }}
                            className="min-h-[40px] px-4 py-1.5 rounded-lg bg-[#25D366]/20 text-[#25D366] text-xs font-bold hover:bg-[#25D366]/30 transition-colors inline-flex items-center gap-1.5"
                          >
                            <Copy className="w-3.5 h-3.5" /> Copy User ID
                          </button>
                        </div>
                      </div>

                      <div className="p-6 rounded-2xl bg-[#0B1219] border border-slate-800 text-center space-y-4 flex flex-col justify-between">
                        <div className="space-y-4">
                          <div className="w-14 h-14 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center mx-auto text-[#25D366]">
                            <QrCode className="w-7 h-7" />
                          </div>
                          <div>
                            <h2 className="text-base font-bold text-white">
                              Request XP &amp; QR Payment
                            </h2>
                            <p className="text-xs text-slate-400 mt-1">
                              Create a custom XP/NXC payment request QR code or show your permanent NEXUS Card QR.
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2.5">
                          <button
                            type="button"
                            onClick={() => setQrModalState({ open: true, mode: 'request_xp' })}
                            className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold hover:bg-emerald-400"
                          >
                            Create XP Request QR
                          </button>
                          <button
                            type="button"
                            onClick={() => setQrModalState({ open: true, mode: 'my_qr' })}
                            className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 text-xs font-semibold hover:border-emerald-500/50"
                          >
                            My Card QR
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {transferSubTab === 'history' && (
                    <div className="space-y-4">
                      <div className="p-4 rounded-2xl bg-[#0B1219] border border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="relative">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                          <input
                            type="text"
                            value={txSearch}
                            onChange={(e) => {
                              setTxSearch(e.target.value);
                              setTxPage(1);
                            }}
                            placeholder="Search TxID, description..."
                            className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                          />
                        </div>
                        <select
                          value={txTypeFilter}
                          onChange={(e) => {
                            setTxTypeFilter(e.target.value);
                            setTxPage(1);
                          }}
                          className="h-10 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        >
                          <option value="all">All Types</option>
                          <option value="xp_all">All XP Activity</option>
                          <option value="p2p_all">All P2P Transfers</option>
                          <option value="xp_reward">Game / Esports XP</option>
                          <option value="xp_conversion">XP Conversion</option>
                          <option value="p2p_send">P2P Sent</option>
                          <option value="p2p_receive">P2P Received</option>
                          <option value="card_purchase">Card Purchase</option>
                          <option value="card_renewal">Card Renewal</option>
                          <option value="subscription_all">Subscription Billing</option>
                          <option value="admin_adjustment">Admin Adjustment</option>
                          <option value="credit">Credit</option>
                          <option value="debit">Debit</option>
                          <option value="refund">Refund</option>
                        </select>
                        <select
                          value={txStatusFilter}
                          onChange={(e) => {
                            setTxStatusFilter(e.target.value);
                            setTxPage(1);
                          }}
                          className="h-10 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        >
                          <option value="all">All Statuses</option>
                          <option value="successful">Successful</option>
                          <option value="pending">Pending</option>
                          <option value="failed">Failed</option>
                        </select>
                        <select
                          value={txDateFilter}
                          onChange={(e) => {
                            setTxDateFilter(e.target.value as 'all' | 'today' | '7d' | '30d');
                            setTxPage(1);
                          }}
                          className="h-10 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        >
                          <option value="all">All Time</option>
                          <option value="today">Today</option>
                          <option value="7d">Last 7 Days</option>
                          <option value="30d">Last 30 Days</option>
                        </select>
                      </div>

                      <div className="p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                          <span className="flex items-center gap-1.5 font-semibold text-white">
                            <Filter className="w-3.5 h-3.5 text-[#25D366]" />
                            {filteredTransactions.length} matching transaction
                            {filteredTransactions.length === 1 ? '' : 's'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setStatementOpen(true)}
                            className="text-xs font-semibold text-[#25D366] hover:underline flex items-center gap-1"
                          >
                            <FileText className="w-3.5 h-3.5" /> Export Statement
                          </button>
                        </div>

                        {pagedTransactions.length === 0 ? (
                          <p className="py-10 text-center text-xs text-slate-500">
                            No transactions match your current filters.
                          </p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead>
                                <tr className="border-b border-slate-800 text-slate-400">
                                  <th className="py-2 pr-3">Date &amp; Time</th>
                                  <th className="py-2 pr-3">Transaction ID</th>
                                  <th className="py-2 pr-3">Description</th>
                                  <th className="py-2 pr-3">Status</th>
                                  <th className="py-2 pr-3 text-right">Amount</th>
                                  <th className="py-2 text-right">Balance After</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/60">
                                {pagedTransactions.map((tx) => (
                                  <tr
                                    key={tx.txId}
                                    onClick={() => setSelectedTx(tx)}
                                    className="hover:bg-slate-800/40 cursor-pointer"
                                  >
                                    <td className="py-2.5 pr-3 whitespace-nowrap text-slate-400">
                                      {formatBankDateTime(tx.createdAtMs)}
                                    </td>
                                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-300">
                                      {tx.txId}
                                    </td>
                                    <td className="py-2.5 pr-3 text-slate-200 max-w-[260px] truncate">
                                      {tx.description}
                                    </td>
                                    <td className="py-2.5 pr-3">
                                      <span
                                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                          tx.status === 'successful'
                                            ? 'bg-emerald-500/15 text-[#25D366]'
                                            : tx.status === 'pending'
                                              ? 'bg-amber-500/15 text-amber-300'
                                              : 'bg-rose-500/15 text-rose-300'
                                        }`}
                                      >
                                        {tx.status}
                                      </span>
                                    </td>
                                    <td
                                      className={`py-2.5 pr-3 text-right font-mono tabular-nums font-bold ${
                                        tx.amount >= 0 && tx.xpDelta >= 0
                                          ? 'text-[#25D366]'
                                          : 'text-rose-300'
                                      }`}
                                    >
                                      {tx.amount !== 0
                                        ? `${tx.amount > 0 ? '+' : ''}${formatBankCurrency(tx.amount, tx.currency)}`
                                        : `${tx.xpDelta > 0 ? '+' : ''}${tx.xpDelta} XP`}
                                    </td>
                                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-300">
                                      {formatBankCurrency(tx.updatedBalance, tx.currency)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {totalTxPages > 1 && (
                          <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-xs">
                            <span className="text-slate-400">
                              Page {Math.min(txPage, totalTxPages)} of {totalTxPages}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={txPage <= 1}
                                onClick={() => setTxPage((p) => Math.max(1, p - 1))}
                                className="p-2 rounded-lg bg-slate-900 border border-slate-700 disabled:opacity-40"
                              >
                                <ChevronLeft className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={txPage >= totalTxPages}
                                onClick={() => setTxPage((p) => Math.min(totalTxPages, p + 1))}
                                className="p-2 rounded-lg bg-slate-900 border border-slate-700 disabled:opacity-40"
                              >
                                <ChevronRight className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* =========================================================
                  4. REWARDS TAB — XP WALLET, GAMING REWARDS, SUBSCRIPTIONS
                 ========================================================= */}
              {bottomTab === 'rewards' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
                    {(
                      [
                        { id: 'xp_wallet', label: 'XP Wallet & Converter', icon: Coins },
                        { id: 'gaming', label: 'Gaming & Tournament Rewards', icon: Trophy },
                        { id: 'subscriptions', label: 'Subscription & Perks', icon: Crown },
                      ] as const
                    ).map((sec) => {
                      const Icon = sec.icon;
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => setRewardsFocus(sec.id)}
                          className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                            rewardsFocus === sec.id
                              ? 'bg-[#25D366] text-slate-950'
                              : 'bg-slate-900 text-slate-300 border border-slate-800 hover:text-white'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{sec.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {rewardsFocus === 'xp_wallet' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                      <div className="lg:col-span-5 p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-4">
                        <div className="flex items-center gap-2">
                          <Coins className="w-5 h-5 text-[#25D366]" />
                          <h2 className="text-base font-bold text-white">
                            Convert XP to {currencyCode} Balance
                          </h2>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5 text-xs">
                          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                            <span className="text-[11px] text-slate-400 block">Available XP</span>
                            <span className="text-lg font-mono font-bold text-[#25D366] tabular-nums">
                              {resolvedAccount.xpAvailable.toLocaleString()} XP
                            </span>
                          </div>
                          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                            <span className="text-[11px] text-slate-400 block">Earned Total</span>
                            <span className="text-lg font-mono font-bold text-white tabular-nums">
                              {(resolvedAccount.xpEarnedTotal + resolvedAccount.xpAdminBonus).toLocaleString()}{' '}
                              XP
                            </span>
                          </div>
                          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                            <span className="text-[11px] text-slate-400 block">Converted</span>
                            <span className="font-mono font-bold text-slate-200 tabular-nums">
                              {resolvedAccount.xpConvertedTotal.toLocaleString()} XP
                            </span>
                          </div>
                          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                            <span className="text-[11px] text-slate-400 block">Spent on Cards</span>
                            <span className="font-mono font-bold text-slate-200 tabular-nums">
                              {resolvedAccount.xpSpentTotal.toLocaleString()} XP
                            </span>
                          </div>
                        </div>

                        {config.dailyXpCap > 0 && (
                          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1.5 text-xs">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-400">Today&apos;s Game/Tournament XP Cap</span>
                              <span className="font-mono font-bold text-[#25D366] tabular-nums">
                                {(resolvedAccount.dailyXpDayKey === new Date().toISOString().slice(0, 10)
                                  ? resolvedAccount.dailyXpEarned || 0
                                  : 0
                                ).toLocaleString()}{' '}
                                / {config.dailyXpCap.toLocaleString()} XP
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                              <div
                                className="h-full bg-[#25D366] rounded-full transition-all"
                                style={{
                                  width: `${Math.min(
                                    100,
                                    Math.round(
                                      ((resolvedAccount.dailyXpDayKey === new Date().toISOString().slice(0, 10)
                                        ? resolvedAccount.dailyXpEarned || 0
                                        : 0) /
                                        Math.max(1, config.dailyXpCap)) *
                                        100
                                    )
                                  )}%`,
                                }}
                              />
                            </div>
                          </div>
                        )}

                        <form
                          onSubmit={handleConvertXp}
                          className="space-y-3 pt-2 border-t border-slate-800"
                        >
                          <div className="text-xs text-slate-400 flex items-center justify-between">
                            <span>Admin Conversion Rate:</span>
                            <strong className="text-[#25D366] font-mono">
                              {config.xpPerCredit} XP = 1 {currencyCode}
                            </strong>
                          </div>
                          <label className="block text-xs text-slate-300">
                            XP to Convert (Min {config.minXpConversion} XP)
                            <input
                              type="number"
                              min={config.minXpConversion}
                              max={Math.max(config.minXpConversion, resolvedAccount.xpAvailable)}
                              value={xpInput}
                              onChange={(e) => setXpInput(e.target.value)}
                              className="mt-1.5 w-full h-11 px-3 rounded-xl bg-slate-900 border border-slate-700 text-sm font-mono text-white"
                            />
                          </label>
                          <div className="flex items-center gap-2">
                            {[0.25, 0.5, 1].map((ratio) => (
                              <button
                                key={ratio}
                                type="button"
                                onClick={() =>
                                  setXpInput(String(Math.floor(resolvedAccount.xpAvailable * ratio)))
                                }
                                className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-[11px] font-semibold text-slate-300 hover:border-[#25D366]/50"
                              >
                                {ratio === 1 ? 'MAX' : `${ratio * 100}%`}
                              </button>
                            ))}
                          </div>
                          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between text-xs">
                            <span className="text-emerald-200">You will receive:</span>
                            <span className="font-mono font-bold text-[#25D366] text-sm">
                              +{formatBankCurrency(previewCreditsFromXp, currencySymbol)}
                            </span>
                          </div>
                          <button
                            type="submit"
                            disabled={
                              convertingXp ||
                              !config.enabled ||
                              !config.xpPaymentEnabled ||
                              resolvedAccount.status !== 'active' ||
                              parsedXpAmount < config.minXpConversion ||
                              parsedXpAmount > resolvedAccount.xpAvailable
                            }
                            className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 transition-colors"
                          >
                            {convertingXp ? 'Converting...' : 'Convert XP Now'}
                          </button>
                        </form>
                      </div>

                      <div className="lg:col-span-7 p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-white">XP Wallet Activity History</h3>
                          <button
                            type="button"
                            onClick={() => goTransfer('send', { currency: 'xp' })}
                            className="text-xs font-semibold text-[#25D366] hover:underline"
                          >
                            Transfer XP &rarr;
                          </button>
                        </div>
                        {xpTransactions.length === 0 ? (
                          <p className="py-10 text-center text-xs text-slate-500">
                            No XP conversions or XP rewards recorded yet.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {xpTransactions.slice(0, 15).map((tx) => (
                              <div
                                key={tx.txId}
                                onClick={() => setSelectedTx(tx)}
                                className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 flex items-center justify-between gap-2 text-xs cursor-pointer hover:border-slate-700"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-white truncate">
                                    {tx.description}
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    {formatBankDateTime(tx.createdAtMs)}
                                  </div>
                                </div>
                                <div className="text-right font-mono tabular-nums shrink-0">
                                  {tx.xpDelta !== 0 && (
                                    <div
                                      className={
                                        tx.xpDelta > 0
                                          ? 'text-[#25D366] font-bold'
                                          : 'text-rose-300 font-bold'
                                      }
                                    >
                                      {tx.xpDelta > 0 ? '+' : ''}
                                      {tx.xpDelta.toLocaleString()} XP
                                    </div>
                                  )}
                                  {tx.amount !== 0 && (
                                    <div className="text-[11px] text-emerald-300">
                                      {tx.amount > 0 ? '+' : ''}
                                      {formatBankCurrency(tx.amount, tx.currency)}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {rewardsFocus === 'gaming' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                      <div className="lg:col-span-6 p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Trophy className="w-5 h-5 text-[#25D366]" />
                            <h2 className="text-base font-bold text-white">
                              Game Hub &amp; Tournament Payouts
                            </h2>
                          </div>
                          {onOpenGameHub && (
                            <button
                              type="button"
                              onClick={onOpenGameHub}
                              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold flex items-center gap-1.5"
                            >
                              <Gamepad2 className="w-4 h-4" /> Open Game Hub
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-slate-400">
                          Verified admin-configured XP payouts credited automatically into your NEXUS BANK XP Wallet from competitive matches and tournaments (protected by idempotency keys against duplicate credits).
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                          <div className="p-3 rounded-xl bg-[#25D366]/10 border border-[#25D366]/35">
                            <span className="text-[11px] text-emerald-300 block">Verified Game XP</span>
                            <span className="font-mono font-bold text-[#25D366] text-sm tabular-nums">
                              {(resolvedAccount.xpEarnedTotal || 0).toLocaleString()} XP
                            </span>
                          </div>
                          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35">
                            <span className="text-[11px] text-amber-300 block">Available XP Wallet</span>
                            <span className="font-mono font-bold text-amber-300 text-sm tabular-nums">
                              {(resolvedAccount.xpAvailable || 0).toLocaleString()} XP
                            </span>
                          </div>
                          <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/35">
                            <span className="text-[11px] text-sky-300 block">Player Level</span>
                            <span className="font-mono font-bold text-sky-300 text-sm tabular-nums">
                              Lv.{resolvedAccount.level || 1}
                            </span>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 text-xs">
                          {[
                            { label: 'Match Win', val: config.gameXpRewards?.win ?? 0 },
                            { label: 'Match Draw', val: config.gameXpRewards?.draw ?? 0 },
                            { label: 'Participation', val: config.gameXpRewards?.loss ?? 0 },
                            { label: 'Online Bonus', val: config.gameXpRewards?.onlineBonus ?? 0 },
                            { label: 'Tournament Champion', val: config.gameXpRewards?.tournamentWin ?? 0 },
                            { label: 'Daily Cap', val: config.dailyXpCap ?? 0 },
                          ].map((row) => (
                            <div
                              key={row.label}
                              className="p-3 rounded-xl bg-slate-900/70 border border-slate-800"
                            >
                              <span className="text-[11px] text-slate-400 block">{row.label}</span>
                              <span className="font-mono font-bold text-[#25D366] tabular-nums">
                                +{(row.val ?? 0).toLocaleString()} XP
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="lg:col-span-6 p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-sm font-bold text-white">Recent Gaming XP Credits</h3>
                          <button
                            type="button"
                            onClick={() => goTransfer('history', { txFilter: 'xp_reward' })}
                            className="text-xs font-semibold text-[#25D366] hover:underline"
                          >
                            Full Gaming Ledger &rarr;
                          </button>
                        </div>
                        {transactions.filter((t) => t.type === 'xp_reward').length === 0 ? (
                          <p className="py-8 text-center text-xs text-slate-500">
                            No gaming rewards credited yet. Play in Game Hub to earn XP.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {transactions
                              .filter((t) => t.type === 'xp_reward')
                              .slice(0, 8)
                              .map((tx) => (
                                <div
                                  key={tx.txId}
                                  onClick={() => setSelectedTx(tx)}
                                  className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 flex items-center justify-between gap-2 text-xs cursor-pointer"
                                >
                                  <div className="min-w-0">
                                    <div className="font-semibold text-white truncate">
                                      {tx.description}
                                    </div>
                                    <div className="text-[11px] text-slate-400">
                                      {formatBankDateTime(tx.createdAtMs)}
                                    </div>
                                  </div>
                                  <span className="font-mono font-bold text-[#25D366] shrink-0">
                                    +{tx.xpDelta.toLocaleString()} XP
                                  </span>
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {rewardsFocus === 'subscriptions' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                      <div className="lg:col-span-6 p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Crown className="w-5 h-5 text-[#25D366]" />
                            <h2 className="text-base font-bold text-white">
                              My Subscription &amp; Membership
                            </h2>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              hasPaidSubscription
                                ? 'bg-emerald-500/15 text-[#25D366]'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {hasPaidSubscription ? 'ACTIVE' : 'STANDARD'}
                          </span>
                        </div>

                        <dl className="grid grid-cols-2 gap-3 text-xs">
                          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                            <dt className="text-[11px] text-slate-400">Current Plan</dt>
                            <dd className="font-bold text-white mt-0.5">{activePlanName}</dd>
                          </div>
                          <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                            <dt className="text-[11px] text-slate-400">Validity</dt>
                            <dd className="font-mono font-bold text-[#25D366] mt-0.5">
                              {activeSubscription?.expiresAtMs
                                ? formatPlanCountdown(activeSubscription.expiresAtMs)
                                : 'No expiration'}
                            </dd>
                          </div>
                        </dl>

                        <div className="flex flex-wrap gap-2">
                          {onOpenSubscriptionModal && (
                            <>
                              <button
                                type="button"
                                onClick={() => onOpenSubscriptionModal('blue_badge')}
                                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold hover:bg-emerald-400"
                              >
                                {hasPaidSubscription ? 'Renew / Manage Plan' : 'Buy Blue Verified'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenSubscriptionModal('vip')}
                                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-100 text-xs font-bold hover:border-emerald-500/50"
                              >
                                Upgrade Membership
                              </button>
                            </>
                          )}
                          {onOpenSubscriptionDashboard && (
                            <button
                              type="button"
                              onClick={onOpenSubscriptionDashboard}
                              className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 text-xs font-semibold hover:text-white"
                            >
                              Open Full Subscription Center
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="lg:col-span-6 p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-3">
                        <h3 className="text-sm font-bold text-white">Subscription Payment History</h3>
                        {(!billingStatus?.requests || billingStatus.requests.length === 0) ? (
                          <p className="py-8 text-center text-xs text-slate-500">
                            No subscription billing requests found yet.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {billingStatus.requests.map((req) => (
                              <div
                                key={req.id}
                                className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-white truncate">
                                    {req.planId.toUpperCase()} &bull; {req.billingCycle}
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    {formatPlanDate(req.createdAtMs)} &bull; {formatBdt(req.amountBdt)}
                                  </div>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                                    req.status === 'approved'
                                      ? 'bg-emerald-500/15 text-[#25D366]'
                                      : req.status === 'pending'
                                        ? 'bg-amber-500/15 text-amber-300'
                                        : 'bg-rose-500/15 text-rose-300'
                                  }`}
                                >
                                  {req.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* =========================================================
                  5. PROFILE TAB — ACCOUNT DETAILS, SECURITY, NOTIFICATIONS
                 ========================================================= */}
              {bottomTab === 'profile' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Account Details & Security Shortcuts */}
                  <div className="lg:col-span-5 space-y-4">
                    <div className="p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                          {resolvedAccount.avatarUrl || currentAvatar ? (
                            <img
                              src={resolvedAccount.avatarUrl || currentAvatar}
                              alt={resolvedAccount.displayName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-sm font-bold text-[#25D366]">
                              {resolvedAccount.displayName.slice(0, 2).toUpperCase()}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <h2 className="text-sm font-bold text-white truncate">
                            {resolvedAccount.displayName}
                          </h2>
                          <p className="text-[11px] font-mono text-slate-400 truncate">
                            UID: {resolvedAccount.uid}
                          </p>
                        </div>
                      </div>

                      <dl className="grid grid-cols-2 gap-2.5 text-xs">
                        <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                          <dt className="text-[10px] text-slate-400 uppercase">Status</dt>
                          <dd className="font-bold text-[#25D366] uppercase mt-0.5">
                            {resolvedAccount.status}
                          </dd>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                          <dt className="text-[10px] text-slate-400 uppercase">Membership</dt>
                          <dd className="font-bold text-white mt-0.5 truncate">{membershipDisplay}</dd>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                          <dt className="text-[10px] text-slate-400 uppercase">Available XP</dt>
                          <dd className="font-mono font-bold text-[#25D366] mt-0.5">
                            {resolvedAccount.xpAvailable.toLocaleString()} XP
                          </dd>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                          <dt className="text-[10px] text-slate-400 uppercase">{currencyCode} Wallet</dt>
                          <dd className="font-mono font-bold text-white mt-0.5">
                            {formatBankCurrency(resolvedAccount.balance, currencySymbol)}
                          </dd>
                        </div>
                      </dl>

                      <div className="space-y-2 pt-2 border-t border-slate-800">
                        {onOpenPrivacySettings && (
                          <button
                            type="button"
                            onClick={onOpenPrivacySettings}
                            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-[#25D366]/50 text-xs font-semibold text-white flex items-center justify-between"
                          >
                            <span className="flex items-center gap-2">
                              <Shield className="w-4 h-4 text-[#25D366]" /> Privacy &amp; Security
                            </span>
                            <ChevronRight className="w-4 h-4 text-slate-400" />
                          </button>
                        )}
                        {onOpenSecurityPasskeys && (
                          <button
                            type="button"
                            onClick={onOpenSecurityPasskeys}
                            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-[#25D366]/50 text-xs font-semibold text-white flex items-center justify-between"
                          >
                            <span className="flex items-center gap-2">
                              <KeyRound className="w-4 h-4 text-[#25D366]" /> Login &amp; Passkey Settings
                            </span>
                            <ChevronRight className="w-4 h-4 text-slate-400" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setStatementOpen(true)}
                          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-[#25D366]/50 text-xs font-semibold text-white flex items-center justify-between"
                        >
                          <span className="flex items-center gap-2">
                            <FileText className="w-4 h-4 text-[#25D366]" /> Digital Account Statement
                          </span>
                          <ChevronRight className="w-4 h-4 text-slate-400" />
                        </button>
                        {isAdmin && onOpenAdminBank && (
                          <button
                            type="button"
                            onClick={onOpenAdminBank}
                            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs font-bold text-amber-300 flex items-center justify-between"
                          >
                            <span className="flex items-center gap-2">
                              <ShieldCheck className="w-4 h-4" /> NEXUS BANK Admin Console
                            </span>
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Bank Preferences */}
                    <div className="p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-4">
                      <h3 className="text-sm font-bold text-white">Banking Alert Settings</h3>
                      {(
                        [
                          {
                            key: 'notificationsEnabled',
                            label: 'Enable Banking Notifications',
                            desc: 'Receive alerts for card approvals and balance updates.',
                          },
                          {
                            key: 'txAlertsEnabled',
                            label: 'Transaction Alerts',
                            desc: 'Notify on every XP transfer, conversion, or credit.',
                          },
                          {
                            key: 'promoAlertsEnabled',
                            label: 'Promotional Card Drops',
                            desc: 'Alert when discounted Silver/Gold/Black editions publish.',
                          },
                        ] as const
                      ).map((row) => (
                        <label
                          key={row.key}
                          className="flex items-start justify-between gap-3 cursor-pointer"
                        >
                          <div>
                            <div className="text-xs font-semibold text-white">{row.label}</div>
                            <div className="text-[11px] text-slate-400">{row.desc}</div>
                          </div>
                          <input
                            type="checkbox"
                            disabled={savingSettings}
                            checked={Boolean(resolvedAccount[row.key])}
                            onChange={(e) => void handleToggleSetting(row.key, e.target.checked)}
                            className="w-4 h-4 mt-0.5 accent-[#25D366] shrink-0"
                          />
                        </label>
                      ))}
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 flex items-start gap-2.5 text-[11px] text-slate-400">
                      <Info className="w-4 h-4 text-[#25D366] shrink-0 mt-0.5" />
                      <p>
                        NEXUS BANK is an in-app virtual banking and card system for NEXUS CHAT PRO accounts. Virtual balances, XP credits, and cards are valid strictly inside the platform.
                      </p>
                    </div>
                  </div>

                  {/* Notifications Inbox */}
                  <div
                    ref={profileNotificationsRef}
                    className="lg:col-span-7 p-5 rounded-2xl bg-[#0B1219] border border-slate-800 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-white">Banking Notifications</h2>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-slate-400">{unreadNotifications} unread</span>
                        {unreadNotifications > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleMarkAllNotifsRead()}
                            className="text-xs font-semibold text-[#25D366] hover:underline"
                          >
                            Mark all read
                          </button>
                        )}
                      </div>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="py-10 text-center text-xs text-slate-500">
                        No banking alerts received yet.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {notifications.map((n) => (
                          <div
                            key={n.notifId}
                            className={`p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 ${
                              n.read
                                ? 'bg-slate-900/50 border-slate-800 text-slate-400'
                                : 'bg-[#25D366]/5 border-[#25D366]/35 text-slate-100'
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="font-bold text-white">{n.title}</div>
                              <p>{n.message}</p>
                              <div className="text-[10px] text-slate-500">
                                {formatBankDateTime(n.createdAtMs)}
                              </div>
                            </div>
                            {!n.read && (
                              <button
                                type="button"
                                onClick={() => void handleMarkNotifRead(n.notifId)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#25D366]/20 text-[#25D366] font-bold text-[10px] shrink-0"
                              >
                                Mark Read
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* ===== FIXED BANKING BOTTOM NAVIGATION (5 DESTINATIONS) ===== */}
      <nav
        aria-label="NEXUS BANK navigation"
        className="nx-edge-footer bg-[#080D13]/95 border-t border-slate-800/90 pt-1.5"
      >
        <div className="max-w-3xl mx-auto grid grid-cols-5 gap-1">
          {(
            [
              { id: 'home', label: 'Home', icon: Home },
              { id: 'cards', label: 'My Cards', icon: CreditCard },
              { id: 'transfer', label: 'Transfer', icon: ArrowRightLeft },
              { id: 'rewards', label: 'Rewards', icon: Trophy },
              { id: 'profile', label: 'Profile', icon: UserCheck, badge: unreadNotifications },
            ] as Array<{
              id: BottomNavTab;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
              badge?: number;
            }>
          ).map((navItem) => {
            const Icon = navItem.icon;
            const active = bottomTab === navItem.id;
            return (
              <button
                key={navItem.id}
                type="button"
                onClick={() => {
                  setBottomTab(navItem.id);
                  scrollTop();
                }}
                className={`relative min-h-[48px] px-1 py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active ? 'text-[#25D366] bg-[#25D366]/10' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                <span className="text-[10px] sm:text-[11px] font-semibold leading-tight truncate max-w-full">
                  {navItem.label}
                </span>
                {navItem.badge !== undefined && navItem.badge > 0 && (
                  <span className="absolute top-1 right-1/4 min-w-[15px] h-[15px] px-1 rounded-full bg-[#25D366] text-slate-950 text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {navItem.badge > 9 ? '9+' : navItem.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* ===== QR PAYMENT & REQUEST MODAL ===== */}
      <NexusBankQrModal
        isOpen={qrModalState.open}
        initialMode={qrModalState.mode}
        account={resolvedAccount}
        activeCard={activeCard}
        onClose={() => setQrModalState((prev) => ({ ...prev, open: false }))}
        onScannedTransferIntent={handleScannedIntent}
      />

      {/* ===== DIGITAL ACCOUNT STATEMENT MODAL ===== */}
      <NexusBankStatementModal
        isOpen={statementOpen}
        account={resolvedAccount}
        activeCard={activeCard}
        transactions={transactions}
        currencyCode={currencyCode}
        currencySymbol={currencySymbol}
        onClose={() => setStatementOpen(false)}
        onDownloaded={(msg) => notify(msg, 'success')}
      />

      {/* ===== ALL-IN-ONE ADD MONEY / DEPOSIT MODAL ===== */}
      <NexusBankDepositModal
        isOpen={depositModalOpen}
        currentBalance={resolvedAccount.balance}
        currencyCode={currencyCode}
        currencySymbol={currencySymbol}
        config={config}
        onClose={() => setDepositModalOpen(false)}
        onDepositSubmitted={() => {
          notify('Deposit request submitted! Admin will verify and credit your balance.', 'success');
        }}
        onNotice={(msg, type) => notify(msg, type === 'err' ? 'error' : 'success')}
      />

      {/* ===== PURCHASE / RENEWAL CHECKOUT MODAL ===== */}
      {(buyModalCard || renewModalCard) && (
        <NexusCardCheckoutModal
          isOpen
          mode={renewModalCard ? 'renewal' : 'purchase'}
          catalogCard={
            buyModalCard ||
            catalog.find((c) => c.catalogId === renewModalCard?.catalogId) || {
              catalogId: renewModalCard!.catalogId,
              title: renewModalCard!.title,
              category: renewModalCard!.category,
              subtitle: `${renewModalCard!.category.toUpperCase()} Edition`,
              description: '',
              priceCredits:
                renewModalCard!.category === 'black'
                  ? 250
                  : renewModalCard!.category === 'gold'
                    ? 120
                    : 60,
              xpPrice:
                renewModalCard!.category === 'black'
                  ? 2500
                  : renewModalCard!.category === 'gold'
                    ? 1200
                    : 600,
              discountPercent: 0,
              stockTotal: 1,
              stockRemaining: 1,
              soldCount: 0,
              maxPerUser: 1,
              published: true,
              available: true,
              benefits: renewModalCard!.benefits || [],
              badgeText: '',
              cardStylePreset: renewModalCard!.category,
              defaultDurationType: renewModalCard!.durationType || config.defaultCardDurationType,
              defaultDurationDays: renewModalCard!.durationDays || config.defaultCardDurationDays,
              createdAtMs: renewModalCard!.issuedAtMs,
              updatedAtMs: renewModalCard!.updatedAtMs,
            }
          }
          renewCard={renewModalCard}
          config={config}
          account={resolvedAccount}
          onClose={() => {
            setBuyModalCard(null);
            setRenewModalCard(null);
          }}
          onSuccess={handleCheckoutSuccess}
        />
      )}

      {/* ===== TRANSACTION RECEIPT MODAL ===== */}
      {selectedTx && (
        <div
          onClick={() => setSelectedTx(null)}
          className="fixed inset-0 z-[1220] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0B1219] border border-slate-700 p-5 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Transaction Receipt</h3>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <dl className="space-y-2.5">
              <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800">
                <dt className="text-slate-400">Transaction ID</dt>
                <dd className="font-mono text-white">{selectedTx.txId}</dd>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800">
                <dt className="text-slate-400">Status</dt>
                <dd className="uppercase font-bold text-[#25D366]">{selectedTx.status}</dd>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800">
                <dt className="text-slate-400">Type</dt>
                <dd className="uppercase text-slate-200">{selectedTx.type.replace(/_/g, ' ')}</dd>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800">
                <dt className="text-slate-400">Amount</dt>
                <dd className="font-mono font-bold text-white">
                  {selectedTx.amount !== 0
                    ? `${selectedTx.amount > 0 ? '+' : ''}${formatBankCurrency(selectedTx.amount, selectedTx.currency)}`
                    : `${selectedTx.xpDelta > 0 ? '+' : ''}${selectedTx.xpDelta} XP`}
                </dd>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800">
                <dt className="text-slate-400">Previous Balance</dt>
                <dd className="font-mono text-slate-300">
                  {formatBankCurrency(selectedTx.previousBalance, selectedTx.currency)}
                </dd>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800">
                <dt className="text-slate-400">Updated Balance</dt>
                <dd className="font-mono font-bold text-[#25D366]">
                  {formatBankCurrency(selectedTx.updatedBalance, selectedTx.currency)}
                </dd>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800">
                <dt className="text-slate-400">Counterparty</dt>
                <dd className="text-slate-200">{selectedTx.counterparty}</dd>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800">
                <dt className="text-slate-400">Timestamp</dt>
                <dd className="text-slate-300">{formatBankDateTime(selectedTx.createdAtMs)}</dd>
              </div>
              <div className="pt-1">
                <dt className="text-slate-400 mb-1">Description</dt>
                <dd className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-200">
                  {selectedTx.description}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      )}
    </div>
  );
};
