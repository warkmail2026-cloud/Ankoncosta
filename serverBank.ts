import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import { isAuthorizedAdmin } from './serverBilling.ts';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { dispatchGlobalNotificationEvent } from './serverGlobalNotifications.ts';
import type {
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
  NexusP2PCurrency,
  NexusP2PMode,
  NexusP2PStatus,
  NexusP2PTransfer,
  NexusP2PMoneyRequest,
} from './src/types.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

const BANK_STORE_FILE = getServerDataFilePath('.bank-store.json', __dirname);

export const DEFAULT_BANK_CONFIG: NexusBankConfig = {
  enabled: true,
  maintenanceMessage: 'NEXUS BANK maintenance in progress. Card operations will resume shortly.',
  silverEnabled: true,
  goldEnabled: true,
  blackEnabled: true,
  autoApprovalEnabled: false,
  manualApprovalEnabled: true,
  virtualBalancePaymentEnabled: true,
  xpPaymentEnabled: true,
  xpEarningEnabled: true,
  xpSpendingEnabled: true,
  p2pEnabled: true,
  nxcTransferEnabled: true,
  xpTransferEnabled: true,
  instantTransferEnabled: true,
  approvalTransferEnabled: true,
  nxcFeeFixed: 0,
  nxcFeePercent: 0,
  xpFeeFixed: 0,
  xpFeePercent: 0,
  minTransferAmount: 1,
  maxTransferAmount: 50000,
  dailyTransferLimit: 100000,
  monthlyTransferLimit: 500000,
  maxDailyTransactions: 25,
  dailyXpCap: 1500,
  gameXpRewards: {
    win: 40,
    loss: 10,
    draw: 20,
    onlineBonus: 15,
    tournamentWin: 120,
  },
  xpPerCredit: 10,
  bdtPerNxc: 2,
  minXpConversion: 50,
  currencyCode: 'NXC',
  currencySymbol: 'NXC',
  defaultCardDurationType: '3_months',
  defaultCardDurationDays: 90,
  bkash: {
    enabled: true,
    accountNumber: '01700000000',
    accountType: 'Personal',
    accountTitle: 'NEXUS BANK Official',
    instructions: 'Send exact BDT total via bKash Send Money or Payment, then enter your sender number and TrxID.',
  },
  nagad: {
    enabled: true,
    accountNumber: '01700000000',
    accountType: 'Personal',
    accountTitle: 'NEXUS BANK Official',
    instructions: 'Send exact BDT total via Nagad Send Money or Payment, then enter your sender number and TrxID.',
  },
  cardGatewayEnabled: true,
  promoDiscountPercent: 0,
  specialOfferText: '',
  categoryBenefits: {
    silver: [
      'Official Virtual NEXUS Silver Card Identity',
      'Standard XP-to-Balance Wallet Conversion',
      'Instant In-App Card Store & Ledger Access',
      'Verified Cardholder Badge on Profile Card',
    ],
    gold: [
      'Everything in Silver + Priority Card Processing',
      '5% Bonus Discount on Future Card Store Drops',
      'Priority Support & Tournament Showcase Crest',
      'Enhanced Gold Filigree Custom Accent Options',
    ],
    black: [
      'Founder-Class Brushed Obsidian Virtual Card',
      '10% Member Discount on Special Edition Drops',
      'VIP Priority Ledger Verification & Prestige Title',
      'Exclusive Obsidian & Platinum Card Engraving',
    ],
  },
  upgradeRequirements: {
    silver: { minLevel: 1, minXp: 0, label: 'Open to all verified accounts' },
    gold: { minLevel: 3, minXp: 250, label: 'Recommended Level 3+ or 250+ earned XP' },
    black: { minLevel: 8, minXp: 1000, label: 'Recommended Level 8+ or 1,000+ earned XP' },
  },
  updatedAtMs: 0,
  updatedByUid: 'system',
};

interface IdempotencyEntry {
  key: string;
  uid: string;
  endpoint: string;
  response: Record<string, unknown>;
  createdAtMs: number;
}

interface BankLocalStore {
  config: NexusBankConfig;
  catalog: Record<string, NexusBankCatalogCard>;
  accounts: Record<string, NexusBankAccount>;
  cards: Record<string, NexusBankCard>;
  purchases: Record<string, NexusBankPurchase>;
  transactions: Record<string, NexusBankTransaction>;
  notifications: Record<string, NexusBankNotification>;
  deposits?: Record<string, any>;
  p2pTransfers?: Record<string, NexusP2PTransfer>;
  p2pRequests?: Record<string, NexusP2PMoneyRequest>;
  auditLogs: NexusBankAuditLog[];
  idempotency: Record<string, IdempotencyEntry>;
  usedExternalTrxIds: Record<string, { purchaseId: string; uid: string; method: string; createdAtMs: number }>;
  processedXpKeys: Record<string, number>;
  usedCardNumbers?: Record<string, string>;
}

const uidMutexQueue = new Map<string, Promise<unknown>>();

function withBankLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const prev = uidMutexQueue.get(lockKey) || Promise.resolve();
  const next = prev.then(task, task);
  const tracked = next.catch(() => {}).finally(() => {
    if (uidMutexQueue.get(lockKey) === tracked) {
      uidMutexQueue.delete(lockKey);
    }
  });
  uidMutexQueue.set(lockKey, tracked);
  return next;
}

function cloneDefaultBankConfig(): NexusBankConfig {
  return JSON.parse(JSON.stringify(DEFAULT_BANK_CONFIG)) as NexusBankConfig;
}

function getGatewayRuntimeStatus() {
  return {
    cardConfigured: Boolean(
      (process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.trim()) ||
        (process.env.SSLCZ_STORE_ID && process.env.SSLCZ_STORE_ID.trim())
    ),
    bkashMerchantConfigured: Boolean(
      process.env.BKASH_APP_KEY?.trim() && process.env.BKASH_APP_SECRET?.trim()
    ),
    nagadMerchantConfigured: Boolean(process.env.NAGAD_MERCHANT_ID?.trim()),
  };
}

function normalizeDurationType(raw?: unknown, fallback: NexusCardDurationType = '3_months'): NexusCardDurationType {
  if (
    raw === '1_month' ||
    raw === '3_months' ||
    raw === '6_months' ||
    raw === '12_months' ||
    raw === 'custom'
  ) {
    return raw;
  }
  return fallback;
}

function resolveDurationDays(
  durationType?: NexusCardDurationType,
  customDays?: unknown,
  fallbackDays = 90
): { durationType: NexusCardDurationType; durationDays: number } {
  const dt = normalizeDurationType(durationType, '3_months');
  if (dt === '1_month') return { durationType: dt, durationDays: 30 };
  if (dt === '3_months') return { durationType: dt, durationDays: 90 };
  if (dt === '6_months') return { durationType: dt, durationDays: 180 };
  if (dt === '12_months') return { durationType: dt, durationDays: 365 };
  const parsed = Math.round(Number(customDays) || fallbackDays || 90);
  return { durationType: 'custom', durationDays: Math.max(1, Math.min(1825, parsed)) };
}

function normalizeChannelCfg(
  raw: Partial<NexusBankConfig['bkash']> | undefined,
  fallback: NexusBankConfig['bkash']
): NexusBankConfig['bkash'] {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const acctType =
    raw.accountType === 'Agent' || raw.accountType === 'Merchant' ? raw.accountType : 'Personal';
  return {
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : fallback.enabled,
    accountNumber: typeof raw.accountNumber === 'string' ? raw.accountNumber.trim().slice(0, 32) : fallback.accountNumber,
    accountType: acctType,
    accountTitle:
      typeof raw.accountTitle === 'string' && raw.accountTitle.trim()
        ? raw.accountTitle.trim().slice(0, 80)
        : fallback.accountTitle,
    instructions:
      typeof raw.instructions === 'string' && raw.instructions.trim()
        ? raw.instructions.trim().slice(0, 400)
        : fallback.instructions,
  };
}

function normalizeBankConfig(raw?: Partial<NexusBankConfig> | null): NexusBankConfig {
  const base = cloneDefaultBankConfig();
  if (!raw || typeof raw !== 'object') return base;
  const defDur = resolveDurationDays(
    normalizeDurationType(raw.defaultCardDurationType, base.defaultCardDurationType),
    raw.defaultCardDurationDays,
    base.defaultCardDurationDays
  );
  return {
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : base.enabled,
    maintenanceMessage:
      typeof raw.maintenanceMessage === 'string' && raw.maintenanceMessage.trim()
        ? raw.maintenanceMessage.trim().slice(0, 300)
        : base.maintenanceMessage,
    silverEnabled: raw.silverEnabled !== undefined ? Boolean(raw.silverEnabled) : base.silverEnabled,
    goldEnabled: raw.goldEnabled !== undefined ? Boolean(raw.goldEnabled) : base.goldEnabled,
    blackEnabled: raw.blackEnabled !== undefined ? Boolean(raw.blackEnabled) : base.blackEnabled,
    autoApprovalEnabled:
      raw.autoApprovalEnabled !== undefined ? Boolean(raw.autoApprovalEnabled) : base.autoApprovalEnabled,
    manualApprovalEnabled:
      raw.manualApprovalEnabled !== undefined ? Boolean(raw.manualApprovalEnabled) : base.manualApprovalEnabled,
    virtualBalancePaymentEnabled:
      raw.virtualBalancePaymentEnabled !== undefined
        ? Boolean(raw.virtualBalancePaymentEnabled)
        : base.virtualBalancePaymentEnabled,
    xpPaymentEnabled: raw.xpPaymentEnabled !== undefined ? Boolean(raw.xpPaymentEnabled) : base.xpPaymentEnabled,
    xpEarningEnabled: raw.xpEarningEnabled !== undefined ? Boolean(raw.xpEarningEnabled) : base.xpEarningEnabled,
    xpSpendingEnabled: raw.xpSpendingEnabled !== undefined ? Boolean(raw.xpSpendingEnabled) : base.xpSpendingEnabled,
    p2pEnabled: raw.p2pEnabled !== undefined ? Boolean(raw.p2pEnabled) : base.p2pEnabled,
    nxcTransferEnabled: raw.nxcTransferEnabled !== undefined ? Boolean(raw.nxcTransferEnabled) : base.nxcTransferEnabled,
    xpTransferEnabled: raw.xpTransferEnabled !== undefined ? Boolean(raw.xpTransferEnabled) : base.xpTransferEnabled,
    instantTransferEnabled: raw.instantTransferEnabled !== undefined ? Boolean(raw.instantTransferEnabled) : base.instantTransferEnabled,
    approvalTransferEnabled: raw.approvalTransferEnabled !== undefined ? Boolean(raw.approvalTransferEnabled) : base.approvalTransferEnabled,
    nxcFeeFixed: Math.max(0, Number(raw.nxcFeeFixed ?? base.nxcFeeFixed)),
    nxcFeePercent: Math.max(0, Math.min(50, Number(raw.nxcFeePercent ?? base.nxcFeePercent))),
    xpFeeFixed: Math.max(0, Number(raw.xpFeeFixed ?? base.xpFeeFixed)),
    xpFeePercent: Math.max(0, Math.min(50, Number(raw.xpFeePercent ?? base.xpFeePercent))),
    minTransferAmount: Math.max(1, Number(raw.minTransferAmount ?? base.minTransferAmount)),
    maxTransferAmount: Math.max(1, Number(raw.maxTransferAmount ?? base.maxTransferAmount)),
    dailyTransferLimit: Math.max(1, Number(raw.dailyTransferLimit ?? base.dailyTransferLimit)),
    monthlyTransferLimit: Math.max(1, Number(raw.monthlyTransferLimit ?? base.monthlyTransferLimit)),
    maxDailyTransactions: Math.max(1, Math.round(Number(raw.maxDailyTransactions ?? base.maxDailyTransactions))),
    dailyXpCap: Math.max(0, Math.min(1000000, Math.round(Number(raw.dailyXpCap ?? base.dailyXpCap)))),
    gameXpRewards: {
      win: Math.max(0, Math.min(5000, Math.round(Number(raw.gameXpRewards?.win ?? base.gameXpRewards.win)))),
      loss: Math.max(0, Math.min(2000, Math.round(Number(raw.gameXpRewards?.loss ?? base.gameXpRewards.loss)))),
      draw: Math.max(0, Math.min(2000, Math.round(Number(raw.gameXpRewards?.draw ?? base.gameXpRewards.draw)))),
      onlineBonus: Math.max(0, Math.min(2000, Math.round(Number(raw.gameXpRewards?.onlineBonus ?? base.gameXpRewards.onlineBonus)))),
      tournamentWin: Math.max(0, Math.min(10000, Math.round(Number(raw.gameXpRewards?.tournamentWin ?? base.gameXpRewards.tournamentWin)))),
    },
    xpPerCredit: Math.max(1, Math.min(10000, Math.round(Number(raw.xpPerCredit) || base.xpPerCredit))),
    bdtPerNxc: Math.max(0.1, Math.min(1000, Math.round(Number(raw.bdtPerNxc || base.bdtPerNxc) * 100) / 100)),
    minXpConversion: Math.max(1, Math.min(100000, Math.round(Number(raw.minXpConversion) || base.minXpConversion))),
    currencyCode:
      typeof raw.currencyCode === 'string' && raw.currencyCode.trim()
        ? raw.currencyCode.trim().slice(0, 8).toUpperCase()
        : base.currencyCode,
    currencySymbol:
      typeof raw.currencySymbol === 'string' && raw.currencySymbol.trim()
        ? raw.currencySymbol.trim().slice(0, 8)
        : base.currencySymbol,
    defaultCardDurationType: defDur.durationType,
    defaultCardDurationDays: defDur.durationDays,
    bkash: normalizeChannelCfg(raw.bkash, base.bkash),
    nagad: normalizeChannelCfg(raw.nagad, base.nagad),
    cardGatewayEnabled: raw.cardGatewayEnabled !== undefined ? Boolean(raw.cardGatewayEnabled) : base.cardGatewayEnabled,
    promoDiscountPercent: Math.max(0, Math.min(90, Math.round(Number(raw.promoDiscountPercent) || 0))),
    specialOfferText:
      typeof raw.specialOfferText === 'string' ? raw.specialOfferText.trim().slice(0, 180) : '',
    categoryBenefits: {
      silver: Array.isArray(raw.categoryBenefits?.silver)
        ? raw.categoryBenefits!.silver.map((s) => String(s).trim()).filter(Boolean).slice(0, 10)
        : base.categoryBenefits.silver,
      gold: Array.isArray(raw.categoryBenefits?.gold)
        ? raw.categoryBenefits!.gold.map((s) => String(s).trim()).filter(Boolean).slice(0, 10)
        : base.categoryBenefits.gold,
      black: Array.isArray(raw.categoryBenefits?.black)
        ? raw.categoryBenefits!.black.map((s) => String(s).trim()).filter(Boolean).slice(0, 10)
        : base.categoryBenefits.black,
    },
    upgradeRequirements: {
      silver: {
        minLevel: Math.max(1, Number(raw.upgradeRequirements?.silver?.minLevel ?? base.upgradeRequirements.silver.minLevel)),
        minXp: Math.max(0, Number(raw.upgradeRequirements?.silver?.minXp ?? base.upgradeRequirements.silver.minXp)),
        label: String(raw.upgradeRequirements?.silver?.label || base.upgradeRequirements.silver.label).slice(0, 120),
      },
      gold: {
        minLevel: Math.max(1, Number(raw.upgradeRequirements?.gold?.minLevel ?? base.upgradeRequirements.gold.minLevel)),
        minXp: Math.max(0, Number(raw.upgradeRequirements?.gold?.minXp ?? base.upgradeRequirements.gold.minXp)),
        label: String(raw.upgradeRequirements?.gold?.label || base.upgradeRequirements.gold.label).slice(0, 120),
      },
      black: {
        minLevel: Math.max(1, Number(raw.upgradeRequirements?.black?.minLevel ?? base.upgradeRequirements.black.minLevel)),
        minXp: Math.max(0, Number(raw.upgradeRequirements?.black?.minXp ?? base.upgradeRequirements.black.minXp)),
        label: String(raw.upgradeRequirements?.black?.label || base.upgradeRequirements.black.label).slice(0, 120),
      },
    },
    updatedAtMs: Number(raw.updatedAtMs) || 0,
    updatedByUid: String(raw.updatedByUid || 'system'),
  };
}

function withRuntimeConfigFlags(cfg: NexusBankConfig): NexusBankConfig {
  return {
    ...cfg,
    gatewayStatus: getGatewayRuntimeStatus(),
  };
}

function loadBankStore(): BankLocalStore {
  try {
    if (fs.existsSync(BANK_STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BANK_STORE_FILE, 'utf8')) as Partial<BankLocalStore>;
      return {
        config: normalizeBankConfig(parsed.config),
        catalog: parsed.catalog || {},
        accounts: parsed.accounts || {},
        cards: parsed.cards || {},
        purchases: parsed.purchases || {},
        transactions: parsed.transactions || {},
        notifications: parsed.notifications || {},
        p2pTransfers: parsed.p2pTransfers || {},
        p2pRequests: parsed.p2pRequests || {},
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs.slice(-500) : [],
        idempotency: parsed.idempotency || {},
        usedExternalTrxIds: parsed.usedExternalTrxIds || {},
        processedXpKeys: parsed.processedXpKeys || {},
      };
    }
  } catch {
    // fallback to clean state
  }
  return {
    config: cloneDefaultBankConfig(),
    catalog: {},
    accounts: {},
    cards: {},
    purchases: {},
    transactions: {},
    notifications: {},
    p2pTransfers: {},
    p2pRequests: {},
    auditLogs: [],
    idempotency: {},
    usedExternalTrxIds: {},
    processedXpKeys: {},
  };
}

function saveBankStore(store: BankLocalStore): void {
  const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
  const prunedIdemp: Record<string, IdempotencyEntry> = {};
  for (const [k, v] of Object.entries(store.idempotency)) {
    if (v && v.createdAtMs >= cutoffMs) {
      prunedIdemp[k] = v;
    }
  }
  const xpCutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const prunedXpKeys: Record<string, number> = {};
  for (const [k, ts] of Object.entries(store.processedXpKeys || {})) {
    if (Number(ts) >= xpCutoffMs) {
      prunedXpKeys[k] = Number(ts);
    }
  }
  try {
    fs.writeFileSync(
      BANK_STORE_FILE,
      JSON.stringify(
        {
          ...store,
          auditLogs: store.auditLogs.slice(-500),
          idempotency: prunedIdemp,
          processedXpKeys: prunedXpKeys,
        },
        null,
        2
      ),
      'utf8'
    );
  } catch {
    // non-fatal on ephemeral FS
  }
}

function getBearerToken(authHeader?: string): string {
  const raw = String(authHeader || '').trim();
  return raw.startsWith('Bearer ') ? raw.slice(7).trim() : raw;
}

type FsValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { arrayValue: { values?: FsValue[] } }
  | { mapValue: { fields?: Record<string, FsValue> } };

interface FsDocument {
  name?: string;
  fields?: Record<string, FsValue>;
}

interface FsWrite {
  update?: {
    name: string;
    fields: Record<string, FsValue>;
  };
  delete?: string;
}

function getFsDbRoot(): string {
  const cfg = readFirebaseAppletConfig(__dirname);
  const projectId = cfg?.projectId;
  if (!projectId) {
    throw new Error('Firebase project configuration is missing.');
  }
  const dbId = cfg?.firestoreDatabaseId || '(default)';
  return `projects/${projectId}/databases/${dbId}`;
}

function getFsDocsBaseUrl(): string {
  return `https://firestore.googleapis.com/v1/${getFsDbRoot()}/documents`;
}

function toFsValue(val: unknown): FsValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return val.length > 0
      ? { arrayValue: { values: val.map((v) => toFsValue(v)) } }
      : { arrayValue: {} };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFsValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFsFields(obj: Record<string, unknown>): Record<string, FsValue> {
  const out: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = toFsValue(v);
    }
  }
  return out;
}

function parseFsValue(v?: FsValue): unknown {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return Date.parse(v.timestampValue) || 0;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map((x) => parseFsValue(x));
  if ('mapValue' in v) {
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(v.mapValue.fields || {})) {
      out[k] = parseFsValue(fv);
    }
    return out;
  }
  return undefined;
}

function parseFsDoc(doc?: FsDocument | null): Record<string, unknown> | null {
  if (!doc || !doc.fields) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields)) {
    out[k] = parseFsValue(v);
  }
  return out;
}

async function fetchFsDoc(docPath: string, idToken: string): Promise<Record<string, unknown> | null> {
  const token = await getEffectiveFsToken(idToken);
  if (!token) return null;
  try {
    const res = await fetch(`${getFsDocsBaseUrl()}/${docPath}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as FsDocument;
    return parseFsDoc(json);
  } catch {
    return null;
  }
}

async function checkExternalTrxKeyClaimedInFs(dupKey: string, idToken: string): Promise<boolean> {
  const token = await getEffectiveFsToken(idToken);
  if (!token || !dupKey) return false;
  try {
    const res = await fetch(`${getFsDocsBaseUrl()}/payment_tx_index/${encodeURIComponent(dupKey)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    // 200 (found) or 403 (exists and owned by another user) both indicate TX key is already used
    return res.status === 200 || res.status === 403;
  } catch {
    return false;
  }
}

async function listFsCollection(
  collectionName: string,
  idToken: string,
  pageSize = 300
): Promise<Array<Record<string, unknown>>> {
  const token = await getEffectiveFsToken(idToken);
  if (!token) return [];
  try {
    const res = await fetch(`${getFsDocsBaseUrl()}/${collectionName}?pageSize=${pageSize}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { documents?: FsDocument[] };
    return (json.documents || []).map((d) => parseFsDoc(d)).filter(Boolean) as Array<Record<string, unknown>>;
  } catch {
    return [];
  }
}

async function queryFsByUid(
  collectionName: string,
  uid: string,
  idToken: string
): Promise<Array<Record<string, unknown>>> {
  return queryFsByField(collectionName, 'uid', uid, idToken);
}

async function queryFsByField(
  collectionName: string,
  fieldPath: string,
  value: string,
  idToken: string
): Promise<Array<Record<string, unknown>>> {
  const token = await getEffectiveFsToken(idToken);
  if (!token) return [];
  try {
    const res = await fetch(`${getFsDocsBaseUrl()}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionName }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op: 'EQUAL',
              value: { stringValue: value },
            },
          },
          limit: 200,
        },
      }),
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{ document?: FsDocument }>;
    return rows.map((r) => parseFsDoc(r.document)).filter(Boolean) as Array<Record<string, unknown>>;
  } catch {
    return [];
  }
}

let cachedServiceAccountToken: { accessToken: string; expiresAtMs: number } | null = null;

async function getOptionalServiceAccountToken(): Promise<string> {
  const now = Date.now();
  if (cachedServiceAccountToken && now < cachedServiceAccountToken.expiresAtMs - 120_000) {
    return cachedServiceAccountToken.accessToken;
  }
  let clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  let privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if ((!clientEmail || !privateKey) && rawJson.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawJson) as { client_email?: string; private_key?: string };
      clientEmail = String(parsed.client_email || '').trim();
      privateKey = String(parsed.private_key || '').replace(/\\n/g, '\n').trim();
    } catch {
      return '';
    }
  }
  if (!clientEmail || !privateKey) return '';

  try {
    const iat = Math.floor(now / 1000);
    const exp = iat + 3600;
    const b64u = (obj: Record<string, unknown>) =>
      Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
    const unsigned = `${b64u({ alg: 'RS256', typ: 'JWT' })}.${b64u({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      exp,
      iat,
    })}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    const assertion = `${unsigned}.${signer.sign(privateKey, 'base64url')}`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${encodeURIComponent(assertion)}`,
    });
    if (!tokenRes.ok) return '';
    const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
    if (!tokenJson.access_token) return '';
    cachedServiceAccountToken = {
      accessToken: tokenJson.access_token,
      expiresAtMs: now + Math.max(300, Number(tokenJson.expires_in || 3600)) * 1000,
    };
    return tokenJson.access_token;
  } catch {
    return '';
  }
}

async function getEffectiveFsToken(userIdToken: string): Promise<string> {
  const saToken = await getOptionalServiceAccountToken();
  return saToken || userIdToken;
}

