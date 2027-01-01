import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  ExternalLink,
  Eye,
  History,
  Info,
  Loader2,
  Lock,
  MessageSquare,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  AdminSectionId,
  SystemConfig,
  WelcomeNoticeConfig,
} from '../types';
import {
  AiAdminActivityEntry,
  AiAdminCatalogResponse,
  AiAdminDiagnosticsReport,
  AiAdminMissingFeatureInfo,
  AiAdminProposedChange,
  AiAdminSettingCardMeta,
  AiAdminSettingFieldMeta,
  AiAdminSettingId,
  applyAiAdminServerSetting,
  buildClientSettingsSnapshot,
  fetchAiAdminCatalog,
  fetchAiAdminDiagnostics,
  fetchAiAdminHistory,
  logAiAdminClientChange,
  sendAiAdminChat,
} from '../services/aiAdminControlService';
import { saveWelcomeNoticeToFirestore } from '../services/welcomeNoticeService';

type PanelTab = 'chat' | 'finder' | 'features' | 'preview' | 'history' | 'diagnostics';

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestampMs: number;
  matchedSettingIds?: AiAdminSettingId[];
  proposedChanges?: AiAdminProposedChange[];
  missingFeature?: AiAdminMissingFeatureInfo | null;
  openPreviewFor?: AiAdminSettingId | null;
  diagnosticRequested?: boolean;
  meta?: string;
  isError?: boolean;
}

export interface NexusAiAdminPanelProps {
  systemConfig: SystemConfig;
  welcomeNotice: WelcomeNoticeConfig;
  adminUid: string;
  adminEmail: string;
  onSaveSystemConfig: (next: SystemConfig) => Promise<void>;
  onNavigateSection: (sectionId: AdminSectionId) => void;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void> | void;
  onOpenFullAiFinder?: (initialQuery?: string) => void;
}

const QUICK_PROMPTS = [
  'Push Notification setting দেখাও।',
  'Subscription system চালু করো।',
  'Show Harassment AI 2.0 settings',
  'Maintenance mode দেখাও',
  'Welcome Notice popup preview দেখাও',
  'Run Firebase & permission diagnostics',
];

function formatVal(val: unknown): string {
  if (typeof val === 'boolean') return val ? 'ON' : 'OFF';
  if (val === null || val === undefined || val === '') return '(empty)';
  return String(val);
}

function getStatusBadge(card: AiAdminSettingCardMeta, values: Record<string, unknown>): { label: string; active: boolean } {
  const primaryField = card.fields.find((f) => f.type === 'boolean');
  if (!primaryField) return { label: 'Configured', active: true };
  const val = Boolean(values[primaryField.key]);
  return { label: val ? 'ON' : 'OFF', active: val };
}

