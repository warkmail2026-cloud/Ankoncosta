import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Cpu,
  Edit3,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  AdminAiDashboardResponse,
  AiProviderType,
  SanitizedAiConfig,
} from '../types';
import {
  activateAdminAiConfig,
  COMPATIBLE_PROVIDER_PRESETS,
  createAdminAiConfig,
  deleteAdminAiConfig,
  fetchAdminAiDashboard,
  GEMINI_MODEL_OPTIONS,
  OPENAI_MODEL_OPTIONS,
  testAdminAiConnection,
  updateAdminAiConfig,
  updateAdminAiSettings,
} from '../services/aiAdminService';

interface AiApiManagementPanelProps {
  canManageConfig?: boolean;
  onAuditLog: (action: string, target: string, details: string) => Promise<void> | void;
}

interface EditorState {
  mode: 'create' | 'edit';
  configId?: string;
  label: string;
  provider: AiProviderType;
  model: string;
  baseUrl: string;
  apiKey: string;
  useServerEnvKey: boolean;
  enabled: boolean;
  activateImmediately: boolean;
  setAsFallback: boolean;
  existingKeyHint?: string;
}

function formatProviderName(provider: AiProviderType): string {
  if (provider === 'gemini') return 'Nexus AI Engine';
  if (provider === 'openai') return 'OpenAI API';
  return 'Compatible AI Provider';
}

function formatModelDisplay(model?: string): string {
  const clean = (model || '').trim();
  if (!clean) return 'Nexus AI 3.5 Fast';
  const match = GEMINI_MODEL_OPTIONS.find((m) => m.id === clean);
  if (match) return match.label;
  if (clean.toLowerCase().startsWith('gemini-')) {
    return clean.replace(/^gemini-/i, 'nexus-ai-');
  }
  return clean;
}

function formatTimestamp(ms?: number): string {
  if (!ms || ms <= 0) return 'Never';
  try {
    return new Date(ms).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Unknown';
  }
}

