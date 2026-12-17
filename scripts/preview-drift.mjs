/**
 * preview-drift.mjs — /drift/（Drift Alert）的守門。
 *
 * 這支守兩件**機器守得住、自律守不住**的事：
 *
 * 1. **鏡射不准漂移。** `apps/preview/drift.js` 是
 *    `packages/engine/src/intelligence/` 的手抄鏡射，而這個 repo 為
 *    「鏡射漂移」付過三次學費（PLAYBOOK §6：同一筆決策，一頁 100%、
 *    另一頁 0%）。前兩次同檔 grep 得到，第三次跨檔沒人會想到去對照。
 *    → 這裡**逐一比對兩邊的常數值**，以及 copy 層的每一句長文案。
 *    改了 TS 沒改 preview（或反過來）當場紅。
 *
 * 2. **誠實分支真的走得到。** 這一頁的賣點不是「+17」，是
 *    「證據不足時閉嘴」與「校準後沒有改變也照實說」。那兩條分支最容易
 *    在改版時被悄悄改掉（改成鼓勵、改成給個預設數字），所以直接對它們下斷言。
 *
 * 另外守一條方向紅線：drift 的**主畫面一個字都不准講方向**
 * （above/below/higher/lower）—— docs/DECISION-INTELLIGENCE.md §2。
 *
 * Run:  node scripts/preview-drift.mjs
 * Exit: 0 = 全綠，1 = 有失敗。
 */
import { getChromium } from './lib/playwright.mjs';
import { hasExplicitRoute, resolveRoute } from './lib/preview-routes.mjs';
import http from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const chromium = await getChromium();
const repoRoot = resolve(new URL('..', import.meta.url).pathname);

let pass = 0;
let fail = 0;

function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `\n    got:  ${JSON.stringify(got)}\n    want: ${JSON.stringify(want)}`}`);
}

function checkTruthy(name, value, detail = '') {
  value ? pass++ : fail++;
  console.log(`${value ? '✓' : '✗'} ${name}${value ? '' : `\n    ${detail}`}`);
}

// ═══════════════════════════════════════════════════
// 1. 鏡射常數比對
//
// ⚠️ 用 regex 讀 TS 是刻意的：這裡要比的是**字面常數**，而字面常數
//    regex 讀得準。需要解析後才知道真值的東西（var() 鏈、計算式）
//    才必須用瀏覽器問 —— 那是 preview-token-scale.mjs 的工作。
// ═══════════════════════════════════════════════════

const read = (rel) => readFileSync(join(repoRoot, rel), 'utf8');

const TS = {
  evidence: read('packages/engine/src/intelligence/evidence.ts'),
  drift: read('packages/engine/src/intelligence/drift.ts'),
  calibration: read('packages/engine/src/intelligence/calibration.ts'),
  twin: read('packages/engine/src/intelligence/twin.ts'),
  copy: read('packages/engine/src/intelligence/copy.ts'),
  routines: read('packages/engine/src/intelligence/routines.ts'),
};
const MIRROR = read('apps/preview/drift.js');

/** 第二組鏡射：讀數歷史（domain ↔ preview）。 */
const HISTORY_TS = read('domain/src/contracts/readiness-history.ts');
const HISTORY_MIRROR = read('apps/preview/readiness-history.js');
const SCAN = read('apps/preview/readiness-scan.js');
const PAGES_LOADING_SCAN = [
  'apps/preview/decision-alert.html',
  'apps/preview/v6/index.html',
  'apps/preview/drift-alert.html',
];

/**
 * 抓 `NAME = 123` 形式的數字常數（TS 可能有型別註記，數字可能有 _ 分隔）。
 * @param {string} src
 * @param {string} name
 * @returns {number|null}
 */
function scalarConst(src, name) {
  const m = src.match(new RegExp(`\\b${name}\\b[^=\\n]*=\\s*([0-9][0-9_.]*)`));
  return m ? Number(m[1].replace(/_/g, '')) : null;
}

/**
 * 抓 `NAME = { a: 1, b: 2 }` 裡的 key → number。
 * @param {string} src
 * @param {string} name
 * @returns {Record<string, number>|null}
 */
function objectConst(src, name) {
  const start = src.search(new RegExp(`\\b${name}\\b[^=\\n]*=\\s*\\{`));
  if (start === -1) return null;
  const open = src.indexOf('{', start);
  const close = src.indexOf('}', open);
  const body = src.slice(open + 1, close);
  const out = {};
  for (const [, key, value] of body.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([0-9][0-9_.]*)/g)) {
    out[key] = Number(value.replace(/_/g, ''));
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * 抓 `NAME = 'text'` 形式的字串常數。localStorage 的 key 是 persisted
 * contract —— 它漂移的後果是既有紀錄讀不到，比數字漂移更難發現。
 * @param {string} src
 * @param {string} name
 * @returns {string|null}
 */
function stringConst(src, name) {
  const m = src.match(new RegExp(`\\b${name}\\b[^=\\n]*=\\s*'([^']+)'`));
  return m ? m[1] : null;
}

const SCALARS = [
  ['MS_PER_DAY', TS.evidence],
  ['REFERENCE_WINDOW_DAYS', TS.drift],
  ['MIN_MEANINGFUL_STD', TS.drift],
  ['AT_REFERENCE_POINTS', TS.drift],
  ['MIN_MEANINGFUL_SHIFT', TS.calibration],
  ['SHIFT_STD_FRACTION', TS.calibration],
  ['TWIN_MATCH_THRESHOLD', TS.twin],
];

const OBJECTS = [
  ['DRIFT_EVIDENCE_REQUIREMENT', TS.drift],
  ['DRIFT_Z_THRESHOLDS', TS.drift],
  ['DRIFT_ABSOLUTE_THRESHOLDS', TS.drift],
  ['CALIBRATION_EVIDENCE_REQUIREMENT', TS.calibration],
  ['TWIN_EVIDENCE_REQUIREMENT', TS.twin],
  ['TWIN_FEATURE_WEIGHTS', TS.twin],
  ['ROUTINE_EVIDENCE_REQUIREMENT', TS.routines],
];

console.log('── 鏡射常數 ──');
for (const [name, src] of SCALARS) {
  const fromTs = scalarConst(src, name);
  const fromMirror = scalarConst(MIRROR, name);
  checkTruthy(
    `${name} 兩邊都讀得到`,
    fromTs !== null && fromMirror !== null,
    `ts=${fromTs} mirror=${fromMirror}（抓不到通常表示常數改名或改寫法，harness 要跟著改）`
  );
  check(`${name} 值一致`, fromMirror, fromTs);
}
for (const [name, src] of OBJECTS) {
  const fromTs = objectConst(src, name);
  const fromMirror = objectConst(MIRROR, name);
  checkTruthy(
    `${name} 兩邊都讀得到`,
    fromTs !== null && fromMirror !== null,
    `ts=${JSON.stringify(fromTs)} mirror=${JSON.stringify(fromMirror)}`
  );
  check(`${name} 值一致`, fromMirror, fromTs);
}

