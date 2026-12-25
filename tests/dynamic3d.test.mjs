// v4.0 第 2 輪：動態 3D 案場重建。鏡位與陰影計算、電站與標籤配置，以及不經 WebGL 執行真正的 View.rebuildPlant()
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { EquipmentAssets } from '../equipment.js';
import { fixP } from '../fields.js';
import { hasCJK, tr } from '../i18n.js';
import { FOV, cameraLimits, cameraPresets, fieldRects, plantBounds, sceneLabels, shadowFit, shoreWorks, stationPads, treeSpots, worldScale } from '../landscape.js';
import { DEFAULT_PLANT, PLANT_PRESETS, buildPlant, resolvePlantConfig } from '../plant.js';
import { Sim } from '../sim.js';
import { View } from '../view.js';
import { waveFade } from '../water.js';

const cfg = (islands, arraysPerIsland, panelsPerArray, invertersPerArray, pvStations) => ({ islands, arraysPerIsland, panelsPerArray, invertersPerArray, pvStations });
const CONFIGS = { ...PLANT_PRESETS, one: cfg(1, 1, 24, 1, 1), single: cfg(1, 8, 576, 4, 1), quad: cfg(4, 4, 288, 1, 4), wide: cfg(3, 8, 480, 4, 2) };
const PLANTS = Object.entries(CONFIGS).map(([k, c]) => [k, buildPlant(c)]), plantOf = Object.fromEntries(PLANTS);
const ASPECTS = [.46, .78, 1.2, 1.78, 2.4], VIEWS = ['all', 'top', 'near', 'inv', 'sta', 'under'];
const corners = ({ x0, x1, z0, z1 }, ...ys) => ys.flatMap(y => [[x0, y, z0], [x1, y, z0], [x0, y, z1], [x1, y, z1]].map(p => new THREE.Vector3(...p)));
const aimed = (cam, [pos, target]) => { cam.position.set(...pos); cam.lookAt(...target); cam.updateMatrixWorld(true); return cam; };
const away = ([p, t]) => Math.hypot(...p.map((v, i) => v - t[i]));

