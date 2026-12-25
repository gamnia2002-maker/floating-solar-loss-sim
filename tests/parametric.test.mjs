import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { assetSet, cost, kwac, kwp, total } from '../assets.js';
import { claim, DEFAULTS, dimensions, microCracks } from '../claims.js';
import { briefing, record, toCSV, toJSON } from '../export.js';
import { INC, OBJ, fixP } from '../fields.js';
import { hasCJK, setLang, tr } from '../i18n.js';
import { DEFAULT_PLANT, PLANT_LIMITS, PLANT_PRESETS, buildPlant, derivePlantSummary, normalizePlantConfig, validatePlantConfig } from '../plant.js';
import { pages } from '../report.js';
import { Sim } from '../sim.js';

// 取自 v3 基準檔。依序為直接、連帶、合計、自負額、實扣、淨 PD、淨 BI、停機容量、暴露金額、暴露比例、模組、浮島、繫纜、變流器、幹線、岸上設備。
const golden = {
  typhoonInc: [640600, 23056280, 23696880, 500000, 500000, 23196880, 459034, 1267.1999999999998, 105139800, 100, 4608, 4, 160, 16, 4, 4],
  fireInc: [43600, 2188960, 2232560, 500000, 500000, 1732560, 71737, 198, 3012600, 2.865327877739923, 176, 1, 0, 0, 0, 0],
  impactInc: [55200, 350000, 405200, 500000, 405200, 0, 4784, 13.2, 1175225, 1.1177736689626574, 66, 1, 0, 0, 0, 0],
  hailInc: [3321600, 350000, 3671600, 500000, 500000, 3171600, 296470, 818.4, 22687650, 21.578555409083904, 1444, 3, 0, 0, 0, 0],
  quakeInc: [2440000, 0, 2440000, 500000, 500000, 1940000, 918091, 2534.3999999999996, 105139800, 100, 4608, 4, 160, 16, 4, 4],
  mooringInc: [390000, 350000, 740000, 500000, 500000, 240000, 0, 0, 91639800, 87.15995274862611, 4608, 4, 160, 16, 4, 0],
  cableInc: [28000, 0, 28000, 500000, 28000, 0, 4784, 13.2, 4866800, 4.628884589850847, 288, 1, 0, 1, 0, 0],
  lightningInc: [41800, 1569200, 1611000, 500000, 500000, 1111000, 57385, 158.39999999999998, 19583625, 18.626271878013846, 1250, 2, 0, 0, 0, 0],
  stationInc: [7828000, 0, 7828000, 500000, 500000, 7328000, 918091, 2534.3999999999996, 13500000, 12.840047251373884, 0, 0, 0, 0, 0, 4],
  theftInc: [336000, 0, 336000, 500000, 336000, 0, 57385, 158.39999999999998, 20136700, 19.152309591610408, 1152, 1, 0, 4, 1, 0],
  drawInc: [4812000, 350000, 5162000, 500000, 500000, 4662000, 564236, 1557.6, 91639800, 87.15995274862611, 4608, 4, 160, 16, 4, 0],
};
// 基準檔中隱裂值為 1 的全部模組編號，其餘位置皆為 0。
const cracked = [
  754, 755, 809, 827, 828, 834, 839, 879, 886, 889, 893, 894, 909, 919, 944, 947, 949, 952, 953, 957,
  958, 960, 962, 965, 970, 972, 973, 974, 978, 981, 983, 985, 991, 1012, 1013, 1014, 1025, 1026, 1031, 1032,
  1033, 1034, 1037, 1040, 1043, 1044, 1045, 1047, 1064, 1074, 1081, 1088, 1090, 1093, 1098, 1102, 1105, 1107, 1108, 1110,
  1111, 1116, 1118, 1119, 1120, 1122, 1123, 1126, 1129, 1130, 1132, 1135, 1137, 1138, 1140, 1142, 1147, 1148, 1149, 2305,
  2306, 2307, 2310, 2313, 2314, 2316, 2317, 2318, 2319, 2323, 2327, 2328, 2330, 2331, 2332, 2334, 2336, 2337, 2341, 2346,
  2348, 2350, 2355, 2356, 2357, 2359, 2361, 2362, 2364, 2366, 2374, 2376, 2378, 2379, 2380, 2381, 2383, 2386, 2389, 2390,
  2391, 2392, 2394, 2395, 2396, 2400, 2401, 2405, 2408, 2410, 2411, 2413, 2415, 2417, 2419, 2425, 2426, 2429, 2431, 2433,
  2436, 2437, 2438, 2439, 2442, 2443, 2444, 2447, 2448, 2452, 2455, 2456, 2460, 2461, 2462, 2463, 2464, 2465, 2466, 2467,
  2468, 2470, 2473, 2474, 2475, 2476, 2480, 2481, 2482, 2484, 2486, 2488, 2489, 2492, 2495, 2498, 2499, 2500, 2502, 2506,
  2508, 2509, 2514, 2515, 2517, 2519, 2521, 2522, 2523, 2525, 2529, 2531, 2532, 2533, 2535, 2536, 2537, 2540, 2541, 2543,
  2544, 2545, 2546, 2549, 2550, 2551, 2552, 2554, 2555, 2557, 2558, 2559, 2560, 2562, 2567, 2568, 2569, 2574, 2575, 2577,
  2578, 2579, 2584, 2585, 2586, 2588, 2591, 2592, 2595, 2596, 2597, 2598, 2600, 2601, 2603, 2604, 2607, 2609, 2611, 2612,
  2614, 2615, 2617, 2618, 2620, 2622, 2623, 2627, 2629, 2633, 2634, 2636, 2637, 2638, 2639, 2640, 2641, 2642, 2643, 2644,
  2645, 2649, 2652, 2653, 2655, 2657, 2658, 2661, 2662, 2663, 2664, 2666, 2667, 2668, 2671, 2672, 2674, 2676, 2677, 2678,
  2679, 2680, 2681, 2686, 2689, 2690, 2691, 2693, 2694, 2695, 2698, 2700, 2701, 2704, 2706, 2707, 2709, 2710, 2713, 2714,
  2715, 2718, 2720, 2725, 2731, 2732, 2733, 2735, 2740, 2741, 2743, 2744, 2745, 2748, 2749, 2750, 2752, 2753, 2757, 2758,
  2759, 2760, 2762, 2763, 2764, 2765, 2766, 2767, 2768, 2769, 2770, 2771, 2772, 2773, 2774, 2775, 2776, 2777, 2778, 2779,
  2781, 2782, 2783, 2784, 2786, 2788, 2792, 2795, 2796, 2799, 2801, 2802, 2804, 2808, 2809, 2810, 2811, 2815, 2816, 2818,
  2819, 2822, 2823, 2824, 2827, 2829, 2831, 2832, 2833, 2835, 2837, 2838, 2839, 2840, 2841, 2842, 2844, 2850, 2852, 2855,
  2856, 2858, 2860, 2861, 2865, 2866, 2867, 2870, 2871, 2874, 2879, 2881, 2882, 2887, 2889, 2890, 2892, 2893, 2894, 2895,
  2896, 2899, 2900, 2903, 2904, 2906, 2909, 2910, 2912, 2916, 2918, 2919, 2920, 2922, 2923, 2924, 2926, 2927, 2928, 2929,
  2930, 2936, 2939, 2940, 2941, 2943, 2944, 2947, 2949, 2953, 2954, 2956, 2957, 2962, 2965, 2966, 2970, 2971, 2972, 2974,
  2975, 2976, 2980, 2982, 2983, 2984, 2985, 2989, 2990, 2991, 2992, 2994, 2998, 3000, 3001, 3002, 3003, 3006, 3011, 3015,
  3019, 3024, 3025, 3027, 3028, 3029, 3031, 3034, 3035, 3037, 3041, 3045, 3047, 3048, 3050, 3051, 3054, 3055, 3059, 3060,
  3061, 3064, 3068, 3071, 3074, 3078, 3079, 3080, 3083, 3084, 3086, 3091, 3097, 3099, 3100, 3103, 3104, 3105, 3107, 3108,
  3109, 3113, 3115, 3117, 3118, 3119, 3123, 3126, 3127, 3129, 3130, 3132, 3133, 3134, 3135, 3136, 3137, 3142, 3144, 3145,
  3147, 3150, 3153, 3157, 3163, 3166, 3168, 3169, 3170, 3171, 3173, 3174, 3176, 3177, 3178, 3181, 3182, 3183, 3184, 3186,
  3187, 3190, 3191, 3192, 3195, 3196, 3197, 3199, 3200, 3201, 3202, 3205, 3206, 3208, 3210, 3211, 3213, 3215, 3216, 3220,
  3221, 3225, 3229, 3230, 3232, 3237, 3241, 3245, 3247, 3248, 3251, 3252, 3255, 3256, 3258, 3260, 3261, 3264, 3265, 3266,
  3267, 3268, 3269, 3270, 3273, 3275, 3278, 3280, 3284, 3285, 3286, 3288, 3289, 3293, 3294, 3296, 3299, 3300, 3302, 3303,
  3304, 3306, 3307, 3309, 3311, 3312, 3315, 3316, 3318, 3319, 3324, 3325, 3326, 3327, 3330, 3332, 3334, 3336, 3337, 3338,
  3340, 3341, 3342, 3344, 3346, 3348, 3349, 3350, 3351, 3352, 3353, 3355, 3357, 3360, 3362, 3364, 3366, 3368, 3370, 3375,
  3378, 3392, 3396, 3397, 3402, 3403, 3405, 3406, 3410, 3411, 3412, 3415, 3419, 3420, 3422, 3426, 3427, 3429, 3430, 3435,
  3436, 3439, 3441, 3442, 3444, 3445, 3446, 3449, 3451, 4032,
];
const incidents = Object.keys(golden);
const min = { islands: 1, arraysPerIsland: 1, panelsPerArray: 24, invertersPerArray: 1, pvStations: 1 };
function run(plant, inc, A = assetSet(), target, overrides = {}) {
  const sim = new Sim(A, plant), P = { ...fixP(inc, {}), ...overrides };
  if (inc === 'impactInc') {
    const o = OBJ.find(q => q[0] === P.obj);
    Object.assign(P, { mode: o[4], shape: o[5], name: o[1].slice(0, -2) });
  }
  const b = plant.bid(Math.min(2, plant.NISL - 1), Math.min(2, plant.BX - 1), Math.min(8, plant.BZ - 1)), id = b * 12 + 3;
  sim.start(inc, P, target ?? { kind: 'module', id, name: plant.modName(id), x: plant.blocks[b].x, y: .7, z: plant.blocks[b].z });
  sim.run();
  return sim;
}

