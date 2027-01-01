import {
  getOptionalServiceAccountAccessToken,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import type {
  MarketplaceCommissionRecord,
  MarketplaceCommissionType,
  MarketplaceCoupon,
  MarketplaceProduct,
  MarketplaceSellerWithdrawalRequest,
} from './src/types/marketplace.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const MAX_PRODUCT_IMAGES = 12;

type FirestoreRestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

function toFirestoreValue(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((v) => fromFirestoreValue(v));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function getFirestoreBase() {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return null;
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const root = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
  const docNamePrefix = `projects/${cfg.projectId}/databases/${dbId}/documents`;
  return { root, docNamePrefix };
}

async function resolveBearer(callerIdToken?: string): Promise<string> {
  const sa = await getOptionalServiceAccountAccessToken().catch(() => '');
  return (sa || callerIdToken || '').trim();
}

function sanitizeProductFields(product: MarketplaceProduct): Record<string, FirestoreRestValue> {
  const cleanImages = (Array.isArray(product.images) ? product.images : [])
    .map((u) => String(u || '').trim())
    .filter((u) => u.length > 0 && u.length <= 4096 && (!u.startsWith('data:') || u.length <= 4096))
    .slice(0, MAX_PRODUCT_IMAGES);

  const raw: Record<string, unknown> = {
    id: product.id,
    sellerId: product.sellerId,
    sellerOwnerUid: product.sellerOwnerUid,
    sellerStoreName: product.sellerStoreName || 'Verified Store',
    sellerVerified: Boolean(product.sellerVerified),
    sellerIsOfficial: Boolean(product.sellerIsOfficial),
    name: product.name,
    shortDescription: product.shortDescription || '',
    fullDescription: product.fullDescription || '',
    images: cleanImages,
    videoUrl: product.videoUrl || '',
    originalPriceBdt: Number(product.originalPriceBdt || product.sellingPriceBdt || 0),
    sellingPriceBdt: Math.max(1, Number(product.sellingPriceBdt || 1)),
    discountPercent: Math.max(0, Math.min(99, Number(product.discountPercent || 0))),
    hasValidDiscount: Boolean(product.hasValidDiscount),
    categoryId: product.categoryId || 'electronics',
    subcategory: product.subcategory || '',
    brand: product.brand || '',
    sku: product.sku || '',
    stockQty: Math.max(0, Math.floor(Number(product.stockQty || 0))),
    soldCount: Math.max(0, Math.floor(Number(product.soldCount || 0))),
    specifications: product.specifications || {},
    variants: Array.isArray(product.variants) ? product.variants.slice(0, 30) : [],
    warrantyInfo: product.warrantyInfo || '',
    deliveryInfo: product.deliveryInfo || '',
    estimatedDeliveryDays: product.estimatedDeliveryDays || '2-5 days',
    deliveryFeeBdt: Math.max(0, Number(product.deliveryFeeBdt ?? 70)),
    freeDeliveryEligible: Boolean(product.freeDeliveryEligible),
    codEligible: product.codEligible !== false,
    returnPolicyDays: Math.max(0, Math.min(60, Math.floor(Number(product.returnPolicyDays ?? 7)))),
    returnPolicyText: product.returnPolicyText || '',
    tags: Array.isArray(product.tags) ? product.tags.slice(0, 20) : [],
    isFeatured: Boolean(product.isFeatured),
    isTrending: Boolean(product.isTrending),
    isBestSeller: Boolean(product.isBestSeller),
    isFlashSale: Boolean(product.isFlashSale),
    isDailyDeal: Boolean(product.isDailyDeal),
    isMegaSale: Boolean(product.isMegaSale),
    isNewArrival: Boolean(product.isNewArrival),
    ratingAvg: Math.max(0, Math.min(5, Number(product.ratingAvg || 0))),
    reviewCount: Math.max(0, Math.floor(Number(product.reviewCount || 0))),
    status: product.status || 'active',
    suspiciousPriceFlag: Boolean(product.suspiciousPriceFlag),
    priceHistory: Array.isArray(product.priceHistory) ? product.priceHistory.slice(0, 40) : [],
    buyMoreTiers: Array.isArray(product.buyMoreTiers) ? product.buyMoreTiers.slice(0, 8) : [],
    isGiftEligible: Boolean(product.isGiftEligible),
    customCommissionType: product.customCommissionType || null,
    customCommissionPercent:
      product.customCommissionPercent !== undefined && product.customCommissionPercent !== null
        ? Number(product.customCommissionPercent)
        : null,
    customCommissionFixedBdt:
      product.customCommissionFixedBdt !== undefined && product.customCommissionFixedBdt !== null
        ? Number(product.customCommissionFixedBdt)
        : null,
    createdAtMs: Number(product.createdAtMs || Date.now()),
    updatedAtMs: Number(product.updatedAtMs || Date.now()),
  };
  if (product.adminNote) raw.adminNote = String(product.adminNote).slice(0, 320);
  if (product.suspiciousPriceReason) {
    raw.suspiciousPriceReason = String(product.suspiciousPriceReason).slice(0, 320);
  }

  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(raw)) {
    fields[k] = toFirestoreValue(v);
  }
  return fields;
}

function docFieldsToProduct(docId: string, fields: Record<string, FirestoreRestValue>): MarketplaceProduct | null {
  const obj: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    obj[k] = fromFirestoreValue(v);
  }
  const id = String(obj.id || docId || '').trim();
  if (!id || !obj.name) return null;
  const now = Date.now();
  return {
    id,
    sellerId: String(obj.sellerId || ''),
    sellerOwnerUid: String(obj.sellerOwnerUid || ''),
    sellerStoreName: String(obj.sellerStoreName || 'Verified Store'),
    sellerVerified: Boolean(obj.sellerVerified),
    sellerIsOfficial: Boolean(obj.sellerIsOfficial),
    name: String(obj.name || ''),
    shortDescription: String(obj.shortDescription || ''),
    fullDescription: String(obj.fullDescription || ''),
    images: Array.isArray(obj.images) ? obj.images.map((x) => String(x || '')).filter(Boolean) : [],
    videoUrl: obj.videoUrl ? String(obj.videoUrl) : undefined,
    originalPriceBdt: Number(obj.originalPriceBdt || obj.sellingPriceBdt || 0),
    sellingPriceBdt: Number(obj.sellingPriceBdt || 0),
    discountPercent: Number(obj.discountPercent || 0),
    hasValidDiscount: Boolean(obj.hasValidDiscount),
    categoryId: String(obj.categoryId || 'electronics'),
    subcategory: obj.subcategory ? String(obj.subcategory) : undefined,
    brand: String(obj.brand || ''),
    sku: String(obj.sku || ''),
    stockQty: Number(obj.stockQty || 0),
    soldCount: Number(obj.soldCount || 0),
    specifications:
      obj.specifications && typeof obj.specifications === 'object'
        ? (obj.specifications as Record<string, string>)
        : {},
    variants: Array.isArray(obj.variants) ? (obj.variants as MarketplaceProduct['variants']) : [],
    warrantyInfo: obj.warrantyInfo ? String(obj.warrantyInfo) : undefined,
    deliveryInfo: obj.deliveryInfo ? String(obj.deliveryInfo) : undefined,
    estimatedDeliveryDays: String(obj.estimatedDeliveryDays || '2-5 days'),
    deliveryFeeBdt: Number(obj.deliveryFeeBdt ?? 70),
    freeDeliveryEligible: Boolean(obj.freeDeliveryEligible),
    codEligible: obj.codEligible !== false,
    returnPolicyDays: Number(obj.returnPolicyDays ?? 7),
    returnPolicyText: obj.returnPolicyText ? String(obj.returnPolicyText) : undefined,
    tags: Array.isArray(obj.tags) ? obj.tags.map((t) => String(t)) : [],
    isFeatured: Boolean(obj.isFeatured),
    isTrending: Boolean(obj.isTrending),
    isBestSeller: Boolean(obj.isBestSeller),
    isFlashSale: Boolean(obj.isFlashSale),
    isDailyDeal: Boolean(obj.isDailyDeal),
    isMegaSale: Boolean(obj.isMegaSale),
    isNewArrival: Boolean(obj.isNewArrival),
    ratingAvg: Number(obj.ratingAvg || 0),
    reviewCount: Number(obj.reviewCount || 0),
    status: (obj.status as MarketplaceProduct['status']) || 'active',
    adminNote: obj.adminNote ? String(obj.adminNote) : undefined,
    suspiciousPriceFlag: Boolean(obj.suspiciousPriceFlag),
    suspiciousPriceReason: obj.suspiciousPriceReason ? String(obj.suspiciousPriceReason) : undefined,
    priceHistory: Array.isArray(obj.priceHistory)
      ? (obj.priceHistory as MarketplaceProduct['priceHistory'])
      : [],
    buyMoreTiers: Array.isArray(obj.buyMoreTiers)
      ? (obj.buyMoreTiers as MarketplaceProduct['buyMoreTiers'])
      : [],
    isGiftEligible: Boolean(obj.isGiftEligible),
    customCommissionType:
      obj.customCommissionType === 'percent' || obj.customCommissionType === 'fixed_bdt'
        ? (obj.customCommissionType as MarketplaceCommissionType)
        : null,
    customCommissionPercent:
      obj.customCommissionPercent !== undefined && obj.customCommissionPercent !== null
        ? Number(obj.customCommissionPercent)
        : null,
    customCommissionFixedBdt:
      obj.customCommissionFixedBdt !== undefined && obj.customCommissionFixedBdt !== null
        ? Number(obj.customCommissionFixedBdt)
        : null,
    createdAtMs: Number(obj.createdAtMs || now),
    updatedAtMs: Number(obj.updatedAtMs || now),
  };
}

