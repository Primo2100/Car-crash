// ============================================================
//  AUTOFAHRER – Haupt-Spiellogik
// ============================================================

// --- Service Worker registrieren ---
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('./sw.js').catch(() => {})
  );
}

// ============================================================
//  HILFSFUNKTIONEN
// ============================================================
const $ = id => document.getElementById(id);

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $(id).classList.add('active');
}

function fmtDist(m) { return Math.floor(m) + ' m'; }
function fmtSpeed(s) { return Math.round(s) + ' km/h'; }

// ============================================================
//  HIGHSCORE
// ============================================================
let highscore = parseInt(localStorage.getItem('hs') || '0', 10);

function saveHighscore(val) {
  if (val > highscore) {
    highscore = val;
    localStorage.setItem('hs', highscore);
    return true;
  }
  return false;
}

function updateHighscoreDisplays() {
  $('start-highscore').textContent = fmtDist(highscore);
  $('hud-highscore').textContent   = fmtDist(highscore);
}
updateHighscoreDisplays();

// ============================================================
//  CANVAS & KONTEXT
// ============================================================
const canvas = $('game-canvas');
const ctx    = canvas.getContext('2d');

let W, H, LANE_W, LANE_CENTERS, ROAD_LEFT, ROAD_RIGHT;

function resize() {
  W = canvas.width  = window.innerWidth;
  H = canvas.height = window.innerHeight;

  // Straße nimmt 90 % der Breite ein, max 480 px
  const roadW  = Math.min(W * 0.9, 480);
  ROAD_LEFT    = (W - roadW) / 2;
  ROAD_RIGHT   = ROAD_LEFT + roadW;
  LANE_W       = roadW / 3;
  LANE_CENTERS = [0, 1, 2].map(i => ROAD_LEFT + LANE_W * i + LANE_W / 2);
}
resize();
window.addEventListener('resize', resize);

// ============================================================
//  SPIELZUSTAND
// ============================================================
let state = 'idle'; // 'idle' | 'running' | 'dead'

// Straßenmarkierung
let markOffset = 0;

// Spieler-Auto
const player = {
  lane: 1,          // 0=links, 1=mitte, 2=rechts
  targetLane: 1,
  x: 0, y: 0,       // wird in reset() gesetzt
  w: 0, h: 0,
  animX: 0,         // für weichen Spurwechsel (interpoliert)
};

// Container / Hindernisse
let obstacles = [];

// Spielstatistik
let distance = 0;       // Meter
let speed    = 60;      // km/h (Anzeigewert)
let gameSpeed = 3;      // Pixel/Frame Grundgeschwindigkeit
let maxSpeed  = 60;
let frameCount = 0;
let spawnTimer = 0;
let spawnInterval = 90; // Frames zwischen Spawns
let lastTime = 0;
let animId = null;

// ============================================================
//  RESET
// ============================================================
function resetGame() {
  player.lane       = 1;
  player.targetLane = 1;
  player.w          = LANE_W * 0.52;
  player.h          = player.w * 1.7;
  player.animX      = LANE_CENTERS[1];
  player.x          = LANE_CENTERS[1] - player.w / 2;
  player.y          = H - player.h - 60;

  obstacles    = [];
  distance     = 0;
  speed        = 60;
  maxSpeed     = 60;
  gameSpeed    = 3;
  frameCount   = 0;
  spawnTimer   = 0;
  spawnInterval = 90;
  markOffset   = 0;

  $('hud-distance').textContent = fmtDist(0);
  $('hud-speed').textContent    = fmtSpeed(60);
  updateHighscoreDisplays();
}

