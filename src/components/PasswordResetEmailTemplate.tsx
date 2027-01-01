import React from 'react';
import { KeyRound, Mail, ShieldCheck } from 'lucide-react';

export interface PasswordResetEmailTemplateProps {
  appName: string;
  senderName: string;
  recipientName?: string | null;
  recipientEmail?: string | null;
  resetLink?: string;
  supportEmail?: string;
  logoUrl?: string;
  compact?: boolean;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPasswordResetPlainText(params: {
  senderName: string;
  recipientName?: string | null;
  resetLink?: string;
}): string {
  const brand = (params.senderName || 'NEXUS CHAT PRO').trim();
  const cleanName = (params.recipientName || '').trim();
  const link = params.resetLink || '%LINK%';

  return [
    ...(cleanName ? [`Hi ${cleanName},`, ''] : []),
    `App Name: ${brand}`,
    `Applied For: Account Password Reset (পাসওয়ার্ড রিসেট আবেদন)`,
    '',
    `We received a request to reset your password for your ${brand} account.`,
    '',
    'Click the link below to set a new password:',
    '',
    link,
    '',
    `If you didn't request a password reset for ${brand}, you can safely ignore this email.`,
    '',
    'Thanks,',
    `${brand} Support Team`,
  ].join('\n');
}

export function buildPasswordResetHtml(params: {
  senderName: string;
  recipientName?: string | null;
  resetLink?: string;
}): string {
  const safeBrand = escapeHtml((params.senderName || 'NEXUS CHAT PRO').trim());
  const cleanName = (params.recipientName || '').trim();
  const safeName = cleanName ? escapeHtml(cleanName) : '';
  const safeLink = params.resetLink ? escapeHtml(params.resetLink) : '%LINK%';

  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#ffffff;color:#111B21;line-height:1.6;border:1px solid #e2e8f0;border-radius:16px;">
  <div style="display:inline-block;padding:4px 10px;border-radius:999px;background:#dcfce7;color:#15803d;font-size:11px;font-weight:700;margin-bottom:12px;">${safeBrand}</div>
  ${safeName ? `<p style="margin:0 0 12px;font-size:15px;">Hi <strong>${safeName}</strong>,</p>` : ''}
  <p style="margin:0 0 12px;font-size:14px;">We received a request to reset your password for your <strong>${safeBrand}</strong> account.</p>
  <div style="margin:12px 0 16px;padding:12px 14px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;font-size:13px;">
    <div><strong>App Name:</strong> ${safeBrand}</div>
    <div><strong>Applied For:</strong> Account Password Reset (পাসওয়ার্ড রিসেট আবেদন)</div>
  </div>
  <p style="margin:0 0 16px;font-size:14px;">Click the button below to reset your password.</p>
  <p style="margin:24px 0;">
    <a href="${safeLink}" style="display:inline-block;padding:12px 24px;background:#25D366;color:#0B141A;text-decoration:none;border-radius:999px;font-weight:700;font-size:14px;">Reset ${safeBrand} Password</a>
  </p>
  <p style="color:#54656F;font-size:13px;margin:0 0 16px;">If you didn't request a password reset for ${safeBrand}, you can safely ignore this email.</p>
  <p style="margin-top:20px;font-size:14px;">Thanks,<br/><strong>${safeBrand} Support Team</strong></p>
</div>`;
}

export const PasswordResetEmailTemplate: React.FC<PasswordResetEmailTemplateProps> = ({
  appName,
  senderName,
  recipientName,
  recipientEmail,
  resetLink = '%LINK%',
  supportEmail,
  logoUrl,
  compact = false,
}) => {
  const effectiveSender = (senderName || appName || 'NEXUS CHAT PRO').trim();
  const cleanRecipient = (recipientName || '').trim();

  return (
    <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
      {/* Envelope Header */}
      <div className="border-b border-[#222E35] pb-3 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={effectiveSender}
                className="w-5 h-5 rounded-md object-cover shrink-0"
              />
            ) : (
              <span className="w-5 h-5 rounded-md bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                <Mail className="w-3 h-3" />
              </span>
            )}
            <p className="text-xs text-[#E9EDEF] truncate">
              <span className="text-[#8696A0]">From: </span>
              <span className="font-bold text-[#25D366]">{effectiveSender}</span>{' '}
              <span className="text-[#8696A0] font-mono text-[11px]">
                &lt;support@nexuschat.app&gt;
              </span>
            </p>
          </div>
          <span className="text-[10px] font-mono text-[#8696A0]">Password Reset</span>
        </div>

        <p className="text-xs font-semibold text-[#E9EDEF]">
          {effectiveSender} — Password Reset Request
        </p>
        {recipientEmail && (
          <p className="text-[11px] text-[#8696A0] truncate">
            To: <span className="text-[#D1D7DB]">{cleanRecipient ? `${cleanRecipient} <${recipientEmail}>` : recipientEmail}</span>
          </p>
        )}
      </div>

      {/* Email Body Card */}
      <div
        className={`rounded-xl bg-[#111B21] border border-[#202C33] ${
          compact ? 'p-3.5 text-xs' : 'p-4 sm:p-5 text-xs sm:text-sm'
        } text-[#E9EDEF] space-y-3 leading-relaxed`}
      >
        <div className="flex items-center gap-2 pb-1 border-b border-[#202C33]/80">
          <span className="w-7 h-7 rounded-lg bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
            <KeyRound className="w-3.5 h-3.5" />
          </span>
          <span className="text-xs font-semibold text-[#E9EDEF] tracking-tight">
            {effectiveSender} Security
          </span>
        </div>

        {cleanRecipient && (
          <p className="font-medium text-[#E9EDEF]">
            Hi <span className="text-[#25D366] font-semibold">{cleanRecipient}</span>,
          </p>
        )}

        <p>
          We received a request to reset your password for your{' '}
          <span className="font-bold text-[#25D366]">{effectiveSender}</span> account.
        </p>

        <div className="rounded-lg bg-[#0B141A] border border-[#2A3942] px-3 py-2 text-[11px] space-y-1">
          <div>
            <span className="text-[#8696A0]">App Name: </span>
            <span className="font-semibold text-[#25D366]">{effectiveSender}</span>
          </div>
          <div>
            <span className="text-[#8696A0]">Applied For: </span>
            <span className="font-semibold text-[#E9EDEF]">Account Password Reset (পাসওয়ার্ড রিসেট আবেদন)</span>
          </div>
        </div>

        <p>Click the button below to reset your password.</p>

        <div className="py-1">
          {resetLink && resetLink !== '%LINK%' ? (
            <a
              href={resetLink}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold shadow-sm transition-transform active:scale-95"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Reset {effectiveSender} Password</span>
            </a>
          ) : (
            <span className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-bold shadow-sm">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Reset {effectiveSender} Password</span>
            </span>
          )}
        </div>

        <p className="text-[#8696A0] text-xs">
          If you didn&apos;t request a password reset for {effectiveSender}, you can safely ignore this email.
        </p>

        <div className="pt-1 border-t border-[#202C33]/70">
          <p>
            Thanks,
            <br />
            <span className="font-semibold text-[#E9EDEF]">
              {effectiveSender} Support Team
            </span>
          </p>
          {supportEmail && (
            <p className="text-[11px] text-[#8696A0] mt-1">Need help? {supportEmail}</p>
          )}
        </div>
      </div>
    </div>
  );
};
