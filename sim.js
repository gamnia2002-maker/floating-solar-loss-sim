// 損失模擬引擎：純計算、固定步長、同樣輸入得到同樣結果，不依賴畫面
import { DEFAULT_PLANT, MOD, PX, PZ, PER, modLocal, rng } from './plant.js';
import { assetSet } from './assets.js';

const M = 1100, IN = M * (14.04 ** 2 + 3.44 ** 2) / 12, KP = 3e5, CP = 3500, KL = 28e3, PRE = 1000, RHO = 1.225;
export const DT = 0.01;
const CX = [-5.3, -1.77, 1.77, 5.3], CR = 1.75;
export const beaufort = v => { const t = [32.7, 37, 41.5, 46.2, 51, 56.1, 61.3]; if (v < 32.7) return v < 17.2 ? '7 級以下' : v < 20.8 ? '8 級' : v < 24.5 ? '9 級' : v < 28.5 ? '10 級' : '11 級'; let k = 0; while (k < 7 && v >= t[k]) k++; return k > 6 ? '17 級以上' : (11 + k) + ' 級'; };
export const DIRS = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
// 風「來自」d*45 度；回傳風的去向
export const windTo = d => { const a = d * Math.PI / 4; return [-Math.sin(a), Math.cos(a)]; };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const f1 = v => v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(1);

// 有限速度分量先按較大的絕對值縮放，沿用二維向量長度的計算順序。
function speed(x, z) {
  const a = Math.abs(x), b = Math.abs(z), hi = Math.max(a, b);
  if (!hi) return 0;
  const ratio = Math.min(a, b) / hi;
  return hi * Math.sqrt(1 + ratio * ratio);
}

// 浮台移動後才重建格網。格內以索引串列串接，可同時查詢同島與跨島的浮台。
class SpatialIndex {
  constructor(site) {
    this.resize(site.POND.hx, site.POND.hz);
    this.buffer = [];
    this.connected = new Int32Array(site.BLOCKS);
    this.next = new Int32Array(site.BLOCKS);
    this.pins = site.blocks.map(() => []);
    this.lines = site.blocks.map(() => []);
    site.pins.forEach(({ a, b }, k) => { this.pins[a].push(k); this.pins[b].push(k); });
    site.lines.forEach(({ b }, k) => this.lines[b].push(k));
    this.edge = site.blocks.flatMap(({ bx, bz }, i) => !bx || !bz || bx === site.BX - 1 || bz === site.BZ - 1 ? [i] : []);
  }
  resize(hx, hz) {
    this.hx = Math.ceil(hx / 16) + 2;
    this.hz = Math.ceil(hz / 16) + 2;
    this.width = this.hx * 2;
    this.head = new Int32Array(this.width * this.hz * 2);
  }
  update(x, z) {
    if (this.current) return;
    this.head.fill(-1);
    for (let i = x.length - 1; i >= 0; i--) {
      const a = Math.floor(x[i] / 16), b = Math.floor(z[i] / 16);
      if (Math.abs(a) >= this.hx || Math.abs(b) >= this.hz) {
        this.resize(Math.max(Math.abs(x[i]), this.hx * 16), Math.max(Math.abs(z[i]), this.hz * 16));
        return this.update(x, z);
      }
      const key = a + this.hx + (b + this.hz) * this.width;
      this.next[i] = this.head[key];
      this.head[key] = i;
    }
    this.current = true;
  }
  sheltered(i, px, pz, { x, z, plant }, moved) {
    const right = Math.min(this.hx - 1, Math.floor((px + 7.6) / 16)), bottom = Math.floor((pz + 2.2) / 16);
    for (let a = Math.max(-this.hx, Math.floor((px - 7.6) / 16)); a <= right; a++) for (let b = Math.floor((pz - 2.2) / 16); b <= bottom; b++) {
      for (let j = this.head[a + this.hx + (b + this.hz) * this.width]; j >= 0; j = this.next[j]) {
        if (j !== i && Math.abs(x[j] - px) < 7.6 && Math.abs(z[j] - pz) < 2.2 &&
            (moved || plant.blocks[j].isl === plant.blocks[i].isl)) return true;
      }
    }
    return false;
  }
  near(x, z, rx, rz = rx) {
    const out = this.buffer, right = Math.min(this.hx - 1, Math.floor((x + rx) / 16)), bottom = Math.min(this.hz - 1, Math.floor((z + rz) / 16));
    out.length = 0;
    for (let a = Math.max(-this.hx, Math.floor((x - rx) / 16)); a <= right; a++) for (let b = Math.max(-this.hz, Math.floor((z - rz) / 16)); b <= bottom; b++) {
      for (let i = this.head[a + this.hx + (b + this.hz) * this.width]; i >= 0; i = this.next[i]) out.push(i);
    }
    return out;
  }
}

