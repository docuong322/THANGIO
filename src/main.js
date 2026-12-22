import '@fontsource/be-vietnam-pro/vietnamese-600.css';
import '@fontsource/be-vietnam-pro/vietnamese-800.css';
import '@fontsource/be-vietnam-pro/vietnamese-900.css';
import '@fontsource/be-vietnam-pro/latin-600.css';
import '@fontsource/be-vietnam-pro/latin-800.css';
import '@fontsource/be-vietnam-pro/latin-900.css';
import { Sim, C, SUM_NAMES, BUSHES } from './sim.js';
import { Bot } from './bot.js';
import { Renderer, initAudio, setSfx, setListener, sfx } from './render.js';

const $ = s => document.querySelector(s);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
const angLerp = (a, b, t) => { const d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * t; };
const store = {
  get(k, d) { try { const v = localStorage.getItem('tgs_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tgs_' + k, JSON.stringify(v)); } catch { } },
};

const R = new Renderer($('#gl'), $('#ov'));
const G = { pick: store.get('champ', 'em'), mode: 'menu', sim: null, bots: [], myTeam: 0, snaps: [], evq: [], clock: 0, over: false, paused: false, netEv: [], sendT: 0, inT: 0, diff: store.get('diff', 1) };
const KIT = {
  em: { cd: [C.Q.cd, C.W.cd, C.E.cd, C.R.cd], noAim: 'r',
    icons: ['M3 12h15M14 7l5 5-5 5M3 8h7M3 16h7', 'M6 4c4 4 4 12 0 16M11 4c4 4 4 12 0 16M16 6c2 3 2 9 0 12', 'M4 6l6 6-6 6M11 6l6 6-6 6M19 5v14', 'M4 18 18 4M6 4l14 14M12 2v20M3 11h4M17 11h4'] },
  anh: { cd: [C.A.Q.cd, C.A.W.cd, C.A.E.cd, C.A.R.cd], noAim: '',
    icons: ['M3 12h13M12 7l5 5-5 5M19 6v12', 'M4 16c3-8 13-8 16 0M6 20c3-5 9-5 12 0M12 4v4', 'M8 20v-9a4 4 0 0 1 8 0v9l-2-2-2 2-2-2zM10.5 11v1M13.5 11v1', 'M3 17 21 7M15 5l6 2-2 6M3 12l5 5'] },
};
const SUMS = {
  flash: { name: 'Tốc Biến', col: ['#ffe066', '#a8740a'], icon: 'M13 2 5 13h6l-1 9 8-12h-6z', aim: true },
  ignite: { name: 'Thiêu Đốt', col: ['#ff8a3a', '#8a1d0a'], icon: 'M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5.5 0 2 1 3 2.2 3.2C11.4 8.5 10.8 6 12 3z' },
  heal: { name: 'Hồi Máu', col: ['#6dff8a', '#11703a'], icon: 'M12 5v14M5 12h14' },
  barrier: { name: 'Lá Chắn', col: ['#ffd75a', '#7a5a10'], icon: 'M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z' },
  exhaust: { name: 'Kiệt Sức', col: ['#c08aff', '#4a1a7a'], icon: 'M6 7c3 2 9 2 12 0M7 12c3 2 7 2 10 0M9 17c2 1.5 4 1.5 6 0' },
  ghost: { name: 'Tăng Tốc', col: ['#7fd8ff', '#14507a'], icon: 'M4 8h9M2 12h11M5 16h8M15 6l5 6-5 6' },
};
let MAXCD = KIT.em.cd.concat([45, 40]), curKit = 'em', curSums = '';
function setSums(sm) {
  const key = (sm || []).join(); if (key === curSums) return; curSums = key;
  sm.forEach((n, i) => {
    const el = $('#b-' + 'df'[i]), S = SUMS[n]; if (!el || !S) return;
    el.querySelector('svg path').setAttribute('d', S.icon);
    el.style.background = `radial-gradient(circle at 50% 30%, ${S.col[0]}aa, ${S.col[1]}88 75%)`;
    el.title = S.name; MAXCD[4 + i] = C.SUM[n].cd;
  });
}
function setKit(ch) {
  if (curKit === ch) return; curKit = ch; for (let i = 0; i < 4; i++) MAXCD[i] = KIT[ch].cd[i];
  ['q', 'w', 'e', 'r'].forEach((k, i) => { const p = document.querySelector('#b-' + k + ' svg path'); if (p) p.setAttribute('d', KIT[ch].icons[i]); });
}

