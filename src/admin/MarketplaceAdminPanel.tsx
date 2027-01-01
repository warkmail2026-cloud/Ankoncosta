import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  Ban,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Coins,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  LayoutGrid,
  Mail,
  Navigation,
  Package,
  Pencil,
  Percent,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  Store,
  Tag,
  Truck,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import type {
  MarketplaceAdminCommissionOverview,
  MarketplaceBanner,
  MarketplaceCommissionStatus,
  MarketplaceCommissionType,
  MarketplaceConfig,
  MarketplaceContactMethodId,
  MarketplaceCoupon,
  MarketplacePaymentMethod,
  MarketplaceProduct,
  MarketplaceWithdrawalMethod,
} from '../types/marketplace';
import { CourierSettingsCard } from './CourierSettingsCard';
import { PaymentProAdminCenter } from './PaymentProAdminCenter';
import { ProductImageManager } from '../components/marketplace/ProductImageManager';
import { AdminReturnsControlPanel } from '../components/marketplace/AdminReturnsControlPanel';
import { MarketplaceBlocklistPanel } from './MarketplaceBlocklistPanel';
import {
  fetchAdminMarketplaceIdentities,
  notifyMarketplaceIdentityChanged,
  type AdminMarketplaceIdentitiesResponse,
} from '../services/marketplaceIdentityService';
import {
  type AdminOrderControlResponse,
  type AdminProOverviewResponse,
  type AdminSellerApplicationsResponse,
  adjustAdminUserCoins,
  adminUpdateSellerContact,
  assignAdminDeliveryManual,
  assignAdminDeliveryPartner,
  compressMarketplaceImage,
  createAdminCoupon,
  createAdminSettlement,
  decideAdminAffiliateWithdrawal,
  decideAdminReturn,
  decideAdminSellerWithdrawal,
  deleteAdminCampaign,
  deleteAdminCoupon,
  deleteAdminMarketplaceCategory,
  downloadAdminCommissionsCsv,
  endLiveSession,
  fetchAdminCommissions,
  fetchAdminFinancials,
  fetchAdminMarketplaceOverview,
  fetchAdminOrderControl,
  fetchAdminProOverview,
  fetchAdminSellerApplications,
  type AdminFinancialsData,
  isSafeVerificationDocUrl,
  type MarketplaceAdminOverview,
  moderateAdminReview,
  processAdminRefund,
  resolveAdminDispute,
  reviewAdminSellerApplication,
  saveAdminCampaign,
  saveAdminMarketplaceCategory,
  settleAdminCommissions,
  updateAdminCoupon,
  updateAdminDeliveryPartner,
  updateAdminFraudAlert,
  updateAdminMarketplaceConfig,
  updateAdminProduct,
  updateAdminSeller,
  verifyAdminPayment,
  resetAllMarketplaceAccounts,
} from '../services/marketplaceService';
import { setRuntimeApiBaseUrlOverride } from '../services/apiClient';
import { MarketplaceOrderTrackerModal } from '../components/marketplace/MarketplaceOrderTrackerModal';
import {
  MarketplaceInvoiceModal,
  type MarketplaceDocumentMode,
} from '../components/marketplace/MarketplaceInvoiceModal';
import { MarketplaceOrderVerifyModal } from '../components/marketplace/MarketplaceOrderVerifyModal';
import { MarketplaceExperienceAndInvoicesCard } from './MarketplaceExperienceAndInvoicesCard';
import { MarketplaceAdminAdsCard } from './MarketplaceAdminAdsCard';

interface MarketplaceAdminPanelProps {
  onAuditLog?: (action: string, target: string, meta?: string) => void;
  onCatalogChanged?: () => void;
}

type AdminTab =
  | 'overview'
  | 'finance'
  | 'applications'
  | 'identities'
  | 'buyers'
  | 'blocklist'
  | 'sellers'
  | 'products'
  | 'categories'
  | 'orders'
  | 'tracking'
  | 'returns'
  | 'settlements'
  | 'payouts'
  | 'payments'
  | 'coins'
  | 'affiliates'
  | 'mall_live'
  | 'fraud'
  | 'commission'
  | 'delivery'
  | 'promotions'
  | 'homepage'
  | 'disputes'
  | 'audit';

const HOME_SECTION_META: Array<{ id: string; label: string; desc: string }> = [
  { id: 'hero_banner', label: 'Hero Mega-Sale Banner', desc: 'Top full-width promotional slider under header.' },
  { id: 'quick_access', label: 'Quick Access Menu (6 Icons)', desc: 'Flash Sale, Voucher Center, Games, Mall, Free Shipping, Rewards.' },
  { id: 'flash_sale', label: 'Flash Sale Countdown Strip', desc: 'Orange-red strip with live countdown and discounted products.' },
  { id: 'secondary_banner', label: 'Best Deals Secondary Banner', desc: 'Mid-page promo banner slider managed below.' },
  { id: 'top_categories', label: 'Top Categories Carousel', desc: 'Horizontal category cards with live product previews.' },
  { id: 'buyer_protection', label: 'Buyer Protection Trust Bar', desc: 'Mint-green shield bar with Easy Return and 24/7 Support.' },
  { id: 'vouchers', label: 'Collectible Vouchers Strip', desc: 'Horizontal Daraz-style ticket strip synced to server time.' },
  { id: 'live_shopping', label: 'Live Shopping Sessions', desc: 'Displayed automatically when active seller streams exist.' },
  { id: 'stores', label: 'Official & Verified Stores', desc: 'Horizontal mall store cards with direct chat.' },
  { id: 'discovery', label: 'Product Discovery Grid', desc: 'Tabbed 2-column grid (Recommended, Best Selling, New, etc.).' },
];

