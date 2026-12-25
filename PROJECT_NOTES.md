# 專案筆記：水上型太陽能損失模擬

GitHub Repo：<https://github.com/gamnia2002-maker/floating-solar-loss-sim>

修改程式前請先讀「三大 3D 永久避坑守則」與「不可違反的紅線」。

## 專案定位

互動式 3D 水上型太陽能案場。使用者選一種事故、點案場任一位置，就會得到直接損失、連帶損失、事故時間軸與 PD 金額。用途是說明與情境比較，不取代結構計算、現場查勘與公證報告。

## 架構

純靜態 ES Modules，沒有前端建置步驟，也沒有執行期相依套件。把整個資料夾放上任何靜態主機（例如 GitHub Pages）就能執行。`package.json` 只供自動化測試使用。

| 檔案 | 職責 |
|---|---|
| `index.html` | 頁面結構、樣式、importmap |
| `app.js` | 介面、底部抽屜、畫質選擇、主迴圈、Service Worker 註冊 |
| `plant.js` | 案場幾何與設備配置 |
| `assets.js` | 資產等級、規格與單價 |
| `fields.js` | 事故種類與可調條件 |
| `sim.js` | 損失模擬引擎，純計算，不依賴畫面 |
| `curve.js` | 在 Worker 計算風速損失曲線 |
| `view.js` | Three.js 場景與三段畫質 |
| `water.js` | V3：水面著色器，以及 CPU 與 GPU 共用的波浪參數 |
| `atmosphere.js` | V3：天空、天候設定與動態環境反射貼圖 |
| `equipment.js` | V3：設備的幾何、材質、配置與釋放，依案場設定建立 |
| `textures.js` | V3：設備的程序化貼圖與共用快取 |
| `effects.js` | V3：飛沫、冰雹、熱煙、火星、水花、碎片、雷擊補光與浮台陣風擺盪 |
| `audio.js` | V3：以 Web Audio 即時合成的氣候與事故音效，預設靜音 |
| `report.js` | A4 報告與 PDF |
| `claims.js` | V2：四維損失分類、PD 自負額、BI 等待期，純計算 |
| `advice.js` | V2：11 種事故的中英文損防、減損與蒐證建議 |
| `i18n.js` | V2：中英文字典、句子樣板與單位 |
| `export.js` | V2：簡報摘要、JSON 與 CSV 的組裝，純字串 |
| `sw.js` | 離線快取 |
| `vendor/three/` | Three.js 0.170.0 本地檔案 |

### 不可違反的紅線

- 不重寫 3D 物理引擎，不重建 3D 模型。V3 第 2 輪的設備外觀更新是唯一例外，範圍見「V3 三輪藍圖」。
- 永久凍結以下五個檔案，任何版本都不可改動，連一個位元組都不行：`sim.js`、`claims.js`、`advice.js`、`report.js`、`export.js`。完工前用 `git diff --name-only` 確認清單裡沒有它們。
- 不改成 React 或 TypeScript，不加入任何前端建置步驟。
- 不新增第 12 種事故。
- 介面與文件使用臺灣繁體中文，不使用簡體字與破折號。英文介面同樣不使用破折號。
- 介面、建議、報告、匯出與文件不出現任何公司或廠牌名稱，署名只用 Gary Chen。

## 案場規模與事故清單

4 座浮島（A、B、C、D）、4,608 片模組、192 個組串、384 塊浮台、1,360 個連接點、160 組繫纜與錨定、16 台 Inverter、4 座交流匯流箱，以及 1 座岸上 PV Station。預設裝置容量 2.53 MWp。

| 編號 | 事故 | 代號 |
|---|---|---|
| 1 | 颱風 | `typhoonInc` |
| 2 | 火災 | `fireInc` |
| 3 | 硬物撞擊 | `impactInc` |
| 4 | 冰雹 | `hailInc` |
| 5 | 地震 | `quakeInc` |
| 6 | 繫纜斷裂 | `mooringInc` |
| 7 | 電纜進水 | `cableInc` |
| 8 | 雷擊 | `lightningInc` |
| 9 | PV Station | `stationInc` |
| 10 | 竊盜 | `theftInc` |
| 11 | 水位驟降 | `drawInc` |

另有 `look` 檢視設備模式，只顯示型號與規格，不算事故。

## 三大 3D 永久避坑守則

任何畫質檔位、任何裝置都不可關閉或簡化以下效果。

1. **浮台動態**：波浪起伏與彈簧連動永遠保留。浮台高度由 `view.js` 的 `wave()` 每幀更新，波形與水面共用 `water.js` 的 `WAVE_LAYERS`，浮台之間的連動由 `sim.js` 的連接件與繫纜計算。
2. **事故演出**：動態火光 PointLight、46 m 高空墜落衝擊、颱風斜雨與浮台翻覆永遠保留。
3. **真實陰影**：`shadowMap.enabled` 永遠為 `true`。要省效能只能降低陰影貼圖解析度，不可關閉陰影。

