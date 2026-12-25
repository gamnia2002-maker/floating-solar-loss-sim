// 設備外觀：幾何、材質、配置與生命週期。只負責畫面，不碰模擬狀態
// 分成三層：LAYOUT 由案場設定算出每種設備的位置，EquipmentAssets 快取共用的貼圖、材質與幾何，
// Equipment 依位置清單的長度建立實例化網格。換案場時只需重建 Equipment，共用資產沿用
import * as THREE from 'three';
import { MOD, PX, PZ, UGX, UGZ, BX, BZ, ISL, POND, GY, PAD, blocks, pins, lines, inverters, acbs, trunks, station, modLocal } from './plant.js';
import { PLAIN, TextureLibrary, tileUV } from './textures.js';

// ---- 案場設定 ----
// 預設就是 plant.js 的 4 座浮島與 4,608 片模組。自訂案場時，沒有提供的設備一律視為沒有，不會混入預設案場的座標
export const DEFAULT_SITE = Object.freeze({ islands: ISL, blocks, pins, lines, inverters, acbs, trunks, station, stations: [station], grid: Object.freeze({ bx: BX, bz: BZ }), perBlock: 12 });
const EMPTY = { islands: [], blocks: [], pins: [], lines: [], inverters: [], acbs: [], trunks: [], station: {}, grid: DEFAULT_SITE.grid, perBlock: 12 };
// 岸上電站以 stations 為準。只提供 station 的設定視為一座電站
export function siteOf(site) {
  if (!site || site === DEFAULT_SITE) return DEFAULT_SITE; const S = { ...EMPTY, ...site };
  S.stations ??= Object.keys(S.station).length ? [S.station] : []; return S;
}

// ---- 幾何小工具 ----
const C = c => new THREE.Color(c);
export function loft(rings) { // rings: [寬, 深, y, 切角]。UV 為水平投影，單位與座標相同
  const P = [], T = [], N = 8, pt = ([w, d, y, c], i) => { const a = w / 2, b = d / 2; return [[a - c, b], [a, b - c], [a, -b + c], [a - c, -b], [-a + c, -b], [-a, -b + c], [-a, b - c], [-a + c, b]][i].concat(y); };
  const v = p => { P.push(p[0], p[2], p[1]); T.push(p[0], p[1]); };
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < N; i++) { const a = pt(rings[r], i), b = pt(rings[r], (i + 1) % N), c = pt(rings[r + 1], i), d = pt(rings[r + 1], (i + 1) % N); v(a); v(b); v(c); v(b); v(d); v(c); }
  const top = rings[rings.length - 1]; for (let i = 1; i < N - 1; i++) { v(pt(top, 0)); v(pt(top, i)); v(pt(top, i + 1)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.computeVertexNormals(); return g;
}
export const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
export const cyl = (r, h, x = 0, y = 0, z = 0, n = 10, r2 = r) => new THREE.CylinderGeometry(r2, r, h, n).translate(x, y, z);
const pipe = (axis, r, l, x, y, z, n = 10) => { const g = new THREE.CylinderGeometry(r, r, l, n); if (axis === 'x') g.rotateZ(Math.PI / 2); else g.rotateX(Math.PI / 2); return g.translate(x, y, z); };
const plate = (w, h, x, y, z, ry = 0) => new THREE.PlaneGeometry(w, h).rotateY(ry).translate(x, y, z);
const ring = (r, t, x, y, z, ry = 0, m = 5, n = 10) => new THREE.TorusGeometry(r, t, m, n).rotateY(ry).translate(x, y, z);
// 去掉看不到的面，減少大量重複零件的三角形。面的順序為 +x、-x、+y、-y、+z、-z
const shell = (hide, ...a) => { const g = box(...a), i = [...g.index.array]; g.setIndex(i.filter((_, k) => !hide.includes(k / 6 | 0))); return g; };
const cabinet = (w, h, d, c, y) => loft([[w - .03, d - .03, y, c], [w, d, y + .015, c], [w, d, y + h - .015, c], [w - .03, d - .03, y + h, c]]);
// 門框或視窗框：框比盤面突出，中間的盤面看起來就是內凹的
const rim = (w, h, x, y, z, c, t = .035, d = .03) => [[box(w, t, d, x, y + h / 2 - t / 2, z), c], [box(w, t, d, x, y - h / 2 + t / 2, z), c], [box(t, h - 2 * t, d, x - w / 2 + t / 2, y, z), c], [box(t, h - 2 * t, d, x + w / 2 - t / 2, y, z), c]];
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// 合併成單一幾何。list: [幾何, 顏色, 圖塊]，圖塊見 textures.js 的 TILES；'keep' 表示沿用幾何本身的 UV
export function merge(list) {
  const P = [], N = [], K = [], T = [];
  for (const [g0, c, tile = 'blank'] of list) {
    const g = g0.index ? g0.toNonIndexed() : g0, k = C(c), uv = g.attributes.uv, flat = PLAIN.has(tile) ? tileUV(tile) : null; P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) { K.push(k.r, k.g, k.b); T.push(...flat || (tile === 'keep' ? [uv.getX(i), uv.getY(i)] : tileUV(tile, uv.getX(i), uv.getY(i)))); }
  }
  const g = new THREE.BufferGeometry(); for (const [n, a, s] of [['position', P, 3], ['normal', N, 3], ['color', K, 3], ['uv', T, 2]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); return g;
}

// ---- 太陽能模組 ----
// 有倒角的鋁框。UV 對應 textures.js 的 module：正面、背板、側邊溝槽與倒角素面
function panel() {
  const { w, t, d } = MOD, c = .005, P = [], T = [], I = [], corners = (o, y) => [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, z]) => [x * (w / 2 - o), y, z * (d / 2 - o)]);
  const quad = (pts, uv) => { const k = P.length / 3; pts.forEach((p, i) => { P.push(...p); T.push(...uv[i]); }); I.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  const top = corners(c, t / 2), edge = corners(0, t / 2 - c), foot = corners(0, -t / 2), plain = [.5, .209];
  quad(top, top.map(([x, , z]) => [x / w + .5, .5 + (.5 - z / d) * .5]));
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, u = i & 1 ? .5 : 1; quad([edge[i], edge[j], top[j], top[i]], [plain, plain, plain, plain]); quad([foot[i], foot[j], edge[j], edge[i]], [[0, .0576], [u, .0576], [u, .15], [0, .15]]); }
  const back = [foot[3], foot[2], foot[1], foot[0]]; quad(back, back.map(([x, , z]) => [(x / w + .5) * .5, .25 + (z / d + .5) * .25]));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); g.computeVertexNormals(); return g.rotateX(MOD.tilt);
}

