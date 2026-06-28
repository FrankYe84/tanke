const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const scoreValue = document.getElementById("scoreValue");
const livesValue = document.getElementById("livesValue");
const levelValue = document.getElementById("levelValue");
const enemyValue = document.getElementById("enemyValue");
const overlay = document.getElementById("overlay");
const startButton = document.getElementById("startButton");
const pauseButton = document.getElementById("pauseButton");
const restartButton = document.getElementById("restartButton");
const shareButton = document.getElementById("shareButton");
const shareDialog = document.getElementById("shareDialog");
const closeShareButton = document.getElementById("closeShareButton");
const shareUrlInput = document.getElementById("shareUrlInput");
const shareQrImage = document.getElementById("shareQrImage");
const shareHint = document.getElementById("shareHint");
const copyShareButton = document.getElementById("copyShareButton");
const nativeShareButton = document.getElementById("nativeShareButton");

const TILE = 32;
const COLS = 26;
const ROWS = 26;
const TANK = 28;
const BULLET = 6;
const SAVE_KEY = "tankBattleProgressV1";
const QR_ENDPOINT = "https://api.qrserver.com/v1/create-qr-code/";
const DIRS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 }
};

const keys = new Set();
const touchKeys = new Set();
let player;
let enemies = [];
let bullets = [];
let particles = [];
let map = [];
let score = 0;
let lives = 3;
let level = 1;
let levelSeed = 1;
let enemiesRemaining = 0;
let enemySpawnTimer = 0;
let lastTime = 0;
let running = false;
let paused = false;
let gameOver = false;
let retryCurrentLevelOnStart = false;
let message = "保护基地，击毁所有敌方坦克。";

const base = { x: 12 * TILE, y: 24 * TILE, w: TILE * 2, h: TILE * 2, alive: true };
const spawnPoints = [
  { x: 1 * TILE, y: 1 * TILE },
  { x: 12 * TILE, y: 1 * TILE },
  { x: 23 * TILE, y: 1 * TILE }
];

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function randomSeed() {
  return Math.floor(Math.random() * 2147483647) || 1;
}

function saveProgress() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ score, lives, level, levelSeed }));
  } catch (error) {
    // Progress saving is best effort; private browsing can reject localStorage.
  }
}

function loadProgress() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw);
    if (!Number.isFinite(saved.level) || !Number.isFinite(saved.levelSeed)) return false;
    score = Math.max(0, Number(saved.score) || 0);
    lives = Math.max(1, Number(saved.lives) || 5);
    level = Math.max(1, Number(saved.level) || 1);
    levelSeed = Math.max(1, Number(saved.levelSeed) || randomSeed());
    retryCurrentLevelOnStart = false;
    startLevel();
    return true;
  } catch (error) {
    return false;
  }
}

function clearProgress() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch (error) {
    // Ignore storage cleanup failures.
  }
}

function defaultShareUrl() {
  return window.location.href.split("#")[0];
}

function isLocalShareUrl(url) {
  try {
    const parsed = new URL(url);
    return ["localhost", "127.0.0.1", "0.0.0.0"].includes(parsed.hostname);
  } catch (error) {
    return false;
  }
}

function updateShareQr() {
  const url = shareUrlInput.value.trim() || defaultShareUrl();
  shareQrImage.src = `${QR_ENDPOINT}?size=204x204&margin=12&data=${encodeURIComponent(url)}`;
  shareHint.textContent = isLocalShareUrl(url)
    ? "当前链接是本机地址，只有这台电脑能打开。要分享给朋友，请部署到公网地址，或在同一 Wi-Fi 下改成这台电脑的局域网 IP 地址。"
    : "朋友用手机或 Pad 扫描二维码后，会直接打开坦克大战。";
}

function openShareDialog() {
  shareUrlInput.value = defaultShareUrl();
  updateShareQr();
  shareDialog.classList.remove("is-hidden");
  shareUrlInput.select();
}

function closeShareDialog() {
  shareDialog.classList.add("is-hidden");
}

