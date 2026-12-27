# 專案交接 (`pyramid-solitaire`)

> 最後更新：2026-12-26
> 當前版號：`v002`（依 `docs/REVIEW.md` 完成 Top 3 與關鍵 Bug 修繕，已推送 `origin/main`）

## 目標與使用情境
- 撲克牌類家族第 21 款作品「金字塔接龍 (Pyramid Solitaire Classic)」：全球四大單人紙牌之一，28 張 7 層金字塔全正面朝上＋24 張牌庫／翻牌堆，點選兩張解鎖牌合 **13** 消除（**K** 單張直接消除）。
- 支援全裝置（手機直向 `390×844` 零溢出 7 列滿版＋底部 3 輕分頁；桌機 `1280×800` 單頁雙欄）。

## 使用者已確認的偏好、專案例外及原因
- **單人紙牌專案例外**（沿用 `solitaire` / `freecell` / `spider-solitaire` 核准範式，已記錄於 `AGENTS.md` 與 `docs/KNOWLEDGE.md`）：
  - 免除多人 AI 補位、同機防偷窺、線上 P2P 與 Mental Poker SRA 加密。
  - 改以「保證可解種子編號局（Winning Deals）＋每日挑戰連結與 QR 分享競速（同副牌比步數、分數與時間）」落實社交互動。
- **純休閒免費、零賭博邊界**：僅虛擬計分。
- **統一用語**：`↶ 悔棋 │ ↷ 前進`（禁用「重做」）；輔助評估開啟不稱「讓子」。
- **R042 ＋全站意見許願箱**：頂列純文字 `v001 by TaiOne`；「？」說明底部保留 `查看 TaiOne 的其他應用程式 ↗` 與低調 `回報問題／建議／敲碗` 連結（`offline.html` 保留並列入精確前綴白名單）。

## 檔案分工、資料保存、版本與快取機制
- `pyramid-core.js`：純規則核心（無 DOM）、7 層金字塔座標、變體規則編解碼（`r=p.2.w.0`）、保證可解種子池（80 pyramid + 40 all52）、10 題經典配對順序題庫、`PYRAMID-RECORD v1`（FNV-1a 校驗）。
- `pyramid-ai.js`：嚴格公平視野 `Lv.1–Lv.6` 提示引擎與記憶化 DFS 精確求解器（不偷窺未翻牌庫，記住已重翻牌庫順序）。
- `poker-cards.js` / `qr.js`：共用純 SVG 大角標四色撲克牌與離線 QR 產生器。
- `app.js`：UI 互動控制器（安全儲存包裝 `pyramid-solitaire:prefs:v1` / `stats:v1` / `state:v1`、單擊唯一目標自動配對、合法配對高亮、可點擊紀錄瞬跳、動態自適應 7 列幾何尺寸）。
- `locales.js`：18 語系（含 `feedbackLink` 翻譯；中文先判 `-hant`/`-hans` 再判地區）。
- `site.js` / `download.js` / `versions.js` / `sw.js`：瀏覽器與主畫面安裝版快取隔離、GoatCounter（`/pyramid-solitaire/`）、`Ctrl+S`/`⌘S` 離線下載、歷史版本隨選讀取。

## 單檔離線版產生與驗收、授權和素材來源
- `node tools/offline.mjs` 產出零外部依賴 `offline.html`（含完整 MIT `LICENSE`、`version.js`、R042 與 `feedbackLink` 精確白名單）。
- 圖示 `icons/app-{180,192,512}.png` 由 `tools/gen-icons.mjs` 原創生成。
- 授權：MIT License © 2026 TaiOne。

## 本次更新的通用偏好與範本同步狀態
- 已完整對齊最新 `webapp-kit` 規範（含「全站統一意見與許願箱入口」新規定與 `stability-lint` / `stability-smoke` 檢查）。

## 共用 webApps.html 與 GitHub 公開 webApps 目錄各自的登記及驗收狀態
- Local `webApps.html`：待冷卻期統一發布流程登記／刷新。
- GitHub 公開 `webApps` 目錄：尚未建立遠端儲存庫與發布，待補建倉後透過 `publish-app.mjs` 投遞或同步。

## 本機預覽、測試、建置及發布指令
```powershell
cd C:\projects\webApp\pyramid-solitaire
node tools/offline.mjs
node tools/preview.mjs 4173
node --test tools/verify.mjs
node ..\webapp-kit\tools\stability-lint.mjs pyramid-solitaire
node ..\webapp-kit\tools\stability-smoke.mjs pyramid-solitaire --no-slot
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs --deals 80
node tools/test-mutation.mjs
node tools/test-record-share.mjs
node tools/test-e2e-edge.mjs
```

