// v4.0 第 3 輪：自訂案場編輯器的草稿摘要、上限防呆與翻譯，以及大型案場全景標籤的分離
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { assetSet, total } from '../assets.js';
import { hasCJK, tr } from '../i18n.js';
import { FOV, LABEL_GAP, LABEL_H, cameraPresets, sceneLabels, spreadLabels } from '../landscape.js';
import { PLANT_LIMITS, PLANT_PRESETS, buildPlant, derivePlantSummary, validatePlantConfig } from '../plant.js';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const html = read('index.html'), app = read('app.js'), pane = html.match(/<section class="pane" id="p-plt"[\s\S]*?<\/section>/)[0];
const FIELDS = Object.keys(PLANT_PRESETS.standard);
const english = s => { const e = tr(s, 'en'); expect(hasCJK(e), `${s} => ${e}`).toBe(false); expect(e).not.toMatch(/[\u2013\u2014\u2015\u2e3a\u2e3b]/); return e; };

describe('v4.0 第 3 輪：草稿摘要與資產單價連動', () => {
  it.each(Object.entries(PLANT_PRESETS))('%s：改動模組、變流器與棧道單價，重置成本依數量同步變動', (name, cfg) => {
    const A = assetSet(), before = derivePlantSummary(cfg, A), cost = () => derivePlantSummary(cfg, A).estimatedReplacementCost;
    expect(before.estimatedReplacementCost).toBe(total(A, buildPlant(cfg)));
    A.module.price += 100; expect(cost() - before.estimatedReplacementCost).toBe(100 * before.totalPanels);
    A.module.price -= 100; A.inv.price += 5000; expect(cost() - before.estimatedReplacementCost).toBe(5000 * before.inverters);
    A.inv.price -= 5000; A.walk.price += 7; expect(cost() - before.estimatedReplacementCost).toBe(7 * before.walkways);
    A.walk.price -= 7; expect(cost()).toBe(before.estimatedReplacementCost);
  });

  it('整組套用強化型後成本提高，模組功率只影響容量', () => {
    const cfg = PLANT_PRESETS.standard, std = derivePlantSummary(cfg, assetSet()), pro = derivePlantSummary(cfg, assetSet('pro')); expect(pro.estimatedReplacementCost).toBeGreaterThan(std.estimatedReplacementCost);
    const A = assetSet(); A.module.P = 600; const s = derivePlantSummary(cfg, A); expect(s.mwp).toBeCloseTo(4608 * 600 / 1e6, 9); expect(s.estimatedReplacementCost).toBe(std.estimatedReplacementCost);
  });

  it('超過 12,000 片時回傳中英文提示，剛好 12,000 片可以套用', () => {
    const { ok, errors } = validatePlantConfig({ ...PLANT_PRESETS.large, arraysPerIsland: 8 }); expect(ok).toBe(false); expect(errors).toHaveLength(1);
    expect(errors[0].zh).toContain('12,000 片'); expect(hasCJK(errors[0].zh)).toBe(true); expect(errors[0].en).toContain('12,000 panels'); expect(hasCJK(errors[0].en)).toBe(false);
    expect(() => derivePlantSummary({ ...PLANT_PRESETS.large, arraysPerIsland: 8 })).toThrow(RangeError); expect(validatePlantConfig(PLANT_PRESETS.large)).toMatchObject({ ok: true, errors: [] });
  });
});