// ================================================================ settings UI
function seg(id, val, on) {
  const el = $(id);
  el.querySelectorAll('button').forEach(b => {
    b.classList.toggle('on', b.dataset.v == val);
    b.onclick = () => { el.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); const v = b.dataset.v; on(isNaN(+v) ? v : +v); };
  });
  on(val);
}
seg('#champ', G.pick, v => { G.pick = v; store.set('champ', v); });
seg('#diff', G.diff, v => { G.diff = v; store.set('diff', v); });
// summoner spell picker: tap to choose two (first = D, second = F)
G.sums = store.get('sums', ['flash', 'ignite']).filter(n => SUM_NAMES.includes(n)).slice(0, 2);
if (G.sums.length < 2) G.sums = ['flash', 'ignite'];
function drawSumPick() {
  $('#sumpick').innerHTML = SUM_NAMES.map(n => {
    const S = SUMS[n], i = G.sums.indexOf(n);
    return `<button data-n="${n}" class="${i >= 0 ? 'on' : ''}"><i style="background:radial-gradient(circle at 50% 30%,${S.col[0]},${S.col[1]} 75%)"><svg viewBox="0 0 24 24"><path d="${S.icon}"/></svg></i>${S.name}${i >= 0 ? `<b>${'DF'[i]}</b>` : ''}</button>`;
  }).join('');
}
$('#sumpick').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const n = b.dataset.n, i = G.sums.indexOf(n);
  if (i >= 0) { if (G.sums.length > 1) G.sums.splice(i, 1); }
  else { G.sums.push(n); if (G.sums.length > 2) G.sums.shift(); }
  if (G.sums.length < 2) G.sums.push(SUM_NAMES.find(x => !G.sums.includes(x)));
  store.set('sums', G.sums); drawSumPick();
});
drawSumPick();
const randSums = () => { const a = SUM_NAMES.slice().sort(() => Math.random() - 0.5); return Math.random() < 0.7 ? ['flash', a.find(x => x !== 'flash')] : a.slice(0, 2); };
seg('#quality', store.get('q', 1), v => { R.setQuality(v); store.set('q', v); });
seg('#fog', store.get('fog', 1), v => { R.fogOn = !!v; store.set('fog', v); });
seg('#sound', store.get('snd', 1), v => { setSfx(!!v); store.set('snd', v); });
let vibOn = true;
seg('#vib', store.get('vib', 1), v => { vibOn = !!v; store.set('vib', v); });
function buzz(ms) { if (vibOn && navigator.vibrate) try { navigator.vibrate(ms); } catch { } }

// ================================================================ game setup
function startDemo() {
  G.mode = 'menu'; G.sim = new Sim(Math.random() < 0.5 ? ['em', 'anh'] : ['anh', 'em'], [randSums(), randSums()]); G.myTeam = 0; G.over = false;
  G.bots = [new Bot(G.sim, G.sim.heroes[0], 1), new Bot(G.sim, G.sim.heroes[1], 1)];
  R.reset(); R.names = ['Xanh', 'Đỏ'];
}
function startGame(mode, picks, sums) {
  initAudio();
  G.mode = mode; G.over = false; G.paused = false; G.snaps = []; G.evq = []; G.netEv = [];
  R.reset();
  if (mode === 'guest') { G.myTeam = 1; G.sim = null; G.bots = []; R.names = ['Chủ phòng', 'Bạn']; }
  else {
    G.picks = picks || [G.pick, Math.random() < 0.5 ? 'em' : 'anh'];
    G.sumsAll = sums || [G.sums, randSums()];
    G.sim = new Sim(G.picks, G.sumsAll); G.myTeam = 0;
    G.bots = mode === 'ai' ? [new Bot(G.sim, G.sim.heroes[1], G.diff)] : [];
    R.names = [null, mode === 'ai' ? ['Máy dễ', 'Máy', 'Máy khó'][G.diff] : 'Đối thủ'];
  }
  showScreen(null);
  $('#hud').classList.remove('hide'); $('#ctl').classList.remove('hide');
  banner('Trận đấu bắt đầu', '#f5e3b0');
}
function toMenu() {
  R.camOverride = null;
  if (net.peer) { try { net.conn && net.conn.close(); net.peer.destroy(); } catch { } net.peer = net.conn = null; }
  $('#hud').classList.add('hide'); $('#ctl').classList.add('hide');
  showScreen('#menu'); startDemo();
}
function showScreen(id) {
  for (const s of ['#menu', '#lobby', '#end']) $(s).classList.toggle('hide', s !== id);
}

$('#play-ai').onclick = () => startGame('ai');
$('#menuBtn').onclick = () => {
  if (G.over) return;
  G.paused = G.mode === 'ai';
  endScreen('Tạm dừng', G.mode === 'ai' ? 'Trận đấu đang dừng' : 'Trận online vẫn đang chạy', 'pause');
};
$('#again').onclick = () => {
  if (G.endKind === 'pause') { G.paused = false; showScreen(null); return; }
  if (G.mode === 'host') { G.sim = new Sim(G.picks, G.sumsAll); G.over = false; R.reset(); showScreen(null); banner('Trận mới', '#f5e3b0'); return; }
  if (G.mode === 'guest') return;
  startGame(G.mode, G.mode === 'ai' ? [G.pick, Math.random() < 0.5 ? 'em' : 'anh'] : null);
};
$('#to-menu').onclick = toMenu;
// privacy policy, shown inside the app (also published as a web page for Google Play)
$('#open-privacy').onclick = e => { e.preventDefault(); $('#privacy-frame').src = 'privacy.html'; $('#privacy').classList.remove('hide'); };
$('#close-privacy').onclick = () => $('#privacy').classList.add('hide');

function endScreen(title, sub, kind, me) {
  G.endKind = kind;
  $('#end-title').textContent = title; $('#end-sub').textContent = sub;
  const showStats = kind !== 'pause' && me;
  $('.stats-end').classList.toggle('hide', !showStats);
  if (me) { $('#e-k').textContent = me.kl; $('#e-d').textContent = me.de; $('#e-cs').textContent = me.cs; }
  $('#again').textContent = kind === 'pause' ? 'Tiếp tục' : 'Đấu lại';
  $('#again').classList.toggle('hide', (kind === 'win' || kind === 'lose') && G.mode === 'guest' || kind === 'disc');
  $('#end-note').textContent = (kind === 'win' || kind === 'lose') && G.mode === 'guest' ? 'Chờ chủ phòng bấm Đấu lại.' : '';
  showScreen('#end');
}

