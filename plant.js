// 案場幾何與設備清單。單位：公尺。x 向東、z 向南、y 向上（水面 y=0）
export const MOD = { w: 2.278, d: 1.134, t: 0.035, tilt: 12 * Math.PI / 180, P: 550, area: 2.583 };
export const PX = 2.34, PZ = 1.72;            // 模組東西向／南北向間距
export const UGX = 1.1, UGZ = 0.3, PER = 1.2; // 單元間主走道、單元列距、外圍走道
export const NB = 96, NISL = 4, BX = 6, BZ = 16;
export const BLOCKS = NB * NISL, MODS = BLOCKS * 12, UNITS = MODS / 24, INVS = 16;
export const HW = (3 * 12 * PX + 2 * UGX + 2 * PER) / 2, HD = (BZ * 2 * PZ + (BZ - 1) * UGZ + 2 * PER) / 2;
export const GAP = 8; // 浮島間水道半寬
export const ISL = [
  { n: 'A', x: -(HW + GAP), z: -(HD + GAP), side: 1 },
  { n: 'B', x: HW + GAP, z: -(HD + GAP), side: -1 },
  { n: 'C', x: -(HW + GAP), z: HD + GAP, side: 1 },
  { n: 'D', x: HW + GAP, z: HD + GAP, side: -1 },
];
export const POND = { hx: 112, hz: 84, r: 16, depth: 4, free: 1.6 };

// 浮台剛體：半個單元（6 片 × 2 排）為一塊
export const blocks = [];
for (let s = 0; s < NISL; s++) for (let bz = 0; bz < BZ; bz++) for (let bx = 0; bx < BX; bx++) {
  const u = bx >> 1, h = bx & 1;
  blocks.push({
    isl: s, bx, bz, unit: s * 48 + bz * 3 + u, inv: s * 4 + (bz >> 2),
    x: ISL[s].x - HW + PER + u * (12 * PX + UGX) + 3 * PX + h * 6 * PX,
    z: ISL[s].z - HD + PER + bz * (2 * PZ + UGZ) + PZ,
  });
}
export const bid = (s, bx, bz) => s * NB + bz * BX + bx;
export const modLocal = k => [((k % 6) - 2.5) * PX, ((k / 6 | 0) - 0.5) * PZ];
export const unitName = u => ISL[u / 48 | 0].n + '-' + String(u % 48 + 1).padStart(2, '0');
export const modName = i => { const b = blocks[i / 12 | 0], k = i % 12; return `${unitName(b.unit)} 第 ${(k / 6 | 0) * 12 + (b.bx & 1) * 6 + k % 6 + 1} 片`; };

// 浮台連接耳（剛體間的插銷）
export const pins = [];
for (let s = 0; s < NISL; s++) for (let bz = 0; bz < BZ; bz++) for (let bx = 0; bx < BX; bx++) {
  const a = bid(s, bx, bz);
  const add = (b, lx, lz, cap) => { const A = blocks[a], B = blocks[b]; pins.push({ a, b, ax: lx, az: lz, bx: A.x + lx - B.x, bz: A.z + lz - B.z, cap }); };
  if (bz < BZ - 1) { add(bid(s, bx, bz + 1), -5, PZ + UGZ / 2, 42e3); add(bid(s, bx, bz + 1), 5, PZ + UGZ / 2, 42e3); }
  if (bx < BX - 1) { const g = 3 * PX + (bx & 1 ? UGX / 2 : 0); add(bid(s, bx + 1, bz), g, -1.2, 16e3); add(bid(s, bx + 1, bz), g, 1.2, 16e3); }
}

// 繫纜與錨定：每島南北各 12、東西各 8，共 160 組（約 63 組/MW）
export const lines = [];
ISL.forEach((I, s) => {
  const add = (bl, side, lx, lz, dx, dz) => { const B = blocks[bl]; const px = B.x + lx, pz = B.z + lz; lines.push({ b: bl, isl: s, side, lx, lz, ax: px + dx, az: pz + dz, ay: -POND.depth }); };
  for (let bx = 0; bx < BX; bx++) for (const o of [-3.5, 3.5]) {
    add(bid(s, bx, 0), '北', o, -PZ - PER, 0, I.z < 0 ? -9.5 : -6.5);
    add(bid(s, bx, BZ - 1), '南', o, PZ + PER, 0, I.z < 0 ? 6.5 : 9.5);
  }
  for (let k = 0; k < 8; k++) {
    add(bid(s, 0, k * 2 + (k > 3 ? 1 : 0)), '西', -3 * PX - PER, 0, I.x < 0 ? -9.5 : -6.5, 0);
    add(bid(s, 5, k * 2 + (k > 3 ? 1 : 0)), '東', 3 * PX + PER, 0, I.x < 0 ? 6.5 : 9.5, 0);
  }
});