const FeatureLivePreviewCard: React.FC<{
  settingId: AiAdminSettingId;
  values: Record<string, unknown>;
  onApply?: () => void;
  onCancel?: () => void;
  hasPendingChanges?: boolean;
  saving?: boolean;
}> = ({ settingId, values, onApply, onCancel, hasPendingChanges, saving }) => {
  if (settingId === 'welcome_notice') {
    const theme = String(values.theme || 'emerald');
    const accent =
      theme === 'amber'
        ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
        : theme === 'ocean'
          ? 'border-sky-500/50 bg-sky-500/10 text-sky-300'
          : theme === 'midnight'
            ? 'border-slate-500/50 bg-slate-800/80 text-slate-200'
            : 'border-[#25D366]/50 bg-[#25D366]/10 text-[#25D366]';
    const animClass =
      values.animationStyle === 'fade'
        ? 'animate-fade-in'
        : values.animationStyle === 'slide'
          ? 'transition-transform duration-300'
          : 'transition-all duration-300';
    return (
      <div className={`rounded-2xl border border-[#2A3942] bg-[#0B141A] p-4 space-y-3 ${animClass}`}>
        <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#8696A0]">
          <span className="flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-[#25D366]" /> User View Preview · Welcome Popup
          </span>
          <span className={values.enabled ? 'text-[#25D366] font-semibold' : 'text-amber-400 font-semibold'}>
            {values.enabled ? 'VISIBLE TO USERS' : 'HIDDEN (OFF)'}
          </span>
        </div>
        <div className="mx-auto max-w-xs rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 shadow-2xl space-y-3">
          {String(values.badgeText || '').trim() && (
            <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${accent}`}>
              {String(values.badgeText)}
            </span>
          )}
          <h4 className="text-sm font-bold text-[#E9EDEF]">
            {String(values.title || 'Welcome to NEXUS CHAT PRO')}
          </h4>
          <p className="text-xs text-[#8696A0] leading-relaxed">
            {String(values.message || 'Enjoy secure messaging, communities, and AI features.')}
          </p>
          <div className="pt-1 flex justify-end">
            <span className="px-3.5 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold">
              {String(values.ctaLabel || 'Got it')}
            </span>
          </div>
        </div>
        {(onApply || onCancel) && (
          <div className="flex items-center justify-end gap-2 pt-1">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="px-3 py-1.5 rounded-xl border border-[#2A3942] text-xs text-[#8696A0] hover:text-[#E9EDEF]"
              >
                Cancel
              </button>
            )}
            {onApply && hasPendingChanges && (
              <button
                type="button"
                disabled={saving}
                onClick={onApply}
                className="px-3.5 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Apply Changes
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  if (settingId === 'maintenance_mode') {
    return (
      <div className="rounded-2xl border border-[#2A3942] bg-[#0B141A] p-4 space-y-3">
        <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#8696A0]">
          <span className="flex items-center gap-1.5"><Eye className="w-3.5 h-3.5 text-[#25D366]" /> User View Preview · Maintenance Screen</span>
          <span className={values.maintenanceMode ? 'text-rose-400 font-semibold' : 'text-[#25D366] font-semibold'}>
            {values.maintenanceMode ? 'APP LOCKED' : 'APP ONLINE'}
          </span>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-center space-y-2">
          <Wrench className="w-6 h-6 text-amber-300 mx-auto" />
          <p className="text-sm font-bold text-[#E9EDEF]">
            {String(values.maintenanceTitle || 'Scheduled Maintenance')}
          </p>
          <p className="text-xs text-[#AEB9C0]">
            {String(values.maintenanceMessage || 'We are upgrading NEXUS CHAT PRO. Please check back soon.')}
          </p>
          {String(values.maintenanceWindow || '').trim() && (
            <p className="text-[11px] text-amber-300 font-medium">Window: {String(values.maintenanceWindow)}</p>
          )}
        </div>
        {(onApply || onCancel) && (
          <div className="flex items-center justify-end gap-2">
            {onCancel && <button type="button" onClick={onCancel} className="px-3 py-1.5 rounded-xl border border-[#2A3942] text-xs text-[#8696A0]">Cancel</button>}
            {onApply && hasPendingChanges && (
              <button type="button" disabled={saving} onClick={onApply} className="px-3.5 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" /> Apply Changes
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  if (settingId === 'subscription_billing') {
    const live = Boolean(values.paymentSystemEnabled);
    return (
      <div className="rounded-2xl border border-[#2A3942] bg-[#0B141A] p-4 space-y-3">
        <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#8696A0]">
          <span className="flex items-center gap-1.5"><Eye className="w-3.5 h-3.5 text-[#25D366]" /> User View Preview · Subscription Checkout</span>
          <span className={live ? 'text-[#25D366] font-semibold' : 'text-amber-300 font-semibold'}>
            {live ? 'LIVE CHECKOUT' : 'PREPARATION MODE'}
          </span>
        </div>
        {live ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              { name: 'Blue Badge', on: values.blue_badge_enabled, price: values.blue_badge_monthly },
              { name: 'Pro', on: values.paid_enabled, price: values.paid_monthly },
              { name: 'VIP', on: values.vip_enabled, price: values.vip_monthly },
            ].map((p) => (
              <div key={p.name} className={`rounded-xl border p-3 ${p.on ? 'border-[#25D366]/40 bg-[#111B21]' : 'border-[#222E35] bg-[#0F171C] opacity-50'}`}>
                <p className="text-xs font-bold text-[#E9EDEF]">{p.name}</p>
                <p className="text-sm font-bold text-[#25D366] mt-1">৳{String(p.price ?? 0)}<span className="text-[10px] text-[#8696A0] font-normal">/mo</span></p>
                <p className="text-[10px] text-[#8696A0] mt-1">{p.on ? 'Available to users' : 'Hidden'}</p>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-center gap-2">
            <CreditCard className="w-4 h-4 shrink-0" />
            <span>{String(values.preparationNotice || 'Subscriptions are currently in Preparation Mode.')}</span>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8696A0]">
          <span>Channels: {values.bkash_enabled ? 'bKash ON' : 'bKash OFF'} · {values.nagad_enabled ? 'Nagad ON' : 'Nagad OFF'}</span>
          <div className="flex items-center gap-2">
            {onCancel && <button type="button" onClick={onCancel} className="px-3 py-1.5 rounded-xl border border-[#2A3942] text-xs text-[#8696A0]">Cancel</button>}
            {onApply && hasPendingChanges && (
              <button type="button" disabled={saving} onClick={onApply} className="px-3.5 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold">
                Apply Changes
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (settingId === 'push_notifications') {
    return (
      <div className="rounded-2xl border border-[#2A3942] bg-[#0B141A] p-4 space-y-3">
        <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#8696A0]">
          <span className="flex items-center gap-1.5"><Eye className="w-3.5 h-3.5 text-[#25D366]" /> User View Preview · Push Notification</span>
          <span className={values.enabled ? 'text-[#25D366] font-semibold' : 'text-rose-400 font-semibold'}>
            {values.enabled ? 'ACTIVE' : 'PAUSED'}
          </span>
        </div>
        <div className="max-w-sm rounded-2xl bg-[#202C33] border border-[#25D366]/30 p-3 flex items-start gap-3 shadow-lg">
          <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[#E9EDEF]">NEXUS CHAT PRO</p>
            <p className="text-[11px] text-[#AEB9C0] truncate">
              {values.enabled ? 'New message or admin alert delivered in real time.' : 'Global notifications are currently paused by Admin.'}
            </p>
            <p className="text-[10px] text-[#8696A0] mt-1">
              DND Respect: {values.quietHoursRespectUserDnd ? 'ON' : 'OFF'} · Retention: {String(values.retentionDays ?? 30)}d
            </p>
          </div>
        </div>
        {(onApply || onCancel) && (
          <div className="flex items-center justify-end gap-2">
            {onCancel && <button type="button" onClick={onCancel} className="px-3 py-1.5 rounded-xl border border-[#2A3942] text-xs text-[#8696A0]">Cancel</button>}
            {onApply && hasPendingChanges && (
              <button type="button" disabled={saving} onClick={onApply} className="px-3.5 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold">Apply Changes</button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[#2A3942] bg-[#0B141A] p-4 space-y-2">
      <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#8696A0]">
        <span className="flex items-center gap-1.5"><Eye className="w-3.5 h-3.5 text-[#25D366]" /> Live Config Snapshot (Read-Only Preview)</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {Object.entries(values).slice(0, 6).map(([k, v]) => (
          <div key={k} className="rounded-xl bg-[#111B21] border border-[#222E35] p-2.5">
            <p className="text-[10px] text-[#8696A0] truncate">{k}</p>
            <p className={`text-xs font-bold mt-0.5 ${typeof v === 'boolean' ? (v ? 'text-[#25D366]' : 'text-slate-400') : 'text-[#E9EDEF]'}`}>
              {formatVal(v)}
            </p>
          </div>
        ))}
      </div>
      {(onApply || onCancel) && (
        <div className="flex items-center justify-end gap-2 pt-1">
          {onCancel && <button type="button" onClick={onCancel} className="px-3 py-1.5 rounded-xl border border-[#2A3942] text-xs text-[#8696A0]">Cancel</button>}
          {onApply && hasPendingChanges && (
            <button type="button" disabled={saving} onClick={onApply} className="px-3.5 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold">Apply Changes</button>
          )}
        </div>
      )}
    </div>
  );
};

interface InteractiveSettingCardProps {
  card: AiAdminSettingCardMeta;
  liveValues: Record<string, unknown>;
  initialProposed?: AiAdminProposedChange[];
  defaultOpenPreview?: boolean;
  defaultExpanded?: boolean;
  onSave: (card: AiAdminSettingCardMeta, patch: Record<string, unknown>, confirmed: boolean) => Promise<{ ok: boolean; warning?: string; error?: string }>;
  onNavigateSection: (sectionId: AdminSectionId) => void;
}

const InteractiveSettingCard: React.FC<InteractiveSettingCardProps> = ({
  card,
  liveValues,
  initialProposed,
  defaultOpenPreview = false,
  defaultExpanded = true,
  onSave,
  onNavigateSection,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [showPreview, setShowPreview] = useState(defaultOpenPreview);
  const [draft, setDraft] = useState<Record<string, unknown>>(() => {
    const base = { ...liveValues };
    for (const p of initialProposed || []) {
      if (p.settingId === card.id) {
        base[p.fieldKey] = p.proposedValue;
      }
    }
    return base;
  });
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warning' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setDraft((prev) => {
      const next = { ...liveValues };
      for (const p of initialProposed || []) {
        if (p.settingId === card.id && !(p.fieldKey in prev)) {
          next[p.fieldKey] = p.proposedValue;
        }
      }
      return next;
    });
  }, [liveValues, card.id, initialProposed]);

  const diff = useMemo(() => {
    const changed: Array<{ field: AiAdminSettingFieldMeta; before: unknown; after: unknown }> = [];
    for (const field of card.fields) {
      const before = liveValues[field.key];
      const after = draft[field.key];
      if (after !== undefined && JSON.stringify(before) !== JSON.stringify(after)) {
        changed.push({ field, before, after });
      }
    }
    return changed;
  }, [card.fields, liveValues, draft]);

  const status = getStatusBadge(card, liveValues);
  const needsConfirm = card.sensitive || diff.some((d) => d.field.sensitive);

  const handleSaveClick = async (confirmed = false) => {
    if (diff.length === 0) return;
    if (needsConfirm && !confirmed) {
      setConfirmOpen(true);
      return;
    }
    setConfirmOpen(false);
    setSaving(true);
    setFeedback(null);
    const patch: Record<string, unknown> = {};
    for (const d of diff) patch[d.field.key] = d.after;
    const res = await onSave(card, patch, confirmed || !needsConfirm);
    setSaving(false);
    if (res.ok) {
      setFeedback({
        type: res.warning ? 'warning' : 'ok',
        text: res.warning ? `Saved (${res.warning})` : 'Changes saved to live system.',
      });
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to save changes.' });
    }
  };

  return (
    <div className="rounded-2xl bg-[#111B21] border border-[#25D366]/25 overflow-hidden shadow-xl">
      <div className="p-4 flex flex-wrap items-start justify-between gap-3 bg-[#162229]/70 border-b border-[#222E35]">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-bold text-[#E9EDEF]">{card.title}</h4>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                status.active ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-slate-600/25 text-slate-300'
              }`}
            >
              {status.label}
            </span>
            {card.sensitive && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-amber-500/15 text-amber-300">
                <Lock className="w-2.5 h-2.5" /> Protected
              </span>
            )}
          </div>
          <p className="text-xs text-[#8696A0] mt-1">{card.summary}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="px-2.5 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] text-[11px] font-semibold flex items-center gap-1"
          >
            <Eye className="w-3.5 h-3.5 text-[#25D366]" /> Preview
          </button>
          <button
            type="button"
            onClick={() => onNavigateSection(card.adminSectionId as AdminSectionId)}
            className="px-2.5 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#AEB9C0] text-[11px] font-semibold flex items-center gap-1"
          >
            Full Config <ArrowRight className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="p-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#8696A0]"
            aria-label="Toggle configuration panel"
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {showPreview && (
        <div className="p-3 bg-[#0B141A]/80 border-b border-[#222E35]">
          <FeatureLivePreviewCard
            settingId={card.id}
            values={draft}
            hasPendingChanges={diff.length > 0}
            saving={saving}
            onApply={() => void handleSaveClick(false)}
            onCancel={() => setShowPreview(false)}
          />
        </div>
      )}

      {expanded && (
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {card.fields.map((field) => {
              const val = draft[field.key];
              if (field.type === 'boolean') {
                const checked = Boolean(val);
                return (
                  <button
                    key={field.key}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, [field.key]: !checked }))}
                    className={`flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition-colors ${
                      checked
                        ? 'border-[#25D366]/40 bg-[#25D366]/8'
                        : 'border-[#222E35] bg-[#0B141A]/60 hover:border-[#2A3942]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#E9EDEF]">{field.label}</p>
                      {field.description && (
                        <p className="text-[11px] text-[#8696A0] mt-0.5">{field.description}</p>
                      )}
                    </div>
                    <span
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                        checked ? 'bg-[#25D366] justify-end' : 'bg-[#2A3942] justify-start'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-white shadow" />
                    </span>
                  </button>
                );
              }
              if (field.type === 'select') {
                return (
                  <div key={field.key} className="p-3 rounded-xl border border-[#222E35] bg-[#0B141A]/60">
                    <label className="block text-[11px] font-semibold text-[#AEB9C0] mb-1.5">
                      {field.label}
                    </label>
                    <select
                      value={String(val ?? field.options?.[0]?.value ?? '')}
                      onChange={(e) => setDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      className="w-full h-9 px-3 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    >
                      {(field.options || []).map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                );
              }
              if (field.type === 'number') {
                return (
                  <div key={field.key} className="p-3 rounded-xl border border-[#222E35] bg-[#0B141A]/60">
                    <label className="block text-[11px] font-semibold text-[#AEB9C0] mb-1.5">
                      {field.label} {field.unit ? `(${field.unit})` : ''}
                    </label>
                    <input
                      type="number"
                      min={field.min}
                      max={field.max}
                      step={field.step || 1}
                      value={Number(val ?? field.min ?? 0)}
                      onChange={(e) => setDraft((prev) => ({ ...prev, [field.key]: Number(e.target.value) }))}
                      className="w-full h-9 px-3 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                  </div>
                );
              }
              if (field.type === 'textarea') {
                return (
                  <div key={field.key} className="md:col-span-2 p-3 rounded-xl border border-[#222E35] bg-[#0B141A]/60">
                    <label className="block text-[11px] font-semibold text-[#AEB9C0] mb-1.5">
                      {field.label}
                    </label>
                    <textarea
                      rows={2}
                      value={String(val ?? '')}
                      onChange={(e) => setDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      className="w-full p-2.5 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
                    />
                  </div>
                );
              }
              return (
                <div key={field.key} className="p-3 rounded-xl border border-[#222E35] bg-[#0B141A]/60">
                  <label className="block text-[11px] font-semibold text-[#AEB9C0] mb-1.5">
                    {field.label}
                  </label>
                  <input
                    type="text"
                    value={String(val ?? '')}
                    onChange={(e) => setDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                  />
                </div>
              );
            })}
          </div>

          {diff.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-1.5">
              <p className="text-[11px] font-bold text-amber-300 uppercase tracking-wider">
                Before / After Comparison ({diff.length} change{diff.length === 1 ? '' : 's'})
              </p>
              <div className="space-y-1">
                {diff.map((d) => (
                  <div key={d.field.key} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-[#AEB9C0] font-medium">{d.field.label}:</span>
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 line-through">{formatVal(d.before)}</span>
                    <ArrowRight className="w-3 h-3 text-[#8696A0]" />
                    <span className="px-1.5 py-0.5 rounded bg-[#25D366]/15 text-[#25D366] font-semibold">{formatVal(d.after)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {confirmOpen && (
            <div className="rounded-xl border border-amber-400/50 bg-[#1B2429] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <p className="text-xs text-amber-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Apply {diff.length} sensitive change(s) to live production settings?
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  className="px-3 py-1.5 rounded-lg border border-[#2A3942] text-xs text-[#8696A0]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveClick(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-amber-400 text-[#0B141A] text-xs font-bold"
                >
                  Confirm & Apply
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-xl px-3 py-2 text-xs flex items-center gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/30'
                  : feedback.type === 'warning'
                    ? 'bg-amber-500/15 text-amber-200 border border-amber-500/30'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
              }`}
            >
              {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
              <span className="flex-1">{feedback.text}</span>
              <button type="button" onClick={() => setFeedback(null)}><X className="w-3.5 h-3.5" /></button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-[#8696A0]">
              Source: {card.storageSource.replace(/_/g, ' ')}
            </span>
            <div className="flex items-center gap-2">
              {diff.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft({ ...liveValues });
                    setConfirmOpen(false);
                    setFeedback(null);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-[#2A3942] text-xs text-[#AEB9C0] hover:text-white"
                >
                  Reset
                </button>
              )}
              <button
                type="button"
                disabled={diff.length === 0 || saving}
                onClick={() => void handleSaveClick(false)}
                className="px-4 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-40 text-[#0B141A] text-xs font-bold flex items-center gap-1.5"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const DiagnosticsBlock: React.FC<{
  report: AiAdminDiagnosticsReport | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
}> = ({ report, loading, error, onRefresh }) => (
  <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#25D366]" />
          Firebase Owner Access & Production Diagnostics
        </h3>
        <p className="text-xs text-[#8696A0] mt-0.5">
          {report
            ? `Project: ${report.projectId} · DB: ${report.firestoreDatabaseId} · Checked ${new Date(report.checkedAtMs).toLocaleTimeString()}`
            : 'Live probe of Auth, Firestore, Storage, Admin SDK, Push/VAPID, Gemini AI, and Netlify routing.'}
        </p>
      </div>
      <button
        type="button"
        onClick={onRefresh}
        disabled={loading}
        className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5 disabled:opacity-60"
      >
        <RefreshCw className={`w-3.5 h-3.5 text-[#25D366] ${loading ? 'animate-spin' : ''}`} />
        Run Live Check
      </button>
    </div>

    {error && (
      <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-300">
        {error}
      </div>
    )}

    {loading && !report ? (
      <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#8696A0]">
        <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" /> Checking live Firebase & server health...
      </div>
    ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {(report?.items || []).map((item) => {
          const Icon = item.status === 'ok' ? CheckCircle2 : item.status === 'warning' ? AlertTriangle : XCircle;
          const color =
            item.status === 'ok'
              ? 'border-[#25D366]/30 bg-[#25D366]/5'
              : item.status === 'warning'
                ? 'border-amber-500/30 bg-amber-500/5'
                : 'border-rose-500/30 bg-rose-500/5';
          const textColor =
            item.status === 'ok' ? 'text-[#25D366]' : item.status === 'warning' ? 'text-amber-300' : 'text-rose-300';
          return (
            <div key={item.id} className={`rounded-xl border p-3.5 space-y-1.5 ${color}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-bold text-[#E9EDEF]">{item.label}</p>
                <Icon className={`w-4 h-4 shrink-0 ${textColor}`} />
              </div>
              <p className={`text-xs font-semibold ${textColor}`}>{item.summary}</p>
              <p className="text-[11px] text-[#AEB9C0] leading-relaxed">{item.detail}</p>
              {(item.requiredRole || item.consoleUrl) && (
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  {item.requiredRole && (
                    <span className="px-2 py-0.5 rounded bg-[#0B141A] text-[10px] font-mono text-amber-300 border border-amber-500/20">
                      Role: {item.requiredRole}
                    </span>
                  )}
                  {item.consoleUrl && (
                    <a
                      href={item.consoleUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#25D366] hover:underline"
                    >
                      {item.actionLabel || 'Open Console'} <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    )}
  </div>
);

export const NexusAiAdminPanel: React.FC<NexusAiAdminPanelProps> = ({
  systemConfig,
  welcomeNotice,
  adminUid,
  adminEmail,
  onSaveSystemConfig,
  onNavigateSection,
  onAuditLog,
  onOpenFullAiFinder,
}) => {
  const [tab, setTab] = useState<PanelTab>('chat');
  const [catalogData, setCatalogData] = useState<AiAdminCatalogResponse | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState('');

  const [messages, setMessages] = useState<ChatMessageItem[]>([
    {
      id: 'welcome_ai_admin',
      role: 'assistant',
      text: 'Welcome to NEXUS AI ADMIN. Ask me in English, Bangla, or Banglish to bring any live setting directly into this chat — for example: "Push Notification setting দেখাও", "Subscription system চালু করো", or "Run diagnostics".',
      timestampMs: Date.now(),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [finderQuery, setFinderQuery] = useState('');
  const [previewTargetId, setPreviewTargetId] = useState<AiAdminSettingId>('welcome_notice');

  const [history, setHistory] = useState<AiAdminActivityEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [diagnostics, setDiagnostics] = useState<AiAdminDiagnosticsReport | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagError, setDiagError] = useState('');

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const clientSnapshot = useMemo(
    () => buildClientSettingsSnapshot(systemConfig, welcomeNotice),
    [systemConfig, welcomeNotice]
  );

  const getMergedValues = useCallback(
    (settingId: AiAdminSettingId): Record<string, unknown> => {
      if (
        settingId === 'maintenance_mode' ||
        settingId === 'registrations_auth' ||
        settingId === 'core_tabs_features' ||
        settingId === 'welcome_notice' ||
        settingId === 'branding_audio'
      ) {
        return clientSnapshot[settingId] || {};
      }
      return catalogData?.serverValues?.[settingId] || {};
    },
    [catalogData, clientSnapshot]
  );

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError('');
    try {
      const data = await fetchAiAdminCatalog();
      setCatalogData(data);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Unable to connect to NEXUS AI ADMIN backend.');
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await fetchAiAdminHistory();
      setHistory(res.history || []);
    } catch {
      // ignore quietly
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const runDiagnostics = useCallback(async () => {
    setDiagLoading(true);
    setDiagError('');
    try {
      const res = await fetchAiAdminDiagnostics();
      setDiagnostics(res);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'Failed to run diagnostics.');
    } finally {
      setDiagLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (tab === 'history') void loadHistory();
    if (tab === 'diagnostics' && !diagnostics) void runDiagnostics();
  }, [tab, loadHistory, runDiagnostics, diagnostics]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const handleSaveSetting = useCallback(
    async (
      card: AiAdminSettingCardMeta,
      patch: Record<string, unknown>,
      confirmed: boolean
    ): Promise<{ ok: boolean; warning?: string; error?: string }> => {
      try {
        if (
          card.storageSource === 'server_notifications' ||
          card.storageSource === 'server_billing' ||
          card.storageSource === 'server_ai360'
        ) {
          const res = await applyAiAdminServerSetting({
            settingId: card.id,
            patch,
            confirmed,
          });
          setCatalogData((prev) => (prev ? { ...prev, serverValues: res.serverValues } : prev));
          setHistory((prev) => [res.historyEntry, ...prev].slice(0, 100));
          void onAuditLog?.('ai_admin_update', card.id, res.historyEntry.summary);
          return { ok: true, warning: res.warning };
        }

        if (card.storageSource === 'firestore_system') {
          const changes = Object.entries(patch).map(([k, v]) => ({
            key: k,
            before: (systemConfig as unknown as Record<string, unknown>)[k],
            after: v,
          }));
          await onSaveSystemConfig({
            ...systemConfig,
            ...(patch as Partial<SystemConfig>),
          });
          await logAiAdminClientChange({
            settingId: card.id,
            summary: `Updated ${card.title} via AI Admin Chat.`,
            changes,
          });
          void onAuditLog?.('ai_admin_update', card.id, `Updated ${card.title} via AI Admin Chat.`);
          return { ok: true };
        }

        if (card.storageSource === 'firestore_welcome') {
          const changes = Object.entries(patch).map(([k, v]) => ({
            key: k,
            before: (welcomeNotice as unknown as Record<string, unknown>)[k],
            after: v,
          }));
          await saveWelcomeNoticeToFirestore(
            {
              ...welcomeNotice,
              ...(patch as Partial<WelcomeNoticeConfig>),
              version: (welcomeNotice.version || 1) + 1,
            },
            adminEmail
          );
          await logAiAdminClientChange({
            settingId: card.id,
            summary: 'Updated Welcome Notice Popup via AI Admin Chat.',
            changes,
          });
          void onAuditLog?.('ai_admin_update', card.id, 'Updated Welcome Notice Popup via AI Admin Chat.');
          return { ok: true };
        }

        return { ok: false, error: 'Unsupported storage source.' };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Save operation failed.' };
      }
    },
    [adminEmail, adminUid, onAuditLog, onSaveSystemConfig, systemConfig, welcomeNotice]
  );

  const handleSend = useCallback(
    async (overridePrompt?: string) => {
      const prompt = (overridePrompt ?? input).trim();
      if (!prompt || sending) return;
      if (!overridePrompt) setInput('');

      const userMsg: ChatMessageItem = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: prompt,
        timestampMs: Date.now(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setSending(true);

      try {
        const res = await sendAiAdminChat({ message: prompt, clientSnapshot });
        if (res.diagnosticRequested) {
          void runDiagnostics();
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: res.reply,
            timestampMs: Date.now(),
            matchedSettingIds: res.matchedSettingIds,
            proposedChanges: res.proposedChanges,
            missingFeature: res.missingFeature,
            openPreviewFor: res.openPreviewFor,
            diagnosticRequested: res.diagnosticRequested,
            meta: `${res.modelUsed} · ${res.latencyMs}ms${res.aiUnavailable ? ' (catalog fallback)' : ''}`,
          },
        ]);
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            text: err instanceof Error ? err.message : 'Unable to reach AI Admin server.',
            timestampMs: Date.now(),
            isError: true,
          },
        ]);
      } finally {
        setSending(false);
      }
    },
    [clientSnapshot, input, runDiagnostics, sending]
  );

  const catalog = catalogData?.catalog || [];
  const filteredCatalog = useMemo(() => {
    const q = finderQuery.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.summary.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [catalog, finderQuery]);

  const TABS: Array<{ id: PanelTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'chat', label: 'AI Assistant Chat', icon: MessageSquare },
    { id: 'finder', label: 'Settings Finder', icon: Search },
    { id: 'features', label: 'Feature Controller', icon: Sliders },
    { id: 'preview', label: 'Live Preview', icon: Eye },
    { id: 'history', label: 'Activity History', icon: History },
    { id: 'diagnostics', label: 'Diagnostics & IAM', icon: ShieldCheck },
  ];

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-[#111B21] via-[#132620] to-[#111B21] border border-[#25D366]/35 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/40 text-[#25D366] flex items-center justify-center shrink-0">
            <Bot className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-display font-bold text-[#E9EDEF] flex items-center gap-2">
              NEXUS AI ADMIN
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#25D366]/20 text-[#25D366]">
                LIVE CONTROL
              </span>
            </h1>
            <p className="text-xs text-[#AEB9C0] mt-0.5">
              Chat-based Smart Control Center — find, inspect, preview, and update real NEXUS CHAT PRO settings right inside the conversation.
            </p>
          </div>
        </div>
        {catalogData?.caller && (
          <div className="text-left sm:text-right shrink-0">
            <p className="text-[11px] font-bold text-[#25D366] uppercase tracking-wider">
              {catalogData.caller.level.replace(/_/g, ' ')}
            </p>
            <p className="text-[11px] text-[#8696A0] truncate max-w-[220px]">
              {catalogData.caller.email}
            </p>
          </div>
        )}
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all ${
                active
                  ? 'bg-[#25D366] text-[#0B141A] shadow-lg shadow-[#25D366]/20'
                  : 'bg-[#111B21] border border-[#222E35] text-[#AEB9C0] hover:text-[#E9EDEF] hover:border-[#2A3942]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {catalogError && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-500/35 p-4 flex items-center justify-between gap-3 text-xs text-rose-200">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {catalogError}
          </span>
          <button
            type="button"
            onClick={() => void loadCatalog()}
            className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* TAB 1: AI ASSISTANT CHAT */}
      {tab === 'chat' && (
        <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] overflow-hidden flex flex-col min-h-[540px] max-h-[78vh]">
          <div className="px-4 py-2.5 bg-[#111B21] border-b border-[#222E35] flex items-center gap-2 overflow-x-auto">
            <Sparkles className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                disabled={sending}
                onClick={() => void handleSend(qp)}
                className="px-2.5 py-1 rounded-full bg-[#202C33] hover:bg-[#25D366]/20 hover:text-[#25D366] text-[11px] text-[#AEB9C0] whitespace-nowrap transition-colors"
              >
                {qp}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col gap-2.5 ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] sm:max-w-[80%] rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#005C4B] text-[#E9EDEF]'
                      : m.isError
                        ? 'bg-rose-500/15 border border-rose-500/30 text-rose-200'
                        : 'bg-[#111B21] border border-[#222E35] text-[#E9EDEF]'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{m.text}</p>
                  {m.meta && (
                    <p className="text-[10px] text-[#8696A0] mt-1.5">{m.meta}</p>
                  )}
                </div>

                {/* Real Interactive Setting Cards inside chat */}
                {m.role === 'assistant' &&
                  (m.matchedSettingIds || []).map((sid) => {
                    const card = catalog.find((c) => c.id === sid);
                    if (!card) return null;
                    return (
                      <div key={`${m.id}_${sid}`} className="w-full">
                        <InteractiveSettingCard
                          card={card}
                          liveValues={getMergedValues(sid)}
                          initialProposed={(m.proposedChanges || []).filter((p) => p.settingId === sid)}
                          defaultOpenPreview={m.openPreviewFor === sid}
                          onSave={handleSaveSetting}
                          onNavigateSection={onNavigateSection}
                        />
                      </div>
                    );
                  })}

                {/* Missing Feature Honest Development Preview */}
                {m.role === 'assistant' && m.missingFeature && (
                  <div className="w-full rounded-2xl border border-amber-500/40 bg-[#1A1E1C] p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300">
                        NOT IMPLEMENTED · DEV PREVIEW ONLY
                      </span>
                      <h4 className="text-sm font-bold text-[#E9EDEF]">{m.missingFeature.requestedName}</h4>
                    </div>
                    <p className="text-xs text-[#AEB9C0]">{m.missingFeature.explanation}</p>
                    {m.missingFeature.missingComponents.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold text-amber-300">Missing components:</p>
                        <ul className="list-disc pl-5 text-[11px] text-[#AEB9C0] space-y-0.5">
                          {m.missingFeature.missingComponents.map((mc) => (
                            <li key={mc}>{mc}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="rounded-xl border border-dashed border-[#2A3942] bg-[#0B141A] p-3 text-[11px] text-[#8696A0]">
                      <p className="font-semibold text-[#E9EDEF] mb-0.5">{m.missingFeature.previewMockTitle} (Mock Concept)</p>
                      <p>{m.missingFeature.previewMockDescription}</p>
                    </div>
                    <p className="text-[11px] text-amber-200 flex items-center gap-1.5">
                      <Info className="w-3.5 h-3.5 shrink-0" /> {m.missingFeature.suggestedNextStep}
                    </p>
                  </div>
                )}

                {/* Inline Diagnostics inside chat */}
                {m.role === 'assistant' && m.diagnosticRequested && (
                  <div className="w-full">
                    <DiagnosticsBlock
                      report={diagnostics}
                      loading={diagLoading}
                      error={diagError}
                      onRefresh={() => void runDiagnostics()}
                    />
                  </div>
                )}
              </div>
            ))}

            {sending && (
              <div className="flex items-center gap-2 text-xs text-[#25D366] px-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Finding real controls & analyzing request...
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="p-3 bg-[#111B21] border-t border-[#222E35] flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Ask anything (e.g. "Push Notification দেখাও" or "Enable subscription")...'
              className="flex-1 h-11 px-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              className="h-11 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-40 text-[#0B141A] text-xs font-bold flex items-center gap-1.5 shrink-0"
            >
              <Send className="w-4 h-4" /> Send
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: SMART SETTINGS FINDER */}
      {tab === 'finder' && (
        <div className="space-y-4">
          {onOpenFullAiFinder && (
            <div className="rounded-2xl border border-[#25D366]/35 bg-[#25D366]/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#E9EDEF] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#25D366]" />
                  Full Admin Panel + Main App AI Setting Finder
                </p>
                <p className="text-[11px] text-[#AEB9C0] mt-0.5">
                  Analyze all Admin categories, toggles, games, pets, and Main App Settings together.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenFullAiFinder(finderQuery.trim())}
                className="h-9 px-3.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
              >
                <Bot className="w-4 h-4" />
                Open AI Analyzer
              </button>
            </div>
          )}
          <div className="relative">
            <Search className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={finderQuery}
              onChange={(e) => setFinderQuery(e.target.value)}
              placeholder="Search settings (English, Bangla, Banglish — e.g. push, subscription, গালি, welcome)..."
              className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#111B21] border border-[#222E35] text-sm text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
            />
          </div>
          {loadingCatalog ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#8696A0]">
              <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" /> Loading live settings catalog...
            </div>
          ) : (
            <div className="space-y-4">
              {filteredCatalog.map((card) => (
                <InteractiveSettingCard
                  key={card.id}
                  card={card}
                  liveValues={getMergedValues(card.id)}
                  defaultExpanded={false}
                  onSave={handleSaveSetting}
                  onNavigateSection={onNavigateSection}
                />
              ))}
              {filteredCatalog.length === 0 && (
                <div className="text-center py-8 space-y-2.5">
                  <p className="text-xs text-[#8696A0]">
                    No direct card match in quick controls. Use the Full AI Analyzer to search all Admin & Main App settings.
                  </p>
                  {onOpenFullAiFinder && (
                    <button
                      type="button"
                      onClick={() => onOpenFullAiFinder(finderQuery.trim())}
                      className="h-9 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Bot className="w-4 h-4" />
                      Ask AI Setting Finder
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: FEATURE CONTROLLER */}
      {tab === 'features' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {catalog.map((card) => {
            const values = getMergedValues(card.id);
            const st = getStatusBadge(card, values);
            return (
              <div key={card.id} className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-bold text-[#E9EDEF]">{card.title}</p>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${st.active ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-slate-600/25 text-slate-300'}`}>
                      {st.label}
                    </span>
                  </div>
                  <p className="text-xs text-[#8696A0] mt-1">{card.summary}</p>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('chat');
                      void handleSend(`Show ${card.title}`);
                    }}
                    className="flex-1 py-2 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[#25D366] text-xs font-bold"
                  >
                    Control in AI Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewTargetId(card.id);
                      setTab('preview');
                    }}
                    className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] text-xs"
                  >
                    Preview
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 4: LIVE PREVIEW */}
      {tab === 'preview' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {catalog.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setPreviewTargetId(c.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                  previewTargetId === c.id
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-[#111B21] border border-[#222E35] text-[#AEB9C0]'
                }`}
              >
                {c.title}
              </button>
            ))}
          </div>
          <FeatureLivePreviewCard
            settingId={previewTargetId}
            values={getMergedValues(previewTargetId)}
          />
          <p className="text-[11px] text-[#8696A0] flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-[#25D366]" /> Preview mode is read-only and never modifies live production settings.
          </p>
        </div>
      )}

      {/* TAB 5: ACTIVITY HISTORY */}
      {tab === 'history' && (
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#E9EDEF]">AI Admin Activity History</h3>
            <button
              type="button"
              onClick={() => void loadHistory()}
              className="px-3 py-1.5 rounded-xl bg-[#202C33] text-xs text-[#E9EDEF] flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#25D366] ${historyLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-[#8696A0] py-6 text-center">No AI Admin actions logged yet.</p>
          ) : (
            <div className="space-y-2 max-h-[480px] overflow-y-auto">
              {history.map((h) => (
                <div key={h.id} className="rounded-xl border border-[#222E35] bg-[#0B141A]/70 p-3 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#E9EDEF]">{h.summary}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        h.status === 'ok'
                          ? 'bg-[#25D366]/15 text-[#25D366]'
                          : h.status === 'warning'
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {h.status.toUpperCase()}
                    </span>
                  </div>
                  <p className="text-[10px] text-[#8696A0]">
                    {new Date(h.timestampMs).toLocaleString()} · {h.actorEmail} ({h.actorLevel}) · Hash: {h.entryHash.slice(0, 10)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: OWNER ACCESS & PRODUCTION DIAGNOSTICS */}
      {tab === 'diagnostics' && (
        <DiagnosticsBlock
          report={diagnostics}
          loading={diagLoading}
          error={diagError}
          onRefresh={() => void runDiagnostics()}
        />
      )}
    </div>
  );
};
