// 損失報告：同一份內容畫成 A4 頁面並輸出 PDF。版面文字以中文為鍵值，依目前語系輸出
import { plantScale } from './advice.js';
import { lang, tr } from './i18n.js';
const W = 1240, H = 1754, MX = 92, F = '"Noto Sans TC","PingFang TC",sans-serif', INK = '#10262b', SUB = '#4d6468', LINE = '#d5dedd', DIR = '#d8301c', CHN = '#f28a1c';
const img = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
// 回傳畫布陣列。text 屬性是每頁的純文字內容，供螢幕報讀與自動化測試使用
export async function pages(R) {
  const out = [], text = []; let g, y; const font = (s, w = 400) => g.font = `${w} ${s}px ${F}`, note = t => text.at(-1).push(String(t));
  const page = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.textBaseline = 'alphabetic'; out.push(c); text.push([]); y = 96; }, need = h => { if (y + h > H - 110) page(); };
  const wrap = (t, w) => { const L = []; let s = ''; for (const ch of String(t).match(/[A-Za-z0-9.,%/+\-]+|\s|[^\s]/g) || []) { if (g.measureText(s + ch).width > w && s) { if (/^[，。、；：）」),;:]$/.test(ch)) { s += ch; continue; } L.push(s); s = ch.trim() ? ch : ''; } else s += ch; } if (s) L.push(s); return L; };
  const T = (t, x, s, w = 400, c = INK, a = 'left') => { font(s, w); g.fillStyle = c; g.textAlign = a; g.fillText(t, x, y); }, TN = (t, ...a) => { note(t); T(t, ...a); };
  const para = (t, s = 23, c = INK) => { note(t); font(s); for (const l of wrap(t, W - 2 * MX)) { need(s * 1.55); y += s * 1.2; T(l, MX, s, 400, c); y += s * .4; } };
  const head = t => { need(150); y += 58; TN(tr(t), MX, 29, 700); y += 16; };
  const table = (rows, cols, bold) => { for (const [i, r] of rows.entries()) { const cells = cols.map(([w], k) => { font(22, bold?.(i) ? 700 : 400); return wrap(r[k] ?? '', w - 18); }), h = Math.max(...cells.map(c => c.length)) * 31 + 17; need(h); note(cols.map((_, k) => r[k] ?? '').join(' | ')); let x = MX; const y0 = y; cols.forEach(([w, a], k) => { cells[k].forEach((l, j) => { y = y0 + 31 + j * 31; T(l, a ? x + w : x, 22, bold?.(i) ? 700 : 400, k || a ? INK : i === 0 && bold?.head ? SUB : INK, a ? 'right' : 'left'); }); x += w; }); y = y0 + h; g.fillStyle = LINE; g.fillRect(MX, y, W - 2 * MX, 1.5); } };
  const top = () => Object.assign(i => i === 0, { head: 1 }), hd = a => a.map(s => tr(s));
  const FW = W - 2 * MX; page(); g.fillStyle = '#0f3f46'; g.fillRect(0, 0, W, 190); y = 96; TN(tr('水上型太陽能損失模擬報告'), MX, 42, 700, '#fff'); y = 146; TN(`${R.inc}${lang === 'en' ? ': ' : '：'}${R.where}`, MX, 26, 400, '#fff'); TN(R.date, W - MX, 22, 400, '#fff', 'right'); y = 222;
  if (R.plant) for (const line of R.plantLines ?? [plantScale(R.plant, lang)]) para(line, 22, SUB);
  if (R.shot) { need(650); const i = await img(R.shot), h = Math.min(FW * i.height / i.width, H - y - 400), w = h * i.width / i.height; y += 12; g.drawImage(i, (W - w) / 2, y, w, h); y += h + 14; }
  y += 52; TN(tr('PD 損失合計'), MX, 23, 400, SUB); y += 62; TN(R.total, MX, 60, 700); TN(R.pct, W - MX, 23, 400, SUB, 'right'); y += 26; const sum = R.d + R.c || 1; g.fillStyle = '#eef3f1'; g.fillRect(MX, y, FW, 24); g.fillStyle = DIR; g.fillRect(MX, y, FW * R.d / sum, 24); g.fillStyle = CHN; g.fillRect(MX + FW * R.d / sum, y, FW * R.c / sum, 24); y += 58; TN(`${tr('直接損失')} ${R.dt}`, MX, 23, 700); TN(`${tr('連帶損失')} ${R.ct}`, W - MX, 23, 700, INK, 'right'); y += 12; if (R.verdict) para(R.verdict); para(R.off, 22, SUB);
  head('四維損失分類'); para(R.notice, 23); y += 10; table([hd(['維度', '主要指標', '明細']), ...R.dims], [[FW * .24], [FW * .24], [FW * .52]], top());
  head('自負額與 BI 試算'); para(R.disclaimer, 23); y += 10; table([hd(['試算項目', '數值', '說明']), ...R.claim], [[FW * .32], [FW * .26], [FW * .42]], Object.assign(i => i === 0 || R.claimNet.includes(i - 1), { head: 1 }));
  head('損防、減損與蒐證建議'); para(tr('一般性建議，實際處置請依現場安全評估與專業人員判斷。'), 22, SUB); y += 10; table([R.advice.cols, ...R.advice.rows], [[FW / 3], [FW / 3], [FW / 3]], top());
  head('事故條件'); table(R.cond, [[FW * .45], [FW * .55, 1]]);
  head('事故時間軸'); table(R.log, [[190], [FW - 190]]);
  head('物理計算'); table(R.facts, [[FW * .4], [FW * .6, 1]]);
  head('PD 重置與修復成本'); const hb = i => i === 0 || i === R.bill.length; hb.head = 1; table([hd(['項目', '數量', '單價 NT$', '金額 NT$']), ...R.bill], [[FW * .46], [FW * .16, 1], [FW * .18, 1], [FW * .2, 1]], hb);
  if (R.cmp) { head('與基準 A 比較'); if (R.cmp.diff.length) table([[tr('改變的條件'), 'A', 'B'], ...R.cmp.diff], [[FW * .36], [FW * .32, 1], [FW * .32, 1]], top()); y += 14; table([[tr('結果'), 'A', 'B', tr('差額')], ...R.cmp.rows], [[FW * .3], [FW * .23, 1], [FW * .23, 1], [FW * .24, 1]], top()); }
  if (R.curve) { head('風速損失曲線'); para(R.curve.note, 22, SUB); need(430); y += 20; const h = 330, x0 = MX + 110, w = FW - 130, mx = (m => { const k = 10 ** Math.floor(Math.log10(m / 4)); return ([1, 2, 2.5, 5, 10].find(q => q * k * 4 >= m) || 10) * k * 4; })(R.curve.max), X = v => x0 + (v - 20) / 50 * w, Y = v => y + h - v / mx * h, y0 = y; font(20); for (let i = 0; i <= 4; i++) { const v = mx * i / 4, yy = Y(v); g.fillStyle = LINE; g.fillRect(x0, yy, w, 1.5); g.fillStyle = SUB; g.textAlign = 'right'; g.fillText(Math.round(v / 1e4).toLocaleString(), x0 - 12, yy + 7); } g.textAlign = 'center'; for (let v = 20; v <= 70; v += 10) { g.fillStyle = SUB; g.fillText(v + ' m/s', X(v), y0 + h + 32); } const ln = (P, c, d) => { g.strokeStyle = c; g.lineWidth = 4; g.setLineDash(d); g.beginPath(); P.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](X(p.v), Y(p.t))); g.stroke(); g.setLineDash([]); }; if (R.curve.ref) ln(R.curve.ref, '#8096a3', [12, 9]); ln(R.curve.pts, '#c8380c', []); y = y0 + h + 50; para(tr(`縱軸為 PD 金額（萬元）。實線為目前條件${R.curve.ref ? '，虛線為前次條件' : ''}。`), 20, SUB); }
  head('資產型號與單價'); table([hd(['設備', '型號', '單價 NT$']), ...R.assets], [[FW * .2], [FW * .62], [FW * .18, 1]], top());
  head('使用限制'); para(tr('本報告為簡化工程模型的情境模擬。單價與強度門檻為使用者設定或示意值，時間經過壓縮，未計折舊。自負額與 BI 為示範假設參數，不代表實際保險賠款。實際案件仍須以結構計算、現場查勘與公證報告為準。'), 22, SUB);
  out.forEach((c, i) => { g = c.getContext('2d'); y = H - 50; T(`${tr('水上型太陽能損失模擬')}  Gary Chen`, MX, 19, 400, SUB); T(`${i + 1} / ${out.length}`, W - MX, 19, 400, SUB, 'right'); text[i].push('Gary Chen'); });
  return Object.assign(out, { text: text.map(a => a.join('\n')) });
}
export async function pdf(cs) {
  const parts = [], off = []; let n = 0; const enc = new TextEncoder(), put = d => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); n += b.length; }, obj = (i, f) => { off[i] = n; put(`${i} 0 obj\n`); f(); put('\nendobj\n'); };
  put('%PDF-1.4\n'); const N = cs.length; obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>')); obj(2, () => put(`<</Type/Pages/Count ${N}/Kids[${cs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`));
  for (let i = 0; i < N; i++) { const b = new Uint8Array(await (await new Promise(r => cs[i].toBlob(r, 'image/jpeg', .88))).arrayBuffer()), k = 3 + i * 3, s = 'q 595 0 0 842 0 0 cm /I Do Q'; obj(k, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I ${k + 2} 0 R>>>>/Contents ${k + 1} 0 R>>`)); obj(k + 1, () => put(`<</Length ${s.length}>>stream\n${s}\nendstream`)); obj(k + 2, () => { put(`<</Type/XObject/Subtype/Image/Width ${cs[i].width}/Height ${cs[i].height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${b.length}>>stream\n`); put(b); put('\nendstream'); }); }
  const x = n, M = 3 + N * 3; put(`xref\n0 ${M}\n0000000000 65535 f \n${Array.from({ length: M - 1 }, (_, i) => String(off[i + 1]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${M}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`); return new Blob(parts, { type: 'application/pdf' });
}