### 一鍵補發布指令（待 GitHub 建倉冷卻期結束後由總控窗口執行）
```powershell
cd C:\projects\webApp\pyramid-solitaire
gh repo create peterkuo/pyramid-solitaire --public --source=. --remote=origin --push
gh api -X POST repos/peterkuo/pyramid-solitaire/pages -f "source[branch]=main" -f "source[path]=/"
gh repo edit peterkuo/pyramid-solitaire --description "Classic Pyramid Solitaire — pair to 13, winning deals, daily QR race, Lv.1–6 fair solver hints, 10 puzzles, 18 languages, offline HTML." --homepage "https://peterkuo.github.io/pyramid-solitaire/"
# 等待 Pages 部署完成後，從 C:\projects\webApp 執行公開目錄同步：
cd C:\projects\webApp
node .\webapp-kit\tools\publish-app.mjs pyramid-solitaire --sync --queue
# 並補登 Local 測試清單：
cd C:\projects\webApp\webapp-kit
node tools/catalog.mjs --add pyramid-solitaire "金字塔接龍"
node tools/catalog.mjs --refresh
```

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 預期儲存庫：`https://github.com/peterkuo/pyramid-solitaire`（**尚未建立**）
- 本機分支：`main`（已完成初始提交，工作區乾淨）
- 預期 Pages 來源：`main` 根目錄
- 預期正式網址：`https://peterkuo.github.io/pyramid-solitaire/`

## 如何查核線上版本與本機待發布內容
- 尚未推送至 GitHub；本機待發布版本為 `v001`。

## 統計、搜尋驗證及索引狀態
- GoatCounter 端點已內建（`https://taione.goatcounter.com/count`，固定路徑 `/pyramid-solitaire/`，模擬驗證通過；待上線實測）。
- Search Console 與主站 Sitemap：待首次上線並同步 `webApps` 後觸發。

## 已測項目與結果、實機待測項目
- **已測全過（詳見 `AUDIT_REPORT.md`）**：Gate 1 差分（85,669 次檢查）、Gate 2 不變量／題庫陷阱／零偷窺隔離（210 次）、Gate 3 L1–L6 校準（`18.8%→90.0%`，L6 P95 `0.37ms`）、Gate 4 定向突變（`12/12 KILLED`）、Gate 5 種子／每日／牌譜／分享、Gate 6a `verify.mjs`（`16/16`）、Gate 6b `stability-lint`（`0/0`）、Gate 6c `stability-smoke`（`5/5`）、Gate 6d Edge CDP 雙視窗 E2E（桌機／手機 `0px` 溢出、`7cols=49px`、`pz10` 通關、QR `<svg>`、`reserve`/`de`/`ar`/離線全過、`0` error）。
- **待實機與線上驗證**：iPhone/iPad Safari 與 Android Chrome 實體觸控／加入主畫面／安全區、線上 Pages 部署、GoatCounter 實送、公開目錄同步與手機掃正式 QR。

## 已知限制與下一步
- 無阻礙項；冷卻期解除後執行上方一鍵補發布指令即可上線並同步 `webApps`。

