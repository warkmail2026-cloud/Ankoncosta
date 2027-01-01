import {createRoot} from 'react-dom/client';
import {initAppUpdateManager} from './services/appUpdateService.ts';
import {initAppDoctorTelemetry, reportClientErrorToDoctor} from './services/appDoctorService.ts';
import {setApiClientErrorReporter} from './services/apiClient.ts';
import { ErrorBoundary, isChunkLoadError, recoverFromChunkError } from './components/ErrorBoundary.tsx';
import { MotionSystemProvider } from './motion/MotionContext.tsx';
import { NavigationProvider } from './contexts/NavigationContext.tsx';
import { GuideProvider } from './contexts/GuideContext.tsx';
import { AudiusPlayerProvider } from './contexts/AudiusPlayerContext.tsx';
import { EntitlementProvider } from './contexts/EntitlementContext.tsx';
import App from './App.tsx';
import { AppTransferGate } from './components/AppTransferGate.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  const gmWin = window as Window & { gm_authFailure?: () => void };
  gmWin.gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    origConsoleError.apply(console, args);
    const msg = args
      .map((a) => (a instanceof Error ? `${a.name} ${a.message}` : String(a ?? '')))
      .join(' ');
    if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  };

  window.addEventListener('unhandledrejection', (event) => {
    if (isChunkLoadError(event.reason)) {
      event.preventDefault();
      void recoverFromChunkError();
      return;
    }
    const msg = event.reason instanceof Error ? event.reason.message : String(event.reason || '');
    if (
      msg.includes('Unexpected state (ID: da08)') ||
      msg.includes('Could not reach Cloud Firestore backend') ||
      msg.includes('Fetching auth token failed') ||
      msg.includes('auth/network-request-failed') ||
      (msg.includes('FIRESTORE') && msg.includes('INTERNAL ASSERTION FAILED'))
    ) {
      event.preventDefault();
      console.warn('Handled transient Firestore network event:', msg);
    }
  });

  window.addEventListener('error', (event) => {
    const msg = event.error instanceof Error ? event.error.message : String(event.message || '');
    if (
      msg.includes('Unexpected state (ID: da08)') ||
      msg.includes('Could not reach Cloud Firestore backend') ||
      msg.includes('Fetching auth token failed') ||
      msg.includes('auth/network-request-failed') ||
      (msg.includes('FIRESTORE') && msg.includes('INTERNAL ASSERTION FAILED'))
    ) {
      event.preventDefault();
      console.warn('Handled transient Firestore runtime assertion:', msg);
    }
  });
}

if (typeof window !== 'undefined') {
  const syncSystemBarsTheme = () => {
    const isDark = document.documentElement.classList.contains('dark');
    const bgHex = isDark ? '#0B141A' : '#F8FAFC';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', bgHex);
    const nativeApp = (window as Window & {
      NexusNativeApp?: { setSystemBarsTheme?: (hex: string, isLight: boolean) => void };
    }).NexusNativeApp;
    try {
      nativeApp?.setSystemBarsTheme?.(bgHex, !isDark);
    } catch {
      // Ignore on web/non-updated APK builds
    }
  };
  syncSystemBarsTheme();
  const themeObserver = new MutationObserver(syncSystemBarsTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  const scheduleStartupTasks = () => {
    initAppUpdateManager();
    initAppDoctorTelemetry();
  };
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(scheduleStartupTasks, { timeout: 1200 });
  } else {
    window.setTimeout(scheduleStartupTasks, 450);
  }
}
setApiClientErrorReporter((ev) => {
  const pathLow = ev.url.toLowerCase();
  const source = pathLow.includes('/bank')
    ? 'bank'
    : pathLow.includes('/billing')
      ? 'billing'
      : pathLow.includes('/ai')
        ? 'ai'
        : pathLow.includes('/push')
          ? 'push'
          : 'api';
  reportClientErrorToDoctor({
    source,
    severity: ev.status >= 500 || ev.status === 0 ? 'high' : 'medium',
    moduleName: 'Frontend API Client',
    message: ev.message,
    errorCode: ev.code || `HTTP_${ev.status}`,
    routeOrContext: ev.url.slice(0, 160),
  });
});

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <AudiusPlayerProvider>
      <MotionSystemProvider>
        <NavigationProvider>
          <EntitlementProvider>
            <GuideProvider>
              <App />
              <AppTransferGate />
            </GuideProvider>
          </EntitlementProvider>
        </NavigationProvider>
      </MotionSystemProvider>
    </AudiusPlayerProvider>
  </ErrorBoundary>
);