describe('標準案場與 v3 逐案比對', () => {
  const site = buildPlant(PLANT_PRESETS.standard);
  it('預設配置與規模', () => {
    expect(new Sim().plant).toBe(DEFAULT_PLANT);
    expect(site.summary).toMatchObject({ mwp: 2.5344, totalPanels: 4608, blocks: 384, units: 192, walkways: 5408,
      mooringLines: 160, inverters: 16, acbs: 4, cables: 4, cableMeters: 518, estimatedReplacementCost: 105139800 });
    expect(site.pins).toHaveLength(1360);
    expect(site.ISL.map(i => i.n)).toEqual(['A', 'B', 'C', 'D']);
    expect(site.modName(site.bid(2, 2, 8) * 12 + 3)).toBe('C-26 第 4 片');
    expect([...incidents].sort()).toEqual(Object.keys(INC).filter(k => k !== 'look').sort());
  });
  it.each(incidents)('%s 損失、理賠、暴露及逐片隱裂完全一致', inc => {
    const sim = run(site, inc), { d, c, t } = cost(sim, sim.A), { pd, bi, dims } = claim(sim, DEFAULTS);
    const x = dims.exposure, n = id => x.items.find(i => i.id === id)?.n ?? 0;
    expect(sim.done).toBe(true);
    expect([d, c, t, pd.deductible, pd.applied, pd.net, bi.net, bi.unavailableKw, x.value, x.pct,
      x.modules, x.islands, n('moorings'), n('inverters'), n('trunks'), n('station')]).toEqual(golden[inc]);
    expect([dims.confirmed.direct, dims.confirmed.consequential, dims.confirmed.amount, dims.electrical.kw]).toEqual([d, c, t, bi.unavailableKw]);
    const expected = new Uint8Array(site.MODS);
    if (inc === 'hailInc') for (const i of cracked) expected[i] = 1;
    expect(microCracks(sim)).toEqual(expected);
  });
});