async function copyShareUrl() {
  const url = shareUrlInput.value.trim() || defaultShareUrl();
  try {
    await navigator.clipboard.writeText(url);
    copyShareButton.textContent = "已复制";
    setTimeout(() => {
      copyShareButton.textContent = "复制链接";
    }, 1200);
  } catch (error) {
    shareUrlInput.select();
  }
}

async function nativeShareUrl() {
  const url = shareUrlInput.value.trim() || defaultShareUrl();
  try {
    if (navigator.share) {
      await navigator.share({ title: "坦克大战", text: "来玩这个坦克大战小游戏", url });
    } else {
      copyShareUrl();
    }
  } catch (error) {
    // Users can cancel the native share sheet; no UI change is needed.
  }
}

function seededRandom(seed) {
  let value = seed % 2147483647;
  if (value <= 0) value += 2147483646;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

function clearArea(grid, sx, sy, w, h) {
  for (let y = sy; y < sy + h; y += 1) {
    for (let x = sx; x < sx + w; x += 1) {
      if (x > 0 && y > 0 && x < COLS - 1 && y < ROWS - 1) {
        grid[y][x] = 0;
      }
    }
  }
}

function paintBlock(grid, sx, sy, w, h, tile) {
  for (let y = sy; y < sy + h; y += 1) {
    for (let x = sx; x < sx + w; x += 1) {
      if (x > 0 && y > 0 && x < COLS - 1 && y < ROWS - 1) {
        grid[y][x] = tile;
      }
    }
  }
}

function makeLevel(seed = levelSeed) {
  const rand = seededRandom(seed + level * 9973);
  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(0));

  for (let y = 0; y < ROWS; y += 1) {
    for (let x = 0; x < COLS; x += 1) {
      if (x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1) {
        grid[y][x] = 2;
      }
    }
  }

  const blockCount = 18 + Math.min(level, 6);
  for (let i = 0; i < blockCount; i += 1) {
    const w = rand() < 0.5 ? 2 : 3;
    const h = rand() < 0.5 ? 2 : 3;
    const sx = 2 + Math.floor(rand() * (COLS - w - 4));
    const sy = 3 + Math.floor(rand() * 18);
    paintBlock(grid, sx, sy, w, h, 1);
  }

  const laneCount = 5;
  for (let i = 0; i < laneCount; i += 1) {
    const horizontal = rand() < 0.5;
    const sx = 3 + Math.floor(rand() * 18);
    const sy = 5 + Math.floor(rand() * 14);
    if (horizontal) {
      paintBlock(grid, sx, sy, 4 + Math.floor(rand() * 3), 1, 1);
    } else {
      paintBlock(grid, sx, sy, 1, 4 + Math.floor(rand() * 3), 1);
    }
  }

  const steelCount = 3 + Math.floor(Math.min(level, 5) / 2);
  for (let i = 0; i < steelCount; i += 1) {
    const sx = 3 + Math.floor(rand() * 19);
    const sy = 4 + Math.floor(rand() * 12);
    paintBlock(grid, sx, sy, 2, 1, 2);
  }

  clearArea(grid, 1, 1, 3, 3);
  clearArea(grid, 11, 1, 4, 3);
  clearArea(grid, 22, 1, 3, 3);
  clearArea(grid, 11, 21, 4, 3);

  for (let y = 23; y <= 25; y += 1) {
    for (let x = 11; x <= 14; x += 1) {
      grid[y][x] = 1;
    }
  }
  grid[23][12] = 0;
  grid[23][13] = 0;
  grid[24][12] = 0;
  grid[24][13] = 0;
  grid[25][12] = 0;
  grid[25][13] = 0;
  clearArea(grid, 11, 22, 4, 1);

  return grid;
}

function newTank(type, x, y) {
  return {
    type,
    x,
    y,
    w: TANK,
    h: TANK,
    dir: type === "player" ? "up" : "down",
    speed: type === "player" ? 172 : 52 + level * 4,
    cooldown: 0,
    aiTimer: 0,
    hp: type === "player" ? 1 : level > 2 ? 2 : 1,
    invincible: type === "player" ? 2.6 : 0
  };
}

