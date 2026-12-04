import { C, dist } from './sim.js';

// Difficulty: 0 easy, 1 normal, 2 hard
const REACT = [0.42, 0.22, 0.1];
const AIM_ERR = [0.35, 0.15, 0.04];

export class Bot {
  constructor(sim, hero, diff) { this.sim = sim; this.h = hero; this.diff = diff; this.think = 0.5; this.strafe = 1; this.strafeT = 0; }

  cast(k, tx, tz) {
    const h = this.h, I = h.input;
    if (tx == null) { I.casts.push({ k, auto: true }); return; }
    let a = Math.atan2(tz - h.z, tx - h.x) + (Math.random() - 0.5) * 2 * AIM_ERR[this.diff];
    I.casts.push({ k, dx: Math.cos(a), dz: Math.sin(a) });
  }

  // summoner spells: returns true if one was cast this think
  useSums(e, eAlive, ed, hpF, ehpF, home) {
    const h = this.h, S = C.SUM;
    if (this.diff === 0 && Math.random() < 0.6) return false;
    for (const [slot, name] of h.sums.map((n, i) => [i ? 'f' : 'd', n])) {
      if (h.cd[slot] > 0) continue;
      const close = eAlive && ed < 7;
      let go = false, dir = null;
      if (name === 'ignite') go = eAlive && ed < S.ignite.range && (ehpF < 0.35 || (ehpF < 0.6 && hpF > ehpF + 0.2));
      else if (name === 'exhaust') go = eAlive && ed < 4.5 && (hpF < 0.45 || ehpF < 0.4);
      else if (name === 'heal') go = hpF < 0.22 && close;
      else if (name === 'barrier') go = hpF < 0.2 && close;
      else if (name === 'ghost') go = (hpF < 0.25 && close) || (eAlive && ehpF < 0.2 && ed > 4 && ed < 10);
      else if (name === 'flash') {
        if (hpF < 0.15 && close) { go = true; dir = { x: home, z: 0 }; }
        else if (this.diff === 2 && eAlive && ehpF < 0.15 && ed > 3 && ed < 7.5) { go = true; dir = { x: e.x - h.x, z: e.z - h.z }; }
      }
      if (!go) continue;
      if (dir) { const l = Math.hypot(dir.x, dir.z) || 1; h.input.casts.push({ k: slot, dx: dir.x / l, dz: dir.z / l }); }
      else h.input.casts.push({ k: slot, auto: true });
      return name === 'flash';
    }
    return false;
  }

