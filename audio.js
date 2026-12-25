// 氣候與事故音效：全部以 Web Audio 即時合成，沒有任何音檔。只讀取畫面狀態，不碰模擬
// 規則：預設靜音。使用者點擊音效按鈕之前不建立 AudioContext，resume() 也只在點擊事件裡同步呼叫（iOS Safari 的要求）
// 分成三層：mix() 由風速、天候與事故算出各聲道的音量與頻率，持續聲道循環播放雜訊，單發聲音（雷擊、撞擊）用完即釋放

const LOOP = 4, SEAM = .25;   // 循環雜訊的長度與接縫交疊（秒）
const MASTER = .8;            // 總音量
const TAU = { on: .14, off: .06, layer: .22, reset: .1 }; // 平滑增益的時間常數（秒）
const GAP = .1;               // 兩次調變的最短間隔（秒）
const REST = 700;             // 靜音淡出後多久暫停運算（毫秒）
const MAX_VOICES = 10;        // 同時存在的單發聲音上限
const TINY = .0001;           // 指數包絡不能到 0

export const LAYERS = Object.freeze(['wind', 'waves', 'rain', 'fire', 'hail', 'thunder', 'impact']);
export const BACKGROUND = Object.freeze(['wind', 'waves']); // 重設時保留的背景層
export const CALM = Object.freeze({ wind: 3, gust: 0, swell: 0, storm: 0, rain: 0, fire: 0, hail: 0 });

const clamp = (v, a, b) => Math.min(b, Math.max(a, Number.isFinite(v) ? v : 0));

// 由畫面狀態算出每個聲道的目標音量與濾波頻率。wind 為 m/s，gust 與 swell 為 -1 到 1，其餘為 0 到 1
export function mix(state) {
  const s = { ...CALM, ...state }, w = clamp((s.wind - 2) / 48, 0, 1), gust = clamp(s.gust, -1, 1), swell = clamp(s.swell, -1, 1), storm = clamp(s.storm, 0, 1), rain = clamp(s.rain, 0, 1), fire = clamp(s.fire, 0, 1), hail = clamp(s.hail, 0, 1);
  return {
    wind: { gain: (.04 + .46 * w ** 1.25) * (1 + .32 * gust), freq: 210 + 900 * w * (1 + .28 * gust) },
    waves: { gain: (.09 + .26 * storm) * (1 + .5 * swell), freq: 300 + 420 * storm + 90 * swell },
    rain: { gain: .34 * rain, freq: 2600 + 1700 * w },
    roar: { gain: .55 * fire, freq: 105 + 95 * fire },
    crackle: { gain: .42 * fire, freq: 850 },
    hail: { gain: .5 * hail, freq: 1700 },
  };
}

// 持續聲道。filters 為 [類型, Q, 固定頻率]，沒有固定頻率的濾波器跟著 mix() 的 freq 變化
const CHANNELS = {
  wind: { layer: 'wind', noise: 'pink', filters: [['bandpass', .6]] },
  waves: { layer: 'waves', noise: 'brown', filters: [['lowpass', .4]] },
  rain: { layer: 'rain', noise: 'white', filters: [['highpass', .5, 900], ['bandpass', .4]] },
  roar: { layer: 'fire', noise: 'brown', filters: [['lowpass', .8]] },
  crackle: { layer: 'fire', noise: 'crackle', filters: [['highpass', .5]] },
  hail: { layer: 'hail', noise: 'pebble', filters: [['highpass', .6]] },
};

