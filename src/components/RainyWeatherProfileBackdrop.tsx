import React, { useEffect, useRef, useState } from 'react';
import rainyGlassBg from '../assets/images/rainy_glass_profile_bg_1798136758377.jpg';

const RAIN_STREAKS: ReadonlyArray<{
  left: string;
  height: number;
  delay: string;
  duration: string;
  opacity: number;
}> = [
  { left: '8%', height: 34, delay: '-0.4s', duration: '1.9s', opacity: 0.22 },
  { left: '19%', height: 42, delay: '-1.3s', duration: '2.2s', opacity: 0.18 },
  { left: '31%', height: 30, delay: '-0.9s', duration: '1.75s', opacity: 0.2 },
  { left: '44%', height: 46, delay: '-1.8s', duration: '2.4s', opacity: 0.16 },
  { left: '56%', height: 32, delay: '-0.2s', duration: '2.05s', opacity: 0.2 },
  { left: '68%', height: 40, delay: '-1.1s', duration: '1.85s', opacity: 0.19 },
  { left: '79%', height: 36, delay: '-0.6s', duration: '2.3s', opacity: 0.17 },
  { left: '88%', height: 28, delay: '-1.5s', duration: '1.95s', opacity: 0.22 },
  { left: '94%', height: 38, delay: '-0.8s', duration: '2.15s', opacity: 0.15 },
];

const GLASS_DROPLETS: ReadonlyArray<{
  top: string;
  left: string;
  size: number;
  opacity: number;
}> = [
  { top: '16%', left: '12%', size: 5, opacity: 0.55 },
  { top: '28%', left: '76%', size: 6, opacity: 0.5 },
  { top: '19%', left: '84%', size: 4, opacity: 0.45 },
  { top: '62%', left: '9%', size: 4, opacity: 0.45 },
  { top: '71%', left: '89%', size: 5, opacity: 0.5 },
  { top: '46%', left: '93%', size: 4, opacity: 0.4 },
  { top: '80%', left: '22%', size: 3.5, opacity: 0.42 },
  { top: '12%', left: '54%', size: 4.5, opacity: 0.46 },
];

export const RainyWeatherProfileBackdrop: React.FC = () => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [isDocVisible, setIsDocVisible] = useState(() =>
    typeof document !== 'undefined' ? !document.hidden : true
  );

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        setIsVisible(entries.some((entry) => entry.isIntersecting));
      },
      { threshold: 0.05 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisChange = () => setIsDocVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  const animationsPaused = !isVisible || !isDocVisible;
  const playState = animationsPaused ? 'paused' : 'running';

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none rounded-2xl bg-gradient-to-br from-[#1d2c38] via-[#121c25] to-[#0b1319]"
    >
      {/* Photorealistic rainy window scenery (scaled slightly to crop outer frame edges cleanly) */}
      {!imgFailed && (
        <img
          src={rainyGlassBg}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="nx-rain-scene-breath absolute inset-0 w-full h-full object-cover object-center scale-[1.14]"
          style={{ animationPlayState: playState }}
        />
      )}

      {/* Soft atmospheric moving mist veil */}
      <div
        className="nx-rain-mist-layer absolute -inset-x-10 -inset-y-4"
        style={{ animationPlayState: playState }}
      />

      {/* Ultra-lightweight GPU-friendly falling rain streaks */}
      <div className="absolute inset-0 overflow-hidden opacity-80">
        {RAIN_STREAKS.map((s, idx) => (
          <span
            key={idx}
            className="nx-rain-streak absolute -top-12 w-px rounded-full bg-gradient-to-b from-transparent via-[#dce7f2]/75 to-[#f1f6fb]/35"
            style={{
              left: s.left,
              height: `${s.height}px`,
              opacity: s.opacity,
              animationDelay: s.delay,
              animationDuration: s.duration,
              animationPlayState: playState,
            }}
          />
        ))}
      </div>

      {/* Subtle refractive glass condensation droplets */}
      <div className="absolute inset-0 overflow-hidden">
        {GLASS_DROPLETS.map((d, idx) => (
          <span
            key={idx}
            className="absolute rounded-full"
            style={{
              top: d.top,
              left: d.left,
              width: `${d.size}px`,
              height: `${d.size * 1.25}px`,
              opacity: d.opacity,
              background:
                'radial-gradient(circle at 35% 30%, rgba(255,255,255,0.75) 0%, rgba(196,214,228,0.22) 55%, rgba(8,14,20,0.35) 100%)',
              boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.35), 0 1px 2px rgba(0,0,0,0.35)',
            }}
          />
        ))}
      </div>

      {/* Measured dark translucent glass scrim for crisp WCAG readability over real photography */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(125deg, rgba(8, 15, 22, 0.72) 0%, rgba(10, 18, 26, 0.56) 52%, rgba(8, 14, 20, 0.68) 100%)',
        }}
      />

      {/* Real glass surface bevel / top daylight reflection */}
      <div
        className="absolute inset-0 rounded-2xl"
        style={{
          boxShadow:
            'inset 0 1px 0 rgba(255, 255, 255, 0.24), inset 0 -1px 0 rgba(255, 255, 255, 0.06), inset 1px 0 0 rgba(255, 255, 255, 0.08)',
        }}
      />
    </div>
  );
};
