import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import { isAuthorizedAdmin } from './serverBilling.ts';
import { getServerDataFilePath, resolveServerDir } from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const MAIL_STORE_FILE = getServerDataFilePath('.nexus-mail-store.json', __dirname);

export type MailFolder = 'inbox' | 'sent' | 'drafts' | 'starred' | 'archive' | 'spam' | 'trash';

export interface NexusMailIdentity {
  uid: string;
  address: string;
  displayName: string;
  createdAtMs: number;
}

export interface NexusMailMessage {
  id: string;
  threadId: string;
  senderUid: string;
  senderAddress: string;
  senderName: string;
  toAddresses: string[];
  ccAddresses: string[];
  bccAddresses: string[];
  recipientUids: string[];
  subject: string;
  body: string;
  createdAtMs: number;
  readByUids: string[];
  starredByUids: string[];
  archivedByUids: string[];
  trashedByUids: string[];
  spamByUids: string[];
  isDraft?: boolean;
}

export interface NexusMailConfig {
  internalMailEnabled: boolean;
  gmailIntegrationEnabled: boolean;
  externalDeliveryEnabled: boolean;
  verifiedDomain: string;
  maxAttachmentMb: number;
  rateLimitPerHour: number;
}

interface MailStore {
  config: NexusMailConfig;
  identities: Record<string, NexusMailIdentity>;
  messages: Record<string, NexusMailMessage>;
}

const DEFAULT_CONFIG: NexusMailConfig = {
  internalMailEnabled: true,
  gmailIntegrationEnabled: Boolean(process.env.GMAIL_OAUTH_CLIENT_ID),
  externalDeliveryEnabled: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
  verifiedDomain: String(process.env.NEXUS_MAIL_DOMAIN || 'nexusmail.local').trim().toLowerCase(),
  maxAttachmentMb: 10,
  rateLimitPerHour: 60,
};

function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function loadStore(): MailStore {
  try {
    if (fs.existsSync(MAIL_STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MAIL_STORE_FILE, 'utf8')) as Partial<MailStore>;
      if (parsed && typeof parsed === 'object') {
        return {
          config: { ...DEFAULT_CONFIG, ...(parsed.config || {}) },
          identities: parsed.identities || {},
          messages: parsed.messages || {},
        };
      }
    }
  } catch {
    // ignore corrupt store
  }
  const initial: MailStore = {
    config: { ...DEFAULT_CONFIG },
    identities: {},
    messages: {},
  };
  saveStore(initial);
  return initial;
}

function saveStore(store: MailStore): void {
  fs.writeFileSync(MAIL_STORE_FILE, JSON.stringify(store, null, 2), 'utf8');
}

function ensureIdentity(
  store: MailStore,
  uid: string,
  email: string,
  displayName?: string
): NexusMailIdentity {
  const existing = store.identities[uid];
  if (existing) return existing;
  const baseHandle = (email.split('@')[0] || displayName || uid.slice(0, 8))
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 24) || `user${uid.slice(0, 6)}`;
  const domain = store.config.verifiedDomain || 'nexusmail.local';
  const taken = new Set(Object.values(store.identities).map((i) => i.address.toLowerCase()));
  let candidate = `${baseHandle}@${domain}`;
  if (taken.has(candidate)) {
    candidate = `${baseHandle}.${uid.slice(0, 4).toLowerCase()}@${domain}`;
  }
  const identity: NexusMailIdentity = {
    uid,
    address: candidate,
    displayName: (displayName || email.split('@')[0] || 'NEXUS User').slice(0, 60),
    createdAtMs: Date.now(),
  };
  store.identities[uid] = identity;
  saveStore(store);
  return identity;
}

function getBearer(authHeader?: string): string {
  if (!authHeader) return '';
  const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return m ? m[1].trim() : '';
}

function parseAddressList(input: unknown): string[] {
  if (Array.isArray(input)) {
    return input.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean).slice(0, 20);
  }
  return String(input || '')
    .split(/[,;\s]+/)
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 20);
}

