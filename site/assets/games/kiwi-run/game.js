/* きうい走 〜ガラクタ通り大爆走〜  (c) きうい  — plain canvas, no external files */
(() => {
'use strict';
const W = 960, H = 540, GY = 440;            // logical size, ground line
const $ = id => document.getElementById(id);
const stage = $('kc-stage'), cv = $('kc-canvas'), ctx = cv.getContext('2d');
const titleP = $('kc-title'), overP = $('kc-over'), pauseP = $('kc-paused');
const muteB = $('kc-mute'), pauseB = $('kc-pause'), fullB = $('kc-full');
const BEST_KEY = 'kiwi-run-best';
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

let best = 0;
try { best = +localStorage.getItem(BEST_KEY) || 0; } catch (e) { /* storage blocked */ }

/* ---------- sizing ---------- */
function resize() {
  const r = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(cv.clientWidth * r)), h = Math.max(1, Math.round(cv.clientHeight * r));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  ctx.setTransform(w / W, 0, 0, h / H, 0, 0);
}
new ResizeObserver(resize).observe(cv);

/* ---------- audio (tiny synth) ---------- */
let ac = null, master = null, muted = false, bgmOn = false, nextNote = 0, step = 0;
try { muted = localStorage.getItem('kiwi-run-mute') === '1'; } catch (e) {}
function audio() {
  if (!ac) {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return null;
    ac = new A(); master = ac.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ac.destination);
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
function tone(f, d, type = 'square', vol = 0.15, slide = 0, at = 0) {
  if (!ac || muted) return;
  const t = (at || ac.currentTime), o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + d + 0.02);
}
const sfx = {
  jump: () => tone(420, 0.16, 'square', 0.12, 380),
  jump2: () => tone(620, 0.16, 'square', 0.12, 500),
  kiwi: () => { tone(988, 0.07, 'square', 0.09); tone(1319, 0.12, 'square', 0.09, 0, ac && ac.currentTime + 0.06); },
  crash: () => { tone(220, 0.45, 'sawtooth', 0.18, -170); tone(90, 0.5, 'triangle', 0.2, -40); },
  best: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.14, 'square', 0.1, 0, ac && ac.currentTime + i * 0.09)),
};
// cheerful original loop: C-major-ish, 8th notes
const MEL = [72, 76, 79, 76, 74, 77, 81, 77, 72, 76, 79, 84, 83, 79, 76, 74, 69, 72, 76, 72, 71, 74, 77, 74, 72, 76, 79, 76, 74, 71, 67, 0];
const BAS = [48, 48, 53, 53, 45, 45, 43, 43];
const hz = n => 440 * 2 ** ((n - 69) / 12);
function bgmTick() {
  if (!ac || !bgmOn || muted) return;
  const spb = 60 / (150 + Math.min(40, speed / 25)) / 2;
  while (nextNote < ac.currentTime + 0.12) {
    if (nextNote < ac.currentTime - 0.2) nextNote = ac.currentTime;
    const m = MEL[step % MEL.length];
    if (m) tone(hz(m), spb * 0.9, 'square', 0.045, 0, nextNote);
    if (step % 4 === 0) tone(hz(BAS[(step / 4 | 0) % BAS.length]), spb * 3.5, 'triangle', 0.12, 0, nextNote);
    if (step % 2 === 1) tone(8000, 0.03, 'square', 0.012, -6000, nextNote);
    nextNote += spb; step++;
  }
}
function setMute(m) {
  muted = m; muteB.setAttribute('aria-pressed', String(m)); muteB.textContent = m ? '音：オフ' : '音：オン';
  if (master) master.gain.value = m ? 0 : 0.5;
  try { localStorage.setItem('kiwi-run-mute', m ? '1' : '0'); } catch (e) {}
}
setMute(muted);

/* ---------- world ---------- */
let state = 'title', t = 0, speed = 0, dist = 0, kiwis = 0, nextSpawn = 0, shake = 0, crashT = 0, newBest = false;
const P = { x: 220, y: GY, vy: 0, jumps: 0, ground: true, coyote: 0, buffer: 0, hold: false, rot: 0, crank: 0, falling: false };
let obs = [], holes = [], items = [], parts = [], popups = [];
const scen = { far: [], mid: [], near: [] };

