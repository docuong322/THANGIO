import { C, dist } from './sim.js';

// Difficulty profiles: 0 easy, 1 normal, 2 hard.
// react: seconds between decisions; err: aim error (radians); skill: chance to use a ready skill;
// lead: how much it predicts your movement; dodge: chance to dodge; combo: chains skills;
// sums: summoner-spell usage; smart: damage maths, cooldown tracking, last-hitting, spacing.
// read: anticipates your skills and side-steps before you cast; orb: steps sideways between its own attacks;
// stats: small handicap/bonus applied to the bot's hero (attack speed, move speed, damage).
const PROFILE = [
  { react: 0.8, err: 0.7, skill: 0.25, ult: 0.15, lead: 0, dodge: 0, combo: false, sums: 0.05, smart: false, chase: 5, bias: -0.2, recallAt: 0.15, wander: 0.45, stats: { as: 0.9, spd: 0.95, dmg: 0.8 } },
  { react: 0.32, err: 0.24, skill: 0.7, ult: 0.7, lead: 0.4, dodge: 0.3, combo: false, sums: 0.5, smart: false, chase: 10, bias: 0, recallAt: 0.3, wander: 0.12 },
  { react: 0.04, err: 0.01, skill: 1, ult: 1, lead: 1, dodge: 1, combo: true, sums: 1, smart: true, chase: 13, bias: 0.15, recallAt: 0.35, wander: 0, read: true, orb: true, stats: { as: 1.12, spd: 1.05, dmg: 1 } },
];

export class Bot {
  constructor(sim, hero, diff) {
    this.sim = sim; this.h = hero; this.diff = diff; this.P = PROFILE[diff] || PROFILE[1];
    this.think = 0.5; this.strafe = 1; this.strafeT = 0; this.track = null; this.ev = { x: 0, z: 0 }; this.ea = { x: 0, z: 0 }; this.pendingQ = false; this.orbS = 1;
    const st = this.P.stats; if (st) { hero.asMul = st.as; hero.spdMul = st.spd; hero.dmgMul = st.dmg; }
  }

  // aim at (tx,tz) with this profile's error
  cast(k, tx, tz) {
    const h = this.h, I = h.input;
    if (tx == null) { I.casts.push({ k, auto: true }); return; }
    const a = Math.atan2(tz - h.z, tx - h.x) + (Math.random() - 0.5) * 2 * this.P.err;
    I.casts.push({ k, dx: Math.cos(a), dz: Math.sin(a) });
  }
  // where the enemy will be after `t` seconds, scaled by how well this bot predicts
  predict(e, t) {
    const k = this.P.lead * t, a = this.P.read ? 0.5 * t * t : 0;
    const x = e.x + this.ev.x * k + this.ea.x * a, z = e.z + this.ev.z * k + this.ea.z * a;
    return { x, z: Math.max(-C.LZ, Math.min(C.LZ, z)) };
  }

  // hard bot: read the enemy's loaded skills and get off the line before they are cast
  readThreat(e, ed, killable) {
    const h = this.h, I = h.input, A = C.A;
    if (killable || ed < C.H.range + 1.5) return false;
    let reach = 0;
    if (e.champ === 'em' && e.cd.q <= 0.3 && e.qStack >= 2) reach = C.T.range + 0.8;
    else if (e.champ === 'anh' && e.cd.q <= 0.3 && e.qStack >= 2) reach = A.Q.dash + 1.8;
    else if (e.champ === 'anh' && e.cd.r <= 0 && !e.dead) reach = A.R.dist + 0.5;
    else if (e.cd.q <= 0.3 && ed < (e.champ === 'anh' ? A.Q.len : C.Q.len) + 0.9) reach = 99; // step out of Q reach
    if (!reach || ed > reach) return false;
    const dx = (h.x - e.x) / ed, dz = (h.z - e.z) / ed;
    if (reach === 99) { I.mx = dx * 0.8 - dz * this.strafe * 0.6; I.mz = dz * 0.8 + dx * this.strafe * 0.6; return true; }
    this.strafeT -= this.P.react;
    if (this.strafeT <= 0) { this.strafe = -this.strafe; this.strafeT = 0.45 + Math.random() * 0.55; }
    let sx = -dz * this.strafe, sz = dx * this.strafe;
    if (Math.abs(h.z + sz * 2) > C.LZ - 1) { sx = -sx; sz = -sz; this.strafe = -this.strafe; }
    I.mx = sx * 0.9 + dx * 0.15; I.mz = sz * 0.9 + dz * 0.15;
    return true;
  }