async function commitFsWrites(writes: FsWrite[], idToken: string): Promise<boolean> {
  const token = await getEffectiveFsToken(idToken);
  if (!token || writes.length === 0) return true;
  try {
    const res = await fetch(`${getFsDocsBaseUrl()}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      console.warn('[Bank Firestore Commit Failed]', res.status, errTxt.slice(0, 260));
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function makeDocName(docPath: string): string {
  return `${getFsDbRoot()}/documents/${docPath}`;
}

function randomDigits(len: number): string {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += String(bytes[i] % 10);
  }
  return out;
}

function randomAlphaNum(len: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function formatExpiryMmYy(expiresAtMs: number): string {
  const d = new Date(expiresAtMs);
  const expMonth = String(d.getMonth() + 1).padStart(2, '0');
  const expYear = String(d.getFullYear() % 100).padStart(2, '0');
  return `${expMonth}/${expYear}`;
}

function normalizeCardDigits(raw: unknown): string {
  return String(raw || '').replace(/[^0-9]/g, '');
}

function formatCard16(digits: string): string {
  const d = digits.replace(/[^0-9]/g, '').slice(0, 16);
  if (d.length !== 16) return digits;
  return `${d.slice(0, 4)} ${d.slice(4, 8)} ${d.slice(8, 12)} ${d.slice(12, 16)}`;
}

function maskCard16ForDisplay(cardNumberFormatted: string): string {
  const digits = normalizeCardDigits(cardNumberFormatted);
  if (digits.length === 16) {
    return `${digits.slice(0, 4)} •••• •••• ${digits.slice(12, 16)}`;
  }
  const clean = String(cardNumberFormatted || '').trim();
  const parts = clean.split(/\s+/);
  if (parts.length === 4) {
    return `${parts[0]} •••• •••• ${parts[3]}`;
  }
  return '•••• •••• •••• ••••';
}

function ensureUniqueCardNumberRegistry(store: BankLocalStore): Record<string, string> {
  if (!store.usedCardNumbers || typeof store.usedCardNumbers !== 'object') {
    store.usedCardNumbers = {};
  }
  for (const card of Object.values(store.cards || {})) {
    const d = normalizeCardDigits(card.cardNumberFormatted);
    if (d.length === 16 && !store.usedCardNumbers[d]) {
      store.usedCardNumbers[d] = card.cardId;
    }
    if (Array.isArray(card.previousCardNumbers)) {
      for (const prev of card.previousCardNumbers) {
        const pd = normalizeCardDigits(prev);
        if (pd.length === 16 && !store.usedCardNumbers[pd]) {
          store.usedCardNumbers[pd] = `retired:${card.cardId}`;
        }
      }
    }
  }
  return store.usedCardNumbers;
}

function generateUniqueCardNumber(
  category: NexusCardCategory,
  store: BankLocalStore | undefined,
  reserveForCardId?: string
): { cardNumberFormatted: string; last4: string; digits: string } {
  const binPrefixDigits = category === 'black' ? '49289910' : category === 'gold' ? '49286020' : '49282030';
  const registry = store ? ensureUniqueCardNumberRegistry(store) : null;
  for (let attempt = 0; attempt < 250; attempt += 1) {
    const suffix = randomDigits(8);
    const digits = `${binPrefixDigits}${suffix}`;
    if (!registry || !registry[digits]) {
      if (registry && reserveForCardId) {
        registry[digits] = reserveForCardId;
      }
      return {
        digits,
        cardNumberFormatted: formatCard16(digits),
        last4: digits.slice(12, 16),
      };
    }
  }
  throw new Error('Unable to allocate a unique 16-digit virtual card number. Please retry.');
}

function generateUniqueCardIdCode(store?: BankLocalStore): string {
  const existingIds = new Set(Object.values(store?.cards || {}).map((c) => c.cardIdCode));
  for (let i = 0; i < 64; i += 1) {
    const code = `NXB-${randomAlphaNum(8)}`;
    if (!existingIds.has(code)) return code;
  }
  return `NXB-${randomAlphaNum(10)}`;
}

function ensureCardsHaveUnique16DigitNumbers(store: BankLocalStore): NexusBankCard[] {
  const registry = ensureUniqueCardNumberRegistry(store);
  const seenInActiveCards = new Set<string>();
  const mutated: NexusBankCard[] = [];
  for (const card of Object.values(store.cards || {})) {
    const digits = normalizeCardDigits(card.cardNumberFormatted);
    const isValid = digits.length === 16;
    const isDup = isValid && seenInActiveCards.has(digits);
    if (!isValid || isDup) {
      const next = generateUniqueCardNumber(card.category || 'silver', store, card.cardId);
      const prevList = Array.isArray(card.previousCardNumbers) ? [...card.previousCardNumbers] : [];
      if (isValid && !prevList.includes(card.cardNumberFormatted)) {
        prevList.push(card.cardNumberFormatted);
      }
      card.cardNumberFormatted = next.cardNumberFormatted;
      card.last4 = next.last4;
      card.previousCardNumbers = prevList;
      card.updatedAtMs = Date.now();
      seenInActiveCards.add(next.digits);
      mutated.push(card);
    } else {
      registry[digits] = card.cardId;
      seenInActiveCards.add(digits);
    }
  }
  return mutated;
}

function sanitizeCardWithMaskedNumber(card: NexusBankCard): NexusBankCard {
  return {
    ...card,
    cardNumberFormatted: maskCard16ForDisplay(card.cardNumberFormatted),
    previousCardNumbers: undefined,
  };
}

function generateVirtualCardMeta(
  category: NexusCardCategory,
  nowMs: number,
  durationDays = 90,
  store?: BankLocalStore,
  reserveForCardId?: string
) {
  const num = generateUniqueCardNumber(category, store, reserveForCardId);
  const cardIdCode = generateUniqueCardIdCode(store);
  const d = new Date(nowMs);
  const safeDays = Math.max(1, Math.min(1825, Math.round(durationDays || 90)));
  const expiresAtMs = nowMs + safeDays * 86_400_000;
  return {
    cardNumberFormatted: num.cardNumberFormatted,
    last4: num.last4,
    cardIdCode,
    expiresAtMs,
    expiryDate: formatExpiryMmYy(expiresAtMs),
    memberSince: String(d.getFullYear()),
  };
}

function normalizeBdPhone(raw: unknown): string {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  let local = digits;
  if (local.startsWith('880')) local = local.slice(3);
  if (local.startsWith('1') && local.length === 10) local = `0${local}`;
  return /^01[3-9]\d{8}$/.test(local) ? local : '';
}

function normalizeExternalTrxId(raw: unknown): string {
  const clean = String(raw || '').trim().replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9_-]{4,48}$/.test(clean) ? clean : '';
}

function sanitizeProofUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https:\/\/[^\s<>"{}|\\^`]+$/i.test(trimmed) && trimmed.length <= 1000) {
    return trimmed;
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed) && trimmed.length <= 450_000) {
    return trimmed;
  }
  return '';
}

function calculateDurationPricing(
  config: NexusBankConfig,
  catalogCard: NexusBankCatalogCard,
  durationDays: number,
  isRenewal = false
) {
  const baseDays = Math.max(1, catalogCard.defaultDurationDays || config.defaultCardDurationDays || 90);
  const ratio = Math.max(0.25, durationDays / baseDays);
  const effectiveDiscount = Math.max(
    0,
    Math.min(90, Math.max(catalogCard.discountPercent || 0, config.promoDiscountPercent || 0))
  );
  const factor = (100 - effectiveDiscount) / 100;
  const renewFactor = isRenewal ? 0.85 : 1;

  const baseCredits = Math.max(0, catalogCard.priceCredits || 0);
  const finalCredits =
    baseCredits > 0
      ? roundCredits(Math.max(1, baseCredits * ratio * factor * renewFactor))
      : 0;

  const baseXp = Math.max(0, catalogCard.xpPrice || 0);
  const finalXp =
    baseXp > 0
      ? Math.max(1, Math.round(baseXp * ratio * factor * renewFactor))
      : 0;

  const baseBdt =
    typeof catalogCard.priceBdt === 'number' && catalogCard.priceBdt > 0
      ? catalogCard.priceBdt
      : Math.max(10, roundCredits(baseCredits * (config.bdtPerNxc || 2)));
  const finalBdt = Math.max(1, Math.round(baseBdt * ratio * factor * renewFactor));

  return {
    finalCredits,
    finalXp,
    finalBdt,
    effectiveDiscount,
  };
}

function reconcileUserCardsExpiry(store: BankLocalStore, uid: string, nowMs: number): FsWrite[] {
  const writes: FsWrite[] = [];
  for (const card of Object.values(store.cards)) {
    if (
      card.uid === uid &&
      card.status === 'active' &&
      typeof card.expiresAtMs === 'number' &&
      card.expiresAtMs > 0 &&
      card.expiresAtMs <= nowMs
    ) {
      const updatedCard: NexusBankCard = {
        ...card,
        status: 'expired',
        updatedAtMs: nowMs,
      };
      store.cards[card.cardId] = updatedCard;
      const notif: NexusBankNotification = {
        notifId: genId('nbn'),
        uid,
        title: `${card.title} Expired`,
        message: `Your ${card.category.toUpperCase()} card (${card.cardIdCode}) has expired. Renew it anytime in My Cards to restore active status.`,
        kind: 'card_expired',
        read: false,
        createdAtMs: nowMs,
      };
      store.notifications[notif.notifId] = notif;
      writes.push(
        {
          update: {
            name: makeDocName(`nexus_bank_cards/${card.cardId}`),
            fields: toFsFields(updatedCard as unknown as Record<string, unknown>),
          },
        },
        {
          update: {
            name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
            fields: toFsFields(notif as unknown as Record<string, unknown>),
          },
        }
      );
    }
  }
  return writes;
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
}

function roundCredits(val: number): number {
  return Math.round(val * 100) / 100;
}

function recomputeXpAvailable(acc: NexusBankAccount): NexusBankAccount {
  const available = Math.max(
    0,
    Math.floor(acc.xpEarnedTotal + acc.xpAdminBonus - acc.xpConvertedTotal - acc.xpSpentTotal)
  );
  return { ...acc, xpAvailable: available };
}

function isCategoryEnabled(config: NexusBankConfig, cat: NexusCardCategory): boolean {
  if (cat === 'silver') return config.silverEnabled;
  if (cat === 'gold') return config.goldEnabled;
  return config.blackEnabled;
}

async function syncUserProfileAndXp(
  store: BankLocalStore,
  uid: string,
  fallbackName: string,
  fallbackEmail: string,
  idToken: string
): Promise<NexusBankAccount> {
  const now = Date.now();
  const [fsUser, fsGaming, fsStats, fsAccount] = await Promise.all([
    fetchFsDoc(`users/${uid}`, idToken),
    fetchFsDoc(`gaming_profiles/${uid}`, idToken),
    fetchFsDoc(`game_user_stats/${uid}`, idToken),
    fetchFsDoc(`nexus_bank_accounts/${uid}`, idToken),
  ]);

  let current = store.accounts[uid];
  if (fsAccount && typeof fsAccount.uid === 'string') {
    const fsAccTyped = fsAccount as unknown as NexusBankAccount;
    if (!current || (fsAccTyped.updatedAtMs || 0) > (current.updatedAtMs || 0)) {
      current = fsAccTyped;
    }
  }

  const earnedFromGaming = Math.max(
    Number(fsGaming?.xp || 0),
    Number(fsStats?.points || 0),
    current?.xpEarnedTotal || 0
  );
  const resolvedLevel = Math.max(
    1,
    Number(fsGaming?.level || 0) || Math.floor(earnedFromGaming / 250) + 1
  );
  const displayName =
    String(fsUser?.name || fsGaming?.displayName || current?.displayName || fallbackName || 'Nexus User').slice(0, 80);
  const email = String(fsUser?.email || current?.email || fallbackEmail || '').slice(0, 160);
  const avatarUrl = String(fsUser?.avatar || fsGaming?.avatarUrl || current?.avatarUrl || '').slice(0, 50000);
  const verified = Boolean(fsUser?.verified ?? current?.verified ?? false);

  const memberYearRaw = Number(fsUser?.createdAtMs || current?.createdAtMs || now);
  const memberSinceYear = new Date(memberYearRaw > 0 ? memberYearRaw : now).getFullYear();

  const updated: NexusBankAccount = recomputeXpAvailable({
    uid,
    displayName,
    email,
    avatarUrl,
    verified,
    balance: roundCredits(Number(current?.balance || 0)),
    currencyCode: store.config.currencyCode,
    currencySymbol: store.config.currencySymbol,
    totalCredited: roundCredits(Number(current?.totalCredited || 0)),
    totalDebited: roundCredits(Number(current?.totalDebited || 0)),
    xpEarnedTotal: Math.max(0, Math.floor(earnedFromGaming)),
    xpAdminBonus: Math.max(0, Math.floor(Number(current?.xpAdminBonus || 0))),
    xpConvertedTotal: Math.max(0, Math.floor(Number(current?.xpConvertedTotal || 0))),
    xpSpentTotal: Math.max(0, Math.floor(Number(current?.xpSpentTotal || 0))),
    xpAvailable: 0,
    dailyXpEarned: Number(current?.dailyXpEarned || 0),
    dailyXpDayKey: String(current?.dailyXpDayKey || new Date(now).toISOString().slice(0, 10)),
    level: resolvedLevel,
    activeCardId: current?.activeCardId || '',
    status: (current?.status as NexusBankAccount['status']) || 'active',
    notificationsEnabled: current?.notificationsEnabled !== false,
    txAlertsEnabled: current?.txAlertsEnabled !== false,
    promoAlertsEnabled: current?.promoAlertsEnabled !== false,
    memberSinceYear,
    createdAtMs: current?.createdAtMs || now,
    updatedAtMs: current?.updatedAtMs || now,
  });

  store.accounts[uid] = updated;
  return updated;
}

async function hydratePublicBankFromFs(store: BankLocalStore, idToken: string): Promise<void> {
  const [fsConfig, fsCatalog] = await Promise.all([
    fetchFsDoc('nexus_bank_config/global', idToken),
    listFsCollection('nexus_bank_catalog', idToken, 200),
  ]);

  if (fsConfig && Number(fsConfig.updatedAtMs || 0) >= (store.config.updatedAtMs || 0)) {
    store.config = normalizeBankConfig(fsConfig as Partial<NexusBankConfig>);
  }

  for (const row of fsCatalog) {
    const cid = String(row.catalogId || '');
    if (!cid) continue;
    const typed = row as unknown as NexusBankCatalogCard;
    const existing = store.catalog[cid];
    if (!existing || (typed.updatedAtMs || 0) >= (existing.updatedAtMs || 0)) {
      store.catalog[cid] = typed;
    }
  }
}

async function hydrateUserBankDocsFromFs(
  store: BankLocalStore,
  uid: string,
  idToken: string
): Promise<void> {
  const [fsCards, fsPurchases, fsTxs, fsNotifs, fsP2pSent, fsP2pRec] = await Promise.all([
    queryFsByUid('nexus_bank_cards', uid, idToken),
    queryFsByUid('nexus_bank_purchases', uid, idToken),
    queryFsByUid('nexus_bank_transactions', uid, idToken),
    queryFsByUid('nexus_bank_notifications', uid, idToken),
    queryFsByField('nexus_bank_p2p_transfers', 'senderUid', uid, idToken),
    queryFsByField('nexus_bank_p2p_transfers', 'recipientUid', uid, idToken),
  ]);

  for (const row of fsCards) {
    const id = String(row.cardId || '');
    if (!id) continue;
    const typed = row as unknown as NexusBankCard;
    if (!store.cards[id] || (typed.updatedAtMs || 0) > (store.cards[id].updatedAtMs || 0)) {
      store.cards[id] = typed;
    }
  }
  for (const row of fsPurchases) {
    const id = String(row.purchaseId || '');
    if (!id) continue;
    const typed = row as unknown as NexusBankPurchase;
    if (typed.externalTrxIdNorm && typed.paymentMethod) {
      store.usedExternalTrxIds[`${typed.paymentMethod}_${typed.externalTrxIdNorm}`] = {
        purchaseId: id,
        uid: typed.uid,
        method: typed.paymentMethod,
        createdAtMs: typed.createdAtMs,
      };
    }
    if (!store.purchases[id] || (typed.updatedAtMs || 0) > (store.purchases[id].updatedAtMs || 0)) {
      store.purchases[id] = typed;
    }
  }
  for (const row of fsTxs) {
    const id = String(row.txId || '');
    if (!id) continue;
    const typed = row as unknown as NexusBankTransaction;
    if (!store.transactions[id]) {
      store.transactions[id] = typed;
    }
  }
  for (const row of fsNotifs) {
    const id = String(row.notifId || '');
    if (!id) continue;
    const typed = row as unknown as NexusBankNotification;
    if (!store.notifications[id] || (typed.readAtMs || 0) > (store.notifications[id].readAtMs || 0)) {
      store.notifications[id] = typed;
    }
  }
  store.p2pTransfers = store.p2pTransfers || {};
  for (const row of [...fsP2pSent, ...fsP2pRec]) {
    const id = String(row.transferId || '');
    if (!id) continue;
    const typed = row as unknown as NexusP2PTransfer;
    if (!store.p2pTransfers[id] || (typed.updatedAtMs || 0) > (store.p2pTransfers[id].updatedAtMs || 0)) {
      store.p2pTransfers[id] = typed;
    }
  }
}

function checkIdempotency(
  store: BankLocalStore,
  key: string | undefined,
  uid: string,
  endpoint: string
): Record<string, unknown> | null {
  const cleanKey = String(key || '').trim();
  if (!cleanKey) return null;
  const hit = store.idempotency[`${uid}:${endpoint}:${cleanKey}`];
  return hit ? hit.response : null;
}

function recordIdempotency(
  store: BankLocalStore,
  key: string | undefined,
  uid: string,
  endpoint: string,
  response: Record<string, unknown>
): void {
  const cleanKey = String(key || '').trim();
  if (!cleanKey) return;
  store.idempotency[`${uid}:${endpoint}:${cleanKey}`] = {
    key: cleanKey,
    uid,
    endpoint,
    response,
    createdAtMs: Date.now(),
  };
}

function buildAdminStats(store: BankLocalStore) {
  const catalogList = Object.values(store.catalog);
  const cardsList = Object.values(store.cards);
  const accountsList = Object.values(store.accounts);
  const purchasesList = Object.values(store.purchases);
  const txsList = Object.values(store.transactions);

  return {
    totalCatalogCards: catalogList.length,
    publishedCatalogCards: catalogList.filter((c) => c.published).length,
    totalSoldCards: catalogList.reduce((acc, c) => acc + Math.max(0, c.soldCount || 0), 0),
    totalRemainingStock: catalogList.reduce((acc, c) => acc + Math.max(0, c.stockRemaining || 0), 0),
    activeIssuedCards: cardsList.filter((c) => c.status === 'active').length,
    suspendedCards: cardsList.filter((c) => c.status === 'suspended').length,
    revokedCards: cardsList.filter((c) => c.status === 'revoked').length,
    expiredCards: cardsList.filter((c) => c.status === 'expired').length,
    pendingPurchasesCount: purchasesList.filter((p) => p.approvalStatus === 'pending').length,
    totalUsersWithAccounts: accountsList.length,
    totalVirtualBalanceCirculating: roundCredits(
      accountsList.reduce((acc, a) => acc + Math.max(0, a.balance || 0), 0)
    ),
    totalXpConverted: accountsList.reduce((acc, a) => acc + Math.max(0, a.xpConvertedTotal || 0), 0),
    totalTransactions: txsList.length,
    silverCardsIssued: cardsList.filter((c) => c.category === 'silver' && c.status !== 'revoked').length,
    goldCardsIssued: cardsList.filter((c) => c.category === 'gold' && c.status !== 'revoked').length,
    blackCardsIssued: cardsList.filter((c) => c.category === 'black' && c.status !== 'revoked').length,
  };
}

export async function creditGameXpReward(params: {
  uid: string;
  playerName?: string;
  idToken?: string;
  xpAmount?: number;
  outcome?: 'win' | 'loss' | 'draw';
  isOnlineGame?: boolean;
  isTournament?: boolean;
  sourceKey: string;
  description: string;
}): Promise<{ ok: boolean; duplicate?: boolean; skipped?: string; xpAwarded: number; account?: NexusBankAccount }> {
  const cleanUid = String(params.uid || '').trim();
  const cleanSourceKey = String(params.sourceKey || '').trim().slice(0, 120);
  if (!cleanUid || !cleanSourceKey) {
    return { ok: false, skipped: 'invalid_params', xpAwarded: 0 };
  }

  return withBankLock('global-bank-store', async () => {
    const store = loadBankStore();
    const now = Date.now();
    if (store.processedXpKeys[cleanSourceKey]) {
      return { ok: true, duplicate: true, xpAwarded: 0 };
    }
    if (!store.config.enabled || !store.config.xpEarningEnabled) {
      return { ok: false, skipped: 'xp_earning_disabled', xpAwarded: 0 };
    }

    const account = params.idToken
      ? await syncUserProfileAndXp(store, cleanUid, params.playerName || 'Player', '', params.idToken)
      : store.accounts[cleanUid] ||
        (await syncUserProfileAndXp(store, cleanUid, params.playerName || 'Player', '', ''));

    if (account.status !== 'active') {
      return { ok: false, skipped: 'account_inactive', xpAwarded: 0 };
    }

    let rawXp = 0;
    if (typeof params.xpAmount === 'number' && Number.isFinite(params.xpAmount) && params.xpAmount > 0) {
      rawXp = Math.round(params.xpAmount);
    } else {
      const r = store.config.gameXpRewards;
      const base =
        params.outcome === 'win' ? r.win : params.outcome === 'draw' ? r.draw : r.loss;
      rawXp =
        base +
        (params.isOnlineGame ? r.onlineBonus : 0) +
        (params.isTournament && params.outcome === 'win' ? r.tournamentWin : 0);
    }

    if (rawXp <= 0) {
      return { ok: false, skipped: 'zero_xp', xpAwarded: 0 };
    }

    const todayKey = new Date(now).toISOString().slice(0, 10);
    const earnedToday = account.dailyXpDayKey === todayKey ? account.dailyXpEarned || 0 : 0;
    const cap = Math.max(0, store.config.dailyXpCap || 0);
    const awarded = cap > 0 ? Math.min(rawXp, Math.max(0, cap - earnedToday)) : rawXp;
    if (awarded <= 0) {
      store.processedXpKeys[cleanSourceKey] = now;
      saveBankStore(store);
      return { ok: false, skipped: 'daily_xp_cap_reached', xpAwarded: 0, account };
    }

    const nextXpEarned = account.xpEarnedTotal + awarded;
    const nextLevel = Math.max(account.level, Math.floor((nextXpEarned + account.xpAdminBonus) / 250) + 1);
    const updatedAccount = recomputeXpAvailable({
      ...account,
      xpEarnedTotal: nextXpEarned,
      dailyXpDayKey: todayKey,
      dailyXpEarned: earnedToday + awarded,
      level: nextLevel,
      updatedAtMs: now,
    });

    const txId = genId('tx');
    const tx: NexusBankTransaction = {
      txId,
      uid: cleanUid,
      userName: updatedAccount.displayName,
      type: 'xp_reward',
      amount: 0,
      xpDelta: awarded,
      currency: store.config.currencyCode,
      status: 'successful',
      description: params.description.slice(0, 200),
      counterparty: params.isTournament ? 'NEXUS Esports Rewards' : 'NEXUS Gaming Arena',
      previousBalance: updatedAccount.balance,
      updatedBalance: updatedAccount.balance,
      referenceId: cleanSourceKey,
      createdAtMs: now,
    };

    const notif: NexusBankNotification | null =
      awarded >= 25
        ? {
            notifId: genId('nbn'),
            uid: cleanUid,
            title: `+${awarded} XP Credited to Wallet`,
            message: `${params.description.slice(0, 140)} — Ready in your NEXUS BANK XP Wallet.`,
            kind: 'xp_reward',
            read: false,
            createdAtMs: now,
          }
        : null;

    store.accounts[cleanUid] = updatedAccount;
    store.transactions[txId] = tx;
    if (notif) store.notifications[notif.notifId] = notif;
    store.processedXpKeys[cleanSourceKey] = now;
    saveBankStore(store);

    if (params.idToken) {
      const writes: FsWrite[] = [
        {
          update: {
            name: makeDocName(`nexus_bank_accounts/${cleanUid}`),
            fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
          },
        },
        {
          update: {
            name: makeDocName(`nexus_bank_transactions/${txId}`),
            fields: toFsFields(tx as unknown as Record<string, unknown>),
          },
        },
      ];
      if (notif) {
        writes.push({
          update: {
            name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
            fields: toFsFields(notif as unknown as Record<string, unknown>),
          },
        });
      }
      await commitFsWrites(writes, params.idToken).catch(() => false);
    }

    if (awarded >= 15) {
      void dispatchGlobalNotificationEvent({
        targetUid: cleanUid,
        category: 'games_rewards',
        eventType: 'xp_reward_credited',
        title: `+${awarded} XP Reward Credited`,
        message: `${params.description.slice(0, 140)} — Added to your NEXUS BANK XP Wallet.`,
        priority: awarded >= 100 ? 'high' : 'normal',
        destination: { kind: 'games_rewards' },
        dedupeKey: `xp_${cleanSourceKey}`,
        idToken: params.idToken,
      }).catch(() => {});
    }

    return { ok: true, xpAwarded: awarded, account: updatedAccount };
  });
}

