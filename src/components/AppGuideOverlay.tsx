import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Camera,
  CheckCircle2,
  Compass,
  Gamepad2,
  HelpCircle,
  Lock,
  Navigation,
  Send,
  ShieldAlert,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { useAppGuide } from '../contexts/GuideContext';
import {
  exportGuideCatalogSummary,
  pickLocalizedText,
  PLATFORM_COMPARISON_NOTES,
} from '../data/appGuideCatalog';
import { askAppGuideAi } from '../services/aiJobService';
import { captureLiveGuideScreenshot, ScreenCaptureResult } from '../utils/screenCaptureHelper';
import { AppGuideLanguage } from '../types';

const LANG_OPTIONS: Array<{ id: AppGuideLanguage; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'bn', label: 'বাংলা' },
  { id: 'banglish', label: 'Banglish' },
];

export const AppGuideOverlay: React.FC = () => {
  const {
    guideConfig,
    guides,
    language,
    setLanguage,
    isDrawerOpen,
    closeDrawer,
    drawerTab,
    setDrawerTab,
    activeGuide,
    stepIndex,
    currentStep,
    confirmedSteps,
    startGuide,
    nextStep,
    prevStep,
    confirmCurrentStep,
    cancelGuide,
    navigateForStep,
  } = useAppGuide();

  const [targetRect, setTargetRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const [captureResult, setCaptureResult] = useState<ScreenCaptureResult | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [screenshotModalOpen, setScreenshotModalOpen] = useState(false);

  // Ask AI Guide Chat state
  const [askInput, setAskInput] = useState('');
  const [askLoading, setAskLoading] = useState(false);
  const [askHistory, setAskHistory] = useState<
    Array<{
      id: string;
      role: 'user' | 'assistant';
      text: string;
      suggestedGuideId?: string | null;
    }>
  >([]);

  // Track highlighted DOM target bounding box smoothly when an interactive guide is active
  useEffect(() => {
    if (!currentStep?.targetSelector) {
      setTargetRect(null);
      return;
    }

    let rafId: number | null = null;
    const measure = () => {
      const el = document.querySelector(currentStep.targetSelector || '') as HTMLElement | null;
      if (!el) {
        setTargetRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) {
        setTargetRect(null);
        return;
      }
      setTargetRect({
        top: Math.max(4, r.top - 4),
        left: Math.max(4, r.left - 4),
        width: r.width + 8,
        height: r.height + 8,
      });
    };

    const scheduleMeasure = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(measure);
    };

    const t1 = window.setTimeout(() => {
      const el = document.querySelector(currentStep.targetSelector || '') as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      }
      measure();
    }, 180);

    const interval = window.setInterval(scheduleMeasure, 550);
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('scroll', scheduleMeasure, true);
    return () => {
      window.clearTimeout(t1);
      window.clearInterval(interval);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
    };
  }, [currentStep?.id, currentStep?.targetSelector]);

  const handleCaptureStepScreenshot = async () => {
    if (guideConfig.allowScreenshots === false) return;
    setCapturing(true);
    try {
      const shot = await captureLiveGuideScreenshot({
        targetSelector: currentStep?.targetSelector,
        stepNumber: stepIndex + 1,
        stepTitle: currentStep
          ? pickLocalizedText(
              language,
              currentStep.titleEn,
              currentStep.titleBn,
              currentStep.titleBanglish
            )
          : 'Nexus Chat Pro Screen',
      });
      setCaptureResult(shot);
      setScreenshotModalOpen(true);
    } finally {
      setCapturing(false);
    }
  };

  const handleAskSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = askInput.trim();
    if (!q || askLoading) return;
    const userMsg = { id: `u_${Date.now()}`, role: 'user' as const, text: q };
    setAskHistory((prev) => [...prev, userMsg]);
    setAskInput('');
    setAskLoading(true);
    try {
      const res = await askAppGuideAi({
        question: q,
        language,
        catalogSummary: exportGuideCatalogSummary(guides),
      });
      setAskHistory((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          suggestedGuideId: res.suggestedGuideId,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to answer right now.';
      setAskHistory((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text: msg,
        },
      ]);
    } finally {
      setAskLoading(false);
    }
  };

  if (guideConfig.enabled === false && !activeGuide) return null;

  return (
    <div data-guide-overlay-root="true">
      {/* Live Target Spotlight Ring when Interactive Guide is active */}
      {activeGuide && currentStep && targetRect && (
        <div
          className="fixed z-[1190] pointer-events-none rounded-2xl border-2 border-[#25D366] shadow-[0_0_0_4px_rgba(37,211,102,0.22),0_0_24px_rgba(37,211,102,0.45)] transition-all duration-200"
          style={{
            top: targetRect.top,
            left: targetRect.left,
            width: targetRect.width,
            height: targetRect.height,
          }}
        >
          <span className="absolute -top-3 left-3 px-2 py-0.5 rounded-full bg-[#052E1E] border border-emerald-400 text-[10px] font-bold text-emerald-300 shadow">
            Step {stepIndex + 1}/{activeGuide.steps.length}
          </span>
        </div>
      )}

      {/* Interactive Step Floating Control Card */}
      {activeGuide && currentStep && (
        <div className="fixed bottom-4 left-3 right-3 sm:left-auto sm:right-5 sm:w-[400px] z-[1200] rounded-2xl bg-[#0B171D]/95 backdrop-blur-xl border border-emerald-500/40 shadow-[0_20px_55px_rgba(0,0,0,0.65)] p-4 text-slate-100">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 text-[10px] font-bold uppercase tracking-wider">
                  Guided Mode · {stepIndex + 1}/{activeGuide.steps.length}
                </span>
                {currentStep.isSensitive && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/35 text-[10px] font-bold uppercase inline-flex items-center gap-1">
                    <ShieldAlert className="w-3 h-3" /> Sensitive Step
                  </span>
                )}
              </div>
              <h3 className="text-[15px] font-bold text-white mt-1.5 leading-snug">
                {pickLocalizedText(
                  language,
                  currentStep.titleEn,
                  currentStep.titleBn,
                  currentStep.titleBanglish
                )}
              </h3>
            </div>
            <button
              type="button"
              onClick={cancelGuide}
              aria-label="Cancel Guide"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed mt-2">
            {pickLocalizedText(
              language,
              currentStep.instructionEn,
              currentStep.instructionBn,
              currentStep.instructionBanglish
            )}
          </p>

          {currentStep.isSensitive && (
            <div className="mt-2.5 p-2.5 rounded-xl bg-amber-500/12 border border-amber-500/30 flex items-start gap-2 text-[11px] text-amber-200">
              <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>
                {pickLocalizedText(
                  language,
                  activeGuide.sensitiveWarningEn ||
                    'This setting affects account security. Confirm before continuing.',
                  activeGuide.sensitiveWarningBn,
                  activeGuide.sensitiveWarningBanglish
                )}
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 mt-3 pt-2.5 border-t border-white/10">
            <button
              type="button"
              onClick={() => navigateForStep(currentStep)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-emerald-300 border border-emerald-500/30"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>
                {pickLocalizedText(
                  language,
                  currentStep.actionLabelEn || 'Go To Screen',
                  currentStep.actionLabelBn,
                  currentStep.actionLabelBanglish
                )}
              </span>
            </button>

            {guideConfig.allowScreenshots !== false && (
              <button
                type="button"
                disabled={capturing}
                onClick={handleCaptureStepScreenshot}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-sky-300 border border-sky-500/30 disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{capturing ? 'Capturing...' : 'Real Screenshot'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={confirmCurrentStep}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                confirmedSteps[currentStep.id]
                  ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400'
                  : 'bg-[#202C33] text-slate-200 border-white/15 hover:bg-white/10'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{confirmedSteps[currentStep.id] ? 'Confirmed' : 'Confirm Completed'}</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 mt-3">
            <button
              type="button"
              onClick={prevStep}
              disabled={stepIndex <= 0}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-300 disabled:opacity-35"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Previous Step</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cancelGuide}
                className="px-2.5 py-1.5 rounded-xl text-xs font-medium text-rose-300 hover:bg-rose-500/15"
              >
                Cancel Guide
              </button>
              <button
                type="button"
                disabled={Boolean(currentStep.requiresConfirmation && !confirmedSteps[currentStep.id])}
                onClick={nextStep}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-bold disabled:opacity-40 transition-colors"
              >
                <span>
                  {stepIndex + 1 >= activeGuide.steps.length ? 'Finish' : 'Next Step'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Guide Drawer Modal */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-[1180] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl h-[88vh] sm:h-[82vh] bg-[#111B21] text-[#E9EDEF] rounded-t-3xl sm:rounded-3xl border border-emerald-500/25 shadow-2xl flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-4 py-3.5 bg-gradient-to-r from-[#071D15] via-[#0F241C] to-[#111B21] border-b border-emerald-500/25 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
                  <Compass className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[16px] font-bold text-white truncate">
                    Nexus AI App Guide &amp; Walkthrough
                  </h2>
                  <p className="text-[11px] text-emerald-300/90 truncate">
                    Interactive step-by-step tours · Real UI screenshots · EN / বাংলা / Banglish
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close App Guide"
                className="p-2 rounded-full text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Language + Tab Bar */}
            <div className="px-4 py-2.5 bg-[#0B141A] border-b border-[#222E35] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDrawerTab('guides')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                    drawerTab === 'guides'
                      ? 'bg-emerald-500 text-[#052E1E]'
                      : 'bg-[#202C33] text-slate-300 hover:bg-[#2A3942]'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" /> Interactive Guides
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('ask')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                    drawerTab === 'ask'
                      ? 'bg-emerald-500 text-[#052E1E]'
                      : 'bg-[#202C33] text-slate-300 hover:bg-[#2A3942]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" /> Ask Guide AI
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('platforms')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                    drawerTab === 'platforms'
                      ? 'bg-emerald-500 text-[#052E1E]'
                      : 'bg-[#202C33] text-slate-300 hover:bg-[#2A3942]'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" /> Web vs PWA vs APK
                </button>
              </div>

              <div className="flex items-center gap-1 bg-[#202C33] p-0.5 rounded-xl">
                {LANG_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLanguage(opt.id)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                      language === opt.id
                        ? 'bg-emerald-500 text-[#052E1E]'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
              {drawerTab === 'guides' && (
                <>
                  {guideConfig.allowScreenshots !== false && (
                    <div className="p-3 rounded-2xl bg-[#0F1E26] border border-sky-500/25 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-sky-300 flex items-center gap-1.5">
                          <Camera className="w-3.5 h-3.5" /> Capture Live Screen Preview
                        </p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Captures the actual rendered Nexus Chat Pro screen right now (no fake mockups).
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={capturing}
                        onClick={handleCaptureStepScreenshot}
                        className="px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs font-semibold text-sky-200 shrink-0"
                      >
                        {capturing ? 'Capturing...' : 'Capture Now'}
                      </button>
                    </div>
                  )}

                  {guides.map((guide) => (
                    <div
                      key={guide.id}
                      className="p-3.5 rounded-2xl bg-[#182229] border border-[#2A3942] hover:border-emerald-500/40 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-bold uppercase">
                              {guide.category}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              {guide.steps.length} step{guide.steps.length === 1 ? '' : 's'}
                            </span>
                          </div>
                          <h3 className="text-[14.5px] font-bold text-white mt-1">
                            {pickLocalizedText(
                              language,
                              guide.titleEn,
                              guide.titleBn,
                              guide.titleBanglish
                            )}
                          </h3>
                          <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                            {pickLocalizedText(
                              language,
                              guide.summaryEn,
                              guide.summaryBn,
                              guide.summaryBanglish
                            )}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => startGuide(guide.id)}
                          className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-bold shrink-0 inline-flex items-center gap-1.5"
                        >
                          <Gamepad2 className="w-3.5 h-3.5" />
                          <span>Start Guide</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </>
              )}

              {drawerTab === 'ask' && (
                <div className="flex flex-col h-full min-h-[360px]">
                  <div className="flex-1 space-y-3 pb-4">
                    {askHistory.length === 0 && (
                      <div className="p-4 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-2.5">
                        <div className="flex items-center gap-2 text-emerald-300 text-xs font-bold">
                          <HelpCircle className="w-4 h-4" />
                          <span>Ask anything about Nexus Chat Pro (EN / বাংলা / Banglish)</span>
                        </div>
                        <p className="text-xs text-slate-300">
                          Answers only reference verified live routes and real settings inside this app.
                        </p>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {[
                            'How do I add a Google Passkey?',
                            'bKash দিয়ে VIP প্ল্যান কীভাবে নিব?',
                            'Offline Nearby Chat ki vabe kaj kore?',
                          ].map((sample) => (
                            <button
                              key={sample}
                              type="button"
                              onClick={() => setAskInput(sample)}
                              className="px-2.5 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[11px] text-emerald-200 border border-emerald-500/20 text-left"
                            >
                              {sample}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {askHistory.map((item) => (
                      <div
                        key={item.id}
                        className={`p-3 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                          item.role === 'user'
                            ? 'bg-[#005C4B] text-white ml-8'
                            : 'bg-[#182229] border border-[#2A3942] text-slate-100 mr-4'
                        }`}
                      >
                        <p>{item.text}</p>
                        {item.suggestedGuideId && (
                          <button
                            type="button"
                            onClick={() => startGuide(item.suggestedGuideId!)}
                            className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500 text-[#052E1E] font-bold text-[11px]"
                          >
                            <Navigation className="w-3 h-3" /> Start Interactive Guide
                          </button>
                        )}
                      </div>
                    ))}

                    {askLoading && (
                      <div className="p-3 rounded-2xl bg-[#182229] border border-[#2A3942] text-xs text-emerald-300">
                        Checking verified app documentation...
                      </div>
                    )}
                  </div>

                  <form
                    onSubmit={handleAskSubmit}
                    className="flex items-center gap-2 pt-2 border-t border-[#222E35]"
                  >
                    <input
                      type="text"
                      value={askInput}
                      onChange={(e) => setAskInput(e.target.value)}
                      placeholder={
                        language === 'bn'
                          ? 'প্রশ্ন লিখুন (বাংলা / ইংরেজি)...'
                          : language === 'banglish'
                            ? 'Proshno likhun (Banglish)...'
                            : 'Ask how to use any feature...'
                      }
                      className="flex-1 bg-[#202C33] border border-[#2A3942] rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-emerald-400"
                    />
                    <button
                      type="submit"
                      disabled={!askInput.trim() || askLoading}
                      className="px-3.5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] font-bold text-xs disabled:opacity-45 inline-flex items-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Ask</span>
                    </button>
                  </form>
                </div>
              )}

              {drawerTab === 'platforms' && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-xs text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      Hardware APIs behave differently between a regular Mobile/Desktop Web Browser, an installed PWA, and the Android APK wrapper.
                    </span>
                  </div>
                  {PLATFORM_COMPARISON_NOTES.map((row) => (
                    <div
                      key={row.area}
                      className="p-3.5 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-2"
                    >
                      <h4 className="text-xs font-bold text-emerald-300">{row.area}</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        <div className="p-2.5 rounded-xl bg-[#0B141A] border border-white/5">
                          <span className="font-bold text-sky-300 block mb-0.5">
                            Web &amp; Installed PWA
                          </span>
                          <span className="text-slate-300">{row.webPwa}</span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-[#0B141A] border border-white/5">
                          <span className="font-bold text-emerald-300 block mb-0.5">
                            Android Native / APK
                          </span>
                          <span className="text-slate-300">{row.androidApk}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Live Captured Screenshot Modal */}
      {screenshotModalOpen && captureResult && (
        <div className="fixed inset-0 z-[1220] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[#111B21] border border-emerald-500/35 shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#222E35] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white truncate">
                  Real App UI Screenshot
                </h3>
                <p className="text-[11px] text-emerald-300 truncate">
                  {captureResult.mode === 'live-dom'
                    ? 'Captured directly from rendered DOM viewport'
                    : 'Captured from live computed DOM element layout coordinates'}
                  {captureResult.targetFound ? ' · Target highlighted' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScreenshotModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-[#0B141A] flex items-center justify-center max-h-[70vh] overflow-auto">
              {captureResult.dataUrl ? (
                <img
                  src={captureResult.dataUrl}
                  alt="Captured Nexus Chat Pro live screen"
                  className="max-w-full max-h-[62vh] rounded-xl border border-white/10 object-contain"
                />
              ) : (
                <p className="text-xs text-slate-400 py-8">Capture preview unavailable.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