  // attack the enemy hero; the hard bot side-steps between swings so it is hard to hit back
  attack(e) {
    const h = this.h, I = h.input, d = dist(h, e) || 1;
    if (this.P.orb && h.atkCd > 0.25 && d < C.H.range + h.r + e.r - 0.3) {
      if (Math.random() < 0.12) this.orbS = -this.orbS;
      const dx = (h.x - e.x) / d, dz = (h.z - e.z) / d;
      let sx = -dz * this.orbS, sz = dx * this.orbS;
      if (Math.abs(h.z + sz * 1.5) > C.LZ - 0.8) { this.orbS = -this.orbS; sx = -sx; sz = -sz; }
      I.mx = sx * 0.9 - dx * 0.1; I.mz = sz * 0.9 - dz * 0.1; h.tgt = 0;
      return true;
    }
    h.tgt = e.id; I.atk = true; return true;
  }
  roll(p) { return Math.random() < p; }

  // rough damage this hero can deal right now (used by the hard bot to decide all-ins)
  burst(h, t) {
    const s = this.sim, ad = s.adOf(h), lv = h.lvl;
    let d = ad * 2.5 * (1 + C.H.crit * (C.H.critM - 1));
    const q = s.qDmg(h);
    if (h.cd.q <= 0) d += q * (h.qStack >= 2 ? 1.2 : 1);
    if (h.champ === 'anh') {
      if (h.cd.w <= 0) d += 60 + 0.7 * ad + 10 * (lv - 1);
      if (h.cd.r <= 0) d += 160 + 1.2 * ad + 25 * (lv - C.R.lvl);
      if (h.cd.e <= 0 || h.spirit) d *= 1.3;
    } else {
      if (h.cd.e <= 0) d += 55 + C.E.ratio * ad + 10 * (lv - 1);
      if (h.cd.r <= 0 && (h.qStack >= 2 || t.airT > 0)) d += C.R.base + C.R.ratio * ad + 25 * (lv - C.R.lvl);
    }
    h.sums.forEach((n, i) => { if (n === 'ignite' && h.cd['df'[i]] <= 0) d += 80 + 25 * lv; });
    return d;
  }

  useSums(e, eAlive, ed, hpF, ehpF, home, killable) {
    const h = this.h, S = C.SUM, P = this.P;
    if (!this.roll(P.sums)) return false;
    for (const [slot, name] of h.sums.map((n, i) => [i ? 'f' : 'd', n])) {
      if (h.cd[slot] > 0) continue;
      const close = eAlive && ed < 7;
      let go = false, dir = null;
      if (name === 'ignite') go = eAlive && ed < S.ignite.range && (P.smart ? killable || ehpF < 0.3 : ehpF < 0.35 || (ehpF < 0.6 && hpF > ehpF + 0.2));
      else if (name === 'exhaust') go = eAlive && ed < 4.5 && (hpF < 0.45 || ehpF < 0.4 || (P.smart && (e.windup || e.ultT > 0 || e.dash)));
      else if (name === 'heal') go = hpF < (P.smart ? 0.28 : 0.22) && close;
      else if (name === 'barrier') go = hpF < (P.smart ? 0.25 : 0.2) && close;
      else if (name === 'ghost') go = (hpF < 0.25 && close) || (eAlive && (killable || ehpF < 0.2) && ed > 4 && ed < 10);
      else if (name === 'flash') {
        if (hpF < 0.15 && close) { go = true; dir = { x: home, z: 0 }; }
        else if (P.smart && eAlive && killable && ed > 3 && ed < 7.5) { go = true; const p = this.predict(e, 0.2); dir = { x: p.x - h.x, z: p.z - h.z }; }
      }
      if (!go) continue;
      if (dir) { const l = Math.hypot(dir.x, dir.z) || 1; h.input.casts.push({ k: slot, dx: dir.x / l, dz: dir.z / l }); }
      else h.input.casts.push({ k: slot, auto: true });
      return name === 'flash';
    }
    return false;
  }

