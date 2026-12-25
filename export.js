// 理賠資料匯出：簡報摘要、JSON 與 CSV。純字串組裝，不依賴畫面，語系由參數決定
import { PRICES, replacementCounts } from './plant.js';
import { ASSETS, priceMap } from './assets.js';
import { INC, list } from './fields.js';
import { AUTHOR, DISCLAIMER, NOTICE, claim } from './claims.js';
import { COLUMNS, adviceFor, plantScale } from './advice.js';
import { lang, num, qty, tr } from './i18n.js';

const nt = v => `NT$ ${num(v)}`, pc = v => `${v.toFixed(1)}%`, r1 = v => Math.round(v * 10) / 10, r0 = Math.round;
const marks = l => l === 'en' ? { c: ': ', j: ', ', e: '' } : { c: '：', j: '、', e: '。' };

// 一次事故的完整資料。date 由呼叫端傳入，讓輸出可重現
export function record(sim, inputs, date) {
  const result = claim(sim, inputs), prices = priceMap(sim.A);
  const assets = Object.entries(replacementCounts(result.plant)).map(([id, count]) => ({
    id, count, unitPrice: prices[id], amount: count * prices[id],
  }));
  return { ...result, assets, prices, date, inc: sim.inc, name: INC[sim.inc][0], where: sim.T.name, conditions: list(sim.inc, sim.P), verdict: sim.verdict, events: sim.events.map(e => [e.t, e.text]), facts: sim.facts.map(f => [f[0], f[1]]) };
}

const assetName = (id, l) => tr(ASSETS[id]?.t ?? PRICES[id][1], l);
export function plantLines(R, l = lang) {
  const { arraysPerIsland, panelsPerArray, invertersPerArray } = R.plant.config;
  const layout = l === 'en'
    ? `${arraysPerIsland} array${arraysPerIsland === 1 ? '' : 's'} per island, ${panelsPerArray} modules and ${invertersPerArray} inverter${invertersPerArray === 1 ? '' : 's'} per array`
    : `每島 ${arraysPerIsland} 組陣列，每陣列 ${panelsPerArray} 片模組、${invertersPerArray} 台變流器`;
  const extra = Object.keys(R.prices).filter(k => R.prices[k] !== PRICES[k][0] && !R.assets.some(a => a.id === k));
  return [plantScale(R.plant, l), layout, `${tr('全場重置成本', l)} ${nt(R.plant.estimatedReplacementCost)}`,
    ...R.assets.filter(a => a.id === 'module' || a.id === 'inv' || a.unitPrice !== PRICES[a.id][0]).map(a =>
      `${assetName(a.id, l)} ${num(a.count)} × NT$ ${a.unitPrice.toLocaleString('en-US')} = ${nt(a.amount)}`),
    ...extra.map(k => `${assetName(k, l)} ${tr('單價', l)} NT$ ${R.prices[k].toLocaleString('en-US')}`)];
}

export function reportAmounts(R, l = lang) {
  const t = s => tr(s, l), { direct: d, consequential: c, amount } = R.dims.confirmed;
  const bill = R.dims.rows.map(r => {
    const name = r.model ? t(r.name) + (l === 'en' ? ` (${t(r.model)})` : `（${r.model}）`) : t(r.name);
    const count = ['套', '台', '座'].includes(r.u) && r.n % 1 ? Math.round(r.n * 100) + '%' : qty(r.n, r.u, l);
    return [name, count, R.prices[r.k].toLocaleString('en-US'), num(r.a + r.b)];
  });
  bill.push([t('合計'), '', '', num(amount)]);
  return { plant: R.plant, plantLines: plantLines(R, l), total: nt(amount), d, c, dt: nt(d), ct: nt(c), bill };
}

