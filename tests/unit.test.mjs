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
import { BLOCKS, ISL, MOD, MODS, PRICES, UNITS, WALKN, acbs, bid, blocks, inverters, lines, modLocal, modName, pins, rng, station, trunks } from '../plant.js';
import { Sim } from '../sim.js';
import { DEFAULT_SITE, Equipment, EquipmentAssets, LAYOUT, buoyHeight, floatsOn, sharedAssets } from '../equipment.js';
import { TILES, tileUV } from '../textures.js';
import { BACKGROUND, CALM, ClimateAudio, LAYERS, NOISE, mix } from '../audio.js';
import { Effects, FLASHES, Sway, effectsLayout, flashPulse, gustAt } from '../effects.js';
import { Atmosphere, DEFAULT_MOOD, MOODS, moodFor } from '../atmosphere.js';
import { QUALITY, View, wave } from '../view.js';
import { WAVE_GLSL, WAVE_LAYERS, evaluateWaveHeight } from '../water.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = f => readFileSync(ROOT + f, 'utf8');
const APP = ['advice.js', 'app.js', 'assets.js', 'atmosphere.js', 'audio.js', 'claims.js', 'curve.js', 'effects.js', 'equipment.js', 'export.js', 'fields.js', 'i18n.js', 'landscape.js', 'plant.js', 'report.js', 'sim.js', 'textures.js', 'view.js', 'water.js'];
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
  it('開頭幾幀 age 為負值時，沒有停留時間的天候切換仍立即生效', () => {
    const pmrem = { fromScene: () => ({ texture: {}, dispose() { } }), dispose() { } }, a = new Atmosphere({ toneMappingExposure: 1 }, new THREE.Scene(), { sun: { value: new THREE.Vector3() }, flash: { value: 0 } }, pmrem);
    a.update(-.03, 0, [0, 1]); expect(a.age).toBeLessThan(0); // 第一幀時間戳早於起始時間時，age 會是負值
    a.set(...moodFor('typhoonInc', {}, .5)); expect([a.mode, a.next]).toEqual(['typhoon', null]);
    a.update(-.01, 0, [0, 1]); a.set('afterStorm', 1, 3.5); expect([a.mode, a.next && a.next.mode]).toEqual(['typhoon', 'afterStorm']); // 有停留時間的切換仍照舊延後
    a.dispose();
  });
});

