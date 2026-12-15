# TENKI CORE v3.0 — AI Development Strategy

> 📌 此檔案是專案的 source of truth。每次糾正 AI 後都要回頭更新這份文件 — 否則下個 session 的 AI 會重犯同樣的錯。
> Compound learning rule: correction → update CLAUDE.md → next session avoids the same mistake.

## 產品定位
**TENKI CORE 是 privacy-first cognitive wellness app**，不是 trading app。輸出是 readiness/clarity 訊號，不是交易建議。

也可定義為：**Decision Infrastructure / Human State Calibration System**。對外溝通與 AI 協作的完整語言系統
（Emotional Radar / Baseline / Calibration / Turning Point）定義在 `SYSTEM.md`（所有 AI 必讀）與
`docs/brand.md`（內部語言系統，含 dopamine state 內部模型，禁止外流到 user-facing copy）。任何 AI 描述本產品時，
**不要**用 "trading tool" / "signal system" / "meditation app"。

- **進場策略（founder 2026-11-16 拍板）**：**先只打主觀交易者**。產品主體是**決策紀錄閉環**
  （快訊 → 決策計時 → 判定 → 結果回填 → 收束提醒），**掃描是它的入口／儀式**，不是價值本體。
  - ⚠️ 這改的是「先賣給誰、下一刀做什麼」，**不改定位語言**：仍然不得稱 "trading tool" / "signal system"，
    不給進出場建議；臉部是日常掃描入口、不露臉、phone-first 都照舊。
  - 選下一刀時先問：它對**外部交易者**的獲取／啟用／留存／收入是哪一項。答不出來就不是現在該做的。
  - 北極星：每位活躍使用者每週「判定與結果都填完」的決策數（Premium 的 drift／twin／校準證明全靠它累積）。
    - 🔴 **它數的是「填完的紀錄」，不是交易筆數**（founder 2026-12-15）。主觀交易者的方法一天可能只有一筆、
      一筆進場只花 15 分鐘 —— 把北極星讀成「鼓勵多做決策」，產品就會長成這套方法的**反面**。
      要變大的是「有判定、有結果」的**比例**；一天開幾筆那個分母**越小越健康**。
      判準：一個設計如果會讓他多開一筆決策，它在傷害北極星，不是在推高它。
    - **守門指標**（founder 2026-11-22，不取代北極星）：**首測成功率**（新使用者第一次掃描就拿到讀數）、
      **有效讀數率**（擷取通過閘門的比例）。北極星看不到「入口壞了」—— 第一次就量失敗的人不會出現在它裡面。
      原料是 `apps/preview/scan-attempts.js`：每筆**只有時間與結果**（拿到讀數／沒拿到／中途取消，沒有任何量測值），只存本機、不上傳。取消單獨計數、不進有效讀數的分母。
  - **決策閉環整條免費**（founder 2026-11-22）：快訊接入、掃描、判定、結果、紀錄保存都不得放付費牆後。
    Premium 只賣**縱向分析的深度**（全歷史的 drift／twin／校準證明／黑盒子、例行效果）。
    紀錄一律全部存在本機，Free 只限畫面看得到的範圍（30 天）—— 升級那天要打開一個裝滿的寶箱，不是空的雷達。
  - **公平訂閱**（founder 2026-11-22）：方案頁各選項**同等視覺權重**（不准把某一個做灰、另一個做亮）；
    取消路徑跟訂閱路徑**在同一處**；續訂**前**提醒。Welltory 的負評主力就是這三件事（`docs/research/WELLTORY.md`）。
  - **Edge Score（0-100）只在有真 HRV 來源時出現**；沒有時的預設讀數是質化帶位＋證據。「不給假數字」是賣點，不是缺口。
    - ✅ **相機脈搏節律可以用數字（ms）出現在讀數主畫面**（founder 2026-11-22 改），但四個條件缺一不可：
      (a) **這台手機**初步通過胸帶對照（`docs/PHONE-PPG.md` §12 第 27 條，`ppg/prv-headline.ts`；只代表這台手機，不得推論同型號）；(b) 該次擷取通過拍形閘門；
      (c) 名字仍是「脈搏節律」、標「算出」層，**仍不叫 HRV**；(d) **仍不進 Edge Score**。
      賣點從「不給數字」升級成「**給驗證過的數字**」。
