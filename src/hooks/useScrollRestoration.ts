import { RefObject, useEffect, useLayoutEffect, useRef } from 'react';

type ScrollContainerTarget = RefObject<HTMLElement | null> | HTMLElement | null;

export interface PreservedScrollOptions {
  disabled?: boolean;
  resetOnChange?: boolean;
}

const MAX_SAVED_SCROLL_KEYS = 120;
const preservedScrollPositions = new Map<string, number>();

function resolveContainer(target: ScrollContainerTarget): HTMLElement | null {
  if (!target) return null;
  if ('current' in target) return target.current;
  return target;
}

function savePreservedPosition(key: string, scrollTop: number): void {
  if (!key) return;
  const clamped = Math.max(0, Number.isFinite(scrollTop) ? scrollTop : 0);
  if (preservedScrollPositions.has(key)) {
    preservedScrollPositions.delete(key);
  } else if (preservedScrollPositions.size >= MAX_SAVED_SCROLL_KEYS) {
    const oldestKey = preservedScrollPositions.keys().next().value;
    if (oldestKey !== undefined) {
      preservedScrollPositions.delete(oldestKey);
    }
  }
  preservedScrollPositions.set(key, clamped);
}

export function resetScrollPosition(
  containers?: ScrollContainerTarget | ReadonlyArray<ScrollContainerTarget>
): void {
  if (typeof window !== 'undefined') {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      window.scrollTo(0, 0);
    }
  }

  if (typeof document !== 'undefined') {
    const scrollingEl = document.scrollingElement as HTMLElement | null;
    if (scrollingEl) {
      scrollingEl.scrollTop = 0;
      scrollingEl.scrollLeft = 0;
    }
    if (document.documentElement) {
      document.documentElement.scrollTop = 0;
      document.documentElement.scrollLeft = 0;
    }
    if (document.body) {
      document.body.scrollTop = 0;
      document.body.scrollLeft = 0;
    }
  }

  if (!containers) return;
  const list = Array.isArray(containers) ? containers : [containers];
  for (const item of list) {
    const el = resolveContainer(item);
    if (!el) continue;
    el.scrollTop = 0;
    el.scrollLeft = 0;
    if (typeof el.scrollTo === 'function') {
      try {
        el.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      } catch {
        el.scrollTo(0, 0);
      }
    }
  }
}

/**
 * Route-transition scroll reset for top-level pages/modals where a new view should
 * start at scrollTop 0 when navigation deps change. Never call with [] inside live-updating
 * feeds if you want scroll preserved across Firebase snapshot updates; use usePreservedScroll instead.
 */
export function useScrollRestoration(
  deps: readonly unknown[],
  containers?: ScrollContainerTarget | ReadonlyArray<ScrollContainerTarget>
): void {
  useEffect(() => {
    if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
      try {
        window.history.scrollRestoration = 'manual';
      } catch {
        // Ignore browsers that forbid modifying history.scrollRestoration
      }
    }
  }, []);

  useLayoutEffect(() => {
    resetScrollPosition(containers);

    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      resetScrollPosition(containers);
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/**
 * Preserves and restores a container's vertical scroll position across tab switches,
 * view transitions, and live Firebase data updates without unexpected jumps to the top.
 */
export function usePreservedScroll(
  arg1: ScrollContainerTarget | readonly unknown[],
  arg2?: string | PreservedScrollOptions | readonly unknown[] | ScrollContainerTarget,
  arg3?: PreservedScrollOptions | readonly unknown[]
): void {
  const isLegacyDepsFirst =
    Array.isArray(arg1) &&
    (arg2 === undefined ||
      Array.isArray(arg2) ||
      (!('current' in (arg2 as object)) && !(arg2 instanceof HTMLElement)));

  const containerTarget = (isLegacyDepsFirst ? arg2 : arg1) as
    | ScrollContainerTarget
    | ReadonlyArray<ScrollContainerTarget>
    | undefined;

  const normalizedKey = isLegacyDepsFirst
    ? `legacy:${JSON.stringify(arg1)}`
    : typeof arg2 === 'string'
      ? arg2
      : Array.isArray(arg2)
        ? `deps:${JSON.stringify(arg2)}`
        : Array.isArray(arg3)
          ? `deps:${JSON.stringify(arg3)}`
          : 'default';

  const options: PreservedScrollOptions =
    !isLegacyDepsFirst && arg3 && !Array.isArray(arg3)
      ? (arg3 as PreservedScrollOptions)
      : !isLegacyDepsFirst && arg2 && typeof arg2 === 'object' && !Array.isArray(arg2) && !('current' in arg2)
        ? (arg2 as PreservedScrollOptions)
        : {};

  const disabled = Boolean(options.disabled);
  const resetOnChange = Boolean(options.resetOnChange);

  const lastKnownTopRef = useRef<number>(0);
  const lastRestoredKeyRef = useRef<string | null>(null);
  const userInteractedRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
      try {
        window.history.scrollRestoration = 'manual';
      } catch {
        // Ignore browsers that forbid modifying history.scrollRestoration
      }
    }
  }, []);

  useLayoutEffect(() => {
    if (disabled) return;
    const primaryTarget = Array.isArray(containerTarget) ? containerTarget[0] : containerTarget;
    const el = resolveContainer(primaryTarget);
    if (!el) return;

    userInteractedRef.current = false;
    const shouldRestore = lastRestoredKeyRef.current !== normalizedKey;
    const targetTop = resetOnChange ? 0 : preservedScrollPositions.get(normalizedKey) ?? 0;

    let rafId: number | null = null;
    if (shouldRestore) {
      lastRestoredKeyRef.current = normalizedKey;
      el.scrollTop = targetTop;
      lastKnownTopRef.current = el.scrollTop;

      if (targetTop > 0 && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(() => {
          const currentEl = resolveContainer(primaryTarget);
          if (currentEl && !userInteractedRef.current) {
            currentEl.scrollTop = targetTop;
            lastKnownTopRef.current = currentEl.scrollTop;
          }
        });
      }
    }

    const handleScroll = () => {
      userInteractedRef.current = true;
      lastKnownTopRef.current = el.scrollTop;
      savePreservedPosition(normalizedKey, el.scrollTop);
    };

    el.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      if (rafId !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafId);
      }
      el.removeEventListener('scroll', handleScroll);
      const latestTop = el.scrollHeight > el.clientHeight ? el.scrollTop : lastKnownTopRef.current;
      if (latestTop > 0 || preservedScrollPositions.has(normalizedKey)) {
        savePreservedPosition(normalizedKey, latestTop);
      }
    };
  }, [normalizedKey, disabled, resetOnChange, containerTarget]);
}

export function smoothScrollContainerToTop(target: ScrollContainerTarget): void {
  const el = resolveContainer(target);
  if (!el) {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    return;
  }
  if (typeof el.scrollTo === 'function') {
    try {
      el.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      el.scrollTop = 0;
    }
  } else {
    el.scrollTop = 0;
  }
}

export function scrollContainerToTargetId(target: ScrollContainerTarget, targetId: string): boolean {
  const container = resolveContainer(target);
  if (!container || !targetId) return false;
  const element = container.querySelector(`#${CSS.escape(targetId)}`) || document.getElementById(targetId);
  if (!element) return false;

  const containerRect = container.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();
  const relativeTop = elementRect.top - containerRect.top + container.scrollTop;

  try {
    container.scrollTo({
      top: Math.max(0, relativeTop - 12),
      behavior: 'smooth',
    });
    return true;
  } catch {
    container.scrollTop = Math.max(0, relativeTop - 12);
    return true;
  }
}
