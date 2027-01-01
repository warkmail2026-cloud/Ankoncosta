import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../services/apiClient';
import type { MotionPreset } from '../admin/NexusMotionStudioPanel';

interface PublishedMotionPayload {
  ok: boolean;
  globalEnabled: boolean;
  autoLowEndThrottle: boolean;
  presets: MotionPreset[];
}

export const MotionStudioRuntime: React.FC = () => {
  const [payload, setPayload] = useState<PublishedMotionPayload | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [isLowEndDevice, setIsLowEndDevice] = useState(false);

  const loadPublished = useCallback(async () => {
    try {
      const res = await apiFetch('/api/motion-studio/published', {
        withAuth: false,
        silent: true,
      });
      if (!res.ok) return;
      const data = (await res.json()) as PublishedMotionPayload;
      if (data?.ok && Array.isArray(data.presets)) {
        setPayload(data);
      }
    } catch {
      // Fail silently — runtime motion overlay is non-blocking
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const syncMq = () => setReducedMotion(Boolean(mq?.matches));
    syncMq();
    mq?.addEventListener?.('change', syncMq);

    const navAny = navigator as Navigator & { deviceMemory?: number };
    const lowCores = typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2;
    const lowMem = typeof navAny.deviceMemory === 'number' && navAny.deviceMemory <= 2;
    setIsLowEndDevice(lowCores || lowMem);

    void loadPublished();
    const onPublished = () => void loadPublished();
    window.addEventListener('nexus:motion-published', onPublished);
    return () => {
      mq?.removeEventListener?.('change', syncMq);
      window.removeEventListener('nexus:motion-published', onPublished);
    };
  }, [loadPublished]);

  const activePresets = useMemo(() => {
    if (!payload || !payload.globalEnabled) return [];
    return payload.presets.filter((p) => {
      if (!p.enabled) return false;
      if (reducedMotion && p.respectReducedMotion) return false;
      return true;
    });
  }, [payload, reducedMotion]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const primary = activePresets.find(
      (p) => p.type === 'nav_slide' || p.type === 'page_transition' || p.type === 'message_arrival'
    );
    if (primary) {
      const effectiveMs = Math.max(
        120,
        Math.round(primary.durationMs / Math.max(0.3, primary.speed || 1))
      );
      root.style.setProperty('--nx-motion-duration', `${effectiveMs}ms`);
      root.style.setProperty('--nx-motion-accent', primary.accentColor || '#25D366');
    } else {
      root.style.removeProperty('--nx-motion-duration');
      root.style.removeProperty('--nx-motion-accent');
    }
  }, [activePresets]);

  const snowfall = activePresets.find((p) => p.type === 'snowfall');
  const aurora = activePresets.find((p) => p.type === 'aurora_glow');
  const particles = activePresets.find((p) => p.type === 'particles');
  const pulse = activePresets.find((p) => p.type === 'pulse_accent');

  const throttleFactor = payload?.autoLowEndThrottle && isLowEndDevice ? 0.45 : 1;

  if (!snowfall && !aurora && !particles && !pulse) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[10] overflow-hidden"
    >
      <style>{`
        @keyframes nxRtFall {
          0% { transform: translate3d(0, -12px, 0); opacity: 0; }
          15% { opacity: 0.78; }
          100% { transform: translate3d(16px, 102vh, 0); opacity: 0.1; }
        }
        @keyframes nxRtRise {
          0% { transform: translate3d(0, 102vh, 0); opacity: 0; }
          20% { opacity: 0.6; }
          100% { transform: translate3d(-12px, -16px, 0); opacity: 0; }
        }
        @keyframes nxRtPulse {
          0%, 100% { opacity: 0.08; }
          50% { opacity: 0.24; }
        }
      `}</style>

      {aurora && (
        <div
          className="absolute inset-0"
          style={{
            opacity: aurora.intensity * 0.45 * throttleFactor,
            background: `radial-gradient(circle at 20% 15%, ${aurora.accentColor}44, transparent 48%), radial-gradient(circle at 85% 75%, #0EA5E933, transparent 50%)`,
          }}
        />
      )}

      {pulse && (
        <div
          className="absolute inset-0 border-2"
          style={{
            borderColor: pulse.accentColor,
            animation: `nxRtPulse ${Math.max(1500, Math.round(pulse.durationMs / Math.max(0.3, pulse.speed)))}ms ease-in-out infinite`,
          }}
        />
      )}

      {snowfall &&
        Array.from({
          length: Math.max(6, Math.round((10 + snowfall.intensity * 18) * throttleFactor)),
        }).map((_, i) => {
          const baseDur = Math.max(
            4000,
            Math.round(snowfall.durationMs / Math.max(0.3, snowfall.speed))
          );
          const dur = baseDur + (i % 5) * 900;
          return (
            <span
              key={`sf_${i}`}
              className="absolute top-0 rounded-full bg-slate-100"
              style={{
                left: `${(i * 11.7) % 100}%`,
                width: `${2 + (i % 4)}px`,
                height: `${2 + (i % 4)}px`,
                opacity: Math.min(0.8, snowfall.intensity),
                animation: `nxRtFall ${dur}ms linear ${(i % 7) * 0.8}s infinite`,
              }}
            />
          );
        })}

      {particles &&
        Array.from({
          length: Math.max(5, Math.round((8 + particles.intensity * 14) * throttleFactor)),
        }).map((_, i) => {
          const baseDur = Math.max(
            4200,
            Math.round(particles.durationMs / Math.max(0.3, particles.speed))
          );
          return (
            <span
              key={`pt_${i}`}
              className="absolute top-0 rounded-full"
              style={{
                left: `${(i * 13.3 + 5) % 100}%`,
                width: `${2 + (i % 3)}px`,
                height: `${2 + (i % 3)}px`,
                backgroundColor: particles.accentColor || '#34D399',
                opacity: Math.min(0.65, particles.intensity),
                animation: `nxRtRise ${baseDur + (i % 4) * 1100}ms linear ${(i % 6) * 0.9}s infinite`,
              }}
            />
          );
        })}
    </div>
  );
};