- **核心指標**：Decision Edge Score (0-100)
- **掃描主入口**：Soul Scan（臉部基線）— 方向定調見 `docs/SOUL-SCAN-NORTH-STAR.md`（必讀）；finger PPG 退為校準/補強層，不要把臉部流程塞進 `(tabs)/scan.tsx`
- **Phone-first**：只有一支手機的使用者是最大市場。**沒有任何穿戴裝置也必須能走完整個核心循環**
  （掃描 → 基線 → 讀數 → 校準）。穿戴是補強層，不是前置條件 —— 任何「連手錶才能用」的流程都是錯的。
- **3 Zone**：Clear (70-100) / Neutral (40-69) / Strain (0-39)
  - ⚠️ 長期方向是改用 Baseline 語言（Above/At/Below Baseline），但 mapping 尚未定案（Strain 對應「過度刺激」還是
    「耗竭」不明確），**不要**自行猜測重新命名 `zone-config.ts` / `EdgeZone`。詳見 `docs/brand.md` § 7 Naming Migration。
- **2 Tier**：Free / Premium
- **資料策略**：Local-first + Cloud-minimal（raw biometric 不上雲）

## 文件優先序與陷阱手冊

- **文件互相矛盾時的裁決順序**定義在 `docs/PLAYBOOK.md` §0（本檔 > SYSTEM.md > PLAYBOOK > MEMORY.md 最上條 > 領域文件 > ANTIGRAVITY.md 本文）。`AI_INSTRUCTIONS.md`、`RULES.md`、`task.md` 已過時，不得遵循。
- **`docs/PLAYBOOK.md` 是已知陷阱手冊**（歷次 session 教訓的蒸餾版）：動工前按其 §1 路由表找到任務類型；遇到怪症狀先 grep 它再 debug。MEMORY.md 是日誌、PLAYBOOK 是法典。

## 🚫 禁止事項（v3 hard rules）