// 例行清單是**有順序的**陣列（順序就是畫面順序，不是排名）—— 逐項比。
const routineList = (src) => {
  const m = src.match(/PRE_DECISION_ROUTINES\b[^=\n]*=\s*\[([^\]]*)\]/);
  return m ? [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]) : null;
};
check('PRE_DECISION_ROUTINES 兩邊一致（含順序）', routineList(MIRROR), routineList(TS.routines));
checkTruthy('PRE_DECISION_ROUTINES 讀得到', (routineList(TS.routines) || []).length === 5);

// ── copy 層：TS 的每一句長文案都要在鏡射裡逐字出現 ──
//
// ⚠️ **這條只涵蓋單引號字面**。copy.ts 有幾句活在 template literal 裡
//    （`${resemblance} ${outcome} This is not a forecast…`），這裡抓不到 ——
//    反向驗證時把 no_clear_shift 那句改成「Almost there — try again」，
//    這條**沒有紅**，是下面的瀏覽器斷言抓到的。所以兩層都要留：
//    字面比對守「一模一樣」，瀏覽器斷言守「意思沒被改掉」。
console.log('\n── 鏡射文案 ──');
const tsSentences = [...TS.copy.matchAll(/'([^'\\\n]{20,})'/g)].map((m) => m[1]);
checkTruthy(`copy.ts 抓得到長文案（抓到 ${tsSentences.length} 句）`, tsSentences.length >= 10);
const missing = tsSentences.filter((s) => !MIRROR.includes(s));
check('每一句都出現在 drift.js', missing, []);

// ── 那條「不准講 prediction」的紅線 ──
checkTruthy('兩邊都用 forecast 當否認句', TS.copy.includes('not a forecast') && MIRROR.includes('not a forecast'));
checkTruthy(
  '兩邊的文案都沒有 "not a prediction"',
  !TS.copy.includes("not a prediction —") && !MIRROR.includes('not a prediction'),
  'PROHIBITED_VOCABULARY 用 substring 比對 predict，誠實的否認會被當成被禁的宣稱一起擋掉'
);

// ═══════════════════════════════════════════════════
// 1b. 讀數歷史的鏡射與接線
//
// 這一組守的是「讀數真的在累積」。它壞掉的樣子特別安靜：
// 頁面照跑、掃描照給讀數，只有歷史一直是空的 —— 而依賴歷史的三個支柱
// 要好幾天之後才會有人發現它們永遠說「證據不足」。
// ═══════════════════════════════════════════════════
// 第三組鏡射：日界節奏（規格 §9b）
//
// `domain/src/policies/day-cadence.ts` + `contracts/trade-result.ts`
//   ↔ `apps/preview/decision-outcome.js`
//
// 🔴 這一組的漂移後果特別安靜：節奏規則不會報錯，它只會**少算一筆**
//    （例如 `pending` 在一邊算一筆、另一邊不算），於是當日額度永遠用不完、
//    面板照樣彈，而兩頁各自看起來都正常。
// ⚠️ 常數比字面，**語意比行為** —— `countsAsTrade` 兩邊是不同語言，
//    比不了原始碼，所以下面在瀏覽器裡實跑同一組情境。
// ═══════════════════════════════════════════════════
console.log('\n── 日界節奏：鏡射常數 ──');

const CADENCE_TS = read('domain/src/policies/day-cadence.ts');
const TRADE_TS = read('domain/src/contracts/trade-result.ts');
const CADENCE_MIRROR = read('apps/preview/decision-outcome.js');

check('DAILY_TRADE_BUDGET 一致',
  scalarConst(CADENCE_MIRROR, 'DAILY_TRADE_BUDGET'),
  scalarConst(CADENCE_TS, 'DAILY_TRADE_BUDGET'));
check('TRADING_DAY_TZ 一致（UTC 日界會把傍晚的交易歸到隔天）',
  stringConst(CADENCE_MIRROR, 'TRADING_DAY_TZ'),
  stringConst(CADENCE_TS, 'TRADING_DAY_TZ'));

/** 抓 `NAME = [ 'a', 'b' ]` 的字串陣列（TS 可能帶 `as const`）。 */
function stringArrayConst(src, name) {
  const start = src.search(new RegExp(`\\b${name}\\b[^=\\n]*=\\s*\\[`));
  if (start === -1) return null;
  const open = src.indexOf('[', start);
  const close = src.indexOf(']', open);
  return [...src.slice(open + 1, close).matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

check('DAY_CADENCE_STATES 七個狀態一致（含順序）',
  stringArrayConst(CADENCE_MIRROR, 'DAY_CADENCE_STATES'),
  stringArrayConst(CADENCE_TS, 'DAY_CADENCE_STATES'));

// 🔴 `pending` 是在這兩邊都存在才有意義的值 —— 少一邊就是上面說的「安靜少算」。
checkTruthy('domain 的結果枚舉含 pending',
  (stringArrayConst(TRADE_TS, 'DOMAIN_TRADE_RESULTS') || []).includes('pending'));

// 七句事實行逐字比對。TS 在 switch 裡、鏡射在 if 鏈裡，所以比的是「出現了哪些
// 『今天…』字串」，而不是程式結構。⚠️ 排序後比 —— 兩邊的分支順序本來就不同。
//
// ⚠️ 標籤裡那個數字會隨狀態數變 —— 2026-12-12 加 profit protection mode 的兩格
//    時，上面那條與這一條都還寫著「五」。斷言的文字會把當下的產品狀態寫死
//    （`preview-decision-chain.mjs` 的「階段 B 不閘門」是同一個教訓）。
const cadenceCopy = (src) => [...src.matchAll(/'(今天[^']*)'/g)].map((m) => m[1]).sort();
check('七句事實行逐字一致',
  cadenceCopy(CADENCE_MIRROR), cadenceCopy(CADENCE_TS));
// 🔴 死斷言防護：上面那條在兩邊**都空**的時候也會過（正則沒抓到東西 = 兩個空陣列）。
checkTruthy(`事實行真的抓到了（實際 ${cadenceCopy(CADENCE_TS).length} 句）`,
  cadenceCopy(CADENCE_TS).length === 7);

// ═══════════════════════════════════════════════════
// 第四組鏡射：Runner 帳本（方法論 §4 的「進場之後那一半」）
//
// `domain/src/contracts/runner-ledger.ts` ↔ `apps/preview/decision-outcome.js`
//
// 🔴 這一組漂移的後果：少一個值 → 那顆晶片點了寫進去一個 domain 不認得的
//    字串（而 `readRunnerLedger` 會把它丟掉），於是**畫面上看起來記住了、
//    讀端卻當它不存在**。多一個值 → 反過來：契約認得但畫面上答不出來。
//    兩種都不報錯。
// ⚠️ 順序也比 —— 這兩組值是枚舉，順序就是晶片在畫面上的順序。
// ═══════════════════════════════════════════════════
console.log('\n── Runner 帳本：鏡射常數 ──');

const RUNNER_TS = read('domain/src/contracts/runner-ledger.ts');
const RUNNER_MIRROR = read('apps/preview/decision-outcome.js');

for (const name of ['FIRST_LEVEL_LOCKS', 'SECOND_LEVEL_LOCKS', 'RUNNER_OUTCOMES']) {
  const ts = stringArrayConst(RUNNER_TS, name);
  checkTruthy(`${name} 在 domain 讀得到（讀不到的話下一條會拿兩個 null 互相比而全綠）`,
    Array.isArray(ts) && ts.length > 0, `ts=${JSON.stringify(ts)}`);
  check(`${name} 值與順序一致`, stringArrayConst(RUNNER_MIRROR, name), ts);
}

/** 抓 `NAME = [ { value: 'a', … }, … ]` 裡的 value 清單（照出現順序）。 */
function chipValues(src, name) {
  const start = src.search(new RegExp(`\\b${name}\\b[^=\\n]*=\\s*\\[`));
  if (start === -1) return null;
  const open = src.indexOf('[', start);
  let depth = 0;
  let close = -1;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '[') depth += 1;
    else if (src[i] === ']') { depth -= 1; if (depth === 0) { close = i; break; } }
  }
  if (close === -1) return null;
  return [...src.slice(open, close).matchAll(/value:\s*'([^']+)'/g)].map((m) => m[1]);
}

