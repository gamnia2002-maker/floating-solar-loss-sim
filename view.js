// 3D 場景：依 plant.js 的幾何建模，依 sim.js 的狀態更新畫面
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MOD, PX, PZ, UGX, UGZ, PER, BX, BZ, BLOCKS, MODS, HW, HD, ISL, POND, GY, PAD, MANHOLE, DOCK, blocks, lines, inverters, acbs, station, trunks, modLocal, pondOut, rng, modName, unitName } from './plant.js';

const V3 = THREE.Vector3, C = c => new THREE.Color(c), R = rng(77), UP = new V3(0, 1, 0);
const U = { t: { value: 0 }, storm: { value: 0 }, xray: { value: 0 }, amp: { value: .03 }, wind: { value: new THREE.Vector2(.6, .8) }, sun: { value: new V3(-.42, .62, .55).normalize() }, mark: { value: 1 }, blk: { value: null }, crack: { value: null }, level: { value: 0 }, flash: { value: 0 } };
// CPU 與水面著色器共用同一組波形
const WV = [[.11, .07, .9, .5], [-.05, .16, 1.3, .3], [.19, -.11, 1.7, .2]];
export const wave = (x, z, t, a) => { let y = 0; for (const [k, l, w, m] of WV) y += Math.sin(x * k + z * l + t * w) * m; return y * a; };

// 畫質三段：只調整解析度、陰影貼圖尺寸與火焰煙霧的粒子數。
// 波浪、彈簧連動、火光 PointLight、46 m 墜落、颱風斜雨與真實陰影在任何檔位都不可關閉
// bias 與 normalBias 隨貼圖解析度放大，避免低解析度陰影出現條紋
export const QUALITY = {
  high: { dpr: 2, shadow: 2048, particles: 1, bias: -.0006, normalBias: .05 },
  balanced: { dpr: 1.5, shadow: 1024, particles: .75, bias: -.0008, normalBias: .12 },
  low: { dpr: 1, shadow: 512, particles: .4, bias: -.0012, normalBias: .25 },
};

// ---- 幾何小工具 ----
function loft(rings) { // rings: [寬, 深, y, 切角]
  const P = [], N = 8, pt = ([w, d, y, c], i) => { const a = w / 2, b = d / 2; return [[a - c, b], [a, b - c], [a, -b + c], [a - c, -b], [-a + c, -b], [-a, -b + c], [-a, b - c], [-a + c, b]][i].concat(y); };
  const v = p => P.push(p[0], p[2], p[1]);
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < N; i++) { const a = pt(rings[r], i), b = pt(rings[r], (i + 1) % N), c = pt(rings[r + 1], i), d = pt(rings[r + 1], (i + 1) % N); v(a); v(b); v(c); v(b); v(d); v(c); }
  const top = rings[rings.length - 1]; for (let i = 1; i < N - 1; i++) { v(pt(top, 0)); v(pt(top, i)); v(pt(top, i + 1)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); return g;
}
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (r, h, x = 0, y = 0, z = 0, n = 10, r2 = r) => new THREE.CylinderGeometry(r2, r, h, n).translate(x, y, z);
function merge(list) { // [幾何, 顏色]
  const P = [], N = [], K = []; for (const [g0, c] of list) { const g = g0.index ? g0.toNonIndexed() : g0, k = C(c); P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) K.push(k.r, k.g, k.b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(K, 3)); return g;
}
function canvas(w, h, f) { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); return c; }
function tex(c, rep, srgb = true) { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); } t.anisotropy = 8; return t; }
const speck = (base, cols, n, s) => canvas(256, 256, (g, w, h) => { g.fillStyle = base; g.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) { g.fillStyle = cols[R() * cols.length | 0]; g.globalAlpha = .25 + R() * .5; const r = s * (.4 + R()), x = R() * w, y = R() * h; for (const ox of [0, -w, w]) for (const oy of [0, -h, h]) { g.beginPath(); g.ellipse(x + ox, y + oy, r, r * (.6 + R() * .4), 0, 0, 7); g.fill(); } } });

function moduleAtlas() {
  return canvas(2048, 2048, (g, W) => {
    g.fillStyle = '#c9ced1'; g.fillRect(0, 0, W, W);
    g.fillStyle = '#101b2b'; g.fillRect(14, 14, W - 28, 996);
    const cw = (W - 60) / 24, ch = 964 / 6;
    for (let i = 0; i < 24; i++) for (let j = 0; j < 6; j++) { const x = 24 + i * cw + (i > 11 ? 12 : 0), y = 30 + j * ch, v = R() * 8; g.fillStyle = `rgb(${12 + v},${24 + v},${46 + v * 1.4})`; g.fillRect(x + 2, y + 2, cw - 4, ch - 4); g.strokeStyle = 'rgba(168,184,198,.42)'; g.lineWidth = 1.6; for (let b = 1; b < 9; b++) { g.beginPath(); g.moveTo(x + 2, y + b * ch / 9); g.lineTo(x + cw - 2, y + b * ch / 9); g.stroke(); } }
    g.fillStyle = 'rgba(190,200,208,.75)'; g.fillRect(24 + 12 * cw + 1, 24, 8, 976);
    // 背板
    g.fillStyle = '#e9ebe8'; g.fillRect(0, 1024, 1024, 512); g.strokeStyle = '#b9bfc0'; g.lineWidth = 16; g.strokeRect(8, 1032, 1008, 496); g.fillStyle = '#23282b'; for (const x of [260, 500, 740]) g.fillRect(x, 1250, 44, 60); g.strokeStyle = '#23282b'; g.lineWidth = 7; g.beginPath(); g.moveTo(280, 1300); g.bezierCurveTo(330, 1460, 470, 1440, 520, 1300); g.moveTo(520, 1300); g.bezierCurveTo(570, 1460, 700, 1440, 760, 1300); g.stroke();
  });
}
const crackTex = () => canvas(512, 256, (g, w, h) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; const cx = 200, cy = 130;
  for (let i = 0; i < 46; i++) { let a = i / 46 * 6.283 + R() * .1, x = cx, y = cy; g.lineWidth = .7 + R() * 1.6; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 14; k++) { a += (R() - .5) * .42; x += Math.cos(a) * 26; y += Math.sin(a) * 18; g.lineTo(x, y); } g.stroke(); }
  for (let r = 12; r < 330; r *= 1.35) { g.lineWidth = .8; g.beginPath(); for (let k = 0; k <= 40; k++) { const a = k / 40 * 6.283, q = r * (.86 + R() * .26); g[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * q, cy + Math.sin(a) * q * .75); } g.stroke(); }
  const gr = g.createRadialGradient(cx, cy, 2, cx, cy, 60); gr.addColorStop(0, 'rgba(255,255,255,.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
});

// ---- 隨浮台剛體移動的實例化材質 ----
const VS_HEAD = `attribute vec3 iPos; attribute vec3 iScl; attribute float iBlk; attribute vec4 iSt; uniform sampler2D tBlk; varying vec4 vSt; varying vec3 vLoc;
vec3 qrot(vec4 q, vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
`;
const VS_N = `vec4 bq=texelFetch(tBlk,ivec2(int(iBlk+.5),1),0); vec3 bp=texelFetch(tBlk,ivec2(int(iBlk+.5),0),0).xyz; vSt=iSt; vLoc=position;
float ct=cos(iSt.z), st_=sin(iSt.z); mat3 tl=mat3(1.,0.,0., 0.,ct,st_, 0.,-st_,ct);
vec3 objectNormal=qrot(bq,tl*(normal/iScl)); objectNormal=normalize(objectNormal);`;
const VS_P = `vec3 transformed = iSt.x>8.5 ? vec3(0.,-900.,0.) : qrot(bq, tl*(position*iScl)+iPos-vec3(0.,iSt.y,0.))+bp;`;
const FS_TINT = `
 float cd=floor(vSt.x+.5), fl=floor(vSt.w+.5);
 if(cd==1.) { FRAC }
 if(cd==3.) { float n=fract(sin(dot(floor(vLoc.xz*9.),vec2(12.9,78.2)))*43758.5); diffuseColor.rgb=mix(vec3(.018,.016,.015),vec3(.10,.085,.075),n*.7); }
 if(cd==4.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.30,.16,.42),.35);
 if(cd==7.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.14,.12),.55);
 if(uMark>.5){ if(fl==1.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.03,.02),.74); else if(fl==2.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.34,.0),.72); else if(fl==3.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.20,.28,.35),.55); }`;