function toDatetimeLocalValue(ms?: number | null): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(val: string): number | null {
  if (!val) return null;
  const parsed = new Date(val).getTime();
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function getAdminVoucherStatus(c: MarketplaceCoupon, nowMs: number): {
  label: string;
  cls: string;
} {
  if (!c.active) return { label: 'PAUSED', cls: 'bg-amber-500/20 text-amber-300' };
  if (c.endsAtMs > 0 && c.endsAtMs <= nowMs) return { label: 'EXPIRED', cls: 'bg-rose-500/20 text-rose-300' };
  if (c.startsAtMs > nowMs) return { label: 'UPCOMING', cls: 'bg-sky-500/20 text-sky-300' };
  if (c.usageLimitTotal > 0 && c.usedCount >= c.usageLimitTotal) {
    return { label: 'SOLD OUT', cls: 'bg-slate-600/40 text-slate-300' };
  }
  if (c.endsAtMs > 0 && c.endsAtMs - nowMs <= 24 * 3600_000) {
    return { label: 'ENDING SOON', cls: 'bg-orange-500/25 text-orange-300' };
  }
  return { label: 'ACTIVE', cls: 'bg-[#25D366]/15 text-[#25D366]' };
}

export const MarketplaceAdminPanel: React.FC<MarketplaceAdminPanelProps> = ({ onAuditLog, onCatalogChanged }) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<MarketplaceAdminOverview | null>(null);
  const [identitiesData, setIdentitiesData] = useState<AdminMarketplaceIdentitiesResponse | null>(null);
  const [appsData, setAppsData] = useState<AdminSellerApplicationsResponse | null>(null);
  const [appSearch, setAppSearch] = useState('');
  const [appStatusFilter, setAppStatusFilter] = useState('ALL');
  const [appNotes, setAppNotes] = useState<Record<string, string>>({});
  const [reviewingAppId, setReviewingAppId] = useState<string | null>(null);
  const [draftConfig, setDraftConfig] = useState<MarketplaceConfig | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Daraz-style Admin Voucher Builder state
  const [vEditId, setVEditId] = useState<string | null>(null);
  const [vCode, setVCode] = useState('');
  const [vTitle, setVTitle] = useState('');
  const [vSubtitle, setVSubtitle] = useState('');
  const [vBadgeText, setVBadgeText] = useState('');
  const [vScope, setVScope] = useState<MarketplaceCoupon['scope']>('platform');
  const [vCategoryIds, setVCategoryIds] = useState<string[]>([]);
  const [vSellerId, setVSellerId] = useState('');
  const [vDiscountType, setVDiscountType] = useState<'percent' | 'fixed_bdt'>('percent');
  const [vDiscountValue, setVDiscountValue] = useState('10');
  const [vMaxDiscount, setVMaxDiscount] = useState('');
  const [vMinOrder, setVMinOrder] = useState('500');
  const [vUsageTotal, setVUsageTotal] = useState('500');
  const [vUsagePerUser, setVUsagePerUser] = useState('1');
  const [vDurationDays, setVDurationDays] = useState('30');
  const [vStartsAt, setVStartsAt] = useState('');
  const [vEndsAt, setVEndsAt] = useState('');
  const [vAccent, setVAccent] = useState<'orange' | 'emerald' | 'dark' | 'purple'>('orange');
  const [vCollectible, setVCollectible] = useState(true);
  const [vActive, setVActive] = useState(true);
  const [savingVoucher, setSavingVoucher] = useState(false);

  // Admin Homepage Banner Manager state
  const [bEditId, setBEditId] = useState<string | null>(null);
  const [bTitle, setBTitle] = useState('');
  const [bSubtitle, setBSubtitle] = useState('');
  const [bDiscountBadge, setBDiscountBadge] = useState('');
  const [bCtaLabel, setBCtaLabel] = useState('Shop Now');
  const [bImageUrl, setBImageUrl] = useState('');
  const [bPlacement, setBPlacement] = useState<'hero' | 'secondary'>('hero');
  const [bTargetValue, setBTargetValue] = useState('deals');
  const [bStartsAt, setBStartsAt] = useState('');
  const [bEndsAt, setBEndsAt] = useState('');
  const [bActive, setBActive] = useState(true);
  const [savingBanner, setSavingBanner] = useState(false);

  const [campTitle, setCampTitle] = useState('');
  const [campType, setCampType] = useState('flash_sale');

  // Admin Commission, Finance & Settlement Dashboard state
  const [financials, setFinancials] = useState<AdminFinancialsData | null>(null);
  const [commOverview, setCommOverview] = useState<MarketplaceAdminCommissionOverview | null>(null);
  const [commSubTab, setCommSubTab] = useState<'transactions' | 'pending' | 'reports' | 'policy'>('transactions');
  const [commSearch, setCommSearch] = useState('');
  const [commStatusFilter, setCommStatusFilter] = useState<MarketplaceCommissionStatus | 'all'>('all');
  const [settlingGroupId, setSettlingGroupId] = useState<string | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [sellerCommEdits, setSellerCommEdits] = useState<
    Record<string, { mode: 'default' | MarketplaceCommissionType; val: string }>
  >({});
  const [wdTxRefs, setWdTxRefs] = useState<Record<string, string>>({});
  const [wdNotes, setWdNotes] = useState<Record<string, string>>({});

  // Phase 4 Order Control, Tracking, Returns/Refunds & Settlements state
  const [orderControl, setOrderControl] = useState<AdminOrderControlResponse | null>(null);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderViewMode, setOrderViewMode] = useState<'parent' | 'sub'>('parent');
  const [trackerTarget, setTrackerTarget] = useState<{ orderId: string; groupId?: string } | null>(null);
  const [invoiceTarget, setInvoiceTarget] = useState<{
    orderId: string;
    groupId?: string;
    mode?: MarketplaceDocumentMode;
  } | null>(null);
  const [verifyOrderCode, setVerifyOrderCode] = useState<string | null>(null);
  const [settleSellerId, setSettleSellerId] = useState('');
  const [settleAmount, setSettleAmount] = useState('');
  const [settleMethod, setSettleMethod] = useState<'bank_transfer' | 'bkash' | 'nagad' | 'rocket' | 'manual'>('bkash');
  const [settleNote, setSettleNote] = useState('');
  const [buyerSearch, setBuyerSearch] = useState('');

  // Pro Max Admin State
  const [proOverview, setProOverview] = useState<AdminProOverviewResponse | null>(null);
  const [coinAdjUid, setCoinAdjUid] = useState('');
  const [coinAdjAmt, setCoinAdjAmt] = useState('100');
  const [coinAdjReason, setCoinAdjReason] = useState('');

  // Dynamic Category Management state
  const [catIdEdit, setCatIdEdit] = useState('');
  const [catName, setCatName] = useState('');
  const [catIcon, setCatIcon] = useState('Package');
  const [catSubcats, setCatSubcats] = useState('');
  const [catCommType, setCatCommType] = useState<MarketplaceCommissionType>('percent');
  const [catCommission, setCatCommission] = useState('10');
  const [catCommFixed, setCatCommFixed] = useState('50');
  const [catSortOrder, setCatSortOrder] = useState('10');
  const [catActive, setCatActive] = useState(true);
  const [catImageUrl, setCatImageUrl] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catAiKeywords, setCatAiKeywords] = useState('');
  const [savingCat, setSavingCat] = useState(false);
  const [reviewCatChoice, setReviewCatChoice] = useState<Record<string, { categoryId: string; subcategory: string }>>({});
  const [savingReviewProdId, setSavingReviewProdId] = useState<string | null>(null);
  const [contactActionBusyId, setContactActionBusyId] = useState<string | null>(null);
  const [contactRejectTarget, setContactRejectTarget] = useState<{ sellerId: string; storeName: string } | null>(null);
  const [contactRejectReason, setContactRejectReason] = useState('');

  // Daraz-style Manual Delivery Man Assignment Form state
  const [manualAssignTarget, setManualAssignTarget] = useState<{
    groupId: string;
    orderId: string;
    storeName: string;
  } | null>(null);
  const [maName, setMaName] = useState('');
  const [maPhone, setMaPhone] = useState('');
  const [maCourier, setMaCourier] = useState('Pathao Courier');
  const [maTracking, setMaTracking] = useState('');
  const [maAssignId, setMaAssignId] = useState('');
  const [maExpectedDate, setMaExpectedDate] = useState('');
  const [maNotes, setMaNotes] = useState('');
  const [maOutNow, setMaOutNow] = useState(false);
  const [savingMa, setSavingMa] = useState(false);

  // Admin Product Edit & Multi-Image Manager Modal state
  const [editingProduct, setEditingProduct] = useState<MarketplaceProduct | null>(null);
  const [epName, setEpName] = useState('');
  const [epBrand, setEpBrand] = useState('');
  const [epCategoryId, setEpCategoryId] = useState('');
  const [epOrig, setEpOrig] = useState('0');
  const [epSell, setEpSell] = useState('0');
  const [epStock, setEpStock] = useState('0');
  const [epStatus, setEpStatus] = useState<MarketplaceProduct['status']>('active');
  const [epCommMode, setEpCommMode] = useState<'inherit' | MarketplaceCommissionType>('inherit');
  const [epCommVal, setEpCommVal] = useState('');
  const [epImages, setEpImages] = useState<string[]>([]);
  const [savingEp, setSavingEp] = useState(false);

  const openEditProduct = (p: MarketplaceProduct) => {
    setEditingProduct(p);
    setEpName(p.name || '');
    setEpBrand(p.brand || '');
    setEpCategoryId(p.categoryId || data?.config.categories[0]?.id || 'electronics');
    setEpOrig(String(p.originalPriceBdt || p.sellingPriceBdt || 0));
    setEpSell(String(p.sellingPriceBdt || 0));
    setEpStock(String(p.stockQty ?? 0));
    setEpStatus(p.status);
    if (p.customCommissionType === 'fixed_bdt' && p.customCommissionFixedBdt !== null && p.customCommissionFixedBdt !== undefined) {
      setEpCommMode('fixed_bdt');
      setEpCommVal(String(p.customCommissionFixedBdt));
    } else if (p.customCommissionPercent !== null && p.customCommissionPercent !== undefined) {
      setEpCommMode('percent');
      setEpCommVal(String(p.customCommissionPercent));
    } else {
      setEpCommMode('inherit');
      setEpCommVal('');
    }
    setEpImages(Array.isArray(p.images) ? [...p.images] : []);
  };

  const handleSaveAdminProduct = async () => {
    if (!editingProduct || savingEp) return;
    const sell = Number(epSell);
    const orig = Number(epOrig);
    if (!epName.trim() || !Number.isFinite(sell) || sell <= 0) {
      setErr('Product name and a valid selling price are required.');
      return;
    }
    const numComm = Number(epCommVal);
    setSavingEp(true);
    try {
      await updateAdminProduct(editingProduct.id, {
        name: epName.trim(),
        brand: epBrand.trim(),
        categoryId: epCategoryId,
        originalPriceBdt: orig > 0 ? orig : sell,
        sellingPriceBdt: sell,
        stockQty: Math.max(0, Number(epStock || 0)),
        status: epStatus,
        images: epImages,
        customCommissionType: epCommMode === 'inherit' ? null : epCommMode,
        customCommissionPercent: epCommMode === 'percent' && Number.isFinite(numComm) ? numComm : null,
        customCommissionFixedBdt: epCommMode === 'fixed_bdt' && Number.isFinite(numComm) ? numComm : null,
      });
      onAuditLog?.('admin_product_edit', editingProduct.id, `Updated product & ${epImages.length} images`);
      setEditingProduct(null);
      flash('Product updated and synced to Firestore.');
      await refresh();
      onCatalogChanged?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to save product.');
    } finally {
      setSavingEp(false);
    }
  };

  const refreshApplications = async (q = appSearch, status = appStatusFilter) => {
    try {
      const res = await fetchAdminSellerApplications({ q: q.trim() || undefined, status });
      setAppsData(res);
    } catch {
      // Leave existing state
    }
  };

  const refreshCommissions = async (q = commSearch, status = commStatusFilter) => {
    try {
      const comm = await fetchAdminCommissions({
        q: q.trim() || undefined,
        status,
      });
      setCommOverview(comm);
    } catch {
      // Leave existing state
    }
  };

  const refresh = async () => {
    setLoading(true);
    setErr('');
    try {
      const [res, ids, apps, oc, pro, comm, fin] = await Promise.all([
        fetchAdminMarketplaceOverview(),
        fetchAdminMarketplaceIdentities().catch(() => null),
        fetchAdminSellerApplications({ q: appSearch.trim() || undefined, status: appStatusFilter }).catch(() => null),
        fetchAdminOrderControl({ q: orderSearch.trim() || undefined }).catch(() => null),
        fetchAdminProOverview().catch(() => null),
        fetchAdminCommissions({ q: commSearch.trim() || undefined, status: commStatusFilter }).catch(() => null),
        fetchAdminFinancials().catch(() => null),
      ]);
      setData(res);
      setDraftConfig(res.config);
      if (ids) setIdentitiesData(ids);
      if (apps) setAppsData(apps);
      if (oc) setOrderControl(oc);
      if (pro) setProOverview(pro);
      if (comm) setCommOverview(comm);
      if (fin?.financials) setFinancials(fin.financials);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load Marketplace Admin data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const flash = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg((cur) => (cur === text ? '' : cur)), 3500);
  };

  const handleSaveConfig = async (patch?: Partial<MarketplaceConfig>) => {
    if (!draftConfig) return;
    try {
      await updateAdminMarketplaceConfig(patch || draftConfig);
      onAuditLog?.('marketplace_config_save', 'marketplace', 'Updated marketplace settings');
      flash('Marketplace configuration saved.');
      void refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Save failed.');
    }
  };

  const handleReviewApp = async (
    applicationId: string,
    applicantUid: string,
    storeName: string,
    action: 'APPROVE' | 'REJECT' | 'REQUEST_INFO' | 'SUSPEND' | 'REACTIVATE'
  ) => {
    const note = (appNotes[applicationId] || '').trim();
    if ((action === 'REJECT' || action === 'REQUEST_INFO') && note.length < 4) {
      setErr('Please enter a short Admin note/reason before rejecting or requesting more info.');
      return;
    }
    setErr('');
    setReviewingAppId(applicationId);
    try {
      await reviewAdminSellerApplication(applicationId, action, note);
      notifyMarketplaceIdentityChanged(applicantUid);
      onAuditLog?.(`seller_app_${action.toLowerCase()}`, applicationId, `${action} on ${storeName}`);
      flash(`Application ${applicationId} (${storeName}) updated: ${action}.`);
      setAppNotes((prev) => ({ ...prev, [applicationId]: '' }));
      void refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Review action failed.');
    } finally {
      setReviewingAppId(null);
    }
  };

  if (loading && !data) {
    return <div className="h-64 animate-pulse rounded-2xl bg-[#111B21]" />;
  }
  if (!data || !draftConfig) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200 space-y-4">
        <p className="leading-relaxed">
          {err || 'Unable to load NEXUS Marketplace Pro Admin.'}
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void refresh()}
            className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
          <button
            type="button"
            onClick={() => {
              try {
                setRuntimeApiBaseUrlOverride('');
              } catch {
                // ignore
              }
              void refresh();
            }}
            className="px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] transition-colors"
          >
            Reset API URL & Retry
          </button>
        </div>
      </div>
    );
  }

  const pendingSellerWithdrawals = proOverview?.sellerWithdrawals.filter((w) => w.status === 'pending').length || 0;
  const pendingAffiliateWithdrawals = proOverview?.affiliateWithdrawals.filter((w) => w.status === 'pending').length || 0;
  const openFraudCount = proOverview?.fraudAlerts.filter((f) => f.status === 'open').length || 0;

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: 'overview', label: 'Overview', icon: BarChart3 },
    { id: 'finance', label: 'Finance', icon: Coins },
    { id: 'applications', label: 'Applications', icon: ClipboardCheck, badge: appsData?.counts.pending },
    { id: 'identities', label: 'Identities', icon: Users, badge: identitiesData?.counts.pendingSellers },
    { id: 'buyers', label: 'Buyers', icon: Users, badge: data.kpis.totalBuyers },
    { id: 'blocklist', label: 'Customer Blocklist', icon: Ban },
    { id: 'sellers', label: 'Sellers', icon: Store, badge: data.kpis.pendingSellers },
    { id: 'products', label: 'Products', icon: Package, badge: data.kpis.pendingProducts + data.kpis.flaggedPrices },
    { id: 'categories', label: 'Categories & Brands', icon: Tag, badge: data.config.categories?.length },
    { id: 'orders', label: 'Orders', icon: CreditCard },
    { id: 'tracking', label: 'Live Tracking', icon: Navigation, badge: orderControl?.analytics.delayedCount },
    { id: 'returns', label: 'Returns & Refunds', icon: RotateCcw, badge: (orderControl?.analytics.pendingReturns || 0) + (orderControl?.analytics.pendingRefunds || 0) },
    { id: 'payouts', label: 'Seller Withdrawals', icon: Wallet, badge: pendingSellerWithdrawals },
    { id: 'settlements', label: 'Settlements', icon: Wallet },
    { id: 'payments', label: 'Real-Money Gateways', icon: CreditCard, badge: data.kpis.pendingPayments },
    { id: 'coins', label: 'NEXUS Coins', icon: Coins },
    { id: 'affiliates', label: 'Affiliates', icon: Share2, badge: pendingAffiliateWithdrawals },
    { id: 'mall_live', label: 'Mall, Live & AI', icon: Radio },
    { id: 'fraud', label: 'Fraud & Reports', icon: ShieldAlert, badge: openFraudCount },
    { id: 'commission', label: 'Commissions', icon: Percent },
    { id: 'delivery', label: 'Delivery', icon: Truck, badge: data.kpis.pendingDeliveryPartners },
    { id: 'promotions', label: 'Promos & Coupons', icon: Tag },
    { id: 'homepage', label: 'Homepage & Ads', icon: LayoutGrid },
    { id: 'disputes', label: 'Disputes & Reviews', icon: AlertTriangle, badge: data.kpis.openDisputes + data.kpis.flaggedReviews },
    { id: 'audit', label: 'Audit & Ledger', icon: ShieldAlert },
  ];

  const ALL_METHODS: Array<{ id: MarketplacePaymentMethod; label: string }> = [
    { id: 'cod', label: 'Cash on Delivery (COD)' },
    { id: 'bkash', label: 'bKash' },
    { id: 'nagad', label: 'Nagad' },
    { id: 'rocket', label: 'Rocket' },
    { id: 'debit_card', label: 'Debit Card' },
    { id: 'credit_card', label: 'Credit Card' },
    { id: 'internet_banking', label: 'Internet Banking' },
    { id: 'sslcommerz', label: 'SSLCommerz' },
    { id: 'debit_credit_card', label: 'Debit / Credit Card (Legacy)' },
    { id: 'bank_transfer', label: 'Bank Transfer (BDT)' },
    { id: 'visa', label: 'Visa' },
    { id: 'mastercard', label: 'Mastercard' },
    { id: 'amex', label: 'American Express' },
    { id: 'paypal', label: 'PayPal' },
  ];

  return (
    <div className="space-y-5 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-5">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight text-white">
            NEXUS Marketplace Pro — Control Center
          </h2>
          <p className="text-xs text-[#8696A0]">
            Manage VIP sellers, products, real payments, bKash/Nagad verification, COD limits, commissions, delivery & disputes.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSaveConfig({ enabled: !draftConfig.enabled })}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold ${draftConfig.enabled ? 'bg-[#25D366] text-[#0B141A]' : 'bg-rose-500 text-white'}`}
          >
            {draftConfig.enabled ? 'Marketplace LIVE' : 'Maintenance ON'}
          </button>
          <button type="button" onClick={() => void refresh()} className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs font-semibold">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {msg && <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-[#25D366]">{msg}</div>}
      {err && <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs font-semibold text-rose-300">{err}</div>}

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto touch-pan-x pb-1.5 custom-scrollbar">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                tab === t.id ? 'border-[#25D366] bg-[#25D366]/15 text-[#25D366]' : 'border-[#2A3942] bg-[#111B21] text-[#8696A0]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
              {t.badge && t.badge > 0 ? (
                <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">{t.badge}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {tab === 'overview' && (() => {
        const ordersList = data.orders || [];
        const totalMethodOrders = ordersList.length;
        const counts = { cod: 0, bkash: 0, nagad: 0, rocket: 0, others: 0 };
        for (const o of ordersList) {
          if (o.paymentMethod === 'cod') counts.cod += 1;
          else if (o.paymentMethod === 'bkash') counts.bkash += 1;
          else if (o.paymentMethod === 'nagad') counts.nagad += 1;
          else if (o.paymentMethod === 'rocket') counts.rocket += 1;
          else counts.others += 1;
        }
        const radius = 38;
        const circumference = 2 * Math.PI * radius;
        const rawSegments = [
          { key: 'cod', label: 'COD', count: counts.cod, color: '#2563EB', dotClass: 'bg-blue-600' },
          { key: 'bkash', label: 'bKash', count: counts.bkash, color: '#E2136E', dotClass: 'bg-[#E2136E]' },
          { key: 'nagad', label: 'Nagad', count: counts.nagad, color: '#F97316', dotClass: 'bg-orange-500' },
          { key: 'rocket', label: 'Rocket', count: counts.rocket, color: '#8B5CF6', dotClass: 'bg-violet-500' },
          { key: 'others', label: 'Others', count: counts.others, color: '#94A3B8', dotClass: 'bg-slate-400' },
        ];
        let runningOffset = 0;
        const segments = rawSegments.map((seg) => {
          const pct = totalMethodOrders > 0 ? Math.round((seg.count / totalMethodOrders) * 100) : 0;
          const arcLen = totalMethodOrders > 0 ? (seg.count / totalMethodOrders) * circumference : 0;
          const dashOffset = -runningOffset;
          runningOffset += arcLen;
          return { ...seg, pct, arcLen, dashOffset };
        });

        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { label: 'Total GMV', value: `৳${data.kpis.gmvBdt.toLocaleString()}` },
                { label: 'Platform Revenue', value: `৳${data.kpis.platformRevenueBdt.toLocaleString()}` },
                { label: 'Total Orders', value: String(data.kpis.totalOrders) },
                { label: 'Pending Payments', value: String(data.kpis.pendingPayments) },
                { label: 'Pending Sellers', value: String(data.kpis.pendingSellers) },
                { label: 'Pending Products', value: String(data.kpis.pendingProducts) },
                { label: 'Flagged Prices', value: String(data.kpis.flaggedPrices) },
                { label: 'Open Disputes', value: String(data.kpis.openDisputes) },
              ].map((k) => (
                <div key={k.label} className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
                  <p className="text-[11px] font-semibold uppercase text-[#8696A0]">{k.label}</p>
                  <p className="mt-1.5 text-2xl font-extrabold text-white tabular-nums">{k.value}</p>
                </div>
              ))}
            </div>

            {/* Wipe & Reset All Marketplace Accounts & Data */}
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-rose-300">Wipe All Marketplace Accounts & Data (Fresh Start)</h3>
                  <p className="text-xs text-rose-200/80">
                    Delete all registered accounts, stores, products, orders, returns, and transactions. All users will be required to sign up fresh.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const confirmed = window.confirm(
                      'Are you absolutely sure you want to delete ALL marketplace accounts and reset the entire marketplace data? This action cannot be undone and will require everyone to sign up fresh.'
                    );
                    if (!confirmed) return;
                    try {
                      const res = await resetAllMarketplaceAccounts();
                      if (res.ok) {
                        flash(res.message || 'All marketplace accounts wiped successfully.');
                        setTimeout(() => window.location.reload(), 1500);
                      } else {
                        flash('Failed to reset marketplace accounts.');
                      }
                    } catch (err) {
                      flash(err instanceof Error ? err.message : 'Reset failed.');
                    }
                  }}
                  className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-rose-700 shadow-md"
                >
                  Wipe & Reset All Accounts
                </button>
              </div>
            </div>

            {/* Payment Overview Donut Chart + Quick Actions */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">Payment Overview</h3>
                    <p className="text-[11px] text-[#8696A0]">
                      Live distribution across {totalMethodOrders} marketplace {totalMethodOrders === 1 ? 'order' : 'orders'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('payments')}
                    className="text-[11px] font-semibold text-[#25D366] hover:underline"
                  >
                    Manage →
                  </button>
                </div>

                {totalMethodOrders === 0 ? (
                  <div className="mt-5 flex h-32 flex-col items-center justify-center rounded-xl border border-dashed border-[#2A3942] bg-[#0B141A] px-4 text-center">
                    <CreditCard className="h-6 w-6 text-[#8696A0]" />
                    <p className="mt-2 text-xs font-semibold text-slate-300">No orders placed yet</p>
                    <p className="text-[11px] text-[#8696A0]">Payment breakdown updates automatically with real orders.</p>
                  </div>
                ) : (
                  <div className="mt-4 flex flex-wrap items-center gap-6">
                    <div className="relative h-28 w-28 shrink-0">
                      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" role="img" aria-label="Payment method breakdown chart">
                        <circle
                          cx="50"
                          cy="50"
                          r={radius}
                          fill="none"
                          stroke="#1E2C34"
                          strokeWidth="14"
                        />
                        {segments.map((seg) =>
                          seg.arcLen > 0 ? (
                            <circle
                              key={seg.key}
                              cx="50"
                              cy="50"
                              r={radius}
                              fill="none"
                              stroke={seg.color}
                              strokeWidth="14"
                              strokeDasharray={`${seg.arcLen} ${circumference}`}
                              strokeDashoffset={seg.dashOffset}
                            />
                          ) : null
                        )}
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-lg font-extrabold text-white tabular-nums">{totalMethodOrders}</span>
                        <span className="text-[9px] font-semibold uppercase text-[#8696A0]">Orders</span>
                      </div>
                    </div>

                    <ul className="min-w-[160px] flex-1 space-y-2 text-xs">
                      {segments.map((seg) => (
                        <li key={seg.key} className="flex items-center justify-between gap-3">
                          <span className="inline-flex items-center gap-2 text-slate-200">
                            <span className={`h-2.5 w-2.5 rounded-full ${seg.dotClass}`} />
                            {seg.label}
                          </span>
                          <span className="font-mono font-bold text-white tabular-nums">
                            {seg.pct}% <span className="font-normal text-[#8696A0]">({seg.count})</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-5">
                <h3 className="text-sm font-bold text-white">Quick Actions</h3>
                <p className="text-[11px] text-[#8696A0]">Jump straight to core marketplace operations.</p>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {[
                    { id: 'payments' as AdminTab, label: 'Manage Payments', icon: CreditCard, tint: 'bg-blue-500/15 text-blue-300 border-blue-500/25' },
                    { id: 'delivery' as AdminTab, label: 'Courier Settings', icon: Truck, tint: 'bg-emerald-500/15 text-[#25D366] border-emerald-500/25' },
                    { id: 'promotions' as AdminTab, label: 'Voucher Campaigns', icon: Tag, tint: 'bg-orange-500/15 text-orange-300 border-orange-500/25' },
                    { id: 'finance' as AdminTab, label: 'Finance Report', icon: Coins, tint: 'bg-amber-500/15 text-amber-300 border-amber-500/25' },
                    { id: 'orders' as AdminTab, label: 'Orders Control', icon: Package, tint: 'bg-violet-500/15 text-violet-300 border-violet-500/25' },
                    { id: 'applications' as AdminTab, label: 'Seller Apps', icon: ClipboardCheck, tint: 'bg-rose-500/15 text-rose-300 border-rose-500/25' },
                  ].map((act) => {
                    const Icon = act.icon;
                    return (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => setTab(act.id)}
                        className={`flex flex-col items-center justify-center gap-2 rounded-xl border p-3.5 text-center transition hover:brightness-110 ${act.tint}`}
                      >
                        <Icon className="h-5 w-5" />
                        <span className="text-[11px] font-bold leading-tight text-white">{act.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <h3 className="text-sm font-bold text-white">Live Gateway Credential Readiness</h3>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {data.gateways.map((g) => (
                  <div key={g.id} className="rounded-xl border border-[#2A3942] bg-[#0B141A] p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">{g.label}</span>
                      <span className={`text-[10px] font-bold uppercase ${g.mode === 'api_ready_missing_creds' ? 'text-amber-400' : 'text-[#25D366]'}`}>
                        {g.mode === 'api_ready_missing_creds' ? 'Missing Keys' : g.mode === 'manual_trx_review' ? 'Manual TrxID' : 'Active'}
                      </span>
                    </div>
                    {g.requiredEnvVars.length > 0 && (
                      <p className="mt-1 font-mono text-[10px] text-[#8696A0]">{g.requiredEnvVars.join(', ')}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {tab === 'applications' && (
        <div className="space-y-4">
          {/* Email notification service status + onboarding policy toggles */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-white">
                  <Mail className="h-4 w-4 text-[#25D366]" /> Seller Email Notifications
                </span>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${appsData?.emailService.configured ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-amber-500/15 text-amber-300'}`}>
                  {appsData?.emailService.configured ? `Active (${appsData.emailService.provider})` : 'Not Configured'}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-[#8696A0]">
                {appsData?.emailService.configured
                  ? `Sending automated approval, rejection & info-request emails from ${appsData.emailService.fromAddressMasked || 'configured sender'}.`
                  : 'Set GMAIL_SMTP_USER + GMAIL_SMTP_APP_PASSWORD (or RESEND_API_KEY + RESEND_FROM) on the server to deliver Gmail notifications automatically. Secrets are never exposed to clients.'}
              </p>
            </div>

            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
              <p className="font-bold text-white">Seller Onboarding Policy</p>
              <div className="mt-2 flex flex-wrap gap-3">
                <label className="flex items-center gap-1.5 font-bold text-[#F85606]">
                  <input
                    type="checkbox"
                    checked={draftConfig.sellerRegistrationEnabled !== false}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setDraftConfig({ ...draftConfig, sellerRegistrationEnabled: next });
                      void handleSaveConfig({ sellerRegistrationEnabled: next });
                    }}
                  />
                  Allow New Seller Registrations
                </label>
                <label className="flex items-center gap-1.5 text-[#cbd5e1]">
                  <input
                    type="checkbox"
                    checked={draftConfig.requireVerifiedEmailForSeller !== false}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setDraftConfig({ ...draftConfig, requireVerifiedEmailForSeller: next });
                      void handleSaveConfig({ requireVerifiedEmailForSeller: next });
                    }}
                  />
                  Require Verified Gmail
                </label>
                <label className="flex items-center gap-1.5 text-[#cbd5e1]">
                  <input
                    type="checkbox"
                    checked={draftConfig.requireVipForSeller !== false}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setDraftConfig({ ...draftConfig, requireVipForSeller: next });
                      void handleSaveConfig({ requireVipForSeller: next });
                    }}
                  />
                  Require Active VIP
                </label>
                <label className="flex items-center gap-1.5 text-[#cbd5e1]">
                  <input
                    type="checkbox"
                    checked={draftConfig.allowRejectedSellerResubmit !== false}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setDraftConfig({ ...draftConfig, allowRejectedSellerResubmit: next });
                      void handleSaveConfig({ allowRejectedSellerResubmit: next });
                    }}
                  />
                  Allow Rejected Resubmit
                </label>
              </div>
            </div>
          </div>

          {/* Search & status filter bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-3 text-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8696A0]" />
              <input
                value={appSearch}
                onChange={(e) => {
                  const val = e.target.value;
                  setAppSearch(val);
                  void refreshApplications(val, appStatusFilter);
                }}
                placeholder="Search ID, owner, Gmail, store name, phone..."
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] py-2 pl-8 pr-3 text-xs text-white"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['ALL', 'PENDING', 'INFO_REQUESTED', 'APPROVED', 'REJECTED', 'SUSPENDED'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setAppStatusFilter(st);
                    void refreshApplications(appSearch, st);
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-bold uppercase ${
                    appStatusFilter === st
                      ? 'border-[#25D366] bg-[#25D366]/15 text-[#25D366]'
                      : 'border-[#2A3942] text-[#8696A0]'
                  }`}
                >
                  {st.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
          </div>

          {/* Counts */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-6 text-center text-xs">
            {[
              { label: 'Total', value: appsData?.counts.total ?? 0, tone: 'text-white' },
              { label: 'Pending', value: appsData?.counts.pending ?? 0, tone: 'text-amber-400' },
              { label: 'Info Needed', value: appsData?.counts.infoRequested ?? 0, tone: 'text-sky-400' },
              { label: 'Approved', value: appsData?.counts.approved ?? 0, tone: 'text-[#25D366]' },
              { label: 'Rejected', value: appsData?.counts.rejected ?? 0, tone: 'text-rose-400' },
              { label: 'Suspended', value: appsData?.counts.suspended ?? 0, tone: 'text-orange-400' },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border border-[#2A3942] bg-[#111B21] p-2.5">
                <p className={`text-lg font-extrabold tabular-nums ${s.tone}`}>{s.value}</p>
                <p className="text-[10px] text-[#8696A0]">{s.label}</p>
              </div>
            ))}
          </div>

          {/* Applications List */}
          {!appsData || appsData.applications.length === 0 ? (
            <p className="rounded-2xl border border-[#2A3942] bg-[#111B21] py-10 text-center text-xs text-[#8696A0]">
              No seller applications match this filter.
            </p>
          ) : (
            <div className="space-y-3">
              {appsData.applications.map((app) => {
                const busy = reviewingAppId === app.applicationId;
                return (
                  <div
                    key={app.applicationId}
                    className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        {app.logoUrl ? (
                          <img src={app.logoUrl} alt={app.storeName} className="h-12 w-12 shrink-0 rounded-xl object-cover border border-[#2A3942]" />
                        ) : (
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0B141A] text-[#25D366]">
                            <Store className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-[#25D366]">{app.applicationId}</span>
                            <span className="text-sm font-bold text-white">{app.storeName}</span>
                            <span className="rounded bg-[#202C33] px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                              {app.status.replace(/_/g, ' ')}
                            </span>
                            {app.emailVerifiedAtApply && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-[#25D366]">
                                Gmail Verified
                              </span>
                            )}
                            {app.vipVerifiedAtApply && (
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                                VIP Verified
                              </span>
                            )}
                          </div>
                          <p className="text-[#8696A0]">
                            Owner: <strong className="text-white">{app.ownerName}</strong> • {app.registeredEmail} • Phone: {app.phone}
                          </p>
                          <p className="text-[#8696A0]">
                            Category: <span className="capitalize text-white">{app.storeCategory}</span> • Address: {app.storeAddress}{app.city ? `, ${app.city}` : ''}
                          </p>
                          <p className="text-slate-300">{app.storeDescription}</p>
                        </div>
                      </div>
                      {app.coverUrl && (
                        <img src={app.coverUrl} alt="cover" className="h-14 w-28 shrink-0 rounded-xl object-cover border border-[#2A3942]" />
                      )}
                    </div>

                    {/* Verification documents (safe scheme check) */}
                    {app.verificationDocs && app.verificationDocs.length > 0 && (
                      <div className="rounded-xl border border-[#2A3942] bg-[#0B141A] p-3">
                        <p className="mb-2 text-[10px] font-bold uppercase text-[#8696A0]">
                          Private Verification Documents ({app.verificationDocs.length})
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {app.verificationDocs.map((doc) => {
                            const safe = isSafeVerificationDocUrl(doc.dataOrUrl);
                            return safe ? (
                              <a
                                key={doc.id}
                                href={doc.dataOrUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                download={doc.fileName}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A3942] bg-[#111B21] px-2.5 py-1.5 text-[11px] font-semibold text-[#25D366] hover:border-[#25D366]"
                              >
                                <FileText className="h-3.5 w-3.5" /> {doc.label} ({doc.fileName}) <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span key={doc.id} className="rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-[11px] text-rose-400">
                                Blocked unsafe document link
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Audit History */}
                    {app.auditHistory && app.auditHistory.length > 0 && (
                      <details className="rounded-xl border border-[#2A3942] bg-[#0B141A]/60 px-3 py-2">
                        <summary className="cursor-pointer text-[11px] font-semibold text-[#8696A0]">
                          Audit History ({app.auditHistory.length} event{app.auditHistory.length === 1 ? '' : 's'})
                        </summary>
                        <div className="mt-2 space-y-1">
                          {app.auditHistory.map((h, i) => (
                            <p key={i} className="text-[11px] text-slate-300">
                              <strong className="text-white">{h.statusAfter}</strong> · {h.note} — <span className="text-[#8696A0]">{h.actorEmail} ({new Date(h.atMs).toLocaleString()})</span>
                            </p>
                          ))}
                        </div>
                      </details>
                    )}

                    {/* Admin Note + Review Controls */}
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        value={appNotes[app.applicationId] || ''}
                        onChange={(e) => setAppNotes((prev) => ({ ...prev, [app.applicationId]: e.target.value }))}
                        placeholder="Admin note / rejection reason / requested info..."
                        className="flex-1 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-white"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {app.status !== 'APPROVED' && app.status !== 'REACTIVATED' && app.status !== 'SUSPENDED' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewApp(app.applicationId, app.applicantUid, app.storeName, 'APPROVE')}
                            className="rounded-lg bg-[#25D366] px-2.5 py-1.5 font-bold text-[#0B141A] disabled:opacity-50"
                          >
                            Approve
                          </button>
                        )}
                        {app.status !== 'APPROVED' && app.status !== 'SUSPENDED' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewApp(app.applicationId, app.applicantUid, app.storeName, 'REQUEST_INFO')}
                            className="rounded-lg border border-sky-500/40 px-2.5 py-1.5 font-semibold text-sky-300 disabled:opacity-50"
                          >
                            Request Info
                          </button>
                        )}
                        {app.status !== 'REJECTED' && app.status !== 'APPROVED' && app.status !== 'REACTIVATED' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewApp(app.applicationId, app.applicantUid, app.storeName, 'REJECT')}
                            className="rounded-lg border border-rose-500/40 px-2.5 py-1.5 font-semibold text-rose-300 disabled:opacity-50"
                          >
                            Reject
                          </button>
                        )}
                        {(app.status === 'APPROVED' || app.status === 'REACTIVATED') && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewApp(app.applicationId, app.applicantUid, app.storeName, 'SUSPEND')}
                            className="rounded-lg border border-amber-500/40 px-2.5 py-1.5 font-semibold text-amber-300 disabled:opacity-50"
                          >
                            Suspend
                          </button>
                        )}
                        {app.status === 'SUSPENDED' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewApp(app.applicationId, app.applicantUid, app.storeName, 'REACTIVATE')}
                            className="rounded-lg bg-[#25D366] px-2.5 py-1.5 font-bold text-[#0B141A] disabled:opacity-50"
                          >
                            Reactivate
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'identities' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              { label: 'Buyers', value: identitiesData?.counts.totalBuyers ?? 0, tone: 'text-sky-400' },
              { label: 'Sellers', value: identitiesData?.counts.totalSellers ?? 0, tone: 'text-white' },
              { label: 'Verified Sellers', value: identitiesData?.counts.verifiedSellers ?? 0, tone: 'text-[#25D366]' },
              { label: 'Pending Review', value: identitiesData?.counts.pendingSellers ?? 0, tone: 'text-amber-400' },
              { label: 'Suspended / Off', value: identitiesData?.counts.suspendedOrDeactivated ?? 0, tone: 'text-rose-400' },
            ].map((stat) => (
              <div key={stat.label} className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-3.5 text-center">
                <p className={`text-xl font-extrabold tabular-nums ${stat.tone}`}>{stat.value}</p>
                <p className="text-[11px] text-[#8696A0]">{stat.label}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-[#25D366]/25 bg-[#25D366]/10 px-4 py-2.5 text-[11px] text-emerald-200">
            Admin identity controls only update Marketplace Buyer/Seller status and store verification badges. Personal NEXUS user profiles, passwords, chats, and historical orders/products are never overwritten or deleted.
          </div>

          {!identitiesData || identitiesData.identities.length === 0 ? (
            <p className="rounded-2xl border border-[#2A3942] bg-[#111B21] py-10 text-center text-xs text-[#8696A0]">
              No marketplace buyer or seller identities recorded yet.
            </p>
          ) : (
            <div className="space-y-3">
              {identitiesData.identities.map((row) => {
                const { identity, seller } = row;
                return (
                  <div
                    key={identity.uid}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-white">{row.displayName}</span>
                        <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                          BUYER
                        </span>
                        {identity.isVerifiedSeller && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#25D366]/15 px-2 py-0.5 text-[10px] font-bold text-[#25D366]">
                            <BadgeCheck className="h-3 w-3" /> VERIFIED SELLER
                          </span>
                        )}
                        {seller && (
                          <span className="rounded-md bg-[#202C33] px-2 py-0.5 text-[10px] font-bold uppercase text-slate-200">
                            {seller.status}
                          </span>
                        )}
                      </div>
                      <p className="text-[#8696A0]">
                        UID: <span className="font-mono">{identity.uid}</span>
                        {row.email ? ` • ${row.email}` : ''}
                      </p>
                      <p className="text-[#8696A0] tabular-nums">
                        Buyer: {row.buyerOrdersCount} orders • {row.buyerFollowersCount} followers • {identity.buyerReviewsCount} public reviews
                        {seller ? ` | Store: ${seller.storeName} (${identity.storeProductsCount} active products)` : ''}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        Visibility: BuyerBadge {identity.showBuyerBadge ? 'ON' : 'OFF'} · SellerBadge {identity.showSellerBadge ? 'ON' : 'OFF'} · Store {identity.showStoreOnPublicProfile ? 'ON' : 'OFF'} · Products {identity.showProductsOnPublicProfile ? 'ON' : 'OFF'} · Reviews {identity.showPublicReviews ? 'ON' : 'OFF'}
                      </p>
                    </div>

                    {seller && (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await updateAdminSeller(seller.sellerId, { status: 'approved', verifiedBadge: true });
                            notifyMarketplaceIdentityChanged(seller.ownerUid);
                            onAuditLog?.('marketplace_identity_approve', seller.sellerId, 'Approved & verified seller');
                            flash(`Verified "${seller.storeName}" across profiles and chats.`);
                            void refresh();
                          }}
                          className="rounded-lg bg-[#25D366] px-2.5 py-1.5 font-bold text-[#0B141A]"
                        >
                          Approve / Verify
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateAdminSeller(seller.sellerId, { status: 'rejected', verifiedBadge: false });
                            notifyMarketplaceIdentityChanged(seller.ownerUid);
                            onAuditLog?.('marketplace_identity_reject', seller.sellerId, 'Rejected seller application');
                            flash(`Rejected "${seller.storeName}".`);
                            void refresh();
                          }}
                          className="rounded-lg border border-slate-500/40 px-2.5 py-1.5 font-semibold text-slate-300"
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateAdminSeller(seller.sellerId, { status: 'suspended', verifiedBadge: false });
                            notifyMarketplaceIdentityChanged(seller.ownerUid);
                            onAuditLog?.('marketplace_identity_suspend', seller.sellerId, 'Suspended seller (records preserved)');
                            flash(`Suspended "${seller.storeName}". Products & orders preserved.`);
                            void refresh();
                          }}
                          className="rounded-lg border border-amber-500/40 px-2.5 py-1.5 text-amber-300"
                        >
                          Suspend
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateAdminSeller(seller.sellerId, { status: 'deactivated', verifiedBadge: false });
                            notifyMarketplaceIdentityChanged(seller.ownerUid);
                            onAuditLog?.('marketplace_identity_deactivate', seller.sellerId, 'Deactivated seller (records preserved)');
                            flash(`Deactivated "${seller.storeName}". Historical records preserved.`);
                            void refresh();
                          }}
                          className="rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-rose-300"
                        >
                          Deactivate
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'sellers' && (
        <div className="space-y-4">
          {/* Global Seller Contact Policy Controls */}
          <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">Seller Contact Policy</h3>
                <p className="text-[11px] text-[#8696A0]">
                  Choose which buyer-facing contact buttons are allowed platform-wide and whether unverified details are hidden.
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await updateAdminMarketplaceConfig({
                      allowedSellerContactMethods: data.config.allowedSellerContactMethods || ['email', 'whatsapp', 'messenger', 'phone', 'nexus_chat'],
                      hideUnverifiedSellerContacts: Boolean(data.config.hideUnverifiedSellerContacts),
                    });
                    flash('Global seller contact policy saved.');
                    void refresh();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Unable to save contact policy.');
                  }
                }}
                className="rounded-xl bg-[#25D366] px-3.5 py-2 font-bold text-[#0B141A]"
              >
                Save Policy
              </button>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {(
                [
                  { id: 'email', label: 'Email' },
                  { id: 'whatsapp', label: 'WhatsApp' },
                  { id: 'messenger', label: 'Facebook Messenger' },
                  { id: 'phone', label: 'Phone Call' },
                  { id: 'nexus_chat', label: 'NEXUS Chat' },
                ] as Array<{ id: MarketplaceContactMethodId; label: string }>
              ).map((m) => {
                const current = data.config.allowedSellerContactMethods || ['email', 'whatsapp', 'messenger', 'phone', 'nexus_chat'];
                const checked = current.includes(m.id);
                return (
                  <label key={m.id} className="inline-flex cursor-pointer items-center gap-1.5 text-slate-200">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked ? current.filter((x) => x !== m.id) : [...current, m.id];
                        setData((prev) =>
                          prev
                            ? { ...prev, config: { ...prev.config, allowedSellerContactMethods: next } }
                            : prev
                        );
                      }}
                      className="h-3.5 w-3.5 accent-[#25D366]"
                    />
                    {m.label}
                  </label>
                );
              })}
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-amber-200">
              <input
                type="checkbox"
                checked={Boolean(data.config.hideUnverifiedSellerContacts)}
                onChange={(e) => {
                  const val = e.target.checked;
                  setData((prev) =>
                    prev ? { ...prev, config: { ...prev.config, hideUnverifiedSellerContacts: val } } : prev
                  );
                }}
                className="h-3.5 w-3.5 accent-amber-500"
              />
              Hide unverified seller contact info from product pages until verified
            </label>
          </div>

          {data.sellers.length === 0 ? (
            <p className="rounded-2xl border border-[#2A3942] bg-[#111B21] py-10 text-center text-xs text-[#8696A0]">No seller applications yet.</p>
          ) : (
            data.sellers.map((s) => {
              const ci = s.contactInfo;
              const busyContact = contactActionBusyId === s.sellerId;
              return (
                <div key={s.sellerId} className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-white">{s.storeName}</span>
                        {s.verifiedBadge && <BadgeCheck className="h-4 w-4 text-[#25D366]" />}
                        <span className="rounded bg-[#202C33] px-2 py-0.5 text-[10px] font-bold uppercase">{s.status}</span>
                        {ci && (
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              ci.verificationStatus === 'verified'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : ci.verificationStatus === 'rejected'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            Contact: {ci.verificationStatus}
                          </span>
                        )}
                      </div>
                      <p className="text-[#8696A0]">{s.ownerEmail} • VIP: {s.vipActiveCached ? 'Active' : 'Expired'} • Wallet: ৳{s.walletBalanceBdt}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={async () => { await updateAdminSeller(s.sellerId, { status: 'approved', verifiedBadge: true }); notifyMarketplaceIdentityChanged(s.ownerUid); flash('Seller approved & verified.'); void refresh(); }} className="rounded-lg bg-[#25D366] px-2.5 py-1.5 font-bold text-[#0B141A]">Approve</button>
                      <button type="button" onClick={async () => { await updateAdminSeller(s.sellerId, { isOfficialStore: !s.isOfficialStore, isFeatured: !s.isFeatured }); notifyMarketplaceIdentityChanged(s.ownerUid); flash('Store badge toggled.'); void refresh(); }} className="rounded-lg border border-[#2A3942] px-2.5 py-1.5 font-semibold">{s.isOfficialStore ? 'Remove Official' : 'Mark Official'}</button>
                      <button type="button" onClick={async () => { await updateAdminSeller(s.sellerId, { status: 'vip_grace' }); notifyMarketplaceIdentityChanged(s.ownerUid); flash('Set VIP grace period.'); void refresh(); }} className="rounded-lg border border-amber-500/40 px-2.5 py-1.5 text-amber-300">VIP Grace</button>
                      <button type="button" onClick={async () => { await updateAdminSeller(s.sellerId, { status: 'suspended', verifiedBadge: false }); notifyMarketplaceIdentityChanged(s.ownerUid); flash('Seller suspended. Historical records preserved.'); void refresh(); }} className="rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-rose-300">Suspend</button>
                      <button type="button" onClick={async () => { await updateAdminSeller(s.sellerId, { status: 'deactivated', verifiedBadge: false }); notifyMarketplaceIdentityChanged(s.ownerUid); flash('Seller deactivated. Historical records preserved.'); void refresh(); }} className="rounded-lg border border-slate-500/40 px-2.5 py-1.5 text-slate-300">Deactivate</button>
                    </div>
                  </div>

                  {/* Seller Contact Details & Admin Moderation */}
                  <div className="space-y-2 rounded-xl border border-[#202C33] bg-[#0B141A] p-3">
                    {!ci ? (
                      <p className="text-[11px] text-amber-300/90">Seller has not submitted mandatory contact details yet.</p>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 gap-x-4 gap-y-1 text-[11px] text-slate-300 sm:grid-cols-2 lg:grid-cols-3">
                          <span><strong className="text-[#8696A0]">Seller:</strong> {ci.sellerName}</span>
                          <span><strong className="text-[#8696A0]">Email:</strong> {ci.businessEmail} {ci.businessEmailVerified ? '✓' : '(unverified)'}</span>
                          <span><strong className="text-[#8696A0]">WhatsApp:</strong> {ci.whatsappNumber || '—'}</span>
                          <span><strong className="text-[#8696A0]">Messenger:</strong> {ci.messengerLink || '—'}</span>
                          <span><strong className="text-[#8696A0]">Phone:</strong> {ci.businessPhone || '—'}</span>
                          <span><strong className="text-[#8696A0]">Address:</strong> {ci.storeAddress || '—'}</span>
                        </div>
                        {ci.adminRejectedReason && (
                          <p className="text-[11px] text-rose-300">Rejection reason: {ci.adminRejectedReason}</p>
                        )}
                        {(ci.changeHistory?.length || 0) > 0 && (
                          <p className="text-[10px] text-[#8696A0]">
                            Recent history: {ci.changeHistory!.slice(0, 2).map((h) => `${h.summary} (${new Date(h.changedAtMs).toLocaleDateString()})`).join(' • ')}
                          </p>
                        )}
                      </>
                    )}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        disabled={busyContact || !ci}
                        onClick={async () => {
                          setContactActionBusyId(s.sellerId);
                          try {
                            await adminUpdateSellerContact(s.sellerId, { action: 'verify' });
                            flash(`Verified contact info for ${s.storeName}.`);
                            void refresh();
                          } catch (e) {
                            setErr(e instanceof Error ? e.message : 'Contact verification failed.');
                          } finally {
                            setContactActionBusyId(null);
                          }
                        }}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-40"
                      >
                        Verify Contact
                      </button>
                      <button
                        type="button"
                        disabled={busyContact || !ci}
                        onClick={() => {
                          setContactRejectReason('');
                          setContactRejectTarget({ sellerId: s.sellerId, storeName: s.storeName });
                        }}
                        className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-300 disabled:opacity-40"
                      >
                        Reject Contact
                      </button>
                      <button
                        type="button"
                        disabled={busyContact || !ci}
                        onClick={async () => {
                          setContactActionBusyId(s.sellerId);
                          try {
                            await adminUpdateSellerContact(s.sellerId, { action: 'hide_unverified' });
                            flash(`Public contact hidden for ${s.storeName}.`);
                            void refresh();
                          } catch (e) {
                            setErr(e instanceof Error ? e.message : 'Action failed.');
                          } finally {
                            setContactActionBusyId(null);
                          }
                        }}
                        className="rounded-lg border border-amber-500/40 px-2.5 py-1 text-[11px] font-semibold text-amber-300 disabled:opacity-40"
                      >
                        Hide Public
                      </button>
                      <button
                        type="button"
                        disabled={busyContact}
                        onClick={async () => {
                          setContactActionBusyId(s.sellerId);
                          try {
                            await adminUpdateSellerContact(s.sellerId, { action: 'suspend', reason: 'Suspended by Admin contact review' });
                            flash(`Suspended ${s.storeName} & hid contact info.`);
                            void refresh();
                          } catch (e) {
                            setErr(e instanceof Error ? e.message : 'Action failed.');
                          } finally {
                            setContactActionBusyId(null);
                          }
                        }}
                        className="rounded-lg border border-rose-600/50 bg-rose-950/30 px-2.5 py-1 text-[11px] font-semibold text-rose-200 disabled:opacity-40"
                      >
                        Suspend (Contact)
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {contactRejectTarget && (
            <div className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto ios-scroll bg-black/70 p-4 backdrop-blur-sm">
              <div className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto ios-scroll rounded-2xl border border-[#2A3942] bg-[#111B21] p-5 text-xs text-white">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold">Reject Contact Info — {contactRejectTarget.storeName}</h4>
                  <button type="button" onClick={() => setContactRejectTarget(null)} className="text-[#8696A0]">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={contactRejectReason}
                  onChange={(e) => setContactRejectReason(e.target.value)}
                  placeholder="Reason for rejection (shown to seller)..."
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] p-3 text-white outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setContactRejectTarget(null)} className="rounded-xl border border-[#2A3942] px-3 py-1.5 text-[#8696A0]">Cancel</button>
                  <button
                    type="button"
                    disabled={contactActionBusyId === contactRejectTarget.sellerId || contactRejectReason.trim().length < 3}
                    onClick={async () => {
                      const target = contactRejectTarget;
                      setContactActionBusyId(target.sellerId);
                      try {
                        await adminUpdateSellerContact(target.sellerId, { action: 'reject', reason: contactRejectReason.trim() });
                        setContactRejectTarget(null);
                        flash(`Rejected contact info for ${target.storeName}.`);
                        void refresh();
                      } catch (e) {
                        setErr(e instanceof Error ? e.message : 'Reject failed.');
                      } finally {
                        setContactActionBusyId(null);
                      }
                    }}
                    className="rounded-xl bg-rose-600 px-4 py-1.5 font-bold text-white disabled:opacity-50"
                  >
                    Confirm Reject
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'products' && (
        <div className="space-y-3">
          {data.products.length === 0 ? (
            <p className="rounded-2xl border border-[#2A3942] bg-[#111B21] py-10 text-center text-xs text-[#8696A0]">No products submitted yet.</p>
          ) : (
            data.products.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
                <div className="flex items-center gap-3 min-w-0">
                  {p.images[0] ? (
                    <img src={p.images[0]} alt={p.name} referrerPolicy="no-referrer" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0B141A] text-[#8696A0]">
                      <Package className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-bold text-white">{p.name}</p>
                    <p className="text-[#8696A0] tabular-nums">
                      {p.sellerStoreName} • ৳{p.sellingPriceBdt} (Orig ৳{p.originalPriceBdt}, -{p.discountPercent}%) • Stock {p.stockQty} • {p.images.length} photo{p.images.length === 1 ? '' : 's'} • <strong className="uppercase">{p.status}</strong>
                    </p>
                    {p.suspiciousPriceFlag && <p className="text-amber-400">Flag: {p.suspiciousPriceReason}</p>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditProduct(p)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2A3942] bg-[#0B141A] px-2.5 py-1.5 font-semibold text-white hover:border-[#F85606]"
                  >
                    <Pencil className="h-3 w-3" /> Edit / Images
                  </button>
                  <button type="button" onClick={async () => { await updateAdminProduct(p.id, { status: 'active', suspiciousPriceFlag: false }); flash('Product approved.'); void refresh(); onCatalogChanged?.(); }} className="rounded-lg bg-[#25D366] px-2.5 py-1.5 font-bold text-[#0B141A]">Approve</button>
                  <button type="button" onClick={async () => { await updateAdminProduct(p.id, { isFlashSale: !p.isFlashSale }); flash('Flash Sale toggled.'); void refresh(); onCatalogChanged?.(); }} className="rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-rose-300">{p.isFlashSale ? 'Unflag Flash' : 'Flash Sale'}</button>
                  <button type="button" onClick={async () => { await updateAdminProduct(p.id, { status: 'suspended' }); flash('Product suspended.'); void refresh(); onCatalogChanged?.(); }} className="rounded-lg border border-amber-500/40 px-2.5 py-1.5 text-amber-300">Suspend</button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {editingProduct && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto ios-scroll bg-black/70 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-2xl overflow-y-auto ios-scroll space-y-3 rounded-3xl border border-[#2A3942] bg-[#111B21] p-5 text-xs text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#202C33] pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-white">Edit Product &amp; Multi-Image Gallery</h3>
                <p className="text-[11px] text-[#8696A0]">Seller: {editingProduct.sellerStoreName} • ID: {editingProduct.id}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="rounded-lg p-1 text-[#8696A0] hover:bg-[#202C33] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Product Name *</span>
                <input value={epName} onChange={(e) => setEpName(e.target.value)} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-white" />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Brand</span>
                <input value={epBrand} onChange={(e) => setEpBrand(e.target.value)} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-white" />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Category</span>
                <select value={epCategoryId} onChange={(e) => setEpCategoryId(e.target.value)} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-white">
                  {data.config.categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Status</span>
                <select value={epStatus} onChange={(e) => setEpStatus(e.target.value as MarketplaceProduct['status'])} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-white">
                  <option value="active">Active</option>
                  <option value="pending_approval">Pending Approval</option>
                  <option value="out_of_stock">Out of Stock</option>
                  <option value="suspended">Suspended</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Original Price (BDT)</span>
                <input type="number" min="0" value={epOrig} onChange={(e) => setEpOrig(e.target.value)} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-white" />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Selling Price (BDT) *</span>
                <input type="number" min="1" value={epSell} onChange={(e) => setEpSell(e.target.value)} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-white" />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Stock Quantity</span>
                <input type="number" min="0" value={epStock} onChange={(e) => setEpStock(e.target.value)} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-white" />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-[#8696A0]">Admin Commission Override</span>
                <div className="flex gap-1.5">
                  <select
                    value={epCommMode}
                    onChange={(e) => setEpCommMode(e.target.value as 'inherit' | MarketplaceCommissionType)}
                    className="flex-1 rounded-xl border border-[#2A3942] bg-[#0B141A] px-2.5 py-2 text-xs text-white"
                  >
                    <option value="inherit">Inherit Seller / Category / Global</option>
                    <option value="percent">Custom %</option>
                    <option value="fixed_bdt">Custom Fixed ৳/unit</option>
                  </select>
                  {epCommMode !== 'inherit' && (
                    <input
                      type="number"
                      min="0"
                      max={epCommMode === 'percent' ? 60 : 50000}
                      value={epCommVal}
                      onChange={(e) => setEpCommVal(e.target.value)}
                      placeholder={epCommMode === 'percent' ? '%' : '৳'}
                      className="w-24 rounded-xl border border-[#2A3942] bg-[#0B141A] px-2.5 py-2 text-xs text-white tabular-nums"
                    />
                  )}
                </div>
              </label>
            </div>

            <ProductImageManager
              images={epImages}
              onChange={setEpImages}
              onToast={(m) => flash(m)}
            />

            <div className="flex justify-end gap-2 border-t border-[#202C33] pt-3">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="rounded-xl border border-[#2A3942] px-4 py-2 text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingEp}
                onClick={() => void handleSaveAdminProduct()}
                className="rounded-xl bg-[#25D366] px-5 py-2 text-xs font-bold text-[#0B141A] disabled:opacity-50"
              >
                {savingEp ? 'Saving...' : 'Save Product'}
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'finance' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
            <div>
              <h3 className="text-base font-extrabold text-white">Marketplace Financial Overview</h3>
              <p className="text-xs text-[#8696A0]">
                Centralized sales, commissions, seller earnings, pending payments, and refund reporting. Sellers manage their own daily orders independently.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await fetchAdminFinancials();
                  if (res.financials) setFinancials(res.financials);
                  flash('Financial report refreshed.');
                } catch {
                  setErr('Failed to refresh financial report.');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs font-bold text-white hover:border-[#25D366]"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh Report
            </button>
          </div>

          {!financials ? (
            <p className="rounded-2xl border border-[#2A3942] bg-[#111B21] py-10 text-center text-xs text-[#8696A0]">
              Financial data is loading or unavailable.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  { label: 'Total Sales (GMV)', value: `৳${financials.totalSalesGmv.toLocaleString()}`, accent: 'text-white' },
                  { label: 'Completed Value', value: `৳${financials.completedOrderValue.toLocaleString()}`, accent: 'text-[#25D366]' },
                  { label: 'Platform Commission', value: `৳${financials.totalCommission.toLocaleString()}`, accent: 'text-[#F85606]' },
                  { label: 'Seller Earnings', value: `৳${financials.sellerEarningsTotal.toLocaleString()}`, accent: 'text-sky-400' },
                  { label: 'Pending Payments', value: `৳${financials.pendingPaymentsTotal.toLocaleString()}`, accent: 'text-amber-400' },
                  { label: 'Refunded Amount', value: `৳${financials.refundedAmount.toLocaleString()}`, accent: 'text-rose-400' },
                ].map((kpi) => (
                  <div key={kpi.label} className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-3.5">
                    <p className="text-[11px] text-[#8696A0]">{kpi.label}</p>
                    <p className={`mt-1 text-lg font-black tabular-nums ${kpi.accent}`}>{kpi.value}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                <div className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-[#8696A0]">Total Orders</span>
                  <strong className="text-white tabular-nums">{financials.totalOrdersCount}</strong>
                </div>
                <div className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-[#8696A0]">Completed</span>
                  <strong className="text-[#25D366] tabular-nums">{financials.completedOrdersCount}</strong>
                </div>
                <div className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-[#8696A0]">Pending</span>
                  <strong className="text-amber-400 tabular-nums">{financials.pendingOrdersCount}</strong>
                </div>
                <div className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-[#8696A0]">Pending Refunds</span>
                  <strong className="text-rose-400 tabular-nums">৳{financials.pendingRefundsTotal.toLocaleString()}</strong>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
                  <h4 className="mb-3 text-sm font-extrabold text-white">Seller-Wise Revenue</h4>
                  {financials.sellerBreakdown.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#8696A0]">No seller revenue recorded yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#2A3942] text-[#8696A0]">
                            <th className="pb-2 pr-3 font-semibold">Store</th>
                            <th className="pb-2 px-2 text-right font-semibold">Orders</th>
                            <th className="pb-2 px-2 text-right font-semibold">Sales</th>
                            <th className="pb-2 px-2 text-right font-semibold">Comm.</th>
                            <th className="pb-2 pl-2 text-right font-semibold">Net Earnings</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#202C33]">
                          {financials.sellerBreakdown.map((s) => (
                            <tr key={s.sellerId}>
                              <td className="py-2 pr-3 font-semibold text-white">{s.storeName}</td>
                              <td className="py-2 px-2 text-right text-[#8696A0] tabular-nums">{s.ordersCount}</td>
                              <td className="py-2 px-2 text-right text-white tabular-nums">৳{s.totalSales.toLocaleString()}</td>
                              <td className="py-2 px-2 text-right text-[#F85606] tabular-nums">৳{s.commission.toLocaleString()}</td>
                              <td className="py-2 pl-2 text-right font-bold text-[#25D366] tabular-nums">৳{s.earnings.toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
                  <h4 className="mb-3 text-sm font-extrabold text-white">Date-Wise Financial Report</h4>
                  {financials.dailyReport.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#8696A0]">No daily transactions recorded yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#2A3942] text-[#8696A0]">
                            <th className="pb-2 pr-3 font-semibold">Date</th>
                            <th className="pb-2 px-2 text-right font-semibold">Orders</th>
                            <th className="pb-2 px-2 text-right font-semibold">GMV</th>
                            <th className="pb-2 px-2 text-right font-semibold">Comm.</th>
                            <th className="pb-2 pl-2 text-right font-semibold">Seller Net</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#202C33]">
                          {financials.dailyReport.map((d) => (
                            <tr key={d.date}>
                              <td className="py-2 pr-3 font-mono text-white">{d.date}</td>
                              <td className="py-2 px-2 text-right text-[#8696A0] tabular-nums">{d.ordersCount}</td>
                              <td className="py-2 px-2 text-right text-white tabular-nums">৳{d.gmv.toLocaleString()}</td>
                              <td className="py-2 px-2 text-right text-[#F85606] tabular-nums">৳{d.commission.toLocaleString()}</td>
                              <td className="py-2 pl-2 text-right font-bold text-[#25D366] tabular-nums">৳{d.sellerEarnings.toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'orders' && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
            <strong>Monitoring View:</strong> Individual sellers manage their own daily order acceptance, packing, and shipping independently. Use this view to oversee marketplace finances, commissions, courier assignments, and disputes.
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-3 text-xs">
            <div className="relative min-w-[200px] flex-1">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8696A0]" />
              <input
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter') {
                    const oc = await fetchAdminOrderControl({ q: orderSearch.trim() || undefined });
                    setOrderControl(oc);
                  }
                }}
                placeholder="Search Order ID, Buyer, Seller, TrxID, Tracking #..."
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] py-2 pl-9 pr-3 text-xs text-white"
              />
            </div>
            <button
              type="button"
              onClick={async () => {
                const oc = await fetchAdminOrderControl({ q: orderSearch.trim() || undefined });
                setOrderControl(oc);
              }}
              className="rounded-xl bg-[#25D366] px-3 py-2 font-bold text-[#0B141A]"
            >
              Search
            </button>
            <button
              type="button"
              onClick={() => setOrderViewMode(orderViewMode === 'parent' ? 'sub' : 'parent')}
              className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 font-semibold text-white"
            >
              View: {orderViewMode === 'parent' ? 'Parent Orders' : 'Seller Sub-orders'}
            </button>
          </div>

          {orderViewMode === 'parent' ? (
            (orderControl?.orders || data.orders).length === 0 ? (
              <p className="rounded-2xl border border-[#2A3942] bg-[#111B21] py-10 text-center text-xs text-[#8696A0]">No matching orders found.</p>
            ) : (
              (orderControl?.orders || data.orders).map((o) => (
                <div key={o.orderId} className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold text-white">{o.orderId} • {o.buyerName} ({o.buyerEmail})</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#25D366] tabular-nums">৳{o.grandTotalBdt} ({o.paymentMethod} • {o.paymentStatus})</span>
                      <button
                        type="button"
                        onClick={() => setTrackerTarget({ orderId: o.orderId })}
                        className="rounded-lg border border-[#25D366]/40 px-2 py-1 text-[10px] font-bold text-[#25D366]"
                      >
                        Track
                      </button>
                      <button
                        type="button"
                        onClick={() => setInvoiceTarget({ orderId: o.orderId })}
                        className="rounded-lg border border-[#2A3942] px-2 py-1 text-[10px] font-bold text-white"
                      >
                        Invoice
                      </button>
                    </div>
                  </div>
                  {o.fulfillmentGroups.map((g) => (
                    <div key={g.groupId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0B141A] p-3">
                      <span>
                        {g.groupId} • {g.sellerStoreName} • <strong className="uppercase text-[#25D366]">{g.status.replace(/_/g, ' ')}</strong> • Comm: ৳{g.commissionTotalBdt}
                        {g.trackingNumber ? ` • #${g.trackingNumber}` : ''}
                        {g.liveLocationSharingActive ? ' • LIVE GPS' : ''}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {data.deliveryPartners.filter((dp) => dp.status === 'approved').length > 0 && (
                          <select
                            value={g.assignedDeliveryPartnerId || ''}
                            onChange={async (e) => {
                              if (!e.target.value) return;
                              await assignAdminDeliveryPartner(g.groupId, e.target.value);
                              flash('Delivery partner assigned.');
                              void refresh();
                            }}
                            className="rounded-lg border border-[#2A3942] bg-[#111B21] px-2 py-1 text-[11px]"
                          >
                            <option value="">Assign Partner...</option>
                            {data.deliveryPartners.filter((dp) => dp.status === 'approved').map((dp) => (
                              <option key={dp.partnerId} value={dp.partnerId}>{dp.name}</option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setManualAssignTarget({
                              groupId: g.groupId,
                              orderId: o.orderId,
                              storeName: g.sellerStoreName,
                            });
                            setMaName(g.assignedDeliveryPartnerName || '');
                            setMaPhone(g.assignedDeliveryPartnerPhone || '');
                            setMaCourier(g.courierName || 'Pathao Courier');
                            setMaTracking(g.trackingNumber || '');
                            setMaAssignId(g.deliveryAssignmentId || '');
                            setMaExpectedDate(
                              g.estimatedDeliveryMs
                                ? new Date(g.estimatedDeliveryMs).toISOString().slice(0, 10)
                                : ''
                            );
                            setMaNotes(g.deliveryAssignmentNotes || '');
                            setMaOutNow(g.status === 'out_for_delivery');
                          }}
                          className="rounded-lg border border-[#F85606]/50 bg-[#F85606]/10 px-2.5 py-1 text-[10px] font-bold text-[#F85606] hover:bg-[#F85606]/20"
                        >
                          Courier Form
                        </button>
                      </div>
                      {(g.assignedByEmail || g.deliveryAssignmentId) && (
                        <p className="w-full text-[10px] text-[#8696A0]">
                          {g.deliveryAssignmentId ? `Assignment: ${g.deliveryAssignmentId}` : ''}
                          {g.assignedDeliveryPartnerName ? ` · Rider: ${g.assignedDeliveryPartnerName}` : ''}
                          {g.assignedByEmail ? ` · Assigned by ${g.assignedByEmail}` : ''}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ))
            )
          ) : (
            (orderControl?.subOrders || []).map((g) => (
              <div key={g.groupId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
                <div>
                  <p className="font-mono font-bold text-white">{g.groupId} · {g.sellerStoreName}</p>
                  <p className="text-[#8696A0]">Order {g.orderId} · {g.buyerName} · {g.shippingDivision} · {g.courierName || 'Courier TBD'} {g.trackingNumber ? `(#${g.trackingNumber})` : ''}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="uppercase font-bold text-[#25D366]">{g.status.replace(/_/g, ' ')}</span>
                  <button type="button" onClick={() => setTrackerTarget({ orderId: g.orderId, groupId: g.groupId })} className="rounded-lg border border-[#25D366]/40 px-2.5 py-1 text-[10px] font-bold text-[#25D366]">Track</button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'tracking' && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4"><p className="text-[#8696A0]">Active Shipments</p><p className="mt-1 text-xl font-black text-white tabular-nums">{orderControl?.analytics.activeShipments || 0}</p></div>
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4"><p className="text-[#8696A0]">Live GPS Active</p><p className="mt-1 text-xl font-black text-[#25D366] tabular-nums">{orderControl?.analytics.liveGpsActiveCount || 0}</p></div>
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4"><p className="text-[#8696A0]">Delayed Orders</p><p className="mt-1 text-xl font-black text-amber-400 tabular-nums">{orderControl?.analytics.delayedCount || 0}</p></div>
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4"><p className="text-[#8696A0]">Failed Deliveries</p><p className="mt-1 text-xl font-black text-rose-400 tabular-nums">{orderControl?.analytics.failedCount || 0}</p></div>
          </div>

          <CourierSettingsCard />

          <div className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
            <h3 className="text-sm font-bold text-white">Active Deliveries</h3>
            {(orderControl?.activeDeliveries || []).length === 0 ? (
              <p className="text-[#8696A0]">No active shipments right now.</p>
            ) : (
              orderControl?.activeDeliveries.map((g) => (
                <div key={g.groupId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0B141A] p-3">
                  <div>
                    <p className="font-mono font-bold text-white">{g.groupId} · {g.sellerStoreName}</p>
                    <p className="text-[#8696A0]">
                      Partner: {g.assignedDeliveryPartnerName || 'Unassigned'} · Last Location: {g.latestLocationName || 'No scan yet'}
                      {typeof g.latestLat === 'number' && typeof g.latestLng === 'number' && ` (${g.latestLat.toFixed(4)}, ${g.latestLng.toFixed(4)})`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {g.liveLocationSharingActive && <span className="rounded bg-[#25D366]/15 px-2 py-0.5 text-[10px] font-bold text-[#25D366]">LIVE GPS</span>}
                    <button type="button" onClick={() => setTrackerTarget({ orderId: g.orderId, groupId: g.groupId })} className="rounded-lg border border-[#25D366]/40 px-2.5 py-1 text-[10px] font-bold text-[#25D366]">Inspect</button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'returns' && (
        <AdminReturnsControlPanel
          sellers={data.sellers}
          onFlash={flash}
          onError={(msg) => setErr(msg)}
          onParentRefresh={() => void refresh()}
        />
      )}

      {tab === 'settlements' && (
        <div className="space-y-4 text-xs">
          <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
            <h3 className="text-sm font-bold text-white">Issue Seller Payout Settlement</h3>
            <div className="grid gap-2 sm:grid-cols-4">
              <select
                value={settleSellerId}
                onChange={(e) => setSettleSellerId(e.target.value)}
                className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
              >
                <option value="">Select Seller...</option>
                {data.sellers.map((s) => (
                  <option key={s.sellerId} value={s.sellerId}>
                    {s.storeName} (Avail: ৳{s.walletBalanceBdt})
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={settleAmount}
                onChange={(e) => setSettleAmount(e.target.value)}
                placeholder="Amount (BDT)"
                className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
              />
              <select
                value={settleMethod}
                onChange={(e) => setSettleMethod(e.target.value as typeof settleMethod)}
                className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
              >
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="rocket">Rocket</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="manual">Manual</option>
              </select>
              <input
                value={settleNote}
                onChange={(e) => setSettleNote(e.target.value)}
                placeholder="Reference / Tx note"
                className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
              />
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await createAdminSettlement({
                    sellerId: settleSellerId,
                    amountBdt: Number(settleAmount),
                    method: settleMethod,
                    referenceNote: settleNote,
                  });
                  flash('Seller settlement paid and recorded in immutable ledger.');
                  setSettleAmount('');
                  setSettleNote('');
                  void refresh();
                } catch (e) {
                  setErr(e instanceof Error ? e.message : 'Settlement failed.');
                }
              }}
              className="rounded-xl bg-[#25D366] px-4 py-2 font-bold text-[#0B141A]"
            >
              Record Payout Settlement
            </button>
          </div>
          <div className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
            <h3 className="text-sm font-bold text-white">Settlement History (Total Paid: ৳{orderControl?.analytics.totalSettledBdt || 0})</h3>
            {(orderControl?.settlements || []).length === 0 ? (
              <p className="text-[#8696A0]">No payouts recorded yet.</p>
            ) : (
              orderControl?.settlements.map((st) => (
                <div key={st.settlementId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0B141A] p-3">
                  <span>{st.settlementId} · <strong>{st.sellerStoreName}</strong> · {st.method} · {st.referenceNote}</span>
                  <span className="font-mono font-bold text-[#25D366] tabular-nums">৳{st.amountBdt}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <div className="space-y-5">
          <PaymentProAdminCenter />
          {/* Config panel */}
          <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-5 text-xs">
            <h3 className="text-sm font-bold text-white">Payment Methods, Merchant Numbers & COD Policy</h3>
            <div className="flex flex-wrap gap-2">
              {ALL_METHODS.map((m) => {
                const on = draftConfig.enabledPaymentMethods.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      const next = on
                        ? draftConfig.enabledPaymentMethods.filter((x) => x !== m.id)
                        : [...draftConfig.enabledPaymentMethods, m.id];
                      setDraftConfig({ ...draftConfig, enabledPaymentMethods: next });
                    }}
                    className={`rounded-xl border px-3 py-1.5 font-semibold ${on ? 'border-[#25D366] bg-[#25D366]/15 text-[#25D366]' : 'border-[#2A3942] text-[#8696A0]'}`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input value={draftConfig.bkashMerchantNumber} onChange={(e) => setDraftConfig({ ...draftConfig, bkashMerchantNumber: e.target.value })} placeholder="bKash Merchant/Personal Number" className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              <input value={draftConfig.nagadMerchantNumber} onChange={(e) => setDraftConfig({ ...draftConfig, nagadMerchantNumber: e.target.value })} placeholder="Nagad Merchant/Personal Number" className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              <input value={draftConfig.rocketMerchantNumber || ''} onChange={(e) => setDraftConfig({ ...draftConfig, rocketMerchantNumber: e.target.value })} placeholder="Rocket Merchant Number" className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              <input value={draftConfig.bankMerchantDetails || ''} onChange={(e) => setDraftConfig({ ...draftConfig, bankMerchantDetails: e.target.value })} placeholder="Bank Transfer Account & Routing Details" className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              <input type="number" value={draftConfig.codMinOrderBdt} onChange={(e) => setDraftConfig({ ...draftConfig, codMinOrderBdt: Number(e.target.value) })} placeholder="COD Min Order BDT" className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              <input type="number" value={draftConfig.codMaxOrderBdt} onChange={(e) => setDraftConfig({ ...draftConfig, codMaxOrderBdt: Number(e.target.value) })} placeholder="COD Max Order BDT" className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              <input type="number" value={draftConfig.exchangeRateUsdToBdt} onChange={(e) => setDraftConfig({ ...draftConfig, exchangeRateUsdToBdt: Number(e.target.value) })} placeholder="USD→BDT Rate" className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              <label className="flex items-center gap-2 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2">
                <input type="checkbox" checked={draftConfig.codEnabled} onChange={(e) => setDraftConfig({ ...draftConfig, codEnabled: e.target.checked })} />
                <span>Enable Cash on Delivery (COD)</span>
              </label>
            </div>
            <button type="button" onClick={() => void handleSaveConfig()} className="rounded-xl bg-[#25D366] px-5 py-2.5 font-bold text-[#0B141A]">Save Real-Money Payment &amp; COD Settings</button>
          </div>

          {/* Pending Payment Verifications */}
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-white">Transaction Verification Queue ({data.payments.length})</h3>
            {data.payments.map((p) => (
              <div key={p.paymentId} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
                <div>
                  <p className="font-bold text-white">{p.providerLabel} • {p.orderId} • ৳{p.amountBdt}</p>
                  <p className="font-mono text-[#8696A0]">TrxID: {p.externalTxId || p.bankTxId || 'N/A'} • Sender: {p.senderAccount || p.buyerName} • Status: {p.status}</p>
                </div>
                {p.status === 'awaiting_verification' && (
                  <div className="flex gap-2">
                    <button type="button" onClick={async () => { await verifyAdminPayment(p.paymentId, true); flash('Payment approved!'); void refresh(); }} className="inline-flex items-center gap-1 rounded-lg bg-[#25D366] px-3 py-1.5 font-bold text-[#0B141A]"><CheckCircle2 className="h-3.5 w-3.5" /> Approve</button>
                    <button type="button" onClick={async () => { await verifyAdminPayment(p.paymentId, false, 'TrxID mismatch'); flash('Payment rejected.'); void refresh(); }} className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white"><XCircle className="h-3.5 w-3.5" /> Reject</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'commission' && (
        <div className="space-y-4 text-xs">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[
              { label: 'Total Revenue', val: commOverview?.summary.totalMarketplaceRevenueBdt ?? 0, tone: 'text-white' },
              { label: 'Total Commission', val: commOverview?.summary.totalAdminCommissionBdt ?? 0, tone: 'text-[#25D366]' },
              { label: "Today's Comm.", val: commOverview?.summary.todayCommissionBdt ?? 0, tone: 'text-emerald-300' },
              { label: 'Monthly Comm.', val: commOverview?.summary.monthlyCommissionBdt ?? 0, tone: 'text-sky-300' },
              { label: 'Pending Comm.', val: commOverview?.summary.pendingCommissionBdt ?? 0, tone: 'text-amber-300' },
              { label: 'Settled Comm.', val: commOverview?.summary.settledCommissionBdt ?? 0, tone: 'text-[#25D366]' },
              { label: 'Refunded / Rev.', val: commOverview?.summary.refundedCommissionBdt ?? 0, tone: 'text-rose-300' },
            ].map((k) => (
              <div key={k.label} className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-3.5">
                <p className="text-[10px] font-bold uppercase text-[#8696A0]">{k.label}</p>
                <p className={`mt-1 text-lg font-extrabold tabular-nums ${k.tone}`}>
                  ৳{Math.round(k.val).toLocaleString()}
                </p>
              </div>
            ))}
          </div>

          {/* Sub-Tab Selector + Export CSV */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'transactions', label: `Commission Log (${commOverview?.records.length || 0})` },
                  { id: 'pending', label: `Pending Settlements (${commOverview?.pendingSettlements.length || 0})` },
                  { id: 'reports', label: 'Seller & Category Reports' },
                  { id: 'policy', label: 'Automation & Policy' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setCommSubTab(st.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                    commSubTab === st.id
                      ? 'bg-[#25D366] text-[#0B141A]'
                      : 'border border-[#2A3942] bg-[#0B141A] text-[#8696A0] hover:text-white'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={exportingCsv}
              onClick={async () => {
                setExportingCsv(true);
                setErr('');
                try {
                  const res = await downloadAdminCommissionsCsv({
                    q: commSearch.trim() || undefined,
                    status: commStatusFilter,
                  });
                  flash(`Downloaded ${res.filename} (${res.rowCount} rows).`);
                } catch (e) {
                  setErr(e instanceof Error ? e.message : 'Export failed.');
                } finally {
                  setExportingCsv(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#25D366]/50 bg-[#25D366]/10 px-3.5 py-1.5 font-bold text-[#25D366] hover:bg-[#25D366]/20 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {exportingCsv ? 'Exporting...' : 'Download CSV Report'}
            </button>
          </div>

          {commSubTab === 'transactions' && (
            <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8696A0]" />
                  <input
                    value={commSearch}
                    onChange={(e) => setCommSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void refreshCommissions(commSearch, commStatusFilter);
                    }}
                    placeholder="Search Order ID, Package ID, Store, Category..."
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] py-2 pl-9 pr-3 text-xs text-white"
                  />
                </div>
                <select
                  value={commStatusFilter}
                  onChange={(e) => {
                    const next = e.target.value as MarketplaceCommissionStatus | 'all';
                    setCommStatusFilter(next);
                    void refreshCommissions(commSearch, next);
                  }}
                  className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-white"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="processing">Processing</option>
                  <option value="delivered">Delivered</option>
                  <option value="settlement_pending">Settlement Pending</option>
                  <option value="completed">Completed (Settled)</option>
                  <option value="refunded">Refunded</option>
                  <option value="cancelled">Cancelled</option>
                </select>
                <button
                  type="button"
                  onClick={() => void refreshCommissions(commSearch, commStatusFilter)}
                  className="rounded-xl bg-[#25D366] px-4 py-2 font-bold text-[#0B141A]"
                >
                  Filter
                </button>
              </div>

              {!commOverview || commOverview.records.length === 0 ? (
                <p className="py-10 text-center text-[#8696A0]">
                  No commission transactions match this filter yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead className="border-b border-[#2A3942] text-[10px] uppercase text-[#8696A0]">
                      <tr>
                        <th className="py-2.5 pr-3">Order / Parcel</th>
                        <th className="py-2.5 pr-3">Seller Store</th>
                        <th className="py-2.5 pr-3">Eligible Subtotal</th>
                        <th className="py-2.5 pr-3">Rule / Source</th>
                        <th className="py-2.5 pr-3">Admin Comm.</th>
                        <th className="py-2.5 pr-3">Seller Net</th>
                        <th className="py-2.5 pr-3">Payment / COD</th>
                        <th className="py-2.5">Lifecycle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#202C33]">
                      {commOverview.records.map((r) => (
                        <tr key={r.groupId} className="hover:bg-[#0B141A]/70">
                          <td className="py-2.5 pr-3">
                            <p className="font-mono font-bold text-white">{r.orderId}</p>
                            <p className="font-mono text-[10px] text-[#8696A0]">{r.groupId}</p>
                          </td>
                          <td className="py-2.5 pr-3">
                            <p className="font-semibold text-white">{r.sellerStoreName}</p>
                            <p className="text-[10px] text-[#8696A0]">{r.categoryIds.join(', ') || 'General'}</p>
                          </td>
                          <td className="py-2.5 pr-3 tabular-nums text-white">
                            ৳{r.eligibleSubtotalBdt.toLocaleString()}
                            <p className="text-[10px] text-[#8696A0]">Excl. ৳{r.deliveryFeeExcludedBdt} ship</p>
                          </td>
                          <td className="py-2.5 pr-3">
                            <span className="rounded bg-[#0B141A] px-2 py-0.5 font-mono text-[10px] text-slate-200">
                              {r.commissionType === 'percent' ? `${r.commissionRateValue}%` : `৳${r.commissionRateValue}/unit`}
                            </span>
                            <p className="mt-0.5 text-[10px] uppercase text-[#8696A0]">{r.commissionSource}</p>
                          </td>
                          <td className="py-2.5 pr-3 font-bold tabular-nums text-[#25D366]">
                            ৳{r.commissionAmountBdt.toLocaleString()}
                            {r.reversedCommissionBdt > 0 && (
                              <p className="text-[10px] text-rose-400">Rev: -৳{r.reversedCommissionBdt}</p>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 font-bold tabular-nums text-white">
                            ৳{r.netSellerEarningsBdt.toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-3 text-[11px] text-[#8696A0]">
                            <span className="uppercase">{r.paymentMethod}</span>
                            <p className="text-[10px]">
                              {r.paymentMethod === 'cod'
                                ? r.codSettled
                                  ? 'COD Settled'
                                  : r.codCollected
                                    ? 'COD Collected (Unsettled)'
                                    : 'COD Pending'
                                : r.paymentStatus}
                            </p>
                          </td>
                          <td className="py-2.5">
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                                r.status === 'completed'
                                  ? 'bg-[#25D366]/15 text-[#25D366]'
                                  : r.status === 'settlement_pending' || r.status === 'delivered'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : r.status === 'refunded' || r.status === 'cancelled'
                                      ? 'bg-rose-500/20 text-rose-300'
                                      : 'bg-[#202C33] text-slate-200'
                              }`}
                            >
                              {r.status.replace(/_/g, ' ')}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {commSubTab === 'pending' && (
            <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Delivered Parcels Awaiting Settlement ({commOverview?.pendingSettlements.length || 0})
                  </h3>
                  <p className="text-[11px] text-[#8696A0]">
                    Release seller net earnings to withdrawable balance after payment verification or COD courier settlement.
                  </p>
                </div>
              </div>
              {!commOverview || commOverview.pendingSettlements.length === 0 ? (
                <p className="py-8 text-center text-[#8696A0]">No delivered parcels waiting for settlement.</p>
              ) : (
                <div className="space-y-2.5">
                  {commOverview.pendingSettlements.map((p) => (
                    <div
                      key={p.groupId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2A3942] bg-[#0B141A] p-3.5"
                    >
                      <div className="space-y-0.5">
                        <p className="font-bold text-white">
                          {p.sellerStoreName} · <span className="font-mono text-[#25D366]">{p.orderId}</span> ({p.groupId})
                        </p>
                        <p className="text-[11px] text-[#8696A0] tabular-nums">
                          Subtotal: ৳{p.eligibleSubtotalBdt} · Admin Comm (
                          {p.commissionType === 'percent' ? `${p.commissionRateValue}%` : `৳${p.commissionRateValue}/unit`}):{' '}
                          <strong className="text-[#25D366]">৳{p.commissionAmountBdt}</strong> · Seller Net:{' '}
                          <strong className="text-white">৳{p.netSellerEarningsBdt}</strong>
                        </p>
                        <p className="text-[11px] text-amber-300">
                          {p.paymentMethod === 'cod'
                            ? p.codCollected
                              ? 'Courier collected COD cash — confirm COD remittance & release settlement'
                              : 'Waiting for courier COD collection confirmation'
                            : `Payment: ${p.paymentMethod} (${p.paymentStatus})`}
                          {p.releaseAtMs && p.releaseAtMs > Date.now()
                            ? ` · Auto-release: ${new Date(p.releaseAtMs).toLocaleString()}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {p.paymentMethod === 'cod' && !p.codSettled ? (
                          <button
                            type="button"
                            disabled={settlingGroupId === p.groupId || !p.codCollected}
                            onClick={async () => {
                              setSettlingGroupId(p.groupId);
                              setErr('');
                              try {
                                const res = await settleAdminCommissions({
                                  groupId: p.groupId,
                                  confirmCodSettled: true,
                                  note: 'Admin confirmed COD cash & released settlement',
                                });
                                if (res.settledCount > 0) {
                                  flash(`COD confirmed & ৳${p.netSellerEarningsBdt} released to ${p.sellerStoreName}.`);
                                } else {
                                  setErr(res.skipped[0]?.reason || 'Could not release settlement yet.');
                                }
                                void refresh();
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'Settlement failed.');
                              } finally {
                                setSettlingGroupId(null);
                              }
                            }}
                            className="rounded-lg bg-[#25D366] px-3 py-1.5 font-bold text-[#0B141A] disabled:opacity-40"
                          >
                            Confirm COD &amp; Release
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={settlingGroupId === p.groupId}
                            onClick={async () => {
                              setSettlingGroupId(p.groupId);
                              setErr('');
                              try {
                                const res = await settleAdminCommissions({
                                  groupId: p.groupId,
                                  note: 'Manual Admin settlement release',
                                });
                                if (res.settledCount > 0) {
                                  flash(`Released ৳${p.netSellerEarningsBdt} to ${p.sellerStoreName}.`);
                                } else {
                                  setErr(res.skipped[0]?.reason || 'Cannot settle yet.');
                                }
                                void refresh();
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'Release failed.');
                              } finally {
                                setSettlingGroupId(null);
                              }
                            }}
                            className="rounded-lg bg-[#25D366] px-3 py-1.5 font-bold text-[#0B141A] disabled:opacity-40"
                          >
                            Release Settlement
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {commSubTab === 'reports' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
                <h3 className="text-sm font-bold text-white">Seller-Wise Commission &amp; Custom Overrides</h3>
                {(commOverview?.sellerReports || []).length === 0 ? (
                  <p className="text-[#8696A0]">No seller commission data yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {commOverview?.sellerReports.map((row) => {
                      const sellerObj = data.sellers.find((s) => s.sellerId === row.sellerId);
                      const curEdit = sellerCommEdits[row.sellerId] || {
                        mode:
                          sellerObj?.customCommissionType ||
                          (sellerObj?.customCommissionPercent !== null && sellerObj?.customCommissionPercent !== undefined
                            ? 'percent'
                            : 'default'),
                        val:
                          sellerObj?.customCommissionType === 'fixed_bdt'
                            ? String(sellerObj.customCommissionFixedBdt ?? '')
                            : sellerObj?.customCommissionPercent !== null && sellerObj?.customCommissionPercent !== undefined
                              ? String(sellerObj.customCommissionPercent)
                              : '',
                      };
                      return (
                        <div key={row.sellerId} className="space-y-2 rounded-xl border border-[#2A3942] bg-[#0B141A] p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-white">
                                {row.sellerStoreName}{' '}
                                <span className="font-mono text-[10px] text-[#25D366]">({row.effectiveRuleLabel})</span>
                              </p>
                              <p className="text-[11px] text-[#8696A0] tabular-nums">
                                Sales: ৳{row.grossSalesBdt.toLocaleString()} · Comm: ৳{row.commissionBdt.toLocaleString()} · Net: ৳{row.netSellerEarningsBdt.toLocaleString()} · {row.ordersCount} parcels
                              </p>
                              <p className="text-[10px] text-slate-400 tabular-nums">
                                Pending Comm: ৳{row.pendingCommissionBdt.toLocaleString()} · Settled Comm: ৳{row.settledCommissionBdt.toLocaleString()} · Reversed: ৳{row.refundedCommissionBdt.toLocaleString()}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 border-t border-[#202C33] pt-2">
                            <select
                              value={curEdit.mode}
                              onChange={(e) =>
                                setSellerCommEdits((prev) => ({
                                  ...prev,
                                  [row.sellerId]: {
                                    mode: e.target.value as 'default' | MarketplaceCommissionType,
                                    val: curEdit.val,
                                  },
                                }))
                              }
                              className="rounded-lg border border-[#2A3942] bg-[#111B21] px-2 py-1 text-[11px] text-white"
                            >
                              <option value="default">Inherit Category / Global</option>
                              <option value="percent">Seller Custom %</option>
                              <option value="fixed_bdt">Seller Fixed ৳/unit</option>
                            </select>
                            {curEdit.mode !== 'default' && (
                              <input
                                type="number"
                                min="0"
                                max={curEdit.mode === 'percent' ? 60 : 50000}
                                value={curEdit.val}
                                onChange={(e) =>
                                  setSellerCommEdits((prev) => ({
                                    ...prev,
                                    [row.sellerId]: { mode: curEdit.mode, val: e.target.value },
                                  }))
                                }
                                placeholder={curEdit.mode === 'percent' ? '%' : '৳/unit'}
                                className="w-20 rounded-lg border border-[#2A3942] bg-[#111B21] px-2 py-1 text-[11px] text-white tabular-nums"
                              />
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                const numVal = Number(curEdit.val);
                                try {
                                  await updateAdminSeller(row.sellerId, {
                                    customCommissionType: curEdit.mode === 'default' ? null : curEdit.mode,
                                    customCommissionPercent:
                                      curEdit.mode === 'percent' && Number.isFinite(numVal) ? numVal : null,
                                    customCommissionFixedBdt:
                                      curEdit.mode === 'fixed_bdt' && Number.isFinite(numVal) ? numVal : null,
                                  });
                                  flash(`Updated commission rule for ${row.sellerStoreName}.`);
                                  void refresh();
                                } catch (e) {
                                  setErr(e instanceof Error ? e.message : 'Update failed.');
                                }
                              }}
                              className="rounded-lg bg-[#25D366] px-2.5 py-1 text-[11px] font-bold text-[#0B141A]"
                            >
                              Apply Rule
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
                <h3 className="text-sm font-bold text-white">Category-Wise Commission Report</h3>
                {(commOverview?.categoryReports || []).length === 0 ? (
                  <p className="text-[#8696A0]">No category sales data yet.</p>
                ) : (
                  <div className="space-y-2">
                    {commOverview?.categoryReports.map((c) => (
                      <div
                        key={c.categoryId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#2A3942] bg-[#0B141A] p-3"
                      >
                        <div>
                          <p className="font-bold text-white">
                            {c.categoryName}{' '}
                            <span className="font-mono text-[10px] text-[#25D366]">({c.effectiveRuleLabel})</span>
                          </p>
                          <p className="text-[11px] text-[#8696A0] tabular-nums">
                            {c.ordersCount} parcels · Gross: ৳{c.grossSalesBdt.toLocaleString()} · Pending: ৳{c.pendingCommissionBdt.toLocaleString()}
                          </p>
                        </div>
                        <div className="text-right tabular-nums">
                          <p className="font-bold text-[#25D366]">৳{c.commissionBdt.toLocaleString()}</p>
                          <p className="text-[10px] text-[#8696A0]">Admin Commission</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {commSubTab === 'policy' && (
            <div className="space-y-4 rounded-2xl border border-[#2A3942] bg-[#111B21] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#202C33] pb-3">
                <div>
                  <h3 className="text-sm font-bold text-white">Commission Engine, Settlement &amp; Payout Policy</h3>
                  <p className="text-[11px] text-[#8696A0]">
                    Commission calculates strictly on eligible product subtotal (excluding shipping fees &amp; gift wrap).
                  </p>
                </div>
                <label className="flex items-center gap-2 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 font-bold text-white">
                  <input
                    type="checkbox"
                    checked={draftConfig.commissionEnabled !== false}
                    onChange={(e) => setDraftConfig({ ...draftConfig, commissionEnabled: e.target.checked })}
                  />
                  Enable Automatic Commission
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-[#8696A0]">Global Commission Mode</span>
                  <select
                    value={draftConfig.globalCommissionType || 'percent'}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        globalCommissionType: e.target.value as MarketplaceCommissionType,
                      })
                    }
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                  >
                    <option value="percent">Percentage (% of subtotal)</option>
                    <option value="fixed_bdt">Fixed BDT per Unit (৳)</option>
                  </select>
                </label>
                {draftConfig.globalCommissionType === 'fixed_bdt' ? (
                  <label className="space-y-1">
                    <span className="text-[#8696A0]">Global Fixed Rate (৳/unit)</span>
                    <input
                      type="number"
                      min="0"
                      max="50000"
                      value={draftConfig.globalCommissionFixedBdt ?? 0}
                      onChange={(e) =>
                        setDraftConfig({ ...draftConfig, globalCommissionFixedBdt: Number(e.target.value) })
                      }
                      className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                    />
                  </label>
                ) : (
                  <label className="space-y-1">
                    <span className="text-[#8696A0]">Global Commission (%)</span>
                    <input
                      type="number"
                      min="0"
                      max="60"
                      value={draftConfig.globalCommissionPercent}
                      onChange={(e) =>
                        setDraftConfig({ ...draftConfig, globalCommissionPercent: Number(e.target.value) })
                      }
                      className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                    />
                  </label>
                )}
                <label className="space-y-1">
                  <span className="text-[#8696A0]">Refund Commission Rule</span>
                  <select
                    value={draftConfig.refundCommissionRule || 'reverse_full'}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        refundCommissionRule: e.target.value as MarketplaceConfig['refundCommissionRule'],
                      })
                    }
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                  >
                    <option value="reverse_full">Reverse Full Commission on Refund/Cancel</option>
                    <option value="proportional">Proportional Commission Reversal</option>
                    <option value="retain_commission">Retain Commission on Completed Refunds</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[#8696A0]">Seller Settlement Release Mode</span>
                  <select
                    value={draftConfig.settlementScheduleMode || 'instant'}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        settlementScheduleMode: e.target.value as MarketplaceConfig['settlementScheduleMode'],
                      })
                    }
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                  >
                    <option value="instant">Instant on Delivery &amp; Verified/COD Settled</option>
                    <option value="hold_hours">Hold Period (Hours After Delivery)</option>
                    <option value="manual">Manual Admin Release Only</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#8696A0]">Hold Period (Hours)</span>
                  <input
                    type="number"
                    min="0"
                    max="720"
                    value={draftConfig.settlementHoldHours ?? 24}
                    onChange={(e) => setDraftConfig({ ...draftConfig, settlementHoldHours: Number(e.target.value) })}
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#8696A0]">Min Seller Withdrawal (BDT)</span>
                  <input
                    type="number"
                    min="10"
                    max="50000"
                    value={draftConfig.minSellerWithdrawalBdt ?? 100}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, minSellerWithdrawalBdt: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <p className="font-semibold text-[#8696A0]">Enabled Seller Withdrawal Methods</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'bkash', label: 'bKash' },
                      { id: 'nagad', label: 'Nagad' },
                      { id: 'rocket', label: 'Rocket' },
                      { id: 'bank_transfer', label: 'Bank Transfer' },
                    ] as Array<{ id: MarketplaceWithdrawalMethod; label: string }>
                  ).map((pm) => {
                    const currentMethods = draftConfig.enabledSellerPayoutMethods || [
                      'bkash',
                      'nagad',
                      'rocket',
                      'bank_transfer',
                    ];
                    const on = currentMethods.includes(pm.id);
                    return (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => {
                          const next = on
                            ? currentMethods.filter((x) => x !== pm.id)
                            : [...currentMethods, pm.id];
                          if (next.length === 0) return;
                          setDraftConfig({ ...draftConfig, enabledSellerPayoutMethods: next });
                        }}
                        className={`rounded-xl border px-3 py-1.5 font-semibold ${
                          on ? 'border-[#25D366] bg-[#25D366]/15 text-[#25D366]' : 'border-[#2A3942] text-[#8696A0]'
                        }`}
                      >
                        {pm.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-[#202C33] pt-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[#8696A0]">VIP Expiry Grace Days</span>
                  <input
                    type="number"
                    min="0"
                    max="90"
                    value={draftConfig.vipExpiryGraceDays}
                    onChange={(e) => setDraftConfig({ ...draftConfig, vipExpiryGraceDays: Number(e.target.value) })}
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#8696A0]">Price-Drop Alert (%)</span>
                  <input
                    type="number"
                    min="20"
                    max="99"
                    value={draftConfig.priceDropInvestigationThresholdPercent}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        priceDropInvestigationThresholdPercent: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draftConfig.requireProductApproval}
                    onChange={(e) => setDraftConfig({ ...draftConfig, requireProductApproval: e.target.checked })}
                  />{' '}
                  Require Admin product approval
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draftConfig.restrictExpiredVipNewProducts}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, restrictExpiredVipNewProducts: e.target.checked })
                    }
                  />{' '}
                  Restrict expired VIP new listings
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draftConfig.allowXpAsRealDiscount}
                    onChange={(e) => setDraftConfig({ ...draftConfig, allowXpAsRealDiscount: e.target.checked })}
                  />{' '}
                  Allow Reward Points discount
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draftConfig.hideDeliveryContactAfterCompletion !== false}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, hideDeliveryContactAfterCompletion: e.target.checked })
                    }
                  />{' '}
                  Hide delivery man phone after completion
                </label>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveConfig()}
                className="rounded-xl bg-[#25D366] px-5 py-2.5 font-bold text-[#0B141A]"
              >
                Save Commission &amp; Settlement Policy
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'categories' && (
        <div className="space-y-4 text-xs">
          <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-5">
            <h3 className="text-sm font-bold text-white">
              {catIdEdit ? `Edit Category (${catIdEdit})` : 'Create Dynamic Category'}
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Category name *"
                className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none"
              />
              <input
                value={catIcon}
                onChange={(e) => setCatIcon(e.target.value)}
                placeholder="Icon name (e.g. Smartphone)"
                className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none"
              />
              <input
                value={catSubcats}
                onChange={(e) => setCatSubcats(e.target.value)}
                placeholder="Subcategories (comma-separated)"
                className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none"
              />
              <input
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Short category description (optional)"
                className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none sm:col-span-2"
              />
              <input
                value={catAiKeywords}
                onChange={(e) => setCatAiKeywords(e.target.value)}
                placeholder="AI keywords (e.g. phone, charger, earbuds)"
                className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none"
              />
              <div className="flex items-center gap-2 sm:col-span-3">
                <input
                  value={catImageUrl}
                  onChange={(e) => setCatImageUrl(e.target.value)}
                  placeholder="Category icon/image URL (HTTPS or upload)"
                  className="flex-1 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none"
                />
                <label className="cursor-pointer rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 font-semibold text-white hover:border-[#25D366]">
                  Upload Icon
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const dataUrl = await compressMarketplaceImage(file, 256, 0.8);
                        setCatImageUrl(dataUrl);
                      } catch {
                        setErr('Unable to process icon image.');
                      }
                    }}
                  />
                </label>
                {catImageUrl && (
                  <img src={catImageUrl} alt="Preview" className="h-9 w-9 shrink-0 rounded-lg border border-[#2A3942] object-cover" />
                )}
              </div>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Commission Mode</span>
                <select
                  value={catCommType}
                  onChange={(e) => setCatCommType(e.target.value as MarketplaceCommissionType)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                >
                  <option value="percent">Percentage (%)</option>
                  <option value="fixed_bdt">Fixed BDT / unit (৳)</option>
                </select>
              </label>
              {catCommType === 'fixed_bdt' ? (
                <label className="space-y-1">
                  <span className="text-[#8696A0]">Fixed Commission (৳/unit)</span>
                  <input
                    type="number"
                    min="0"
                    max="50000"
                    value={catCommFixed}
                    onChange={(e) => setCatCommFixed(e.target.value)}
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                  />
                </label>
              ) : (
                <label className="space-y-1">
                  <span className="text-[#8696A0]">Commission (%)</span>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={catCommission}
                    onChange={(e) => setCatCommission(e.target.value)}
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                  />
                </label>
              )}
              <label className="space-y-1">
                <span className="text-[#8696A0]">Sort Order</span>
                <input
                  type="number"
                  min="1"
                  max="999"
                  value={catSortOrder}
                  onChange={(e) => setCatSortOrder(e.target.value)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
              <label className="flex items-center gap-2 pt-2">
                <input type="checkbox" checked={catActive} onChange={(e) => setCatActive(e.target.checked)} />
                <span>Active on Storefront</span>
              </label>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={savingCat || catName.trim().length < 2}
                onClick={async () => {
                  setSavingCat(true);
                  setErr('');
                  try {
                    await saveAdminMarketplaceCategory({
                      id: catIdEdit || undefined,
                      name: catName.trim(),
                      iconName: catIcon.trim() || 'Package',
                      imageUrl: catImageUrl.trim(),
                      description: catDesc.trim(),
                      aiKeywords: catAiKeywords.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
                      subcategories: catSubcats.split(',').map((s) => s.trim()).filter(Boolean),
                      commissionType: catCommType,
                      commissionPercent: Number(catCommission || 10),
                      commissionFixedBdt: catCommType === 'fixed_bdt' ? Number(catCommFixed || 0) : null,
                      sortOrder: Number(catSortOrder || 10),
                      active: catActive,
                    });
                    onAuditLog?.('category_save', catIdEdit || catName.trim(), 'Updated marketplace category');
                    flash(`Category "${catName.trim()}" saved.`);
                    setCatIdEdit('');
                    setCatName('');
                    setCatIcon('Package');
                    setCatSubcats('');
                    setCatImageUrl('');
                    setCatDesc('');
                    setCatAiKeywords('');
                    setCatCommType('percent');
                    setCatCommission('10');
                    setCatCommFixed('50');
                    setCatSortOrder('10');
                    setCatActive(true);
                    void refresh();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Failed to save category.');
                  } finally {
                    setSavingCat(false);
                  }
                }}
                className="rounded-xl bg-[#25D366] px-4 py-2 font-bold text-[#0B141A] disabled:opacity-50"
              >
                {savingCat ? 'Saving...' : catIdEdit ? 'Update Category' : 'Add Category'}
              </button>
              {catIdEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setCatIdEdit('');
                    setCatName('');
                    setCatIcon('Package');
                    setCatSubcats('');
                    setCatImageUrl('');
                    setCatDesc('');
                    setCatAiKeywords('');
                    setCatCommType('percent');
                    setCatCommission('10');
                    setCatCommFixed('50');
                    setCatSortOrder('10');
                    setCatActive(true);
                  }}
                  className="rounded-xl border border-[#2A3942] px-4 py-2 text-[#8696A0]"
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
            <h4 className="font-bold text-white">Marketplace Categories ({data.config.categories?.length || 0})</h4>
            {(data.config.categories || []).slice().sort((a, b) => a.sortOrder - b.sortOrder).map((c) => {
              const liveCount = data.products.filter((p) => p.categoryId === c.id && p.status !== 'removed').length;
              return (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0B141A] p-3">
                  <div className="flex items-center gap-3">
                    {c.imageUrl ? (
                      <img src={c.imageUrl} alt={c.name} referrerPolicy="no-referrer" className="h-10 w-10 shrink-0 rounded-lg border border-[#2A3942] object-cover" />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#2A3942] bg-[#111B21] text-[10px] font-bold text-[#25D366]">
                        {c.iconName?.slice(0, 3) || 'CAT'}
                      </div>
                    )}
                    <div>
                      <p className="font-bold text-white">
                        #{c.sortOrder} {c.name}{' '}
                        <span className={`ml-1 rounded px-1.5 py-0.5 text-[10px] ${c.active ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-rose-500/20 text-rose-300'}`}>
                          {c.active ? 'Active' : 'Hidden'}
                        </span>
                        <span className="ml-1 rounded bg-[#202C33] px-1.5 py-0.5 text-[10px] text-slate-300">
                          {liveCount} products
                        </span>
                      </p>
                      <p className="text-[#8696A0]">
                        ID: {c.id} · Commission:{' '}
                        {c.commissionType === 'fixed_bdt' ? `৳${c.commissionFixedBdt ?? 0}/unit` : `${c.commissionPercent}%`}{' '}
                        · Subcategories: {c.subcategories.join(', ') || 'None'}
                      </p>
                      {(c.aiKeywords?.length || 0) > 0 && (
                        <p className="text-[10px] text-emerald-400/80">AI keywords: {c.aiKeywords!.join(', ')}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCatIdEdit(c.id);
                        setCatName(c.name);
                        setCatIcon(c.iconName || 'Package');
                        setCatSubcats((c.subcategories || []).join(', '));
                        setCatImageUrl(c.imageUrl || '');
                        setCatDesc(c.description || '');
                        setCatAiKeywords((c.aiKeywords || []).join(', '));
                        setCatCommType(c.commissionType === 'fixed_bdt' ? 'fixed_bdt' : 'percent');
                        setCatCommission(String(c.commissionPercent));
                        setCatCommFixed(String(c.commissionFixedBdt ?? 50));
                        setCatSortOrder(String(c.sortOrder));
                        setCatActive(c.active);
                      }}
                      className="rounded-lg border border-[#2A3942] px-3 py-1 font-semibold text-white"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await deleteAdminMarketplaceCategory(c.id);
                          flash(`Deleted category "${c.name}".`);
                          void refresh();
                        } catch (e) {
                          setErr(e instanceof Error ? e.message : 'Delete failed.');
                        }
                      }}
                      className="rounded-lg border border-rose-500/40 px-3 py-1 text-rose-300"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Uncategorized & AI Category Review Queue */}
          {(() => {
            const queue = data.products.filter(
              (p) => p.status !== 'removed' && (p.categoryId === 'uncategorized' || p.needsCategoryReview)
            );
            return (
              <div className="space-y-2 rounded-2xl border border-amber-500/30 bg-[#111B21] p-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-amber-300">Uncategorized &amp; AI Review Queue ({queue.length})</h4>
                  <span className="text-[11px] text-[#8696A0]">Manually assign or verify low-confidence AI categories</span>
                </div>
                {queue.length === 0 ? (
                  <p className="text-[#8696A0]">All products have verified category assignments.</p>
                ) : (
                  queue.map((p) => {
                    const draft = reviewCatChoice[p.id] || {
                      categoryId: p.categoryId !== 'uncategorized' ? p.categoryId : data.config.categories[0]?.id || '',
                      subcategory: p.subcategory || '',
                    };
                    const chosenCat = data.config.categories.find((c) => c.id === draft.categoryId);
                    return (
                      <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#0B141A] p-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-bold text-white">{p.name}</p>
                          <p className="text-[11px] text-[#8696A0]">
                            Current: <strong className="text-amber-300">{p.categoryId}</strong>
                            {p.subcategory ? ` → ${p.subcategory}` : ''}
                            {typeof p.aiCategoryConfidence === 'number' ? ` · AI Confidence: ${Math.round(p.aiCategoryConfidence * 100)}%` : ''}
                          </p>
                          {p.aiCategoryReason && <p className="text-[10px] text-slate-400">{p.aiCategoryReason}</p>}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={draft.categoryId}
                            onChange={(e) =>
                              setReviewCatChoice((prev) => ({
                                ...prev,
                                [p.id]: { categoryId: e.target.value, subcategory: '' },
                              }))
                            }
                            className="rounded-lg border border-[#2A3942] bg-[#111B21] px-2.5 py-1.5 text-white"
                          >
                            {data.config.categories.map((c) => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                          <select
                            value={draft.subcategory}
                            onChange={(e) =>
                              setReviewCatChoice((prev) => ({
                                ...prev,
                                [p.id]: { ...draft, subcategory: e.target.value },
                              }))
                            }
                            className="rounded-lg border border-[#2A3942] bg-[#111B21] px-2.5 py-1.5 text-white"
                          >
                            <option value="">Subcategory</option>
                            {(chosenCat?.subcategories || []).map((sub) => (
                              <option key={sub} value={sub}>{sub}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={savingReviewProdId === p.id || !draft.categoryId}
                            onClick={async () => {
                              setSavingReviewProdId(p.id);
                              try {
                                await updateAdminProduct(p.id, {
                                  categoryId: draft.categoryId,
                                  subcategory: draft.subcategory,
                                  needsCategoryReview: false,
                                });
                                flash(`Assigned "${p.name}" to ${draft.categoryId}.`);
                                void refresh();
                                onCatalogChanged?.();
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'Unable to reassign category.');
                              } finally {
                                setSavingReviewProdId(null);
                              }
                            }}
                            className="rounded-lg bg-[#25D366] px-3 py-1.5 font-bold text-[#0B141A] disabled:opacity-50"
                          >
                            {savingReviewProdId === p.id ? 'Saving...' : 'Assign'}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            );
          })()}

          <div className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
            <h4 className="font-bold text-white">Verified Brands &amp; Official Mall Stores</h4>
            {Array.from(new Set(data.products.map((p) => p.brand).filter(Boolean))).length === 0 ? (
              <p className="text-[#8696A0]">Brands appear automatically as sellers publish real branded products.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {Array.from(new Set(data.products.map((p) => p.brand).filter(Boolean))).map((brand) => (
                  <span key={brand} className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-1.5 font-semibold text-white">
                    {brand}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'delivery' && (
        <div className="space-y-3">
          {data.deliveryPartners.length === 0 ? (
            <p className="rounded-2xl border border-[#2A3942] bg-[#111B21] py-10 text-center text-xs text-[#8696A0]">No delivery partners registered yet.</p>
          ) : (
            data.deliveryPartners.map((dp) => (
              <div key={dp.partnerId} className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
                <div className="flex items-start gap-3">
                  {dp.profilePhotoUrl ? (
                    <img src={dp.profilePhotoUrl} alt={dp.name} className="h-12 w-12 rounded-xl object-cover border border-[#2A3942]" />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#25D366]/15 font-bold text-[#25D366]">
                      {dp.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="space-y-1">
                    <p className="font-bold text-white">
                      {dp.name} ({dp.vehicleType}{dp.vehicleRegNumber ? ` · ${dp.vehicleRegNumber}` : ''})
                      <span className={`ml-2 rounded px-1.5 py-0.5 text-[10px] uppercase ${dp.status === 'approved' ? 'bg-[#25D366]/15 text-[#25D366]' : dp.status === 'pending' ? 'bg-amber-500/20 text-amber-300' : 'bg-rose-500/20 text-rose-300'}`}>
                        {dp.status}
                      </span>
                    </p>
                    <p className="text-[#8696A0]">
                      {dp.phone} · {dp.email} · Emergency: {dp.emergencyContact || '—'}
                    </p>
                    <p className="text-[#8696A0]">
                      NID: {dp.nidNumber || '—'} · Zone: {dp.district || '—'}, {dp.upazila || '—'} ({dp.deliveryZone || dp.serviceAreas.join(', ')})
                    </p>
                    <p className="text-[#8696A0]">
                      Payout: {dp.payoutMethod?.toUpperCase() || '—'} {dp.payoutAccount || ''} · Completed: {dp.completedDeliveries} · Failed: {dp.failedDeliveries} · COD Pending: ৳{dp.codCollectedPendingBdt}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {dp.status !== 'approved' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateAdminDeliveryPartner(dp.partnerId, { status: 'approved' });
                        flash('Partner approved.');
                        void refresh();
                      }}
                      className="rounded-lg bg-[#25D366] px-3 py-1.5 font-bold text-[#0B141A]"
                    >
                      Approve
                    </button>
                  )}
                  {dp.status === 'pending' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateAdminDeliveryPartner(dp.partnerId, { status: 'rejected' });
                        flash('Partner rejected.');
                        void refresh();
                      }}
                      className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-rose-300"
                    >
                      Reject
                    </button>
                  )}
                  {dp.status === 'approved' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateAdminDeliveryPartner(dp.partnerId, { status: 'suspended' });
                        flash('Partner suspended.');
                        void refresh();
                      }}
                      className="rounded-lg border border-amber-500/40 px-3 py-1.5 text-amber-300"
                    >
                      Suspend
                    </button>
                  )}
                  {dp.codCollectedPendingBdt > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateAdminDeliveryPartner(dp.partnerId, { settleCod: true });
                        flash('COD settled.');
                        void refresh();
                      }}
                      className="rounded-lg border border-amber-500/40 px-3 py-1.5 text-amber-300"
                    >
                      Settle ৳{dp.codCollectedPendingBdt}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'promotions' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs lg:col-span-7">
            <div className="flex items-center justify-between border-b border-[#202C33] pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-white">
                  {vEditId ? `Edit Daraz Voucher (${vCode})` : 'Daraz-Style Collectible Voucher Builder'}
                </h3>
                <p className="text-[11px] text-[#8696A0]">
                  Create Platform, Category, Store-Specific, or Free Delivery vouchers for buyers to collect &amp; apply.
                </p>
              </div>
              {vEditId && (
                <button
                  type="button"
                  onClick={() => {
                    setVEditId(null);
                    setVCode('');
                    setVTitle('');
                    setVSubtitle('');
                    setVBadgeText('');
                    setVScope('platform');
                    setVCategoryIds([]);
                    setVSellerId('');
                    setVDiscountType('percent');
                    setVDiscountValue('10');
                    setVMaxDiscount('');
                    setVMinOrder('500');
                    setVUsageTotal('500');
                    setVUsagePerUser('1');
                    setVDurationDays('30');
                    setVStartsAt('');
                    setVEndsAt('');
                    setVAccent('orange');
                    setVCollectible(true);
                    setVActive(true);
                  }}
                  className="rounded-lg border border-[#2A3942] px-2.5 py-1 text-[11px] text-[#8696A0]"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[#8696A0]">Voucher Code *</span>
                <input
                  value={vCode}
                  disabled={Boolean(vEditId)}
                  onChange={(e) => setVCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                  placeholder="DARAZ100"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 font-mono text-white disabled:opacity-60"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Voucher Title *</span>
                <input
                  value={vTitle}
                  onChange={(e) => setVTitle(e.target.value)}
                  placeholder="Eid Mega Shopping Voucher"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Subtitle / Terms</span>
                <input
                  value={vSubtitle}
                  onChange={(e) => setVSubtitle(e.target.value)}
                  placeholder="Valid on orders ৳500+"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Badge Ribbon</span>
                <input
                  value={vBadgeText}
                  onChange={(e) => setVBadgeText(e.target.value)}
                  placeholder="e.g. HOT DEAL / NEW"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Voucher Scope</span>
                <select
                  value={vScope}
                  onChange={(e) => setVScope(e.target.value as MarketplaceCoupon['scope'])}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                >
                  <option value="platform">Platform-Wide (All Mall)</option>
                  <option value="category">Specific Categories</option>
                  <option value="seller">Specific Seller Store</option>
                  <option value="free_delivery">Free Delivery Voucher</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Card Accent Theme</span>
                <select
                  value={vAccent}
                  onChange={(e) => setVAccent(e.target.value as 'orange' | 'emerald' | 'dark' | 'purple')}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                >
                  <option value="orange">Daraz Orange</option>
                  <option value="emerald">Emerald Mint</option>
                  <option value="purple">Royal Violet</option>
                  <option value="dark">VIP Obsidian</option>
                </select>
              </label>

              {vScope === 'seller' && (
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[#8696A0]">Select Seller Store *</span>
                  <select
                    value={vSellerId}
                    onChange={(e) => setVSellerId(e.target.value)}
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                  >
                    <option value="">Choose store...</option>
                    {data.sellers.map((s) => (
                      <option key={s.sellerId} value={s.sellerId}>
                        {s.storeName}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {vScope === 'category' && (
                <div className="space-y-1.5 sm:col-span-2">
                  <span className="text-[#8696A0]">Select Eligible Categories *</span>
                  <div className="flex flex-wrap gap-1.5">
                    {data.config.categories.map((cat) => {
                      const picked = vCategoryIds.includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() =>
                            setVCategoryIds((prev) =>
                              picked ? prev.filter((id) => id !== cat.id) : [...prev, cat.id]
                            )
                          }
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                            picked
                              ? 'border-[#F85606] bg-[#F85606]/20 text-[#FF945E]'
                              : 'border-[#2A3942] bg-[#0B141A] text-[#8696A0]'
                          }`}
                        >
                          {cat.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="space-y-1">
                <span className="text-[#8696A0]">Discount Type</span>
                <select
                  value={vDiscountType}
                  onChange={(e) => setVDiscountType(e.target.value as 'percent' | 'fixed_bdt')}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                >
                  <option value="percent">Percentage (%)</option>
                  <option value="fixed_bdt">Fixed Amount (৳)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">
                  Discount Value ({vDiscountType === 'percent' ? '%' : 'BDT'})
                </span>
                <input
                  type="number"
                  min="1"
                  value={vDiscountValue}
                  onChange={(e) => setVDiscountValue(e.target.value)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Max Discount Cap (BDT, optional)</span>
                <input
                  type="number"
                  min="0"
                  value={vMaxDiscount}
                  onChange={(e) => setVMaxDiscount(e.target.value)}
                  placeholder="No cap"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Minimum Order Spend (BDT)</span>
                <input
                  type="number"
                  min="0"
                  value={vMinOrder}
                  onChange={(e) => setVMinOrder(e.target.value)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Total Redemptions Limit</span>
                <input
                  type="number"
                  min="1"
                  value={vUsageTotal}
                  onChange={(e) => setVUsageTotal(e.target.value)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Uses Per Buyer / Fallback Days</span>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min="1"
                    value={vUsagePerUser}
                    onChange={(e) => setVUsagePerUser(e.target.value)}
                    title="Uses per user"
                    className="w-1/2 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white tabular-nums"
                  />
                  <input
                    type="number"
                    min="1"
                    value={vDurationDays}
                    onChange={(e) => setVDurationDays(e.target.value)}
                    title="Fallback duration days"
                    className="w-1/2 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white tabular-nums"
                  />
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[#8696A0]">Start Date &amp; Time</span>
                <input
                  type="datetime-local"
                  value={vStartsAt}
                  onChange={(e) => setVStartsAt(e.target.value)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Expiry Date &amp; Time</span>
                <input
                  type="datetime-local"
                  value={vEndsAt}
                  onChange={(e) => setVEndsAt(e.target.value)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
              <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
                <span className="mr-1 text-[11px] font-semibold text-[#8696A0]">Quick Duration:</span>
                {[
                  { label: '6h', ms: 6 * 3600_000 },
                  { label: '24h', ms: 24 * 3600_000 },
                  { label: '3d', ms: 3 * 86400_000 },
                  { label: '7d', ms: 7 * 86400_000 },
                  { label: '30d', ms: 30 * 86400_000 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      const startMs = fromDatetimeLocalValue(vStartsAt) || Date.now();
                      setVStartsAt(toDatetimeLocalValue(startMs));
                      setVEndsAt(toDatetimeLocalValue(startMs + preset.ms));
                    }}
                    className="rounded-lg border border-[#2A3942] bg-[#0B141A] px-2.5 py-1 text-[11px] font-bold text-[#32E36E] hover:border-[#32E36E]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={vCollectible}
                    onChange={(e) => setVCollectible(e.target.checked)}
                  />
                  Collectible on Storefront &amp; Voucher Center
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={vActive} onChange={(e) => setVActive(e.target.checked)} />
                  Active
                </label>
              </div>
              <button
                type="button"
                disabled={savingVoucher || vCode.trim().length < 3}
                onClick={async () => {
                  if (vScope === 'category' && vCategoryIds.length === 0) {
                    setErr('Select at least one category for Category-scoped voucher.');
                    return;
                  }
                  if (vScope === 'seller' && !vSellerId) {
                    setErr('Select a seller store for Store-scoped voucher.');
                    return;
                  }
                  setSavingVoucher(true);
                  setErr('');
                  try {
                    const parsedStart = fromDatetimeLocalValue(vStartsAt);
                    const parsedEnd = fromDatetimeLocalValue(vEndsAt);
                    if (parsedStart && parsedEnd && parsedEnd <= parsedStart) {
                      setErr('Expiry date/time must be after start date/time.');
                      setSavingVoucher(false);
                      return;
                    }
                    const payload: Record<string, unknown> = {
                      code: vCode.trim(),
                      title: vTitle.trim() || `${vCode.trim()} Voucher`,
                      subtitle: vSubtitle.trim(),
                      badgeText: vBadgeText.trim(),
                      scope: vScope,
                      categoryIds: vScope === 'category' ? vCategoryIds : [],
                      sellerId: vScope === 'seller' ? vSellerId : null,
                      discountType: vDiscountType,
                      discountValue: Number(vDiscountValue || 10),
                      maxDiscountBdt: vMaxDiscount.trim() ? Number(vMaxDiscount) : null,
                      minOrderAmountBdt: Number(vMinOrder || 0),
                      usageLimitTotal: Number(vUsageTotal || 500),
                      usageLimitPerUser: Number(vUsagePerUser || 1),
                      accentTheme: vAccent,
                      collectible: vCollectible,
                      active: vActive,
                    };
                    if (parsedStart && parsedEnd) {
                      payload.startsAtMs = parsedStart;
                      payload.endsAtMs = parsedEnd;
                    } else if (parsedEnd) {
                      payload.startsAtMs = Date.now();
                      payload.endsAtMs = parsedEnd;
                    } else {
                      payload.durationDays = Number(vDurationDays || 30);
                    }
                    if (vEditId) {
                      await updateAdminCoupon(vEditId, payload);
                      flash(`Voucher "${vCode}" updated.`);
                    } else {
                      await createAdminCoupon(payload);
                      flash(`Voucher "${vCode}" created and published.`);
                    }
                    setVEditId(null);
                    setVCode('');
                    setVTitle('');
                    setVSubtitle('');
                    setVBadgeText('');
                    setVStartsAt('');
                    setVEndsAt('');
                    void refresh();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Unable to save voucher.');
                  } finally {
                    setSavingVoucher(false);
                  }
                }}
                className="rounded-xl bg-[#F85606] px-5 py-2 font-bold text-white disabled:opacity-50"
              >
                {savingVoucher ? 'Saving...' : vEditId ? 'Save Voucher Changes' : 'Publish Daraz Voucher'}
              </button>
            </div>

            <div className="space-y-2 border-t border-[#202C33] pt-3">
              <h4 className="font-bold text-white">Published Vouchers ({data.coupons.length})</h4>
              {data.coupons.length === 0 ? (
                <p className="text-[#8696A0]">No vouchers published yet.</p>
              ) : (
                data.coupons.map((c) => {
                  const st = getAdminVoucherStatus(c, Date.now());
                  return (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#2A3942] bg-[#0B141A] p-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="font-mono text-[#FF945E]">{c.code}</strong>
                          <span className="font-bold text-white">{c.title}</span>
                          <span className="rounded bg-[#202C33] px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-200">
                            {c.scope.replace(/_/g, ' ')}
                          </span>
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${st.cls}`}>
                            {st.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8696A0] tabular-nums">
                          {c.discountType === 'percent' ? `${c.discountValue}% off` : `৳${c.discountValue} off`}
                          {c.maxDiscountBdt ? ` (max ৳${c.maxDiscountBdt})` : ''} · Min spend ৳{c.minOrderAmountBdt} · Used{' '}
                          {c.usedCount}/{c.usageLimitTotal} · {c.startsAtMs ? new Date(c.startsAtMs).toLocaleString() : 'Now'} →{' '}
                          {new Date(c.endsAtMs).toLocaleString()}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: '+24h', deltaMs: 24 * 3600_000 },
                          { label: '+7d', deltaMs: 7 * 86400_000 },
                          { label: '-12h', deltaMs: -12 * 3600_000 },
                        ].map((btn) => (
                          <button
                            key={btn.label}
                            type="button"
                            onClick={async () => {
                              try {
                                const base = btn.deltaMs > 0 ? Math.max(c.endsAtMs || 0, Date.now()) : c.endsAtMs || Date.now();
                                const nextEnd = Math.max((c.startsAtMs || Date.now()) + 60_000, base + btn.deltaMs);
                                await updateAdminCoupon(c.id, { endsAtMs: nextEnd });
                                flash(`Updated expiry of "${c.code}" (${btn.label}).`);
                                void refresh();
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'Unable to update expiry.');
                              }
                            }}
                            className="rounded-lg border border-[#2A3942] px-2 py-1 text-[10.5px] font-bold text-[#32E36E] hover:border-[#32E36E]"
                          >
                            {btn.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={async () => {
                            await updateAdminCoupon(c.id, { active: !c.active });
                            flash(`Voucher "${c.code}" ${c.active ? 'paused' : 'activated'}.`);
                            void refresh();
                          }}
                          className="rounded-lg border border-[#2A3942] px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          {c.active ? 'Pause' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setVEditId(c.id);
                            setVCode(c.code);
                            setVTitle(c.title);
                            setVSubtitle(c.subtitle || '');
                            setVBadgeText(c.badgeText || '');
                            setVScope(c.scope);
                            setVCategoryIds(Array.isArray(c.categoryIds) ? [...c.categoryIds] : []);
                            setVSellerId(c.sellerId || '');
                            setVDiscountType(c.discountType);
                            setVDiscountValue(String(c.discountValue));
                            setVMaxDiscount(c.maxDiscountBdt ? String(c.maxDiscountBdt) : '');
                            setVMinOrder(String(c.minOrderAmountBdt));
                            setVUsageTotal(String(c.usageLimitTotal));
                            setVUsagePerUser(String(c.usageLimitPerUser));
                            setVStartsAt(toDatetimeLocalValue(c.startsAtMs));
                            setVEndsAt(toDatetimeLocalValue(c.endsAtMs));
                            setVAccent(c.accentTheme || 'orange');
                            setVCollectible(c.collectible !== false);
                            setVActive(c.active);
                          }}
                          className="rounded-lg border border-[#2A3942] px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteAdminCoupon(c.id);
                            flash(`Deleted voucher "${c.code}".`);
                            void refresh();
                          }}
                          className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] text-rose-300"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs lg:col-span-5">
            <h3 className="text-sm font-bold text-white">Campaigns (Flash / 11.11 / Eid)</h3>
            <div className="flex flex-wrap gap-2">
              <input value={campTitle} onChange={(e) => setCampTitle(e.target.value)} placeholder="Campaign title" className="flex-1 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              <select value={campType} onChange={(e) => setCampType(e.target.value)} className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2">
                <option value="flash_sale">Flash Sale</option>
                <option value="daily_deals">Daily Deals</option>
                <option value="mega_sale">Mega Sale</option>
                <option value="eid">Eid Sale</option>
                <option value="ramadan">Ramadan</option>
                <option value="11_11">11.11</option>
                <option value="12_12">12.12</option>
                <option value="black_friday">Black Friday</option>
              </select>
              <button type="button" onClick={async () => { await saveAdminCampaign({ title: campTitle, type: campType as any }); setCampTitle(''); flash('Campaign launched.'); void refresh(); }} className="rounded-xl bg-[#25D366] px-4 py-2 font-bold text-[#0B141A]">Create</button>
            </div>
            {data.campaigns.map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded-xl bg-[#0B141A] p-3">
                <span><strong>{c.title}</strong> ({c.type})</span>
                <button type="button" onClick={async () => { await deleteAdminCampaign(c.id); void refresh(); }} className="text-rose-400">Delete</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'homepage' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Banner Manager */}
          <div className="space-y-4 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs lg:col-span-7">
            <div className="flex items-center justify-between border-b border-[#202C33] pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-white">
                  {bEditId ? 'Edit Homepage Banner' : 'Homepage Banner Manager'}
                </h3>
                <p className="text-[11px] text-[#8696A0]">
                  Manage Hero Mega-Sale sliders and mid-page Best Deals banners with optional image URLs &amp; schedules.
                </p>
              </div>
              {bEditId && (
                <button
                  type="button"
                  onClick={() => {
                    setBEditId(null);
                    setBTitle('');
                    setBSubtitle('');
                    setBDiscountBadge('');
                    setBCtaLabel('Shop Now');
                    setBImageUrl('');
                    setBPlacement('hero');
                    setBTargetValue('deals');
                    setBStartsAt('');
                    setBEndsAt('');
                    setBActive(true);
                  }}
                  className="rounded-lg border border-[#2A3942] px-2.5 py-1 text-[11px] text-[#8696A0]"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[#8696A0]">Banner Title *</span>
                <input
                  value={bTitle}
                  onChange={(e) => setBTitle(e.target.value)}
                  placeholder="11.11 Mega Sale"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Subtitle</span>
                <input
                  value={bSubtitle}
                  onChange={(e) => setBSubtitle(e.target.value)}
                  placeholder="Shop Smart, Save More"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Placement</span>
                <select
                  value={bPlacement}
                  onChange={(e) => setBPlacement(e.target.value === 'secondary' ? 'secondary' : 'hero')}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                >
                  <option value="hero">Hero Top Slider</option>
                  <option value="secondary">Secondary Best Deals Slider</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Highlight Badge / Discount Text</span>
                <input
                  value={bDiscountBadge}
                  onChange={(e) => setBDiscountBadge(e.target.value)}
                  placeholder="Up to 80% OFF"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">CTA Button Label</span>
                <input
                  value={bCtaLabel}
                  onChange={(e) => setBCtaLabel(e.target.value)}
                  placeholder="Shop Now"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Action Target</span>
                <select
                  value={bTargetValue}
                  onChange={(e) => setBTargetValue(e.target.value)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                >
                  <option value="deals">Flash / Discounted Deals</option>
                  <option value="vouchers">Voucher Center</option>
                  <option value="mall">Official Mall</option>
                  <option value="seller_onboarding">Seller Center</option>
                </select>
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#8696A0]">Image URL (optional)</span>
                <input
                  value={bImageUrl}
                  onChange={(e) => setBImageUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Start Schedule (optional)</span>
                <input
                  type="datetime-local"
                  value={bStartsAt}
                  onChange={(e) => setBStartsAt(e.target.value)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">End Schedule (optional)</span>
                <input
                  type="datetime-local"
                  value={bEndsAt}
                  onChange={(e) => setBEndsAt(e.target.value)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={bActive} onChange={(e) => setBActive(e.target.checked)} />
                Banner Active
              </label>
              <button
                type="button"
                disabled={savingBanner || !bTitle.trim()}
                onClick={async () => {
                  setSavingBanner(true);
                  setErr('');
                  try {
                    const existing = Array.isArray(draftConfig.banners) ? [...draftConfig.banners] : [];
                    const startsAtMs = fromDatetimeLocalValue(bStartsAt) || undefined;
                    const endsAtMs = fromDatetimeLocalValue(bEndsAt) || undefined;
                    const prevBanner = bEditId ? existing.find((b) => b.id === bEditId) : undefined;
                    const nextBanner: MarketplaceBanner = {
                      id: bEditId || `bnr_${Date.now()}`,
                      title: bTitle.trim(),
                      subtitle: bSubtitle.trim(),
                      discountBadge: bDiscountBadge.trim() || undefined,
                      ctaLabel: bCtaLabel.trim() || 'Shop Now',
                      imageUrl: bImageUrl.trim() || undefined,
                      placement: bPlacement,
                      targetType: 'campaign',
                      targetValue: bTargetValue,
                      accentGradient:
                        prevBanner?.accentGradient ||
                        (bPlacement === 'secondary'
                          ? 'from-[#0A5E42] via-[#10B981] to-[#FF7A18]'
                          : 'from-[#064E3B] via-[#0F763B] to-[#22C55E]'),
                      sortOrder: prevBanner?.sortOrder ?? existing.length + 1,
                      startsAtMs,
                      endsAtMs,
                      active: bActive,
                    };
                    const updatedBanners = bEditId
                      ? existing.map((b) => (b.id === bEditId ? nextBanner : b))
                      : [nextBanner, ...existing];
                    await handleSaveConfig({ banners: updatedBanners });
                    setBEditId(null);
                    setBTitle('');
                    setBSubtitle('');
                    setBDiscountBadge('');
                    setBCtaLabel('Shop Now');
                    setBImageUrl('');
                    setBStartsAt('');
                    setBEndsAt('');
                    setBActive(true);
                    onCatalogChanged?.();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Unable to save banner.');
                  } finally {
                    setSavingBanner(false);
                  }
                }}
                className="rounded-xl bg-[#32E36E] px-4 py-2 font-extrabold text-[#06281E] disabled:opacity-50"
              >
                {savingBanner ? 'Saving...' : bEditId ? 'Save Banner' : 'Add Banner'}
              </button>
            </div>

            <div className="space-y-2 border-t border-[#202C33] pt-3">
              <h4 className="font-bold text-white">Configured Banners ({(draftConfig.banners || []).length})</h4>
              {(draftConfig.banners || []).length === 0 ? (
                <p className="text-[#8696A0]">No banners configured yet.</p>
              ) : (
                (draftConfig.banners || []).map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#2A3942] bg-[#0B141A] p-3"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {b.imageUrl && (
                        <img
                          src={b.imageUrl}
                          alt={b.title}
                          referrerPolicy="no-referrer"
                          className="h-10 w-16 shrink-0 rounded-lg object-cover border border-[#2A3942]"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="truncate text-white">{b.title}</strong>
                          <span className="rounded bg-[#202C33] px-1.5 py-0.5 text-[9.5px] font-bold uppercase text-sky-300">
                            {b.placement === 'secondary' ? 'Secondary' : 'Hero'}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                              b.active ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {b.active ? 'ACTIVE' : 'HIDDEN'}
                          </span>
                        </div>
                        <p className="truncate text-[10.5px] text-[#8696A0]">
                          {b.discountBadge ? `${b.discountBadge} · ` : ''}{b.subtitle || 'No subtitle'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const next = (draftConfig.banners || []).map((x) =>
                            x.id === b.id ? { ...x, active: !x.active } : x
                          );
                          await handleSaveConfig({ banners: next });
                          onCatalogChanged?.();
                        }}
                        className="rounded-lg border border-[#2A3942] px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        {b.active ? 'Hide' : 'Show'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBEditId(b.id);
                          setBTitle(b.title);
                          setBSubtitle(b.subtitle || '');
                          setBDiscountBadge(b.discountBadge || '');
                          setBCtaLabel(b.ctaLabel || 'Shop Now');
                          setBImageUrl(b.imageUrl || '');
                          setBPlacement(b.placement === 'secondary' ? 'secondary' : 'hero');
                          setBTargetValue(b.targetValue || 'deals');
                          setBStartsAt(toDatetimeLocalValue(b.startsAtMs));
                          setBEndsAt(toDatetimeLocalValue(b.endsAtMs));
                          setBActive(b.active);
                        }}
                        className="rounded-lg border border-[#2A3942] px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = (draftConfig.banners || []).filter((x) => x.id !== b.id);
                          await handleSaveConfig({ banners: next });
                          onCatalogChanged?.();
                        }}
                        className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] text-rose-300"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Section Order & Visibility Manager */}
          <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs lg:col-span-5">
            <div className="border-b border-[#202C33] pb-2.5">
              <h3 className="text-sm font-bold text-white">Section Order &amp; Visibility</h3>
              <p className="text-[11px] text-[#8696A0]">
                Reorder or hide homepage blocks live for all shoppers.
              </p>
            </div>
            {(() => {
              const allIds = HOME_SECTION_META.map((s) => s.id);
              const rawOrder = Array.isArray(draftConfig.homepageSectionOrder) ? draftConfig.homepageSectionOrder : [];
              const currentOrder = [
                ...rawOrder.filter((id) => allIds.includes(id)),
                ...allIds.filter((id) => !rawOrder.includes(id)),
              ];
              const enabledMap = draftConfig.enabledHomeSections || {};

              const moveSection = (idx: number, dir: -1 | 1) => {
                const target = idx + dir;
                if (target < 0 || target >= currentOrder.length) return;
                const copy = [...currentOrder];
                [copy[idx], copy[target]] = [copy[target], copy[idx]];
                setDraftConfig((prev) => (prev ? { ...prev, homepageSectionOrder: copy } : prev));
              };

              const toggleSection = (id: string) => {
                const nextEnabled = { ...enabledMap, [id]: enabledMap[id] === false };
                setDraftConfig((prev) => (prev ? { ...prev, enabledHomeSections: nextEnabled } : prev));
              };

              return (
                <div className="space-y-2">
                  {currentOrder.map((id, idx) => {
                    const meta = HOME_SECTION_META.find((m) => m.id === id);
                    if (!meta) return null;
                    const enabled = enabledMap[id] !== false;
                    return (
                      <div
                        key={id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#2A3942] bg-[#0B141A] p-2.5"
                      >
                        <label className="flex min-w-0 flex-1 items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={() => toggleSection(id)}
                            className="mt-0.5"
                          />
                          <div className="min-w-0">
                            <p className={`truncate font-bold ${enabled ? 'text-white' : 'text-[#8696A0] line-through'}`}>
                              {meta.label}
                            </p>
                            <p className="truncate text-[10.5px] text-[#8696A0]">{meta.desc}</p>
                          </div>
                        </label>
                        <div className="flex shrink-0 gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveSection(idx, -1)}
                            aria-label={`Move ${meta.label} up`}
                            className="rounded-lg border border-[#2A3942] p-1 text-white disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === currentOrder.length - 1}
                            onClick={() => moveSection(idx, 1)}
                            aria-label={`Move ${meta.label} down`}
                            className="rounded-lg border border-[#2A3942] p-1 text-white disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    onClick={async () => {
                      await handleSaveConfig({
                        homepageSectionOrder: currentOrder,
                        enabledHomeSections: enabledMap,
                      });
                      onCatalogChanged?.();
                    }}
                    className="mt-2 w-full rounded-xl bg-[#32E36E] px-4 py-2.5 text-xs font-extrabold text-[#06281E] hover:bg-[#49EB7E]"
                  >
                    Save Homepage Layout
                  </button>
                </div>
              );
            })()}
          </div>
          <div className="lg:col-span-12">
            <MarketplaceAdminAdsCard
              draftConfig={draftConfig}
              products={data.products || []}
              sellers={data.sellers || []}
              categories={draftConfig.categories || []}
              onSaveConfig={handleSaveConfig}
              onCatalogChanged={onCatalogChanged}
              onError={(m) => setErr(m)}
            />
          </div>
          <div className="lg:col-span-12">
            <MarketplaceExperienceAndInvoicesCard
              draftConfig={draftConfig}
              setDraftConfig={setDraftConfig}
              onSaveConfig={handleSaveConfig}
              onOpenInvoice={(orderId, mode = 'invoice') =>
                setInvoiceTarget({ orderId, mode })
              }
              onVerifyOrder={(code) => setVerifyOrderCode(code)}
            />
          </div>
        </div>
      )}

      {tab === 'disputes' && (
        <div className="space-y-4">
          {data.disputes.map((d) => (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
              <div>
                <p className="font-bold text-white">{d.productName} • {d.orderId} ({d.status})</p>
                <p className="text-[#8696A0]">{d.type}: {d.reason}</p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={async () => { await resolveAdminDispute(d.id, { resolution: 'approved_refund', note: 'Approved by Admin.', refundAmountBdt: d.requestedAmountBdt }); flash('Refund processed.'); void refresh(); }} className="rounded-lg bg-[#25D366] px-3 py-1.5 font-bold text-[#0B141A]">Approve Refund</button>
                <button type="button" onClick={async () => { await resolveAdminDispute(d.id, { resolution: 'rejected', note: 'Insufficient evidence.' }); flash('Dispute rejected.'); void refresh(); }} className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-rose-300">Reject</button>
              </div>
            </div>
          ))}
          {data.reviews.filter((r) => r.flaggedFake).map((r) => (
            <div key={r.id} className="flex items-center justify-between rounded-2xl border border-amber-500/30 bg-[#111B21] p-4 text-xs">
              <span><strong>Flagged Review:</strong> {r.comment}</span>
              <button type="button" onClick={async () => { await moderateAdminReview(r.id, { status: 'removed' }); void refresh(); }} className="rounded-lg bg-rose-600 px-3 py-1 font-bold text-white">Remove</button>
            </div>
          ))}
        </div>
      )}

      {tab === 'buyers' && (() => {
        const allBuyers = data.buyers || [];
        const q = buyerSearch.trim().toLowerCase();
        const filtered = q
          ? allBuyers.filter((b) =>
              b.displayName.toLowerCase().includes(q) ||
              b.email.toLowerCase().includes(q) ||
              b.uid.toLowerCase().includes(q)
            )
          : allBuyers;
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <div>
                <h3 className="text-sm font-bold text-white">Marketplace Buyers ({allBuyers.length})</h3>
                <p className="text-xs text-[#8696A0]">
                  View registered buyer activity, total spend, orders, reward points, and seller status. Private messages and passwords are never exposed.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8696A0]" />
                <input
                  value={buyerSearch}
                  onChange={(e) => setBuyerSearch(e.target.value)}
                  placeholder="Search buyer name, email or UID..."
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] py-2 pl-8 pr-3 text-xs text-white placeholder:text-[#8696A0] outline-none focus:border-[#F85606]"
                />
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-8 text-center text-xs text-[#8696A0]">
                No marketplace buyers found yet.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[#2A3942] bg-[#111B21]">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="border-b border-[#2A3942] bg-[#0B141A]/60 text-[11px] uppercase tracking-wide text-[#8696A0]">
                    <tr>
                      <th className="px-4 py-3">Buyer</th>
                      <th className="px-4 py-3">Orders</th>
                      <th className="px-4 py-3">Total Spent</th>
                      <th className="px-4 py-3">Points</th>
                      <th className="px-4 py-3">Saved</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Last Active</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#202C33]">
                    {filtered.map((b) => (
                      <tr key={b.uid} className="hover:bg-[#202C33]/40">
                        <td className="px-4 py-3">
                          <p className="font-bold text-white">{b.displayName}</p>
                          <p className="text-[11px] text-[#8696A0]">{b.email || b.uid}</p>
                        </td>
                        <td className="px-4 py-3 font-semibold tabular-nums text-white">{b.ordersCount}</td>
                        <td className="px-4 py-3 font-bold tabular-nums text-[#F85606]">৳{b.totalSpentBdt.toLocaleString()}</td>
                        <td className="px-4 py-3 tabular-nums text-slate-300">{b.rewardPoints}</td>
                        <td className="px-4 py-3 tabular-nums text-[#8696A0]">
                          {b.wishlistCount} wishlist • {b.followedStoresCount} stores
                        </td>
                        <td className="px-4 py-3">
                          {b.isSeller ? (
                            <span className="rounded-md bg-[#F85606]/20 px-2 py-0.5 text-[10px] font-bold uppercase text-[#FF945E]">
                              Buyer + Seller ({b.sellerStatus || 'pending'})
                            </span>
                          ) : (
                            <span className="rounded-md bg-[#202C33] px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-300">
                              Buyer
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[11px] text-[#8696A0]">
                          {b.updatedAtMs ? new Date(b.updatedAtMs).toLocaleDateString() : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {tab === 'payouts' && (
        <div className="space-y-3 text-xs">
          <h3 className="text-sm font-bold text-white">Seller Withdrawal Requests ({proOverview?.sellerWithdrawals.length || 0})</h3>
          {!proOverview || proOverview.sellerWithdrawals.length === 0 ? (
            <p className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-8 text-center text-[#8696A0]">
              No seller withdrawal requests yet.
            </p>
          ) : (
            proOverview.sellerWithdrawals.map((w) => (
              <div key={w.id} className="space-y-2.5 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-white">
                      {w.sellerStoreName} · <span className="text-[#25D366] tabular-nums">৳{w.amountBdt}</span> via{' '}
                      <span className="uppercase">{w.method}</span>
                    </p>
                    <p className="text-[#8696A0]">
                      Account: {w.accountDetails} · Status:{' '}
                      <strong className={`uppercase ${w.status === 'paid' ? 'text-[#25D366]' : w.status === 'rejected' ? 'text-rose-400' : 'text-amber-300'}`}>
                        {w.status}
                      </strong>{' '}
                      · Requested {new Date(w.createdAtMs).toLocaleString()}
                    </p>
                    {w.transactionReference && (
                      <p className="mt-0.5 font-mono text-[11px] text-[#25D366]">
                        Tx Ref: {w.transactionReference}
                        {w.paidAtMs ? ` · Paid ${new Date(w.paidAtMs).toLocaleString()}` : ''}
                        {w.processedByEmail ? ` · By ${w.processedByEmail}` : ''}
                      </p>
                    )}
                    {w.adminNote && <p className="text-[11px] text-slate-300">Note: {w.adminNote}</p>}
                  </div>
                </div>
                {w.status === 'pending' && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[#202C33] pt-2.5">
                    <input
                      value={wdTxRefs[w.id] || ''}
                      onChange={(e) => setWdTxRefs((prev) => ({ ...prev, [w.id]: e.target.value }))}
                      placeholder="Transaction Reference ID * (e.g. TrxID / Bank Ref)"
                      className="min-w-[200px] flex-1 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-1.5 font-mono text-white"
                    />
                    <input
                      value={wdNotes[w.id] || ''}
                      onChange={(e) => setWdNotes((prev) => ({ ...prev, [w.id]: e.target.value }))}
                      placeholder="Admin note (optional)"
                      className="min-w-[160px] flex-1 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-1.5 text-white"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const txRef = (wdTxRefs[w.id] || '').trim();
                        if (txRef.length < 3) {
                          setErr('Enter a valid payout Transaction Reference ID before approving.');
                          return;
                        }
                        try {
                          await decideAdminSellerWithdrawal(
                            w.id,
                            'approve',
                            (wdNotes[w.id] || '').trim() || 'Paid via real Taka',
                            txRef
                          );
                          flash(`Seller withdrawal marked as Paid (Ref: ${txRef}).`);
                          void refresh();
                        } catch (e) {
                          setErr(e instanceof Error ? e.message : 'Approval failed.');
                        }
                      }}
                      className="rounded-lg bg-[#25D366] px-3 py-1.5 font-bold text-[#0B141A]"
                    >
                      Approve &amp; Mark Paid
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await decideAdminSellerWithdrawal(
                            w.id,
                            'reject',
                            (wdNotes[w.id] || '').trim() || 'Invalid payout account'
                          );
                          flash('Withdrawal rejected & balance restored to seller.');
                          void refresh();
                        } catch (e) {
                          setErr(e instanceof Error ? e.message : 'Rejection failed.');
                        }
                      }}
                      className="rounded-lg border border-rose-500/40 px-3 py-1.5 font-semibold text-rose-300"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'coins' && (
        <div className="space-y-4 text-xs">
          <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-5">
            <h3 className="text-sm font-bold text-white">NEXUS Coins &amp; Rewards Policy</h3>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={draftConfig.coinsEnabled !== false} onChange={(e) => setDraftConfig({ ...draftConfig, coinsEnabled: e.target.checked })} />
                Enable NEXUS Coins Program
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={draftConfig.allowCoinCheckout !== false} onChange={(e) => setDraftConfig({ ...draftConfig, allowCoinCheckout: e.target.checked })} />
                Allow Coins Checkout Redemption
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="space-y-1">
                <span className="text-[#8696A0]">Coins per ৳100 spent</span>
                <input type="number" value={draftConfig.coinsPer100Bdt ?? 10} onChange={(e) => setDraftConfig({ ...draftConfig, coinsPer100Bdt: Number(e.target.value) })} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">BDT per 1 Coin</span>
                <input type="number" step="0.1" value={draftConfig.coinValueBdt ?? 0.5} onChange={(e) => setDraftConfig({ ...draftConfig, coinValueBdt: Number(e.target.value) })} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Max Checkout %</span>
                <input type="number" value={draftConfig.maxCoinCheckoutPercent ?? 20} onChange={(e) => setDraftConfig({ ...draftConfig, maxCoinCheckoutPercent: Number(e.target.value) })} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Daily Check-in Base</span>
                <input type="number" value={draftConfig.dailyCheckinBaseCoins ?? 10} onChange={(e) => setDraftConfig({ ...draftConfig, dailyCheckinBaseCoins: Number(e.target.value) })} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              </label>
            </div>
            <button type="button" onClick={() => void handleSaveConfig()} className="rounded-xl bg-[#25D366] px-4 py-2 font-bold text-[#0B141A]">
              Save Coin Settings
            </button>
          </div>

          <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-5">
            <h3 className="text-sm font-bold text-white">Manual Coin Adjustment</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <input value={coinAdjUid} onChange={(e) => setCoinAdjUid(e.target.value)} placeholder="Target User UID" className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              <input type="number" value={coinAdjAmt} onChange={(e) => setCoinAdjAmt(e.target.value)} placeholder="+100 or -50" className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              <input value={coinAdjReason} onChange={(e) => setCoinAdjReason(e.target.value)} placeholder="Reason" className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await adjustAdminUserCoins({ uid: coinAdjUid.trim(), amount: Number(coinAdjAmt), reason: coinAdjReason.trim() });
                    flash('User coins adjusted.');
                    setCoinAdjReason('');
                    void refresh();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Coin adjust failed.');
                  }
                }}
                className="rounded-xl bg-[#25D366] px-4 py-2 font-bold text-[#0B141A]"
              >
                Apply Coins
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <h4 className="font-bold text-white">Top Coin Holders ({proOverview?.coinHolders.length || 0})</h4>
              {(proOverview?.coinHolders || []).map((h) => (
                <div key={h.uid} className="flex items-center justify-between rounded-xl bg-[#0B141A] px-3 py-2">
                  <span className="font-mono text-[#8696A0]">{h.uid} (Streak D{h.streakDays})</span>
                  <span className="font-bold text-amber-300">{h.balance} Coins</span>
                </div>
              ))}
            </div>
            <div className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <h4 className="font-bold text-white">Recent Coin Ledger ({proOverview?.coinTransactions.length || 0})</h4>
              {(proOverview?.coinTransactions || []).slice(0, 20).map((t) => (
                <div key={t.id} className="flex items-center justify-between rounded-xl bg-[#0B141A] px-3 py-2">
                  <span className="truncate pr-2">{t.description}</span>
                  <span className={`font-bold ${t.amount >= 0 ? 'text-[#25D366]' : 'text-rose-400'}`}>
                    {t.amount >= 0 ? `+${t.amount}` : t.amount}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'affiliates' && (
        <div className="space-y-4 text-xs">
          <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-5">
            <h3 className="text-sm font-bold text-white">Affiliate Program Settings</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex items-center gap-2 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2">
                <input type="checkbox" checked={draftConfig.affiliateEnabled !== false} onChange={(e) => setDraftConfig({ ...draftConfig, affiliateEnabled: e.target.checked })} />
                Enable Affiliate Program
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Commission (%)</span>
                <input type="number" value={draftConfig.affiliateCommissionPercent ?? 5} onChange={(e) => setDraftConfig({ ...draftConfig, affiliateCommissionPercent: Number(e.target.value) })} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Min Withdrawal (BDT)</span>
                <input type="number" value={draftConfig.affiliateMinWithdrawBdt ?? 500} onChange={(e) => setDraftConfig({ ...draftConfig, affiliateMinWithdrawBdt: Number(e.target.value) })} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              </label>
            </div>
            <button type="button" onClick={() => void handleSaveConfig()} className="rounded-xl bg-[#25D366] px-4 py-2 font-bold text-[#0B141A]">
              Save Affiliate Settings
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <h4 className="font-bold text-white">Affiliate Withdrawal Queue ({proOverview?.affiliateWithdrawals.length || 0})</h4>
              {(proOverview?.affiliateWithdrawals || []).map((w) => (
                <div key={w.id} className="space-y-2 rounded-xl bg-[#0B141A] p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">{w.displayName} · ৳{w.amountBdt}</span>
                    <span className="uppercase font-bold text-amber-300">{w.status}</span>
                  </div>
                  <p className="text-[#8696A0]">{w.method.toUpperCase()} · {w.accountDetails}</p>
                  {w.status === 'pending' && (
                    <div className="flex gap-2">
                      <button type="button" onClick={async () => { await decideAdminAffiliateWithdrawal(w.id, 'approve', 'Paid'); flash('Affiliate payout marked paid!'); void refresh(); }} className="rounded-lg bg-[#25D366] px-3 py-1 font-bold text-[#0B141A]">Mark Paid</button>
                      <button type="button" onClick={async () => { await decideAdminAffiliateWithdrawal(w.id, 'reject', 'Rejected'); flash('Affiliate payout rejected.'); void refresh(); }} className="rounded-lg border border-rose-500/40 px-3 py-1 text-rose-300">Reject</button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <h4 className="font-bold text-white">Registered Affiliates ({proOverview?.affiliates.length || 0})</h4>
              {(proOverview?.affiliates || []).map((a) => (
                <div key={a.uid} className="flex items-center justify-between rounded-xl bg-[#0B141A] p-3">
                  <div>
                    <p className="font-bold text-white">{a.displayName} · <span className="font-mono text-[#25D366]">{a.referralCode}</span></p>
                    <p className="text-[#8696A0]">{a.totalClicks} clicks · {a.totalConversions} orders</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-[#25D366]">Avail: ৳{a.availableEarningsBdt}</p>
                    <p className="text-[#8696A0]">Pend: ৳{a.pendingEarningsBdt}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'mall_live' && (
        <div className="space-y-4 text-xs">
          <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-5">
            <h3 className="text-sm font-bold text-white">Gift Center, Live Shopping, AI &amp; Maintenance Controls</h3>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={draftConfig.giftCenterEnabled !== false} onChange={(e) => setDraftConfig({ ...draftConfig, giftCenterEnabled: e.target.checked })} />
                Gift Center Enabled
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={draftConfig.liveShoppingEnabled !== false} onChange={(e) => setDraftConfig({ ...draftConfig, liveShoppingEnabled: e.target.checked })} />
                Live Shopping Enabled
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={draftConfig.aiShoppingEnabled !== false} onChange={(e) => setDraftConfig({ ...draftConfig, aiShoppingEnabled: e.target.checked })} />
                AI Shopping &amp; Visual Search Enabled
              </label>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[#8696A0]">Gift Wrapping Fee (BDT)</span>
                <input type="number" value={draftConfig.giftWrapFeeBdt ?? 50} onChange={(e) => setDraftConfig({ ...draftConfig, giftWrapFeeBdt: Number(e.target.value) })} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Maintenance Banner Message</span>
                <input value={draftConfig.maintenanceMessage || ''} onChange={(e) => setDraftConfig({ ...draftConfig, maintenanceMessage: e.target.value })} className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2" />
              </label>
            </div>
            <button type="button" onClick={() => void handleSaveConfig()} className="rounded-xl bg-[#25D366] px-4 py-2 font-bold text-[#0B141A]">
              Save Feature Controls
            </button>
          </div>

          <div className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
            <h4 className="font-bold text-white">Seller Official Mall &amp; Live Shopping Permissions</h4>
            {data.sellers.filter((s) => s.status === 'approved').map((s) => (
              <div key={s.sellerId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0B141A] p-3">
                <div>
                  <p className="font-bold text-white">{s.storeName}</p>
                  <p className="text-[#8696A0]">Official Mall: {s.isOfficialStore ? 'YES' : 'No'} · Live Shopping: {s.liveShoppingApproved ? 'Approved' : 'Restricted'}</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={async () => { await updateAdminSeller(s.sellerId, { isOfficialStore: !s.isOfficialStore }); flash('Updated Official Mall status.'); void refresh(); }} className="rounded-lg border border-[#2A3942] px-3 py-1 font-semibold">
                    {s.isOfficialStore ? 'Remove Official' : 'Grant Official Mall'}
                  </button>
                  <button type="button" onClick={async () => { await updateAdminSeller(s.sellerId, { liveShoppingApproved: !s.liveShoppingApproved }); flash('Updated Live Shopping permission.'); void refresh(); }} className={`rounded-lg px-3 py-1 font-bold ${s.liveShoppingApproved ? 'bg-amber-500/20 text-amber-300' : 'bg-[#25D366] text-[#0B141A]'}`}>
                    {s.liveShoppingApproved ? 'Revoke Live' : 'Approve Live'}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
            <h4 className="font-bold text-white">Live Shopping Sessions ({proOverview?.liveSessions.length || 0})</h4>
            {(proOverview?.liveSessions || []).map((ls) => (
              <div key={ls.sessionId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0B141A] p-3">
                <div>
                  <p className="font-bold text-white">{ls.title} · {ls.sellerStoreName}</p>
                  <p className="text-[#8696A0]">Status: <strong className={ls.status === 'live' ? 'text-rose-400' : 'text-slate-400'}>{ls.status.toUpperCase()}</strong> · Viewers: {ls.viewerCount} · Likes: {ls.likesCount}</p>
                </div>
                {ls.status === 'live' && (
                  <button type="button" onClick={async () => { await endLiveSession(ls.sessionId); flash('Live session force-ended.'); void refresh(); }} className="rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white">
                    End Stream
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'fraud' && (
        <div className="space-y-3 text-xs">
          <h3 className="text-sm font-bold text-white">Fraud Alerts &amp; Product Reports ({proOverview?.fraudAlerts.length || 0})</h3>
          {!proOverview || proOverview.fraudAlerts.length === 0 ? (
            <p className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-8 text-center text-[#8696A0]">
              No open fraud alerts or product reports.
            </p>
          ) : (
            proOverview.fraudAlerts.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${f.severity === 'high' ? 'bg-rose-600 text-white' : 'bg-amber-500/20 text-amber-300'}`}>
                      {f.severity}
                    </span>
                    <span className="font-bold text-white">{f.title}</span>
                    <span className="rounded bg-[#202C33] px-2 py-0.5 text-[10px] uppercase text-[#8696A0]">{f.status}</span>
                  </div>
                  <p className="text-[#8696A0]">{f.details}</p>
                </div>
                {f.status !== 'resolved' && f.status !== 'dismissed' && (
                  <div className="flex gap-2">
                    <button type="button" onClick={async () => { await updateAdminFraudAlert(f.id, 'investigating', 'Admin investigating'); flash('Marked Investigating.'); void refresh(); }} className="rounded-lg border border-amber-500/40 px-2.5 py-1 text-amber-300">Investigate</button>
                    <button type="button" onClick={async () => { await updateAdminFraudAlert(f.id, 'resolved', 'Resolved by Admin'); flash('Alert resolved.'); void refresh(); }} className="rounded-lg bg-[#25D366] px-2.5 py-1 font-bold text-[#0B141A]">Resolve</button>
                    <button type="button" onClick={async () => { await updateAdminFraudAlert(f.id, 'dismissed', 'Dismissed'); flash('Alert dismissed.'); void refresh(); }} className="rounded-lg border border-[#2A3942] px-2.5 py-1 text-[#8696A0]">Dismiss</button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'blocklist' && (
        <MarketplaceBlocklistPanel onToast={flash} onAuditChanged={() => void refresh()} />
      )}

      {tab === 'audit' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
            <h3 className="text-sm font-bold text-white">Immutable Financial Ledger</h3>
            {data.ledger.length === 0 ? <p className="text-[#8696A0]">No ledger entries yet.</p> : data.ledger.slice(0, 30).map((l) => (
              <div key={l.id} className="flex justify-between rounded-xl bg-[#0B141A] p-2.5">
                <span className="truncate pr-2">{l.description}</span>
                <span className="font-mono font-bold text-[#25D366] tabular-nums">৳{l.netEffectBdt}</span>
              </div>
            ))}
          </div>
          <div className="space-y-2 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs">
            <h3 className="text-sm font-bold text-white">Security & Action Audit Logs</h3>
            {data.auditLogs.length === 0 ? <p className="text-[#8696A0]">No audit events yet.</p> : data.auditLogs.slice(0, 30).map((a) => (
              <div key={a.id} className="rounded-xl bg-[#0B141A] p-2.5">
                <p className="font-semibold text-white">{a.action} • {a.actorEmail}</p>
                <p className="text-[#8696A0]">{a.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {trackerTarget && (
        <MarketplaceOrderTrackerModal
          orderId={trackerTarget.orderId}
          initialGroupId={trackerTarget.groupId}
          onClose={() => setTrackerTarget(null)}
          onToast={(m) => flash(m)}
        />
      )}

      {invoiceTarget && (
        <MarketplaceInvoiceModal
          orderId={invoiceTarget.orderId}
          groupId={invoiceTarget.groupId}
          initialMode={invoiceTarget.mode || 'invoice'}
          onClose={() => setInvoiceTarget(null)}
          onToast={(m) => flash(m)}
          onTrackOrder={(oid, gid) => setTrackerTarget({ orderId: oid, groupId: gid })}
          onVerifyOrder={(code) => setVerifyOrderCode(code)}
        />
      )}

      {verifyOrderCode && (
        <MarketplaceOrderVerifyModal
          initialCode={verifyOrderCode}
          onClose={() => setVerifyOrderCode(null)}
          onOpenInvoice={(oid) => setInvoiceTarget({ orderId: oid, mode: 'invoice' })}
        />
      )}

      {manualAssignTarget && (
        <div className="fixed inset-0 z-[140] flex items-center justify-center overflow-y-auto ios-scroll bg-black/75 p-4">
          <div className="my-auto max-h-[90dvh] w-full max-w-lg space-y-4 overflow-y-auto ios-scroll rounded-3xl border border-[#2A3942] bg-[#111B21] p-5 text-xs text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#202C33] pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-white">Courier &amp; Delivery Man Assignment</h3>
                <p className="text-[11px] text-[#8696A0]">
                  {manualAssignTarget.orderId} · {manualAssignTarget.groupId} · {manualAssignTarget.storeName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualAssignTarget(null)}
                className="rounded-lg border border-[#2A3942] px-2.5 py-1 text-[11px] text-[#8696A0]"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[#8696A0]">Delivery Man Name *</span>
                <input
                  value={maName}
                  onChange={(e) => setMaName(e.target.value)}
                  placeholder="Full name"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none focus:border-[#25D366]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Verified Phone Number *</span>
                <input
                  value={maPhone}
                  onChange={(e) => setMaPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none focus:border-[#25D366]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Courier Company *</span>
                <select
                  value={maCourier}
                  onChange={(e) => setMaCourier(e.target.value)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none focus:border-[#25D366]"
                >
                  <option value="Pathao Courier">Pathao Courier</option>
                  <option value="Steadfast">Steadfast</option>
                  <option value="RedX">RedX</option>
                  <option value="NEXUS Delivery">NEXUS Delivery</option>
                  <option value="eCourier">eCourier</option>
                  <option value="Sundarban Courier">Sundarban Courier</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Tracking ID</span>
                <input
                  value={maTracking}
                  onChange={(e) => setMaTracking(e.target.value)}
                  placeholder="Consignment / Tracking #"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 font-mono text-white outline-none focus:border-[#25D366]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Delivery Assignment ID</span>
                <input
                  value={maAssignId}
                  onChange={(e) => setMaAssignId(e.target.value)}
                  placeholder="Auto-generated if empty"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 font-mono text-white outline-none focus:border-[#25D366]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#8696A0]">Expected Delivery Date</span>
                <input
                  type="date"
                  value={maExpectedDate}
                  onChange={(e) => setMaExpectedDate(e.target.value)}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none focus:border-[#25D366]"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-[#8696A0]">Delivery Notes</span>
              <textarea
                rows={2}
                value={maNotes}
                onChange={(e) => setMaNotes(e.target.value)}
                placeholder="Instructions for buyer or hub..."
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white outline-none focus:border-[#25D366]"
              />
            </label>
            <label className="flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={maOutNow}
                onChange={(e) => setMaOutNow(e.target.checked)}
              />
              <span>Mark status as <strong>Out for Delivery</strong> now (shares rider phone with buyer)</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setManualAssignTarget(null)}
                className="rounded-xl border border-[#2A3942] px-4 py-2 font-semibold text-[#8696A0]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingMa}
                onClick={async () => {
                  if (!maName.trim() || !maPhone.trim()) {
                    setErr('Delivery man name and verified phone number are required.');
                    return;
                  }
                  setSavingMa(true);
                  try {
                    await assignAdminDeliveryManual(manualAssignTarget.groupId, {
                      deliveryManName: maName.trim(),
                      deliveryManPhone: maPhone.trim(),
                      courierName: maCourier,
                      trackingNumber: maTracking.trim() || undefined,
                      deliveryAssignmentId: maAssignId.trim() || undefined,
                      expectedDeliveryDate: maExpectedDate || undefined,
                      deliveryNotes: maNotes.trim() || undefined,
                      markOutForDelivery: maOutNow,
                    });
                    flash('Courier & delivery man assigned and audited.');
                    setManualAssignTarget(null);
                    void refresh();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Unable to save assignment.');
                  } finally {
                    setSavingMa(false);
                  }
                }}
                className="rounded-xl bg-[#25D366] px-5 py-2 font-bold text-[#0B141A] disabled:opacity-50"
              >
                {savingMa ? 'Saving...' : 'Save Assignment'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
