import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import { getServerDataFilePath, resolveServerDir } from './serverDataDir.ts';
import { syncMarketplaceEntityToFirestoreRest, syncProductToFirestoreRest } from './serverMarketplaceFirestore.ts';
import type {
  MarketplaceBuyerRestrictionRecord,
  MarketplaceCancellationAppeal,
  MarketplaceCancellationReasonCategory,
  MarketplaceCancellationRecord,
  MarketplaceOrder,
  MarketplaceProduct,
  MarketplaceProtectionConfig,
  MarketplaceReview,
  MarketplaceReviewBreakdown,
  MarketplaceReviewSortFilter,
  MarketplaceSeller,
  MarketplaceSellerPublicContact,
  MarketplaceSocialLinkItem,
} from './src/types/marketplace.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

function getProtectionStoreFile(): string {
  return (
    process.env.MARKETPLACE_PROTECTION_STORE_FILE?.trim() ||
    getServerDataFilePath('.marketplace-protection-store.json', __dirname)
  );
}

interface PersistedProtectionStore {
  config: MarketplaceProtectionConfig;
  records: Record<string, MarketplaceBuyerRestrictionRecord>;
}

const DEFAULT_PROTECTION_CONFIG: MarketplaceProtectionConfig = {
  autoRestrictEnabled: true,
  cancellationThreshold: 5,
  defaultRestrictionDays: 14,
  updatedAtMs: Date.now(),
};

let cachedProtectionStore: PersistedProtectionStore | null = null;
let cachedProtectionPath = '';

function createEmptyProtectionStore(): PersistedProtectionStore {
  return {
    config: { ...DEFAULT_PROTECTION_CONFIG, updatedAtMs: Date.now() },
    records: {},
  };
}

function loadProtectionStore(): PersistedProtectionStore {
  const filePath = getProtectionStoreFile();
  if (cachedProtectionStore && cachedProtectionPath === filePath) {
    return cachedProtectionStore;
  }
  cachedProtectionPath = filePath;
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedProtectionStore>;
      cachedProtectionStore = {
        config: {
          autoRestrictEnabled: parsed.config?.autoRestrictEnabled !== false,
          cancellationThreshold: Math.max(1, Math.min(50, Math.floor(Number(parsed.config?.cancellationThreshold ?? 5)))),
          defaultRestrictionDays: Math.max(0, Math.min(365, Math.floor(Number(parsed.config?.defaultRestrictionDays ?? 14)))),
          updatedAtMs: Number(parsed.config?.updatedAtMs || Date.now()),
          updatedByUid: parsed.config?.updatedByUid,
        },
        records: parsed.records && typeof parsed.records === 'object' ? parsed.records : {},
      };
      return cachedProtectionStore;
    }
  } catch {
    // fallback to clean store
  }
  cachedProtectionStore = createEmptyProtectionStore();
  return cachedProtectionStore;
}

function saveProtectionStore(store: PersistedProtectionStore): void {
  const filePath = getProtectionStoreFile();
  cachedProtectionStore = store;
  cachedProtectionPath = filePath;
  try {
    const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(store), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    console.warn('[ProtectionStore] Save failed:', err instanceof Error ? err.message : String(err));
  }
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function safeStr(val: unknown, maxLen = 300): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

export function normalizePhoneSafe(raw: unknown): string {
  const s = safeStr(raw, 32);
  if (!s) return '';
  const cleaned = s.replace(/[^\d+]/g, '');
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (digitsOnly.length < 7 || digitsOnly.length > 15) return '';
  return cleaned.startsWith('+') ? `+${digitsOnly}` : digitsOnly;
}

export function sanitizePlatformUrl(
  raw: unknown,
  allowedHosts?: string[]
): { valid: boolean; url: string; error?: string } {
  const input = safeStr(raw, 350);
  if (!input) return { valid: true, url: '' };
  const candidate = /^https?:\/\//i.test(input) ? input : `https://${input}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      return { valid: false, url: '', error: 'URL must use HTTPS.' };
    }
    const host = u.hostname.toLowerCase();
    if (!host || host.includes('..') || !host.includes('.')) {
      return { valid: false, url: '', error: 'Invalid website domain.' };
    }
    if (allowedHosts && allowedHosts.length > 0) {
      const matched = allowedHosts.some((h) => host === h || host.endsWith(`.${h}`));
      if (!matched) {
        return { valid: false, url: '', error: `Domain "${host}" is not valid for this platform.` };
      }
    }
    u.protocol = 'https:';
    return { valid: true, url: u.toString().slice(0, 350) };
  } catch {
    return { valid: false, url: '', error: 'Invalid URL format.' };
  }
}