## 三段 GPU 畫質

| 檔位 | DPR 上限 | 陰影貼圖 | 非關鍵粒子 | 預設裝置 |
|---|---|---|---|---|
| 高畫質 `high` | 2.0 | 2048 | 100% | 桌機 |
| 平衡 `balanced` | 1.5 | 1024 | 75% | 手機與觸控裝置 |
| 省電 `low` | 1.0 | 512 | 40% | 無 |

- 規格寫在 `view.js` 的 `QUALITY`，由 `setQuality(tier)` 即時套用。切換時丟棄舊的陰影貼圖，下一幀以新尺寸重建，不影響模擬與鏡頭。
- 非關鍵粒子指火焰與煙霧的粒子，V3 Round 3 起也包含 `effects.js` 的粒子與碎片。斜雨不減量，火光 PointLight 的亮度與位置也不受粒子比率影響。
- V3 起另外依檔位調整水面細波層數（7、5、4）、雲層雜訊層數（5、4、3）與水面雲影（省電檔不畫）。水面網格與大波浪在各檔位完全相同。
- V3 Round 2 起，省電檔不讀取設備的凹凸貼圖（`detail: false`）。設備的形狀、數量、顏色、粗糙度與陰影在各檔位完全相同。
- 陰影的 `bias` 與 `normalBias` 隨解析度調整，避免低解析度出現條紋。`bias` 另外隨太陽仰角放大。
- 使用者的選擇存在 localStorage 的 `fpv-quality`，值為 `high`、`balanced` 或 `low`。
- `window.__fpvDebug` 提供唯讀診斷資訊：`quality`、`dpr`、`shadowMapSize`、`particleScale`、`shadowsEnabled`、`fireLightPresent`、`camPos`、`lang`、`simInc`、`simPlaying`、`simDone`、`islands`、`panels`、`incidents`。V3 新增 `atmosphereMode`、`pmremRebuilds`、`pmremDisposals`、`activeEnvTargets`、`waterShaderActive`、`skyShaderActive`，後兩項只有在著色器連結成功且實際畫過之後才為 `true`。Round 2 新增 `equipmentStats`，內容見「資產架構與 v4.0 相容」。Round 3 新增 `effectsStats`、`audioMuted`、`audioContextCreated`、`audioUnlocked`、`audioActiveLayers` 與 `audioDisposed`，內容見「Round 3」兩節。

## 手機底部抽屜

適用於寬度 820px 以下且高度 501px 以上的視窗。`#panel` 的 `data-snap` 有三種狀態：

- `peek`：預設，只露出握把與分頁，3D 案場占滿主畫面。
- `half`：畫面高度的 48%。
- `full`：只留下標題列。

注意事項：

- 各段高度寫在 `index.html`，`app.js` 的 `snaps()` 使用同一組數值計算拖曳落點，修改時兩邊要一致。
- 握把與分頁列都可以上下拖曳，也可以點握把依序切換。
- 面板內的觸控、滑鼠與滾輪事件都停在 `#panel`，不會傳到 3D 畫布。
- 開關抽屜只改變畫布高度。鏡頭位置與模擬進度都不可重設。
- 安全區使用 `env(safe-area-inset-*)`，直立與橫放都有處理。

## V2 理賠專業化

### 四維損失分類

`claims.js` 的 `dimensions(sim)` 只讀取模擬狀態，拆出四個獨立維度。模擬引擎 `sim.js` 沒有修改。

| 維度 | 英文 | 主要指標 | 判定方式 |
|---|---|---|---|
| 明確受損 | Confirmed Damage | 毛 PD 金額 | 引擎列入修復清單的設備 |
| 疑似待檢測 | Suspected / Inspection Pending | 模組片數 | 未列為受損，但有隱裂疑慮、受熱、煙燻、與故障組串同串，或位於位移、受擠壓的浮台 |
| 事故暴露 | Incident Exposure | 重置價值 | 危害涵蓋或須納入清查的資產，不等於損失 |
| 電氣不可用 | Electrical Unavailability | 停機 kWp | 無法送電的組串，包含設備完好但送不出電的組串 |

不可相加的原因是同一片模組可以同時出現在多個維度，單位也不同。因此：

- 回傳資料固定帶有 `additive: false` 與中英文警語，不提供任何合計欄位。
- 面板、報告、簡報摘要、JSON 與 CSV 都顯示「各維度獨立呈現，不可直接相加」。CSV 每個維度的主要列另外在說明欄重複一次，避免只複製部分列時遺失警語。
- 已受損的模組不會再算進疑似待檢測。受損的模組一定在暴露範圍內。

