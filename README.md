# Pyramid Solitaire Classic

- **Live site (after publish):** https://peterkuo.github.io/pyramid-solitaire/
- **Public directory:** https://peterkuo.github.io/webApps/
- **Source repository:** https://github.com/peterkuo/pyramid-solitaire

A minimalist, zero-dependency **Pyramid Solitaire** web app (one of the four classic single-player card games). Pair any two exposed cards summing to **13** (A=1 … J=11, Q=12, K=13) — or tap **K** to clear solo — and clear the entire 7-row pyramid.

## Features

- **Classic 7-row pyramid (28 face-up cards) + 24-card stock/waste**: A pyramid card unlocks only when both cards beneath it are cleared. Pair within the pyramid, between pyramid and stock top / waste top, or stock top + waste top.
- **Intuitive controls & phone-first ergonomics**: Tapping a card highlights every valid sum-13 partner; optional **One-Tap Auto-Pair** clears cards with a unique legal partner in a single tap. Zero horizontal overflow on 390×844 mobile portrait (`7` columns) with 3 bottom tabs (`Table / Record / Eval`).
- **Guaranteed Winning Deals & rule variants** (`☰ Mode`):
  - **Winning Deals** (default, solver-verified real Fisher-Yates shuffles: 80 pyramid seeds + 40 strict all-52 seeds) vs pure random shuffle.
  - **Victory goal**: Clear pyramid 28 cards (default) vs **Strict Clear All 52**.
  - **Stock passes**: 3 passes / 2 redeals (default), 1 pass challenge, or unlimited passes.
  - **Relaxed / Giza 1-slot Reserve** toggle.
  - Full-chain rule sync encoded in `#deal=...&r=...`, `#daily=...&r=...`, `#puzzle=...`, and `PYRAMID-RECORD v1`.
- **Unlimited free Undo & Forward** (`↶ Undo │ ↷ Forward`), clickable Move Record jump, and **Replay Deal**.
- **Fair Lv.1–Lv.6 Hint Engine & Memoized Solver (`◎ Eval`)**: Never peeks at unseen stock cards (remembers recycled stock order). Shows top-3 recommendations, legal pair count, deadlock alerts, optional full-deck solver check, and **▶ Play 1 Step**.
- **10 classic pairing-order puzzles**: Curated traps (e.g., *Double 6 Trap* where clearing the wrong 6 deadlocks immediately), shareable via URL + QR code.
- **Save / Load records & standalone QR Share**: Export/download `PYRAMID-RECORD v1` `.txt` or paste to restore and replay step by step.
- **4 eye-friendly felt themes + 4-color suit mode**, cumulative local stats (separate for Clear 28 vs All 52), **18 languages**, and **Ctrl+S / ⌘S** standalone offline HTML.

## Add to Home Screen

- **iPhone / iPad (Safari):** Tap **Share → Add to Home Screen → Add**.
- **Android (Chrome):** Tap the **⋮** menu and choose **Install** or **Add to Home screen**, then follow the prompts.

## Updates & Offline Use

- **Browser tabs & public directory:** Check for updates automatically when opened online.
- **Installed home screen app:** Uses manual updates via **?** → **Check for updates and install**; updates apply on next launch.
- **Downloaded `offline.html` (`Ctrl+S` / `⌘S`):** Completely self-contained and fixed to its downloaded version (no automatic updates, no external network calls).

## Privacy & Casual Play

- Purely free, casual entertainment with virtual points only — no real money, deposits, or wagering.
- Game preferences, statistics, and saved sessions stay locally in your browser.
- Public GitHub Pages views are counted anonymously with GoatCounter (`https://taione.goatcounter.com/count`) using the fixed path `/pyramid-solitaire/` only (no URL parameters, hashes, seeds, or offline visits).

## Author & License

I write under the pen name **TaiOne**, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

Licensed under the [MIT License](./LICENSE). © 2026 TaiOne.

## Development

```sh
node tools/offline.mjs
node tools/preview.mjs 4173
node --test tools/verify.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs --deals 80
node tools/test-mutation.mjs
node tools/test-record-share.mjs
node tools/test-e2e-edge.mjs
```