// 🔴 成對的那一半：常數一致**不代表畫面上答得出每一個值**。晶片清單漏一顆，
//    那個值就永遠沒有人能選 —— 契約照樣認得它，測試照樣綠。
for (const [chips, values] of [
  ['FIRST_LEVEL_CHIPS', 'FIRST_LEVEL_LOCKS'],
  ['SECOND_LEVEL_CHIPS', 'SECOND_LEVEL_LOCKS'],
  ['RUNNER_OUTCOME_CHIPS', 'RUNNER_OUTCOMES'],
]) {
  const expect = stringArrayConst(RUNNER_TS, values);
  // ⚠️ 顆數從 domain 那一側算出來，不寫死：加一個值的那天，寫死的
  //    「四顆」會變成一句謊，而它就印在**檢查覆蓋**的那條訊息上。
  check(`🔴 ${chips} 剛好 ${expect ? expect.length : '?'} 顆、覆蓋 ${values}（不多不少、同順序）`,
    chipValues(RUNNER_MIRROR, chips), expect);
}

// 🔴 兩級的值是**兩份字面量**（契約檔說明了為什麼不能 alias）。domain 那一側
//    有單元測試釘住，這裡釘鏡射那一側 —— 兩份都漂了才會全綠的情況不存在。
check('🔴 鏡射裡第二級的值跟第一級逐字相同',
  stringArrayConst(RUNNER_MIRROR, 'SECOND_LEVEL_LOCKS'),
  stringArrayConst(RUNNER_MIRROR, 'FIRST_LEVEL_LOCKS'));

// 🔴 成對的第三半：`RUNNER_LEDGER_FIELDS` 是寫入與清除走的那份清單。
//    欄位少一個，那一欄就永遠寫不進去（`runnerLedgerPatch` 直接回 null），
//    而晶片照樣畫得出來、照樣點得下去 —— 畫面上完全正常。
check('🔴 RUNNER_LEDGER_FIELDS 剛好涵蓋那三欄（不多不少、同順序）',
  stringArrayConst(RUNNER_MIRROR, 'RUNNER_LEDGER_FIELDS'),
  ['firstLevelLock', 'secondLevelLock', 'runnerOutcome']);

// 🔴 第二級的字不得跟第一級共用（兩列會讀起來像同一題問了兩次）。
checkTruthy('🔴 第二級的晶片文案跟第一級不重疊',
  (() => {
    const grab = (name) => [...(RUNNER_MIRROR.slice(RUNNER_MIRROR.indexOf(`var ${name}`))
      .split(']')[0].matchAll(/label: '([^']+)'/g))].map((m) => m[1]);
    const a1 = grab('FIRST_LEVEL_CHIPS');
    const b1 = grab('SECOND_LEVEL_CHIPS');
    // 「沒鎖」兩列共用是刻意的（同一個動作的同一句事實）；另外兩顆不得重複。
    return a1.length === 3 && b1.length === 3
      && a1.filter((x) => b1.includes(x)).length === 1;
  })());

// 🔴 合規邊界也是機械性的：這兩欄不得被聚合成任何數字。
//    「對齊率」那一格退場過一次（方法論 §10 第 7 項），不得從鏡射這一側回來。
checkTruthy('🔴 鏡射裡沒有長出任何「率／分數／連續天數」的聚合',
  !/alignmentRate|runnerRate|runnerScore|alignmentScore|runnerStreak/.test(RUNNER_MIRROR));

// ═══════════════════════════════════════════════════
// 刀 1（前閘）：到達時的那一波是什麼形狀
//
// 🔴 這一組漂移的後果跟 runner 帳本那一組同形：少一個值 → 那顆晶片點了寫進去
//    一個 domain 不認得的字串（`readFlushShape` 會丟掉），於是**畫面上看起來
//    記住了、讀端卻當它不存在**。多一個值 → 反過來。兩種都不報錯。
// ⚠️ 順序也比 —— 那是枚舉，順序就是晶片在畫面上的順序。
// ═══════════════════════════════════════════════════
console.log('\n── 刀 1：到達時的那一波（鏡射常數）──');

const FLUSH_TS = read('domain/src/contracts/flush-shape.ts');
const FLUSH_MIRROR = read('apps/preview/decision-outcome.js');

{
  const ts = stringArrayConst(FLUSH_TS, 'FLUSH_SHAPES');
  checkTruthy('FLUSH_SHAPES 在 domain 讀得到（讀不到的話下一條會拿兩個 null 互相比而全綠）',
    Array.isArray(ts) && ts.length > 0, `ts=${JSON.stringify(ts)}`);
  check('FLUSH_SHAPES 值與順序一致', stringArrayConst(FLUSH_MIRROR, 'FLUSH_SHAPES'), ts);
  // 🔴 成對的那一半：常數一致**不代表畫面上答得出每一個值**。
  check('🔴 兩顆晶片剛好覆蓋 FLUSH_SHAPES（不多不少、同順序）',
    chipValues(FLUSH_MIRROR, 'FLUSH_SHAPE_CHIPS'), ts);
}

// 🔴 合規邊界同樣是機械性的：這一欄不得被聚合成任何數字，也不得長出 setup 評級。
//    「A+／高品質／建議」是規劃 §2 明文點名的三個詞。
checkTruthy('🔴 鏡射裡沒有長出任何 flush 的聚合或評級',
  !/flushRate|flushScore|flushStreak|flushGrade|setupQuality|setupGrade/.test(FLUSH_MIRROR));

// 🔴 問句只有**一份**。在畫面那一側再寫一份（抵達面板、詳情頁各一句）就會漂開，
//    而兩句話長得差不多的時候沒有人看得出它們是兩個來源。
// ⚠️ 比對之前先把註解剝掉：**註解引用那句話是文件，不是第二個來源**
//    （抵達面板的 HTML 註解就逐字引了它）。要擋的是會**渲染出來**的複本。
//    第一版沒剝，於是它紅在一段註解上 —— 那會教下一個人去刪文件來讓守門變綠。
{
  const q = stringConst(FLUSH_MIRROR, 'FLUSH_SHAPE_QUESTION');
  checkTruthy(`前提：問句抓得到（${q}）`, typeof q === 'string' && q.length > 5);
  const stripComments = (src) => src
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '');
  const copies = ['apps/preview/decision-alert.html', 'apps/preview/decision-alert.js',
    'apps/preview/v6/index.html']
    .filter((f) => stripComments(read(f)).includes(q));
  check('🔴 問句沒有被複製到畫面那一側（唯一來源是鏡射模組）', copies, []);
}