// ============================================================
//  OBSTACLES
// ============================================================
function spawnObstacle() {
  // Wähle 1–2 zufällige Spuren, mindestens eine frei lassen
  const lanes = [0, 1, 2];
  shuffle(lanes);
  const count = Math.random() < 0.4 ? 2 : 1;
  const chosen = lanes.slice(0, count);

  const cw = LANE_W * 0.60;
  const ch = cw * 0.65;

  chosen.forEach(lane => {
    obstacles.push({
      lane,
      x: LANE_CENTERS[lane] - cw / 2,
      y: -ch - Math.random() * 60,
      w: cw, h: ch,
    });
  });
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

// ============================================================
//  KOLLISIONSERKENNUNG
// ============================================================
function checkCollision() {
  const px = player.animX - player.w / 2;
  const py = player.y;
  const pw = player.w;
  const ph = player.h;
  const margin = pw * 0.15; // etwas Toleranz

  for (const ob of obstacles) {
    if (
      px + margin < ob.x + ob.w - margin &&
      px + pw - margin > ob.x + margin   &&
      py + margin < ob.y + ob.h          &&
      py + ph > ob.y + margin
    ) return true;
  }
  return false;
}

// ============================================================
//  SPIELENDE
// ============================================================
function triggerGameOver() {
  state = 'dead';
  cancelAnimationFrame(animId);

  const dist = Math.floor(distance);
  const isNew = saveHighscore(dist);

  $('result-distance').textContent  = fmtDist(dist);
  $('result-speed').textContent     = fmtSpeed(maxSpeed);
  $('result-highscore').textContent = fmtDist(highscore);
  $('new-record').classList.toggle('hidden', !isNew);

  // Kurze Verzögerung für dramatischen Effekt
  setTimeout(() => showScreen('screen-gameover'), 600);
}

// ============================================================
//  ZEICHNEN
// ============================================================

// Farben
const C = {
  sky:        '#0d1b2a',
  roadSide:   '#2d4a22',
  road:       '#2c2c34',
  roadLine:   '#3a3a45',
  laneMarkW:  '#f5f5dc',
  laneMarkY:  '#e8c848',
  carBody:    '#e94560',
  carRoof:    '#c0392b',
  carWindow:  '#88ccff',
  carWheel:   '#1a1a2e',
  carWheelRim:'#888',
  carLight:   '#fffacd',
  carTail:    '#ff3333',
  contBody:   '#e67e22',
  contTop:    '#d35400',
  contStripe: '#ecf0f1',
  contDetail: '#c0392b',
};

function drawBackground() {
  // Himmel-Streifen oben
  ctx.fillStyle = C.sky;
  ctx.fillRect(0, 0, W, H * 0.08);

  // Seitenstreifen
  ctx.fillStyle = C.roadSide;
  ctx.fillRect(0, H * 0.08, ROAD_LEFT, H);
  ctx.fillRect(ROAD_RIGHT, H * 0.08, W - ROAD_RIGHT, H);

  // Asphalt
  ctx.fillStyle = C.road;
  ctx.fillRect(ROAD_LEFT, H * 0.08, ROAD_RIGHT - ROAD_LEFT, H);

  // Seitenmarkierungen (gelb)
  ctx.fillStyle = C.laneMarkY;
  ctx.fillRect(ROAD_LEFT,       H * 0.08, 6, H);
  ctx.fillRect(ROAD_RIGHT - 6,  H * 0.08, 6, H);
}

function drawLaneMarkings() {
  const dashH = 60, gap = 40, total = dashH + gap;
  ctx.fillStyle = C.laneMarkW;

  for (let i = 1; i <= 2; i++) {
    const x = ROAD_LEFT + LANE_W * i - 3;
    let y = (markOffset % total) - total;
    while (y < H) {
      ctx.fillRect(x, y, 6, dashH);
      y += total;
    }
  }
}

function drawContainer(ob) {
  const { x, y, w, h } = ob;
  const r = 4;

  // Hauptkörper mit abgerundeten Ecken
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = C.contBody;
  ctx.fill();

  // Dach
  ctx.beginPath();
  ctx.roundRect(x, y, w, h * 0.18, [r, r, 0, 0]);
  ctx.fillStyle = C.contTop;
  ctx.fill();

  // Vertikale Rippen
  const ribs = 4;
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 2;
  for (let i = 1; i < ribs; i++) {
    const rx = x + (w / ribs) * i;
    ctx.beginPath();
    ctx.moveTo(rx, y + h * 0.2);
    ctx.lineTo(rx, y + h * 0.95);
    ctx.stroke();
  }

  // Gefahrstreifen unten
  const stripeH = h * 0.12;
  const stripeW = w / 6;
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 === 0 ? C.contDetail : C.contStripe;
    ctx.fillRect(x + stripeW * i, y + h - stripeH, stripeW, stripeH);
  }

  // Türumriss
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + w * 0.08, y + h * 0.25, w * 0.38, h * 0.6);
  ctx.strokeRect(x + w * 0.54, y + h * 0.25, w * 0.38, h * 0.6);
}

