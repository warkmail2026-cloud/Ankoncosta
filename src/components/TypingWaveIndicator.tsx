import React from 'react';

interface TypingWaveIndicatorProps {
  speakerNames?: string[];
  compact?: boolean;
  className?: string;
}

function formatSpeakerLabel(speakerNames?: string[]): string {
  if (!speakerNames || speakerNames.length === 0) return '';
  const firstNames = speakerNames
    .map((n) => n.trim().split(/\s+/)[0])
    .filter(Boolean);
  if (firstNames.length === 0) return '';
  if (firstNames.length === 1) return firstNames[0];
  if (firstNames.length === 2) return `${firstNames[0]} & ${firstNames[1]}`;
  return `${firstNames[0]}, ${firstNames[1]} +${firstNames.length - 2}`;
}

export const TypingWaveIndicator: React.FC<TypingWaveIndicatorProps> = ({
  speakerNames,
  compact = false,
  className = '',
}) => {
  const speakerLabel = formatSpeakerLabel(speakerNames);
  const ariaLabel = speakerLabel
    ? `${speakerLabel} ${speakerNames && speakerNames.length > 1 ? 'are' : 'is'} typing`
    : 'Typing';

  return (
    <span
      role="status"
      aria-live="polite"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1.5 text-[#00A884] dark:text-[#25D366] font-medium select-none animate-fade-in ${className}`}
    >
      {speakerLabel && (
        <span className="truncate max-w-[132px] text-[11.5px] font-semibold">
          {speakerLabel}
        </span>
      )}

      {/* Fluid Equalizer Wave Bars */}
      <span
        aria-hidden="true"
        className={`inline-flex items-center gap-[2.5px] ${compact ? 'h-3.5' : 'h-4'} px-1.5 py-0.5 rounded-full bg-[#00A884]/12 dark:bg-[#25D366]/14 border border-[#00A884]/25 dark:border-[#25D366]/30`}
      >
        <span
          className="w-[2.5px] rounded-full bg-gradient-to-t from-[#00A884] to-[#53BDEB] nexus-typing-wave-bar"
          style={{ height: compact ? '6px' : '8px', animationDelay: '0ms' }}
        />
        <span
          className="w-[2.5px] rounded-full bg-gradient-to-t from-[#25D366] to-[#53BDEB] nexus-typing-wave-bar"
          style={{ height: compact ? '10px' : '12px', animationDelay: '115ms' }}
        />
        <span
          className="w-[2.5px] rounded-full bg-gradient-to-t from-[#00A884] to-[#25D366] nexus-typing-wave-bar"
          style={{ height: compact ? '8px' : '10px', animationDelay: '230ms' }}
        />
        <span
          className="w-[2.5px] rounded-full bg-gradient-to-t from-[#25D366] to-[#53BDEB] nexus-typing-wave-bar"
          style={{ height: compact ? '11px' : '13px', animationDelay: '345ms' }}
        />
      </span>

      {/* Fluid Ripple Dot Trio */}
      <span aria-hidden="true" className="inline-flex items-center gap-[3px]">
        <span
          className="w-1 h-1 rounded-full bg-[#25D366] nexus-typing-dot-pulse"
          style={{ animationDelay: '0ms' }}
        />
        <span
          className="w-1 h-1 rounded-full bg-[#53BDEB] nexus-typing-dot-pulse"
          style={{ animationDelay: '140ms' }}
        />
        <span
          className="w-1 h-1 rounded-full bg-[#25D366] nexus-typing-dot-pulse"
          style={{ animationDelay: '280ms' }}
        />
      </span>
    </span>
  );
};
