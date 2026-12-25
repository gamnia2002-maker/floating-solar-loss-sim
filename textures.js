// 設備的程序化貼圖。全部以 Canvas 繪製，不載入任何圖檔
// 每一組貼圖有兩張：map 是顏色，surface 把三種資料放在同一張，R 為高度（bumpMap）、G 為粗糙度、B 為金屬度
// 同名的貼圖只會產生一次，由所有材質共用；dispose() 之後快取清空
import * as THREE from 'three';
import { rng } from './plant.js';

const srf = (h, r, m = 0) => `rgb(${Math.round(h * 255)},${Math.round(r * 255)},${Math.round(m * 255)})`;
// 在兩張貼圖的同一位置各塗一個矩形，確保顏色與凹凸對齊
const duo = (a, s) => (ca, cs, x, y, w, h) => { a.fillStyle = ca; a.fillRect(x, y, w, h); s.fillStyle = cs; s.fillRect(x, y, w, h); };
const line = (g, style, width, ...pts) => { g.strokeStyle = style; g.lineWidth = width; g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.stroke(); };

// ---- 太陽能模組 ----
// 上半為正面，左下為背板，最下方為鋁框側邊。座標以 2048 見方為準，幾何的 UV 對應寫在 equipment.js 的 panel
const CELL = { x: 24, y: 30, w: (2048 - 60) / 24, h: 964 / 6, gap: 12 };
const cellX = i => CELL.x + i * CELL.w + (i > 11 ? CELL.gap : 0);
function paintModule(a, s, R) {
  const f = duo(a, s), { w, h } = CELL;
  // 正面：鋁框、膠條、玻璃
  f('#c3c9cc', srf(.9, .34, .8), 0, 0, 2048, 1024);
  for (const [x, y, i, j] of [[0, 0, 12, 12], [2048, 0, 2036, 12], [0, 1024, 12, 1012], [2048, 1024, 2036, 1012]]) line(a, '#7f898e', 2, [x, y], [i, j]);
  f('#262c31', srf(.4, .7), 12, 12, 2024, 1000); f('#0a1422', srf(.5, .14, .12), 16, 16, 2016, 992);
  // 半切單晶電池片：每兩片為一片完整電池，只有外側兩個角有切角
  for (let i = 0; i < 24; i++) for (let j = 0; j < 6; j++) {
    const x = cellX(i) + 1.5, y = CELL.y + j * h + 2, X = x + w - 3, Y = y + h - 4, l = i & 1 ? 0 : 13, r = i & 1 ? 13 : 0, v = R() * 8;
    a.fillStyle = `rgb(${Math.round(12 + v)},${Math.round(23 + v)},${Math.round(45 + v * 1.5)})`; a.beginPath(); a.moveTo(x + l, y); a.lineTo(X - r, y); a.lineTo(X, y + r); a.lineTo(X, Y - r); a.lineTo(X - r, Y); a.lineTo(x + l, Y); a.lineTo(x, Y - l); a.lineTo(x, y + l); a.closePath(); a.fill();
    a.strokeStyle = 'rgba(150,170,192,.10)'; a.lineWidth = 1; a.beginPath(); for (let k = 5; k < w - 5; k += 5) { a.moveTo(x + k, y + 3); a.lineTo(x + k, Y - 3); } a.stroke(); // 細柵線
  }
  // 銀色主柵與焊帶連續穿過整個半區，中央與兩端為匯流帶
  for (let j = 0; j < 6; j++) for (let b = 1; b < 10; b++) { const y = CELL.y + (j + b / 10) * h; for (const i of [0, 12]) { const x = cellX(i), X = x + 12 * w; line(a, 'rgba(176,191,204,.46)', 1.8, [x, y], [X, y]); line(s, srf(.52, .24, .4), 2, [x, y], [X, y]); } }
  for (const x of [17.5, cellX(12) - CELL.gap + 2, 2048 - 22.5]) f('#a9b4bc', srf(.52, .28, .5), x, 26, x > 1000 && x < 1100 ? 8 : 4, 972);
  // 傾斜面較低的一側容易積塵
  for (const [g, c] of [[a, '168,158,134'], [s, '128,150,0']]) { const q = g.createLinearGradient(0, 900, 0, 1008); q.addColorStop(0, `rgba(${c},0)`); q.addColorStop(1, `rgba(${c},.2)`); g.fillStyle = q; g.fillRect(16, 900, 2016, 108); }
  // 背板：電池片透出的淡影、鋁框內緣、三個分離式接線盒、電纜、接頭與銘牌
  f('#dfe3e0', srf(.5, .62), 0, 1024, 1024, 512); a.fillStyle = '#d2d8d6'; for (let i = 0; i < 24; i++) for (let j = 0; j < 6; j++) a.fillRect(20 + i * 41, 1044 + j * 79, 38, 75);
  for (const q of [[0, 1024, 1024, 15], [0, 1521, 1024, 15], [0, 1024, 15, 512], [1009, 1024, 15, 512]]) f('#aab2b6', srf(.85, .36, .8), ...q);
  for (const g of [a, s]) for (const [x, X, d] of [[262, 420, 1], [762, 604, -1]]) { g.strokeStyle = g === a ? '#14181a' : srf(.8, .5); g.lineWidth = 7; g.beginPath(); g.moveTo(x, 1300); g.bezierCurveTo(x + 20 * d, 1440, X - 60 * d, 1450, X, 1400); g.stroke(); g.lineWidth = 13; g.beginPath(); g.moveTo(X, 1400); g.lineTo(X + 34 * d, 1382); g.stroke(); }
  for (const x of [240, 490, 740]) {
    a.fillStyle = 'rgba(40,46,48,.28)'; a.fillRect(x - 5, 1249, 58, 66); f('#1b2023', srf(1, .5), x, 1252, 46, 56); f('#2b3236', srf(.86, .42), x + 5, 1258, 36, 44);
    for (const u of [9, 37]) for (const v of [1263, 1297]) { a.fillStyle = '#8b959a'; a.beginPath(); a.arc(x + u, v, 2.6, 0, 7); a.fill(); }
  }
  f('#f7f8f6', srf(.55, .5), 118, 1086, 170, 92); a.fillStyle = '#1c2327'; a.font = '700 20px sans-serif'; a.fillText('PV MODULE', 128, 1110); for (let i = 0; i < 4; i++) a.fillRect(128, 1120 + i * 8, 80 - i * 9, 3); for (let i = 0; i < 26; i++) a.fillRect(218 + i * 2.4, 1120, R() * 1.8 + .4, 44);
  // 鋁框側邊：擠型溝槽與排水孔。最上方留一段素面給倒角使用
  f('#bac1c5', srf(.8, .36, .8), 0, 1536, 2048, 512); f('#7d868b', srf(.35, .52, .6), 0, 1770, 2048, 26); f('#d8dddf', srf(.95, .3, .8), 0, 1890, 2048, 18); for (let x = 120; x < 2048; x += 256) f('#3d4549', srf(.1, .8), x, 1826, 44, 18);
}

