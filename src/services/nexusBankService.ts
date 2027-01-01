import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isOfflineFirestoreError,
  OperationType,
} from '../firebase';
import { apiFetch, parseApiJson } from './apiClient';
import {
  DEFAULT_NEXUS_BANK_CONFIG,
  NexusBankAccount,
  NexusBankAuditLog,
  NexusBankCard,
  NexusBankCardStatus,
  NexusBankCatalogCard,
  NexusBankConfig,
  NexusBankNotification,
  NexusBankPaymentMethod,
  NexusBankPurchase,
  NexusBankTransaction,
  NexusCardCategory,
  NexusCardDurationType,
  NexusP2PTransfer,
} from '../types';

export interface NexusBankWorkspaceData {
  ok: boolean;
  config: NexusBankConfig;
  account: NexusBankAccount;
  catalog: NexusBankCatalogCard[];
  cards: NexusBankCard[];
  purchases: NexusBankPurchase[];
  transactions: NexusBankTransaction[];
  notifications: NexusBankNotification[];
}

export interface NexusBankAdminStats {
  totalCatalogCards: number;
  publishedCatalogCards: number;
  totalSoldCards: number;
  totalRemainingStock: number;
  activeIssuedCards: number;
  suspendedCards: number;
  revokedCards: number;
  expiredCards?: number;
  pendingPurchasesCount: number;
  totalUsersWithAccounts: number;
  totalVirtualBalanceCirculating: number;
  totalXpConverted: number;
  totalTransactions: number;
  silverCardsIssued: number;
  goldCardsIssued: number;
  blackCardsIssued: number;
}

export interface NexusBankUserDirectoryItem {
  uid: string;
  name: string;
  email: string;
  avatar: string;
  verified: boolean;
  balance: number;
  xpAvailable: number;
  level: number;
  accountStatus: NexusBankAccount['status'];
}

export interface NexusBankAdminOverviewData {
  ok: boolean;
  config: NexusBankConfig;
  catalog: NexusBankCatalogCard[];
  accounts: NexusBankAccount[];
  cards: NexusBankCard[];
  purchases: NexusBankPurchase[];
  transactions: NexusBankTransaction[];
  auditLogs: NexusBankAuditLog[];
  userDirectory: NexusBankUserDirectoryItem[];
  stats: NexusBankAdminStats;
}