| ✗ 不要做 | 為什麼 |
|---------|--------|
| 使用 TEI / PR99 / PEAK / OPTIMAL / 4 zone / 3 tier | v2 已廢棄詞彙，會引起架構混淆 |
| 修改 `apps/web/` 任何檔案 | Web prototype 已凍結，新功能走 `apps/mobile/` |
| TypeScript 用 `any` | strict mode，違反就壞鏈 |
| 給醫療診斷或金融建議的措辭 | App Store compliance / 法律風險 |
| 把 raw biometric data 上傳雲端 | Privacy-first 核心承諾 |
| 把隱私控制放在付費牆後 | v3 規範 |
| 用 SVG 畫環形圖 | 用 Skia |
| **新增** legacy `Animated` 用法 | 動畫目標是 Reanimated 3。現有 core-RN Animated（20 檔）是 mock 階段已知過渡債（`INTEGRATION` 標記，原生整合階段一併遷移，2026-07-03 拍板）— 舊的先不動，但不得再寫新的 |
| 用 Redux | 用 Zustand |
| 累積多個 Todo 才 commit | 違反 Commit-Per-Todo |
| 把產品框定為 "trading tool" / "signal system" / "meditation app" | 違反 `SYSTEM.md` 核心定位（Decision Infrastructure / Human State Calibration System） |
| 把決策閉環的任何一段（快訊、掃描、判定、結果、紀錄保存）放進 Premium | 北極星的原料在付費牆後，免費使用者產生不了任何 Premium 要賣的東西（founder 2026-11-22，`docs/research/BUSINESS-VALUE-2026-11.md` §1）|
| 訂閱 dark pattern（方案不同視覺權重、取消藏在別處、續訂不提醒）| 信任型產品的自殺行為；founder 2026-11-22 公平訂閱承諾 |
| 用北極星推導出「鼓勵多開決策」的設計（催辦、連續天數、筆數徽章、把筆數當成長指標）| 北極星數的是**填完的比例**，不是交易筆數。衝筆數就是在製造 founder 2026-12-15 描述的那條賠錢鏈：FOMO → 危險區（關鍵低點 +5 點內）進場 → 還沒等到 Acceptance 先停損 → 再次符合又進 → 過度交易 |
| 把 `docs/brand.md` 內部 dopamine/withdrawal/craving 措辭用在 user-facing copy | 違反 compliance 規則，見 `docs/brand.md` § 5 |
| **量不到就填一個合理的預設值**（HRV 填 50、呼吸率填 15、缺睡眠當 80、沒拍點當 60bpm）| 靜息合理值下游**分不出來**，一路變成假讀數與被推壞的 baseline。缺就是缺：回 `null`，並把 driver 排除、confidence 降下來。詳見 `docs/PHONE-PPG.md` |
| 把相機 HRV 跟手錶／胸帶 HRV 當同一個數字比較 | 三者 `derivation` 不同（estimated / observed / derived），contract 逼你標記就是為了擋這件事 |
| 對 SDNN/RMSSD 或相機 HRV 的偏差**乘一個固定係數**修正 | 沒有個人化依據的魔術常數會把偏差藏起來（`harmonizeHrv() × 0.75` 已因此拆掉一次）|
| 產出 SNS / PNS score、LF/HF balance、「交感副交感平衡」、「自律神經分數」 | 手機量不到神經活動。LF 不是選擇性的交感指標、LF/HF 不該被描述成 sympathovagal balance。`domain/contracts/regulation-evidence.ts` **連欄位都沒有**，並有 `findForbiddenAutonomicClaims()` 擋文案 |
| 讓「脈搏節律」(PRV) 影響 Edge Score、在累積夠多可比較的高品質錨點前就跟使用者自己比、或在**這台手機沒通過胸帶對照**前放進頭條讀數 | founder 2026-09-11 決議 **不進分數**、比較要等 7 次跨 3 天；2026-11-22 放寬「只在證據層」→ 這台手機通過胸帶對照＋該次過閘才可上主畫面（`docs/PHONE-PPG.md` §13）|
| 把相機的 PRV 叫成 HRV、或讓它填進 `hrvRmssdMs` / 餵 HRV driver / 進 HRV baseline | 相機是從光的波形推回拍點，胸帶是直接量拍間距。品質分數 99 的擷取 PRV 可以錯 156%（`docs/PHONE-PPG.md` §13）。混在一起之後沒人分得出那份 baseline 是誰量的 |
| 讓相機呼吸率以 pulse scan 副產品的形式出現 | 只能是獨立的 Breath Lock：45–60 秒 protocol、自己的閘門、對照參考來源驗證（§14）|
| 兩個來源的呼吸率不一致時取平均 | 對的答案跟錯的答案的平均是第三個錯答案。不一致就顯示「訊號衝突」或什麼都不顯示 |
| **量不到就把權重重新分配給量得到的 driver** | 資料變少不得讓分數變高。實測：同一筆讀數把 HRV 拿掉，舊做法從 72 分變 **86 分**。改用「錨點 + 有上限的證據移動」（§15）|
| **回報一個有界搜尋的 argmax，而沒有檢查它是不是停在邊界上** | 落在牆上的 lag 不是週期，是那個界。實測：±15.5%／5 秒的曝光漂移讓自相關回報 **200 bpm、節律 0.75**（真值 68）—— 過了每一道閘。而且 `preferFundamental` 會把內部 argmax 搬到牆上，所以**修正後的 lag 也要檢查**（`docs/PHONE-PPG.md` §21）|
| **把「拒答」轉成一個數字**（`x === null ? 0`）| 每一個這種轉換都是一個謊言的種子。實測兩次：§22 的 `NaN`、§27 的 `null → 0` —— 後者讓我跟 founder 說出「脈搏不在光裡」，而那句話的全部依據是我自己轉換過的數字（純雜訊其實回報 0.06，不是 0）。寫下那行就要問「0 在這裡是不是一個真的可能值」|
| **一道閘有兩個出口，而兩個都靜靜 `return`** | 下游只看得到「沒通過」，而「沒通過」在排查上等於零資訊。實測：`scoreWindow` 的灌流閘與節律閘都無聲拒絕，於是**六輪**實機只回報同一行「可用視窗 0」—— 到第 5 次曝光（0.0262／門檻 0.05）與安靜段（60 秒）都已經解決了，報告還是說不出是血流不足還是節律不足（`docs/PHONE-PPG.md` §30）。計數要加在拒絕發生的那一行，而且**分量與總數印在一起、加得起來** |
| **提出一個假設就直接做，沒先量它有沒有鑑別力** | 沒有鑑別力的量測不是量測，是一個會讓人安心的數字。實測：懷疑時域降噪抹掉脈搏，量完發現現實時間常數的降噪根本不動 1 Hz（§27）→ 不做 |
| **閘門的形狀跟證據的形狀沒對齊** | 同一個閘門在兩種資料下，一個對一個完全反過來。實測：「要 3 段」在「很多短平原」下對，在「一段 36 秒」下把**更多**證據當成更少而拒絕（`docs/PHONE-PPG.md` §26）|
| **小樣本上印「多數是 X」** | n=2 的平手，`>=` 會靜靜選一邊而不說它選了。實測：1-1 平手印成「多數是切不出夠多段」，把真正要緊的那一半埋掉（§26）。兩個數字一律都給 |
| **畫面顯示一個合成數字，卻沒給齊它的組成** | 那個數字就是任意的。實測：品質分數有**六個**分量而畫面只有**四條** bar —— 灌流佔 25（並列最重）連 bar 都沒有，於是 54 分答不出為什麼（`docs/PHONE-PPG.md` §25）。理由不能取代數字：「脈搏訊號偏弱」講不出 5.6/25 |
| **解釋用的算術跟被解釋的東西各寫一份** | 它會漂成一個看起來更合理的第二套說法。共用同一個函式，並用「各列加起來等於那個分數」釘住（§25）|
| **只用理論值訂門檻，不算它實際會遇到的量** | 兩邊都要算。實測：安靜段下限 5 秒是從估計器推的（對的），但沒人算過裝置的平原實際剩幾秒（**5.2**）—— 門檻剛好卡在上面，救援永遠不觸發（`docs/PHONE-PPG.md` §24）|
| **忘記預處理視窗的代價落在別的地方** | 平滑窗是為了不把脈搏讀成 slew，但它同時從**每一段的兩端各扣一截** —— 那個副作用才是卡住實機的東西（§24）|
| **一個狀態被兩條路徑到達，卻只有一句文案** | 文案只能對其中一條。實測：`light_locking` 同時來自良性 fallback 與 `camera_adapting`，於是相機在自己調亮度時畫面說「光已經穿過來了，保持這個位置」，而旁邊證據列正顯示「光場均勻 ✗」（§24）|
| **對使用者改不了的事給「調整動作」的指引** | 那是假指引，而且把責任推給他。相機在自己調增益，換姿勢改不了 —— 要說的是發生什麼事＋那個真的按得到的動作在哪裡（§24）|
| **把閘門量在證據來源以外的地方** | 假影會關掉防著它自己的那道閘門。實測：漂移把**整段**的灌流從 0.006 灌到 0.148，於是 `lowPerfusion` 的擷取被推過灌流門檻、救成 67 bpm。段落是證據 → 灌流就要在段落裡重算（`docs/PHONE-PPG.md` §23）|
| **在註解裡宣稱某條檢查是「承重的那道」而沒有反向驗證過** | 拆掉它如果不會弄紅任何測試，它就是縱深防禦不是承重。照實寫（§23 analyze 的「只有節律」合言就是這種）|
| **用單一參數點驗證一條門檻** | 一個點不是一條曲線。實測：只量了 1.4 秒的漂移（報成 3.58 秒、低於門檻）就以為 4 秒是安全地板 —— 掃過去才發現 0.8 秒報成 4.07 秒、1.2 秒報成 6.21 秒，全部過門（`docs/PHONE-PPG.md` §22）|
| **讓「好消息」成為 fallthrough 分支** | 樂觀的結論要靠**通過一個正向測試**拿到。實測：`NaN` 打敗 null 檢查又打敗兩個 `<` 比較（NaN 的比較全是 false），一路失敗掉進最鼓舞人心的那句話 |
| **把不能上線的程式留在引擎裡當「候選」** | 一個有測試、有文件、看起來隨時可接的候選修法，對下一個 session 是陷阱。`stabiliseGain` 兩個 session 各花一輪重新論證它。量測留文件，程式刪掉（§22）|
| 拿 A 形狀的量測去推 B 形狀的結論 | §20 說「最可能那格救不了」是在**方波**上量的，實機是**平滑漂移**，結論反過來。判準：step/drift ≈ 1.0 是方波，≈0.6 是平滑漂移 |
| 上限／門檻類的斷言用「一般」fixture | fixture 必須是**最長／最壞形**。報告長度上限 `< 24` 自從加了曝光段就一直是空的（fixture 的 exposure 是 null，整段塌成一行），實測完整報告 26 行 —— 它早就違反了自己要守的規則 |
| 用「分數震盪幅度」判斷系統準不準 | z-score 會把幅度正規化。實測訊噪比 0.33 與 0.97 的分數 SD 幾乎一樣（12.2 vs 11.3），**畫面上分不出來**。要判斷準不準只能量雜訊 → `docs/PHONE-PPG.md` §10 |
| 看到「節律讀不到」就預設是通道飽和 | 2026-09-12 實機第二次否決了這個預設：光 100%（沒有削波）而節律仍然 0。先看 `strong_pulse` 有沒有同時出現 —— 灌流好＋節律零 = 帶內有不重複的能量，主要嫌疑是 auto-exposure（`docs/PHONE-PPG.md` §19）|
| 用彩虹（FLIR／jet／rainbow）色階表示「量」 | 彩虹裡每個顏色在這個產品裡都已經有主人（綠=success、青=Clear/ACTIVE、紫=Premium、燒橙=Strain、紅=error、金=SECURED），而且彩虹亮度不單調本來就是爛編碼。表示量用**單一色相、亮度單調**的 sequential ramp（`docs/PHONE-PPG.md` §18）|
| 把 `strong_pulse` 說成「脈搏清楚」 | 它量的是**帶內 AC/DC**，階梯式曝光擾動會讓它**上升**。舊文案會讓畫面同時宣稱脈搏清楚與找不到節律，而強的其實是干擾 |
| user-facing 承諾一個訊號鏈做不到的時間／精度 | `SENSOR_CHOICES` 曾承諾「30 秒建立基線」，實測 30 秒產出 HRV **0/12**，而且有一條測試把那個錯的值鎖著。承諾要綁到能力上（`MIN_SECONDS_FOR_HRV_BASELINE`）|

