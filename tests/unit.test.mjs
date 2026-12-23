// 不可破壞保護網（單元層）：案場規模、11 種事故、物理核心、畫質規格與離線靜態檢查
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { cost } from '../assets.js';
import { INC, OBJ, fixP } from '../fields.js';
import { BLOCKS, ISL, MODS, UNITS, bid, blocks, lines, pins } from '../plant.js';
import { Sim } from '../sim.js';
import { QUALITY, View, wave } from '../view.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = f => readFileSync(ROOT + f, 'utf8');
const APP = ['app.js', 'assets.js', 'curve.js', 'fields.js', 'plant.js', 'report.js', 'sim.js', 'view.js'];
const INCIDENTS = ['typhoonInc', 'fireInc', 'impactInc', 'hailInc', 'quakeInc', 'mooringInc', 'cableInc', 'lightningInc', 'stationInc', 'theftInc', 'drawInc'];

const MID = bid(2, 2, 8) * 12 + 3; // 浮島 C 中央的模組
const target = () => { const b = blocks[MID / 12 | 0]; return { kind: 'module', id: MID, name: '測試模組', x: b.x, y: .7, z: b.z }; };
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

describe('離線與零建置', () => {
  const html = read('index.html'), sw = read('sw.js');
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
    const root = readdirSync(ROOT).filter(f => f.endsWith('.js') && f !== 'sw.js');
    expect(cached).toEqual(expect.arrayContaining(root)); // 新增模組時不可漏列
  });
  it('沒有前端建置步驟，也沒有執行期相依套件', () => {
    const p = JSON.parse(read('package.json'));
    expect(p.scripts.build).toBeUndefined();
    expect(p.dependencies).toBeUndefined();
    expect(html).toContain('<script type="module" src="app.js"></script>');
  });
});

describe('臺灣繁體中文', () => {
  const FILES = ['index.html', ...APP, 'sw.js', 'README.md', 'PROJECT_NOTES.md', 'vitest.config.mjs', 'playwright.config.mjs', 'tests/unit.test.mjs', 'tests/e2e.spec.mjs', 'tests/static-server.mjs', '.github/workflows/ci.yml'];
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
});