export const AiApiManagementPanel: React.FC<AiApiManagementPanelProps> = ({
  canManageConfig = true,
  onAuditLog,
}) => {
  const [dashboard, setDashboard] = useState<AdminAiDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Policy draft fields
  const [autoFallbackDraft, setAutoFallbackDraft] = useState(true);
  const [fallbackIdDraft, setFallbackIdDraft] = useState('');
  const [defaultGeminiModelDraft, setDefaultGeminiModelDraft] = useState('gemini-3.5-flash-lite');
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Modal state
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [modalSaving, setModalSaving] = useState(false);
  const [modalTesting, setModalTesting] = useState(false);
  const [modalTestResult, setModalTestResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [modalError, setModalError] = useState('');

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  };

  const applyDashboardData = useCallback((data: AdminAiDashboardResponse) => {
    setDashboard(data);
    setAutoFallbackDraft(data.settings.autoFallbackEnabled);
    setFallbackIdDraft(data.settings.fallbackConfigId || '');
    setDefaultGeminiModelDraft(data.settings.defaultGeminiModel || 'gemini-3.5-flash');
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await fetchAdminAiDashboard();
      applyDashboardData(data);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load AI API configurations.'
      );
    } finally {
      setLoading(false);
    }
  }, [applyDashboardData]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const openCreateModal = () => {
    setShowKeyInput(false);
    setModalError('');
    setModalTestResult(null);
    setEditor({
      mode: 'create',
      label: '',
      provider: 'gemini',
      model: dashboard?.settings.defaultGeminiModel || 'gemini-3.5-flash',
      baseUrl: '',
      apiKey: '',
      useServerEnvKey: false,
      enabled: true,
      activateImmediately: (dashboard?.configs.length ?? 0) === 0,
      setAsFallback: false,
    });
  };

  const openEditModal = (cfg: SanitizedAiConfig) => {
    setShowKeyInput(false);
    setModalError('');
    setModalTestResult(null);
    setEditor({
      mode: 'edit',
      configId: cfg.id,
      label: cfg.label,
      provider: cfg.provider,
      model: cfg.model,
      baseUrl: cfg.baseUrl || '',
      apiKey: '',
      useServerEnvKey: cfg.useServerEnvKey,
      enabled: cfg.enabled,
      activateImmediately: cfg.isActive,
      setAsFallback: cfg.isFallback,
      existingKeyHint: cfg.keyHint,
    });
  };

  const handleToggleAiSupport = async () => {
    if (!dashboard || !canManageConfig) return;
    const nextEnabled = !dashboard.settings.aiSupportEnabled;
    setActionBusyId('master_toggle');
    try {
      const updated = await updateAdminAiSettings({ aiSupportEnabled: nextEnabled });
      applyDashboardData(updated);
      await onAuditLog(
        'toggle_ai_support',
        'app_config/ai_settings',
        `Set AI Support enabled=${nextEnabled}`
      );
      showToast(
        'success',
        nextEnabled
          ? 'AI Support is now live for all users.'
          : 'AI Support paused. Existing user chat histories remain preserved.'
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to update AI Support.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleActivateConfig = async (cfg: SanitizedAiConfig) => {
    if (!canManageConfig) return;
    setActionBusyId(cfg.id);
    try {
      const updated = await activateAdminAiConfig(cfg.id);
      applyDashboardData(updated);
      await onAuditLog(
        'activate_ai_config',
        `admin_ai_configs/${cfg.id}`,
        `Switched active AI provider to ${cfg.label} (${cfg.provider} · ${cfg.model})`
      );
      showToast(
        'success',
        `Switched AI Support to "${cfg.label}" (${cfg.model}) dynamically.`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to switch configuration.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleTestSavedConfig = async (cfg: SanitizedAiConfig) => {
    if (!canManageConfig) return;
    setTestingId(cfg.id);
    try {
      const res = await testAdminAiConnection({ configId: cfg.id });
      if (res.configs && res.settings && res.usageSummary) {
        applyDashboardData({
          ok: true,
          configs: res.configs,
          settings: res.settings,
          serverEnvGeminiAvailable: Boolean(res.serverEnvGeminiAvailable),
          usageSummary: res.usageSummary,
        });
      } else {
        await loadDashboard();
      }
      if (res.ok) {
        showToast('success', res.message || `Connected to ${cfg.label}.`);
      } else {
        showToast('error', res.error || `Connection test failed for ${cfg.label}.`);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Connection test failed.');
    } finally {
      setTestingId(null);
    }
  };

  const handleSetFallback = async (cfg: SanitizedAiConfig) => {
    if (!canManageConfig || cfg.isActive) return;
    setActionBusyId(cfg.id);
    try {
      const nextFb = cfg.isFallback ? '' : cfg.id;
      const updated = await updateAdminAiSettings({ fallbackConfigId: nextFb });
      applyDashboardData(updated);
      await onAuditLog(
        'set_ai_fallback',
        `admin_ai_configs/${cfg.id}`,
        nextFb ? `Set fallback AI config to ${cfg.label}` : 'Cleared fallback AI config'
      );
      showToast(
        'success',
        nextFb ? `"${cfg.label}" set as automatic fallback.` : `Cleared fallback assignment.`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to update fallback.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDeleteConfig = async (cfg: SanitizedAiConfig) => {
    if (!canManageConfig) return;
    setConfirmDeleteId(null);
    setActionBusyId(cfg.id);
    try {
      const updated = await deleteAdminAiConfig(cfg.id);
      applyDashboardData(updated);
      await onAuditLog(
        'delete_ai_config',
        `admin_ai_configs/${cfg.id}`,
        `Deleted AI configuration "${cfg.label}"`
      );
      showToast('success', `Deleted "${cfg.label}".`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to delete configuration.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleSavePolicy = async () => {
    if (!canManageConfig) return;
    setSavingPolicy(true);
    try {
      const updated = await updateAdminAiSettings({
        autoFallbackEnabled: autoFallbackDraft,
        fallbackConfigId: fallbackIdDraft,
        defaultGeminiModel: defaultGeminiModelDraft.trim() || 'gemini-3.5-flash',
      });
      applyDashboardData(updated);
      await onAuditLog(
        'update_ai_policy',
        'app_config/ai_settings',
        `Updated AI fallback/default policy (autoFallback=${autoFallbackDraft}, defaultGemini=${defaultGeminiModelDraft})`
      );
      showToast('success', 'Default model & fallback policy saved to Firestore.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save policy.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleModalTestConnection = async () => {
    if (!editor) return;
    setModalTesting(true);
    setModalTestResult(null);
    setModalError('');
    try {
      const res = await testAdminAiConnection({
        configId: editor.mode === 'edit' && !editor.apiKey.trim() ? editor.configId : undefined,
        provider: editor.provider,
        model: editor.model.trim(),
        baseUrl: editor.provider === 'compatible' ? editor.baseUrl.trim() : undefined,
        apiKey: editor.apiKey.trim() || undefined,
        useServerEnvKey: editor.provider === 'gemini' ? editor.useServerEnvKey : false,
      });
      setModalTestResult({
        ok: res.ok,
        text: res.ok
          ? res.message || `Connected in ${res.latencyMs ?? 0}ms.`
          : res.error || 'Connection test failed.',
      });
      if (res.configs && res.settings && res.usageSummary) {
        applyDashboardData({
          ok: true,
          configs: res.configs,
          settings: res.settings,
          serverEnvGeminiAvailable: Boolean(res.serverEnvGeminiAvailable),
          usageSummary: res.usageSummary,
        });
      }
    } catch (err) {
      setModalTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setModalTesting(false);
    }
  };

  const handleModalSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor || !canManageConfig) return;
    setModalError('');

    if (!editor.label.trim()) {
      setModalError('Enter a configuration label.');
      return;
    }
    if (!editor.model.trim()) {
      setModalError('Select or enter an AI model ID.');
      return;
    }
    if (editor.provider === 'compatible' && !editor.baseUrl.trim()) {
      setModalError('Enter a valid HTTPS Base URL for the compatible AI provider.');
      return;
    }
    if (
      editor.mode === 'create' &&
      !(editor.provider === 'gemini' && editor.useServerEnvKey) &&
      !editor.apiKey.trim()
    ) {
      setModalError('Enter an API key or choose the built-in server AI key.');
      return;
    }

    setModalSaving(true);
    try {
      let updated: AdminAiDashboardResponse;
      if (editor.mode === 'create') {
        updated = await createAdminAiConfig({
          label: editor.label.trim(),
          provider: editor.provider,
          model: editor.model.trim(),
          baseUrl: editor.provider === 'compatible' ? editor.baseUrl.trim() : undefined,
          apiKey: editor.apiKey.trim(),
          useServerEnvKey: editor.provider === 'gemini' ? editor.useServerEnvKey : false,
          enabled: editor.enabled,
          activateImmediately: editor.activateImmediately,
          setAsFallback: editor.setAsFallback,
        });
        await onAuditLog(
          'create_ai_config',
          'admin_ai_configs',
          `Added AI configuration "${editor.label.trim()}" (${editor.provider} · ${editor.model.trim()})`
        );
        showToast('success', `Saved "${editor.label.trim()}" securely.`);
      } else if (editor.configId) {
        updated = await updateAdminAiConfig(editor.configId, {
          label: editor.label.trim(),
          provider: editor.provider,
          model: editor.model.trim(),
          baseUrl: editor.provider === 'compatible' ? editor.baseUrl.trim() : undefined,
          apiKey: editor.apiKey.trim() || undefined,
          useServerEnvKey: editor.provider === 'gemini' ? editor.useServerEnvKey : false,
          enabled: editor.enabled,
          isFallback: editor.setAsFallback,
        });
        if (editor.activateImmediately) {
          updated = await activateAdminAiConfig(editor.configId);
        }
        await onAuditLog(
          'update_ai_config',
          `admin_ai_configs/${editor.configId}`,
          `Updated AI configuration "${editor.label.trim()}" (${editor.provider} · ${editor.model.trim()})`
        );
        showToast('success', `Updated "${editor.label.trim()}".`);
      } else {
        return;
      }

      applyDashboardData(updated);
      setEditor(null);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to save configuration.');
    } finally {
      setModalSaving(false);
    }
  };

  if (loading && !dashboard) {
    return (
      <div className="max-w-6xl space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-28 rounded-2xl bg-[#111B21] border border-[#222E35] animate-pulse p-5"
            />
          ))}
        </div>
        <div className="h-64 rounded-2xl bg-[#111B21] border border-[#222E35] animate-pulse" />
      </div>
    );
  }

  if (loadError && !dashboard) {
    return (
      <div className="max-w-3xl rounded-2xl bg-[#111B21] border border-rose-500/30 p-6 space-y-3">
        <div className="flex items-center gap-2.5 text-rose-400">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <h2 className="text-base font-display font-bold">Unable to Load AI Management</h2>
        </div>
        <p className="text-xs text-[#8696A0]">{loadError}</p>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-2"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  const settings = dashboard?.settings;
  const configs = dashboard?.configs || [];
  const usage = dashboard?.usageSummary || {
    totalRequests: 0,
    totalSuccess: 0,
    totalErrors: 0,
    totalFallbacks: 0,
    successRatePct: 100,
  };
  const activeConfig = configs.find((c) => c.id === settings?.activeConfigId) || configs.find((c) => c.isActive);
  const nonActiveConfigs = configs.filter((c) => !c.isActive && c.enabled);

  return (
    <div className="max-w-6xl space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-display font-bold text-[#E9EDEF]">
            AI API Management & Live Routing
          </h2>
          <p className="text-xs text-[#8696A0] mt-0.5">
            Configure Nexus AI Engine, OpenAI, and compatible providers powering AI Chat, NEXUS AI Companion, Instant Translator, and Voice-to-Text. Keys are AES-256 encrypted server-side and never exposed to client JS.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => void loadDashboard()}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {canManageConfig && (
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Add API Configuration</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Toast Feedback */}
      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-[#25D366]/10 border-[#25D366]/30 text-[#25D366]'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span className="break-words">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="p-1 rounded hover:bg-black/15 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4 Overview Status Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Active AI Provider */}
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#8696A0]">Active AI Provider</span>
            <Bot className="w-4 h-4 text-[#25D366] shrink-0" />
          </div>
          <p className="text-base font-display font-bold text-[#E9EDEF] truncate">
            {settings ? formatProviderName(settings.activeProvider) : 'Nexus AI Engine'}
          </p>
          <p className="text-xs text-[#8696A0] truncate">
            {settings?.activeLabel || 'Primary AI Engine'}
          </p>
        </div>

        {/* Card 2: Connection Status */}
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#8696A0]">API Connection Status</span>
            <Activity className="w-4 h-4 text-[#53BDEB] shrink-0" />
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`text-base font-display font-bold ${
                settings?.connectionStatus === 'connected'
                  ? 'text-[#25D366]'
                  : settings?.connectionStatus === 'error'
                    ? 'text-rose-400'
                    : 'text-amber-400'
              }`}
            >
              {settings?.connectionStatus === 'connected'
                ? 'Connected'
                : settings?.connectionStatus === 'error'
                  ? 'Connection Error'
                  : 'Untested'}
            </span>
          </div>
          <p className="text-xs text-[#8696A0] tabular-nums truncate">
            {activeConfig?.lastLatencyMs !== undefined
              ? `Last latency: ${activeConfig.lastLatencyMs}ms`
              : activeConfig?.lastTestedAtMs
                ? `Tested ${formatTimestamp(activeConfig.lastTestedAtMs)}`
                : 'Run Test Connection to verify'}
          </p>
        </div>

        {/* Card 3: Active Model */}
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#8696A0]">Selected AI Model</span>
            <Cpu className="w-4 h-4 text-amber-400 shrink-0" />
          </div>
          <p className="text-sm font-mono font-bold text-[#E9EDEF] truncate">
            {formatModelDisplay(settings?.activeModel)}
          </p>
          <p className="text-xs text-[#8696A0] truncate">
            {settings?.autoFallbackEnabled
              ? `Fallback: ${
                  configs.find((c) => c.id === settings.fallbackConfigId)?.label ||
                  (dashboard?.serverEnvGeminiAvailable ? 'Built-in Server AI Key' : 'None')
                }`
              : 'Auto-fallback disabled'}
          </p>
        </div>

        {/* Card 4: AI Support Master Control */}
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#8696A0]">AI Support Status</span>
            <Power
              className={`w-4 h-4 shrink-0 ${
                settings?.aiSupportEnabled ? 'text-[#25D366]' : 'text-rose-400'
              }`}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-base font-display font-bold text-[#E9EDEF]">
              {settings?.aiSupportEnabled ? 'Enabled' : 'Disabled'}
            </span>
            {canManageConfig && (
              <button
                type="button"
                disabled={actionBusyId === 'master_toggle'}
                onClick={() => void handleToggleAiSupport()}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  settings?.aiSupportEnabled
                    ? 'bg-[#25D366]/15 text-[#25D366] hover:bg-[#25D366]/25'
                    : 'bg-rose-500/20 text-rose-400 hover:bg-rose-500/30'
                }`}
              >
                {actionBusyId === 'master_toggle'
                  ? 'Updating...'
                  : settings?.aiSupportEnabled
                    ? 'Turn Off'
                    : 'Turn On'}
              </button>
            )}
          </div>
          <p className="text-xs text-[#8696A0] tabular-nums truncate">
            Updated {formatTimestamp(settings?.updatedAtMs)}
          </p>
        </div>
      </div>

      {/* Live Usage Statistics Strip */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-[#222E35]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#25D366]" />
            <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
              AI Support Usage Telemetry
            </h3>
          </div>
          <span className="text-xs text-[#8696A0] tabular-nums">
            Live counters across all AI Support chat completions
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4">
          <div>
            <p className="text-xs text-[#8696A0]">Total Requests</p>
            <p className="text-xl font-display font-bold text-[#E9EDEF] tabular-nums mt-0.5">
              {usage.totalRequests.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8696A0]">Successful Responses</p>
            <p className="text-xl font-display font-bold text-[#25D366] tabular-nums mt-0.5">
              {usage.totalSuccess.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8696A0]">Success Rate</p>
            <p className="text-xl font-display font-bold text-[#53BDEB] tabular-nums mt-0.5">
              {usage.successRatePct}%
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8696A0]">Fallback Activations</p>
            <p className="text-xl font-display font-bold text-amber-400 tabular-nums mt-0.5">
              {usage.totalFallbacks.toLocaleString()}
            </p>
          </div>
        </div>
      </div>

      {/* Saved Configurations List */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#222E35] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
              Saved API Configurations ({configs.length})
            </h3>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Switch active API provider dynamically without forcing users to refresh or reinstall.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-[#8696A0]">
            <ShieldCheck className="w-4 h-4 text-[#25D366]" />
            <span>Firestore private + server encrypted</span>
          </div>
        </div>

        {configs.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <KeyRound className="w-8 h-8 text-[#8696A0] mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#E9EDEF]">
                No custom AI configurations saved yet
              </p>
              <p className="text-xs text-[#8696A0] max-w-md mx-auto">
                Add Nexus AI Engine, OpenAI, or any OpenAI-compatible AI provider API key to control AI Support routing.
              </p>
            </div>
            {canManageConfig && (
              <button
                type="button"
                onClick={openCreateModal}
                className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Add First Configuration</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#222E35]">
            {configs.map((cfg) => {
              const isBusy = actionBusyId === cfg.id;
              const isTesting = testingId === cfg.id;

              return (
                <div
                  key={cfg.id}
                  className={`p-4 sm:p-5 transition-colors ${
                    cfg.isActive ? 'bg-[#005C4B]/12' : 'hover:bg-[#17232A]'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    {/* Left Info Column */}
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-display font-bold text-[#E9EDEF]">
                          {cfg.label}
                        </h4>
                        {cfg.isActive && (
                          <span className="text-xs font-semibold text-[#25D366]">
                            · Active Provider
                          </span>
                        )}
                        {cfg.isFallback && !cfg.isActive && (
                          <span className="text-xs font-semibold text-amber-400">
                            · Auto-Fallback
                          </span>
                        )}
                        {!cfg.enabled && (
                          <span className="text-xs font-semibold text-rose-400">
                            · Disabled
                          </span>
                        )}
                      </div>

                      {/* Clean unboxed typographic metadata */}
                      <div className="flex items-center gap-2 flex-wrap text-xs text-[#8696A0]">
                        <span className="text-[#E9EDEF]/90 font-medium">
                          {formatProviderName(cfg.provider)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[#53BDEB]">{formatModelDisplay(cfg.model)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{cfg.keyHint}</span>
                        {cfg.baseUrl && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono truncate max-w-[240px]">{cfg.baseUrl}</span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-3 flex-wrap text-[11px] text-[#8696A0] tabular-nums">
                        <span
                          className={
                            cfg.status === 'connected'
                              ? 'text-[#25D366] font-medium'
                              : cfg.status === 'error'
                                ? 'text-rose-400 font-medium'
                                : 'text-amber-400 font-medium'
                          }
                        >
                          Status:{' '}
                          {cfg.status === 'connected'
                            ? 'Connected'
                            : cfg.status === 'error'
                              ? 'Error'
                              : 'Untested'}
                        </span>
                        <span aria-hidden="true">/</span>
                        <span>Requests: {cfg.usageCount.toLocaleString()}</span>
                        <span aria-hidden="true">/</span>
                        <span>Errors: {cfg.errorCount.toLocaleString()}</span>
                        {cfg.lastLatencyMs !== undefined && (
                          <>
                            <span aria-hidden="true">/</span>
                            <span>Latency: {cfg.lastLatencyMs}ms</span>
                          </>
                        )}
                        <span aria-hidden="true">/</span>
                        <span>Updated: {formatTimestamp(cfg.updatedAtMs)}</span>
                      </div>

                      {cfg.lastTestError && (
                        <p className="text-xs text-rose-400 pt-1 break-words">
                          Last error: {cfg.lastTestError}
                        </p>
                      )}
                    </div>

                    {/* Right Action Buttons */}
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      <button
                        type="button"
                        disabled={isTesting || isBusy || !canManageConfig}
                        onClick={() => void handleTestSavedConfig(cfg)}
                        className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        {isTesting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Zap className="w-3.5 h-3.5 text-[#53BDEB]" />
                        )}
                        <span>{isTesting ? 'Testing...' : 'Test API'}</span>
                      </button>

                      {!cfg.isActive && canManageConfig && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleActivateConfig(cfg)}
                          className="px-3 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>Set Active</span>
                        </button>
                      )}

                      {!cfg.isActive && canManageConfig && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSetFallback(cfg)}
                          className={`px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 ${
                            cfg.isFallback
                              ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                              : 'bg-[#202C33] hover:bg-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]'
                          }`}
                        >
                          <span>{cfg.isFallback ? 'Fallback On' : 'Set Fallback'}</span>
                        </button>
                      )}

                      {canManageConfig && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openEditModal(cfg)}
                          aria-label={`Edit ${cfg.label}`}
                          className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                      )}

                      {canManageConfig &&
                        (confirmDeleteId === cfg.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteConfig(cfg)}
                              className="px-3 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold whitespace-nowrap shrink-0"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-2 rounded-xl bg-[#202C33] text-xs text-[#8696A0] whitespace-nowrap shrink-0"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(cfg.id)}
                            aria-label={`Delete ${cfg.label}`}
                            className="p-2 rounded-xl bg-[#202C33] hover:bg-rose-500/20 text-[#8696A0] hover:text-rose-400 transition-colors shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Default Model & Automatic Fallback Policy */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
        <div>
          <h3 className="text-sm font-display font-bold text-[#E9EDEF]">
            Default Model & Automatic Fallback Policy
          </h3>
          <p className="text-xs text-[#8696A0] mt-0.5">
            Automatically failover to a secondary API provider if the active provider experiences rate limits or outages.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
              Default Built-in AI Model
            </label>
            <select
              disabled={!canManageConfig}
              value={defaultGeminiModelDraft}
              onChange={(e) => setDefaultGeminiModelDraft(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            >
              {GEMINI_MODEL_OPTIONS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
              Secondary Fallback Configuration
            </label>
            <select
              disabled={!canManageConfig}
              value={fallbackIdDraft}
              onChange={(e) => setFallbackIdDraft(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
            >
              <option value="">
                {dashboard?.serverEnvGeminiAvailable
                  ? 'Built-in Server AI Key Fallback'
                  : 'No Secondary Fallback'}
              </option>
              {nonActiveConfigs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({formatProviderName(c.provider)} · {formatModelDisplay(c.model)})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col justify-end">
            <label className="flex items-center justify-between gap-3 h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] cursor-pointer">
              <span className="text-xs font-medium text-[#E9EDEF]">Enable Auto-Fallback</span>
              <input
                type="checkbox"
                disabled={!canManageConfig}
                checked={autoFallbackDraft}
                onChange={(e) => setAutoFallbackDraft(e.target.checked)}
                className="w-4 h-4 accent-[#25D366]"
              />
            </label>
          </div>
        </div>

        {canManageConfig && (
          <div className="flex items-center justify-end pt-1">
            <button
              type="button"
              disabled={savingPolicy}
              onClick={() => void handleSavePolicy()}
              className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {savingPolicy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{savingPolicy ? 'Saving...' : 'Save Fallback Policy'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Add / Edit AI Configuration Modal */}
      {editor && (
        <div
          onClick={() => !modalSaving && setEditor(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-3xl bg-[#111B21] border border-[#2A3942] p-5 sm:p-6 space-y-4 custom-scrollbar"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-display font-bold text-[#E9EDEF]">
                  {editor.mode === 'create' ? 'Add AI API Configuration' : 'Edit AI Configuration'}
                </h3>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  API keys are encrypted on the server and never exposed in client JavaScript.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !modalSaving && setEditor(null)}
                aria-label="Close configuration dialog"
                className="p-2 rounded-full text-[#8696A0] hover:bg-[#202C33]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleModalSave} className="space-y-4">
              {/* Configuration Name */}
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                  Configuration Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={editor.label}
                  onChange={(e) => setEditor({ ...editor, label: e.target.value })}
                  placeholder="e.g., Production Primary AI or OpenAI Primary"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
                />
              </div>

              {/* Provider Selector */}
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                  AI Provider
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'gemini', label: 'Nexus AI Engine' },
                      { id: 'openai', label: 'OpenAI' },
                      { id: 'compatible', label: 'Compatible API' },
                    ] as const
                  ).map((p) => {
                    const selected = editor.provider === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          const defaultModel =
                            p.id === 'gemini'
                              ? 'gemini-3.5-flash'
                              : p.id === 'openai'
                                ? 'gpt-4o-mini'
                                : 'openai/gpt-4o-mini';
                          const defaultBase =
                            p.id === 'compatible'
                              ? editor.baseUrl || 'https://openrouter.ai/api/v1'
                              : '';
                          setEditor({
                            ...editor,
                            provider: p.id,
                            model: defaultModel,
                            baseUrl: defaultBase,
                            useServerEnvKey: p.id === 'gemini' ? editor.useServerEnvKey : false,
                          });
                          setModalTestResult(null);
                        }}
                        className={`px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                          selected
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#202C33] border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compatible Provider Presets & Base URL */}
              {editor.provider === 'compatible' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                      Quick Provider Preset
                    </label>
                    <select
                      onChange={(e) => {
                        const preset = COMPATIBLE_PROVIDER_PRESETS.find(
                          (x) => x.id === e.target.value
                        );
                        if (!preset || preset.id === 'custom') return;
                        setEditor({
                          ...editor,
                          baseUrl: preset.baseUrl,
                          model: preset.defaultModel || editor.model,
                          label: editor.label || preset.name,
                        });
                      }}
                      defaultValue=""
                      className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
                    >
                      <option value="">Choose a preset (optional)...</option>
                      {COMPATIBLE_PROVIDER_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                      HTTPS Base URL (OpenAI Chat Completions Compatible)
                    </label>
                    <div className="relative">
                      <Globe className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="url"
                        required
                        value={editor.baseUrl}
                        onChange={(e) => setEditor({ ...editor, baseUrl: e.target.value })}
                        placeholder="https://api.groq.com/openai/v1"
                        className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Model Picker & Custom Model Input */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#8696A0]">AI Model ID</label>
                {editor.provider === 'gemini' && (
                  <div className="flex flex-wrap gap-1.5">
                    {GEMINI_MODEL_OPTIONS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setEditor({ ...editor, model: m.id })}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                          editor.model === m.id
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#202C33] border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                )}

                {editor.provider === 'openai' && (
                  <div className="flex flex-wrap gap-1.5">
                    {OPENAI_MODEL_OPTIONS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setEditor({ ...editor, model: m.id })}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border ${
                          editor.model === m.id
                            ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                            : 'bg-[#202C33] border-[#2A3942] text-[#8696A0] hover:text-[#E9EDEF]'
                        }`}
                      >
                        {m.id}
                      </button>
                    ))}
                  </div>
                )}

                <input
                  type="text"
                  required
                  maxLength={120}
                  value={editor.model}
                  onChange={(e) => setEditor({ ...editor, model: e.target.value })}
                  placeholder="Model identifier (e.g. gpt-4o-mini or custom model ID)"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
                />
              </div>

              {/* Built-in Server Secret Option */}
              {editor.provider === 'gemini' && (
                <label className="flex items-start gap-3 p-3 rounded-xl bg-[#0B141A] border border-[#222E35] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editor.useServerEnvKey}
                    onChange={(e) =>
                      setEditor({ ...editor, useServerEnvKey: e.target.checked })
                    }
                    className="w-4 h-4 mt-0.5 accent-[#25D366]"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#E9EDEF]">
                      Use Built-in Server AI Key
                    </p>
                    <p className="text-[11px] text-[#8696A0] mt-0.5">
                      {dashboard?.serverEnvGeminiAvailable
                        ? 'Built-in server AI key is active and ready.'
                        : 'No built-in server key detected — uncheck to provide a custom API key.'}
                    </p>
                  </div>
                </label>
              )}

              {/* API Key Input */}
              {!(editor.provider === 'gemini' && editor.useServerEnvKey) && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-[#8696A0]">
                      API Key{' '}
                      {editor.mode === 'edit' && editor.existingKeyHint
                        ? `(Current: ${editor.existingKeyHint})`
                        : ''}
                    </label>
                  </div>
                  <div className="relative">
                    <input
                      type={showKeyInput ? 'text' : 'password'}
                      autoComplete="off"
                      spellCheck={false}
                      value={editor.apiKey}
                      onChange={(e) => setEditor({ ...editor, apiKey: e.target.value })}
                      placeholder={
                        editor.mode === 'edit'
                          ? 'Leave blank to keep existing encrypted key'
                          : 'Paste private API key here'
                      }
                      className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-mono text-[#E9EDEF] focus:outline-none focus:border-[#25D366]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKeyInput((p) => !p)}
                      aria-label={showKeyInput ? 'Hide API key' : 'Show API key'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#8696A0] hover:text-[#E9EDEF]"
                    >
                      {showKeyInput ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#0B141A] border border-[#222E35] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editor.activateImmediately}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        activateImmediately: e.target.checked,
                        setAsFallback: e.target.checked ? false : editor.setAsFallback,
                      })
                    }
                    className="w-4 h-4 accent-[#25D366]"
                  />
                  <span className="text-xs text-[#E9EDEF]">Activate immediately</span>
                </label>

                <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#0B141A] border border-[#222E35] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editor.enabled}
                    onChange={(e) => setEditor({ ...editor, enabled: e.target.checked })}
                    className="w-4 h-4 accent-[#25D366]"
                  />
                  <span className="text-xs text-[#E9EDEF]">Configuration enabled</span>
                </label>
              </div>

              {/* Test Result & Errors */}
              {modalTestResult && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    modalTestResult.ok
                      ? 'bg-[#25D366]/10 border-[#25D366]/30 text-[#25D366]'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                  }`}
                >
                  {modalTestResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span className="break-words">{modalTestResult.text}</span>
                </div>
              )}

              {modalError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
                  {modalError}
                </div>
              )}

              {/* Modal Footer Buttons */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={modalTesting || modalSaving}
                  onClick={() => void handleModalTestConnection()}
                  className="px-4 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {modalTesting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Zap className="w-3.5 h-3.5 text-[#53BDEB]" />
                  )}
                  <span>{modalTesting ? 'Testing Connection...' : 'Test API Connection'}</span>
                </button>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={modalSaving}
                    onClick={() => setEditor(null)}
                    className="px-4 py-2.5 rounded-xl bg-[#202C33] text-xs font-semibold text-[#8696A0] hover:text-[#E9EDEF]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={modalSaving}
                    className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {modalSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {modalSaving
                        ? 'Saving...'
                        : editor.mode === 'create'
                          ? 'Save Configuration'
                          : 'Update Configuration'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
