import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { auth } from '../firebase';
import { apiFetch } from './apiClient';
import type {
  MarketplaceProfileVisibility,
  MarketplacePublicBuyerProfile,
  MarketplacePublicIdentity,
  MarketplaceReview,
  MarketplaceSeller,
  MarketplaceShoppingCollection,
} from '../types/marketplace';

export interface MarketplaceOpenTarget {
  view: 'tab' | 'store' | 'product' | 'seller_studio' | 'delivery_panel';
  sellerId?: string;
  productId?: string;
  tab?: 'home' | 'categories' | 'search' | 'cart' | 'account';
}

export interface MarketplaceIdentityActions {
  openBuyerProfile: (user: {
    uid: string;
    name: string;
    avatar?: string;
    username?: string;
  }) => void;
  openSellerStore: (sellerId: string) => void;
  openMarketplaceProduct: (productId: string) => void;
  openMarketplace: (target?: MarketplaceOpenTarget) => void;
  startMarketplaceChat?: (user: { uid: string; name: string; contextText?: string }) => void;
}

const noop = () => {};

const MarketplaceIdentityActionContext = createContext<MarketplaceIdentityActions>({
  openBuyerProfile: noop,
  openSellerStore: noop,
  openMarketplaceProduct: noop,
  openMarketplace: noop,
});

export const MarketplaceIdentityActionProvider: React.FC<{
  value: MarketplaceIdentityActions;
  children: React.ReactNode;
}> = ({ value, children }) =>
  React.createElement(MarketplaceIdentityActionContext.Provider, { value }, children);

export function useMarketplaceIdentityActions(): MarketplaceIdentityActions {
  return useContext(MarketplaceIdentityActionContext);
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Public endpoints work without token
  }
  return headers;
}

async function reqJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await apiFetch(path, {
    ...init,
    headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
  });
  const data = (await res.json().catch(() => ({ ok: false, error: 'Invalid server response.' }))) as T & {
    ok?: boolean;
    error?: string;
  };
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const DEFAULT_MARKETPLACE_VISIBILITY: MarketplaceProfileVisibility = {
  showBuyerBadge: true,
  showSellerBadge: true,
  showStoreOnPublicProfile: true,
  showProductsOnPublicProfile: true,
  showPublicReviews: true,
  showStoreFollowers: true,
  showShoppingCollections: true,
};

interface CacheEntry {
  identity: MarketplacePublicIdentity;
  fetchedAtMs: number;
}

const IDENTITY_TTL_MS = 45_000;
const identityCache = new Map<string, CacheEntry>();
const pendingSingle = new Map<string, Promise<MarketplacePublicIdentity | null>>();
const listeners = new Set<(changedUid?: string) => void>();

