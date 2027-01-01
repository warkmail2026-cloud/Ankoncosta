import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Check } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';
import { RollingNumber } from '../../motion/motionPrimitives';

type Choice = 'rock' | 'paper' | 'scissors';

const CHOICES: Array<{ id: Choice; emoji: string; label: string }> = [
  { id: 'rock', emoji: '🪨', label: 'Rock' },
  { id: 'paper', emoji: '📄', label: 'Paper' },
  { id: 'scissors', emoji: '✂️', label: 'Scissors' },
];

function beats(a: Choice, b: Choice): number {
  if (a === b) return 0;
  if (
    (a === 'rock' && b === 'scissors') ||
    (a === 'paper' && b === 'rock') ||
    (a === 'scissors' && b === 'paper')
  ) {
    return 1;
  }
  return -1;
}

export const RpsGame: React.FC<GameComponentProps> = ({
  mode,
  roomState,
  currentUid,
  peerUid,
  isOnlineHost,
  peerName,
  onPatchState,
  onSyncState,
  onFinish,
}) => {
  const [myScore, setMyScore] = useState(0);
  const [oppScore, setOppScore] = useState(0);
  const [lastRound, setLastRound] = useState<{ me: Choice; opp: Choice; msg: string } | null>(null);
  const [pendingPick, setPendingPick] = useState<Choice | null>(null);
  const [roundNum, setRoundNum] = useState(1);
  const resolvedRoundRef = useRef(0);
  const doneRef = useRef(false);

  const oppUid =
    peerUid || Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';

  const board = (roomState?.boardState || {}) as {
    picks?: Record<string, Choice | null>;
    rpsRound?: number;
    scores?: Record<string, number>;
  };

  // Sync authoritative scores & round resolution when both players have committed
  useEffect(() => {
    if (mode !== 'online') return;
    const remoteRound = typeof board.rpsRound === 'number' ? board.rpsRound : 1;
    if (remoteRound > roundNum) {
      setRoundNum(remoteRound);
      setPendingPick(null);
    }

    const myChoice = board.picks?.[currentUid] || undefined;
    const oppChoice = oppUid ? board.picks?.[oppUid] || undefined : undefined;
    if (!myChoice || !oppChoice) return;
    if (resolvedRoundRef.current >= remoteRound) return;

    resolvedRoundRef.current = remoteRound;
    const r = beats(myChoice, oppChoice);
    const nextMy = myScore + (r === 1 ? 1 : 0);
    const nextOpp = oppScore + (r === -1 ? 1 : 0);
    setMyScore(nextMy);
    setOppScore(nextOpp);
    playGameSfx(r === 1 ? 'score' : r === -1 ? 'hit' : 'flip');
    setLastRound({
      me: myChoice,
      opp: oppChoice,
      msg: r === 1 ? 'You win this round!' : r === -1 ? `${peerName || 'Opponent'} wins round` : 'Tie round!',
    });
    setPendingPick(null);

    if (isOnlineHost && onPatchState && nextMy < 3 && nextOpp < 3) {
      window.setTimeout(() => {
        void onPatchState({
          picks: { [currentUid]: null, ...(oppUid ? { [oppUid]: null } : {}) },
          rpsRound: remoteRound + 1,
        });
      }, 300);
    }
  }, [
    mode,
    board.picks,
    board.rpsRound,
    currentUid,
    oppUid,
    myScore,
    oppScore,
    roundNum,
    peerName,
    isOnlineHost,
    onPatchState,
  ]);

  useEffect(() => {
    if (doneRef.current) return;
    if (myScore >= 3 || oppScore >= 3) {
      doneRef.current = true;
      const won = myScore >= 3;
      const myPts = myScore * 5;
      const oppPts = oppScore * 5;
      playGameSfx(won ? 'win' : 'lose');
      onFinish({
        outcome: won ? 'win' : 'loss',
        score: myPts,
        winnerUid: won ? currentUid : oppUid || 'opponent',
        scores: {
          [currentUid]: myPts,
          ...(oppUid ? { [oppUid]: oppPts } : {}),
        },
        summary: `Best of 5 finished ${myScore} - ${oppScore}`,
      });
    }
  }, [myScore, oppScore, currentUid, oppUid, onFinish]);

  const pick = (c: Choice) => {
    if (doneRef.current) return;
    if (mode === 'online') {
      if (pendingPick || board.picks?.[currentUid]) return;
      setPendingPick(c);
      playGameSfx('click');
      if (onPatchState) {
        void onPatchState({
          picks: { [currentUid]: c },
          rpsRound: roundNum,
        });
      } else if (onSyncState) {
        void onSyncState({
          ...(roomState?.boardState || {}),
          picks: { ...(board.picks || {}), [currentUid]: c },
          rpsRound: roundNum,
        });
      }
      return;
    }

    const oppChoices: Choice[] = ['rock', 'paper', 'scissors'];
    const opp = oppChoices[Math.floor(Math.random() * 3)];
    const r = beats(c, opp);
    if (r === 1) {
      setMyScore((s) => s + 1);
      playGameSfx('score');
    } else if (r === -1) {
      setOppScore((s) => s + 1);
      playGameSfx('hit');
    } else {
      playGameSfx('flip');
    }
    setLastRound({
      me: c,
      opp,
      msg: r === 1 ? 'Round Won!' : r === -1 ? 'Bot Won Round!' : 'Draw Round!',
    });
  };

  const oppHasPicked = Boolean(mode === 'online' && oppUid && board.picks?.[oppUid]);
  const iHavePicked = Boolean(pendingPick || (mode === 'online' && board.picks?.[currentUid]));

  return (
    <div className="w-full max-w-sm mx-auto space-y-4 py-3">
      <div className="p-3 rounded-2xl bg-[#182229] border border-[#2A3942] flex items-center justify-between">
        <div className="text-center flex-1">
          <p className="text-[11px] text-slate-400">You</p>
          <p className="text-2xl font-black text-emerald-400 tabular-nums">
            <RollingNumber value={myScore} />
          </p>
        </div>
        <div className="text-center px-2">
          <span className="text-xs font-bold text-slate-300 block">First to 3</span>
          {mode === 'online' && (
            <span className="text-[10px] text-slate-400">Round {roundNum}</span>
          )}
        </div>
        <div className="text-center flex-1">
          <p className="text-[11px] text-slate-400">{mode === 'online' ? peerName || 'Friend' : 'Bot'}</p>
          <p className="text-2xl font-black text-amber-400 tabular-nums">
            <RollingNumber value={oppScore} />
          </p>
        </div>
      </div>

      {lastRound && (
        <div className="p-4 rounded-2xl bg-[#0B141A] border border-emerald-500/30 text-center space-y-1">
          <p className="text-2xl">
            {CHOICES.find((x) => x.id === lastRound.me)?.emoji} vs{' '}
            {CHOICES.find((x) => x.id === lastRound.opp)?.emoji}
          </p>
          <p className="text-sm font-bold text-emerald-300">{lastRound.msg}</p>
        </div>
      )}

      {mode === 'online' && (iHavePicked || oppHasPicked) && (
        <div className="flex items-center justify-center gap-2 text-xs">
          {iHavePicked && !oppHasPicked && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-200">
              Locked in {pendingPick}! Waiting for {peerName || 'opponent'}...
            </span>
          )}
          {!iHavePicked && oppHasPicked && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-200">
              <Check className="w-3.5 h-3.5" /> {peerName || 'Opponent'} has locked in (hidden)! Pick yours.
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2.5">
        {CHOICES.map((ch) => (
          <button
            key={ch.id}
            type="button"
            disabled={iHavePicked && mode === 'online'}
            onClick={() => pick(ch.id)}
            className="min-h-[88px] py-5 rounded-2xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] hover:border-emerald-400/50 flex flex-col items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <span className="text-3xl">{ch.emoji}</span>
            <span className="text-xs font-bold text-white">{ch.label}</span>
          </button>
        ))}
      </div>

      {mode !== 'online' && (
        <button
          type="button"
          onClick={() => {
            doneRef.current = false;
            setMyScore(0);
            setOppScore(0);
            setLastRound(null);
            setPendingPick(null);
          }}
          className="w-full py-2.5 rounded-xl bg-[#202C33] text-xs font-semibold text-slate-300 inline-flex items-center justify-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset Match
        </button>
      )}
    </div>
  );
};
