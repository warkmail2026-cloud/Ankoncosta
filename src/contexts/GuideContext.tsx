import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  AppGuideConfig,
  AppGuideDefinition,
  AppGuideLanguage,
  AppGuideStep,
  DEFAULT_APP_GUIDE_CONFIG,
  MainTab,
  SettingsCategoryId,
} from '../types';
import { BUILTIN_APP_GUIDES } from '../data/appGuideCatalog';
import { subscribeAppGuideConfig } from '../services/aiJobService';

export interface GuideNavigationHandlers {
  onNavigateTab: (tab: MainTab) => void;
  onOpenSettings: (category?: SettingsCategoryId | null) => void;
  onOpenGamesHub: () => void;
}

interface GuideContextValue {
  guideConfig: AppGuideConfig;
  guides: AppGuideDefinition[];
  language: AppGuideLanguage;
  setLanguage: (lang: AppGuideLanguage) => void;
  isDrawerOpen: boolean;
  openDrawer: (initialTab?: 'guides' | 'ask' | 'platforms') => void;
  closeDrawer: () => void;
  drawerTab: 'guides' | 'ask' | 'platforms';
  setDrawerTab: (tab: 'guides' | 'ask' | 'platforms') => void;
  activeGuide: AppGuideDefinition | null;
  stepIndex: number;
  currentStep: AppGuideStep | null;
  confirmedSteps: Record<string, boolean>;
  startGuide: (guideId: string) => void;
  nextStep: () => void;
  prevStep: () => void;
  confirmCurrentStep: () => void;
  cancelGuide: () => void;
  navigateForStep: (step: AppGuideStep) => void;
  registerNavigationHandlers: (handlers: GuideNavigationHandlers) => void;
}

const GuideContext = createContext<GuideContextValue | null>(null);

export const GuideProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [guideConfig, setGuideConfig] = useState<AppGuideConfig>(DEFAULT_APP_GUIDE_CONFIG);
  const [language, setLanguage] = useState<AppGuideLanguage>('en');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'guides' | 'ask' | 'platforms'>('guides');
  const [activeGuideId, setActiveGuideId] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [confirmedSteps, setConfirmedSteps] = useState<Record<string, boolean>>({});
  const [navHandlers, setNavHandlers] = useState<GuideNavigationHandlers | null>(null);

  useEffect(() => {
    const unsub = subscribeAppGuideConfig((cfg) => {
      setGuideConfig(cfg);
      if (
        (cfg.defaultLanguage === 'en' ||
          cfg.defaultLanguage === 'bn' ||
          cfg.defaultLanguage === 'banglish') &&
        !localStorage.getItem('nexus_guide_lang')
      ) {
        setLanguage(cfg.defaultLanguage);
      }
    });
    const savedLang = localStorage.getItem('nexus_guide_lang') as AppGuideLanguage | null;
    if (savedLang === 'en' || savedLang === 'bn' || savedLang === 'banglish') {
      setLanguage(savedLang);
    }
    return () => unsub();
  }, []);

  const handleSetLanguage = useCallback((lang: AppGuideLanguage) => {
    setLanguage(lang);
    try {
      localStorage.setItem('nexus_guide_lang', lang);
    } catch {
      // ignore storage failure
    }
  }, []);

  const guides = useMemo(() => {
    const custom = Array.isArray(guideConfig.customGuides) ? guideConfig.customGuides : [];
    const mergedMap = new Map<string, AppGuideDefinition>();
    BUILTIN_APP_GUIDES.forEach((g) => mergedMap.set(g.id, g));
    custom.forEach((g) => mergedMap.set(g.id, g));
    return Array.from(mergedMap.values()).filter((g) => g.enabled !== false);
  }, [guideConfig.customGuides]);

  const activeGuide = useMemo(
    () => (activeGuideId ? guides.find((g) => g.id === activeGuideId) || null : null),
    [activeGuideId, guides]
  );

  const currentStep = useMemo(() => {
    if (!activeGuide || !activeGuide.steps.length) return null;
    const clamped = Math.max(0, Math.min(activeGuide.steps.length - 1, stepIndex));
    return activeGuide.steps[clamped] || null;
  }, [activeGuide, stepIndex]);

  const registerNavigationHandlers = useCallback((handlers: GuideNavigationHandlers) => {
    setNavHandlers(handlers);
  }, []);

  const navigateForStep = useCallback(
    (step: AppGuideStep) => {
      if (!navHandlers) return;
      if (step.openGamesHub) {
        navHandlers.onOpenGamesHub();
        return;
      }
      if (step.openSettings || step.settingsCategory) {
        navHandlers.onOpenSettings(step.settingsCategory ?? null);
        return;
      }
      if (step.routeTab) {
        navHandlers.onNavigateTab(step.routeTab);
      }
    },
    [navHandlers]
  );

  const startGuide = useCallback(
    (guideId: string) => {
      const target = guides.find((g) => g.id === guideId);
      if (!target || target.steps.length === 0) return;
      setActiveGuideId(target.id);
      setStepIndex(0);
      setConfirmedSteps({});
      setIsDrawerOpen(false);
      navigateForStep(target.steps[0]);
    },
    [guides, navigateForStep]
  );

  const nextStep = useCallback(() => {
    if (!activeGuide) return;
    if (stepIndex + 1 >= activeGuide.steps.length) {
      setActiveGuideId(null);
      setStepIndex(0);
      return;
    }
    const nextIdx = stepIndex + 1;
    setStepIndex(nextIdx);
    const next = activeGuide.steps[nextIdx];
    if (next) navigateForStep(next);
  }, [activeGuide, navigateForStep, stepIndex]);

  const prevStep = useCallback(() => {
    if (!activeGuide || stepIndex <= 0) return;
    const prevIdx = stepIndex - 1;
    setStepIndex(prevIdx);
    const prev = activeGuide.steps[prevIdx];
    if (prev) navigateForStep(prev);
  }, [activeGuide, navigateForStep, stepIndex]);

  const confirmCurrentStep = useCallback(() => {
    if (!currentStep) return;
    setConfirmedSteps((prev) => ({ ...prev, [currentStep.id]: true }));
  }, [currentStep]);

  const cancelGuide = useCallback(() => {
    setActiveGuideId(null);
    setStepIndex(0);
  }, []);

  const openDrawer = useCallback((tab: 'guides' | 'ask' | 'platforms' = 'guides') => {
    setDrawerTab(tab);
    setIsDrawerOpen(true);
  }, []);

  const closeDrawer = useCallback(() => {
    setIsDrawerOpen(false);
  }, []);

  const value = useMemo<GuideContextValue>(
    () => ({
      guideConfig,
      guides,
      language,
      setLanguage: handleSetLanguage,
      isDrawerOpen,
      openDrawer,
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
      registerNavigationHandlers,
    }),
    [
      guideConfig,
      guides,
      language,
      handleSetLanguage,
      isDrawerOpen,
      openDrawer,
      closeDrawer,
      drawerTab,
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
      registerNavigationHandlers,
    ]
  );

  return <GuideContext.Provider value={value}>{children}</GuideContext.Provider>;
};

export function useAppGuide(): GuideContextValue {
  const ctx = useContext(GuideContext);
  if (!ctx) {
    throw new Error('useAppGuide must be used inside GuideProvider');
  }
  return ctx;
}
