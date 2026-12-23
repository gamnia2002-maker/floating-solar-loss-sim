import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';

const ROOT = '/workspace/floating-solar-loss-sim';
const mode = process.argv.includes('--after') ? 'after' : 'before';
const OUT_DIR = path.join('/workspace/floating-solar-loss-sim-v1-verify', mode);
fs.mkdirSync(OUT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const full = path.join(ROOT, rel);
      if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

async function waitAppReady(page) {
  await page.waitForSelector('#cv', { state: 'visible', timeout: 30000 });
  await page.waitForFunction(() => {
    const b = document.getElementById('boot');
    return !b || b.hidden || getComputedStyle(b).display === 'none' || b.textContent.trim() === '';
  }, { timeout: 30000 });
  await page.waitForTimeout(1000);
}

async function clickCanvasRel(page, rx, ry) {
  const box = await page.locator('#cv').boundingBox();
  if (!box) throw new Error('#cv has no boundingBox');
  await page.mouse.click(box.x + box.width * rx, box.y + box.height * ry);
}

async function setSpeed5x(page) {
  const spd = page.locator('#spd');
  if (!(await spd.isVisible())) return;
  for (let i = 0; i < 4; i++) {
    const txt = (await spd.textContent()) || '';
    if (txt.includes('5')) break;
    await spd.click();
    await page.waitForTimeout(150);
  }
}

async function main() {
  const { server, url } = await startServer();
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--disable-dev-shm-usage',
    ],
  });

  try {
    // 1. Desktop 1440x900 fixed-scenario screenshots
    const dCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const dPage = await dCtx.newPage();
    await dPage.goto(url, { waitUntil: 'domcontentloaded' });
    await waitAppReady(dPage);

    // 01-overview.png
    await dPage.click('#cams button[data-v="all"]');
    await dPage.waitForTimeout(1000);
    await dPage.screenshot({ path: path.join(OUT_DIR, '01-overview.png') });

    // 02-island-c-fire.png (Island C fire close-up)
    await dPage.click('#inc button[data-k="fireInc"]');
    await dPage.waitForTimeout(250);
    await clickCanvasRel(dPage, 0.24, 0.49);
    await dPage.waitForTimeout(450);
    await dPage.click('#cams button[data-v="near"]');
    await dPage.waitForTimeout(2800);
    await dPage.screenshot({ path: path.join(OUT_DIR, '02-island-c-fire.png') });

    // 03-aerial-drop.png (46m aerial drop impact)
    await dPage.click('#reset');
    await dPage.waitForTimeout(400);
    await dPage.click('#cams button[data-v="all"]');
    await dPage.waitForTimeout(800);
    await dPage.click('#inc button[data-k="impactInc"]');
    await dPage.waitForTimeout(250);
    await clickCanvasRel(dPage, 0.50, 0.54);
    await dPage.waitForTimeout(850);
    await dPage.screenshot({ path: path.join(OUT_DIR, '03-aerial-drop.png') });

    // 04-typhoon-5x-flip.png (Typhoon 5x speed flip + angled rain)
    await dPage.click('#reset');
    await dPage.waitForTimeout(400);
    await dPage.click('#cams button[data-v="all"]');
    await dPage.waitForTimeout(700);
    await dPage.click('#inc button[data-k="typhoonInc"]');
    await dPage.waitForTimeout(250);
    await clickCanvasRel(dPage, 0.50, 0.54);
    await dPage.waitForTimeout(400);
    await setSpeed5x(dPage);
    await dPage.waitForTimeout(3500);
    await dPage.screenshot({ path: path.join(OUT_DIR, '04-typhoon-5x-flip.png') });
    await dCtx.close();

    // 2. iPhone 390x844 mobile screenshot(s)
    const mCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const mPage = await mCtx.newPage();
    await mPage.goto(url, { waitUntil: 'domcontentloaded' });
    await waitAppReady(mPage);
    await mPage.screenshot({ path: path.join(OUT_DIR, '05-iphone390.png') });

    if (mode === 'after') {
      await mPage.click('#grab');
      await mPage.waitForTimeout(450);
      await mPage.screenshot({ path: path.join(OUT_DIR, '06-iphone390-half.png') });
      await mPage.click('#grab');
      await mPage.waitForTimeout(450);
      await mPage.screenshot({ path: path.join(OUT_DIR, '07-iphone390-full.png') });
    }
    await mCtx.close();

    // 3. Continuous dynamic comparison video (22-28s, trimmed to start right after app ready)
    const tmpVidDir = path.join(OUT_DIR, '_vid_tmp');
    fs.mkdirSync(tmpVidDir, { recursive: true });
    const vCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: { dir: tmpVidDir, size: { width: 1280, height: 720 } },
    });
    const vPage = await vCtx.newPage();
    const t0 = Date.now();
    await vPage.goto(url, { waitUntil: 'domcontentloaded' });
    await waitAppReady(vPage);
    const bootSec = Math.max(0, (Date.now() - t0) / 1000 - 0.3);

    // Segment 1: Overview wave bobbing (3.5s)
    await vPage.click('#cams button[data-v="all"]');
    await vPage.waitForTimeout(3500);

    // Segment 2: Island C fire close-up (5.5s)
    await vPage.click('#inc button[data-k="fireInc"]');
    await vPage.waitForTimeout(200);
    await clickCanvasRel(vPage, 0.24, 0.49);
    await vPage.waitForTimeout(350);
    await vPage.click('#cams button[data-v="near"]');
    await vPage.waitForTimeout(4800);

    // Segment 3: 46m aerial drop impact (4.0s)
    await vPage.click('#reset');
    await vPage.waitForTimeout(300);
    await vPage.click('#cams button[data-v="all"]');
    await vPage.waitForTimeout(600);
    await vPage.click('#inc button[data-k="impactInc"]');
    await vPage.waitForTimeout(200);
    await clickCanvasRel(vPage, 0.50, 0.54);
    await vPage.waitForTimeout(3000);

    // Segment 4: Typhoon 5x flip + angled rain (5.5s)
    await vPage.click('#reset');
    await vPage.waitForTimeout(300);
    await vPage.click('#cams button[data-v="all"]');
    await vPage.waitForTimeout(600);
    await vPage.click('#inc button[data-k="typhoonInc"]');
    await vPage.waitForTimeout(200);
    await clickCanvasRel(vPage, 0.50, 0.54);
    await vPage.waitForTimeout(300);
    await setSpeed5x(vPage);
    await vPage.waitForTimeout(4500);

    const videoPath = await vPage.video().path();
    await vCtx.close();

    const mp4Path = path.join(OUT_DIR, 'comparison.mp4');
    execFileSync('ffmpeg', [
      '-y',
      '-ss', bootSec.toFixed(2),
      '-i', videoPath,
      '-t', '26',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      '-crf', '23',
      mp4Path,
    ], { stdio: 'pipe' });
    fs.rmSync(tmpVidDir, { recursive: true, force: true });

    const dur = execFileSync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      mp4Path,
    ]).toString().trim();

    console.log(`Captured [${mode}] successfully in ${OUT_DIR} (comparison.mp4 duration: ${Number(dur).toFixed(1)}s)`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
