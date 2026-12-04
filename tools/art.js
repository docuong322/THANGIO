// Renders store art (icon, adaptive-icon layers, feature graphic) from the game's own chibi models.
// Open /tools/art.html?m=icon | fg | bg | feature with the Vite dev server, then screenshot #stage.
import '@fontsource/be-vietnam-pro/vietnamese-900.css';
import '@fontsource/be-vietnam-pro/latin-900.css';
import '@fontsource/be-vietnam-pro/vietnamese-700.css';
import '@fontsource/be-vietnam-pro/latin-700.css';
import * as THREE from 'three';
import { Renderer } from '../src/render.js';

const m = new URLSearchParams(location.search).get('m') || 'icon';
const SIZE = { icon: [1024, 1024], fg: [1024, 1024], bg: [1024, 1024], feature: [1024, 500] }[m];
const [W, H] = SIZE;
const stage = document.getElementById('stage');
stage.style.width = W + 'px'; stage.style.height = H + 'px';

// ---------------------------------------------------------------- background (SVG)
const shield = (cx, cy, s) => {
  const p = `M${cx} ${cy - 250 * s} L${cx + 215 * s} ${cy - 175 * s} L${cx + 200 * s} ${cy + 60 * s} Q${cx + 170 * s} ${cy + 190 * s} ${cx} ${cy + 280 * s} Q${cx - 170 * s} ${cy + 190 * s} ${cx - 200 * s} ${cy + 60 * s} L${cx - 215 * s} ${cy - 175 * s} Z`;
  return `
  <defs>
    <clipPath id="sl"><rect x="0" y="0" width="${cx}" height="${H}"/></clipPath>
    <clipPath id="sr"><rect x="${cx}" y="0" width="${W - cx}" height="${H}"/></clipPath>
    <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#9aa6b8"/><stop offset="1" stop-color="#e8eef6"/></linearGradient>
  </defs>
  <path d="${p}" fill="#0b0d14" stroke="url(#rim)" stroke-width="${26 * s}" stroke-linejoin="round"/>
  <path d="${p}" fill="#b9c4d4" clip-path="url(#sl)" transform="translate(0 0)" opacity=".9"/>
  <path d="${p}" fill="#1a1a22" clip-path="url(#sr)"/>
  <path d="${p}" fill="none" stroke="#3a4456" stroke-width="${6 * s}" transform="translate(${cx * 0.06} ${cy * 0.06}) scale(.94)"/>
  <line x1="${cx}" y1="${cy - 250 * s}" x2="${cx}" y2="${cy + 280 * s}" stroke="#55606f" stroke-width="${4 * s}"/>`;
};
const swirl = (x, y, r, col, op) => `<path d="M${x} ${y} m${-r} 0 a${r} ${r} 0 1 1 ${r * 1.4} ${r * 0.4} a${r * 0.6} ${r * 0.6} 0 1 0 ${-r * 0.5} ${-r * 0.6}" fill="none" stroke="${col}" stroke-width="${r * 0.12}" stroke-linecap="round" opacity="${op}"/>`;
const cloud = (x, y, s, col, op) => `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${col}" stroke-width="6" opacity="${op}" stroke-linecap="round">
  <path d="M0 40 Q20 0 60 20 Q80 -10 120 15 Q160 0 170 40 Z" fill="${col}" fill-opacity=".12"/>${swirl(60, 28, 14, col, 1)}${swirl(120, 30, 12, col, 1)}</g>`;