暴露範圍的假設：颱風、地震與水位驟降為全場，其中水位驟降不含岸上設備。繫纜斷裂與竊盜為受影響的整座浮島。撞擊為落點 10 m 內。雷擊為 60 m 內。冰雹為設定的影響半徑。電纜進水為同一迴路。火災為曾受熱、燃燒或煙燻的模組。

冰雹隱裂在引擎中只有片數，`microCracks()` 以同一組公式還原位置。修改 `sim.js` 的冰雹公式時要同步修改，單元測試會核對兩邊片數。

### 自負額與 BI 等待期

| 參數 | 預設 | 上限 |
|---|---|---|
| PD 自負額，固定金額 | NT$ 500,000 | 1 兆元 |
| PD 自負額，毛 PD 比例 | 5% | 100% |
| BI 等待期 | 7 天 | 3,650 天 |
| 修復停機天數 | 30 天 | 3,650 天 |
| 每日發電營收 | 自動推算 | 1 兆元 |

- 每日營收自動推算為不可用容量 × 3.5 小時 × NT$ 4.5。使用者輸入後改用手動值，清空或按「改用自動推算」可還原。
- 淨 PD 為毛 PD 減自負額，扣除額最多等於毛 PD。淨 BI 為修復天數減等待期的天數乘上每日營收，等待期扣除最多等於修復天數。
- 所有輸入都先經過 `fixInputs()`。負數、空字串、NaN、正負 Infinity 與非數值都視為 0，每日營收無法解讀時改用自動推算，超過上限時取上限。結果不會出現負數、NaN 或 Infinity。
- 參數存在 localStorage 的 `fpv-claims`。
- 介面與匯出都標示「示範假設參數，不代表實際保險賠款」。

### 11 種事故建議

`advice.js` 每種事故都有損防建議、緊急減損措施與理賠蒐證重點三欄，中英文各三條，採建議性措辭。面板依實際發生的事故顯示，報告以三欄表格呈現。

### 中英文雙語

- 按鈕在工具列最前面，桌機與手機相同。偏好存在 localStorage 的 `fpv-lang`，值為 `zh` 或 `en`，預設繁體中文。
- 中文是原文，也是字典的鍵值。`tr()` 依序查完整字句、單位、樣板，最後才依標點拆開翻譯，查不到時保留原文。
- 模擬引擎只輸出中文，切換語系時只重新翻譯既有文字，不重跑模擬。鏡頭、進度、抽屜、分頁與捲動位置都不變。
- `index.html` 直接寫中文即可，`app.js` 啟動時會記下每個文字節點與無障礙標籤。新增文字時要在 `i18n.js` 補上英文，漏譯會被單元測試抓到。
- 3D 場景裡的案場招牌是模型貼圖，不隨語系改變。

### 匯出

- 複製簡報摘要：先用剪貼簿 API，沒有權限時改用選取複製，兩者都失敗會開啟文字視窗並全選內容。
- JSON：四維明細與警語、PD 與 BI 的輸入及淨額、修復明細、中英文建議、免責聲明與署名。
- CSV：開頭有 UTF-8 BOM，換行為 CRLF，依 RFC 4180 跳脫，每列固定 5 欄。以等號、加號、減號或 @ 開頭的文字會加上單引號，避免被試算表當成公式。
- 報告每一頁都附有純文字內容，供螢幕報讀與自動化測試使用。

## V3 環境、設備與特效

### V3 三輪藍圖

| 輪次 | 範圍 | 狀態 |
|---|---|---|
| Round 1 | 環境與光影：水面、天空、天候、環境反射 | 已合併（PR #3） |
| Round 2 | 設備建模與細節：太陽能板、浮筒、Inverter 等外觀 | 已合併（PR #4） |
| Round 3 | 進階物理特效與程序化氣候音效。音效預設靜音，由使用者自行開啟 | 程式與 Vitest 198 項及 WebGL 冒煙驗證通過，待完整 Playwright 回歸與 PR 審查 |

每一輪都受紅線、三大避坑守則與五個凍結檔案約束，不提前做下一輪的內容。

### Round 1：水面 `water.js`

- `WAVE_LAYERS` 是唯一的波浪參數來源，共 5 層，前 3 層與 V2 相同。`evaluateWaveHeight(x, z, t, amp)` 供浮台、碼頭與船使用，`WAVE_GLSL` 由同一份參數自動產生，不可手寫另一份。
- 波數、頻率、方向、振幅、時間與水位都共用，所以浮台會貼著水面。單元測試會從 GLSL 讀回參數與 CPU 比對。
- 大波浪只有垂直疊加，刻意不加 Gerstner 的水平位移。加了之後固定座標的水面高度無法直接求得，浮台就會與水面錯開。尖銳的浪峰改以片段著色器的細波法線呈現。
- 著色包含菲涅耳反射、太陽鏡面、浪尖白沫、水深吸收、岸邊淺水與水花、閃電，並保留 X 光透視。反射使用與天空相同的函式，倒影與天空一致。

