import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  buildFallbackParentChain,
  clearSessionStack,
  getRouteKey,
  HOME_ROUTE,
  isHomeRoute,
  loadSessionStack,
  NexusRoute,
  normalizeRoute,
  parseHashToRoute,
  routeToHash,
  saveSessionStack,
} from '../services/navigationHistory';
import { ExitConfirmModal } from '../components/ExitConfirmModal';

declare global {
  interface Window {
    NexusNativeApp?: {
      isNativeApk?: () => boolean;
      exitApp?: () => void;
      openExternalUrl?: (url: string) => boolean;
    };
    __nexusHandleHardwareBack?: () => boolean;
  }
}

interface HistoryStatePayload {
  __nexusNav: true;
  kind: 'sentinel' | 'route';
  idx: number;
  key?: string;
  route?: NexusRoute;
}

interface OverlayEntry {
  id: string;
  onClose: () => void;
}

interface NavigateOptions {
  replace?: boolean;
}

interface NavigationContextValue {
  currentRoute: NexusRoute;
  stack: NexusRoute[];
  canGoBack: boolean;
  exitConfirmOpen: boolean;
  navigate: (
    next: Partial<NexusRoute> | ((prev: NexusRoute) => NexusRoute),
    options?: NavigateOptions
  ) => void;
  goBack: () => void;
  stayInApp: () => void;
  confirmExitApp: () => void;
  registerOverlay: (id: string, onClose: () => void) => () => void;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

function buildUrlWithHash(hash: string): string {
  if (typeof window === 'undefined') return hash;
  return `${window.location.pathname}${window.location.search}${hash}`;
}

function getBaseUrlWithoutOurHash(): string {
  if (typeof window === 'undefined') return '/';
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function computeInitialStack(): NexusRoute[] {
  if (typeof window === 'undefined') return [{ ...HOME_ROUTE }];
  const hashRoute = parseHashToRoute(window.location.hash);
  const saved = loadSessionStack();

  if (hashRoute) {
    if (saved && saved.length > 0) {
      const top = saved[saved.length - 1];
      if (getRouteKey(top) === getRouteKey(hashRoute)) {
        return saved;
      }
    }
    return buildFallbackParentChain(hashRoute);
  }

  if (saved && saved.length > 0) {
    return saved;
  }

  return [{ ...HOME_ROUTE }];
}

export const NavigationProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const initialStackRef = useRef<NexusRoute[] | null>(null);
  if (!initialStackRef.current) {
    initialStackRef.current = computeInitialStack();
  }

  const [stack, setStack] = useState<NexusRoute[]>(initialStackRef.current);
  const stackRef = useRef<NexusRoute[]>(initialStackRef.current);

  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const exitConfirmRef = useRef(false);
  useEffect(() => {
    exitConfirmRef.current = exitConfirmOpen;
  }, [exitConfirmOpen]);

  const overlaysRef = useRef<OverlayEntry[]>([]);
  const allowingExitRef = useRef(false);
  const pendingBackFallbackTimerRef = useRef<number | null>(null);
  const lastCommittedIdxRef = useRef<number>(initialStackRef.current.length);

  const updateStackState = useCallback((nextStack: NexusRoute[]) => {
    const safeStack = nextStack.length > 0 ? nextStack : [{ ...HOME_ROUTE }];
    stackRef.current = safeStack;
    setStack(safeStack);
    saveSessionStack(safeStack);
  }, []);

  const pushBrowserRouteEntry = useCallback(
    (route: NexusRoute, idx: number, replace = false) => {
      if (typeof window === 'undefined') return;
      const payload: HistoryStatePayload = {
        __nexusNav: true,
        kind: 'route',
        idx,
        key: getRouteKey(route),
        route,
      };
      const url = buildUrlWithHash(routeToHash(route));
      try {
        if (replace) {
          window.history.replaceState(payload, '', url);
        } else {
          window.history.pushState(payload, '', url);
        }
        lastCommittedIdxRef.current = idx;
      } catch {
        // Ignore history restrictions in constrained environments
      }
    },
    []
  );

  // Arm sentinel + initial history entries on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const initStack = stackRef.current;
    const existingState = window.history.state as HistoryStatePayload | null;

    if (
      existingState &&
      existingState.__nexusNav &&
      existingState.kind === 'route' &&
      typeof existingState.idx === 'number'
    ) {
      // Refresh on an already-seeded history session: preserve previous browser entries
      const currentTop = initStack[initStack.length - 1];
      pushBrowserRouteEntry(currentTop, initStack.length, true);
    } else {
      try {
        const sentinelPayload: HistoryStatePayload = {
          __nexusNav: true,
          kind: 'sentinel',
          idx: 0,
        };
        window.history.replaceState(sentinelPayload, '', getBaseUrlWithoutOurHash());
        initStack.forEach((route, i) => {
          pushBrowserRouteEntry(route, i + 1, false);
        });
      } catch {
        // Ignore history restrictions
      }
    }

    // Ensure Chrome Android history intervention guard is armed after first user interaction
    const ensureArmedAfterGesture = () => {
      const st = window.history.state as HistoryStatePayload | null;
      if (!st || !st.__nexusNav || st.kind !== 'route') {
        const currentTop = stackRef.current[stackRef.current.length - 1];
        pushBrowserRouteEntry(currentTop, stackRef.current.length, false);
      }
    };
    window.addEventListener('pointerdown', ensureArmedAfterGesture, {
      passive: true,
      once: true,
    });
    window.addEventListener('keydown', ensureArmedAfterGesture, {
      passive: true,
      once: true,
    });

    return () => {
      window.removeEventListener('pointerdown', ensureArmedAfterGesture);
      window.removeEventListener('keydown', ensureArmedAfterGesture);
    };
  }, [pushBrowserRouteEntry]);

  const navigate = useCallback(
    (
      next: Partial<NexusRoute> | ((prev: NexusRoute) => NexusRoute),
      options?: NavigateOptions
    ) => {
      const prevStack = stackRef.current;
      const current = prevStack[prevStack.length - 1] || HOME_ROUTE;
      const target =
        typeof next === 'function'
          ? normalizeRoute(next(current), current)
          : normalizeRoute(next, current);

      const currentKey = getRouteKey(current);
      const targetKey = getRouteKey(target);

      // Dismiss exit confirmation dialog if navigating forward
      if (exitConfirmRef.current) {
        setExitConfirmOpen(false);
      }

      // Prevent duplicate consecutive history entries
      if (currentKey === targetKey) {
        return;
      }

      if (options?.replace) {
        const nextStack = [...prevStack.slice(0, -1), target];
        updateStackState(nextStack);
        pushBrowserRouteEntry(target, nextStack.length, true);
        return;
      }

      const nextStack = [...prevStack, target];
      updateStackState(nextStack);
      pushBrowserRouteEntry(target, nextStack.length, false);
    },
    [pushBrowserRouteEntry, updateStackState]
  );

  // Synchronized popstate handler (Android physical Back, Browser Back/Forward, and navigate(-1))
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = (event: PopStateEvent) => {
      if (pendingBackFallbackTimerRef.current !== null) {
        window.clearTimeout(pendingBackFallbackTimerRef.current);
        pendingBackFallbackTimerRef.current = null;
      }

      if (allowingExitRef.current) {
        return;
      }

      const prevStack = stackRef.current;
      const currentRoute = prevStack[prevStack.length - 1] || HOME_ROUTE;

      // 1. If exit dialog is already visible, Back acts as Stay and re-arms root guard
      if (exitConfirmRef.current) {
        setExitConfirmOpen(false);
        pushBrowserRouteEntry(currentRoute, prevStack.length, false);
        return;
      }

      // 2. If any modal / overlay / lightbox / drawer is open, close top-most overlay only
      if (overlaysRef.current.length > 0) {
        const topOverlay = overlaysRef.current[overlaysRef.current.length - 1];
        pushBrowserRouteEntry(currentRoute, prevStack.length, false);
        topOverlay.onClose();
        return;
      }

      const state = event.state as HistoryStatePayload | null;

      // 3. Valid in-app route entry inside browser history
      if (state && state.__nexusNav && state.kind === 'route') {
        // Backward navigation
        if (state.idx < prevStack.length) {
          const targetIdx = Math.max(1, state.idx);
          const nextStack = prevStack.slice(0, targetIdx);
          updateStackState(nextStack);
          lastCommittedIdxRef.current = targetIdx;
          return;
        }
        // Forward navigation (Desktop browser forward button)
        if (state.idx > prevStack.length && state.route) {
          const restored = normalizeRoute(state.route);
          const nextStack = [...prevStack, restored];
          updateStackState(nextStack);
          lastCommittedIdxRef.current = nextStack.length;
          return;
        }
        return;
      }

      // 4. Hit sentinel (or unknown external entry):
      // Never exit if in-app navigation history still exists
      if (prevStack.length > 1) {
        const nextStack = prevStack.slice(0, -1);
        const target = nextStack[nextStack.length - 1];
        updateStackState(nextStack);
        pushBrowserRouteEntry(target, nextStack.length, false);
        return;
      }

      // Never exit directly from a non-Home screen; step back to Home first
      if (!isHomeRoute(currentRoute)) {
        const homeStack = [{ ...HOME_ROUTE }];
        updateStackState(homeStack);
        pushBrowserRouteEntry(HOME_ROUTE, 1, false);
        return;
      }

      // 5. At main Home screen with zero remaining history: show Exit Confirmation & re-arm guard
      pushBrowserRouteEntry(HOME_ROUTE, 1, false);
      setExitConfirmOpen(true);
    };

    const handleHashChange = () => {
      if (allowingExitRef.current) return;
      const hashRoute = parseHashToRoute(window.location.hash);
      if (!hashRoute) return;
      const prevStack = stackRef.current;
      const current = prevStack[prevStack.length - 1] || HOME_ROUTE;
      if (getRouteKey(hashRoute) === getRouteKey(current)) return;

      // If hash matches an earlier entry in stack (e.g. external hash back), step back to it
      const existingIdx = prevStack.findIndex(
        (r) => getRouteKey(r) === getRouteKey(hashRoute)
      );
      if (existingIdx >= 0 && existingIdx < prevStack.length - 1) {
        const nextStack = prevStack.slice(0, existingIdx + 1);
        updateStackState(nextStack);
        pushBrowserRouteEntry(nextStack[nextStack.length - 1], nextStack.length, true);
        return;
      }
      navigate(hashRoute);
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handleHashChange);
      if (pendingBackFallbackTimerRef.current !== null) {
        window.clearTimeout(pendingBackFallbackTimerRef.current);
      }
    };
  }, [navigate, pushBrowserRouteEntry, updateStackState]);

  const goBack = useCallback(() => {
    if (exitConfirmRef.current) {
      setExitConfirmOpen(false);
      return;
    }

    // 1. Dismiss top-most modal/overlay if open
    if (overlaysRef.current.length > 0) {
      const topOverlay = overlaysRef.current[overlaysRef.current.length - 1];
      topOverlay.onClose();
      return;
    }

    const prevStack = stackRef.current;
    const currentRoute = prevStack[prevStack.length - 1] || HOME_ROUTE;

    // 2. Pop one step back through navigation history using browser history (-1)
    if (prevStack.length > 1) {
      const browserState =
        typeof window !== 'undefined'
          ? (window.history.state as HistoryStatePayload | null)
          : null;
      const browserHasPrev =
        Boolean(browserState?.__nexusNav) &&
        browserState?.kind === 'route' &&
        (browserState?.idx ?? 0) > 1;

      if (typeof window !== 'undefined' && browserHasPrev) {
        if (pendingBackFallbackTimerRef.current !== null) {
          window.clearTimeout(pendingBackFallbackTimerRef.current);
        }
        // Fallback safety in case an embedded iframe suppresses popstate
        const expectedLen = prevStack.length;
        pendingBackFallbackTimerRef.current = window.setTimeout(() => {
          pendingBackFallbackTimerRef.current = null;
          if (stackRef.current.length === expectedLen && stackRef.current.length > 1) {
            const popped = stackRef.current.slice(0, -1);
            updateStackState(popped);
            pushBrowserRouteEntry(popped[popped.length - 1], popped.length, true);
          }
        }, 160);
        window.history.back();
        return;
      }

      const nextStack = prevStack.slice(0, -1);
      updateStackState(nextStack);
      pushBrowserRouteEntry(nextStack[nextStack.length - 1], nextStack.length, true);
      return;
    }

    // 3. If somehow on a non-Home root page without stack history, return to Home first
    if (!isHomeRoute(currentRoute)) {
      const homeStack = [{ ...HOME_ROUTE }];
      updateStackState(homeStack);
      pushBrowserRouteEntry(HOME_ROUTE, 1, true);
      return;
    }

    // 4. At root Home screen with no remaining history: show Exit Confirmation
    setExitConfirmOpen(true);
  }, [pushBrowserRouteEntry, updateStackState]);

  const stayInApp = useCallback(() => {
    setExitConfirmOpen(false);
  }, []);

  const confirmExitApp = useCallback(() => {
    allowingExitRef.current = true;
    setExitConfirmOpen(false);
    clearSessionStack();
    if (typeof window === 'undefined') return;

    if (typeof window.NexusNativeApp?.exitApp === 'function') {
      try {
        window.NexusNativeApp.exitApp();
        return;
      } catch {
        // Fallback to browser close/history navigation below
      }
    }

    try {
      window.close();
    } catch {
      // Ignore if window.close() is blocked
    }

    const st = window.history.state as HistoryStatePayload | null;
    const stepsBack = Math.max(1, (st?.idx ?? 1) + 1);
    try {
      window.history.go(-stepsBack);
    } catch {
      try {
        window.history.back();
      } catch {
        // Ignore
      }
    }

    // If running in a standalone top-level browser tab that refuses closing or leaving,
    // re-enable navigation interception safely after 700ms so the UI remains usable.
    window.setTimeout(() => {
      allowingExitRef.current = false;
      const top = stackRef.current[stackRef.current.length - 1] || HOME_ROUTE;
      pushBrowserRouteEntry(top, stackRef.current.length, true);
    }, 700);
  }, [pushBrowserRouteEntry]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.__nexusHandleHardwareBack = () => {
      goBack();
      return true;
    };
    return () => {
      delete window.__nexusHandleHardwareBack;
    };
  }, [goBack]);

  const registerOverlay = useCallback((id: string, onClose: () => void) => {
    overlaysRef.current = [
      ...overlaysRef.current.filter((entry) => entry.id !== id),
      { id, onClose },
    ];
    return () => {
      overlaysRef.current = overlaysRef.current.filter((entry) => entry.id !== id);
    };
  }, []);

  const currentRoute = stack[stack.length - 1] || HOME_ROUTE;
  const canGoBack = stack.length > 1 || !isHomeRoute(currentRoute);

  const value = useMemo<NavigationContextValue>(
    () => ({
      currentRoute,
      stack,
      canGoBack,
      exitConfirmOpen,
      navigate,
      goBack,
      stayInApp,
      confirmExitApp,
      registerOverlay,
    }),
    [
      currentRoute,
      stack,
      canGoBack,
      exitConfirmOpen,
      navigate,
      goBack,
      stayInApp,
      confirmExitApp,
      registerOverlay,
    ]
  );

  return (
    <NavigationContext.Provider value={value}>
      {children}
      <ExitConfirmModal
        open={exitConfirmOpen}
        onStay={stayInApp}
        onExit={confirmExitApp}
      />
    </NavigationContext.Provider>
  );
};

export function useNavigation(): NavigationContextValue {
  const ctx = useContext(NavigationContext);
  if (!ctx) {
    throw new Error('useNavigation must be used inside NavigationProvider');
  }
  return ctx;
}

/**
 * Registers an open modal / drawer / lightbox with the global Back system so
 * Android physical Back, Browser Back, and in-app Back close the top-most
 * overlay before popping page navigation history.
 */
export function useBackOverlay(
  isOpen: boolean,
  onClose: () => void,
  id: string
): void {
  const ctx = useContext(NavigationContext);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || !ctx) return;
    return ctx.registerOverlay(id, () => onCloseRef.current());
  }, [isOpen, id, ctx]);
}