// ═══════════════════════════════════════════════════
// 刀 1b：略過也記一筆 —— 軸外那一格
//
// 🔴 這一組的後果比常數漂移更安靜：`NON_DECISION_TAGS` 少一個值，略過就會
//    悄悄被算成一次決策（進分母、進減法、被標成「離開時沒有判定」）。
//    畫面上**沒有任何東西會變紅** —— 只有數字會變大一點。
// ═══════════════════════════════════════════════════
console.log('\n── 刀 1b：略過（軸外那一格）──');

const DISMISS_TS = read('domain/src/contracts/alert-dismissal.ts');
const DISMISS_MIRROR = read('apps/preview/decision-outcome.js');

// ⚠️ 這兩邊的 denylist 寫的是**具名常數**（`[DISMISSED_AT_ARRIVAL]`），不是字面字串，
//    所以 `stringArrayConst` 會回空陣列 —— 而空陣列跟空陣列比是**綠的**。
//    第一版就是這樣過的；靠上面那條「讀得到」的前提才看見。要比值就得把名字解開。
function resolvedTagArray(src, name) {
  const m = src.match(new RegExp(`\\b${name}\\b[^=\\n]*=\\s*\\[`));
  if (!m) return null;
  // ⚠️ 不能從名字往後找第一個 `[` —— TS 那一側的型別標註 `: readonly string[]`
  //    裡就有一對，於是它會切到一段空字串而安靜回 `[]`。從 `=` 之後才算。
  const open = src.indexOf('[', m.index + m[0].lastIndexOf('='));
  const close = src.indexOf(']', open);
  return src.slice(open + 1, close).split(',')
    .map((t) => t.trim()).filter(Boolean)
    .map((t) => {
      const lit = t.match(/^'([^']+)'$/);
      return lit ? lit[1] : stringConst(src, t);
    });
}

{
  const ts = resolvedTagArray(DISMISS_TS, 'NON_DECISION_TAGS');
  checkTruthy('NON_DECISION_TAGS 在 domain 讀得到並解得開（讀不到的話下一條會拿兩個空陣列互相比而全綠）',
    Array.isArray(ts) && ts.length > 0 && ts.every((v) => typeof v === 'string'),
    `ts=${JSON.stringify(ts)}`);
  check('NON_DECISION_TAGS 值與順序一致', resolvedTagArray(DISMISS_MIRROR, 'NON_DECISION_TAGS'), ts);
  const tag = stringConst(DISMISS_TS, 'DISMISSED_AT_ARRIVAL');
  checkTruthy(`前提：tag 字串抓得到（${tag}）`, typeof tag === 'string' && tag.length > 5);
  check('DISMISSED_AT_ARRIVAL 字串一致', stringConst(DISMISS_MIRROR, 'DISMISSED_AT_ARRIVAL'), tag);
  // 🔴 成對的那一半：常數一致**不代表畫面認得它**。認不得就會掉進
  //    `outcomeView` 的 null → v6 印「已記錄」的灰徽章，看起來像壞掉。
  checkTruthy('🔴 OUTCOME_VIEW 有這個 tag 的一格（否則畫面上長成「已記錄」）',
    new RegExp(`\\n\\s*${tag}:\\s*\\{`).test(DISMISS_MIRROR));
  // 🔴 軸外只能是中性灰。給它 Clear／Strain 任何一個，就是在宣稱一件沒發生的事。
  const axisLine = (DISMISS_MIRROR.match(new RegExp(`\\n\\s*${tag}:\\s*\\{[^}]*\\}`)) || [''])[0];
  checkTruthy('🔴 軸外那一格吃 FILL_OFF_AXIS，不吃 Clear／Strain',
    axisLine.includes('FILL_OFF_AXIS') && !/FILL_ALIGNED|FILL_OFF[^_]/.test(axisLine), axisLine.trim());
  // 🔴 顏色一個人撐不住 —— 灰也是「認不得的 tag」的 fallback，所以形狀也要不同。
  checkTruthy('🔴 軸外那一格是空心（形狀也要分，不只顏色）',
    /hollow:\s*true/.test(axisLine), axisLine.trim());
  // ⚠️ 成對的那一半：只有它是 true。別的格子跟著空心就等於沒有區分。
  check('🔴 只有軸外那一格空心', (DISMISS_MIRROR.match(/hollow:\s*true/g) || []).length, 1);
}

// 🔴 它不得長出任何「略過率」。那會把「今天沒有我的場」做成一個要去改善的數字 ——
//    而這整條規劃的前提正是：略過不是不紀律。
checkTruthy('🔴 鏡射裡沒有長出任何略過的比率或連續紀錄',
  !/dismissalRate|dismissRate|dismissedRate|skipRate|dismissStreak/.test(DISMISS_MIRROR));