function drawPlayerCar() {
  const cx = player.animX;
  const cy = player.y + player.h / 2;
  const pw = player.w;
  const ph = player.h;
  const x  = cx - pw / 2;
  const y  = player.y;

  // Schatten
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur  = 16;
  ctx.shadowOffsetY = 6;

  // Karosserie
  ctx.beginPath();
  ctx.roundRect(x, y + ph * 0.1, pw, ph * 0.8, 6);
  ctx.fillStyle = C.carBody;
  ctx.fill();

  // Dach/Kabine
  ctx.beginPath();
  ctx.roundRect(x + pw * 0.12, y, pw * 0.76, ph * 0.5, [8, 8, 4, 4]);
  ctx.fillStyle = C.carRoof;
  ctx.fill();
  ctx.restore();

  // Windschutzscheibe
  ctx.beginPath();
  ctx.roundRect(x + pw * 0.18, y + ph * 0.04, pw * 0.64, ph * 0.22, 4);
  ctx.fillStyle = C.carWindow;
  ctx.globalAlpha = 0.85;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Heckscheibe
  ctx.beginPath();
  ctx.roundRect(x + pw * 0.20, y + ph * 0.30, pw * 0.60, ph * 0.16, 3);
  ctx.fillStyle = C.carWindow;
  ctx.globalAlpha = 0.6;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Scheinwerfer vorne
  [[x + pw*0.1, y + ph*0.08], [x + pw*0.7, y + ph*0.08]].forEach(([lx, ly]) => {
    ctx.beginPath();
    ctx.ellipse(lx, ly, pw * 0.12, ph * 0.04, 0, 0, Math.PI * 2);
    ctx.fillStyle = C.carLight;
    ctx.fill();
  });

  // Rücklichter
  [[x + pw*0.08, y + ph*0.82], [x + pw*0.72, y + ph*0.82]].forEach(([lx, ly]) => {
    ctx.beginPath();
    ctx.ellipse(lx, ly, pw * 0.14, ph * 0.04, 0, 0, Math.PI * 2);
    ctx.fillStyle = C.carTail;
    ctx.fill();
  });

  // Räder
  const wheels = [
    [x - pw*0.04, y + ph*0.18],
    [x + pw*0.88, y + ph*0.18],
    [x - pw*0.04, y + ph*0.68],
    [x + pw*0.88, y + ph*0.68],
  ];
  wheels.forEach(([wx, wy]) => {
    const wr = pw * 0.14, wh = ph * 0.14;
    ctx.beginPath();
    ctx.ellipse(wx, wy, wr, wh, 0, 0, Math.PI * 2);
    ctx.fillStyle = C.carWheel;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(wx, wy, wr * 0.5, wh * 0.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = C.carWheelRim;
    ctx.fill();
  });
}

// Crash-Effekt (rotes Flash)
let flashAlpha = 0;

function drawFlash() {
  if (flashAlpha <= 0) return;
  ctx.fillStyle = `rgba(220,30,30,${flashAlpha})`;
  ctx.fillRect(0, 0, W, H);
  flashAlpha -= 0.05;
}

// ============================================================
//  SPIELSCHLEIFE
// ============================================================
function gameLoop(ts) {
  if (state !== 'running') return;
  animId = requestAnimationFrame(gameLoop);

  const dt = Math.min(ts - lastTime, 50); // cap bei 50ms (20fps min)
  lastTime = ts;
  frameCount++;

  // Geschwindigkeit steigern alle 8 Sekunden
  const speedFactor = 1 + (distance / 800) * 0.6;
  gameSpeed  = 3 * speedFactor;
  speed      = 60 * speedFactor;
  maxSpeed   = Math.max(maxSpeed, speed);
  if (frameCount % 5 === 0) spawnInterval = Math.max(45, 90 - Math.floor(distance / 120));

  // Straßenmarkierung animieren
  markOffset += gameSpeed;

  // Hindernisse bewegen
  obstacles.forEach(ob => ob.y += gameSpeed * 1.05);
  obstacles = obstacles.filter(ob => ob.y < H + 200);

  // Hindernis spawnen
  spawnTimer++;
  if (spawnTimer >= spawnInterval) {
    spawnObstacle();
    spawnTimer = 0;
  }

  // Spurwechsel animieren (weich)
  const targetX = LANE_CENTERS[player.targetLane];
  const diff     = targetX - player.animX;
  player.animX  += diff * 0.18;
  player.lane    = player.targetLane; // für Kollision wichtig

  // Distanz
  distance += gameSpeed * 0.04;

  // HUD aktualisieren
  $('hud-distance').textContent = fmtDist(distance);
  $('hud-speed').textContent    = fmtSpeed(speed);
  if (Math.floor(distance) > highscore) {
    $('hud-highscore').textContent = fmtDist(Math.floor(distance));
  }

  // Kollision prüfen
  if (checkCollision()) {
    flashAlpha = 0.7;
    triggerGameOver();
  }

  // Zeichnen
  ctx.clearRect(0, 0, W, H);
  drawBackground();
  drawLaneMarkings();
  obstacles.forEach(drawContainer);
  drawPlayerCar();
  drawFlash();
}

// ============================================================
//  STEUERUNG
// ============================================================
function moveLeft() {
  if (state !== 'running') return;
  if (player.targetLane > 0) player.targetLane--;
}
function moveRight() {
  if (state !== 'running') return;
  if (player.targetLane < 2) player.targetLane++;
}

// Tastatur
document.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft'  || e.key === 'a' || e.key === 'A') moveLeft();
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') moveRight();
});