export function sanitizePublicContactInput(
  raw: Record<string, unknown> | null | undefined
): { ok: true; contact: MarketplaceSellerPublicContact } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: true, contact: {} };

  const out: MarketplaceSellerPublicContact = {};
  const email = safeStr(raw.email, 140).toLowerCase();
  if (email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return { ok: false, error: 'Invalid contact email address.' };
    }
    out.email = email;
  }

  const rawWa = safeStr(raw.whatsappNumber, 32);
  if (rawWa) {
    const wa = normalizePhoneSafe(rawWa);
    if (!wa) return { ok: false, error: 'WhatsApp number must have 7–15 digits.' };
    out.whatsappNumber = wa;
  }

  const rawPhone = safeStr(raw.phone, 32);
  if (rawPhone) {
    const ph = normalizePhoneSafe(rawPhone);
    if (!ph) return { ok: false, error: 'Phone number must have 7–15 digits.' };
    out.phone = ph;
  }

  const messengerCheck = sanitizePlatformUrl(raw.messengerLink, ['m.me', 'messenger.com', 'facebook.com', 'fb.me']);
  if (!messengerCheck.valid) return { ok: false, error: `Messenger link: ${messengerCheck.error}` };
  if (messengerCheck.url) out.messengerLink = messengerCheck.url;

  const fbPageCheck = sanitizePlatformUrl(raw.facebookPageUrl, ['facebook.com', 'fb.com', 'fb.me']);
  if (!fbPageCheck.valid) return { ok: false, error: `Facebook Page URL: ${fbPageCheck.error}` };
  if (fbPageCheck.url) out.facebookPageUrl = fbPageCheck.url;

  const fbProfileCheck = sanitizePlatformUrl(raw.facebookProfileUrl, ['facebook.com', 'fb.com', 'fb.me']);
  if (!fbProfileCheck.valid) return { ok: false, error: `Facebook Profile URL: ${fbProfileCheck.error}` };
  if (fbProfileCheck.url) out.facebookProfileUrl = fbProfileCheck.url;

  const igCheck = sanitizePlatformUrl(raw.instagramUrl, ['instagram.com', 'instagr.am']);
  if (!igCheck.valid) return { ok: false, error: `Instagram URL: ${igCheck.error}` };
  if (igCheck.url) out.instagramUrl = igCheck.url;

  const tgCheck = sanitizePlatformUrl(raw.telegramUrl, ['t.me', 'telegram.me', 'telegram.org']);
  if (!tgCheck.valid) return { ok: false, error: `Telegram URL: ${tgCheck.error}` };
  if (tgCheck.url) out.telegramUrl = tgCheck.url;

  const ytCheck = sanitizePlatformUrl(raw.youtubeUrl, ['youtube.com', 'youtu.be']);
  if (!ytCheck.valid) return { ok: false, error: `YouTube URL: ${ytCheck.error}` };
  if (ytCheck.url) out.youtubeUrl = ytCheck.url;

  const webCheck = sanitizePlatformUrl(raw.websiteUrl);
  if (!webCheck.valid) return { ok: false, error: `Website URL: ${webCheck.error}` };
  if (webCheck.url) out.websiteUrl = webCheck.url;

  const addr = safeStr(raw.storeAddress, 240);
  if (addr) out.storeAddress = addr;

  if (Array.isArray(raw.additionalSocialLinks)) {
    const cleanLinks: MarketplaceSocialLinkItem[] = [];
    for (const item of raw.additionalSocialLinks.slice(0, 6)) {
      const label = safeStr((item as any)?.label, 40);
      const urlRes = sanitizePlatformUrl((item as any)?.url);
      if (!urlRes.valid) {
        return { ok: false, error: `Additional link "${label || 'social'}": ${urlRes.error}` };
      }
      if (label && urlRes.url) {
        cleanLinks.push({
          id: safeStr((item as any)?.id, 40) || genId('soc'),
          label,
          url: urlRes.url,
        });
      }
    }
    if (cleanLinks.length > 0) out.additionalSocialLinks = cleanLinks;
  }

  return { ok: true, contact: out };
}

export function isCancellationExemptFromBuyerPenalty(
  reasonCategory: MarketplaceCancellationReasonCategory | string | undefined,
  actorRole: 'buyer' | 'seller' | 'admin' | 'system',
  reasonText = ''
): { exempt: boolean; exemptReason?: string } {
  const cat = String(reasonCategory || '').toLowerCase();
  const text = String(reasonText || '').toLowerCase();

  if (actorRole === 'seller') {
    return { exempt: true, exemptReason: 'Seller-initiated cancellation or stock shortage (exempt from buyer penalty)' };
  }
  if (actorRole === 'system') {
    return { exempt: true, exemptReason: 'System-initiated cancellation (exempt from buyer penalty)' };
  }
  if (
    cat === 'seller_mistake' ||
    cat === 'out_of_stock' ||
    cat === 'courier_issue' ||
    cat === 'damaged_in_transit' ||
    cat === 'system_error'
  ) {
    const mapLabel: Record<string, string> = {
      seller_mistake: 'Seller mistake / wrong listing (exempt)',
      out_of_stock: 'Product unavailable / out of stock (exempt)',
      courier_issue: 'Courier logistics problem (exempt)',
      damaged_in_transit: 'Damaged or failed transit (exempt)',
      system_error: 'Verified system error (exempt)',
    };
    return { exempt: true, exemptReason: mapLabel[cat] || 'Verified external issue (exempt)' };
  }
  // Never penalize customers when explicit seller/courier fault was selected or recorded by admin
  if (
    actorRole === 'admin' &&
    (text.includes('out of stock') || text.includes('seller') || text.includes('courier') || text.includes('system'))
  ) {
    return { exempt: true, exemptReason: 'Verified seller/courier/system fault (exempt)' };
  }
  return { exempt: false };
}

function getOrCreateRestrictionRecord(
  pStore: PersistedProtectionStore,
  uid: string,
  displayName = 'Customer',
  email = '',
  avatarUrl?: string
): MarketplaceBuyerRestrictionRecord {
  if (!pStore.records[uid]) {
    pStore.records[uid] = {
      uid,
      displayName: safeStr(displayName, 80) || 'Customer',
      email: safeStr(email, 140),
      avatarUrl: safeStr(avatarUrl, 500) || undefined,
      totalOrders: 0,
      completedOrders: 0,
      totalCancelledOrders: 0,
      eligibleCancellationCount: 0,
      exemptCancellationCount: 0,
      status: 'active',
      autoRestricted: false,
      appeals: [],
      cancellationLogs: [],
      updatedAtMs: Date.now(),
    };
  }
  const rec = pStore.records[uid];
  if (displayName && displayName !== 'Customer') rec.displayName = safeStr(displayName, 80);
  if (email) rec.email = safeStr(email, 140);
  if (avatarUrl) rec.avatarUrl = safeStr(avatarUrl, 500);
  return rec;
}

