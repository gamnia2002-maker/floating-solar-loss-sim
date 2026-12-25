// 理賠試算：四維損失分類、PD 自負額與 BI 等待期。純計算，只讀取模擬狀態，不依賴畫面
import { MOD, modLocal } from './plant.js';
import { cost, kwp, stringKw, total } from './assets.js';

export const NOTICE = { zh: '各維度獨立呈現，不可直接相加', en: 'Each dimension is reported independently and must not be summed.' };
export const DISCLAIMER = { zh: '示範假設參數，不代表實際保險賠款', en: 'Illustrative assumptions only; not actual insurance indemnity.' };
export const AUTHOR = 'Gary Chen';

// ---- 輸入防護 ----
export const LIMITS = { money: 1e12, days: 3650, pct: 100 };
export const DEFAULTS = Object.freeze({ dedMode: 'fixed', dedFixed: 500000, dedPct: 5, waitDays: 7, repairDays: 30, dailyRevenue: null });
export const SUN_HOURS = 3.5, TARIFF = 4.5; // 推算每日營收用的示範假設：等效日照時數、每度電價（元）
// 轉成 0 到上限之間的有限數值；無法解讀的輸入（空字串、NaN、正負 Infinity、非數值）回傳 d
export function safe(v, d = 0, hi = LIMITS.money) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/,/g, '')) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(0, n)) : d;
}
// 沒有這個欄位時用預設值，有欄位但無法解讀時視為 0。每日營收留空代表自動推算
export function fixInputs(p) {
  const q = p && typeof p === 'object' ? p : {}, get = (k, hi) => q[k] === undefined || q[k] === null ? DEFAULTS[k] : safe(q[k], 0, hi);
  return {
    dedMode: q.dedMode === 'pct' ? 'pct' : 'fixed', dedFixed: get('dedFixed', LIMITS.money), dedPct: get('dedPct', LIMITS.pct),
    waitDays: get('waitDays', LIMITS.days), repairDays: get('repairDays', LIMITS.days), dailyRevenue: safe(q.dailyRevenue, null),
  };
}
export const autoRevenue = kw => Math.round(safe(kw) * SUN_HOURS * TARIFF);

// 淨 PD：自負額最多扣到毛 PD 為止，不會出現負數
export function pdNet(gross, inputs) {
  const p = fixInputs(inputs), g = safe(gross, 0, Number.MAX_SAFE_INTEGER), deductible = p.dedMode === 'pct' ? g * p.dedPct / 100 : p.dedFixed, applied = Math.min(g, deductible);
  return { gross: g, mode: p.dedMode, fixed: p.dedFixed, pct: p.dedPct, deductible, applied, net: Math.max(0, g - applied) };
}
// 淨 BI：等待期最多扣到修復停機天數為止，可計天數不會出現負數
export function biNet(kw, inputs) {
  const p = fixInputs(inputs), auto = autoRevenue(kw), rate = p.dailyRevenue ?? auto, waited = Math.min(p.waitDays, p.repairDays), days = Math.max(0, p.repairDays - p.waitDays);
  return { unavailableKw: safe(kw), repairDays: p.repairDays, waitDays: p.waitDays, payableDays: days, dailyRevenue: rate, autoRevenue: auto, isAuto: p.dailyRevenue === null, gross: p.repairDays * rate, waiting: waited * rate, net: days * rate };
}

// ---- 模組與設備的原始位置 ----
const home = (blocks, m) => { const b = blocks[m / 12 | 0], [lx, lz] = modLocal(m % 12); return [b.x + lx, b.z + lz]; };
const eachNear = ({ blocks, MODS }, x, z, r, f) => { for (let m = 0; m < MODS; m++) { const p = home(blocks, m), d = Math.hypot(p[0] - x, p[1] - z); if (d <= r) f(m, d); } };
const moved = (sim, b) => Math.hypot(sim.x[b] - sim.plant.blocks[b].x, sim.z[b] - sim.plant.blocks[b].z);
const count = a => { let n = 0; for (const v of a) if (v) n++; return n; };