  // returns true if a dodge was performed
  dodge(e) {
    const s = this.sim, h = this.h, I = h.input, P = this.P;
    if (!this.roll(P.dodge)) return false;
    const side = (dx, dz, perp) => { const sg = perp >= 0 ? 1 : -1; I.mx = dz * sg; I.mz = -dx * sg; };
    for (const p of s.projs) {
      if (p.k !== 'tor' || p.team === h.team) continue;
      const rx = h.x - p.x, rz = h.z - p.z, along = rx * p.dx + rz * p.dz;
      if (along < 0 || along > 9) continue;
      const perp = rx * p.dz - rz * p.dx;
      if (Math.abs(perp) > 2.2) continue;
      if (P.smart && h.champ === 'em' && h.cd.w <= 0) { this.cast('w', p.x, p.z); return true; }
      if (P.smart && h.champ === 'anh' && h.cd.e <= 0 && !h.spirit) {
        const sg = perp >= 0 ? 1 : -1; I.casts.push({ k: 'e', dx: p.dz * sg, dz: -p.dx * sg }); return true;
      }
      side(p.dx, p.dz, perp); return true;
    }
    // Anh Trai's ult wind-up: step out of the line
    if (e && e.windup) {
      const w = e.windup, rx = h.x - e.x, rz = h.z - e.z, along = rx * w.dx + rz * w.dz;
      const perp = rx * w.dz - rz * w.dx;
      if (along > -0.5 && along < C.A.R.dist + 1 && Math.abs(perp) < C.A.R.w + 1.2) { side(w.dx, w.dz, perp || 1); return true; }
    }
    return false;
  }