function patch(m, frac = 'diffuseColor.rgb*=.8;') {
  m.onBeforeCompile = s => {
    s.uniforms.tBlk = U.blk; s.uniforms.uMark = U.mark; s.uniforms.tCrack = U.crack;
    s.vertexShader = VS_HEAD + s.vertexShader.replace('#include <beginnormal_vertex>', VS_N).replace('#include <begin_vertex>', VS_P);
    s.fragmentShader = 'varying vec4 vSt; varying vec3 vLoc; uniform float uMark; uniform sampler2D tCrack;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + FS_TINT.replace('FRAC', frac));
  }; m.customProgramCacheKey = () => 'blk' + frac; return m;
}
function depthMat() { const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); m.onBeforeCompile = s => { s.uniforms.tBlk = U.blk; s.vertexShader = VS_HEAD + s.vertexShader.replace('#include <begin_vertex>', `vec4 bq=texelFetch(tBlk,ivec2(int(iBlk+.5),1),0); vec3 bp=texelFetch(tBlk,ivec2(int(iBlk+.5),0),0).xyz; vSt=iSt; vLoc=position; float ct=cos(iSt.z), st_=sin(iSt.z); mat3 tl=mat3(1.,0.,0., 0.,ct,st_, 0.,-st_,ct);` + VS_P); }; return m; }
function inst(geo, mat, items, shadow) { // items: [塊, x,y,z, sx,sy,sz]
  const n = items.length, g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  const p = new Float32Array(n * 3), s = new Float32Array(n * 3), b = new Float32Array(n), t = new Float32Array(n * 4);
  items.forEach((q, i) => { b[i] = q[0]; p.set(q.slice(1, 4), i * 3); s.set(q.length > 4 ? q.slice(4, 7) : [1, 1, 1], i * 3); });
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(p, 3)); g.setAttribute('iScl', new THREE.InstancedBufferAttribute(s, 3)); g.setAttribute('iBlk', new THREE.InstancedBufferAttribute(b, 1)); const st = new THREE.InstancedBufferAttribute(t, 4); st.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iSt', st); g.instanceCount = n;
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; if (shadow) { m.castShadow = true; m.customDepthMaterial = depthMat(); } m.st = st; return m;
}

const NOISE = `float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);} float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);} float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+7.1;a*=.5;}return s;}
vec3 skyc(vec3 d,float storm){ float y=max(d.y,0.); vec3 c=mix(vec3(.74,.84,.90),vec3(.20,.43,.70),pow(y,.52)); vec3 s=mix(vec3(.46,.50,.52),vec3(.20,.24,.28),pow(y,.6)); return mix(c,s,storm); }`;