// ---- 浮筒、走道與連接件 ----
// 主浮筒：中空成型的船形筒身，上方為前低後高的鍍鋅支架
function pontoon() {
  const S = '#aeb6ba', post = (h, x, y, z) => [shell([2, 3], .09, h, .1, x, y, z), S], bar = (y, z) => [shell([0, 1], 1.7, .05, .07, 0, y, z), S];
  return merge([[loft([[2.0, .98, -.16, .14], [2.16, 1.1, .02, .16], [2.16, 1.1, .26, .16], [1.98, .94, .36, .16]]), '#e3e5e0', 'keep'], post(.36, -.72, .52, -.42), post(.36, .72, .52, -.42), post(.15, -.72, .42, .4), post(.15, .72, .42, .4), bar(.4, -.42)]);
}
const walkway = () => loft([[.92, .9, -.12, .05], [1, 1, 0, .05], [1, 1, .22, .05], [.93, .86, .29, .05]]); // 單位尺寸，由實例的比例決定長寬
// 連接耳與六角插銷：跨在相鄰兩個浮筒的接縫上
const lug = () => merge([[shell([3], .28, .05, .14, 0, .025, 0), '#d7dad5'], [new THREE.CylinderGeometry(.042, .046, .05, 6, 1).translate(0, .073, 0), '#2d3437', 'steel']]);

// ---- 電纜橋架與繫泊五金 ----
// 橋架沿 x 為單位長度，斷面為實際尺寸。底板、兩側邊梁與三條電纜
function tray(alongZ) {
  const G = '#a7b1b5', wire = (z, c) => [new THREE.CylinderGeometry(.03, .03, 1, 6, 1, true).rotateZ(Math.PI / 2).translate(0, .036, z), c];
  const g = merge([[box(1, .012, .28), G, 'steel'], [box(1, .1, .016, 0, .045, .14), G, 'steel'], [box(1, .1, .016, 0, .045, -.14), G, 'steel'], wire(-.078, '#d8662a'), wire(0, '#1a1e20'), wire(.078, '#d8662a')]); return alongZ ? g.rotateY(Math.PI / 2) : g;
}
// 十字繫纜柱與兩個卸扣，四個方向的繫纜都適用
const cleat = () => merge([[box(.34, .03, .34, 0, .015, 0), '#7e898d', 'steel'], [cyl(.06, .26, 0, .15, 0, 8), '#8e999d', 'steel'], [box(.4, .05, .06, 0, .21, 0), '#8e999d', 'steel'], [box(.06, .05, .4, 0, .21, 0), '#8e999d', 'steel'], [cyl(.085, .03, 0, .29, 0, 8, .06), '#8e999d', 'steel'], [box(.05, .22, .05, 0, -.1, 0), '#7e898d', 'steel'], [ring(.075, .018, 0, -.25, 0), '#c3a24a', 'steel'], [ring(.075, .018, 0, -.36, 0, Math.PI / 2), '#c3a24a', 'steel']]);
const anchor = () => merge([[loft([[1.5, 1.5, 0, .2], [1.42, 1.42, .72, .2], [1.32, 1.32, .8, .2], [1.1, 1.1, .9, .2]]), '#a9aaa2'], ...range(3, i => [ring(.12, .032, 0, .98 + i * .15, 0, i & 1 ? Math.PI / 2 : 0), '#5a6266', 'steel'])]);
const buoy = () => merge([[new THREE.SphereGeometry(.24, 10, 7).scale(1, .85, 1), '#e8641f'], [cyl(.246, .07, 0, 0, 0, 10), '#f4f5f2'], [cyl(.018, .46, 0, .4, 0, 5), '#3a4246', 'steel'], [new THREE.OctahedronGeometry(.085).translate(0, .66, 0), '#f3c71b']]);
// 電纜浮筒：膠囊形浮體、兩道束帶與電纜夾座
const cableFloat = () => merge([[new THREE.CapsuleGeometry(.24, .5, 4, 10).rotateZ(Math.PI / 2), '#ee6a1f'], ...[-.17, .17].flatMap(x => [[pipe('x', .25, .055, x, 0, 0), '#2b3033', 'steel'], [box(.075, .06, .1, x, .265, 0), '#98a2a6', 'steel']]), [box(.44, .035, .12, 0, .245, 0), '#2b3033']]);

