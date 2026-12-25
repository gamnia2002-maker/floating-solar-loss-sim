// 資產型號、規格與單價。等級為通用示意，不代表任何品牌；使用者可改成自己的型號
import { PRICES, DEFAULT_PLANT, tiv } from './plant.js';
// 規格：[代號, 名稱, 單位, 最小, 最大, 步進, 作用說明]
export const ASSETS = {
  module: { t: '太陽能模組', u: '片', specs: [['P', '功率', 'W', 300, 800, 5, '決定裝置容量'], ['glass', '玻璃耐撞能量', 'J', 5, 200, 1, '撞擊與冰雹'], ['wind', '壓塊耐風壓', 'Pa', 1000, 6000, 100, '颱風時模組是否飛脫'], ['kv', '耐突波電壓', 'kV', 4, 30, 1, '雷擊'], ['fr', '耐燃係數', '倍', .5, 3, .1, '越大越不易延燒']],
    g: [['450 W 單面玻璃', 4300, { P: 450, glass: 35, wind: 2400, kv: 16, fr: 1 }], ['550 W 單面玻璃', 5500, { P: 550, glass: 35, wind: 2400, kv: 16, fr: 1 }], ['620 W 雙面玻璃', 7000, { P: 620, glass: 42, wind: 2800, kv: 16, fr: 1.5 }]] },
  float: { t: '主浮筒含支架', u: '組', specs: [['punct', '破裂能量', 'J', 300, 9000, 100, '撞擊後是否進水'], ['kg', '每片自重（含模組）', 'kg', 40, 160, 1, '抵抗風的上揚'], ['fr', '耐燃係數', '倍', .5, 3, .1, '越大越不易延燒']],
    g: [['輕量 HDPE', 3400, { punct: 1500, kg: 64, fr: .9 }], ['標準 HDPE', 4200, { punct: 2200, kg: 76, fr: 1 }], ['加厚耐燃 HDPE', 5800, { punct: 3600, kg: 92, fr: 1.7 }]] },
  hw: { t: '浮台連接件', u: '處', specs: [['kn', '單點強度', 'kN', 10, 150, 1, '浮台何時撕裂']], g: [['樹脂插銷', 3800, { kn: 28 }], ['加強型插銷', 6000, { kn: 42 }], ['不鏽鋼鉸接', 11000, { kn: 70 }]] },
  moor: { t: '繫纜與錨定', u: '組', specs: [['kn', '單組容量', 'kN', 10, 200, 1, '斷纜或拔錨的門檻']], g: [['輕型 30 kN', 48000, { kn: 30 }], ['標準 45 kN', 65000, { kn: 45 }], ['加強 75 kN', 98000, { kn: 75 }]] },
  dc: { t: '組串直流電纜', u: '串', specs: [['slack', '預留餘長', 'm', .2, 4, .1, '浮台分離時的容許位移']], g: [['一般餘長', 28000, { slack: .9 }], ['加長餘長', 33000, { slack: 1.8 }]] },
  trunk: { t: '浮式交流電纜', u: 'm', specs: [['slack', '預留餘長', 'm', .5, 15, .5, '浮島漂移時的容許位移']], g: [['標準', 4500, { slack: 3.5 }], ['加長餘長、加強外被', 5600, { slack: 7 }]] },
  inv: { t: 'Inverter', u: '台', specs: [['kw', '額定輸出', 'kW', 50, 350, 5, '直交流比'], ['kv', '突波承受電壓', 'kV', 4, 30, 1, '雷擊，突波保護器正常時']], g: [['110 kW 組串式', 340000, { kw: 110, kv: 14 }], ['125 kW 組串式', 380000, { kw: 125, kv: 14 }], ['150 kW 組串式', 450000, { kw: 150, kv: 18 }]] },
  acb: { t: '交流匯流箱', u: '座', specs: [], g: [['標準戶外型', 260000, {}], ['不鏽鋼防蝕型', 340000, {}]] },
  lv: { t: '低壓配電盤', u: '套', specs: [['base', '帶電部位離地', 'm', 0, 4, .1, '淹水是否泡水']], g: [['標準基座', 2200000, { base: .4 }], ['墊高 1.2 m', 2500000, { base: 1.2 }]] },
  tr: { t: '升壓變壓器', u: '台', specs: [['kva', '容量', 'kVA', 500, 6000, 100, '標示用'], ['base', '帶電部位離地', 'm', 0, 4, .1, '淹水是否泡水'], ['oil', '絕緣油量', 'L', 0, 5000, 50, '油池火規模，乾式填 0'], ['burn', '油品燃燒強度', '倍', .1, 1.5, .05, '礦物油為 1']], g: [['2,500 kVA 礦物油', 4500000, { kva: 2500, base: 1.1, oil: 1500, burn: 1 }], ['2,500 kVA 酯類油', 5400000, { kva: 2500, base: 1.1, oil: 1600, burn: .5 }], ['2,500 kVA 乾式', 5900000, { kva: 2500, base: .6, oil: 0, burn: .1 }]] },
  hv: { t: '高壓開關設備', u: '套', specs: [['base', '帶電部位離地', 'm', 0, 4, .1, '淹水是否泡水']], g: [['標準基座', 5200000, { base: .5 }], ['墊高 1.2 m', 5600000, { base: 1.2 }]] },
  scada: { t: '監控與通訊設備', u: '套', specs: [['base', '帶電部位離地', 'm', 0, 4, .1, '淹水是否泡水']], g: [['標準', 1600000, { base: .8 }], ['墊高、雙迴路', 2100000, { base: 1.5 }]] },
};
export const FEES = ['walk', 'labor', 'debris', 'clean', 'mob'];
const DEF = { module: 1, float: 1, hw: 1, moor: 1, inv: 1 };
export const SETS = { eco: ['經濟型', { module: 0, float: 0, hw: 0, moor: 0, dc: 0, trunk: 0, inv: 0, acb: 0, lv: 0, tr: 0, hv: 0, scada: 0 }], std: ['標準型', DEF], pro: ['強化型', { module: 2, float: 2, hw: 2, moor: 2, dc: 1, trunk: 1, inv: 2, acb: 1, lv: 1, tr: 1, hv: 1, scada: 1 }] };
export const grade = (k, i) => { const [n, price, s] = ASSETS[k].g[i]; return { g: i, name: n, price, ...s }; };
export function assetSet(id = 'std') { const o = {}; for (const k in ASSETS) o[k] = grade(k, SETS[id][1][k] ?? 0); for (const k of FEES) o[k] = { price: PRICES[k][0] }; return o; }
// 讀回存檔時逐欄檢查，缺漏或超出範圍的欄位改用預設
export function fixAssets(a) {
  const d = assetSet(); if (!a || typeof a !== 'object') return d;
  for (const k in d) { const s = a[k]; if (!s || typeof s !== 'object') continue; if (Number.isFinite(s.price) && s.price >= 0) d[k].price = Math.min(1e9, s.price); if (!ASSETS[k]) continue; if (typeof s.name === 'string') d[k].name = s.name.slice(0, 40); d[k].g = Number.isInteger(s.g) && s.g < ASSETS[k].g.length ? s.g : -1; for (const [id, , , lo, hi] of ASSETS[k].specs) if (Number.isFinite(s[id])) d[k][id] = Math.min(hi, Math.max(lo, s[id])); }
  return d;
}
export const priceMap = A => Object.fromEntries(Object.keys(PRICES).map(k => [k, A[k].price]));
export const total = (A, plant = DEFAULT_PLANT) => tiv(priceMap(A), plant);
export const kwp = (A, plant = DEFAULT_PLANT) => plant.MODS * A.module.P / 1000, kwac = (A, plant = DEFAULT_PLANT) => plant.INVS * A.inv.kw, stringKw = A => 24 * A.module.P / 1000;
export function cost(sim, A = sim.A) { const rows = sim.bill().map(r => { const [, n, u] = PRICES[r.k], X = ASSETS[r.k]; return { k: r.k, name: X ? X.t : n, model: X ? A[r.k].name : '', u, n: r.d + r.c, a: r.d * A[r.k].price, b: r.c * A[r.k].price }; }).sort((x, y) => y.a + y.b - x.a - x.b); const d = rows.reduce((s, r) => s + r.a, 0), c = rows.reduce((s, r) => s + r.b, 0); return { rows, d, c, t: d + c }; }