function resetGame() {
  clearProgress();
  score = 0;
  lives = 5;
  level = 1;
  levelSeed = randomSeed();
  retryCurrentLevelOnStart = false;
  startLevel();
}

function retryCurrentLevel() {
  lives = 5;
  retryCurrentLevelOnStart = false;
  startLevel();
  saveProgress();
}

function startLevel() {
  map = makeLevel();
  base.alive = true;
  player = newTank("player", 12.5 * TILE - TANK / 2, 22.5 * TILE);
  enemies = [];
  bullets = [];
  particles = [];
  enemiesRemaining = 4 + level;
  enemySpawnTimer = 0;
  gameOver = false;
  paused = false;
  message = "";
  updateHud();
  saveProgress();
}

function updateHud() {
  scoreValue.textContent = score;
  livesValue.textContent = lives;
  levelValue.textContent = level;
  enemyValue.textContent = enemiesRemaining + enemies.length;
  pauseButton.textContent = paused ? "继续" : "暂停";
}

function showOverlay(title, text, buttonText = "开始游戏") {
  overlay.querySelector(".overlay-title").textContent = title;
  overlay.querySelector(".overlay-text").textContent = text;
  startButton.textContent = buttonText;
  overlay.classList.remove("is-hidden");
}

function hideOverlay() {
  overlay.classList.add("is-hidden");
}

function solidTilesFor(rect) {
  const tiles = [];
  const minX = clamp(Math.floor(rect.x / TILE), 0, COLS - 1);
  const maxX = clamp(Math.floor((rect.x + rect.w - 1) / TILE), 0, COLS - 1);
  const minY = clamp(Math.floor(rect.y / TILE), 0, ROWS - 1);
  const maxY = clamp(Math.floor((rect.y + rect.h - 1) / TILE), 0, ROWS - 1);
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (map[y][x]) {
        tiles.push({ x, y, type: map[y][x], rect: { x: x * TILE, y: y * TILE, w: TILE, h: TILE } });
      }
    }
  }
  return tiles;
}

function collides(rect, tank) {
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > canvas.width || rect.y + rect.h > canvas.height) {
    return true;
  }
  if (solidTilesFor(rect).length > 0 || (base.alive && rectsOverlap(rect, base))) {
    return true;
  }
  const others = tank.type === "player" ? enemies : [player, ...enemies.filter((enemy) => enemy !== tank)];
  return others.some((other) => rectsOverlap(rect, other));
}

function moveTank(tank, dx, dy, dt) {
  if (dx === 0 && dy === 0) return;
  if (Math.abs(dx) > Math.abs(dy)) {
    tank.dir = dx > 0 ? "right" : "left";
    dy = 0;
  } else {
    tank.dir = dy > 0 ? "down" : "up";
    dx = 0;
  }

  const distance = tank.speed * dt;
  const next = { ...tank, x: tank.x + dx * distance, y: tank.y + dy * distance };
  next.x = Math.round(next.x * 100) / 100;
  next.y = Math.round(next.y * 100) / 100;
  if (!collides(next, tank)) {
    tank.x = next.x;
    tank.y = next.y;
  }
}

function shoot(tank) {
  if (tank.cooldown > 0) return;
  const dir = DIRS[tank.dir];
  bullets.push({
    owner: tank.type,
    x: tank.x + tank.w / 2 - BULLET / 2 + dir.x * 14,
    y: tank.y + tank.h / 2 - BULLET / 2 + dir.y * 14,
    w: BULLET,
    h: BULLET,
    dx: dir.x,
    dy: dir.y,
    speed: tank.type === "player" ? 390 : 300
  });
  tank.cooldown = tank.type === "player" ? 0.24 : 1.45;
}

function spawnEnemy() {
  if (enemiesRemaining <= 0 || enemies.length >= 2) return;
  for (const point of spawnPoints.sort(() => Math.random() - 0.5)) {
    const enemy = newTank("enemy", point.x + 2, point.y + 2);
    if (!collides(enemy, enemy)) {
      enemies.push(enemy);
      enemiesRemaining -= 1;
      burst(enemy.x + enemy.w / 2, enemy.y + enemy.h / 2, "#f1c84c", 10);
      break;
    }
  }
}

