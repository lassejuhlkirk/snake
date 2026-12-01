'use strict';
/* ==========================================================================
   KB Snake  –  klassisk Nokia-snake med fodboldpiger og en bold.
   Al 3D-grafik (piger, bold, bane, tribuner, konfetti) er bygget i kode med Three.js.
   Del 1: ren spillogik (ingen grafik, kan testes i Node)
   Del 2: Three.js-visning, input, lyd og HUD
   ========================================================================== */

const GRID = 20;

/* Busbane: 2 punkter (ret linje) eller 3 punkter (ét 90°-sving med afrundet hjørne).
   Punkterne er feltkoordinater (kan ligge uden for banen). Returnerer tætte målepunkter med afstand d. */
function buildBusPath(wps, R) {
  const pts = [];
  let acc = 0;
  const push = (x, z) => {
    if (pts.length) { const l = pts[pts.length - 1]; acc += Math.hypot(x - l.x, z - l.z); }
    pts.push({ x, z, d: acc });
  };
  const seg = (a, b) => {
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.round(L / 0.1));
    for (let i = 1; i <= n; i++) push(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n);
  };
  push(wps[0].x, wps[0].z);
  if (wps.length === 2) {
    seg(wps[0], wps[1]);
  } else {
    const a = wps[0], c = wps[1], e = wps[2];
    const l1 = Math.hypot(c.x - a.x, c.z - a.z), l2 = Math.hypot(e.x - c.x, e.z - c.z);
    const r = Math.min(R || 1.2, l1 / 2, l2 / 2);
    const u1 = { x: Math.sign(c.x - a.x), z: Math.sign(c.z - a.z) };
    const u2 = { x: Math.sign(e.x - c.x), z: Math.sign(e.z - c.z) };
    const pa = { x: c.x - u1.x * r, z: c.z - u1.z * r };
    seg(a, pa);
    const C = { x: pa.x + u2.x * r, z: pa.z + u2.z * r };
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const f = i / steps * Math.PI / 2;
      push(C.x + r * (Math.cos(f) * -u2.x + Math.sin(f) * u1.x), C.z + r * (Math.cos(f) * -u2.z + Math.sin(f) * u1.z));
    }
    seg({ x: c.x + u2.x * r, z: c.z + u2.z * r }, e);
  }
  return { wps, pts, total: acc };
}
// Position på banen efter afstanden d (afgrænset til banens ender).
function pathAt(path, d) {
  const pts = path.pts;
  if (d <= 0) return { x: pts[0].x, z: pts[0].z };
  if (d >= path.total) { const l = pts[pts.length - 1]; return { x: l.x, z: l.z }; }
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid].d <= d) lo = mid; else hi = mid; }
  const A = pts[lo], B = pts[hi];
  const t = B.d === A.d ? 0 : (d - A.d) / (B.d - A.d);
  return { x: A.x + (B.x - A.x) * t, z: A.z + (B.z - A.z) * t };
}

/* ------------------------------ Del 1: logik ------------------------------ */
class SnakeLogic {
  // w = baneens bredde (x), h = længde (z); h er som standard lig w.
  constructor(w, rng, h) {
    this.w = w || GRID;
    this.h = h || this.w;
    this.rng = rng || Math.random;
    this.reset();
  }
  setSize(w, h) {
    this.w = w; this.h = h || w;
    this.reset();
  }
  reset() {
    const cx = Math.floor(this.w / 2), cz = Math.floor(this.h / 2);
    this.snake = [{ x: cx - 2, z: cz }, { x: cx - 3, z: cz }, { x: cx - 4, z: cz }]; // [0] = hoved
    this.dir = { x: 1, z: 0 };
    this.queue = [];
    this.balls = 0;
    this.score = 0;
    this.alive = true;
    this.won = false;
    this.bus = null;                       // bus #19: { path, d, prevD, warn }
    this.busSteals = 0;
    this.relief = 0;                       // 'friske ben': hver udskiftning tager lidt af farten
    this.busCountdown = this.nextBusDelay(true);
    this.ball = this.spawnBall();
  }
  // Antal skridt, til næste bus dukker op (første gang lidt tidligere).
  nextBusDelay(first) {
    return first ? Math.floor(22 + this.rng() * 20) : Math.floor(50 + this.rng() * 50);
  }
  spawnBall() {
    const occ = new Set(this.snake.map(s => s.z * this.w + s.x));
    const inLane = (x, z) => this.onBusPath(x, z);
    const free = [], freeOffLane = [];
    for (let z = 0; z < this.h; z++) {
      for (let x = 0; x < this.w; x++) {
        if (occ.has(z * this.w + x)) continue;
        free.push({ x, z });
        if (!inLane(x, z)) freeOffLane.push({ x, z });
      }
    }
    // En ny bold lægges aldrig i busbanen, så bussen ikke straks tager den igen.
    const pool = freeOffLane.length ? freeOffLane : free;
    if (!pool.length) return null;
    return pool[Math.floor(this.rng() * pool.length)];
  }
  // Ligger feltet på bussens kørebane? (hver ret strækning er et bånd, ét felt bredt)
  onBusPath(x, z) {
    const b = this.bus;
    if (!b) return false;
    const w = b.path.wps;
    for (let i = 0; i + 1 < w.length; i++) {
      const A = w[i], B = w[i + 1];
      if (A.z === B.z && z === A.z && x >= Math.min(A.x, B.x) && x <= Math.max(A.x, B.x)) return true;
      if (A.x === B.x && x === A.x && z >= Math.min(A.z, B.z) && z <= Math.max(A.z, B.z)) return true;
    }
    return false;
  }
  // Lægger en bane, der går gennem bolden: ret over banen eller med ét sving.
  makeBusPath(ball) {
    const W = this.w, H = this.h;
    const axis = this.rng() < 0.5 ? 'x' : 'z';
    const dir = this.rng() < 0.5 ? 1 : -1;
    const straight = this.rng() < 0.4;
    let wps;
    if (axis === 'x') {
      const sx = dir > 0 ? -2 : W + 1, ex = dir > 0 ? W + 1 : -2;
      if (straight) wps = [{ x: sx, z: ball.z }, { x: ex, z: ball.z }];
      else {
        const r1 = Math.floor(this.rng() * H);
        const dz = ball.z > r1 ? 1 : ball.z < r1 ? -1 : (this.rng() < 0.5 ? 1 : -1);
        wps = [{ x: sx, z: r1 }, { x: ball.x, z: r1 }, { x: ball.x, z: dz > 0 ? H + 1 : -2 }];
      }
    } else {
      const sz = dir > 0 ? -2 : H + 1, ez = dir > 0 ? H + 1 : -2;
      if (straight) wps = [{ x: ball.x, z: sz }, { x: ball.x, z: ez }];
      else {
        const c1 = Math.floor(this.rng() * W);
        const dx = ball.x > c1 ? 1 : ball.x < c1 ? -1 : (this.rng() < 0.5 ? 1 : -1);
        wps = [{ x: c1, z: sz }, { x: c1, z: ball.z }, { x: dx > 0 ? W + 1 : -2, z: ball.z }];
      }
    }
    return buildBusPath(wps, 1.2);
  }
  // Lægger en retningsændring i kø (maks. 3). Afviser 180°-vendinger og dubletter.
  turn(d) {
    const last = this.queue.length ? this.queue[this.queue.length - 1] : this.dir;
    if (d.x === last.x && d.z === last.z) return false;
    if (d.x === -last.x && d.z === -last.z) return false;
    if (this.queue.length >= 3) return false;
    this.queue.push({ x: d.x, z: d.z });
    return true;
  }
  // Ét skridt. Returnerer { type: 'move' | 'eat' | 'crash' | 'win' | 'dead', ... }
  // Spilleren flytter sig først, derefter bussen – så spilleren vinder, hvis I når bolden samtidig.
  // Ekstra felter: bus: 'spawn' | 'warn' | 'steal' | 'leave', busView: {...}, stolen: {x,z}, stolenAt: 1|2
  step() {
    const res = this.stepSnake();
    if (res.type === 'move' || res.type === 'eat') this.busTick(res);
    return res;
  }
  busTick(res) {
    if (!this.bus) {
      if (--this.busCountdown <= 0 && this.ball) {
        const path = this.makeBusPath(this.ball);
        this.bus = { path, d: 0, prevD: 0, warn: 4 };
        const f = path.wps[0];
        res.bus = 'spawn';
        res.busView = { path, from: 0, to: 0, warn: true, gone: false,
          entry: f.x < 0 ? 'venstre' : f.x >= this.w ? 'højre' : f.z < 0 ? 'oven' : 'neden' };
      }
      return;
    }
    const b = this.bus;
    b.prevD = b.d;
    if (b.warn > 0) {
      b.warn--;
      res.bus = 'warn';
      res.busView = { path: b.path, from: 0, to: 0, warn: true, gone: false };
      return;
    }
    // Bussen kører 2/3 felt pr. skridt (to delskridt á 1/3 felt). Den tager bolden, når
    // bussens midte kommer inden for 0,85 felt af boldens midte.
    for (let s = 1; s <= 2; s++) {
      b.d += 1 / 3;
      if (this.ball && this.busCovers(b)) {
        const old = this.ball;
        const nb = this.spawnBall();
        if (nb) {
          this.ball = nb;
          this.busSteals++;
          res.stolen = old;
          res.stolenAt = s;
          res.bus = 'steal';
        }
      }
    }
    const gone = b.d >= b.path.total;
    res.busView = { path: b.path, from: b.prevD, to: Math.min(b.d, b.path.total), warn: false, gone };
    if (gone) {
      this.bus = null;
      this.busCountdown = this.nextBusDelay(false);
      if (!res.bus) res.bus = 'leave';
    }
  }
  busCovers(b) {
    const c = pathAt(b.path, b.d);
    return Math.hypot(this.ball.x - c.x, this.ball.z - c.z) < 0.85;
  }
  stepSnake() {
    if (!this.alive) return { type: 'dead' };
    if (this.queue.length) this.dir = this.queue.shift();
    const h = this.snake[0];
    const nx = h.x + this.dir.x, nz = h.z + this.dir.z;
    if (nx < 0 || nx >= this.w || nz < 0 || nz >= this.h) {
      this.alive = false;
      return { type: 'crash', reason: 'wall' };
    }
    const eating = !!this.ball && nx === this.ball.x && nz === this.ball.z;
    // Halen flytter sig væk i samme skridt, så den sidste celle er fri – medmindre vi spiser.
    const limit = eating ? this.snake.length : this.snake.length - 1;
    for (let i = 0; i < limit; i++) {
      if (this.snake[i].x === nx && this.snake[i].z === nz) {
        this.alive = false;
        return { type: 'crash', reason: 'self' };
      }
    }
    this.snake.unshift({ x: nx, z: nz });
    if (!eating) {
      this.snake.pop();
      return { type: 'move' };
    }
    const eaten = this.ball;
    this.balls++;
    this.score += 10;
    this.ball = this.spawnBall();
    if (!this.ball) {
      this.alive = false;
      this.won = true;
      return { type: 'win', eaten };
    }
    return { type: 'eat', eaten };
  }
  stepMs() { return Math.max(80, 170 - Math.max(0, this.balls - (this.relief || 0)) * 4); }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { SnakeLogic, GRID, buildBusPath, pathAt };

/* ---------------------------- Del 2: visning ------------------------------ */
if (typeof window !== 'undefined' && typeof THREE !== 'undefined') {
  (function startGame() {
    const $ = id => document.getElementById(id);
    const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    const HUD_PX = 64;                      // plads til point øverst
    const PAD_PX = isTouch ? 120 : 0;       // pileknapperne dækker lidt af banens nederste del

    // Banens størrelse: kvadratisk på computer/tablet, men høj og smal på en telefon i højformat.
    function computeDims() {
      const w = window.innerWidth, h = window.innerHeight;
      if (h > w * 1.15 && w < 600) {
        const W = 13;
        const cellPx = w / (W + 1.6);
        const free = h - HUD_PX - PAD_PX;
        const H = Math.max(14, Math.min(26, Math.floor(free / cellPx * 0.93) - 1));
        return { w: W, h: H };
      }
      return { w: GRID, h: GRID };
    }
    let GW = GRID, GH = GRID;
    { const d0 = computeDims(); GW = d0.w; GH = d0.h; }
    const logic = new SnakeLogic(GW, Math.random, GH);

    /* ---------- hjælpefunktioner ---------- */
    const cellX = x => x - GW / 2 + 0.5;
    const cellZ = z => z - GH / 2 + 0.5;
    const lerp = (a, b, t) => a + (b - a) * t;
    const clamp01 = v => Math.max(0, Math.min(1, v));
    function lerpAngle(a, b, t) {
      let d = (b - a) % (Math.PI * 2);
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      return a + d * t;
    }
    function setSRGB(tex) {
      if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
      else if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    }
    const matCache = {};
    function mat(color, opts) {
      const key = color + JSON.stringify(opts || {});
      if (!matCache[key]) matCache[key] = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.75, metalness: 0 }, opts || {}));
      return matCache[key];
    }
    function shadowAll(obj, cast, receive) {
      obj.traverse(o => { if (o.isMesh) { o.castShadow = !!cast; o.receiveShadow = !!receive; } });
    }