// ---- 高密度聚乙烯浮筒與走道 ----
// 以公尺為單位重複，實際密度見 SETS 的 repeat
const grime = (a, R, n, cols) => { for (let i = 0; i < n; i++) { a.fillStyle = cols[R() * cols.length | 0]; a.globalAlpha = .06 + R() * .14; a.beginPath(); a.arc(8 + R() * 240, 8 + R() * 240, 1 + R() * 6, 0, 7); a.fill(); } a.globalAlpha = 1; };
function paintTread(a, s, R) { // 防滑菱形紋：相鄰的凸粒互相垂直，走道方向不同時一樣防滑
  duo(a, s)('#e4e7e4', srf(.35, .84), 0, 0, 256, 256); grime(a, R, 90, ['#8d9189', '#a39c88', '#ffffff']);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const x = 32 + i * 64, y = 32 + j * 64, q = (i + j) & 1 ? .785 : -.785, grain = (g, c, dy, rx, ry) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y + dy, rx, ry, q, 0, 7); g.fill(); };
    grain(a, '#b9beba', 2.5, 25, 8); grain(a, '#f7f8f6', 0, 24, 6.5); grain(s, srf(.65, .74), 0, 25, 8.5); grain(s, srf(.95, .6), 0, 22, 5.5);
  }
}
function paintHdpe(a, s, R) { // 吹塑成型的浮筒：淺肋與細緻咬花
  const f = duo(a, s); f('#f0f2ee', srf(.4, .7), 0, 0, 256, 256); grime(a, R, 60, ['#9aa098', '#b5ae99', '#ffffff']);
  for (let i = 0; i < 2; i++) { f('#dde0db', srf(.55, .72), 0, 26 + i * 128, 256, 12); f('#fafbf9', srf(.85, .6), 0, 38 + i * 128, 256, 40); f('#d3d7d2', srf(.55, .72), 0, 78 + i * 128, 256, 12); }
  for (let i = 0; i < 700; i++) { s.fillStyle = srf(.4 + R() * .2, .62 + R() * .16); s.fillRect(R() * 254, R() * 254, 2, 2); }
}

