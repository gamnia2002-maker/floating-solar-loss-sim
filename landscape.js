// 案場周邊配置、鏡位、陰影範圍與場景標籤。純計算，只讀取 plant.js 的案場資料，不依賴 Three.js
// 所有算式以標準案場校準：標準案場的比例值都是 1，其他規模依案場範圍等比調整
import { DEFAULT_PLANT, rng } from './plant.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v)), range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const FOV = 38; // 主鏡頭的垂直視角（度）

// ---- 範圍 ----
const union = (a, b) => ({ x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), z0: Math.min(a.z0, b.z0), z1: Math.max(a.z1, b.z1) });
// 每座岸上電站的場區中心，由西向東排列
export const stationPads = ({ PAD, stations }) => stations.map(s => ({ x: s.hv.x + 10, z: PAD.z }));
export function plantBounds(plant) {
  const { ISL, HW, HD, PAD, POND } = plant, pads = stationPads(plant), xs = ISL.map(I => I.x), zs = ISL.map(I => I.z);
  const islands = { x0: Math.min(...xs) - HW, x1: Math.max(...xs) + HW, z0: Math.min(...zs) - HD, z1: Math.max(...zs) + HD };
  const shore = { x0: pads[0].x - PAD.hx, x1: pads.at(-1).x + PAD.hx, z0: PAD.z - PAD.hz, z1: PAD.z + PAD.hz };
  const pond = { x0: -POND.hx, x1: POND.hx, z0: -POND.hz, z1: POND.hz }, all = union(islands, shore);
  return { islands, shore, pond, all, radius: Math.hypot(all.x1 - all.x0, all.z1 - all.z0) / 2 };
}
const STD = DEFAULT_PLANT, BASE = plantBounds(STD);

// 周邊農地與魚塭的縮放比例：最內側的邊界要讓開堤岸、道路、電站場區與電桿
const crowd = p => { const { POND: { hx, hz } } = p, { shore } = plantBounds(p); return Math.max((hx + 14) / 195, (hz + 22) / 140, (hz + 46) / 165, (Math.max(-shore.x0, shore.x1) + 6) / 195); };
export const siteScale = plant => crowd(plant) / crowd(STD);
// 遠景比例，用於遠山、外圍地面、霧與鏡頭的遠端範圍。小型案場維持標準值
export const worldScale = plant => Math.max(1, siteScale(plant) * .75, plantBounds(plant).radius / BASE.radius);

// ---- 堤岸與岸上設施 ----
// 距水岸線 o 公尺處的地面高度，與 view.js 的護坡斷面相同
export function bankHeight(o, { depth, free } = STD.POND) {
  if (o <= -4.4) return -depth; if (o < .6) return -depth + (o + 4.4) / 5 * (depth + .55); return o < 2.4 ? .55 + (o - .6) / 1.8 * (free - .55) : free;
}
// 從 start 開始往兩側找位置，與 taken 都相距 gap 以上
const clearOf = (start, taken, gap) => { for (let k = 0; k < 40; k++) { const x = start + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 3; if (taken.every(t => Math.abs(t - x) >= gap)) return x; } return start; };
// 每條水道一座人孔。電纜溝沿堤岸道路外側連接人孔與使用中的電站，備用電站不接電纜溝
export function shoreWorks(plant) {
  const { POND, PAD, trunks, stations, pondOut } = plant, G = POND.free, z0 = POND.hz, trench = z0 + 11.6;
  const hub = t => Math.round((2 * t.p[4][0] - t.p[1][0]) * 100) / 100 + 0; // 由電纜路徑的偏移量還原水道中心
  const manholes = [...new Set(trunks.map(hub))].sort((a, b) => a - b).map(x => ({ x, z: z0 + 8.5 }));
  const pipes = trunks.map(t => { const x = t.p[4][0], m = hub(t); return [[x, .1, z0 - 1.2], [x, .75, z0 + .4], [x, G + .12, z0 + 2.8], [m + (x - m) * .5, G + .1, z0 + 8]].map(([a, y, c]) => [a, Math.max(y, bankHeight(pondOut(a, c)[0], POND) + .1), c]); });
  const used = new Set(trunks.map(t => t.station)), ends = stationPads(plant).filter((_, i) => used.has(i)).map(p => p.x + 5.6), xs = [...manholes.map(m => m.x), ...ends], lids = []; // [x, z, 是否沿 z 方向]
  for (let x = Math.min(...xs); x <= Math.max(...xs) + .5; x += 1.02) lids.push([x, trench, 0]);
  for (const x of ends) for (let d = .95; d < 4; d += 1.02) lids.push([x, trench + d, 1]);
  for (const m of manholes) lids.push([m.x, z0 + 10.4, 1]);
  // 併接電桿：每座電站的高壓盤前一支，其餘以 52 m 以內的間距補滿
  const taps = stations.map(s => s.hv.x), stops = [Math.min(-(POND.hx + 48), taps[0] - 25), ...taps, Math.max(POND.hx + 63, taps.at(-1) + 25)], poles = [stops[0]];
  for (let i = 1; i < stops.length; i++) { const gap = stops[i] - stops[i - 1], n = Math.ceil(gap / 52); for (let k = 1; k <= n; k++) poles.push(k === n ? stops[i] : stops[i - 1] + gap * k / n); }
  return { manholes, pipes, lids, poles, taps, poleZ: PAD.z + 13, mast: { x: clearOf(-22, manholes.map(m => m.x), 4), z: z0 + 9 } };
}