### Round 1：天候 `atmosphere.js`

- 預設為晴朗午後 `clearAfternoon`。11 種事故各有一組天候，對照表是 `WEATHER`，顏色、太陽、霧、雲與水色都寫在 `MOODS`。按「案場復原」會回到晴朗午後，風災、雷擊與冰雹結束後轉為 `afterStorm`。
- 天候之間以指數平滑過渡。太陽仰角不可低於 24 度，否則省電檔的陰影會出現條紋。
- 天空以光學厚度近似 Rayleigh 與 Mie 散射，端點顏色由天候設定給定，不是完整的大氣積分。
- 環境反射由 `THREE.PMREMGenerator` 從離屏的天空場景產生，規則如下：
  - 以天候、強度與過渡階段為鍵值，鍵值相同就沿用。每次切換最多重建兩次，間隔至少 0.4 秒，不可每幀重建。
  - 先對舊的 `WebGLRenderTarget` 呼叫 `dispose()` 再產生新的，任何時刻最多一張，`activeEnvTargets` 不會超過 1。
  - `PMREMGenerator` 只建立一個並重複使用，內部另有一張固定的暫存貼圖，不隨切換次數增加。
- Three.js 0.170 使用 `scene.environment` 時會忽略材質的 `envMapIntensity`。太陽能板需要獨立的反射強度，所以透過 `receive()` 直接掛 `envMap`，重建時一併更新。
- `Water`、`Atmosphere` 與 `View` 都有 `dispose()`。

### Round 2：設備外觀 `equipment.js` 與 `textures.js`

貼圖全部以 Canvas 繪製，沒有任何圖檔。每組有兩張：`map` 是顏色，`surface` 把高度、粗糙度與金屬度放在 R、G、B 三個色版，同一張供三個材質欄位使用。

| 設備 | 外觀內容 |
|---|---|
| 太陽能模組 | 半切單晶電池片與切角、細柵線、銀色主柵與匯流帶、倒角鋁框與側邊溝槽、背板、三個分離式接線盒、電纜與銘牌 |
| 浮筒 | 吹塑淺肋、鍍鋅支架、乾濕兩種粗糙度 |
| 走道 | 防滑菱形紋、倒角、單元接縫、連接耳與六角插銷 |
| Inverter | 內凹檢修門、螢幕、直流隔離開關、散熱鰭片、風扇罩、電纜固定頭、底架與遮陽板 |
| 交流匯流箱 | 雙門與門框、把手、指示燈、百葉、出線電纜、吊環與基座 |
| PV Station | 變壓器散熱片組、儲油櫃、氣體繼電器、高低壓套管、控制箱、防油堤；四面高壓盤；兩座預鑄機房 |
| 橋架與繫泊 | 直流與交流橋架、跨接橋、夾具、十字繫纜柱、卸扣、錨定塊與鏈環、錨定浮標、附束帶的電纜浮筒 |

- 警示牌與銘牌只寫設備種類。規格可以由使用者修改，所以不寫在貼圖上，也不出現任何廠牌。
- 乾濕變化：`sync()` 把浮台所在位置的水面高度寫入 `tBlk` 第 0 列的第四個分量，數值來自 `water.js` 的同一個波浪函式。水線附近與暴雨中的塑膠會變深、變光滑。
- 錨定浮標每幀以 `wave()` 更新高度，繫纜斷裂時與纜繩同色，容易看出斷纜位置。
- 走道的前 4,608 個實例與模組編號相同。先前主走道與外圍走道穿插在中間，火災燒毀標示會落在錯的走道上，已一併修正。
- 維持 Draw Call 精簡：橋架、五金、Inverter 與匯流箱共用一個材質，繫纜橫梁與橋架夾具共用一個網格。支架與連接耳去掉看不到的面。

### 資產架構與 v4.0 相容

設備分三層，換案場時只重建最外層：

| 層 | 內容 | 生命週期 |
|---|---|---|
| `LAYOUT` | 每種設備一個函式，由案場設定算出位置清單，純計算 | 無狀態 |
| `EquipmentAssets` | 貼圖、材質與幾何，同名只建立一次 | 跨案場共用，`dispose()` 後不可再用 |
| `Equipment` | 一座案場的全部網格 | 隨案場建立與 `dispose()` |