  update(dt) {
    const s = this.sim, h = this.h, I = h.input, P = this.P;
    const e = s.enemyHero(h);
    // track enemy velocity every frame for aim prediction
    if (e) {
      if (this.track && this.track.id === e.id && !e.dead) {
        const k = Math.min(1, dt * 8);
        const pvx = this.ev.x, pvz = this.ev.z;
        this.ev.x += ((e.x - this.track.x) / Math.max(dt, 1e-3) - this.ev.x) * k;
        this.ev.z += ((e.z - this.track.z) / Math.max(dt, 1e-3) - this.ev.z) * k;
        this.ea.x += ((this.ev.x - pvx) / Math.max(dt, 1e-3) - this.ea.x) * k * 0.5;
        this.ea.z += ((this.ev.z - pvz) / Math.max(dt, 1e-3) - this.ea.z) * k * 0.5;
        const am = Math.hypot(this.ea.x, this.ea.z); if (am > 30) { this.ea.x *= 30 / am; this.ea.z *= 30 / am; }
      }
      this.track = { id: e.id, x: e.x, z: e.z };
      if (Math.hypot(this.ev.x, this.ev.z) > 12) { this.ev = { x: 0, z: 0 }; this.ea = { x: 0, z: 0 }; } // flash/dash: ignore
    }
    this.think -= dt;
    if (this.think > 0) return;
    this.think = P.react * (0.85 + Math.random() * 0.3);
    I.mx = 0; I.mz = 0; I.atk = false; I.am = 0;
    if (h.dead || h.airT > 0) return;

    // finish an E→Q (wind spin) combo started last think
    if (this.pendingQ) { this.pendingQ = false; if (h.dash && h.cd.q <= 0) { I.casts.push({ k: 'q', auto: true }); return; } }

    const home = h.team ? 1 : -1, fwd = -home;
    // the bot only reacts to an enemy hero it can actually see (fog of war)
    const hpF = h.hp / h.maxHp, eAlive = s.alive(e) && s.visibleTo(h.team, e), ed = eAlive ? dist(h, e) : 99, ehpF = eAlive ? e.hp / e.maxHp : 1;
    const myTower = s.units.find(u => u.kind === 'tower' && u.team === h.team && !u.dead);
    const enTower = s.units.find(u => u.kind === 'tower' && u.team !== h.team && !u.dead);
    const allyMin = s.units.filter(u => (u.kind === 'melee' || u.kind === 'caster') && u.team === h.team && s.alive(u));
    const enMin = s.units.filter(u => (u.kind === 'melee' || u.kind === 'caster') && u.team !== h.team && s.alive(u));
    const towerCover = enTower ? allyMin.filter(m => dist(m, enTower) < C.TW.range).length : 0;
    const dangerAt = (x, z) => enTower && Math.hypot(x - enTower.x, z - enTower.z) < C.TW.range + 1.5 && (towerCover < 2 || enTower.tgt === h.id);
    const go = (x, z) => { const dx = x - h.x, dz = z - h.z, l = Math.hypot(dx, dz); if (l > 0.3) { I.mx = dx / l; I.mz = dz / l; } };

    // easy bot sometimes just stands around
    if (P.wander && this.roll(P.wander * 0.3)) { I.mx = (Math.random() - 0.5); I.mz = (Math.random() - 0.5); return; }

    if (this.dodge(e)) return;

    // damage maths (hard bot uses exact numbers, others use health ratios)
    const myBurst = eAlive ? this.burst(h, e) : 0, enBurst = eAlive ? this.burst(e, h) : 0;
    const killable = P.smart && eAlive && myBurst >= (e.hp + e.shield) * 1.05;
    const threatened = P.smart && eAlive && ed < 9 && enBurst >= h.hp + h.shield;
    if (this.useSums(e, eAlive, ed, hpF, ehpF, home, killable)) return;
    if (P.read && eAlive && this.readThreat(e, ed, killable)) return;

    // retreat / recall
    const fountX = home * C.FOUNT_X;
    if (h.recallT > 0) return;
    if (hpF < P.recallAt && ed > 14 && Math.abs(h.x - fountX) > 12 && !(enTower && dist(h, enTower) < C.TW.range + 2)) { I.rc = true; return; }
    const lowRun = (hpF < 0.28 && eAlive && ed < 12 && ehpF > 0.2 && !killable) || hpF < 0.2 && !killable;
    if (lowRun || (threatened && !killable && ed < 7) || (hpF < 0.95 && Math.abs(h.x - fountX) < 5)) {
      if (h.champ === 'em' && h.cd.e <= 0 && eAlive && ed < 8) {
        const back = enMin.find(m => (m.x - h.x) * home > 1 && dist(h, m) < C.E.range && !h.marks[m.id]);
        if (back) { this.cast('e', back.x, back.z); return; }
      }
      if (h.champ === 'anh' && h.spirit && P.smart) { this.cast('e'); return; }
      go(fountX, 0); return;
    }

    // fight
    const enemyUnderTower = eAlive && enTower && dist(e, enTower) < C.TW.range;
    const enemyUnderMyTower = eAlive && myTower && dist(e, myTower) < C.TW.range;
    const enCdDown = eAlive && (e.cd.r > 3 || (e.champ === 'em' ? e.cd.w > 2 : e.cd.e > 2));
    let brave;
    if (P.smart) brave = killable || enemyUnderMyTower || (h.hp + h.shield) - enBurst * 0.8 > (e.hp + e.shield) - myBurst * 0.8 + (enCdDown ? -150 : 0) - P.bias * h.maxHp;
    else brave = hpF + 0.12 + P.bias >= ehpF || ehpF < 0.3;
    const canDive = killable && (!enemyUnderTower || towerCover >= 1 || hpF > 0.55);
    if (eAlive && ed < P.chase && (!enemyUnderTower || canDive || towerCover >= 2)) {
      if (h.champ === 'anh' ? this.fightAnh(e, ed, brave, killable, dangerAt) : this.fightEm(e, ed, brave, killable, dangerAt)) return;
      // not engaging: keep just outside their skill range
      const keep = P.smart ? (e.champ === 'anh' ? C.A.Q.len : C.Q.len) + 1.2 : 6;
      this.strafeT -= P.react; if (this.strafeT <= 0) { this.strafe = -this.strafe; this.strafeT = 0.8 + Math.random(); }
      if (ed < keep) { I.mx = home * 0.9; I.mz = this.strafe * 0.45; return; }
    }

    // farm
    const aa = s.adOf(h);
    let pick = null, best = 1e9;
    for (const m of enMin) {
      const d = dist(h, m); if (d > 7 || dangerAt(m.x, m.z)) continue;
      const sc = P.smart ? (m.hp <= aa * 1.05 ? d * 0.2 : d + m.hp / 80) : d;
      if (sc < best) { best = sc; pick = m; }
    }
    if (pick) {
      const d = dist(h, pick);
      if (h.cd.q <= 0 && h.qStack < 2 && d < C.Q.len && this.roll(P.skill) && (!P.smart || pick.hp <= s.qDmg(h) || enMin.length >= 3)) { this.cast('q', pick.x, pick.z); return; }
      if (P.smart && pick.hp > aa * 1.05 && eAlive && ed < 7) {
        // don't push into the enemy for no gold: hover until a last hit is available
        if (d > C.H.range + 1.5) go(pick.x - fwd * 1.5, pick.z); return;
      }
      if (d > C.H.range + 1) { go(pick.x, pick.z); return; }
      h.tgt = pick.id; I.atk = true; return;
    }
    if (enTower && towerCover >= 2 && enTower.tgt !== h.id && dist(h, enTower) < C.TW.range + 3) { h.tgt = enTower.id; I.atk = true; return; }
    // stand behind own minion front, or at own tower
    let frontX;
    if (allyMin.length) frontX = allyMin.reduce((a, m) => (fwd > 0 ? Math.max(a, m.x) : Math.min(a, m.x)), -fwd * 99) - fwd * 2.5;
    else frontX = (myTower ? myTower.x : home * C.TOWER_X) + fwd * 3;
    if (enTower && Math.abs(frontX - enTower.x) < C.TW.range + 1.5 && towerCover < 2) frontX = enTower.x - fwd * (C.TW.range + 2);
    go(frontX, Math.sin(s.t * 0.4 + h.team) * 2.5);
  }

