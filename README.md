# Five-Card Stud Poker

Play free, casual virtual-chip Five-Card Stud Poker directly in your browser (2–5 seats): **Hong Kong / Taiwan 28-Card Stud (8–A, default)** and **Classic 52-Card Five-Card Stud (2–A)** with zero external dependencies, instant offline HTML, Lv.1–6 AI, live/dead card tracking, 10 classic puzzles, and Mental Poker SRA P2P.

- Live site (after publish): https://peterkuo.github.io/five-card-stud/
- Public app directory: https://peterkuo.github.io/webApps/
- Source code: https://github.com/peterkuo/five-card-stud
- License: [MIT License](./LICENSE)

> **Purely casual entertainment.** All chips are virtual with free rebuy at zero. No real money, no deposits, no cash-out, and no gambling links.

## Features

- **Two Classic Rulesets (1-click switch)**
  - **HK/TW 28-Card Stud (`hk28`, default):** Ranks `8, 9, 10, J, Q, K, A` × 4 suits (28 cards, up to 5 players). Configurable suit order (`♠ > ♥ > ♣ > ♦` or `♠ > ♥ > ♦ > ♣`), showdown suit tiebreak, optional `A-8-9-10-J` smallest straight, and optional `Flush > Full House` (short-deck style).
  - **Classic 52-Card Stud (`classic52`):** Full 52-card deck (`2–A`), `A-2-3-4-5` wheel, split pots on exact rank ties, and optional forced **Bring-in** by lowest upcard with Complete/Raise option.
- **Full Stud Mechanics:** Ante → 1 hole card + 1 upcard (2nd Street), then 3rd/4th/5th Street upcards with highest visible board acting first each street. Pot-Limit (exact WSOP `currentBet + pot + callAmt`), No-Limit, and Fixed-Limit structures, incomplete all-in raise (`raiseId`), multi-layer side pots, and uncalled bet refunds.
- **Live & Dead Card Matrix (`Cards` tab):** 4×7 (28-card) or 4×13 (52-card) grid highlighting your hole card, active opponents' upcards, folded dead cards, and showdown reveals.
- **Human-Ceiling AI (Lv.1–Lv.6) & Live Evaluation (`◎ Eval`):** Strictly zero-peek (`visibleState` only). Exact dead-card live outs, Bayesian range weighting from Lv.4+, upcard-lead pressure, equity %, pot odds %, and calibrated opponent win rate.
- **Pass & Play + Anti-Peek Curtain:** Mix 1–5 humans and AI on one device with a fullscreen handoff curtain that also hides the tracker matrix.
- **Online P2P (Host-Side Mental Poker SRA):** 257-bit safe-prime commutative encryption (`deckSize` 28 or 52) on the host for encrypted hole-card dealing, progressive public upcards, and showdown proof verification, paired with strict per-seat visibility isolation (`visibleState`), 4-character room codes + QR `<svg>`, up to 8 read-only spectators with down-card redaction, 90s reconnect window, and transparent host-delegated AI badge.
- **Undo / Forward Rule:** Against AI, `↶ Undo` is always accepted immediately. Between humans (Pass & Play or P2P), undo sends a consent request.
- **Records & 10 Classic Puzzles:** Save/download/paste-restore `STUD5-RECORD v1` hands and practice 10 curated scenarios (suit tiebreak, dead flush trap, live outs, A-8-9-10-J low straight, short-deck Flush > Full House, side pots, Bring-in, split pot).
- **18 Languages & Responsive Layout:** Desktop dual-pane (`1280×800`) and mobile full-viewport with 4 lightweight bottom tabs (`Table / Cards / Record / Eval`) and `0px` horizontal overflow (`390×844`). Four felt themes and 4-color suit mode.

## Add to Home Screen & Offline Use

- **iPhone / iPad (Safari):** Tap **Share → Add to Home Screen**, keep **Open as Web App** enabled, and tap **Add**. Installed mode checks for updates manually from **Help (`?`) → Check for updates and install**.
- **Android (Chrome):** Open menu **→ Install / Add to Home Screen** and launch from the new icon.
- **Portable Offline HTML:** Open **Help (`?`) → Download offline HTML** (or press `Ctrl+S` / `⌘S`) to save a single self-contained `five-card-stud.html` (excludes online-only scripts and `p2p-net.js`). Fixed version; never auto-updates.

## Privacy

- All preferences, virtual stacks, and cumulative scoreboards stay strictly in your browser storage.
- On the official GitHub Pages URL only (when online and visible), a single privacy-friendly GoatCounter page view is counted for `/five-card-stud/` without sending query parameters, fragments, room codes, or gameplay data. Local previews and `offline.html` send zero analytics requests.
- The Help footer includes a low-key link to the unified feedback box (`https://peterkuo.github.io/webApps/feedback/`), which only opens when you click it.

## Author

I write under the pen name **TaiOne**, which sounds like Taiwan. Hope you enjoy these free tools.

## Development & Verification

```sh
node tools/gen-icons.mjs          # regenerate PNG icons (180, 192, 512)
node tools/prepare-preview.mjs    # verify preview version and rebuild offline.html
node tools/preview.mjs 4173       # serve locally on http://127.0.0.1:4173
node tools/test-differential.mjs  # Gate 1: reference model differential tests
node tools/test-properties.mjs    # Gate 2: conservation, zero-peek & puzzle uniqueness
node tools/calibrate-levels.mjs   # Gate 3: duplicate seat-rotation Lv.1–Lv.6 calibration
node tools/test-mutation.mjs      # Gate 4: 12 isolated P0/P1 mutants
node tools/test-crypto-p2p.mjs    # Gate 5: SRA 28/52 + P2P adversarial tests
node --test tools/verify.mjs      # Gate 6a: static, 18 locales, offline & SW checks
node tools/test-e2e-edge.mjs      # Gate 6b: headless Edge dual-viewport & P2P E2E
```