describe('案場設定與設備配線', () => {
  it.each([['islands', 0], ['islands', 11], ['arraysPerIsland', 9], ['panelsPerArray', 12], ['panelsPerArray', 25],
    ['panelsPerArray', 588], ['invertersPerArray', 5], ['pvStations', 5], ['pvStations', 1.5], ['islands', NaN]])('%s 不接受 %s', (key, value) => {
    const cfg = { ...PLANT_PRESETS.standard, [key]: value };
    const { ok, errors } = validatePlantConfig(cfg);
    expect(ok).toBe(false);
    expect(errors[0].zh).toMatch(/[\u4e00-\u9fff]/);
    expect(errors[0].en).toMatch(/[a-z]/);
    expect(() => buildPlant(cfg)).toThrow(RangeError);
    const result = normalizePlantConfig(cfg);
    expect(result.clamped).toBe(true);
    expect(validatePlantConfig(result.config).ok).toBe(true);
  });
  it('總片數超過上限時保留浮島與陣列數，取可容納的最大整數步進', () => {
    const cfg = { ...PLANT_PRESETS.large, arraysPerIsland: 8, panelsPerArray: 576 };
    const { ok, errors } = validatePlantConfig(cfg), { config, clamped, warnings } = normalizePlantConfig(cfg);
    expect(ok).toBe(false);
    expect(clamped).toBe(true);
    for (const list of [errors, warnings]) {
      expect(list[0].zh).toContain('12,000');
      expect(list[0].en).toContain('12,000');
      expect(hasCJK(list[0].en)).toBe(false);
    }
    expect(config).toEqual({ ...cfg, panelsPerArray: 144 });
    expect(derivePlantSummary(config).totalPanels).toBeLessThanOrEqual(PLANT_LIMITS.totalPanels);
    expect(normalizePlantConfig(config)).toEqual({ config, clamped: false, warnings: [] });
  });
  it.each([[min, 24, 1, 10], [PLANT_PRESETS.small, 1920, 2, 72], [PLANT_PRESETS.large, 12000, 10, 420]])('摘要與設備清單一致 %j', (cfg, panels, cables, moorings) => {
    const site = buildPlant(cfg), summary = derivePlantSummary(cfg);
    expect(site.summary).toEqual(summary);
    expect(summary).toMatchObject({ totalPanels: panels, mwp: panels * 550 / 1e6, pontoons: panels, cables, mooringLines: moorings, mooringAnchors: moorings });
    expect(summary.walkways).toBeGreaterThan(panels);
    expect(site.lines).toHaveLength(moorings);
    expect(site.trunks.reduce((n, t) => n + t.len, 0)).toBe(summary.cableMeters);
    expect(site.stations).toHaveLength(cfg.pvStations);
    expect(new Set(site.trunks.map(t => t.station)).size).toBe(cfg.pvStations);
    expect(site.inverters).toHaveLength(cfg.islands * cfg.arraysPerIsland * cfg.invertersPerArray);
    expect(site.inverters.flatMap(v => v.blocks)).toEqual(site.blocks.map((_, b) => b));
    expect(site.inverters.flatMap(v => v.strings)).toEqual(site.units.map((_, u) => u));
    site.inverters.forEach((v, i) => {
      expect(v.isl).toBe(site.blocks[v.b].isl);
      expect(v.array).toBe(Math.floor(i / cfg.invertersPerArray) % cfg.arraysPerIsland);
      expect(v.strings.every(u => site.units[u].inv === i && site.units[u].isl === v.isl && site.units[u].array === v.array)).toBe(true);
      expect(v.blocks.every(b => site.blocks[b].inv === i && site.blocks[b].isl === v.isl)).toBe(true);
    });
    expect(total(assetSet(), site)).toBe(summary.estimatedReplacementCost);
  });
  it('不同電站的故障與停機範圍分開計算', () => {
    const site = buildPlant(PLANT_PRESETS.large), station = 2, target = { kind: 'station', id: 'tr', station, ...site.stations[station].tr };
    const sim = run(site, 'stationInc', assetSet(), target, { mode: 'tr', prot: true });
    const D = dimensions(sim);
    expect(D.confirmed.amount).toBe(sim.A.tr.price);
    expect(D.exposure.value).toBe(13500000);
    expect(sim.elec.off.every((v, i) => v === (site.trunks[site.units[i].isl].station === station ? 2 : 0))).toBe(true);
    expect(D.electrical.kw).toBeCloseTo(1980);
  });
  it.each([[228, 2], [24, 4], [36, 4]])('每陣列 %i 片接 %i 台變流器，短串不重複計算', (panelsPerArray, invertersPerArray) => {
    const site = buildPlant({ ...min, panelsPerArray, invertersPerArray }), sim = new Sim(undefined, site);
    expect(new Set(Array.from({ length: site.MODS }, (_, m) => site.modName(m))).size).toBe(panelsPerArray);
    expect(site.inverters.every(v => v.strings.length && v.blocks.length)).toBe(true);
    sim.inv.fill(1);
    expect(dimensions(sim).electrical.kw).toBeCloseTo(panelsPerArray * .55);
    expect(site.units.reduce((n, u) => n + u.count, 0)).toBe(panelsPerArray);
  });
  it('變更單價和功率後，容量與全場暴露均依事故設定計算', () => {
    const A = assetSet('pro'), cfg = PLANT_PRESETS.small, site = buildPlant(cfg);
    A.moor.price += 1000;
    const summary = derivePlantSummary(cfg, A), sim = run(site, 'quakeInc', A);
    expect(kwp(A, site)).toBe(summary.kw);
    expect(kwac(A, site)).toBe(site.INVS * A.inv.kw);
    expect(total(A, site)).toBe(summary.estimatedReplacementCost);
    expect(dimensions(sim).exposure.value).toBe(total(A, site));
    expect(record(sim, DEFAULTS, '').plant).toEqual(summary);
  });
  it('五個核心檔案沒有寫死標準案場片數', () => {
    for (const f of ['sim', 'claims', 'advice', 'report', 'export']) {
      expect(readFileSync(new URL(`../${f}.js`, import.meta.url), 'utf8')).not.toMatch(/4,?608/);
    }
  });
});