// ═══════════════════════════════════════════════════
// 刀 1：盤前計劃綁定 —— 他自己的那幾行
//
// 🔴 這一組守的是**一條會安靜說謊的規則**：比對一旦長出容差，7047 的快訊就會
//    讀回 7042 那一行的原文 —— 畫面上看起來完全正常，而他讀到的是另一個價位的
//    承諾。沒有任何東西會變紅。
// ═══════════════════════════════════════════════════
console.log('\n── 刀 1：盤前計劃（原文進、原文出）──');

const PLAN_TS = read('domain/src/contracts/trade-plan.ts');
const PLAN_MIRROR = read('apps/preview/trade-plan.js');

for (const state of ['none', 'matched', 'off_plan']) {
  checkTruthy(`狀態 '${state}' 兩邊都在`,
    PLAN_TS.includes(`'${state}'`) && PLAN_MIRROR.includes(`'${state}'`));
}

// 前提：下一條才有意義 —— 抓不到這個 token 的話「沒有容差」會對兩份空字串成立。
checkTruthy('前提：兩邊的比對都寫成 `line.price === price`',
  PLAN_TS.includes('line.price === price') && PLAN_MIRROR.includes('line.price === price'));

// 🔴 容差的兩種長法：對 price 做加減，或對差值取絕對值。兩邊都不准有。
const TOLERANCE = /Math\.abs\s*\(\s*line\.price|line\.price\s*[-+]\s*\d|price\s*[-+]\s*\d+\s*(<=|>=|<|>)/;
check('🔴 兩邊都沒有容差比對（容差 = 讀回另一個價位的承諾）',
  [TOLERANCE.test(PLAN_TS), TOLERANCE.test(PLAN_MIRROR)], [false, false]);

// 🔴 更明確的一條：不得把 NAP 的 5 點偏移借來當查表門檻。
//
// ⚠️ 第一版直接對整份原始碼下 regex，當場誤報 —— 兩個檔的 JSDoc 裡都**寫著**
//    「不得拿 NON_ACCEPTANCE_OFFSET_POINTS 當容差」這句警告。斷言的形狀跟證據的
//    形狀沒對齊：它要抓的是「程式用了它」，量到的卻是「文字出現過它」。
//    所以先把註解拿掉再測 —— 而那條警告留在註解裡才是對的，不該為了讓斷言過而刪掉。
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
{
  const tsCode = stripComments(PLAN_TS);
  const mirrorCode = stripComments(PLAN_MIRROR);
  // 前提：拿掉註解之後還剩下程式。整份被清空的話下一條會對兩份空字串成立。
  checkTruthy('前提：去註解後兩邊都還有程式',
    tsCode.includes('line.price === price') && mirrorCode.includes('line.price === price'));
  const OFFSET = /NON_ACCEPTANCE_OFFSET|nonAcceptanceThreshold/;
  check('🔴 查表沒有引用非接受偏移（同一個數字不得代表三件事）',
    [OFFSET.test(tsCode), OFFSET.test(mirrorCode)], [false, false]);
  // 成對的一半：那條警告必須**留在註解裡**。把它刪掉，上面這條就變成沒有來由的規則。
  checkTruthy('🔴 兩邊的註解都還寫著「不得拿那個偏移當容差」',
    /NON_ACCEPTANCE_OFFSET|非接受門檻|偏移/.test(PLAN_TS) &&
    /NON_ACCEPTANCE_OFFSET|非接受門檻|偏移/.test(PLAN_MIRROR));
}

// 🔴 它不得長出任何「計劃遵守率」—— 提案 §4.2 明文退役過一次（§10 第 7 項的「對齊率 100%」）。
checkTruthy('🔴 兩邊都沒有長出計劃遵守率／連續天數',
  !/planRate|adherenceRate|complianceRate|onPlanRate|planStreak/.test(PLAN_TS) &&
  !/planRate|adherenceRate|complianceRate|onPlanRate|planStreak/.test(PLAN_MIRROR));

// ═══════════════════════════════════════════════════

console.log('\n── 讀數歷史：鏡射 ──');
for (const name of ['READINESS_HISTORY_SCHEMA', 'READINESS_HISTORY_MAX']) {
  check(`${name} 值一致`, scalarConst(HISTORY_MIRROR, name), scalarConst(HISTORY_TS, name));
}
const keyFromTs = stringConst(HISTORY_TS, 'READINESS_HISTORY_KEY');
checkTruthy('READINESS_HISTORY_KEY 讀得到', keyFromTs !== null, `ts=${keyFromTs}`);
check('READINESS_HISTORY_KEY 值一致', stringConst(HISTORY_MIRROR, 'READINESS_HISTORY_KEY'), keyFromTs);
checkTruthy(
  '歷史沒有挪用「當下讀數」那把 key',
  keyFromTs !== 'tenki.readiness.reading.v1',
  '挪用 persisted key ＝ 讓既有紀錄靜默壞掉'
);

console.log('\n── /drift/ 的入口 ──');
// 🔴 一個點不到的功能等於沒上線 —— 而「點得到」要看**使用者實際落在哪一頁**。
//
//    2026-09-16 的教訓：我從 manifest 的 `start_url: /decision-alert/` 推論
//    founder 的 PWA 落在 decision-alert，入口就只放了那裡。他們的截圖打臉 ——
//    桌面那顆「TENKI CORE」是 `/v3/` 的書籤（`/v3/` 有
//    `apple-mobile-web-app-capable`、**沒有** manifest），於是那顆 icon 點進去
//    的頁面上一個入口都沒有，他們問「這樣有接在一起嗎？」。
//    ⚠️ 設定檔說的是「應該落在哪」，不是「他們實際上落在哪」。兩頁都要有入口。
const ALERT_HTML = read('apps/preview/decision-alert.html');
const ALERT_HTML_JS = read('apps/preview/decision-alert.js');
const V6_HTML = read('apps/preview/v6/index.html');
for (const [label, html] of [['decision-alert（manifest start_url）', ALERT_HTML], ['v6/index（/v3/，桌面 icon 實際落地頁）', V6_HTML]]) {
  checkTruthy(
    `${label} 有一條連到 /drift/ 的連結`,
    /<a[^>]+href="\/drift\/"/.test(html),
    '沒有入口 = /drift/ 只能手打網址'
  );
  checkTruthy(
    `${label} 的入口用絕對路徑（同網域才留得在 PWA 裡）`,
    !/<a[^>]+href="(\.\.|\.)\/?drift/.test(html),
    '相對路徑會在不同深度的頁面上指到別的地方'
  );
}
// 🔴 副標必須是**算出來的**，不是 HTML 裡寫死的字。寫死的話它會在歷史清空後
//    繼續宣稱「6 次掃描」—— 顏色會宣稱事實，數字更會。
checkTruthy(
  '/v3/ 的入口副標由 JS 依歷史算出',
  /labDriftSub/.test(V6_HTML) && /function renderDriftRow/.test(V6_HTML),
  '沒有 renderDriftRow = 副標是靜態字串'
);
checkTruthy(
  '/v3/ 的入口副標在 HTML 裡是空的',
  /<div class="sub" id="labDriftSub"><\/div>/.test(V6_HTML),
  'HTML 給了預設字 → JS 沒跑也看不出來（PLAYBOOK §6 的假綠燈）'
);

console.log('\n── 本地路由＝正式路由 ──');
// 🔴 這一組守的是 harness 自己。本地伺服器每漏抄一條 vercel rewrite，
//    後果都不是 404，是**靜默指到另一個存在的檔案**：
//    `/drift/` 曾被解成目錄 `apps/preview/` → `index.html` → 回 200、
//    截到完整的一頁，只是那是別頁。所以路由表改成讀 vercel.json，
//    這裡再確認每一條宣告過的路由本地都落在真的檔案上。
for (const publicPath of ['/drift/', '/decision-alert/', '/v3/', '/preview/', '/story/']) {
  const route = resolveRoute(publicPath);
  const resolved = 'redirect' in route ? route.redirect : route.path;
  checkTruthy(`${publicPath} 有專屬規則（沒有掉到 catch-all）`, hasExplicitRoute(publicPath));
  checkTruthy(
    `${publicPath} → ${resolved} 這個檔案真的在`,
    'redirect' in route || existsSync(join(repoRoot, route.path)),
    '解出來的檔案不存在 = 正式站也是 404'
  );
}
checkTruthy(
  '/drift/ 解到 drift-alert.html，不是某個目錄的 index.html',
  resolveRoute('/drift/').path === '/apps/preview/drift-alert.html',
  '解到目錄就會靜默 fallback 到 index.html —— 一張看起來很正常的錯誤截圖'
);

console.log('\n── 讀數歷史：接線 ──');
checkTruthy(
  'saveReading 有把讀數送進歷史',
  /function saveReading[\s\S]{0,400}recordInHistory\(reading\)/.test(SCAN),
  '掃描存了「當下讀數」卻沒有 append，歷史就永遠是空的'
);
checkTruthy(
  'readiness-scan.js 沒有自己寫第二份歷史',
  !SCAN.includes(keyFromTs),
  `readiness-scan.js 直接碰 ${keyFromTs} ＝ 又生出第二個來源（PLAYBOOK §6）`
);
// 🔴 「當下讀數」只能有一個寫入者，因為**那個寫入者同時負責 append 進歷史**。
//    任何第二條寫入路徑寫進去的讀數都會繞過歷史 —— 那正是這個 PR 在修的
//    bug 的形狀。decision-alert.js 原本就有一個沒人呼叫的 saveReading（已刪），
//    留著遲早會有人接上去。
const READING_KEY = 'tenki.readiness.reading.v1';
checkTruthy(
  '只有 readiness-scan.js 會寫「當下讀數」',
  !ALERT_HTML_JS.includes('setItem(' + JSON.stringify(READING_KEY)) &&
    !/setItem\(\s*READING_STORE_KEY/.test(ALERT_HTML_JS),
  'decision-alert.js 也在寫當下讀數 → 那條路徑的讀數不會進歷史'
);
for (const page of PAGES_LOADING_SCAN) {
  const html = read(page);
  // 🔴 只認 <script> 標籤，不認**提到**檔名的地方。第一版用 indexOf(檔名)，
  //    兩個頁面都紅 —— 因為 decision-alert.html:809 與 v6/index.html:5269
  //    的**註解**裡就寫著 readiness-scan.js，比真正的標籤還早出現。
  //    那不是順序錯了，是斷言在量別的東西。
  const historyAt = html.search(/<script[^>]+readiness-history\.js/);
  const scanAt = html.search(/<script[^>]+readiness-scan\.js/);
  checkTruthy(`${page} 載入了 readiness-history.js`, historyAt !== -1);
  // drift-alert.html 不載 readiness-scan.js（它沒有掃描），只要有 history 就好。
  if (scanAt !== -1) {
    checkTruthy(
      `${page} 的 history 排在 scan 之前`,
      historyAt !== -1 && historyAt < scanAt,
      `history@${historyAt} scan@${scanAt} —— saveReading 會呼叫它，順序反了就記不到`
    );
    // 守門指標的原料（2026-11-22）：同一個形狀 —— 沒載到或排在後面，成敗就靜靜地沒被記。
    const attemptsAt = html.search(/<script[^>]+scan-attempts\.js/);
    checkTruthy(
      `${page} 的 scan-attempts 排在 scan 之前`,
      attemptsAt !== -1 && attemptsAt < scanAt,
      `attempts@${attemptsAt} scan@${scanAt} —— 首測與有效讀數會少記`
    );
  }
}

// ═══════════════════════════════════════════════════
// 2. 瀏覽器實走
// ═══════════════════════════════════════════════════

const MIME = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

// 🔴 頁面用的是**正式路由**（`/preview/readiness-scan.js`），不是 repo 路徑。
//    不做改寫，decision-alert.html 的 script 全部 404 —— 而頁面照樣渲染，
//    只是 JS 沒跑。第一版就是這樣：「沒有累積時說尚未累積」**綠著**，
//    因為它量到的是 HTML 裡的預設字，不是 JS 算出來的結果。
//
// 🔴 改寫表整組讀 `vercel.json`，不再手抄 —— 手抄版在 2026-09-30 又出事一次：
//    `/drift/` 被解成目錄 `apps/preview/`，而那底下**真的有 index.html**，
//    於是回 200、截到的是另一頁。細節見 `lib/preview-routes.mjs`。
const server = http.createServer((req, res) => {
  const route = resolveRoute(decodeURIComponent(req.url.split('?')[0]));
  if ('redirect' in route) {
    res.writeHead(307, { location: route.redirect }).end();
    return;
  }
  let file = join(repoRoot, route.path);
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!file.startsWith(repoRoot) || !existsSync(file)) {
    res.writeHead(404).end('nf');
    return;
  }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'text/plain' });
  createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });

const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
// 同源 4xx ＝ 本地路由沒解出某條正式路由。頁面會照樣渲染，下面所有斷言
// 就會改成在量 HTML 的預設字 —— 這條是那種假綠燈的偵測器。
const missed = [];
page.on('response', (r) => {
  if (r.status() >= 400 && r.url().startsWith(base)) missed.push(`${r.status()} ${new URL(r.url()).pathname}`);
});

await page.goto(`${base}/drift/`, { waitUntil: 'networkidle' });

console.log('\n── 🔴 真的在上面、假的在線下面 ──');
// founder 2026-09-16 從 app 點進來，第一眼看到的是合成情境算出的
// 「+17 away from your baseline」，於是問「這樣有接在一起嗎？」——
// 那個 +17 跟他們自己的掃描一點關係都沒有。第一眼是誰的資料，這頁就
// 在講誰。順序是這件事唯一的載體，所以用斷言釘住。
const domOrder = await page.evaluate(() =>
  [...document.querySelector('.app').children].map((el) => el.id || el.tagName.toLowerCase())
);
const headerAt = domOrder.indexOf('header');
const realAt = domOrder.indexOf('real-card');
const dividerAt = domOrder.findIndex((n) => n.includes('div'));
const firstSyntheticAt = domOrder.indexOf('scenario-row');
checkTruthy('真資料卡是 header 之後的第一張', realAt === headerAt + 1, domOrder.join(' → '));
checkTruthy(
  '分界線夾在真資料與合成之間',
  realAt < dividerAt && dividerAt < firstSyntheticAt,
  `real@${realAt} divider@${dividerAt} synthetic@${firstSyntheticAt}`
);
check(
  '分界線明講以下不是你的讀數',
  // ⚠️ 用 textContent 不用 innerText：這條線是 text-transform: uppercase，
  //    innerText 拿回來的是渲染後的大寫，比對原文會假紅。
  (await page.locator('.synthetic-divider').textContent()).trim(),
  '以下為合成 demo · 不是你的讀數'
);

