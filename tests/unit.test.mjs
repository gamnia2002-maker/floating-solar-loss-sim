// 不可破壞保護網（單元層）：案場規模、11 種事故、物理核心、畫質規格與離線靜態檢查
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ADVICE, COLUMNS, adviceFor } from '../advice.js';
import { ASSETS, FEES, SETS, assetSet, cost, total } from '../assets.js';
import { DEFAULTS, DISCLAIMER, LIMITS, NOTICE, autoRevenue, biNet, claim, dimensions, fixInputs, microCracks, pdNet } from '../claims.js';
import { BOM, briefing, csvCell, record, toCSV, toJSON } from '../export.js';
import { INC, OBJ, fixP, list } from '../fields.js';
import { hasCJK, qty, tr } from '../i18n.js';
import { BLOCKS, ISL, MODS, PRICES, UNITS, acbs, bid, blocks, inverters, lines, modName, pins, station, trunks } from '../plant.js';
import { Sim } from '../sim.js';
import { Atmosphere, DEFAULT_MOOD, MOODS, moodFor } from '../atmosphere.js';
import { QUALITY, View, wave } from '../view.js';
import { WAVE_GLSL, WAVE_LAYERS, evaluateWaveHeight } from '../water.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = f => readFileSync(ROOT + f, 'utf8');
const APP = ['advice.js', 'app.js', 'assets.js', 'atmosphere.js', 'claims.js', 'curve.js', 'export.js', 'fields.js', 'i18n.js', 'plant.js', 'report.js', 'sim.js', 'view.js', 'water.js'];
const PURE = ['advice.js', 'claims.js', 'export.js', 'i18n.js'];
const INCIDENTS = ['typhoonInc', 'fireInc', 'impactInc', 'hailInc', 'quakeInc', 'mooringInc', 'cableInc', 'lightningInc', 'stationInc', 'theftInc', 'drawInc'];

const MID = bid(2, 2, 8) * 12 + 3; // 浮島 C 中央的模組
const target = () => { const b = blocks[MID / 12 | 0]; return { kind: 'module', id: MID, name: modName(MID), x: b.x, y: .7, z: b.z }; };
const north = { kind: 'water', name: '浮島 A 北側水面', x: -52, y: 0, z: -72 };
// 與 app.js 的 fire() 相同：撞擊物的模式與外形由清單帶入
const params = (inc, over = {}) => { const p = { ...fixP(inc, {}), ...over }; if (inc === 'impactInc') { const o = OBJ.find(q => q[0] === p.obj); Object.assign(p, { mode: o[4], shape: o[5], name: o[1].slice(0, -2) }); } return p; };
const run = (inc, over, T = target()) => { const s = new Sim(); s.start(inc, params(inc, over), T); s.run(); return s; };
const flips = s => s.flip.filter(v => v > .5).length;

describe('案場規模', () => {
  it('維持 4 座浮島、4,608 片模組', () => {
    expect(ISL.map(i => i.n)).toEqual(['A', 'B', 'C', 'D']);
    expect(MODS).toBe(4608);
    expect(BLOCKS).toBe(384);
    expect(UNITS).toBe(192);
    expect(blocks).toHaveLength(384);
    expect(lines).toHaveLength(160);
    expect(pins).toHaveLength(1360);
  });
});

describe('事故清單', () => {
  it('恰好 11 種事故，另加檢視設備模式', () => {
    expect(Object.keys(INC).sort()).toEqual(['look', ...INCIDENTS].sort());
  });
  it.each(INCIDENTS)('%s 以預設條件可算到結束並產生金額', inc => {
    const s = run(inc), c = cost(s, s.A);
    expect(s.done).toBe(true);
    expect(s.inc).toBe(inc);
    expect(s.events.length).toBeGreaterThan(0);
    expect(Number.isFinite(c.t)).toBe(true);
    expect(c.t).toBeCloseTo(c.d + c.c, 5);
  });
  it('同樣輸入得到同樣結果', () => {
    const a = run('typhoonInc', { wind: 52 }, north), b = run('typhoonInc', { wind: 52 }, north);
    expect(cost(a, a.A).t).toBe(cost(b, b.A).t);
    expect([...a.x]).toEqual([...b.x]);
  });
});