describe('v4.0 第 2 輪：配置、鏡位與陰影', () => {
  it('resolvePlantConfig 接受預設名稱與設定物件，超出範圍時調整，無效輸入丟出錯誤', () => {
    for (const k of ['small', 'standard', 'large']) expect(resolvePlantConfig(k)).toEqual({ config: PLANT_PRESETS[k], clamped: false, warnings: [] });
    const r = resolvePlantConfig({ ...PLANT_PRESETS.large, islands: 40, panelsPerArray: 576 }); expect(r.clamped).toBe(true); expect(r.config.islands).toBe(10); expect(buildPlant(r.config).MODS).toBeLessThanOrEqual(12000);
    for (const bad of ['huge', 'toString', null, undefined, 7, []]) expect(() => resolvePlantConfig(bad)).toThrow(RangeError);
  });

  it('標準案場維持原本的岸線、碼頭、電站與電桿位置', () => {
    const p = DEFAULT_PLANT, w = shoreWorks(p); expect([p.NISL, p.MODS, p.stations.length]).toEqual([4, 4608, 1]);
    expect([p.POND.hx, p.POND.hz, p.DOCK.x, p.DOCK.z, p.PAD.x, p.PAD.z]).toEqual([112, 84, -34, 78, 33, 107]);
    expect(w.manholes).toEqual([{ x: 0, z: 92.5 }]); expect(w.taps).toEqual([23]); expect(w.poleZ).toBe(120); expect(w.mast).toEqual({ x: -22, z: 93 });
    expect(worldScale(p)).toBe(1); expect(waveFade(p.POND)).toEqual([190, 430]);
    expect(cameraLimits(p)).toMatchObject({ minDistance: 9, far: 4000, pick: 420, x: [-170, 170], z: [-150, 170] });
    // 近景與原本手動設定的鏡位相同
    const V = cameraPresets(p, 1.78), old = { near: [[-34, 12, 92], [-52, 0, 52]], inv: [[9, 7, 58], [-8.5, 1, 44]], under: [[-22, 14, 104], [-34, -3, 72]] };
    for (const k in old) old[k].flat().forEach((v, i) => expect(V[k].flat()[i], `${k} ${i}`).toBeCloseTo(v, 6));
  });

  it.each(PLANTS)('%s：鏡位把浮島與電站完整收進畫面，且在縮放範圍內', (name, p) => {
    const b = plantBounds(p), G = p.POND.free, L = cameraLimits(p);
    for (const aspect of ASPECTS) {
      const V = cameraPresets(p, aspect), cam = new THREE.PerspectiveCamera(FOV, aspect, 1, L.far); expect(Object.keys(V)).toEqual(VIEWS);
      for (const k of VIEWS) { for (const v of V[k].flat()) expect(Number.isFinite(v), `${k} ${aspect}`).toBe(true); expect(V[k][0][1], k).toBeGreaterThan(2.4); expect(away(V[k]), k).toBeGreaterThanOrEqual(L.minDistance); expect(away(V[k]), `${k} ${aspect}`).toBeLessThanOrEqual(L.maxDistance); expect(V[k][1][0]).toBeGreaterThanOrEqual(L.x[0]); expect(V[k][1][0]).toBeLessThanOrEqual(L.x[1]); expect(V[k][1][2]).toBeGreaterThanOrEqual(L.z[0]); expect(V[k][1][2]).toBeLessThanOrEqual(L.z[1]); }
      const seen = { all: [...corners(b.islands, 0, 2), ...corners(b.shore, G, G + 6)], top: [...corners(b.pond, G), ...corners(b.shore, G, G + 6)] };
      for (const k in seen) { aimed(cam, V[k]); for (const q of seen[k]) { const n = q.clone().project(cam); expect(Math.max(Math.abs(n.x), Math.abs(n.y)), `${k} ${aspect}`).toBeLessThanOrEqual(1); expect(n.z).toBeLessThan(1); } }
    }
  });

  it.each(PLANTS)('%s：陰影範圍包住全部浮島與電站，太陽高低都適用', (name, p) => {
    const b = plantBounds(p);
    for (const elev of [24, 42, 65]) for (const az of [10, 135, 220, 330]) {
      const e = elev * Math.PI / 180, a = az * Math.PI / 180, sun = [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)], F = shadowFit(p, sun);
      const cam = new THREE.OrthographicCamera(-F.half, F.half, F.half, -F.half, F.near, F.far); aimed(cam, [F.center.map((v, i) => v + sun[i] * F.distance), F.center]);
      for (const q of [...corners(b.islands, 0, 4), ...corners(b.shore, 1, 7)]) { const n = q.project(cam); for (const v of n.toArray()) expect(Math.abs(v), `${elev} ${az}`).toBeLessThanOrEqual(1); }
      expect(F.half).toBeLessThan(b.radius + 60); // 不可過度放大，否則陰影會變粗糙
    }
  });

  it.each([1, 2, 3, 4])('%i 座電站：等距排列、互不重疊，且都在南側道路外', n => {
    const p = buildPlant({ ...PLANT_PRESETS.standard, pvStations: n }), pads = stationPads(p); expect(pads).toHaveLength(n); expect(p.PAD.z - p.PAD.hz).toBeGreaterThan(p.POND.hz + 8);
    for (let i = 1; i < n; i++) { expect(pads[i].x - pads[i - 1].x).toBe(40); expect(pads[i].x - pads[i - 1].x).toBeGreaterThan(2 * (p.PAD.hx + 1.2)); }
    p.stations.forEach((S, i) => { for (const k of ['hv', 'tr', 'lv', 'scada']) { expect(Math.abs(S[k].x - pads[i].x)).toBeLessThan(p.PAD.hx); expect(S[k].z).toBe(p.PAD.z); } });
    expect(sceneLabels(p).filter(l => l.t.startsWith('PV Station')).map(l => l.t)).toEqual(n === 1 ? ['PV Station'] : Array.from({ length: n }, (_, i) => `PV Station ${i + 1}`));
  });

  it.each(PLANTS)('%s：田區、樹、碼頭與電桿避開水庫、道路和電站', (name, p) => {
    const { POND: { hx, hz }, pondOut, DOCK, trunks } = p, w = shoreWorks(p), { shore } = plantBounds(p);
    for (const [x, z, a, b] of fieldRects(p)) { expect(Math.abs(x) - a / 2 > hx + 11 || Math.abs(z) - b / 2 > hz + 11).toBe(true); expect(x + a / 2 < shore.x0 || x - a / 2 > shore.x1 || z + b / 2 < shore.z0 || z - b / 2 > shore.z1).toBe(true); }
    for (const [x, z, s] of treeSpots(p)) { expect(pondOut(x, z)[0]).toBeGreaterThanOrEqual(12); expect(s).toBeGreaterThan(0); } expect(treeSpots(p)).toEqual(treeSpots(p));
    expect(pondOut(DOCK.x, DOCK.z)[0]).toBeLessThan(0); for (const t of trunks) expect(Math.abs(t.p[4][0] - DOCK.x)).toBeGreaterThan(2);
    for (const t of w.taps) expect(w.poles).toContain(t); for (let i = 1; i < w.poles.length; i++) { expect(w.poles[i]).toBeGreaterThan(w.poles[i - 1]); expect(w.poles[i] - w.poles[i - 1]).toBeLessThanOrEqual(52); }
    expect(w.pipes).toHaveLength(trunks.length); for (const v of [w.pipes, w.lids, w.manholes.map(m => [m.x, m.z])].flat(3)) expect(Number.isFinite(v)).toBe(true);
    expect(waveFade(p.POND)[0]).toBeGreaterThan(Math.hypot(hx, hz)); // 水庫內的波浪不可淡出，否則浮台會與水面錯開
  });

  it('浮島標籤依序為 A 到 J，中英文都正確', () => {
    for (const [name, n] of [['one', 1], ['small', 2], ['standard', 4], ['large', 10]]) {
      const names = sceneLabels(plantOf[name]).map(l => l.t).filter(t => t.startsWith('浮島 ')), abc = [...'ABCDEFGHIJ'].slice(0, n);
      expect(names).toEqual(abc.map(c => `浮島 ${c}`)); expect(names.map(t => tr(t, 'en'))).toEqual(abc.map(c => `Island ${c}`));
    }
    for (const [name, p] of PLANTS) for (const l of sceneLabels(p)) { expect(hasCJK(tr(l.t, 'en')), `${name} ${l.t}`).toBe(false); for (const v of l.p) expect(Number.isFinite(v)).toBe(true); }
    expect(tr('10 座浮島、12,000 片、6.60 MWp', 'en')).toBe('10 islands, 12,000 modules, 6.60 MWp'); expect(tr('1 座浮島、24 片、0.01 MWp', 'en')).toBe('1 island, 24 modules, 0.01 MWp'); expect(tr('第 2 座電站 升壓變壓器', 'en')).toMatch(/^Station 2 [A-Z]/);
  });
});