// ================================================================ online (PeerJS, WebRTC)
const net = { peer: null, conn: null, Peer: null };
const PREFIX = 'thangio-solo-v1-';
async function loadPeer() {
  if (!net.Peer) net.Peer = (await import('peerjs')).Peer;
  return net.Peer;
}
function lobby(mode) {
  showScreen('#lobby');
  $('#lobby-host').classList.toggle('hide', mode !== 'host');
  $('#lobby-join').classList.toggle('hide', mode !== 'join');
  $('#lobby-title').textContent = mode === 'host' ? 'Tạo phòng' : 'Vào phòng';
  $('#lobby-err').textContent = ''; $('#lobby-status').textContent = '';
}
function lobbyErr(e) {
  const t = String(e && (e.type || e.message) || e);
  const map = { 'peer-unavailable': 'Không tìm thấy phòng với mã này.', network: 'Mất kết nối tới máy chủ ghép trận.', 'browser-incompatible': 'Trình duyệt không hỗ trợ chơi online.', 'unavailable-id': 'Mã phòng bị trùng, hãy thử lại.' };
  $('#lobby-err').textContent = map[t] || 'Lỗi kết nối: ' + t;
}
function wireConn(conn, role) {
  net.conn = conn;
  conn.on('data', d => (role === 'host' ? hostRecv(d) : guestRecv(d)));
  conn.on('close', () => { if (G.mode === role) { G.over = true; endScreen('Mất kết nối', 'Đối thủ đã rời trận', 'disc'); } });
  conn.on('error', () => { });
}
$('#host').onclick = async () => {
  lobby('host'); $('#lobby-status').textContent = 'Đang tạo phòng...';
  try {
    const Peer = await loadPeer();
    const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const code = Array.from({ length: 6 }, () => A[Math.random() * A.length | 0]).join('');
    const peer = net.peer = new Peer(PREFIX + code);
    peer.on('open', () => { $('#room-code').textContent = code; $('#lobby-status').textContent = 'Đang chờ người chơi thứ hai...'; });
    peer.on('connection', conn => {
      if (net.conn && net.conn.open) { conn.close(); return; }
      conn.on('open', () => {
        $('#lobby-status').textContent = 'Đối thủ đã vào, đang bắt đầu...';
        conn.on('data', function hello(d) {
          if (!d || !d.hello) return;
          conn.off('data', hello);
          wireConn(conn, 'host'); startGame('host', [G.pick, d.hello === 'anh' ? 'anh' : 'em'], [G.sums, Array.isArray(d.sums) ? d.sums.slice(0, 2) : ['flash', 'ignite']]);
        });
      });
    });
    peer.on('error', lobbyErr);
  } catch (e) { lobbyErr(e); }
};
$('#join-open').onclick = () => { lobby('join'); setTimeout(() => $('#code').focus(), 50); };
$('#join').onclick = async () => {
  const code = $('#code').value.trim().toUpperCase();
  if (code.length < 4) { $('#lobby-err').textContent = 'Mã phòng chưa đúng.'; return; }
  $('#lobby-err').textContent = ''; $('#lobby-status').textContent = 'Đang kết nối...';
  try {
    const Peer = await loadPeer();
    const peer = net.peer = new Peer();
    peer.on('open', () => {
      const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      conn.on('open', () => { wireConn(conn, 'guest'); conn.send({ hello: G.pick, sums: G.sums }); startGame('guest'); });
    });
    peer.on('error', lobbyErr);
  } catch (e) { lobbyErr(e); }
};
$('#code').addEventListener('keydown', e => { if (e.key === 'Enter') $('#join').click(); });
$('#lobby-back').onclick = toMenu;

function hostRecv(d) {
  if (!G.sim || !d || d.hello) return;
  if (d.ping) { net.conn.send({ pong: d.ping }); return; }
  const h = G.sim.heroes[1], I = h.input;
  I.mx = +d.mx || 0; I.mz = +d.mz || 0; I.atk = !!d.atk; I.am = [0, 1, 2].includes(d.am) ? d.am : 0;
  if (d.rc) I.rc = true;
  if (d.tx != null) { I.tx = +d.tx; I.tz = +d.tz; }
  if (d.tid) I.tid = d.tid;
  if (Array.isArray(d.c)) for (const c of d.c.slice(0, 4)) if (['q', 'w', 'e', 'r', 'd', 'f'].includes(c.k)) I.casts.push({ k: c.k, dx: +c.dx || 0, dz: +c.dz || 0, auto: !!c.auto });
}
function guestRecv(d) {
  if (d.pong) { G.ping = Math.round(performance.now() - d.pong); return; }
  if (!d.u) return;
  const S = G.snaps;
  if (S.length && d.t < S[S.length - 1].t - 1) { G.snaps = []; R.reset(); G.over = false; showScreen(null); banner('Trận mới', '#f5e3b0'); }
  G.snaps.push(d); if (G.snaps.length > 40) G.snaps.shift();
  if (d.ev && d.ev.length) G.evq.push(...d.ev);
}
function guestView(dt) {
  const S = G.snaps; if (!S.length) return null;
  const latest = S[S.length - 1].t, want = latest - 0.1;
  G.clock += dt;
  if (Math.abs(G.clock - want) > 0.4) G.clock = want; else G.clock += (want - G.clock) * 0.05;
  let a = S[0], b = S[0];
  for (let i = S.length - 1; i >= 0; i--) if (S[i].t <= G.clock) { a = S[i]; b = S[i + 1] || S[i]; break; }
  const k = b.t > a.t ? clamp((G.clock - a.t) / (b.t - a.t), 0, 1) : 0;
  const mix = (la, lb) => {
    const m = new Map(la.map(o => [o.id, o]));
    return lb.map(o => { const p = m.get(o.id); return p ? { ...o, x: lerp(p.x, o.x, k), z: lerp(p.z, o.z, k), ah: lerp(p.ah || 0, o.ah || 0, k), f: angLerp(p.f, o.f, k) } : o; });
  };
  return { ...b, u: mix(a.u, b.u), p: mix(a.p, b.p) };
}

