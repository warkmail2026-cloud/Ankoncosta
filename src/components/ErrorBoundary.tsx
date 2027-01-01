import React from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';
import { invalidateOutdatedAppCaches } from '../services/appUpdateService';

const CHUNK_RECOVERY_GUARD_KEY = 'cwf_chunk_error_recovery_ts_v2';
let inMemoryRecoveryCount = 0;
let inMemoryLastRecoveryTs = 0;

export function isChunkLoadError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : String(error || '');
  return /Failed to fetch dynamically imported module|Loading chunk|Loading CSS chunk|ChunkLoadError|Unable to preload CSS|Importing a module script failed|error loading dynamically imported module/i.test(
    msg
  );
}

export async function recoverFromChunkError(): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  // Never auto-reload on pure Vite HMR dev server
  if (import.meta.env.DEV) {
    return false;
  }

  // Guard against infinite reload loops (max 1 auto-reload per 120 seconds)
  const now = Date.now();
  if (inMemoryRecoveryCount >= 1 || now - inMemoryLastRecoveryTs < 120_000) {
    return false;
  }
  inMemoryLastRecoveryTs = now;
  inMemoryRecoveryCount += 1;

  try {
    const lastTs = Number(sessionStorage.getItem(CHUNK_RECOVERY_GUARD_KEY) || '0');
    if (now - lastTs < 120_000) {
      return false;
    }
    sessionStorage.setItem(CHUNK_RECOVERY_GUARD_KEY, String(now));
  } catch {
    // In restricted storage environments, rely on in-memory guard
  }

  // Verify the host is not currently returning HTTP 429 before triggering a full page reload
  try {
    const probe = await fetch('/api/health', { method: 'GET', cache: 'no-store' });
    if (probe.status === 429) {
      return false;
    }
  } catch {
    // Continue cache cleanup if probe fails offline
  }

  try {
    await invalidateOutdatedAppCaches();
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
      await Promise.all(
        regs.map((reg) => {
          const scriptUrl = reg.active?.scriptURL || reg.waiting?.scriptURL || '';
          if (scriptUrl.includes('firebase-messaging-sw.js')) return Promise.resolve();
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
          return reg.unregister().catch(() => {});
        })
      );
    }
  } catch {
    // Ignore cache cleanup errors
  }

  try {
    window.location.reload();
  } catch {
    window.location.href = window.location.href;
  }
  return true;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isChunkError: boolean;
  isRecovering: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isChunkError: false,
      isRecovering: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const chunkErr = isChunkLoadError(error);
    return {
      hasError: true,
      isChunkError: chunkErr,
      isRecovering: false,
      errorMessage: chunkErr
        ? 'A view module failed to load cleanly (this can happen if a new version was published or the preview gateway rate-limited requests). Wait a moment and tap Reload.'
        : error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application boundary caught error:', error, info?.componentStack);
    if (isChunkLoadError(error)) {
      if (import.meta.env.DEV) {
        return;
      }
      this.setState({ isRecovering: true });
      void recoverFromChunkError().then((didReload) => {
        if (!didReload) {
          this.setState({ isRecovering: false });
        }
      });
    }
  }

  handleReload = (): void => {
    this.setState({ isRecovering: true });
    void invalidateOutdatedAppCaches()
      .catch(() => {})
      .finally(() => {
        this.setState({ hasError: false, errorMessage: '', isChunkError: false, isRecovering: false });
        if (typeof window !== 'undefined') {
          window.location.reload();
        }
      });
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh w-full bg-[#0B141A] text-[#E9EDEF] flex items-center justify-center p-6">
          <div className="w-full max-w-sm rounded-3xl bg-[#111B21] border border-[#222E35] p-6 text-center shadow-2xl space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-display font-bold text-[#E9EDEF]">
                {this.state.isChunkError ? 'App Update Required' : 'Unable to render view'}
              </h2>
              <p className="text-xs text-[#8696A0] mt-1.5 leading-relaxed">
                {this.state.isRecovering
                  ? 'Clearing stale files and loading the latest version...'
                  : this.state.errorMessage}
              </p>
            </div>
            <button
              type="button"
              disabled={this.state.isRecovering}
              onClick={this.handleReload}
              className="w-full h-11 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-60 text-[#0B141A] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${this.state.isRecovering ? 'animate-spin' : ''}`} />
              <span>{this.state.isChunkError ? 'Update & Reload' : 'Reload Application'}</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
