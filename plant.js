// 案場幾何與設備清單。單位：公尺。x 向東、z 向南、y 向上（水面 y=0）
export const MOD = { w: 2.278, d: 1.134, t: 0.035, tilt: 12 * Math.PI / 180, P: 550, area: 2.583 };
export const PX = 2.34, PZ = 1.72;            // 模組東西向／南北向間距
export const UGX = 1.1, UGZ = 0.3, PER = 1.2; // 單元間主走道、單元列距、外圍走道
export const GAP = 8; // 浮島間水道半寬
export function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// 預設重置單價（新臺幣，示意值，可於介面修改）
export const PRICES = {
  module: [5500, '太陽能模組 550 W', '片'], float: [4200, '主浮筒含支架', '組'], walk: [1800, '走道浮筒', '個'],
  hw: [6000, '浮台連接件', '處'], moor: [65000, '繫纜與錨定', '組'], dc: [28000, '組串直流電纜', '串'],
  trunk: [4500, '浮式交流電纜', 'm'], inv: [380000, 'Inverter 125 kW', '台'], acb: [260000, '交流匯流箱', '座'],
  lv: [2200000, '低壓配電盤', '套'], tr: [4500000, '升壓變壓器', '台'], hv: [5200000, '高壓開關設備', '套'], scada: [1600000, '監控與通訊設備', '套'],
  labor: [2600, '模組拆裝工資', '片'], debris: [1500, '水上打撈與清運', '片'], clean: [180, '煙燻清洗', '片'], mob: [350000, '水上機具動員', '式'],
};

export const PLANT_LIMITS = {
  islands: { min: 1, max: 10 }, arraysPerIsland: { min: 1, max: 8 },
  panelsPerArray: { min: 24, max: 576, step: 12 },
  invertersPerArray: { min: 1, max: 4 }, pvStations: { min: 1, max: 4 }, totalPanels: 12000,
};
export const PLANT_PRESETS = {
  small: { islands: 2, arraysPerIsland: 4, panelsPerArray: 240, invertersPerArray: 1, pvStations: 1 },
  standard: { islands: 4, arraysPerIsland: 4, panelsPerArray: 288, invertersPerArray: 1, pvStations: 1 },
  large: { islands: 10, arraysPerIsland: 5, panelsPerArray: 240, invertersPerArray: 2, pvStations: 3 },
};
const labels = {
  islands: ['浮島座數', 'Island count'], arraysPerIsland: ['每島陣列數', 'Arrays per island'],
  panelsPerArray: ['每陣列模組片數', 'Panels per array'], invertersPerArray: ['每陣列變流器台數', 'Inverters per array'],
  pvStations: ['岸上電站座數', 'PV station count'],
};
const panelCount = c => c.islands * c.arraysPerIsland * c.panelsPerArray;
const capNotice = { zh: '全場模組不得超過 12,000 片。', en: 'The plant cannot exceed 12,000 panels.' };

export function validatePlantConfig(cfg) {
  const config = {}, errors = [];
  for (const [key, [zh, en]] of Object.entries(labels)) {
    const { min, max, step = 1 } = PLANT_LIMITS[key], v = cfg?.[key];
    config[key] = v;
    if (!Number.isInteger(v) || v < min || v > max || v % step) errors.push({
      zh: `${zh}須為 ${min} 至 ${max} 的整數${step > 1 ? `，且為 ${step} 的倍數` : ''}。`,
      en: `${en} must be an integer from ${min} to ${max}${step > 1 ? ` in steps of ${step}` : ''}.`,
    });
  }
  if (!errors.length && panelCount(config) > PLANT_LIMITS.totalPanels) errors.push(capNotice);
  return { ok: !errors.length, errors, config };
}