const text = (sel) => page.locator(sel).innerText();
const pickScenario = (label) => page.getByRole('button', { name: new RegExp(label) }).first().click();

console.log('\n── 預設情境（大幅偏移）──');
check('主標是偏移，不是分數', await text('#drift-headline'), 'Your state is shifting');
check('讀數是算出來的 +17', (await text('#drift-figure')).split('\n')[0], '+17');
check(
  '證據行講樣本數與信心',
  await text('#drift-evidence'),
  'Based on 28 comparable sessions · Confidence: High'
);
check('決策分身講歷史不講未來', (await text('#twin-body')).includes('not a forecast'), true);

console.log('\n── 🔴 方向紅線：主畫面一個字都不准講方向 ──');
for (const scenario of ['大幅偏移', '偏移中', '在常態內', '零變異']) {
  await pickScenario(scenario);
  const surface = [
    await text('#drift-headline'),
    await text('#drift-body'),
    await text('#drift-figure'),
  ].join(' ');
  checkTruthy(`${scenario}：沒有 above/below/higher/lower`, !/\b(above|below|higher|lower)\b/i.test(surface), surface);
}

console.log('\n── 🔴 證據不足時閉嘴 ──');
await pickScenario('證據不足');
check('改成「還在建立你的 baseline」', await text('#drift-headline'), 'Building your baseline');
// 5 = minSamples 8 − 這個情境的 3 筆歷史。數字是算出來的，改情境就會跟著變。
check('講還差幾次，不是給個數字', await text('#drift-figure'), '5\nmore comparable sessions needed');
checkTruthy(
  '事件鏈不收錄引擎拒絕宣稱的東西',
  !(await text('#chain')).includes('Distance from baseline'),
  await text('#chain')
);
checkTruthy(
  '決策分身也閉嘴',
  (await text('#twin-headline')) === 'Building your decision twins',
  await text('#twin-headline')
);

console.log('\n── 🔴 零變異：不做它做不到的正規化 ──');
await pickScenario('零變異');
await page.locator('#xray-toggle').click();
check('normalized distance 明說用不了', await text('#xray-z'), 'not usable');
checkTruthy('證據 X 光說明理由', (await text('#xray-reasons')).includes('barely varied'), await text('#xray-reasons'));
check('信心被壓到 Moderate', await text('#xray-confidence'), 'Moderate');

console.log('\n── 🔴 校準後「沒有明顯改變」是結果，不是失敗 ──');
await pickScenario('大幅偏移');
await page.getByRole('button', { name: '沒有明顯改變' }).click();
await page.locator('#calibrate-btn').click();
await page.locator('#calib-card').waitFor({ state: 'visible', timeout: 15000 });
check('判定是 no clear shift', await text('#calib-headline'), 'No clear shift yet');
// 前後讀數是一對，不准被拆成「大的 82 + 小的 → 83」。
check('前後讀數維持同一級', await text('#calib-figure'), '82 → 83');
checkTruthy('文案講「不是失敗」', (await text('#calib-body')).includes('not a failure'), await text('#calib-body'));
checkTruthy(
  '沒有被改寫成鼓勵',
  !/try again|keep going|almost/i.test(await text('#calib-body')),
  await text('#calib-body')
);
checkTruthy('事件鏈記下這一筆', (await text('#chain')).includes('no clear shift'), await text('#chain'));

console.log('\n── 校準有改變時，「7 次裡 5 次」是算出來的 ──');
await page.getByRole('button', { name: '往常態靠回去' }).click();
check('判定是 calibration response', await text('#calib-headline'), 'Calibration response');
checkTruthy(
  '比較句帶真實的分母',
  (await text('#calib-body')).includes('Similar in 5 of your last 7 sessions.'),
  await text('#calib-body')
);

console.log('\n── 交易前例行實驗（founder 2026-11-22）──');
const routines = () => page.$$eval('#routine-list .routine-row', (rows) => rows.map((r) => ({
  routine: r.dataset.routine, state: r.dataset.state, text: r.innerText,
})));
let rt = await routines();
check('🔴 固定順序（清單順序，不是排名），沒做過的例行不出現',
  rt.map((r) => r.routine), ['breath_reset', 'short_walk', 'water']);
const breath = rt[0];
const counts = breath.text.match(/closer to your usual range (\d+), no clear shift (\d+), further from it (\d+)/);
const total = breath.text.match(/· (\d+) runs/);
checkTruthy('夠 5 次的例行有計數，三個數字都給', breath.state === 'assessed' && counts !== null, breath.text);
checkTruthy('🔴 三個數字加起來等於總次數',
  counts && total && Number(counts[1]) + Number(counts[2]) + Number(counts[3]) === Number(total[1]),
  breath.text);