// 周邊魚塭與田區：[x, z, 寬, 深]。等比縮放，所以彼此不會重疊
const FIELDS = [[-240, -60, 90, 120], [-240, 85, 90, 130], [-345, 0, 80, 200], [245, -90, 100, 90], [245, 20, 100, 90], [360, -30, 90, 190], [-90, -195, 150, 110], [90, -205, 160, 130], [-20, -330, 340, 80], [-150, 210, 160, 90], [170, 215, 180, 90], [0, 330, 420, 90], [-330, 230, 110, 140], [350, 200, 120, 170]];
export const fieldRects = plant => { const k = siteScale(plant); return FIELDS.map(q => q.map(v => v * k)); };
// 樹：北側堤岸一整排，其餘散布在田區之間。回傳 [x, z, 比例, 高度比例, 旋轉]，同一案場每次結果相同
export function treeSpots(plant) {
  const R = rng(77), { POND: { hx, hz }, PAD, pondOut } = plant, { shore } = plantBounds(plant), k = siteScale(plant), fields = fieldRects(plant), half = hx + 18, row = Math.round(half * 2 / 4.2);
  const blocked = (x, z) => pondOut(x, z)[0] < 12 || z > hz && z < PAD.z + 28 && x > shore.x0 - 71 && x < shore.x1 + 45 || fields.some(q => Math.abs(x - q[0]) < q[2] / 2 + 2 && Math.abs(z - q[1]) < q[3] / 2 + 2);
  return range(row + Math.round(108 * clamp(k, .6, 1.8)), i => {
    let x, z, n = 0; do { if (i < row) { x = (i / row - .5) * 2 * half; z = -(hz + 14 + R() * 5); } else { x = (R() - .5) * 760 * k; z = (R() - .5) * 700 * k; } } while (n++ < 50 && blocked(x, z));
    const s = .7 + R() * .9; return [x, z, s, .85 + R() * .4, R() * 6];
  });
}

