import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assetSet, cost } from '../assets.js';
import { claim, DEFAULTS } from '../claims.js';
import { briefing, cmpRows, plantLines, record, reportAmounts, snapshot, toCSV, toJSON } from '../export.js';
import { fixP, INC, OBJ } from '../fields.js';
import { hasCJK, setLang } from '../i18n.js';
import { buildPlant, PLANT_PRESETS } from '../plant.js';
import { pages } from '../report.js';
import { Sim } from '../sim.js';

const { small, large } = PLANT_PRESETS;
const minimum = { islands: 1, arraysPerIsland: 1, panelsPerArray: 24, invertersPerArray: 1, pvStations: 1 };
const custom = { islands: 7, arraysPerIsland: 4, panelsPerArray: 120, invertersPerArray: 2, pvStations: 2 };
const incidents = Object.keys(INC).filter(k => k !== 'look');
const winds = Array.from({ length: 11 }, (_, i) => 20 + 5 * i);
const fmt = n => n.toLocaleString('en-US');
const bad = /NaN|Infinity|undefined|4,608|2\.53 MWp/;
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); setLang('zh'); });

function target(site) {
  const id = site.MODS - 1, { x, z } = site.blocks.at(-1);
  return { kind: 'module', id, name: site.modName(id), x, y: .7, z };
}
function run(site, inc, A = assetSet()) {
  const sim = new Sim(A, site), p = fixP(inc, {});
  if (inc === 'impactInc') {
    const o = OBJ.find(row => row[0] === p.obj);
    Object.assign(p, { mode: o[4], shape: o[5], name: o[1].slice(0, -2) });
  }
  sim.start(inc, p, target(site)); sim.run();
  return sim;
}
function check(sim) {
  const result = claim(sim, DEFAULTS), { pd, bi, dims: d } = result;
  const valid = v => typeof v === 'number' ? Number.isFinite(v) && v >= 0 : !v || typeof v !== 'object' || Object.values(v).every(valid);
  expect(sim.done && valid(result)).toBe(true);
  expect([d.confirmed.amount, d.suspected.modules, d.exposure.value, d.electrical.kw].every(Number.isFinite)).toBe(true);
  expect(d.confirmed.modules + d.suspected.modules).toBeLessThanOrEqual(sim.plant.MODS);
  expect(d.exposure.value).toBeLessThanOrEqual(d.replacement);
  expect(d.electrical.kw).toBeLessThanOrEqual(d.electrical.plantKw + 1e-8);
  expect(d.electrical.strings).toBeLessThanOrEqual(sim.plant.UNITS);
  expect(pd.gross).toBe(cost(sim).t);
  expect(pd.net + pd.applied).toBe(pd.gross);
  expect(bi.net + bi.waiting).toBe(bi.gross);
  expect(bi.unavailableKw).toBe(d.electrical.kw);
  expect(JSON.stringify([sim.events, sim.facts, sim.verdict])).not.toMatch(/NaN|Infinity|undefined/);
  return d;
}
let workerMessage;
for (const cfg of [large, minimum, custom]) describe(`${cfg.islands} 座浮島極限壓測`, () => {
  const site = buildPlant(cfg), A = assetSet();
  if (cfg === custom) A.module.price = 8765;
  it.each(incidents)('%s 四維與理賠金額', inc => {
    expect(incidents).toHaveLength(11);
    check(run(site, inc, A));
  });
  it('風速曲線 Worker 逐點核對 20 到 70 m/s', async () => {
    const points = [], original = Sim.prototype.run;
    vi.spyOn(Sim.prototype, 'run').mockImplementation(function () {
      original.call(this);
      const d = check(this);
      expect(this.plant.config).toEqual(cfg);
      expect(this.A.module.price).toBe(A.module.price);
      points.push({ id: 1, v: this.P.wind, d: d.confirmed.direct, c: d.confirmed.consequential, off: d.electrical.strings });
    });
    const post = vi.fn();
    vi.stubGlobal('postMessage', post);
    if (!workerMessage) {
      vi.stubGlobal('onmessage', null);
      await import('../curve.js');
      workerMessage = globalThis.onmessage;
    }
    workerMessage({ data: { id: 1, winds, plant: cfg, A, T: target(site), P: fixP('typhoonInc', {}) } });
    expect(points.map(p => p.v)).toEqual(winds);
    expect(post.mock.calls.map(([point]) => point)).toEqual(points);
  });
});