export class Sim {
  constructor(A, plant = DEFAULT_PLANT) {
    this.A = A || assetSet();
    this.plant = plant;
    this.index = new SpatialIndex(plant);
    this.reset();
  }
  get mw() { return (this.plant.MODS * this.A.module.P / 1e6).toFixed(2); }
  get ikw() { return Math.round(this.plant.MODS / this.plant.NISL * this.A.module.P / 1000).toLocaleString(); }
  reset() {
    const { BLOCKS, MODS, UNITS, blocks, pins, lines, trunks } = this.plant;
    this.index.current = false;
    this.pairs = this.lineDown = this.hitAt = this.elec = null;
    this.pos = this.nb = this.cell = this.fireInv = this.fireAcb = null;
    this.piled = 0;
    this.lineCap = this.A.moor.kn * 1e3; this.pinK = this.A.hw.kn / 42; const R = this.R = rng(20250706), F = n => new Float64Array(n), U = n => new Uint8Array(n);
    this.x = F(BLOCKS); this.z = F(BLOCKS); this.th = F(BLOCKS); this.vx = F(BLOCKS); this.vz = F(BLOCKS); this.w = F(BLOCKS);
    blocks.forEach((b, i) => { this.x[i] = b.x; this.z[i] = b.z; });
    this.cos = F(BLOCKS); this.sin = F(BLOCKS);
    this.homeX = this.x.slice(); this.homeZ = this.z.slice();
    this.fx = F(BLOCKS); this.fz = F(BLOCKS); this.tq = F(BLOCKS);
    this.flip = F(BLOCKS); this.stack = F(BLOCKS); this.beach = F(BLOCKS); this.sink = F(BLOCKS); this.bob = F(BLOCKS); this.crush = F(BLOCKS);
    this.parent = new Int16Array(BLOCKS).fill(-1); this.flipC = U(BLOCKS); this.fw = F(BLOCKS * 2); this.bed = null; this.shk = null; this.pkS = 12; this.gustA = .09; this.turn = 0; this.wetF = 1; this.grounded = 0; this.peak = 0; this.load = F(BLOCKS); this.expo = F(BLOCKS); this.holdR = F(BLOCKS).map(() => .88 + .24 * R());
    this.flipDir = [0, 1];
    this.mod = U(MODS); this.modC = U(MODS); this.flt = U(MODS); this.fltC = U(MODS); this.soot = U(MODS); this.frag = F(MODS).map(() => R()); this.frag2 = F(MODS).map(() => R());
    this.fire = U(MODS); this.heat = F(MODS); this.burnT = F(MODS);
    this.pinOk = U(pins.length).fill(1); this.pinC = U(pins.length); this.pinN = new Int16Array(BLOCKS);
    pins.forEach(p => { this.pinN[p.a]++; this.pinN[p.b]++; }); this.pinN0 = this.pinN.slice();
    this.ln = lines.map(l => { const B = blocks[l.b]; const L = Math.hypot(B.x + l.lx - l.ax, B.z + l.lz - l.az, l.ay); return { ok: 1, c: 0, T: PRE, L0: L - PRE / KL, cap: this.lineCap * (.94 + .12 * R()) }; });
    this.dc = U(UNITS); this.inv = U(this.plant.INVS); this.acb = U(this.plant.NISL); this.trunk = trunks.map(() => ({ s: 0, c: 0, burn: 0, at: .5, len: 0 }));
    this.stationStates = this.plant.stations.map(() => ({ hv: [0, 0], tr: [0, 0], lv: [0, 0], scada: [0, 0] }));
    this.stationId = 0; this.st = this.stationStates[0]; this.stFire = {};
    this.loose = []; this.events = []; this.seen = {}; this.facts = []; this.t = 0; this.level = 0; this.levelT = 0; this.gy = null; this.gr = null; this.phase = 'idle'; this.done = true; this.steps = 0;
    this.V = 0; this.dir = [0, 1]; this.core = null; this.maxT = 0; this.maxU = 0; this.maxShift = 0; this.inc = null; this.lineK = 1; this.trip = {}; this.clock = 's'; this.clockK = 1; this.t0 = 0;
    this.active = null; this.verdict = '';
  }
  // ---- 紀錄 ----
  label() {
    const s = this.t0 + (this.phase === 'fire' ? this.ft : this.t * this.clockK);
    if (s < 60) return `T+${s.toFixed(s < 10 ? 1 : 0)} 秒`;
    const m = Math.round(s / 60); return m < 60 ? `T+${m} 分` : `T+${m / 60 | 0} 時 ${String(m % 60).padStart(2, '0')} 分`;
  }
  ev(key, text, kind = 2, lab) { if (this.seen[key]) return; this.seen[key] = 1; if (!lab && !this.steps && this.phase !== 'fire' && this.events.length) lab = this.events[this.events.length - 1].t; this.events.push({ t: lab || this.label(), text, kind }); }
  hurt(i, code, c = 2) { if (code > this.mod[i]) { if (!this.mod[i]) this.modC[i] = c; this.mod[i] = code; return true; } return false; }
  holeF(i, c = 2) { if (!this.flt[i]) { this.flt[i] = 1; this.fltC[i] = c; } }
  mpos(i) { const b = i / 12 | 0, [lx, lz] = modLocal(i % 12), c = Math.cos(this.th[b]), s = Math.sin(this.th[b]); return [this.x[b] + lx * c + lz * s, this.z[b] - lx * s + lz * c]; }
  nearMods(x, z, r) {
    this.index.update(this.x, this.z);
    const out = [];
    for (const b of this.index.near(x, z, r + 9)) {
      if (Math.abs(this.x[b] - x) > r + 9 || Math.abs(this.z[b] - z) > r + 9) continue;
      for (let k = 0; k < 12; k++) {
        const m = b * 12 + k, p = this.mpos(m), d = Math.hypot(p[0] - x, p[1] - z);
        if (d <= r) out.push([d, m]);
      }
    }
    return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  }
  rectD(m, x, z) { const b = m / 12 | 0, [lx, lz] = modLocal(m % 12), c = Math.cos(this.th[b]), s = Math.sin(this.th[b]), dx = x - this.x[b], dz = z - this.z[b], u = dx * c - dz * s - lx, v = dx * s + dz * c - lz; return Math.hypot(Math.max(0, Math.abs(u) - MOD.w / 2), Math.max(0, Math.abs(v) - MOD.d / 2)); }
  nearLine(x, z) { const { blocks, lines } = this.plant; let k = 0, m = 1e9; lines.forEach((l, i) => { const B = blocks[l.b], px = B.x + l.lx, pz = B.z + l.lz; for (let u = 0; u <= 1; u += .25) { const d = Math.hypot(px + (l.ax - px) * u - x, pz + (l.az - pz) * u - z); if (d < m) { m = d; k = i; } } }); return [k, m]; }
  nearTrunk(x, z) { const { trunks } = this.plant; let k = 0, m = 1e9, at = .5; trunks.forEach((t, i) => { const n = t.p.length - 1; for (let j = 0; j < n; j++) for (let u = 0; u <= 1; u += .05) { const d = Math.hypot(t.p[j][0] + (t.p[j + 1][0] - t.p[j][0]) * u - x, t.p[j][1] + (t.p[j + 1][1] - t.p[j][1]) * u - z); if (d < m) { m = d; k = i; at = (j + u) / n; } } }); return [k, m, at]; }
  nearInv(x, z) { const { inverters } = this.plant; let k = 0, m = 1e9; inverters.forEach((v, i) => { const d = Math.hypot(v.x - x, v.z - z); if (d < m) { m = d; k = i; } }); return [k, m]; }
  // ---- 受風暴露度 ----
  exposure() {
    const { BLOCKS } = this.plant;
    this.index.update(this.x, this.z);
    const [wx, wz] = this.dir, moved = this.seen.sep;
    const L = Math.min(14.3 / (Math.abs(wx) + 1e-6), 4 / (Math.abs(wz) + 1e-6));
    for (let i = 0; i < BLOCKS; i++) {
      let near = 0;
      for (let n = 1; n <= 3; n++) {
        const px = this.x[i] - wx * L * n, pz = this.z[i] - wz * L * n;
        if (this.index.sheltered(i, px, pz, this, moved)) near++;
        else if (n === 1) break;
      }
      this.expo[i] = [1, .5, .36, .3][near];
    }
  }
  // ---- 剛體動力：風載重、繫纜、連接件、碰撞、掀翻 ----
  mech(storm) {
    const { BLOCKS } = this.plant;
    if (storm && this.turn && this.steps % 20 === 0) this.dir = windTo(this.P.dir + this.turn / 45 * clamp((this.t - 9) / this.pkS, 0, 1));
    const { x, z, th, vx, vz, w, fx, fz, tq } = this, dt = DT, t = this.t, [wx, wz] = this.dir;
    let env = 1; if (storm) env = t < 9 ? .55 + .45 * t / 9 : t < 9 + this.pkS ? 1 : Math.max(0, 1 - (t - 9 - this.pkS) / 6);
    else env = Math.min(1, .3 + t / 3);
    const gust = 1 + (storm ? this.gustA : .04) * (Math.sin(t * 1.9) * .6 + Math.sin(t * 4.3 + 1) * .4), V = this.V * env * gust; this.vNow = V;
    if (this.level !== this.levelT) { const s = Math.abs(this.levelT) * dt / 3.5; this.level = Math.abs(this.levelT - this.level) <= s ? this.levelT : this.level + Math.sign(this.levelT - this.level) * s; }
    if (this.bed) this.ground();
    const K = this.shk, ka = K ? K.a * 9.81 * .8 * M * Math.sin(2 * Math.PI * t / K.T) * Math.min(1, t / 2) * clamp((K.dur - t) / 3, 0, 1) : 0;
    const nS = Math.max(0, wz), sS = Math.max(0, -wz), eS = Math.abs(wx);           // 風來自北、南、東西
    const Cf = .28 * nS + .24 * sS + .13 * eS, Cu = .92 * nS * nS + .3 * sS * sS + .5 * eS * eS;
    if (this.steps % 20 === 0) this.exposure();
    const uplift = this.steps % 10 === 0, { cos, sin } = this;
    const core = this.core, bed = this.bed, lift = uplift && this.canLift;
    for (let i = 0; i < BLOCKS; i++) {
      cos[i] = Math.cos(th[i]); sin[i] = Math.sin(th[i]);
      let v = V; if (core && !K) { const d2 = (x[i] - core[0]) ** 2 + (z[i] - core[1]) ** 2; v *= 1 + .16 * Math.exp(-d2 / 3200); }
      const q = .5 * RHO * v * v, A = 31, e = this.expo[i], F = q * A * Cf * (this.flip[i] > .5 ? .45 : 1) * e, sp = speed(vx[i], vz[i]);
      const dr = 1500 + 700 * sp + (this.beach[i] > 0 ? 9000 : 0);
      fx[i] = F * wx - dr * vx[i]; fz[i] = F * wz - dr * vz[i]; tq[i] = -w[i] * 6e4;
      if (K) { const g = ka * (.75 + .25 * Math.cos((x[i] * wx + z[i] * wz) / 24)) * (1 + .3 * Math.exp(-((x[i] - core[0]) ** 2 + (z[i] - core[1]) ** 2) / 3200)); fx[i] += g * wx; fz[i] += g * wz; }
      if (bed && this.gr[i]) { fx[i] -= 2e4 * vx[i]; fz[i] -= 2e4 * vz[i]; }
      if (lift && !this.flip[i]) {
        const up = q * A * Cu * e, sides = this.pinN[i] / 2;
        const hold = (this.A.float.kg * 117.7 + sides * 5.6e3 * this.pinK + this.load[i]) * this.holdR[i] + (this.lineDown?.[i] || 0);
        if (up > hold) this.doFlip(i);
        else if (e > .9 || this.flip[i]) { const p = q * 1.35 * Math.max(Cu, .4) / .92; for (let k = 0; k < 12; k++) { const m = i * 12 + k; if (this.mod[m] < 2 && p > this.A.module.wind * (.96 + .62 * this.frag[m])) this.fly(m, v, this.pinN[i] === this.pinN0[i] ? 1 : 2); } }
      }
      if (this.flip[i] > 0 && this.flip[i] < 1) { this.flip[i] = Math.min(1, this.flip[i] + dt / 1.1); fx[i] += wx * 9e3; fz[i] += wz * 9e3; }
      const p = this.parent[i]; if (p >= 0) { const kx = (x[p] - x[i]), kz = (z[p] - z[i]), d = Math.hypot(kx, kz) || 1; if (d > 1.6) { const g = Math.min(2e4, 9e3 * (d - 1.6)); fx[i] += g * kx / d; fz[i] += g * kz / d; fx[p] -= g * kx / d; fz[p] -= g * kz / d; } }
    }
    this.pinForces();
    this.lineForces();
    if (this.seen.sep) this.contacts();
    for (let i = 0; i < BLOCKS; i++) {
      vx[i] += fx[i] / M * dt; vz[i] += fz[i] / M * dt; w[i] += tq[i] / IN * dt;
      if (Math.abs(vx[i]) + Math.abs(vz[i]) >= 6) {
        const sp = Math.hypot(vx[i], vz[i]);
        if (sp > 6) { vx[i] *= 6 / sp; vz[i] *= 6 / sp; }
      }
      w[i] = clamp(w[i], -1.2, 1.2);
      x[i] += vx[i] * dt; z[i] += vz[i] * dt; th[i] += w[i] * dt; this.bob[i] *= .992;
      const dx = x[i] - this.homeX[i], dz = z[i] - this.homeZ[i];
      if (dx * dx + dz * dz >= this.maxShift * this.maxShift) this.maxShift = Math.max(this.maxShift, Math.hypot(dx, dz));
    }
    this.index.current = false;
    if (this.steps % 10 === 0) this.cables();
    this.flight(dt, V); this.settle();
    this.t += dt; this.steps++;
  }
  pinForces() {
    const { pins } = this.plant, { x, z, vx, vz, w, fx, fz, tq, cos, sin, pinK, pinOk } = this;
    // 連接件
    for (let k = 0; k < pins.length; k++) {
      if (!pinOk[k]) continue; const P = pins[k], a = P.a, b = P.b;
      const ca = cos[a], sa = sin[a], cb = cos[b], sb = sin[b];
      const rax = P.ax * ca + P.az * sa, raz = -P.ax * sa + P.az * ca, rbx = P.bx * cb + P.bz * sb, rbz = -P.bx * sb + P.bz * cb;
      const dx = x[b] + rbx - x[a] - rax, dz = z[b] + rbz - z[a] - raz;
      const dvx = vx[b] + w[b] * rbz - vx[a] - w[a] * raz, dvz = vz[b] - w[b] * rbx - vz[a] + w[a] * rax;
      const Fx = KP * dx + CP * dvx, Fz = KP * dz + CP * dvz;
      // 先以兩分量絕對值之和排除未達門檻者，臨界值沿用原計算。
      const cap = P.cap * pinK;
      if (Math.abs(KP * dx) + Math.abs(KP * dz) >= cap && Math.hypot(KP * dx, KP * dz) > cap) { this.cutPin(k); continue; }
      fx[a] += Fx; fz[a] += Fz; tq[a] += raz * Fx - rax * Fz; fx[b] -= Fx; fz[b] -= Fz; tq[b] -= rbz * Fx - rbx * Fz;
    }
  }
  lineForces() {
    const { lines, BLOCKS } = this.plant, { x, z, fx, fz, tq, cos, sin } = this;
    // 繫纜
    const down = this.lineDown || (this.lineDown = new Float64Array(BLOCKS)); down.fill(0);
    for (let k = 0; k < lines.length; k++) {
      const l = lines[k], s = this.ln[k]; if (!s.ok) { s.T = 0; continue; }
      const b = l.b, c = cos[b], sn = sin[b], rx = l.lx * c + l.lz * sn, rz = -l.lx * sn + l.lz * c;
      const dx = l.ax - x[b] - rx, dz = l.az - z[b] - rz, dy = l.ay - this.level, L = Math.hypot(dx, dz, dy), T = Math.max(0, KL * (L - s.L0)); s.T = T;
      const cap = s.cap * this.lineK, u = T / cap; if (T > this.maxT) this.maxT = T; if (u > this.maxU) { this.maxU = u; this.maxL = k; }
      if (u > 1) { this.cutLine(k, 2); continue; }
      const Fx = T * dx / L, Fz = T * dz / L; fx[b] += Fx; fz[b] += Fz; tq[b] += rz * Fx - rx * Fz; down[b] += T * Math.abs(dy) / L * .8;
    }
  }
  cutPin(k, c = 2) { const { blocks, pins, ISL, unitName } = this.plant; this.pinOk[k] = 0; this.pinC[k] = c; this.pinN[pins[k].a]--; this.pinN[pins[k].b]--; const b = blocks[pins[k].a]; if (!this.seen.sep) this.sepAt = pins[k].a; this.ev('sep', `浮島 ${ISL[b.isl].n} 的浮台連接耳斷裂（單元 ${unitName(b.unit)}），載重改由相鄰連接件承擔`); }
  cutLine(k, c, byFlip) { const { lines, ISL } = this.plant; // c：1 直接、2 連帶
    const s = this.ln[k]; if (!s.ok) return; s.ok = 0; s.c = c; const l = lines[k]; if (byFlip) return;
    if (this.inc === 'typhoonInc' && !this.nCut) s.c = 1;
    if (c === 2) { this.nCut = (this.nCut || 0) + 1; this.ev('line', `浮島 ${ISL[l.isl].n} ${l.side}側第一組繫固失效：張力超過 ${f1(s.cap * this.lineK / 1e3)} kN，載重轉移到鄰近錨點`); if (this.nCut === 5) this.ev('line5', '繫固連鎖失效，已有 5 組斷纜或拔錨'); }
  }
  doFlip(i) {
    const { blocks, unitName } = this.plant;
    const own = this.pinN[i] === this.pinN0[i] && Math.hypot(this.x[i] - blocks[i].x, this.z[i] - blocks[i].z) < 2 ? 1 : 2;
    this.flip[i] = .001; this.flipC[i] = own; this.fw[i * 2] = this.dir[0]; this.fw[i * 2 + 1] = this.dir[1]; const [wx, wz] = this.dir, b = blocks[i];
    this.ev('flip', `迎風側浮台掀起（單元 ${unitName(b.unit)}）：上揚力大於自重與連接束制，翻覆到後一排`, own);
    for (const k of this.index.pins[i]) if (this.pinOk[k]) this.cutPin(k);
    for (const k of this.index.lines[i]) if (this.ln[k].ok) this.cutLine(k, own, 1);
    this.index.update(this.x, this.z);
    let j = -1, m = 9; const L = Math.min(14.04 / (Math.abs(wx) + 1e-6), 3.74 / (Math.abs(wz) + 1e-6)); for (const q of this.index.near(this.x[i] + wx * L, this.z[i] + wz * L, 8, 4)) { if (q === i) continue; const d = Math.hypot((this.x[q] - this.x[i] - wx * L) / 2, this.z[q] - this.z[i] - wz * L); if (d < m || d === m && q < j) { m = d; j = q; } }
    if (j >= 0 && m < 4) { this.parent[i] = j; this.stack[i] = Math.min(4, this.stack[j] + 1); this.load[j] += 7e3; this.smash(j, .55); }
    for (let k = 0; k < 12; k++) { const q = i * 12 + k; if (this.frag2[q] < .22) this.fly(q, this.vNow, own); else this.hurt(q, 1, own); if (this.frag2[q] > .55) this.holeF(q, own); }
  }
  smash(b, D, c = 2) { for (let k = 0; k < 12; k++) if (this.frag[b * 12 + k] < D) this.hurt(b * 12 + k, 1, c); if (D > this.crush[b]) this.crush[b] = D; }
  fly(m, V, c = 2) {
    if (this.mod[m] === 2 || this.mod[m] === 3 || this.mod[m] === 5) return; const p = this.mpos(m); this.hurt(m, 2, c); this.ev('fly', '模組壓塊失效，模組脫落飛散');
    const r = this.frag2[m]; this.loose.push({ m, x: p[0], y: .8, z: p[1], vx: this.dir[0] * V * (.25 + .2 * r) + (r - .5) * 4, vy: 3 + 5 * this.frag[m], vz: this.dir[1] * V * (.25 + .2 * r) + (this.frag[m] - .5) * 4, a: 0, s: 4 + 5 * r, land: 0 });
  }
  flight(dt, V) {
    const { POND, pondOut } = this.plant;
    for (const l of this.loose) {
      if (l.land) { if (l.land === 1 && l.y > -3.7) { l.y -= dt * .25; } continue; }
      l.vy -= 7 * dt; l.vx += (this.dir[0] * V * .5 - l.vx) * .4 * dt; l.vz += (this.dir[1] * V * .5 - l.vz) * .4 * dt;
      l.x += l.vx * dt; l.y += l.vy * dt; l.z += l.vz * dt; l.a += l.s * dt;
      if (l.y < .45 && l.vy < 0) { const h = this.nearMods(l.x, l.z, 1.5)[0]; if (h && this.mod[h[1]] < 2) { l.land = 2; l.y = .75; if (this.hurt(h[1], 1)) this.ev('debris', '飛散模組擊中其他浮台，造成二次玻璃破裂'); } else if (pondOut(l.x, l.z)[0] > 0) { l.land = 2; l.y = Math.min(POND.free + .1, .2 + pondOut(l.x, l.z)[0] * .55); } else if (l.y < 0) l.land = 1; }
    }
  }
  contacts() {
    const { BLOCKS, blocks, pins, ISL, pondOut } = this.plant;
    const { x, z, cos, sin, fx, fz, tq } = this;
    if (this.steps % 8 === 0 || !this.pairs) {
      this.index.update(x, z);
      this.pairs = []; const mv = []; for (let i = 0; i < BLOCKS; i++) mv[i] = Math.hypot(x[i] - blocks[i].x, z[i] - blocks[i].z) > .7 || this.flip[i] > 0;
      const con = this.index.connected; con.fill(-1);
      // 兩浮台在八步內的相對平移與轉動合計不超過 2 公尺，先排除不可能接觸的組合。
      for (let i = 0; i < BLOCKS; i++) if (mv[i]) {
        const candidates = [];
        for (const k of this.index.pins[i]) if (this.pinOk[k]) {
          const p = pins[k];
          con[p.a === i ? p.b : p.a] = i;
        }
        for (const j of this.index.near(x[i], z[i], 15.5)) {
          if (i === j || mv[j] && j < i) continue;
          const dx = Math.abs(x[i] - x[j]), dz = Math.abs(z[i] - z[j]);
          if (dx > 15.5 || dz > 15.5 || dx > 5.3 * (Math.abs(cos[i]) + Math.abs(cos[j])) + 5.5 ||
              dz > 5.3 * (Math.abs(sin[i]) + Math.abs(sin[j])) + 5.5) continue;
          if (con[j] !== i) candidates.push(j);
        }
        // 保留原本的受力累加順序。
        for (const j of candidates.sort((a, b) => a - b)) this.pairs.push(Math.min(i, j), Math.max(i, j));
      }
    }
    const [wx, wz] = this.dir;
    for (let n = 0; n < this.pairs.length; n += 2) {
      const i = this.pairs[n], j = this.pairs[n + 1]; if (Math.abs(x[i] - x[j]) > 14.1 || Math.abs(z[i] - z[j]) > 14.1 || this.parent[i] === j || this.parent[j] === i || Math.abs(this.stack[i] - this.stack[j]) >= 1) continue;
      const ci = cos[i], si = sin[i], cj = cos[j], sj = sin[j]; let F = 0;
      if (Math.abs(x[i] - x[j]) > 5.3 * (Math.abs(ci) + Math.abs(cj)) + 2 * CR ||
          Math.abs(z[i] - z[j]) > 5.3 * (Math.abs(si) + Math.abs(sj)) + 2 * CR) continue;
      for (const a of CX) for (const b of CX) {
        const ax = a * ci, az = -a * si, bx = b * cj, bz = -b * sj, dx = x[j] + bx - x[i] - ax, dz = z[j] + bz - z[i] - az; if (Math.abs(dx) >= 2 * CR || Math.abs(dz) >= 2 * CR) continue; const d = Math.hypot(dx, dz); if (d >= 2 * CR || d < .01) continue;
        const f = 7e4 * (2 * CR - d), nx = dx / d, nz = dz / d; F += f; fx[i] -= f * nx; fz[i] -= f * nz; tq[i] -= az * f * nx - ax * f * nz; fx[j] += f * nx; fz[j] += f * nz; tq[j] += bz * f * nx - bx * f * nz;
      }
      if (F > 9e3) {
        const same = blocks[i].isl === blocks[j].isl; this.smash(i, F / 7e4); this.smash(j, F / 7e4);
        if (!same) this.ev('hit' + blocks[i].isl + blocks[j].isl, `浮島 ${ISL[blocks[i].isl].n} 漂移後撞上浮島 ${ISL[blocks[j].isl].n}，邊緣模組受擠壓`);
        if (F > 3.4e4) { const wi = x[i] * wx + z[i] * wz, wj = x[j] * wx + z[j] * wz, up = wi < wj ? i : j, lo = up === i ? j : i; if (this.stack[up] < 3) { this.stack[up] = this.stack[lo] + 1; this.parent[up] = lo; this.load[lo] += 7e3; this.smash(up, .6); this.ev('ride', '浮台受擠壓後疊上相鄰浮台，模組開始堆疊'); } }
      }
    }
    const { hx, hz, r } = this.plant.POND;
    for (let i = 0; i < BLOCKS; i++) {
      if (Math.abs(x[i]) < hx - r - 7 && Math.abs(z[i]) < hz - r - 7) { this.beach[i] *= .999; continue; }
      const c = cos[i], s = sin[i]; let b = 0; for (const a of CX) { const ax = a * c, az = -a * s, o = pondOut(x[i] + ax, z[i] + az); if (o[0] > -1.2) { const f = 5e4 * (o[0] + 1.2); fx[i] -= f * o[1]; fz[i] -= f * o[2]; tq[i] -= az * f * o[1] - ax * f * o[2]; b = Math.max(b, o[0] + 1.2); if (f > 1.2e4) { this.smash(i, f / 6e4); this.ev('bank', '浮台撞上堤岸護坡，浮筒與模組擠壓變形'); } } } this.beach[i] = Math.max(b, this.beach[i] * .999); }
  }
  settle() { const { BLOCKS } = this.plant; // 浮筒失去浮力後下沉
    if (this.steps % 10) return;
    for (let b = 0; b < BLOCKS; b++) { let n = 0; for (let k = 0; k < 12; k++) n += this.flt[b * 12 + k]; if (!n) continue; const g = n / 12 * .95; if (this.sink[b] < g) { this.sink[b] += Math.min(.02, g - this.sink[b]); if (this.sink[b] > .45) for (let k = 0; k < 12; k++) if (this.hurt(b * 12 + k, 1)) this.ev('soak', '浮力不足的浮台下沉，模組與接頭泡水'); } }
  }
  cables() {
    const { blocks, inverters, acbs, trunks, ISL, units } = this.plant;
    acbs.forEach((a, s) => {
      const T = this.trunk[s], d = Math.hypot(this.x[a.b] - blocks[a.b].x, this.z[a.b] - blocks[a.b].z); T.pull = d;
      if (!T.s && (d > this.A.trunk.slack || this.flip[a.b] > .5)) { T.s = 1; T.c = 2; T.at = .05; T.len = Math.round(trunks[s].len * .6); this.ev('trunk' + s, `浮島 ${ISL[s].n} 位移 ${d.toFixed(1)} m，超過電纜餘長 ${this.A.trunk.slack} m，浮式交流電纜拉斷，全島停機`); }
      if (this.flip[a.b] > .5 && !this.acb[s]) this.acb[s] = 2;
    });
    inverters.forEach((v, i) => { if (!this.inv[i] && (this.flip[v.b] > .5 || this.sink[v.b] > .5 || this.crush[v.b] > .7)) { this.inv[i] = 2; this.ev('inv', `${v.name} 所在浮台翻覆或受擠壓，設備落水損壞`); } });
    // 同一組串的兩塊浮台分離即扯斷直流電纜
    for (let u = 0; u < units.length; u++) { const { a: i, b: j, inv } = units[u]; if (this.dc[u]) continue; const d = Math.hypot(this.x[j] - this.x[i] - (blocks[j].x - blocks[i].x), this.z[j] - this.z[i] - (blocks[j].z - blocks[i].z)); const v = inverters[inv].b, e = Math.hypot(this.x[i] - blocks[i].x - this.x[v] + blocks[v].x, this.z[i] - blocks[i].z - this.z[v] + blocks[v].z); if (d > this.A.dc.slack || e > this.A.dc.slack + 2.6 || this.flip[i] > .3 || this.flip[j] > .3) { this.dc[u] = 2; this.ev('dc', '浮台相對位移扯斷組串直流電纜，形成開路與對地故障'); } }
  }
  // ---- 火災 ----
  ignite(m, seed) { if (this.fire[m]) return; this.fire[m] = 1; this.burnT[m] = 8 + 5 * this.frag2[m] + (seed ? 7 : 0); }
  startFire(seeds, V, dir, resp, t0 = 0) {
    const { MODS } = this.plant;
    this.t0 = t0; this.phase = 'fire'; this.ft = 0; this.fV = V; this.fdir = dir; this.resp = resp * 60; this.nb = {}; this.burnAcc = 0; this.canLift = false;
    this.pos = []; this.cell = new Map(); for (let m = 0; m < MODS; m++) { if (this.mod[m] === 2 || this.mod[m] === 5) continue; const p = this.pos[m] = this.mpos(m), k = (p[0] / 4 | 0) * 1000 + (p[1] / 4 | 0) + 5e5; (this.cell.get(k) || this.cell.set(k, []).get(k)).push(m); }
    // 火場格網採用事故後的位置。設備只需和附近浮台上的火源核對距離。
    this.index.update(this.x, this.z);
    const byBlock = equipment => {
      const groups = this.plant.blocks.map(() => []);
      equipment.forEach((v, i) => {
        for (const b of this.index.near(v.x, v.z, 11)) groups[b].push(i);
      });
      return groups;
    };
    this.fireInv = byBlock(this.plant.inverters);
    this.fireAcb = byBlock(this.plant.acbs);
    seeds.forEach(m => this.ignite(m, 1)); this.active = seeds.slice();
  }
  neigh(m) {
    if (this.nb[m]) return this.nb[m]; const p = this.pos[m], o = []; const [wx, wz] = this.fdir;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const c = this.cell.get(((p[0] / 4 | 0) + a) * 1000 + (p[1] / 4 | 0) + b + 5e5); if (c) for (const q of c) { if (q === m) continue; const dx = this.pos[q][0] - p[0], dz = this.pos[q][1] - p[1], d = Math.hypot(dx, dz); if (d < 3.9) o.push([q, Math.exp(-(Math.max(d, .8) - 1.7) / 1.0) * (1 + .11 * this.fV * Math.max(-.6, .25 + .75 * (dx * wx + dz * wz) / (d || 1)))]); } }
    return this.nb[m] = o;
  }
  fireStep() {
    const { pondOut } = this.plant;
    const dt = 15, mn = dt / 60; this.ft += dt; this.steps++; const live = [];
    for (const m of this.active) {
      if (this.fire[m] !== 1) continue; this.burnT[m] -= mn;
      for (const [q, f] of this.neigh(m)) if (!this.fire[q]) { if (!this.heat[q]) this.warm.push(q); this.heat[q] += f * mn; }
      if (this.burnT[m] <= 0) this.burnOut(m); else live.push(m);
    }
    this.warm = (this.warm || []).filter(q => { if (this.fire[q]) return false; this.heat[q] *= 1 - .055 * mn; const wet = this.sink[q / 12 | 0] > .4 ? 1.6 : 1, fr = (this.A.module.fr + this.A.float.fr) / 2 * this.wetF; if (this.heat[q] > (7.2 + 5.2 * this.frag[q]) * wet * fr) { this.ignite(q); live.push(q); return false; } return this.heat[q] > .02; });
    // 消防：抵達後逐步撲滅，離岸越遠效率越低
    if (this.ft >= this.resp && live.length) {
      this.ev('fb', `消防抵達。場區內有直流電與水域，須以絕緣水霧或船艇接近，起火模組 ${live.length} 片`, 0);
      const p = this.pos[live[0]], shore = -pondOut(p[0], p[1])[0]; this.burnAcc += mn * (2.4 - clamp(shore / 60, 0, 1) * 1.3) * Math.min(3, .6 + (this.ft - this.resp) / 1200);
      while (this.burnAcc >= 1 && live.length) { this.burnAcc--; const m = live.shift(); this.burnOut(m); this.fire[m] = 2; }
    }
    this.active = live; this.peak = Math.max(this.peak || 0, live.length);
    const n = this.burnt(); if (n >= 12) this.ev('fspread', `火勢沿 HDPE 浮筒與模組背板延燒，已波及 ${n} 片`);
    if (this.steps % 6 === 0) { this.soak(); this.fireCables(); }
    if (!live.length) { this.ev('fout', `火勢熄滅，共燒毀 ${n} 片模組`, 0); this.smoke(); this.phase = 'end'; }
    if (this.ft > 12 * 3600) this.phase = 'end';
  }
  burnt() { const { MODS } = this.plant; let n = 0; for (let m = 0; m < MODS; m++) if (this.fire[m]) n++; return n; }
  burnOut(m) { const seed = this.seedSet?.has(m); this.fire[m] = 2; if (this.mod[m] && this.mod[m] !== 2) this.mod[m] = 0, this.hurtKeep(m); else this.hurt(m, 3, seed ? 1 : 2); this.holeF(m, seed ? 1 : 2); this.ev('melt', '主浮筒熔化失去浮力，燒毀模組開始下沉'); }
  hurtKeep(m) { this.mod[m] = 3; }
  soak() { const { BLOCKS } = this.plant; for (let b = 0; b < BLOCKS; b++) { let n = 0; for (let k = 0; k < 12; k++) n += this.flt[b * 12 + k]; if (n) { this.sink[b] = Math.max(this.sink[b], n / 12 * .85); if (this.sink[b] > .5) for (let k = 0; k < 12; k++) if (this.hurt(b * 12 + k, 1)) this.ev('soak', '浮台單側失去浮力而傾斜，未起火的模組與接頭也泡水'); } } }
  fireCables() {
    const { blocks, inverters, acbs, ISL, unitName, units, moduleUnit } = this.plant;
    for (const m of this.active) {
      const b = m / 12 | 0, B = blocks[b], u = moduleUnit[m]; if (!this.dc[u]) { this.dc[u] = this.seedSet?.has(m) ? 1 : 2; this.ev('fdc', `單元 ${unitName(u)} 組串跳脫，該串 ${units[u].count} 片停止發電`); }
      const owner = inverters[units[u].inv];
      if (B.bz === blocks[owner.b].bz) {
        const col = B.bx >> 1, side = ISL[B.isl].side;
        for (const q of owner.strings) {
          const c = blocks[units[q].a].bx >> 1;
          if (!this.dc[q] && (side > 0 ? c < col : c > col)) {
            this.dc[q] = 2; this.ev('tray', '火勢燒到直流電纜線槽，上游未受火的組串一併停電');
          }
        }
      }
      const p = this.pos[m]; this.fireInv[b].forEach(i => { const v = inverters[i]; if (!this.inv[i] && Math.hypot(v.x - p[0], v.z - p[1]) < 4.2) { this.inv[i] = 2; this.ev('finv' + i, `${v.name} 受輻射熱損壞，所屬 ${v.strings.length} 串停止發電`); } });
      this.fireAcb[b].forEach(i => { const v = acbs[i]; if (!this.acb[i] && Math.hypot(v.x - p[0], v.z - p[1]) < 3.2) { this.acb[i] = 2; this.ev('facb' + i, `${v.name} 燒損，浮島 ${ISL[i].n} 全島停機`); } });
    }
  }
  smoke() { const { MODS } = this.plant; const src = []; for (let m = 0; m < MODS; m++) if (this.fire[m] === 2 && this.pos[m]) src.push(this.pos[m]); if (!src.length) return; const [wx, wz] = this.fdir, L = 6 + Math.min(40, src.length * .35) * (.5 + this.fV / 10); let n = 0; const st = Math.max(1, src.length / 40 | 0); for (let m = 0; m < MODS; m++) { if (this.mod[m] || !this.pos[m]) continue; for (let k = 0; k < src.length; k += st) { const dx = this.pos[m][0] - src[k][0], dz = this.pos[m][1] - src[k][1], a = dx * wx + dz * wz, c = Math.abs(dx * wz - dz * wx); if (a > -3 && a < L && c < 3 + a * .22) { this.soot[m] = 1; n++; break; } } } if (n) this.ev('soot', `下風處 ${n} 片模組受煙燻附著，需清洗與檢測`); }
  // ---- PV Station ----
  // 淹水與地震影響全場，其他岸上事故只影響所屬電站。
  hitSt(k, f, c) {
    const all = this.inc === 'quakeInc' || (this.inc === 'stationInc' && this.P.mode === 'flood');
    for (const state of all ? this.stationStates : [this.st]) {
      const s = state[k]; // [總損壞比例, 其中直接部分]
      if (f > s[0]) { if (c === 1) s[1] += f - s[0]; s[0] = f; }
    }
  }
  stationOutage(single = '全場停機') {
    if (this.stationStates.length === 1) return single;
    const n = this.plant.trunks.filter(t => t.station === this.stationId).length;
    return `第 ${this.stationId + 1} 座電站所接的 ${n} 座浮島停機`;
  }
  targetStation(T) {
    const { blocks, lines, inverters, trunks, stations } = this.plant;
    if (Number.isInteger(T.station) && stations[T.station]) return T.station;
    const island = { module: blocks[T.id / 12 | 0]?.isl, inverter: inverters[T.id]?.isl, line: lines[T.id]?.isl,
      acb: T.id, trunk: T.id }[T.kind];
    if (trunks[island]) return trunks[island].station;
    let nearest = 0, distance = Infinity;
    stations.forEach((station, i) => {
      const p = station[T.id] ?? station.tr, d = Math.hypot(T.x - p.x, T.z - p.z);
      if (d < distance) { nearest = i; distance = d; }
    });
    return nearest;
  }
  oilFire(cause, V, dir) {
    const station = this.plant.stations[this.stationId];
    this.stFire.tr = 1; this.hitSt('tr', 1, cause); const T = station.tr, o = this.A.tr, HR = o.oil ? 15 * Math.min(1.6, o.oil / 1500) * o.burn : 1.2, Q = HR * 300, lim = (this.P.resp ?? 45) > 60 ? 10 : 12.5; this.ev('oil', o.oil ? `變壓器絕緣油起火，防油堤內形成油池火，熱釋放率約 ${HR.toFixed(1)} MW` : '乾式變壓器線圈與樹脂燃燒，沒有油池火，熱釋放率約 1.2 MW', cause);
    for (const k of ['hv', 'lv', 'scada']) { const s = station[k], dx = s.x - T.x, dz = s.z - T.z, r = Math.hypot(dx, dz), q = Q / (4 * Math.PI * r * r) * Math.max(.4, 1 + .09 * V * (dx * dir[0] + dz * dir[1]) / r); this.facts.push([`${s.name}受熱`, `${q.toFixed(1)} kW/m²（損壞門檻 ${lim}）`]); if (q > lim) { this.hitSt(k, 1, 2); this.stFire[k] = 1; this.ev('oil' + k, `${s.name}受輻射熱 ${q.toFixed(1)} kW/m²，超過 ${lim} kW/m² 門檻而燒損`); } else if (q > 5) { this.hitSt(k, .25, 2); this.ev('oil' + k, `${s.name}受熱 ${q.toFixed(1)} kW/m²，外殼與線材局部受損`); } }
  }
  // ---- 事故入口 ----
  start(inc, P, T) {
    this.reset(); this.done = false; this.inc = inc; this.P = P; this.T = T; this.warm = []; this.seedSet = null; this.nCut = 0; this.canLift = false;
    this.stationId = this.targetStation(T);
    this.st = this.stationStates[this.stationId];
    const dir = windTo(P.dir ?? 0); this.dir = dir; this[inc](P, T, dir); if (this.phase === 'idle') this.phase = 'end';
  }
  fireInc(P, T, dir) {
    const { inverters, acbs, trunks, ISL, modName } = this.plant; const station = this.plant.stations[this.stationId];
    this.clock = 'm'; const k = T.kind, W = { dry: [1, '乾燥'], humid: [1.15, '潮濕'], rain: [1.5, '降雨'] }[P.sky || 'dry'], CZ = { arc: '接頭產生直流電弧', hot: '熱斑長期過熱', work: '維修動火火星落下', arson: '人為縱火' }[P.cause || 'arc'], nSeed = P.seeds || 1; this.wetF = W[0]; this.facts.push(['起火原因與天候', `${CZ}，${W[1]}`]); this.facts.push(['風速與風向', `${P.wind} m/s，來自${DIRS[P.dir]}`], ['消防抵達', `${P.resp} 分鐘`]);
    if (k === 'station') { const c = T.id; this.ev('s', `${station[c].name}起火（${CZ}）`, 1, 'T+0'); if (P.sup) { this.hitSt(c, .35, 1); this.ev('sup', '自動滅火系統動作，火勢侷限在起火設備內', 0, 'T+1 分'); this.ev('down', this.stationOutage(`設備受損期間，${this.plant.NISL} 座浮島 ${this.mw} MWp 全場停機`), 2); return; } if (c === 'tr') this.oilFire(1, P.wind, dir); else { this.stFire[c] = 1; this.hitSt(c, 1, 1); if (P.resp > 20) { const o = { lv: 'scada', scada: 'lv', hv: 'tr' }[c]; if (o === 'tr') { this.hitSt('tr', .2, 2); this.ev('x', `火勢持續 ${P.resp} 分鐘，變壓器高壓側套管與電纜受熱損壞`, 2, 'T+20 分'); } else { this.hitSt(o, 1, 2); this.stFire[o] = 1; this.ev('x', `低壓盤與監控設備位於同一機房，火煙與高溫波及${station[o].name}`, 2, 'T+20 分'); } } } this.ev('down', this.stationOutage(`併網點失去電力路徑，${this.plant.NISL} 座浮島 ${this.mw} MWp 全場停機`), 2, 'T+0'); return; }
    if (k === 'trunk') { const t = this.trunk[T.id]; t.s = 1; t.c = 1; t.burn = 1; t.at = T.at; t.len = 20; this.ev('s', `${trunks[T.id].name}短路起火，外被沿線燒損約 20 m`, 1, 'T+0'); this.ev('d', `浮島 ${ISL[T.id].n} 失去輸出路徑，全島 ${this.ikw} kWp 停機`); const n = this.nearMods(T.x, T.z, 4).slice(0, 2).map(a => a[1]); if (n.length) { this.ev('n', '起火點緊鄰浮台，引燃邊緣模組與浮筒'); this.startFire(n, P.wind, dir, P.resp); } return; }
    if (k === 'water' || k === 'line') { this.ev('s', '該處為開放水面，沒有可燃物，火源落水熄滅', 0, 'T+0'); this.verdict = '未成災：水面沒有可燃物。點浮台、電纜、Inverter 或 PV Station 會有不同結果。'; return; }
    if (k === 'bank') { const d = Math.hypot(T.x - station.tr.x, T.z - station.tr.z); this.ev('s', '堤岸雜草起火', 1, 'T+0'); if (d < 26 && ((station.tr.x - T.x) * dir[0] + (station.tr.z - T.z) * dir[1]) / (d || 1) * P.wind > 1.5) { this.hitSt('scada', .4, 2); this.hitSt('hv', .15, 2); this.ev('b', `火線順風推進 ${d.toFixed(0)} m 到達 PV Station 圍籬，電纜溝與通訊線路受熱損壞`, 2, 'T+25 分'); } else { this.ev('b', '草火未順風吹向設備，燒到道路與碎石帶後熄滅', 0, 'T+20 分'); this.verdict = '未波及發電設備。換個風向，或點得更靠近 PV Station，結果會不同。'; } return; }
    let seeds, near; if (k === 'inverter' || k === 'acb') { const v = k === 'acb' ? acbs[T.id] : inverters[T.id]; if (k === 'acb') this.acb[T.id] = 1; else this.inv[T.id] = 1; this.ev('s', `${v.name} 內部元件短路起火`, 1, 'T+0'); if (k === 'acb') this.ev('ad', `浮島 ${ISL[T.id].n} 全島停機`); if (P.sup) { this.ev('sup', '箱內自動滅火裝置動作，沒有延燒到浮台', 0, 'T+1 分'); return; } near = this.nearMods(v.x, v.z, 6); seeds = near.slice(0, 2).map(a => a[1]); }
    else { seeds = [T.id]; for (const [, m] of this.nearMods(T.x, T.z, 26).sort((a, b) => this.frag2[a[1]] - this.frag2[b[1]])) { if (seeds.length >= nSeed) break; if (!seeds.includes(m)) seeds.push(m); } this.ev('s', `${modName(T.id)} ${CZ}，引燃背板與浮筒${nSeed > 1 ? `，同時有 ${seeds.length} 處起火` : ''}`, 1, 'T+0'); this.seedSet = new Set(seeds); }
    this.startFire(seeds, P.wind, dir, P.resp);
  }
  impactInc(P, T, dir) {
    const { BX, BZ, blocks, lines, inverters, acbs, trunks, ISL, unitName, modName, units } = this.plant; const station = this.plant.stations[this.stationId];
    const E0 = .5 * P.mass * P.speed ** 2, sn = P.mode === 'fall' ? Math.sin((P.angle ?? 90) * Math.PI / 180) ** 2 : 1, hd = { hard: 1, wood: .75, soft: .4 }[P.hard || 'hard'], E = E0 * sn * hd, k = T.kind, prot = P.prot, GJ = this.A.module.glass, FJ = this.A.float.punct; if (E !== E0) this.facts.push(['有效能量比例', `${Math.round(sn * hd * 100)}%（角度 ${P.angle ?? 90}°、硬度折減 ${hd}）`]); this.facts.push(['撞擊有效動能', `${E >= 1000 ? (E / 1e3).toFixed(1) + ' kJ' : E.toFixed(0) + ' J'}（½ × ${P.mass} kg ×（${P.speed} m/s）²）`]); this.V = 4; this.clockK = 1;
    if (P.mode === 'drift' && (k === 'station' || k === 'bank')) { this.ev('s', `${P.name}只在水面移動，被堤岸擋下，到不了岸上設備`, 0, 'T+0'); this.verdict = '未造成設備損失：岸上設備請改選墜落類撞擊物。'; return; }
    if (k === 'station') { const s = station[T.id], thr = { hv: 1500, tr: 4000, lv: 1200, scada: 800 }[T.id], f = E > thr * 2 ? 1 : E > thr * .5 ? .45 : E > 100 ? .08 : 0; this.facts.push(['設備外殼耐撞門檻', `約 ${thr.toLocaleString()} J`]); this.hitSt(T.id, f, 1); this.ev('s', f < .1 ? `撞擊${s.name}，外殼輕微凹陷` : `撞擊${s.name}，${f === 1 ? '箱體貫穿、內部元件損毀' : '箱體變形、部分元件受損'}`, 1, 'T+0'); if (f >= .45) { this.ev('d', this.stationOutage('保護電驛跳脫，全場停機')); if (T.id === 'tr' && f === 1) { this.ev('leak', '變壓器油槽破裂，絕緣油流入防油堤'); if (!prot) this.oilFire(2, 4, dir); } } return; }
    if (k === 'bank') { this.ev('s', '落在堤岸或道路，未擊中發電設備', 0, 'T+0'); this.verdict = '未造成設備損失。'; return; }
    if (P.mode === 'fall') {
      if (k === 'inverter' || k === 'acb') { const v = (k === 'acb' ? acbs : inverters)[T.id]; if (E > 150) { (k === 'acb' ? this.acb : this.inv)[T.id] = 1; this.ev('s', `${v.name} 遭墜落物擊中，箱體與散熱模組損壞`, 1, 'T+0'); this.ev('d', k === 'acb' ? `浮島 ${ISL[T.id].n} 全島停機` : `所屬 ${v.strings.length} 串、${v.strings.reduce((n, u) => n + units[u].count, 0)} 片停止發電`); } else this.ev('s', `${v.name} 外殼刮傷，仍可運轉`, 0, 'T+0'), this.verdict = '未造成設備損失：撞擊能量不足以損壞箱體。'; if (E < 3000) return; }
      if (k === 'trunk' && E > 400) { const t = this.trunk[T.id]; t.s = 1; t.c = 1; t.at = T.at; t.len = 12; this.ev('s', `${trunks[T.id].name}被砸斷，需更換約 12 m 並重做接頭`, 1, 'T+0'); this.ev('d', `浮島 ${ISL[T.id].n} 全島停機`); return; }
      const R = Math.max(.3, .22 * Math.cbrt(P.mass)), near = this.nearMods(T.x, T.z, R + 2).map(([d, m]) => [this.rectD(m, T.x, T.z), m]).filter(a => a[0] <= R).sort((a, b) => a[0] - b[0]); this.facts.push(['受力半徑', `${R.toFixed(1)} m`]);
      if (!near.length && this.seen.s) return; if (!near.length) { this.ev('s', '落入水面，未擊中設備，僅產生水波', 0, 'T+0'); this.verdict = '未造成設備損失：落點與最近的模組仍有距離。'; return; }
      const W = near.map(n => Math.exp(-((n[0] / R) ** 2))), S = W.reduce((a, b) => a + b, 0); let g = 0, fl = 0; near.forEach(([d, m], i) => { const e = E * W[i] / S; if (e > GJ) { this.hurt(m, 1, i && d > R * .6 ? 2 : 1); g++; } if (e > FJ) { this.holeF(m, i && d > R * .6 ? 2 : 1); fl++; } });
      const b = near[0][1] / 12 | 0; this.bob[b] = -Math.min(.8, P.mass * P.speed / 6000); this.facts.push(['損壞門檻', `玻璃 ${GJ} J、浮筒破裂 ${FJ.toLocaleString()} J（每片）`]);
      if (!g) { this.ev('s', `玻璃未破裂，能量低於 ${GJ} J 門檻`, 0, 'T+0'); this.verdict = '未造成可見損壞，仍建議以 EL 影像檢查隱裂。'; return; }
      this.ev('s', `擊中 ${modName(near[0][1])}，${g} 片玻璃破裂${fl ? `，${fl} 組浮筒破裂進水` : ''}`, 1, 'T+0'); if (fl) this.ev('fl', '破裂浮筒進水，浮台局部下沉並牽引相鄰浮台', 2, 'T+2 分'); this.afterBreak(prot, near[0][1], dir); this.phase = this.phase === 'fire' ? 'fire' : 'mech'; this.end = 5; return;
    }
    // 水平漂撞：沿水面推進，撞上最近的外緣
    let best = null, bd = 1e9; const cx = T.x, cz = T.z; for (const i of this.index.edge) { const B = blocks[i]; for (const [nx, nz, ok, w] of [[0, -1, B.bz === 0, 7], [0, 1, B.bz === BZ - 1, 7], [-1, 0, B.bx === 0, 1.7], [1, 0, B.bx === BX - 1, 1.7]]) if (ok) { const ex = B.x + nx * (3 * PX + PER), ez = B.z + nz * (PZ + PER), t = nx ? clamp(cz - ez, -w, w) : clamp(cx - ex, -w, w), px = ex + (nx ? 0 : t), pz = ez + (nx ? t : 0), d = Math.hypot(px - cx, pz - cz); if (d < bd) { bd = d; best = { b: i, nx, nz, px, pz }; } } }
    this.hitAt = best; const vb = P.mass * P.speed / (M * 3 + P.mass), Fk = Math.sqrt(2 * E * 1.5e5); this.facts.push(['接觸尖峰力', `約 ${(Fk / 1e3).toFixed(0)} kN`]); const near = this.nearMods(best.px, best.pz, 9), lost = Math.min(near.length, E < 250 ? 0 : 1 + Math.floor(E / (1400 * FJ / 2200)));
    const B = blocks[best.b]; this.ev('s', `${P.name}從水面撞上浮島 ${ISL[B.isl].n} 外緣（單元 ${unitName(B.unit)}）`, 1, 'T+0');
    for (let i = 0; i < lost; i++) { this.hurt(near[i][1], 1, 1); if (i < lost * .6) this.holeF(near[i][1], 1); }
    if (E > 8000) for (const s of [-1, 1]) { const j = lines.findIndex(l => l.b === best.b && Math.sign(l.lx * best.nz + l.lz * best.nx) === s); if (j >= 0) this.cutLine(j, 1); }
    const iv = this.nearInv(best.px, best.pz); if (iv[1] < 3.2 && E > 800) { this.inv[iv[0]] = 1; this.ev('iv', `${inverters[iv[0]].name} 平台受撞，設備損壞`, 1); }
    this.vx[best.b] -= best.nx * vb * 2.2; this.vz[best.b] -= best.nz * vb * 2.2; if (lost) { this.ev('g', `${lost} 片模組破裂，外緣浮筒變形`, 1); this.afterBreak(prot, near[0][1], dir); } else { this.verdict = '撞擊能量由浮筒彈性變形吸收，未見模組破裂。'; }
    if (this.phase !== 'fire') { this.phase = 'mech'; this.end = 8; }
  }
  afterBreak(prot, m, dir) {
    const { MODS, unitName, moduleUnit } = this.plant;
    const set = new Set(); for (let i = 0; i < MODS; i++) if (this.mod[i] === 1) set.add(moduleUnit[i]); this.wet = set;
    this.ev('iso', `玻璃破裂處受潮，對地絕緣下降，${set.size} 串組串須隔離（${[...set].slice(0, 3).map(unitName).join('、')}${set.size > 3 ? ' 等' : ''}）`, 2, 'T+1 分');
    if (!prot) { this.ev('arc', '接地故障偵測未動作，直流電弧持續並引燃浮筒', 2, 'T+8 分'); this.phase = 'fire'; this.startFire([m], 4, dir, 45, 480); }
  }
  typhoonInc(P, T, dir) {
    this.V = P.wind; this.lineK = P.lineK / 100; this.canLift = true; this.core = [T.x, T.z]; this.phase = 'storm'; this.pkS = (P.dur ?? 2.5) * 5; this.end = 18 + this.pkS; this.clockK = 720; this.post = P.post; this.gustA = (P.gust ?? 9) / 100; this.turn = P.turn || 0; this.levelT = P.surge || 0; this.facts.push(['強風持續', `${P.dur ?? 2.5} 小時，陣風變動 ±${P.gust ?? 9}%`]); if (this.turn) this.facts.push(['風向轉變', `順時針轉 ${this.turn} 度`]); if (this.levelT) this.facts.push(['暴雨水位上升', `${this.levelT.toFixed(1)} m`]);
    this.ev('s', `${P.wind} m/s（${beaufort(P.wind)}）強風來自${DIRS[P.dir]}，點選處為陣風最強區`, 1, 'T+0');
  }
  mooringInc(P, T, dir) {
    const { lines, ISL } = this.plant;
    this.V = P.wind; this.lineK = P.lineK / 100; this.phase = 'mech'; this.end = 18; this.clockK = 60; this.canLift = P.wind > 32; this.levelT = P.surge || 0; const [k] = this.nearLine(T.x, T.z), l0 = lines[k], g = lines.map((l, i) => i).filter(i => lines[i].isl === l0.isl && lines[i].side === l0.side).sort((a, b) => Math.hypot(lines[a].ax - l0.ax, lines[a].az - l0.az) - Math.hypot(lines[b].ax - l0.ax, lines[b].az - l0.az)).slice(0, P.n);
    g.forEach(i => this.cutLine(i, 1)); this.ev('s', `浮島 ${ISL[l0.isl].n} ${l0.side}側 ${g.length} 組繫固失效（${{ rust: '腐蝕與磨耗', pull: '錨塊拔出', cut: '人為剪斷', ship: '船錨拉扯' }[P.why || 'rust']}）`, 1, 'T+0');
  }
  cableInc(P, T, dir) {
    const { inverters, acbs, trunks, ISL, unitName, units, moduleUnit } = this.plant;
    let k = T.kind, S = { fresh: [1, '淡水'], brack: [2, '半鹹水'], sea: [5, '海水'] }[P.salt || 'fresh'], R = +(P.riso / S[0]).toPrecision(2); this.facts.push(['對地絕緣電阻', `${P.riso} kΩ，${S[1]}修正後 ${R} kΩ（跳脫門檻 50 kΩ）`]); const I = 1200 / R; this.facts.push(['對地漏電流', `${I >= 1000 ? (I / 1000).toFixed(1) + ' A' : I.toFixed(0) + ' mA'}（1,200 V 直流）`]);
    if (k === 'station') { if (R > 50) { this.ev('s', 'PV Station 電纜絕緣偏低，僅發出警報', 0, 'T+0'); this.verdict = '尚未跳脫，屬於預警狀態。'; return; } this.hitSt('lv', .2, 1); this.ev('s', '低壓電纜終端受潮，發生對地故障', 1, 'T+0'); if (P.prot) this.ev('d', this.stationOutage('低壓總開關跳脫，全場停機')); else { this.hitSt('lv', 1, 2); this.stFire.lv = 1; this.hitSt('scada', .5, 2); this.ev('d', this.stationOutage('保護未動作，低壓盤產生電弧燒毀，並波及監控設備，全場停機')); } return; }
    let tr = null; if (k === 'trunk') tr = [T.id, 0, T.at]; else if (k === 'acb') tr = [T.id, 0, 0]; else if (k === 'water' || k === 'line' || k === 'bank') tr = this.nearTrunk(T.x, T.z);
    if (tr) { const s = tr[0], t = this.trunk[s]; if (R > 50) { this.ev('s', `${trunks[s].name}絕緣偏低，僅發出警報`, 0, 'T+0'); this.verdict = '尚未跳脫。建議排定停電並重做接頭。'; return; } t.s = 1; t.c = 1; t.at = tr[2]; t.len = 10; this.ev('s', `${trunks[s].name}防水接頭進水，對地故障`, 1, 'T+0'); this.ev('d', `匯流箱斷路器跳脫，浮島 ${ISL[s].n} 全島 ${this.ikw} kWp 停機`); if (!P.prot) { t.burn = 1; t.len = 20; this.acb[s] = 2; this.ev('arc', '斷路器未動作，電弧沿外被燒損約 20 m，匯流箱同時燒毀'); const p = acbs[s], n = this.nearMods(p.x, p.z, 6).slice(0, 2).map(a => a[1]); this.startFire(n, 4, dir, 45, 300); } return; }
    let m = T.id; if (k === 'inverter') { const v = inverters[T.id]; m = units[v.strings[0]].start; } const u = moduleUnit[m], inv = units[u].inv;
    if (R > 50) { this.ev('s', `單元 ${unitName(u)} 絕緣偏低，${inverters[inv].name} 發出警報`, 0, 'T+0'); this.verdict = '尚未跳脫，屬於預警狀態。'; return; }
    const us = [u]; for (const [, q] of this.nearMods(T.x, T.z, 60)) { if (us.length >= (P.n || 1)) break; const v = moduleUnit[q]; if (!us.includes(v)) us.push(v); } us.forEach(v => this.dc[v] = 1); const more = us.length > 1; this.ev('s', `單元 ${unitName(u)}${more ? ` 等 ${us.length} 串` : ''}的直流接頭進水，對地絕緣降到 ${R} kΩ`, 1, 'T+0'); this.ev('t', `${inverters[inv].name} 接地保護跳脫，暫時停機，隔離 ${us.length} 串故障組串後其餘恢復`, 2, 'T+1 秒');
    if (!P.prot) { this.ev('arc', '接地保護未動作，第二點接地後形成迴路，電弧引燃浮筒', 2, 'T+5 分'); this.startFire([m], 4, dir, 45, 300); }
  }
  lightningInc(P, T, dir) {
    const { inverters, trunks, ISL, units, moduleUnit } = this.plant; const station = this.plant.stations[this.stationId];
    const I = P.kA, spd = P.spd, k = T.kind; const NS = P.strokes || 1, RG = P.ground || 10, MK = this.A.module.kv; this.facts.push(['雷電流', `${I} kA，${NS} 次雷擊`], ['接地電阻', `${RG} Ω`]); const di = I * 1e3 / 2e-6, vind = r => 2e-7 * 28 * Math.log((r + 1) / r) * di / 1e3; // kV
    this.ev('s', `${I} kA 雷擊落在${T.name}`, 1, 'T+0'); const direct = k === 'module' ? T.id : -1; let n = 0;
    if (direct >= 0) { const r = .8 + I / 45; for (const [d, m] of this.nearMods(T.x, T.z, r)) { this.hurt(m, m === direct ? 3 : 1, m === direct ? 1 : 2); if (m === direct) this.holeF(m, 1); n++; } this.ev('m', `雷擊點 ${n} 片模組貫穿或爆裂`, 1); const u = moduleUnit[direct]; this.dc[u] = 1; }
    let sg = 0; const us = new Set(); for (const [d, m] of this.nearMods(T.x, T.z, 60)) if (vind(Math.max(d, 1)) > MK) { if (this.hurt(m, 4, 2)) { sg++; us.add(moduleUnit[m]); } } if (sg) this.ev('sg', `感應突波超過模組耐壓 ${MK} kV，${sg} 片旁路二極體擊穿，波及 ${us.size} 串`);
    const lim = this.A.inv.kv * (spd ? 1 : .43) * (1 - .07 * (NS - 1)); let c = 0, far = 0; inverters.forEach((v, i) => { const d = Math.max(1, Math.hypot(v.x - T.x, v.z - T.z)), own = direct >= 0 && units[moduleUnit[direct]].inv === i, cond = own ? I * .1 : 0, V = vind(d); if (k === 'inverter' && T.id === i || V > lim || cond > (spd ? 12.5 : 2)) { this.inv[i] = k === 'inverter' && T.id === i ? 1 : 2; c++; far = Math.max(far, d); } });
    this.facts.push(['20 m 外感應電壓', `${vind(20).toFixed(1)} kV`], ['Inverter 承受上限', `${lim.toFixed(1)} kV（突波保護器${spd ? '正常' : '失效'}）`]); if (c) this.ev('iv', `突波沿直流電纜侵入，${c} 台 Inverter 損壞，最遠 ${far.toFixed(0)} m`); else this.ev('iv', '突波保護器洩放電流，Inverter 未損壞', 0);
    if (k === 'acb') this.acb[T.id] = 1; if (k === 'trunk') { const t = this.trunk[T.id]; t.s = 1; t.c = 1; t.at = T.at; t.len = 15; this.ev('tk', `${trunks[T.id].name}絕緣貫穿，浮島 ${ISL[T.id].n} 停機`, 1); }
    if (k === 'station') { this.hitSt(T.id, spd ? .35 : 1, 1); this.ev('st', `${station[T.id].name}受直擊雷損壞，${this.stationOutage()}`, 1); if (T.id !== 'scada') { this.hitSt('scada', spd ? .3 : 1, 2); this.ev('sc', '地電位升高，監控與通訊設備受損'); } }
    else if (I * (spd ? .4 : 1) * RG / 10 > 60) { this.hitSt('scada', spd ? .2 : .6, 2); this.ev('sc', '接地網電位升高，岸上監控與通訊模組受損'); }
    if (direct >= 0 && I > 120) { this.ev('fi', '直擊點殘留電弧引燃浮筒', 2, 'T+2 分'); this.startFire([direct], 6, dir, 45, 120); }
    if (!c && !n && !sg && k !== 'station' && k !== 'trunk' && k !== 'acb' && !this.st.scada[0]) this.verdict = '雷擊點離設備夠遠，突波低於耐壓，未造成設備損失。';
  }
  stationInc(P, T, dir) {
    const { POND } = this.plant; const station = this.plant.stations[this.stationId];
    if (P.mode === 'flood') {
      const h = P.depth; this.levelT = POND.free + h; this.lineK = 1; this.V = 12; this.facts.push(['場區淹水深度', `${h.toFixed(1)} m`], ['淹水持續', `${P.hours ?? 6} 小時`], ['蓄水池水位上升', `${(POND.free + h).toFixed(1)} m`]); this.ev('s', `水位越過堤頂，PV Station 淹水 ${h.toFixed(1)} m`, 1, 'T+0'); let n = 0;
      for (const [k, s] of Object.entries(station)) { const bs = this.A[k].base, o = h - bs; if (o > 0) { n++; this.hitSt(k, Math.min(1, (k === 'tr' ? .3 : .55) + o * .7 + Math.min(.25, (P.hours ?? 6) / 100)), 1); this.ev('w' + k, `${s.name} 的帶電部位（離地 ${bs} m）泡水${k === 'tr' ? '，絕緣油混水' : '，絕緣失效'}`, 1); } else this.ev('w' + k, `${s.name} 的帶電部位離地 ${bs} m，未泡水`, 0); }
      if (n) { this.ev('d', `全場 ${this.mw} MWp 停機，浮島本身多半完好但電送不出去`); if (!P.prot && (this.st.hv[0] || this.st.lv[0])) { this.hitSt('hv', 1, 2); this.hitSt('lv', 1, 2); this.ev('arc', '淹水前未停電，帶電泡水造成相間短路與電弧爆炸'); if (this.st.tr[0] || h > .8) this.hitSt('tr', .8, 2); } } else this.verdict = '水深未達任何設備的帶電高度，設備未受損。';
      this.phase = 'mech'; this.end = 6; this.clockK = 600; return;
    }
    this.ev('s', '變壓器繞組絕緣劣化，發生層間短路與內部電弧', 1, 'T+0'); this.hitSt('tr', 1, 1);
    if (P.prot) { this.ev('p', '布氏電驛與差動保護動作，80 毫秒內切離', 0, 'T+0.1 秒'); this.ev('d', this.stationOutage('變壓器需更換，全場停機，其他設備未受波及')); } else { this.ev('p', '保護未動作，油槽壓力上升而破裂', 2, 'T+2 秒'); this.oilFire(2, P.wind ?? 5, dir); this.ev('d', this.stationOutage()); }
  }
  quakeInc(P, T, dir) {
    const { trunks } = this.plant; const station = this.plant.stations[this.stationId];
    const g = P.pga, an = P.anchor; this.core = [T.x, T.z]; this.V = 3; this.phase = 'mech'; this.end = Math.min(60, P.dur) + 5; this.clockK = 1; this.shk = { a: g, T: P.period, dur: Math.min(60, P.dur) }; this.lineK = P.liq ? .6 : 1;
    this.facts.push(['地表加速度', `${g} g，主要週期 ${P.period} 秒`]); this.ev('s', `地震開始搖晃，地表加速度 ${g} g，池水帶動浮島擺盪`, 1, 'T+0');
    if (P.liq) this.ev('liq', '池底與堤岸土壤液化，錨定容量降到六成', 1, 'T+5 秒'); const th = an ? { hv: .6, tr: .5, lv: .7, scada: .5 } : { hv: .35, tr: .25, lv: .4, scada: .3 };
    for (const k in th) if (g > th[k]) { const f = clamp(.3 + (g - th[k]) / th[k] * 1.1, 0, 1); this.hitSt(k, Math.round(f * 20) / 20, 1); this.ev('q' + k, `${station[k].name}${k === 'tr' ? f > .8 ? '傾倒，套管與油槽破裂' : '套管破裂、基座位移' : '移位，內部元件與接線受損'}`, 1, 'T+8 秒'); }
    if (g > .45 && P.liq) trunks.forEach((t, s) => { const c = this.trunk[s]; c.s = 1; c.c = 1; c.at = .94; c.len = 15; }), this.ev('levee', '堤岸滑動下陷，上岸段電纜全部拉斷', 1, 'T+12 秒'); if (['hv', 'tr', 'lv'].some(k => this.st[k][0] >= .2)) this.ev('down', `PV Station 失去功能，${this.mw} MWp 全場停機`, 2, 'T+12 秒');
    if (this.st.tr[0] > .8 && !P.prot) this.oilFire(2, 4, dir);
  }
  hailInc(P, T, dir) {
    const m = 900 * Math.PI / 6 * (P.dia / 1000) ** 3, v = 23 * Math.sqrt(P.dia / 25), E = .5 * m * v * v, J = this.A.module.glass; this.dir = dir; this.facts.push(['最大冰雹', `直徑 ${P.dia} mm、${(m * 1000).toFixed(0)} g、落速 ${v.toFixed(0)} m/s`], ['單顆動能', `${E.toFixed(1)} J（玻璃耐撞 ${J} J）`]); let n = 0, mic = 0;
    for (const [d, i] of this.nearMods(T.x, T.z, P.rad)) { const hit = 1 - Math.exp(-P.dens * MOD.area * Math.exp(-2 * (d / P.rad) ** 2)); if (this.frag2[i] > hit) continue; const e = E * (.85 + .3 * this.frag2[i]), j = J * (.6 + .8 * this.frag[i]); if (e > j) { this.hurt(i, 1, 1); n++; } else if (e > j * .45) mic++; }
    this.ev('s', `冰雹落在 ${P.rad} m 半徑內，最大直徑 ${P.dia} mm`, 1, 'T+0'); if (mic) { this.facts.push(['疑似隱裂', `${mic} 片，須以 EL 影像確認`]); this.ev('mic', `另有 ${mic} 片外觀完好但可能隱裂，未計入金額`, 0, 'T+10 分'); }
    if (!n) { this.verdict = mic ? '玻璃未破裂，但部分模組可能隱裂，建議以 EL 影像檢查。' : '未造成設備損失：冰雹能量低於玻璃耐撞能量，或範圍內沒有模組。'; return; } this.ev('g', `${n} 片模組玻璃破裂`, 1, 'T+10 分'); let first = -1; for (const [, i] of this.nearMods(T.x, T.z, P.rad)) if (this.mod[i] === 1) { first = i; break; } this.afterBreak(P.prot, first, dir); if (this.phase !== 'fire') { this.phase = 'mech'; this.end = 2; this.V = 10; }
  }
  theftInc(P, T, dir) {
    const { trunks, ISL, moduleUnit } = this.plant;
    const us = [], md = this.nearMods(T.x, T.z, 400); for (const [, m] of md) { if (us.length >= P.n) break; const u = moduleUnit[m]; if (!us.includes(u)) us.push(u); } us.forEach(u => this.dc[u] = 1); const st = md.slice(0, P.mods).map(a => a[1]); st.forEach(m => this.hurt(m, 5, 1));
    this.ev('s', `夜間遭侵入，剪走 ${us.length} 串直流電纜${st.length ? `，拆走 ${st.length} 片模組` : ''}`, 1, 'T+0'); if (P.len > 0) { const [s, , at] = T.kind === 'trunk' ? [T.id, 0, T.at] : this.nearTrunk(T.x, T.z), t = this.trunk[s]; t.s = 1; t.c = 1; t.at = at; t.len = Math.min(P.len, trunks[s].len); this.ev('t', `${trunks[s].name}遭剪斷 ${t.len} m，浮島 ${ISL[s].n} 全島 ${this.ikw} kWp 停機`, 1, 'T+15 分'); }
    this.facts.push(['發現時間', `${P.find} 小時後`]); this.ev('f', `${P.find} 小時後由發電量異常發現，期間相關組串沒有發電`, 2, `T+${P.find} 時`); if (!P.prot && us.length) { const m = md.find(a => this.mod[a[1]] !== 5 && us.includes(moduleUnit[a[1]])); if (m) { this.ev('arc', '日出後斷口仍帶電，接觸浮台金屬件產生電弧並起火', 2); this.startFire([m[1]], 4, dir, 45, P.find * 3600); } }
  }
  drawInc(P, T, dir) {
    const { BLOCKS, blocks, POND } = this.plant;
    const R = rng(911), u = P.uneven / 100; this.V = P.wind; this.levelT = Math.min(-.01, P.remain - POND.depth); this.bed = blocks.map(b => u * (Math.exp(-((b.x - T.x) ** 2 + (b.z - T.z) ** 2) / 968) + .55 * R())); this.gr = new Uint8Array(BLOCKS); this.phase = 'mech'; this.end = 9; this.clockK = 1600;
    this.facts.push(['剩餘水深', `${P.remain.toFixed(1)} m（原水深 ${POND.depth} m）`], ['池底高低差', `${P.uneven} cm，點選處淤積最高`]); this.ev('s', `蓄水池水位下降，剩餘水深 ${P.remain.toFixed(1)} m，繫纜全部鬆弛`, 1, 'T+0');
  }
  ground() { const { BLOCKS, pins, POND } = this.plant; // 水位過低時浮台落在池底，高低差拉扯連接件
    if (this.steps % 10) return; const y = this.gy || (this.gy = new Float64Array(BLOCKS)); let n = 0; for (let i = 0; i < BLOCKS; i++) { const b = -POND.depth + this.bed[i] + .16; this.gr[i] = b > this.level ? 1 : 0; n += this.gr[i]; y[i] = Math.max(b, this.level); } this.grounded = Math.max(this.grounded, n); if (n) this.ev('gd', '浮台開始觸底，淤積較高處先受力', 1);
    for (let k = 0; k < pins.length; k++) if (this.pinOk[k]) { const p = pins[k], d = Math.abs(y[p.a] - y[p.b]), lim = (p.cap > 3e4 ? .13 : .2) * Math.sqrt(this.pinK); if (d > lim) { this.cutPin(k, 1); this.smash(p.a, .12 + (d - lim) * 2, 1); this.smash(p.b, .12 + (d - lim) * 2, 1); this.ev('bend', '相鄰浮台高低差過大，連接件折斷，模組扭曲破裂'); for (const b of [p.a, p.b]) for (let j = 0; j < 12; j++) if (this.frag2[b * 12 + j] < (d - lim) * 1.5) this.holeF(b * 12 + j, 1); } }
  }
  // ---- 推進 ----
  step() {
    const { BLOCKS, moduleUnit, unitName } = this.plant;
    if (this.done) return;
    if (this.phase === 'storm' || this.phase === 'mech') {
      this.mech(this.phase === 'storm'); if (this.t >= this.end) {
        if (this.phase === 'storm') { let n = 0, best = -1, bs = 0; for (let i = 0; i < BLOCKS; i++) if (this.stack[i] > 0) { n++; if (this.stack[i] >= bs) { bs = this.stack[i]; best = i; } } this.piled = n; this.ev('calm', '風勢減弱，進入災後階段', 0); if (this.post && n >= 6) { const c = this.parent[best] >= 0 ? this.parent[best] : best; let s = -1; for (const b of [c, best]) for (let k = 0; k < 12 && s < 0; k++) if (this.mod[b * 12 + k] !== 2 && this.mod[b * 12 + k] !== 5) s = b * 12 + k; if (s < 0) { this.phase = 'end'; return this.finish(); } const lab = this.t * this.clockK; this.ev('refire', `日照恢復後，堆疊模組仍帶電，破損電纜短路起火（單元 ${unitName(moduleUnit[s])}）`); this.startFire([s], 5, this.dir, 60, lab); return; } } this.phase = 'end';
      }
    } else if (this.phase === 'fire') this.fireStep();
    if (this.phase === 'end') this.finish();
  }
  run() { let n = 0; while (!this.done && n++ < 60000) this.step(); }
  finish() {
    this.done = true; const cut = this.ln.filter(l => !l.ok).length;
    if (this.inc === 'quakeInc') { this.facts.push(['繫纜最大使用率', `${this.maxU > 1 ? '超過 100%' : Math.round(this.maxU * 100) + '%'}`], ['浮島最大位移', `${this.maxShift.toFixed(1)} m`], ['失效繫固', `${cut} / ${this.ln.length} 組`]); if (!cut && !this.seen.sep) this.ev('okq', `浮島隨水波擺盪 ${this.maxShift.toFixed(1)} m 後回復，繫固未斷裂`, 0); if (!cut && !this.seen.sep && !Object.values(this.st).some(v => v[0]) && !this.trunk.some(t => t.s)) this.verdict = '震度未達設備損壞門檻，未造成設備損失。'; }
    if (this.inc === 'drawInc') { const n = this.pinOk.filter(v => !v).length; this.facts.push(['觸底浮台', `${this.grounded} / ${this.plant.BLOCKS} 塊`], ['撕裂的連接點', `${n} 處`]); if (!this.grounded) this.verdict = '剩餘水深仍足夠，浮台沒有觸底，未造成設備損失。'; else if (!n && !cut) this.verdict = '浮台觸底，但池底高低差在連接件容許範圍內，未造成設備損失。'; }
    if (['typhoonInc', 'mooringInc'].includes(this.inc)) {
      this.facts.push(['設計風壓（½ρV²）', `${Math.round(.5 * RHO * this.V ** 2).toLocaleString()} Pa`], ['繫纜最大使用率', `${this.maxU > 1 ? '超過 100%' : Math.round(this.maxU * 100) + '%'}（單組容量 ${(this.lineCap * this.lineK / 1e3).toFixed(0)} kN）`], ['最大位移', `${this.maxShift.toFixed(1)} m`], ['失效繫固', `${cut} / ${this.ln.length} 組`]);
      if (this.piled) this.facts.push(['堆疊浮台', `${this.piled} 塊`]); if (!cut && !this.seen.flip) { this.verdict = '繫固與連接件都在容量內，浮島位移後回復，未造成損壞。'; this.ev('okk', `繫纜最大使用率 ${Math.round(this.maxU * 100)}%，未斷裂`, 0); }
      else if (this.inc === 'mooringInc' && cut <= this.P.n && !this.seen.sep) this.ev('hold', `剩餘繫纜承接載重，最大使用率 ${Math.round(this.maxU * 100)}%，浮島偏移 ${this.maxShift.toFixed(1)} m 後穩定`, 0);
    }
    if (this.inc === 'stationInc' && this.P.mode === 'flood') this.ev('ten', `水位上升使繫纜最大使用率達 ${Math.round(this.maxU * 100)}%`, this.maxU > 1 ? 2 : 0);
    if (this.verdict && ['stationInc', 'drawInc'].includes(this.inc) && this.bill().length) this.verdict = this.inc === 'drawInc' ? '浮台沒有觸底，但繫固或連接件強度不足，風力仍造成局部損壞。' : '岸上設備沒有泡水，但水位上升使繫纜過度拉伸，造成部分繫固失效。';
    this.elec = this.electrical();
  }
  electrical() {
    const { MODS, UNITS, trunks, units, moduleUnit } = this.plant;
    const down = this.stationStates.map(st => ['hv', 'tr', 'lv'].some(k => st[k][0] >= .2));
    const stDown = down.some(Boolean), off = new Uint8Array(UNITS); let bad = 0;
    for (let u = 0; u < UNITS; u++) if (this.dc[u]) off[u] = 1;
    for (let m = 0; m < MODS; m++) if (this.mod[m]) off[moduleUnit[m]] = 1;
    for (let u = 0; u < UNITS; u++) { if (off[u]) bad++; else { const { isl: s, inv } = units[u]; if (down[trunks[s].station] || this.trunk[s].s || this.acb[s] || this.inv[inv]) off[u] = 2; } }
    let n = 0, panels = 0;
    for (let u = 0; u < UNITS; u++) if (off[u]) { n++; panels += units[u].count; }
    return { off, n, panels, bad, idle: n - bad, stDown };
  }
  // ---- PD 金額：回傳 [{k, d, c}]，d 直接、c 連帶數量 ----
  bill() {
    const { BLOCKS, MODS, pins } = this.plant;
    const q = {}, add = (k, c, n = 1) => { if (!n) return; (q[k] || (q[k] = [0, 0]))[c === 1 ? 0 : 1] += n; };
    let nm = 0; for (let m = 0; m < MODS; m++) { if (this.mod[m]) { add('module', this.modC[m]); add('labor', this.modC[m]); if (this.mod[m] !== 5) add('debris', this.modC[m]); nm++; } if (this.flt[m]) add('float', this.fltC[m]); if (this.soot[m] && !this.mod[m]) add('clean', 2); }
    for (let b = 0; b < BLOCKS; b++) if (this.flip[b] > .5) add('walk', this.flipC[b], 12); else { let f = 0, d = 0; for (let k = 0; k < 12; k++) if (this.fire[b * 12 + k]) { f++; if (this.seedSet?.has(b * 12 + k)) d++; } add('walk', 2, f - d); add('walk', 1, d); }
    let p = 0; for (let k = 0; k < pins.length; k += 2) if (!this.pinOk[k] || !this.pinOk[k + 1]) { p++; add('hw', this.pinC[k] || this.pinC[k + 1]); }
    this.ln.forEach(l => { if (!l.ok) add('moor', l.c); }); this.dc.forEach(c => { if (c) add('dc', c); }); this.trunk.forEach(t => { if (t.s) add('trunk', t.c, t.len); });
    this.inv.forEach(c => { if (c) add('inv', c); }); this.acb.forEach(c => { if (c) add('acb', c); });
    for (const k in this.st) {
      let direct = 0, consequential = 0;
      for (const state of this.stationStates) {
        const [a, d] = state[k];
        direct += Math.round(d * 100);
        consequential += Math.round((a - d) * 100);
      }
      add(k, 1, direct / 100); add(k, 2, consequential / 100);
    }
    const water = nm || this.ln.some(l => !l.ok) || this.trunk.some(t => t.s) || p || this.inv.some(c => c) || this.acb.some(c => c); if (water) add('mob', 2, 1);
    return Object.entries(q).map(([k, v]) => ({ k, d: v[0], c: v[1] }));
  }
  counts() { const { MODS } = this.plant; const c = [0, 0, 0, 0, 0, 0]; for (let m = 0; m < MODS; m++) c[this.mod[m]]++; return c; }
}
