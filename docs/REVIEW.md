# 產品評審團審查意見：`five-card-stud`

> 修繕進度：已於 v002 完成 Top 3 與關鍵 Bug 修繕
> 審閱日期：2026-12-26｜審閱模式：多觀點產品評審團（唯讀審閱，未修改任何程式碼）
> 綜合評分：**77 / 100**（🟡 75-89 堪用待打磨）｜美學 77 · 介面合理性 71 · 極簡 74 · 傳播 76 · 護城河 88
> 一句總評：核心 28/52 雙流派引擎與死牌 AI 極為紮實，卻被 P2P 套用自毀 Bug、評估欄噴出英文駝峰代碼、以及手機 29–40px 迷你按鈕拖累成半套精品。

---

## 1. 一句總評與五維短評

> **一句總評**：核心算牌引擎、28/52 雙流派規則與手機 0px 溢出排板展現極高工程硬實力，卻被「P2P 套用自毀 Bug、評估面板噴英文駝峰代碼、`29–40px` 手機迷你按鈕」拖累成半套精品。

| 評審維度 | 分數 | 一句短評 |
| --- | :---: | --- |
| 🎨 美學與視覺氣質 | **77** | 無印紙感底色與自製純 SVG 牌面克制耐看，但介面仍混用 `👑` Emoji，且墨綠主按鈕 `#raiseBetBtn` 陷在墨綠牌桌裡缺乏對比焦點。 |
| 🖐️ 互動與流程合理性 | **71** | 雙視窗與防偷窺遮罩邏輯紮實，但 `#modeDialog` 的「套用並開始」會直接毀掉 P2P 連線、手機高頻鈕全低於 44px，且「◎ 評估」爆出未翻譯的駝峰代碼。 |
| ✂️ 80/20 極簡克制 | **74** | 低頻規則與題庫成功收進對話框，但桌面右側預設停在初期空白的「紀錄」而非招牌「4×7 記牌矩陣」，且定額限注時仍亮著無效的快選下注鈕。 |
| 🚀 傳播與分享動能 | **76** | 具備獨立分享鍵、QR `<svg>`、規則／題庫深層連結與 `STUD5-RECORD v1` 牌譜，但 `?room=` 進房與對戰房大廳流程尚未打磨到一鍵開打。 |
| 🛡️ 差異化護城河 | **88** | 市面極少見同時做透「港台 28 張（8–A）＋歐美 52 張（2–A）」、精準扣死牌算活張出路、L1–L6 單調校準 AI 與 10 道梭哈經典殘局的作品。 |

---

## 2. 七問直擊

### 賣點是什麼？
**主打「港台經典 28 張（8–A）與歐美 52 張（2–A）五張梭哈雙流派練功房」**：受眾是想單機對練高階 AI、練習「讀對方明牌＋扣死牌算活張（Live/Dead Outs）」的華人梭哈與美式 Stud 玩家，以及想無廣告、免下載、用純虛擬籌碼零壓力打牌或跑 10 道經典教學題的人。護城河明確且跟同家族德州撲克做出清楚區隔，但若只看首屏右側預設的「紀錄」欄，新玩家第一秒未必能感受到「算死牌」才是本作真正靈魂。