export function subscribeMarketplaceIdentity(cb: (changedUid?: string) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function notifyMarketplaceIdentityChanged(uid?: string, next?: MarketplacePublicIdentity): void {
  if (uid && next) {
    identityCache.set(uid, { identity: next, fetchedAtMs: Date.now() });
  } else if (uid) {
    identityCache.delete(uid);
  } else {
    identityCache.clear();
  }
  listeners.forEach((cb) => cb(uid));
}

export function getCachedMarketplaceIdentity(uid?: string | null): MarketplacePublicIdentity | null {
  if (!uid) return null;
  const hit = identityCache.get(uid);
  if (!hit) return null;
  if (Date.now() - hit.fetchedAtMs > IDENTITY_TTL_MS) return null;
  return hit.identity;
}

export async function fetchMarketplaceIdentity(uid: string, force = false): Promise<MarketplacePublicIdentity | null> {
  if (!uid) return null;
  if (!force) {
    const cached = getCachedMarketplaceIdentity(uid);
    if (cached) return cached;
  }
  const existing = pendingSingle.get(uid);
  if (existing && !force) return existing;

  const p = reqJson<{ ok: boolean; identity: MarketplacePublicIdentity }>(
    `/api/marketplace/identity/${encodeURIComponent(uid)}`
  )
    .then((res) => {
      identityCache.set(uid, { identity: res.identity, fetchedAtMs: Date.now() });
      return res.identity;
    })
    .catch(() => null)
    .finally(() => {
      pendingSingle.delete(uid);
    });
  pendingSingle.set(uid, p);
  return p;
}

export async function fetchMarketplaceIdentitiesBatch(
  uids: string[],
  force = false
): Promise<Record<string, MarketplacePublicIdentity>> {
  const unique = Array.from(new Set(uids.map((u) => (u || '').trim()).filter(Boolean)));
  const out: Record<string, MarketplacePublicIdentity> = {};
  const toFetch: string[] = [];

  for (const uid of unique) {
    const cached = !force ? getCachedMarketplaceIdentity(uid) : null;
    if (cached) out[uid] = cached;
    else toFetch.push(uid);
  }

  for (let i = 0; i < toFetch.length; i += 50) {
    const chunk = toFetch.slice(i, i + 50);
    try {
      const res = await reqJson<{ ok: boolean; identities: Record<string, MarketplacePublicIdentity> }>(
        `/api/marketplace/identities/batch?uids=${encodeURIComponent(chunk.join(','))}`
      );
      const now = Date.now();
      for (const [k, v] of Object.entries(res.identities || {})) {
        identityCache.set(k, { identity: v, fetchedAtMs: now });
        out[k] = v;
      }
    } catch {
      // Ignore transient network errors for optional badge hydration
    }
  }
  return out;
}

export function useMarketplaceIdentity(uid?: string | null): MarketplacePublicIdentity | null {
  const cleanUid = (uid || '').trim();
  const [identity, setIdentity] = useState<MarketplacePublicIdentity | null>(() =>
    cleanUid ? getCachedMarketplaceIdentity(cleanUid) : null
  );

  useEffect(() => {
    if (!cleanUid) {
      setIdentity(null);
      return;
    }
    let alive = true;
    const cached = getCachedMarketplaceIdentity(cleanUid);
    if (cached) setIdentity(cached);
    void fetchMarketplaceIdentity(cleanUid).then((res) => {
      if (alive && res) setIdentity(res);
    });
    const unsub = subscribeMarketplaceIdentity((changedUid) => {
      if (changedUid && changedUid !== cleanUid) return;
      const fresh = getCachedMarketplaceIdentity(cleanUid);
      if (fresh && alive) {
        setIdentity(fresh);
        return;
      }
      void fetchMarketplaceIdentity(cleanUid, true).then((res) => {
        if (alive && res) setIdentity(res);
      });
    });
    return () => {
      alive = false;
      unsub();
    };
  }, [cleanUid]);

  return identity;
}

export function useMarketplaceIdentitiesBatch(
  uids: Array<string | undefined | null>
): Record<string, MarketplacePublicIdentity> {
  const key = useMemo(
    () =>
      Array.from(new Set(uids.map((u) => (u || '').trim()).filter(Boolean)))
        .sort()
        .join(','),
    [uids]
  );

  const [map, setMap] = useState<Record<string, MarketplacePublicIdentity>>(() => {
    if (!key) return {};
    const initial: Record<string, MarketplacePublicIdentity> = {};
    for (const u of key.split(',')) {
      const hit = getCachedMarketplaceIdentity(u);
      if (hit) initial[u] = hit;
    }
    return initial;
  });

  useEffect(() => {
    if (!key) return;
    let alive = true;
    const list = key.split(',');
    void fetchMarketplaceIdentitiesBatch(list).then((res) => {
      if (alive) setMap((prev) => ({ ...prev, ...res }));
    });
    const unsub = subscribeMarketplaceIdentity((changedUid) => {
      if (changedUid && !list.includes(changedUid)) return;
      void fetchMarketplaceIdentitiesBatch(changedUid ? [changedUid] : list, true).then((res) => {
        if (alive) setMap((prev) => ({ ...prev, ...res }));
      });
    });
    return () => {
      alive = false;
      unsub();
    };
  }, [key]);

  return map;
}

export async function fetchPublicBuyerProfile(
  uid: string
): Promise<MarketplacePublicBuyerProfile> {
  const res = await reqJson<{ ok: boolean; profile: MarketplacePublicBuyerProfile }>(
    `/api/marketplace/public/buyer/${encodeURIComponent(uid)}`
  );
  return res.profile;
}

export async function toggleFollowBuyerProfile(
  uid: string
): Promise<{ following: boolean; followersCount: number }> {
  return reqJson<{ ok: boolean; following: boolean; followersCount: number }>(
    `/api/marketplace/public/buyer/${encodeURIComponent(uid)}/follow`,
    { method: 'POST' }
  );
}

export interface MarketplaceVisibilityPayload {
  visibility: MarketplaceProfileVisibility;
  publicBio: string;
  shoppingInterests: string[];
  collections: MarketplaceShoppingCollection[];
  identity: MarketplacePublicIdentity;
}

export async function fetchMyMarketplaceVisibility(): Promise<MarketplaceVisibilityPayload> {
  return reqJson<MarketplaceVisibilityPayload & { ok: boolean }>('/api/marketplace/visibility');
}

export async function saveMyMarketplaceVisibility(patch: {
  visibility?: Partial<MarketplaceProfileVisibility>;
  publicBio?: string;
  shoppingInterests?: string[];
  collections?: MarketplaceShoppingCollection[];
}): Promise<MarketplaceVisibilityPayload> {
  const res = await reqJson<MarketplaceVisibilityPayload & { ok: boolean }>(
    '/api/marketplace/visibility',
    {
      method: 'PUT',
      body: JSON.stringify(patch),
    }
  );
  if (res.identity?.uid) {
    notifyMarketplaceIdentityChanged(res.identity.uid, res.identity);
  }
  return res;
}

export interface AdminMarketplaceIdentityRow {
  identity: MarketplacePublicIdentity;
  displayName: string;
  email: string;
  phone?: string;
  authProvider?: 'google' | 'facebook' | 'email' | 'phone' | string;
  accountType?: 'Buyer' | 'Seller' | 'Buyer + Seller';
  buyerOrdersCount: number;
  buyerFollowersCount: number;
  seller: MarketplaceSeller | null;
  application?: import('../types/marketplace').MarketplaceSellerApplication | null;
  publicBio: string;
  shoppingInterests: string[];
  updatedAtMs?: number;
}

export interface AdminMarketplaceIdentitiesResponse {
  ok: boolean;
  identities: AdminMarketplaceIdentityRow[];
  reviews: MarketplaceReview[];
  counts: {
    totalBuyers: number;
    totalSellers: number;
    verifiedSellers: number;
    pendingSellers: number;
    suspendedOrDeactivated: number;
  };
}

export async function fetchAdminMarketplaceIdentities(params?: {
  q?: string;
  accountType?: 'all' | 'buyer' | 'seller' | 'both';
}): Promise<AdminMarketplaceIdentitiesResponse> {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.accountType && params.accountType !== 'all') qs.set('accountType', params.accountType);
  const query = qs.toString();
  return reqJson<AdminMarketplaceIdentitiesResponse>(
    `/api/marketplace/admin/identities${query ? `?${query}` : ''}`
  );
}

export async function updateAdminUserMobile(
  uid: string,
  phone: string
): Promise<{ ok: boolean; uid: string; phone: string }> {
  return reqJson<{ ok: boolean; uid: string; phone: string }>(
    `/api/marketplace/admin/users/${encodeURIComponent(uid)}/mobile`,
    {
      method: 'PATCH',
      body: JSON.stringify({ phone }),
    }
  );
}
