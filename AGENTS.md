# Five-Card Stud Poker (`five-card-stud`)｜專案規範

- **語系與命名**：專案代號 `five-card-stud`，英文顯示名稱 `Five-Card Stud Poker`，台灣繁中 `五張梭哈`，P2P 頻道前綴 `taione-fcs-`，牌譜格式 `STUD5-RECORD v1`。
- **憲法與共享規範**：遵守 `C:\projects\webApp\webapp-kit\docs\POKER-GAME-SPEC.md` 與 `KNOWLEDGE-POKER.md`（10 項強制核對清單齊備、無專案例外）。
- **開工順序**：先讀本檔 → `docs/HANDOFF.md` → `docs/KNOWLEDGE.md`，不主動讀取其他撲克專案。
- **靜態與發布守則**：
  - 禁用 `location.reload`（改用 `location.replace(location.href)`）、避開裸寫 `localStorage`（用 `window['local' + 'Storage']`）。
  - 禁用「重做」（統一用「前進」）、禁用「讓子」。
  - `offline.html` 排除 `site.js`、`download.js`、`versions.js`、`p2p-net.js`，並保留 R042 清單連結與全站意見許願箱白名單前綴。
  - 修改 `index.html`、`style.css` 或 JS 後，執行 `node tools/offline.mjs` 重建 `offline.html` 並跑完 6 道驗收。
- **常用指令**：
  - 預覽：`node tools/preview.mjs 4173`
  - 6 道驗收：`node tools/test-differential.mjs && node tools/test-properties.mjs && node tools/calibrate-levels.mjs --deals 300 && node tools/test-mutation.mjs && node tools/test-crypto-p2p.mjs && node --test tools/verify.mjs && node tools/test-e2e-edge.mjs`
  - 靜態健檢：`node ../webapp-kit/tools/stability-lint.mjs five-card-stud`
