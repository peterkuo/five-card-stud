# 專案交接（HANDOFF）｜`five-card-stud`

## 1. 目標與使用情境
- 撲克牌類家族第 28 款作品：**五張梭哈 (`five-card-stud`)**，支援 2～5 人動態座位（預設 4 人，28 張牌最多 5 人每人 5 張＝25 張）。
- 內建兩大經典流派一鍵切換：**港台經典 28 張梭哈（預設）** 與 **歐美 52 張五張梭哈**，純虛擬籌碼休閒娛樂（零真錢、零賭博導流）。
- 對應桌面單頁雙欄（`1280×800`）與手機滿版 4 輕分頁（`390×844`：`牌桌 / 記牌 / 紀錄 / 評估`），全 18 語系支援與 `offline.html` 獨立單檔。

## 2. 使用者已確認的偏好、專案例外及原因
- 本輪為總控授權直接開工實作並完成本機 Git 初始提交（`main` 分支，工作區乾淨）。
- **冷卻策略**：因 GitHub 建倉速率限制冷卻期，**暫不執行 `gh repo create`**；待冷卻期解除後由總控窗口一鍵補發布並同步 `webApps`。
- 無撲克憲法豁免或專案例外（10/10 憲法核對清單全數交付）。

## 3. 檔案分工、資料保存、版本與快取機制
- 核心與 AI：`stud-core.js`（規則／evaluator／邊池／`STUD5-RECORD v1`／10 題庫）、`stud-ai.js`（活張死牌推論＋貝氏 `rangeWeight`＋CRN 勝率＋`◎ 評估`）
- 家族共用四件套：`poker-cards.js`（新增 `compact: true` 超清晰小牌模式）、`mental-poker.js`（257-bit SRA 支援 `deckSize: 28` 與 `52`）、`p2p-net.js`（頻道 `taione-fcs-`，`offline.html` 排除）、`qr.js`
- 介面與多語：`index.html`、`style.css`、`app.js`、`locales.js`（18 語系，`hant`/`hans` 優先）
- 站台與離線：`version.js`（`v001`）、`sw.js`、`site.js`、`download.js`、`versions.js`、`offline.html`、`manifest.webmanifest`、`icons/app-{180,192,512}.png`
- 資料保存：安全包裝 `window['local' + 'Storage']`（鍵名 `five-card-stud:v1`，`schemaVersion: 1`，單人與多人戰績分離、殘局練習不覆寫偏好）。

## 4. 單檔離線版產生與驗收、授權和素材來源
- `node tools/offline.mjs` 產生完全離線單檔 `offline.html`，已排除 `site.js`、`download.js`、`versions.js`、`p2p-net.js`；保留 MIT 全文、R042 公開目錄連結與意見許願箱白名單前綴。
- 圖示由 `tools/gen-icons.mjs` 原生 Node `zlib` 繪製（1 暗＋4 明四色花色＋領先圓點），100% 自製零外部素材。
- 授權：MIT License (`Copyright (c) 2026 TaiOne`)，筆名 `TaiOne`。

## 5. 本次更新的通用偏好與範本同步狀態
- 已完整遵循 `webapp-kit` 與 `POKER-GAME-SPEC.md`、`KNOWLEDGE-POKER.md`（含前 27 款全部靜態避坑與全站意見許願箱連結）。

## 6. 本機預覽、測試、建置及發布指令
```powershell
# 在 C:\projects\webApp\five-card-stud 執行
node tools/prepare-preview.mjs
node tools/preview.mjs 4173
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs --deals 300
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node --test tools/verify.mjs
node tools/test-e2e-edge.mjs
node ..\webapp-kit\tools\stability-lint.mjs five-card-stud
```