export async function debitBankForSubscription(params: {
  uid: string;
  email?: string;
  displayName?: string;
  idToken?: string;
  walletMethod: 'bank_nxc' | 'bank_xp';
  amountBdt: number;
  planId: string;
  billingCycle: string;
  isRenewal?: boolean;
  description: string;
  referenceId: string;
}): Promise<{
  account: NexusBankAccount;
  transaction: NexusBankTransaction;
  nxcCharged: number;
  xpCharged: number;
}> {
  return withBankLock('global-bank-store', async () => {
    const store = loadBankStore();
    if (params.idToken) {
      await hydratePublicBankFromFs(store, params.idToken);
      await hydrateUserBankDocsFromFs(store, params.uid, params.idToken);
    }
    if (!store.config.enabled) {
      throw new Error(store.config.maintenanceMessage || 'NEXUS BANK is currently disabled by Admin.');
    }

    const account = await syncUserProfileAndXp(
      store,
      params.uid,
      params.displayName || 'Nexus User',
      params.email || '',
      params.idToken || ''
    );
    if (account.status !== 'active') {
      throw new Error(`Your NEXUS BANK account is ${account.status}.`);
    }

    const bdtPerNxc = Math.max(0.1, store.config.bdtPerNxc || 2);
    const amountBdt = Math.max(1, Math.round(params.amountBdt));
    let nxcCharged = 0;
    let xpCharged = 0;

    if (params.walletMethod === 'bank_nxc') {
      if (!store.config.virtualBalancePaymentEnabled) {
        throw new Error('NEXUS BANK balance payments are currently disabled by Admin.');
      }
      nxcCharged = roundCredits(Math.max(0.5, amountBdt / bdtPerNxc));
      if (account.balance < nxcCharged) {
        throw new Error(
          `Insufficient NEXUS BANK balance. Required: ${nxcCharged} ${store.config.currencyCode} (৳${amountBdt}), Available: ${account.balance} ${store.config.currencyCode}.`
        );
      }
    } else {
      if (!store.config.xpPaymentEnabled || !store.config.xpSpendingEnabled) {
        throw new Error('XP wallet payments are currently disabled by Admin.');
      }
      xpCharged = Math.max(1, Math.ceil((amountBdt / bdtPerNxc) * (store.config.xpPerCredit || 10)));
      if (account.xpAvailable < xpCharged) {
        throw new Error(
          `Insufficient XP balance. Required: ${xpCharged.toLocaleString()} XP (৳${amountBdt}), Available: ${account.xpAvailable.toLocaleString()} XP.`
        );
      }
    }

    const now = Date.now();
    const prevBal = account.balance;
    const nextBal = roundCredits(Math.max(0, prevBal - nxcCharged));

    const updatedAccount = recomputeXpAvailable({
      ...account,
      balance: nextBal,
      totalDebited: roundCredits(account.totalDebited + nxcCharged),
      xpSpentTotal: account.xpSpentTotal + xpCharged,
      updatedAtMs: now,
    });

    const txId = genId('tx');
    const tx: NexusBankTransaction = {
      txId,
      uid: params.uid,
      userName: updatedAccount.displayName,
      type: params.isRenewal ? 'subscription_renewal' : 'subscription_purchase',
      amount: -nxcCharged,
      xpDelta: -xpCharged,
      currency: store.config.currencyCode,
      status: 'successful',
      description: params.description.slice(0, 220),
      counterparty: 'NEXUS Subscriptions & Blue Badge',
      previousBalance: prevBal,
      updatedBalance: nextBal,
      referenceId: params.referenceId,
      createdAtMs: now,
    };

    const notif: NexusBankNotification = {
      notifId: genId('nbn'),
      uid: params.uid,
      title: params.isRenewal ? 'Subscription Renewed via NEXUS BANK' : 'Subscription Paid via NEXUS BANK',
      message: `${params.description} (${nxcCharged > 0 ? `${nxcCharged} ${store.config.currencyCode}` : `${xpCharged.toLocaleString()} XP`}).`,
      kind: 'debit',
      read: false,
      createdAtMs: now,
    };

    store.accounts[params.uid] = updatedAccount;
    store.transactions[txId] = tx;
    store.notifications[notif.notifId] = notif;
    saveBankStore(store);

    if (params.idToken) {
      await commitFsWrites(
        [
          {
            update: {
              name: makeDocName(`nexus_bank_accounts/${params.uid}`),
              fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_transactions/${txId}`),
              fields: toFsFields(tx as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
              fields: toFsFields(notif as unknown as Record<string, unknown>),
            },
          },
        ],
        params.idToken
      ).catch(() => false);
    }

    return { account: updatedAccount, transaction: tx, nxcCharged, xpCharged };
  });
}

const ALLOWED_DEPOSIT_METHODS = new Set([
  'bkash',
  'bkash_personal',
  'bkash_agent',
  'bkash_merchant',
  'nagad',
  'nagad_personal',
  'nagad_agent',
  'nagad_merchant',
  'rocket',
  'upay',
  'bank_transfer',
  'debit_credit_card',
]);

export function registerBankRoutes(app: express.Application): void {
  // ===== USER: LIST MY DEPOSIT REQUESTS =====
  app.get('/api/bank/deposits', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const deposits = await withBankLock(`user:${authUser.uid}`, async () => {
        const store = loadBankStore();
        if (!store.deposits) store.deposits = {};
        if (idToken) {
          const rows = await queryFsByUid('nexus_bank_deposits', authUser.uid, idToken).catch(
            () => []
          );
          for (const row of rows) {
            const rid = String(row.id || '');
            if (rid && !store.deposits[rid]) {
              store.deposits[rid] = row;
            }
          }
        }
        return Object.values(store.deposits)
          .filter((d) => d && d.uid === authUser.uid)
          .sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));
      });
      res.json({ ok: true, deposits });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to load deposit history.',
      });
    }
  });

  // ===== ADMIN: LIST ALL DEPOSIT REQUESTS =====
  app.get('/api/admin/bank/deposits', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isSuper = await isAuthorizedAdmin(authUser.uid, authUser.email || '', idToken);
      if (!isSuper) {
        res.status(403).json({ ok: false, error: 'Unauthorized admin action.' });
        return;
      }

      const payload = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        if (!store.deposits) store.deposits = {};
        if (idToken) {
          const rows = await listFsCollection('nexus_bank_deposits', idToken, 250).catch(() => []);
          for (const row of rows) {
            const rid = String(row.id || '');
            if (rid && !store.deposits[rid]) {
              store.deposits[rid] = row;
            }
          }
        }
        const deposits = Object.values(store.deposits)
          .filter(Boolean)
          .sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));
        const counts = {
          all: deposits.length,
          pending: deposits.filter((d) => d.status === 'pending').length,
          approved: deposits.filter((d) => d.status === 'approved').length,
          rejected: deposits.filter((d) => d.status === 'rejected').length,
        };
        return { deposits, counts };
      });

      res.json({ ok: true, ...payload });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to load deposit queue.',
      });
    }
  });

  // ===== USER: SUBMIT DEPOSIT (ADD MONEY) REQUEST =====
  app.post('/api/bank/deposit/request', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        amount?: number;
        paymentMethod?: string;
        senderAccount?: string;
        trxId?: string;
      };

      const amount = roundCredits(Number(body.amount) || 0);
      const paymentMethod = String(body.paymentMethod || 'bkash_personal')
        .trim()
        .toLowerCase();
      const trxId = String(body.trxId || '').trim().slice(0, 80);
      const senderAccount = String(body.senderAccount || '').trim().slice(0, 64);

      if (!Number.isFinite(amount) || amount < 1 || amount > 100000) {
        throw new Error('Please enter a valid deposit amount between 1 and 100,000.');
      }
      if (!ALLOWED_DEPOSIT_METHODS.has(paymentMethod)) {
        throw new Error('Selected payment method is not supported.');
      }
      if (!trxId || trxId.length < 4) {
        throw new Error('A valid Transaction ID (TrxID) is required for payment verification.');
      }

      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        await hydratePublicBankFromFs(store, idToken);
        await hydrateUserBankDocsFromFs(store, authUser.uid, idToken);

        const account = await syncUserProfileAndXp(
          store,
          authUser.uid,
          authUser.email?.split('@')[0] || 'Nexus User',
          authUser.email || '',
          idToken
        );

        if (account.status !== 'active') {
          throw new Error(`Your NEXUS BANK account is ${account.status}.`);
        }

        if (!store.deposits) store.deposits = {};

        const dupKey = `dep_trx_${trxId.toLowerCase()}`;
        for (const dep of Object.values(store.deposits)) {
          if (
            dep?.trxId &&
            String(dep.trxId).toLowerCase() === trxId.toLowerCase() &&
            dep.status !== 'rejected'
          ) {
            throw new Error(`Transaction ID ${trxId} has already been submitted or processed.`);
          }
        }
        if (idToken) {
          const existsInFs = await checkExternalTrxKeyClaimedInFs(dupKey, idToken).catch(
            () => false
          );
          if (existsInFs) {
            throw new Error(`Transaction ID ${trxId} has already been submitted or processed.`);
          }
        }

        const depositId = genId('dep');
        const now = Date.now();
        const feeCredits = 0;
        const depositReq = {
          id: depositId,
          uid: authUser.uid,
          userEmail: authUser.email || '',
          userName: account.displayName,
          amount,
          feeCredits,
          totalPayableCredits: roundCredits(amount + feeCredits),
          currency: store.config.currencyCode,
          paymentMethod,
          senderAccount,
          trxId,
          dupKey,
          status: 'pending' as const,
          createdAtMs: now,
          updatedAtMs: now,
        };

        store.deposits[depositId] = depositReq;

        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'user',
          action: 'deposit_requested',
          referenceId: depositId,
          details: `Add Money request submitted: ${amount} ${store.config.currencyCode} via ${paymentMethod.toUpperCase()} (TrxID: ${trxId})`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);

        const notifId = genId('notif');
        const notifObj: NexusBankNotification = {
          notifId,
          uid: authUser.uid,
          title: `Add Money Request · ${paymentMethod.toUpperCase()}`,
          message: `Your deposit of ${amount} ${store.config.currencyCode} (TrxID: ${trxId}) is queued for Admin verification.`,
          kind: 'credit',
          read: false,
          createdAtMs: now,
        };
        store.notifications[notifId] = notifObj;
        saveBankStore(store);

        if (idToken) {
          await commitFsWrites(
            [
              {
                update: {
                  name: makeDocName(`nexus_bank_deposits/${depositId}`),
                  fields: toFsFields(depositReq as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
                  fields: toFsFields(audit as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_notifications/${notifId}`),
                  fields: toFsFields(notifObj as unknown as Record<string, unknown>),
                },
              },
            ],
            idToken
          ).catch(() => false);
        }

        return { depositReq, notifObj, currencyCode: store.config.currencyCode };
      });

      void dispatchGlobalNotificationEvent({
        targetUid: authUser.uid,
        category: 'bank_card',
        eventType: 'deposit_requested',
        title: `Add Money Request · ${paymentMethod.toUpperCase()}`,
        message: `Deposit of ${amount} ${result.currencyCode} (TrxID: ${trxId}) submitted and awaiting verification.`,
        priority: 'normal',
        destination: { kind: 'bank_wallet' },
        dedupeKey: `dep_req_${result.depositReq.id}`,
        idToken,
      }).catch(() => {});

      res.json({ ok: true, deposit: result.depositReq });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Deposit request failed.',
      });
    }
  });

  // ===== ADMIN: APPROVE / REJECT DEPOSIT REQUEST =====
  app.post('/api/admin/bank/deposit/action', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isSuper = await isAuthorizedAdmin(authUser.uid, authUser.email || '', idToken);
      if (!isSuper) {
        res.status(403).json({ ok: false, error: 'Unauthorized admin action.' });
        return;
      }

      const body = (req.body || {}) as {
        depositId?: string;
        action?: 'approve' | 'reject';
        adminNote?: string;
      };
      const depositId = String(body.depositId || '').trim();
      const action = body.action;
      const adminNote = String(body.adminNote || '').trim().slice(0, 300);

      if (!depositId || (action !== 'approve' && action !== 'reject')) {
        res.status(400).json({ ok: false, error: 'Invalid deposit action parameters.' });
        return;
      }

      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        await hydratePublicBankFromFs(store, idToken);
        if (!store.deposits) store.deposits = {};

        if (!store.deposits[depositId] && idToken) {
          const remoteDep = await fetchFsDoc(`nexus_bank_deposits/${depositId}`, idToken).catch(
            () => null
          );
          if (remoteDep) store.deposits[depositId] = remoteDep;
        }
        if (!store.deposits[depositId]) {
          throw new Error('Deposit request not found.');
        }

        const dep = store.deposits[depositId];
        if (dep.status !== 'pending') {
          throw new Error(`Deposit request is already ${dep.status}.`);
        }

        await hydrateUserBankDocsFromFs(store, String(dep.uid), idToken);
        const now = Date.now();
        dep.updatedAtMs = now;
        dep.adminNote = adminNote;
        dep.approvedBy = authUser.email || authUser.uid;

        const fsWrites: FsWrite[] = [];
        let txObj: NexusBankTransaction | null = null;
        let notifObj: NexusBankNotification;
        let auditAction = 'deposit_rejected';

        if (action === 'approve') {
          auditAction = 'deposit_approved';
          dep.status = 'approved';

          const account = await syncUserProfileAndXp(
            store,
            String(dep.uid),
            String(dep.userName || 'Nexus User'),
            String(dep.userEmail || ''),
            idToken
          );
          const prevBal = account.balance;
          const creditAmt = roundCredits(Math.max(0, Number(dep.amount) || 0));
          const nextBal = roundCredits(prevBal + creditAmt);
          const updatedAccount = recomputeXpAvailable({
            ...account,
            balance: nextBal,
            totalCredited: roundCredits(account.totalCredited + creditAmt),
            updatedAtMs: now,
          });
          store.accounts[String(dep.uid)] = updatedAccount;

          const txId = genId('tx');
          txObj = {
            txId,
            uid: String(dep.uid),
            userName: updatedAccount.displayName,
            type: 'credit',
            amount: creditAmt,
            xpDelta: 0,
            currency: store.config.currencyCode,
            status: 'successful',
            description: `Deposit Approved via ${String(dep.paymentMethod || 'MFS').toUpperCase()} (TrxID: ${dep.trxId})`,
            counterparty: `${String(dep.paymentMethod || 'MFS').toUpperCase()} Deposit`,
            previousBalance: prevBal,
            updatedBalance: nextBal,
            referenceId: dep.id,
            createdAtMs: now,
          };
          store.transactions[txId] = txObj;

          const notifId = genId('notif');
          notifObj = {
            notifId,
            uid: String(dep.uid),
            title: `Deposit Approved · +${creditAmt} ${store.config.currencyCode}`,
            message: `Your ${String(dep.paymentMethod || '').toUpperCase()} deposit (TrxID: ${dep.trxId}) has been verified and credited to your NEXUS Bank Card balance.`,
            kind: 'credit',
            read: false,
            createdAtMs: now,
          };
          store.notifications[notifId] = notifObj;

          fsWrites.push(
            {
              update: {
                name: makeDocName(`nexus_bank_accounts/${dep.uid}`),
                fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
              },
            },
            {
              update: {
                name: makeDocName(`nexus_bank_transactions/${txId}`),
                fields: toFsFields(txObj as unknown as Record<string, unknown>),
              },
            }
          );
        } else {
          dep.status = 'rejected';
          const notifId = genId('notif');
          notifObj = {
            notifId,
            uid: String(dep.uid),
            title: `Deposit Rejected · ${String(dep.paymentMethod || '').toUpperCase()}`,
            message: `Your deposit request (TrxID: ${dep.trxId}) was declined. Reason: ${adminNote || 'Verification failed'}.`,
            kind: 'card_rejected',
            read: false,
            createdAtMs: now,
          };
          store.notifications[notifId] = notifObj;
        }

        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          targetUid: String(dep.uid),
          action: auditAction,
          referenceId: dep.id,
          details: `${action === 'approve' ? 'Approved' : 'Rejected'} ${dep.amount} ${store.config.currencyCode} deposit via ${String(dep.paymentMethod || '').toUpperCase()} (TrxID: ${dep.trxId})${adminNote ? ` · Note: ${adminNote}` : ''}`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);

        fsWrites.push(
          {
            update: {
              name: makeDocName(`nexus_bank_deposits/${depositId}`),
              fields: toFsFields(dep as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
              fields: toFsFields(audit as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_notifications/${notifObj.notifId}`),
              fields: toFsFields(notifObj as unknown as Record<string, unknown>),
            },
          }
        );

        saveBankStore(store);
        if (idToken && fsWrites.length > 0) {
          await commitFsWrites(fsWrites, idToken).catch(() => false);
        }

        return { dep, txObj, notifObj, currencyCode: store.config.currencyCode };
      });

      void dispatchGlobalNotificationEvent({
        targetUid: String(result.dep.uid),
        category: action === 'approve' ? 'payments' : 'bank_card',
        eventType: action === 'approve' ? 'deposit_approved' : 'deposit_rejected',
        title: result.notifObj.title,
        message: result.notifObj.message,
        priority: action === 'approve' ? 'normal' : 'high',
        destination: { kind: 'bank_wallet' },
        dedupeKey: `dep_act_${depositId}_${action}`,
        idToken,
      }).catch(() => {});

      res.json({ ok: true, deposit: result.dep, transaction: result.txObj });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Deposit action failed.',
      });
    }
  });

  // ===== USER: LOAD MY NEXUS BANK WORKSPACE =====
  app.get('/api/bank/me', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const data = await withBankLock(`user:${authUser.uid}`, async () => {
        const store = loadBankStore();
        await hydratePublicBankFromFs(store, idToken);
        await hydrateUserBankDocsFromFs(store, authUser.uid, idToken);
        const now = Date.now();
        const expiryWrites = reconcileUserCardsExpiry(store, authUser.uid, now);
        const backfilledCards = ensureCardsHaveUnique16DigitNumbers(store);
        const account = await syncUserProfileAndXp(
          store,
          authUser.uid,
          authUser.email?.split('@')[0] || 'Nexus User',
          authUser.email || '',
          idToken
        );
        saveBankStore(store);
        const allWrites = [
          ...expiryWrites,
          ...backfilledCards.map((c) => ({
            update: {
              name: makeDocName(`nexus_bank_cards/${c.cardId}`),
              fields: toFsFields(c as unknown as Record<string, unknown>),
            },
          })),
        ];
        if (allWrites.length > 0 && idToken) {
          await commitFsWrites(allWrites, idToken).catch(() => false);
        }

        const catalog = Object.values(store.catalog)
          .filter((c) => c.published)
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        const cards = Object.values(store.cards)
          .filter((c) => c.uid === authUser.uid)
          .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.issuedAtMs - a.issuedAtMs)
          .map(sanitizeCardWithMaskedNumber);
        const purchases = Object.values(store.purchases)
          .filter((p) => p.uid === authUser.uid)
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        const transactions = Object.values(store.transactions)
          .filter((t) => t.uid === authUser.uid)
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        const notifications = Object.values(store.notifications)
          .filter((n) => n.uid === authUser.uid)
          .sort((a, b) => b.createdAtMs - a.createdAtMs);

        return {
          ok: true,
          config: withRuntimeConfigFlags(store.config),
          account,
          catalog,
          cards,
          purchases,
          transactions,
          notifications,
        };
      });
      res.json(data);
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to load NEXUS BANK account.',
      });
    }
  });

  // ===== USER: CONVERT XP TO VIRTUAL BANK BALANCE =====
  app.post('/api/bank/convert-xp', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as { xpAmount?: number; idempotencyKey?: string };

      const result = await withBankLock(`user:${authUser.uid}`, async () => {
        const store = loadBankStore();
        await hydratePublicBankFromFs(store, idToken);
        await hydrateUserBankDocsFromFs(store, authUser.uid, idToken);

        const cached = checkIdempotency(store, body.idempotencyKey, authUser.uid, 'convert-xp');
        if (cached) return cached;

        if (!store.config.enabled) {
          throw new Error(store.config.maintenanceMessage || 'NEXUS BANK is currently disabled by Admin.');
        }
        if (!store.config.xpPaymentEnabled || !store.config.xpSpendingEnabled) {
          throw new Error('XP conversion is currently disabled by Admin.');
        }

        const account = await syncUserProfileAndXp(
          store,
          authUser.uid,
          authUser.email?.split('@')[0] || 'Nexus User',
          authUser.email || '',
          idToken
        );

        if (account.status !== 'active') {
          throw new Error(`Your NEXUS BANK account is currently ${account.status}.`);
        }

        const xpAmount = Math.floor(Number(body.xpAmount) || 0);
        if (xpAmount < store.config.minXpConversion) {
          throw new Error(`Minimum conversion is ${store.config.minXpConversion} XP.`);
        }
        if (xpAmount > account.xpAvailable) {
          throw new Error(`Insufficient XP. Available XP: ${account.xpAvailable}.`);
        }

        const creditsAdded = roundCredits(xpAmount / store.config.xpPerCredit);
        if (creditsAdded <= 0) {
          throw new Error('XP amount is too small to convert into virtual credits.');
        }

        const now = Date.now();
        const prevBal = account.balance;
        const nextBal = roundCredits(prevBal + creditsAdded);

        const updatedAccount: NexusBankAccount = recomputeXpAvailable({
          ...account,
          balance: nextBal,
          totalCredited: roundCredits(account.totalCredited + creditsAdded),
          xpConvertedTotal: account.xpConvertedTotal + xpAmount,
          updatedAtMs: now,
        });

        const txId = genId('tx');
        const tx: NexusBankTransaction = {
          txId,
          uid: authUser.uid,
          userName: updatedAccount.displayName,
          type: 'xp_conversion',
          amount: creditsAdded,
          xpDelta: -xpAmount,
          currency: store.config.currencyCode,
          status: 'successful',
          description: `Converted ${xpAmount.toLocaleString()} XP into ${creditsAdded.toLocaleString()} ${store.config.currencyCode}`,
          counterparty: 'NEXUS XP Vault',
          previousBalance: prevBal,
          updatedBalance: nextBal,
          referenceId: txId,
          createdAtMs: now,
        };

        const notif: NexusBankNotification = {
          notifId: genId('nbn'),
          uid: authUser.uid,
          title: 'XP Converted to Balance',
          message: `${xpAmount.toLocaleString()} XP converted to +${creditsAdded.toLocaleString()} ${store.config.currencyCode}.`,
          kind: 'xp_conversion',
          read: false,
          createdAtMs: now,
        };

        store.accounts[authUser.uid] = updatedAccount;
        store.transactions[tx.txId] = tx;
        store.notifications[notif.notifId] = notif;

        const payload = {
          ok: true,
          account: updatedAccount,
          transaction: tx,
          notification: notif,
        };
        recordIdempotency(store, body.idempotencyKey, authUser.uid, 'convert-xp', payload);
        saveBankStore(store);

        if (idToken) {
          await commitFsWrites(
            [
              {
                update: {
                  name: makeDocName(`nexus_bank_accounts/${authUser.uid}`),
                  fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_transactions/${tx.txId}`),
                  fields: toFsFields(tx as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
                  fields: toFsFields(notif as unknown as Record<string, unknown>),
                },
              },
            ],
            idToken
          ).catch(() => false);
        }

        return payload;
      });

      void dispatchGlobalNotificationEvent({
        targetUid: authUser.uid,
        category: 'bank_card',
        eventType: 'xp_conversion',
        title: 'XP Converted to NEXUS Balance',
        message: result.notification ? String((result.notification as NexusBankNotification).message) : 'XP converted to your NEXUS BANK balance.',
        priority: 'normal',
        destination: { kind: 'bank_wallet' },
        dedupeKey: `xp_conv_${(result.transaction as NexusBankTransaction)?.txId || Date.now()}`,
        idToken,
      }).catch(() => {});

      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'XP conversion failed.',
      });
    }
  });

  // ===== USER: PURCHASE ADMIN-PUBLISHED BANK CARD =====
  app.post('/api/bank/cards/purchase', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        catalogId?: string;
        paymentMethod?: NexusBankPaymentMethod;
        durationType?: NexusCardDurationType;
        durationDays?: number;
        senderNumber?: string;
        transactionId?: string;
        channelType?: string;
        paymentProofUrl?: string;
        note?: string;
        idempotencyKey?: string;
      };

      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        await hydratePublicBankFromFs(store, idToken);
        await hydrateUserBankDocsFromFs(store, authUser.uid, idToken);

        const cached = checkIdempotency(store, body.idempotencyKey, authUser.uid, 'purchase-card');
        if (cached) return cached;

        if (!store.config.enabled) {
          throw new Error(store.config.maintenanceMessage || 'NEXUS BANK is currently disabled by Admin.');
        }

        const catalogId = String(body.catalogId || '').trim();
        const catalogCard = store.catalog[catalogId];
        if (!catalogCard || !catalogCard.published) {
          throw new Error('This card edition is not published in the Card Store.');
        }
        if (!catalogCard.available || catalogCard.stockRemaining <= 0) {
          throw new Error('This card edition is currently out of stock.');
        }
        if (!isCategoryEnabled(store.config, catalogCard.category)) {
          throw new Error(`${catalogCard.category.toUpperCase()} card tier is temporarily paused by Admin.`);
        }

        const account = await syncUserProfileAndXp(
          store,
          authUser.uid,
          authUser.email?.split('@')[0] || 'Nexus User',
          authUser.email || '',
          idToken
        );

        if (account.status !== 'active') {
          throw new Error(`Your NEXUS BANK account is ${account.status} and cannot purchase cards.`);
        }

        const ownedCountForEdition = Object.values(store.cards).filter(
          (c) => c.uid === authUser.uid && c.catalogId === catalogId && c.status !== 'revoked'
        ).length;
        const pendingCountForEdition = Object.values(store.purchases).filter(
          (p) => p.uid === authUser.uid && p.catalogId === catalogId && p.approvalStatus === 'pending'
        ).length;
        if (ownedCountForEdition + pendingCountForEdition >= Math.max(1, catalogCard.maxPerUser || 1)) {
          throw new Error(
            `Purchase limit reached (${catalogCard.maxPerUser} per account for ${catalogCard.title}).`
          );
        }

        const paymentMethod: NexusBankPaymentMethod =
          body.paymentMethod === 'xp' ||
          body.paymentMethod === 'bkash' ||
          body.paymentMethod === 'nagad' ||
          body.paymentMethod === 'debit_credit_card'
            ? body.paymentMethod
            : 'virtual_balance';

        if (paymentMethod === 'debit_credit_card') {
          const gw = getGatewayRuntimeStatus();
          if (!store.config.cardGatewayEnabled || !gw.cardConfigured) {
            const gwErr = new Error(
              'Official Card Payment Gateway is not configured on this server. Use bKash, Nagad, NEXUS Balance, or XP Wallet.'
            ) as Error & { statusCode?: number; code?: string };
            gwErr.statusCode = 503;
            gwErr.code = 'GATEWAY_NOT_CONFIGURED';
            throw gwErr;
          }
          const gwErr = new Error(
            'Card gateway checkout must be completed via the hosted session redirect.'
          ) as Error & { statusCode?: number; code?: string };
          gwErr.statusCode = 503;
          gwErr.code = 'GATEWAY_SESSION_REQUIRED';
          throw gwErr;
        }

        if (paymentMethod === 'virtual_balance' && !store.config.virtualBalancePaymentEnabled) {
          throw new Error('Virtual balance payments are currently disabled by Admin.');
        }
        if (paymentMethod === 'xp' && (!store.config.xpPaymentEnabled || !store.config.xpSpendingEnabled)) {
          throw new Error('XP card payments are currently disabled by Admin.');
        }

        const dur = resolveDurationDays(
          body.durationType || catalogCard.defaultDurationType || store.config.defaultCardDurationType,
          body.durationDays ?? catalogCard.defaultDurationDays ?? store.config.defaultCardDurationDays,
          store.config.defaultCardDurationDays
        );
        const pricing = calculateDurationPricing(store.config, catalogCard, dur.durationDays, false);
        const finalCredits = paymentMethod === 'virtual_balance' ? pricing.finalCredits : 0;
        const finalXp = paymentMethod === 'xp' ? pricing.finalXp : 0;
        const finalBdt =
          paymentMethod === 'bkash' || paymentMethod === 'nagad' ? pricing.finalBdt : 0;

        let senderNumber = '';
        let externalTrxIdNorm = '';
        let channelType = '';
        let paymentProofUrl = '';
        const isManualMfs = paymentMethod === 'bkash' || paymentMethod === 'nagad';

        if (isManualMfs) {
          const chCfg = paymentMethod === 'bkash' ? store.config.bkash : store.config.nagad;
          const label = paymentMethod === 'bkash' ? 'bKash' : 'Nagad';
          if (!chCfg.enabled || !chCfg.accountNumber) {
            throw new Error(`${label} receiving account has not been enabled or configured by Admin yet.`);
          }
          senderNumber = normalizeBdPhone(body.senderNumber);
          if (!senderNumber) {
            throw new Error(`Enter a valid Bangladesh ${label} mobile number (e.g., 017XXXXXXXX).`);
          }
          externalTrxIdNorm = normalizeExternalTrxId(body.transactionId);
          if (!externalTrxIdNorm) {
            throw new Error('Transaction ID must be 4-48 letters/numbers (e.g., BKH8A93KD2).');
          }
          const dupKey = `${paymentMethod}_${externalTrxIdNorm}`;
          if (store.usedExternalTrxIds[dupKey] || (await checkExternalTrxKeyClaimedInFs(dupKey, idToken))) {
            const dupErr = new Error(
              'This Transaction ID has already been submitted. Duplicate transaction IDs cannot be reused.'
            ) as Error & { statusCode?: number; code?: string };
            dupErr.statusCode = 409;
            dupErr.code = 'DUPLICATE_TRANSACTION_ID';
            throw dupErr;
          }
          channelType = String(body.channelType || chCfg.accountType || 'Personal').slice(0, 24);
          paymentProofUrl = sanitizeProofUrl(body.paymentProofUrl);
        } else if (paymentMethod === 'virtual_balance') {
          if (catalogCard.priceCredits <= 0 && finalCredits <= 0 && (catalogCard.xpPrice || 0) > 0) {
            throw new Error('This edition can only be redeemed with XP or BDT checkout.');
          }
          if (account.balance < finalCredits) {
            throw new Error(
              `Insufficient balance. Required: ${finalCredits} ${store.config.currencyCode}, Available: ${account.balance} ${store.config.currencyCode}.`
            );
          }
        } else if (paymentMethod === 'xp') {
          if ((catalogCard.xpPrice || 0) <= 0) {
            throw new Error('XP redemption is not configured for this card.');
          }
          if (account.xpAvailable < finalXp) {
            throw new Error(
              `Insufficient XP. Required: ${finalXp.toLocaleString()} XP, Available: ${account.xpAvailable.toLocaleString()} XP.`
            );
          }
        }

        const now = Date.now();
        const prevBal = account.balance;
        const nextBal =
          paymentMethod === 'virtual_balance' ? roundCredits(prevBal - finalCredits) : prevBal;

        let updatedAccount: NexusBankAccount = recomputeXpAvailable({
          ...account,
          balance: nextBal,
          totalDebited:
            paymentMethod === 'virtual_balance'
              ? roundCredits(account.totalDebited + finalCredits)
              : account.totalDebited,
          xpSpentTotal: paymentMethod === 'xp' ? account.xpSpentTotal + finalXp : account.xpSpentTotal,
          updatedAtMs: now,
        });

        const updatedCatalog: NexusBankCatalogCard = {
          ...catalogCard,
          stockRemaining: Math.max(0, catalogCard.stockRemaining - 1),
          soldCount: (catalogCard.soldCount || 0) + 1,
          updatedAtMs: now,
        };
        store.catalog[catalogId] = updatedCatalog;

        const requiresManualApproval =
          isManualMfs || store.config.manualApprovalEnabled || !store.config.autoApprovalEnabled;
        const purchaseId = genId('pur');
        const txId = genId('tx');

        if (isManualMfs && externalTrxIdNorm) {
          store.usedExternalTrxIds[`${paymentMethod}_${externalTrxIdNorm}`] = {
            purchaseId,
            uid: authUser.uid,
            method: paymentMethod,
            createdAtMs: now,
          };
        }

        let issuedCard: NexusBankCard | null = null;
        if (!requiresManualApproval) {
          const meta = generateVirtualCardMeta(catalogCard.category, now, dur.durationDays, store);
          const existingActiveCards = Object.values(store.cards).filter(
            (c) => c.uid === authUser.uid && c.status === 'active'
          );
          const cardId = genId('card');
          issuedCard = {
            cardId,
            catalogId,
            uid: authUser.uid,
            ownerName: updatedAccount.displayName,
            ownerAvatar: updatedAccount.avatarUrl,
            ownerVerified: updatedAccount.verified,
            cardholderName: updatedAccount.displayName.toUpperCase(),
            cardNumberFormatted: meta.cardNumberFormatted,
            last4: meta.last4,
            cardIdCode: meta.cardIdCode,
            expiryDate: meta.expiryDate,
            memberSince: String(updatedAccount.memberSinceYear || meta.memberSince),
            category: catalogCard.category,
            title: catalogCard.title,
            status: 'active',
            benefits:
              catalogCard.benefits.length > 0
                ? catalogCard.benefits
                : store.config.categoryBenefits[catalogCard.category],
            customAccent: catalogCard.cardStylePreset || catalogCard.category,
            showQrOnCard: true,
            nicknameLabel: catalogCard.title,
            isDefault: existingActiveCards.length === 0,
            durationType: dur.durationType,
            durationDays: dur.durationDays,
            expiresAtMs: meta.expiresAtMs,
            renewCount: 0,
            issuedAtMs: now,
            updatedAtMs: now,
            issuedByUid: 'system_store',
          };
          store.cards[cardId] = issuedCard;
          if (!updatedAccount.activeCardId) {
            updatedAccount = { ...updatedAccount, activeCardId: cardId };
          }
        }

        const purchase: NexusBankPurchase = {
          purchaseId,
          uid: authUser.uid,
          userName: updatedAccount.displayName,
          userEmail: updatedAccount.email,
          catalogId,
          cardTitle: catalogCard.title,
          category: catalogCard.category,
          purchaseKind: 'new',
          durationType: dur.durationType,
          durationDays: dur.durationDays,
          priceCredits: finalCredits,
          ...(finalBdt > 0 ? { amountBdt: finalBdt } : {}),
          xpPaid: finalXp,
          paymentMethod,
          ...(channelType ? { channelType } : {}),
          ...(senderNumber ? { senderNumber } : {}),
          ...(externalTrxIdNorm ? { externalTrxId: externalTrxIdNorm, externalTrxIdNorm } : {}),
          ...(paymentProofUrl ? { paymentProofUrl } : {}),
          ...(typeof body.note === 'string' && body.note.trim() ? { note: body.note.trim().slice(0, 240) } : {}),
          approvalStatus: requiresManualApproval ? 'pending' : 'approved',
          transactionStatus: requiresManualApproval ? 'pending' : 'completed',
          transactionId: txId,
          issuedCardId: issuedCard?.cardId,
          createdAtMs: now,
          updatedAtMs: now,
        };

        const tx: NexusBankTransaction = {
          txId,
          uid: authUser.uid,
          userName: updatedAccount.displayName,
          type: 'card_purchase',
          amount: finalCredits > 0 ? -finalCredits : finalBdt > 0 ? -finalBdt : 0,
          xpDelta: -finalXp,
          currency: finalBdt > 0 ? 'BDT' : store.config.currencyCode,
          status: requiresManualApproval ? 'pending' : 'successful',
          description: `${catalogCard.title} (${catalogCard.category.toUpperCase()} Card · ${dur.durationDays}d)${
            isManualMfs ? ` via ${paymentMethod.toUpperCase()} [${externalTrxIdNorm}]` : ''
          }${requiresManualApproval ? ' — Awaiting Admin Approval' : ''}`,
          counterparty: isManualMfs ? `NEXUS ${paymentMethod.toUpperCase()} Gateway` : 'NEXUS Card Store',
          previousBalance: prevBal,
          updatedBalance: nextBal,
          referenceId: purchaseId,
          createdAtMs: now,
        };

        const notif: NexusBankNotification = {
          notifId: genId('nbn'),
          uid: authUser.uid,
          title: requiresManualApproval ? 'Card Payment Pending Verification' : `${catalogCard.title} Issued`,
          message: requiresManualApproval
            ? `Your ${paymentMethod === 'bkash' ? 'bKash' : paymentMethod === 'nagad' ? 'Nagad' : 'card'} payment request for ${catalogCard.title} (${dur.durationDays} days) is awaiting Admin approval.`
            : `Your ${catalogCard.category.toUpperCase()} card (${issuedCard?.cardIdCode}) is active for ${dur.durationDays} days.`,
          kind: 'card_approved',
          read: false,
          createdAtMs: now,
        };

        store.accounts[authUser.uid] = updatedAccount;
        store.purchases[purchaseId] = purchase;
        store.transactions[txId] = tx;
        store.notifications[notif.notifId] = notif;

        if (idToken) {
          const writes: FsWrite[] = [
            {
              update: {
                name: makeDocName(`nexus_bank_purchases/${purchaseId}`),
                fields: toFsFields(purchase as unknown as Record<string, unknown>),
              },
            },
          ];
          if (isManualMfs && externalTrxIdNorm) {
            writes.push({
              update: {
                name: makeDocName(`payment_tx_index/${paymentMethod}_${externalTrxIdNorm}`),
                fields: toFsFields({
                  txKey: `${paymentMethod}_${externalTrxIdNorm}`,
                  uid: authUser.uid,
                  method: paymentMethod,
                  requestId: purchaseId,
                  createdAtMs: now,
                }),
              },
            });
          }
          if (!requiresManualApproval && issuedCard) {
            writes.push(
              {
                update: {
                  name: makeDocName(`nexus_bank_accounts/${authUser.uid}`),
                  fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_catalog/${catalogId}`),
                  fields: toFsFields(updatedCatalog as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_cards/${issuedCard.cardId}`),
                  fields: toFsFields(issuedCard as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_transactions/${txId}`),
                  fields: toFsFields(tx as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
                  fields: toFsFields(notif as unknown as Record<string, unknown>),
                },
              }
            );
          }
          await commitFsWrites(writes, idToken).catch(() => false);
        }

        const payload = {
          ok: true,
          account: updatedAccount,
          catalogCard: updatedCatalog,
          purchase,
          card: issuedCard,
          transaction: tx,
          notification: notif,
        };
        recordIdempotency(store, body.idempotencyKey, authUser.uid, 'purchase-card', payload);
        saveBankStore(store);

        return payload;
      });

      const pPurchase = result.purchase as NexusBankPurchase | undefined;
      const pCard = result.card as NexusBankCard | null | undefined;
      const pNotif = result.notification as NexusBankNotification | undefined;
      if (pPurchase) {
        const awaitingApproval = pPurchase.approvalStatus === 'pending';
        void dispatchGlobalNotificationEvent({
          targetUid: authUser.uid,
          category: awaitingApproval ? 'payments' : 'bank_card',
          eventType: awaitingApproval ? 'payment_submitted' : 'card_issued',
          title: pNotif?.title || (awaitingApproval ? 'Card Payment Pending Verification' : `${pPurchase.cardTitle} Issued`),
          message: pNotif?.message || `${pPurchase.cardTitle} (${pPurchase.durationDays} days)`,
          priority: awaitingApproval ? 'normal' : 'high',
          destination: {
            kind: awaitingApproval ? 'payment_details' : 'bank_card',
            targetId: pCard?.cardId || pPurchase.purchaseId,
          },
          dedupeKey: `bank_pur_${pPurchase.purchaseId}`,
          idToken,
        }).catch(() => {});
      }

      res.json(result);
    } catch (err) {
      const errObj = err as Error & { statusCode?: number; code?: string };
      res.status(errObj.statusCode || 400).json({
        ok: false,
        ...(errObj.code ? { code: errObj.code } : {}),
        error: errObj.message || 'Unable to complete card purchase.',
      });
    }
  });

  // ===== USER: RENEW OR EXTEND OWNED BANK CARD =====
  app.post('/api/bank/cards/:cardId/renew', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const cardId = String(req.params.cardId || '').trim();
      const body = (req.body || {}) as {
        paymentMethod?: NexusBankPaymentMethod;
        durationType?: NexusCardDurationType;
        durationDays?: number;
        senderNumber?: string;
        transactionId?: string;
        channelType?: string;
        paymentProofUrl?: string;
        note?: string;
        idempotencyKey?: string;
      };

      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        await hydratePublicBankFromFs(store, idToken);
        await hydrateUserBankDocsFromFs(store, authUser.uid, idToken);

        const cached = checkIdempotency(store, body.idempotencyKey, authUser.uid, `renew-card:${cardId}`);
        if (cached) return cached;

        if (!store.config.enabled) {
          throw new Error(store.config.maintenanceMessage || 'NEXUS BANK is currently disabled by Admin.');
        }

        const card = store.cards[cardId];
        if (!card || card.uid !== authUser.uid) {
          throw new Error('Card not found on your account.');
        }
        if (card.status === 'revoked' || card.status === 'suspended') {
          throw new Error(`This card is ${card.status} and cannot be renewed.`);
        }

        const account = await syncUserProfileAndXp(
          store,
          authUser.uid,
          authUser.email?.split('@')[0] || 'Nexus User',
          authUser.email || '',
          idToken
        );
        if (account.status !== 'active') {
          throw new Error(`Your NEXUS BANK account is ${account.status}.`);
        }

        const catalogCard: NexusBankCatalogCard = store.catalog[card.catalogId] || {
          catalogId: card.catalogId,
          title: card.title,
          category: card.category,
          subtitle: `${card.category.toUpperCase()} EDITION`,
          description: '',
          priceCredits: card.category === 'black' ? 250 : card.category === 'gold' ? 120 : 60,
          xpPrice: card.category === 'black' ? 2500 : card.category === 'gold' ? 1200 : 600,
          discountPercent: 0,
          stockTotal: 1,
          stockRemaining: 1,
          soldCount: 0,
          maxPerUser: 1,
          published: true,
          available: true,
          benefits: card.benefits,
          badgeText: '',
          cardStylePreset: card.category,
          defaultDurationType: store.config.defaultCardDurationType,
          defaultDurationDays: store.config.defaultCardDurationDays,
          createdAtMs: card.issuedAtMs,
          updatedAtMs: card.updatedAtMs,
        };

        const dur = resolveDurationDays(
          body.durationType || card.durationType || store.config.defaultCardDurationType,
          body.durationDays ?? card.durationDays ?? store.config.defaultCardDurationDays,
          store.config.defaultCardDurationDays
        );
        const pricing = calculateDurationPricing(store.config, catalogCard, dur.durationDays, true);

        const paymentMethod: NexusBankPaymentMethod =
          body.paymentMethod === 'xp' ||
          body.paymentMethod === 'bkash' ||
          body.paymentMethod === 'nagad' ||
          body.paymentMethod === 'debit_credit_card'
            ? body.paymentMethod
            : 'virtual_balance';

        if (paymentMethod === 'debit_credit_card') {
          const gw = getGatewayRuntimeStatus();
          const gwErr = new Error(
            !store.config.cardGatewayEnabled || !gw.cardConfigured
              ? 'Official Card Payment Gateway is not configured on this server.'
              : 'Card gateway checkout must be completed via the hosted session redirect.'
          ) as Error & { statusCode?: number; code?: string };
          gwErr.statusCode = 503;
          gwErr.code = 'GATEWAY_NOT_CONFIGURED';
          throw gwErr;
        }
        if (paymentMethod === 'virtual_balance' && !store.config.virtualBalancePaymentEnabled) {
          throw new Error('Virtual balance payments are currently disabled by Admin.');
        }
        if (paymentMethod === 'xp' && (!store.config.xpPaymentEnabled || !store.config.xpSpendingEnabled)) {
          throw new Error('XP card payments are currently disabled by Admin.');
        }

        const finalCredits = paymentMethod === 'virtual_balance' ? pricing.finalCredits : 0;
        const finalXp = paymentMethod === 'xp' ? pricing.finalXp : 0;
        const finalBdt = paymentMethod === 'bkash' || paymentMethod === 'nagad' ? pricing.finalBdt : 0;

        let senderNumber = '';
        let externalTrxIdNorm = '';
        let channelType = '';
        let paymentProofUrl = '';
        const isManualMfs = paymentMethod === 'bkash' || paymentMethod === 'nagad';

        if (isManualMfs) {
          const chCfg = paymentMethod === 'bkash' ? store.config.bkash : store.config.nagad;
          const label = paymentMethod === 'bkash' ? 'bKash' : 'Nagad';
          if (!chCfg.enabled || !chCfg.accountNumber) {
            throw new Error(`${label} receiving account is not configured.`);
          }
          senderNumber = normalizeBdPhone(body.senderNumber);
          if (!senderNumber) {
            throw new Error(`Enter a valid Bangladesh ${label} mobile number (e.g., 017XXXXXXXX).`);
          }
          externalTrxIdNorm = normalizeExternalTrxId(body.transactionId);
          if (!externalTrxIdNorm) {
            throw new Error('Transaction ID must be 4-48 letters/numbers.');
          }
          const dupKey = `${paymentMethod}_${externalTrxIdNorm}`;
          if (store.usedExternalTrxIds[dupKey] || (await checkExternalTrxKeyClaimedInFs(dupKey, idToken))) {
            const dupErr = new Error(
              'This Transaction ID has already been submitted. Duplicate transaction IDs cannot be reused.'
            ) as Error & { statusCode?: number; code?: string };
            dupErr.statusCode = 409;
            dupErr.code = 'DUPLICATE_TRANSACTION_ID';
            throw dupErr;
          }
          channelType = String(body.channelType || chCfg.accountType || 'Personal').slice(0, 24);
          paymentProofUrl = sanitizeProofUrl(body.paymentProofUrl);
        } else if (paymentMethod === 'virtual_balance') {
          if (account.balance < finalCredits) {
            throw new Error(
              `Insufficient balance. Required: ${finalCredits} ${store.config.currencyCode}, Available: ${account.balance} ${store.config.currencyCode}.`
            );
          }
        } else if (paymentMethod === 'xp') {
          if (account.xpAvailable < finalXp) {
            throw new Error(
              `Insufficient XP. Required: ${finalXp.toLocaleString()} XP, Available: ${account.xpAvailable.toLocaleString()} XP.`
            );
          }
        }

        const now = Date.now();
        const prevBal = account.balance;
        const nextBal =
          paymentMethod === 'virtual_balance' ? roundCredits(prevBal - finalCredits) : prevBal;

        const updatedAccount = recomputeXpAvailable({
          ...account,
          balance: nextBal,
          totalDebited:
            paymentMethod === 'virtual_balance'
              ? roundCredits(account.totalDebited + finalCredits)
              : account.totalDebited,
          xpSpentTotal: paymentMethod === 'xp' ? account.xpSpentTotal + finalXp : account.xpSpentTotal,
          updatedAtMs: now,
        });

        const requiresManualApproval = isManualMfs;
        const purchaseId = genId('pur');
        const txId = genId('tx');

        if (isManualMfs && externalTrxIdNorm) {
          store.usedExternalTrxIds[`${paymentMethod}_${externalTrxIdNorm}`] = {
            purchaseId,
            uid: authUser.uid,
            method: paymentMethod,
            createdAtMs: now,
          };
        }

        let updatedCard: NexusBankCard = card;
        if (!requiresManualApproval) {
          const baseAnchor = Math.max(now, card.expiresAtMs || 0);
          const nextExpiresAtMs = baseAnchor + dur.durationDays * 86_400_000;
          updatedCard = {
            ...card,
            status: 'active',
            durationType: dur.durationType,
            durationDays: dur.durationDays,
            expiresAtMs: nextExpiresAtMs,
            expiryDate: formatExpiryMmYy(nextExpiresAtMs),
            lastRenewedAtMs: now,
            renewCount: (card.renewCount || 0) + 1,
            updatedAtMs: now,
          };
          store.cards[cardId] = updatedCard;
        }

        const purchase: NexusBankPurchase = {
          purchaseId,
          uid: authUser.uid,
          userName: updatedAccount.displayName,
          userEmail: updatedAccount.email,
          catalogId: card.catalogId,
          cardTitle: card.title,
          category: card.category,
          purchaseKind: 'renewal',
          renewTargetCardId: cardId,
          durationType: dur.durationType,
          durationDays: dur.durationDays,
          priceCredits: finalCredits,
          ...(finalBdt > 0 ? { amountBdt: finalBdt } : {}),
          xpPaid: finalXp,
          paymentMethod,
          ...(channelType ? { channelType } : {}),
          ...(senderNumber ? { senderNumber } : {}),
          ...(externalTrxIdNorm ? { externalTrxId: externalTrxIdNorm, externalTrxIdNorm } : {}),
          ...(paymentProofUrl ? { paymentProofUrl } : {}),
          ...(typeof body.note === 'string' && body.note.trim() ? { note: body.note.trim().slice(0, 240) } : {}),
          approvalStatus: requiresManualApproval ? 'pending' : 'approved',
          transactionStatus: requiresManualApproval ? 'pending' : 'completed',
          transactionId: txId,
          issuedCardId: cardId,
          createdAtMs: now,
          updatedAtMs: now,
        };

        const tx: NexusBankTransaction = {
          txId,
          uid: authUser.uid,
          userName: updatedAccount.displayName,
          type: 'card_renewal',
          amount: finalCredits > 0 ? -finalCredits : finalBdt > 0 ? -finalBdt : 0,
          xpDelta: -finalXp,
          currency: finalBdt > 0 ? 'BDT' : store.config.currencyCode,
          status: requiresManualApproval ? 'pending' : 'successful',
          description: `Renewed ${card.title} (${card.cardIdCode}) for +${dur.durationDays} days${
            isManualMfs ? ` via ${paymentMethod.toUpperCase()} [${externalTrxIdNorm}]` : ''
          }`,
          counterparty: isManualMfs ? `NEXUS ${paymentMethod.toUpperCase()} Gateway` : 'NEXUS Card Store',
          previousBalance: prevBal,
          updatedBalance: nextBal,
          referenceId: purchaseId,
          createdAtMs: now,
        };

        const notif: NexusBankNotification = {
          notifId: genId('nbn'),
          uid: authUser.uid,
          title: requiresManualApproval ? 'Card Renewal Pending Approval' : `${card.title} Renewed`,
          message: requiresManualApproval
            ? `Renewal payment for ${card.title} (+${dur.durationDays}d) submitted and awaiting Admin verification.`
            : `${card.title} (${card.cardIdCode}) is extended until ${updatedCard.expiryDate}.`,
          kind: 'card_renewed',
          read: false,
          createdAtMs: now,
        };

        store.accounts[authUser.uid] = updatedAccount;
        store.purchases[purchaseId] = purchase;
        store.transactions[txId] = tx;
        store.notifications[notif.notifId] = notif;

        if (idToken) {
          const writes: FsWrite[] = [
            {
              update: {
                name: makeDocName(`nexus_bank_purchases/${purchaseId}`),
                fields: toFsFields(purchase as unknown as Record<string, unknown>),
              },
            },
          ];
          if (isManualMfs && externalTrxIdNorm) {
            writes.push({
              update: {
                name: makeDocName(`payment_tx_index/${paymentMethod}_${externalTrxIdNorm}`),
                fields: toFsFields({
                  txKey: `${paymentMethod}_${externalTrxIdNorm}`,
                  uid: authUser.uid,
                  method: paymentMethod,
                  requestId: purchaseId,
                  createdAtMs: now,
                }),
              },
            });
          }
          if (!requiresManualApproval) {
            writes.push(
              {
                update: {
                  name: makeDocName(`nexus_bank_accounts/${authUser.uid}`),
                  fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_cards/${cardId}`),
                  fields: toFsFields(updatedCard as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_transactions/${txId}`),
                  fields: toFsFields(tx as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
                  fields: toFsFields(notif as unknown as Record<string, unknown>),
                },
              }
            );
          }
          await commitFsWrites(writes, idToken).catch(() => false);
        }

        const payload = {
          ok: true,
          account: updatedAccount,
          purchase,
          card: updatedCard,
          transaction: tx,
          notification: notif,
        };
        recordIdempotency(store, body.idempotencyKey, authUser.uid, `renew-card:${cardId}`, payload);
        saveBankStore(store);

        return payload;
      });

      const rPurchase = result.purchase as NexusBankPurchase | undefined;
      const rNotif = result.notification as NexusBankNotification | undefined;
      if (rPurchase) {
        const awaitingApproval = rPurchase.approvalStatus === 'pending';
        void dispatchGlobalNotificationEvent({
          targetUid: authUser.uid,
          category: awaitingApproval ? 'payments' : 'bank_card',
          eventType: awaitingApproval ? 'payment_submitted' : 'card_renewed',
          title: rNotif?.title || (awaitingApproval ? 'Card Renewal Pending Approval' : `${rPurchase.cardTitle} Renewed`),
          message: rNotif?.message || `${rPurchase.cardTitle} renewal (+${rPurchase.durationDays}d)`,
          priority: awaitingApproval ? 'normal' : 'high',
          destination: { kind: awaitingApproval ? 'payment_details' : 'bank_card', targetId: cardId },
          dedupeKey: `bank_ren_${rPurchase.purchaseId}`,
          idToken,
        }).catch(() => {});
      }

      res.json(result);
    } catch (err) {
      const errObj = err as Error & { statusCode?: number; code?: string };
      res.status(errObj.statusCode || 400).json({
        ok: false,
        ...(errObj.code ? { code: errObj.code } : {}),
        error: errObj.message || 'Unable to renew card.',
      });
    }
  });

  // ===== USER: CUSTOMIZE PERMITTED CARD APPEARANCE =====
  app.patch('/api/bank/cards/:cardId/appearance', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const cardId = String(req.params.cardId || '').trim();
      const body = (req.body || {}) as {
        customAccent?: string;
        showQrOnCard?: boolean;
        nicknameLabel?: string;
        isDefault?: boolean;
      };

      const result = await withBankLock(`user:${authUser.uid}`, async () => {
        const store = loadBankStore();
        await hydrateUserBankDocsFromFs(store, authUser.uid, idToken);
        const now = Date.now();
        reconcileUserCardsExpiry(store, authUser.uid, now);

        const card = store.cards[cardId];
        if (!card || card.uid !== authUser.uid) {
          throw new Error('Card not found on your account.');
        }
        if (card.status !== 'active') {
          const statusErr = new Error(
            `Cannot customize or activate a ${card.status} card. Only active cards can be modified.`
          ) as Error & { statusCode?: number };
          statusErr.statusCode = 403;
          throw statusErr;
        }

        if (body.isDefault) {
          for (const c of Object.values(store.cards)) {
            if (c.uid === authUser.uid) {
              store.cards[c.cardId] = {
                ...c,
                isDefault: c.cardId === cardId,
                updatedAtMs: c.cardId === cardId ? now : c.updatedAtMs,
              };
            }
          }
          if (store.accounts[authUser.uid]) {
            store.accounts[authUser.uid] = {
              ...store.accounts[authUser.uid],
              activeCardId: cardId,
              updatedAtMs: now,
            };
          }
        }

        const updated: NexusBankCard = {
          ...store.cards[cardId],
          customAccent:
            typeof body.customAccent === 'string' && body.customAccent.trim()
              ? body.customAccent.trim().slice(0, 32)
              : card.customAccent,
          showQrOnCard:
            typeof body.showQrOnCard === 'boolean' ? body.showQrOnCard : card.showQrOnCard,
          nicknameLabel:
            typeof body.nicknameLabel === 'string'
              ? body.nicknameLabel.trim().slice(0, 40) || card.title
              : card.nicknameLabel,
          updatedAtMs: now,
        };
        store.cards[cardId] = updated;
        saveBankStore(store);

        await commitFsWrites(
          [
            {
              update: {
                name: makeDocName(`nexus_bank_cards/${cardId}`),
                fields: toFsFields(updated as unknown as Record<string, unknown>),
              },
            },
          ],
          idToken
        ).catch(() => false);

        return { ok: true, card: updated, account: store.accounts[authUser.uid] };
      });

      res.json(result);
    } catch (err) {
      const errObj = err as Error & { statusCode?: number };
      res.status(errObj.statusCode || 400).json({
        ok: false,
        error: errObj.message || 'Unable to update card settings.',
      });
    }
  });

  // ===== USER: LOCK / UNLOCK OWN BANK CARD =====
  app.post('/api/bank/cards/:cardId/lock', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const cardId = String(req.params.cardId || '').trim();
      const body = (req.body || {}) as { locked?: boolean };

      const result = await withBankLock(`user:${authUser.uid}`, async () => {
        const store = loadBankStore();
        await hydrateUserBankDocsFromFs(store, authUser.uid, idToken);
        const now = Date.now();
        reconcileUserCardsExpiry(store, authUser.uid, now);

        const card = store.cards[cardId];
        if (!card || card.uid !== authUser.uid) {
          throw new Error('Card not found on your account.');
        }
        if (card.status === 'revoked' || card.status === 'expired' || card.status === 'pending') {
          throw new Error(`Cannot change lock state while card is ${card.status}.`);
        }

        const wantLocked =
          typeof body.locked === 'boolean' ? body.locked : card.status === 'active';

        if (!wantLocked && card.status === 'suspended' && card.lockedByUser !== true) {
          const admErr = new Error(
            'This card was suspended by an Administrator and cannot be unlocked by the cardholder.'
          ) as Error & { statusCode?: number };
          admErr.statusCode = 403;
          throw admErr;
        }

        const updatedCard: NexusBankCard = {
          ...card,
          status: wantLocked ? 'suspended' : 'active',
          lockedByUser: wantLocked,
          lockedAtMs: wantLocked ? now : card.lockedAtMs,
          updatedAtMs: now,
        };

        const notif: NexusBankNotification = {
          notifId: genId('nbn'),
          uid: authUser.uid,
          title: wantLocked ? 'Virtual Card Locked' : 'Virtual Card Unlocked',
          message: wantLocked
            ? `${card.title} (${card.cardIdCode}) has been temporarily locked for security.`
            : `${card.title} (${card.cardIdCode}) is now unlocked and active.`,
          kind: wantLocked ? 'card_suspended' : 'card_approved',
          read: false,
          referenceId: cardId,
          createdAtMs: now,
        };

        store.cards[cardId] = updatedCard;
        store.notifications[notif.notifId] = notif;
        saveBankStore(store);

        const effectiveToken = await getEffectiveFsToken(idToken);
        if (effectiveToken) {
          await commitFsWrites(
            [
              {
                update: {
                  name: makeDocName(`nexus_bank_cards/${cardId}`),
                  fields: toFsFields(updatedCard as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
                  fields: toFsFields(notif as unknown as Record<string, unknown>),
                },
              },
            ],
            effectiveToken
          ).catch(() => false);
        }

        return { ok: true, card: updatedCard, notification: notif };
      });

      void dispatchGlobalNotificationEvent({
        targetUid: authUser.uid,
        category: 'bank_card',
        eventType: 'card_lock_changed',
        title: result.notification.title,
        message: result.notification.message,
        priority: 'high',
        destination: { kind: 'bank_card', targetId: result.card.cardId },
        dedupeKey: `card_lock_${result.card.cardId}_${result.card.status}_${Math.floor(Date.now() / 15000)}`,
        idToken,
      }).catch(() => {});

      res.json(result);
    } catch (err) {
      const errObj = err as Error & { statusCode?: number };
      res.status(errObj.statusCode || 400).json({
        ok: false,
        error: errObj.message || 'Unable to update card lock state.',
      });
    }
  });

  // ===== USER: BANK SETTINGS & NOTIFICATIONS =====
  app.patch('/api/bank/settings', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        notificationsEnabled?: boolean;
        txAlertsEnabled?: boolean;
        promoAlertsEnabled?: boolean;
      };

      const account = await withBankLock(`user:${authUser.uid}`, async () => {
        const store = loadBankStore();
        const current = await syncUserProfileAndXp(
          store,
          authUser.uid,
          authUser.email?.split('@')[0] || '',
          authUser.email || '',
          idToken
        );
        const updated: NexusBankAccount = {
          ...current,
          notificationsEnabled:
            typeof body.notificationsEnabled === 'boolean'
              ? body.notificationsEnabled
              : current.notificationsEnabled,
          txAlertsEnabled:
            typeof body.txAlertsEnabled === 'boolean'
              ? body.txAlertsEnabled
              : current.txAlertsEnabled,
          promoAlertsEnabled:
            typeof body.promoAlertsEnabled === 'boolean'
              ? body.promoAlertsEnabled
              : current.promoAlertsEnabled,
          updatedAtMs: Date.now(),
        };
        store.accounts[authUser.uid] = updated;
        saveBankStore(store);
        if (idToken) {
          await commitFsWrites(
            [
              {
                update: {
                  name: makeDocName(`nexus_bank_accounts/${authUser.uid}`),
                  fields: toFsFields(updated as unknown as Record<string, unknown>),
                },
              },
            ],
            idToken
          ).catch(() => false);
        }
        return updated;
      });

      res.json({ ok: true, account });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save bank settings.',
      });
    }
  });

  app.patch('/api/bank/notifications/:notifId/read', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const notifId = String(req.params.notifId || '').trim();
      const updated = await withBankLock(`user:${authUser.uid}`, async () => {
        const store = loadBankStore();
        await hydrateUserBankDocsFromFs(store, authUser.uid, idToken);
        const notif = store.notifications[notifId];
        if (!notif || notif.uid !== authUser.uid) {
          throw new Error('Notification not found.');
        }
        const next: NexusBankNotification = {
          ...notif,
          read: true,
          readAtMs: Date.now(),
        };
        store.notifications[notifId] = next;
        saveBankStore(store);
        if (idToken) {
          await commitFsWrites(
            [
              {
                update: {
                  name: makeDocName(`nexus_bank_notifications/${notifId}`),
                  fields: toFsFields(next as unknown as Record<string, unknown>),
                },
              },
            ],
            idToken
          ).catch(() => false);
        }
        return next;
      });
      res.json({ ok: true, notification: updated });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to update notification.',
      });
    }
  });

  // ===== ADMIN: OVERVIEW =====
  app.get('/api/bank/admin/overview', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }

      const data = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        await hydratePublicBankFromFs(store, idToken);

        const [fsAccounts, fsCards, fsPurchases, fsTxs, fsLogs, fsUsers, fsGaming] = await Promise.all([
          listFsCollection('nexus_bank_accounts', idToken, 300),
          listFsCollection('nexus_bank_cards', idToken, 400),
          listFsCollection('nexus_bank_purchases', idToken, 400),
          listFsCollection('nexus_bank_transactions', idToken, 400),
          listFsCollection('nexus_bank_audit_logs', idToken, 250),
          listFsCollection('users', idToken, 300),
          listFsCollection('gaming_profiles', idToken, 300),
        ]);

        const gamingByUid = new Map<string, Record<string, unknown>>();
        for (const g of fsGaming) {
          if (typeof g.uid === 'string') gamingByUid.set(g.uid, g);
        }

        for (const row of fsAccounts) {
          const uid = String(row.uid || '');
          if (!uid) continue;
          const typed = row as unknown as NexusBankAccount;
          if (!store.accounts[uid] || (typed.updatedAtMs || 0) > (store.accounts[uid].updatedAtMs || 0)) {
            store.accounts[uid] = recomputeXpAvailable(typed);
          }
        }
        for (const row of fsCards) {
          const id = String(row.cardId || '');
          if (id && (!store.cards[id] || (Number(row.updatedAtMs) || 0) > (store.cards[id].updatedAtMs || 0))) {
            store.cards[id] = row as unknown as NexusBankCard;
          }
        }
        for (const row of fsPurchases) {
          const id = String(row.purchaseId || '');
          const typed = row as unknown as NexusBankPurchase;
          if (typed.externalTrxIdNorm && typed.paymentMethod) {
            store.usedExternalTrxIds[`${typed.paymentMethod}_${typed.externalTrxIdNorm}`] = {
              purchaseId: id,
              uid: typed.uid,
              method: typed.paymentMethod,
              createdAtMs: typed.createdAtMs,
            };
          }
          if (id && (!store.purchases[id] || (Number(row.updatedAtMs) || 0) > (store.purchases[id].updatedAtMs || 0))) {
            store.purchases[id] = typed;
          }
        }
        const now = Date.now();
        for (const accUid of Object.keys(store.accounts)) {
          reconcileUserCardsExpiry(store, accUid, now);
        }
        for (const row of fsTxs) {
          const id = String(row.txId || '');
          if (id && !store.transactions[id]) {
            store.transactions[id] = row as unknown as NexusBankTransaction;
          }
        }
        const seenLogs = new Set(store.auditLogs.map((l) => l.logId));
        for (const row of fsLogs) {
          const id = String(row.logId || '');
          if (id && !seenLogs.has(id)) {
            store.auditLogs.push(row as unknown as NexusBankAuditLog);
            seenLogs.add(id);
          }
        }

        const userDirectory = fsUsers
          .filter((u) => typeof u.uid === 'string' && u.uid)
          .map((u) => {
            const uid = String(u.uid);
            const gp = gamingByUid.get(uid);
            const acc = store.accounts[uid];
            return {
              uid,
              name: String(u.name || acc?.displayName || 'User'),
              email: String(u.email || acc?.email || ''),
              avatar: String(u.avatar || acc?.avatarUrl || ''),
              verified: Boolean(u.verified),
              balance: acc?.balance ?? 0,
              xpAvailable: acc?.xpAvailable ?? Number(gp?.xp || 0),
              level: acc?.level ?? Number(gp?.level || 1),
              accountStatus: acc?.status || 'active',
            };
          });

        saveBankStore(store);

        return {
          ok: true,
          config: withRuntimeConfigFlags(store.config),
          catalog: Object.values(store.catalog).sort((a, b) => b.createdAtMs - a.createdAtMs),
          accounts: Object.values(store.accounts).sort((a, b) => b.updatedAtMs - a.updatedAtMs),
          cards: Object.values(store.cards).sort((a, b) => b.issuedAtMs - a.issuedAtMs),
          purchases: Object.values(store.purchases).sort((a, b) => b.createdAtMs - a.createdAtMs),
          transactions: Object.values(store.transactions).sort((a, b) => b.createdAtMs - a.createdAtMs),
          auditLogs: [...store.auditLogs].sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 200),
          userDirectory,
          stats: buildAdminStats(store),
        };
      });

      res.json(data);
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to load NEXUS BANK admin overview.',
      });
    }
  });

  // ===== ADMIN: UPDATE BANK SETTINGS & RULES =====
  app.put('/api/bank/admin/config', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }

      const body = (req.body || {}) as Partial<NexusBankConfig>;
      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        const now = Date.now();
        const nextConfig = normalizeBankConfig({
          ...store.config,
          ...body,
          updatedAtMs: now,
          updatedByUid: authUser.uid,
        });
        store.config = nextConfig;

        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          action: 'bank_config_updated',
          referenceId: 'global',
          details: `Updated NEXUS BANK config (Enabled: ${nextConfig.enabled}, Tiers S/G/B: ${nextConfig.silverEnabled}/${nextConfig.goldEnabled}/${nextConfig.blackEnabled}, Rate: ${nextConfig.xpPerCredit} XP = 1 ${nextConfig.currencyCode})`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);
        saveBankStore(store);

        await commitFsWrites(
          [
            {
              update: {
                name: makeDocName('nexus_bank_config/global'),
                fields: toFsFields(nextConfig as unknown as Record<string, unknown>),
              },
            },
            {
              update: {
                name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
                fields: toFsFields(audit as unknown as Record<string, unknown>),
              },
            },
          ],
          idToken
        );

        return { ok: true, config: nextConfig, audit };
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save bank config.',
      });
    }
  });

  // ===== ADMIN: CREATE CATALOG CARD =====
  app.post('/api/bank/admin/catalog', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }

      const body = (req.body || {}) as Partial<NexusBankCatalogCard>;
      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        const now = Date.now();
        const category: NexusCardCategory =
          body.category === 'gold' || body.category === 'black' ? body.category : 'silver';
        const title = String(body.title || '').trim().slice(0, 64);
        if (title.length < 2) {
          throw new Error('Card title must be at least 2 characters.');
        }

        const stockTotal = Math.max(0, Math.min(100000, Math.round(Number(body.stockTotal ?? 100))));
        const catalogId = genId('cat');
        const durCfg = resolveDurationDays(
          body.defaultDurationType || store.config.defaultCardDurationType,
          body.defaultDurationDays ?? store.config.defaultCardDurationDays,
          store.config.defaultCardDurationDays
        );
        const card: NexusBankCatalogCard = {
          catalogId,
          title,
          category,
          subtitle: String(body.subtitle || `${category.toUpperCase()} EDITION`).trim().slice(0, 80),
          description: String(body.description || '').trim().slice(0, 400),
          priceCredits: roundCredits(Math.max(0, Number(body.priceCredits ?? 0))),
          ...(body.priceBdt !== undefined ? { priceBdt: Math.max(0, Math.round(Number(body.priceBdt))) } : {}),
          xpPrice: Math.max(0, Math.round(Number(body.xpPrice ?? 0))),
          discountPercent: Math.max(0, Math.min(90, Math.round(Number(body.discountPercent ?? 0)))),
          stockTotal,
          stockRemaining: stockTotal,
          soldCount: 0,
          maxPerUser: Math.max(1, Math.min(20, Math.round(Number(body.maxPerUser ?? 1)))),
          published: body.published !== false,
          available: body.available !== false,
          benefits: Array.isArray(body.benefits)
            ? body.benefits.map((b) => String(b).trim()).filter(Boolean).slice(0, 10)
            : store.config.categoryBenefits[category],
          badgeText: String(body.badgeText || '').trim().slice(0, 24),
          cardStylePreset: String(body.cardStylePreset || category).slice(0, 32),
          defaultDurationType: durCfg.durationType,
          defaultDurationDays: durCfg.durationDays,
          createdAtMs: now,
          updatedAtMs: now,
          createdByUid: authUser.uid,
        };

        store.catalog[catalogId] = card;
        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          action: 'catalog_card_created',
          referenceId: catalogId,
          details: `Created ${card.category.toUpperCase()} card "${card.title}" (${card.priceCredits} ${store.config.currencyCode} / ${card.xpPrice} XP, Stock: ${card.stockTotal})`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);
        saveBankStore(store);

        await commitFsWrites(
          [
            {
              update: {
                name: makeDocName(`nexus_bank_catalog/${catalogId}`),
                fields: toFsFields(card as unknown as Record<string, unknown>),
              },
            },
            {
              update: {
                name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
                fields: toFsFields(audit as unknown as Record<string, unknown>),
              },
            },
          ],
          idToken
        );

        return { ok: true, catalogCard: card, audit };
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to create catalog card.',
      });
    }
  });

  // ===== ADMIN: UPDATE CATALOG CARD =====
  app.put('/api/bank/admin/catalog/:catalogId', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }

      const catalogId = String(req.params.catalogId || '').trim();
      const body = (req.body || {}) as Partial<NexusBankCatalogCard>;
      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        const existing = store.catalog[catalogId];
        if (!existing) throw new Error('Catalog card not found.');

        const now = Date.now();
        const nextStockTotal =
          body.stockTotal !== undefined
            ? Math.max(0, Math.min(100000, Math.round(Number(body.stockTotal))))
            : existing.stockTotal;
        const nextStockRemaining =
          body.stockRemaining !== undefined
            ? Math.max(0, Math.min(nextStockTotal, Math.round(Number(body.stockRemaining))))
            : Math.max(0, nextStockTotal - existing.soldCount);

        const nextDur = resolveDurationDays(
          body.defaultDurationType || existing.defaultDurationType || store.config.defaultCardDurationType,
          body.defaultDurationDays ?? existing.defaultDurationDays ?? store.config.defaultCardDurationDays,
          store.config.defaultCardDurationDays
        );
        const updated: NexusBankCatalogCard = {
          ...existing,
          title: body.title !== undefined ? String(body.title).trim().slice(0, 64) || existing.title : existing.title,
          category:
            body.category === 'silver' || body.category === 'gold' || body.category === 'black'
              ? body.category
              : existing.category,
          subtitle:
            body.subtitle !== undefined ? String(body.subtitle).trim().slice(0, 80) : existing.subtitle,
          description:
            body.description !== undefined ? String(body.description).trim().slice(0, 400) : existing.description,
          priceCredits:
            body.priceCredits !== undefined
              ? roundCredits(Math.max(0, Number(body.priceCredits)))
              : existing.priceCredits,
          priceBdt:
            body.priceBdt !== undefined
              ? Math.max(0, Math.round(Number(body.priceBdt)))
              : existing.priceBdt,
          xpPrice:
            body.xpPrice !== undefined ? Math.max(0, Math.round(Number(body.xpPrice))) : existing.xpPrice,
          discountPercent:
            body.discountPercent !== undefined
              ? Math.max(0, Math.min(90, Math.round(Number(body.discountPercent))))
              : existing.discountPercent,
          stockTotal: nextStockTotal,
          stockRemaining: nextStockRemaining,
          maxPerUser:
            body.maxPerUser !== undefined
              ? Math.max(1, Math.min(20, Math.round(Number(body.maxPerUser))))
              : existing.maxPerUser,
          published: body.published !== undefined ? Boolean(body.published) : existing.published,
          available: body.available !== undefined ? Boolean(body.available) : existing.available,
          benefits: Array.isArray(body.benefits)
            ? body.benefits.map((b) => String(b).trim()).filter(Boolean).slice(0, 10)
            : existing.benefits,
          badgeText:
            body.badgeText !== undefined ? String(body.badgeText).trim().slice(0, 24) : existing.badgeText,
          defaultDurationType: nextDur.durationType,
          defaultDurationDays: nextDur.durationDays,
          updatedAtMs: now,
        };

        store.catalog[catalogId] = updated;
        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          action: 'catalog_card_updated',
          referenceId: catalogId,
          details: `Updated "${updated.title}" (Published: ${updated.published}, Available: ${updated.available}, Stock: ${updated.stockRemaining}/${updated.stockTotal})`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);
        saveBankStore(store);

        await commitFsWrites(
          [
            {
              update: {
                name: makeDocName(`nexus_bank_catalog/${catalogId}`),
                fields: toFsFields(updated as unknown as Record<string, unknown>),
              },
            },
            {
              update: {
                name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
                fields: toFsFields(audit as unknown as Record<string, unknown>),
              },
            },
          ],
          idToken
        );

        return { ok: true, catalogCard: updated, audit };
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to update catalog card.',
      });
    }
  });

  // ===== ADMIN: DELETE CATALOG CARD =====
  app.delete('/api/bank/admin/catalog/:catalogId', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }
      const catalogId = String(req.params.catalogId || '').trim();
      await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        const existing = store.catalog[catalogId];
        if (!existing) throw new Error('Catalog card not found.');
        delete store.catalog[catalogId];
        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          action: 'catalog_card_deleted',
          referenceId: catalogId,
          details: `Removed catalog edition "${existing.title}"`,
          createdAtMs: Date.now(),
        };
        store.auditLogs.push(audit);
        saveBankStore(store);

        await commitFsWrites(
          [
            { delete: makeDocName(`nexus_bank_catalog/${catalogId}`) },
            {
              update: {
                name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
                fields: toFsFields(audit as unknown as Record<string, unknown>),
              },
            },
          ],
          idToken
        );
      });
      res.json({ ok: true, catalogId });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to delete catalog card.',
      });
    }
  });

  // ===== ADMIN: APPROVE OR REJECT PENDING PURCHASE =====
  app.post('/api/bank/admin/purchases/:purchaseId/review', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }

      const purchaseId = String(req.params.purchaseId || '').trim();
      const body = (req.body || {}) as { decision?: 'approve' | 'reject'; rejectionReason?: string };
      if (body.decision !== 'approve' && body.decision !== 'reject') {
        res.status(400).json({ ok: false, error: 'Invalid review decision.' });
        return;
      }

      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        const purchase = store.purchases[purchaseId];
        if (!purchase) throw new Error('Purchase request not found.');
        if (purchase.approvalStatus !== 'pending') {
          throw new Error(`Purchase request is already ${purchase.approvalStatus}.`);
        }

        const now = Date.now();
        const account =
          store.accounts[purchase.uid] ||
          (await syncUserProfileAndXp(store, purchase.uid, purchase.userName, purchase.userEmail, idToken));
        const fsWrites: FsWrite[] = [];

        let issuedCard: NexusBankCard | null = null;
        let updatedAccount = account;
        let updatedPurchase: NexusBankPurchase;
        let extraTx: NexusBankTransaction | null = null;
        let notif: NexusBankNotification;

        if (body.decision === 'approve') {
          const dur = resolveDurationDays(
            purchase.durationType || store.config.defaultCardDurationType,
            purchase.durationDays ?? store.config.defaultCardDurationDays,
            store.config.defaultCardDurationDays
          );

          if (purchase.purchaseKind === 'renewal' && purchase.renewTargetCardId && store.cards[purchase.renewTargetCardId]) {
            const targetCard = store.cards[purchase.renewTargetCardId];
            const baseAnchor = Math.max(now, targetCard.expiresAtMs || 0);
            const nextExpiresAtMs = baseAnchor + dur.durationDays * 86_400_000;
            issuedCard = {
              ...targetCard,
              status: 'active',
              durationType: dur.durationType,
              durationDays: dur.durationDays,
              expiresAtMs: nextExpiresAtMs,
              expiryDate: formatExpiryMmYy(nextExpiresAtMs),
              lastRenewedAtMs: now,
              renewCount: (targetCard.renewCount || 0) + 1,
              updatedAtMs: now,
            };
            store.cards[targetCard.cardId] = issuedCard;
          } else {
            const catalogCard = store.catalog[purchase.catalogId];
            const meta = generateVirtualCardMeta(purchase.category, now, dur.durationDays, store);
            const existingActiveCards = Object.values(store.cards).filter(
              (c) => c.uid === purchase.uid && c.status === 'active'
            );
            const cardId = genId('card');
            issuedCard = {
              cardId,
              catalogId: purchase.catalogId,
              uid: purchase.uid,
              ownerName: account.displayName,
              ownerAvatar: account.avatarUrl,
              ownerVerified: account.verified,
              cardholderName: account.displayName.toUpperCase(),
              cardNumberFormatted: meta.cardNumberFormatted,
              last4: meta.last4,
              cardIdCode: meta.cardIdCode,
              expiryDate: meta.expiryDate,
              memberSince: String(account.memberSinceYear || meta.memberSince),
              category: purchase.category,
              title: purchase.cardTitle,
              status: 'active',
              benefits:
                catalogCard?.benefits?.length
                  ? catalogCard.benefits
                  : store.config.categoryBenefits[purchase.category],
              customAccent: catalogCard?.cardStylePreset || purchase.category,
              showQrOnCard: true,
              nicknameLabel: purchase.cardTitle,
              isDefault: existingActiveCards.length === 0,
              durationType: dur.durationType,
              durationDays: dur.durationDays,
              expiresAtMs: meta.expiresAtMs,
              renewCount: 0,
              issuedAtMs: now,
              updatedAtMs: now,
              issuedByUid: authUser.uid,
            };
            store.cards[cardId] = issuedCard;
            if (!updatedAccount.activeCardId) {
              updatedAccount = { ...updatedAccount, activeCardId: cardId, updatedAtMs: now };
              store.accounts[purchase.uid] = updatedAccount;
            }
          }

          if (store.transactions[purchase.transactionId]) {
            const nextTx: NexusBankTransaction = {
              ...store.transactions[purchase.transactionId],
              status: 'successful',
              description: `${purchase.cardTitle} (${purchase.category.toUpperCase()} Card · ${dur.durationDays}d) — Approved`,
            };
            store.transactions[purchase.transactionId] = nextTx;
            fsWrites.push({
              update: {
                name: makeDocName(`nexus_bank_transactions/${nextTx.txId}`),
                fields: toFsFields(nextTx as unknown as Record<string, unknown>),
              },
            });
          }

          updatedPurchase = {
            ...purchase,
            approvalStatus: 'approved',
            transactionStatus: 'completed',
            issuedCardId: issuedCard.cardId,
            reviewedByUid: authUser.uid,
            reviewedByEmail: authUser.email || 'admin',
            reviewedAtMs: now,
            updatedAtMs: now,
          };
          notif = {
            notifId: genId('nbn'),
            uid: purchase.uid,
            title: purchase.purchaseKind === 'renewal' ? 'Card Renewal Approved' : 'Bank Card Approved',
            message:
              purchase.purchaseKind === 'renewal'
                ? `Admin approved your ${purchase.cardTitle} renewal (+${dur.durationDays} days).`
                : `Admin approved your ${purchase.cardTitle} (${issuedCard.cardIdCode}).`,
            kind: purchase.purchaseKind === 'renewal' ? 'card_renewed' : 'card_approved',
            read: false,
            createdAtMs: now,
          };
          fsWrites.push({
            update: {
              name: makeDocName(`nexus_bank_cards/${issuedCard.cardId}`),
              fields: toFsFields(issuedCard as unknown as Record<string, unknown>),
            },
          });
        } else {
          // Reject & Refund (only refund wallet credits/XP if deducted)
          const reason = String(body.rejectionReason || 'Declined by Administrator').trim().slice(0, 240);
          const prevBal = account.balance;
          const refundedCredits = purchase.paymentMethod === 'virtual_balance' ? purchase.priceCredits : 0;
          const refundedXp = purchase.paymentMethod === 'xp' ? purchase.xpPaid : 0;
          const nextBal = roundCredits(prevBal + refundedCredits);

          updatedAccount = recomputeXpAvailable({
            ...account,
            balance: nextBal,
            totalDebited: Math.max(0, roundCredits(account.totalDebited - refundedCredits)),
            xpSpentTotal: Math.max(0, account.xpSpentTotal - refundedXp),
            updatedAtMs: now,
          });
          store.accounts[purchase.uid] = updatedAccount;

          if (purchase.purchaseKind !== 'renewal' && store.catalog[purchase.catalogId]) {
            const c = store.catalog[purchase.catalogId];
            store.catalog[purchase.catalogId] = {
              ...c,
              stockRemaining: c.stockRemaining + 1,
              soldCount: Math.max(0, c.soldCount - 1),
              updatedAtMs: now,
            };
            fsWrites.push({
              update: {
                name: makeDocName(`nexus_bank_catalog/${c.catalogId}`),
                fields: toFsFields(store.catalog[purchase.catalogId] as unknown as Record<string, unknown>),
              },
            });
          }

          if (store.transactions[purchase.transactionId]) {
            store.transactions[purchase.transactionId] = {
              ...store.transactions[purchase.transactionId],
              status: 'failed',
            };
            fsWrites.push({
              update: {
                name: makeDocName(`nexus_bank_transactions/${purchase.transactionId}`),
                fields: toFsFields(store.transactions[purchase.transactionId] as unknown as Record<string, unknown>),
              },
            });
          }

          if (refundedCredits > 0 || refundedXp > 0) {
            extraTx = {
              txId: genId('tx'),
              uid: purchase.uid,
              userName: updatedAccount.displayName,
              type: 'refund',
              amount: refundedCredits,
              xpDelta: refundedXp,
              currency: store.config.currencyCode,
              status: 'successful',
              description: `Refund for rejected ${purchase.cardTitle}: ${reason}`,
              counterparty: 'NEXUS BANK Refund Desk',
              previousBalance: prevBal,
              updatedBalance: nextBal,
              referenceId: purchaseId,
              createdAtMs: now,
            };
            store.transactions[extraTx.txId] = extraTx;
            fsWrites.push({
              update: {
                name: makeDocName(`nexus_bank_transactions/${extraTx.txId}`),
                fields: toFsFields(extraTx as unknown as Record<string, unknown>),
              },
            });
          }

          updatedPurchase = {
            ...purchase,
            approvalStatus: 'rejected',
            transactionStatus: refundedCredits > 0 || refundedXp > 0 ? 'refunded' : 'failed',
            rejectionReason: reason,
            reviewedByUid: authUser.uid,
            reviewedByEmail: authUser.email || 'admin',
            reviewedAtMs: now,
            updatedAtMs: now,
          };
          notif = {
            notifId: genId('nbn'),
            uid: purchase.uid,
            title: 'Card Request Declined',
            message: `${purchase.cardTitle} request was declined (${reason}).`,
            kind: 'card_rejected',
            read: false,
            createdAtMs: now,
          };
        }

        store.purchases[purchaseId] = updatedPurchase;
        store.notifications[notif.notifId] = notif;

        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          action: body.decision === 'approve' ? 'purchase_approved' : 'purchase_rejected',
          targetUid: purchase.uid,
          referenceId: purchaseId,
          details: `${body.decision === 'approve' ? 'Approved' : 'Rejected'} "${purchase.cardTitle}" for ${purchase.userName}`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);
        saveBankStore(store);

        fsWrites.push(
          {
            update: {
              name: makeDocName(`nexus_bank_accounts/${purchase.uid}`),
              fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_purchases/${purchaseId}`),
              fields: toFsFields(updatedPurchase as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
              fields: toFsFields(notif as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
              fields: toFsFields(audit as unknown as Record<string, unknown>),
            },
          }
        );

        await commitFsWrites(fsWrites, idToken);

        return {
          ok: true,
          purchase: updatedPurchase,
          card: issuedCard,
          account: updatedAccount,
          refundTransaction: extraTx,
          audit,
          notif,
        };
      });

      const approved = body.decision === 'approve';
      void dispatchGlobalNotificationEvent({
        targetUid: result.purchase.uid,
        category: approved ? 'bank_card' : 'payments',
        eventType: approved
          ? result.purchase.purchaseKind === 'renewal'
            ? 'card_renewed'
            : 'card_issued'
          : 'payment_rejected',
        title: result.notif.title,
        message: result.notif.message,
        priority: 'high',
        actorUid: authUser.uid,
        destination: {
          kind: approved ? 'bank_card' : 'payment_details',
          targetId: result.card?.cardId || result.purchase.purchaseId,
        },
        dedupeKey: `bank_rev_${result.purchase.purchaseId}_${body.decision}`,
        idToken,
      }).catch(() => {});

      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to review purchase request.',
      });
    }
  });

  // ===== ADMIN: REFUND COMPLETED PURCHASE =====
  app.post('/api/bank/admin/purchases/:purchaseId/refund', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }

      const purchaseId = String(req.params.purchaseId || '').trim();
      const body = (req.body || {}) as { reason?: string };
      const reason = String(body.reason || 'Administrator refund processed').trim().slice(0, 240);

      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        const purchase = store.purchases[purchaseId];
        if (!purchase) throw new Error('Purchase record not found.');
        if (purchase.transactionStatus === 'refunded') {
          throw new Error('This purchase has already been refunded.');
        }

        const now = Date.now();
        const account =
          store.accounts[purchase.uid] ||
          (await syncUserProfileAndXp(store, purchase.uid, purchase.userName, purchase.userEmail, idToken));
        const prevBal = account.balance;
        const creditRefund = purchase.paymentMethod === 'virtual_balance' ? purchase.priceCredits : 0;
        const xpRefund = purchase.paymentMethod === 'xp' ? purchase.xpPaid : 0;
        const nextBal = roundCredits(prevBal + creditRefund);

        const updatedAccount = recomputeXpAvailable({
          ...account,
          balance: nextBal,
          totalDebited: Math.max(0, roundCredits(account.totalDebited - creditRefund)),
          xpSpentTotal: Math.max(0, account.xpSpentTotal - xpRefund),
          updatedAtMs: now,
        });
        store.accounts[purchase.uid] = updatedAccount;

        const fsWrites: FsWrite[] = [
          {
            update: {
              name: makeDocName(`nexus_bank_accounts/${purchase.uid}`),
              fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
            },
          },
        ];

        let updatedCard: NexusBankCard | null = null;
        if (purchase.purchaseKind !== 'renewal' && purchase.issuedCardId && store.cards[purchase.issuedCardId]) {
          updatedCard = {
            ...store.cards[purchase.issuedCardId],
            status: 'revoked',
            updatedAtMs: now,
          };
          store.cards[updatedCard.cardId] = updatedCard;
          fsWrites.push({
            update: {
              name: makeDocName(`nexus_bank_cards/${updatedCard.cardId}`),
              fields: toFsFields(updatedCard as unknown as Record<string, unknown>),
            },
          });
        }

        if (purchase.purchaseKind !== 'renewal' && store.catalog[purchase.catalogId]) {
          const cat = store.catalog[purchase.catalogId];
          store.catalog[cat.catalogId] = {
            ...cat,
            stockRemaining: cat.stockRemaining + 1,
            soldCount: Math.max(0, cat.soldCount - 1),
            updatedAtMs: now,
          };
          fsWrites.push({
            update: {
              name: makeDocName(`nexus_bank_catalog/${cat.catalogId}`),
              fields: toFsFields(store.catalog[cat.catalogId] as unknown as Record<string, unknown>),
            },
          });
        }

        const updatedPurchase: NexusBankPurchase = {
          ...purchase,
          transactionStatus: 'refunded',
          refundedAtMs: now,
          refundedByUid: authUser.uid,
          refundReason: reason,
          updatedAtMs: now,
        };
        store.purchases[purchaseId] = updatedPurchase;

        const refundTx: NexusBankTransaction = {
          txId: genId('tx'),
          uid: purchase.uid,
          userName: updatedAccount.displayName,
          type: 'refund',
          amount: creditRefund,
          xpDelta: xpRefund,
          currency: store.config.currencyCode,
          status: 'successful',
          description: `Refund for ${purchase.cardTitle} (${reason})`,
          counterparty: `Admin (${authUser.email || 'Admin'})`,
          previousBalance: prevBal,
          updatedBalance: nextBal,
          referenceId: purchaseId,
          createdAtMs: now,
        };
        store.transactions[refundTx.txId] = refundTx;

        const notif: NexusBankNotification = {
          notifId: genId('nbn'),
          uid: purchase.uid,
          title: 'Card Purchase Refunded',
          message: `Your purchase of ${purchase.cardTitle} was refunded (${reason}).`,
          kind: 'refund',
          read: false,
          createdAtMs: now,
        };
        store.notifications[notif.notifId] = notif;

        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          action: 'purchase_refunded',
          targetUid: purchase.uid,
          referenceId: purchaseId,
          details: `Refunded "${purchase.cardTitle}" (${purchase.paymentMethod}) — ${reason}`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);
        saveBankStore(store);

        fsWrites.push(
          {
            update: {
              name: makeDocName(`nexus_bank_purchases/${purchaseId}`),
              fields: toFsFields(updatedPurchase as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_transactions/${refundTx.txId}`),
              fields: toFsFields(refundTx as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
              fields: toFsFields(notif as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
              fields: toFsFields(audit as unknown as Record<string, unknown>),
            },
          }
        );

        await commitFsWrites(fsWrites, idToken);

        return { ok: true, purchase: updatedPurchase, card: updatedCard, account: updatedAccount, refundTransaction: refundTx, audit, notif };
      });

      void dispatchGlobalNotificationEvent({
        targetUid: result.purchase.uid,
        category: 'payments',
        eventType: 'payment_refunded',
        title: result.notif.title,
        message: result.notif.message,
        priority: 'high',
        actorUid: authUser.uid,
        destination: { kind: 'payment_details', targetId: result.purchase.purchaseId },
        dedupeKey: `bank_refund_${result.purchase.purchaseId}`,
        idToken,
      }).catch(() => {});

      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to refund purchase.',
      });
    }
  });

  // ===== ADMIN: DIRECTLY ASSIGN CARD TO USER =====
  app.post('/api/bank/admin/cards/assign', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }

      const body = (req.body || {}) as {
        targetUid?: string;
        category?: NexusCardCategory;
        catalogId?: string;
        title?: string;
        durationType?: NexusCardDurationType;
        durationDays?: number;
        note?: string;
      };
      const targetUid = String(body.targetUid || '').trim();
      if (!targetUid) {
        res.status(400).json({ ok: false, error: 'Target user UID is required.' });
        return;
      }

      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        const account = await syncUserProfileAndXp(store, targetUid, 'Nexus User', '', idToken);
        const now = Date.now();
        const catalogCard = body.catalogId ? store.catalog[body.catalogId] : undefined;
        const category: NexusCardCategory =
          catalogCard?.category ||
          (body.category === 'gold' || body.category === 'black' ? body.category : 'silver');
        const title =
          String(body.title || catalogCard?.title || `NEXUS ${category.toUpperCase()} CARD`).slice(0, 64);

        const dur = resolveDurationDays(
          body.durationType || catalogCard?.defaultDurationType || store.config.defaultCardDurationType,
          body.durationDays ?? catalogCard?.defaultDurationDays ?? store.config.defaultCardDurationDays,
          store.config.defaultCardDurationDays
        );
        const meta = generateVirtualCardMeta(category, now, dur.durationDays, store);
        const existingActive = Object.values(store.cards).filter(
          (c) => c.uid === targetUid && c.status === 'active'
        );
        const cardId = genId('card');
        const card: NexusBankCard = {
          cardId,
          catalogId: catalogCard?.catalogId || `admin_${category}`,
          uid: targetUid,
          ownerName: account.displayName,
          ownerAvatar: account.avatarUrl,
          ownerVerified: account.verified,
          cardholderName: account.displayName.toUpperCase(),
          cardNumberFormatted: meta.cardNumberFormatted,
          last4: meta.last4,
          cardIdCode: meta.cardIdCode,
          expiryDate: meta.expiryDate,
          memberSince: String(account.memberSinceYear || meta.memberSince),
          category,
          title,
          status: 'active',
          benefits:
            catalogCard?.benefits?.length
              ? catalogCard.benefits
              : store.config.categoryBenefits[category],
          customAccent: catalogCard?.cardStylePreset || category,
          showQrOnCard: true,
          nicknameLabel: title,
          isDefault: existingActive.length === 0,
          durationType: dur.durationType,
          durationDays: dur.durationDays,
          expiresAtMs: meta.expiresAtMs,
          renewCount: 0,
          issuedAtMs: now,
          updatedAtMs: now,
          issuedByUid: authUser.uid,
        };
        store.cards[cardId] = card;

        let updatedAccount = account;
        if (!updatedAccount.activeCardId) {
          updatedAccount = { ...updatedAccount, activeCardId: cardId, updatedAtMs: now };
        }
        store.accounts[targetUid] = updatedAccount;

        const notif: NexusBankNotification = {
          notifId: genId('nbn'),
          uid: targetUid,
          title: `Official ${category.toUpperCase()} Card Assigned`,
          message: `An Administrator assigned "${title}" (${card.cardIdCode}, ${dur.durationDays}d) to your NEXUS BANK account.${
            body.note ? ` Note: ${String(body.note).slice(0, 120)}` : ''
          }`,
          kind: 'card_assigned',
          read: false,
          createdAtMs: now,
        };
        store.notifications[notif.notifId] = notif;

        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          action: 'card_assigned',
          targetUid,
          referenceId: cardId,
          details: `Assigned ${category.toUpperCase()} card "${title}" (${card.cardIdCode}, ${dur.durationDays}d) to ${account.displayName}`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);
        saveBankStore(store);

        await commitFsWrites(
          [
            {
              update: {
                name: makeDocName(`nexus_bank_accounts/${targetUid}`),
                fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
              },
            },
            {
              update: {
                name: makeDocName(`nexus_bank_cards/${cardId}`),
                fields: toFsFields(card as unknown as Record<string, unknown>),
              },
            },
            {
              update: {
                name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
                fields: toFsFields(notif as unknown as Record<string, unknown>),
              },
            },
            {
              update: {
                name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
                fields: toFsFields(audit as unknown as Record<string, unknown>),
              },
            },
          ],
          idToken
        );

        return { ok: true, card, account: updatedAccount, audit, notif };
      });

      void dispatchGlobalNotificationEvent({
        targetUid,
        category: 'bank_card',
        eventType: 'card_issued',
        title: result.notif.title,
        message: result.notif.message,
        priority: 'high',
        actorUid: authUser.uid,
        destination: { kind: 'bank_card', targetId: result.card.cardId },
        dedupeKey: `card_assign_${result.card.cardId}`,
        idToken,
      }).catch(() => {});

      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to assign card.',
      });
    }
  });

  // ===== ADMIN: RENEW OR EXTEND USER CARD VALIDITY =====
  app.post('/api/bank/admin/cards/:cardId/renew', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }

      const cardId = String(req.params.cardId || '').trim();
      const body = (req.body || {}) as {
        durationType?: NexusCardDurationType;
        durationDays?: number;
        reason?: string;
      };

      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        const card = store.cards[cardId];
        if (!card) throw new Error('Card not found.');

        const now = Date.now();
        const dur = resolveDurationDays(
          body.durationType || 'custom',
          body.durationDays ?? store.config.defaultCardDurationDays,
          store.config.defaultCardDurationDays
        );
        const baseAnchor = Math.max(now, card.expiresAtMs || 0);
        const nextExpiresAtMs = baseAnchor + dur.durationDays * 86_400_000;
        const updated: NexusBankCard = {
          ...card,
          status: 'active',
          durationType: dur.durationType,
          durationDays: dur.durationDays,
          expiresAtMs: nextExpiresAtMs,
          expiryDate: formatExpiryMmYy(nextExpiresAtMs),
          lastRenewedAtMs: now,
          renewCount: (card.renewCount || 0) + 1,
          updatedAtMs: now,
        };
        store.cards[cardId] = updated;

        const notif: NexusBankNotification = {
          notifId: genId('nbn'),
          uid: card.uid,
          title: 'Card Extended by Admin',
          message: `An Administrator extended ${card.title} (${card.cardIdCode}) by +${dur.durationDays} days (valid until ${updated.expiryDate}).`,
          kind: 'card_renewed',
          read: false,
          createdAtMs: now,
        };
        store.notifications[notif.notifId] = notif;

        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          action: 'card_renewed_admin',
          targetUid: card.uid,
          referenceId: cardId,
          details: `Extended ${card.cardIdCode} by +${dur.durationDays} days${body.reason ? ` (${String(body.reason).slice(0, 120)})` : ''}`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);
        saveBankStore(store);

        await commitFsWrites(
          [
            {
              update: {
                name: makeDocName(`nexus_bank_cards/${cardId}`),
                fields: toFsFields(updated as unknown as Record<string, unknown>),
              },
            },
            {
              update: {
                name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
                fields: toFsFields(notif as unknown as Record<string, unknown>),
              },
            },
            {
              update: {
                name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
                fields: toFsFields(audit as unknown as Record<string, unknown>),
              },
            },
          ],
          idToken
        );

        return { ok: true, card: updated, audit, notif };
      });

      void dispatchGlobalNotificationEvent({
        targetUid: result.card.uid,
        category: 'bank_card',
        eventType: 'card_renewed',
        title: result.notif.title,
        message: result.notif.message,
        priority: 'high',
        actorUid: authUser.uid,
        destination: { kind: 'bank_card', targetId: result.card.cardId },
        dedupeKey: `card_adm_ren_${result.card.cardId}_${result.card.renewCount || 0}`,
        idToken,
      }).catch(() => {});

      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to renew card.',
      });
    }
  });

  // ===== ADMIN: UPDATE ISSUED CARD STATUS (ACTIVE / SUSPENDED / REVOKED / EXPIRED) =====
  app.post('/api/bank/admin/cards/:cardId/status', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }

      const cardId = String(req.params.cardId || '').trim();
      const body = (req.body || {}) as { status?: NexusBankCardStatus; reason?: string };
      if (!body.status || !['active', 'suspended', 'revoked', 'expired'].includes(body.status)) {
        res.status(400).json({ ok: false, error: 'Status must be active, suspended, revoked, or expired.' });
        return;
      }

      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        const card = store.cards[cardId];
        if (!card) throw new Error('Card not found.');

        const now = Date.now();
        const prevStatus = card.status;
        const updated: NexusBankCard = {
          ...card,
          status: body.status!,
          updatedAtMs: now,
        };
        store.cards[cardId] = updated;

        const notif: NexusBankNotification = {
          notifId: genId('nbn'),
          uid: card.uid,
          title:
            body.status === 'active'
              ? 'Card Reactivated'
              : body.status === 'suspended'
                ? 'Card Suspended'
                : body.status === 'expired'
                  ? 'Card Marked Expired'
                  : 'Card Revoked',
          message: `Your ${card.title} (${card.cardIdCode}) status is now ${body.status?.toUpperCase()}.${
            body.reason ? ` Reason: ${String(body.reason).slice(0, 120)}` : ''
          }`,
          kind: body.status === 'active' ? 'card_approved' : body.status === 'expired' ? 'card_expired' : 'card_suspended',
          read: false,
          createdAtMs: now,
        };
        store.notifications[notif.notifId] = notif;

        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          action: 'card_status_updated',
          targetUid: card.uid,
          referenceId: cardId,
          beforeValue: prevStatus,
          afterValue: body.status,
          details: `Changed ${card.cardIdCode} status from ${prevStatus} to ${body.status}`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);
        saveBankStore(store);

        await commitFsWrites(
          [
            {
              update: {
                name: makeDocName(`nexus_bank_cards/${cardId}`),
                fields: toFsFields(updated as unknown as Record<string, unknown>),
              },
            },
            {
              update: {
                name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
                fields: toFsFields(notif as unknown as Record<string, unknown>),
              },
            },
            {
              update: {
                name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
                fields: toFsFields(audit as unknown as Record<string, unknown>),
              },
            },
          ],
          idToken
        );

        return { ok: true, card: updated, audit, notif };
      });

      void dispatchGlobalNotificationEvent({
        targetUid: result.card.uid,
        category: 'bank_card',
        eventType: 'card_status_changed',
        title: result.notif.title,
        message: result.notif.message,
        priority: body.status === 'active' ? 'high' : 'urgent',
        actorUid: authUser.uid,
        destination: { kind: 'bank_card', targetId: result.card.cardId },
        dedupeKey: `card_stat_${result.card.cardId}_${body.status}_${Math.floor(Date.now() / 10000)}`,
        idToken,
      }).catch(() => {});

      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to update card status.',
      });
    }
  });

  // ===== USER (OWNER-ONLY): SECURELY REVEAL 16-DIGIT VIRTUAL CARD NUMBER =====
  app.post('/api/bank/cards/:cardId/reveal-number', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const cardId = String(req.params.cardId || '').trim();
      if (!cardId) {
        res.status(400).json({ ok: false, error: 'Card ID is required.' });
        return;
      }

      const outcome = await withBankLock(`reveal:${cardId}`, async () => {
        const store = loadBankStore();
        await hydrateUserBankDocsFromFs(store, authUser.uid, idToken);
        const card = store.cards[cardId];
        if (!card) {
          return { status: 404, body: { ok: false, error: 'Card not found.' } };
        }
        // Strictly owner-only: never expose another user's virtual card number
        if (card.uid !== authUser.uid) {
          return { status: 403, body: { ok: false, error: 'Only the authenticated card owner can reveal this card number.' } };
        }
        const mutated = ensureCardsHaveUnique16DigitNumbers(store);
        const fresh = store.cards[cardId] || card;
        if (mutated.length > 0) {
          saveBankStore(store);
        }
        const formatted = formatCard16(normalizeCardDigits(fresh.cardNumberFormatted));
        const last4 = formatted.slice(-4);
        return {
          status: 200,
          body: {
            ok: true,
            cardId: fresh.cardId,
            cardIdCode: fresh.cardIdCode,
            cardNumberFormatted: formatted,
            last4,
            notice: 'Internal NEXUS in-app virtual card number (not a Visa/Mastercard or real bank account).',
          },
        };
      });

      res.status(outcome.status).json(outcome.body);
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required to reveal card number.',
      });
    }
  });

  // ===== ADMIN: REPLACE ISSUED CARD NUMBER (GENERATE NEW UNIQUE 16-DIGIT NUMBER) =====
  app.post('/api/bank/admin/cards/:cardId/replace', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }

      const cardId = String(req.params.cardId || '').trim();
      const body = (req.body || {}) as { reason?: string; durationDays?: number; reactivate?: boolean };

      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        const card = store.cards[cardId];
        if (!card) throw new Error('Card not found.');

        const now = Date.now();
        const prevFormatted = card.cardNumberFormatted;
        const prevDigits = normalizeCardDigits(prevFormatted);
        const registry = ensureUniqueCardNumberRegistry(store);
        if (prevDigits.length === 16) {
          registry[prevDigits] = `retired:${cardId}`;
        }

        const nextNum = generateUniqueCardNumber(card.category || 'silver', store, cardId);
        const prevList = Array.isArray(card.previousCardNumbers) ? [...card.previousCardNumbers] : [];
        if (prevFormatted && !prevList.includes(prevFormatted)) {
          prevList.push(prevFormatted);
        }

        let expiresAtMs = card.expiresAtMs;
        let expiryDate = card.expiryDate;
        if (typeof body.durationDays === 'number' && Number.isFinite(body.durationDays) && body.durationDays > 0) {
          const safeDays = Math.max(1, Math.min(1825, Math.round(body.durationDays)));
          expiresAtMs = now + safeDays * 86_400_000;
          expiryDate = formatExpiryMmYy(expiresAtMs);
        }

        const updated: NexusBankCard = {
          ...card,
          cardNumberFormatted: nextNum.cardNumberFormatted,
          last4: nextNum.last4,
          previousCardNumbers: prevList.slice(-10),
          replacedAtMs: now,
          replacedByUid: authUser.uid,
          expiresAtMs,
          expiryDate,
          status: body.reactivate === false ? card.status : 'active',
          lockedByUser: body.reactivate === false ? card.lockedByUser : false,
          updatedAtMs: now,
        };
        store.cards[cardId] = updated;

        const reasonText = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 140) : 'Admin card replacement';
        const notif: NexusBankNotification = {
          notifId: genId('nbn'),
          uid: card.uid,
          title: 'Virtual Card Number Replaced',
          message: `Your ${card.title} (${card.cardIdCode}) has been issued a new unique 16-digit virtual number ending in ${nextNum.last4}. Reason: ${reasonText}.`,
          kind: 'card_approved',
          read: false,
          createdAtMs: now,
        };
        store.notifications[notif.notifId] = notif;

        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          action: 'card_number_replaced',
          targetUid: card.uid,
          referenceId: cardId,
          beforeValue: `ending:${card.last4}`,
          afterValue: `ending:${nextNum.last4}`,
          details: `Replaced 16-digit virtual card number for ${card.cardIdCode}. Reason: ${reasonText}`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);
        saveBankStore(store);

        if (idToken) {
          await commitFsWrites(
            [
              {
                update: {
                  name: makeDocName(`nexus_bank_cards/${cardId}`),
                  fields: toFsFields(updated as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
                  fields: toFsFields(notif as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
                  fields: toFsFields(audit as unknown as Record<string, unknown>),
                },
              },
            ],
            idToken
          ).catch(() => false);
        }

        return { ok: true, card: sanitizeCardWithMaskedNumber(updated), audit, notif };
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to replace card number.',
      });
    }
  });

  // ===== ADMIN: UPDATE ISSUED CARD EXPIRY DATE =====
  app.post('/api/bank/admin/cards/:cardId/expiry', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }

      const cardId = String(req.params.cardId || '').trim();
      const body = (req.body || {}) as { expiresAtMs?: number; expiryIsoDate?: string; reason?: string };

      let targetMs = 0;
      if (typeof body.expiresAtMs === 'number' && Number.isFinite(body.expiresAtMs) && body.expiresAtMs > 0) {
        targetMs = Math.round(body.expiresAtMs);
      } else if (typeof body.expiryIsoDate === 'string' && body.expiryIsoDate.trim()) {
        const parsed = Date.parse(body.expiryIsoDate.trim());
        if (!Number.isNaN(parsed)) targetMs = parsed;
      }
      if (!targetMs) {
        res.status(400).json({ ok: false, error: 'Please provide a valid expiry date.' });
        return;
      }

      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        const card = store.cards[cardId];
        if (!card) throw new Error('Card not found.');

        const now = Date.now();
        const prevExpiry = card.expiryDate;
        const nextExpiry = formatExpiryMmYy(targetMs);
        const nextStatus: NexusBankCardStatus =
          targetMs <= now
            ? 'expired'
            : card.status === 'expired'
              ? 'active'
              : card.status;

        const updated: NexusBankCard = {
          ...card,
          expiresAtMs: targetMs,
          expiryDate: nextExpiry,
          status: nextStatus,
          updatedAtMs: now,
        };
        store.cards[cardId] = updated;

        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          action: 'card_expiry_updated',
          targetUid: card.uid,
          referenceId: cardId,
          beforeValue: prevExpiry,
          afterValue: nextExpiry,
          details: `Updated expiry for ${card.cardIdCode} from ${prevExpiry} to ${nextExpiry}${body.reason ? ` (${String(body.reason).slice(0, 120)})` : ''}`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);
        saveBankStore(store);

        if (idToken) {
          await commitFsWrites(
            [
              {
                update: {
                  name: makeDocName(`nexus_bank_cards/${cardId}`),
                  fields: toFsFields(updated as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
                  fields: toFsFields(audit as unknown as Record<string, unknown>),
                },
              },
            ],
            idToken
          ).catch(() => false);
        }

        return { ok: true, card: sanitizeCardWithMaskedNumber(updated), audit };
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to update card expiry.',
      });
    }
  });

  // ===== ADMIN: ADJUST USER BALANCE, XP BONUS, OR ACCOUNT STATUS =====
  app.post('/api/bank/admin/accounts/adjust', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const isAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email, idToken);
      if (!isAdmin) {
        res.status(403).json({ ok: false, error: 'Admin authorization required.' });
        return;
      }

      const body = (req.body || {}) as {
        targetUid?: string;
        balanceDelta?: number;
        xpBonusDelta?: number;
        accountStatus?: NexusBankAccount['status'];
        reason?: string;
      };
      const targetUid = String(body.targetUid || '').trim();
      if (!targetUid) {
        res.status(400).json({ ok: false, error: 'targetUid is required.' });
        return;
      }

      const reason = String(body.reason || '').trim().slice(0, 240);
      if (!reason && (body.balanceDelta || body.xpBonusDelta)) {
        res.status(400).json({ ok: false, error: 'Please provide an administrative reason.' });
        return;
      }

      const result = await withBankLock('global-bank-store', async () => {
        const store = loadBankStore();
        const current = await syncUserProfileAndXp(store, targetUid, 'Nexus User', '', idToken);
        const now = Date.now();

        const balanceDelta = roundCredits(Number(body.balanceDelta || 0));
        const xpBonusDelta = Math.round(Number(body.xpBonusDelta || 0));

        const prevBal = current.balance;
        const nextBal = roundCredits(Math.max(0, prevBal + balanceDelta));
        const nextXpAdminBonus = Math.max(0, current.xpAdminBonus + xpBonusDelta);
        const nextStatus =
          body.accountStatus === 'active' ||
          body.accountStatus === 'frozen' ||
          body.accountStatus === 'suspended'
            ? body.accountStatus
            : current.status;

        const updated: NexusBankAccount = recomputeXpAvailable({
          ...current,
          balance: nextBal,
          totalCredited:
            balanceDelta > 0 ? roundCredits(current.totalCredited + balanceDelta) : current.totalCredited,
          totalDebited:
            balanceDelta < 0
              ? roundCredits(current.totalDebited + Math.abs(balanceDelta))
              : current.totalDebited,
          xpAdminBonus: nextXpAdminBonus,
          status: nextStatus,
          updatedAtMs: now,
        });
        store.accounts[targetUid] = updated;

        const fsWrites: FsWrite[] = [
          {
            update: {
              name: makeDocName(`nexus_bank_accounts/${targetUid}`),
              fields: toFsFields(updated as unknown as Record<string, unknown>),
            },
          },
        ];

        let tx: NexusBankTransaction | null = null;
        if (balanceDelta !== 0 || xpBonusDelta !== 0) {
          tx = {
            txId: genId('tx'),
            uid: targetUid,
            userName: updated.displayName,
            type: balanceDelta >= 0 ? 'admin_adjustment' : 'debit',
            amount: balanceDelta,
            xpDelta: xpBonusDelta,
            currency: store.config.currencyCode,
            status: 'successful',
            description: reason || 'Administrator Ledger Adjustment',
            counterparty: `Admin (${authUser.email || authUser.uid})`,
            previousBalance: prevBal,
            updatedBalance: nextBal,
            referenceId: targetUid,
            createdAtMs: now,
          };
          store.transactions[tx.txId] = tx;
          fsWrites.push({
            update: {
              name: makeDocName(`nexus_bank_transactions/${tx.txId}`),
              fields: toFsFields(tx as unknown as Record<string, unknown>),
            },
          });

          const notif: NexusBankNotification = {
            notifId: genId('nbn'),
            uid: targetUid,
            title: balanceDelta >= 0 ? 'Account Credited by Admin' : 'Account Debited by Admin',
            message: `${balanceDelta !== 0 ? `${balanceDelta >= 0 ? '+' : ''}${balanceDelta} ${store.config.currencyCode} ` : ''}${
              xpBonusDelta !== 0 ? `${xpBonusDelta >= 0 ? '+' : ''}${xpBonusDelta} XP ` : ''
            }— ${reason}`,
            kind: balanceDelta >= 0 ? 'credit' : 'debit',
            read: false,
            createdAtMs: now,
          };
          store.notifications[notif.notifId] = notif;
          fsWrites.push({
            update: {
              name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
              fields: toFsFields(notif as unknown as Record<string, unknown>),
            },
          });
        }

        const audit: NexusBankAuditLog = {
          logId: genId('audit'),
          actorUid: authUser.uid,
          actorEmail: authUser.email || 'admin',
          action: 'account_adjusted',
          targetUid,
          beforeValue: `${prevBal} ${store.config.currencyCode} / ${current.xpAvailable} XP / ${current.status}`,
          afterValue: `${nextBal} ${store.config.currencyCode} / ${updated.xpAvailable} XP / ${updated.status}`,
          details: `Adjusted ${updated.displayName}: Balance ${balanceDelta >= 0 ? '+' : ''}${balanceDelta}, XP Bonus ${xpBonusDelta >= 0 ? '+' : ''}${xpBonusDelta}, Status=${updated.status}. Reason: ${reason || 'Status change'}`,
          createdAtMs: now,
        };
        store.auditLogs.push(audit);
        saveBankStore(store);

        fsWrites.push({
          update: {
            name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
            fields: toFsFields(audit as unknown as Record<string, unknown>),
          },
        });

        await commitFsWrites(fsWrites, idToken);

        return { ok: true, account: updated, transaction: tx, audit };
      });

      const bDelta = roundCredits(Number(body.balanceDelta || 0));
      const xDelta = Math.round(Number(body.xpBonusDelta || 0));
      if (bDelta !== 0 || xDelta !== 0 || body.accountStatus) {
        void dispatchGlobalNotificationEvent({
          targetUid,
          category: 'bank_card',
          eventType: 'bank_adjustment',
          title:
            bDelta > 0 || xDelta > 0
              ? 'NEXUS BANK Account Credited'
              : body.accountStatus && body.accountStatus !== 'active'
                ? `Bank Account ${body.accountStatus.toUpperCase()}`
                : 'NEXUS BANK Account Updated',
          message:
            bDelta !== 0 || xDelta !== 0
              ? `${bDelta !== 0 ? `${bDelta >= 0 ? '+' : ''}${bDelta} NXC ` : ''}${xDelta !== 0 ? `${xDelta >= 0 ? '+' : ''}${xDelta} XP ` : ''}${reason ? `— ${reason}` : ''}`.trim()
              : `Your NEXUS BANK account status is now ${result.account.status}.`,
          priority: body.accountStatus && body.accountStatus !== 'active' ? 'urgent' : 'high',
          actorUid: authUser.uid,
          destination: { kind: 'bank_wallet' },
          dedupeKey: `bank_adj_${targetUid}_${result.audit.logId}`,
          idToken,
        }).catch(() => {});
      }

      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to adjust account.',
      });
    }
  });

  // ===== P2P: SEARCH RECIPIENT BY USER ID OR USERNAME =====
  app.get('/api/bank/p2p/search-recipient', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const q = String(req.query.q || '').trim().toLowerCase();
      if (!q || q.length < 2) {
        res.json({ ok: true, recipients: [] });
        return;
      }

      const store = loadBankStore();
      if (idToken) {
        await hydratePublicBankFromFs(store, idToken);
      }

      const results: Array<{ uid: string; displayName: string; email: string; avatarUrl: string; verified: boolean; level: number }> = [];
      const seenUids = new Set<string>();

      for (const [uid, acc] of Object.entries(store.accounts)) {
        if (uid === authUser.uid) continue;
        if (
          uid.toLowerCase().includes(q) ||
          acc.displayName.toLowerCase().includes(q) ||
          acc.email.toLowerCase().includes(q)
        ) {
          if (!seenUids.has(uid)) {
            seenUids.add(uid);
            results.push({
              uid,
              displayName: acc.displayName,
              email: acc.email ? `${acc.email.slice(0, 3)}***@***` : '',
              avatarUrl: acc.avatarUrl,
              verified: acc.verified,
              level: acc.level,
            });
          }
        }
      }

      if (results.length < 15 && idToken) {
        try {
          const fsUsers = await listFsCollection('users', idToken, 100);
          for (const u of fsUsers) {
            const uid = String(u.uid || u.id || '');
            if (!uid || uid === authUser.uid || seenUids.has(uid)) continue;
            const name = String(u.name || u.displayName || 'User');
            const email = String(u.email || '');
            if (uid.toLowerCase().includes(q) || name.toLowerCase().includes(q) || email.toLowerCase().includes(q)) {
              seenUids.add(uid);
              results.push({
                uid,
                displayName: name,
                email: email ? `${email.slice(0, 3)}***@***` : '',
                avatarUrl: String(u.avatar || u.avatarUrl || ''),
                verified: Boolean(u.verified),
                level: Number(u.level || 1),
              });
            }
          }
        } catch {
          // ignore
        }
      }

      res.json({ ok: true, recipients: results.slice(0, 15) });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to search recipient.',
      });
    }
  });

  // ===== P2P: EXECUTE TRANSFER =====
  app.post('/api/bank/p2p/transfer', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        recipientUid?: string;
        currency?: NexusP2PCurrency;
        amount?: number;
        note?: string;
      };

      const recipientUid = String(body.recipientUid || '').trim();
      const currency = body.currency === 'xp' ? 'xp' : 'nxc';
      const amount = roundCredits(Number(body.amount || 0));
      const note = String(body.note || '').trim().slice(0, 180);

      if (!recipientUid) {
        res.status(400).json({ ok: false, error: 'Recipient User ID is required.' });
        return;
      }
      if (recipientUid === authUser.uid) {
        res.status(400).json({ ok: false, error: 'You cannot transfer funds to yourself.' });
        return;
      }
      if (amount <= 0) {
        res.status(400).json({ ok: false, error: 'Transfer amount must be greater than zero.' });
        return;
      }

      const result = await withBankLock(`user:${authUser.uid}`, async () => {
        const store = loadBankStore();
        if (idToken) {
          await hydratePublicBankFromFs(store, idToken);
          await hydrateUserBankDocsFromFs(store, authUser.uid, idToken);
          await hydrateUserBankDocsFromFs(store, recipientUid, idToken);
        }

        if (!store.config.enabled || !store.config.p2pEnabled) {
          throw new Error('P2P transfers are currently disabled by Administrator.');
        }
        if (currency === 'nxc' && !store.config.nxcTransferEnabled) {
          throw new Error('NXC P2P transfers are disabled.');
        }
        if (currency === 'xp' && !store.config.xpTransferEnabled) {
          throw new Error('XP P2P transfers are disabled.');
        }

        if (amount < (store.config.minTransferAmount || 1)) {
          throw new Error(`Minimum transfer amount is ${store.config.minTransferAmount} ${currency.toUpperCase()}.`);
        }
        if (amount > (store.config.maxTransferAmount || 50000)) {
          throw new Error(`Maximum transfer amount is ${store.config.maxTransferAmount.toLocaleString()} ${currency.toUpperCase()}.`);
        }

        const senderAccount = await syncUserProfileAndXp(
          store,
          authUser.uid,
          authUser.email?.split('@')[0] || 'Sender',
          authUser.email || '',
          idToken
        );
        if (senderAccount.status !== 'active') {
          throw new Error(`Your NEXUS BANK account is ${senderAccount.status}.`);
        }

        const recipientAccount = await syncUserProfileAndXp(
          store,
          recipientUid,
          'Recipient User',
          '',
          idToken
        );
        if (recipientAccount.status === 'suspended' || recipientAccount.status === 'frozen') {
          throw new Error('Recipient account is currently suspended or frozen.');
        }

        const fixedFee = currency === 'nxc' ? store.config.nxcFeeFixed || 0 : store.config.xpFeeFixed || 0;
        const percentFee = currency === 'nxc' ? store.config.nxcFeePercent || 0 : store.config.xpFeePercent || 0;
        const fee =
          currency === 'nxc'
            ? roundCredits(fixedFee + (amount * percentFee) / 100)
            : Math.max(0, Math.round(fixedFee + (amount * percentFee) / 100));
        const totalDeduction = currency === 'nxc' ? roundCredits(amount + fee) : Math.round(amount + fee);

        if (currency === 'nxc') {
          if (senderAccount.balance < totalDeduction) {
            throw new Error(`Insufficient NXC balance. Required: ${totalDeduction} NXC (includes ${fee} fee), Available: ${senderAccount.balance} NXC.`);
          }
        } else {
          if (senderAccount.xpAvailable < totalDeduction) {
            throw new Error(`Insufficient XP balance. Required: ${totalDeduction.toLocaleString()} XP (includes ${fee} fee), Available: ${senderAccount.xpAvailable.toLocaleString()} XP.`);
          }
        }

        const now = Date.now();
        const transferId = genId('p2p');
        const mode: NexusP2PMode = store.config.approvalTransferEnabled && !store.config.instantTransferEnabled ? 'approval' : 'instant';
        const status: NexusP2PStatus = mode === 'approval' ? 'pending' : 'successful';

        let prevSenderBal = senderAccount.balance;
        let nextSenderBal = prevSenderBal;
        let prevRecipBal = recipientAccount.balance;
        let nextRecipBal = prevRecipBal;

        const existingRecipFs = idToken ? await fetchFsDoc(`nexus_bank_accounts/${recipientUid}`, idToken) : null;
        const updatedSender: NexusBankAccount = { ...senderAccount, lastP2pTransferId: transferId };
        const updatedRecip: NexusBankAccount = {
          ...recipientAccount,
          ...(existingRecipFs ? {} : { xpEarnedTotal: 0 }),
          lastP2pTransferId: transferId,
        };

        if (status === 'successful') {
          if (currency === 'nxc') {
            prevSenderBal = senderAccount.balance;
            nextSenderBal = roundCredits(Math.max(0, prevSenderBal - totalDeduction));
            prevRecipBal = recipientAccount.balance;
            nextRecipBal = roundCredits(prevRecipBal + amount);

            updatedSender.balance = nextSenderBal;
            updatedSender.totalDebited = roundCredits(updatedSender.totalDebited + totalDeduction);
            updatedSender.updatedAtMs = now;

            updatedRecip.balance = nextRecipBal;
            updatedRecip.totalCredited = roundCredits(updatedRecip.totalCredited + amount);
            updatedRecip.updatedAtMs = now;
          } else {
            updatedSender.xpSpentTotal += totalDeduction;
            updatedSender.updatedAtMs = now;
            updatedRecip.xpAdminBonus += amount;
            updatedRecip.updatedAtMs = now;
          }
        }

        const finalSender = recomputeXpAvailable(updatedSender);
        const finalRecip = recomputeXpAvailable(updatedRecip);

        store.accounts[authUser.uid] = finalSender;
        store.accounts[recipientUid] = finalRecip;

        const transferRecord: NexusP2PTransfer = {
          transferId,
          senderUid: authUser.uid,
          senderName: finalSender.displayName,
          recipientUid,
          recipientName: finalRecip.displayName,
          currency,
          amount,
          fee,
          totalDeduction,
          mode,
          status,
          note,
          previousSenderBalance: prevSenderBal,
          newSenderBalance: nextSenderBal,
          previousRecipientBalance: prevRecipBal,
          newRecipientBalance: nextRecipBal,
          createdAtMs: now,
          updatedAtMs: now,
        };
        store.p2pTransfers = store.p2pTransfers || {};
        store.p2pTransfers[transferId] = transferRecord;

        const txs: NexusBankTransaction[] = [];
        const notifs: NexusBankNotification[] = [];

        if (status === 'successful') {
          const senderTxId = genId('tx');
          const senderTx: NexusBankTransaction = {
            txId: senderTxId,
            uid: authUser.uid,
            userName: finalSender.displayName,
            type: 'p2p_send',
            amount: currency === 'nxc' ? -totalDeduction : 0,
            xpDelta: currency === 'xp' ? -totalDeduction : 0,
            currency: store.config.currencyCode,
            status: 'successful',
            description: `Sent ${amount} ${currency.toUpperCase()} to ${finalRecip.displayName}${note ? ` (${note})` : ''}`,
            counterparty: finalRecip.displayName,
            previousBalance: prevSenderBal,
            updatedBalance: nextSenderBal,
            referenceId: transferId,
            createdAtMs: now,
          };
          store.transactions[senderTxId] = senderTx;
          txs.push(senderTx);

          const recipTxId = genId('tx');
          const recipTx: NexusBankTransaction = {
            txId: recipTxId,
            uid: recipientUid,
            userName: finalRecip.displayName,
            type: 'p2p_receive',
            amount: currency === 'nxc' ? amount : 0,
            xpDelta: currency === 'xp' ? amount : 0,
            currency: store.config.currencyCode,
            status: 'successful',
            description: `Received ${amount} ${currency.toUpperCase()} from ${finalSender.displayName}${note ? ` (${note})` : ''}`,
            counterparty: finalSender.displayName,
            previousBalance: prevRecipBal,
            updatedBalance: nextRecipBal,
            referenceId: transferId,
            createdAtMs: now,
          };
          store.transactions[recipTxId] = recipTx;
          txs.push(recipTx);

          const senderNotif: NexusBankNotification = {
            notifId: genId('nbn'),
            uid: authUser.uid,
            title: `Successfully Sent ${amount} ${currency.toUpperCase()}`,
            message: `Transfer to ${finalRecip.displayName} completed.`,
            kind: 'debit',
            read: false,
            referenceId: transferId,
            createdAtMs: now,
          };
          store.notifications[senderNotif.notifId] = senderNotif;
          notifs.push(senderNotif);

          const recipNotif: NexusBankNotification = {
            notifId: genId('nbn'),
            uid: recipientUid,
            title: `Received ${amount} ${currency.toUpperCase()}!`,
            message: `${finalSender.displayName} sent you ${amount} ${currency.toUpperCase()}.${note ? ` Note: "${note}"` : ''}`,
            kind: 'credit',
            read: false,
            referenceId: transferId,
            createdAtMs: now,
          };
          store.notifications[recipNotif.notifId] = recipNotif;
          notifs.push(recipNotif);
        }

        saveBankStore(store);

        if (idToken) {
          const fsWrites: FsWrite[] = [
            {
              update: {
                name: makeDocName(`nexus_bank_p2p_transfers/${transferId}`),
                fields: toFsFields(transferRecord as unknown as Record<string, unknown>),
              },
            },
          ];
          if (status === 'successful') {
            fsWrites.push(
              {
                update: {
                  name: makeDocName(`nexus_bank_accounts/${authUser.uid}`),
                  fields: toFsFields(finalSender as unknown as Record<string, unknown>),
                },
              },
              {
                update: {
                  name: makeDocName(`nexus_bank_accounts/${recipientUid}`),
                  fields: toFsFields(finalRecip as unknown as Record<string, unknown>),
                },
              }
            );
          }
          for (const tx of txs) {
            fsWrites.push({
              update: {
                name: makeDocName(`nexus_bank_transactions/${tx.txId}`),
                fields: toFsFields(tx as unknown as Record<string, unknown>),
              },
            });
          }
          for (const n of notifs) {
            fsWrites.push({
              update: {
                name: makeDocName(`nexus_bank_notifications/${n.notifId}`),
                fields: toFsFields(n as unknown as Record<string, unknown>),
              },
            });
          }
          await commitFsWrites(fsWrites, idToken);
        }

        return {
          ok: true,
          transfer: transferRecord,
          senderAccount: finalSender,
          recipientName: finalRecip.displayName,
        };
      });

      if (result.transfer?.status === 'successful') {
        const t = result.transfer as NexusP2PTransfer;
        void dispatchGlobalNotificationEvent({
          targetUid: authUser.uid,
          category: 'bank_card',
          eventType: 'p2p_sent',
          title: `Sent ${t.amount} ${t.currency.toUpperCase()}`,
          message: `P2P transfer to ${t.recipientName} completed.${t.note ? ` Note: "${t.note}"` : ''}`,
          priority: 'normal',
          destination: { kind: 'bank_wallet', targetId: t.transferId },
          dedupeKey: `p2p_send_${t.transferId}`,
          idToken,
        }).catch(() => {});
        void dispatchGlobalNotificationEvent({
          targetUid: recipientUid,
          category: 'bank_card',
          eventType: 'p2p_received',
          title: `Received ${t.amount} ${t.currency.toUpperCase()}!`,
          message: `${t.senderName} sent you ${t.amount} ${t.currency.toUpperCase()}.${t.note ? ` Note: "${t.note}"` : ''}`,
          priority: 'high',
          actorUid: authUser.uid,
          destination: { kind: 'bank_wallet', targetId: t.transferId },
          dedupeKey: `p2p_recv_${t.transferId}`,
          idToken,
        }).catch(() => {});
      }

      res.json({ ok: result.ok, transfer: result.transfer, senderAccount: result.senderAccount });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'P2P transfer failed.',
      });
    }
  });

  // ===== P2P: LIST TRANSFERS =====
  app.get('/api/bank/p2p/transfers', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadBankStore();
      if (idToken) {
        await hydrateUserBankDocsFromFs(store, authUser.uid, idToken);
      }

      const transfers = Object.values(store.p2pTransfers || {})
        .filter((t) => t.senderUid === authUser.uid || t.recipientUid === authUser.uid)
        .sort((a, b) => b.createdAtMs - a.createdAtMs);

      res.json({ ok: true, transfers });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to load P2P transfers.',
      });
    }
  });
}

export async function resolveBankCardCheckoutQuote(params: {
  catalogId: string;
  durationType?: NexusCardDurationType;
  durationDays?: number;
  isRenewal?: boolean;
  idToken?: string;
}): Promise<{
  catalogCard: NexusBankCatalogCard;
  durationType: NexusCardDurationType;
  durationDays: number;
  priceCredits: number;
  xpPrice: number;
  amountBdt: number;
  requiresAdminApproval: boolean;
}> {
  const token = (params.idToken || '').trim() || (await getOptionalServiceAccountAccessToken());
  const store = loadBankStore();
  if (token) {
    await hydratePublicBankFromFs(store, token);
  }
  if (!store.config.enabled) {
    throw new Error(store.config.maintenanceMessage || 'NEXUS BANK is currently disabled by Admin.');
  }
  const catalogCard = store.catalog[params.catalogId];
  if (!catalogCard || !catalogCard.published) {
    throw new Error('This card edition is not published in the Card Store.');
  }
  if (!params.isRenewal && (!catalogCard.available || catalogCard.stockRemaining <= 0)) {
    throw new Error('This card edition is currently out of stock.');
  }
  if (!isCategoryEnabled(store.config, catalogCard.category)) {
    throw new Error(`${catalogCard.category.toUpperCase()} card tier is temporarily paused by Admin.`);
  }
  const dur = resolveDurationDays(
    params.durationType || catalogCard.defaultDurationType || store.config.defaultCardDurationType,
    params.durationDays ?? catalogCard.defaultDurationDays ?? store.config.defaultCardDurationDays,
    store.config.defaultCardDurationDays
  );
  const pricing = calculateDurationPricing(store.config, catalogCard, dur.durationDays, Boolean(params.isRenewal));
  const requiresAdminApproval = Boolean(store.config.manualApprovalEnabled || !store.config.autoApprovalEnabled);
  return {
    catalogCard,
    durationType: dur.durationType,
    durationDays: dur.durationDays,
    priceCredits: pricing.finalCredits,
    xpPrice: pricing.finalXp,
    amountBdt: pricing.finalBdt,
    requiresAdminApproval,
  };
}

export async function settleBankCardFromVerifiedCheckout(params: {
  uid: string;
  email?: string;
  displayName?: string;
  catalogId: string;
  cardId?: string;
  isRenewal?: boolean;
  durationType?: NexusCardDurationType;
  durationDays?: number;
  providerId: string;
  txId: string;
  externalTrxId?: string;
  senderNumber?: string;
  amountBdt: number;
  requiresAdminApproval?: boolean;
  idToken?: string;
}): Promise<{
  purchase: NexusBankPurchase;
  issuedCard: NexusBankCard | null;
  requiresAdminApproval: boolean;
}> {
  const token = (params.idToken || '').trim() || (await getOptionalServiceAccountAccessToken());
  return withBankLock('global-bank-store', async () => {
    const store = loadBankStore();
    if (token) {
      await hydratePublicBankFromFs(store, token);
      await hydrateUserBankDocsFromFs(store, params.uid, token);
    }

    const catalogCard = store.catalog[params.catalogId];
    if (!catalogCard) {
      throw new Error('Selected bank card edition not found.');
    }

    const account = await syncUserProfileAndXp(
      store,
      params.uid,
      params.displayName || params.email?.split('@')[0] || 'Nexus User',
      params.email || '',
      token
    );

    const dur = resolveDurationDays(
      params.durationType || catalogCard.defaultDurationType || store.config.defaultCardDurationType,
      params.durationDays ?? catalogCard.defaultDurationDays ?? store.config.defaultCardDurationDays,
      store.config.defaultCardDurationDays
    );

    const bankPaymentMethod: NexusBankPaymentMethod =
      params.providerId === 'bkash'
        ? 'bkash'
        : params.providerId === 'nagad'
          ? 'nagad'
          : 'debit_credit_card';

    const requiresAdminApproval =
      typeof params.requiresAdminApproval === 'boolean'
        ? params.requiresAdminApproval
        : Boolean(store.config.manualApprovalEnabled || !store.config.autoApprovalEnabled);

    const now = Date.now();
    const purchaseId = genId('pur');
    const bankTxId = genId('tx');

    if (!params.isRenewal) {
      store.catalog[params.catalogId] = {
        ...catalogCard,
        stockRemaining: Math.max(0, catalogCard.stockRemaining - 1),
        soldCount: (catalogCard.soldCount || 0) + 1,
        updatedAtMs: now,
      };
    }

    let issuedCard: NexusBankCard | null = null;
    let updatedAccount = account;

    if (!requiresAdminApproval) {
      if (params.isRenewal && params.cardId && store.cards[params.cardId]) {
        const target = store.cards[params.cardId];
        const baseAnchor = Math.max(now, target.expiresAtMs || 0);
        const nextExpiresAtMs = baseAnchor + dur.durationDays * 86_400_000;
        issuedCard = {
          ...target,
          status: 'active',
          durationType: dur.durationType,
          durationDays: dur.durationDays,
          expiresAtMs: nextExpiresAtMs,
          expiryDate: formatExpiryMmYy(nextExpiresAtMs),
          lastRenewedAtMs: now,
          renewCount: (target.renewCount || 0) + 1,
          updatedAtMs: now,
        };
        store.cards[target.cardId] = issuedCard;
      } else {
        const meta = generateVirtualCardMeta(catalogCard.category, now, dur.durationDays, store);
        const existingActive = Object.values(store.cards).filter(
          (c) => c.uid === params.uid && c.status === 'active'
        );
        const cardId = genId('card');
        issuedCard = {
          cardId,
          catalogId: params.catalogId,
          uid: params.uid,
          ownerName: updatedAccount.displayName,
          ownerAvatar: updatedAccount.avatarUrl,
          ownerVerified: updatedAccount.verified,
          cardholderName: updatedAccount.displayName.toUpperCase(),
          cardNumberFormatted: meta.cardNumberFormatted,
          last4: meta.last4,
          cardIdCode: meta.cardIdCode,
          expiryDate: meta.expiryDate,
          memberSince: String(updatedAccount.memberSinceYear || meta.memberSince),
          category: catalogCard.category,
          title: catalogCard.title,
          status: 'active',
          benefits:
            catalogCard.benefits.length > 0
              ? catalogCard.benefits
              : store.config.categoryBenefits[catalogCard.category],
          customAccent: catalogCard.cardStylePreset || catalogCard.category,
          showQrOnCard: true,
          nicknameLabel: catalogCard.title,
          isDefault: existingActive.length === 0,
          durationType: dur.durationType,
          durationDays: dur.durationDays,
          expiresAtMs: meta.expiresAtMs,
          renewCount: 0,
          issuedAtMs: now,
          updatedAtMs: now,
          issuedByUid: `checkout_${params.providerId}`,
        };
        store.cards[cardId] = issuedCard;
        if (!updatedAccount.activeCardId) {
          updatedAccount = { ...updatedAccount, activeCardId: cardId, updatedAtMs: now };
        }
      }
    }

    const purchase: NexusBankPurchase = {
      purchaseId,
      uid: params.uid,
      userName: updatedAccount.displayName,
      userEmail: updatedAccount.email,
      catalogId: params.catalogId,
      cardTitle: catalogCard.title,
      category: catalogCard.category,
      purchaseKind: params.isRenewal ? 'renewal' : 'new',
      ...(params.isRenewal && params.cardId ? { renewTargetCardId: params.cardId } : {}),
      durationType: dur.durationType,
      durationDays: dur.durationDays,
      priceCredits: 0,
      amountBdt: Math.round(params.amountBdt),
      xpPaid: 0,
      paymentMethod: bankPaymentMethod,
      channelType: params.providerId.toUpperCase(),
      ...(params.senderNumber ? { senderNumber: params.senderNumber } : {}),
      ...(params.externalTrxId
        ? { externalTrxId: params.externalTrxId, externalTrxIdNorm: params.externalTrxId.toUpperCase() }
        : { externalTrxId: params.txId, externalTrxIdNorm: params.txId.toUpperCase() }),
      approvalStatus: requiresAdminApproval ? 'pending' : 'approved',
      transactionStatus: requiresAdminApproval ? 'pending' : 'completed',
      transactionId: bankTxId,
      issuedCardId: issuedCard?.cardId,
      createdAtMs: now,
      updatedAtMs: now,
    };

    const tx: NexusBankTransaction = {
      txId: bankTxId,
      uid: params.uid,
      userName: updatedAccount.displayName,
      type: params.isRenewal ? 'card_renewal' : 'card_purchase',
      amount: -Math.round(params.amountBdt),
      xpDelta: 0,
      currency: 'BDT',
      status: requiresAdminApproval ? 'pending' : 'successful',
      description: `${catalogCard.title} (${catalogCard.category.toUpperCase()} Card · ${dur.durationDays}d) via ${params.providerId.toUpperCase()}${
        requiresAdminApproval ? ' — Awaiting Admin Card Issuance Approval' : ` — Issued (${issuedCard?.cardIdCode || ''})`
      }`,
      counterparty: `NEXUS ${params.providerId.toUpperCase()} Checkout`,
      previousBalance: updatedAccount.balance,
      updatedBalance: updatedAccount.balance,
      referenceId: purchaseId,
      createdAtMs: now,
    };

    const notif: NexusBankNotification = {
      notifId: genId('nbn'),
      uid: params.uid,
      title: requiresAdminApproval ? 'Card Payment Verified — Pending Approval' : `${catalogCard.title} Activated`,
      message: requiresAdminApproval
        ? `Your ${params.providerId.toUpperCase()} payment for ${catalogCard.title} is recorded and waiting for Admin approval to issue your unique Card ID.`
        : `Your ${catalogCard.category.toUpperCase()} card (${issuedCard?.cardIdCode}) is active for ${dur.durationDays} days.`,
      kind: params.isRenewal ? 'card_renewed' : 'card_approved',
      read: false,
      createdAtMs: now,
    };

    store.accounts[params.uid] = updatedAccount;
    store.purchases[purchaseId] = purchase;
    store.transactions[bankTxId] = tx;
    store.notifications[notif.notifId] = notif;
    saveBankStore(store);

    if (token) {
      const writes: FsWrite[] = [
        {
          update: {
            name: makeDocName(`nexus_bank_purchases/${purchaseId}`),
            fields: toFsFields(purchase as unknown as Record<string, unknown>),
          },
        },
        {
          update: {
            name: makeDocName(`nexus_bank_transactions/${bankTxId}`),
            fields: toFsFields(tx as unknown as Record<string, unknown>),
          },
        },
        {
          update: {
            name: makeDocName(`nexus_bank_notifications/${notif.notifId}`),
            fields: toFsFields(notif as unknown as Record<string, unknown>),
          },
        },
      ];
      if (!requiresAdminApproval && issuedCard) {
        writes.push(
          {
            update: {
              name: makeDocName(`nexus_bank_accounts/${params.uid}`),
              fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_catalog/${params.catalogId}`),
              fields: toFsFields(store.catalog[params.catalogId] as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_cards/${issuedCard.cardId}`),
              fields: toFsFields(issuedCard as unknown as Record<string, unknown>),
            },
          }
        );
      }
      await commitFsWrites(writes, token).catch(() => false);
    }

    void dispatchGlobalNotificationEvent({
      targetUid: params.uid,
      category: requiresAdminApproval ? 'payments' : 'bank_card',
      eventType: requiresAdminApproval
        ? 'payment_submitted'
        : params.isRenewal
          ? 'card_renewed'
          : 'card_issued',
      title: notif.title,
      message: notif.message,
      priority: 'high',
      destination: {
        kind: requiresAdminApproval ? 'payment_details' : 'bank_card',
        targetId: issuedCard?.cardId || purchaseId,
      },
      dedupeKey: `chk_bank_${purchaseId}`,
      idToken: token,
    }).catch(() => {});

    return { purchase, issuedCard, requiresAdminApproval };
  });
}

export async function reviewBankPurchaseFromCheckout(params: {
  purchaseId: string;
  decision: 'approve' | 'reject';
  adminUid: string;
  adminEmail: string;
  rejectionReason?: string;
  idToken?: string;
}): Promise<{ purchase: NexusBankPurchase; issuedCard: NexusBankCard | null }> {
  const token = (params.idToken || '').trim() || (await getOptionalServiceAccountAccessToken());
  return withBankLock('global-bank-store', async () => {
    const store = loadBankStore();
    if (token) {
      await hydratePublicBankFromFs(store, token);
    }
    const purchase = store.purchases[params.purchaseId];
    if (!purchase) {
      throw new Error('Linked NEXUS BANK purchase record not found.');
    }
    if (purchase.approvalStatus !== 'pending') {
      const existingCard = purchase.issuedCardId ? store.cards[purchase.issuedCardId] || null : null;
      return { purchase, issuedCard: existingCard };
    }

    const now = Date.now();
    const account =
      store.accounts[purchase.uid] ||
      (await syncUserProfileAndXp(store, purchase.uid, purchase.userName, purchase.userEmail, token));
    const fsWrites: FsWrite[] = [];
    let issuedCard: NexusBankCard | null = null;
    let updatedPurchase: NexusBankPurchase;

    if (params.decision === 'approve') {
      const dur = resolveDurationDays(
        purchase.durationType || store.config.defaultCardDurationType,
        purchase.durationDays ?? store.config.defaultCardDurationDays,
        store.config.defaultCardDurationDays
      );
      if (purchase.purchaseKind === 'renewal' && purchase.renewTargetCardId && store.cards[purchase.renewTargetCardId]) {
        const target = store.cards[purchase.renewTargetCardId];
        const baseAnchor = Math.max(now, target.expiresAtMs || 0);
        const nextExpiresAtMs = baseAnchor + dur.durationDays * 86_400_000;
        issuedCard = {
          ...target,
          status: 'active',
          durationType: dur.durationType,
          durationDays: dur.durationDays,
          expiresAtMs: nextExpiresAtMs,
          expiryDate: formatExpiryMmYy(nextExpiresAtMs),
          lastRenewedAtMs: now,
          renewCount: (target.renewCount || 0) + 1,
          updatedAtMs: now,
        };
        store.cards[target.cardId] = issuedCard;
      } else {
        const catalogCard = store.catalog[purchase.catalogId];
        const meta = generateVirtualCardMeta(purchase.category, now, dur.durationDays, store);
        const existingActive = Object.values(store.cards).filter(
          (c) => c.uid === purchase.uid && c.status === 'active'
        );
        const cardId = genId('card');
        issuedCard = {
          cardId,
          catalogId: purchase.catalogId,
          uid: purchase.uid,
          ownerName: account.displayName,
          ownerAvatar: account.avatarUrl,
          ownerVerified: account.verified,
          cardholderName: account.displayName.toUpperCase(),
          cardNumberFormatted: meta.cardNumberFormatted,
          last4: meta.last4,
          cardIdCode: meta.cardIdCode,
          expiryDate: meta.expiryDate,
          memberSince: String(account.memberSinceYear || meta.memberSince),
          category: purchase.category,
          title: purchase.cardTitle,
          status: 'active',
          benefits:
            catalogCard?.benefits?.length
              ? catalogCard.benefits
              : store.config.categoryBenefits[purchase.category],
          customAccent: catalogCard?.cardStylePreset || purchase.category,
          showQrOnCard: true,
          nicknameLabel: purchase.cardTitle,
          isDefault: existingActive.length === 0,
          durationType: dur.durationType,
          durationDays: dur.durationDays,
          expiresAtMs: meta.expiresAtMs,
          renewCount: 0,
          issuedAtMs: now,
          updatedAtMs: now,
          issuedByUid: params.adminUid,
        };
        store.cards[cardId] = issuedCard;
        if (!account.activeCardId) {
          store.accounts[purchase.uid] = { ...account, activeCardId: cardId, updatedAtMs: now };
        }
      }
      updatedPurchase = {
        ...purchase,
        approvalStatus: 'approved',
        transactionStatus: 'completed',
        issuedCardId: issuedCard.cardId,
        reviewedByUid: params.adminUid,
        reviewedByEmail: params.adminEmail,
        reviewedAtMs: now,
        updatedAtMs: now,
      };
      fsWrites.push({
        update: {
          name: makeDocName(`nexus_bank_cards/${issuedCard.cardId}`),
          fields: toFsFields(issuedCard as unknown as Record<string, unknown>),
        },
      });
    } else {
      updatedPurchase = {
        ...purchase,
        approvalStatus: 'rejected',
        transactionStatus: 'failed',
        rejectionReason: (params.rejectionReason || 'Declined by Administrator').slice(0, 240),
        reviewedByUid: params.adminUid,
        reviewedByEmail: params.adminEmail,
        reviewedAtMs: now,
        updatedAtMs: now,
      };
    }

    store.purchases[purchase.purchaseId] = updatedPurchase;
    fsWrites.push({
      update: {
        name: makeDocName(`nexus_bank_purchases/${purchase.purchaseId}`),
        fields: toFsFields(updatedPurchase as unknown as Record<string, unknown>),
      },
    });
    saveBankStore(store);
    if (token) {
      await commitFsWrites(fsWrites, token).catch(() => false);
    }

    const approved = params.decision === 'approve';
    void dispatchGlobalNotificationEvent({
      targetUid: updatedPurchase.uid,
      category: approved ? 'bank_card' : 'payments',
      eventType: approved
        ? updatedPurchase.purchaseKind === 'renewal'
          ? 'card_renewed'
          : 'card_issued'
        : 'payment_rejected',
      title: approved
        ? updatedPurchase.purchaseKind === 'renewal'
          ? 'Card Renewal Approved'
          : 'Bank Card Approved'
        : 'Card Request Declined',
      message: approved
        ? `Admin approved ${updatedPurchase.cardTitle}${issuedCard ? ` (${issuedCard.cardIdCode})` : ''}.`
        : `${updatedPurchase.cardTitle} request was declined (${updatedPurchase.rejectionReason || 'Declined'}).`,
      priority: 'high',
      actorUid: params.adminUid,
      destination: {
        kind: approved ? 'bank_card' : 'payment_details',
        targetId: issuedCard?.cardId || updatedPurchase.purchaseId,
      },
      dedupeKey: `chk_bank_rev_${updatedPurchase.purchaseId}_${params.decision}`,
      idToken: token,
    }).catch(() => {});

    return { purchase: updatedPurchase, issuedCard };
  });
}

export async function getAccountXpSummaryServer(params: {
  uid: string;
  displayName?: string;
  email?: string;
  idToken?: string;
}): Promise<{
  xpAvailable: number;
  xpEarnedTotal: number;
  xpAdminBonus: number;
  xpConvertedTotal: number;
  xpSpentTotal: number;
  level: number;
  status: NexusBankAccount['status'];
}> {
  const cleanUid = String(params.uid || '').trim();
  if (!cleanUid) {
    return {
      xpAvailable: 0,
      xpEarnedTotal: 0,
      xpAdminBonus: 0,
      xpConvertedTotal: 0,
      xpSpentTotal: 0,
      level: 1,
      status: 'active',
    };
  }
  return withBankLock('global-bank-store', async () => {
    const store = loadBankStore();
    const tok = params.idToken || '';
    if (tok) {
      await hydrateUserBankDocsFromFs(store, cleanUid, tok).catch(() => {});
    }
    const account = await syncUserProfileAndXp(
      store,
      cleanUid,
      params.displayName || 'Nexus User',
      params.email || '',
      tok
    );
    saveBankStore(store);
    return {
      xpAvailable: account.xpAvailable,
      xpEarnedTotal: account.xpEarnedTotal,
      xpAdminBonus: account.xpAdminBonus,
      xpConvertedTotal: account.xpConvertedTotal,
      xpSpentTotal: account.xpSpentTotal,
      level: account.level,
      status: account.status,
    };
  });
}

export async function spendAccountXpAtomicServer(params: {
  uid: string;
  displayName?: string;
  email?: string;
  idToken?: string;
  xpAmount: number;
  description: string;
  counterparty?: string;
  referenceId: string;
  idempotencyKey?: string;
}): Promise<{
  account: NexusBankAccount;
  xpSpent: number;
  xpRemaining: number;
  transactionId: string;
}> {
  const cleanUid = String(params.uid || '').trim();
  const xpAmount = Math.max(0, Math.floor(Number(params.xpAmount) || 0));
  if (!cleanUid) {
    throw new Error('Authentication required.');
  }

  return withBankLock('global-bank-store', async () => {
    const store = loadBankStore();
    const tok = params.idToken || '';
    if (tok) {
      await hydratePublicBankFromFs(store, tok).catch(() => {});
      await hydrateUserBankDocsFromFs(store, cleanUid, tok).catch(() => {});
    }

    const cached = checkIdempotency(store, params.idempotencyKey, cleanUid, 'pet-xp-spend');
    if (cached && cached.account) {
      return cached as unknown as {
        account: NexusBankAccount;
        xpSpent: number;
        xpRemaining: number;
        transactionId: string;
      };
    }

    const account = await syncUserProfileAndXp(
      store,
      cleanUid,
      params.displayName || 'Nexus User',
      params.email || '',
      tok
    );
    if (account.status !== 'active') {
      throw new Error(`Your NEXUS account is ${account.status}. XP spending is temporarily blocked.`);
    }
    if (xpAmount > account.xpAvailable) {
      throw new Error(
        `Insufficient Account XP. Required: ${xpAmount.toLocaleString()} XP, Available: ${account.xpAvailable.toLocaleString()} XP.`
      );
    }

    const now = Date.now();
    const updatedAccount = recomputeXpAvailable({
      ...account,
      xpSpentTotal: account.xpSpentTotal + xpAmount,
      updatedAtMs: now,
    });

    const txId = genId('tx');
    const tx: NexusBankTransaction = {
      txId,
      uid: cleanUid,
      userName: updatedAccount.displayName,
      type: 'debit',
      amount: 0,
      xpDelta: -xpAmount,
      currency: store.config.currencyCode,
      status: 'successful',
      description: String(params.description || 'Pet Store XP Purchase').slice(0, 220),
      counterparty: String(params.counterparty || 'NEXUS Pet Store').slice(0, 80),
      previousBalance: updatedAccount.balance,
      updatedBalance: updatedAccount.balance,
      referenceId: String(params.referenceId || txId).slice(0, 128),
      createdAtMs: now,
    };

    store.accounts[cleanUid] = updatedAccount;
    if (xpAmount > 0) {
      store.transactions[txId] = tx;
    }

    const result = {
      account: updatedAccount,
      xpSpent: xpAmount,
      xpRemaining: updatedAccount.xpAvailable,
      transactionId: txId,
    };
    recordIdempotency(store, params.idempotencyKey, cleanUid, 'pet-xp-spend', result as unknown as Record<string, unknown>);
    saveBankStore(store);

    if (tok && xpAmount > 0) {
      await commitFsWrites(
        [
          {
            update: {
              name: makeDocName(`nexus_bank_accounts/${cleanUid}`),
              fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_transactions/${txId}`),
              fields: toFsFields(tx as unknown as Record<string, unknown>),
            },
          },
        ],
        tok
      ).catch(() => false);
    }

    return result;
  });
}