// 冰雹隱裂：引擎只輸出片數，這裡以同一組公式還原是哪幾片，單元測試會核對兩邊片數一致
export function microCracks(sim) {
  const out = new Uint8Array(sim.plant.MODS); if (sim.inc !== 'hailInc') return out;
  const { P, T } = sim, m = 900 * Math.PI / 6 * (P.dia / 1000) ** 3, v = 23 * Math.sqrt(P.dia / 25), E = .5 * m * v * v, J = sim.A.module.glass;
  eachNear(sim.plant, T.x, T.z, P.rad, (i, d) => {
    const hit = 1 - Math.exp(-P.dens * MOD.area * Math.exp(-2 * (d / P.rad) ** 2)); if (sim.frag2[i] > hit) return;
    const e = E * (.85 + .3 * sim.frag2[i]), j = J * (.6 + .8 * sim.frag[i]); if (e <= j && e > j * .45) out[i] = 1;
  });
  return out;
}

// 事故暴露範圍：危害實際涵蓋或須納入清查的資產，不論是否受損
function footprint(sim) {
  const { MODS, UNITS, INVS, NISL, ISL, blocks, lines, units, inverters, moduleUnit } = sim.plant;
  const F = { mod: new Uint8Array(MODS), unit: new Uint8Array(UNITS), line: new Uint8Array(lines.length),
    inv: new Uint8Array(INVS), acb: new Uint8Array(NISL), trunk: new Uint8Array(NISL),
    st: sim.stationStates.map(state => Object.fromEntries(Object.entries(state).map(([k, [a]]) => [k, a > 0]))) };
  if (!sim.inc) return F;
  const { inc, T, P, stationId } = sim, k = T.kind;
  const near = (x, z, r) => eachNear(sim.plant, x, z, r, m => { F.mod[m] = 1; });
  const shore = (all = false) => F.st.forEach((state, i) => {
    if (all || i === stationId) for (const key in state) state[key] = true;
  });
  const group = i => {
    F.inv[i] = 1;
    for (const u of inverters[i].strings) {
      const { start, count } = units[u];
      F.mod.fill(1, start, start + count);
    }
  };
  const island = (s, moor = true) => {
    F.mod.fill(1, s * (MODS / NISL), (s + 1) * (MODS / NISL));
    F.inv.fill(1, s * (INVS / NISL), (s + 1) * (INVS / NISL));
    F.acb[s] = F.trunk[s] = 1;
    if (moor) lines.forEach((l, i) => { if (l.isl === s) F.line[i] = 1; });
  };
  // 已受影響的資產一定在暴露範圍內
  for (let m = 0; m < MODS; m++) if (sim.mod[m] || sim.flt[m] || sim.soot[m]) F.mod[m] = 1;
  sim.dc.forEach((c, u) => { if (c) F.unit[u] = 1; }); sim.ln.forEach((l, i) => { if (!l.ok) F.line[i] = 1; }); sim.inv.forEach((c, i) => { if (c) F.inv[i] = 1; }); sim.acb.forEach((c, i) => { if (c) F.acb[i] = 1; }); sim.trunk.forEach((t, i) => { if (t.s) F.trunk[i] = 1; });
  const hitIsl = new Set(); if (inc === 'mooringInc' || inc === 'theftInc') { sim.ln.forEach((l, i) => { if (!l.ok) hitIsl.add(lines[i].isl); }); for (let b = 0; b < blocks.length; b++) if (moved(sim, b) > .7) hitIsl.add(blocks[b].isl); sim.dc.forEach((c, u) => { if (c) hitIsl.add(units[u].isl); }); sim.trunk.forEach((t, i) => { if (t.s) hitIsl.add(i); }); for (let m = 0; m < MODS; m++) if (sim.mod[m]) hitIsl.add(blocks[m / 12 | 0].isl); }
  ({
    typhoonInc() { ISL.forEach((_, s) => island(s)); shore(true); },
    quakeInc() { ISL.forEach((_, s) => island(s)); shore(true); },
    drawInc() { ISL.forEach((_, s) => island(s)); },
    mooringInc() { hitIsl.forEach(s => island(s)); },
    theftInc() { hitIsl.forEach(s => island(s, false)); },
    fireInc() { if (k === 'station') shore(); for (let m = 0; m < MODS; m++) if (sim.fire[m] || sim.heat[m] > 0) F.mod[m] = 1; },
    impactInc() { if (k === 'station') { if (P.mode === 'fall') F.st[stationId][T.id] = true; } else if (k !== 'bank') { const h = sim.hitAt && P.mode === 'drift' ? [sim.hitAt.px, sim.hitAt.pz] : [T.x, T.z]; near(...h, 10); } },
    hailInc() { near(T.x, T.z, P.rad); },
    lightningInc() { if (k === 'station') shore(); near(T.x, T.z, 60); },
    stationInc() { shore(P.mode === 'flood'); },
    cableInc() {
      if (k === 'station') return shore(); if (k === 'inverter') group(T.id); else if (k === 'module') group(units[moduleUnit[T.id]].inv); else island(k === 'trunk' || k === 'acb' ? T.id : sim.nearTrunk(T.x, T.z)[0], false);
      sim.dc.forEach((c, u) => { if (c) group(units[u].inv); });
    },
  })[inc]?.();
  for (let m = 0; m < MODS; m++) if (F.mod[m]) F.unit[moduleUnit[m]] = 1; return F;
}
function exposedValue(F, A, { WALKN, MODS, trunks }) { // 全場暴露時等於重置成本
  const n = count(F.mod); let v = n * (A.module.price + A.float.price + A.labor.price) + WALKN * n / MODS * A.walk.price + count(F.unit) * A.dc.price + count(F.line) * A.moor.price + count(F.inv) * A.inv.price + count(F.acb) * A.acb.price;
  trunks.forEach((t, i) => { if (F.trunk[i]) v += t.len * A.trunk.price; }); for (const state of F.st) for (const k in state) if (state[k]) v += A[k].price; return v;
}

