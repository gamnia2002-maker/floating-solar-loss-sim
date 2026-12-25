// 不可破壞保護網（瀏覽器層）：Chromium 與 SwiftShader WebGL 實際載入、操作與離線重載
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { startServer } from './static-server.mjs';

const TIERS = { high: [2, 2048, 1], balanced: [1.5, 1024, .75], low: [1, 512, .4] };
const INCIDENTS = ['typhoonInc', 'fireInc', 'impactInc', 'hailInc', 'quakeInc', 'mooringInc', 'cableInc', 'lightningInc', 'stationInc', 'theftInc', 'drawInc'];
const MID = (2 * 96 + 8 * 6 + 2) * 12 + 3; // 浮島 C 中央的模組
const wait = ms => ms * (process.env.CI ? 2 : 1); // 與 playwright.config.mjs 相同的倍率，只延長最長等待時間

let server, problems, external;
test.beforeEach(async ({ context, page }) => {
  server = await startServer(); problems = []; external = [];
  context.on('request', r => { const u = r.url(); if (!u.startsWith(server.url) && !/^(data|blob):/.test(u)) external.push(u); });
  page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', e => problems.push(String(e)));
});
test.afterEach(async () => {
  await server.close();
  expect(external, '外部網路請求').toEqual([]);
  expect(problems, 'console 與 page 錯誤').toEqual([]);
});

const ready = page => page.waitForFunction(() => window.__fpvDebug && !document.getElementById('boot') && window.__fpv.view.fc > 1, null, { timeout: wait(120000) });
// tier 有值時先寫入偏好，讓與畫質無關的測試用省電檔加速
async function open(page, tier) {
  if (tier) await page.addInitScript(t => { if (!localStorage.getItem('fpv-quality')) localStorage.setItem('fpv-quality', t); }, tier);
  await page.goto(server.url, { waitUntil: 'domcontentloaded' }); await ready(page);
}
const debug = page => page.evaluate(() => ({ ...window.__fpvDebug, shadowMapActual: window.__fpv.view.sun.shadow.map?.width ?? 0, fire: window.__fpv.view.fl.intensity, steps: window.__fpv.sim.steps, camPos: window.__fpvDebug.camPos.map(v => +v.toFixed(3)) }));
const fireAt = (page, inc, T) => page.evaluate(([inc, T, MID]) => {
  const { sim, set, fire } = window.__fpv; set(inc); const [x, z] = sim.mpos(MID);
  fire(T || { kind: 'module', id: MID, name: 'C-26 第 4 片', x, y: .7, z });
}, [inc, T, MID]);
const started = (page, inc) => expect.poll(async () => { const d = await debug(page); return d.simInc === inc && d.steps > 0; }).toBe(true);
const NORTH = { kind: 'water', name: '浮島 A 北側水面', x: -52, y: 0, z: -72 };
const NOTE = { zh: '各維度獨立呈現，不可直接相加', en: 'Each dimension is reported independently and must not be summed.' };
const DISCLAIMER = { zh: '示範假設參數，不代表實際保險賠款', en: 'Illustrative assumptions only; not actual insurance indemnity.' };
const finished = async (page, inc) => { await fireAt(page, inc); await expect.poll(async () => { const d = await debug(page); return d.simInc === inc && d.simDone && !d.simPlaying; }, { timeout: wait(120000) }).toBe(true); };
// 頁面上殘留的中日韓文字，包含收合區塊、對話框與無障礙標籤
const leftover = page => page.evaluate(() => {
  const re = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/, out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (re.test(n.data) && !['STYLE', 'SCRIPT'].includes(n.parentNode.tagName)) out.push(n.data.trim());
  for (const e of document.querySelectorAll('[aria-label],[placeholder]')) for (const a of ['aria-label', 'placeholder']) if (re.test(e.getAttribute(a) || '')) out.push(e.getAttribute(a)); return out;
});
// 頁面與目前可見的面板都沒有水平溢出，標題列與工具列不重疊
async function tidy(page) {
  expect(await page.evaluate(() => { const r = document.documentElement; return [r.scrollWidth - r.clientWidth, ...[...document.querySelectorAll('.pane')].filter(p => p.checkVisibility()).map(p => p.scrollWidth - p.clientWidth)].filter(v => v > 0); }), '水平溢出').toEqual([]);
  const [a, b] = [await page.locator('#head').boundingBox(), await page.locator('#cams').boundingBox()];
  expect(a.x + a.width <= b.x || a.y + a.height <= b.y, '標題列與工具列重疊').toBe(true);
}

