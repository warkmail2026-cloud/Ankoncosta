import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { createSeededRng } from '../../utils/seededRandom';
import { playGameSfx } from '../../utils/gameAudio';
import { OnlineVersusHud } from './OnlineVersusHud';

const WORD_SETS = [
  ['NEXUS', 'CHAT', 'PASSKEY', 'EMERALD', 'SIGNAL', 'LUDO', 'CHESS', 'ONLINE'],
  ['CARROM', 'HOCKEY', 'SNAKE', 'PUZZLE', 'GAMING', 'TROPHY', 'PLAYER', 'VICTORY'],
];
const GRID_SIZE = 10;

function buildWordGrid(words: string[], seed?: number) {
  const rng = createSeededRng(seed);
  const grid = Array.from({ length: GRID_SIZE }, () => Array<string>(GRID_SIZE).fill(''));
  const placed: Array<{ word: string; cells: string[] }> = [];
  const dirs: Array<[number, number]> = [
    [0, 1],
    [1, 0],
    [1, 1],
  ];

  for (const word of words) {
    let ok = false;
    for (let attempt = 0; attempt < 80 && !ok; attempt++) {
      const [dr, dc] = dirs[Math.floor(rng() * dirs.length)];
      const r0 = Math.floor(rng() * GRID_SIZE);
      const c0 = Math.floor(rng() * GRID_SIZE);
      const rEnd = r0 + dr * (word.length - 1);
      const cEnd = c0 + dc * (word.length - 1);
      if (rEnd < 0 || rEnd >= GRID_SIZE || cEnd < 0 || cEnd >= GRID_SIZE) continue;

      let fits = true;
      const cells: string[] = [];
      for (let k = 0; k < word.length; k++) {
        const rr = r0 + dr * k;
        const cc = c0 + dc * k;
        const existing = grid[rr][cc];
        if (existing && existing !== word[k]) {
          fits = false;
          break;
        }
        cells.push(`${rr}-${cc}`);
      }
      if (!fits) continue;
      for (let k = 0; k < word.length; k++) {
        grid[r0 + dr * k][c0 + dc * k] = word[k];
      }
      placed.push({ word, cells });
      ok = true;
    }
  }

  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (!grid[r][c]) grid[r][c] = alpha[Math.floor(rng() * alpha.length)];
    }
  }
  return { grid, placed };
}

