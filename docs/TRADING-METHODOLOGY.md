# TRADING-METHODOLOGY.md — Adam Mancini 交易方法論（AI 可執行版）

> **Status**: ACTIVE — founder 親自整理拍板（2026-07-12），本檔是 trader 模式所有功能的 domain 知識底座。
> **給誰看**：所有接手 TENKI 的 AI 協作者。看懂本檔才能理解 trader 模板、快訊分類、
> 以及「為什麼 TENKI 存在」。
> **來源**：founder 對 Adam Mancini 系統的第一手實戰整理（原文參考：tradecompanion.substack.com
> "My Trade Methodology - Fundamentals"；該站擋爬蟲，本檔內容以 founder 2026-07-12 提供之全文為準）。
>
> ⚠️ **Compliance 邊界**：本檔是內部 domain 知識文件，**不是投資建議**，且其中任何交易語言
> （買/賣/勝率/進出場等）**禁止**逐字進入 user-facing copy — 對外一律走
> `packages/engine/src/compliance/` 與 Radar/Baseline/Calibration/Turning Point 語言系統（SYSTEM.md）。
> TENKI 產品本身不判讀市場、不產生訊號 — 本檔存在的目的是讓 AI 理解**使用者在做什麼**，
> 從而把決策紀律工具做對。

---

## 0. 為什麼 TENKI 存在（起源敘事 — 必讀）

Founder 是 Mancini 系統的實戰交易者。**每次做 FBD（Failed Breakdown）交易時，情緒都非常緊張或太急躁** — 這個真實痛點就是 TENKI Core 訂閱制構想的原點：

> 方法論本身已經高度紀律化（不預測、只反應、結構觸發才進場），
> 但**執行者的內在狀態**是系統之外的最後一個變數。
> TENKI 的角色 = 在訊號觸發與行動之間，插入一段可量測、有節奏的決策環境
> （Decision Edge Score → Entry Panel → 模板計時 → 事件鏈）。

所以：TradingView 快訊整合不是「更快看盤」，而是把本檔 §7 執行流程的第 4 步（觸發 → 進場）
包進 Turning Point 決策流程。

## 1. 核心哲學（Core Philosophy）

1. **不做預測（No Prediction）** — 不對價格未來路徑做任何假設；不基於「應該」發生什麼交易。
2. **條件反應（Conditional Reaction）** — 所有交易必須基於「已發生的結構」，僅在條件觸發時執行。
3. **價格優先（Price First）** — 價格行為 > 個人觀點；結構出現就必須執行，即使與主觀方向相反。
4. 🔴 **交易的是瞬間，不是方向（founder 2026-12-12）** —
   「Adam 不是在交易市場的方向，而是在交易**急跌之後，市場無法繼續下跌的那個瞬間**。」
   這一句把整套系統的兩個必要條件講完了：**急跌**（§2.1 — 沒有它就沒有東西可交易）
   ＋**「無法繼續下跌」的證據**（§3.1 的 acceptance／非接受協議）。
   ⚠️ 對 TENKI 的意思：這兩半在產品裡**只有後半記得下來**
   （抵達面板的三顆確認晶片，2026-12-11 接上），前半一個字都沒問 ——
   規劃見 `docs/research/MANCINI-REVIEW-2026-12.md` §2。

## 2. 市場結構模型（Market Model）

### 核心循環（Primary Cycle）

```
Elevator Down（快速下跌）
        ↓
Failed Breakdown（跌破失敗）
        ↓
Short Squeeze（空頭回補）
```

### 2.1 Elevator Down（快速下跌）

- 特徵：快速、連續下跌；輕鬆跌破多個支撐；時間尺度分鐘～數小時。
- 含義：建立「能量累積」。

### 2.2 Failed Breakdown（FBD — 最重要結構）

**定義**：價格跌破關鍵低點後，迅速收回。屬於「trap（陷阱）」結構。

條件：
- 跌破關鍵水平（significant low）
- 且出現以下之一：快速收回／雙探（double dip）／無法延續下跌

品質分級：
| 等級 | 特徵 |
|------|------|
| 高品質 | 明確 flush（快速下殺）、深度淺（< 10 點）、失敗迅速（fast failure） |
| 次高品質 | 無明確 flush（如雙底），仍可透過 reclaim 交易 |

> 命名勘誤紀錄：engine `TraderTemplateId = 'FBD'` 即此結構（顯示名「Mancini 假跌破流程」）。
> v2 時代曾誤植為 "Follow-By-Discipline"，2026-07-12 已勘正 — 見 MEMORY #21。

### 2.3 Short Squeeze（空頭回補）

- 觸發條件：必須由 Failed Breakdown（優先）或 Level Reclaim 觸發。
- 規則：**不可預判、不可提前做多、只在觸發後進場**。

## 3. 執行模組（Execution Modules）

### 模組 1：Failed Breakdown Long
- 進場條件：跌破 significant low → 出現失敗（reclaim／無法延續）→ 確認 trap。
- 進場方式：reclaim 當下，或回測後進場。
- 風險控制：停損設於低點下方。

### 模組 2：Level Reclaim Long
- 進場條件：關鍵支撐被跌破 → 價格重新站回該水平。
- 用途：沒有明顯 Failed Breakdown 時的替代結構。

### 模組 3：Non-Acceptance Protocol
- 觸發條件：價格重新站回低點上方（例：+5 points）並維持數分鐘。
- 用途：判定市場「不接受低價」，作為 Failed Breakdown 的替代確認。

**實戰範例（founder 交易回顧，2026-07）**：關鍵低點 7405 → 非接受門檻 = 7405 + 5 = **7410** →
價格站穩並維持在 7410 上方 → 約 10:02AM 於 **7415** 附近進場做多。
（後續管理見 §4 範例 — 同一筆交易。）

### 3.1 🔴 FBD 的黃金法則（founder 2026-12-11 補充）

> 上面三個模組講的是**結構長什麼樣**。這一節講的是**什麼時候才可以動手** ——
> 它是 §7 step 3 與 step 4 之間那道閘，而 TENKI 的整個存在理由就在這道閘上。

founder 原文：

> 如果你只是在價格重新收復重要低點時，就急著進場做多，最後很可能會虧損。
> 進場之前，一定要先看到以下兩種確認條件之一。

**確認條件（二者之一）：**

| # | 名稱 | 條件 |
|---|------|------|
| 1 | **Acceptance**（價格接受確認） | 價格先嘗試在重要低點或其上方賣出，之後**再回到該價位** —— 市場藉此表示它願意停留在這個價位附近 |
| 2 | **Non-Acceptance Protocol**（非接受確認） | 價格重新收復重要低點，**向上超過該商品的偏移點數**（ES：5 點），並在其上方**維持數分鐘** |

⚠️ founder 原文說「**兩種** Acceptance 之一」但沒有說是哪兩種。**不要自己猜著拆** ——
子類型要等方法論給出定義（`domain/src/contracts/fbd-confirmation.ts` 因此刻意只有一個
`acceptance` 值，`DECISION-INTELLIGENCE.md` §1：不要因為表格有洞就去把它填滿）。

#### 危險區，以及兩個協定的位置關係（founder 2026-12-13 補充）

founder 原文：

> 重要低點上方 5 點，是 Failed Breakdown 最危險的區域，也是大部分虧損發生的地方。
> 如果你打算在這個區域進場，就必須看到明確的 Acceptance（價格接受確認）。
> 如果看不到明確訊號，或者價格走勢太過混亂、不確定，就乾脆等待
> Non-Acceptance Protocol（非接受確認機制）。
> 舉例，當價格重新收復重要低點 7323，向上超過 5 點，也就是 7323 + 5 = 7328，
> 並且在 7328 或以上維持幾分鐘，Non-Acceptance Protocol 就會自動觸發。

**這段把兩個確認從「二選一」改成「有位置的二選一」。** 同一個偏移點數（ES：5 點）
同時是兩件事 —— 危險區的上緣，以及 NAP 的觸發線：

```
       重要低點 7323 ──────────────── 7328 ＝ 低點 + 偏移
              │◄── 危險區（大部分虧損在這裡）──►│◄── NAP 成立的區域
```

| 價格在哪 | 可用的確認 | 為什麼 |
|---|---|---|
| 低點 ～ 低點＋偏移（**危險區內**）| **只有 Acceptance** | NAP 的觸發線就在這一區的上緣，區內它還沒成立 |
| 低點＋偏移以上，並維持數分鐘 | NAP 成立（Acceptance 仍可用）| 這就是 NAP 的定義 |

⚠️ 先前版本把 Acceptance 與 NAP 並列成**無差別的兩個選項**，那是不完整的：
NAP 不是「另一種看法」，它是**等到走出危險區**這個動作本身。這也是為什麼
看不到明確訊號、或走勢混亂時的答案是「等 NAP」—— 等於「不要在區內動手」。

**NAP 典型適用的兩種情況**（founder 原文）：

- **淺幅跌破**：跌破重要低點**不到 10 點**
- **快速形成的 Failed Breakdown**：價格快速跌破後又迅速收復

> 「不過，這套機制其實可以用在任何 Failed Breakdown 上。」

⚠️ 這兩項跟 §2.2 的**高品質** FBD 判準（深度淺 < 10 點、失敗迅速）是同一組特徵，
同一個 10 點在兩處出現。**但本文件不替他把兩張表合併** —— 他說的是「NAP 典型適用
於這兩種情況」，沒有說「高品質 FBD 一律用 NAP」。那是推論，不是他的話。

