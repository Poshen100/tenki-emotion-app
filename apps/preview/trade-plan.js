/**
 * TENKI — 盤前計劃清單（他自己寫的那幾行，原文進、原文出）
 *
 * 語意正本：`domain/src/contracts/trade-plan.ts`（本檔是它的鏡射，改動要同步；
 * `scripts/preview-drift.mjs` 逐條比對）。體例比照 `scan-attempts.js`。
 *
 * 🔴 **只存在本機、不上傳。** 跟決策紀錄同一條承諾。
 * 🔴 **整條在 Free。** 計劃是北極星的原料，放進 Premium 等於免費使用者
 *    產生不了任何 Premium 要賣的東西（CLAUDE.md 2026-11-22）。
 * 🔴 TENKI 是**啞轉錄器**：照打、讀回、不排序、不評分、不加形容詞、
 *    不說哪個價位好。一旦評價價位它就變成 signal system。
 * 🔴 備註**原文照存照顯示**。改寫成白話等於這一刀的價值歸零 ——
 *    在誘惑那一刻讀回來的必須是**他自己的承諾**，不是我們的轉述。
 */
(function (global) {
  'use strict';

  var TRADE_PLAN_KEY = 'tenki.trade.plan.v1';
  /** 上限：他的計劃實測是 9 行（2026-12-13），留很大的餘裕但不讓它無限長。 */
  var TRADE_PLAN_MAX_LINES = 60;

  /**
   * 一行計劃是不是可用的。
   * @param {*} value
   * @returns {boolean}
   */
  function isTradePlanLine(value) {
    if (!value || typeof value !== 'object') return false;
    return (
      typeof value.id === 'string' && value.id !== '' &&
      typeof value.price === 'number' && isFinite(value.price) &&
      typeof value.note === 'string' && value.note.trim() !== ''
    );
  }

  /**
   * 一份空計劃。
   * @param {string} date
   * @returns {{date:string, header:?{note:string,cancelPrice:?number}, lines:Array}}
   */
  function emptyPlan(date) {
    return { date: date, header: null, lines: [] };
  }

  /**
   * 把讀進來的東西整理成一份合法的計劃。壞掉的列丟掉，不拋錯。
   * @param {*} raw
   * @returns {?{date:string, header:?{note:string,cancelPrice:?number}, lines:Array}}
   */
  function load(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var date = typeof raw.date === 'string' && raw.date !== '' ? raw.date : '';
    if (date === '') return null;
    var header = null;
    if (raw.header && typeof raw.header === 'object' &&
        typeof raw.header.note === 'string' && raw.header.note.trim() !== '') {
      // 🔴 cancelPrice 他沒寫就是 null，不從 lines 推一個看起來合理的出來。
      var cp = raw.header.cancelPrice;
      header = {
        note: raw.header.note,
        cancelPrice: typeof cp === 'number' && isFinite(cp) ? cp : null,
      };
    }
    var lines = Array.isArray(raw.lines) ? raw.lines.filter(isTradePlanLine) : [];
    if (lines.length > TRADE_PLAN_MAX_LINES) lines = lines.slice(0, TRADE_PLAN_MAX_LINES);
    return { date: date, header: header, lines: lines };
  }

  /**
   * 這個價位上他寫了哪幾行。
   *
   * 🔴 **精確相等，沒有容差、沒有「最接近的」。** 比不到回空陣列。
   * ⚠️ 特別不得拿 ES 的 5 點偏移當容差 —— 那個數字是為危險區上緣／
   *    非接受門檻量的，借來查表就是一個數字悄悄代表三件事。
   * 🔴 回的是**陣列**。一個價位可以有兩個做法（7015 同時是 Re-Test 與
   *    破底 FBD），只回第一個等於把另一個靜靜藏掉。
   *
   * @param {*} plan
   * @param {*} price
   * @returns {Array}
   */
  function matchPlanLines(plan, price) {
    if (!plan || !Array.isArray(plan.lines)) return [];
    if (typeof price !== 'number' || !isFinite(price)) return [];
    var out = [];
    for (var i = 0; i < plan.lines.length; i += 1) {
      var line = plan.lines[i];
      if (isTradePlanLine(line) && line.price === price) out.push(line);
    }
    return out;
  }

  /**
   * 快訊畫面該說什麼。
   *
   * 三種狀態，而第三種跟第二種**不是同一件事**：完全沒寫過計劃是沉默，
   * 寫了但這個價位不在上面是一個值得讀回的事實。併成一格會變成要嘛
   * 指控一個從沒寫過計劃的人，要嘛對一個有寫的人把缺席藏起來。
   *
   * 🔴 `off_plan` 是在講**他的清單**，不是在講市場、也不是在講他。
   *    文案必須中性：只說這個價位不在清單上，不說做了會錯。
   *
   * @param {*} plan
   * @param {*} price
   * @returns {{state:string, lines:Array}}
   */
  function planReadback(plan, price) {
    if (!plan) return { state: 'none', lines: [] };
    var lines = matchPlanLines(plan, price);
    if (lines.length > 0) return { state: 'matched', lines: lines };
    return { state: 'off_plan', lines: [] };
  }

  /**
   * 讀出本機存的計劃。沒有、或壞掉，都回 null。
   * @returns {?object}
   */
  function read() {
    try {
      return load(JSON.parse(global.localStorage.getItem(TRADE_PLAN_KEY)));
    } catch (e) {
      return null;
    }
  }

  /**
   * 覆寫本機的計劃。寫不進去回 false —— 不假裝成功。
   * @param {object} plan
   * @returns {boolean}
   */
  function save(plan) {
    var clean = load(plan);
    if (!clean) return false;
    try {
      global.localStorage.setItem(TRADE_PLAN_KEY, JSON.stringify(clean));
      return true;
    } catch (e) {
      if (global.console && global.console.warn) {
        global.console.warn('[tenki] 計劃寫不進去，這次沒有被保存:', e);
      }
      return false;
    }
  }

  /**
   * 產生一個新的行 id。只要在這份清單裡唯一就夠了。
   * @returns {string}
   */
  function newLineId() {
    return 'pl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /**
   * 把日期印成畫面上的短式（`2026-12-14` → `12/14`）。
   * 讀不出來就回原字串 —— 不編一個日期出來。
   * @param {string} date
   * @returns {string}
   */
  function shortDate(date) {
    if (typeof date !== 'string') return '';
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    return m ? Number(m[2]) + '/' + Number(m[3]) : date;
  }

  /**
   * 今天的本機日期鍵（`YYYY-MM-DD`）。新清單的預設值，他可以改。
   * @returns {string}
   */
  function todayKey() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  global.TENKI_TRADE_PLAN = {
    TRADE_PLAN_KEY: TRADE_PLAN_KEY,
    TRADE_PLAN_MAX_LINES: TRADE_PLAN_MAX_LINES,
    isTradePlanLine: isTradePlanLine,
    emptyPlan: emptyPlan,
    load: load,
    matchPlanLines: matchPlanLines,
    planReadback: planReadback,
    read: read,
    save: save,
    newLineId: newLineId,
    shortDate: shortDate,
    todayKey: todayKey,
  };
})(typeof window !== 'undefined' ? window : globalThis);