describe('物理核心', () => {
  it('颱風：20 m/s 不翻覆，60 m/s 會翻覆並斷纜', () => {
    expect(flips(run('typhoonInc', { wind: 20, lineK: 100 }, north))).toBe(0);
    const s = run('typhoonInc', { wind: 60, lineK: 60 }, north);
    expect(flips(s)).toBeGreaterThan(0);
    expect(s.ln.filter(l => !l.ok).length).toBeGreaterThan(0);
  });
  it('彈簧連動：推動一塊浮台會帶動相鄰浮台', () => {
    const k = bid(0, 2, 8), make = v => { const s = new Sim(); s.start('mooringInc', params('mooringInc', { n: 1, wind: 5, lineK: 100 }), north); s.vx[k] += v; for (let i = 0; i < 30; i++) s.step(); return s; };
    const still = make(0), pushed = make(.2);
    expect(pushed.seen.sep).toBeUndefined();
    expect(pushed.x[k + 1] - still.x[k + 1]).toBeGreaterThan(1e-4);
    expect(pushed.x[k - 1] - still.x[k - 1]).toBeGreaterThan(1e-4);
  });
  it('繫纜：失效越多，其餘繫纜的最大張力越高', () => {
    expect(run('mooringInc', { n: 12 }, north).maxT).toBeGreaterThan(run('mooringInc', { n: 1 }, north).maxT);
  });
  it('火災：會從起火模組延燒到其他模組', () => {
    const s = run('fireInc');
    expect(s.fire[MID]).toBe(2);
    expect(s.burnt()).toBeGreaterThan(1);
  });
  it('墜落：砸破玻璃並讓浮台瞬間下壓', () => {
    const s = new Sim(); s.start('impactInc', params('impactInc'), target());
    expect(s.bob[MID / 12 | 0]).toBeLessThan(-.3);
    s.run();
    expect(MODS - s.counts()[0]).toBeGreaterThan(0);
  });
});

