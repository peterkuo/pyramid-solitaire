# 金字塔接龍 (`pyramid-solitaire`) 品質驗收報告 (`v001`)

> 驗收日期：2026-12-25
> 執行環境：Windows / Node.js v24.20.0 / Headless Microsoft Edge CDP
> 專案狀態：**6 道品質驗收全數通過（本機 Git 初始提交待命，暫緩 `gh repo create` 冷卻期後統一補發布）**

---

## 總覽結果表

| 關卡 | 指令 | 結果 | 關鍵量化指標 |
| --- | --- | --- | --- |
| **Gate 1：獨立 Reference Model 差分測試** | `node tools/test-differential.mjs` | **PASS** | `200 deals × 4 rule sets`，`85,669` 次檢查，`0` 誤差 |
| **Gate 2：Property-Based 不變量與零偷窺隔離** | `node tools/test-properties.mjs` | **PASS** | `10/10` 題庫守恆且可解（含 `pz1` 陷阱驗證）、`25` 顆保證可解種子驗證、Undo/Forward 對稱、`210` 次 AI 零偷窺隔離驗證全過 |
| **Gate 3：AI Lv.1–Lv.6 分級單調校準** | `node tools/calibrate-levels.mjs --deals 80` | **PASS** | Winning Deals `L1 18.8% → L6 90.0%`、零非法配對、L1–L5 P95 ≤ `0.26ms`、L6 P95 = `0.37ms` |
| **Gate 4：隔離定向 Mutation Testing** | `node tools/test-mutation.mjs` | **PASS** | `12/12` P0/P1 突變體 **100% KILLED** |
| **Gate 5：種子／每日／URL 規則同步／牌譜驗證** | `node tools/test-record-share.mjs` | **PASS** | 種子可重現、每日挑戰確定性、`#deal/#daily/#puzzle` 與 `r=` 全鏈路同步、惡意參數防護、`PYRAMID-RECORD v1` 匯出匯入與竄改偵測全過 |
| **Gate 6a：靜態規範與 18 語系／離線單檔驗證** | `node --test tools/verify.mjs` | **PASS** | `16/16` 通過（含 R042、`feedbackLink` 精確白名單、無重複 ID、無「重做／讓子／`location.reload`／CDN」、18 語系、SW、QR、JS 語法） |
| **Gate 6b：`webapp-kit` 靜態穩定度快篩** | `node ../webapp-kit/tools/stability-lint.mjs pyramid-solitaire` | **PASS** | `0 error(s), 0 warn(s)` |
| **Gate 6c：`webapp-kit` 通用 5 關混沌煙霧測試** | `node ../webapp-kit/tools/stability-smoke.mjs pyramid-solitaire --no-slot` | **PASS** | `5/5 gates`（乾淨載入、損毀儲存自癒、三視窗零溢出、離線互動、連點防呆） |
| **Gate 6d：實機無頭 Edge CDP 雙視窗 E2E** | `node tools/test-e2e-edge.mjs` | **PASS** | 桌機 `1280×800` `0px` 溢出；手機 `390×844` `0px` 溢出（第 6 層 7 張每張 **`49px`**、3 輕分頁不丟狀態）；`pz10` 求解通關；QR `<svg>` `184×184`；`reserve`/`undo`/`fwd`/`io`/`deeplink`/`de`/`ar` RTL/`offline.html` 全過；`0` Console/Page Error |

---

## Gate 3：Lv.1–Lv.6 校準明細

### Pyramid Winning Deals (`n=80`, 3 passes, Clear 28, Reserve=Off)

| 等級 | 通關數／勝率 | 平均消除張數 | 非法配對 | 單步 P95 |
| --- | --- | --- | --- | --- |
| L1 | 15/80 (18.8%) | 20.73 / 28 | 0 | 0.01 ms |
| L2 | 44/80 (55.0%) | 24.93 / 28 | 0 | 0.01 ms |
| L3 | 47/80 (58.8%) | 25.80 / 28 | 0 | 0.01 ms |
| L4 | 66/80 (82.5%) | 27.35 / 28 | 0 | 0.09 ms |
| L5 | 67/80 (83.8%) | 27.31 / 28 | 0 | 0.26 ms |
| L6 | 72/80 (90.0%) | 27.44 / 28 | 0 | 0.37 ms |

### Pyramid Random Deals (`n=80`, 3 passes, Clear 28, Reserve=Off)

| 等級 | 通關數／勝率 | 平均消除張數 | 非法配對 | 單步 P95 |
| --- | --- | --- | --- | --- |
| L1 | 10/80 (12.5%) | 19.81 / 28 | 0 | 0.01 ms |
| L2 | 19/80 (23.8%) | 21.06 / 28 | 0 | 0.01 ms |
| L3 | 26/80 (32.5%) | 22.45 / 28 | 0 | 0.01 ms |
| L4 | 38/80 (47.5%) | 22.66 / 28 | 0 | 0.06 ms |
| L5 | 37/80 (46.3%) | 22.73 / 28 | 0 | 0.19 ms |
| L6 | 39/80 (48.8%) | 22.77 / 28 | 0 | 0.85 ms |

---

## Gate 4：12 個定向突變體清單（100% KILLED）

- **M01**：將合 13 配對突變為合 12 → KILLED
- **M02**：允許非 K（如 Q）單張消除 → KILLED
- **M03**：允許配對被壓住的鎖定牌（略過 `isExposedIndex`）→ KILLED
- **M04**：只要單側子牌消除即判定解鎖（`&&` → `||`）→ KILLED
- **M05**：破壞重翻牌庫倒序反轉（`reverse()` 移除）→ KILLED
- **M06**：繞過重翻次數上限檢查 → KILLED
- **M07**：忽略 `reserve=false` 允許移入暫存格 → KILLED
- **M08**：破壞 `all52` 嚴格全清獲勝判定 → KILLED
- **M09**：破壞分數下限（允許負分）→ KILLED
- **M10**：略過牌譜 FNV-1a 校驗碼驗證 → KILLED
- **M11**：公平 `getVisibleState` 洩漏未翻牌庫順序 → KILLED
- **M12**：移除求解器 `quickImpossible` 補數存在性剪枝 → KILLED

---

## 實機與待測邊界備註

- 已完成 Windows Headless Edge CDP（桌面 `1280×800`、手機 `390×844`、德文 `de` 長字、阿拉伯文 `ar` RTL 與 `file://` 開啟 `offline.html`）實測。
- **待實機與線上驗收項目**：iOS Safari / Android Chrome 實體手機加入主畫面、安全區邊緣、觸控手感、以及冷卻期解除補建 GitHub repo 後的 Pages 部署、GoatCounter 實送、`webApps` 公開目錄同步與手機掃描正式站 QR Code。