**🔴 他的預設是 NAP，不是 Acceptance**（founder 原文）：

> 通常只要我沒有看到清楚、明顯、讓你一眼就能辨認出來的 Acceptance，
> 我就會採用 Non-Acceptance Protocol。

這條給了兩件事：`acceptance` 的門檻是**「一眼就能辨認」**（不是「我覺得有」），
而三顆晶片的**先驗分布**是 NAP 常見、Acceptance 例外。
⚠️ 先驗分布**不得**變成預選、推薦、排序暗示或任何一種「建議答案」——
見下方紅線表的「不做」欄。它只決定我們看紀錄分布時什麼叫正常。

⚠️ **關於上面那條「兩種 Acceptance 之一」**：這第二份 founder 文本同樣把 Acceptance
當成**單一個東西**在講（「明確的 Acceptance」），沒有給出子類型。
`fbd-confirmation.ts` 只有一個 `acceptance` 值因此現在有**兩份獨立文本**支持；
但子類型的定義仍然沒出現，所以「不要自己猜著拆」照舊有效。

#### 這一節對 TENKI 的意義（為什麼它不只是 domain 知識）

把 §7 的時間軸攤開：

```
step 2  快訊響  ← TradingView 在價格收復重要低點的那一刻通知
        ↓        ⚠️ 黃金法則說：**這一刻動手會賠**
step 3  等確認   ← Acceptance 或 Non-Acceptance Protocol
        ↓
step 4  進場
```

**快訊正好在「動手還太早」的那一刻響。** 而 §0 的起源敘事說的就是這一段
（「每次做 FBD 交易時，情緒都非常緊張或太急躁」）—— 讓人在這裡動手的不是
資訊不足，是**狀態**。這就是 §9 把 TENKI 插在 step 3→4 之間的方法論依據，
也是 §7 註解那句「Alert ≠ 進場訊號，Alert = 決策環境的觸發器」真正的重量。

⚠️ **低點到門檻之間是危險區**（founder 原話：「低點 +5 點是危險區」）：
價格收復了，但協定還沒成立。急著買的人就在這一段買。
完整的位置關係與他 2026-12-13 的原文見上方〈危險區，以及兩個協定的位置關係〉。

#### 🔴 TENKI 在這道閘上做什麼、不做什麼

| | |
|---|---|
| ✅ 做 | 把**他自己的規則**擺在判定的那一刻上：錨點、算出來的門檻價位、以及「你看到哪一種確認」這個問題 |
| ✅ 做 | 把答案記進那一筆紀錄（含「還沒看到」）|
| ❌ **不做** | 看價格。TENKI 沒有行情來源，確認一律是**他自己回報**的事實 |
| ❌ **不做** | 宣稱確認已經出現、或某個確認夠不夠 |
| ❌ **不做** | 擋住判定。它記錄、不禁止 —— 擋下去就從「他的日誌」變成「執行許可」|
| ❌ **不做** | 替「還沒看到就進場」打分。那是合理的回報，不是矛盾 |

⚠️ 「維持數分鐘」那一半**不得做成倒數或秒數** —— §7 第 7 條已經拒絕過把等待做成
數字，而 §6 第 6 條有逼出那個決定的實測（11 秒判定被打成紀律 0%，而 §2.2 把失敗
迅速列為**最高品質**的 FBD）。維持是他看到並回報的事，不是 TENKI 數的拍子。

**實作**：契約 `domain/src/contracts/fbd-confirmation.ts`（鏡射在
`apps/preview/decision-outcome.js`）、畫面在 `/v3/` 判定列的 `#wjConfirm`。
偏移點數**逐商品、不得推論**：表裡沒有的商品就是沒有已知偏移，不顯示門檻而不是退回 5。

## 4. 交易管理（Trade Management）

**Level-to-Level 管理**：不預測目標價；按結構逐級出場；每個 level 都是決策點。

**Runner 概念**：保留部分倉位（如 10%）捕捉極端行情；不主動平倉，直到結構失效。

**實戰範例（承 §3 模組 3 的 7415 進場）— 標準流程長這樣**：
- 第一段上漲（7425）→ 先鎖定 **75%** 獲利
- 剩下 25% 當 runner
- 第二段上漲（7439）→ 再鎖定一部分，最後留約 **10%** 繼續跑

## 5. 市場模式分類（Mode 1 / Mode 2 — 整套系統的市況分類器）

> 這是「何時該積極 vs 何時該保守」的判斷底座。少了它，AI 無法正確評估
> 任一 setup 在當下市況的可靠度。

### Mode 1：趨勢日（Trend Day / 單向日）

- **定義**：市場單方向持續推進，回調淺且短暫。
- **結構特徵**：多次 Elevator Down 或單邊上漲；幾乎沒有有效 FBD/Failed Breakout；pullback 很淺（不給好進場）；持續創新高/新低。
- **行為特徵**：市場「不給你上車」；大多數回調失敗；逆勢者被持續碾壓。
- **可做**：順勢追隨（breakout/continuation）、持有 runner（延長持倉）、減少過早止盈。
- **不可做**：期待 Failed Breakdown、逆勢抄底/抄頂、頻繁 level-to-level scalping。
- **核心邏輯**：Mode 1 = 市場在「釋放能量」，不是製造陷阱。

### Mode 2：均值回歸日（Mean Reversion / Trap Day / 雙向收割日）

- **定義**：市場雙向掃流動性，來回製造陷阱。
- **結構特徵**：清晰的 `Elevator Down → Failed Breakdown → Squeeze`，或反向 `Breakout → Failed Breakout → Dump`；多次來回（雙向）。
- **行為特徵**：市場專門「收割預測者」；上下都掃；假突破頻繁。
- **可做**：專注 Failed Breakdown / Failed Breakout、level-to-level 管理、快速減倉＋留 runner、多次參與（多個 setup）。
- **不可做**：持有過大方向性偏見、長時間死抱單邊。
- **核心邏輯**：Mode 2 = 市場在「製造陷阱並回收流動性」。

### Mode 判斷規則（AI 可執行）

```
初始狀態（開盤）：預設 Mode 2（等待確認）

轉為 Mode 1（滿足以下）：
  - 單方向推進 > 30–50 點
  - 幾乎沒有有效回收（no reclaim）
  - Failed Breakdown / Breakout 失效
  - pullback 淺且無法進場

維持 Mode 2（出現以下）：
  - 多次 Failed Breakdown
  - 多次 Level Reclaim
  - 上下掃流動性、明顯雙向結構

切換原則：
  - Mode 2 → Mode 1 最常見
  - Mode 1 很少回到 Mode 2（除非結構破壞）
  - 一旦確認 Mode 1：停止 counter-trend 思維、停止等待 trap
```

### 與核心系統的整合

| 模組 | Mode 1 | Mode 2 |
|------|--------|--------|
| Failed Breakdown | 低頻／不可靠 | 高頻／核心 |
| Level-to-Level | 次要 | 核心 |
| Runner | 極重要 | 次重要 |
| 預測風險 | 高（會被打臉） | 極高（雙向打臉） |

### AI 執行優先級

```
Step 1: 判斷 Mode → Step 2: 選擇策略 → Step 3: 等待結構 → Step 4: 執行與管理
```

**一句話**：Mode 1 順勢，不要聰明；Mode 2 反應，不要預測。

> ⚠️ 命名澄清（勿再混淆）：這裡的 Mode 1/2 是**市況分類**；engine 的
> `TraderTemplateId = 'MODE_2'` 是歷史 ID，實指「Canslim High RS Breakout」模板，
> 與本節無關（MEMORY #21 勘誤）。

## 6. 行為規則（Behavioral Rules）

**必須遵守**：不做路徑預測、不提前進場、不因情緒改變策略、僅交易明確結構。

**禁止行為**：「價格應該會…」、「這裡看起來像頂部」、提前抄底/抄頂、未觸發條件下進場。

**禁止的進場動機**（founder 補充）：無聊、FOMO、貪心、「自己覺得價格應該怎麼走」、看了誰的分析。
就算「非常確定」市場接下來會怎麼走，只要價格沒進入預先規劃的區域並形成 setup（Failed Breakdown），
也不動。**唯一的進場公式**：

```
價格進入「計畫好的區域」＋ 出現「我的 edge（Failed Breakdown）」→ 才進場
其他全部都是雜訊。
```

**決策邏輯對比**：
- 錯誤（Retail）：預測未來路徑 → 建立偏見 → 被市場誘捕。
- 正確（Professional）：定義條件 → 等待觸發 → 執行 → 管理。

### 6.1 日常執行節奏（Daily Cadence — founder 補充 2026-07-12）

> 破除「假的交易樣貌」：穩定的系統交易**不是**一天 15 筆、多空來回切、抓住每段波動。
> Founder 一天實際交易時間約 **15 分鐘**，只抓「剛好符合 edge 的那一段」—
> 有時是整體行情的 1%，有時剛好 100%，有時是 0%。
> （導師級範例：一天 5–15 點就很滿意；甚至一週 2–3 天完全不交易，等一筆 6 點的好機會收工。）

日常模板（可機器化的節奏規則）：

| 規則 | 內容 |
|------|------|
| 頻率 | 每天 **1–2 筆** |
| 時段 | 早上 **7:30–11:00** 或下午 **15:00 之後** |
| 迴避時段 | **11:00–14:00 幾乎不碰**（大多是盤整） |
| 贏停規則 | 第一筆贏 → **直接停手**，讓 runner 跑 |
| 輸的續作 | 第一筆輸 → 可再做一筆 |
| 雙輸熔斷 | 兩筆都輸 → **當天結束** |