// ---- Inverter 與交流匯流箱 ----
// 正面朝 +z，底部朝下出線。原點在浮台水線，走道頂面約為 y = .32
function inverter() {
  const S = '#98a2a6', B = '#6f7a7f', D = '#c9d0d0', L = [];
  for (const x of [-.59, .59]) L.push([box(.1, .07, 1.0, x, .355, 0), B, 'steel'], [box(.07, 1.46, .07, x, 1.1, -.02), S, 'steel'], [box(.17, .025, .17, x, .4, -.02), B, 'steel'], [box(.045, .72, .045).rotateX(.6).translate(x, .68, -.22), S, 'steel'], [box(.05, .05, .92, x, 1.81, 0), S, 'steel']);
  for (const z of [-.42, .42]) L.push([box(1.1, .06, .07, 0, .36, z), B, 'steel']);
  // 箱體、內凹檢修門、螢幕、銘牌與直流隔離開關
  L.push([cabinet(1.08, .78, .34, .04, .76).translate(0, 0, .02), '#eef0ee'], ...rim(.62, .66, -.19, 1.15, .2, D), [plate(.55, .59, -.19, 1.15, .194), '#eef0ee', 'door'], ...rim(.34, .24, .32, 1.37, .2, '#2b3336', .02), [plate(.3, .2, .32, 1.37, .196), '#ffffff', 'hmi']);
  L.push([plate(.15, .15, .23, 1.13, .197), '#ffffff', 'warn'], [plate(.15, .15, .41, 1.13, .197), '#ffffff', 'nameInv'], [box(.13, .13, .02, .32, .92, .2), '#f3c71b'], [pipe('z', .04, .05, .32, .92, .225), '#c8321f'], [box(.09, .02, .02, .32, .92, .255), '#8f2114']);
  for (const s of [-1, 1]) L.push([plate(.24, .44, s * .543, 1.2, .02, s * Math.PI / 2), '#eef0ee', 'louver']);
  // 背面散熱鰭片與風扇罩
  L.push([box(1.0, .6, .03, 0, 1.2, -.165), '#59636a', 'steel'], ...range(17, i => [box(.014, .56, .1, -.48 + i * .06, 1.2, -.225), '#6b767c', 'steel']), [box(1.0, .15, .11, 0, .83, -.205), '#3c464c'], ...range(3, i => [plate(.14, .14, -.32 + i * .32, .83, -.263, Math.PI), '#ffffff', 'fan']));
  // 電纜固定頭、導管、線槽與接地線
  for (let i = 0; i < 6; i++) { const x = -.42 + i * .168; L.push([cyl(.036, .05, x, .74, .03, 8), '#1e2427'], [cyl(.022, .3, x, .59, .03, 6), i < 4 ? '#d8662a' : '#1a1e20']); }
  L.push([box(1.02, .1, .18, 0, .43, .03), '#aab4b7', 'steel'], [box(.014, .4, .014, .545, .57, .07), '#3c9a48']);
  // 遮陽板與摺邊
  L.push([box(1.56, .025, 1.02).rotateX(.05).translate(0, 1.86, .02), '#d3d9db', 'steel'], ...[-.78, .78].map(x => [box(.02, .07, 1.02).rotateX(.05).translate(x, 1.84, .02), '#b4bdc0', 'steel'])); return merge(L);
}
function acb() {
  const D = '#aab4b6', L = [[box(1.15, .14, .65, 0, .39, 0), '#6f797d'], [cabinet(1.05, 1.25, .55, .04, .46), '#c3cbcc'], [loft([[1.16, .66, 1.69, .04], [1.28, .78, 1.73, .05], [1.28, .78, 1.77, .05], [.9, .4, 1.84, .03]]), '#8d979b']];
  for (const x of [-.255, .255]) L.push(...rim(.49, 1.13, x, 1.09, .285, D), [plate(.43, 1.07, x, 1.09, .279), '#dfe4e4', 'door'], [box(.028, .17, .04, x < 0 ? -.05 : .05, 1.09, .315), '#2b3033'], [ring(.05, .014, x * 1.4, 1.88, 0), '#8b9599', 'steel']);
  L.push([plate(.2, .2, .27, 1.42, .29), '#ffffff', 'warn'], [plate(.18, .18, -.27, 1.42, .29), '#ffffff', 'nameAcb'], ...['#e0392b', '#2fae58', '#f0b52c'].map((c, i) => [pipe('z', .018, .03, -.35 + i * .08, 1.25, .295, 8), c]), ...[-1, 1].map(s => [plate(.34, .5, s * .53, 1.25, 0, s * Math.PI / 2), '#dfe4e4', 'louver']));
  for (let i = 0; i < 5; i++) { const x = -.4 + i * .2; L.push([cyl(.032, .46, x, .55, -.32, 7), '#1b2023'], [cyl(.05, .05, x, .79, -.32, 8), '#59636a', 'steel']); } L.push([box(1.0, .1, .14, 0, .85, -.32), '#aab4b7', 'steel'], [box(1.0, .1, .2, 0, .37, -.36), '#aab4b7', 'steel']); return merge(L);
}