function sparks(n, x0, x1, col, seed) {
  let s = seed, out = '';
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) out += `<circle cx="${x0 + r() * (x1 - x0)}" cy="${r() * H}" r="${2 + r() * 6}" fill="${col}" opacity="${0.3 + r() * 0.6}"/>`;
  return out;
}
function bgSvg(withShield) {
  const cx = W / 2, cy = H / 2 + (m === 'feature' ? 0 : 20), s = m === 'feature' ? 0.82 : 1.25;
  const feat = m === 'feature';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b6b7c"/><stop offset="1" stop-color="#071820"/></linearGradient>
    <linearGradient id="rg" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a1020"/><stop offset="1" stop-color="#14050a"/></linearGradient>
    <radialGradient id="glowL" cx="35%" cy="50%" r="45%"><stop offset="0" stop-color="#5ff0ff" stop-opacity=".55"/><stop offset="1" stop-color="#5ff0ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="glowR" cx="65%" cy="50%" r="45%"><stop offset="0" stop-color="#ff3048" stop-opacity=".55"/><stop offset="1" stop-color="#ff3048" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#lg)"/>
  <path d="M${W * 0.55} 0 L${W} 0 L${W} ${H} L${W * 0.45} ${H} Z" fill="url(#rg)"/>
  ${feat ? featureScenery() : ''}
  ${cloud(W * 0.04, H * 0.08, feat ? 1.1 : 1.6, '#8fe9f5', .45)}${cloud(W * 0.02, H * 0.62, feat ? 0.9 : 1.3, '#8fe9f5', .3)}
  ${swirl(W * 0.12, H * 0.82, 40, '#8fe9f5', .25)}${swirl(W * 0.88, H * 0.15, 38, '#ff6070', .25)}
  ${sparks(feat ? 40 : 30, 0, W * 0.45, '#7ff4ff', 3)}${sparks(feat ? 50 : 40, W * 0.55, W, '#ff5a3a', 9)}
  <rect width="${W}" height="${H}" fill="url(#glowL)"/><rect width="${W}" height="${H}" fill="url(#glowR)"/>
  ${withShield ? shield(cx, cy, s) : ''}
  <g fill="none" stroke-linecap="round">
    <path d="M${cx - 330 * s} ${cy + 120 * s} Q${cx - 380 * s} ${cy - 120 * s} ${cx - 150 * s} ${cy - 230 * s}" stroke="#7ff4ff" stroke-width="${16 * s}" opacity=".85"/>
    <path d="M${cx - 300 * s} ${cy + 190 * s} Q${cx - 420 * s} ${cy} ${cx - 260 * s} ${cy - 170 * s}" stroke="#bffaff" stroke-width="${7 * s}" opacity=".7"/>
    <path d="M${cx + 330 * s} ${cy - 150 * s} Q${cx + 400 * s} ${cy + 60 * s} ${cx + 180 * s} ${cy + 230 * s}" stroke="#ff3048" stroke-width="${16 * s}" opacity=".85"/>
    <path d="M${cx + 260 * s} ${cy - 230 * s} Q${cx + 430 * s} ${cy - 40 * s} ${cx + 300 * s} ${cy + 160 * s}" stroke="#ff8090" stroke-width="${7 * s}" opacity=".7"/>
  </g>
  ${feat ? featureTitle() : ''}
</svg>`;
}
function featureScenery() {
  // left: blossom tree + gate silhouette; right: volcano + lightning. All flat shapes.
  let petals = '';
  let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 70; i++) petals += `<circle cx="${30 + r() * 230}" cy="${60 + r() * 190}" r="${5 + r() * 9}" fill="${r() < 0.5 ? '#ffb7cf' : '#ff8fb5'}" opacity=".9"/>`;
  for (let i = 0; i < 14; i++) petals += `<ellipse cx="${200 + r() * 260}" cy="${r() * 400}" rx="5" ry="3" fill="#ffc6da" opacity=".8" transform="rotate(${r() * 180} ${200 + r() * 260} ${r() * 400})"/>`;
  return `
  <g opacity=".95">
    <path d="M70 500 C80 380 120 330 150 270 M150 270 C120 230 80 220 40 200 M150 270 C180 220 230 200 260 170 M120 330 C90 300 60 300 30 290" stroke="#2a1a24" stroke-width="16" fill="none" stroke-linecap="round"/>
    ${petals}
  </g>
  <g fill="#0b2a36" opacity=".85">
    <rect x="285" y="300" width="12" height="120"/><rect x="345" y="300" width="12" height="120"/>
    <path d="M270 296 Q321 282 372 296 L372 306 Q321 294 270 306 Z"/><rect x="278" y="318" width="86" height="8"/>
  </g>
  <path d="M640 500 L800 300 L840 330 L880 290 L1024 420 L1024 500 Z" fill="#1c070c"/>
  <path d="M800 300 L840 330 L880 290 L860 330 L835 360 L815 330 Z" fill="#ff5a2a" opacity=".85"/>
  <path d="M835 360 L825 420 L850 470" stroke="#ff7a3a" stroke-width="6" fill="none" opacity=".8"/>
  <path d="M960 0 L930 70 L955 75 L915 160" stroke="#ff5a6a" stroke-width="5" fill="none" opacity=".9"/>
  <path d="M760 40 Q840 120 820 230 Q900 150 880 60" fill="#ff2a40" opacity=".18"/>`;
}
function featureTitle() {
  return `
  <defs><linearGradient id="tt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6d8"/><stop offset=".55" stop-color="#f3cf6a"/><stop offset="1" stop-color="#c2862a"/></linearGradient></defs>
  <rect x="0" y="${H - 92}" width="${W}" height="92" fill="#05070d" opacity=".55"/>
  <text x="${W / 2}" y="${H - 38}" text-anchor="middle" font-family="Be Vietnam Pro" font-weight="900" font-size="58" fill="url(#tt)" stroke="#2a1600" stroke-width="3" paint-order="stroke">THẦN GIÓ SOLO</text>
  <text x="${W * 0.25}" y="${H - 14}" text-anchor="middle" font-family="Be Vietnam Pro" font-weight="700" font-size="18" fill="#9ff4ff">EM TRAI · GIÓ</text>
  <text x="${W * 0.75}" y="${H - 14}" text-anchor="middle" font-family="Be Vietnam Pro" font-weight="700" font-size="18" fill="#ff8a98">ANH TRAI · HỒN</text>`;
}

const bg = document.getElementById('bg');
if (m === 'fg') bg.innerHTML = '';
else bg.innerHTML = bgSvg(m !== 'bg');

// ---------------------------------------------------------------- 3D heroes
const R = new Renderer(document.getElementById('gl'), document.getElementById('ov'), { alpha: true });
R.r.setPixelRatio(1); R.r.setSize(W, H, false); R.r.setClearColor(0x000000, 0);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xf2f8ff, 0x3a3048, 1.25));
const key = new THREE.DirectionalLight(0xfff1dc, 1.7); key.position.set(0, 6, 10); scene.add(key);
const rimL = new THREE.DirectionalLight(0x6ff0ff, 2.2); rimL.position.set(-10, 3, -4); scene.add(rimL);
const rimR = new THREE.DirectionalLight(0xff3a50, 2.2); rimR.position.set(10, 3, -4); scene.add(rimR);

function pose(hero, f, x, y, opts) {
  const d = hero.userData;
  d.ring.visible = false; d.shadow.visible = false;
  hero.position.set(x, y, 0);
  d.g.rotation.y = -f;
  d.legs[0].rotation.z = opts.legA; d.legs[1].rotation.z = opts.legB;
  d.body.rotation.z = opts.lean;
  d.armR.rotation.set(...opts.armR); d.sword.rotation.z = opts.swordR;
  d.armL.rotation.set(...opts.armL);
  if (d.sword2) d.sword2.rotation.z = opts.swordL;
  d.capeG.rotation.z = 1.0; d.capeG.rotation.y = 0.3; d.tailG.rotation.z = opts.tail;
  d.eyes.forEach(e => (e.scale.y = 0.6));
  d.bladeMat.emissiveIntensity = 0.9;
  scene.add(hero);
}
const em = R.makeHero(0, false, 'em');
const anh = R.makeHero(1, false, 'anh');
// Em Trai leaps in from the left, Anh Trai from the right; blades cross in the middle.
pose(em, 0.6, -1.3, 0.35, { legA: 0.9, legB: -0.7, lean: -0.3, armR: [0.3, 0, 1.65], swordR: -1.0, armL: [0.5, 0, 0.6], tail: -0.9 });
pose(anh, Math.PI - 0.6, 1.3, 0.2, { legA: -0.8, legB: 0.7, lean: -0.25, armR: [-0.3, 0, 1.65], swordR: -1.0, armL: [0.3, 0, 1.1], swordL: -0.55, tail: -0.4 });
const cam = new THREE.PerspectiveCamera(m === 'feature' ? 26 : 30, W / H, 0.1, 100);
if (m === 'feature') { cam.position.set(0, 1.55, 9.6); cam.lookAt(0, 1.35, 0); }
else if (m === 'fg') { cam.position.set(0, 1.5, 12.5); cam.lookAt(0, 1.3, 0); } // keep inside adaptive-icon safe zone
else { cam.position.set(0, 1.55, 8.6); cam.lookAt(0, 1.25, 0); }
if (m === 'bg') { em.visible = anh.visible = false; }
R.r.render(scene, cam);
document.fonts.ready.then(() => { document.body.dataset.ready = '1'; });
