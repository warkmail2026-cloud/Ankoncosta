import fs from 'node:fs';
import type express from 'express';
import { isAuthorizedAdmin } from './serverBilling.ts';
import { getServerDataFilePath, resolveServerDir } from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const BANK_STORE_FILE = getServerDataFilePath('.nexus-bank-store.json', __dirname);
const BILLING_STORE_FILE = getServerDataFilePath('.nexus-billing-store.json', __dirname);
const AI360_STORE_FILE = getServerDataFilePath('.ai360-store.json', __dirname);

export type AdminPendingPriority = 'urgent' | 'high' | 'normal';

export interface AdminPendingItem {
  id: string;
  title: string;
  subtitle: string;
  userLabel: string;
  priority: AdminPendingPriority;
  status: string;
  createdAtMs: number;
  targetSection:
    | 'plan_payments'
    | 'nexus_bank_admin'
    | 'reports'
    | 'ai360_safety'
    | 'support_inbox'
    | 'feedback_center'
    | 'nexus_ai_doctor';
  categoryId: string;
  source: 'bank_deposit' | 'bank_transfer' | 'bank_card' | 'subscription_payment' | 'ai_report' | 'ai_appeal';
}

export interface AdminPendingHubPayload {
  ok: true;
  fetchedAtMs: number;
  counts: {
    bankDepositsPending: number;
    bankTransfersPending: number;
    bankCardRequestsPending: number;
    subscriptionPaymentsPending: number;
    aiReportsPending: number;
    aiAppealsPending: number;
    totalServerPending: number;
  };
  items: AdminPendingItem[];
}

function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function getBearer(authHeader?: string): string {
  if (!authHeader) return '';
  const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return m ? m[1].trim() : '';
}

let cachedResult: { at: number; payload: AdminPendingHubPayload } | null = null;
const CACHE_TTL_MS = 12_000;

export function invalidateAdminPendingHubCache(): void {
  cachedResult = null;
}

