// 3D 場景：依案場資料建模，依 sim.js 的狀態更新畫面。rebuildPlant() 可在不重新載入頁面的情況下換成另一座案場
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DEFAULT_PLANT, GY, POND, modLocal, rng } from './plant.js'; // GY 與 POND.depth 在任何規模都相同，其他尺寸一律取自 this.plant
import { Atmosphere, moodFor } from './atmosphere.js';
import { Effects, FLASHES, Sway, gustAt } from './effects.js';
import { Equipment, box, buoyHeight, cyl, floatsOn, loft, merge, sharedAssets, siteOf } from './equipment.js';
import { FOV, cameraLimits, cameraPresets, fieldRects, sceneLabels, shadowFit, shoreWorks, stationPads, treeSpots, worldScale } from './landscape.js';
import { Water, evaluateWaveHeight } from './water.js';

const V3 = THREE.Vector3, C = c => new THREE.Color(c), R = rng(77), UP = new V3(0, 1, 0);
const U = { t: { value: 0 }, storm: { value: 0 }, xray: { value: 0 }, amp: { value: .03 }, wind: { value: new THREE.Vector2(.6, .8) }, sun: { value: new V3() }, mark: { value: 1 }, blk: { value: null }, crack: { value: null }, level: { value: 0 }, flash: { value: 0 } };
// 浮台浮力與水面著色器共用 water.js 的 WAVE_LAYERS
export const wave = evaluateWaveHeight;

// 畫質三段：只調整解析度、陰影貼圖尺寸、火焰煙霧與 effects.js 特效的粒子數、水面細波（chop）、雲層細節（clouds）、水面雲影（refl），
// 以及設備表面的細微凹凸（detail）。設備的形狀、數量與顏色在各檔位相同。波浪、彈簧連動、火光 PointLight、46 m 墜落、颱風斜雨與真實陰影在任何檔位都不可關閉
// bias 與 normalBias 隨貼圖解析度放大，避免低解析度陰影出現條紋
export const QUALITY = {
  high: { dpr: 2, shadow: 2048, particles: 1, bias: -.0006, normalBias: .05, chop: 7, clouds: 5, refl: true, detail: true },
  balanced: { dpr: 1.5, shadow: 1024, particles: .75, bias: -.0008, normalBias: .12, chop: 5, clouds: 4, refl: true, detail: true },
  low: { dpr: 1, shadow: 512, particles: .4, bias: -.0012, normalBias: .25, chop: 4, clouds: 3, refl: false, detail: false },
};
const BIAS_ELEV = Math.tan(41.8 * Math.PI / 180); // 上面的 bias 以太陽仰角 41.8 度校準，仰角越低要等比放大

// ---- 地面與標示用的貼圖 ----
function canvas(w, h, f) { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); return c; }
function tex(c, rep, srgb = true) { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); } t.anisotropy = 8; return t; }
const speck = (base, cols, n, s) => canvas(256, 256, (g, w, h) => { g.fillStyle = base; g.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) { g.fillStyle = cols[R() * cols.length | 0]; g.globalAlpha = .25 + R() * .5; const r = s * (.4 + R()), x = R() * w, y = R() * h; for (const ox of [0, -w, w]) for (const oy of [0, -h, h]) { g.beginPath(); g.ellipse(x + ox, y + oy, r, r * (.6 + R() * .4), 0, 0, 7); g.fill(); } } });