### 功能有達到宣稱嗎？（功能核實）
經核對 `README.md`、`docs/HANDOFF.md` 與 `stud-core.js`、`stud-ai.js`、`app.js`、`p2p-net.js`、`mental-poker.js` 實作：
- **核心規則與算牌引擎（紮實達標）**：`stud-core.js` 完整實作 WSOP Pot-Limit（`currentBet + pot + callAmt`）、不完全全下鎖加注（`raiseId`）、多層邊池與超額退還、`A-8-9-10-J` 最小順子、`Flush > Full House` 短牌切換、52 張 Bring-in 與 Complete、10 題無重複牌殘局與 `STUD5-RECORD v1` 匯入／匯出。
- **「Zero-trust Online P2P (Mental Poker SRA)」名實不符（過度宣稱）**：`app.js` 的 `startP2PRound()`（L1142–1182）只在**房主單機**呼叫 `MP.runFullProtocol()` 產生所有人的金鑰並解開全部暗底牌與牌堆，再透過 `broadcastP2PState()` 由房主直接發送 `fcs_state` 給訪客。遠端玩家並未持有自己的 SRA 私鑰或參與共同洗牌，本質上是「房主威權制＋本機 SRA 自證」，不應宣稱為 Zero-trust 多方零信任洗牌。
- **P2P 大廳嚴重邏輯 Bug（按主按鈕會自毀連線）**：在 `#modeDialog` 切到「線上對戰 P2P」按 `#createRoomBtn` 或 `#joinRoomBtn` 後，對話框**不會自動關閉**；若玩家順手點底部主強調鈕 `#applyModeBtn`（「套用並開始」），`app.js` L1565 執行 `ui.mode = ui.modalModeDraft === 'p2p' ? 'solo' : ui.modalModeDraft;` 並開新單機局——**當場把剛建好的 P2P 房間洗回單機**，且沒關閉舊 `ui.transport` 連線。
- **18 語系宣稱破功（評估面板大面積硬編碼英文與工程師字樣）**：`renderEval()`（`app.js` L770–815）把 `'Equity'`、`'vs Lv.'`、`'Pot Odds'`、`'Live / Dead Outs'`、`'Current Hand'`、`'EV (Call)'`、`'⚠ Visible opponent board already beats your hand!'` 全部寫死英文；最誇張的是對手威脅直接印出 `lbl.textContent = th.threat`（把原始駝峰變數名 `openTrips`、`openPair`、`flushThreat`、`highCard` 直接秀給玩家看！）。另外 `Max `、`Dead: `、`Bring-in`、`Ante`、`Refund`、` (Low)`、`Human / AI Lv.` 也全未走多語字典。
- **Redo 遇 AI 回合會卡死（狀態機漏接）**：`app.js` L1088 `executeForward()` 只呼叫 `renderAll()` 而沒呼叫 `handleTurnTransitions()`。若玩家在 AI 思考的 280ms 空檔按 `↷ 前進`（Undo 後再 Forward 回到 AI 回合），AI 計時器不會重啟，牌桌直接卡住不動。

### 操作方式、任務流程與介面配置合理且最佳化了嗎？
- **端到端主流程（「開打 → 下注 → 結算 → 分享／下一手」）**：首屏 1 秒可用（零登入牆／零教學遮罩），這點極佳；但切進 P2P 房流程斷裂：`?room=ABCD` 深層連結開啟 `#modeDialog`（`app.js` L1728）時只顯示 `#p2pLobbyBox` 卻沒切換 `#modeSegRow` 的 `.active` 樣式（視覺上仍亮著「單人 vs AI」），且房主按「建立房間」當下就立刻開始發牌給 AI，等真人朋友輸入房號進來時常常已經打到一半或被迫中途接手。
- **手機單手拇指熱區與防誤觸（不及格）**：`style.css` `:root` 宣告了 `--tap-min: 44px` 卻幾乎沒用到！實測 `<=959px` 手機版：快選下注鈕 `.q-btn` 只有 **`29px`**、底部功能條 `.mq-btn` 只有 **`30px`**、頂部 `.icon-btn` **`34px`**、主操作 `.act-btn`（棄牌／過牌／下注）僅 **`38px`**、分頁 `.tab-btn` **`40px`**。更危險的是 `↺ 新局`（`#mNewBtn`，`30px`）就緊貼在 `過牌/跟注` 正下方，無確認窗也無法 Undo（`startNewHand()` 會直接清空 `undoStack`），單手拇指一滑就整局報銷。
- **限注情境控件狀態失準**：選 `Classic 52`（預設 Fixed-Limit）時，滑桿停用了，但上方 `.quick-bet-row`（`1/3`、`½ 底池`、`底池`、`All-In`）**仍保持可點擊**（`app.js` L543 只檢查 `canBet || canRaise`），按下去數字完全不會動；而在預設 `Pot-Limit`（28 張）時，手上有 1000 籌碼、底池上限只能加到 120，`#betAllInBtn` 卻依然標示「All-In」（按下去只會填 120），容易誤導玩家。
- **桌面鍵盤流缺席**：`app.js` L1697 全域鍵盤只監聽 `?` 鍵，缺乏撲克玩家習慣的單鍵快捷（`F` 棄牌、`C` 過牌/跟注、`R`/`B` 下注加注、`Z` 悔棋、`E` 開關評估）。
- **細節冗餘**：`#rebuyBtn`（免費補碼）只在 `state.ended && p.stack <= 0` 時顯示於 `.self-zone`，但此時全螢幕結算遮罩 `#handResult`（`z-index: 20`）正蓋住整個牌桌，玩家得先點「復盤」才能看到按鈕；更何況點「下一手」本身就會自動免費補滿籌碼。

