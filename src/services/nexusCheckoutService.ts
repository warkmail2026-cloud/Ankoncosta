import { apiFetch } from './apiClient';
import type { NexusCardDurationType, PlanBillingCycle, SubscriptionPlanId } from '../types';

export type CheckoutProviderId =
  | 'stripe'
  | 'visa'
  | 'mastercard'
  | 'amex'
  | 'paypal'
  | 'bank_transfer'
  | 'bkash'
  | 'bkash_personal'
  | 'bkash_agent'
  | 'bkash_merchant'
  | 'nagad'
  | 'nagad_personal'
  | 'nagad_agent'
  | 'nagad_merchant'
  | 'rocket';

export type CheckoutCategory = 'international' | 'bangladesh' | 'bank';
export type CheckoutPurpose = 'subscription' | 'bank_card' | 'bank_card_renewal';
export type CheckoutMode = 'sandbox' | 'live';
export type CheckoutCurrency = 'USD' | 'BDT' | 'EUR' | 'GBP';

export interface CheckoutInstructionRule {
  id: string;
  titleEn: string;
  titleBn: string;
  bodyEn: string;
  bodyBn: string;
  enabled: boolean;
}

export interface CheckoutProviderPublicConfig {
  id: CheckoutProviderId;
  name: string;
  category: CheckoutCategory;
  enabled: boolean;
  mode: CheckoutMode;
  supportedCurrencies: string[];
  feePercent: number;
  feeFixedBdt: number;
  minAmountBdt: number;
  maxAmountBdt: number;
  instructions: string;
  instructionsBn?: string;
  instructionsVisible?: boolean;
  instructionsMandatory?: boolean;
  instructionRules?: CheckoutInstructionRule[];
  apiConfigured: boolean;
  manualEnabled: boolean;
  manualAccountNumber: string;
  manualAccountType: string;
  manualAccountTitle: string;
  bankName?: string;
  bankBranch?: string;
  routingNumber?: string;
  active: boolean;
  inactiveReason: string;
}

export interface NexusCheckoutPublicConfig {
  configId: string;
  autoPaymentEnabled?: boolean;
  defaultCurrency: CheckoutCurrency;
  usdToBdtRate: number;
  eurToBdtRate: number;
  gbpToBdtRate: number;
  providers: Record<CheckoutProviderId, CheckoutProviderPublicConfig>;
  updatedAtMs: number;
  updatedByUid: string;
}

export interface NexusCheckoutSecretsPayload {
  stripePublishableKey?: string;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  paypalClientId?: string;
  paypalClientSecret?: string;
  paypalWebhookId?: string;
  bkashAppKey?: string;
  bkashAppSecret?: string;
  bkashUsername?: string;
  bkashPassword?: string;
  nagadMerchantId?: string;
  nagadMerchantPrivateKey?: string;
  nagadPgPublicKey?: string;
  rocketMerchantId?: string;
  rocketApiKey?: string;
  sslczStoreId?: string;
  sslczStorePasswd?: string;
}

export interface NexusCheckoutTransactionRecord {
  txId: string;
  idempotencyKey?: string;
  uid: string;
  userEmail: string;
  userName: string;
  purpose: CheckoutPurpose;
  providerId: CheckoutProviderId;
  category: CheckoutCategory;
  currency: string;
  amountBdtEquivalent: number;
  baseAmount: number;
  feeAmount: number;
  totalAmount: number;
  status: 'pending' | 'verified' | 'failed' | 'rejected' | 'refunded' | 'cancelled';
  approvalStatus: 'pending' | 'approved' | 'rejected' | 'not_required';
  environment: 'sandbox' | 'live' | 'manual';
  gatewaySessionId?: string;
  gatewayPaymentIntentId?: string;
  checkoutUrl?: string;
  externalTrxId?: string;
  senderNumber?: string;
  note?: string;
  planId?: Exclude<SubscriptionPlanId, 'free'>;
  billingCycle?: PlanBillingCycle;
  catalogId?: string;
  cardId?: string;
  durationType?: NexusCardDurationType;
  durationDays?: number;
  linkedBankPurchaseId?: string;
  issuedCardId?: string;
  issuedCardIdCode?: string;
  errorMessage?: string;
  reviewedByUid?: string;
  reviewedByEmail?: string;
  reviewedAtMs?: number;
  refundReason?: string;
  refundedAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CheckoutQuoteResponse {
  ok: boolean;
  uid: string;
  productTitle: string;
  amountBdtEquivalent: number;
  requiresAdminApproval: boolean;
  provider: CheckoutProviderPublicConfig;
  currency: string;
  baseAmount: number;
  feeAmount: number;
  totalAmount: number;
  exchangeRate: number;
}

export interface AdminCheckoutSecretHint {
  configured: boolean;
  mask: string;
}

export interface AdminCheckoutOverviewResponse {
  ok: boolean;
  config: NexusCheckoutPublicConfig;
  secretHints: Record<string, AdminCheckoutSecretHint>;
  transactions: NexusCheckoutTransactionRecord[];
}

export function formatCheckoutMoney(amount: number, currency: string): string {
  const code = (currency || 'USD').toUpperCase();
  const safe = Number.isFinite(amount) ? amount : 0;
  if (code === 'BDT') {
    return `৳${Math.round(safe).toLocaleString()}`;
  }
  const sym = code === 'EUR' ? '€' : code === 'GBP' ? '£' : '$';
  return `${sym}${safe.toFixed(2)} ${code}`;
}

export async function fetchPublicCheckoutConfig(): Promise<NexusCheckoutPublicConfig> {
  const res = await apiFetch('/api/checkout/config', { method: 'GET', withAuth: false });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    config?: NexusCheckoutPublicConfig;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.config) {
    throw new Error(data.error || 'Unable to load payment gateway configuration.');
  }
  return data.config;
}

