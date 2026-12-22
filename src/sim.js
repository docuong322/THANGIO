// Game simulation. Pure data, no rendering. The host (or offline game) runs this;
// online guests only receive serialized snapshots of it.

export const C = {
  LX: 61, LZ: 9, TOWER_X: 34, FOUNT_X: 56, SPAWN_X: 50, WAVE: 22, WIN_KILLS: 3,
  H: { hp: 1050, hpL: 85, ad: 62, adL: 4.5, as: 0.85, asL: 0.03, range: 2.2, speed: 4.7, r: 0.6, crit: 0.3, critM: 1.6 },
  Q: { cd: 2.8, len: 4.8, w: 0.9, base: 30, ratio: 1.0 },
  T: { speed: 14, range: 11, w: 1.1, air: 1.0 },
  W: { cd: 18, dur: 4, half: 2.8, dist: 2.0 },
  E: { cd: 0.45, range: 4.6, dist: 4.6, speed: 17, mark: 7, base: 55, ratio: 0.25 },
  RECALL: 4,
  // fog of war: vision radius of each kind of allied unit (and around each base)
  VIS: { hero: 10, minion: 6.5, tower: 9, base: 14 },
  // summoner spells (two per player, chosen before the match)
  SUM: {
    flash: { cd: 45, dist: 4.5 },
    ignite: { cd: 40, range: 6.5, dur: 5 },
    heal: { cd: 40 },
    barrier: { cd: 40 },
    exhaust: { cd: 40, range: 6.5, dur: 2.5 },
    ghost: { cd: 35, dur: 5 },
  },
  // Anh Trai (older brother): dual swords
  A: {
    Q: { cd: 3.2, len: 4.6, w: 0.9, dash: 5, sp: 20, air: 1.0 },
    W: { cd: 12, range: 4.2, ang: 0.85 },
    E: { cd: 18, dur: 5, spd: 1.3, store: 0.3, dash: 3, dsp: 16 },
    R: { cd: 40, dist: 9, sp: 32, wind: 0.4, w: 1.5, air: 1.0 },
  },
  R: { cd: 35, range: 13, base: 180, ratio: 1.4, hold: 0.9, lvl: 1 }, // all skills unlocked from the start
  M: {
    melee: { hp: 430, ad: 20, as: 0.8, range: 1.2, speed: 3.5, r: 0.45, xp: 60 },
    caster: { hp: 290, ad: 26, as: 0.7, range: 6, speed: 3.5, r: 0.4, xp: 45 },
  },
  TW: { hp: 2600, range: 8, r: 1.4, as: 1.0, heroDmg: 130, minFrac: 0.42 },
};
export const xpNeed = l => 140 + 70 * l;
export const MAX_LVL = 13;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function segDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az, wx = px - ax, wz = pz - az;
  const c = clamp((wx * vx + wz * vz) / (vx * vx + vz * vz || 1), 0, 1);
  return Math.hypot(px - ax - vx * c, pz - az - vz * c);
}
const r2 = v => Math.round(v * 100) / 100;

// Bushes on both edges of the bridge, point-symmetric so neither side is favoured.
// Units inside are hidden from enemies unless an enemy is in the same bush or they just attacked.
export const BUSHES = [
  { x: -24, z: -6.6, w: 5.5, d: 3.4 }, { x: 24, z: 6.6, w: 5.5, d: 3.4 },
  { x: -9, z: 6.6, w: 5, d: 3.4 }, { x: 9, z: -6.6, w: 5, d: 3.4 },
  { x: -2.5, z: -6.6, w: 4, d: 3.4 }, { x: 2.5, z: 6.6, w: 4, d: 3.4 },
];
export function inBush(x, z) {
  for (let i = 0; i < BUSHES.length; i++) { const b = BUSHES[i]; if (Math.abs(x - b.x) <= b.w / 2 && Math.abs(z - b.z) <= b.d / 2) return i; }
  return -1;
}

export const SUM_NAMES = ['flash', 'ignite', 'heal', 'barrier', 'exhaust', 'ghost'];
function validSums(a) {
  const out = (Array.isArray(a) ? a : []).filter(n => SUM_NAMES.includes(n)).slice(0, 2);
  for (const d of ['flash', 'ignite', 'heal']) if (out.length < 2 && !out.includes(d)) out.push(d);
  return out;
}

export class Sim {
  constructor(picks = ['em', 'em'], sums = [['flash', 'ignite'], ['flash', 'ignite']]) {
    this.picks = picks;
    this.t = 0; this.units = []; this.map = new Map(); this.projs = []; this.walls = [];
    this.ev = []; this.nid = 1; this.score = [0, 0]; this.winner = -1; this.waveT = 2.5;
    this.relics = [{ x: -15, z: 6, cd: 0 }, { x: 15, z: -6, cd: 0 }];
    for (const tm of [0, 1])
      this.add({ kind: 'tower', team: tm, x: (tm ? 1 : -1) * C.TOWER_X, z: 0, hp: C.TW.hp, maxHp: C.TW.hp, r: C.TW.r, stack: 0, tgt: 0 });
    this.heroes = [0, 1].map(tm => this.add(this.newHero(tm, picks[tm] === 'anh' ? 'anh' : 'em', validSums(sums[tm]))));
  }
  add(u) {
    u.id = this.nid++; if (u.facing == null) u.facing = u.team ? Math.PI : 0;
    u.ah = 0; u.airT = 0; u.airMax = 1; u.aggroT = 0; u.atkCd = 0; u.ultT = 0;
    this.units.push(u); this.map.set(u.id, u); return u;
  }
  newHero(tm, champ, sums) {
    return {
      kind: 'hero', champ, team: tm, spirit: null, windup: null, alt: false, x: (tm ? 1 : -1) * C.FOUNT_X, z: 0, hp: C.H.hp, maxHp: C.H.hp, r: C.H.r,
      lvl: 1, xp: 0, cd: { q: 0, w: 0, e: 0, r: 0, d: 0, f: 0 }, sums, burnT: 0, burnDps: 0, burnSrc: 0, burnTick: 0, exhT: 0, slowT: 0, hasteT: 0, hasteMul: 1, qStack: 0, qStackT: 0, dash: null, marks: {},
      eStack: 0, eStackT: 0, flow: 0, shield: 0, shieldT: 0, dead: false, respT: 0, kills: 0, deaths: 0, cs: 0,
      lock: 0, moveTo: null, tgt: 0, moving: false, recallT: 0,
      input: { mx: 0, mz: 0, atk: false, am: 0, rc: false, casts: [], tx: null, tz: null, tid: 0 },
    };
  }
  get(id) { return this.map.get(id); }
  alive(u) { return !!u && !u.dead && !u.remove && u.hp > 0; }
  adOf(h) { return C.H.ad + C.H.adL * (h.lvl - 1); }
  // asMul / spdMul / dmgMul: per-hero handicaps (used to tune bot difficulty), 1 for players
  asOf(h) { return (C.H.as + C.H.asL * (h.lvl - 1)) * (h.asMul || 1); }
  enemyHero(h) { return this.heroes[1 - h.team]; }

