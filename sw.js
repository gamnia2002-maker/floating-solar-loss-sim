// 離線展示：先用快取回應，連線時在背景整批更新，下次開啟就是新版
// 新增或移除 App 檔案時，要同步修改 FILES，並把 CACHE 的版本號加一
const CACHE = 'fpv-offline-v7';
const FILES = [
  './', 'index.html', 'advice.js', 'app.js', 'assets.js', 'atmosphere.js', 'audio.js', 'claims.js', 'curve.js', 'effects.js', 'equipment.js', 'export.js', 'fields.js', 'i18n.js', 'landscape.js', 'plant.js', 'report.js', 'sim.js', 'textures.js', 'view.js', 'water.js', 'thumb.jpg',
  'vendor/three/three.module.min.js', 'vendor/three/addons/controls/OrbitControls.js',
];

// 全部下載成功才寫入，避免新舊模組混用
async function refresh(mode) {
  const got = await Promise.all(FILES.map(f => fetch(new Request(f, { cache: mode }))));
  const bad = got.findIndex(r => !r.ok); if (bad >= 0) throw new Error(`離線快取失敗：${FILES[bad]}`);
  const c = await caches.open(CACHE); await Promise.all(got.map((r, i) => c.put(FILES[i], r)));
}

self.addEventListener('install', e => e.waitUntil(refresh('reload').then(() => self.skipWaiting())));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('fpv-offline-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  if (r.mode === 'navigate' && navigator.onLine) e.waitUntil(refresh('no-cache').catch(() => { }));
  e.respondWith(caches.open(CACHE).then(c => c.match(r, { ignoreSearch: true, ignoreVary: true })).then(hit => hit || fetch(r)));
});