export function registerMailRoutes(app: express.Application): void {
  // User: get connection status (internal + real Gmail / SMTP config status)
  app.get('/api/mail/status', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const store = loadStore();
      const identity = ensureIdentity(
        store,
        authUser.uid,
        authUser.email || '',
        authUser.email?.split('@')[0]
      );
      const gmailConfigured = Boolean(process.env.GMAIL_OAUTH_CLIENT_ID);
      const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
      const unreadCount = Object.values(store.messages).filter(
        (m) =>
          !m.isDraft &&
          m.recipientUids.includes(authUser.uid) &&
          !m.trashedByUids.includes(authUser.uid) &&
          !m.spamByUids.includes(authUser.uid) &&
          !m.readByUids.includes(authUser.uid)
      ).length;

      res.json({
        ok: true,
        identity,
        unreadCount,
        config: store.config,
        providers: {
          internal: { enabled: store.config.internalMailEnabled, status: 'connected' },
          gmail: {
            enabled: gmailConfigured && store.config.gmailIntegrationEnabled,
            configured: gmailConfigured,
            message: gmailConfigured
              ? 'Google OAuth configured. Connect your Gmail account.'
              : 'Requires GMAIL_OAUTH_CLIENT_ID & Google OAuth consent setup before live Gmail sync.',
          },
          externalSmtp: {
            enabled: smtpConfigured && store.config.externalDeliveryEnabled,
            configured: smtpConfigured,
            message: smtpConfigured
              ? 'External SMTP provider ready.'
              : 'Requires verified domain + SMTP_HOST / SMTP_USER / SMTP_PASS env vars.',
          },
        },
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
    }
  });

  // User: search internal NEXUS Mail directory
  app.get('/api/mail/directory', async (req, res) => {
    try {
      await verifyFirebaseBearerToken(req.headers.authorization);
      const q = String(req.query.q || '').trim().toLowerCase();
      const store = loadStore();
      const list = Object.values(store.identities)
        .filter((i) => !q || i.address.toLowerCase().includes(q) || i.displayName.toLowerCase().includes(q))
        .slice(0, 25);
      res.json({ ok: true, directory: list });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Auth required.' });
    }
  });

  // User: list messages by folder
  app.get('/api/mail/messages', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const folder = String(req.query.folder || 'inbox') as MailFolder;
      const q = String(req.query.q || '').trim().toLowerCase();
      const store = loadStore();
      const uid = authUser.uid;
      ensureIdentity(store, uid, authUser.email || '', authUser.email?.split('@')[0]);

      const all = Object.values(store.messages)
        .filter((m) => m.senderUid === uid || m.recipientUids.includes(uid))
        .filter((m) => {
          const isTrashed = m.trashedByUids.includes(uid);
          const isSpam = m.spamByUids.includes(uid);
          const isArchived = m.archivedByUids.includes(uid);
          const isStarred = m.starredByUids.includes(uid);
          if (folder === 'drafts') return Boolean(m.isDraft && m.senderUid === uid);
          if (m.isDraft) return false;
          if (folder === 'trash') return isTrashed;
          if (isTrashed) return false;
          if (folder === 'spam') return isSpam;
          if (isSpam) return false;
          if (folder === 'starred') return isStarred;
          if (folder === 'archive') return isArchived;
          if (folder === 'sent') return m.senderUid === uid;
          return m.recipientUids.includes(uid) && !isArchived;
        })
        .filter((m) => {
          if (!q) return true;
          return (
            m.subject.toLowerCase().includes(q) ||
            m.body.toLowerCase().includes(q) ||
            m.senderAddress.toLowerCase().includes(q) ||
            m.senderName.toLowerCase().includes(q)
          );
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 100);

      // Hide BCC recipients from non-senders for privacy
      const sanitized = all.map((m) =>
        m.senderUid === uid ? m : { ...m, bccAddresses: [] }
      );
      res.json({ ok: true, messages: sanitized });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Auth required.' });
    }
  });

  // User: send internal NEXUS Mail or save draft
  app.post('/api/mail/send', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        to?: string | string[];
        cc?: string | string[];
        bcc?: string | string[];
        subject?: string;
        body?: string;
        threadId?: string;
        isDraft?: boolean;
        draftId?: string;
      };
      const store = loadStore();
      if (!store.config.internalMailEnabled) {
        res.status(403).json({ ok: false, error: 'NEXUS Mail is currently disabled by Admin.' });
        return;
      }
      const sender = ensureIdentity(
        store,
        authUser.uid,
        authUser.email || '',
        authUser.email?.split('@')[0]
      );
      const isDraft = Boolean(body.isDraft);
      const toAddresses = parseAddressList(body.to);
      const ccAddresses = parseAddressList(body.cc);
      const bccAddresses = parseAddressList(body.bcc);
      const subject = String(body.subject || '').trim().slice(0, 200) || '(No Subject)';
      const textBody = String(body.body || '').trim().slice(0, 25000);

      if (!isDraft && toAddresses.length === 0) {
        res.status(400).json({ ok: false, error: 'Please specify at least one recipient address.' });
        return;
      }

      const byAddr = new Map<string, NexusMailIdentity>();
      for (const id of Object.values(store.identities)) {
        byAddr.set(id.address.toLowerCase(), id);
      }

      const allAddrs = [...toAddresses, ...ccAddresses, ...bccAddresses];
      const recipientUids: string[] = [];
      const unknownExternal: string[] = [];
      for (const addr of allAddrs) {
        const hit = byAddr.get(addr);
        if (hit && !recipientUids.includes(hit.uid)) {
          recipientUids.push(hit.uid);
        } else if (!hit && !isDraft) {
          unknownExternal.push(addr);
        }
      }

      if (!isDraft && unknownExternal.length > 0 && !store.config.externalDeliveryEnabled) {
        res.status(400).json({
          ok: false,
          error: `External delivery is not configured yet for: ${unknownExternal.join(', ')}. Send to an internal @${store.config.verifiedDomain} address or configure SMTP in Admin.`,
        });
        return;
      }

      const msgId = body.draftId && store.messages[body.draftId]?.senderUid === authUser.uid
        ? body.draftId
        : genId('mail');
      const msg: NexusMailMessage = {
        id: msgId,
        threadId: String(body.threadId || msgId),
        senderUid: authUser.uid,
        senderAddress: sender.address,
        senderName: sender.displayName,
        toAddresses,
        ccAddresses,
        bccAddresses,
        recipientUids,
        subject,
        body: textBody,
        createdAtMs: Date.now(),
        readByUids: [authUser.uid],
        starredByUids: [],
        archivedByUids: [],
        trashedByUids: [],
        spamByUids: [],
        isDraft,
      };
      store.messages[msgId] = msg;
      saveStore(store);
      res.json({ ok: true, message: msg });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Send failed.' });
    }
  });

  // User: message actions (read, unread, star, unstar, archive, unarchive, trash, restore, spam)
  app.post('/api/mail/message/action', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        messageId?: string;
        action?: 'read' | 'unread' | 'star' | 'unstar' | 'archive' | 'unarchive' | 'trash' | 'restore' | 'spam';
      };
      const store = loadStore();
      const msg = store.messages[String(body.messageId || '')];
      if (!msg) {
        res.status(404).json({ ok: false, error: 'Message not found.' });
        return;
      }
      const uid = authUser.uid;
      if (msg.senderUid !== uid && !msg.recipientUids.includes(uid)) {
        res.status(403).json({ ok: false, error: 'Access denied.' });
        return;
      }
      const add = (arr: string[]) => (arr.includes(uid) ? arr : [...arr, uid]);
      const rem = (arr: string[]) => arr.filter((x) => x !== uid);

      switch (body.action) {
        case 'read':
          msg.readByUids = add(msg.readByUids);
          break;
        case 'unread':
          msg.readByUids = rem(msg.readByUids);
          break;
        case 'star':
          msg.starredByUids = add(msg.starredByUids);
          break;
        case 'unstar':
          msg.starredByUids = rem(msg.starredByUids);
          break;
        case 'archive':
          msg.archivedByUids = add(msg.archivedByUids);
          break;
        case 'unarchive':
          msg.archivedByUids = rem(msg.archivedByUids);
          break;
        case 'trash':
          msg.trashedByUids = add(msg.trashedByUids);
          break;
        case 'restore':
          msg.trashedByUids = rem(msg.trashedByUids);
          msg.spamByUids = rem(msg.spamByUids);
          break;
        case 'spam':
          msg.spamByUids = add(msg.spamByUids);
          break;
        default:
          res.status(400).json({ ok: false, error: 'Invalid mail action.' });
          return;
      }
      saveStore(store);
      res.json({ ok: true, message: msg });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Action failed.' });
    }
  });

  // Admin: mail overview & config (never exposes private user mail content)
  app.get('/api/admin/mail/overview', async (req, res) => {
    try {
      const idToken = getBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const okAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email || '', idToken);
      if (!okAdmin) {
        res.status(403).json({ ok: false, error: 'Unauthorized admin access.' });
        return;
      }
      const store = loadStore();
      res.json({
        ok: true,
        config: store.config,
        stats: {
          totalAccounts: Object.keys(store.identities).length,
          totalMessages: Object.values(store.messages).filter((m) => !m.isDraft).length,
          totalDrafts: Object.values(store.messages).filter((m) => m.isDraft).length,
          gmailConfigured: Boolean(process.env.GMAIL_OAUTH_CLIENT_ID),
          smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
        },
      });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Auth required.' });
    }
  });
}