## Monorepo 架構

```
tenki-emotion-app/
├── packages/engine/      Edge Score 引擎 (scoring, session, baseline, compliance, analytics)
├── packages/scan/        FHZ scan pipeline (原 fdcb 已改名)
├── packages/shared/      design-tokens, zone-config, subscription-tiers, feature-flags
├── domain/               Domain models, contracts, policies, schemas
├── apps/mobile/          Expo / React Native app — Phase C 主戰場
├── apps/preview/         瀏覽器驗證 UI（給 founder 看流程）
├── apps/web/             🔒 Web prototype（凍結，不可修改）
├── core/                 Legacy vanilla JS IIFE 模組（v2，僅作參考）
├── CLAUDE.md             📌 AI 開發策略（本檔，Claude Code 硬規則）
├── SYSTEM.md             📌 跨 AI 產品定位與語言系統（所有 AI 協作者必讀）
├── docs/PLAYBOOK.md      📌 已知陷阱手冊 + 文件優先序（動工前查）
├── scripts/verify.sh     📌 一鍵 merge gate（npm run verify）
├── docs/brand.md         📌 內部品牌語言系統全文（含 dopamine 內部模型）
├── MEMORY.md             📌 Session 記憶與決策紀錄
└── ANTIGRAVITY.md        📌 Antigravity AI workflow rules
```