  // can `team` currently see unit u? (own units, towers and anything inside allied vision)
  visibleTo(team, u) {
    if (!u || u.team === team || u.kind === 'tower') return true;
    const b = inBush(u.x, u.z);
    if (b >= 0 && !(u.revealT > 0)) {
      for (const a of this.units)
        if (a.team === team && !a.dead && !a.remove && a.kind !== 'tower' && (inBush(a.x, a.z) === b || Math.hypot(a.x - u.x, a.z - u.z) < 1.6)) return true;
      return false;
    }
    const V = C.VIS;
    if (Math.abs(u.x - (team ? 1 : -1) * C.FOUNT_X) < V.base) return true;
    for (const a of this.units) {
      if (a.team !== team || a.dead || a.remove) continue;
      const r = a.kind === 'hero' ? V.hero : a.kind === 'tower' ? V.tower : V.minion;
      if (Math.hypot(a.x - u.x, a.z - u.z) < r + (u.r || 0)) return true;
    }
    return false;
  }
  spd(h) { return C.H.speed * (h.spdMul || 1) * (h.spirit ? C.A.E.spd : 1) * (h.hasteT > 0 ? h.hasteMul : 1) * (h.slowT > 0 ? 0.7 : 1); }
  healMul(h) { return h.burnT > 0 ? 0.5 : 1; }
  canR(h) {
    if (h.dead || h.lvl < C.R.lvl || h.cd.r > 0) return false;
    if (h.champ === 'anh') return true;
    const e = this.enemyHero(h);
    return this.alive(e) && e.airT > 0 && dist(h, e) <= C.R.range;
  }

  // ---------------------------------------------------------------- step
  step(dt) {
    if (this.winner >= 0) return;
    this.t += dt;
    this.waveT -= dt;
    if (this.waveT <= 0) { this.waveT = C.WAVE; this.spawnWave(); }

    for (const r of this.relics) {
      if (r.cd > 0) { r.cd -= dt; continue; }
      for (const h of this.heroes)
        if (!h.dead && dist(h, r) < 1.5) {
          h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.2 * this.healMul(h)); r.cd = 30;
          this.ev.push({ k: 'relic', x: r.x, z: r.z }); break;
        }
    }

