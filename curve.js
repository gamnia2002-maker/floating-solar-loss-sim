// 背景計算：掃描風速，逐點回報損失
import { Sim } from './sim.js'; import { cost, fixAssets } from './assets.js';
onmessage = e => { const { id, winds, P, T } = e.data, A = fixAssets(e.data.A), s = new Sim(A); for (const v of winds) { s.start('typhoonInc', { ...P, wind: v }, T); s.run(); const c = cost(s, A); postMessage({ id, v, d: c.d, c: c.c, off: s.elec.n }); } };
