import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  Coins,
  CreditCard,
  Edit3,
  History,
  Landmark,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  NexusBankAccountStatus,
  NexusBankCard,
  NexusBankCardStatus,
  NexusBankCatalogCard,
  NexusBankConfig,
  NexusBankPurchase,
  NexusCardCategory,
  NexusCardDurationType,
} from '../types';
import {
  adjustBankAccountAdmin,
  assignBankCardToUser,
  computeDiscountedPrice,
  createBankCatalogCard,
  deleteBankCatalogCard,
  fetchNexusBankAdminOverview,
  formatBankCurrency,
  formatBankDateTime,
  formatCardValidityRemaining,
  NexusBankAdminOverviewData,
  NexusBankUserDirectoryItem,
  refundBankPurchaseAdmin,
  renewBankCardAdmin,
  replaceBankCardAdmin,
  resolveClientDurationDays,
  reviewBankPurchaseRequest,
  saveNexusBankAdminConfig,
  updateBankCardExpiryAdmin,
  updateBankCardStatusAdmin,
  updateBankCatalogCard,
} from '../services/nexusBankService';
import { NexusCheckoutAdminPanel } from './NexusCheckoutAdminPanel';
import { NexusBankDepositsAdminTab } from './NexusBankDepositsAdminTab';

interface NexusBankAdminPanelProps {
  isSuperAdmin: boolean;
  onNotifyToast: (msg: string, isError?: boolean) => void;
  requireSensitiveConfirm?: (label: string, run: () => Promise<void>) => void;
}

type AdminBankTab =
  | 'overview'
  | 'catalog'
  | 'purchases'
  | 'deposits'
  | 'issued_cards'
  | 'accounts'
  | 'premium_checkout'
  | 'ledger_audit';

interface CatalogDraftForm {
  editingId: string | null;
  title: string;
  category: NexusCardCategory;
  subtitle: string;
  description: string;
  priceCredits: string;
  priceBdt: string;
  xpPrice: string;
  discountPercent: string;
  stockTotal: string;
  maxPerUser: string;
  defaultDurationType: NexusCardDurationType;
  defaultDurationDays: string;
  badgeText: string;
  benefitsText: string;
  published: boolean;
  available: boolean;
}

const CATEGORY_PRESETS: Record<
  NexusCardCategory,
  {
    title: string;
    subtitle: string;
    description: string;
    priceCredits: string;
    xpPrice: string;
    stockTotal: string;
    maxPerUser: string;
    badgeText: string;
    benefitsText: string;
  }
> = {
  silver: {
    title: 'NEXUS SILVER EDITION',
    subtitle: 'Brushed Sterling Virtual Card',
    description:
      'Essential brushed-metallic Silver tier card for verified NEXUS CHAT PRO members with instant ledger access.',
    priceCredits: '100',
    xpPrice: '1000',
    stockTotal: '250',
    maxPerUser: '2',
    badgeText: 'SILVER',
    benefitsText: [
      'Official Virtual NEXUS Silver Card Identity',
      'Standard XP-to-Balance Wallet Conversion',
      'Instant In-App Card Store & Ledger Access',
      'Verified Cardholder Crest & QR Portrait',
    ].join('\n'),
  },
  gold: {
    title: 'NEXUS GOLD SOVEREIGN',
    subtitle: '24K Burnished Gold Metallic Card',
    description:
      'Elevated Gold tier membership card with sovereign filigree accents, priority card review, and 5% Store Drop bonus.',
    priceCredits: '350',
    xpPrice: '3500',
    stockTotal: '100',
    maxPerUser: '2',
    badgeText: 'GOLD TIER',
    benefitsText: [
      'Everything in Silver + Priority Card Processing',
      '5% Bonus Discount on Future Card Store Drops',
      'Priority Support & Tournament Showcase Crest',
      'Enhanced Gold Filigree Custom Accent Options',
    ].join('\n'),
  },
  black: {
    title: 'NEXUS BLACK CENTURION',
    subtitle: 'Founder-Class Brushed Obsidian Card',
    description:
      'Pinnacle obsidian metallic edition reserved for top contributors and VIP members with 10% edition savings.',
    priceCredits: '900',
    xpPrice: '9000',
    stockTotal: '40',
    maxPerUser: '1',
    badgeText: 'OBSIDIAN VIP',
    benefitsText: [
      'Founder-Class Brushed Obsidian Virtual Card',
      '10% Member Discount on Special Edition Drops',
      'VIP Priority Ledger Verification & Prestige Title',
      'Exclusive Obsidian & Platinum Card Engraving',
    ].join('\n'),
  },
};

function makeEmptyCatalogForm(category: NexusCardCategory = 'silver'): CatalogDraftForm {
  const p = CATEGORY_PRESETS[category];
  return {
    editingId: null,
    title: p.title,
    category,
    subtitle: p.subtitle,
    description: p.description,
    priceCredits: p.priceCredits,
    priceBdt: String(Math.round((Number(p.priceCredits) || 100) * 2)),
    xpPrice: p.xpPrice,
    discountPercent: '0',
    stockTotal: p.stockTotal,
    maxPerUser: p.maxPerUser,
    defaultDurationType: '3_months',
    defaultDurationDays: '90',
    badgeText: p.badgeText,
    benefitsText: p.benefitsText,
    published: true,
    available: true,
  };
}

function categoryPillClass(category: NexusCardCategory): string {
  if (category === 'black') {
    return 'bg-zinc-900 text-zinc-100 border-zinc-600/80';
  }
  if (category === 'gold') {
    return 'bg-amber-500/15 text-amber-300 border-amber-400/40';
  }
  return 'bg-slate-400/15 text-slate-200 border-slate-400/40';
}