export const WordSearchGame: React.FC<GameComponentProps> = ({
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
  const [setIdx, setSetIdx] = useState(() => (roomSeed ? Math.abs(roomSeed) % WORD_SETS.length : 0));
  const puzzle = useMemo(
    () => buildWordGrid(WORD_SETS[setIdx % WORD_SETS.length], roomSeed),
    [setIdx, roomSeed]
  );
  const [startCell, setStartCell] = useState<[number, number] | null>(null);
  const [foundWords, setFoundWords] = useState<string[]>([]);
  const [foundCells, setFoundCells] = useState<Set<string>>(new Set());
  const doneRef = useRef(false);

  const oppUid = peerUid || Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
  const oppScore = Number((roomState?.boardState?.scores as Record<string, number> | undefined)?.[oppUid] || 0);
  const oppPct = Number((roomState?.boardState?.progress as Record<string, number> | undefined)?.[oppUid] || 0);
  const oppWon = Boolean(
    (roomState?.boardState?.finishedBy as Record<string, { won?: boolean }> | undefined)?.[oppUid]?.won
  );

  useEffect(() => {
    if (mode !== 'online' || doneRef.current || !oppWon) return;
    doneRef.current = true;
    playGameSfx('lose');
    const myS = foundWords.length * 25;
    onFinish({
      outcome: 'loss',
      score: myS,
      winnerUid: oppUid || 'opponent',
      scores: { [currentUid]: myS, ...(oppUid ? { [oppUid]: oppScore } : {}) },
      summary: `${peerName || 'Opponent'} found all words first!`,
    });
  }, [mode, oppWon, foundWords.length, oppUid, oppScore, currentUid, peerName, onFinish]);

  const publishOnline = (count: number, won = false) => {
    if (mode !== 'online') return;
    const scoreVal = count * 25;
    const pct = Math.round((count / Math.max(1, puzzle.placed.length)) * 100);
    const patch: Record<string, unknown> = {
      scores: { [currentUid]: scoreVal },
      progress: { [currentUid]: pct },
      ...(won ? { finishedBy: { [currentUid]: { score: scoreVal, won: true } } } : {}),
    };
    if (onPatchState) void onPatchState(patch, undefined, scoreVal);
    else if (onSyncState) void onSyncState(patch);
  };

  const handleCell = (r: number, c: number) => {
    if (doneRef.current) return;
    if (!startCell) {
      playGameSfx('click');
      setStartCell([r, c]);
      return;
    }

    const [sr, sc] = startCell;
    setStartCell(null);
    const dr = Math.sign(r - sr);
    const dc = Math.sign(c - sc);
    const len = Math.max(Math.abs(r - sr), Math.abs(c - sc)) + 1;
    if ((sr !== r && sc !== c && Math.abs(r - sr) !== Math.abs(c - sc)) || len < 3) {
      playGameSfx('error');
      return;
    }

    let word = '';
    const coords: string[] = [];
    for (let k = 0; k < len; k++) {
      const rr = sr + dr * k;
      const cc = sc + dc * k;
      word += puzzle.grid[rr][cc];
      coords.push(`${rr}-${cc}`);
    }
    const reversed = word.split('').reverse().join('');
    const matched = puzzle.placed.find(
      (p) => (p.word === word || p.word === reversed) && !foundWords.includes(p.word)
    );
    if (!matched) {
      playGameSfx('error');
      return;
    }

    const nextFound = [...foundWords, matched.word];
    const nextCells = new Set(foundCells);
    coords.forEach((id) => nextCells.add(id));
    setFoundWords(nextFound);
    setFoundCells(nextCells);
    playGameSfx('score');

    if (nextFound.length >= puzzle.placed.length && !doneRef.current) {
      doneRef.current = true;
      const finalScore = nextFound.length * 25;
      publishOnline(nextFound.length, true);
      playGameSfx('win');
      onFinish({
        outcome: 'win',
        score: finalScore,
        winnerUid: mode === 'online' ? currentUid : undefined,
        scores: mode === 'online' ? { [currentUid]: finalScore, ...(oppUid ? { [oppUid]: oppScore } : {}) } : undefined,
        summary: `Found all ${nextFound.length} words!`,
      });
    } else {
      publishOnline(nextFound.length, false);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto space-y-3 py-1">
      {mode === 'online' && (
        <OnlineVersusHud
          currentName={currentName}
          peerName={peerName}
          myScore={foundWords.length * 25}
          oppScore={oppScore}
          myProgressLabel={`${foundWords.length}/${puzzle.placed.length}`}
          oppProgressLabel={`${oppPct}%`}
        />
      )}

      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-semibold text-emerald-300">
          Found: {foundWords.length} / {puzzle.placed.length}
        </span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              doneRef.current = false;
              setFoundWords([]);
              setFoundCells(new Set());
              setStartCell(null);
              setSetIdx((s) => s + 1);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202C33] text-slate-200 font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" /> New Board
          </button>
        )}
      </div>

      <p className="text-[11px] text-slate-400 text-center">
        {startCell
          ? 'Now tap the LAST letter of the word!'
          : 'Tap the FIRST letter of a word, then tap its LAST letter.'}
      </p>

      <div className="grid grid-cols-10 gap-1 p-2 rounded-2xl bg-[#0B141A] border border-emerald-500/25">
        {puzzle.grid.map((row, r) =>
          row.map((ch, c) => {
            const key = `${r}-${c}`;
            const isStart = startCell?.[0] === r && startCell?.[1] === c;
            const isFound = foundCells.has(key);
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleCell(r, c)}
                className={`aspect-square rounded-md flex items-center justify-center text-xs sm:text-sm font-black transition-colors ${
                  isStart
                    ? 'bg-amber-400 text-slate-900'
                    : isFound
                      ? 'bg-emerald-500/35 text-emerald-200 border border-emerald-400/50'
                      : 'bg-[#182229] text-slate-200 hover:bg-[#202C33]'
                }`}
              >
                {ch}
              </button>
            );
          })
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 justify-center">
        {puzzle.placed.map((p) => {
          const ok = foundWords.includes(p.word);
          return (
            <span
              key={p.word}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                ok
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 line-through'
                  : 'bg-[#182229] text-slate-300 border-[#2A3942]'
              }`}
            >
              {p.word}
            </span>
          );
        })}
      </div>
    </div>
  );
};
