// 不可破壞保護網（瀏覽器層）：Chromium 與 SwiftShader WebGL 實際載入、操作與離線重載
import { expect, test } from '@playwright/test';
import { startServer } from './static-server.mjs';

const TIERS = { high: [2, 2048, 1], balanced: [1.5, 1024, .75], low: [1, 512, .4] };
const INCIDENTS = ['typhoonInc', 'fireInc', 'impactInc', 'hailInc', 'quakeInc', 'mooringInc', 'cableInc', 'lightningInc', 'stationInc', 'theftInc', 'drawInc'];
const MID = (2 * 96 + 8 * 6 + 2) * 12 + 3; // 浮島 C 中央的模組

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

const ready = page => page.waitForFunction(() => window.__fpvDebug && !document.getElementById('boot') && window.__fpv.view.fc > 1, null, { timeout: 120000 });
// tier 有值時先寫入偏好，讓與畫質無關的測試用省電檔加速
async function open(page, tier) {
  if (tier) await page.addInitScript(t => { if (!localStorage.getItem('fpv-quality')) localStorage.setItem('fpv-quality', t); }, tier);
  await page.goto(server.url, { waitUntil: 'domcontentloaded' }); await ready(page);
}
const debug = page => page.evaluate(() => ({ ...window.__fpvDebug, shadowMapActual: window.__fpv.view.sun.shadow.map?.width ?? 0, fire: window.__fpv.view.fl.intensity, steps: window.__fpv.sim.steps, camPos: window.__fpvDebug.camPos.map(v => +v.toFixed(3)) }));
const fireAt = (page, inc, T) => page.evaluate(([inc, T, MID]) => {
  const { sim, set, fire } = window.__fpv; set(inc); const [x, z] = sim.mpos(MID);
  fire(T || { kind: 'module', id: MID, name: '測試模組', x, y: .7, z });
}, [inc, T, MID]);
const started = (page, inc) => expect.poll(async () => { const d = await debug(page); return d.simInc === inc && d.steps > 0; }).toBe(true);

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
    await expect(async () => { await page.mouse.click(...at); await expect.poll(async () => (await debug(page)).simPlaying, { timeout: 5000 }).toBe(true); }).toPass({ timeout: 60000 });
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
    await expect.poll(async () => { const d = await debug(page); return d.simInc === 'impactInc' && d.simDone; }, { timeout: 120000 }).toBe(true);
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
    await expect.poll(() => page.evaluate(() => window.__fpv.sim.flip.filter(v => v > .5).length), { timeout: 200000 }).toBeGreaterThan(0);
    expect((await debug(page)).shadowsEnabled).toBe(true);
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
    await page.tap('#skip'); await expect.poll(async () => (await debug(page)).simPlaying, { timeout: 200000 }).toBe(false);
    await at(page, 'half'); const done = await debug(page), sum = await page.locator('#sum').textContent();
    for (const s of ['full', 'peek', 'half']) { await page.tap('#grab'); await at(page, s); }
    expect(await debug(page)).toMatchObject({ simInc: 'typhoonInc', simDone: true, steps: done.steps, camPos: before.camPos });
    expect(await page.locator('#sum').textContent()).toBe(sum);
  });
});
