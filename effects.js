// 進階氣候與災害特效：飛沫、冰雹、熱煙羽流、火星、水花、碎片與雷擊補光，以及浮台的陣風擺盪。只負責畫面，不碰模擬狀態
// 粒子上限、發射位置與擺盪陣列都由案場設定算出，換案場時重建即可。畫質只縮放粒子上限與發射密度
import * as THREE from 'three';
import { GY, PER, PX, PZ, pondOut } from './plant.js';
import { siteOf } from './equipment.js';
import { evaluateWaveHeight } from './water.js';

const HX = 3 * PX + PER, HZ = PZ + PER; // 浮台剛體中心到外圍走道外緣的距離
const DECK = .8;                        // 模組表面高出水面的高度
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---- 由案場設定算出範圍、迎風邊緣與粒子上限 ----
export function effectsLayout(site) {
  const S = siteOf(site), isles = new Map(), edges = [];
  S.blocks.forEach((B, b) => {
    let q = isles.get(B.isl); if (!q) isles.set(B.isl, q = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
    q.x0 = Math.min(q.x0, B.x - HX); q.x1 = Math.max(q.x1, B.x + HX); q.z0 = Math.min(q.z0, B.z - HZ); q.z1 = Math.max(q.z1, B.z + HZ);
    if (B.bx === 0) edges.push({ b, nx: -1, nz: 0 }); if (B.bx === S.grid.bx - 1) edges.push({ b, nx: 1, nz: 0 });
    if (B.bz === 0) edges.push({ b, nx: 0, nz: -1 }); if (B.bz === S.grid.bz - 1) edges.push({ b, nx: 0, nz: 1 });
  });
  const islands = [...isles.values()], n = S.blocks.length, cap = (v, lo, hi) => Math.round(clamp(v, lo, hi));
  const bounds = islands.reduce((a, q) => ({ x0: Math.min(a.x0, q.x0), x1: Math.max(a.x1, q.x1), z0: Math.min(a.z0, q.z0), z1: Math.max(a.z1, q.z1) }), islands[0] || { x0: 0, x1: 0, z0: 0, z1: 0 });
  return { islands, bounds, edges, blocks: n, panels: n * S.perBlock, capacity: { water: cap(200 + edges.length * 6, 240, 1400), smoke: cap(120 + n, 130, 520), ember: cap(90 + n * .8, 100, 420), debris: cap(16 + n / 8, 16, 56) } };
}

// ---- 雷擊閃光 ----
// 三次放電的時間（秒）與強度。畫面上的閃電、補光、天空與音效使用同一組時間
export const FLASHES = Object.freeze([0, .25, .49]);
const FLASH_POWER = [1, .7, .45], FLASH_END = 1.4, FLASH_LIGHT = 950;
export function flashPulse(t) { if (!(t >= 0 && t < FLASH_END)) return 0; let v = 0; FLASHES.forEach((at, i) => { if (t >= at) v = Math.max(v, FLASH_POWER[i] * Math.exp((at - t) / .075)); }); return v; }

// ---- 陣風：隨時間脈動，並沿風向往下風側推進 ----
export const gustAt = (t, along = 0) => .6 * Math.sin(t * 1.9 - along * .05) + .4 * Math.sin(t * 4.3 + 1 - along * .08);

// ---- 粒子 ----
// look 為（尺寸, 不透明度, 邊緣柔化, 最小像素）
const VS = `attribute vec4 look; attribute vec3 tint; uniform float h; varying vec4 vTint; varying float vSoft;
void main(){ vTint=vec4(tint,look.y); vSoft=look.z; vec4 p=modelViewMatrix*vec4(position,1.); gl_PointSize=look.y>0.&&p.z<0.?clamp(look.x*h/-p.z,look.w,380.):0.; gl_Position=projectionMatrix*p; }`;
const FS = `varying vec4 vTint; varying float vSoft;
void main(){ float a=(1.-smoothstep(1.-vSoft,1.,length(gl_PointCoord-.5)*2.))*vTint.a; if(a<.004) discard; gl_FragColor=vec4(vTint.rgb,a); }`;
// 每顆粒子的預設值。drag 為跟上風速的快慢，fall 為重力，s0 到 s1 為尺寸變化，c0 到 c1 為顏色變化
const BASE = { kind: '', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fall: 0, drag: 0, swirl: 0, rate: 1, phase: 0, floor: -Infinity, s0: .3, s1: .3, a: .5, soft: .8, min: 0, bounce: 0, c0: [1, 1, 1], c1: null, life: 1 };

export class Pool {
  constructor(parent, n, material, order) {
    this.n = this.limit = n; this.next = 0; this.live = 0; this.items = Array.from({ length: n }, () => ({ ...BASE, age: 1 }));
    this.pos = new Float32Array(n * 3); this.look = new Float32Array(n * 4); this.tint = new Float32Array(n * 3); this.geometry = new THREE.BufferGeometry();
    this.attrs = [['position', this.pos, 3], ['look', this.look, 4], ['tint', this.tint, 3]].map(([k, a, s]) => { const b = new THREE.BufferAttribute(a, s); b.setUsage(THREE.DynamicDrawUsage); this.geometry.setAttribute(k, b); return b; });
    this.points = new THREE.Points(this.geometry, material); this.points.frustumCulled = false; this.points.visible = false; this.points.renderOrder = order; parent.add(this.points);
  }
  setScale(k) { this.limit = Math.max(1, Math.round(this.n * k)); this.next %= this.limit; }
  spawn(o) { const q = this.items[this.next]; this.next = (this.next + 1) % this.limit; Object.assign(q, BASE, o); q.age = 0; return q; }
  // wind 為粒子最終會跟上的水平速度。land 在粒子落到 floor 時呼叫，可以改寫粒子讓它反彈
  step(dt, wind, land) {
    let live = 0; const { pos, look, tint } = this;
    for (let i = 0; i < this.n; i++) {
      const q = this.items[i]; if (q.age >= q.life) { look[i * 4 + 1] = 0; continue; }
      q.age += dt; const k = Math.min(1, q.drag * dt), w = q.age * q.rate + q.phase; q.vx += (wind[0] - q.vx) * k; q.vz += (wind[1] - q.vz) * k; q.vy -= q.fall * dt + q.vy * k * .5;
      q.x += (q.vx + Math.sin(w) * q.swirl) * dt; q.y += q.vy * dt; q.z += (q.vz + Math.cos(w * 1.3) * q.swirl) * dt; if (q.vy < 0 && q.y <= q.floor) { q.y = q.floor; land(q); }
      if (q.age >= q.life) { look[i * 4 + 1] = 0; continue; }
      const u = q.age / q.life, c1 = q.c1 || q.c0; for (let j = 0; j < 3; j++) tint[i * 3 + j] = q.c0[j] + (c1[j] - q.c0[j]) * u;
      pos[i * 3] = q.x; pos[i * 3 + 1] = q.y; pos[i * 3 + 2] = q.z; look[i * 4] = q.s0 + (q.s1 - q.s0) * u; look[i * 4 + 1] = q.a * Math.min(1, u * 10) * Math.min(1, (1 - u) * 1.8); look[i * 4 + 2] = q.soft; look[i * 4 + 3] = q.min; live++;
    }
    if (live || this.live) for (const a of this.attrs) a.needsUpdate = true; this.live = live; this.points.visible = live > 0;
  }
  clear() { for (const q of this.items) q.age = q.life; this.look.fill(0); this.live = 0; this.points.visible = false; for (const a of this.attrs) a.needsUpdate = true; }
  dispose() { this.points.removeFromParent(); this.geometry.dispose(); this.items.length = 0; this.n = this.limit = this.live = 0; }
}

// 結構碎片：實例化的小板材，翻滾、反彈後縮小消失
const SHARDS = [0x1b2c48, 0x24385a, 0xc9ced1, 0xaeb6ba, 0xe3e5e0];
class Debris {
  constructor(parent, n) {
    this.n = this.limit = n; this.live = 0; this.items = Array.from({ length: n }, () => ({ age: 1, life: 0 })); this.geometry = new THREE.BoxGeometry(1, .08, .6); this.material = new THREE.MeshStandardMaterial({ roughness: .45, metalness: .25 });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, n); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); const c = new THREE.Color(); for (let i = 0; i < n; i++) this.mesh.setColorAt(i, c.setHex(SHARDS[i % SHARDS.length])); parent.add(this.mesh);
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.p = new THREE.Vector3(); this.s = new THREE.Vector3();
  }
  setScale(k) { this.limit = Math.max(1, Math.round(this.n * k)); }
  burst(x, y, z, power, rnd) {
    const n = Math.round(this.limit * (.4 + .6 * power)); for (let i = 0; i < n; i++) { const a = rnd() * Math.PI * 2, v = (1.5 + rnd() * 6) * (.5 + .5 * power); Object.assign(this.items[i], { x: x + Math.cos(a) * .4, y: y + .2, z: z + Math.sin(a) * .4, vx: Math.cos(a) * v, vy: (3.5 + rnd() * 7) * (.5 + .5 * power), vz: Math.sin(a) * v, rx: rnd() * 6, ry: rnd() * 6, wx: (rnd() - .5) * 16, wy: (rnd() - .5) * 12, size: .22 + rnd() * .5, age: 0, life: 2 + rnd() * 1.6 }); } return n;
  }
  // surface 回傳落點的高度與是否為硬面，落水時呼叫 splash
  step(dt, surface, splash) {
    let live = 0; for (let i = 0; i < this.n; i++) {
      const q = this.items[i]; let size = 0; if (q.age < q.life) {
        q.age += dt; q.vy -= 9.8 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.rx += q.wx * dt; q.ry += q.wy * dt;
        if (q.vy < 0) { const s = surface(q.x, q.z); if (q.y <= s.y) { if (s.solid) { q.y = s.y; q.vy *= -.32; for (const k of ['vx', 'vz', 'wx', 'wy']) q[k] *= .5; } else { splash(q.x, s.y, q.z); q.age = q.life; } } }
        if (q.age < q.life) { size = q.size * Math.min(1, (q.life - q.age) * 2.5); live++; }
      }
      if (size) this.m.compose(this.p.set(q.x, q.y, q.z), this.q.setFromEuler(this.e.set(q.rx, q.ry, 0)), this.s.setScalar(size)); else this.m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, this.m);
    }
    if (live || this.live) this.mesh.instanceMatrix.needsUpdate = true; this.live = live; this.mesh.visible = live > 0;
  }
  clear() { for (const q of this.items) q.age = q.life; this.live = 0; this.mesh.visible = false; }
  dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); this.geometry.dispose(); this.material.dispose(); this.items.length = 0; this.n = this.limit = this.live = 0; }
}

