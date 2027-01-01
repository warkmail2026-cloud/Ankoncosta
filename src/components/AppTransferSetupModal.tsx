import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Database,
  Flame,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { ActiveFirebaseWebConfig } from '../firebase';
import {
  activateTransferredFirebase,
  clearLocalCachesAndApplyFirebase,
  parseFirebaseConfigSnippet,
  testOwnerFirebaseConnectivity,
  type TransferClaimPreview,
} from '../services/appTransferService';

interface AppTransferSetupModalProps {
  open: boolean;
  claimToken: string;
  preview: TransferClaimPreview;
  onClose: () => void;
}

const EMPTY_FORM: ActiveFirebaseWebConfig = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
  firestoreDatabaseId: '(default)',
  databaseURL: '',
  measurementId: '',
};

export const AppTransferSetupModal: React.FC<AppTransferSetupModalProps> = ({
  open,
  claimToken,
  preview,
  onClose,
}) => {
  const [snippet, setSnippet] = useState('');
  const [form, setForm] = useState<ActiveFirebaseWebConfig>(EMPTY_FORM);
  const [freshDataReset, setFreshDataReset] = useState(true);
  const [confirmFresh, setConfirmFresh] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; detail: string } | null>(null);
  const [activating, setActivating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [parseNotice, setParseNotice] = useState<string | null>(null);

  if (!open) return null;

  const updateField = (key: keyof ActiveFirebaseWebConfig, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setTestResult(null);
    setErrorMsg(null);
  };

  const handleParseSnippet = () => {
    setErrorMsg(null);
    setParseNotice(null);
    const parsed = parseFirebaseConfigSnippet(snippet);
    if (!parsed.ok || !parsed.config) {
      setErrorMsg(parsed.error || 'Could not parse Firebase config.');
      return;
    }
    setForm((prev) => ({
      ...prev,
      apiKey: parsed.config?.apiKey || prev.apiKey,
      authDomain: parsed.config?.authDomain || prev.authDomain,
      projectId: parsed.config?.projectId || prev.projectId,
      storageBucket: parsed.config?.storageBucket || prev.storageBucket,
      messagingSenderId: parsed.config?.messagingSenderId || prev.messagingSenderId,
      appId: parsed.config?.appId || prev.appId,
      firestoreDatabaseId: parsed.config?.firestoreDatabaseId || prev.firestoreDatabaseId || '(default)',
      databaseURL: parsed.config?.databaseURL || prev.databaseURL || '',
      measurementId: parsed.config?.measurementId || prev.measurementId || '',
    }));
    setTestResult(null);
    setParseNotice('Firebase config fields filled automatically. Now tap "Test Connection".');
  };

  const handleTestConnection = async () => {
    setErrorMsg(null);
    setTesting(true);
    try {
      const res = await testOwnerFirebaseConnectivity(form);
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!form.apiKey.trim() || !form.projectId.trim() || !form.authDomain.trim() || !form.appId.trim()) {
      setErrorMsg('Please fill in apiKey, authDomain, projectId, and appId.');
      return;
    }
    if (!confirmFresh) {
      setErrorMsg('Please confirm the ownership transfer checkbox before activating.');
      return;
    }

    setActivating(true);
    try {
      const payloadCfg: ActiveFirebaseWebConfig = {
        apiKey: form.apiKey.trim(),
        authDomain: form.authDomain.trim(),
        projectId: form.projectId.trim(),
        storageBucket: form.storageBucket.trim() || `${form.projectId.trim()}.firebasestorage.app`,
        messagingSenderId: form.messagingSenderId.trim(),
        appId: form.appId.trim(),
        firestoreDatabaseId: form.firestoreDatabaseId.trim() || '(default)',
        ...(form.databaseURL?.trim() ? { databaseURL: form.databaseURL.trim() } : {}),
        ...(form.measurementId?.trim() ? { measurementId: form.measurementId.trim() } : {}),
      };

      const res = await activateTransferredFirebase({
        token: claimToken || undefined,
        firebaseConfig: payloadCfg,
        freshDataReset,
      });

      if (!res.ok || !res.activeFirebaseConfig) {
        setErrorMsg(res.error || 'Could not activate your Firebase project.');
        setActivating(false);
        return;
      }

      clearLocalCachesAndApplyFirebase(res.activeFirebaseConfig, freshDataReset);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Activation failed.');
      setActivating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9995] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6">
      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-emerald-500/30 bg-[#0D1614] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-emerald-500/20 bg-gradient-to-r from-emerald-950/90 via-[#0F1F1B] to-amber-950/40 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30">
              <Flame className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight text-white">
                App Ownership Transfer Ready
              </h2>
              <p className="mt-0.5 text-xs text-emerald-200/80">
                Connect your own Firebase project to launch a completely fresh app.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup wizard"
            className="rounded-xl p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleActivate} className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Recipient Card */}
          <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 text-xs">
            <div className="flex items-center gap-2 font-semibold text-amber-200">
              <ShieldCheck className="h-4 w-4 text-amber-300" />
              Transferred to: {preview.recipientEmail || 'Verified Recipient'}
            </div>
            {preview.initiatedByEmail && (
              <p className="mt-1 text-amber-100/75">
                Initiated by admin: {preview.initiatedByEmail}
              </p>
            )}
            {preview.note && (
              <p className="mt-2 rounded-xl bg-black/25 px-3 py-2 text-slate-200">
                “{preview.note}”
              </p>
            )}
          </div>

          {/* Setup Checklist */}
          <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 text-xs text-slate-300">
            <div className="mb-1.5 font-semibold text-white">Quick Checklist (in your Firebase Console)</div>
            <ol className="list-inside list-decimal space-y-1 text-slate-300/90">
              <li>Create a new Firebase project and add a Web App to get your config snippet.</li>
              <li>Enable <strong className="text-white">Cloud Firestore</strong> and <strong className="text-white">Authentication</strong> (Email/Password and Google Sign-In).</li>
              <li>Paste only the public Web App config below — never upload a private Service Account key.</li>
            </ol>
          </div>

          {/* Smart Paste Area */}
          <div>
            <label className="mb-1.5 flex items-center justify-between text-xs font-semibold text-emerald-200">
              <span className="flex items-center gap-1.5">
                <ClipboardPaste className="h-3.5 w-3.5" />
                Paste Firebase Web App Config (JSON or JS snippet)
              </span>
              <button
                type="button"
                onClick={handleParseSnippet}
                className="rounded-lg bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/30"
              >
                Auto-Fill Fields
              </button>
            </label>
            <textarea
              value={snippet}
              onChange={(e) => setSnippet(e.target.value)}
              rows={4}
              placeholder={`const firebaseConfig = {\n  apiKey: "AIza...",\n  authDomain: "your-app.firebaseapp.com",\n  projectId: "your-app-id",\n  appId: "1:123456:web:abcdef"\n};`}
              className="w-full rounded-2xl border border-white/15 bg-black/40 p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
            {parseNotice && (
              <p className="mt-1.5 text-xs text-emerald-300">{parseNotice}</p>
            )}
          </div>

          {/* Manual Fields */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="text-slate-300">API Key *</span>
              <input
                type="text"
                required
                value={form.apiKey}
                onChange={(e) => updateField('apiKey', e.target.value)}
                placeholder="AIzaSy..."
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-300">Project ID *</span>
              <input
                type="text"
                required
                value={form.projectId}
                onChange={(e) => updateField('projectId', e.target.value)}
                placeholder="my-new-nexus-app"
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-300">Auth Domain *</span>
              <input
                type="text"
                required
                value={form.authDomain}
                onChange={(e) => updateField('authDomain', e.target.value)}
                placeholder="my-new-nexus-app.firebaseapp.com"
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-300">App ID *</span>
              <input
                type="text"
                required
                value={form.appId}
                onChange={(e) => updateField('appId', e.target.value)}
                placeholder="1:123456789:web:abcdef"
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-300">Storage Bucket</span>
              <input
                type="text"
                value={form.storageBucket}
                onChange={(e) => updateField('storageBucket', e.target.value)}
                placeholder="my-new-nexus-app.firebasestorage.app"
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-300">Messaging Sender ID</span>
              <input
                type="text"
                value={form.messagingSenderId}
                onChange={(e) => updateField('messagingSenderId', e.target.value)}
                placeholder="123456789"
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-300">Firestore Database ID</span>
              <input
                type="text"
                value={form.firestoreDatabaseId}
                onChange={(e) => updateField('firestoreDatabaseId', e.target.value)}
                placeholder="(default)"
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-300">Realtime DB URL (optional)</span>
              <input
                type="text"
                value={form.databaseURL || ''}
                onChange={(e) => updateField('databaseURL', e.target.value)}
                placeholder="https://my-app-default-rtdb.firebaseio.com"
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>
          </div>

          {/* Connectivity Check */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Database className="h-4 w-4 text-emerald-300" />
              <span>Test Firestore connection before activating</span>
            </div>
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testing || !form.projectId.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"
            >
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Test Connection
            </button>
          </div>

          {testResult && (
            <div
              className={`flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs ${
                testResult.ok
                  ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                  : 'border-rose-400/30 bg-rose-500/15 text-rose-200'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{testResult.detail}</span>
            </div>
          )}

          {/* Fresh Reset Toggle */}
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-emerald-400/20 bg-emerald-500/5 p-3.5 text-xs">
            <input
              type="checkbox"
              checked={freshDataReset}
              onChange={(e) => setFreshDataReset(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-emerald-500"
            />
            <div>
              <div className="font-semibold text-white">Start Fresh (Back up & reset all old data)</div>
              <p className="mt-0.5 text-slate-300/85">
                Archives previous server data into a backup folder and clears old marketplace, streak, and local browser caches so everything starts clean on your new Firebase.
              </p>
            </div>
          </label>

          {/* Confirm Checkbox */}
          <label className="flex cursor-pointer items-start gap-3 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={confirmFresh}
              onChange={(e) => setConfirmFresh(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-amber-500"
            />
            <span>
              I confirm this Firebase Web App belongs to me and I want to activate it as the new primary backend for this app.
            </span>
          </label>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-400/30 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Submit */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/15 px-4 py-2.5 text-xs font-semibold text-slate-300 transition hover:bg-white/10"
            >
              Later
            </button>
            <button
              type="submit"
              disabled={activating || !confirmFresh}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-50"
            >
              {activating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Activating Fresh App...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Activate My Firebase & Launch Fresh
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