test.describe('桌機 1440x900', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('載入完成，預設高畫質，零外部請求', async ({ page }) => {
    await open(page);
    await expect.poll(async () => (await debug(page)).shadowMapActual).toBe(2048);
    expect(await debug(page)).toMatchObject({ quality: 'high', dpr: 1, particleScale: 1, shadowsEnabled: true, fireLightPresent: true, simInc: null, simPlaying: false, islands: 4, panels: 4608, incidents: 11 });
    await expect(page.locator('#grab')).toBeHidden();
    await expect(page.locator('#offline-badge')).toHaveText('離線展示已就緒');
    await expect(page.locator('#offline-badge')).toBeVisible();
    const [head, cams] = [await page.locator('#head').boundingBox(), await page.locator('#cams').boundingBox()];
    expect(head.x + head.width).toBeLessThanOrEqual(cams.x);
  });

  test('11 種事故按鈕與檢視模式都可切換', async ({ page }) => {
    await open(page, 'low');
    expect(await page.locator('#inc button').evaluateAll(b => b.map(x => x.dataset.k).sort())).toEqual(['look', ...INCIDENTS].sort());
    for (const k of INCIDENTS) {
      const b = page.locator(`#inc button[data-k="${k}"]`); await b.click();
      await expect(b).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#desc')).not.toBeEmpty();
      await expect(page.locator('#prm .f').first()).toBeVisible();
    }
  });

  test('點模組觸發火災，切換三段畫質都保留陰影與火光', async ({ page }) => {
    await open(page, 'low');
    await page.click('#inc button[data-k="fireInc"]');
    const at = await page.evaluate(id => { const { sim, view } = window.__fpv, [x, z] = sim.mpos(id), p = view.tmp.clone().set(x, .62, z).project(view.cam), r = document.getElementById('cv').getBoundingClientRect(); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; }, MID);
    await expect(async () => { await page.mouse.click(...at); await expect.poll(async () => (await debug(page)).simPlaying, { timeout: 5000 }).toBe(true); }).toPass({ timeout: wait(60000) });
    await started(page, 'fireInc');
    await page.click('#pause');
    const before = await debug(page); expect(before.fire).toBeGreaterThan(0);

    for (const t of ['high', 'balanced', 'low']) {
      await page.click(`#qual [data-q="${t}"]`);
      await expect(page.locator(`#qual [data-q="${t}"]`)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => (await debug(page)).shadowMapActual).toBe(TIERS[t][1]);
      const d = await debug(page);
      expect(d).toMatchObject({ quality: t, shadowMapSize: TIERS[t][1], particleScale: TIERS[t][2], shadowsEnabled: true, fireLightPresent: true, simInc: 'fireInc', simPlaying: true, steps: before.steps, camPos: before.camPos });
      expect(d.fire).toBeGreaterThan(0);
      expect(await page.evaluate(() => localStorage.getItem('fpv-quality'))).toBe(t);
    }
  });

  test('墜落物從 46 m 落下並砸壞模組', async ({ page }) => {
    await open(page, 'low');
    await fireAt(page, 'impactInc');
    // 從起點到終點的高度差固定為 46 m，落地後物件留在目標上
    expect(await page.evaluate(() => { const { objA, obj } = window.__fpv.view; objA.f(0); return obj.position.y; })).toBeCloseTo(46.85, 1);
    await expect.poll(() => page.evaluate(() => window.__fpv.view.obj.position.y)).toBeLessThan(1);
    await expect.poll(async () => { const d = await debug(page); return d.simInc === 'impactInc' && d.simDone; }, { timeout: wait(120000) }).toBe(true);
    expect(await page.evaluate(() => 4608 - window.__fpv.sim.counts()[0])).toBeGreaterThan(0);
  });

  test('颱風 5 倍速：波浪起伏、斜雨與浮台翻覆', async ({ page }) => {
    await open(page, 'low');
    const y = () => page.evaluate(() => window.__fpv.view.blkData[1]);
    const y0 = await y(); await expect.poll(y).not.toBe(y0);
    await page.evaluate(() => { window.__fpv.P.typhoonInc.wind = 60; });
    await fireAt(page, 'typhoonInc', { kind: 'water', name: '浮島 A 北側水面', x: -52, y: 0, z: -72 });
    await page.click('#spd'); await expect(page.locator('#spd')).toHaveText('5 倍速');
    await expect.poll(() => page.evaluate(() => window.__fpv.view.rain.visible)).toBe(true);
    expect(await page.evaluate(() => window.__fpv.view.rain.material.uniforms.wind.value.length())).toBeGreaterThan(.5);
    await expect.poll(() => page.evaluate(() => window.__fpv.sim.flip.filter(v => v > .5).length), { timeout: wait(200000) }).toBeGreaterThan(0);
    expect((await debug(page)).shadowsEnabled).toBe(true);
  });

  test('預設晴朗午後，連續切換 20 次事故不洩漏環境貼圖', async ({ page }) => {
    test.setTimeout(wait(600000)); await page.setViewportSize({ width: 960, height: 600 }); // 縮小畫面，讓沒有 GPU 的環境也能在時限內跑完
    await page.addInitScript(() => { window.__lost = 0; addEventListener('webglcontextlost', () => window.__lost++, true); }); // 這個事件不會冒泡，用擷取階段監聽
    await open(page, 'low');
    expect(await debug(page)).toMatchObject({ atmosphereMode: 'clearAfternoon', waterShaderActive: true, skyShaderActive: true, activeEnvTargets: 1, pmremRebuilds: 1, pmremDisposals: 0 });
    const textures = () => page.evaluate(() => window.__fpv.view.r.info.memory.textures), modes = new Set(); let first = 0;
    for (let i = 0; i < 20; i++) {
      const before = await debug(page), inc = INCIDENTS[i % INCIDENTS.length];
      await fireAt(page, inc); modes.add((await debug(page)).atmosphereMode);
      await expect.poll(async () => (await debug(page)).pmremRebuilds, { message: `第 ${i + 1} 次切換 ${inc}` }).toBeGreaterThan(before.pmremRebuilds);
      const d = await debug(page); expect(d.activeEnvTargets).toBeLessThanOrEqual(1); expect(d.pmremDisposals).toBeGreaterThanOrEqual(Math.max(0, d.pmremRebuilds - 1));
      if (i === INCIDENTS.length - 1) first = await textures();
    }
    expect(modes.size).toBe(INCIDENTS.length); expect(modes.has('clearAfternoon')).toBe(false);
    expect(await textures()).toBeLessThanOrEqual(first + 3); // 第二輪之後 GPU 貼圖數量不再成長
    await page.locator('#reset').evaluate(e => e.click()); await expect.poll(async () => (await debug(page)).atmosphereMode).toBe('clearAfternoon');
    const d = await debug(page); expect(d).toMatchObject({ waterShaderActive: true, skyShaderActive: true, shadowsEnabled: true, fireLightPresent: true });
    expect(d.pmremRebuilds).toBeGreaterThan(20); expect(d.activeEnvTargets).toBeLessThanOrEqual(1); expect(d.pmremDisposals).toBeGreaterThanOrEqual(Math.max(0, d.pmremRebuilds - 1));
    expect(await page.evaluate(() => window.__lost)).toBe(0); expect(problems).toEqual([]);
  });

  test('設備資產共用快取，切換畫質不重複建立，著色器沒有錯誤', async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 600 }); await open(page, 'low'); const stats = async () => (await debug(page)).equipmentStats, first = await stats();
    expect(first).toMatchObject({ textures: 9, materials: 13, islands: 4, detail: false, disposed: false, siteDisposed: false, texturesDisposed: 0, materialsDisposed: 0, geometriesDisposed: 0, instances: { panels: 4608, loosePanels: 4608, pontoons: 4608, inverters: 16, acbs: 4, ropes: 160, buoys: 160, anchors: 160 } });
    for (const t of ['high', 'low']) {
      await page.locator(`#qual [data-q="${t}"]`).evaluate(e => e.click()); const n = await page.evaluate(() => window.__fpv.view.fc); await expect.poll(() => page.evaluate(() => window.__fpv.view.fc)).toBeGreaterThan(n + 1);
      expect(await stats()).toEqual({ ...first, detail: t === 'high' });
    }
    expect(await debug(page)).toMatchObject({ shadowsEnabled: true, fireLightPresent: true, waterShaderActive: true, skyShaderActive: true });
  });

  test('音效預設靜音，點擊後才建立 AudioContext，中英文標籤與狀態一致', async ({ page }) => {
    await open(page, 'low'); const snd = page.locator('#snd'), shows = async (text, on) => { await expect(snd).toHaveText(text); await expect(snd).toHaveAttribute('aria-pressed', String(on)); };
    const silent = { audioMuted: true, audioContextCreated: false, audioUnlocked: false, audioActiveLayers: [], audioDisposed: false }; expect(await debug(page)).toMatchObject(silent); await shows('音效關', false);
    await page.click('#lang [data-l="en"]'); await shows('Sound Off', false); await page.click('#lang [data-l="zh"]'); await shows('音效關', false);
    await fireAt(page, 'typhoonInc', NORTH); await started(page, 'typhoonInc'); expect(await debug(page)).toMatchObject(silent); // 觸發事故不會自行出聲

    await snd.click(); await shows('音效開', true); expect(await debug(page)).toMatchObject({ audioMuted: false, audioContextCreated: true, audioUnlocked: true });
    await expect.poll(async () => (await debug(page)).audioActiveLayers).toEqual(expect.arrayContaining(['wind', 'waves', 'rain']));
    await page.evaluate(() => { window.__ctx = window.__fpv.audio.ctx; }); await page.click('#lang [data-l="en"]'); await shows('Sound On', true); expect(await leftover(page)).toEqual([]); await tidy(page);
    await snd.click(); await shows('Sound Off', false); expect(await debug(page)).toMatchObject({ audioMuted: true, audioContextCreated: true, audioActiveLayers: [] });
    await snd.click(); await shows('Sound On', true); expect(await page.evaluate(() => window.__ctx === window.__fpv.audio.ctx)).toBe(true);
  });

  test('切換事故與重設後沒有殘留聲層與粒子，dispose 完整釋放', async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 600 }); await open(page, 'low'); await page.click('#snd');
    // 單發聲音很短，改為記錄曾經播放過的聲層
    await page.evaluate(() => { const a = window.__fpv.audio, play = a.play; window.__played = []; a.play = function (layer, parts) { window.__played.push(layer); return play.call(this, layer, parts); }; });
    const played = () => page.evaluate(() => window.__played), layers = async () => (await debug(page)).audioActiveLayers;
    await fireAt(page, 'lightningInc'); expect(await played()).toContain('thunder');
    await fireAt(page, 'hailInc'); await expect.poll(layers).toContain('hail'); await expect.poll(async () => (await debug(page)).effectsStats.live.water).toBeGreaterThan(0);
    await fireAt(page, 'impactInc'); await expect.poll(played).toContain('impact');
    await fireAt(page, 'fireInc'); await expect.poll(layers).toContain('fire'); await expect.poll(async () => { const { smoke, ember } = (await debug(page)).effectsStats.live; return smoke > 0 && ember > 0; }).toBe(true); expect(await layers()).not.toContain('hail');

    await page.locator('#reset').evaluate(e => e.click()); await expect.poll(layers).toEqual(['wind', 'waves']); await expect.poll(async () => (await debug(page)).effectsStats.live).toEqual({ water: 0, smoke: 0, ember: 0, debris: 0 });
    expect(await debug(page)).toMatchObject({ audioMuted: false, simInc: null, simPlaying: false, shadowsEnabled: true, fireLightPresent: true }); expect(problems).toEqual([]);
    await page.evaluate(() => { window.__stop = true; window.__fpv.view.dispose(); });
    expect(await page.evaluate(() => { const d = window.__fpvDebug; return [d.audioDisposed, d.audioMuted, d.audioContextCreated, d.audioActiveLayers, d.effectsStats.disposed]; })).toEqual([true, true, false, [], true]);
  });

  test('離線重載仍可完整運行', async ({ page, context }) => {
    await open(page, 'low');
    await expect(page.locator('#offline-badge')).toBeVisible();
    await context.setOffline(true); await server.close(); // 斷網並關閉伺服器，確定內容全部來自快取
    await page.reload({ waitUntil: 'domcontentloaded' }); await ready(page);
    await expect(page.locator('#offline-badge')).toBeVisible();
    expect(await debug(page)).toMatchObject({ islands: 4, panels: 4608, incidents: 11, shadowsEnabled: true });
    await fireAt(page, 'impactInc'); await started(page, 'impactInc');
    expect(await page.evaluate(async () => [typeof (await import(new URL('report.js', location.href).href)).pages, (await fetch('curve.js')).ok])).toEqual(['function', true]);
    expect(await page.evaluate(() => Promise.all(['./', 'advice.js', 'claims.js', 'export.js', 'i18n.js', 'report.js'].map(async f => (await fetch(f)).status)))).toEqual([200, 200, 200, 200, 200, 200]);
    // 斷網時雙語、試算與匯出內容一樣可用
    await expect.poll(async () => (await debug(page)).simDone, { timeout: wait(120000) }).toBe(true);
    await expect(page.locator('#dl li')).toHaveCount(4); await page.click('#lang [data-l="en"]'); await expect(page.locator('#dnote')).toHaveText(NOTE.en);
    expect(await page.evaluate(() => window.__fpv.exported('brief'))).toContain(DISCLAIMER.en);
  });

  test('算圖很慢時，直接看結果仍能很快算完', async ({ page }) => {
    await open(page, 'low');
    await fireAt(page, 'typhoonInc', NORTH); await started(page, 'typhoonInc');
    // 模擬沒有 GPU 的裝置：每幀多花 400 毫秒，並記錄計算耗時與幀數
    await page.evaluate(() => {
      const { view, sim } = window.__fpv, frame = view.frame, step = sim.step; window.__slow = { frames: 0, ms: 0 };
      view.frame = function (...a) { if (window.__fpvDebug.simPlaying) window.__slow.frames++; const t = performance.now(); while (performance.now() - t < 400); return frame.apply(this, a); };
      sim.step = function () { const t = performance.now(); step.call(this); window.__slow.ms += performance.now() - t; };
    });
    await page.click('#skip'); await expect.poll(async () => (await debug(page)).simPlaying, { timeout: wait(200000) }).toBe(false);
    const { frames, ms } = await page.evaluate(() => window.__slow); expect((await debug(page)).simDone).toBe(true);
    expect(frames).toBeLessThanOrEqual(Math.ceil(ms / 200) + 12); // 固定 45 毫秒時需要 ms / 45 幀；多出的 12 幀留給按下按鈕之前
  });

  test('中英文即時切換，不重設模擬、鏡頭與條件', async ({ page }) => {
    await open(page, 'low'); await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant-TW');
    await fireAt(page, 'typhoonInc', NORTH); await started(page, 'typhoonInc'); await page.click('#pause'); await expect(page.locator('#pause')).toHaveText('繼續');
    await page.evaluate(() => { window.__sim = window.__fpv.sim; }); const before = await debug(page), same = { simInc: 'typhoonInc', simPlaying: true, simDone: false, steps: before.steps, camPos: before.camPos };
    await page.click('#lang [data-l="en"]');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en'); await expect(page.locator('#lang [data-l="en"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#t-inc')).toHaveText('Incident'); await expect(page.locator('#inc [data-k="typhoonInc"]')).toHaveText('Typhoon'); await expect(page.locator('#pause')).toHaveText('Resume'); await expect(page.locator('#dnote')).toHaveText(NOTE.en); await expect(page.locator('#cdis')).toHaveText(DISCLAIMER.en);
    await expect(page.locator('#offline-badge')).toHaveText('Offline ready'); await expect(page.locator('#qual [data-q="high"]')).toHaveText('High');
    expect(await debug(page)).toMatchObject({ ...same, lang: 'en' }); expect(await page.evaluate(() => window.__sim === window.__fpv.sim)).toBe(true);
    expect(await leftover(page)).toEqual([]); await tidy(page);
    for (const k of INCIDENTS) { await page.click(`#inc button[data-k="${k}"]`); expect(await leftover(page), k).toEqual([]); }
    for (const t of ['ast', 'scn', 'inc']) { await page.click(`#t-${t}`); await tidy(page); }
    await page.click('#lang [data-l="zh"]'); await expect(page.locator('#t-inc')).toHaveText('事故'); await expect(page.locator('#dnote')).toHaveText(`${NOTE.zh}。`);
    expect(await debug(page)).toMatchObject({ ...same, lang: 'zh' }); await tidy(page);
    await page.click('#lang [data-l="en"]'); await page.reload({ waitUntil: 'domcontentloaded' }); await ready(page); await expect(page.locator('#t-inc')).toHaveText('Incident'); expect(await leftover(page)).toEqual([]);
  });

  test('四維損失面板，自負額與 BI 即時重算且沒有負數', async ({ page }) => {
    await open(page, 'low'); await finished(page, 'impactInc');
    await expect(page.locator('#dl li b')).toHaveText(['明確受損', '疑似待檢測', '事故暴露', '電氣不可用']); await expect(page.locator('#dnote')).toHaveText(`${NOTE.zh}。`); await expect(page.locator('#cdis')).toHaveText(`${DISCLAIMER.zh}。`);
    for (const v of ['loss', 'mitigation', 'evidence']) await expect(page.locator(`#advice ul[data-v="${v}"] li`)).toHaveCount(3);
    const before = await debug(page), gross = await page.evaluate(() => JSON.parse(window.__fpv.exported('json')).pd.gross), dims = await page.locator('#dl').textContent(), net = page.locator('#cpd tr.net td').last(), bi = page.locator('#cbi tr.net td').last(), nt = v => `NT$ ${v.toLocaleString('en-US')}`;
    const set = async (k, v) => { await page.fill(`#c-${k}`, v); await page.press(`#c-${k}`, 'Tab'); };
    expect(gross).toBeGreaterThan(1000);
    await page.fill('#c-dedFixed', '1000'); await expect(net).toHaveText(nt(gross - 1000)); // 輸入當下就重算
    await set('dedFixed', '999999999999'); await expect(net).toHaveText('NT$ 0');
    await set('dedFixed', '-500'); await expect(page.locator('#c-dedFixed')).toHaveValue('0'); await expect(net).toHaveText(nt(gross));
    await set('dedFixed', ''); await expect(page.locator('#c-dedFixed')).toHaveValue('0'); await expect(net).toHaveText(nt(gross));
    await page.selectOption('#c-dedMode', 'pct'); await expect(page.locator('#f-fixed')).toBeHidden(); await set('dedPct', '50'); await expect(net).toHaveText(nt(Math.round(gross - gross / 2)));
    await set('dedPct', '400'); await expect(page.locator('#c-dedPct')).toHaveValue('100'); await expect(net).toHaveText('NT$ 0');
    await set('repairDays', '30'); await set('waitDays', '7'); await set('dailyRevenue', '2000'); await expect(bi).toHaveText('NT$ 46,000');
    await set('waitDays', '99'); await expect(bi).toHaveText('NT$ 0');
    await page.click('#cauto'); await expect(page.locator('#cauto')).toBeHidden(); expect(await page.locator('#claim').textContent()).not.toMatch(/NaN|Infinity|-\d/);
    expect(await page.locator('#dl').textContent()).toBe(dims); expect(await debug(page)).toMatchObject({ simDone: true, steps: before.steps, camPos: before.camPos }); await tidy(page);
    await page.reload({ waitUntil: 'domcontentloaded' }); await ready(page); await finished(page, 'impactInc'); await expect(page.locator('#c-dedMode')).toHaveValue('pct'); await expect(page.locator('#c-waitDays')).toHaveValue('99'); // 參數會保留
  });

  test('一鍵複製簡報摘要，沒有權限時可手動複製', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(server.url).origin });
    await open(page, 'low'); await finished(page, 'impactInc');
    for (const [l, done, words] of [['zh', '已複製', ['明確受損', '電氣不可用', '淨 PD', '淨 BI', '等待期']], ['en', 'Copied', ['Confirmed Damage', 'Electrical Unavailability', 'Net PD', 'Net BI', 'Waiting period']]]) {
      await page.click(`#lang [data-l="${l}"]`); await page.click('#copy'); await expect(page.locator('#copy')).toHaveText(done);
      const t = await page.evaluate(() => navigator.clipboard.readText()); for (const w of [...words, NOTE[l], DISCLAIMER[l], 'Gary Chen']) expect(t).toContain(w); expect(t).not.toMatch(/[\u2013\u2014\u2015\u2e3a\u2e3b]/);
    }
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); document.execCommand = () => false; });
    await page.click('#copy'); await expect(page.locator('#dt')).toBeVisible(); expect(await page.locator('#dtx').inputValue()).toBe(await page.evaluate(() => window.__fpv.exported('brief')));
    expect(await page.evaluate(() => { const e = document.getElementById('dtx'); return e.selectionEnd - e.selectionStart === e.value.length; })).toBe(true); await page.click('#dtc'); await expect(page.locator('#dt')).toBeHidden();
  });

  test('JSON 與 CSV 匯出，以及中英文可列印報告', async ({ page }) => {
    await open(page, 'low'); await finished(page, 'impactInc');
    const grab = async id => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(id)]); return [d.suggestedFilename(), await readFile(await d.path())]; };
    for (const [l, inc, four, tables] of [['zh', '硬物撞擊', '四維損失分類', ['損防建議', '緊急減損措施', '理賠蒐證重點', '淨 PD', '淨 BI']], ['en', 'Impact', 'Four loss dimensions', ['Loss Control', 'Emergency Mitigation', 'Claims Evidence Checklist', 'Net PD', 'Net BI']]]) {
      await page.click(`#lang [data-l="${l}"]`);
      const [jn, jb] = await grab('#xjson'), j = JSON.parse(jb.toString('utf8')); expect(jn).toMatch(/\.json$/); expect(jn).toContain(inc);
      expect(j).toMatchObject({ language: l === 'en' ? 'en' : 'zh-TW', author: 'Gary Chen', incident: { code: 'impactInc' }, dimensions: { additive: false, notice: NOTE }, disclaimer: DISCLAIMER }); expect(j.advice.zh.loss).toHaveLength(3);
      const [cn, cb] = await grab('#xcsv'); expect(cn).toMatch(/\.csv$/); expect([...cb.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); expect(cb.toString('utf8')).toContain(NOTE[l]); expect(cb.toString('utf8')).toContain('\r\n');
      await page.click('#report'); await expect(page.locator('#rmsg')).toHaveText(l === 'en' ? /^\d+ pages\.$/ : /^共 \d+ 頁。$/);
      const t = (await page.locator('#rp .sr').allTextContents()).join('\n'); for (const w of [four, NOTE[l], DISCLAIMER[l], 'Gary Chen', ...tables]) expect(t).toContain(w); if (l === 'en') expect(t).not.toMatch(/[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/);
      expect(await page.locator('#rp img').count()).toBeGreaterThan(1); await expect(page.locator('#dpdf')).toBeEnabled(); await page.click('#rc');
    }
  });
});

