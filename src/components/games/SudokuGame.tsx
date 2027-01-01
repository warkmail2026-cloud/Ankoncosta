import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { createSeededRng } from '../../utils/seededRandom';
import { playGameSfx } from '../../utils/gameAudio';
import { OnlineVersusHud } from './OnlineVersusHud';

const BASE_SOLVED = [
  [5, 3, 4, 6, 7, 8, 9, 1, 2],
  [6, 7, 2, 1, 9, 5, 3, 4, 8],
  [1, 9, 8, 3, 4, 2, 5, 6, 7],
  [8, 5, 9, 7, 6, 1, 4, 2, 3],
  [4, 2, 6, 8, 5, 3, 7, 9, 1],
  [7, 1, 3, 9, 2, 4, 8, 5, 6],
  [9, 6, 1, 5, 3, 7, 2, 8, 4],
  [2, 8, 7, 4, 1, 9, 6, 3, 5],
  [3, 4, 5, 2, 8, 6, 1, 7, 9],
];

function generatePuzzle(difficulty: 'easy' | 'medium' | 'hard', seed?: number) {
  const rng = createSeededRng(seed);
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = digits.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [digits[i], digits[j]] = [digits[j], digits[i]];
  }
  const solved = BASE_SOLVED.map((row) => row.map((v) => digits[v - 1]));
  const removeCount = difficulty === 'easy' ? 32 : difficulty === 'hard' ? 50 : 42;
  const puzzle = solved.map((row) => [...row]);
  const coords = Array.from({ length: 81 }, (_, i) => [Math.floor(i / 9), i % 9]);
  for (let i = coords.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [coords[i], coords[j]] = [coords[j], coords[i]];
  }
  for (let k = 0; k < removeCount; k++) {
    const [r, c] = coords[k];
    puzzle[r][c] = 0;
  }
  const fixed = puzzle.map((row) => row.map((v) => v !== 0));
  return { solved, puzzle, fixed };
}