// Inverter（每島 4 台，各接 12 串）與交流匯流箱，位於面向中央水道的一側
export const inverters = [];
export const acbs = [];
ISL.forEach((I, s) => {
  const bx = I.side > 0 ? 5 : 0, ox = I.side * (3 * PX + PER + 1.3);
  for (let k = 0; k < 4; k++) { const b = bid(s, bx, k * 4 + 1); inverters.push({ b, lx: ox, lz: 1.3, x: blocks[b].x + ox, z: blocks[b].z + 1.3, name: `Inverter ${I.n}${k + 1}` }); }
  const b = bid(s, bx, 8); acbs.push({ b, lx: ox - I.side * .3, lz: -1.4, x: blocks[b].x + ox - I.side * .3, z: blocks[b].z - 1.4, name: `交流匯流箱 ${I.n}` });
});

// PV Station（南岸）
export const GY = POND.free;
export const PAD = { x: 33, z: 107, hx: 17, hz: 7.5, h: 0.3 };
export const station = {
  hv: { x: 23, z: 107, r: 1.9, base: .5, name: '22.8 kV 高壓開關設備' },
  tr: { x: 31, z: 107, r: 2.2, base: 1.1, name: '升壓變壓器' },
  lv: { x: 38.6, z: 107, r: 2.0, base: .4, name: '低壓配電盤' },
  scada: { x: 43.4, z: 107, r: 1.8, base: .8, name: '監控與通訊設備' },
};
export const MANHOLE = { x: 0, z: POND.hz + 8.5 };
// 浮式交流電纜：匯流箱 → 中央水道 → 南岸人孔
export const trunks = ISL.map((I, s) => {
  const a = acbs[s], lane = [-2.6, 2.6, -1, 1][s];
  const p = [[a.x + I.side * .6, a.z], [lane, a.z + 5], [lane, I.z < 0 ? 0 : a.z + 14], [lane * .9, POND.hz - 14], [lane * .5, POND.hz - 1]];
  let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return { isl: s, p, len: Math.round(L + 45), name: `浮式交流電纜 ${I.n}`, slack: 3.5 };
});
export const DOCK = { x: -34, z: POND.hz - 6 };

export function pondOut(x, z) { // >0 表示超出水岸線的距離
  const { hx, hz, r } = POND, dx = Math.abs(x) - (hx - r), dz = Math.abs(z) - (hz - r);
  if (dx > 0 && dz > 0) { const l = Math.hypot(dx, dz); return [l - r, Math.sign(x) * dx / l, Math.sign(z) * dz / l]; }
  return dx - r > dz - r ? [dx - r, Math.sign(x), 0] : [dz - r, 0, Math.sign(z)];
}
export function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// 預設重置單價（新臺幣，示意值，可於介面修改）
export const PRICES = {
  module: [5500, '太陽能模組 550 W', '片'], float: [4200, '主浮筒含支架', '組'], walk: [1800, '走道浮筒', '個'],
  hw: [6000, '浮台連接件', '處'], moor: [65000, '繫纜與錨定', '組'], dc: [28000, '組串直流電纜', '串'],
  trunk: [4500, '浮式交流電纜', 'm'], inv: [380000, 'Inverter 125 kW', '台'], acb: [260000, '交流匯流箱', '座'],
  lv: [2200000, '低壓配電盤', '套'], tr: [4500000, '升壓變壓器', '台'], hv: [5200000, '高壓開關設備', '套'], scada: [1600000, '監控與通訊設備', '套'],
  labor: [2600, '模組拆裝工資', '片'], debris: [1500, '水上打撈與清運', '片'], clean: [180, '煙燻清洗', '片'], mob: [350000, '水上機具動員', '式'],
};
export const WALKN = MODS + 4 * 2 * (BX * 6 + BZ * 2) + 4 * 2 * BZ * 2;
export function tiv(p) {
  const v = k => p[k];
  return MODS * (v('module') + v('float') + v('labor')) + WALKN * v('walk') + lines.length * v('moor') + UNITS * v('dc')
    + trunks.reduce((s, t) => s + t.len, 0) * v('trunk') + INVS * v('inv') + 4 * v('acb') + v('lv') + v('tr') + v('hv') + v('scada');
}