// 基準保留當時的設定與單價，後續改價不能回寫 A。
export function snapshot(sim, params = sim.P, R = record(sim)) {
  const { confirmed, electrical, replacement } = R.dims;
  return { inc: sim.inc, where: sim.T.name, P: structuredClone(params), A: structuredClone(sim.A), plant: R.plant, assets: R.assets, prices: R.prices,
    t: confirmed.amount, d: confirmed.direct, c: confirmed.consequential, kw: electrical.kw, mods: confirmed.modules, T: replacement };
}
export function cmpRows(a, b, l = lang) {
  return [['PD 損失合計', 't'], ['直接損失', 'd'], ['連帶損失', 'c'], ['全場重置成本', 'T'], ['停機容量（kWp）', 'kw'], ['受損模組（片）', 'mods']].map(([title, k]) => {
    const money = k !== 'kw' && k !== 'mods', value = n => money ? Math.round(n) : +n.toFixed(3);
    const x = value(a[k]), y = value(b[k]), diff = value(y - x);
    return [tr(title, l) + (money ? ' (NT$)' : ''), x.toLocaleString('en-US'), y.toLocaleString('en-US'),
      (diff > 0 ? '+' : '') + diff.toLocaleString('en-US')];
  });
}

// 四個維度的顯示文字，面板、報告、摘要與 CSV 共用同一份
export function describe(D, l = lang) {
  const t = s => tr(s, l), items = a => a.map(i => ({ label: t(i.label), text: qty(i.n, i.unit, l), n: i.n, unit: i.unit }));
  const { confirmed: c, suspected: s, exposure: x, electrical: e } = D;
  return [
    { id: 'confirmed', name: t('明確受損'), def: t('已確定需要更換或修復的設備，以毛 PD 表示。'), value: r0(c.amount), unit: 'NT$', key: nt(c.amount), items: items(c.items) },
    { id: 'suspected', name: t('疑似待檢測'), def: t('外觀未列為受損，但須檢測後才能判定的模組。'), value: s.modules, unit: '片', key: qty(s.modules, '片模組', l), items: items(s.items) },
    { id: 'exposure', name: t('事故暴露'), def: t('位於事故影響或清查範圍內的資產重置價值，不等於損失。'), value: r0(x.value), unit: 'NT$', key: nt(x.value), items: [...items(x.items), { label: t('占重置成本'), text: pc(x.pct), n: r1(x.pct), unit: '%' }] },
    { id: 'electrical', name: t('電氣不可用'), def: t('無法送電的容量，包含設備完好但送不出電的組串。'), value: r0(e.kw), unit: 'kWp', key: `${num(e.kw)} kWp`, items: [...items(e.items), { label: t('占全場組串'), text: pc(e.pct), n: r1(e.pct), unit: '%' }] },
  ];
}
export const itemText = (d, l = lang) => d.items.map(i => `${i.label} ${i.text}`).join(marks(l).j) || tr('無', l);

// PD 與 BI 試算的逐列文字：[項目, 顯示文字, 數值, 單位, 說明]
export function pdRows(p, l = lang) {
  const t = s => tr(s, l), ded = p.mode === 'pct' ? `${t('毛 PD 比例')} ${p.pct}%` : `${t('固定金額')} ${nt(p.fixed)}`;
  return [[t('毛 PD'), nt(p.gross), r0(p.gross), 'NT$', ''], [t('扣除自負額'), nt(p.applied), r0(p.applied), 'NT$', ded], [t('淨 PD'), nt(p.net), r0(p.net), 'NT$', '']];
}
export function biRows(b, l = lang) {
  const t = s => tr(s, l), d = n => qty(n, '天', l);
  return [[t('修復停機天數'), d(b.repairDays), b.repairDays, '天', ''], [t('等待期'), d(b.waitDays), b.waitDays, '天', ''], [t('可計天數'), d(b.payableDays), b.payableDays, '天', t(`修復 ${num(b.repairDays)} 天減等待期 ${num(b.waitDays)} 天`)], [t('每日發電營收'), nt(b.dailyRevenue), r0(b.dailyRevenue), 'NT$/日', t(b.isAuto ? '自動推算' : '手動輸入')], [t('毛 BI'), nt(b.gross), r0(b.gross), 'NT$', ''], [t('扣除等待期'), nt(b.waiting), r0(b.waiting), 'NT$', ''], [t('淨 BI'), nt(b.net), r0(b.net), 'NT$', '']];
}

