'use strict';
/* ==========================================================================
   Fodboldpiger Snake  –  klassisk Nokia-snake med fodboldpiger og en bold.
   Al 3D-grafik (piger, bold, bane, tribuner, konfetti) er bygget i kode med Three.js.
   Del 1: ren spillogik (ingen grafik, kan testes i Node)
   Del 2: Three.js-visning, input, lyd og HUD
   ========================================================================== */

const GRID = 20;

/* ------------------------------ Del 1: logik ------------------------------ */
class SnakeLogic {
  constructor(n, rng) {
    this.n = n || GRID;
    this.rng = rng || Math.random;
    this.reset();
  }
  reset() {
    const c = Math.floor(this.n / 2);
    this.snake = [{ x: c - 2, z: c }, { x: c - 3, z: c }, { x: c - 4, z: c }]; // [0] = hoved
    this.dir = { x: 1, z: 0 };
    this.queue = [];
    this.balls = 0;
    this.score = 0;
    this.alive = true;
    this.won = false;
    this.ball = this.spawnBall();
  }
  spawnBall() {
    const occ = new Set(this.snake.map(s => s.z * this.n + s.x));
    const free = [];
    for (let z = 0; z < this.n; z++) {
      for (let x = 0; x < this.n; x++) {
        if (!occ.has(z * this.n + x)) free.push({ x, z });
      }
    }
    if (!free.length) return null;
    return free[Math.floor(this.rng() * free.length)];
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
  step() {
    if (!this.alive) return { type: 'dead' };
    if (this.queue.length) this.dir = this.queue.shift();
    const h = this.snake[0];
    const nx = h.x + this.dir.x, nz = h.z + this.dir.z;
    if (nx < 0 || nx >= this.n || nz < 0 || nz >= this.n) {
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
  stepMs() { return Math.max(80, 170 - this.balls * 4); }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { SnakeLogic, GRID };

/* ---------------------------- Del 2: visning ------------------------------ */
if (typeof window !== 'undefined' && typeof THREE !== 'undefined') {
  (function startGame() {
    const N = GRID;
    const logic = new SnakeLogic(N);
    const $ = id => document.getElementById(id);

    /* ---------- hjælpefunktioner ---------- */
    const cellX = x => x - N / 2 + 0.5;
    const cellZ = z => z - N / 2 + 0.5;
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
    function resize() {
      const w = window.innerWidth, h = window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const k = Math.max(1, 1.15 / camera.aspect);
      camBase.set(0, 24 * k, 15.5 * k);
      camera.position.copy(camBase);
      camera.lookAt(0, 0, 0.4);
      camera.updateProjectionMatrix();
    }
    window.addEventListener('resize', resize);
    resize();

    scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x2f5a2f, 0.75));
    const sun = new THREE.DirectionalLight(0xffffff, 1.15);
    sun.position.set(8, 18, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 50;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    /* ---------- bane ---------- */
    function pitchTexture() {
      const S = 1024, c = document.createElement('canvas');
      c.width = c.height = S;
      const g = c.getContext('2d');
      const cell = S / N;
      for (let i = 0; i < N; i++) {
        g.fillStyle = i % 2 ? '#3d9a3c' : '#47ab45';
        g.fillRect(i * cell, 0, cell + 1, S);
      }
      g.strokeStyle = 'rgba(255,255,255,.92)';
      g.lineWidth = 6;
      const m = 6;
      g.strokeRect(m, m, S - 2 * m, S - 2 * m);
      g.beginPath(); g.moveTo(m, S / 2); g.lineTo(S - m, S / 2); g.stroke();
      g.beginPath(); g.arc(S / 2, S / 2, S * 0.12, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(S / 2, S / 2, 8, 0, Math.PI * 2); g.fill();
      // straffesparksfelter
      const bw = S * 0.5, bh = S * 0.15, gw = S * 0.26, gh = S * 0.055;
      g.strokeRect((S - bw) / 2, m, bw, bh);
      g.strokeRect((S - bw) / 2, S - m - bh, bw, bh);
      g.strokeRect((S - gw) / 2, m, gw, gh);
      g.strokeRect((S - gw) / 2, S - m - gh, gw, gh);
      g.beginPath(); g.arc(S / 2, m + bh, S * 0.07, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke();
      g.beginPath(); g.arc(S / 2, S - m - bh, S * 0.07, 1.2 * Math.PI, 1.8 * Math.PI); g.stroke();
      const t = new THREE.CanvasTexture(c);
      setSRGB(t);
      t.anisotropy = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;
      return t;
    }
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(N, N), new THREE.MeshStandardMaterial({ map: pitchTexture(), roughness: 1 }));
    pitch.rotation.x = -Math.PI / 2;
    pitch.receiveShadow = true;
    scene.add(pitch);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({ color: 0x1c4a24, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    scene.add(ground);

    // reklamebander rundt om banen (med åbning ved målene)
    function adTexture() {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 64;
      const g = c.getContext('2d');
      const cols = ['#d62828', '#ffffff', '#1d4e89', '#ffffff'];
      const words = ['FODBOLD', 'PIGER', 'MÅL!', 'SNAKE'];
      for (let i = 0; i < 4; i++) {
        g.fillStyle = cols[i];
        g.fillRect(i * 128, 0, 128, 64);
        g.fillStyle = i % 2 ? '#d62828' : '#ffffff';
        g.font = 'bold 30px sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(words[i], i * 128 + 64, 34);
      }
      const t = new THREE.CanvasTexture(c);
      setSRGB(t);
      t.wrapS = THREE.RepeatWrapping;
      return t;
    }
    const adTex = adTexture();
    function board(w, d, x, z, repeat) {
      const t = adTex.clone();
      t.needsUpdate = true;
      t.repeat.set(repeat, 1);
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.55, d), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }));
      m.position.set(x, 0.275, z);
      m.castShadow = true; m.receiveShadow = true;
      scene.add(m);
    }
    const E = N / 2 + 0.2;
    board(0.3, N + 0.7, -E, 0, 5);
    board(0.3, N + 0.7, E, 0, 5);
    const segW = (N + 0.7 - 5) / 2;
    [-1, 1].forEach(s => {
      const cx = s * (2.5 + segW / 2);
      board(segW, 0.3, cx, -E, 2);
      board(segW, 0.3, cx, E, 2);
    });

    // mål
    function goal(z, dirSign) {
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
      scene.add(g);
      shadowAll(g, true, false);
      net.castShadow = false;
    }
    goal(-(E + 0.6), -1);
    goal(E + 0.6, 1);

    // tribuner med publikum (instanced)
    const crowdGeo = new THREE.SphereGeometry(0.21, 8, 6);
    const crowdBodyGeo = new THREE.BoxGeometry(0.34, 0.32, 0.24);
    function stand(px, pz, rotY, length) {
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
          col.setHSL(Math.random(), 0.65, 0.5);
          bodies.setColorAt(idx, col);
          d.position.y = h + 0.5;
          d.updateMatrix();
          heads.setMatrixAt(idx, d.matrix);
          col.setHex(skins[Math.floor(Math.random() * skins.length)]);
          heads.setColorAt(idx, col);
          idx++;
        }
      }
      heads.instanceMatrix.needsUpdate = true; bodies.instanceMatrix.needsUpdate = true;
      if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
      if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
      grp.add(heads); grp.add(bodies);
      scene.add(grp);
    }
    stand(0, -(E + 2.4), 0, N + 10);
    stand(E + 1.4, 0, -Math.PI / 2, N + 4);
    stand(-(E + 1.4), 0, Math.PI / 2, N + 4);

    // lysmaster og stjerner (kulisse)
    [[-1, -1], [1, -1]].forEach(([sx, sz]) => {
      const g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 11, 8), mat(0x888d96));
      pole.position.y = 5.5; g.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.3, 0.4), new THREE.MeshBasicMaterial({ color: 0xfff6d6 }));
      head.position.y = 11.4; head.rotation.x = 0.4; g.add(head);
      g.position.set(sx * 17, 0, sz * 15);
      scene.add(g);
    });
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

    function makeGirl(index, isCaptain) {
      const root = new THREE.Group();
      root.rotation.order = 'YXZ';
      const skin = SKINS[index % SKINS.length];
      const hair = isCaptain ? 0x6a2c1a : HAIRS[(index * 3 + 1) % HAIRS.length];
      const jersey = isCaptain ? 0xffd60a : 0xd62828;
      const shorts = isCaptain ? 0xd62828 : 0xffffff;
      const sock = isCaptain ? 0xffd60a : 0xd62828;

      const body = new THREE.Group();
      root.add(body);

      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.27, 0.19), mat(jersey));
      torso.position.y = 0.58; body.add(torso);
      const sh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.13, 0.19), mat(shorts));
      sh.position.y = 0.4; body.add(sh);
      // trøje-krave og stribe
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.325, 0.045, 0.195), mat(isCaptain ? 0x222222 : 0xffffff));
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
      const band = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), mat(isCaptain ? 0xffffff : 0xffd60a));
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
          const band2 = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 8), mat(0xffffff));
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
      const numMat = new THREE.MeshBasicMaterial({ map: numberTexture(n, isCaptain ? '#111111' : '#ffffff'), transparent: true });
      const num = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), numMat);
      num.position.set(0, 0.585, -0.0955);
      num.rotation.y = Math.PI;
      body.add(num);

      shadowAll(root, true, false);
      num.castShadow = false;

      root.userData = {
        body, legs, arms, tailPivot,
        phase: Math.random() * Math.PI * 2, run: 0, ang: Math.PI / 2, targetAng: Math.PI / 2,
        from: new THREE.Vector3(), to: new THREE.Vector3(), fall: 0
      };
      root.scale.setScalar(1.08);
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
      win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, 'square', 0.06, null, i * 0.14)); }
    };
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
    let swapTimer = -1, swapBall = null, swapEaten = null;
    let best = 0;
    try { best = parseInt(localStorage.getItem('fs_best') || '0', 10) || 0; } catch (e) { best = 0; }

    function hud() {
      $('score').textContent = logic.score;
      $('len').textContent = logic.snake.length;
      $('best').textContent = best;
    }
    function overlay(show, title, subtitle, text, btn) {
      $('overlay').classList.toggle('hidden', !show);
      if (!show) return;
      $('title').textContent = title;
      $('subtitle').textContent = subtitle;
      $('text').textContent = text;
      $('go').textContent = btn;
    }

    function startRound() {
      ensureAudio();
      logic.reset();
      acc = 0; shake = 0; swapTimer = -1;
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
      else pauseToggle();
    }
    function endRound(result) {
      state = 'over';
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
      }
      if (res.type === 'eat' || res.type === 'win') {
        // bolden forsvinder, når hovedet er næsten fremme
        swapTimer = stepMs * 0.65 / 1000;
        swapEaten = res.eaten;
        swapBall = logic.ball;
        stepMs = logic.stepMs();
        hud();
        if (res.type === 'win') { endRound(res); }
      }
    }

    function applySwap() {
      burst(swapEaten.x, swapEaten.z);
      sfx.eat();
      if (swapBall) {
        ballCell = { x: swapBall.x, z: swapBall.z };
        ballObj.position.set(cellX(ballCell.x), 0.3, cellZ(ballCell.z));
        ballScale = 0;
      } else {
        ballObj.visible = false;
      }
      swapTimer = -1;
    }

    /* ---------- input ---------- */
    const DIRS = {
      ArrowUp: { x: 0, z: -1 }, KeyW: { x: 0, z: -1 },
      ArrowDown: { x: 0, z: 1 }, KeyS: { x: 0, z: 1 },
      ArrowLeft: { x: -1, z: 0 }, KeyA: { x: -1, z: 0 },
      ArrowRight: { x: 1, z: 0 }, KeyD: { x: 1, z: 0 }
    };
    window.addEventListener('keydown', e => {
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

    /* ---------- hovedløkke ---------- */
    buildGirls();
    hud();
    overlay(true, 'Fodboldpiger', 'Snake', 'Få pigerne til at løbe efter bolden. Hver bold får en ny spiller med på holdet – men rør ikke banens kant eller dig selv!', 'Tryk for at spille');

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
      camera.lookAt(0, 0, 0.4);

      renderer.render(scene, camera);
    }
    requestAnimationFrame(frame);

    // Åbent til test og fejlsøgning
    window.__fs = {
      logic,
      get state() { return state; },
      get girls() { return girls.length; },
      start: startRound,
      tick: doTick,
      forceStep: ms => { stepMs = ms; }
    };
  })();
}
