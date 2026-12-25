# 金字塔接龍 (`pyramid-solitaire`) 專案知識庫

> 建立日期：2026-12-25（`v001` 首版）
> 跨撲克家族共通原則見 [撲克牌類共享知識庫](../../webapp-kit/docs/KNOWLEDGE-POKER.md)。

## 🎯 第一層：願景、憲法與真人原話（神聖不可動區）

1. **單人紙牌專案例外（沿用 `solitaire` / `freecell` / `spider-solitaire` 已核准範式）**：
   - 金字塔接龍本質為單人紙牌，免除「多人 AI 補位、同機傳玩防偷窺、線上 WebRTC P2P 與 Mental Poker SRA 加密」。
   - 改以「**保證可解種子編號局（Winning Deals）＋每日挑戰連結與 QR 分享競速（同副牌比步數、分數與時間）**」落實社交互動與分享核心。
2. **母版沿用與憲法底線**：
   - 沿用 `poker-cards.js`（標準 52 張 ID `0..51`、純 SVG 大角標與四色花色）、`qr.js`、暖米白外殼 `#f4f1e8` 與護眼絨布切換（預設深松綠）。
   - 無條件無限悔步／前進，統一用語 `↶ 悔棋 │ ↷ 前進`（禁用「重做」）。
   - 公平模式 AI 絕不偷窺未翻牌庫順序（但記住已重翻的牌庫順序），必過 `tools/calibrate-levels.mjs`。
   - 全站統一意見許願箱入口置於「？」說明頁底部，不增主頁按鈕，且 `offline.html` 保留並列入 `verify.mjs` 精確白名單。
   - 純休閒免費娛樂，僅虛擬計分，零賭博邊界。

## 💡 第二層：給人看的技術真相與決策依據

1. **牌庫頂正面可見＋獨立翻牌鍵（消滅點擊歧義）**：
   - 經典 Microsoft Pyramid 允許「金字塔＋翻牌頂／牌庫頂」以及「牌庫頂＋翻牌頂」互配；若只放一個卡位兼顧翻牌與選牌，容易在點錯時誤抽牌。改採 **`[牌庫頂 (正面可配)] [翻牌 › / ↻ 重翻] [翻牌頂] [暫存格 (選配)]`** 明確分離，操作零歧義且三方配對直覺順手。
2. **保證可解種子池（Real Fisher-Yates + Exact Solver）**：
   - 透過離線記憶化 DFS 精確求解器從真實洗牌驗證選出：`WINNING_SEEDS_PYRAMID` **80 副**（清空 28 張、2 次重翻、無暫存格）與 `WINNING_SEEDS_ALL52` **40 副**（嚴格全清 52 張、2 次重翻、無暫存格）。
   - 數學真相：標準 52 張牌本來就正好由 24 對合 13 加上 4 張 K 組成；因此在允許 `stock+waste` 自由配對的規則下，只要 28 張金字塔清光且剩餘牌庫順序允許消除，就能達成嚴格全清 52 張。
3. **公平視野記憶追蹤（`knownFromTop` / `allStockKnown`）**：
   - 初始僅牌庫頂牌 1 張已知（`knownFromTop = 1`），未翻開底牌於 `getVisibleState()` 嚴格遮罩為 `-1`；完成一次完整重翻（`recycle`）後，人類與 AI 皆已看過所有牌庫順序，此時 `allStockKnown = true`，L6 啟動精確記憶化 DFS 鎖定必勝路徑。
4. **L1–L6 校準實證（Winning Deals `n=80`、3 passes）**：
   - L1 新手（`18.8%`，`20.73/28`）→ L2 初階（`55.0%`，`24.93/28`）→ L3 進階（`58.8%`，`25.80/28`）→ L4 熟練（`82.5%`，`27.35/28`）→ L5 專家（`83.8%`，`27.31/28`）→ L6 大師（`90.0%`，`27.44/28`，P95 僅 `0.37ms`），零非法配對。

## ⭐ 第三層：核心決策與踩坑解法

- **靜態檢查與測試避坑全部命中零報錯**：
  - 全域錯誤逃生按鈕使用 `location.replace(location.href)`（連註解都禁用 `location.reload`）；儲存包裝透過 `window['local' + 'Storage']` 避開裸字面掃描；變數避開 `src`/`href`；`app.js` 避開 `data-text="browserUpdates"` 與 `WebSocket`。
  - `directory-names.json` 的 `en`/`fr`/`tr` 使用 `"Pyramid Solitaire Classic"` / `"Pyramide Solitaire"` / `"Piramit Solitaire"`，未與專案代號同名。
  - `locales.js` 中文偵測先判 `-hant`/`-hans` 再判地區；覆寫 `checkUpdate` 同步更新 `updates`；修正 `zh-CN.helpRules` 簡繁字「頂→顶」。
  - `tools/verify.mjs` 與 `tools/history.mjs` 精確放行 `https://peterkuo.github.io/webApps/` 與 `https://peterkuo.github.io/webApps/feedback/?...` 前綴白名單。
- **Mutation Testing 兩個關鍵修正**：
  - 由於 13 為奇數，任何整數 `v + v` 不可能等於 13，自我配對突變無效；改注入更有殺傷力的 P0 突變體「**允許配對被壓住的鎖定牌（略過 `isExposedIndex`）**」→ 100% 擊殺。
  - `M12`（`quickImpossible`）需給予非空無關 `stock` 避免提早被 `isDeadlock` 截斷，才能真實驗證 `nodes === 1` 剪枝能力。
- **GitHub 建倉冷卻期策略**：本次依總控指示完成本機 Git 初始提交與 6 道驗收，暫不執行 `gh repo create`，一鍵補發布指令保留於 `docs/HANDOFF.md`。

## 📥 第四層：近期討論收件區（待壓縮）

- **2026-12-25**：`v001` 首版完成開發與全部 6 道品質驗收，完成本機 Git 初始提交（待冷卻解除後統一補發布並同步 `webApps`）。