// Touch-Zonen
$('touch-left').addEventListener('touchstart', e => {
  e.preventDefault();
  $('touch-left').classList.add('pressed');
  moveLeft();
}, { passive: false });
$('touch-left').addEventListener('touchend', () =>
  $('touch-left').classList.remove('pressed'));

$('touch-right').addEventListener('touchstart', e => {
  e.preventDefault();
  $('touch-right').classList.add('pressed');
  moveRight();
}, { passive: false });
$('touch-right').addEventListener('touchend', () =>
  $('touch-right').classList.remove('pressed'));

// Swipe (ganzer Bildschirm)
let touchStartX = null;
document.addEventListener('touchstart', e => {
  if (e.target.closest('.touch-zone')) return;
  touchStartX = e.touches[0].clientX;
}, { passive: true });
document.addEventListener('touchend', e => {
  if (touchStartX === null) return;
  const dx = e.changedTouches[0].clientX - touchStartX;
  if (Math.abs(dx) > 30) {
    if (dx < 0) moveLeft(); else moveRight();
  }
  touchStartX = null;
}, { passive: true });

// ============================================================
//  BUTTONS
// ============================================================
function startGame() {
  resetGame();
  showScreen('screen-game');
  state    = 'running';
  lastTime = performance.now();
  animId   = requestAnimationFrame(gameLoop);
}

$('btn-start').addEventListener('click', startGame);
$('btn-restart').addEventListener('click', startGame);
$('btn-menu').addEventListener('click', () => {
  state = 'idle';
  cancelAnimationFrame(animId);
  updateHighscoreDisplays();
  showScreen('screen-start');
});