// ---- 雜訊素材：每種只產生一次，循環時首尾相接 ----
// 有低頻成分的雜訊直接循環會在接縫爆音，所以多產生一段，與開頭交疊
function seamless(n, m, next) {
  const raw = Float32Array.from({ length: n + m }, next), out = raw.slice(0, n);
  for (let i = 0; i < m; i++) { const u = i / m; out[i] = raw[i] * Math.sqrt(u) + raw[n + i] * Math.sqrt(1 - u); } return out;
}
// 稀疏的短促聲響，超出結尾的部分繞回開頭
function sparse(n, count, put) { const out = new Float32Array(n), add = (i, v) => { out[i % n] += v; }; for (let k = 0; k < count; k++) put(add); return out; }
export const NOISE = {
  white: (n, _, rnd) => Float32Array.from({ length: n }, () => rnd() * 2 - 1),
  pink(n, rate, rnd) { let a = 0, b = 0, c = 0; return seamless(n, Math.round(rate * SEAM), () => { const w = rnd() * 2 - 1; a = .99765 * a + w * .099046; b = .963 * b + w * .2965164; c = .57 * c + w * 1.0526913; return (a + b + c + w * .1848) * .16; }); },
  brown(n, rate, rnd) { let b = 0; return seamless(n, Math.round(rate * SEAM), () => { b = (b + .02 * (rnd() * 2 - 1)) / 1.02; return b * 3.5; }); },
  // 火焰劈啪：每次為 2 到 14 毫秒的衰減雜訊
  crackle: (n, rate, rnd) => sparse(n, Math.round(n / rate * 26), add => { const at = Math.floor(rnd() * n), len = Math.max(2, Math.round(rate * (.002 + rnd() * .012))), a = .25 + .75 * rnd() ** 3; for (let i = 0; i < len; i++) add(at + i, (rnd() * 2 - 1) * a * Math.exp(-4 * i / len)); }),
  // 冰雹顆粒：每次為 2.2 到 6.4 kHz 的短促敲擊
  pebble: (n, rate, rnd) => sparse(n, Math.round(n / rate * 55), add => { const at = Math.floor(rnd() * n), len = Math.max(2, Math.round(rate * (.006 + rnd() * .012))), f = Math.min(2200 + rnd() * 4200, rate * .45), a = .2 + .8 * rnd() ** 2; for (let i = 0; i < len; i++) add(at + i, (Math.sin(2 * Math.PI * f * i / rate) * .8 + (rnd() * 2 - 1) * .3) * a * Math.exp(-5 * i / len)); }),
};

// 平滑移到目標值，從目前的實際數值出發，不會爆音
function glide(param, value, now, tau) { param.cancelScheduledValues(now); param.setTargetAtTime(value, now, tau); }
const settle = p => Promise.resolve(p).catch(() => { }); // 狀態切換被瀏覽器拒絕時不丟出錯誤
const browserContext = () => { const A = globalThis.AudioContext || globalThis.webkitAudioContext; return A ? new A() : null; };

export class ClimateAudio {
  // createContext、doc 與 random 可由測試注入
  constructor({ createContext = browserContext, doc = globalThis.document, random = Math.random } = {}) {
    this.createContext = createContext; this.doc = doc; this.random = random;
    this.muted = true; this.unlocked = false; this.disposed = false; this.hidden = !!doc?.hidden; this.ctx = null; this.state = { ...CALM };
    this.buffers = new Map(); this.channels = new Map(); this.voices = new Set(); this.wait = 0; this.rest = 0; this.armed = false;
    this.onVisibility = () => {
      this.hidden = !!this.doc.hidden; if (!this.ctx) return; this.level(); if (!this.hidden) this.guard();
    };
    this.onState = () => this.guard();
    this.onGesture = () => { this.disarm(); if (this.ctx && !this.muted) this.wake(); };
    doc?.addEventListener('visibilitychange', this.onVisibility);
  }
  get contextCreated() { return !!this.ctx; }
  get live() { return !!this.ctx && !this.muted && !this.disposed; }
  // 目前聽得到的聲層。靜音時一律為空
  get activeLayers() {
    if (!this.live) return []; const on = new Set();
    for (const c of this.channels.values()) if (c.goal > .001) on.add(c.layer);
    for (const v of this.voices) if (!v.fading) on.add(v.layer);
    return LAYERS.filter(k => on.has(k));
  }