- 案場設定的欄位為 `islands`、`blocks`、`pins`、`lines`、`inverters`、`acbs`、`trunks`、`station`、`grid`、`perBlock`。預設 `DEFAULT_SITE` 直接引用 `plant.js`。自訂案場沒有提供的設備視為沒有。
- 所有實例化網格的容量都等於位置清單的長度，不可寫死數量。脫落模組的上限等於模組總數，電纜浮筒依最長的電纜計算。
- `View.equip(site)` 可重複呼叫，會先釋放前一座案場。必須先 `dispose()` 舊的再建立新的，因為兩者共用幾何。
- 限制：`sim.js` 永久凍結，只認得 `plant.js` 的案場。v4.0 要模擬其他案場前，必須先決定模擬引擎的作法。目前自訂設定只用於設備外觀層。
- `equipmentStats` 回報 `textures`、`materials`、`geometries` 目前數量，`texturesDisposed`、`materialsDisposed`、`geometriesDisposed` 已釋放數量，以及 `detail`、`disposed`、`islands`、`meshes`、`instances`、`siteDisposed`。

### Round 2 凍結檔案核對

`sim.js`、`claims.js`、`advice.js`、`report.js`、`export.js` 與分支起點 `732d38a` 相比沒有任何差異。SHA-256 如下：

| 檔案 | SHA-256 |
|---|---|
| `sim.js` | `842f74b86997fb42def4ff8e82641f300927bef50eea2a0eac09f73869188528` |
| `claims.js` | `fe251bd9f128d1830be1eb445d054dfa8f745b30d2874717273bd6485ef615ce` |
| `advice.js` | `bd26edd7ddfa177a192b43afb491ec8f8f5b8c6fa721ca743d382dc653748172` |
| `report.js` | `333e35636c6c37d21129a27304e7a077cd7d3eede6d63d3168b22a3d277aa275` |
| `export.js` | `1be1b997f7f1cd436221a21b107f3762d50e6a710da01aa032598eafd3b582a6` |

### Round 3：災害特效 `effects.js`

`Effects` 是一座案場的全部特效，`Sway` 是浮台的陣風擺盪。兩者都由 `View.equip(site)` 建立，換案場時先釋放舊的再建立新的。

| 特效 | 觸發 | 內容 |
|---|---|---|
| 飛沫與水霧 | 風暴強度超過 0.3 | 七成由浮島的迎風邊緣打起，其餘由浪尖吹散，順風飄移 |
| 斜雨 | 與先前相同 | 傾斜角度隨風暴強度加大，方向跟著風向。數量不隨畫質減少 |
| 雷擊補光 | `view.strike()` | 三次放電的高強度 PointLight，並呼叫 `Atmosphere.pulse()` 拉高天空、水面與環境光的照度，約半秒內衰減 |
| 冰雹 | `view.hail()`，由 `hailInc` 觸發 | 落在設備或堤岸會反彈，落在水面會濺起水花。落速與大小依冰雹直徑 |
| 熱煙羽流與火星 | 有燃燒點時，含 `fireInc`、`stationInc` 與災後起火 | 上升翻騰並隨風飄散。原有火焰、煙霧與火光 PointLight 不變 |
| 水花與碎片 | 墜落物或漂流物抵達的瞬間 | 落水為皇冠狀水花與水柱，砸中硬面為翻滾碎片、碎屑與煙塵 |
| 陣風擺盪 | 每幀 | 陣風沿風向推進，帶動俯仰、橫搖與起伏。斷纜越多，整座浮島漂移越大、擺盪越久 |

- `effectsLayout(site)` 由案場設定算出浮島範圍、迎風邊緣與粒子上限，數量不可寫死。
- 只有三組粒子、一組實例化碎片與一盞補光燈，兩個材質共用同一個尺寸 uniform。補光燈平時亮度為 0 但固定留在場景，閃光時才不必重新編譯材質。
- 畫質只縮放粒子上限與發射密度，比率沿用 `QUALITY` 的 `particles`。發射量依時間累計，與每秒幀數無關。
- 擺盪與漂移只加在畫面上，`sim.js` 的位置與損失結果都不變。翻覆、堆疊、擱淺與下沉的浮台不套用擺盪。同一座浮島的漂移量相同，浮台之間不會因此裂開。
- `effectsStats` 回報各組上限、目前上限 `limits`、存活數量 `live`、`scale`、`flash`、`hail`、`islands`、`panels` 與 `disposed`。

### Round 3：氣候音效 `audio.js`

全部以 Web Audio 即時合成，沒有任何音檔，離線可用。`mix(state)` 是純函式，由風速、陣風、浪湧、風暴、雨、火勢與冰雹算出各聲道的音量與頻率。

| 聲層 | 合成方式 | 調變來源 |
|---|---|---|
| `wind` | 粉紅噪音加帶通 | 風速與陣風 |
| `waves` | 低頻噪音加低通 | 風暴強度與鏡頭目標處的波浪高度 |
| `rain` | 白噪音加高通與帶通 | 斜雨的不透明度 |
| `fire` | 低頻轟聲，加上稀疏的劈啪聲 | 燃燒點數量 |
| `hail` | 稀疏的高頻顆粒聲 | 降雹強度 |
| `thunder` | 高頻裂響與低頻轟鳴，單發 | `view.strike()`，與閃光使用同一組時間 |
| `impact` | 硬面為低頻重擊與碎屑，落水為水花，單發 | 撞擊的瞬間，音量依質量 |