test.describe('v4.0 Round 2 動態 3D 案場重建', () => {
  test.use({ viewport: { width: 960, height: 600 } });
  const SIZE = { small: { islands: 2, panels: 1920, inverters: 8, stations: 1 }, standard: { islands: 4, panels: 4608, inverters: 16, stations: 1 }, large: { islands: 10, panels: 12000, inverters: 100, stations: 3 } };
  // 至少再畫三幀，讓新的網格、交流電纜與陰影都送上 GPU
  const drawn = async page => { const n = await page.evaluate(() => window.__fpv.view.fc); await expect.poll(() => page.evaluate(() => window.__fpv.view.fc), { timeout: wait(180000) }).toBeGreaterThan(n + 2); };
  const rebuild = async (page, input) => { const r = await page.evaluate(c => window.__fpv.rebuildPlant(c), input); await drawn(page); return r; };
  const memory = page => page.evaluate(() => window.__fpvDebug.memory);

  test('小型、標準與大型依序重建，數量、鏡頭與介面一致', async ({ page }) => {
    test.setTimeout(wait(600000)); await open(page, 'low'); expect(await debug(page)).toMatchObject(SIZE.standard); await page.evaluate(() => { window.__page = 1; });
    for (const [k, cap] of [['small', '2 座浮島、1,920 片、1.06 MWp'], ['standard', '4 座浮島、4,608 片、2.53 MWp'], ['large', '10 座浮島、12,000 片、6.60 MWp']]) {
      const r = await rebuild(page, k); expect(r).toMatchObject({ clamped: false, warnings: [], summary: { totalPanels: SIZE[k].panels, inverters: SIZE[k].inverters, pvStations: SIZE[k].stations } });
      expect(await debug(page), k).toMatchObject({ ...SIZE[k], simInc: null, simPlaying: false, shadowsEnabled: true, fireLightPresent: true, waterShaderActive: true, skyShaderActive: true, equipmentStats: { islands: SIZE[k].islands, instances: { panels: SIZE[k].panels, inverters: SIZE[k].inverters } } });
      await expect(page.locator('#cap')).toHaveText(cap);
      const names = (await page.locator('#lab span').allTextContents()).filter(t => /^浮島 [A-J]$/.test(t)); expect(names).toEqual([...'ABCDEFGHIJ'].slice(0, SIZE[k].islands).map(c => `浮島 ${c}`));
      // 每座浮島與每座電站的角落都在畫面內
      const worst = await page.evaluate(() => {
        const { plant: p, view } = window.__fpv, pts = []; for (const I of p.ISL) for (const x of [-p.HW, p.HW]) for (const z of [-p.HD, p.HD]) pts.push([I.x + x, 0, I.z + z]);
        for (const S of p.stations) for (const x of [-p.PAD.hx, p.PAD.hx]) for (const z of [-p.PAD.hz, p.PAD.hz]) pts.push([S.hv.x + 10 + x, p.GY, p.PAD.z + z]);
        return Math.max(...pts.map(q => { const v = view.tmp.clone().set(...q).project(view.cam); return Math.max(Math.abs(v.x), Math.abs(v.y)); }));
      }); expect(worst, k).toBeLessThanOrEqual(1);
      expect(problems, k).toEqual([]);
    }
    await page.locator('#lang [data-l="en"]').evaluate(e => e.click()); await expect(page.locator('#cap')).toHaveText('10 islands, 12,000 modules, 6.60 MWp');
    expect((await page.locator('#lab span').allTextContents()).filter(t => /^Island [A-J]$/.test(t))).toHaveLength(10); expect(await leftover(page)).toEqual([]);
    // 無效輸入不影響目前的案場，全程沒有重新載入頁面
    expect(await page.evaluate(() => { try { window.__fpv.rebuildPlant('huge'); return ''; } catch (e) { return e.name; } })).toBe('RangeError'); expect(await debug(page)).toMatchObject(SIZE.large); expect(await page.evaluate(() => window.__page)).toBe(1);
  });

  test('大型案場重建後，颱風與火災照常演出', async ({ page }) => {
    test.setTimeout(wait(600000)); await open(page, 'low'); await rebuild(page, 'large');
    await page.evaluate(() => { const { plant: p, set, fire } = window.__fpv, I = p.ISL[0]; set('typhoonInc'); fire({ kind: 'water', name: '浮島 A 北側水面', x: I.x, y: 0, z: I.z - p.HD - 2 }); });
    await started(page, 'typhoonInc'); await expect.poll(() => page.evaluate(() => window.__fpv.view.rain.visible), { timeout: wait(180000) }).toBe(true);
    await expect.poll(async () => (await debug(page)).effectsStats.live.water, { timeout: wait(180000) }).toBeGreaterThan(0); expect(await page.evaluate(() => window.__fpv.view.r.shadowMap.enabled)).toBe(true); expect(problems).toEqual([]);

    await page.evaluate(() => { const { plant: p, set, fire } = window.__fpv, b = p.bid(9, 1, 12), id = b * 12 + 3, B = p.blocks[b]; set('fireInc'); fire({ kind: 'module', id, name: p.modName(id), x: B.x, y: .7, z: B.z }); });
    await started(page, 'fireInc'); await expect.poll(async () => (await debug(page)).fire, { timeout: wait(180000) }).toBeGreaterThan(0);
    // 火光落在第 10 座浮島，不是標準案場的位置
    const near = await page.evaluate(() => { const { plant: p, view: { fl } } = window.__fpv, I = p.ISL[9]; return [Math.abs(fl.position.x - I.x) <= p.HW + 5, Math.abs(fl.position.z - I.z) <= p.HD + 5]; }); expect(near).toEqual([true, true]);
    expect(await debug(page)).toMatchObject({ ...SIZE.large, shadowsEnabled: true, fireLightPresent: true }); expect(await page.evaluate(() => window.__fpv.view.r.shadowMap.enabled)).toBe(true); expect(problems).toEqual([]);
  });

  test('反覆重建不洩漏 GPU 幾何與貼圖', async ({ page }) => {
    test.setTimeout(wait(900000)); await open(page, 'low'); await drawn(page); const first = await memory(page), seen = { standard: first }, log = [['初次載入', first]];
    for (const k of ['small', 'standard', 'large', 'standard', 'small', 'standard']) { await rebuild(page, k); const m = await memory(page); log.push([k, m]); seen[k] ??= m; }
    for (const [k, m] of log) console.log(`[GPU 記憶體] ${k}：geometries ${m.geometries}，textures ${m.textures}`);
    for (const [k, m] of log.slice(1)) expect(m, k).toEqual(seen[k]); // 同一種案場每次都相同，最後的標準案場等於初次載入
    expect(log.at(-1)[1]).toEqual(first); expect((await debug(page)).equipmentStats).toMatchObject({ texturesDisposed: 0, materialsDisposed: 0, geometriesDisposed: 0 }); // 共用資產沒有被釋放
  });
});