  // ---- 開關：必須在使用者的點擊事件裡同步呼叫 ----
  toggle() { return this.setMuted(!this.muted); }
  // 回傳切換後是否靜音。瀏覽器不支援 Web Audio 時維持靜音
  setMuted(muted) {
    if (this.disposed || (!muted && !this.open())) return this.muted;
    this.muted = !!muted; clearTimeout(this.rest); if (!this.ctx) return this.muted;
    this.level();
    if (this.muted) { this.disarm(); for (const v of this.voices) this.fade(v); this.rest = setTimeout(() => { if (this.muted && this.ctx) settle(this.ctx.suspend()); }, REST); } // 淡出後才暫停，靜音期間不耗電
    else this.apply(true);
    return this.muted;
  }
  open() {
    if (!this.ctx) { let c = null; try { c = this.createContext(); } catch { } if (!c) return false; this.ctx = c; this.build(); }
    this.wake(); return true;
  }
  // 只從點擊事件呼叫。即使狀態看起來是 running 也要呼叫，因為先前的 suspend() 可能還沒完成
  wake() {
    const failed = () => { this.unlocked = false; if (!this.disposed) this.arm(); }; this.unlocked = true;
    try { Promise.resolve(this.ctx.resume()).catch(failed); } catch { failed(); }
  }
  // 來電或切換 App 之後，iOS 可能停住 AudioContext。這裡不直接 resume()，而是等使用者下一次點擊
  guard() { if (this.live && !this.hidden && this.ctx.state !== 'running') this.arm(); }
  arm() { if (this.armed || !this.doc) return; this.armed = true; this.doc.addEventListener('click', this.onGesture, true); }
  disarm() { if (!this.armed) return; this.armed = false; this.doc.removeEventListener('click', this.onGesture, true); }
  level() { const on = !this.muted && !this.hidden; glide(this.master.gain, on ? MASTER : 0, this.ctx.currentTime, on ? TAU.on : TAU.off); }

  // ---- 節點 ----
  build() {
    const c = this.ctx; this.master = c.createGain(); this.master.gain.value = 0; this.limiter = c.createDynamicsCompressor(); this.master.connect(this.limiter); this.limiter.connect(c.destination);
    for (const [name, spec] of Object.entries(CHANNELS)) {
      const source = this.source(spec.noise), nodes = [source], gain = c.createGain(); let tuned = null, last = source; gain.gain.value = 0;
      for (const [type, q, fixed] of spec.filters) { const f = this.filter(type, q, fixed ?? 1000); if (!fixed) tuned = f; last.connect(f); nodes.push(f); last = f; }
      last.connect(gain); gain.connect(this.master); nodes.push(gain); source.start(0, this.random() * LOOP);
      this.channels.set(name, { layer: spec.layer, source, tuned, gain, nodes, goal: 0, freq: 0 });
    }
    c.addEventListener?.('statechange', this.onState);
  }
  buffer(name) {
    let b = this.buffers.get(name); if (b) return b; const rate = this.ctx.sampleRate, n = Math.round(rate * LOOP);
    b = this.ctx.createBuffer(1, n, rate); b.getChannelData(0).set(NOISE[name](n, rate, this.random)); this.buffers.set(name, b); return b;
  }
  source(name) { const s = this.ctx.createBufferSource(); s.buffer = this.buffer(name); s.loop = true; return s; }
  filter(type, q, freq) { const f = this.ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.value = freq; return f; }

  // ---- 持續聲道 ----
  // 每幀呼叫。靜音時只記住狀態，開啟音效後立即套用
  update(dt, state) { this.state = { ...CALM, ...state }; if (!this.live) return; this.wait -= dt; if (this.wait > 0) return; this.wait = GAP; this.apply(); }
  apply(force) {
    const now = this.ctx.currentTime, M = mix(this.state);
    for (const [name, c] of this.channels) {
      const { gain, freq } = M[name]; if (force || Math.abs(gain - c.goal) > .003 || (!gain && c.goal)) { c.goal = gain; glide(c.gain.gain, gain, now, TAU.layer); }
      if (force || Math.abs(freq - c.freq) > c.freq * .02) { c.freq = freq; glide(c.tuned.frequency, freq, now, TAU.layer); }
    }
  }
  // 模擬重設：平順關掉背景以外的聲層與還在播放的單發聲音
  reset() {
    this.state = { ...this.state, rain: 0, fire: 0, hail: 0 }; if (!this.ctx) return; const now = this.ctx.currentTime;
    for (const c of this.channels.values()) if (!BACKGROUND.includes(c.layer)) { c.goal = 0; glide(c.gain.gain, 0, now, TAU.reset); }
    for (const v of this.voices) this.fade(v);
  }