checkTruthy('「沒有明顯變化」也是結果', breath.text.includes('No clear shift is a result too.'), breath.text);
checkTruthy('還不夠的例行說還差幾次，不給數字',
  rt[1].state === 'insufficient' && rt[1].text.includes('3 more comparable runs needed') && !/closer to/.test(rt[1].text),
  rt[1].text);
checkTruthy('🔴 前後讀數不可比的那次單獨說出來，不丟掉也不算成沒變化',
  rt[2].text.includes('1 run left out'), rt[2].text);
checkTruthy('🔴 不排名、不建議、不講交易',
  !rt.some((r) => /\b(best|worst|most|mostly|should|recommend)\b|trade|entry|exit|market/i.test(r.text)),
  rt.map((r) => r.text).join(' | '));

await page.getByRole('button', { name: 'Short walk' }).click();
await page.locator('#calibrate-btn').click();
await page.waitForFunction(() =>
  document.querySelector('#routine-list [data-routine="short_walk"]')?.innerText.includes('2 more comparable runs'),
  null, { timeout: 15000 });
rt = await routines();
checkTruthy('選了散步再校準 → 那一次記進散步', rt[1].text.includes('2 more comparable runs needed'), rt[1].text);
await page.getByRole('button', { name: '離得更遠' }).click();
rt = await routines();
checkTruthy('🔴 改「量到什麼」是改寫同一次，不會多記一筆',
  rt[1].text.includes('2 more comparable runs needed'), rt[1].text);
await page.getByRole('button', { name: '往常態靠回去' }).click();

console.log('\n── 🔴 真實累積：沒有資料時不編 ──');
check('空狀態明說還沒有資料', await text('#real-headline'), '還沒有你的資料');
checkTruthy(
  '空狀態講 PWA / 分頁 localStorage 不共用',
  (await text('#real-body')).includes('不共用'),
  await text('#real-body')
);

console.log('\n── 🔴 真實累積：分布是算出來的 ──');
const seeded = await browser.newPage({ viewport: { width: 390, height: 844 } });
await seeded.addInitScript(() => {
  const rows = [];
  // 🔴 用**本地**時間組時間戳，一天兩筆（09:00 / 21:00），跨 20 天。
  //    第一版用 UTC 起點 + 每 12 小時，容器（UTC）數到 20 天、
  //    別的時區會數到 21 —— 那是一條會隨 runner 時區飄的斷言。
  //    這樣寫還順便證明「天數 ≠ 樣本數」。
  for (let i = 0; i < 40; i++) {
    const day = Math.floor(i / 2);
    const hour = i % 2 === 0 ? 9 : 21;
    rows.push({
      schema: 1,
      ts: new Date(2026, 7, 1 + day, hour, 0, 0).getTime(),
      // stillness 刻意窄、lighting 刻意寬 —— 斷言要能分辨這兩者，
      // 才證明 span 是算的而不是印死的。
      stillness: 0.6 + (i % 2) * 0.1,
      lighting: 0.2 + (i % 9) * 0.08,
      uniformity: 0.7,
      blinkCadence: i % 3 === 0 ? null : 0.5,
      tier: 'A',
      band: 'neutral',
      confidence: 'moderate',
    });
  }
  rows.push({ schema: 99, ts: 1, stillness: 0.5 });
  localStorage.setItem('tenki.readiness.history.v1', JSON.stringify(rows));
});
await seeded.goto(`${base}/drift/`, { waitUntil: 'domcontentloaded' });

const realText = await seeded.locator('#real-card').innerText();
// 40 筆、20 天 —— 同一個斷言同時證明「天數不是樣本數」。
checkTruthy('報出掃描次數與天數', /40 次掃描 · 20 天/.test(realText), realText.split('\n')[1]);

const spanOf = async (signal) => {
  const row = await seeded.locator(`.dist-row[data-signal="${signal}"] .dist-nums`).innerText();
  return Number(row.match(/span ([0-9.]+)/)[1]);
};
check('窄訊號的 span 是窄的', await spanOf('stillness'), 0.1);
checkTruthy(
  '寬訊號的 span 明顯更大（span 不是印死的）',
  (await spanOf('lighting')) > (await spanOf('stillness')) * 4,
  `lighting=${await spanOf('lighting')} stillness=${await spanOf('stillness')}`
);
checkTruthy(
  '眨眼只算有量到的那些（40 筆裡 26 筆）',
  (await seeded.locator('.dist-row[data-signal="blinkCadence"] .dist-name').innerText()).includes('n=26'),
  await seeded.locator('.dist-row[data-signal="blinkCadence"] .dist-name').innerText()
);
checkTruthy(
  '讀不動的列有說出來，不是無聲丟掉',
  realText.includes('1 stored rows were unreadable'),
  realText
);
await seeded.close();

console.log('\n── /drift/ 入口列的副標是算出來的 ──');
const alertPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
const alertErrors = [];
alertPage.on('pageerror', (e) => alertErrors.push(String(e)));
await alertPage.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
check('沒有累積時說「尚未累積」', await alertPage.locator('#driftStatus').innerText(), '尚未累積');
check('連結指向 /drift/', await alertPage.locator('#driftLink').getAttribute('href'), '/drift/');
await alertPage.close();

const seededAlert = await browser.newPage({ viewport: { width: 390, height: 844 } });
await seededAlert.addInitScript(() => {
  const rows = [];
  for (let i = 0; i < 6; i++) {
    rows.push({
      schema: 1,
      ts: new Date(2026, 7, 1 + Math.floor(i / 2), i % 2 === 0 ? 9 : 21, 0, 0).getTime(),
      stillness: 0.6,
      lighting: 0.6,
      uniformity: 0.7,
      blinkCadence: 0.5,
      tier: 'A',
      band: 'neutral',
      confidence: 'moderate',
    });
  }
  localStorage.setItem('tenki.readiness.history.v1', JSON.stringify(rows));
});
await seededAlert.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
// 6 筆、3 天 —— 同一條斷言也證明副標數的是天數不是樣本數。
check('有累積時報出次數與天數', await seededAlert.locator('#driftStatus').innerText(), '6 次掃描 · 3 天');
await seededAlert.close();
check('決策入口頁沒有 runtime error', alertErrors, []);

console.log('\n── 版面與執行時期 ──');
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
checkTruthy(`390px 下沒有橫向溢出（多出 ${overflow}px）`, overflow <= 1);
check('沒有 runtime error', errors, []);
check('沒有同源 404（在 /drift/ 上走完整條正式路由）', missed, []);

await browser.close();
server.close();

console.log(`\n══════════ preview-drift ══════════\n ${pass} passed, ${fail} failed\n═══════════════════════════════════`);
process.exit(fail === 0 ? 0 : 1);