function syncExpiryState(rec: MarketplaceBuyerRestrictionRecord): boolean {
  if (rec.status === 'restricted' && rec.restrictedUntilMs && Date.now() >= rec.restrictedUntilMs) {
    rec.status = 'active';
    rec.restrictionReason = undefined;
    rec.restrictedUntilMs = null;
    rec.updatedAtMs = Date.now();
    return true;
  }
  return false;
}

export function checkBuyerRestrictionStatus(uid: string): {
  restricted: boolean;
  status: 'active' | 'restricted' | 'blocked';
  reason?: string;
  restrictedAtMs?: number | null;
  restrictedUntilMs?: number | null;
  eligibleCancellationCount: number;
  exemptCancellationCount: number;
  threshold: number;
  autoRestrictEnabled: boolean;
  appeals: MarketplaceCancellationAppeal[];
  canAppeal: boolean;
} {
  const pStore = loadProtectionStore();
  const rec = pStore.records[uid];
  if (!rec) {
    return {
      restricted: false,
      status: 'active',
      eligibleCancellationCount: 0,
      exemptCancellationCount: 0,
      threshold: pStore.config.cancellationThreshold,
      autoRestrictEnabled: pStore.config.autoRestrictEnabled,
      appeals: [],
      canAppeal: false,
    };
  }
  if (syncExpiryState(rec)) {
    saveProtectionStore(pStore);
  }
  const restricted = rec.status === 'restricted' || rec.status === 'blocked';
  const hasPendingAppeal = rec.appeals.some((a) => a.status === 'pending');
  return {
    restricted,
    status: rec.status,
    reason: rec.restrictionReason,
    restrictedAtMs: rec.restrictedAtMs || null,
    restrictedUntilMs: rec.restrictedUntilMs || null,
    eligibleCancellationCount: rec.eligibleCancellationCount,
    exemptCancellationCount: rec.exemptCancellationCount,
    threshold: pStore.config.cancellationThreshold,
    autoRestrictEnabled: pStore.config.autoRestrictEnabled,
    appeals: rec.appeals.slice(0, 10),
    canAppeal: restricted && !hasPendingAppeal,
  };
}

export function assertBuyerNotRestricted(uid: string): void {
  const st = checkBuyerRestrictionStatus(uid);
  if (!st.restricted) return;
  const untilLabel = st.restrictedUntilMs ? ` until ${new Date(st.restrictedUntilMs).toLocaleDateString()}` : '';
  const err = new Error(
    st.status === 'blocked'
      ? `Your account is currently blocked from placing new orders${st.reason ? `: ${st.reason}` : '.'} You can continue browsing products and submit an appeal to Admin.`
      : `Ordering is temporarily restricted${untilLabel} due to ${st.eligibleCancellationCount} customer-initiated order cancellations (limit: ${st.threshold}). You can still browse and submit an appeal.`
  ) as Error & {
    statusCode?: number;
    code?: string;
    restrictedUntilMs?: number | null;
    canAppeal?: boolean;
    eligibleCancellationCount?: number;
    threshold?: number;
  };
  err.statusCode = 403;
  err.code = 'BUYER_ORDER_RESTRICTED';
  err.restrictedUntilMs = st.restrictedUntilMs || null;
  err.canAppeal = st.canAppeal;
  err.eligibleCancellationCount = st.eligibleCancellationCount;
  err.threshold = st.threshold;
  throw err;
}

export function recordOrderPlacedEvent(params: {
  uid: string;
  displayName: string;
  email: string;
  avatarUrl?: string;
}): void {
  const pStore = loadProtectionStore();
  const rec = getOrCreateRestrictionRecord(pStore, params.uid, params.displayName, params.email, params.avatarUrl);
  rec.totalOrders += 1;
  rec.updatedAtMs = Date.now();
  saveProtectionStore(pStore);
}

export function recordOrderCompletedEvent(uid: string, displayName = 'Customer', email = ''): void {
  const pStore = loadProtectionStore();
  const rec = getOrCreateRestrictionRecord(pStore, uid, displayName, email);
  rec.completedOrders += 1;
  rec.updatedAtMs = Date.now();
  saveProtectionStore(pStore);
}