function burst(x, y, color, amount = 14) {
  for (let i = 0; i < amount; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 40 + Math.random() * 120;
    particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 0.45 + Math.random() * 0.3, color });
  }
}

function hitTile(bullet) {
  const tiles = solidTilesFor(bullet);
  if (tiles.length === 0) return false;
  for (const tile of tiles) {
    if (tile.type === 1) {
      map[tile.y][tile.x] = 0;
      burst(tile.x * TILE + TILE / 2, tile.y * TILE + TILE / 2, "#b86536", 5);
    } else {
      burst(bullet.x, bullet.y, "#b9c2ce", 4);
    }
  }
  return true;
}

function killPlayer() {
  if (player.invincible > 0 || gameOver) return;
  lives -= 1;
  saveProgress();
  burst(player.x + player.w / 2, player.y + player.h / 2, "#5fb6ff", 22);
  if (lives <= 0) {
    gameOver = true;
    running = false;
    retryCurrentLevelOnStart = true;
    saveProgress();
    showOverlay("任务失败", `第 ${level} 关继续，分数 ${score}`, "重试本关");
  } else {
    player = newTank("player", 12.5 * TILE - TANK / 2, 22.5 * TILE);
  }
}

function updateBullets(dt) {
  for (const bullet of bullets) {
    bullet.x += bullet.dx * bullet.speed * dt;
    bullet.y += bullet.dy * bullet.speed * dt;
  }

  bullets = bullets.filter((bullet) => {
    if (bullet.x < 0 || bullet.y < 0 || bullet.x > canvas.width || bullet.y > canvas.height) return false;
    if (hitTile(bullet)) return false;
    if (base.alive && rectsOverlap(bullet, base)) {
      base.alive = false;
      gameOver = true;
      running = false;
      retryCurrentLevelOnStart = true;
      saveProgress();
      burst(base.x + base.w / 2, base.y + base.h / 2, "#e35d4f", 36);
      showOverlay("基地被毁", `第 ${level} 关继续，分数 ${score}`, "重试本关");
      return false;
    }
    if (bullet.owner === "player") {
      const enemy = enemies.find((item) => rectsOverlap(bullet, item));
      if (enemy) {
        enemy.hp -= 1;
        burst(enemy.x + enemy.w / 2, enemy.y + enemy.h / 2, "#e35d4f", 16);
        if (enemy.hp <= 0) {
          enemies = enemies.filter((item) => item !== enemy);
          score += 100;
          saveProgress();
        }
        return false;
      }
    } else if (rectsOverlap(bullet, player)) {
      killPlayer();
      return false;
    }
    return true;
  });
}

function updatePlayer(dt) {
  player.cooldown = Math.max(0, player.cooldown - dt);
  player.invincible = Math.max(0, player.invincible - dt);

  let dx = 0;
  let dy = 0;
  if (keys.has("ArrowUp") || keys.has("KeyW") || touchKeys.has("up")) dy -= 1;
  if (keys.has("ArrowDown") || keys.has("KeyS") || touchKeys.has("down")) dy += 1;
  if (keys.has("ArrowLeft") || keys.has("KeyA") || touchKeys.has("left")) dx -= 1;
  if (keys.has("ArrowRight") || keys.has("KeyD") || touchKeys.has("right")) dx += 1;
  moveTank(player, dx, dy, dt);
  if (keys.has("Space") || touchKeys.has("fire")) shoot(player);
}

