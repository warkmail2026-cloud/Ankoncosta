import { apiFetch } from './apiClient';
import type {
  CodReconciliationRecord,
  DoubleEntryLedgerEntry,
  MarketplacePaymentMethod,
  PaymentIntentRecord,
  PaymentProConfig,
  PaymentProGatewayReadiness,
  WalletAccount,
} from '../types/marketplace';

export interface PaymentProPublicConfigResponse {
  ok: boolean;
  config: PaymentProConfig;
  gateways: PaymentProGatewayReadiness[];
}

export interface BuyerWalletResponse {
  ok: boolean;
  wallet: WalletAccount;
  ledger: DoubleEntryLedgerEntry[];
  intents: PaymentIntentRecord[];
}

export interface PaymentProAdminOverviewResponse {
  ok: boolean;
  config: PaymentProConfig;
  gateways: PaymentProGatewayReadiness[];
  kpis: {
    totalGatewayCollectionBdt: number;
    totalWalletCreditsBdt: number;
    totalWalletDebitsBdt: number;
    totalCommissionBdt: number;
    totalSellerPayableBdt: number;
    totalRefundsBdt: number;
    totalSettlementsBdt: number;
    totalCodCollectedBdt: number;
    totalCodDiscrepancies: number;
    failedTransactionsCount: number;
    pendingIntentsCount: number;
    totalLedgerEntries: number;
  };
  intents: PaymentIntentRecord[];
  ledger: DoubleEntryLedgerEntry[];
  codReconciliations: CodReconciliationRecord[];
  auditLogs: Array<{
    id: string;
    action: string;
    actor: string;
    targetId?: string;
    detail: string;
    atMs: number;
  }>;
}

export interface SellerPaymentProFinanceResponse {
  ok: boolean;
  directRoutingEligible: boolean;
  defaultCommissionPercent: number;
  settlementSchedule: string;
  settlementWaitDays: number;
  minSettlementAmountBdt: number;
  summary: {
    totalPayableBdt: number;
    totalCommissionBdt: number;
    totalRefundsBdt: number;
  };
  ledger: DoubleEntryLedgerEntry[];
}

export async function fetchPaymentProPublicConfig(): Promise<PaymentProPublicConfigResponse | null> {
  try {
    const res = await apiFetch('/api/payment-pro/config', { method: 'GET', withAuth: false });
    const data = (await res.json().catch(() => null)) as PaymentProPublicConfigResponse | null;
    return res.ok && data?.ok ? data : null;
  } catch {
    return null;
  }
}

export async function fetchBuyerWallet(): Promise<BuyerWalletResponse> {
  const res = await apiFetch('/api/payment-pro/wallet', { method: 'GET', withAuth: true });
  const data = (await res.json().catch(() => ({}))) as BuyerWalletResponse & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not load NEXUS Wallet.');
  }
  return data;
}

export async function createPaymentProIntent(payload: {
  orderId: string;
  totalAmountBdt: number;
  walletAmountBdt?: number;
  gatewayMethod: MarketplacePaymentMethod;
  sellerId?: string;
  sellerName?: string;
  idempotencyKey?: string;
}): Promise<{ ok: boolean; intent?: PaymentIntentRecord; wallet?: WalletAccount; message?: string; error?: string }> {
  const res = await apiFetch('/api/payment-pro/intents/create', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    intent?: PaymentIntentRecord;
    wallet?: WalletAccount;
    message?: string;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.error || 'Unable to initialize payment intent.' };
  }
  return { ok: true, intent: data.intent, wallet: data.wallet, message: data.message };
}

export async function completeWalletOnlyIntent(intentId: string): Promise<{
  ok: boolean;
  intent?: PaymentIntentRecord;
  wallet?: WalletAccount;
  error?: string;
}> {
  const res = await apiFetch(`/api/payment-pro/intents/${encodeURIComponent(intentId)}/complete-wallet-only`, {
    method: 'POST',
    withAuth: true,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    intent?: PaymentIntentRecord;
    wallet?: WalletAccount;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.error || 'Could not finalize wallet payment.' };
  }
  return { ok: true, intent: data.intent, wallet: data.wallet };
}