export function recordOrderCancellationEvent(params: {
  uid: string;
  displayName: string;
  email: string;
  orderId: string;
  groupId?: string;
  reason: string;
  reasonCategory?: MarketplaceCancellationReasonCategory | string;
  actorRole: 'buyer' | 'seller' | 'admin' | 'system';
  onRestrictNotify?: (payload: {
    uid: string;
    eligibleCount: number;
    threshold: number;
    restrictedUntilMs: number | null;
  }) => void;
}): {
  countsAgainstBuyer: boolean;
  exemptReason?: string;
  autoRestrictedNow: boolean;
  record: MarketplaceBuyerRestrictionRecord;
} {
  const pStore = loadProtectionStore();
  const rec = getOrCreateRestrictionRecord(pStore, params.uid, params.displayName, params.email);
  const { exempt, exemptReason } = isCancellationExemptFromBuyerPenalty(
    params.reasonCategory,
    params.actorRole,
    params.reason
  );

  // Dedupe repeated cancellation callbacks for the same orderId+groupId
  const alreadyLogged = rec.cancellationLogs.some(
    (l) => l.orderId === params.orderId && (l.groupId || '') === (params.groupId || '')
  );
  if (alreadyLogged) {
    return {
      countsAgainstBuyer: !exempt,
      exemptReason,
      autoRestrictedNow: false,
      record: rec,
    };
  }

  const now = Date.now();
  const validCategories: MarketplaceCancellationReasonCategory[] = [
    'buyer_change_of_mind',
    'buyer_found_better_price',
    'buyer_wrong_order',
    'buyer_delivery_delay_concern',
    'buyer_address_change',
    'buyer_payment_issue',
    'seller_mistake',
    'out_of_stock',
    'courier_issue',
    'damaged_in_transit',
    'system_error',
    'other',
  ];
  const normalizedCat: MarketplaceCancellationReasonCategory = validCategories.includes(
    params.reasonCategory as MarketplaceCancellationReasonCategory
  )
    ? (params.reasonCategory as MarketplaceCancellationReasonCategory)
    : params.actorRole === 'seller'
      ? 'seller_mistake'
      : 'other';

  const entry: MarketplaceCancellationRecord = {
    id: genId('mcanc'),
    orderId: params.orderId,
    groupId: params.groupId,
    buyerUid: params.uid,
    buyerName: params.displayName,
    reason: safeStr(params.reason, 300) || 'Cancelled',
    reasonCategory: normalizedCat,
    countsAgainstBuyer: !exempt,
    exemptReason,
    actorRole: params.actorRole,
    createdAtMs: now,
  };

  rec.cancellationLogs.unshift(entry);
  if (rec.cancellationLogs.length > 100) rec.cancellationLogs.length = 100;
  rec.totalCancelledOrders += 1;
  rec.lastCancellationAtMs = now;
  if (exempt) {
    rec.exemptCancellationCount += 1;
  } else {
    rec.eligibleCancellationCount += 1;
  }

  let autoRestrictedNow = false;
  if (
    !exempt &&
    pStore.config.autoRestrictEnabled &&
    rec.eligibleCancellationCount >= pStore.config.cancellationThreshold &&
    rec.status === 'active'
  ) {
    rec.status = 'restricted';
    rec.autoRestricted = true;
    rec.restrictedAtMs = now;
    rec.restrictedUntilMs =
      pStore.config.defaultRestrictionDays > 0
        ? now + pStore.config.defaultRestrictionDays * 86400_000
        : null;
    rec.restrictionReason = `Automatic restriction after ${rec.eligibleCancellationCount} eligible order cancellations (limit: ${pStore.config.cancellationThreshold}).`;
    autoRestrictedNow = true;
    params.onRestrictNotify?.({
      uid: params.uid,
      eligibleCount: rec.eligibleCancellationCount,
      threshold: pStore.config.cancellationThreshold,
      restrictedUntilMs: rec.restrictedUntilMs,
    });
  }

  rec.updatedAtMs = now;
  saveProtectionStore(pStore);
  return {
    countsAgainstBuyer: !exempt,
    exemptReason,
    autoRestrictedNow,
    record: rec,
  };
}

export function buildReviewBreakdown(reviews: MarketplaceReview[]): MarketplaceReviewBreakdown {
  const counts: { 5: number; 4: number; 3: number; 2: number; 1: number } = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let totalRating = 0;
  let qualSum = 0;
  let packSum = 0;
  let delSum = 0;
  let subCount = 0;

  for (const r of reviews) {
    const star = Math.max(1, Math.min(5, Math.round(Number(r.rating || 5)))) as 1 | 2 | 3 | 4 | 5;
    counts[star] = (counts[star] || 0) + 1;
    totalRating += Number(r.rating || 0);
    if (r.qualityRating || r.packagingRating || r.deliveryRating) {
      qualSum += Number(r.qualityRating || r.rating || 5);
      packSum += Number(r.packagingRating || r.rating || 5);
      delSum += Number(r.deliveryRating || r.rating || 5);
      subCount += 1;
    }
  }

  const total = reviews.length;
  return {
    total,
    average: total > 0 ? Math.round((totalRating / total) * 100) / 100 : 0,
    counts,
    subRatings: {
      qualityAvg: subCount > 0 ? Math.round((qualSum / subCount) * 100) / 100 : 0,
      packagingAvg: subCount > 0 ? Math.round((packSum / subCount) * 100) / 100 : 0,
      deliveryAvg: subCount > 0 ? Math.round((delSum / subCount) * 100) / 100 : 0,
      count: subCount,
    },
  };
}

