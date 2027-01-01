import crypto from 'node:crypto';

export type MarketplaceOtpTargetType =
  | 'order_delivery'
  | 'return_handover'
  | 'return_receipt';

export interface MarketplaceOtpRecord {
  id: string;
  targetType: MarketplaceOtpTargetType;
  targetId: string; // groupId or returnId
  orderId: string;
  groupId: string;
  returnId?: string | null;
  recipientUid: string;
  recipientPhone: string;
  purpose: string;
  salt: string;
  otpHash: string;
  encryptedOwnerView: string; // AES-256-GCM bound to server secret + recipientUid (never readable by sellers/admins)
  maskedCode: string; // e.g. ****42
  expiresAtMs: number;
  resendAvailableAtMs: number;
  createdAtMs: number;
  issuedCountInWindow: number;
  windowStartedAtMs: number;
  failedAttempts: number;
  lockedUntilMs: number | null;
  verifiedAtMs: number | null;
  verifiedByUid: string | null;
  channel: 'sms_live' | 'in_app_buyer_secure';
  smsProvider?: string;
}

const OTP_TTL_MS = 15 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_HOURLY_CAP = 5;
const OTP_MAX_FAILED_ATTEMPTS = 5;
const OTP_LOCK_MS = 30 * 60 * 1000;

// Ephemeral fallback key only when OTP_HMAC_SECRET env var isn't set; persists within process lifecycle
const EPHEMERAL_SECRET = crypto.randomBytes(32);