#### 第二份獨立來源（founder 2026-12-14）

founder 貼了同一張表的另一個版本（Mancini 原文的譯寫，含「真正的獲利交易 vs
市場販售的幻想」那段敘事）。**三列逐列相同**，而且上線的政策也逐列對得上：

| 他這次貼的 | §6.1 既有 | `day-cadence.ts` | 守門測試 |
|---|---|---|---|
| 早上第一筆獲利 → 持有 Runner，停止交易 | 贏停規則 | `isWin` → `resolveWinState` | 「first trade taken profit → stop_after_win（贏停規則）」|
| 第一筆虧損 → 再交易一筆 | 輸的續作 | `second_chance` | 「first trade stopped out → second_chance（輸的續作）」|
| 連續兩筆虧損 → 當天停止交易 | 雙輸熔斷 | `circuit_break` | 「two stop-outs → circuit_break（雙輸熔斷）」|

⚠️ **這不是新規格，是一次對帳。** 價值在於：這條政策現在有**兩份獨立文本**撐著，
而且三列都各有一條以他自己的規則命名的測試釘著。

**這次多出來的三件事**：

1. 🔴 **「只有極少數情況會在下午再做一筆」** —— §6.1 原本只寫「第一筆贏 → 直接停手」，
   沒有這個頻率限定詞。它**加強**了 2026-12-12 `runner_stopped` 那條既有紅線
   （「runner 被掃出場不等於可以再做一筆」）：連他自己都說那是極少數。
   已補進 `day-cadence.ts` 的 docblock。
2. **「我經常在早上 7:30～8:30 進場」** —— 比 §6.1 的 7:30–11:00 窄。
   那是典型值，不是規則（他自己接著寫「但這不是硬性規定」）。
3. **詞彙**：**Fat Pitch**（值得把握的絕佳機會）、**A+ 等級的型態**。
   以及這套節奏的由來 —— 一位導師，一個交易時段賺 5/10/15 點就很滿意。

⚠️ **「早上」那兩個字不是條件。** 表格第一列寫「早上第一筆獲利」，而 `day-cadence`
完全不看時間。兩者不衝突：早上只是描述他的第一筆通常發生在什麼時候，
而贏停規則本身跟時鐘無關 —— 下午贏了照樣停手。

#### ⚠️ TENKI 仍然沒有任何「時段」的概念

「11:00–14:00 幾乎不碰」自 2026-07-12 就記在上面這張表裡，而快訊在中午 12:30
到達時 TENKI 一個字都不會說。

**但這不需要新欄位。** 2026-12-14 上線的盤前計劃**表頭**（`/plan/`）正是
「不屬於任何單一價位、但管一整天」的那一格 —— 他把「11:00–14:00 不碰」打進去，
每一則快訊都會讀回來。做成寫死的時段規則反而更糟：那會變成 TENKI 持有
一份他沒有輸入的作息表，而這整條設計的價值在於**那是他自己寫的**。

## 7. 系統化流程（Execution Flow）

```
1. 定義關鍵 levels
2. 等待價格接近          ← TradingView level alert 屬於這一步（見下註）
3. 判斷是否出現：Failed Breakdown / Level Reclaim / Non-Acceptance
4. 若觸發 → 進場          ← TENKI 的 Turning Point 插入點（見 §9）
5. Level-to-level 管理
6. 保留 runner
7. 無觸發 → 不交易
```

> **Level alert 的語意定位（founder 實例 2026-07-12）**：founder 實際使用的是 ES1! 關鍵價位
> alert（如「下穿 6,851.00」）— 這種快訊 = **step 2「價格進入計畫好的區域」的鈴聲**，
> **不是 setup 本身**。FBD 是否成形要等 step 3 的結構確認。這正是 TENKI
> 「Alert ≠ 進場訊號，Alert = 決策環境的觸發器」定位的方法論根據 —
> 快訊到達時系統開的是「等待結構」的環境，不是「該進場了」的指令。

## 8. 核心優勢（Edge）

利用「陷阱（trap）」而非預測；與市場機制對齊（流動性收割）；避免 bias；高一致性、可重複。

**一句話總結**：不預測價格路徑，只在價格製造陷阱並失敗時進場，並以結構逐級管理。

## 9. 與 TENKI 系統的映射（AI 協作者的落地對照）

| 方法論概念 | TENKI 對應 | 位置 |
|-----------|-----------|------|
| FBD 觸發（§7 step 4 的高張力瞬間） | 快訊 → Decision Entry Panel → 決策計時（Turning Point） | `docs/TRADINGVIEW-ALERT-SPEC.md` |
| FBD setup | 模板 `FBD`「Mancini 假跌破流程」（180s） | `packages/engine/src/session/templates.ts` |
| Canslim GS（成長股 pullback/breakout，founder 的 swing 系統） | 模板 `CANSLIM`「Canslim GS 流程」（300s） | 同上 |
| Canslim High RS Breakout | 模板 `MODE_2`「高 RS 突破流程」（240s；ID 為歷史遺留） | 同上 |
| TradingView alert 的 `strategy` 標籤 | `suggestTemplateForStrategyHint` 關鍵字映射 | `session/template-suggestion.ts` |
| 執行者內在狀態（系統外的最後變數） | Decision Edge Score / zone 閘門（strain → 快訊靜默） | `domain/src/policies/alert-policy.ts` |
| 「不因情緒改變策略」（§6） | 決策計時模板的 readinessWindow / preventEarlyComplete / 事件鏈 | Session Governance |
| 日常節奏「每天 1–2 筆」（§6.1） | 快訊 `ALERT_DAILY_SURFACE_CAP` + 同標的 5 分鐘冷卻（現值為保守通用值，可依 §6.1 收斂） | `domain/src/policies/alert-policy.ts` |
| 原生推播轟炸（founder 實測：同一 level 8 分鐘連發 4 則相同推播） | delivery policy 冷卻/靜默/聚合的現實依據 — TradingView 原生通知沒有這層 | 同上 |
| 迴避時段 11:00–14:00（§6.1） | **未接線**（quiet-window 候選，時區已定 = 美東 ET、呈現 = 軟性事實提示），見 §10 | — |
| 贏停 / 雙輸熔斷（§6.1） | **未接線**（session 事件鏈已能算出當日 close/cancel 次數；呈現 = 軟性事實提示），見 §10 | — |
| Mode 1/2 市況分類 | **✅ 已接線**（alert `condition`/`note` 帶 `Mode 1`/`Mode 2` → Entry Panel 脈絡行，事實非建議） | `domain/src/policies/market-mode.ts` |
| session 中同標的後續觸發 | **✅ 已接線**（計時條下安靜更新一行、不彈新面板） | `domain/src/policies/alert-policy.ts`（`session_quiet_update`） |

## 10. 接線候選

> 進度標記：✅ 已實作 / ⏳ 待做（動工前的關鍵決策若已拍板，記在該條，避免下個 session 重問）。

