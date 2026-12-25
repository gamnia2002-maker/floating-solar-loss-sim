import { DEFAULT_PLANT, PLANT_LIMITS, PLANT_PRESETS, PRICES, buildPlant, derivePlantSummary, resolvePlantConfig, validatePlantConfig } from './plant.js';
import { spreadLabels } from './landscape.js';
import { Sim } from './sim.js';
import { ASSETS, FEES, SETS, grade, assetSet, fixAssets, total, kwp, kwac, stringKw, cost } from './assets.js';
import { INC, OBJ, shown, text, list, fixP } from './fields.js';
import { DIRS } from './sim.js';
import { SUN_HOURS, TARIFF, DISCLAIMER, NOTICE, claim, fixInputs } from './claims.js';
import { COLUMNS, adviceFor } from './advice.js';
import { lang, num as fmt, qty as amount, setLang, tr } from './i18n.js';
import { ClimateAudio } from './audio.js';
import { biRows, briefing, describe, itemText, pdRows, record, toCSV, toJSON } from './export.js';
const $ = id => document.getElementById(id), nt = v => 'NT$ ' + Math.round(v).toLocaleString(), wan = v => Math.round(v / 1e4).toLocaleString();
const big = v => Math.abs(v) >= 1e6 ? `NT$ ${wan(v)} 萬` : nt(v), clone = o => JSON.parse(JSON.stringify(o)), esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };
let cur = store.get('fpv-inc', 'typhoonInc'); if (!INC[cur]) cur = 'typhoonInc';
const raw = store.get('fpv-prm', {}) || {}, P = {}; for (const k in INC) P[k] = fixP(k, raw[k]);
let A = fixAssets(store.get('fpv-assets', null)); { const old = store.get('fpv-price', null); if (old && !store.get('fpv-assets', null)) for (const k in A) if (old[k] >= 0) A[k].price = old[k]; }
// 目前的案場。sim 為事故模擬，probe 維持未受損的狀態，只供點選判斷。三者由 rebuildPlant() 一起更換
let plant = DEFAULT_PLANT, sim = new Sim(clone(A), plant), probe = new Sim(undefined, plant), view, playing = false, paused = false, speed = 2, skip = false, last = null, wait = 0, acc = 0, fc = 0, labelsOn = true, pending = null, base = null, simP = null, clockT = 0;
// ---- 語系：index.html 的中文是原文，啟動時記下每個文字節點與屬性，切換時逐一翻譯 ----
try { setLang(localStorage.getItem('fpv-lang')); } catch { }
const statics = []; {
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT); for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.nodeType === 3) { const raw = n.data, z = raw.trim(); if (z && !['STYLE', 'SCRIPT'].includes(n.parentNode.tagName)) statics.push([z, t => { n.data = raw.replace(z, () => t); }]); }
    else for (const a of ['aria-label', 'placeholder']) if (n.hasAttribute(a)) statics.push([n.getAttribute(a), t => n.setAttribute(a, t)]);
  }
}
const said = {}, say = (id, t) => { said[id] = t; $(id).textContent = tr(t); }, relabel = () => { document.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hant-TW'; document.title = tr('水上型太陽能損失模擬'); for (const [z, put] of statics) put(tr(z)); for (const b of $('lang').children) b.setAttribute('aria-pressed', b.dataset.l === lang); }; relabel();
const tip = t => say('tip', t), save = () => { store.set('fpv-prm', P); store.set('fpv-inc', cur); store.set('fpv-assets', A); };
// ---- 版面 ----
const mSheet = matchMedia('(max-width:820px) and (min-height:501px)'), mOne = matchMedia('(max-width:1179px)'); let snap = 'peek', slid = false;
// 三段抽屜：高度寫在 index.html 的 data-snap 樣式，這裡只切換狀態，不碰模擬與鏡頭
const snaps = () => { const a = $('app'), c = getComputedStyle(a), h = a.clientHeight, px = v => parseFloat(v) || 0; return { peek: 81 + px(c.paddingBottom), half: h * .48, full: h - 54 - px(c.paddingTop) }; };
function sheet(s) { snap = s; $('panel').dataset.snap = $('app').dataset.snap = s; $('panel').style.height = ''; $('grab').setAttribute('aria-expanded', s !== 'peek'); $('grab').setAttribute('aria-label', tr({ peek: '展開面板', half: '展開到最大', full: '收合面板' }[s])); }
{
  let d = null; const panel = $('panel');
  const down = e => { slid = false; if (!mSheet.matches || !e.isPrimary || e.button) return; d = { id: e.pointerId, y: e.clientY, h: panel.clientHeight, now: 0, ly: e.clientY, lt: e.timeStamp, v: 0 }; if (e.currentTarget === $('grab')) $('grab').setPointerCapture(e.pointerId); };
  const move = e => {
    if (!d || e.pointerId !== d.id) return; if (!e.buttons) { d = null; return; } const dy = d.y - e.clientY; if (!d.now) { if (Math.abs(dy) < 6) return; slid = true; panel.classList.add('drag'); e.currentTarget.setPointerCapture(e.pointerId); }
    const dt = e.timeStamp - d.lt; if (dt > 0) { d.v = (d.ly - e.clientY) / dt; d.ly = e.clientY; d.lt = e.timeStamp; } const s = snaps(); d.now = Math.max(s.peek, Math.min(s.full, d.h + dy)); panel.style.height = d.now + 'px';
  };
  const end = e => { // 快速甩動往該方向換一段，否則停在最近的一段
    if (!d || e.pointerId !== d.id) return; const { now, v, lt } = d, s = snaps(), k = Object.keys(s); d = null; if (!now) return; panel.classList.remove('drag');
    const flick = Math.abs(v) > .6 && e.timeStamp - lt < 80 ? v > 0 ? k.find(n => s[n] > now) : k.findLast(n => s[n] < now) : null; sheet(flick || k.sort((a, b) => Math.abs(s[a] - now) - Math.abs(s[b] - now))[0]);
  };
  for (const g of [$('grab'), $('tabs')]) { g.addEventListener('pointerdown', down); g.addEventListener('pointermove', move); g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end); }
  $('grab').onclick = e => { if (slid && e.detail) return; sheet({ peek: 'half', half: 'full', full: 'peek' }[snap]); };
  // 手勢隔離：面板內的觸控、滑鼠與滾輪事件都停在面板，不會傳到 3D 畫布
  for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mousemove', 'mouseup', 'wheel', 'click', 'dblclick', 'contextmenu']) panel.addEventListener(t, e => e.stopPropagation(), { passive: true });
}
function tab(t, keep) { $('panel').dataset.t = t; for (const b of $('tabs').children) b.setAttribute('aria-selected', b.dataset.t === t); if (!keep) for (const p of document.querySelectorAll('.pane')) p.scrollTop = 0; if (t === 'res') requestAnimationFrame(draw); }
$('tabs').onclick = e => { const t = e.target.dataset.t; if (!t || slid && e.detail) return; tab(t); if (snap === 'peek') sheet('half'); }; mOne.onchange = () => { if (!mOne.matches && $('panel').dataset.t === 'res') tab('inc'); draw(); };
// ---- 事故條件 ----
function hint() { tip(cur === 'look' ? '點任一設備看型號與規格。拖曳旋轉、捏合或滾輪縮放。' : `${INC[cur][0]}：點案場任一位置觸發事故。`); }
function chips() { $('inc').innerHTML = Object.entries(INC).map(([k, v]) => `<button data-k="${k}" aria-pressed="${k === cur}">${tr(v[0])}</button>`).join(''); $('desc').textContent = tr(INC[cur][1]); }
function pick(k) { cur = k; save(); chips(); form(); hint(); stale(); }
$('inc').onclick = e => { const b = e.target.closest('button'); if (!b) return; const x = $('inc').scrollLeft; pick(b.dataset.k); $('inc').scrollLeft = x; };
const toS = (f, v) => f.log ? Math.round(Math.log(v / f.min) / Math.log(f.max / f.min) * 200) : v, fromS = (f, s) => { if (!f.log) return +s; const v = f.min * (f.max / f.min) ** (s / 200); return v < 10 ? Math.round(v) : +v.toPrecision(2); };
function field(f, p) {
  const id = `p-${cur}-${f.id}`, v = p[f.id], name = tr(f.t); if (f.dirs) return `<div class="f"><b id="${id}">${name}</b><span></span><div class="dirs" role="group" aria-labelledby="${id}" data-f="${f.id}">${DIRS.map((d, i) => `<button data-d="${i}" aria-pressed="${v === i}">${tr(d)}</button>`).join('')}</div></div>`;
  if (f.sel) return `<div class="f"><label for="${id}">${name}</label><select id="${id}" data-f="${f.id}">${f.sel.map(o => `<option value="${o[0]}"${o[0] === v ? ' selected' : ''}>${tr(o[1])}</option>`).join('')}</select></div>`; if (f.c) return `<div class="f"><label for="${id}">${name}</label><input type="checkbox" id="${id}" data-f="${f.id}"${v ? ' checked' : ''}></div>`;
  return `<div class="f"><label for="${id}">${name}<small data-h="${f.id}">${f.h ? tr(f.h(v)) : ''}</small></label><div class="num"><input type="number" inputmode="decimal" id="${id}" data-f="${f.id}" min="${f.min}" max="${f.max}" step="any" value="${v}"><span>${tr(f.un)}</span></div><input type="range" aria-label="${name}" data-f="${f.id}" data-r="1" min="${f.log ? 0 : f.min}" max="${f.log ? 200 : f.max}" step="${f.log ? 1 : f.s || 1}" value="${toS(f, v)}"></div>`;
}
function form() { const p = P[cur], F = shown(cur, p); $('prm').innerHTML = F.filter(f => !f.adv).map(f => field(f, p)).join(''); const a = F.filter(f => f.adv); $('prm2').innerHTML = a.map(f => field(f, p)).join(''); $('adv').hidden = !a.length; $('again').disabled = cur === 'look' || !last; $('dflt').hidden = cur === 'look'; }
function edit(e) {
  const k = e.target.dataset.f; if (!k || e.target.tagName === 'BUTTON') return; const f = INC[cur][2].find(x => x.id === k), p = P[cur], box = e.target.closest('.f');
  if (f.c) p[k] = e.target.checked; else if (f.sel) { p[k] = e.target.value; if (k === 'obj') { const o = OBJ.find(q => q[0] === p.obj); p.mass = o[2]; p.speed = o[3]; } form(); $(`p-${cur}-${k}`)?.focus(); }
  else { if (e.target.dataset.r) { p[k] = fromS(f, e.target.value); box.querySelector('[type=number]').value = p[k]; } else { const v = parseFloat(e.target.value); if (!Number.isFinite(v)) { if (e.type === 'change') e.target.value = p[k]; return; } p[k] = Math.min(f.max, Math.max(f.min, ['n', 'seeds', 'mods', 'strokes'].includes(k) ? Math.round(v) : v)); if (e.type === 'change') e.target.value = p[k]; box.querySelector('[type=range]').value = toS(f, p[k]); } if (f.h) box.querySelector('[data-h]').textContent = tr(f.h(p[k])); } save(); stale();
}
for (const id of ['prm', 'prm2']) { $(id).addEventListener('input', edit); $(id).addEventListener('change', e => { if (e.target.type === 'number') edit(e); }); $(id).addEventListener('click', e => { const b = e.target.closest('[data-d]'); if (b) { P[cur].dir = +b.dataset.d; save(); form(); stale(); } }); }
$('dflt').onclick = () => { P[cur] = fixP(cur, {}); save(); form(); stale(); };
// ---- 資產 ----
const specOnly = a => JSON.stringify(Object.keys(ASSETS).map(k => ASSETS[k].specs.map(s => a[k][s[0]])));
function heads() { const dc = kwp(A, plant), ac = kwac(A, plant); $('a1').textContent = `${(dc / 1000).toFixed(2)} MWp`; $('a2').textContent = tr(big(total(A, plant))); $('a3').textContent = tr(`每串 ${stringKw(A).toFixed(1)} kW，直交流比 ${(dc / ac).toFixed(2)}${dc / ac > 1.5 ? '，偏高，日照強時會限制輸出' : ''}${ac > A.tr.kva * plant.stations.length ? '。Inverter 總輸出超過變壓器容量' : ''}`); $('cap').textContent = tr(capText()); builder(); }
const capText = () => `${plant.NISL} 座浮島、${plant.MODS.toLocaleString()} 片、${(kwp(A, plant) / 1000).toFixed(2)} MWp`;
const asum = k => lang === 'en' ? `${tr(A[k].name)}, NT$ ${A[k].price.toLocaleString()}` : `${A[k].name}，${A[k].price.toLocaleString()} 元`;
function assets() {
  const now = JSON.stringify(A), open = new Set([...document.querySelectorAll('#al details[open]')].map(d => d.id)); $('sets').innerHTML = Object.entries(SETS).map(([k, v]) => `<button class="b${JSON.stringify(assetSet(k)) === now ? ' k' : ''}" data-s="${k}">${tr(v[0])}</button>`).join('');
  $('al').innerHTML = Object.entries(ASSETS).map(([k, X]) => { const a = A[k]; return `<details id="d-${k}"${open.has('d-' + k) ? ' open' : ''}><summary><b>${tr(X.t)}</b><span id="as-${k}">${esc(asum(k))}</span></summary><div><div class="stack3"><label for="ag-${k}" class="note" style="margin:0">${tr('通用等級')}</label><select id="ag-${k}" data-k="${k}" data-x="g">${X.g.map((g, i) => `<option value="${i}"${a.g === i ? ' selected' : ''}>${tr(g[0])}</option>`).join('')}<option value="-1"${a.g < 0 ? ' selected' : ''}>${tr('自訂')}</option></select><label for="an-${k}" class="note" style="margin:0">${tr('型號名稱')}</label><input class="txt" id="an-${k}" data-k="${k}" data-x="name" maxlength="40" value="${esc(tr(a.name))}"></div>${num(k, 'price', '單價', '元/' + X.u, a.price, 0, 1e9)}${X.specs.map(s => num(k, s[0], s[1], s[2], a[s[0]], s[3], s[4], s[6])).join('')}</div></details>`; }).join('') + `<details id="d-fee"${open.has('d-fee') ? ' open' : ''}><summary><b>${tr('工程與清理費用')}</b><span></span></summary><div>${FEES.map(k => num(k, 'price', PRICES[k][1], '元/' + PRICES[k][2], A[k].price, 0, 1e9)).join('')}</div></details>`; heads();
}
const num = (k, x, t, u, v, lo, hi, h = '') => `<div class="f"><label for="a-${k}-${x}">${tr(t)}<small>${tr(h)}</small></label><div class="num"><input type="number" inputmode="decimal" id="a-${k}-${x}" data-k="${k}" data-x="${x}" min="${lo}" max="${hi}" step="any" value="${v}"${x === 'price' ? ' style="width:116px"' : ''}><span>${tr(u)}</span></div></div>`;
function assetChanged() { save(); heads(); if (!sim.inc || specOnly(A) === specOnly(sim.A)) { sim.A = clone(A); result(sim.done); } stale(); }
function aedit(e) {
  const { k, x } = e.target.dataset; if (!k) return; if (x === 'g') { const i = +e.target.value; if (i >= 0) A[k] = grade(k, i); else A[k].g = -1; assets(); $('ag-' + k).focus(); return assetChanged(); }
  if (x === 'name') { A[k].name = e.target.value.trim().slice(0, 40) || ASSETS[k].t; A[k].g = -1; } else { const s = x === 'price' ? [0, 0, 0, 0, 1e9] : ASSETS[k].specs.find(q => q[0] === x), v = parseFloat(e.target.value); if (!Number.isFinite(v)) { if (e.type === 'change') e.target.value = A[k][x]; return; } const w = Math.min(s[4], Math.max(s[3], v)); if (e.type === 'change') e.target.value = w; if (w === A[k][x]) return; A[k][x] = w; if (ASSETS[k] && x !== 'price') { if (ASSETS[k].g.some(g => g[0] === A[k].name)) $('an-' + k).value = tr(A[k].name = '自訂' + ASSETS[k].t); A[k].g = -1; } }
  if (ASSETS[k]) { $('as-' + k).textContent = asum(k); $('ag-' + k).value = A[k].g; } for (const b of $('sets').children) b.classList.remove('k'); assetChanged();
}
$('al').addEventListener('input', aedit); $('al').addEventListener('change', e => { if (e.target.type === 'number') aedit(e); }); $('sets').onclick = e => { const s = e.target.dataset.s; if (s) { A = assetSet(s); assets(); assetChanged(); } };
// ---- 自訂案場：滑桿、數值與範本只改 draft。按下「套用重建案場」或「還原標準案場」才呼叫 rebuildPlant() ----
// rebuild 在 3D 場景就緒後才有值。heads() 每次都會呼叫 builder()，所以資產單價、規格與整組套用的變動會立即反映在草稿成本
const FIELDS = Object.keys(PLANT_PRESETS.standard), sameCfg = (a, b) => FIELDS.every(k => a[k] === b[k]), write = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
let draft = { ...plant.config }, rebuild = null;
function builder(force) { // 正在輸入的數值欄位不改寫，離開欄位（force）時才換成調整後的數值
  const { ok, errors } = validatePlantConfig(draft), s = ok ? derivePlantSummary(draft, A) : null, max = PLANT_LIMITS.totalPanels, n = draft.islands * draft.arraysPerIsland * draft.panelsPerArray, dirty = !sameCfg(draft, plant.config), none = tr('不適用'), preset = Object.keys(PLANT_PRESETS).find(k => sameCfg(draft, PLANT_PRESETS[k]));
  for (const k of FIELDS) { $('br-' + k).value = draft[k]; const e = $('bn-' + k); if (force || document.activeElement !== e) e.value = draft[k]; }
  for (const b of $('bpre').children) { const on = b.dataset.p === preset; b.classList.toggle('k', on); b.setAttribute('aria-pressed', on); }
  write('bmode', tr(preset ? { small: '小型範本', standard: '標準範本', large: '大型範本' }[preset] : '自訂配置')); write('bst', tr(dirty ? '草稿尚未套用' : '草稿與目前案場相同')); $('bst').dataset.dirty = dirty;
  write('bpan', tr(`${n.toLocaleString()} / ${max.toLocaleString()} 片`)); const bar = $('bbar'); bar.classList.toggle('over', n > max); bar.setAttribute('aria-valuenow', Math.min(n, max)); bar.setAttribute('aria-valuetext', $('bpan').textContent); bar.firstElementChild.style.width = Math.min(100, n / max * 100) + '%';
  write('berr', errors.map(e => e[lang]).join(' ')); $('berr').hidden = ok; write('bmw', s ? `${s.mwp.toFixed(2)} MWp` : none); write('bcost', s ? nt(s.estimatedReplacementCost) : none);
  const rows = s && { pontoons: amount(s.pontoons, '組'), walkways: amount(s.walkways, '個'), cables: `${amount(s.cables, '條')}${lang === 'en' ? ', ' : '，'}${fmt(s.cableMeters)} m`, anchors: amount(s.mooringAnchors, '組'), inverters: amount(s.inverters, '台'), stations: amount(s.pvStations, '座') };
  for (const c of $('btab').querySelectorAll('[data-q]')) { const t = rows ? rows[c.dataset.q] : none; if (c.textContent !== t) c.textContent = t; }
  write('bnow', tr(`目前套用：${capText()}，重置成本 ${nt(total(A, plant))}`)); $('bgo').disabled = !ok || !rebuild; $('bgo').classList.toggle('k', dirty);
}
function draftEdit(e) {
  const k = e.target.dataset.b, v = parseFloat(e.target.value); if (!k) return;
  if (Number.isFinite(v)) { const { min, max, step = 1 } = PLANT_LIMITS[k]; draft = { ...draft, [k]: Math.min(max, Math.max(min, Math.round(v / step) * step)) }; } builder(e.type === 'change');
}
const applyDraft = () => { rebuild(draft); builder(true); tip(`案場已重建：${capText()}。`); };
$('bf').addEventListener('input', draftEdit); $('bf').addEventListener('change', draftEdit);
$('bpre').onclick = e => { const b = e.target.closest('[data-p]'); if (b) { draft = { ...PLANT_PRESETS[b.dataset.p] }; builder(true); } };
$('bgo').onclick = () => { if (rebuild && validatePlantConfig(draft).ok) applyDraft(); };
$('bstd').onclick = () => { draft = { ...PLANT_PRESETS.standard }; if (rebuild && !sameCfg(draft, plant.config)) applyDraft(); else builder(true); };
// ---- 結果 ----
const lump = u => ['套', '台', '座'].includes(u), qty = r => lump(r.u) && r.n % 1 ? Math.round(r.n * 100) + '%' : amount(r.n, r.u);
function stale() { const s = !!sim.inc && !playing && (specOnly(A) !== specOnly(sim.A) || cur === sim.inc && JSON.stringify(P[cur]) !== simP); $('stale').hidden = !s; $('report').disabled = $('base').disabled = s || playing; $('copy').disabled = $('xjson').disabled = $('xcsv').disabled = playing; cnote(); return s; }
const offText = e => e.n ? `${e.n} / ${sim.plant.UNITS} 串停機，約 ${Math.round(e.panels * sim.A.module.P / 1000).toLocaleString()} kWp。其中 ${e.bad} 串本身受損，${e.idle} 串設備完好但電送不出去。` : '全場維持發電。';
const dmg = c => [['破裂', 1], ['脫落', 2], ['燒毀', 3], ['突波', 4], ['失竊', 5]].filter(x => c[x[1]]).map(x => `${x[0]} ${c[x[1]].toLocaleString()} 片`).join('、') || '0 片';
const pctText = (t, T) => { const p = t / T * 100; return `占重置成本 ${big(T)} 的 ${p > 0 && p < .1 ? '不到 0.1' : p.toFixed(1)}%`; };
function result(full) {
  const T = total(sim.A, sim.plant), on = !!sim.inc; $('body').hidden = $('body2').hidden = !on; $('key').className = on ? 'on' : ''; if (!on) { $('rt').textContent = tr('尚未發生事故'); $('sum').textContent = 'NT$ 0'; $('pct').textContent = `${tr('全場重置成本')} ${tr(big(T))}`; $('verdict').hidden = $('stale').hidden = true; return; }
  const B = cost(sim, sim.A), e = sim.done && sim.elec || sim.electrical(); $('rt').textContent = tr(`${INC[sim.inc][0]}，${sim.T.name}${sim.done ? '' : '，模擬中'}`); $('sum').textContent = tr(big(B.t)); $('pct').textContent = tr(pctText(B.t, T));
  $('s1').style.width = B.t ? B.d / B.t * 100 + '%' : 0; $('s2').style.width = B.t ? B.c / B.t * 100 + '%' : 0; $('v1').textContent = tr(big(B.d)); $('v2').textContent = tr(big(B.c)); $('off').textContent = tr(offText(e));
  $('log').innerHTML = sim.events.map(v => `<li><time>${esc(tr(v.t))}</time><span class="k${v.kind}">${esc(tr(v.text))}</span></li>`).join(''); $('verdict').hidden = !(full && sim.verdict); $('verdict').textContent = tr(sim.verdict); if (full) $('facts').tBodies[0].innerHTML = facts().map(f => `<tr><td>${esc(tr(f[0]))}</td><td>${esc(tr(f[1]))}</td></tr>`).join('');
  $('bill').tBodies[0].innerHTML = B.rows.map(r => `<tr><td>${esc(tr(r.name))}<small>${esc(tr(r.model))}</small></td><td>${qty(r)}</td><td>${Math.round(r.a + r.b).toLocaleString()}</td></tr>`).join('') + (B.rows.length ? `<tr><td><strong>${tr('合計')}</strong></td><td></td><td><strong>${Math.round(B.t).toLocaleString()}</strong></td></tr>` : `<tr><td>${tr('沒有設備需要修復')}</td><td></td><td>0</td></tr>`); claims(); compare(full);
}
// ---- 四維損失、自負額與 BI ----
let C = fixInputs(store.get('fpv-claims', null)), advKey = '';
const calc = (id, rows, last) => { $(id).tBodies[0].innerHTML = rows.map((r, i) => `<tr${i === last ? ' class="net"' : ''}><td>${esc(r[0])}${r[4] ? `<small>${esc(r[4])}</small>` : ''}</td><td>${esc(r[1])}</td></tr>`).join(''); };
function claims(force) { // 只重算試算結果，不碰模擬與鏡頭。正在輸入的欄位不改寫
  if (!sim.inc) return; const R = claim(sim, C), b = R.bi, put = (k, v) => { const e = $('c-' + k); if (force || document.activeElement !== e) e.value = v; };
  $('dl').innerHTML = describe(R.dims).map(d => `<li data-dim="${d.id}"><div><b>${esc(d.name)}</b><strong>${esc(d.key)}</strong></div><p>${esc(d.def)}</p><p class="it">${esc(itemText(d))}</p></li>`).join('');
  for (const k of ['dedMode', 'dedFixed', 'dedPct', 'waitDays', 'repairDays']) put(k, C[k]); put('dailyRevenue', b.dailyRevenue); $('f-fixed').hidden = C.dedMode !== 'fixed'; $('f-pct').hidden = C.dedMode !== 'pct'; $('cauto').hidden = b.isAuto;
  $('chint').textContent = tr(b.isAuto ? `由不可用容量 ${fmt(b.unavailableKw)} kWp × ${SUN_HOURS} 小時 × NT$ ${TARIFF} 推算` : `手動輸入，自動推算值為 NT$ ${fmt(b.autoRevenue)}`);
  calc('cpd', pdRows(R.pd), 2); calc('cbi', biRows(b).filter((_, i) => i === 2 || i > 3), 3);
  const key = sim.inc + lang; if (key !== advKey) { advKey = key; const a = adviceFor(sim.inc, lang); for (const u of document.querySelectorAll('#advice ul')) u.innerHTML = a[u.dataset.v].map(s => `<li>${esc(s)}</li>`).join(''); }
}
function claimEdit(e) { const k = e.target.dataset.c; if (!k) return; C = fixInputs({ ...C, [k]: e.target.value }); store.set('fpv-claims', C); claims(e.type === 'change'); }
$('claim').addEventListener('input', claimEdit); $('claim').addEventListener('change', claimEdit); $('cauto').onclick = () => { C = fixInputs({ ...C, dailyRevenue: null }); store.set('fpv-claims', C); claims(true); $('c-dailyRevenue').focus(); };
const facts = () => sim.facts.concat([['受損模組', dmg(sim.counts())]]);
// ---- A/B 比較 ----
const snapNow = () => { const B = cost(sim, sim.A), e = sim.elec; return { inc: sim.inc, where: sim.T.name, P: JSON.parse(simP), A: clone(sim.A), t: B.t, d: B.d, c: B.c, kw: e.panels * sim.A.module.P / 1000, mods: sim.plant.MODS - sim.counts()[0], T: total(sim.A, sim.plant) }; };
function diffs(a, b) { const o = []; if (a.inc !== b.inc) o.push(['事故', INC[a.inc][0], INC[b.inc][0]]); if (a.where !== b.where) o.push(['點選位置', a.where, b.where]); if (a.inc === b.inc) { const x = new Map(list(a.inc, a.P)), y = new Map(list(b.inc, b.P)); for (const k of new Set([...x.keys(), ...y.keys()])) if (x.get(k) !== y.get(k)) o.push([k, x.get(k) ?? '不適用', y.get(k) ?? '不適用']); } const gap = lang === 'en' ? ' ' : ''; for (const k in ASSETS) { const p = a.A[k], q = b.A[k]; if (p.name !== q.name) o.push([ASSETS[k].t, p.name, q.name]); for (const s of [['price', '單價', '元'], ...ASSETS[k].specs]) if (p[s[0]] !== q[s[0]] && (p.name === q.name || p.g < 0 || q.g < 0)) o.push([`${tr(ASSETS[k].t)}${gap}${tr(s[1])}`,`${p[s[0]].toLocaleString()} ${s[2]}`, `${q[s[0]].toLocaleString()} ${s[2]}`]); } for (const k of FEES) if (a.A[k].price !== b.A[k].price) o.push([PRICES[k][1], a.A[k].price.toLocaleString() + ' 元', b.A[k].price.toLocaleString() + ' 元']); return o.map(r => r.map(c => tr(c))); }
const sg = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v)).toLocaleString(), cmpRows = (a, b) => [['PD 合計（萬）', 't', 1e4], ['直接損失（萬）', 'd', 1e4], ['連帶損失（萬）', 'c', 1e4], ['重置成本（萬）', 'T', 1e4], ['停機容量（kWp）', 'kw', 1], ['受損模組（片）', 'mods', 1]].map(([t, k, u]) => [tr(t), Math.round(a[k] / u).toLocaleString(), Math.round(b[k] / u).toLocaleString(), sg(Math.round(b[k] / u) - Math.round(a[k] / u))]);
const same = (a, b) => JSON.stringify([a.inc, a.where, a.P, a.A, a.t]) === JSON.stringify([b.inc, b.where, b.P, b.A, b.t]);
function compare(full) {
  say('base', base ? '改設為新基準' : '設為比較基準'); if (!base || !full || !sim.done) { $('cmp').hidden = true; return; } const b = snapNow(), is = same(base, b); $('cmp').hidden = false; $('cname').textContent = tr(is ? 'A 已設定。改變條件、資產或位置後再跑一次，這裡會列出差異。' : `A 為基準（${INC[base.inc][0]}，${base.where}），B 為目前結果。`); $('cbar').hidden = $('cdiff').hidden = $('ctab').hidden = is; if (is) return;
  const m = Math.max(base.t, b.t, 1); $('cbar').innerHTML = [['A', base.t, ''], ['B', b.t, 'cur']].map(r => `<b>${r[0]}</b><span><i class="${r[2]}" style="width:${r[1] / m * 100}%"></i></span><b>${tr(big(r[1]))}</b>`).join(''); const D = diffs(base, b); $('cdiff').tBodies[0].innerHTML = D.length ? `<tr><th>${tr('改變的條件')}</th><th>A</th><th>B</th></tr>` + D.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('') : ''; $('ctab').tBodies[0].innerHTML = `<tr><th>${tr('結果')}</th><th>A</th><th>B</th><th>${tr('差額')}</th></tr>` + cmpRows(base, b).map(r => `<tr>${r.map((c, i) => i === 3 ? `<td><strong>${c}</strong></td>` : `<td>${c}</td>`).join('')}</tr>`).join('');
}
$('base').onclick = () => { base = snapNow(); compare(true); tip('已設為基準 A。改條件或資產後再跑一次，就會並排比較。'); }; $('unbase').onclick = () => { base = null; compare(true); };
// ---- 風速損失曲線 ----
let crv = null, ref = null, job = 0, ws = [];
const cKey = () => { const { wind, ...p } = P.typhoonInc; return JSON.stringify([p, specOnly(A), Object.keys(A).map(k => A[k].price), last && [last.x, last.z]]); };
const WINDS = [20, 45, 70, 30, 55, 40, 65, 25, 50, 35, 60];
function cnote() { const busy = crv && crv.pts.length < WINDS.length && job === crv.id; $('cgo').disabled = playing; $('cgo').textContent = tr(busy ? '停止計算' : crv ? '以目前條件重算' : '計算曲線'); $('cnote').textContent = tr(busy ? `計算中，已完成 ${crv.pts.length} / ${WINDS.length} 個風速。` : crv && crv.key !== cKey() ? '條件或資產已變更。重算後，原曲線會保留為虛線對照。' : crv ? peakText() : '用目前的颱風條件、資產與點選位置，計算 20 到 70 m/s 的 PD。'); }
const sorted = c => c.pts.slice().sort((a, b) => a.v - b.v); function peakText() { const p = sorted(crv), T = crv.T, f = p.find(q => q.t > T * .01), m = p.reduce((a, b) => b.t > a.t ? b : a); return f ? `從約 ${f.v} m/s 起損失超過重置成本 1%。最高 ${big(m.t)}（${m.v} m/s），占 ${(m.t / T * 100).toFixed(0)}%。` : '70 m/s 以內損失都不到重置成本 1%。'; }
function stopCurve() { ws.forEach(w => w.terminate()); ws = []; job++; }
$('cgo').onclick = () => {
  const busy = crv && crv.pts.length < WINDS.length && job === crv.id; if (busy) { stopCurve(); crv = ref; ref = null; draw(); cnote(); return; } stopCurve(); if (crv && crv.pts.length === WINDS.length && crv.key !== cKey()) ref = crv; const id = ++job, T = last ? clone(last) : north(4); crv = { id, key: cKey(), pts: [], T: total(A, plant), where: T.name, lineK: P.typhoonInc.lineK, moor: A.moor.name, dir: P.typhoonInc.dir }; const c = crv, got = (v, d, k, off) => { if (id !== job) return; c.pts.push({ v, d, c: k, t: d + k, off }); draw(); cnote(); }; cnote(); draw();
  const n = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)), slow = async left => { const s = new Sim(clone(A), plant), p = clone(P.typhoonInc), a = clone(A); for (const v of left) { s.start('typhoonInc', { ...p, wind: v }, T); while (!s.done) { const t = performance.now(); while (!s.done && performance.now() - t < 14) s.step(); await new Promise(r => setTimeout(r)); if (id !== job) return; } const q = cost(s, a); got(v, q.d, q.c, s.elec.n); } };
  for (let i = 0; i < n; i++) { const mine = WINDS.filter((_, j) => j % n === i); try { const w = new Worker(new URL('./curve.js', import.meta.url), { type: 'module' }); ws.push(w); const fin = new Set(); w.onmessage = e => { fin.add(e.data.v); got(e.data.v, e.data.d, e.data.c, e.data.off); }; w.onerror = () => { w.onerror = null; w.terminate(); if (id === job) slow(mine.filter(v => !fin.has(v))); }; w.postMessage({ id, winds: mine, P: P.typhoonInc, A, T, plant: plant.config }); } catch { slow(mine); } }
};
function draw() {
  const on = crv && crv.pts.length; $('chart').hidden = $('ctd').hidden = !on; if (!on) return; const s = $('csv'), W = s.clientWidth; if (!W) return; const H = 230, l = 52, r = 14, t = 16, b = 30, p = sorted(crv), q = ref ? sorted(ref) : null, mx0 = Math.max(1e6, ...p.map(a => a.t), ...(q || []).map(a => a.t)), st = [1, 2, 2.5, 5, 10].map(k => k * 10 ** Math.floor(Math.log10(mx0 / 4))).find(k => k * 4 >= mx0) || mx0 / 4, mx = st * 4, X = v => l + (v - 20) / 50 * (W - l - r), Y = v => H - b - v / mx * (H - t - b), path = a => a.map((d, i) => `${i ? 'L' : 'M'}${X(d.v).toFixed(1)} ${Y(d.t).toFixed(1)}`).join('');
  s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.innerHTML = [0, 1, 2, 3, 4].map(i => `<line x1="${l}" x2="${W - r}" y1="${Y(st * i)}" y2="${Y(st * i)}" stroke="var(--line)"/><text x="${l - 8}" y="${Y(st * i) + 4}" text-anchor="end">${wan(st * i)}</text>`).join('') + [20, 30, 40, 50, 60, 70].map(v => `<text x="${X(v)}" y="${H - 8}" text-anchor="${v === 70 ? 'end' : 'middle'}">${v}${v === 70 ? ' m/s' : ''}</text>`).join('') + `<text x="${l}" y="${8}">${tr(`PD 萬元${q ? '。實線目前，虛線前次' : ''}`)}</text>` + (q ? `<path d="${path(q)}" fill="none" stroke="var(--off)" stroke-width="2" stroke-dasharray="6 5"/>` : '') + `<path d="${path(p)}" fill="none" stroke="var(--hot)" stroke-width="2.5" stroke-linejoin="round"/>` + p.map(d => `<circle cx="${X(d.v)}" cy="${Y(d.t)}" r="4.5" fill="var(--hot)" stroke="var(--bg)" stroke-width="2"/>`).join('') + `<line id="cx" y1="${t}" y2="${H - b}" stroke="var(--ink)" visibility="hidden"/>`;
  s.onpointermove = s.onpointerdown = e => { const x = (e.clientX - s.getBoundingClientRect().left), d = p.reduce((a, c) => Math.abs(X(c.v) - x) < Math.abs(X(a.v) - x) ? c : a), o = q?.find(a => a.v === d.v), n = $('cx'); n.setAttribute('x1', X(d.v)); n.setAttribute('x2', X(d.v)); n.setAttribute('visibility', 'visible'); const c = $('ct'); c.hidden = false; c.innerHTML = `${d.v} m/s<br>PD ${tr(big(d.t))}<br>${tr('直接')} ${tr(big(d.d))}${o ? `<br>${tr('前次')} ${tr(big(o.t))}` : ''}`; c.style.left = Math.max(0, Math.min(W - c.offsetWidth, X(d.v) + (X(d.v) > W / 2 ? -c.offsetWidth - 10 : 10))) + 'px'; }; s.onpointerleave = () => { $('ct').hidden = true; $('cx')?.setAttribute('visibility', 'hidden'); };
  $('ctb').tBodies[0].innerHTML = p.map(d => `<tr><td>${d.v} m/s</td><td>${wan(d.t)}</td><td>${d.off} / ${plant.UNITS}</td></tr>`).join('');
}
const cro = new ResizeObserver(() => draw()); cro.observe($('curve'));
// ---- 報告 ----
let dl = null, rep = null, shot = null;
const today = () => { const d = new Date(); return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`; };
function reportData() { const B = cost(sim, sim.A), T = total(sim.A, sim.plant), b = snapNow(), full = crv && crv.pts.length === WINDS.length; const en = lang === 'en', two = a => a.map(r => r.map(c => tr(c))), R = claim(sim, C), a = adviceFor(sim.inc, lang), per = u => amount(1, u).slice(2);
  return { plant: R.plant, date: today(), inc: tr(INC[sim.inc][0]), where: tr(sim.T.name), shot, total: nt(B.t), pct: tr(pctText(B.t, T)), d: B.d, c: B.c, dt: nt(B.d), ct: nt(B.c), verdict: tr(sim.verdict), off: tr(offText(sim.elec)),
    notice: NOTICE[lang] + (en ? '' : '。'), disclaimer: DISCLAIMER[lang] + (en ? '' : '。'), dims: describe(R.dims).map(d => [d.name, d.key, itemText(d)]), claim: [...pdRows(R.pd), ...biRows(R.bi)].map(r => [r[0], r[1], r[4]]), claimNet: [2, 9], advice: { cols: COLUMNS.map(c => c[lang]), rows: a.loss.map((_, i) => COLUMNS.map(c => a[c.id][i])) },
    cond: two(list(sim.inc, JSON.parse(simP))), log: two(sim.events.map(e => [e.t, e.text])), facts: two(facts()), bill: [...B.rows.map(r => [r.model ? tr(r.name) + (en ? ` (${tr(r.model)})` : `（${r.model}）`) : tr(r.name), qty(r), sim.A[r.k].price.toLocaleString(), Math.round(r.a + r.b).toLocaleString()]), [tr('合計'), '', '', Math.round(B.t).toLocaleString()]], cmp: base && !same(base, b) ? { diff: diffs(base, b), rows: cmpRows(base, b) } : null, curve: full ? { pts: sorted(crv), ref: ref ? sorted(ref) : null, max: Math.max(1e6, ...crv.pts.map(p => p.t), ...(ref?.pts || []).map(p => p.t)), note: tr(`颱風，風從${DIRS[crv.dir]}方，繫固「${crv.moor}」剩餘強度 ${crv.lineK}%，位置：${crv.where}。`) } : null, assets: [...Object.keys(ASSETS).map(k => [tr(ASSETS[k].t), [tr(sim.A[k].name), ...ASSETS[k].specs.map(s => `${tr(s[1])} ${sim.A[k][s[0]].toLocaleString()} ${tr(s[2])}`)].join(en ? ', ' : '，'), `${sim.A[k].price.toLocaleString()} / ${per(ASSETS[k].u)}`]), ...FEES.map(k => [tr(PRICES[k][1]), '', `${sim.A[k].price.toLocaleString()} / ${per(PRICES[k][2])}`])] }; }
$('report').onclick = async () => { rep = null; $('dpdf').disabled = true; $('rp').textContent = ''; say('rmsg', '正在排版…'); $('dr').showModal(); $('dr').scrollTop = 0; try { shot = view ? view.shot(sim, clockT) : null; const { pages } = await import('./report.js'); rep = await pages(reportData()); $('rp').replaceChildren(...rep.flatMap((c, i) => { const m = new Image(), t = document.createElement('div'); m.src = c.toDataURL('image/jpeg', .85); m.alt = tr(`報告第 ${i + 1} 頁`); t.className = 'sr'; t.textContent = rep.text[i]; return [m, t]; })); say('rmsg', `共 ${rep.length} 頁。`); $('dpdf').disabled = false; } catch (e) { console.error(e); say('rmsg', '報告產生失敗，請再試一次。'); } };
const fname = () => `${lang === 'en' ? 'floating-solar-loss' : '水上型太陽能損失'}_${tr(INC[sim.inc][0]).replaceAll(' ', '-')}_${today().replaceAll('/', '')}`; async function give(name, data, at = 'rmsg') { try { await dl.save({ filename: name, data }); say(at, '已下載。'); } catch (e) { say(at, e?.code === 'declined' ? '已取消下載。' : e?.code === 'host_unavailable' ? '這個 App 無法存檔，請用瀏覽器開啟這個頁面。' : '下載失敗，請再試一次。'); } }
$('dpdf').onclick = async () => { if (!rep) return; const { pdf } = await import('./report.js'); give(fname() + '.pdf', await pdf(rep)); }; $('djpg').onclick = async () => { if (shot) give(fname() + '.jpg', await (await new Promise(r => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); c.toBlob(b => r({ arrayBuffer: () => b.arrayBuffer() }), 'image/jpeg', .92); }; i.src = shot; })).arrayBuffer()); }; $('rc').onclick = () => $('dr').close();
// ---- 簡報摘要、JSON 與 CSV ----
const exported = kind => { if (!sim.inc) return ''; const R = record(sim, C, today()); return { brief: briefing, json: toJSON, csv: toCSV }[kind](R); };
function showText(title, msg, t) { say('dth', title); say('dtm', msg); $('dtx').value = t; $('dt').showModal(); $('dtx').focus(); $('dtx').select(); }
$('dtc').onclick = () => $('dt').close();
async function clip(t) { // 先用剪貼簿 API，沒有權限時改用選取複製，兩者都不行才請使用者手動複製
  try { await navigator.clipboard.writeText(t); return true; } catch { }
  const a = document.createElement('textarea'); a.value = t; a.readOnly = true; a.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px'; document.body.append(a); a.select(); a.setSelectionRange(0, t.length); let ok = false; try { ok = document.execCommand('copy'); } catch { } a.remove(); return ok;
}
let copied = 0;
$('copy').onclick = async () => { const t = exported('brief'); if (await clip(t)) { clearTimeout(copied); $('copy').textContent = tr('已複製'); say('xmsg', '簡報摘要已複製。'); copied = setTimeout(() => $('copy').textContent = tr('複製簡報摘要'), 1800); } else showText('簡報摘要', '瀏覽器不允許自動複製。文字已全選，請長按或按複製鍵。', t); };
for (const k of ['json', 'csv']) $('x' + k).onclick = () => { const t = exported(k); if (dl) give(`${fname()}.${k}`, t, 'xmsg'); else showText('匯出內容', '這個畫面無法下載檔案，請從下方複製內容。', t); };
// ---- 儲存情境：登入時存在個人資料區，手機與電腦共用；否則存在這台裝置 ----
let items = store.get('fpv-saved', []), db = null, path = ''; if (!Array.isArray(items)) items = [];
const mod = id => { const b = plant.blocks[id / 12 | 0]; return { kind: 'module', id, name: plant.modName(id), x: b.x, y: .7, z: b.z }; };
const north = (inset = -2) => { const I = plant.ISL[0]; return { kind: 'water', name: `浮島 ${I.n} 北側水面`, x: Math.round(I.x), y: 0, z: Math.round(I.z - plant.HD + inset) }; }; // 第一座浮島的北緣，inset 為往島內的距離
const middle = () => { const { NISL, BX, BZ, bid } = plant; return bid(Math.min(2, NISL - 1), Math.min(2, BX - 1), Math.min(8, BZ - 1)) * 12 + 3; };
const demos = () => [{ demo: 1, kind: 'scene', name: '範例：16 級北風，繫固老化', inc: 'typhoonInc', P: { wind: 52, dir: 0, lineK: 60 }, T: north() }, { demo: 1, kind: 'scene', name: '範例：施工吊物墜落浮台', inc: 'impactInc', P: { obj: 'crane', mass: 3000, speed: 14 }, T: mod(middle()) }, { demo: 1, kind: 'scene', name: '範例：變壓器油火，保護失效', inc: 'stationInc', P: { mode: 'tr', prot: false }, T: { kind: 'station', id: 'tr', name: '升壓變壓器', x: plant.station.tr.x, y: 3.6, z: plant.station.tr.z } }].map(s => ({ ...s, cfg: plant.config }));
// 點選位置只在同一種案場配置有效。沒有記錄配置的舊情境屬於標準案場
const here = (c = DEFAULT_PLANT.config) => Object.entries(plant.config).every(([k, v]) => c?.[k] === v);
const okT = ({ T: t, cfg }) => t && here(cfg) && typeof t.name === 'string' && [t.x, t.z].every(Number.isFinite) && ({ module: plant.MODS, inverter: plant.INVS, acb: plant.NISL, trunk: plant.NISL, line: plant.lines.length }[t.kind] > t.id && t.id >= 0 && Number.isInteger(t.id) || t.kind === 'station' && !!plant.stations[t.station ?? 0]?.[t.id] || ['water', 'bank'].includes(t.kind)) ? t : null;
const all = () => [...items, ...demos()], desc = s => tr(s.kind === 'assets' ? '資產組合' : `${INC[s.inc]?.[0] || ''}，${okT(s)?.name || '未指定位置'}`);
function slist() { $('slist').innerHTML = all().map((s, i) => `<li><b>${esc(s.demo ? tr(s.name) : s.name)}</b><p>${esc(desc(s))}</p><div class="row" style="margin:0"><button class="b" data-i="${i}" data-a="use">${tr(s.kind === 'assets' ? '套用' : '載入')}</button>${s.kind === 'scene' && okT(s) ?`<button class="b" data-i="${i}" data-a="run">${tr('載入並執行')}</button>` : ''}${s.demo ? '' : `<button class="b" data-i="${i}" data-a="del">${tr('刪除')}</button>`}</div></li>`).join(''); $('where').textContent = tr(db ? '只有你看得到，手機與電腦共用。' : '目前存在這台裝置。'); }
async function put(kind) { const n = $('sname').value.trim(); if (!n) { say('smsg', '請先輸入名稱。'); $('sname').focus(); return; } if (kind === 'scene' && cur === 'look') { say('smsg', '請先在「事故」選一種事故。'); return; } const s = clone({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), kind, name: n, at: Date.now(), A, ...(kind === 'scene' ? { inc: cur, P: P[cur], T: last, cfg: plant.config } : {}) }); $('save1').disabled = $('save2').disabled = true; try { if (db) await db.doc(`${path}/${s.id}`).set(s); if (!items.some(x => x.id === s.id)) items.unshift(s); if (!db) store.set('fpv-saved', items); $('sname').value = ''; say('smsg', kind === 'scene' && !last ? '已儲存。尚未點選位置，載入後請自行點選。' : '已儲存。'); slist(); } catch { say('smsg', '儲存失敗，請稍後再試。'); } $('save1').disabled = $('save2').disabled = false; }
$('save1').onclick = () => put('scene'); $('save2').onclick = () => put('assets');
let arm = null; $('slist').onclick = async e => { const b = e.target.closest('[data-a]'); if (!b) return; const s = all()[+b.dataset.i]; if (!s) return; if (b.dataset.a === 'del') { if (arm !== s.id) { arm = s.id; b.textContent = tr('確定刪除'); setTimeout(() => { arm = null; if (b.isConnected) b.textContent = tr('刪除'); }, 3000); return; } try { if (db) await db.doc(`${path}/${s.id}`).delete(); items = items.filter(x => x.id !== s.id); if (!db) store.set('fpv-saved', items); say('smsg', '已刪除。'); slist(); } catch { say('smsg', '刪除失敗，請稍後再試。'); } return; }
  if (s.A) { A = fixAssets(s.A); assets(); } if (s.kind === 'scene' && INC[s.inc]) { P[s.inc] = fixP(s.inc, s.P); last = okT(s) || last; pick(s.inc); if (view) view.mark(last); } assetChanged(); if (b.dataset.a === 'run') fire(last); else { say('smsg', `已載入「${s.name}」。`); if (s.kind === 'scene') tab('inc'); else tab('ast'); } };
// 放在一般網站時沒有宿主提供的存檔功能，改用瀏覽器下載
const webSave = { save: async ({ filename, data }) => { const u = URL.createObjectURL(new Blob([data])), l = document.createElement('a'); l.href = u; l.download = filename; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } };
async function caps() { const C = window.claude; if (!C?.use) { dl = webSave; $('dpdf').hidden = $('djpg').hidden = false; return; } C.use('downloads').then(d => { dl = d; $('dpdf').hidden = $('djpg').hidden = !d; }).catch(() => { }); try { const [d, u] = await Promise.all([C.use('db'), C.use('user')]); if (!d || !u) return; const id = await u.id(); if (!id) return; path = `data/users/${id}`; const local = items.slice(); d.collection(path).onSnapshot(async sn => { const got = sn.docs.map(x => x.data()).filter(x => x && typeof x.name === 'string' && ['scene', 'assets'].includes(x.kind)); if (!db) { if (sn.metadata?.fromCache) return; db = d; for (const s of local) if (!got.some(x => x.id === s.id)) try { await d.doc(`${path}/${s.id}`).set(s); got.push(s); } catch { return; } store.set('fpv-saved', []); } items = got.sort((a, b) => (b.at || 0) - (a.at || 0)); slist(); }, () => { }); } catch { } }
// ---- 觸發 ----
const STORM = { typhoonInc: p => Math.min(1, Math.max(.25, (p.wind - 14) / 32)), mooringInc: p => Math.min(.8, p.wind / 55), lightningInc: () => .72, hailInc: () => .55, stationInc: p => p.mode === 'flood' ? .7 : 0, fireInc: p => p.sky === 'rain' ? .4 : 0 };
function fire(T) {
  if (cur === 'look') return look(T); stopCurve(); if (crv && crv.pts.length < WINDS.length) { crv = ref; ref = null; draw(); } last = T; const p = clone(P[cur]), inc = cur; simP = JSON.stringify(p); if (inc === 'stationInc') T = { ...T, name: p.mode === 'flood' ? '場區淹水' : '變壓器內部故障' }; if (inc === 'impactInc') { const o = OBJ.find(q => q[0] === p.obj); p.mode = o[4]; p.shape = o[5]; p.name = o[1].slice(0, -2); }
  sim.A = clone(A); sim.reset(); view.clear(); view.mark(T); view.stormT = STORM[inc]?.(p) || 0; view.weather(inc, p); view.rainOn = ['typhoonInc', 'stationInc', 'lightningInc', 'hailInc'].includes(inc) || p.sky === 'rain'; if (inc === 'mooringInc' && !view.xray) xr(true); playing = true; paused = skip = false; $('pause').textContent = tr('暫停'); say('xmsg', ''); $('run').className = 'on'; tip(`${INC[inc][0]}：${T.name}`); wait = 0; if (mSheet.matches) sheet('peek'); $('again').disabled = false; stale();
  if (inc === 'impactInc') { let h = null; if (p.mode === 'drift') { const s = new Sim(clone(A), plant); s.start(inc, p, T); h = s.hitAt; } wait = p.mode === 'fall' || h ? view.drop(p, T, h) : .3; } else if (inc === 'lightningInc') { view.strike(T); wait = .12; } else if (inc === 'typhoonInc') wait = .6; else if (inc === 'hailInc') { view.hail(T, p); wait = 1.2; }
  pending = () => { sim.start(inc, p, T); view.fireHold = 14; view.dirty(); result(); if (sim.done) finish(); };
}
function finish() { playing = skip = false; $('run').className = ''; if (['typhoonInc', 'lightningInc', 'mooringInc', 'hailInc'].includes(sim.inc)) { view.stormT = .12; view.rainOn = false; view.atmo.set('afterStorm', 1, 3.5); } view.dirty(); result(true); stale(); const c = cost(sim, sim.A); tip(sim.verdict || `PD ${big(c.t)}，連帶損失占 ${c.t ? Math.round(c.c / c.t * 100) : 0}%。點別處可再模擬。`); if (mOne.matches) tab('res'); if (mSheet.matches && snap === 'peek') sheet('half'); }
function look(T) { view.mark(T); const a = A, { units, moduleUnit, inverters, trunks, INVS, NISL } = plant, d = { module: () => { const u = units[moduleUnit[T.id]]; return `${T.name}。${a.module.name}，與同單元其餘 ${u.count - 1} 片串聯，接到 ${inverters[u.inv].name}。`; }, inverter: () => { const { strings } = inverters[T.id]; return `${T.name}。${a.inv.name}，額定 ${a.inv.kw} kW，接 ${strings.length} 串共 ${strings.reduce((n, u) => n + units[u].count, 0)} 片。`; }, acb: () => `${T.name}。${a.acb.name}，匯集該島 ${INVS / NISL} 台 Inverter 的交流電。`, trunk: () => `${T.name}。${a.trunk.name}，長約 ${trunks[T.id].len} m，預留 ${a.trunk.slack} m 餘長。`, line: () => `${T.name}。${a.moor.name}，單組容量 ${a.moor.kn} kN，接到池底混凝土錨塊。`, station: () => `${T.name}。${a[T.id].name}，帶電部位離地 ${a[T.id].base} m。`, water: () => '開放水面。水深 4 m，中央水道供電纜與維修船通行。', bank: () => '堤岸。拋石護坡，堤頂高出水面 1.6 m，兼維修道路。' }[T.kind]; tip(d ? d() : T.name); }
// ---- 按鈕 ----
const rerun = () => { if (!last || playing) return; if (cur === 'look') pick(sim.inc || 'typhoonInc'); fire(last); }; $('again').onclick = $('again2').onclick = rerun;
$('reset').onclick = () => { playing = false; pending = null; sim.A = clone(A); sim.reset(); last = null; view.clear(); view.mark(null); view.stormT = 0; view.atmo.set('clearAfternoon'); $('run').className = ''; result(); form(); stale(); hint(); };
const runText = () => { $('pause').textContent = tr(paused ? '繼續' : '暫停'); $('spd').textContent = tr(speed + ' 倍速'); };
$('pause').onclick = () => { paused = !paused; runText(); }; $('spd').onclick = () => { speed = { 1: 2, 2: 5, 5: 1 }[speed]; runText(); }; $('skip').onclick = () => { skip = true; paused = false; wait = 0; tip('計算中…'); };
const press = (b, v) => $(b).setAttribute('aria-pressed', v), xr = v => { view.xray = v; press('bx', v); };
$('cams').onclick = e => { const v = e.target.dataset.v; if (v) { view.moved = 1; view.view(v); } }; $('bx').onclick = () => { xr(!view.xray); if (view.xray) view.view('under'); }; $('bl').onclick = () => { labelsOn = !labelsOn; press('bl', labelsOn); }; $('bm').onclick = () => { const v = $('bm').getAttribute('aria-pressed') !== 'true'; press('bm', v); view.setMark(v); };
$('openm').onclick = () => $('dm').showModal(); $('mc').onclick = () => $('dm').close();
// ---- 音效：預設靜音，不記住偏好。AudioContext 只在這個點擊事件裡同步建立或恢復 ----
const audio = new ClimateAudio(), soundText = () => { $('snd').textContent = tr(audio.muted ? '音效關' : '音效開'); press('snd', !audio.muted); };
$('snd').onclick = () => { const want = audio.muted; audio.toggle(); soundText(); if (want && audio.muted && !audio.disposed) tip('這個瀏覽器不支援音效。'); };
// ---- 畫質：沒有選過時，手機用平衡、桌機用高畫質 ----
const TIERS = ['high', 'balanced', 'low']; let tier = null; try { tier = localStorage.getItem('fpv-quality'); } catch { }
if (!TIERS.includes(tier)) tier = Math.min(screen.width, innerWidth) < 820 || matchMedia('(pointer:coarse)').matches ? 'balanced' : 'high';
const quality = t => { tier = t; for (const b of $('qual').children) b.setAttribute('aria-pressed', b.dataset.q === t); view?.setQuality(t); };
$('qual').onclick = e => { const t = e.target.dataset.q; if (!t) return; quality(t); try { localStorage.setItem('fpv-quality', t); } catch { } };
// ---- 切換語系：只重畫文字。模擬、鏡頭、抽屜、分頁、捲動位置與展開狀態都維持原樣 ----
let labels = () => { };
function language(l) {
  if (l === lang) return; setLang(l); try { localStorage.setItem('fpv-lang', lang); } catch { }
  const at = [...document.querySelectorAll('.pane')].map(p => [p, p.scrollTop]); relabel(); chips(); form(); assets(); slist(); sheet(snap); runText(); soundText(); $('copy').textContent = tr('複製簡報摘要'); result(sim.done); cnote(); draw(); labels();
  for (const id in said) $(id).textContent = tr(said[id]); for (const [p, y] of at) p.scrollTop = y;
}
$('lang').onclick = e => { const l = e.target.dataset.l; if (l) language(l); };
chips(); form(); assets(); slist(); tab('inc'); sheet('peek'); quality(tier); result(); cnote(); hint(); caps();
// ---- 3D 與主迴圈 ----
try {
  await new Promise(r => setTimeout(r, 30)); const { View } = await import('./view.js'); const cv = $('cv'); view = new View(cv, tier, plant); view.audio = audio;
  // wide 為標籤寬度的快取，換案場或語系時清空。全景標籤互相重疊時由 spreadLabels() 分開，引線以 --dx 與 --up 指回原錨點
  let W = 1, H = 1, lab = [], wide = []; const pin = ({ s, x, y }, o = { dx: 0, up: 0 }) => { s.style.transform = `translate(${(x + o.dx).toFixed(1)}px,${(y - o.up).toFixed(1)}px) translate(-50%,-100%)`; };
  const tags = () => { wide = []; lab =view.labels.map(l => { const s = document.createElement('span'); s.textContent = tr(l.t); return s; }); $('lab').replaceChildren(...lab); }; tags(); const size =() => { const r = $('stage').getBoundingClientRect(), w0 = W; W = Math.max(1, r.width); H = Math.max(1, r.height); view.size(W, H); if (!view.moved && !view.fly && (!mSheet.matches || W !== w0)) view.view('all', 1); }; size(); view.view('all', 1); // 手機抽屜只改變高度，鏡頭維持原位
  const ro = new ResizeObserver(() => { size(); if (view.fc) view.r.render(view.scene, view.cam); }); ro.observe($('stage'));
  let dn = null; const pts = new Set(); cv.addEventListener('pointerdown', e => { pts.add(e.pointerId); dn = pts.size > 1 ? null : [e.clientX, e.clientY, performance.now()]; }); addEventListener('pointercancel', e => pts.delete(e.pointerId)); addEventListener('pointerup', e => { pts.delete(e.pointerId); if (!dn || e.target !== cv) return; const far = Math.hypot(e.clientX - dn[0], e.clientY - dn[1]); if (far < 8 && performance.now() - dn[2] < 600) { const r = cv.getBoundingClientRect(), T = view.pick((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2, probe); if (T) fire(T); } dn = null; });
  cv.addEventListener('keydown', e => { if (e.key === 'Enter') { const T = view.pick(0, 0, probe); if (T) fire(T); } });
  // 「直接看結果」每幀的計算時間：一般裝置 45 毫秒。算圖很慢時（例如沒有 GPU），改成與上一幀算圖耗時相同，
  // 最多 1 秒，避免計算只分到極少時間而遲遲不結束。固定步長不變，所以結果與裝置快慢無關
  let t0 = performance.now(), budget = 45, spent = 0; const v = view.tmp.clone();
  const tick = (dt, wall = dt) => {
    clockT += dt; if (playing && !paused) { if (wait > 0) wait -= dt; else if (pending) { const f = pending; pending = null; f(); } else if (skip) { const s = performance.now(); while (!sim.done && performance.now() - s < budget) sim.step(); spent = performance.now() - s; if (sim.done) finish(); else if (++fc % 12 === 0) result(); } else { const slow = wall > .12; acc += (slow ? Math.min(wall, .45) : Math.min(dt, .05)) * speed * (sim.phase === 'fire' ? 18 : 100); const cap = slow ? 72 : 14; let n = Math.min(acc | 0, cap); const planned = n; acc -= slow ? n : acc | 0; const slice = slow ? Math.min(280, Math.max(26, wall * 220)) : 26; const s = performance.now(); let ran = 0; while (n-- > 0 && !sim.done && performance.now() - s < slice) { sim.step(); ran++; } if (slow && !sim.done) acc += planned - ran; if (sim.done) finish(); else if (++fc % 14 === 0) { result(); tip(`${sim.label()}　${sim.phase === 'storm' ? `陣風 ${sim.vNow.toFixed(0)} m/s，斷纜 ${sim.ln.filter(l => !l.ok).length} 組` : sim.phase === 'fire' ? `燃燒中 ${sim.active.length} 片，累計 ${sim.burnt()} 片` : INC[sim.inc][0]}`); } } }
    view.frame(sim, dt, clockT, playing);
    const far = []; view.labels.forEach((l, i) => { const s = lab[i]; v.copy(l.p); const d = v.distanceTo(view.cam.position); v.project(view.cam); const on = labelsOn && v.z < 1 && (!l.max || d < l.max) && (!l.x || view.xray) && Math.abs(v.x) < .97 && v.y < .8 && v.y > -.9; s.style.display = on ? '' : 'none'; if (!on) return; const q = { s, x: (v.x + 1) * W / 2, y: (1 - v.y) * H / 2 - 12 }; if (l.s || l.g) { q.w = wide[i] ||= s.offsetWidth; far.push(q); } else pin(q); });
    spreadLabels(far).forEach((o, i) => { const q = far[i]; pin(q, o); q.s.style.setProperty('--dx', `${o.dx}px`); q.s.style.setProperty('--up', `${o.up}px`); });
  };
  labels = () => { wide = []; view.labels.forEach((l, i) => { lab[i].textContent = tr(l.t); }); };
  // 換案場，不重新載入頁面。input 為 'small'、'standard'、'large' 或設定物件，超出範圍的數值會調整到允許範圍並列在 warnings
  // 先確認設定並建好資料，成功後才一次更換案場、模擬、3D 場景與介面。與舊案場有關的結果、比較基準、曲線與報告全部清除，資產與事故條件保留
  const rebuildPlant = input => {
    const { config, clamped, warnings } = resolvePlantConfig(input), next = buildPlant(config);
    stopCurve(); playing = paused = skip = false; pending = last = base = simP = crv = ref = rep = shot = null; wait = acc = 0; plant = next; draft = { ...config }; sim = new Sim(clone(A), plant); probe = new Sim(undefined, plant);
    view.rebuildPlant(plant); view.atmo.set('clearAfternoon'); tags(); $('run').className = ''; if ($('dr').open) $('dr').close();
    say('xmsg', ''); runText(); heads(); result(); compare(); form(); slist(); stale(); draw(); hint(); return { config, clamped, warnings, summary: derivePlantSummary(config, A) };
  };
  const loop = n => { if (window.__stop) return; const gap = n - t0, dt = Math.min(.1, gap / 1000); t0 = n; budget = Math.max(45, Math.min(1000, gap - spent)); spent = 0; if (!document.hidden) tick(dt, gap / 1000); requestAnimationFrame(loop); };
  window.__fpv = { get A() { return A; }, get sim() { return sim; }, get crv() { return crv; }, get plant() { return plant; }, view, audio, tick, fire, set: pick, P, exported, rebuildPlant };
  // 唯讀診斷資訊，供自動化測試使用
  Object.defineProperty(window, '__fpvDebug', { value: Object.freeze({
    get quality() { return view.quality; }, get dpr() { return view.r.getPixelRatio(); }, get shadowMapSize() { return view.sun.shadow.map?.width ?? view.sun.shadow.mapSize.x; }, get particleScale() { return view.particleScale; },
    get shadowsEnabled() { return view.r.shadowMap.enabled && view.sun.castShadow; }, get fireLightPresent() { return !!view.fl?.isPointLight && view.fl.parent === view.scene; }, get camPos() { return view.cam.position.toArray(); },
    get lang() { return lang; }, get simInc() { return sim.inc; }, get simPlaying() { return playing; }, get simDone() { return sim.done; }, incidents: Object.keys(INC).filter(k => k !== 'look').length,
    get islands() { return plant.NISL; }, get panels() { return plant.MODS; }, get inverters() { return plant.INVS; }, get stations() { return plant.stations.length; }, get plant() { return derivePlantSummary(plant.config, A); },
    get memory() { const { geometries, textures } = view.r.info.memory; return { geometries, textures }; }, get cameraLimits() { return view.limits; }, get shadowFrustum() { const { left, right, top, bottom, near, far } = view.sun.shadow.camera; return { left, right, top, bottom, near, far }; },
    get atmosphereMode() { return view.atmo.mode; }, get pmremRebuilds() { return view.atmo.pmremRebuilds; }, get pmremDisposals() { return view.atmo.pmremDisposals; }, get activeEnvTargets() { return view.atmo.activeEnvTargets; },
    get waterShaderActive() { return view.sea.active; }, get skyShaderActive() { return view.atmo.active; }, get equipmentStats() { return view.equipmentStats; }, get effectsStats() { return view.effects.stats; },
    get audioMuted() { return audio.muted; }, get audioContextCreated() { return audio.contextCreated; }, get audioUnlocked() { return audio.unlocked; }, get audioActiveLayers() { return audio.activeLayers; }, get audioDisposed() { return audio.disposed; },
  }) }); rebuild = rebuildPlant; builder(); view.dirty(); $('boot').remove(); requestAnimationFrame(loop);
} catch (e) { console.error(e); $('boot').textContent = tr('這個裝置無法顯示 3D 畫面。請更新瀏覽器，或改用電腦開啟。'); }
// ---- 離線展示：Service Worker 啟用且檔案都在快取裡，才顯示就緒 ----
async function offline() {
  if (!('serviceWorker' in navigator)) return; await navigator.serviceWorker.register('./sw.js').catch(() => { }); await navigator.serviceWorker.ready;
  const hit = await Promise.all(['./', 'app.js', 'claims.js', 'advice.js', 'i18n.js', 'export.js', 'view.js', 'landscape.js', 'water.js', 'atmosphere.js', 'equipment.js', 'effects.js', 'audio.js', 'textures.js', 'vendor/three/three.module.min.js', 'vendor/three/addons/controls/OrbitControls.js'].map(f => caches.match(f))); $('offline-badge').hidden = !hit.every(Boolean);
}
offline().catch(() => { });