export function briefing(R, l = lang) {
  if (l === 'zh-TW') l = 'zh';
  const t = s => tr(s, l), m = marks(l), line = (a, b) => `${t(a)}${m.c}${b}`, T = R.dims.replacement, rows = a => a.map(r => `${r[0]}${m.c}${r[1]}${r[4] ? (l === 'en' ? ` (${r[4]})` : `（${r[4]}）`) : ''}`);
  return [
    l === 'en' ? `${t('水上型太陽能損失模擬')}: ${t('簡報摘要')}` : `【${t('水上型太陽能損失模擬')}】${t('簡報摘要')}`,
    line('日期', R.date), ...plantLines(R, l), line('事故', t(R.name)), line('位置', t(R.where)),
    line('概要', `${t('毛 PD')} ${nt(R.pd.gross)}${m.j}${t('占重置成本')} ${T > 0 ? pc(R.pd.gross / T * 100) : t('不適用')}`), ...(R.verdict ? [line('判定', t(R.verdict))] : []),
    line('事故條件', R.conditions.map(f => `${t(f[0])} ${t(f[1])}`).join(m.j)), '',
    t('四維損失分類'), line('警語', NOTICE[l] + m.e), ...describe(R.dims, l).map((d, i) => `${i + 1}. ${d.name}${m.c}${d.key}${l === 'en' ? ' (' : '（'}${itemText(d, l)}${l === 'en' ? ')' : '）'}`), '',
    t('PD 財物損失'), ...rows(pdRows(R.pd, l)), '',
    t('BI 營業中斷'), ...rows(biRows(R.bi, l)), '',
    DISCLAIMER[l] + m.e, line('製作', AUTHOR),
  ].join('\n');
}

export function toJSON(R, l = lang) {
  const t = s => tr(s, l), two = s => ({ zh: s, en: tr(s, 'en') }), D = R.dims, det = a => a.map(i => ({ id: i.id, label: t(i.label), count: i.n, unit: t(i.unit) }));
  return JSON.stringify({
    schema: 'floating-solar-loss-claims', version: 2, language: l === 'en' ? 'en' : 'zh-TW', date: R.date, author: AUTHOR, disclaimer: DISCLAIMER,
    plant: R.plant, plantConfig: R.plant.config, plantSummary: R.plant, currency: 'TWD', unitPrices: R.prices,
    assets: R.assets.map(a => ({ ...a, name: assetName(a.id, l), unit: t(PRICES[a.id][2]) })),
    incident: { code: R.inc, name: two(R.name), location: t(R.where), assessment: t(R.verdict), conditions: R.conditions.map(f => ({ label: t(f[0]), value: t(f[1]) })), timeline: R.events.map(e => ({ time: t(e[0]), text: t(e[1]) })) },
    dimensions: {
      additive: false, notice: NOTICE,
      confirmedDamage: { name: two('明確受損'), grossPd: r0(D.confirmed.amount), direct: r0(D.confirmed.direct), consequential: r0(D.confirmed.consequential), modules: D.confirmed.modules, details: det(D.confirmed.items) },
      suspectedPending: { name: two('疑似待檢測'), modules: D.suspected.modules, details: det(D.suspected.items) },
      incidentExposure: { name: two('事故暴露'), replacementValue: r0(D.exposure.value), percentOfReplacement: r1(D.exposure.pct), modules: D.exposure.modules, islands: D.exposure.islands, details: det(D.exposure.items) },
      electricalUnavailability: { name: two('電氣不可用'), capacityKwp: r1(D.electrical.kw), percentOfStrings: r1(D.electrical.pct), strings: D.electrical.strings, damagedStrings: D.electrical.damagedStrings, idleStrings: D.electrical.idleStrings, details: det(D.electrical.items) },
    },
    pd: { currency: 'TWD', gross: r0(R.pd.gross), deductible: { mode: R.pd.mode, fixedAmount: R.pd.fixed, percentOfGross: R.pd.pct, applied: r0(R.pd.applied) }, net: r0(R.pd.net), lines: D.rows.map(r => ({ id: r.k, unitPrice: R.prices[r.k], item: t(r.name), model: t(r.model), quantity: r1(r.n * 10) / 10, unit: t(r.u), direct: r0(r.a), consequential: r0(r.b), amount: r0(r.a + r.b) })) },
    bi: { currency: 'TWD', unavailableKwp: r1(R.bi.unavailableKw), repairDays: R.bi.repairDays, waitingDays: R.bi.waitDays, payableDays: R.bi.payableDays, dailyRevenue: r0(R.bi.dailyRevenue), dailyRevenueSource: R.bi.isAuto ? 'automatic' : 'manual', gross: r0(R.bi.gross), waitingPeriodAmount: r0(R.bi.waiting), net: r0(R.bi.net) },
    advice: { zh: adviceFor(R.inc, 'zh', R.plant), en: adviceFor(R.inc, 'en', R.plant) },
  }, null, 2);
}