export async function debitBankForPetPurchase(params: {
  uid: string;
  email?: string;
  displayName?: string;
  idToken?: string;
  amountCredits: number;
  petName: string;
  referenceId: string;
}): Promise<{
  account: NexusBankAccount;
  transaction: NexusBankTransaction;
}> {
  return withBankLock('global-bank-store', async () => {
    const store = loadBankStore();
    if (params.idToken) {
      await hydratePublicBankFromFs(store, params.idToken);
      await hydrateUserBankDocsFromFs(store, params.uid, params.idToken);
    }
    if (!store.config.enabled) {
      throw new Error(store.config.maintenanceMessage || 'NEXUS BANK is currently disabled by Admin.');
    }

    const account = await syncUserProfileAndXp(
      store,
      params.uid,
      params.displayName || 'Nexus User',
      params.email || '',
      params.idToken || ''
    );
    if (account.status !== 'active') {
      throw new Error(`Your NEXUS BANK account is ${account.status}.`);
    }

    const cost = roundCredits(Math.max(0, params.amountCredits));
    if (account.balance < cost) {
      throw new Error(
        `Insufficient NEXUS Bank balance. Required: ${cost} ${store.config.currencyCode}, Available: ${account.balance} ${store.config.currencyCode}.`
      );
    }

    const now = Date.now();
    const prevBal = account.balance;
    const nextBal = roundCredits(prevBal - cost);

    const updatedAccount: NexusBankAccount = recomputeXpAvailable({
      ...account,
      balance: nextBal,
      totalDebited: roundCredits(account.totalDebited + cost),
      updatedAtMs: now,
    });

    const txId = genId('tx');
    const tx: NexusBankTransaction = {
      txId,
      uid: params.uid,
      userName: updatedAccount.displayName,
      type: 'debit',
      amount: cost,
      xpDelta: 0,
      currency: store.config.currencyCode,
      status: 'successful',
      description: `Adopted pet: ${params.petName} via NEXUS Bank Card`,
      counterparty: 'NEXUS Pet Store',
      previousBalance: prevBal,
      updatedBalance: nextBal,
      referenceId: String(params.referenceId || txId),
      createdAtMs: now,
    };

    store.accounts[params.uid] = updatedAccount;
    store.transactions[txId] = tx;

    const audit: NexusBankAuditLog = {
      logId: genId('audit'),
      actorUid: params.uid,
      actorEmail: params.email || 'user',
      targetUid: params.uid,
      action: 'pet_store_card_purchase',
      referenceId: txId,
      details: `Adopted pet "${params.petName}" (${params.referenceId}) for ${cost} ${store.config.currencyCode} via NEXUS Bank Card`,
      createdAtMs: now,
    };
    store.auditLogs.push(audit);

    const notifId = genId('notif');
    const notifObj: NexusBankNotification = {
      notifId,
      uid: params.uid,
      title: `Pet Adopted · ${params.petName}`,
      message: `Successfully purchased ${params.petName} for ${cost} ${store.config.currencyCode} using your NEXUS Bank Card.`,
      kind: 'debit',
      read: false,
      createdAtMs: now,
    };
    store.notifications[notifId] = notifObj;
    saveBankStore(store);

    if (params.idToken) {
      await commitFsWrites(
        [
          {
            update: {
              name: makeDocName(`nexus_bank_accounts/${params.uid}`),
              fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_transactions/${txId}`),
              fields: toFsFields(tx as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
              fields: toFsFields(audit as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_notifications/${notifId}`),
              fields: toFsFields(notifObj as unknown as Record<string, unknown>),
            },
          },
        ],
        params.idToken
      ).catch(() => false);
    }

    void dispatchGlobalNotificationEvent({
      targetUid: params.uid,
      category: 'games_rewards',
      eventType: 'pet_purchase',
      title: `Pet Store Purchase · ${params.petName}`,
      message: `Adopted ${params.petName} for ${cost} ${store.config.currencyCode} via NEXUS Bank Card.`,
      priority: 'normal',
      destination: { kind: 'bank_wallet' },
      dedupeKey: `pet_buy_${txId}`,
      idToken: params.idToken,
    }).catch(() => {});

    return { account: updatedAccount, transaction: tx };
  });
}