1. ✅ **Mode 標籤進快訊**（2026-07-18 完成）：alert `condition`/`note` 帶 `Mode 1`/`Mode 2` → Entry Panel 脈絡行（事實陳述，非建議）。`domain/src/policies/market-mode.ts` + preview `?v=alert7`。
2. ⏳ **Mode-aware 模板提示**：Mode 1 日對 FBD 類快訊降權提示（本檔 §5 整合表的機器化）。
3. ⏳ **行為統計分層**：事件鏈統計依 Mode 分組（「Mode 2 日的紀律完成率」），仍走流程統計語言（勝率語言已禁）。
4. ✅ **時段感知（quiet window）**（2026-07-19 完成）：§6.1 迴避時段（11:00–14:00 盤整帶）→ **軟性事實提示**。`domain/src/policies/alert-policy.ts` `isWithinQuietWindowET`（美東 ET，DST-aware）+ `QUIET_WINDOW_CONTEXT_ZH`「安靜時段」；preview 設定面板開關（`?v=alert10`）。面板仍浮出、加一行脈絡，不硬靜音。
5. ✅ **節奏熔斷**（2026-08-04 domain 層，UI 2026-10-27 接完）：§6.1 贏停/雙輸熔斷。
   ⚠️ **原本寫「勝負須映射到 session close/cancel」—— 那是硬湊，close/cancel 不是輸贏。**
   實際缺的是資料不是邏輯：持久化的每一欄都在描述紀律，沒有一欄描述結果。
   已補 `domain/src/contracts/trade-result.ts`（`profit_taken`/`stopped_out`/`scratch`/`no_entry`）
   與 `domain/src/policies/day-cadence.ts`（18 個 Jest 斷言）。
   判定細節：`no_entry` **不計入當日筆數**（§7 step 7 是紀律，不該燒額度）；
   `scratch` **不算輸**（熔斷為止血，平手沒在流血）；日界用 **ET**，
   不可重用 `alert-policy` 的 `resolveAlertDayKey()`（那是 UTC，會把傍晚交易歸到隔天）。
   ⚠️ **狀態更正（2026-11-03）**：這一行的「待接」清單早就接完了，只是沒人回來改它
   （`docs/PLAYBOOK.md` 有一條新判準專講這件事：宣稱某項沒做之前先 grep）。實際落點：
   · 結果 UI ＝ `TRADE_RESULT_CHIPS` **三顆**（達到目標／觸及保護價／打平出場），
     不是四選一 —— `no_entry` 由判定**推導**（`defaultTradeResult('judged_stood_down')`），
     刻意不再問一次「你是不是沒進場」，因為那件事他剛剛才答過。
   · Entry Panel 事實行 ＝ `el.entryCadence` ← `resolveDayCadence()`（`decision-alert.js`）。
   · 快訊收摺 ＝ 設定預設 **on**，而且只收摺方法論**明文的兩個停手點**；
     收摺 ＝ 一顆可點的晶片（摩擦，不是消失）。
   守門：`scripts/preview-strip-color.mjs`（事實行上畫面／不得評價或指示／
   收摺關掉時贏停的快訊仍照常浮出）＋ `domain/src/__tests__` 的 day-cadence 斷言。

   #### ✅ Profit protection mode（2026-12-12，founder 貼的最新 Adam 回顧）

   §6.1 的「贏停規則」在程式裡曾是一個**進得去出不來**的狀態。方法論的原話不是
   「停」，是一個**有鑰匙的閘**：「贏了就坐在 runner 上整天不動…除非 runner
   **被掃出場**（below break-even）**且**出現一個事先計劃好的新 setup。」
   🔴 於是：結構把 runner 打掉之後，快訊**照樣被收摺** —— 產品在他自己的規則
   允許出手的那一刻把快訊藏起來。

   鑰匙早就在紀錄上（`runnerOutcome`，runner 帳本 v1 就有的四個值），
   只是 `resolveDayCadence()` 沒有讀它。**零個新欄位、零個新點擊。**

   | `runnerOutcome` | 狀態 | 事實行 | 收摺 |
   |---|---|---|---|
   | `still_running` | `holding_runner` | 今天第 1 筆 · runner 還在跑 | 🔒 收 |
   | `structure_failed` | `runner_stopped` | 今天第 1 筆 · runner 結構失效才出 | 🔓 **不收** |
   | `cut_early` | `stop_after_win` | 今天第 1 筆 · 上一筆達到目標 | 🔒 收 |
   | `no_runner` | `stop_after_win` | 同上 | 🔒 收 |
   | **沒答** | `stop_after_win` | 同上（**逐字不變**） | 🔒 收 |

   🔴 **`cut_early` 不解鎖是承重的那一行。** 規則說的是 runner *stops out*，
   不是他自己砍掉的 —— 那是「綠轉紅」的入口，而他把「不從綠轉紅」寫成一件
   他很嚴肅看待的事。既有欄位早就分得出這兩件事，只是沒人問過它。

   🔴 **`cut_early` / `no_runner` / 沒答都留在 `stop_after_win`，理由在文案不在行為。**
   三者的閘一樣（都鎖著），但 `holding_runner` 的事實行會宣稱「runner 還在跑」，
   對這三種情況全都不成立。**一個狀態的事實行就是一個宣稱**，所以
   `runner-ledger.ts` 的「沒答 ≠ 一個值」對文案同樣適用。
   落空的那一邊一律是**鎖著**那一側 → 既有紀錄的行為與文案都零影響。

   🔴 **`runner_stopped` 不是「可以再做一筆」。** 他的規則有**兩個** AND 條件，
   第二個（事先計劃好的新 setup）是 `docs/research/PLAN-BINDING-2026-12.md` §2
   還沒做的東西。所以這個狀態的全部效果就是**讓那則快訊照常浮出**，
   任何地方的文案都不得把它講成許可（守門直接驗那一行不含「可以／再做／允許」）。

   規劃全文：`docs/research/MANCINI-REVIEW-2026-12.md` §3。
   守門：`domain/src/__tests__/day-cadence.test.ts`（含「每個狀態都要真的被產出來過」
   的死斷言防護）＋ `scripts/preview-decision-chain.mjs`（四格分流 ＋ 收摺差異）
   ＋ `scripts/preview-drift.mjs`（七個狀態與七句事實行逐字一致）。

6. ✅ **結構守望取代決策計時器**（2026-08-04 完成）：原本 180s 固定計時 + Readiness 窗判紀律，
   與 §7 step 3「結構確認沒有時間表」相反，且 §2.2 把 **fast failure 列為最高品質 FBD** ——
   等於**對品質最好的 setup 罰得最重**。實機證據：11 秒判定進場被打成紀律 0%。
   改為「錨點（level + 非接受門檻）+ 一個問題 + 兩個判定出口」，紀律只問**有沒有做出判定**
   （進場與放棄都算，離開/逾時而未判定才不算）。時間降為事實脈絡。
   `templateId` 與 engine 的 `durationSec`/`segments`/`readinessWindow` 契約**未動**。
   ⚠️ 語意斷點：新紀錄帶 `judgmentSchema: 'structure_watch_v1'`，統計混算時必須標註舊語意筆數。

   #### ✅ 上限到了先問一句（2026-12-11，founder「上限到了先問一句再收，做這個」）

   守望唯一的界線是 `WATCH_CEILING_SEC = 30 分`（殭屍上限，不是計時器）。
   在這之前，撞到上限的那一筆**一律**靜靜記成 `abandoned_no_judgment` ＝ 不算紀律。
   🔴 **那把 §7 第 7 步記成了違規。** 「我等了、Acceptance 沒來、+5 點也沒守住，
   所以我不做」正是「無觸發 → 不交易」—— 系統運作得最好的樣子，被打成 0% 紀律。
   founder 2026-12-11 實走時正好停在那個位置（選了「還沒看到」，兩顆判定鍵都還亮著）
   並問「接著應該按不成立嗎」。

   現在上限到了會**先問一句再收**：判定列照舊打開（錨點、確認晶片都還在），
   最上面多一行「上限到了 — 剛剛那一段你做了什麼」，底下多**第三個出口**「沒有判定」。

   | 他按的 | `outcomeTag` | 算紀律 | `judgedAtSource` |
   |--------|-------------|-------|------------------|
   | 成立 · 我進場了 | `judged_entered` | ✅ | `'ceiling_prompt'` |
   | 不成立 · 我不做 | `judged_stood_down` | ✅ | `'ceiling_prompt'` |
   | 沒有判定 | `abandoned_no_judgment` | ❌ | `'ceiling_prompt'` |
   | 沒答（頁面死掉／隔天才回來） | `abandoned_no_judgment` | ❌ | **整個欄位不存在** |

   🔴 **這不是把上限往後延。** 時鐘在那一刻停掉、`endedBy: 'ceiling'` 照樣寫、
   `durationSec` 照樣是 `null`。延長上限才是把拆掉的計時器裝回來。
   🔴 **畫面上不印數字**（底座中間寫「上限到了」）。這條路徑上的 `elapsed`
   可能是 **41:20** —— iOS 凍住背景分頁的 `setInterval`，那個數字量的是
   「他隔多久才把 App 打開」。夾到 30:00 也不行，那是編一個數字。
   🔴 **補答 ≠ 當場按。** `judgedAtSource` 存在就是為了擋「把兩種來源的數字
   當同一個數字比較」（同 `enteredAtSource` 的 `'reported'` / `'observed'`）。
   `judgedAtCeiling(rec)` 要**兩個條件**：撞上限 ＋ 真的有判定 ——
   「答了沒有判定」是合法組合，但那是確認沒有判定，不是補答一個判定。
   🔴 **答題會讓紀律可以回溯取得。** 同一筆從 0% 變 100%。那是他自己的回報、
   標了來源，但它改的是一個他會看的數字 —— 不得當成純顯示改動。

   兩個入口的閘不一樣：
   - **running interval**（人就在畫面前）—— 沒有日期閘。
   - **`resumeActiveDecision()`**（App 被清出記憶體之後回來）—— **只問今天**（ET 交易日），
     判準借 `openRecordCount()` 的同一個 `resolveTradingDayKey`。依據是 §4：
     隔天他已經想不起來細節，一條會翻舊帳的提醒會變成催辦。昨天那筆照舊靜靜收。
     ⚠️ ET 午夜後 30 分鐘內「overdue 又是今天」在現實上不存在，守門的期待值
     跟著量到的那一天走，並且**兩個日期都印出來**。

   不答也不會掉紀錄：跨頁標記（`ACTIVE_DECISION_KEY`）刻意留著，只有
   `endDecision` 清它 —— 頁面死掉之後下一次開頁的 overdue 支會把它收成紀錄。

   讀端：詳情副標以前印「超過 30:00 未判定」，對補答過的那一筆是**假的**。
   `judgedAtCeiling` 必須排在 `endedByCeiling` 前面（後者對兩種都真）。

   守門：`scripts/preview-decision-chain.mjs` 的「上限到了先問一句再收」段
   （三個出口等高／同底色／同字色、畫面上沒有數字、interval 真的清掉、
   標記還活著、標記惰性、兩種副標都驗）。

