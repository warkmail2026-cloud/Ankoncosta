import React, { useEffect, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { AppInfoConfig, DEFAULT_APP_INFO_CONFIG } from '../types';
import {
  normalizeAppInfoConfig,
  resetAppInfoConfig,
  saveAppInfoConfig,
} from '../services/appInfoService';
import { BrandLogo } from '../components/BrandLogo';

interface AppInfoAdminPanelProps {
  appInfo: AppInfoConfig;
  adminUid: string;
  adminEmail?: string;
  canManage: boolean;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void> | void;
}

export const AppInfoAdminPanel: React.FC<AppInfoAdminPanelProps> = ({
  appInfo,
  adminUid,
  adminEmail,
  canManage,
  onAuditLog,
}) => {
  const [draft, setDraft] = useState<AppInfoConfig>(() => normalizeAppInfoConfig(appInfo));
  const [newWhatsNewItem, setNewWhatsNewItem] = useState('');
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [toast, setToast] = useState('');
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    setDraft(normalizeAppInfoConfig(appInfo));
  }, [appInfo]);

  const showToast = (msg: string) => {
    setErrMsg('');
    setToast(msg);
    window.setTimeout(() => setToast(''), 3200);
  };

  const handleLogoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 300 * 1024) {
      setErrMsg('Logo image must be under 300 KB. Use a compressed PNG/WebP/SVG or URL.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraft((prev) => ({ ...prev, appLogoUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddWhatsNew = () => {
    const clean = newWhatsNewItem.trim();
    if (!clean) return;
    setDraft((prev) => ({
      ...prev,
      whatsNewItems: [...prev.whatsNewItems, clean.slice(0, 300)],
    }));
    setNewWhatsNewItem('');
  };

  const handleRemoveWhatsNew = (index: number) => {
    setDraft((prev) => ({
      ...prev,
      whatsNewItems: prev.whatsNewItems.filter((_, i) => i !== index),
    }));
  };

  const handleSave = async (publishState?: boolean) => {
    if (!canManage || saving) return;
    setSaving(true);
    setErrMsg('');
    try {
      const nextConfig: AppInfoConfig = {
        ...draft,
        published: publishState !== undefined ? publishState : draft.published,
      };
      const saved = await saveAppInfoConfig(nextConfig, adminUid, adminEmail);
      setDraft(saved);
      await onAuditLog?.(
        'update_app_info',
        'app_config/app_info',
        `${saved.published ? 'Published' : 'Saved draft'} App Information (v${saved.appVersion})`
      );
      showToast(
        saved.published
          ? 'App Information published and synced to all users in real time!'
          : 'App Information saved as draft.'
      );
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save App Information.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!canManage || resetting) return;
    setResetting(true);
    setErrMsg('');
    try {
      const reset = await resetAppInfoConfig(adminUid, adminEmail);
      setDraft(reset);
      await onAuditLog?.(
        'reset_app_info',
        'app_config/app_info',
        'Reset App Information to defaults'
      );
      showToast('App Information reset to defaults.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to reset App Information.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-3xl bg-[#111B21] border border-[#222E35] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
            <Info className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-display font-bold text-[#E9EDEF]">
              Dynamic App Information
            </h2>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Edit every field displayed on the user Settings → About App page in real time without modifying source code.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canManage}
            onClick={() => setDraft((p) => ({ ...p, published: !p.published }))}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border ${
              draft.published
                ? 'bg-[#25D366]/15 border-[#25D366]/40 text-[#25D366]'
                : 'bg-[#202C33] border-[#2A3942] text-[#8696A0]'
            }`}
          >
            {draft.published ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{draft.published ? 'Published Live' : 'Draft Hidden'}</span>
          </button>

          <button
            type="button"
            disabled={!canManage || resetting}
            onClick={() => void handleReset()}
            className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#AEBAC1] flex items-center gap-1.5 disabled:opacity-50"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
            <span>Reset</span>
          </button>

          <button
            type="button"
            disabled={!canManage || saving}
            onClick={() => void handleSave(true)}
            className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{saving ? 'Publishing...' : 'Publish & Sync'}</span>
          </button>
        </div>
      </div>

      {toast && (
        <div className="rounded-2xl bg-[#25D366]/15 border border-[#25D366]/35 px-4 py-3 text-xs text-[#25D366] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
      {errMsg && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-500/35 px-4 py-3 text-xs text-rose-300">
          {errMsg}
        </div>
      )}

      {/* Core Identity */}
      <div className="rounded-3xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#E9EDEF]">1. App Identity &amp; Version</h3>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="p-3 rounded-2xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-center shrink-0">
            <BrandLogo size={52} src={draft.appLogoUrl} alt={draft.appName} />
          </div>
          <div className="flex-1 space-y-2">
            <label className="block text-[11px] font-semibold text-[#8696A0]">App Logo URL or Upload</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                disabled={!canManage}
                value={draft.appLogoUrl}
                onChange={(e) => setDraft((p) => ({ ...p, appLogoUrl: e.target.value }))}
                placeholder="/pwa-192x192.png or https://..."
                className="flex-1 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
              />
              <label className="inline-flex items-center justify-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] cursor-pointer shrink-0">
                <Upload className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Upload</span>
                <input type="file" accept="image/*" onChange={handleLogoFile} className="hidden" disabled={!canManage} />
              </label>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">App Name</label>
            <input
              type="text"
              disabled={!canManage}
              value={draft.appName}
              onChange={(e) => setDraft((p) => ({ ...p, appName: e.target.value }))}
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">App Version</label>
            <input
              type="text"
              disabled={!canManage}
              value={draft.appVersion}
              onChange={(e) => setDraft((p) => ({ ...p, appVersion: e.target.value }))}
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">Release Date</label>
            <input
              type="date"
              disabled={!canManage}
              value={draft.releaseDate}
              onChange={(e) => setDraft((p) => ({ ...p, releaseDate: e.target.value }))}
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">App Description</label>
          <textarea
            rows={3}
            disabled={!canManage}
            value={draft.appDescription}
            onChange={(e) => setDraft((p) => ({ ...p, appDescription: e.target.value }))}
            className="w-full p-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
          />
        </div>
      </div>

      {/* Developer & Support Contact */}
      <div className="rounded-3xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#E9EDEF]">2. Developer, Contact Support &amp; Website</h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">Developer Information</label>
            <input
              type="text"
              disabled={!canManage}
              value={draft.developerName}
              onChange={(e) => setDraft((p) => ({ ...p, developerName: e.target.value }))}
              placeholder="e.g. Ankon Studio"
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">Developer Email</label>
            <input
              type="email"
              disabled={!canManage}
              value={draft.developerEmail || ''}
              onChange={(e) => setDraft((p) => ({ ...p, developerEmail: e.target.value }))}
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">Developer Website</label>
            <input
              type="url"
              disabled={!canManage}
              value={draft.developerWebsite || ''}
              onChange={(e) => setDraft((p) => ({ ...p, developerWebsite: e.target.value }))}
              placeholder="https://..."
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">Contact Support Email</label>
            <input
              type="email"
              disabled={!canManage}
              value={draft.contactSupportEmail}
              onChange={(e) => setDraft((p) => ({ ...p, contactSupportEmail: e.target.value }))}
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">Contact Support Phone (optional)</label>
            <input
              type="text"
              disabled={!canManage}
              value={draft.contactSupportPhone || ''}
              onChange={(e) => setDraft((p) => ({ ...p, contactSupportPhone: e.target.value }))}
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">Support Portal URL (optional)</label>
            <input
              type="url"
              disabled={!canManage}
              value={draft.contactSupportUrl || ''}
              onChange={(e) => setDraft((p) => ({ ...p, contactSupportUrl: e.target.value }))}
              placeholder="https://..."
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">Official Website</label>
            <input
              type="url"
              disabled={!canManage}
              value={draft.officialWebsite}
              onChange={(e) => setDraft((p) => ({ ...p, officialWebsite: e.target.value }))}
              placeholder="https://..."
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
          </div>
        </div>
      </div>

      {/* Latest Updates & What's New */}
      <div className="rounded-3xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#E9EDEF] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#25D366]" />
            <span>3. Latest Updates &amp; What&apos;s New</span>
          </h3>
          <button
            type="button"
            disabled={!canManage}
            onClick={() =>
              setDraft((p) => ({ ...p, latestUpdatesSummary: '', whatsNewItems: [] }))
            }
            className="text-[11px] text-rose-400 hover:underline disabled:opacity-40"
          >
            Clear All Updates
          </button>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">Latest Updates Summary</label>
          <textarea
            rows={2}
            disabled={!canManage}
            value={draft.latestUpdatesSummary}
            onChange={(e) => setDraft((p) => ({ ...p, latestUpdatesSummary: e.target.value }))}
            className="w-full p-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
          />
        </div>

        <div className="space-y-2">
          <label className="block text-[11px] font-semibold text-[#8696A0]">What&apos;s New Items</label>
          <div className="flex gap-2">
            <input
              type="text"
              disabled={!canManage}
              value={newWhatsNewItem}
              onChange={(e) => setNewWhatsNewItem(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddWhatsNew();
                }
              }}
              placeholder="Add a What's New highlight..."
              className="flex-1 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            />
            <button
              type="button"
              disabled={!canManage || !newWhatsNewItem.trim()}
              onClick={handleAddWhatsNew}
              className="px-4 h-10 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold flex items-center gap-1 disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>

          <div className="space-y-1.5">
            {draft.whatsNewItems.map((item, idx) => (
              <div
                key={idx}
                className="flex items-center gap-2 rounded-xl bg-[#0B141A] border border-[#2A3942] px-3 py-2"
              >
                <input
                  type="text"
                  disabled={!canManage}
                  value={item}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setDraft((prev) => ({
                      ...prev,
                      whatsNewItems: prev.whatsNewItems.map((it, i) => (i === idx ? nextVal : it)),
                    }));
                  }}
                  className="flex-1 bg-transparent text-xs text-[#E9EDEF] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!canManage}
                  onClick={() => handleRemoveWhatsNew(idx)}
                  aria-label="Delete item"
                  className="p-1 text-rose-400 hover:text-rose-300"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Policies & Copyright */}
      <div className="rounded-3xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#E9EDEF]">4. Privacy Policy, Terms &amp; Copyright</h3>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] font-semibold text-[#8696A0]">Privacy Policy</label>
            <button
              type="button"
              disabled={!canManage}
              onClick={() =>
                setDraft((p) => ({
                  ...p,
                  privacyPolicyText: DEFAULT_APP_INFO_CONFIG.privacyPolicyText,
                }))
              }
              className="text-[11px] text-[#25D366] hover:underline"
            >
              Restore default
            </button>
          </div>
          <textarea
            rows={4}
            disabled={!canManage}
            value={draft.privacyPolicyText}
            onChange={(e) => setDraft((p) => ({ ...p, privacyPolicyText: e.target.value }))}
            className="w-full p-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] font-semibold text-[#8696A0]">Terms &amp; Conditions</label>
            <button
              type="button"
              disabled={!canManage}
              onClick={() =>
                setDraft((p) => ({
                  ...p,
                  termsConditionsText: DEFAULT_APP_INFO_CONFIG.termsConditionsText,
                }))
              }
              className="text-[11px] text-[#25D366] hover:underline"
            >
              Restore default
            </button>
          </div>
          <textarea
            rows={4}
            disabled={!canManage}
            value={draft.termsConditionsText}
            onChange={(e) => setDraft((p) => ({ ...p, termsConditionsText: e.target.value }))}
            className="w-full p-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#8696A0] mb-1">Copyright Information</label>
          <input
            type="text"
            disabled={!canManage}
            value={draft.copyrightText}
            onChange={(e) => setDraft((p) => ({ ...p, copyrightText: e.target.value }))}
            className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={!canManage || saving}
            onClick={() => void handleSave(false)}
            className="px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] disabled:opacity-50"
          >
            Save as Draft
          </button>
          <button
            type="button"
            disabled={!canManage || saving}
            onClick={() => void handleSave(true)}
            className="px-5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Publish Changes</span>
          </button>
        </div>
      </div>
    </div>
  );
};