// ---- PV Station ----
function transformer() {
  const T = '#7f8f86', E = '#6f7f77', F = '#73837a', L = [[loft([[2.2, 1.35, .26, .08], [2.3, 1.45, .32, .1], [2.3, 1.45, 1.96, .1], [2.24, 1.4, 2.0, .1]]), T], [box(2.46, .07, 1.6, 0, 2.03, 0), E]];
  for (const s of [-1, 1]) { // 底座滑軌、加勁肋、法蘭螺栓，以及兩側的散熱片組與集油管
    L.push([box(2.6, .16, .16, 0, .08, s * .5), '#4c5855'], [box(.16, .12, 1.4, s * .9, .2, 0), '#5c6965']); for (const z of [-.5, 0, .5]) L.push([box(.05, 1.5, .07, s * 1.165, 1.15, z), E]);
    for (let i = 0; i < 10; i++) L.push([cyl(.022, .03, -1.08 + i * .24, 2.08, s * .75, 6), '#a7b0b3', 'steel']);
    for (const y of [.52, 1.84]) L.push([pipe('x', .055, 2.16, 0, y, s * .88, 8), E], ...[-.8, .8].map(x => [pipe('z', .05, .2, x, y, s * .8, 8), E])); for (let i = 0; i < 12; i++) L.push([box(.035, 1.46, .5, -.99 + i * .18, 1.18, s * 1.14), F]); for (const y of [.75, 1.6]) L.push([box(2.05, .04, .03, 0, y, s * 1.4), E, 'steel']);
  }
  // 儲油櫃、氣體繼電器、油位計與吸濕器
  L.push([pipe('x', .3, 1.9, -.1, 2.78, -.55, 18), T], ...[-1.06, .86].map(x => [pipe('x', .335, .04, x, 2.78, -.55, 18), E]), ...[-.7, .5].map(x => [box(.08, .46, .34, x, 2.28, -.55), E]), [cyl(.04, .5, .1, 2.3, -.45, 8), E], [box(.16, .13, .15, .1, 2.27, -.45), '#5c6965'], [plate(.3, .3, .885, 2.78, -.55, Math.PI / 2), '#ffffff', 'gauge'], [cyl(.018, .7, -1.2, 2.3, -.55, 6), E], [cyl(.055, .22, -1.2, 1.9, -.55, 8), '#c9793a']);
  // 高壓套管：升高座、瓷芯、傘裙與接線端子；低壓套管在後方
  for (const x of [-.7, 0, .7]) { L.push([cyl(.14, .14, x, 2.12, .25, 12), E], [cyl(.065, .72, x, 2.52, .25, 10, .045), '#7a3b22'], [cyl(.028, .18, x, 2.95, .25, 8), '#c9a14a', 'steel']); for (let k = 0; k < 6; k++) L.push([cyl(.155 - k * .008, .04, x, 2.25 + k * .1, .25, 12, .07), '#8a4528']); }
  for (let i = 0; i < 4; i++) L.push([cyl(.05, .22, -.45 + i * .3, 2.16, -.12, 8, .035), '#b9a184'], [cyl(.02, .08, -.45 + i * .3, 2.3, -.12, 6), '#c9a14a', 'steel']);
  // 控制箱、溫度計、銘牌與警示牌
  L.push([cabinet(.26, .84, .62, .03, .8).translate(1.32, 0, .22), '#d8dcd9'], [plate(.54, .76, 1.453, 1.22, .22, Math.PI / 2), '#e6e9e6', 'door'], ...[-.22, -.36].map(z => [plate(.13, .13, 1.195, 1.78, z, Math.PI / 2), '#ffffff', 'gauge']), [cyl(.03, .6, 1.32, .5, .4, 7), '#1b2023'], [cyl(.03, .6, 1.32, .5, .1, 7), '#1b2023'], [plate(.34, .34, -1.155, 1.45, .25, -Math.PI / 2), '#ffffff', 'nameTr'], [plate(.34, .34, -1.155, 1.45, -.25, -Math.PI / 2), '#ffffff', 'warn']);
  L.push([pipe('z', .04, .16, -1.0, .36, .78, 8), '#8f2114'], [ring(.075, .014, -1.0, .36, .87), '#c8321f'], [box(.02, .3, .05, .95, .16, .72), '#3c9a48']);
  // 防油堤
  for (const [w, d, x, z] of [[5.2, .16, 0, 2], [5.2, .16, 0, -2], [.16, 4, 2.6, 0], [.16, 4, -2.6, 0]]) L.push([box(w, .4, d, x, .2, z), '#b1afa6'], [box(w + .04, .03, d + .04, x, .415, z), '#c6c4bb']); for (const x of [-2.3, 2.3]) L.push([plate(.5, .3, x, .2, 2.085), '#ffffff', 'stripes']); L.push([plate(.3, .3, -1.8, .21, 2.085), '#ffffff', 'warn'], [plate(.3, .3, -1.4, .21, 2.085), '#ffffff', 'nameTr']); return merge(L);
}
function switchgear() {
  const D = '#aeb7b6', L = [[box(4.0, .18, 1.75, 0, .09, 0), '#6c7477'], [loft([[3.9, 1.7, 2.38, .04], [4.02, 1.92, 2.42, .04], [4.02, 1.92, 2.47, .04], [3.8, 1.6, 2.5, .04]]), '#8a9498']];
  for (let i = 0; i < 4; i++) { // 每面盤由下而上：電纜室、斷路器室、低壓控制室
    const x = -1.42 + i * .95; L.push([box(.92, 2.2, 1.5, x, 1.28, 0), '#d5dad7'], ...rim(.84, 1.02, x, .78, .765, D), [plate(.77, .95, x, .78, .757), '#e0e4e1', 'door'], ...rim(.84, .38, x, 1.51, .765, D), [plate(.77, .31, x, 1.51, .757), '#cfd5d3', 'louver'], ...rim(.84, .32, x, 1.88, .765, D), [plate(.42, .26, x - .17, 1.88, .76), '#ffffff', 'relay'], [plate(.2, .2, x + .25, 1.88, .762), '#ffffff', 'warn']);
    L.push([box(.05, .24, .05, x + .3, 1.05, .79), '#2b3033'], [box(.05, .07, .055, x + .3, 1.2, .792), '#d43b22'], [pipe('z', .025, .03, x - .3, 1.2, .775, 8), '#2fae58'], [pipe('z', .025, .03, x - .22, 1.2, .775, 8), '#e0392b'], [plate(.7, .5, x, .75, -.752, Math.PI), '#d5dad7', 'louver'], [plate(.74, .8, x, 1.75, -.752, Math.PI), '#d5dad7', 'door'], [box(.7, .035, 1.0, x, 2.515, -.1), '#9ca6a9', 'steel'], [cyl(.045, .1, x, .23, .6, 8), '#1b2023']);
  }
  L.push([plate(.2, .2, -1.68, .9, .775), '#ffffff', 'nameHv'], [plate(.24, .24, -1.882, 1.9, .3, -Math.PI / 2), '#ffffff', 'warn'], [plate(.24, .24, 1.892, 1.9, .3, Math.PI / 2), '#ffffff', 'warn'], [box(1.6, .05, .4, 0, 2.12, .93), '#8b9599', 'steel']); // 與併接線路相接的支持礙子
  for (const x of [-.6, 0, .6]) { L.push([cyl(.05, .26, x, 2.27, 1.0, 8, .035), '#7a3b22'], [cyl(.02, .05, x, 2.42, 1.0, 6), '#c9a14a', 'steel']); for (let k = 0; k < 3; k++) L.push([cyl(.09, .025, x, 2.2 + k * .07, 1.0, 10, .05), '#8a4528']); } return merge(L);
}
// 低壓盤室與監控室共用同一種預鑄機房
function room(w, color, name, mast) {
  const door = -w / 2 + .9, vent = w / 2 - .9, D = '#8a9599', L = [[box(w + .12, .16, 2.95, 0, .08, 0), '#7d8587'], [box(w, 2.72, 2.8, 0, 1.5, 0), color], [loft([[w + .04, 2.84, 2.84, .05], [w + .24, 3.06, 2.9, .06], [w + .24, 3.06, 3.0, .06], [w - .1, 2.7, 3.07, .05]]), '#98a2a4']];
  for (let x = -w / 2 + .12; x < w / 2; x += .4) for (const s of [-1, 1]) if (s < 0 || Math.abs(x - door) > .62 && Math.abs(x - vent) > .68) L.push([box(.09, 2.56, .025, x, 1.48, s * 1.41), color]); // 壓型鋼板
  L.push(...rim(1.05, 2.12, door, 1.24, 1.42, D, .05, .05), [plate(.95, 2.02, door, 1.24, 1.41), '#7b898d', 'door'], [box(1.15, .04, .4, door, 2.42, 1.58), '#98a2a4', 'steel'], [box(.24, .09, .1, door, 2.33, 1.46), '#f7f3d8'], [box(1.05, .12, .5, door, .1, 1.66), '#a9aaa2'], ...rim(1.2, .8, vent, 2.15, 1.42, D), [plate(1.13, .73, vent, 2.15, 1.41), '#d8dddb', 'louver'], [plate(.28, .28, door + .8, 1.95, 1.43), '#ffffff', 'warn'], [plate(.28, .28, door + .8, 1.6, 1.43), '#ffffff', name]);
  // 空調室外機與電纜進線
  L.push([cabinet(.86, .62, .38, .03, .5).translate(w / 2 - .7, 0, 1.66), '#eceeed'], [plate(.52, .52, w / 2 - .78, .81, 1.854), '#ffffff', 'fan'], ...[-.3, .3].map(x => [box(.05, .34, .36, w / 2 - .7 + x, .33, 1.66), '#8b9498', 'steel']), [cyl(.03, 1.0, w / 2 - .2, 1.2, 1.5, 7), '#e6e8e6']);
  const n = w > 4 ? 6 : 4; L.push([box(.2, .34, n * .22 + .1, w / 2 + .06, .42, -.3), '#9ca6a9', 'steel'], ...range(n, i => [cyl(.045, .3, w / 2 + .09, .15, -.3 + (i - (n - 1) / 2) * .22, 7), '#1b2023']));
  if (mast) L.push([cyl(.04, 2.2, .8, 4, -.8), '#8b9498', 'steel'], [new THREE.SphereGeometry(.42, 12, 6, 0, 6.3, 0, 1.1).rotateX(1.2).translate(.8, 4.4, -.6), '#eceeed'], [cyl(.02, 1.6, -.6, 3.8, -.9), '#8b9498', 'steel'], ...[0, 1, 2].map(i => [box(.5 - i * .1, .015, .015, -.6, 4.1 + i * .16, -.9), '#8b9498', 'steel'])); return merge(L);
}