export function normalizePlantConfig(cfg) {
  const config = {}, warnings = [];
  for (const [key, [zh, en]] of Object.entries(labels)) {
    const { min, max, step = 1 } = PLANT_LIMITS[key], v = cfg?.[key];
    const n = typeof v === 'string' && v.trim() ? Number(v) : v;
    const value = typeof n === 'number' && !Number.isNaN(n) ? Math.min(max, Math.max(min, Math.round(n / step) * step)) : PLANT_PRESETS.standard[key];
    config[key] = value;
    if (v !== value) warnings.push({ zh: `${zh}已調整為 ${value}。`, en: `${en} adjusted to ${value}.` });
  }
  if (panelCount(config) > PLANT_LIMITS.totalPanels) {
    const { step } = PLANT_LIMITS.panelsPerArray;
    const n = config.panelsPerArray = Math.floor(PLANT_LIMITS.totalPanels / (config.islands * config.arraysPerIsland * step)) * step;
    warnings.push({ zh: `${capNotice.zh}每陣列已調整為 ${n} 片。`, en: `${capNotice.en} Adjusted to ${n} panels per array.` });
  }
  return { config, clamped: warnings.length > 0, warnings };
}

// 接受預設案場名稱或設定物件，回傳可直接交給 buildPlant() 的設定。名稱不存在或不是物件時丟出 RangeError
export function resolvePlantConfig(input) {
  const cfg = typeof input === 'string' && Object.hasOwn(PLANT_PRESETS, input) ? PLANT_PRESETS[input] : input;
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new RangeError('案場設定須為 small、standard、large 或設定物件。');
  return normalizePlantConfig(cfg);
}

// 延用原有重置成本口徑。連接件與事故清理等費用只列入修復明細。
export function replacementCounts(s) {
  return { module: s.totalPanels, float: s.pontoons, labor: s.totalPanels, walk: s.walkways, moor: s.mooringLines,
    dc: s.units, trunk: s.cableMeters, inv: s.inverters, acb: s.acbs, lv: s.pvStations, tr: s.pvStations, hv: s.pvStations, scada: s.pvStations };
}
function replacement(s, prices) {
  return Object.entries(replacementCounts(s)).reduce((sum, [k, n]) => sum + n * (prices?.[k]?.price ?? prices?.[k] ?? PRICES[k][0]), 0);
}

