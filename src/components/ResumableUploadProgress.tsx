import React from 'react';
import { AlertCircle, CheckCircle2, Pause, Play, X } from 'lucide-react';
import {
  formatBytesCompact,
  type ResumableUploadController,
  type ResumableUploadProgress,
} from '../services/resumableMediaUpload';

interface ResumableUploadProgressProps {
  progress: ResumableUploadProgress | null;
  controller?: ResumableUploadController | null;
  label?: string;
  compact?: boolean;
  onDismissError?: () => void;
  className?: string;
}

function formatEta(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '';
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))}s left`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  if (mins < 60) return `${mins}m ${secs}s left`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m left`;
}

export const ResumableUploadProgressBar: React.FC<ResumableUploadProgressProps> = ({
  progress,
  controller,
  label,
  compact = false,
  onDismissError,
  className = '',
}) => {
  if (!progress || progress.state === 'idle') return null;

  const isRunning = progress.state === 'running';
  const isPaused = progress.state === 'paused';
  const isDone = progress.state === 'success';
  const isError = progress.state === 'error';
  const isCanceled = progress.state === 'canceled';
  const activeControls = Boolean(controller && (isRunning || isPaused));

  const barColor = isError
    ? 'bg-rose-500'
    : isCanceled
      ? 'bg-slate-400 dark:bg-slate-600'
      : isPaused
        ? 'bg-amber-500'
        : 'bg-emerald-600 dark:bg-[#25D366]';

  const statusText = isDone
    ? 'Upload complete'
    : isPaused
      ? 'Paused'
      : isCanceled
        ? 'Canceled'
        : isError
          ? 'Upload failed'
          : `Uploading ${progress.percent}%`;

  const speedText =
    isRunning && progress.speedBytesPerSec > 0
      ? `${formatBytesCompact(progress.speedBytesPerSec)}/s`
      : '';
  const etaText = isRunning ? formatEta(progress.etaSeconds) : '';

  return (
    <div
      className={`rounded-xl border border-slate-200 dark:border-[#2A3942] bg-slate-50 dark:bg-[#0B141A] ${
        compact ? 'px-3 py-2 space-y-1.5' : 'p-3 space-y-2'
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isDone && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />}
          {isError && <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />}
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
              {label || progress.fileName || statusText}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#8696A0] flex flex-wrap items-center gap-x-2">
              <span className={isPaused ? 'text-amber-600 dark:text-amber-400 font-medium' : isError ? 'text-rose-500 font-medium' : ''}>
                {statusText}
              </span>
              {progress.totalBytes > 0 && (
                <span className="font-mono">
                  {formatBytesCompact(progress.bytesTransferred)} / {formatBytesCompact(progress.totalBytes)}
                </span>
              )}
              {speedText && <span className="font-mono">{speedText}</span>}
              {etaText && <span>{etaText}</span>}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {activeControls && controller && (
            <>
              <button
                type="button"
                onClick={() => (isPaused ? controller.resume() : controller.pause())}
                title={isPaused ? 'Resume upload' : 'Pause upload'}
                aria-label={isPaused ? 'Resume upload' : 'Pause upload'}
                className="w-7 h-7 rounded-lg bg-slate-200 dark:bg-[#202C33] hover:bg-slate-300 dark:hover:bg-[#2A3942] text-slate-800 dark:text-[#E9EDEF] flex items-center justify-center transition-colors"
              >
                {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => controller.cancel()}
                title="Cancel upload"
                aria-label="Cancel upload"
                className="w-7 h-7 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 flex items-center justify-center transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {(isError || isCanceled) && onDismissError && (
            <button
              type="button"
              onClick={onDismissError}
              title="Dismiss"
              aria-label="Dismiss"
              className="w-7 h-7 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-[#202C33] flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-[#202C33] overflow-hidden">
        <div
          className={`h-full transition-all duration-150 ${barColor}`}
          style={{ width: `${Math.max(isRunning && progress.percent < 2 ? 2 : 0, progress.percent)}%` }}
        />
      </div>

      {progress.errorMessage && (isError || isPaused || isCanceled) && (
        <p
          className={`text-[11px] leading-snug ${
            isPaused ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {progress.errorMessage}
        </p>
      )}
    </div>
  );
};