const GEOMETRY = {
  panel, pontoon, walkway, lug, trayX: () => tray(false), trayZ: () => tray(true), unitBox: () => box(1, 1, 1), cleat, anchor, buoy, cableFloat, inverter, acb,
  rope: () => new THREE.CylinderGeometry(.045, .045, 1, 6).translate(0, .5, 0),
  'station:tr': transformer, 'station:hv': switchgear, 'station:lv': () => room(5, '#d9d6c9', 'nameLv'), 'station:scada': () => room(3.5, '#cfd6d4', 'nameScada', true),
};

// ---- 隨浮台剛體移動的實例化材質 ----
// tBlk 第 0 列為浮台位置，w 分量是該處的水面高度（與水面著色器同一個波浪函式），第 1 列為姿態四元數
const VS_HEAD = `attribute vec3 iPos; attribute vec3 iScl; attribute float iBlk; attribute vec4 iSt; uniform sampler2D tBlk; varying vec4 vSt; varying vec3 vLoc; varying float vWet;
vec3 qrot(vec4 q, vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
`;
const VS_B = `vec4 bq=texelFetch(tBlk,ivec2(int(iBlk+.5),1),0), bw=texelFetch(tBlk,ivec2(int(iBlk+.5),0),0); vSt=iSt; vLoc=position;
float ct=cos(iSt.z), st_=sin(iSt.z); mat3 tl=mat3(1.,0.,0., 0.,ct,st_, 0.,-st_,ct);`;
const VS_N = `${VS_B}
vec3 objectNormal=qrot(bq,tl*(normal/iScl)); objectNormal=normalize(objectNormal);`;
const VS_P = `vec3 transformed = iSt.x>8.5 ? vec3(0.,-900.,0.) : qrot(bq, tl*(position*iScl)+iPos-vec3(0.,iSt.y,0.))+bw.xyz; vWet=bw.w-transformed.y;`;
const VS_TILE = `#include <uv_vertex>
#ifdef USE_MAP
 vMapUv*=iScl.xz;
#endif
#ifdef USE_BUMPMAP
 vBumpMapUv*=iScl.xz;
#endif
#ifdef USE_ROUGHNESSMAP
 vRoughnessMapUv*=iScl.xz;
#endif
`;
const FS_HEAD = 'varying vec4 vSt; varying vec3 vLoc; varying float vWet; uniform float uMark,uStorm; uniform sampler2D tCrack;\n';
const FS_SEAM = ' { vec2 e=.5-abs(vLoc.xz); diffuseColor.rgb*=mix(.55,1.,smoothstep(.0,.045,min(e.x,e.y))); }\n'; // 走道單元之間的接縫
// 水線附近與暴雨中的塑膠表面顏色較深、較光滑，離水的部分保持乾燥霧面
const FS_WET = ' float wet=max(smoothstep(-.09-.22*uStorm,-.015,vWet),uStorm*.55); diffuseColor.rgb*=mix(vec3(1.),vec3(.66,.71,.68),wet);\n';
const FS_TINT = `
 float cd=floor(vSt.x+.5), fl=floor(vSt.w+.5);
 if(cd==1.) { FRAC }
 if(cd==3.) { float n=fract(sin(dot(floor(vLoc.xz*9.),vec2(12.9,78.2)))*43758.5); diffuseColor.rgb=mix(vec3(.018,.016,.015),vec3(.10,.085,.075),n*.7); }
 if(cd==4.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.30,.16,.42),.35);
 if(cd==7.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.14,.12),.55);
 if(uMark>.5){ if(fl==1.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.03,.02),.74); else if(fl==2.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.34,.0),.72); else if(fl==3.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.20,.28,.35),.55); }`;