// 只排浮島、匯流箱與電纜路徑，摘要不必建立逐片資料或啟動模擬。
function layout(cfg, assets) {
  const { config, errors } = validatePlantConfig(cfg);
  if (errors.length) throw new RangeError(errors.map(e => e.zh).join(''));
  const { islands: NISL, arraysPerIsland, panelsPerArray, invertersPerArray, pvStations } = config;
  const NB = arraysPerIsland * panelsPerArray / 12, BLOCKS = NISL * NB, MODS = BLOCKS * 12;
  const unitsPerArray = Math.max(invertersPerArray, Math.ceil(panelsPerArray / 24));
  const UNITS = NISL * arraysPerIsland * unitsPerArray, INVS = NISL * arraysPerIsland * invertersPerArray;
  // 優先將相鄰兩塊浮台並排，選擇接近原案場長寬比的整除欄數。
  let BX = NB % 2 ? 1 : 2;
  const target = Math.sqrt(NB) * .6;
  for (let n = BX; n <= NB; n += 2) {
    if (NB % n === 0 && Math.abs(Math.log(n / target)) < Math.abs(Math.log(BX / target))) BX = n;
  }
  const BZ = NB / BX, aisles = (BX - 1) >> 1, lateral = Math.ceil(BZ / 2);
  const HW = (BX * 6 * PX + aisles * UGX + 2 * PER) / 2, HD = (BZ * 2 * PZ + (BZ - 1) * UGZ + 2 * PER) / 2;
  const cols = Math.ceil(Math.sqrt(NISL)), rows = Math.ceil(NISL / cols);
  const ISL = Array.from({ length: NISL }, (_, s) => ({
    n: String.fromCharCode(65 + s), x: (2 * (s % cols) + 1 - cols) * (HW + GAP),
    z: (2 * Math.floor(s / cols) + 1 - rows) * (HD + GAP), side: s % cols < cols / 2 ? 1 : -1,
  }));
  const POND = { hx: Math.ceil(cols * (HW + GAP) + 7), hz: Math.ceil(rows * (HD + GAP) + 6), r: 16, depth: 4, free: 1.6 };
  const GY = POND.free, PAD = { x: pvStations === 1 ? 33 : (1 - pvStations) * 20, z: POND.hz + 23, hx: 17, hz: 7.5, h: .3 };
  const stations = Array.from({ length: pvStations }, (_, i) => {
    const x = PAD.x + i * 40, z = PAD.z;
    return {
      hv: { x: x - 10, z, r: 1.9, base: .5, name: '22.8 kV 高壓開關設備' },
      tr: { x: x - 2, z, r: 2.2, base: 1.1, name: '升壓變壓器' },
      lv: { x: x + 5.6, z, r: 2.0, base: .4, name: '低壓配電盤' },
      scada: { x: x + 10.4, z, r: 1.8, base: .8, name: '監控與通訊設備' },
    };
  });
  const bid = (s, bx, bz) => s * NB + bz * BX + bx;
  const position = (s, bx, bz) => ({
    x: ISL[s].x - HW + PER + (bx >> 1) * (12 * PX + UGX) + 3 * PX + (bx & 1) * 6 * PX,
    z: ISL[s].z - HD + PER + bz * (2 * PZ + UGZ) + PZ,
  });
  const acbs = ISL.map((I, s) => {
    const bx = I.side > 0 ? BX - 1 : 0, bz = BZ >> 1, ox = I.side * (3 * PX + PER + 1.3), p = position(s, bx, bz);
    return { b: bid(s, bx, bz), lx: ox - I.side * .3, lz: -1.4, x: p.x + ox - I.side * .3, z: p.z - 1.4, name: `交流匯流箱 ${I.n}` };
  });
  const trunks = ISL.map((I, s) => {
    const a = acbs[s], station = Math.floor(s * Math.min(NISL, pvStations) / NISL);
    const channel = I.x + I.side * (HW + GAP), shift = 1 + 1.6 * (rows - 1 - Math.floor(s / cols));
    const lane = channel - I.side * shift;
    const approach = Math.max(a.z + 5, POND.hz - 14);
    const bend = Math.min(approach, I.z < 0 ? I.z + HD + GAP : a.z + 14);
    const p = [[a.x + I.side * .6, a.z], [lane, a.z + 5], [lane, bend],
      [channel + (lane - channel) * .9, approach], [channel + (lane - channel) * .5, POND.hz - 1]];
    let L = 0;
    for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    // 中央水道通往單一電站時，沿用原本含餘長的 45 公尺上岸段。
    const shore = pvStations === 1 && channel === 0 ? 45 : Math.hypot(stations[station].tr.x - channel, 24) + 6;
    return { isl: s, station, p, len: Math.round(L + shore), name: `浮式交流電纜 ${I.n}`, slack: 3.5 };
  });
  const WALKN = MODS + NISL * 2 * (BX * 6 + BZ * 2 + aisles * BZ), mooringLines = NISL * (BX * 4 + lateral * 2);
  const watts = MODS * (assets?.module?.P ?? MOD.P);
  const summary = { config, mwp: watts / 1e6, kw: watts / 1000, totalPanels: MODS, blocks: BLOCKS, units: UNITS, pontoons: MODS,
    walkways: WALKN, cables: trunks.length, cableMeters: trunks.reduce((sum, t) => sum + t.len, 0),
    mooringLines, mooringAnchors: mooringLines, inverters: INVS, acbs: acbs.length, pvStations };
  summary.estimatedReplacementCost = replacement(summary, assets);
  return { config, summary, NB, NISL, BX, BZ, BLOCKS, MODS, UNITS, INVS, WALKN, HW, HD, ISL, POND, GY, PAD, stations,
    station: stations[0], trunks, acbs, bid, position, lateral, unitsPerArray };
}