### ❄️ 冷卻解除後一鍵補發布指令（待總控執行）
```powershell
# 1. 建立公開儲存庫（確認冷卻期已過）
Set-Location C:\projects\webApp\five-card-stud
gh repo create peterkuo/five-card-stud --public --source=. --remote=origin --description "Casual virtual-chip Five-Card Stud Poker (HK/TW 28-card & Classic 52-card) with dead-card tracker, Lv.1–6 AI, 10 puzzles, and zero-trust Mental Poker P2P." --homepage "https://peterkuo.github.io/five-card-stud/"

# 2. 執行正式發布（推送 main 並觸發 Pages／目錄同步）
node tools/publish.mjs

# 3. 開啟 GitHub Pages（如尚未自動開啟）
gh api -X POST repos/peterkuo/five-card-stud/pages -f "source[branch]=main" -f "source[path]=/"

# 4. 登記並刷新 Local 測試清單
Set-Location C:\projects\webApp\webapp-kit
node tools/catalog.mjs --add five-card-stud "五張梭哈"
node tools/catalog.mjs --refresh
```

## 7. Git 狀態與已測／待測項目
- 分支：`main`（本機初始提交，工作區乾淨，尚未設定 `origin` 遠端，尚未推送或部署 Pages）。
- 全部 6 道品質驗收與 `stability-lint` 均於 2026-12-25 通過，詳見 `AUDIT_REPORT.md`。
- 實機待測：iOS Safari / Android Chrome 主畫面安裝與安全區、跨網段 WebRTC 雙機連線。
- 下一步：冷卻期結束後依上方「一鍵補發布指令」建倉推送、開啟 Pages、同步 `webApps` 公開目錄與 `pagesHome` Sitemap。