  // ---- 單發聲音 ----
  // parts 的每一段是一個音源加上包絡：雜訊經濾波器，或正弦波。at、attack 與 decay 為秒，from 與 to 為頻率
  play(layer, parts) {
    if (!this.live || this.hidden) return null; const c = this.ctx, now = c.currentTime; for (const v of this.voices) { if (this.voices.size < MAX_VOICES) break; this.release(v); }
    const out = c.createGain(), v = { layer, out, nodes: [out], sources: [], left: parts.length, fading: false }; out.connect(this.master); this.voices.add(v);
    for (const { noise, type = 'bandpass', q = .7, from, to = from, gain, attack = .003, decay, at = 0 } of parts) {
      const t0 = now + at, t1 = t0 + attack, t2 = t1 + decay, env = c.createGain(), e = env.gain; let source, pitch;
      if (noise) { source = this.source(noise); const f = this.filter(type, q, from); source.connect(f); f.connect(env); pitch = f.frequency; v.nodes.push(f); } else { source = c.createOscillator(); source.type = 'sine'; source.connect(env); pitch = source.frequency; }
      e.value = 0; e.setValueAtTime(0, now); e.setValueAtTime(TINY, t0); e.linearRampToValueAtTime(gain, t1); e.exponentialRampToValueAtTime(TINY, t2); pitch.setValueAtTime(from, t0); pitch.exponentialRampToValueAtTime(to, t2);
      env.connect(out); v.nodes.push(source, env); v.sources.push(source); source.onended = () => { if (--v.left <= 0) this.release(v); };
      if (noise) source.start(t0, this.random() * LOOP); else source.start(t0); source.stop(t2 + .05);
    }
    return v;
  }
  fade(v) { if (v.fading) return; v.fading = true; const now = this.ctx.currentTime; glide(v.out.gain, 0, now, .05); for (const s of v.sources) try { s.stop(now + .4); } catch { } }
  release(v) { if (!this.voices.delete(v)) return; for (const s of v.sources) { s.onended = null; try { s.stop(); } catch { } } for (const n of v.nodes) n.disconnect(); }
  // 雷擊：高頻電弧裂響與閃光同步，加上低頻轟鳴與遠處的滾動餘響
  strike(flashes = [0]) {
    return this.play('thunder', [
      ...flashes.map((at, i) => ({ noise: 'white', type: 'highpass', from: 2600, to: 1100, gain: .8 * .65 ** i, attack: .002, decay: .17, at })),
      { noise: 'brown', type: 'lowpass', from: 170, to: 45, gain: 1.5, attack: .02, decay: 3.2 },
      { noise: 'brown', type: 'lowpass', from: 95, to: 50, gain: .8, attack: .5, decay: 3.4, at: .55 },
    ]);
  }
  // 撞擊：solid 為砸在設備或地面，否則為落水。power 為 0 到 1
  impact({ solid = true, power = 1 } = {}) {
    const p = .35 + .65 * clamp(power, 0, 1);
    return this.play('impact', solid ? [
      { from: 98, to: 34, gain: .95 * p, attack: .004, decay: .42 },
      { noise: 'white', from: 2100, to: 650, gain: .6 * p, attack: .002, decay: .16 },
      { noise: 'pebble', type: 'highpass', from: 1500, gain: .55 * p, attack: .02, decay: .95, at: .06 },
    ] : [
      { noise: 'white', from: 1500, to: 340, gain: .75 * p, attack: .012, decay: .85 },
      { noise: 'brown', type: 'lowpass', from: 240, to: 65, gain: 1.1 * p, attack: .008, decay: .55 },
      { noise: 'white', type: 'highpass', from: 2800, gain: .16 * p, attack: .1, decay: .9, at: .12 },
    ]);
  }

  // 釋放全部節點與監聽器並關閉 AudioContext，之後不可再用
  dispose() {
    if (this.disposed) return; this.disposed = true; this.muted = true; this.unlocked = false; clearTimeout(this.rest); this.disarm(); this.doc?.removeEventListener('visibilitychange', this.onVisibility);
    const c = this.ctx; if (!c) return; c.removeEventListener?.('statechange', this.onState); for (const v of [...this.voices]) this.release(v);
    for (const q of this.channels.values()) { try { q.source.stop(); } catch { } for (const n of q.nodes) n.disconnect(); } this.channels.clear(); this.buffers.clear();
    this.master.disconnect(); this.limiter.disconnect(); this.master = this.limiter = this.ctx = null; settle(c.close());
  }
}