// ---- 一座案場的全部特效 ----
const WHITE = [.90, .94, .96], FOAM = [.80, .86, .88], ICE = [.93, .97, 1], DUST = [.46, .43, .38];
export class Effects {
  // U 是與 view.js 共用的 uniform（t、amp、level），水面高度與浮台使用同一個波浪函式
  constructor(parent, site, U, random = Math.random) {
    this.U = U; this.random = random; this.layout = effectsLayout(site); this.pondOut = siteOf(site).pondOut ?? pondOut; this.scale = 1; this.disposed = false; this.debt = {}; this.flashT = Infinity; this.ice = null; const { capacity } = this.layout;
    // 兩個材質共用同一個尺寸 uniform，飛沫、水花、冰雹與煙共用一般混合，火星使用疊加混合
    this.size = { value: 600 }; const make = blending => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending, uniforms: { h: this.size }, vertexShader: VS, fragmentShader: FS }); this.soft = make(THREE.NormalBlending); this.glow = make(THREE.AdditiveBlending);
    this.smoke = new Pool(parent, capacity.smoke, this.soft, 5); this.ember = new Pool(parent, capacity.ember, this.glow, 6); this.water = new Pool(parent, capacity.water, this.soft, 7); this.debris = new Debris(parent, capacity.debris);
    this.light = new THREE.PointLight(0xcfdcff, 0, 340, 1.3); parent.add(this.light); // 平時亮度為 0。固定留在場景裡，閃光時才不必重新編譯材質
    this.land = q => this.touch(q); this.surfaceAt = (x, z) => this.surface(x, z); this.plop = (x, y, z) => this.drops(x, y, z, 4, .5);
  }
  setQuality(scale) { this.scale = scale; for (const p of [this.smoke, this.ember, this.water, this.debris]) p.setScale(scale); }
  setPointScale(h) { this.size.value = h; }
  get stats() { return { ...this.layout.capacity, limits: { water: this.water.limit, smoke: this.smoke.limit, ember: this.ember.limit, debris: this.debris.limit }, live: { water: this.water.live, smoke: this.smoke.live, ember: this.ember.live, debris: this.debris.live }, scale: this.scale, flash: this.light.intensity, hail: this.hailLevel, islands: this.layout.islands.length, panels: this.layout.panels, disposed: this.disposed }; }
  // 依畫質與時間累計要發射的數量，與每秒幀數無關
  due(name, perSecond, dt) { const v = (this.debt[name] || 0) + perSecond * this.scale * dt, n = Math.floor(v); this.debt[name] = v - n; return n; }
  // 某個位置的表面：浮島、水面或堤岸
  surface(x, z) {
    const { t, amp, level } = this.U, sea = evaluateWaveHeight(x, z, t.value, amp.value) + level.value;
    for (const q of this.layout.islands) if (x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1) return { y: sea + DECK, solid: true };
    return this.pondOut(x, z)[0] > 1.5 && level.value < GY ? { y: GY, solid: true } : { y: sea, solid: false };
  }

  // ---- 觸發 ----
  strike(T) { this.flashT = 0; this.light.position.set(T.x + 5, (T.y || 0) + 36, T.z - 4); this.light.intensity = FLASH_LIGHT * flashPulse(0); }
  // 降雹：radius 為影響半徑（公尺），diameter 為直徑（mm）
  hail(T, radius = 70, diameter = 50, seconds = 5.5) { this.ice = { x: T.x, z: T.z, r: Math.min(radius, 80), v: clamp(23 * Math.sqrt(diameter / 25), 12, 46), size: clamp(diameter / 110, .2, .7), t: seconds, total: seconds }; }
  get hailLevel() { const i = this.ice; return i ? clamp(Math.min((i.total - i.t) / .5, i.t / 1.2), 0, 1) : 0; }
  // 墜落物或漂流物撞擊的瞬間。solid 為 false 時只有水花
  impact({ x, y, z, solid = true, power = 1 }) {
    const R = this.random, p = clamp(power, .35, 1), n = v => Math.max(1, Math.round(v * p * this.scale));
    if (!solid) {
      const sea = this.surface(x, z).y; this.drops(x, sea, z, n(150), 3.2 * p); // 皇冠狀水花、中央水柱與水霧
      for (let i = n(60); i-- > 0;) this.water.spawn({ kind: 'drop', x: x + (R() - .5) * .8, y: sea, z: z + (R() - .5) * .8, vx: (R() - .5) * 2, vy: (7 + R() * 9) * p, vz: (R() - .5) * 2, fall: 9.8, floor: sea, s0: .5, s1: .32, a: .85, soft: .55, min: 1.5, c0: WHITE, life: 3.6 });
      for (let i = n(26); i-- > 0;) this.mist(x, sea + .4, z, 3 * p, 2.4, 5 * p); return;
    }
    this.debris.burst(x, y, z, p, R);
    for (let i = n(60); i-- > 0;) { const a = R() * Math.PI * 2, v = 2 + R() * 7; this.water.spawn({ kind: 'chip', bounce: 1, x, y: y + .2, z, vx: Math.cos(a) * v * p, vy: 2 + R() * 6 * p, vz: Math.sin(a) * v * p, fall: 9.8, floor: y, s0: .22, s1: .14, a: .95, soft: .35, min: 1.4, c0: ICE, life: .8 + R() * .9 }); }
    for (let i = n(22); i-- > 0;) { const a = R() * Math.PI * 2; this.smoke.spawn({ x, y: y + .3, z, vx: Math.cos(a) * 3 * p, vy: .8 + R() * 1.6, vz: Math.sin(a) * 3 * p, drag: 1.2, s0: 1, s1: 4.5 * p, a: .3, soft: .95, c0: DUST, life: 1.2 + R() * 1.2 }); }
  }
  drops(x, y, z, n, v) { const R = this.random; for (let i = 0; i < n; i++) { const a = R() * Math.PI * 2, r = v * (.5 + R() * .7); this.water.spawn({ kind: 'drop', x: x + Math.cos(a) * .15 * v, y, z: z + Math.sin(a) * .15 * v, vx: Math.cos(a) * r, vy: 1 + v * (1 + R() * 1.6), vz: Math.sin(a) * r, fall: 9.8, floor: y, s0: .12 + v * .09, s1: .1 + v * .05, a: .8, soft: .55, min: 1.3, c0: WHITE, life: 2.6 }); } }
  mist(x, y, z, v, up, size) { const R = this.random; this.water.spawn({ x, y, z, vx: (R() - .5) * v, vy: up * (.4 + R()), vz: (R() - .5) * v, fall: 1.6, drag: 1.5, s0: size * .25, s1: size, a: .2, soft: 1, c0: FOAM, life: 1 + R() * 1.3 }); }
  // 粒子落到表面：冰雹在硬面反彈、在水面濺起水花，碎屑彈跳後消失
  touch(q) {
    const R = this.random; if (q.kind === 'ice') { Object.assign(q, { kind: 'chip', bounce: 1, vx: (R() - .5) * 5, vy: 2.4 + R() * 3.4, vz: (R() - .5) * 5, fall: 9.8, s1: q.s0 * .6, age: 0, life: .5 + R() * .5 }); return; }
    if (q.kind === 'chip' && q.bounce-- > 0) { q.vy *= -.4; q.vx *= .6; q.vz *= .6; return; }
    q.age = q.life; if (q.kind === 'iceWater') this.drops(q.x, q.floor, q.z, 3, .8);
  }

  // ---- 每幀 ----
  // storm 為風暴強度，dir 為風的去向，speed 為風速（m/s），hot 為燃燒點 [x, y, z, 規模]，place(b, x, y, z) 把浮台座標換成世界座標
  update(dt, { storm = 0, dir = [0, 1], speed = 4, gust = 0, hot = [], place = null } = {}) {
    if (this.disposed || !(dt > 0)) return; this.flashT += dt; this.light.intensity = FLASH_LIGHT * flashPulse(this.flashT);
    if (storm > .3) this.spray(dt, (storm - .3) / .7, dir, speed, gust, place); if (this.ice) this.pour(dt, dir, speed); if (hot.length) this.burn(dt, hot);
    const wind = [dir[0] * speed * .35, dir[1] * speed * .35]; this.water.step(dt, wind, this.land); this.smoke.step(dt, wind, this.land); this.ember.step(dt, wind, this.land); this.debris.step(dt, this.surfaceAt, this.plop);
  }
  // 飛沫：多數由浮島的迎風邊緣打起，其餘由浪尖吹散
  spray(dt, power, dir, speed, gust, place) {
    const R = this.random, { edges, bounds: B } = this.layout, push = .35 * speed; for (let i = this.due('spray', this.water.n * .42 * power * (1 + .5 * gust), dt); i-- > 0;) {
      let x, y, z; if (place && edges.length && R() < .7) {
        let e = edges[Math.floor(R() * edges.length)]; for (let k = 0; k < 4 && e.nx * dir[0] + e.nz * dir[1] >= 0; k++) e = edges[Math.floor(R() * edges.length)];
        const s = R() * 2 - 1; ({ x, y, z } = place(e.b, e.nx ? e.nx * HX : s * HX, .3, e.nz ? e.nz * HZ : s * HZ));
      } else { x = B.x0 - 12 + R() * (B.x1 - B.x0 + 24); z = B.z0 - 12 + R() * (B.z1 - B.z0 + 24); const s = this.surface(x, z); if (s.solid) continue; y = s.y + .1; }
      const veil = R() < .16, v = push * (.4 + R() * .7); // 少數為大片薄霧，其餘為水花
      this.water.spawn({ x, y, z, vx: dir[0] * v, vy: (veil ? .6 : 1.6) + R() * 3.4 * power, vz: dir[1] * v, fall: veil ? .7 : 4.6, drag: 1.8, swirl: .5, rate: 3, phase: R() * 6, s0: veil ? 1.6 : .35, s1: veil ? 7 : 2.1, a: veil ? .1 : .34, soft: veil ? 1 : .9, c0: veil ? FOAM : WHITE, life: (veil ? 1.4 : .7) + R() * .9 });
    }
  }
  pour(dt, dir, speed) {
    const I = this.ice, R = this.random; for (let i = this.due('hail', 190 * this.hailLevel + 12, dt); i-- > 0;) {
      const a = R() * Math.PI * 2, r = Math.sqrt(R()) * I.r, x = I.x + Math.cos(a) * r, z = I.z + Math.sin(a) * r, s = this.surface(x, z), h = 16 + R() * 14, lean = clamp(speed / 60, 0, .5), t = h / I.v; // 由落點往回推出起點，風越大越斜
      this.water.spawn({ kind: s.solid ? 'ice' : 'iceWater', x: x - dir[0] * lean * h, y: s.y + h, z: z - dir[1] * lean * h, vx: dir[0] * lean * h / t, vy: -I.v, vz: dir[1] * lean * h / t, floor: s.y, s0: I.size, s1: I.size, a: .95, soft: .3, min: 1.6, c0: ICE, life: t * 2 });
    }
    I.t -= dt; if (I.t <= 0) this.ice = null;
  }
  // 上升翻騰的熱煙羽流與隨風飄散的火星
  burn(dt, hot) {
    const R = this.random, at = () => hot[Math.floor(R() * hot.length)];
    for (let i = this.due('plume', Math.min(this.smoke.n / 6.5, 9 + hot.length * 4), dt); i-- > 0;) { const [x, y, z, s = 1] = at(); this.smoke.spawn({ x: x + (R() - .5) * s, y: y + 1.4, z: z + (R() - .5) * s, vy: 5 + R() * 3.4, drag: .32, swirl: 1.1, rate: 1.1 + R() * .7, phase: R() * 6, s0: 1.3 * s, s1: 8 + 3 * s, a: .36, soft: 1, c0: [.34, .20, .11], c1: [.07, .07, .075], life: 4.4 + R() * 3 }); }
    for (let i = this.due('ember', Math.min(this.ember.n / 2.6, 14 + hot.length * 9), dt); i-- > 0;) { const [x, y, z, s = 1] = at(); this.ember.spawn({ x: x + (R() - .5) * 1.6 * s, y: y + .5, z: z + (R() - .5) * 1.6 * s, vx: (R() - .5) * 2, vy: 4 + R() * 5.5, vz: (R() - .5) * 2, drag: .7, swirl: 2.4, rate: 4 + R() * 4, phase: R() * 6, s0: .2 + R() * .14, s1: .07, a: .95, soft: .7, min: 1.6, c0: [1, .74, .30], c1: [1, .20, .03], life: 1.3 + R() * 2.2 }); }
  }
  clear() { for (const p of [this.smoke, this.ember, this.water, this.debris]) p.clear(); this.debt = {}; this.ice = null; this.flashT = Infinity; this.light.intensity = 0; }
  dispose() {
    if (this.disposed) return; this.disposed = true; this.ice = null; this.light.intensity = 0; this.light.removeFromParent(); this.light.dispose(); for (const p of [this.smoke, this.ember, this.water, this.debris]) p.dispose(); this.soft.dispose(); this.glow.dispose();
  }
}