iOS Safari 與預設靜音規範，後續修改不可放寬：

- 每次載入都是靜音，不記住上次的選擇。使用者點擊 `#snd` 之前不建立 `AudioContext`，事故也不會自行出聲。
- `new AudioContext()` 與 `resume()` 只能在點擊事件的處理函式內同步呼叫，前面不可有 `await` 或計時器。
- 來電或切換 App 可能讓 iOS 停住 `AudioContext`。回到頁面時不直接 `resume()`，而是等使用者下一次點擊畫面任一處。
- 音量一律用 `setTargetAtTime` 平滑變化，不可直接改 `value`。靜音淡出後約 0.7 秒才 `suspend()`，靜音期間不耗電。
- 頁面隱藏時淡出，回來後若未靜音就淡入。`view.clear()` 會呼叫 `reset()`，只保留 `wind` 與 `waves`。
- 噪音素材每種只產生一次，首尾交疊後循環。單發聲音播完立即釋放，同時最多 10 個。
- `dispose()` 釋放全部節點與監聽器並關閉 `AudioContext`，之後不可再開啟。`view.dispose()` 會一併呼叫。
- `audioUnlocked` 表示已在點擊事件內要求播放，且瀏覽器沒有拒絕。`audioActiveLayers` 只列出目前聽得到的聲層，靜音時為空陣列。

按鈕的中文為「音效關」與「音效開」，英文為 Sound Off 與 Sound On，文字表示目前狀態，並同步 `aria-pressed`。手機上依序為語言、畫質、音效，寬度 375px 時不必捲動就能看到。

### v3.0 三輪總結

| 輪次 | 新增模組 | 成果 |
|---|---|---|
| Round 1 | `water.js`、`atmosphere.js` | 水面與浮台共用波浪、11 種事故天候、動態環境反射 |
| Round 2 | `equipment.js`、`textures.js` | 設備寫實外觀、程序化貼圖、參數化資產架構 |
| Round 3 | `effects.js`、`audio.js` | 災害特效、陣風擺盪、程序化音效 |

三輪都沒有修改五個凍結檔案，沒有新增外部資源或建置步驟。`Water`、`Atmosphere`、`Equipment`、`Effects`、`ClimateAudio` 與 `View` 都有 `dispose()`。

## 離線展示

頁面載入時沒有任何外部網路請求。唯一的外部網址是「模型依據」裡的參考案例，使用者點擊才會開啟。

`sw.js` 目前的快取版本為 `fpv-offline-v5`，預先快取以下檔案：

- `./`、`index.html`、`thumb.jpg`
- `app.js`、`assets.js`、`curve.js`、`fields.js`、`plant.js`、`report.js`、`sim.js`、`view.js`
- V2 新增：`advice.js`、`claims.js`、`export.js`、`i18n.js`
- V3 新增：`water.js`、`atmosphere.js`、`equipment.js`、`textures.js`、`effects.js`、`audio.js`
- `vendor/three/three.module.min.js`
- `vendor/three/addons/controls/OrbitControls.js`

運作方式：

- 有快取就先用快取。連線時每次開啟頁面，會在背景整批更新，下一次開啟才是新版。整批都下載成功才寫入，避免新舊模組混用。
- 部署後若要立刻看到新版，重新整理兩次。
- 新增或移除 App 檔案時，要同步修改 `FILES`，並把 `CACHE` 的版本號加一。
- 快取完成後，標題旁會顯示「離線展示已就緒」。
- Service Worker 只在 HTTPS 或 localhost 運作。

## 測試

```bash
npm ci
npx playwright install chromium
npm test
npm run test:e2e
```