export class View {
  // plant 為 buildPlant() 的結果，預設是標準案場。初次載入與換案場走同一條 rebuildPlant() 流程
  constructor(canvasEl, quality, plant = DEFAULT_PLANT) {
    const r = this.r = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = .92; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.Fog(0xc4d6df, 320, 1700); this.cam = new THREE.PerspectiveCamera(FOV, 1, 1, 4000);
    this.ctl = new OrbitControls(this.cam, canvasEl); Object.assign(this.ctl, { enableDamping: true, dampingFactor: .09, minDistance: 9, maxDistance: 620, maxPolarAngle: 1.52, zoomSpeed: 1.1, screenSpacePanning: false }); this.ctl.addEventListener('start', () => { this.fly = null; this.moved = 1; });
    this.assets = sharedAssets(U); U.crack.value = this.assets.crack(); this.stormT = 0; this.heat = 0; this.audio = null; this.picks = []; this.labels = []; this.Q = new THREE.Quaternion(); this.tmp = new V3();
    this.atmo = new Atmosphere(r, this.scene, U); this.light(); this.scenery(); this.sea = new Water(r, this.scene, U, this.atmo.uniforms, plant.POND); this.fx(); this.rebuildPlant(plant); this.setQuality(quality); this.lit(true);
    canvasEl.addEventListener('webglcontextrestored', () => { this.atmo.invalidate(); r.shadowMap.needsUpdate = true; });
  }
  // 即時切換畫質：不碰模擬狀態與鏡頭
  setQuality(tier) {
    const k = QUALITY[tier] ? tier : 'high', q = QUALITY[k], s = this.sun.shadow; this.quality = k; this.particleScale = q.particles; this.r.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, q.dpr)); this.pointScale(); this.atmo?.setQuality(q.clouds); this.sea?.setQuality(q.chop, q.refl); this.assets?.setDetail(q.detail); this.effects?.setQuality(q.particles);
    s.mapSize.set(q.shadow, q.shadow); s.bias = q.bias; s.normalBias = q.normalBias; if (s.map) { s.map.dispose(); s.map = null; } this.r.shadowMap.enabled = true; this.r.shadowMap.needsUpdate = true; this.dirty(); // 丟棄舊貼圖，下一幀以新尺寸重建
  }
  add(g, m, s = 1, to = this.scene) { const o = new THREE.Mesh(g, m); if (s) o.castShadow = o.receiveShadow = true; to.add(o); return o; }
  light() { // 顏色與強度由 lit() 依天候設定，陰影範圍由 fitShadow() 依案場與太陽方向計算
    const s = this.sun = new THREE.DirectionalLight(); s.castShadow = true; this.scene.add(s, s.target); this.hemi = new THREE.HemisphereLight(); this.amb = new THREE.AmbientLight(); this.scene.add(this.hemi, this.amb);
    this.fl = new THREE.PointLight(0xff7a1e, 0, 60, 1.6); this.scene.add(this.fl); this.shadowSun = new V3();
  }
  // 把目前天候套用到太陽、半球光、環境光、反射與霧。閃電只加在補光，不改變太陽方向
  lit(settled) {
    const s = this.atmo.s, f = U.flash.value, d = U.sun.value, L = this.sun, q = QUALITY[this.quality]; L.color.setRGB(...s.sun); L.intensity = s.sunI; const F = this.fitShadow(d); L.shadow.bias = q.bias * F.depth * F.texel * Math.max(1, BIAS_ELEV * Math.hypot(d.x, d.z) / d.y); L.shadow.normalBias = q.normalBias * F.texel;
    this.hemi.color.setRGB(...s.hemiSky); this.hemi.groundColor.setRGB(...s.hemiGround); this.hemi.intensity = s.hemiI + f * 1.6; this.amb.intensity = s.amb + f * .5; this.scene.environmentIntensity = s.envI + f * .4; for (const m of this.glass) m.envMapIntensity = s.envI * 1.4 + f * .5; this.atmo.fog(this.scene.fog);
    if (settled || this.shadowSun.dot(d) < .9999) { this.shadowSun.copy(d); this.r.shadowMap.needsUpdate = true; } // 太陽每移動約 0.8 度才重算一次陰影
  }
  // 陰影範圍剛好包住目前的案場，太陽或案場改變時才重算。bias 是深度比例，原本以 460 m 的深度範圍校準，depth 用來換算
  fitShadow(d) {
    if (this.shade && this.shadeSun.distanceToSquared(d) < 1e-12) return this.shade;
    const L = this.sun, c = L.shadow.camera, F = shadowFit(this.plant, [d.x, d.y, d.z]); (this.shadeSun ||= new V3()).copy(d); L.target.position.set(...F.center); L.position.copy(d).multiplyScalar(F.distance).add(L.target.position);
    c.left = c.bottom = -F.half; c.right = c.top = F.half; c.near = F.near; c.far = F.far; c.updateProjectionMatrix(); return this.shade = { ...F, depth: 460 / (F.far - F.near) };
  }
  outline(o) { const { hx, hz, r } = this.plant.POND, R2 = Math.max(.5, r + o), P = []; [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].forEach(([sx, sz, q]) => { for (let i = 0; i <= 14; i++) { const a = (q + i / 14) * Math.PI / 2; P.push([sx * (hx - r) + Math.cos(a) * R2, sz * (hz - r) + Math.sin(a) * R2]); } }); return P; }
  ring(o1, y1, o2, y2, mat, uv = .1) {
    const a = this.outline(o1), b = this.outline(o2), n = a.length, P = [], T = [], I = []; for (let i = 0; i <= n; i++) for (const [p, y] of [[a[i % n], y1], [b[i % n], y2]]) { P.push(p[0], y, p[1]); T.push(p[0] * uv, p[1] * uv); }
    for (let i = 0; i < n; i++) { const k = i * 2; I.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); g.computeVertexNormals(); if (g.attributes.normal.getY(0) < 0) { g.setIndex(I.reverse()); g.computeVertexNormals(); } const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.land.add(m); return m;
  }
  // 周邊共用的材質、貼圖與遠山。只建立一次，換案場時沿用
  scenery() {
    const L = (map, o = {}) => new THREE.MeshStandardMaterial({ map, roughness: 1, envMapIntensity: .5, ...o }), M = (color, o) => new THREE.MeshStandardMaterial({ color, roughness: .75, ...o });
    const grass = L(tex(speck('#68753f', ['#5f6d38', '#717d46', '#59663a', '#7d8050', '#64713c'], 5200, 2.2), 1)), rock = L(tex(speck('#5f625d', ['#8f918a', '#a5a69e', '#75776f', '#4b4e4a', '#b3b2a8'], 420, 13), 1)), asp = L(tex(speck('#77797a', ['#6d6f70', '#85878a', '#7d7f7f'], 900, 3), 1)), mud = L(tex(speck('#5f6149', ['#575a42', '#6d6d52', '#4e523d'], 500, 9), 1));
    const net = new THREE.MeshStandardMaterial({ color: 0x5b8a69, alphaMap: tex(canvas(64, 64, (g, w) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, w); g.strokeStyle = '#fff'; g.lineWidth = 5; for (const x of [0, 16, 32, 48, 64]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, w); g.stroke(); } g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0); g.stroke(); }), 0, false), transparent: true, alphaTest: .3, side: THREE.DoubleSide }); net.alphaMap.wrapS = net.alphaMap.wrapT = THREE.RepeatWrapping;
    const sign = new THREE.MeshStandardMaterial({ map: tex(canvas(1024, 256, (g, w, h) => { g.fillStyle = '#0f3f46'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 104px "Noto Sans TC",sans-serif'; g.fillText('PV STATION', w / 2, 118); g.font = '500 56px "Noto Sans TC",sans-serif'; g.fillText('水上型太陽光電案場', w / 2, 205); })), roughness: .7, side: THREE.DoubleSide });
    this.mats = { grass, rock, asp, mud, net, sign, water: M(0x5f8486, { roughness: .12, metalness: 0 }), dike: L(tex(speck('#8c8a66', ['#7b7a55', '#a09c78'], 600, 5), 3)), tree: M(0xffffff, { vertexColors: true, roughness: 1, flatShading: true, envMapIntensity: .5 }),
      paint: M(0xffffff, { vertexColors: true, roughness: .9 }), concrete: M(0xb5b3aa, { roughness: 1 }), cable: M(0x24282a, { roughness: .6 }), cover: M(0x4e5557, { roughness: .7, metalness: .4 }), slab: M(0xc3c2ba, { roughness: 1 }), duct: M(0x9aa4a7, { metalness: .4 }), tray: M(0x9b998f), post: M(0x4f7a5c), wire: new THREE.LineBasicMaterial({ color: 0x2b3033 }) };
    this.vcMat = this.mats.paint; this.cMat = M(0x15181a, { roughness: .6 });
    // 遠山
    const hp = [], N = 90; for (let i = 0; i < N; i++) { const a = i / N * 6.2832, b = (i + 1) / N * 6.2832, H = q => 24 + 66 * Math.max(0, Math.sin(q * 2.1 + 1)) * (.6 + .4 * Math.sin(q * 9)) + 14 * Math.sin(q * 23) ** 2, p = (q, h) => [Math.cos(q) * 1250, h, Math.sin(q) * 1250]; hp.push(...p(a, -4), ...p(b, -4), ...p(a, H(a)), ...p(b, -4), ...p(b, H(b)), ...p(a, H(a))); } const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); hg.computeVertexNormals();
    this.hills = new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ color: 0x7f97a0, side: THREE.DoubleSide })); this.hills.frustumCulled = false; this.scene.add(this.hills);
  }
  // ---- 換案場 ----
  // 釋放前一座案場的網格與幾何，再依新的案場建立設備、堤岸、周邊、標籤、鏡位與陰影範圍。貼圖、材質與設備幾何都沿用
  rebuildPlant(plant) {
    if (this.equipment) this.clear(); this.mark(null); this.fly = null; this.moved = 0; this.plant = plant; this.shade = null; this.stormT = 0; this.rainOn = false; U.level.value = 0;
    this.limits = cameraLimits(plant); this.reach = worldScale(plant); this.atmo.setReach(this.reach); this.hills.scale.setScalar(this.reach); this.sea.resize(plant.POND); this.equip(plant); this.surround();
    this.cam.far = this.limits.far; this.cam.updateProjectionMatrix(); this.ctl.minDistance = this.limits.minDistance; this.ctl.maxDistance = this.limits.maxDistance; this.view('all', 1); this.dirty();
  }
  // 堤岸、水底、田區、樹與岸上設施，全部放在 this.land，換案場時整組釋放
  surround() {
    this.unland(); this.land = new THREE.Group(); this.scene.add(this.land); const works = shoreWorks(this.plant); this.ground(); this.landing(works); this.shore(works);
    this.labels = sceneLabels(this.plant, works).map(l => ({ ...l, p: new V3(...l.p) }));
  }
  unland() { if (!this.land) return; this.land.traverse(o => { if (o.isInstancedMesh) o.dispose(); o.geometry?.dispose(); }); this.land.removeFromParent(); this.land = null; }
  ground() {
    const { grass, rock, asp, mud, water, dike, tree } = this.mats, { POND: { hx, hz, depth } } = this.plant, land = this.land;
    this.ring(-4.4, -4, .6, .55, rock, .16); this.ring(.6, .55, 2.4, GY, rock, .16); this.ring(2.35, GY, 3.6, GY, grass); this.ring(3.4, GY + .02, 8, GY + .02, asp, .12); this.ring(7.8, GY, 11, GY - .02, grass, .09); this.ring(11, GY - .02, 60, GY - .1, grass, .07); this.ring(60, GY - .1, 900 * this.reach, GY - .3, grass, .035);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(-Math.PI / 2), mud); f.position.y = -depth; f.receiveShadow = true; land.add(f);
    // 周邊魚塭與田區
    for (const [x, z, w, d] of fieldRects(this.plant)) { const a = new THREE.Mesh(new THREE.PlaneGeometry(w + 7, d + 7).rotateX(-Math.PI / 2), dike); a.position.set(x, GY + .03, z); const b = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), water); b.position.set(x, GY + .1, z); land.add(a, b); }
    // 樹
    const tg = merge([[cyl(.22, 2.6, 0, 1.3, 0, 6), '#6b5a45'], [new THREE.IcosahedronGeometry(1.9, 1).scale(1, 1.05, 1).translate(0, 3.9, 0), '#5a7440'], [new THREE.IcosahedronGeometry(1.3, 1).translate(.9, 5.1, .4), '#6d8749'], [new THREE.IcosahedronGeometry(1.3, 1).translate(-1, 3.4, -.6), '#4d6638']]);
    const spots = treeSpots(this.plant), T = new THREE.InstancedMesh(tg, tree, spots.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(); spots.forEach(([x, z, s, tall, turn], i) => T.setMatrixAt(i, m.compose(new V3(x, GY - .1, z), q.setFromAxisAngle(UP, turn), new V3(s, s * tall, s)))); T.castShadow = true; land.add(T);
  }
  // 建立設備。外觀、配置與容量都在 equipment.js，這裡只接上每幀要更新的網格。再次呼叫會先釋放前一座案場
  // 只更換設備與特效。整座案場連同周邊一起更換時使用 rebuildPlant()
  equip(plant) {
    const S = this.site = siteOf(plant), n = S.blocks.length; this.equipment?.dispose(); this.blkTex?.dispose(); for (const c of this.cab || []) for (const k of ['a', 'b']) if (c[k]) { this.scene.remove(c[k]); c[k].geometry.dispose(); }
    this.blkData = new Float32Array(n * 8); this.blkTex = new THREE.DataTexture(this.blkData, n, 2, THREE.RGBAFormat, THREE.FloatType); this.blkTex.needsUpdate = true; U.blk.value = this.blkTex; this.jit = null;
    const E = this.equipment = new Equipment(this.scene, this.assets, S), M = E.meshes; this.mMod = M.panels; this.mLoose = M.loosePanels; this.mFlt = M.pontoons; this.mWalk = M.walkways; this.mInv = M.inverters; this.mAcb = M.acbs; this.mLine = M.ropes; this.mBuoy = M.buoys; this.mCF = M.cableFloats;
    const many = E.stations.length > 1; this.picks = E.stations.flatMap((set, i) => Object.entries(set).map(([k, o]) => { const { name } = S.stations[i][k]; o.userData.sel = { kind: 'station', id: k, station: i, name: many ? `第 ${i + 1} 座電站 ${name}` : name }; return o; }));
    if (!this.glass) { this.glass = [this.mMod.material, this.mLoose.material]; this.atmo.receive(...this.glass); } this.cab = S.trunks.map(() => ({ a: null, b: null, key: '' })); this.dirty();
    this.effects?.dispose(); this.effects = new Effects(this.scene, S, U); this.effects.setQuality(this.particleScale ?? 1); this.sway = new Sway(S); this.place ||= (b, x, y, z) => this.bpos(b, x, y, z); if (this.pf) this.pointScale(); // 特效的上限與發射位置也依案場設定建立
  }
  get equipmentStats() { return this.equipment.stats; }
  landing({ pipes, manholes, lids }) { // 上岸護管、人孔、電纜溝
    const { cable, concrete, cover } = this.mats, put = (g, m) => this.add(g, m, 1, this.land); for (const p of pipes) put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.map(q => new V3(...q))), 24, .13, 8), cable);
    for (const { x, z } of manholes) { put(box(3, .5, 2.4, x, GY + .15, z), concrete); put(cyl(.45, .08, x, GY + .44, z, 20), cover); }
    const T = new THREE.InstancedMesh(box(.98, .12, .9), concrete, lids.length), m = new THREE.Matrix4(); lids.forEach(([x, z, turn], i) => T.setMatrixAt(i, m.makeRotationY(turn ? Math.PI / 2 : 0).setPosition(x, GY + .04, z))); this.land.add(T);
  }
  shore({ poles, taps, poleZ, mast: weather }) {
    const { slab, duct, tray, post, net, sign, paint: pm, wire } = this.mats, { PAD, POND, DOCK } = this.plant, land = this.land, G = GY + PAD.h, put = (g, m) => this.add(g, m, 1, land), pads = stationPads(this.plant);
    const fence = (x0, z0, x1, z1, h = 1.9) => { const L = Math.hypot(x1 - x0, z1 - z0), n = Math.round(L / 2.5), g = new THREE.PlaneGeometry(L, h); g.attributes.uv.array.forEach((v, i, a) => a[i] = i % 2 ? v * 2 : v * L * 1.2); const p = new THREE.Mesh(g, net); p.position.set((x0 + x1) / 2, GY + h / 2, (z0 + z1) / 2); p.rotation.y = -Math.atan2(z1 - z0, x1 - x0); land.add(p); const im = new THREE.InstancedMesh(box(.08, h + .1, .08, 0, h / 2, 0), post, n + 1), m = new THREE.Matrix4(); for (let i = 0; i <= n; i++) im.setMatrixAt(i, m.makeTranslation(x0 + (x1 - x0) * i / n, GY, z0 + (z1 - z0) * i / n)); land.add(im); };
    for (const { x: c, z } of pads) { // 每座電站一個獨立場區。變壓器、開關設備與機房本體在 equipment.js，這裡是基礎版、匯流排槽、低壓電纜橋架、圍籬與門牌
      put(box(PAD.hx * 2, PAD.h, PAD.hz * 2, c, GY + PAD.h / 2, z), slab); put(box(3.6, .22, .5, c + 1.2, G + 1.9, z), duct); put(box(4.2, .14, .5, c - 6, G + .06, z), tray); for (const x of [c + .6, c + 2.6]) put(box(.1, 1.9, .1, x, G + .95, z), duct);
      const fz0 = z - PAD.hz - 1.2, fz1 = z + PAD.hz + 1.2, fx0 = c - PAD.hx - 1.2, fx1 = c + PAD.hx + 1.2; fence(fx0, fz0, c - 7, fz0); fence(c - 2, fz0, fx1, fz0); fence(fx1, fz0, fx1, fz1); fence(fx1, fz1, fx0, fz1); fence(fx0, fz1, fx0, fz0);
      const sg = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.4), sign); sg.position.set(c - 11.5, GY + 1.3, fz0 - .1); sg.rotation.y = Math.PI; const s2 = sg.clone(); s2.rotation.set(0, 0, 0); s2.position.set(c, GY + 1.3, fz1 + .1); land.add(sg, s2);
    }
    // 併接電桿與線路。每座電站的高壓盤由正前方的電桿引下
    const pole = merge([[cyl(.2, 11, 0, 5.5, 0, 10, .13), '#b3b1a8'], [box(2.2, .12, .12, 0, 10.2, 0), '#8d979b'], [cyl(.06, .35, -.95, 10.45, 0), '#7a3b22'], [cyl(.06, .35, 0, 10.45, 0), '#7a3b22'], [cyl(.06, .35, .95, 10.45, 0), '#7a3b22']]); for (const x of poles) { const o = put(pole, pm); o.position.set(x, GY, poleZ); o.rotation.y = Math.PI / 2; } const wp = []; for (let i = 0; i < poles.length - 1; i++) for (const d of [-.95, 0, .95]) for (let k = 0; k < 10; k++) for (const u of [k / 10, (k + 1) / 10]) wp.push(poles[i] + (poles[i + 1] - poles[i]) * u, GY + 10.6 - 4 * u * (1 - u) * 1.1, poleZ + d); for (const x of taps) for (const d of [-.6, 0, .6]) wp.push(x, GY + 10.6, poleZ + d, x + d, GY + 2.7, PAD.z + 1); const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); land.add(new THREE.LineSegments(lg, wire));
    // 維修碼頭與工作船
    const dg = []; for (let i = 0; i < 6; i++) dg.push([loft([[1.9, 1.2, -.1, .1], [2, 1.3, .3, .1]]).translate(0, 0, 4.6 - i * 1.32), '#c3c8c5']); dg.push([box(1.6, .1, 5, 0, 1, 7.4).rotateX(0), '#a9a394'], ...[-.8, .8].flatMap(x => [[box(.06, .06, 5, x, 2, 7.4), '#e8b21a'], [box(.05, .05, 5, x, 1.55, 7.4), '#e8b21a'], ...[-2.4, -1.2, 0, 1.2, 2.4].map(q => [box(.06, 1, .06, x, 1.5, 7.4 + q), '#e8b21a'])])); const dock = put(merge(dg), pm); dock.position.set(DOCK.x, 0, DOCK.z - 2);
    this.boatGeo = merge([[loft([[1.2, 3.6, -.25, .3], [1.75, 4.6, .45, .5]]), '#f0f1ee'], [box(1.4, .06, 3.7, 0, .46, 0), '#7f9aa0'], [box(.7, .7, .6, 0, .8, .3), '#e9ece9'], [box(.4, .8, .35, 0, .7, 2.3), '#2b3033']]); const bt = this.boat = put(this.boatGeo, pm); bt.position.set(DOCK.x + 2.6, 0, DOCK.z - 1);
    // 氣象站、CCTV、消防砂箱
    const mast = put(merge([[cyl(.09, 6, 0, 3, 0), '#c7ccca'], [box(1.6, .06, .06, 0, 5.8, 0), '#c7ccca'], [cyl(.14, .1, .75, 5.95, 0), '#2b3033'], [box(.5, .25, .04, -.7, 5.98, 0), '#2b3033'], [box(.7, .5, .05, 0, 3.2, .15).rotateX(0), '#16253a'], [box(.45, .6, .3, 0, 1.6, .2), '#eceeed']]), pm); mast.position.set(weather.x, GY, weather.z); for (const [x, z] of [[POND.hx + 9, POND.hz + 4], [-POND.hx - 9, POND.hz + 4], [POND.hx + 9, -POND.hz - 4], [-POND.hx - 9, -POND.hz - 4], ...pads.map(p => [p.x - 19, POND.hz + 15])]) { const o = put(merge([[cyl(.09, 5.5, 0, 2.75, 0), '#d5d8d5'], [box(.8, .06, .06, .3, 5.4, 0), '#d5d8d5'], [box(.22, .2, .45, .65, 5.25, .1), '#eceeed'], [cyl(.12, .16, 0, 5.6, 0), '#2b3033']]), pm); o.position.set(x, GY, z); }
  }
  fx() {
    const mk = (n, add) => { const g = new THREE.BufferGeometry(), P = new Float32Array(n * 3).fill(-999), K = new Float32Array(n * 4); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('k', new THREE.BufferAttribute(K, 4)); const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { h: { value: 600 } }, vertexShader: 'attribute vec4 k; varying vec4 v; uniform float h; void main(){ v=k; vec4 p=modelViewMatrix*vec4(position,1.); gl_PointSize=clamp(k.x*h/-p.z,0.,420.); gl_Position=projectionMatrix*p; }', fragmentShader: add ? 'varying vec4 v; void main(){ vec2 c=gl_PointCoord-.5; float d=1.-smoothstep(.0,.5,length(c*vec2(1.25,1.))); vec3 f=mix(vec3(1.,.16,.02),vec3(1.,.78,.32),d*v.z); gl_FragColor=vec4(f*d*v.y*1.5,d*v.y); }' : 'varying vec4 v; void main(){ vec2 c=gl_PointCoord-.5; float d=1.-smoothstep(.05,.5,length(c)); gl_FragColor=vec4(vec3(v.z),d*d*v.y); }' }); const o = new THREE.Points(g, m); o.frustumCulled = false; o.renderOrder = add ? 6 : 5; this.scene.add(o); return { o, P, K, n, L: Array.from({ length: n }, () => ({ a: 1, l: 1 })), i: 0 }; };
    this.pf = mk(1300, true); this.ps = mk(900, false);
    const n = 1400, rp = new Float32Array(n * 6); for (let i = 0; i < n; i++) { const x = (R() - .5), y = R(), z = (R() - .5); rp.set([x, y, z, x, y, z], i * 6); } const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3)); const id = new Float32Array(n * 2); for (let i = 0; i < n; i++) id[i * 2 + 1] = 1; rg.setAttribute('e', new THREE.BufferAttribute(id, 1));
    this.rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: U.t, a: { value: 0 }, wind: U.wind, lean: { value: .55 }, c: { value: new V3() }, s: { value: 100 } }, vertexShader: 'attribute float e; uniform float t,s,lean; uniform vec2 wind; uniform vec3 c; void main(){ vec3 v=vec3(wind.x*lean,-1.,wind.y*lean); vec3 p=position; p.y=fract(p.y-t*.9); p.xz=fract(p.xz+.5+v.xz*.6*(1.-p.y))-.5; p*=vec3(s,s*.6,s); p+=c-vec3(0.,s*.12,0.); p-=v*e*s*.02; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }', fragmentShader: 'uniform float a; void main(){ gl_FragColor=vec4(.86,.9,.93,a); }' })); this.rain.frustumCulled = false; this.rain.visible = false; this.rain.renderOrder = 7; this.scene.add(this.rain);
    const mk2 = new THREE.MeshBasicMaterial({ color: 0xff4b14, transparent: true, opacity: .95, depthTest: false }); this.aim = new THREE.Group(); const r1 = new THREE.Mesh(new THREE.RingGeometry(.86, 1, 48).rotateX(-Math.PI / 2), mk2), r2 = new THREE.Mesh(new THREE.RingGeometry(.0, .12, 20).rotateX(-Math.PI / 2), mk2); this.aim.add(r1, r2); this.aim.visible = false; this.aim.renderOrder = 9; r1.renderOrder = r2.renderOrder = 9; this.scene.add(this.aim);
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xf2f6ff, transparent: true })); this.bolt.visible = false; this.bolt.frustumCulled = false; this.scene.add(this.bolt); this.obj = null;
  }
  // ---- 視角 ----
  // 鏡位由 landscape.js 依案場範圍與畫面比例計算
  view(k, now) {
    const V = cameraPresets(this.plant, this.cam.aspect || 1.5)[k]; this.fly = { p: new V3(...V[0]), t: new V3(...V[1]), p0: this.cam.position.clone(), t0: this.ctl.target.clone(), u: 0 }; if (now) { this.cam.position.copy(this.fly.p); this.ctl.target.copy(this.fly.t); this.fly = null; this.ctl.update(); }
  }
  size(w, h) { this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.pointScale(); }
  pointScale() { const h = this.pf.o.material.uniforms.h.value = this.ps.o.material.uniforms.h.value = this.r.domElement.height * 1.4; this.effects?.setPointScale(h); }
  // ---- 點選 ----
  pick(px, py, sim) {
    const { ISL, inverters, acbs, lines, trunks, stations, pondOut, modName } = this.plant, rc = this.rc || (this.rc = new THREE.Raycaster()); rc.setFromCamera(new THREE.Vector2(px, py), this.cam); const hit = rc.intersectObjects(this.picks, false)[0]; if (hit) { const s = hit.object.userData.sel, { x, z } = stations[s.station][s.id]; return { ...s, x, y: GY + 2, z }; }
    // 點選範圍隨距離放大，範圍重疊時取最靠近游標的一台
    const O = rc.ray.origin, D = rc.ray.direction; let best = null, least = 1; for (const [arr, kind] of [[inverters, 'inverter'], [acbs, 'acb']]) arr.forEach((v, id) => { const p = this.tmp.set(v.x, 1.1, v.z), d = rc.ray.distanceToPoint(p) / Math.max(1.0, O.distanceTo(p) * .0075); if (d < least) { least = d; best = { kind, id, name: v.name, x: v.x, y: 1, z: v.z }; } }); if (best) return best;
    const at = y => { const u = (y - O.y) / D.y; return u > 0 ? [O.x + D.x * u, O.z + D.z * u] : null; }; let p = at(.62); if (!p) return null;
    const near = sim.nearMods(p[0], p[1], 2.4).map(([d, m]) => [sim.rectD(m, p[0], p[1]), m]).sort((a, b) => a[0] - b[0])[0]; if (near && near[0] < 1.3) return { kind: 'module', id: near[1], name: modName(near[1]), x: p[0], y: .7, z: p[1] };
    p = at(0) || p; const dist = Math.hypot(O.x - p[0], O.y, O.z - p[1]), g = at(GY); const T = sim.nearTrunk(p[0], p[1]); if (T[1] < Math.max(.8, dist * .008) && pondOut(...p)[0] < 1) return { kind: 'trunk', id: T[0], at: T[2], name: trunks[T[0]].name, x: p[0], y: .2, z: p[1] };
    if (g && pondOut(g[0], g[1])[0] > 1.6) { if (Math.hypot(...g) > this.limits.pick) return null; return { kind: 'bank', name: '堤岸', x: g[0], y: GY, z: g[1] }; }
    const L = sim.nearLine(p[0], p[1]); if (L[1] < Math.max(.7, dist * .005)) { const l = lines[L[0]]; return { kind: 'line', id: L[0], name: `浮島 ${ISL[l.isl].n} ${l.side}側繫纜`, x: p[0], y: 0, z: p[1] }; } return { kind: 'water', name: '開放水面', x: p[0], y: 0, z: p[1] };
  }
  mark(T) { this.aim.visible = !!T; if (T) { this.aim.position.set(T.x, (T.y || 0) + .15, T.z); this.aimT = 0; } }
  // ---- 事故演出 ----
  weather(inc, p) { this.atmo.set(...moodFor(inc, p, this.stormT)); }
  drop(P, T, hit) {
    if (this.obj) { this.scene.remove(this.obj); this.obj.geometry.dispose(); } const s = Math.cbrt(P.mass) * .13, k = P.shape, g = k === 'boat' ? this.boatGeo.clone() : k === 'barge' ? merge([[loft([[3, 7, -.3, .3], [3.4, 7.6, .8, .4]]), '#a4572e'], [box(1.6, 1.4, 1.6, 0, 1.5, 2), '#e9ece9']]) : k === 'log' ? merge([[new THREE.CylinderGeometry(.24, .32, 5, 9).rotateZ(Math.PI / 2), '#6b4d33'], [new THREE.CylinderGeometry(.06, .1, 1.1, 6).rotateX(.7).translate(1, .3, .4), '#6b4d33']]) : k === 'drone' ? merge([[box(.6, .2, .4), '#2b3033'], ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([a, b]) => [[box(.08, .05, .75).rotateY(a * b * .78).translate(a * .4, .03, b * .4), '#59636a'], [cyl(.34, .02, a * .62, .12, b * .62, 16), '#c9ced1']])]) : k === 'beam' ? merge([[box(4.6 * s / .9, .08, .4), '#b5492a'], [box(4.6 * s / .9, .4, .08), '#b5492a'], [box(4.6 * s / .9, .08, .4, 0, .24, 0), '#b5492a'], [box(4.6 * s / .9, .08, .4, 0, -.24, 0), '#b5492a']]) : merge([[box(1.5 * s, 1.1 * s, 1 * s), '#c9402a'], [box(1.55 * s, .12 * s, 1.05 * s, 0, .45 * s, 0), '#2b3033']]);
    const o = this.obj = this.add(g, this.vcMat); const y1 = T.kind === 'station' ? 5 : T.kind === 'bank' ? GY + .4 : T.kind === 'water' ? -1.2 : .85; if (P.mode === 'fall') this.objA = { f: u => { o.position.set(T.x, y1 + 46 * (1 - u * u), T.z); o.rotation.set((1 - u) * 2, .5, (1 - u) * 1.5); }, d: .85, t: 0, land: () => this.crash(T.x, y1, T.z, T.kind !== 'water', P.mass) }; else { const h = hit, off = k === 'barge' ? 3.9 : k === 'boat' ? 2.4 : .4; this.objA = { f: u => { const d = 24 * (1 - u) + off; o.position.set(h.px + h.nx * d, k === 'log' ? 0 : .1, h.pz + h.nz * d); o.rotation.y = h.nx ? Math.PI / 2 : 0; if (k === 'log') o.rotation.y += Math.PI * 0; }, d: 2, t: 0, land: () => { this.crash(h.px, .5, h.pz, true, P.mass * .1); this.effects?.drops(h.px + h.nx, U.level.value, h.pz + h.nz, 40, 2); } }; } this.objA.f(0); return this.objA.d;
  }
  // 撞擊的瞬間：水花或碎片，加上對應的音效。質量以立方根換算成 0 到 1 的規模
  crash(x, y, z, solid, mass) { const power = Math.min(1, Math.cbrt(mass) / 14.4); this.effects?.impact({ x, y, z, solid, power }); this.audio?.impact({ solid, power }); }
  hail(T, p) { this.effects.hail(T, p.rad, p.dia); }
  strike(T) { const c = [], y0 = 150; let x = T.x + 24, z = T.z - 18; for (let i = 0; i <= 16; i++) { const u = i / 16; c.push(new V3(x + (T.x - x) * u + (i % 16 ? (R() - .5) * 9 : 0), y0 + ((T.y || 0) - y0) * u, z + (T.z - z) * u + (i % 16 ? (R() - .5) * 9 : 0))); } const cp = new THREE.CurvePath(); for (let i = 0; i < 16; i++) cp.add(new THREE.LineCurve3(c[i], c[i + 1])); this.bolt.geometry.dispose(); this.bolt.geometry = new THREE.TubeGeometry(cp, 64, .28, 5); this.boltT = .75; this.effects?.strike(T); this.atmo?.pulse(1); this.audio?.strike(FLASHES); }
  emit(p, x, y, z, o) { if (this.particleScale < 1 && Math.random() >= this.particleScale) return; const i = p.i = (p.i + 1) % p.n; Object.assign(p.L[i], { x, y, z, a: 0 }, o); }
  parts(p, dt, wx, wz, fire) { const { P, K, L } = p; for (let i = 0; i < p.n; i++) { const q = L[i]; if (q.a >= q.l) { P[i * 3 + 1] = -999; K[i * 4 + 1] = 0; continue; } q.a += dt; const u = q.a / q.l; q.y += q.v * dt; const h = Math.min(1, u * 2 + .2); q.x += wx * h * dt; q.z += wz * h * dt; P[i * 3] = q.x; P[i * 3 + 1] = q.y; P[i * 3 + 2] = q.z; K[i * 4] = q.s * (fire ? 1 - u * .6 : 1 + u * 4.5); K[i * 4 + 1] = fire ? (1 - u) * .8 : Math.min(1, u * 6) * (1 - u) * q.o; K[i * 4 + 2] = fire ? 1 - u : q.g; } p.o.geometry.attributes.position.needsUpdate = p.o.geometry.attributes.k.needsUpdate = true; }
  // ---- 狀態同步 ----
  dirty() { this.need = 1; }
  sync(sim, t) {
    const D = this.blkData, n = D.length / 8, a = U.amp.value, W = this.sway, q = this.Q, qq = this.q2 || (this.q2 = new THREE.Quaternion()), ax = this.tmp, lv = sim.level; if (!this.jit) this.jit = Array.from({ length: n }, () => [R() - .5, R() - .5, R() - .5]);
    for (let b = 0; b < n; b++) {
      const w = W ? W.isle[b] * 2 : 0, x = sim.x[b] + (W ? W.drift[w] : 0), z = sim.z[b] + (W ? W.drift[w + 1] : 0), f = sim.flip[b], s = sim.sink[b], k = sim.stack[b], j = this.jit[b], be = Math.min(1.7, sim.beach[b] * .55), sea = wave(x, z, t, a); let y = sea * (be ? .3 : 1) + lv - s + k * .72 + be + sim.bob[b]; const gy = sim.bed ? -POND.depth + sim.bed[b] + .16 : -99; if (gy > y - k * .72) y = gy + k * .72;
      const sx = (wave(x + 3, z, t, a) - wave(x - 3, z, t, a)) / 6, sz = (wave(x, z + 1.5, t, a) - wave(x, z - 1.5, t, a)) / 3; const rough = Math.min(1, k * .5 + (f > 0 ? .4 : 0) + s * .8 + sim.crush[b] * .35);
      const free = W && !sim.bed ? Math.max(0, 1 - f * 2 - k - be - s) : 0; if (free) y += W.heave[b] * free; // 陣風擺盪只加在仍漂浮的浮台，翻覆、堆疊、擱淺與下沉的不套用
      q.setFromEuler(this.eu || (this.eu = new THREE.Euler())); this.eu.set(sz + j[0] * rough * .55 + (free && W.pitch[b] * free), sim.th[b], -sx + j[1] * rough * .28 + (free && W.roll[b] * free), 'YXZ'); q.setFromEuler(this.eu); if (f > 0) { const an = f * Math.PI * (.9 + j[2] * .16); const fx = sim.fw[b * 2], fz = sim.fw[b * 2 + 1]; qq.setFromAxisAngle(ax.set(fz, 0, -fx), an); q.premultiply(qq); y += Math.sin(Math.min(f, 1) * Math.PI) * (1.2 + 5 * Math.abs(fx)) + f * .55; }
      D.set([x, y, z, sea + lv], b * 4); D.set([q.x, q.y, q.z, q.w], (n + b) * 4); // 第四個分量是水面高度，著色器用來判斷浮筒的乾濕
    } this.blkTex.needsUpdate = true;
  }
  bpos(b, lx, ly, lz) { const D = this.blkData, i = b * 4, k = D.length / 2 + i; return new V3(lx, ly, lz).applyQuaternion(this.Q.set(D[k], D[k + 1], D[k + 2], D[k + 3])).add(new V3(D[i], D[i + 1], D[i + 2])); }
  states(sim) { // 損壞標示
    const e = sim.done && sim.elec ? sim.elec : sim.electrical(), A = this.mMod.st.array, F = this.mFlt.st.array, W = this.mWalk.st.array, unit = this.plant.moduleUnit; for (let m = 0; m < sim.mod.length; m++) { // 前面的走道與模組編號相同，見 equipment.js 的 LAYOUT.walkways
      const c = sim.mod[m], f = sim.fire[m], b = m / 12 | 0, u = unit[m], i = m * 4; const code = c === 2 || c === 5 ? 9 : f === 1 ? 3 : c, fl = c || f ? (sim.modC[m] || (sim.seedSet?.has(m) ? 1 : 2)) : e.off[u] ? 3 : 0;
      A[i] = !code && sim.soot[m] ? 7 : code; A[i + 1] = c === 3 ? .32 : sim.flt[m] ? .22 : 0; A[i + 2] = c === 3 ? (sim.frag[m] - .5) * .7 : c === 1 ? (sim.frag2[m] - .5) * (sim.crush[b] > .4 ? .5 : .12) : 0; A[i + 3] = fl;
      F[i] = f ? 3 : 0; F[i + 1] = f === 2 ? .34 : sim.flt[m] ? .2 : 0; F[i + 3] = f || sim.flt[m] ? (sim.fltC[m] || 2) : 0; W[i] = f === 2 ? 3 : 0; W[i + 1] = f === 2 ? .16 : 0;
    } this.mMod.st.needsUpdate = this.mFlt.st.needsUpdate = this.mWalk.st.needsUpdate = true; const I = this.mInv.st.array; sim.inv.forEach((c, i) => { I[i * 4] = c ? 3 : 0; I[i * 4 + 3] = c || 0; }); this.mInv.st.needsUpdate = true; const B = this.mAcb.st.array; sim.acb.forEach((c, i) => { B[i * 4] = c ? 3 : 0; B[i * 4 + 3] = c || 0; }); this.mAcb.st.needsUpdate = true;
    this.equipment.stations.forEach((set, i) => { for (const k in set) { const [f, d] = sim.stationStates[i][k], w = C(0xffffff); if (f) { w.lerp(C(0x3a3330), i === sim.stationId && sim.stFire[k] ? .85 : f * .5); if (U.mark.value) w.lerp(C(d > 0 ? 0xe23a20 : 0xff9a2a), .55); } set[k].material.color.copy(w); } }); // 起火只會發生在事故所在的那一座電站
  }
  lines_(sim, t) {
    const { blocks, lines } = this.plant, B = this.mBuoy, white = C(0xffffff), m = new THREE.Matrix4(), S = new V3(), q = new THREE.Quaternion(), e = new V3(), K = C(0), ok = C(0xc9b26a); lines.forEach((l, i) => { const s = sim.ln[i], a = new V3(l.ax, l.ay + .95, l.az), p = this.bpos(l.b, l.lx, .1, l.lz); if (!s.ok) { p.set(l.ax + (blocks[l.b].x + l.lx - l.ax) * .55, l.ay + .3, l.az + (blocks[l.b].z + l.lz - l.az) * .55); } e.subVectors(p, a); const L = e.length(); q.setFromUnitVectors(UP, e.normalize()); const w = U.xray.value > .3 ? 2 : 1.1; m.compose(a, q, S.set(w, L, w)); this.mLine.setMatrixAt(i, m); const u = sim.done && !sim.inc ? 0 : s.T / (s.cap * sim.lineK); if (!s.ok) K.set(s.c === 1 ? 0xd8201a : 0xff7a12); else if (u < .5) K.copy(ok).lerp(C(0xf0c419), u * 2); else K.set(0xf0c419).lerp(C(0xe2261a), Math.min(1, u * 2 - 1)); this.mLine.setColorAt(i, K);
      B.setMatrixAt(i, m.makeTranslation(l.ax, buoyHeight(wave(l.ax, l.az, t, U.amp.value) + sim.level, l), l.az)); B.setColorAt(i, s.ok ? white : K); }); // 錨定浮標貼著同一個水面，繫纜斷裂時與纜繩同色
    for (const o of [this.mLine, B]) if (o.instanceColor) o.instanceMatrix.needsUpdate = o.instanceColor.needsUpdate = true;
  }
  cables_(sim) {
    const { ISL, acbs, trunks } = this.plant, m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new V3(1, 1, 1), X = new V3(1, 0, 0); trunks.forEach((T, i) => {
      const s = sim.trunk[i], C0 = this.cab[i], st = this.bpos(acbs[i].b, acbs[i].lx, .3, acbs[i].lz), key = [st.x.toFixed(1), st.z.toFixed(1), s.s, s.at, sim.level.toFixed(1), s.burn].join(); if (key === C0.key) return; C0.key = key; for (const k of ['a', 'b']) if (C0[k]) { this.scene.remove(C0[k]); C0[k].geometry.dispose(); }
      const y = sim.level + .12, pts = [st.clone().setY(st.y + .5), new V3(st.x + ISL[i].side * 1.4, y, st.z + .6)]; for (let j = 1; j < 5; j++) { const a = T.p[j - 1], b = T.p[j]; for (let u = j > 1 ? .5 : .7; u <= 1; u += .5) pts.push(new V3(a[0] + (b[0] - a[0]) * u + (j < 4 ? Math.sin(j * 7 + i * 2 + u * 9) * .7 : 0), y, a[1] + (b[1] - a[1]) * u)); } const cv = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', .4), tube = (u0, u1) => { const P = []; for (let k = 0; k <= 40; k++) P.push(cv.getPointAt(Math.min(1, u0 + (u1 - u0) * k / 40))); return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(P), 90, .1, 7), this.cMat); };
      const cut = s.s ? Math.min(.92, Math.max(.06, s.at)) : 0; if (cut) { C0.a = tube(0, cut - .02); C0.b = tube(cut + .02, 1); } else C0.a = tube(0, 1); C0.cut = cut ? cv.getPointAt(cut) : null; const n = this.equipment.floatsPerTrunk, nk = floatsOn(T) - 1, K = C(0); for (let k = 0; k < n; k++) { const u = .05 + .93 * Math.min(1, k / nk), p = cv.getPointAt(u), t = cv.getTangentAt(u); q.setFromUnitVectors(X, t); m.compose(p.setY(y - .04), q, one); this.mCF.setMatrixAt(i * n + k, m); if (k > nk) m.makeScale(0, 0, 0), this.mCF.setMatrixAt(i * n + k, m); const near = cut && Math.abs(u - cut) * T.len < (s.burn ? 11 : 6); K.set(near ? s.burn ? 0x1b1715 : s.c === 1 ? 0xff2a1a : 0xffc02a : 0xffffff); this.mCF.setColorAt(i * n + k, K); } this.mCF.instanceMatrix.needsUpdate = this.mCF.instanceColor.needsUpdate = true;
    });
  }
  loose_(sim) { const n = Math.min(sim.loose.length, this.mLoose.instanceMatrix.count), m = new THREE.Matrix4(), S = new V3(1, 1, 1), e = new THREE.Euler(), q = new THREE.Quaternion(), p = new V3(); for (let i = 0; i < n; i++) { const l = sim.loose[sim.loose.length - n + i]; e.set(l.a, l.s * 3, l.a * .7); if (l.land === 2) e.set(.3 * Math.sin(l.a), l.s * 3, .4 * Math.cos(l.a)); m.compose(p.set(l.x, l.y + sim.level, l.z), q.setFromEuler(e), S); this.mLoose.setMatrixAt(i, m); } this.mLoose.count = n; this.mLoose.instanceMatrix.needsUpdate = true; }
  // ---- 每幀 ----
  frame(sim, dt, t, moving) {
    U.t.value = t; const k = 1 - Math.exp(-dt * 1.6); U.storm.value += (this.stormT - U.storm.value) * k; U.xray.value += ((this.xray ? 1 : 0) - U.xray.value) * Math.min(1, dt * 6); U.amp.value = .035 + U.storm.value * .32; U.level.value = sim.level; const S = U.storm.value; U.wind.value.set(sim.dir[0], sim.dir[1]);
    this.lit(this.atmo.update(dt, S, sim.dir)); this.sea.update(dt, S, sim.dir); this.rain.visible = this.rainOn && S > .25; if (this.rain.visible) { const u = this.rain.material.uniforms; u.a.value = Math.min(.42, S * .45); u.lean.value = .3 + S * .95; u.c.value.copy(this.cam.position).lerp(this.ctl.target, .35); u.s.value = Math.min(260 * this.reach, Math.max(40,this.cam.position.distanceTo(this.ctl.target) * 1.1)); }
    if (this.fly) { const F = this.fly; F.u = Math.min(1, F.u + dt / 1.1); const e = F.u * F.u * (3 - 2 * F.u); this.cam.position.lerpVectors(F.p0, F.p, e); this.ctl.target.lerpVectors(F.t0, F.t, e); if (F.u >= 1) this.fly = null; } const g = this.ctl.target, { x: X, z: Z } = this.limits; g.x = Math.max(X[0], Math.min(X[1], g.x)); g.z = Math.max(Z[0], Math.min(Z[1], g.z)); g.y = Math.max(-3, Math.min(12, g.y)); this.ctl.update(); if (this.cam.position.y < 2.4) this.cam.position.y = 2.4;
    this.sway.update(dt, t, sim, S); this.sync(sim, t); this.fc = (this.fc || 0) + 1; if (this.need || moving && this.fc % 4 === 0) { this.states(sim); this.loose_(sim); this.r.shadowMap.needsUpdate = true; } this.lines_(sim, t); if (this.need || moving || this.fc % 10 === 0) this.cables_(sim); this.sea.setFlooded(sim.level > GY + .32); this.need = 0; this.boat.position.y = wave(this.boat.position.x, this.boat.position.z, t, U.amp.value) + sim.level; 
    // 火與煙
    const [wx, wz] = sim.dir, V = sim.phase === 'fire' ? sim.fV : 4, src = [], hot = []; if (sim.phase === 'fire' && !sim.done) for (const m of sim.active) { const [lx, lz] = modLocal(m % 12); src.push([m / 12 | 0, lx, lz]); } let cx = 0, cz = 0, cn = 0; const em = Math.min(16, src.length * .7 + (src.length ? 1 : 0)); for (let i = 0; i < em; i++) { const q = src[Math.random() * src.length | 0], p = this.bpos(q[0], q[1] + (Math.random() - .5) * 1.8, .5, q[2] + (Math.random() - .5)); cx += p.x; cz += p.z; cn++; hot.push([p.x, p.y, p.z, 1]); this.emit(this.pf, p.x, p.y, p.z, { l: .5 + Math.random() * .5, v: 2 + Math.random() * 2.5, s: 1.5 + Math.random() * 1.2 }); if (i % 2 === 0) this.emit(this.ps, p.x, p.y + 1.6, p.z, { l: 4 + Math.random() * 3, v: 2.1 + Math.random() * 1.4, s: 2.2, o: .62, g: .06 + Math.random() * .08 }); }
    const spot = (x, y, z, r, big) => { hot.push([x, y, z, big / 1.3]); this.emit(this.pf, x + (Math.random() - .5) * r, y, z + (Math.random() - .5) * r, { l: .6 + Math.random() * .6, v: 2.5 + Math.random() * 3, s: big }); if (Math.random() < .35) this.emit(this.ps, x + (Math.random() - .5) * r, y + 2, z, { l: 5 + Math.random() * 3, v: 3, s: 2.6, o: .62, g: .06 }); cx += x; cz += z; cn++; }; if (this.fireHold > 0) { this.fireHold -= dt; for (const k in sim.stFire) { const s = this.plant.stations[sim.stationId][k]; for (let i = 0; i < 2; i++) spot(s.x, GY + 2.4, s.z, 2.6, 2.6); } sim.trunk.forEach((T, i) => { if (T.burn && this.cab[i].cut) { const p = this.cab[i].cut; spot(p.x, .4, p.z + (Math.random() - .5) * 9, 1, 1.3); } }); }
    this.fl.intensity = cn ? 260 + Math.random() * 120 : 0; if (cn) this.fl.position.set(cx / cn, 4, cz / cn); this.parts(this.pf, dt, wx * V * .35, wz * V * .35, 1); this.parts(this.ps, dt, wx * (V * .8 + .6), wz * (V * .8 + .6), 0);
    // 飛沫、冰雹、熱煙羽流、火星、水花與碎片。風速取風暴與火場兩者較大的值
    this.heat = cn ? Math.min(1, .4 + cn / 20) : 0; this.speed = Math.max(sim.phase === 'fire' ? V : 3 + S * 24, !sim.done && sim.phase !== 'fire' ? sim.vNow || 0 : 0); this.effects.update(dt, { storm: S, dir: sim.dir, speed: this.speed, gust: gustAt(t), hot, place: this.place });
    if (this.aim.visible) { this.aimT += dt; const s = Math.max(1, this.cam.position.distanceTo(this.aim.position) * .02) * (1 + .5 * Math.exp(-this.aimT * 5) + .06 * Math.sin(t * 4)); this.aim.scale.setScalar(s); }
    if (this.objA) { const o = this.objA; o.t += dt; o.f(Math.min(1, o.t / o.d)); if (o.t >= o.d) { this.objA = null; o.land?.(); } } if (this.boltT > 0) { this.boltT -= dt; const on = this.boltT > .6 || (this.boltT > .4 && this.boltT < .5) || (this.boltT > .2 && this.boltT < .26); if (on && !this.bolt.visible) this.atmo.pulse(.9); this.bolt.visible = on; } else this.bolt.visible = false; U.flash.value = this.atmo.glow; // 每次放電都重新拉高天空照度，之後由 atmosphere.js 衰減
    this.r.render(this.scene, this.cam); this.audio?.update(dt, this.soundscape(sim, t));
  }
  // 音效引擎需要的即時狀態，全部取自畫面正在演出的內容
  soundscape(sim, t) {
    const g = this.ctl.target, rain = this.rain.visible ? this.rain.material.uniforms.a.value / .42 : 0;
    return { wind: this.speed, gust: gustAt(t), swell: wave(g.x, g.z, t, 1), storm: U.storm.value, rain, fire: this.heat, hail: this.effects.hailLevel };
  }
  clear() { if (this.obj) { this.scene.remove(this.obj); this.obj.geometry.dispose(); this.obj = null; } this.objA = null; this.fireHold = 0; this.boltT = 0; this.heat = 0; this.effects.clear(); this.sway.reset(); this.audio?.reset(); for (const p of [this.pf, this.ps]) p.L.forEach(q => q.a = q.l + 1); this.dirty(); }
  shot(sim, t, w = 1200, h = 720) { const r = this.r, pr = r.getPixelRatio(), s = r.getSize(new THREE.Vector2()), a = this.cam.aspect, fov = this.cam.fov; r.setPixelRatio(1); this.size(w, h); if (a < 1) { this.cam.fov = 30; this.cam.updateProjectionMatrix(); } const am = this.aim.visible; this.need = 1; this.frame(sim, 0, t, false); const u = r.domElement.toDataURL('image/jpeg', .86); this.cam.fov = fov; this.aim.visible = am; r.setPixelRatio(pr); this.size(s.x, s.y); this.need = 1; this.frame(sim, 0, t, false); return u; }
  setMark(v) { U.mark.value = v ? 1 : 0; this.dirty(); }
  dispose() {
    if (this.land) this.unland(); for (const m of Object.values(this.mats || {})) { m.map?.dispose(); m.alphaMap?.dispose(); m.dispose(); } if (this.hills) { this.hills.geometry.dispose(); this.hills.material.dispose(); }
    this.audio?.dispose(); this.effects.dispose(); this.obj?.geometry.dispose(); for (const o of [this.pf.o, this.ps.o, this.rain, this.bolt]) { o.removeFromParent(); o.geometry.dispose(); o.material.dispose(); } this.equipment.dispose(); this.assets.dispose(); this.blkTex.dispose(); this.cMat.dispose(); for (const c of this.cab) for (const k of ['a', 'b']) c[k]?.geometry.dispose(); this.sea.dispose(); this.atmo.dispose(); this.ctl.dispose(); this.r.dispose();
  }
}
