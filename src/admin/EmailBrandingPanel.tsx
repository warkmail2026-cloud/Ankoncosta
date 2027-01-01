import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Info,
  KeyRound,
  Loader2,
  Mail,
  MailCheck,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { AppBrandingConfig, SystemConfig } from '../types';
import { saveAppBrandingToFirestore } from '../services/featureService';
import { AuthMailStatusResponse, fetchAuthMailStatus } from '../services/authMailService';
import {
  PasswordResetEmailTemplate,
  buildPasswordResetHtml,
  buildPasswordResetPlainText,
} from '../components/PasswordResetEmailTemplate';

interface EmailBrandingPanelProps {
  systemConfig: SystemConfig;
  branding: AppBrandingConfig;
  canManageConfig: boolean;
  onSaveSystemConfig: (nextConfig: SystemConfig) => Promise<void>;
  onAuditLog: (action: string, target: string, details: string) => Promise<void>;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const EmailBrandingPanel: React.FC<EmailBrandingPanelProps> = ({
  systemConfig,
  branding,
  canManageConfig,
  onSaveSystemConfig,
  onAuditLog,
}) => {
  const savedSenderName = (
    systemConfig.emailSenderName ||
    branding.emailSenderName ||
    branding.appName ||
    systemConfig.appName ||
    'NEXUS CHAT PRO'
  ).trim();

  const [senderName, setSenderName] = useState(savedSenderName);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [saveError, setSaveError] = useState('');
  const [previewType, setPreviewType] = useState<'reset' | 'verify'>('reset');
  const [previewRecipientName, setPreviewRecipientName] = useState('');
  const [copiedMode, setCopiedMode] = useState<'text' | 'html' | null>(null);
  const [mailStatus, setMailStatus] = useState<AuthMailStatusResponse | null>(null);

  useEffect(() => {
    setSenderName(savedSenderName);
  }, [savedSenderName]);

  useEffect(() => {
    void fetchAuthMailStatus().then(setMailStatus);
  }, []);

  const effectiveName = (senderName || branding.appName || 'NEXUS CHAT PRO').trim().slice(0, 60);
  const hasUnsaved = senderName.trim() !== savedSenderName;

  const plainTextTemplate = useMemo(() => {
    if (previewType === 'reset') {
      return buildPasswordResetPlainText({
        senderName: effectiveName,
        recipientName: previewRecipientName,
      });
    }
    return [
      `Verify your email address for your ${effectiveName} account.`,
      '',
      'Click the link below to verify your email address:',
      '',
      '%LINK%',
      '',
      "If you didn't create this account, you can safely ignore this email.",
      '',
      'Thanks,',
      `${effectiveName} Support Team`,
    ].join('\n');
  }, [effectiveName, previewType, previewRecipientName]);

  const firebaseHtmlTemplate = useMemo(() => {
    const safeName = escapeHtml(effectiveName);
    if (previewType === 'reset') {
      return buildPasswordResetHtml({
        senderName: effectiveName,
        recipientName: previewRecipientName,
      });
    }
    return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#111B21;line-height:1.6;">
  <p>Hello,</p>
  <p>Follow this link to verify your email address for your <strong>${safeName}</strong> account.</p>
  <p style="margin:24px 0;">
    <a href="%LINK%" style="display:inline-block;padding:12px 24px;background:#25D366;color:#0B141A;text-decoration:none;border-radius:999px;font-weight:700;">Verify Email Address</a>
  </p>
  <p style="color:#54656F;font-size:13px;">If you didn't ask to verify this address, you can safely ignore this email.</p>
  <p style="margin-top:24px;">Thanks,<br/><strong>${safeName} Support Team</strong></p>
</div>`;
  }, [effectiveName, previewType, previewRecipientName]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageConfig || saving) return;

    const cleanName = senderName.trim().slice(0, 60);
    if (!cleanName) {
      setSaveError('Email Sender Name cannot be empty.');
      return;
    }

    setSaving(true);
    setSaveError('');
    setSaveMsg('');
    try {
      const nextSystemConfig: SystemConfig = {
        ...systemConfig,
        emailSenderName: cleanName,
      };
      await onSaveSystemConfig(nextSystemConfig);
      await saveAppBrandingToFirestore({
        ...branding,
        emailSenderName: cleanName,
      });
      await onAuditLog(
        'update_email_branding',
        'app_config/system',
        `Updated Email Sender Name to "${cleanName}"`
      );
      setSaveMsg('Email branding saved to SystemConfig and synced across auth screens.');
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Failed to save Email Branding Settings.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (mode: 'text' | 'html') => {
    try {
      await navigator.clipboard.writeText(
        mode === 'html' ? firebaseHtmlTemplate : plainTextTemplate
      );
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      setSaveError('Clipboard permission denied in this browser.');
    }
  };

  return (
    <div className="max-w-5xl space-y-5">
      {/* Header Banner */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center text-[#25D366] shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-display font-bold text-[#E9EDEF]">
                Email Branding Settings
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#25D366]/15 text-[#25D366]">
                <ShieldCheck className="w-3 h-3" />
                Admin / Super Admin
              </span>
            </div>
            <p className="text-xs text-[#8696A0] mt-1 leading-relaxed">
              Control the application sender identity shown in verification flows, password reset
              messages, and email templates stored in Firestore <span className="font-mono text-[#E9EDEF]">SystemConfig</span>.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Form Card */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-5 rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4"
        >
          <div>
            <label
              htmlFor="email-sender-name-input"
              className="block text-xs font-semibold text-[#E9EDEF] mb-1.5"
            >
              Email Sender Name
            </label>
            <input
              id="email-sender-name-input"
              type="text"
              maxLength={60}
              disabled={!canManageConfig || saving}
              value={senderName}
              onChange={(e) => {
                setSenderName(e.target.value);
                setSaveMsg('');
                setSaveError('');
              }}
              placeholder="e.g. NEXUS CHAT PRO"
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder:text-[#8696A0]/60 focus:outline-none focus:ring-2 focus:ring-[#25D366] disabled:opacity-60"
            />
            <div className="flex items-center justify-between text-[11px] text-[#8696A0] mt-1.5">
              <span>Replaces default app label in emails &amp; auth screens</span>
              <span className="tabular-nums">{senderName.trim().length}/60</span>
            </div>
          </div>

          <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3.5 text-xs space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 font-semibold text-[#E9EDEF]">
                <Info className="w-3.5 h-3.5 text-[#53BDEB] shrink-0" />
                <span>Branded Gmail Reset Delivery Status</span>
              </div>
              {mailStatus && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    mailStatus.brandedResetReady
                      ? 'bg-[#25D366]/15 text-[#25D366]'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {mailStatus.brandedResetReady
                    ? `Active (${mailStatus.provider})`
                    : 'Firebase Auth Fallback'}
                </span>
              )}
            </div>
            <p className="text-[#8696A0] leading-relaxed">
              {mailStatus?.brandedResetReady ? (
                <>
                  Custom branded password reset emails are active from{' '}
                  <span className="font-mono text-[#E9EDEF]">{mailStatus.fromAddressMasked}</span> and
                  automatically include your app name and password reset request purpose.
                </>
              ) : (
                <>
                  Forgot-password currently uses Firebase Auth&apos;s built-in email delivery. To send
                  100% custom-branded Gmail emails directly from your server showing{' '}
                  <span className="text-[#E9EDEF] font-semibold">{effectiveName}</span> and request purpose,
                  configure <span className="font-mono text-[#E9EDEF]">GMAIL_SMTP_USER</span> +{' '}
                  <span className="font-mono text-[#E9EDEF]">GMAIL_SMTP_APP_PASSWORD</span> (or SMTP/Resend)
                  and <span className="font-mono text-[#E9EDEF]">FIREBASE_SERVICE_ACCOUNT_JSON</span> in
                  server/Netlify env vars — or paste the HTML template on the right into Firebase Console &rarr; Authentication &rarr; Templates.
                </>
              )}
            </p>
          </div>

          {saveMsg && (
            <div className="rounded-xl bg-[#25D366]/10 border border-[#25D366]/30 p-3 text-xs text-[#25D366] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{saveMsg}</span>
            </div>
          )}

          {saveError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-300">
              {saveError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={!canManageConfig || saving || !senderName.trim()}
              className="flex-1 min-w-[140px] h-10 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>{saving ? 'Saving...' : 'Save'}</span>
            </button>

            <button
              type="button"
              disabled={!canManageConfig || saving || !hasUnsaved}
              onClick={() => {
                setSenderName(savedSenderName);
                setSaveMsg('');
                setSaveError('');
              }}
              className="h-10 px-3.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] disabled:opacity-40 text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>

          {!canManageConfig && (
            <p className="text-[11px] text-amber-400">
              Read-only mode: only authorized Admins or Super Admins can modify Email Branding Settings.
            </p>
          )}
        </form>

        {/* Live Gmail / Email Template Preview */}
        <div className="lg:col-span-7 rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
                Live Gmail Message Preview
              </h3>
              <p className="text-[11px] text-[#8696A0]">
                Preview updates live as you edit Email Sender Name
              </p>
            </div>

            <div className="inline-flex p-1 rounded-xl bg-[#0B141A] border border-[#222E35]">
              <button
                type="button"
                onClick={() => setPreviewType('reset')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  previewType === 'reset'
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Password Reset</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewType('verify')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  previewType === 'verify'
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                <MailCheck className="w-3.5 h-3.5" />
                <span>Email Verification</span>
              </button>
            </div>
          </div>

          {previewType === 'reset' && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <label
                htmlFor="preview-recipient-name"
                className="text-[11px] font-medium text-[#8696A0] shrink-0"
              >
                Sample user name:
              </label>
              <input
                id="preview-recipient-name"
                type="text"
                maxLength={50}
                value={previewRecipientName}
                onChange={(e) => setPreviewRecipientName(e.target.value)}
                placeholder="Optional (e.g. Alex Rahman)"
                className="flex-1 h-8 px-3 rounded-lg bg-[#0B141A] border border-[#222E35] text-xs text-[#E9EDEF] placeholder:text-[#8696A0]/60 focus:outline-none focus:ring-1 focus:ring-[#25D366]"
              />
            </div>
          )}

          {/* Inbox Envelope Header & Body */}
          {previewType === 'reset' ? (
            <PasswordResetEmailTemplate
              appName={branding.appName || systemConfig.appName}
              senderName={effectiveName}
              recipientName={previewRecipientName}
              supportEmail={branding.supportEmail}
              logoUrl={branding.logoUrl}
            />
          ) : (
            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-4 space-y-3">
              <div className="border-b border-[#222E35] pb-3 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-[#E9EDEF]">
                    <span className="text-[#8696A0]">From: </span>
                    <span className="font-bold text-[#25D366]">{effectiveName}</span>{' '}
                    <span className="text-[#8696A0] font-mono text-[11px]">
                      &lt;noreply@firebaseapp.com&gt;
                    </span>
                  </p>
                  <span className="text-[10px] font-mono text-[#8696A0]">Just now</span>
                </div>
                <p className="text-xs font-semibold text-[#E9EDEF]">
                  Verify your email for {effectiveName}
                </p>
              </div>

              <div className="rounded-xl bg-[#111B21] border border-[#202C33] p-4 sm:p-5 text-xs sm:text-sm text-[#E9EDEF] space-y-3 leading-relaxed">
                <p>
                  Follow the link below to verify your email address for your{' '}
                  <span className="font-bold text-[#25D366]">{effectiveName}</span> account.
                </p>
                <div className="py-1">
                  <span className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-bold shadow-sm">
                    Verify Email Address
                  </span>
                </div>
                <p className="text-[#8696A0] text-xs">
                  If you didn&apos;t ask to verify this address, you can safely ignore this email.
                </p>
                <p className="pt-1">
                  Thanks,
                  <br />
                  <span className="font-semibold text-[#E9EDEF]">
                    {effectiveName} Support Team
                  </span>
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy('text')}
              className="h-9 px-3.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5 transition-colors"
            >
              {copiedMode === 'text' ? (
                <Check className="w-3.5 h-3.5 text-[#25D366]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#8696A0]" />
              )}
              <span>{copiedMode === 'text' ? 'Copied Text' : 'Copy Template Text'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopy('html')}
              className="h-9 px-3.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5 transition-colors"
            >
              {copiedMode === 'html' ? (
                <Check className="w-3.5 h-3.5 text-[#25D366]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#8696A0]" />
              )}
              <span>{copiedMode === 'html' ? 'Copied HTML' : 'Copy Firebase HTML'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