### KISS 了嗎？最簡了嗎？
- **優點**：把規則變體、10 題殘局、牌譜匯出入與說明都放進 `<dialog>`，桌面維持「左桌右板」、手機切換「4 輕分頁＋雙欄不重疊對手工整格」，架構清晰、5 秒內看得出怎麼出牌。
- **可再減法處**：
  1. 手機 `.self-zone` 垂直堆了「玩家資訊＋5 張牌＋圖例＋4 顆快選鈕＋滑桿與數字框＋3 顆主動作鈕＋4 顆快捷工具鈕」共 6 層，壓縮了上方 4 位對手的顯示空間；Fixed-Limit 時整排快選鈕＋滑桿應直接收折，還給牌桌呼吸感。
  2. 頂部右側 `#modeBadge` 在桌機顯示、手機隱藏，而牌桌左上角又有 `#ruleTag`、`#handTag`、`#streetTag`、`#limitTag` 四顆膠囊，資訊標籤略顯細碎。
  3. 桌面右側欄預設停在 `Record`（開局只見兩行 `ANTE 10`），卻把最具教育感與特色的 `Cards`（4×7 活張死牌矩陣）藏在後方。

### 有更好的做法嗎？
1. **桌面右側預設顯示「記牌矩陣（Cards）」，把行動紀錄壓成牌桌底部或折疊條**：讓玩家開局第一眼就看到 4×7 牌面隨發牌與棄牌即時變灰劃線（`seen-dead`），這才是五張梭哈最迷人的視覺記憶點。
2. **P2P 改為「房主等候大廳 → 齊人點開局」且不與「單機套用」混在同一顆主按鈕**：選 `Online P2P` 時隱藏底部「套用並開始」，只留「建立房間 / 加入房間 / 觀戰」，進房後自動收合彈窗並在牌桌上方給一條極簡房間狀態列（房號＋複製邀請＋開局／離房）。
3. **手機端把「新局」移出主操作熱區**：`↺ 新局` 收進 `☰ 模式` 或改為需要「長按／二次確認」或放在頂列，底部只留高頻安全的 `↶ 悔棋`、`◎ 評估` 與 `☰ 模式`，並將主要出牌鈕拉高至 `≥44px`。

---

## 3. 六大評審犀利點評

- **🎨 美學與視覺總監**：整體米白和紙配松針綠非常有無印良品氣質，`poker-cards.js` 的幾何宮廷牌與 4 色花色也極乾淨；但拜託把牌桌與 `self-zone` 上的 `👑` Emoji 換成細線條 SVG 皇冠，並且別再讓 `#raiseBetBtn` 用和牌桌底色幾乎同色相的 `#38574a`（墨綠配墨綠），改用溫潤琥珀金或象牙白高對比主色，視覺焦點立刻跳出來。
- **🖐️ 互動／流程與介面合理性審查員**：`applyModeBtn` 會把剛開好的 P2P 房直接洗回 Solo、AI 回合按 Undo 再 Forward 會卡死、手機最常按的 `1/3 / ½ / Pot` 只有 29px 高、`↺ 新局` 就埋在拇指正下方一碰就清掉整手牌——這四個都是真實會惹毛玩家的硬傷，修完手感至少提升兩檔。
- **✂️ 80/20 減法極簡師**：Fixed-Limit 還在畫 4 顆無效的百分比快選鈕與灰色滑桿，根本是視覺噪音；把定額模式下的滑桿列整個隱藏，再把躲在結算遮罩後面的冗余 `#rebuyBtn` 拿掉，介面立刻清爽 20%。
- **🚀 病毒傳播與分享顧問**：有 QR `<svg>`、規則網址參數、10 道殘局深層連結和 `STUD5-RECORD v1` 是很好的傳播骨架，但對朋友丟 `?room=ABCD` 連結卻打開一個還亮著「單人 vs AI」的彈窗、房主建立房間還得手動關彈窗（還不能按「套用」否則斷線），會直接折損多人拉新轉換率。
- **😈 魔鬼代言人**：代碼明明寫的是「房主本地產牌並發送 `visibleState`」，文件與介面卻高喊「Zero-trust Mental Poker SRA」，懂密碼學的玩家打開 `app.js` 第 1146 行就會吐槽；另外號稱支援 18 國語言，點開 `◎ 評估` 卻在玩家面前直接印出 `flushThreat`、`openPair` 這種工程師駝峰變數名，這不是偷懶是什麼？
- **🎯 領域／目標族群專家**：老實說，核心規則和 AI 我打超高分——28 張同花比葫蘆稀有的短牌逆轉開關、`A-8-9-10-J` 最小順、5th Street 明牌已被對手壓死就絕不跟注、以及準確扣除棄牌死牌出路（Dead Outs），確實是懂五張梭哈的專家手筆。唯獨 Pot-Limit 時「All-In」鈕按下去其實只下到 Pot Max，對老賭客來說詞不達意，應該改顯示 `Max`。