const CRACKED = 'vec3 ck=texture2D(tCrack,vec2(vLoc.x*.42+.4,vLoc.z*.85+.5)).rgb; diffuseColor.rgb=mix(diffuseColor.rgb*1.15+vec3(.03,.035,.04),vec3(.80,.86,.88),ck.r*.85);';
// U 為 view.js 的共用 uniform。wet 為乾濕變化，tile 讓貼圖依實例的實際尺寸重複，seam 為單元接縫
export function patch(m, U, { frac = 'diffuseColor.rgb*=.8;', wet = false, tile = false, seam = false } = {}) {
  m.onBeforeCompile = s => {
    s.uniforms.tBlk = U.blk; s.uniforms.uMark = U.mark; s.uniforms.uStorm = U.storm; s.uniforms.tCrack = U.crack;
    s.vertexShader = VS_HEAD + s.vertexShader.replace('#include <beginnormal_vertex>', VS_N).replace('#include <begin_vertex>', VS_P); if (tile) s.vertexShader = s.vertexShader.replace('#include <uv_vertex>', VS_TILE);
    s.fragmentShader = FS_HEAD + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${seam ? FS_SEAM : ''}${wet ? FS_WET : ''}${FS_TINT.replace('FRAC', frac)}`); if (wet) s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.17,wet*.9);');
  }; m.customProgramCacheKey = () => ['blk', wet, tile, seam, frac].join(); return m;
}
function depthMaterial(U) { const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); m.onBeforeCompile = s => { s.uniforms.tBlk = U.blk; s.vertexShader = VS_HEAD + s.vertexShader.replace('#include <begin_vertex>', VS_B + VS_P); }; return m; }

// 套上一組貼圖。鍵值 metal 表示連同金屬度一起讀取
const skin = (t, bump, { metal, ...o } = {}) => new THREE.MeshStandardMaterial({ map: t.map, bumpMap: t.surface, bumpScale: bump, roughnessMap: t.surface, roughness: 1, ...(metal ? { metalnessMap: t.surface, metalness: 1 } : {}), ...o });
const MATERIALS = {
  panel: (T, U) => patch(skin(T.get('module'), .3, { metal: true }), U, { frac: CRACKED }),
  panelLoose: T => skin(T.get('module'), .3, { metal: true }),
  pontoon: (T, U) => patch(skin(T.get('hdpe'), .35, { vertexColors: true }), U, { wet: true }),
  walkway: (T, U) => patch(skin(T.get('tread'), .5, { color: 0xd2d7d4 }), U, { wet: true, tile: true, seam: true }),
  equipment: (T, U) => patch(skin(T.get('plates'), .4, { metal: true, vertexColors: true }), U),
  steel: (_, U) => patch(new THREE.MeshStandardMaterial({ color: 0x9aa5a8, roughness: .45, metalness: .5 }), U),
  marine: T => skin(T.get('plates'), .4, { metal: true, vertexColors: true }),
  rope: () => new THREE.MeshStandardMaterial({ roughness: .8 }),
  depth: (_, U) => depthMaterial(U),
  // PV Station 每種設備各一份，受損時才能分別變色
  station: T => skin(T.get('plates'), .4, { metal: true, vertexColors: true }),
};

// ---- 共用資產：同名只建立一次 ----
export class EquipmentAssets {
  constructor(U, createCanvas) { this.U = U; this.textures = new TextureLibrary(createCanvas); this.materials = new Map(); this.geometries = new Map(); this.freed = { materials: 0, geometries: 0 }; this.detail = true; this.disposed = false; }
  take(pool, name, make) { const hit = pool.get(name); if (hit) return hit; if (this.disposed) throw new Error('設備資產已釋放'); if (!make) throw new Error(`未知的設備資產：${name}`); const v = make(); v.name = name; pool.set(name, v); return v; }
  geometry(name) { return this.take(this.geometries, name, GEOMETRY[name]); }
  material(name) { const f = MATERIALS[name.split(':')[0]]; return this.take(this.materials, name, f && (() => { const m = f(this.textures, this.U); m.userData.bump = m.bumpMap; if (!this.detail) m.bumpMap = null; return m; })); }
  crack() { return this.textures.get('crack').map; }
  setDetail(on) { this.detail = on; for (const m of this.materials.values()) { const want = on ? m.userData.bump ?? null : null; if ('bumpMap' in m && m.bumpMap !== want) { m.bumpMap = want; m.needsUpdate = true; } } } // 只開關細微凹凸，形狀與顏色不變
  get stats() { return { textures: this.textures.size, materials: this.materials.size, geometries: this.geometries.size, texturesDisposed: this.textures.disposed, materialsDisposed: this.freed.materials, geometriesDisposed: this.freed.geometries, detail: this.detail, disposed: this.disposed }; }
  dispose() {
    if (this.disposed) return; this.disposed = true; this.textures.dispose();
    for (const k of ['materials', 'geometries']) { for (const v of this[k].values()) { v.dispose(); this.freed[k]++; } this[k].clear(); }
  }
}
// 同一組 uniform 共用一份資產。釋放之後再呼叫會建立新的
const shared = new WeakMap();
export function sharedAssets(U, createCanvas) { let a = shared.get(U); if (!a || a.disposed) shared.set(U, a = new EquipmentAssets(U, createCanvas)); return a; }

// ---- 配置：由案場設定算出位置 ----
// 每一列為 [浮台編號, x, y, z, 比例 x, 比例 y, 比例 z]，座標相對於浮台
const flat = (site, f) => site.blocks.flatMap((B, b) => f(B, b));
const sideOf = v => Math.sign(v.lx) || 1, EDGE = 3 * PX, ROW = PZ - .02; // EDGE 為浮台半寬，ROW 為橋架所在的走道中心
const mods = (site, b, f) => range(site.perBlock, k => f(...modLocal(k), b));
const aisle = (site, B) => B.bx & 1 && B.bx < site.grid.bx - 1; // 右側有單元間主走道
const runsX = site => flat(site, (B, b) => B.bz % 4 === 1 ? [[b, B.bx & 1 ? .5 : 0, .375, ROW, 6 * PX + (B.bx & 1 ? 1.1 : 0), 1, 1]] : []).concat([...site.inverters.map(v => [v, v.lz + .4]), ...site.acbs.map(v => [v, v.lz])].map(([v, z]) => { const L = Math.max(.1, Math.abs(v.lx) - EDGE); return [v.b, sideOf(v) * (EDGE + L / 2), .47, z, L, 1, 1]; }));
// 沿 z 的橋架：單元間主走道，以及把同一島 Inverter 串到匯流箱的外緣交流橋架
function runsZ(site) {
  const span = new Map(); for (const v of site.inverters) { const B = site.blocks[v.b], k = `${B.isl}:${B.bx}`, q = span.get(k) || span.set(k, { lo: B.bz, hi: B.bz, s: sideOf(v) }).get(k); q.lo = Math.min(q.lo, B.bz); q.hi = Math.max(q.hi, B.bz); }
  return flat(site, (B, b) => { const L = 2 * PZ + UGZ, out = []; if (aisle(site, B)) out.push([b, EDGE + .82, .365, 0, 1, 1, L]); const q = span.get(`${B.isl}:${B.bx}`); if (q && B.bz >= q.lo && B.bz <= q.hi) out.push([b, q.s * (EDGE + .96), .365, 0, 1, 1, L]); return out; });
}
// 橋架夾具約每 1.2 m 一個，下緣落在走道面，兼作支腳。axis 為橋架長度所在的欄位
const clamps = (items, axis) => items.flatMap(q => { const L = q[axis], n = Math.max(2, Math.round(L / 1.2)); return range(n, i => { const o = (i + .5 - n / 2) * L / n, thin = [.055, .19, .33]; if (axis === 6) thin.reverse(); return [q[0], q[1] + (axis === 4 ? o : 0), q[2] + .01, q[3] + (axis === 6 ? o : 0), ...thin]; }); });
export const LAYOUT = {
  panels: site => flat(site, (_, b) => mods(site, b, (x, z) => [b, x, .62, z - .12])),
  pontoons: site => flat(site, (_, b) => mods(site, b, (x, z) => [b, x, 0, z - .12])),
  // 前面依序為每片模組旁的走道，編號與模組相同，燒毀時才會標示在正確位置；之後是主走道、外圍走道與設備平台
  walkways(site) {
    const { grid } = site, L = flat(site, (_, b) => mods(site, b, (x, z) => [b, x, 0, z + .74, 2.26, 1, .5]));
    site.blocks.forEach((B, b) => {
      if (aisle(site, B)) for (const o of [-.95, .95]) L.push([b, EDGE + UGX / 2, 0, o, .98, 1.05, 1.78]);
      for (let c = 0; c < 6; c++) { if (B.bz === 0) L.push([b, (c - 2.5) * PX, 0, -PZ - .62, 2.26, 1.05, 1.0]); if (B.bz === grid.bz - 1) L.push([b, (c - 2.5) * PX, 0, PZ + .7, 2.26, 1.05, .92]); }
      for (const o of [-.95, .95]) { if (B.bx === 0) L.push([b, -EDGE - .58, 0, o, 1.06, 1.05, 1.78]); if (B.bx === grid.bx - 1) L.push([b, EDGE + .58, 0, o, 1.06, 1.05, 1.78]); }
    });
    for (const v of [...site.inverters, ...site.acbs]) for (const x of [-.62, .62]) for (const z of [-.62, .62]) L.push([v.b, v.lx + x, 0, v.lz + z, 1.18, 1.1, 1.18]); return L;
  },
  // 走道單元之間的連接耳，以及浮台剛體之間的插銷
  connectors: site => flat(site, (_, b) => mods(site, b, (x, z) => [b, x + PX / 2, .27, z + .74]).filter((_, k) => k % 6 < 5)).concat(site.pins.map(p => [p.a, p.ax, .31, p.az])),
  traysX: runsX, traysZ: runsZ,
  // 繫纜橫梁與橋架夾具都是縮放後的單位方塊，共用一個網格
  steelwork: site => site.lines.map(l => { const ns = Math.abs(l.lz) > 1; return [l.b, l.lx, .28, l.lz, ns ? 4.2 : .16, .16, ns ? .16 : 2.6]; }).concat(clamps(runsX(site), 4), clamps(runsZ(site), 6)),
  cleats: site => site.lines.map(l => [l.b, l.lx, .36, l.lz]),
  inverters: site => site.inverters.map(v => [v.b, v.lx, 0, v.lz]),
  acbs: site => site.acbs.map(v => [v.b, v.lx, 0, v.lz]),
};
// 浮式電纜每 4.2 m 一個浮筒，兩端各約 20 m 為上岸與預留段
export const FLOAT_GAP = 4.2, FLOAT_SKIP = 40;
export const floatsOn = T => Math.max(2, Math.floor((T.len - FLOAT_SKIP) / FLOAT_GAP) + 1);

// 隨浮台移動的實例化網格，容量等於位置清單的長度
function inst(assets, geo, mat, items, shadow) {
  const n = items.length, src = assets.geometry(geo), g = new THREE.InstancedBufferGeometry(); g.index = src.index; for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
  const p = new Float32Array(n * 3), s = new Float32Array(n * 3).fill(1), b = new Float32Array(n), st = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); st.setUsage(THREE.DynamicDrawUsage);
  items.forEach((q, i) => { b[i] = q[0]; p.set(q.slice(1, 4), i * 3); if (q.length > 4) s.set(q.slice(4, 7), i * 3); });
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(p, 3)); g.setAttribute('iScl', new THREE.InstancedBufferAttribute(s, 3)); g.setAttribute('iBlk', new THREE.InstancedBufferAttribute(b, 1)); g.setAttribute('iSt', st); g.instanceCount = n;
  const m = new THREE.Mesh(g, assets.material(mat)); m.frustumCulled = false; m.receiveShadow = true; if (shadow) { m.castShadow = true; m.customDepthMaterial = assets.material('depth'); } m.st = st; return m;
}

// ---- 一座案場的全部設備 ----
export class Equipment {
  constructor(parent, assets, site) {
    const S = this.site = siteOf(site), M = this.meshes = {}; this.assets = assets; this.disposed = false; this.counts = {}; this.floatsPerTrunk = S.trunks.reduce((n, T) => Math.max(n, floatsOn(T)), 0);
    const put = (name, mesh, n) => { M[name] = mesh; mesh.name = name; this.counts[name] = n; parent.add(mesh); return mesh; };
    const fixed = (name, geo, mat, shadow) => { const L = LAYOUT[name](S); put(name, inst(assets, geo, mat, L, shadow), L.length); };
    const free = (name, geo, mat, n, shadow, tint) => { const m = put(name, new THREE.InstancedMesh(assets.geometry(geo), assets.material(mat), n), n), c = C(0xffffff); m.frustumCulled = false; m.castShadow = shadow; if (tint) for (let i = 0; i < n; i++) m.setColorAt(i, c); return m; };
    fixed('panels', 'panel', 'panel', true); free('loosePanels', 'panel', 'panelLoose', this.counts.panels, true).count = 0; // 最多就是全部模組都脫落
    fixed('pontoons', 'pontoon', 'pontoon', true); fixed('walkways', 'walkway', 'walkway', true); fixed('connectors', 'lug', 'equipment');
    fixed('traysX', 'trayX', 'equipment'); fixed('traysZ', 'trayZ', 'equipment'); fixed('steelwork', 'unitBox', 'steel');
    fixed('inverters', 'inverter', 'equipment', true); fixed('acbs', 'acb', 'equipment', true);
    fixed('cleats', 'cleat', 'equipment'); free('ropes', 'rope', 'rope', S.lines.length, false, true); free('buoys', 'buoy', 'marine', S.lines.length, true, true);
    const a = free('anchors', 'anchor', 'marine', S.lines.length, false), m = new THREE.Matrix4(); S.lines.forEach((l, i) => a.setMatrixAt(i, m.makeTranslation(l.ax, l.ay, l.az)));
    free('cableFloats', 'cableFloat', 'marine', S.trunks.length * this.floatsPerTrunk, true, true);
    // 每座電站各有四件設備。幾何共用，材質依電站分開，受損時才能分別變色。第一座沿用原本的名稱
    this.stations = S.stations.map((T, i) => { const set = {}; for (const k in T) { const id = i ? `station:${i}:${k}` : `station:${k}`, o = put(id, new THREE.Mesh(assets.geometry(`station:${k}`), assets.material(id)), 1); o.castShadow = o.receiveShadow = true; o.position.set(T[k].x, GY + PAD.h, T[k].z); set[k] = o; } return set; });
    this.station = this.stations[0] || {}; for (const [k, n] of Object.entries(this.counts)) if (!n) M[k].visible = false; // 沒有這種設備時不送出空的繪圖指令
  }
  get stats() { return { ...this.assets.stats, islands: this.site.islands.length, meshes: Object.keys(this.meshes).length, instances: { ...this.counts }, siteDisposed: this.disposed }; }
  // 只釋放這座案場的 GPU 資源。共用幾何的 CPU 資料仍在快取，下次使用時會重新上傳，所以換案場要先 dispose() 再建立新的
  dispose() {
    if (this.disposed) return; this.disposed = true; for (const m of Object.values(this.meshes)) { m.removeFromParent(); if (m.isInstancedMesh) m.dispose(); m.geometry.dispose(); } this.meshes = {}; this.station = {}; this.stations = []; this.counts = {};
  }
}
// 浮標停在錨定塊正上方的水面。水位低於池底時擱在池底
export const buoyHeight = (sea, l) => Math.max(sea, l.ay + .2, -POND.depth + .2);
