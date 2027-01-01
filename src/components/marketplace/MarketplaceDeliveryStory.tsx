import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Package,
  Pause,
  Play,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Truck,
} from 'lucide-react';
import { NEXUS_DELIVERY_SCENES, prefersReducedMotion } from './deliveryStoryAssets';

interface MarketplaceDeliveryStoryProps {
  onReplayFullIntro?: () => void;
}

const SCENE_ICONS = [ShoppingBag, Package, Truck, Truck, CheckCircle2];

export const MarketplaceDeliveryStory: React.FC<MarketplaceDeliveryStoryProps> = ({
  onReplayFullIntro,
}) => {
  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const [reducedMotion, setReducedMotion] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const rm = prefersReducedMotion();
    setReducedMotion(rm);
    if (rm) setPlaying(false);
  }, []);

  useEffect(() => {
    if (!playing || reducedMotion) return;
    const current = NEXUS_DELIVERY_SCENES[sceneIdx];
    const timer = window.setTimeout(() => {
      setSceneIdx((prev) => (prev + 1) % NEXUS_DELIVERY_SCENES.length);
    }, current?.durationMs || 3200);
    return () => window.clearTimeout(timer);
  }, [playing, sceneIdx, reducedMotion]);

  const active = NEXUS_DELIVERY_SCENES[sceneIdx];
  const FallbackIcon = SCENE_ICONS[sceneIdx] || Package;

  return (
    <section
      aria-label="NEXUS Delivery Story Showcase"
      className="bg-gradient-to-b from-[#062219] to-[#062219] px-3 pb-3 sm:px-4"
    >
      <div className="mx-auto max-w-7xl overflow-hidden rounded-2xl border border-[#D4AF37]/30 bg-gradient-to-r from-[#041A12] via-[#062B1E] to-[#041A12] text-white shadow-lg">
        <div className="grid gap-0 md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          {/* Visual Frame */}
          <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#041A12] md:aspect-auto md:min-h-[205px]">
            {!failedImages[active.id] ? (
              <img
                key={active.id}
                src={active.imageUrl}
                alt={active.title}
                loading="lazy"
                onError={() =>
                  setFailedImages((prev) => ({ ...prev, [active.id]: true }))
                }
                className={`h-full w-full object-cover transition-transform duration-1000 ease-out ${
                  playing && !reducedMotion ? 'scale-[1.04]' : 'scale-100'
                }`}
              />
            ) : (
              <div className="flex h-full min-h-[180px] w-full flex-col items-center justify-center gap-2 bg-[#062B1E] p-6">
                <FallbackIcon className="h-10 w-10 text-[#D4AF37]" />
                <p className="text-xs font-semibold text-emerald-100">{active.title}</p>
              </div>
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#041A12]/80 via-transparent to-transparent md:bg-gradient-to-r md:from-transparent md:via-transparent md:to-[#041A12]/90" />
            <p className="absolute bottom-2.5 left-3 text-[10.5px] font-semibold text-[#F5D67B]">
              Step {active.stepNumber} / {NEXUS_DELIVERY_SCENES.length} · {active.shortLabel}
            </p>
          </div>

          {/* Narrative + Controls */}
          <div className="flex flex-col justify-between gap-3 p-4 sm:p-5">
            <div className="space-y-2">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#D4AF37]">
                Animated Shopping Experience · Visual Demonstration
              </p>
              <h2 className="font-[var(--font-display)] text-lg font-extrabold leading-snug text-white sm:text-xl">
                {active.title}
              </h2>
              <p className="text-xs leading-relaxed text-emerald-100/80">
                {active.caption}
              </p>
            </div>

            {/* Chapter Selector + Progress */}
            <div className="space-y-3">
              <div className="flex items-center gap-1.5">
                {NEXUS_DELIVERY_SCENES.map((scene, idx) => (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => setSceneIdx(idx)}
                    aria-label={`Jump to step ${scene.stepNumber}: ${scene.title}`}
                    className="group flex flex-1 flex-col gap-1 py-1 text-left"
                  >
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          idx < sceneIdx
                            ? 'w-full bg-[#D4AF37]/80'
                            : idx === sceneIdx
                              ? 'w-full bg-[#F5D67B]'
                              : 'w-0'
                        }`}
                      />
                    </div>
                    <span
                      className={`hidden text-[10px] font-semibold sm:block ${
                        idx === sceneIdx ? 'text-[#F5D67B]' : 'text-emerald-100/50 group-hover:text-emerald-100/80'
                      }`}
                    >
                      {scene.shortLabel}
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPlaying((p) => !p)}
                    aria-label={playing ? 'Pause story' : 'Play story'}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D4AF37]/40 bg-[#041A12]/80 px-3 text-xs font-semibold text-[#F5D67B] transition hover:border-[#D4AF37]"
                  >
                    {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    <span>{playing ? 'Pause' : 'Play'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSceneIdx(0);
                      setPlaying(!reducedMotion);
                    }}
                    aria-label="Replay delivery story"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-semibold text-emerald-50 transition hover:bg-white/10"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Replay</span>
                  </button>
                </div>

                {onReplayFullIntro && (
                  <button
                    type="button"
                    onClick={onReplayFullIntro}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-[#F5D67B] transition hover:bg-white/5"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Replay Intro</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