function collectPendingFromStores(): AdminPendingHubPayload {
  const now = Date.now();
  const items: AdminPendingItem[] = [];

  let bankDepositsPending = 0;
  let bankTransfersPending = 0;
  let bankCardRequestsPending = 0;
  let subscriptionPaymentsPending = 0;
  let aiReportsPending = 0;
  let aiAppealsPending = 0;

  // 1. Bank store: deposits, pending transfers/P2P, pending card applications
  const bankStore = readJsonSafe<{
    deposits?: Record<string, Record<string, unknown>>;
    cards?: Record<string, Record<string, unknown>>;
    transactions?: Record<string, Record<string, unknown>>;
    p2pTransfers?: Record<string, Record<string, unknown>>;
  }>(BANK_STORE_FILE);

  if (bankStore) {
    for (const dep of Object.values(bankStore.deposits || {})) {
      if (!dep || String(dep.status) !== 'pending') continue;
      bankDepositsPending += 1;
      const amount = Number(dep.amount || 0);
      const method = String(dep.method || 'Bank').toUpperCase();
      items.push({
        id: `dep_${String(dep.id || Math.random())}`,
        title: `Add Money Request (${method})`,
        subtitle: `৳${amount.toLocaleString()} · TrxID: ${String(dep.trxId || dep.transactionId || 'N/A')}`,
        userLabel: String(dep.userName || dep.userEmail || dep.uid || 'User'),
        priority: amount >= 2000 ? 'urgent' : 'high',
        status: 'pending',
        createdAtMs: Number(dep.createdAtMs || now),
        targetSection: 'nexus_bank_admin',
        categoryId: 'finance_payments',
        source: 'bank_deposit',
      });
    }

    for (const card of Object.values(bankStore.cards || {})) {
      if (!card || String(card.status) !== 'pending') continue;
      bankCardRequestsPending += 1;
      items.push({
        id: `card_${String(card.id || Math.random())}`,
        title: 'NEXUS Bank Card Request',
        subtitle: `Card tier: ${String(card.tier || card.cardType || 'Standard')}`,
        userLabel: String(card.holderName || card.uid || 'User'),
        priority: 'high',
        status: 'pending',
        createdAtMs: Number(card.createdAtMs || now),
        targetSection: 'nexus_bank_admin',
        categoryId: 'finance_payments',
        source: 'bank_card',
      });
    }

    const txSeen = new Set<string>();
    for (const tx of [
      ...Object.values(bankStore.p2pTransfers || {}),
      ...Object.values(bankStore.transactions || {}),
    ]) {
      if (!tx || String(tx.status) !== 'pending') continue;
      const tid = String(tx.id || '');
      if (!tid || txSeen.has(tid)) continue;
      txSeen.add(tid);
      bankTransfersPending += 1;
      items.push({
        id: `tx_${tid}`,
        title: 'Pending Transfer / Payment Approval',
        subtitle: `${String(tx.currency || 'XP')} ${String(tx.amount || 0)} · ${String(tx.type || 'transfer')}`,
        userLabel: String(tx.senderName || tx.uid || 'User'),
        priority: 'high',
        status: 'pending',
        createdAtMs: Number(tx.createdAtMs || now),
        targetSection: 'nexus_bank_admin',
        categoryId: 'finance_payments',
        source: 'bank_transfer',
      });
    }
  }

  // 2. Billing store: manual subscription / blue badge / VIP payment requests
  const billingStore = readJsonSafe<{
    requests?: Record<string, Record<string, unknown>>;
  }>(BILLING_STORE_FILE);

  if (billingStore) {
    for (const req of Object.values(billingStore.requests || {})) {
      if (!req || String(req.status) !== 'pending') continue;
      subscriptionPaymentsPending += 1;
      items.push({
        id: `sub_${String(req.id || Math.random())}`,
        title: `Subscription Request (${String(req.planId || 'Plan')})`,
        subtitle: `${String(req.method || 'bKash/Nagad').toUpperCase()} · TrxID: ${String(req.transactionId || 'N/A')}`,
        userLabel: String(req.userEmail || req.displayName || req.uid || 'User'),
        priority: 'urgent',
        status: 'pending',
        createdAtMs: Number(req.createdAtMs || now),
        targetSection: 'plan_payments',
        categoryId: 'finance_payments',
        source: 'subscription_payment',
      });
    }
  }

  // 3. AI 360 Safety Store: pending user reports & appeals
  const ai360Store = readJsonSafe<{
    userReports?: Array<Record<string, unknown>>;
    userAppeals?: Array<Record<string, unknown>>;
  }>(AI360_STORE_FILE);

  if (ai360Store) {
    for (const r of ai360Store.userReports || []) {
      const st = String(r.status || '');
      if (st !== 'pending' && st !== 'reviewing') continue;
      aiReportsPending += 1;
      items.push({
        id: `air_${String(r.id || Math.random())}`,
        title: 'AI Safety User Report',
        subtitle: String(r.reason || r.category || 'Content safety review needed').slice(0, 100),
        userLabel: String(r.reporterEmail || r.reporterUid || 'User'),
        priority: st === 'pending' ? 'high' : 'normal',
        status: st,
        createdAtMs: Number(r.createdAtMs || now),
        targetSection: 'ai360_safety',
        categoryId: 'ai_automation',
        source: 'ai_report',
      });
    }
    for (const a of ai360Store.userAppeals || []) {
      if (String(a.status || '') !== 'pending') continue;
      aiAppealsPending += 1;
      items.push({
        id: `aia_${String(a.id || Math.random())}`,
        title: 'Account / Moderation Appeal',
        subtitle: String(a.message || 'User requested review').slice(0, 100),
        userLabel: String(a.email || a.uid || 'User'),
        priority: 'normal',
        status: 'pending',
        createdAtMs: Number(a.createdAtMs || now),
        targetSection: 'ai360_safety',
        categoryId: 'ai_automation',
        source: 'ai_appeal',
      });
    }
  }

  const priorityRank: Record<AdminPendingPriority, number> = {
    urgent: 0,
    high: 1,
    normal: 2,
  };
  items.sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority] || b.createdAtMs - a.createdAtMs);

  const totalServerPending =
    bankDepositsPending +
    bankTransfersPending +
    bankCardRequestsPending +
    subscriptionPaymentsPending +
    aiReportsPending +
    aiAppealsPending;

  return {
    ok: true,
    fetchedAtMs: now,
    counts: {
      bankDepositsPending,
      bankTransfersPending,
      bankCardRequestsPending,
      subscriptionPaymentsPending,
      aiReportsPending,
      aiAppealsPending,
      totalServerPending,
    },
    items: items.slice(0, 60),
  };
}

export function registerAdminPendingHubRoutes(app: express.Application): void {
  app.get('/api/admin/pending-hub', async (req, res) => {
    try {
      const idToken = getBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const okAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email || '', idToken);
      if (!okAdmin) {
        res.status(403).json({ ok: false, error: 'Administrator access required.' });
        return;
      }

      const forceFresh = String(req.query.refresh || '') === '1';
      if (!forceFresh && cachedResult && Date.now() - cachedResult.at < CACHE_TTL_MS) {
        res.json(cachedResult.payload);
        return;
      }

      const payload = collectPendingFromStores();
      cachedResult = { at: Date.now(), payload };
      res.json(payload);
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
    }
  });
}