新代碼一律進 `packages/` / `domain/` / `apps/mobile/`。**不要動 `apps/web/` 或 `core/`。**

## 核心模組（v3 active）

| 模組 | 位置 | 職責 |
|------|------|------|
| Edge Score | `packages/engine/src/scoring/` | 8 維度加權正規化 → 0-100 |
| Decision Intelligence | `packages/engine/src/intelligence/` | 個人決策雷達：drift / twin / calibration proof / black box + evidence 契約（規格 `docs/DECISION-INTELLIGENCE.md`） |
| Session Governance | `packages/engine/src/session/` | modes + templates + timer + gate + violations |
| Baseline | `packages/engine/src/baseline/` | signal-quality-gate + bootstrap (Welford) |
| Phone PPG | `packages/engine/src/biometric/ppg/` | 手機相機 PPG 量測鏈：重取樣→帶通→自相關→拍點→品質閘（規格 `docs/PHONE-PPG.md`，動工前必讀）|
| Pulse Anchor | `packages/engine/src/biometric/pulse-anchor.ts` | 一次擷取＝一個靜息脈搏參考值；四階段基線成形（`docs/PHONE-PPG.md` §11）|
| Signal Integrity | `packages/engine/src/biometric/ppg/signal-quality.ts` + `live.ts` | 四維儀表（接觸／光／穩定／節律）與掃描中的 Pulse Lock |
| 就位閘 | `packages/engine/src/biometric/ppg/capture-readiness.ts` | 擷取開始**以前**的定位閘：只擋接觸，光與晃是 advisory（`docs/PHONE-PPG.md` §17）|
| 覆蓋地圖 | `packages/engine/src/biometric/ppg/coverage-map.ts` | 缺口在「哪裡」：8×8 連續覆蓋場（單一色相色階，不是彩虹）；coverage 與閘門同一個數字；不講方向（`docs/PHONE-PPG.md` §18）|
| 安靜段讀數 | `packages/engine/src/biometric/ppg/quiet-segments.ts` | 相機「停住-跳一下-停住」時，從沒被打擾的那幾段讀脈搏。**靠三段一致，不靠單一視窗**；PRV/呼吸一律 null，品質分數不修補（§23）|
| 曝光穩定度 | `packages/engine/src/biometric/ppg/exposure-stability.ts` | 相機有沒有在自己重調增益：DC 慢速擺動＋**漂移週期**＋時基。週期只說形狀，幅度才說來源（乾淨擷取的 4.4 秒是呼吸，不是相機）（§19／§21）|
| PRV 閘門 | `packages/engine/src/biometric/ppg/beat-template.ts` | 拍形穩定度 —— 唯一看得到感光雜訊的量（§13）|
| Breath Lock | `packages/engine/src/biometric/ppg/breath-lock.ts` | 相機呼吸率的獨立契約與雙來源和解（§14，擷取層未寫）|
| Regulation Evidence | `domain/src/contracts/regulation-evidence.ts` | 自律調節的間接證據契約；刻意沒有 SNS/PNS/LF-HF 欄位 |
| 實機驗收儀表 | `packages/engine/src/biometric/validation-log.ts` | 把 `docs/PHONE-PPG.md` §12 的第 6／14／15 條變成裝置自己算得出來的報告（只記推導值）|
| Noise Floor | `packages/engine/src/baseline/noise-floor.ts` + `ppg/repeatability.ts` | 系統量自己的雜訊，當 z-score 的分母下限（規格 `docs/PHONE-PPG.md` §10）|
| Beat-series HRV | `packages/engine/src/biometric/beat-series.ts` | 胸帶 RR interval → RMSSD/SDNN；沒有 RR 就沒有 HRV |
| Scan Modes | `packages/engine/src/biometric/scan-modes.ts` | quick_check / full_scan / precision，各自能報什麼 |
| Compliance | `packages/engine/src/compliance/` | user-facing copy 審查 |
| FHZ Scan | `packages/scan/src/` | Finger Heat Zone 掃描 pipeline |
| Zone Config | `packages/shared/src/zone-config.ts` | 3 zone 閾值 |
| Tiers | `packages/shared/src/subscription-tiers.ts` | Free / Premium gating |
| Feature Flags | `packages/shared/src/feature-flags/` | Dark launch 控制 |
| Contracts | `domain/src/contracts/` | 跨層型別合約 |
| Policies | `domain/src/policies/` | 商業規則 |