- `npm test`：Vitest，檢查案場規模、11 種事故、物理核心、畫質規格、離線檔案清單，以及文字是否有簡體字、破折號或公司名稱。V2 另外檢查四維不可相加、自負額與 BI 的極端輸入、建議完整性、引擎輸出的英文對照，以及 JSON 與 CSV 格式。
- `npm run test:e2e`：Playwright，以 Chromium 與 SwiftShader 執行，內建本地靜態伺服器。涵蓋桌機 1440x900、iPhone 390x844 與 375x667、三段畫質、抽屜手勢與離線重載。V2 另外涵蓋語系切換、試算即時重算、複製與匯出、中英文報告，以及手機版面。
- V3 新增：單元測試檢查水面與浮台波浪一致、11 種天候齊全、環境貼圖的快取與釋放。瀏覽器測試連續切換 20 次事故，確認沒有 `webglcontextlost`、沒有錯誤，且舊的環境貼圖都已釋放。
- 2026-12-25 Round 1 完整回歸：Vitest 157 項全數通過；Playwright 20 項全數通過，0 失敗，0 略過，耗時 27.6 分鐘。其中「預設晴朗午後，連續切換 20 次事故不洩漏環境貼圖」通過，耗時 3.1 分鐘。五個凍結檔案 SHA-256 與基準一致。
- Round 2 新增：單元測試檢查預設與自訂案場的配置、網格容量、貼圖快取、重建 10 次不洩漏、`dispose()`、幾何資料與著色器插入點。瀏覽器測試新增一項，切換畫質後核對 `equipmentStats` 不變。原有測試沒有刪除，斷言沒有放寬。
- 2026-12-25 Round 2 完整回歸第一次執行：Vitest 171 項全數通過；Playwright 21 項中 20 項通過，1 項失敗，耗時 43.4 分鐘。失敗的是「預設晴朗午後，連續切換 20 次事故不洩漏環境貼圖」，在 `expect(modes.size).toBe(INCIDENTS.length)` 得到 12，預期 11。這不是逾時。
- 根因：頁面迴圈以 `requestAnimationFrame` 的時間戳減去啟動時的 `performance.now()` 計算每幀間隔。第一幀的時間戳可能早於啟動時間，間隔為負值，`atmosphere.js` 的 `age` 因此在開頭幾幀是負值（實測約 -0.01 到 -0.08 秒）。`set()` 原本以 `hold > this.age` 判斷是否延後切換，沒有指定停留時間時 `hold` 為 0，0 大於負的 `age`，第一次事故的天候就被排入 `next`，畫面暫時停在 `clearAfternoon`。SwiftShader 每幀很慢，負值可能持續數秒，測試在這段期間讀到 `clearAfternoon`，天候集合就多出一種。單獨重跑同一項測試時通過，屬於與時序有關的偶發失敗。這個問題在 Round 1 就存在，不是 Round 2 設備改動造成的。
- 修正：`set()` 只在 `hold > 0` 且 `hold > this.age` 時延後切換，沒有停留時間的切換一律立即生效。風暴結束後 `afterStorm` 的 3.5 秒停留不受影響。沒有修改任何測試斷言，20 次切換與洩漏檢查全部保留。新增 1 項單元測試，確認 `age` 為負值時沒有停留時間的切換立即生效，且有停留時間的切換仍會延後。
- 修正後：Vitest 172 項全數通過。第 6 項瀏覽器測試單獨重跑通過，耗時 4.6 分鐘。修正後的完整 Playwright 回歸結果以 PR 說明為準。
- Round 3 新增：單元測試以假的 AudioContext 檢查預設靜音、點擊解鎖、平滑淡出、頁面隱藏、重設、釋放與聲層調變，並檢查特效的參數化上限、畫質縮放、各種觸發、閃光衰減、浮台擺盪與釋放。瀏覽器測試新增桌機 2 項，以及 390x844 與 375x667 各 1 項。原有 21 項沒有刪除，斷言沒有放寬。
- 2026-12-25 Round 3 Stage R3-A 已通過 `node --check`（9 個模組全過）、Vitest 198 項全數通過、無頭 Chromium WebGL 冒煙測試（含預設靜音、點擊解鎖與 390x844／375x667 零溢出）與五個凍結檔 SHA-256 一致性檢查；完整多裝置 Playwright 回歸與前後對比影片於 Stage R3-B 執行。
- 2026-12-25 Round 3 收尾修正：SwiftShader 等慢速算圖環境下，主迴圈把每幀間隔上限壓在 0.1 秒，一般播放時模擬步進又受 `dt` 上限 0.05 秒與每幀最多 14 步限制，事故進度因此落後真實時間，第 4 項「墜落物從 46 m 落下並砸壞模組」與第 13 項「四維損失面板，自負額與 BI 即時重算且沒有負數」在 120 秒輪詢內等不到結果而失敗。第一次完整 Playwright 回歸 25 項中 23 項通過，這 2 項失敗。
- 修正：`app.js` 的 `tick` 另外接收真實幀間隔 `wall`。`wall > 0.12` 秒時視為慢速算圖，改以真實間隔（最多 0.45 秒）累計步進，每幀最多 72 步，單幀計算時間放寬到最多 280 毫秒，沒跑完的步數留到下一幀。一般裝置 `wall` 不超過 0.12 秒，行為與原本完全相同。固定步長不變，結果不受影響。五個凍結檔案沒有修改，測試斷言沒有刪除或放寬。
- 修正後驗證：`node --check app.js` 通過；Vitest 198 項全數通過；第 4 項（43.9 秒）與第 13 項（2.0 分鐘）重跑 2 項全數通過；修正後完整 Playwright 回歸 25 項全數通過，0 失敗，耗時 39.8 分鐘；五個凍結檔案 SHA-256 與基準一致。PR 的 GitHub Actions 會再跑一次完整測試。
- 逾時設定：環境變數 `CI` 存在時，`playwright.config.mjs` 與 `e2e.spec.mjs` 的 `wait()` 把最長等待時間乘以 2，本機維持原值。條件成立就立即往下，所以正常情況不會變慢。`ci.yml` 的工作上限由 45 分鐘改為 90 分鐘，因為 Round 1 的瀏覽器測試本機就需要 27.6 分鐘。
- SwiftShader 以 CPU 算圖，瀏覽器測試需要數分鐘。它不能代表真實手機的 GPU 效能，上線前仍應以實機確認流暢度與安全區。
- GitHub Actions 的 `.github/workflows/ci.yml` 會在 push 與 pull request 時執行兩組測試。