function checkClaim(sim) {
  const { pd, bi, dims } = claim(sim, DEFAULTS);
  expect(sim.done).toBe(true);
  for (const amount of [pd.gross, pd.net, bi.net, dims.confirmed.direct, dims.confirmed.consequential, dims.exposure.value, dims.electrical.kw]) {
    expect(Number.isFinite(amount)).toBe(true);
    expect(amount).toBeGreaterThanOrEqual(0);
  }
  expect(dims.exposure.value).toBeLessThanOrEqual(dims.replacement);
  expect(dims.electrical.kw).toBeLessThanOrEqual(dims.electrical.plantKw + 1e-9);
  expect(microCracks(sim)).toHaveLength(sim.plant.MODS);
  return pd.gross;
}

describe('不同規模的事故、匯出與報告', () => {
  const small = buildPlant(PLANT_PRESETS.small), minimum = buildPlant(min);
  it.each(incidents)('%s 最小案場與小型案場可完成試算', inc => {
    checkClaim(run(minimum, inc));
    const sim = run(small, inc);
    expect(checkClaim(sim)).toBeGreaterThan(0);
    const r = record(sim, DEFAULTS, '2026/12/25');
    for (const l of ['zh', 'en']) {
      const brief = briefing(r, l), csv = toCSV(r, l), json = JSON.parse(toJSON(r, l));
      expect(json.plant).toEqual(small.summary);
      expect(json.advice[l].inventory).toContain('1.056 MWp');
      expect(brief).toContain('1,920');
      expect(brief).toContain('1.056 MWp');
      expect(csv).toContain(',1920,');
      expect(csv).toContain(',1.056,MWp,');
      if (l === 'en') expect(hasCJK(brief + csv + JSON.stringify(json.incident.timeline))).toBe(false);
    }
  });
  it('列印報告的兩種語系都呈現事故案場規模', async () => {
    const g = { measureText: s => ({ width: s.length * 12 }), fillText() {}, fillRect() {} };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) });
    try {
      for (const l of ['zh', 'en']) {
        setLang(l);
        const result = await pages({ plant: small.summary, date: '', inc: '', where: '', total: '', d: 0, c: 0, dt: '', ct: '', pct: '', off: '',
          notice: '', disclaimer: '', dims: [], claim: [], claimNet: [], advice: { cols: [], rows: [] }, cond: [], log: [], facts: [], bill: [], assets: [] });
        const text = result.text.join('\n');
        expect(text).toContain(l === 'en' ? '1.056 MWp, 2 islands, 1,920 modules, 8 inverters, 1 PV station' : '1.056 MWp、2 座浮島、1,920 片模組、8 台變流器、1 座岸上電站');
      }
    } finally { vi.unstubAllGlobals(); setLang('zh'); }
  });
  it('12,000 片案場的 11 種事故與理賠效能', () => {
    const large = buildPlant(PLANT_PRESETS.large), start = performance.now(), times = [];
    for (const inc of incidents) {
      const begin = performance.now(), sim = run(large, inc);
      expect(checkClaim(sim)).toBeGreaterThan(0);
      times.push(performance.now() - begin);
      for (const e of sim.events) expect(hasCJK(tr(e.text, 'en')), e.text).toBe(false);
    }
    const elapsed = performance.now() - start;
    console.info(`大型案場共 ${Math.round(elapsed)} 毫秒，各事故耗時（毫秒）`, Object.fromEntries(incidents.map((k, i) => [k, Math.round(times[i])])));
    // 共用執行環境的排程可能有短暫延遲，另設逐案上限以抓出個別事故退化。
    expect(Math.max(...times)).toBeLessThan(3000);
    expect(elapsed).toBeLessThan(6000);
  });
});

