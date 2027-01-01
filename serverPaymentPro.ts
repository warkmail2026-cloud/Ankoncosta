import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { getServerDataFilePath, resolveServerDir } from './serverDataDir.ts';
import type {
  CodReconciliationRecord,
  CodReconciliationStatus,
  DoubleEntryLedgerEntry,
  DoubleEntryTxType,
  MarketplacePaymentMethod,
  PaymentIntentRecord,
  PaymentProConfig,
  PaymentProGatewayReadiness,
  PaymentProLifecycleStatus,
  PaymentRouteMode,
  WalletAccount,
} from './src/types/marketplace.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

export interface PaymentProRouteDeps {
  verifyFirebaseBearerToken: (req: express.Request) => Promise<{
    uid: string;
    email?: string;
    emailVerified?: boolean;
    idToken: string;
  }>;
  isAuthorizedAdmin: (uid: string, email: string | undefined, idToken: string) => Promise<boolean>;
}

interface PaymentProAuditLog {
  id: string;
  action: string;
  actor: string;
  targetId?: string;
  detail: string;
  atMs: number;
}

interface PaymentProStore {
  version: 1;
  config: PaymentProConfig;
  wallets: Record<string, WalletAccount>;
  intents: Record<string, PaymentIntentRecord>;
  ledger: DoubleEntryLedgerEntry[];
  codReconciliations: Record<string, CodReconciliationRecord>;
  processedWebhookKeys: Record<string, number>;
  auditLogs: PaymentProAuditLog[];
  receiptSeq: number;
}