export const SudokuGame: React.FC<GameComponentProps> = ({
  difficulty,
  mode,
  roomState,
  currentUid,
  currentName,
  peerUid,
  peerName,
  seed,
  onPatchState,
  onSyncState,
  onFinish,
}) => {
  const roomSeed = seed ?? roomState?.seed;
  const initial = useMemo(() => generatePuzzle(difficulty, roomSeed), [difficulty, roomSeed]);
  const [data, setData] = useState(initial);
  const [grid, setGrid] = useState<number[][]>(() => initial.puzzle.map((r) => [...r]));
  const [notes, setNotes] = useState<Record<string, number[]>>({});
  const [selected, setSelected] = useState<[number, number] | null>(null);
  const [noteMode, setNoteMode] = useState(false);
  const [mistakes, setMistakes] = useState(0);
  const [myScore, setMyScore] = useState(0);
  const doneRef = useRef(false);

  const oppUid = peerUid || Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
  const oppScore = Number((roomState?.boardState?.scores as Record<string, number> | undefined)?.[oppUid] || 0);
  const oppPct = Number((roomState?.boardState?.progress as Record<string, number> | undefined)?.[oppUid] || 0);
  const oppFinishedInfo = (roomState?.boardState?.finishedBy as Record<string, { score: number; busted?: boolean; won?: boolean }> | undefined)?.[oppUid];

  const computePct = (g: number[][]) => {
    const correct = g.flat().filter((v, i) => v === data.solved[Math.floor(i / 9)][i % 9]).length;
    return Math.round((correct / 81) * 100);
  };

  // Watch if opponent wins the race cleanly first
  useEffect(() => {
    if (mode !== 'online' || doneRef.current || !oppFinishedInfo?.won) return;
    doneRef.current = true;
    playGameSfx('lose');
    onFinish({
      outcome: 'loss',
      score: myScore,
      winnerUid: oppUid || 'opponent',
      scores: { [currentUid]: myScore, ...(oppUid ? { [oppUid]: oppFinishedInfo.score } : {}) },
      summary: `${peerName || 'Opponent'} solved the 9×9 Sudoku first!`,
    });
  }, [mode, oppFinishedInfo, myScore, oppUid, currentUid, peerName, onFinish]);

  const publishOnline = (scoreVal: number, pctVal: number, extraFinish?: { won?: boolean; busted?: boolean }) => {
    if (mode !== 'online') return;
    const patch: Record<string, unknown> = {
      scores: { [currentUid]: scoreVal },
      progress: { [currentUid]: pctVal },
    };
    if (extraFinish) {
      patch.finishedBy = { [currentUid]: { score: scoreVal, ...extraFinish } };
    }
    if (onPatchState) {
      void onPatchState(patch, undefined, scoreVal);
    } else if (onSyncState) {
      void onSyncState(patch);
    }
  };

  const handleDigit = (num: number) => {
    if (!selected || doneRef.current) return;
    const [r, c] = selected;
    if (data.fixed[r][c]) return;

    if (noteMode) {
      const key = `${r}-${c}`;
      setNotes((prev) => {
        const cur = prev[key] || [];
        return {
          ...prev,
          [key]: cur.includes(num) ? cur.filter((x) => x !== num) : [...cur, num].sort(),
        };
      });
      playGameSfx('click');
      return;
    }

    const next = grid.map((row) => [...row]);
    next[r][c] = num;
    setGrid(next);

    if (num !== 0 && num !== data.solved[r][c]) {
      playGameSfx('error');
      const nextMistakes = mistakes + 1;
      setMistakes(nextMistakes);
      if (nextMistakes >= 5) {
        doneRef.current = true;
        publishOnline(myScore, computePct(next), { busted: true });
        onFinish({
          outcome: 'loss',
          score: myScore,
          winnerUid: mode === 'online' ? oppUid || 'opponent' : undefined,
          scores: mode === 'online' ? { [currentUid]: myScore, ...(oppUid ? { [oppUid]: oppScore } : {}) } : undefined,
          summary: 'Too many Sudoku mistakes (5/5)',
        });
      }
      return;
    }

    playGameSfx('move');
    const pct = computePct(next);
    const nextScore = pct * 2;
    setMyScore(nextScore);

    const filled = next.every((row, ri) => row.every((val, ci) => val === data.solved[ri][ci]));
    if (filled && !doneRef.current) {
      doneRef.current = true;
      const winScore = Math.max(120, 260 - mistakes * 25);
      setMyScore(winScore);
      publishOnline(winScore, 100, { won: true });
      playGameSfx('win');
      onFinish({
        outcome: 'win',
        score: winScore,
        winnerUid: mode === 'online' ? currentUid : undefined,
        scores: mode === 'online' ? { [currentUid]: winScore, ...(oppUid ? { [oppUid]: oppScore } : {}) } : undefined,
        summary: `Solved 9×9 Sudoku with ${mistakes} mistakes!`,
      });
    } else if (mode === 'online') {
      publishOnline(nextScore, pct);
    }
  };

  const reset = () => {
    doneRef.current = false;
    const fresh = generatePuzzle(difficulty);
    setData(fresh);
    setGrid(fresh.puzzle.map((r) => [...r]));
    setNotes({});
    setSelected(null);
    setMistakes(0);
    setMyScore(0);
    playGameSfx('click');
  };

  const myPct = computePct(grid);

  return (
    <div className="w-full max-w-md mx-auto space-y-2.5 py-1">
      {mode === 'online' && (
        <OnlineVersusHud
          currentName={currentName}
          peerName={peerName}
          myScore={myScore}
          oppScore={oppScore}
          myProgressLabel={`${myPct}%`}
          oppProgressLabel={`${oppPct}%`}
        />
      )}

      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-semibold text-emerald-300">
          Mistakes: <strong className={mistakes >= 3 ? 'text-rose-400' : 'text-white'}>{mistakes}/5</strong>
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setNoteMode((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold border ${
              noteMode
                ? 'bg-sky-500/20 text-sky-300 border-sky-400'
                : 'bg-[#202C33] text-slate-300 border-white/10'
            }`}
          >
            <Pencil className="w-3.5 h-3.5" /> Notes {noteMode ? 'ON' : 'OFF'}
          </button>
          {mode !== 'online' && (
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202C33] text-slate-200 font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" /> New
            </button>
          )}
        </div>
      </div>

      <div className="w-full aspect-square grid grid-cols-9 grid-rows-9 bg-[#0B141A] border-2 border-emerald-500/40 rounded-xl overflow-hidden">
        {grid.map((row, r) =>
          row.map((val, c) => {
            const isSel = selected?.[0] === r && selected?.[1] === c;
            const isFixed = data.fixed[r][c];
            const isWrong = val !== 0 && val !== data.solved[r][c];
            const boxBorderR = c === 2 || c === 5 ? 'border-r-2 border-r-emerald-500/45' : 'border-r border-r-[#222E35]';
            const boxBorderB = r === 2 || r === 5 ? 'border-b-2 border-b-emerald-500/45' : 'border-b border-b-[#222E35]';
            const cellNotes = notes[`${r}-${c}`] || [];
            return (
              <button
                key={`${r}-${c}`}
                type="button"
                onClick={() => setSelected([r, c])}
                className={`flex items-center justify-center text-sm sm:text-base font-bold ${boxBorderR} ${boxBorderB} ${
                  isSel
                    ? 'bg-emerald-500/30 ring-2 ring-inset ring-emerald-400'
                    : isFixed
                      ? 'bg-[#152028] text-slate-200'
                      : 'bg-[#0F1920] text-emerald-300'
                } ${isWrong ? 'text-rose-400 bg-rose-500/15' : ''}`}
              >
                {val !== 0 ? (
                  val
                ) : cellNotes.length > 0 ? (
                  <span className="text-[8px] leading-tight text-sky-300 text-center px-0.5">
                    {cellNotes.join('')}
                  </span>
                ) : (
                  ''
                )}
              </button>
            );
          })
        )}
      </div>

      <div className="grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => handleDigit(n)}
            className="py-2.5 rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-sm font-black text-white"
          >
            {n === 0 ? 'Erase' : n}
          </button>
        ))}
      </div>
    </div>
  );
};