function initScenery() {
  scen.mid = []; scen.near = []; let x = 0;
  while (x < W * 2.2) { const w = rnd(70, 140); scen.mid.push({ x, w, h: rnd(90, 210), c: pick(['#6d8f84', '#7f9c8d', '#5e7f78', '#8aa596']), win: Math.random() < 0.8, s: (Math.random() * 5) | 0 }); x += w + rnd(4, 24); }
  x = 60; while (x < W * 2) { scen.near.push({ x, k: pick(['pole', 'pole', 'vend', 'tree', 'sign']) }); x += rnd(160, 300); }
}
function reset() {
  t = 0; speed = 380; dist = 0; kiwis = 0; nextSpawn = 700; shake = 0; crashT = 0; newBest = false;
  Object.assign(P, { y: GY, vy: 0, jumps: 0, ground: true, coyote: 0, buffer: 0, hold: false, rot: 0, falling: false });
  obs = []; holes = []; items = []; parts = []; popups = [];
  initScenery();
}
initScenery(); speed = 160;

/* obstacle shapes: x = left, w, h, flying y (top) */
const TYPES = {
  cone: { w: 30, h: 42 },
  box: { w: 52, h: 56 },
  pile: { w: 58, h: 108 },
  crow: { w: 46, h: 28, fly: true },
};
function onHole(x0, x1) { return holes.some(h => x1 > h.x - 30 && x0 < h.x + h.w + 30); }
function kiwiArc(x, n, base, height) {
  for (let i = 0; i < n; i++) { const u = n > 1 ? i / (n - 1) : .5; items.push({ x: x + i * 44, y: base - Math.sin(u * Math.PI) * height, r: 14, got: false, bob: i * .5 }); }
}
function spawn() {
  const lvl = clamp((speed - 380) / 420, 0, 1); // 0..1 difficulty
  const roll = Math.random(), x = W + 60;
  if (roll < 0.16 + lvl * 0.1 && dist > 15) {
    const w = rnd(110, 150 + lvl * 60); holes.push({ x, w });
    kiwiArc(x - 20, 5, GY - 70, 120);
  } else if (roll < 0.32 && dist > 40) {
    obs.push({ k: 'crow', x, y: GY - rnd(178, 200), ...TYPES.crow, ph: rnd(0, 6), vx: rnd(40, 90) });
    kiwiArc(x - 30, 4, GY - 28, 0);
  } else if (roll < 0.45 + lvl * 0.1 && dist > 60) {
    obs.push({ k: 'pile', x, y: GY - TYPES.pile.h, ...TYPES.pile });
    kiwiArc(x - 60, 5, GY - 140, 90);
  } else {
    const k = Math.random() < 0.55 ? 'cone' : 'box';
    obs.push({ k, x, y: GY - TYPES[k].h, ...TYPES[k] });
    if (Math.random() < 0.45 + lvl * 0.3) { const k2 = pick(['cone', 'box']); obs.push({ k: k2, x: x + TYPES[k].w + rnd(8, 30), y: GY - TYPES[k2].h, ...TYPES[k2] }); }
    if (Math.random() < 0.7) kiwiArc(x - 40, 4, GY - 90, 70);
  }
  if (Math.random() < 0.35) kiwiArc(x + 260, pick([3, 4, 5]), GY - 30, 0);
  nextSpawn = speed * rnd(0.85, 1.5 - lvl * 0.4) + 220;
}