// ================================================================ input
const IN = { keys: {}, joy: { x: 0, y: 0 }, atkTouch: false, atkKey: false, minHeld: false, towHeld: false, rc: false, holds: {}, casts: [], tx: null, tz: null, tid: 0, mouse: null, rmb: false, rmbT: 0 };
function screenToWorldDir(dx, dy) {
  const y = R.yaw, c = Math.cos(y), s = Math.sin(y);
  return { x: dx * c + dy * s, z: -dx * s + dy * c };
}
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  IN.keys[e.key] = true;
  if (G.mode === 'menu' || G.over) return;
  if (k === ' ') { IN.atkKey = true; e.preventDefault(); }
  if ('qwerdf'.includes(k) && k.length === 1 && !e.repeat) queueCast(k, mouseDir());
  if (k === 'z') IN.minHeld = true;
  if (k === 'x') IN.towHeld = true;
  if (k === 'b' && !e.repeat) IN.rc = true;
  if (k === 'escape') $('#menuBtn').click();
});
addEventListener('keyup', e => { IN.keys[e.key] = false; const k = e.key.toLowerCase(); if (k === ' ') IN.atkKey = false; if (k === 'z') IN.minHeld = false; if (k === 'x') IN.towHeld = false; });
addEventListener('blur', () => { IN.keys = {}; IN.atkKey = false; IN.atkTouch = false; IN.minHeld = IN.towHeld = false; IN.holds = {}; });

function myView() { return G.view && G.view.u.find(u => u.k === 'hero' && u.tm === G.myTeam); }
function mouseDir() {
  const me = myView(); if (!IN.mouse || !me) return null;
  const p = R.screenToGround(IN.mouse.x, IN.mouse.y); if (!p) return null;
  const dx = p.x - me.x, dz = p.z - me.z, l = Math.hypot(dx, dz);
  return l > 0.2 ? { x: dx / l, z: dz / l } : null;
}
function queueCast(k, dir) {
  IN.casts.push(dir ? { k, dx: Math.round(dir.x * 1000) / 1000, dz: Math.round(dir.z * 1000) / 1000 } : { k, auto: true });
}
const ctl = $('#ctl');
ctl.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => { IN.mouse = { x: e.clientX, y: e.clientY }; });
function rightClick(x, y) {
  const p = R.screenToGround(x, y); if (!p || !G.view) return;
  let best = null, bd = 1.6;
  for (const u of G.view.u) if (u.tm !== G.myTeam && !u.dd) { const d = Math.hypot(u.x - p.x, u.z - p.z) - (u.k === 'tower' ? 1.2 : 0); if (d < bd) { bd = d; best = u; } }
  if (best) { IN.tid = best.id; IN.tx = null; } else { IN.tx = p.x; IN.tz = p.z; IN.tid = 0; R.fxRing(p.x, p.z, 0.8, 0x7dff9a, 0.3); }
}

