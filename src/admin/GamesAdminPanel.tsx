import React, { useEffect, useId, useState } from 'react';
import JSZip from 'jszip';
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Crown,
  Edit2,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode,
  FileText,
  Filter,
  Flame,
  Gamepad2,
  GitBranch,
  Globe,
  Image as ImageIcon,
  Layers,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Sparkles,
  Star,
  Trash2,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { DEFAULT_GAMES_HUB_CONFIG, GAMES_CATALOG } from '../data/gamesCatalog';
import {
  deleteDynamicGame,
  deleteGameRoom,
  isRenderableGameAvatar,
  resetLeaderboardForGame,
  saveDynamicGame,
  saveGamesHubConfig,
  subscribeActiveGameRooms,
  subscribeDynamicGames,
  subscribeGamesHubConfig,
  subscribeGlobalGameLeaderboard,
  subscribeTournaments,
  updateDynamicGame,
  uploadGameAsset,
} from '../services/gamesMultiplayerService';
import {
  DynamicGameDefinition,
  GameCategory,
  GameDifficulty,
  GameId,
  GameRoomState,
  GameTournamentRecord,
  GamesHubConfig,
} from '../types';
import { DynamicHtmlGameRunner } from '../components/games/DynamicHtmlGameRunner';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import { EsportsAdminStudio } from './EsportsAdminStudio';
import { CommunityAdminModeration } from './CommunityAdminModeration';

interface GamesAdminPanelProps {
  adminUid: string;
  onNotify: (msg: string, isErr?: boolean) => void;
}

const TEMPLATE_METEOR_DODGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>Cosmic Meteor Dodger</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
    body {
      background: #0B141A;
      color: #E9EDEF;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100dvh;
      width: 100vw;
    }
    #gameCanvas {
      background: radial-gradient(circle at center, #101c24 0%, #060a0d 100%);
      border: 2px solid #00A884;
      border-radius: 16px;
      box-shadow: 0 0 30px rgba(0, 168, 132, 0.25);
      max-width: 95vw;
      max-height: 85vh;
      touch-action: none;
    }
    #hud {
      position: absolute;
      top: 14px;
      display: flex;
      gap: 20px;
      font-size: 14px;
      font-weight: bold;
      background: rgba(11, 20, 26, 0.85);
      padding: 6px 18px;
      border-radius: 999px;
      border: 1px solid #2A3942;
      backdrop-filter: blur(8px);
      z-index: 10;
    }
    .score-val { color: #00A884; }
    .lives-val { color: #F15C6D; }
    #overlay {
      position: absolute;
      inset: 0;
      background: rgba(11, 20, 26, 0.88);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      z-index: 20;
      gap: 14px;
      backdrop-filter: blur(6px);
    }
    #overlay h2 { font-size: 26px; font-weight: 800; color: #fff; }
    #overlay p { font-size: 14px; color: #8696A0; max-width: 280px; text-align: center; }
    #startBtn {
      background: #00A884;
      color: #052E1E;
      border: none;
      padding: 12px 28px;
      font-size: 15px;
      font-weight: bold;
      border-radius: 12px;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(0, 168, 132, 0.4);
      transition: transform 0.1s;
    }
    #startBtn:active { transform: scale(0.96); }
  </style>
