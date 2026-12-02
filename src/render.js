import * as THREE from 'three';
import { C } from './sim.js';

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
  constructor(canvas, overlay) {
    this.canvas = canvas; this.ov = overlay; this.ctx = overlay.getContext('2d');
    this.quality = 1;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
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
  makeHero(team, isMe) {
    const T = TEAM[team], g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const skin = this.toon(0xf0c49c), hair = this.toon(0x2a2433), robe = this.toon(T.robe), dark = this.toon(T.dark), metal = this.toon(0xb7c4d8);
    const add = (geo, mat, x, y, z, parent = body) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
    const legs = [];
    for (const s of [-1, 1]) {
      const p = new THREE.Group(); p.position.set(0, 0.78, s * 0.15); body.add(p);
      add(new THREE.BoxGeometry(0.22, 0.72, 0.22), this.toon(0x2a2a3a), 0, -0.36, 0, p);
      add(new THREE.BoxGeometry(0.3, 0.14, 0.24), this.toon(0x3a2a24), 0.05, -0.72, 0, p);
      legs.push(p);
    }
    add(new THREE.CylinderGeometry(0.3, 0.55, 0.62, 8), dark, 0, 0.66, 0);
    add(new THREE.CylinderGeometry(0.36, 0.28, 0.62, 8), robe, 0, 1.18, 0);
    add(new THREE.TorusGeometry(0.3, 0.07, 5, 12), this.toon(0xe8d29a), 0, 0.9, 0).rotation.x = Math.PI / 2;
    const pad = add(new THREE.SphereGeometry(0.26, 8, 6, 0, TAU, 0, Math.PI / 2), metal, 0, 1.4, -0.36);
    pad.rotation.x = -0.5;
    add(new THREE.SphereGeometry(0.22, 12, 10), skin, 0.02, 1.7, 0);
    const cap = add(new THREE.SphereGeometry(0.25, 12, 10, 0, TAU, 0, Math.PI * 0.55), hair, -0.03, 1.74, 0); cap.rotation.z = 0.35;
    const tail = add(new THREE.ConeGeometry(0.16, 0.95, 6), hair, -0.42, 1.45, 0); tail.rotation.z = -1.1;
    const band = add(new THREE.BoxGeometry(0.06, 0.06, 0.5), this.toon(T.glow, T.glow, 0.5), 0.02, 1.8, 0);
    const scarf = add(new THREE.BoxGeometry(0.75, 0.05, 0.14), this.toon(T.glow, T.glow, 0.3), -0.45, 1.5, 0.12); scarf.rotation.z = -0.4;
    // arms
    const armL = new THREE.Group(); armL.position.set(0, 1.38, -0.4); body.add(armL);
    add(new THREE.BoxGeometry(0.14, 0.58, 0.14), robe, 0, -0.28, 0, armL); armL.rotation.x = 0.2;
    const armR = new THREE.Group(); armR.position.set(0, 1.38, 0.4); body.add(armR);
    add(new THREE.BoxGeometry(0.14, 0.58, 0.14), robe, 0, -0.28, 0, armR);
    const sword = new THREE.Group(); sword.position.set(0, -0.58, 0); armR.add(sword);
    const bladeMat = new THREE.MeshToonMaterial({ color: 0xdff4ff, gradientMap: this.grad, emissive: T.glow, emissiveIntensity: 0.25 });
    add(new THREE.BoxGeometry(1.4, 0.05, 0.1), bladeMat, 0.8, 0, 0, sword);
    add(new THREE.BoxGeometry(0.06, 0.08, 0.3), this.toon(0xe8c060), 0.08, 0, 0, sword);
    add(new THREE.BoxGeometry(0.22, 0.06, 0.07), this.toon(0x3a2030), -0.06, 0, 0, sword);
    // shield bubble
    const sh = new THREE.Mesh(new THREE.SphereGeometry(1.1, 14, 10), this.basic(0xbfe8ff, 0.22)); sh.position.y = 1; sh.visible = false; g.add(sh);
    // ground ring + shadow
    const ring = new THREE.Mesh(this.ringGeo, this.basic(isMe ? 0x7dff9a : T.glow, 0.85, false)); ring.scale.setScalar(0.8); ring.position.y = 0.05;
    const shadow = new THREE.Mesh(this.discGeo, new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false })); shadow.scale.setScalar(0.8); shadow.position.y = 0.04;
    g.scale.setScalar(1.3);
    const root = new THREE.Group(); root.add(g, ring, shadow);
    // q-ready swirl
    const swirl = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 1.6, 12, 1, true), this.basic(0xbfefff, 0.5, true, this.windTex));
    swirl.position.y = 0.8; swirl.visible = false; root.add(swirl);
    root.userData = { g, body, legs, armR, armL, sword, bladeMat, sh, swirl, ring, shadow, anim: 0, animK: '', team };
    return root;
  }
  makeMinion(kind, team) {
    const T = TEAM[team], root = new THREE.Group(), g = new THREE.Group(); root.add(g);
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    if (kind === 'melee') {
      add(new THREE.CylinderGeometry(0.3, 0.38, 0.55, 7), this.toon(T.robe), 0, 0.45, 0);
      add(new THREE.SphereGeometry(0.24, 8, 6), this.toon(0xb5c2d6), 0, 0.92, 0);
      add(new THREE.BoxGeometry(0.1, 0.1, 0.32), this.toon(T.glow, T.glow, 0.8), 0.18, 0.95, 0);
      const s = add(new THREE.BoxGeometry(0.6, 0.08, 0.08), this.toon(0xcfd8e6), 0.3, 0.55, 0.36); s.rotation.z = 0.5;
    } else {
      add(new THREE.ConeGeometry(0.36, 0.9, 7), this.toon(T.dark), 0, 0.45, 0);
      add(new THREE.SphereGeometry(0.2, 8, 6), this.toon(0xe9c9a5), 0, 0.98, 0);
      add(new THREE.ConeGeometry(0.24, 0.42, 7), this.toon(T.robe), 0, 1.25, 0);
      add(new THREE.BoxGeometry(0.05, 1.1, 0.05), this.toon(0x6b4a30), 0.2, 0.6, 0.32);
      add(new THREE.OctahedronGeometry(0.13), this.toon(T.glow, T.glow, 1.5), 0.2, 1.2, 0.32);
    }
    const shadow = new THREE.Mesh(this.discGeo, new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false })); shadow.scale.setScalar(0.55); shadow.position.y = 0.04;
    root.add(shadow);
    g.scale.setScalar(1.15);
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
    root.userData = { live, crys, rubble };
    return root;
  }
  makeProj(k, team) {
    const T = TEAM[team];
    if (k === 'tor') {
      const g = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.55 + i * 0.4, 0.2 + i * 0.25, 1.1, 14, 1, true), this.basic(0xd8f4ff, 0.75 - i * 0.15, true, this.windTex));
        m.position.y = 0.5 + i * 0.85; g.add(m);
      }
      g.userData.spin = true; return g;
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
  fxText(x, y, z, txt, col, size = 16) { this.nums.push({ x, y, z, txt, col, size, l: 0.9, L: 0.9, dx: (Math.random() - 0.5) * 30 }); }

  // events -> fx / anims
  onEvents(evs, view) {
    const me = this.myId;
    for (const e of evs) {
      const o = this.objs.get(e.id);
      switch (e.k) {
        case 'atk':
          if (o) { o.userData.anim = 0.28; o.userData.animK = 'atk'; o.userData.alt = !o.userData.alt; }
          if (o && o.userData.legs) { this.fxSlash(o.position.x, o.position.z, o.userData.f || 0, e.c ? 0xfff2a0 : 0xeaf8ff, 1, e.c ? 1.3 : 1); this.fxSpark(e.x, 1, e.z, e.c ? 0xffe066 : 0xffffff); sfx(e.c ? 'crit' : 'slash', o.position); }
          break;
        case 'q':
          if (o) { o.userData.anim = 0.25; o.userData.animK = 'q'; }
          if (e.t === 1) { this.fxThrust(e.x, e.z, e.f, C.Q.len); sfx('q', e); }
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
          const col = toMe ? '#ff6b6b' : e.c ? '#ffd84a' : '#ffffff';
          const tgt = this.objs.get(e.id);
          this.fxText(tgt ? tgt.position.x : e.x, 2.6, tgt ? tgt.position.z : e.z, (e.c ? '!' : '') + e.a, col, e.c ? 24 : toMe ? 16 : 18);
          break;
        }
        case 'air': if (o) this.fxRing(o.position.x, o.position.z, 1.6, 0xffffff, 0.4); sfx('air', o ? o.position : null); break;
        case 'block': this.fxSpark(e.x, 1.2, e.z, 0xbfefff, 2); break;
        case 'shield': break;
        case 'lvl': if (o) { this.fxRing(o.position.x, o.position.z, 1.6, 0xffd75a, 0.7); if (e.id === me) sfx('lvl'); } break;
        case 'relic': this.fxRing(e.x, e.z, 2, 0x6dffa6, 0.6); sfx('relic', e); break;
        case 'die': this.fxSpark(e.x, 0.6, e.z, 0xffffff, 1.2); break;
        case 'kill': sfx('kill'); break;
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
        o = u.k === 'hero' ? this.makeHero(u.tm, u.id === myId) : u.k === 'tower' ? this.makeTower(u.tm) : this.makeMinion(u.k, u.tm);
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
        d.g.position.y = u.ah + (d.speed > 0.5 ? Math.abs(Math.sin(this.time * 12 + u.id)) * 0.08 : 0);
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
      if (o.userData.spin) o.rotation.y -= dt * 14;
    }
    for (const w of view.wl) {
      const key = 'w' + w.id; pseen.add(key);
      let o = this.objs.get(key);
      if (!o) { o = this.makeWall(); this.scene.add(o); this.objs.set(key, o); }
      o.position.set(w.x, 0, w.z); o.rotation.y = -w.f - Math.PI / 2;
      const m = o.userData.m; m.material.map.offset.x += dt * 1.5; m.material.opacity = 0.65 * Math.min(1, w.l * 2);
    }
    for (const [k, o] of this.objs) if ((k[0] === 'p' || k[0] === 'w') && typeof k === 'string' && !pseen.has(k)) {
      if (k[0] === 'p' && o.userData.spin) this.fxRing(o.position.x, o.position.z, 1.4, 0xd8f4ff, 0.25, 1);
      this.scene.remove(o); this.objs.delete(k);
    }
    // relics
    this.relicMeshes.forEach((g, i) => { g.visible = !!view.rl[i]; g.userData.orb.rotation.y += dt * 2; g.userData.orb.position.y = 1 + Math.sin(this.time * 3) * 0.15; });

    // camera
    const target = me ? (me.dd ? null : me) : null;
    if (target) this.camTarget.set(target.x, 0, target.z);
    else if (!this.camInit) this.camTarget.set(myTeam ? C.FOUNT_X : -C.FOUNT_X, 0, 0);
    this.camInit = true;
    const portrait = this.W < this.H;
    const D = portrait ? 13 : 10, Hh = portrait ? 19 : 15.5;
    const lookAhead = portrait ? 0 : 0;
    const off = new THREE.Vector3(Math.sin(this.yaw) * D, Hh, Math.cos(this.yaw) * D);
    const want = this.camTarget.clone().add(off);
    if (!this.camPos.lengthSq()) this.camPos.copy(want);
    this.camPos.lerp(want, Math.min(1, dt * 6));
    this.cam.position.copy(this.camPos);
    if (this.shake > 0) { this.shake -= dt; this.cam.position.x += (Math.random() - 0.5) * this.shake; this.cam.position.y += (Math.random() - 0.5) * this.shake; }
    this.cam.lookAt(this.camPos.x - off.x, lookAhead, this.camPos.z - off.z);

    // tower range warning
    this.towerRing.visible = false;
    if (me && !me.dd) for (const u of view.u) if (u.k === 'tower' && u.tm !== myTeam && !u.dd && Math.hypot(u.x - me.x, u.z - me.z) < C.TW.range + 4) {
      this.towerRing.visible = true; this.towerRing.position.x = u.x; this.towerRing.position.z = u.z;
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

  animHero(o, u, dt) {
    const d = o.userData;
    o.visible = !u.dd;
    d.g.rotation.y = -d.f;
    d.g.position.y = u.ah;
    d.g.rotation.x = u.ah > 0.05 && !u.ds ? Math.sin(this.time * 5) * 0.25 : 0;
    const run = (u.mv || d.speed > 1) && u.ah < 0.05;
    const t = this.time * 13;
    d.legs[0].rotation.z = run ? Math.sin(t) * 0.75 : 0;
    d.legs[1].rotation.z = run ? -Math.sin(t) * 0.75 : 0;
    d.body.position.y = run ? Math.abs(Math.cos(t)) * 0.08 : Math.sin(this.time * 2) * 0.02;
    d.body.rotation.z = u.ds ? -0.45 : run ? -0.12 : 0;
    d.armL.rotation.z = run ? -Math.sin(t) * 0.5 : 0;
    // sword arm
    const A = d.armR;
    if (d.anim > 0 && d.animK === 'atk') {
      const k = 1 - d.anim / 0.28, s = d.alt ? -1 : 1;
      A.rotation.set(0, s * (1.4 - k * 2.8), -1.3);
    } else if (d.anim > 0 && d.animK === 'q') {
      const k = 1 - d.anim / 0.25;
      A.rotation.set(0, 0.15, -1.57 * Math.min(1, k * 3));
    } else if (u.ds) {
      A.rotation.set(0, -0.9, -1.2);
    } else {
      A.rotation.set(0.15, 0.1, run ? -0.35 + Math.sin(t) * 0.15 : -0.5);
    }
    d.sword.rotation.z = (d.anim > 0) ? 0 : run ? 0.9 : 1.15;
    d.sh.visible = u.sh > 0;
    d.swirl.visible = u.qs >= 2 && !u.dd; if (d.swirl.visible) d.swirl.rotation.y -= dt * 8;
    d.bladeMat.emissiveIntensity = u.qs >= 2 ? 1.2 : u.qs === 1 ? 0.6 : 0.25;
    d.ring.position.y = 0.05; d.shadow.scale.setScalar(0.8 / (1 + u.ah * 0.3));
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
      const o = this.objs.get(u.id); if (!o) continue;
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
      c.font = `800 ${n.size * (k < 0.15 ? 1.3 - k * 2 : 1)}px system-ui,sans-serif`;
      c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.7)';
      c.strokeText(n.txt, p[0] + n.dx * k, p[1]); c.fillStyle = n.col; c.fillText(n.txt, p[0] + n.dx * k, p[1]);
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

// ------------------------------------------------------------ tiny synth sfx
let AC = null, noiseBuf = null, sfxOn = true, listener = null;
export function initAudio() {
  try {
    if (!AC) { AC = new (window.AudioContext || window.webkitAudioContext)(); const n = AC.sampleRate * 0.6; noiseBuf = AC.createBuffer(1, n, AC.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
    if (AC.state === 'suspended') AC.resume();
  } catch (e) { AC = null; }
}
export function setSfx(on) { sfxOn = on; }
export function setListener(p) { listener = p; }
const SFX = {
  slash: [0.12, 2600, 900, 0.18], crit: [0.18, 3400, 700, 0.28], q: [0.18, 3800, 1200, 0.25], tor: [0.5, 600, 2400, 0.3],
  dash: [0.22, 1400, 3000, 0.2], wall: [0.6, 500, 1500, 0.25], ult: [0.7, 4200, 300, 0.4], air: [0.3, 300, 1200, 0.2],
  relic: [0.3, 900, 1800, 0.15], lvl: [0.4, 800, 2400, 0.2], ready: [0.15, 2500, 3500, 0.12], kill: [0.6, 300, 120, 0.35],
};
function sfx(name, pos) {
  if (!AC || !sfxOn) return;
  const s = SFX[name]; if (!s) return;
  let vol = s[3];
  if (pos && listener) { const d = Math.hypot(pos.x - listener.x, pos.z - listener.z); vol *= Math.max(0, 1 - d / 26); if (vol < 0.01) return; }
  const t = AC.currentTime, src = AC.createBufferSource(); src.buffer = noiseBuf;
  const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3;
  f.frequency.setValueAtTime(s[1], t); f.frequency.exponentialRampToValueAtTime(s[2], t + s[0]);
  const g = AC.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + s[0]);
  src.connect(f); f.connect(g); g.connect(AC.destination); src.start(t); src.stop(t + s[0] + 0.05);
}