describe('跨島鄰接與迴路隔離', () => {
  const site = buildPlant({ ...min, islands: 2 });
  it('漂移後依新位置偵測撞擊、延燒與翻覆', () => {
    const sim = new Sim(undefined, site), a = site.NB - 1, b = site.NB;
    sim.x[b] = sim.x[a];
    sim.z[b] = sim.z[a] + 2.9;
    sim.cos.fill(1);
    sim.contacts();
    expect(sim.crush[a]).toBeGreaterThan(0);
    expect(sim.crush[b]).toBeGreaterThan(0);
    expect(sim.events.some(e => e.text.includes('漂移後撞上'))).toBe(true);
    sim.startFire([a * 12], 5, [0, 1], 60);
    expect(sim.neigh(a * 12).some(([m]) => m === b * 12)).toBe(true);
    sim.doFlip(a);
    expect(sim.parent[a]).toBe(b);
    sim.reset();
    expect(sim.nearMods(...sim.mpos(a * 12), 4).every(([, m]) => m < b * 12)).toBe(true);
  });
  it('變流器故障只影響所屬組串，電纜進水只清查所屬迴路', () => {
    const plant = buildPlant(PLANT_PRESETS.large), id = plant.INVS - 1, v = plant.inverters[id];
    const target = { kind: 'inverter', id, ...v };
    const sim = run(plant, 'cableInc', undefined, target);
    expect(dimensions(sim).exposure.modules).toBe(120);
    expect(v.strings.some(u => sim.dc[u])).toBe(true);
    sim.reset();
    sim.inv[id] = 1;
    const { off, panels } = sim.electrical();
    expect(panels).toBe(120);
    expect(off.every((n, u) => n === (v.strings.includes(u) ? 2 : 0))).toBe(true);
  });
});