## 補推與公開上架紀錄（2026-12-26）
- **GitHub 儲存庫**：[peterkuo/pyramid-solitaire](https://github.com/peterkuo/pyramid-solitaire)（public，`main`）
- **正式網址 / Pages**：[https://peterkuo.github.io/pyramid-solitaire/](https://peterkuo.github.io/pyramid-solitaire/)（`main` / `/` 已啟用）
- **交付版本**：`v001`（程式提交 `a3ec8bb05179841b27ffc412ff3f64a14b8861d9`，純交接紀錄不升版）
- **公開目錄佇列**：已投遞進 `webapp-kit` `directory-queue`，待全批補推完成後合批同步至 `webApps`。

## 七點式靜態審查與 1,000 局無頭壓測（2026-12-26）
- **單人紙牌範圍**：依核准專案例外，P2P 多人項目略過，聚焦核心狀態機、公平視野過濾（`getVisibleState`）、序列化／重連還原與 `app.js` 統計鎖定。
- **最小局部 Diff 修復（7 處）**：
  1. `pyramid-core.js` `slotCard` / `slotOrder`：加上 `/^p(?:0|[1-9]\d?)$/` 正規檢查，杜絕 `'p'`（`Number('') === 0`）、`'p00'`、`'p 0'` 等別名穿透並繞過 `a === b`。
  2. `pyramid-core.js` `getVisibleState`：歸零 `s.seed = 0`，避免過濾快照殘留牌組種子側通道。
  3. `pyramid-core.js` `resolveDealSeed` / `exportRecord` / `importRecord`：阻擋 `boolean` 與 `Infinity` 等非有限數值穿透。
  4. `pyramid-ai.js` `stateKey`：`redeals < 0`（無限重翻）固定鍵值為 `'inf'`，避免記憶化因遞增 `redealsUsed` 失效。
  5. `app.js` `restoreSessionSnapshot`：修正 `idx: 0` 被 `Number(snap.idx) || ...` 覆寫回終局之錯誤，並限定 `mode`、排除布林與越界 `seed`、防 `Infinity` 秒數。
  6. `app.js` `ioImportBtn`：匯入牌譜同步 `gameRecorded = Boolean(curState()?.won)`（防漏計／重複計勝）並補呼叫 `saveSessionSnapshot()`。
  7. `app.js` `sanitizeBucket` / `ioDownloadBtn` / `cleanup()`：消毒損毀統計數值、下載後釋放 `ObjectURL`，並於 `pagehide`/`pageshow` 集中清理／恢復計時器。
- **驗證結果（全 0 error）**：
  - `node tools/offline.mjs`：已重建 `offline.html`
  - `node tools/state-test.mjs`：`PASS: [pyramid-solitaire] 1000 games, 0 errors`（涵蓋 10% 重複 `reqId` 冪等、10% 舊 `seq` 亂序丟棄、5% `controllerEpoch` 切換、每 5 步 JSON 序列化往返與 `getVisibleState` 零洩漏、52 張守恆與每 100 局記憶體穩定，外加 R1–R6 回歸斷言）
  - `node --test tools/verify.mjs`：`16/16 pass`
  - `node C:\projects\webApp\webapp-kit\tools\stability-lint.mjs C:\projects\webApp\pyramid-solitaire`：`0 error(s), 0 warn(s)`
  - `node tools/test-differential.mjs`：`85669 checks, 0 mismatches`
  - `node tools/test-properties.mjs`：`10/10 puzzles, 25 winning seeds, 210 zero-peek isolation checks OK`
  - `node tools/test-mutation.mjs`：`12/12 KILLED (100%)`
  - `node tools/test-record-share.mjs`：`PASS`
- **新增 KNOWN_BUGS 候選**：無（本次命中均對應既有 `#10`、`#13`、`#17`、`#20`、`#21`）。

## 依 `docs/REVIEW.md` 修繕紀錄（`v002`，2026-12-26）
- **P0 統計與防誤觸（R099）**：
  - 修復 `app.js` `recordOutcomeIfFinished()` 與新增 `recordAbandonIfInProgress()`：死局（`isDeadlock`）或中途主動開新局／重玩（`moves > 0 && !won`）皆正確計入 `played++` 並歸零 `streak`，消除勝率永久 100% 漏洞。
  - `#resetStatsBtn` 改為 3 秒兩段式確認（`.confirming`）；進行中（`moves >= 5`）按 `↺ New` 改為 3.5 秒兩段式確認並搭配 Top-Layer Toast（R098）提示。
- **P1 資訊架構重整與規則邊界修正（R100）**：
  - 將 `#levelSelect`（`Lv.1–6`）移出 `.topbar` 改置於 `◎ Eval` 面板標題列，手機 `.topbar` 恢復俐落單行。
  - 將 `#dailyBtn`（每日挑戰）與 `#puzzleBtn`（10 題經典謎題）移出 `Move Record` 標題列，升級至 `☰ Mode` 頂端雙捷徑卡；`Move Record` 僅留 `Replay Deal` 與 `Save / Load`。
  - 桌面端隱藏牌桌底欄重複的 `Undo` / `New`，手機端保留並放大 `.felt-btn` 至 `min-height: 44px`；移除 `#modeDialog` 與 `#helpDialog` 重複的外觀設定表單。
  - 修正 `#dealJumpBtn` 不再永久篡改 `prefs.rules.dealMode`、`dealCursor` 持久化，以及 `1 pass` 下不誤標為 `Winning`（改標 `Unverified`）。
- **P2 手感與視覺打磨**：
  - 補齊鍵盤快捷鍵（`Space`/`D` 抽牌或重翻、`H` 提示、`Esc` 取消選牌／清除提示）、`#stockSlot` 牌庫疊層陰影、`linen` 主題鎖定牌對比與誤點微震提示、`#shareDialog` 一鍵「複製戰績文案」按鈕，並同步更新 `locales.js` 18 語系與重建 `offline.html`。
- **全套驗收（全過，0 error）**：`verify.mjs`（16/16）、`stability-lint`（0 error / 0 warn）、`stability-smoke`（5/5）、`state-test.mjs`（1000 games, 0 errors）、`test-differential.mjs`（85,669 checks）、`test-properties.mjs`（210 checks）、`test-record-share.mjs`、`test-mutation.mjs`（12/12 KILLED）、`test-e2e-edge.mjs`（桌機／手機 0px 溢出、7cols=49px、0 error）。

## 版面與互動新規範對齊（2026-12-27）
- **桌機 `>= 960px` 左側 100% 全滿屏大牌桌**：`style.css` 新增 `@media (min-width: 960px)` CSS Grid ＋ `.workspace { display: contents }`，將 `.topbar` 收進右側欄（`308px–344px`）最上方（零重複 DOM id，不影響手機頂列）；移除 `.pyramid-stage` `720px` 寬度上限，並將 `app.js` `updatePyramidGeometry()` 之 `cardW` 上限放寬至 `144px`（`dockW` 上限 `96px`，先定 dock 再重讀可用高度防止首幀裁切）。實測 `1280×800` 左側牌桌 `912×782` 頂部與 `.topbar` 對齊、`cardW=97px`、0px 溢出。
- **單人紙牌方位標示**：本專案為單人紙牌，依規範略過多人家別方位標示。
- **疊牌與空槽零遮擋（Pointer-Events Isolation）**：`.pyr-row`、`.pyr-row-flex`、`.pyr-slot`、`.pyr-slot-empty` 一律 `pointer-events: none`，空槽於 `app.js` 加上 `.is-empty` 並設 `z-index: 0`，僅 `.pyr-card-btn` 設 `pointer-events: auto`。於 `tools/test-e2e-edge.mjs` 新增 `document.elementFromPoint(x, y)` 驗證解鎖上層牌（`p14`）下半部可正確命中。
- **消滅偽按鈕 ＋ 結算彈窗 `×` 關閉鍵**：`#evalStatusTag` 由 `<span>` 改為可點擊切換的 `<button type="button" aria-pressed="...">`（共用 `toggleEval()`，更新樣式與無障礙狀態）；`#roundResult` 新增低調 RTL 安全之 `#resultDismissBtn`（`×`）與 `resultDismissed` 狀態旗標（亦支援 `Esc` 關閉，重render不彈回，新局／重玩／移動／悔棋／前進／匯入時重設），並隨 18 語系同步 `aria-label`。
- **重建與驗證結果（全過）**：`node tools/offline.mjs`、`node --test tools/verify.mjs`（16/16 pass）、`stability-lint`（0 error / 0 warn）、`node tools/test-e2e-edge.mjs`（桌機 `1280×800` `0px`／`pane=912x782`／`cardW=97px`／`topAligned`、`hitTest(p14)=OK`、`evalPillToggle=OK`、`resultDismiss=OK`、手機 `390×844` `0px`／`7cols=49px`、`errors=0`）。

## Wave 2 撲克規範收官對齊（`v004`｜2026-12-27）
- **註記**：純單人接龍，依指示不加 P2P 連線大廳或多人側欄；`.pyr-slot` 指標隔離已確認生效（`hitTest(p14)=OK`）。
- **對齊項目**：`R163` 綠絨桌校準護眼配色（6 色票＋自訂 `<input type="color">`＋深色 token 化＋`localStorage` 持久化）、`R095`（移除 `t()` 原始 key fallback）、`R100`（語系移入 `#helpDialog`）、`R105`/`R154`/`R168`（`#helpDialog` 置首＋移除 `querySelector('dialog[open]')`），重建 `offline.html`。
- **驗證結果**：`verify.mjs` 16/16、`test-differential`、`test-properties`、`test-record-share`、`test-e2e-edge`（含 R115 `setDownloadBehavior: deny`、R100/R163/R168 斷言）、`stability-lint` **0 error / 0 warn**、`stability-smoke` **8/8** 全數通過。