// ---- 盤面、銘牌與警示牌圖集 ----
// 4 x 4 格，每格 256。blank 與 steel 是素面，供不需要圖樣的零件使用
export const TILES = ['blank', 'steel', 'warn', 'door', 'louver', 'fan', 'hmi', 'relay', 'gauge', 'stripes', 'nameInv', 'nameAcb', 'nameTr', 'nameHv', 'nameLv', 'nameScada'];
export const PLAIN = new Set(['blank', 'steel']);
const PAD = .03; // 每格留邊，縮小顯示時才不會混到鄰格的顏色
export function tileUV(name, u = .5, v = .5) {
  const i = TILES.indexOf(name); if (i < 0) throw new Error(`未知的圖塊：${name}`); const k = 1 - 2 * PAD;
  return [(i % 4 + PAD + u * k) / 4, 1 - ((i / 4 | 0) + PAD + (1 - v) * k) / 4];
}
const words = (a, t, y, font, color = '#1b2226') => { a.fillStyle = color; a.textAlign = 'center'; a.font = `${font} "Noto Sans TC",sans-serif`; a.fillText(t, 128, y, 224); };
const nameplate = (zh, en) => (f, a, s) => { // 銘牌只寫設備種類。規格可由使用者修改，不寫在貼圖上
  f('#c6ccce', srf(.7, .36, .7), 0, 0, 256, 256); f('#20383f', srf(.62, .45, .3), 14, 14, 228, 92); words(a, zh, 64, '700 38px', '#ffffff'); words(a, en, 94, '500 21px', '#d9e4e6');
  for (let i = 0; i < 5; i++) { f('#59646a', srf(.6, .45, .5), 24, 126 + i * 21, 62, 7); f('#7d888d', srf(.6, .45, .5), 104, 126 + i * 21, 124 - (i * 37 % 50), 7); }
  for (const x of [9, 247]) for (const y of [9, 247]) for (const [g, c] of [[a, '#7b868b'], [s, srf(1, .3, .9)]]) { g.fillStyle = c; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); }
};
const PAINT = {
  blank: f => f('#ffffff', srf(.5, .52, .08), 0, 0, 256, 256),
  steel: f => f('#ffffff', srf(.5, .42, .6), 0, 0, 256, 256),
  warn(f, a) {
    f('#15181a', srf(.55, .5), 0, 0, 256, 256); f('#f3c71b', srf(.6, .45), 8, 8, 240, 240);
    a.fillStyle = '#15181a'; a.beginPath(); a.moveTo(128, 20); a.lineTo(210, 160); a.lineTo(46, 160); a.closePath(); a.fill(); a.fillStyle = '#f3c71b'; a.beginPath(); a.moveTo(128, 42); a.lineTo(191, 150); a.lineTo(65, 150); a.closePath(); a.fill();
    a.fillStyle = '#15181a'; a.beginPath(); for (const [x, y] of [[136, 66], [108, 112], [126, 112], [117, 144], [148, 100], [129, 100]]) a.lineTo(x, y); a.closePath(); a.fill();
    words(a, '高壓危險', 204, '900 46px'); words(a, 'DANGER HIGH VOLTAGE', 234, '700 19px');
  },
  door(f, a, s) { // 內凹的檢修門：門縫、壓摺、鉸鏈與門鎖
    f('#ffffff', srf(.8, .5, .08), 0, 0, 256, 256); f('#4a5256', srf(.05, .8), 9, 9, 238, 238); f('#f3f5f4', srf(.62, .5, .08), 13, 13, 230, 230);
    line(a, '#c3c9ca', 3, [30, 226], [30, 30], [226, 30]); line(a, '#ffffff', 3, [226, 30], [226, 226], [30, 226]); line(s, srf(.78, .5, .08), 5, [30, 30], [226, 30], [226, 226], [30, 226], [30, 30]);
    for (const y of [44, 120, 196]) f('#7d878b', srf(1, .4, .7), 8, y, 12, 22); f('#2a3033', srf(1, .45, .3), 212, 108, 18, 44); f('#98a2a6', srf(1, .3, .9), 217, 114, 8, 14);
  },
  louver(f) { f('#e3e7e6', srf(.7, .5, .1), 0, 0, 256, 256); for (let i = 0; i < 9; i++) { const y = 14 + i * 26; f('#2f373a', srf(.05, .85), 14, y, 228, 10); f('#aab2b4', srf(.55, .5, .1), 14, y + 10, 228, 6); f('#f2f4f3', srf(.95, .45, .1), 14, y + 16, 228, 6); } },
  fan(f, a, s) {
    f('#d5dadb', srf(.7, .5, .2), 0, 0, 256, 256); for (const [g, dark, wire] of [[a, '#14191b', '#a7b0b3'], [s, srf(.05, .8), srf(.95, .4, .7)]]) {
      g.fillStyle = dark; g.beginPath(); g.arc(128, 128, 112, 0, 7); g.fill(); g.strokeStyle = wire; g.lineWidth = 4; for (let r = 22; r < 112; r += 18) { g.beginPath(); g.arc(128, 128, r, 0, 7); g.stroke(); }
      for (let i = 0; i < 6; i++) { const q = i * Math.PI / 3; line(g, wire, 5, [128 + Math.cos(q) * 16, 128 + Math.sin(q) * 16], [128 + Math.cos(q) * 112, 128 + Math.sin(q) * 112]); } g.fillStyle = wire; g.beginPath(); g.arc(128, 128, 18, 0, 7); g.fill();
    }
  },
  hmi(f, a) { f('#22292d', srf(.6, .4), 0, 0, 256, 256); f('#0b2a33', srf(.45, .12), 18, 22, 220, 146); a.fillStyle = '#7fe3c8'; for (let i = 0; i < 9; i++) a.fillRect(32 + i * 22, 150 - [18, 34, 58, 80, 92, 84, 62, 38, 20][i], 13, [18, 34, 58, 80, 92, 84, 62, 38, 20][i]); a.fillStyle = '#c8f3ff'; a.fillRect(32, 34, 96, 9); ['#3ed06a', '#3ed06a', '#f0b52c', '#59636a'].forEach((c, i) => f(c, srf(.9, .3), 30 + i * 54, 194, 32, 32)); },
  relay(f, a) { f('#c9cfcf', srf(.7, .5, .1), 0, 0, 256, 256); f('#1a2125', srf(.45, .3), 16, 24, 134, 208); f('#7fb79a', srf(.4, .15), 28, 38, 110, 58); a.fillStyle = '#16302a'; for (let i = 0; i < 4; i++) a.fillRect(36, 47 + i * 12, 92 - i * 14, 5); for (let i = 0; i < 9; i++) f('#59646a', srf(.75, .5), 32 + i % 3 * 38, 112 + (i / 3 | 0) * 38, 26, 26); for (let i = 0; i < 6; i++) f(['#e0392b', '#2fae58', '#f0b52c'][i % 3], srf(.95, .25), 172 + i % 2 * 38, 36 + (i / 2 | 0) * 42, 24, 24); f('#2b3236', srf(1, .4), 178, 178, 48, 48); },
  gauge(f, a, s) {
    f('#ffffff', srf(.5, .52, .08), 0, 0, 256, 256); for (const [g, rim, dial] of [[a, '#3a4347', '#fbfcfa'], [s, srf(.95, .35, .7), srf(.6, .15)]]) { g.fillStyle = rim; g.beginPath(); g.arc(128, 128, 120, 0, 7); g.fill(); g.fillStyle = dial; g.beginPath(); g.arc(128, 128, 102, 0, 7); g.fill(); }
    for (let i = 0; i <= 10; i++) { const q = 2.36 + i * .471; line(a, i > 7 ? '#d5301f' : '#20282b', i % 5 ? 4 : 8, [128 + Math.cos(q) * 78, 128 + Math.sin(q) * 78], [128 + Math.cos(q) * 96, 128 + Math.sin(q) * 96]); } line(a, '#c0281a', 8, [128, 128], [78, 84]); a.fillStyle = '#20282b'; a.beginPath(); a.arc(128, 128, 12, 0, 7); a.fill();
  },
  stripes(f, a) { f('#f3c71b', srf(.5, .6), 0, 0, 256, 256); for (let i = -4; i < 5; i++) line(a, '#1a1d1f', 45, [i * 128 - 20, 276], [i * 128 + 276, -20]); },
  nameInv: nameplate('逆變器', 'INVERTER'), nameAcb: nameplate('交流匯流箱', 'AC COMBINER BOX'), nameTr: nameplate('升壓變壓器', 'TRANSFORMER'),
  nameHv: nameplate('高壓開關設備', 'HV SWITCHGEAR'), nameLv: nameplate('低壓配電盤', 'LV SWITCHBOARD'), nameScada: nameplate('監控與通訊', 'SCADA'),
};
function paintPlates(a, s) {
  TILES.forEach((n, i) => { for (const g of [a, s]) { g.save(); g.translate(i % 4 * 256, (i / 4 | 0) * 256); g.beginPath(); g.rect(0, 0, 256, 256); g.clip(); } PAINT[n](duo(a, s), a, s); a.restore(); s.restore(); });
}