</head>
<body>
  <div id="hud">
    <div>SCORE: <span id="scoreText" class="score-val">0</span></div>
    <div>LIVES: <span id="livesText" class="lives-val">3</span></div>
  </div>
  <canvas id="gameCanvas" width="480" height="640"></canvas>
  <div id="overlay">
    <h2 id="overlayTitle">COSMIC DODGER</h2>
    <p id="overlayDesc">Use Arrow keys, A/D or touch/drag to dodge incoming meteors and collect energy orbs!</p>
    <button id="startBtn">LAUNCH MISSION</button>
  </div>

  <script>
    const canvas = document.getElementById('gameCanvas');
    const ctx = canvas.getContext('2d');
    const scoreText = document.getElementById('scoreText');
    const livesText = document.getElementById('livesText');
    const overlay = document.getElementById('overlay');
    const overlayTitle = document.getElementById('overlayTitle');
    const overlayDesc = document.getElementById('overlayDesc');
    const startBtn = document.getElementById('startBtn');

    let state = 'idle'; // idle | playing | over
    let score = 0;
    let lives = 3;
    let meteors = [];
    let orbs = [];
    let particles = [];
    let spawnTimer = 0;
    let orbTimer = 0;
    let speedMult = 1.0;

    const ship = {
      x: canvas.width / 2,
      y: canvas.height - 70,
      w: 36,
      h: 36,
      targetX: canvas.width / 2,
      vx: 0
    };

    const keys = {};
    window.addEventListener('keydown', e => { keys[e.key] = true; });
    window.addEventListener('keyup', e => { keys[e.key] = false; });

    function handleTouch(e) {
      if (state !== 'playing') return;
      const rect = canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const scaleX = canvas.width / rect.width;
      ship.targetX = (clientX - rect.left) * scaleX;
    }
    canvas.addEventListener('mousemove', e => { if (e.buttons === 1) handleTouch(e); });
    canvas.addEventListener('touchmove', handleTouch, { passive: false });
    canvas.addEventListener('touchstart', handleTouch, { passive: false });

    function startGame() {
      state = 'playing';
      score = 0;
      lives = 3;
      meteors = [];
      orbs = [];
      particles = [];
      speedMult = 1.0;
      ship.x = canvas.width / 2;
      ship.targetX = canvas.width / 2;
      scoreText.textContent = '0';
      livesText.textContent = '3';
      overlay.style.display = 'none';
      if (window.NEXUS_GAME_SDK) window.NEXUS_GAME_SDK.sendScore(0);
    }

    startBtn.addEventListener('click', startGame);

    function createExplosion(x, y, color) {
      for (let i = 0; i < 16; i++) {
        particles.push({
          x, y,
          vx: (Math.random() - 0.5) * 7,
          vy: (Math.random() - 0.5) * 7,
          size: Math.random() * 4 + 2,
          life: 25,
          color
        });
      }
    }

    function update() {
      if (state !== 'playing') return;

      // Ship movement
      if (keys['ArrowLeft'] || keys['a'] || keys['A']) ship.targetX -= 8;
      if (keys['ArrowRight'] || keys['d'] || keys['D']) ship.targetX += 8;
      ship.targetX = Math.max(ship.w / 2, Math.min(canvas.width - ship.w / 2, ship.targetX));
      ship.x += (ship.targetX - ship.x) * 0.22;

      spawnTimer++;
      if (spawnTimer > Math.max(16, 45 - Math.floor(score / 500))) {
        spawnTimer = 0;
        meteors.push({
          x: Math.random() * (canvas.width - 40) + 20,
          y: -30,
          radius: Math.random() * 14 + 12,
          vy: (Math.random() * 2.5 + 3.2) * speedMult,
          rot: 0,
          rotSpeed: (Math.random() - 0.5) * 0.1
        });
      }

      orbTimer++;
      if (orbTimer > 90) {
        orbTimer = 0;
        orbs.push({
          x: Math.random() * (canvas.width - 40) + 20,
          y: -20,
          radius: 11,
          vy: 2.4 * speedMult
        });
      }

      speedMult = 1.0 + Math.min(1.8, score / 4000);

      // Meteors
      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.y += m.vy;
        m.rot += m.rotSpeed;

        const dx = m.x - ship.x;
        const dy = m.y - ship.y;
        const dist = Math.hypot(dx, dy);
        if (dist < m.radius + ship.w / 2 - 4) {
          createExplosion(m.x, m.y, '#F15C6D');
          meteors.splice(i, 1);
          lives--;
          livesText.textContent = lives;
          if (lives <= 0) {
            endGame();
            return;
          }
          continue;
        }

        if (m.y > canvas.height + 40) {
          meteors.splice(i, 1);
          score += 25;
          scoreText.textContent = score;
          if (window.NEXUS_GAME_SDK) window.NEXUS_GAME_SDK.sendScore(score);
        }
      }

      // Orbs
      for (let i = orbs.length - 1; i >= 0; i--) {
        const o = orbs[i];
        o.y += o.vy;
        const dx = o.x - ship.x;
        const dy = o.y - ship.y;
        if (Math.hypot(dx, dy) < o.radius + ship.w / 2) {
          createExplosion(o.x, o.y, '#00A884');
          orbs.splice(i, 1);
          score += 100;
          scoreText.textContent = score;
          if (window.NEXUS_GAME_SDK) window.NEXUS_GAME_SDK.sendScore(score);
          continue;
        }
        if (o.y > canvas.height + 30) orbs.splice(i, 1);
      }

      // Particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life--;
        if (p.life <= 0) particles.splice(i, 1);
      }
    }

    function endGame() {
      state = 'over';
      overlayTitle.textContent = 'MISSION DEFEAT';
      overlayDesc.textContent = 'Final Score: ' + score + ' points. Great effort!';
      startBtn.textContent = 'PLAY AGAIN';
      overlay.style.display = 'flex';
      if (window.NEXUS_GAME_SDK) {
        window.NEXUS_GAME_SDK.gameOver({ outcome: score >= 500 ? 'win' : 'loss', score });
      }
    }

    function draw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Starfield dots
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      for (let i = 0; i < 35; i++) {
        const sx = (i * 97 + spawnTimer * 0.6) % canvas.width;
        const sy = (i * 137 + spawnTimer * 1.8) % canvas.height;
        ctx.fillRect(sx, sy, 1.8, 1.8);
      }

      // Ship thruster
      if (state === 'playing') {
        ctx.save();
        ctx.translate(ship.x, ship.y + 18);
        ctx.fillStyle = '#FFA000';
        ctx.beginPath();
        ctx.moveTo(-6, 0);
        ctx.lineTo(6, 0);
        ctx.lineTo(0, 10 + Math.random() * 8);
        ctx.fill();
        ctx.restore();
      }

      // Ship body
      ctx.save();
      ctx.translate(ship.x, ship.y);
      ctx.fillStyle = '#00A884';
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(16, 16);
      ctx.lineTo(0, 10);
      ctx.lineTo(-16, 16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#53BDEB';
      ctx.beginPath();
      ctx.arc(0, -2, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Meteors
      meteors.forEach(m => {
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.rotate(m.rot);
        ctx.fillStyle = '#8696A0';
        ctx.beginPath();
        ctx.arc(0, 0, m.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#F15C6D';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      });

      // Energy orbs
      orbs.forEach(o => {
        ctx.save();
        ctx.translate(o.x, o.y);
        ctx.fillStyle = '#00E676';
        ctx.shadowColor = '#00E676';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(0, 0, o.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // Particles
      particles.forEach(p => {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (p.life / 25), 0, Math.PI * 2);
        ctx.fill();
      });

      requestAnimationFrame(() => {
        update();
        draw();
      });
    }

    draw();
  </script>
</body>
</html>`;

export const GamesAdminPanel: React.FC<GamesAdminPanelProps> = ({ adminUid, onNotify }) => {
  const [activeTab, setActiveTab] = useState<
    'dynamic' | 'catalog' | 'tournaments' | 'community' | 'rooms'
  >('dynamic');

  // Dynamic games
  const [dynamicGames, setDynamicGames] = useState<DynamicGameDefinition[]>([]);
  const [dynSearch, setDynSearch] = useState('');
  const [dynCategoryFilter, setDynCategoryFilter] = useState('all');
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingGame, setEditingGame] = useState<Partial<DynamicGameDefinition> | null>(null);
  const [previewGame, setPreviewGame] = useState<DynamicGameDefinition | null>(null);
  const [savingDynGame, setSavingDynGame] = useState(false);
  const [deleteConfirmGame, setDeleteConfirmGame] = useState<DynamicGameDefinition | null>(null);
  const [deletingDynGame, setDeletingDynGame] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);

  // Catalog config
  const [config, setConfig] = useState<GamesHubConfig>(DEFAULT_GAMES_HUB_CONFIG);
  const [saving, setSaving] = useState(false);
  const [rooms, setRooms] = useState<GameRoomState[]>([]);
  const [tournaments, setTournaments] = useState<GameTournamentRecord[]>([]);
  const [lbTarget, setLbTarget] = useState<GameId | 'overall'>('overall');
  const [lbRows, setLbRows] = useState<
    Array<{ uid: string; name: string; points: number; wins: number; avatar?: string }>
  >([]);
  const [failedLbAvatars, setFailedLbAvatars] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const u1 = subscribeGamesHubConfig(setConfig);
    const u2 = subscribeActiveGameRooms(setRooms);
    const u3 = subscribeTournaments(setTournaments, true);
    const u4 = subscribeDynamicGames(setDynamicGames, true);
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, []);

  useEffect(() => {
    return subscribeGlobalGameLeaderboard(lbTarget, setLbRows);
  }, [lbTarget]);

  const handleSaveCatalog = async () => {
    setSaving(true);
    try {
      await saveGamesHubConfig(config, adminUid);
      onNotify('Games Hub configuration saved & published live.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save games config.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleOpenAddModal = () => {
    setEditingGame({
      name: '',
      id: '',
      category: 'arcade',
      description: 'Fast-paced arcade challenge with high score tracking.',
      rules: 'Use Touch, Mouse, or Arrow Keys to navigate. Dodge obstacles, collect points, and compete for the top of the leaderboard!',
      logoUrl: '',
      bannerUrl: '',
      iconEmoji: '🚀',
      badge: 'NEW',
      bannerBg: 'from-emerald-600 to-teal-800',
      kind: 'html5',
      templateKind: 'meteor_dodge',
      html5Bundle: '',
      pointsPerWin: 25,
      maxScore: 50000,
      published: true,
      featured: false,
      displayOrder: dynamicGames.length + 1,
    });
    setIsEditorOpen(true);
  };

  const handleOpenEditModal = (game: DynamicGameDefinition) => {
    setEditingGame({
      ...game,
      category: game.category || 'arcade',
      description: game.description || game.tagline || '',
      rules: game.rules || 'Use Touch, Mouse, or Arrow Keys to play. Compete for the best score!',
      logoUrl: game.logoUrl || '',
      bannerUrl: game.bannerUrl || '',
      iconEmoji: game.iconEmoji || game.emoji || '🎮',
      templateKind: game.templateKind || 'meteor_dodge',
      html5Bundle: game.html5Bundle || game.htmlContent || '',
      pointsPerWin: game.pointsPerWin || 25,
      maxScore: game.maxScore || 50000,
      published: game.published !== false && game.status !== 'disabled',
      featured: Boolean(game.featured),
      displayOrder: typeof game.displayOrder === 'number' ? game.displayOrder : 1,
    });
    setIsEditorOpen(true);
  };

  const handleSaveDynamicGame = async () => {
    if (!editingGame || !editingGame.name?.trim()) {
      onNotify('Game name is required.', true);
      return;
    }
    const duplicate = dynamicGames.find(
      (g) => g.name.trim().toLowerCase() === editingGame.name!.trim().toLowerCase() && g.id !== editingGame.id
    );
    if (duplicate) {
      onNotify(`A game with the name "${editingGame.name}" already exists. Please choose a unique name to prevent duplicates.`, true);
      return;
    }
    setSavingDynGame(true);
    try {
      const isNew = !editingGame.id || !dynamicGames.some((g) => g.id === editingGame.id);
      const isPub = editingGame.published !== false;
      const payload: Partial<DynamicGameDefinition> & { name: string } = {
        name: editingGame.name.trim(),
        category: (editingGame.category || 'arcade').trim().toLowerCase(),
        description: editingGame.description?.trim() || '',
        rules: editingGame.rules?.trim() || '',
        logoUrl: editingGame.logoUrl || '',
        bannerUrl: editingGame.bannerUrl || '',
        iconEmoji: editingGame.iconEmoji || editingGame.emoji || '🎮',
        badge: editingGame.badge || (editingGame.featured ? 'FEATURED' : 'NEW'),
        bannerBg: editingGame.bannerBg || 'from-emerald-600 to-teal-800',
        kind: 'html5',
        templateKind: editingGame.templateKind || 'meteor_dodge',
        html5Bundle: editingGame.html5Bundle?.trim() || '',
        pointsPerWin: Math.max(5, Math.min(200, Number(editingGame.pointsPerWin) || 25)),
        maxScore: Math.max(100, Math.min(1000000, Number(editingGame.maxScore) || 50000)),
        published: isPub,
        status: isPub ? 'published' : 'disabled',
        featured: Boolean(editingGame.featured),
        displayOrder: Number(editingGame.displayOrder) || 1,
      };

      if (!isNew && editingGame.id) {
        await updateDynamicGame(editingGame.id, payload);
        onNotify(`Game "${payload.name}" updated successfully.`);
      } else {
        if (editingGame.id?.trim()) {
          payload.id = editingGame.id.trim();
        }
        await saveDynamicGame(payload);
        onNotify(`New game "${payload.name}" added & published live!`);
      }
      setIsEditorOpen(false);
      setEditingGame(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save dynamic game.', true);
    } finally {
      setSavingDynGame(false);
    }
  };

  const handleTogglePublish = async (game: DynamicGameDefinition) => {
    const nextActive = !(game.published !== false && game.status !== 'disabled');
    try {
      await updateDynamicGame(game.id, {
        published: nextActive,
        status: nextActive ? 'published' : 'disabled',
      });
      onNotify(`Game "${game.name}" is now ${nextActive ? 'Active' : 'Disabled'}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to toggle status.', true);
    }
  };

  const handleToggleFeatured = async (game: DynamicGameDefinition) => {
    const nextFeatured = !game.featured;
    try {
      await updateDynamicGame(game.id, { featured: nextFeatured });
      onNotify(`Game "${game.name}" ${nextFeatured ? 'featured on homepage' : 'unfeatured'}.`);
    } catch (err) {
      onNotify('Failed to update featured status.', true);
    }
  };

  const handleShiftOrder = async (game: DynamicGameDefinition, delta: number) => {
    const cur = typeof game.displayOrder === 'number' ? game.displayOrder : 1;
    const nextOrder = Math.max(1, cur + delta);
    try {
      await updateDynamicGame(game.id, { displayOrder: nextOrder });
      onNotify(`Updated display order of "${game.name}" to #${nextOrder}.`);
    } catch (err) {
      onNotify('Failed to update order.', true);
    }
  };

  const handleDeleteGame = (game: DynamicGameDefinition) => {
    setDeleteConfirmGame(game);
  };

  const confirmDeleteGame = async () => {
    if (!deleteConfirmGame || deletingDynGame) return;
    setDeletingDynGame(true);
    try {
      await deleteDynamicGame(deleteConfirmGame.id);
      onNotify(`Game "${deleteConfirmGame.name}" deleted.`);
      setDeleteConfirmGame(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete game.', true);
    } finally {
      setDeletingDynGame(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const url = await uploadGameAsset(editingGame?.id || 'new_game', file, 'logo');
      setEditingGame((prev) => (prev ? { ...prev, logoUrl: url } : null));
      onNotify('Game logo uploaded successfully.');
    } catch (err) {
      onNotify('Failed to upload logo image.', true);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBanner(true);
    try {
      const url = await uploadGameAsset(editingGame?.id || 'new_game', file, 'banner');
      setEditingGame((prev) => (prev ? { ...prev, bannerUrl: url } : null));
      onNotify('Game banner uploaded successfully.');
    } catch (err) {
      onNotify('Failed to upload banner image.', true);
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.name.endsWith('.zip')) {
      try {
        setUploadingLogo(true);
        const zip = new JSZip();
        const zipContent = await zip.loadAsync(file);

        let htmlFileKey = '';
        let htmlContent = '';

        for (const [key, zipEntry] of Object.entries(zipContent.files)) {
          if (!zipEntry.dir && (key.endsWith('.html') || key.endsWith('.htm'))) {
            if (!htmlFileKey || key.toLowerCase().includes('index.html')) {
              htmlFileKey = key;
              htmlContent = await zipEntry.async('text');
            }
          }
        }

        if (!htmlContent) {
          onNotify('No valid .html game file found inside the uploaded ZIP archive.', true);
          return;
        }

        const gameTitle = file.name.replace(/\.zip$/i, '').replace(/[-_]/g, ' ');
        setEditingGame((prev) => ({
          ...(prev || {}),
          name: prev?.name || gameTitle,
          html5Bundle: htmlContent,
          htmlContent: htmlContent,
          templateKind: 'custom_html5',
        }));
        onNotify(`Successfully extracted HTML5 game from ${file.name} (${htmlFileKey})!`);
      } catch (err) {
        onNotify(`Failed to parse ZIP archive: ${err instanceof Error ? err.message : 'Unknown error'}`, true);
      } finally {
        setUploadingLogo(false);
      }
    } else {
      const reader = new FileReader();
      reader.onload = (event) => {
        const content = event.target?.result;
        if (typeof content === 'string') {
          setEditingGame((prev) => ({
            ...(prev || {}),
            html5Bundle: content,
            htmlContent: content,
            name: prev?.name || file.name.replace(/\.[^/.]+$/, ''),
            templateKind: 'custom_html5',
          }));
          onNotify(`Loaded ${file.name} (${content.length} bytes).`);
        }
      };
      reader.readAsText(file);
    }
  };

  return (
    <div className="space-y-6 text-slate-100">
      {/* Top Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-2xl bg-[#182229] border border-[#2A3942]">
        <button
          type="button"
          onClick={() => setActiveTab('dynamic')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
            activeTab === 'dynamic'
              ? 'bg-emerald-500 text-[#052E1E] shadow-lg shadow-emerald-500/20'
              : 'text-slate-300 hover:text-white hover:bg-[#202C33]'
          }`}
        >
          <Code2 className="w-4 h-4" />
          <span>Dynamic Game Studio</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-[#052E1E]/20 text-current font-extrabold">
            {dynamicGames.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('catalog')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
            activeTab === 'catalog'
              ? 'bg-emerald-500 text-[#052E1E] shadow-lg shadow-emerald-500/20'
              : 'text-slate-300 hover:text-white hover:bg-[#202C33]'
          }`}
        >
          <Gamepad2 className="w-4 h-4" />
          <span>Built-in Games (22)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('tournaments')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
            activeTab === 'tournaments'
              ? 'bg-emerald-500 text-[#052E1E] shadow-lg shadow-emerald-500/20'
              : 'text-slate-300 hover:text-white hover:bg-[#202C33]'
          }`}
        >
          <Trophy className="w-4 h-4" />
          <span>Esports Studio</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-800 text-slate-200">
            {tournaments.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('community')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
            activeTab === 'community'
              ? 'bg-emerald-500 text-[#052E1E] shadow-lg shadow-emerald-500/20'
              : 'text-slate-300 hover:text-white hover:bg-[#202C33]'
          }`}
        >
          <Flame className="w-4 h-4" />
          <span>Community &amp; Moderation</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('rooms')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
            activeTab === 'rooms'
              ? 'bg-emerald-500 text-[#052E1E] shadow-lg shadow-emerald-500/20'
              : 'text-slate-300 hover:text-white hover:bg-[#202C33]'
          }`}
        >
          <Globe className="w-4 h-4" />
          <span>Rooms &amp; Leaderboards</span>
        </button>
      </div>

      {/* TAB 1: DYNAMIC GAME STUDIO */}
      {activeTab === 'dynamic' && (
        <div className="space-y-6">
          {/* Header Action Banner */}
          <div className="p-5 rounded-2xl bg-[#182229] border border-[#2A3942] flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-bold text-white">
                  Dynamic Game Management Studio
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  {dynamicGames.length} Total
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-sky-500/20 text-sky-300 border border-sky-500/30">
                  {dynamicGames.filter((g) => g.published !== false && g.status !== 'disabled').length} Active
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1 max-w-2xl">
                Add, manage, and feature custom games anytime with zero code. Games update immediately across all user devices in real-time via Firebase Firestore.
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-[#052E1E] text-xs font-black shadow-lg shadow-emerald-500/25 transition-all active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[3]" /> Add New Game
            </button>
          </div>

          {/* Search & Category Filter Bar */}
          <div className="p-3.5 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search dynamic games by title, category, or rules..."
                  value={dynSearch}
                  onChange={(e) => setDynSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
              {dynSearch && (
                <button
                  type="button"
                  onClick={() => setDynSearch('')}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Clear search
                </button>
              )}
            </div>

            {/* Category pills */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/5">
              <span className="text-[10px] text-slate-400 uppercase font-bold mr-1 flex items-center gap-1">
                <Filter className="w-3 h-3" /> Category:
              </span>
              {[
                'all',
                'arcade',
                'puzzle',
                'action',
                'sports',
                'board',
                'card',
                'strategy',
                'adventure',
                'racing',
              ].map((cat) => {
                const count =
                  cat === 'all'
                    ? dynamicGames.length
                    : dynamicGames.filter(
                        (g) => (g.category || 'arcade').toLowerCase() === cat
                      ).length;
                const isSelected = dynCategoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setDynCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize transition-all ${
                      isSelected
                        ? 'bg-emerald-500 text-[#052E1E] font-bold shadow-sm'
                        : 'bg-[#202C33] text-slate-300 hover:text-white hover:bg-[#2A3942]'
                    }`}
                  >
                    {cat} <span className="opacity-70 text-[9px]">({count})</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dynamic Games Grid */}
          {(() => {
            const q = dynSearch.trim().toLowerCase();
            const filtered = dynamicGames
              .filter((g) => {
                if (dynCategoryFilter !== 'all' && (g.category || 'arcade').toLowerCase() !== dynCategoryFilter) {
                  return false;
                }
                if (!q) return true;
                return (
                  g.name.toLowerCase().includes(q) ||
                  (g.description || '').toLowerCase().includes(q) ||
                  (g.rules || '').toLowerCase().includes(q) ||
                  (g.category || '').toLowerCase().includes(q)
                );
              })
              .sort((a, b) => {
                const oA = typeof a.displayOrder === 'number' ? a.displayOrder : 999;
                const oB = typeof b.displayOrder === 'number' ? b.displayOrder : 999;
                if (oA !== oB) return oA - oB;
                return (b.createdAtMs || 0) - (a.createdAtMs || 0);
              });

            if (filtered.length === 0) {
              return (
                <div className="p-10 rounded-2xl bg-[#182229] border border-[#2A3942] text-center space-y-3">
                  <Gamepad2 className="w-10 h-10 text-slate-500 mx-auto" />
                  <p className="text-sm font-bold text-white">No games found</p>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    {dynSearch || dynCategoryFilter !== 'all'
                      ? 'Try adjusting your search query or category filter.'
                      : 'No custom games added yet. Click "+ Add New Game" above to launch your first game!'}
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenAddModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 text-[#052E1E] text-xs font-bold"
                  >
                    <Plus className="w-4 h-4" /> Add New Game Now
                  </button>
                </div>
              );
            }

            return (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filtered.map((game) => {
                  const isActive = game.published !== false && game.status !== 'disabled';
                  const isFeatured = Boolean(game.featured);
                  return (
                    <div
                      key={game.id}
                      className="rounded-2xl bg-[#182229] border border-[#2A3942] hover:border-emerald-500/50 transition-all flex flex-col justify-between overflow-hidden shadow-lg group"
                    >
                      {/* Banner Image or Top Accent */}
                      <div className="relative h-28 bg-[#0B141A] overflow-hidden border-b border-white/5">
                        {game.bannerUrl ? (
                          <img
                            src={game.bannerUrl}
                            alt={`${game.name} banner`}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div
                            className={`w-full h-full bg-gradient-to-r ${game.bannerBg || 'from-emerald-800 via-teal-900 to-slate-900'} flex items-center justify-center opacity-85`}
                          >
                            <span className="text-4xl opacity-30 select-none">
                              {game.iconEmoji || game.emoji || '🎮'}
                            </span>
                          </div>
                        )}

                        {/* Top Badges */}
                        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider backdrop-blur-md shadow-sm ${
                                isActive
                                  ? 'bg-emerald-500/90 text-[#052E1E]'
                                  : 'bg-rose-500/90 text-white'
                              }`}
                            >
                              {isActive ? 'Active' : 'Inactive'}
                            </span>
                            {isFeatured && (
                              <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-amber-400 text-slate-950 shadow-sm">
                                <Star className="w-3 h-3 fill-current" /> Featured
                              </span>
                            )}
                          </div>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-black/60 text-slate-300 backdrop-blur-md border border-white/10">
                            #{game.displayOrder || 1}
                          </span>
                        </div>
                      </div>

                      {/* Card Content */}
                      <div className="p-4 space-y-3 flex-1">
                        <div className="flex items-start gap-3">
                          {/* Logo or Emoji */}
                          <div className="w-12 h-12 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-center shrink-0 overflow-hidden shadow-inner">
                            {game.logoUrl ? (
                              <img
                                src={game.logoUrl}
                                alt={`${game.name} logo`}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-2xl">
                                {game.iconEmoji || game.emoji || '🎮'}
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <h4 className="font-bold text-white text-sm truncate group-hover:text-emerald-300 transition-colors">
                              {game.name}
                            </h4>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                                {game.category}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                • {game.templateKind ? game.templateKind.replace(/_/g, ' ') : 'arcade'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">
                          {game.description || 'Dynamic game module for Nexus community.'}
                        </p>

                        {/* Rules snippet */}
                        {game.rules && (
                          <div className="p-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942]/80 text-[11px] text-slate-300 space-y-1">
                            <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1">
                              <FileText className="w-3 h-3" /> Game Rules:
                            </span>
                            <p className="line-clamp-2 text-slate-400">{game.rules}</p>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400 bg-[#0B141A] p-2 rounded-xl border border-[#2A3942]/60">
                          <div>
                            Points: <span className="text-emerald-400 font-bold">+{game.pointsPerWin || 25}</span>
                          </div>
                          <div>
                            Order: <span className="text-white font-bold">#{game.displayOrder || 1}</span>
                          </div>
                        </div>
                      </div>

                      {/* Action Bar */}
                      <div className="p-3 bg-[#111B21] border-t border-[#2A3942] flex items-center justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewGame(game)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-bold border border-emerald-500/30 transition-all cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" /> Play / Test
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleFeatured(game)}
                          className={`p-2 rounded-lg transition-all cursor-pointer ${
                            isFeatured
                              ? 'bg-amber-400 text-slate-950 font-bold'
                              : 'bg-[#202C33] text-slate-400 hover:text-amber-300 hover:bg-[#2A3942]'
                          }`}
                          title={isFeatured ? 'Remove from Homepage Featured' : 'Feature on Homepage'}
                        >
                          <Star className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleTogglePublish(game)}
                          className={`p-2 rounded-lg transition-all cursor-pointer ${
                            isActive
                              ? 'bg-[#202C33] text-emerald-400 hover:bg-[#2A3942]'
                              : 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 border border-rose-500/40'
                          }`}
                          title={isActive ? 'Disable Game (Hide from Users)' : 'Enable Game (Show to Users)'}
                        >
                          {isActive ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>

                        <div className="flex items-center bg-[#202C33] rounded-lg p-0.5 border border-[#2A3942]">
                          <button
                            type="button"
                            onClick={() => handleShiftOrder(game, -1)}
                            className="p-1 text-slate-400 hover:text-white"
                            title="Move Up in Order"
                          >
                            <ChevronUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleShiftOrder(game, 1)}
                            className="p-1 text-slate-400 hover:text-white"
                            title="Move Down in Order"
                          >
                            <ChevronDown className="w-3 h-3" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(game)}
                          className="p-2 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-slate-300 hover:text-white transition-all cursor-pointer"
                          title="Edit Game Details"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteGame(game)}
                          className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 text-rose-400 transition-all cursor-pointer"
                          title="Delete Game"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {/* TAB 2: BUILT-IN 22 GAMES CATALOG */}
      {activeTab === 'catalog' && (
        <div className="space-y-6">
          <div className="p-5 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Gamepad2 className="w-5 h-5 text-emerald-400" /> Nexus Games Hub Controls (22 Built-in Titles)
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Configure global permissions, matchmaking, and per-game switches.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveCatalog()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#052E1E] text-xs font-bold disabled:opacity-50"
              >
                <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Games Config'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              {[
                { key: 'hubEnabled' as const, label: 'Games Hub Master Switch' },
                { key: 'allowOnlineMultiplayer' as const, label: 'Online Multiplayer Rooms' },
                { key: 'allowTournaments' as const, label: 'Tournaments Tab' },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] cursor-pointer"
                >
                  <span className="font-semibold text-slate-200">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={config[item.key]}
                    onChange={(e) => setConfig((prev) => ({ ...prev, [item.key]: e.target.checked }))}
                    className="w-4 h-4 accent-emerald-500"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-3">
            <h4 className="text-sm font-bold text-white">Per-Game Settings (22 Titles)</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {GAMES_CATALOG.map((meta) => {
                const g = config.games[meta.id] || DEFAULT_GAMES_HUB_CONFIG.games[meta.id];
                return (
                  <div
                    key={meta.id}
                    className="p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] flex flex-col gap-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-lg">{meta.emoji}</span>
                        <span className="font-bold text-white truncate">{meta.name}</span>
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-emerald-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={g.enabled}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              games: { ...prev.games, [meta.id]: { ...g, enabled: e.target.checked } },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Enabled
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={g.multiplayerEnabled}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              games: {
                                ...prev.games,
                                [meta.id]: { ...g, multiplayerEnabled: e.target.checked },
                              },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Multiplayer
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={g.featured}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              games: { ...prev.games, [meta.id]: { ...g, featured: e.target.checked } },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Featured
                      </label>
                      <label className="inline-flex items-center gap-1">
                        Default Diff:
                        <select
                          value={g.defaultDifficulty}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              games: {
                                ...prev.games,
                                [meta.id]: {
                                  ...g,
                                  defaultDifficulty: e.target.value as GameDifficulty,
                                },
                              },
                            }))
                          }
                          className="bg-[#182229] border border-[#2A3942] rounded px-1.5 py-0.5 text-slate-200"
                        >
                          <option value="easy">Easy</option>
                          <option value="medium">Medium</option>
                          <option value="hard">Hard</option>
                        </select>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ESPORTS STUDIO */}
      {activeTab === 'tournaments' && (
        <EsportsAdminStudio
          adminUid={adminUid}
          tournaments={tournaments}
          dynamicGames={dynamicGames}
          onNotify={onNotify}
        />
      )}

      {/* TAB 4: COMMUNITY & MODERATION */}
      {activeTab === 'community' && (
        <CommunityAdminModeration adminUid={adminUid} onNotify={onNotify} />
      )}

      {/* TAB 4: ROOMS & LEADERBOARDS */}
      {activeTab === 'rooms' && (
        <div className="space-y-6">
          <div className="p-5 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-3">
            <h4 className="text-sm font-bold text-white">Live Multiplayer Rooms ({rooms.length})</h4>
            {rooms.length === 0 ? (
              <p className="text-xs text-slate-400">No active rooms in session right now.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {rooms.map((r) => (
                  <div
                    key={r.roomId}
                    className="p-3.5 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-bold text-white">
                        Room {r.code} • {r.gameId}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Status: <span className="text-emerald-400 uppercase font-bold">{r.status}</span> •
                        Players: {Object.keys(r.players).length}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void deleteGameRoom(r.roomId, r.code)
                          .then(() => onNotify(`Terminated room ${r.code}`))
                          .catch((err) =>
                            onNotify(err instanceof Error ? err.message : 'Delete failed.', true)
                          )
                      }
                      className="px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 font-bold text-[11px]"
                    >
                      Close Room
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-5 rounded-2xl bg-[#182229] border border-[#2A3942] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Crown className="w-4 h-4 text-amber-400" /> Live Authoritative Leaderboard
              </h4>
              <select
                value={lbTarget}
                onChange={(e) => setLbTarget(e.target.value as GameId | 'overall')}
                className="px-3 py-1.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white"
              >
                <option value="overall">Overall Global Points</option>
                {GAMES_CATALOG.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              {lbRows.map((row, idx) => (
                <div
                  key={row.uid}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-slate-400 w-5">#{idx + 1}</span>
                    {row.avatar && isRenderableGameAvatar(row.avatar) && !failedLbAvatars[row.avatar] ? (
                      <img
                        src={row.avatar}
                        alt={row.name}
                        onError={() =>
                          setFailedLbAvatars((prev) =>
                            row.avatar && !prev[row.avatar] ? { ...prev, [row.avatar]: true } : prev
                          )
                        }
                        className="w-7 h-7 rounded-full object-cover border border-emerald-500/30"
                      />
                    ) : (
                      <div className="w-7 h-7 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-[11px]">
                        {row.name.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <span className="font-bold text-white">{row.name}</span>
                      <span className="text-[11px] text-slate-400 ml-2">({row.wins} wins)</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-emerald-400">{row.points} pts</span>
                    <button
                      type="button"
                      onClick={() =>
                        void resetLeaderboardForGame(lbTarget, row.uid)
                          .then(() => onNotify(`Removed ${row.name} entry`))
                          .catch((err) =>
                            onNotify(err instanceof Error ? err.message : 'Remove failed.', true)
                          )
                      }
                      className="text-rose-400 hover:underline text-[11px]"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT DYNAMIC GAME */}
      {isEditorOpen && editingGame && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md overflow-y-auto">
          <div className="relative w-full max-w-4xl max-h-[92dvh] flex flex-col rounded-2xl bg-[#182229] border border-[#2A3942] shadow-2xl overflow-hidden my-auto">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-5 border-b border-[#2A3942] bg-[#111B21]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-white text-base">
                    {editingGame.id && dynamicGames.some((g) => g.id === editingGame.id)
                      ? `Edit Game: ${editingGame.name}`
                      : 'Add New Game'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Live game governance — changes synchronize to Firestore and all users immediately.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEditorOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-[#202C33] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* SECTION 1: CORE INFORMATION */}
              <div className="p-4 rounded-xl bg-[#0B141A] border border-[#2A3942] space-y-4">
                <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs uppercase tracking-wider">
                  <Gamepad2 className="w-4 h-4" /> 1. Game Information & Visibility
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Game Name <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Cosmic Meteor Dodger"
                      value={editingGame.name || ''}
                      onChange={(e) => setEditingGame((p) => ({ ...p, name: e.target.value }))}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white focus:outline-none focus:border-emerald-500 font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Game Category <span className="text-rose-400">*</span>
                    </label>
                    <select
                      value={editingGame.category || 'arcade'}
                      onChange={(e) =>
                        setEditingGame((p) => ({ ...p, category: e.target.value }))
                      }
                      className="w-full px-3 py-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white capitalize font-semibold focus:outline-none focus:border-emerald-500"
                    >
                      <option value="arcade">Arcade</option>
                      <option value="puzzle">Puzzle</option>
                      <option value="action">Action</option>
                      <option value="sports">Sports</option>
                      <option value="board">Board</option>
                      <option value="card">Card</option>
                      <option value="strategy">Strategy</option>
                      <option value="adventure">Adventure</option>
                      <option value="racing">Racing</option>
                      <option value="classic">Classic</option>
                    </select>
                  </div>
                </div>

                {/* Status, Featured & Display Order */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-white/5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Game Status
                    </label>
                    <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#182229] border border-[#2A3942]">
                      <button
                        type="button"
                        onClick={() => setEditingGame((p) => ({ ...p, published: true, status: 'published' }))}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          editingGame.published !== false && editingGame.status !== 'disabled'
                            ? 'bg-emerald-500 text-[#052E1E] shadow-sm'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Active
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingGame((p) => ({ ...p, published: false, status: 'disabled' }))}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          editingGame.published === false || editingGame.status === 'disabled'
                            ? 'bg-rose-500 text-white shadow-sm'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Inactive
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Featured on Homepage
                    </label>
                    <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#182229] border border-[#2A3942]">
                      <button
                        type="button"
                        onClick={() => setEditingGame((p) => ({ ...p, featured: true }))}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          editingGame.featured
                            ? 'bg-amber-400 text-slate-950 shadow-sm'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Yes (Featured)
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingGame((p) => ({ ...p, featured: false }))}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          !editingGame.featured
                            ? 'bg-[#202C33] text-slate-200'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        No
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Display Order (Sort)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={999}
                      value={editingGame.displayOrder ?? 1}
                      onChange={(e) =>
                        setEditingGame((p) => ({ ...p, displayOrder: Math.max(1, Number(e.target.value)) }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-white font-bold"
                    />
                  </div>
                </div>
              </div>

              {/* SECTION 2: LOGO & BANNER MEDIA UPLOADS */}
              <div className="p-4 rounded-xl bg-[#0B141A] border border-[#2A3942] space-y-4">
                <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs uppercase tracking-wider">
                  <ImageIcon className="w-4 h-4" /> 2. Game Logo & Banner Upload
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Logo Upload Box */}
                  <div className="p-3.5 rounded-xl bg-[#182229] border border-[#2A3942] space-y-3">
                    <label className="block text-[11px] font-bold text-slate-300">
                      Game Logo
                    </label>

                    <div className="flex items-center gap-3">
                      <div className="w-16 h-16 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-center shrink-0 overflow-hidden shadow">
                        {editingGame.logoUrl ? (
                          <img
                            src={editingGame.logoUrl}
                            alt="Logo preview"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-3xl">
                            {editingGame.iconEmoji || editingGame.emoji || '🎮'}
                          </span>
                        )}
                      </div>

                      <div className="flex-1 space-y-1.5">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs font-bold border border-emerald-500/40 cursor-pointer transition-all">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{uploadingLogo ? 'Uploading...' : 'Upload Logo'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={uploadingLogo}
                            onChange={handleLogoUpload}
                            className="hidden"
                          />
                        </label>
                        {editingGame.logoUrl && (
                          <button
                            type="button"
                            onClick={() => setEditingGame((p) => ({ ...p, logoUrl: '' }))}
                            className="block text-[11px] text-rose-400 hover:underline"
                          >
                            Remove Logo
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <input
                        type="text"
                        placeholder="Or paste Logo Image URL directly..."
                        value={editingGame.logoUrl || ''}
                        onChange={(e) => setEditingGame((p) => ({ ...p, logoUrl: e.target.value }))}
                        className="w-full px-3 py-1.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-slate-300 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Banner Upload Box */}
                  <div className="p-3.5 rounded-xl bg-[#182229] border border-[#2A3942] space-y-3">
                    <label className="block text-[11px] font-bold text-slate-300">
                      Game Banner (Header / Card Cover)
                    </label>

                    <div className="relative h-16 w-full rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-center justify-center overflow-hidden">
                      {editingGame.bannerUrl ? (
                        <img
                          src={editingGame.bannerUrl}
                          alt="Banner preview"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div
                          className={`w-full h-full bg-gradient-to-r ${editingGame.bannerBg || 'from-emerald-700 to-teal-900'} flex items-center justify-center text-slate-400 text-[11px]`}
                        >
                          No Banner Uploaded (Using Gradient)
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs font-bold border border-emerald-500/40 cursor-pointer transition-all">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{uploadingBanner ? 'Uploading...' : 'Upload Banner'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={uploadingBanner}
                          onChange={handleBannerUpload}
                          className="hidden"
                        />
                      </label>
                      {editingGame.bannerUrl && (
                        <button
                          type="button"
                          onClick={() => setEditingGame((p) => ({ ...p, bannerUrl: '' }))}
                          className="text-[11px] text-rose-400 hover:underline"
                        >
                          Remove Banner
                        </button>
                      )}
                    </div>

                    <div>
                      <input
                        type="text"
                        placeholder="Or paste Banner Image URL directly..."
                        value={editingGame.bannerUrl || ''}
                        onChange={(e) => setEditingGame((p) => ({ ...p, bannerUrl: e.target.value }))}
                        className="w-full px-3 py-1.5 rounded-lg bg-[#0B141A] border border-[#2A3942] text-[11px] text-slate-300 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Emoji Fallback */}
                <div className="flex items-center gap-3 pt-2">
                  <span className="text-[11px] text-slate-400 font-semibold">
                    Fallback Emoji Icon:
                  </span>
                  <input
                    type="text"
                    value={editingGame.iconEmoji || editingGame.emoji || '🎮'}
                    onChange={(e) =>
                      setEditingGame((p) => ({ ...p, iconEmoji: e.target.value, emoji: e.target.value }))
                    }
                    className="w-14 px-2 py-1 rounded-lg bg-[#182229] border border-[#2A3942] text-center text-base text-white"
                  />
                </div>
              </div>

              {/* SECTION 3: DESCRIPTION & RULES */}
              <div className="p-4 rounded-xl bg-[#0B141A] border border-[#2A3942] space-y-4">
                <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs uppercase tracking-wider">
                  <FileText className="w-4 h-4" /> 3. Game Description & Rules
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Game Description
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Short engaging description for game cards..."
                    value={editingGame.description || ''}
                    onChange={(e) => setEditingGame((p) => ({ ...p, description: e.target.value }))}
                    className="w-full p-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white focus:outline-none focus:border-emerald-500 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Game Rules & How to Play
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Detailed game rules, controls, and scoring rules for users to view..."
                    value={editingGame.rules || ''}
                    onChange={(e) => setEditingGame((p) => ({ ...p, rules: e.target.value }))}
                    className="w-full p-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white focus:outline-none focus:border-emerald-500 text-xs"
                  />
                </div>
              </div>

              {/* SECTION 4: PLAYABLE GAMEPLAY ENGINE / PRESET TEMPLATES */}
              <div className="p-4 rounded-xl bg-[#0B141A] border border-[#2A3942] space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs uppercase tracking-wider">
                    <Code2 className="w-4 h-4" /> 4. Gameplay Engine / Playable Template
                  </div>
                  <span className="text-[10px] text-slate-400">
                    Zero-code preset or custom bundle
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Select Gameplay Engine
                  </label>
                  <select
                    value={editingGame.templateKind || 'meteor_dodge'}
                    onChange={(e) =>
                      setEditingGame((p) => ({ ...p, templateKind: e.target.value }))
                    }
                    className="w-full px-3 py-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white font-semibold focus:outline-none focus:border-emerald-500"
                  >
                    <option value="meteor_dodge">🚀 Cosmic Meteor Dodger (Preset Arcade - Ready to Play)</option>
                    <option value="brick_breaker">🧱 Retro Brick Breaker (Preset Arcade - Ready to Play)</option>
                    <option value="neon_snake">🐍 Cyber Neon Snake (Preset Classic - Ready to Play)</option>
                    <option value="pong_battle">🏓 Arcade Pong Battle (Preset Sports - Ready to Play)</option>
                    <option value="gem_catcher">💎 Sky Gem Catcher (Preset Action - Ready to Play)</option>
                    <option value="flappy_orbit">🪐 Flappy Orbit Hopper (Preset Casual - Ready to Play)</option>
                    <option value="custom_html5">💻 Custom HTML5 / Advanced Embed (Code Editor)</option>
                  </select>
                </div>

                {/* If Custom HTML5 is selected, show file upload and code editor */}
                {editingGame.templateKind === 'custom_html5' && (
                  <div className="space-y-3 pt-2 border-t border-white/5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-semibold text-slate-300">
                        HTML5 Bundle / Source Code
                      </label>
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-white text-xs font-bold cursor-pointer">
                        <Upload className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Upload .html / .js</span>
                        <input
                          type="file"
                          accept=".html,.htm,.js,.txt"
                          onChange={handleFileUpload}
                          className="hidden"
                        />
                      </label>
                    </div>

                    <textarea
                      rows={8}
                      value={editingGame.html5Bundle || editingGame.htmlContent || ''}
                      onChange={(e) =>
                        setEditingGame((p) => ({ ...p, html5Bundle: e.target.value, htmlContent: e.target.value }))
                      }
                      className="w-full p-3 rounded-xl bg-[#070D11] border border-[#2A3942] text-emerald-300 font-mono text-xs focus:outline-none focus:border-emerald-500"
                      placeholder="<!DOCTYPE html><html>... Paste your complete HTML5 game here ...</html>"
                      spellCheck={false}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between p-4 border-t border-[#2A3942] bg-[#111B21]">
              <div className="text-[11px] text-slate-400">
                {editingGame.id ? `ID: ${editingGame.id}` : 'Will be automatically indexed in Firestore'}
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsEditorOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-300 hover:text-white text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingDynGame}
                  onClick={handleSaveDynamicGame}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-[#052E1E] text-xs font-black shadow-lg shadow-emerald-500/25 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-4 h-4 stroke-[2.5]" />
                  {savingDynGame ? 'Saving Game...' : 'Save Game'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: LIVE ADMIN PREVIEW */}
      {previewGame && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-black/90 backdrop-blur-md">
          <div className="relative w-full max-w-4xl h-[92dvh] flex flex-col rounded-3xl bg-[#0B141A] border-2 border-emerald-500/50 shadow-2xl overflow-hidden">
            {/* Preview Bar */}
            <div className="flex items-center justify-between px-5 py-3 bg-[#182229] border-b border-[#2A3942]">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{previewGame.iconEmoji || previewGame.emoji || '🎮'}</span>
                <div>
                  <h3 className="font-bold text-white text-sm flex items-center gap-2">
                    {previewGame.name}
                    <span className="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase bg-emerald-500/20 text-emerald-400">
                      LIVE ADMIN PREVIEW
                    </span>
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Runs in sandboxed in-app runner without external redirects.
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewGame(null)}
                className="p-2 rounded-xl bg-[#202C33] hover:bg-rose-500/20 text-slate-300 hover:text-rose-400 transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Runner Container */}
            <div className="flex-1 w-full h-full relative overflow-hidden bg-[#070D11]">
              <DynamicHtmlGameRunner
                game={previewGame}
                mode="solo"
                currentUid={adminUid}
                currentName="Admin Tester"
                onFinish={(res) => {
                  onNotify(`Preview finished! Outcome: ${res.outcome.toUpperCase()} • Score: ${res.score}`);
                }}
                onScoreUpdate={(s) => {
                  // score update HUD
                }}
              />
            </div>
          </div>
        </div>
      )}

      <AdminConfirmDialog
        open={Boolean(deleteConfirmGame)}
        title="Delete Dynamic Game"
        description={
          deleteConfirmGame
            ? `Are you sure you want to permanently delete "${deleteConfirmGame.name}"? This removes the game from the catalog and cannot be undone.`
            : ''
        }
        confirmLabel="Delete Game"
        tone="danger"
        busy={deletingDynGame}
        onConfirm={confirmDeleteGame}
        onCancel={() => {
          if (!deletingDynGame) setDeleteConfirmGame(null);
        }}
      />
    </div>
  );
};