function updateEnemies(dt) {
  enemySpawnTimer -= dt;
  if (enemySpawnTimer <= 0) {
    spawnEnemy();
    enemySpawnTimer = Math.max(1.8, 3.2 - level * 0.1);
  }

  for (const enemy of enemies) {
    enemy.cooldown = Math.max(0, enemy.cooldown - dt);
    enemy.aiTimer -= dt;
    if (enemy.aiTimer <= 0) {
      const chaseBase = Math.random() < 0.22;
      if (chaseBase) {
        const cx = enemy.x + enemy.w / 2;
        const cy = enemy.y + enemy.h / 2;
        enemy.dir = Math.abs(cx - (base.x + base.w / 2)) > Math.abs(cy - base.y)
          ? (cx > base.x ? "left" : "right")
          : "down";
      } else {
        enemy.dir = ["up", "down", "left", "right"][Math.floor(Math.random() * 4)];
      }
      enemy.aiTimer = 0.45 + Math.random() * 0.9;
    }

    const dir = DIRS[enemy.dir];
    const beforeX = enemy.x;
    const beforeY = enemy.y;
    moveTank(enemy, dir.x, dir.y, dt);
    if (beforeX === enemy.x && beforeY === enemy.y) {
      enemy.aiTimer = 0;
    }

    const alignedWithPlayer = Math.abs(enemy.x - player.x) < 8 || Math.abs(enemy.y - player.y) < 8;
    const alignedWithBase = Math.abs(enemy.x - base.x) < 12 || Math.abs(enemy.y - base.y) < 12;
    if (Math.random() < 0.004 + level * 0.001 || (alignedWithPlayer && Math.random() < 0.45) || (alignedWithBase && Math.random() < 0.35)) {
      shoot(enemy);
    }
  }
}

function updateParticles(dt) {
  for (const particle of particles) {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vx *= 0.96;
    particle.vy *= 0.96;
    particle.life -= dt;
  }
  particles = particles.filter((particle) => particle.life > 0);
}

function update(dt) {
  if (!running || paused || gameOver) return;
  updatePlayer(dt);
  updateEnemies(dt);
  updateBullets(dt);
  updateParticles(dt);

  if (enemiesRemaining === 0 && enemies.length === 0) {
    level += 1;
    levelSeed = randomSeed();
    startLevel();
    saveProgress();
    showOverlay("关卡完成", `进入第 ${level} 关`, "继续战斗");
    running = false;
  }
  updateHud();
}

function drawGrid() {
  ctx.fillStyle = "#0a0d10";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "rgba(255,255,255,0.035)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= canvas.width; x += TILE) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y <= canvas.height; y += TILE) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }
}

function drawMap() {
  for (let y = 0; y < ROWS; y += 1) {
    for (let x = 0; x < COLS; x += 1) {
      const tile = map[y][x];
      if (!tile) continue;
      const px = x * TILE;
      const py = y * TILE;
      if (tile === 1) {
        ctx.fillStyle = "#9e4f2d";
        ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
        ctx.fillStyle = "#c46b39";
        ctx.fillRect(px + 3, py + 4, TILE - 6, 5);
        ctx.fillRect(px + 3, py + 17, TILE - 6, 5);
        ctx.fillStyle = "#63301f";
        ctx.fillRect(px + 14, py + 1, 4, TILE - 2);
      } else {
        ctx.fillStyle = "#77828f";
        ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
        ctx.fillStyle = "#aab3bd";
        ctx.fillRect(px + 5, py + 5, TILE - 10, TILE - 10);
        ctx.fillStyle = "#505a66";
        ctx.fillRect(px + 10, py + 10, TILE - 20, TILE - 20);
      }
    }
  }
}

function drawBase() {
  if (!base.alive) return;
  ctx.fillStyle = "#d8c071";
  ctx.fillRect(base.x + 8, base.y + 16, 48, 34);
  ctx.fillStyle = "#f3df93";
  ctx.beginPath();
  ctx.moveTo(base.x + 8, base.y + 16);
  ctx.lineTo(base.x + 32, base.y + 2);
  ctx.lineTo(base.x + 56, base.y + 16);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#6e5a2c";
  ctx.fillRect(base.x + 27, base.y + 28, 10, 22);
}