export class View {
  constructor(canvasEl, quality) {
    const r = this.r = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = .92; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.Fog(0xc4d6df, 320, 1700); this.cam = new THREE.PerspectiveCamera(38, 1, 1, 4000);
    this.ctl = new OrbitControls(this.cam, canvasEl); Object.assign(this.ctl, { enableDamping: true, dampingFactor: .09, minDistance: 9, maxDistance: 620, maxPolarAngle: 1.52, zoomSpeed: 1.1, screenSpacePanning: false }); this.ctl.addEventListener('start', () => { this.fly = null; this.moved = 1; });
    this.blkData = new Float32Array(BLOCKS * 8); this.blkTex = new THREE.DataTexture(this.blkData, BLOCKS, 2, THREE.RGBAFormat, THREE.FloatType); this.blkTex.needsUpdate = true; U.blk.value = this.blkTex; U.crack.value = tex(crackTex(), 0, false); U.crack.value.wrapS = U.crack.value.wrapT = THREE.RepeatWrapping;
    this.stormT = 0; this.picks = []; this.labels = []; this.Q = new THREE.Quaternion(); this.tmp = new V3();
    this.sky(); this.light(); this.ground(); this.water(); this.arrays(); this.moor(); this.cable(); this.shore(); this.fx(); this.setQuality(quality); this.view('all', 1);
  }
  // 即時切換畫質：不碰模擬狀態與鏡頭
  setQuality(tier) {
    const k = QUALITY[tier] ? tier : 'high', q = QUALITY[k], s = this.sun.shadow; this.quality = k; this.particleScale = q.particles; this.r.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, q.dpr)); this.pointScale();
    s.mapSize.set(q.shadow, q.shadow); s.bias = q.bias; s.normalBias = q.normalBias; if (s.map) { s.map.dispose(); s.map = null; } this.r.shadowMap.enabled = true; this.r.shadowMap.needsUpdate = true; this.dirty(); // 丟棄舊貼圖，下一幀以新尺寸重建
  }
  add(g, m, s = 1) { const o = new THREE.Mesh(g, m); if (s) o.castShadow = o.receiveShadow = true; this.scene.add(o); return o; }
  sky() {
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { t: U.t, storm: U.storm, sun: U.sun, flash: U.flash }, vertexShader: 'varying vec3 d; void main(){d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww;}', fragmentShader: `varying vec3 d; uniform float t,storm,flash; uniform vec3 sun; ${NOISE}
      void main(){ vec3 n=normalize(d); vec3 c=skyc(n,storm); float y=max(n.y,.0); vec2 p=n.xz/(y+.13); float a=fbm(p*.75+t*.006*(1.+storm*9.)), b=fbm(p*1.9-t*.01*(1.+storm*9.)); float k=smoothstep(mix(.50,.26,storm),mix(.86,.62,storm),a*.75+b*.35)*smoothstep(.0,.16,n.y);
      c=mix(c,mix(vec3(.98),mix(vec3(.42,.45,.48),vec3(.15,.17,.20),b*1.3),storm),k*.9); float s=max(dot(n,sun),0.); c+=(1.-storm)*(vec3(1.,.93,.78)*pow(s,900.)*6.+vec3(1.,.86,.62)*pow(s,14.)*.16); c+=flash*.8; gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` });
    const s = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), m); s.frustumCulled = false; s.renderOrder = -10; const es = new THREE.Scene(); m.toneMapped = false; es.add(s); const pm = new THREE.PMREMGenerator(this.r); this.scene.environment = pm.fromScene(es, 0, .1, 10).texture; m.toneMapped = true; this.scene.add(s);
  }
  light() {
    const s = this.sun = new THREE.DirectionalLight(0xfff1dc, 3.1); s.position.copy(U.sun.value).multiplyScalar(260); s.castShadow = true; const c = s.shadow.camera; c.left = -128; c.right = 128; c.top = 128; c.bottom = -128; c.near = 60; c.far = 520; this.scene.add(s, s.target); this.hemi = new THREE.HemisphereLight(0xcfe4f2, 0x5d6a55, .3); this.scene.add(this.hemi);
    this.fl = new THREE.PointLight(0xff7a1e, 0, 60, 1.6); this.scene.add(this.fl);
  }
  outline(o) { const { hx, hz, r } = POND, R2 = Math.max(.5, r + o), P = []; [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].forEach(([sx, sz, q]) => { for (let i = 0; i <= 14; i++) { const a = (q + i / 14) * Math.PI / 2; P.push([sx * (hx - r) + Math.cos(a) * R2, sz * (hz - r) + Math.sin(a) * R2]); } }); return P; }
  ring(o1, y1, o2, y2, mat, uv = .1) {
    const a = this.outline(o1), b = this.outline(o2), n = a.length, P = [], T = [], I = []; for (let i = 0; i <= n; i++) for (const [p, y] of [[a[i % n], y1], [b[i % n], y2]]) { P.push(p[0], y, p[1]); T.push(p[0] * uv, p[1] * uv); }
    for (let i = 0; i < n; i++) { const k = i * 2; I.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); g.computeVertexNormals(); if (g.attributes.normal.getY(0) < 0) { g.setIndex(I.reverse()); g.computeVertexNormals(); } const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.scene.add(m); return m;
  }
  ground() {
    const L = (map, o = {}) => new THREE.MeshStandardMaterial({ map, roughness: 1, envMapIntensity: .5, ...o });
    const grass = L(tex(speck('#68753f', ['#5f6d38', '#717d46', '#59663a', '#7d8050', '#64713c'], 5200, 2.2), 1)), rock = L(tex(speck('#5f625d', ['#8f918a', '#a5a69e', '#75776f', '#4b4e4a', '#b3b2a8'], 420, 13), 1)), asp = L(tex(speck('#77797a', ['#6d6f70', '#85878a', '#7d7f7f'], 900, 3), 1)), mud = L(tex(speck('#5f6149', ['#575a42', '#6d6d52', '#4e523d'], 500, 9), 1));
    this.ring(-4.4, -4, .6, .55, rock, .16); this.ring(.6, .55, 2.4, GY, rock, .16); this.ring(2.35, GY, 3.6, GY, grass); this.ring(3.4, GY + .02, 8, GY + .02, asp, .12); this.ring(7.8, GY, 11, GY - .02, grass, .09); this.ring(11, GY - .02, 60, GY - .1, grass, .07); this.ring(60, GY - .1, 900, GY - .3, grass, .035);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(POND.hx * 2, POND.hz * 2).rotateX(-Math.PI / 2), mud); f.position.y = -4; f.receiveShadow = true; this.scene.add(f);
    // 周邊魚塭與田區
    const pw = new THREE.MeshStandardMaterial({ color: 0x5f8486, roughness: .12, metalness: 0 }), dk = L(tex(speck('#8c8a66', ['#7b7a55', '#a09c78'], 600, 5), 3)); const rects = [[-240, -60, 90, 120], [-240, 85, 90, 130], [-345, 0, 80, 200], [245, -90, 100, 90], [245, 20, 100, 90], [360, -30, 90, 190], [-90, -195, 150, 110], [90, -205, 160, 130], [-20, -330, 340, 80], [-150, 210, 160, 90], [170, 215, 180, 90], [0, 330, 420, 90], [-330, 230, 110, 140], [350, 200, 120, 170]];
    for (const [x, z, w, d] of rects) { const a = new THREE.Mesh(new THREE.PlaneGeometry(w + 7, d + 7).rotateX(-Math.PI / 2), dk); a.position.set(x, GY + .03, z); const b = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), pw); b.position.set(x, GY + .1, z); this.scene.add(a, b); }
    // 樹
    const tg = merge([[cyl(.22, 2.6, 0, 1.3, 0, 6), '#6b5a45'], [new THREE.IcosahedronGeometry(1.9, 1).scale(1, 1.05, 1).translate(0, 3.9, 0), '#5a7440'], [new THREE.IcosahedronGeometry(1.3, 1).translate(.9, 5.1, .4), '#6d8749'], [new THREE.IcosahedronGeometry(1.3, 1).translate(-1, 3.4, -.6), '#4d6638']]);
    const n = 170, T = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true, envMapIntensity: .5 }), n), m = new THREE.Matrix4(); for (let i = 0; i < n; i++) { let x, z, k = 0; do { x = (R() - .5) * 760; z = (R() - .5) * 700; if (i < 62) { z = -(POND.hz + 14 + R() * 5); x = (i / 62 - .5) * 260; } } while (k++ < 50 && (pondOut(x, z)[0] < 12 || (z > 84 && Math.abs(x - 20) < 75 && z < 135) || rects.some(q => Math.abs(x - q[0]) < q[2] / 2 + 2 && Math.abs(z - q[1]) < q[3] / 2 + 2))); const s = .7 + R() * .9; m.compose(new V3(x, GY - .1, z), new THREE.Quaternion().setFromAxisAngle(UP, R() * 6), new V3(s, s * (.85 + R() * .4), s)); T.setMatrixAt(i, m); } T.castShadow = true; this.scene.add(T);
    // 遠山
    const hp = [], N = 90; for (let i = 0; i < N; i++) { const a = i / N * 6.2832, b = (i + 1) / N * 6.2832, H = q => 24 + 66 * Math.max(0, Math.sin(q * 2.1 + 1)) * (.6 + .4 * Math.sin(q * 9)) + 14 * Math.sin(q * 23) ** 2, p = (q, h) => [Math.cos(q) * 1250, h, Math.sin(q) * 1250]; hp.push(...p(a, -4), ...p(b, -4), ...p(a, H(a)), ...p(b, -4), ...p(b, H(b)), ...p(a, H(a))); } const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); hg.computeVertexNormals(); this.scene.add(new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ color: 0x7f97a0, side: THREE.DoubleSide })));
  }
  water() {
    const g = new THREE.PlaneGeometry(POND.hx * 2 + 6, POND.hz * 2 + 6, 120, 96).rotateX(-Math.PI / 2);
    const m = new THREE.ShaderMaterial({ transparent: true, uniforms: { t: U.t, storm: U.storm, xray: U.xray, amp: U.amp, wind: U.wind, sun: U.sun, level: U.level, flash: U.flash },
      vertexShader: `uniform float t,amp,level; varying vec3 w; void main(){ vec3 p=position; p.y=level+amp*(${WV.map(([k, l, q, a]) => `sin(p.x*${k.toFixed(3)}+p.z*${l.toFixed(3)}+t*${q.toFixed(3)})*${a.toFixed(2)}`).join('+')}); w=p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: `uniform float t,storm,xray,flash; uniform vec2 wind; uniform vec3 sun; varying vec3 w; ${NOISE}
      float H(vec2 p){ vec2 a=wind*t; return vn(p*.55-a*.5)*.55+vn(p*1.35+vec2(a.y,-a.x)*.35-a*.7)*.28+vn(p*3.1-a*1.2)*.12; }
      void main(){ vec3 v=cameraPosition-w; float dist=length(v); v/=dist; float e=.06+dist*.0016, k=mix(.26,.85,storm)/(1.+dist*.011); float h=H(w.xz); vec3 n=normalize(vec3(-(H(w.xz+vec2(e,0.))-h)/e*k,1.,-(H(w.xz+vec2(0.,e))-h)/e*k));
      float f=.03+.97*pow(1.-max(dot(n,v),0.),5.); f=min(f,.86); vec3 r=reflect(-v,n); r.y=abs(r.y); vec3 deep=mix(vec3(.060,.150,.140),vec3(.085,.115,.105),storm); vec3 c=mix(deep*(1.+.35*(h-.5)),skyc(r,storm),f); float s=max(dot(r,sun),0.); c+=(1.-storm)*vec3(1.,.93,.8)*(pow(s,420.)*3.5+pow(s,40.)*.10);
      float cap=smoothstep(.60,.80,fbm(w.xz*.33-wind*t*.35))*smoothstep(.62,.80,h)*storm; c=mix(c,vec3(.72,.77,.78),cap*.7); c+=flash*.25; gl_FragColor=vec4(c,mix(.965,.30,xray));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` });
    const o = this.wat = new THREE.Mesh(g, m); o.renderOrder = 2; o.frustumCulled = false; this.scene.add(o); const f = this.flood = new THREE.Mesh(new THREE.PlaneGeometry(1500, 1500, 150, 150).rotateX(-Math.PI / 2), m); f.renderOrder = 2; f.visible = false; f.frustumCulled = false; this.scene.add(f);
  }
  arrays() {
    const at = tex(moduleAtlas()); const mg = new THREE.BoxGeometry(MOD.w, MOD.t, MOD.d), uv = mg.attributes.uv, nr = mg.attributes.normal;
    for (let i = 0; i < uv.count; i++) { const y = nr.getY(i), u = uv.getX(i), v = uv.getY(i); if (y > .5) uv.setXY(i, u, .5 + v * .5); else if (y < -.5) uv.setXY(i, u * .5, .25 + v * .25); else uv.setXY(i, .8 + u * .02, .1 + v * .02); }
    mg.rotateX(MOD.tilt); this.modGeo = mg; this.modMat = new THREE.MeshStandardMaterial({ map: at, roughness: .16, metalness: .12, envMapIntensity: .85 });
    const mods = [], fl = [], wk = [], tr = [], br = [];
    blocks.forEach((B, b) => {
      for (let k = 0; k < 12; k++) { const [x, z] = modLocal(k); mods.push([b, x, .62, z - .12]); fl.push([b, x, 0, z - .12]); wk.push([b, x, 0, z + .74, 2.26, 1, .5]); }
      if (B.bx === 1 || B.bx === 3) for (const o of [-.95, .95]) wk.push([b, 3 * PX + UGX / 2, 0, o, .98, 1.05, 1.78]);
      if (B.bz === 0) for (let c = 0; c < 6; c++) wk.push([b, (c - 2.5) * PX, 0, -PZ - .62, 2.26, 1.05, 1.0]);
      if (B.bz === BZ - 1) for (let c = 0; c < 6; c++) wk.push([b, (c - 2.5) * PX, 0, PZ + .7, 2.26, 1.05, .92]);
      if (B.bx === 0) for (const o of [-.95, .95]) wk.push([b, -3 * PX - .58, 0, o, 1.06, 1.05, 1.78]); if (B.bx === BX - 1) for (const o of [-.95, .95]) wk.push([b, 3 * PX + .58, 0, o, 1.06, 1.05, 1.78]);
      if (B.bz % 4 === 1) tr.push([b, B.bx & 1 ? .5 : 0, .40, PZ - .02, 6 * PX + (B.bx & 1 ? 1.1 : 0), .11, .24]);
      if (B.bx === 1 || B.bx === 3) tr.push([b, 3 * PX + .82, .42, 0, .22, .11, 2 * PZ + .3]);
    });
    lines.forEach(l => { const ns = Math.abs(l.lz) > 1; br.push([l.b, l.lx, .28, l.lz, ns ? 4.2 : .16, .16, ns ? .16 : 2.6]); });
    const plat = v => { for (const dx of [-.62, .62]) for (const dz of [-.62, .62]) wk.push([v.b, v.lx + dx, 0, v.lz + dz, 1.18, 1.1, 1.18]); };
    inverters.forEach(plat); acbs.forEach(plat); this.nWalkBase = MODS;
    const fg = merge([[loft([[2.0, .98, -.16, .14], [2.16, 1.1, .02, .16], [2.16, 1.1, .26, .16], [1.98, .94, .36, .16]]), '#e3e5e0'], [box(.09, .36, .10, -.72, .52, -.42), '#aeb6ba'], [box(.09, .36, .10, .72, .52, -.42), '#aeb6ba'], [box(.09, .15, .10, -.72, .42, .40), '#aeb6ba'], [box(.09, .15, .10, .72, .42, .40), '#aeb6ba'], [box(1.7, .05, .07, 0, .40, -.42), '#aeb6ba']]);
    const wg = loft([[.92, .9, -.12, .05], [1, 1, 0, .05], [1, 1, .22, .05], [.93, .86, .29, .05]]);
    const FM = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62, envMapIntensity: .7 })), WM = patch(new THREE.MeshStandardMaterial({ color: 0xc3c8c5, roughness: .8, envMapIntensity: .7 })), TM = patch(new THREE.MeshStandardMaterial({ color: 0xd27a32, roughness: .7 }));
    this.mMod = inst(mg, patch(this.modMat, 'vec3 ck=texture2D(tCrack,vec2(vLoc.x*.42+.4,vLoc.z*.85+.5)).rgb; diffuseColor.rgb=mix(diffuseColor.rgb*1.15+vec3(.03,.035,.04),vec3(.80,.86,.88),ck.r*.85);'), mods, 1); this.mFlt = inst(fg, FM, fl, 1); this.mWalk = inst(wg, WM, wk, 1); this.mTray = inst(new THREE.BoxGeometry(1, 1, 1), TM, tr); this.mBar = inst(new THREE.BoxGeometry(1, 1, 1), patch(new THREE.MeshStandardMaterial({ color: 0x9aa5a8, roughness: .45, metalness: .5 })), br);
    const ig = merge([[box(.08, 1.5, .08, -.55, 1.0, .1), '#8b9498'], [box(.08, 1.5, .08, .55, 1.0, .1), '#8b9498'], [box(1.1, .78, .34, 0, 1.15, .02), '#eef0ee'], [box(1.0, .5, .1, 0, 1.18, -.2), '#59636a'], [box(.34, .16, .02, -.22, 1.3, .2), '#1c2b33'], [box(1.0, .16, .22, 0, .68, .0), '#3c464c'], [box(1.55, .05, 1.0, 0, 1.84, .02).rotateX(.05), '#cfd6d8']]);
    const ag = merge([[box(1.05, 1.35, .55, 0, 1.0, 0), '#b9c2c4'], [box(.48, 1.2, .02, -.26, 1.0, .285), '#d6dcdd'], [box(.48, 1.2, .02, .26, 1.0, .285), '#d6dcdd'], [box(.16, .16, .03, .26, 1.3, .30), '#e8b21a'], [box(1.25, .06, .75, 0, 1.71, 0), '#8d979b']]);
    const EM = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .1 })); this.mInv = inst(ig, EM, inverters.map(v => [v.b, v.lx, 0, v.lz]), 1); this.mAcb = inst(ag, EM, acbs.map(v => [v.b, v.lx, 0, v.lz]), 1);
    this.scene.add(this.mMod, this.mFlt, this.mWalk, this.mTray, this.mBar, this.mInv, this.mAcb);
    // 脫落模組
    this.lMax = 1600; this.mLoose = new THREE.InstancedMesh(mg, new THREE.MeshStandardMaterial({ map: at, roughness: .25, envMapIntensity: .8 }), this.lMax); this.mLoose.count = 0; this.mLoose.frustumCulled = false; this.mLoose.castShadow = true; this.scene.add(this.mLoose);
  }
  moor() {
    this.mLine = new THREE.InstancedMesh(new THREE.CylinderGeometry(.045, .045, 1, 6).translate(0, .5, 0), new THREE.MeshStandardMaterial({ roughness: .8 }), lines.length); this.mLine.frustumCulled = false; lines.forEach((l, i) => this.mLine.setColorAt(i, C(0xc9b26a))); this.scene.add(this.mLine);
    const g = merge([[loft([[1.5, 1.5, 0, .2], [1.4, 1.4, .75, .2], [1.1, 1.1, .9, .2]]), '#a9aaa2'], [new THREE.TorusGeometry(.16, .04, 6, 12).translate(0, 1.02, 0), '#5a6266']]), a = this.mAnc = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), lines.length), m = new THREE.Matrix4(); lines.forEach((l, i) => a.setMatrixAt(i, m.makeTranslation(l.ax, l.ay, l.az))); this.scene.add(a);
  }
  cable() {
    this.cMat = new THREE.MeshStandardMaterial({ color: 0x15181a, roughness: .6 }); this.cab = trunks.map(() => ({ a: null, b: null, key: '' })); this.nCF = 34; this.mCF = new THREE.InstancedMesh(new THREE.CapsuleGeometry(.24, .5, 4, 10).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xee6a1f, roughness: .5 }), this.nCF * 4); this.mCF.frustumCulled = false; this.mCF.castShadow = true; for (let i = 0; i < this.nCF * 4; i++) this.mCF.setColorAt(i, C(0xffffff)); this.scene.add(this.mCF);
    // 上岸護管、人孔、電纜溝
    const con = new THREE.MeshStandardMaterial({ color: 0xb5b3aa, roughness: 1 }), blk = new THREE.MeshStandardMaterial({ color: 0x24282a, roughness: .6 }); trunks.forEach((t, i) => { const x = t.p[4][0]; const c = new THREE.CatmullRomCurve3([[x, .1, POND.hz - 1.2], [x, .75, POND.hz + .4], [x, GY + .12, POND.hz + 2.8], [x * .5, GY + .1, POND.hz + 8]].map(p => new V3(...p))); this.add(new THREE.TubeGeometry(c, 24, .13, 8), blk); });
    this.add(box(3, .5, 2.4, MANHOLE.x, GY + .15, MANHOLE.z), con); this.add(cyl(.45, .08, MANHOLE.x, GY + .44, MANHOLE.z, 20), new THREE.MeshStandardMaterial({ color: 0x4e5557, roughness: .7, metalness: .4 })); for (let x = 2; x < 39; x += 1.02) this.add(box(.98, .12, .9, x, GY + .04, 95.6), con, 0); for (let z = 96.5; z < 100; z += 1.02) this.add(box(.9, .12, .98, 38.6, GY + .04, z), con, 0);
  }
  shore() {
    const M = (c, o) => new THREE.MeshStandardMaterial({ color: c, roughness: .75, ...o }), vc = this.stMat = {}, G = GY + PAD.h; this.stMesh = {};
    this.add(box(PAD.hx * 2, PAD.h, PAD.hz * 2, PAD.x, GY + PAD.h / 2, PAD.z), M(0xc3c2ba, { roughness: 1 }));
    const eq = (k, list, sel) => { const s = station[k], m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .15 }), o = this.add(merge(list), m); o.position.set(s.x, G, s.z); o.userData.sel = { kind: 'station', id: k, name: s.name }; this.picks.push(o); this.stMesh[k] = o; };
    // 變壓器
    const T = [[box(2.3, 1.7, 1.45, 0, 1.15, 0), '#7f8f86'], [box(2.5, .1, 1.6, 0, 2.05, 0), '#6f7f77'], [box(2.6, .3, 1.5, 0, .15, 0), '#5c6965'], [new THREE.CylinderGeometry(.3, .3, 1.9, 14).rotateZ(Math.PI / 2).translate(-.1, 2.75, -.55), '#7f8f86'], [cyl(.06, .6, -.6, 2.35, -.5), '#6f7f77'], [cyl(.06, .6, .5, 2.35, -.5), '#6f7f77']]; for (let i = 0; i < 9; i++) for (const s of [-1, 1]) T.push([box(.06, 1.35, .55, -1 + i * .25, 1.15, s * 1.05), '#73837a']); for (const x of [-.7, 0, .7]) { T.push([cyl(.09, .75, x, 2.5, .25, 10, .05), '#7a3b22']); for (let k = 0; k < 4; k++) T.push([cyl(.15, .05, x, 2.25 + k * .15, .25), '#8a4528']); T.push([cyl(.03, .2, x, 2.95, .25), '#c9a14a']); }
    for (const [w, d, x, z] of [[5.2, .16, 0, 2], [5.2, .16, 0, -2], [.16, 4, 2.6, 0], [.16, 4, -2.6, 0]]) T.push([box(w, .4, d, x, .2, z), '#b1afa6']); eq('tr', T);
    // 高壓開關設備
    const H = [[box(3.9, .18, 1.7, 0, .09, 0), '#7c8487'], [box(4, .08, 1.9, 0, 2.42, 0), '#8a9498']]; for (let i = 0; i < 4; i++) { const x = -1.42 + i * .95; H.push([box(.92, 2.2, 1.5, x, 1.28, 0), '#d5dad7'], [box(.8, .95, .03, x, 1.85, .76), '#c3cac8'], [box(.8, .95, .03, x, .75, .76), '#c3cac8'], [box(.3, .2, .04, x, 2.05, .785), '#1c2b33'], [box(.12, .12, .05, x + .25, 1.55, .785), '#d43b22']); } eq('hv', H);
    // 低壓盤室與監控室
    const room = (w, c, dish) => { const L = [[box(w, 2.75, 2.8, 0, 1.5, 0), c], [box(w + .15, .14, 3, 0, 2.95, 0), '#98a2a4'], [box(.95, 2.05, .05, -w / 2 + .9, 1.2, 1.42), '#5f6c70'], [box(.08, .2, .08, -w / 2 + 1.25, 1.2, 1.47), '#e0e2e0']]; for (let i = 0; i < 6; i++) L.push([box(1.1, .06, .06, w / 2 - .9, 1.7 + i * .12, 1.43), '#7b878a']); L.push([box(.85, .65, .4, w / 2 - .7, .75, 1.65), '#eceeed'], [cyl(.24, .03, w / 2 - .7, .75, 1.86, 18).rotateX(0), '#59636a']); if (dish) L.push([cyl(.04, 2.2, .8, 4, -.8), '#8b9498'], [new THREE.SphereGeometry(.42, 12, 6, 0, 6.3, 0, 1.1).rotateX(1.2).translate(.8, 4.4, -.6), '#eceeed'], [cyl(.02, 1.6, -.6, 3.8, -.9), '#8b9498']); return L; };
    eq('lv', room(5, '#d9d6c9')); eq('scada', room(3.5, '#cfd6d4', 1));
    // 匯流排槽、低壓電纜橋架
    this.add(box(3.6, .22, .5, 34.2, G + 1.9, 107), M(0x9aa4a7, { metalness: .4 })); this.add(box(4.2, .14, .5, 27, G + .06, 107), M(0x9b998f)); for (const x of [33.6, 35.6]) this.add(box(.1, 1.9, .1, x, G + .95, 107), M(0x9aa4a7));
    // 圍籬
    const fz0 = PAD.z - PAD.hz - 1.2, fz1 = PAD.z + PAD.hz + 1.2, fx0 = PAD.x - PAD.hx - 1.2, fx1 = PAD.x + PAD.hx + 1.2, post = M(0x4f7a5c), net = new THREE.MeshStandardMaterial({ color: 0x5b8a69, alphaMap: tex(canvas(64, 64, (g, w) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, w); g.strokeStyle = '#fff'; g.lineWidth = 5; for (const x of [0, 16, 32, 48, 64]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, w); g.stroke(); } g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0); g.stroke(); }), 0, false), transparent: true, alphaTest: .3, side: THREE.DoubleSide }); net.alphaMap.wrapS = net.alphaMap.wrapT = THREE.RepeatWrapping;
    const fence = (x0, z0, x1, z1, h = 1.9) => { const L = Math.hypot(x1 - x0, z1 - z0), n = Math.round(L / 2.5), g = new THREE.PlaneGeometry(L, h); g.attributes.uv.array.forEach((v, i, a) => a[i] = i % 2 ? v * 2 : v * L * 1.2); const p = new THREE.Mesh(g, net); p.position.set((x0 + x1) / 2, GY + h / 2, (z0 + z1) / 2); p.rotation.y = -Math.atan2(z1 - z0, x1 - x0); this.scene.add(p); const im = new THREE.InstancedMesh(box(.08, h + .1, .08, 0, h / 2, 0), post, n + 1), m = new THREE.Matrix4(); for (let i = 0; i <= n; i++) im.setMatrixAt(i, m.makeTranslation(x0 + (x1 - x0) * i / n, GY, z0 + (z1 - z0) * i / n)); this.scene.add(im); };
    fence(fx0, fz0, 26, fz0); fence(31, fz0, fx1, fz0); fence(fx1, fz0, fx1, fz1); fence(fx1, fz1, fx0, fz1); fence(fx0, fz1, fx0, fz0);
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.4), new THREE.MeshStandardMaterial({ map: tex(canvas(1024, 256, (g, w, h) => { g.fillStyle = '#0f3f46'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 104px "Noto Sans TC",sans-serif'; g.fillText('PV STATION', w / 2, 118); g.font = '500 56px "Noto Sans TC",sans-serif'; g.fillText('水上型太陽光電案場', w / 2, 205); })), roughness: .7, side: THREE.DoubleSide })); sg.position.set(21.5, GY + 1.3, fz0 - .1); sg.rotation.y = Math.PI; this.scene.add(sg); const s2 = sg.clone(); s2.rotation.set(0, 0, 0); s2.position.z = fz1 + .1; s2.position.x = 33; this.scene.add(s2);
    // 併接電桿與線路
    const pole = merge([[cyl(.2, 11, 0, 5.5, 0, 10, .13), '#b3b1a8'], [box(2.2, .12, .12, 0, 10.2, 0), '#8d979b'], [cyl(.06, .35, -.95, 10.45, 0), '#7a3b22'], [cyl(.06, .35, 0, 10.45, 0), '#7a3b22'], [cyl(.06, .35, .95, 10.45, 0), '#7a3b22']]), pm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 }), xs = [-160, -110, -60, -10, 23, 75, 125, 175]; for (const x of xs) { const o = this.add(pole, pm); o.position.set(x, GY, 120); o.rotation.y = Math.PI / 2; } const wp = []; for (let i = 0; i < xs.length - 1; i++) for (const d of [-.95, 0, .95]) for (let k = 0; k < 10; k++) for (const u of [k / 10, (k + 1) / 10]) wp.push(xs[i] + (xs[i + 1] - xs[i]) * u, GY + 10.6 - 4 * u * (1 - u) * 1.1, 120 + d); for (const d of [-.6, 0, .6]) wp.push(23, GY + 10.6, 120 + d, 23 + d, GY + 2.7, 108); const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); this.scene.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x2b3033 })));
    // 維修碼頭與工作船
    const dg = []; for (let i = 0; i < 6; i++) dg.push([loft([[1.9, 1.2, -.1, .1], [2, 1.3, .3, .1]]).translate(0, 0, 4.6 - i * 1.32), '#c3c8c5']); dg.push([box(1.6, .1, 5, 0, 1, 7.4).rotateX(0), '#a9a394'], ...[-.8, .8].flatMap(x => [[box(.06, .06, 5, x, 2, 7.4), '#e8b21a'], [box(.05, .05, 5, x, 1.55, 7.4), '#e8b21a'], ...[-2.4, -1.2, 0, 1.2, 2.4].map(q => [box(.06, 1, .06, x, 1.5, 7.4 + q), '#e8b21a'])])); const dock = this.add(merge(dg), pm); dock.position.set(DOCK.x, 0, DOCK.z - 2);
    this.boatGeo = merge([[loft([[1.2, 3.6, -.25, .3], [1.75, 4.6, .45, .5]]), '#f0f1ee'], [box(1.4, .06, 3.7, 0, .46, 0), '#7f9aa0'], [box(.7, .7, .6, 0, .8, .3), '#e9ece9'], [box(.4, .8, .35, 0, .7, 2.3), '#2b3033']]); const bt = this.boat = this.add(this.boatGeo, pm); bt.position.set(DOCK.x + 2.6, 0, DOCK.z - 1); this.vcMat = pm;
    // 氣象站、CCTV、消防砂箱
    const mast = this.add(merge([[cyl(.09, 6, 0, 3, 0), '#c7ccca'], [box(1.6, .06, .06, 0, 5.8, 0), '#c7ccca'], [cyl(.14, .1, .75, 5.95, 0), '#2b3033'], [box(.5, .25, .04, -.7, 5.98, 0), '#2b3033'], [box(.7, .5, .05, 0, 3.2, .15).rotateX(0), '#16253a'], [box(.45, .6, .3, 0, 1.6, .2), '#eceeed']]), pm); mast.position.set(-22, GY, POND.hz + 9); for (const [x, z] of [[POND.hx + 9, POND.hz + 4], [-POND.hx - 9, POND.hz + 4], [POND.hx + 9, -POND.hz - 4], [-POND.hx - 9, -POND.hz - 4], [14, 99]]) { const o = this.add(merge([[cyl(.09, 5.5, 0, 2.75, 0), '#d5d8d5'], [box(.8, .06, .06, .3, 5.4, 0), '#d5d8d5'], [box(.22, .2, .45, .65, 5.25, .1), '#eceeed'], [cyl(.12, .16, 0, 5.6, 0), '#2b3033']]), pm); o.position.set(x, GY, z); }
    ISL.forEach(I => this.labels.push({ t: `浮島 ${I.n}`, p: new V3(I.x, 3, I.z), s: 1 })); this.labels.push({ t: 'PV Station', p: new V3(33, 8.5, 107), s: 1 }, { t: '浮式交流電纜', p: new V3(0, 1.5, 38) }, { t: '維修碼頭', p: new V3(DOCK.x, 3, DOCK.z) }, { t: '電網併接點', p: new V3(23, 14, 120), max: 150 });
    for (const k in station) this.labels.push({ t: station[k].name, p: new V3(station[k].x, 5.6, 107), max: 75 }); inverters.forEach(v => this.labels.push({ t: v.name, p: new V3(v.x, 3, v.z), max: 60 })); acbs.forEach(v => this.labels.push({ t: v.name, p: new V3(v.x, 3, v.z), max: 60 })); this.labels.push({ t: '錨定塊', p: new V3(lines[3].ax, -2.6, lines[3].az), x: 1, max: 300 }, { t: '錨定塊', p: new V3(lines.at(-1).ax, -2.6, lines.at(-1).az), x: 1, max: 300 }, { t: '人孔', p: new V3(0, 3.4, MANHOLE.z), max: 130 }, { t: '氣象站', p: new V3(-22, 9, POND.hz + 9), max: 130 });
  }
  fx() {
    const mk = (n, add) => { const g = new THREE.BufferGeometry(), P = new Float32Array(n * 3).fill(-999), K = new Float32Array(n * 4); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('k', new THREE.BufferAttribute(K, 4)); const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { h: { value: 600 } }, vertexShader: 'attribute vec4 k; varying vec4 v; uniform float h; void main(){ v=k; vec4 p=modelViewMatrix*vec4(position,1.); gl_PointSize=clamp(k.x*h/-p.z,0.,420.); gl_Position=projectionMatrix*p; }', fragmentShader: add ? 'varying vec4 v; void main(){ vec2 c=gl_PointCoord-.5; float d=1.-smoothstep(.0,.5,length(c*vec2(1.25,1.))); vec3 f=mix(vec3(1.,.16,.02),vec3(1.,.78,.32),d*v.z); gl_FragColor=vec4(f*d*v.y*1.5,d*v.y); }' : 'varying vec4 v; void main(){ vec2 c=gl_PointCoord-.5; float d=1.-smoothstep(.05,.5,length(c)); gl_FragColor=vec4(vec3(v.z),d*d*v.y); }' }); const o = new THREE.Points(g, m); o.frustumCulled = false; o.renderOrder = add ? 6 : 5; this.scene.add(o); return { o, P, K, n, L: Array.from({ length: n }, () => ({ a: 1, l: 1 })), i: 0 }; };
    this.pf = mk(1300, true); this.ps = mk(900, false);
    const n = 1400, rp = new Float32Array(n * 6); for (let i = 0; i < n; i++) { const x = (R() - .5), y = R(), z = (R() - .5); rp.set([x, y, z, x, y, z], i * 6); } const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3)); const id = new Float32Array(n * 2); for (let i = 0; i < n; i++) id[i * 2 + 1] = 1; rg.setAttribute('e', new THREE.BufferAttribute(id, 1));
    this.rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: U.t, a: { value: 0 }, wind: U.wind, c: { value: new V3() }, s: { value: 100 } }, vertexShader: 'attribute float e; uniform float t,s; uniform vec2 wind; uniform vec3 c; void main(){ vec3 v=vec3(wind.x*.55,-1.,wind.y*.55); vec3 p=position; p.y=fract(p.y-t*.9); p.xz=fract(p.xz+.5+v.xz*(1.-p.y))-.5; p*=vec3(s,s*.6,s); p+=c-vec3(0.,s*.12,0.); p-=v*e*s*.02; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }', fragmentShader: 'uniform float a; void main(){ gl_FragColor=vec4(.86,.9,.93,a); }' })); this.rain.frustumCulled = false; this.rain.visible = false; this.rain.renderOrder = 7; this.scene.add(this.rain);
    const mk2 = new THREE.MeshBasicMaterial({ color: 0xff4b14, transparent: true, opacity: .95, depthTest: false }); this.aim = new THREE.Group(); const r1 = new THREE.Mesh(new THREE.RingGeometry(.86, 1, 48).rotateX(-Math.PI / 2), mk2), r2 = new THREE.Mesh(new THREE.RingGeometry(.0, .12, 20).rotateX(-Math.PI / 2), mk2); this.aim.add(r1, r2); this.aim.visible = false; this.aim.renderOrder = 9; r1.renderOrder = r2.renderOrder = 9; this.scene.add(this.aim);
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xf2f6ff, transparent: true })); this.bolt.visible = false; this.bolt.frustumCulled = false; this.scene.add(this.bolt); this.obj = null;
  }
  // ---- 視角 ----
  view(k, now) {
    const a = this.cam.aspect || 1.5, f = a < 1 ? 1.86 / Math.max(a, .55) * .74 : a < 1.4 ? 1.34 : 1; const V = { all: [[104 * f, 84 * f, 196 * f], [2, 0, 12]], top: [[0, 330 * f, 1], [0, 0, 0]], near: [[-34, 12, 92], [-52, 0, 52]], inv: [[9, 7, 58], [-8.5, 1, 44]], sta: [[52, 17, 134], [33, 2, 106]], under: [[-22, 14, 104], [-34, -3, 72]] }[k]; this.fly = { p: new V3(...V[0]), t: new V3(...V[1]), p0: this.cam.position.clone(), t0: this.ctl.target.clone(), u: 0 }; if (now) { this.cam.position.copy(this.fly.p); this.ctl.target.copy(this.fly.t); this.fly = null; this.ctl.update(); }
  }
  size(w, h) { this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.pointScale(); }
  pointScale() { this.pf.o.material.uniforms.h.value = this.ps.o.material.uniforms.h.value = this.r.domElement.height * 1.4; }
  // ---- 點選 ----
  pick(px, py, sim) {
    const rc = this.rc || (this.rc = new THREE.Raycaster()); rc.setFromCamera(new THREE.Vector2(px, py), this.cam); const hit = rc.intersectObjects(this.picks, false)[0]; if (hit) { const s = hit.object.userData.sel; return { ...s, x: station[s.id].x, y: GY + 2, z: station[s.id].z }; }
    const O = rc.ray.origin, D = rc.ray.direction; for (const [arr, kind] of [[inverters, 'inverter'], [acbs, 'acb']]) for (let i = 0; i < arr.length; i++) { const p = this.tmp.set(arr[i].x, 1.1, arr[i].z), d = rc.ray.distanceToPoint(p), r = Math.max(1.0, O.distanceTo(p) * .0075); if (d < r) return { kind, id: i, name: arr[i].name, x: arr[i].x, y: 1, z: arr[i].z }; }
    const at = y => { const u = (y - O.y) / D.y; return u > 0 ? [O.x + D.x * u, O.z + D.z * u] : null; }; let p = at(.62); if (!p) return null;
    const near = sim.nearMods(p[0], p[1], 2.4).map(([d, m]) => [sim.rectD(m, p[0], p[1]), m]).sort((a, b) => a[0] - b[0])[0]; if (near && near[0] < 1.3) return { kind: 'module', id: near[1], name: modName(near[1]), x: p[0], y: .7, z: p[1] };
    p = at(0) || p; const dist = Math.hypot(O.x - p[0], O.y, O.z - p[1]), g = at(GY); const T = sim.nearTrunk(p[0], p[1]); if (T[1] < Math.max(.8, dist * .008) && pondOut(...p)[0] < 1) return { kind: 'trunk', id: T[0], at: T[2], name: trunks[T[0]].name, x: p[0], y: .2, z: p[1] };
    if (g && pondOut(g[0], g[1])[0] > 1.6) { if (Math.hypot(...g) > 420) return null; return { kind: 'bank', name: '堤岸', x: g[0], y: GY, z: g[1] }; }
    const L = sim.nearLine(p[0], p[1]); if (L[1] < Math.max(.7, dist * .005)) { const l = lines[L[0]]; return { kind: 'line', id: L[0], name: `浮島 ${ISL[l.isl].n} ${l.side}側繫纜`, x: p[0], y: 0, z: p[1] }; } return { kind: 'water', name: '開放水面', x: p[0], y: 0, z: p[1] };
  }
  mark(T) { this.aim.visible = !!T; if (T) { this.aim.position.set(T.x, (T.y || 0) + .15, T.z); this.aimT = 0; } }
  // ---- 事故演出 ----
  drop(P, T, hit) {
    if (this.obj) this.scene.remove(this.obj); const s = Math.cbrt(P.mass) * .13, k = P.shape, g = k === 'boat' ? this.boatGeo.clone() : k === 'barge' ? merge([[loft([[3, 7, -.3, .3], [3.4, 7.6, .8, .4]]), '#a4572e'], [box(1.6, 1.4, 1.6, 0, 1.5, 2), '#e9ece9']]) : k === 'log' ? merge([[new THREE.CylinderGeometry(.24, .32, 5, 9).rotateZ(Math.PI / 2), '#6b4d33'], [new THREE.CylinderGeometry(.06, .1, 1.1, 6).rotateX(.7).translate(1, .3, .4), '#6b4d33']]) : k === 'drone' ? merge([[box(.6, .2, .4), '#2b3033'], ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([a, b]) => [[box(.08, .05, .75).rotateY(a * b * .78).translate(a * .4, .03, b * .4), '#59636a'], [cyl(.34, .02, a * .62, .12, b * .62, 16), '#c9ced1']])]) : k === 'beam' ? merge([[box(4.6 * s / .9, .08, .4), '#b5492a'], [box(4.6 * s / .9, .4, .08), '#b5492a'], [box(4.6 * s / .9, .08, .4, 0, .24, 0), '#b5492a'], [box(4.6 * s / .9, .08, .4, 0, -.24, 0), '#b5492a']]) : merge([[box(1.5 * s, 1.1 * s, 1 * s), '#c9402a'], [box(1.55 * s, .12 * s, 1.05 * s, 0, .45 * s, 0), '#2b3033']]);
    const o = this.obj = this.add(g, this.vcMat); const y1 = T.kind === 'station' ? 5 : T.kind === 'bank' ? GY + .4 : T.kind === 'water' ? -1.2 : .85; if (P.mode === 'fall') this.objA = { f: u => { o.position.set(T.x, y1 + 46 * (1 - u * u), T.z); o.rotation.set((1 - u) * 2, .5, (1 - u) * 1.5); }, d: .85, t: 0 }; else { const h = hit, off = k === 'barge' ? 3.9 : k === 'boat' ? 2.4 : .4; this.objA = { f: u => { const d = 24 * (1 - u) + off; o.position.set(h.px + h.nx * d, k === 'log' ? 0 : .1, h.pz + h.nz * d); o.rotation.y = h.nx ? Math.PI / 2 : 0; if (k === 'log') o.rotation.y += Math.PI * 0; }, d: 2, t: 0 }; } this.objA.f(0); return this.objA.d;
  }
  strike(T) { const c = [], y0 = 150; let x = T.x + 24, z = T.z - 18; for (let i = 0; i <= 16; i++) { const u = i / 16; c.push(new V3(x + (T.x - x) * u + (i % 16 ? (R() - .5) * 9 : 0), y0 + ((T.y || 0) - y0) * u, z + (T.z - z) * u + (i % 16 ? (R() - .5) * 9 : 0))); } const cp = new THREE.CurvePath(); for (let i = 0; i < 16; i++) cp.add(new THREE.LineCurve3(c[i], c[i + 1])); this.bolt.geometry.dispose(); this.bolt.geometry = new THREE.TubeGeometry(cp, 64, .28, 5); this.boltT = .75; }
  emit(p, x, y, z, o) { if (this.particleScale < 1 && Math.random() >= this.particleScale) return; const i = p.i = (p.i + 1) % p.n; Object.assign(p.L[i], { x, y, z, a: 0 }, o); }
  parts(p, dt, wx, wz, fire) { const { P, K, L } = p; for (let i = 0; i < p.n; i++) { const q = L[i]; if (q.a >= q.l) { P[i * 3 + 1] = -999; K[i * 4 + 1] = 0; continue; } q.a += dt; const u = q.a / q.l; q.y += q.v * dt; const h = Math.min(1, u * 2 + .2); q.x += wx * h * dt; q.z += wz * h * dt; P[i * 3] = q.x; P[i * 3 + 1] = q.y; P[i * 3 + 2] = q.z; K[i * 4] = q.s * (fire ? 1 - u * .6 : 1 + u * 4.5); K[i * 4 + 1] = fire ? (1 - u) * .8 : Math.min(1, u * 6) * (1 - u) * q.o; K[i * 4 + 2] = fire ? 1 - u : q.g; } p.o.geometry.attributes.position.needsUpdate = p.o.geometry.attributes.k.needsUpdate = true; }
  // ---- 狀態同步 ----
  dirty() { this.need = 1; }
  sync(sim, t) {
    const D = this.blkData, a = U.amp.value, q = this.Q, qq = this.q2 || (this.q2 = new THREE.Quaternion()), ax = this.tmp, lv = sim.level; if (!this.jit) this.jit = blocks.map(() => [R() - .5, R() - .5, R() - .5]);
    for (let b = 0; b < BLOCKS; b++) {
      const x = sim.x[b], z = sim.z[b], f = sim.flip[b], s = sim.sink[b], k = sim.stack[b], j = this.jit[b], be = Math.min(1.7, sim.beach[b] * .55); let y = wave(x, z, t, a) * (be ? .3 : 1) + lv - s + k * .72 + be + sim.bob[b]; const gy = sim.bed ? -POND.depth + sim.bed[b] + .16 : -99; if (gy > y - k * .72) y = gy + k * .72;
      const sx = (wave(x + 3, z, t, a) - wave(x - 3, z, t, a)) / 6, sz = (wave(x, z + 1.5, t, a) - wave(x, z - 1.5, t, a)) / 3; const rough = Math.min(1, k * .5 + (f > 0 ? .4 : 0) + s * .8 + sim.crush[b] * .35);
      q.setFromEuler(this.eu || (this.eu = new THREE.Euler())); this.eu.set(sz + j[0] * rough * .55, sim.th[b], -sx + j[1] * rough * .28, 'YXZ'); q.setFromEuler(this.eu); if (f > 0) { const an = f * Math.PI * (.9 + j[2] * .16); const fx = sim.fw[b * 2], fz = sim.fw[b * 2 + 1]; qq.setFromAxisAngle(ax.set(fz, 0, -fx), an); q.premultiply(qq); y += Math.sin(Math.min(f, 1) * Math.PI) * (1.2 + 5 * Math.abs(fx)) + f * .55; }
      D.set([x, y, z, 1], b * 4); D.set([q.x, q.y, q.z, q.w], (BLOCKS + b) * 4);
    } this.blkTex.needsUpdate = true;
  }
  bpos(b, lx, ly, lz) { const D = this.blkData, i = b * 4, k = (BLOCKS + b) * 4; return new V3(lx, ly, lz).applyQuaternion(this.Q.set(D[k], D[k + 1], D[k + 2], D[k + 3])).add(new V3(D[i], D[i + 1], D[i + 2])); }
  states(sim) { // 損壞標示
    const e = sim.done && sim.elec ? sim.elec : sim.electrical(), A = this.mMod.st.array, F = this.mFlt.st.array, W = this.mWalk.st.array; for (let m = 0; m < MODS; m++) {
      const c = sim.mod[m], f = sim.fire[m], b = m / 12 | 0, u = blocks[b].unit, i = m * 4; const code = c === 2 || c === 5 ? 9 : f === 1 ? 3 : c, fl = c || f ? (sim.modC[m] || (sim.seedSet?.has(m) ? 1 : 2)) : e.off[u] ? 3 : 0;
      A[i] = !code && sim.soot[m] ? 7 : code; A[i + 1] = c === 3 ? .32 : sim.flt[m] ? .22 : 0; A[i + 2] = c === 3 ? (sim.frag[m] - .5) * .7 : c === 1 ? (sim.frag2[m] - .5) * (sim.crush[b] > .4 ? .5 : .12) : 0; A[i + 3] = fl;
      F[i] = f ? 3 : 0; F[i + 1] = f === 2 ? .34 : sim.flt[m] ? .2 : 0; F[i + 3] = f || sim.flt[m] ? (sim.fltC[m] || 2) : 0; W[i] = f === 2 ? 3 : 0; W[i + 1] = f === 2 ? .16 : 0;
    } this.mMod.st.needsUpdate = this.mFlt.st.needsUpdate = this.mWalk.st.needsUpdate = true; const I = this.mInv.st.array; sim.inv.forEach((c, i) => { I[i * 4] = c ? 3 : 0; I[i * 4 + 3] = c || 0; }); this.mInv.st.needsUpdate = true; const B = this.mAcb.st.array; sim.acb.forEach((c, i) => { B[i * 4] = c ? 3 : 0; B[i * 4 + 3] = c || 0; }); this.mAcb.st.needsUpdate = true;
    for (const k in this.stMesh) { const [f, d] = sim.st[k], m = this.stMesh[k].material, w = C(0xffffff); if (f) { w.lerp(C(0x3a3330), sim.stFire[k] ? .85 : f * .5); if (U.mark.value) w.lerp(C(d > 0 ? 0xe23a20 : 0xff9a2a), .55); } m.color.copy(w); }
  }
  lines_(sim) {
    const m = new THREE.Matrix4(), S = new V3(), q = new THREE.Quaternion(), e = new V3(), K = C(0), ok = C(0xc9b26a); lines.forEach((l, i) => { const s = sim.ln[i], a = new V3(l.ax, l.ay + .95, l.az), p = this.bpos(l.b, l.lx, .1, l.lz); if (!s.ok) { p.set(l.ax + (blocks[l.b].x + l.lx - l.ax) * .55, l.ay + .3, l.az + (blocks[l.b].z + l.lz - l.az) * .55); } e.subVectors(p, a); const L = e.length(); q.setFromUnitVectors(UP, e.normalize()); const w = U.xray.value > .3 ? 2 : 1.1; m.compose(a, q, S.set(w, L, w)); this.mLine.setMatrixAt(i, m); const u = sim.done && !sim.inc ? 0 : s.T / (s.cap * sim.lineK); if (!s.ok) K.set(s.c === 1 ? 0xd8201a : 0xff7a12); else if (u < .5) K.copy(ok).lerp(C(0xf0c419), u * 2); else K.set(0xf0c419).lerp(C(0xe2261a), Math.min(1, u * 2 - 1)); this.mLine.setColorAt(i, K); }); this.mLine.instanceMatrix.needsUpdate = this.mLine.instanceColor.needsUpdate = true;
  }
  cables_(sim) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new V3(1, 1, 1), X = new V3(1, 0, 0); trunks.forEach((T, i) => {
      const s = sim.trunk[i], C0 = this.cab[i], st = this.bpos(acbs[i].b, acbs[i].lx, .3, acbs[i].lz), key = [st.x.toFixed(1), st.z.toFixed(1), s.s, s.at, sim.level.toFixed(1), s.burn].join(); if (key === C0.key) return; C0.key = key; for (const k of ['a', 'b']) if (C0[k]) { this.scene.remove(C0[k]); C0[k].geometry.dispose(); }
      const y = sim.level + .12, pts = [st.clone().setY(st.y + .5), new V3(st.x + ISL[i].side * 1.4, y, st.z + .6)]; for (let j = 1; j < 5; j++) { const a = T.p[j - 1], b = T.p[j]; for (let u = j > 1 ? .5 : .7; u <= 1; u += .5) pts.push(new V3(a[0] + (b[0] - a[0]) * u + (j < 4 ? Math.sin(j * 7 + i * 2 + u * 9) * .7 : 0), y, a[1] + (b[1] - a[1]) * u)); } const cv = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', .4), tube = (u0, u1) => { const P = []; for (let k = 0; k <= 40; k++) P.push(cv.getPointAt(Math.min(1, u0 + (u1 - u0) * k / 40))); return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(P), 90, .1, 7), this.cMat); };
      const cut = s.s ? Math.min(.92, Math.max(.06, s.at)) : 0; if (cut) { C0.a = tube(0, cut - .02); C0.b = tube(cut + .02, 1); } else C0.a = tube(0, 1); C0.cut = cut ? cv.getPointAt(cut) : null; const n = this.nCF, K = C(0); for (let k = 0; k < n; k++) { const nk = Math.min(n - 1, Math.floor((T.len - 40) / 4.2)), u = .05 + .93 * Math.min(1, k / nk), p = cv.getPointAt(u), t = cv.getTangentAt(u); q.setFromUnitVectors(X, t); m.compose(p.setY(y - .04), q, one); this.mCF.setMatrixAt(i * n + k, m); if (k * 4.2 > T.len - 40) m.makeScale(0, 0, 0), this.mCF.setMatrixAt(i * n + k, m); const near = cut && Math.abs(u - cut) * T.len < (s.burn ? 11 : 6); K.set(near ? s.burn ? 0x1b1715 : s.c === 1 ? 0xff2a1a : 0xffc02a : 0xffffff); this.mCF.setColorAt(i * n + k, K); } this.mCF.instanceMatrix.needsUpdate = this.mCF.instanceColor.needsUpdate = true;
    });
  }
  loose_(sim) { const n = Math.min(sim.loose.length, this.lMax), m = new THREE.Matrix4(), S = new V3(1, 1, 1), e = new THREE.Euler(), q = new THREE.Quaternion(), p = new V3(); for (let i = 0; i < n; i++) { const l = sim.loose[sim.loose.length - n + i]; e.set(l.a, l.s * 3, l.a * .7); if (l.land === 2) e.set(.3 * Math.sin(l.a), l.s * 3, .4 * Math.cos(l.a)); m.compose(p.set(l.x, l.y + sim.level, l.z), q.setFromEuler(e), S); this.mLoose.setMatrixAt(i, m); } this.mLoose.count = n; this.mLoose.instanceMatrix.needsUpdate = true; }
  // ---- 每幀 ----
  frame(sim, dt, t, moving) {
    U.t.value = t; const k = 1 - Math.exp(-dt * 1.6); U.storm.value += (this.stormT - U.storm.value) * k; U.xray.value += ((this.xray ? 1 : 0) - U.xray.value) * Math.min(1, dt * 6); U.amp.value = .035 + U.storm.value * .32; U.level.value = sim.level; const S = U.storm.value; U.wind.value.set(sim.dir[0], sim.dir[1]);
    this.sun.intensity = 3.1 * (1 - S * .86); this.hemi.intensity = .3 + S * .7; this.scene.environmentIntensity = .62 - S * .22; const f = this.scene.fog; f.color.setRGB(.55 - S * .28, .67 - S * .36, .73 - S * .40); f.near = 320 - S * 120; f.far = 1700 - S * 850; this.rain.visible = this.rainOn && S > .25; if (this.rain.visible) { const u = this.rain.material.uniforms; u.a.value = Math.min(.42, S * .45); u.c.value.copy(this.cam.position).lerp(this.ctl.target, .35); u.s.value = Math.min(260, Math.max(40, this.cam.position.distanceTo(this.ctl.target) * 1.1)); }
    if (this.fly) { const F = this.fly; F.u = Math.min(1, F.u + dt / 1.1); const e = F.u * F.u * (3 - 2 * F.u); this.cam.position.lerpVectors(F.p0, F.p, e); this.ctl.target.lerpVectors(F.t0, F.t, e); if (F.u >= 1) this.fly = null; } const g = this.ctl.target; g.x = Math.max(-170, Math.min(170, g.x)); g.z = Math.max(-150, Math.min(170, g.z)); g.y = Math.max(-3, Math.min(12, g.y)); this.ctl.update(); if (this.cam.position.y < 2.4) this.cam.position.y = 2.4;
    this.sync(sim, t); this.fc = (this.fc || 0) + 1; if (this.need || moving && this.fc % 4 === 0) { this.states(sim); this.loose_(sim); this.r.shadowMap.needsUpdate = true; } this.lines_(sim); if (this.need || moving || this.fc % 10 === 0) this.cables_(sim); this.flood.visible = sim.level > GY + .32; this.wat.visible = !this.flood.visible; this.need = 0; this.boat.position.y = wave(this.boat.position.x, this.boat.position.z, t, U.amp.value) + sim.level; 
    // 火與煙
    const [wx, wz] = sim.dir, V = sim.phase === 'fire' ? sim.fV : 4, src = []; if (sim.phase === 'fire' && !sim.done) for (const m of sim.active) { const [lx, lz] = modLocal(m % 12); src.push([m / 12 | 0, lx, lz]); } let cx = 0, cz = 0, cn = 0; const em = Math.min(16, src.length * .7 + (src.length ? 1 : 0)); for (let i = 0; i < em; i++) { const q = src[Math.random() * src.length | 0], p = this.bpos(q[0], q[1] + (Math.random() - .5) * 1.8, .5, q[2] + (Math.random() - .5)); cx += p.x; cz += p.z; cn++; this.emit(this.pf, p.x, p.y, p.z, { l: .5 + Math.random() * .5, v: 2 + Math.random() * 2.5, s: 1.5 + Math.random() * 1.2 }); if (i % 2 === 0) this.emit(this.ps, p.x, p.y + 1.6, p.z, { l: 4 + Math.random() * 3, v: 2.1 + Math.random() * 1.4, s: 2.2, o: .62, g: .06 + Math.random() * .08 }); }
    const spot = (x, y, z, r, big) => { this.emit(this.pf, x + (Math.random() - .5) * r, y, z + (Math.random() - .5) * r, { l: .6 + Math.random() * .6, v: 2.5 + Math.random() * 3, s: big }); if (Math.random() < .35) this.emit(this.ps, x + (Math.random() - .5) * r, y + 2, z, { l: 5 + Math.random() * 3, v: 3, s: 2.6, o: .62, g: .06 }); cx += x; cz += z; cn++; }; if (this.fireHold > 0) { this.fireHold -= dt; for (const k in sim.stFire) { const s = station[k]; for (let i = 0; i < 2; i++) spot(s.x, GY + 2.4, s.z, 2.6, 2.6); } sim.trunk.forEach((T, i) => { if (T.burn && this.cab[i].cut) { const p = this.cab[i].cut; spot(p.x, .4, p.z + (Math.random() - .5) * 9, 1, 1.3); } }); }
    this.fl.intensity = cn ? 260 + Math.random() * 120 : 0; if (cn) this.fl.position.set(cx / cn, 4, cz / cn); this.parts(this.pf, dt, wx * V * .35, wz * V * .35, 1); this.parts(this.ps, dt, wx * (V * .8 + .6), wz * (V * .8 + .6), 0);
    if (this.aim.visible) { this.aimT += dt; const s = Math.max(1, this.cam.position.distanceTo(this.aim.position) * .02) * (1 + .5 * Math.exp(-this.aimT * 5) + .06 * Math.sin(t * 4)); this.aim.scale.setScalar(s); }
    if (this.objA) { const o = this.objA; o.t += dt; o.f(Math.min(1, o.t / o.d)); if (o.t >= o.d) this.objA = null; } if (this.boltT > 0) { this.boltT -= dt; const on = this.boltT > .6 || (this.boltT > .4 && this.boltT < .5) || (this.boltT > .2 && this.boltT < .26); this.bolt.visible = on; U.flash.value = on ? .9 : 0; } else { this.bolt.visible = false; U.flash.value = 0; }
    this.r.render(this.scene, this.cam);
  }
  clear() { if (this.obj) { this.scene.remove(this.obj); this.obj = null; } this.objA = null; this.fireHold = 0; for (const p of [this.pf, this.ps]) p.L.forEach(q => q.a = q.l + 1); this.dirty(); }
  shot(sim, t, w = 1200, h = 720) { const r = this.r, pr = r.getPixelRatio(), s = r.getSize(new THREE.Vector2()), a = this.cam.aspect, fov = this.cam.fov; r.setPixelRatio(1); this.size(w, h); if (a < 1) { this.cam.fov = 30; this.cam.updateProjectionMatrix(); } const am = this.aim.visible; this.need = 1; this.frame(sim, 0, t, false); const u = r.domElement.toDataURL('image/jpeg', .86); this.cam.fov = fov; this.aim.visible = am; r.setPixelRatio(pr); this.size(s.x, s.y); this.need = 1; this.frame(sim, 0, t, false); return u; }
  setMark(v) { U.mark.value = v ? 1 : 0; this.dirty(); }
}