export async function fetchCheckoutQuote(params: {
  purpose: CheckoutPurpose;
  providerId: CheckoutProviderId;
  currency: string;
  planId?: Exclude<SubscriptionPlanId, 'free'>;
  billingCycle?: PlanBillingCycle;
  catalogId?: string;
  cardId?: string;
  durationType?: NexusCardDurationType;
  durationDays?: number;
}): Promise<CheckoutQuoteResponse> {
  const res = await apiFetch('/api/checkout/quote', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as CheckoutQuoteResponse & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to calculate payment quote.');
  }
  return data;
}

export async function createHostedCheckoutSession(params: {
  purpose: CheckoutPurpose;
  providerId: CheckoutProviderId;
  currency: string;
  planId?: Exclude<SubscriptionPlanId, 'free'>;
  billingCycle?: PlanBillingCycle;
  catalogId?: string;
  cardId?: string;
  durationType?: NexusCardDurationType;
  durationDays?: number;
  userName?: string;
  idempotencyKey?: string;
}): Promise<{ transaction: NexusCheckoutTransactionRecord; checkoutUrl: string }> {
  const res = await apiFetch('/api/checkout/create-session', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    transaction?: NexusCheckoutTransactionRecord;
    checkoutUrl?: string;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.transaction || !data.checkoutUrl) {
    throw new Error(data.error || 'Unable to initialize secure payment session.');
  }
  return { transaction: data.transaction, checkoutUrl: data.checkoutUrl };
}

export async function verifyHostedCheckoutSession(txId: string): Promise<{
  ok: boolean;
  pending?: boolean;
  alreadyVerified?: boolean;
  pendingAdminReview?: boolean;
  transaction?: NexusCheckoutTransactionRecord;
  error?: string;
}> {
  const res = await apiFetch('/api/checkout/verify-session', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ txId }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    pending?: boolean;
    alreadyVerified?: boolean;
    pendingAdminReview?: boolean;
    transaction?: NexusCheckoutTransactionRecord;
    error?: string;
  };
  if (!res.ok && res.status !== 202) {
    throw new Error(data.error || 'Payment verification failed.');
  }
  return {
    ok: Boolean(data.ok),
    pending: Boolean(data.pending),
    alreadyVerified: Boolean(data.alreadyVerified),
    pendingAdminReview: Boolean(data.pendingAdminReview),
    transaction: data.transaction,
    error: data.error,
  };
}

export async function submitManualCheckoutPayment(params: {
  purpose: CheckoutPurpose;
  providerId:
    | 'bkash'
    | 'bkash_personal'
    | 'bkash_agent'
    | 'bkash_merchant'
    | 'nagad'
    | 'nagad_personal'
    | 'nagad_agent'
    | 'nagad_merchant'
    | 'rocket'
    | 'bank_transfer';
  planId?: Exclude<SubscriptionPlanId, 'free'>;
  billingCycle?: PlanBillingCycle;
  catalogId?: string;
  cardId?: string;
  durationType?: NexusCardDurationType;
  durationDays?: number;
  senderNumber: string;
  transactionId: string;
  note?: string;
  userName?: string;
}): Promise<NexusCheckoutTransactionRecord> {
  const res = await apiFetch('/api/checkout/submit-manual', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    transaction?: NexusCheckoutTransactionRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.transaction) {
    throw new Error(data.error || 'Unable to submit manual payment proof.');
  }
  return data.transaction;
}

export async function fetchMyCheckoutTransactions(): Promise<NexusCheckoutTransactionRecord[]> {
  const res = await apiFetch('/api/checkout/my-transactions', {
    method: 'GET',
    withAuth: true,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    transactions?: NexusCheckoutTransactionRecord[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to load payment transactions.');
  }
  return Array.isArray(data.transactions) ? data.transactions : [];
}

export async function fetchAdminCheckoutOverview(): Promise<AdminCheckoutOverviewResponse> {
  const res = await apiFetch('/api/checkout/admin/overview', {
    method: 'GET',
    withAuth: true,
  });
  const data = (await res.json().catch(() => ({}))) as AdminCheckoutOverviewResponse & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to load Admin Checkout Control Center.');
  }
  return data;
}

export async function saveAdminCheckoutConfig(params: {
  config?: Partial<NexusCheckoutPublicConfig>;
  secrets?: Partial<NexusCheckoutSecretsPayload>;
}): Promise<NexusCheckoutPublicConfig> {
  const res = await apiFetch('/api/checkout/admin/config', {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    config?: NexusCheckoutPublicConfig;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.config) {
    throw new Error(data.error || 'Unable to save checkout gateway settings.');
  }
  return data.config;
}

export async function reviewAdminCheckoutTransaction(
  txId: string,
  decision: 'approve' | 'reject',
  rejectionReason?: string
): Promise<NexusCheckoutTransactionRecord> {
  const res = await apiFetch(`/api/checkout/admin/transactions/${encodeURIComponent(txId)}/review`, {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ decision, rejectionReason }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    transaction?: NexusCheckoutTransactionRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.transaction) {
    throw new Error(data.error || 'Unable to review checkout transaction.');
  }
  return data.transaction;
}

export async function refundAdminCheckoutTransaction(
  txId: string,
  reason?: string
): Promise<NexusCheckoutTransactionRecord> {
  const res = await apiFetch(`/api/checkout/admin/transactions/${encodeURIComponent(txId)}/refund`, {
    method: 'POST',
    withAuth: true,
    body: JSON.stringify({ reason }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    transaction?: NexusCheckoutTransactionRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.transaction) {
    throw new Error(data.error || 'Unable to issue transaction refund.');
  }
  return data.transaction;
}