### 「直接看結果」逾時的根因與修正

- 現象：慢速 GitHub Actions runner 上，按下 `#skip` 後 `simPlaying` 遲遲不變為 false，200 秒後逾時。
- 根因：主迴圈每一幀只給模擬 45 毫秒。沒有 GPU 時一幀算圖可能要數秒，計算只分到百分之幾的時間，總時間取決於算圖速度而不是計算量。按鈕狀態與測試的輪詢條件都沒有問題。
- 修正：`app.js` 量測上一幀算圖耗時，「直接看結果」的計算時間改為 45 毫秒與算圖耗時兩者取大，最多 1 秒。一般裝置維持 45 毫秒。固定步長不變，所以結果相同。
- 原測試的條件與逾時設定都沒有放寬。另外新增一項測試，刻意讓每幀多花 400 毫秒，確認幀數與計算量成正比。

## 路線圖

### V1：穩定、手機與離線

- 本地 Three.js 與 Service Worker 離線展示
- 手機三段底部抽屜
- 三段 GPU 畫質
- Vitest、Playwright 與 GitHub Actions 保護網

### V2：理賠專業化、雙語與匯出

- 四維損失分類、PD 自負額與 BI 等待期試算
- 11 種事故的中英文損防、減損與蒐證建議
- 完整中英文介面與報告
- 簡報摘要、JSON 與 CSV 匯出

### V3：環境、設備與特效（開發中）

- Round 1 環境與光影、Round 2 設備建模與細節、Round 3 進階物理特效與音效（預設靜音）。內容見「V3 三輪藍圖」

### 後續候選方向，尚未定案

- 依實機量測結果調整三段畫質的預設值
- 情境匯入，方便跨裝置攜帶
- 損失報告的比較圖表

後續版本同樣受紅線與三大避坑守則約束，開工前先確認範圍。

## 目前版本與狀態

| 項目 | 內容 |
|---|---|
| 正式版本 | V2：理賠專業化、雙語與匯出，已上線 |
| 開發中 | V3 Round 3：進階物理特效與音效，分支 `feat/v3-r3-physics-audio`，尚未合併 |
| V3 Round 2 | 設備外觀，PR #4 合併 commit `3d25a51` |
| V3 Round 1 | 環境與光影，PR #3 合併 commit `732d38a` |
| V2 分支 | `feature/v2-claims-bilingual-export`（PR #2，分支 commit `4f7d811`） |
| PR #2 合併 commit | `b389f29620e11242dfd5e8f4991cdf0d5ce2391f` |
| PR #2 CI | 保護網測試 run `51318888175`（pull_request）通過 |
| V2 合併日期 | 2026-12-23 |
| V1 合併日期 | 2026-12-23 |
| V1 分支 | `feature/v1-mobile-offline-stabilize`（PR #1，分支 commit `b43d122`） |
| PR #1 合併 commit | `77d61756ee5739358eb98296c006296f9cb6ee6f` |
| 正式網址 | <https://gamnia2002-maker.github.io/floating-solar-loss-sim/> |
| GitHub Pages 來源 | `main` 分支根目錄 `/`（legacy build） |

- 2026-12-23 經 Gary Chen 核准，將 PR #2（V2）合併至 `main`，並由 GitHub Pages 正式上線。合併 commit 為 `b389f29620e11242dfd5e8f4991cdf0d5ce2391f`，PR #2 的 pull request 保護網測試（run `51318888175`）通過。
- 2026-12-23 經 Gary Chen 核准，將 PR #1（V1）合併至 `main`，並由 GitHub Pages 正式上線。
- 同一 commit `b43d122` 的 pull request 檢查 12 項 Playwright 全過；push 觸發的檢查中，iPhone 390 與 375「拖曳抽屜不影響 3D 手勢、鏡頭與模擬進度」兩項在等待 `#skip` 後 `simPlaying` 變為 false 時逾時，根因與修正見上方「直接看結果」一節。