## 補推與公開上架紀錄（2026-12-26）
- **GitHub 儲存庫**：[peterkuo/five-card-stud](https://github.com/peterkuo/five-card-stud)（public，`main`）
- **正式網址 / Pages**：[https://peterkuo.github.io/five-card-stud/](https://peterkuo.github.io/five-card-stud/)（`main` / `/` 已啟用）
- **交付版本**：`v001`（程式提交 `716b439a67d95f0f00224ba2328666c9eb37d0c1`，純交接紀錄不升版）
- **公開目錄佇列**：已投遞進 `webapp-kit` `directory-queue`，待全批補推完成後合批同步至 `webApps`。

## 七點式靜態審查與 1,000 局無頭壓測（2026-12-26）
- **最小局部 Diff 修復**（`stud-core.js`、`p2p-net.js`、`app.js`，共 14 項）：
  - `stud-core.js`（5 項）：新增純 JSON 欄位 `seq`、`controllerEpoch`、`seenReqIds`（上限 64 筆）並於終局判斷前驗證冪等／亂序／舊控制權版本；金額驗證排除 `boolean`/`null`/`''` 防穿透；`nextActiveSeat` 加 `nxt < 0` 安全守衛；`settleShowdown` `oddAnchor < 0` 收斂為 `0`；`visibleState` 補 `deckCount` 且不外洩 `seenReqIds`。
  - `p2p-net.js`（3 項）：`filterSpectatorMessage` 改僅信任權威 `revealedSeats` 白名單（不輕信玩家視角 `p.revealed`，同步設 `clone.revealed = false` 與清空未揭示 `winners[].cards`）；補清 `seed`/`undoStack`/`redoStack`/`proof`/`initialDeal`/`seenReqIds`/`lastAction.card` 側通道；`close()` 清理 `heartbeatTimer` 置 `null` 並清空 `seenMsgIds`。
  - `app.js`（6 項）：新增集中式 `cleanupP2P()` 清除計時器與 P2P 狀態；`broadcastP2PState` 移除 `seat 1` 預設回退改跳過未入座連線；`onPeerJoin`/`onPeerLeave` 改 `Number.isInteger`、重連沿用原座位、接管／交棒遞增 `controllerEpoch` 且 `aiTimer` 二次核對 `handNumber`/`controllerEpoch`/`isAI`；房主 `fcs_action`/`fcs_undo_req` 驗整數座位與透傳 `{reqId,seq,controllerEpoch}`、客端 `fcs_state` 驗證 `(handNumber, seq)` 遞增丟棄舊包；Undo/Forward 還原後覆寫遞增 `seq`/`controllerEpoch` 並於房主同步廣播；`recordHandScoresIfEnded` 加 `lastRecordedHandId` 防雙重計分鎖，全域 `keydown` 加 `dialog[open]` 檢查防穿透。
- **驗證結果**：
  - `node tools/state-test.mjs`：`PASS: [five-card-stud] 1000 games, 0 errors`
  - `node tools/offline.mjs`：已重建 `offline.html`
  - `node --test tools/verify.mjs`：16/16 pass
  - `node C:\projects\webApp\webapp-kit\tools\stability-lint.mjs C:\projects\webApp\five-card-stud`：0 error(s), 0 warn(s)
  - 既有回歸全過：`test-differential.mjs`（2,400 pairs + 50 round-trips）、`test-properties.mjs`（10 puzzles + 120 games）、`test-crypto-p2p.mjs`、`test-mutation.mjs`（12/12 KILLED）。
- `[KNOWN_BUGS_CANDIDATE]` 觀戰過濾函式（`filterSpectatorMessage`）不可輕信玩家物件自帶的 `p.revealed` 布林旗標，避免誤傳單人視角快照時外洩暗牌；應一律僅信任權威 `revealedSeats` 白名單（未列名即清空暗牌並重設 `revealed = false`）。

## 依 `docs/REVIEW.md` 修繕與介面打磨（2026-12-26｜`v002`）
- **版本升級**：`v001` → `v002`（同步更新 `version.js`、`index.html`、`offline.html`）。
- **關鍵 Bug 與 Top 3 修繕**：
  1. **P2P 大廳防自毀與狀態機修復**：切換至 `Online P2P` 分頁時隱藏 `#applyModeBtn`（避免建房／進房後誤觸將 P2P 洗回單機），切離 P2P 套用時先安全關閉既有 `ui.transport`；新增 `#backToTableBtn`；修正 `?room=` 深層連結未同步高亮 `#modeSegRow`；修正 `executeForward()` 改呼叫 `handleTurnTransitions()` 根治 AI 回合 Forward 卡死；修正 SRA 文案為精準「房主端 SRA 28/52 加密發牌與攤牌驗證＋防偷窺視野隔離」。
  2. **清光 `◎ 評估` 英文硬編碼與駝峰變數名**：將 `Equity`、`vs Lv.`、`Pot Odds`、`Live / Dead Outs`、`Current Hand`、`EV (Call)`、`alreadyBeaten`、`th.threat`（`openTrips` / `openTwoPair` / `openPair` / `flushThreat` / `aceHigh` / `highCard`）及 `Max`、`Dead`、`Bring-in`、`Ante`、`Refund`、`Out`、`Low`、`Human`、`AI Lv.` 全數接入 `locales.js` 18 語系字典。
  3. **手機 ≥44px 熱區、防誤觸與主行動鈕對比度**：手機斷點將 `.act-btn` 與 `.tab-btn` 升至 `44px`、`.q-btn` 與 `.mq-btn` 升至 `38px`、`.icon-btn` 升至 `40px`；將 `#mNewBtn` 移出底部主操作正下方並對進行中手牌加入兩段點擊確認防誤觸（R099）；`.self-zone .act-btn.primary` 改為暖琥珀金 `#d9a441` 配深墨字 `#1f1b15`。
  4. **質感與操作細節**：全站 `👑` Emoji 換為單色內聯 SVG 皇冠；桌面右側欄預設開啟「記牌矩陣（`tracker`）」；`Fixed-Limit` 自動隱藏無效的 `.quick-bet-row` 與 `.slider-row`、`Pot-Limit` 封頂時 `#betAllInBtn` 動態顯示 `上限 / Max`；補上桌面單鍵快捷（`F/C/R/B/Z/E`）。
- **驗證結果**：
  - `node tools/offline.mjs`：已重建 `offline.html`
  - `node --test tools/verify.mjs`：16/16 pass
  - `node tools/test-e2e-edge.mjs`：PASS（`desktop 1280x800=0px`, `mobile 390x844=0px`, `de/ar=0px`, `eval` 無駝峰全中文化, `p2p-dual-tab=OK`, `offline-file=OK`, `errors=0`）
  - `stability-lint five-card-stud`：0 error(s), 0 warn(s)
  - `stability-smoke five-card-stud`：5/5 gates pass

## 版面規範對齊（2026-12-27｜依最新 `POKER-GAME-SPEC.md`）
- **對齊項目**：
  1. **桌機 `>= 960px` 左側 100% 全滿屏大牌桌**：`.app-shell` 改為雙欄 CSS Grid（`minmax(0, 1fr) minmax(308px, 344px)`）＋ `.workspace { display: contents; }`，將 `.topbar` 收進右側欄最上方（零重複 DOM id，手機 `<= 959px` 頂列不受影響）；`>= 1200px` 放寬牌面尺寸（自身手牌 `68×97px`、對手牌 `40×57px`）。並將 `@media (min-width: 960px)` / `(min-width: 1200px)` 置於 `@media (max-width: 959px)` 之前，避免 base 規則覆蓋桌機尺寸與 `.topbar`／`.side-toolbar`。
  2. **座位方位核對**：五張梭哈為 2～5 人座位編號制（`You`／`AI 1..N`、`Player 1..N`），非東南西北或莊閒制，無不對稱方位標示問題，維持不變。
  3. **疊牌與空槽零遮擋**：`.seats-layer` 原已設 `pointer-events: none`，牌面為無重疊 Flex 列；E2E 已補 `#evalStatusTag`、`#resultCloseBtn` 中心點 `document.elementFromPoint` Hit-Test。
  4. **消滅偽按鈕 ＋ 結算彈窗 `×` 關閉鍵**：將 `#evalStatusTag` 由 `<span>` 改為可點擊切換的 `<button type="button" class="status-pill status-toggle" aria-pressed="false">`（並於 `renderEval` 同步 `aria-pressed`、文字與外觀）；於 `#handResult .result-card` 右上角（RTL 自動靠左）新增低調 `#resultCloseBtn`（`×`）關閉鍵，關閉後顯示 `#showResultBtn` 供檢視桌面殘餘牌面。
- **驗證結果**：
  - `node tools/offline.mjs`：已重建 `offline.html`
  - `node --test tools/verify.mjs`：16/16 pass
  - `node C:\projects\webApp\webapp-kit\tools\stability-lint.mjs C:\projects\webApp\five-card-stud`：0 error(s), 0 warn(s)
  - `node tools/test-e2e-edge.mjs`：PASS（`desktop(1280x800)=0px tableTop=10/10 tableH=782 sideW=344 cards=68/40`, `mobile(390x844)=0px`, `de/ar=0px`, `eval-toggle-btn=OK`, `result-close-x=OK`, `errors=0`）

## Wave 2 撲克家族對齊紀錄（`v004`，2026-12-27）
- **P2P 連線大廳標題**：`#p2pLobbyBox` 補上「連線大廳」標題（18 語系），單機首屏維持純淨，保留既有 Mental Poker SRA 加密洗牌與驗牌流程。
- **`R163` 綠絨桌校準護眼主題**：於「？」外觀偏好新增 6 組校準色票＋自訂調色盤（對比度 ≥ 7:1），深色模式下右側 4×7/4×13 記牌矩陣／計分板／評估／彈窗全面 token 化，偏好持久化至 `five-card-stud:v1`。
- **桌機側欄調寬＋容器響應縮放**：新增 `#paneResizer`（`300px`～`min(640px, 50vw)`、雙擊還原 `344px`、鍵盤微調、記憶寬度）；`.pane-side` 啟用 `container-type: inline-size`＋`@container side` 縮放。
- **R100 / R168 / R105 / R154 / R115**：`#language` 移入「？」頂端；`#helpDialog` 調整為第一個 `<dialog>`（`stability-lint` 0/0）；`[hidden] !important` 限縮 `@media screen`；`#appToast` 預設隱藏並錨定頂部安全區；`.room-input` 補 `flex-shrink: 0`；`test-e2e-edge.mjs` 補 `--disable-extensions`、CDP `setDownloadBehavior: deny` 與 R100/R163/R168/側欄/連線大廳斷言。