describe('v4.0 第 2 輪：View.rebuildPlant() 狀態一致', () => {
  // Node 沒有 Canvas 與 WebGL：繪圖指令一律接受，其餘使用真正的 Three.js 物件
  const canvas = (width, height) => { const g = new Proxy({}, { get: (o, k) => k in o ? o[k] : () => ({ addColorStop() { } }) }); return { width, height, getContext: () => g }; };
  vi.stubGlobal('document', { createElement: () => canvas(256, 256) });
  const rig = () => {
    const v = Object.create(View.prototype), U = { blk: { value: null }, mark: { value: 1 }, storm: { value: 0 }, crack: { value: null } }; // 與建構子相同的順序，只換掉 WebGL、天空與水面
    Object.assign(v, { scene: new THREE.Scene(), cam: new THREE.PerspectiveCamera(FOV, 1.6, 1, 4000), ctl: { target: new THREE.Vector3(), update() { v.cam.lookAt(v.ctl.target); } }, r: { domElement: { height: 600 }, shadowMap: {} }, assets: new EquipmentAssets(U, canvas), atmo: { setReach: vi.fn(), receive: vi.fn() }, sea: { resize: vi.fn() }, Q: new THREE.Quaternion(), tmp: new THREE.Vector3(), picks: [], labels: [] });
    v.light(); v.scenery(); v.fx(); return v;
  };
  // 相當於 renderer.info.memory.geometries：曾經進入場景且尚未 dispose() 的幾何數
  const meter = v => { const live = new Set(); return () => { v.scene.traverse(o => { const g = o.geometry; if (g && !live.has(g)) { live.add(g); const off = () => { live.delete(g); g.removeEventListener('dispose', off); }; g.addEventListener('dispose', off); } }); return live.size; }; };
  const draw = (v, sim) => { v.sync(sim, 0); v.states(sim); v.lines_(sim, 0); v.cables_(sim); v.scene.updateMatrixWorld(true); v.cam.updateMatrixWorld(true); };

  it('依序換成各種案場，網格數量、標籤、鏡頭與點選都對應目前的案場', () => {
    const v = rig();
    for (const k of ['standard', 'small', 'large', 'one', 'quad', 'standard']) {
      const p = plantOf[k], sim = new Sim(undefined, p), n = p.stations.length; v.rebuildPlant(p); draw(v, sim); const c = v.equipment.counts;
      expect(v.plant).toBe(p); expect(c, k).toMatchObject({ panels: p.MODS, loosePanels: p.MODS, pontoons: p.MODS, inverters: p.INVS, acbs: p.NISL, ropes: p.lines.length, anchors: p.lines.length, buoys: p.lines.length });
      expect([v.blkData.length, v.cab.length, v.picks.length, v.equipment.stations.length], k).toEqual([p.BLOCKS * 8, p.NISL, n * 4, n]); expect(v.labels.filter(l => l.t.startsWith('浮島 '))).toHaveLength(p.NISL);
      expect(v.effects.layout.panels).toBe(p.MODS); expect(v.sea.resize).toHaveBeenLastCalledWith(p.POND); expect(v.atmo.setReach).toHaveBeenLastCalledWith(worldScale(p));
      expect(v.limits).toEqual(cameraLimits(p)); expect([v.ctl.minDistance, v.ctl.maxDistance, v.cam.far]).toEqual([v.limits.minDistance, v.limits.maxDistance, v.limits.far]);
      cameraPresets(p, 1.6).all[0].forEach((q, i) => expect(v.cam.position.getComponent(i)).toBeCloseTo(q, 6));
      for (const q of v.blkData) if (!Number.isFinite(q)) throw new Error(`${k} 的浮台位置出現 NaN`);
      // 由全景點選中央的模組，再由 PV Station 鏡位點選每一座變壓器
      const at = q => { const s = new THREE.Vector3(...q).project(v.cam); return v.pick(s.x, s.y, sim); }, id = p.bid(p.NISL - 1, p.BX >> 1, p.BZ >> 1) * 12 + 3, [x, z] = sim.mpos(id); if (k !== 'one') expect(at([x, .62, z]), k).toMatchObject({ kind: 'module', id, name: p.modName(id) });
      v.view('sta', 1); v.cam.updateMatrixWorld(true); p.stations.forEach((S, i) => expect(at([S.tr.x, 3.2, S.tr.z]), `${k} ${i}`).toMatchObject({ kind: 'station', id: 'tr', station: i }));
    }
  });

  it('反覆重建不殘留幾何，共用貼圖與材質不重建也不釋放', () => {
    const v = rig(), count = meter(v), seen = {}, freed = vi.fn(); let base;
    for (const k of ['standard', 'small', 'large', 'standard', 'small', 'standard', 'large', 'standard']) {
      const p = plantOf[k]; v.rebuildPlant(p); draw(v, new Sim(undefined, p)); const now = [count(), v.scene.children.length, v.assets.stats.textures]; (seen[k] ||= []).push(now); expect(now, k).toEqual(seen[k][0]);
      if (!base) { base = { grass: v.mats.grass, glass: v.mMod.material, map: v.mMod.material.map }; for (const o of [...Object.values(v.mats), ...v.assets.materials.values(), base.map]) o.addEventListener('dispose', freed); }
      expect([v.mats.grass, v.mMod.material, v.mMod.material.map]).toEqual([base.grass, base.glass, base.map]);
    }
    expect(freed).not.toHaveBeenCalled(); expect(v.assets.stats).toMatchObject({ texturesDisposed: 0, materialsDisposed: 0, geometriesDisposed: 0 }); expect(v.atmo.receive).toHaveBeenCalledOnce();
  });

  it('多座電站時只有事故所在的電站變色，換案場後恢復原色', () => {
    const v = rig(), p = plantOf.large, sim = new Sim(undefined, p), { tr: t } = p.stations[1], hex = i => v.equipment.stations[i].tr.material.color.getHex(); v.rebuildPlant(p);
    sim.start('stationInc', fixP('stationInc', { mode: 'tr', prot: false }), { kind: 'station', id: 'tr', station: 1, name: t.name, x: t.x, y: 3.6, z: t.z }); sim.run(); expect(sim.stationId).toBe(1); draw(v, sim);
    expect([hex(0), hex(2)]).toEqual([0xffffff, 0xffffff]); expect(hex(1)).not.toBe(0xffffff);
    v.rebuildPlant(p); draw(v, new Sim(undefined, p)); expect([0, 1, 2].map(hex)).toEqual([0xffffff, 0xffffff, 0xffffff]);
  });
});