7. 🟡 **Runner 帳本**：§4 level-to-level 管理的機器化（75% 鎖利 / runner 狀態）。**v1 2026-11-03 做完**。
   目前的紀律判準只量到進場之前；提早砍 runner、沒鎖 75%、加碼攤平都沒被記錄。
   🔴 **2026-10-11：那個叫「對齊率」的格子因此退場。** 這一行寫了很久，
   但畫面上照舊有一格叫「對齊率 100%」—— 一個只量到進場之前的布林，
   被取名成涵蓋整段交易的比率。Session 統計列換成
   **決策次數 / 判定不成立 / 結果已填 N/M**，Timeline 的 meta 與圖例改講
   「有判定 / 未判定」。等這個 runner 帳本做出來，才有東西可以叫「對齊」。
   ⚠️ 同一輪拿掉「平均用時」（按鈕之間的秒數），而且**刻意沒有**換成
   「從快訊到進場等了多久」—— 理由就是上一條（第 6 條，結構守望取代決策計時器）：
   把等待做成統計數字，等於把拆掉的計時器從另一個方向裝回去。

   #### ✅ v1（2026-11-03，founder 裁決「兩個窄事實」）

   沒有券商介接，所以它一定是**他自己回報的事實**，跟「大概幾點進的」同一種。
   記兩個，各一下點完，而且**都可以不答**：

   | 欄位 | 值 | 畫面上的字 |
   |---|---|---|
   | `firstLevelLock` | `locked` / `not_locked` / `never_reached` | 鎖了一段／沒鎖／沒走到第一級 |
   | `runnerOutcome` | `structure_failed` / `cut_early` / `still_running` / `no_runner` | 結構失效才出／結構還在就出了／還在跑／沒留 runner |

   落點：契約 `domain/src/contracts/runner-ledger.ts`（14 條單元測試）、
   鏡射 `apps/preview/decision-outcome.js`（`scripts/preview-drift.mjs` 第四組
   逐一比對值與順序）、UI 在 `/v3/` Session 詳情的結果那張卡裡
   （`scripts/preview-decision-chain.mjs` 21 條斷言）。

   🔴 **刻意不做的，每一條都有理由**：
   - **加碼攤平**：第三軸，v1 不碰。它是最該被看見的行為，但也最像在審判他 ——
     要做之前先有 founder 的一句話。
   - **任何聚合**：沒有「對齊率」、沒有百分比、沒有連續天數。這一格退場過一次
     （就是上面那段），而它退場的理由（一個只量到進場前的布林被取名成涵蓋整段
     交易的比率）在資料夠之前一樣成立。契約檔有一條**機械性**的測試釘住 export
     清單，鏡射那側也擋 `alignmentRate` 這類名字 —— 它不得從任何一側長回來。
   - **沒答不是壞紀錄**：沒回報就是整個欄位不存在，不是 null、不是預設值
     （`docs/DECISION-RECORD-LOOP.md` §4 原則 4）。
   - **不上收束頁、不上 L1 快訊帶**：收束頁那張 sheet 的一屏預算實測剩 0px；
     一條帶只講一筆（§4 L1 硬規則）。它住在「回填結果」的那一刻，
     因為那時交易已經結束，兩題才答得出來。

   ⚠️ 唯一一個會被顯示出來的矛盾：「還在跑」碰上已結束的紀錄（結果或 `closedAt`）。
   **顯示衝突，不挑一邊。** 契約裡逐條列出「看起來怪但不是矛盾」的那幾組
   （沒走到第一級＋結構失效才出、沒鎖＋沒留 runner、鎖了＋沒留 runner），
   並有測試放行它們 —— 擋下一個人順手把它們也變成矛盾。

   **v1 之後還缺什麼**（所以這一項是 🟡 不是 ✅）：它記的是「這一筆怎麼管的」，
   還不是「每一級各發生了什麼」。要真的叫得上 level-to-level，需要逐級的時刻與
   價位，而那要他在交易中按 —— 「忙到來不及記」正是這整條規格存在的原因。
   先讓這兩個事實累積起來再說。
6. ✅ **session 中同標的安靜更新**（2026-07-18 完成，源自 7553/7547 實戰）：active session 中同標的後續觸發 → 計時條下浮一行事實更新、不彈新面板；異標的維持 silent。`domain/src/policies/alert-policy.ts` 的 `session_quiet_update` 決策 + preview 鏡像。
9. ✅ **到達時的那一波是什麼形狀 —— 前閘（2026-12-12，刀 1）**

   §7 有七步，而這一刀補的是**第 0 步**：要不要出手。他自己的原文把條件寫得
   不能更窄（founder 2026-12-12 貼的回顧）：

   > I need to see a vertical "elevator down" sell. Then I long when price
   > flushes a low/shelf of lows for a Failed Breakdown. That is it.
   > I am only ever doing 1 of two things: 1) waiting for an elevator down
   > sell. 2) riding my long runner.

   🔴 **在這一刀之前，TENKI 在快訊到達的那一刻一個字都沒問。** 錨點、非接受門檻、
   三顆確認晶片全在**判定**那一刻才出現 —— 也就是他已經決定要交易之後。
   而那份回顧整篇講的是一個他**沒出手**的日子，理由不是確認沒來，是根本沒有急跌
   （「volatility was lower… I was fine just waiting on the sidelines」）。
   那是他方法論裡最常發生的一天，而產品對它完全失憶。

   **形狀：一題兩顆，一根手指。** 擺在抵達面板的錨點行與情境晶片之間，
   也就是「進入決策」那顆鍵**之前**（gate 0，不是事後回想）。

   | 晶片 | 寫進紀錄 |
   |---|---|
   | 急跌下來的 | `flushShape: 'elevator_down'` |
   | 不是急跌 | `flushShape: 'no_elevator'` |
   | （沒點）| **整個欄位不存在** |

   🔴 **它不擋「進入決策」。** 答「不是急跌」之後那顆鍵照樣按得下去、沒被做灰、
   字也沒變。TENKI 記錄、不禁止 —— 擋下去就從「他的日誌」變成「執行許可」，
   而 TENKI 連價格都沒在看。依據同 §10 第 6 項判定鍵那條既有紅線。

   🔴 **兩顆不得上語意色，選中態完全相同。** 答「不是急跌」不是失敗狀態，
   那是他自己的篩選在運作 —— 正是那份回顧最驕傲的一段。染色就是替他打分。
   守門直接量兩顆的字色／底色／框色，並且擋住這個產品裡**已經有主人**的那幾個色
   （綠=success、青=ACTIVE、燒橙=Strain、紅=error；`docs/VISUAL-DIRECTION.md` §3）。

   🔴 **沒答 ≠ 一個值，而這一欄的預設值特別貴。** 補 `no_elevator` 等於讓紀錄說
   「他說沒有急跌卻還是進場了」—— 他方法論裡最嚴重的那句指控，而他從來沒說過。
   契約測試反向驗證過：加一個 `?? 'no_elevator'` 進去，Jest 紅 2 條。

   🔴 **「不是急跌」＋一筆進場不是矛盾。** 它正是他的方法要防的那件事，
   但它**完全說得通**：他做了，他說他做了。所以契約**刻意沒有** conflict 函式，
   也沒有 `allows*`（這一題問在決策開始之前，每個判定出口都帶得了，連
   `abandoned_no_judgment` 都帶得了）。兩者都有機械性的測試釘住 export 清單。

   🔴 **判定列不得再加任何一題。** 那裡已經有錨點＋確認＋三個出口。北極星是
   「判定與結果都填完」的決策數，每多一顆晶片就是一份摩擦 —— 這一題付得起的
   唯一理由是它坐在一個他**今天完全沒有互動**的面板上（抵達面板只有一顆鍵）。

   ⚠️ **刻意只有兩個值。** 回顧裡另外還有「顯著低點的三種定義」與「沖刷深淺」，
   兩組都沒有值：他沒說哪一種會改變 go/no-go
   （`docs/DECISION-INTELLIGENCE.md` §1「不要因為表格有洞就去把它填滿」）。

   ✅ **另一半已經補上（2026-12-13，刀 1b，見下方第 10 項）。** 這一刀原本只蓋住
   他按下「進入決策」的那些快訊：答了「不是急跌」然後按「略過」的話什麼都不會留下，
   所以規劃書 §2 的「讓沒出手的那些天也留下紀錄」當時只實現了一半。那個缺口是
   **我自己在寫規劃書時主張了一個沒查證的效益**才被抓到的（`docs/PLAYBOOK.md` §3）。

   落點：`domain/src/contracts/flush-shape.ts`（語意正本）＋
   `apps/preview/decision-outcome.js`（鏡射）＋抵達面板（`?v=alert55`）＋
   交棒信物 → `sess` → 跨頁快照 → 紀錄 ＋ Session 詳情唯讀讀回那一列。
   規劃全文：`docs/research/MANCINI-REVIEW-2026-12.md` §2。
   守門：`domain/src/__tests__/flush-shape.test.ts`（9 條）＋
   `scripts/preview-decision-chain.mjs`（擺位、兩顆同色、再點取消、不擋那顆鍵、
   活過一次重載、沒答欄位不存在、答了走完整條鏈）＋
   `scripts/preview-drift.mjs`（值與順序、晶片覆蓋、沒有聚合、問句只有一份）。