// ---- v4.0 第 3 輪：自訂案場編輯器 ----
const FIELDS = ['islands', 'arraysPerIsland', 'panelsPerArray', 'invertersPerArray', 'pvStations'];
const PRESETS = { small: [2, 4, 240, 1, 1], standard: [4, 4, 288, 1, 1], large: [10, 5, 240, 2, 3] };
const LIMIT = { zh: '全場模組不得超過 12,000 片。', en: 'The plant cannot exceed 12,000 panels.' };
const draftOf = page => page.evaluate(F => F.map(k => { const n = +document.getElementById(`bn-${k}`).value, r = +document.getElementById(`br-${k}`).value; return n === r ? n : [n, r]; }), FIELDS);
// 以目前的資產單價另外計算預期成本，與畫面上的文字比對
const expected = (page, c) => page.evaluate(async ([F, c]) => { const { derivePlantSummary } = await import(new URL('plant.js', location.href).href); return 'NT$ ' + Math.round(derivePlantSummary(Object.fromEntries(F.map((k, i) => [k, c[i]])), window.__fpv.A).estimatedReplacementCost).toLocaleString(); }, [FIELDS, c]);
// 記住目前的案場與 3D 群組。物件沒有更換就代表沒有重建
const keep = page => page.evaluate(() => { window.__kept = [window.__fpv.plant, window.__fpv.view.land, window.__fpv.sim]; });
const kept = page => page.evaluate(() => [window.__fpv.plant, window.__fpv.view.land, window.__fpv.sim].every((v, i) => v === window.__kept[i]));
const slide = (page, k, v) => page.locator(`#br-${k}`).evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, String(v));

