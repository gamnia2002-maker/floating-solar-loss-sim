// 背景計算：掃描風速，逐點回報損失。plant 為案場設定，沒有提供時使用標準案場
import { DEFAULT_PLANT, buildPlant } from './plant.js'; import { Sim } from './sim.js'; import { cost, fixAssets } from './assets.js';
onmessage = e => { const { id, winds, P, T, plant } = e.data, A = fixAssets(e.data.A), s = new Sim(A, plant ? buildPlant(plant) : DEFAULT_PLANT); for (const v of winds) { s.start('typhoonInc', { ...P, wind: v }, T); s.run(); const c = cost(s, A); postMessage({ id, v, d: c.d, c: c.c, off: s.elec.n }); } };