// joystick + skill buttons via pointer events
const joyEl = $('#joy'), knob = $('#knob');
let joyId = null, joyBase = null;
const aim = { id: null, k: null, sx: 0, sy: 0, dx: 0, dy: 0, drag: false, el: null, cancel: false };
// drag on the minimap to look around; let go and the camera glides back to your hero
let mmId = null;
function mmPan(e) {
  const r = els.mm.getBoundingClientRect();
  let kx = (e.clientX - r.left) / r.width, kz = (e.clientY - r.top) / r.height;
  kx = (kx * 472 - 8) / 456; kz = (kz * 144 - 8) / 128;
  if (G.myTeam === 1) { kx = 1 - kx; kz = 1 - kz; }
  R.camOverride = { x: clamp(kx * 132 - 66, -60, 60), z: clamp(kz * 24 - 12, -8, 8) };
}
ctl.addEventListener('pointerdown', e => {
  initAudio();
  {
    const r = els.mm.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom && G.mode !== 'menu') {
      e.preventDefault(); mmId = e.pointerId; mmPan(e); return;
    }
  }
  const sk = e.target.closest('.sk');
  if (sk) {
    e.preventDefault();
    sk.setPointerCapture?.(e.pointerId);
    sk.classList.add('press'); buzz(12); sfx('tap');
    const hk = sk.dataset.k;
    if (hk === 'atk' || hk === 'min' || hk === 'tow') { IN.holds[e.pointerId] = { k: hk, el: sk }; return; }
    if (hk === 'rc') { IN.rc = true; IN.holds[e.pointerId] = { k: hk, el: sk }; return; }
    const r = sk.getBoundingClientRect();
    Object.assign(aim, { id: e.pointerId, k: sk.dataset.k, sx: r.left + r.width / 2, sy: r.top + r.height / 2, dx: 0, dy: 0, drag: false, el: sk, cancel: false });
    return;
  }
  if (e.target.closest('button')) return;
  if (e.pointerType === 'mouse') {
    if (e.button === 2) { IN.rmb = true; rightClick(e.clientX, e.clientY); }
    else if (e.button === 0) IN.atkMouse = true;
    return;
  }
  if (joyId === null && e.clientX < innerWidth * 0.5) {
    joyId = e.pointerId; joyBase = { x: e.clientX, y: e.clientY };
    const jh = joyEl.offsetWidth / 2; joyEl.style.left = (e.clientX - jh) + 'px'; joyEl.style.top = (e.clientY - jh) + 'px'; joyEl.style.bottom = 'auto';
  }
});
addEventListener('pointermove', e => {
  if (e.pointerId === mmId) { mmPan(e); return; }
  if (e.pointerId === joyId) {
    let dx = e.clientX - joyBase.x, dy = e.clientY - joyBase.y; const l = Math.hypot(dx, dy), m = joyEl.offsetWidth * 0.4;
    if (l > m) { joyBase.x += dx - dx / l * m; joyBase.y += dy - dy / l * m; const jh = joyEl.offsetWidth / 2; joyEl.style.left = (joyBase.x - jh) + 'px'; joyEl.style.top = (joyBase.y - jh) + 'px'; dx = dx / l * m; dy = dy / l * m; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    IN.joy = l > 8 ? { x: dx / m, y: dy / m } : { x: 0, y: 0 };
  } else if (e.pointerId === aim.id) {
    aim.dx = e.clientX - aim.sx; aim.dy = e.clientY - aim.sy;
    const sumAim = aim.k === 'd' || aim.k === 'f' ? SUMS[curSums.split(',')['df'.indexOf(aim.k)]]?.aim : true;
    if (Math.hypot(aim.dx, aim.dy) > 18 && aim.k !== KIT[curKit].noAim && sumAim) { aim.drag = true; $('#cancel').classList.remove('hide'); }
    const cr = $('#cancel').getBoundingClientRect();
    aim.cancel = aim.drag && e.clientX > cr.left - 10 && e.clientX < cr.right + 10 && e.clientY > cr.top - 10 && e.clientY < cr.bottom + 10;
    $('#cancel').classList.toggle('hot', aim.cancel);
  }
  if (IN.rmb && performance.now() - IN.rmbT > 120) { IN.rmbT = performance.now(); rightClick(e.clientX, e.clientY); }
});
function endPointer(e) {
  if (e.pointerId === mmId) { mmId = null; R.camOverride = null; return; }
  if (e.pointerId === joyId) {
    joyId = null; IN.joy = { x: 0, y: 0 }; knob.style.transform = '';
    joyEl.style.left = ''; joyEl.style.top = ''; joyEl.style.bottom = '';
  }
  const hold = IN.holds[e.pointerId];
  if (hold) { hold.el.classList.remove('press'); delete IN.holds[e.pointerId]; }
  if (e.pointerId === aim.id) {
    aim.el.classList.remove('press');
    if (!aim.cancel && G.mode !== 'menu') {
      if (aim.drag) { const w = screenToWorldDir(aim.dx, aim.dy), l = Math.hypot(w.x, w.z); queueCast(aim.k, { x: w.x / l, z: w.z / l }); }
      else queueCast(aim.k, e.pointerType === 'mouse' ? mouseDir() : null);
    }
    aim.id = null; aim.drag = false; $('#cancel').classList.add('hide'); $('#cancel').classList.remove('hot'); R.showAim(false);
  }
  if (e.pointerType === 'mouse') { if (e.button === 2) IN.rmb = false; if (e.button === 0) IN.atkMouse = false; }
}
addEventListener('pointerup', endPointer);
addEventListener('pointercancel', endPointer);

function gatherInput() {
  let sx = IN.joy.x, sy = IN.joy.y;
  if (IN.keys.ArrowLeft) sx -= 1; if (IN.keys.ArrowRight) sx += 1;
  if (IN.keys.ArrowUp) sy -= 1; if (IN.keys.ArrowDown) sy += 1;
  const l = Math.hypot(sx, sy); if (l > 1) { sx /= l; sy /= l; }
  const w = screenToWorldDir(sx, sy);
  const hs = Object.values(IN.holds);
  const minH = IN.minHeld || hs.some(h => h.k === 'min'), towH = IN.towHeld || hs.some(h => h.k === 'tow');
  const atkH = IN.atkKey || !!IN.atkMouse || hs.some(h => h.k === 'atk');
  const out = { mx: Math.round(w.x * 100) / 100, mz: Math.round(w.z * 100) / 100, atk: atkH || minH || towH, am: minH ? 1 : towH ? 2 : 0, c: IN.casts.splice(0) };
  if (IN.rc) { out.rc = 1; IN.rc = false; }
  els.min.classList.toggle('active', minH); els.tow.classList.toggle('active', towH);
  if (IN.tx != null) { out.tx = Math.round(IN.tx * 100) / 100; out.tz = Math.round(IN.tz * 100) / 100; IN.tx = null; }
  if (IN.tid) { out.tid = IN.tid; IN.tid = 0; }
  return out;
}
function applyInput(h, d) {
  const I = h.input;
  I.mx = d.mx; I.mz = d.mz; I.atk = d.atk; I.am = d.am || 0;
  if (d.rc) I.rc = true;
  if (d.tx != null) { I.tx = d.tx; I.tz = d.tz; }
  if (d.tid) I.tid = d.tid;
  for (const c of d.c) I.casts.push(c);
}

// ================================================================ HUD
const els = {
  kb: $('#kb'), kr: $('#kr'), clock: $('#clock'), lv: $('#s-lv'), cs: $('#s-cs'), kd: $('#s-kd'), xp: $('#xpbar'),
  dead: $('#dead'), deadT: $('#dead-t'), ping: $('#ping'), rotate: $('#rotate'),
  sk: ['q', 'w', 'e', 'r', 'd', 'f'].map(k => { const el = $('#b-' + k); return { el, cd: el.querySelector('.cd'), t: el.querySelector('.cdt') }; }),
  pips: [...document.querySelectorAll('#b-q .pip i')],
  min: $('#b-min'), tow: $('#b-tow'), rcEl: $('#recall'), rcBar: $('#recall-bar'), mm: $('#mm'),
};
document.querySelectorAll('.sk .cd').forEach(cd => { const r = document.createElement('div'); r.className = 'ring'; cd.after(r); });
const mmCtx = els.mm.getContext('2d');
function minimap(v, me) {
  const c = mmCtx, W = 472, H = 144, flip = G.myTeam === 1;
  c.clearRect(0, 0, W, H);
  const X = x => { const k = (x + 66) / 132; return (flip ? 1 - k : k) * (W - 16) + 8; };
  const Z = z => { const k = (z + 12) / 24; return (flip ? 1 - k : k) * (H - 16) + 8; };
  c.fillStyle = '#1c2c4c'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#7d8aa6'; c.fillRect(X(-61) < X(61) ? X(-61) : X(61), Z(-9.6) < Z(9.6) ? Z(-9.6) : Z(9.6), Math.abs(X(61) - X(-61)), Math.abs(Z(9.6) - Z(-9.6)));
  for (const tm of [0, 1]) { const bx = (tm ? 1 : -1) * 60; c.fillStyle = tm === G.myTeam ? 'rgba(61,155,255,.55)' : 'rgba(239,68,68,.55)'; c.beginPath(); c.arc(X(bx), Z(0), 22, 0, Math.PI * 2); c.fill(); }
  // fog of war on the minimap: same canvas as the 3D fog, flipped for the red side
  if (R.fogOn) {
    c.save(); c.globalAlpha = 0.95;
    if (flip) { c.translate(W, H); c.scale(-1, -1); }
    c.drawImage(R.fogCanvas, 8, 8, W - 16, H - 16);
    c.restore();
  }
  // bushes
  c.fillStyle = 'rgba(46,140,90,.85)';
  for (const b of BUSHES) { const x0 = X(b.x - b.w / 2), x1 = X(b.x + b.w / 2), z0 = Z(b.z - b.d / 2), z1 = Z(b.z + b.d / 2); c.fillRect(Math.min(x0, x1), Math.min(z0, z1), Math.abs(x1 - x0), Math.abs(z1 - z0)); }
  const col = u => (u.tm === G.myTeam ? '#4aa3ff' : '#ff5a5a');
  for (const u of v.u) {
    if (u.dd || !R.seen.has(u.id)) continue;
    const x = X(u.x), y = Z(u.z);
    if (u.k === 'tower') { c.fillStyle = col(u); c.fillRect(x - 8, y - 8, 16, 16); c.strokeStyle = '#f5e3b0'; c.lineWidth = 2; c.strokeRect(x - 8, y - 8, 16, 16); }
    else if (u.k === 'hero') { c.fillStyle = col(u); c.beginPath(); c.arc(x, y, 11, 0, Math.PI * 2); c.fill(); c.lineWidth = 3; c.strokeStyle = u === me ? '#7dff9a' : '#fff'; c.stroke(); }
    else { c.fillStyle = col(u); c.beginPath(); c.arc(x, y, 4, 0, Math.PI * 2); c.fill(); }
  }
  // camera view box
  { const cx = X(R.camTarget.x), cy = Z(R.camTarget.z); c.strokeStyle = R.camOverride ? '#ffd75a' : 'rgba(255,255,255,.7)'; c.lineWidth = R.camOverride ? 3 : 2; c.strokeRect(cx - 50, cy - 36, 100, 72); }
}
const last = {};
function setText(el, v) { if (last[el.id + 'T'] !== v) { el.textContent = v; last[el.id + 'T'] = v; } }
function hud(v) {
  const me = v.u.find(u => u.k === 'hero' && u.tm === G.myTeam);
  setText(els.kb, String(v.sc[0])); setText(els.kr, String(v.sc[1]));
  const t = Math.floor(v.t); setText(els.clock, `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
  if (!me) return;
  setKit(me.ch || 'em'); if (me.sm) setSums(me.sm);
  setText(els.lv, String(me.lv)); setText(els.cs, String(me.cs)); setText(els.kd, `${me.kl}/${me.de}`);
  els.xp.style.width = (me.lv >= 13 ? 100 : me.xp / me.xn * 100) + '%';
  els.dead.classList.toggle('hide', !me.dd);
  if (me.dd) setText(els.deadT, String(Math.ceil(me.rs)));
  els.sk.forEach((s, i) => {
    const cd = me.cd[i], lock = i === 3 && me.lv < C.R.lvl;
    s.el.style.setProperty('--p', cd > 0 ? Math.min(1, cd / MAXCD[i]).toFixed(3) : 0);
    setText(s.t, cd > 0.05 && MAXCD[i] > 1 ? (cd < 1 ? cd.toFixed(1) : String(Math.ceil(cd))) : '');
    s.el.classList.toggle('soon', cd > 0 && cd < 1);
    s.el.classList.toggle('lock', lock || !!me.dd);
    s.el.classList.toggle('oncd', cd > 0.05 && MAXCD[i] > 1);
    s.el.classList.toggle('ready', i === 3 ? !!me.cr && (me.ch !== 'anh') : i === 0 ? me.qs >= 2 && cd <= 0 : i === 2 ? me.sp > 0 : false);
  });
  els.pips.forEach((p, i) => p.classList.toggle('on', me.qs > i));
  setText(els.ping, G.mode === 'guest' && G.ping != null ? `${G.ping} ms` : '');
  els.rotate.classList.toggle('hide', !(innerHeight > innerWidth && matchMedia('(pointer:coarse)').matches));
  // aim indicator while dragging a skill
  if (aim.id != null && aim.drag && !me.dd) {
    const w = screenToWorldDir(aim.dx, aim.dy), a = Math.atan2(w.z, w.x);
    const anh = me.ch === 'anh', A = C.A;
    const isSum = aim.k === 'd' || aim.k === 'f';
    const len = isSum ? C.SUM.flash.dist : anh ? (aim.k === 'q' ? (me.qs >= 2 ? A.Q.dash : A.Q.len) : aim.k === 'w' ? A.W.range : aim.k === 'e' ? A.E.dash : A.R.dist)
      : aim.k === 'q' ? (me.qs >= 2 ? C.T.range : C.Q.len) : aim.k === 'w' ? 3 : aim.k === 'e' ? C.E.range : C.R.range;
    const wide = isSum ? 1 : anh ? (aim.k === 'w' ? 5 : aim.k === 'r' ? 3 : aim.k === 'q' && me.qs >= 2 ? 2.6 : 1.2) : aim.k === 'w' ? 2.5 : aim.k === 'q' && me.qs >= 2 ? 2.4 : 1.2;
    R.showAim(!aim.cancel, me.x, me.z, a, len, wide);
  } else if (aim.id != null && !me.dd) {
    const anh = me.ch === 'anh', A = C.A, k = aim.k;
    const sn = k === 'd' || k === 'f' ? curSums.split(',')['df'.indexOf(k)] : null;
    const len = sn ? (sn === 'flash' ? C.SUM.flash.dist : sn === 'ignite' || sn === 'exhaust' ? C.SUM[sn].range : 0) : anh ? (k === 'q' ? (me.qs >= 2 ? A.Q.dash : A.Q.len) : k === 'w' ? A.W.range : k === 'r' ? A.R.dist : me.sp > 0 ? 0 : A.E.dash)
      : k === 'q' ? (me.qs >= 2 ? C.T.range : C.Q.len) : k === 'w' ? 3 : k === 'e' ? C.E.range : C.R.range;
    if (len) R.showAim(true, me.x, me.z, 0, len, 0.001); else R.showAim(false);
  } else R.showAim(false);
  // cooldown-ready flash + ping
  me.cd.forEach((cd, i) => {
    const was = G.prevCd[i]; G.prevCd[i] = cd;
    if (was > 0.15 && cd <= 0 && MAXCD[i] > 2) { const el = els.sk[i].el; el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); if (i === 3) sfx('cdReady'); }
  });
  // low health: pulsing red edge + heartbeat
  const hpF = me.dd ? 1 : me.hp / me.mh;
  G.hurt = Math.max(0, (G.hurt || 0) - 0.04);
  const low = hpF < 0.3 ? 0.35 + Math.sin(performance.now() / 160) * 0.2 : 0;
  vig.style.opacity = Math.min(1, Math.max(low, G.hurt)).toFixed(2);
  if (hpF < 0.3 && performance.now() - (G.heartT || 0) > 1100) { G.heartT = performance.now(); sfx('heart'); }
  setListener(me);
  els.rcEl.classList.toggle('hide', !(me.rc > 0));
  if (me.rc > 0) els.rcBar.style.width = (100 - me.rc / C.RECALL * 100) + '%';
  minimap(v, me);
}
let bannerT = 0;
function banner(txt, col) {
  const b = $('#banner'); b.textContent = txt; b.style.color = col; b.classList.add('on');
  clearTimeout(bannerT); bannerT = setTimeout(() => b.classList.remove('on'), 1800);
}
const vig = $('#vig');
G.prevCd = [0, 0, 0, 0];
function eventBanners(evs, me) {
  if (G.mode === 'menu') return;
  const myId = me && me.id;
  for (const e of evs) {
    // game feel: vibration, red flash, hit-stop
    if (e.k === 'hit' && e.id === myId) { G.hurt = Math.min(0.8, (G.hurt || 0) + (e.a > 120 ? 0.55 : 0.3)); buzz(e.a > 120 ? 45 : 18); }
    if (e.k === 'hit' && e.s === G.myTeam && e.id !== myId) {
      const tgt = G.view && G.view.u.find(u => u.id === e.id);
      if (tgt && tgt.k === 'hero') { buzz(e.c ? 30 : 10); if ((e.c || e.a > 220) && G.mode === 'ai') G.hitstop = 0.07; }
    }
    if (e.k === 'air' && e.id === myId) buzz(60);
    if (e.k === 'ult' || e.k === 'aR2') { if (e.id === myId) buzz(80); }
    if (e.k === 'kill' && e.fb) { banner(e.tm === G.myTeam ? 'Đổ máu đầu tiên!' : 'Đối thủ đổ máu đầu tiên', e.tm === G.myTeam ? '#ffcf5a' : '#ff8a8a'); sfx('fb'); continue; }
    if (e.k === 'kill') banner(e.tm === G.myTeam ? (e.ks >= 2 ? 'Hạ gục liên tiếp!' : 'Hạ gục!') : 'Bạn đã bị hạ', e.tm === G.myTeam ? '#f5e3b0' : '#ff8a8a');
    if (e.k === 'tower') banner(e.tm === G.myTeam ? 'Trụ của bạn đã sụp' : 'Phá trụ!', '#f5e3b0');
  }
}

// ================================================================ loop
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  let evs = [];
  if (G.mode === 'guest') {
    const inp = gatherInput();
    G.inT -= dt;
    if (net.conn && net.conn.open && (G.inT <= 0 || inp.c.length || inp.rc || inp.tx != null || inp.tid)) {
      G.inT = 1 / 30; net.conn.send(inp);
      if (!G.pingT || now - G.pingT > 2000) { G.pingT = now; net.conn.send({ ping: now }); }
    }
    G.view = guestView(dt) || G.view;
    evs = G.evq.splice(0);
  } else if (G.sim) {
    const s = G.sim;
    if (G.mode !== 'menu' && !G.paused) applyInput(s.heroes[G.myTeam], gatherInput()); else gatherInput();
    if (!G.paused) {
      for (const b of G.bots) b.update(dt);
      let t = dt;
      if (G.hitstop > 0) { G.hitstop -= dt; t = dt * 0.12; }
      while (t > 1e-6) { const st = Math.min(t, 1 / 60); s.step(st); t -= st; }
    }
    evs = s.ev; s.ev = [];
    if (G.mode === 'menu' && s.winner >= 0) startDemo();
    G.view = s.serialize(null);
    if (G.mode === 'host' && net.conn && net.conn.open) {
      G.netEv.push(...evs); G.sendT -= dt;
      if (G.sendT <= 0) { G.sendT = 0.05; G.view.ev = G.netEv; net.conn.send(G.view); G.netEv = []; }
    }
  }
  if (!G.view) { R.r.render(R.scene, R.cam); return; }
  const me = G.view.u.find(u => u.k === 'hero' && u.tm === G.myTeam);
  R.onEvents(evs, G.view);
  eventBanners(evs, me);
  R.draw(G.view, dt, me ? me.id : 0, G.myTeam);
  if (G.mode !== 'menu') {
    hud(G.view);
    if (G.view.w >= 0 && !G.over) {
      G.over = true;
      const win = G.view.w === G.myTeam;
      setTimeout(() => sfx(win ? 'win' : 'dead'), 600);
      setTimeout(() => endScreen(win ? 'Chiến thắng' : 'Thất bại', win ? 'Gió đứng về phía bạn' : 'Hãy luyện thêm rồi quay lại', win ? 'win' : 'lose', me), 1200);
    }
  }
}
// ---------------------------------------------------------------- button layout
// Proportions measured from a mobile MOBA layout: big attack button bottom-right,
// skills on an arc to its left, ultimate on top, summoners and recall further left.
// Offsets are in units of the attack button radius (x right, y up).
const LAYOUT = {
  atk: [0, 0, 1], q: [-2.8, -0.57, 0.63], w: [-2.29, 0.71, 0.63], e: [-1.29, 2.0, 0.63], r: [0.14, 2.71, 0.66],
  min: [-1.34, -1.31, 0.42], tow: [1.0, 1.37, 0.42], d: [-4.05, -0.86, 0.5], f: [-5.2, -0.86, 0.5], rc: [-6.35, -0.86, 0.5],
  cancel: [-1.7, 4.1, 0.55],
};
function layoutButtons() {
  const W = innerWidth, H = innerHeight;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;padding-right:env(safe-area-inset-right,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
  document.body.appendChild(probe);
  const ps = getComputedStyle(probe), sr = parseFloat(ps.paddingRight) || 0, sb = parseFloat(ps.paddingBottom) || 0; probe.remove();
  const r = Math.max(34, Math.min(70, H * 0.105, W * 0.062));
  const cx = W - sr - r * 2.2, cy = sb + r * 1.9;
  for (const [k, [dx, dy, sz]] of Object.entries(LAYOUT)) {
    const el = k === 'cancel' ? $('#cancel') : $('#b-' + k); if (!el) continue;
    const d = Math.round(r * 2 * sz);
    el.style.width = el.style.height = d + 'px'; el.style.setProperty('--s', d + 'px');
    el.style.left = Math.round(cx + dx * r) + 'px'; el.style.bottom = Math.round(cy + dy * r) + 'px';
    el.style.right = el.style.top = 'auto';
  }
  document.documentElement.style.setProperty('--joy', Math.round(r * 3) + 'px');
}
addEventListener('resize', layoutButtons);
layoutButtons();

window.__game = G; window.__R = R; window.__Bot = Bot;
startDemo();
requestAnimationFrame(frame);

// Android back button / app lifecycle (Capacitor), ignored on the web
if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
  document.addEventListener('backbutton', () => { if (G.mode !== 'menu') $('#menuBtn').click(); });
}
document.addEventListener('visibilitychange', () => { if (document.hidden && G.mode === 'ai' && !G.over) $('#menuBtn').click(); });