10. ✅ **略過也記一筆 —— 軸外那一格（2026-12-13，刀 1b）**

    承第 9 項的缺口。沒有急跌的那一天，他會做的事就是**按略過** —— 而那正是
    他方法論裡最常發生、也最該被看見的一天。在這一刀之前，略過只進事件記錄，
    決策 store 什麼都沒有，於是「我今天看了三則、都不是我的場」在畫面上跟
    「我今天沒開過 App」長得一模一樣。

    **兩個拍板（founder 2026-12-13）**：

    | 問題 | 決定 |
    |---|---|
    | 什麼時候記 | **答了形狀那一題才記**。沒答的略過是「他沒看」，不是「他看過之後決定不出手」 |
    | 清單怎麼呈現 | **混在同一條時間軸，用顏色區分**（不是分兩區、不是另開一頁）|

    🔴 **略過不是紀律，也不是破紀律 —— 它不在那條軸上。** `isDisciplined()` 的兩個
    答案是「做了判定」與「該判定卻沒判定」，而略過是第三件事。所以它有自己的
    `outcomeTag`（`dismissed_at_arrival`）與自己的顏色，而**不是**紀律兩色裡的一個。

    🔴 **顏色是中性灰，而形狀也要不同。** 灰已經被「認不得的 tag」當 fallback 用了
    （v6 `outcomeDotV6` 的 `--n-400`），所以光靠顏色這個區分撐不住 ——
    略過的點畫**空心環**，三個既有的點都是實心（`docs/VISUAL-DIRECTION.md` §3.8：
    一個宣稱不能只靠顏色承載）。⚠️ 空心的點**不給光暈**：drop-shadow 會沿著環的
    外緣再畫一圈，小半徑下看起來又變回實心，形狀這個區分就沒了。

    🔴 **`tradeResult` 一律 null，而這就是節奏結構上看不見它的全部理由。**
    `countsAsTrade(null)` 是 false ⇒ `resolveDayCadence()` 完全不需要改一個字。
    略過不消耗贏停額度、不推進雙輸熔斷。這不是靠呼叫端小心，是靠那個欄位的值。
    `domain/src/__tests__/alert-dismissal.test.ts` 有兩條直接呼叫 `resolveDayCadence`
    把這個結構性保證釘住（只有略過的一天仍是 `fresh`／0；一勝加一筆略過仍是
    `stop_after_win`／1）。

    🔴 **`durationSec` 不寫。** 他沒跑過計時器，而 0 會被印成「0:00」——
    那是把「沒發生」講成「用了 0 秒決策」。

    🔴 **過濾一律在產生數字的那支函式裡面，不在呼叫端。** 呼叫端有十處，漏一處
    不會報錯，只會讓那個數字悄悄變大一點。所以 `decisionRecords()` 被放進
    `rateText` / `disciplineRate` / `countUpRate` / `schemaNote` /
    `renderMomentumStrip` / `disciplineByBand` 的第一行。
    ⚠️ 讀寫路徑（`saveOutcome` / `writeTradeResultById` / `acceptReturnTicket` /
    `existingField` / `openSessionDetail`）**不過濾** —— 那些地方讀整份再寫回去，
    在那裡過濾一次就等於靜靜刪掉資料。

    🔴 **整條清單裡最危險的是減法。** v6 Session 頁的
    `abandoned = count - entered - stoodDown` 在不過濾的 `count` 下，會把一筆略過
    標成「離開時沒有判定」—— 一個他從來沒做過的指控。守門明文斷言那句話**不出現**。

    🔴 **它不得長出任何「略過率」。** 那會把「今天沒有我的場」做成一個要去改善的
    數字，而這整條規劃的前提正是略過不是不紀律。契約與鏡射都有機械性的守門
    （`dismissalRate` / `skipRate` / `dismissStreak` 一律擋）。

    **順手修掉的四處既有假話**（顯示略過之後才浮出來，但它們對「補記」與
    「被上限收掉」的紀錄早就是假的）：

    - `buildDetailInsight()` 原本只認得兩個 tag，其餘**全部**落到最後那句
      「跟著流程完成」—— 包括 `abandoned_no_judgment`。打開一筆他根本沒做出判定的
      紀錄，畫面會恭喜他跟著流程完成了。這正是 CLAUDE.md 點名的「讓好消息成為
      fallthrough 分支」，而它一直在線上。
    - Timeline event log 的用時還在走 `fmtDur(r.durationSec || 0)` —— 那是整個 repo
      最後一處繞過 `fmtDurCell()` 的地方，而後者的 doc comment 早就寫著這條傷。
    - `timed_out` 那句話同一種：被上限收掉的紀錄 `durationSec` 是 null，
      會印成「完整走完 0:00」。
    - `resolveDayCadence` 的 `fresh` 印「今天還沒有決策紀錄」，而它的判準是
      `countsAsTrade` —— 兩筆判定不成立照樣讓 `tradesToday` 是 0，於是畫面在他剛
      寫完兩筆紀錄之後告訴他今天什麼紀錄都沒有。改成「今天還沒有進場的紀錄」。
      ⚠️ chain harness 有三處**原本把那句假話釘著**。

    落點：`domain/src/contracts/alert-dismissal.ts`（語意正本）＋
    `apps/preview/decision-outcome.js`（鏡射＋`decisionRecords()`＋軸外那一格顏色，
    `?v=do22`）＋抵達面板的兩條離開路徑（`?v=alert56`）＋v6 Session／Timeline
    混排＋CSV 補 `flushShape` 欄。規劃全文：
    `docs/research/MANCINI-REVIEW-2026-12.md` §2.2（含污染清單逐項）。
    守門：`domain/src/__tests__/alert-dismissal.test.ts`（12 條）＋
    `domain/src/__tests__/day-cadence.test.ts`（`fresh` 那一句 4 條）＋
    `scripts/preview-decision-chain.mjs`（逐一量畫面上每個數字、四顆點的實心/空心、
    空心不發光、顏色不撞語意色、圖例第三格、以及真的按鈕走一遍寫入路徑）＋
    `scripts/preview-drift.mjs`（值與順序、OUTCOME_VIEW 有那一格、吃
    `FILL_OFF_AXIS`、只有那一格空心、沒有略過率）。

    ⚠️ **仍然沒蓋到的**：他把面板留在那裡**不處理**（既不進決策也不略過，直接切走
    App）那條路不產生任何紀錄。那是對的 —— 沒有任何訊號說他看完了。

11. ✅ **盤前計劃綁定 —— 進場公式的左半邊（2026-12-14，刀 1）**

    §6 的唯一進場公式有兩半：**價格進入「計畫好的區域」＋ 出現「我的 edge」**。
    TENKI 一直只記右半邊。於是一個照計劃的 setup，跟一個他自己計劃明文叫他跳過的
    價位，在畫面上**長得一模一樣** —— 快訊帶來的那個裸數字沒有立場、沒有條件、
    沒有他的備註。

    **這一刀做的**：`/plan/` 讓他盤前把價位與**自己寫的那句話**打進來；
    快訊到達同一個價位時，決策入口把**原文**讀回來，接在錨點行正下方。

    形狀上三個決定（各有一條會紅的守門）：

    - 🔴 **一行 ＝ 一個做法，不是一個價位。** 2026-12-13 的計劃裡 7042 有兩條路
      （直接掛買／破 7031 後同時收復），6960 有兩條（直接掛買／急殺就跳過、等
      Flush 後收復），而 7015 是**兩個完全不同的 setup**（FBD Re-Test「風險較高」
      與破底 FBD「可以交易」）。所以同一個價位可以有多行，比對**回陣列**，
      命中幾行印幾行。只印第一行＝把另一個做法靜靜藏掉。
    - 🔴 **精確相等，沒有容差。** 比不到就說「不在這份清單上」，絕不回最接近的。
      特別不得拿 ES 的 5 點偏移來當容差 —— 那個數字是為危險區上緣／非接受門檻
      量的（§3.1），借來查表就是一個數字悄悄代表三件事。
      實測這個錯有多安靜：加上 ±5 之後，6851 的快訊**讀回了 6856 那一行的承諾**，
      畫面完全正常。
    - 🔴 **三態，而 `none` 與 `off_plan` 不是同一件事。** 沒寫過計劃 → 整塊不顯示；
      寫了但這個價位不在上面 → 中性地講出缺席。併成一格會變成要嘛指控一個從沒寫過
      計劃的人，要嘛對一個有寫的人把缺席藏起來。

    **表頭**：計劃還有一層不屬於任何單一價位的話（「7210-7215 失守，空方持續掌控，
    直到該平台重新收復」）。他寫的時候只寫一次，所以 TENKI 也存一份、每則快訊都印。

    **TENKI 在這一刀上不做什麼**：不排序、不評分、不加形容詞、不說哪個價位好、
    不擋判定、不長出任何「計劃遵守率」。它是**啞轉錄器** —— 照打、讀回，然後閉嘴。
    讀回的那一塊一律中性灰：gold／cyan／綠／燒橙／紅在這個產品裡都已經有主人，
    給它任何一個語意色就是 TENKI 在替那一行背書。

    落點：`domain/src/contracts/trade-plan.ts`（語意正本）＋
    `apps/preview/trade-plan.js`（鏡射＋本機儲存，`?v=tp1`）＋
    `apps/preview/trade-plan.html`（`/plan/`）＋決策入口的讀回（`?v=alert57`）。
    規格：`docs/research/PLAN-BINDING-2026-12.md` §7–§8。
    守門：`domain/src/__tests__/trade-plan.test.ts`（23 條）＋
    `scripts/preview-decision-chain.mjs`（18 條，走真按鈕）＋
    `scripts/preview-drift.mjs`（7 條：狀態名、沒有容差、沒有引用偏移、沒有遵守率）。

    ⚠️ **還沒做的**：`planLineId` / `conditionMet` 兩個窄事實還沒上紀錄（刀 2），
    所以現在的讀回是**唯讀的提醒**，紀錄裡還看不出這一筆對應哪一行。
    ⚠️ 也因此 —— 🔴 **在刀 2 落地之前，不得對 `flushShape` 產生任何跨紀錄的句子、
    計數或分布**。理由見 `PLAN-BINDING-2026-12.md` §7.3：同一個「是急跌」在 direct
    bid 上代表取消這筆、在 FBD 上代表前提成立，沒有做法欄位就會把**紀律**和**接刀**
    加進同一個數字。

