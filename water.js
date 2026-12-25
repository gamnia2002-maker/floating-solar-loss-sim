// 水庫水面。大波浪由 CPU 與 GPU 共用同一組參數，細波、白沫與水色只影響著色
import * as THREE from 'three';
import { POND } from './plant.js';
import { SKY_GLSL, shaderReady } from './atmosphere.js';

// 共用波浪：kx、kz 為波數（rad/m，同時決定方向），omega 為角頻率（rad/s），amp 為相對振幅
// 高度是各層正弦的垂直疊加，刻意不加 Gerstner 的水平位移：水平位移會讓固定座標的水面高度無法直接求得，
// 浮台就會和水面錯開。Gerstner 的尖銳浪峰改在片段著色器以細波法線呈現
export const WAVE_LAYERS = Object.freeze([
  { kx: .11, kz: .07, omega: .9, amp: .5 },
  { kx: -.05, kz: .16, omega: 1.3, amp: .3 },
  { kx: .19, kz: -.11, omega: 1.7, amp: .2 },
  { kx: .09, kz: .27, omega: 1.65, amp: .1 },
  { kx: -.14, kz: .36, omega: 1.95, amp: .06 },
].map(Object.freeze));

// 世界座標 (x, z) 在時間 t 的水面高度，不含水位。與振幅 amp 成正比
export function evaluateWaveHeight(x, z, t, amp) {
  let y = 0; for (const w of WAVE_LAYERS) y += Math.sin(x * w.kx + z * w.kz + t * w.omega) * w.amp; return y * amp;
}

// 由 WAVE_LAYERS 直接產生 GLSL，數值不另外手寫。回傳（高度, x 方向斜率, z 方向斜率），都還沒乘上振幅
const num = v => Number.isInteger(v) ? v.toFixed(1) : String(v);
export const WAVE_GLSL = `vec3 waveField(vec2 p,float time){ vec3 s=vec3(0.); float a;
${WAVE_LAYERS.map(w => `  a=p.x*(${num(w.kx)})+p.y*(${num(w.kz)})+time*(${num(w.omega)}); s+=vec3(sin(a),cos(a)*(${num(w.kx)}),cos(a)*(${num(w.kz)}))*(${num(w.amp)});`).join('\n')}
  return s; }`;