test.describe('v4.0 Round 3 自訂案場編輯器：桌機 1440x900', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('v4.0 Round 3 範本、滑桿與上限只改草稿，不重建 3D', async ({ page }) => {
    test.setTimeout(wait(400000)); await open(page, 'low'); await keep(page); await page.click('#t-plt'); await expect(page.locator('#p-plt')).toBeVisible(); await tidy(page);
    expect(await draftOf(page)).toEqual(PRESETS.standard); await expect(page.locator('#bpre [data-p="standard"]')).toHaveAttribute('aria-pressed', 'true'); await expect(page.locator('#bst')).toHaveText('草稿與目前案場相同');
    for (const [k, panels] of [['small', '1,920'], ['large', '12,000'], ['standard', '4,608']]) {
      await page.click(`#bpre [data-p="${k}"]`); expect(await draftOf(page), k).toEqual(PRESETS[k]); await expect(page.locator('#bpan')).toHaveText(`${panels} / 12,000 片`); await expect(page.locator('#bpre [aria-pressed="true"]')).toHaveCount(1); await expect(page.locator(`#bpre [data-p="${k}"]`)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#bst')).toHaveText(k === 'standard' ? '草稿與目前案場相同' : '草稿尚未套用'); await expect(page.locator('#bcost')).toHaveText(await expected(page, PRESETS[k])); await expect(page.locator('#bgo')).toBeEnabled();
    }
    // 滑桿與數值欄位雙向同步，鍵盤一次移動一個步進
    await slide(page, 'islands', 6); await expect(page.locator('#bn-islands')).toHaveValue('6'); await expect(page.locator('#bmode')).toHaveText('自訂配置'); await expect(page.locator('#bpre [aria-pressed="true"]')).toHaveCount(0);
    await page.fill('#bn-arraysPerIsland', '3'); await expect(page.locator('#br-arraysPerIsland')).toHaveValue('3');
    await page.focus('#br-panelsPerArray'); await page.keyboard.press('ArrowRight'); await expect(page.locator('#bn-panelsPerArray')).toHaveValue('300');
    await page.fill('#bn-panelsPerArray', '9999'); await page.press('#bn-panelsPerArray', 'Tab'); await expect(page.locator('#bn-panelsPerArray')).toHaveValue('576'); await page.fill('#bn-pvStations', ''); await page.press('#bn-pvStations', 'Tab'); await expect(page.locator('#bn-pvStations')).toHaveValue('1');
    // 6 × 3 × 576 = 10,368 片可以套用，8 座浮島則超過上限
    await expect(page.locator('#berr')).toBeHidden(); await expect(page.locator('#bgo')).toBeEnabled(); await slide(page, 'islands', 8);
    for (const l of ['zh', 'en']) {
      await page.click(`#lang [data-l="${l}"]`); await expect(page.locator('#berr')).toBeVisible(); await expect(page.locator('#berr')).toHaveText(LIMIT[l]); await expect(page.locator('#bgo')).toBeDisabled(); await expect(page.locator('#bbar')).toHaveClass(/over/);
      expect(await draftOf(page)).toEqual([8, 3, 576, 1, 1]); await tidy(page); if (l === 'en') expect(await leftover(page)).toEqual([]);
    }
    await page.click('#lang [data-l="zh"]'); expect(await kept(page)).toBe(true); expect(await debug(page)).toMatchObject({ islands: 4, panels: 4608 });
    await page.click('#bstd'); expect(await draftOf(page)).toEqual(PRESETS.standard); await expect(page.locator('#berr')).toBeHidden(); await expect(page.locator('#bgo')).toBeEnabled(); expect(await kept(page)).toBe(true); // 已是標準案場，只同步草稿
  });

  test('v4.0 Round 3 套用重建、資產單價連動、新案場事故與還原標準案場', async ({ page }) => {
    test.setTimeout(wait(600000)); await open(page, 'low'); await finished(page, 'impactInc'); await expect(page.locator('#body')).toBeVisible();
    await page.click('#t-plt'); await page.click('#bpre [data-p="small"]'); expect(await debug(page)).toMatchObject({ simInc: 'impactInc', panels: 4608 });
    await page.click('#bgo'); await expect.poll(async () => (await debug(page)).panels).toBe(1920); expect(await debug(page)).toMatchObject({ islands: 2, simInc: null, simPlaying: false, equipmentStats: { instances: { panels: 1920 } } });
    await expect(page.locator('#cap')).toHaveText('2 座浮島、1,920 片、1.06 MWp'); await expect(page.locator('#bst')).toHaveText('草稿與目前案場相同'); await expect(page.locator('#body')).toBeHidden(); await expect(page.locator('#rt')).toHaveText('尚未發生事故');
    // 草稿改為標準，已套用的仍是小型：兩邊的成本都隨單價變動
    await page.click('#bpre [data-p="standard"]'); await page.click('#t-ast'); await expect(page.locator('#a1')).toHaveText('1.06 MWp'); const old = [await page.locator('#a2').textContent(), await page.locator('#bcost').textContent(), await page.locator('#bnow').textContent()];
    await page.click('#d-module summary'); await page.fill('#a-module-price', '9000'); const now = [await page.locator('#a2').textContent(), await page.locator('#bcost').textContent(), await page.locator('#bnow').textContent()]; now.forEach((t, i) => expect(t).not.toBe(old[i]));
    expect(now[1]).toBe(await expected(page, PRESETS.standard)); expect(now[2]).toContain(await expected(page, PRESETS.small)); await page.click('#sets [data-s="pro"]'); expect(await page.locator('#bcost').textContent()).toBe(await expected(page, PRESETS.standard)); expect((await debug(page)).panels).toBe(1920);
    // 新案場的事故有非零損失
    await page.evaluate(() => { const { plant: p, set, fire } = window.__fpv, b = p.bid(1, 1, 5), id = b * 12 + 3, B = p.blocks[b]; set('impactInc'); fire({ kind: 'module', id, name: p.modName(id), x: B.x, y: .7, z: B.z }); });
    await expect.poll(async () => { const d = await debug(page); return d.simInc === 'impactInc' && d.simDone && !d.simPlaying; }, { timeout: wait(120000) }).toBe(true); expect(await page.evaluate(() => JSON.parse(window.__fpv.exported('json')).pd.gross)).toBeGreaterThan(0); await expect(page.locator('#sum')).not.toHaveText('NT$ 0');
    await page.click('#t-plt'); await page.click('#bstd'); await expect.poll(async () => (await debug(page)).panels).toBe(4608); expect(await debug(page)).toMatchObject({ islands: 4, stations: 1, simInc: null }); expect(await draftOf(page)).toEqual(PRESETS.standard); await expect(page.locator('#cap')).toHaveText(/^4 座浮島、4,608 片/);
  });

  test('v4.0 Round 3 大型案場全景：維修碼頭與 PV Station 1 的標籤不重疊', async ({ page }) => {
    test.setTimeout(wait(600000)); await open(page, 'low'); await page.click('#t-plt'); await page.click('#bpre [data-p="large"]'); await page.click('#bgo'); await expect.poll(async () => (await debug(page)).panels).toBe(12000);
    for (const [l, a, b] of [['zh', '維修碼頭', 'PV Station 1'], ['en', 'Service dock', 'PV Station 1']]) {
      await page.locator(`#lang [data-l="${l}"]`).click(); const n = await page.evaluate(() => window.__fpv.view.fc); await expect.poll(() => page.evaluate(() => window.__fpv.view.fc), { timeout: wait(180000) }).toBeGreaterThan(n + 2);
      const boxes = await page.locator('#lab span').evaluateAll(s => s.filter(e => e.style.display !== 'none').map(e => { const r = e.getBoundingClientRect(); return [e.textContent, r.left, r.top, r.right, r.bottom]; })); const names = boxes.map(q => q[0]); expect(names).toContain(a); expect(names).toContain(b);
      const hit = boxes.flatMap((p, i) => boxes.slice(i + 1).filter(q => p[1] < q[3] && q[1] < p[3] && p[2] < q[4] && q[2] < p[4]).map(q => `${p[0]} / ${q[0]}`)); expect(hit, l).toEqual([]);
    }
  });
});

