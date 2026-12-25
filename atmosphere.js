// 天空、天候與環境反射。只負責畫面，不碰模擬狀態
// 天空以光學厚度近似 Rayleigh 與 Mie 散射，端點顏色由各天候的設定給定，雲層為兩層程序化雜訊
import * as THREE from 'three';

// 水面與天空共用的雜訊。雜湊函式在座標很大時仍穩定，長時間播放不會出現格紋
export const NOISE_GLSL = `
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1.,0.)),f.x),mix(h21(i+vec2(0.,1.)),h21(i+vec2(1.,1.)),f.x),f.y); }
float fbm(vec2 p,int n){ float a=.5,s=0.; for(int i=0;i<5;i++){ if(i>=n) break; s+=a*vn(p); p=p*2.03+7.1; a*=.5; } return s/(1.-a-a); }
`;

// skyBase 是無雲的大氣，clouds 回傳雲的顏色與覆蓋率。水面反射用同一組函式，所以倒影與天空一致
export const SKY_GLSL = `${NOISE_GLSL}
uniform vec3 uSun,uZenith,uHorizon,uSunCol,uLit,uDark,uGround; uniform vec2 uDrift; uniform float uTurb,uHaze,uCover,uCirrus,uSunE; uniform int uOct;
const vec3 RAYLEIGH=vec3(.0487,.1134,.278);
float airMass(float y){ return 1./(y+.15*pow(asin(y)*57.296+3.885,-1.253)); }
vec3 skyBase(vec3 d){
  float y=clamp(d.y,0.,1.), m=airMass(y), mu=dot(d,uSun);
  vec3 k=1.-exp(-RAYLEIGH*m*(.8+.1*uTurb));
  vec3 c=mix(uZenith,uHorizon,k)*(.88+.16*mu*mu);
  float mie=min(.4224/pow(1.5776-1.52*mu,1.5),9.), thick=1.-exp(-.022*uTurb*m);
  c+=uSunCol*uSunE*thick*mie*.30;
  return mix(c,uHorizon,uHaze*exp(-y*13.));
}
vec4 clouds(vec3 d,int n){
  float up=smoothstep(.015,.17,d.y); if(up<=0.) return vec4(0.);
  vec2 a=d.xz/(d.y+.14)*.8+uDrift, q=d.xz/(d.y+.34);
  float big=fbm(a,n), fine=fbm(a*2.7-uDrift*.6+3.7,n), edge=1.-uCover;
  float dens=smoothstep(edge,edge+.24,big*.76+fine*.24);
  float lit=clamp(.58+(big-fbm(a+uSun.xz*.26,min(n,3)))*2.6-dens*.18,0.,1.);
  vec3 low=mix(uDark,uLit,lit)+uSunCol*uSunE*pow(max(dot(d,uSun),0.),10.)*(1.-dens)*.55;
  float high=smoothstep(.50,.86,fbm(vec2(q.x*.7+q.y*.5,q.y*2.6-q.x*1.1)+uDrift*.35+11.3,n))*uCirrus*.5;
  float cover=dens+high*(1.-dens);
  return vec4(mix(uLit,low,dens/max(cover,.001)),cover*up*.94);
}
`;