export async function debitBankForMarketplacePurchase(params: {
  uid: string;
  email?: string;
  displayName?: string;
  idToken?: string;
  amountCredits: number;
  orderId: string;
  itemSummary: string;
}): Promise<{
  account: NexusBankAccount;
  transaction: NexusBankTransaction;
  currencyCode: string;
}> {
  return withBankLock('global-bank-store', async () => {
    const store = loadBankStore();
    if (params.idToken) {
      await hydratePublicBankFromFs(store, params.idToken);
      await hydrateUserBankDocsFromFs(store, params.uid, params.idToken);
    }
    if (!store.config.enabled) {
      throw new Error(store.config.maintenanceMessage || 'NEXUS BANK is currently disabled by Admin.');
    }

    const account = await syncUserProfileAndXp(
      store,
      params.uid,
      params.displayName || 'Nexus User',
      params.email || '',
      params.idToken || ''
    );
    if (account.status !== 'active') {
      throw new Error(`Your NEXUS BANK account is ${account.status}.`);
    }

    const cost = roundCredits(Math.max(0, params.amountCredits));
    if (cost <= 0) {
      throw new Error('Order amount must be greater than zero.');
    }
    if (account.balance < cost) {
      throw new Error(
        `Insufficient NEXUS Bank balance. Required: ${cost} ${store.config.currencyCode}, Available: ${account.balance} ${store.config.currencyCode}.`
      );
    }

    // Prevent duplicate debit for the same order reference
    const existingTx = Object.values(store.transactions).find(
      (t) =>
        t.uid === params.uid &&
        t.type === 'debit' &&
        t.status === 'successful' &&
        t.referenceId === `mkt_order_${params.orderId}`
    );
    if (existingTx) {
      return { account, transaction: existingTx, currencyCode: store.config.currencyCode };
    }

    const now = Date.now();
    const prevBal = account.balance;
    const nextBal = roundCredits(prevBal - cost);
    const updatedAccount: NexusBankAccount = recomputeXpAvailable({
      ...account,
      balance: nextBal,
      totalDebited: roundCredits(account.totalDebited + cost),
      updatedAtMs: now,
    });

    const txId = genId('tx');
    const tx: NexusBankTransaction = {
      txId,
      uid: params.uid,
      userName: updatedAccount.displayName,
      type: 'debit',
      amount: cost,
      xpDelta: 0,
      currency: store.config.currencyCode,
      status: 'successful',
      description: `Marketplace order ${params.orderId}: ${params.itemSummary.slice(0, 120)}`,
      counterparty: 'NEXUS Marketplace Pro',
      previousBalance: prevBal,
      updatedBalance: nextBal,
      referenceId: `mkt_order_${params.orderId}`,
      createdAtMs: now,
    };

    store.accounts[params.uid] = updatedAccount;
    store.transactions[txId] = tx;

    const audit: NexusBankAuditLog = {
      logId: genId('audit'),
      actorUid: params.uid,
      actorEmail: params.email || 'user',
      targetUid: params.uid,
      action: 'marketplace_card_purchase',
      referenceId: txId,
      details: `Marketplace order ${params.orderId} debit of ${cost} ${store.config.currencyCode}`,
      createdAtMs: now,
    };
    store.auditLogs.push(audit);

    const notifId = genId('notif');
    const notifObj: NexusBankNotification = {
      notifId,
      uid: params.uid,
      title: `Marketplace Payment · ${params.orderId}`,
      message: `Paid ${cost} ${store.config.currencyCode} using your NEXUS Bank Card.`,
      kind: 'debit',
      read: false,
      createdAtMs: now,
    };
    store.notifications[notifId] = notifObj;
    saveBankStore(store);

    if (params.idToken) {
      await commitFsWrites(
        [
          {
            update: {
              name: makeDocName(`nexus_bank_accounts/${params.uid}`),
              fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_transactions/${txId}`),
              fields: toFsFields(tx as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
              fields: toFsFields(audit as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_notifications/${notifId}`),
              fields: toFsFields(notifObj as unknown as Record<string, unknown>),
            },
          },
        ],
        params.idToken
      ).catch(() => false);
    }

    return { account: updatedAccount, transaction: tx, currencyCode: store.config.currencyCode };
  });
}

