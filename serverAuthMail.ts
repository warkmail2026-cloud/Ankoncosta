import nodemailer from 'nodemailer';
import {
  getOptionalServiceAccountTokenWithScopes,
  hasFirebaseServiceAccountConfigured,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const PRODUCTION_APP_ORIGIN = 'https://nexuschatporbd.netlify.app';

export type MailProviderType = 'gmail_smtp' | 'custom_smtp' | 'resend' | 'none';

export interface AuthMailStatus {
  emailTransportConfigured: boolean;
  provider: MailProviderType;
  fromAddressMasked: string | null;
  firebaseAdminReady: boolean;
  brandedResetReady: boolean;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskEmailAddress(email: string): string {
  const clean = email.trim();
  const at = clean.indexOf('@');
  if (at <= 1) return clean;
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  return `${local.slice(0, 2)}***@${domain}`;
}

export function getAuthMailStatus(): AuthMailStatus {
  const gmailUser = (process.env.GMAIL_SMTP_USER || '').trim();
  const gmailPass = (process.env.GMAIL_SMTP_APP_PASSWORD || '').trim();
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  const smtpFrom = (process.env.SMTP_FROM || '').trim();
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const resendFrom = (process.env.RESEND_FROM || '').trim();

  const firebaseAdminReady = hasFirebaseServiceAccountConfigured();

  if (gmailUser && gmailPass) {
    return {
      emailTransportConfigured: true,
      provider: 'gmail_smtp',
      fromAddressMasked: maskEmailAddress(gmailUser),
      firebaseAdminReady,
      brandedResetReady: firebaseAdminReady,
    };
  }
  if (smtpHost && smtpUser && smtpPass) {
    return {
      emailTransportConfigured: true,
      provider: 'custom_smtp',
      fromAddressMasked: maskEmailAddress(smtpFrom || smtpUser),
      firebaseAdminReady,
      brandedResetReady: firebaseAdminReady,
    };
  }
  if (resendKey && resendFrom) {
    return {
      emailTransportConfigured: true,
      provider: 'resend',
      fromAddressMasked: maskEmailAddress(resendFrom),
      firebaseAdminReady,
      brandedResetReady: firebaseAdminReady,
    };
  }
  return {
    emailTransportConfigured: false,
    provider: 'none',
    fromAddressMasked: null,
    firebaseAdminReady,
    brandedResetReady: false,
  };
}

export function resolveSafePasswordResetOrigin(requestedOrigin?: string): string {
  const envOriginRaw = (process.env.APP_URL || '').trim().replace(/\/$/, '');
  const allowedEnvOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);

  const isAllowedOrigin = (candidate: string): boolean => {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (host === 'nexuschatporbd.netlify.app') return true;
      if (host.endsWith('.netlify.app') || host.endsWith('.run.app') || host.endsWith('.web.app')) {
        return true;
      }
      if (envOriginRaw) {
        try {
          if (new URL(envOriginRaw).origin === parsed.origin) return true;
        } catch {
          // ignore
        }
      }
      for (const extra of allowedEnvOrigins) {
        try {
          if (new URL(extra).origin === parsed.origin) return true;
        } catch {
          // ignore
        }
      }
      return false;
    } catch {
      return false;
    }
  };

  if (requestedOrigin && isAllowedOrigin(requestedOrigin)) {
    return new URL(requestedOrigin).origin;
  }
  if (envOriginRaw && isAllowedOrigin(envOriginRaw)) {
    return new URL(envOriginRaw).origin;
  }
  return PRODUCTION_APP_ORIGIN;
}