/* ---------- input ---------- */
function press() {
  if (state === 'play') { P.buffer = 0.12; P.hold = true; tryJump(); }
}
function release() { P.hold = false; if (state === 'play' && P.vy < -380) P.vy = -380; }
function tryJump() {
  if (P.buffer <= 0 || P.falling) return;
  if (P.ground || P.coyote > 0) { P.vy = -930; P.jumps = 1; P.ground = false; P.coyote = 0; P.buffer = 0; sfx.jump(); dust(8); }
  else if (P.jumps < 2) { P.vy = -820; P.jumps = 2; P.buffer = 0; sfx.jump2(); ring(); }
}
const JUMP_KEYS = new Set(['Space', 'ArrowUp', 'KeyW', 'KeyZ']);
addEventListener('keydown', e => {
  if (JUMP_KEYS.has(e.code)) {
    e.preventDefault(); audio();
    if (e.repeat) return;
    if (state === 'title' || state === 'over') { if (state === 'over' && crashT < 0.9) return; start(); return; }
    if (state === 'pause') { resume(); return; }
    press();
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    if (state === 'play') pause(); else if (state === 'pause') resume();
  } else if (e.code === 'KeyM') setMute(!muted);
});
addEventListener('keyup', e => { if (JUMP_KEYS.has(e.code)) release(); });
cv.addEventListener('pointerdown', e => {
  e.preventDefault(); audio();
  if (state === 'play') press(); else if (state === 'pause') resume();
});
addEventListener('pointerup', release);
addEventListener('pointercancel', release);
cv.addEventListener('contextmenu', e => e.preventDefault());
$('kc-start').addEventListener('click', () => { audio(); start(); });
$('kc-retry').addEventListener('click', () => { audio(); start(); });
$('kc-resume').addEventListener('click', () => { audio(); resume(); });
muteB.addEventListener('click', () => { audio(); setMute(!muted); });
pauseB.addEventListener('click', () => { if (state === 'play') pause(); else if (state === 'pause') resume(); });
fullB.addEventListener('click', () => {
  try {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (stage.requestFullscreen) stage.requestFullscreen().catch(() => {});
  } catch (e) {}
});
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') pause(); });
addEventListener('blur', () => { if (state === 'play') pause(); });

function show(p) { for (const el of [titleP, overP, pauseP]) el.hidden = el !== p; pauseB.hidden = state !== 'play' && state !== 'pause'; }
function start() { reset(); state = 'play'; show(null); bgmOn = true; if (ac) nextNote = ac.currentTime + 0.05; cv.focus(); }
function pause() { state = 'pause'; bgmOn = false; show(pauseP); $('kc-resume').focus(); }
function resume() { state = 'play'; show(null); bgmOn = true; if (ac) nextNote = ac.currentTime + 0.05; last = performance.now(); cv.focus(); }
function score() { return Math.floor(dist) + kiwis * 10; }
function crash() {
  if (state !== 'play') return;
  state = 'crash'; crashT = 0; bgmOn = false; shake = 14; sfx.crash(); P.vy = -520; P.falling = true;
  for (let i = 0; i < 18; i++) parts.push({ x: P.x, y: P.y - 50, vx: rnd(-260, 260), vy: rnd(-420, -80), life: rnd(.5, 1), c: pick(['#ffe36e', '#fff', '#a6c967']), s: rnd(3, 7), star: true });
}
function gameOver() {
  state = 'over';
  const s = score(); newBest = s > best;
  if (newBest) { best = s; try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) {} sfx.best(); }
  $('kc-score').textContent = s.toLocaleString('ja-JP');
  $('kc-detail').textContent = `走ったきょり ${Math.floor(dist).toLocaleString('ja-JP')} m ・ キウイ ${kiwis} こ`;
  $('kc-best').textContent = newBest ? 'じこベスト更新！' : `じこベスト ${best.toLocaleString('ja-JP')}`;
  $('kc-best').classList.toggle('is-new', newBest);
  const text = `きうい走で ${s.toLocaleString('ja-JP')} 点！（${Math.floor(dist)}m・キウイ${kiwis}こ）\n#きうい走`;
  $('kc-share').href = 'https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(location.protocol === 'https:' && /pages\.dev$/.test(location.hostname) ? location.href.split('#')[0] : 'https://kiwi-garakuta.pages.dev/games/kiwi-run/');
  show(overP); $('kc-retry').focus();
}

/* ---------- particles ---------- */
function dust(n) { for (let i = 0; i < n; i++) parts.push({ x: P.x - 30 + rnd(-6, 6), y: GY - 3, vx: rnd(-160, -40), vy: rnd(-90, -10), life: rnd(.25, .5), c: 'rgba(120,110,95,.55)', s: rnd(3, 6) }); }
function ring() { for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; parts.push({ x: P.x, y: P.y - 30, vx: Math.cos(a) * 180, vy: Math.sin(a) * 180, life: .35, c: '#d9f28a', s: 4 }); } }

