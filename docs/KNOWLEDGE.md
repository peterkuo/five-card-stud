# 五張梭哈 (`five-card-stud`)｜專案知識庫

> 最後更新：2026-12-25（`v001` 首版完成並通過全部 6 道品質驗收，本機 Git 提交，待冷卻期結束補建倉發布）
> 跨撲克家族共通原則見 `C:\projects\webApp\webapp-kit\docs\KNOWLEDGE-POKER.md`。

## ⚠️ 待裁決衝突／待確認是否過時

（目前無）

## 🎯 第一層：願景、憲法與真人原話（神聖不可動區）

- 撲克牌類家族第 28 款作品：港台經典 28 張梭哈（8–A，預設）＆ 歐美 52 張五張梭哈（2–A 一鍵切換），嚴格對齊 `POKER-GAME-SPEC.md` 10 項憲法核對清單。
- 2～5 人動態座位（預設 4 人，28 張最多 5 人每人 5 張＝25 張），純虛擬籌碼娛樂，歸零免費補充，零賭博導流。
- 沿用家族共用四件套（`poker-cards.js`、`mental-poker.js`、`p2p-net.js` 前綴 `taione-fcs-`、`qr.js`），零外部 CDN。

## 💡 第二層：給人看的技術真相與決策依據

1. **28 張梭哈的機率與流派特性**：
   - 在 28 張牌（7 點數 × 4 花色）中，同花組合僅 68 組而葫蘆達 1,008 組，遠比 52 張稀有；因此本專案同時支援 `flushBeatsFullHouse: false`（標準葫蘆 > 同花）與 `true`（短牌流派同花 > 葫蘆）開關，以及 `A-8-9-10-J` 最小順子開關（編碼 `straightHigh = 11`，嚴格小於 `8-9-10-J-Q` 的 `12`）。
2. **SRA 28 張映射機制**：
   - `mental-poker.js` 以 `deckSize: 28` 加密索引 `0..27`，解密後透過 `StudCore.mapProtocolCard(idx, rules)` 映射至 `poker-cards.js` 的標準 ID（`8–A` 對應 `0..51`）；Mode A 發每人 1 張暗底牌，Mode B 逐街公開翻明牌。
3. **手機 390×844 容納「1 暗＋4 明」不重疊排版**：
   - 桌機維持經典橢圓牌桌；手機切換為雙欄對手網格（每欄 161.5px 內寬容納 5 張 `25×36px` 超大角標 `compact: true` SVG 牌＋分隔線＋皇冠領先標記），確保 `0px` 水平溢出且一眼讀清各家明牌與死牌。
4. **L1–L6 梭哈 AI 校準**：
   - 300 組複式輪換（3,600 手）達成 5/5 單調遞增（`+36.3 / +77.5 / +8.3 / +35.4 / +26.0`，`L6vL1 = +323.7 BB/100`，L6 P95 僅 **`0.3ms`**）。初版 L4 輸給 L3（`-12.8 BB/100`），主因是 L4 的 `bigBetTax` 與 `valCut` 過度保守被 L3 壓制；微調 L3/L4/L5/L6 的價值閾值與防衛線後立即穩定單調。

## ⭐ 第三層：核心決策與踩坑解法

- **突變測試揭露的真實測試盲點**：
  - M02（`flushBeatsFullHouse`）提醒驗證類別逆轉時必須用「低點數同花（K-high）對高點數葫蘆（A-A-A-K-K）」，否則同類別比較會被 3rd kicker 掩蓋。
  - M03 應突變實戰函式 `suitValFromFlags` 而非輔助函式 `suitOrderValue`。
  - M09 促使補齊 `refundUncalledBet`（大碼全下 1,000 對短碼 100 精確退還 900）明確斷言。
- **殘局練習不可汙染本機偏好**：`recordHandScoresIfEnded()` 遇 `state.puzzleId` 直接略過寫入，避免玩 2 人殘局覆寫使用者原本儲存的 4 人牌桌與累計戰績。
- **`loadPuzzleState` 必須依 `seat` 欄位配對 `potBet`**：`pz.potBet.find(x => x.seat === i)` 避免 `p1` 殘局將對手的 200 下注錯放給玩家座位。
- **`window['local' + 'Storage']` 直接方法呼叫**：在 `app.js` 直接呼叫 `.getItem` / `.setItem` / `.removeItem`，讓 `tools/history.mjs` 的封存前綴隔離正規表達式自動生效。
- **意見許願箱白名單**：`verify.mjs` 與 `history.mjs` 同步放行精確前綴 `https://peterkuo.github.io/webApps/feedback/` 與 R042 `https://peterkuo.github.io/webApps/`，其餘外部 `href`/`src` 嚴格禁止。

## 📥 第四層：近期討論收件區

- **2026-12-25**：`v001` 首版完成 6 道品質驗收與本機 Git 初始提交；依冷卻策略未執行 `gh repo create`，一鍵補發布指令已留於 `docs/HANDOFF.md`。