export async function syncProductToFirestoreRest(
  product: MarketplaceProduct,
  callerIdToken?: string
): Promise<boolean> {
  const base = getFirestoreBase();
  const bearer = await resolveBearer(callerIdToken);
  if (!base || !bearer || !product.id) return false;

  const docName = `${base.docNamePrefix}/marketplace_products/${product.id}`;
  const docUrl = `${base.root}/marketplace_products/${encodeURIComponent(product.id)}`;
  const fields = sanitizeProductFields(product);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    let existingCreatedAt: FirestoreRestValue | null = null;
    try {
      const existingRes = await fetch(docUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${bearer}` },
        signal: controller.signal,
      });
      if (existingRes.ok) {
        const existingJson = (await existingRes.json()) as {
          fields?: Record<string, FirestoreRestValue>;
        };
        if (existingJson.fields?.createdAt) {
          existingCreatedAt = existingJson.fields.createdAt;
        }
      }
    } catch {
      // Proceed cleanly
    }

    const updateTransforms: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }> = [
      { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
    ];
    if (existingCreatedAt) {
      fields.createdAt = existingCreatedAt;
    } else {
      updateTransforms.push({ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' });
    }

    const commitRes = await fetch(`${base.root}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields,
            },
            updateTransforms,
          },
        ],
      }),
      signal: controller.signal,
    });
    return commitRes.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchProductsFromFirestoreRest(opts: {
  callerIdToken?: string;
  sellerOwnerUid?: string;
  includeAllForAdmin?: boolean;
  limitCount?: number;
}): Promise<MarketplaceProduct[]> {
  const base = getFirestoreBase();
  const bearer = await resolveBearer(opts.callerIdToken);
  if (!base || !bearer) return [];

  const limitCount = Math.min(200, Math.max(1, opts.limitCount || 200));
  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: 'marketplace_products' }],
    orderBy: [{ field: { fieldPath: 'createdAtMs' }, direction: 'DESCENDING' }],
    limit: limitCount,
  };

  if (!opts.includeAllForAdmin) {
    if (opts.sellerOwnerUid) {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: 'sellerOwnerUid' },
          op: 'EQUAL',
          value: { stringValue: opts.sellerOwnerUid },
        },
      };
    } else {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'IN',
          value: {
            arrayValue: {
              values: [{ stringValue: 'active' }, { stringValue: 'out_of_stock' }],
            },
          },
        },
      };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${base.root}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ structuredQuery }),
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      document?: { name?: string; fields?: Record<string, FirestoreRestValue> };
    }>;
    if (!Array.isArray(rows)) return [];
    const out: MarketplaceProduct[] = [];
    for (const row of rows) {
      const doc = row?.document;
      if (!doc?.fields) continue;
      const docId = String(doc.name || '').split('/').pop() || '';
      const product = docFieldsToProduct(docId, doc.fields);
      if (product) out.push(product);
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

let lastHydrateMs = 0;

export async function hydrateProductsIntoStoreFromFirestore(
  store: {
    products: Record<string, MarketplaceProduct>;
    sellers: Record<string, { sellerId: string; totalProductsCount?: number }>;
  },
  opts: {
    callerIdToken?: string;
    sellerOwnerUid?: string;
    includeAllForAdmin?: boolean;
    force?: boolean;
  }
): Promise<boolean> {
  const now = Date.now();
  const hasProducts = Object.keys(store.products || {}).length > 0;
  if (!opts.force && hasProducts && now - lastHydrateMs < 15_000) {
    return false;
  }
  const remoteProducts = await fetchProductsFromFirestoreRest({
    callerIdToken: opts.callerIdToken,
    sellerOwnerUid: opts.sellerOwnerUid,
    includeAllForAdmin: opts.includeAllForAdmin,
  });
  lastHydrateMs = Date.now();
  if (!remoteProducts.length) return false;

  let changed = false;
  for (const remote of remoteProducts) {
    const local = store.products[remote.id];
    if (!local || (remote.updatedAtMs || 0) > (local.updatedAtMs || 0)) {
      store.products[remote.id] = remote;
      changed = true;
    }
  }
  if (changed) {
    for (const seller of Object.values(store.sellers || {})) {
      seller.totalProductsCount = Object.values(store.products).filter(
        (p) => p.sellerId === seller.sellerId && p.status !== 'removed'
      ).length;
    }
  }
  return changed;
}

export async function syncMarketplaceEntityToFirestoreRest(
  collectionId:
    | 'marketplace_commission_records'
    | 'marketplace_seller_withdrawals'
    | 'marketplace_coupons'
    | 'marketplace_sellers'
    | 'marketplace_returns'
    | 'marketplace_refunds'
    | 'marketplace_seller_penalties',
  docId: string,
  payload: Record<string, unknown>,
  callerIdToken?: string
): Promise<boolean> {
  const base = getFirestoreBase();
  const bearer = await resolveBearer(callerIdToken);
  if (!base || !bearer || !docId) return false;

  const docName = `${base.docNamePrefix}/${collectionId}/${docId}`;
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const commitRes = await fetch(`${base.root}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields,
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
      }),
      signal: controller.signal,
    });
    return commitRes.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function deleteMarketplaceEntityFromFirestoreRest(
  collectionId: 'marketplace_coupons',
  docId: string,
  callerIdToken?: string
): Promise<boolean> {
  const base = getFirestoreBase();
  const bearer = await resolveBearer(callerIdToken);
  if (!base || !bearer || !docId) return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${base.root}/${collectionId}/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bearer}` },
      signal: controller.signal,
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCollectionEntitiesFromFirestoreRest<T>(
  collectionId: 'marketplace_commission_records' | 'marketplace_seller_withdrawals' | 'marketplace_coupons',
  callerIdToken?: string,
  limitCount = 250
): Promise<T[]> {
  const base = getFirestoreBase();
  const bearer = await resolveBearer(callerIdToken);
  if (!base || !bearer) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${base.root}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          orderBy: [{ field: { fieldPath: 'createdAtMs' }, direction: 'DESCENDING' }],
          limit: Math.min(300, Math.max(1, limitCount)),
        },
      }),
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      document?: { name?: string; fields?: Record<string, FirestoreRestValue> };
    }>;
    if (!Array.isArray(rows)) return [];
    const out: T[] = [];
    for (const row of rows) {
      const fields = row?.document?.fields;
      if (!fields) continue;
      const obj: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(fields)) {
        obj[k] = fromFirestoreValue(v);
      }
      out.push(obj as T);
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