export function createBankIdempotencyKey(prefix = 'nxb'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function formatBankCurrency(amount: number, currencySymbol = 'NXC'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = Math.abs(safe).toLocaleString('en-US', {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${safe < 0 ? '-' : ''}${formatted} ${currencySymbol}`;
}

export function formatBankDateTime(ms: number | undefined | null): string {
  if (!ms || ms <= 0) return '—';
  try {
    return new Date(ms).toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function maskCardNumber(cardNumberFormatted: string, showFull: boolean): string {
  if (showFull) return cardNumberFormatted;
  const clean = cardNumberFormatted.trim();
  const parts = clean.split(/\s+/);
  if (parts.length === 4) {
    return `${parts[0]} •••• •••• ${parts[3]}`;
  }
  return clean;
}

export function computeDiscountedPrice(
  baseCredits: number,
  baseXp: number,
  cardDiscount: number,
  globalPromoDiscount: number
): { credits: number; xp: number; effectiveDiscount: number } {
  const effectiveDiscount = Math.max(0, Math.min(90, Math.max(cardDiscount || 0, globalPromoDiscount || 0)));
  const factor = (100 - effectiveDiscount) / 100;
  return {
    credits: Math.round(Math.max(0, baseCredits * factor) * 100) / 100,
    xp: Math.max(0, Math.round(baseXp * factor)),
    effectiveDiscount,
  };
}

export function resolveClientDurationDays(
  durationType: NexusCardDurationType = '3_months',
  customDays = 90
): number {
  if (durationType === '1_month') return 30;
  if (durationType === '3_months') return 90;
  if (durationType === '6_months') return 180;
  if (durationType === '12_months') return 365;
  return Math.max(1, Math.min(1825, Math.round(Number(customDays) || 90)));
}

export function calculateClientDurationPricing(
  config: NexusBankConfig,
  catalogCard: Pick<
    NexusBankCatalogCard,
    'priceCredits' | 'priceBdt' | 'xpPrice' | 'discountPercent' | 'defaultDurationDays'
  >,
  durationDays: number,
  isRenewal = false
): { credits: number; xp: number; bdt: number; effectiveDiscount: number } {
  const baseDays = Math.max(1, catalogCard.defaultDurationDays || config.defaultCardDurationDays || 90);
  const ratio = Math.max(0.25, durationDays / baseDays);
  const effectiveDiscount = Math.max(
    0,
    Math.min(90, Math.max(catalogCard.discountPercent || 0, config.promoDiscountPercent || 0))
  );
  const factor = (100 - effectiveDiscount) / 100;
  const renewFactor = isRenewal ? 0.85 : 1;

  const baseCredits = Math.max(0, catalogCard.priceCredits || 0);
  const credits =
    baseCredits > 0 ? Math.round(Math.max(1, baseCredits * ratio * factor * renewFactor) * 100) / 100 : 0;

  const baseXp = Math.max(0, catalogCard.xpPrice || 0);
  const xp = baseXp > 0 ? Math.max(1, Math.round(baseXp * ratio * factor * renewFactor)) : 0;

  const baseBdt =
    typeof catalogCard.priceBdt === 'number' && catalogCard.priceBdt > 0
      ? catalogCard.priceBdt
      : Math.max(10, Math.round(baseCredits * (config.bdtPerNxc || 2) * 100) / 100);
  const bdt = Math.max(1, Math.round(baseBdt * ratio * factor * renewFactor));

  return { credits, xp, bdt, effectiveDiscount };
}

export function formatCardValidityRemaining(expiresAtMs?: number, nowMs = Date.now()): string {
  if (!expiresAtMs || expiresAtMs <= 0) return 'Standard';
  const diff = expiresAtMs - nowMs;
  if (diff <= 0) return 'Expired';
  const days = Math.floor(diff / 86_400_000);
  if (days >= 1) return `${days}d remaining`;
  const hours = Math.max(1, Math.floor(diff / 3_600_000));
  return `${hours}h remaining`;
}

// ===== USER API CALLS =====

export async function fetchNexusBankWorkspace(): Promise<NexusBankWorkspaceData> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await apiFetch('/api/bank/me', {
        withAuth: true,
        cache: 'no-store',
      });
      const data = await parseApiJson<NexusBankWorkspaceData & { error?: string }>(
        res,
        'Unable to load NEXUS BANK workspace.'
      );
      if (!data.ok) {
        throw new Error(data.error || 'Unable to load NEXUS BANK workspace.');
      }
      return data;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status || 0)
          : 0;
      const isAuthOrPolicyError =
        status === 401 || status === 403 || status === 503 || msg.includes('maintenance') || msg.includes('paused');
      if (isAuthOrPolicyError || attempt === 2) {
        throw err instanceof Error ? err : new Error('Unable to load NEXUS BANK workspace.');
      }
      await new Promise((r) => setTimeout(r, 450 * Math.pow(2, attempt)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Unable to load NEXUS BANK workspace.');
}

export interface BankDepositRequestItem {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  amount: number;
  feeCredits?: number;
  totalPayableCredits?: number;
  currency: string;
  paymentMethod: string;
  senderAccount?: string;
  trxId: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  approvedBy?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export async function submitBankDepositRequest(params: {
  amount: number;
  paymentMethod: string;
  senderAccount?: string;
  trxId: string;
}): Promise<{ ok: boolean; deposit: BankDepositRequestItem }> {
  const res = await apiFetch('/api/bank/deposit/request', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    deposit: BankDepositRequestItem;
    error?: string;
  }>(res, 'Deposit request failed.');
  if (!data.ok) {
    throw new Error(data.error || 'Deposit request failed.');
  }
  return data;
}

export async function fetchMyBankDeposits(): Promise<BankDepositRequestItem[]> {
  const res = await apiFetch('/api/bank/deposits', {
    method: 'GET',
    withAuth: true,
  });
  const data = await parseApiJson<{
    ok: boolean;
    deposits?: BankDepositRequestItem[];
    error?: string;
  }>(res, 'Unable to load deposit history.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to load deposit history.');
  }
  return data.deposits || [];
}

export async function fetchAdminBankDeposits(): Promise<{
  deposits: BankDepositRequestItem[];
  counts: { all: number; pending: number; approved: number; rejected: number };
}> {
  const res = await apiFetch('/api/admin/bank/deposits', {
    method: 'GET',
    withAuth: true,
  });
  const data = await parseApiJson<{
    ok: boolean;
    deposits?: BankDepositRequestItem[];
    counts?: { all: number; pending: number; approved: number; rejected: number };
    error?: string;
  }>(res, 'Unable to load deposit queue.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to load deposit queue.');
  }
  return {
    deposits: data.deposits || [],
    counts: data.counts || { all: 0, pending: 0, approved: 0, rejected: 0 },
  };
}

export async function reviewBankDepositAdmin(params: {
  depositId: string;
  action: 'approve' | 'reject';
  adminNote?: string;
}): Promise<{ ok: boolean; deposit: BankDepositRequestItem }> {
  const res = await apiFetch('/api/admin/bank/deposit/action', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    deposit: BankDepositRequestItem;
    error?: string;
  }>(res, 'Deposit action failed.');
  if (!data.ok) {
    throw new Error(data.error || 'Deposit action failed.');
  }
  return data;
}


export async function convertXpToBankBalance(
  xpAmount: number,
  idempotencyKey = createBankIdempotencyKey('xpconv')
): Promise<{
  ok: boolean;
  account: NexusBankAccount;
  transaction: NexusBankTransaction;
  notification: NexusBankNotification;
}> {
  const res = await apiFetch('/api/bank/convert-xp', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ xpAmount, idempotencyKey }),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    account: NexusBankAccount;
    transaction: NexusBankTransaction;
    notification: NexusBankNotification;
  }>(res, 'XP conversion failed.');
  if (!data.ok) {
    throw new Error(data.error || 'XP conversion failed.');
  }
  return data;
}

export async function purchaseCatalogBankCard(params: {
  catalogId: string;
  paymentMethod: NexusBankPaymentMethod;
  durationType?: NexusCardDurationType;
  durationDays?: number;
  senderNumber?: string;
  transactionId?: string;
  channelType?: string;
  paymentProofUrl?: string;
  note?: string;
  idempotencyKey?: string;
}): Promise<{
  ok: boolean;
  account: NexusBankAccount;
  catalogCard: NexusBankCatalogCard;
  purchase: NexusBankPurchase;
  card: NexusBankCard | null;
  transaction: NexusBankTransaction;
  notification: NexusBankNotification;
}> {
  const res = await apiFetch('/api/bank/cards/purchase', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...params,
      idempotencyKey: params.idempotencyKey || createBankIdempotencyKey('buycard'),
    }),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    account: NexusBankAccount;
    catalogCard: NexusBankCatalogCard;
    purchase: NexusBankPurchase;
    card: NexusBankCard | null;
    transaction: NexusBankTransaction;
    notification: NexusBankNotification;
  }>(res, 'Card purchase failed.');
  if (!data.ok) {
    throw new Error(data.error || 'Card purchase failed.');
  }
  return data;
}

export async function renewBankCard(params: {
  cardId: string;
  paymentMethod: NexusBankPaymentMethod;
  durationType?: NexusCardDurationType;
  durationDays?: number;
  senderNumber?: string;
  transactionId?: string;
  channelType?: string;
  paymentProofUrl?: string;
  note?: string;
  idempotencyKey?: string;
}): Promise<{
  ok: boolean;
  account: NexusBankAccount;
  purchase: NexusBankPurchase;
  card: NexusBankCard;
  transaction: NexusBankTransaction;
  notification: NexusBankNotification;
}> {
  const { cardId, ...rest } = params;
  const res = await apiFetch(`/api/bank/cards/${encodeURIComponent(cardId)}/renew`, {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...rest,
      idempotencyKey: params.idempotencyKey || createBankIdempotencyKey('renewcard'),
    }),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    account: NexusBankAccount;
    purchase: NexusBankPurchase;
    card: NexusBankCard;
    transaction: NexusBankTransaction;
    notification: NexusBankNotification;
  }>(res, 'Card renewal failed.');
  if (!data.ok) {
    throw new Error(data.error || 'Card renewal failed.');
  }
  return data;
}

export async function updateBankCardAppearance(
  cardId: string,
  patch: {
    customAccent?: string;
    showQrOnCard?: boolean;
    nicknameLabel?: string;
    isDefault?: boolean;
  }
): Promise<{ ok: boolean; card: NexusBankCard; account?: NexusBankAccount }> {
  const res = await apiFetch(`/api/bank/cards/${encodeURIComponent(cardId)}/appearance`, {
    method: 'PATCH',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    card: NexusBankCard;
    account?: NexusBankAccount;
  }>(res, 'Unable to update card appearance.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to update card appearance.');
  }
  return data;
}

export async function toggleBankCardLock(
  cardId: string,
  locked: boolean
): Promise<{ ok: boolean; card: NexusBankCard; notification?: NexusBankNotification }> {
  const res = await apiFetch(`/api/bank/cards/${encodeURIComponent(cardId)}/lock`, {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ locked }),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    card: NexusBankCard;
    notification?: NexusBankNotification;
  }>(res, 'Unable to update card lock state.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to update card lock state.');
  }
  return data;
}

export async function revealBankCardNumber(cardId: string): Promise<{
  ok: boolean;
  cardId: string;
  cardIdCode: string;
  cardNumberFormatted: string;
  last4: string;
  notice: string;
}> {
  const res = await apiFetch(`/api/bank/cards/${encodeURIComponent(cardId)}/reveal-number`, {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    cardId: string;
    cardIdCode: string;
    cardNumberFormatted: string;
    last4: string;
    notice: string;
  }>(res, 'Unable to reveal card number.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to reveal card number.');
  }
  return data;
}

export async function updateBankSettings(patch: {
  notificationsEnabled?: boolean;
  txAlertsEnabled?: boolean;
  promoAlertsEnabled?: boolean;
}): Promise<{ ok: boolean; account: NexusBankAccount }> {
  const res = await apiFetch('/api/bank/settings', {
    method: 'PATCH',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parseApiJson<{ ok: boolean; error?: string; account: NexusBankAccount }>(
    res,
    'Unable to update bank settings.'
  );
  if (!data.ok) {
    throw new Error(data.error || 'Unable to update bank settings.');
  }
  return data;
}

export async function markBankNotificationRead(
  notifId: string
): Promise<{ ok: boolean; notification: NexusBankNotification }> {
  const res = await apiFetch(`/api/bank/notifications/${encodeURIComponent(notifId)}/read`, {
    method: 'PATCH',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const data = await parseApiJson<{ ok: boolean; error?: string; notification: NexusBankNotification }>(
    res,
    'Unable to update notification.'
  );
  if (!data.ok) {
    throw new Error(data.error || 'Unable to update notification.');
  }
  return data;
}

// ===== REAL-TIME FIRESTORE SUBSCRIPTIONS =====

export function subscribeNexusBankRealtime(
  uid: string,
  callbacks: {
    onConfig?: (config: NexusBankConfig) => void;
    onCatalog?: (catalog: NexusBankCatalogCard[]) => void;
    onAccount?: (account: NexusBankAccount) => void;
    onCards?: (cards: NexusBankCard[]) => void;
    onPurchases?: (purchases: NexusBankPurchase[]) => void;
    onTransactions?: (transactions: NexusBankTransaction[]) => void;
    onNotifications?: (notifications: NexusBankNotification[]) => void;
  }
): () => void {
  if (!uid || !auth.currentUser?.uid) return () => {};

  const unsubs: Array<() => void> = [];

  const handleErr = (op: OperationType, path: string) => (err: unknown) => {
    if (isOfflineFirestoreError(err)) return;
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('missing or insufficient permissions')) {
      try {
        handleFirestoreError(err, op, path);
      } catch {
        // Logged via structured handleFirestoreError
      }
    }
  };

  if (callbacks.onConfig) {
    unsubs.push(
      onSnapshot(
        doc(db, 'nexus_bank_config', 'global'),
        (snap) => {
          if (snap.exists()) {
            const raw = snap.data() as Partial<NexusBankConfig>;
            callbacks.onConfig?.({
              ...DEFAULT_NEXUS_BANK_CONFIG,
              ...raw,
              gameXpRewards: {
                ...DEFAULT_NEXUS_BANK_CONFIG.gameXpRewards,
                ...(raw.gameXpRewards || {}),
              },
              bkash: {
                ...DEFAULT_NEXUS_BANK_CONFIG.bkash,
                ...(raw.bkash || {}),
              },
              nagad: {
                ...DEFAULT_NEXUS_BANK_CONFIG.nagad,
                ...(raw.nagad || {}),
              },
              categoryBenefits: {
                ...DEFAULT_NEXUS_BANK_CONFIG.categoryBenefits,
                ...(raw.categoryBenefits || {}),
              },
              upgradeRequirements: {
                ...DEFAULT_NEXUS_BANK_CONFIG.upgradeRequirements,
                ...(raw.upgradeRequirements || {}),
              },
            });
          }
        },
        handleErr(OperationType.GET, 'nexus_bank_config/global')
      )
    );
  }

  if (callbacks.onCatalog) {
    const qCat = query(collection(db, 'nexus_bank_catalog'), where('published', '==', true), limit(100));
    unsubs.push(
      onSnapshot(
        qCat,
        (snap) => {
          if (snap.empty) return;
          const items = snap.docs
            .map((d) => d.data() as NexusBankCatalogCard)
            .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
          callbacks.onCatalog?.(items);
        },
        handleErr(OperationType.LIST, 'nexus_bank_catalog')
      )
    );
  }

  if (callbacks.onAccount) {
    unsubs.push(
      onSnapshot(
        doc(db, 'nexus_bank_accounts', uid),
        (snap) => {
          if (snap.exists()) {
            const acc = snap.data() as Partial<NexusBankAccount>;
            callbacks.onAccount?.({
              uid: acc.uid || uid,
              displayName: acc.displayName || 'Nexus User',
              email: acc.email || '',
              avatarUrl: acc.avatarUrl || '',
              verified: Boolean(acc.verified),
              balance: Number(acc.balance ?? 0),
              currencyCode: acc.currencyCode || 'NXC',
              currencySymbol: acc.currencySymbol || 'NXC',
              totalCredited: Number(acc.totalCredited ?? 0),
              totalDebited: Number(acc.totalDebited ?? 0),
              xpEarnedTotal: Number(acc.xpEarnedTotal ?? 0),
              xpAdminBonus: Number(acc.xpAdminBonus ?? 0),
              xpConvertedTotal: Number(acc.xpConvertedTotal ?? 0),
              xpSpentTotal: Number(acc.xpSpentTotal ?? 0),
              xpAvailable: Number(acc.xpAvailable ?? 0),
              dailyXpEarned: Number(acc.dailyXpEarned ?? 0),
              dailyXpDayKey: acc.dailyXpDayKey,
              level: Number(acc.level ?? 1),
              activeCardId: acc.activeCardId || '',
              status: acc.status || 'active',
              notificationsEnabled: acc.notificationsEnabled !== false,
              txAlertsEnabled: acc.txAlertsEnabled !== false,
              promoAlertsEnabled: acc.promoAlertsEnabled !== false,
              memberSinceYear: Number(acc.memberSinceYear ?? new Date().getFullYear()),
              createdAtMs: Number(acc.createdAtMs ?? 0),
              updatedAtMs: Number(acc.updatedAtMs ?? 0),
              lastP2pTransferId: acc.lastP2pTransferId,
            });
          }
        },
        handleErr(OperationType.GET, `nexus_bank_accounts/${uid}`)
      )
    );
  }

  if (callbacks.onCards) {
    const qCards = query(collection(db, 'nexus_bank_cards'), where('uid', '==', uid), limit(50));
    unsubs.push(
      onSnapshot(
        qCards,
        (snap) => {
          if (snap.empty) return;
          const items = snap.docs
            .map((d) => d.data() as NexusBankCard)
            .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || (b.issuedAtMs || 0) - (a.issuedAtMs || 0));
          callbacks.onCards?.(items);
        },
        handleErr(OperationType.LIST, 'nexus_bank_cards')
      )
    );
  }

  if (callbacks.onPurchases) {
    const qPur = query(collection(db, 'nexus_bank_purchases'), where('uid', '==', uid), limit(80));
    unsubs.push(
      onSnapshot(
        qPur,
        (snap) => {
          if (snap.empty) return;
          const items = snap.docs
            .map((d) => d.data() as NexusBankPurchase)
            .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
          callbacks.onPurchases?.(items);
        },
        handleErr(OperationType.LIST, 'nexus_bank_purchases')
      )
    );
  }

  if (callbacks.onTransactions) {
    const qTx = query(collection(db, 'nexus_bank_transactions'), where('uid', '==', uid), limit(150));
    unsubs.push(
      onSnapshot(
        qTx,
        (snap) => {
          if (snap.empty) return;
          const items = snap.docs
            .map((d) => d.data() as NexusBankTransaction)
            .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
          callbacks.onTransactions?.(items);
        },
        handleErr(OperationType.LIST, 'nexus_bank_transactions')
      )
    );
  }

  if (callbacks.onNotifications) {
    const qNotif = query(collection(db, 'nexus_bank_notifications'), where('uid', '==', uid), limit(80));
    unsubs.push(
      onSnapshot(
        qNotif,
        (snap) => {
          if (snap.empty) return;
          const items = snap.docs
            .map((d) => d.data() as NexusBankNotification)
            .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
          callbacks.onNotifications?.(items);
        },
        handleErr(OperationType.LIST, 'nexus_bank_notifications')
      )
    );
  }

  return () => {
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore unsubscribe noise
      }
    });
  };
}

// ===== ADMIN API CALLS =====

export async function fetchNexusBankAdminOverview(): Promise<NexusBankAdminOverviewData> {
  const res = await apiFetch('/api/bank/admin/overview', {
    withAuth: true,
    cache: 'no-store',
  });
  const data = await parseApiJson<NexusBankAdminOverviewData & { error?: string }>(
    res,
    'Unable to load NEXUS BANK admin overview.'
  );
  if (!data.ok) {
    throw new Error(data.error || 'Unable to load NEXUS BANK admin overview.');
  }
  return data;
}

export async function saveNexusBankAdminConfig(
  patch: Partial<NexusBankConfig>
): Promise<{ ok: boolean; config: NexusBankConfig; audit: NexusBankAuditLog }> {
  const res = await apiFetch('/api/bank/admin/config', {
    method: 'PUT',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    config: NexusBankConfig;
    audit: NexusBankAuditLog;
  }>(res, 'Unable to update bank configuration.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to update bank configuration.');
  }
  return data;
}

export async function createBankCatalogCard(
  payload: Partial<NexusBankCatalogCard> & { title: string; category: NexusCardCategory }
): Promise<{ ok: boolean; catalogCard: NexusBankCatalogCard; audit: NexusBankAuditLog }> {
  const res = await apiFetch('/api/bank/admin/catalog', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    catalogCard: NexusBankCatalogCard;
    audit: NexusBankAuditLog;
  }>(res, 'Unable to create catalog card.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to create catalog card.');
  }
  return data;
}

export async function updateBankCatalogCard(
  catalogId: string,
  payload: Partial<NexusBankCatalogCard>
): Promise<{ ok: boolean; catalogCard: NexusBankCatalogCard; audit: NexusBankAuditLog }> {
  const res = await apiFetch(`/api/bank/admin/catalog/${encodeURIComponent(catalogId)}`, {
    method: 'PUT',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    catalogCard: NexusBankCatalogCard;
    audit: NexusBankAuditLog;
  }>(res, 'Unable to update catalog card.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to update catalog card.');
  }
  return data;
}

export async function deleteBankCatalogCard(catalogId: string): Promise<void> {
  const res = await apiFetch(`/api/bank/admin/catalog/${encodeURIComponent(catalogId)}`, {
    method: 'DELETE',
    withAuth: true,
  });
  const data = await parseApiJson<{ ok: boolean; error?: string }>(res, 'Unable to delete catalog card.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to delete catalog card.');
  }
}

export async function reviewBankPurchaseRequest(
  purchaseId: string,
  decision: 'approve' | 'reject',
  rejectionReason?: string
): Promise<{ ok: boolean; purchase: NexusBankPurchase; card: NexusBankCard | null }> {
  const res = await apiFetch(`/api/bank/admin/purchases/${encodeURIComponent(purchaseId)}/review`, {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, rejectionReason }),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    purchase: NexusBankPurchase;
    card: NexusBankCard | null;
  }>(res, 'Unable to review purchase request.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to review purchase request.');
  }
  return data;
}

export async function refundBankPurchaseAdmin(
  purchaseId: string,
  reason?: string
): Promise<{ ok: boolean; purchase: NexusBankPurchase; card: NexusBankCard | null; account: NexusBankAccount }> {
  const res = await apiFetch(`/api/bank/admin/purchases/${encodeURIComponent(purchaseId)}/refund`, {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    purchase: NexusBankPurchase;
    card: NexusBankCard | null;
    account: NexusBankAccount;
  }>(res, 'Unable to refund purchase.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to refund purchase.');
  }
  return data;
}

export async function renewBankCardAdmin(
  cardId: string,
  params: { durationType?: NexusCardDurationType; durationDays?: number; reason?: string }
): Promise<{ ok: boolean; card: NexusBankCard; audit: NexusBankAuditLog }> {
  const res = await apiFetch(`/api/bank/admin/cards/${encodeURIComponent(cardId)}/renew`, {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    card: NexusBankCard;
    audit: NexusBankAuditLog;
  }>(res, 'Unable to renew card.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to renew card.');
  }
  return data;
}

export async function replaceBankCardAdmin(
  cardId: string,
  params: { reason?: string; durationDays?: number; reactivate?: boolean }
): Promise<{ ok: boolean; card: NexusBankCard; audit: NexusBankAuditLog }> {
  const res = await apiFetch(`/api/bank/admin/cards/${encodeURIComponent(cardId)}/replace`, {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    card: NexusBankCard;
    audit: NexusBankAuditLog;
  }>(res, 'Unable to replace card number.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to replace card number.');
  }
  return data;
}

export async function updateBankCardExpiryAdmin(
  cardId: string,
  params: { expiresAtMs?: number; expiryIsoDate?: string; reason?: string }
): Promise<{ ok: boolean; card: NexusBankCard; audit: NexusBankAuditLog }> {
  const res = await apiFetch(`/api/bank/admin/cards/${encodeURIComponent(cardId)}/expiry`, {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    card: NexusBankCard;
    audit: NexusBankAuditLog;
  }>(res, 'Unable to update card expiry.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to update card expiry.');
  }
  return data;
}

export async function assignBankCardToUser(params: {
  targetUid: string;
  category: NexusCardCategory;
  catalogId?: string;
  title?: string;
  durationType?: NexusCardDurationType;
  durationDays?: number;
  note?: string;
}): Promise<{ ok: boolean; card: NexusBankCard; audit: NexusBankAuditLog }> {
  const res = await apiFetch('/api/bank/admin/cards/assign', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    card: NexusBankCard;
    audit: NexusBankAuditLog;
  }>(res, 'Unable to assign card.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to assign card.');
  }
  return data;
}

export async function updateBankCardStatusAdmin(
  cardId: string,
  status: NexusBankCardStatus,
  reason?: string
): Promise<{ ok: boolean; card: NexusBankCard }> {
  const res = await apiFetch(`/api/bank/admin/cards/${encodeURIComponent(cardId)}/status`, {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, reason }),
  });
  const data = await parseApiJson<{ ok: boolean; error?: string; card: NexusBankCard }>(
    res,
    'Unable to update card status.'
  );
  if (!data.ok) {
    throw new Error(data.error || 'Unable to update card status.');
  }
  return data;
}

export async function adjustBankAccountAdmin(params: {
  targetUid: string;
  balanceDelta?: number;
  xpBonusDelta?: number;
  accountStatus?: NexusBankAccount['status'];
  reason: string;
}): Promise<{ ok: boolean; account: NexusBankAccount; transaction: NexusBankTransaction | null }> {
  const res = await apiFetch('/api/bank/admin/accounts/adjust', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    account: NexusBankAccount;
    transaction: NexusBankTransaction | null;
  }>(res, 'Unable to adjust account.');
  if (!data.ok) {
    throw new Error(data.error || 'Unable to adjust account.');
  }
  return data;
}

export interface NexusBankRecipientItem {
  uid: string;
  displayName: string;
  email: string;
  avatarUrl: string;
  verified: boolean;
  level: number;
}

export async function searchBankRecipients(queryStr: string): Promise<NexusBankRecipientItem[]> {
  const res = await apiFetch(`/api/bank/p2p/search-recipient?q=${encodeURIComponent(queryStr)}`, {
    withAuth: true,
    cache: 'no-store',
  });
  const data = await parseApiJson<{ ok: boolean; error?: string; recipients: NexusBankRecipientItem[] }>(
    res,
    'Unable to search recipients.'
  );
  if (!data.ok) {
    throw new Error(data.error || 'Unable to search recipients.');
  }
  return data.recipients || [];
}

export async function executeNexusP2PTransfer(params: {
  recipientUid: string;
  currency: 'nxc' | 'xp';
  amount: number;
  note?: string;
}): Promise<{ ok: boolean; transfer: NexusP2PTransfer; senderAccount: NexusBankAccount }> {
  const res = await apiFetch('/api/bank/p2p/transfer', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJson<{
    ok: boolean;
    error?: string;
    transfer: NexusP2PTransfer;
    senderAccount: NexusBankAccount;
  }>(res, 'P2P transfer failed.');
  if (!data.ok) {
    throw new Error(data.error || 'P2P transfer failed.');
  }
  return data;
}

export async function fetchNexusP2PTransfers(): Promise<NexusP2PTransfer[]> {
  const res = await apiFetch('/api/bank/p2p/transfers', {
    withAuth: true,
    cache: 'no-store',
  });
  const data = await parseApiJson<{ ok: boolean; error?: string; transfers: NexusP2PTransfer[] }>(
    res,
    'Unable to load P2P transfers.'
  );
  if (!data.ok) {
    throw new Error(data.error || 'Unable to load P2P transfers.');
  }
  return data.transfers || [];
}
