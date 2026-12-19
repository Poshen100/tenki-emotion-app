/**
 * decision-outcome.js — 決策收束的**唯一判定來源**。
 *
 * ═══════════════════════════════════════════════
 * 為什麼要有這支檔案
 * ═══════════════════════════════════════════════
 * 「算不算紀律」這個判定在 preview 裡曾經有三份實作，每一份都獨立漂移過：
 *
 * 1. 2026-08-07 `segColor()` 沒跟上 #219 的 tag 更名 → 同一筆決策，
 *    完成率說 100%、正下方的軌跡條卻畫成破戒橘。
 * 2. 2026-08-09 模板代號在標題與資料表各記一份 → 介面漏出內部 id。
 * 3. 2026-08-09 **跨檔漂移，最嚴重的一次**：`decision-alert.js` 改用新語意
 *    （`judged_entered` / `judged_stood_down`）之後，`/v3/` 的
 *    `isDisciplinedV6()` 仍然只認舊的 `stayed_disciplined` / `timed_out` ——
 *    於是**在 decision-alert 看到 100%，進到 /v3/ Session 變 0%**。
 *    兩邊共用同一個 store，資料確實存進去了，只是收端聽不懂寫端的方言。
 *
 * 前兩次是同檔內、grep 得到；第三次跨檔，沒人會想到去對照另一個檔案。
 * 所以判定被搬到這裡：**兩個頁面都載這一支，各自的區域實作全部刪掉。**
 *
 * ⚠️ **刻意不提供 fallback**（「載不到就用本地那份」）—— 那等於又生出第二份判定，
 * 正是這支檔案要消滅的東西。本檔是同源靜態檔，可靠度與該頁自己的 JS 相同。
 *
 * ⚠️ 這裡是 vanilla JS：preview 不能 import `domain/`（CLAUDE.md 架構限制），
 * 所以本檔是 `domain/src/policies/decision-outcome.ts` 的**鏡射**。
 * 兩邊改動要同步，語意見該檔。
 *
 * @see docs/PLAYBOOK.md §6「判定只能有一個來源」
 */
