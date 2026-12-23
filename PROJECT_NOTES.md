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
| `report.js` | A4 報告與 PDF |
| `sw.js` | 離線快取 |
| `vendor/three/` | Three.js 0.170.0 本地檔案 |

### 不可違反的紅線

- 不重寫 3D 物理引擎，不重建 3D 模型。
- 不改成 React 或 TypeScript，不加入任何前端建置步驟。
- 不新增第 12 種事故。
- 介面與文件使用臺灣繁體中文，不使用簡體字與破折號。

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

1. **浮台動態**：波浪起伏與彈簧連動永遠保留。浮台高度由 `view.js` 的 `wave()` 每幀更新，浮台之間的連動由 `sim.js` 的連接件與繫纜計算。
2. **事故演出**：動態火光 PointLight、46 m 高空墜落衝擊、颱風斜雨與浮台翻覆永遠保留。
3. **真實陰影**：`shadowMap.enabled` 永遠為 `true`。要省效能只能降低陰影貼圖解析度，不可關閉陰影。

## 三段 GPU 畫質

| 檔位 | DPR 上限 | 陰影貼圖 | 非關鍵粒子 | 預設裝置 |
|---|---|---|---|---|
| 高畫質 `high` | 2.0 | 2048 | 100% | 桌機 |
| 平衡 `balanced` | 1.5 | 1024 | 75% | 手機與觸控裝置 |
| 省電 `low` | 1.0 | 512 | 40% | 無 |

- 規格寫在 `view.js` 的 `QUALITY`，由 `setQuality(tier)` 即時套用。切換時丟棄舊的陰影貼圖，下一幀以新尺寸重建，不影響模擬與鏡頭。
- 非關鍵粒子只指火焰與煙霧的粒子。斜雨不減量，火光 PointLight 的亮度與位置也不受粒子比率影響。
- 陰影的 `bias` 與 `normalBias` 隨解析度調整，避免低解析度出現條紋。
- 使用者的選擇存在 localStorage 的 `fpv-quality`，值為 `high`、`balanced` 或 `low`。
- `window.__fpvDebug` 提供唯讀診斷資訊：`quality`、`dpr`、`shadowMapSize`、`particleScale`、`shadowsEnabled`、`fireLightPresent`、`camPos`、`simInc`、`simPlaying`、`simDone`、`islands`、`panels`、`incidents`。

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

## 離線展示

頁面載入時沒有任何外部網路請求。唯一的外部網址是「模型依據」裡的參考案例，使用者點擊才會開啟。

`sw.js` 預先快取以下檔案：

- `./`、`index.html`、`thumb.jpg`
- `app.js`、`assets.js`、`curve.js`、`fields.js`、`plant.js`、`report.js`、`sim.js`、`view.js`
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

- `npm test`：Vitest，檢查案場規模、11 種事故、物理核心、畫質規格、離線檔案清單，以及文字是否有簡體字或破折號。
- `npm run test:e2e`：Playwright，以 Chromium 與 SwiftShader 執行，內建本地靜態伺服器。涵蓋桌機 1440x900、iPhone 390x844 與 375x667、三段畫質、抽屜手勢與離線重載。
- SwiftShader 以 CPU 算圖，瀏覽器測試需要數分鐘。它不能代表真實手機的 GPU 效能，上線前仍應以實機確認流暢度與安全區。
- GitHub Actions 的 `.github/workflows/ci.yml` 會在 push 與 pull request 時執行兩組測試。

## 路線圖

### V1：穩定、手機與離線（本版）

- 本地 Three.js 與 Service Worker 離線展示
- 手機三段底部抽屜
- 三段 GPU 畫質
- Vitest、Playwright 與 GitHub Actions 保護網

### V2：候選方向，尚未定案

- 依實機量測結果調整三段畫質的預設值
- 情境匯出與匯入，方便跨裝置攜帶
- 損失報告的版面與比較圖表

V2 同樣受紅線與三大避坑守則約束，開工前先確認範圍。


## 目前版本與狀態

| 項目 | 內容 |
|---|---|
| 版本 | V1：穩定、手機與離線 |
| 狀態 | 已正式上線 |
| V1 合併日期 | 2026-12-23 |
| V1 分支 | `feature/v1-mobile-offline-stabilize`（PR #1，分支 commit `b43d122`） |
| PR #1 合併 commit | `77d61756ee5739358eb98296c006296f9cb6ee6f` |
| 正式網址 | <https://gamnia2002-maker.github.io/floating-solar-loss-sim/> |
| GitHub Pages 來源 | `main` 分支根目錄 `/`（legacy build） |

- 2026-12-23 經蓋瑞核准，將 PR #1（V1）合併至 `main`，並由 GitHub Pages 正式上線。
- 同一 commit `b43d122` 的 pull request 檢查 12 項 Playwright 全過；push 觸發的檢查中，iPhone 390 與 375「拖曳抽屜不影響 3D 手勢、鏡頭與模擬進度」兩項在等待 `#skip` 後 `simPlaying` 變為 false 時逾時，屬 CI 環境效能造成的時間敏感性問題，待後續處理。
- V2 尚未開工，需待蓋瑞確認範圍、模型與額度上限後再另行交辦。