// ---- 浮台擺盪：陣風造成的俯仰、橫搖與起伏，以及斷纜浮島的慣性漂移。只加在畫面上，不改模擬位置 ----
export class Sway {
  constructor(site) {
    const S = siteOf(site), ids = [...new Set(S.blocks.map(B => B.isl))], n = S.blocks.length, F = k => new Float64Array(k);
    this.blocks = S.blocks; this.isle = S.blocks.map(B => ids.indexOf(B.isl)); this.lines = S.lines.map(l => ids.indexOf(l.isl)); this.total = F(ids.length); for (const i of this.lines) if (i >= 0) this.total[i]++;
    this.pitch = F(n); this.roll = F(n); this.heave = F(n); this.pv = F(n); this.rv = F(n); this.lastX = F(n); this.lastZ = F(n); this.loose = F(ids.length); this.drift = F(ids.length * 2); this.driftV = F(ids.length * 2);
  }
  update(dt, t, sim, storm) {
    if (!(dt > 0)) return; const h = Math.min(dt, .1), [wx, wz] = sim.dir, { loose, drift, driftV } = this; loose.fill(0);
    this.lines.forEach((i, k) => { if (i >= 0 && sim.ln[k] && !sim.ln[k].ok) loose[i] += 1 / this.total[i]; });
    for (let i = 0; i < loose.length; i++) { // 斷纜越多，偏移越大、回復越慢。整座浮島一起移動，浮台之間不會裂開
      loose[i] = Math.min(1, loose[i] * 3); const goal = loose[i] * storm * (.45 + .4 * gustAt(t)); for (const [j, w] of [[i * 2, wx], [i * 2 + 1, wz]]) { driftV[j] += (.8 * (goal * w - drift[j]) - .3 * driftV[j]) * h; drift[j] += driftV[j] * h; }
    }
    for (let b = 0; b < this.isle.length; b++) {
      const B = this.blocks[b], g = gustAt(t, B.x * wx + B.z * wz), L = loose[this.isle[b]], f = storm * (.4 + .6 * g) * (1 + .5 * L), c = 1.6 - L, dx = clamp(sim.vx[b] - this.lastX[b], -.5, .5), dz = clamp(sim.vz[b] - this.lastZ[b], -.5, .5); this.lastX[b] = sim.vx[b]; this.lastZ[b] = sim.vz[b];
      // 迎風側抬起、下風側下壓；速度改變時往反方向傾斜。斷纜後阻尼變小，擺盪持續更久
      this.pv[b] += (5.3 * (wz * f * .034 - this.pitch[b]) - c * this.pv[b]) * h - dz * .1; this.rv[b] += (5.3 * (-wx * f * .012 - this.roll[b]) - c * this.rv[b]) * h + dx * .035;
      this.pitch[b] = clamp(this.pitch[b] + this.pv[b] * h, -.12, .12); this.roll[b] = clamp(this.roll[b] + this.rv[b] * h, -.05, .05); this.heave[b] = storm * g * .05;
    }
  }
  reset() { for (const a of [this.pitch, this.roll, this.heave, this.pv, this.rv, this.lastX, this.lastZ, this.loose, this.drift, this.driftV]) a.fill(0); }
}