## Dev Strategy

### ✅ Karpathy 四大黃金原則（所有寫 code 任務的底層心法）
> 完整版見 `.claude/skills/karpathy-engineering/SKILL.md`（Claude Code 會自動套用；其他 AI 請手動閱讀）。

1. **Think Before Coding** — 動手前先講清楚假設；需求模糊就問用戶，不盲猜。
2. **Simplicity First** — 只寫解當前問題的最少 code；不過度抽象、不亂加依賴。
3. **Surgical Changes** — 只動該改的地方，修 bug 不順手重構/改格式。
4. **Goal-Driven Execution** — 把任務轉成可驗證目標；修 bug 先寫複現測試再改到綠。

衝突時本檔（CLAUDE.md）的硬規則優先。

### ✅ Plan Mode 優先
任何超過單檔修改的任務先寫 plan，再開工。Plan 對應到 Todo list，Todo 對應到 commit。

### ✅ Commit Per Todo（強制）
> **每個 Plan 裡的 Todo = 一個 Git Commit**

格式：
```
<type>(<scope>): <todo描述>

例：
feat(engine): add 8-dimension Edge Score normalizer
fix(scan): stabilize finger detection on low-light iOS
test(baseline): cover Welford zero-variance edge case
refactor(session): extract timer segment logic
```