    for (const u of this.units) {
      if (u.aggroT > 0) u.aggroT -= dt;
      if (u.revealT > 0) u.revealT -= dt;
      if (u.airT > 0) {
        u.airT = Math.max(0, u.airT - dt);
        u.ah = 2.2 * Math.sin(Math.PI * (1 - u.airT / u.airMax));
      } else u.ah = 0;
      if (u.ultT > 0) { u.ultT = Math.max(0, u.ultT - dt); u.ah = Math.max(u.ah, 1.9 * Math.sin(Math.PI * u.ultT / C.R.hold)); }
    }
    for (const u of this.units) {
      if (u.remove) continue;
      if (u.kind === 'hero') this.heroStep(u, dt);
      else if (u.kind === 'tower') { if (!u.dead) this.towerStep(u, dt); }
      else this.minionStep(u, dt);
    }
    this.projStep(dt);
    for (let i = this.walls.length - 1; i >= 0; i--) if ((this.walls[i].life -= dt) <= 0) this.walls.splice(i, 1);
    this.separate(dt);
    if (this.units.some(u => u.remove)) {
      this.units = this.units.filter(u => { if (u.remove) this.map.delete(u.id); return !u.remove; });
    }
  }

  spawnWave() {
    if (this.units.length > 60) return;
    for (const tm of [0, 1]) {
      const s = tm ? 1 : -1;
      for (let i = 0; i < 3; i++) this.addMinion('melee', tm, s * C.SPAWN_X, (i - 1) * 1.4);
      for (let i = 0; i < 2; i++) this.addMinion('caster', tm, s * (C.SPAWN_X + 2.2), (i - 0.5) * 1.6);
    }
  }
  addMinion(kind, team, x, z) {
    const s = C.M[kind];
    this.add({ kind, team, x, z, lz: z, hp: s.hp, maxHp: s.hp, r: s.r, tgt: 0, scan: 0 });
  }

  clampPos(u) {
    u.z = clamp(u.z, -C.LZ, C.LZ); u.x = clamp(u.x, -C.LX, C.LX);
    for (const t of this.units) {
      if (t.kind !== 'tower' || t.dead) continue;
      const dx = u.x - t.x, m = t.r + u.r;
      let dz = u.z - t.z;
      if (Math.abs(dx) >= m || Math.abs(dz) >= m) continue;
      // slide around the tower instead of getting stuck head-on
      if (Math.abs(dz) < 0.35) dz = (dz >= 0 ? 1 : -1) * 0.35;
      const d = Math.hypot(dx, dz);
      if (d < m) { u.x = t.x + dx / d * m; u.z = t.z + dz / d * m; }
    }
  }

  // ---------------------------------------------------------------- hero
  heroStep(h, dt) {
    const inp = h.input;
    if (h.dead) {
      inp.casts.length = 0; h.respT -= dt;
      if (h.respT <= 0) this.respawn(h);
      return;
    }
    for (const k in h.cd) if (h.cd[k] > 0) h.cd[k] -= dt;
    if (h.exhT > 0) h.exhT -= dt;
    if (h.slowT > 0) h.slowT -= dt;
    if (h.hasteT > 0) h.hasteT -= dt;
    if (h.burnT > 0) {
      h.burnT -= dt; h.burnTick += dt;
      if (h.burnTick >= 0.5) { h.burnTick -= 0.5; this.damage(this.get(h.burnSrc) || null, h, h.burnDps * 0.5, false, true); if (h.dead) return; }
    }
    if (h.qStackT > 0 && (h.qStackT -= dt) <= 0) h.qStack = 0;
    if (h.eStackT > 0 && (h.eStackT -= dt) <= 0) h.eStack = 0;
    for (const id in h.marks) if ((h.marks[id] -= dt) <= 0) delete h.marks[id];
    if (h.shieldT > 0 && (h.shieldT -= dt) <= 0) h.shield = 0;
    h.atkCd -= dt; if (h.lock > 0) h.lock -= dt;

    const own = (h.team ? 1 : -1) * C.FOUNT_X;
    if (Math.abs(h.x - own) < 6) h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.25 * dt * this.healMul(h));
    if (Math.abs(h.x + own) < 6) { this.damage(null, h, 900 * dt, false); if (h.dead) return; }
    h.moving = false;

    if (h.spirit) {
      h.spirit.t -= dt;
      if (h.spirit.t <= 0) this.endSpirit(h);
    }
    if (h.airT > 0) { h.dash = null; h.windup = null; inp.casts.length = 0; return; }

    if (h.windup) {
      for (const c of inp.casts) this.bufferCast(h, c);
      inp.casts.length = 0;
      h.windup.t -= dt;
      if (h.windup.t <= 0) {
        const w = h.windup; h.windup = null;
        h.dash = { dx: w.dx, dz: w.dz, left: C.A.R.dist, sp: C.A.R.sp, hit: new Set(), wid: C.A.R.w, dmg: w.dmg, air: C.A.R.air, pull: [] };
        this.ev.push({ k: 'aR2', id: h.id, x: r2(h.x), z: r2(h.z), f: r2(h.facing) });
      }
      return;
    }

    if (h.dash) {
      const d = h.dash, s = Math.min(d.left, (d.sp || C.E.speed) * dt);
      h.x += d.dx * s; h.z += d.dz * s; d.left -= s; this.clampPos(h); h.moving = true;
      if (d.hit) for (const u of this.units) {
        if (u.team === h.team || !this.alive(u) || u.kind === 'tower' || d.hit.has(u.id)) continue;
        if (dist(h, u) > d.wid + u.r) continue;
        d.hit.add(u.id); this.damage(h, u, d.dmg, false);
        if (this.alive(u)) { this.knockup(u, d.air); if (d.pull) d.pull.push(u.id); }
      }
      for (const c of inp.casts) {
        if (h.champ === 'em' && c.k === 'q') this.castQ(h, c, true);
        else this.bufferCast(h, c);
      }
      inp.casts.length = 0;
      if (d.left <= 0.001) {
        h.dash = null;
        if (d.eq) this.eqSpin(h);
        if (d.pull) for (const id of d.pull) {
          const u = this.get(id); if (!this.alive(u)) continue;
          u.x = h.x + d.dx * 0.9 + (Math.random() - 0.5) * 0.6; u.z = h.z + d.dz * 0.9 + (Math.random() - 0.5) * 0.6; this.clampPos(u);
        }
      }
      return;
    }

    const casts = inp.casts.splice(0);
    if (h.buf) { if (this.t - h.buf.t < 0.45) casts.unshift(h.buf.c); h.buf = null; }
    for (const c of casts) this.cast(h, c);
    if (h.dash || h.lock > 0 || h.ultT > 0) { this.cancelRecall(h); inp.rc = false; return; }

    let mx = inp.mx || 0, mz = inp.mz || 0;
    const moving = mx !== 0 || mz !== 0;
    if (inp.rc) {
      inp.rc = false;
      if (!moving && !h.recallT) { h.recallT = C.RECALL; h.moveTo = null; h.tgt = 0; this.ev.push({ k: 'rc', id: h.id }); }
    }
    if (h.recallT > 0) {
      if (moving || casts.length || inp.atk || inp.tx != null || inp.tid || h.spirit) this.cancelRecall(h);
      else {
        h.recallT -= dt;
        if (h.recallT <= 0) {
          h.recallT = 0; h.x = (h.team ? 1 : -1) * C.FOUNT_X; h.z = 0; h.flow = 100;
          this.ev.push({ k: 'rcDone', id: h.id, x: h.x, z: 0 });
        }
        return;
      }
    }
    if (moving) { h.moveTo = null; h.tgt = 0; }
    if (inp.tx != null) { h.moveTo = { x: inp.tx, z: inp.tz }; h.tgt = 0; inp.tx = inp.tz = null; }
    if (inp.tid) { h.tgt = inp.tid; h.moveTo = null; inp.tid = 0; }

    let target = null;
    if (h.tgt) { target = this.get(h.tgt); if (!this.alive(target) || target.team === h.team) { h.tgt = 0; target = null; } }
    if (!target && inp.atk) target = this.pickAttack(h, moving ? 0.8 : 7, inp.am || 0);
    if (!target && !moving && !h.moveTo) target = this.pickAttack(h, 0);

    if (target && (inp.atk || h.tgt || !moving)) {
      const d = dist(h, target), rng = C.H.range + h.r + target.r;
      if (d <= rng) {
        h.facing = Math.atan2(target.z - h.z, target.x - h.x);
        if (h.atkCd <= 0) this.heroAttack(h, target);
        return;
      }
      if (!moving) { this.moveToward(h, target.x, target.z, dt, this.spd(h)); return; }
    }
    if (moving) {
      const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
      this.moveDir(h, mx, mz, dt, this.spd(h));
    } else if (h.moveTo) {
      if (Math.hypot(h.moveTo.x - h.x, h.moveTo.z - h.z) < 0.25) h.moveTo = null;
      else this.moveToward(h, h.moveTo.x, h.moveTo.z, dt, this.spd(h));
    }
  }

  moveDir(u, dx, dz, dt, sp) {
    const l = Math.hypot(dx, dz); if (l < 0.01) return;
    const ox = u.x, oz = u.z;
    u.x += dx * sp * dt; u.z += dz * sp * dt; u.facing = Math.atan2(dz, dx);
    this.clampPos(u);
    if (u.kind === 'hero') { u.moving = true; u.flow = Math.min(100, u.flow + Math.hypot(u.x - ox, u.z - oz) * 4); }
  }
  moveToward(u, x, z, dt, sp) {
    const dx = x - u.x, dz = z - u.z, l = Math.hypot(dx, dz); if (l < 0.01) return;
    const s = Math.min(1, l / (sp * dt));
    const d = this.steer(u, dx / l, dz / l, l);
    this.moveDir(u, d.x * s, d.z * s, dt, sp);
  }
  // look ahead: if a tower blocks the way, walk along its edge instead of pushing into it
  steer(u, dx, dz, goal) {
    for (const t of this.units) {
      if (t.kind !== 'tower' || t.dead) continue;
      const tx = t.x - u.x, tz = t.z - u.z, td = Math.hypot(tx, tz), m = t.r + u.r + 0.3;
      if (td > m + 1.4 || td >= goal + t.r) continue;
      const ahead = (tx * dx + tz * dz) / (td || 1);
      if (ahead < 0.25) continue;
      if (Math.abs(tx * dz - tz * dx) > m) continue; // path passes beside it
      let px = -tz / td, pz = tx / td;
      let side = px * dx + pz * dz;
      if (Math.abs(side) < 0.05) side = (u.z >= t.z ? 1 : -1) * (pz >= 0 ? 1 : -1) || 1;
      if (side < 0) { px = -px; pz = -pz; }
      const k = Math.min(1, (m + 1.4 - td) / 1.4);
      const nx = dx * (1 - k) + px * k, nz = dz * (1 - k) + pz * k, nl = Math.hypot(nx, nz) || 1;
      return { x: nx / nl, z: nz / nl };
    }
    return { x: dx, z: dz };
  }

  castSum(h, c) {
    const slot = c.k === 'd' ? 0 : 1, name = h.sums[slot], S = C.SUM[name];
    if (!S || h.cd[c.k] > 0) return;
    const e = this.enemyHero(h), ed = this.alive(e) ? dist(h, e) : 99;
    if (name === 'flash') {
      let dx = c.dx, dz = c.dz;
      if (c.auto || !(dx || dz)) { dx = h.input.mx || Math.cos(h.facing); dz = h.input.mz || Math.sin(h.facing); }
      const l = Math.hypot(dx, dz) || 1, fx = h.x, fz = h.z;
      h.x += dx / l * S.dist; h.z += dz / l * S.dist; this.clampPos(h);
      h.facing = Math.atan2(dz, dx); h.moveTo = null; this.cancelRecall(h);
      this.ev.push({ k: 'flash', id: h.id, x: r2(fx), z: r2(fz), tx: r2(h.x), tz: r2(h.z) });
    } else if (name === 'ignite' || name === 'exhaust') {
      if (ed > S.range + e.r) return;
      if (name === 'ignite') { e.burnT = S.dur; e.burnDps = (80 + 25 * h.lvl) / S.dur; e.burnSrc = h.id; e.burnTick = 0; }
      else { e.exhT = S.dur; e.slowT = S.dur; }
      h.aggroT = 2.5;
      this.ev.push({ k: name, id: h.id, tid: e.id, x: r2(e.x), z: r2(e.z) });
    } else if (name === 'heal') {
      h.hp = Math.min(h.maxHp, h.hp + (90 + 18 * h.lvl) * this.healMul(h)); h.hasteT = 1.5; h.hasteMul = 1.3;
      this.ev.push({ k: 'heal', id: h.id, x: r2(h.x), z: r2(h.z) });
    } else if (name === 'barrier') {
      h.shield = Math.max(h.shield, 110 + 25 * h.lvl); h.shieldT = 2;
      this.ev.push({ k: 'barrier', id: h.id, x: r2(h.x), z: r2(h.z) });
    } else if (name === 'ghost') {
      h.hasteT = S.dur; h.hasteMul = 1.4;
      this.ev.push({ k: 'ghost', id: h.id, x: r2(h.x), z: r2(h.z) });
    }
    h.cd[c.k] = S.cd;
  }

  // a skill pressed while busy (dash, windup) fires right after instead of being lost
  bufferCast(h, c) { h.buf = { c, t: this.t }; }
  cancelRecall(h) {
    if (h.recallT > 0) { h.recallT = 0; this.ev.push({ k: 'rcX', id: h.id }); }
  }

  // mode 0: champion first, 1: minions only (last-hit friendly), 2: towers only
  pickAttack(h, extra, mode = 0) {
    if (mode === 0) {
      const e = this.enemyHero(h);
      if (this.alive(e) && this.visibleTo(h.team, e) && dist(h, e) - e.r - h.r <= C.H.range + extra) return e;
    }
    let best = null, bs = 1e9;
    for (const u of this.units) {
      if (u.team === h.team || !this.alive(u) || u.kind === 'hero' && mode === 0) continue;
      if (!this.visibleTo(h.team, u)) continue;
      if (mode === 1 && (u.kind === 'hero' || u.kind === 'tower')) continue;
      if (mode === 2 && u.kind !== 'tower') continue;
      const d = dist(h, u) - u.r - h.r;
      if (d > C.H.range + extra) continue;
      let s = d;
      if (mode === 1) s = d * 0.3 + u.hp / 60;
      else if (u.kind === 'hero') s -= 2.5;
      else if (u.kind === 'tower') s += 4;
      else s += u.hp / 300;
      if (s < bs) { bs = s; best = u; }
    }
    return best;
  }

  heroAttack(h, t) {
    h.atkCd = 1 / this.asOf(h); h.lastTgt = t.id; h.lastTgtT = this.t;
    const crit = Math.random() < C.H.crit;
    let mult = crit ? C.H.critM : 1, sp = 0;
    if (h.champ === 'anh') { h.alt = !h.alt; if (!h.alt) { mult *= 1.45; sp = 1; } }
    this.ev.push({ k: 'atk', id: h.id, c: crit ? 1 : 0, sp, x: r2(t.x), z: r2(t.z) });
    this.damage(h, t, this.adOf(h) * mult, crit);
  }

  aimDir(h, c, range) {
    if (!c.auto && (c.dx || c.dz)) { const l = Math.hypot(c.dx, c.dz); return { x: c.dx / l, z: c.dz / l }; }
    // tap without dragging: aim at the enemy champion if in reach, otherwise the nearest minion
    const e = this.enemyHero(h);
    let t = null;
    if (this.alive(e) && this.visibleTo(h.team, e) && dist(h, e) <= range + e.r + 0.8) t = e;
    else {
      let bd = 1e9;
      for (const u of this.units)
        if (u.team !== h.team && this.alive(u) && u.kind !== 'tower' && u.kind !== 'hero' && this.visibleTo(h.team, u)) {
          const d = dist(h, u); if (d < range + u.r && d < bd) { bd = d; t = u; }
        }
    }
    if (t) { const dx = t.x - h.x, dz = t.z - h.z, l = Math.hypot(dx, dz) || 1; return { x: dx / l, z: dz / l }; }
    if (h.input.mx || h.input.mz) { const l = Math.hypot(h.input.mx, h.input.mz); return { x: h.input.mx / l, z: h.input.mz / l }; }
    return { x: Math.cos(h.facing), z: Math.sin(h.facing) };
  }

  cast(h, c) {
    if (c.k === 'd' || c.k === 'f') { this.castSum(h, c); return; }
    if (h.champ === 'anh') { this.castAnh(h, c); return; }
    if (c.k === 'q') this.castQ(h, c, false);
    else if (c.k === 'w') this.castW(h, c);
    else if (c.k === 'e') this.castE(h, c);
    else if (c.k === 'r') this.castR(h);
  }
  qDmg(h) { return C.Q.base + C.Q.ratio * this.adOf(h) + 15 * (h.lvl - 1); }
  addQStack(h) {
    h.qStack = Math.min(2, h.qStack + 1); h.qStackT = 6;
    if (h.qStack === 2) this.ev.push({ k: 'q2', id: h.id });
  }

  castQ(h, c, inDash) {
    if (h.cd.q > 0) return;
    h.cd.q = C.Q.cd;
    if (inDash) { h.dash.eq = true; return; }
    const tor = h.qStack >= 2;
    const dir = this.aimDir(h, c, tor ? C.T.range : C.Q.len + 0.5);
    h.facing = Math.atan2(dir.z, dir.x); h.lock = 0.22; h.moveTo = null;
    const dmg = this.qDmg(h);
    if (tor) {
      h.qStack = 0;
      this.projs.push({ id: this.nid++, k: 'tor', team: h.team, x: h.x + dir.x * 0.6, z: h.z + dir.z * 0.6, dx: dir.x, dz: dir.z,
        sp: C.T.speed, life: C.T.range / C.T.speed, hit: new Set(), dmg, owner: h.id });
      this.ev.push({ k: 'q', t: 2, id: h.id, x: r2(h.x), z: r2(h.z), f: r2(h.facing) });
      return;
    }
    let any = false;
    for (const u of this.units) {
      if (u.team === h.team || !this.alive(u) || u.kind === 'tower') continue;
      const rx = u.x - h.x, rz = u.z - h.z, along = rx * dir.x + rz * dir.z;
      if (along < -0.3 || along > C.Q.len + u.r) continue;
      if (Math.abs(rx * dir.z - rz * dir.x) > C.Q.w + u.r) continue;
      this.damage(h, u, dmg, false); any = true;
    }
    if (any) this.addQStack(h);
    this.ev.push({ k: 'q', h: any ? 1 : 0, t: 1, id: h.id, x: r2(h.x), z: r2(h.z), f: r2(h.facing) });
  }

  eqSpin(h) {
    const tor = h.qStack >= 2, dmg = this.qDmg(h);
    let any = false;
    for (const u of this.units) {
      if (u.team === h.team || !this.alive(u) || u.kind === 'tower') continue;
      if (dist(h, u) > 2.8 + u.r) continue;
      this.damage(h, u, dmg, false); any = true;
      if (tor && this.alive(u)) this.knockup(u, C.T.air);
    }
    if (tor) h.qStack = 0; else if (any) this.addQStack(h);
    this.ev.push({ k: 'q', t: tor ? 4 : 3, id: h.id, x: r2(h.x), z: r2(h.z), f: 0 });
  }

  knockup(u, dur) {
    if (u.kind === 'tower') return;
    u.airT = dur; u.airMax = dur; u.dash = null; u.windup = null;
    this.ev.push({ k: 'air', id: u.id });
  }

  castW(h, c) {
    if (h.cd.w > 0) return;
    const dir = this.aimDir(h, c, 8);
    h.cd.w = C.W.cd; h.facing = Math.atan2(dir.z, dir.x);
    this.walls.push({ id: this.nid++, team: h.team, x: h.x + dir.x * C.W.dist, z: h.z + dir.z * C.W.dist, f: h.facing, life: C.W.dur });
    this.ev.push({ k: 'w', id: h.id });
  }

  castE(h, c) {
    if (h.cd.e > 0) return;
    let ref = null;
    if (!c.auto && (c.dx || c.dz)) ref = { x: c.dx, z: c.dz };
    else if (h.input.mx || h.input.mz) ref = { x: h.input.mx, z: h.input.mz };
    let best = null, bs = 1e9;
    for (const u of this.units) {
      if (u.team === h.team || !this.alive(u) || u.kind === 'tower' || h.marks[u.id]) continue;
      const dx = u.x - h.x, dz = u.z - h.z, d = Math.hypot(dx, dz);
      if (d > C.E.range + u.r) continue;
      let s;
      if (ref) {
        const rl = Math.hypot(ref.x, ref.z) || 1;
        const ang = Math.acos(clamp((dx * ref.x + dz * ref.z) / ((d || 1) * rl), -1, 1));
        if (ang > 1.3) continue;
        s = ang * 4 + d * 0.3;
      } else s = d + (u.kind === 'hero' ? -3 : 0);
      if (s < bs) { bs = s; best = u; }
    }
    if (!best) return;
    let dx = best.x - h.x, dz = best.z - h.z, l = Math.hypot(dx, dz);
    if (l < 0.05) { dx = Math.cos(h.facing); dz = Math.sin(h.facing); l = 1; }
    dx /= l; dz /= l;
    h.dash = { dx, dz, left: C.E.dist, eq: false };
    h.facing = Math.atan2(dz, dx); h.cd.e = C.E.cd; h.marks[best.id] = C.E.mark; h.moveTo = null; h.tgt = 0;
    const dmg = (C.E.base + C.E.ratio * this.adOf(h) + 10 * (h.lvl - 1)) * (1 + 0.25 * h.eStack);
    h.eStack = Math.min(4, h.eStack + 1); h.eStackT = 5;
    this.ev.push({ k: 'e', id: h.id, x: r2(h.x), z: r2(h.z), f: r2(h.facing) });
    this.damage(h, best, dmg, false);
  }

  castR(h) {
    if (!this.canR(h)) return;
    const t = this.enemyHero(h);
    const dx = t.x - h.x, dz = t.z - h.z, l = Math.hypot(dx, dz) || 1;
    h.x = t.x - dx / l * 1.1; h.z = t.z - dz / l * 1.1; this.clampPos(h);
    h.facing = Math.atan2(dz, dx); h.dash = null; h.ultT = C.R.hold; h.lock = C.R.hold;
    t.airT = C.R.hold; t.airMax = C.R.hold * 2;
    h.cd.r = C.R.cd; h.qStack = 0; h.flow = 100;
    this.ev.push({ k: 'ult', id: h.id, tid: t.id, x: r2(t.x), z: r2(t.z) });
    this.damage(h, t, C.R.base + C.R.ratio * this.adOf(h) + 25 * (h.lvl - C.R.lvl), false);
  }

  // ---------------------------------------------------------------- Anh Trai kit
  castAnh(h, c) {
    const A = C.A;
    if (c.k === 'e') { if (h.spirit) { this.endSpirit(h); return; } }
    if (h.cd[c.k] > 0) return;
    if (c.k === 'q') {
      const q3 = h.qStack >= 2;
      const dir = this.aimDir(h, c, q3 ? A.Q.dash + 1 : A.Q.len + 0.5);
      h.facing = Math.atan2(dir.z, dir.x); h.cd.q = A.Q.cd; h.moveTo = null;
      const dmg = this.qDmg(h);
      if (q3) {
        h.qStack = 0;
        h.dash = { dx: dir.x, dz: dir.z, left: A.Q.dash, sp: A.Q.sp, hit: new Set(), wid: 1.3, dmg, air: A.Q.air, pull: null };
        this.ev.push({ k: 'aQ3', id: h.id, x: r2(h.x), z: r2(h.z), f: r2(h.facing) });
        return;
      }
      h.lock = 0.22;
      let any = false;
      for (const u of this.units) {
        if (u.team === h.team || !this.alive(u) || u.kind === 'tower') continue;
        const rx = u.x - h.x, rz = u.z - h.z, along = rx * dir.x + rz * dir.z;
        if (along < -0.3 || along > A.Q.len + u.r || Math.abs(rx * dir.z - rz * dir.x) > A.Q.w + u.r) continue;
        this.damage(h, u, dmg, false); any = true;
      }
      if (any) this.addQStack(h);
      this.ev.push({ k: 'aQ', h: any ? 1 : 0, id: h.id, x: r2(h.x), z: r2(h.z), f: r2(h.facing) });
    } else if (c.k === 'w') {
      const dir = this.aimDir(h, c, A.W.range);
      h.facing = Math.atan2(dir.z, dir.x); h.cd.w = A.W.cd; h.lock = 0.3; h.moveTo = null;
      const dmg = 60 + 0.7 * this.adOf(h) + 10 * (h.lvl - 1);
      let heroes = 0, n = 0;
      for (const u of this.units) {
        if (u.team === h.team || !this.alive(u) || u.kind === 'tower') continue;
        const rx = u.x - h.x, rz = u.z - h.z, d = Math.hypot(rx, rz);
        if (d > A.W.range + u.r) continue;
        if (d > 0.5 && Math.acos(clamp((rx * dir.x + rz * dir.z) / d, -1, 1)) > A.W.ang) continue;
        this.damage(h, u, dmg, false); n++; if (u.kind === 'hero') heroes++;
      }
      if (n) { h.shield = Math.max(h.shield, 50 + 12 * h.lvl + 20 * Math.min(n, 3) + 60 * heroes); h.shieldT = 1.5; this.ev.push({ k: 'shield', id: h.id }); }
      this.ev.push({ k: 'aW', h: n ? 1 : 0, id: h.id, x: r2(h.x), z: r2(h.z), f: r2(h.facing) });
    } else if (c.k === 'e') {
      h.cd.e = A.E.cd; this.cancelRecall(h);
      h.spirit = { t: A.E.dur, bx: h.x, bz: h.z, stored: 0 };
      // spirit lunges forward (aim, else move direction, else facing); body stays behind
      let dx = c.dx, dz = c.dz;
      if (c.auto || !(dx || dz)) { dx = h.input.mx || Math.cos(h.facing); dz = h.input.mz || Math.sin(h.facing); }
      const l = Math.hypot(dx, dz) || 1;
      h.facing = Math.atan2(dz, dx);
      h.dash = { dx: dx / l, dz: dz / l, left: A.E.dash, sp: A.E.dsp };
      this.ev.push({ k: 'aE', id: h.id, x: r2(h.x), z: r2(h.z), f: r2(h.facing) });
    } else if (c.k === 'r') {
      if (h.lvl < C.R.lvl) return;
      const dir = this.aimDir(h, c, A.R.dist);
      h.facing = Math.atan2(dir.z, dir.x); h.cd.r = A.R.cd; h.moveTo = null;
      h.windup = { t: A.R.wind, dx: dir.x, dz: dir.z, dmg: 160 + 1.2 * this.adOf(h) + 25 * (h.lvl - C.R.lvl) };
      this.ev.push({ k: 'aR', id: h.id, x: r2(h.x), z: r2(h.z), f: r2(h.facing) });
    }
  }
  endSpirit(h) {
    const sp = h.spirit; if (!sp) return;
    h.spirit = null; h.dash = null;
    const fx = h.x, fz = h.z;
    h.x = sp.bx; h.z = sp.bz;
    const e = this.enemyHero(h);
    this.ev.push({ k: 'aE2', id: h.id, x: r2(h.x), z: r2(h.z), fx: r2(fx), fz: r2(fz) });
    if (sp.stored > 1 && this.alive(e)) this.damage(h, e, sp.stored, false);
  }

  damage(src, t, amt, crit) {
    if (!this.alive(t)) return;
    if (src && src.kind && src.kind !== 'tower') src.revealT = 1.2;
    const raw = amt;
    if (src && src.spirit && t.kind === 'hero') src.spirit.stored += amt * C.A.E.store;
    if (src && src.exhT > 0) amt *= 0.65;
    if (src && src.dmgMul) amt *= src.dmgMul;
    if (t.kind === 'tower' && src && src.kind === 'hero') {
      let cover = false;
      for (const m of this.units)
        if ((m.kind === 'melee' || m.kind === 'caster') && m.team === src.team && dist(m, t) < C.TW.range + 2) { cover = true; break; }
      if (!cover) amt *= 0.6;
    }
    if (t.kind === 'hero') {
      this.cancelRecall(t);
      if (src && (src.kind === 'hero' || src.kind === 'tower') && t.flow >= 100) {
        t.shield = 100 + 20 * t.lvl; t.shieldT = 1.5; t.flow = 0; this.ev.push({ k: 'shield', id: t.id });
      }
      if (t.shield > 0) { const a = Math.min(t.shield, amt); t.shield -= a; amt -= a; }
      if (src && src.kind === 'hero') src.aggroT = 2.5;
    }
    t.hp -= amt;
    if ((src && src.kind === 'hero') || t.kind === 'hero')
      if (raw >= 1) this.ev.push({ k: 'hit', id: t.id, a: Math.round(raw), c: crit ? 1 : 0, s: src ? src.team : -1, x: r2(t.x), z: r2(t.z) });
    if (t.hp <= 0) this.kill(t, src);
  }

  gainXp(h, a) {
    if (h.lvl >= MAX_LVL) return;
    h.xp += a;
    while (h.lvl < MAX_LVL && h.xp >= xpNeed(h.lvl)) {
      h.xp -= xpNeed(h.lvl); h.lvl++; h.maxHp += C.H.hpL; h.hp += C.H.hpL;
      this.ev.push({ k: 'lvl', id: h.id });
    }
  }

  kill(t, src) {
    t.hp = 0;
    if (t.kind === 'hero') {
      t.dead = true; t.respT = 5 + t.lvl * 1.2; t.deaths++; t.burnT = t.exhT = t.slowT = t.hasteT = 0; t.dash = null; t.airT = 0; t.ah = 0; t.shield = 0; t.spirit = null; t.windup = null;
      const k = this.heroes[1 - t.team];
      k.kills++; this.score[k.team]++;
      this.gainXp(k, 180 + 30 * t.lvl);
      this.ev.push({ k: 'kill', id: t.id, tm: k.team, fb: this.score[0] + this.score[1] === 1 ? 1 : 0, ks: this.score[k.team] });
      if (this.score[k.team] >= C.WIN_KILLS) this.winner = k.team;
    } else if (t.kind === 'tower') {
      t.dead = true;
      this.ev.push({ k: 'tower', id: t.id, tm: t.team });
      this.winner = 1 - t.team;
    } else {
      t.remove = true;
      for (const h of this.heroes) if (h.team !== t.team && !h.dead && dist(h, t) < 14) this.gainXp(h, C.M[t.kind].xp);
      if (src && src.kind === 'hero') src.cs++;
      this.ev.push({ k: 'die', id: t.id, x: r2(t.x), z: r2(t.z) });
    }
  }

  respawn(h) {
    h.dead = false; h.hp = h.maxHp; h.x = (h.team ? 1 : -1) * C.FOUNT_X; h.z = 0;
    h.flow = 0; h.qStack = 0; h.eStack = 0; h.marks = {}; h.moveTo = null; h.tgt = 0; h.recallT = 0;
    h.facing = h.team ? Math.PI : 0;
    this.ev.push({ k: 'spawn', id: h.id });
  }

  // ---------------------------------------------------------------- minions
  minionStep(m, dt) {
    if (m.airT > 0) return;
    const st = C.M[m.kind];
    m.atkCd -= dt; m.scan -= dt;
    let t = this.get(m.tgt);
    if (!this.alive(t) || t.team === m.team || dist(m, t) > 9) t = null;
    if (m.scan <= 0 || !t) { m.scan = 0.35; t = this.minionTarget(m); m.tgt = t ? t.id : 0; }
    if (t) {
      const d = dist(m, t) - t.r - m.r;
      if (d <= st.range) {
        m.facing = Math.atan2(t.z - m.z, t.x - m.x);
        if (m.atkCd <= 0) {
          m.atkCd = 1 / st.as;
          this.ev.push({ k: 'atk', id: m.id });
          if (m.kind === 'melee') this.damage(m, t, st.ad * (t.kind === 'hero' ? 0.6 : 1), false);
          else this.projs.push({ id: this.nid++, k: 'bolt', team: m.team, x: m.x, z: m.z, tid: t.id, sp: 14, dmg: st.ad * (t.kind === 'hero' ? 0.6 : 1), src: m.id });
        }
      } else this.moveToward(m, t.x, t.z, dt, st.speed);
    } else {
      const dir = m.team ? -1 : 1;
      this.moveToward(m, m.x + dir * 3, m.lz * 0.6, dt, st.speed);
    }
  }
  minionTarget(m) {
    let best = null, bs = 1e9;
    for (const u of this.units) {
      if (u.team === m.team || !this.alive(u)) continue;
      const d = dist(m, u); if (d > 6.5 + u.r) continue;
      if (!this.visibleTo(m.team, u)) continue;
      let s = d;
      if (u.kind === 'hero') s += u.aggroT > 0 ? -4 : 3;
      else if (u.kind === 'tower') s += 1;
      if (s < bs) { bs = s; best = u; }
    }
    return best;
  }

  // ---------------------------------------------------------------- towers
  towerStep(t, dt) {
    t.atkCd -= dt;
    let cur = this.get(t.tgt);
    if (!this.alive(cur) || dist(t, cur) > C.TW.range + cur.r) cur = null;
    const ally = this.heroes[t.team];
    for (const h of this.heroes) {
      if (h.team === t.team || !this.alive(h)) continue;
      if (dist(t, h) <= C.TW.range + h.r && h.aggroT > 0 && this.alive(ally) && dist(t, ally) < C.TW.range + 3) cur = h;
    }
    if (!cur) {
      let bd = 1e9;
      for (const u of this.units) {
        if (u.team === t.team || !this.alive(u) || u.kind === 'tower') continue;
        const d = dist(t, u); if (d > C.TW.range + u.r) continue;
        const s = d + (u.kind === 'hero' ? 100 : 0);
        if (s < bd) { bd = s; cur = u; }
      }
    }
    if (!cur) { t.tgt = 0; t.stack = 0; return; }
    if (cur.id !== t.tgt) t.stack = 0;
    t.tgt = cur.id;
    if (t.atkCd <= 0) {
      t.atkCd = 1 / C.TW.as;
      this.ev.push({ k: 'tsh', id: t.id, x: t.x, z: t.z });
      this.projs.push({ id: this.nid++, k: 'tsh', team: t.team, x: t.x, z: t.z, tid: cur.id, sp: 20, src: t.id, stack: t.stack });
      if (cur.kind === 'hero') t.stack = Math.min(3, t.stack + 1);
    }
  }

  // ---------------------------------------------------------------- projectiles
  projStep(dt) {
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const p = this.projs[i];
      let gone = false;
      if (p.k === 'tor') {
        p.x += p.dx * p.sp * dt; p.z += p.dz * p.sp * dt; p.life -= dt;
        for (const u of this.units) {
          if (u.team === p.team || !this.alive(u) || u.kind === 'tower' || p.hit.has(u.id)) continue;
          if (dist(p, u) > C.T.w + u.r) continue;
          p.hit.add(u.id);
          this.damage(this.get(p.owner), u, p.dmg, false);
          if (this.alive(u)) this.knockup(u, C.T.air);
        }
        if (p.life <= 0) gone = true;
      } else {
        const t = this.get(p.tid);
        if (!this.alive(t)) gone = true;
        else {
          const dx = t.x - p.x, dz = t.z - p.z, l = Math.hypot(dx, dz), s = p.sp * dt;
          if (l <= s + 0.3) {
            gone = true;
            const src = this.get(p.src);
            if (p.k === 'tsh') {
              const dmg = t.kind === 'hero' ? C.TW.heroDmg * (1 + 0.4 * p.stack) : t.maxHp * C.TW.minFrac;
              this.damage(src || { kind: 'tower', team: p.team }, t, dmg, false);
            } else this.damage(src || { kind: 'caster', team: p.team }, t, p.dmg, false);
          } else { p.x += dx / l * s; p.z += dz / l * s; p.f = Math.atan2(dz, dx); }
        }
      }
      if (!gone && p.k !== 'tsh') {
        for (const w of this.walls) {
          if (w.team === p.team) continue;
          const px = -Math.sin(w.f) * C.W.half, pz = Math.cos(w.f) * C.W.half;
          if (segDist(p.x, p.z, w.x - px, w.z - pz, w.x + px, w.z + pz) < 0.7) {
            gone = true; this.ev.push({ k: 'block', x: r2(p.x), z: r2(p.z) }); break;
          }
        }
      }
      if (gone) this.projs.splice(i, 1);
    }
  }

  separate(dt) {
    const us = this.units;
    for (let i = 0; i < us.length; i++) {
      const a = us[i]; if (a.kind === 'tower' || !this.alive(a) || a.airT > 0 || a.dash) continue;
      for (let j = i + 1; j < us.length; j++) {
        const b = us[j]; if (b.kind === 'tower' || !this.alive(b) || b.airT > 0 || b.dash) continue;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = (a.r + b.r) * 0.9;
        if (d >= m || d < 0.0001) continue;
        const push = (m - d) * 0.5, nx = dx / d, nz = dz / d;
        const ah = a.kind === 'hero', bh = b.kind === 'hero';
        const wa = ah && !bh ? 0.15 : bh && !ah ? 0.85 : 0.5;
        a.x -= nx * push * wa * 2; a.z -= nz * push * wa * 2;
        b.x += nx * push * (1 - wa) * 2; b.z += nz * push * (1 - wa) * 2;
        this.clampPos(a); this.clampPos(b);
      }
    }
  }

  // ---------------------------------------------------------------- network snapshot
  serialize(events) {
    return {
      t: r2(this.t), sc: this.score.slice(), w: this.winner, wv: r2(this.waveT),
      rl: this.relics.map(r => (r.cd > 0 ? 0 : 1)),
      u: this.units.map(u => {
        const o = { rv: u.revealT > 0 ? 1 : 0, id: u.id, k: u.kind, tm: u.team, x: r2(u.x), z: r2(u.z), hp: Math.round(u.hp), mh: u.maxHp, f: r2(u.facing), ah: r2(u.ah) };
        if (u.kind === 'hero') Object.assign(o, {
          lv: u.lvl, xp: Math.round(u.xp), xn: xpNeed(u.lvl), cd: [u.cd.q, u.cd.w, u.cd.e, u.cd.r, u.cd.d, u.cd.f].map(v => r2(Math.max(0, v))), sm: u.sums, bn: u.burnT > 0 ? 1 : 0, ex: u.exhT > 0 ? 1 : 0, hs: u.hasteT > 0 ? 1 : 0,
          qs: u.qStack, fl: Math.round(u.flow), sh: Math.round(u.shield), dd: u.dead ? 1 : 0, rs: r2(Math.max(0, u.respT)),
          ds: u.dash ? 1 : 0, mv: u.moving ? 1 : 0, rc: r2(u.recallT), ch: u.champ, sp: u.spirit ? r2(u.spirit.t) : 0, bx: u.spirit ? r2(u.spirit.bx) : 0, bz: u.spirit ? r2(u.spirit.bz) : 0, wu: u.windup ? 1 : 0, kl: u.kills, de: u.deaths, cs: u.cs, cr: this.canR(u) ? 1 : 0, tg: u.lastTgt && this.t - u.lastTgtT < 1.2 ? u.lastTgt : 0,
        });
        else if (u.kind === 'tower') o.dd = u.dead ? 1 : 0;
        return o;
      }),
      p: this.projs.map(p => ({ id: p.id, k: p.k, tm: p.team, x: r2(p.x), z: r2(p.z), f: r2(p.f ?? Math.atan2(p.dz || 0, p.dx || 1)) })),
      wl: this.walls.map(w => ({ id: w.id, tm: w.team, x: r2(w.x), z: r2(w.z), f: r2(w.f), l: r2(w.life) })),
      ev: events,
    };
  }
}