function roundBdt(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function getStorePath(): string {
  const override = String(process.env.PAYMENT_PRO_STORE_FILE || '').trim();
  if (override) return override;
  return getServerDataFilePath('.nexus-payment-pro-store.json', __dirname);
}

function createDefaultConfig(): PaymentProConfig {
  return {
    routingMode: 'managed',
    allowMixedWalletGateway: true,
    allowDirectSellerRouting: false,
    directSellerApprovedIds: [],
    defaultCommissionPercent: 8,
    settlementWaitDays: 3,
    minSettlementAmountBdt: 500,
    settlementSchedule: 'weekly',
    walletMaxOrderUsagePercent: 100,
    walletReservationTtlMinutes: 30,
    supportedPayoutMethods: ['bkash', 'nagad', 'rocket', 'bank_transfer'],
    enabledPaymentMethods: ['cod', 'bkash', 'nagad', 'rocket', 'visa', 'mastercard', 'sslcommerz', 'nexus_wallet'],
    updatedAtMs: Date.now(),
  };
}

function createEmptyStore(): PaymentProStore {
  return {
    version: 1,
    config: createDefaultConfig(),
    wallets: {},
    intents: {},
    ledger: [],
    codReconciliations: {},
    processedWebhookKeys: {},
    auditLogs: [],
    receiptSeq: 1,
  };
}

function loadStore(): PaymentProStore {
  const filePath = getStorePath();
  try {
    if (!fs.existsSync(filePath)) return createEmptyStore();
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PaymentProStore>;
    return {
      version: 1,
      config: { ...createDefaultConfig(), ...(parsed.config || {}) },
      wallets: parsed.wallets && typeof parsed.wallets === 'object' ? parsed.wallets : {},
      intents: parsed.intents && typeof parsed.intents === 'object' ? parsed.intents : {},
      ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [],
      codReconciliations:
        parsed.codReconciliations && typeof parsed.codReconciliations === 'object'
          ? parsed.codReconciliations
          : {},
      processedWebhookKeys:
        parsed.processedWebhookKeys && typeof parsed.processedWebhookKeys === 'object'
          ? parsed.processedWebhookKeys
          : {},
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs.slice(0, 500) : [],
      receiptSeq: typeof parsed.receiptSeq === 'number' && parsed.receiptSeq > 0 ? parsed.receiptSeq : 1,
    };
  } catch {
    return createEmptyStore();
  }
}

function saveStore(store: PaymentProStore): void {
  const filePath = getStorePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  const safeStore: PaymentProStore = {
    ...store,
    version: 1,
    auditLogs: store.auditLogs.slice(0, 500),
  };
  fs.writeFileSync(tmpPath, JSON.stringify(safeStore, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function getOrCreateWallet(store: PaymentProStore, userId: string): WalletAccount {
  const cleanId = String(userId || '').trim();
  if (!store.wallets[cleanId]) {
    store.wallets[cleanId] = {
      userId: cleanId,
      availableBalanceBdt: 0,
      reservedBalanceBdt: 0,
      pendingRefundBdt: 0,
      totalCreditsBdt: 0,
      totalDebitsBdt: 0,
      currency: 'BDT',
      updatedAtMs: Date.now(),
    };
  }
  return store.wallets[cleanId];
}

function appendLedgerEntry(
  store: PaymentProStore,
  entry: Omit<DoubleEntryLedgerEntry, 'entryId' | 'currency' | 'status' | 'createdAtMs'>
): DoubleEntryLedgerEntry {
  const amt = roundBdt(entry.amountBdt);
  if (amt <= 0) {
    throw new Error('Ledger amount must be greater than zero.');
  }
  if (entry.idempotencyKey) {
    const existing = store.ledger.find((l) => l.idempotencyKey === entry.idempotencyKey);
    if (existing) return existing;
  }
  const full: DoubleEntryLedgerEntry = {
    ...entry,
    entryId: `LGR-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    amountBdt: amt,
    currency: 'BDT',
    status: 'completed',
    createdAtMs: Date.now(),
  };
  store.ledger.unshift(full);
  return full;
}

function appendAudit(store: PaymentProStore, action: string, actor: string, detail: string, targetId?: string): void {
  store.auditLogs.unshift({
    id: `AUD-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    action,
    actor,
    targetId,
    detail: detail.slice(0, 400),
    atMs: Date.now(),
  });
}

function nextReceiptId(store: PaymentProStore): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const seq = String(store.receiptSeq++).padStart(6, '0');
  return `NXP-${ymd}-${seq}`;
}

export function getGatewayReadinessMatrix(): PaymentProGatewayReadiness[] {
  const has = (...keys: string[]) => keys.every((k) => Boolean(String(process.env[k] || '').trim()));
  const webhookSecretOk = has('PAYMENT_WEBHOOK_SECRET');
  return [
    {
      id: 'cod',
      label: 'Cash on Delivery (COD)',
      configured: true,
      requiredEnvVars: [],
      supportsWebhookVerification: false,
      mode: 'manual_cod',
    },
    {
      id: 'nexus_wallet',
      label: 'NEXUS Wallet (Internal Ledger)',
      configured: true,
      requiredEnvVars: [],
      supportsWebhookVerification: false,
      mode: 'live_env_ready',
    },
    {
      id: 'bkash',
      label: 'bKash Payment Gateway',
      configured: has('BKASH_APP_KEY', 'BKASH_APP_SECRET', 'BKASH_USERNAME', 'BKASH_PASSWORD'),
      requiredEnvVars: ['BKASH_APP_KEY', 'BKASH_APP_SECRET', 'BKASH_USERNAME', 'BKASH_PASSWORD'],
      supportsWebhookVerification: webhookSecretOk,
      mode: has('BKASH_APP_KEY', 'BKASH_APP_SECRET', 'BKASH_USERNAME', 'BKASH_PASSWORD')
        ? 'live_env_ready'
        : 'missing_credentials',
    },
    {
      id: 'nagad',
      label: 'Nagad Payment Gateway',
      configured: has('NAGAD_MERCHANT_ID', 'NAGAD_MERCHANT_PRIVATE_KEY', 'NAGAD_PG_PUBLIC_KEY'),
      requiredEnvVars: ['NAGAD_MERCHANT_ID', 'NAGAD_MERCHANT_PRIVATE_KEY', 'NAGAD_PG_PUBLIC_KEY'],
      supportsWebhookVerification: webhookSecretOk,
      mode: has('NAGAD_MERCHANT_ID', 'NAGAD_MERCHANT_PRIVATE_KEY', 'NAGAD_PG_PUBLIC_KEY')
        ? 'live_env_ready'
        : 'missing_credentials',
    },
    {
      id: 'sslcommerz',
      label: 'SSLCommerz (Visa / Mastercard / Banking)',
      configured: has('SSLCZ_STORE_ID', 'SSLCZ_STORE_PASSWD'),
      requiredEnvVars: ['SSLCZ_STORE_ID', 'SSLCZ_STORE_PASSWD'],
      supportsWebhookVerification: webhookSecretOk,
      mode: has('SSLCZ_STORE_ID', 'SSLCZ_STORE_PASSWD') ? 'live_env_ready' : 'missing_credentials',
    },
    {
      id: 'stripe',
      label: 'Stripe Cards (Visa / Mastercard)',
      configured: has('STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'),
      requiredEnvVars: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'],
      supportsWebhookVerification: has('STRIPE_WEBHOOK_SECRET'),
      mode: has('STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET')
        ? 'live_env_ready'
        : 'missing_credentials',
    },
  ];
}

function isGatewayConfigured(method: MarketplacePaymentMethod): boolean {
  if (method === 'cod' || method === 'nexus_wallet') return true;
  const matrix = getGatewayReadinessMatrix();
  if (method === 'visa' || method === 'mastercard' || method === 'debit_card' || method === 'credit_card' || method === 'debit_credit_card') {
    return Boolean(matrix.find((m) => m.id === 'sslcommerz')?.configured || matrix.find((m) => m.id === 'stripe')?.configured);
  }
  return Boolean(matrix.find((m) => m.id === method)?.configured);
}

function releaseExpiredReservations(store: PaymentProStore): number {
  const now = Date.now();
  let released = 0;
  for (const intent of Object.values(store.intents)) {
    if (
      (intent.status === 'PENDING' || intent.status === 'UNPAID' || intent.status === 'PROCESSING') &&
      intent.walletReservedBdt > 0 &&
      now > intent.expiresAtMs
    ) {
      const wallet = getOrCreateWallet(store, intent.buyerUid);
      const releaseAmt = Math.min(intent.walletReservedBdt, wallet.reservedBalanceBdt);
      if (releaseAmt > 0) {
        wallet.reservedBalanceBdt = roundBdt(wallet.reservedBalanceBdt - releaseAmt);
        wallet.availableBalanceBdt = roundBdt(wallet.availableBalanceBdt + releaseAmt);
        wallet.updatedAtMs = now;
        appendLedgerEntry(store, {
          referenceId: intent.receiptId,
          idempotencyKey: `rel_exp_${intent.intentId}`,
          orderId: intent.orderId,
          intentId: intent.intentId,
          userId: intent.buyerUid,
          sellerId: intent.sellerId,
          txType: 'wallet_reservation_release',
          debitAccount: `wallet_reserved:${intent.buyerUid}`,
          creditAccount: `wallet_available:${intent.buyerUid}`,
          amountBdt: releaseAmt,
          source: 'system',
          note: `Auto-released expired wallet reservation for intent ${intent.intentId}`,
        });
      }
      intent.walletReservedBdt = 0;
      intent.status = 'CANCELLED';
      intent.failureReason = 'Payment intent expired; wallet reservation released.';
      intent.updatedAtMs = now;
      released += 1;
    }
  }
  return released;
}

function verifyWebhookHmac(rawPayload: string, providedSig: string, secret: string): boolean {
  if (!secret || !providedSig) return false;
  try {
    const expectedHex = crypto.createHmac('sha256', secret).update(rawPayload, 'utf8').digest('hex');
    const cleanSig = providedSig.replace(/^sha256=/i, '').trim().toLowerCase();
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(cleanSig, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function resolveEffectiveRoute(
  config: PaymentProConfig,
  sellerId: string | undefined,
  requestedRoute?: PaymentRouteMode
): 'managed' | 'direct_seller' {
  const mode = requestedRoute || config.routingMode;
  if (
    (mode === 'direct_seller' || mode === 'hybrid') &&
    config.allowDirectSellerRouting &&
    sellerId &&
    config.directSellerApprovedIds.includes(sellerId)
  ) {
    return 'direct_seller';
  }
  return 'managed';
}

function requireAdmin(deps: PaymentProRouteDeps) {
  return async (req: express.Request) => {
    const caller = await deps.verifyFirebaseBearerToken(req);
    const ok = await deps.isAuthorizedAdmin(caller.uid, caller.email, caller.idToken);
    if (!ok) {
      const err = new Error('Admin authorization required.') as Error & { status?: number };
      err.status = 403;
      throw err;
    }
    return caller;
  };
}

export function registerPaymentProRoutes(app: express.Express, deps: PaymentProRouteDeps): void {
  const checkAdmin = requireAdmin(deps);

  // Public safe routing config + gateway readiness (ZERO secret values exposed)
  app.get('/api/payment-pro/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const store = loadStore();
    res.json({
      ok: true,
      config: {
        routingMode: store.config.routingMode,
        allowMixedWalletGateway: store.config.allowMixedWalletGateway,
        allowDirectSellerRouting: store.config.allowDirectSellerRouting,
        defaultCommissionPercent: store.config.defaultCommissionPercent,
        settlementWaitDays: store.config.settlementWaitDays,
        minSettlementAmountBdt: store.config.minSettlementAmountBdt,
        settlementSchedule: store.config.settlementSchedule,
        walletMaxOrderUsagePercent: store.config.walletMaxOrderUsagePercent,
        supportedPayoutMethods: store.config.supportedPayoutMethods,
        enabledPaymentMethods: store.config.enabledPaymentMethods,
      },
      gateways: getGatewayReadinessMatrix(),
    });
  });

  // Buyer: wallet summary, active reservations & immutable ledger history
  app.get('/api/payment-pro/wallet', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await deps.verifyFirebaseBearerToken(req);
      const store = loadStore();
      if (releaseExpiredReservations(store) > 0) saveStore(store);

      const wallet = getOrCreateWallet(store, caller.uid);
      const entries = store.ledger.filter((l) => l.userId === caller.uid).slice(0, 150);
      const intents = Object.values(store.intents)
        .filter((i) => i.buyerUid === caller.uid)
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 80);

      res.json({
        ok: true,
        wallet,
        ledger: entries,
        intents,
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Sign in required to view your wallet.',
      });
    }
  });

  // Admin: credit approved refund into buyer wallet (atomic & idempotent)
  app.post('/api/payment-pro/wallet/credit-refund', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await checkAdmin(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const userId = String(body.userId || '').trim();
      const orderId = String(body.orderId || '').trim();
      const amountBdt = roundBdt(Number(body.amountBdt));
      const reason = String(body.reason || 'Approved refund credit').trim().slice(0, 240);
      const idempotencyKey =
        String(body.idempotencyKey || '').trim() ||
        `wallet_refund_${userId}_${orderId}_${amountBdt}`;

      if (!userId || !orderId || amountBdt <= 0) {
        res.status(400).json({ ok: false, error: 'Valid userId, orderId, and positive amountBdt are required.' });
        return;
      }

      const store = loadStore();
      const duplicate = store.ledger.find((l) => l.idempotencyKey === idempotencyKey);
      if (duplicate) {
        res.json({ ok: true, deduplicated: true, wallet: getOrCreateWallet(store, userId), entry: duplicate });
        return;
      }

      const wallet = getOrCreateWallet(store, userId);
      wallet.availableBalanceBdt = roundBdt(wallet.availableBalanceBdt + amountBdt);
      wallet.totalCreditsBdt = roundBdt(wallet.totalCreditsBdt + amountBdt);
      wallet.updatedAtMs = Date.now();

      const entry = appendLedgerEntry(store, {
        referenceId: `RFD-${orderId}`,
        idempotencyKey,
        orderId,
        userId,
        txType: 'wallet_credit',
        debitAccount: 'nexus_refund_pool',
        creditAccount: `wallet_available:${userId}`,
        amountBdt,
        source: 'admin',
        note: reason,
        auditActor: caller.email || caller.uid,
      });

      appendAudit(
        store,
        'wallet_refund_credited',
        caller.email || caller.uid,
        `Credited ৳${amountBdt} to ${userId} for order ${orderId}`,
        entry.entryId
      );
      saveStore(store);

      res.json({ ok: true, wallet, entry });
    } catch (err) {
      const status = (err as { status?: number })?.status || 401;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to credit wallet refund.',
      });
    }
  });

  // Buyer: create hybrid payment intent (wallet-only, gateway-only, or mixed wallet + gateway)
  app.post('/api/payment-pro/intents/create', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await deps.verifyFirebaseBearerToken(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const orderId = String(body.orderId || '').trim();
      const totalAmountBdt = roundBdt(Number(body.totalAmountBdt));
      const requestedWalletBdt = roundBdt(Math.max(0, Number(body.walletAmountBdt || 0)));
      const gatewayMethod = String(body.gatewayMethod || 'cod').trim() as MarketplacePaymentMethod;
      const sellerId = typeof body.sellerId === 'string' ? body.sellerId.trim() : undefined;
      const sellerName = typeof body.sellerName === 'string' ? body.sellerName.trim().slice(0, 120) : undefined;
      const idempotencyKey =
        String(body.idempotencyKey || '').trim() ||
        `intent_${caller.uid}_${orderId}_${totalAmountBdt}_${requestedWalletBdt}_${gatewayMethod}`;

      if (!orderId || totalAmountBdt <= 0) {
        res.status(400).json({ ok: false, error: 'Valid orderId and positive totalAmountBdt are required.' });
        return;
      }

      const store = loadStore();
      releaseExpiredReservations(store);

      const existing = Object.values(store.intents).find((i) => i.idempotencyKey === idempotencyKey);
      if (existing) {
        res.json({ ok: true, deduplicated: true, intent: existing });
        return;
      }

      const wallet = getOrCreateWallet(store, caller.uid);
      const maxPct = Math.max(0, Math.min(100, store.config.walletMaxOrderUsagePercent));
      const maxByPolicy = roundBdt((totalAmountBdt * maxPct) / 100);
      const walletAppliedBdt = roundBdt(
        Math.min(requestedWalletBdt, wallet.availableBalanceBdt, totalAmountBdt, maxByPolicy)
      );
      const remainingGatewayBdt = roundBdt(Math.max(0, totalAmountBdt - walletAppliedBdt));

      if (walletAppliedBdt > 0 && remainingGatewayBdt > 0 && !store.config.allowMixedWalletGateway) {
        res.status(400).json({
          ok: false,
          error: 'Mixed Wallet + Gateway payment is currently disabled by Admin.',
        });
        return;
      }

      const effectiveRoute = resolveEffectiveRoute(store.config, sellerId);
      const gatewayConfigured = remainingGatewayBdt === 0 ? true : isGatewayConfigured(gatewayMethod);
      const now = Date.now();
      const ttlMs = Math.max(5, store.config.walletReservationTtlMinutes) * 60_000;
      const intentId = `PAY-${now}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const receiptId = nextReceiptId(store);

      if (walletAppliedBdt > 0) {
        if (wallet.availableBalanceBdt < walletAppliedBdt) {
          res.status(400).json({ ok: false, error: 'Insufficient available NEXUS Wallet balance.' });
          return;
        }
        wallet.availableBalanceBdt = roundBdt(wallet.availableBalanceBdt - walletAppliedBdt);
        wallet.reservedBalanceBdt = roundBdt(wallet.reservedBalanceBdt + walletAppliedBdt);
        wallet.updatedAtMs = now;
        appendLedgerEntry(store, {
          referenceId: receiptId,
          idempotencyKey: `res_${intentId}`,
          orderId,
          intentId,
          userId: caller.uid,
          sellerId,
          txType: 'wallet_reservation',
          debitAccount: `wallet_available:${caller.uid}`,
          creditAccount: `wallet_reserved:${caller.uid}`,
          amountBdt: walletAppliedBdt,
          source: 'checkout',
          note: `Reserved ৳${walletAppliedBdt} wallet balance for order ${orderId}`,
          auditActor: caller.email || caller.uid,
        });
      }

      const intent: PaymentIntentRecord = {
        intentId,
        receiptId,
        idempotencyKey,
        orderId,
        buyerUid: caller.uid,
        buyerEmail: caller.email,
        sellerId,
        sellerName,
        routeMode: store.config.routingMode,
        effectiveRoute,
        totalAmountBdt,
        walletAppliedBdt,
        walletReservedBdt: walletAppliedBdt,
        remainingGatewayBdt,
        gatewayMethod: remainingGatewayBdt === 0 ? 'nexus_wallet' : gatewayMethod,
        gatewayConfigured,
        status: remainingGatewayBdt === 0 ? 'PENDING' : gatewayConfigured ? 'PROCESSING' : 'UNPAID',
        webhookVerified: false,
        webhookEvents: [],
        expiresAtMs: now + ttlMs,
        createdAtMs: now,
        updatedAtMs: now,
      };

      store.intents[intentId] = intent;
      appendAudit(
        store,
        'payment_intent_created',
        caller.email || caller.uid,
        `Order ${orderId} total ৳${totalAmountBdt} (wallet ৳${walletAppliedBdt} + gateway ৳${remainingGatewayBdt} via ${intent.gatewayMethod})`,
        intentId
      );
      saveStore(store);

      res.json({
        ok: true,
        intent,
        wallet,
        message:
          !gatewayConfigured && remainingGatewayBdt > 0
            ? `Gateway "${gatewayMethod}" does not have live server credentials configured yet. No payment has been simulated.`
            : undefined,
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to create payment intent.',
      });
    }
  });

  // Buyer: finalize a 100% wallet-covered payment intent atomically
  app.post('/api/payment-pro/intents/:intentId/complete-wallet-only', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await deps.verifyFirebaseBearerToken(req);
      const intentId = String(req.params.intentId || '').trim();
      const store = loadStore();
      const intent = store.intents[intentId];
      if (!intent) {
        res.status(404).json({ ok: false, error: 'Payment intent not found.' });
        return;
      }
      if (intent.buyerUid !== caller.uid) {
        res.status(403).json({ ok: false, error: 'Not authorized for this payment intent.' });
        return;
      }
      if (intent.status === 'PAID') {
        res.json({ ok: true, deduplicated: true, intent, wallet: getOrCreateWallet(store, caller.uid) });
        return;
      }
      if (intent.remainingGatewayBdt > 0) {
        res.status(400).json({
          ok: false,
          error: 'This order still has a remaining gateway balance that must be verified via webhook before finalizing.',
        });
        return;
      }
      if (intent.walletReservedBdt < intent.totalAmountBdt) {
        res.status(400).json({ ok: false, error: 'Insufficient reserved wallet balance.' });
        return;
      }

      const now = Date.now();
      const wallet = getOrCreateWallet(store, caller.uid);
      wallet.reservedBalanceBdt = roundBdt(Math.max(0, wallet.reservedBalanceBdt - intent.walletReservedBdt));
      wallet.totalDebitsBdt = roundBdt(wallet.totalDebitsBdt + intent.totalAmountBdt);
      wallet.updatedAtMs = now;

      const commissionBdt = roundBdt((intent.totalAmountBdt * store.config.defaultCommissionPercent) / 100);
      const sellerPayableBdt = roundBdt(Math.max(0, intent.totalAmountBdt - commissionBdt));

      appendLedgerEntry(store, {
        referenceId: intent.receiptId,
        idempotencyKey: `wdebit_${intent.intentId}`,
        orderId: intent.orderId,
        intentId: intent.intentId,
        userId: caller.uid,
        sellerId: intent.sellerId,
        txType: 'wallet_debit',
        debitAccount: `wallet_reserved:${caller.uid}`,
        creditAccount: 'marketplace_escrow',
        amountBdt: intent.totalAmountBdt,
        source: 'checkout',
        note: `Completed full NEXUS Wallet payment for order ${intent.orderId}`,
        auditActor: caller.email || caller.uid,
      });

      if (commissionBdt > 0) {
        appendLedgerEntry(store, {
          referenceId: intent.receiptId,
          idempotencyKey: `comm_${intent.intentId}`,
          orderId: intent.orderId,
          intentId: intent.intentId,
          userId: caller.uid,
          sellerId: intent.sellerId,
          txType: 'marketplace_commission',
          debitAccount: 'marketplace_escrow',
          creditAccount: 'platform_commission_revenue',
          amountBdt: commissionBdt,
          source: 'checkout',
          note: `Commission (${store.config.defaultCommissionPercent}%) on order ${intent.orderId}`,
        });
      }

      if (sellerPayableBdt > 0 && intent.sellerId) {
        appendLedgerEntry(store, {
          referenceId: intent.receiptId,
          idempotencyKey: `spay_${intent.intentId}`,
          orderId: intent.orderId,
          intentId: intent.intentId,
          userId: caller.uid,
          sellerId: intent.sellerId,
          txType: 'seller_payable',
          debitAccount: 'marketplace_escrow',
          creditAccount: `seller_pending:${intent.sellerId}`,
          amountBdt: sellerPayableBdt,
          source: 'checkout',
          note: `Pending seller payable for order ${intent.orderId}`,
        });
      }

      intent.walletReservedBdt = 0;
      intent.status = 'PAID';
      intent.gatewayTransactionId = intent.receiptId;
      intent.updatedAtMs = now;
      appendAudit(
        store,
        'wallet_only_payment_completed',
        caller.email || caller.uid,
        `Finalized ৳${intent.totalAmountBdt} wallet payment for ${intent.orderId}`,
        intent.intentId
      );
      saveStore(store);

      res.json({ ok: true, intent, wallet });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to finalize wallet payment.',
      });
    }
  });

  // Buyer/Admin: cancel pending payment intent & automatically release any wallet reservation
  app.post('/api/payment-pro/intents/:intentId/cancel', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await deps.verifyFirebaseBearerToken(req);
      const intentId = String(req.params.intentId || '').trim();
      const store = loadStore();
      const intent = store.intents[intentId];
      if (!intent) {
        res.status(404).json({ ok: false, error: 'Payment intent not found.' });
        return;
      }
      const isAdmin = await deps.isAuthorizedAdmin(caller.uid, caller.email, caller.idToken);
      if (intent.buyerUid !== caller.uid && !isAdmin) {
        res.status(403).json({ ok: false, error: 'Not authorized to cancel this payment intent.' });
        return;
      }
      if (intent.status === 'PAID') {
        res.status(400).json({ ok: false, error: 'Paid intents cannot be cancelled; use the refund workflow.' });
        return;
      }

      const now = Date.now();
      const wallet = getOrCreateWallet(store, intent.buyerUid);
      if (intent.walletReservedBdt > 0) {
        const relAmt = Math.min(intent.walletReservedBdt, wallet.reservedBalanceBdt);
        if (relAmt > 0) {
          wallet.reservedBalanceBdt = roundBdt(wallet.reservedBalanceBdt - relAmt);
          wallet.availableBalanceBdt = roundBdt(wallet.availableBalanceBdt + relAmt);
          wallet.updatedAtMs = now;
          appendLedgerEntry(store, {
            referenceId: intent.receiptId,
            idempotencyKey: `rel_cancel_${intent.intentId}`,
            orderId: intent.orderId,
            intentId: intent.intentId,
            userId: intent.buyerUid,
            sellerId: intent.sellerId,
            txType: 'wallet_reservation_release',
            debitAccount: `wallet_reserved:${intent.buyerUid}`,
            creditAccount: `wallet_available:${intent.buyerUid}`,
            amountBdt: relAmt,
            source: isAdmin ? 'admin' : 'checkout',
            note: `Released wallet reservation upon cancellation of intent ${intent.intentId}`,
            auditActor: caller.email || caller.uid,
          });
        }
        intent.walletReservedBdt = 0;
      }
      intent.status = 'CANCELLED';
      intent.updatedAtMs = now;
      saveStore(store);

      res.json({ ok: true, intent, wallet });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Cancellation failed.' });
    }
  });

  // Trusted HMAC-SHA256 verified Payment Gateway Webhook
  app.post('/api/payment-pro/webhooks/:provider', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const provider = String(req.params.provider || '').trim().toLowerCase();
    const secretEnvKey =
      provider === 'stripe' ? 'STRIPE_WEBHOOK_SECRET' : 'PAYMENT_WEBHOOK_SECRET';
    const webhookSecret = String(process.env[secretEnvKey] || '').trim();

    if (!webhookSecret) {
      res.status(503).json({
        ok: false,
        error: `${secretEnvKey} is not configured on the server; webhook verification refused.`,
      });
      return;
    }

    const rawBody = JSON.stringify(req.body || {});
    const signature = String(req.headers['x-nexus-signature'] || req.headers['stripe-signature'] || '').trim();
    if (!verifyWebhookHmac(rawBody, signature, webhookSecret)) {
      res.status(401).json({ ok: false, error: 'Invalid webhook HMAC signature.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const intentId = String(body.intentId || '').trim();
    const eventId = String(body.eventId || `${provider}_${intentId}_${body.status || ''}`).trim();
    const txId = String(body.transactionId || '').trim();
    const rawStatus = String(body.status || '').trim().toUpperCase();

    const store = loadStore();
    if (store.processedWebhookKeys[eventId]) {
      res.json({ ok: true, deduplicated: true });
      return;
    }

    const intent = store.intents[intentId];
    if (!intent) {
      res.status(404).json({ ok: false, error: 'Payment intent not found.' });
      return;
    }

    const now = Date.now();
    store.processedWebhookKeys[eventId] = now;
    intent.webhookEvents.push(`${provider}:${rawStatus}:${now}`);
    intent.webhookVerified = true;

    if (rawStatus === 'PAID' || rawStatus === 'SUCCEEDED') {
      if (intent.status !== 'PAID') {
        const wallet = getOrCreateWallet(store, intent.buyerUid);
        if (intent.walletReservedBdt > 0) {
          const debitAmt = Math.min(intent.walletReservedBdt, wallet.reservedBalanceBdt);
          wallet.reservedBalanceBdt = roundBdt(wallet.reservedBalanceBdt - debitAmt);
          wallet.totalDebitsBdt = roundBdt(wallet.totalDebitsBdt + debitAmt);
          wallet.updatedAtMs = now;
          appendLedgerEntry(store, {
            referenceId: intent.receiptId,
            idempotencyKey: `wh_wdebit_${intent.intentId}`,
            orderId: intent.orderId,
            intentId: intent.intentId,
            userId: intent.buyerUid,
            sellerId: intent.sellerId,
            txType: 'wallet_debit',
            debitAccount: `wallet_reserved:${intent.buyerUid}`,
            creditAccount: 'marketplace_escrow',
            amountBdt: debitAmt,
            source: 'webhook',
            note: `Finalized wallet portion after verified ${provider} webhook`,
          });
          intent.walletReservedBdt = 0;
        }
        if (intent.remainingGatewayBdt > 0) {
          appendLedgerEntry(store, {
            referenceId: intent.receiptId,
            idempotencyKey: `wh_gw_${intent.intentId}`,
            orderId: intent.orderId,
            intentId: intent.intentId,
            userId: intent.buyerUid,
            sellerId: intent.sellerId,
            txType: 'payment_collection',
            debitAccount: `gateway_${provider}`,
            creditAccount: 'marketplace_escrow',
            amountBdt: intent.remainingGatewayBdt,
            source: 'webhook',
            note: `Verified ${provider} collection (${txId || eventId}) for order ${intent.orderId}`,
          });
        }
        const commissionBdt = roundBdt((intent.totalAmountBdt * store.config.defaultCommissionPercent) / 100);
        const sellerPayableBdt = roundBdt(Math.max(0, intent.totalAmountBdt - commissionBdt));
        if (commissionBdt > 0) {
          appendLedgerEntry(store, {
            referenceId: intent.receiptId,
            idempotencyKey: `wh_comm_${intent.intentId}`,
            orderId: intent.orderId,
            intentId: intent.intentId,
            userId: intent.buyerUid,
            sellerId: intent.sellerId,
            txType: 'marketplace_commission',
            debitAccount: 'marketplace_escrow',
            creditAccount: 'platform_commission_revenue',
            amountBdt: commissionBdt,
            source: 'webhook',
            note: `Marketplace commission (${store.config.defaultCommissionPercent}%) on ${intent.orderId}`,
          });
        }
        if (sellerPayableBdt > 0 && intent.sellerId) {
          appendLedgerEntry(store, {
            referenceId: intent.receiptId,
            idempotencyKey: `wh_spay_${intent.intentId}`,
            orderId: intent.orderId,
            intentId: intent.intentId,
            userId: intent.buyerUid,
            sellerId: intent.sellerId,
            txType: 'seller_payable',
            debitAccount: 'marketplace_escrow',
            creditAccount: `seller_pending:${intent.sellerId}`,
            amountBdt: sellerPayableBdt,
            source: 'webhook',
            note: `Pending seller payable after verified payment on ${intent.orderId}`,
          });
        }
        intent.status = 'PAID';
        intent.gatewayTransactionId = txId || eventId;
        intent.updatedAtMs = now;
        appendAudit(store, 'webhook_payment_paid', `webhook:${provider}`, `Verified payment for ${intent.orderId}`, intent.intentId);
      }
    } else if (rawStatus === 'FAILED' || rawStatus === 'CANCELLED') {
      if (intent.walletReservedBdt > 0) {
        const wallet = getOrCreateWallet(store, intent.buyerUid);
        const relAmt = Math.min(intent.walletReservedBdt, wallet.reservedBalanceBdt);
        if (relAmt > 0) {
          wallet.reservedBalanceBdt = roundBdt(wallet.reservedBalanceBdt - relAmt);
          wallet.availableBalanceBdt = roundBdt(wallet.availableBalanceBdt + relAmt);
          wallet.updatedAtMs = now;
          appendLedgerEntry(store, {
            referenceId: intent.receiptId,
            idempotencyKey: `wh_rel_${intent.intentId}`,
            orderId: intent.orderId,
            intentId: intent.intentId,
            userId: intent.buyerUid,
            sellerId: intent.sellerId,
            txType: 'wallet_reservation_release',
            debitAccount: `wallet_reserved:${intent.buyerUid}`,
            creditAccount: `wallet_available:${intent.buyerUid}`,
            amountBdt: relAmt,
            source: 'webhook',
            note: `Auto-released wallet reservation after ${provider} ${rawStatus}`,
          });
        }
        intent.walletReservedBdt = 0;
      }
      intent.status = (rawStatus === 'FAILED' ? 'FAILED' : 'CANCELLED') as PaymentProLifecycleStatus;
      intent.failureReason = String(body.reason || `${provider} reported ${rawStatus}`).slice(0, 200);
      intent.updatedAtMs = now;
      appendAudit(store, 'webhook_payment_failed', `webhook:${provider}`, `${rawStatus} for ${intent.orderId}`, intent.intentId);
    }

    saveStore(store);
    res.json({ ok: true, status: intent.status, intentId: intent.intentId });
  });

  // Owner-checked Receipt API
  app.get('/api/payment-pro/receipts/:intentId', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await deps.verifyFirebaseBearerToken(req);
      const intentId = String(req.params.intentId || '').trim();
      const store = loadStore();
      const intent = store.intents[intentId];
      if (!intent) {
        res.status(404).json({ ok: false, error: 'Payment receipt not found.' });
        return;
      }
      const isAdmin = await deps.isAuthorizedAdmin(caller.uid, caller.email, caller.idToken);
      if (intent.buyerUid !== caller.uid && !isAdmin) {
        res.status(403).json({ ok: false, error: 'Not authorized to view this receipt.' });
        return;
      }
      const ledgerEntries = store.ledger.filter((l) => l.intentId === intentId);
      res.json({ ok: true, receipt: intent, ledgerEntries });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // Seller Finance Summary & Ledger Statement
  app.get('/api/payment-pro/seller/finance', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await deps.verifyFirebaseBearerToken(req);
      const requestedSellerId = String(req.query.sellerId || caller.uid).trim();
      const isAdmin = await deps.isAuthorizedAdmin(caller.uid, caller.email, caller.idToken);
      if (requestedSellerId !== caller.uid && !isAdmin) {
        res.status(403).json({ ok: false, error: 'You can only view your own seller financial statement.' });
        return;
      }
      const sellerId = requestedSellerId;
      const store = loadStore();
      const entries = store.ledger.filter((l) => l.sellerId === sellerId).slice(0, 150);
      const totalPayableBdt = roundBdt(
        entries
          .filter((l) => l.txType === 'seller_payable' && l.status === 'completed')
          .reduce((s, l) => s + l.amountBdt, 0)
      );
      const totalCommissionBdt = roundBdt(
        entries
          .filter((l) => l.txType === 'marketplace_commission' && l.status === 'completed')
          .reduce((s, l) => s + l.amountBdt, 0)
      );
      const totalRefundsBdt = roundBdt(
        entries
          .filter((l) => l.txType === 'refund' && l.status === 'completed')
          .reduce((s, l) => s + l.amountBdt, 0)
      );
      res.json({
        ok: true,
        directRoutingEligible:
          store.config.allowDirectSellerRouting &&
          store.config.directSellerApprovedIds.includes(sellerId),
        defaultCommissionPercent: store.config.defaultCommissionPercent,
        settlementSchedule: store.config.settlementSchedule,
        settlementWaitDays: store.config.settlementWaitDays,
        minSettlementAmountBdt: store.config.minSettlementAmountBdt,
        summary: {
          totalPayableBdt,
          totalCommissionBdt,
          totalRefundsBdt,
        },
        ledger: entries,
      });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // Admin: COD Reconciliation List & Record
  app.get('/api/payment-pro/admin/cod-reconciliation', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await checkAdmin(req);
      const store = loadStore();
      const records = Object.values(store.codReconciliations).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      const summary = records.reduce(
        (acc, r) => {
          acc.totalDueBdt = roundBdt(acc.totalDueBdt + r.codDueBdt);
          acc.totalCollectedBdt = roundBdt(acc.totalCollectedBdt + r.collectedBdt);
          acc.totalDepositedBdt = roundBdt(acc.totalDepositedBdt + r.depositedBdt);
          acc.totalMissingBdt = roundBdt(acc.totalMissingBdt + r.missingBdt);
          acc.totalExcessBdt = roundBdt(acc.totalExcessBdt + r.excessBdt);
          if (r.status === 'discrepancy') acc.discrepancyCount += 1;
          return acc;
        },
        {
          totalDueBdt: 0,
          totalCollectedBdt: 0,
          totalDepositedBdt: 0,
          totalMissingBdt: 0,
          totalExcessBdt: 0,
          discrepancyCount: 0,
        }
      );
      res.json({ ok: true, summary, records });
    } catch (err) {
      const status = (err as { status?: number })?.status || 401;
      res.status(status).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.post('/api/payment-pro/admin/cod-reconciliation/record', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await checkAdmin(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const orderId = String(body.orderId || '').trim();
      const groupId = String(body.groupId || orderId).trim();
      const courierName = String(body.courierName || 'Courier Partner').trim().slice(0, 80);
      const trackingNumber = String(body.trackingNumber || '').trim().slice(0, 80);
      const codDueBdt = roundBdt(Math.max(0, Number(body.codDueBdt || 0)));
      const collectedBdt = roundBdt(Math.max(0, Number(body.collectedBdt || 0)));
      const depositedBdt = roundBdt(Math.max(0, Number(body.depositedBdt || 0)));
      const note = String(body.note || '').trim().slice(0, 300);

      if (!orderId || codDueBdt <= 0) {
        res.status(400).json({ ok: false, error: 'Valid orderId and positive codDueBdt are required.' });
        return;
      }

      const missingBdt = roundBdt(Math.max(0, codDueBdt - depositedBdt));
      const excessBdt = roundBdt(Math.max(0, depositedBdt - codDueBdt));
      let status: CodReconciliationStatus = 'pending';
      if (collectedBdt === 0 && depositedBdt === 0) status = 'pending';
      else if (depositedBdt === codDueBdt) status = 'reconciled';
      else if (depositedBdt > 0 && depositedBdt !== codDueBdt) status = 'discrepancy';
      else if (collectedBdt > 0) status = 'collected';

      const store = loadStore();
      const now = Date.now();
      const reconciliationId = `COD-${orderId}-${groupId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
      const record: CodReconciliationRecord = {
        reconciliationId,
        orderId,
        groupId,
        sellerId: typeof body.sellerId === 'string' ? body.sellerId.trim() : undefined,
        courierName,
        trackingNumber: trackingNumber || undefined,
        codDueBdt,
        collectedBdt,
        depositedBdt,
        missingBdt,
        excessBdt,
        status,
        note: note || undefined,
        verifiedBy: caller.email || caller.uid,
        createdAtMs: store.codReconciliations[reconciliationId]?.createdAtMs || now,
        updatedAtMs: now,
      };
      store.codReconciliations[reconciliationId] = record;

      if (status === 'reconciled' && depositedBdt > 0) {
        appendLedgerEntry(store, {
          referenceId: reconciliationId,
          idempotencyKey: `cod_rec_${reconciliationId}_${depositedBdt}`,
          orderId,
          sellerId: record.sellerId,
          txType: 'payment_collection',
          debitAccount: `courier_cod:${courierName}`,
          creditAccount: 'marketplace_escrow',
          amountBdt: depositedBdt,
          source: 'cod_reconciliation',
          note: `Reconciled COD deposit for order ${orderId} (${courierName})`,
          auditActor: caller.email || caller.uid,
        });
      }

      appendAudit(
        store,
        'cod_reconciliation_updated',
        caller.email || caller.uid,
        `Order ${orderId}: due ৳${codDueBdt}, collected ৳${collectedBdt}, deposited ৳${depositedBdt} (${status})`,
        reconciliationId
      );
      saveStore(store);

      res.json({ ok: true, record });
    } catch (err) {
      const status = (err as { status?: number })?.status || 401;
      res.status(status).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // Admin: complete Payment Pro Control Center Overview
  app.get('/api/payment-pro/admin/overview', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await checkAdmin(req);
      const store = loadStore();
      if (releaseExpiredReservations(store) > 0) saveStore(store);

      const sumBy = (txType: DoubleEntryTxType) =>
        roundBdt(
          store.ledger
            .filter((l) => l.txType === txType && l.status === 'completed')
            .reduce((s, l) => s + l.amountBdt, 0)
        );

      const intents = Object.values(store.intents).sort((a, b) => b.createdAtMs - a.createdAtMs);
      const codRecords = Object.values(store.codReconciliations);

      res.json({
        ok: true,
        config: store.config,
        gateways: getGatewayReadinessMatrix(),
        kpis: {
          totalGatewayCollectionBdt: sumBy('payment_collection'),
          totalWalletCreditsBdt: sumBy('wallet_credit'),
          totalWalletDebitsBdt: sumBy('wallet_debit'),
          totalCommissionBdt: sumBy('marketplace_commission'),
          totalSellerPayableBdt: sumBy('seller_payable'),
          totalRefundsBdt: sumBy('refund'),
          totalSettlementsBdt: sumBy('settlement'),
          totalCodCollectedBdt: roundBdt(codRecords.reduce((s, r) => s + r.collectedBdt, 0)),
          totalCodDiscrepancies: codRecords.filter((r) => r.status === 'discrepancy').length,
          failedTransactionsCount: intents.filter((i) => i.status === 'FAILED').length,
          pendingIntentsCount: intents.filter((i) => i.status === 'PENDING' || i.status === 'PROCESSING' || i.status === 'UNPAID').length,
          totalLedgerEntries: store.ledger.length,
        },
        intents: intents.slice(0, 100),
        ledger: store.ledger.slice(0, 200),
        codReconciliations: codRecords.sort((a, b) => b.updatedAtMs - a.updatedAtMs).slice(0, 100),
        auditLogs: store.auditLogs.slice(0, 100),
      });
    } catch (err) {
      const status = (err as { status?: number })?.status || 401;
      res.status(status).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // Admin: update hybrid routing, commission & wallet policy config
  app.put('/api/payment-pro/admin/config', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await checkAdmin(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Partial<PaymentProConfig>;
      const store = loadStore();

      const routingMode: PaymentRouteMode =
        body.routingMode === 'direct_seller' || body.routingMode === 'hybrid'
          ? body.routingMode
          : 'managed';

      store.config = {
        ...store.config,
        routingMode,
        allowMixedWalletGateway:
          typeof body.allowMixedWalletGateway === 'boolean'
            ? body.allowMixedWalletGateway
            : store.config.allowMixedWalletGateway,
        allowDirectSellerRouting:
          typeof body.allowDirectSellerRouting === 'boolean'
            ? body.allowDirectSellerRouting
            : store.config.allowDirectSellerRouting,
        directSellerApprovedIds: Array.isArray(body.directSellerApprovedIds)
          ? body.directSellerApprovedIds.map((x) => String(x).trim()).filter(Boolean).slice(0, 200)
          : store.config.directSellerApprovedIds,
        defaultCommissionPercent:
          typeof body.defaultCommissionPercent === 'number'
            ? Math.max(0, Math.min(50, roundBdt(body.defaultCommissionPercent)))
            : store.config.defaultCommissionPercent,
        settlementWaitDays:
          typeof body.settlementWaitDays === 'number'
            ? Math.max(0, Math.min(60, Math.floor(body.settlementWaitDays)))
            : store.config.settlementWaitDays,
        minSettlementAmountBdt:
          typeof body.minSettlementAmountBdt === 'number'
            ? Math.max(0, Math.min(100000, roundBdt(body.minSettlementAmountBdt)))
            : store.config.minSettlementAmountBdt,
        settlementSchedule:
          body.settlementSchedule === 'daily' ||
          body.settlementSchedule === 'biweekly' ||
          body.settlementSchedule === 'monthly'
            ? body.settlementSchedule
            : 'weekly',
        walletMaxOrderUsagePercent:
          typeof body.walletMaxOrderUsagePercent === 'number'
            ? Math.max(0, Math.min(100, Math.round(body.walletMaxOrderUsagePercent)))
            : store.config.walletMaxOrderUsagePercent,
        enabledPaymentMethods: Array.isArray(body.enabledPaymentMethods)
          ? (body.enabledPaymentMethods.filter((m) => typeof m === 'string') as MarketplacePaymentMethod[])
          : store.config.enabledPaymentMethods,
        updatedAtMs: Date.now(),
        updatedBy: caller.email || caller.uid,
      };

      appendAudit(
        store,
        'payment_pro_config_updated',
        caller.email || caller.uid,
        `Routing=${store.config.routingMode}, Mixed=${store.config.allowMixedWalletGateway}, Commission=${store.config.defaultCommissionPercent}%`
      );
      saveStore(store);

      res.json({ ok: true, config: store.config });
    } catch (err) {
      const status = (err as { status?: number })?.status || 401;
      res.status(status).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // Admin: immutable ledger reversal (never edits/deletes completed entries!)
  app.post('/api/payment-pro/admin/ledger/reversal', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await checkAdmin(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const entryId = String(body.entryId || '').trim();
      const reason = String(body.reason || '').trim().slice(0, 300);

      if (!entryId || reason.length < 4) {
        res.status(400).json({ ok: false, error: 'Entry ID and mandatory reversal reason (4+ chars) are required.' });
        return;
      }

      const store = loadStore();
      const original = store.ledger.find((l) => l.entryId === entryId);
      if (!original) {
        res.status(404).json({ ok: false, error: 'Ledger entry not found.' });
        return;
      }
      if (original.status === 'reversed') {
        res.status(400).json({ ok: false, error: 'This ledger entry has already been reversed.' });
        return;
      }

      original.status = 'reversed';
      const reversal = appendLedgerEntry(store, {
        referenceId: original.referenceId,
        idempotencyKey: `rev_${original.entryId}`,
        orderId: original.orderId,
        intentId: original.intentId,
        userId: original.userId,
        sellerId: original.sellerId,
        txType: 'reversal',
        debitAccount: original.creditAccount,
        creditAccount: original.debitAccount,
        amountBdt: original.amountBdt,
        source: 'admin',
        note: `Reversal of ${original.entryId}: ${reason}`,
        auditActor: caller.email || caller.uid,
        reversalOfEntryId: original.entryId,
      });

      appendAudit(store, 'ledger_entry_reversed', caller.email || caller.uid, reason, original.entryId);
      saveStore(store);

      res.json({ ok: true, original, reversal });
    } catch (err) {
      const status = (err as { status?: number })?.status || 401;
      res.status(status).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // Admin: export immutable double-entry ledger as CSV
  app.get('/api/payment-pro/admin/export-ledger', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await checkAdmin(req);
      const store = loadStore();
      const headers = [
        'entryId',
        'createdAt',
        'referenceId',
        'orderId',
        'userId',
        'sellerId',
        'txType',
        'debitAccount',
        'creditAccount',
        'amountBdt',
        'currency',
        'status',
        'source',
        'note',
      ];
      const rows = store.ledger.map((l) =>
        [
          l.entryId,
          new Date(l.createdAtMs).toISOString(),
          l.referenceId,
          l.orderId || '',
          l.userId || '',
          l.sellerId || '',
          l.txType,
          l.debitAccount,
          l.creditAccount,
          l.amountBdt.toFixed(2),
          l.currency,
          l.status,
          l.source,
          l.note,
        ]
          .map(csvCell)
          .join(',')
      );
      const csv = [headers.join(','), ...rows].join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="nexus-payment-ledger.csv"');
      res.send(csv);
    } catch (err) {
      const status = (err as { status?: number })?.status || 401;
      res.status(status).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });
}
