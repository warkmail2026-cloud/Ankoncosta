import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  RefreshCw,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DynamicGameDefinition, GameRoomState } from '../../types';
import { PlayMode } from './gameProps';
import { isGameSfxMuted, playGameSfx, setGameSfxMuted } from '../../utils/gameAudio';

interface DynamicHtmlGameRunnerProps {
  game: DynamicGameDefinition;
  mode: PlayMode;
  difficulty?: 'easy' | 'medium' | 'hard';
  roomState?: GameRoomState | null;
  currentUid: string;
  currentName: string;
  onFinish: (result: {
    outcome: 'win' | 'loss' | 'draw';
    score: number;
    scores?: Record<string, number>;
    summary?: string;
  }) => void;
  onScoreUpdate?: (score: number) => void;
}

export const DynamicHtmlGameRunner: React.FC<DynamicHtmlGameRunnerProps> = ({
  game,
  mode,
  difficulty = 'medium',
  roomState,
  currentUid,
  currentName,
  onFinish,
  onScoreUpdate,
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [currentScore, setCurrentScore] = useState(0);
  const [muted, setMuted] = useState(() => isGameSfxMuted());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [gameKey, setGameKey] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  // Prepare iframe srcDoc with SDK bridge injected safely
  const preparedSrcDoc = useMemo(() => {
    const rawHtml = game.html5Bundle || game.htmlContent || `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${game.name}</title>
  <style>
    body {
      margin: 0;
      padding: 20px;
      background: #0B141A;
      color: #E9EDEF;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 80vh;
      box-sizing: border-box;
    }
    .card {
      background: #182229;
      border: 1px solid #2A3942;
      border-radius: 16px;
      padding: 24px;
      max-width: 320px;
      width: 100%;
    }
    button {
      background: #25D366;
      color: #052E1E;
      border: none;
      border-radius: 12px;
      padding: 12px 24px;
      font-size: 16px;
      font-weight: bold;
      cursor: pointer;
      margin-top: 16px;
      width: 100%;
    }
    button:active { transform: scale(0.98); }
    .score { font-size: 32px; font-weight: 900; color: #10B981; margin: 12px 0; }
  </style>
</head>
<body>
  <div class="card">
    <div style="font-size: 48px;">${game.emoji || '🎮'}</div>
    <h2>${game.name}</h2>
    <p style="font-size: 13px; color: #8696A0;">${game.tagline || 'In-App Nexus Game'}</p>
    <div class="score" id="scoreDisplay">0</div>
    <button id="tapBtn">Tap to Score Points</button>
    <button id="finishBtn" style="background: #0284C7; color: #fff; margin-top: 8px;">Claim Victory</button>
  </div>
  <script>
    let score = 0;
    const scoreDisplay = document.getElementById('scoreDisplay');
    document.getElementById('tapBtn').addEventListener('click', () => {
      score += 10;
      scoreDisplay.textContent = score;
      if (window.NEXUS_GAME_SDK) {
        window.NEXUS_GAME_SDK.sendScore(score);
      }
    });
    document.getElementById('finishBtn').addEventListener('click', () => {
      if (window.NEXUS_GAME_SDK) {
        window.NEXUS_GAME_SDK.gameOver(score, 'win');
      }
    });
  </script>
</body>
</html>`;

    const bridgeCode = `
<script>
(function() {
  window.NEXUS_GAME_SDK = {
    player: {
      uid: ${JSON.stringify(currentUid)},
      name: ${JSON.stringify(currentName)}
    },
    mode: ${JSON.stringify(mode)},
    difficulty: ${JSON.stringify(difficulty)},
    roomCode: ${JSON.stringify(roomState?.code || '')},
    isMuted: ${muted},
    sendScore: function(score) {
      window.parent.postMessage({
        nexusGameEvent: true,
        type: 'NEXUS_SCORE_UPDATE',
        score: Math.max(0, Math.round(Number(score) || 0))
      }, '*');
    },
    gameOver: function(score, outcome) {
      window.parent.postMessage({
        nexusGameEvent: true,
        type: 'NEXUS_GAME_OVER',
        score: Math.max(0, Math.round(Number(score) || 0)),
        outcome: outcome === 'loss' || outcome === 'draw' ? outcome : 'win'
      }, '*');
    },
    sendMove: function(data) {
      window.parent.postMessage({
        nexusGameEvent: true,
        type: 'NEXUS_MOVE',
        data: data
      }, '*');
    }
  };
})();
</script>
`;

    // Inject bridgeCode right after <head> or at start
    if (rawHtml.includes('<head>')) {
      return rawHtml.replace('<head>', '<head>' + bridgeCode);
    }
    return bridgeCode + rawHtml;
  }, [game, currentUid, currentName, mode, difficulty, roomState?.code, muted]);

  // Listen for postMessage from the sandboxed iframe
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      // Validate event structure
      const data = e.data;
      if (!data || typeof data !== 'object' || !data.nexusGameEvent) return;

      if (data.type === 'NEXUS_SCORE_UPDATE') {
        const sc = Math.max(0, Math.round(Number(data.score) || 0));
        setCurrentScore(sc);
        onScoreUpdate?.(sc);
      } else if (data.type === 'NEXUS_GAME_OVER') {
        const sc = Math.max(0, Math.round(Number(data.score) || 0));
        const out = data.outcome === 'loss' || data.outcome === 'draw' ? data.outcome : 'win';
        setCurrentScore(sc);
        if (out === 'win') {
          playGameSfx('win');
        } else {
          playGameSfx('lose');
        }
        onFinish({
          outcome: out,
          score: sc,
          summary: `${game.name} finished! Score: ${sc}`,
        });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [game.name, onFinish, onScoreUpdate]);

  const handleRestart = () => {
    playGameSfx('click');
    setCurrentScore(0);
    setGameKey((k) => k + 1);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setGameSfxMuted(next);
    if (!next) playGameSfx('click');
    iframeRef.current?.contentWindow?.postMessage(
      { nexusGameCommand: true, command: 'SET_MUTE', muted: next },
      '*'
    );
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!isFullscreen) {
      if (containerRef.current.requestFullscreen) {
        containerRef.current.requestFullscreen().catch(() => {});
      }
      setIsFullscreen(true);
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      setIsFullscreen(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className={`w-full max-w-2xl mx-auto flex flex-col rounded-3xl bg-[#0B141A] border border-emerald-500/35 overflow-hidden shadow-2xl ${
        isFullscreen ? 'fixed inset-0 z-[1200] max-w-none rounded-none' : 'min-h-[520px] h-[78vh]'
      }`}
    >
      {/* Game HUD Bar */}
      <div className="px-4 py-2.5 bg-[#182229] border-b border-[#2A3942] flex items-center justify-between gap-3 shrink-0 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xl">{game.emoji || '🎮'}</span>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white truncate">{game.name}</h3>
            <span className="text-[10px] text-emerald-400 font-semibold uppercase tracking-wider">
              {mode === 'online' ? 'Multiplayer Match' : 'In-App Arcade'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="px-3 py-1 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center gap-1.5 text-xs font-mono font-bold text-emerald-300">
            <Trophy className="w-3.5 h-3.5 text-amber-400" />
            <span className="tabular-nums">{currentScore}</span>
          </div>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="p-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-slate-300 hover:text-white"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
          </button>

          <button
            type="button"
            onClick={handleRestart}
            aria-label="Restart Game"
            className="p-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-slate-300 hover:text-white"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            className="p-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-slate-300 hover:text-white"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Sandboxed Game Frame */}
      <div className="flex-1 w-full relative bg-[#070B14] overflow-hidden">
        <iframe
          key={gameKey}
          ref={iframeRef}
          srcDoc={preparedSrcDoc}
          title={game.name}
          sandbox="allow-scripts allow-modals"
          className="w-full h-full border-none select-none"
        />
      </div>
    </div>
  );
};