(function (global) {
  'use strict';

  // ═══════════════════════════════════════════════
  // 語意斷點（2026-08-04，founder 實走）
  // ═══════════════════════════════════════════════
  // 舊語意問「有沒有走完計時器」，於是 11 秒就判定進場被打成「提前收束」、紀律 0%。
  //
  // 新語意只問一件事：**你有沒有做出判定。**
  //   judged_entered          判定成立並進場        → 紀律
  //   judged_stood_down       判定不成立、放棄      → 紀律（無觸發 → 不交易）
  //   abandoned_no_judgment   離開/逾時而從未判定   → 不算紀律
  // 時間不再進入這個判斷，只作為事實脈絡呈現。
  // ═══════════════════════════════════════════════

  /** 統一決策 store 的 key。快訊決策與 v6 計時器決策合流成同一份節奏歷史。 */
  var STORE_KEY = 'tenki.alert.outcomes.v1';

  /** 新語意標記，寫進每一筆新紀錄，供統計辨識語意斷點。 */
  var JUDGMENT_SCHEMA = 'structure_watch_v1';

  /** 新語意裡算紀律的 tag。 */
  var DISCIPLINED_TAGS = ['judged_entered', 'judged_stood_down'];

  /**
   * 舊語意裡算紀律的 tag。**仍要認得** —— 既有紀錄不重寫、也不丟棄。
   * v6 的計時器決策至今仍寫這一組（它量的就是「有沒有走完計時器」），
   * 那在它自己的語境裡是對的，所以這裡照認。
   */
  var LEGACY_DISCIPLINED_TAGS = ['stayed_disciplined', 'timed_out'];

  /**
   * 這筆收束算不算紀律。**畫面上任何跟紀律有關的數字、顏色、文案都要走這一支。**
   *
   * @param {string} tag - 紀錄裡的 `outcomeTag`。
   * @returns {boolean}
   */
  function isDisciplined(tag) {
    return DISCIPLINED_TAGS.indexOf(tag) !== -1
      || LEGACY_DISCIPLINED_TAGS.indexOf(tag) !== -1;
  }

  // ═══════════════════════════════════════════════
  // 略過 —— 看過快訊但沒有進入決策
  //
  // 它**不在紀律這條軸上**。`isDisciplined()` 的兩個答案是「做了判定」與
  // 「該判定卻沒判定」，而略過是第三件事：他看了、答了形狀那一題、
  // 然後決定今天不走這一趟。那不是紀律，也不是破紀律。
  //
  // 鏡射 `domain/src/contracts/alert-dismissal.ts`（語意的來源）。
  // ═══════════════════════════════════════════════

  /** 「看過、答了那一題、沒有進入決策」的 outcomeTag。 */
  var DISMISSED_AT_ARRIVAL = 'dismissed_at_arrival';

  /**
   * 不算一次決策的 tag。
   *
   * 🔴 **denylist，不是 allowlist。** 反過來寫（只認得兩個 `judged_*`）會
   * 把既有紀錄與 v6 的舊語意 tag 一起靜靜丟掉 —— 那是資料損失，不是過濾。
   */
  var NON_DECISION_TAGS = [DISMISSED_AT_ARRIVAL];

  /**
   * 這一筆是略過嗎。
   *
   * @param {string} tag - 紀錄裡的 `outcomeTag`。
   * @returns {boolean}
   */
  function isDismissal(tag) {
    return tag === DISMISSED_AT_ARRIVAL;
  }

  /**
   * 這一筆算不算一次決策。
   *
   * @param {string} tag - 紀錄裡的 `outcomeTag`。
   * @returns {boolean}
   */
  function countsAsDecision(tag) {
    return NON_DECISION_TAGS.indexOf(tag) === -1;
  }

  /**
   * 只留下算一次決策的那些紀錄。
   *
   * 🔴 **畫面上每一個「N 次」與每一個比率的分母都要走這一支。** 略過要被
   * 看見（混在同一條時間軸、中性色、空心點），但它不得進任何分子或分母。
   * 最危險的不是比率，是**減法**：`count - entered - stoodDown` 會把一筆
   * 略過算成「離開時沒有判定」—— 一個他從來沒做過的指控。
   *
   * ⚠️ **不要用在讀寫路徑上**（`saveOutcome` / `writeTradeResultById` /
   * `acceptReturnTicket` / `existingField` / `openSessionDetail`）—— 那些
   * 地方讀整份 store 再寫回去，在那裡過濾一次就等於靜靜刪掉資料。
   *
   * @param {Array<Object>} list - 整份 store。
   * @returns {Array<Object>} 算決策的那些（順序不變）。
   */
  function decisionRecords(list) {
    if (!list || !list.length) return [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && countsAsDecision(list[i].outcomeTag)) out.push(list[i]);
    }
    return out;
  }

  /**
   * judgment → outcomeTag。
   *
   * @param {'entered'|'stood_down'|'abandoned'} judgment
   * @returns {string}
   */
  function resolveOutcomeTag(judgment) {
    if (judgment === 'entered') return 'judged_entered';
    if (judgment === 'stood_down') return 'judged_stood_down';
    return 'abandoned_no_judgment';
  }

  /**
   * outcomeTag → 結果軸的預設值。`domain/src/contracts/trade-result.ts` 的鏡射。
   *
   * 🔴 **在紀錄產生的當下就要寫**，不能等使用者按收束頁的收尾鍵 ——
   * 他判定「進場」之後直接關掉收束頁是很正常的事，而那樣寫出來的紀錄會沒有
   * 這一欄 → 讀回來是 `null` → `countsAsTrade` 回 false → **那筆交易從當日
   * 計數裡整個消失**：額度永遠用不完、面板照樣彈，畫面上完全看不出異狀。
   *
   * 🔴 放在這支共用模組而不是兩頁各抄一份：`/v3/` 建立紀錄、`/decision-alert/`
   * 之後細化它，兩邊對同一個映射的理解必須是同一份（本檔存在的理由）。
   *
   * 對照：
   *   `judged_entered`        → `pending`（交易發生了，結果待回填，**算一筆**）
   *   `judged_stood_down`     → `no_entry`（推導，不再問一次）
   *   `abandoned_no_judgment` → `null`（連有沒有交易都不知道，不猜）
   *   舊語意的 tag            → `null`（倒數模式不是節奏規則的流程）
   *
   * @param {string} outcomeTag
   * @returns {string|null}
   * @see docs/TRADINGVIEW-ALERT-SPEC.md §9b
   */
  function defaultTradeResult(outcomeTag) {
    if (outcomeTag === 'judged_entered') return 'pending';
    if (outcomeTag === 'judged_stood_down') return 'no_entry';
    return null;
  }

  // ═══════════════════════════════════════════════
  // 日界節奏（§6.1 贏停 / 雙輸熔斷）—— `domain/src/policies/day-cadence.ts`
  // 與 `domain/src/contracts/trade-result.ts` 的鏡射
  // ═══════════════════════════════════════════════
  // ⚠️ preview 不能 import `domain/`（CLAUDE.md 架構限制），所以這裡是手抄。
  // 🔴 這個 repo 為鏡射漂移付過三次學費（同一筆決策，一頁 100%、另一頁 0%）——
  //    `scripts/preview-drift.mjs` 的做法是逐一比對兩邊的常數值與每一句文案，
  //    這一段照同一個方式被守著：改這裡**必須**同時改 domain，否則守門會紅。
  // 🔴 本段**只報事實，不報該怎麼做**：回傳「今天幾筆、上一筆怎麼結束」，
  //    不回傳任何指示。`contextZh` 可以逐字上畫面（已過合規層）。

  /**
   * 結果三選一的畫面文案 —— `domain/src/contracts/trade-result.ts` 的鏡射。
   *
   * 🔴 **住在這裡而不是各頁各寫一份**：收束頁（`/decision-alert/`）問這一題，
   * Session 詳情（`/v3/`）回填同一題。兩份清單遲早漂移，而漂移的那一份會讓
   * 同一筆紀錄在兩頁顯示不同的結果。
   *
   * 🔴 文案不得用自然的交易詞彙：`PROHIBITED_VOCABULARY_ZH` 擋掉
   * 獲利／虧損／停損／停利，所以「獲利了結」「停損」都不能上畫面。
   * 這三句是實際跑過 `findProhibitedTerms` 確認乾淨的。
   * ⚠️ 內部識別字（`profit_taken` / `stopped_out`）不受此限 —— 那是 persisted contract。
   *
   * 🔴 沒有第四顆「還沒有結果」：那是**未選取**的狀態（值＝ `pending`）。
   * 多一顆可切換的晶片會讓「取消選取」變成兩個意思。
   */
  var TRADE_RESULT_CHIPS = [
    { value: 'profit_taken', label: '達到目標' },
    { value: 'stopped_out', label: '觸及保護價' },
    { value: 'scratch', label: '打平出場' },
  ];

  /**
   * 這一筆**還在等結果**嗎。
   *
   * 🔴 住在這支共用模組的理由跟 `defaultTradeResult` 一樣：Session 列表、
   * Session 詳情、未來任何想提醒的面都要用**同一個判準**。兩份實作遲早漂移，
   * 而漂移的那一份會讓同一筆紀錄在一頁「待填」、另一頁「已完成」。
   *
   * 🔴 只有 `judged_entered` 會等結果 —— 另外兩條路的結果是**推導**出來的
   * （判定不成立 ＝ `no_entry`、未判定就離開 ＝ `null`），它們沒有在等任何人。
   *
   * ⚠️ 也收 `undefined`：契約之前寫的紀錄根本沒有這一欄。那種紀錄**不算在等**
   * —— 我們連它有沒有交易都不知道，催使用者去填一個他也回答不了的問題，
   * 等於把「我們沒存」說成「你沒填」。所以舊紀錄走 `tradeResult === undefined`
   * 這一支時要看 `outcomeTag`：它是 `judged_entered` 才算真的在等。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {boolean}
   */
  function awaitsResult(rec) {
    if (!rec || rec.outcomeTag !== 'judged_entered') return false;
    var r = rec.tradeResult;
    return r === 'pending' || r === null || r === undefined;
  }

  /**
   * 這一筆是**事後補記**的嗎。
   *
   * 補記 ＝ 這段決策真的發生過，但**不是在 App 裡跑的**（founder 2026-10-09：
   * 「我昨天…依照計劃進場完成，但是後面這一段就沒有記錄到。我今天才補進去」）。
   * 在這之前，建檔的唯一方式是**現在跑一次** —— 於是昨天的事變成今天的時間戳
   * 加上一個 17 秒的「用時」，而那個數字是假的。
   *
   * 🔴 一個以「絕不捏造」為核心承諾的產品，不能讓使用者**為了留下紀錄而捏造**。
   *
   * @param {Object} rec
   * @returns {boolean}
   */
  function isBackfilled(rec) {
    return !!rec && rec.source === 'backfill';
  }

  /**
   * 這一筆的時間戳**只精確到天**嗎。
   *
   * 🔴 補記時我們知道「哪一天」，不知道「幾點」。印一個時間出來就是宣稱一件
   * 不知道的事 —— 所以時間戳帶 `tsPrecision: 'day'`，讀端印日期、不印時刻。
   * ⚠️ 沒有這個欄位 ＝ 分鐘級（所有既有紀錄），行為一個字都不變。
   *
   * @param {Object} rec
   * @returns {boolean}
   */
  function isDayPrecision(rec) {
    return !!rec && rec.tsPrecision === 'day';
  }

  /**
   * 補記那一天的時間戳：**該日 ET 的中午**。
   *
   * 🔴 為什麼不是當地中午：這個方法論的「一天」是 **ET 交易日**
   * （`resolveTradingDayKey`），而日界節奏 §6.1 按它計數。使用者在台北挑
   * 「10/8」，指的是 10/8 那個**盤**，不是台北的 10/8 —— 兩者差一整個日界。
   *
   * ⚠️ 16:30 UTC ＝ EDT 的 12:30 或 EST 的 11:30，兩種都穩穩落在同一個 ET 日的
   * 正中間，不必處理日光節約的切換，也不會卡在午夜邊界上。
   *
   * @param {string} ymd `YYYY-MM-DD`（`<input type="date">` 的值）
   * @returns {?number} epoch ms；格式不對回 null（不猜一個日期）
   */
  function backfillTsFor(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 16, 30, 0);
  }

  /** 方法論的時鐘：交易日是 ET 日，不是 UTC 日。 */
  var TRADING_DAY_TZ = 'America/New_York';

  /** §6.1 頻率：每天 1–2 筆。 */
  var DAILY_TRADE_BUDGET = 2;

  var DAY_CADENCE_STATES = [
    'fresh', 'second_chance', 'stop_after_win', 'holding_runner', 'runner_stopped',
    'circuit_break', 'day_complete',
  ];

  /**
   * 這筆結果算不算當日的一筆交易。
   * 🔴 `pending`（結果還沒回填）**算**：交易發生了，只是結果未知。
   * 當成不算的話當日額度永遠用不完 —— 見 trade-result 契約檔頭。
   * ⚠️ 也收 `undefined`（契約之前寫的紀錄根本沒有這一欄）。
   */
  function countsAsTrade(result) {
    return result !== null && result !== undefined && result !== 'no_entry';
  }

  /** 只有停損算輸（平手不算 —— 熔斷是為了止血，平手沒有在流血）。 */
  function isLoss(result) { return result === 'stopped_out'; }

  /** 只有達到目標算贏（`pending` 不算 —— 未知不等於好）。 */
  function isWin(result) { return result === 'profit_taken'; }

  /**
   * 某個時刻屬於哪一個 ET 日。
   * ⚠️ **不得**改用 UTC 日界（`toISOString`）—— 那會在 ET 19:00／20:00 換日，
   * 把傍晚的交易歸到隔天。`en-CA` 直接吐 YYYY-MM-DD，DST 交給 `Intl`。
   */
  function resolveTradingDayKey(nowMs) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: TRADING_DAY_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(nowMs));
  }

  /**
   * 贏了的第一筆落在哪一種贏停（profit protection mode，founder 2026-12-12）。
   *
   * 🔴 只有「說出 runner 在哪裡」的那兩個回答有自己的狀態。`cut_early`、
   *    `no_runner` 與**沒答**全部留在 `stop_after_win` —— 那句事實行對 runner
   *    什麼都不宣稱。把它們映到 `holding_runner` 會讓畫面對一個他自己砍掉的、
   *    根本沒留的、或從沒回答過的 runner 說「還在跑」。
   *    「沒答 ≠ 一個值」對**文案**同樣適用：一個狀態的事實行就是一個宣稱。
   *
   * 🔴 落空的那一邊刻意是**鎖著**的。`runner_stopped` 是唯一會解除快訊收摺的
   *    狀態，所以凡是推不出來的，行為逐字維持今天的樣子。
   *
   * ⚠️ `cut_early` 仍然鎖著是承重的那一行：規則說的是 runner **被掃出場**，
   *    不是他自己砍掉的。那個差別就是「綠轉紅」的入口。
   *
   * @param {string|undefined} runnerOutcome
   * @returns {string}
   */
  function resolveWinState(runnerOutcome) {
    if (runnerOutcome === 'still_running') return 'holding_runner';
    if (runnerOutcome === 'structure_failed') return 'runner_stopped';
    return 'stop_after_win';
  }

  function cadenceContext(state, tradesToday) {
    // 🔴 原本是「今天還沒有決策紀錄」—— 今天有不進場的紀錄時那是假的
    //    （兩筆判定不成立照樣 tradesToday = 0）。這個狀態唯一知道的是
    //    「今天沒有任何紀錄說他進場了」。理由全文在 day-cadence.ts。
    if (state === 'fresh') return '今天還沒有進場的紀錄';
    if (state === 'stop_after_win') return '今天第 1 筆 · 上一筆達到目標';
    if (state === 'holding_runner') return '今天第 1 筆 · runner 還在跑';
    if (state === 'runner_stopped') return '今天第 1 筆 · runner 結構失效才出';
    if (state === 'second_chance') return '今天第 1 筆 · 已收束';
    if (state === 'circuit_break') return '今天 2 筆 · 兩筆都觸及保護價';
    return '今天已完成 ' + String(tradesToday) + ' 筆';
  }

  /**
   * 今天走到哪裡了。
   * @param {Array<{ts:number, tradeResult:string|null, runnerOutcome:(string|undefined)}>} records
   * @param {number} nowMs
   * @returns {{tradesToday:number, state:string, contextZh:string}}
   */
  function resolveDayCadence(records, nowMs) {
    var today = resolveTradingDayKey(nowMs);
    var todays = (records || []).filter(function (r) {
      return r && countsAsTrade(r.tradeResult) && resolveTradingDayKey(r.ts) === today;
    }).slice().sort(function (a, b) { return a.ts - b.ts; });

    var tradesToday = todays.length;
    var state;
    if (tradesToday === 0) state = 'fresh';
    else if (tradesToday === 1) {
      state = isWin(todays[0].tradeResult)
        ? resolveWinState(todays[0].runnerOutcome)
        : 'second_chance';
    } else if (isLoss(todays[0].tradeResult) && isLoss(todays[1].tradeResult)) {
      state = 'circuit_break';
    } else {
      state = 'day_complete';
    }
    return { tradesToday: tradesToday, state: state, contextZh: cadenceContext(state, tradesToday) };
  }

  /**
   * 讀統一 store。壞資料一律當成空陣列 —— 讀不到歷史不該讓整頁掛掉。
   *
   * @returns {Array<Object>}
   */
  function load() {
    try {
      var all = JSON.parse(localStorage.getItem(STORE_KEY));
      return Array.isArray(all) ? all : [];
    } catch (e) {
      return [];
    }
  }

  // ═══════════════════════════════════════════════
  // 呈現對照 —— 紀錄要**認得出自己是誰**
  // ═══════════════════════════════════════════════
  // 2026-08-09：判定修好之後，Session 頁的百分比對了，我就宣告「接通了」。
  // 但那筆決策到了 /v3/ 長成這樣：
  //     ❤️ ES1!  ·  15:23 · 未達 Readiness · 0:04  ·  [已記錄]
  // 四處都錯，而且**沒有一處會報錯**（全是 `|| fallback`）。
  // ⚠️ 教訓：**一個數字對了不等於這筆紀錄被認得。**
  // 所以呈現對照也收進這裡，跟判定同一個來源。

  /**
   * 模板 id 對照：快訊決策寫的是 engine 的 `TraderTemplateId`
   * （`FBD` / `CANSLIM` / `MODE_2`，persisted contract），
   * 而 v6 的 `TEMPLATES` 用自己的一套 key。**兩套從來沒對上** ——
   * `TEMPLATES['FBD']` 是 undefined，於是決策失去方法論身分、
   * fallback 成一顆灰色心跳圖示加上 symbol。
   *
   * ⚠️ **兩邊的 id 都不改** —— engine 那組是持久化契約，v6 那組是它自己的表；
   * 動任何一邊都會弄壞既有紀錄。這裡只做翻譯。
   */
  /**
   * v6 key → 顯示名。**與 `v6/index.html` 的 `TEMPLATES[*].name` 同字**。
   * 自訂模板（使用者自己建的，id 是亂數）不在這裡 —— 那是刻意的：
   * 收束頁只會為快訊決策開啟，而快訊一律走這三個交易者模板。
   */
  var TEMPLATE_NAME = {
    CANSLIM_GS: 'Canslim GS',
    CANSLIM_HIGH_RS: 'Canslim High RS',
    MANCINI_FBD: 'Mancini FBD',
    WORK_FOCUS: 'Work Focus',
    HEALTH_STRESS: 'Health Stress',
    EXERCISE: 'Exercise',
  };

  var TEMPLATE_ID_TO_V6 = {
    FBD: 'MANCINI_FBD',
    CANSLIM: 'CANSLIM_GS',
    MODE_2: 'CANSLIM_HIGH_RS',
  };

  /**
   * 收束結果的呈現。**新舊語意都要有** —— 少了哪一個，那一筆就會掉進
   * fallback 變成灰色的「已記錄」，看起來像沒被認得。
   *
   * `cls` 對應 v6 既有的 badge 樣式（win / breakeven / loss），
   * `dot` 對應 Timeline 的點類別，`fill` 是點的顏色。
   */
  // 🔴 `fill` 吃的是**這筆紀錄在不在紀律那條軸上**，不是每個 tag 各挑一個顏色。
  // 軸上兩端各一色（判定了／該判定卻沒判定），**軸外一色**（略過 —— 他看過、
  // 答了形狀那一題、然後沒有進入決策）。三色就是這條軸的全部形狀。
  // 上面那條規則（「畫面上任何跟紀律有關的數字、顏色、文案都要走這一支」）
  // 原本沒有掃到這裡：Timeline 的點與 strip 各自寫死三個色，於是
  //   · `judged_entered` 綠、`judged_stood_down` 青 —— **兩個都算紀律，卻不同色**
  //   · 而 `/decision-alert/` 收束頁的 `segColor()` 早就是照紀律分兩色的
  // 同一件事兩頁兩種畫法，其中一種一定是假的。現在兩邊同一條規則。
  //
  // ⚠️ 順帶修掉一個更硬的錯：Timeline 的圖例寫的是**舊語意**
  // （跟著流程／完整走完／提前收束），而新紀錄走的是判定語意 ——
  // 一個判定「不成立」的紀錄，圖例會告訴使用者那個點的意思是「完整走完」。
  //
  // 🔴 綠退場的理由不是不好看：`--good #34C759` 在三種色盲下同時撞掉
  // gold(10.2) / Clear(12.5) / Strain(12.5) / amber(13.5)，而門檻是 20
  // （`docs/VISUAL-DIRECTION.md` §3.8）。**它可以當表面，不能當宣稱** ——
  // 而這裡正是「一顆沒有字的彩色圓點」。
  var FILL_ALIGNED = 'var(--zone-clear)';
  var FILL_OFF = 'var(--zone-strain)';
  // 🔴 軸外只能是**中性灰** —— 略過沒有好壞，給它任何語意色都是在宣稱一件
  //    沒發生的事。⚠️ 但灰已經被「認不得的 tag」當 fallback 用了
  //    （v6 `outcomeDotV6` 的 `--n-400`），所以**形狀也要不同**：略過畫
  //    空心環，三個既有的點都是實心（`docs/VISUAL-DIRECTION.md` §3.8：
  //    一個宣稱不能只靠顏色承載）。
  var FILL_OFF_AXIS = 'var(--n-400)';
  var OUTCOME_VIEW = {
    // 新語意（structure_watch_v1）
    judged_entered: { text: '判定成立 · 已進場', badge: '判定成立', cls: 'win', dot: 'entry', fill: FILL_ALIGNED, hollow: false },
    judged_stood_down: { text: '判定不成立 · 未進場', badge: '判定不成立', cls: 'win', dot: 'exit', fill: FILL_ALIGNED, hollow: false },
    abandoned_no_judgment: { text: '沒有做出判定', badge: '未判定', cls: 'loss', dot: 'cancel', fill: FILL_OFF, hollow: false },
    // 軸外（看過但沒有進入決策）—— 中性灰 + 空心環，不是第三種評價
    dismissed_at_arrival: { text: '看過 · 沒有進入決策', badge: '沒出手', cls: 'noted', dot: 'noted', fill: FILL_OFF_AXIS, hollow: true },
    // 舊語意（既有紀錄，仍要認得）
    stayed_disciplined: { text: '跟著流程完成', badge: '跟著流程', cls: 'win', dot: 'entry', fill: FILL_ALIGNED, hollow: false },
    // ⚠️ `cls` 原本是 'breakeven'，但 `timed_out` 在 LEGACY_DISCIPLINED_TAGS 裡 ——
    //    也就是說同一筆紀錄，`isDisciplined()` 說算紀律、徽章卻印中性的「breakeven」。
    //    跟 fill 同一條規則：跟紀律走。
    timed_out: { text: '完整走完', badge: '完整走完', cls: 'win', dot: 'exit', fill: FILL_ALIGNED, hollow: false },
    broke_discipline: { text: '提前收束', badge: '提前收束', cls: 'loss', dot: 'cancel', fill: FILL_OFF, hollow: false },
  };

  /**
   * 取這筆紀錄的呈現。查不到就回 null —— **由呼叫端決定怎麼誠實地留白**，
   * 這裡不編一個看起來像結果的預設值。
   *
   * @param {string} tag
   * @returns {?{text:string, badge:string, cls:string, dot:string, fill:string, hollow:boolean}}
   */
  function outcomeView(tag) {
    return OUTCOME_VIEW[tag] || null;
  }

  /**
   * 把快訊決策的 templateId 翻成 v6 的 key。翻不了就回原值
   * （v6 自己寫的紀錄本來就是 v6 的 key，不需要翻譯）。
   *
   * @param {string} templateId
   * @returns {string}
   */
  function toV6TemplateId(templateId) {
    return TEMPLATE_ID_TO_V6[templateId] || templateId;
  }

  /**
   * 模板的**顯示名**。
   *
   * 🔴 2026-09-09 founder 實走抓到：`/decision-alert/` 的收束頁把
   * **內部 id 直接印在畫面上** —— 標題與軌跡表的「標的」列都是
   * `ES1! · MANCINI_FBD`。同一筆紀錄在 `/v3/` 的 Session 詳情印的卻是
   * 正確的 `ES1! · Mancini FBD`（那邊查了 `TEMPLATES[...].name`）。
   * 根因是 `acceptReturnTicket()` 寫 `tplName: rec.templateId` ——
   * **拿 id 當名字**。
   *
   * ⚠️ 這正是送審檢查表 #18 與「MODE_2 不得出現在任何 user-facing 文字」
   * 擋的那一類，而那條斷言只守模板選單、沒有守收束頁，所以一路綠著。
   *
   * 名字放這裡的理由跟 `OUTCOME_VIEW` 一樣：**兩頁看同一筆紀錄，
   * 就不能各自有一份講法**。來源是 `apps/preview/v6/index.html` 的
   * `TEMPLATES`（v6 是這些名字的主人），這裡是它的鏡射 —— 加模板要同步。
   *
   * 🔴 查不到就回 `null`，**不回原值** —— 回原值就是把 id 印上畫面，
   * 正是這支函式存在的理由。由呼叫端決定怎麼誠實地留白。
   *
   * @param {string} templateId - 可以是 engine 的 id 或 v6 的 key。
   * @returns {?string} 顯示名，或 null（不認得）。
   */
  function templateName(templateId) {
    return TEMPLATE_NAME[toV6TemplateId(templateId)] || null;
  }

  // ═══════════════════════════════════════════════
  // 「我在什麼狀態下最跟得住自己的流程」
  //
  // ⚠️ 這是 `domain/src/policies/readiness-band.ts` 的
  // `summarizeDisciplineByBand()` 的鏡射（preview 不能 import domain）。
  // 語意以該檔為準，兩邊改動要同步 —— 跟本檔其餘部分同一個規矩。
  //
  // 🔴 那支的 doc comment 自己就把誠實規則寫死了：
  //   "Records without a reading are excluded — they cannot be attributed to a
  //    band, and guessing one would fabricate the very insight this exists to give."
  // 所以沒有 `readingAtDecision` 的紀錄（2026-09-08 之前的全部）一律排除，
  // 而**排除了幾筆要講出來** —— 不講就變成「用一半的資料宣稱一個全貌」。
  //
  // 🔴 **過期的讀數也不算**（2026-09-10 加）。`staleAtDecision` 這個旗標
  // 寫進去了卻沒有人讀 —— founder 實走時 Baseline 是「49 小時前 校準」，
  // 而一筆用它跑完的決策被歸給了 **Clear**（實測 `attributed:1 excluded:0`）。
  // 但這張圖問的是「我**按下判定那一刻**在什麼狀態」，49 小時前量的東西
  // 答不出來 —— 那正是上面那句 doc comment 說的 fabricate。
  // ⚠️ 而且它跟這個 app 自己的標準打架：Hero 超過 15 分鐘就印「讀數已過期 ·
  // 到 Scan 掃一次」。閾值不另訂，直接沿用寫紀錄那一端的
  // `READING_FRESHNESS_MS_V6` —— 旗標在存檔時就算好了，這裡只是**讀它**。
  // ⚠️ 「沒有讀數」與「讀數已過期」是**兩件事**，排除數要分開回，
  // 合成一句就是「把不知道講成沒發生」的同一家族。
  //
  // 🔴 樣本 < MIN_BAND_SAMPLES_FOR_RATE 時 `rate` 回 null ＝「還不夠說」，
  // 不是 0。UI 要印「資料累積中」，不是一個吵雜的百分比。
  // ═══════════════════════════════════════════════

  /** 一個帶位至少要幾筆才值得給比率。與 domain 同值。 */
  var MIN_BAND_SAMPLES_FOR_RATE = 3;

  /** 帶位順序，clear → strain。 */
  var BAND_ORDER = ['clear', 'neutral', 'strain'];

  /**
   * 為什麼一筆紀錄歸不出帶位。`null` ＝ 歸得出來。
   *
   * @param {object} rec
   * @returns {'no_reading'|'stale'|null}
   */
  function bandExclusionReason(rec) {
    var r = rec && rec.readingAtDecision;
    if (!r || BAND_ORDER.indexOf(r.band) < 0) return 'no_reading';
    // 🔴 只有 `=== true` 才算過期。`readingAtDecision` 與 `staleAtDecision`
    // 是**同一顆 commit 加進去的**，所以有讀數就一定有這個旗標 ——
    // undefined 是一個現實中不存在的形狀。真的遇到就不放進「已過期」那一格
    // （說不出口的事不要說），而不是為它發明第三個桶。
    if (r.staleAtDecision === true) return 'stale';
    return null;
  }

  /**
   * 從紀錄推出「這一筆是在哪個帶位做的」。
   *
   * @param {object} rec
   * @returns {'clear'|'neutral'|'strain'|null} null = 這筆歸不出帶位（沒讀數或已過期）
   */
  function bandOfRecord(rec) {
    if (bandExclusionReason(rec)) return null;
    return rec.readingAtDecision.band;
  }

  /**
   * Summarizes discipline completion grouped by the band the decision was
   * taken in. Mirrors domain's `summarizeDisciplineByBand`.
   *
   * @param {object[]} records
   * @returns {{stats:object[], attributed:number, excluded:number,
   *            excludedNoReading:number, excludedStale:number, total:number}}
   */
  function disciplineByBand(records) {
    // 🔴 分母要先把軸外那些拿掉。一筆略過**本來就有讀數**（抵達面板量的），
    //    所以它會乾乾淨淨地歸進某個帶位，然後以「這個帶位有一筆不算紀律」
    //    的身分壓低那一格 —— 而他那一刻根本沒有做任何決策可以不紀律。
    //    這是整條污染清單裡最難看出來的一處：它不但不報錯，還歸得很合理。
    var list = decisionRecords(Array.isArray(records) ? records : []);
    var stats = [];
    var attributed = 0;
    for (var i = 0; i < BAND_ORDER.length; i++) {
      var band = BAND_ORDER[i];
      var inBand = list.filter(function (r) { return bandOfRecord(r) === band; });
      attributed += inBand.length;
      // ⚠️ `isDisciplined` 吃的是 **tag 字串**，不是紀錄物件。
      // 直接 `.filter(isDisciplined)` 會全部回 false —— 而畫面上長出來的是
      // 一張「每個帶位都 0%」的**看起來很合理**的圖。第一版就是這樣，
      // 是把圖畫出來看才發現的。
      var disciplined = inBand.filter(function (r) {
        return isDisciplined(r && r.outcomeTag);
      }).length;
      stats.push({
        band: band,
        total: inBand.length,
        disciplined: disciplined,
        rate: inBand.length >= MIN_BAND_SAMPLES_FOR_RATE ? disciplined / inBand.length : null,
      });
    }
    var noReading = 0;
    var stale = 0;
    for (var j = 0; j < list.length; j++) {
      var why = bandExclusionReason(list[j]);
      if (why === 'no_reading') noReading += 1;
      else if (why === 'stale') stale += 1;
    }
    return {
      stats: stats,
      attributed: attributed,
      excluded: list.length - attributed,
      excludedNoReading: noReading,
      excludedStale: stale,
      total: list.length,
    };
  }

  // ═════════════════════════════════════════════════
  // 🔴 判定後來改了 —— 「先不動，後來還是照計劃進場」
  //
  // founder 2026-10-09 的那一天：掃描 → 標「先不動」→ 等了快一個小時 →
  // 依計劃進場 → 完成。而 `renderResultBackfill()` 的那一格只在
  // `judged_entered` 出現，所以**填結果那一格在他那一筆上是隱藏的** ——
  // 一般情況下那是對的（看了沒做沒有結果可填），但他的「先不動」後面接的是
  // 一次真的交易，而**判定在當時是終局的：沒有任何路可以說「後來我進場了」**。
  //
  // founder 2026-10-12 裁決：**算一筆，判定可以後來改。**
  // （另外兩個選項是「加第三個判定出口（等觸發）」與「維持兩筆只把路指出來」。）
  //
  // 🔴 改寫一筆已存在的紀錄，所以**原始判定必須留得住**：翻 `outcomeTag` 的
  //    同時把舊值寫進 `originalOutcomeTag`，詳情頁據此印「當時判定不成立 ·
  //    後來進場」。少了它，這筆紀錄就不再說得出使用者當時判了什麼 ——
  //    而這個 app 的全部價值就是那句話還在。
  // 🔴 **沒有 `enteredAt`。** 使用者按下按鈕的那一刻**不是他進場的時刻**
  //    （他可能收盤後才回來按）。`Date.now()` 塞進去就是 CLAUDE.md 禁止的
  //    「量不到就填一個合理的預設值」。等待時長要有真的進場時間才算得出來，
  //    那是 `docs/DECISION-RECORD-LOOP.md` §7 第 2 項，要**問**不是蓋章。
  // 🔴 只認 `judged_stood_down`。`abandoned_no_judgment`（離開時沒有判定）
  //    刻意不收 —— 那條路連「有沒有看過」都不確定，在上面接一次交易是另一個
  //    故事，要做得 founder 另外拍板。
  // ═════════════════════════════════════════════════

  /**
   * 這一筆可以說「後來我進場了」嗎。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {boolean}
   */
  function allowsLaterEntry(rec) {
    return !!rec && rec.outcomeTag === 'judged_stood_down';
  }

  /**
   * 這一筆的判定**後來被改過**嗎。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {boolean}
   */
  function hasRevisedJudgment(rec) {
    return !!rec && typeof rec.originalOutcomeTag === 'string';
  }

  /**
   * 改過的判定還**收得回來**嗎（按錯了）。
   *
   * 🔴 只要還沒填結果就收得回來 —— 一個不可逆的誤觸會讓使用者的紀錄從此
   * 說錯話，而這一下就只是一個按鈕。填了結果之後這條路關起來（要收回就先
   * 把結果那顆晶片再點一次回到 `pending`，那條路本來就存在）。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {boolean}
   */
  function canUndoLaterEntry(rec) {
    return hasRevisedJudgment(rec) && awaitsResult(rec);
  }

  /**
   * 把一筆「判定不成立」改成「後來進場」後該長什麼樣。
   *
   * 🔴 回的是**要套上去的欄位**，不自己寫 store —— 寫入在各頁，判準在這裡。
   * 兩頁各寫一份判準就是這支模組存在的理由（2026-08-09 那次兩頁方言不同）。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {{outcomeTag: string, originalOutcomeTag: string, tradeResult: string}|null}
   *   不適用時回 `null`
   */
  function laterEntryPatch(rec) {
    if (!allowsLaterEntry(rec)) return null;
    return {
      outcomeTag: 'judged_entered',
      originalOutcomeTag: rec.outcomeTag,
      // 🔴 `pending` ＝ 交易發生了、結果未知。**不是 null** ——
      //    null 會讓這筆從當日計數裡整個消失（見 trade-result 契約檔頭）。
      tradeResult: 'pending',
    };
  }

  /**
   * 把「後來進場」收回去後該長什麼樣。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {{outcomeTag: string, originalOutcomeTag: null, tradeResult: string}|null}
   */
  function undoLaterEntryPatch(rec) {
    if (!canUndoLaterEntry(rec)) return null;
    var back = rec.originalOutcomeTag;
    return {
      outcomeTag: back,
      // 🔴 收回去之後這一欄要**消失**，不是留一個空字串 —— 留著的話
      //    `hasRevisedJudgment()` 還是真的，詳情頁會繼續印「後來進場」。
      originalOutcomeTag: null,
      // 🔴 進場時間也要跟著消失。留著的話這筆紀錄會同時說
      //    「我沒進場」跟「我 10:28 進場」—— 自相矛盾，而且不會有人報錯。
      enteredAt: null,
      enteredAtSource: null,
      // ⚠️ 出場時間同理（「我沒進場」＋「我 15:30 出場」一樣自相矛盾）。
      //    **這一條目前到不了**：`canUndoLaterEntry` 要求 `awaitsResult`
      //    （結果還是 pending），而 `allowsExitTime` 要結果已經填了那三顆之一 ——
      //    兩者互斥。留著是**縱深防禦，不是承重**（拆掉不會弄紅任何東西），
      //    照實寫，不要讓下一個人以為它擋著什麼。
      closedAt: null,
      closedAtSource: null,
      tradeResult: defaultTradeResult(back),
    };
  }

  // ═════════════════════════════════════════════════
  // 🔴 「大概幾點進的」—— 問一句，換一段等待時長
  //
  // founder 2026-10-12：要問。而規格 §2 的紅線沒變：**不知道的人仍然是
  // 一下點完**。所以這一題是**可略過**的，略過就沒有這個欄位 ——
  // 不是填一個「判定後 10 分鐘吧」的預設值。
  //
  // 🔴 這個數字是**使用者回想的**，不是 App 量到的，所以要標記來源
  //    （`enteredAtSource: 'reported'`）。同 CLAUDE.md 對 HRV 的要求
  //    （estimated / observed / derived）—— contract 逼你標記就是為了擋
  //    「把兩種來源的數字當同一個數字比較」。將來收束頁的「我下單了」
  //    會寫 `'observed'`，兩者不可混算。
  // ═════════════════════════════════════════════════

  /**
   * 這一筆問得出「大概幾點進的」嗎。
   *
   * 🔴 只問「後來才進場」那條路。本來就 `judged_entered` 的紀錄要等
   * 收束頁的「我下單了」（規格 §7 第 3 項），那條路的時間是量到的、不用問。
   * 🔴 判定時刻本身只知道哪一天（補記的紀錄）→ **不問**：
   * 等待的另一端不存在，問到了也算不出來，只是多騷擾一次。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {boolean}
   */
  function allowsEntryTime(rec) {
    if (!rec || rec.outcomeTag !== 'judged_entered') return false;
    if (!hasRevisedJudgment(rec)) return false;
    if (isDayPrecision(rec)) return false;
    return typeof rec.enteredAt !== 'number';
  }

  /** 看不懂／不合理的時間，各自的說法（只陳述事實，不責備）。 */
  var ENTRY_TIME_REASON_ZH = {
    unparsable: '看不懂這個時間',
    before_judgment: '這比判定的時候還早',
    future: '這個時間還沒到',
    no_record: '找不到這筆紀錄',
  };

  /**
   * 把「HH:MM」換成時間戳 —— 在**這筆紀錄判定的那一天**、使用者的當地時間。
   *
   * 🔴 當地時間，因為這一頁印時刻用的就是當地時間（`fmtTimeOfDay`
   * 走 `getHours()`）。問的框架跟印的框架不一致，使用者會填錯而且沒人會發現。
   * 🔴 兩個邊界都要擋：**不得早於判定**（還沒判定就進場講不通），
   * **不得是未來**（還沒發生的不是紀錄，同補記表單那條日期上限）。
   * ⚠️ 跨午夜進場（23:50 判定、00:20 進場）會被擋下來 —— 這一版刻意只認
   * 同一天，要放寬得先決定「那一天」對跨日持倉是什麼意思。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @param {string} hhmm `<input type="time">` 給的值
   * @param {number} [now] 現在（測試可注入）
   * @returns {{ok: true, at: number}|{ok: false, reason: string}}
   */
  function entryTimeFrom(rec, hhmm, now) {
    if (!rec || typeof rec.ts !== 'number') return { ok: false, reason: 'no_record' };
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
    if (!m) return { ok: false, reason: 'unparsable' };
    var h = Number(m[1]);
    var min = Number(m[2]);
    if (h > 23 || min > 59) return { ok: false, reason: 'unparsable' };
    var d = new Date(rec.ts);
    if (isNaN(d.getTime())) return { ok: false, reason: 'no_record' };
    d.setHours(h, min, 0, 0);
    var at = d.getTime();
    if (at < rec.ts) return { ok: false, reason: 'before_judgment' };
    if (at > (typeof now === 'number' ? now : Date.now())) return { ok: false, reason: 'future' };
    return { ok: true, at: at };
  }

  /**
   * 答出進場時間之後該套的欄位。
   *
   * @param {number} at 進場時間戳
   * @returns {{enteredAt: number, enteredAtSource: string}}
   */
  function entryTimePatch(at) {
    return { enteredAt: at, enteredAtSource: 'reported' };
  }

  // ═════════════════════════════════════════════════
  // 🔴 「大概幾點出場的」—— `closedAt`，以及它撐起的「持有」那一段
  //
  // 規格 `docs/DECISION-RECORD-LOOP.md` §1.2 **2026-10-29 更正**：
  // `closedAt` **不是**「填結果的那一刻」。部位常常在決策窗關掉之後好幾小時
  // 才平倉（§9b 的回填就是為此存在），所以填寫時刻跟出場時刻可以差一小時 ——
  // 拿它當 `closedAt` 會讓「持有 N 分」變成一句它不知道的事實。
  // 只有兩種合法來源，而且必須標記是哪一種：
  //   `'reported'` 使用者挑的時間（這一版）／`'observed'` 當場按「現在出場了」（未做）
  //
  // 🔴 **`enteredAt` 不在就不問。** 持有的另一端不存在，問到了也算不出來，
  //    只是多騷擾一次 —— 同 `allowsEntryTime` 對補記紀錄的既有紀律。
  // ═════════════════════════════════════════════════

  /** 看不懂／不合理的出場時間，各自的說法（只陳述事實，不責備）。 */
  var EXIT_TIME_REASON_ZH = {
    unparsable: '看不懂這個時間',
    before_entry: '這比進場的時候還早',
    future: '這個時間還沒到',
    no_entry: '這筆還沒有進場時間',
    no_record: '找不到這筆紀錄',
  };

  /**
   * 這一筆問得出「大概幾點出場的」嗎。
   *
   * 🔴 三個條件缺一不可：
   * ①**結果已經填了那三顆之一** —— 部位收掉了才有出場時刻可言。
   *   `pending` ＝ 還在等（還沒出場）、`no_entry` ＝ 根本沒進場。
   * ②**已經有 `enteredAt`** —— 持有的另一端。沒有它，答案算不出任何東西。
   * ③還沒答過。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {boolean}
   */
  function allowsExitTime(rec) {
    if (!rec) return false;
    if (TRADE_RESULT_CHIPS.every(function (c) { return c.value !== rec.tradeResult; })) return false;
    if (typeof rec.enteredAt !== 'number') return false;
    return typeof rec.closedAt !== 'number';
  }

  /**
   * 把 `<input type="datetime-local">` 的值換成時間戳（使用者的當地時間）。
   *
   * 🔴 **這裡收的是日期＋時間，不是只有時間 —— 跟進場那一題刻意不同。**
   * 進場那題錨在「判定那一天」，因為進場通常就在同一盤；出場不是，部位可以
   * 隔夜、隔好幾天。拿同一個錨去套出場，會讓每一筆過夜持倉都被判成
   * 「比進場還早」—— 一個合法情境被擋在一句看不懂的錯誤訊息後面。
   *
   * 🔴 兩個邊界都要擋：**不得早於進場**（還沒進場就出場講不通）、
   * **不得是未來**（還沒發生的不是紀錄）。擋下來只說**那個時間怎麼了**。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @param {string} value `YYYY-MM-DDTHH:MM`
   * @param {number} [now] 現在（測試可注入）
   * @returns {{ok: true, at: number}|{ok: false, reason: string}}
   */
  function exitTimeFrom(rec, value, now) {
    if (!rec || typeof rec.ts !== 'number') return { ok: false, reason: 'no_record' };
    if (typeof rec.enteredAt !== 'number') return { ok: false, reason: 'no_entry' };
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{1,2}):(\d{2})$/.exec(String(value || ''));
    if (!m) return { ok: false, reason: 'unparsable' };
    var h = Number(m[4]);
    var min = Number(m[5]);
    if (h > 23 || min > 59) return { ok: false, reason: 'unparsable' };
    // 當地時間 —— 這一頁印時刻用的就是當地時間（`fmtTimeOfDay` 走 getHours()）。
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, min, 0, 0);
    var at = d.getTime();
    if (isNaN(at)) return { ok: false, reason: 'unparsable' };
    if (at < rec.enteredAt) return { ok: false, reason: 'before_entry' };
    if (at > (typeof now === 'number' ? now : Date.now())) return { ok: false, reason: 'future' };
    return { ok: true, at: at };
  }

  /**
   * 答出出場時間之後該套的欄位。
   *
   * @param {number} at 出場時間戳
   * @returns {{closedAt: number, closedAtSource: string}}
   */
  function exitTimePatch(at) {
    return { closedAt: at, closedAtSource: 'reported' };
  }

  /**
   * 持有那一格該印到什麼精度。
   *
   * 🔴 **兩端取較粗的那一端。** 一段時長不會比它最粗的那一端更精確 ——
   * 進場是量到的（秒）而出場是回想的（分）時，印到秒就是在宣稱一個使用者
   * 從來沒給過的精度。這跟「等待」只看一端不同，因為那一段的另一端
   * （判定時刻）永遠是量到的。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {'minute'|'second'}
   */
  function heldPrecision(rec) {
    if (!rec) return 'minute';
    return (rec.enteredAtSource === 'reported' || rec.closedAtSource === 'reported')
      ? 'minute' : 'second';
  }

  /**
   * 持有了多久（進場 → 出場），秒。算不出來回 `null`。
   *
   * 🔴 回 `null` 不是 `0`。沒答出場時間的紀錄不是「持有了 0 秒」。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {number|null}
   */
  function heldSec(rec) {
    if (!rec || typeof rec.enteredAt !== 'number' || typeof rec.closedAt !== 'number') return null;
    var sec = Math.round((rec.closedAt - rec.enteredAt) / 1000);
    return sec >= 0 ? sec : null;
  }

  /**
   * 等待那一格該印到什麼精度。
   *
   * 🔴 使用者回想的時間只有**分鐘**精度（`<input type="time">` 給的是
   * `HH:MM`，`entryTimeFrom()` 把秒歸零）。而判定時刻帶著秒，所以相減的
   * 結果會長成 `29:22` 這種**看起來精確到秒**的數字 —— 那是在宣稱一個
   * 使用者從來沒給過的精度。2026-10-12 的守門就是這樣抓到的：
   * 我斷言「30:00」，實際跑出 `29:22`，而錯的不是斷言，是那一格。
   *
   * 將來收束頁的「我下單了」是 `'observed'`（誤差幾秒）→ 印到秒才合理。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {'minute'|'second'}
   */
  function waitedPrecision(rec) {
    return (rec && rec.enteredAtSource === 'reported') ? 'minute' : 'second';
  }

  /**
   * 等了多久（判定 → 進場），秒。算不出來回 `null`。
   *
   * 🔴 回 `null` 不是 `0`。沒答進場時間的紀錄不是「等了 0 秒」。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {number|null}
   */
  function waitedSec(rec) {
    if (!rec || typeof rec.ts !== 'number' || typeof rec.enteredAt !== 'number') return null;
    if (isDayPrecision(rec)) return null;
    var sec = Math.round((rec.enteredAt - rec.ts) / 1000);
    return sec >= 0 ? sec : null;
  }

  /**
   * 審視了多久（快訊到達 → 判定），秒。算不出來回 `null`。
   *
   * 規格 `docs/DECISION-RECORD-LOOP.md` §1.2：`審視 = judgedAt − alertAt`，
   * 而 `judgedAt` 就是既有的收束時刻（`rec.ts`）。
   *
   * 🔴 **要通過一個正向測試才給數字**：`outcomeTag` 必須是真的做過判定的那兩個。
   *    `abandoned_no_judgment` 的 `ts` 不是判定時刻 —— 它是**守望撞上限、或
   *    使用者終於把 App 打開**的那一刻（見下面那整段 WATCH_CEILING_SEC 的註解：
   *    同一個機制已經把一筆「未判定」印成 41:20）。拿它去減 alertAt，印出來的
   *    「審視 3:12:40」量的是他隔多久才開 App，不是他看了多久。
   *
   * 🔴 回 `null` 不是 `0`。手動開的決策沒有 `alertAt`（整個欄位不存在），
   *    那不是「審視了 0 秒」。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {number|null}
   */
  function reviewedSec(rec) {
    if (!rec || typeof rec.ts !== 'number' || typeof rec.alertAt !== 'number') return null;
    if (DISCIPLINED_TAGS.indexOf(rec.outcomeTag) === -1) return null;
    var sec = Math.round((rec.ts - rec.alertAt) / 1000);
    return sec >= 0 ? sec : null;
  }

  // ═════════════════════════════════════════════════
  // 🔴 守望的牆鐘上限 —— 以及「超過上限」那一筆的用時是什麼
  //
  // founder 2026-10-15 實走截圖：一筆「未判定」印著 **41:20**，
  // 而它旁邊寫著「上限 30:00」。查出來的機制是：
  // 守望每秒檢查 `elapsed >= 上限`，但 **iOS 把背景分頁的 `setInterval` 凍住**
  // —— 使用者離開 41 分鐘，那個檢查一次都沒跑；回來的瞬間才醒來收束，
  // 而 `elapsed` 已經是 41:20，就這樣被寫成 `durationSec`。
  //
  // 🔴 **41:20 量到的不是他考慮了多久，是「他隔多久才把 App 打開」。**
  //    三小時後才開就會印 `3:00:00`。那跟 2026-10-11 退場的「平均用時」是
  //    同一種數字：看起來在量使用者，實際在量某個無關的東西。
  //
  // 所以這種紀錄的 `durationSec` 是 **null**（我們不知道他真的看了多久），
  // 而我們**確實知道**的那件事由 `endedBy: 'ceiling'` 帶著：它超過了上限。
  // 夾到 30:00 是錯的解法 —— 那會變成「它在 30:00 結束」的謊。
  // ═════════════════════════════════════════════════

  /**
   * 守望的牆鐘上限（秒）。超過就當作沒有判定收掉，避免跨日的殭屍 session。
   *
   * 🔴 住在共用模組而不是 `v6/index.html`：**讀端也要它**
   * （`endedByCeiling()` 靠它判斷舊紀錄），而判定的單一來源要跨檔成立。
   * ⚠️ v6 原本的註解寫著「與 decision-alert.js 的 WATCH_CEILING_MS 同一個值，
   *    兩邊要一起改」—— 那句話 2026-10-15 查證時**已經不成立**
   *    （decision-alert.js 裡沒有那個常數了）。註解過期的成本見 PLAYBOOK。
   */
  var WATCH_CEILING_SEC = 30 * 60;

  /**
   * 這一筆是**被上限收掉**的嗎（而不是使用者自己離開）。
   *
   * 🔴 舊紀錄沒有 `endedBy` 這一欄，所以要推：一筆「離開時沒有判定」
   * 而 `durationSec` **超過上限**的紀錄，必然是上限收的 —— 正常路徑上
   * 上限一到就會收束，走不到更大的數字。推導而不是改寫 store：
   * 既有紀錄一個位元組都不動，而畫面立刻就誠實了。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {boolean}
   */
  /**
   * 這一筆**發生**的時刻（不是被寫下來的時刻）。
   *
   * 🔴 `ts` 是 `Date.now()` at close，而且它同時是這筆的 **id**
   *    （`patchOutcome` / `writeTradeResultById` 都靠它比對）—— 不能改它的意思。
   *    但「什麼時候發生的」問的是**起點**，而被上限收掉的那一筆：
   *      · `durationSec` 是 null（刻意的 —— 背景分頁的 elapsed 是「隔多久才開 App」）
   *      · `ts` 就是「他把 App 打開的那一刻」
   *    於是整筆紀錄**沒有任何欄位說得出它什麼時候發生**。founder 2026-10-27 的
   *    截圖就是這個：最上面那筆印 08:47，而那是他重開 App 的時刻。
   *
   * `startedAt` 是**加**的欄位（SYSTEM.md §6：不得改既有持久化欄位名）。
   * 舊紀錄沒有它 → 退回 `ts`，行為跟改之前逐位元組相同。
   * 補記那一支也沒有它（它的 `ts` 本來就是照 ET 交易日挑的）→ 同樣退回 `ts`。
   *
   * @param {?Object} rec
   * @returns {?number}
   */
  function occurredAt(rec) {
    if (!rec) return null;
    if (typeof rec.startedAt === 'number' && rec.startedAt > 0) return rec.startedAt;
    return typeof rec.ts === 'number' ? rec.ts : null;
  }

  /**
   * 這一筆是**被上限收掉**的嗎（而不是使用者自己在時間內收束）。
   *
   * 🔴 **不得再問 `outcomeTag`。** founder 2026-12-11：上限到了要先問一句
   *    再收，所以一筆撞到上限的決策現在可能帶著 `judged_entered` 或
   *    `judged_stood_down`（他補答的）。舊版第一行是
   *    `outcomeTag !== 'abandoned_no_judgment' → false`，對補答過的那一筆
   *    會回 false —— 而 `saveV6Outcome` 正是靠這個函式的同一個判準決定
   *    `durationSec` 要不要寫成 null。回 false 就會把 **41:20** 那種數字
   *    寫進去，而那個數字量的是「他隔多久才把 App 打開」，不是他看了多久。
   *    撞到上限是**時間的事實**，跟他最後答了什麼無關。
   *
   * ⚠️ 推導那一支（沒有 `endedBy` 的舊紀錄）仍然只認
   *    `abandoned_no_judgment`：在補答存在**之前**寫的紀錄裡，
   *    一筆超過上限又有判定的紀錄是不可能的形狀，認了只會把別的東西誤判。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {boolean}
   */
  function endedByCeiling(rec) {
    if (!rec) return false;
    if (rec.endedBy === 'ceiling') return true;
    // 舊紀錄沒有 `endedBy` —— 用時長推，而且只推那個當時唯一可能的形狀。
    if (rec.outcomeTag !== 'abandoned_no_judgment') return false;
    return typeof rec.durationSec === 'number' && rec.durationSec > WATCH_CEILING_SEC;
  }

  // ═══════════════════════════════════════════════
  // 判定是**當場按的**還是**上限到了才補答的**
  // ═══════════════════════════════════════════════
  // founder 2026-12-11：「上限到了先問一句再收」。
  //
  // 在那之前，一筆等到上限的決策一律靜靜記成「沒有做出判定」—— 而
  // 「我等了、確認沒來、所以我不做」正是方法論 §7 第 7 步（無觸發 → 不交易），
  // 也就是這套系統運作得最好的樣子。它被記成不算紀律。
  //
  // 🔴 但補答**不等於**當場按。同 `enteredAtSource` 的既有紀律
  //    （`'reported'` 使用者回想 vs `'observed'` 當場量到）—— contract 逼你
  //    標記就是為了擋「把兩種來源的數字當同一個數字比較」。將來要問
  //    「他的判定有多即時」時，兩者不可混算。
  // 🔴 **沒有這一欄 ＝ 當場按的**（所有既有紀錄）。不寫預設值。
  //
  // ⚠️ 這一段住在 preview 鏡射而不是 `domain/` —— 整套上限語彙
  //    （`endedBy`、`WATCH_CEILING_SEC`、`endedByCeiling`）本來就只在這裡，
  //    為了一個欄位單獨開一個 domain 檔會跟它的兄弟概念不對稱。

  /** 判定的來源。缺這一欄 ＝ 當場按的。 */
  var JUDGED_AT_SOURCES = ['ceiling_prompt'];

  /** 這一欄在紀錄上的欄位名。 */
  var JUDGED_AT_SOURCE_FIELD = 'judgedAtSource';

  /**
   * 從一筆紀錄上讀出判定來源，只留本契約認得的值。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {string|null} 認不得或沒有就是 null（＝當場按的）
   */
  function readJudgedAtSource(rec) {
    if (!rec) return null;
    var v = rec[JUDGED_AT_SOURCE_FIELD];
    return JUDGED_AT_SOURCES.indexOf(v) === -1 ? null : v;
  }

  /**
   * 這一筆的判定是**上限到了才補答**的嗎。
   *
   * 🔴 要**兩個條件都成立**：它撞到上限，而且它真的有判定。
   *    `abandoned_no_judgment` ＋ `ceiling_prompt` 是一個合法的組合
   *    （他看到那一問，答了「沒有判定」）—— 那不是補答一個判定，
   *    那是確認沒有判定，畫面不該說成「補答」。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {boolean}
   */
  function judgedAtCeiling(rec) {
    return readJudgedAtSource(rec) === 'ceiling_prompt'
      && DISCIPLINED_TAGS.indexOf(rec.outcomeTag) !== -1;
  }

  // ═══════════════════════════════════════════════
  // Runner 帳本 —— §4 的「進場之後那一半」
  // 鏡射 `domain/src/contracts/runner-ledger.ts`
  // ═══════════════════════════════════════════════
  // ⚠️ preview 不能 import `domain/`（CLAUDE.md 架構限制），所以這裡是手抄。
  //    `scripts/preview-drift.mjs` 逐一比對兩邊的值與順序 —— 這個 repo 為
  //    鏡射漂移付過三次學費（同一筆決策，一頁 100%、另一頁 0%）。
  // 🔴 沒回報 ＝ **整個欄位不存在**，不是 null、不是預設值。把沒答的
  //    `firstLevelLock` 當成 `'not_locked'`，就是把「他沒告訴我們」講成
  //    「他沒做」—— 而這三欄看起來最像成績，那個謊代價最大。
  // 🔴 不得聚合成任何分數／比率／連續天數（「對齊率」退場過一次，見
  //    `docs/TRADING-METHODOLOGY.md` §10 第 7 項，不得從這裡回來）。

  var FIRST_LEVEL_LOCKS = ['locked', 'not_locked', 'never_reached'];
  // ⚠️ 第二級刻意是**第二份字面量**而不是 `= FIRST_LEVEL_LOCKS`：漂移檢查是按
  //    常數名抓陣列字面量的，alias 在那邊讀成「這個常數不存在」。兩份逐字
  //    相同這件事由 domain 的單元測試與漂移檢查各釘一次。
  var SECOND_LEVEL_LOCKS = ['locked', 'not_locked', 'never_reached'];
  var RUNNER_OUTCOMES = [
    'structure_failed',
    'trailed_out',
    'cut_early',
    'still_running',
    'no_runner',
  ];

  /**
   * 第一級鎖利那一題的三顆晶片。
   *
   * 🔴 文案講**市場與動作的事實**，不講他做得好不好。
   *    `never_reached` 是「價格沒走到」—— 市場的事實，他根本沒得選，
   *    所以它不能跟「沒鎖」共用一句話。
   */
  var FIRST_LEVEL_CHIPS = [
    { value: 'locked', label: '鎖了一段' },
    { value: 'not_locked', label: '沒鎖' },
    { value: 'never_reached', label: '沒走到第一級' },
  ];

  /**
   * 第二級鎖利那一題的三顆晶片（2026-12-17，缺口 B）。
   *
   * 🔴 跟第一級同一組值，但**不是同一組字** ——「又鎖了一段」要接得上
   *    上面那一句，「沒走到第二級」講的是這一級。共用字串會讓兩列讀起來
   *    像同一題問了兩次。
   * ⚠️ `never_reached` 在這一級是**常見答案**（走到第一個目標位就回頭是
   *    很普通的一天），它是市場的事實，不是失誤。
   */
  var SECOND_LEVEL_CHIPS = [
    { value: 'locked', label: '又鎖了一段' },
    { value: 'not_locked', label: '沒鎖' },
    { value: 'never_reached', label: '沒走到第二級' },
  ];

  /**
   * runner 結局那一題的五顆晶片。
   *
   * 🔴 前三顆刻意是**同一個軸上的三句事實** —— 出場是誰的手 ——
   *    不是「守紀律／沒守紀律」。方法論的原話是「提早砍 runner」，
   *    但畫面上不用那個帶評價的動詞 —— 紀錄是他的日誌，不是成績單。
   *    順序是「越來越是他自己的手」：結構把他帶出場 → 他自己挪上去的
   *    停利把他帶出場 → 他直接出場。
   * 🔴 `trailed_out` 2026-12-17 補上：在那之前，最常見的那種好日出場
   *    只能二選一塞進旁邊兩顆，而那兩顆的差別是 `day-cadence` 唯一真的
   *    在用的區分。少一顆晶片的代價不是「少一個選項」，是另外兩顆變髒。
   */
  var RUNNER_OUTCOME_CHIPS = [
    { value: 'structure_failed', label: '結構失效才出' },
    { value: 'trailed_out', label: '移動停利出場' },
    { value: 'cut_early', label: '結構還在就出了' },
    { value: 'still_running', label: '還在跑' },
    { value: 'no_runner', label: '沒留 runner' },
  ];

  /** 這三欄在紀錄上的欄位名（寫入與清除都走這份清單）。 */
  var RUNNER_LEDGER_FIELDS = ['firstLevelLock', 'secondLevelLock', 'runnerOutcome'];

  /** 欄位 → 它的合法值；`runnerLedgerPatch` 與漂移檢查共用這一份。 */
  var RUNNER_LEDGER_VALUES = {
    firstLevelLock: FIRST_LEVEL_LOCKS,
    secondLevelLock: SECOND_LEVEL_LOCKS,
    runnerOutcome: RUNNER_OUTCOMES,
  };

  /** 欄位 → 它的晶片清單；渲染與讀回共用這一份。 */
  var RUNNER_LEDGER_CHIPS = {
    firstLevelLock: FIRST_LEVEL_CHIPS,
    secondLevelLock: SECOND_LEVEL_CHIPS,
    runnerOutcome: RUNNER_OUTCOME_CHIPS,
  };

  /**
   * 這一筆有沒有 runner 可言。
   *
   * 只有真的進場的那一筆有。判定不成立沒有部位可管，未判定就離開連有沒有
   * 交易都不知道 —— 問了只會得到一個關於不存在的部位的答案。
   * ⚠️ `tradeResult` 還是 `pending` 時**仍然成立**：runner 那一題在交易
   * 進行中就答得出來（「還在跑」就是其中一個答案）。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {boolean}
   */
  function allowsRunnerLedger(rec) {
    return !!rec && rec.outcomeTag === 'judged_entered';
  }

  /**
   * 這份回報跟紀錄的其他部分矛盾嗎。
   *
   * 「還在跑」說部位還開著；已結束的結果或出場時刻說它沒開著。兩件事不會
   * 同時成立，而誠實的做法是**把衝突顯示出來**，不挑一邊、也不偷偷丟掉
   * 其中一個（CLAUDE.md：兩個來源不一致就說「訊號衝突」，不取平均）。
   *
   * 第二個是幾何的：第二級在第一級之外，所以「沒走到第一級」＋第二級有答案
   * 不可能同時成立。兩個都成立時回報前者 —— 它讓紀錄的其他部分讀不懂
   * （這筆到底開著沒），而後者只是相鄰兩列點錯一格。畫面只有一行衝突，
   * 所以優先序是明訂的，不是看哪個 `if` 先寫。
   *
   * ⚠️ **刻意只有這兩個** —— 契約檔裡逐條列出「看起來怪但不是矛盾」的那幾組
   * （沒走到第一級 + 結構失效才出、沒鎖 + 沒留 runner、鎖了 + 沒留 runner、
   * 第一級沒鎖 + 第二級鎖了、兩級都沒走到），
   * 它們每一組都是說得通的回報，不得被順手擋掉。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {string|null} 衝突代碼，或 null
   */
  function runnerLedgerConflict(rec) {
    if (!rec) return null;
    if (rec.runnerOutcome === 'still_running') {
      var r = rec.tradeResult;
      var closedResult = r === 'profit_taken' || r === 'stopped_out' || r === 'scratch';
      var hasClosedAt = typeof rec.closedAt === 'number' && isFinite(rec.closedAt);
      if (closedResult || hasClosedAt) return 'still_running_but_closed';
    }
    // 🔴 兩欄都要**答過**才算矛盾。第一級沒答是「他沒告訴我們」，
    //    跟任何事都不矛盾。
    if (rec.firstLevelLock === 'never_reached'
      && rec.secondLevelLock !== undefined && rec.secondLevelLock !== null
      && rec.secondLevelLock !== 'never_reached') {
      return 'second_level_without_first';
    }
    return null;
  }

  /** 衝突的人話。只說發生了什麼，不說誰錯。 */
  var RUNNER_LEDGER_CONFLICT_ZH = {
    still_running_but_closed: '這一筆同時說「還在跑」和「已經結束」—— 兩件事不會同時成立',
    second_level_without_first: '這一筆說沒走到第一級，又在第二級留了答案 —— 第二級在第一級之外，兩件事不會同時成立',
  };

  /**
   * 點一顆晶片之後要套上去的欄位。
   *
   * 🔴 回的是**要套上去的欄位**，不自己寫 store（同 `laterEntryPatch`
   * 的既有紀律：寫入在各頁，判準在這裡）。
   * 🔴 再點同一顆 ＝ 取消 → 值是 `null`，而讀端的 `patchOutcome` 看到
   * `null` 會**刪掉那一欄**。那是刻意的：取消回報之後，狀態要回到
   * 「沒答」，不是回到某個預設值。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @param {string} field `RUNNER_LEDGER_FIELDS` 裡的欄位名
   * @param {string} value 該欄的合法值
   * @returns {Object|null} 要套的欄位，或不適用時 `null`
   */
  function runnerLedgerPatch(rec, field, value) {
    if (!allowsRunnerLedger(rec)) return null;
    if (RUNNER_LEDGER_FIELDS.indexOf(field) === -1) return null;
    var allowed = RUNNER_LEDGER_VALUES[field];
    if (allowed.indexOf(value) === -1) return null;
    var patch = {};
    patch[field] = rec[field] === value ? null : value;
    return patch;
  }

  /**
   * 這個值在畫面上怎麼說。
   *
   * 🔴 讀回用的字跟晶片上的字是**同一份** —— 兩份會漂成「同一筆紀錄在
   * 兩個地方有兩種講法」，而這個 repo 為那件事付過學費（收束頁與詳情頁
   * 的「等待」曾經是兩個不同的量）。
   *
   * @param {string} field `RUNNER_LEDGER_FIELDS` 裡的欄位名
   * @param {string} value 該欄的值
   * @returns {string|null} 畫面上的字，認不得就是 `null`
   */
  function runnerLedgerLabel(field, value) {
    var chips = RUNNER_LEDGER_CHIPS[field] || [];
    for (var i = 0; i < chips.length; i += 1) {
      if (chips[i].value === value) return chips[i].label;
    }
    return null;
  }

  // ═══════════════════════════════════════════════
  // FBD 進場前的確認（founder 2026-12-11 的黃金法則）
  // ═══════════════════════════════════════════════
  // 方法論 §7 有七步，快訊是 **step 2**（§7 註解原文：那是「價格進入計畫好的
  // 區域」的鈴聲，**不是 setup 本身**），進場是 step 4。中間 step 3 的結構確認
  // 以前既沒有欄位也沒有畫面 —— 於是快訊正好在「動手還太早」的那一刻響，
  // 而判定列只問 step 4 的那兩個出口。
  //
  // 語意正本：`domain/src/contracts/fbd-confirmation.ts`（本段是它的鏡射，
  // 改動要同步）。
  //
  // 🔴 TENKI **不看價格**，所以這一欄跟 tradeResult／runner 帳本同一種東西：
  //    他自己回報的事實。不得宣稱確認已經出現、不得說某個確認夠不夠、
  //    不得替「沒確認就進場」打分。
  var FBD_CONFIRMATIONS = ['acceptance', 'non_acceptance_protocol', 'not_yet_seen'];

  /** 這一欄在紀錄上的欄位名。 */
  var FBD_CONFIRMATION_FIELD = 'fbdConfirmation';

  /**
   * 確認那一題的三顆晶片。
   *
   * 🔴 用的是**他自己方法論的詞**，不是我改寫的白話。理由不是省事：
   *    改寫等於 TENKI 在定義這個方法（那會變成教學與建議），
   *    照抄等於讀回他的話。
   *
   * 🔴 **命名規則（founder 2026-12-19「確認晶片的命名統一」）：**
   *    方法裡的**專有名詞一律用原文**，不是專有名詞的用中文。
   *    - `acceptance` → `Acceptance`
   *    - `non_acceptance_protocol` → `Non-Acceptance Protocol`
   *    - `not_yet_seen` → 「還沒看到」（兩種確認都沒看到，方法沒給它名字）
   *
   *    這條規則不是這一輪發明的，是 founder 2026-12-15 裁決標記字樣時
   *    講的理由（`v6/index.html` 的 `MANCINI_FBD`：留 `Acceptance` 而不是
   *    「等到了」，因為「它是方法裡的專有名詞」）。第一顆一直照這條走，
   *    第二顆之前放的是**他的中文對照**（「非接受確認」，方法論 §3.1 表格
   *    與他原文的 `Non-Acceptance Protocol（非接受確認機制）`）——
   *    對照不是名字，所以兩顆在同一列上講的是兩種語言。
   *
   * ⚠️ **不得因為版面塞不下就把名字改短。** `Non-Acceptance` 不是他的詞
   *    （他每一次都寫完整三個字），縮寫等於 TENKI 替他的方法重新命名。
   *
   * 📏 **而它根本沒有塞不下。** `.wj-confirm .tp-chip` 寫的是 `flex:1 1 0`，
   *    看起來像「硬切三等分、不看字」，但 `.tp-chip` **沒有** `min-width:0`
   *    （同檔 `.wj-btn` 有，而那正是它註解裡那次靜默溢出的原因），
   *    所以 flex 的自動最小尺寸把每顆撐在自己的 `nowrap` 字寬上。
   *    實測改字之後 320／360／375／390／430 五個寬度**全部一排、零溢出**，
   *    晶片寬 70/140/64 → 122/140/122。這一輪因此**沒有動任何 CSS**。
   *    ⚠️ 320px 是剛好打平（min-content 286 ＝ 容器 286），零餘裕；
   *    360px 以上有 40px 以上。320 本來就不在這個 app 的版面範圍內。
   *
   * 🔴 **三顆都不得上語意色。**「還沒看到」不是失敗狀態 ——
   *    配「不成立·我不做」正是方法論 §7 step 7（無觸發 → 不交易），
   *    那是這個系統做對的樣子。把它染成警告色就是替他打分，
   *    與 `v6/index.html` 判定鍵那條既有紅線同一條。
   *
   * ⚠️ 標籤裡**不得出現點數**（「+5 守住」）—— 偏移是逐商品的，
   *    寫進共用文案就會對別的合約說謊。那個數字住在錨點行，
   *    由 `nonAcceptanceThreshold()` 算，算不出來就不顯示。
   */
  var FBD_CONFIRMATION_CHIPS = [
    { value: 'acceptance', label: 'Acceptance' },
    { value: 'non_acceptance_protocol', label: 'Non-Acceptance Protocol' },
    { value: 'not_yet_seen', label: '還沒看到' },
  ];

  /**
   * 非接受確認要量的那條線：收復的低點 + 該商品的偏移點數。
   *
   * 🔴 **逐商品，而且不得推論。** 5 是 ES 的指數點數字（founder 原文
   *    7223 → 7228，與 §3 模組 3 的 7405 + 5 = 7410 同一個做法）。
   *    表裡沒有的商品就是**沒有已知偏移**，回 null、畫面不顯示 ——
   *    不退回 5。那個退回值是 CLAUDE.md 的「量不到就填一個合理的預設值」
   *    換一件衣服：錯合約上一個看起來很合理的門檻，交易者用眼睛看不出它是錯的。
   */
  var NON_ACCEPTANCE_OFFSET_POINTS = { ES: 5 };

  /**
   * 把 TradingView 形式的標的正規化成偏移表的鍵。
   *
   * 只處理連續合約後綴（`ES1!` → `ES`），因為那正是 founder 自己快訊的形式
   * （§7 註解：「ES1! 關鍵價位 alert」）。⚠️ 必須維持這麼笨：多剝一層
   * （交易所前綴、月份碼）就會開始把**不同合約映到同一個偏移**。
   *
   * @param {string} symbol 快訊帶來的標的
   * @returns {string|null} 查表用的鍵，沒有標的就是 null
   */
  function offsetKeyForSymbol(symbol) {
    if (typeof symbol !== 'string') return null;
    var t = symbol.trim().toUpperCase();
    if (t === '') return null;
    return t.lastIndexOf('1!') === t.length - 2 ? t.slice(0, -2) : t;
  }

  /**
   * 非接受門檻的價位。
   *
   * 這是**對兩個已知的東西做算術** —— 快訊帶來的錨點，加一個有文件依據的
   * 常數。它不是市場觀測也不是預測：它說的是他自己的規則把線畫在哪，
   * 完全沒說價格在不在那裡。
   *
   * ⚠️ 協定的另外一半是「在其上方**維持幾分鐘**」。那一半刻意不在這裡，
   *    而且**不得做成倒數或秒數**：§7 第 7 條已經拒絕過把等待做成數字
   *    （「等於把拆掉的計時器從另一個方向裝回去」），而 §6 第 6 條有逼出
   *    那個決定的實測 —— 11 秒判定被打成紀律 0%，而 §2.2 把失敗迅速列為
   *    **最高品質**的 FBD。維持是他看到並回報的事，不是 TENKI 數的拍子。
   *
   * @param {number|null} anchorPrice 快訊帶來的關鍵低點
   * @param {string|null} symbol 快訊帶來的標的
   * @returns {number|null} 門檻價位，算不出來就是 null
   */
  function nonAcceptanceThreshold(anchorPrice, symbol) {
    if (typeof anchorPrice !== 'number' || !isFinite(anchorPrice)) return null;
    var key = offsetKeyForSymbol(symbol);
    if (key === null) return null;
    var offset = NON_ACCEPTANCE_OFFSET_POINTS[key];
    if (typeof offset !== 'number') return null;
    return anchorPrice + offset;
  }

  /**
   * 同一條價位上他已經做過的決策，還看得見多久。
   *
   * 🔴 **滾動窗，刻意不是日曆日／交易日。** `PLAN-BINDING-2026-12.md` §8.3
   *    已經記過一次這個失效模式：ES 跑隔夜盤，日期一當閘門，凌晨 3 點的快訊
   *    就看不到昨晚 21:00 那一筆 —— 而那正是最該看到的那一筆。
   * 🔴 這是**顯示邊界，不是關於交易日的宣稱**。畫面一律把時間戳印在旁邊
   *    （§9.3），所以這個窗不可能說謊。
   * ⚠️ 單一出處：不得在第二個地方再寫一次 24 小時。
   *    契約在 `domain/src/contracts/prior-level-decisions.ts`。
   */
  var PRIOR_LEVEL_WINDOW_MS = 24 * 60 * 60 * 1000;

  /**
   * 比對用的標的正規化：去空白、轉大寫，就這樣。
   *
   * 🔴 **刻意不是 `offsetKeyForSymbol`。** 那個函式會把 `ES1!` 與 ` es1! `
   *    折成 `ES`，因為非接受偏移表是那樣編鍵的；借來用就變成同一個映射
   *    有兩個意義 —— 那正是 5 點偏移已經擋過一次的坑。
   * ⚠️ 代價是刻意不對稱的：`ES` 與 `ES1!` **不**相符，於是畫面什麼都不顯示。
   *    少顯示一筆，他在 `/v3/` 還找得到；多顯示一筆，就是宣稱兩個商品是
   *    同一條價位。
   */
  function normalizeLevelSymbol(symbol) {
    if (typeof symbol !== 'string') return null;
    var t = symbol.trim().toUpperCase();
    return t === '' ? null : t;
  }

  /**
   * 他在這條價位上已經做過的決策，由舊到新。
   *
   * 🔴 價位**精確相等**，沒有容差、沒有「最接近的」—— 同 `matchPlanLines`。
   *    ⚠️ 特別不得拿 `NON_ACCEPTANCE_OFFSET_POINTS` 來當容差。
   * 🔴 兩邊的 `symbol` 都要有、而且相等。任一邊是空的就不算命中：
   *    ES 的 6851 跟 NQ 的 6851 無關，而「我不知道是哪個商品」不得被
   *    當成「是同一個」。**兩邊都空的時候尤其如此**（`null !== null` 為假，
   *    沒有前面那道早退就會把兩筆不知名的紀錄配成一對）。
   * 🔴 略過不算一筆決策（`countsAsDecision`）—— 否則他點幾下略過就能
   *    把這個回讀餵滿，而他一筆都沒交易。
   * 🔴 **回傳紀錄本身，不回傳數量。** 計數是刀 3。
   *
   * @param {Array} records 已儲存的決策紀錄（任意順序）
   * @param {Object} query { symbol, price, nowMs } —— 到達中的這則快訊
   * @returns {Array} 命中的紀錄，由舊到新；沒有就是空陣列
   */
  function priorDecisionsOnLevel(records, query) {
    if (!Array.isArray(records) || !query) return [];
    var symbol = normalizeLevelSymbol(query.symbol);
    if (symbol === null) return [];
    var price = query.price;
    var nowMs = query.nowMs;
    if (typeof price !== 'number' || !isFinite(price)) return [];
    if (typeof nowMs !== 'number' || !isFinite(nowMs)) return [];
    var floor = nowMs - PRIOR_LEVEL_WINDOW_MS;
    var out = [];
    for (var i = 0; i < records.length; i += 1) {
      var rec = records[i];
      if (!rec || typeof rec.ts !== 'number' || !isFinite(rec.ts)) continue;
      if (rec.ts <= floor || rec.ts > nowMs) continue;
      if (typeof rec.anchorPrice !== 'number' || !isFinite(rec.anchorPrice)) continue;
      if (rec.anchorPrice !== price) continue;
      if (normalizeLevelSymbol(rec.symbol) !== symbol) continue;
      if (!countsAsDecision(rec.outcomeTag)) continue;
      out.push(rec);
    }
    out.sort(function (a, b) { return a.ts - b.ts; });
    return out;
  }

  /**
   * 這一筆帶得了確認嗎。
   *
   * 🔴 **兩個判定出口都帶得了** —— 這點與 runner 帳本不同，而且是承重的：
   *    問題問在判定列上、兩顆按鈕按下去**之前**，所以「不做」那一筆也有答案。
   *    只收進場那一半的話，存下來的紀錄就只剩他動手的那些 ——
   *    那是把選樣偏差寫進 schema，而且會刪掉方法論做對時的那個配對。
   *    未判定就離開沒有答案可言（面板在問題被答之前就關了）。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {boolean}
   */
  function allowsFbdConfirmation(rec) {
    return !!rec && (rec.outcomeTag === 'judged_entered' || rec.outcomeTag === 'judged_stood_down');
  }

  /**
   * 這個值在畫面上怎麼說。讀回用的字跟晶片上的字是**同一份**。
   *
   * @param {string} value 該欄的值
   * @returns {string|null} 畫面上的字，認不得就是 null
   */
  function fbdConfirmationLabel(value) {
    for (var i = 0; i < FBD_CONFIRMATION_CHIPS.length; i += 1) {
      if (FBD_CONFIRMATION_CHIPS[i].value === value) return FBD_CONFIRMATION_CHIPS[i].label;
    }
    return null;
  }

  /**
   * 從一筆紀錄上讀出確認，只留本契約認得的值。
   *
   * 沒回報、與認不出來，兩者都回 null —— 呼叫端分不出來，而且不需要分：
   * 兩種情況下都沒有一個本契約說得出口的答案。
   * 🔴 **不得補一個 `not_yet_seen`。**「他沒告訴我們」寫成「他說還沒看到」
   *    之後，這一欄就開始替他回答，而它存在的唯一理由是那句話是他說的。
   *
   * @param {Object} rec 統一 store 裡的一筆
   * @returns {string|null}
   */
  function readFbdConfirmation(rec) {
    if (!rec) return null;
    var v = rec[FBD_CONFIRMATION_FIELD];
    return FBD_CONFIRMATIONS.indexOf(v) === -1 ? null : v;
  }

  // ═══════════════════════════════════════════════
  // 到達時的那一波是什麼形狀（founder 2026-12-12 的前閘）
  // ═══════════════════════════════════════════════
  // 他自己的原文把條件寫得不能更窄：「I am only ever doing 1 of two things:
  // 1) waiting for an elevator down sell. 2) riding my long runner.」
  // 那是唯一決定「要不要出手」的事實 —— 而在這一刀之前，TENKI 在快訊到達
  // 的那一刻一個字都沒問。錨點、門檻、三顆確認晶片全在**判定**那一刻才出現，
  // 也就是他已經決定要交易之後。
  //
  // 語意正本：`domain/src/contracts/flush-shape.ts`（本段是它的鏡射，
  // 改動要同步）。
  //
  // 🔴 TENKI **不看價格**，所以這一欄跟 tradeResult／runner 帳本／FBD 確認
  //    同一種東西：他自己回報的事實。不得宣稱某一波是急跌、不得說急跌出現了、
  //    不得替 setup 評級、不得替「沒有急跌還是進場」打分。
  var FLUSH_SHAPES = ['elevator_down', 'no_elevator'];

  /** 這一欄在紀錄上的欄位名。 */
  var FLUSH_SHAPE_FIELD = 'flushShape';

  /**
   * 那一題的兩顆晶片。
   *
   * 🔴 用的是**他自己方法論的詞**（「急跌」），不改寫成白話 ——
   *    改寫等於 TENKI 在定義這個方法。
   *
   * 🔴 **兩顆都不得上語意色。** 答「不是急跌」不是失敗狀態，那是他自己的
   *    篩選在運作，正是 2026-12-12 那份回顧最驕傲的一段。染色就是替他打分，
   *    與 FBD 三顆晶片、`v6/index.html` 判定鍵那兩條既有紅線同一條。
   *
   * ⚠️ 第二顆寫「不是急跌」而不是「不是」：這份標籤**同時**是詳情頁讀回時
   *    印出來的字（`flushShapeLabel`），而「不是」單獨一個詞在那裡讀不出
   *    它在回答什麼。晶片上的字與讀回的字必須是同一份（同
   *    `fbdConfirmationLabel` 的既有做法）。
   *
   * ⚠️ 標籤裡**不得出現點數或幅度**（「20 點以上」、「垂直」）—— 顯著低點的
   *    三種定義與沖刷深淺都還沒拿到 go/no-go 的定義，寫進共用文案就是替
   *    方法論補一個它沒說的判準。
   */
  var FLUSH_SHAPE_CHIPS = [
    { value: 'elevator_down', label: '急跌下來的' },
    { value: 'no_elevator', label: '不是急跌' },
  ];

  /** 那一題在畫面上怎麼問。抵達面板與詳情頁共用這一句。 */
  var FLUSH_SHAPE_QUESTION = '這一波是急跌下來的嗎';

  /**
   * 這個值在畫面上怎麼說。讀回用的字跟晶片上的字是**同一份**。
   *
   * @param {string} value 該欄的值
   * @returns {string|null} 畫面上的字，認不得就是 null
   */
  function flushShapeLabel(value) {
    for (var i = 0; i < FLUSH_SHAPE_CHIPS.length; i += 1) {
      if (FLUSH_SHAPE_CHIPS[i].value === value) return FLUSH_SHAPE_CHIPS[i].label;
    }
    return null;
  }

  /**
   * 從一筆紀錄（或一個交棒信物、一份快照）上讀出那一波的形狀，
   * 只留本契約認得的值。
   *
   * 沒回報、與認不出來，兩者都回 null —— 呼叫端分不出來，而且不需要分。
   * 🔴 **不得補一個 `no_elevator`。** 那會把「他沒點那顆晶片」變成
   *    「他說沒有急跌」，而配上一筆進場，那句話就變成 TENKI 指控他亂做。
   *    同 `readFbdConfirmation` 拒絕補 `not_yet_seen` 那條既有紅線。
   *
   * @param {Object} rec 紀錄／信物／快照
   * @returns {string|null}
   */
  function readFlushShape(rec) {
    if (!rec) return null;
    var v = rec[FLUSH_SHAPE_FIELD];
    return FLUSH_SHAPES.indexOf(v) === -1 ? null : v;
  }

  // ═══════════════════════════════════════════════
  // 裝置回報 —— 關於決策**唯一**離開裝置的東西
  // ═══════════════════════════════════════════════
  // 🔴 送出去的是**一個整數**（今天還有幾筆在等結果），沒有標的、沒有判定、
  //    沒有結果、沒有那些紀錄自己的時間戳。紀錄留在 localStorage（local-first）。
  //    存在的理由：收束提醒必須「確知有東西沒記」才能響（§4 原則 1 零猜測），
  //    而伺服器從來沒看過任何一筆紀錄。founder 2026-10-30 裁決。
  // 判準（算幾筆）在這裡，回報的時機在各頁；伺服器那邊的判準在
  // domain/src/policies/digest-push.ts。三邊各管一段，沒有誰重寫誰的。

  /** 專屬頻道 id 的 localStorage 鍵。沒有它就不回報（也沒有地方可回報）。 */
  var CHANNEL_KEY = 'tenki.alert.channel';

  /** 回報端點。 */
  var OPEN_COUNT_ENDPOINT = '/api/open-count';

  /**
   * 今天（ET 交易日）還有幾筆決策在等結果。
   *
   * 🔴 **只算今天**。昨天那筆沒填就是沒填了 —— §4 的立場是隔天他已經想不起來
   * 細節，一條會翻舊帳的提醒會變成催辦。
   *
   * 🔴 算不出發生時刻的紀錄**不算進去**，也不當成 0 —— 它是一筆我們不知道
   * 屬於哪一天的紀錄，兩個方向都不要宣稱。
   *
   * @param {Array} all 統一 store 的全部紀錄
   * @param {number} [nowMs] 現在（預設 Date.now()）
   * @returns {number}
   */
  function openRecordCount(all, nowMs) {
    var records = Array.isArray(all) ? all : [];
    var today = resolveTradingDayKey(typeof nowMs === 'number' ? nowMs : Date.now());
    var n = 0;
    for (var i = 0; i < records.length; i += 1) {
      var rec = records[i];
      if (!awaitsResult(rec)) continue;
      var at = occurredAt(rec);
      if (typeof at !== 'number') continue;
      if (resolveTradingDayKey(at) !== today) continue;
      n += 1;
    }
    return n;
  }

  /** 這個頁面 session 裡最後一次回報過的（交易日, 筆數）。 */
  var lastReported = null;

  /**
   * 把那個整數回報出去。Best-effort —— 失敗就安靜地不回報。
   *
   * 🔴 **0 也要送**。那是「今天的都填完了」這個事實，而它正是讓提醒閉嘴的
   * 那個事實。把 0 當成「沒東西好回報」而跳過，提醒就會靠一個過期的數字跑。
   *
   * 🔴 沒有頻道 ⇒ 不回報。沒配對過的人從來沒有任何東西離開過裝置，
   * 這條路也不該是第一個例外。
   *
   * 同一個交易日、同一個數字在同一個頁面 session 裡只送一次 ——
   * 省掉開頁／寫入連續觸發的重複請求，但**不跨頁面 session**（重新載入
   * 一定會再送一次，因為伺服器那邊的新鮮度是按時間算的）。
   *
   * @param {number} [nowMs] 現在（預設 Date.now()）
   * @returns {Promise<boolean>} 伺服器收下了沒有
   */
  function reportOpenCount(nowMs) {
    var at = typeof nowMs === 'number' ? nowMs : Date.now();
    var channel = '';
    try { channel = localStorage.getItem(CHANNEL_KEY) || ''; } catch (e) { channel = ''; }
    if (!channel) return Promise.resolve(false);
    if (typeof fetch !== 'function') return Promise.resolve(false);

    var day = resolveTradingDayKey(at);
    var count = openRecordCount(load(), at);
    if (lastReported && lastReported.day === day && lastReported.count === count) {
      return Promise.resolve(false);
    }
    lastReported = { day: day, count: count };

    return fetch(OPEN_COUNT_ENDPOINT + '?ch=' + encodeURIComponent(channel), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ openCount: count }),
    }).then(function (r) {
      // 沒收下就忘掉這次，下一個觸發點會再試一次。
      if (!r.ok) lastReported = null;
      return r.ok;
    }).catch(function () {
      lastReported = null;
      return false;
    });
  }

  global.TENKI_OUTCOME = {
    TEMPLATE_ID_TO_V6: TEMPLATE_ID_TO_V6,
    OUTCOME_VIEW: OUTCOME_VIEW,
    outcomeView: outcomeView,
    toV6TemplateId: toV6TemplateId,
    TEMPLATE_NAME: TEMPLATE_NAME,
    templateName: templateName,
    STORE_KEY: STORE_KEY,
    JUDGMENT_SCHEMA: JUDGMENT_SCHEMA,
    DISCIPLINED_TAGS: DISCIPLINED_TAGS,
    LEGACY_DISCIPLINED_TAGS: LEGACY_DISCIPLINED_TAGS,
    isDisciplined: isDisciplined,
    DISMISSED_AT_ARRIVAL: DISMISSED_AT_ARRIVAL,
    NON_DECISION_TAGS: NON_DECISION_TAGS,
    isDismissal: isDismissal,
    countsAsDecision: countsAsDecision,
    decisionRecords: decisionRecords,
    resolveOutcomeTag: resolveOutcomeTag,
    defaultTradeResult: defaultTradeResult,
    awaitsResult: awaitsResult,
    allowsLaterEntry: allowsLaterEntry,
    hasRevisedJudgment: hasRevisedJudgment,
    canUndoLaterEntry: canUndoLaterEntry,
    laterEntryPatch: laterEntryPatch,
    undoLaterEntryPatch: undoLaterEntryPatch,
    allowsEntryTime: allowsEntryTime,
    entryTimeFrom: entryTimeFrom,
    entryTimePatch: entryTimePatch,
    waitedSec: waitedSec,
    waitedPrecision: waitedPrecision,
    reviewedSec: reviewedSec,
    allowsExitTime: allowsExitTime,
    exitTimeFrom: exitTimeFrom,
    exitTimePatch: exitTimePatch,
    heldSec: heldSec,
    heldPrecision: heldPrecision,
    EXIT_TIME_REASON_ZH: EXIT_TIME_REASON_ZH,
    WATCH_CEILING_SEC: WATCH_CEILING_SEC,
    occurredAt: occurredAt,
    endedByCeiling: endedByCeiling,
    JUDGED_AT_SOURCES: JUDGED_AT_SOURCES,
    JUDGED_AT_SOURCE_FIELD: JUDGED_AT_SOURCE_FIELD,
    readJudgedAtSource: readJudgedAtSource,
    judgedAtCeiling: judgedAtCeiling,
    ENTRY_TIME_REASON_ZH: ENTRY_TIME_REASON_ZH,
    isBackfilled: isBackfilled,
    isDayPrecision: isDayPrecision,
    backfillTsFor: backfillTsFor,
    TRADE_RESULT_CHIPS: TRADE_RESULT_CHIPS,
    TRADING_DAY_TZ: TRADING_DAY_TZ,
    DAILY_TRADE_BUDGET: DAILY_TRADE_BUDGET,
    DAY_CADENCE_STATES: DAY_CADENCE_STATES,
    countsAsTrade: countsAsTrade,
    isLoss: isLoss,
    isWin: isWin,
    resolveTradingDayKey: resolveTradingDayKey,
    resolveDayCadence: resolveDayCadence,
    load: load,
    FIRST_LEVEL_LOCKS: FIRST_LEVEL_LOCKS,
    SECOND_LEVEL_LOCKS: SECOND_LEVEL_LOCKS,
    RUNNER_OUTCOMES: RUNNER_OUTCOMES,
    FIRST_LEVEL_CHIPS: FIRST_LEVEL_CHIPS,
    SECOND_LEVEL_CHIPS: SECOND_LEVEL_CHIPS,
    RUNNER_OUTCOME_CHIPS: RUNNER_OUTCOME_CHIPS,
    RUNNER_LEDGER_FIELDS: RUNNER_LEDGER_FIELDS,
    RUNNER_LEDGER_CONFLICT_ZH: RUNNER_LEDGER_CONFLICT_ZH,
    allowsRunnerLedger: allowsRunnerLedger,
    runnerLedgerConflict: runnerLedgerConflict,
    runnerLedgerPatch: runnerLedgerPatch,
    runnerLedgerLabel: runnerLedgerLabel,
    FBD_CONFIRMATIONS: FBD_CONFIRMATIONS,
    FBD_CONFIRMATION_FIELD: FBD_CONFIRMATION_FIELD,
    FBD_CONFIRMATION_CHIPS: FBD_CONFIRMATION_CHIPS,
    NON_ACCEPTANCE_OFFSET_POINTS: NON_ACCEPTANCE_OFFSET_POINTS,
    offsetKeyForSymbol: offsetKeyForSymbol,
    nonAcceptanceThreshold: nonAcceptanceThreshold,
    PRIOR_LEVEL_WINDOW_MS: PRIOR_LEVEL_WINDOW_MS,
    priorDecisionsOnLevel: priorDecisionsOnLevel,
    allowsFbdConfirmation: allowsFbdConfirmation,
    fbdConfirmationLabel: fbdConfirmationLabel,
    readFbdConfirmation: readFbdConfirmation,
    FLUSH_SHAPES: FLUSH_SHAPES,
    FLUSH_SHAPE_FIELD: FLUSH_SHAPE_FIELD,
    FLUSH_SHAPE_CHIPS: FLUSH_SHAPE_CHIPS,
    FLUSH_SHAPE_QUESTION: FLUSH_SHAPE_QUESTION,
    flushShapeLabel: flushShapeLabel,
    readFlushShape: readFlushShape,
    openRecordCount: openRecordCount,
    reportOpenCount: reportOpenCount,
    MIN_BAND_SAMPLES_FOR_RATE: MIN_BAND_SAMPLES_FOR_RATE,
    BAND_ORDER: BAND_ORDER,
    bandOfRecord: bandOfRecord,
    bandExclusionReason: bandExclusionReason,
    disciplineByBand: disciplineByBand,
  };
}(typeof window !== 'undefined' ? window : this));