12. ✅ **標記 ＝ 等待期間的觀察，而它的消費端是判定那一刻（2026-12-15）**

    §7 的 step 3（等確認）與 step 4（判定）之間，TENKI 本來是斷的：
    標記按下去存進 `sess.events`、寫進紀錄、在 Session 詳情一顆一列，
    但在**這次決策進行中**只換來計數 +1、1.6 秒閃字，以及 30 分鐘尺上
    一顆 5px 的點（00:19 離左緣 1%）。founder 實走的結論是
    「按下去不知道有什麼作用，只是顯示數字」。

    也就是說，標記是一個**只有生產端、沒有消費端**的欄位。而真正的消費端
    只有一個，就在同一個畫面上：**按下判定鍵的那一刻**。八分鐘前標的
    「條件變了」是那一刻最該在眼前的事實。

    **這一刀做的**：判定列（錨點與確認之間）長出一條唯讀的標記回讀列。
    由上到下就是方法論自己的次序 —— 哪個價位（step 2）→ 等的時候我看到什麼
    （step 3 的觀察）→ 我看到哪種確認（step 3 的結論）→ 判定（step 4）。
    另外 Session 詳情的決策軌跡接上終點：判定本身。

    🔴 **只並排，不寫句子。** 「你標了條件變了卻進場了」是替他的交易打分 ——
    跟兩顆判定鍵、跟確認晶片同一條紅線。TENKI 把他寫的放在他要用的那一刻
    眼前，然後閉嘴。

    🔴 **順帶修掉一個會寫假紀錄的誤觸陷阱**：標記的標籤快選與判定列佔用
    **完全相同**的座標與 z-index，而判定列蓋在上面 —— 所以判定列開著時，
    四顆標籤的位置底下是「成立 · 我進場了」與「不成立 · 我不做」。
    現在判定列開著就不開快選。

    落點：`apps/preview/v6/index.html`（`renderWatchMarks()` / `.wj-marks` /
    `appendJudgmentRow()` / `logEvent()` 的守門）。
    守門：`scripts/preview-fdcb.mjs` 6b、6c 兩段（29 條，含最壞形 × 320px）。

    ⚠️ **還沒做的**：標記綁 `/plan/` 的那一行（哪一顆標記對應哪個價位）、
    以及標記的縱向統計 —— 兩者都要等刀 2（`planLineId` 進紀錄）。
    在那之前不得從標記產生任何跨紀錄的句子或數字（同上一條的理由）。

13. ✅ **同一條價位的第二次 —— 在誘惑那一刻讀回他自己的上一筆（2026-12-15，刀 2 回讀版）**

    Founder 2026-12-15 把這個產品的商業價值講成一條賠錢鏈：

    > 太急著進場，FOMO 造成過早進場，甚至可能不是 FBD，或是還沒等到
    > acceptance 先停損，**再次符合後進場，過度交易**，賠錢。

    **這條鏈裡唯一完全沒有畫面的是粗體那一段。** 不是沒有資料 ——
    `anchorPrice` 從結構守望那一刀起就在每一筆紀錄上，三態都分得開 ——
    是從來沒有人讀回來。

    **這一刀做的**：抵達面板上（他自己那行計劃原文的下面），把他在**這條
    價位**上最近的一筆決策原封不動讀回來：`21:14　判定成立 · 已進場 · Acceptance`。

    🔴 **它分不出兩種意思，而且不得假裝分得出來。** 一個價位合法地帶兩個做法
    （2026-12-13 的計劃九行裡有六行的價位是重複的），所以同一條價位的第二筆
    要嘛是 founder 說的過度交易，要嘛是計劃裡的**另一個做法**照寫的執行。
    TENKI 不知道是哪一種；他一看到自己那一筆就知道。**那正是這一刀選擇回讀、
    而不是加一個要審問他才填得出來的欄位的理由。**

    🔴 **讀回，不計數。** 沒有「第 2 次」、沒有「今天第 N 筆」、沒有比率。
    前面還有更早的就印一個 `…`，而 `…` 說的是「還有更早的」，不是數量。
    計數會把他自己的紀錄變成計分板，而計分板放在誘惑那一刻是另一個產品。

    🔴 **零評語字。** 「又」「再次」「已經」「注意」「小心」一個都不准出現 ——
    標題也一樣：「這條價位的上一筆」是指路，「你已經又做過一次」是指控。
    守門把這份清單寫成機器檢查得到的，不讓它只活在 code review 裡。

    🔴 **時間窗是滾動 24 小時，不是日曆日。** ES 跑隔夜盤 —— 日期一當閘門，
    凌晨 3 點的快訊就看不到昨晚 21:00 那一筆，而那正是最該看到的那一筆
    （`PLAN-BINDING-2026-12.md` §8.3 已經記過同一個失效模式）。它是**顯示
    邊界，不是關於交易日的宣稱**：時刻一律印在旁邊，所以窗不可能說謊。

    🔴 **不擋「進入決策」**，同刀 1 那一題的既有紅線：TENKI 記錄、不禁止。

    落點：`domain/src/contracts/prior-level-decisions.ts`（契約）、
    `apps/preview/decision-outcome.js`（鏡射）、
    `apps/preview/decision-alert.{html,js}`（`renderEntryPrior()`）。
    守門：`scripts/preview-decision-chain.mjs`「刀 2」一段（28 條，
    含非接受門檻價位不得命中、ES 不折成 ES1!、最壞形 × 320px）。

    ⚠️ **還沒做的**：`planLineId` 進紀錄（分得出「同一個做法第二次」與
    「另一個做法」）仍然延後 —— 它的消費端是縱向統計，而統計是刀 3。
    在那之前不得從這一塊產生任何跨紀錄的句子或數字。

14. ✅ **獲利保護模式那一天，今日面終於會說話（2026-12-17，缺口 D）**

    founder 2026-12-17 貼進整份「星期三早上／獲利保護模式／每日模板」並問
    商業價值有沒有對應。對照完整條動線（`docs/research/MANCINI-FLOW-2026-12.md`）
    之後，最重的那一格不是「少記了什麼」，是**算對了卻沒有人讀**：

    `resolveDayCadence()` 七態從 2026-10-27 就接完了，獲利保護模式那張表的
    每一格都對得上（`holding_runner` / `runner_stopped` / `second_chance` /
    `circuit_break`）。但它只有兩個消費端 —— 抵達面板的 `entryCadence`
    與快訊收摺清單。而「持有 Runner、整天什麼都不做」那一天**按定義不會有
    新快訊通過收摺**。實測 `apps/preview/v6/index.html` 整份檔案只用了
    `resolveTradingDayKey`，從來沒有呼叫過 `resolveDayCadence`。

    結果：他最該被支撐的那一天，打開 App 看到的是一個沒有今日脈絡的畫面。

    🔴 **逐字讀回 `contextZh`，不得有第二份文案。** 正本在
    `domain/src/policies/day-cadence.ts`，已過合規層，domain 與鏡射層各有測試。
    兩份一定會漂開。

    🔴 **陳述事實，不是指示。**「今天第 1 筆 · 已收束」不得被讀成
    「可以再做一筆」（`day-cadence.ts` 為 `runner_stopped` 寫過同一條紅線）。
    這一列沒有動作鍵、沒有語意色、不可點。

    🔴 **`fresh` 整列隱藏。** 它只說得出「今天還沒有進場的紀錄」—— 在落地頁
    放一行空日子的宣告沒有價值，而且那正是催辦的形狀（CLAUDE.md 2026-12-15
    北極星硬規則）。

    🔴 **不過濾紀錄。** `resolveDayCadence()` 靠 `tradeResult: null` 結構性就
    看不到略過那幾筆，先走一次 `decisionRecords()` 只會多一份會漂掉的判準
    （`decision-alert.js` 那段「五支要過濾、這兩支不過濾」的註解）。

    落點：`apps/preview/v6/index.html`（`renderDayCadence()`，掛在
    `renderHeroReading()` 與 `setState()` 的收束轉換上）。
    守門：`scripts/preview-fdcb.mjs`「今日節奏列」三段。

    ⚠️ **這一刀順手修掉一個它自己製造的回歸**：插進 `.snap` 會把後面每一個
    `nth-child` 往後推一格，實測 `.snap-dots` 的入場延遲從 1.45s 掉到 **0s**
    （圓點比卡片還早出現），而那四條 `nth-child` 規則一條都沒紅。入場延遲
    現在用 class 釘住。

    ⚠️ **還沒做的**：缺口 A（`trailed_out`，移動停利是第五種 runner 結局）、
    缺口 B（第二段鎖利 T2）。排序與理由在 `MANCINI-FLOW-2026-12.md` §3。