    /* ---------- renderer, scene, kamera, lys ---------- */
    const canvas = $('c');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1a2e);
    scene.fog = new THREE.Fog(0x0b1a2e, 38, 80);

    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    const camBase = new THREE.Vector3();
    const tmpV = new THREE.Vector3();
    let unitPx = 30;          // cirka hvor mange skærm-pixels én verdensenhed fylder (sættes i fitCamera)
    let onScaleChange = null; // kaldes, når skalaen ændres (navneskiltene tilpasses)
    // Finder den mindste afstand, hvor hele banen er i billedet, og skubber banen op/ned,
    // så den ligger midt imellem pointlinjen foroven og pileknapperne forneden.
    function fitCamera() {
      const w = window.innerWidth, h = window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      if (camera.clearViewOffset) camera.clearViewOffset();
      const portrait = h > w * 1.15;
      const tilt = portrait ? 0.38 : 0.57;                 // vinkel fra lodret (radianer)
      const padPx = portrait ? PAD_PX : 0;
      const hy = Math.max(0.4, 1 - (HUD_PX + padPx) / h);  // halv højde af det frie felt (NDC)
      const hx = 0.96;
      const ex = GW / 2 + 0.7, ez = GH / 2 + 0.7;
      const pts = [[-ex, 0, -ez], [ex, 0, -ez], [-ex, 0, ez], [ex, 0, ez], [-ex, 0.7, -ez], [ex, 0.7, -ez]];
      let d = 12;
      for (; d < 140; d += 0.5) {
        camera.position.set(0, d * Math.cos(tilt), d * Math.sin(tilt));
        camera.lookAt(0, 0, 0);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        let ok = true;
        for (const q of pts) {
          tmpV.set(q[0], q[1], q[2]).project(camera);
          if (Math.abs(tmpV.x) > hx || Math.abs(tmpV.y) > hy) { ok = false; break; }
        }
        if (ok) break;
      }
      camBase.copy(camera.position);
      unitPx = h / (2 * d * Math.tan(camera.fov * Math.PI / 360));
      if (onScaleChange) onScaleChange();
      const cy = (padPx - HUD_PX) / h;   // midten af det frie felt (NDC, positiv = op)
      if (camera.setViewOffset) camera.setViewOffset(w, h, 0, cy * h / 2, w, h);
      camera.updateProjectionMatrix();
    }

    scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x2f5a2f, 0.75));
    const sun = new THREE.DirectionalLight(0xffffff, 1.15);
    sun.position.set(8, 18, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 50;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    /* ---------- bane (bygges om, når banens størrelse ændres) ---------- */
    function pitchTexture(W, H) {
      const P = 1024 / Math.max(W, H);                 // pixels pr. felt
      const cw = Math.round(W * P), ch = Math.round(H * P);
      const c = document.createElement('canvas');
      c.width = cw; c.height = ch;
      const g = c.getContext('2d');
      for (let i = 0; i < W; i++) {
        g.fillStyle = i % 2 ? '#3d9a3c' : '#47ab45';
        g.fillRect(i * P, 0, P + 1, ch);
      }
      g.strokeStyle = 'rgba(255,255,255,.92)';
      g.lineWidth = 6;
      const m = 6;
      g.strokeRect(m, m, cw - 2 * m, ch - 2 * m);
      g.beginPath(); g.moveTo(m, ch / 2); g.lineTo(cw - m, ch / 2); g.stroke();
      g.beginPath(); g.arc(cw / 2, ch / 2, Math.min(P * 2.4, cw * 0.2), 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(cw / 2, ch / 2, 8, 0, Math.PI * 2); g.fill();
      // straffesparksfelter og målfelter
      const bw = cw * 0.5, bh = P * 3, gw = cw * 0.26, gh = P * 1.1;
      g.strokeRect((cw - bw) / 2, m, bw, bh);
      g.strokeRect((cw - bw) / 2, ch - m - bh, bw, bh);
      g.strokeRect((cw - gw) / 2, m, gw, gh);
      g.strokeRect((cw - gw) / 2, ch - m - gh, gw, gh);
      g.beginPath(); g.arc(cw / 2, m + bh, P * 1.4, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke();
      g.beginPath(); g.arc(cw / 2, ch - m - bh, P * 1.4, 1.2 * Math.PI, 1.8 * Math.PI); g.stroke();
      const t = new THREE.CanvasTexture(c);
      setSRGB(t);
      t.anisotropy = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;
      return t;
    }

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({ color: 0x1c4a24, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    scene.add(ground);

    // reklamebander rundt om banen (med åbning ved målene)
    const adClones = [];   // alle banderne har en kopi af teksturen (de skal opdateres, når logoet er hentet)
    function adTexture() {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 64;
      const g = c.getContext('2d');
      const cols = ['#d62828', '#ffffff', '#9af5c8', '#ffffff'];
      const fg = ['#ffffff', '#d62828', '#234d43', '#d62828'];
      const words = ['KB', 'SNAKE', 'GAVMIL', 'MÅL!'];
      const draw = (withLogo) => {
        for (let i = 0; i < 4; i++) {
          g.fillStyle = cols[i];
          g.fillRect(i * 128, 0, 128, 64);
          g.fillStyle = fg[i];
          g.font = 'bold 30px sans-serif';
          g.textAlign = 'center'; g.textBaseline = 'middle';
          if (i === 2) {                       // Gavmil-sponsorfeltet: logo + navn
            g.font = 'bold 16px sans-serif';
            g.fillText(words[i], i * 128 + (withLogo ? 90 : 64), 34);
          } else g.fillText(words[i], i * 128 + 64, 34);
        }
      };
      draw(false);
      const t = new THREE.CanvasTexture(c);
      setSRGB(t);
      t.wrapS = THREE.RepeatWrapping;
      // Gavmil-logoet tegnes på, når billedet er hentet
      try {
        const img = new Image();
        img.onload = () => {
          draw(true);
          g.drawImage(img, 2 * 128 + 6, 10, 44, 44);
          t.needsUpdate = true;
          adClones.forEach(ct => { ct.needsUpdate = true; });
        };
        img.src = 'gavmil.png';
      } catch (e) { /* uden logo */ }
      return t;
    }
    const adTex = adTexture();
    // Banneret på endetribunen: blå bund og hvide blokbogstaver, som tifoen på billedet
    function sectionBanner() {
      const c = document.createElement('canvas');
      c.width = 1024; c.height = 160;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 0, 160);
      grad.addColorStop(0, '#2a62c4'); grad.addColorStop(1, '#123b86');
      g.fillStyle = grad; g.fillRect(0, 0, 1024, 160);
      g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 6; g.strokeRect(8, 8, 1008, 144);
      g.font = 'bold 112px Impact, "Arial Black", sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = 10; g.strokeStyle = '#0a2a66';
      g.strokeText('SEKTION 12', 512, 86);
      g.fillStyle = '#f4f6fb';
      g.fillText('SEKTION 12', 512, 86);
      const t = new THREE.CanvasTexture(c);
      setSRGB(t);
      return t;
    }
    const crowdGeo = new THREE.SphereGeometry(0.21, 8, 6);
    const crowdBodyGeo = new THREE.BoxGeometry(0.34, 0.32, 0.24);
    // blød lysplet (romerlysets glød) og røg
    function radialTexture(stops) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      stops.forEach(st => gr.addColorStop(st[0], st[1]));
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      const t = new THREE.CanvasTexture(c);
      setSRGB(t);
      return t;
    }
    const glowTex = radialTexture([[0, 'rgba(255,250,220,1)'], [0.18, 'rgba(255,190,90,0.95)'], [0.45, 'rgba(255,60,20,0.45)'], [1, 'rgba(255,30,0,0)']]);
    const smokeTex = radialTexture([[0, 'rgba(255,255,255,0.55)'], [0.5, 'rgba(255,255,255,0.22)'], [1, 'rgba(255,255,255,0)']]);
    const lightScale = parseInt(THREE.REVISION, 10) >= 155 ? 1 : 0.06;   // nyere Three.js regner lysstyrke fysisk
    let field = null;
    let flares = null;        // romerlysene på endetribunen (bygges i buildField)
    let flareLevel = 0.35;    // 0–1: hvor kraftigt showet kører (højt under spillet)
    let flareBoost = 0;       // kortvarigt ekstra gnist, når bolden spises

    function buildField() {
      if (field) {
        scene.remove(field);
        field.traverse(o => {
          if (o.geometry && o.geometry !== crowdGeo && o.geometry !== crowdBodyGeo) o.geometry.dispose();
          if (o.material && o.material.map && o.material.map !== adTex) o.material.map.dispose();
        });
      }
      field = new THREE.Group();
      scene.add(field);
      const W = GW, H = GH;

      const pitch = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: pitchTexture(W, H), roughness: 1 }));
      pitch.rotation.x = -Math.PI / 2;
      pitch.receiveShadow = true;
      field.add(pitch);

      const Ex = W / 2 + 0.2, Ez = H / 2 + 0.2;
      const board = (w, d, x, z, repeat) => {
        const t = adTex.clone();
        t.needsUpdate = true;
        adClones.push(t);
        t.repeat.set(repeat, 1);
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.55, d), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }));
        m.position.set(x, 0.275, z);
        m.castShadow = true; m.receiveShadow = true;
        field.add(m);
      };
      board(0.3, H + 0.7, -Ex, 0, Math.max(2, Math.round(H / 4)));
      board(0.3, H + 0.7, Ex, 0, Math.max(2, Math.round(H / 4)));
      const segW = (W + 0.7 - 5) / 2;
      [-1, 1].forEach(s => {
        const cx = s * (2.5 + segW / 2);
        board(segW, 0.3, cx, -Ez, 2);
        board(segW, 0.3, cx, Ez, 2);
      });

      // mål
      const goal = (z, dirSign) => {
        const g = new THREE.Group();
        const post = mat(0xffffff, { roughness: 0.4 });
        const w = 5, h = 1.5, d = 1.4;
        [-w / 2, w / 2].forEach(x => {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, h, 10), post);
          p.position.set(x, h / 2, 0); g.add(p);
          const back = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, h, 8), post);
          back.position.set(x, h / 2, dirSign * d); g.add(back);
        });
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, w, 10), post);
        bar.rotation.z = Math.PI / 2; bar.position.set(0, h, 0); g.add(bar);
        const net = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
          new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.28 }));
        net.position.set(0, h / 2, dirSign * d / 2); g.add(net);
        g.position.z = z;
        field.add(g);
        shadowAll(g, true, false);
        net.castShadow = false;
      };
      goal(-(Ez + 0.6), -1);
      goal(Ez + 0.6, 1);

      // tribuner med publikum (instanced)
      const stand = (px, pz, rotY, length, white) => {
        const grp = new THREE.Group();
        grp.position.set(px, 0, pz);
        grp.rotation.y = rotY;
        const tiers = 4;
        const per = Math.floor(length / 0.5);
        const heads = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), tiers * per);
        const bodies = new THREE.InstancedMesh(crowdBodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), tiers * per);
        const d = new THREE.Object3D();
        const col = new THREE.Color();
        const skins = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
        let idx = 0;
        for (let t = 0; t < tiers; t++) {
          const h = (t + 1) * 0.65;
          const step = new THREE.Mesh(new THREE.BoxGeometry(length, h, 1.1), mat(0x5b6270));
          step.position.set(0, h / 2, -(t * 1.1 + 0.55));
          step.receiveShadow = true;
          grp.add(step);
          for (let i = 0; i < per; i++) {
            const u = (i - per / 2 + 0.5) * 0.5 + (Math.random() - 0.5) * 0.08;
            const z = -(t * 1.1 + 0.55) + (Math.random() - 0.5) * 0.3;
            d.position.set(u, h + 0.16, z);
            d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); d.updateMatrix();
            bodies.setMatrixAt(idx, d.matrix);
            if (white) col.setHSL(0.6, 0.15 * Math.random(), 0.9 + Math.random() * 0.1);   // hvide trøjer/overtøj
            else col.setHSL(Math.random(), 0.65, 0.5);
            bodies.setColorAt(idx, col);
            d.position.y = h + 0.5;
            d.updateMatrix();
            heads.setMatrixAt(idx, d.matrix);
            if (white) col.setHSL(0.6, 0.1 * Math.random(), 0.82 + Math.random() * 0.12);   // hvide huer/hoveder
            else col.setHex(skins[Math.floor(Math.random() * skins.length)]);
            heads.setColorAt(idx, col);
            idx++;
          }
        }
        heads.instanceMatrix.needsUpdate = true; bodies.instanceMatrix.needsUpdate = true;
        if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
        if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
        grp.add(heads); grp.add(bodies);
        field.add(grp);
        return grp;
      };
      // endetribunen (bag det fjerneste mål): hvide tilskuere og banneret "SEKTION 12"
      const endStand = stand(0, -(Ez + 2.4), 0, W + 10, true);
      {
        const bw = Math.min(W * 0.85, 11), bh = bw / 6.4;
        const banner = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh),
          new THREE.MeshBasicMaterial({ map: sectionBanner(), color: 0xe4e8f2, side: THREE.DoubleSide }));
        banner.position.set(0, 0.7 + bh / 2, 0.04);
        endStand.add(banner);
        // romerlys: røde fakler, der blinker og ryger, rundt om i sektion 12
      {
        const count = Math.round(W * 1.1);
        const items = [];
        const smoke = [];
        const span = (W + 10) * 0.8;
        for (let i = 0; i < count; i++) {
          const tier = 1 + (i % 3);
          const h = (tier + 1) * 0.65;
          const x = (i / (count - 1) - 0.5) * span + (Math.random() - 0.5) * 0.5;
          const z = -(tier * 1.1 + 0.55);
          const holder = new THREE.Group();
          holder.position.set(x, h + 0.75, z);
          const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.42, 6), new THREE.MeshBasicMaterial({ color: 0x7a1010 }));
          stick.position.y = 0.0;
          holder.add(stick);
          const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
          glow.position.y = 0.3;
          holder.add(glow);
          endStand.add(holder);
          items.push({ glow, size: 0.9 + Math.random() * 0.5, f1: 7 + Math.random() * 9, f2: 2 + Math.random() * 3, p1: Math.random() * 6.3, p2: Math.random() * 6.3,
            x: x / span + 0.5, offUntil: 0, nextBlink: Math.random() * 3 });
          for (let k = 0; k < 2; k++) {
            const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0, color: 0xffb0a0, fog: false }));
            endStand.add(sp);
            smoke.push({ sprite: sp, base: holder.position, life: Math.random() * 3, speed: 0.5 + Math.random() * 0.4, drift: (Math.random() - 0.5) * 0.4 });
          }
        }
        const light = new THREE.PointLight(0xff4a22, 0, 22, 2);
        light.position.set(0, 3.4, 1.4);
        endStand.add(light);
        flares = { items, smoke, light, t0: Math.random() * 10 };
      }
      // to snore, så banneret ser ud til at hænge på tribunens kant
        [-1, 1].forEach(sx => {
          const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 6), mat(0x222222));
          rope.position.set(sx * (bw / 2 - 0.1), 0.25, 0.04);
          endStand.add(rope);
        });
      }
      stand(Ex + 1.4, 0, -Math.PI / 2, H + 4, false);
      stand(-(Ex + 1.4), 0, Math.PI / 2, H + 4, false);

      // lysmaster (kulisse)
      [-1, 1].forEach(sx => {
        const g = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 11, 8), mat(0x888d96));
        pole.position.y = 5.5; g.add(pole);
        const head = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.3, 0.4), new THREE.MeshBasicMaterial({ color: 0xfff6d6 }));
        head.position.y = 11.4; head.rotation.x = 0.4; g.add(head);
        g.position.set(sx * (W / 2 + 7), 0, -(H / 2 + 5));
        field.add(g);
      });

      // bussens klippeplaner følger banens størrelse
      busClip[0].constant = W / 2 + 0.1; busClip[1].constant = W / 2 + 0.1;
      busClip[2].constant = H / 2 + 0.1; busClip[3].constant = H / 2 + 0.1;
    }

    (function stars() {
      const n = 350, pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, e = 0.15 + Math.random() * 1.2, r = 90;
        pos[i * 3] = Math.cos(a) * Math.cos(e) * r;
        pos[i * 3 + 1] = Math.sin(e) * r * 0.9 + 6;
        pos[i * 3 + 2] = -Math.abs(Math.sin(a)) * Math.cos(e) * r - 10;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.5, sizeAttenuation: true, fog: false })));
    })();

    /* ---------- fodboldpigen ---------- */
    const SKINS = [0xf6d3b3, 0xe8b88f, 0xc98e63, 0x8d5a3b, 0xf2c9a0];
    const HAIRS = [0x3b2314, 0xe6c068, 0x15110f, 0xb5482a, 0x6a4326, 0xd9a441];
    const numTexCache = {};
    function numberTexture(n, fg) {
      const key = n + fg;
      if (numTexCache[key]) return numTexCache[key];
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = fg;
      g.font = 'bold 46px sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(n), 32, 36);
      const t = new THREE.CanvasTexture(c);
      setSRGB(t);
      numTexCache[key] = t;
      return t;
    }
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
    // spillernes navne: de første syv i rækkefølge, resten hedder Insaf
    const NAMES = ['Agnethe', 'Ida', 'Alba', 'Olivia', 'Ella', 'Frida', 'Ebba'];   // Ida løber lige efter Agnethe
    let roster = NAMES.slice();              // hvem der løber på hver plads (ændres ved udskiftninger)
    let bench = [];                          // spillere på bænken
    // Ny kamp = nyt hold: Agnethe fører, Ida løber lige efter, og blandt de seks øvrige (Alba, Olivia, Ella, Frida, Ebba
    // og Insaf) vælges tilfældigt de fem, der starter på banen. Den sjette starter på bænken – så det er ikke altid Insaf.
    // Spilleren selv: pigen forrest hedder det navn, man har skrevet (ellers Agnethe). Hun skiftes aldrig ud.
    let playerName = '';
    try { playerName = localStorage.getItem('fs_name') || ''; } catch (e) { /* ignorer */ }
    function newLineup() {
      const lead = (playerName || '').trim().slice(0, 14) || 'Agnethe';
      const second = lead.toLowerCase() === 'ida' ? 'Agnethe' : 'Ida';
      const rest = ['Agnethe', 'Alba', 'Olivia', 'Ella', 'Frida', 'Ebba', 'Insaf']
        .filter(nm => nm.toLowerCase() !== lead.toLowerCase() && nm !== second);
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      roster = [lead, second].concat(rest.slice(0, 5));
      bench = rest.slice(5);
    }
    newLineup();
    const nameFor = i => roster[i] || 'Insaf';
    // Navneskiltets størrelse følger skærmen: altid ca. 20 pixels højt, så navnet kan læses på en telefon.
    // Hver anden spiller får skiltet i et højere lag, så naboer ikke dækker hinanden.
    function applyTag(girl) {
      const u = girl.userData;
      if (!u.tag) return;
      // Telefon: kun lederens skilt (resten står i holdlisten foroven). Computer: de navngivne spillere.
      u.tag.visible = window.innerWidth < 600 ? u.index === 0 : u.index < NAMES.length;
      const px = window.innerWidth < 600 ? 22 : 19;
      const h = Math.min(1.0, px / unitPx) / 1.08;
      u.tag.scale.set(h * 4, h, 1);
      u.tag.position.set(0, 0.98 + h / 2 + (u.index % 2) * h * 1.05, 0);
    }
    const nameTexCache = {};
    function nameTexture(name, pill) {
      const key = name + (pill ? '|pill' : '|shirt');
      if (nameTexCache[key]) return nameTexCache[key];
      const c = document.createElement('canvas');
      c.width = 256; c.height = 64;
      const g = c.getContext('2d');
      if (pill) {
        g.fillStyle = 'rgba(255,255,255,0.92)';
        const r = 30, x = 6, y = 6, w = 244, h = 52;
        g.beginPath();
        g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.arc(x + w - r, y + h / 2, h / 2, -Math.PI / 2, Math.PI / 2);
        g.lineTo(x + r, y + h); g.arc(x + r, y + h / 2, h / 2, Math.PI / 2, Math.PI * 1.5);
        g.closePath(); g.fill();
        g.lineWidth = 3; g.strokeStyle = '#d62828'; g.stroke();
      }
      g.fillStyle = pill ? '#1b1b1b' : '#c1121f';
      g.font = 'bold ' + (pill ? 34 : 40) + 'px sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(name.toUpperCase(), 128, 34);
      const t = new THREE.CanvasTexture(c);
      setSRGB(t);
      nameTexCache[key] = t;
      return t;
    }

    function makeGirl(index, isCaptain) {
      const root = new THREE.Group();
      root.rotation.order = 'YXZ';
      const skin = SKINS[index % SKINS.length];
      const hair = isCaptain ? 0x6a2c1a : HAIRS[(index * 3 + 1) % HAIRS.length];
      const jersey = 0xffffff;          // hvide trøjer
      const shorts = 0xd62828;
      const sock = 0xd62828;

      const body = new THREE.Group();
      root.add(body);

      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.27, 0.19), mat(jersey));
      torso.position.y = 0.58; body.add(torso);
      const sh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.13, 0.19), mat(shorts));
      sh.position.y = 0.4; body.add(sh);
      // trøje-krave og stribe
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.325, 0.045, 0.195), mat(isCaptain ? 0xffd60a : 0xd62828));
      stripe.position.y = 0.6; body.add(stripe);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 12), mat(skin));
      head.position.set(0, 0.84, 0.01); body.add(head);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), mat(hair));
      cap.position.set(0, 0.865, -0.03); cap.scale.set(1, 0.92, 1); body.add(cap);
      const fringe = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), mat(hair));
      fringe.position.set(0, 0.935, 0.03); fringe.scale.set(1.1, 0.4, 1); body.add(fringe);
      [-1, 1].forEach(s => {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.017, 6, 6), eyeMat);
        e.position.set(s * 0.045, 0.85, 0.113); body.add(e);
      });
      // hestehale
      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0.88, -0.12);
      const tail = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), mat(hair));
      tail.scale.set(0.8, 2.0, 0.8);
      tail.position.set(0, -0.08, -0.04);
      tailPivot.add(tail);
      const band = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), mat(isCaptain ? 0xffd60a : 0xd62828));
      band.position.set(0, 0.0, -0.01);
      tailPivot.add(band);
      body.add(tailPivot);

      // arme
      const arms = [];
      [-1, 1].forEach(s => {
        const p = new THREE.Group();
        p.position.set(s * 0.2, 0.69, 0);
        const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.045, 0.1, 8), mat(jersey));
        upper.position.y = -0.04; p.add(upper);
        const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.14, 8), mat(skin));
        lower.position.y = -0.15; p.add(lower);
        if (isCaptain && s === -1) {
          const band2 = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 8), mat(0xffd60a));
          band2.position.y = -0.1; p.add(band2);
        }
        body.add(p);
        arms.push(p);
      });

      // ben
      const legs = [];
      [-1, 1].forEach(s => {
        const p = new THREE.Group();
        p.position.set(s * 0.085, 0.335, 0);
        const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.046, 0.12, 8), mat(skin));
        thigh.position.y = -0.04; p.add(thigh);
        const sk = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.17, 8), mat(sock));
        sk.position.y = -0.17; p.add(sk);
        const boot = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.05, 0.17), mat(0x1a1a1a));
        boot.position.set(0, -0.285, 0.03); p.add(boot);
        root.add(p);
        legs.push(p);
      });

      // rygnummer
      let n = index + 1;
      if (isCaptain) n = 10; else if (n >= 10) n++;
      n = ((n - 1) % 99) + 1;
      const numMat = new THREE.MeshBasicMaterial({ map: numberTexture(n, '#c1121f'), transparent: true });
      const num = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.17), numMat);
      num.position.set(0, 0.535, -0.0955);
      num.rotation.y = Math.PI;
      body.add(num);
      // navn: lille skilt på trøjens ryg og et svævende navneskilt over hovedet
      const name = nameFor(index);
      const nameMat = new THREE.MeshBasicMaterial({ map: nameTexture(name, false), transparent: true });
      const nameBack = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.07), nameMat);
      nameBack.position.set(0, 0.655, -0.0955);
      nameBack.rotation.y = Math.PI;
      body.add(nameBack);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTexture(name, true), transparent: true }));
      body.add(tag);

      shadowAll(root, true, false);
      num.castShadow = false;

      root.userData = {
        body, legs, arms, tailPivot, tag, index, nameBack, name,
        phase: Math.random() * Math.PI * 2, run: 0, ang: Math.PI / 2, targetAng: Math.PI / 2,
        from: new THREE.Vector3(), to: new THREE.Vector3(), fall: 0
      };
      root.scale.setScalar(1.08);
      applyTag(root);
      return root;
    }

    /* ---------- bolden ---------- */
    function makeBall() {
      const geo = new THREE.IcosahedronGeometry(0.3, 1);
      const base = new THREE.IcosahedronGeometry(1, 0).attributes.position;
      const dirs = [];
      for (let i = 0; i < base.count; i++) {
        const v = new THREE.Vector3(base.getX(i), base.getY(i), base.getZ(i)).normalize();
        if (!dirs.some(d => d.distanceTo(v) < 1e-3)) dirs.push(v);
      }
      const p = geo.attributes.position;
      const colors = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i += 3) {
        const c = new THREE.Vector3(0, 0, 0);
        for (let k = 0; k < 3; k++) c.add(new THREE.Vector3(p.getX(i + k), p.getY(i + k), p.getZ(i + k)));
        c.normalize();
        const dark = dirs.some(d => d.dot(c) > 0.9);
        for (let k = 0; k < 3; k++) {
          const v = dark ? 0.06 : 1.0;
          colors[(i + k) * 3] = v; colors[(i + k) * 3 + 1] = v; colors[(i + k) * 3 + 2] = v;
        }
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.4 }));
      m.castShadow = true;
      const holder = new THREE.Group();
      holder.add(m);
      holder.userData.mesh = m;
      return holder;
    }
    const ballObj = makeBall();
    scene.add(ballObj);
    let ballScale = 1;
    let ballCell = { x: logic.ball.x, z: logic.ball.z };
    ballObj.position.set(cellX(ballCell.x), 0.3, cellZ(ballCell.z));

    /* ---------- bus #19 ---------- */
    renderer.localClippingEnabled = true;
    // bussen klippes ved banekanten, så den kører ud fra banden (afstandene sættes i buildField)
    const busClip = [
      new THREE.Plane(new THREE.Vector3(1, 0, 0), 10), new THREE.Plane(new THREE.Vector3(-1, 0, 0), 10),
      new THREE.Plane(new THREE.Vector3(0, 0, 1), 10), new THREE.Plane(new THREE.Vector3(0, 0, -1), 10)
    ];
    function busTexture(text, fg, bg, w, h, font) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = fg;
      g.font = font;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, w / 2, h / 2 + 3);
      const t = new THREE.CanvasTexture(c);
      setSRGB(t);
      return t;
    }
    function makeBus() {
      const g = new THREE.Group();
      const W = 0.86, L = 1.9;
      const std = (color, o) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.55, clippingPlanes: busClip, clipShadows: true }, o || {}));
      const basic = (o) => new THREE.MeshBasicMaterial(Object.assign({ clippingPlanes: busClip }, o));
      const add = (geo, m, x, y, z) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); g.add(me); return me; };
      const yellow = std(0xffc800), dark = std(0x1b2a41, { roughness: 0.2 }), grey = std(0x2a2d33);

      add(new THREE.BoxGeometry(W, 0.38, L), yellow, 0, 0.39, 0);                    // underkrop
      add(new THREE.BoxGeometry(W - 0.02, 0.36, L - 0.04), yellow, 0, 0.76, 0);      // overkrop
      add(new THREE.BoxGeometry(W + 0.004, 0.05, L + 0.004), std(0x2a2d33), 0, 0.27, 0); // sokkel
      add(new THREE.BoxGeometry(W, 0.04, L), std(0xffc800), 0, 0.96, 0);             // gult tag
      // "BUS #19" på taget (drejes i updateBus, så teksten altid kan læses fra kameraet)
      const roofTex = busTexture('BUS #19', '#111111', '#ffc800', 512, 192, 'bold 104px sans-serif');
      const roofPivot = new THREE.Group();
      roofPivot.position.y = 0.985;
      const roofText = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 0.6), basic({ map: roofTex }));
      roofText.rotation.x = -Math.PI / 2;
      roofPivot.add(roofText);
      g.add(roofPivot);
      g.userData.roofPivot = roofPivot;
      // vinduer langs siderne
      [-1, 1].forEach(s => {
        for (let i = 0; i < 4; i++) {
          add(new THREE.BoxGeometry(0.02, 0.2, 0.36), dark, s * (W / 2 - 0.005), 0.8, -0.66 + i * 0.44);
        }
      });
      // forrude og bagrude
      add(new THREE.BoxGeometry(W - 0.14, 0.24, 0.02), dark, 0, 0.78, L / 2 - 0.015);
      add(new THREE.BoxGeometry(W - 0.14, 0.2, 0.02), dark, 0, 0.78, -L / 2 + 0.015);
      // rutenummer foran og bagpå (orange LED på sort)
      const signTex = busTexture('19', '#ff9b1a', '#080808', 128, 48, 'bold 40px monospace');
      const signF = add(new THREE.PlaneGeometry(0.3, 0.11), basic({ map: signTex }), 0, 0.91, L / 2 + 0.002);
      const signB = add(new THREE.PlaneGeometry(0.3, 0.11), basic({ map: signTex }), 0, 0.91, -L / 2 - 0.002);
      signB.rotation.y = Math.PI;
      // stort 19-skilt på begge sider
      const sideTex = busTexture('19', '#111111', '#ffc800', 128, 96, 'bold 78px sans-serif');
      [-1, 1].forEach(s => {
        const p = add(new THREE.PlaneGeometry(0.34, 0.25), basic({ map: sideTex }), s * (W / 2 + 0.003), 0.45, 0.52);
        p.rotation.y = s * Math.PI / 2;
      });
      // hjul
      [-1, 1].forEach(sx => [-0.6, 0.6].forEach(zz => {
        const w = add(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 14), std(0x151515), sx * (W / 2 - 0.02), 0.17, zz);
        w.rotation.z = Math.PI / 2;
        const hub = add(new THREE.CylinderGeometry(0.08, 0.08, 0.13, 10), std(0xaaaaaa), sx * (W / 2 - 0.02), 0.17, zz);
        hub.rotation.z = Math.PI / 2;
      }));
      // lygter og kofanger
      [-1, 1].forEach(s => {
        add(new THREE.BoxGeometry(0.14, 0.07, 0.03), basic({ color: 0xfff4c2 }), s * 0.27, 0.34, L / 2 + 0.005);
        add(new THREE.BoxGeometry(0.12, 0.06, 0.03), basic({ color: 0xff2020 }), s * 0.3, 0.34, -L / 2 - 0.005);
      });
      add(new THREE.BoxGeometry(W + 0.02, 0.06, 0.06), grey, 0, 0.24, L / 2 + 0.02);
      add(new THREE.BoxGeometry(W + 0.02, 0.06, 0.06), grey, 0, 0.24, -L / 2 - 0.02);
      g.traverse(o => { if (o.isMesh) o.castShadow = true; });
      g.scale.setScalar(1.05);
      g.visible = false;
      return g;
    }
    const busObj = makeBus();
    scene.add(busObj);
    // advarselsbane: gule striber langs hele busruten (én pr. ret strækning)
    const laneMat = new THREE.MeshBasicMaterial({ color: 0xffd60a, transparent: true, opacity: 0.0, depthWrite: false });
    const lanes = [0, 1].map(() => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), laneMat);
      m.rotation.x = -Math.PI / 2; m.position.y = 0.03; m.visible = false; scene.add(m);
      return m;
    });
    buildField();
    fitCamera();
    let busView = null; // { path, from, to, warn, gone }
    // lægger stribemeshene ud langs rutens rette strækninger, afskåret til banen
    function layoutLanes(path) {
      const w = path.wps;
      lanes.forEach((m, i) => {
        if (i + 1 >= w.length) { m.visible = false; return; }
        const A = w[i], B = w[i + 1];
        let x0 = Math.min(A.x, B.x) - 0.5, x1 = Math.max(A.x, B.x) + 0.5;
        let z0 = Math.min(A.z, B.z) - 0.5, z1 = Math.max(A.z, B.z) + 0.5;
        x0 = Math.max(x0, -0.5); x1 = Math.min(x1, GW - 0.5);
        z0 = Math.max(z0, -0.5); z1 = Math.min(z1, GH - 0.5);
        if (x1 <= x0 || z1 <= z0) { m.visible = false; return; }
        m.visible = true;
        m.scale.set(x1 - x0, z1 - z0, 1);
        m.position.set(cellX((x0 + x1) / 2), 0.03, cellZ((z0 + z1) / 2));
      });
    }
    let laneFor = null;
    // Romerlysshow: hvert lys blinker for sig, ind imellem løber en bølge hen over sektionen,
    // og hvert ~14. sekund blinker alle sammen i takt. Kraftigst, mens man spiller.
    function updateFlares(dt, time) {
      if (!flares) return;
      const target = state === 'playing' ? 1 : 0.35;
      flareLevel += (target - flareLevel) * (1 - Math.exp(-dt * 2));
      flareBoost = Math.max(0, flareBoost - dt * 1.4);
      const t = time + flares.t0;
      const cyc = t % 14;
      const unison = cyc > 11 && cyc < 13.4 ? (Math.floor((cyc - 11) / 0.4) % 2 === 0 ? 1.6 : 0.05) : 1;
      const wavePos = ((t * 0.18) % 2) - 0.5;            // bølgens placering (0–1 over sektionen)
      let sum = 0;
      for (const f of flares.items) {
        const flick = 0.55 + 0.25 * Math.sin(time * f.f1 + f.p1) + 0.2 * Math.sin(time * f.f2 * 2.3 + f.p2);
        if (time > f.nextBlink) {                        // tilfældige "slukker et øjeblik"
          f.offUntil = time + 0.08 + Math.random() * 0.2;
          f.nextBlink = time + 0.6 + Math.random() * 2.8;
        }
        const off = time < f.offUntil ? 0.08 : 1;
        const wave = Math.max(0, 1 - Math.abs(f.x - wavePos) * 5) * 0.9;
        let v = (flick * off + wave) * unison * (0.25 + 0.75 * flareLevel) * (1 + flareBoost * 0.8);
        v = Math.max(0, v);
        sum += v;
        f.glow.material.opacity = Math.min(1, v);
        const sz = f.size * (0.6 + 0.6 * Math.min(1.6, v));
        f.glow.scale.set(sz, sz, 1);
      }
      flares.light.intensity = lightScale * 26 * Math.min(2, sum / flares.items.length) * (0.3 + 0.7 * flareLevel);
      for (const m of flares.smoke) {
        m.life += dt * m.speed * (0.5 + flareLevel);
        if (m.life > 3) m.life -= 3;
        const k = m.life / 3;
        m.sprite.position.set(m.base.x + m.drift * k * 2, m.base.y + 0.4 + k * 2.6, m.base.z + 0.1);
        const sz = 0.5 + k * 2.2;
        m.sprite.scale.set(sz, sz, 1);
        m.sprite.material.opacity = Math.sin(Math.PI * k) * 0.16 * (0.3 + 0.7 * flareLevel);
      }
    }
    function updateBus(alpha, time) {
      if (!busView) { busObj.visible = false; lanes.forEach(m => { m.visible = false; }); laneFor = null; return; }
      const v = busView;
      if (laneFor !== v.path) { layoutLanes(v.path); laneFor = v.path; }
      if (v.warn) {
        laneMat.opacity = 0.18 + 0.2 * (0.5 + 0.5 * Math.sin(time * 14));
        busObj.visible = false;
        return;
      }
      laneMat.opacity = 0.14;
      busObj.visible = true;
      const d = lerp(v.from, v.to, alpha);
      const c = pathAt(v.path, d);
      const ahead = pathAt(v.path, d + 0.5), behind = pathAt(v.path, d - 0.5);
      const hx = ahead.x - behind.x, hz = ahead.z - behind.z;
      busObj.position.set(cellX(c.x), 0, cellZ(c.z));
      if (hx !== 0 || hz !== 0) busObj.rotation.y = Math.atan2(hx, hz);
      // taget: teksten læses fra venstre mod højre (eller oppefra og ned på lodrette strækninger)
      const th = busObj.rotation.y;
      const sgn = Math.abs(Math.sin(th)) > 0.35 ? Math.sign(Math.sin(th)) : Math.sign(Math.cos(th)) || 1;
      busObj.userData.roofPivot.rotation.y = sgn > 0 ? -Math.PI / 2 : Math.PI / 2;
      busObj.position.y = Math.sin(time * 30) * 0.008; // lille motorryst
    }

    /* ---------- konfetti ---------- */
    const confetti = [];
    const confGeo = new THREE.BoxGeometry(0.1, 0.02, 0.07);
    const confColors = [0xd62828, 0xffd60a, 0xffffff, 0x4cc9f0, 0xb5179e, 0x80ed99];
    for (let i = 0; i < 70; i++) {
      const m = new THREE.Mesh(confGeo, new THREE.MeshBasicMaterial({ color: confColors[i % confColors.length] }));
      m.visible = false;
      scene.add(m);
      confetti.push({ mesh: m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 });
    }
    function burst(x, z) {
      let n = 0;
      for (const c of confetti) {
        if (c.life > 0) continue;
        c.life = 0.9 + Math.random() * 0.6;
        c.mesh.visible = true;
        c.mesh.position.set(cellX(x), 0.4, cellZ(z));
        const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 3;
        c.vel.set(Math.cos(a) * s, 4 + Math.random() * 4, Math.sin(a) * s);
        c.spin.set(Math.random() * 12, Math.random() * 12, Math.random() * 12);
        if (++n >= 32) break;
      }
    }

    /* ---------- lyd ---------- */
    let actx = null, muted = false;
    try { muted = localStorage.getItem('fs_muted') === '1'; } catch (e) { /* ignorer */ }
    function ensureAudio() {
      if (actx) return;
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
    }
    function tone(freq, dur, type, vol, slideTo, delay) {
      if (!actx || muted) return;
      const t0 = actx.currentTime + (delay || 0);
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      g.gain.setValueAtTime(vol || 0.06, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(actx.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
    }
    const sfx = {
      eat() { tone(520, 0.09, 'square', 0.06); tone(780, 0.14, 'square', 0.06, null, 0.08); },
      crash() { tone(220, 0.5, 'sawtooth', 0.09, 50); },
      start() { tone(440, 0.08, 'square', 0.05); tone(660, 0.12, 'square', 0.05, null, 0.09); },
      win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, 'square', 0.06, null, i * 0.14)); },
      honk() { tone(233, 0.22, 'sawtooth', 0.07); tone(294, 0.22, 'sawtooth', 0.05); tone(233, 0.22, 'sawtooth', 0.07, null, 0.3); tone(294, 0.22, 'sawtooth', 0.05, null, 0.3); },
      steal() { tone(400, 0.28, 'square', 0.06, 120); },
      whistle() { [0, 0.14, 0.28].forEach(d => tone(2400, 0.1, 'sine', 0.05, 2900, d)); tone(2400, 0.4, 'sine', 0.05, 2000, 0.45); }
    };
    let toastTimer = null;
    function toast(text, ms) {
      const el = $('toast');
      el.textContent = text;
      el.classList.add('on');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => el.classList.remove('on'), ms || 2200);
    }
    function renderMute() { $('mute').textContent = muted ? '🔇 lyd fra (M)' : '🔊 lyd til (M)'; }
    $('mute').addEventListener('click', e => { e.stopPropagation(); toggleMute(); });
    function toggleMute() {
      muted = !muted;
      try { localStorage.setItem('fs_muted', muted ? '1' : '0'); } catch (e) { /* ignorer */ }
      renderMute();
    }
    renderMute();

    /* ---------- piger der følger slangen ---------- */
    let girls = [];
    onScaleChange = () => girls.forEach(applyTag);
    function setGirlName(girl, name) {
      const u = girl.userData;
      u.name = name;
      u.nameBack.material.map = nameTexture(name, false);
      u.tag.material.map = nameTexture(name, true);
      u.nameBack.material.needsUpdate = true; u.tag.material.needsUpdate = true;
    }
    function clearGirls() {
      girls.forEach(g => scene.remove(g));
      girls = [];
    }
    function addGirl(i, cell) {
      const g = makeGirl(i, i === 0);
      const u = g.userData;
      u.from.set(cellX(cell.x), 0, cellZ(cell.z));
      u.to.copy(u.from);
      g.position.copy(u.from);
      g.rotation.y = u.ang;
      scene.add(g);
      girls.push(g);
      return g;
    }
    function buildGirls() {
      clearGirls();
      logic.snake.forEach((c, i) => addGirl(i, c));
    }

    /* ---------- tilstand og HUD ---------- */
    let state = 'menu'; // menu | playing | paused | over
    let acc = 0;
    let stepMs = logic.stepMs();
    let shake = 0;
    let swapTimer = -1, swapBall = null, swapEaten = null, swapByBus = false;
    let best = 0;
    try { best = parseInt(localStorage.getItem('fs_best') || '0', 10) || 0; } catch (e) { best = 0; }

    function hud() {
      $('score').textContent = logic.score;
      $('len').textContent = logic.snake.length;
      $('best').textContent = best;
      if (typeof updateRoster === 'function') updateRoster();
    }
    function overlay(show, title, subtitle, text, btn) {
      $('overlay').classList.toggle('hidden', !show);
      if (!show) return;
      $('title').textContent = title;
      $('subtitle').textContent = subtitle;
      $('text').textContent = text;
      $('go').textContent = btn;
    }

    // Tilpasser banens størrelse til skærmen. Returnerer true, hvis størrelsen ændrede sig.
    function syncDims() {
      const d = computeDims();
      if (d.w === GW && d.h === GH) return false;
      GW = d.w; GH = d.h;
      logic.setSize(GW, GH);
      buildField();
      fitCamera();
      return true;
    }
    function onResize() {
      if (state === 'menu' && syncDims()) {
        ballCell = { x: logic.ball.x, z: logic.ball.z };
        ballObj.position.set(cellX(ballCell.x), 0.3, cellZ(ballCell.z));
        buildGirls();
        hud();
      }
      fitCamera();
    }
    window.addEventListener('resize', onResize);

    function startRound() {
      ensureAudio();
      syncDims();
      logic.reset();
      acc = 0; shake = 0; swapTimer = -1; swapByBus = false;
      busView = null;
      newLineup();
      subPending = false;
      nextSubAt = 4 + Math.floor(Math.random() * 5);   // første udskiftning efter 4–8 bolde
      $('sub').classList.add('hidden');
      $('toast').classList.remove('on');
      stepMs = logic.stepMs();
      ballCell = { x: logic.ball.x, z: logic.ball.z };
      ballObj.position.set(cellX(ballCell.x), 0.3, cellZ(ballCell.z));
      ballScale = 0;
      ballObj.visible = true;
      buildGirls();
      state = 'playing';
      overlay(false);
      hud();
      sfx.start();
    }
    function pauseToggle() {
      if (state === 'playing') {
        state = 'paused';
        overlay(true, 'Pause', 'Halvleg', 'Tag en slurk vand. Pigerne venter på dig.', 'Tryk for at fortsætte');
      } else if (state === 'paused') {
        state = 'playing';
        overlay(false);
      }
    }
    function primaryAction() {
      ensureAudio();
      if (state === 'menu' || state === 'over') startRound();
      else if (state === 'sub') { if (subLock <= 0) endSubstitution(); }
      else pauseToggle();
    }
    /* ---------- spillernavn og topliste ---------- */
    // Topliste i databasen (kun når siden kører som artifact med db-adgang); ellers gemmes en lokal topliste i browseren.
    // Supabase (offentlig topliste på tværs af alle spillere). Indsæt projektets anon/publishable-nøgle her.
    const SB_URL = 'https://awspixjiincjwgidqswg.supabase.co';
    const SB_KEY = 'sb_publishable_TcWoUDBXU1toZBrOeJhDMg_f5B05pO7';                       // <- anon / publishable key (IKKE service_role / sbp_)
    const sbOn = !!SB_KEY;
    const sbHead = { apikey: SB_KEY, 'Content-Type': 'application/json' };
    if (SB_KEY.indexOf('eyJ') === 0) sbHead.Authorization = 'Bearer ' + SB_KEY;   // kun ældre JWT-nøgler
    function sbLoad() {
      fetch(SB_URL + '/rest/v1/scores?select=name,score&order=score.desc&limit=10', { headers: sbHead })
        .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(rows => { board = rows.filter(r => r && r.name).map(r => ({ name: String(r.name), score: Number(r.score) || 0 })); renderBoard(); })
        .catch(e => { console.warn('hent topliste', e); sbMsg = 'Kunne ikke hente topliste: ' + (e && e.message || e); renderBoard('Kunne ikke hente topliste'); });
    }
    let board = [], dbCol = null, sbMsg = '';
    const nameInput = $('playerName');
    if (nameInput) {
      nameInput.value = playerName;
      ['click', 'touchstart', 'pointerdown'].forEach(ev => nameInput.addEventListener(ev, e => e.stopPropagation()));
      nameInput.addEventListener('input', () => {
        playerName = nameInput.value.trim().slice(0, 14);
        try { localStorage.setItem('fs_name', playerName); } catch (e) { /* ignorer */ }
      });
    }
    function renderBoard(note) {
      const el = $('board10'); if (!el) return;
      el.textContent = '';
      const h = document.createElement('div'); h.className = 'bh';
      h.textContent = (dbCol || sbOn) ? '🏆 Topliste' : '🏆 Din topliste';
      el.appendChild(h);
      if (sbMsg) { const m = document.createElement('div'); m.className = 'br'; m.style.cssText = 'font-size:12px;opacity:.85;display:block'; m.textContent = sbMsg; el.appendChild(m); }
      if (!board.length) { const d = document.createElement('div'); d.className = 'br'; d.textContent = note || 'Ingen scores endnu – bliv den første!'; el.appendChild(d); return; }
      board.slice(0, 10).forEach((r, i) => {
        const d = document.createElement('div'); d.className = 'br' + (playerName && r.name.toLowerCase() === playerName.toLowerCase() ? ' me' : '');
        const a = document.createElement('span'); a.textContent = (i + 1) + '. ' + r.name;
        const b = document.createElement('b'); b.textContent = r.score;
        d.appendChild(a); d.appendChild(b); el.appendChild(d);
      });
    }
    function loadLocalBoard() {
      try { board = JSON.parse(localStorage.getItem('fs_board') || '[]').filter(r => r && r.name); } catch (e) { board = []; }
      renderBoard();
    }
    function submitScore(score) {
      const name = (playerName || '').trim() || 'Anonym';
      if (score <= 0) return;
      if (sbOn) {
        fetch(SB_URL + '/rest/v1/rpc/submit_score', { method: 'POST', headers: sbHead, body: JSON.stringify({ p_name: name, p_score: score }) })
          .then(r => r.ok ? r.text().then(() => { sbMsg = '✓ Din score er gemt'; sbLoad(); })
            : r.text().then(t => { sbMsg = 'Kunne ikke gemme (' + r.status + ') ' + t.slice(0, 90); console.warn('submit_score', r.status, t); renderBoard(); }))
          .catch(e => { sbMsg = 'Ingen forbindelse til databasen: ' + (e && e.message || e); console.warn(e); renderBoard(); });
      } else if (dbCol) {
        const id = name.toLowerCase().replace(/[^a-z0-9æøå]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'anonym';
        const ref = dbCol.doc(id);
        ref.get().then(snap => {
          const old = snap.exists ? snap.data() : null;
          if (!old || (old.score || 0) < score) return ref.set({ name, score, at: Date.now() });
        }).catch(() => { /* ingen skriveadgang – ignorer */ });
      } else {
        const lo = board.find(r => r.name.toLowerCase() === name.toLowerCase());
        if (lo) { if (lo.score < score) lo.score = score; } else board.push({ name, score });
        board.sort((a, b) => b.score - a.score); board = board.slice(0, 20);
        try { localStorage.setItem('fs_board', JSON.stringify(board)); } catch (e) { /* ignorer */ }
        renderBoard();
      }
    }
    if (sbOn) { renderBoard('Henter topliste…'); sbLoad(); } else loadLocalBoard();
    try {
      if (!sbOn && window.claude && window.claude.use) {
        window.claude.use('db').then(db => {
          if (!db) return;
          dbCol = db.collection('scores');
          renderBoard('Henter topliste…');
          dbCol.orderBy('score', 'desc').limit(10).onSnapshot(snap => {
            board = snap.docs.map(d => d.data() || {}).filter(r => r.name).map(r => ({ name: String(r.name), score: Number(r.score) || 0 }));
            renderBoard();
          }, () => { dbCol = null; loadLocalBoard(); });
        }).catch(() => {});
      }
    } catch (e) { /* ingen db */ }

    function endRound(result) {
      state = 'over';
      submitScore(logic.score);
      if (logic.score > best) {
        best = logic.score;
        try { localStorage.setItem('fs_best', String(best)); } catch (e) { /* ignorer */ }
      }
      hud();
      const flash = $('flash');
      if (result.type === 'win') {
        sfx.win();
        overlay(true, 'Fuld bane!', 'Du vandt kampen', 'Hele banen er fyldt med spillere. Det kan ikke blive bedre. Point: ' + logic.score, 'Spil igen');
      } else {
        sfx.crash();
        shake = 1;
        flash.classList.add('on');
        setTimeout(() => flash.classList.remove('on'), 60);
        const why = result.reason === 'wall' ? 'Hovedet ramte sidelinjen – bolden er ude!' : 'Pigerne løb ind i hinanden. Det giver gult kort!';
        setTimeout(() => {
          if (state === 'over') overlay(true, 'Slutfløjt!', 'Point: ' + logic.score + ' · Spillere: ' + logic.snake.length, why, 'Ny kamp');
        }, 700);
      }
    }

    function doTick() {
      const prevLen = logic.snake.length;
      const res = logic.step();
      if (res.type === 'crash') { endRound(res); return; }
      // flyt pigerne: pige i går til slangens celle i
      for (let i = 0; i < girls.length; i++) {
        const u = girls[i].userData, c = logic.snake[i];
        u.from.copy(u.to);
        u.to.set(cellX(c.x), 0, cellZ(c.z));
        const dx = u.to.x - u.from.x, dz = u.to.z - u.from.z;
        if (dx !== 0 || dz !== 0) u.targetAng = Math.atan2(dx, dz);
      }
      if (logic.snake.length > prevLen) {
        // ny pige slutter sig til holdet på den gamle haleposition
        addGirl(logic.snake.length - 1, logic.snake[logic.snake.length - 1]);
        girls[girls.length - 1].userData.targetAng = girls[girls.length - 2].userData.targetAng;
        girls[girls.length - 1].userData.ang = girls[girls.length - 2].userData.ang;
        const joined = girls.length - 1;
        if (joined < NAMES.length) toast(nameFor(joined) + ' er med på holdet!', 1300);
      }
      // bus #19
      busView = res.busView || null;
      if (res.bus === 'spawn') {
        const v = res.busView;
        toast('🚌 Bus #19 på vej fra ' + v.entry + '!', 2600);
        sfx.honk();
      }
      if (res.type === 'eat' || res.type === 'win') {
        // bolden forsvinder, når hovedet er næsten fremme
        swapTimer = stepMs * 0.65 / 1000;
        swapEaten = res.eaten;
        swapBall = logic.ball;
        swapByBus = false;
        stepMs = logic.stepMs();
        hud();
        if (res.type === 'eat' && logic.balls >= nextSubAt) subPending = true;
        if (res.type === 'win') { endRound(res); }
      } else if (res.stolen) {
        // bussen når bolden under sin kørsel i dette skridt
        swapTimer = Math.max(0.04, (res.stolenAt / 2) * stepMs * 0.9 / 1000);
        swapEaten = res.stolen;
        swapBall = logic.ball;
        swapByBus = true;
      }
    }

    function applySwap() {
      burst(swapEaten.x, swapEaten.z);
      if (!swapByBus) flareBoost = 1;
      if (!swapByBus && subPending && state === 'playing') startSubstitution();
      if (swapByBus) { sfx.steal(); toast('🚌 Bus #19 spiste bolden! Ny bold på banen.', 2200); }
      else sfx.eat();
      swapByBus = false;
      if (swapBall) {
        ballCell = { x: swapBall.x, z: swapBall.z };
        ballObj.position.set(cellX(ballCell.x), 0.3, cellZ(ballCell.z));
        ballScale = 0;
      } else {
        ballObj.visible = false;
      }
      swapTimer = -1;
    }

    /* ---------- udskiftning med træner Morten ---------- */
    // Morten er en moderne leder: han spørger ind til, hvordan spillerne har det, og vil høre deres forslag.
    const MORTEN_QUOTES = [
      'Før jeg skifter: Hvordan føler I selv, det går? Jeg vil gerne høre jer.',
      'Har I et forslag til, hvordan vi skal skifte? Jeg lytter – ingen forkerte svar.',
      'Hvem synes I selv trænger til en pause? Jeg tager jeres mavefornemmelse med.',
      'Jeg har en idé til udskiftningen, men hvad tænker I? Det er jo jeres bane.',
      'Hvordan føles tempoet for jer lige nu? Sig til, hvis det er for højt eller for lavt.',
      'Tak for indsatsen. Hvad har I brug for fra mig, så I kan give endnu mere?',
      'Jeg vil gerne have, at alle føler sig hørt. Er der noget, jeg skal vide, før vi går i gang igen?'
    ];
    let subPending = false, subLock = 0, nextSubAt = 6;
    function updateRoster() {
      const el = $('roster');
      if (state === 'menu') { el.classList.remove('on'); return; }
      const n = Math.min(logic.snake.length, NAMES.length);
      const names = [];
      for (let i = 0; i < n; i++) names.push(i === 0 ? '<b>' + nameFor(i) + '</b>' : nameFor(i));
      const rest = logic.snake.length - n;
      el.innerHTML = names.join(' · ') + (rest > 0 ? ' · +' + rest + ' Insaf' : '');
      el.classList.add('on');
    }
    const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
    function startSubstitution() {
      subPending = false;
      state = 'sub';
      subLock = 1.4;
      nextSubAt = logic.balls + randInt(4, 8);           // næste udskiftning kommer efter 4–8 nye bolde
      // Tilfældig spiller går ud (helst en med eget navn); tilfældig fra bænken (eller Insaf) kommer ind.
      const n = Math.min(girls.length, NAMES.length);
      const idxs = [];
      for (let i = 1; i < n; i++) idxs.push(i);          // plads 0 er spilleren selv – hun skiftes ikke ud
      const from = idxs;
      let outName = '', inName = 'Insaf';
      if (from.length) {
        const idx = from[Math.floor(Math.random() * from.length)];
        outName = roster[idx] || 'Insaf';
        // Ind kommer en tilfældig fra bænken – og den, der går ud, tager plads på bænken (også Insaf).
        let pool = bench.filter(nm => nm !== outName);
        if (!pool.length) pool = ['Insaf'];
        inName = pool[Math.floor(Math.random() * pool.length)];
        const bi = bench.indexOf(inName);
        if (bi >= 0) bench.splice(bi, 1);
        if (bench.indexOf(outName) < 0) bench.push(outName);
        roster[idx] = inName;
        if (girls[idx]) setGirlName(girls[idx], inName);
      }
      logic.relief += 3;
      stepMs = logic.stepMs();
      $('subWho').innerHTML = outName
        ? 'Morten skifter: <span class="out">' + outName + ' ud</span> ➜ <span class="in">' + inName + ' ind</span>'
        : 'Morten kigger på holdet…';
      $('subQuote').textContent = '“' + MORTEN_QUOTES[Math.floor(Math.random() * MORTEN_QUOTES.length)] + '” – Morten, træner';
      $('subGo').classList.add('wait');
      $('sub').classList.remove('hidden');
      sfx.whistle();
      updateRoster();
    }
    function endSubstitution() {
      $('sub').classList.add('hidden');
      state = 'playing';
      toast('Friske ben! Farten er sænket lidt.', 1800);
    }
    $('sub').addEventListener('click', () => { if (state === 'sub') primaryAction(); });

    /* ---------- input ---------- */
    const DIRS = {
      ArrowUp: { x: 0, z: -1 }, KeyW: { x: 0, z: -1 },
      ArrowDown: { x: 0, z: 1 }, KeyS: { x: 0, z: 1 },
      ArrowLeft: { x: -1, z: 0 }, KeyA: { x: -1, z: 0 },
      ArrowRight: { x: 1, z: 0 }, KeyD: { x: 1, z: 0 }
    };
    window.addEventListener('keydown', e => {
      if (e.target && e.target.tagName === 'INPUT') return;   // skriver navn
      const code = e.code;
      if (DIRS[code]) {
        e.preventDefault();
        ensureAudio();
        if (state === 'menu' || state === 'over') {
          if (e.repeat) return;
          startRound();
        }
        if (state === 'playing') logic.turn(DIRS[code]);
      } else if (code === 'Space' || code === 'Enter') {
        e.preventDefault();
        if (!e.repeat) primaryAction();
      } else if (code === 'KeyP' || code === 'Escape') {
        if (state === 'playing' || state === 'paused') pauseToggle();
      } else if (code === 'KeyM') {
        toggleMute();
      } else if (code === 'KeyB') {
        if (state === 'playing' && !logic.bus) logic.busCountdown = 1; // kald på bus #19 nu
      }
    });
    $('overlay').addEventListener('click', primaryAction);
    let touch = null;
    window.addEventListener('touchstart', e => {
      const t = e.changedTouches[0];
      touch = { x: t.clientX, y: t.clientY };
    }, { passive: true });
    window.addEventListener('touchend', e => {
      if (!touch) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touch.x, dy = t.clientY - touch.y;
      touch = null;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
      ensureAudio();
      const d = Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx), z: 0 } : { x: 0, z: Math.sign(dy) };
      if (state === 'menu' || state === 'over') startRound();
      if (state === 'playing') logic.turn(d);
    }, { passive: true });
    window.addEventListener('blur', () => { if (state === 'playing') pauseToggle(); });

    // Pileknapper på skærmen (kun på touch-enheder)
    const pad = $('pad');
    const PAD_DIRS = { up: { x: 0, z: -1 }, down: { x: 0, z: 1 }, left: { x: -1, z: 0 }, right: { x: 1, z: 0 } };
    pad.querySelectorAll('button').forEach(btn => {
      const press = e => {
        e.preventDefault();
        e.stopPropagation();
        ensureAudio();
        btn.classList.add('down');
        const k = btn.dataset.dir;
        if (k === 'pause') { if (state === 'playing' || state === 'paused') pauseToggle(); return; }
        if (state === 'playing') logic.turn(PAD_DIRS[k]);
      };
      btn.addEventListener('pointerdown', press);
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => btn.addEventListener(ev, () => btn.classList.remove('down')));
      btn.addEventListener('contextmenu', e => e.preventDefault());
    });
    let padShown = null;
    function updatePad() {
      const show = isTouch && (state === 'playing' || state === 'paused');
      if (show !== padShown) { padShown = show; pad.classList.toggle('show', show); }
    }

    /* ---------- hovedløkke ---------- */
    buildGirls();
    hud();
    overlay(true, 'KB Snake', 'Sektion 12 er klar', 'Få pigerne til at løbe efter bolden. Hver bold får en ny spiller med på holdet – men rør ikke banens kant eller dig selv!', 'Tryk for at spille');

    let last = performance.now();
    let time = 0;
    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += dt;

      if (state === 'playing') {
        acc += dt * 1000;
        while (acc >= stepMs && state === 'playing') {
          acc -= stepMs;
          doTick();
        }
      }
      if (swapTimer >= 0 && state !== 'paused') {
        swapTimer -= dt;
        if (swapTimer < 0) applySwap();
      }
      const alpha = state === 'over' ? 1 : clamp01(acc / stepMs);

      // pigerne
      const runTarget = state === 'playing' ? 1 : 0;
      const stride = Math.PI / (stepMs / 1000) * 0.62;
      for (let i = 0; i < girls.length; i++) {
        const g = girls[i], u = g.userData;
        g.position.lerpVectors(u.from, u.to, alpha);
        u.ang = lerpAngle(u.ang, u.targetAng, 1 - Math.exp(-dt * 16));
        g.rotation.y = u.ang;
        u.run += (runTarget - u.run) * (1 - Math.exp(-dt * 9));
        if (state !== 'paused') u.phase += dt * stride * (0.25 + 0.75 * u.run);
        const s = Math.sin(u.phase) * u.run;
        u.legs[0].rotation.x = s * 0.95;
        u.legs[1].rotation.x = -s * 0.95;
        u.arms[0].rotation.x = -s * 0.85;
        u.arms[1].rotation.x = s * 0.85;
        u.body.position.y = Math.abs(Math.sin(u.phase)) * 0.045 * u.run;
        u.tailPivot.rotation.x = 0.25 + Math.sin(u.phase * 1) * 0.35 * u.run;
        u.tailPivot.rotation.z = Math.cos(u.phase) * 0.25 * u.run;
        if (state === 'menu' || state === 'paused') {
          u.body.position.y = Math.sin(time * 2 + i) * 0.01;
        }
        if (state === 'over' && i === 0) {
          u.fall = Math.min(1.45, u.fall + dt * 4);
          g.rotation.x = u.fall;
          g.position.y = Math.sin(u.fall / 1.45 * Math.PI / 2) * 0.1;
        } else if (g.rotation.x !== 0 && state !== 'over') {
          g.rotation.x = 0; g.position.y = 0; u.fall = 0;
        }
      }

      // bolden
      ballScale = Math.min(1, ballScale + dt * 4);
      const sc = ballScale < 1 ? 1 - Math.pow(1 - ballScale, 3) : 1;
      const bounce = Math.abs(Math.sin(time * 4.2)) * 0.22;
      ballObj.position.y = 0.3 + bounce;
      ballObj.scale.setScalar(Math.max(0.001, sc));
      ballObj.userData.mesh.rotation.x += dt * 2.2;
      ballObj.userData.mesh.rotation.z += dt * 1.4;

      updatePad();
      if (state === 'sub') {
        subLock = Math.max(0, subLock - dt);
        if (subLock === 0) $('subGo').classList.remove('wait');
      }
      updateFlares(dt, time);
      updateBus(alpha, time);

      // konfetti
      for (const c of confetti) {
        if (c.life <= 0) continue;
        c.life -= dt;
        c.vel.y -= 14 * dt;
        c.mesh.position.addScaledVector(c.vel, dt);
        if (c.mesh.position.y < 0.03) { c.mesh.position.y = 0.03; c.vel.multiplyScalar(0.0); c.spin.multiplyScalar(0.0); }
        c.mesh.rotation.x += c.spin.x * dt; c.mesh.rotation.y += c.spin.y * dt; c.mesh.rotation.z += c.spin.z * dt;
        c.mesh.scale.setScalar(Math.min(1, c.life * 2.5));
        if (c.life <= 0) c.mesh.visible = false;
      }

      // kamera-rystelse ved straffe
      shake = Math.max(0, shake - dt * 2.2);
      camera.position.set(
        camBase.x + (Math.random() - 0.5) * shake * 0.7,
        camBase.y + (Math.random() - 0.5) * shake * 0.4,
        camBase.z + (Math.random() - 0.5) * shake * 0.7
      );
      camera.lookAt(0, 0, 0);

      renderer.render(scene, camera);
    }
    requestAnimationFrame(frame);

    // Åbent til test og fejlsøgning
    window.__fs = {
      logic,
      get state() { return state; },
      get girls() { return girls.length; },
      get busView() { return busView; },
      get roster() { return roster.slice(); },
      get bench() { return bench.slice(); },
      start: startRound,
      primary: primaryAction,
      tick: doTick,
      forceStep: ms => { stepMs = ms; }
    };
  })();
}