// 玻璃裂紋，只有單張
function paintCrack(g, _, R) {
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 256); g.strokeStyle = '#fff'; const cx = 200, cy = 130;
  for (let i = 0; i < 46; i++) { let a = i / 46 * 6.283 + R() * .1, x = cx, y = cy; g.lineWidth = .7 + R() * 1.6; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 14; k++) { a += (R() - .5) * .42; x += Math.cos(a) * 26; y += Math.sin(a) * 18; g.lineTo(x, y); } g.stroke(); }
  for (let r = 12; r < 330; r *= 1.35) { g.lineWidth = .8; g.beginPath(); for (let k = 0; k <= 40; k++) { const a = k / 40 * 6.283, q = r * (.86 + R() * .26); g[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * q, cy + Math.sin(a) * q * .75); } g.stroke(); }
  const q = g.createRadialGradient(cx, cy, 2, cx, cy, 60); q.addColorStop(0, 'rgba(255,255,255,.85)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 512, 256);
}

// w 與 h 是 map 的像素與繪圖座標；surface 是第二張相對於 map 的解析度，0 表示沒有；repeat 是每公尺重複次數
export const SETS = {
  module: { w: 2048, h: 2048, surface: .5, seed: 11, paint: paintModule },
  tread: { w: 256, h: 256, surface: 1, seed: 12, repeat: 2.5, paint: paintTread },
  hdpe: { w: 256, h: 256, surface: 1, seed: 13, repeat: 1.6, paint: paintHdpe },
  plates: { w: 1024, h: 1024, surface: .5, seed: 14, paint: paintPlates },
  crack: { w: 512, h: 256, surface: 0, seed: 15, wrap: true, linear: true, paint: paintCrack },
};
const domCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export class TextureLibrary {
  constructor(createCanvas = domCanvas) { this.createCanvas = createCanvas; this.sets = new Map(); this.created = 0; this.disposed = 0; }
  get size() { return this.created - this.disposed; }
  get(name) {
    const hit = this.sets.get(name); if (hit) return hit; const d = SETS[name]; if (!d) throw new Error(`未知的貼圖：${name}`);
    const layer = k => { const c = this.createCanvas(d.w * k, d.h * k), g = c.getContext('2d'); if (k !== 1) g.scale(k, k); return [c, g]; };
    const [ca, a] = layer(1), [cs, s] = d.surface ? layer(d.surface) : []; d.paint(a, s, rng(d.seed));
    const set = { map: this.wrap(ca, d, !d.linear, name), surface: cs ? this.wrap(cs, d, false, `${name}Surface`) : null }; this.sets.set(name, set); return set;
  }
  wrap(c, d, srgb, name) {
    const t = new THREE.CanvasTexture(c); t.name = name; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (d.repeat || d.wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; if (d.repeat) t.repeat.set(d.repeat, d.repeat); this.created++; return t;
  }
  dispose() { for (const s of this.sets.values()) for (const t of [s.map, s.surface]) if (t) { t.dispose(); this.disposed++; } this.sets.clear(); }
}