  update(dt) {
    const s = this.sim, h = this.h, I = h.input;
    this.think -= dt;
    if (this.think > 0) return;
    this.think = REACT[this.diff] + Math.random() * 0.08;
    I.mx = 0; I.mz = 0; I.atk = false; I.am = 0;
    if (h.dead || h.airT > 0) return;

    const e = s.enemyHero(h);
    const home = h.team ? 1 : -1, fwd = -home;
    const hpF = h.hp / h.maxHp, eAlive = s.alive(e), ed = eAlive ? dist(h, e) : 99, ehpF = eAlive ? e.hp / e.maxHp : 1;
    const myTower = s.units.find(u => u.kind === 'tower' && u.team === h.team && !u.dead);
    const enTower = s.units.find(u => u.kind === 'tower' && u.team !== h.team && !u.dead);
    const allyMin = s.units.filter(u => (u.kind === 'melee' || u.kind === 'caster') && u.team === h.team && s.alive(u));
    const enMin = s.units.filter(u => (u.kind === 'melee' || u.kind === 'caster') && u.team !== h.team && s.alive(u));

    const towerCover = enTower ? allyMin.filter(m => dist(m, enTower) < C.TW.range).length : 0;
    const dangerAt = (x, z) => enTower && Math.hypot(x - enTower.x, z - enTower.z) < C.TW.range + 1.5 && (towerCover < 2 || (enTower.tgt === h.id));
    const go = (x, z) => {
      const dx = x - h.x, dz = z - h.z, l = Math.hypot(dx, dz);
      if (l > 0.3) { I.mx = dx / l; I.mz = dz / l; }
    };

    // Dodge tornadoes
    if (this.diff > 0) for (const p of s.projs) {
      if (p.k !== 'tor' || p.team === h.team) continue;
      const rx = h.x - p.x, rz = h.z - p.z, along = rx * p.dx + rz * p.dz;
      if (along < 0 || along > 8) continue;
      const perp = rx * p.dz - rz * p.dx;
      if (Math.abs(perp) > 2) continue;
      if (this.diff === 2 && h.champ === 'em' && h.cd.w <= 0) { this.cast('w', p.x, p.z); return; }
      const side = perp >= 0 ? 1 : -1;
      I.mx = p.dz * side; I.mz = -p.dx * side; return;
    }

    if (this.useSums(e, eAlive, ed, hpF, ehpF, home)) return;

    // Retreat when low; recall when safe
    const fountX = home * C.FOUNT_X;
    if (h.recallT > 0) return;
    if (hpF < 0.35 && ed > 14 && Math.abs(h.x - fountX) > 12 && !(enTower && dist(h, enTower) < C.TW.range + 2)) { I.rc = true; return; }
    if ((hpF < 0.28 && eAlive && ed < 12 && ehpF > 0.2) || (hpF < 0.22) || (hpF < 0.95 && Math.abs(h.x - fountX) < 5)) {
      if (h.cd.e <= 0 && eAlive && ed < 8) {
        const back = enMin.find(m => (m.x - h.x) * home > 1 && dist(h, m) < C.E.range && !h.marks[m.id]);
        if (back) { this.cast('e', back.x, back.z); return; }
      }
      go(fountX, 0); return;
    }

    // Fight
    const enemyUnderTower = eAlive && enTower && dist(e, enTower) < C.TW.range;
    if (eAlive && ed < 11 && !(enemyUnderTower && towerCover < 2 && ehpF > 0.25)) {
      const brave = hpF + 0.12 >= ehpF || ehpF < 0.3 || this.diff === 2 && hpF > 0.45;
      if (h.champ === 'anh') {
        const A = C.A;
        if (h.spirit && (hpF < 0.3 || ed > 9)) { this.cast('e'); return; }
        if (h.lvl >= C.R.lvl && h.cd.r <= 0 && ed < A.R.dist - 1 && (brave || ehpF < 0.35) && !dangerAt(e.x, e.z)) { this.cast('r', e.x, e.z); return; }
        if (h.cd.q <= 0) {
          if (h.qStack >= 2 && ed < A.Q.dash + 0.8 && (brave || ed > 3)) { this.cast('q', e.x, e.z); return; }
          if (ed < A.Q.len + 0.3) { this.cast('q', e.x, e.z); return; }
        }
        if (h.cd.w <= 0 && ed < A.W.range) { this.cast('w', e.x, e.z); return; }
        if (brave) {
          if (!h.spirit && h.cd.e <= 0 && ed < 7 && this.diff > 0 && !dangerAt(e.x, e.z)) { this.cast('e'); return; }
          h.tgt = e.id; I.atk = true; return;
        }
      } else {
      if (s.canR(h)) { this.cast('r'); return; }
      if (h.cd.q <= 0) {
        if (h.qStack >= 2 && ed < C.T.range - 1) {
          const lead = this.diff * 0.25;
          this.cast('q', e.x + Math.cos(e.facing) * (e.moving ? lead * 3 : 0), e.z + Math.sin(e.facing) * (e.moving ? lead * 3 : 0)); return;
        }
        if (ed < C.Q.len + 0.4) { this.cast('q', e.x, e.z); return; }
      }
      if (brave) {
        if (ed > C.H.range + 1.5 && h.cd.e <= 0 && !dangerAt(e.x, e.z)) {
          if (!h.marks[e.id] && ed < C.E.range) { this.cast('e', e.x, e.z); return; }
          const hop = s.units.find(m => m.team !== h.team && s.alive(m) && m.kind !== 'tower' && m.kind !== 'hero' && !h.marks[m.id] && dist(h, m) < C.E.range && dist(m, e) < ed - 1);
          if (hop) {
            if (this.diff === 2 && h.cd.q <= 0 && h.qStack >= 2) { this.cast('e', hop.x, hop.z); this.cast('q'); return; }
            this.cast('e', hop.x, hop.z); return;
          }
        }
        h.tgt = e.id; I.atk = true; return;
      }
      }
      // Cautious: keep distance, poke with Q on minions
      this.strafeT -= this.think; if (this.strafeT <= 0) { this.strafe = -this.strafe; this.strafeT = 1 + Math.random(); }
      if (ed < 6) { I.mx = home * 0.9; I.mz = this.strafe * 0.4; return; }
    }

    // Farm
    let near = null, nd = 1e9;
    for (const m of enMin) { const d = dist(h, m); if (d < nd && !dangerAt(m.x, m.z)) { nd = d; near = m; } }
    if (near && nd < 7) {
      if (h.cd.q <= 0 && h.qStack < 2 && nd < C.Q.len) { this.cast('q', near.x, near.z); return; }
      if (nd > C.H.range + 1) { go(near.x, near.z); return; }
      I.atk = true; return;
    }
    if (enTower && !enTower.dead && towerCover >= 2 && enTower.tgt !== h.id && dist(h, enTower) < C.TW.range + 3) {
      h.tgt = enTower.id; I.atk = true; return;
    }
    // Stand behind own minion front, or at own tower
    let frontX;
    if (allyMin.length) frontX = allyMin.reduce((a, m) => (fwd > 0 ? Math.max(a, m.x) : Math.min(a, m.x)), -fwd * 99) - fwd * 2.5;
    else frontX = (myTower ? myTower.x : home * C.TOWER_X) + fwd * 3;
    if (enTower && Math.abs(frontX - enTower.x) < C.TW.range + 1.5 && towerCover < 2) frontX = enTower.x - fwd * (C.TW.range + 2);
    go(frontX, Math.sin(s.t * 0.4 + h.team) * 2.5);
  }
}