describe('3D 永久避坑守則', () => {
  it('波浪隨時間起伏，振幅與風暴強度成正比', () => {
    expect(wave(10, 20, 0, 1)).not.toBeCloseTo(wave(10, 20, 1, 1), 3);
    expect(wave(10, 20, 3, 2)).toBeCloseTo(wave(10, 20, 3, 1) * 2, 10);
  });
  it('浮台高度跟著波浪更新', () => {
    const v = { blkData: new Float32Array(BLOCKS * 8), blkTex: {}, Q: new THREE.Quaternion(), tmp: new THREE.Vector3() }, s = new Sim();
    View.prototype.sync.call(v, s, 0); const y0 = v.blkData[1];
    View.prototype.sync.call(v, s, 1.5);
    expect(v.blkData[1]).not.toBe(y0);
  });
  it('墜落物從 46 m 高空落到目標', () => {
    const v = { obj: null, vcMat: new THREE.MeshBasicMaterial(), add: (g, m) => new THREE.Mesh(g, m) };
    View.prototype.drop.call(v, params('impactInc'), target());
    const top = v.obj.position.y; v.objA.f(1);
    expect(top - v.obj.position.y).toBeCloseTo(46, 5);
  });
  it('程式碼沒有關閉真實陰影的途徑', () => {
    for (const f of APP) expect(read(f)).not.toMatch(/shadowMap\.enabled\s*=(?!\s*true\b)/);
    expect(read('view.js')).toMatch(/shadowMap\.enabled = true/);
    expect(read('view.js')).toMatch(/new THREE\.PointLight\(/);
  });
});

describe('三段畫質', () => {
  const pick = q => [q.dpr, q.shadow, q.particles];
  it('規格固定', () => {
    expect(Object.keys(QUALITY)).toEqual(['high', 'balanced', 'low']);
    expect(pick(QUALITY.high)).toEqual([2, 2048, 1]);
    expect(pick(QUALITY.balanced)).toEqual([1.5, 1024, .75]);
    expect(pick(QUALITY.low)).toEqual([1, 512, .4]);
  });
  it.each(Object.keys(QUALITY))('setQuality(%s) 重建陰影貼圖且保持陰影開啟', tier => {
    vi.stubGlobal('devicePixelRatio', 3);
    const dispose = vi.fn(), setPixelRatio = vi.fn(), shadow = { mapSize: new THREE.Vector2(), map: { dispose } };
    const v = { sun: { shadow }, r: { shadowMap: { enabled: true }, setPixelRatio }, pointScale() { }, dirty() { } };
    View.prototype.setQuality.call(v, tier);
    vi.unstubAllGlobals();
    expect(setPixelRatio).toHaveBeenCalledWith(QUALITY[tier].dpr);
    expect(dispose).toHaveBeenCalledOnce();
    expect(shadow.map).toBeNull();
    expect(shadow.mapSize.x).toBe(QUALITY[tier].shadow);
    expect(v.r.shadowMap).toEqual({ enabled: true, needsUpdate: true });
    expect(v.particleScale).toBe(QUALITY[tier].particles);
  });
  it('粒子發射比率符合規格', () => {
    const n = 20000, rate = particleScale => { const p = { i: 0, n: n + 1, L: Array.from({ length: n + 1 }, () => ({})) }; for (let i = 0; i < n; i++) View.prototype.emit.call({ particleScale }, p, 0, 0, 0, {}); return p.i / n; };
    expect(rate(1)).toBe(1);
    expect(Math.abs(rate(.75) - .75)).toBeLessThan(.03);
    expect(Math.abs(rate(.4) - .4)).toBeLessThan(.03);
  });
});

describe('v3 環境與光影', () => {
  it('水面著色器與浮台浮力使用同一組波浪', () => {
    expect(wave).toBe(evaluateWaveHeight);
    // 從產生的 GLSL 讀回每一層的參數，重算高度後要與 CPU 相同
    const gl = [...WAVE_GLSL.matchAll(/a=p\.x\*\((.+?)\)\+p\.y\*\((.+?)\)\+time\*\((.+?)\); s\+=vec3\(sin\(a\),cos\(a\)\*\((.+?)\),cos\(a\)\*\((.+?)\)\)\*\((.+?)\);/g)].map(m => m.slice(1).map(Number));
    expect(gl).toHaveLength(WAVE_LAYERS.length);
    for (const [kx, kz, , dx, dz] of gl) expect([dx, dz]).toEqual([kx, kz]);
    for (const [x, z, t] of [[0, 0, 0], [-52, -66, 3.7], [88, 70, 412.5]]) expect(gl.reduce((y, [kx, kz, w, , , m]) => y + Math.sin(x * kx + z * kz + t * w) * m, 0) * .3).toBeCloseTo(wave(x, z, t, .3), 12);
  });
  it('11 種事故各有天候，預設為晴朗午後', () => {
    expect(DEFAULT_MOOD).toBe('clearAfternoon');
    const used = INCIDENTS.map(k => moodFor(k, fixP(k, {}), .5)[0]); expect(new Set(used).size).toBe(INCIDENTS.length); for (const m of used) expect(m in MOODS && m !== DEFAULT_MOOD, m).toBe(true);
    for (const m of Object.values(MOODS)) { expect(Object.keys(m).sort()).toEqual(Object.keys(MOODS.clearAfternoon).sort()); expect(m.elev).toBeGreaterThanOrEqual(24); }
  });
  it('環境貼圖：快取、節流，且替換時一定釋放舊的 RenderTarget', () => {
    const live = new Set(); let peak = 0, built = 0;
    const pmrem = { fromScene() { const t = { texture: {}, dispose: () => expect(live.delete(t)).toBe(true) }; live.add(t); built++; peak = Math.max(peak, live.size); return t; }, dispose: vi.fn() };
    const scene = new THREE.Scene(), glass = new THREE.MeshStandardMaterial(), a = new Atmosphere({ toneMappingExposure: 1 }, scene, { sun: { value: new THREE.Vector3() }, flash: { value: 0 } }, pmrem), run = n => { for (let i = 0; i < n; i++) a.update(1 / 60, 0, [0, 1]); };
    a.receive(glass); run(600); expect([a.mode, built, live.size]).toEqual(['clearAfternoon', 1, 1]); // 天候不變就不重建
    for (let i = 0; i < 30; i++) { const n = built; a.set(...moodFor(INCIDENTS[i % 11], {}, .5)); run(300); expect(built - n).toBe(2); expect(glass.envMap).toBe(scene.environment); expect(live.size).toBe(1); }
    const n = built; for (let i = 0; i < 60; i++) { a.set(...moodFor(INCIDENTS[i % 11], {}, .5)); run(1); } expect(built).toBe(n); // 快速連點時不重建
    expect(peak).toBe(1); expect([a.pmremRebuilds, a.pmremDisposals, a.activeEnvTargets]).toEqual([built, built - 1, 1]);
    a.dispose(); expect([live.size, a.activeEnvTargets, a.pmremDisposals]).toEqual([0, 0, built]); expect(scene.environment).toBeNull(); expect(glass.envMap).toBeNull(); expect(pmrem.dispose).toHaveBeenCalledOnce();
  });
  it('風暴結束後天候延遲切換，重設則立即回到晴朗', () => {
    const pmrem = { fromScene: () => ({ texture: {}, dispose() { } }), dispose() { } }, a = new Atmosphere({ toneMappingExposure: 1 }, new THREE.Scene(), { sun: { value: new THREE.Vector3() }, flash: { value: 0 } }, pmrem), run = s => { for (let i = 0; i < s * 60; i++) a.update(1 / 60, 0, [0, 1]); };
    a.set('thunderstorm'); run(1); a.set('afterStorm', 1, 3.5); expect(a.mode).toBe('thunderstorm'); run(3); expect(a.mode).toBe('afterStorm');
    a.set('typhoon', .7); a.set('afterStorm', 1, 3.5); a.set('clearAfternoon'); run(6); expect(a.mode).toBe('clearAfternoon');
    for (const k in MOODS.clearAfternoon) [a.s[k]].flat().forEach((v, i) => expect(v).toBeCloseTo([MOODS.clearAfternoon[k]].flat()[i], 6));
  });
});

const DATE = '2026/12/23', DASH = /[\u2013\u2014\u2015\u2e3a\u2e3b]/;
const BAD = [-1, -1e9, 0, -0, NaN, Infinity, -Infinity, '', '  ', 'abc', '-5', 'Infinity', '1e999', null, undefined, {}, [], true, 1e15];
const numbers = (o, out = []) => { for (const v of Object.values(o)) if (typeof v === 'number') out.push(v); else if (v && typeof v === 'object') numbers(v, out); return out; };
const sane = o => { for (const n of numbers(o)) { expect(Number.isFinite(n)).toBe(true); expect(n).toBeGreaterThanOrEqual(0); } };

describe('四維損失分類', () => {
  it.each(INCIDENTS)('%s 四個維度齊全、數值有限，且不提供合計', inc => {
    const s = run(inc), D = dimensions(s);
    expect(D.additive).toBe(false); expect(D.notice).toEqual(NOTICE);
    expect(Object.keys(D).sort()).toEqual(['additive', 'confirmed', 'electrical', 'exposure', 'notice', 'replacement', 'rows', 'suspected']);
    for (const k of ['confirmed', 'suspected', 'exposure', 'electrical']) { sane(D[k]); expect(Object.keys(D[k]).some(n => /sum|total/i.test(n)), k).toBe(false); }
    expect(D.confirmed.amount).toBeCloseTo(cost(s, s.A).t, 5);
    expect(D.confirmed.modules).toBe(MODS - s.counts()[0]);
    expect(D.confirmed.modules + D.suspected.modules).toBeLessThanOrEqual(MODS); // 已受損的模組不再列為疑似
    expect(D.exposure.modules).toBeGreaterThanOrEqual(D.confirmed.modules); // 受損的模組一定在暴露範圍內
    expect(D.exposure.value).toBeLessThanOrEqual(total(s.A) + 1);
    expect(D.electrical.strings).toBe(s.electrical().n);
  });
  it('警語使用固定文字', () => {
    expect(NOTICE).toEqual({ zh: '各維度獨立呈現，不可直接相加', en: 'Each dimension is reported independently and must not be summed.' });
    expect(DISCLAIMER).toEqual({ zh: '示範假設參數，不代表實際保險賠款', en: 'Illustrative assumptions only; not actual insurance indemnity.' });
  });
  it('颱風：暴露等於全場重置成本，與受損相加會超過重置成本', () => {
    const s = run('typhoonInc', { wind: 60, lineK: 60 }, north), D = dimensions(s);
    expect(D.exposure.value).toBeCloseTo(total(s.A), 0); expect(D.exposure.modules).toBe(MODS); expect(D.confirmed.amount).toBeGreaterThan(0);
    expect(D.confirmed.amount + D.exposure.value).toBeGreaterThan(total(s.A));
  });
  it('變壓器故障：沒有模組受損，全場仍然停機', () => {
    const D = dimensions(run('stationInc', { mode: 'tr', prot: true }));
    expect([D.confirmed.modules, D.suspected.modules, D.exposure.modules]).toEqual([0, 0, 0]);
    expect([D.electrical.strings, D.electrical.idleStrings]).toEqual([UNITS, UNITS]); expect(D.confirmed.amount).toBeGreaterThan(0);
  });
  it('電纜進水：受損 1 串、同串 24 片待測、暴露同一台 Inverter 的 288 片', () => {
    const D = dimensions(run('cableInc')); expect(D.confirmed.modules).toBe(0); expect(D.electrical.damagedStrings).toBe(1); expect(D.suspected.modules).toBe(24); expect(D.exposure.modules).toBe(288);
  });
  it.each([30, 40, 50, 70])('冰雹 %i mm：隱裂片數與引擎輸出一致', dia => {
    const s = run('hailInc', { dia }), f = s.facts.find(q => q[0] === '疑似隱裂');
    expect(microCracks(s).reduce((a, b) => a + b, 0)).toBe(f ? parseInt(f[1], 10) : 0);
  });
  it('尚未發生事故時全部為 0', () => {
    const D = dimensions(new Sim()); expect([D.confirmed.amount, D.suspected.modules, D.exposure.value, D.electrical.kw]).toEqual([0, 0, 0, 0]);
  });
  it('只讀取狀態，不改動模擬', () => {
    const s = run('fireInc'), before = JSON.stringify([[...s.x], [...s.mod], [...s.heat], s.events, s.facts, s.steps]); dimensions(s); claim(s, DEFAULTS);
    expect(JSON.stringify([[...s.x], [...s.mod], [...s.heat], s.events, s.facts, s.steps])).toBe(before);
  });
});

describe('PD 自負額與 BI 等待期', () => {
  it('固定金額與比例兩種模式', () => {
    expect(pdNet(1000, { dedMode: 'fixed', dedFixed: 300 })).toMatchObject({ gross: 1000, applied: 300, net: 700 });
    expect(pdNet(1000, { dedMode: 'pct', dedPct: 10 })).toMatchObject({ gross: 1000, applied: 100, net: 900 });
  });
  it('自負額大於毛 PD 時淨 PD 為 0，扣除額不超過毛 PD', () => {
    expect(pdNet(1000, { dedMode: 'fixed', dedFixed: 5000 })).toMatchObject({ applied: 1000, net: 0 });
    expect(pdNet(1000, { dedMode: 'pct', dedPct: 150 })).toMatchObject({ pct: LIMITS.pct, applied: 1000, net: 0 });
  });
  it('BI 只計超過等待期的天數，每日營收由不可用容量推算', () => {
    expect(autoRevenue(100)).toBe(1575);
    expect(biNet(100, { waitDays: 7, repairDays: 30 })).toMatchObject({ payableDays: 23, dailyRevenue: 1575, isAuto: true, gross: 47250, waiting: 11025, net: 36225 });
    expect(biNet(100, { waitDays: 7, repairDays: 30, dailyRevenue: 2000 })).toMatchObject({ isAuto: false, net: 46000 });
    expect(biNet(100, { waitDays: 40, repairDays: 30 })).toMatchObject({ payableDays: 0, waiting: 47250, net: 0 });
    expect(biNet(0, {}).net).toBe(0);
  });
  it('極端輸入不會產生負數、NaN 或 Infinity', () => {
    for (const a of BAD) {
      for (const b of BAD) for (const dedMode of ['fixed', 'pct', a]) {
        const p = pdNet(a, { dedMode, dedFixed: b, dedPct: b }), q = biNet(a, { waitDays: b, repairDays: a, dailyRevenue: b }), r = biNet(b, { waitDays: a, repairDays: 30, dailyRevenue: a });
        sane(p); sane(q); sane(r); expect(p.net).toBeLessThanOrEqual(p.gross); expect(q.net).toBeLessThanOrEqual(q.gross); expect(r.net).toBeLessThanOrEqual(r.gross);
      }
      sane(fixInputs(a)); sane(pdNet(1e6, a)); sane(biNet(100, a));
    }
  });
  it('輸入經 JSON 存取後不變，缺漏欄位用預設值', () => {
    expect(fixInputs(null)).toEqual(DEFAULTS); expect(fixInputs({ dedMode: 'x' }).dedMode).toBe('fixed');
    const p = fixInputs({ dedMode: 'pct', dedPct: '12.5', dailyRevenue: '1,500' }); expect(p).toMatchObject({ dedPct: 12.5, dailyRevenue: 1500 }); expect(fixInputs(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
});

describe('11 種事故建議', () => {
  it('恰好涵蓋 11 種事故', () => { expect(Object.keys(ADVICE).sort()).toEqual([...INCIDENTS].sort()); expect(COLUMNS.map(c => c.id)).toEqual(['loss', 'mitigation', 'evidence']); });
  it.each(INCIDENTS)('%s 中英文三欄完整且條數相同', inc => {
    const zh = adviceFor(inc, 'zh'), en = adviceFor(inc, 'en');
    for (const { id } of COLUMNS) {
      expect(zh[id].length).toBeGreaterThanOrEqual(3); expect(en[id]).toHaveLength(zh[id].length); expect(new Set(zh[id]).size).toBe(zh[id].length);
      for (const s of zh[id]) { expect(hasCJK(s)).toBe(true); expect(s.length).toBeGreaterThan(10); expect(s).not.toMatch(DASH); }
      for (const s of en[id]) { expect(hasCJK(s), s).toBe(false); expect(s.length).toBeGreaterThan(20); expect(s).not.toMatch(DASH); }
    }
  });
});

describe('雙語', () => {
  const english = s => { const e = tr(s, 'en'); expect(hasCJK(e), `${s} => ${e}`).toBe(false); expect(e).not.toMatch(DASH); return e; };
  it('中文模式原樣輸出，英文模式換算金額與單複數', () => {
    expect(tr('事故', 'zh')).toBe('事故'); expect(tr('事故', 'en')).toBe('Incident'); expect(tr('NT$ 1,234 萬', 'en')).toBe('NT$ 12.3M'); expect(qty(1, '串', 'en')).toBe('1 string'); expect(qty(1234, '片', 'en')).toBe('1,234 pcs'); expect(qty(1234, '片', 'zh')).toBe('1,234 片');
  });
  it('index.html 的文字與無障礙標籤都有英文', () => {
    const body = read('index.html').replace(/<style>[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, ''), found = [...body.matchAll(/>([^<>]+)</g), ...body.matchAll(/(?:aria-label|placeholder)="([^"]+)"/g)].map(m => m[1].trim()).filter(hasCJK);
    expect(found.length).toBeGreaterThan(100); for (const s of found) english(s);
  });
  it('事故、條件、選項與資產名稱都有英文', () => {
    for (const [k, [name, desc, F]] of Object.entries(INC)) { english(name); english(desc); for (const f of F) { english(f.t); if (f.un) english(f.un); if (f.sel) f.sel.forEach(o => english(o[1])); if (f.h) for (let i = 0; i <= 40; i++) english(f.h(f.min + (f.max - f.min) * i / 40)); } for (const c of list(k, fixP(k, {}))) c.forEach(english); }
    for (const X of Object.values(ASSETS)) { english(X.t); english('自訂' + X.t); english('元/' + X.u); X.specs.forEach(s => { english(s[1]); english(s[2]); english(s[6]); }); X.g.forEach(g => english(g[0])); }
    for (const k of FEES) { english(PRICES[k][1]); english('元/' + PRICES[k][2]); } for (const s of Object.values(SETS)) english(s[0]);
  });
  // 以各種地點與條件跑過引擎，任何一句沒有英文都會列出原文
  const at = (kind, o, id, name = o.name) => ({ kind, id, name, x: o.x, y: 1, z: o.z, at: .5 });
  const PLACES = [target(), at('inverter', inverters[2], 2), at('acb', acbs[1], 1), { kind: 'trunk', id: 0, at: .5, name: trunks[0].name, x: trunks[0].p[1][0], y: .2, z: trunks[0].p[1][1] }, at('line', { x: -52, z: -76 }, 3, '浮島 A 北側繫纜'), north, { kind: 'water', name: '開放水面', x: 0, y: 0, z: 0 }, { kind: 'bank', name: '堤岸', x: 31, y: 1.6, z: 95 }, { kind: 'bank', name: '堤岸', x: -120, y: 1.6, z: 0 }, ...Object.entries(station).map(([k, s]) => at('station', s, k))];
  const each = (...V) => V.flatMap(v => PLACES.map(T => [v, T])), only = (T, ...V) => V.map(v => [v, T]);
  const CASES = {
    typhoonInc: only(north, { wind: 20, lineK: 100 }, { wind: 60, lineK: 60, turn: 90, surge: 1 }, { wind: 70, lineK: 40, dir: 5, gust: 20 }),
    fireInc: each({}, { cause: 'hot', sky: 'humid', sup: true, dir: 3 }, { cause: 'work', sky: 'rain', resp: 10, seeds: 4, wind: 15 }, { cause: 'arson', resp: 90, wind: 12, dir: 4 }),
    impactInc: OBJ.flatMap(o => each({ obj: o[0], mass: o[2], speed: o[3] }, { obj: o[0], mass: o[2] * 4, speed: o[3] * 2, prot: false, angle: 45, hard: 'wood' }, { obj: o[0], mass: 1, speed: .5 })),
    hailInc: only(target(), { dia: 10 }, { dia: 38 }, { dia: 50 }, { dia: 90, prot: false }), quakeInc: only(target(), { pga: .05, dur: 10 }, { pga: .55 }, { pga: 1, liq: true, prot: false, anchor: false }),
    mooringInc: only(north, { n: 1, wind: 5 }, { n: 6, why: 'pull' }, { n: 12, wind: 45, lineK: 40, why: 'cut', surge: 1 }, { n: 3, why: 'ship' }), cableInc: each({}, { prot: false, n: 5, salt: 'sea' }, { riso: 400 }, { riso: 60, salt: 'brack' }),
    lightningInc: each({}, { kA: 200, spd: false, strokes: 4, ground: 40 }, { kA: 10 }), stationInc: only(target(), {}, { depth: .1 }, { depth: 3, prot: false, hours: 48 }, { mode: 'tr' }, { mode: 'tr', prot: false, resp: 90 }),
    theftInc: only(target(), {}, { n: 5, mods: 60, len: 40 }, { n: 0 }, { prot: false }), drawInc: only(target(), {}, { remain: 3.5 }, { remain: .5, uneven: 0 }, { remain: 0, uneven: 80 }),
  };
  it.each(INCIDENTS)('%s 引擎輸出的時間軸、物理計算與判定都有英文', inc => {
    const all = new Set(); for (const [over, T] of CASES[inc]) { const s = run(inc, over, T); s.events.forEach(e => { all.add(e.t); all.add(e.text); }); s.facts.forEach(f => f.forEach(c => all.add(c))); if (s.verdict) all.add(s.verdict); all.add(T.name); }
    expect(all.size).toBeGreaterThan(5); for (const s of all) english(s);
  }, 600000);
});

describe('匯出', () => {
  const parse = s => { const R = [[]]; let q = false, c = ''; for (let i = 0; i < s.length; i++) { const h = s[i]; if (q) { if (h !== '"') c += h; else if (s[i + 1] === '"') { c += '"'; i++; } else q = false; } else if (h === '"') q = true; else if (h === ',') { R.at(-1).push(c); c = ''; } else if (h === '\r' && s[i + 1] === '\n') { R.at(-1).push(c); c = ''; R.push([]); i++; } else c += h; } return R.slice(0, -1); };
  const make = inc => record(run(inc), DEFAULTS, DATE);
  it.each(INCIDENTS)('%s 簡報摘要、JSON 與 CSV 中英文都完整', inc => {
    const R = make(inc); for (const l of ['zh', 'en']) {
      const b = briefing(R, l), j = JSON.parse(toJSON(R, l)), csv = toCSV(R, l), rows = parse(csv.slice(1)); // 開頭第一個字元是 BOM
      for (const t of [b, csv]) { expect(t).toContain(NOTICE[l]); expect(t).toContain(DISCLAIMER[l]); expect(t).toContain('Gary Chen'); expect(t).not.toMatch(DASH); expect(t).not.toMatch(/NaN|Infinity|undefined|\[object/); }
      for (const k of ['明確受損', '疑似待檢測', '事故暴露', '電氣不可用', '淨 PD', '淨 BI', '等待期']) { expect(b).toContain(tr(k, l)); expect(csv).toContain(tr(k, l)); }
      if (l === 'en') { expect(hasCJK(b), b).toBe(false); expect(hasCJK(csv), csv).toBe(false); }
      expect(csv.startsWith(BOM)).toBe(true); expect(BOM).toBe('\ufeff'); expect(csv.endsWith('\r\n')).toBe(true); expect(csv.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
      for (const r of rows) expect(r).toHaveLength(5); expect(rows[0]).toEqual(['區段', '項目', '數值', '單位', '說明'].map(s => tr(s, l)));
      expect(Number(rows.find(r => r[1] === tr('淨 PD', l))[2])).toBe(Math.round(R.pd.net)); expect(Number(rows.find(r => r[1] === tr('淨 BI', l))[2])).toBe(Math.round(R.bi.net));
      expect(j).toMatchObject({ language: l === 'en' ? 'en' : 'zh-TW', author: 'Gary Chen', disclaimer: DISCLAIMER, incident: { code: inc, name: { zh: INC[inc][0] } }, dimensions: { additive: false, notice: NOTICE }, pd: { net: Math.round(R.pd.net) }, bi: { net: Math.round(R.bi.net), waitingDays: 7 }, advice: ADVICE[inc] });
      expect(Object.keys(j.dimensions)).toEqual(['additive', 'notice', 'confirmedDamage', 'suspectedPending', 'incidentExposure', 'electricalUnavailability']); sane(j.pd); sane(j.bi); sane(j.dimensions);
    }
  });
  it('RFC 4180 跳脫，並防止自訂名稱被當成公式', () => {
    expect(csvCell('a,b')).toBe('"a,b"'); expect(csvCell('a"b')).toBe('"a""b"'); expect(csvCell('a\nb')).toBe('"a\nb"'); expect(csvCell('=1+1')).toBe("'=1+1"); expect(csvCell(-5)).toBe('-5'); expect(csvCell(null)).toBe('');
    const A = assetSet(); A.module.name = '自訂, "甲" 型'; const s = new Sim(A); s.start('impactInc', params('impactInc'), target()); s.run();
    expect(parse(toCSV(record(s, DEFAULTS, DATE), 'zh').slice(1)).some(r => r[1] === '太陽能模組 (自訂, "甲" 型)')).toBe(true);
  });
});

describe('離線與零建置', () => {
  const html = read('index.html'), sw = read('sw.js'), root = () => readdirSync(ROOT).filter(f => /\.(js|css)$/.test(f) && f !== 'sw.js');
  const cached = [...sw.match(/FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);

  it('importmap 指向本地 Three.js', () => {
    expect(JSON.parse(html.match(/<script type="importmap">(.*?)<\/script>/s)[1])).toEqual({ imports: { three: './vendor/three/three.module.min.js', 'three/addons/': './vendor/three/addons/' } });
  });
  it('頁面與程式不載入任何外部資源', () => {
    const urls = html.match(/https?:\/\/[^"'\s<)]+/g);
    expect(urls).toHaveLength(1); // 只有使用者自行點擊的參考案例
    expect(html).toContain(`<a href="${urls[0]}"`);
    expect(html).not.toMatch(/<link[^>]+stylesheet|@import|googleapis|gstatic|jsdelivr|unpkg/);
    for (const f of [...APP, 'sw.js']) expect(read(f), f).not.toMatch(/https?:\/\//);
  });
  it('vendor 檔案存在且版本為 0.170.0', () => {
    expect(read('vendor/three/three.module.min.js')).toMatch(/["']170["']/);
    expect(existsSync(`${ROOT}vendor/three/addons/controls/OrbitControls.js`)).toBe(true);
  });
  it('sw.js 預先快取 App 的全部檔案', () => {
    expect(cached).toEqual(expect.arrayContaining(['./', 'index.html', ...APP, 'thumb.jpg', 'vendor/three/three.module.min.js', 'vendor/three/addons/controls/OrbitControls.js']));
    for (const f of cached) expect(existsSync(ROOT + f), f).toBe(true);
    expect(cached).toEqual(expect.arrayContaining(root())); // 新增模組時不可漏列
    expect(new Set(cached).size).toBe(cached.length);
    expect(Number(sw.match(/CACHE = 'fpv-offline-v(\d+)'/)[1])).toBeGreaterThanOrEqual(2);
  });
  it('每個模組匯入的本地檔案都在快取清單內', () => {
    for (const f of root()) for (const m of read(f).matchAll(/(?:from|import\()\s*'\.\/([^']+)'|new URL\('\.\/([^']+)'/g)) expect(cached, `${f} 匯入 ${m[1] || m[2]}`).toContain(m[1] || m[2]);
  });
  it('理賠、建議、雙語與匯出模組不依賴 Three.js 與畫面', () => {
    for (const f of PURE) { expect(read(f), f).not.toMatch(/from '(three|\.\/(view|app|report)\.js)/); expect(read(f), f).not.toMatch(/\b(document|window|localStorage|navigator)\./); }
  });
  it('沒有前端建置步驟，也沒有執行期相依套件', () => {
    const p = JSON.parse(read('package.json'));
    expect(p.scripts.build).toBeUndefined();
    expect(p.dependencies).toBeUndefined();
    expect(html).toContain('<script type="module" src="app.js"></script>');
  });
});

describe('臺灣繁體中文', () => {
  const FILES = ['index.html', ...APP, 'sw.js', 'README.md', 'PROJECT_NOTES.md', 'vitest.config.mjs', 'playwright.config.mjs', 'tests/unit.test.mjs', 'tests/e2e.spec.mjs', 'tests/static-server.mjs', 'scripts/capture-v1-compare.mjs', 'package.json', '.github/workflows/ci.yml'];
  // 以 Big5 標準字集判斷是否為繁體字，再補上剛好也收在 Big5 的常見簡體字（用跳脫碼，避免本檔出現簡體字）
  const big5 = new Set(), dec = new TextDecoder('big5');
  for (let a = 0xa4; a <= 0xf9; a++) for (let b = 0x40; b <= 0xfe; b++) { if (b > 0x7e && b < 0xa1) continue; const code = a << 8 | b; if (code > 0xc67e && code < 0xc940 || code > 0xf9d5) continue; big5.add(dec.decode(Uint8Array.of(a, b))); }
  const ALSO = '\u4e07\u4e0e\u4e2a\u4ece\u4ef7\u4f18\u4f53\u515a\u51e0\u5382\u53f6\u53f7\u542c\u5e7f\u65e0\u673a\u706f\u793c\u80dc\u866b';
  const simplified = t => [...new Set(t.match(/[\u3400-\u9fff]/g))].filter(c => !big5.has(c) || ALSO.includes(c));

  it('檢查器本身能抓到簡體字', () => {
    expect(simplified('\u7b80\u4f53\u7535')).toHaveLength(3);
    expect(simplified('繁體中文水上型太陽能損失模擬')).toEqual([]);
  });
  it.each(FILES)('%s 沒有簡體字與破折號', f => {
    const t = read(f);
    expect(simplified(t)).toEqual([]);
    expect(t).not.toMatch(/[\u2013\u2014\u2015\u2e3a\u2e3b]/);
  });
  // 名單倒著寫，讓本檔自己也不出現任何公司或廠牌名稱
  const back = s => [...s].reverse().join(''), NAMES = ['hsram', 'noa', 'silliw', 'rehgallag', 'notkcol', 'hciruz', 'znailla', 'bbuhc', 'a\x78a', 'er hcinum', 'er ssiws', 'iewauh', 'worgnus', 'ignol', 'oknij', 'ralos anirt', 'atled', 'snemeis', 'bba'].map(back), ZH = ['電台', '司公力電灣台', '\u4fe1\u9054'].map(back);
  it.each(FILES)('%s 沒有公司或廠牌名稱', f => {
    const t = read(f); expect(t.match(new RegExp(`\\b(${NAMES.join('|')})\\b`, 'gi'))).toBeNull(); for (const n of ZH) expect(t).not.toContain(n);
  });
  it('署名只有 Gary Chen', () => { for (const f of ['index.html', 'claims.js', 'report.js']) expect(read(f), f).toContain('Gary Chen'); });
});
