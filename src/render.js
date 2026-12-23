import * as THREE from 'three';
import { C, BUSHES, inBush } from './sim.js';

const TAU = Math.PI * 2;
const TEAM = [
  { robe: 0x2f62c8, dark: 0x1b3a7a, glow: 0x5fb4ff, css: '#4aa3ff' },
  { robe: 0xc0343c, dark: 0x6e1a24, glow: 0xff6a5a, css: '#ff5a5a' },
];

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = 2;
  return t;
}
function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export class Renderer {
  constructor(canvas, overlay, opts = {}) {
    this.canvas = canvas; this.ov = overlay; this.ctx = overlay.getContext('2d');
    this.quality = 1;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: !!opts.alpha, preserveDrawingBuffer: !!opts.alpha });
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x24375c);
    this.scene.fog = new THREE.Fog(0x2a4068, 30, 70);
    this.cam = new THREE.PerspectiveCamera(42, 1, 0.5, 140);
    this.yaw = 0; this.camPos = new THREE.Vector3(); this.camTarget = new THREE.Vector3();
    this.objs = new Map(); this.fx = []; this.nums = []; this.time = 0; this.myId = 0; this.myTeam = 0;
    this.ray = new THREE.Raycaster(); this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.tmpV = new THREE.Vector3();
    this.initMaterials(); this.buildMap(); this.buildAim();
    this.resize(); addEventListener('resize', () => this.resize());
  }

  setQuality(q) {
    this.quality = q;
    this.snow.visible = q > 0;
    this.decorHi.visible = q > 0;
    if (this.mistG) this.mistG.visible = false;
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, this.quality > 0 ? 1.75 : 1);
    this.r.setPixelRatio(this.quality > 0 ? dpr : Math.min(dpr, 0.85));
    this.r.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.cam.fov = w < h ? 60 : 42;
    this.cam.updateProjectionMatrix();
    const od = Math.min(devicePixelRatio || 1, 2);
    this.ov.width = w * od; this.ov.height = h * od; this.od = od;
    this.W = w; this.H = h;
  }

  // ------------------------------------------------------------ materials
  initMaterials() {
    const g = new THREE.DataTexture(new Uint8Array([70, 70, 70, 255, 160, 160, 160, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
    g.minFilter = g.magFilter = THREE.NearestFilter; g.needsUpdate = true;
    this.grad = g;
    this.mcache = {};
    this.glowTex = canvasTex(64, 64, (c, w, h) => {
      const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = gr; c.fillRect(0, 0, w, h);
    });
    this.shadowTex = canvasTex(64, 64, (c) => {
      const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(0,0,20,.55)'); gr.addColorStop(1, 'rgba(0,0,20,0)');
      c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
    });
    this.windTex = canvasTex(128, 128, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      const R = rng(7);
      for (let i = 0; i < 26; i++) {
        const y = R() * h, x = R() * w, l = 30 + R() * 70;
        c.strokeStyle = `rgba(255,255,255,${0.3 + R() * 0.7})`; c.lineWidth = 1 + R() * 3;
        c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + l / 2, y - 6, x + l, y); c.stroke();
        c.beginPath(); c.moveTo(x - w, y); c.quadraticCurveTo(x - w + l / 2, y - 6, x - w + l, y); c.stroke();
      }
    }, [1, 1]);
    this.slashGeo = new THREE.RingGeometry(1.0, 2.3, 18, 1, -1.0, 2.0); this.slashGeo.rotateX(-Math.PI / 2);
    this.thrustGeo = new THREE.PlaneGeometry(1, 0.8); this.thrustGeo.translate(0.5, 0, 0); this.thrustGeo.rotateX(-Math.PI / 2);
    this.ringGeo = new THREE.RingGeometry(0.85, 1, 40); this.ringGeo.rotateX(-Math.PI / 2);
    this.discGeo = new THREE.CircleGeometry(1, 20); this.discGeo.rotateX(-Math.PI / 2);
    this.lineGeo = new THREE.PlaneGeometry(1, 0.12);
  }
  toon(color, emissive = 0, ei = 1) {
    const k = color + ':' + emissive + ':' + ei;
    if (!this.mcache[k]) this.mcache[k] = new THREE.MeshToonMaterial({ color, gradientMap: this.grad, emissive, emissiveIntensity: ei });
    return this.mcache[k];
  }
  basic(color, opacity = 1, add = true, map = null) {
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, map,
      blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide });
  }

  // ------------------------------------------------------------ map
  buildMap() {
    const S = this.scene;
    S.add(new THREE.HemisphereLight(0xe4f1ff, 0x3a4a6e, 1.15));
    const sun = new THREE.DirectionalLight(0xfff0d8, 1.6); sun.position.set(-20, 40, 18); S.add(sun);
    const rim = new THREE.DirectionalLight(0x9fd4ff, 0.6); rim.position.set(15, 12, -30); S.add(rim);

    const stone = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#5d6b86'; c.fillRect(0, 0, w, h);
      const R = rng(3);
      const rows = 4, rh = h / rows;
      for (let r = 0; r < rows; r++) {
        let x = r % 2 ? -32 : 0;
        while (x < w) {
          const bw = 48 + R() * 40, sh = 165 + R() * 55, warm = R() < 0.25;
          c.fillStyle = warm ? `rgb(${sh * 0.92 | 0},${sh * 0.86 | 0},${sh * 0.8 | 0})` : `rgb(${sh * 0.8 | 0},${sh * 0.87 | 0},${sh | 0})`;
          c.fillRect(x + 3, r * rh + 3, bw - 6, rh - 6);
          c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(x + 3, r * rh + 3, bw - 6, 5);
          x += bw;
        }
      }
      for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(240,248,255,${R() * 0.35})`; c.beginPath(); c.arc(R() * w, R() * h, 2 + R() * 7, 0, TAU); c.fill(); }
    }, [22, 3.5]);
    stone.colorSpace = THREE.SRGBColorSpace;

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(124, 2, 19.2), new THREE.MeshToonMaterial({ map: stone, gradientMap: this.grad }));
    bridge.position.y = -1; S.add(bridge);
    // center path
    const path = new THREE.Mesh(new THREE.PlaneGeometry(118, 7), new THREE.MeshToonMaterial({ color: 0x8c96a8, gradientMap: this.grad, transparent: true, opacity: 0.35 }));
    path.rotation.x = -Math.PI / 2; path.position.y = 0.01; S.add(path);
    // underside
    const under = new THREE.Mesh(new THREE.BoxGeometry(122, 5, 16), this.toon(0x2e3a52)); under.position.y = -4.5; S.add(under);
    for (let x = -50; x <= 50; x += 20) {
      const arch = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3, 16, 8), this.toon(0x3a4862));
      arch.position.set(x, -13, 0); S.add(arch);
    }
    // snow edges
    const snowM = this.toon(0xf2f8ff);
    for (const s of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(124, 0.25, 1.6), snowM); strip.position.set(0, 0.05, s * 9.1); S.add(strip);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(124, 0.7, 0.6), this.toon(0x8a97ac)); wall.position.set(0, 0.35, s * 9.9); S.add(wall);
    }
    // posts + lanterns (instanced)
    const posts = [], R = rng(11);
    for (let x = -60; x <= 60; x += 4) for (const s of [-1, 1]) posts.push([x, s * 9.9]);
    const postM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 1.5, 0.9), this.toon(0x9aa7bc), posts.length);
    const capM = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 0.3, 1.1), snowM, posts.length);
    const lampM = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.28), this.toon(0xffc46b, 0xffa53a, 1.2), posts.length);
    const m4 = new THREE.Matrix4();
    posts.forEach(([x, z], i) => {
      m4.makeTranslation(x, 0.75, z); postM.setMatrixAt(i, m4);
      m4.makeTranslation(x, 1.6, z); capM.setMatrixAt(i, m4);
      m4.makeTranslation(x, i % 4 < 2 ? 2.05 : -50, z); lampM.setMatrixAt(i, m4);
    });
    S.add(postM, capM, lampM);

    // bases
    for (const tm of [0, 1]) {
      const sx = tm ? 1 : -1;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(12, 11, 2, 10), new THREE.MeshToonMaterial({ map: stone, gradientMap: this.grad }));
      base.position.set(sx * 62, -1.01, 0); S.add(base);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(5, 0.18, 6, 40), this.toon(TEAM[tm].glow, TEAM[tm].glow, 1.5));
      ring.rotation.x = Math.PI / 2; ring.position.set(sx * C.FOUNT_X, 0.1, 0); S.add(ring);
      const pad = new THREE.Mesh(this.discGeo, this.basic(TEAM[tm].glow, 0.18)); pad.scale.setScalar(5); pad.position.set(sx * C.FOUNT_X, 0.03, 0); S.add(pad);
      // gate arches
      for (const s of [-1, 1]) {
        const pil = new THREE.Mesh(new THREE.BoxGeometry(1.4, 7, 1.4), this.toon(0x7d8aa2)); pil.position.set(sx * 46, 3.5, s * 8.4); S.add(pil);
        const top = new THREE.Mesh(new THREE.ConeGeometry(1.2, 1.6, 4), snowM); top.position.set(sx * 46, 7.8, s * 8.4); top.rotation.y = Math.PI / 4; S.add(top);
        const ban = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 3.2), this.toon(TEAM[tm].robe)); ban.position.set(sx * 46 - sx * 0.75, 4.6, s * 8.4); ban.rotation.y = Math.PI / 2; S.add(ban);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.9, 18.5), this.toon(0x6a7790)); beam.position.set(sx * 46, 7.1, 0); S.add(beam);
    }
    // relic pads
    this.relicMeshes = [[-15, 6], [15, -6]].map(([x, z]) => {
      const g = new THREE.Group(); g.position.set(x, 0, z);
      const pad = new THREE.Mesh(this.ringGeo, this.basic(0x7dffb0, 0.6)); pad.scale.setScalar(1.1); g.add(pad);
      const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 0), this.toon(0x6dffa6, 0x2dff86, 1)); orb.position.y = 1; g.add(orb);
      g.userData.orb = orb; S.add(g); return g;
    });

    // cliffs, pines, ice (cheap instanced decor)
    const decor = new THREE.Group(); this.decorHi = new THREE.Group(); S.add(decor, this.decorHi);
    const rockGeo = new THREE.IcosahedronGeometry(1, 0), coneGeo = new THREE.ConeGeometry(1, 2.6, 6), iceGeo = new THREE.OctahedronGeometry(1, 0);
    const rocks = [], pines = [], ice = [];
    for (let i = 0; i < 90; i++) {
      const s = i % 2 ? 1 : -1, x = -66 + R() * 132, z = s * (14 + R() * 16), sc = 2 + R() * 4;
      rocks.push([x, -7 + R() * 4 - Math.abs(z) * 0.12, z, sc, R() * TAU]);
      if (R() < 0.7) pines.push([x + R() * 2, -3.5 + R() * 2 - Math.abs(z) * 0.12 + sc * 0.5, z, 0.8 + R() * 0.9]);
      if (R() < 0.25) ice.push([x, -3 - R() * 4, z * 0.9, 0.5 + R() * 1.2, R() * TAU]);
    }
    const rockI = new THREE.InstancedMesh(rockGeo, this.toon(0x51617f), rocks.length);
    const snowCap = new THREE.InstancedMesh(rockGeo, snowM, rocks.length);
    const q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), e = new THREE.Euler();
    rocks.forEach(([x, y, z, sc, r], i) => {
      e.set(0, r, 0.2); q.setFromEuler(e);
      m4.compose(pv.set(x, y, z), q, sv.set(sc * 1.4, sc, sc)); rockI.setMatrixAt(i, m4);
      m4.compose(pv.set(x, y + sc * 0.55, z), q, sv.set(sc * 1.1, sc * 0.45, sc * 0.8)); snowCap.setMatrixAt(i, m4);
    });
    decor.add(rockI, snowCap);
    const pineI = new THREE.InstancedMesh(coneGeo, this.toon(0x1f5a52), pines.length * 2);
    const pineS = new THREE.InstancedMesh(coneGeo, snowM, pines.length);
    pines.forEach(([x, y, z, sc], i) => {
      q.identity();
      m4.compose(pv.set(x, y, z), q, sv.set(sc, sc, sc)); pineI.setMatrixAt(i * 2, m4);
      m4.compose(pv.set(x, y + sc * 1.1, z), q, sv.set(sc * 0.7, sc * 0.8, sc * 0.7)); pineI.setMatrixAt(i * 2 + 1, m4);
      m4.compose(pv.set(x, y + sc * 1.9, z), q, sv.set(sc * 0.35, sc * 0.3, sc * 0.35)); pineS.setMatrixAt(i, m4);
    });
    this.decorHi.add(pineI, pineS);
    const iceI = new THREE.InstancedMesh(iceGeo, this.toon(0x9fe3ff, 0x3fa8ff, 0.6), ice.length);
    ice.forEach(([x, y, z, sc, r], i) => { e.set(0.3, r, 0); q.setFromEuler(e); m4.compose(pv.set(x, y, z), q, sv.set(sc * 0.6, sc * 1.8, sc * 0.6)); iceI.setMatrixAt(i, m4); });
    this.decorHi.add(iceI);
    const abyss = new THREE.Mesh(new THREE.PlaneGeometry(300, 200), new THREE.MeshBasicMaterial({ color: 0x152544 }));
    abyss.rotation.x = -Math.PI / 2; abyss.position.y = -18; S.add(abyss);

    // snow
    const N = 260, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { pos[i * 3] = (R() - 0.5) * 50; pos[i * 3 + 1] = R() * 22; pos[i * 3 + 2] = (R() - 0.5) * 36; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.snow = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.18, transparent: true, opacity: 0.85, depthWrite: false }));
    S.add(this.snow);

    // tower range ring
    this.towerRing = new THREE.Mesh(this.ringGeo, this.basic(0xff4040, 0.55, false));
    this.towerRing.scale.setScalar(C.TW.range); this.towerRing.position.y = 0.06; this.towerRing.visible = false; S.add(this.towerRing);

    // fog of war: a low-res canvas laid over the lane, dark wherever my team has no vision.
    // canvas x 0..256 = world x -66..66, canvas y 0..48 = world z -12..12
    const fc = document.createElement('canvas'); fc.width = 256; fc.height = 48;
    this.fogCanvas = fc; this.fogCtx = fc.getContext('2d'); this.fogOn = true;
    this.fogTex = new THREE.CanvasTexture(fc);
    const fog = new THREE.Mesh(new THREE.PlaneGeometry(132, 24), new THREE.MeshBasicMaterial({ map: this.fogTex, transparent: true, depthWrite: false }));
    fog.rotation.x = -Math.PI / 2; fog.position.y = 0.14; fog.renderOrder = 2; this.fogMesh = fog; S.add(fog);
    this.seen = new Set();

    // bushes: clumps of chunky grass blades; each bush has its own materials so it can fade
    this.bushes = BUSHES.map((b, bi) => {
      const g = new THREE.Group(); g.position.set(b.x, 0, b.z);
      const dark = new THREE.MeshToonMaterial({ color: 0x1f6a4a, gradientMap: this.grad, transparent: true });
      const light = new THREE.MeshToonMaterial({ color: 0x3fa86a, gradientMap: this.grad, transparent: true });
      const tip = new THREE.MeshToonMaterial({ color: 0xdff6ff, gradientMap: this.grad, transparent: true });
      const base = new THREE.Mesh(new THREE.BoxGeometry(b.w, 0.12, b.d), new THREE.MeshToonMaterial({ color: 0x184a36, gradientMap: this.grad, transparent: true }));
      base.position.y = 0.06; g.add(base);
      const blade = new THREE.ConeGeometry(0.22, 1.5, 4);
      const R = rng(40 + bi), n = Math.round(b.w * b.d * 2.2);
      const im = new THREE.InstancedMesh(blade, dark, n), im2 = new THREE.InstancedMesh(blade, light, Math.round(n / 2));
      const snowCap = new THREE.InstancedMesh(new THREE.ConeGeometry(0.12, 0.25, 4), tip, Math.round(n / 3));
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
      const place = (mesh, count, hMin, hMax, cap) => {
        for (let i = 0; i < count; i++) {
          const x = (R() - 0.5) * b.w * 0.95, z = (R() - 0.5) * b.d * 0.95, h = hMin + R() * (hMax - hMin);
          e.set((R() - 0.5) * 0.5, R() * TAU, (R() - 0.5) * 0.5); q.setFromEuler(e);
          if (cap) m4.compose(v.set(x, h * 1.5, z), q, sc.set(1, 1, 1));
          else m4.compose(v.set(x, h * 0.75, z), q, sc.set(1 + R() * 0.5, h, 1 + R() * 0.5));
          mesh.setMatrixAt(i, m4);
        }
      };
      place(im, n, 0.7, 1.15); place(im2, Math.round(n / 2), 0.8, 1.3); place(snowCap, Math.round(n / 3), 0.75, 1.1, true);
      g.add(im, im2, snowCap); S.add(g);
      return { g, mats: [dark, light, tip, base.material], fade: 1 };
    });

    // drifting mist banks over the bridge and the abyss (looks only)
    const mistTex = canvasTex(128, 64, (c, w, h) => {
      const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(235,245,255,.9)'); g.addColorStop(0.6, 'rgba(225,238,255,.35)'); g.addColorStop(1, 'rgba(225,238,255,0)');
      c.save(); c.scale(1, h / w); c.fillStyle = g; c.fillRect(0, 0, w, w); c.restore();
    });
    this.mistG = new THREE.Group(); this.mistG.visible = false; S.add(this.mistG); // decorative mist turned off: vision loss is shown by dimming only
    const MR = rng(21);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, transparent: true, depthWrite: false, opacity: 0.12 + MR() * 0.12 }));
      const sz = 10 + MR() * 12; m.scale.set(sz, sz * 0.4, 1);
      m.position.set((MR() - 0.5) * 80, 0.8 + MR() * 3.5, (MR() < 0.6 ? 1 : 0) * (MR() < 0.5 ? -1 : 1) * (9 + MR() * 8) + (MR() - 0.5) * 6);
      m.userData.v = 0.6 + MR() * 1.2; this.mistG.add(m);
    }
  }

  buildAim() {
    const g = new THREE.Group();
    const bar = new THREE.Mesh(this.thrustGeo, this.basic(0x9fe8ff, 0.35, false)); g.add(bar);
    const range = new THREE.Mesh(this.ringGeo, this.basic(0x9fe8ff, 0.35, false)); g.add(range);
    g.userData = { bar, range }; g.visible = false; g.position.y = 0.08;
    this.aim = g; this.scene.add(g);
  }
  showAim(on, x, z, ang, len, wide) {
    this.aim.visible = on; if (!on) return;
    this.aim.position.set(x, 0.08, z);
    const { bar, range } = this.aim.userData;
    bar.rotation.y = -ang; bar.scale.set(len, 1, wide);
    range.scale.setScalar(len);
  }

  // ------------------------------------------------------------ unit models
  outline(root, w = 0.045) {
    if (!this.olMat) this.olMat = new THREE.MeshBasicMaterial({ color: 0x0b0f1c, side: THREE.BackSide });
    const list = [];
    root.traverse(m => { if (m.isMesh && !m.userData.noOl) list.push(m); });
    for (const m of list) {
      m.geometry.computeBoundingSphere();
      const r = m.geometry.boundingSphere.radius || 0.5;
      const o = new THREE.Mesh(m.geometry, this.olMat);
      o.position.copy(m.position); o.rotation.copy(m.rotation); o.scale.copy(m.scale).multiplyScalar(1 + w / r);
      o.userData.noOl = true; m.parent.add(o);
    }
  }
  // ---- chibi hero: big head, round body, oversized sword. Forward = +x, right = +z.
  makeHero(team, isMe, champ = 'em') {
    const anh = champ === 'anh';
    const T = TEAM[team], g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const skin = this.toon(0xffd7b8), hair = this.toon(anh ? 0x23202f : 0x33293f), robe = this.toon(anh ? T.dark : T.robe),
      robe2 = this.toon(anh ? 0x2a2433 : T.dark), gold = this.toon(0xf0c95a), cloth = this.toon(0xf4eedf), leather = this.toon(0x4a3328);
    const add = (geo, mat, x, y, z, parent = body) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
    const S = (r, w = 12, h = 10) => new THREE.SphereGeometry(r, w, h);
    // stubby legs
    const legs = [];
    for (const s of [-1, 1]) {
      const p = new THREE.Group(); p.position.set(0, 0.36, s * 0.14); body.add(p);
      add(new THREE.CylinderGeometry(0.1, 0.09, 0.22, 8), this.toon(0x2d2f44), 0, -0.12, 0, p);
      add(S(0.13, 10, 8), leather, 0.05, -0.27, 0, p).scale.set(1.3, 0.7, 1);
      legs.push(p);
    }
    // round body + skirt + belt + collar
    add(new THREE.CylinderGeometry(0.26, 0.42, 0.34, 12, 1, true), new THREE.MeshToonMaterial({ color: anh ? 0x2a2433 : T.dark, gradientMap: this.grad, side: THREE.DoubleSide }), 0, 0.36, 0);
    add(S(0.34, 14, 12), robe, 0, 0.62, 0).scale.set(1, 1.05, 1);
    add(new THREE.TorusGeometry(0.3, 0.06, 6, 18), gold, 0, 0.48, 0).rotation.x = Math.PI / 2;
    const col = add(new THREE.TorusGeometry(0.17, 0.035, 5, 14, Math.PI), cloth, 0.2, 0.86, 0); col.rotation.set(Math.PI / 2, 0.6, Math.PI / 2);
    if (!anh) { // shoulder guard on the left
      const pad = add(new THREE.SphereGeometry(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), this.toon(0xd3dcec), 0, 0.85, -0.3);
      pad.rotation.x = -0.6;
      add(new THREE.TorusGeometry(0.19, 0.03, 5, 14), gold, 0, 0.86, -0.3).rotation.x = Math.PI / 2 - 0.6;
    }
    // head group
    const head = new THREE.Group(); head.position.set(0, 1.18, 0); body.add(head);
    add(S(0.44, 18, 14), skin, 0, 0, 0, head);
    // hair cap (back + top), bangs
    const cap = add(new THREE.SphereGeometry(0.47, 18, 14, Math.PI * 0.5, Math.PI * 1.0, 0, Math.PI * 0.62), hair, -0.02, 0.03, 0, head);
    cap.rotation.y = Math.PI;
    add(new THREE.SphereGeometry(0.465, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.24), hair, -0.03, 0.04, 0, head);
    for (let i = 0; i < 5; i++) {
      const b = add(new THREE.ConeGeometry(0.075, 0.2, 5), hair, 0.33, 0.27 - Math.abs(i - 2) * 0.025, (i - 2) * 0.12, head);
      b.rotation.z = -2.3; b.rotation.x = (i - 2) * 0.3;
    }
    // eyes (big, with highlights), blush, mouth
    const eyeM = this.toon(0x1d1630), whiteM = new THREE.MeshBasicMaterial({ color: 0xffffff }), irisM = this.toon(anh ? 0xc23a4a : 0x3a8be0);
    const eyes = [], xeyes = [];
    for (const s of [-1, 1]) {
      const e = new THREE.Group(); e.position.set(0.385, -0.02, s * 0.165); e.rotation.y = -s * 0.35; head.add(e);
      add(S(0.1, 10, 8), eyeM, 0, 0, 0, e).scale.set(0.55, 1.35, 1);
      add(S(0.055, 8, 6), irisM, 0.035, -0.035, 0, e).scale.set(0.5, 1, 1);
      add(S(0.03, 6, 5), whiteM, 0.05, 0.05, -s * 0.02, e);
      e.traverse(m => { if (m.isMesh) m.userData.noOl = true; });
      eyes.push(e);
      const x = new THREE.Group(); x.position.copy(e.position); x.visible = false; head.add(x);
      for (const r of [0.8, -0.8]) { const b = add(new THREE.BoxGeometry(0.03, 0.2, 0.04), eyeM, 0.02, 0, 0, x); b.rotation.x = r; b.userData.noOl = true; }
      xeyes.push(x);
      const bl = add(S(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff8fa3, transparent: true, opacity: 0.55 }), 0.34, -0.17, s * 0.27, head);
      bl.scale.set(0.3, 0.55, 1); bl.userData.noOl = true;
    }
    const mouth = add(new THREE.BoxGeometry(0.03, 0.025, 0.08), this.toon(0x8a3a3a), 0.43, -0.2, 0, head); mouth.userData.noOl = true;
    // champion-specific hair / hat
    const tailG = new THREE.Group(); body.add(tailG);
    let band = null;
    if (anh) {
      tailG.position.set(-0.3, 1.1, 0);
      add(new THREE.BoxGeometry(0.16, 0.7, 0.6), hair, -0.04, -0.25, 0, tailG);
      // straw hat slung on the back, strap across the chest
      const hatG = new THREE.Group(); hatG.position.set(-0.5, -0.1, 0); hatG.rotation.z = 1.25; head.add(hatG);
      add(new THREE.ConeGeometry(0.62, 0.28, 22), this.toon(0xe3bd70), 0, 0.12, 0, hatG);
      add(new THREE.CylinderGeometry(0.6, 0.62, 0.05, 22), this.toon(0xc79e52), 0, -0.02, 0, hatG);
      add(new THREE.TorusGeometry(0.3, 0.035, 5, 18), this.toon(T.robe), 0, 0.0, 0, hatG).rotation.x = Math.PI / 2;
      const strap = add(new THREE.TorusGeometry(0.36, 0.025, 4, 18, Math.PI), this.toon(0x6b4a30), 0, 0.72, 0); strap.rotation.set(0, Math.PI / 2, 0.9);
      // topknot
      add(S(0.13, 8, 6), hair, -0.12, 0.44, 0, head);
    } else {
      tailG.position.set(-0.36, 1.46, 0);
      add(S(0.1, 8, 6), gold, 0, 0, 0, tailG);
      const tail = add(new THREE.ConeGeometry(0.22, 0.85, 8), hair, -0.12, -0.36, 0, tailG); tail.rotation.z = Math.PI + 0.45;
      band = add(new THREE.TorusGeometry(0.45, 0.035, 5, 22), this.toon(T.glow, T.glow, 0.6), 0, 0.12, 0, head); band.rotation.set(Math.PI / 2, 0, 0.12);
    }
    // flowing scarf / sash
    const capeG = new THREE.Group(); capeG.position.set(-0.24, 0.86, 0); body.add(capeG);
    const capeGeo = new THREE.PlaneGeometry(0.75, 0.34, 6, 1); capeGeo.translate(-0.37, 0, 0);
    const cape = add(capeGeo, new THREE.MeshToonMaterial({ color: anh ? 0xb8233a : T.glow, gradientMap: this.grad, side: THREE.DoubleSide, emissive: anh ? 0xb8233a : T.glow, emissiveIntensity: 0.2 }), 0, 0, 0, capeG);
    cape.rotation.x = Math.PI / 2; cape.userData.noOl = true;
    // stubby arms with mitten hands
    const armL = new THREE.Group(); armL.position.set(0, 0.78, -0.36); body.add(armL);
    add(new THREE.CylinderGeometry(0.08, 0.07, 0.24, 7), robe, 0, -0.12, 0, armL);
    add(S(0.09, 8, 6), skin, 0, -0.27, 0, armL);
    const armR = new THREE.Group(); armR.position.set(0, 0.78, 0.36); body.add(armR);
    add(new THREE.CylinderGeometry(0.08, 0.07, 0.24, 7), robe, 0, -0.12, 0, armR);
    add(S(0.09, 8, 6), skin, 0, -0.27, 0, armR);
    // oversized katana
    const bladeGeo = new THREE.BoxGeometry(1.25, 0.06, 0.13, 6, 1, 1);
    const bp = bladeGeo.attributes.position;
    for (let i = 0; i < bp.count; i++) { const x = bp.getX(i); bp.setY(i, bp.getY(i) + ((x + 0.625) / 1.25) ** 2 * 0.09); if (x > 0.6) bp.setZ(i, bp.getZ(i) * 0.25); }
    const makeSword = (parent, mat, hilt) => {
      const s = new THREE.Group(); s.position.set(0, -0.27, 0); parent.add(s);
      add(bladeGeo, mat, 0.78, 0, 0, s);
      add(new THREE.CylinderGeometry(0.11, 0.11, 0.035, 12), hilt, 0.13, 0, 0, s).rotation.z = Math.PI / 2;
      add(new THREE.BoxGeometry(0.26, 0.07, 0.08), this.toon(0x2a1a2a), -0.02, 0, 0, s);
      return s;
    };
    const bladeMat = new THREE.MeshToonMaterial({ color: 0xeef9ff, gradientMap: this.grad, emissive: T.glow, emissiveIntensity: 0.25 });
    const sword = makeSword(armR, bladeMat, gold);
    let sword2 = null;
    if (anh) sword2 = makeSword(armL, new THREE.MeshToonMaterial({ color: 0x6a0f22, gradientMap: this.grad, emissive: 0xff2a44, emissiveIntensity: 0.9 }), this.toon(0x1a1a1a));
    else { const sc = add(new THREE.BoxGeometry(0.9, 0.07, 0.11), this.toon(0x2a1a2a), -0.1, 0.5, -0.3); sc.rotation.set(0.1, 0.2, 0.4); }
    this.outline(body, 0.035);

    const sh = new THREE.Mesh(new THREE.SphereGeometry(1.0, 14, 10), this.basic(0xbfe8ff, 0.22)); sh.position.y = 0.9; sh.visible = false; g.add(sh);
    // recall: light pillar + rotating rune circle + rising motes
    const rc = new THREE.Group(); rc.visible = false;
    const ptex = this.windTex.clone(); ptex.needsUpdate = true;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.1, 6, 20, 1, true), this.basic(0x2a8de8, 0.5, false, ptex)); pillar.position.y = 3; rc.add(pillar);
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 6, 14, 1, true), this.basic(0xe8f8ff, 0.5)); inner.position.y = 3; rc.add(inner);
    const runeA = new THREE.Mesh(this.ringGeo, this.basic(0x8fdcff, 0.95, false)); runeA.scale.setScalar(1.7); runeA.position.y = 0.07; rc.add(runeA);
    const runeB = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.15, 6), this.basic(0xcff0ff, 0.9, false)); runeB.rotation.x = -Math.PI / 2; runeB.position.y = 0.08; rc.add(runeB);
    const pad = new THREE.Mesh(this.discGeo, this.basic(0x2a8de8, 0.4, false)); pad.scale.setScalar(1.7); pad.position.y = 0.05; rc.add(pad);
    const topGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0x9fe0ff, blending: THREE.AdditiveBlending, depthWrite: false })); topGlow.scale.set(3, 3, 1); topGlow.position.y = 1.4; rc.add(topGlow);
    const motes = [];
    for (let i = 0; i < 8; i++) { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xcff4ff, blending: THREE.AdditiveBlending, depthWrite: false })); m.scale.setScalar(0.35); m.userData.a = i / 8 * TAU; m.userData.o = i / 8; rc.add(m); motes.push(m); }
    rc.userData = { pillar, inner, runeA, runeB, pad, topGlow, motes };
    g.scale.setScalar(1.3);
    const ring = new THREE.Mesh(this.ringGeo, this.basic(isMe ? 0x7dff9a : T.glow, 0.85, false)); ring.scale.setScalar(0.85); ring.position.y = 0.05;
    const shadow = new THREE.Mesh(this.discGeo, new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false })); shadow.scale.setScalar(0.95); shadow.position.y = 0.04;
    const root = new THREE.Group(); root.add(g, ring, shadow, rc);
    const swirl = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 1.6, 12, 1, true), this.basic(0xbfefff, 0.5, true, this.windTex));
    swirl.position.y = 0.8; swirl.visible = false; root.add(swirl);
    const ghost = new THREE.Group(); ghost.visible = false; root.add(ghost);
    const gm = this.basic(anh ? 0xff6a7a : 0x9fe8ff, 0.35);
    const gb = new THREE.Mesh(S(0.45, 12, 10), gm); gb.position.y = 0.75; gb.scale.set(1, 1.1, 1); ghost.add(gb);
    const gh = new THREE.Mesh(S(0.55, 12, 10), gm); gh.position.y = 1.55; ghost.add(gh);
    
    const gr = new THREE.Mesh(this.ringGeo, this.basic(0xff6a7a, 0.7, false)); gr.position.y = 0.06; ghost.add(gr);
    const tether = new THREE.Mesh(this.thrustGeo, this.basic(0xff8a9a, 0.45)); tether.position.y = 1; root.add(tether); tether.visible = false;
    root.userData = { g, body, head, eyes, xeyes, legs, armR, armL, sword, sword2, bladeMat, sh, swirl, ring, shadow, rc, cape, capeG, tailG, ghost, tether,
      anim: 0, animK: '', hitT: 0, blinkT: 2 + Math.random() * 2, team, champ };
    return root;
  }
  makeMinion(kind, team) {
    const T = TEAM[team], root = new THREE.Group(), g = new THREE.Group(); root.add(g);
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    const eyeM = this.toon(0x1d1630);
    if (kind === 'melee') {
      add(new THREE.SphereGeometry(0.38, 12, 10), this.toon(T.robe), 0, 0.45, 0).scale.set(1, 1.05, 1);
      const helm = add(new THREE.SphereGeometry(0.4, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), this.toon(0xc5d0e2), 0, 0.6, 0); helm.scale.y = 0.8;
      add(new THREE.ConeGeometry(0.07, 0.22, 5), this.toon(T.glow, T.glow, 0.8), 0, 0.98, 0);
      const s = add(new THREE.BoxGeometry(0.5, 0.08, 0.1), this.toon(0xdfe6f0), 0.3, 0.45, 0.38); s.rotation.z = 0.5;
    } else {
      add(new THREE.SphereGeometry(0.34, 12, 10), this.toon(T.dark), 0, 0.42, 0).scale.set(1, 1.1, 1);
      const hat = add(new THREE.ConeGeometry(0.32, 0.6, 10), this.toon(T.robe), -0.05, 0.98, 0); hat.rotation.z = 0.25;
      add(new THREE.CylinderGeometry(0.4, 0.4, 0.04, 12), this.toon(T.robe), 0, 0.7, 0);
      add(new THREE.BoxGeometry(0.05, 0.9, 0.05), this.toon(0x6b4a30), 0.15, 0.5, 0.36);
      add(new THREE.OctahedronGeometry(0.12), this.toon(T.glow, T.glow, 1.5), 0.15, 1.0, 0.36);
    }
    for (const s of [-1, 1]) {
      const e = add(new THREE.SphereGeometry(0.06, 8, 6), eyeM, kind === 'melee' ? 0.34 : 0.3, 0.5, s * 0.12); e.scale.set(0.5, 1.3, 1);
      add(new THREE.SphereGeometry(0.02, 5, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), kind === 'melee' ? 0.37 : 0.33, 0.53, s * 0.11);
    }
    const shadow = new THREE.Mesh(this.discGeo, new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false })); shadow.scale.setScalar(0.55); shadow.position.y = 0.04;
    root.add(shadow);
    g.scale.setScalar(1.1);
    root.userData = { g, anim: 0 };
    return root;
  }
  makeTower(team) {
    const T = TEAM[team], root = new THREE.Group();
    const add = (geo, mat, y, p = root) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; p.add(m); return m; };
    const st = this.toon(0x8d9ab0), st2 = this.toon(0x6b7891);
    add(new THREE.CylinderGeometry(1.7, 2.0, 0.9, 8), st2, 0.45);
    const live = new THREE.Group(); root.add(live);
    add(new THREE.CylinderGeometry(0.85, 1.25, 3.6, 8), st, 2.7, live);
    add(new THREE.CylinderGeometry(1.25, 0.9, 0.5, 8), st2, 4.7, live);
    add(new THREE.TorusGeometry(1.05, 0.12, 5, 16), this.toon(T.glow, T.glow, 1), 4.95, live).rotation.x = Math.PI / 2;
    for (let i = 0; i < 4; i++) {
      const sp = add(new THREE.ConeGeometry(0.2, 1.1, 4), st, 5.3, live);
      sp.position.x = Math.cos(i * Math.PI / 2) * 1.1; sp.position.z = Math.sin(i * Math.PI / 2) * 1.1;
    }
    const crys = add(new THREE.OctahedronGeometry(0.7, 0), this.toon(T.glow, T.glow, 1.4), 6.2, live);
    crys.scale.y = 1.5;
    const rubble = new THREE.Group(); root.add(rubble); rubble.visible = false;
    const R = rng(team + 5);
    for (let i = 0; i < 7; i++) { const m = add(new THREE.IcosahedronGeometry(0.4 + R() * 0.5, 0), st, 0.9, rubble); m.position.x = (R() - 0.5) * 2.4; m.position.z = (R() - 0.5) * 2.4; }
    this.outline(live, 0.06);
    root.userData = { live, crys, rubble };
    return root;
  }
  makeProj(k, team) {
    const T = TEAM[team];
    if (k === 'tor') {
      // big layered funnel + orbiting debris + glow, so the tornado reads clearly from the camera
      const g = new THREE.Group(), layers = [];
      for (let i = 0; i < 5; i++) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.45 + i * 0.42, 0.2 + i * 0.36, 0.95, 16, 1, true),
          i % 2 ? this.basic(0xffffff, 0.9 - i * 0.08, true, this.windTex) : this.basic(0x2f9be8, 0.62 - i * 0.06, false, this.windTex));
        m.position.y = 0.45 + i * 0.78; g.add(m); layers.push(m);
      }
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.12, 4, 10, 1, true), this.basic(0xeaffff, 0.5, true, this.windTex));
      core.position.y = 2; g.add(core);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0x9fefff, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.8 }));
      glow.scale.set(4.2, 5, 1); glow.position.y = 2; g.add(glow);
      const dust = new THREE.Mesh(this.ringGeo, this.basic(0xdff8ff, 0.7)); dust.scale.setScalar(1.6); dust.position.y = 0.06; g.add(dust);
      const debris = [];
      for (let i = 0; i < 10; i++) {
        const d = new THREE.Mesh(new THREE.TetrahedronGeometry(0.09 + (i % 3) * 0.04), i % 2 ? this.toon(0xffffff) : this.toon(0x9fd8ff));
        d.userData.a = i / 10 * TAU; d.userData.h = 0.3 + (i * 0.37) % 3.3; d.userData.r = 0.5 + (i % 4) * 0.35; g.add(d); debris.push(d);
      }
      g.userData = { spin: true, tor: true, layers, debris, dust, glow };
      return g;
    }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: T.glow, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.scale.setScalar(k === 'tsh' ? 1.6 : 0.7); sp.userData.y = k === 'tsh' ? 2.6 : 0.9;
    return sp;
  }
  makeWall() {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(C.W.half * 2, 2.6, 8, 1), this.basic(0xcaf0ff, 0.6, true, this.windTex.clone()));
    m.material.map.needsUpdate = true; m.material.map.wrapS = m.material.map.wrapT = THREE.RepeatWrapping;
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, -Math.pow(pos.getX(i) / C.W.half, 2) * 0.8);
    m.position.y = 1.3; g.add(m);
    const base = new THREE.Mesh(new THREE.BoxGeometry(C.W.half * 2, 0.08, 0.3), this.basic(0x9fe8ff, 0.8)); base.position.y = 0.05; g.add(base);
    g.userData = { m };
    return g;
  }

  // ------------------------------------------------------------ fx
  addFx(obj, life, upd) { this.scene.add(obj); this.fx.push({ o: obj, l: life, L: life, u: upd }); }
  fxSlash(x, z, f, color = 0xeaf8ff, y = 1, s = 1) {
    const grp = new THREE.Group(); grp.position.set(x, y, z); grp.rotation.y = -f;
    const m = new THREE.Mesh(this.slashGeo, this.basic(color, 0.9)); grp.add(m);
    this.addFx(grp, 0.22, (o, k) => { m.material.opacity = 0.9 * (1 - k); m.scale.setScalar(s * (0.7 + k * 0.5)); m.rotation.y = 1.2 - k * 2.4; });
  }
  fxThrust(x, z, f, len, color = 0xcff2ff, w = 1) {
    const grp = new THREE.Group(); grp.position.set(x, 1, z); grp.rotation.y = -f;
    const m = new THREE.Mesh(this.thrustGeo, this.basic(color, 0.9)); grp.add(m);
    this.addFx(grp, 0.25, (o, k) => { m.scale.set(len * Math.min(1, 0.3 + k * 3), 1, w * (1 - k * 0.7)); m.material.opacity = 0.9 * (1 - k); });
  }
  fxRing(x, z, r, color, life = 0.35, y = 0.1) {
    const m = new THREE.Mesh(this.ringGeo, this.basic(color, 0.9)); m.position.set(x, y, z);
    this.addFx(m, life, (o, k) => { o.scale.setScalar(r * (0.3 + k * 0.9)); o.material.opacity = 0.9 * (1 - k); });
  }
  fxSpark(x, y, z, color = 0xffffff, size = 1.3) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.position.set(x, y, z);
    this.addFx(sp, 0.25, (o, k) => { o.scale.setScalar(size * (1 - k * 0.6)); o.material.opacity = 1 - k; });
  }
  fxUlt(x, z) {
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.14), this.basic(i % 2 ? 0xffffff : 0x9fe8ff, 1));
      m.position.set(x, 2.2, z); m.rotation.set(Math.random() * TAU, Math.random() * TAU, Math.random() * TAU);
      const d = i * 0.08;
      this.addFx(m, 0.75, (o, k) => { const t = Math.max(0, k * 0.75 - d) / 0.25; o.scale.x = Math.min(1, t * 2); o.material.opacity = t > 0 ? Math.max(0, 1 - (t - 0.5)) : 0; });
    }
    this.fxRing(x, z, 4, 0xbfefff, 0.8);
  }
  fxText(x, y, z, txt, col, size = 16, crit = false) { this.nums.push({ x, y, z, txt, col, size, crit, l: crit ? 1.1 : 0.85, L: crit ? 1.1 : 0.85, dx: (Math.random() - 0.5) * 36 }); }

  // events -> fx / anims
  onEvents(evs, view) {
    const me = this.myId;
    for (const e of evs) {
      const o = this.objs.get(e.id);
      switch (e.k) {
        case 'atk':
          if (o) { o.userData.anim = 0.28; o.userData.animK = 'atk'; o.userData.alt = !o.userData.alt; }
          if (o && o.userData.legs) { this.fxSlash(o.position.x, o.position.z, o.userData.f || 0, e.sp ? 0xff4a5e : e.c ? 0xfff2a0 : 0xeaf8ff, 1, e.c || e.sp ? 1.3 : 1); this.fxSpark(e.x, 1, e.z, e.c ? 0xffe066 : 0xffffff); sfx(e.c ? 'crit' : o.userData.champ === 'anh' ? (e.sp ? 'aSp' : 'aSlash') : 'slash', o.position); }
          else if (o) sfx(o.userData.kind === 'caster' ? 'bolt' : 'mslash', o.position);
          break;
        case 'q':
          if (o) { o.userData.anim = 0.25; o.userData.animK = 'q'; }
          if (e.t === 1) { this.fxThrust(e.x, e.z, e.f, C.Q.len); sfx('q', e); if (e.h) sfx('clang', e); }
          else if (e.t === 2) sfx('tor', e);
          else { this.fxRing(e.x, e.z, 2.8, e.t === 4 ? 0xbfefff : 0xeaf8ff, 0.35, 1); this.fxRing(e.x, e.z, 2.8, 0xffffff, 0.3, 0.2); sfx(e.t === 4 ? 'tor' : 'q', e); }
          break;
        case 'q2': if (e.id === me) sfx('ready'); break;
        case 'e': if (o) { this.fxThrust(e.x, e.z, e.f, C.E.dist, 0x7fd8ff, 0.6); } sfx('dash', e); break;
        case 'w': sfx('wall', o ? o.position : null); break;
        case 'ult': this.fxUlt(e.x, e.z); sfx('ult', e); this.shake = 0.35; break;
        case 'hit': {
          const mine = e.s === this.myTeam, toMe = e.id === me;
          if (!mine && !toMe) break;
          const col = toMe ? '#ff5d5d' : e.c ? '#ffb02e' : '#ffffff';
          const tgt = this.objs.get(e.id);
          if (tgt && tgt.userData.kind === 'hero') {
            sfx('hit', tgt.position); tgt.userData.hitT = 0.15;
            this.fxSpark(tgt.position.x, 1.2, tgt.position.z, toMe ? 0xff7070 : e.c ? 0xffd84a : 0xffffff, e.c ? 2.2 : 1.5);
            this.shake = Math.max(this.shake || 0, toMe ? (e.a > 80 ? 0.22 : 0.1) : e.c ? 0.14 : 0.06);
          }
          this.fxText(tgt ? tgt.position.x : e.x, 2.8, tgt ? tgt.position.z : e.z, String(e.a), col, e.c ? 28 : toMe ? 17 : 19, !!e.c);
          break;
        }
        case 'air': if (o) { this.fxRing(o.position.x, o.position.z, 2.2, 0xffffff, 0.5); this.fxRing(o.position.x, o.position.z, 1.4, 0x9fefff, 0.7, 0.4); this.fxSpark(o.position.x, 1.2, o.position.z, 0xbfefff, 2.6); } sfx('air', o ? o.position : null); break;
        case 'block': this.fxSpark(e.x, 1.2, e.z, 0xbfefff, 2); sfx('block', e); break;
        case 'shield': if (o) sfx('shield', o.position); break;
        case 'aQ': if (o) { o.userData.anim = 0.25; o.userData.animK = 'q'; } this.fxThrust(e.x, e.z, e.f, C.A.Q.len, 0xffd0d8); sfx('aQ', e); if (e.h) sfx('clang', e); break;
        case 'aQ3': if (o) { o.userData.anim = 0.3; o.userData.animK = 'q'; } this.fxThrust(e.x, e.z, e.f, C.A.Q.dash + 0.8, 0xbfefff, 1.8); this.fxRing(e.x, e.z, 1.6, 0xbfefff, 0.3, 0.4); sfx('aQ3', e); break;
        case 'aW': if (o) { o.userData.anim = 0.35; o.userData.animK = 'w'; }
          this.fxSlash(e.x, e.z, e.f, 0xffffff, 1.1, 1.75); this.fxSlash(e.x, e.z, e.f, 0xff4a5e, 0.8, 1.55); sfx('aW', e); if (e.h) sfx('clang', e); break;
        case 'aE': this.fxRing(e.x, e.z, 1.8, 0xff6a7a, 0.6); sfx('aE', e); break;
        case 'aE2': this.fxThrust(e.fx, e.fz, Math.atan2(e.z - e.fz, e.x - e.fx), Math.hypot(e.x - e.fx, e.z - e.fz), 0xff6a7a, 0.5); this.fxRing(e.x, e.z, 2, 0xff6a7a, 0.4); sfx('aE2', e); break;
        case 'aR': if (o) { o.userData.anim = 0.4; o.userData.animK = 'w'; } this.fxThrust(e.x, e.z, e.f, C.A.R.dist, 0xff3a4a, 2.6); sfx('aR', e); break;
        case 'aR2': this.fxThrust(e.x, e.z, e.f, C.A.R.dist, 0xffffff, 3); this.fxSlash(e.x + Math.cos(e.f) * C.A.R.dist, e.z + Math.sin(e.f) * C.A.R.dist, e.f, 0xff4a5e, 1.2, 2); this.shake = 0.3; sfx('aR2', e); break;
        case 'lvl': if (o) { this.fxRing(o.position.x, o.position.z, 1.6, 0xffd75a, 0.7); if (e.id === me) sfx('lvl'); } break;
        case 'relic': this.fxRing(e.x, e.z, 2, 0x6dffa6, 0.6); sfx('relic', e); break;
        case 'die': this.fxSpark(e.x, 0.6, e.z, 0xffffff, 1.2); break;
        case 'kill': sfx(e.tm === this.myTeam ? 'kill' : 'dead'); break;
        case 'tsh': sfx('tsh', e); break;
        case 'rc': if (o) { sfx('rc', o.position); this.fxRing(o.position.x, o.position.z, 2.4, 0x7fd0ff, 0.5); } break;
        case 'rcDone': this.fxRing(e.x, e.z, 3, 0x7fd0ff, 0.7); this.fxRing(e.x, e.z, 1.6, 0xffffff, 0.5, 0.5); this.fxSpark(e.x, 1.5, e.z, 0xbfefff, 4.5); sfx('rcDone', e); break;
        case 'rcX': break;
        case 'flash':
          this.fxSpark(e.x, 1, e.z, 0xfff3a0, 3); this.fxSpark(e.tx, 1, e.tz, 0xfff3a0, 3.4);
          this.fxThrust(e.x, e.z, Math.atan2(e.tz - e.z, e.tx - e.x), Math.hypot(e.tx - e.x, e.tz - e.z), 0xfff3a0, 0.3);
          this.fxRing(e.tx, e.tz, 1.6, 0xffe680, 0.35); sfx('flash', e); break;
        case 'ignite': this.fxRing(e.x, e.z, 1.4, 0xff7a2a, 0.5); this.fxSpark(e.x, 1.4, e.z, 0xff7a2a, 2.6); sfx('ignite', e); break;
        case 'exhaust': this.fxRing(e.x, e.z, 1.5, 0xb06aff, 0.6); sfx('exhaust', e); break;
        case 'heal': this.fxRing(e.x, e.z, 2.2, 0x6dff8a, 0.6); this.fxSpark(e.x, 1.6, e.z, 0x8dffa6, 2.6); if (o) this.fxText(o.position.x, 2.8, o.position.z, '+', '#7dff9a', 30); sfx('heal', e); break;
        case 'barrier': this.fxRing(e.x, e.z, 1.8, 0xffd75a, 0.5); sfx('barrier', e); break;
        case 'ghost': this.fxRing(e.x, e.z, 1.6, 0x7fd8ff, 0.4); sfx('ghost', e); break;
        case 'tower': sfx('kill'); break;
      }
    }
  }

  // ------------------------------------------------------------ frame
  draw(view, dt, myId, myTeam) {
    this.time += dt; this.myId = myId; this.myTeam = myTeam;
    this.yaw = myTeam ? Math.PI : 0;
    const seen = new Set();
    let me = null;
    for (const u of view.u) {
      seen.add(u.id);
      let o = this.objs.get(u.id);
      if (!o) {
        o = u.k === 'hero' ? this.makeHero(u.tm, u.id === myId, u.ch) : u.k === 'tower' ? this.makeTower(u.tm) : this.makeMinion(u.k, u.tm);
        o.userData.kind = u.k; o.position.set(u.x, 0, u.z); this.scene.add(o); this.objs.set(u.id, o);
        if (u.k === 'hero') o.userData.f = u.f;
      }
      const d = o.userData;
      const px = o.position.x, pz = o.position.z;
      o.position.x = u.x; o.position.z = u.z;
      const moved = Math.hypot(u.x - px, u.z - pz);
      d.speed = d.speed == null ? 0 : d.speed * 0.8 + (moved / Math.max(dt, 0.001)) * 0.2;
      d.u = u;
      if (d.anim > 0) d.anim -= dt;
      if (u.k === 'tower') {
        d.live.visible = !u.dd; d.rubble.visible = !!u.dd;
        d.crys.rotation.y += dt * 1.2; d.crys.position.y = 6.2 + Math.sin(this.time * 2) * 0.15;
        continue;
      }
      d.f = d.f == null ? u.f : angLerp(d.f, u.f, Math.min(1, dt * 18));
      if (u.k === 'hero') {
        if (u.id === myId) me = u;
        this.animHero(o, u, dt);
      } else {
        d.g.rotation.y = -d.f;
        d.g.position.y = u.ah + (d.speed > 0.5 ? Math.abs(Math.sin(this.time * 12 + u.id)) * 0.14 : 0);
        d.g.rotation.x = u.ah > 0 ? this.time * 6 : 0;
        if (d.anim > 0) d.g.rotation.z = Math.sin((1 - d.anim / 0.28) * Math.PI) * -0.4; else d.g.rotation.z = 0;
      }
    }
    for (const [id, o] of this.objs) if (!seen.has(id) && o.userData.kind) {
      this.scene.remove(o); this.objs.delete(id);
    }
    // projectiles & walls (keyed by id, prefix to avoid clashes)
    const pseen = new Set();
    for (const p of view.p) {
      const key = 'p' + p.id; pseen.add(key);
      let o = this.objs.get(key);
      if (!o) { o = this.makeProj(p.k, p.tm); this.scene.add(o); this.objs.set(key, o); o.position.set(p.x, o.userData.y || 0, p.z); }
      o.position.x = p.x; o.position.z = p.z;
      if (o.userData.tor) {
        const u = o.userData, t = this.time;
        u.layers.forEach((m, i) => { m.rotation.y -= dt * (16 - i * 2); m.position.x = Math.sin(t * 9 + i) * 0.12 * i; });
        u.debris.forEach(d => { d.userData.a += dt * (9 - d.userData.r * 2); const r = d.userData.r + d.userData.h * 0.22; d.position.set(Math.cos(d.userData.a) * r, d.userData.h, Math.sin(d.userData.a) * r); d.rotation.x += dt * 8; });
        u.dust.scale.setScalar(1.5 + Math.sin(t * 14) * 0.15); u.dust.rotation.y += dt * 4;
        u.glow.material.opacity = 0.65 + Math.sin(t * 20) * 0.15;
        if ((this.dustT = (this.dustT || 0) - dt) <= 0) { this.dustT = 0.07; this.fxRing(o.position.x, o.position.z, 1.3, 0xd8f4ff, 0.35, 0.08); }
      } else if (o.userData.spin) o.rotation.y -= dt * 14;
    }
    for (const w of view.wl) {
      const key = 'w' + w.id; pseen.add(key);
      let o = this.objs.get(key);
      if (!o) { o = this.makeWall(); this.scene.add(o); this.objs.set(key, o); }
      o.position.set(w.x, 0, w.z); o.rotation.y = -w.f - Math.PI / 2;
      const m = o.userData.m; m.material.map.offset.x += dt * 1.5; m.material.opacity = 0.65 * Math.min(1, w.l * 2);
    }
    for (const [k, o] of this.objs) if ((k[0] === 'p' || k[0] === 'w') && typeof k === 'string' && !pseen.has(k)) {
      if (k[0] === 'p' && o.userData.tor) { this.fxRing(o.position.x, o.position.z, 2.4, 0xd8f4ff, 0.4, 1); this.fxSpark(o.position.x, 1.5, o.position.z, 0xbfefff, 3); }
      this.scene.remove(o); this.objs.delete(k);
    }
    // relics
    this.relicMeshes.forEach((g, i) => { g.visible = !!view.rl[i]; g.userData.orb.rotation.y += dt * 2; g.userData.orb.position.y = 1 + Math.sin(this.time * 3) * 0.15; });

    // camera
    const target = me ? (me.dd ? null : me) : null;
    if (this.camOverride) this.camTarget.set(this.camOverride.x, 0, this.camOverride.z);
    else if (target) this.camTarget.set(target.x, 0, target.z);
    else if (!this.camInit) this.camTarget.set(myTeam ? C.FOUNT_X : -C.FOUNT_X, 0, 0);
    this.camInit = true;
    const portrait = this.W < this.H;
    const D = portrait ? 15 : 12.5, Hh = portrait ? 17 : 13.5;
    const lookAhead = portrait ? 0 : 0;
    const off = new THREE.Vector3(Math.sin(this.yaw) * D, Hh, Math.cos(this.yaw) * D);
    const want = this.camTarget.clone().add(off);
    if (!this.camPos.lengthSq()) this.camPos.copy(want);
    this.camPos.lerp(want, Math.min(1, dt * 6));
    this.cam.position.copy(this.camPos);
    if (this.shake > 0) { this.shake -= dt; this.cam.position.x += (Math.random() - 0.5) * this.shake; this.cam.position.y += (Math.random() - 0.5) * this.shake; }
    this.cam.lookAt(this.camPos.x - off.x, lookAhead, this.camPos.z - off.z);

    // red marker under the unit my hero is attacking
    if (!this.tgtMark) { this.tgtMark = new THREE.Mesh(this.ringGeo, this.basic(0xff3b3b, 0.95, false)); this.tgtMark.position.y = 0.08; this.scene.add(this.tgtMark); }
    const tg = me && me.tg ? this.objs.get(me.tg) : null;
    this.tgtMark.visible = !!tg && !(tg.userData.u && tg.userData.u.dd);
    if (tg) { this.tgtMark.position.x = tg.position.x; this.tgtMark.position.z = tg.position.z; this.tgtMark.scale.setScalar((tg.userData.kind === 'tower' ? 2.2 : tg.userData.kind === 'hero' ? 1.05 : 0.7) * (1 + Math.sin(this.time * 10) * 0.06)); this.tgtMark.rotation.y += dt * 2; }
    // tower range warning
    this.towerRing.visible = false;
    if (me && !me.dd) for (const u of view.u) if (u.k === 'tower' && u.tm !== myTeam && !u.dd && Math.hypot(u.x - me.x, u.z - me.z) < C.TW.range + 4) {
      this.towerRing.visible = true; this.towerRing.position.x = u.x; this.towerRing.position.z = u.z;
    }
    // fog of war
    this.updateFog(view, myTeam);
    // hide enemies outside vision, and show them again once they are seen
    // (heroes are re-shown by animHero every frame; minions need it set both ways here)
    for (const u of view.u) {
      if (u.tm === myTeam || u.k === 'tower') continue;
      const o = this.objs.get(u.id); if (!o) continue;
      if (u.k === 'hero') { if (!this.seen.has(u.id)) o.visible = false; }
      else o.visible = this.seen.has(u.id);
    }
    for (const p of view.p) {
      if (p.tm === myTeam) continue;
      const o = this.objs.get('p' + p.id);
      if (o) o.visible = !this.fogOn || this.pointSeen(p.x, p.z);
    }
    // mist drifts slowly and wraps around the camera
    if (this.mistG.visible) for (const m of this.mistG.children) {
      m.position.x += m.userData.v * dt;
      if (m.position.x > this.camTarget.x + 45) m.position.x -= 90;
      if (m.position.x < this.camTarget.x - 45) m.position.x += 90;
    }
    // snow follows camera
    if (this.snow.visible) {
      const p = this.snow.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) - dt * 2.2; if (y < 0) y += 22;
        p.setY(i, y); p.setX(i, p.getX(i) + Math.sin(this.time + i) * dt * 0.3);
      }
      p.needsUpdate = true;
      this.snow.position.set(this.camTarget.x, 0, this.camTarget.z);
    }
    // fx
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.l -= dt;
      f.u(f.o, Math.min(1, 1 - f.l / f.L));
      if (f.l <= 0) { this.scene.remove(f.o); f.o.traverse?.(c => { if (c.material && c.material.dispose) c.material.dispose(); }); this.fx.splice(i, 1); }
    }
    this.r.render(this.scene, this.cam);
    this.drawOverlay(view, dt);
  }

  // vision circles of my team (hero, minions, towers, base); enemies outside them are hidden
  visionSources(view, myTeam) {
    const V = C.VIS, src = [{ x: (myTeam ? 1 : -1) * C.FOUNT_X, z: 0, r: V.base }];
    for (const u of view.u) {
      if (u.tm !== myTeam || u.dd) continue;
      src.push({ x: u.x, z: u.z, r: u.k === 'hero' ? V.hero : u.k === 'tower' ? V.tower : V.minion });
    }
    return src;
  }
  pointSeen(x, z, pad = 0) {
    for (const s of this.vis) if (Math.hypot(s.x - x, s.z - z) < s.r + pad) return true;
    return false;
  }
  updateFog(view, myTeam) {
    this.vis = this.visionSources(view, myTeam);
    this.seen.clear();
    // units of my team inside each bush (they reveal enemies in the same bush)
    const mine = view.u.filter(u => u.tm === myTeam && !u.dd && u.k !== 'tower');
    const bushOk = u => {
      const b = inBush(u.x, u.z);
      if (b < 0 || u.rv) return true;
      return mine.some(a => inBush(a.x, a.z) === b || Math.hypot(a.x - u.x, a.z - u.z) < 1.6);
    };
    for (const u of view.u) {
      if (u.tm === myTeam || u.k === 'tower') { this.seen.add(u.id); continue; }
      if ((!this.fogOn || this.pointSeen(u.x, u.z, u.k === 'hero' ? 0.6 : 0.4)) && bushOk(u)) this.seen.add(u.id);
    }
    // a bush fades out while my hero stands in it, so I can still see myself
    const meU = view.u.find(u => u.k === 'hero' && u.tm === myTeam && !u.dd);
    const myBush = meU ? inBush(meU.x, meU.z) : -1;
    this.bushes.forEach((b, i) => {
      const want = i === myBush ? 0.35 : 1;
      b.fade += (want - b.fade) * 0.2;
      for (const m of b.mats) m.opacity = b.fade;
    });
    this.myBush = myBush;
    this.fogMesh.visible = this.fogOn;
    if (!this.fogOn) return;
    this.fogT = (this.fogT || 0) + 1;
    if (this.fogT % 2) return; // redraw every other frame: plenty for slow-moving circles
    const c = this.fogCtx, kx = 256 / 132, kz = 48 / 24;
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, 256, 48);
    c.fillStyle = 'rgba(10,16,34,0.3)'; c.fillRect(0, 0, 256, 48); // just a soft dimming, like a MOBA's lost vision
    c.globalCompositeOperation = 'destination-out';
    for (const s of this.vis) {
      const px = (s.x + 66) * kx, pz = (s.z + 12) * kz, r = s.r * kx;
      const g = c.createRadialGradient(px, pz, r * 0.55, px, pz, r);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.beginPath(); c.arc(px, pz, r, 0, TAU); c.fill();
    }
    c.globalCompositeOperation = 'source-over';
    this.fogTex.needsUpdate = true;
  }

  animHero(o, u, dt) {
    const d = o.userData;
    o.visible = true;
    d.g.rotation.y = -d.f;
    const dead = !!u.dd;
    d.ring.visible = !dead; d.shadow.visible = true;
    // dead: lie down with x-eyes
    d.eyes.forEach(e => (e.visible = !dead)); d.xeyes.forEach(e => (e.visible = dead));
    if (dead) {
      d.g.position.y = 0.15; d.g.rotation.x = 0; d.g.rotation.z = Math.min(Math.PI / 2, (d.deadT = (d.deadT || 0) + dt * 6));
      d.sh.visible = d.swirl.visible = d.ghost.visible = d.tether.visible = d.rc.visible = false;
      return;
    }
    d.deadT = 0; d.g.rotation.z = 0;
    d.g.position.y = u.ah;
    d.g.rotation.x = u.ah > 0.05 && !u.ds ? Math.sin(this.time * 7) * 0.4 : 0;
    const run = (u.mv || d.speed > 1) && u.ah < 0.05;
    const t = this.time * 14;
    // waddle run, idle breathing, hit squash
    if (d.hitT > 0) d.hitT -= dt;
    const hs = d.hitT > 0 ? Math.sin(d.hitT / 0.15 * Math.PI) : 0;
    d.legs[0].rotation.z = run ? Math.sin(t) * 0.9 : 0;
    d.legs[1].rotation.z = run ? -Math.sin(t) * 0.9 : 0;
    d.body.position.y = run ? Math.abs(Math.cos(t)) * 0.12 : 0;
    d.body.rotation.x = run ? Math.sin(t) * 0.08 : 0;
    d.body.rotation.z = u.ds ? -0.5 : run ? -0.18 : 0;
    const br = run ? 0 : Math.sin(this.time * 3) * 0.025;
    d.body.scale.set(1 + hs * 0.12 - br * 0.5, 1 - hs * 0.15 + br, 1 + hs * 0.12 - br * 0.5);
    d.head.rotation.z = run ? -0.08 : Math.sin(this.time * 1.7) * 0.05;
    d.head.rotation.x = Math.sin(this.time * 1.3) * 0.04;
    // eyes: blink, squint while casting
    d.blinkT -= dt;
    if (d.blinkT < -0.12) d.blinkT = 2 + Math.random() * 3;
    const squint = d.anim > 0 && d.animK !== 'atk' ? 0.45 : 1;
    const ey = d.blinkT < 0 ? 0.12 : squint;
    d.eyes.forEach(e => (e.scale.y = ey));
    // arms
    const A = d.armR, L = d.armL;
    L.rotation.set(0.25, 0, run ? -Math.sin(t) * 0.6 : d.sword2 ? -0.6 : 0);
    if (d.sword2) d.sword2.rotation.z = run ? 0.9 : 1.1;
    if (d.anim > 0 && d.animK === 'w') {
      const k = 1 - d.anim / 0.35;
      A.rotation.set(0, 1.5 - k * 3, -1.4); L.rotation.set(0, -1.5 + k * 3, -1.4);
      if (d.sword2) d.sword2.rotation.z = 0;
    } else if (d.anim > 0 && d.animK === 'atk' && d.sword2 && d.alt) {
      const k = 1 - d.anim / 0.28;
      L.rotation.set(0, -1.5 + k * 3, -1.4); d.sword2.rotation.z = 0;
      A.rotation.set(0.2, 0.1, -0.6);
    } else if (d.anim > 0 && d.animK === 'atk') {
      const k = 1 - d.anim / 0.28, s = d.alt ? -1 : 1;
      A.rotation.set(0, s * (1.5 - k * 3), -1.4);
    } else if (d.anim > 0 && d.animK === 'q') {
      const k = 1 - d.anim / 0.25;
      A.rotation.set(0, 0.1, -1.6 * Math.min(1, k * 3));
    } else if (u.ds) {
      A.rotation.set(0, -1.0, -1.3);
    } else {
      A.rotation.set(0.2, 0.1, run ? -0.4 + Math.sin(t) * 0.2 : -0.6);
    }
    d.sword.rotation.z = d.anim > 0 ? 0 : run ? 0.9 : 1.1;
    d.sh.visible = u.sh > 0;
    d.swirl.visible = u.qs >= 2; if (d.swirl.visible) d.swirl.rotation.y -= dt * 8;
    d.bladeMat.emissiveIntensity = u.qs >= 2 ? 1.3 : u.qs === 1 ? 0.65 : 0.25;
    d.shadow.scale.setScalar(0.95 / (1 + u.ah * 0.3));
    const sp = Math.min(1, (d.speed || 0) / 5) + (u.ds ? 1 : 0);
    d.capeG.rotation.z = 0.3 + sp * 0.9 + Math.sin(this.time * (6 + sp * 8)) * (0.1 + sp * 0.12);
    d.capeG.rotation.y = Math.sin(this.time * 3.1) * 0.3;
    d.tailG.rotation.z = (d.champ === 'anh' ? 0 : -0.1) - sp * 0.5 + Math.sin(this.time * 5) * 0.1;
    d.ghost.visible = d.tether.visible = u.sp > 0;
    if (u.sp > 0) {
      const gx = u.bx - o.position.x, gz = u.bz - o.position.z;
      d.ghost.position.set(gx, 0, gz); d.ghost.rotation.y += dt;
      d.tether.rotation.y = -Math.atan2(gz, gx); d.tether.scale.set(Math.max(0.01, Math.hypot(gx, gz)), 1, 0.25);
    }
    // summoner status effects
    if (!d.stat) {
      const mk = (col, sc) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: col, blending: THREE.AdditiveBlending, depthWrite: false })); sp.scale.setScalar(sc); sp.visible = false; o.add(sp); return sp; };
      d.stat = { burn: mk(0xff6a1a, 1.6), burn2: mk(0xffc03a, 0.9), ex: new THREE.Mesh(this.ringGeo, this.basic(0xb06aff, 0.8, false)), hs: new THREE.Mesh(this.ringGeo, this.basic(0x7fd8ff, 0.7)) };
      d.stat.ex.visible = d.stat.hs.visible = false; d.stat.ex.position.y = 0.1; d.stat.hs.position.y = 0.06; o.add(d.stat.ex, d.stat.hs);
    }
    const st = d.stat, fl = Math.sin(this.time * 30) * 0.2;
    st.burn.visible = st.burn2.visible = !!u.bn;
    if (u.bn) { st.burn.position.set(0, 1.3 + u.ah + fl * 0.3, 0); st.burn.scale.setScalar(1.6 + fl); st.burn2.position.set(Math.sin(this.time * 9) * 0.3, 1.9 + u.ah + ((this.time * 2) % 1) * 0.8, 0); }
    st.ex.visible = !!u.ex; if (u.ex) { st.ex.scale.setScalar(0.9 + Math.sin(this.time * 6) * 0.1); st.ex.rotation.y -= dt * 3; }
    st.hs.visible = !!u.hs; if (u.hs) { st.hs.scale.setScalar(0.7 + ((this.time * 3) % 1) * 0.8); st.hs.material.opacity = 0.7 * (1 - ((this.time * 3) % 1)); }
    d.rc.visible = u.rc > 0;
    if (d.rc.visible) {
      const R = d.rc.userData, pr = 1 - u.rc / C.RECALL, t = this.time;
      R.pillar.scale.set(1, 0.15 + pr * 0.85, 1); R.pillar.position.y = 3 * (0.15 + pr * 0.85); R.pillar.rotation.y += dt * 4;
      R.pillar.material.opacity = 0.35 + pr * 0.45; R.pillar.material.map.offset.y -= dt * 1.5;
      R.inner.scale.set(1, 0.1 + pr * 0.9, 1); R.inner.position.y = 3 * (0.1 + pr * 0.9); R.inner.material.opacity = 0.2 + pr * 0.5;
      R.runeA.rotation.y += dt * 2; R.runeB.rotation.z -= dt * 3; R.runeB.scale.setScalar(1 + Math.sin(t * 6) * 0.05);
      R.pad.material.opacity = 0.25 + pr * 0.35 + Math.sin(t * 8) * 0.05;
      R.topGlow.scale.setScalar(2 + pr * 3); R.topGlow.material.opacity = 0.4 + pr * 0.6;
      R.motes.forEach(m => { const k = (m.userData.o + t * 0.6) % 1; m.userData.a += dt * 2; m.position.set(Math.cos(m.userData.a) * 0.9, k * 5.5, Math.sin(m.userData.a) * 0.9); m.material.opacity = 1 - k; });
    }
  }

  drawOverlay(view, dt) {
    const c = this.ctx, od = this.od;
    c.setTransform(od, 0, 0, od, 0, 0);
    c.clearRect(0, 0, this.W, this.H);
    const v = this.tmpV;
    const proj = (x, y, z) => { v.set(x, y, z).project(this.cam); return v.z < 1 ? [(v.x + 1) / 2 * this.W, (1 - v.y) / 2 * this.H] : null; };
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const u of view.u) {
      if (u.dd) continue;
      const o = this.objs.get(u.id); if (!o || !o.visible) continue;
      const hero = u.k === 'hero', tower = u.k === 'tower';
      const p = proj(o.position.x, (tower ? 7.6 : hero ? 3.0 : 1.7) + (u.ah || 0), o.position.z); if (!p) continue;
      if (p[0] < -80 || p[0] > this.W + 80 || p[1] < -40 || p[1] > this.H + 40) continue;
      const mine = u.id === this.myId, ally = u.tm === this.myTeam;
      const col = mine ? '#45d86a' : ally ? '#3d9bff' : '#ef4444';
      const w = hero ? 92 : tower ? 96 : 40, h = hero ? 11 : tower ? 9 : 5;
      const x = p[0] - w / 2 + (hero ? 10 : 0), y = p[1];
      c.fillStyle = 'rgba(8,12,24,.85)'; c.fillRect(x - 2, y - 2, w + 4, h + 4);
      const tot = Math.max(u.mh, u.hp + (u.sh || 0));
      c.fillStyle = col; c.fillRect(x, y, w * Math.max(0, u.hp) / tot, h);
      if (u.sh > 0) { c.fillStyle = '#f0f6ff'; c.fillRect(x + w * u.hp / tot, y, w * u.sh / tot, h); }
      if (hero || tower) {
        c.fillStyle = 'rgba(0,0,0,.45)';
        const step = hero ? 100 : 500;
        for (let k = step; k < u.mh; k += step) c.fillRect(x + w * k / tot, y, 1, hero && k % 500 ? h * 0.5 : h);
      }
      if (hero) {
        c.fillStyle = 'rgba(8,12,24,.9)'; c.fillRect(x - 22, y - 4, 20, 19);
        c.strokeStyle = '#d6b25e'; c.lineWidth = 1.5; c.strokeRect(x - 22, y - 4, 20, 19);
        c.fillStyle = '#f5e3b0'; c.font = '700 12px system-ui,sans-serif'; c.fillText(u.lv, x - 12, y + 6);
        c.fillStyle = 'rgba(8,12,24,.85)'; c.fillRect(x, y + h + 2, w, 3);
        c.fillStyle = u.fl >= 100 ? '#ffffff' : '#9fb4cc'; c.fillRect(x, y + h + 2, w * u.fl / 100, 3);
        c.font = '600 12px system-ui,sans-serif'; c.fillStyle = '#fff';
        c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 3;
        const name = mine ? 'Bạn' : (this.names && this.names[u.tm]) || 'Đối thủ';
        c.strokeText(name, p[0] + 10, y - 12); c.fillText(name, p[0] + 10, y - 12);
      }
    }
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const n = this.nums[i]; n.l -= dt;
      if (n.l <= 0) { this.nums.splice(i, 1); continue; }
      const k = 1 - n.l / n.L;
      const p = proj(n.x, n.y + k * 1.2, n.z); if (!p) continue;
      c.globalAlpha = Math.min(1, n.l * 3);
      const pop = k < 0.12 ? 1.6 - k * 5 : 1;
      c.font = `900 ${n.size * pop}px "Be Vietnam Pro",system-ui,sans-serif`;
      const nx = p[0] + n.dx * k, ny = p[1] - (n.crit ? 6 : 0);
      if (n.crit && k < 0.5) {
        c.save(); c.translate(nx, ny); c.rotate(k * 2); c.fillStyle = 'rgba(255,190,60,' + (0.55 * (1 - k * 2)) + ')';
        c.beginPath(); for (let i = 0; i < 16; i++) { const r = i % 2 ? n.size * 0.6 : n.size * 1.25; const a = i / 16 * Math.PI * 2; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.fill(); c.restore();
      }
      c.lineWidth = 4; c.strokeStyle = 'rgba(20,10,0,.8)';
      c.strokeText(n.txt, nx, ny); c.fillStyle = n.col; c.fillText(n.txt, nx, ny);
      c.globalAlpha = 1;
    }
  }

  screenToGround(sx, sy) {
    const nd = new THREE.Vector2(sx / this.W * 2 - 1, -(sy / this.H) * 2 + 1);
    this.ray.setFromCamera(nd, this.cam);
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.plane, p) ? p : null;
  }
  reset() {
    for (const [, o] of this.objs) this.scene.remove(o);
    this.objs.clear();
    for (const f of this.fx) this.scene.remove(f.o);
    this.fx = []; this.nums = []; this.camInit = false; this.camPos.set(0, 0, 0);
  }
}

function angLerp(a, b, t) { const d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * t; }

// ------------------------------------------------------------ synthesized sound (no audio files, tiny build)
let AC = null, master = null, sfxGain = null, musicGain = null, noiseBuf = null, sfxOn = true, listener = null, musicT = null;
export function initAudio() {
  try {
    if (!AC) {
      AC = new (window.AudioContext || window.webkitAudioContext)();
      master = AC.createGain(); master.gain.value = sfxOn ? 1 : 0;
      const comp = AC.createDynamicsCompressor(); master.connect(comp); comp.connect(AC.destination);
      sfxGain = AC.createGain(); sfxGain.gain.value = 0.9; sfxGain.connect(master);
      musicGain = AC.createGain(); musicGain.gain.value = 0.16; musicGain.connect(master);
      const n = AC.sampleRate * 1.0; noiseBuf = AC.createBuffer(1, n, AC.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      startAmbience();
    }
    if (AC.state === 'suspended') AC.resume();
  } catch (e) { AC = null; }
}
export function setSfx(on) { sfxOn = on; if (master) master.gain.value = on ? 1 : 0; }
export function setListener(p) { listener = p; }

function env(g, t, a, peak, dur) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }
function noise(t, dur, f0, f1, vol, type = 'bandpass', q = 2, out = sfxGain) {
  const src = AC.createBufferSource(); src.buffer = noiseBuf;
  const f = AC.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = AC.createGain(); env(g, t, 0.01, vol, dur);
  src.connect(f); f.connect(g); g.connect(out); src.start(t, Math.random() * 0.4); src.stop(t + dur + 0.05);
}
function tone(t, dur, f0, f1, vol, type = 'sine', out = sfxGain, a = 0.005) {
  const o = AC.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = AC.createGain(); env(g, t, a, vol, dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
}
const SFX = {
  swing: (t, v) => { noise(t, 0.16, 900, 4200, 0.5 * v); },
  slash: (t, v) => { SFX.swing(t, v); tone(t + 0.04, 0.25, 2900, 2600, 0.07 * v, 'triangle'); noise(t + 0.05, 0.08, 1800, 600, 0.35 * v, 'lowpass', 1); tone(t + 0.05, 0.1, 160, 70, 0.35 * v); },
  crit: (t, v) => { SFX.slash(t, v * 1.2); tone(t + 0.05, 0.4, 3400, 3300, 0.1 * v, 'triangle'); tone(t + 0.05, 0.18, 120, 50, 0.5 * v); },
  q: (t, v) => { noise(t, 0.2, 2500, 7000, 0.55 * v, 'bandpass', 3); tone(t + 0.06, 0.35, 3100, 2900, 0.08 * v, 'triangle'); },
  tor: (t, v) => { noise(t, 0.9, 300, 2200, 0.55 * v, 'bandpass', 4); noise(t + 0.1, 0.8, 2200, 500, 0.35 * v, 'bandpass', 5); },
  dash: (t, v) => { noise(t, 0.25, 600, 3500, 0.45 * v, 'bandpass', 2); },
  wall: (t, v) => { noise(t, 1.1, 200, 1400, 0.5 * v, 'lowpass', 3); noise(t + 0.15, 0.9, 1500, 3500, 0.2 * v, 'bandpass', 6); },
  ult: (t, v) => { for (let i = 0; i < 6; i++) SFX.swing(t + i * 0.09, v * 0.9); tone(t + 0.55, 0.9, 90, 40, 0.6 * v); noise(t + 0.55, 0.6, 3000, 200, 0.5 * v, 'lowpass', 1); tone(t + 0.55, 0.8, 2600, 2500, 0.08 * v, 'triangle'); },
  air: (t, v) => { noise(t, 0.4, 400, 1600, 0.35 * v); tone(t, 0.2, 200, 90, 0.25 * v); },
  hit: (t, v) => { tone(t, 0.09, 180, 60, 0.3 * v); noise(t, 0.05, 2000, 800, 0.2 * v); },
  mslash: (t, v) => { noise(t, 0.1, 700, 2000, 0.18 * v); tone(t, 0.07, 140, 70, 0.12 * v); },
  bolt: (t, v) => { tone(t, 0.15, 900, 300, 0.08 * v, 'triangle'); },
  tsh: (t, v) => { tone(t, 0.3, 700, 140, 0.18 * v, 'sawtooth'); noise(t, 0.3, 3000, 300, 0.2 * v, 'lowpass', 1); },
  relic: (t, v) => { [660, 880, 1320].forEach((f, i) => tone(t + i * 0.06, 0.3, f, f, 0.12 * v, 'triangle')); },
  lvl: (t, v) => { [523, 659, 784, 1046].forEach((f, i) => tone(t + i * 0.07, 0.35, f, f, 0.12 * v, 'triangle')); },
  ready: (t, v) => { tone(t, 0.25, 1760, 2200, 0.06 * v, 'sine'); },
  rc: (t, v) => { tone(t, 4, 220, 880, 0.08 * v, 'sine', sfxGain, 0.5); noise(t, 4, 400, 3000, 0.08 * v, 'bandpass', 8); },
  rcDone: (t, v) => { tone(t, 0.6, 1320, 660, 0.15 * v, 'triangle'); noise(t, 0.5, 4000, 500, 0.25 * v); },
  kill: (t, v) => { tone(t, 1.6, 110, 108, 0.45 * v, 'sine', sfxGain, 0.01); tone(t, 1.4, 220, 218, 0.2 * v, 'triangle'); tone(t, 1.0, 330, 329, 0.08 * v); noise(t, 0.3, 2500, 300, 0.3 * v, 'lowpass', 1); },
  dead: (t, v) => { tone(t, 1.2, 220, 110, 0.3 * v, 'triangle'); tone(t + 0.2, 1.2, 165, 82, 0.25 * v, 'triangle'); },
  block: (t, v) => { noise(t, 0.2, 3000, 1200, 0.3 * v, 'bandpass', 4); },
  aSlash: (t, v) => { noise(t, 0.18, 600, 3000, 0.5 * v); tone(t + 0.04, 0.12, 120, 55, 0.4 * v); tone(t + 0.04, 0.3, 2200, 2000, 0.05 * v, 'triangle'); },
  aSp: (t, v) => { SFX.aSlash(t, v); noise(t + 0.05, 0.3, 300, 1200, 0.3 * v, 'bandpass', 6); tone(t + 0.05, 0.35, 520, 260, 0.12 * v, 'sawtooth'); },
  aQ: (t, v) => { noise(t, 0.18, 1800, 5000, 0.5 * v, 'bandpass', 3); tone(t + 0.05, 0.12, 140, 60, 0.35 * v); },
  aQ3: (t, v) => { noise(t, 0.35, 400, 4000, 0.6 * v, 'bandpass', 2); noise(t + 0.2, 0.5, 2500, 400, 0.4 * v, 'lowpass', 1); tone(t + 0.22, 0.3, 110, 45, 0.5 * v); },
  aW: (t, v) => { noise(t, 0.2, 800, 4000, 0.5 * v); noise(t + 0.1, 0.22, 600, 3200, 0.45 * v); tone(t + 0.12, 0.4, 330, 165, 0.12 * v, 'sawtooth'); },
  aE: (t, v) => { tone(t, 0.8, 880, 440, 0.12 * v, 'sine', sfxGain, 0.05); tone(t, 0.8, 1320, 660, 0.06 * v, 'sine', sfxGain, 0.05); noise(t, 0.6, 2000, 500, 0.2 * v, 'bandpass', 8); },
  aE2: (t, v) => { noise(t, 0.15, 5000, 800, 0.45 * v, 'bandpass', 2); tone(t + 0.05, 0.6, 196, 98, 0.35 * v, 'triangle'); tone(t + 0.05, 0.5, 1568, 1500, 0.07 * v, 'sine'); },
  aR: (t, v) => { tone(t, 0.45, 60, 140, 0.4 * v, 'sawtooth', sfxGain, 0.05); noise(t, 0.45, 200, 1600, 0.4 * v, 'bandpass', 4); },
  aR2: (t, v) => { noise(t, 0.3, 800, 6000, 0.7 * v, 'bandpass', 1.5); tone(t + 0.25, 1.0, 80, 35, 0.7 * v); noise(t + 0.25, 0.7, 3000, 150, 0.6 * v, 'lowpass', 1); tone(t + 0.25, 0.9, 2400, 2300, 0.08 * v, 'triangle'); },
  clang: (t, v) => { tone(t, 0.35, 3800, 3600, 0.09 * v, 'triangle'); tone(t, 0.25, 5200, 5000, 0.04 * v, 'sine'); tone(t, 0.12, 200, 80, 0.3 * v); },
  tap: (t, v) => { tone(t, 0.05, 1200, 900, 0.05 * v, 'triangle'); },
  cdReady: (t, v) => { tone(t, 0.18, 1568, 1568, 0.06 * v, 'triangle'); tone(t + 0.06, 0.25, 2093, 2093, 0.05 * v, 'triangle'); },
  heart: (t, v) => { tone(t, 0.12, 70, 50, 0.4 * v); tone(t + 0.18, 0.12, 65, 45, 0.3 * v); },
  fb: (t, v) => { [196, 247, 294, 392].forEach((f, i) => tone(t + i * 0.09, 0.9, f, f, 0.16 * v, 'sawtooth')); tone(t, 1.4, 98, 97, 0.4 * v); },
  flash: (t, v) => { tone(t, 0.18, 600, 2400, 0.14 * v, 'triangle'); noise(t, 0.2, 6000, 2000, 0.3 * v, 'bandpass', 3); tone(t + 0.05, 0.3, 3200, 3000, 0.06 * v, 'sine'); },
  ignite: (t, v) => { noise(t, 0.6, 300, 1800, 0.45 * v, 'lowpass', 1); noise(t + 0.1, 0.5, 2000, 600, 0.2 * v, 'bandpass', 2); },
  heal: (t, v) => { [784, 988, 1175].forEach((f, i) => tone(t + i * 0.05, 0.5, f, f, 0.1 * v, 'sine')); },
  barrier: (t, v) => { tone(t, 0.6, 330, 660, 0.12 * v, 'triangle'); tone(t, 0.6, 495, 990, 0.06 * v, 'sine'); },
  exhaust: (t, v) => { tone(t, 0.7, 300, 90, 0.2 * v, 'sawtooth'); noise(t, 0.5, 800, 200, 0.2 * v, 'lowpass', 2); },
  ghost: (t, v) => { noise(t, 0.5, 400, 5000, 0.35 * v, 'bandpass', 2); tone(t, 0.4, 500, 1000, 0.05 * v, 'sine'); },
  shield: (t, v) => { tone(t, 0.3, 600, 1200, 0.08 * v, 'triangle'); },
  win: (t, v) => { [392, 523, 659, 784, 1046].forEach((f, i) => tone(t + i * 0.12, 0.8, f, f, 0.14 * v, 'triangle')); },
};
export function sfx(name, pos) {
  if (!AC || !sfxOn) return;
  const fn = SFX[name]; if (!fn) return;
  let v = 1;
  if (pos && listener) { const d = Math.hypot(pos.x - listener.x, pos.z - listener.z); v = Math.max(0, 1 - d / 24); if (v < 0.04) return; }
  try { fn(AC.currentTime + 0.005, v); } catch (e) { }
}
// soft wind + slow pentatonic koto-like music
function startAmbience() {
  const src = AC.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 0.8;
  const lfo = AC.createOscillator(); lfo.frequency.value = 0.08; const lg = AC.createGain(); lg.gain.value = 300; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
  const g = AC.createGain(); g.gain.value = 0.05; src.connect(f); f.connect(g); g.connect(master); src.start();
  const scale = [293.7, 329.6, 392, 440, 523.3, 587.3, 659.3];
  const bass = [146.8, 130.8, 110, 130.8];
  let step = 0;
  const pluck = (t, fr, vol) => {
    const o = AC.createOscillator(); o.type = 'triangle'; o.frequency.value = fr;
    const o2 = AC.createOscillator(); o2.type = 'sine'; o2.frequency.value = fr * 2.01;
    const gg = AC.createGain(); env(gg, t, 0.004, vol, 1.4);
    o.connect(gg); o2.connect(gg); gg.connect(musicGain); o.start(t); o2.start(t); o.stop(t + 1.5); o2.stop(t + 1.5);
  };
  musicT = setInterval(() => {
    if (!sfxOn || document.hidden) return;
    const t = AC.currentTime + 0.05;
    if (step % 8 === 0) { const b = bass[(step / 8 | 0) % 4]; tone(t, 3.2, b, b, 0.35, 'sine', musicGain, 0.2); }
    if (Math.random() < 0.7) pluck(t, scale[(Math.random() * scale.length) | 0], 0.25);
    if (step % 4 === 2 && Math.random() < 0.5) pluck(t + 0.2, scale[(Math.random() * 4) | 0] * 2, 0.12);
    step++;
  }, 420);
}