// 振幅在 uFade 的範圍淡出。起點一定在水庫角落之外（標準案場角落約 140 m，起點 190 m），浮台、碼頭與船的水面高度與 evaluateWaveHeight 相同
export const waveFade = ({ hx, hz }) => { const r = Math.max(190, Math.hypot(hx, hz) + 12); return [r, r + 240]; };
const VS = `uniform float t,amp,level; uniform vec2 uFade; varying vec3 vW; varying vec3 vWave;
${WAVE_GLSL}
void main(){ vec3 p=position; vec3 q=waveField(p.xz,t)*(1.-smoothstep(uFade.x,uFade.y,length(p.xz))); p.y=level+amp*q.x; vW=p; vWave=q; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;

const FS = `uniform float t,amp,storm,xray,flash,uRefl; uniform int uChop; uniform vec2 uFlow,uFog; uniform vec3 uDeep; varying vec3 vW; varying vec3 vWave;
${SKY_GLSL}
uniform vec3 uBasin; // 水庫的半寬、半深與圓角，換案場時只更新數值，不重新編譯著色器
float shoreDist(vec2 p){ vec2 q=abs(p)-uBasin.xy+uBasin.z; return length(max(q,0.))+min(max(q.x,q.y),0.)-uBasin.z; }
float bedY(float s){ return clamp(${num(-POND.depth)}+(s+4.4)*.91,${num(-POND.depth)},${num(POND.free)}); }
vec3 chop(vec2 p,int n){
  float f=.62,a=1.,sum=0.,h=0.,an=.7; vec2 g=vec2(0.);
  for(int i=0;i<8;i++){ if(i>=n) break;
    vec2 d=vec2(sin(an),cos(an)); float x=dot(d,p)*f+t*sqrt(9.8*f)*.55+float(i)*1.7, e=exp(sin(x)-1.), k=e*cos(x);
    h+=a*e; g+=d*(a*k*f); p-=d*(k*a*.25/f); sum+=a; a*=.80; f*=1.32; an+=2.39996; }
  return vec3(h,g)/sum;
}
float ripple(vec2 p){ return vn(p*.9-uFlow*.5)*.6+vn(p*2.3+vec2(uFlow.y,-uFlow.x)*.35-uFlow*.8)*.28; }
void main(){
  vec3 v=cameraPosition-vW; float dist=length(v); v/=dist; float fade=1./(1.+dist*.009);
  vec2 p=vW.xz; vec3 ch=chop(p+uFlow*.15,uChop); float e=.07+dist*.0016, r0=ripple(p);
  vec2 slope=vWave.yz*amp+ch.yz*mix(.22,.85,storm)*mix(1.,fade,.6)+vec2(ripple(p+vec2(e,0.))-r0,ripple(p+vec2(0.,e))-r0)/e*mix(.16,.46,storm)*fade;
  vec3 n=normalize(vec3(-slope.x,1.,-slope.y));

  // 水深吸收與浪峰透光
  float shore=shoreDist(p), depth=max(vW.y-bedY(shore),0.), crest=ch.x-.47;
  vec3 shallow=uDeep*1.9+vec3(.035,.085,.070)*(.35+.65*uSunE);
  vec3 c=mix(shallow,uDeep,1.-exp(-depth*.85))*(1.+crest*.55);
  float back=max(dot(v,normalize(vec3(-uSun.x,0.,-uSun.z))),0.);
  c+=vec3(.010,.090,.075)*uSunE*(max(crest,0.)*.8+max(vWave.x,0.)*amp*.6)*back*back;

  // 菲涅耳反射與太陽鏡面
  float F=min(.02+.98*pow(1.-max(dot(n,v),.02),5.),.88);
  vec3 r=reflect(-v,n); r.y=abs(r.y)+.02; r=normalize(r); vec3 refl=skyBase(r);
  if(uRefl>.5){ vec4 k=clouds(r,2); refl=mix(refl,k.rgb,k.a*.85); }
  c=mix(c,refl,F);
  float s=max(dot(r,uSun),0.); c+=uSunCol*uSunE*(pow(s,620.)*6.+pow(s,80.)*.30+pow(s,9.)*.035)*(1.-.5*xray);

  // 風浪白沫與岸邊拍打的水花
  float cap=0.; if(storm>.12) cap=smoothstep(.60,.80,fbm(p*.31-uFlow*.32,3)+crest*.55+vWave.x*.14)*smoothstep(.12,.70,storm);
  float lap=(1.-smoothstep(0.,.42,depth))*smoothstep(-7.,-2.,shore)*smoothstep(.34,.66,vn(p*1.7+uFlow*.6)+.16*sin(t*1.1+shore*3.))*(.28+.5*storm);
  float foam=clamp(cap*.72+lap,0.,.85); c=mix(c,mix(uHorizon,vec3(1.),.4)*(.55+.4*uSunE),foam);

  c+=flash*vec3(.20,.23,.30); c=mix(c,uHorizon,smoothstep(uFog.x,uFog.y,dist)*.92);
  float al=max(max(mix(.22,.97,smoothstep(0.,1.1,depth)),foam*.9),F); // 岸邊變淺時透出拋石護坡
  gl_FragColor=vec4(c,mix(al,min(al,.30),xray));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// 淹水時涵蓋整個場景的水面：中央格距與水庫相近，越外圍越疏
function wideGrid(size, seg) {
  const g = new THREE.PlaneGeometry(2, 2, seg, seg).rotateX(-Math.PI / 2), a = g.attributes.position, f = u => (u * .25 + u ** 5 * .75) * size / 2;
  for (let i = 0; i < a.count; i++) a.setXYZ(i, f(a.getX(i)), 0, f(a.getZ(i))); return g;
}

// 水面網格每格約 1.82 m，格數隨水庫大小增減，不同規模的案場看到同樣細緻的波浪
const CELL = 1.82, segments = size => Math.min(360, Math.max(24, Math.round(size / CELL)));

export class Water {
  // U 是與 view.js 共用的 uniform（t、amp、level、storm、xray、flash），sky 是 Atmosphere 的 uniform，pond 是案場的水庫尺寸
  constructor(renderer, scene, U, sky, pond = POND) {
    this.renderer = renderer;
    this.uniforms = { ...sky, t: U.t, amp: U.amp, level: U.level, storm: U.storm, xray: U.xray, flash: U.flash, uFlow: { value: [0, 0] }, uChop: { value: 7 }, uRefl: { value: 1 }, uBasin: { value: [0, 0, 0] }, uFade: { value: [0, 1] } };
    this.material = new THREE.ShaderMaterial({ transparent: true, uniforms: this.uniforms, vertexShader: VS, fragmentShader: FS });
    const make = g => { const o = new THREE.Mesh(g, this.material); o.renderOrder = 2; o.frustumCulled = false; scene.add(o); return o; };
    this.mesh = make(new THREE.BufferGeometry()); this.flood = make(new THREE.BufferGeometry()); this.flood.visible = false; this.resize(pond);
  }
  // 依水庫尺寸重建兩張網格，材質沿用。網格密度不隨畫質改變，任何檔位的浮台都貼著同一個水面
  resize({ hx, hz, r }) {
    const w = hx * 2 + 6, d = hz * 2 + 6, [near, far] = waveFade({ hx, hz }), k = near / 190; for (const o of [this.mesh, this.flood]) o.geometry.dispose();
    this.mesh.geometry = new THREE.PlaneGeometry(w, d, segments(w), segments(d)).rotateX(-Math.PI / 2); this.flood.geometry = wideGrid(1500 * k, Math.round(160 * Math.min(1.5, k)));
    this.uniforms.uBasin.value = [hx, hz, r]; this.uniforms.uFade.value = [near, far];
  }
  get active() { return shaderReady(this.renderer, this.mesh); }
  update(dt, storm, dir) { const f = this.uniforms.uFlow.value, v = dt * (.8 + storm * 1.6); f[0] += dir[0] * v; f[1] += dir[1] * v; } // 累加位移，風向改變時波紋不會跳動
  setFlooded(on) { this.flood.visible = on; this.mesh.visible = !on; }
  setQuality(chop, reflectClouds) { this.uniforms.uChop.value = chop; this.uniforms.uRefl.value = reflectClouds ? 1 : 0; }
  dispose() { for (const o of [this.mesh, this.flood]) { o.removeFromParent(); o.geometry.dispose(); } this.material.dispose(); }
}