規則：
1. 完成一個 Todo → 立即 `git add` + `git commit`
2. 不要累積多個 Todo 才 commit
3. commit message 對應 plan 裡的原文 Todo
4. 翻 log 就能精確找到哪個 Todo 引入 Bug

### ✅ Feedback Loop
- 先寫測試，再做整合
- 跑 benchmark 驗證效能目標
- engine/ 與 scan/ 測試覆蓋率 ≥ 90%

### ✅ 持續更新 CLAUDE.md（最核心）
這份文件是複利工具：
- 被糾正一次 → 寫進這裡 → 下次不再犯
- 架構變動 → 立刻更新 Module 表
- 廢棄詞彙 → 加進「禁止事項」
- ⚠️ 更新規則文件的權限分級（誰可自行改、什麼要先問 founder）與精簡協議見 `.cursor/harness/05_maintenance.md`；本檔硬規則屬 🔴 級 — AI 不得未經 founder 同意修改

## 工作流指令

| 指令 | 作用 |
|------|------|
| `npm run verify` | **一鍵跑完整個 merge gate**（lint + 4 套件 tsc + root/mobile 測試 + preview 語法 + 禁用詞彙）。沒有它的綠燈不算完成；`--quick` 可跳過 mobile |
| `npm test` | 跑 packages + domain 所有測試（Jest，必須全綠才 merge） |
| `cd apps/mobile && npm test` | 跑 mobile 測試（apps/mobile 不在 root workspaces，要分開跑） |
| `npm run lint` | Biome lint（0 errors 才 merge；formatter 未啟用） |
| `npx tsc --noEmit -p <pkg>` | TypeScript 零錯誤檢查（engine / scan / shared / domain 各自跑） |
| `cd apps/mobile && npx tsc --noEmit` | Mobile TypeScript 檢查 |
| `cd apps/mobile && npm start` | 啟動 Expo dev server |

> ⚠️ 測試框架是 **Jest + ts-jest**，不是 vitest（舊文件寫錯已糾正，root 的 vitest 設定已移除）。
> CI：`.github/workflows/ci.yml` 會在 PR 與 push main 時自動跑 lint + typecheck + 全部測試。

## TypeScript 標準
- `strict: true`，禁用 `any`
- 常數要 export 且具名
- 每個 public function 寫 JSDoc
- 用 Zustand 管狀態