// RFC 4180：逗號、引號與換行要加引號，引號寫成兩個，換行用 CRLF。開頭的 BOM 讓試算表以 UTF-8 開啟
export const BOM = '\ufeff';
export function csvCell(v) {
  let s = String(v ?? ''); if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // 避免自訂型號名稱被試算表當成公式執行
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCSV(R, l = lang) {
  if (l === 'zh-TW') l = 'zh';
  const t = s => tr(s, l), four = t('四維損失分類'), pd = t('PD 財物損失'), bi = t('BI 營業中斷'), inc = t('事故'), note = NOTICE[l];
  const advice = adviceFor(R.inc, l, R.plant), p = R.plant, en = l === 'en';
  const scale = p ? [
    ['裝置容量', 'Capacity', p.mwp, 'MWp'], ['浮島', 'Islands', p.config.islands, '座'],
    ['每島陣列數', 'Arrays per island', p.config.arraysPerIsland, '組'], ['每陣列模組片數', 'Modules per array', p.config.panelsPerArray, '片'],
    ['模組', 'Modules', p.totalPanels, '片'], ['每陣列變流器台數', 'Inverters per array', p.config.invertersPerArray, '台'],
    ['變流器', 'Inverters', p.inverters, '台'], ['岸上電站', 'PV stations', p.pvStations, '座'],
  ].map(([zh, english, n, unit]) => [en ? 'Plant' : '案場', en ? english : zh, n, t(unit), '']) : [];
  const rows = [
    ['區段', '項目', '數值', '單位', '說明'].map(t),
    [inc, t('日期'), R.date, '', ''], [inc, t('事故'), t(R.name), '', ''], [inc, t('位置'), t(R.where), '', ''], ...(R.verdict ? [[inc, t('判定'), t(R.verdict), '', '']] : []),
    ...scale, [en ? 'Plant' : '案場', t('全場重置成本'), p.estimatedReplacementCost, 'NT$', ''],
    ...Object.entries(R.prices).map(([id, price]) => [t('單價'), assetName(id, l), price, 'NT$', t(PRICES[id][2])]),
    ...R.assets.map(a => [t('全場重置成本'), assetName(a.id, l), a.amount, 'NT$', `${a.count} × ${a.unitPrice}`]),
    ...R.conditions.map(f => [t('事故條件'), t(f[0]), t(f[1]), '', '']),
    [four, t('警語'), note, '', ''],
    ...describe(R.dims, l).flatMap(d => [[four, d.name, d.value, t(d.unit), note], ...d.items.map(i => [four, `${d.name} / ${i.label}`, i.n, t(i.unit), ''])]),
    ...R.dims.rows.map(r => [pd, r.model ? `${t(r.name)} (${t(r.model)})` : t(r.name), r0(r.a + r.b), 'NT$', `${t('數量')} ${qty(r1(r.n * 10) / 10, r.u, l)}`]),
    ...pdRows(R.pd, l).map(r => [pd, r[0], r[2], t(r[3]), r[4]]),
    ...biRows(R.bi, l).map(r => [bi, r[0], r[2], t(r[3]), r[4]]),
    ...(advice.inventory ? [[COLUMNS[2][l], en ? 'Inventory' : '清冊', advice.inventory, '', '']] : []),
    ...COLUMNS.flatMap(c => advice[c.id].map((s, i) => [c[l], `${i + 1}`, s, '', ''])),
    [t('聲明'), '', DISCLAIMER[l], '', ''], [t('製作'), '', AUTHOR, '', ''],
  ];
  return BOM + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