test.describe('v4.0 Round 3 自訂案場編輯器：iPhone 390x844', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

  test('v4.0 Round 3 抽屜內操作範本、滑桿與套用，切換語系不破版也不重設', async ({ page }) => {
    test.setTimeout(wait(600000)); await open(page, 'low'); await expect(page.locator('#panel')).toHaveAttribute('data-snap', 'peek'); expect((await page.locator('#stage').boundingBox()).height / 844).toBeGreaterThan(.88);
    await page.tap('#t-plt'); await expect(page.locator('#panel')).toHaveAttribute('data-snap', 'half'); await expect(page.locator('#p-plt')).toBeVisible(); await page.tap('#grab'); await expect(page.locator('#panel')).toHaveAttribute('data-snap', 'full'); await expect.poll(() => page.locator('#panel').evaluate(e => e.getBoundingClientRect().height)).toBeGreaterThan(780);
    const fits = async () => {
      await tidy(page); const tabs = await page.locator('#tabs button').evaluateAll(b => b.map(e => { const r = e.getBoundingClientRect(); return [r.top, r.height, e.scrollWidth - e.clientWidth, r.right]; })); expect(tabs).toHaveLength(5);
      for (const [top, h, extra, right] of tabs) { expect(top).toBe(tabs[0][0]); expect(h).toBeGreaterThanOrEqual(44); expect(h).toBeLessThan(52); expect(extra).toBeLessThanOrEqual(0); expect(right).toBeLessThanOrEqual(390.5); }
      expect(await page.evaluate(() => [...document.querySelectorAll('#p-plt *')].filter(e => e.checkVisibility()).map(e => [e.id || e.tagName, e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.left < -.5 || r.right > innerWidth + .5)).map(([n]) => n))).toEqual([]);
      for (const h of await page.locator('#p-plt button, #p-plt input[type=number]').evaluateAll(b => b.map(e => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44); await expect(page.locator('#bgo')).toBeInViewport({ ratio: .95 });
    };
    await fits(); await keep(page); await page.tap('#bpre [data-p="large"]'); await slide(page, 'islands', 3); await slide(page, 'pvStations', 2); expect(await draftOf(page)).toEqual([3, 5, 240, 2, 2]); expect(await kept(page)).toBe(true);
    await page.tap('#bgo'); await expect.poll(async () => (await debug(page)).panels).toBe(3600); expect(await debug(page)).toMatchObject({ islands: 3, stations: 2, inverters: 30 });
    await keep(page); await slide(page, 'arraysPerIsland', 6); // 留下一份尚未套用的草稿
    for (const [l, state] of [['en', 'Draft not applied yet'], ['zh', '草稿尚未套用']]) {
      // 抽屜全開時工具列有一部分被蓋住，直接觸發按鈕的點擊事件
      await page.locator(`#lang [data-l="${l}"]`).evaluate(e => e.click()); await expect(page.locator('#bst')).toHaveText(state); await fits(); expect(await draftOf(page)).toEqual([3, 6, 240, 2, 2]); expect(await kept(page)).toBe(true); if (l === 'en') expect(await leftover(page)).toEqual([]);
    }
    await page.tap('#bstd'); await expect.poll(async () => (await debug(page)).panels).toBe(4608); expect(await draftOf(page)).toEqual(PRESETS.standard); await expect(page.locator('#panel')).toHaveAttribute('data-t', 'plt');
  });
});

for (const [width, height] of [[390, 844], [375, 667]]) test.describe(`iPhone ${width}x${height}`, () => {
  test.use({ viewport: { width, height }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

  const panel = page => page.locator('#panel');
  const tall = page => panel(page).evaluate(e => e.getBoundingClientRect().height);
  const PEEK = 81, HALF = height * .48, FULL = height - 54;
  async function at(page, snap) {
    await expect(panel(page)).toHaveAttribute('data-snap', snap);
    await expect(page.locator('#grab')).toHaveAttribute('aria-expanded', String(snap !== 'peek'));
    await expect.poll(async () => Math.abs(await tall(page) - { peek: PEEK, half: HALF, full: FULL }[snap])).toBeLessThan(2);
  }
  // 真實觸控拖曳，結尾停頓以避免被視為甩動
  async function swipe(page, x, y, dy) {
    const c = await page.context().newCDPSession(page), send = (type, p) => c.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x, y: p }] : [] });
    await send('touchStart', y); for (let i = 1; i <= 8; i++) { await send('touchMove', y + dy * i / 8); await page.waitForTimeout(30); }
    await page.waitForTimeout(150); await send('touchEnd'); await c.detach();
  }
  const dragGrab = async (page, dy) => { const b = await page.locator('#grab').boundingBox(); await swipe(page, width / 2, b.y + b.height / 2, dy); };

  test('預設收合，3D 占滿主畫面，點握把依序展開三段', async ({ page }) => {
    await open(page, 'low');
    await at(page, 'peek');
    const stage = await page.locator('#stage').boundingBox(); expect(stage.height / height).toBeGreaterThan(.88);
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, [width / 2, height / 2])).toBe('cv');
    for (const q of Object.keys(TIERS)) await expect(page.locator(`#qual [data-q="${q}"]`)).toBeInViewport();
    for (const s of ['half', 'full', 'peek']) { await page.tap('#grab'); await at(page, s); }
    await page.tap('#t-ast'); await at(page, 'half'); await expect(page.locator('#p-ast')).toBeVisible();
  });

  test('預設平衡畫質，三段 DPR 正確且重載後保留選擇', async ({ page }) => {
    await open(page);
    expect(await debug(page)).toMatchObject({ quality: 'balanced', dpr: 1.5, shadowMapSize: 1024 });
    for (const t of ['high', 'low']) { await page.tap(`#qual [data-q="${t}"]`); await expect.poll(async () => { const d = await debug(page); return [d.dpr, d.shadowMapActual, d.particleScale]; }).toEqual(TIERS[t]); }
    await page.reload({ waitUntil: 'domcontentloaded' }); await ready(page);
    expect((await debug(page)).quality).toBe('low');
  });

  test('音效鈕在工具列完整可見，中英文開關都不換行、不重疊、不溢出', async ({ page }) => {
    await open(page, 'low'); await at(page, 'peek'); expect(await debug(page)).toMatchObject({ audioMuted: true, audioContextCreated: false });
    for (const [l, off, on] of [['zh', '音效關', '音效開'], ['en', 'Sound Off', 'Sound On']]) {
      await page.tap(`#lang [data-l="${l}"]`);
      for (const [text, pressed] of [[off, 'false'], [on, 'true'], [off, 'false']]) {
        await expect(page.locator('#snd')).toHaveText(text); await expect(page.locator('#snd')).toHaveAttribute('aria-pressed', pressed); await tidy(page);
        const boxes = await page.locator('#lang .g, #qual .g, #snd').evaluateAll(b => b.map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })); expect(boxes).toHaveLength(6);
        boxes.forEach((a, i) => { expect(a[0]).toBeGreaterThanOrEqual(0); expect(a[2]).toBeLessThanOrEqual(width); expect(a[3] - a[1]).toBeGreaterThanOrEqual(44); expect(a[3] - a[1]).toBeLessThan(50); boxes.slice(i + 1).forEach(b => expect(a[2] <= b[0] + .5 || b[2] <= a[0] + .5).toBe(true)); });
        await page.tap('#snd');
      }
      await page.tap('#snd'); await expect(page.locator('#snd')).toHaveText(off);
    }
    expect(await debug(page)).toMatchObject({ audioMuted: true, audioContextCreated: true, audioActiveLayers: [] }); expect((await page.locator('#stage').boundingBox()).height / height).toBeGreaterThan(.88);
  });

  test('雙語、四維損失與試算在手機不破版，也不重設模擬', async ({ page }) => {
    await open(page, 'low'); await at(page, 'peek'); await tidy(page);
    for (const l of ['zh', 'en']) await expect(page.locator(`#lang [data-l="${l}"]`)).toBeInViewport({ ratio: .95 });
    await page.tap('#lang [data-l="en"]'); await expect(page.locator('#t-res')).toHaveText('Results'); await tidy(page); expect(await leftover(page)).toEqual([]);
    for (const q of Object.keys(TIERS)) await expect(page.locator(`#qual [data-q="${q}"]`)).toBeInViewport({ ratio: .95 });
    await finished(page, 'impactInc'); await at(page, 'half'); await page.tap('#grab'); await at(page, 'full');
    await page.evaluate(() => { window.__sim = window.__fpv.sim; }); const before = await debug(page), same = { simInc: 'impactInc', simDone: true, steps: before.steps, camPos: before.camPos };
    for (const l of ['zh', 'en']) {
      // 抽屜全開時工具列仍有一部分在標題列下方，直接觸發按鈕的點擊事件即可驗證切換結果
      await page.locator(`#lang [data-l="${l}"]`).evaluate(e => e.click()); await expect(page.locator('#dnote')).toHaveText(l === 'en' ? NOTE.en : `${NOTE.zh}。`); await at(page, 'full'); await tidy(page);
      await expect(page.locator('#dl li')).toHaveCount(4); expect(await debug(page)).toMatchObject({ ...same, lang: l }); expect(await page.evaluate(() => window.__sim === window.__fpv.sim)).toBe(true);
      // 結果頁的每個可見元件都在螢幕寬度內，按鈕高度足以觸控，也不互相重疊
      expect(await page.evaluate(() => [...document.querySelectorAll('#res *')].filter(e => e.checkVisibility() && !e.closest('svg')).map(e => [e.id || e.className || e.tagName, e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.left < -.5 || r.right > innerWidth + .5)).map(([n]) => n))).toEqual([]);
      const boxes = await page.locator('#acts button').evaluateAll(b => b.map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
      boxes.forEach((a, i) => { expect(a[3] - a[1]).toBeGreaterThanOrEqual(44); boxes.slice(i + 1).forEach(b => expect(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]).toBe(true)); });
    }
    await page.fill('#c-dedFixed', '999999999999'); await expect(page.locator('#cpd tr.net td').last()).toHaveText('NT$ 0'); await page.fill('#c-waitDays', '9999'); await expect(page.locator('#cbi tr.net td').last()).toHaveText('NT$ 0');
    expect(await debug(page)).toMatchObject(same); await page.reload({ waitUntil: 'domcontentloaded' }); await ready(page); await expect(page.locator('#t-res')).toHaveText('Results');
  });

  test('拖曳抽屜不影響 3D 手勢、鏡頭與模擬進度', async ({ page }) => {
    await open(page, 'low');
    await fireAt(page, 'typhoonInc', { kind: 'water', name: '浮島 A 北側水面', x: -52, y: 0, z: -72 }); await started(page, 'typhoonInc');
    await page.tap('#pause'); await expect(page.locator('#pause')).toHaveText('繼續');
    await page.evaluate(() => {
      window.__hits = 0; const hit = () => window.__hits++, cv = document.getElementById('cv');
      for (const t of ['pointerdown', 'pointermove', 'touchstart', 'wheel', 'click']) { cv.addEventListener(t, hit); document.addEventListener(t, hit); }
      window.__fpv.view.ctl.addEventListener('start', hit); window.__sim = window.__fpv.sim;
    });
    const before = await debug(page);
    await dragGrab(page, -(HALF - PEEK)); await at(page, 'half');
    const pane = await page.locator('#p-inc').boundingBox(); await swipe(page, width / 2, pane.y + pane.height * .7, -120);
    await page.tap('#t-ast'); await page.locator('#p-ast').evaluate(e => e.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 200 })));
    await dragGrab(page, -(FULL - HALF)); await at(page, 'full');
    await dragGrab(page, FULL - PEEK); await at(page, 'peek');
    const same = { simInc: 'typhoonInc', simPlaying: true, simDone: false, steps: before.steps, camPos: before.camPos };
    expect(await debug(page)).toMatchObject(same);
    expect(await page.evaluate(() => [window.__hits, window.__sim === window.__fpv.sim])).toEqual([0, true]);

    // 繼續後從原進度往下算；算完後開關抽屜，結果與鏡頭不變
    await page.tap('#pause'); await expect.poll(async () => (await debug(page)).steps).toBeGreaterThan(before.steps);
    await page.tap('#skip'); await expect.poll(async () => (await debug(page)).simPlaying, { timeout: wait(200000) }).toBe(false);
    await at(page, 'half'); const done = await debug(page), sum = await page.locator('#sum').textContent();
    for (const s of ['full', 'peek', 'half']) { await page.tap('#grab'); await at(page, s); }
    expect(await debug(page)).toMatchObject({ simInc: 'typhoonInc', simDone: true, steps: done.steps, camPos: before.camPos });
    expect(await page.locator('#sum').textContent()).toBe(sum);
  });
});