> **⚔️ 評審衝突標記**：**✂️ 極簡師**主張把手機「快捷下注 4 顆鈕」縮減甚至折疊以換取 `≥44px` 拇指空間與牌桌留白；**🎯 領域專家**反對在 Pot-Limit / No-Limit 拿掉 `1/3`、`½ 底池`、`底池` 預設鈕（這對梭哈計算底池賠率與快速下注至關重要）。**折衷解法**：僅在 Fixed-Limit 隱藏整組快選與滑桿，在 PL/NL 保留 4 顆快選鈕但拉高至 `38–44px`、減少一層冗餘圖例文字，並將 `↺ 新局` 移出底部熱區。

---

## 4. 🏆 Top 3 最該改的高槓桿升級建議

1. **修好 P2P 模式切換自毀 Bug 與「◎ 評估」全多語／去駝峰字串（投入小 × 體感翻倍）**
   - **具體位置與改法**：
     - `app.js` `#applyModeBtn`（L1564）：當 `ui.modalModeDraft === 'p2p'` 時應隱藏 `#applyModeBtn`（或將文案改為「關閉」），避免玩家在 `#modeDialog` 建房／進房後誤觸「套用並開始」把 P2P 洗回 `solo`；`connectP2P` 進房就緒後可提供一鍵「回到牌桌」，且 `checkDeepLinks()`（L1728）偵測 `?room=` 時要同步切換 `#modeSegRow` 的 `.active` 狀態。
     - `app.js` `renderEval()`（L770–815）、`renderAll()`（L859, L889）、`actionLabel()`（L369）：將 `Equity`、`Pot Odds`、`Live / Dead Outs`、`EV (Call)`、`⚠ Visible opponent board already beats your hand!`、`Max`、`Dead:` 全部接入 `locales.js`；把 `th.threat`（`openTrips` / `openPair` / `flushThreat` / `aceHigh` / `highCard`）透過 `t('threat_' + th.threat)` 轉成白話中文（如「明對子威脅」「潛在同花」）絕不裸露駝峰字樣。
     - 順手在 `executeForward()`（L1088）改呼叫 `handleTurnTransitions()` 並加「正在思考」狀態防護，根治 Redo 卡死。

2. **落實手機 `≥44px` 拇指熱區、隔離「↺ 新局」防誤觸，並提升主行動鈕對比度（投入小 × 每日手牌爽度大增）**
   - **具體位置與改法**：
     - `style.css` `@media (max-width: 959px)`：將 `.act-btn`（`#foldBtn`、`#callCheckBtn`、`#raiseBetBtn`）與 `.tab-btn` 拉高至 `min-height: 44px`，`.q-btn` 拉高至 `36–40px`、`.icon-btn` 升至 `40–44px`（實踐 `:root` 的 `--tap-min: 44px`）。
     - `#mNewBtn`（`.mobile-quick-bar`）：移出緊貼主操作按鈕的熱區（改放進頂部或 `☰ 模式` 內，或對進行中的手牌加上二次確認／允許 Undo 還原），避免單手誤觸整局歸零。
     - `.act-btn.primary`（`#raiseBetBtn`）：從與牌桌撞色的墨綠 `#38574a` 改為高辨識度暖琥珀金（如 `#d9a441` 配深墨字 `#1f1b15`），讓「棄牌 / 跟注 / 下注」三按鈕中只保留 1 個強烈視覺焦點。