export async function creditBankForMarketplaceRefund(params: {
  uid: string;
  actorUid: string;
  actorEmail?: string;
  idToken?: string;
  amountCredits: number;
  orderId: string;
  reason: string;
}): Promise<{
  account: NexusBankAccount;
  transaction: NexusBankTransaction;
  currencyCode: string;
}> {
  return withBankLock('global-bank-store', async () => {
    const store = loadBankStore();
    if (params.idToken) {
      await hydratePublicBankFromFs(store, params.idToken);
      await hydrateUserBankDocsFromFs(store, params.uid, params.idToken);
    }

    const account = await syncUserProfileAndXp(
      store,
      params.uid,
      'Nexus User',
      '',
      params.idToken || ''
    );
    const refund = roundCredits(Math.max(0, params.amountCredits));
    if (refund <= 0) {
      throw new Error('Refund amount must be greater than zero.');
    }

    const now = Date.now();
    const prevBal = account.balance;
    const nextBal = roundCredits(prevBal + refund);
    const updatedAccount: NexusBankAccount = recomputeXpAvailable({
      ...account,
      balance: nextBal,
      totalCredited: roundCredits((account.totalCredited || 0) + refund),
      updatedAtMs: now,
    });

    const txId = genId('tx');
    const tx: NexusBankTransaction = {
      txId,
      uid: params.uid,
      userName: updatedAccount.displayName,
      type: 'credit',
      amount: refund,
      xpDelta: 0,
      currency: store.config.currencyCode,
      status: 'successful',
      description: `Marketplace refund (${params.orderId}): ${params.reason.slice(0, 120)}`,
      counterparty: 'NEXUS Marketplace Refunds',
      previousBalance: prevBal,
      updatedBalance: nextBal,
      referenceId: `mkt_refund_${params.orderId}_${txId.slice(-6)}`,
      createdAtMs: now,
    };

    store.accounts[params.uid] = updatedAccount;
    store.transactions[txId] = tx;

    const audit: NexusBankAuditLog = {
      logId: genId('audit'),
      actorUid: params.actorUid,
      actorEmail: params.actorEmail || 'admin',
      targetUid: params.uid,
      action: 'marketplace_card_refund',
      referenceId: txId,
      details: `Refunded ${refund} ${store.config.currencyCode} for order ${params.orderId}: ${params.reason}`,
      createdAtMs: now,
    };
    store.auditLogs.push(audit);

    const notifId = genId('notif');
    const notifObj: NexusBankNotification = {
      notifId,
      uid: params.uid,
      title: `Marketplace Refund · ${params.orderId}`,
      message: `Credited ${refund} ${store.config.currencyCode} back to your NEXUS Bank Card.`,
      kind: 'credit',
      read: false,
      createdAtMs: now,
    };
    store.notifications[notifId] = notifObj;
    saveBankStore(store);

    if (params.idToken) {
      await commitFsWrites(
        [
          {
            update: {
              name: makeDocName(`nexus_bank_accounts/${params.uid}`),
              fields: toFsFields(updatedAccount as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_transactions/${txId}`),
              fields: toFsFields(tx as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_audit_logs/${audit.logId}`),
              fields: toFsFields(audit as unknown as Record<string, unknown>),
            },
          },
          {
            update: {
              name: makeDocName(`nexus_bank_notifications/${notifId}`),
              fields: toFsFields(notifObj as unknown as Record<string, unknown>),
            },
          },
        ],
        params.idToken
      ).catch(() => false);
    }

    return { account: updatedAccount, transaction: tx, currencyCode: store.config.currencyCode };
  });
}