async function generateFirebasePasswordResetLink(params: {
  email: string;
  continueOrigin: string;
}): Promise<{ status: 'ok'; oobCode: string; oobLink: string } | { status: 'not_found' } | { status: 'unavailable'; reason: string }> {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) {
    return { status: 'unavailable', reason: 'Missing Firebase projectId.' };
  }
  const accessToken = await getOptionalServiceAccountTokenWithScopes([
    'https://www.googleapis.com/auth/identitytoolkit',
    'https://www.googleapis.com/auth/cloud-platform',
  ]);
  if (!accessToken) {
    return { status: 'unavailable', reason: 'Service Account credentials not configured.' };
  }

  const endpoint = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/accounts:sendOobCode`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requestType: 'PASSWORD_RESET',
        email: params.email,
        continueUrl: `${params.continueOrigin}/`,
        returnOobLink: true,
      }),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as {
      oobLink?: string;
      error?: { message?: string };
    };
    if (!res.ok) {
      const errMsg = String(data.error?.message || '').toUpperCase();
      if (errMsg.includes('EMAIL_NOT_FOUND') || errMsg.includes('USER_NOT_FOUND')) {
        return { status: 'not_found' };
      }
      return {
        status: 'unavailable',
        reason: data.error?.message || 'Unable to generate password reset link.',
      };
    }
    const rawLink = String(data.oobLink || '').trim();
    if (!rawLink) {
      return { status: 'unavailable', reason: 'Empty OOB link returned.' };
    }
    let oobCode = '';
    try {
      oobCode = new URL(rawLink).searchParams.get('oobCode') || '';
    } catch {
      oobCode = '';
    }
    return { status: 'ok', oobCode, oobLink: rawLink };
  } catch (err) {
    return {
      status: 'unavailable',
      reason: err instanceof Error ? err.message : 'Identity Toolkit request failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildBrandedPasswordResetEmailContent(params: {
  appName: string;
  senderName: string;
  recipientEmail: string;
  resetUrl: string;
  requestedAtIso: string;
}): { subject: string; text: string; html: string } {
  const brand = (params.senderName || params.appName || 'NEXUS CHAT PRO').trim().slice(0, 60);
  const appTitle = (params.appName || brand).trim().slice(0, 60);
  const safeBrand = escapeHtml(brand);
  const safeApp = escapeHtml(appTitle);
  const safeEmail = escapeHtml(params.recipientEmail);
  const safeUrl = escapeHtml(params.resetUrl);
  const safeTime = escapeHtml(params.requestedAtIso);

  const subject = `${brand} — Password Reset Request (পাসওয়ার্ড রিসেট আবেদন)`;

  const text = [
    `${brand} — Security & Account Recovery`,
    '',
    `Application: ${appTitle}`,
    `Applied For: Password Reset Request (পাসওয়ার্ড রিসেট আবেদন)`,
    `Account Email: ${params.recipientEmail}`,
    `Requested At: ${params.requestedAtIso}`,
    '',
    `We received a request to reset the password for your ${appTitle} account.`,
    'Open the secure link below to set a new password:',
    '',
    params.resetUrl,
    '',
    `If you did not request a password reset for ${appTitle}, you can safely ignore this email.`,
    '',
    `Thanks,`,
    `${brand} Support Team`,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${safeBrand} — Password Reset</title>
</head>
<body style="margin:0;padding:24px 12px;background:#090f15;font-family:Arial,Helvetica,sans-serif;color:#e9edef;">
  <div style="max-width:540px;margin:0 auto;background:#111b21;border:1px solid #222e35;border-radius:20px;overflow:hidden;">
    <div style="padding:20px 24px;background:linear-gradient(135deg,#0d261d 0%,#111b21 100%);border-bottom:1px solid #222e35;">
      <div style="display:inline-block;padding:4px 10px;border-radius:999px;background:rgba(37,211,102,0.16);color:#25d366;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">
        ${safeApp}
      </div>
      <h1 style="margin:12px 0 4px;font-size:20px;line-height:1.3;color:#ffffff;">
        Password Reset Request
      </h1>
      <p style="margin:0;font-size:13px;color:#aebac1;">
        Account Security &amp; Recovery Notice
      </p>
    </div>

    <div style="padding:24px;">
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#d1d7db;">
        We received a password reset request for your <strong style="color:#25d366;">${safeApp}</strong> account.
      </p>

      <div style="margin:0 0 20px;padding:14px 16px;border-radius:14px;background:#0b141a;border:1px solid #2a3942;font-size:13px;line-height:1.6;">
        <div style="color:#8696a0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px;">
          Application &amp; Request Details
        </div>
        <div style="margin-bottom:4px;"><strong style="color:#e9edef;">App Name:</strong> <span style="color:#25d366;font-weight:700;">${safeApp}</span></div>
        <div style="margin-bottom:4px;"><strong style="color:#e9edef;">Applied For:</strong> <span style="color:#e9edef;">Account Password Reset (পাসওয়ার্ড রিসেট আবেদন)</span></div>
        <div style="margin-bottom:4px;"><strong style="color:#e9edef;">Account Gmail:</strong> <span style="color:#aebac1;">${safeEmail}</span></div>
        <div><strong style="color:#e9edef;">Requested At:</strong> <span style="color:#aebac1;">${safeTime}</span></div>
      </div>

      <div style="text-align:center;margin:24px 0;">
        <a href="${safeUrl}" style="display:inline-block;padding:13px 28px;background:#25d366;color:#0b141a;text-decoration:none;border-radius:999px;font-weight:700;font-size:14px;">
          Reset ${safeApp} Password
        </a>
      </div>

      <p style="margin:0 0 10px;font-size:12px;line-height:1.5;color:#8696a0;">
        If the button does not work, copy and paste this link into your browser:
      </p>
      <p style="margin:0 0 18px;font-size:11px;line-height:1.5;word-break:break-all;color:#53bdeb;background:#0b141a;padding:10px 12px;border-radius:10px;border:1px solid #202c33;">
        ${safeUrl}
      </p>

      <p style="margin:0;font-size:12px;line-height:1.5;color:#8696a0;">
        If you didn&apos;t apply for a password reset on <strong>${safeApp}</strong>, please ignore this email—your account remains secure.
      </p>
    </div>

    <div style="padding:16px 24px;border-top:1px solid #222e35;background:#0b141a;font-size:12px;color:#8696a0;">
      Sent by <strong style="color:#e9edef;">${safeBrand}</strong> Support Team
    </div>
  </div>
</body>
</html>`;

  return { subject, text, html };
}

