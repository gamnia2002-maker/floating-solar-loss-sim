import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const vendor = fileURLToPath(new URL('./vendor/three/', import.meta.url));

export default defineConfig({
  // 與 index.html 的 importmap 相同，讓 view.js 在 Node 裡也能載入本地 Three.js
  resolve: {
    alias: [
      { find: /^three$/, replacement: `${vendor}three.module.min.js` },
      { find: /^three\/addons\//, replacement: `${vendor}addons/` },
    ],
  },
  test: { environment: 'node', include: ['tests/unit.test.mjs', 'tests/parametric.test.mjs', 'tests/dynamic3d.test.mjs', 'tests/builder.test.mjs', 'tests/stress-export.test.mjs'], testTimeout: 120000 },
});
