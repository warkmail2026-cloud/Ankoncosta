/**
 * Ready-to-play responsive HTML5 Canvas Game Templates for NEXUS CHAT
 * Allows Admins to add games without writing any code.
 */

export interface GameTemplateOptions {
  name: string;
  category: string;
  rules?: string;
  description?: string;
  templateKind?: string;
  primaryColor?: string;
}

export function generatePlayableGameBundle(opts: GameTemplateOptions): string {
  const title = (opts.name || 'Nexus Arcade Challenge').replace(/[<>&"]/g, '');
  const rules = (
    opts.rules ||
    'Use Touch, Mouse, or Arrow Keys to navigate. Avoid obstacles, collect points, and achieve the highest score!'
  ).replace(/[<>&"]/g, '');
  const kind = opts.templateKind || 'meteor_dodge';

  if (kind === 'brick_breaker') {
    return generateBrickBreakerTemplate(title, rules);
  } else if (kind === 'neon_snake') {
    return generateNeonSnakeTemplate(title, rules);
  } else if (kind === 'pong_battle') {
    return generatePongBattleTemplate(title, rules);
  } else if (kind === 'gem_catcher') {
    return generateGemCatcherTemplate(title, rules);
  } else if (kind === 'flappy_orbit') {
    return generateFlappyOrbitTemplate(title, rules);
  }
  // Default to Meteor Dodger
  return generateMeteorDodgerTemplate(title, rules);
}

function generateMeteorDodgerTemplate(title: string, rules: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${title}</title>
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
      height: 100vh;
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
      padding: 24px;
      text-align: center;
    }
    h1 { font-size: 26px; color: #00A884; font-weight: 800; letter-spacing: -0.5px; }
    .rules-card {
      background: rgba(32, 44, 51, 0.7);
      border: 1px solid #2A3942;
      border-radius: 12px;
      padding: 12px 18px;
      max-width: 380px;
      font-size: 13px;
      color: #8696A0;
      line-height: 1.5;
    }
    button {
      background: linear-gradient(135deg, #00A884 0%, #008069 100%);
      color: #052E1E;
      border: none;
      padding: 12px 36px;
      border-radius: 999px;
      font-size: 16px;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 4px 20px rgba(0, 168, 132, 0.4);
      transition: transform 0.15s ease;
    }
    button:active { transform: scale(0.96); }
  </style>
</head>
<body>
  <div id="hud">
    <div>SCORE: <span id="scoreText" class="score-val">0</span></div>
    <div>LIVES: <span id="livesText" class="lives-val">3</span></div>
  </div>
  <canvas id="gameCanvas" width="450" height="650"></canvas>
  <div id="overlay">
    <h1 id="overlayTitle">${title}</h1>
    <div class="rules-card" id="rulesText">${rules}</div>
    <div id="finalScore" style="display:none; font-size: 20px; font-weight: bold; color: #FFD233;"></div>
    <button id="startBtn">PLAY NOW</button>
  </div>

  <script>
    const canvas = document.getElementById('gameCanvas');
    const ctx = canvas.getContext('2d');
    const overlay = document.getElementById('overlay');
    const overlayTitle = document.getElementById('overlayTitle');
    const finalScore = document.getElementById('finalScore');
    const startBtn = document.getElementById('startBtn');
    const scoreText = document.getElementById('scoreText');
    const livesText = document.getElementById('livesText');

    let audioCtx = null;
    function playBeep(freq, type = 'sine', dur = 0.1) {
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.15, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + dur);
        osc.connect(g);
        g.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + dur);
      } catch (e) {}
    }

    let isPlaying = false;
    let score = 0;
    let lives = 3;
    let player = { x: 225, y: 560, w: 32, h: 32, speed: 6 };
    let meteors = [];
    let orbs = [];
    let particles = [];
    let touchX = null;
    let keys = {};

    window.addEventListener('keydown', e => keys[e.code] = true);
    window.addEventListener('keyup', e => keys[e.code] = false);

    canvas.addEventListener('pointerdown', e => {
      const rect = canvas.getBoundingClientRect();
      touchX = (e.clientX - rect.left) * (canvas.width / rect.width);
    });
    canvas.addEventListener('pointermove', e => {
      if (e.buttons > 0) {
        const rect = canvas.getBoundingClientRect();
        touchX = (e.clientX - rect.left) * (canvas.width / rect.width);
      }
    });
    canvas.addEventListener('pointerup', () => touchX = null);

    startBtn.onclick = () => {
      score = 0;
      lives = 3;
      meteors = [];
      orbs = [];
      particles = [];
      player.x = 225;
      scoreText.innerText = '0';
      livesText.innerText = '3';
      overlay.style.display = 'none';
      isPlaying = true;
      playBeep(440, 'triangle', 0.2);
    };

    function gameOver() {
      isPlaying = false;
      playBeep(180, 'sawtooth', 0.4);
      overlayTitle.innerText = 'GAME OVER';
      finalScore.style.display = 'block';
      finalScore.innerText = 'Final Score: ' + score;
      startBtn.innerText = 'PLAY AGAIN';
      overlay.style.display = 'flex';
      try {
        window.parent.postMessage({ type: 'NEXUS_GAME_OVER', score: score }, '*');
      } catch(e) {}
    }

    function addExplosion(x, y, color) {
      for (let i = 0; i < 12; i++) {
        particles.push({
          x, y,
          vx: (Math.random() - 0.5) * 6,
          vy: (Math.random() - 0.5) * 6,
          life: 20,
          color
        });
      }
    }

    let spawnTimer = 0;
    function loop() {
      if (isPlaying) {
        // Controls
        if (keys['ArrowLeft'] || keys['KeyA']) player.x -= player.speed;
        if (keys['ArrowRight'] || keys['KeyD']) player.x += player.speed;
        if (touchX !== null) {
          player.x += (touchX - player.x) * 0.2;
        }
        player.x = Math.max(20, Math.min(canvas.width - 20, player.x));

        // Spawns
        spawnTimer++;
        if (spawnTimer % 35 === 0) {
          meteors.push({
            x: Math.random() * (canvas.width - 40) + 20,
            y: -20,
            r: Math.random() * 12 + 14,
            speed: Math.random() * 3 + 3 + (score / 150)
          });
        }
        if (spawnTimer % 60 === 0) {
          orbs.push({
            x: Math.random() * (canvas.width - 40) + 20,
            y: -20,
            r: 10,
            speed: 3
          });
        }

        // Update meteors
        for (let i = meteors.length - 1; i >= 0; i--) {
          const m = meteors[i];
          m.y += m.speed;
          // Collision with player
          const dist = Math.hypot(m.x - player.x, m.y - player.y);
          if (dist < m.r + 14) {
            addExplosion(m.x, m.y, '#F15C6D');
            meteors.splice(i, 1);
            lives--;
            livesText.innerText = lives;
            playBeep(220, 'sawtooth', 0.2);
            if (lives <= 0) {
              gameOver();
              break;
            }
            continue;
          }
          if (m.y > canvas.height + 30) {
            meteors.splice(i, 1);
            score += 2;
            scoreText.innerText = score;
          }
        }

        // Update orbs
        for (let i = orbs.length - 1; i >= 0; i--) {
          const o = orbs[i];
          o.y += o.speed;
          const dist = Math.hypot(o.x - player.x, o.y - player.y);
          if (dist < o.r + 18) {
            addExplosion(o.x, o.y, '#00A884');
            orbs.splice(i, 1);
            score += 15;
            scoreText.innerText = score;
            playBeep(660, 'sine', 0.15);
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

      // Draw
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Starfield background
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      for (let i = 0; i < 20; i++) {
        const sx = (i * 37 + (spawnTimer * 0.5)) % canvas.width;
        const sy = (i * 53 + (spawnTimer * 1.5)) % canvas.height;
        ctx.fillRect(sx, sy, 2, 2);
      }

      // Player Ship
      ctx.save();
      ctx.translate(player.x, player.y);
      ctx.fillStyle = '#00A884';
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(16, 16);
      ctx.lineTo(0, 8);
      ctx.lineTo(-16, 16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#00E676';
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Meteors
      ctx.fillStyle = '#8696A0';
      ctx.strokeStyle = '#F15C6D';
      ctx.lineWidth = 2;
      for (const m of meteors) {
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Orbs
      ctx.fillStyle = '#00E676';
      ctx.shadowColor = '#00E676';
      ctx.shadowBlur = 10;
      for (const o of orbs) {
        ctx.beginPath();
        ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;

      // Particles
      for (const p of particles) {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      requestAnimationFrame(loop);
    }
    loop();
  </script>
</body>
</html>`;
}

function generateBrickBreakerTemplate(title: string, rules: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${title}</title>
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
      height: 100vh;
      width: 100vw;
    }
    #gameCanvas {
      background: radial-gradient(circle at center, #101c24 0%, #060a0d 100%);
      border: 2px solid #8B5CF6;
      border-radius: 16px;
      box-shadow: 0 0 30px rgba(139, 92, 246, 0.25);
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
    .score-val { color: #A78BFA; }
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
      padding: 24px;
      text-align: center;
    }
    h1 { font-size: 26px; color: #A78BFA; font-weight: 800; }
    .rules-card {
      background: rgba(32, 44, 51, 0.7);
      border: 1px solid #2A3942;
      border-radius: 12px;
      padding: 12px 18px;
      max-width: 380px;
      font-size: 13px;
      color: #8696A0;
      line-height: 1.5;
    }
    button {
      background: linear-gradient(135deg, #8B5CF6 0%, #6D28D9 100%);
      color: #FFFFFF;
      border: none;
      padding: 12px 36px;
      border-radius: 999px;
      font-size: 16px;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 4px 20px rgba(139, 92, 246, 0.4);
    }
  </style>
</head>
<body>
  <div id="hud">
    <div>SCORE: <span id="scoreText" class="score-val">0</span></div>
    <div>LIVES: <span id="livesText" class="lives-val">3</span></div>
  </div>
  <canvas id="gameCanvas" width="450" height="650"></canvas>
  <div id="overlay">
    <h1 id="overlayTitle">${title}</h1>
    <div class="rules-card">${rules}</div>
    <div id="finalScore" style="display:none; font-size: 20px; font-weight: bold; color: #FFD233;"></div>
    <button id="startBtn">PLAY NOW</button>
  </div>

  <script>
    const canvas = document.getElementById('gameCanvas');
    const ctx = canvas.getContext('2d');
    const overlay = document.getElementById('overlay');
    const overlayTitle = document.getElementById('overlayTitle');
    const finalScore = document.getElementById('finalScore');
    const startBtn = document.getElementById('startBtn');
    const scoreText = document.getElementById('scoreText');
    const livesText = document.getElementById('livesText');

    let audioCtx = null;
    function beep(f, t='sine', d=0.1) {
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = t; o.frequency.value = f;
        g.gain.setValueAtTime(0.12, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + d);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(); o.stop(audioCtx.currentTime + d);
      } catch (e) {}
    }

    let isPlaying = false;
    let score = 0;
    let lives = 3;
    let paddle = { x: 185, y: 590, w: 80, h: 12, speed: 7 };
    let ball = { x: 225, y: 450, r: 7, dx: 3.5, dy: -3.5 };
    let bricks = [];
    const colors = ['#F59E0B', '#EF4444', '#10B981', '#3B82F6', '#8B5CF6'];

    function initBricks() {
      bricks = [];
      const rows = 5, cols = 6, w = 62, h = 18, pad = 8, offX = 20, offY = 60;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          bricks.push({
            x: offX + c * (w + pad),
            y: offY + r * (h + pad),
            w, h,
            color: colors[r % colors.length],
            alive: true
          });
        }
      }
    }

    let touchX = null;
    canvas.addEventListener('pointerdown', e => {
      const rect = canvas.getBoundingClientRect();
      touchX = (e.clientX - rect.left) * (canvas.width / rect.width);
    });
    canvas.addEventListener('pointermove', e => {
      if (e.buttons > 0) {
        const rect = canvas.getBoundingClientRect();
        touchX = (e.clientX - rect.left) * (canvas.width / rect.width);
      }
    });
    canvas.addEventListener('pointerup', () => touchX = null);

    let keys = {};
    window.addEventListener('keydown', e => keys[e.code] = true);
    window.addEventListener('keyup', e => keys[e.code] = false);

    startBtn.onclick = () => {
      score = 0;
      lives = 3;
      scoreText.innerText = '0';
      livesText.innerText = '3';
      paddle.x = (canvas.width - paddle.w) / 2;
      ball.x = 225;
      ball.y = 450;
      ball.dx = 3.5 * (Math.random() > 0.5 ? 1 : -1);
      ball.dy = -4;
      initBricks();
      overlay.style.display = 'none';
      isPlaying = true;
      beep(500, 'triangle', 0.2);
    };

    function gameOver(won = false) {
      isPlaying = false;
      overlayTitle.innerText = won ? 'YOU CLEARED THE STAGE!' : 'GAME OVER';
      finalScore.style.display = 'block';
      finalScore.innerText = 'Final Score: ' + score;
      startBtn.innerText = 'PLAY AGAIN';
      overlay.style.display = 'flex';
      try {
        window.parent.postMessage({ type: 'NEXUS_GAME_OVER', score }, '*');
      } catch(e) {}
    }

    function loop() {
      if (isPlaying) {
        if (keys['ArrowLeft'] || keys['KeyA']) paddle.x -= paddle.speed;
        if (keys['ArrowRight'] || keys['KeyD']) paddle.x += paddle.speed;
        if (touchX !== null) paddle.x += (touchX - (paddle.x + paddle.w / 2)) * 0.25;
        paddle.x = Math.max(10, Math.min(canvas.width - paddle.w - 10, paddle.x));

        ball.x += ball.dx;
        ball.y += ball.dy;

        // Walls
        if (ball.x - ball.r < 0 || ball.x + ball.r > canvas.width) {
          ball.dx = -ball.dx;
          beep(280, 'sine', 0.05);
        }
        if (ball.y - ball.r < 0) {
          ball.dy = -ball.dy;
          beep(320, 'sine', 0.05);
        }

        // Paddle hit
        if (
          ball.y + ball.r >= paddle.y &&
          ball.y - ball.r <= paddle.y + paddle.h &&
          ball.x >= paddle.x &&
          ball.x <= paddle.x + paddle.w
        ) {
          const hit = (ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2);
          ball.dx = hit * 5;
          ball.dy = -Math.abs(ball.dy);
          beep(440, 'triangle', 0.08);
        }

        // Brick hit
        let allCleared = true;
        for (const b of bricks) {
          if (b.alive) {
            allCleared = false;
            if (
              ball.x > b.x && ball.x < b.x + b.w &&
              ball.y > b.y && ball.y < b.y + b.h
            ) {
              b.alive = false;
              ball.dy = -ball.dy;
              score += 20;
              scoreText.innerText = score;
              beep(620, 'square', 0.08);
              break;
            }
          }
        }
        if (allCleared) {
          gameOver(true);
        }

        // Bottom loss
        if (ball.y > canvas.height + 20) {
          lives--;
          livesText.innerText = lives;
          beep(150, 'sawtooth', 0.25);
          if (lives <= 0) {
            gameOver(false);
          } else {
            ball.x = paddle.x + paddle.w / 2;
            ball.y = paddle.y - 20;
            ball.dy = -4;
          }
        }
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Paddle
      ctx.fillStyle = '#8B5CF6';
      ctx.shadowColor = '#8B5CF6';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(paddle.x, paddle.y, paddle.w, paddle.h, 6) : ctx.rect(paddle.x, paddle.y, paddle.w, paddle.h);
      ctx.fill();

      // Ball
      ctx.fillStyle = '#F472B6';
      ctx.shadowColor = '#F472B6';
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Bricks
      for (const b of bricks) {
        if (b.alive) {
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.roundRect ? ctx.roundRect(b.x, b.y, b.w, b.h, 4) : ctx.rect(b.x, b.y, b.w, b.h);
          ctx.fill();
        }
      }

      requestAnimationFrame(loop);
    }
    loop();
  </script>
</body>
</html>`;
}

function generateNeonSnakeTemplate(title: string, rules: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${title}</title>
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
      height: 100vh;
      width: 100vw;
    }
    #gameCanvas {
      background: radial-gradient(circle at center, #101c24 0%, #060a0d 100%);
      border: 2px solid #10B981;
      border-radius: 16px;
      box-shadow: 0 0 30px rgba(16, 185, 129, 0.25);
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
    .score-val { color: #10B981; }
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
      padding: 24px;
      text-align: center;
    }
    h1 { font-size: 26px; color: #10B981; font-weight: 800; }
    .rules-card {
      background: rgba(32, 44, 51, 0.7);
      border: 1px solid #2A3942;
      border-radius: 12px;
      padding: 12px 18px;
      max-width: 380px;
      font-size: 13px;
      color: #8696A0;
      line-height: 1.5;
    }
    button {
      background: linear-gradient(135deg, #10B981 0%, #059669 100%);
      color: #052E1E;
      border: none;
      padding: 12px 36px;
      border-radius: 999px;
      font-size: 16px;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 4px 20px rgba(16, 185, 129, 0.4);
    }
  </style>
</head>
<body>
  <div id="hud">
    <div>SCORE: <span id="scoreText" class="score-val">0</span></div>
  </div>
  <canvas id="gameCanvas" width="440" height="440"></canvas>
  <div id="overlay">
    <h1 id="overlayTitle">${title}</h1>
    <div class="rules-card">${rules}</div>
    <div id="finalScore" style="display:none; font-size: 20px; font-weight: bold; color: #FFD233;"></div>
    <button id="startBtn">PLAY NOW</button>
  </div>

  <script>
    const canvas = document.getElementById('gameCanvas');
    const ctx = canvas.getContext('2d');
    const overlay = document.getElementById('overlay');
    const overlayTitle = document.getElementById('overlayTitle');
    const finalScore = document.getElementById('finalScore');
    const startBtn = document.getElementById('startBtn');
    const scoreText = document.getElementById('scoreText');

    let audioCtx = null;
    function beep(f, t='sine', d=0.1) {
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = t; o.frequency.value = f;
        g.gain.setValueAtTime(0.12, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + d);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(); o.stop(audioCtx.currentTime + d);
      } catch (e) {}
    }

    const grid = 20;
    let snake = [{x: 10, y: 10}];
    let dir = {x: 1, y: 0};
    let nextDir = {x: 1, y: 0};
    let food = {x: 15, y: 10};
    let score = 0;
    let isPlaying = false;
    let tick = 0;

    function placeFood() {
      food.x = Math.floor(Math.random() * (canvas.width / grid));
      food.y = Math.floor(Math.random() * (canvas.height / grid));
    }

    window.addEventListener('keydown', e => {
      if (e.key === 'ArrowUp' && dir.y === 0) nextDir = {x: 0, y: -1};
      if (e.key === 'ArrowDown' && dir.y === 0) nextDir = {x: 0, y: 1};
      if (e.key === 'ArrowLeft' && dir.x === 0) nextDir = {x: -1, y: 0};
      if (e.key === 'ArrowRight' && dir.x === 0) nextDir = {x: 1, y: 0};
    });

    let touchStart = null;
    canvas.addEventListener('touchstart', e => {
      touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    });
    canvas.addEventListener('touchend', e => {
      if (!touchStart) return;
      const dx = e.changedTouches[0].clientX - touchStart.x;
      const dy = e.changedTouches[0].clientY - touchStart.y;
      if (Math.abs(dx) > Math.abs(dy)) {
        if (dx > 30 && dir.x === 0) nextDir = {x: 1, y: 0};
        else if (dx < -30 && dir.x === 0) nextDir = {x: -1, y: 0};
      } else {
        if (dy > 30 && dir.y === 0) nextDir = {x: 0, y: 1};
        else if (dy < -30 && dir.y === 0) nextDir = {x: 0, y: -1};
      }
      touchStart = null;
    });

    startBtn.onclick = () => {
      snake = [{x: 10, y: 10}, {x: 9, y: 10}, {x: 8, y: 10}];
      dir = {x: 1, y: 0};
      nextDir = {x: 1, y: 0};
      score = 0;
      scoreText.innerText = '0';
      placeFood();
      overlay.style.display = 'none';
      isPlaying = true;
      beep(440, 'triangle', 0.2);
    };

    function gameOver() {
      isPlaying = false;
      beep(180, 'sawtooth', 0.3);
      overlayTitle.innerText = 'GAME OVER';
      finalScore.style.display = 'block';
      finalScore.innerText = 'Final Score: ' + score;
      startBtn.innerText = 'PLAY AGAIN';
      overlay.style.display = 'flex';
      try {
        window.parent.postMessage({ type: 'NEXUS_GAME_OVER', score }, '*');
      } catch(e) {}
    }

    function loop() {
      if (isPlaying) {
        tick++;
        const speed = Math.max(5, 9 - Math.floor(score / 50));
        if (tick % speed === 0) {
          dir = nextDir;
          const head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };

          // Wall collision
          const cols = canvas.width / grid;
          const rows = canvas.height / grid;
          if (head.x < 0 || head.x >= cols || head.y < 0 || head.y >= rows) {
            gameOver();
          } else {
            // Self collision
            for (const s of snake) {
              if (s.x === head.x && s.y === head.y) {
                gameOver();
                return;
              }
            }

            snake.unshift(head);
            if (head.x === food.x && head.y === food.y) {
              score += 10;
              scoreText.innerText = score;
              beep(600, 'sine', 0.1);
              placeFood();
            } else {
              snake.pop();
            }
          }
        }
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Grid dots
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      for (let x = 0; x < canvas.width; x += grid) {
        for (let y = 0; y < canvas.height; y += grid) {
          ctx.fillRect(x + 9, y + 9, 2, 2);
        }
      }

      // Food
      ctx.fillStyle = '#EF4444';
      ctx.shadowColor = '#EF4444';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(food.x * grid + grid/2, food.y * grid + grid/2, grid/2 - 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Snake
      ctx.fillStyle = '#10B981';
      ctx.shadowColor = '#10B981';
      ctx.shadowBlur = 6;
      snake.forEach((s, idx) => {
        ctx.fillStyle = idx === 0 ? '#34D399' : '#10B981';
        ctx.fillRect(s.x * grid + 1, s.y * grid + 1, grid - 2, grid - 2);
      });
      ctx.shadowBlur = 0;

      requestAnimationFrame(loop);
    }
    loop();
  </script>
</body>
</html>`;
}

function generatePongBattleTemplate(title: string, rules: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${title}</title>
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
      height: 100vh;
      width: 100vw;
    }
    #gameCanvas {
      background: radial-gradient(circle at center, #101c24 0%, #060a0d 100%);
      border: 2px solid #06B6D4;
      border-radius: 16px;
      box-shadow: 0 0 30px rgba(6, 182, 212, 0.25);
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
    .score-val { color: #06B6D4; }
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
      padding: 24px;
      text-align: center;
    }
    h1 { font-size: 26px; color: #06B6D4; font-weight: 800; }
    .rules-card {
      background: rgba(32, 44, 51, 0.7);
      border: 1px solid #2A3942;
      border-radius: 12px;
      padding: 12px 18px;
      max-width: 380px;
      font-size: 13px;
      color: #8696A0;
      line-height: 1.5;
    }
    button {
      background: linear-gradient(135deg, #06B6D4 0%, #0891B2 100%);
      color: #042F2E;
      border: none;
      padding: 12px 36px;
      border-radius: 999px;
      font-size: 16px;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 4px 20px rgba(6, 182, 212, 0.4);
    }
  </style>
</head>
<body>
  <div id="hud">
    <div>PLAYER: <span id="scoreText" class="score-val">0</span></div>
    <div>CPU: <span id="cpuScoreText" style="color:#F59E0B">0</span></div>
  </div>
  <canvas id="gameCanvas" width="450" height="650"></canvas>
  <div id="overlay">
    <h1 id="overlayTitle">${title}</h1>
    <div class="rules-card">${rules}</div>
    <div id="finalScore" style="display:none; font-size: 20px; font-weight: bold; color: #FFD233;"></div>
    <button id="startBtn">PLAY NOW</button>
  </div>

  <script>
    const canvas = document.getElementById('gameCanvas');
    const ctx = canvas.getContext('2d');
    const overlay = document.getElementById('overlay');
    const overlayTitle = document.getElementById('overlayTitle');
    const finalScore = document.getElementById('finalScore');
    const startBtn = document.getElementById('startBtn');
    const scoreText = document.getElementById('scoreText');
    const cpuScoreText = document.getElementById('cpuScoreText');

    let audioCtx = null;
    function beep(f, t='sine', d=0.1) {
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = t; o.frequency.value = f;
        g.gain.setValueAtTime(0.12, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + d);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(); o.stop(audioCtx.currentTime + d);
      } catch (e) {}
    }

    let isPlaying = false;
    let pScore = 0;
    let cScore = 0;
    let pPaddle = { x: 185, y: 600, w: 80, h: 12 };
    let cPaddle = { x: 185, y: 38, w: 80, h: 12, speed: 4 };
    let ball = { x: 225, y: 325, r: 7, dx: 3.5, dy: 4 };
    let touchX = null;

    canvas.addEventListener('pointerdown', e => {
      const rect = canvas.getBoundingClientRect();
      touchX = (e.clientX - rect.left) * (canvas.width / rect.width);
    });
    canvas.addEventListener('pointermove', e => {
      if (e.buttons > 0) {
        const rect = canvas.getBoundingClientRect();
        touchX = (e.clientX - rect.left) * (canvas.width / rect.width);
      }
    });
    canvas.addEventListener('pointerup', () => touchX = null);

    let keys = {};
    window.addEventListener('keydown', e => keys[e.code] = true);
    window.addEventListener('keyup', e => keys[e.code] = false);

    startBtn.onclick = () => {
      pScore = 0;
      cScore = 0;
      scoreText.innerText = '0';
      cpuScoreText.innerText = '0';
      pPaddle.x = 185;
      cPaddle.x = 185;
      resetBall();
      overlay.style.display = 'none';
      isPlaying = true;
      beep(440, 'triangle', 0.2);
    };

    function resetBall(servingToPlayer = true) {
      ball.x = canvas.width / 2;
      ball.y = canvas.height / 2;
      ball.dx = (Math.random() - 0.5) * 6;
      ball.dy = servingToPlayer ? 4 : -4;
    }

    function checkWin() {
      if (pScore >= 5 || cScore >= 5) {
        isPlaying = false;
        overlayTitle.innerText = pScore >= 5 ? 'VICTORY!' : 'DEFEAT';
        finalScore.style.display = 'block';
        finalScore.innerText = 'Final Score: ' + (pScore * 100);
        startBtn.innerText = 'PLAY AGAIN';
        overlay.style.display = 'flex';
        try {
          window.parent.postMessage({ type: 'NEXUS_GAME_OVER', score: pScore * 100 }, '*');
        } catch(e) {}
      }
    }

    function loop() {
      if (isPlaying) {
        // Player input
        if (keys['ArrowLeft'] || keys['KeyA']) pPaddle.x -= 7;
        if (keys['ArrowRight'] || keys['KeyD']) pPaddle.x += 7;
        if (touchX !== null) pPaddle.x += (touchX - (pPaddle.x + pPaddle.w / 2)) * 0.25;
        pPaddle.x = Math.max(10, Math.min(canvas.width - pPaddle.w - 10, pPaddle.x));

        // CPU AI
        const cCenter = cPaddle.x + cPaddle.w / 2;
        if (cCenter < ball.x - 10) cPaddle.x += cPaddle.speed;
        else if (cCenter > ball.x + 10) cPaddle.x -= cPaddle.speed;
        cPaddle.x = Math.max(10, Math.min(canvas.width - cPaddle.w - 10, cPaddle.x));

        // Ball movement
        ball.x += ball.dx;
        ball.y += ball.dy;

        // Side walls
        if (ball.x - ball.r < 0 || ball.x + ball.r > canvas.width) {
          ball.dx = -ball.dx;
          beep(280, 'sine', 0.05);
        }

        // Player paddle bounce
        if (
          ball.y + ball.r >= pPaddle.y &&
          ball.y - ball.r <= pPaddle.y + pPaddle.h &&
          ball.x >= pPaddle.x &&
          ball.x <= pPaddle.x + pPaddle.w
        ) {
          const hit = (ball.x - (pPaddle.x + pPaddle.w / 2)) / (pPaddle.w / 2);
          ball.dx = hit * 5;
          ball.dy = -Math.abs(ball.dy) * 1.05;
          beep(520, 'triangle', 0.08);
        }

        // CPU paddle bounce
        if (
          ball.y - ball.r <= cPaddle.y + cPaddle.h &&
          ball.y + ball.r >= cPaddle.y &&
          ball.x >= cPaddle.x &&
          ball.x <= cPaddle.x + cPaddle.w
        ) {
          const hit = (ball.x - (cPaddle.x + cPaddle.w / 2)) / (cPaddle.w / 2);
          ball.dx = hit * 5;
          ball.dy = Math.abs(ball.dy) * 1.05;
          beep(400, 'square', 0.08);
        }

        // Scores
        if (ball.y < 0) {
          pScore++;
          scoreText.innerText = pScore;
          beep(700, 'sine', 0.2);
          resetBall(false);
          checkWin();
        } else if (ball.y > canvas.height) {
          cScore++;
          cpuScoreText.innerText = cScore;
          beep(180, 'sawtooth', 0.2);
          resetBall(true);
          checkWin();
        }
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Center divider
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(0, canvas.height / 2);
      ctx.lineTo(canvas.width, canvas.height / 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Player paddle
      ctx.fillStyle = '#06B6D4';
      ctx.shadowColor = '#06B6D4';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(pPaddle.x, pPaddle.y, pPaddle.w, pPaddle.h, 6) : ctx.rect(pPaddle.x, pPaddle.y, pPaddle.w, pPaddle.h);
      ctx.fill();

      // CPU paddle
      ctx.fillStyle = '#F59E0B';
      ctx.shadowColor = '#F59E0B';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(cPaddle.x, cPaddle.y, cPaddle.w, cPaddle.h, 6) : ctx.rect(cPaddle.x, cPaddle.y, cPaddle.w, cPaddle.h);
      ctx.fill();

      // Ball
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      requestAnimationFrame(loop);
    }
    loop();
  </script>
</body>
</html>`;
}

function generateGemCatcherTemplate(title: string, rules: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${title}</title>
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
      height: 100vh;
      width: 100vw;
    }
    #gameCanvas {
      background: radial-gradient(circle at center, #101c24 0%, #060a0d 100%);
      border: 2px solid #EC4899;
      border-radius: 16px;
      box-shadow: 0 0 30px rgba(236, 72, 153, 0.25);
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
    .score-val { color: #EC4899; }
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
      padding: 24px;
      text-align: center;
    }
    h1 { font-size: 26px; color: #EC4899; font-weight: 800; }
    .rules-card {
      background: rgba(32, 44, 51, 0.7);
      border: 1px solid #2A3942;
      border-radius: 12px;
      padding: 12px 18px;
      max-width: 380px;
      font-size: 13px;
      color: #8696A0;
      line-height: 1.5;
    }
    button {
      background: linear-gradient(135deg, #EC4899 0%, #BE185D 100%);
      color: #FFFFFF;
      border: none;
      padding: 12px 36px;
      border-radius: 999px;
      font-size: 16px;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 4px 20px rgba(236, 72, 153, 0.4);
    }
  </style>
</head>
<body>
  <div id="hud">
    <div>GEMS: <span id="scoreText" class="score-val">0</span></div>
    <div>LIVES: <span id="livesText" class="lives-val">3</span></div>
  </div>
  <canvas id="gameCanvas" width="450" height="650"></canvas>
  <div id="overlay">
    <h1 id="overlayTitle">${title}</h1>
    <div class="rules-card">${rules}</div>
    <div id="finalScore" style="display:none; font-size: 20px; font-weight: bold; color: #FFD233;"></div>
    <button id="startBtn">PLAY NOW</button>
  </div>

  <script>
    const canvas = document.getElementById('gameCanvas');
    const ctx = canvas.getContext('2d');
    const overlay = document.getElementById('overlay');
    const overlayTitle = document.getElementById('overlayTitle');
    const finalScore = document.getElementById('finalScore');
    const startBtn = document.getElementById('startBtn');
    const scoreText = document.getElementById('scoreText');
    const livesText = document.getElementById('livesText');

    let audioCtx = null;
    function beep(f, t='sine', d=0.1) {
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = t; o.frequency.value = f;
        g.gain.setValueAtTime(0.12, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + d);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(); o.stop(audioCtx.currentTime + d);
      } catch (e) {}
    }

    let isPlaying = false;
    let score = 0;
    let lives = 3;
    let basket = { x: 185, y: 580, w: 75, h: 18 };
    let items = [];
    let touchX = null;
    let spawnTimer = 0;

    canvas.addEventListener('pointerdown', e => {
      const rect = canvas.getBoundingClientRect();
      touchX = (e.clientX - rect.left) * (canvas.width / rect.width);
    });
    canvas.addEventListener('pointermove', e => {
      if (e.buttons > 0) {
        const rect = canvas.getBoundingClientRect();
        touchX = (e.clientX - rect.left) * (canvas.width / rect.width);
      }
    });
    canvas.addEventListener('pointerup', () => touchX = null);

    let keys = {};
    window.addEventListener('keydown', e => keys[e.code] = true);
    window.addEventListener('keyup', e => keys[e.code] = false);

    startBtn.onclick = () => {
      score = 0;
      lives = 3;
      items = [];
      scoreText.innerText = '0';
      livesText.innerText = '3';
      basket.x = (canvas.width - basket.w) / 2;
      overlay.style.display = 'none';
      isPlaying = true;
      beep(440, 'triangle', 0.2);
    };

    function gameOver() {
      isPlaying = false;
      beep(180, 'sawtooth', 0.3);
      overlayTitle.innerText = 'GAME OVER';
      finalScore.style.display = 'block';
      finalScore.innerText = 'Final Score: ' + score;
      startBtn.innerText = 'PLAY AGAIN';
      overlay.style.display = 'flex';
      try {
        window.parent.postMessage({ type: 'NEXUS_GAME_OVER', score }, '*');
      } catch(e) {}
    }

    function loop() {
      if (isPlaying) {
        if (keys['ArrowLeft'] || keys['KeyA']) basket.x -= 7;
        if (keys['ArrowRight'] || keys['KeyD']) basket.x += 7;
        if (touchX !== null) basket.x += (touchX - (basket.x + basket.w / 2)) * 0.25;
        basket.x = Math.max(10, Math.min(canvas.width - basket.w - 10, basket.x));

        spawnTimer++;
        if (spawnTimer % 35 === 0) {
          const isBomb = Math.random() < 0.25;
          items.push({
            x: Math.random() * (canvas.width - 40) + 20,
            y: -20,
            isBomb,
            r: isBomb ? 14 : 12,
            speed: Math.random() * 2 + 3 + (score / 200)
          });
        }

        for (let i = items.length - 1; i >= 0; i--) {
          const it = items[i];
          it.y += it.speed;

          // Catch
          if (
            it.y + it.r >= basket.y &&
            it.y - it.r <= basket.y + basket.h &&
            it.x >= basket.x &&
            it.x <= basket.x + basket.w
          ) {
            items.splice(i, 1);
            if (it.isBomb) {
              lives--;
              livesText.innerText = lives;
              beep(160, 'sawtooth', 0.2);
              if (lives <= 0) gameOver();
            } else {
              score += 25;
              scoreText.innerText = score;
              beep(650, 'sine', 0.1);
            }
            continue;
          }

          if (it.y > canvas.height + 20) {
            items.splice(i, 1);
            if (!it.isBomb) {
              // Missed gem
              score = Math.max(0, score - 5);
              scoreText.innerText = score;
            }
          }
        }
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Basket
      ctx.fillStyle = '#EC4899';
      ctx.shadowColor = '#EC4899';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(basket.x, basket.y, basket.w, basket.h, 6) : ctx.rect(basket.x, basket.y, basket.w, basket.h);
      ctx.fill();

      // Items
      for (const it of items) {
        if (it.isBomb) {
          ctx.fillStyle = '#EF4444';
          ctx.shadowColor = '#EF4444';
          ctx.beginPath();
          ctx.arc(it.x, it.y, it.r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = '#38BDF8';
          ctx.shadowColor = '#38BDF8';
          ctx.beginPath();
          ctx.moveTo(it.x, it.y - it.r);
          ctx.lineTo(it.x + it.r, it.y);
          ctx.lineTo(it.x, it.y + it.r);
          ctx.lineTo(it.x - it.r, it.y);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.shadowBlur = 0;

      requestAnimationFrame(loop);
    }
    loop();
  </script>
</body>
</html>`;
}

function generateFlappyOrbitTemplate(title: string, rules: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${title}</title>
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
      height: 100vh;
      width: 100vw;
    }
    #gameCanvas {
      background: radial-gradient(circle at center, #101c24 0%, #060a0d 100%);
      border: 2px solid #F59E0B;
      border-radius: 16px;
      box-shadow: 0 0 30px rgba(245, 158, 11, 0.25);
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
    .score-val { color: #F59E0B; }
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
      padding: 24px;
      text-align: center;
    }
    h1 { font-size: 26px; color: #F59E0B; font-weight: 800; }
    .rules-card {
      background: rgba(32, 44, 51, 0.7);
      border: 1px solid #2A3942;
      border-radius: 12px;
      padding: 12px 18px;
      max-width: 380px;
      font-size: 13px;
      color: #8696A0;
      line-height: 1.5;
    }
    button {
      background: linear-gradient(135deg, #F59E0B 0%, #D97706 100%);
      color: #451A03;
      border: none;
      padding: 12px 36px;
      border-radius: 999px;
      font-size: 16px;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 4px 20px rgba(245, 158, 11, 0.4);
    }
  </style>
</head>
<body>
  <div id="hud">
    <div>GATES: <span id="scoreText" class="score-val">0</span></div>
  </div>
  <canvas id="gameCanvas" width="450" height="650"></canvas>
  <div id="overlay">
    <h1 id="overlayTitle">${title}</h1>
    <div class="rules-card">${rules}</div>
    <div id="finalScore" style="display:none; font-size: 20px; font-weight: bold; color: #FFD233;"></div>
    <button id="startBtn">PLAY NOW</button>
  </div>

  <script>
    const canvas = document.getElementById('gameCanvas');
    const ctx = canvas.getContext('2d');
    const overlay = document.getElementById('overlay');
    const overlayTitle = document.getElementById('overlayTitle');
    const finalScore = document.getElementById('finalScore');
    const startBtn = document.getElementById('startBtn');
    const scoreText = document.getElementById('scoreText');

    let audioCtx = null;
    function beep(f, t='sine', d=0.1) {
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = t; o.frequency.value = f;
        g.gain.setValueAtTime(0.12, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + d);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(); o.stop(audioCtx.currentTime + d);
      } catch (e) {}
    }

    let isPlaying = false;
    let score = 0;
    let bird = { y: 300, vy: 0, r: 14 };
    let pipes = [];
    let tick = 0;

    function flap() {
      if (!isPlaying) return;
      bird.vy = -6.5;
      beep(500, 'sine', 0.08);
    }

    window.addEventListener('keydown', e => {
      if (e.code === 'Space' || e.code === 'ArrowUp') flap();
    });
    canvas.addEventListener('pointerdown', flap);

    startBtn.onclick = () => {
      score = 0;
      bird.y = 300;
      bird.vy = 0;
      pipes = [];
      scoreText.innerText = '0';
      overlay.style.display = 'none';
      isPlaying = true;
      beep(440, 'triangle', 0.2);
    };

    function gameOver() {
      isPlaying = false;
      beep(180, 'sawtooth', 0.3);
      overlayTitle.innerText = 'GAME OVER';
      finalScore.style.display = 'block';
      finalScore.innerText = 'Final Score: ' + (score * 50);
      startBtn.innerText = 'PLAY AGAIN';
      overlay.style.display = 'flex';
      try {
        window.parent.postMessage({ type: 'NEXUS_GAME_OVER', score: score * 50 }, '*');
      } catch(e) {}
    }

    function loop() {
      if (isPlaying) {
        tick++;
        bird.vy += 0.32;
        bird.y += bird.vy;

        if (bird.y - bird.r < 0 || bird.y + bird.r > canvas.height) {
          gameOver();
        }

        if (tick % 90 === 0) {
          const gap = 160;
          const topH = Math.random() * (canvas.height - gap - 100) + 50;
          pipes.push({ x: canvas.width, topH, gap, passed: false });
        }

        for (let i = pipes.length - 1; i >= 0; i--) {
          const p = pipes[i];
          p.x -= 3;

          // Check pass
          if (!p.passed && p.x + 50 < 80) {
            p.passed = true;
            score++;
            scoreText.innerText = score;
            beep(650, 'sine', 0.1);
          }

          // Check collision with bird (bird x is fixed at 80)
          if (80 + bird.r > p.x && 80 - bird.r < p.x + 50) {
            if (bird.y - bird.r < p.topH || bird.y + bird.r > p.topH + p.gap) {
              gameOver();
            }
          }

          if (p.x < -60) pipes.splice(i, 1);
        }
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Pipes / Gates
      ctx.fillStyle = '#F59E0B';
      ctx.shadowColor = '#F59E0B';
      ctx.shadowBlur = 8;
      for (const p of pipes) {
        ctx.fillRect(p.x, 0, 50, p.topH);
        ctx.fillRect(p.x, p.topH + p.gap, 50, canvas.height - (p.topH + p.gap));
      }

      // Bird
      ctx.fillStyle = '#38BDF8';
      ctx.shadowColor = '#38BDF8';
      ctx.beginPath();
      ctx.arc(80, bird.y, bird.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      requestAnimationFrame(loop);
    }
    loop();
  </script>
</body>
</html>`;
}