export const NexusBankAdminPanel: React.FC<NexusBankAdminPanelProps> = ({
  isSuperAdmin,
  onNotifyToast,
  requireSensitiveConfirm,
}) => {
  const [overview, setOverview] = useState<NexusBankAdminOverviewData | null>(null);
  const [draftConfig, setDraftConfig] = useState<NexusBankConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [inlineNotice, setInlineNotice] = useState<{ msg: string; isError?: boolean } | null>(null);
  const [activeTab, setActiveTab] = useState<AdminBankTab>('overview');
  const [savingConfig, setSavingConfig] = useState(false);
  const [pendingDepositCount, setPendingDepositCount] = useState(0);

  const onNotifyToastRef = useRef(onNotifyToast);
  useEffect(() => {
    onNotifyToastRef.current = onNotifyToast;
  }, [onNotifyToast]);

  const notifyPanel = useCallback((msg: string, isError = false) => {
    setInlineNotice({ msg, isError });
    onNotifyToastRef.current(msg, isError);
  }, []);

  // Catalog form / modal
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [catalogForm, setCatalogForm] = useState<CatalogDraftForm>(() => makeEmptyCatalogForm('silver'));
  const [catalogBusy, setCatalogBusy] = useState(false);

  // Purchase review & refund state
  const [purchaseFilter, setPurchaseFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [busyPurchaseId, setBusyPurchaseId] = useState<string | null>(null);
  const [rejectModalPurchaseId, setRejectModalPurchaseId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [refundModalPurchase, setRefundModalPurchase] = useState<NexusBankPurchase | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [busyRefund, setBusyRefund] = useState(false);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);

  // Issued cards filter, renew & direct assign modal
  const [cardSearch, setCardSearch] = useState('');
  const [cardCategoryFilter, setCardCategoryFilter] = useState<'all' | NexusCardCategory>('all');
  const [cardStatusFilter, setCardStatusFilter] = useState<'all' | NexusBankCardStatus>('all');
  const [busyCardId, setBusyCardId] = useState<string | null>(null);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignUid, setAssignUid] = useState('');
  const [assignCategory, setAssignCategory] = useState<NexusCardCategory>('gold');
  const [assignCatalogId, setAssignCatalogId] = useState('');
  const [assignTitle, setAssignTitle] = useState('');
  const [assignDurationType, setAssignDurationType] = useState<NexusCardDurationType>('3_months');
  const [assignDurationDays, setAssignDurationDays] = useState('90');
  const [assignNote, setAssignNote] = useState('');
  const [assignBusy, setAssignBusy] = useState(false);
  const [renewCardTarget, setRenewCardTarget] = useState<NexusBankCard | null>(null);
  const [renewDurationType, setRenewDurationType] = useState<NexusCardDurationType>('3_months');
  const [renewCustomDays, setRenewCustomDays] = useState('90');
  const [renewReason, setRenewReason] = useState('');
  const [renewBusy, setRenewBusy] = useState(false);

  // Accounts & Balance Adjustment
  const [userSearch, setUserSearch] = useState('');
  const [adjustTargetUser, setAdjustTargetUser] = useState<NexusBankUserDirectoryItem | null>(null);
  const [adjustBalanceDelta, setAdjustBalanceDelta] = useState('0');
  const [adjustXpBonusDelta, setAdjustXpBonusDelta] = useState('0');
  const [adjustAccountStatus, setAdjustAccountStatus] = useState<NexusBankAccountStatus>('active');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustBusy, setAdjustBusy] = useState(false);

  // Ledger & Audit Log view
  const [ledgerMode, setLedgerMode] = useState<'transactions' | 'audit'>('transactions');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState('all');

  const loadOverview = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setLoadError('');
      try {
        const data = await fetchNexusBankAdminOverview();
        setOverview(data);
        setDraftConfig((prev) => prev || data.config);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load NEXUS BANK admin data.';
        setLoadError(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const runWithConfirm = useCallback(
    (label: string, action: () => Promise<void>) => {
      if (requireSensitiveConfirm) {
        requireSensitiveConfirm(label, action);
      } else {
        void action();
      }
    },
    [requireSensitiveConfirm]
  );

  const currencySymbol = draftConfig?.currencySymbol || overview?.config.currencySymbol || 'NXC';

  // Save global config
  const handleSaveConfig = async () => {
    if (!draftConfig || savingConfig) return;
    setSavingConfig(true);
    try {
      const defaultDurType = draftConfig.defaultCardDurationType || '3_months';
      const defaultDurDays = resolveClientDurationDays(
        defaultDurType,
        draftConfig.defaultCardDurationDays || 90
      );
      const res = await saveNexusBankAdminConfig({
        enabled: draftConfig.enabled,
        maintenanceMessage: draftConfig.maintenanceMessage,
        silverEnabled: draftConfig.silverEnabled,
        goldEnabled: draftConfig.goldEnabled,
        blackEnabled: draftConfig.blackEnabled,
        autoApprovalEnabled: draftConfig.autoApprovalEnabled,
        manualApprovalEnabled: draftConfig.manualApprovalEnabled,
        virtualBalancePaymentEnabled: draftConfig.virtualBalancePaymentEnabled,
        xpPaymentEnabled: draftConfig.xpPaymentEnabled,
        xpEarningEnabled: draftConfig.xpEarningEnabled !== false,
        xpSpendingEnabled: draftConfig.xpSpendingEnabled !== false,
        cardGatewayEnabled: Boolean(draftConfig.cardGatewayEnabled),
        xpPerCredit: Math.max(1, Number(draftConfig.xpPerCredit) || 10),
        bdtPerNxc: Math.max(0.1, Number(draftConfig.bdtPerNxc) || 2),
        minXpConversion: Math.max(1, Number(draftConfig.minXpConversion) || 50),
        dailyXpCap: Math.max(0, Math.round(Number(draftConfig.dailyXpCap) || 0)),
        defaultCardDurationType: defaultDurType,
        defaultCardDurationDays: defaultDurDays,
        gameXpRewards: {
          win: Math.max(0, Math.round(Number(draftConfig.gameXpRewards?.win ?? 40))),
          loss: Math.max(0, Math.round(Number(draftConfig.gameXpRewards?.loss ?? 10))),
          draw: Math.max(0, Math.round(Number(draftConfig.gameXpRewards?.draw ?? 20))),
          onlineBonus: Math.max(0, Math.round(Number(draftConfig.gameXpRewards?.onlineBonus ?? 15))),
          tournamentWin: Math.max(0, Math.round(Number(draftConfig.gameXpRewards?.tournamentWin ?? 120))),
        },
        bkash: draftConfig.bkash,
        nagad: draftConfig.nagad,
        currencyCode: (draftConfig.currencyCode || 'NXC').trim().toUpperCase().slice(0, 8),
        currencySymbol: (draftConfig.currencySymbol || 'NXC').trim().slice(0, 8),
        promoDiscountPercent: Math.max(0, Math.min(90, Number(draftConfig.promoDiscountPercent) || 0)),
        specialOfferText: draftConfig.specialOfferText.trim().slice(0, 220),
      });
      setDraftConfig(res.config);
      notifyPanel('NEXUS BANK configuration saved.');
      await loadOverview({ silent: true });
    } catch (err) {
      notifyPanel(err instanceof Error ? err.message : 'Failed to save configuration.', true);
    } finally {
      setSavingConfig(false);
    }
  };

  // Catalog Create / Update / Quick Toggles / Delete
  const openCreateCatalogModal = (category: NexusCardCategory = 'silver') => {
    setCatalogForm(makeEmptyCatalogForm(category));
    setCatalogModalOpen(true);
  };

  const openEditCatalogModal = (item: NexusBankCatalogCard) => {
    const durType: NexusCardDurationType = item.defaultDurationType || '3_months';
    const durDays = item.defaultDurationDays || resolveClientDurationDays(durType, 90);
    setCatalogForm({
      editingId: item.catalogId,
      title: item.title,
      category: item.category,
      subtitle: item.subtitle,
      description: item.description,
      priceCredits: String(item.priceCredits),
      priceBdt: String(
        typeof item.priceBdt === 'number' && item.priceBdt > 0
          ? item.priceBdt
          : Math.round((item.priceCredits || 0) * (draftConfig?.bdtPerNxc || 2))
      ),
      xpPrice: String(item.xpPrice),
      discountPercent: String(item.discountPercent || 0),
      stockTotal: String(item.stockTotal),
      maxPerUser: String(item.maxPerUser || 1),
      defaultDurationType: durType,
      defaultDurationDays: String(durDays),
      badgeText: item.badgeText || item.category.toUpperCase(),
      benefitsText: (item.benefits || []).join('\n'),
      published: item.published,
      available: item.available,
    });
    setCatalogModalOpen(true);
  };

  const handleSaveCatalogCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (catalogBusy) return;
    const title = catalogForm.title.trim();
    if (title.length < 2) {
      notifyPanel('Enter a valid card title (at least 2 characters).', true);
      return;
    }
    const priceCredits = Math.max(0, Number(catalogForm.priceCredits) || 0);
    const priceBdt = Math.max(0, Math.round(Number(catalogForm.priceBdt) || 0));
    const xpPrice = Math.max(0, Math.round(Number(catalogForm.xpPrice) || 0));
    const discountPercent = Math.max(0, Math.min(90, Number(catalogForm.discountPercent) || 0));
    const stockTotal = Math.max(0, Math.round(Number(catalogForm.stockTotal) || 0));
    const maxPerUser = Math.max(1, Math.min(20, Math.round(Number(catalogForm.maxPerUser) || 1)));
    const defaultDurationDays = resolveClientDurationDays(
      catalogForm.defaultDurationType,
      Number(catalogForm.defaultDurationDays) || 90
    );
    const benefits = catalogForm.benefitsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    setCatalogBusy(true);
    try {
      const payload = {
        title,
        category: catalogForm.category,
        subtitle: catalogForm.subtitle.trim(),
        description: catalogForm.description.trim(),
        priceCredits,
        priceBdt,
        xpPrice,
        discountPercent,
        stockTotal,
        maxPerUser,
        defaultDurationType: catalogForm.defaultDurationType,
        defaultDurationDays,
        badgeText: catalogForm.badgeText.trim() || catalogForm.category.toUpperCase(),
        benefits,
        published: catalogForm.published,
        available: catalogForm.available,
      };
      if (catalogForm.editingId) {
        await updateBankCatalogCard(catalogForm.editingId, payload);
        notifyPanel(`Updated card "${title}".`);
      } else {
        await createBankCatalogCard(payload);
        notifyPanel(`Created new ${catalogForm.category.toUpperCase()} card "${title}".`);
      }
      setCatalogModalOpen(false);
      await loadOverview({ silent: true });
    } catch (err) {
      notifyPanel(err instanceof Error ? err.message : 'Unable to save catalog card.', true);
    } finally {
      setCatalogBusy(false);
    }
  };

  const handleToggleCatalogField = async (
    item: NexusBankCatalogCard,
    field: 'published' | 'available'
  ) => {
    try {
      await updateBankCatalogCard(item.catalogId, { [field]: !item[field] });
      notifyPanel(
        `${item.title}: ${field === 'published' ? (!item.published ? 'Published' : 'Hidden') : !item.available ? 'Enabled' : 'Disabled'}.`
      );
      await loadOverview({ silent: true });
    } catch (err) {
      notifyPanel(err instanceof Error ? err.message : 'Update failed.', true);
    }
  };

  const handleDeleteCatalogItem = (item: NexusBankCatalogCard) => {
    runWithConfirm(`Delete catalog card "${item.title}"`, async () => {
      try {
        await deleteBankCatalogCard(item.catalogId);
        notifyPanel(`Deleted catalog card "${item.title}".`);
        await loadOverview({ silent: true });
      } catch (err) {
        notifyPanel(err instanceof Error ? err.message : 'Delete failed.', true);
      }
    });
  };

  // Purchase Review
  const handleApprovePurchase = async (purchaseId: string) => {
    if (busyPurchaseId) return;
    setBusyPurchaseId(purchaseId);
    try {
      const res = await reviewBankPurchaseRequest(purchaseId, 'approve');
      notifyPanel(
        res.card
          ? `Approved purchase and issued card ${res.card.cardIdCode}.`
          : 'Purchase approved.'
      );
      await loadOverview({ silent: true });
    } catch (err) {
      notifyPanel(err instanceof Error ? err.message : 'Approval failed.', true);
    } finally {
      setBusyPurchaseId(null);
    }
  };

  const handleConfirmRejectPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModalPurchaseId || busyPurchaseId) return;
    setBusyPurchaseId(rejectModalPurchaseId);
    try {
      await reviewBankPurchaseRequest(
        rejectModalPurchaseId,
        'reject',
        rejectReason.trim() || 'Rejected by administrator'
      );
      notifyPanel('Purchase rejected and payment refunded to user.');
      setRejectModalPurchaseId(null);
      setRejectReason('');
      await loadOverview({ silent: true });
    } catch (err) {
      notifyPanel(err instanceof Error ? err.message : 'Rejection failed.', true);
    } finally {
      setBusyPurchaseId(null);
    }
  };

  const handleConfirmRefundPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundModalPurchase || busyRefund) return;
    setBusyRefund(true);
    try {
      await refundBankPurchaseAdmin(
        refundModalPurchase.purchaseId,
        refundReason.trim() || 'Refunded by administrator'
      );
      notifyPanel('Purchase refunded and linked card status updated.');
      setRefundModalPurchase(null);
      setRefundReason('');
      await loadOverview({ silent: true });
    } catch (err) {
      notifyPanel(err instanceof Error ? err.message : 'Refund failed.', true);
    } finally {
      setBusyRefund(false);
    }
  };

  // Direct Card Assign
  const handleAssignCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignUid || assignBusy) {
      notifyPanel('Select a user first.', true);
      return;
    }
    setAssignBusy(true);
    try {
      const res = await assignBankCardToUser({
        targetUid: assignUid,
        category: assignCategory,
        catalogId: assignCatalogId || undefined,
        title: assignTitle.trim() || undefined,
        durationType: assignDurationType,
        durationDays: resolveClientDurationDays(assignDurationType, Number(assignDurationDays) || 90),
        note: assignNote.trim() || undefined,
      });
      notifyPanel(`Assigned ${res.card.category.toUpperCase()} card (${res.card.cardIdCode}) to ${res.card.ownerName}.`);
      setAssignModalOpen(false);
      setAssignTitle('');
      setAssignNote('');
      await loadOverview({ silent: true });
    } catch (err) {
      notifyPanel(err instanceof Error ? err.message : 'Card assignment failed.', true);
    } finally {
      setAssignBusy(false);
    }
  };

  const handleConfirmRenewCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewCardTarget || renewBusy) return;
    setRenewBusy(true);
    try {
      const durationDays = resolveClientDurationDays(
        renewDurationType,
        Number(renewCustomDays) || 90
      );
      const res = await renewBankCardAdmin(renewCardTarget.cardId, {
        durationType: renewDurationType,
        durationDays,
        reason: renewReason.trim() || undefined,
      });
      notifyPanel(`Extended ${res.card.cardIdCode} until ${res.card.expiryDate}.`);
      setRenewCardTarget(null);
      setRenewReason('');
      await loadOverview({ silent: true });
    } catch (err) {
      notifyPanel(err instanceof Error ? err.message : 'Card extension failed.', true);
    } finally {
      setRenewBusy(false);
    }
  };

  // Issued Card Status Update
  const handleUpdateCardStatus = (card: NexusBankCard, status: NexusBankCardStatus) => {
    const exec = async () => {
      setBusyCardId(card.cardId);
      try {
        await updateBankCardStatusAdmin(card.cardId, status);
        notifyPanel(`Card ${card.cardIdCode} status set to ${status.toUpperCase()}.`);
        await loadOverview({ silent: true });
      } catch (err) {
        notifyPanel(err instanceof Error ? err.message : 'Status update failed.', true);
      } finally {
        setBusyCardId(null);
      }
    };
    if (status === 'suspended' || status === 'revoked') {
      runWithConfirm(`${status === 'revoked' ? 'Revoke' : 'Suspend'} card ${card.cardIdCode} (${card.ownerName})`, exec);
    } else {
      void exec();
    }
  };

  // Replace issued card with a brand-new unique 16-digit virtual card number
  const handleReplaceCardNumber = (card: NexusBankCard) => {
    const exec = async () => {
      setBusyCardId(card.cardId);
      try {
        const res = await replaceBankCardAdmin(card.cardId, {
          reason: 'Admin virtual card replacement',
          reactivate: true,
        });
        notifyPanel(`Replaced ${res.card.cardIdCode} with new unique number ending in •••• ${res.card.last4}.`);
        await loadOverview({ silent: true });
      } catch (err) {
        notifyPanel(err instanceof Error ? err.message : 'Card replacement failed.', true);
      } finally {
        setBusyCardId(null);
      }
    };
    runWithConfirm(`Replace 16-digit virtual number for ${card.cardIdCode} (${card.ownerName})`, exec);
  };

  const handleSetCustomExpiry = async (card: NexusBankCard, daysFromNow: number) => {
    setBusyCardId(card.cardId);
    try {
      const targetMs = Date.now() + daysFromNow * 86_400_000;
      const res = await updateBankCardExpiryAdmin(card.cardId, {
        expiresAtMs: targetMs,
        reason: `Admin set expiry (+${daysFromNow}d)`,
      });
      notifyPanel(`Updated ${res.card.cardIdCode} expiry to ${res.card.expiryDate}.`);
      await loadOverview({ silent: true });
    } catch (err) {
      notifyPanel(err instanceof Error ? err.message : 'Expiry update failed.', true);
    } finally {
      setBusyCardId(null);
    }
  };

  // Account Adjust
  const openAdjustUserModal = (user: NexusBankUserDirectoryItem) => {
    setAdjustTargetUser(user);
    setAdjustBalanceDelta('0');
    setAdjustXpBonusDelta('0');
    setAdjustAccountStatus(user.accountStatus);
    setAdjustReason('');
  };

  const handleSubmitAdjustUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTargetUser || adjustBusy) return;
    const balanceDelta = Number(adjustBalanceDelta) || 0;
    const xpBonusDelta = Math.round(Number(adjustXpBonusDelta) || 0);
    const reason = adjustReason.trim();
    if (!reason) {
      notifyPanel('An adjustment reason is required for the audit log.', true);
      return;
    }

    const exec = async () => {
      setAdjustBusy(true);
      try {
        await adjustBankAccountAdmin({
          targetUid: adjustTargetUser.uid,
          balanceDelta,
          xpBonusDelta,
          accountStatus: adjustAccountStatus,
          reason,
        });
        notifyPanel(`Updated NEXUS BANK account for ${adjustTargetUser.name}.`);
        setAdjustTargetUser(null);
        await loadOverview({ silent: true });
      } catch (err) {
        notifyPanel(err instanceof Error ? err.message : 'Account adjustment failed.', true);
      } finally {
        setAdjustBusy(false);
      }
    };

    runWithConfirm(
      `Adjust NEXUS BANK account for ${adjustTargetUser.name} (${balanceDelta >= 0 ? '+' : ''}${balanceDelta} ${currencySymbol}, ${xpBonusDelta >= 0 ? '+' : ''}${xpBonusDelta} XP)`,
      exec
    );
  };

  // Filtered Views
  const filteredPurchases = useMemo(() => {
    const list = overview?.purchases || [];
    if (purchaseFilter === 'all') return list;
    return list.filter((p) => p.approvalStatus === purchaseFilter);
  }, [overview?.purchases, purchaseFilter]);

  const filteredCards = useMemo(() => {
    const list = overview?.cards || [];
    const q = cardSearch.trim().toLowerCase();
    return list.filter((c) => {
      if (cardCategoryFilter !== 'all' && c.category !== cardCategoryFilter) return false;
      if (cardStatusFilter !== 'all' && c.status !== cardStatusFilter) return false;
      if (!q) return true;
      return (
        c.ownerName.toLowerCase().includes(q) ||
        c.cardIdCode.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.last4.includes(q) ||
        c.uid.toLowerCase().includes(q)
      );
    });
  }, [overview?.cards, cardSearch, cardCategoryFilter, cardStatusFilter]);

  const filteredDirectory = useMemo(() => {
    const list = overview?.userDirectory || [];
    const q = userSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
    );
  }, [overview?.userDirectory, userSearch]);

  const filteredTransactions = useMemo(() => {
    const list = overview?.transactions || [];
    const q = ledgerSearch.trim().toLowerCase();
    return list.filter((tx) => {
      if (txTypeFilter !== 'all' && tx.type !== txTypeFilter) return false;
      if (!q) return true;
      return (
        tx.txId.toLowerCase().includes(q) ||
        tx.userName.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        tx.referenceId.toLowerCase().includes(q) ||
        tx.uid.toLowerCase().includes(q)
      );
    });
  }, [overview?.transactions, ledgerSearch, txTypeFilter]);

  const filteredAuditLogs = useMemo(() => {
    const list = overview?.auditLogs || [];
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (log) =>
        log.action.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        (log.targetUid || '').toLowerCase().includes(q)
    );
  }, [overview?.auditLogs, ledgerSearch]);

  const cardCountByUid = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of overview?.cards || []) {
      if (c.status === 'active') {
        map.set(c.uid, (map.get(c.uid) || 0) + 1);
      }
    }
    return map;
  }, [overview?.cards]);

  if (loading && !overview) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-slate-400">
        <Loader2 className="w-7 h-7 animate-spin text-[#00A884] mb-3" />
        <p className="text-sm font-medium">Loading NEXUS BANK Admin Console…</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-500/20 to-emerald-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
            <Landmark className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-[#E9EDEF] tracking-tight">
                NEXUS BANK Management
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-400/30">
                Virtual Ledger & Cards
              </span>
              {!isSuperAdmin && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-700/60 text-slate-300">
                  Delegated Admin
                </span>
              )}
            </div>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Configure Silver, Gold &amp; Black card editions, review purchase requests, adjust virtual balances, and audit ledger events.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAssignModalOpen(true)}
            className="h-9 px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Direct Assign Card
          </button>
          <button
            type="button"
            onClick={() => openCreateCatalogModal('gold')}
            className="h-9 px-3.5 rounded-xl bg-[#00A884] hover:bg-[#06CF9C] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            New Store Card
          </button>
          <button
            type="button"
            onClick={() => void loadOverview({ silent: true })}
            disabled={refreshing}
            className="h-9 w-9 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF] flex items-center justify-center transition-colors"
            title="Refresh overview"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Inline Notice / Error */}
      {(loadError || inlineNotice) && (
        <div
          className={`px-4 py-3 rounded-xl text-xs font-semibold flex items-center justify-between gap-3 border ${
            loadError || inlineNotice?.isError
              ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
          }`}
        >
          <span>{loadError || inlineNotice?.msg}</span>
          <button
            type="button"
            onClick={() => {
              setLoadError('');
              setInlineNotice(null);
            }}
            className="text-current/70 hover:text-current"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'overview', label: 'Dashboard & Config', icon: Settings },
            { id: 'catalog', label: `Card Store (${overview?.catalog.length || 0})`, icon: Package },
            {
              id: 'purchases',
              label: `Purchase Approvals`,
              icon: CreditCard,
              badge: overview?.stats.pendingPurchasesCount || 0,
            },
            {
              id: 'deposits',
              label: `Deposits (Add Money)`,
              icon: Coins,
              badge: pendingDepositCount,
            },
            { id: 'issued_cards', label: `Issued Cards (${overview?.cards.length || 0})`, icon: Award },
            { id: 'accounts', label: `Users & Balances (${overview?.userDirectory.length || 0})`, icon: Users },
            { id: 'premium_checkout', label: 'Payment Gateways', icon: Landmark },
            { id: 'ledger_audit', label: 'Transactions & Audit', icon: History },
          ] as Array<{
            id: AdminBankTab;
            label: string;
            icon: React.ComponentType<{ className?: string }>;
            badge?: number;
          }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`h-9 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-colors ${
                active
                  ? 'bg-[#00A884]/15 border-[#00A884]/50 text-[#25D366]'
                  : 'bg-[#111B21] border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF] hover:bg-[#202C33]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-[#0B141A] text-[10px] font-bold tabular-nums">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW & CONFIG */}
      {activeTab === 'overview' && overview && draftConfig && (
        <div className="space-y-5">
          {/* KPI Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8696A0] font-semibold">
                Active Issued Cards
              </p>
              <p className="text-2xl font-bold text-[#E9EDEF] mt-1 tabular-nums">
                {overview.stats.activeIssuedCards}
              </p>
              <p className="text-[11px] text-[#8696A0] mt-1 tabular-nums">
                Silver {overview.stats.silverCardsIssued} · Gold {overview.stats.goldCardsIssued} · Black {overview.stats.blackCardsIssued}
              </p>
            </div>

            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8696A0] font-semibold">
                Circulating Virtual Balance
              </p>
              <p className="text-2xl font-bold text-[#25D366] mt-1 tabular-nums">
                {formatBankCurrency(overview.stats.totalVirtualBalanceCirculating, currencySymbol)}
              </p>
              <p className="text-[11px] text-[#8696A0] mt-1 tabular-nums">
                Across {overview.stats.totalUsersWithAccounts} wallet accounts
              </p>
            </div>

            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8696A0] font-semibold">
                Pending Approvals
              </p>
              <p className="text-2xl font-bold text-amber-300 mt-1 tabular-nums">
                {overview.stats.pendingPurchasesCount}
              </p>
              <p className="text-[11px] text-[#8696A0] mt-1 tabular-nums">
                Total ledger tx: {overview.stats.totalTransactions}
              </p>
            </div>

            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8696A0] font-semibold">
                XP Converted & Stock
              </p>
              <p className="text-2xl font-bold text-sky-300 mt-1 tabular-nums">
                {overview.stats.totalXpConverted.toLocaleString()} XP
              </p>
              <p className="text-[11px] text-[#8696A0] mt-1 tabular-nums">
                Store stock remaining: {overview.stats.totalRemainingStock} ({overview.stats.totalSoldCards} sold)
              </p>
            </div>
          </div>

          {/* Bank System Controls */}
          <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-5">
            <div className="flex items-center justify-between gap-3 flex-wrap border-b border-[#2A3942] pb-3.5">
              <div>
                <h3 className="text-sm font-bold text-[#E9EDEF]">Bank Policy &amp; System Controls</h3>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  Control availability, payment methods, approval mode, and XP exchange rates globally.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveConfig()}
                disabled={savingConfig}
                className="h-9 px-4 rounded-xl bg-[#00A884] hover:bg-[#06CF9C] disabled:opacity-50 text-[#0B141A] text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                {savingConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Save Bank Config
              </button>
            </div>

            {/* Toggle switches */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {(
                [
                  { key: 'enabled', label: 'Master NEXUS BANK Active', hint: 'Disable for maintenance banner' },
                  { key: 'silverEnabled', label: 'Silver Cards Enabled', hint: 'Allow Silver store & minting' },
                  { key: 'goldEnabled', label: 'Gold Cards Enabled', hint: 'Allow Gold store & minting' },
                  { key: 'blackEnabled', label: 'Black Cards Enabled', hint: 'Allow Black store & minting' },
                  { key: 'autoApprovalEnabled', label: 'Auto Payment / Auto-Approve', hint: 'OFF by default — turn ON for instant issue when balance/XP fits' },
                  { key: 'manualApprovalEnabled', label: 'Require Manual Admin Review', hint: 'ON by default — queue all purchases for Admin approval' },
                  { key: 'virtualBalancePaymentEnabled', label: 'Virtual Balance Payments', hint: 'Allow buying cards with credits' },
                  { key: 'xpPaymentEnabled', label: 'Direct XP Payments', hint: 'Allow buying cards directly with XP' },
                  { key: 'xpEarningEnabled', label: 'Game & Match XP Earning', hint: 'Auto-credit XP after verified games' },
                  { key: 'xpSpendingEnabled', label: 'XP Spending & Conversion', hint: 'Allow converting or spending XP' },
                  { key: 'cardGatewayEnabled', label: 'Debit / Credit Card Option', hint: 'Requires server Stripe/SSLCommerz keys' },
                ] as Array<{ key: keyof NexusBankConfig; label: string; hint: string }>
              ).map((sw) => {
                const checked = Boolean(draftConfig[sw.key]);
                return (
                  <button
                    key={sw.key}
                    type="button"
                    onClick={() =>
                      setDraftConfig((prev) =>
                        prev
                          ? {
                              ...prev,
                              [sw.key]: !prev[sw.key],
                              ...(sw.key === 'manualApprovalEnabled' && !prev.manualApprovalEnabled
                                ? { autoApprovalEnabled: false }
                                : sw.key === 'autoApprovalEnabled' && !prev.autoApprovalEnabled
                                  ? { manualApprovalEnabled: false }
                                  : {}),
                            }
                          : prev
                      )
                    }
                    className={`p-3.5 rounded-xl border text-left transition-colors ${
                      checked
                        ? 'bg-[#00A884]/10 border-[#00A884]/45 text-[#E9EDEF]'
                        : 'bg-[#0B141A] border-[#2A3942] text-[#8696A0]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">{sw.label}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          checked ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33] text-[#8696A0]'
                        }`}
                      >
                        {checked ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#8696A0] mt-1">{sw.hint}</p>
                  </button>
                );
              })}
            </div>

            {draftConfig.cardGatewayEnabled && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 ${
                  draftConfig.gatewayStatus?.cardConfigured
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                }`}
              >
                <span>
                  {draftConfig.gatewayStatus?.cardConfigured
                    ? 'Live Card Gateway server credentials detected. Hosted card checkout is ready.'
                    : 'Card Gateway is toggled ON, but STRIPE_SECRET_KEY / SSLCZ_STORE_ID are not set on the server. Card checkout stays safely disabled until configured.'}
                </span>
              </div>
            )}

            {/* Numeric & Text Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">XP Per 1 Virtual Credit</span>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={draftConfig.xpPerCredit}
                  onChange={(e) =>
                    setDraftConfig((p) => (p ? { ...p, xpPerCredit: Number(e.target.value) || 1 } : p))
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-[#E9EDEF] tabular-nums focus:outline-none focus:border-[#00A884]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">BDT Per 1 {currencySymbol}</span>
                <input
                  type="number"
                  min={0.1}
                  step="0.1"
                  max={10000}
                  value={draftConfig.bdtPerNxc ?? 2}
                  onChange={(e) =>
                    setDraftConfig((p) => (p ? { ...p, bdtPerNxc: Number(e.target.value) || 1 } : p))
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-[#E9EDEF] tabular-nums focus:outline-none focus:border-[#00A884]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Minimum XP Conversion</span>
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  value={draftConfig.minXpConversion}
                  onChange={(e) =>
                    setDraftConfig((p) => (p ? { ...p, minXpConversion: Number(e.target.value) || 1 } : p))
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-[#E9EDEF] tabular-nums focus:outline-none focus:border-[#00A884]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Daily Match XP Cap (0 = Unlimited)</span>
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  value={draftConfig.dailyXpCap ?? 1500}
                  onChange={(e) =>
                    setDraftConfig((p) => (p ? { ...p, dailyXpCap: Math.max(0, Number(e.target.value) || 0) } : p))
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-[#E9EDEF] tabular-nums focus:outline-none focus:border-[#00A884]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Currency Symbol</span>
                <input
                  type="text"
                  maxLength={8}
                  value={draftConfig.currencySymbol}
                  onChange={(e) =>
                    setDraftConfig((p) =>
                      p ? { ...p, currencySymbol: e.target.value, currencyCode: e.target.value.toUpperCase() } : p
                    )
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Global Store Promo Discount (%)</span>
                <input
                  type="number"
                  min={0}
                  max={90}
                  value={draftConfig.promoDiscountPercent}
                  onChange={(e) =>
                    setDraftConfig((p) => (p ? { ...p, promoDiscountPercent: Number(e.target.value) || 0 } : p))
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-[#E9EDEF] tabular-nums focus:outline-none focus:border-[#00A884]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Default Card Validity Plan</span>
                <select
                  value={draftConfig.defaultCardDurationType || '3_months'}
                  onChange={(e) => {
                    const dt = e.target.value as NexusCardDurationType;
                    setDraftConfig((p) =>
                      p
                        ? {
                            ...p,
                            defaultCardDurationType: dt,
                            defaultCardDurationDays: resolveClientDurationDays(
                              dt,
                              p.defaultCardDurationDays || 90
                            ),
                          }
                        : p
                    );
                  }}
                  className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-[#E9EDEF]"
                >
                  <option value="1_month">1 Month (30d)</option>
                  <option value="3_months">3 Months (90d)</option>
                  <option value="6_months">6 Months (180d)</option>
                  <option value="12_months">1 Year (365d)</option>
                  <option value="custom">Custom Days</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Default Validity Days</span>
                <input
                  type="number"
                  min={1}
                  max={1825}
                  value={draftConfig.defaultCardDurationDays ?? 90}
                  onChange={(e) =>
                    setDraftConfig((p) =>
                      p
                        ? {
                            ...p,
                            defaultCardDurationType: 'custom',
                            defaultCardDurationDays: Math.max(1, Number(e.target.value) || 90),
                          }
                        : p
                    )
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-[#E9EDEF] tabular-nums focus:outline-none focus:border-[#00A884]"
                />
              </label>
            </div>

            {/* Game XP Rewards */}
            <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-4 space-y-3">
              <div>
                <h4 className="text-xs font-bold text-[#E9EDEF]">Verified Game &amp; Tournament XP Rewards</h4>
                <p className="text-[11px] text-[#8696A0]">
                  XP is automatically credited after verified match and tournament results up to the daily XP cap.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {(
                  [
                    { key: 'win', label: 'Match Win XP' },
                    { key: 'draw', label: 'Match Draw XP' },
                    { key: 'loss', label: 'Match Participation' },
                    { key: 'onlineBonus', label: 'Online Bonus XP' },
                    { key: 'tournamentWin', label: 'Tournament Win XP' },
                  ] as const
                ).map((item) => (
                  <label key={item.key} className="block space-y-1">
                    <span className="text-[10px] font-semibold text-[#8696A0]">{item.label}</span>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={draftConfig.gameXpRewards?.[item.key] ?? 0}
                      onChange={(e) =>
                        setDraftConfig((p) =>
                          p
                            ? {
                                ...p,
                                gameXpRewards: {
                                  ...(p.gameXpRewards || {
                                    win: 40,
                                    loss: 10,
                                    draw: 20,
                                    onlineBonus: 15,
                                    tournamentWin: 120,
                                  }),
                                  [item.key]: Math.max(0, Number(e.target.value) || 0),
                                },
                              }
                            : p
                        )
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* MFS Manual Receiving Channels (bKash / Nagad) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {(['bkash', 'nagad'] as const).map((chKey) => {
                const ch = draftConfig[chKey] || {
                  enabled: false,
                  accountNumber: '',
                  accountType: 'Personal' as const,
                  accountTitle: '',
                  instructions: '',
                };
                const label = chKey === 'bkash' ? 'bKash' : 'Nagad';
                return (
                  <div key={chKey} className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#E9EDEF]">{label} Card Checkout Account</span>
                      <label className="inline-flex items-center gap-1.5 text-xs text-[#AEBAC1] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(ch.enabled)}
                          onChange={(e) =>
                            setDraftConfig((p) =>
                              p ? { ...p, [chKey]: { ...ch, enabled: e.target.checked } } : p
                            )
                          }
                          className="accent-[#25D366]"
                        />
                        <span>Enabled</span>
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={ch.accountNumber}
                        onChange={(e) =>
                          setDraftConfig((p) =>
                            p ? { ...p, [chKey]: { ...ch, accountNumber: e.target.value } } : p
                          )
                        }
                        placeholder="01XXXXXXXXX"
                        className="h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs font-mono text-[#E9EDEF]"
                      />
                      <select
                        value={ch.accountType || 'Personal'}
                        onChange={(e) =>
                          setDraftConfig((p) =>
                            p
                              ? {
                                  ...p,
                                  [chKey]: {
                                    ...ch,
                                    accountType: e.target.value as 'Personal' | 'Agent' | 'Merchant',
                                  },
                                }
                              : p
                          )
                        }
                        className="h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                      >
                        <option value="Personal">Personal</option>
                        <option value="Merchant">Merchant</option>
                        <option value="Agent">Agent</option>
                      </select>
                      <input
                        type="text"
                        value={ch.accountTitle}
                        onChange={(e) =>
                          setDraftConfig((p) =>
                            p ? { ...p, [chKey]: { ...ch, accountTitle: e.target.value } } : p
                          )
                        }
                        placeholder="Account Title"
                        className="h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                      />
                    </div>
                    <input
                      type="text"
                      value={ch.instructions}
                      onChange={(e) =>
                        setDraftConfig((p) =>
                          p ? { ...p, [chKey]: { ...ch, instructions: e.target.value } } : p
                        )
                      }
                      placeholder={`${label} payment instructions for cardholders...`}
                      className="w-full h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-[#AEBAC1]"
                    />
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Special Offer Banner Text (optional)</span>
                <input
                  type="text"
                  maxLength={220}
                  placeholder="e.g., Founder Season: 15% off Obsidian Black Edition cards!"
                  value={draftConfig.specialOfferText}
                  onChange={(e) => setDraftConfig((p) => (p ? { ...p, specialOfferText: e.target.value } : p))}
                  className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Maintenance Mode Notice</span>
                <input
                  type="text"
                  maxLength={240}
                  value={draftConfig.maintenanceMessage}
                  onChange={(e) =>
                    setDraftConfig((p) => (p ? { ...p, maintenanceMessage: e.target.value } : p))
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CARD STORE INVENTORY */}
      {activeTab === 'catalog' && overview && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-[#8696A0]">Quick Create Edition:</span>
              {(['silver', 'gold', 'black'] as NexusCardCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => openCreateCatalogModal(cat)}
                  className={`h-8 px-3 rounded-lg border text-xs font-bold uppercase tracking-wide transition-opacity hover:opacity-90 ${categoryPillClass(cat)}`}
                >
                  + {cat}
                </button>
              ))}
            </div>
            <span className="text-xs text-[#8696A0]">
              Users only see cards marked Published &amp; Available in the Card Store.
            </span>
          </div>

          {overview.catalog.length === 0 ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-10 text-center">
              <Package className="w-8 h-8 text-[#8696A0] mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#E9EDEF]">No cards in Store Inventory yet</p>
              <p className="text-xs text-[#8696A0] mt-1">
                Click + SILVER, + GOLD, or + BLACK above to publish official card editions.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {overview.catalog.map((item) => {
                const discounted = computeDiscountedPrice(
                  item.priceCredits,
                  item.xpPrice,
                  item.discountPercent,
                  overview.config.promoDiscountPercent
                );
                return (
                  <div
                    key={item.catalogId}
                    className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider ${categoryPillClass(
                                item.category
                              )}`}
                            >
                              {item.category}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                                item.published
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-slate-700/60 text-slate-300'
                              }`}
                            >
                              {item.published ? 'Published' : 'Hidden'}
                            </span>
                            {!item.available && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-rose-500/15 text-rose-300">
                                Disabled
                              </span>
                            )}
                          </div>
                          <h4 className="text-sm font-bold text-[#E9EDEF] mt-2">{item.title}</h4>
                          {item.subtitle && <p className="text-xs text-[#8696A0]">{item.subtitle}</p>}
                        </div>
                      </div>

                      <p className="text-xs text-[#AEBAC1] line-clamp-2">{item.description || 'No description.'}</p>

                      <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#0B141A] border border-[#2A3942] p-2.5 text-center">
                        <div>
                          <p className="text-[10px] text-[#8696A0] uppercase">Price</p>
                          <p className="text-xs font-bold text-[#25D366] tabular-nums">
                            {formatBankCurrency(discounted.credits, currencySymbol)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[#8696A0] uppercase">XP Price</p>
                          <p className="text-xs font-bold text-sky-300 tabular-nums">
                            {discounted.xp.toLocaleString()} XP
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[#8696A0] uppercase">Stock</p>
                          <p className="text-xs font-bold text-[#E9EDEF] tabular-nums">
                            {item.stockRemaining} / {item.stockTotal}
                          </p>
                        </div>
                      </div>

                      <p className="text-[11px] text-[#8696A0] tabular-nums">
                        Sold: {item.soldCount} · Max/User: {item.maxPerUser} · Validity: {item.defaultDurationDays || 90}d · BDT ৳
                        {(item.priceBdt || Math.round(item.priceCredits * (draftConfig?.bdtPerNxc || 2))).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#2A3942]">
                      <button
                        type="button"
                        onClick={() => openEditCatalogModal(item)}
                        className="h-8 px-2.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit / Restock
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleCatalogField(item, 'published')}
                        className="h-8 px-2.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF]"
                      >
                        {item.published ? 'Hide' : 'Publish'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleCatalogField(item, 'available')}
                        className="h-8 px-2.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF]"
                      >
                        {item.available ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCatalogItem(item)}
                        className="h-8 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-xs font-semibold text-rose-300 ml-auto flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PURCHASE APPROVALS */}
      {activeTab === 'purchases' && overview && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setPurchaseFilter(st)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold capitalize border transition-colors ${
                    purchaseFilter === st
                      ? 'bg-[#00A884]/15 border-[#00A884]/50 text-[#25D366]'
                      : 'bg-[#111B21] border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <span className="text-xs text-[#8696A0] tabular-nums">
              Showing {filteredPurchases.length} purchase records
            </span>
          </div>

          {filteredPurchases.length === 0 ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-10 text-center">
              <CheckCircle2 className="w-8 h-8 text-[#00A884] mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#E9EDEF]">No {purchaseFilter} purchase requests</p>
              <p className="text-xs text-[#8696A0] mt-1">
                When manual approval is active, pending card orders appear here for review.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPurchases.map((p) => (
                <div
                  key={p.purchaseId}
                  className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${categoryPillClass(
                          p.category
                        )}`}
                      >
                        {p.category}
                      </span>
                      <span className="text-sm font-bold text-[#E9EDEF]">{p.cardTitle}</span>
                      {p.purchaseKind === 'renewal' && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-sky-500/15 text-sky-300">
                          Renewal
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          p.approvalStatus === 'approved'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : p.approvalStatus === 'rejected'
                              ? 'bg-rose-500/15 text-rose-300'
                              : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {p.approvalStatus}
                      </span>
                      {p.transactionStatus === 'refunded' && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-rose-500/20 text-rose-300">
                          Refunded
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#AEBAC1]">
                      Buyer: <strong className="text-[#E9EDEF]">{p.userName}</strong> ({p.userEmail || p.uid}) ·{' '}
                      Paid:{' '}
                      <strong className="text-[#25D366] tabular-nums">
                        {p.paymentMethod === 'xp'
                          ? `${p.xpPaid.toLocaleString()} XP`
                          : p.amountBdt && (p.paymentMethod === 'bkash' || p.paymentMethod === 'nagad')
                            ? `৳${p.amountBdt.toLocaleString()} (${p.paymentMethod.toUpperCase()})`
                            : formatBankCurrency(p.priceCredits, currencySymbol)}
                      </strong>
                      {p.durationDays ? ` · ${p.durationDays}d Validity` : ''}
                    </p>
                    {(p.senderNumber || p.externalTrxIdNorm || p.channelType) && (
                      <p className="text-[11px] text-[#AEBAC1] tabular-nums">
                        {p.channelType ? `${p.channelType} · ` : ''}
                        {p.senderNumber ? `Sender: ${p.senderNumber} · ` : ''}
                        {p.externalTrxIdNorm ? `TrxID: ${p.externalTrxIdNorm}` : ''}
                      </p>
                    )}
                    {p.paymentProofUrl && (
                      <button
                        type="button"
                        onClick={() => setProofPreviewUrl(p.paymentProofUrl || null)}
                        className="mt-1 inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] font-semibold text-sky-300 hover:border-sky-400"
                      >
                        <img
                          src={p.paymentProofUrl}
                          alt="Payment receipt"
                          className="w-5 h-5 rounded object-cover"
                        />
                        <span>View Payment Screenshot</span>
                      </button>
                    )}
                    <p className="text-[11px] text-[#8696A0] tabular-nums">
                      Ref: {p.purchaseId} · Submitted {formatBankDateTime(p.createdAtMs)}
                      {p.issuedCardId ? ` · Issued Card: ${p.issuedCardId}` : ''}
                      {p.rejectionReason ? ` · Reason: ${p.rejectionReason}` : ''}
                      {p.refundReason ? ` · Refund: ${p.refundReason}` : ''}
                    </p>
                  </div>

                  {p.approvalStatus === 'pending' ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyPurchaseId === p.purchaseId}
                        onClick={() => void handleApprovePurchase(p.purchaseId)}
                        className="h-9 px-3.5 rounded-xl bg-[#00A884] hover:bg-[#06CF9C] disabled:opacity-50 text-[#0B141A] text-xs font-bold flex items-center gap-1.5"
                      >
                        {busyPurchaseId === p.purchaseId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        Approve &amp; Issue
                      </button>
                      <button
                        type="button"
                        disabled={busyPurchaseId === p.purchaseId}
                        onClick={() => {
                          setRejectModalPurchaseId(p.purchaseId);
                          setRejectReason('');
                        }}
                        className="h-9 px-3.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject &amp; Refund
                      </button>
                    </div>
                  ) : (
                    p.approvalStatus === 'approved' &&
                    p.transactionStatus !== 'refunded' && (
                      <button
                        type="button"
                        onClick={() => {
                          setRefundModalPurchase(p);
                          setRefundReason('');
                        }}
                        className="h-8 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-xs font-semibold shrink-0"
                      >
                        Issue Refund
                      </button>
                    )
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: ISSUED CARDS */}
      {activeTab === 'issued_cards' && overview && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={cardSearch}
                onChange={(e) => setCardSearch(e.target.value)}
                placeholder="Search by owner name, card ID (BNCP-...), last 4, or UID"
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
              />
            </div>

            <select
              value={cardCategoryFilter}
              onChange={(e) => setCardCategoryFilter(e.target.value as 'all' | NexusCardCategory)}
              aria-label="Filter cards by tier"
              className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
            >
              <option value="all">All Tiers</option>
              <option value="silver">Silver</option>
              <option value="gold">Gold</option>
              <option value="black">Black</option>
            </select>

            <select
              value={cardStatusFilter}
              onChange={(e) => setCardStatusFilter(e.target.value as 'all' | NexusBankCardStatus)}
              aria-label="Filter cards by status"
              className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="expired">Expired</option>
              <option value="suspended">Suspended</option>
              <option value="revoked">Revoked</option>
              <option value="pending">Pending</option>
            </select>
          </div>

          {filteredCards.length === 0 ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-10 text-center">
              <Award className="w-8 h-8 text-[#8696A0] mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#E9EDEF]">No matching issued cards</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredCards.map((card) => (
                <div
                  key={card.cardId}
                  className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${categoryPillClass(
                          card.category
                        )}`}
                      >
                        {card.category}
                      </span>
                      <span className="text-sm font-bold text-[#E9EDEF]">{card.title}</span>
                      <span className="font-mono text-xs text-[#AEBAC1]">{card.cardIdCode}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          card.status === 'active'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : card.status === 'suspended' || card.status === 'expired'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {card.status}
                      </span>
                    </div>
                    <p className="text-xs text-[#AEBAC1]">
                      Holder: <strong className="text-[#E9EDEF]">{card.ownerName}</strong> · Ending in ••••{' '}
                      <span className="font-mono tabular-nums">{card.last4}</span> · Exp {card.expiryDate} (
                      {formatCardValidityRemaining(card.expiresAtMs)})
                    </p>
                    <p className="text-[11px] text-[#8696A0] tabular-nums">
                      Issued {formatBankDateTime(card.issuedAtMs)} · UID: {card.uid}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setRenewCardTarget(card);
                        setRenewDurationType(card.durationType || '3_months');
                        setRenewCustomDays(String(card.durationDays || 90));
                        setRenewReason('');
                      }}
                      className="h-8 px-3 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-xs font-semibold"
                    >
                      Renew / Extend
                    </button>
                    <button
                      type="button"
                      disabled={busyCardId === card.cardId}
                      onClick={() => handleReplaceCardNumber(card)}
                      className="h-8 px-3 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/35 text-violet-300 text-xs font-semibold disabled:opacity-50"
                      title="Generate a brand-new unique 16-digit virtual card number and archive the old one"
                    >
                      Replace #
                    </button>
                    <button
                      type="button"
                      disabled={busyCardId === card.cardId}
                      onClick={() => void handleSetCustomExpiry(card, 365)}
                      className="h-8 px-3 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/35 text-teal-300 text-xs font-semibold disabled:opacity-50"
                      title="Set expiry date to 1 year from today"
                    >
                      +1Y Exp
                    </button>
                    {card.status !== 'active' && (
                      <button
                        type="button"
                        disabled={busyCardId === card.cardId}
                        onClick={() => handleUpdateCardStatus(card, 'active')}
                        className="h-8 px-3 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-semibold"
                      >
                        Activate
                      </button>
                    )}
                    {card.status === 'active' && (
                      <button
                        type="button"
                        disabled={busyCardId === card.cardId}
                        onClick={() => handleUpdateCardStatus(card, 'suspended')}
                        className="h-8 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-semibold"
                      >
                        Suspend
                      </button>
                    )}
                    {card.status !== 'revoked' && (
                      <button
                        type="button"
                        disabled={busyCardId === card.cardId}
                        onClick={() => handleUpdateCardStatus(card, 'revoked')}
                        className="h-8 px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-xs font-semibold"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: USERS & BALANCES */}
      {activeTab === 'accounts' && overview && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search user by name, email, or UID"
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
            />
          </div>

          <div className="space-y-2.5">
            {filteredDirectory.map((u) => (
              <div
                key={u.uid}
                className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {u.avatar ? (
                    <img
                      src={u.avatar}
                      alt={u.name}
                      className="w-10 h-10 rounded-full object-cover border border-[#2A3942] shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-[#202C33] border border-[#2A3942] flex items-center justify-center text-sm font-bold text-[#E9EDEF] shrink-0">
                      {(u.name || 'U').charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[#E9EDEF] truncate">{u.name}</span>
                      {u.verified && <ShieldCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          u.accountStatus === 'active'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {u.accountStatus}
                      </span>
                    </div>
                    <p className="text-xs text-[#8696A0] truncate">
                      {u.email || u.uid} · Active Cards: {cardCountByUid.get(u.uid) || 0} · Level {u.level}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-4 flex-wrap">
                  <div className="text-right tabular-nums">
                    <p className="text-xs font-bold text-[#25D366]">
                      {formatBankCurrency(u.balance, currencySymbol)}
                    </p>
                    <p className="text-[11px] text-sky-300">{u.xpAvailable.toLocaleString()} XP Available</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAssignUid(u.uid);
                        setAssignModalOpen(true);
                      }}
                      className="h-8 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-200 text-xs font-semibold"
                    >
                      Assign Card
                    </button>
                    <button
                      type="button"
                      onClick={() => openAdjustUserModal(u)}
                      className="h-8 px-3 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1"
                    >
                      <Coins className="w-3.5 h-3.5 text-[#25D366]" />
                      Adjust Balance / XP
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: TRANSACTIONS & AUDIT LOGS */}
      {activeTab === 'ledger_audit' && overview && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLedgerMode('transactions')}
                className={`h-8 px-3.5 rounded-lg text-xs font-semibold border ${
                  ledgerMode === 'transactions'
                    ? 'bg-[#00A884]/15 border-[#00A884]/50 text-[#25D366]'
                    : 'bg-[#111B21] border-[#2A3942] text-[#8696A0]'
                }`}
              >
                Global Transactions ({overview.transactions.length})
              </button>
              <button
                type="button"
                onClick={() => setLedgerMode('audit')}
                className={`h-8 px-3.5 rounded-lg text-xs font-semibold border ${
                  ledgerMode === 'audit'
                    ? 'bg-[#00A884]/15 border-[#00A884]/50 text-[#25D366]'
                    : 'bg-[#111B21] border-[#2A3942] text-[#8696A0]'
                }`}
              >
                Admin Audit Logs ({overview.auditLogs.length})
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Filter by ref, user, or action"
                  className="h-8 pl-8 pr-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                />
              </div>
              {ledgerMode === 'transactions' && (
                <select
                  value={txTypeFilter}
                  onChange={(e) => setTxTypeFilter(e.target.value)}
                  aria-label="Filter ledger transaction type"
                  className="h-8 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="all">All Types</option>
                  <option value="xp_reward">Game &amp; Tournament XP</option>
                  <option value="xp_conversion">XP Conversion</option>
                  <option value="card_purchase">Card Purchase</option>
                  <option value="card_renewal">Card Renewal</option>
                  <option value="subscription_purchase">Subscription Purchase</option>
                  <option value="subscription_renewal">Subscription Renewal</option>
                  <option value="admin_adjustment">Admin Adjustment</option>
                  <option value="refund">Refund</option>
                  <option value="bonus">Bonus</option>
                </select>
              )}
            </div>
          </div>

          {ledgerMode === 'transactions' ? (
            filteredTransactions.length === 0 ? (
              <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-10 text-center text-xs text-[#8696A0]">
                No ledger transactions match the filter.
              </div>
            ) : (
              <div className="space-y-2">
                {filteredTransactions.slice(0, 120).map((tx) => (
                  <div
                    key={tx.txId}
                    className="rounded-xl bg-[#111B21] border border-[#2A3942] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[#E9EDEF]">{tx.description}</span>
                        <span className="px-2 py-0.5 rounded bg-[#202C33] text-[10px] font-semibold uppercase text-[#8696A0]">
                          {tx.type.replace('_', ' ')}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            tx.status === 'successful'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : tx.status === 'pending'
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {tx.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#8696A0] tabular-nums">
                        {tx.userName} ({tx.uid}) · Ref {tx.txId} · {formatBankDateTime(tx.createdAtMs)}
                      </p>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      {tx.amount !== 0 && (
                        <p
                          className={`text-xs font-bold ${
                            tx.amount > 0 ? 'text-[#25D366]' : 'text-rose-300'
                          }`}
                        >
                          {tx.amount > 0 ? '+' : ''}
                          {formatBankCurrency(tx.amount, tx.currency || currencySymbol)}
                        </p>
                      )}
                      {tx.xpDelta !== 0 && (
                        <p className="text-[11px] text-sky-300">
                          {tx.xpDelta > 0 ? '+' : ''}
                          {tx.xpDelta.toLocaleString()} XP
                        </p>
                      )}
                      <p className="text-[10px] text-[#8696A0]">
                        Bal: {formatBankCurrency(tx.updatedBalance, tx.currency || currencySymbol)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : filteredAuditLogs.length === 0 ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-10 text-center text-xs text-[#8696A0]">
              No admin audit events recorded yet.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredAuditLogs.slice(0, 120).map((log) => (
                <div
                  key={log.logId}
                  className="rounded-xl bg-[#111B21] border border-[#2A3942] px-4 py-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <Activity className="w-3.5 h-3.5 text-amber-300" />
                      <span className="text-xs font-bold text-[#E9EDEF]">{log.action}</span>
                      <span className="text-[11px] text-[#8696A0]">by {log.actorEmail}</span>
                    </div>
                    <span className="text-[11px] text-[#8696A0] tabular-nums">
                      {formatBankDateTime(log.createdAtMs)}
                    </span>
                  </div>
                  <p className="text-xs text-[#AEBAC1]">{log.details}</p>
                  {(log.beforeValue || log.afterValue) && (
                    <p className="text-[11px] font-mono text-[#8696A0]">
                      {log.beforeValue || '—'} → {log.afterValue || '—'}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL: CREATE / EDIT CATALOG CARD */}
      {catalogModalOpen && (
        <div className="fixed inset-0 z-[1500] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-[#E9EDEF]">
                {catalogForm.editingId ? 'Edit Card Store Edition' : 'Create New Store Card'}
              </h3>
              <button
                type="button"
                onClick={() => setCatalogModalOpen(false)}
                className="w-8 h-8 rounded-full bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!catalogForm.editingId && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] text-[#8696A0]">Load preset:</span>
                {(['silver', 'gold', 'black'] as NexusCardCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCatalogForm(makeEmptyCatalogForm(cat))}
                    className={`h-7 px-2.5 rounded-lg border text-[11px] font-bold uppercase ${categoryPillClass(
                      cat
                    )}`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={handleSaveCatalogCard} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#8696A0]">Card Title *</span>
                  <input
                    type="text"
                    required
                    value={catalogForm.title}
                    onChange={(e) => setCatalogForm((f) => ({ ...f, title: e.target.value }))}
                    className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#8696A0]">Tier Category *</span>
                  <select
                    value={catalogForm.category}
                    onChange={(e) =>
                      setCatalogForm((f) => ({ ...f, category: e.target.value as NexusCardCategory }))
                    }
                    className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
                  >
                    <option value="silver">Silver Card</option>
                    <option value="gold">Gold Card</option>
                    <option value="black">Black Card</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#8696A0]">Subtitle</span>
                  <input
                    type="text"
                    value={catalogForm.subtitle}
                    onChange={(e) => setCatalogForm((f) => ({ ...f, subtitle: e.target.value }))}
                    className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#8696A0]">Badge Tag</span>
                  <input
                    type="text"
                    maxLength={24}
                    value={catalogForm.badgeText}
                    onChange={(e) => setCatalogForm((f) => ({ ...f, badgeText: e.target.value }))}
                    className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Description</span>
                <textarea
                  rows={2}
                  value={catalogForm.description}
                  onChange={(e) => setCatalogForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
                />
              </label>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[10px] font-semibold text-[#8696A0]">Price ({currencySymbol})</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={catalogForm.priceCredits}
                    onChange={(e) => setCatalogForm((f) => ({ ...f, priceCredits: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[10px] font-semibold text-[#8696A0]">BDT Price (৳)</span>
                  <input
                    type="number"
                    min={0}
                    value={catalogForm.priceBdt}
                    onChange={(e) => setCatalogForm((f) => ({ ...f, priceBdt: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[10px] font-semibold text-[#8696A0]">XP Price</span>
                  <input
                    type="number"
                    min={0}
                    value={catalogForm.xpPrice}
                    onChange={(e) => setCatalogForm((f) => ({ ...f, xpPrice: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[10px] font-semibold text-[#8696A0]">Discount %</span>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={catalogForm.discountPercent}
                    onChange={(e) => setCatalogForm((f) => ({ ...f, discountPercent: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[10px] font-semibold text-[#8696A0]">Total Stock</span>
                  <input
                    type="number"
                    min={0}
                    value={catalogForm.stockTotal}
                    onChange={(e) => setCatalogForm((f) => ({ ...f, stockTotal: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[10px] font-semibold text-[#8696A0]">Max / User</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={catalogForm.maxPerUser}
                    onChange={(e) => setCatalogForm((f) => ({ ...f, maxPerUser: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[10px] font-semibold text-[#8696A0]">Default Validity Plan</span>
                  <select
                    value={catalogForm.defaultDurationType}
                    onChange={(e) => {
                      const dt = e.target.value as NexusCardDurationType;
                      setCatalogForm((f) => ({
                        ...f,
                        defaultDurationType: dt,
                        defaultDurationDays: String(resolveClientDurationDays(dt, Number(f.defaultDurationDays) || 90)),
                      }));
                    }}
                    className="w-full h-9 px-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
                  >
                    <option value="1_month">1 Month (30d)</option>
                    <option value="3_months">3 Months (90d)</option>
                    <option value="6_months">6 Months (180d)</option>
                    <option value="12_months">1 Year (365d)</option>
                    <option value="custom">Custom Days</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[10px] font-semibold text-[#8696A0]">Default Days</span>
                  <input
                    type="number"
                    min={1}
                    max={1825}
                    value={catalogForm.defaultDurationDays}
                    onChange={(e) =>
                      setCatalogForm((f) => ({
                        ...f,
                        defaultDurationType: 'custom',
                        defaultDurationDays: e.target.value,
                      }))
                    }
                    className="w-full h-9 px-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Card Benefits (one per line)</span>
                <textarea
                  rows={4}
                  value={catalogForm.benefitsText}
                  onChange={(e) => setCatalogForm((f) => ({ ...f, benefitsText: e.target.value }))}
                  className="w-full p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
                />
              </label>

              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 text-xs text-[#E9EDEF] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={catalogForm.published}
                    onChange={(e) => setCatalogForm((f) => ({ ...f, published: e.target.checked }))}
                  />
                  Published in Store
                </label>
                <label className="flex items-center gap-2 text-xs text-[#E9EDEF] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={catalogForm.available}
                    onChange={(e) => setCatalogForm((f) => ({ ...f, available: e.target.checked }))}
                  />
                  Available for Purchase
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCatalogModalOpen(false)}
                  className="h-9 px-4 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={catalogBusy}
                  className="h-9 px-4 rounded-xl bg-[#00A884] hover:bg-[#06CF9C] disabled:opacity-50 text-[#0B141A] text-xs font-bold flex items-center gap-1.5"
                >
                  {catalogBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {catalogForm.editingId ? 'Save Changes' : 'Publish Card'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: REJECT PURCHASE */}
      {rejectModalPurchaseId && (
        <div className="fixed inset-0 z-[1500] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmRejectPurchase}
            className="w-full max-w-md rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#E9EDEF]">Reject Purchase &amp; Refund</h3>
              <button
                type="button"
                onClick={() => setRejectModalPurchaseId(null)}
                className="text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#8696A0]">
              The user will receive an automatic refund of their paid virtual balance or XP along with your reason.
            </p>
            <input
              type="text"
              required
              placeholder="Reason for rejection..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModalPurchaseId(null)}
                className="h-9 px-4 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(busyPurchaseId)}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
              >
                Confirm Reject &amp; Refund
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: DIRECT ASSIGN CARD */}
      {assignModalOpen && overview && (
        <div className="fixed inset-0 z-[1500] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleAssignCard}
            className="w-full max-w-md rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-300" />
                Direct Assign Card to User
              </h3>
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-[#8696A0]">Recipient User *</span>
              <select
                required
                value={assignUid}
                onChange={(e) => setAssignUid(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="">Select user…</option>
                {overview.userDirectory.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.name} ({u.email || u.uid})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-[#8696A0]">Card Tier *</span>
              <select
                value={assignCategory}
                onChange={(e) => setAssignCategory(e.target.value as NexusCardCategory)}
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="silver">Silver Card</option>
                <option value="gold">Gold Card</option>
                <option value="black">Black Card</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-[#8696A0]">Link Catalog Edition (optional)</span>
              <select
                value={assignCatalogId}
                onChange={(e) => setAssignCatalogId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="">Custom / Direct Issue</option>
                {overview.catalog.map((c) => (
                  <option key={c.catalogId} value={c.catalogId}>
                    {c.title} ({c.category.toUpperCase()})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-[#8696A0]">Custom Card Title (optional)</span>
              <input
                type="text"
                placeholder={`e.g., NEXUS ${assignCategory.toUpperCase()} VIP`}
                value={assignTitle}
                onChange={(e) => setAssignTitle(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Validity Plan</span>
                <select
                  value={assignDurationType}
                  onChange={(e) => {
                    const dt = e.target.value as NexusCardDurationType;
                    setAssignDurationType(dt);
                    setAssignDurationDays(String(resolveClientDurationDays(dt, Number(assignDurationDays) || 90)));
                  }}
                  className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="1_month">1 Month (30d)</option>
                  <option value="3_months">3 Months (90d)</option>
                  <option value="6_months">6 Months (180d)</option>
                  <option value="12_months">1 Year (365d)</option>
                  <option value="custom">Custom Days</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Days</span>
                <input
                  type="number"
                  min={1}
                  max={1825}
                  value={assignDurationDays}
                  onChange={(e) => {
                    setAssignDurationType('custom');
                    setAssignDurationDays(e.target.value);
                  }}
                  className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-[#8696A0]">Admin Note (optional)</span>
              <input
                type="text"
                placeholder="Complimentary reward or VIP recognition"
                value={assignNote}
                onChange={(e) => setAssignNote(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="h-9 px-4 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={assignBusy}
                className="h-9 px-4 rounded-xl bg-[#00A884] hover:bg-[#06CF9C] text-[#0B141A] text-xs font-bold flex items-center gap-1.5"
              >
                {assignBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Issue Card Now
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ADJUST ACCOUNT BALANCE & XP */}
      {adjustTargetUser && (
        <div className="fixed inset-0 z-[1500] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitAdjustUser}
            className="w-full max-w-md rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#E9EDEF]">Adjust Account: {adjustTargetUser.name}</h3>
              <button
                type="button"
                onClick={() => setAdjustTargetUser(null)}
                className="text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3 text-xs text-[#AEBAC1] flex justify-between tabular-nums">
              <span>Current Balance: {formatBankCurrency(adjustTargetUser.balance, currencySymbol)}</span>
              <span>XP: {adjustTargetUser.xpAvailable.toLocaleString()}</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">
                  Balance Delta (+ / - {currencySymbol})
                </span>
                <input
                  type="number"
                  step="0.01"
                  value={adjustBalanceDelta}
                  onChange={(e) => setAdjustBalanceDelta(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Bonus XP Delta (+ / -)</span>
                <input
                  type="number"
                  value={adjustXpBonusDelta}
                  onChange={(e) => setAdjustXpBonusDelta(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-[#8696A0]">Account Status</span>
              <select
                value={adjustAccountStatus}
                onChange={(e) => setAdjustAccountStatus(e.target.value as NexusBankAccountStatus)}
                className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="active">Active</option>
                <option value="frozen">Frozen</option>
                <option value="suspended">Suspended</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-[#8696A0]">Audit Reason *</span>
              <input
                type="text"
                required
                placeholder="e.g., Tournament prize credit or manual correction"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustTargetUser(null)}
                className="h-9 px-4 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={adjustBusy}
                className="h-9 px-4 rounded-xl bg-[#00A884] hover:bg-[#06CF9C] text-[#0B141A] text-xs font-bold flex items-center gap-1.5"
              >
                {adjustBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Apply Adjustment
              </button>
            </div>
          </form>
        </div>
      )}
      {/* MODAL: REFUND COMPLETED PURCHASE */}
      {refundModalPurchase && (
        <div className="fixed inset-0 z-[1500] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmRefundPurchase}
            className="w-full max-w-md rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#E9EDEF]">Issue Purchase Refund</h3>
              <button
                type="button"
                onClick={() => setRefundModalPurchase(null)}
                className="text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#8696A0]">
              Refunding <strong className="text-[#E9EDEF]">{refundModalPurchase.cardTitle}</strong> for{' '}
              <strong className="text-[#E9EDEF]">{refundModalPurchase.userName}</strong> restores paid balance/XP and revokes new cards.
            </p>
            <input
              type="text"
              required
              placeholder="Refund audit reason..."
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundModalPurchase(null)}
                className="h-9 px-4 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyRefund}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5"
              >
                {busyRefund && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Confirm Refund
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ADMIN RENEW / EXTEND CARD */}
      {renewCardTarget && (
        <div className="fixed inset-0 z-[1500] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmRenewCard}
            className="w-full max-w-md rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#E9EDEF]">Extend Card Validity</h3>
              <button
                type="button"
                onClick={() => setRenewCardTarget(null)}
                className="text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#8696A0]">
              Extending <strong className="text-[#E9EDEF]">{renewCardTarget.title}</strong> ({renewCardTarget.cardIdCode}) for {renewCardTarget.ownerName}.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Extension Plan</span>
                <select
                  value={renewDurationType}
                  onChange={(e) => {
                    const dt = e.target.value as NexusCardDurationType;
                    setRenewDurationType(dt);
                    setRenewCustomDays(String(resolveClientDurationDays(dt, Number(renewCustomDays) || 90)));
                  }}
                  className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="1_month">1 Month (30d)</option>
                  <option value="3_months">3 Months (90d)</option>
                  <option value="6_months">6 Months (180d)</option>
                  <option value="12_months">1 Year (365d)</option>
                  <option value="custom">Custom Days</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Days to Add</span>
                <input
                  type="number"
                  min={1}
                  max={1825}
                  value={renewCustomDays}
                  onChange={(e) => {
                    setRenewDurationType('custom');
                    setRenewCustomDays(e.target.value);
                  }}
                  className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF] tabular-nums"
                />
              </label>
            </div>
            <input
              type="text"
              placeholder="Extension reason (optional)"
              value={renewReason}
              onChange={(e) => setRenewReason(e.target.value)}
              className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-[#E9EDEF]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenewCardTarget(null)}
                className="h-9 px-4 rounded-xl bg-[#202C33] text-xs font-semibold text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={renewBusy}
                className="h-9 px-4 rounded-xl bg-[#00A884] hover:bg-[#06CF9C] text-[#0B141A] text-xs font-bold flex items-center gap-1.5"
              >
                {renewBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Extend Card
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: PAYMENT PROOF PREVIEW */}
      {proofPreviewUrl && (
        <div
          className="fixed inset-0 z-[1510] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setProofPreviewUrl(null)}
        >
          <div
            className="max-w-lg w-full rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#E9EDEF]">Submitted Payment Receipt</span>
              <button
                type="button"
                onClick={() => setProofPreviewUrl(null)}
                className="text-[#8696A0] hover:text-[#E9EDEF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={proofPreviewUrl}
              alt="Submitted payment screenshot"
              className="w-full max-h-[70vh] object-contain rounded-xl bg-[#0B141A]"
            />
          </div>
        </div>
      )}

      {activeTab === 'deposits' && (
        <NexusBankDepositsAdminTab
          onNotifyToast={notifyPanel}
          onApproved={() => void loadOverview({ silent: true })}
          onPendingCountChange={setPendingDepositCount}
        />
      )}

      {activeTab === 'premium_checkout' && (
        <NexusCheckoutAdminPanel
          isSuperAdmin={isSuperAdmin}
          onNotifyToast={notifyPanel}
          requireSensitiveConfirm={requireSensitiveConfirm}
        />
      )}
    </div>
  );
};