test.describe('v4.0 Round 4 極限壓測與匯出回歸', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.beforeEach(async ({ page }) => {
    test.setTimeout(wait(720000));
    await page.addInitScript(() => {
      window.addEventListener('webglcontextlost', () => { window.__lost = true; }, true);
    });
  });
  const applyLarge = async page => {
    await page.click('#bpre [data-p="large"]');
    await page.click('#bgo');
    await expect(page.locator('#cap')).toHaveText('10 座浮島、12,000 片、6.60 MWp', { timeout: wait(180000) });
    expect(await debug(page)).toMatchObject({ islands: 10, panels: 12000, inverters: 100, stations: 3, audioMuted: true });
  };
  const incident = async page => {
    // 取最後一座浮島的落點，避免使用標準案場的固定編號。
    await page.evaluate(() => {
      const { plant, set, fire } = window.__fpv, id = plant.MODS - 1, { x, z } = plant.blocks.at(-1);
      set('impactInc'); fire({ kind: 'module', id, name: plant.modName(id), x, y: .7, z });
      document.getElementById('skip').click();
    });
    await expect.poll(async () => {
      const d = await debug(page);
      return d.simInc === 'impactInc' && d.simDone && !d.simPlaying;
    }, { timeout: wait(240000) }).toBe(true);
    await expect(page.locator('#dl li')).toHaveCount(4);
    await expect(page.locator('#dl')).not.toContainText(/NaN|Infinity|[-−]\d/);
    expect(await page.evaluate(() => !window.__lost && !window.__fpv.view.r.getContext().isContextLost())).toBe(true);
  };
  test('桌機 1440x900 大型案場改價、雙語報告與比較基準', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(server.url).origin });
    await open(page, 'low'); await page.click('#t-plt'); await applyLarge(page);
    const original = (await debug(page)).plant.estimatedReplacementCost;
    await page.click('#t-ast'); await page.click('#d-module summary'); await page.fill('#a-module-price', '8765');
    await incident(page);
    await page.click('#base');
    const grab = async id => {
      const [d] = await Promise.all([page.waitForEvent('download'), page.click(id)]);
      return readFile(await d.path(), 'utf8');
    };
    const fmt = v => v.toLocaleString('en-US'), replacement = original + 12000 * (8765 - 5500);
    for (const l of ['zh', 'en']) {
      await page.click(`#lang [data-l="${l}"]`);
      const json = await grab('#xjson'), csv = await grab('#xcsv'), j = JSON.parse(json), d = j.dimensions;
      expect(j.language).toBe(l === 'en' ? 'en' : 'zh-TW');
      expect(j.plantConfig).toEqual(Object.fromEntries(FIELDS.map((k, i) => [k, PRESETS.large[i]])));
      expect(j.plantSummary).toMatchObject({ totalPanels: 12000, mwp: 6.6, inverters: 100, pvStations: 3, estimatedReplacementCost: replacement });
      expect(j.assets.find(a => a.id === 'module')).toMatchObject({ count: 12000, unitPrice: 8765, amount: 105180000 });
      const row = j.pd.lines.find(a => a.id === 'module');
      expect(row.amount).toBe(row.quantity * 8765);
      for (const v of [d.confirmedDamage.grossPd, d.suspectedPending.modules, d.incidentExposure.replacementValue, d.electricalUnavailability.capacityKwp]) expect(v).toBeGreaterThan(0);
      for (const value of [l === 'en' ? 'Plant,Islands,10,' : '案場,浮島,10,', ',12000,', ',6.6,MWp,', ',105180000,NT$,12000 × 8765', `,${replacement},NT$,`, `,${j.pd.gross},NT$,`]) expect(csv).toContain(value);
      await page.click('#copy');
      await expect(page.locator('#copy')).toHaveText(l === 'en' ? 'Copied' : '已複製');
      const brief = await page.evaluate(() => navigator.clipboard.readText());
      await page.click('#report'); await expect(page.locator('#dpdf')).toBeEnabled({ timeout: wait(180000) });
      const report = (await page.locator('#rp .sr').allTextContents()).join('\n');
      await page.click('#rc');
      const baseline = await page.locator('#cname').innerText();
      for (const output of [brief, report, baseline]) {
        for (const v of [l === 'en' ? '10 islands' : '10 座浮島', '12,000', '6.60 MWp', '8,765', '105,180,000', fmt(replacement)]) expect(output).toContain(v);
      }
      for (const output of [brief, report]) expect(output).toContain(fmt(j.pd.gross));
      expect([brief, report, baseline, json, csv].join('\n')).not.toMatch(/NaN|Infinity|undefined|4,608|2\.53 MWp/);
      // 事故完成後只改單價，保留原基準並立即重算差額。
      await page.fill('#a-module-price', '8766');
      await expect(page.locator('#cdiff')).toContainText('8,765');
      await expect(page.locator('#cdiff')).toContainText('8,766');
      await expect(page.locator('#ctab tr').nth(1).locator('td')).toHaveText([/.+/, fmt(j.pd.gross), fmt(j.pd.gross + row.quantity), '+' + fmt(row.quantity)]);
      await expect(page.locator('#ctab')).toContainText('+12,000');
      await page.fill('#a-module-price', '8765');
    }
  });

  test.describe('iPhone 390x844', () => {
    test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    test('抽屜套用大型案場並完成事故，無水平溢出', async ({ page }) => {
      await open(page, 'low'); await page.tap('#t-plt'); await page.tap('#grab');
      await expect(page.locator('#panel')).toHaveAttribute('data-snap', 'full');
      await applyLarge(page); await tidy(page);
      await incident(page); await expect(page.locator('#panel')).toHaveAttribute('data-snap', 'half');
      await expect(page.locator('#sum')).not.toHaveText('NT$ 0'); await tidy(page);
    });
  });

  test('離線快取完整，斷網重載可套用自訂案場與執行事故', async ({ page, context }) => {
    await open(page, 'low'); await expect(page.locator('#offline-badge')).toBeVisible();
    const sw = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
    const files = [...sw.match(/FILES = \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
    await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/sw.js'));
    expect(await page.evaluate(async files => {
      const cache = await caches.open('fpv-offline-v8');
      const ok = await Promise.all(files.map(async f => (await cache.match(f))?.ok));
      return files.filter((_, i) => !ok[i]);
    }, files)).toEqual([]);
    await context.setOffline(true); await server.close();
    await page.reload({ waitUntil: 'domcontentloaded' }); await ready(page);
    await expect(page.locator('#offline-badge')).toBeVisible();
    await page.click('#t-plt');
    for (const [i, value] of [7, 4, 120, 2, 2].entries()) await slide(page, FIELDS[i], value);
    await page.click('#bgo'); expect(await debug(page)).toMatchObject({ islands: 7, panels: 3360, stations: 2 });
    await incident(page);
    expect(await page.evaluate(() => JSON.parse(window.__fpv.exported('json')).pd.gross)).toBeGreaterThan(0);
  });
});
