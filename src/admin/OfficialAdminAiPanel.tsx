import React, { useEffect, useState } from 'react';
import { Bot, Compass, RefreshCw, Save, Sparkles } from 'lucide-react';
import {
  fetchAdminAiJobsLog,
  saveAppGuideConfig,
  saveOfficialAdminAiConfig,
  subscribeAppGuideConfig,
  subscribeOfficialAdminAiConfig,
} from '../services/aiJobService';
import {
  AiJobRecord,
  AppGuideConfig,
  AppGuideLanguage,
  DEFAULT_APP_GUIDE_CONFIG,
  DEFAULT_OFFICIAL_ADMIN_AI_CONFIG,
  OfficialAdminAiConfig,
  OfficialAdminAiMode,
} from '../types';

interface OfficialAdminAiPanelProps {
  adminUid: string;
  onNotify: (msg: string, isErr?: boolean) => void;
}

export const OfficialAdminAiPanel: React.FC<OfficialAdminAiPanelProps> = ({
  adminUid,
  onNotify,
}) => {
  const [aiCfg, setAiCfg] = useState<OfficialAdminAiConfig>(DEFAULT_OFFICIAL_ADMIN_AI_CONFIG);
  const [guideCfg, setGuideCfg] = useState<AppGuideConfig>(DEFAULT_APP_GUIDE_CONFIG);
  const [savingAi, setSavingAi] = useState(false);
  const [savingGuide, setSavingGuide] = useState(false);
  const [jobs, setJobs] = useState<AiJobRecord[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(false);

  const loadJobs = async () => {
    setLoadingJobs(true);
    try {
      const rows = await fetchAdminAiJobsLog();
      setJobs(rows);
    } catch {
      // ignore if cold
    } finally {
      setLoadingJobs(false);
    }
  };

  useEffect(() => {
    const u1 = subscribeOfficialAdminAiConfig(setAiCfg);
    const u2 = subscribeAppGuideConfig(setGuideCfg);
    void loadJobs();
    return () => {
      u1();
      u2();
    };
  }, []);

  const handleSaveAi = async () => {
    setSavingAi(true);
    try {
      const saved = await saveOfficialAdminAiConfig(aiCfg);
      setAiCfg(saved);
      onNotify('Official Admin AI Auto-Reply configuration updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update Admin AI config.', true);
    } finally {
      setSavingAi(false);
    }
  };

  const handleSaveGuide = async () => {
    setSavingGuide(true);
    try {
      await saveAppGuideConfig({ ...guideCfg, updatedByUid: adminUid });
      onNotify('Interactive App Guide configuration saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save Guide config.', true);
    } finally {
      setSavingGuide(false);
    }
  };

  return (
    <div className="space-y-6 text-slate-100">
      {/* Official Admin Auto-Reply Config */}
      <div className="p-5 rounded-2xl bg-[#182229] border border-emerald-500/30 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-emerald-400" /> Official Admin AI Auto-Reply (Ankon Costa)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Controls AI auto-replies inside direct chats with the Official Admin account, with instant human takeover.
            </p>
          </div>
          <button
            type="button"
            disabled={savingAi}
            onClick={() => void handleSaveAi()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-bold disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {savingAi ? 'Saving...' : 'Save Admin AI'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="flex items-center justify-between p-3 rounded-xl bg-[#0B141A] border border-[#2A3942]">
            <span className="font-semibold">Enable Admin AI Auto-Reply</span>
            <input
              type="checkbox"
              checked={aiCfg.enabled}
              onChange={(e) => setAiCfg((p) => ({ ...p, enabled: e.target.checked }))}
              className="w-4 h-4 accent-emerald-500"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-[#0B141A] border border-[#2A3942]">
            <span className="font-semibold">Disclose AI Identity Badge</span>
            <input
              type="checkbox"
              checked={aiCfg.discloseAiIdentity}
              onChange={(e) => setAiCfg((p) => ({ ...p, discloseAiIdentity: e.target.checked }))}
              className="w-4 h-4 accent-emerald-500"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-[#0B141A] border border-[#2A3942]">
            <span className="font-semibold">Auto-Pause on Manual Admin Reply</span>
            <input
              type="checkbox"
              checked={aiCfg.autoPauseOnHumanReply}
              onChange={(e) => setAiCfg((p) => ({ ...p, autoPauseOnHumanReply: e.target.checked }))}
              className="w-4 h-4 accent-emerald-500"
            />
          </label>

          <div className="p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-between gap-2">
            <span className="font-semibold">Reply Mode</span>
            <select
              value={aiCfg.mode}
              onChange={(e) => setAiCfg((p) => ({ ...p, mode: e.target.value as OfficialAdminAiMode }))}
              className="bg-[#182229] border border-[#2A3942] rounded-lg px-2.5 py-1 text-white"
            >
              <option value="auto">Auto (When Admin Offline)</option>
              <option value="always_on">AI Always On</option>
              <option value="manual">Manual (AI Off)</option>
            </select>
          </div>

          <div className="p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-between gap-2">
            <span className="font-semibold">Personality</span>
            <select
              value={aiCfg.personality}
              onChange={(e) =>
                setAiCfg((p) => ({
                  ...p,
                  personality: e.target.value as OfficialAdminAiConfig['personality'],
                }))
              }
              className="bg-[#182229] border border-[#2A3942] rounded-lg px-2.5 py-1 text-white"
            >
              <option value="friendly">Friendly &amp; Warm</option>
              <option value="professional">Professional &amp; Concise</option>
              <option value="funny">Witty &amp; Fun</option>
            </select>
          </div>

          <div className="p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-between gap-2">
            <span className="font-semibold">Anti-Flood Cooldown (seconds)</span>
            <input
              type="number"
              min={2}
              max={120}
              value={aiCfg.cooldownSec}
              onChange={(e) =>
                setAiCfg((p) => ({ ...p, cooldownSec: Math.max(2, Math.min(120, Number(e.target.value) || 5)) }))
              }
              className="w-20 bg-[#182229] border border-[#2A3942] rounded-lg px-2 py-1 text-white text-right"
            />
          </div>
        </div>

        <div className="space-y-1.5 text-xs">
          <label className="font-semibold text-slate-300 block">Default Welcome / Greeting Prompt:</label>
          <textarea
            rows={2}
            value={aiCfg.autoWelcomeMessage}
            onChange={(e) => setAiCfg((p) => ({ ...p, autoWelcomeMessage: e.target.value }))}
            className="w-full bg-[#0B141A] border border-[#2A3942] rounded-xl px-3 py-2 text-white"
          />
        </div>
      </div>

      {/* App Guide & Screenshots Admin Config */}
      <div className="p-5 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Compass className="w-5 h-5 text-sky-400" /> Interactive App Guide &amp; Screenshots Config
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Configure guided onboarding tours, live UI screen capture, and default guide language.
            </p>
          </div>
          <button
            type="button"
            disabled={savingGuide}
            onClick={() => void handleSaveGuide()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {savingGuide ? 'Saving...' : 'Save Guide Config'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <label className="flex items-center justify-between p-3 rounded-xl bg-[#0B141A] border border-[#2A3942]">
            <span className="font-semibold">App Guide Enabled</span>
            <input
              type="checkbox"
              checked={guideCfg.enabled}
              onChange={(e) => setGuideCfg((p) => ({ ...p, enabled: e.target.checked }))}
              className="w-4 h-4 accent-sky-500"
            />
          </label>
          <label className="flex items-center justify-between p-3 rounded-xl bg-[#0B141A] border border-[#2A3942]">
            <span className="font-semibold">Live UI Screenshots</span>
            <input
              type="checkbox"
              checked={guideCfg.allowScreenshots}
              onChange={(e) => setGuideCfg((p) => ({ ...p, allowScreenshots: e.target.checked }))}
              className="w-4 h-4 accent-sky-500"
            />
          </label>
          <div className="p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-between gap-2">
            <span className="font-semibold">Default Language</span>
            <select
              value={guideCfg.defaultLanguage}
              onChange={(e) =>
                setGuideCfg((p) => ({ ...p, defaultLanguage: e.target.value as AppGuideLanguage }))
              }
              className="bg-[#182229] border border-[#2A3942] rounded-lg px-2 py-1 text-white"
            >
              <option value="en">English</option>
              <option value="bn">বাংলা</option>
              <option value="banglish">Banglish</option>
            </select>
          </div>
        </div>
      </div>

      {/* Detached Background AI Job Log */}
      <div className="p-5 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-white flex items-center gap-2">
            <Bot className="w-4 h-4 text-emerald-400" /> Background AI Generation Jobs ({jobs.length})
          </h4>
          <button
            type="button"
            onClick={() => void loadJobs()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#202C33] text-xs text-slate-200"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingJobs ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
        {jobs.length === 0 ? (
          <p className="text-xs text-slate-400">No background AI jobs logged in current server runtime yet.</p>
        ) : (
          <div className="space-y-1.5 max-h-64 overflow-y-auto">
            {jobs.map((j) => (
              <div
                key={j.id}
                className="p-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-white truncate">
                    {j.kind} · {j.promptPreview || j.id}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    UID: {j.uid.slice(0, 10)}... · {new Date(j.createdAtMs).toLocaleTimeString()}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] shrink-0 ${
                    j.status === 'completed'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : j.status === 'failed'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-sky-500/20 text-sky-300'
                  }`}
                >
                  {j.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