const SKY_VS = 'varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }';
// 環境反射用的版本：不含太陽盤與閃電，避免高光重複與把閃光烤進貼圖；地平線以下改用地面與水面的反光色
const SKY_FS = `varying vec3 vDir; uniform float flash; ${SKY_GLSL}
void main(){
  vec3 d=normalize(vDir), c=skyBase(d);
#ifdef SKY_ENV
  vec4 k=clouds(d,3); c=mix(c,k.rgb,k.a); c=mix(uGround,c,smoothstep(-.22,0.,d.y));
#else
  vec4 k=clouds(d,uOct); c+=uSunCol*uSunE*smoothstep(.99982,.99994,dot(d,uSun))*16.; c=mix(c,k.rgb,k.a);
  c+=flash*vec3(.50,.56,.72)*(.35+.65*k.a);
#endif
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ---- 天候設定 ----
// elev 與 az 是太陽仰角與方位（度，方位由正南起算，負值偏西）。仰角不低於 24 度，低解析度陰影才不會出現條紋
// 顏色都是線性值。fog 為霧的起點與終點（公尺），霧色由地平線顏色換算，兩者永遠一致
const CLEAR = {
  elev: 38, az: -56, sun: [1, .89, .71], sunI: 3.3, hemiSky: [.62, .80, 1], hemiGround: [.34, .35, .25], hemiI: .40, amb: .05, envI: .68,
  zenith: [.10, .30, .66], horizon: [.72, .85, .95], lit: [1, .97, .92], dark: [.55, .62, .72], ground: [.17, .23, .22], deep: [.010, .115, .150],
  turb: 2, haze: .35, cover: .40, cirrus: .55, fog: [360, 1900],
};
const M = o => ({ ...CLEAR, ...o });
export const DEFAULT_MOOD = 'clearAfternoon';
export const MOODS = {
  clearAfternoon: CLEAR,
  typhoon: M({ elev: 32, az: -50, sun: [.75, .82, .88], sunI: .42, hemiSky: [.55, .62, .68], hemiGround: [.24, .26, .24], hemiI: .95, amb: .12, envI: .42, zenith: [.115, .14, .165], horizon: [.28, .32, .34], lit: [.46, .50, .53], dark: [.13, .15, .17], ground: [.07, .085, .085], deep: [.045, .075, .078], turb: 6, haze: .80, cover: .82, cirrus: 0, fog: [180, 820] }),
  fireGlow: M({ elev: 28, az: -62, sun: [1, .56, .28], sunI: 2.3, hemiSky: [.80, .55, .45], hemiGround: [.30, .20, .13], hemiI: .45, amb: .08, envI: .55, zenith: [.17, .20, .30], horizon: [.90, .47, .23], lit: [1, .60, .36], dark: [.26, .19, .19], ground: [.20, .13, .09], deep: [.040, .062, .078], turb: 6, haze: .60, cover: .52, cirrus: .30, fog: [260, 1350] }),
  impactHaze: M({ elev: 44, az: -40, sun: [1, .93, .80], sunI: 3.2, zenith: [.13, .32, .62], horizon: [.78, .86, .92], deep: [.014, .108, .138], turb: 3, haze: .45, cover: .36, cirrus: .35, fog: [320, 1700] }),
  hailstorm: M({ elev: 34, az: -48, sun: [.85, .92, .95], sunI: .90, hemiSky: [.58, .68, .70], hemiGround: [.26, .29, .26], hemiI: .85, amb: .10, envI: .46, zenith: [.13, .17, .20], horizon: [.40, .46, .47], lit: [.58, .64, .66], dark: [.17, .21, .22], ground: [.10, .12, .12], deep: [.035, .085, .090], turb: 5, haze: .70, cover: .74, cirrus: 0, fog: [220, 1000] }),
  quakeDust: M({ elev: 33, az: -50, sun: [1, .82, .58], sunI: 2.5, hemiSky: [.74, .72, .70], hemiGround: [.36, .31, .22], hemiI: .45, amb: .07, envI: .56, zenith: [.24, .34, .47], horizon: [.80, .70, .55], lit: [1, .92, .80], dark: [.50, .47, .45], ground: [.24, .21, .16], deep: [.055, .095, .095], turb: 6, haze: .70, cover: .30, cirrus: .25, fog: [220, 1250] }),
  gale: M({ elev: 32, az: -54, sun: [.92, .92, .90], sunI: 1.3, hemiSky: [.58, .68, .76], hemiGround: [.28, .30, .26], hemiI: .72, amb: .09, envI: .50, zenith: [.15, .22, .30], horizon: [.50, .57, .61], lit: [.72, .76, .79], dark: [.24, .28, .32], ground: [.12, .15, .15], deep: [.028, .090, .105], turb: 4, haze: .60, cover: .66, cirrus: .10, fog: [240, 1150] }),
  humidOvercast: M({ elev: 42, az: -46, sun: [1, .95, .87], sunI: 1.7, hemiSky: [.76, .82, .86], hemiGround: [.33, .34, .28], hemiI: .62, amb: .09, envI: .60, zenith: [.36, .45, .54], horizon: [.70, .76, .79], lit: [.90, .92, .94], dark: [.46, .51, .56], ground: [.17, .20, .19], deep: [.025, .095, .110], turb: 5, haze: .65, cover: .62, cirrus: .20, fog: [260, 1300] }),
  thunderstorm: M({ elev: 30, az: -58, sun: [.62, .70, .90], sunI: .50, hemiSky: [.46, .52, .70], hemiGround: [.20, .21, .24], hemiI: .85, amb: .12, envI: .40, zenith: [.075, .09, .14], horizon: [.26, .28, .36], lit: [.38, .41, .50], dark: [.09, .10, .14], ground: [.06, .07, .09], deep: [.022, .055, .078], turb: 4, haze: .65, cover: .80, cirrus: 0, fog: [220, 950] }),
  stationRain: M({ elev: 32, az: -52, sun: [.84, .89, .92], sunI: .80, hemiSky: [.60, .67, .71], hemiGround: [.26, .27, .24], hemiI: .82, amb: .11, envI: .46, zenith: [.17, .21, .25], horizon: [.42, .47, .49], lit: [.60, .64, .67], dark: [.20, .23, .25], ground: [.10, .11, .11], deep: [.060, .082, .072], turb: 5, haze: .72, cover: .76, cirrus: 0, fog: [210, 980] }),
  theftDusk: M({ elev: 24, az: -72, sun: [1, .55, .32], sunI: 1.6, hemiSky: [.50, .55, .80], hemiGround: [.24, .21, .22], hemiI: .60, amb: .10, envI: .55, zenith: [.10, .15, .34], horizon: [.78, .50, .39], lit: [.95, .62, .50], dark: [.27, .25, .36], ground: [.13, .12, .13], deep: [.015, .060, .095], turb: 4, haze: .55, cover: .42, cirrus: .60, fog: [300, 1500] }),
  drawdownHaze: M({ elev: 48, az: -34, sun: [1, .91, .74], sunI: 3.2, hemiSky: [.72, .78, .84], hemiGround: [.40, .36, .25], hemiI: .42, amb: .06, envI: .62, zenith: [.20, .36, .58], horizon: [.86, .83, .74], lit: [1, .96, .88], dark: [.60, .60, .60], ground: [.26, .24, .18], deep: [.050, .100, .095], turb: 4, haze: .55, cover: .26, cirrus: .30, fog: [300, 1500] }),
  afterStorm: M({ elev: 28, az: -64, sun: [1, .82, .58], sunI: 2.5, hemiSky: [.66, .74, .86], hemiGround: [.33, .31, .24], hemiI: .50, amb: .07, envI: .58, zenith: [.16, .30, .50], horizon: [.80, .75, .66], lit: [1, .90, .78], dark: [.33, .38, .46], ground: [.17, .19, .18], deep: [.028, .095, .115], turb: 4, haze: .50, cover: .55, cirrus: .45, fog: [300, 1500] }),
};
const WEATHER = { typhoonInc: 'typhoon', fireInc: 'fireGlow', impactInc: 'impactHaze', hailInc: 'hailstorm', quakeInc: 'quakeDust', mooringInc: 'gale', cableInc: 'humidOvercast', lightningInc: 'thunderstorm', stationInc: 'stationRain', theftInc: 'theftDusk', drawInc: 'drawdownHaze' };
// 事故與條件對應的 [天候, 強度]。風災依風暴強度混合，弱風時仍看得到部分藍天
export function moodFor(inc, p = {}, storm = 0) {
  if (inc === 'stationInc' && p.mode === 'tr') return ['fireGlow', .8];
  return [WEATHER[inc] || DEFAULT_MOOD, inc === 'typhoonInc' || inc === 'mooringInc' ? Math.min(1, .4 + storm * .75) : 1];
}

const copyMood = m => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v]));
function blend(out, to, k) { // 就地修改，陣列的參照不變，著色器 uniform 可以直接指向它
  for (const q in out) if (Array.isArray(out[q])) for (let i = 0; i < out[q].length; i++) out[q][i] += (to[q][i] - out[q][i]) * k; else out[q] += (to[q] - out[q]) * k;
  return out;
}

// 著色器已連結成功並實際畫過，才算啟用
export function shaderReady(renderer, mesh) {
  const p = mesh.parent && renderer.properties.get(mesh.material).currentProgram; return !!p && p.diagnostics?.runnable !== false;
}

const ENV_GAP = .4; // 兩次重建環境貼圖的最短間隔（秒）

export class Atmosphere {
  // U 是與 view.js 共用的 uniform：sun 與 flash。pmrem 可由測試注入
  constructor(renderer, scene, U, pmrem = new THREE.PMREMGenerator(renderer)) {
    this.renderer = renderer; this.scene = scene; this.pmrem = pmrem; this.receivers = [];
    this.reach = 1; this.pmremRebuilds = 0; this.pmremDisposals = 0; this.env = null; this.envKey = ''; this.builtAt = 0;
    this.mode = DEFAULT_MOOD; this.key = `${DEFAULT_MOOD}:1`; this.goal = MOODS[DEFAULT_MOOD]; this.s = copyMood(this.goal); this.gap = 0; this.age = 0; this.clock = 0; this.next = null; this.glow = 0;
    const s = this.s; this.uniforms = {
      uSun: U.sun, flash: U.flash, uZenith: { value: s.zenith }, uHorizon: { value: s.horizon }, uSunCol: { value: s.sun }, uLit: { value: s.lit }, uDark: { value: s.dark }, uGround: { value: s.ground }, uDeep: { value: s.deep }, uFog: { value: [...s.fog] },
      uTurb: { value: 0 }, uHaze: { value: 0 }, uCover: { value: 0 }, uCirrus: { value: 0 }, uSunE: { value: 0 }, uDrift: { value: [0, 0] }, uOct: { value: 5 },
    };
    this.push();
    const make = defines => new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, defines, uniforms: this.uniforms, vertexShader: SKY_VS, fragmentShader: SKY_FS });
    // 天空最後才畫，被案場與地面遮住的像素不必計算雲層
    this.geo = new THREE.SphereGeometry(1, 40, 24); this.mesh = new THREE.Mesh(this.geo, make({})); this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; scene.add(this.mesh);
    this.envMesh = new THREE.Mesh(this.geo, make({ SKY_ENV: 1 })); this.envMesh.material.depthTest = false; this.envMesh.frustumCulled = false; this.envScene = new THREE.Scene(); this.envScene.add(this.envMesh);
    this.build(`${this.key}:2`);
  }
  get activeEnvTargets() { return this.env ? 1 : 0; }
  get active() { return shaderReady(this.renderer, this.mesh); }
  // 切換天候。hold 大於 0 時，目前的天候至少維持這麼多秒才切換
  set(mode, strength = 1, hold = 0) {
    if (!MOODS[mode]) mode = DEFAULT_MOOD; if (mode === DEFAULT_MOOD) strength = 1;
    if (hold > 0 && hold > this.age) { this.next = { mode, strength, hold }; return; } // 沒有指定停留時間就不延後，開頭幾幀 age 可能因時間戳差距而為負值
    const q = Math.round(Math.max(0, Math.min(1, strength)) * 10) / 10, key = `${mode}:${q}`; this.next = null; this.age = 0; if (key === this.key) return;
    this.key = key; this.mode = mode; this.goal = blend(copyMood(CLEAR), MOODS[mode], q); this.gap = 1;
  }
  // 雷擊照亮天空：照度立刻拉高，再於約半秒內衰減到 0。不影響天候，也不重建環境貼圖
  pulse(strength = 1) { this.glow = Math.max(this.glow, Math.min(1, strength)); }
  // 每幀呼叫一次。天候剛穩定下來的那一幀回傳 true
  update(dt, storm, dir) {
    this.clock += dt; this.age += dt; this.glow = this.glow > .003 ? this.glow * Math.exp(-Math.max(0, dt) * 8) : 0; const n = this.next; if (n && this.age >= n.hold) this.set(n.mode, n.strength);
    let settled = false; if (this.gap > 0) { const k = 1 - Math.exp(-dt * 1.6); this.gap *= 1 - k; settled = this.gap < .004; if (settled) this.gap = 0; blend(this.s, this.goal, settled ? 1 : k); }
    const d = this.uniforms.uDrift.value, v = dt * (.004 + storm * .03); d[0] -= dir[0] * v; d[1] -= dir[1] * v; // 累加位移，風速改變時雲不會跳動
    this.push(); this.refresh(); return settled;
  }
  push() {
    const s = this.s, u = this.uniforms, e = s.elev * Math.PI / 180, a = s.az * Math.PI / 180; u.uSun.value.set(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a));
    u.uFog.value[0] = s.fog[0] * this.reach; u.uFog.value[1] = s.fog[1] * this.reach; u.uTurb.value = s.turb; u.uHaze.value = s.haze; u.uCover.value = s.cover; u.uCirrus.value = s.cirrus; u.uSunE.value = Math.min(1, s.sunI / CLEAR.sunI);
  }
  // 霧在色調映射之後才套用，所以先把地平線顏色換算成映射後的亮度
  fog(f) {
    const g = x => { const v = x * this.renderer.toneMappingExposure / .6; return (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .432951) + .238081) * .95; }, h = this.s.horizon;
    f.color.setRGB(g(h[0]), g(h[1]), g(h[2])); [f.near, f.far] = this.uniforms.uFog.value;
  }
  // 大型案場的鏡頭較遠，霧的起點與終點等比拉長，避免風暴時整座案場被霧遮住。標準案場為 1
  setReach(k) { this.reach = k; this.push(); }
  setQuality(octaves) { this.uniforms.uOct.value = octaves; }
  // ---- 環境反射 ----
  // 每次切換天候最多重建兩次：過渡到一半與完全穩定。鍵值相同就沿用，並限制最短間隔
  refresh() {
    const stage = this.gap > .5 ? 0 : this.gap > 0 ? 1 : 2, key = `${this.key}:${stage}`;
    if (!stage || this.envKey === key || this.envKey === `${this.key}:2` || this.clock - this.builtAt < ENV_GAP) return; this.build(key);
  }
  // 先釋放舊貼圖再產生新的，任何時刻最多只有一張
  build(key) {
    this.release(); this.env = this.pmrem.fromScene(this.envScene, 0, .1, 10); this.pmremRebuilds++; this.envKey = key; this.builtAt = this.clock;
    this.scene.environment = this.env.texture; for (const m of this.receivers) m.envMap = this.env.texture;
  }
  release() {
    if (!this.env) return; this.scene.environment = null; for (const m of this.receivers) m.envMap = null;
    this.env.dispose(); this.env = null; this.envKey = ''; this.pmremDisposals++;
  }
  // 需要獨立調整 envMapIntensity 的材質。Three.js 0.170 只有材質自己掛 envMap 時，這個數值才有作用
  receive(...materials) { for (const m of materials) { m.envMap = this.env?.texture ?? null; this.receivers.push(m); } }
  invalidate() { this.envKey = ''; } // WebGL 內容還原後貼圖已清空，下一幀重建
  dispose() {
    this.release(); this.pmrem.dispose(); this.mesh.removeFromParent(); this.envMesh.removeFromParent();
    this.mesh.material.dispose(); this.envMesh.material.dispose(); this.geo.dispose(); this.receivers.length = 0;
  }
}