let lastCommHydrateMs = 0;
export async function hydrateCommissionAndWithdrawalFromFirestore(
  store: {
    commissionRecords: Record<string, MarketplaceCommissionRecord>;
    sellerWithdrawals: Record<string, MarketplaceSellerWithdrawalRequest>;
    coupons: Record<string, MarketplaceCoupon>;
  },
  opts: { callerIdToken?: string; force?: boolean } = {}
): Promise<boolean> {
  const now = Date.now();
  if (!opts.force && now - lastCommHydrateMs < 15_000) return false;
  lastCommHydrateMs = now;

  const [comms, withdrawals, coupons] = await Promise.all([
    fetchCollectionEntitiesFromFirestoreRest<MarketplaceCommissionRecord>('marketplace_commission_records', opts.callerIdToken),
    fetchCollectionEntitiesFromFirestoreRest<MarketplaceSellerWithdrawalRequest>('marketplace_seller_withdrawals', opts.callerIdToken),
    fetchCollectionEntitiesFromFirestoreRest<MarketplaceCoupon>('marketplace_coupons', opts.callerIdToken),
  ]);

  let changed = false;
  for (const row of comms) {
    if (!row?.groupId) continue;
    const prev = store.commissionRecords[row.groupId];
    if (!prev || (row.updatedAtMs || 0) > (prev.updatedAtMs || 0)) {
      store.commissionRecords[row.groupId] = row;
      changed = true;
    }
  }
  for (const w of withdrawals) {
    if (!w?.id) continue;
    const prev = store.sellerWithdrawals[w.id];
    if (!prev || (w.updatedAtMs || 0) > (prev.updatedAtMs || 0)) {
      store.sellerWithdrawals[w.id] = w;
      changed = true;
    }
  }
  for (const c of coupons) {
    if (!c?.id) continue;
    const prev = store.coupons[c.id];
    if (!prev || (c.createdAtMs || 0) > (prev.createdAtMs || 0)) {
      store.coupons[c.id] = c;
      changed = true;
    }
  }
  return changed;
}