// ---- 鏡位 ----
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const corners = ({ x0, x1, z0, z1 }, ...ys) => ys.flatMap(y => [[x0, y, z0], [x1, y, z0], [x0, y, z1], [x1, y, z1]]);
// 鏡頭在 target + dir * 距離、看向 target 時，讓所有點都落在畫面內的最短距離
export function fitDistance(points, target, dir, aspect, fov = FOV) {
  const t = Math.tan(fov * Math.PI / 360), h = Math.hypot(dir[0], dir[2]), right = [dir[2] / h, 0, -dir[0] / h], up = [dir[1] * right[2], dir[2] * right[0] - dir[0] * right[2], -dir[1] * right[0]];
  return Math.max(...points.map(p => { const q = p.map((v, i) => v - target[i]); return dot(q, dir) + Math.max(Math.abs(dot(q, right)) / (t * aspect), Math.abs(dot(q, up)) / t); }));
}
// 必須入鏡的範圍：浮島與電站場區。俯視另外包含整個水庫
const overall = p => { const b = plantBounds(p), G = p.POND.free; return [...corners(b.islands, 0, 2), ...corners(b.shore, G, G + 6)]; };
const above = p => { const b = plantBounds(p), G = p.POND.free; return [...corners(b.pond, G), ...corners(b.shore, G, G + 6)]; };
const yards = p => { const G = p.POND.free; return corners(plantBounds(p).shore, G, G + 5); };
// 標準案場的某一點，換算到另一個案場範圍內的相同比例位置
const within = (a, b, x, z) => [b.x0 + (x - a.x0) / (a.x1 - a.x0) * (b.x1 - b.x0), 0, b.z0 + (z - a.z0) / (a.z1 - a.z0) * (b.z1 - b.z0)];
const topBounds = p => { const b = plantBounds(p); return union(b.pond, b.shore); };
const FIT = 1.02; // 自動取景至少保留 2% 餘裕
// 沿既有的觀看方向退到放得下的距離。標準案場原本的距離已足夠時維持不變，其他案場保留相同的留白比例
function framed(plant, pos, at, points, aspect, least = FIT) {
  const from = at(STD), offset = pos.map((v, i) => v - from[i]), dir = unit(offset), target = at(plant);
  const room = Math.hypot(...offset) / fitDistance(points(STD), from, dir, aspect), d = fitDistance(points(plant), target, dir, aspect) * Math.max(least, room);
  return [target.map((v, i) => v + dir[i] * d), target];
}
// 近景以設備為基準點，保留標準案場相對於同一種設備的位置。side 相反時左右對調
function beside(plant, anchor, pos, target, k = 1) {
  const a = anchor(STD), b = anchor(plant), m = (a.side ?? 1) * (b.side ?? 1), at = [b.x + (target[0] - a.x) * m, target[1], b.z + target[2] - a.z];
  return [[at[0] + (pos[0] - target[0]) * m * k, at[1] + (pos[1] - target[1]) * k, at[2] + (pos[2] - target[2]) * k], at];
}
// 最靠近南岸的一列中，最西側的浮島
export const frontIsland = ({ ISL }) => { const z = Math.max(...ISL.map(I => I.z)); return ISL.findIndex(I => I.z === z); };
const deck = p => { const I = p.ISL[frontIsland(p)]; return { x: I.x, z: I.z + p.HD * .42 }; };
const cabinet = p => { const s = frontIsland(p), L = p.inverters.filter(v => v.isl === s), v = L[L.length >> 1]; return { x: v.x, z: v.z, side: p.ISL[s].side }; };
const moorings = p => { const I = p.ISL[frontIsland(p)]; return { x: I.x + p.HW * .415, z: I.z + p.HD }; };

// 六個鏡位，每個都是 [鏡頭位置, 注視點]。直式與方形畫面要退得更遠
export function cameraPresets(plant, aspect) {
  const f = aspect < 1 ? 1.86 / Math.max(aspect, .55) * .74 : aspect < 1.4 ? 1.34 : 1;
  return {
    all: framed(plant, [104 * f, 84 * f, 196 * f], p => within(BASE.all, plantBounds(p).all, 2, 12), overall, aspect),
    top: framed(plant, [0, 330 * f, 1], p => within(topBounds(STD), topBounds(p), 0, 0), above, aspect),
    near: beside(plant, deck, [-34, 12, 92], [-52, 0, 52], clamp(plant.HW / STD.HW, .6, 1)),
    inv: beside(plant, cabinet, [9, 7, 58], [-8.5, 1, 44]),
    sta: framed(plant, [52, 17, 134], p => { const { shore } = plantBounds(p); return [(shore.x0 + shore.x1) / 2, 2, p.PAD.z - 1]; }, yards, aspect, plant.stations.length > 1 ? FIT : 0),
    under: beside(plant, moorings, [-22, 14, 104], [-34, -3, 72]),
  };
}
// 鏡頭可移動的範圍。最遠距離以窄長的直式畫面估算，不隨視窗大小改變
export function cameraLimits(plant) {
  const { shore, radius } = plantBounds(plant), { hx, hz } = plant.POND, V = cameraPresets(plant, .45), away = ([p, t]) => Math.hypot(...p.map((v, i) => v - t[i])), k = radius / BASE.radius, w = worldScale(plant);
  const side = Math.max(hx + 58, 20 - shore.x0, shore.x1 + 20);
  return { minDistance: clamp(9 * k, 5, 9), maxDistance: Math.max(620 * clamp(k, .4, 4), 1.15 * away(V.all), 1.15 * away(V.top)), x: [-side, side], z: [-(hz + 66), hz + 86], far: 4000 * w, pick: Math.max(420, Math.hypot(hx, hz) + 280) };
}