function drawTank(tank) {
  const cx = tank.x + tank.w / 2;
  const cy = tank.y + tank.h / 2;
  ctx.save();
  ctx.translate(cx, cy);
  const angle = { up: 0, right: Math.PI / 2, down: Math.PI, left: -Math.PI / 2 }[tank.dir];
  ctx.rotate(angle);
  const body = tank.type === "player" ? "#4ea5ff" : "#d9574a";
  const trim = tank.type === "player" ? "#9ed2ff" : "#ffb19d";

  if (tank.invincible > 0 && Math.floor(tank.invincible * 12) % 2 === 0) {
    ctx.globalAlpha = 0.45;
  }
  ctx.fillStyle = "#242a31";
  ctx.fillRect(-14, -14, 8, 28);
  ctx.fillRect(6, -14, 8, 28);
  ctx.fillStyle = body;
  ctx.fillRect(-10, -12, 20, 24);
  ctx.fillStyle = trim;
  ctx.fillRect(-6, -8, 12, 16);
  ctx.fillStyle = "#f6f2d7";
  ctx.fillRect(-3, -23, 6, 19);
  ctx.restore();
}

function drawBullets() {
  for (const bullet of bullets) {
    ctx.fillStyle = bullet.owner === "player" ? "#ffe07a" : "#ff7b66";
    ctx.fillRect(bullet.x, bullet.y, bullet.w, bullet.h);
  }
}

function drawParticles() {
  for (const particle of particles) {
    ctx.globalAlpha = clamp(particle.life * 2, 0, 1);
    ctx.fillStyle = particle.color;
    ctx.fillRect(particle.x, particle.y, 4, 4);
    ctx.globalAlpha = 1;
  }
}

function draw() {
  drawGrid();
  drawMap();
  drawBase();
  drawTank(player);
  for (const enemy of enemies) drawTank(enemy);
  drawBullets();
  drawParticles();

  if (paused && running) {
    ctx.fillStyle = "rgba(10, 13, 16, 0.55)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#f1c84c";
    ctx.font = "900 54px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("暂停", canvas.width / 2, canvas.height / 2);
  }
}

function frame(time) {
  const dt = Math.min(0.033, (time - lastTime) / 1000 || 0);
  lastTime = time;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

function begin() {
  if (gameOver && retryCurrentLevelOnStart) {
    retryCurrentLevel();
  } else if (gameOver || !player) {
    resetGame();
  }
  running = true;
  paused = false;
  hideOverlay();
  updateHud();
}

function togglePause() {
  if (!running || gameOver) return;
  paused = !paused;
  updateHud();
}

window.addEventListener("keydown", (event) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) {
    event.preventDefault();
  }
  if (event.code === "KeyP") {
    togglePause();
    return;
  }
  keys.add(event.code);
});

window.addEventListener("keyup", (event) => {
  keys.delete(event.code);
});

document.querySelectorAll("[data-touch]").forEach((button) => {
  const action = button.dataset.touch;
  const press = (event) => {
    event.preventDefault();
    touchKeys.add(action);
  };
  const release = (event) => {
    event.preventDefault();
    touchKeys.delete(action);
  };
  button.addEventListener("pointerdown", press);
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("pointerleave", release);
});

startButton.addEventListener("click", begin);
pauseButton.addEventListener("click", togglePause);
restartButton.addEventListener("click", () => {
  resetGame();
  begin();
});
shareButton.addEventListener("click", openShareDialog);
closeShareButton.addEventListener("click", closeShareDialog);
copyShareButton.addEventListener("click", copyShareUrl);
nativeShareButton.addEventListener("click", nativeShareUrl);
shareUrlInput.addEventListener("input", updateShareQr);
shareDialog.addEventListener("click", (event) => {
  if (event.target === shareDialog) closeShareDialog();
});
window.addEventListener("keydown", (event) => {
  if (event.code === "Escape" && !shareDialog.classList.contains("is-hidden")) {
    closeShareDialog();
  }
});

const restored = loadProgress();
if (!restored) resetGame();
running = false;
showOverlay("坦克大战", restored ? `继续第 ${level} 关，分数 ${score}` : message, restored ? "继续游戏" : "开始游戏");
requestAnimationFrame(frame);