async function print(R, l) {
  setLang(l);
  const g = { measureText: s => ({ width: s.length * 12 }), fillText() {}, fillRect() {} };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) });
  const result = await pages({ ...reportAmounts(R, l), date: '', inc: '', where: '', pct: '', off: '', notice: '', disclaimer: '',
    dims: [], claim: [], claimNet: [], advice: { cols: [], rows: [] }, cond: [], log: [], facts: [], assets: [] });
  return result.text.join('\n');
}
for (const [cfg, panels, capacity, inv] of [[small, 1920, '1.056', 8], [large, 12000, '6.60', 100], [custom, 3360, '1.848', 56]]) {
  it.each(['zh-TW', 'en'])(`${panels} 片改價後的報告、簡報、JSON、CSV 與比較基準 %s`, async l => {
    const site = buildPlant(cfg), sim = run(site, 'impactInc'), old = cost(sim).t;
    sim.A.module.price = 8765; sim.A.inv.price = 432100;
    const R = record(sim, DEFAULTS, '2026/12/26'), a = snapshot(sim);
    const replacement = site.summary.estimatedReplacementCost + panels * (8765 - 5500) + inv * (432100 - 380000);
    const j = JSON.parse(toJSON(R, l)), csv = toCSV(R, l), brief = briefing(R, l), report = await print(R, l);
    expect(j.language).toBe(l);
    expect(j.plantConfig).toEqual(cfg);
    expect(j.plantSummary).toEqual(j.plant);
    expect(j.plant).toMatchObject({ totalPanels: panels, mwp: +capacity, inverters: inv, pvStations: cfg.pvStations, estimatedReplacementCost: replacement });
    expect(j.assets.reduce((sum, row) => sum + row.amount, 0)).toBe(replacement);
    for (const v of [j.dimensions.confirmedDamage.grossPd, j.dimensions.suspectedPending.modules, j.dimensions.incidentExposure.replacementValue,
      j.dimensions.electricalUnavailability.capacityKwp]) expect(v).toBeGreaterThan(0);
    const modules = j.pd.lines.find(r => r.id === 'module');
    expect(modules.quantity).toBeGreaterThan(0);
    expect(modules.amount).toBe(modules.quantity * 8765);
    expect(report).toContain('8,765 | ' + fmt(modules.amount));
    expect(j.pd.gross).toBe(old + modules.quantity * (8765 - 5500));
    for (const [id, count, unitPrice] of [['module', panels, 8765], ['inv', inv, 432100]]) {
      expect(j.assets).toContainEqual(expect.objectContaining({ id, count, unitPrice, amount: count * unitPrice }));
      expect(csv).toContain(`,${count * unitPrice},NT$,${count} × ${unitPrice}`);
    }
    for (const v of [`,${panels},`, `,${+capacity},MWp,`, `,${replacement},NT$,`, `,${j.pd.gross},NT$,`]) expect(csv).toContain(v);
    expect(csv).toContain(l === 'en' ? `Plant,Islands,${cfg.islands},` : `案場,浮島,${cfg.islands},`);
    sim.A.module.price++;
    const b = snapshot(sim), rows = cmpRows(a, b, l);
    expect(a.A.module.price).toBe(8765);
    expect(rows[0].slice(1)).toEqual([fmt(j.pd.gross), fmt(j.pd.gross + modules.quantity), '+' + fmt(modules.quantity)]);
    expect(rows[3].slice(1)).toEqual([fmt(replacement), fmt(replacement + panels), '+' + fmt(panels)]);
    for (const text of [brief, report, plantLines(a, l).join('\n')]) {
      for (const v of [l === 'en' ? `${cfg.islands} islands` : `${cfg.islands} 座浮島`, fmt(panels), capacity + ' MWp', fmt(replacement), '8,765', '432,100', fmt(panels * 8765), fmt(inv * 432100)]) expect(text).toContain(v);
    }
    for (const text of [brief, report]) expect(text).toContain(fmt(j.pd.gross));
    expect([brief, report, csv, JSON.stringify([j, a, rows])].join('\n')).not.toMatch(bad);
    if (l === 'en') expect(hasCJK(brief + report + csv + rows.flat().join(''))).toBe(false);
  });
}
it('零單價與超過一兆元的毛 PD', () => {
  const sim = run(buildPlant(large), 'hailInc');
  sim.mod.fill(1);
  for (const item of Object.values(sim.A)) item.price = 0;
  expect(check(sim).exposure.pct).toBe(0);
  sim.A.module.price = 1e9;
  expect(check(sim).confirmed.amount).toBe(12e12);
});

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
it('從頁面遞迴追蹤本機模組、動態載入、Worker 與縮圖', () => {
  const sw = read('sw.js'), html = read('index.html');
  expect(+sw.match(/CACHE = 'fpv-offline-v(\d+)'/)[1]).toBeGreaterThanOrEqual(8);
  const files = sw.match(/FILES = \[([^\]]+)\]/)[1].split("'").filter((_, i) => i % 2);
  const { imports } = JSON.parse(html.match(/<script type="importmap">(.+?)<\/script>/s)[1]);
  const seen = new Set(['./', 'index.html']);
  function visit(spec, from = 'index.html') {
    const alias = Object.keys(imports).find(k => k === spec || k.endsWith('/') && spec.startsWith(k));
    const file = alias ? join('.', imports[alias] + spec.slice(alias.length)) : join(dirname(from), spec);
    if (seen.has(file)) return;
    seen.add(file);
    expect(files, from).toContain(file);
    if (!file.endsWith('.js')) return;
    for (const m of read(file).matchAll(/\b(?:from\s+|import\s*\(?\s*|new URL\(\s*)['"]([^'"]+)['"]/g)) visit(m[1], file);
  }
  for (const m of html.matchAll(/<(?:script|img|link|meta property="og:image")[^>]*?\s(?:src|href|content)="([^"]+)"/g)) if (!m[1].startsWith('data:')) visit(m[1]);
  expect([...seen].sort()).toEqual(files.sort());
});