// ---- 陰影 ----
// 讓平行光的陰影範圍剛好包住案場。sun 為指向太陽的單位向量，回傳正方形範圍的中心、半寬與深度
const SHADE_MARGIN = 12, SHADE_BASE = 128; // 餘裕留給漂移的浮台、碼頭與繫泊設備；128 是原本固定的半寬
export function shadowFit(plant, sun) {
  const b = plantBounds(plant), m = SHADE_MARGIN, h = Math.hypot(sun[0], sun[2]) || 1e-6, right = [sun[2] / h, 0, -sun[0] / h], up = [sun[1] * right[2], sun[2] * right[0] - sun[0] * right[2], -sun[1] * right[0]];
  const pts = [...corners({ x0: b.islands.x0 - m, x1: b.islands.x1 + m, z0: b.islands.z0 - m, z1: b.islands.z1 + m }, -1, 6), ...corners(b.shore, 0, 8)], span = v => { const a = pts.map(p => dot(p, v)); return [Math.min(...a), Math.max(...a)]; };
  const [r0, r1] = span(right), [u0, u1] = span(up), [d0, d1] = span(sun), cr = (r0 + r1) / 2, cu = (u0 + u1) / 2, half = Math.max(r1 - r0, u1 - u0) / 2 + 0.01;
  return { center: right.map((v, i) => v * cr + up[i] * cu), half, distance: d1 + 120, near: 10, far: d1 - d0 + 160, texel: Math.max(1, half / SHADE_BASE) };
}

// ---- 場景標籤 ----
export const LABEL_H = 23, LABEL_GAP = 4; // 標籤高度與彼此的最小間距（像素）
// 投影後的分離偏移。items 依優先順序排列，每個都是 { x, y, w }：錨點的水平位置、標籤底邊與寬度
// 沒有重疊的標籤維持原位。重疊時先左右平移到剛好讓開的位置，平移不超過半個標籤，引線才指得到原本的錨點；仍放不下才往上移一列
// 回傳 dx（右移）與 up（上移）
export function spreadLabels(items) {
  const put = [], over = v => Math.max(0, v + LABEL_GAP - 1e-6);
  return items.map(({ x, y, w }) => {
    const side = Math.max(0, w / 2 - 8), l0 = x - w / 2, slides = [0, ...put.flatMap(q => [q.l + q.w + LABEL_GAP - l0, q.l - LABEL_GAP - w - l0])].filter(d => Math.abs(d) <= side).sort((a, b) => Math.abs(a) - Math.abs(b)); let best = null;
    for (let k = 0; k < 6 && best?.hit !== 0; k++) for (const dx of slides) {
      const up = k * (LABEL_H + LABEL_GAP), l = l0 + dx, b = y - up; let hit = 0;
      for (const q of put) hit += over(Math.min(l + w, q.l + q.w) - Math.max(l, q.l)) * over(Math.min(b, q.b) - Math.max(b, q.b) + LABEL_H);
      if (!best || hit < best.hit) best = { dx, up, hit, l, b, w }; if (!hit) break;
    }
    put.push(best); return { dx: best.dx, up: best.up };
  });
}
// t 為中文原文，由介面依語系翻譯。s 為浮島與電站等固定顯示的標籤，max 為顯示距離，x 表示只在透視水下時顯示
// s 與 g 都是全景會看到的標籤，介面以 spreadLabels() 讓它們互不重疊
export function sceneLabels(plant, works = shoreWorks(plant)) {
  const { ISL, DOCK, PAD, POND, stations, inverters, acbs, lines } = plant, many = stations.length > 1, pads = stationPads(plant), front = ISL[frontIsland(plant)], L = [];
  ISL.forEach(I => L.push({ t: `浮島 ${I.n}`, p: [I.x, 3, I.z], s: 1 })); pads.forEach((q, i) => L.push({ t: many ? `PV Station ${i + 1}` : 'PV Station', p: [q.x, 8.5, q.z], s: 1 }));
  const lane = works.manholes.reduce((a, m) => Math.abs(m.x - front.x) < Math.abs(a.x - front.x) ? m : a);
  L.push({ t: '浮式交流電纜', p: [lane.x, 1.5, front.z], g: 1 }, { t: '維修碼頭', p: [DOCK.x, 3, DOCK.z], g: 1 }, { t: '電網併接點', p: [works.taps[0], 14, works.poleZ], max: 150 });
  for (const S of stations) for (const k in S) L.push({ t: S[k].name, p: [S[k].x, 5.6, S[k].z], max: 75 });
  for (const v of [...inverters, ...acbs]) L.push({ t: v.name, p: [v.x, 3, v.z], max: 60 });
  for (const l of [lines[Math.min(3, lines.length - 1)], lines.at(-1)]) L.push({ t: '錨定塊', p: [l.ax, -2.6, l.az], x: 1, max: 300 });
  for (const m of works.manholes) L.push({ t: '人孔', p: [m.x, 3.4, m.z], max: 130 });
  L.push({ t: '氣象站', p: [works.mast.x, 9, works.mast.z], max: 130 }); return L;
}