// 四個維度各自計數，同一片模組可以同時出現在多個維度，所以刻意不提供合計
export function dimensions(sim) {
  const { ISL, MODS, NISL, UNITS, blocks, lines, pins, moduleUnit } = sim.plant;
  const A = sim.A, B = cost(sim, A), c = sim.counts(), T = total(A, sim.plant), it = (id, label, n, unit) => ({ id, label, n, unit }), some = a => a.filter(i => i.n > 0);
  const st = sim.stationStates.flatMap(state => Object.values(state)), hurtSt = st.filter(([a]) => a > 0), cutPins = pins.filter((_, k) => !sim.pinOk[k]).length;
  const confirmed = {
    amount: B.t, direct: B.d, consequential: B.c, modules: MODS - c[0],
    items: some([it('broken', '玻璃破裂', c[1], '片'), it('detached', '模組脫落', c[2], '片'), it('burned', '模組燒毀', c[3], '片'), it('surged', '突波擊穿', c[4], '片'), it('stolen', '模組失竊', c[5], '片'), it('floats', '浮筒失效', count(sim.flt), '組'), it('connectors', '連接點斷裂', cutPins, '處'), it('moorings', '繫固失效', sim.ln.filter(l => !l.ok).length, '組'), it('strings', '直流電纜受損', count(sim.dc), '串'), it('inverters', 'Inverter 受損', count(sim.inv), '台'), it('combiners', '匯流箱受損', count(sim.acb), '座'), it('trunks', '交流電纜受損', sim.trunk.filter(t => t.s).length, '條'), it('station', '岸上設備受損', hurtSt.length, '套')]),
  };

  const on = !!sim.inc, mic = microCracks(sim), badUnit = new Uint8Array(UNITS), shaken = new Uint8Array(blocks.length), cutIsl = new Set();
  sim.dc.forEach((v, u) => { if (v) badUnit[u] = 1; }); for (let m = 0; m < MODS; m++) if (sim.mod[m]) badUnit[moduleUnit[m]] = 1;
  pins.forEach((p, k) => { if (!sim.pinOk[k]) shaken[p.a] = shaken[p.b] = 1; }); for (let b = 0; b < blocks.length; b++) if (moved(sim, b) > .5 || sim.crush[b] > 0 || sim.sink[b] > .05) shaken[b] = 1; sim.ln.forEach((l, i) => { if (!l.ok) cutIsl.add(lines[i].isl); });
  const s = { all: 0, micro: 0, heat: 0, soot: 0, string: 0, moved: 0 };
  for (let m = 0; m < MODS; m++) {
    if (sim.mod[m]) continue; const b = m / 12 | 0, f = { micro: mic[m], heat: sim.heat[m] > 0, soot: sim.soot[m], string: badUnit[moduleUnit[m]], moved: shaken[b] };
    let any = 0; for (const k in f) if (f[k]) { s[k]++; any = 1; } s.all += any;
  }
  const lineChk = sim.ln.filter((l, i) => l.ok && cutIsl.has(lines[i].isl)).length;
  const stChk = sim.stationStates.reduce((n, state, i) => {
    const inventory = Object.values(state), damaged = inventory.filter(([a]) => a > 0).length;
    const inspect = sim.inc === 'quakeInc' || sim.inc === 'stationInc' && (sim.P.mode === 'flood' || i === sim.stationId);
    return n + (on && (damaged || inspect) ? inventory.length - damaged : 0);
  }, 0);
  const suspected = { modules: s.all, items: some([it('microcrack', '疑似隱裂', s.micro, '片'), it('heat', '受熱待測', s.heat, '片'), it('soot', '煙燻附著', s.soot, '片'), it('string', '同串絕緣待測', s.string, '片'), it('displaced', '浮台位移或受擠壓', s.moved, '片'), it('moorings', '同島繫纜待檢', lineChk, '組'), it('station', '岸上設備待檢', stChk, '套')]) };

  const F = footprint(sim), value = exposedValue(F, A, sim.plant), nMod = count(F.mod), isl = ISL.filter((_, i) => F.mod.subarray(i * (MODS / NISL), (i + 1) * (MODS / NISL)).some(Boolean)).length;
  const exposure = { value, pct: T > 0 ? value / T * 100 : 0, modules: nMod, islands: isl, items: some([it('modules', '範圍內模組', nMod, '片'), it('islands', '涉及浮島', isl, '座'), it('moorings', '範圍內繫纜', count(F.line), '組'), it('inverters', '範圍內 Inverter', count(F.inv), '台'), it('trunks', '範圍內交流電纜', count(F.trunk), '條'), it('station', '範圍內岸上設備', F.st.reduce((n, state) => n + count(Object.values(state)), 0), '套')]) };

  const E = sim.electrical(), kw = E.panels / 24 * stringKw(A);
  const electrical = { kw, pct: E.n / UNITS * 100, plantKw: kwp(A, sim.plant), strings: E.n, damagedStrings: E.bad, idleStrings: E.idle, stationDown: E.stDown, items: some([it('strings', '停機組串', E.n, '串'), it('damaged', '組串本身受損', E.bad, '串'), it('idle', '設備完好但送不出電', E.idle, '串')]) };
  return { additive: false, notice: { ...NOTICE }, confirmed, suspected, exposure, electrical, rows: B.rows, replacement: T };
}

export function claim(sim, inputs) {
  const dims = dimensions(sim), p = fixInputs(inputs);
  const watts = sim.plant.MODS * sim.A.module.P;
  const plant = { ...sim.plant.summary, config: { ...sim.plant.config }, kw: watts / 1000, mwp: watts / 1e6, estimatedReplacementCost: dims.replacement };
  return { plant, inputs: p, dims, pd: pdNet(dims.confirmed.amount, p), bi: biNet(dims.electrical.kw, p) };
}