export function filterAndSortReviews(
  reviews: MarketplaceReview[],
  filterSort: MarketplaceReviewSortFilter | string | undefined
): MarketplaceReview[] {
  const mode = String(filterSort || 'relevant').toLowerCase();
  let list = [...reviews];
  if (mode === 'with_photos') {
    list = list.filter((r) => Array.isArray(r.photos) && r.photos.length > 0);
    list.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return list;
  }
  if (mode === 'with_videos') {
    list = list.filter((r) => Array.isArray(r.videos) && r.videos.length > 0);
    list.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return list;
  }
  if (mode === 'newest') {
    list.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return list;
  }
  if (mode === 'highest') {
    list.sort((a, b) => b.rating - a.rating || b.createdAtMs - a.createdAtMs);
    return list;
  }
  if (mode === 'lowest') {
    list.sort((a, b) => a.rating - b.rating || b.createdAtMs - a.createdAtMs);
    return list;
  }
  // 'relevant': helpful + rich media + verified + recency
  list.sort((a, b) => {
    const scoreA = (a.helpfulCount || 0) * 3 + (a.photos?.length || 0) * 2 + (a.videos?.length || 0) * 3 + (a.sellerReply ? 1 : 0);
    const scoreB = (b.helpfulCount || 0) * 3 + (b.photos?.length || 0) * 2 + (b.videos?.length || 0) * 3 + (b.sellerReply ? 1 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return b.createdAtMs - a.createdAtMs;
  });
  return list;
}

export interface ProtectionRouteDeps {
  loadStore: () => {
    config: any;
    sellers: Record<string, MarketplaceSeller>;
    products: Record<string, MarketplaceProduct>;
    buyers: Record<string, any>;
    orders: Record<string, MarketplaceOrder>;
    auditLogs: any[];
  };
  saveStore: (store: any) => void;
  withMarketplaceLock: <T>(fn: () => Promise<T>) => Promise<T>;
  requireAuth: (req: express.Request, res: express.Response) => Promise<{
    uid: string;
    email: string;
    emailVerified: boolean;
    displayName: string;
    idToken?: string;
  } | null>;
  requireAdmin: (req: express.Request, res: express.Response) => Promise<{
    uid: string;
    email: string;
    emailVerified: boolean;
    displayName: string;
    idToken?: string;
  } | null>;
  findSellerByOwnerUid: (store: any, uid: string) => MarketplaceSeller | undefined;
  buildPublicSellerContact: (seller: MarketplaceSeller | null | undefined, config: any) => MarketplaceSellerPublicContact;
  validateSellerCanPublishProducts: (seller: MarketplaceSeller) => { ok: boolean; reason?: string };
  pushAudit: (store: any, entry: any) => void;
  safeNotify: (params: any) => void;
}

export function registerMarketplaceProProtectionRoutes(
  app: express.Application,
  deps: ProtectionRouteDeps
): void {
  // ── BUYER: Check My Restriction & Protection Status ────────────────────────
  app.get('/api/marketplace/protection/my-status', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const status = checkBuyerRestrictionStatus(auth.uid);
    const pStore = loadProtectionStore();
    const rec = pStore.records[auth.uid];
    res.json({
      ok: true,
      ...status,
      totalOrders: rec?.totalOrders || 0,
      completedOrders: rec?.completedOrders || 0,
      totalCancelledOrders: rec?.totalCancelledOrders || 0,
      cancellationLogs: (rec?.cancellationLogs || []).slice(0, 20),
    });
  });

  // ── BUYER: Submit Appeal for Restriction / Block ───────────────────────────
  app.post('/api/marketplace/protection/appeal', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const reason = safeStr(req.body?.reason, 160);
    const details = safeStr(req.body?.details, 1000);
    if (!reason || reason.length < 4 || !details || details.length < 10) {
      res.status(400).json({ ok: false, error: 'Please provide an appeal reason and detailed explanation (min 10 characters).' });
      return;
    }
    const pStore = loadProtectionStore();
    const rec = getOrCreateRestrictionRecord(pStore, auth.uid, auth.displayName, auth.email);
    if (syncExpiryState(rec)) {
      saveProtectionStore(pStore);
    }
    if (rec.status === 'active') {
      res.status(400).json({ ok: false, error: 'Your account is active and does not require an appeal.' });
      return;
    }
    if (rec.appeals.some((a) => a.status === 'pending')) {
      res.status(400).json({ ok: false, error: 'You already have a pending appeal under Admin review.' });
      return;
    }
    const appeal: MarketplaceCancellationAppeal = {
      id: genId('mapl'),
      buyerUid: auth.uid,
      buyerName: auth.displayName,
      reason,
      details,
      status: 'pending',
      createdAtMs: Date.now(),
    };
    rec.appeals.unshift(appeal);
    rec.updatedAtMs = Date.now();
    saveProtectionStore(pStore);

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'buyer',
        action: 'buyer_restriction_appeal_submitted',
        targetType: 'buyer',
        targetId: auth.uid,
        details: `Appeal submitted: ${reason}`,
      });
      deps.saveStore(store);
    });

    res.json({ ok: true, appeal });
  });

  // ── ADMIN: Blocklist & Protection Dashboard ────────────────────────────────
  app.get('/api/marketplace/admin/blocklist', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const pStore = loadProtectionStore();
    const store = deps.loadStore();
    const q = safeStr(req.query?.search, 120).toLowerCase();
    const filterStatus = safeStr(req.query?.status, 24).toLowerCase();

    // Backfill order/cancel counters from live store so historical orders always appear accurately
    const orderStatsByUid = new Map<
      string,
      {
        displayName: string;
        email: string;
        avatarUrl?: string;
        totalOrders: number;
        completedOrders: number;
        cancelledOrders: number;
      }
    >();

    for (const o of Object.values(store.orders)) {
      const cur = orderStatsByUid.get(o.buyerUid) || {
        displayName: o.buyerName || 'Customer',
        email: o.buyerEmail || '',
        avatarUrl: o.buyerAvatar,
        totalOrders: 0,
        completedOrders: 0,
        cancelledOrders: 0,
      };
      cur.totalOrders += 1;
      if (o.status === 'delivered' || o.fulfillmentGroups.some((g) => g.status === 'delivered')) {
        cur.completedOrders += 1;
      }
      if (o.status === 'cancelled' || o.fulfillmentGroups.every((g) => g.status === 'cancelled')) {
        cur.cancelledOrders += 1;
      }
      if (!cur.avatarUrl && o.buyerAvatar) cur.avatarUrl = o.buyerAvatar;
      orderStatsByUid.set(o.buyerUid, cur);
    }

    const allUids = new Set<string>([
      ...Object.keys(pStore.records),
      ...Array.from(orderStatsByUid.keys()),
      ...Object.keys(store.buyers || {}),
    ]);

    const rows: MarketplaceBuyerRestrictionRecord[] = [];
    for (const uid of allUids) {
      const rec = pStore.records[uid];
      const live = orderStatsByUid.get(uid);
      const buyerDoc = store.buyers?.[uid];
      if (rec) syncExpiryState(rec);

      const merged: MarketplaceBuyerRestrictionRecord = rec
        ? {
            ...rec,
            displayName: rec.displayName || live?.displayName || buyerDoc?.publicBio ? rec.displayName : live?.displayName || 'Customer',
            email: rec.email || live?.email || '',
            avatarUrl: rec.avatarUrl || live?.avatarUrl || buyerDoc?.publicAvatar,
            totalOrders: Math.max(rec.totalOrders, live?.totalOrders || 0),
            completedOrders: Math.max(rec.completedOrders, live?.completedOrders || 0),
            totalCancelledOrders: Math.max(rec.totalCancelledOrders, live?.cancelledOrders || 0),
          }
        : {
            uid,
            displayName: live?.displayName || 'Customer',
            email: live?.email || '',
            avatarUrl: live?.avatarUrl || buyerDoc?.publicAvatar,
            totalOrders: live?.totalOrders || buyerDoc?.ordersCount || 0,
            completedOrders: live?.completedOrders || 0,
            totalCancelledOrders: live?.cancelledOrders || 0,
            eligibleCancellationCount: 0,
            exemptCancellationCount: 0,
            status: 'active',
            autoRestricted: false,
            appeals: [],
            cancellationLogs: [],
            updatedAtMs: buyerDoc?.updatedAtMs || Date.now(),
          };

      if (filterStatus && filterStatus !== 'all') {
        if (filterStatus === 'pending_appeal') {
          if (!merged.appeals.some((a) => a.status === 'pending')) continue;
        } else if (merged.status !== filterStatus) {
          continue;
        }
      }
      if (q) {
        const hay = `${merged.displayName} ${merged.email} ${merged.uid} ${merged.restrictionReason || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      rows.push(merged);
    }

    rows.sort((a, b) => {
      const rank = (s: string) => (s === 'blocked' ? 3 : s === 'restricted' ? 2 : 1);
      const pendingA = a.appeals.some((ap) => ap.status === 'pending') ? 1 : 0;
      const pendingB = b.appeals.some((ap) => ap.status === 'pending') ? 1 : 0;
      if (pendingB !== pendingA) return pendingB - pendingA;
      if (rank(b.status) !== rank(a.status)) return rank(b.status) - rank(a.status);
      return b.eligibleCancellationCount - a.eligibleCancellationCount || b.totalCancelledOrders - a.totalCancelledOrders;
    });

    res.json({
      ok: true,
      config: pStore.config,
      records: rows,
      summary: {
        totalTracked: rows.length,
        restrictedCount: rows.filter((r) => r.status === 'restricted').length,
        blockedCount: rows.filter((r) => r.status === 'blocked').length,
        pendingAppealsCount: rows.filter((r) => r.appeals.some((a) => a.status === 'pending')).length,
      },
    });
  });

  // ── ADMIN: Update Auto-Restriction Config Threshold ────────────────────────
  app.put('/api/marketplace/admin/blocklist/config', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const pStore = loadProtectionStore();
    if (typeof req.body?.autoRestrictEnabled === 'boolean') {
      pStore.config.autoRestrictEnabled = req.body.autoRestrictEnabled;
    }
    if (req.body?.cancellationThreshold !== undefined) {
      const n = Math.floor(Number(req.body.cancellationThreshold));
      if (!Number.isFinite(n) || n < 1 || n > 50) {
        res.status(400).json({ ok: false, error: 'Cancellation threshold must be between 1 and 50.' });
        return;
      }
      pStore.config.cancellationThreshold = n;
    }
    if (req.body?.defaultRestrictionDays !== undefined) {
      const d = Math.floor(Number(req.body.defaultRestrictionDays));
      if (!Number.isFinite(d) || d < 0 || d > 365) {
        res.status(400).json({ ok: false, error: 'Restriction duration days must be between 0 and 365.' });
        return;
      }
      pStore.config.defaultRestrictionDays = d;
    }
    pStore.config.updatedAtMs = Date.now();
    pStore.config.updatedByUid = auth.uid;
    saveProtectionStore(pStore);

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: 'blocklist_config_updated',
        targetType: 'config',
        targetId: 'protection_config',
        details: `Threshold=${pStore.config.cancellationThreshold}, Duration=${pStore.config.defaultRestrictionDays}d, AutoRestrict=${pStore.config.autoRestrictEnabled}`,
      });
      deps.saveStore(store);
    });

    res.json({ ok: true, config: pStore.config });
  });

  // ── ADMIN: Block / Unblock / Set Duration / Resolve Appeal ─────────────────
  app.post('/api/marketplace/admin/blocklist/:uid/action', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const targetUid = safeStr(req.params.uid, 120);
    const action = safeStr(req.body?.action, 32);
    const reason = safeStr(req.body?.reason, 300);
    const durationDaysRaw = req.body?.durationDays !== undefined ? Number(req.body.durationDays) : undefined;
    const resetCancelCount = Boolean(req.body?.resetCancelCount);
    const appealId = safeStr(req.body?.appealId, 80);

    if (!targetUid || !['block', 'restrict', 'unblock', 'set_duration', 'approve_appeal', 'reject_appeal'].includes(action)) {
      res.status(400).json({ ok: false, error: 'Invalid blocklist moderation action.' });
      return;
    }

    const pStore = loadProtectionStore();
    const mStore = deps.loadStore();
    const sampleOrder = Object.values(mStore.orders).find((o) => o.buyerUid === targetUid);
    const rec = getOrCreateRestrictionRecord(
      pStore,
      targetUid,
      sampleOrder?.buyerName || 'Customer',
      sampleOrder?.buyerEmail || '',
      sampleOrder?.buyerAvatar
    );

    const now = Date.now();
    if (action === 'block') {
      rec.status = 'blocked';
      rec.autoRestricted = false;
      rec.restrictedAtMs = now;
      rec.restrictedUntilMs = null;
      rec.restrictionReason = reason || 'Blocked by Marketplace Admin due to excessive order cancellations or policy violation.';
    } else if (action === 'restrict') {
      const days = Number.isFinite(durationDaysRaw)
        ? Math.max(1, Math.min(365, Math.floor(Number(durationDaysRaw))))
        : Math.max(1, pStore.config.defaultRestrictionDays || 14);
      rec.status = 'restricted';
      rec.autoRestricted = false;
      rec.restrictedAtMs = now;
      rec.restrictedUntilMs = now + days * 86400_000;
      rec.restrictionReason = reason || `Restricted by Admin for ${days} day(s).`;
    } else if (action === 'set_duration') {
      const days = Math.max(0, Math.min(365, Math.floor(Number(durationDaysRaw ?? 14))));
      rec.status = days === 0 ? 'blocked' : 'restricted';
      rec.restrictedUntilMs = days === 0 ? null : now + days * 86400_000;
      if (reason) rec.restrictionReason = reason;
    } else if (action === 'unblock') {
      rec.status = 'active';
      rec.restrictionReason = undefined;
      rec.restrictedUntilMs = null;
      rec.adminNote = reason || 'Unblocked by Admin';
      if (resetCancelCount) {
        rec.eligibleCancellationCount = 0;
      }
    } else if (action === 'approve_appeal') {
      const apl = rec.appeals.find((a) => (appealId ? a.id === appealId : a.status === 'pending'));
      if (apl) {
        apl.status = 'approved';
        apl.reviewedAtMs = now;
        apl.reviewedByUid = auth.uid;
        apl.adminNote = reason || 'Appeal approved by Admin';
      }
      rec.status = 'active';
      rec.restrictionReason = undefined;
      rec.restrictedUntilMs = null;
      rec.eligibleCancellationCount = 0;
    } else if (action === 'reject_appeal') {
      const apl = rec.appeals.find((a) => (appealId ? a.id === appealId : a.status === 'pending'));
      if (apl) {
        apl.status = 'rejected';
        apl.reviewedAtMs = now;
        apl.reviewedByUid = auth.uid;
        apl.adminNote = reason || 'Appeal rejected by Admin';
      }
    }

    rec.updatedAtMs = now;
    saveProtectionStore(pStore);

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'admin',
        action: `buyer_blocklist_${action}`,
        targetType: 'buyer',
        targetId: targetUid,
        details: `${action} buyer ${rec.displayName} (${targetUid})${reason ? `: ${reason}` : ''}`,
      });
      deps.saveStore(store);
    });

    deps.safeNotify({
      targetUid,
      eventType: 'marketplace_account_protection_update',
      title:
        rec.status === 'active'
          ? 'Marketplace Ordering Restored'
          : 'Marketplace Account Ordering Notice',
      message:
        rec.status === 'active'
          ? 'Your ordering privileges have been restored by Marketplace Admin.'
          : rec.restrictionReason || 'Your account ordering privileges were updated by Admin.',
      priority: 'high',
      dedupeKey: `mkt_prot_${targetUid}_${now}`,
    });

    res.json({ ok: true, record: rec });
  });

  // ── ADMIN: View Full Order & Cancellation History for a Buyer ──────────────
  app.get('/api/marketplace/admin/blocklist/:uid/history', async (req, res) => {
    const auth = await deps.requireAdmin(req, res);
    if (!auth) return;
    const targetUid = safeStr(req.params.uid, 120);
    const pStore = loadProtectionStore();
    const store = deps.loadStore();
    const orders = Object.values(store.orders)
      .filter((o) => o.buyerUid === targetUid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 50);
    res.json({
      ok: true,
      record: pStore.records[targetUid] || null,
      orders,
    });
  });

  // ── SELLER: Full Social Media & Contact Profile (Shop OR Per-Product) ──────
  app.put('/api/marketplace/seller/social-profile', async (req, res) => {
    const auth = await deps.requireAuth(req, res);
    if (!auth) return;
    const b = req.body || {};
    const productId = safeStr(b.productId, 80);

    await deps.withMarketplaceLock(async () => {
      const store = deps.loadStore();
      const seller = deps.findSellerByOwnerUid(store, auth.uid);
      if (!seller) {
        res.status(404).json({ ok: false, error: 'Seller profile not found.' });
        return;
      }

      if (productId) {
        const prod = store.products[productId];
        if (!prod || prod.sellerId !== seller.sellerId) {
          res.status(404).json({ ok: false, error: 'Product not found for this seller.' });
          return;
        }
        if (b.clearOverride) {
          prod.contactOverride = null;
          prod.updatedAtMs = Date.now();
          deps.saveStore(store);
          void syncProductToFirestoreRest(prod, auth.idToken);
          res.json({ ok: true, product: prod });
          return;
        }
        const validated = sanitizePublicContactInput(b);
        if (!validated.ok) {
          res.status(400).json({ ok: false, error: validated.error });
          return;
        }
        prod.contactOverride = {
          ...validated.contact,
          nexusChatEnabled: b.nexusChatEnabled !== false,
        };
        prod.updatedAtMs = Date.now();
        deps.saveStore(store);
        void syncProductToFirestoreRest(prod, auth.idToken);
        res.json({ ok: true, product: prod });
        return;
      }

      // Shop-wide contact & social media update
      const validated = sanitizePublicContactInput({
        email: b.businessEmail ?? seller.contactInfo?.businessEmail,
        whatsappNumber: b.whatsappNumber,
        phone: b.businessPhone,
        messengerLink: b.messengerLink,
        facebookPageUrl: b.facebookPageUrl,
        facebookProfileUrl: b.facebookProfileUrl,
        instagramUrl: b.instagramUrl,
        telegramUrl: b.telegramUrl,
        youtubeUrl: b.youtubeUrl,
        websiteUrl: b.websiteUrl,
        storeAddress: b.storeAddress,
        additionalSocialLinks: b.additionalSocialLinks,
      });
      if (!validated.ok) {
        res.status(400).json({ ok: false, error: validated.error });
        return;
      }

      const prev = seller.contactInfo;
      const sellerName = safeStr(b.sellerName, 80) || prev?.sellerName || seller.ownerName;
      const storeName = safeStr(b.storeName, 80) || prev?.storeName || seller.storeName;
      const businessEmail = (validated.contact.email || prev?.businessEmail || auth.email || '').toLowerCase();
      if (!businessEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(businessEmail)) {
        res.status(400).json({ ok: false, error: 'A valid Business Email is required.' });
        return;
      }

      const now = Date.now();
      const emailMatchesAuth = Boolean(auth.emailVerified && auth.email.toLowerCase() === businessEmail);
      const businessEmailVerified = emailMatchesAuth || Boolean(prev?.businessEmail === businessEmail && prev?.businessEmailVerified);
      const whatsappVerified = Boolean(prev?.whatsappNumber === (validated.contact.whatsappNumber || '') && prev?.whatsappVerified);
      const phoneVerified = Boolean(prev?.businessPhone === (validated.contact.phone || '') && prev?.phoneVerified);
      const messengerVerified = Boolean(prev?.messengerLink === (validated.contact.messengerLink || '') && prev?.messengerVerified);

      const history = Array.isArray(prev?.changeHistory) ? prev.changeHistory.slice(0, 19) : [];
      history.unshift({
        changedAtMs: now,
        actorUid: auth.uid,
        summary: 'Updated social media & store contact profile.',
      });

      const nextStatus: NonNullable<MarketplaceSeller['contactInfo']>['verificationStatus'] =
        prev?.adminVerified
          ? 'verified'
          : businessEmailVerified
            ? 'verified'
            : prev?.verificationStatus || 'pending';

      seller.ownerName = sellerName;
      seller.storeName = storeName;
      if (validated.contact.phone) seller.phone = validated.contact.phone;
      seller.contactInfo = {
        sellerName,
        storeName,
        businessEmail,
        businessEmailVerified,
        whatsappNumber: validated.contact.whatsappNumber || '',
        whatsappVerified,
        messengerLink: validated.contact.messengerLink || '',
        messengerVerified,
        businessPhone: validated.contact.phone || '',
        phoneVerified,
        storeAddress: validated.contact.storeAddress || '',
        facebookPageUrl: validated.contact.facebookPageUrl || '',
        facebookProfileUrl: validated.contact.facebookProfileUrl || '',
        instagramUrl: validated.contact.instagramUrl || '',
        telegramUrl: validated.contact.telegramUrl || '',
        youtubeUrl: validated.contact.youtubeUrl || '',
        websiteUrl: validated.contact.websiteUrl || '',
        additionalSocialLinks: validated.contact.additionalSocialLinks || [],
        showEmail: b.showEmail !== undefined ? Boolean(b.showEmail) : (prev?.showEmail ?? true),
        showWhatsapp: b.showWhatsapp !== undefined ? Boolean(b.showWhatsapp && validated.contact.whatsappNumber) : Boolean(validated.contact.whatsappNumber),
        showMessenger: b.showMessenger !== undefined ? Boolean(b.showMessenger && validated.contact.messengerLink) : Boolean(validated.contact.messengerLink),
        showPhone: b.showPhone !== undefined ? Boolean(b.showPhone && validated.contact.phone) : Boolean(validated.contact.phone),
        showAddress: b.showAddress !== undefined ? Boolean(b.showAddress && validated.contact.storeAddress) : Boolean(validated.contact.storeAddress),
        showFacebookPage: b.showFacebookPage !== undefined ? Boolean(b.showFacebookPage && validated.contact.facebookPageUrl) : Boolean(validated.contact.facebookPageUrl),
        showFacebookProfile: b.showFacebookProfile !== undefined ? Boolean(b.showFacebookProfile && validated.contact.facebookProfileUrl) : Boolean(validated.contact.facebookProfileUrl),
        showInstagram: b.showInstagram !== undefined ? Boolean(b.showInstagram && validated.contact.instagramUrl) : Boolean(validated.contact.instagramUrl),
        showTelegram: b.showTelegram !== undefined ? Boolean(b.showTelegram && validated.contact.telegramUrl) : Boolean(validated.contact.telegramUrl),
        showYoutube: b.showYoutube !== undefined ? Boolean(b.showYoutube && validated.contact.youtubeUrl) : Boolean(validated.contact.youtubeUrl),
        showWebsite: b.showWebsite !== undefined ? Boolean(b.showWebsite && validated.contact.websiteUrl) : Boolean(validated.contact.websiteUrl),
        verificationStatus: nextStatus,
        adminVerified: nextStatus === 'verified' ? prev?.adminVerified : false,
        hidePublicContact: Boolean(prev?.hidePublicContact),
        updatedAtMs: now,
        changeHistory: history,
      };
      seller.publicContact = deps.buildPublicSellerContact(seller, store.config);
      seller.updatedAtMs = now;

      deps.pushAudit(store, {
        actorUid: auth.uid,
        actorEmail: auth.email,
        actorRole: 'seller',
        action: 'seller_social_profile_updated',
        targetType: 'seller',
        targetId: seller.sellerId,
        details: `Updated shop social profile for "${seller.storeName}".`,
      });
      deps.saveStore(store);
      void syncMarketplaceEntityToFirestoreRest(
        'marketplace_sellers',
        seller.sellerId,
        seller as unknown as Record<string, unknown>,
        auth.idToken
      );

      res.json({
        ok: true,
        seller,
        canPublish: deps.validateSellerCanPublishProducts(seller),
        publicContact: seller.publicContact,
      });
    });
  });
}