/* ---------- update ---------- */
function update(dt) {
  t += dt;
  if (state === 'title' || state === 'pause' || state === 'over') {
    if (state !== 'pause') scroll(dt * 160);
    if (state === 'over') crashT += dt;
    return;
  }
  if (state === 'crash') {
    crashT += dt; P.vy += 2200 * dt; P.y += P.vy * dt; P.rot += dt * 9; speed *= Math.pow(0.08, dt);
    scroll(speed * dt); stepParts(dt);
    if (crashT > 1.0) { crashT = 0; gameOver(); }
    return;
  }
  speed = Math.min(900, speed + dt * (speed < 600 ? 9 : 4.5));
  const dx = speed * dt; dist += dx / 40; scroll(dx);
  nextSpawn -= dx; if (nextSpawn <= 0) spawn();

  // player physics
  P.buffer -= dt; P.coyote -= dt;
  const g = P.hold && P.vy < 0 ? 2100 : 3000;
  P.vy += g * dt; P.y += P.vy * dt;
  const overHole = holes.some(h => P.x - 14 > h.x && P.x + 14 < h.x + h.w);
  if (!P.falling && P.y >= GY && !overHole) {
    if (!P.ground) { dust(6); P.rot = 0; }
    P.y = GY; P.vy = 0; P.ground = true; P.jumps = 0;
    if (P.buffer > 0) tryJump();
  } else if (P.y < GY || overHole) {
    if (P.ground) P.coyote = 0.09;
    P.ground = false;
  }
  if (overHole && P.y > GY + 8) P.falling = true;
  if (P.y > GY + 90) { P.y = GY + 90; crash(); return; }
  P.rot = P.ground ? 0 : clamp(P.vy / 3000, -0.25, 0.3);
  P.crank += dt * (10 + speed / 60);
  if (P.ground && Math.random() < dt * 14) dust(1);

  // collisions
  const px0 = P.x - 30, px1 = P.x + 36, py0 = P.y - 104, py1 = P.y - 4;
  for (const o of obs) {
    if (o.k === 'crow') { o.x -= o.vx * dt; o.yy = o.y + Math.sin(t * 6 + o.ph) * 8; }
    const oy = o.k === 'crow' ? o.yy : o.y, m = 6;
    if (px1 > o.x + m && px0 < o.x + o.w - m && py1 > oy + m && py0 < oy + o.h - (o.k === 'crow' ? 4 : 0)) { crash(); return; }
  }
  for (const it of items) {
    if (it.got) continue;
    const iy = it.y + Math.sin(t * 4 + it.bob) * 4;
    if (it.x > px0 - it.r && it.x < px1 + it.r && iy > py0 - it.r && iy < py1 + it.r) {
      it.got = true; kiwis++; sfx.kiwi();
      popups.push({ x: it.x, y: iy, life: .6, txt: '+10' });
      for (let i = 0; i < 6; i++) parts.push({ x: it.x, y: iy, vx: rnd(-120, 120), vy: rnd(-160, 40), life: .4, c: '#c8e86b', s: 3 });
    }
  }
  stepParts(dt);
}
function scroll(dx) {
  for (const a of [obs, holes, items]) for (const o of a) o.x -= dx;
  obs = obs.filter(o => o.x + o.w > -80); holes = holes.filter(h => h.x + h.w > -80); items = items.filter(i => i.x > -40 && !(i.got && i.x < 0));
  for (const b of scen.mid) { b.x -= dx * 0.35; }
  const lastM = scen.mid[scen.mid.length - 1];
  while (scen.mid[0] && scen.mid[0].x + scen.mid[0].w < 0) scen.mid.shift();
  if (lastM && lastM.x + lastM.w < W * 1.6) { const w = rnd(70, 140); scen.mid.push({ x: lastM.x + lastM.w + rnd(4, 24), w, h: rnd(90, 210), c: pick(['#6d8f84', '#7f9c8d', '#5e7f78', '#8aa596']), win: Math.random() < .8, s: (Math.random() * 5) | 0 }); }
  for (const n of scen.near) n.x -= dx * 0.8;
  while (scen.near[0] && scen.near[0].x < -80) scen.near.shift();
  const lastN = scen.near[scen.near.length - 1];
  if (!lastN || lastN.x < W + 100) scen.near.push({ x: (lastN ? lastN.x : W) + rnd(160, 300), k: pick(['pole', 'pole', 'vend', 'tree', 'sign']) });
  scen.farX = (scen.farX || 0) + dx * 0.12;
  scen.roadX = (scen.roadX || 0) + dx;
}
function stepParts(dt) {
  for (const p of parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 600 * dt; p.life -= dt; }
  parts = parts.filter(p => p.life > 0);
  for (const p of popups) { p.y -= 60 * dt; p.life -= dt; }
  popups = popups.filter(p => p.life > 0);
}