export function derivePlantSummary(cfg = PLANT_PRESETS.standard, assetSpec) { return layout(cfg, assetSpec).summary; }
export const modLocal = k => [((k % 6) - 2.5) * PX, ((k / 6 | 0) - 0.5) * PZ];

export function buildPlant(cfg = PLANT_PRESETS.standard, assetSpec) {
  const site = layout(cfg, assetSpec);
  const { config, ISL, NISL, BX, BZ, POND, bid, position, lateral, unitsPerArray, MODS } = site;
  const { arraysPerIsland, panelsPerArray, invertersPerArray } = config;
  const blocks = [], pins = [], lines = [], inverters = [], units = [], moduleUnit = new Uint16Array(MODS);
  const perIsland = arraysPerIsland * invertersPerArray, unitsPerIsland = arraysPerIsland * unitsPerArray;
  ISL.forEach((I, isl) => {
    for (let bz = 0; bz < BZ; bz++) for (let bx = 0; bx < BX; bx++) {
      blocks.push({ isl, bx, bz, ...position(isl, bx, bz) });
    }
    for (let k = 0; k < perIsland; k++) {
      const bx = I.side > 0 ? BX - 1 : 0, bz = Math.ceil((k + .5) * BZ / perIsland) - 1;
      const b = bid(isl, bx, bz), lx = I.side * (3 * PX + PER + 1.3), lz = perIsland <= BZ ? 1.3 : ((k + .5) * BZ / perIsland - bz - .5) * 2 * PZ;
      inverters.push({ isl, array: Math.floor(k / invertersPerArray), blocks: [], strings: [], b, lx, lz,
        x: blocks[b].x + lx, z: blocks[b].z + lz, name: `Inverter ${I.n}${k + 1}` });
    }
    // 每串最多 24 片。陣列太小時縮短組串，讓每台變流器都有獨立迴路。
    for (let array = 0; array < arraysPerIsland; array++) {
      const base = (isl * arraysPerIsland + array) * panelsPerArray;
      const stride = unitsPerArray > Math.ceil(panelsPerArray / 24) ? panelsPerArray / unitsPerArray : 24;
      for (let k = 0; k < unitsPerArray; k++) {
        const start = base + Math.floor(k * stride), end = base + Math.min(panelsPerArray, Math.floor((k + 1) * stride));
        const inv = isl * perIsland + array * invertersPerArray + Math.floor(k * invertersPerArray / unitsPerArray);
        const v = inverters[inv], u = units.length, a = Math.floor(start / 12), b = Math.floor((end - 1) / 12);
        units.push({ isl, array, inv, start, count: end - start, a, b });
        moduleUnit.fill(u, start, end);
        v.strings.push(u);
        for (let i = a; i <= b; i++) {
          if (v.blocks.at(-1) !== i) v.blocks.push(i);
          if (blocks[i].unit === undefined) Object.assign(blocks[i], { unit: u, inv });
        }
      }
    }
  });
  const unitName = u => ISL[units[u].isl].n + '-' + String(u % unitsPerIsland + 1).padStart(2, '0');
  const modName = i => {
    const u = moduleUnit[i], k = i - units[u].start;
    const n = units[u].count === 24 ? (k % 12 >= 6 ? 12 : 0) + (k >= 12 ? 6 : 0) + k % 6 + 1 : k + 1;
    return `${unitName(u)} 第 ${n} 片`;
  };
  for (let s = 0; s < NISL; s++) for (let bz = 0; bz < BZ; bz++) for (let bx = 0; bx < BX; bx++) {
    const a = bid(s, bx, bz);
    const add = (b, lx, lz, cap) => { const A = blocks[a], B = blocks[b]; pins.push({ a, b, ax: lx, az: lz, bx: A.x + lx - B.x, bz: A.z + lz - B.z, cap }); };
    if (bz < BZ - 1) { add(bid(s, bx, bz + 1), -5, PZ + UGZ / 2, 42e3); add(bid(s, bx, bz + 1), 5, PZ + UGZ / 2, 42e3); }
    if (bx < BX - 1) { const g = 3 * PX + (bx & 1 ? UGX / 2 : 0); add(bid(s, bx + 1, bz), g, -1.2, 16e3); add(bid(s, bx + 1, bz), g, 1.2, 16e3); }
  }

  // 繫纜與錨定：南北側每欄兩組，東西側每兩列一組
  ISL.forEach((I, s) => {
    const add = (bl, side, lx, lz, dx, dz) => { const B = blocks[bl]; const px = B.x + lx, pz = B.z + lz; lines.push({ b: bl, isl: s, side, lx, lz, ax: px + dx, az: pz + dz, ay: -POND.depth }); };
    for (let bx = 0; bx < BX; bx++) for (const o of [-3.5, 3.5]) {
      add(bid(s, bx, 0), '北', o, -PZ - PER, 0, I.z - site.HD < -POND.hz + 16 ? -9.5 : -6.5);
      add(bid(s, bx, BZ - 1), '南', o, PZ + PER, 0, I.z + site.HD > POND.hz - 16 ? 9.5 : 6.5);
    }
    for (let k = 0; k < lateral; k++) {
      const bz = Math.round(k * (BZ - 1) / Math.max(1, lateral - 1));
      add(bid(s, 0, bz), '西', -3 * PX - PER, 0, I.x - site.HW < -POND.hx + 16 ? -9.5 : -6.5, 0);
      add(bid(s, BX - 1, bz), '東', 3 * PX + PER, 0, I.x + site.HW > POND.hx - 16 ? 9.5 : 6.5, 0);
    }
  });

  function pondOut(x, z) { // >0 表示超出水岸線的距離
    const { hx, hz, r } = POND, dx = Math.abs(x) - (hx - r), dz = Math.abs(z) - (hz - r);
    if (dx > 0 && dz > 0) { const l = Math.hypot(dx, dz); return [l - r, Math.sign(x) * dx / l, Math.sign(z) * dz / l]; }
    return dx - r > dz - r ? [dx - r, Math.sign(x), 0] : [dz - r, 0, Math.sign(z)];
  }
  // 碼頭與工作船停在南岸的直線段，並避開電纜上岸的水道。小型水池放不下時往中央靠
  const straight = POND.hx - POND.r - 3, landings = site.trunks.flatMap(t => [t.p[3][0], t.p[4][0]]);
  const berth = [34, 28, 40, 22, 46, 16, 52, 10, 4].find(d => d <= straight && landings.every(x => Math.abs(x + d - 1.25) >= 5)) ?? Math.min(34, straight);
  const MANHOLE = { x: 0, z: POND.hz + 8.5 }, DOCK = { x: -berth, z: POND.hz - 6 };
  return { ...site, MOD, PX, PZ, PER, UGX, UGZ, GAP, MANHOLE, DOCK, blocks, pins, lines, inverters, units, moduleUnit,
    islands: ISL, grid: { bx: BX, bz: BZ }, perBlock: 12, modLocal, unitName, modName, pondOut };
}

export const DEFAULT_PLANT = buildPlant(PLANT_PRESETS.standard);
export const { NB, NISL, BX, BZ, BLOCKS, MODS, UNITS, INVS, WALKN, HW, HD, ISL, POND, GY, PAD, MANHOLE, DOCK,
  blocks, pins, lines, inverters, acbs, station, trunks, bid, unitName, modName, pondOut } = DEFAULT_PLANT;
export function tiv(prices, plant = DEFAULT_PLANT) { return replacement(plant.summary, prices); }
