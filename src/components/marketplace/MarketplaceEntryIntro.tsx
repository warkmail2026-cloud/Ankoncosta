import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShieldCheck,
  ShoppingBag,
  SkipForward,
  Sparkles,
  Truck,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { playStoryChime, prefersReducedMotion } from './deliveryStoryAssets';

interface MarketplaceEntryIntroProps {
  isOpen: boolean;
  onComplete: () => void;
  onSkip: () => void;
}

const INTRO_DURATION_MS = 2150;
const REDUCED_DURATION_MS = 950;
const FADE_OUT_MS = 320;

const TRUST_HIGHLIGHTS = [
  { icon: Zap, label: 'Flash Deals' },
  { icon: ShieldCheck, label: 'Verified Stores' },
  { icon: Truck, label: 'Fast Delivery' },
];

export const MarketplaceEntryIntro: React.FC<MarketplaceEntryIntroProps> = ({
  isOpen,
  onComplete,
  onSkip,
}) => {
  const [exiting, setExiting] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const soundOnRef = useRef(false);
  const completedRef = useRef(false);

  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);

  useEffect(() => {
    setReducedMotion(prefersReducedMotion());
  }, []);

  const finishIntro = useCallback(
    (skipped: boolean) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setExiting(true);
      window.setTimeout(() => {
        if (skipped) onSkip();
        else onComplete();
      }, reducedMotion ? 90 : FADE_OUT_MS);
    },
    [onComplete, onSkip, reducedMotion]
  );

  useEffect(() => {
    if (!isOpen) {
      completedRef.current = false;
      setExiting(false);
      return;
    }

    if (soundOnRef.current) {
      playStoryChime('open');
    }

    const totalMs = reducedMotion ? REDUCED_DURATION_MS : INTRO_DURATION_MS;
    const chimeTimer = window.setTimeout(() => {
      if (!completedRef.current && soundOnRef.current) {
        playStoryChime('complete');
      }
    }, Math.round(totalMs * 0.65));

    const finishTimer = window.setTimeout(() => {
      finishIntro(false);
    }, totalMs);

    return () => {
      window.clearTimeout(chimeTimer);
      window.clearTimeout(finishTimer);
    };
  }, [isOpen, reducedMotion, finishIntro]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Opening NEXUS Marketplace"
          initial={{ opacity: 0 }}
          animate={{ opacity: exiting ? 0 : 1, scale: exiting ? 1.04 : 1 }}
          exit={{ opacity: 0, scale: 1.04 }}
          transition={{ duration: reducedMotion ? 0.12 : 0.34, ease: [0.22, 1, 0.36, 1] }}
          className={`fixed inset-0 z-[180] flex flex-col justify-between overflow-hidden bg-[#0A0F1D] text-white ${
            exiting ? 'pointer-events-none' : ''
          }`}
        >
          {/* Vibrant animated ambient gradients */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <motion.div
              animate={
                reducedMotion
                  ? undefined
                  : { scale: [1, 1.18, 1], x: [0, 18, 0], y: [0, -14, 0] }
              }
              transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-blue-600/35 blur-3xl sm:h-[26rem] sm:w-[26rem]"
            />
            <motion.div
              animate={
                reducedMotion
                  ? undefined
                  : { scale: [1, 1.22, 1], x: [0, -22, 0], y: [0, 18, 0] }
              }
              transition={{ duration: 3.9, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute -bottom-24 -right-20 h-80 w-80 rounded-full bg-purple-600/35 blur-3xl sm:h-[26rem] sm:w-[26rem]"
            />
            <motion.div
              animate={
                reducedMotion ? undefined : { opacity: [0.28, 0.55, 0.28], scale: [0.95, 1.12, 0.95] }
              }
              transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#F85606]/30 blur-3xl sm:h-96 sm:w-96"
            />
          </div>

          {/* Top Controls */}
          <div className="relative z-20 flex items-center justify-between px-4 pt-4 sm:px-6 sm:pt-5">
            <motion.div
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.35 }}
              className="flex items-center gap-2"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#F85606] to-[#FF8A3D] shadow-lg shadow-orange-500/30">
                <ShoppingBag className="h-4 w-4 text-white" />
              </div>
              <span className="font-[var(--font-display)] text-sm font-black tracking-[0.16em] text-white">
                NEXUS
              </span>
            </motion.div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = !soundOn;
                  setSoundOn(next);
                  if (next) playStoryChime('open');
                }}
                aria-label={soundOn ? 'Mute intro sound' : 'Turn on intro sound'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/90 backdrop-blur-md transition hover:bg-white/20"
              >
                {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={() => finishIntro(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/20 bg-white/12 px-3.5 text-xs font-bold text-white backdrop-blur-md transition hover:bg-white/22"
              >
                <span>Skip</span>
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Animated Center Emblem */}
          <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center">
            <div className="relative flex items-center justify-center">
              {/* Expanding Ripple Rings */}
              {!reducedMotion && (
                <>
                  <motion.span
                    initial={{ scale: 0.7, opacity: 0.7 }}
                    animate={{ scale: 2.05, opacity: 0 }}
                    transition={{ duration: 1.5, repeat: Infinity, ease: 'easeOut' }}
                    className="pointer-events-none absolute h-24 w-24 rounded-full border-2 border-[#F85606]/60"
                  />
                  <motion.span
                    initial={{ scale: 0.7, opacity: 0.6 }}
                    animate={{ scale: 2.35, opacity: 0 }}
                    transition={{ duration: 1.5, delay: 0.45, repeat: Infinity, ease: 'easeOut' }}
                    className="pointer-events-none absolute h-24 w-24 rounded-full border border-purple-400/50"
                  />
                </>
              )}

              {/* Floating Emblem */}
              <motion.div
                initial={{ scale: 0.45, opacity: 0, rotate: -14 }}
                animate={{
                  scale: 1,
                  opacity: 1,
                  rotate: 0,
                  y: reducedMotion ? 0 : [0, -8, 0],
                }}
                transition={{
                  scale: { type: 'spring', stiffness: 260, damping: 18 },
                  rotate: { type: 'spring', stiffness: 220, damping: 16 },
                  opacity: { duration: 0.35 },
                  y: { duration: 1.8, repeat: Infinity, ease: 'easeInOut', delay: 0.35 },
                }}
                className="relative flex h-24 w-24 items-center justify-center rounded-3xl bg-gradient-to-br from-[#F85606] via-[#FF6F1F] to-[#7C3AED] shadow-[0_20px_60px_rgba(248,86,6,0.45)] ring-4 ring-white/15 sm:h-28 sm:w-28"
              >
                <ShoppingBag className="h-12 w-12 text-white drop-shadow-md sm:h-14 sm:w-14" />
                <motion.span
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1, rotate: [0, 18, 0] }}
                  transition={{ delay: 0.28, duration: 0.7 }}
                  className="absolute -right-2 -top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#F85606] shadow-lg"
                >
                  <Sparkles className="h-4 w-4" />
                </motion.span>
              </motion.div>
            </div>

            {/* Brand Title */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.18, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="mt-8 space-y-2"
            >
              <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-orange-300">
                Welcome To
              </p>
              <h1 className="font-[var(--font-display)] text-3xl font-black tracking-tight text-white sm:text-5xl">
                NEXUS{' '}
                <span className="bg-gradient-to-r from-[#FF8A3D] via-[#F85606] to-[#A855F7] bg-clip-text text-transparent">
                  Marketplace
                </span>
              </h1>
              <p className="mx-auto max-w-sm text-xs font-medium text-slate-300 sm:text-sm">
                Discover trending deals, verified shops, and easy returns.
              </p>
            </motion.div>

            {/* Trust Highlights */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.36, duration: 0.4 }}
              className="mt-7 flex flex-wrap items-center justify-center gap-3 sm:gap-5"
            >
              {TRUST_HIGHLIGHTS.map(({ icon: Icon, label }) => (
                <div
                  key={label}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/8 px-3 py-1.5 text-[11px] font-semibold text-slate-100 backdrop-blur-sm"
                >
                  <Icon className="h-3.5 w-3.5 text-[#FF8A3D]" />
                  <span>{label}</span>
                </div>
              ))}
            </motion.div>
          </div>

          {/* Bottom Progress Bar */}
          <div className="relative z-20 mx-auto w-full max-w-xs px-6 pb-8">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
              <motion.div
                initial={{ width: '0%' }}
                animate={{ width: '100%' }}
                transition={{
                  duration: (reducedMotion ? REDUCED_DURATION_MS : INTRO_DURATION_MS) / 1000 - 0.15,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="h-full rounded-full bg-gradient-to-r from-blue-500 via-purple-500 to-[#F85606]"
              />
            </div>
            <p className="mt-2.5 text-center text-[10.5px] font-medium tracking-wide text-slate-400">
              Loading your deals...
            </p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