export async function cancelPaymentProIntent(intentId: string): Promise<{
  ok: boolean;
  intent?: PaymentIntentRecord;
  error?: string;
}> {
  const res = await apiFetch(`/api/payment-pro/intents/${encodeURIComponent(intentId)}/cancel`, {
    method: 'POST',
    withAuth: true,
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; intent?: PaymentIntentRecord; error?: string };
  if (!res.ok || !data.ok) return { ok: false, error: data.error || 'Failed to cancel intent.' };
  return { ok: true, intent: data.intent };
}

export async function fetchPaymentProReceipt(intentId: string): Promise<{
  ok: boolean;
  receipt?: PaymentIntentRecord;
  ledgerEntries?: DoubleEntryLedgerEntry[];
  error?: string;
}> {
  const res = await apiFetch(`/api/payment-pro/receipts/${encodeURIComponent(intentId)}`, {
    method: 'GET',
    withAuth: true,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    receipt?: PaymentIntentRecord;
    ledgerEntries?: DoubleEntryLedgerEntry[];
    error?: string;
  };
  if (!res.ok || !data.ok) return { ok: false, error: data.error || 'Receipt not found.' };
  return { ok: true, receipt: data.receipt, ledgerEntries: data.ledgerEntries };
}

export async function fetchSellerPaymentProFinance(sellerId?: string): Promise<SellerPaymentProFinanceResponse> {
  const q = sellerId ? `?sellerId=${encodeURIComponent(sellerId)}` : '';
  const res = await apiFetch(`/api/payment-pro/seller/finance${q}`, { method: 'GET', withAuth: true });
  const data = (await res.json().catch(() => ({}))) as SellerPaymentProFinanceResponse & { error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Could not load seller finance statement.');
  return data;
}

export async function fetchPaymentProAdminOverview(): Promise<PaymentProAdminOverviewResponse> {
  const res = await apiFetch('/api/payment-pro/admin/overview', { method: 'GET', withAuth: true });
  const data = (await res.json().catch(() => ({}))) as PaymentProAdminOverviewResponse & { error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Could not load Payment Pro Admin overview.');
  return data;
}

export async function savePaymentProAdminConfig(
  patch: Partial<PaymentProConfig>
): Promise<{ ok: boolean; config?: PaymentProConfig; error?: string }> {
  const res = await apiFetch('/api/payment-pro/admin/config', {
    method: 'PUT',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; config?: PaymentProConfig; error?: string };
  if (!res.ok || !data.ok) return { ok: false, error: data.error || 'Failed to save configuration.' };
  return { ok: true, config: data.config };
}

export async function recordCodReconciliation(payload: {
  orderId: string;
  groupId?: string;
  sellerId?: string;
  courierName: string;
  trackingNumber?: string;
  codDueBdt: number;
  collectedBdt: number;
  depositedBdt: number;
  note?: string;
}): Promise<{ ok: boolean; record?: CodReconciliationRecord; error?: string }> {
  const res = await apiFetch('/api/payment-pro/admin/cod-reconciliation/record', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; record?: CodReconciliationRecord; error?: string };
  if (!res.ok || !data.ok) return { ok: false, error: data.error || 'Failed to save COD reconciliation.' };
  return { ok: true, record: data.record };
}

export async function creditBuyerWalletRefund(payload: {
  userId: string;
  orderId: string;
  amountBdt: number;
  reason: string;
}): Promise<{ ok: boolean; wallet?: WalletAccount; error?: string }> {
  const res = await apiFetch('/api/payment-pro/wallet/credit-refund', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; wallet?: WalletAccount; error?: string };
  if (!res.ok || !data.ok) return { ok: false, error: data.error || 'Failed to credit refund to wallet.' };
  return { ok: true, wallet: data.wallet };
}

export async function reverseLedgerEntry(
  entryId: string,
  reason: string
): Promise<{ ok: boolean; error?: string }> {
  const res = await apiFetch('/api/payment-pro/admin/ledger/reversal', {
    method: 'POST',
    withAuth: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entryId, reason }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) return { ok: false, error: data.error || 'Failed to post reversal entry.' };
  return { ok: true };
}

export async function downloadLedgerCsvFromServer(): Promise<void> {
  const res = await apiFetch('/api/payment-pro/admin/export-ledger', { method: 'GET', withAuth: true });
  if (!res.ok) throw new Error('Unable to export ledger CSV.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nexus-payment-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadWalletStatementCsv(entries: DoubleEntryLedgerEntry[], filenamePrefix = 'nexus-wallet-statement'): void {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['Entry ID', 'Date', 'Reference', 'Order ID', 'Type', 'Amount (BDT)', 'Status', 'Note'];
  const rows = entries.map((e) =>
    [
      e.entryId,
      new Date(e.createdAtMs).toISOString(),
      e.referenceId,
      e.orderId || '',
      e.txType,
      e.amountBdt.toFixed(2),
      e.status,
      e.note,
    ]
      .map(esc)
      .join(',')
  );
  const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