3. **去 Emoji 換純 SVG 皇冠、預設亮出「記牌矩陣」，並修正限注按鈕與文字（投入小 × 質感與專業度跳級）**
   - **具體位置與改法**：
     - 將 `index.html`（`#selfLeaderBadge`）與 `app.js`（`renderSeats`、`turnBanner`）中的 `👑` Emoji 換成精簡單色內聯 `<svg>` 皇冠圖示，對齊全站無印日用品視覺紀律。
     - `index.html` `#paneSide` 預設 `data-side-tab="tracker"`（同步讓 `#sideTabTracker` 初始為 `active`），讓桌面玩家一打開就看到招牌 4×7 活張死牌矩陣。
     - `app.js` `renderActionButtons()`：當 `legal.isFixedLimit` 為真時直接隱藏 `.quick-bet-row` 與 `.slider-row`；當 `legal.isPotLimit && legal.allInTo > legal.maxTo` 時將 `#betAllInBtn` 文案動態切為 `Max`（而非誤導人的 `All-In`）。

---

## 5. 💎 最值得保留、千萬別改壞的原亮點

- **手機 390×844「雙欄工整對手網格＋`compact: true` 超清 SVG 牌面」**：放棄手機硬塞橢圓桌的執念，改用 2 欄網格搭配 `25×36px` 大角標純 SVG 牌面與暗／明牌分隔線，讓 4 位對手共 20 張牌在窄螢幕 `0px` 溢出且一秒讀清，這是極高明的響應式取捨，千萬別改回迷你橢圓。
- **28 張／52 張同引擎算牌與「扣死牌」教學力**：`stud-core.js` 的 `HK28` 28 張規則開關（花色大小切換、`A-8-9-10-J`、短牌同花大於葫蘆）加上 `stud-ai.js` 會真實扣除所有棄牌者明牌（`deadCards`）重算 `liveOuts` 與 L1–L6 複式輪換校準（L6 P95 僅 `0.3ms`），以及 10 道殘局自動保護不覆寫本機戰績（`if (state.puzzleId) return;`），是本作最硬核的護城河。
- **單機與傳閱防偷窺閉環**：電腦隨時同意悔棋、Pass & Play 全螢幕防偷窺遮罩連同 `#trackerMatrix` 暗牌一併遮蔽，以及 `visibleState` 嚴格隔離暗牌與未發牌庫。

---

## 6. 📋 給開發窗口的討論起手式（精準改版指令）

> 請針對 `five-card-stud` 進行「UX 修復與介面打磨」小改版（不更動核心 `stud-core.js` 算牌引擎與既有 6 道驗收架構）：
> 1. **修除 P2P 與 Redo 狀態機缺陷**：在 `app.js` 修正 `#modeDialog` 切至 `Online P2P` 時 `#applyModeBtn` 會把房間洗回 `solo` 的問題（P2P 分頁隱藏「套用並開始」或提供獨立「關閉／返回牌桌」按鈕），修復 `?room=` 深層連結未同步高亮 P2P 分段鈕、`executeForward()` 未呼叫 `handleTurnTransitions()` 導致 AI 回合卡死，並將介面／文件文案的 SRA 描述精準調整為「房主端 SRA 28/52 加密驗牌＋防偷窺視野隔離」（避免過度宣稱多方零信任）。
> 2. **清光 `◎ 評估` 英文與駝峰代碼**：將 `app.js` `renderEval()`、`actionLabel()`、`renderAll()` 內的 `Equity / Pot Odds / Live / Dead Outs / EV (Call) / Max / Dead` 及 `th.threat`（`openPair`、`flushThreat` 等）全部接上 `locales.js` 18 語系字典。
> 3. **手機拇指熱區與防誤觸升級**：在 `style.css` 手機斷點將 `.act-btn` 與 `.tab-btn` 拉高至 `≥44px`、`.q-btn` 拉高至 `38px`；把易誤觸的 `#mNewBtn`（↺ 新局）移離底部主動作正下方或加入進行中確認；替 `#raiseBetBtn`（`.act-btn.primary`）換上與綠絨桌高對比的單一強調色（如暖金配深字），並將 UI 的 `👑` Emoji 改為單色 SVG 圖示。
> 4. **順手細節優化**：桌面右側欄預設開啟「記牌（`tracker`）」頁籤；`Fixed-Limit` 隱藏無效的 `.quick-bet-row` 與 `.slider-row`、`Pot-Limit` 封頂時 `#betAllInBtn` 顯示 `Max`；為桌面版補上單鍵快捷（`F/C/R/Z/E`）。改完請重跑 6 道驗收與雙視窗 E2E 確認零回歸。
