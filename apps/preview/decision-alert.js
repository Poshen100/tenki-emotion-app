/*
 * TENKI — 外部快訊 → 決策入口 Demo（/decision-alert/）
 * 模擬 TradingView 快訊走完 delivery policy → Decision Entry Panel →
 * 模板建議 → 浮動決策計時條 → 事件鏈。全部合成資料，無真實訊號源。
 *
 * Keep-in-sync（hand mirror，preview 無法 import TS）：
 * - delivery 判定順序 / 冷卻邏輯 → domain/src/policies/alert-policy.ts
 * - TEMPLATES 常數                → packages/engine/src/session/templates.ts
 * - 模板建議映射                  → packages/engine/src/session/template-suggestion.ts
 * Canonical 行為規格：docs/TRADINGVIEW-ALERT-SPEC.md
 */
(function () {
  'use strict';

  // 使用者可調決策節奏設定（mirror of domain AlertDeliverySettings；
  // preview 預設用 demo 縮時值：冷卻 30s / 聚合 60s，正式 domain 預設冷卻 300s）
  var SETTINGS_KEY = 'tenki.alert.settings.v1';
  var DEFAULT_SETTINGS = {
    cooldownSec: 30,
    aggregationSec: 60,
    strainSilent: true,
    sessionQuietUpdate: true,
    quietWindow: false,
    // 日界節奏收摺（規格 §9b 階段 C）。預設 **on** —— 它實作的是使用者自己
    // 方法論裡的停手點（§6.1 贏停／雙輸熔斷），不是我們加的意見。
    cadenceCollapse: true,
  };

  function loadSettings() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY)); } catch (e) { s = null; }
    if (!s || typeof s !== 'object') return Object.assign({}, DEFAULT_SETTINGS);
    return {
      cooldownSec: (typeof s.cooldownSec === 'number' && s.cooldownSec >= 0) ? s.cooldownSec : DEFAULT_SETTINGS.cooldownSec,
      aggregationSec: (typeof s.aggregationSec === 'number' && s.aggregationSec >= 0) ? s.aggregationSec : DEFAULT_SETTINGS.aggregationSec,
      strainSilent: typeof s.strainSilent === 'boolean' ? s.strainSilent : DEFAULT_SETTINGS.strainSilent,
      sessionQuietUpdate: typeof s.sessionQuietUpdate === 'boolean' ? s.sessionQuietUpdate : DEFAULT_SETTINGS.sessionQuietUpdate,
      cadenceCollapse: typeof s.cadenceCollapse === 'boolean' ? s.cadenceCollapse : DEFAULT_SETTINGS.cadenceCollapse,
      quietWindow: typeof s.quietWindow === 'boolean' ? s.quietWindow : DEFAULT_SETTINGS.quietWindow,
    };
  }

  // Mirror of domain isWithinQuietWindowET（美東 11:00–14:00，DST-aware）
  function isWithinQuietWindowET(nowMs) {
    var formatted = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', hour: 'numeric', hour12: false,
    }).format(new Date(nowMs));
    var h = Number(formatted);
    if (h === 24) h = 0;
    return h >= 11 && h < 14;
  }

  // Mirror of packages/engine/src/session/templates.ts TRADER_TEMPLATES
  var TEMPLATES = {
    FBD: {
      id: 'FBD', nameZh: 'Mancini 假跌破流程', durationSec: 180,
      segments: [
        { startSec: 0, endSec: 60, color: '#5E3A87', label: 'Ground' },
        { startSec: 60, endSec: 120, color: '#00B4D8', label: 'Execute' },
        { startSec: 120, endSec: 180, color: '#F5A623', label: 'Confirm' },
      ],
      readinessWindow: { startSec: 60, endSec: 120 },
    },
    CANSLIM: {
      id: 'CANSLIM', nameZh: 'Canslim GS 流程', durationSec: 300,
      segments: [
        { startSec: 0, endSec: 60, color: '#FF6B35', label: 'Observe' },
        { startSec: 60, endSec: 180, color: '#00B4D8', label: 'Readiness' },
        { startSec: 180, endSec: 300, color: '#8E8E93', label: 'Extended' },
      ],
      readinessWindow: { startSec: 60, endSec: 180 },
    },
    MODE_2: {
      id: 'MODE_2', nameZh: '高 RS 突破流程', durationSec: 240,
      segments: [
        { startSec: 0, endSec: 45, color: '#FF6B35', label: 'Quick Read' },
        { startSec: 45, endSec: 150, color: '#00B4D8', label: 'Readiness' },
        { startSec: 150, endSec: 240, color: '#8E8E93', label: 'Control' },
      ],
      readinessWindow: { startSec: 45, endSec: 150 },
    },
  };

  // 模板選單的副標。以前寫的是「3 分鐘 · Ground → Execute → Confirm」——
  // 那組時長與段落是舊的時間紀律語意，會暗示「等這麼久才對」。模板現在只回答
  // 「這是哪一種 setup」。engine 的 durationSec / segments / readinessWindow 三個欄位
  // 保留不動（mobile 與既有紀錄仍依賴），只是 preview 不再拿它們判紀律或報時長。
  var TEMPLATE_SUBTITLE_ZH = {
    FBD: '跌破關鍵低點後迅速收回 · Mancini 招牌結構',
    CANSLIM: '成長股回檔／突破 · swing 系統',
    MODE_2: '高相對強度突破 · swing 系統',
  };

  /**
   * 畫面上顯示的代號 —— **內部 template id 一律不上畫面**。
   *
   * 🔴 `MODE_2` 絕對不能出現在任何 user-facing 字串裡。理由不是美觀：
   * 在使用者每天在用的專業語彙裡，「Mode 2」指的是另一種完全不同的東西，
   * 跟這個模板（Canslim High RS Breakout）是兩回事。engine 自己也記著這件事
   * —— `packages/engine/src/session/templates.ts` 的註解寫明那個 id 是歷史遺留、
   * 因為是 persisted contract 才留著。
   *
   * 2026-08-09 founder 實走當場指出這個撞名 —— 當時畫面把 id 直接印在標題
   * 後面（`nameZh（id）`），等於讓介面洩漏實作細節，還剛好撞上他的專業術語。
   *
   * engine 的 id 不動（會壞掉既有紀錄），只有這張表決定顯示什麼。
   */
  var TEMPLATE_CODE = {
    FBD: 'FBD',        // Failed Breakdown —— 交易者通用術語，照用
    CANSLIM: 'CANSLIM', // 真實方法論名稱，照用
    MODE_2: 'HIGH RS',  // ⚠️ 不得顯示為 MODE_2，理由見上
  };

  // Mirror of suggestTemplateForStrategyHint（先匹配者優先）
  var STRATEGY_KEYWORDS = [
    { keyword: 'canslim', templateId: 'CANSLIM' },
    { keyword: 'fbd', templateId: 'FBD' },
    { keyword: 'mancini', templateId: 'FBD' },
    { keyword: 'high rs', templateId: 'MODE_2' },
    { keyword: 'mode 2', templateId: 'MODE_2' },
    { keyword: 'sensitivity', templateId: 'MODE_2' },
    // 中文：交易者在 TradingView 的訊息欄就是這樣寫的。
    // ⚠️ 全部都是**指名結構**的詞，沒有一個是方向詞（見 suggestTemplate 的註解）。
    { keyword: '假跌破', templateId: 'FBD' },
    { keyword: 'failed breakdown', templateId: 'FBD' },
    { keyword: '曼奇尼', templateId: 'FBD' },
    { keyword: '高相對強度', templateId: 'MODE_2' },
    { keyword: '高 rs', templateId: 'MODE_2' },
    { keyword: '成長股', templateId: 'CANSLIM' },
  ];

  /** 快訊自己帶的文字：結構提示 + 條件 + 訊息欄。三個都是它說的，不是我們猜的。 */
  function alertOwnWords(alert) {
    return [alert && alert.strategyHint, alert && alert.condition, alert && alert.note]
      .filter(Boolean).join(' ');
  }

  /**
   * 這則快訊**自己說**了哪一種結構。
   *
   * 🔴 只吃 `strategyHint` 是不夠的：真實的 TradingView 快訊把結構寫在
   * **訊息欄**（`note`）或條件欄裡 —— founder 2026-09-24 那則是
   * 「ES1! 下穿 7,740.00」，`strategyHint` 是空的，於是 MATCH 欄永遠沒有值。
   * 現在三個欄位一起看。
   *
   * ⚠️ **只加「指名結構」的詞，不加方向詞。**「下穿 / 上穿 / 跌破」只說了價格
   * 穿過一個數字，**沒有說這是不是一個 failed breakdown** —— 那正是交易者要
   * 守望的事。把方向詞映射到某個流程，等於讓 App 替使用者猜一件還沒發生的事，
   * 那是這一整條產品線最不能做的動作。
   */
  function suggestTemplate(hint) {
    if (!hint) return null;
    var normalized = String(hint).trim().toLowerCase();
    if (!normalized) return null;
    for (var i = 0; i < STRATEGY_KEYWORDS.length; i++) {
      if (normalized.indexOf(STRATEGY_KEYWORDS[i].keyword) !== -1) {
        return STRATEGY_KEYWORDS[i].templateId;
      }
    }
    return null;
  }

  // Mirror of domain extractMarketMode + MARKET_MODE_CONTEXT_ZH（事實脈絡，非建議）
  var MODE_PATTERN = /mode\s*([12])\b/i;
  var MARKET_MODE_CONTEXT_ZH = {
    mode_1: 'Mode 1 · 趨勢延續傾向',
    mode_2: 'Mode 2 · 區間／陷阱傾向',
  };

  function matchMode(text) {
    if (!text) return null;
    var m = MODE_PATTERN.exec(text);
    if (!m) return null;
    return m[1] === '1' ? 'mode_1' : 'mode_2';
  }

  function marketModeContext(alert) {
    var mode = matchMode(alert.condition) || matchMode(alert.note);
    return mode ? MARKET_MODE_CONTEXT_ZH[mode] : null;
  }

  // Mirror of domain decision-outcome（流程語言，非勝負；禁 PnL/勝率）
  var OUTCOME_STORE_KEY = window.TENKI_OUTCOME.STORE_KEY; // 唯一來源見 decision-outcome.js
  var REFLECT_TAGS = ['跟計畫', '有點急', '偏離計畫'];



  // 收束頁顯示偏好（可調 + 持久）。記錄一律 on（安全、不可關）→ 不提供關閉記錄的開關。
  var RESULT_SETTINGS_KEY = 'tenki.alert.result.settings.v1';
  var DEFAULT_RESULT_SETTINGS = { showHistory: true, showRecap: true, showReflect: true };
  function loadResultSettings() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(RESULT_SETTINGS_KEY)); } catch (e) { s = null; }
    if (!s || typeof s !== 'object') return Object.assign({}, DEFAULT_RESULT_SETTINGS);
    return {
      showHistory: s.showHistory !== false,
      showRecap: s.showRecap !== false,
      showReflect: s.showReflect !== false,
    };
  }
  function toggleHidden(node, show) {
    if (!node) return;
    if (show) node.removeAttribute('hidden');
    else node.setAttribute('hidden', '');
  }

  // ═══════════════════════════════════════════════
  // 紀律的定義（結構守望語意，2026-08-04 切換）
  //
  // 舊語意用「有沒有走完計時器」判紀律，與方法論相反：§7 step 3 的結構確認沒有
  // 時間表，而 §2.2 把「失敗迅速（fast failure）」列為**最高品質**的 FBD。實機證據
  // （founder 2026-08-04 15:51）：11 秒判定進場被打成「提前收束」、紀律 0%。
  //
  // 新語意只問一件事：**你有沒有做出判定。**
  //   判定成立並進場（judged_entered）        → 紀律
  //   判定不成立、放棄（judged_stood_down）   → 紀律（§7 step 7「無觸發 → 不交易」）
  //   離開/逾時而從未判定（abandoned_no_judgment）→ 不算紀律
  // 時間不再進入這個判斷，只作為事實脈絡呈現。
  // ═══════════════════════════════════════════════

  // 判定、tag 對照與語意標記全部住在 `decision-outcome.js`（唯一來源）。
  // 這裡**不留本地實作、也不留 fallback** —— 「載不到就用本地那份」等於又生出
  // 第二份判定，正是 2026-08-09 讓 /v3/ Session 報 0% 的那個 bug。
  var OUTCOME = window.TENKI_OUTCOME;
  var JUDGMENT_SCHEMA = OUTCOME.JUDGMENT_SCHEMA;
  var resolveOutcomeTag = OUTCOME.resolveOutcomeTag;
  var isDisciplined = OUTCOME.isDisciplined;

  /** 收束頁顯示文字。兩個判定都是紀律 —— 措辭不暗示哪個「比較好」。 */
  function outcomeDisplay(judgment) {
    if (judgment === 'entered') return { text: '判定成立 · 已進場', cls: 'disciplined' };
    if (judgment === 'stood_down') return { text: '判定不成立 · 未進場', cls: 'disciplined' };
    return { text: '沒有做出判定', cls: 'broke' };
  }

  function loadOutcomes() {
    try { return JSON.parse(localStorage.getItem(OUTCOME_STORE_KEY)) || []; } catch (e) { return []; }
  }

  /**
   * 寫進統一 store。
   * 🔴 從 /v3/ 回程過來的那一筆**已經在 store 裡了**（計時器那邊寫的）——
   * 這時要**就地更新**（反思晶片會補 contextTag），不能再 push 一筆，
   * 否則同一筆決策存兩份，紀律統計立刻失真。
   * @param {Object} record 這次收束的紀錄
   */
  /**
   * 收束頁**自己產生**的欄位。就地更新時只補這些，其餘沿用計時器寫的事實。
   *
   * 🔴 **新增欄位一定要加進這份清單**，否則它會被靜默丟掉 —— 而且畫面上
   * 完全看不出來（晶片亮著、存檔成功、沒有任何錯誤）。`tradeResult` 就是
   * 這樣掉過一次的（2026-09-28 那輪），當時的修法是再加一行；
   * 2026-10-30 加第三個欄位時改成這份清單，因為「記得再加一行」不是一個控制。
   *
   * ⚠️ 只有這一頁真的會寫的欄位才放進來。放一個這頁不產生的欄位進去，
   * 它會在每次收束時把計時器寫的事實蓋成 undefined 檢查擋不住的東西。
   */
  var RECAP_OWNED_FIELDS = [
    'contextTag',
    'tradeResult',
    // 「我下單了」那顆（規格 §7 第 3 項）—— `enteredAt` 的 `'observed'` 來源。
    'enteredAt',
    'enteredAtSource',
  ];

  function saveOutcome(record) {
    var all = loadOutcomes();
    var idx = -1;
    if (record.alreadyPersisted) {
      for (var i = 0; i < all.length; i += 1) {
        if (all[i].ts === record.ts) { idx = i; break; }
      }
    }
    if (idx >= 0) {
      // 只補這一頁真的產生的欄位，其餘沿用計時器那邊寫的事實。
      // 🔴 走 `RECAP_OWNED_FIELDS` 那份具名清單，**不要在這裡一行一行列** ——
      //    理由就寫在那個常數上面：這個分支已經靜默丟掉過一個欄位。
      RECAP_OWNED_FIELDS.forEach(function (field) {
        // `undefined` ＝ 這一頁這次沒有產生它 → 不要去動既有的值。
        // （`null` 不一樣：那是「使用者把它取消掉了」，要寫進去。）
        if (record[field] !== undefined) all[idx][field] = record[field];
      });
    } else {
      all.push(record);
    }
    if (all.length > 200) all = all.slice(all.length - 200);
    localStorage.setItem(OUTCOME_STORE_KEY, JSON.stringify(all));
    window.TENKI_OUTCOME.reportOpenCount();
  }

  /**
   * 語意斷點註記。2026-08-04 起紀律的定義從「有沒有走完計時器」換成「有沒有做出判定」，
   * 兩種語意的紀錄不可靜默混成同一個百分比 —— 舊紀錄裡的 timed_out（乾等到底）在新語意
   * 下根本不算紀律。混算就直說混了幾筆，不假裝是同一條曲線。
   */
  // ═══════════════════════════════════════════════
  // 🔴 以下五支是**會產生數字或紀律色的那些**。它們一律先走
  //    `OUTCOME.decisionRecords()`，而且是**在函式裡面**過濾，不在呼叫端 ——
  //    呼叫端有十處，漏掉一處不會報錯，只會讓那個數字悄悄變大一點。
  //    略過要被看見（v6 的清單與 Timeline 混排、中性色），但它不在紀律那條軸上，
  //    所以不得進任何分子或分母。
  // ⚠️ 讀寫路徑（`saveOutcome` / `writeTradeResultById` / `acceptReturnTicket` /
  //    `existingField`）與 `resolveDayCadence()` **不過濾**：前者讀整份再寫回去，
  //    過濾一次就等於靜靜刪掉資料；後者靠 `tradeResult: null` 結構性看不到。
  // ═══════════════════════════════════════════════

  function schemaNote(all) {
    var records = OUTCOME.decisionRecords(all);
    var legacy = 0;
    records.forEach(function (r) { if (r.judgmentSchema !== JUDGMENT_SCHEMA) legacy += 1; });
    return legacy > 0 && legacy < records.length ? '（含 ' + legacy + ' 筆舊語意）' : '';
  }

  function rateText(all) {
    var records = OUTCOME.decisionRecords(all);
    if (records.length === 0) return '紀律完成率：—（資料累積中）';
    var d = 0;
    records.forEach(function (r) { if (isDisciplined(r.outcomeTag)) d += 1; });
    return '紀律完成率：' + Math.round((d / records.length) * 100)
      + '%（' + d + '/' + records.length + '）' + schemaNote(records);
  }

  /** 進入決策面板的紀律脈絡由 renderEntryDiscipline 負責（含標的範圍）；
   *  此處僅在沒有 pending alert 時保留一行泛統計，避免蓋掉標的化文案。 */
  function refreshDiscipline() {
    if (el.entryDiscipline && !state.pendingAlert) {
      el.entryDiscipline.textContent = '你過去的' + rateText(loadOutcomes());
    }
  }

  /** 掃描層是否已載入（PR2 的 readiness-scan.js 會註冊）。 */
  function hasReadinessScanner() {
    return !!(window.TENKI_READINESS_SCAN && window.TENKI_READINESS_SCAN.begin);
  }

  // ── 帶位視覺對照 ──
  // 曾經每個帶位還掛著一個 score（78/58/32），狀態卡直接印「Clear · Decision Edge
  // Score 78」—— 編造的。readiness 讀數契約上沒有 0-100 分，score 欄位整個拿掉。
  // 這張表現在只剩「帶位 → 標籤/顏色」，真實模式與示意模式共用。
  var ZONE_STATES = [
    { zone: 'clear', label: 'Clear', cssVar: '--zone-clear' },
    { zone: 'neutral', label: 'Neutral', cssVar: '--zone-neutral' },
    { zone: 'strain', label: 'Strain', cssVar: '--zone-strain' },
  ];

  // ═══════════════════════════════════════════════
  // 狀態讀數（readiness reading）
  // 鏡射 domain/src/policies/readiness-band.ts 的新鮮度與語彙。讀數是「質化帶位」，
  // 只有 band + confidence + evidence，永遠不生成 0-100 分（瀏覽器量不到 HRV）。
  // 掃描層在 PR2 接上；在那之前 store 是空的 → UI 誠實顯示「尚無讀數」。
  // ═══════════════════════════════════════════════
  var READING_STORE_KEY = 'tenki.readiness.reading.v1';
  var READING_FRESHNESS_MS = 15 * 60 * 1000;
  var BAND_LABEL = { clear: 'Clear', neutral: 'Neutral', strain: 'Strain' };
  var CONFIDENCE_LABEL = { high: '信心高', moderate: '信心中', low: '信心低' };

  function loadReading() {
    try {
      var raw = JSON.parse(localStorage.getItem(READING_STORE_KEY));
      if (!raw || typeof raw !== 'object' || !BAND_LABEL[raw.band]) return null;
      return raw;
    } catch (e) { return null; }
  }

  // ⚠️ 這裡**刻意沒有** saveReading。寫入「當下讀數」的只有一個地方：
  //    `readiness-scan.js` 的 saveReading —— 因為那支同時會把讀數 append
  //    進歷史（`readiness-history.js`）。在這裡另開一條寫入路徑，寫進去的
  //    讀數就會繞過歷史，而那正是「護城河每天被抹掉」的那個 bug 的形狀。
  //    `scripts/preview-drift.mjs` 有一條斷言鎖住這件事。
  //    （本檔原本有一個沒有任何呼叫端的 saveReading，2026-09-16 刪除。）

  function isReadingFresh(reading, now) {
    if (!reading) return false;
    return now - reading.ts < READING_FRESHNESS_MS;
  }

  /** 'carry_forward' | 'suggest_rescan' | 'no_reading' — 永不擋決策。 */
  function resolveReadingGate(reading, now) {
    if (!reading) return 'no_reading';
    return isReadingFresh(reading, now) ? 'carry_forward' : 'suggest_rescan';
  }

  /** 相對時間（事實語言，無誇飾）。 */
  function agoText(ts, now) {
    var sec = Math.max(0, Math.round((now - ts) / 1000));
    if (sec < 10) return '剛剛';
    if (sec < 60) return sec + ' 秒前';
    var min = Math.round(sec / 60);
    if (min < 60) return min + ' 分鐘前';
    var hr = Math.round(min / 60);
    if (hr < 24) return hr + ' 小時前';
    return Math.round(hr / 24) + ' 天前';
  }

  var state = {
    // null ＝ 真實模式（讀 store）。0/1/2 ＝ 示意覆蓋，給你手動切三個帶位測快訊行為。
    zoneOverride: null,
    settings: loadSettings(),
    resultSettings: loadResultSettings(),
    lastSurfacedAtBySymbol: {},
    // ⚠️ sessionActive / activeSessionSymbol / session / timer 是舊守望條的欄位，
    // 已隨那塊碼一起刪掉。「有沒有決策在跑」現在只有一個來源：
    // readActiveDecision()（/v3/ 寫的跨頁快照）。
    pendingOutcome: null,
    pendingAlert: null,
    // 刀 1 那一題的答案，只活到交棒為止。
    // 🔴 **初值是 null，不是 'no_elevator'** —— 沒點就是沒點。
    pendingFlushShape: null,
    entryGate: 'no_reading',
    entryAgeTimer: null,
    pendingGroup: null,
    alertSeq: 0,
  };

  var el = {};
  [
    'stateCard', 'stateDot', 'stateLine', 'stateSub', 'btnSingle', 'btnMulti', 'btnRepeat',
    'silentArea', 'logList', 'backdrop', 'entrySheet',
    'entryPing', 'entrySymbol', 'entryCond', 'entryAge', 'entrySource', 'entryAnchor', 'entryChips',
    'entryFlush', 'entryFlushQ', 'entryFlushChips',
    'entryPlan', 'entryPlanHead', 'entryPlanBody', 'entryPlanDay',
    'entryPrior', 'entryPriorMore', 'entryPriorTime', 'entryPriorWhat',
    'entryNote', 'entryState', 'entryBand', 'entryReadingAge', 'entryRescan', 'entryEvidence',
    'entryDiscLabel', 'entryDiscRate', 'entryStrip', 'entryDiscipline', 'entryCadence', 'entryCost',
    'btnDismiss', 'btnEngage',
    'pendingBand', 'pendingBandText', 'pendingBandChips', 'pendingBandMore',
    'tplSheet', 'tplList', 'tplStatus', 'aggSheet', 'aggHead', 'aggList',
    'resultSheet', 'resultHead', 'resultOutcome', 'resultArc', 'resultArcCenter', 'resultArcGlow', 'resultArcTime',
    'resultHistory', 'resultMeterFill', 'resultRate', 'resultStrip',
    'resultRecap', 'resultRecapList', 'resultReflectWrap', 'resultReflect', 'btnResultSave', 'btnResultRecord',
    'resultTradeWrap', 'resultTrade',
    'resultEnteredWrap', 'resultEnteredBtn',
    'timerBar', 'timerLabel', 'timerClock',
    'watchAnchor', 'timerBack', 'timerUpdate',
    'liveToggle', 'liveDot', 'liveStatus', 'liveChevron', 'liveBody',
    'liveSetup', 'liveReady', 'liveGenerate', 'liveUrl', 'liveUrlWarn', 'liveCopy', 'liveReset',
    'liveResetWarn',
    'liveSymbol', 'liveTimeframe', 'liveStrategy',
    'livePushRow', 'livePushBtn', 'livePushLabel', 'livePushStatus',
    'liveSelfTest', 'liveSelfTestResult',
    'setToggle', 'setStatus', 'setChevron', 'setBody', 'setCooldown', 'setAggregation',
    'setStrainSilent', 'setSessionQuiet', 'setQuietWindow', 'setCadenceCollapse', 'setReset',
    'resToggle', 'resChevron', 'resBody', 'resShowHistory', 'resShowRecap', 'resShowReflect',
    'driftStatus',
  ].forEach(function (id) { el[id] = document.getElementById(id); });

  // ── 狀態卡 ──

  function zoneMeta(band) {
    for (var i = 0; i < ZONE_STATES.length; i++) {
      if (ZONE_STATES[i].zone === band) return ZONE_STATES[i];
    }
    return null;
  }

  /**
   * 目前據以判斷的狀態。優先序：示意覆蓋 > 新鮮真讀數 > 沒有（不猜）。
   * 回傳 null 代表「我不知道你現在是什麼狀態」—— 呼叫端不得把它當成任何帶位。
   *
   * @returns {?{zone: string, label: string, cssVar: string, demo: boolean}}
   */
  function effectiveZone() {
    if (state.zoneOverride !== null) {
      var z = ZONE_STATES[state.zoneOverride];
      return { zone: z.zone, label: z.label, cssVar: z.cssVar, demo: true };
    }
    var reading = loadReading();
    if (!reading || !isReadingFresh(reading, Date.now())) return null;
    var meta = zoneMeta(reading.band);
    if (!meta) return null;
    return { zone: meta.zone, label: meta.label, cssVar: meta.cssVar, demo: false };
  }

  /** 狀態卡：真實模式報 store 的讀數，示意模式明確承認自己是假的。 */
  function renderState() {
    var reading = loadReading();
    var eff = effectiveZone();
    el.stateCard.classList.toggle('demo', !!(eff && eff.demo));

    if (eff && eff.demo) {
      el.stateDot.style.background = 'var(' + eff.cssVar + ')';
      el.stateLine.textContent = eff.label;
      el.stateSub.textContent = '示意值 · 非真實讀數';
      return;
    }
    if (eff) {
      el.stateDot.style.background = 'var(' + eff.cssVar + ')';
      el.stateLine.textContent = eff.label;
      el.stateSub.textContent = agoText(reading.ts, Date.now())
        + (CONFIDENCE_LABEL[reading.confidence] ? ' · ' + CONFIDENCE_LABEL[reading.confidence] : '');
      return;
    }
    // 無讀數或已過期 —— 中性點，不借任何帶位的顏色。
    el.stateDot.style.background = 'var(--zone-neutral)';
    if (reading) {
      el.stateLine.textContent = BAND_LABEL[reading.band];
      el.stateSub.textContent = '讀數已過期 · 建議重掃';
    } else {
      el.stateLine.textContent = '尚無狀態讀數';
      el.stateSub.textContent = '從快訊的進入決策面板掃一次';
    }
  }

  // 點擊循環：真實 → Clear(示意) → Neutral(示意) → Strain(示意) → 真實 → …
  // 保留手動切三個帶位的能力（測快訊行為用），但預設是真實模式。
  el.stateCard.addEventListener('click', function () {
    state.zoneOverride = state.zoneOverride === null
      ? 0
      : (state.zoneOverride + 1 >= ZONE_STATES.length ? null : state.zoneOverride + 1);
    renderState();
  });

  // ── 事件鏈 log ──
  var TYPE_LABELS = {
    received: { text: '已接收', cls: 'received' },
    surfaced: { text: '已呈現', cls: 'surfaced' },
    engaged: { text: '進入決策', cls: 'engaged' },
    dismissed: { text: '已略過', cls: 'dismissed' },
    suppressed: { text: '冷卻抑制', cls: 'suppressed' },
    silent: { text: '靜默接收', cls: 'received' },
    collapsed: { text: '收摺呈現', cls: 'received' },
    aggregated: { text: '聚合呈現', cls: 'surfaced' },
    mark: { text: '過程標記', cls: 'engaged' },
    close: { text: '完成', cls: 'outcome' },
    cancel: { text: '取消', cls: 'dismissed' },
    timeout: { text: '時間到', cls: 'outcome' },
    // 🔴 L1 那條帶補填結果時用。**沒有這一行的話**，`log('result', …)` 會掉進
    //    `TYPE_LABELS[type] || { text: type }` 的 fallback，事件鏈上印出英文的
    //    `result` —— 錯了也不吭聲，正是 PLAYBOOK 記的那條。
    result: { text: '結果補填', cls: 'outcome' },
  };

  function nowLabel() {
    var d = new Date();
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  /**
   * 一筆既有紀錄的時刻，印在價位回讀那一行（規格 §9.3）。
   *
   * 🔴 時分而已，**不印日期**：滾動窗是 24 小時，所以 `21:14` 不可能指到
   *    別天的 21:14。⚠️ 哪天窗變寬了，這裡就要跟著印日期 —— 窗與格式是
   *    同一個決定的兩半。
   */
  function levelClock(ms) {
    var d = new Date(ms);
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  /**
   * 事件鏈的一列。
   *
   * @param {string} type - TYPE_LABELS 的 key。
   * @param {string} detail - 說明文字。
   * @param {{text:string, href:string}} [link] - 可選的去處。
   *   用在「收束之後有路可走」：決策記進統一 store 之後，這裡留一條通往
   *   `/v3/#session` 的路。**刻意放在 log 這一層而不是收束頁** —— 收束頁剛被
   *   壓到 660px 一屏放得下，再加按鈕會把它推回摺線下（2026-08-09 的教訓）。
   */
  function log(type, detail, link) {
    var empty = el.logList.querySelector('.log-empty');
    if (empty) empty.remove();

    var meta = TYPE_LABELS[type] || { text: type, cls: 'received' };
    var item = document.createElement('div');
    item.className = 'log-item';

    var time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = nowLabel();

    var typeEl = document.createElement('span');
    typeEl.className = 'log-type ' + meta.cls;
    typeEl.textContent = meta.text;

    var detailEl = document.createElement('span');
    detailEl.className = 'log-detail';
    detailEl.textContent = detail;

    item.appendChild(time);
    item.appendChild(typeEl);
    item.appendChild(detailEl);
    if (link) {
      var a = document.createElement('a');
      a.className = 'log-link';
      a.href = link.href;
      a.textContent = link.text + ' ›';
      item.appendChild(a);
    }
    el.logList.insertBefore(item, el.logList.firstChild);
  }

  /**
   * 收摺的快訊：一顆**可點**的晶片，點了面板照樣開。
   *
   * 🔴 這不是靜音 —— 那則快訊真的來了，而且使用者永遠沒有被擋住。
   * 收摺買的是一拍的摩擦，讓他看見自己方法論裡的停手點，而不是替他決定。
   * 🔴 可動層 ＝ 琥珀（它真的會做事）。中性的 `.silent-chip` 是「已接收、
   * 沒事要做」，兩者不能長一樣。
   * 🔴 文案只陳述事實（節奏狀態那一句，已過合規層）＋ 一個動作提示，
   * **不得**出現「不要再做」這類指示。
   *
   * @param {Object} alert 被收摺的那一則
   * @param {string} factText 節奏事實（`contextZh`）
   */
  function collapsedChip(alert, factText) {
    var chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'silent-chip actionable';
    chip.textContent = alert.symbol + ' 快訊 · ' + factText + ' · 仍要查看';
    chip.addEventListener('click', function () {
      chip.remove();
      surfaceAlert(alert);
    });
    el.silentArea.appendChild(chip);
    while (el.silentArea.children.length > 3) {
      el.silentArea.removeChild(el.silentArea.firstChild);
    }
  }

  function silentChip(text) {
    var chip = document.createElement('div');
    chip.className = 'silent-chip';
    chip.textContent = text;
    el.silentArea.appendChild(chip);
    while (el.silentArea.children.length > 3) {
      el.silentArea.removeChild(el.silentArea.firstChild);
    }
  }

  // ── 決策進行中？（docs/TRADINGVIEW-ALERT-SPEC.md §8）──
  //
  // 計時器自從交棒之後跑在 /v3/ —— **這一頁看不到它**。所以「有沒有決策在跑」
  // 這件事改讀 /v3/ 寫出來的跨頁標記（同源 localStorage，跟讀數／決策紀錄／
  // 交棒信物／回程票同一個做法）。
  //
  // 🔴 一定要看到期時間。標記可能被留下來沒清掉（/v3/ 的分頁被殺、瀏覽器崩潰、
  // 使用者直接關掉那一頁）—— 沒有到期檢查的話，這一頁會從此靜默吃掉每一則快訊，
  // 而且完全沒有跡象，使用者只會覺得「快訊壞了」。
  var ACTIVE_DECISION_KEY = 'tenki.v6.activeDecision.v1';

  /**
   * 讀「決策進行中」的快照，**唯一的來源**。
   * 過期一律當作沒有 —— 見上面那段紅字。
   * @param {number} nowMs
   * @returns {?Object} 標記本身，沒有就 null
   */
  function readActiveDecision(nowMs) {
    var m = null;
    try { m = JSON.parse(localStorage.getItem(ACTIVE_DECISION_KEY)); } catch (e) { m = null; }
    if (!m || typeof m.expiresAtMs !== 'number' || typeof m.startedAtMs !== 'number') return null;
    if (nowMs >= m.expiresAtMs) return null;
    return m;
  }

  /**
   * 會讓快訊收摺的節奏狀態 —— §6.1 **明文的兩個停手點**，贏停那一邊現在有三格。
   *
   * ⚠️ `day_complete` 不在內：domain 的註解自己就說它是「較弱的事實」
   * （額度用完 ≠ 方法論叫你停手），而階段 B 的事實行已經在陳述它。
   *
   * 🔴 `runner_stopped` 刻意**不在內**（founder 2026-12-12）。方法論的原話是
   *    贏了就坐在 runner 上整天不動，除非 runner 被掃出場 —— 在這之前
   *    `stop_after_win` 是個死胡同，結構把 runner 打掉之後快訊照樣被收摺，
   *    也就是在他自己的規則允許出手的時候把快訊藏起來。
   * 🔴 但解除收摺**不等於**「可以再做一筆」。他的規則有兩個 AND 條件，第二個
   *    （事先計劃好的新 setup）還沒做，所以這裡只做一件事：讓那則快訊照常浮出。
   *    任何地方的文案都不得把這個狀態講成許可。
   * 🔴 `holding_runner` 在內，而 `cut_early` / `no_runner` / **沒答** 走的是
   *    `stop_after_win`（也在內）—— 推不出 runner 在哪裡的時候一律鎖著，
   *    行為逐字維持收摺前的樣子。分流與理由見 `decision-outcome.js`
   *    的 `resolveWinState`。
   */
  var CADENCE_COLLAPSE_STATES = ['stop_after_win', 'holding_runner', 'circuit_break'];

  // ── Delivery policy（mirror of domain alert-policy 判定順序）──
  //
  // 🔴 這一支**收集全部成立的理由**，不是碰到第一個就 return。
  //
  // 改寫前是早退 + 單一 `reason` 字串，於是兩個理由同時成立時（例如決策進行中
  // ＋ Strain）使用者只看到其中一個 —— 然後他會學到錯的規則（「是因為我在
  // Strain」），而真正攔住那則快訊的是另一件事。這是「畫面宣稱了一件不成立的
  // 事」那個家族，而且它在加入第四個閘門（日界節奏）之後只會更糟。
  //
  // `decision` 仍然取**最強的那一個**（陣列順序＝強度，強的先 push），所以
  // 行為與改寫前逐一相同；多出來的是 `reasons`，讓畫面講得出全部。
  // @returns {{decision:string, reason:string, reasons:string[]}}
  function evaluateDelivery(alert, nowMs) {
    var matched = [];

    var active = readActiveDecision(nowMs);
    if (active) {
      var activeSymbol = (typeof active.symbol === 'string') ? active.symbol : null;
      if (state.settings.sessionQuietUpdate && activeSymbol !== null && activeSymbol === alert.symbol) {
        matched.push({ decision: 'session_update', reason: '同標的後續觸發' });
      } else {
        matched.push({ decision: 'silent', reason: '決策進行中' });
      }
    }
    // 以前這裡看的是點擊循環出來的假 zone（預設 Neutral），等於這個設定的行為
    // 由一個 demo 開關決定。改看 effectiveZone()：真讀數優先、示意覆蓋次之。
    // **null（沒有讀數／已過期）時不靜音** —— 沒有狀態，就不該拿「你在 Strain」
    // 當理由吃掉一則快訊。
    var zone = effectiveZone();
    if (state.settings.strainSilent && zone && zone.zone === 'strain') {
      matched.push({ decision: 'silent', reason: 'Strain 狀態' });
    }
    var last = state.lastSurfacedAtBySymbol[alert.symbol];
    if (last !== undefined && nowMs - last < state.settings.cooldownSec * 1000) {
      matched.push({ decision: 'suppressed', reason: '同標的冷卻中' });
    }
    // 日界節奏（§9b 階段 C）。排在**最後** ＝ 最弱的閘門：
    // 🔴 不硬靜音。先例是 quiet window 的裁決（「面板仍浮出、加一行脈絡，
    //    不硬靜音」），而且靜音是不誠實的 —— 那則快訊真的來了。
    //    收摺 ＝ 摩擦，不是消失：一顆可點的晶片，點了面板照樣開。
    // 🔴 只收摺方法論**明文的兩個停手點**。`day_complete`（額度用完）
    //    刻意不收摺 —— domain 自己的註解就說它是「較弱的事實」，
    //    而階段 B 的事實行已經在講它。
    if (state.settings.cadenceCollapse) {
      var cadence = window.TENKI_OUTCOME.resolveDayCadence(loadOutcomes(), nowMs);
      if (CADENCE_COLLAPSE_STATES.indexOf(cadence.state) !== -1) {
        matched.push({ decision: 'collapsed', reason: cadence.contextZh });
      }
    }

    if (matched.length === 0) return { decision: 'surfaced', reason: '', reasons: [] };
    return {
      decision: matched[0].decision,
      // 保留單數 `reason` ＝ 最強的那一個（既有呼叫端讀它）。
      reason: matched[0].reason,
      reasons: matched.map(function (m) { return m.reason; }),
    };
  }

  /** 把全部理由串成一句。單一理由時與改寫前逐字相同。 */
  function reasonText(result) {
    return (result.reasons && result.reasons.length) ? result.reasons.join('、') : result.reason;
  }

  function makeAlert(symbol, condition, timeframe, strategy, note, price) {
    state.alertSeq += 1;
    return {
      id: 'demo-' + state.alertSeq,
      symbol: symbol, condition: condition, timeframe: timeframe,
      strategyHint: strategy, note: note,
      // 結構守望的錨點來源。真實快訊由 TradingView 帶（schema 早有這欄），
      // demo 也給一個，否則錨點行永遠空著、看不出這個功能存在。
      price: typeof price === 'number' ? price : null,
      receivedAt: Date.now(),
    };
  }

  function ingest(alert) {
    log('received', alert.symbol + ' · ' + alert.condition + ' (' + alert.timeframe + ')');
    var result = evaluateDelivery(alert, Date.now());

    if (result.decision === 'session_update') {
      sessionQuietUpdate(alert);
      return;
    }
    if (result.decision === 'silent') {
      // 🔴 全部理由都講 —— 只講一個，使用者會學到錯的規則。
      log('silent', alert.symbol + ' — ' + reasonText(result) + '，不打擾');
      silentChip(alert.symbol + ' 快訊（已接收）');
      return;
    }
    if (result.decision === 'suppressed') {
      log('suppressed', alert.symbol + ' — ' + reasonText(result));
      return;
    }
    if (result.decision === 'collapsed') {
      log('collapsed', alert.symbol + ' — ' + reasonText(result));
      collapsedChip(alert, reasonText(result));
      return;
    }
    surfaceAlert(alert);
  }

  // ═════════════════════════════════════════════════
  // 🔴 L1：上一筆還沒填結果，順手帶一下
  //
  // founder 2026-10-11 的主意：「之後可能跳快訊可以補記錄」。
  // 規格 `docs/DECISION-RECORD-LOOP.md` §4 把它列為三層提醒裡**最好**的一層
  // —— 不只體驗好：它搭的是一個**使用者已經同意被打擾**的時刻，
  // 所以額外打擾成本是 0；而且**零新基礎設施**（推播、面板、晶片全是現成的，
  // L2 的盤後推播要排程器）。
  //
  // 🔴 補填 ≠ 補記（規格 §2）：這條帶做的是**補填**（紀錄在、只缺結果），
  //    一下點完。它**不得**把人導去補記那張表單 —— 那是把一下的事變成八下。
  // ═════════════════════════════════════════════════

  /**
   * 就地把結果寫回 store 裡的某一筆。
   *
   * 🔴 不走 `saveOutcome()`：那支是收束流程用的（它會補 contextTag、
   * 或在找不到時 **push 一筆新的**）。這條帶只該改一個欄位，
   * 找不到那一筆就什麼都不做 —— 寧可沒寫進去，也不要生出第二筆紀錄。
   *
   * @param {number} ts 那一筆的身分
   * @param {string} result 新的 tradeResult
   * @returns {boolean} 有找到並寫進去為 true
   */
  function writeTradeResultById(ts, result) {
    var all = loadOutcomes();
    for (var i = 0; i < all.length; i += 1) {
      if (all[i] && all[i].ts === ts) {
        all[i].tradeResult = result;
        localStorage.setItem(OUTCOME_STORE_KEY, JSON.stringify(all));
        window.TENKI_OUTCOME.reportOpenCount();
        return true;
      }
    }
    return false;
  }

  /**
   * 還在等結果的那些（最新的排前面）。
   *
   * 🔴 判準走共用模組的 `awaitsResult()` —— Session 列表、Session 詳情、
   * 這條帶，三個面同一把尺。那支模組的註解早就預留了這件事。
   *
   * @returns {Array<Object>}
   */
  function awaitingRecords() {
    return loadOutcomes()
      .filter(function (r) { return window.TENKI_OUTCOME.awaitsResult(r); })
      // 「最新」問的是**發生**的時刻，跟 /v3/ 清單同一把尺（occurredAt）。
      .sort(function (a, b) {
        var O = window.TENKI_OUTCOME.occurredAt;
        return (O(b) || 0) - (O(a) || 0);
      });
  }

  /** L1 那條帶。沒有在等的就整條不存在。 */
  function renderPendingBand() {
    if (!el.pendingBand) return;
    var list = awaitingRecords();
    if (!list.length) { el.pendingBand.hidden = true; return; }

    var rec = list[0];
    el.pendingBand.hidden = false;
    // 🔴 **一條帶最多講一筆。** 三組晶片疊在一條帶上就是一張表單假裝
    //    自己是帶子，而這一頁的工作是**新的那個決策**。
    var name = (typeof rec.symbol === 'string' && rec.symbol) ? rec.symbol : '上一筆';
    el.pendingBandText.textContent = name + ' 還沒填結果';
    el.pendingBandMore.hidden = list.length < 2;
    if (list.length >= 2) {
      el.pendingBandMore.textContent = '還有 ' + (list.length - 1) + ' 筆 · 到決策紀錄補';
    }

    el.pendingBandChips.textContent = '';
    window.TENKI_OUTCOME.TRADE_RESULT_CHIPS.forEach(function (opt) {
      var chip = document.createElement('button');
      chip.className = 'result-chip';
      chip.type = 'button';
      chip.textContent = opt.label;
      chip.setAttribute('data-trade-result', opt.value);
      chip.addEventListener('click', function () {
        if (!writeTradeResultById(rec.ts, opt.value)) return;
        // 🔴 **就地收起，不跳頁。** 跳頁會把人從他正要做的那個決策上扯走
        //    —— 那就從「順手」變成「打斷」，整條帶的理由就沒了。
        renderPendingBand();
        log('result', name + ' — 結果補上了');
      });
      el.pendingBandChips.appendChild(chip);
    });
  }

  function surfaceAlert(alert) {
    state.lastSurfacedAtBySymbol[alert.symbol] = Date.now();
    state.pendingAlert = alert;
    // 🔴 新的一則快訊 ＝ 新的一題。上一則的答案不得跟著走 ——
    //    那會讓這一筆紀錄替他說一句他是對**別的那一波**說的話。
    state.pendingFlushShape = null;
    log('surfaced', alert.symbol + ' — 決策入口開啟');

    renderEntryPanel(alert);
    // 🔴 排在 renderEntryPanel **之後**、openSheet 之前：這條帶是順便，
    //    不得影響上面那支對新快訊的任何一步。
    renderPendingBand();
    openSheet(el.entrySheet);
    startEntryAgeTicker(alert);
  }

  // ── 進入決策：交易者儀器面板 ──

  /**
   * 刀 1 那一題：這一波是急跌下來的嗎（規劃 §2）。
   *
   * 🔴 **它不擋「進入決策」。** 沒答、答哪一顆，那顆鍵都照樣按得下去 ——
   *    TENKI 記錄、不禁止。擋下去就從「他的日誌」變成「執行許可」，
   *    而 TENKI 連價格都沒在看。依據同 `/v3/` 判定鍵那條既有紅線。
   * 🔴 **再點同一顆取消選取**（`sel` → 無）。誤觸收得回來，而且「沒答」
   *    必須回得去 —— 不可逆的誤觸會讓這筆紀錄從此替他說一句他沒說過的話。
   *    判準與 `/v3/` 判定列那三顆確認晶片完全相同。
   * 🔴 答案**不寫進任何 store**，只放在 `state` 上，由交棒信物帶去 /v3/。
   *    這一刻還沒有決策、也沒有紀錄可以 patch。
   * ⚠️ 兩顆的字與選中態完全一樣，沒有語意色、沒有圖示、沒有形容詞。
   */
  function renderEntryFlush() {
    if (!el.entryFlush) return;
    var OUT = window.TENKI_OUTCOME;
    // HTML 上的 `hidden` 只是**渲染前**的狀態（空區塊不要先佔一截邊距）。
    // ⚠️ 這裡刻意沒有條件：這一題對**每一則**快訊都成立。
    //    將來若有人想加一個條件，先去想清楚「不問這一題的快訊」是什麼意思 ——
    //    他自己的原文是「I am only ever doing 1 of two things」，沒有第三種。
    el.entryFlush.hidden = false;
    el.entryFlushQ.textContent = OUT.FLUSH_SHAPE_QUESTION;
    el.entryFlushChips.textContent = '';
    OUT.FLUSH_SHAPE_CHIPS.forEach(function (opt) {
      var chip = document.createElement('button');
      var picked = state.pendingFlushShape === opt.value;
      chip.className = 'result-chip' + (picked ? ' sel' : '');
      chip.type = 'button';
      chip.textContent = opt.label;
      chip.setAttribute('data-flush-shape', opt.value);
      chip.setAttribute('aria-pressed', picked ? 'true' : 'false');
      chip.addEventListener('click', function () {
        state.pendingFlushShape = picked ? null : opt.value;
        renderEntryFlush();
      });
      el.entryFlushChips.appendChild(chip);
    });
  }

  /** 訊號讀出 + 出處 + 情境 chips + 狀態槽 + 紀律脈絡 + 成本預期。 */
  function renderEntryPanel(alert) {
    el.entrySymbol.textContent = alert.symbol;
    var condParts = [];
    if (alert.condition) condParts.push(alert.condition);
    if (alert.timeframe) condParts.push(alert.timeframe);
    el.entryCond.textContent = condParts.join(' · ');

    // 出處行（Fable-5 的 "Data & method" 直覺）
    var src = ['TradingView'];
    if (alert.strategyHint) src.push(alert.strategyHint);
    el.entrySource.textContent = src.join(' · ');

    // 情境 chips
    el.entryChips.innerHTML = '';
    var chips = [];
    var modeCtx = marketModeContext(alert);
    if (modeCtx) chips.push({ text: modeCtx, warn: false });
    if (state.settings.quietWindow && isWithinQuietWindowET(Date.now())) {
      chips.push({ text: '安靜時段', warn: true });
    }
    chips.forEach(function (c) {
      var node = document.createElement('div');
      node.className = 'entry-chip' + (c.warn ? ' warn' : '');
      node.textContent = c.text;
      el.entryChips.appendChild(node);
    });

    // 錨點 —— 這則快訊的關鍵價位，加上他自己的協定要求的非接受門檻。
    //
    // 🔴 字句與計時條（`renderDecisionBar`）、`/v3/` 判定列
    //    （`renderWatchAnchor`）**逐字相同**。三個面講同一筆決策。
    // 🔴 沒帶 price 就整行空著（`.entry-anchor:empty` 收掉），絕不編一個
    //    價位出來 —— 同 `.watch-anchor` 那條既有規則。
    // 🔴 只認 `symbol`。算不出門檻（不認識的商品）就只印錨點，
    //    判準在 `decision-outcome.js` 的 `nonAcceptanceThreshold()`。
    var entrySym = typeof alert.symbol === 'string' ? alert.symbol : null;
    var entryThr = window.TENKI_OUTCOME.nonAcceptanceThreshold(alert.price, entrySym);
    el.entryAnchor.textContent = (typeof alert.price === 'number')
      ? '關鍵價位 ' + formatLevel(alert.price)
        + (entryThr === null ? '' : ' · 非接受門檻 ' + formatLevel(entryThr))
      : '';

    el.entryNote.textContent = alert.note || '';

    renderEntryPlan(alert);
    renderEntryPrior(alert);
    renderEntryFlush();
    renderEntryState();
    renderEntryDiscipline(alert);
    renderEntryCost(alert);
    updateEntryAge(alert);
  }

  /**
   * 計劃讀回 —— 把他盤前自己寫在這個價位旁邊的那句話，原文印出來。
   *
   * 判準在 `trade-plan.js` 的 `planReadback()`（語意正本
   * `domain/src/contracts/trade-plan.ts`）。這裡**只負責印**，不自己比對：
   * 比對規則（精確相等、回陣列、不回最接近的）只能有一份。
   *
   * 🔴 三態分開，而且 `none` 與 `off_plan` 不是同一件事：
   *    沒有計劃 → 整塊不顯示（對沒寫過計劃的人說「不在計劃上」是沒有來由的指控）
   *    有計劃沒命中 → 中性地講出清單的缺席
   *    命中 → **命中幾行就印幾行**
   * 🔴 用 `textContent`。他的原文照印，不解析、不執行、不加形容詞。
   *
   * @param {object} alert - 這則快訊。
   */
  function renderEntryPlan(alert) {
    if (!el.entryPlan) return;
    var TP = window.TENKI_TRADE_PLAN;
    // 模組沒載到就整塊不顯示 —— 不自己退回一份比對邏輯（那就會有兩份）。
    if (!TP) { el.entryPlan.hidden = true; return; }
    var plan = TP.read();
    var out = TP.planReadback(plan, alert ? alert.price : null);
    if (out.state === 'none') { el.entryPlan.hidden = true; return; }

    el.entryPlan.hidden = false;
    el.entryPlanHead.textContent = TP.shortDate(plan.date) + ' 計劃';
    el.entryPlanBody.textContent = '';
    if (out.state === 'matched') {
      for (var i = 0; i < out.lines.length; i += 1) {
        var row = document.createElement('div');
        row.className = 'ep-line';
        row.textContent = out.lines[i].note;
        el.entryPlanBody.appendChild(row);
      }
    } else {
      var absent = document.createElement('div');
      absent.className = 'ep-absent';
      // 🔴 這句只說清單上沒有，不說做了會錯。
      absent.textContent = '這個價位不在這份清單上。';
      el.entryPlanBody.appendChild(absent);
    }

    // 管整天的那一段：有就印，不管有沒有命中 —— 它本來就不屬於任何一行。
    var header = plan.header;
    if (header && header.note) {
      el.entryPlanDay.hidden = false;
      // ⚠️ 這裡**不用** `formatLevel()`，而錨點行用。兩者的出處不同：
      //    錨點是 TENKI 讀快訊讀出來的數字（我們的格式作主），這一句是**他的
      //    原文**，附上去的數字就該長得跟他打的一樣。
      //    實測：`formatLevel(7210)` 在他自己寫著「7210-7215」的句子旁邊印成
      //    「7,210.00」—— 同一個數字在同一行裡兩種寫法，看起來像另一個價位。
      el.entryPlanDay.textContent = header.note
        + (header.cancelPrice === null ? '' : '（收復 ' + String(header.cancelPrice) + ' 解除）');
    } else {
      el.entryPlanDay.hidden = true;
      el.entryPlanDay.textContent = '';
    }
  }

  /**
   * 這條價位他已經做過的決策，讀回最近那一筆（規格 §9.4）。
   *
   * 🔴 **逐字走共用模組的 label**（`outcomeView` / `fbdConfirmationLabel`）——
   *    在這裡自己寫一份字，就會跟判定列與 Session 詳情漂開。
   * 🔴 **沒答確認就只印判定**，不印「還沒看到」。「他沒告訴我們」與「他說
   *    還沒看到」是兩件事，而第二句配在一筆進場旁邊就是指控（同 v6 那條
   *    既有紅線，搜「沒答就整張卡不顯示」）。
   * 🔴 **只印最近那一筆。** 這個面板是最燙的那一刻，長度本身就是成本；
   *    更早的那幾筆在 `/v3/` 的清單裡本來就看得到。`…` 只說「還有更早的」。
   * 🔴 翻不出判定的字就整塊不顯示 —— 不印 tag 的原文，也不印「—」。
   *
   * @param {Object} alert 到達中的這則快訊
   */
  function renderEntryPrior(alert) {
    if (!el.entryPrior) return;
    var prior = OUTCOME.priorDecisionsOnLevel(loadOutcomes(), {
      symbol: alert ? alert.symbol : null,
      price: alert ? alert.price : null,
      nowMs: Date.now(),
    });
    if (prior.length === 0) {
      el.entryPrior.hidden = true;
      el.entryPriorTime.textContent = '';
      el.entryPriorWhat.textContent = '';
      el.entryPriorMore.hidden = true;
      return;
    }
    var rec = prior[prior.length - 1];
    var view = OUTCOME.outcomeView(rec.outcomeTag);
    if (!view || !view.text) {
      el.entryPrior.hidden = true;
      el.entryPriorTime.textContent = '';
      el.entryPriorWhat.textContent = '';
      el.entryPriorMore.hidden = true;
      return;
    }
    var confirmed = OUTCOME.readFbdConfirmation(rec);
    var label = confirmed === null ? null : OUTCOME.fbdConfirmationLabel(confirmed);
    el.entryPrior.hidden = false;
    el.entryPriorMore.hidden = prior.length < 2;
    el.entryPriorTime.textContent = levelClock(rec.ts);
    el.entryPriorWhat.textContent = view.text + (label === null ? '' : ' · ' + label);
  }

  /** 狀態讀數槽 — 誠實三態，永不假裝有讀數。 */
  function renderEntryState() {
    var now = Date.now();
    var reading = loadReading();
    var gate = resolveReadingGate(reading, now);

    // 掃描層由 readiness-scan.js 提供（PR2）。還沒有就不顯示死按鈕 —
    // 寧可少一個入口，也不放一個點了沒反應的鈕。
    el.entryRescan.hidden = !hasReadinessScanner();

    el.entryState.classList.toggle('stale', gate === 'suggest_rescan');
    el.entryBand.className = 'es-band' + (reading ? ' ' + reading.band : '');
    el.entryBand.textContent = reading ? BAND_LABEL[reading.band] : '—';

    if (gate === 'no_reading') {
      el.entryReadingAge.textContent = '尚無狀態讀數';
      el.entryEvidence.textContent = '';
      el.entryRescan.textContent = '掃描';
    } else if (gate === 'suggest_rescan') {
      el.entryReadingAge.textContent = '上次讀數 ' + agoText(reading.ts, now) + ' · 建議重掃';
      el.entryEvidence.textContent = '';
      el.entryRescan.textContent = '重掃';
    } else {
      el.entryReadingAge.textContent = agoText(reading.ts, now);
      el.entryEvidence.textContent = readingEvidenceText(reading);
      el.entryRescan.textContent = '重掃';
    }
    state.entryGate = gate;
  }

  /** 依據行 — 說明這個帶位是憑什麼來的（有出處，不神秘）。 */
  function readingEvidenceText(reading) {
    var parts = [];
    if (CONFIDENCE_LABEL[reading.confidence]) parts.push(CONFIDENCE_LABEL[reading.confidence]);
    var ev = reading.evidence || {};
    if (typeof ev.stillness === 'number') parts.push('穩定度 ' + Math.round(ev.stillness * 100) + '%');
    if (typeof ev.lighting === 'number') parts.push('光線 ' + Math.round(ev.lighting * 100) + '%');
    if (ev.blinkCadence === null || typeof ev.blinkCadence !== 'number') parts.push('眨眼資料不足');
    if (ev.tier === 'B') parts.push('本裝置無臉部偵測 · 信心上限中');
    return parts.join(' · ');
  }

  /** 紀律脈絡 — 這個標的的真實計數（有出處，非泛泛統計）。 */
  function renderEntryDiscipline(alert) {
    var all = loadOutcomes();
    // 🔴 這一塊整個是**紀律**近況（百分比、「N 次跟著流程」、紀律兩色的 strip），
    //    所以範圍是「算一次決策的那些」。⚠️ 但下面那一行日界節奏吃的是 `all`
    //    —— 它問的是「今天做了幾筆交易」，判準在 `tradeResult` 上，不在這裡。
    var decided = OUTCOME.decisionRecords(all);
    var forSymbol = decided.filter(function (r) { return r.symbol === alert.symbol; });
    var scope = forSymbol.length >= 3 ? forSymbol : decided;
    var scoped = forSymbol.length >= 3;

    el.entryDiscLabel.textContent = scoped ? alert.symbol + ' 紀律近況' : '紀律近況';

    var d = 0;
    scope.forEach(function (r) { if (isDisciplined(r.outcomeTag)) d += 1; });
    el.entryDiscRate.textContent = scope.length ? Math.round((d / scope.length) * 100) + '%' : '—';

    var recent = scope.slice(Math.max(0, scope.length - 8));
    el.entryStrip.innerHTML = '';
    // 同一個理由：一筆畫不出「最近幾次」（見 MOMENTUM_MIN）。
    el.entryStrip.hidden = recent.length < MOMENTUM_MIN;
    recent.forEach(function (r, i) {
      var seg = document.createElement('div');
      seg.className = 'result-seg' + (i === recent.length - 1 ? ' now' : '');
      // 與收束頁的 momentum strip 共用同一支 segColor —— 這段原本是內聯重寫的
      // 第二份判定，正是 2026-08-07 那個「條紋與完成率互相矛盾」的漂移溫床。
      seg.style.background = segColor(r.outcomeTag);
      el.entryStrip.appendChild(seg);
    });

    if (scope.length === 0) {
      el.entryDiscipline.textContent = '還沒有決策紀錄 — 走完一次就會開始累積。';
    } else {
      el.entryDiscipline.textContent =
        (scoped ? '這個標的' : '') + '你過去 ' + scope.length + ' 次：' + d + ' 次跟著流程。';
    }

    // ── 日界節奏（§9b 階段 B）──
    // 🔴 這一行**唯讀**：只陳述今天走到哪，不閘門、不建議。閘門是階段 C。
    // 🔴 判定走共用模組（`domain/src/policies/day-cadence.ts` 的鏡射），
    //    這一頁不自己數 —— 自己數就是第二份判定，正是這個 repo 付過三次學費的東西。
    // ⚠️ 範圍是**全部紀錄**，不跟著上面那塊的 `scope` 走：節奏規則問的是
    //    「你今天做了幾筆」，那是跨標的的事實；只算這個標的會低報。
    var cadence = window.TENKI_OUTCOME.resolveDayCadence(all, Date.now());
    el.entryCadence.textContent = cadence.contextZh;
  }

  /** 成本預期（呼應 Fable-5 的 ⏱ chip）。 */
  function renderEntryCost(alert) {
    var tpl = TEMPLATES[suggestTemplate(alertOwnWords(alert))];
    if (!tpl) { el.entryCost.textContent = ''; return; }
    // 不再報時長 —— 結構確認沒有時間表（§7 step 3），報一個分鐘數會變成「等這麼久才對」的暗示。
    el.entryCost.textContent = '建議流程 ' + tpl.nameZh + '（可自由更換）';
  }

  /** 訊號「N 秒前」持續跳動 — 讓訊號有生命。 */
  function updateEntryAge(alert) {
    el.entryAge.textContent = agoText(alert.receivedAt, Date.now());
  }

  function startEntryAgeTicker(alert) {
    stopEntryAgeTicker();
    state.entryAgeTimer = setInterval(function () {
      if (!el.entrySheet.classList.contains('show')) { stopEntryAgeTicker(); return; }
      updateEntryAge(alert);
    }, 1000);
  }

  function stopEntryAgeTicker() {
    if (state.entryAgeTimer) { clearInterval(state.entryAgeTimer); state.entryAgeTimer = null; }
  }

  // ── session 中同標的：安靜接收 + 記一筆事實，不彈新面板 ──
  //
  // 計數寫回**跨頁標記本身**：/v3/ 收束時讀回來寫進紀錄，收束頁的
  // 「同標的更新：N 次」才有真數字可印（在這之前只能誠實留白）。
  //
  // ⚠️ 舊版把這行事實寫進 `el.timerUpdate`（那條守望條下面的一行）——
  // 而 `#timerBar` 自從交棒之後**永遠不會 .show**，等於寫進一個看不見的元素。
  // 改用這一頁真的看得到的兩個面：靜默區的 chip + 事件日誌。
  function sessionQuietUpdate(alert) {
    bumpActiveDecisionUpdates();
    var parts = [alert.symbol];
    if (alert.condition) parts.push(alert.condition);
    if (alert.note) parts.push(alert.note);
    // 規格 §8 原本的形狀：計時條下浮一行事實更新，不彈新面板。
    // 第八輪寫不到這裡（#timerBar 那時候永遠不會 .show），現在橫幅是活的了。
    el.timerUpdate.textContent = '↳ ' + parts.join(' · ');
    el.timerUpdate.classList.add('show');
    silentChip(alert.symbol + ' · ' + (alert.condition || '') + '（決策進行中 · 已接收）');
    log('mark', alert.symbol + ' — 同標的後續觸發（決策進行中，安靜更新）');
  }

  /**
   * 同標的後續觸發 +1，寫回跨頁標記。
   * 讀完再寫（read-modify-write）—— 標記的擁有者是 /v3/，這裡只碰這一個欄位。
   */
  function bumpActiveDecisionUpdates() {
    var m = null;
    try { m = JSON.parse(localStorage.getItem(ACTIVE_DECISION_KEY)); } catch (e) { m = null; }
    if (!m || typeof m.expiresAtMs !== 'number' || Date.now() >= m.expiresAtMs) return;
    m.sameSymbolUpdates = (typeof m.sameSymbolUpdates === 'number' ? m.sameSymbolUpdates : 0) + 1;
    try { localStorage.setItem(ACTIVE_DECISION_KEY, JSON.stringify(m)); } catch (e) { /* 記不下就算了，不擋靜默接收 */ }
  }

  // ── 聚合（多快訊同窗）──
  function ingestGroup(alerts) {
    alerts.forEach(function (alert) {
      log('received', alert.symbol + ' · ' + alert.condition + ' (' + alert.timeframe + ')');
    });

    var spreadMs = alerts[alerts.length - 1].receivedAt - alerts[0].receivedAt;
    if (alerts.length < 2 || spreadMs > state.settings.aggregationSec * 1000) {
      alerts.forEach(ingest);
      return;
    }

    var first = evaluateDelivery(alerts[0], Date.now());
    if (first.decision !== 'surfaced') {
      alerts.forEach(function (alert) {
        log('silent', alert.symbol + ' — ' + (reasonText(first) || '靜默接收'));
        silentChip(alert.symbol + ' 快訊（已接收）');
      });
      return;
    }

    state.pendingGroup = alerts;
    var symbolList = alerts.map(function (a) { return a.symbol; });
    var uniqSymbols = symbolList.filter(function (s, i) { return symbolList.indexOf(s) === i; });
    // 同一標的多個價位 → 「ES1! · N 個價位」；多檔 → 逐檔列
    var headText = uniqSymbols.length === 1
      ? uniqSymbols[0] + ' · ' + alerts.length + ' 個價位同時觸發'
      : alerts.length + ' 個決策機會：' + symbolList.join(' / ');
    log('aggregated', alerts.length + ' 個訊號：' + symbolList.join(' / '));
    el.aggHead.textContent = headText;
    el.aggList.textContent = '';
    alerts.forEach(function (alert) {
      var btn = document.createElement('button');
      btn.className = 'btn btn-ghost agg-item';
      btn.type = 'button';
      btn.style.width = '100%';
      btn.textContent = alert.symbol + ' · ' + alert.condition + '（查看）';
      btn.addEventListener('click', function () {
        closeSheets();
        state.pendingGroup = null;
        surfaceAlert(alert);
      });
      el.aggList.appendChild(btn);
    });
    openSheet(el.aggSheet);
  }

  // ── Sheets ──
  var sheets = [];

  function openSheet(sheet) {
    closeSheets();
    el.backdrop.classList.add('show');
    sheet.classList.add('show');
    sheets.push(sheet);
  }

  function closeSheets() {
    el.backdrop.classList.remove('show');
    [el.entrySheet, el.tplSheet, el.aggSheet, el.resultSheet].forEach(function (s) { s.classList.remove('show'); });
    stopEntryAgeTicker();
    sheets = [];
  }

  /**
   * 略過也記一筆（規劃 `docs/research/MANCINI-REVIEW-2026-12.md` §2.2）。
   *
   * 為什麼要記：沒有急跌的那一天，他會做的事就是**按略過**。那正是方法論
   * 裡最常發生、也最該被看見的一天 —— 而在這之前它只進事件記錄（`log()`），
   * 決策 store 裡什麼都沒有，於是「我今天看了三則、都不是我的場」在畫面上
   * 跟「我今天沒開過 App」長得一模一樣。
   *
   * 🔴 **只有答了形狀那一題才記**（founder 2026-12-13 拍板）。沒答的略過是
   *    「他沒看」，不是「他看過之後決定不出手」—— 替他寫一筆就是替他說話。
   * 🔴 **`tradeResult` 一律 null。** `countsAsTrade(null)` 是 false，所以
   *    `resolveDayCadence()` 結構上看不到這一筆 —— 略過不消耗贏停額度、
   *    不推進熔斷。這不是靠呼叫端小心，是靠這個欄位的值。
   * 🔴 **`durationSec` 不寫。** 他沒有跑過計時器，而 0 會被印成「0:00」，
   *    那是把「沒發生」講成「用了 0 秒決策」。
   * ⚠️ 同一則快訊只記一筆：記完就把答案清掉，背景點擊與略過鍵不會各記一次。
   *
   * @param {Object} alert - 當下那一則快訊。
   * @returns {boolean} 真的寫了嗎（沒答那一題就沒寫）。
   */
  function recordDismissal(alert) {
    if (!alert) return false;
    if (state.pendingFlushShape === null) return false;
    saveOutcome({
      ts: Date.now(),
      symbol: alert.symbol,
      outcomeTag: OUTCOME.DISMISSED_AT_ARRIVAL,
      judgmentSchema: JUDGMENT_SCHEMA,
      source: 'alert',
      flushShape: state.pendingFlushShape,
      originAlertId: alert.id || null,
      // 快訊到達的那一刻（跟 `ts` 不同：`ts` 是他按略過的那一刻）。
      // 沒帶就是沒帶 —— 不得拿 `Date.now()` 蓋掉它。
      alertAt: typeof alert.receivedAt === 'number' && isFinite(alert.receivedAt)
        ? alert.receivedAt : null,
      tradeResult: null,
    });
    state.pendingFlushShape = null;
    log('dismissed', alert.symbol + ' — 記為沒有進入決策');
    return true;
  }

  el.backdrop.addEventListener('click', function () {
    if (state.pendingOutcome) finalizeResult(); // 收束頁點背景 = 仍記錄
    if (state.pendingAlert) {
      // 🔴 背景點擊跟略過鍵是**同一件事** —— 他離開了這則快訊而沒有進入決策。
      //    只在其中一條路上記，紀錄就會依他怎麼關掉面板而有無，而那不是一個
      //    他做過的區別。記成功的話 `recordDismissal` 自己會寫事件記錄。
      if (!recordDismissal(state.pendingAlert)) log('dismissed', state.pendingAlert.symbol);
      state.pendingAlert = null;
    }
    state.pendingGroup = null;
    closeSheets();
  });

  el.btnDismiss.addEventListener('click', function () {
    if (state.pendingAlert && !recordDismissal(state.pendingAlert)) {
      log('dismissed', state.pendingAlert.symbol);
    }
    state.pendingAlert = null;
    closeSheets();
  });

  el.btnEngage.addEventListener('click', function () {
    if (!state.pendingAlert) return;
    log('engaged', state.pendingAlert.symbol + ' — 選擇流程模板');
    renderTemplatePicker(state.pendingAlert);
    openSheet(el.tplSheet);
  });

  // 進入決策面板的掃描鈕 → 正典模組（同 /v3/ Scan tab 那一支）。
  // mission 'decision'：8 秒預算、角落掛著你正要決策的標的。
  // 掃描層 z9700 蓋過 sheet 的 z31，sheet 留在原地，收尾後原地更新 ——
  // 「掃完自動接回決策」與待命狀態卡是 PR3 的事，這裡不搶跑。
  el.entryRescan.addEventListener('click', function () {
    var S = window.TENKI_READINESS_SCAN;
    if (!S || !S.begin) return;
    S.begin({
      mission: 'decision',
      symbol: state.pendingAlert ? state.pendingAlert.symbol : null,
    }).then(function () {
      // 取消（回 null）也只是重畫 —— 讀數槽自己會誠實顯示現況，不會假裝有讀數。
      renderEntryState();
      renderState();
    });
  });

  // ── 模板選擇 ──
  /**
   * 模板選單 —— 終端機讀數，不是卡片選單。
   *
   * founder 2026-08-09：「這個頁面太遜 … 想要像彭博（系統的高精度專業風格）」，
   * 而且第一版計畫只寫「拿掉 emoji、加分隔線」時他直接回：**「少了 彭博終端機」**。
   * 所以這裡照終端機的**排版形式**做，不是把卡片整理乾淨：
   * 等寬字、欄位表頭、`1)` 列編號、硬邊 hairline、欄位對齊。
   *
   * **不用琥珀色**：彭博的排版 + TENKI 的顏色。gold 在視覺世界規則裡專指 SECURED，
   * 拿去鋪整片終端機會把那個意義稀釋掉。代號用 cyan（可選 = ACTIVE）。
   *
   * 「建議」也拿掉了 —— 交易者本來就有自己的偏好。右欄改成中性欄位值 `ALERT`：
   * 「這筆快訊標的是這個結構」是**關於快訊的事實**，不是對使用者的指示。
   */
  function renderTemplatePicker(alert) {
    var matched = suggestTemplate(alertOwnWords(alert));

    // 狀態列：標的 · 快訊標記的結構 · 收到時間。三個都是這筆快訊真的帶著的資料，
    // 沒有一個是為了「看起來像終端機」湊出來的。
    if (el.tplStatus) {
      el.tplStatus.textContent = '';
      var sym = document.createElement('b');
      sym.textContent = alert.symbol || '—';
      var mid = document.createElement('span');
      mid.textContent = TEMPLATE_CODE[matched] || '';
      var when = document.createElement('span');
      when.textContent = new Date(alert.receivedAt).toTimeString().slice(0, 8);
      el.tplStatus.appendChild(sym);
      el.tplStatus.appendChild(mid);
      el.tplStatus.appendChild(when);
    }

    el.tplList.textContent = '';

    // 🔴 沒有比對到時，**第三欄整欄不出現**，而不是每一列印一個「—」。
    // founder 2026-09-25：「印『—』這樣看起來會像壞掉」—— 他是對的，
    // 破折號只是把空白換一個寫法，欄頭仍然在承諾一個它給不出來的值。
    // 快訊沒有指名結構是**正常情形**（單純的價格穿越快訊本來就沒說），
    // 不是錯誤 —— 所以把那件事**用一句話說出來**，而不是留一欄標點。
    // （同 PLAYBOOK 那條：不支援時不要整列隱藏，要留著並就地說出原因；
    //   這裡是它的另一面 —— 沒有值的欄位不要硬留，但要說出為什麼沒有。）
    var head = document.createElement('div');
    head.className = 'tpl-head';
    var cols = matched ? ['CODE', 'STRUCTURE', 'MATCH'] : ['CODE', 'STRUCTURE'];
    cols.forEach(function (label) {
      var cell = document.createElement('span');
      cell.textContent = label;
      head.appendChild(cell);
    });
    el.tplList.appendChild(head);

    if (!matched) {
      var why = document.createElement('div');
      why.className = 'tpl-nomatch';
      // 陳述事實 + 下一步，不下指示。⚠️ 不得寫成「請選擇最適合的」那種建議語氣。
      why.textContent = '這則快訊沒有指名結構 —— 三個流程都可以選';
      el.tplList.appendChild(why);
    }

    Object.keys(TEMPLATES).forEach(function (id, index) {
      var tpl = TEMPLATES[id];
      var row = document.createElement('div');
      row.className = 'tpl-row';

      var code = document.createElement('div');
      code.className = 'tpl-code';
      // 彭博式列編號 —— 可選項目一律編號，這是終端機最強的識別特徵。
      code.textContent = (index + 1) + ') ' + (TEMPLATE_CODE[tpl.id] || tpl.id);

      var main = document.createElement('div');
      main.className = 'tpl-main';
      var name = document.createElement('div');
      name.className = 'tpl-name';
      // ⚠️ 只放中文名，**不再把內部 id 印在後面**（見 TEMPLATE_CODE 的註解）。
      name.textContent = tpl.nameZh;
      var sub = document.createElement('div');
      sub.className = 'tpl-sub';
      // 模板現在只回答「這是哪一種 setup」，不再回答「你該等幾秒」。
      sub.textContent = TEMPLATE_SUBTITLE_ZH[tpl.id] || '';
      main.appendChild(name);
      main.appendChild(sub);

      row.appendChild(code);
      row.appendChild(main);
      // 第三欄只在真的有比對到的時候存在 —— 沒有比對到就沒有這一欄，
      // 不是有一欄但裡面是空的。
      if (matched) {
        var flag = document.createElement('div');
        flag.className = 'tpl-flag';
        // 陳述事實，不下指示：這筆快訊標的就是這個結構。
        flag.textContent = id === matched ? 'ALERT' : '';
        row.appendChild(flag);
      }

      row.addEventListener('click', function () {
        closeSheets();
        handOffToDecisionTimer(alert, tpl);
      });
      el.tplList.appendChild(row);
    });
  }

  // ═══════════════════════════════════════════════
  // 從 /v3/ 判定完回程 —— 收束頁還是在這裡
  //
  // 計時器搬去 /v3/ 之後，這張收束頁（弧、反思晶片 → contextTag、紀律計、
  // 660px 一屏放得下）仍然是收束的地方 —— 它是已經被實走驗收過的東西，
  // 而 /v3/ 的 state-complete 只有 1.8 秒。所以判定完把人送回來看結果。
  // ═══════════════════════════════════════════════

  /** 回程票：/v3/ 判定完寫的，指名要顯示哪一筆。 */
  var RETURN_KEY = 'tenki.alert.return.v1';

  /**
   * 收下回程票並開收束頁。
   * 🔴 **票讀完就刪**（同交棒信物的規矩）—— 留著它，下次開這頁會再彈一次
   * 同一張收束頁，而使用者根本沒做新的決策。
   * @returns {boolean} 有沒有真的開起來
   */
  function acceptReturnTicket() {
    var t = null;
    try { t = JSON.parse(localStorage.getItem(RETURN_KEY)); } catch (e) { t = null; }
    try { localStorage.removeItem(RETURN_KEY); } catch (e) { /* 無妨 */ }
    if (!t || typeof t.ts !== 'number') return false;
    if (typeof t.at !== 'number' || Date.now() - t.at > HANDOFF_TTL_MS) return false;

    var all = loadOutcomes();
    var rec = null;
    for (var i = 0; i < all.length; i += 1) { if (all[i].ts === t.ts) { rec = all[i]; break; } }
    if (!rec) return false;

    // 把紀錄翻回 openResult 要的 session 形狀。
    // ⚠️ renderRecap 吃 awayCount / awayMs / elapsedSec —— v6 這一輪剛好都記了。
    var judgment = rec.outcomeTag === 'judged_entered' ? 'entered'
      : rec.outcomeTag === 'judged_stood_down' ? 'stood_down' : 'abandoned';
    openResult(judgment, {
      symbol: rec.symbol || '—',
      templateId: rec.templateId,
      // 🔴 這一行原本是 `tplName: rec.templateId` —— **拿內部 id 當顯示名**，
      // 於是收束頁的標題與軌跡表印出 `ES1! · MANCINI_FBD`
      // （founder 2026-09-09 實走截圖）。而同一筆紀錄在 `/v3/` 的 Session
      // 詳情印的是 `ES1! · Mancini FBD` —— 兩頁對同一筆紀錄有兩種講法。
      // 名字現在由共用模組給（跟判定、呈現對照同一個來源）。
      // ⚠️ 認不得就是 `null`，讓下面兩處自己誠實留白，**不得退回 id**。
      tplName: window.TENKI_OUTCOME.templateName(rec.templateId),
      elapsedSec: rec.durationSec || 0,
      awayCount: typeof rec.awayCount === 'number' ? rec.awayCount : 0,
      awayMs: typeof rec.awayMs === 'number' ? rec.awayMs : 0,
      // iOS 把 App 清掉之後回來，那段「離開」量到的是「隔多久才開 App」——
      // /v3/ 的 accrueAway 認出來就不累加，改立這個旗子（見 v6 的註解）。
      awayUnbounded: !!rec.awayUnbounded,
      // 🔴 `null` ＝「我們沒有這個數」，不是 `0` ＝「沒發生過」。
      // 決策進行中的同標的後續觸發由這一頁記在跨頁標記上、由 /v3/ 收束時寫進紀錄
      // （規格 §8）。**沒有這一欄的舊紀錄仍然是 null** —— renderRecap 會整列不顯示，
      // 而不是印一個謊報的「0 次」。
      sameSymbolUpdates: typeof rec.sameSymbolUpdates === 'number' ? rec.sameSymbolUpdates : null,
      // 🔴 這一筆**已經在 store 裡**（計時器那邊寫的）—— 收尾只能就地更新，
      // 不能再 push 一筆，否則同一筆決策存兩份、紀律統計失真。
      alreadyPersisted: true,
      recordTs: rec.ts,
    });
    return true;
  }

  // ═══════════════════════════════════════════════
  // 交棒到 /v3/ 的決策計時器
  //
  // 在這之前，快訊有自己的一套守望條，而 /v3/ 的 FDCB 是另一套 —— **兩個計時器
  // 從來沒有見過面**，快訊唯一通往 v3 的出口是 /v3/#session（歷史頁，不是一個
  // 跑起來的計時器）。founder：「從 tradingview快訊 - Tenki core快訊 -
  // 導入決策計時器」。所以這裡不再自己起計時，改成把這一筆交出去。
  //
  // 交棒走 localStorage 而不是 query string：**價位與標的不該進網址**
  // （會留在瀏覽歷史、被分享出去）。同源同裝置，localStorage 就夠，
  // 而且跟這個 repo 既有的跨頁共用（讀數、決策紀錄）是同一個做法。
  // ═══════════════════════════════════════════════

  /** 交棒信物的 key。v6 開頁時讀它。 */
  var HANDOFF_KEY = 'tenki.v6.handoff.v1';
  /** 信物的保鮮期。過期就不自動起跑 —— 昨天的快訊今天不該自己開始一個決策。 */
  var HANDOFF_TTL_MS = 5 * 60 * 1000;

  /**
   * 把這一筆快訊交給 /v3/ 的決策計時器，然後導過去。
   * @param {Object} alert 這筆快訊
   * @param {Object} tpl 使用者選的模板
   */
  function handOffToDecisionTimer(alert, tpl) {
    var payload = {
      symbol: alert.symbol,
      // 🔴 兩套 id 從來沒對上過（engine 的 FBD vs v6 的 MANCINI_FBD）——
      // PLAYBOOK 記著那次「名稱、圖示、readiness、badge 四處全錯而且沒有一處會報錯」。
      // 翻譯走共用模組，**兩邊的 id 都不改**（persisted contract）。
      templateId: window.TENKI_OUTCOME.toV6TemplateId(tpl.id),
      originAlertId: alert.id,
      price: typeof alert.price === 'number' && isFinite(alert.price) ? alert.price : null,
      condition: alert.condition || null,
      // 🔴 快訊到達的那一刻（規格 `docs/DECISION-RECORD-LOOP.md` §1.2 的 `alertAt`）。
      // 跟下面的 `ts` 不是同一件事：`ts` 是**交棒的那一刻**（保鮮期用它），
      // 而使用者可以收到推播三分鐘後才點進來 —— 「審視」那一段要的是前者。
      // 沒帶就是沒帶（null），不得拿 `Date.now()` 蓋掉它。
      alertAt: typeof alert.receivedAt === 'number' && isFinite(alert.receivedAt)
        ? alert.receivedAt : null,
      // 🔴 刀 1 那一題的答案（規劃 §2）。沒點就是 null。
      //    ⚠️ 這裡的 null 是**傳輸層**的「沒有」，跟 `price`／`alertAt` 同一種；
      //    「整個欄位不存在」那條紅線守在寫進紀錄的那一關（v6 `saveV6Outcome`）。
      //    認值走共用模組、而且只在收端認一次（`readFlushShape`）——
      //    兩端各認一次就會長出兩套判準。
      flushShape: state.pendingFlushShape,
      ts: Date.now(),
    };
    try { localStorage.setItem(HANDOFF_KEY, JSON.stringify(payload)); }
    catch (e) { /* 存不進去就不要導過去，免得那頁空手起跑一個不知道是誰的決策 */ return; }
    log('engaged', alert.symbol + ' — 交給決策計時器');
    window.location.href = '/v3/#decision';
  }

  // ── 決策進行中的回程橫幅 ──
  //
  // 這一塊以前是這一頁自己的守望條（startSession / endSession / 兩顆判定鍵）。
  // 第五輪把計時器交棒給 /v3/ 之後它就沒有呼叫者了；第七輪決定留著，理由是
  // 「它是規格 §8 唯一的實作」；第八輪把 §8 用跨頁標記正式補回來，那個理由失效。
  // 現在整塊改成它真正該做的事：**告訴你有一筆決策還在跑，並把你送回去。**
  //
  // 為什麼這一頁需要它（founder 2026-08-21 實走情境）：交易者的動線是
  // 「進入決策 → 跳回桌面 → 開交易 App 下單 → 回 TENKI Core」，而 PWA 的
  // start_url 就是這一頁 —— iOS 把 web app 清出記憶體之後，回來就落在這裡，
  // 看不到正在跑的計時器。沒有這條橫幅，那一刻畫面上完全沒有線索。
  //
  // 🔴 這裡**不放判定鍵**：判定只有一份，在 /v3/。

  function formatClock(sec) {
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function formatLevel(price) {
    return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  var decisionBarTimer = null;

  /** 有決策在跑就顯示橫幅，沒有就收起來。每秒重畫一次時鐘。 */
  function renderDecisionBar() {
    var m = readActiveDecision(Date.now());
    if (!m) {
      el.timerBar.classList.remove('show');
      el.timerUpdate.classList.remove('show');
      el.timerUpdate.textContent = '';
      if (decisionBarTimer) { clearInterval(decisionBarTimer); decisionBarTimer = null; }
      return;
    }
    el.timerLabel.textContent = m.symbol || m.name || '決策進行中';
    // 牆鐘 —— 跟 /v3/ 讀同一個 startedAtMs，兩邊的時鐘不會各說各話。
    el.timerClock.textContent = formatClock(Math.max(0, Math.floor((Date.now() - m.startedAtMs) / 1000)));
    // 快訊沒帶 price 就整行空著 —— 寧可沒有錨點，也不編一個價位出來。
    //
    // 🔴 非接受門檻接在同一行，字句與 `/v3/` 判定列的 `renderWatchAnchor()`
    //    **逐字相同**。這兩個面在描述同一筆決策，各寫一種講法就是這個 repo
    //    付過三次學費的那件事（同一筆紀錄一頁 100%、另一頁 0%）。
    // 🔴 只認 `symbol`，不退回 `m.name`（那是模板名，不是標的）——
    //    判準在 `decision-outcome.js` 的 `nonAcceptanceThreshold()`，
    //    算不出來就只印錨點，不印一個退回值。
    // ⚠️ 這一行**會換行**（`.watch-anchor` 沒有 nowrap），而換行會讓整條
    //    橫幅變高 → 事件鏈的底部預留跟著變。那是 ResizeObserver 在管的，
    //    但守門的高度 fixture 必須跟著換成這個**更長**的形狀，
    //    否則它守的是產品已經不會產生的版面（CLAUDE.md：上限類斷言
    //    的 fixture 必須是最長／最壞形）。
    var anchorSym = typeof m.symbol === 'string' ? m.symbol : null;
    var anchorThr = window.TENKI_OUTCOME.nonAcceptanceThreshold(m.anchorPrice, anchorSym);
    el.watchAnchor.textContent = (typeof m.anchorPrice === 'number')
      ? '關鍵價位 ' + formatLevel(m.anchorPrice)
        + (anchorThr === null ? '' : ' · 非接受門檻 ' + formatLevel(anchorThr))
      : '';
    el.timerBar.classList.add('show');
    if (!decisionBarTimer) decisionBarTimer = setInterval(renderDecisionBar, 1000);
  }

  /* 事件鏈底部要預留多少，取決於這條橫幅實際多高 —— 它有四個子元素，
     實測 38–110px 在動。寫死一個數字只會對其中一種（舊的 76px 對 64px 那種，
     有關鍵價位時就蓋掉事件鏈最後 25px，而那幾列捲不出來）。
     ⚠️ 量的是**不管有沒有 .show 都存在**的高度：橫幅是靠 transform 收起來的，
     收起來時高度照樣量得到，所以預留不會隨著決策開始／結束而跳動。
     ⚠️ 沒有 ResizeObserver（舊 WebView）時什麼都不做 —— CSS 的 fallback
     `var(--timer-bar-h, 64px)` 會讓它退回跟改之前逐像素相同的 76px。 */
  if (typeof ResizeObserver === 'function') {
    var syncTimerBarHeight = function () {
      var h = el.timerBar.getBoundingClientRect().height;
      if (h > 0) document.documentElement.style.setProperty('--timer-bar-h', h.toFixed(1) + 'px');
    };
    new ResizeObserver(syncTimerBarHeight).observe(el.timerBar);
    syncTimerBarHeight();
  }

  el.timerBar.addEventListener('click', function () {
    // 回到那一筆決策。/v3/ 開頁時 acceptHandoff() 拿不到信物就會走 resume。
    window.location.href = '/v3/#decision';
  });

  // ── 決策收束頁（計時器結束後，事件鏈的 Result 階段）— 視覺化收束 ──
  var MOMENTUM_LIMIT = 12;
  var prefersReducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
  }
  function easeOutCubic(p) { return 1 - Math.pow(1 - p, 3); }

  // 弧規格：有做出判定（進場或放棄）→ 整圈青；沒有判定 → 短弧（strain 色）。
  // 弧長不再代表「走了多完整」—— 那是舊的時間紀律語意。現在它只有兩種狀態：
  // 你做了判定，或你沒有。11 秒的判定與 8 分鐘的判定一樣是整圈。
  function resultArcSpec(judgment) {
    if (isDisciplined(resolveOutcomeTag(judgment))) {
      return { ratio: 1, colorVar: '--cyan-active' };
    }
    return { ratio: 0.12, colorVar: '--zone-strain' };
  }

  // canvas 弧（禁 SVG ring；比照 tissue-instrument 既有 canvas 先例）。固定 176px 尺寸，
  // 不讀 offsetWidth → 避開 PLAYBOOK §6「sheet 滑入中量到 0」陷阱。
  function drawResultArc(ratio, colorVar, animate, onDone) {
    var canvas = el.resultArc;
    if (!canvas || !canvas.getContext) { if (onDone) onDone(); return; }
    canvas.dataset.ratio = String(ratio); // 供 headless 驗證（canvas 像素難斷言）
    canvas.dataset.colorVar = colorVar;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    // 顯示尺寸由 CSS 的 --result-arc 決定（短視窗會縮小），這裡只跟著它調
    // backing store。**不要**在這裡再寫一次 style.width/height —— 那會蓋掉 CSS，
    // 兩個地方各記一份尺寸遲早不同步（PLAYBOOK §6：判定/尺寸只能有一個來源）。
    var size = Math.round(parseFloat(getComputedStyle(canvas).width)) || 176;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var cx = size / 2, cy = size / 2, r = size / 2 - 14, lw = 10, start = -Math.PI / 2;
    var color = cssVar(colorVar), track = cssVar('--border');

    function frame(p) {
      ctx.clearRect(0, 0, size, size);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = track; ctx.lineWidth = lw; ctx.lineCap = 'butt';
      ctx.stroke();
      var sweep = Math.PI * 2 * ratio * p;
      if (sweep > 0.001) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, start, start + sweep);
        ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round';
        ctx.stroke();
      }
    }

    if (!animate) { frame(1); if (onDone) onDone(); return; }
    var t0 = null, dur = 900;
    function step(ts) {
      if (t0 === null) t0 = ts;
      var p = Math.min((ts - t0) / dur, 1);
      frame(easeOutCubic(p));
      if (p < 1) requestAnimationFrame(step);
      else if (onDone) onDone();
    }
    requestAnimationFrame(step);
  }

  /**
   * 把完成率寫成「大數字 + 小註腳」兩段（收束頁的儀器表頭用）。
   * 🔴 只有 `.num` 走等寬 —— 註腳是中文，等寬 CJK 會撐成全形方塊。
   * ⚠️ `#resultRate` 的 textContent 仍然含「NN%」：preview-strip-color.mjs
   * 在驗 /100%/，把它拆成節點不能讓那條斷言紅。
   * @param {HTMLElement} node #resultRate
   * @param {string} value 大數字（'100%' 或 '—'）
   * @param {string} sub 註腳（'（1/1）'…），可為空
   */
  function setRateNode(node, value, sub) {
    node.textContent = '';
    var v = document.createElement('span'); v.className = 'num'; v.textContent = value;
    node.appendChild(v);
    if (sub) { var t = document.createElement('span'); t.className = 'sub'; t.textContent = sub; node.appendChild(t); }
  }

  // 完成率數字遞增（0 → 最終%）。末值與 rateText 的數字完全一致（供頁面與測試對齊）。
  // ⚠️ 標題文字「紀律完成率：」不再由這裡印 —— 它現在是表頭左邊那個微標籤。
  // rateText() 本身一個字不動：進入決策面板（renderEntryDiscipline）還在共用它。
  function countUpRate(all, animate) {
    var records = OUTCOME.decisionRecords(all);
    var node = el.resultRate;
    if (!node) return;
    if (records.length === 0) { setRateNode(node, '—', '（資料累積中）'); return; }
    var d = 0;
    records.forEach(function (r) { if (isDisciplined(r.outcomeTag)) d += 1; });
    var finalPct = Math.round((d / records.length) * 100);
    var suffix = '（' + d + '/' + records.length + '）' + schemaNote(records);
    if (!animate) { setRateNode(node, finalPct + '%', suffix); return; }
    var t0 = null, dur = 600;
    function step(ts) {
      if (t0 === null) t0 = ts;
      var p = Math.min((ts - t0) / dur, 1);
      setRateNode(node, Math.round(finalPct * easeOutCubic(p)) + '%', suffix);
      if (p < 1) requestAnimationFrame(step);
      else setRateNode(node, finalPct + '%', suffix);
    }
    requestAnimationFrame(step);
  }

  /**
   * Momentum strip 的段落顏色。**必須與 isDisciplined() 用同一個判定** ——
   * 兩者一旦分岔，同一筆決策會被條紋畫成跟完成率相反的意思。
   *
   * 2026-08-07 founder 實走查出：本函式原本逐一比對舊 tag 名
   * （stayed_disciplined / timed_out），結構守望改名後 `judged_entered`
   * 掉進 else 分支被畫成 strain 橘色，而正上方寫著「完成率 100%」。
   * 改成單一判定來源，讓它不可能再漂移。
   *
   * 兩個判定出口（進場 / 不做）**刻意同色** —— 配色不得暗示哪個「比較好」。
   *
   * @param {string} tag - outcomeTag（新舊語意皆可）。
   * @returns {string} CSS 色值。
   */
  function segColor(tag) {
    return isDisciplined(tag) ? cssVar('--zone-clear') : cssVar('--zone-strain');
  }

  /**
   * 一條 strip 至少要有這麼多筆才畫得出「趨勢」。
   *
   * 🔴 只有 1 筆時 strip 退化成**一條滿版的實心青條**，而它正上方就是紀律近況
   * 那條滿版青色進度條 —— 兩條長得一樣、講同一件事，第一次決策的使用者看到的
   * 就是這個（founder 2026-09-09 實走截圖）。實測：1 個 segment、寬 352px、
   * 實心 `rgb(0,180,216)`。
   * **一筆資料畫不出「最近幾次」**，那不是稀疏，是根本沒有那個量。
   */
  var MOMENTUM_MIN = 2;

  // momentum strip：最近 N 次收束（鏡射 domain selectRecentOutcomes），最右＝本次高亮。
  function renderMomentumStrip(all) {
    // 🔴 這條 strip 的每一格吃 `segColor()`，而 `segColor()` 只有紀律兩色 ——
    //    一筆略過進來會被塗成其中一個，也就是在宣稱一件沒發生的事。
    var records = OUTCOME.decisionRecords(all);
    var strip = el.resultStrip;
    if (!strip) return;
    strip.textContent = '';
    var recent = records.slice(Math.max(0, records.length - MOMENTUM_LIMIT));
    // 不夠就整條不出現 —— 跟「缺欄位就不准說否定」同一條規矩：
    // 沒有那個量的時候，留白比畫一條看起來像壞掉的進度條誠實。
    strip.hidden = recent.length < MOMENTUM_MIN;
    if (strip.hidden) return;
    recent.forEach(function (r, i) {
      var seg = document.createElement('div');
      seg.className = 'result-seg' + (i === recent.length - 1 ? ' now' : '');
      seg.style.background = segColor(r.outcomeTag);
      strip.appendChild(seg);
    });
  }

  // 本次事件鏈 recap（流程語言、事實）：快訊 → 同標的更新 → Readiness → 收束。
  /**
   * 值欄的一個片段。`num: true` 的才走等寬（--mono）。
   * 🔴 **不自動偵測數字**：`ES1!` 裡有一個 1，自動偵測會把 "ES" 排成比例字、
   * "1" 排成等寬，同一個代號兩種字體。哪些片段是「量」由呼叫端明講。
   * @param {string} t 文字
   * @param {boolean} [num] 是否為數字/代號（走等寬）
   */
  function seg(t, num) { return { t: String(t), num: !!num }; }

  function renderRecap(judgment, s) {
    var list = el.resultRecapList;
    if (!list) return;
    list.textContent = '';
    var disp = outcomeDisplay(judgment);
    // 欄位表：標籤 : 值。值欄左緣靠 .rc-label 的固定寬對齊成一條線。
    var rows = [
      // 標的代號整段走等寬 —— 它是代號不是句子（跟模板表的 .tpl-code 同一個理由）。
      { cls: 'on', label: '標的', segs: [seg(s.tplName ? s.symbol + ' · ' + s.tplName : s.symbol, true)] },
      // 缺欄位就不准說否定：不知道就整列不出現，不印「0 次」（PLAYBOOK）。
      typeof s.sameSymbolUpdates === 'number'
        ? { cls: s.sameSymbolUpdates > 0 ? 'on' : '', label: '同標的更新',
            segs: [seg(s.sameSymbolUpdates, true), seg(' 次')] }
        : null,
      // 事實，不是扣分項：在桌機/券商 APP 下單本來就會離開。
      // 🔴 **次數是真的，時長不一定。** 有一段離開跨過守望上限時（iOS 把
      //    App 清出記憶體），那段量到的是「隔多久才開 App」—— 次數照說，
      //    時長就說不知道。夾一個上限值等於宣稱「他離開了剛好 30:00」。
      { cls: '', label: '期間離開', segs: s.awayCount > 0
        ? (s.awayUnbounded
            ? [seg(s.awayCount, true), seg(' 次 · 時長不可知')]
            : [seg(s.awayCount, true), seg(' 次 · '), seg(formatClock(Math.round(s.awayMs / 1000)), true)])
        : [seg('沒有離開')] },
      { cls: disp.cls === 'disciplined' ? 'on' : 'off', label: '判定', segs: [seg(disp.text)] },
      // 「等了 NN:NN」原本擠在判定那句的尾巴。它是一個**量**，不是判定的形容詞
      // —— 給它自己的欄位，數字才對得齊上面那些。
      //
      // 🔴 **叫「用時」不叫「等待」**（founder 2026-10-30 實走截圖抓到）：
      //    這一格是 `elapsedSec`（起跑 → 收束），而 Session 詳情那一格
      //    「等待」是**判定 → 進場**（`waitedSec()`，規格 §1.2）——
      //    兩個完全不同的量。更糟的是詳情頁**另外有一格就叫「用時」**，
      //    而那才是這個數字。於是同一筆決策在兩頁上，同一個詞指著兩件事。
      //    `decision-outcome.js` 開頭那句「兩頁各寫一份判準就是這支模組存在的
      //    理由（2026-08-09 那次兩頁方言不同）」講的正是這個家族。
      { cls: '', label: '用時', segs: [seg(formatClock(s.elapsedSec), true)] },
    ];
    rows.filter(Boolean).forEach(function (row) {
      var rowEl = document.createElement('div');
      rowEl.className = 'result-recap-row ' + row.cls;
      var lab = document.createElement('span');
      lab.className = 'rc-label';
      lab.textContent = row.label;
      var val = document.createElement('span');
      val.className = 'rc-value';
      row.segs.forEach(function (sg) {
        var node = document.createElement('span');
        if (sg.num) node.className = 'num';
        node.textContent = sg.t;
        val.appendChild(node);
      });
      rowEl.appendChild(lab); rowEl.appendChild(val);
      list.appendChild(rowEl);
    });
  }

  function disciplineRate(all) {
    var records = OUTCOME.decisionRecords(all);
    if (records.length === 0) return 0;
    var d = 0;
    records.forEach(function (r) { if (isDisciplined(r.outcomeTag)) d += 1; });
    return d / records.length;
  }

  /**
   * 「我剛下單了」那顆。
   *
   * 🔴 它是一句關於**現在**的陳述 —— 按下去蓋的是 `Date.now()`
   * （`enteredAtSource: 'observed'`，誤差幾秒）。還沒下單的人**略過**，
   * 之後在 Session 詳情用「大概幾點進的」補，那條走 `'reported'`。
   * 規格 §3 硬規則 2：兩種來源**不可混算**，所以標記不得漏。
   *
   * 🔴 **可略過**（規格 §2 紅線：不知道的人仍然是一下點完）、
   * **可取消**（再按一次）—— 一個不可逆的誤觸會讓這筆紀錄從此說錯話，
   * 而這一下就只是一個按鈕。同「後來我進場了」那顆的既有紀律。
   *
   * ⚠️ 不在這裡放任何「要不要幫你開交易 App」—— 已立的規則（規格 §3）。
   *
   * ⚠️ 按鈕的樣子必須反映**紀錄現在的狀態**，不是「這次開頁有沒有按過」——
   * 否則一筆已經有下單時刻的紀錄會顯示成沒按過，再按一次就蓋上一個比較晚的
   * 時刻。今天到不了這條路（收束頁只由一次性回程票開），但畫面不該說假話。
   *
   * @param {boolean} asks 這一筆問不問得出下單時刻（＝判定成立並進場）
   */
  function renderEnteredNow(asks) {
    if (!el.resultEnteredBtn) return;
    // 每次開頁都換掉整顆，否則 listener 會疊上去（同反思晶片那條既有做法）。
    var fresh = el.resultEnteredBtn.cloneNode(true);
    el.resultEnteredBtn.parentNode.replaceChild(fresh, el.resultEnteredBtn);
    el.resultEnteredBtn = fresh;
    var marked = !!(state.pendingOutcome && typeof state.pendingOutcome.enteredAt === 'number');
    fresh.classList.toggle('sel', marked);
    fresh.textContent = marked ? '已記下下單時刻 ✓' : '我剛下單了';
    if (!asks) return;
    fresh.addEventListener('click', function () {
      if (!state.pendingOutcome) return;
      var already = typeof state.pendingOutcome.enteredAt === 'number';
      if (already) {
        // 🔴 收回去的時候**時間與來源都要消失**。留著的話這筆紀錄會同時說
        //    「我沒說我下單了」跟「我 14:03 下單」—— 自相矛盾，而且不會有人報錯。
        state.pendingOutcome.enteredAt = null;
        state.pendingOutcome.enteredAtSource = null;
        fresh.classList.remove('sel');
        fresh.textContent = '我剛下單了';
        return;
      }
      state.pendingOutcome.enteredAt = Date.now();
      state.pendingOutcome.enteredAtSource = 'observed';
      fresh.classList.add('sel');
      fresh.textContent = '已記下下單時刻 ✓';
    });
  }

  /**
   * 從已存在的那一筆讀一個欄位（沒有就 `undefined`）。
   *
   * @param {Object} s 回程票帶來的 session 快照
   * @param {string} field 欄位名
   * @returns {*} 既有的值，或 undefined
   */
  function existingField(s, field) {
    if (!s || !s.alreadyPersisted || typeof s.recordTs !== 'number') return undefined;
    var all = loadOutcomes();
    for (var i = 0; i < all.length; i += 1) {
      if (all[i].ts === s.recordTs) return all[i][field];
    }
    return undefined;
  }

  function openResult(judgment, s) {
    var disp = outcomeDisplay(judgment);
    state.pendingOutcome = {
      symbol: s.symbol,
      templateId: s.templateId,
      outcomeTag: resolveOutcomeTag(judgment),
      contextTag: null,
      // 結果軸（§9b）。進場 → pending（算一筆，結果待回填）；判定不成立 →
      // no_entry（推導）；未判定就離開 → null（不猜）。
      // 映射走共用模組（`/v3/` 建立紀錄時用的是同一支）——
      // 兩邊各抄一份的下場這個 repo 付過三次學費。
      tradeResult: window.TENKI_OUTCOME.defaultTradeResult(resolveOutcomeTag(judgment)),
      // 語意標記：讓統計認得出這筆是新語意，不與舊紀錄混算（見 disciplineRate 註解）。
      judgmentSchema: JUDGMENT_SCHEMA,
      awayCount: s.awayCount,
      awayMs: s.awayMs,
      durationSec: s.elapsedSec,
      // 回程時沿用既有紀錄的 ts —— 它是就地更新要用的 key。
      ts: s.recordTs || Date.now(),
      // 🔴 把既有紀錄的下單時刻接回來。不接的話，一筆已經標過的紀錄會在這一頁
      //    顯示成沒標過（而 `RECAP_OWNED_FIELDS` 的 `undefined` 跳過剛好讓它
      //    不被覆寫 —— 也就是說**畫面說謊而資料沒事**，更難發現）。
      enteredAt: existingField(s, 'enteredAt'),
      enteredAtSource: existingField(s, 'enteredAtSource'),
      alreadyPersisted: !!s.alreadyPersisted,
      // 這筆決策從哪個入口來（v6 的計時器決策寫 'v6'）。統一 store 是兩個入口
      // 合流的地方，沒有這個欄位 Session 頁就分不出來源。
      source: 'alert',
    };

    // 回程的那一筆已經在 store 裡 —— 再 concat 一次等於把同一筆算兩遍。
    var withThis = s.alreadyPersisted
      ? loadOutcomes()
      : loadOutcomes().concat([state.pendingOutcome]);

    // 認不得模板時只印標的 —— 標的本來就是這筆決策最重要的身分，
    // 而印一個內部 id 比少印一個名字糟得多。
    el.resultHead.textContent = s.tplName ? s.symbol + ' · ' + s.tplName : s.symbol;
    el.resultOutcome.textContent = disp.text;
    el.resultOutcome.className = 'result-outcome ' + disp.cls;
    // 沒有分母了 —— 沒有「應該等多久」這回事（§7 step 3 沒有時間表）。
    // 數字走等寬（跟軌跡表的 .num 同一個理由），「用了」兩個中文字不走。
    // 同上：這是用時，不是「等待」。「等了」會被讀成在等某件事發生。
    el.resultArcTime.textContent = '用了 ';
    var arcNum = document.createElement('span');
    arcNum.className = 'num';
    arcNum.textContent = formatClock(s.elapsedSec);
    el.resultArcTime.appendChild(arcNum);
    renderMomentumStrip(withThis);
    renderRecap(judgment, s);

    el.resultReflect.textContent = '';
    REFLECT_TAGS.forEach(function (tag) {
      var chip = document.createElement('button');
      chip.className = 'result-chip';
      chip.type = 'button';
      chip.textContent = tag;
      chip.addEventListener('click', function () {
        var picked = state.pendingOutcome && state.pendingOutcome.contextTag === tag;
        Array.prototype.forEach.call(el.resultReflect.children, function (c) { c.classList.remove('sel'); });
        if (!picked) {
          chip.classList.add('sel');
          if (state.pendingOutcome) state.pendingOutcome.contextTag = tag;
        } else if (state.pendingOutcome) {
          state.pendingOutcome.contextTag = null;
        }
      });
      el.resultReflect.appendChild(chip);
    });

    // ── 結果三選一（§9b）──
    // 🔴 只在「判定成立並進場」時問。其餘兩條路的結果是**推導**出來的，
    // 再問一次只會製造矛盾的紀錄。
    var asksTrade = judgment === 'entered';
    el.resultTrade.textContent = '';
    if (asksTrade) {
      window.TENKI_OUTCOME.TRADE_RESULT_CHIPS.forEach(function (opt) {
        var chip = document.createElement('button');
        chip.className = 'result-chip';
        chip.type = 'button';
        chip.textContent = opt.label;
        chip.setAttribute('data-trade-result', opt.value);
        chip.addEventListener('click', function () {
          var picked = state.pendingOutcome && state.pendingOutcome.tradeResult === opt.value;
          Array.prototype.forEach.call(el.resultTrade.children, function (c) { c.classList.remove('sel'); });
          if (!picked) {
            chip.classList.add('sel');
            if (state.pendingOutcome) state.pendingOutcome.tradeResult = opt.value;
          } else if (state.pendingOutcome) {
            // 🔴 取消選取回到 `pending`，**不是 null** —— 這筆交易確實發生了，
            // 只是結果未知。回到 null 會讓它從當日計數裡消失（契約檔頭）。
            state.pendingOutcome.tradeResult = 'pending';
          }
        });
        el.resultTrade.appendChild(chip);
      });
    }

    // ── 「我下單了」（§7 第 3 項）──
    // 🔴 跟結果晶片同一個閘：只有「判定成立並進場」才問得出下單時刻。
    //    判定不成立 ＝ 沒有要下的單；未判定 ＝ 連有沒有交易都不知道。
    renderEnteredNow(asksTrade);

    // 依收束頁設定決定各區塊顯示（記錄一律照常，只影響呈現）。
    toggleHidden(el.resultTradeWrap, asksTrade);
    toggleHidden(el.resultEnteredWrap, asksTrade);
    toggleHidden(el.resultHistory, state.resultSettings.showHistory);
    toggleHidden(el.resultRecap, state.resultSettings.showRecap);
    toggleHidden(el.resultReflectWrap, state.resultSettings.showReflect);

    // ── 揭示編排（choreographed reveal）──
    // 弧掃完才依序放出：微光 breath → outcome 落定 → 完成率遞增 + meter 填 → 下方區塊 cascade。
    // reduced-motion 一律畫終態（不加 .reveal，元素預設可見；onDone 同步觸發、無 glow）。
    var animate = !prefersReducedMotion;
    var spec = resultArcSpec(judgment);
    var rate = disciplineRate(withThis);
    var revealItems = [
      el.resultHistory, el.resultRecap, el.resultReflectWrap,
      el.resultEnteredWrap, el.resultTradeWrap,
    ];

    // 重置上一次的編排殘留
    el.resultArcCenter.classList.remove('landed');
    if (el.resultArcGlow) el.resultArcGlow.classList.remove('pulse');
    revealItems.forEach(function (node) { if (node) node.classList.remove('in'); });
    el.resultSheet.classList.toggle('reveal', animate);
    if (animate) setRateNode(el.resultRate, '0%', '');
    else countUpRate(withThis, false);
    el.resultMeterFill.style.width = '0';

    openSheet(el.resultSheet);

    function reveal() {
      el.resultMeterFill.style.width = Math.round(rate * 100) + '%';
      countUpRate(withThis, animate);
      el.resultArcCenter.classList.add('landed');
      if (animate && el.resultArcGlow) {
        el.resultArcGlow.style.setProperty('--glow', cssVar(spec.colorVar));
        el.resultArcGlow.classList.add('pulse');
        el.resultArcGlow.addEventListener('animationend', function handler() {
          el.resultArcGlow.classList.remove('pulse');
          el.resultArcGlow.removeEventListener('animationend', handler);
        });
      }
      revealItems.forEach(function (node, i) {
        if (!node) return;
        if (!animate) { node.classList.add('in'); return; }
        setTimeout(function () { node.classList.add('in'); }, i * 90);
      });
    }

    requestAnimationFrame(function () {
      drawResultArc(spec.ratio, spec.colorVar, animate, reveal);
    });
  }

  // 收束頁離開（存檔或關閉皆持久化，避免漏記）
  function finalizeResult() {
    if (!state.pendingOutcome) return;
    saveOutcome(state.pendingOutcome);
    refreshDiscipline();
    // 收束不是終點：這筆已經寫進統一 store（`tenki.alert.outcomes.v1`），
    // /v3/ 的 Session 頁就是它的去處。`applyEntryHash()` 認得 `#session`，
    // 所以這條連結直接落在決策紀錄那一頁。
    log('mark', state.pendingOutcome.symbol + ' — 已記入決策紀錄',
      { text: '看歷史', href: '/v3/#session' });
    state.pendingOutcome = null;
  }

  /** 決策紀錄的所在。`applyEntryHash()` 認得 `#session`，直接落在那一頁。 */
  var RECORD_HREF = '/v3/#session';

  // 兩個出口**都先記錄** —— 記錄不是選項，是收束的一部分。
  // 差別只在記錄完要留在這裡，還是去看它在紀錄裡的樣子。
  el.btnResultSave.addEventListener('click', function () {
    finalizeResult();
    closeSheets();
  });
  el.btnResultRecord.addEventListener('click', function () {
    finalizeResult();
    window.location.href = RECORD_HREF;
  });
  // 紀律近況那一塊本來就是決策紀錄的預覽，點它等同「去看完整的」。
  el.resultHistory.addEventListener('click', function () {
    finalizeResult();
    window.location.href = RECORD_HREF;
  });

  // 「結構確認期間離開了多久」現在由 /v3/ 記 —— 決策真正在跑的地方是那一頁，
  // 而且它把離開寫進跨頁快照，連「離開之後沒回來就被清掉記憶體」都記得住。
  // 這一頁曾經有一份同樣的追蹤，但它靠 state.session（只有 startSession 會設），
  // 交棒之後永遠進不去 —— 兩份同語意的實作留一份就好。

  // 回到這一頁時（含 iOS 把 App 換回前景）重畫橫幅，不用等下一次 tick。
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') renderDecisionBar();
  });

  // ── 連接 TradingView（專屬頻道，零輸入配對；真訊號與模擬走同一條 ingest 管線）──
  var POLL_INTERVAL_MS = 10 * 1000;
  var CHANNEL_KEY = 'tenki.alert.channel';
  // 每頻道記「上次看過的最新一則時間戳」：開頁一律補上你還沒看過的（不論多久前觸發），
  // 看過的不再重複跳。取代舊的固定時間回看窗（60 分鐘太短，隔天開就漏）。
  var LASTSEEN_PREFIX = 'tenki.alert.lastseen.';

  var live = {
    pollTimer: null,
    channelId: '',
    sinceMs: 0,
    seenIds: {},
    catchUp: false,
    // Vercel Deployment Protection 的 bypass query（如 'x-vercel-protection-bypass=xxx'）。
    // 這個部署有 SSO 保護時，匿名的 TradingView POST 會在 edge 就被擋掉、根本進不到
    // /api/alert。TradingView 不能帶自訂 header，所以官方解法是把同一組密鑰放進 query。
    // 專案沒開 Protection Bypass for Automation 時是空字串 → 網址跟以前一模一樣。
    //
    // ⚠️ 範圍更正（2026-08-06）：實際被保護的只有**分支 preview**。正式站
    // （<project>.vercel.app）即使 SSO 開著也匿名可達 —— Standard Protection
    // 豁免的是正式站網址本身，不是只有自訂網域。此處原本的註解宣稱正式站也在牆後，
    // 那是錯的（見 docs/PLAYBOOK.md §4）。
    bypassQuery: '',
  };

  function getChannel() { return localStorage.getItem(CHANNEL_KEY) || ''; }

  // 向 server 問這個部署的 bypass query。既有頻道不用重新配對就能補上。
  function loadBypassQuery() {
    // no-store：密鑰是「之後才會出現」的東西，不能讓瀏覽器把「還沒有」那一版快取住。
    return fetch('/api/channel', { method: 'GET', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        live.bypassQuery = (data && typeof data.bypassQuery === 'string') ? data.bypassQuery : '';
      })
      .catch(function () { live.bypassQuery = ''; });
  }

  function loadLastSeen(channelId) {
    return Number(localStorage.getItem(LASTSEEN_PREFIX + channelId)) || 0;
  }

  function advanceSince(receivedAt) {
    if (receivedAt > live.sinceMs) {
      live.sinceMs = receivedAt;
      if (live.channelId) localStorage.setItem(LASTSEEN_PREFIX + live.channelId, String(receivedAt));
    }
  }

  // 快訊網址產生器：把使用者填的欄位（標的必填，週期/策略可選）烤進 webhook URL，
  // 存在此瀏覽器。複製到的就是完整可用連結 — 根治「裸連結漏 symbol → 400」的坑。
  var FIELDS_KEY = 'tenki.alert.fields.v1';

  function loadFields() {
    try {
      var raw = JSON.parse(localStorage.getItem(FIELDS_KEY) || '{}');
      return {
        symbol: typeof raw.symbol === 'string' ? raw.symbol : 'ES1!',
        timeframe: typeof raw.timeframe === 'string' ? raw.timeframe : '',
        strategy: typeof raw.strategy === 'string' ? raw.strategy : '',
      };
    } catch (e) {
      return { symbol: 'ES1!', timeframe: '', strategy: '' };
    }
  }

  function currentFields() {
    return {
      symbol: (el.liveSymbol.value || '').trim(),
      timeframe: (el.liveTimeframe.value || '').trim(),
      strategy: (el.liveStrategy.value || '').trim(),
    };
  }

  function webhookUrlFor(channelId) {
    var url = location.origin + '/api/alert?ch=' + channelId;
    var f = currentFields();
    if (f.symbol) url += '&symbol=' + encodeURIComponent(f.symbol);
    if (f.timeframe) url += '&timeframe=' + encodeURIComponent(f.timeframe);
    if (f.strategy) url += '&strategy=' + encodeURIComponent(f.strategy);
    if (live.bypassQuery) url += '&' + live.bypassQuery;
    return url;
  }

  // 只更新顯示的 URL 與缺 symbol 警示，不重啟輪詢（頻道未變）。
  function renderWebhookUrl() {
    var channelId = getChannel();
    if (!channelId) return;
    el.liveUrl.textContent = webhookUrlFor(channelId);
    if (currentFields().symbol) el.liveUrlWarn.setAttribute('hidden', '');
    else el.liveUrlWarn.removeAttribute('hidden');
  }

  // 把標的綁成「頻道預設 symbol」（server 端）→ 就算 TradingView 貼的是裸 ?ch= 連結，
  // /api/alert 也會回填這個 symbol、不再 400。debounce 避免每次按鍵都打 API。
  var symbolBindTimer = null;
  function syncChannelSymbol() {
    var channelId = getChannel();
    var symbol = currentFields().symbol;
    if (!channelId || !symbol) return;
    if (symbolBindTimer) clearTimeout(symbolBindTimer);
    symbolBindTimer = setTimeout(function () {
      fetch('/api/channel?ch=' + encodeURIComponent(channelId), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ symbol: symbol }),
      }).catch(function () { /* best-effort：綁定失敗不影響頁面 */ });
    }, 700);
  }

  function setLiveStatus(text, dotState) {
    el.liveStatus.textContent = text;
    el.liveDot.classList.remove('on', 'err');
    if (dotState) el.liveDot.classList.add(dotState);
  }

  function stopPolling() {
    if (live.pollTimer) { clearInterval(live.pollTimer); live.pollTimer = null; }
  }

  function normalizeLiveAlert(raw) {
    return {
      id: raw.id,
      symbol: raw.symbol,
      condition: raw.condition || 'Signal',
      timeframe: raw.timeframe || '—',
      strategyHint: raw.strategyHint,
      note: raw.note || '',
      // TradingView payload 的 price 欄位（docs/TRADINGVIEW-ALERT-SPEC.md）——
      // 結構守望拿它當錨點。沒帶就是 null，錨點行不顯示，不編數字。
      price: typeof raw.price === 'number' && isFinite(raw.price) ? raw.price : null,
      receivedAt: raw.receivedAt,
    };
  }

  function pollOnce(channelId) {
    fetch('/api/alerts?ch=' + encodeURIComponent(channelId) + '&since=' + live.sinceMs)
      .then(function (response) {
        if (response.status === 404) {
          stopPolling();
          setLiveStatus('連結已失效，請重設', 'err');
          return null;
        }
        if (!response.ok) {
          setLiveStatus('伺服器回應 ' + response.status, 'err');
          return null;
        }
        return response.json();
      })
      .then(function (payload) {
        if (!payload || !Array.isArray(payload.alerts)) return;
        setLiveStatus('接收中 · ' + nowLabel(), 'on');

        // API 回新→舊；反轉成舊→新，同毫秒邊界用 id 去重
        var unseen = payload.alerts.slice().reverse().filter(function (raw) {
          return raw && raw.id && !live.seenIds[raw.id];
        });

        if (live.catchUp) {
          // 開頁首輪：把「還沒看過的」全部標記已讀，只讓最新一則浮出決策面板，
          // 較舊者靜默記錄（避免開頁被一串舊快訊轟炸，同時不漏掉任何未讀的）。
          live.catchUp = false;
          if (unseen.length === 0) return;
          unseen.forEach(function (raw) {
            live.seenIds[raw.id] = true;
            advanceSince(raw.receivedAt);
          });
          unseen.slice(0, -1).forEach(function (raw) {
            log('received', raw.symbol + ' · ' + (raw.condition || 'Signal') + '（稍早）');
          });
          ingest(normalizeLiveAlert(unseen[unseen.length - 1]));
          return;
        }

        unseen.forEach(function (raw) {
          live.seenIds[raw.id] = true;
          advanceSince(raw.receivedAt);
          ingest(normalizeLiveAlert(raw));
        });
      })
      .catch(function () {
        setLiveStatus('連線失敗，將重試', 'err');
      });
  }

  function startPolling(channelId) {
    stopPolling();
    // 從「上次看過的最新一則」之後開始收 → 開頁補上所有未讀的（不論多久前觸發），
    // 看過的不再重複跳。首輪只浮出最新一則面板（catch-up）。
    live.channelId = channelId;
    live.sinceMs = loadLastSeen(channelId);
    live.catchUp = true;
    setLiveStatus('接收中…', 'on');
    pollOnce(channelId);
    live.pollTimer = setInterval(function () { pollOnce(channelId); }, POLL_INTERVAL_MS);
  }

  var bypassAsked = false;

  function renderLive() {
    var channelId = getChannel();
    if (channelId) {
      el.liveSetup.setAttribute('hidden', '');
      el.liveReady.removeAttribute('hidden');
      renderWebhookUrl();
      if (!bypassAsked) {
        bypassAsked = true;
        // 問完再重畫一次網址 —— 拿不到就維持原樣，不擋任何流程。
        loadBypassQuery().then(renderWebhookUrl);
      }
      syncChannelSymbol(); // 開頁即把目前標的綁成頻道預設（既有頻道也回填）
      startPolling(channelId); // 有連結就自動接收，零動作
    } else {
      el.liveReady.setAttribute('hidden', '');
      el.liveSetup.removeAttribute('hidden');
      stopPolling();
      setLiveStatus('尚未配對', '');
    }
    refreshPushRow();
  }

  // ── Web Push（關掉網頁也收得到；需 VAPID env + iOS 加入主畫面）──
  var VAPID_PUBLIC_KEY = 'BE5Hjv2X1RFsHr7xNGK1Cs0A3biRzZm5nIaN3CnEXHzyU4Pp271e04liOJSfwD0RwjhSukZQvpyHOse_37Nz9es';
  var PUSH_FLAG_KEY = 'tenki.alert.push.on';

  function pushSupported() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  }

  function urlB64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(base64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function setPushStatus(text, on) {
    if (el.livePushStatus) el.livePushStatus.textContent = text;
    if (el.livePushBtn) el.livePushBtn.classList.toggle('on', !!on);
  }

  // 把（瀏覽器已有的）推播訂閱重新綁到「當前頻道」的 server 端。頻道可能因重設連結 /
  // 新 PWA session 而更換，而 getSubscription() 只反映本機訂閱 → 若不重綁，webhook 打到
  // 新頻道、訂閱還掛在舊頻道 → server subscriptions=0、關掉網頁就收不到。冪等（endpoint 去重）。
  /**
   * 把這支瀏覽器既有的訂閱重綁到**當前**頻道，並回報有沒有成功。
   *
   * 🔴 舊版是 fire-and-forget（`.catch(() => {})`、而且連 `r.ok` 都沒看），
   *    而呼叫端在它送出之前就已經印了「關掉網頁也會收到快訊」——
   *    那句話的全部依據只是「本機有一個 subscription 物件」。
   *    重設連結之後，訂閱能不能跟到新連結**完全由這次重綁決定**，
   *    也就是畫面唯一宣告的那件事，正好是它唯一不檢查的那一步。
   *    （CLAUDE.md：樂觀的結論要靠通過一個正向測試拿到，不得是 fallthrough。）
   *
   * ⚠️ `fetch` 的 reject 只涵蓋網路層。400/404/500 是**成功的 fetch**，
   *    所以 `r.ok` 要自己看 —— 少了它，伺服器說「這個頻道不存在」也會被讀成成功。
   *
   * @param {PushSubscription} sub 瀏覽器既有的訂閱
   * @returns {Promise<boolean>} server 真的收下了才是 true
   */
  function rebindPush(sub) {
    var ch = getChannel();
    if (!ch || !sub) return Promise.resolve(false);
    return fetch('/api/subscribe?ch=' + ch, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(sub),
    })
      .then(function (r) { return r.ok; })
      .catch(function () { return false; });
  }

  function refreshPushRow() {
    if (!el.livePushRow) return;
    // 還沒配對頻道 → 整列不出現（推播綁在頻道上，沒頻道就無從談起）。
    if (!getChannel()) {
      el.livePushRow.setAttribute('hidden', '');
      return;
    }
    el.livePushRow.removeAttribute('hidden');
    // 🔴 瀏覽器不支援時**不要整列消失** —— 那樣畫面上完全沒有解釋，
    // 使用者只會看到「推播的按鈕不見了」。founder 2026-08-21 實走就卡在這裡：
    // in-app 瀏覽器沒有 PushManager，那一列整個不見，看不出下一步是什麼。
    // 留著並說出原因與下一步，跟自我測試那句紅字同一條規則（要講出範圍）。
    if (!pushSupported()) {
      el.livePushBtn.disabled = true;
      // 🔴 只改文字那一格 —— 寫 `livePushBtn.textContent` 會把筆畫圖示一起洗掉。
      if (el.livePushLabel) el.livePushLabel.textContent = '手機推播（這個瀏覽器不支援）';
      setPushStatus('iOS 只有「加入主畫面」後、從主畫面那顆圖示開啟的 App 才有網頁推播'
        + '（Safari 分頁與 App 內建瀏覽器都沒有）。⚠️ 主畫面 App 有自己的儲存空間，'
        + '會產生一條新的專屬連結 —— 開啟推播後記得回來「複製連結」重貼進 TradingView，'
        + '否則快訊會送到舊的通道。', false);
      return;
    }
    el.livePushBtn.disabled = false;
    navigator.serviceWorker.getRegistration('/decision-alert/').then(function (reg) {
      if (!reg || !reg.pushManager) return;
      reg.pushManager.getSubscription().then(function (sub) {
        if (sub) {
          // 🔴 按鈕講的是**瀏覽器**的狀態（這支瀏覽器訂閱了嗎），
          //    底下那行講的是**頻道**的狀態（這條連結推得到你嗎）。
          //    兩件不同的事，所以兩句話 —— 合成一句的話，其中一條路一定被講錯。
          if (el.livePushLabel) el.livePushLabel.textContent = '手機推播已開啟';
          setPushStatus('正在把推播接到這條連結…', true);
          rebindPush(sub).then(function (ok) {
            setPushStatus(
              ok
                ? '關掉網頁也會收到快訊。'
                : '這支瀏覽器的推播是開的，但還沒接到這條連結 —— 按一次上面的按鈕重接。',
              ok,
            );
          });
        }
      });
    }).catch(function () {});
  }

  function enablePush() {
    var ch = getChannel();
    if (!ch) { setPushStatus('請先產生連結（配對頻道）。', false); return; }
    if (!pushSupported()) { setPushStatus('此瀏覽器不支援推播（iOS 請先用分享鈕加入主畫面）。', false); return; }
    setPushStatus('請求通知權限中…', false);
    navigator.serviceWorker.register('/decision-alert/sw.js')
      .then(function (reg) {
        return Notification.requestPermission().then(function (perm) {
          if (perm !== 'granted') { setPushStatus('通知權限被拒 — 到系統設定開啟後再試。', false); return null; }
          return reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlB64ToUint8Array(VAPID_PUBLIC_KEY),
          });
        });
      })
      .then(function (sub) {
        if (!sub) return null;
        return fetch('/api/subscribe?ch=' + ch, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(sub),
        }).then(function (r) {
          if (!r.ok) throw new Error('伺服器 ' + r.status);
          localStorage.setItem(PUSH_FLAG_KEY, '1');
          if (el.livePushLabel) el.livePushLabel.textContent = '手機推播已開啟';
          setPushStatus('搞定 — 關掉網頁、ES1! 觸發也會跳通知。', true);
        });
      })
      .catch(function (err) {
        setPushStatus('開啟失敗：' + (err && err.message ? err.message : err), false);
      });
  }

  if (el.livePushBtn) el.livePushBtn.addEventListener('click', enablePush);

  function generateChannel() {
    setLiveStatus('產生連結中…', 'on');
    fetch('/api/channel', { method: 'POST' })
      .then(function (response) {
        if (!response.ok) {
          return response.json().then(function (payload) {
            throw new Error((payload && payload.error) || ('伺服器回應 ' + response.status));
          });
        }
        return response.json();
      })
      .then(function (payload) {
        if (!payload || !payload.channelId) throw new Error('回應缺 channelId');
        localStorage.setItem(CHANNEL_KEY, payload.channelId);
        live.seenIds = {};
        renderLive();
        // 🔴 剛剛才有地方可回報 —— 開頁那一次（沒有頻道）必然是空手回來的。
        //    不補這一次，今天已經在等結果的那幾筆要等到下一次寫入才會被數到。
        window.TENKI_OUTCOME.reportOpenCount();
        // 🔴 提醒**留著**，不是閃一下。使用者按完重設通常會先去別的地方，
        //    回來時那句話還要在 —— 它要活到他真的去複製連結為止。
        if (pendingRepaste) {
          setResetNote('⚠️ 新連結已產生 —— TradingView 裡每一則 alert 都要重貼。'
            + '沒改到的那幾則會安靜地失效（顯示「已送達」但收不到）。');
        }
      })
      .catch(function (error) {
        setLiveStatus(String(error.message || error), 'err');
      });
  }

  el.liveGenerate.addEventListener('click', generateChannel);

  // ═══════════════════════════════════════════════
  // 重設連結 —— 一個**安靜地**破壞性的動作
  //
  // 🔴 founder 2026-10-30 實走踩到：按了重設、TradingView 沒有逐則重貼，
  //    於是舊 alert 繼續 POST 到舊頻道 —— 那條頻道在 Redis 裡還活著
  //    （30 天 TTL），所以 **TradingView 顯示「已送達」**，而 App 不再輪詢它，
  //    快訊人間蒸發。**兩邊都不報錯**，畫面上看不出任何異狀。
  //
  // 所以這裡要講兩次：按下去之前（它會做什麼），按下去之後（還要去做什麼）。
  // ⚠️ 刻意**不是 modal**：一條就地的帶子，不奪取焦點、不擋任何操作。
  //    （founder 2026-10-29「不要 modal」那條裁決管的是收束頁的結果詢問，
  //     跟破壞性動作的二次確認不是同一件事 —— 但形狀仍然照那條走。）
  // ═══════════════════════════════════════════════

  /** 二次確認自動解除的時間，毫秒。 */
  var RESET_ARM_MS = 8000;
  var resetArmed = false;
  var resetArmTimer = null;
  /** 重設完成之後還欠一句「去重貼」—— 直到他按下複製連結為止。 */
  var pendingRepaste = false;

  /** 顯示／清掉重設那條帶子。text 為空就收起來。 */
  function setResetNote(text) {
    if (!el.liveResetWarn) return;
    el.liveResetWarn.textContent = text || '';
    el.liveResetWarn.hidden = !text;
  }

  /** 回到「還沒按過」的狀態。 */
  function disarmReset() {
    resetArmed = false;
    if (resetArmTimer) { clearTimeout(resetArmTimer); resetArmTimer = null; }
    el.liveReset.textContent = '重設連結';
    setResetNote('');
  }

  el.liveReset.addEventListener('click', function () {
    if (!resetArmed) {
      resetArmed = true;
      el.liveReset.textContent = '確定重設';
      // 🔴 這段文案的重點是「不會報錯」—— 使用者預期的失敗是看得見的失敗，
      //    而這個失敗的全部危險就在於它看起來像成功。
      setResetNote('⚠️ 重設會換一條新連結。舊的那條不會報錯 —— 它會安靜地失效：'
        + 'TradingView 照樣顯示「已送達」，而快訊不會再出現在這裡。'
        + '所以 TradingView 裡每一則用到舊連結的 alert 都要重貼。再按一次「確定重設」繼續。');
      resetArmTimer = setTimeout(disarmReset, RESET_ARM_MS);
      return;
    }
    disarmReset();
    localStorage.removeItem(CHANNEL_KEY);
    live.seenIds = {};
    pendingRepaste = true;
    generateChannel(); // 舊頻道 30 天自然過期；在那之前它只是沒人讀
  });

  el.liveCopy.addEventListener('click', function () {
    // 按了複製 ＝ 他正要去重貼。提醒的任務到此結束。
    pendingRepaste = false;
    setResetNote('');
    var url = el.liveUrl.textContent;
    var done = function () {
      el.liveCopy.textContent = '已複製 ✓';
      setTimeout(function () { el.liveCopy.textContent = '複製連結'; }, 1500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, done);
    } else {
      done();
    }
  });

  // 「測試這條連結」：用 TradingView 的身分打一次自己的 webhook URL。
  //
  // 為什麼要 credentials:'omit' —— 這頁自己輪詢 /api/alerts 會通，是因為瀏覽器帶著
  // Vercel SSO 的登入 cookie；TradingView 沒有那顆 cookie，會在 edge 就被擋掉。
  // 不拆掉 cookie 的測試只會測到「我登入了」，測不出 TradingView 的處境。
  //
  // 探針用 GET：/api/alert 的第一道檢查就是 method，會回 405 JSON。到得了那個 405
  // 就代表請求穿過了保護層（而且不會寫進任何一筆快訊、不污染紀錄）。收到別的東西
  // ——轉址、HTML 登入頁、401——就是被保護層擋在門外。
  /**
   * 這道牆的範圍。分支 preview 才有，正式站不受影響 —— 不講的話，
   * 上面那句紅字看起來像是整個快訊功能壞掉。
   * @returns {string} 要接在錯誤訊息後面的補充（正式站上是空字串）
   */
  function scopeNote() {
    if (!/-git-/.test(location.hostname)) return '';
    // ⚠️ 這是 textContent，不是 markdown —— 這裡不能用 ** 標粗體，會原樣印出星號。
    return ' ⚠️ 你現在在分支預覽上，這道牆是分支預覽才有的 —— 正式站'
      + '（tenki-emotion-app.vercel.app）匿名可達，不受影響。要在這條分支上'
      + '實測 TradingView 才需要補密鑰；只是要走流程的話，用上面三顆模擬快訊鍵就夠了。';
  }

  function runWebhookSelfTest() {
    var url = el.liveUrl.textContent;
    if (!url) return;
    el.liveSelfTest.disabled = true;
    el.liveSelfTestResult.textContent = '測試中…';
    fetch(url, { method: 'GET', credentials: 'omit', redirect: 'manual', cache: 'no-store' })
      .then(function (res) {
        if (res.status === 405) return res.json().then(function () { return null; });
        if (res.status === 0 || res.type === 'opaqueredirect') {
          return '被部署保護擋下（轉址到登入頁）—— TradingView 送來的快訊也會這樣消失。修法見 docs/TRADINGVIEW-SETUP.md §1。';
        }
        if (res.status === 401 || res.status === 403) {
          return '被部署保護擋下（' + res.status + '）—— TradingView 送來的快訊也會這樣消失。修法見 docs/TRADINGVIEW-SETUP.md §1。';
        }
        return '回了非預期的 ' + res.status + ' —— 這條連結不能用。';
      })
      .then(function (problem) {
        if (problem) {
          // 分辨「密鑰沒進到這個部署」與「密鑰有了但仍被擋」—— 兩者的下一步不同，
          // 只說「被擋下」會讓人反覆重試同一件事。
          var cause = live.bypassQuery
            ? '這個部署有 bypass 密鑰，但仍被擋 —— 密鑰可能已失效或被撤銷。'
            : '這個部署讀不到 bypass 密鑰（VERCEL_AUTOMATION_BYPASS_SECRET 未注入）—— 密鑰沒生成、沒勾「設為環境變數」，或生成後還沒重新部署。';
          // 🔴 **講清楚這道牆的範圍，否則這句紅字會被讀成「快訊功能壞了」。**
          // TRADINGVIEW-SETUP.md §1 有一整個框在講這個誤會：2026-08-05 的文件寫成
          // 「正式站也在牆後」，害一整輪除錯走去關 SSO、生密鑰，而真正的原因在別處。
          // 實測（2026-08-06）：正式站匿名可達，被保護的只有分支 preview。
          el.liveSelfTestResult.textContent = '❌ ' + problem + ' ' + cause + scopeNote();
        } else {
          el.liveSelfTestResult.textContent = '✅ 這條連結通到 TENKI —— TradingView 可以送達（沒有寫入任何快訊）。';
        }
      })
      .catch(function () {
        el.liveSelfTestResult.textContent = '❌ 連不上 —— 多半是被部署保護擋在門外。修法見 docs/TRADINGVIEW-SETUP.md §1。';
      })
      .then(function () { el.liveSelfTest.disabled = false; });
  }

  el.liveSelfTest.addEventListener('click', runWebhookSelfTest);

  el.liveToggle.addEventListener('click', function () {
    var hidden = el.liveBody.hasAttribute('hidden');
    if (hidden) { el.liveBody.removeAttribute('hidden'); el.liveChevron.textContent = '▴'; }
    else { el.liveBody.setAttribute('hidden', ''); el.liveChevron.textContent = '▾'; }
  });

  // 初始化欄位輸入（從 localStorage 帶回，預設標的 ES1!）+ 即時更新網址。
  (function initFields() {
    var f = loadFields();
    el.liveSymbol.value = f.symbol;
    el.liveTimeframe.value = f.timeframe;
    el.liveStrategy.value = f.strategy;
    ['liveSymbol', 'liveTimeframe', 'liveStrategy'].forEach(function (id) {
      el[id].addEventListener('input', function () {
        localStorage.setItem(FIELDS_KEY, JSON.stringify(currentFields()));
        renderWebhookUrl();
        if (id === 'liveSymbol') syncChannelSymbol(); // 標的變更 → 更新頻道預設
      });
    });
  })();

  renderLive();

  // ── 模擬按鈕 ──
  // ES1! 單一標的 · Mancini 假跌破（FBD）— 對齊 founder 實際交易型態（示意值）
  el.btnSingle.addEventListener('click', function () {
    ingest(makeAlert('ES1!', '假跌破 FBD', '1m', 'Mancini', '關鍵價位掃低後收回（示意）', 6851));
  });

  // 同一檔快速下殺，一波內連踩兩個關鍵價位 → 60s 窗聚合（不是多檔同時）
  el.btnMulti.addEventListener('click', function () {
    var now = Date.now();
    var a = makeAlert('ES1!', '掃下緣', '1m', 'Mancini', '快速下殺掃到下緣（示意）', 6851);
    var b = makeAlert('ES1!', '續破下一級', '1m', 'Mancini', '同一波再破下一個關鍵價位（示意）', 6844);
    a.receivedAt = now;
    b.receivedAt = now + 3000; // 同一波 3 秒內連踩兩級
    ingestGroup([a, b]);
  });

  // 同一價位 K 棒內反覆穿越 → 冷卻抑制（不轟炸）
  el.btnRepeat.addEventListener('click', function () {
    ingest(makeAlert('ES1!', '假跌破 FBD', '1m', 'Mancini', '同一價位 K 棒內反覆穿越（示意）', 6851));
  });

  // ── 決策節奏設定面板 ──
  function settingsIsDefault() {
    var d = DEFAULT_SETTINGS, s = state.settings;
    return s.cooldownSec === d.cooldownSec && s.aggregationSec === d.aggregationSec &&
      s.strainSilent === d.strainSilent && s.sessionQuietUpdate === d.sessionQuietUpdate &&
      s.quietWindow === d.quietWindow && s.cadenceCollapse === d.cadenceCollapse;
  }
  function updateSettingsStatus() {
    el.setStatus.textContent = settingsIsDefault() ? '預設' : '已自訂';
  }
  function renderSettingsInputs() {
    el.setCooldown.value = state.settings.cooldownSec;
    el.setAggregation.value = state.settings.aggregationSec;
    el.setStrainSilent.checked = state.settings.strainSilent;
    el.setSessionQuiet.checked = state.settings.sessionQuietUpdate;
    el.setQuietWindow.checked = state.settings.quietWindow;
    el.setCadenceCollapse.checked = state.settings.cadenceCollapse;
    updateSettingsStatus();
  }
  function persistSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    updateSettingsStatus();
  }
  function readNumberInput(inputEl, fallback) {
    var v = parseInt(inputEl.value, 10);
    return (Number.isFinite(v) && v >= 0) ? v : fallback;
  }

  el.setCooldown.addEventListener('change', function () {
    state.settings.cooldownSec = readNumberInput(el.setCooldown, DEFAULT_SETTINGS.cooldownSec);
    el.setCooldown.value = state.settings.cooldownSec;
    persistSettings();
  });
  el.setAggregation.addEventListener('change', function () {
    state.settings.aggregationSec = readNumberInput(el.setAggregation, DEFAULT_SETTINGS.aggregationSec);
    el.setAggregation.value = state.settings.aggregationSec;
    persistSettings();
  });
  el.setStrainSilent.addEventListener('change', function () { state.settings.strainSilent = el.setStrainSilent.checked; persistSettings(); });
  el.setSessionQuiet.addEventListener('change', function () { state.settings.sessionQuietUpdate = el.setSessionQuiet.checked; persistSettings(); });
  el.setQuietWindow.addEventListener('change', function () { state.settings.quietWindow = el.setQuietWindow.checked; persistSettings(); });
  el.setCadenceCollapse.addEventListener('change', function () { state.settings.cadenceCollapse = el.setCadenceCollapse.checked; persistSettings(); });
  el.setReset.addEventListener('click', function () {
    state.settings = Object.assign({}, DEFAULT_SETTINGS);
    persistSettings();
    renderSettingsInputs();
  });
  el.setToggle.addEventListener('click', function () {
    var hidden = el.setBody.hasAttribute('hidden');
    if (hidden) { el.setBody.removeAttribute('hidden'); el.setChevron.textContent = '▴'; }
    else { el.setBody.setAttribute('hidden', ''); el.setChevron.textContent = '▾'; }
  });

  // ── 收束頁設定（顯示偏好，持久）──
  function renderResultSettingsInputs() {
    el.resShowHistory.checked = state.resultSettings.showHistory;
    el.resShowRecap.checked = state.resultSettings.showRecap;
    el.resShowReflect.checked = state.resultSettings.showReflect;
  }
  function persistResultSettings() {
    localStorage.setItem(RESULT_SETTINGS_KEY, JSON.stringify(state.resultSettings));
  }
  el.resShowHistory.addEventListener('change', function () { state.resultSettings.showHistory = el.resShowHistory.checked; persistResultSettings(); });
  el.resShowRecap.addEventListener('change', function () { state.resultSettings.showRecap = el.resShowRecap.checked; persistResultSettings(); });
  el.resShowReflect.addEventListener('change', function () { state.resultSettings.showReflect = el.resShowReflect.checked; persistResultSettings(); });
  el.resToggle.addEventListener('click', function () {
    var hidden = el.resBody.hasAttribute('hidden');
    if (hidden) { el.resBody.removeAttribute('hidden'); el.resChevron.textContent = '▴'; }
    else { el.resBody.setAttribute('hidden', ''); el.resChevron.textContent = '▾'; }
  });

  // ── 偏移預警入口的副標 ──
  /**
   * 這一列自己講出「你累積了多少」。
   *
   * 🔴 數字來自共用的 `readiness-history.js`（唯一來源），這裡不自己數 ——
   *    不然就會變成「同一份資料，兩頁數字對不起來」的第四次（PLAYBOOK §6）。
   * 🔴 沒有累積就說「尚未累積」，**不給 0 也不留空**：空白會讓人以為壞了，
   *    0 會讓人以為它量過而結果是零。
   * ⚠️ 模組沒載到就說沒載到 —— 不編一個看起來正常的數字頂替。
   */
  function renderDriftEntry() {
    var history = window.TENKI_READINESS_HISTORY;
    if (!history) {
      el.driftStatus.textContent = '歷史模組沒載到';
      return;
    }
    var summary = history.summary().summary;
    el.driftStatus.textContent = summary.sampleCount === 0
      ? '尚未累積'
      : summary.sampleCount + ' 次掃描 · ' + summary.distinctDays + ' 天';
  }

  renderSettingsInputs();
  renderResultSettingsInputs();
  renderDriftEntry();
  renderState();
  refreshDiscipline();
  // 開頁就問「有沒有決策還在跑」—— 這一頁是 PWA 的 start_url，
  // 交易者下完單回來第一眼看到的就是它。
  renderDecisionBar();

  // 從 /v3/ 判定完回來 → 直接開收束頁。放在最後，確保所有 render* 與
  // openResult 需要的元素／狀態都已就緒。
  if ((window.location.hash || '').replace('#', '') === 'result') acceptReturnTicket();

  // 開頁回報一次那個整數（§4 L2 的前提）。沒有頻道就不送。
  // ⚠️ 放在 acceptReturnTicket 之後：那條路會寫一筆結果，先回報會送出一個
  //    馬上就過期的數字（它自己也會回報，但那一次會被同值去重擋掉）。
  window.TENKI_OUTCOME.reportOpenCount();
})();