describe('v3 設備外觀與資產生命週期', () => {
  // Node 沒有 Canvas：記錄每次建立的畫布，繪圖指令一律接受
  const canvases = made => (width, height) => { const g = new Proxy({}, { get: (o, k) => k in o ? o[k] : () => ({ addColorStop() { } }) }), c = { width, height, getContext: () => g }; made.push(c); return c; };
  const uniforms = () => ({ blk: { value: null }, mark: { value: 1 }, storm: { value: 0 }, crack: { value: null } });
  const rig = site => { const made = [], scene = new THREE.Scene(), assets = new EquipmentAssets(uniforms(), canvases(made)); return { made, scene, assets, eq: new Equipment(scene, assets, site) }; };
  // 非預設案場：1 座浮島、2 x 3 塊浮台、1 台 Inverter、2 組繫纜、1 條電纜，沒有匯流箱與岸上設備
  const small = () => {
    const blocks = []; for (let bz = 0; bz < 3; bz++) for (let bx = 0; bx < 2; bx++) blocks.push({ isl: 0, bx, bz, unit: bz, inv: 0, x: bx * 14, z: bz * 4 });
    const line = (b, lz) => ({ b, isl: 0, side: '北', lx: 0, lz, ax: 0, ay: -4, az: lz * 3 }); return { islands: [{ n: '甲', x: 0, z: 0, side: 1 }], grid: { bx: 2, bz: 3 }, blocks, inverters: [{ b: 3, lx: 9.5, lz: 1.3, x: 23.5, z: 5.3, name: 'Inverter' }], lines: [line(0, -3), line(5, 3)], trunks: [{ isl: 0, p: [], len: 100 }] };
  };
  const capacity = m => m.isInstancedMesh ? m.instanceMatrix.count : m.geometry.instanceCount;
  const sized = eq => { for (const [k, m] of Object.entries(eq.meshes)) if (!k.startsWith('station:')) { expect(capacity(m), k).toBe(eq.counts[k]); if (!m.isInstancedMesh) for (const a of ['iPos', 'iScl', 'iBlk', 'iSt']) expect(m.geometry.attributes[a].count, `${k} ${a}`).toBe(eq.counts[k]); } };

  it('預設配置與 plant.js 完全一致', () => {
    const { eq } = rig(); sized(eq); expect(eq.site).toBe(DEFAULT_SITE);
    expect(eq.counts).toMatchObject({ panels: MODS, loosePanels: MODS, pontoons: MODS, walkways: WALKN + (inverters.length + acbs.length) * 4, connectors: BLOCKS * 10 + pins.length, inverters: 16, acbs: 4, cleats: 160, ropes: 160, buoys: 160, anchors: 160, cableFloats: trunks.length * Math.max(...trunks.map(floatsOn)) });
    expect(Object.keys(eq.station).sort()).toEqual(Object.keys(station).sort());
  });
  it('自訂案場：網格容量完全由設定的陣列長度決定', () => {
    const { eq } = rig(small()); sized(eq);
    expect(eq.counts).toMatchObject({ panels: 72, loosePanels: 72, pontoons: 72, walkways: 72 + 24 + 12 + 4, connectors: 60, traysX: 3, traysZ: 1, inverters: 1, acbs: 0, cleats: 2, ropes: 2, buoys: 2, anchors: 2, cableFloats: 15 });
    expect(Object.keys(eq.station)).toEqual([]); expect(eq.stats).toMatchObject({ islands: 1, siteDisposed: false });
    const n = 6; for (const k in LAYOUT) for (const q of LAYOUT[k](eq.site)) { expect(q[0]).toBeGreaterThanOrEqual(0); expect(q[0]).toBeLessThan(n); for (const v of q) expect(Number.isFinite(v), k).toBe(true); }
    expect(read('equipment.js')).not.toMatch(/\b(4608|384|1600|160|136)\b/); // 案場數量不可寫死
  });
  it('前面的走道與模組編號對應，燒毀標示才會落在正確位置', () => {
    const W = LAYOUT.walkways(DEFAULT_SITE); for (let m = 0; m < MODS; m += 7) { expect(W[m][0]).toBe(m / 12 | 0); expect(W[m][1]).toBeCloseTo(modLocal(m % 12)[0], 9); }
  });
  it('貼圖、材質與幾何同名只建立一次，成對的貼圖共用同一張表面資料', () => {
    const { assets, made } = rig(), n = made.length, t = assets.textures.get('module'); expect(assets.textures.get('module')).toBe(t); expect(made).toHaveLength(n); expect(n).toBe(assets.stats.textures);
    const m = assets.material('panel'); expect(assets.material('panel')).toBe(m); expect(assets.geometry('panel')).toBe(assets.geometry('panel'));
    expect(m.map).toBe(t.map); for (const k of ['bumpMap', 'roughnessMap', 'metalnessMap']) expect(m[k], k).toBe(t.surface); expect(assets.material('panelLoose').map).toBe(t.map);
    expect(t.map.colorSpace).toBe(THREE.SRGBColorSpace); expect(t.surface.colorSpace).toBe(THREE.NoColorSpace); expect(() => assets.material('x')).toThrow(); expect(() => assets.geometry('x')).toThrow(); expect(() => assets.textures.get('x')).toThrow();
  });
  it('重建案場 10 次：舊網格全部釋放，共用資產不增加', () => {
    const { assets, made, scene, eq } = rig(); let e = eq; const before = assets.stats, n = made.length;
    for (let i = 0; i < 10; i++) {
      const meshes = Object.values(e.meshes), geos = new Set(meshes.map(m => m.geometry)), freed = new Set(), hit = v => v.addEventListener('dispose', () => freed.add(v)); geos.forEach(hit); const clouds = meshes.filter(m => m.isInstancedMesh); clouds.forEach(hit);
      e.dispose(); e.dispose(); expect(freed.size).toBe(geos.size + clouds.length); expect(scene.children).toHaveLength(0); expect(e.stats).toMatchObject({ meshes: 0, instances: {}, siteDisposed: true, disposed: false });
      e = new Equipment(scene, assets, i & 1 ? undefined : small()); sized(e);
    }
    expect(assets.stats).toEqual(before); expect(made).toHaveLength(n);
  });
  it('dispose() 釋放全部貼圖、材質與幾何，之後不可再使用', () => {
    const { assets, eq } = rig(); assets.crack(); const all = [...assets.materials.values(), ...assets.geometries.values(), ...[...assets.textures.sets.values()].flatMap(s => [s.map, s.surface].filter(Boolean))], freed = new Set(); for (const v of all) v.addEventListener('dispose', () => freed.add(v));
    const { textures, materials, geometries } = assets.stats; expect([textures, materials]).toEqual([9, 13]); expect(textures + materials + geometries).toBe(all.length);
    eq.dispose(); assets.dispose(); assets.dispose(); expect(freed.size).toBe(all.length);
    expect(assets.stats).toMatchObject({ textures: 0, materials: 0, geometries: 0, texturesDisposed: textures, materialsDisposed: materials, geometriesDisposed: geometries, disposed: true }); expect(() => assets.geometry('panel')).toThrow();
  });
  it('同一組 uniform 共用一份資產，釋放後重新建立', () => {
    const U = uniforms(), a = sharedAssets(U, canvases([])); expect(sharedAssets(U)).toBe(a); expect(sharedAssets(uniforms(), canvases([]))).not.toBe(a); a.dispose(); expect(sharedAssets(U, canvases([]))).not.toBe(a);
  });
  it('畫質只開關細微凹凸，不影響顏色、粗糙度與陰影', () => {
    const { assets, eq } = rig(), m = assets.material('walkway'), v = m.version, { bumpMap, map, roughnessMap } = m; expect(bumpMap).not.toBeNull();
    assets.setDetail(false); expect([m.bumpMap, m.map, m.roughnessMap, m.version]).toEqual([null, map, roughnessMap, v + 1]); assets.setDetail(false); expect(m.version).toBe(v + 1); assets.setDetail(true); expect(m.bumpMap).toBe(bumpMap);
    for (const k of ['panels', 'pontoons', 'walkways', 'inverters', 'acbs']) { expect(eq.meshes[k].castShadow, k).toBe(true); expect(eq.meshes[k].customDepthMaterial).toBe(assets.material('depth')); }
  });
  it('幾何資料完整：沒有 NaN，UV 齊全，模組每一面都朝外', () => {
    const { assets } = rig(); for (const [k, g] of assets.geometries) for (const a of ['position', 'normal', 'uv']) { expect(g.attributes[a], `${k} ${a}`).toBeDefined(); expect([...g.attributes[a].array].every(Number.isFinite), `${k} ${a}`).toBe(true); }
    const g = assets.geometry('panel').toNonIndexed(), P = g.attributes.position, V = i => new THREE.Vector3().fromBufferAttribute(P, i); for (let i = 0; i < P.count; i += 3) { const [a, b, c] = [V(i), V(i + 1), V(i + 2)], out = b.clone().sub(a).cross(c.clone().sub(a)); expect(out.dot(a.add(b).add(c))).toBeGreaterThan(0); }
    g.computeBoundingBox(); expect(g.boundingBox.max.x - g.boundingBox.min.x).toBeCloseTo(MOD.w, 5);
    for (const t of TILES) for (const u of [0, .5, 1]) { const [x, y] = tileUV(t, u, u), i = TILES.indexOf(t); expect(Math.floor(x * 4)).toBe(i % 4); expect(Math.floor((1 - y) * 4)).toBe(i / 4 | 0); }
  });
  it('著色器：插入點都存在，乾濕判斷使用浮台處的水面高度', () => {
    const { assets } = rig(), build = k => { const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, s = { uniforms: {}, vertexShader, fragmentShader }; assets.material(k).onBeforeCompile(s); return s; };
    for (const k of ['panel', 'pontoon', 'walkway', 'equipment', 'steel']) { const s = build(k); expect(s.vertexShader).toContain('vWet=bw.w-transformed.y'); expect(s.vertexShader).toContain('vec3 objectNormal=qrot'); expect(s.vertexShader).not.toMatch(/#include <(begin_vertex|beginnormal_vertex)>/); expect(s.fragmentShader).toContain('float cd=floor'); }
    for (const k of ['pontoon', 'walkway']) { const f = build(k).fragmentShader; expect(f.indexOf('float wet=')).toBeGreaterThan(0); expect(f.indexOf('roughnessFactor=mix(')).toBeGreaterThan(f.indexOf('float wet=')); } expect(build('walkway').vertexShader).toContain('vMapUv*=iScl.xz');
    const v = { blkData: new Float32Array(BLOCKS * 8), blkTex: {}, Q: new THREE.Quaternion(), tmp: new THREE.Vector3() }, s = new Sim(); View.prototype.sync.call(v, s, 1.5);
    for (const b of [0, 200, BLOCKS - 1]) { expect(v.blkData[b * 4 + 3]).toBeCloseTo(evaluateWaveHeight(s.x[b], s.z[b], 1.5, .03), 6); expect(v.blkData[b * 4 + 1]).toBeCloseTo(v.blkData[b * 4 + 3], 6); }
    expect(buoyHeight(.2, lines[0])).toBe(.2); expect(buoyHeight(-9, lines[0])).toBeCloseTo(-3.8, 9);
  });
});

describe('v3 程序化音效', () => {
  // Node 沒有 Web Audio：記錄每個節點的連接、釋放與參數排程
  function rig({ resume, supported = true } = {}) {
    const log = { contexts: 0, resumed: 0, suspended: 0, closed: 0, nodes: [], sources: [] }, listeners = new Map();
    const doc = { hidden: false, addEventListener(t, f) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(f); }, removeEventListener(t, f) { listeners.get(t)?.delete(f); } };
    const emit = t => { for (const f of [...(listeners.get(t) || [])]) f({ type: t }); }, count = t => listeners.get(t)?.size || 0;
    const param = () => { const calls = [], put = kind => (v, at, tau) => { calls.push([kind, v, tau]); }; return { value: 0, calls, cancelScheduledValues: () => { calls.push(['cancel']); }, setValueAtTime: put('set'), setTargetAtTime: put('target'), linearRampToValueAtTime: put('linear'), exponentialRampToValueAtTime: put('exp') }; };
    const node = extra => { const n = { disconnected: 0, connect: o => o, disconnect() { this.disconnected++; }, ...extra }; log.nodes.push(n); return n; };
    const source = extra => { const n = node({ started: 0, stopped: 0, start() { this.started++; }, stop() { this.stopped++; }, ...extra }); log.sources.push(n); return n; };
    const createContext = () => {
      if (!supported) return null; log.contexts++;
      const c = {
        state: 'suspended', currentTime: 0, sampleRate: 2000, destination: {}, createGain: () => node({ gain: param() }), createDynamicsCompressor: () => node(), createBiquadFilter: () => node({ Q: param(), frequency: param() }), createBufferSource: () => source(), createOscillator: () => source({ frequency: param() }), createBuffer: (_, n) => { const d = new Float32Array(n); return { getChannelData: () => d }; },
        resume() { log.resumed++; if (resume) return resume(log.resumed); c.state = 'running'; return Promise.resolve(); }, suspend() { log.suspended++; c.state = 'suspended'; return Promise.resolve(); }, close() { log.closed++; c.state = 'closed'; return Promise.resolve(); },
      }; return c;
    };
    const a = new ClimateAudio({ createContext, doc, random: rng(5) }); return { a, log, doc, emit, count, master: () => a.master.gain.calls.at(-1) };
  }
  const FULL = { wind: 45, gust: .5, swell: .5, storm: 1, rain: 1, fire: 1, hail: 1 };

  it('預設靜音，任何事故都不會自行建立 AudioContext', () => {
    const { a, log, doc, emit } = rig(); expect([a.muted, a.contextCreated, a.unlocked, a.disposed, a.activeLayers]).toEqual([true, false, false, false, []]);
    a.update(1, FULL); expect(a.strike(FLASHES)).toBeNull(); expect(a.impact()).toBeNull(); a.reset(); a.setMuted(true); doc.hidden = true; emit('visibilitychange'); doc.hidden = false; emit('visibilitychange'); emit('click');
    expect(log).toMatchObject({ contexts: 0, resumed: 0, nodes: [] }); expect([a.muted, a.activeLayers]).toEqual([true, []]);
  });
  it('點擊後同步建立並解鎖，重複開關沿用同一個 AudioContext', () => {
    vi.useFakeTimers(); try {
      const { a, log, master } = rig(); expect(a.toggle()).toBe(false); expect([log.contexts, log.resumed, a.contextCreated, a.unlocked]).toEqual([1, 1, true, true]); expect(a.activeLayers).toEqual([...BACKGROUND]);
      expect(master()[0]).toBe('target'); expect(master()[1]).toBeGreaterThan(.5); const nodes = log.nodes.length;
      expect(a.toggle()).toBe(true); expect(a.activeLayers).toEqual([]); expect(master().slice(0, 2)).toEqual(['target', 0]); expect(master()[2]).toBeGreaterThan(0); // 平滑淡出，不是直接歸零
      expect(log.suspended).toBe(0); vi.advanceTimersByTime(1000); expect(log.suspended).toBe(1); // 淡出之後才暫停
      a.toggle(); a.toggle(); a.toggle(); vi.advanceTimersByTime(1000); expect([a.muted, log.contexts, log.suspended, log.nodes.length]).toEqual([false, 1, 1, nodes]); // 快速連點不會停在暫停狀態
      expect(new Set(a.master.gain.calls.map(c => c[0]))).toEqual(new Set(['cancel', 'target'])); a.dispose();
    } finally { vi.useRealTimers(); }
  });
  it('瀏覽器不支援 Web Audio 時維持靜音，不丟出錯誤', () => {
    const { a } = rig({ supported: false }); expect(a.toggle()).toBe(true); expect([a.muted, a.contextCreated, a.unlocked]).toEqual([true, false, false]); a.dispose(); expect(a.disposed).toBe(true);
  });
  it('resume() 被拒絕時，等使用者下一次點擊再試', async () => {
    const { a, log, emit, count } = rig({ resume: n => n === 1 ? Promise.reject(new Error('blocked')) : Promise.resolve() }); a.toggle(); await new Promise(r => setTimeout(r)); expect([a.unlocked, count('click')]).toEqual([false, 1]);
    emit('click'); await new Promise(r => setTimeout(r)); expect([a.unlocked, count('click'), log.resumed]).toEqual([true, 0, 2]); a.dispose();
  });
  it('頁面隱藏時平滑靜音，回來後恢復；AudioContext 被系統停住時不擅自 resume()', () => {
    const { a, log, doc, emit, count, master } = rig(), hide = v => { doc.hidden = v; emit('visibilitychange'); }; a.toggle();
    hide(true); expect(master().slice(0, 2)).toEqual(['target', 0]); expect(a.muted).toBe(false); hide(false); expect(master()[1]).toBeGreaterThan(.5); expect([log.resumed, count('click')]).toEqual([1, 0]);
    hide(true); a.ctx.state = 'interrupted'; hide(false); expect([log.resumed, count('click')]).toEqual([1, 1]); emit('click'); expect([log.resumed, count('click')]).toEqual([2, 0]);
    a.toggle(); hide(true); hide(false); expect(master()[1]).toBe(0); a.dispose(); // 已靜音時，回到頁面仍然靜音
  });
  it('風速、天候與事故決定各聲層的音量與頻率', () => {
    const calm = mix(CALM), storm = mix({ ...CALM, wind: 45, storm: 1, rain: 1 }); expect(storm.wind.gain).toBeGreaterThan(calm.wind.gain * 4); expect(storm.wind.freq).toBeGreaterThan(calm.wind.freq); expect(storm.waves.gain).toBeGreaterThan(calm.waves.gain); expect(calm.rain.gain).toBe(0); expect(storm.rain.gain).toBeGreaterThan(.2);
    expect(mix({ swell: 1 }).waves.gain).toBeGreaterThan(mix({ swell: -1 }).waves.gain); expect(mix({ wind: 30, gust: 1 }).wind.gain).toBeGreaterThan(mix({ wind: 30, gust: -1 }).wind.gain);
    for (const k of ['roar', 'crackle']) { expect(calm[k].gain).toBe(0); expect(mix({ fire: 1 })[k].gain).toBeGreaterThan(mix({ fire: .4 })[k].gain); } expect(mix({ hail: 1 }).hail.gain).toBeGreaterThan(0);
    for (const v of [NaN, Infinity, -Infinity, -50, 1e9, undefined]) for (const c of Object.values(mix({ wind: v, gust: v, swell: v, storm: v, rain: v, fire: v, hail: v }))) { expect(Number.isFinite(c.gain) && c.gain >= 0).toBe(true); expect(c.freq).toBeGreaterThan(0); }
  });
  it('開啟後依狀態即時調變，數值不變時不重複排程', () => {
    const { a } = rig(); a.toggle(); const wind = a.channels.get('wind'), before = wind.goal; a.update(1, { wind: 45, storm: 1, rain: 1 }); expect(a.activeLayers).toEqual(['wind', 'waves', 'rain']); expect(wind.goal).toBeGreaterThan(before); expect(wind.gain.gain.calls.at(-1).slice(0, 2)).toEqual(['target', wind.goal]);
    const n = wind.gain.gain.calls.length; for (let i = 0; i < 50; i++) a.update(1, { wind: 45, storm: 1, rain: 1 }); expect(wind.gain.gain.calls).toHaveLength(n);
    a.update(1, { fire: .8 }); expect(a.activeLayers).toEqual(['wind', 'waves', 'fire']); a.update(1, { hail: 1 }); expect(a.activeLayers).toEqual(['wind', 'waves', 'hail']); a.dispose();
  });
  it('雷擊與撞擊為單發聲音，播完自動釋放，同時數量有上限', () => {
    const { a, log } = rig(); a.toggle(); const base = log.nodes.length, v = a.strike(FLASHES); expect(v.sources).toHaveLength(FLASHES.length + 2); expect(a.activeLayers).toContain('thunder'); expect(v.sources.every(s => s.started === 1 && s.stopped === 1)).toBe(true);
    a.impact({ solid: true, power: 1 }); a.impact({ solid: false, power: .3 }); expect(a.activeLayers).toContain('impact'); for (const q of [...a.voices]) for (const s of q.sources) s.onended?.(); expect(a.voices.size).toBe(0); expect(log.nodes.slice(base).every(n => n.disconnected > 0)).toBe(true); expect(a.activeLayers).toEqual([...BACKGROUND]);
    for (let i = 0; i < 40; i++) a.impact(); expect(a.voices.size).toBeLessThanOrEqual(10); a.dispose();
  });
  it('模擬重設時平順關掉事故聲層，只留下背景層', () => {
    const { a } = rig(); a.toggle(); a.update(1, FULL); const v = a.strike(FLASHES); a.impact(); expect(a.activeLayers).toEqual([...LAYERS]); a.reset(); expect(a.activeLayers).toEqual([...BACKGROUND]);
    for (const k of ['rain', 'roar', 'crackle', 'hail']) expect(a.channels.get(k).gain.gain.calls.at(-1).slice(0, 2), k).toEqual(['target', 0]); expect(v.out.gain.calls.at(-1).slice(0, 2)).toEqual(['target', 0]); expect(v.sources.every(s => s.stopped === 2)).toBe(true); a.dispose();
  });
  it('dispose() 釋放全部節點與監聽器並關閉 AudioContext，之後不可再開啟', () => {
    const { a, log, count } = rig(); a.toggle(); a.update(1, FULL); a.strike(FLASHES); a.impact(); a.dispose(); a.dispose();
    expect(log.closed).toBe(1); expect(log.nodes.filter(n => !n.disconnected)).toEqual([]); expect(log.sources.every(s => s.stopped > 0)).toBe(true); expect([count('visibilitychange'), count('click')]).toEqual([0, 0]);
    expect([a.disposed, a.muted, a.contextCreated, a.unlocked, a.activeLayers]).toEqual([true, true, false, false, []]); expect(a.toggle()).toBe(true); a.update(1, FULL); a.reset(); expect(log.contexts).toBe(1);
  });
  it('雜訊素材沒有 NaN、音量在範圍內，循環接縫沒有跳動', () => {
    for (const [k, f] of Object.entries(NOISE)) { const d = f(8000, 2000, rng(3)); expect(d, k).toHaveLength(8000); let peak = 0; for (const v of d) { if (!Number.isFinite(v)) throw new Error(k); peak = Math.max(peak, Math.abs(v)); } expect(peak, k).toBeGreaterThan(.05); expect(peak, k).toBeLessThan(4); }
    const d = NOISE.brown(8000, 2000, rng(3)); let step = 0; for (let i = 1; i < d.length; i++) step = Math.max(step, Math.abs(d[i] - d[i - 1])); expect(Math.abs(d[0] - d.at(-1))).toBeLessThanOrEqual(step * 1.5);
  });
  it('沒有任何音檔，AudioContext 只在 audio.js 建立，按鈕預設為關', () => {
    for (const f of [...APP, 'index.html', 'sw.js']) expect(read(f), f).not.toMatch(/\.(mp3|wav|ogg|m4a|aac|flac)\b|<audio/i); for (const f of APP.filter(f => f !== 'audio.js')) expect(read(f), f).not.toMatch(/new \w*AudioContext/);
    expect(read('index.html')).toContain('id="snd" aria-pressed="false">音效關<'); expect([tr('音效關', 'en'), tr('音效開', 'en')]).toEqual(['Sound Off', 'Sound On']); expect(read('sw.js')).toContain("CACHE = 'fpv-offline-v8'");
  });
});

describe('v3 進階災害特效', () => {
  const uniforms = () => ({ t: { value: 0 }, amp: { value: .03 }, level: { value: 0 } }), place = (_, x, y, z) => new THREE.Vector3(x, y, z);
  // 非預設案場：1 座浮島、2 x 3 塊浮台
  const tiny = () => { const blocks = []; for (let bz = 0; bz < 3; bz++) for (let bx = 0; bx < 2; bx++) blocks.push({ isl: 0, bx, bz, unit: bz, inv: 0, x: bx * 14, z: bz * 4 }); return { islands: [{ n: '甲', x: 0, z: 0, side: 1 }], grid: { bx: 2, bz: 3 }, blocks }; };
  const rig = (site, scale = 1) => { const scene = new THREE.Scene(), e = new Effects(scene, site, uniforms(), rng(9)); e.setQuality(scale); return { scene, e }; };
  const run = (e, s, o) => { for (let i = 0; i < Math.round(s * 60); i++) e.update(1 / 60, o); }, alive = p => p.items.filter(q => q.age < q.life);

  it('範圍、發射位置與粒子上限都由案場設定算出', () => {
    const d = effectsLayout(DEFAULT_SITE), t = effectsLayout(tiny()), rim = DEFAULT_SITE.grid; expect([d.islands.length, d.blocks, d.panels, d.edges.length]).toEqual([ISL.length, BLOCKS, MODS, ISL.length * 2 * (rim.bx + rim.bz)]); expect([t.islands.length, t.blocks, t.panels, t.edges.length]).toEqual([1, 6, 72, 10]);
    for (const k in d.capacity) { expect(t.capacity[k], k).toBeGreaterThan(0); expect(t.capacity[k], k).toBeLessThan(d.capacity[k]); }
    const { e } = rig({}); run(e, 1, { storm: 1, speed: 40, place }); e.hail({ x: 0, z: 0 }); run(e, 1, {}); expect(e.stats).toMatchObject({ islands: 0, panels: 0 }); for (const v of e.water.pos) if (!Number.isFinite(v)) throw new Error('空案場出現 NaN'); e.dispose();
    expect(read('effects.js')).not.toMatch(/\b(4608|4,608|384|1600|160|136)\b/); // 案場數量不可寫死
  });
  it('三段畫質只縮放粒子上限與密度，補光燈固定存在', () => {
    const live = {}; for (const [k, q] of Object.entries(QUALITY)) { const { e, scene } = rig(DEFAULT_SITE, q.particles), s = e.stats; for (const n of ['water', 'smoke', 'ember', 'debris']) expect(s.limits[n]).toBe(Math.round(s[n] * q.particles)); run(e, 1.5, { storm: 1, speed: 45, place }); live[k] = e.stats.live.water; expect(e.light.parent).toBe(scene); expect(e.light.isPointLight).toBe(true); e.dispose(); }
    expect(live.high).toBeGreaterThan(live.balanced); expect(live.balanced).toBeGreaterThan(live.low); expect(live.low).toBeGreaterThan(0);
    const v = { sun: { shadow: { mapSize: new THREE.Vector2(), map: null } }, r: { shadowMap: {}, setPixelRatio() { } }, pointScale() { }, dirty() { }, effects: { setQuality: vi.fn() } }; View.prototype.setQuality.call(v, 'low'); expect(v.effects.setQuality).toHaveBeenCalledWith(QUALITY.low.particles);
  });
  it('飛沫只在強風時出現，並順風飄散', () => {
    const { e } = rig(tiny()); run(e, 1, { storm: .2, dir: [1, 0], speed: 10, place }); expect(e.stats.live.water).toBe(0); run(e, 1, { storm: 1, dir: [1, 0], speed: 45, place }); const L = alive(e.water); expect(L.length).toBeGreaterThan(5); expect(L.reduce((a, q) => a + q.vx, 0) / L.length).toBeGreaterThan(1); e.dispose();
  });
  it('雷擊補光瞬間最亮，隨即衰減到 0，天空照度同步衰減', () => {
    expect(flashPulse(0)).toBe(1); expect(flashPulse(.2)).toBeLessThan(.1); expect(flashPulse(FLASHES[1])).toBeGreaterThan(.6); for (const t of [-1, 2, Infinity, NaN]) expect(flashPulse(t)).toBe(0);
    const { e } = rig(tiny()); expect(e.light.intensity).toBe(0); e.strike({ x: 3, y: 1, z: 2 }); const peak = e.light.intensity; expect(peak).toBeGreaterThan(500); run(e, .15, {}); expect(e.light.intensity).toBeLessThan(peak * .3); run(e, 2, {}); expect(e.light.intensity).toBe(0); e.dispose();
    const pmrem = { fromScene: () => ({ texture: {}, dispose() { } }), dispose() { } }, a = new Atmosphere({ toneMappingExposure: 1 }, new THREE.Scene(), { sun: { value: new THREE.Vector3() }, flash: { value: 0 } }, pmrem), n = a.pmremRebuilds; a.pulse(1); expect(a.glow).toBe(1); a.update(.1, 0, [0, 1]); expect(a.glow).toBeLessThan(.5); for (let i = 0; i < 60; i++) a.update(1 / 60, 0, [0, 1]); expect([a.glow, a.pmremRebuilds]).toEqual([0, n]); a.dispose();
  });
  it('冰雹落在設備上會反彈，落在水面會濺起水花，結束後清空', () => {
    const { e } = rig(tiny()); e.hail({ x: 7, z: 4 }, 3, 50); run(e, 1.5, {}); expect(e.hailLevel).toBeGreaterThan(.5); expect(alive(e.water).some(q => q.kind === 'chip' && q.y > q.floor)).toBe(true); run(e, 12, {}); expect([e.hailLevel, e.stats.live.water]).toEqual([0, 0]);
    e.hail({ x: 60, z: 0 }, 5, 50); run(e, 1.5, {}); const kinds = new Set(alive(e.water).map(q => q.kind)); expect(kinds.has('drop')).toBe(true); expect(kinds.has('chip')).toBe(false); e.dispose();
  });
  it('火災產生上升的熱煙與火星，重設後立即清空', () => {
    const { e } = rig(tiny()), hot = [[0, 1, 0, 1]]; run(e, 3, { dir: [0, 1], speed: 6, hot }); const s = e.stats.live; expect(s.smoke).toBeGreaterThan(5); expect(s.ember).toBeGreaterThan(5); expect(Math.max(...alive(e.smoke).map(q => q.y))).toBeGreaterThan(6); expect(alive(e.ember).reduce((a, q) => a + q.vz, 0)).toBeGreaterThan(0);
    e.clear(); expect(e.stats.live).toEqual({ water: 0, smoke: 0, ember: 0, debris: 0 }); run(e, .1, {}); expect(e.stats.live.smoke).toBe(0); e.dispose();
  });
  it('撞擊硬面爆散碎片，落水只有水花', () => {
    const { e } = rig(tiny()); e.impact({ x: 7, y: .85, z: 4, solid: true, power: 1 }); run(e, .1, {}); expect(e.stats.live.debris).toBeGreaterThan(5); expect(e.stats.live.water).toBeGreaterThan(20); run(e, 8, {}); expect(e.stats.live).toEqual({ water: 0, smoke: 0, ember: 0, debris: 0 });
    e.impact({ x: 60, y: -1.2, z: 0, solid: false, power: 1 }); run(e, .1, {}); expect(e.stats.live.debris).toBe(0); expect(e.stats.live.water).toBeGreaterThan(100); e.dispose();
  });
  it('雷擊與墜落同時觸發畫面特效與音效', () => {
    const T = target(), v = { bolt: { geometry: { dispose() { } } }, effects: { strike: vi.fn() }, atmo: { pulse: vi.fn() }, audio: { strike: vi.fn() } }; View.prototype.strike.call(v, T); expect(v.effects.strike).toHaveBeenCalledWith(T); expect(v.atmo.pulse).toHaveBeenCalledWith(1); expect(v.audio.strike).toHaveBeenCalledWith(FLASHES);
    const w = { obj: null, vcMat: new THREE.MeshBasicMaterial(), add: (g, m) => new THREE.Mesh(g, m), crash: View.prototype.crash, effects: { impact: vi.fn() }, audio: { impact: vi.fn() } }; View.prototype.drop.call(w, params('impactInc'), T); expect(w.effects.impact).not.toHaveBeenCalled(); w.objA.land();
    const hit = w.effects.impact.mock.calls[0][0]; expect(hit).toMatchObject({ x: T.x, z: T.z, solid: true }); expect(hit.power).toBeGreaterThan(0); expect(hit.power).toBeLessThanOrEqual(1); expect(w.audio.impact).toHaveBeenCalledWith({ solid: true, power: hit.power });
  });
  it('陣風帶動浮台擺盪，斷纜的浮島整座漂移，其他浮島不受影響', () => {
    const s = new Sim(), w = new Sway(DEFAULT_SITE), peak = a => Math.max(...a.map(Math.abs)), go = (sec, storm) => { for (let i = 0; i < sec * 60; i++) w.update(1 / 60, i / 60, s, storm); }; expect(gustAt(1, 0)).not.toBeCloseTo(gustAt(1, 40), 3);
    go(2, 0); expect([peak(w.pitch), peak(w.roll), peak(w.heave), peak(w.drift)]).toEqual([0, 0, 0, 0]); go(3, .9); expect(peak(w.pitch)).toBeGreaterThan(.001); expect(peak(w.pitch)).toBeLessThanOrEqual(.12); expect(peak(w.drift)).toBe(0);
    lines.forEach((l, i) => { if (l.isl === 0) s.ln[i].ok = 0; }); go(4, .9); expect(Math.abs(w.drift[1])).toBeGreaterThan(.01); expect(w.drift[3]).toBe(0);
    const v = { blkData: new Float32Array(BLOCKS * 8), blkTex: {}, Q: new THREE.Quaternion(), tmp: new THREE.Vector3(), sway: w }; View.prototype.sync.call(v, s, 1); for (const b of [0, 50, BLOCKS - 1]) expect(v.blkData[b * 4 + 2] - s.z[b]).toBeCloseTo(b === BLOCKS - 1 ? 0 : w.drift[1], 4);
    w.reset(); expect([peak(w.pitch), peak(w.drift)]).toEqual([0, 0]); expect(new Sway(tiny()).pitch).toHaveLength(6);
  });
  it('重建案場與 dispose() 會釋放全部幾何、材質與燈光', () => {
    const scene = new THREE.Scene(); for (let i = 0; i < 5; i++) {
      const e = new Effects(scene, i & 1 ? tiny() : DEFAULT_SITE, uniforms(), rng(2)), own = [e.soft, e.glow, e.water.geometry, e.smoke.geometry, e.ember.geometry, e.debris.geometry, e.debris.material, e.debris.mesh], freed = new Set(); own.forEach(o => o.addEventListener('dispose', () => freed.add(o)));
      run(e, .2, { storm: 1, speed: 40, place }); e.dispose(); e.dispose(); e.update(.1, { storm: 1, place }); expect(freed.size).toBe(own.length); expect(scene.children).toHaveLength(0); expect(e.stats.disposed).toBe(true);
    }
    const o = () => ({ removeFromParent: vi.fn(), geometry: { dispose() { } }, material: { dispose() { } } }), d = { dispose() { } }, v = { audio: { dispose: vi.fn() }, effects: { dispose: vi.fn() }, pf: { o: o() }, ps: { o: o() }, rain: o(), bolt: o(), equipment: d, assets: d, blkTex: d, cMat: d, cab: [], sea: d, atmo: d, ctl: d, r: d }; View.prototype.dispose.call(v); expect(v.audio.dispose).toHaveBeenCalledOnce(); expect(v.effects.dispose).toHaveBeenCalledOnce();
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
  const FILES = ['index.html', ...APP, 'sw.js', 'README.md', 'PROJECT_NOTES.md', 'vitest.config.mjs', 'playwright.config.mjs', 'tests/unit.test.mjs', 'tests/parametric.test.mjs', 'tests/dynamic3d.test.mjs', 'tests/builder.test.mjs', 'tests/stress-export.test.mjs', 'tests/e2e.spec.mjs', 'tests/static-server.mjs', 'scripts/capture-v1-compare.mjs', 'package.json', '.github/workflows/ci.yml'];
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
