# Five-Card Stud Poker (`five-card-stud`)｜v001 品質驗收報告（AUDIT_REPORT）

- 驗收日期：2026-12-25
- 版本：`v001`（純虛擬籌碼休閒娛樂，零外部 CDN，18 語系）
- 狀態：**全部 6 道品質驗收 ＋ `stability-lint` 通過（本機 Git 提交，待冷卻期結束補建倉發布）**

## 總覽表

| 閘門 | 指令 | 結果 | 關鍵證據 |
| --- | --- | --- | --- |
| 靜態健檢 | `node ../webapp-kit/tools/stability-lint.mjs five-card-stud` | **PASS** | `0 error(s), 0 warn(s)` |
| Gate 1：獨立 Reference Model 差分測試 | `node tools/test-differential.mjs` | **PASS** | 2,400 組隨機五張比牌（`hk28-std`/`hk28-shdc`/`hk28-f>fh`/`classic52`）全數一致；`A-8-9-10-J`、同花>葫蘆（`K-high flush > A-A-A-K-K`）、花色排序切換、WSOP 底池限注、Bring-in Complete、不足額全下退還 900、50 局 `STUD5-RECORD v1` 往返還原全過 |
| Gate 2：Property-Based 不變量與視野隔離 | `node tools/test-properties.mjs` | **PASS** | 10 題經典殘局零重複牌且符合各自牌組；120 局（2～5 人、28/52 張、PL/NL/FL）牌堆與籌碼嚴格守恆、`visibleState` 零暗牌/牌庫洩漏、死牌正確收錄、無 `-0` 籌碼、終局鎖定 |
| Gate 3：AI Lv.1–Lv.6 複式校準 | `node tools/calibrate-levels.mjs --deals 300` | **PASS** | 300 組複式輪換（3,600 手），**5/5 單調遞增**：L2vL1 `+36.3`、L3vL2 `+77.5`、L4vL3 `+8.3`、L5vL4 `+35.4`、L6vL5 `+26.0`、L6vL1 **`+323.7 BB/100`**，`illegal=0`，P95：`[L1=0.0ms, L2=0.0ms, L3=0.1ms, L4=0.1ms, L5=0.1ms, L6=0.3ms]` |
| Gate 4：隔離環境定向 Mutation Testing | `node tools/test-mutation.mjs` | **PASS** | **12/12 KILLED (100%)**（含 A-8-9-10-J、Flush>FH、花色決勝、A-2-3-4-5、PL 公式、牌庫/暗牌隔離、死牌、超額退還、Bring-in、SRA 私鑰與 P2P 觀戰過濾） |
| Gate 5：Mental Poker SRA 與 P2P 對抗 | `node tools/test-crypto-p2p.mjs` | **PASS** | 257-bit SRA `deckSize=28`（5 人）與 `deckSize=52`（4 人）Mode A+B 全流程驗牌通過；4 種竄改攻擊（假質數、洗牌重複、偽造金鑰、換鎖對調）全拒；離開交接金鑰束；觀戰過濾與 `Array.isArray` 畸形封包防護通過 |
| Gate 6a：靜態／語系／離線／SW | `node --test tools/verify.mjs` | **PASS** | **16/16 pass**：18 語系完整、零重複 ID、憲法禁用詞防護、`offline.html` 排除 `p2p-net.js` 真實特徵並保留意見許願箱白名單、`sw.js` 離線快取一致、GoatCounter 隱私隔離、歷史封存驗證、QR 呼叫檢查、JS 語法檢查 |
| Gate 6b：無頭 Edge 雙視窗 E2E | `node tools/test-e2e-edge.mjs` | **PASS** | 桌機 `1280×800` 0px 溢出、手機 `390×844` 0px 溢出（含 4 底部輕分頁保留下注額與 `de`/`ar` 極端語系）、4×7（28 張）與 4×13（52 張）死牌矩陣、`◎ 評估` 自動切頁、QR `<svg>` `180×180` 渲染、總結/悔棋/前進/`STUD5-RECORD v1` 匯入匯出、Solo→Pass&Play 自動補真人、防偷窺遮罩同步隱藏記牌暗牌、雙分頁 `BroadcastChannel` P2P (`ST99`)、`file://` 開啟 `offline.html`、`errors=0` |

## 驗收期間發現並修復的缺陷

1. **題庫 `p2`/`p3`/`p6`/`p8` 缺第 3/4 位暗底牌**：補齊唯一無重複合法牌並由 Gate 2 全面驗證。
2. **Gate 4 M02 揭露 Flush>FH 測試盲點**：原測試 `A-K-Q-10-8` 同花與 `A-A-A-K-K` 葫蘆比較時被第 3 踢腳掩蓋，已補強為 `K-Q-J-9-8` 同花對 `A-A-A-K-K` 葫蘆並達成 12/12 KILLED。
3. **Gate 4 M09 揭露缺乏超額退還斷言**：補強 `refundUncalledBet`（大碼全下 1,000 對短碼 100 精確退還 900）測試案例後 M09 立即 KILLED。
4. **Gate 6b E2E 揭露 `loadPuzzleState` 索引順序錯位**：`p1` 殘局 `potBet` 陣列首項為 `seat: 1`，已改為 `pz.potBet.find(x => x.seat === i)` 精確映射。
5. **Gate 6b E2E 揭露完成殘局汙染本機儲存偏好**：練習題結算時原會覆寫使用者儲存的 `rules.playerCount` 與戰績，已於 `recordHandScoresIfEnded()` 加入 `if (state.puzzleId) return;` 保護。

## 尚待實機驗證項目

- iOS Safari / Android Chrome 實機加入主畫面、手動更新流程、安全區留白與實際觸控手感。
- 跨網段真實 PeerJS Cloud WebRTC 雙機連線與斷線 90 秒重連視窗（目前驗證範圍為同瀏覽器雙分頁 `BroadcastChannel` 與單元對抗測試）。
- 首次公開發布後的 GoatCounter 正式站入帳與 `webApps` 公開目錄同步。