15. ✅ **移動停利出場有了自己那一格（2026-12-17，缺口 A）**

    他好日子裡每天都在做的那個動作 —— 把停損挪上去、讓市場把他請出場
    （6965 那一筆就是這樣出的）—— 在這之前**沒有一個誠實的答案**：只能在
    `cut_early`（我自己砍掉的）與 `structure_failed`（結構失效才出）之間二選一。

    🔴 **少一顆晶片的代價不是「少一個選項」，是另外兩顆變髒。**
    `day-cadence.ts` 的註解明寫這兩者的差別是**綠轉紅的入口、是承重的那一行**
    —— 它決定快訊收摺放不放開。把最常見的那種出場硬塞進去，等於在污染
    唯一一條真的在擋綠轉紅的判定。

    🔴 **它刻意不拿自己的日界節奏狀態。** `resolveWinState` 的 fall-through
    是**鎖住**那一側，`trailed_out` 就停在 `stop_after_win`。那個停損的位置是
    **他自己**挪上去的，他的規則講的是結構 —— 升級它＝在方法說「坐著別動」
    的那一天把快訊推回去。這是整刀唯一真的會壞的地方，所以 harness 用
    一對相反的斷言釘住（⑦ `structure_failed` 放開收摺 ／ ⑨ `trailed_out` 仍收摺，
    兩者只差一顆晶片）。

    🔴 **晶片順序 = 越來越是他自己的手**：結構把他帶出場 → 他自己挪上去的
    停利把他帶出場 → 他直接出場。不是「守紀律／沒守紀律」的排序，
    畫面上也不用任何帶評價的動詞 —— 紀錄是他的日誌，不是成績單。

    落點：`domain/src/contracts/runner-ledger.ts`（第五值）、
    `apps/preview/decision-outcome.js`（鏡射 + 第五顆晶片「移動停利出場」，
    `?v=do24`）。晶片列本來就是 data-driven，沒有新 markup。
    守門：`scripts/preview-drift.mjs`（值與順序、顆數從 domain 那一側算出來）、
    `scripts/preview-decision-chain.mjs`（五顆、390px 不溢出、2 欄排下來、
    高度一致、⑨ 仍收摺）、`scripts/preview-fdcb.mjs`（它落在 `stop_after_win`
    那一句，而且那一句裡不得出現「結構」或 runner）。

    ⚠️ **這一刀把兩條寫死顆數的訊息改成算出來的**：「runner 那**四顆**晶片剛好
    覆蓋…」在它**正確地變紅**的同一刻變成一句謊 —— 而那行字就印在
    「檢查覆蓋」的那條斷言上。顆數一律從 domain 那一側（或畫面量到的那一列）算。

    ⚠️ **還沒做的**：缺口 B（第二段鎖利 T2）。理由與形狀在
    `MANCINI-FLOW-2026-12.md` §3。缺口 C 與 Mode 自動判定維持不做。

16. ✅ **第二段鎖利有了自己那一列（2026-12-17，缺口 B）**

    §4 的第二個目標位（再鎖一部分、留約 10% 跑）在這之前**沒有欄位**。
    `firstLevelLock` 記了 level-to-level 出場的前半，後半整段看不出來。

    🔴 **問的是鎖了沒，不是鎖了幾成。** `secondLevelLock` 三值
    （`locked` / `not_locked` / `never_reached`），跟第一級同一組值、同一種答法。
    ⛔ **不得收 75%／25%／10%**：一旦這份契約存了部位大小，下游就會有人把它們
    加總成部位報表 —— 而那是券商的工作，這個產品刻意不做。

    🔴 **founder 2026-11-03「兩個窄事實」的約束從來不是「數量」**，是
    「一根手指答得完，而且可以不答」。那條規則擋掉的東西照樣擋著：不收百分比、
    不收口數、不開第三個軸（加碼／攤平仍然在 v1 之外）。

    ⚠️ **`never_reached` 在這一級是常見答案**（走到第一個目標位就回頭是很普通的
    一天），它是市場的事實，不是失誤 —— 畫面上不得把它講成沒守紀律。

    🔴 **三欄都不進日界節奏。** `day-cadence.ts` 只讀 `runnerOutcome`，而且只為了
    說「runner 在哪裡」。鎖利那兩欄說的是已經下桌的那部分怎麼處理 —— 讓它們影響
    節奏，等於讓幾小時後的回填回頭改變快訊的行為。`day-cadence.test.ts` 有一條
    把三值 × 兩欄全掃一遍、逐字比對節奏不變。

    **順手拿到的第二個衝突**：第二級在第一級之外，所以「沒走到第一級」＋第二級
    有答案在**幾何上**不可能同時成立。兩個衝突同時成立時回報「還在跑卻已經結束」
    那一個（它讓紀錄的其他部分讀不懂），優先序寫在契約註解裡 —— 畫面只有一行
    衝突，所以那個順序必須是明訂的，不是看哪個 `if` 先寫。
    ⚠️ 反面也釘住了：**第一級沒鎖＋第二級鎖了不是矛盾**（價格兩級都走過，他只是
    在第一個目標位沒拿部分），不得被順手擋掉，也不得被講成失誤。

    落點：`domain/src/contracts/runner-ledger.ts`（第三欄 + 第二個衝突）、
    `apps/preview/decision-outcome.js`（鏡射 + 第三組晶片，`?v=do25`）、
    `apps/preview/v6/index.html`（第三列，插在第一級與 runner 之間）。
    守門：`preview-drift.mjs`（三組常數、三組晶片覆蓋、鏡射兩級逐字相同、
    `RUNNER_LEDGER_FIELDS` 剛好那三欄）、`preview-decision-chain.mjs`
    （寫入／取消／幾何矛盾／不溢出／不出現百分比）。

    ⚠️ **這一刀順手拆掉兩條三元鏈**：`runnerLedgerPatch` 與 `runnerLedgerLabel`
    本來是 `field === 'firstLevelLock' ? A : B` —— 加第三欄時 else 分支會靜靜
    把新欄位當成 runner，而畫面上看起來完全正常（晶片畫得出來、點得下去，
    只是值被拿去比對 runner 那一組）。現在走兩張對照表。

    ⚠️ **找到但沒改**：`runnerLedgerLabel()` 全 repo 沒有任何消費端。它的註解
    宣稱「讀回用的字跟晶片上的字是同一份」，但目前沒有讀回那個面 —— 畫面是直接
    從晶片陣列畫的。跟第 14 項同一種形狀（算得出來卻沒人讀），規模小很多。

    ⚠️ **還沒做的**：缺口 C（第二筆的風險來源）維持不做（決議見
    `MANCINI-FLOW-2026-12.md`）。這張對照表上**已經沒有下一刀**了 ——
    下一刀要重新問「它對外部交易者的獲取／啟用／留存／收入是哪一項」。

17. ✅ **確認晶片的命名統一（2026-12-19）**

    進場前那一題的三顆晶片本來是 `Acceptance`／「非接受確認」／「還沒看到」——
    **一個英文、兩個中文**，而且那個英文與那個中文指的是同一組東西的兩半。
    founder 2026-12-19 實走後指名要統一。

    🔴 **規則不是這一輪發明的**，是 founder 2026-12-15 裁決標記字樣時講的理由：
    留 `Acceptance` 而不是「等到了」，因為「它是方法裡的專有名詞」
    （`v6/index.html` 的 `MANCINI_FBD`）。把那條理由照章套到三顆上就得到唯一解：

    | 值 | 畫面上的字 | 為什麼 |
    |---|---|---|
    | `acceptance` | `Acceptance` | 方法的專有名詞 → 原文 |
    | `non_acceptance_protocol` | `Non-Acceptance Protocol` | 同上。之前放的是**中文對照** |
    | `not_yet_seen` | 還沒看到 | 兩種確認都沒看到，方法**沒有**給它名字 → 中文 |

    第二顆之前那個「非接受確認」出自 §3.1 的表格與他原文的
    `Non-Acceptance Protocol（非接受確認機制）`—— 是**他的對照，不是他的名字**。
    ⛔ **也不縮成 `Non-Acceptance`**：他每一次都寫完整三個字，縮寫等於 TENKI
    替他的方法重新命名，與「不得改寫成白話」同一條紅線。

    📏 **先量再改，而量的結果推翻了我自己的前提。** 原本以為塞不下所以準備改排法：
    `.wj-confirm .tp-chip` 寫 `flex:1 1 0`，看起來就是「硬切三等分、完全不看字」，
    而 390px 下一欄只有 105px、`Non-Acceptance Protocol` 要 129.9px。
    拿**真的字**再量一次才看見：`.tp-chip` **沒有** `min-width:0`（同檔 `.wj-btn`
    有，那才是它註解裡那次靜默溢出的真正原因），所以 flex 的自動最小尺寸把每顆
    撐在自己的 `nowrap` 字寬上 —— 320／360／375／390／430 五個寬度**全部一排、
    零溢出**（320px 實測晶片 70/140/64、容器 286）。**這一輪因此沒有動任何 CSS。**
    ⚠️ 第一次量錯的原因寫在 PLAYBOOK：量的是佔位字元 `'x'` 的晶片，得到 91/91/91。

    落點：`apps/preview/decision-outcome.js`（`FBD_CONFIRMATION_CHIPS` 第二顆 +
    命名規則，`?v=do26`）。三個消費端（判定列、抵達面板的同價位回讀、Session
    詳情）都走同一個 `fbdConfirmationLabel()`，所以改一處三處同步。
    守門：`preview-decision-chain.mjs`（三顆逐字 + 第二顆必須是完整原文 +
    320px 不溢出／不越界／仍一排 + 320px 最長形回讀不截斷）。
    反向驗證：縮成 `Non-Acceptance` → **剛好 3 條紅**（兩條命名 + 最長形回讀），
    寬度那四條照樣綠 —— 縮寫壞的是詞彙不是版面，兩種失敗分得開。

    🔴 **第二個 hack（塞一個過長標籤）抓到我自己那道新閘門是瞎的。** 320px 的
    越界檢查本來比的是「晶片右緣 vs **容器**右緣」，而實測印出「容器 463 / 視窗
    320」—— 晶片把容器自己撐寬了，於是那把尺跟著被量的東西一起移動，每顆都還在
    「容器內」。真正抓到第三顆已經在畫面外的是**既有**的遮蔽斷言。
    改量 `document.documentElement.clientWidth`，並補一條「容器本身不准撐破視窗」，
    修完重跑同一個 hack → 那兩條如實變紅。
    （CLAUDE.md「把閘門量在證據來源以外的地方」在版面上的同一種形狀。）