  fightEm(e, ed, brave, killable, dangerAt) {
    const s = this.sim, h = this.h, I = h.input, P = this.P;
    if (s.canR(h) && this.roll(P.ult) && (brave || killable || e.hp / e.maxHp < 0.5 || !P.smart)) { this.cast('r'); return true; }
    if (h.cd.q <= 0 && this.roll(P.skill)) {
      if (h.qStack >= 2 && ed < C.T.range - 0.5) { const p = this.predict(e, 0.12 + ed / C.T.speed); this.cast('q', p.x, p.z); return true; }
      if (ed < C.Q.len + 0.3) { const p = this.predict(e, 0.1); this.cast('q', p.x, p.z); return true; }
    }
    if (!brave) return false;
    if (ed > C.H.range + 1.2 && h.cd.e <= 0 && !dangerAt(e.x, e.z) && this.roll(P.skill)) {
      if (!h.marks[e.id] && ed < C.E.range) {
        this.cast('e', e.x, e.z);
        if (P.combo && h.cd.q <= 0 && h.qStack >= 1) this.pendingQ = true;
        return true;
      }
      const hop = s.units.find(m => m.team !== h.team && s.alive(m) && m.kind !== 'tower' && m.kind !== 'hero' && !h.marks[m.id] && dist(h, m) < C.E.range && dist(m, e) < ed - 1);
      if (hop) { this.cast('e', hop.x, hop.z); if (P.combo && h.cd.q <= 0) this.pendingQ = true; return true; }
    }
    return this.attack(e);
  }

  fightAnh(e, ed, brave, killable, dangerAt) {
    const s = this.sim, h = this.h, I = h.input, P = this.P, A = C.A;
    if (h.spirit) {
      if ((P.smart && h.spirit.stored >= e.hp) || h.hp / h.maxHp < 0.3 || ed > 9) { this.cast('e'); return true; }
    }
    if (h.cd.r <= 0 && h.lvl >= C.R.lvl && ed < A.R.dist - 0.5 && this.roll(P.ult) && !dangerAt(e.x, e.z) &&
        (killable || e.airT > 0 || (brave && (!P.smart || e.hp / e.maxHp < 0.6)) || e.hp / e.maxHp < 0.35)) {
      const p = this.predict(e, A.R.wind + 0.1); this.cast('r', p.x, p.z); return true;
    }
    if (h.cd.q <= 0 && this.roll(P.skill)) {
      if (h.qStack >= 2 && ed < A.Q.dash + 0.6 && (brave || ed > 3)) { const p = this.predict(e, 0.15); this.cast('q', p.x, p.z); return true; }
      if (ed < A.Q.len + 0.3) { const p = this.predict(e, 0.1); this.cast('q', p.x, p.z); return true; }
    }
    if (h.cd.w <= 0 && ed < A.W.range && this.roll(P.skill)) { this.cast('w', e.x, e.z); return true; }
    if (!brave) return false;
    if (!h.spirit && h.cd.e <= 0 && ed < 8 && !dangerAt(e.x, e.z) && this.diff > 0 && this.roll(P.skill)) { this.cast('e', e.x, e.z); return true; }
    return this.attack(e);
  }
}