/* ---------- drawing ---------- */
// sky palettes cycle with distance: 朝 → 昼 → 夕方 → 夜
const SKY = [
  ['#ffd9a8', '#bfe6f2', '#fff2c6'], ['#7cc8ef', '#d8f1fb', '#fffbe0'],
  ['#f08a5d', '#ffcf8a', '#ffe3a3'], ['#1d2a55', '#46507f', '#f6f0c4'],
];
function mix(a, b, u) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const c = [16, 8, 0].map(s => Math.round(lerp((pa >> s) & 255, (pb >> s) & 255, u)));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
function skyPhase() {
  const cyc = (dist / 600) % 4, i = Math.floor(cyc), u = cyc - i, s = u < .75 ? 0 : (u - .75) / .25;
  const a = SKY[i], b = SKY[(i + 1) % 4];
  return { top: mix(a[0], b[0], s), bot: mix(a[1], b[1], s), sun: mix(a[2], b[2], s), night: (i === 3 ? 1 - s : i === 2 ? s : 0) };
}
function draw() {
  const sk = skyPhase();
  ctx.save();
  if (shake > 0) { ctx.translate(rnd(-shake, shake), rnd(-shake, shake)); shake *= 0.88; if (shake < .5) shake = 0; }
  const g = ctx.createLinearGradient(0, 0, 0, GY);
  g.addColorStop(0, sk.top); g.addColorStop(1, sk.bot);
  ctx.fillStyle = g; ctx.fillRect(-20, -20, W + 40, GY + 20);
  // stars
  if (sk.night > 0) { ctx.fillStyle = `rgba(255,255,230,${sk.night * .9})`; for (let i = 0; i < 40; i++) { const sx = (i * 197 + 37) % W, sy = (i * 83 + 11) % 220; ctx.fillRect(sx, sy, 2, 2); } }
  // sun / moon
  ctx.fillStyle = sk.sun; ctx.beginPath(); ctx.arc(760, 110, 46, 0, 7); ctx.fill();
  if (sk.night > .5) { ctx.fillStyle = sk.top; ctx.beginPath(); ctx.arc(780, 98, 40, 0, 7); ctx.fill(); }
  // far hills
  ctx.fillStyle = sk.night > .5 ? '#2c3d5c' : '#9cc3a4';
  ctx.beginPath(); ctx.moveTo(0, GY);
  for (let x = 0; x <= W; x += 16) { const wx = x + (scen.farX || 0); ctx.lineTo(x, 300 - Math.sin(wx / 160) * 34 - Math.sin(wx / 63) * 14); }
  ctx.lineTo(W, GY); ctx.fill();
  // buildings（窓の点灯パターンは建物ごとに固定。スクロールでちらつかない）
  const dark = sk.night;
  for (const b of scen.mid) {
    ctx.fillStyle = dark > .5 ? '#33415e' : b.c; ctx.fillRect(b.x, GY - 40 - b.h, b.w, b.h + 40);
    ctx.fillStyle = dark > .5 ? '#2a3550' : 'rgba(0,0,0,.12)'; ctx.fillRect(b.x, GY - 40 - b.h, b.w, 8);
    if (b.win) { ctx.fillStyle = dark > .5 ? '#ffe9a0' : 'rgba(255,255,255,.55)'; for (let y = GY - 30 - b.h, j = 0; y < GY - 60; y += 28, j++) for (let x = b.x + 10, i = 0; x < b.x + b.w - 18; x += 24, i++) if ((i * 7 + j * 3 + (b.s | 0)) % 5) ctx.fillRect(x, y, 12, 14); }
  }
  // fence / wall
  ctx.fillStyle = dark > .5 ? '#4b556e' : '#d8d2bf'; ctx.fillRect(0, GY - 46, W, 46);
  ctx.fillStyle = dark > .5 ? '#3d465d' : '#c4bda6'; for (let x = -((scen.roadX || 0) * .8 % 48); x < W; x += 48) ctx.fillRect(x, GY - 46, 3, 46);
  // near props
  for (const n of scen.near) drawProp(n, dark);
  // road
  ctx.fillStyle = '#5b5f66'; ctx.fillRect(0, GY, W, H - GY);
  ctx.fillStyle = '#c9c3b3'; ctx.fillRect(0, GY, W, 8);
  ctx.fillStyle = '#f4f1e6'; for (let x = -((scen.roadX || 0) % 120); x < W; x += 120) ctx.fillRect(x, GY + 52, 60, 6);
  // holes (工事中の穴)
  for (const h of holes) {
    ctx.fillStyle = '#1b1d22'; ctx.fillRect(h.x, GY, h.w, H - GY);
    ctx.fillStyle = '#2c2f36'; ctx.fillRect(h.x, GY, h.w, 10);
    drawBarrier(h.x - 18); drawBarrier(h.x + h.w + 2);
  }
  // items
  for (const it of items) if (!it.got) drawKiwi(it.x, it.y + Math.sin(t * 4 + it.bob) * 4, it.r);
  // obstacles
  for (const o of obs) drawObs(o);
  // player
  drawRider();
  // particles
  for (const p of parts) {
    ctx.globalAlpha = clamp(p.life * 2, 0, 1); ctx.fillStyle = p.c;
    if (p.star) star(p.x, p.y, p.s); else ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
  }
  ctx.globalAlpha = 1;
  ctx.font = '800 22px system-ui,"Noto Sans JP",sans-serif'; ctx.textAlign = 'center';
  for (const p of popups) { ctx.globalAlpha = clamp(p.life * 2, 0, 1); ctx.fillStyle = '#24593e'; ctx.fillText(p.txt, p.x, p.y); }
  ctx.globalAlpha = 1;
  ctx.restore();
  if (state === 'play' || state === 'crash' || state === 'pause') hud();
}
function hud() {
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(255,254,250,.88)'; round(16, 14, 250, 58, 14); ctx.fill();
  drawKiwi(44, 43, 13);
  ctx.fillStyle = '#203b30'; ctx.font = '800 26px system-ui,"Noto Sans JP",sans-serif';
  ctx.fillText(score().toLocaleString('ja-JP'), 66, 22);
  ctx.font = '650 14px system-ui,"Noto Sans JP",sans-serif'; ctx.fillStyle = '#586b5f';
  ctx.fillText(`${Math.floor(dist)} m ・ ベスト ${best.toLocaleString('ja-JP')}`, 66, 50);
  ctx.textBaseline = 'alphabetic';
}
function round(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function star(x, y, s) { ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? s * .45 : s; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } ctx.fill(); }
function drawKiwi(x, y, r) {
  ctx.fillStyle = '#7a5a2e'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.fillStyle = '#a6c967'; ctx.beginPath(); ctx.arc(x, y, r * .82, 0, 7); ctx.fill();
  ctx.fillStyle = '#f8f4dc'; ctx.beginPath(); ctx.ellipse(x, y, r * .28, r * .38, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#214e38'; for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * .56, y + Math.sin(a) * r * .56, r * .09, 0, 7); ctx.fill(); }
}
function drawBarrier(x) {
  ctx.fillStyle = '#333'; ctx.fillRect(x + 2, GY - 34, 3, 34); ctx.fillRect(x + 11, GY - 34, 3, 34);
  for (let i = 0; i < 3; i++) { ctx.fillStyle = i % 2 ? '#222' : '#f6c624'; ctx.fillRect(x, GY - 34 + i * 7, 16, 7); }
}
function drawProp(n, dark) {
  const x = n.x, base = GY;
  if (n.k === 'pole') {
    ctx.fillStyle = dark > .5 ? '#555c70' : '#8c8577'; ctx.fillRect(x, base - 250, 9, 250);
    ctx.fillRect(x - 22, base - 236, 54, 5);
    ctx.strokeStyle = dark > .5 ? 'rgba(20,25,40,.6)' : 'rgba(60,60,60,.35)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x - 22, base - 234); ctx.quadraticCurveTo(x + 100, base - 205, x + 260, base - 234); ctx.stroke();
    if (dark > .5) { ctx.fillStyle = 'rgba(255,240,180,.18)'; ctx.beginPath(); ctx.moveTo(x + 4, base - 220); ctx.lineTo(x - 50, base); ctx.lineTo(x + 60, base); ctx.fill(); ctx.fillStyle = '#fff6c8'; ctx.fillRect(x - 2, base - 224, 14, 6); }
  } else if (n.k === 'vend') {
    ctx.fillStyle = '#d94b4b'; ctx.fillRect(x, base - 96, 52, 96);
    ctx.fillStyle = dark > .5 ? '#fff7d6' : '#f2f6f7'; ctx.fillRect(x + 6, base - 88, 40, 38);
    ctx.fillStyle = '#4a90c2'; for (let i = 0; i < 4; i++) ctx.fillRect(x + 9 + i * 9, base - 82, 6, 12);
    ctx.fillStyle = '#7fbf59'; for (let i = 0; i < 4; i++) ctx.fillRect(x + 9 + i * 9, base - 64, 6, 12);
    ctx.fillStyle = '#222'; ctx.fillRect(x + 10, base - 30, 32, 10);
  } else if (n.k === 'tree') {
    ctx.fillStyle = '#7a5a3a'; ctx.fillRect(x + 16, base - 90, 10, 90);
    ctx.fillStyle = dark > .5 ? '#2f5946' : '#5f9e5a'; ctx.beginPath(); ctx.arc(x + 21, base - 112, 36, 0, 7); ctx.arc(x + 2, base - 92, 24, 0, 7); ctx.arc(x + 42, base - 94, 24, 0, 7); ctx.fill();
  } else {
    ctx.fillStyle = '#8c8577'; ctx.fillRect(x + 14, base - 120, 5, 120);
    ctx.fillStyle = '#f6f1df'; round(x - 30, base - 150, 94, 40, 8); ctx.fill();
    ctx.fillStyle = '#24593e'; ctx.font = '800 15px system-ui,"Noto Sans JP",sans-serif'; ctx.textAlign = 'center'; ctx.fillText('ガラクタ通り', x + 17, base - 124);
  }
}
function drawObs(o) {
  const x = o.x, y = o.k === 'crow' ? (o.yy ?? o.y) : o.y;
  if (o.k === 'cone') {
    ctx.fillStyle = '#f2752b'; ctx.beginPath(); ctx.moveTo(x + 15, y); ctx.lineTo(x + 28, y + 38); ctx.lineTo(x + 2, y + 38); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(x + 8, y + 16, 14, 7);
    ctx.fillStyle = '#c65a1d'; ctx.fillRect(x - 2, y + 37, 34, 5);
  } else if (o.k === 'box' || o.k === 'pile') {
    const boxes = o.k === 'box' ? [[0, 0, 52, 56]] : [[0, 52, 58, 56], [6, 10, 46, 44], [16, -6, 20, 18]];
    for (const [bx, by, bw, bh] of boxes) {
      const yy = o.k === 'box' ? y : y + by;
      ctx.fillStyle = '#b88a4e'; ctx.fillRect(x + bx, yy, bw, bh);
      ctx.fillStyle = '#9a7038'; ctx.fillRect(x + bx, yy, bw, 6); ctx.fillRect(x + bx + bw / 2 - 3, yy, 6, bh);
      ctx.strokeStyle = '#6f4f26'; ctx.lineWidth = 2; ctx.strokeRect(x + bx + 1, yy + 1, bw - 2, bh - 2);
    }
    if (o.k === 'pile') { ctx.fillStyle = '#4a90c2'; ctx.fillRect(x + 20, y - 4, 16, 12); }
  } else {
    const fl = Math.sin(t * 18 + o.ph) * 10;
    ctx.fillStyle = '#23242b';
    ctx.beginPath(); ctx.ellipse(x + 24, y + 16, 20, 11, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + 6, y + 10, 9, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x + 18, y + 12); ctx.lineTo(x + 30, y - 6 + fl); ctx.lineTo(x + 40, y + 12); ctx.fill();
    ctx.fillStyle = '#f2c230'; ctx.beginPath(); ctx.moveTo(x - 2, y + 9); ctx.lineTo(x - 10, y + 12); ctx.lineTo(x - 2, y + 14); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(x + 3, y + 6, 3, 3);
  }
}
// きうい: Minecraft の Kiwi Helper と同じ、四角い茶色のキウイ鳥（ドット絵）。自分の足で走る
const KB = ['#97613b', '#9a643d', '#94603a', '#9e683f', '#97623c', '#a36d44', '#925e38'];
const PX = 4;
function px(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }
function drawRider() {
  ctx.save(); ctx.translate(P.x, P.y); ctx.rotate(P.rot);
  const N = 16, bx = -32, run = P.ground && state === 'play';
  const bob = run ? Math.round(Math.abs(Math.sin(P.crank * 1.5)) * -4) : 0, by = -100 + bob;
  // 足: 走るとぐるぐる足（長さは一定のまま回る）、空中はちょこんと2本
  const hx = 2, hy = by + 64 + 18, R = 15;
  if (run) {
    ctx.strokeStyle = 'rgba(242,184,51,.35)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(hx, hy, R, 0, 7); ctx.stroke(); // ぐるぐるの残像
    ctx.strokeStyle = 'rgba(242,184,51,.6)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(hx, hy, R - 6, P.crank * 2, P.crank * 2 + 4); ctx.stroke();
    for (let k = 0; k < 3; k++) {
      const a = P.crank * 2 + k * Math.PI * 2 / 3, fx = hx + Math.cos(a) * R, fy = hy + Math.sin(a) * R;
      ctx.strokeStyle = k ? '#d99a22' : '#e7ae32'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(fx, fy); ctx.stroke();
      ctx.fillStyle = k ? '#d99a22' : '#f2b833'; ctx.beginPath(); ctx.ellipse(fx, fy, 6, 4, a, 0, 7); ctx.fill();
    }
    ctx.fillStyle = '#c8901f'; ctx.beginPath(); ctx.arc(hx, hy, 4, 0, 7); ctx.fill();
  } else {
    const dangle = state === 'play' ? Math.round(Math.sin(t * 20)) * 2 : 0;
    for (const [lx, c] of [[-12, '#d99a22'], [8, '#e7ae32']]) {
      px(lx, by + 62, 6, 12 + dangle, c);
      ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(lx + 5, by + 76 + dangle, 7, 4, 0, 0, 7); ctx.fill();
    }
  }
  // からだ（16×16 マスの四角いキウイ鳥。角を落としてまるっこく）
  const cut = (i, j) => (i === 0 || i === N - 1) && (j === 0 || j === N - 1);
  px(bx + PX, by, (N - 2) * PX, N * PX, KB[0]); px(bx, by + PX, N * PX, (N - 2) * PX, KB[0]);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (cut(i, j)) continue;
    let c = KB[(i * 7 + j * 13 + ((i * j) % 5)) % KB.length];
    if (j <= 1) c = '#b07a50';
    if (i === 0 || j === N - 1) c = '#7e4f2d';
    px(bx + i * PX, by + j * PX, PX + .6, PX + .6, c);
  }
  // おなか（すこし明るい）
  px(bx + 24, by + 40, 28, 16, 'rgba(255,230,190,.22)');
  // あたまのアホ毛
  const sway = run ? Math.round(Math.sin(P.crank * 3)) : 0;
  px(bx + 24, by - 8, 8, 8, '#7e4f2d'); px(bx + 28 + sway * PX, by - 12, 4, 4, '#6d4426');
  // つばさ（走るとぴょこぴょこ・空中ではぱたぱた）
  const flap = P.ground ? (run ? Math.round(Math.sin(P.crank * 3)) * PX : 0) : Math.round(Math.sin(t * 30) * 2) * PX;
  px(bx + 6, by + 30 - flap, 22, 18, '#6f4428'); px(bx + 6, by + 30 - flap, 22, 4, '#7e4f2d');
  // 目（大きめ・キラキラ）
  const ex = bx + 38, ey = by + 12;
  if (state === 'crash' || state === 'over') {
    for (const [dx, dy] of [[0, 0], [8, 0], [4, 4], [0, 8], [8, 8]]) px(ex + dx, ey + 2 + dy, 4, 4, '#1c1c1c');
  } else {
    const blink = ((t + 1) % 3.2) < 0.12;
    if (blink) px(ex, ey + 8, 14, 4, '#1c1c1c');
    else { px(ex, ey, 14, 18, '#1c1c1c'); px(ex + 2, ey + 2, 6, 6, '#fff'); px(ex + 9, ey + 11, 3, 3, '#fff'); }
  }
  // ほっぺ・くちばし
  px(ex - 2, ey + 24, 16, 6, '#f29a9a');
  px(bx + 64, by + 26, 10, 8, '#f2b833'); px(bx + 64, by + 34, 7, 4, '#d4961f');
  ctx.restore();
}
function drawKiwiMini(x, y) { ctx.fillStyle = '#7a5a2e'; ctx.beginPath(); ctx.ellipse(x, y, 7, 5, 0, 0, 7); ctx.fill(); }

/* ---------- loop ---------- */
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(dt); draw(); bgmTick();
  requestAnimationFrame(frame);
}
$('kc-best-title').textContent = best ? `じこベスト ${best.toLocaleString('ja-JP')}` : '';
show(titleP);
resize();
requestAnimationFrame(frame);
})();
