import React from 'react';
import { Wifi, Trophy } from 'lucide-react';
import { RollingNumber } from '../../motion/motionPrimitives';

interface OnlineVersusHudProps {
  currentName: string;
  peerName?: string;
  myScore: number;
  oppScore: number;
  myProgressLabel?: string;
  oppProgressLabel?: string;
  waitingMessage?: string | null;
}

export const OnlineVersusHud: React.FC<OnlineVersusHudProps> = ({
  currentName,
  peerName,
  myScore,
  oppScore,
  myProgressLabel,
  oppProgressLabel,
  waitingMessage,
}) => {
  return (
    <div className="space-y-1.5">
      <div className="px-3 py-2 rounded-xl bg-[#0E1B22] border border-emerald-500/30 flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-[10px] text-slate-400 truncate">{currentName} (You)</p>
            <p className="font-black text-emerald-300 tabular-nums flex items-center gap-1">
              <RollingNumber value={myScore} />
              {myProgressLabel && (
                <span className="text-[10px] font-semibold text-slate-400">· {myProgressLabel}</span>
              )}
            </p>
          </div>
        </div>

        <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-white/5 text-slate-400 shrink-0">
          VS
        </span>

        <div className="text-right min-w-0">
          <p className="text-[10px] text-slate-400 truncate">{peerName || 'Opponent'}</p>
          <p className="font-black text-amber-300 tabular-nums flex items-center justify-end gap-1">
            <RollingNumber value={oppScore} />
            {oppProgressLabel && (
              <span className="text-[10px] font-semibold text-slate-400">· {oppProgressLabel}</span>
            )}
          </p>
        </div>
      </div>

      {waitingMessage && (
        <div className="px-3 py-1.5 rounded-xl bg-sky-500/15 border border-sky-400/35 text-[11px] font-semibold text-sky-200 flex items-center justify-center gap-1.5">
          <Trophy className="w-3.5 h-3.5 text-amber-300" />
          <span>{waitingMessage}</span>
        </div>
      )}
    </div>
  );
};