async function dispatchEmailViaConfiguredProvider(params: {
  to: string;
  senderName: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ ok: true; provider: MailProviderType } | { ok: false; error: string }> {
  const status = getAuthMailStatus();
  if (!status.emailTransportConfigured) {
    return { ok: false, error: 'No email transport configured.' };
  }

  const safeDisplayFrom = params.senderName.replace(/[\r\n"<>]/g, '').trim() || 'NEXUS CHAT PRO';

  if (status.provider === 'gmail_smtp') {
    const user = (process.env.GMAIL_SMTP_USER || '').trim();
    const pass = (process.env.GMAIL_SMTP_APP_PASSWORD || '').trim();
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass },
    });
    await transporter.sendMail({
      from: `"${safeDisplayFrom}" <${user}>`,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
    return { ok: true, provider: 'gmail_smtp' };
  }

  if (status.provider === 'custom_smtp') {
    const host = (process.env.SMTP_HOST || '').trim();
    const port = Number(process.env.SMTP_PORT || 587);
    const secure =
      process.env.SMTP_SECURE === 'true' || port === 465;
    const user = (process.env.SMTP_USER || '').trim();
    const pass = (process.env.SMTP_PASS || '').trim();
    const fromEmail = (process.env.SMTP_FROM || user).trim();
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });
    await transporter.sendMail({
      from: `"${safeDisplayFrom}" <${fromEmail}>`,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
    return { ok: true, provider: 'custom_smtp' };
  }

  if (status.provider === 'resend') {
    const apiKey = (process.env.RESEND_API_KEY || '').trim();
    const fromEmail = (process.env.RESEND_FROM || '').trim();
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${safeDisplayFrom} <${fromEmail}>`,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        html: params.html,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { ok: false, error: `Resend API error (${res.status}): ${errText.slice(0, 120)}` };
    }
    return { ok: true, provider: 'resend' };
  }

  return { ok: false, error: 'Unsupported mail provider.' };
}

export async function processBrandedForgotPasswordRequest(params: {
  email: string;
  appName: string;
  emailSenderName: string;
  requestedOrigin?: string;
}): Promise<{
  ok: true;
  mode: 'server_branded' | 'firebase_client';
  appName: string;
  purpose: string;
  provider?: MailProviderType;
}> {
  const mailStatus = getAuthMailStatus();
  const appName = (params.appName || 'NEXUS CHAT PRO').trim().slice(0, 60);
  const senderName = (params.emailSenderName || appName).trim().slice(0, 60);
  const purpose = 'Account Password Reset';

  if (!mailStatus.brandedResetReady) {
    return {
      ok: true,
      mode: 'firebase_client',
      appName,
      purpose,
    };
  }

  const safeOrigin = resolveSafePasswordResetOrigin(params.requestedOrigin);
  const linkResult = await generateFirebasePasswordResetLink({
    email: params.email,
    continueOrigin: safeOrigin,
  });

  if (linkResult.status === 'unavailable') {
    return {
      ok: true,
      mode: 'firebase_client',
      appName,
      purpose,
    };
  }

  // Neutral response on EMAIL_NOT_FOUND to avoid account enumeration
  if (linkResult.status === 'not_found') {
    return {
      ok: true,
      mode: 'server_branded',
      appName,
      purpose,
      provider: mailStatus.provider,
    };
  }

  const resetUrl = linkResult.oobCode
    ? `${safeOrigin}/?mode=resetPassword&oobCode=${encodeURIComponent(linkResult.oobCode)}&purpose=password_reset`
    : linkResult.oobLink;

  const requestedAtIso = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const emailContent = buildBrandedPasswordResetEmailContent({
    appName,
    senderName,
    recipientEmail: params.email,
    resetUrl,
    requestedAtIso,
  });

  const sent = await dispatchEmailViaConfiguredProvider({
    to: params.email,
    senderName,
    subject: emailContent.subject,
    text: emailContent.text,
    html: emailContent.html,
  });

  if (!sent.ok) {
    return {
      ok: true,
      mode: 'firebase_client',
      appName,
      purpose,
    };
  }

  return {
    ok: true,
    mode: 'server_branded',
    appName,
    purpose,
    provider: sent.provider,
  };
}

export async function sendTransactionalSystemEmail(params: {
  to: string;
  senderName?: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ ok: boolean; provider?: MailProviderType; error?: string }> {
  const recipient = String(params.to || '').trim();
  if (!recipient || !recipient.includes('@')) {
    return { ok: false, error: 'Invalid email recipient.' };
  }
  const res = await dispatchEmailViaConfiguredProvider({
    to: recipient,
    senderName: (params.senderName || 'NEXUS QUOTA GUARD').trim() || 'NEXUS QUOTA GUARD',
    subject: String(params.subject || 'NEXUS System Alert').slice(0, 180),
    text: String(params.text || ''),
    html: String(params.html || ''),
  });
  return res;
}