describe('v4.0 第 3 輪：編輯器介面', () => {
  it('五個分頁依序排列，三個範本與五組欄位都在案場頁', () => {
    expect([...html.matchAll(/role="tab" id="t-(\w+)" data-t="(\w+)"/g)].map(m => [m[1], m[2]])).toEqual(['inc', 'plt', 'ast', 'scn', 'res'].map(k => [k, k]));
    expect([...pane.matchAll(/data-p="(\w+)"/g)].map(m => m[1])).toEqual(Object.keys(PLANT_PRESETS));
  });

  it.each(FIELDS)('%s 的滑桿與數值欄位範圍都等於 PLANT_LIMITS，並選得到標準值', k => {
    const { min, max, step = 1 } = PLANT_LIMITS[k], v = PLANT_PRESETS.standard[k]; expect((v - min) % step).toBe(0);
    for (const id of ['bn', 'br']) expect(pane).toMatch(new RegExp(`id="${id}-${k}"[^>]*data-b="${k}" min="${min}" max="${max}" step="${step}" value="${v}"`));
    expect(pane).toContain(`for="bn-${k}"`);
  });

  it('只有套用與還原會重建案場', () => {
    expect(app.match(/\brebuild\(/g)).toHaveLength(1); expect(app.match(/applyDraft\(\)/g)).toHaveLength(2);
    const edit = app.slice(app.indexOf('function draftEdit'), app.indexOf('const applyDraft')); expect(edit).not.toMatch(/rebuild/);
  });

  it('案場頁的靜態文字與動態文字都有英文', () => {
    const found = [...pane.matchAll(/>([^<>]+)</g), ...pane.matchAll(/aria-label="([^"]+)"/g)].map(m => m[1].trim()).filter(hasCJK); expect(found.length).toBeGreaterThan(30); found.forEach(english);
    for (const s of ['案場', '小型範本', '標準範本', '大型範本', '自訂配置', '草稿尚未套用', '草稿與目前案場相同', '不適用']) english(s);
    expect(english('15,360 / 12,000 片')).toBe('15,360 of 12,000 panels');
    expect(english('目前套用：4 座浮島、4,608 片、2.53 MWp，重置成本 NT$ 105,139,800')).toBe('Applied plant: 4 islands, 4,608 modules, 2.53 MWp. Replacement cost NT$ 105,139,800');
    expect(english('案場已重建：1 座浮島、24 片、0.01 MWp。')).toBe('Plant rebuilt: 1 island, 24 modules, 0.01 MWp.');
  });
});

describe('v4.0 第 3 輪：全景標籤互不重疊', () => {
  // 字寬以 13px 字級估算並略為放寬：全形字 13px、半形字 7px，左右內距共 16px。瀏覽器測試另外核對實際的方塊
  const width = s => [...s].reduce((n, c) => n + (hasCJK(c) ? 13 : 7), 16);
  const layout = (cfg, W, H, l) => {
    const p = buildPlant(cfg), [pos, at] = cameraPresets(p, W / H).all, cam = new THREE.PerspectiveCamera(FOV, W / H, 1, 20000); cam.position.set(...pos); cam.lookAt(...at); cam.updateMatrixWorld(true);
    const items = sceneLabels(p).filter(q => q.s || q.g).map(q => { const v = new THREE.Vector3(...q.p).project(cam); return { t: q.t, x: (v.x + 1) * W / 2, y: (1 - v.y) * H / 2 - 12, w: width(tr(q.t, l)) }; });
    return spreadLabels(items).map((o, i) => ({ ...items[i], ...o, cx: items[i].x + o.dx, b: items[i].y - o.up }));
  };
  const clear = (a, b) => Math.abs(a.cx - b.cx) >= (a.w + b.w) / 2 + LABEL_GAP - .01 || Math.abs(a.b - b.b) >= LABEL_H + LABEL_GAP - .01;
  const DESK = [1440 - 352 - 384, 900]; // 桌機 1440x900 扣除左右面板後的 3D 畫面

  it.each(['zh', 'en'])('大型 10 座浮島，桌機全景（%s）：維修碼頭與 PV Station 1 完全分開，其他標籤也不重疊', l => {
    const L = layout(PLANT_PRESETS.large, ...DESK, l), of = t => L.find(q => q.t === t), dock = of('維修碼頭'), pv = of('PV Station 1'); expect(L).toHaveLength(15);
    expect(clear(dock, pv)).toBe(true); expect(Math.hypot(dock.cx - pv.cx, dock.b - pv.b)).toBeGreaterThanOrEqual(LABEL_H + LABEL_GAP - .01);
    L.forEach((a, i) => L.slice(i + 1).forEach(b => expect(clear(a, b), `${a.t} 與 ${b.t}`).toBe(true)));
    for (const q of L) expect(Math.abs(q.dx), q.t).toBeLessThanOrEqual(q.w / 2 - 8); // 引線仍在標籤下緣，指向原錨點
  });

  it.each([1, 2, 4])('大型案場配 %i 座電站時也不重疊', n => {
    for (const l of ['zh', 'en']) { const L = layout({ ...PLANT_PRESETS.large, pvStations: n }, ...DESK, l); L.forEach((a, i) => L.slice(i + 1).forEach(b => expect(clear(a, b), `${l} ${a.t} 與 ${b.t}`).toBe(true))); }
  });

  it.each(['small', 'standard'])('%s 案場原本就沒有重疊，桌機全景的標籤位置完全不變', k => {
    for (const l of ['zh', 'en']) for (const q of layout(PLANT_PRESETS[k], ...DESK, l)) expect([q.t, q.dx, q.up]).toEqual([q.t, 0, 0]);
  });

  it('錨點完全相同的標籤也會分開，單一標籤維持原位', () => {
    expect(spreadLabels([])).toEqual([]); expect(spreadLabels([{ x: 5, y: 9, w: 60 }])).toEqual([{ dx: 0, up: 0 }]);
    const same = Array.from({ length: 4 }, () => ({ x: 100, y: 200, w: 80 })), o = spreadLabels(same).map((q, i) => ({ w: same[i].w, cx: 100 + q.dx, b: 200 - q.up })); o.forEach((a, i) => o.slice(i + 1).forEach(b => expect(clear(a, b)).toBe(true)));
  });
});