function getOtpSecret(): Buffer {
  const envSecret = String(
    process.env.OTP_HMAC_SECRET ||
      process.env.SESSION_SECRET ||
      process.env.CHECKOUT_ENCRYPTION_SECRET ||
      ''
  ).trim();
  if (envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return EPHEMERAL_SECRET;
}

function makeOtpKey(targetType: MarketplaceOtpTargetType, targetId: string): string {
  return `${targetType}:${targetId}`;
}

function hashOtp(salt: string, code: string): string {
  return crypto
    .createHmac('sha256', getOtpSecret())
    .update(`${salt}:${code}`)
    .digest('hex');
}

function encryptForOwner(plainOtp: string, recipientUid: string): string {
  const key = crypto
    .createHmac('sha256', getOtpSecret())
    .update(`owner_view:${recipientUid}`)
    .digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plainOtp, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${ct.toString('hex')}`;
}

function decryptForOwner(payload: string, recipientUid: string): string | null {
  try {
    const [ivHex, tagHex, ctHex] = String(payload || '').split('.');
    if (!ivHex || !tagHex || !ctHex) return null;
    const key = crypto
      .createHmac('sha256', getOtpSecret())
      .update(`owner_view:${recipientUid}`)
      .digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return decipher.update(Buffer.from(ctHex, 'hex'), undefined, 'utf8') + decipher.final('utf8');
  } catch {
    return null;
  }
}

export async function dispatchSmsNotification(
  phone: string,
  message: string
): Promise<{ sent: boolean; provider: string; mode: 'sms_live' | 'in_app_buyer_secure'; error?: string }> {
  const cleanPhone = String(phone || '').trim();
  const webhookUrl = String(process.env.SMS_WEBHOOK_URL || '').trim();
  const twilioSid = String(process.env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioToken = String(process.env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioFrom = String(process.env.TWILIO_FROM_NUMBER || '').trim();
  const sslToken = String(process.env.SSLWIRELESS_API_TOKEN || '').trim();
  const sslSid = String(process.env.SSLWIRELESS_SID || '').trim();

  if (twilioSid && twilioToken && twilioFrom && cleanPhone) {
    try {
      const form = new URLSearchParams({
        To: cleanPhone.startsWith('+') ? cleanPhone : `+88${cleanPhone.replace(/^0+/, '0')}`,
        From: twilioFrom,
        Body: message,
      });
      const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        return { sent: true, provider: 'twilio', mode: 'sms_live' };
      }
      return { sent: false, provider: 'twilio', mode: 'in_app_buyer_secure', error: `Twilio HTTP ${resp.status}` };
    } catch (err) {
      return { sent: false, provider: 'twilio', mode: 'in_app_buyer_secure', error: err instanceof Error ? err.message : 'Twilio timeout' };
    }
  }

  if (sslToken && sslSid && cleanPhone) {
    try {
      const resp = await fetch('https://smsplus.sslwireless.com/api/v3/send-sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_token: sslToken,
          sid: sslSid,
          msisdn: cleanPhone.replace(/^\+/, ''),
          sms: message,
          csms_id: `NXM${Date.now()}`,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        return { sent: true, provider: 'sslwireless', mode: 'sms_live' };
      }
      return { sent: false, provider: 'sslwireless', mode: 'in_app_buyer_secure', error: `SSLWireless HTTP ${resp.status}` };
    } catch (err) {
      return { sent: false, provider: 'sslwireless', mode: 'in_app_buyer_secure', error: err instanceof Error ? err.message : 'SSLWireless timeout' };
    }
  }

  if (webhookUrl && cleanPhone) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (process.env.SMS_WEBHOOK_SECRET) {
        headers['x-webhook-secret'] = process.env.SMS_WEBHOOK_SECRET;
      }
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ phone: cleanPhone, message }),
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        return { sent: true, provider: 'custom_webhook', mode: 'sms_live' };
      }
      return { sent: false, provider: 'custom_webhook', mode: 'in_app_buyer_secure', error: `Webhook HTTP ${resp.status}` };
    } catch (err) {
      return { sent: false, provider: 'custom_webhook', mode: 'in_app_buyer_secure', error: err instanceof Error ? err.message : 'Webhook timeout' };
    }
  }

  return {
    sent: false,
    provider: 'none_configured',
    mode: 'in_app_buyer_secure',
  };
}

export interface StoreWithOtps {
  deliveryOtps?: Record<string, MarketplaceOtpRecord>;
}

export async function issueMarketplaceOtp(params: {
  store: StoreWithOtps;
  targetType: MarketplaceOtpTargetType;
  targetId: string;
  orderId: string;
  groupId: string;
  returnId?: string | null;
  recipientUid: string;
  recipientPhone: string;
  purpose: string;
  forceNew?: boolean;
}): Promise<{
  ok: boolean;
  record?: MarketplaceOtpRecord;
  smsResult?: Awaited<ReturnType<typeof dispatchSmsNotification>>;
  error?: string;
  cooldownSecondsRemaining?: number;
}> {
  if (!params.store.deliveryOtps) params.store.deliveryOtps = {};
  const key = makeOtpKey(params.targetType, params.targetId);
  const now = Date.now();
  const existing = params.store.deliveryOtps[key];

  if (existing && !existing.verifiedAtMs) {
    if (existing.lockedUntilMs && existing.lockedUntilMs > now) {
      const waitMins = Math.ceil((existing.lockedUntilMs - now) / 60000);
      return { ok: false, error: `OTP verification is locked for ${waitMins} minute(s) due to too many invalid attempts.` };
    }
    if (now < existing.resendAvailableAtMs && !params.forceNew) {
      return {
        ok: false,
        cooldownSecondsRemaining: Math.ceil((existing.resendAvailableAtMs - now) / 1000),
        error: `Please wait ${Math.ceil((existing.resendAvailableAtMs - now) / 1000)}s before requesting a new OTP.`,
      };
    }
    const withinHour = now - existing.windowStartedAtMs < 3600_000;
    if (withinHour && existing.issuedCountInWindow >= OTP_HOURLY_CAP) {
      return { ok: false, error: 'Maximum hourly OTP requests reached (5/hour). Please contact support or try later.' };
    }
  }

  const otpPlain = String(crypto.randomInt(100000, 999999));
  const salt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashOtp(salt, otpPlain);
  const encryptedOwnerView = encryptForOwner(otpPlain, params.recipientUid);

  const withinHour = existing && now - existing.windowStartedAtMs < 3600_000;
  const issuedCountInWindow = withinHour ? existing.issuedCountInWindow + 1 : 1;
  const windowStartedAtMs = withinHour ? existing.windowStartedAtMs : now;

  const smsMsg = `NEXUS MARKETPLACE ${params.purpose}: Your 6-digit confirmation OTP is ${otpPlain} (valid 15 min). Share ONLY when parcel handover is complete.`;
  const smsResult = await dispatchSmsNotification(params.recipientPhone, smsMsg);

  const record: MarketplaceOtpRecord = {
    id: `otp_${crypto.randomBytes(6).toString('hex')}`,
    targetType: params.targetType,
    targetId: params.targetId,
    orderId: params.orderId,
    groupId: params.groupId,
    returnId: params.returnId || null,
    recipientUid: params.recipientUid,
    recipientPhone: params.recipientPhone,
    purpose: params.purpose,
    salt,
    otpHash,
    encryptedOwnerView,
    maskedCode: `****${otpPlain.slice(-2)}`,
    expiresAtMs: now + OTP_TTL_MS,
    resendAvailableAtMs: now + OTP_RESEND_COOLDOWN_MS,
    createdAtMs: now,
    issuedCountInWindow,
    windowStartedAtMs,
    failedAttempts: 0,
    lockedUntilMs: null,
    verifiedAtMs: null,
    verifiedByUid: null,
    channel: smsResult.mode,
    smsProvider: smsResult.provider,
  };

  params.store.deliveryOtps[key] = record;
  return { ok: true, record, smsResult };
}

export function verifyMarketplaceOtp(params: {
  store: StoreWithOtps;
  targetType: MarketplaceOtpTargetType;
  targetId: string;
  code: string;
  actorUid: string;
}): {
  ok: boolean;
  maskedCode?: string;
  attemptsRemaining?: number;
  locked?: boolean;
  error?: string;
} {
  if (!params.store.deliveryOtps) params.store.deliveryOtps = {};
  const key = makeOtpKey(params.targetType, params.targetId);
  const rec = params.store.deliveryOtps[key];
  if (!rec) {
    return { ok: false, error: 'No active OTP found for this parcel. Issue an OTP first.' };
  }
  const now = Date.now();
  if (rec.verifiedAtMs) {
    return { ok: false, error: 'This OTP has already been used.' };
  }
  if (rec.lockedUntilMs && rec.lockedUntilMs > now) {
    const mins = Math.ceil((rec.lockedUntilMs - now) / 60000);
    return { ok: false, locked: true, attemptsRemaining: 0, error: `OTP locked due to repeated invalid guesses. Try again in ${mins} minute(s).` };
  }
  if (now > rec.expiresAtMs) {
    return { ok: false, error: 'OTP has expired. Ask the recipient to generate or resend a fresh OTP.' };
  }

  const cleanCode = String(params.code || '').replace(/\D/g, '').trim();
  if (cleanCode.length !== 6) {
    return { ok: false, attemptsRemaining: Math.max(0, OTP_MAX_FAILED_ATTEMPTS - rec.failedAttempts), error: 'Enter the 6-digit numeric OTP.' };
  }

  const candidateHash = hashOtp(rec.salt, cleanCode);
  const expectedBuf = Buffer.from(rec.otpHash, 'hex');
  const candidateBuf = Buffer.from(candidateHash, 'hex');
  const matches = expectedBuf.length === candidateBuf.length && crypto.timingSafeEqual(expectedBuf, candidateBuf);

  if (!matches) {
    rec.failedAttempts += 1;
    const remaining = Math.max(0, OTP_MAX_FAILED_ATTEMPTS - rec.failedAttempts);
    if (remaining === 0) {
      rec.lockedUntilMs = now + OTP_LOCK_MS;
      return {
        ok: false,
        locked: true,
        attemptsRemaining: 0,
        error: 'Too many invalid OTP attempts. Verification locked for 30 minutes.',
      };
    }
    return {
      ok: false,
      attemptsRemaining: remaining,
      error: `Invalid OTP code. ${remaining} attempt(s) remaining.`,
    };
  }

  rec.verifiedAtMs = now;
  rec.verifiedByUid = params.actorUid;
  // Clear owner view once consumed
  rec.encryptedOwnerView = '';
  return {
    ok: true,
    maskedCode: rec.maskedCode,
  };
}

export function getRecipientOtpView(params: {
  store: StoreWithOtps;
  targetType: MarketplaceOtpTargetType;
  targetId: string;
  callerUid: string;
}): {
  exists: boolean;
  isRecipient: boolean;
  code?: string | null;
  maskedCode?: string;
  expiresAtMs?: number;
  resendAvailableAtMs?: number;
  verifiedAtMs?: number | null;
  channel?: 'sms_live' | 'in_app_buyer_secure';
  smsProvider?: string;
  lockedUntilMs?: number | null;
} {
  const key = makeOtpKey(params.targetType, params.targetId);
  const rec = params.store.deliveryOtps?.[key];
  if (!rec) return { exists: false, isRecipient: false };

  const isRecipient = rec.recipientUid === params.callerUid;
  return {
    exists: true,
    isRecipient,
    code: isRecipient && !rec.verifiedAtMs && Date.now() <= rec.expiresAtMs
      ? decryptForOwner(rec.encryptedOwnerView, params.callerUid)
      : null,
    maskedCode: rec.maskedCode,
    expiresAtMs: rec.expiresAtMs,
    resendAvailableAtMs: rec.resendAvailableAtMs,
    verifiedAtMs: rec.verifiedAtMs,
    channel: rec.channel,
    smsProvider: rec.smsProvider,
    lockedUntilMs: rec.lockedUntilMs,
  };
}
