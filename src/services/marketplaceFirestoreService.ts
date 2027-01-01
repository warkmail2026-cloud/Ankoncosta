import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type { MarketplaceProduct } from '../types/marketplace';
import { MAX_PRODUCT_IMAGES } from './marketplaceProductMediaService';

const PRODUCTS_COLLECTION = 'marketplace_products';
const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function cleanFirestoreImages(images: string[]): string[] {
  return (Array.isArray(images) ? images : [])
    .map((u) => String(u || '').trim())
    .filter((u) => {
      if (!u) return false;
      // Never persist huge base64 blobs inside Firestore documents
      if (u.startsWith('data:') && u.length > 4096) return false;
      return u.length <= 4096;
    })
    .slice(0, MAX_PRODUCT_IMAGES);
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

function sanitizeProductForFirestore(product: MarketplaceProduct) {
  const now = Date.now();
  return stripUndefined({
    id: String(product.id || '').trim().slice(0, 128),
    sellerId: String(product.sellerId || '').trim().slice(0, 128),
    sellerOwnerUid: String(product.sellerOwnerUid || '').trim().slice(0, 128),
    sellerStoreName: String(product.sellerStoreName || 'Verified Store').trim().slice(0, 120) || 'Verified Store',
    sellerVerified: Boolean(product.sellerVerified),
    sellerIsOfficial: Boolean(product.sellerIsOfficial),
    name: String(product.name || '').trim().slice(0, 160),
    shortDescription: String(product.shortDescription || '').trim().slice(0, 400),
    fullDescription: String(product.fullDescription || '').trim().slice(0, 8000),
    images: cleanFirestoreImages(product.images),
    videoUrl: String(product.videoUrl || '').trim().slice(0, 1024),
    originalPriceBdt: Number(product.originalPriceBdt || product.sellingPriceBdt || 0),
    sellingPriceBdt: Math.max(1, Number(product.sellingPriceBdt || 1)),
    discountPercent: Math.max(0, Math.min(99, Number(product.discountPercent || 0))),
    hasValidDiscount: Boolean(product.hasValidDiscount),
    categoryId: String(product.categoryId || 'electronics').trim().slice(0, 80) || 'electronics',
    subcategory: String(product.subcategory || '').trim().slice(0, 80),
    brand: String(product.brand || '').trim().slice(0, 80),
    sku: String(product.sku || '').trim().slice(0, 64),
    stockQty: Math.max(0, Math.floor(Number(product.stockQty || 0))),
    soldCount: Math.max(0, Math.floor(Number(product.soldCount || 0))),
    specifications:
      product.specifications && typeof product.specifications === 'object' ? product.specifications : {},
    variants: Array.isArray(product.variants) ? product.variants.slice(0, 30) : [],
    warrantyInfo: String(product.warrantyInfo || '').trim().slice(0, 240),
    deliveryInfo: String(product.deliveryInfo || '').trim().slice(0, 240),
    estimatedDeliveryDays: String(product.estimatedDeliveryDays || '2-5 days').trim().slice(0, 60) || '2-5 days',
    deliveryFeeBdt: Math.max(0, Number(product.deliveryFeeBdt ?? 80)),
    freeDeliveryEligible: Boolean(product.freeDeliveryEligible),
    codEligible: product.codEligible !== false,
    returnPolicyDays: Math.max(0, Math.min(60, Math.floor(Number(product.returnPolicyDays ?? 7)))),
    returnPolicyText: String(product.returnPolicyText || '').trim().slice(0, 320),
    tags: Array.isArray(product.tags) ? product.tags.slice(0, 20) : [],
    isFeatured: Boolean(product.isFeatured),
    isTrending: Boolean(product.isTrending),
    isBestSeller: Boolean(product.isBestSeller),
    isFlashSale: Boolean(product.isFlashSale),
    isDailyDeal: Boolean(product.isDailyDeal),
    isMegaSale: Boolean(product.isMegaSale),
    isNewArrival: product.isNewArrival !== false,
    ratingAvg: Math.max(0, Math.min(5, Number(product.ratingAvg || 0))),
    reviewCount: Math.max(0, Math.floor(Number(product.reviewCount || 0))),
    status: product.status || 'active',
    adminNote: product.adminNote ? String(product.adminNote).slice(0, 320) : undefined,
    suspiciousPriceFlag: Boolean(product.suspiciousPriceFlag),
    suspiciousPriceReason: product.suspiciousPriceReason
      ? String(product.suspiciousPriceReason).slice(0, 320)
      : undefined,
    priceHistory: Array.isArray(product.priceHistory) ? product.priceHistory.slice(0, 40) : [],
    buyMoreTiers: Array.isArray(product.buyMoreTiers) ? product.buyMoreTiers.slice(0, 8) : [],
    isGiftEligible: Boolean(product.isGiftEligible),
    contactOverride:
      product.contactOverride && typeof product.contactOverride === 'object'
        ? product.contactOverride
        : null,
    createdAtMs: Number(product.createdAtMs || now),
    updatedAtMs: Number(product.updatedAtMs || now),
  });
}

function normalizeDocToProduct(id: string, raw: Record<string, unknown>): MarketplaceProduct {
  const now = Date.now();
  return {
    id: String(raw.id || id),
    sellerId: String(raw.sellerId || ''),
    sellerOwnerUid: String(raw.sellerOwnerUid || ''),
    sellerStoreName: String(raw.sellerStoreName || 'Verified Store'),
    sellerVerified: Boolean(raw.sellerVerified),
    sellerIsOfficial: Boolean(raw.sellerIsOfficial),
    name: String(raw.name || ''),
    shortDescription: String(raw.shortDescription || ''),
    fullDescription: String(raw.fullDescription || ''),
    images: Array.isArray(raw.images) ? raw.images.map((x) => String(x || '')).filter(Boolean) : [],
    videoUrl: raw.videoUrl ? String(raw.videoUrl) : undefined,
    originalPriceBdt: Number(raw.originalPriceBdt || raw.sellingPriceBdt || 0),
    sellingPriceBdt: Number(raw.sellingPriceBdt || 0),
    discountPercent: Number(raw.discountPercent || 0),
    hasValidDiscount: Boolean(raw.hasValidDiscount),
    categoryId: String(raw.categoryId || 'electronics'),
    subcategory: raw.subcategory ? String(raw.subcategory) : undefined,
    brand: String(raw.brand || ''),
    sku: String(raw.sku || ''),
    stockQty: Number(raw.stockQty || 0),
    soldCount: Number(raw.soldCount || 0),
    specifications:
      raw.specifications && typeof raw.specifications === 'object'
        ? (raw.specifications as Record<string, string>)
        : {},
    variants: Array.isArray(raw.variants) ? (raw.variants as MarketplaceProduct['variants']) : [],
    warrantyInfo: raw.warrantyInfo ? String(raw.warrantyInfo) : undefined,
    deliveryInfo: raw.deliveryInfo ? String(raw.deliveryInfo) : undefined,
    estimatedDeliveryDays: String(raw.estimatedDeliveryDays || '2-5 days'),
    deliveryFeeBdt: Number(raw.deliveryFeeBdt ?? 80),
    freeDeliveryEligible: Boolean(raw.freeDeliveryEligible),
    codEligible: raw.codEligible !== false,
    returnPolicyDays: Number(raw.returnPolicyDays ?? 7),
    returnPolicyText: raw.returnPolicyText ? String(raw.returnPolicyText) : undefined,
    tags: Array.isArray(raw.tags) ? raw.tags.map((t) => String(t)) : [],
    isFeatured: Boolean(raw.isFeatured),
    isTrending: Boolean(raw.isTrending),
    isBestSeller: Boolean(raw.isBestSeller),
    isFlashSale: Boolean(raw.isFlashSale),
    isDailyDeal: Boolean(raw.isDailyDeal),
    isMegaSale: Boolean(raw.isMegaSale),
    isNewArrival: Boolean(raw.isNewArrival),
    ratingAvg: Number(raw.ratingAvg || 0),
    reviewCount: Number(raw.reviewCount || 0),
    status: (raw.status as MarketplaceProduct['status']) || 'active',
    adminNote: raw.adminNote ? String(raw.adminNote) : undefined,
    suspiciousPriceFlag: Boolean(raw.suspiciousPriceFlag),
    suspiciousPriceReason: raw.suspiciousPriceReason ? String(raw.suspiciousPriceReason) : undefined,
    priceHistory: Array.isArray(raw.priceHistory)
      ? (raw.priceHistory as MarketplaceProduct['priceHistory'])
      : [],
    buyMoreTiers: Array.isArray(raw.buyMoreTiers)
      ? (raw.buyMoreTiers as MarketplaceProduct['buyMoreTiers'])
      : [],
    isGiftEligible: Boolean(raw.isGiftEligible),
    contactOverride:
      raw.contactOverride && typeof raw.contactOverride === 'object'
        ? (raw.contactOverride as MarketplaceProduct['contactOverride'])
        : null,
    createdAtMs: Number(raw.createdAtMs || now),
    updatedAtMs: Number(raw.updatedAtMs || now),
  };
}

export async function saveMarketplaceProductToFirestore(
  product: MarketplaceProduct,
  mode: 'create' | 'update' = 'update'
): Promise<void> {
  if (!auth.currentUser?.uid) return;
  if (!SAFE_DOC_ID_RE.test(product.id)) {
    throw new Error('Invalid product document ID.');
  }
  const docPath = `${PRODUCTS_COLLECTION}/${product.id}`;
  const ref = doc(db, PRODUCTS_COLLECTION, product.id);
  const clean = sanitizeProductForFirestore(product);

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists() || mode === 'create') {
      if (!existingSnap.exists()) {
        await setDoc(ref, {
          ...clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return;
      }
    }

    const existingData = existingSnap.data() || {};
    const updatePayload: Record<string, unknown> = {
      ...clean,
      createdAtMs: existingData.createdAtMs ?? clean.createdAtMs,
      createdAt: existingData.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await updateDoc(ref, updatePayload);
  } catch (err) {
    handleFirestoreError(err, mode === 'create' ? OperationType.CREATE : OperationType.UPDATE, docPath);
  }
}

export async function softDeleteMarketplaceProductInFirestore(productId: string): Promise<void> {
  if (!auth.currentUser?.uid || !SAFE_DOC_ID_RE.test(productId)) return;
  const docPath = `${PRODUCTS_COLLECTION}/${productId}`;
  const ref = doc(db, PRODUCTS_COLLECTION, productId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      status: 'removed',
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function fetchActiveMarketplaceProductsFromFirestore(
  maxItems = 200
): Promise<MarketplaceProduct[]> {
  if (!auth.currentUser?.uid) return [];
  try {
    const q = query(
      collection(db, PRODUCTS_COLLECTION),
      where('status', 'in', ['active', 'out_of_stock']),
      orderBy('createdAtMs', 'desc'),
      limit(Math.min(200, Math.max(1, maxItems)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeDocToProduct(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, PRODUCTS_COLLECTION);
  }
}

export async function fetchSellerMarketplaceProductsFromFirestore(
  sellerOwnerUid: string,
  maxItems = 200
): Promise<MarketplaceProduct[]> {
  if (!auth.currentUser?.uid || !sellerOwnerUid) return [];
  try {
    const q = query(
      collection(db, PRODUCTS_COLLECTION),
      where('sellerOwnerUid', '==', sellerOwnerUid),
      orderBy('createdAtMs', 'desc'),
      limit(Math.min(200, Math.max(1, maxItems)))
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => normalizeDocToProduct(d.id, d.data() as Record<string, unknown>))
      .filter((p) => p.status !== 'removed');
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, PRODUCTS_COLLECTION);
  }
}

export async function fetchAdminMarketplaceProductsFromFirestore(
  maxItems = 200
): Promise<MarketplaceProduct[]> {
  if (!auth.currentUser?.uid) return [];
  try {
    const q = query(
      collection(db, PRODUCTS_COLLECTION),
      orderBy('createdAtMs', 'desc'),
      limit(Math.min(200, Math.max(1, maxItems)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeDocToProduct(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, PRODUCTS_COLLECTION);
  }
}

export async function fetchMarketplaceProductByIdFromFirestore(
  productId: string
): Promise<MarketplaceProduct | null> {
  if (!auth.currentUser?.uid || !SAFE_DOC_ID_RE.test(productId)) return null;
  const docPath = `${PRODUCTS_COLLECTION}/${productId}`;
  try {
    const snap = await getDoc(doc(db, PRODUCTS_COLLECTION, productId));
    if (!snap.exists()) return null;
    const item = normalizeDocToProduct(snap.id, snap.data() as Record<string, unknown>);
    return item.status === 'removed' ? null : item;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, docPath);
  }
}

/**
 * Merges two product lists by `id`, deduplicating cleanly and keeping the newest updatedAtMs.
 */
export function mergeProductsById(
  primary: MarketplaceProduct[],
  secondary: MarketplaceProduct[],
  excludeRemoved = true
): MarketplaceProduct[] {
  const map = new Map<string, MarketplaceProduct>();
  for (const item of [...secondary, ...primary]) {
    if (!item || !item.id) continue;
    const existing = map.get(item.id);
    if (!existing || (item.updatedAtMs || 0) >= (existing.updatedAtMs || 0)) {
      map.set(item.id, item);
    }
  }
  const merged = Array.from(map.values());
  const filtered = excludeRemoved ? merged.filter((p) => p.status !== 'removed') : merged;
  filtered.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  return filtered;
}