## 動畫 / 視覺
- **任何動效先讀 `docs/MOTION-DIRECTION.md`**（動效語言 canonical：tokens、四大語彙、每 surface 引擎、GSAP skill 包路由）
- Reanimated 3 是目標態（新動畫不得用 legacy Animated；既有 core-RN Animated 屬過渡債，原生階段遷移）
- Skia 畫環形圖（禁用 SVG ring）
- EWMA α=0.05 極慢收斂
- 星塵動效「感覺」不能改，保持 v25.8.2 視覺體驗
  - ⚠️ **例外（founder 2026-08-10 兩次授權，範圍就是這麼大，不得外推）**：
    **掃描期間**星塵可以隨實測值變化 —— 色彩（`setTone()`）與**收散**（`setReadout()`）。
    做法是旋轉整條 cyan→purple→pink 漸層並往當下的色收，**不換調色盤**；
    收散只調漂移倍率與整體尺度。⚠️ **粒子數量與 Fibonacci 分布、entrance
    仍然不在授權內**；其他頁面（story / soul-enroll / v6 takeover）也不在。
  - 🔴 **鎖定資產靠「預設值 = 恆等變換」這個結構性質守住，不是靠小心**：
    `setTone` / `setReadout` 沒被呼叫時完全 inert，沒呼叫的頁面逐位元組不變，
    而且 harness 直接驗那件事。新增任何會動到星塵的通道都要照這個做法。
  - 🔴 **訊號正規化成 0..1，不代表它會走遍 0..1** —— 動手前查真實分布。
    2026-08-10 實例：色調第一版吃 `browTension`（兩眉的解剖學距離比值），
    用力皺眉只讓色相動 **0.69°**，founder 實走一句「顏色好像沒變化？」。
    現在吃 `stillness`（每幀、真 0..1、**而且正是畫面要求使用者控制的那個量**）。
  - 🔴 顏色也會宣稱事實：`gold = SECURED`、`cyan = ACTIVE`（`docs/VISUAL-DIRECTION.md` §3）。
    **沒有讀數就不准上 gold** —— 跟文案同一條紅線。
  - 🔴 **產生新顏色之前，先問「這個顏色在這個產品裡是不是已經有主人」**。
    2026-08-10 實例：我擋住了自己要用的 gold，卻讓色相旋轉把 cyan 轉成綠 ——
    而 v6 的 `--good` 就是綠 `#34C759`，等於還沒有結果就亮起「good」。
  - 🔴 **但守的是「整顆球的主色」，不是每一顆粒子**（founder 2026-08-10 裁決）。
    星塵是大面積、流動的多色場，不是一顆訊號燈 —— 單顆粒子是綠的不會被讀成
    「good」。⚠️ 把每顆粒子都擋在語意色外面，會讓可用色域只剩青紫粉一小段弧，
    那正是 founder 連三次說「顏色變化很少」的根源。
    ⚠️ 新守則自己的陷阱：**色相散太開，整顆的平均色會趨近灰 —— 而灰就是
    `--zone-neutral`（Neutral 帶位色）**。`scripts/preview-scan-stardust.mjs`
    有一條主色 ΔE 掃描守著，改任何色彩上下限前先看它。
  - 🔴 顏色吃的是**量得到的東西**（landmark 幾何、位移穩定度、該次 band）。
    **不得宣稱偵測情緒**，也不得有任何 user-facing 文案往那個方向講。

## 語言慣例
- 對話 / commit message / 文件：繁體中文 OK
- 程式碼識別字、API、JSDoc：英文
- User-facing copy：經 Compliance Layer 審查，禁用醫療/金融語言

## AI 工具分工

| 工具 | 角色 |
|------|------|
| Antigravity (Opus 4.6 / Gemini 3.1 Pro) | 桌機主力：功能與畫面實作（`feat/*` 分支） |
| Claude (claude.ai) | 架構決策、code review、文件 |
| Claude Code | 雲端/手機：repo 改進、補邏輯、開 PR、CI & 驗證收尾（Native Module 待 Mac 到手） |

## 部署與手機檢視（詳見 docs/DEPLOYMENT_MAP.md 白話版）

- **固定網址只反映 `main`**：`/v3/` 看最新 v3 UI、`/preview/` 看 onboarding；根網址 `/` 會 307 redirect 到 `/story/`（#152 起，Hero 正式門面）。
- 想在手機瀏覽器看到的東西做在 `apps/preview/`；`apps/mobile` 沒有公開網址，不要編造 Expo/TestFlight 連結。
- merge 前預覽：GitHub PR 頁的 Vercel bot 留言有分支 preview 連結。
  **推了 preview 改動就必須主動附上可直接點的實走網址**（含路徑，founder 2026-08-07 指示）——
  沒附等於沒做完。取得法與備援（`list_deployments` 的 `meta.branchAlias`）見 `docs/PLAYBOOK.md` §4。
- 新增 route 時要同步更新 `docs/DEPLOYMENT_MAP.md` + `.json`。

## Session 結束時
更新 `MEMORY.md` 記錄：本次做了什麼、遇到的坑、下次接手點。
規則（見 MEMORY.md 頂部協議）：**新條目一律加在檔案最上方**；同類教訓第二次出現 → 提煉成 `docs/PLAYBOOK.md` 一條「情境 → 規則」。
若有任何「我這次糾正了 AI，但 CLAUDE.md 沒寫」的情況 → 補進本檔。
