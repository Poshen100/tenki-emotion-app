/**
 * preview-decision-chain.mjs — 一整條決策鏈的迴歸驗證。
 *
 * TradingView 快訊 → /decision-alert/ 的決策入口 → **交棒** → /v3/ 跑起來的
 * 決策計時器 → 判定收束 → 回到 Session 歷史。
 *
 * 為什麼需要這支：在此之前這兩頁只共用一份 outcome store，**兩個計時器從來
 * 沒有見過面**，而快訊唯一通往 v3 的出口是 /v3/#session（歷史頁）。
 * 交棒是新接起來的那一段，也是最容易靜默壞掉的一段 ——
 * 它跨兩個頁面、跨 localStorage、還跨兩套 template id
 * （engine 的 `FBD` vs v6 的 `MANCINI_FBD`）。PLAYBOOK 記著那次
 * 「名稱、圖示、readiness、badge 四處全錯，而且沒有一處會報錯」。
 *
 * 第二段（2026-08-21）：規格 §8「Session 進行中收到新快訊 → 一律靜默接收」。
 * 那條**必須開兩個 page**（同一個 ctx 才共用 localStorage）—— 決策跑在 /v3/、
 * 快訊在 /decision-alert/，「不打斷」本質上就是跨頁的，單一 page 驗不到。
 *
 * ⚠️ 遮擋一律用 elementFromPoint 問瀏覽器，且在 390x700 驗（矮的那個）。
 *
 * Run:  node scripts/preview-decision-chain.mjs
 * Exit: 0 = 全綠，1 = 有失敗。
 */
import { getChromium } from './lib/playwright.mjs';
import http from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

const chromium = await getChromium();
const repoRoot = resolve(new URL('..', import.meta.url).pathname);

const MIME = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};

// ⚠️ 這幾條 rewrite 正式站是 vercel.json 在做，本地必須照抄（含 `(.*)` 那條）。
// 靜默 404 的測試環境比沒有測試更糟 —— 這個 repo 已經犯過兩次。
const server = http.createServer((req, res) => {
  let clean = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
  if (clean.startsWith('/preview/')) clean = '/apps' + clean;
  if (clean === '/decision-alert' || clean === '/decision-alert/') clean = '/apps/preview/decision-alert.html';
  else if (clean.startsWith('/decision-alert/')) clean = '/apps/preview/' + clean.slice('/decision-alert/'.length);
  if (clean === '/v3' || clean === '/v3/') clean = '/apps/preview/v6/index.html';
  else if (clean.startsWith('/v3/')) clean = '/apps/preview/v6/' + clean.slice('/v3/'.length);
  let file = join(repoRoot, clean);
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file) || !file.startsWith(repoRoot)) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

let failed = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}`);
  if (!ok) console.log(`   期待 ${JSON.stringify(expected)}，實際 ${JSON.stringify(actual)}`);
}
function checkTruthy(name, actual) {
  const ok = !!actual;
  if (!ok) failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}`);
  if (!ok) console.log(`   實際 ${JSON.stringify(actual)}`);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 390, height: 700 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
});
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

console.log('\n── 快訊 → 交棒 → 決策計時器 ──');

await page.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
await page.evaluate(() => document.getElementById('btnSingle').click());
await page.waitForTimeout(900);
checkTruthy('決策入口面板打開了',
  await page.evaluate(() => document.getElementById('entrySheet').className.includes('show')));

// ── 抵達那一刻的錨點（founder 2026-12-11 黃金法則）──
//
// 🔴 **快訊響的那一刻正是危險區的起點**（低點 → 低點+5），所以兩個數字
//    要在他按「進入決策」**之前**就看得到。這一段守的就是「之前」。
// 🔴 這一行只說他自己的規則把線畫在哪，**不說該不該動手** ——
//    一個帶判決的字（危險／建議／該不該買）會讓它變成進出場建議，
//    而 TENKI 連價格都沒在看。
{
  const a = await page.evaluate(() => {
    const el = document.getElementById('entryAnchor');
    if (!el) return { missing: true };
    const r = el.getBoundingClientRect();
    const btn = document.getElementById('btnEngage').getBoundingClientRect();
    const sheet = document.getElementById('entrySheet').getBoundingClientRect();
    // 這一行正中心點得到的是它自己嗎（沒有被別的東西蓋住）
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      text: el.textContent,
      h: +r.height.toFixed(1),
      // 🔴 **不要用 `height / lineHeight` 算行數。** `lineHeight` 的計算值
      //    可以是 `'normal'`（這一行就是），`parseFloat` 吃下去是 `NaN`，
      //    而 NaN 的比較全是 false —— CLAUDE.md §22 記的正是這件事。
      //    Range 的 client rects 一行一個，那是真的行框數，不是推的。
      lines: (() => {
        const rg = document.createRange();
        rg.selectNodeContents(el);
        return rg.getClientRects().length;
      })(),
      scrollW: el.scrollWidth,
      clientW: el.clientWidth,
      aboveBtn: +(btn.top - r.bottom).toFixed(1),
      insideSheet: r.top >= sheet.top - 0.5 && r.bottom <= sheet.bottom + 0.5,
      occluded: !(hit === el || el.contains(hit)),
    };
  });
  checkTruthy('前提：抵達面板上有錨點這一行', a.missing !== true);
  check('🔴 抵達時就印出關鍵價位與非接受門檻', a.text,
    '關鍵價位 6,851.00 · 非接受門檻 6,856.00');
  // 🔴 量「真的看得到」，不只量 textContent —— 這一輪已經踩過一次
  //    （自己的 hidden=false 被父卡的閘蓋掉，而渲染函式回報成功）。
  checkTruthy(`🔴 而且它真的有高度（${a.h}px）`, a.h > 0);
  checkTruthy('🔴 沒有被任何東西蓋住', a.occluded === false);
  checkTruthy('🔴 整行在面板範圍內（沒被切到面板外）', a.insideSheet === true);
  // 🔴 這一行**沒有** nowrap，所以換行是正常的；要擋的是靜默截斷。
  //    兩個量都留著：換行與截斷的症狀是相反的（PLAYBOOK §6）。
  checkTruthy(`🔴 沒有靜默截斷（字 ${a.scrollW} ≤ 可用 ${a.clientW}）`, a.scrollW <= a.clientW);
  checkTruthy(`前提：它目前是 ${a.lines} 行（換行可以，截斷不行）`, a.lines >= 1 && a.lines <= 2);
  // 🔴 「在按鈕之前」是這一刀的全部重點。
  checkTruthy(`🔴 排在「進入決策」上方（相距 ${a.aboveBtn}px）`, a.aboveBtn > 0);
  // 🔴 不得有判決字眼。「危險區」是 founder 自己的話，但 TENKI 說出口
  //    就成了進出場建議 —— 列在這裡是為了讓將來想加的人先看到這條。
  const verdictWords = ['危險', '建議', '應該', '不要', '買進', '賣出', '可以進', '別進'];
  check('🔴 錨點行不得出現任何判決字眼',
    verdictWords.filter((w) => a.text.includes(w)), []);
  // 🔴 跟計時條、判定列同一種講法 —— 三個面講同一筆決策，
  //    連接詞或標籤漂掉就會讀成三件不同的事實。
  checkTruthy('🔴 講法與另兩個面同一個形狀（關鍵價位 … · 非接受門檻 …）',
    a.text.startsWith('關鍵價位 ') && a.text.includes(' · 非接受門檻 '));
  // 🔴 沒帶價位 → 整行消失，不留一個空槽。量的是 `:empty{display:none}`
  //    這個真的機制本身，不是繞過它。
  const empty = await page.evaluate(() => {
    const el = document.getElementById('entryAnchor');
    const keep = el.textContent;
    el.textContent = '';
    const h = el.getBoundingClientRect().height;
    const disp = getComputedStyle(el).display;
    el.textContent = keep;
    return { h: +h.toFixed(1), disp };
  });
  checkTruthy(`🔴 沒帶價位 → 整行不佔空間（高 ${empty.h}px、display ${empty.disp}）`,
    empty.h === 0 && empty.disp === 'none');
}

// ── 🔴 刀 1（前閘）：這一波是急跌下來的嗎（規劃 MANCINI-REVIEW-2026-12.md §2）──
//
// 他自己的原文把條件寫得不能更窄：「I am only ever doing 1 of two things:
// 1) waiting for an elevator down sell. 2) riding my long runner.」
// 這一段守三件事，而第三件最貴：
//   · 它排在「進入決策」**之前**（gate 0，不是事後回想）
//   · 兩顆**完全同色**（答「不是急跌」是他的篩選在運作，不是失敗狀態）
//   · 它**不擋**那顆鍵（TENKI 記錄、不禁止）
{
  const f = await page.evaluate(() => {
    const wrap = document.getElementById('entryFlush');
    if (!wrap) return { missing: true };
    const r = wrap.getBoundingClientRect();
    const anchor = document.getElementById('entryAnchor').getBoundingClientRect();
    const btn = document.getElementById('btnEngage').getBoundingClientRect();
    const sheet = document.getElementById('entrySheet').getBoundingClientRect();
    return {
      q: document.getElementById('entryFlushQ').textContent,
      h: +r.height.toFixed(1),
      belowAnchor: +(r.top - anchor.bottom).toFixed(1),
      aboveBtn: +(btn.top - r.bottom).toFixed(1),
      insideSheet: r.top >= sheet.top - 0.5 && r.bottom <= sheet.bottom + 0.5,
      chips: [...document.querySelectorAll('#entryFlushChips .result-chip')].map((c) => {
        const cr = c.getBoundingClientRect();
        const hit = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
        const cs = getComputedStyle(c);
        const rg = document.createRange();
        rg.selectNodeContents(c);
        return {
          t: c.textContent, v: c.getAttribute('data-flush-shape'),
          picked: c.classList.contains('sel'),
          pressed: c.getAttribute('aria-pressed'),
          color: cs.color, bg: cs.backgroundColor, border: cs.borderTopColor,
          self: c.contains(hit) || c === hit,
          hit: hit ? (hit.id || hit.className || hit.tagName) : 'null',
          lines: rg.getClientRects().length,
        };
      }),
    };
  });
  checkTruthy('前提：抵達面板上有刀 1 那一題', f.missing !== true);
  check('問的是他自己的詞（「急跌」，不是改寫的白話）', f.q, '這一波是急跌下來的嗎');
  checkTruthy(`🔴 它真的有高度（${f.h}px）`, f.h > 0);
  checkTruthy('🔴 整題在面板範圍內', f.insideSheet === true);
  // 🔴 「在錨點之下、在那顆鍵之上」是這一刀擺位的全部重點。
  checkTruthy(`🔴 排在錨點行之下（相距 ${f.belowAnchor}px）`, f.belowAnchor > 0);
  checkTruthy(`🔴 排在「進入決策」之上（相距 ${f.aboveBtn}px）`, f.aboveBtn > 0);
  // 🔴 成對的那一半：晶片清單漏一顆，那個值就永遠沒有人能選，而契約照樣認得它。
  check('🔴 兩顆晶片剛好覆蓋 FLUSH_SHAPES（不多不少、同順序）', f.chips.map((c) => c.v),
    await page.evaluate(() => window.TENKI_OUTCOME.FLUSH_SHAPES));
  check('晶片上的字', f.chips.map((c) => c.t), ['急跌下來的', '不是急跌']);
  check('🔴 一開始兩顆都沒選（沒答就是沒答，不預選一個）',
    f.chips.map((c) => c.picked), [false, false]);
  check('無障礙狀態跟著走', f.chips.map((c) => c.pressed), ['false', 'false']);
  f.chips.forEach((c) => {
    check(`晶片「${c.t}」沒被遮住（命中 ${c.hit}）`, c.self, true);
    check(`晶片「${c.t}」只有 1 行`, c.lines, 1);
  });
  // 🔴 **兩顆完全同色。** 答「不是急跌」不是失敗狀態 —— 那是他自己的篩選在運作，
  //    正是 2026-12-12 那份回顧最驕傲的一段。染色就是替他打分。
  check('🔴 未選時兩顆的字色完全相同', f.chips[0].color, f.chips[1].color);
  check('🔴 未選時兩顆的底色完全相同', f.chips[0].bg, f.chips[1].bg);
  check('🔴 未選時兩顆的框色完全相同', f.chips[0].border, f.chips[1].border);
  // 🔴 而且那個顏色不得是這個產品裡**已經有主人**的任何一個
  //    （docs/VISUAL-DIRECTION.md §3：顏色也會宣稱事實）。
  const OWNED = ['rgb(52, 199, 89)', 'rgb(0, 180, 216)', 'rgb(194, 112, 61)',
    'rgb(255, 59, 48)', 'rgb(255, 69, 58)'];
  f.chips.forEach((c) => {
    checkTruthy(`🔴 晶片「${c.t}」的字色沒有穿語意色（${c.color}）`, !OWNED.includes(c.color));
    checkTruthy(`🔴 晶片「${c.t}」的框色沒有穿語意色（${c.border}）`, !OWNED.includes(c.border));
  });

  // ── 選取 / 再按一下取消（誤觸必須收得回來，「沒答」必須回得去）──
  const tapFlush = async (v) => {
    await page.evaluate((val) => {
      document.querySelector(`#entryFlushChips .result-chip[data-flush-shape="${val}"]`).click();
    }, v);
    await page.waitForTimeout(120);
  };
  const flushState = () => page.evaluate(() => ({
    picked: [...document.querySelectorAll('#entryFlushChips .result-chip')]
      .map((c) => c.classList.contains('sel')),
    styles: [...document.querySelectorAll('#entryFlushChips .result-chip')].map((c) => {
      const cs = getComputedStyle(c);
      return { color: cs.color, bg: cs.backgroundColor };
    }),
    // 🔴 答案**不得**在這一刻就寫進任何 store —— 這一刻還沒有決策可以 patch。
    store: localStorage.getItem('tenki.alert.outcomes.v1'),
    handoff: localStorage.getItem('tenki.v6.handoff.v1'),
  }));
  const storeBefore = (await flushState()).store;
  await tapFlush('no_elevator');
  const picked = await flushState();
  check('選「不是急跌」只亮那一顆', picked.picked, [false, true]);
  check('🔴 這一刻不得寫進決策紀錄（還沒有決策可以 patch）', picked.store, storeBefore);
  check('🔴 這一刻也不得寫交棒信物（信物是按下那顆鍵才發的）', picked.handoff, null);
  await tapFlush('no_elevator');
  check('🔴 再按一下取消（誤觸收得回來，而且「沒答」回得去）',
    (await flushState()).picked, [false, false]);
  // 🔴 選中態也不得分邊：兩顆各自選中的樣子要完全一樣。
  await tapFlush('elevator_down');
  const selA = (await flushState()).styles[0];
  await tapFlush('elevator_down');
  await tapFlush('no_elevator');
  const selB = (await flushState()).styles[1];
  check('🔴 兩顆的選中字色完全相同', selA.color, selB.color);
  check('🔴 兩顆的選中底色完全相同', selA.bg, selB.bg);

  // 🔴 **它不擋那顆鍵。** 答了「不是急跌」，「進入決策」照樣按得下去 ——
  //    擋下去就從「他的日誌」變成「執行許可」，而 TENKI 連價格都沒在看。
  const gate = await page.evaluate(() => {
    const b = document.getElementById('btnEngage');
    const r = b.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      disabled: b.disabled, text: b.textContent,
      clickable: b.contains(hit) || b === hit,
      hit: hit ? (hit.id || hit.className || hit.tagName) : 'null',
      opacity: getComputedStyle(b).opacity,
    };
  });
  check('🔴 答了「不是急跌」，「進入決策」仍然 enabled', gate.disabled, false);
  check(`🔴 而且仍然點得到（命中 ${gate.hit}）`, gate.clickable, true);
  check('🔴 也沒被做灰（視覺上的勸退跟禁止是同一件事）', gate.opacity, '1');
  check('🔴 鍵上的字沒有被改成帶條件的講法', gate.text, '進入決策');
}
// ⚠️ 下面那一路走的就是「答了不是急跌、照樣進入決策」這條 ——
//    規劃 §2 點名它是**完全說得通的回報**，不是矛盾。紀錄那一段會把它讀回來。

await page.evaluate(() => document.getElementById('btnEngage').click());
await page.waitForTimeout(700);
// ⚠️ #tplList 的第一個 child 是 .tpl-head（表頭，沒有 listener）——
// 直接抓 children[0] 會點到表頭、什麼都不會發生（寫這支時實際踩到）。
const rows = await page.evaluate(() => document.querySelectorAll('#tplList .tpl-row').length);
checkTruthy(`模板清單有列可選（${rows}）`, rows > 0);
// 🔴 交棒**之前**把快訊到達時刻從畫面上抄下來 —— `#tplStatus` 最後那段印的是
// `new Date(alert.receivedAt).toTimeString()`。這是一個**跟交棒信物無關的來源**：
// 下面那條等式才問得出「信物帶的是快訊到達時刻，不是交棒時刻」。
// 拿 `Date.now()` 去比只能問出「是個時間」，而那是 `Date.now()` 也會過的斷言。
const alertClock = await page.evaluate(() => {
  const el = document.getElementById('tplStatus');
  const spans = el ? el.querySelectorAll('span') : [];
  return spans.length ? spans[spans.length - 1].textContent : null;
});
checkTruthy(`交棒前畫面上有快訊到達時刻（${alertClock}）`, /^\d{2}:\d{2}:\d{2}$/.test(alertClock || ''));

await page.evaluate(() => document.querySelector('#tplList .tpl-row').click());
await page.waitForTimeout(1500);

check('🔴 交棒導到跑起來的計時器，不是歷史頁', new URL(page.url()).hash, '#decision');

// 🔴 **不要**等 `!document.getElementById('tenki-splash')` —— splash 還沒被建立時
// 這個條件立刻為真，於是我們在頁面根本還沒跑起來的時候就往下讀（實際踩到：
// 讀到 running=false、sess=null，但同一支腳本後面卻讀得到 sess.originAlertId）。
// PLAYBOOK：**輪詢到已知的終值特徵**，不要輪詢到「某個東西還不存在」。
// ⚠️ 用 try/catch 包起來，等不到就報一條**說得出人話**的失敗。
// 裸的 waitForFunction 逾時會讓整支腳本以 Playwright 的 stack trace 死掉 ——
// 下一個人看到的是「TimeoutError」，而不是「交棒沒有起跑」。
// 實際踩到：把 template id 的翻譯拿掉之後，harness 只是逾時，一條紅字都沒有。
let started = true;
try {
  await page.waitForFunction(
    () => typeof sess !== 'undefined' && sess && !!sess.originAlertId,
    null, { timeout: 12000 },
  );
} catch (e) { started = false; }
checkTruthy('🔴 交棒真的把決策起跑了（等不到就是交棒斷了，往下的斷言都不用看）', started);
// ⚠️ 這條要問在「已經起跑」之後 —— 問太早會抓到頁面還沒讀它的那一瞬間（實際踩到）。
check('🔴 信物讀完就刪（否則下次開會再起跑一次同一筆）',
  await page.evaluate(() => localStorage.getItem('tenki.v6.handoff.v1')), null);
await page.waitForTimeout(1200);
const run = await page.evaluate(() => ({
  running: document.getElementById('fdcb').className.includes('state-running'),
  name: document.getElementById('fdcbName').textContent,
  time: document.getElementById('fdcbTime').textContent,
  watch: sess ? sess.watch : null,
  symbol: sess ? sess.symbol : null,
  origin: sess ? sess.originAlertId : null,
  anchor: sess ? sess.anchorPrice : null,
}));
check('計時器在跑', run.running, true);
check('🔴 快訊來的決策一律走守望（不看 Lab 開關）', run.watch, true);
check('守望不顯示總長', /\//.test(run.time), false);
checkTruthy(`底座顯示標的而不是模板名（${run.name}）`, run.name === run.symbol && !!run.symbol);
checkTruthy(`帶著來源快訊 id（${run.origin}）`, !!run.origin);
checkTruthy(`帶著關鍵價位（${run.anchor}）`, typeof run.anchor === 'number');

// ── alertAt：規格 §1.2 的第一個時間戳 ──
// 🔴 這兩條**故意問不同的事**，不是同一條寫兩次：
//   1. 等式：帶過來的是不是「快訊到達」那個數字（對照畫面上的獨立來源）。
//   2. 間隔：它有沒有比交棒時刻**明顯早**。等式單獨成立還不夠 —— 若 makeAlert
//      哪天改成在交棒當下才蓋 receivedAt，等式照樣綠，而「審視」會恆等於 0。
const hop = await page.evaluate(() => ({
  alertAt: sess ? sess.alertAt : null,
  started: sess ? sess.startedAtMs : null,
  clock: (sess && typeof sess.alertAt === 'number')
    ? new Date(sess.alertAt).toTimeString().slice(0, 8) : null,
  snapAlertAt: (JSON.parse(localStorage.getItem('tenki.v6.activeDecision.v1')) || {}).alertAt,
}));
check('🔴 交棒帶過來的是快訊到達時刻，不是交棒時刻（對照畫面上的時間）',
  hop.clock, alertClock);
// 🔴 門檻要從**保證的下限**訂，不是從實測值往下湊。我第一版寫「900+700+1500」
// 並放 2000 —— 那個算式是錯的：1500 那段等在交棒**之後**。真正夾在
// 「快訊產生」與「交棒」之間的固定等待只有 900+700 ＝ 1600 ms（加上兩次
// evaluate 來回，實測 2474）。所以 2000 只有不到 500 ms 的餘裕，機器快一點
// 就會無辜變紅。1200 在保證下限之下，而反向驗證實測那個 bug（交棒蓋成
// `Date.now()`）給的是 **623 ms** —— 不是 0，因為交棒到起跑本身要幾百毫秒。
// 1200 夾在 623 與 1600 中間，兩側都有餘裕，鑑別力一點沒少。
checkTruthy(`🔴 到達時刻比交棒時刻早（相隔 ${hop.started - hop.alertAt} ms）`,
  typeof hop.alertAt === 'number' && hop.started - hop.alertAt >= 1200);
// 下單要離開 App，iOS 會把整頁清掉 —— 只活在 `sess` 裡的話回來就沒有了。
check('🔴 alertAt 落地當下就寫進快照（不是只活在記憶體）', hop.snapAlertAt, hop.alertAt);

// ═══════════════════════════════════════════════
// 下完單回來，決策還在（founder 2026-08-21 的實體動線）
//
// 「進入決策 → 跳回桌面 → 開交易 App 下單 → 回 TENKI Core」。
// iOS 會把 standalone web app 清出記憶體，回來時整頁重新載入 ——
// 這裡用 page.reload() 模擬那件事的本質：**這一頁的記憶體全沒了**。
// 沒有 resume 的話，重載之後 sess 是 null，整筆決策連同標記一起蒸發。
// ═══════════════════════════════════════════════
await page.evaluate(() => window.logEvent());          // 先留一個標記，看它活不活得過重載
await page.waitForTimeout(500);
const preReload = await page.evaluate((k) => ({
  marks: sess.marks, started: sess.startedAtMs, elapsed,
  snapEvents: (JSON.parse(localStorage.getItem(k)) || {}).events,
}), 'tenki.v6.activeDecision.v1');
checkTruthy(`重載前有 1 個標記（${preReload.marks}）`, preReload.marks === 1);
// 🔴 這一條要**當場**問快照，不能只靠下面的「活過重載」——
// `page.reload()` 之前瀏覽器會先送一次 visibilitychange → hidden，而那個 handler
// 也會同步快照。也就是說：把 logEvent 裡的同步整個拿掉，「活過重載」照樣綠。
// 實際踩到（反向驗證時發現它是死的）。要問的是「落地當下就寫進去了嗎」。
checkTruthy(`🔴 標記落地當下就寫進快照（${(preReload.snapEvents || []).length} 個節點）`,
  Array.isArray(preReload.snapEvents) && preReload.snapEvents.length === 1);

await page.waitForTimeout(2200);                       // 讓牆鐘往前走，才驗得出「沒有倒退」
await page.reload({ waitUntil: 'domcontentloaded' });
let resumed = true;
try {
  await page.waitForFunction(
    () => typeof sess !== 'undefined' && sess && !!sess.startedAtMs,
    null, { timeout: 12000 },
  );
} catch (e) { resumed = false; }
checkTruthy('🔴 重新載入之後決策還在（下完單回來不能是一片空白）', resumed);

const post = await page.evaluate(() => ({
  running: document.getElementById('fdcb').className.includes('state-running'),
  dur: document.getElementById('fdcbDur').textContent.trim(),
  setting: watchMode(currentTmpl),
  marks: sess ? sess.marks : null,
  started: sess ? sess.startedAtMs : null,
  watch: sess ? sess.watch : null,
  symbol: sess ? sess.symbol : null,
  origin: sess ? sess.originAlertId : null,
  anchor: sess ? sess.anchorPrice : null,
  alertAt: sess ? sess.alertAt : null,
  flush: sess ? sess.flushShape : null,
  elapsed,
}));
check('計時器接著跑，不是回到 idle', post.running, true);
check('🔴 起跑時間一模一樣（牆鐘的唯一來源不能被重載換掉）', post.started, preReload.started);
checkTruthy(`🔴 時鐘沒有倒退（${preReload.elapsed} → ${post.elapsed}）`, post.elapsed > preReload.elapsed);
check('🔴 標記活過重載（events 是快照的一部分）', post.marks, 1);
check('守望語意跟著回來', post.watch, true);
// 🔴 刀 1 那一題的答案也要活過重載。他是在**離開 App 去下單之前**答的，
// 而這條動線的常態就是離開 —— 回來看到它不見了，就等於 TENKI 忘記他剛說過的話。
check('🔴 刀 1 的答案活過重載（他是離開 App 之前答的）', post.flush, 'no_elevator');
// 🔴 接回來之後，底座左欄講的必須是**這一次的界線**（守望上限），不是模板的倒數時長。
// 這條沒有跟上面那條重複：`sess.watch` 對了，畫面還是可能印錯 ——
// setState('running') 已經跑過 renderTmplChip()，而 sess.watch 是在那之後才接回來的
// （acceptHandoff 為了同一個理由補畫過一次，resume 這條路第十五輪才補上）。
// ⚠️ 這支 harness 從頭到尾**沒有碰決策紀律開關**（預設關），所以 watchMode() 是 false
// —— 正是「設定與事實分岔」的那條路，用設定去代表事實在這裡一定會印成 3:00。
check('resume 這條路上設定與事實故意不一致（前提）', post.setting, false);
checkTruthy(`🔴 接回來的底座左欄印的是守望上限，不是模板時長（現在是「${post.dur}」）`,
  /上限/.test(post.dur) && !post.dur.startsWith('3:00'));
check('標的跟著回來', post.symbol, 'ES1!');
checkTruthy('來源快訊 id 跟著回來（join key 不能斷）', !!post.origin);
checkTruthy('關鍵價位跟著回來', typeof post.anchor === 'number');
check('🔴 快訊到達時刻活過重載（這條斷了，下完單回來那一筆的「審視」永遠是空的）',
  post.alertAt, hop.alertAt);

// ═══════════════════════════════════════════════
// §8：決策進行中收到新快訊 → 一律靜默接收
//
// 這一段**必須開第二個 page**（同一個 ctx，才共用 localStorage）：決策跑在
// /v3/，快訊在 /decision-alert/ ——「不打斷」這件事本質上就是跨頁的，
// 在單一 page 上無論怎麼寫都驗不到它。
// ═══════════════════════════════════════════════
const alertPage = await ctx.newPage();
alertPage.on('pageerror', (e) => pageErrors.push('[alert] ' + e.message));
await alertPage.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
await alertPage.waitForTimeout(2500);

const ACTIVE_KEY = 'tenki.v6.activeDecision.v1';
const readMarker = () => alertPage.evaluate(
  (k) => JSON.parse(localStorage.getItem(k)), ACTIVE_KEY);
const patchMarker = (patch) => alertPage.evaluate(([k, pt]) => {
  const m = JSON.parse(localStorage.getItem(k));
  Object.assign(m, pt);
  localStorage.setItem(k, JSON.stringify(m));
}, [ACTIVE_KEY, patch]);
const entryOpen = () => alertPage.evaluate(
  () => document.getElementById('entrySheet').className.includes('show'));

const mark0 = await readMarker();
checkTruthy('🔴 決策在跑時，/decision-alert/ 看得到跨頁標記', !!mark0);
check('標記帶著標的（同標的更新要靠它配對）', mark0 && mark0.symbol, 'ES1!');
check('標記一開始沒有同標的更新', mark0 && mark0.sameSymbolUpdates, 0);
checkTruthy('標記自帶到期時間（否則留下來會靜默吃掉每一則快訊）',
  mark0 && typeof mark0.expiresAtMs === 'number' && mark0.expiresAtMs > Date.now());

// ── 同標的後續觸發 → 安靜接收，不彈面板 ──
await alertPage.evaluate(() => document.getElementById('btnSingle').click());
await alertPage.waitForTimeout(600);
check('🔴 決策進行中的同標的快訊**不得**彈出決策入口面板', await entryOpen(), false);
checkTruthy('安靜接收有留下看得見的痕跡（靜默區 chip）',
  await alertPage.evaluate(() => document.getElementById('silentArea').children.length > 0));
const mark1 = await readMarker();
check('同標的後續觸發被記下來了', mark1 && mark1.sameSymbolUpdates, 1);

// ── 決策進行中橫幅：這一頁要說得出「還有一筆在跑」──
// ⚠️ 這幾條要問在標記還活著的時候。下面「過期的標記」那一段會讓橫幅收起來
// （而且會停掉它的每秒重繪），順序反過來就會量到收起來的狀態（實際踩到）。
const bar = await alertPage.evaluate(() => {
  const b = document.getElementById('timerBar');
  return {
    shown: b.className.includes('show'),
    label: document.getElementById('timerLabel').textContent,
    clock: document.getElementById('timerClock').textContent,
    back: document.getElementById('timerBack').textContent,
    // 🔴 判定只有一份，在 /v3/ —— 這一頁不得再長出第二組判定鍵。
    judgeBtns: document.querySelectorAll('#timerBar button').length,
    update: document.getElementById('timerUpdate').className.includes('show'),
  };
});
check('🔴 決策進行中時，快訊頁要浮出回程橫幅', bar.shown, true);
checkTruthy(`橫幅說得出是哪一筆（${bar.label}）`, bar.label.includes('ES1!'));
checkTruthy(`橫幅的時鐘在走（${bar.clock}）`, /^\d\d:\d\d$/.test(bar.clock) && bar.clock !== '00:00');
checkTruthy(`橫幅說得出怎麼回去（${bar.back}）`, /回到計時器/.test(bar.back));
check('🔴 橫幅上不得有第二份判定 UI', bar.judgeBtns, 0);
check('同標的更新的事實行浮在橫幅下（規格 §8 原本的形狀）', bar.update, true);

// ── 不同標的 → 一樣不得打斷（§8 說的是「一律」）──
await patchMarker({ symbol: 'NQ1!' });
await alertPage.evaluate(() => document.getElementById('btnSingle').click());
await alertPage.waitForTimeout(600);
check('🔴 決策進行中的**別的**標的快訊也不得彈出面板', await entryOpen(), false);
check('別的標的不算「同標的更新」',
  (await readMarker()).sameSymbolUpdates, 1);
await patchMarker({ symbol: 'ES1!' });

// ── 🔴 過期的標記**不得**吃掉快訊 ──
// 這條守的是這個功能最危險的失敗模式：標記留下來沒被清掉（/v3/ 的分頁被殺、
// 瀏覽器崩潰、使用者直接關掉那一頁）→ 這一頁從此靜默吃掉每一則快訊，
// 而且完全沒有跡象，使用者只會覺得「快訊壞了」。那比沒有這個功能糟糕得多。
const liveUntil = (await readMarker()).expiresAtMs;
await patchMarker({ expiresAtMs: Date.now() - 1000 });
await alertPage.evaluate(() => document.getElementById('btnSingle').click());
await alertPage.waitForTimeout(700);
check('🔴 標記過期之後，快訊必須照常彈出決策入口（不得永遠靜音）',
  await entryOpen(), true);
await alertPage.evaluate(() => document.getElementById('btnDismiss').click());
await patchMarker({ expiresAtMs: liveUntil });
// ═══════════════════════════════════════════════
// §8 的**真實動線**：PWA 被清出記憶體 → 冷開 start_url → 收到快訊
//
// 🔴 上面那一段驗的是「兩頁同時開著」，但 PWA 實際走的**不是**那條路：
// `start_url` 是 `/decision-alert/`，所以 iOS 把 App 清掉之後，使用者點開
// 看到的是一個**冷開的快訊頁**，而 `/v3/` 那一頁已經不存在了。
// 那條路上「決策還在跑」完全靠 localStorage 的標記獨自撐著 ——
// 規則有了，但先前沒有一條斷言走過這一條路。
//
// （founder 2026-09-24 回報：在主畫面的 TENKI 裡，決策跑著卻看到面板彈出來。
//  這一段就是為了把那條路釘住而加的；實測這條路徑本身是對的，見下。）
// ═══════════════════════════════════════════════
{
  const relaunch = await ctx.newPage();
  relaunch.on('pageerror', (e) => pageErrors.push('[relaunch] ' + e.message));
  await relaunch.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  await relaunch.waitForTimeout(2200);

  const before = await relaunch.evaluate(
    (k) => JSON.parse(localStorage.getItem(k)), ACTIVE_KEY);
  const marker = before;
  checkTruthy('🔴 冷開之後標記還在（它是這條路上唯一的依據）',
    !!marker && marker.expiresAtMs > Date.now());

  const open = () => relaunch.evaluate(
    () => document.getElementById('entrySheet').className.includes('show'));
  await relaunch.evaluate(() => document.getElementById('btnSingle').click());
  await relaunch.waitForTimeout(700);
  check('🔴 冷開的快訊頁，決策進行中仍然不得彈出面板', await open(), false);

  // 對照：標記過期 → 必須照常彈（否則這條斷言只是「面板永遠不開」）
  await relaunch.evaluate((k) => {
    const m = JSON.parse(localStorage.getItem(k));
    m.expiresAtMs = Date.now() - 1000;
    localStorage.setItem(k, JSON.stringify(m));
  }, ACTIVE_KEY);
  await relaunch.evaluate(() => document.getElementById('btnSingle').click());
  await relaunch.waitForTimeout(700);
  check('🔴 而標記過期之後照常彈（證明上一條不是「永遠不開」）', await open(), true);
  await relaunch.evaluate(() => document.getElementById('btnDismiss').click());
  // 🔴 把標記還原成進來時的樣子 —— 這一段是**插隊**進整條鏈的，
  //    不還原的話後面那條「收束頁印『同標的更新：1 次』」會被我多按的兩下打壞。
  await relaunch.evaluate(([k, n, t]) => {
    const m = JSON.parse(localStorage.getItem(k));
    m.sameSymbolUpdates = n;
    m.expiresAtMs = t;
    localStorage.setItem(k, JSON.stringify(m));
  }, [ACTIVE_KEY, before.sameSymbolUpdates, before.expiresAtMs]);
  await relaunch.close();
}


// ── 點橫幅回到那一筆決策 ──
// 先重新載入這一頁 —— 那正是 iOS 把 App 換回前景時實際會發生的事，
// 也順便證明橫幅在「一開頁就有決策在跑」的情況下自己會出現。
await alertPage.reload({ waitUntil: 'domcontentloaded' });
await alertPage.waitForTimeout(2200);
check('🔴 一開頁就有決策在跑時，橫幅自己會出現',
  await alertPage.evaluate(() => document.getElementById('timerBar').className.includes('show')), true);
await alertPage.evaluate(() => document.getElementById('timerBar').click());
await alertPage.waitForTimeout(1500);
check('🔴 點橫幅真的回到跑著的決策', new URL(alertPage.url()).pathname.indexOf('/v3'), 0);
let barResumed = true;
try {
  await alertPage.waitForFunction(
    () => typeof sess !== 'undefined' && sess && !!sess.startedAtMs, null, { timeout: 12000 },
  );
} catch (e) { barResumed = false; }
checkTruthy('🔴 從橫幅回去的那一頁也接得回決策（信物早就被刪了，走的是 resume）', barResumed);

await alertPage.close();
await page.bringToFront();
await page.waitForTimeout(300);


// 🔴 遮擋斷言必須等 splash 真的離開 —— 否則量到的是「被 splash 蓋住」
// （實際踩到：命中 tenki-splash，y=530/700）。
// ⚠️ 順序很重要：**先**等到「決策已起跑」這個正向訊號（證明頁面真的跑起來、
// splash 已經被建立），**才**等它消失。反過來寫就會踩到本檔開頭那個坑 ——
// splash 還沒被建立時 `!splash` 立刻為真。兩個方向的競態都要擋。
await page.waitForFunction(() => !document.getElementById('tenki-splash'), null, { timeout: 15000 });
await page.evaluate(() => window.nextState());
await page.waitForTimeout(450);
const strip = await page.evaluate(() => {
  const a = document.getElementById('wjAnchor');
  return {
    hidden: a.hidden,
    text: a.textContent,
    lines: a.getClientRects().length,
    // 🔴 `:not([hidden])` —— 上限那一問的第三顆鍵平常是 hidden 的。
    //    但「靜靜排除掉」是 PLAYBOOK 擋過的東西，所以下面同時量
    //    「平常**正好**兩顆」＋「#wjNone 平常 hidden」：排除本身要被守。
    noneHidden: (() => { const n = document.getElementById('wjNone'); return !!n && n.hidden; })(),
    btns: [...document.querySelectorAll('#watchJudge .wj-btn:not([hidden])')].map((b) => {
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        t: b.textContent, self: b.contains(hit) || b === hit,
        lines: b.getClientRects().length,
        // 遮擋失敗時要說得出「被誰蓋住」——「false」本身不夠人看懂。
        hit: hit ? (hit.id || hit.className || hit.tagName) : 'null(點在視窗外?)',
        cy: Math.round(r.top + r.height / 2),
        winH: window.innerHeight,
      };
    }),
  };
});
check('關鍵價位出現在判定的那一刻', strip.hidden, false);
checkTruthy(`關鍵價位顯示得出來（${strip.text}）`, /\d/.test(strip.text));
check('關鍵價位只有 1 行', strip.lines, 1);
check('🔴 平常判定列正好兩個出口（上限那一問的第三顆還沒出現）', strip.btns.length, 2);
check('🔴 平常「沒有判定」是 hidden（不在 DOM 的可讀文字裡）', strip.noneHidden, true);
strip.btns.forEach((b) => {
  check(`判定鍵「${b.t}」沒被遮住（命中 ${b.hit}，y=${b.cy}/${b.winH}）`, b.self, true);
  check(`判定鍵「${b.t}」只有 1 行`, b.lines, 1);
});

// ═══════════════════════════════════════════════
// 進場前的確認（方法論 §7 step 3，founder 2026-12-11 的黃金法則）
// ═══════════════════════════════════════════════
// 快訊在 step 2 響，進場是 step 4；以前中間那道閘既沒有欄位也沒有畫面。
const cf = await page.evaluate(() => {
  const q = document.getElementById('wjConfirmQ');
  const wrap = document.getElementById('wjConfirm');
  const a = document.getElementById('wjAnchor');
  const panel = document.getElementById('watchJudge');
  return {
    qShown: !!q && !q.hidden, qText: q ? q.textContent : null,
    wrapShown: !!wrap && !wrap.hidden,
    // 🔴 這一行是 nowrap + ellipsis，所以「只有 1 行」**驗不到截斷** ——
    //    加了門檻之後字變長，會靜默吃掉尾巴而不是換行。量真寬度才看得見。
    anchorTrunc: a ? a.scrollWidth > a.clientWidth : null,
    anchorScroll: a ? a.scrollWidth : null, anchorClient: a ? a.clientWidth : null,
    // 面板是 bottom 錨定、往上長的。多一列就多往上吃一截 Today 的內容 ——
    // CSS 註解警告過「這個座標之所以安全，靠的是不透明的底板」。
    panelTop: panel ? Math.round(panel.getBoundingClientRect().top) : null,
    winH: window.innerHeight,
    chips: [...wrap.querySelectorAll('.tp-chip')].map((c) => {
      const r = c.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        t: c.textContent, v: c.getAttribute('data-confirm-value'),
        picked: c.classList.contains('picked'),
        lines: c.getClientRects().length,
        self: c.contains(hit) || c === hit,
        hit: hit ? (hit.id || hit.className || hit.tagName) : 'null(點在視窗外?)',
      };
    }),
  };
});
check('確認那一題有可見的問句（不是三顆沒頭沒尾的晶片）', cf.qShown, true);
check(`問句的字（${cf.qText}）`, cf.qText, '進場前看到的確認');
check('確認晶片列出現在判定的那一刻', cf.wrapShown, true);
check('🔴 錨點加了門檻之後沒有被靜默截斷'
  + `（scrollWidth ${cf.anchorScroll} ≤ clientWidth ${cf.anchorClient}）`, cf.anchorTrunc, false);
checkTruthy(`🔴 面板往上長之後整個還在視窗內（top=${cf.panelTop}/${cf.winH}）`,
  cf.panelTop !== null && cf.panelTop >= 0);

// 🔴 **窄螢幕掃一遍，不要只量設計寬度。** 390 量到的「沒截斷」只對 390 ——
//    而 375（SE / mini）在很多手裡。這一行是 nowrap + ellipsis，不夠寬時
//    會靜默吃掉尾巴（「非接受門檻 6,856.00」整段消失）而版面毫無異狀。
//    ⚠️ 量的是**字的真實寬度**（量一份複製品），不是 `scrollWidth` ——
//       `scrollWidth` 的下界就是 `clientWidth`，「相等」只證明塞得下，
//       看不出剩多少餘裕，所以也看不出下一個寬度會不會爆。
//    📏 實測（2026-12-11，字寬固定 312.3px）：360→餘裕 13.7、375→28.7、
//       390→43.7、430→83.7。**地板大約在視窗 346px** —— 再窄就會吃掉
//       「非接受門檻」整段。320px 的老機不在掃描裡（這個 app 的版面本來
//       就不支援它），所以那個寬度不是回歸，是本來就超出範圍。
const widthSweep = [];
for (const w of [360, 375, 390, 430]) {
  await page.setViewportSize({ width: w, height: 700 });
  await page.waitForTimeout(120);
  widthSweep.push(await page.evaluate((vw) => {
    const a = document.getElementById('wjAnchor');
    if (!a || a.hidden || !a.textContent.trim()) return { w: vw, measured: false };
    const probe = document.createElement('span');
    const cs = getComputedStyle(a);
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;'
      + `font:${cs.font};letter-spacing:${cs.letterSpacing}`;
    probe.textContent = a.textContent;
    document.body.appendChild(probe);
    const textW = probe.getBoundingClientRect().width;
    probe.remove();
    return {
      w: vw, measured: true,
      client: a.clientWidth, textW: Math.round(textW * 10) / 10,
      slack: Math.round((a.clientWidth - textW) * 10) / 10,
      chipOverflow: [...document.querySelectorAll('#wjConfirm .tp-chip')]
        .some((c) => c.scrollWidth > c.clientWidth),
    };
  }, w));
}
await page.setViewportSize({ width: 390, height: 700 });   // 後面的斷言靠它
await page.waitForTimeout(120);
widthSweep.forEach((m) => {
  // 🔴 量不到 ＝ 失敗，不是「沒有截斷」。空字串配一句好消息是這一輪踩過的坑。
  checkTruthy(`${m.w}px：量到了錨點的字`, m.measured);
  if (!m.measured) return;
  checkTruthy(`🔴 ${m.w}px：錨點沒被截斷（字 ${m.textW} ≤ 可用 ${m.client}，餘裕 ${m.slack}）`,
    m.textW <= m.client);
  check(`🔴 ${m.w}px：三顆確認晶片沒有溢出自己的框`, m.chipOverflow, false);
});
// 🔴 **晶片要掃到 320px，錨點那一行不用。** 兩者的失敗形狀不同：錨點是
//    nowrap + ellipsis（靜默吃尾巴，地板 ~346px，320 本來就超出範圍），
//    晶片是 flex row（溢出會把最後一顆切掉）。上面那個掃描因此只到 360。
// 📏 2026-12-19 量到的事實，也是「不縮寫方法論原文」這個決定的依據：
//    `.wj-confirm .tp-chip` 寫 `flex:1 1 0` 看起來像硬切三等分，但
//    `.tp-chip` **沒有** `min-width:0`，所以 flex 的自動最小尺寸把每顆撐在
//    自己的 nowrap 字寬上 —— `Non-Acceptance Protocol`（129.9px）照樣排得下。
//    ⚠️ 第一次量錯過一次：量的是佔位字元 `'x'` 的晶片，得到 91/91/91，
//       於是以為塞不下。**量的必須是真的字。**
{
  await page.setViewportSize({ width: 320, height: 760 });
  await page.waitForTimeout(150);
  const narrowChips = await page.evaluate(() => {
    const wrap = document.getElementById('wjConfirm');
    const chips = [...wrap.querySelectorAll('.tp-chip')];
    if (chips.length === 0) return { measured: false };
    const rows = new Set(chips.map((c) => Math.round(c.getBoundingClientRect().top)));
    return {
      measured: true,
      wrapW: Math.round(wrap.getBoundingClientRect().width),
      viewW: document.documentElement.clientWidth,
      chipW: chips.map((c) => Math.round(c.getBoundingClientRect().width)),
      overflow: chips.map((c) => c.scrollWidth > c.clientWidth),
      rows: rows.size,
      // 🔴 **量的是視窗右緣，不是容器右緣。** 反向驗證（過長標籤）量到
      //    「容器 463 / 視窗 320」—— 晶片把容器本身撐寬了，於是拿容器當尺的
      //    版本永遠不會紅：被量的東西自己會移動那把尺。
      //    （CLAUDE.md「把閘門量在證據來源以外的地方」的同一種形狀。）
      past: chips.some((c) => Math.round(c.getBoundingClientRect().right)
        > document.documentElement.clientWidth + 1),
    };
  });
  await page.setViewportSize({ width: 390, height: 700 });
  await page.waitForTimeout(120);
  // 🔴 量不到 ＝ 失敗。空陣列配一句好消息是本檔開頭記過的坑。
  checkTruthy('320px：量到了三顆確認晶片', narrowChips.measured);
  if (narrowChips.measured) {
    check(`🔴 320px：沒有一顆溢出自己的框（寬 ${narrowChips.chipW.join('/')}`
      + ` / 容器 ${narrowChips.wrapW} / 視窗 ${narrowChips.viewW}）`,
    narrowChips.overflow, [false, false, false]);
    check('🔴 320px：也沒有一顆被推到視窗右緣之外', narrowChips.past, false);
    // 🔴 容器自己也不准撐破視窗 —— 容器一旦跟著晶片長寬，上面那條就瞎了。
    checkTruthy(`🔴 320px：那一列本身沒有撐破視窗（${narrowChips.wrapW} ≤ ${narrowChips.viewW}）`,
      narrowChips.wrapW <= narrowChips.viewW);
    check(`🔴 320px：三顆仍然排成一排（排數 ${narrowChips.rows}）`, narrowChips.rows, 1);
  }
}

check('三顆確認晶片', cf.chips.map((c) => c.v),
  ['acceptance', 'non_acceptance_protocol', 'not_yet_seen']);
// 🔴 **命名規則**（founder 2026-12-19「確認晶片的命名統一」）：方法裡的
//    專有名詞用原文，不是專有名詞的用中文。第二顆以前放的是他的中文對照
//    （「非接受確認」），對照不是名字 —— 同一列上因此講了兩種語言。
// ⚠️ 連在一起的那兩條（下面）才是守得住的形狀：只釘字串，`Non-Acceptance`
//    這種縮寫照樣會過；縮寫是 TENKI 替他的方法重新命名，不是排版問題。
check('用的是他自己方法論的詞，不是改寫的白話', cf.chips.map((c) => c.t),
  ['Acceptance', 'Non-Acceptance Protocol', '還沒看到']);
check('🔴 第二顆是方法論的完整原文，不是縮寫、也不是中文對照',
  cf.chips[1] ? cf.chips[1].t : null, 'Non-Acceptance Protocol');
check('🔴 一開始三顆都沒選（沒答就是沒答，不預選一個）',
  cf.chips.map((c) => c.picked), [false, false, false]);
cf.chips.forEach((c) => {
  check(`確認晶片「${c.t}」沒被遮住（命中 ${c.hit}）`, c.self, true);
  check(`確認晶片「${c.t}」只有 1 行`, c.lines, 1);
});

// ── 選取 / 再按一下取消（誤觸必須收得回來）──
const pick = async (v) => {
  await page.evaluate((val) => {
    document.querySelector(`#wjConfirm .tp-chip[data-confirm-value="${val}"]`).click();
  }, v);
  await page.waitForTimeout(120);
};
await pick('not_yet_seen');
const afterPick = await page.evaluate(() => ({
  picked: [...document.querySelectorAll('#wjConfirm .tp-chip')]
    .map((c) => c.classList.contains('picked')),
  onSess: typeof sess !== 'undefined' && sess ? sess.fbdConfirmation : null,
  // 離開 App 下單再回來靠的是這張跨頁快照。
  marker: (() => {
    try { return JSON.parse(localStorage.getItem('tenki.v6.activeDecision.v1')); }
    catch (e) { return null; }
  })(),
}));
check('選「還沒看到」只亮那一顆', afterPick.picked, [false, false, true]);
check('選取進了 sess', afterPick.onSess, 'not_yet_seen');
checkTruthy('🔴 選取進了跨頁快照（離開 App 下單再回來，選到的那顆還在）',
  afterPick.marker && afterPick.marker.fbdConfirmation === 'not_yet_seen');
checkTruthy('🔴 寫快照沒把同標的計數洗掉（用 syncActiveDecision 不是 writeActiveDecision）',
  afterPick.marker && typeof afterPick.marker.sameSymbolUpdates === 'number'
  && afterPick.marker.sameSymbolUpdates === 1);
await pick('not_yet_seen');
const afterUnpick = await page.evaluate(() => ({
  picked: [...document.querySelectorAll('#wjConfirm .tp-chip')]
    .map((c) => c.classList.contains('picked')),
  onSess: typeof sess !== 'undefined' && sess ? sess.fbdConfirmation : null,
}));
check('🔴 再按一下取消（誤觸收得回來）', afterUnpick.picked, [false, false, false]);
check('🔴 取消之後 sess 上是空的，不是留著上一個值', afterUnpick.onSess, null);

// ── 🔴 沒答 → 紀錄上整個欄位不存在（不是 null，更不是補一個 not_yet_seen）──
// 這一段在真的判定之前先用那支真函式驗一次，然後把 store 還原。
// 判定之後頁面會導去 /decision-alert/，那邊沒有 saveV6Outcome 可以問。
const absent = await page.evaluate(() => {
  const KEY = 'tenki.alert.outcomes.v1';
  const before = localStorage.getItem(KEY);
  window.saveV6Outcome(
    { watch: true, name: 'ES1!', symbol: 'ES1!', templateId: 'MANCINI_FBD', marks: 0, events: [] },
    'judged_stood_down',
  );
  const r = (JSON.parse(localStorage.getItem(KEY)) || []).slice(-1)[0] || {};
  const out = {
    hasKey: Object.prototype.hasOwnProperty.call(r, 'fbdConfirmation'),
    // 刀 1 同一條紀律，而它的預設值更貴：補 'no_elevator' 等於讓紀錄說
    // 「他說沒有急跌卻還是進場了」—— 他方法論裡最嚴重的那句指控。
    hasFlushKey: Object.prototype.hasOwnProperty.call(r, 'flushShape'),
    // 守望但沒有錨點 → `null`（有這個概念、沒有這個數字），不是整個欄位不見。
    hasAnchorKey: Object.prototype.hasOwnProperty.call(r, 'anchorPrice'),
    anchor: r.anchorPrice,
  };
  if (before === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, before);
  return out;
});
check('🔴 沒答 → 紀錄上沒有 fbdConfirmation 這一欄', absent.hasKey, false);
check('🔴 沒答 → 紀錄上沒有 flushShape 這一欄（不是 null、更不是 no_elevator）',
  absent.hasFlushKey, false);
check('🔴 守望模式一定有 anchorPrice 這一欄（分得出「沒有錨點概念」）', absent.hasAnchorKey, true);
check('🔴 守望但快訊沒帶價位 → null，不是整個欄位不見', absent.anchor, null);

// ── 🔴 確認**不擋**判定：選了「還沒看到」兩顆判定鍵照樣按得下去 ──
// TENKI 不看價格，也不替他的交易打分 —— 它記錄，不禁止。擋下去就從
// 「他的日誌」變成「執行許可」，那是 compliance 紅線。
await pick('not_yet_seen');
const notGated = await page.evaluate(() => [...document.querySelectorAll('#watchJudge .wj-btn:not([hidden])')]
  .map((b) => {
    const r = b.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      t: b.textContent, disabled: b.disabled,
      clickable: b.contains(hit) || b === hit,
      hit: hit ? (hit.id || hit.className || hit.tagName) : 'null',
    };
  }));
check('🔴 選了「還沒看到」之後出口還是那兩個（沒有多長出逃生門）', notGated.length, 2);
notGated.forEach((b) => {
  check(`🔴 選了「還沒看到」，判定鍵「${b.t}」仍然 enabled`, b.disabled, false);
  check(`🔴 選了「還沒看到」，判定鍵「${b.t}」仍然點得到（命中 ${b.hit}）`, b.clickable, true);
});

await page.evaluate(() => window.judgeWatch('stood_down'));
// 判定完會導回 /decision-alert/#result 看收束頁 —— 等它真的到（輪詢終值特徵，
// 不是輪詢「某個東西還不存在」）。
let returned = true;
try {
  await page.waitForFunction(
    () => location.pathname.indexOf('/decision-alert') === 0
      && document.getElementById('resultSheet')
      && document.getElementById('resultSheet').className.indexOf('show') !== -1,
    null, { timeout: 12000 },
  );
} catch (e) { returned = false; }
checkTruthy('🔴 判定完回到 /decision-alert/ 並開出收束頁', returned);

const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')).slice(-1)[0]);
check('判定不成立寫成 judged_stood_down', rec.outcomeTag, 'judged_stood_down');
// 🔴 兩套 id 的翻譯：engine 的 FBD → v6 的 MANCINI_FBD。
// PLAYBOOK：凡是有 `|| fallback` 的欄位都要有一條斷言確認**沒有掉進 fallback**。
check('🔴 template id 翻對了（沒掉進 fallback）', rec.templateId, 'MANCINI_FBD');
checkTruthy('紀錄帶著來源快訊 id（join key）', !!rec.originAlertId);
// §8：決策期間收到的同標的快訊，數字要真的走到紀錄裡（不是 null、更不是 0）。
check('🔴 同標的更新的真數字進了紀錄', rec.sameSymbolUpdates, 1);
check('紀錄認得自己是快訊決策', rec.source, 'alert');
// ── 結果軸（規格 §9b ①）──
// 🔴 「判定不成立」與「沒有進場」描述的是同一件事 —— 結果要**推導**出來，
// 不得再問一次。兩個都問會讓使用者答出「判定不成立」＋「達到目標」這種
// 自相矛盾、而且會污染節奏計數的紀錄。
check('🔴 判定不成立 → tradeResult 推導成 no_entry', rec.tradeResult, 'no_entry');
check('🔴 而且這條路不問結果（區塊隱藏）',
  await page.evaluate(() => document.getElementById('resultTradeWrap').hasAttribute('hidden')), true);
check('紀錄標上語意版本', rec.judgmentSchema, 'structure_watch_v1');
// ── 進場前的確認（§7 step 3）──
check('🔴 答了的確認真的寫進紀錄', rec.fbdConfirmation, 'not_yet_seen');
// ── 刀 1：到達時的那一波是什麼形狀（規劃 §2）──
// 🔴 這一條走完了整條鏈：抵達面板點的那一顆 → 交棒信物 → sess → 跨頁快照
//    → 一次重載 → 判定 → 紀錄。中間漏任何一段，這裡就是 undefined。
check('🔴 刀 1 的答案走完整條鏈進了紀錄', rec.flushShape, 'no_elevator');
// 🔴 「不是急跌」＋這一筆**不得**被標成矛盾、也不得被扣紀律 ——
//    規劃 §2 與契約末段的 docblock 都說它是完全說得通的回報。
checkTruthy('🔴 flushShape 沒有讓這一筆長出任何評價欄位',
  !Object.keys(rec).some((k) => /flushGrade|flushScore|setupQuality|flushAligned/.test(k)));
// 🔴 以前錨點只活在跨頁標記裡，決策收掉就消失 —— 一筆寫著「還沒看到確認」
//    的紀錄，事後沒人說得出那是哪一條價位。
check('🔴 守望的那條價位進了紀錄（以前收掉就消失）', rec.anchorPrice, 6851);
check('🔴 「還沒看到」＋「不成立·我不做」算紀律（§7 step 7 無觸發 → 不交易）',
  await page.evaluate((t) => window.TENKI_OUTCOME.isDisciplined(t), rec.outcomeTag), true);
checkTruthy('這筆算紀律', await page.evaluate((t) => window.TENKI_OUTCOME.isDisciplined(t), rec.outcomeTag));

// 🔴 一筆決策只能有一筆紀錄。
// 收束頁的收尾本來會 push 一筆，而計時器那邊已經寫過了 —— 直接重用會**存兩份**，
// 紀律統計立刻失真。這是整段回程最容易靜默壞掉的地方。
//
// ⚠️ **一定要真的按下收尾鍵再數。** 第一版只是「開了收束頁就去數」——
// 而 finalizeResult 只有在使用者按下去才跑，所以把就地更新整個拿掉、
// 讓它每次都 push，那條斷言**照樣綠**。是一條死斷言，實測抓到的。
// 順便選一個反思晶片，確保 contextTag 這條真的會走到寫入。
await page.evaluate(() => {
  const chip = document.querySelector('#resultReflect .result-chip');
  if (chip) chip.click();
});
await page.waitForTimeout(200);
await page.evaluate(() => document.getElementById('btnResultSave').click());
await page.waitForTimeout(400);
const store = await page.evaluate(() => JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')) || []);
checkTruthy('反思晶片補上的 contextTag 有寫進那一筆',
  store.length === 1 && !!store[0].contextTag);
check('🔴 一筆決策只留一筆紀錄（回程不得再寫一次）', store.length, 1);
check('🔴 回程票讀完就刪', await page.evaluate(() => localStorage.getItem('tenki.alert.return.v1')), null);
// 🔴 決策結束了，「進行中」標記一定要消失 —— 留著就會靜默吃掉之後每一則快訊。
// ⚠️ 這一筆是快訊決策，收束時會 location.href 回程；標記必須在導頁**之前**清掉，
// 導頁之後 /v3/ 那一頁就沒有機會再清了。
check('🔴 決策收束後「進行中」標記已清除',
  await page.evaluate((k) => localStorage.getItem(k), 'tenki.v6.activeDecision.v1'), null);

// 收束頁上的事實要對得起紀錄
const sheet = await page.evaluate(() => ({
  head: (document.getElementById('resultHead') || {}).textContent,
  outcome: (document.getElementById('resultOutcome') || {}).textContent,
  recap: (document.getElementById('resultRecapList') || {}).textContent,
}));
checkTruthy(`收束頁標題帶著標的（${sheet.head}）`, (sheet.head || '').includes('ES1!'));
checkTruthy(`收束頁說得出判定（${sheet.outcome}）`, !!(sheet.outcome || '').trim());
// 同標的更新現在有真數字了（§8 的跨頁標記記的），收束頁要說得出來。
// ⚠️ 但「0 次」仍然是紅線：那是「有在數而且真的沒有」與「不知道」被混成同一句話
// 的老傷 —— 不知道時 renderRecap 必須整列不出現。
//
// 🔴 這兩條原本是拿整段 textContent 比 `/同標的更新：1 次/`。2026-09-05 收束頁
// 改成欄位表（標籤與值各自一個 span，中間沒有冒號了），第一條當場紅 ——
// **而第二條變成永遠綠的死斷言**：冒號不存在，`同標的更新：0 次` 再也不可能 match，
// 就算真的印出 0 次它也抓不到。一條紅的旁邊常常站著一條默默失效的，要一起看。
// 改成問**結構**（依標籤找到那一列，讀它的值），呈現再變也不會誤判。
const sameSymRow = await page.evaluate(() => {
  const row = [...document.querySelectorAll('#resultRecapList .result-recap-row')]
    .find((r) => r.querySelector('.rc-label')?.textContent === '同標的更新');
  return row ? (row.querySelector('.rc-value')?.textContent ?? '').trim() : null;
});
check('🔴 收束頁印出真的同標的更新次數（不是留白、也不是 0）', sameSymRow, '1 次');
check('🔴 收束頁不得印「同標的更新：0 次」（不知道就別說否定）', sameSymRow === '0 次', false);

checkTruthy('收束頁的 recap 說得出離開次數（v6 記的欄位接上了）',
  /離開|沒有離開/.test(sheet.recap || ''));

// 🔴 收束頁不得出現任何**內部 id**。
// 2026-09-09 founder 實走截圖：標題與軌跡表都印著 `ES1! · MANCINI_FBD` ——
// 而同一筆紀錄在 /v3/ 的 Session 詳情印的是 `ES1! · Mancini FBD`。
// 根因：回程票那條路 `tplName: rec.templateId`，**拿 id 當名字**。
//
// ⚠️ 這一頁本來就有一條「MODE_2 不得出現在任何 user-facing 文字裡」，
// 但它只掃**模板選單**。同一條紅線在收束頁沒有人守，所以漏了一年。
// 判準改成**形狀**而不是列舉某幾個 id：內部 key 一律是 `大寫_大寫`，
// 顯示名一律不是。這樣新增模板不用回來改斷言。
const sheetText = await page.evaluate(() => {
  const n = document.getElementById('resultSheet');
  return n ? n.innerText : '';
});
const leakedIds = (sheetText.match(/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/g) || []);
check('🔴 收束頁不得出現內部 template id（大寫_大寫）', leakedIds, []);
checkTruthy(`收束頁真的有字可掃（${sheetText.length} 字，0 就是死斷言）`, sheetText.length > 40);
checkTruthy(`收束頁印的是顯示名（${sheet.head}）`, /Mancini FBD/.test(sheet.head || ''));

// 🔴 可動層琥珀在收束頁上只准給**會改變狀態**的東西。
// founder 2026-09-08 把規則從「可點就上琥珀」收窄成「只給會改變狀態的，導航不算」，
// 但那一輪只掃了 Lab。2026-09-09 實走截圖顯示這一頁**剛好相反**：
//   `查看決策紀錄`（導航）實心琥珀、`紀律近況 › `（導航）琥珀字，
//   而三顆自評晶片（**會把 contextTag 寫進這一筆紀錄**）是中性／青。
//
// ⚠️ 「會不會改變狀態」機器判斷不出來，所以這條不假裝偵測 ——
// 它要求**把決定寫成名單**：穿琥珀的節點集合必須恰好等於下面列舉的那些。
// 新增一個琥珀用法就會紅，逼下一個人回來說明它改變了什麼。
// 這比一條「只出現在可點元素上」誠實：那條在這一頁全程綠著，
// 因為兩顆導航按鈕當然都可點。
const amberNodes = await page.evaluate(() => {
  // ⚠️ 比對 **RGB 三元組**，不是整個字串：外框式的琥珀寫成
  // `rgba(255,160,40,0.32)`，填色式寫成 `rgb(255,160,40)`。
  // 第一版拿整串比，於是只抓到 1 個節點 —— 那種漏抓會讓斷言看起來很嚴格、
  // 實際上只守到填色那一半。
  const isAmber = (v) => {
    const m = (v || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!m) return false;
    if (+m[1] !== 255 || +m[2] !== 160 || +m[3] !== 40) return false;
    // 全透明的宣告不算「畫面上有琥珀」
    const a = (v.match(/,\s*([\d.]+)\s*\)$/) || [])[1];
    return a === undefined || Number(a) > 0.05;
  };
  const out = [];
  document.querySelectorAll('#resultSheet *').forEach((n) => {
    const cs = getComputedStyle(n);
    if (cs.visibility === 'hidden' || cs.display === 'none') return;
    const r = n.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    if ([cs.color, cs.backgroundColor, cs.borderTopColor].some(isAmber)) {
      // 只取第一個 class token —— 選中態是 `result-chip sel`，
      // 不正規化的話名單就要同時列舉兩種寫法，那是在守樣式而不是守規則。
      out.push(String(n.className || n.id || n.tagName).split(' ')[0]);
    }
  });
  return out;
});
// 收束頁上唯一會改變狀態的是三顆自評晶片（寫 contextTag）。
check('🔴 收束頁的琥珀只給會改變狀態的（三顆自評晶片）',
  [...new Set(amberNodes)].sort(), ['result-chip']);
checkTruthy(`真的掃到琥珀節點（${amberNodes.length} 個，0 個就是死斷言）`, amberNodes.length >= 3);

// Session 頁：逐欄看那一列長什麼樣（PLAYBOOK：不要只看彙總數字）
await page.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(
  () => document.querySelector('#sessionList > *') !== null, null, { timeout: 15000 },
).catch(() => {});
const row = await page.evaluate(() => {
  const el = document.querySelector('#sessionList > *');
  return el ? el.textContent.replace(/\s+/g, ' ').trim() : null;
});
checkTruthy(`Session 列畫得出來（${row}）`, !!row);
checkTruthy('Session 列說得出這是快訊決策', row && row.includes('快訊決策'));
check('🔴 Session 列不得出現否定的 readiness（守望沒有這個量）',
  /未達|未進入/.test(row || ''), false);

// ═══════════════════════════════════════════════
// 結果三選一（規格 §9b）—— 走「判定成立並進場」那條路
//
// 🔴 為什麼另開一段而不是在上面那條鏈裡做：上面走的是 `stood_down`，
// 那條路**刻意不問結果**。要驗晶片就必須有一筆 `judged_entered`。
// 這裡種一筆紀錄 + 一張回程票，然後走**真實入口**
// （acceptReturnTicket → openResult → saveOutcome），不是直接呼叫內部函式。
//
// 🔴 最關鍵的是「取消選取回到 pending 而不是 null」那條：null 會讓這筆交易
// 從當日計數裡整個消失（額度永遠用不完、面板照樣彈），而畫面上完全看不出來。
// ═══════════════════════════════════════════════
console.log('\n── 結果三選一（進場路徑）──');
{
  const ENTERED_TS = Date.now() - 5 * 60 * 1000;
  const SEED = {
    symbol: 'ES1!', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
    contextTag: null, judgmentSchema: 'structure_watch_v1',
    awayCount: 0, awayMs: 0, durationSec: 420, ts: ENTERED_TS, source: 'alert',
  };

  /**
   * 開一次收束頁（判定成立並進場那一筆）。
   *
   * ⚠️ 每一輪都**先回 /v3/ 再跨頁進來** —— 兩個理由，兩個都踩過：
   *   1. `goto` 到「只有 hash 不同」或「完全相同」的 URL 是 same-document
   *      navigation，文件不會重載 → 回程票不會被消費 → 晶片一顆都不長，
   *      而畫面看起來沒壞。
   *   2. 反過來，已經跨頁載入之後再補一個 `reload()` 也會壞：票在第一次載入
   *      就被消費掉了（讀完即刪），重載等於開一張沒有票的收束頁。
   * 先離開再回來就沒有這兩個坑，而且這正是真實動線（使用者從 /v3/ 判定完回來）。
   */
  async function openEnteredResult(seedStore) {
    await page.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(600);
    await page.evaluate(({ store, ts }) => {
      if (store) localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(store));
      localStorage.setItem('tenki.alert.return.v1', JSON.stringify({ ts, at: Date.now() }));
    }, { store: seedStore || null, ts: ENTERED_TS });
    await page.goto(`${base}/decision-alert/#result`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
  }

  await openEnteredResult([SEED]);

  const shown = await page.evaluate(() => ({
    // 🔴 問「有沒有 hidden」是假綠：這個區塊在 HTML 裡本來就沒有 hidden 屬性，
    //    所以 openResult 根本沒跑時它照樣讀成「可見」。改問真正的證據 ——
    //    收束頁有沒有開，以及晶片有沒有長出來。
    sheetOpen: document.getElementById('resultSheet').className.includes('show')
      || document.getElementById('resultSheet').className.includes('reveal'),
    hidden: document.getElementById('resultTradeWrap').hasAttribute('hidden'),
    chips: [...document.querySelectorAll('#resultTrade .result-chip')].map((c) => c.textContent),
    selected: document.querySelectorAll('#resultTrade .result-chip.sel').length,
  }));
  checkTruthy('收束頁真的開起來了（0 顆晶片就是死斷言）', shown.sheetOpen && shown.chips.length === 3);
  check('🔴 判定成立並進場 → 才問結果', shown.hidden, false);
  check('三選一，而且用的是合規文案（不得出現自然的交易詞彙）',
    shown.chips, ['達到目標', '觸及保護價', '打平出場']);
  // 🔴 預設不選取 ＝「還沒有結果」。逼使用者選一個會拿到捏造的資料，
  // 而捏造的資料比沒有更糟（CLAUDE.md：量不到就回 null，不要填合理的預設值）。
  check('🔴 預設一顆都不選（「還沒有結果」是正常狀態）', shown.selected, 0);

  // ── ✅ founder 2026-10-29「不要 modal」那條裁決的形狀守門 ──
  // 🔴 問**形狀**不問 id（PLAYBOOK：按 id 問的守門，換個 id 就繞過去）。
  //    這一組不驗任何新行為 —— 它驗的是「這張頁沒有變成一個必須先答的層」，
  //    而那是上面「預設不選 → pending」那條之所以有意義的前提。
  const noModal = await page.evaluate(() => {
    const sheet = document.getElementById('resultSheet');
    const close = document.getElementById('btnResultSave');
    const cs = getComputedStyle(close);
    return {
      // 自己是不是 modal，以及裡面有沒有長出一個 modal
      dialogish: (sheet.matches('[aria-modal], [role="dialog"], [role="alertdialog"]') ? 1 : 0)
        + sheet.querySelectorAll('[aria-modal], [role="dialog"], [role="alertdialog"]').length,
      // 「可以不答就走」—— 關閉鍵在一顆都沒選的狀態下必須真的按得到。
      // 三個都要問：disabled 屬性、aria-disabled、以及被 CSS 擋掉點擊。
      closeBlocked: close.disabled
        || close.getAttribute('aria-disabled') === 'true'
        || cs.pointerEvents === 'none',
      // 沒有這句註記，三顆晶片讀起來就是必填 —— 量的是**使用者讀到的字**，
      // 不是某個節點存在（同 PLAYBOOK 對文案守門的規則）。
      saysOptional: /還沒有結果也可以/.test(
        document.getElementById('resultTradeWrap').textContent),
    };
  });
  check('🔴 收束頁不是、也不含任何 modal（aria-modal / role=dialog）', noModal.dialogish, 0);
  check('🔴 一顆都沒選時「關閉」真的按得到（可以不答就走）', noModal.closeBlocked, false);
  check('🔴 文案自己說得出「還沒有結果也可以」', noModal.saysOptional, true);

  // 🔴 一顆都不選就收尾 → 值必須是 `pending`，**不是 null**。
  // null 會讓這筆交易從當日計數裡整個消失：額度永遠用不完、面板照樣彈，
  // 而畫面上完全看不出異狀。這是整個階段 A 最重要的一條。
  await page.evaluate(() => document.getElementById('btnResultSave').click());
  await page.waitForTimeout(400);
  const untouched = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0]);
  check('🔴 一顆都不選 → tradeResult 是 pending（不是 null）', untouched.tradeResult, 'pending');

  // 選一顆 → 值要落地（走的是 saveOutcome 的**就地更新**分支）。
  await openEnteredResult();
  await page.evaluate(() => document.querySelectorAll('#resultTrade .result-chip')[1].click());
  await page.waitForTimeout(150);
  check('選中的是第二顆', await page.evaluate(() =>
    [...document.querySelectorAll('#resultTrade .result-chip')].findIndex((c) => c.classList.contains('sel'))), 1);
  await page.evaluate(() => document.getElementById('btnResultSave').click());
  await page.waitForTimeout(400);
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')));
  // 🔴 這一條守的是 saveOutcome 的就地更新分支：收束頁只補「這一頁真的產生的
  // 欄位」，漏掉 tradeResult 的話使用者選的結果會被靜默丟掉 —— 而晶片仍然亮著、
  // 存檔仍然成功，畫面上完全正常。
  check('🔴 選的結果有寫進那一筆（就地更新不得漏欄位）', saved[0].tradeResult, 'stopped_out');
  check('一筆決策仍然只留一筆紀錄', saved.length, 1);
  checkTruthy('結果沒有改變紀律判定', await page.evaluate((t) =>
    window.TENKI_OUTCOME.isDisciplined(t), saved[0].outcomeTag));
  check('就地更新的是同一筆（ts 沒變 ＝ 沒有被 push 成第二筆）', saved[0].ts, ENTERED_TS);

  // 再次點同一顆 ＝ 取消選取 → 必須回到 pending。
  await openEnteredResult();
  await page.evaluate(() => document.querySelectorAll('#resultTrade .result-chip')[0].click());
  await page.waitForTimeout(120);
  await page.evaluate(() => document.querySelectorAll('#resultTrade .result-chip')[0].click());
  await page.waitForTimeout(120);
  await page.evaluate(() => document.getElementById('btnResultSave').click());
  await page.waitForTimeout(400);
  const cleared = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0]);
  check('🔴 取消選取回到 pending，不是 null（交易發生過，只是結果未知）',
    cleared.tradeResult, 'pending');

  // ── 「我剛下單了」（規格 §7 第 3 項）──
  //
  // 🔴 在此之前，一筆**從一開始就判定成立並進場**的紀錄沒有任何路徑拿得到
  //    進場時刻（Session 詳情那題只問「後來才改判定」那條路）。這組守那個洞。
  // 🔴 最要緊的一條是「它真的寫進 store」—— `saveOutcome` 的就地更新分支
  //    已經靜默丟掉過一個欄位（tradeResult，註解自己記著），而丟掉的時候
  //    畫面完全正常：按鈕亮著、存檔成功、沒有任何錯誤。
  await openEnteredResult([SEED]);
  const enteredUi = await page.evaluate(() => {
    const wrap = document.getElementById('resultEnteredWrap');
    const btn = document.getElementById('resultEnteredBtn');
    return {
      wrapHidden: wrap ? wrap.hasAttribute('hidden') : null,
      label: btn ? btn.textContent : '(缺下單鍵)',
      marked: btn ? btn.classList.contains('sel') : null,
    };
  });
  check('🔴 判定成立並進場 → 「我剛下單了」在', enteredUi.wrapHidden, false);
  check('預設沒有標記（略過是正常狀態）', enteredUi.marked, false);
  checkTruthy(`按鈕講的是「現在」（${enteredUi.label}）`, /剛下單/.test(enteredUi.label));

  const beforePress = Date.now();
  await page.evaluate(() => document.getElementById('resultEnteredBtn').click());
  await page.waitForTimeout(150);
  await page.evaluate(() => document.getElementById('btnResultSave').click());
  await page.waitForTimeout(400);
  const pressed = await page.evaluate(() => JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0]);
  // 🔴 這一條守的是 RECAP_OWNED_FIELDS：少了 'enteredAt' 這一項，使用者按了
  //    按鈕、看到打勾、存檔成功，而欄位從來沒有落地。
  checkTruthy(`🔴 下單時刻真的寫進那一筆（${pressed.enteredAt}）`,
    typeof pressed.enteredAt === 'number'
      && pressed.enteredAt >= beforePress && pressed.enteredAt <= Date.now());
  // 🔴 來源標記不得漏：這一條跟 Session 詳情那題的 'reported' **不可混算**。
  check('🔴 來源標記成 observed（跟補填的 reported 不可混算）', pressed.enteredAtSource, 'observed');
  check('一筆決策仍然只留一筆紀錄', 
    await page.evaluate(() => JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')).length), 1);
  check('沒有動到結果', pressed.tradeResult, 'pending');

  // 按鈕的樣子要反映**紀錄現在的狀態**，不是「這次開頁按過沒」。
  await openEnteredResult();
  const reopened = await page.evaluate(() => {
    const btn = document.getElementById('resultEnteredBtn');
    return { marked: btn ? btn.classList.contains('sel') : null, label: btn ? btn.textContent : '' };
  });
  check('🔴 重開收束頁，已標過的那一筆顯示成已標過', reopened.marked, true);
  checkTruthy(`而且字也跟著（${reopened.label}）`, /已記下/.test(reopened.label));

  // 再按一次 ＝ 收回去，時間與來源都要消失。
  await page.evaluate(() => document.getElementById('resultEnteredBtn').click());
  await page.waitForTimeout(150);
  await page.evaluate(() => document.getElementById('btnResultSave').click());
  await page.waitForTimeout(400);
  const undone = await page.evaluate(() => JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0]);
  // 🔴 留著來源的話，紀錄會同時說「我沒說我下單了」跟「那是量到的」。
  check('🔴 收回去時間消失', undone.enteredAt, null);
  check('🔴 收回去來源也消失（不是留著一個孤兒標記）', undone.enteredAtSource, null);

  // 判定不成立那條路不問下單 —— 沒有要下的單。
  {
    const STOOD = Date.now() - 4000;
    await page.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(600);
    await page.evaluate((ts) => {
      localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([{
        symbol: 'NVDA', templateId: 'MANCINI_FBD', outcomeTag: 'judged_stood_down',
        judgmentSchema: 'structure_watch_v1', durationSec: 60, marks: 0, events: [],
        ts, source: 'alert', tradeResult: 'no_entry',
      }]));
      localStorage.setItem('tenki.alert.return.v1', JSON.stringify({ ts, at: Date.now() }));
    }, STOOD);
    await page.goto(`${base}/decision-alert/#result`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
    const stood = await page.evaluate(() => {
      const wrap = document.getElementById('resultEnteredWrap');
      return wrap ? wrap.hasAttribute('hidden') : null;
    });
    check('🔴 判定不成立 → 不問下單（沒有要下的單）', stood, true);

    // 🔴 那個閘是**兩行**，上面那條只釘住其中一半：
    //      renderEnteredNow(asksTrade);                   ← listener
    //      toggleHidden(el.resultEnteredWrap, asksTrade); ← 可見性（上面那條守的）
    //    反向驗證實測：把第一行改成 `renderEnteredNow(true)` 弄紅 0 條，
    //    因為 wrap 仍然被第二行藏著。所以這裡強制點那顆藏起來的鈕 ——
    //    問的是「就算它被看見了，這條路也寫不進去」。兩條成對存在。
    await page.evaluate(() => document.getElementById('resultEnteredBtn').click());
    await page.waitForTimeout(150);
    await page.evaluate(() => document.getElementById('btnResultSave').click());
    await page.waitForTimeout(400);
    const stoodAfter = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0]);
    check('🔴 強制點那顆藏起來的鈕，判定不成立那筆也寫不進下單時刻',
      stoodAfter.enteredAt, undefined);
    check('而且判定沒有被改掉', stoodAfter.outcomeTag, 'judged_stood_down');
  }

  // 🔴 把頁面還原回 /v3/ —— 下一段吃 v6 的全域（window.nextState）。
  // 不還原的話那一段會以 `window.nextState is not a function` 整支崩掉，
  // 而錯誤訊息完全看不出是「上一段把頁面開走了」。
  await page.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
}

// ═══════════════════════════════════════════════
// 日界節奏的事實行（規格 §9b 階段 B）
//
// 🔴 這一段驗兩件不同的事：
//   1. **行為** —— 鏡射的 `resolveDayCadence` 在同一組情境下，要跟 domain 那
//      28 條 jest 斷言算出同一個答案。常數可以比字面（preview-drift 在做），
//      但 `countsAsTrade` 這類語意兩邊是不同語言，比不了原始碼，只能實跑。
//   2. **接線** —— 那句事實行真的上了畫面。「值對」與「看得見」是兩件事
//      （PLAYBOOK §3：進度環被一條 legacy CSS 整個關掉，而值全部正確）。
//
// 🔴 階段 B 刻意**不閘門**：面板照常浮出，只多一行事實。先例是 quiet window
//    的裁決（「面板仍浮出、加一行脈絡，不硬靜音」）。閘門是階段 C。
// ═══════════════════════════════════════════════
console.log('\n── 日界節奏的事實行 ──');
{
  // 🔴 **偏移用秒，不要用小時。**
  // `resolveDayCadence` 按 **ET 日**過濾，而這支 harness 任何時刻都可能被跑到 ——
  // 在 ET 午夜到凌晨 3 點之間，「2 小時前」是**昨天**，整組情境會全部回 `fresh`。
  // 2026-10-09 04:52 UTC（＝ 00:52 EDT）實際踩到：**乾淨的 main 紅 11 條**，
  // 而且那 11 條每一條的訊息都長得像產品壞了。
  // 這條 policy 不看「多久以前」，只看「是不是同一個 ET 日」＋筆數＋輸贏 ——
  // 所以秒級偏移對它跟小時級是同一件事，而秒級在任何時刻都安全。
  // ⚠️ 「昨天不算」那條**仍然要用 30 小時**（它驗的就是跨日），不要一起改。
  const H = 1000; // ＝ 1 秒（名字保留，免得下面整張表重寫；語意見上）
  // 🔴 這一組是**純函式**，`now` 是參數 —— 所以直接釘在一個固定時刻，
  //    連「現在幾點」都不問。2026-01-15 12:00 EST，永遠是 ET 的正中午。
  const FIXED_NOW = Date.UTC(2026, 0, 15, 17, 0, 0);
  // 情境表與 domain 的 jest 斷言同一組 —— 兩邊算出不同答案就是漂移。
  const CASES = [
    ['沒有紀錄 → fresh', [], 'fresh', '今天還沒有進場的紀錄'],
    ['一筆達到目標 → stop_after_win（贏停）',
      [[-2 * H, 'profit_taken']], 'stop_after_win', '今天第 1 筆 · 上一筆達到目標'],
    ['🔴 一筆未回填仍然算一筆（second_chance，不是 fresh）',
      [[-2 * H, 'pending']], 'second_chance', '今天第 1 筆 · 已收束'],
    ['兩筆都觸及保護價 → circuit_break（雙輸熔斷）',
      [[-3 * H, 'stopped_out'], [-2 * H, 'stopped_out']],
      'circuit_break', '今天 2 筆 · 兩筆都觸及保護價'],
    ['🔴 未回填 + 停損 → day_complete，不宣稱驗證不了的雙輸',
      [[-3 * H, 'pending'], [-2 * H, 'stopped_out']], 'day_complete', '今天已完成 2 筆'],
    ['🔴 no_entry 不吃額度（收手是紀律，不是交易）',
      [[-2 * H, 'no_entry'], [-1 * H, 'no_entry']], 'fresh', '今天還沒有進場的紀錄'],
    ['🔴 契約前的紀錄（沒有這一欄）不猜、不計入',
      [[-2 * H, undefined]], 'fresh', '今天還沒有進場的紀錄'],
    // ── profit protection mode：贏了那一天的三種狀態（founder 2026-12-12）──
    // 🔴 第三欄是 `runnerOutcome`。上面那條「一筆達到目標 → stop_after_win」
    //    不給第三欄，所以它同時是「**沒答**的行為逐字不變」那條迴歸守門。
    ['🔴 runner 還在跑 → holding_runner（坐著不動，這就是 profit protection mode）',
      [[-2 * H, 'profit_taken', 'still_running']],
      'holding_runner', '今天第 1 筆 · runner 還在跑'],
    ['🔴 結構失效才出 → runner_stopped（第二筆的條件之一成立）',
      [[-2 * H, 'profit_taken', 'structure_failed']],
      'runner_stopped', '今天第 1 筆 · runner 結構失效才出'],
    ['🔴 結構還在就自己出了 → 仍然 stop_after_win（規則說的是 runner 被掃出場）',
      [[-2 * H, 'profit_taken', 'cut_early']],
      'stop_after_win', '今天第 1 筆 · 上一筆達到目標'],
    ['🔴 沒留 runner → stop_after_win（沒有東西可以停損出場）',
      [[-2 * H, 'profit_taken', 'no_runner']],
      'stop_after_win', '今天第 1 筆 · 上一筆達到目標'],
  ];

  await page.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);

  for (const [name, recs, state, zh] of CASES) {
    const got = await page.evaluate(({ offsets, now }) => {
      const records = offsets.map(([off, result, runnerOutcome]) => {
        const r = { ts: now + off };
        if (result !== undefined) r.tradeResult = result;
        // ⚠️ 沒給就**整個欄位不存在** —— 「沒答」那一格要真的長得像沒答的紀錄，
        //    不是一個值為 undefined 的欄位。
        if (runnerOutcome !== undefined) r.runnerOutcome = runnerOutcome;
        return r;
      });
      const out = window.TENKI_OUTCOME.resolveDayCadence(records, now);
      return { state: out.state, zh: out.contextZh };
    }, { offsets: recs, now: FIXED_NOW });
    check(name, got, { state, zh });
  }

  // 🔴 ET 日界：昨天的不算。用一個「UTC 已經換日、ET 還沒」的時刻會驗不到
  // 真正的差別，所以直接用 30 小時前 —— 那在任何時區都是昨天。
  const yesterday = await page.evaluate(() => {
    const now = Date.now();
    return window.TENKI_OUTCOME.resolveDayCadence(
      [{ ts: now - 30 * 60 * 60 * 1000, tradeResult: 'profit_taken' }], now).state;
  });
  check('🔴 昨天的紀錄不算進今天', yesterday, 'fresh');

  // ── 接線：事實行真的在畫面上 ──
  // ⚠️ 先種紀錄再開面板 —— renderEntryDiscipline 在面板浮出時才跑。
  //
  // 🔴 這一段**刻意把階段 C 的收摺關掉**。它要驗的是「事實行渲染得出來」，
  //    而那需要面板是開著的；階段 C 預設會把贏停的快訊收摺起來（面板不自己
  //    浮出），兩段耦在一起的話這裡會測到別人的行為。
  //    收摺本身由「到了停手點就收摺」那一段完整驗。
  // ⚠️ 這一行是補上去的：原本沒有它，於是階段 C 一落地，這一段當場紅三條 ——
  //    其中一條還寫著「階段 B 不閘門」，那句話在階段 C 之後就不再成立了。
  //    教訓：斷言的文字會把當下的產品狀態寫死，下一階段要記得回來改它。
  await page.evaluate((ts) => {
    localStorage.setItem('tenki.alert.settings.v1', JSON.stringify({ cadenceCollapse: false }));
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([{
      symbol: 'NVDA', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
      judgmentSchema: 'structure_watch_v1', durationSec: 300,
      ts, source: 'alert', tradeResult: 'profit_taken',
    }]));
  }, Date.now() - 2000); // 2 秒前 —— 小時級偏移在 ET 凌晨會變成昨天（見上）
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  await page.evaluate(() => document.getElementById('btnSingle').click());
  await page.waitForTimeout(900);
  const line = await page.evaluate(() => {
    const n = document.getElementById('entryCadence');
    return { text: n ? n.textContent : null, panelOpen: document.getElementById('entrySheet').className.includes('show') };
  });
  checkTruthy('決策入口面板打開了（沒開就讀不到那一行，會是死斷言）', line.panelOpen);
  check('🔴 事實行真的上了畫面', line.text, '今天第 1 筆 · 上一筆達到目標');
  // 🔴 階段 B 不閘門 —— 贏停狀態下面板照樣浮出（quiet window 的先例）。
  // 🔴 原本寫「階段 B 不閘門」—— 階段 C 之後那句話不成立了。它現在驗的是
  // 「把收摺關掉時，贏停的快訊仍然照常浮出」，也就是那個設定真的有效。
  checkTruthy('🔴 收摺關掉時，贏停的快訊仍然照常浮出', line.panelOpen);

  // 事實行不得出現評價或指示。紅線詞與 domain 那一組同源。
  const bannedInLine = await page.evaluate(() => {
    const t = document.getElementById('entryCadence').textContent;
    return ['建議', '應該', '休息', '停手', '表現', '勝率', '獲利', '停損']
      .filter((w) => t.includes(w));
  });
  check('🔴 事實行不得評價或指示', bannedInLine, []);

  await page.evaluate(() => {
    localStorage.removeItem('tenki.alert.outcomes.v1');
    // 自己塞的設定自己清 —— 留著會讓後面每一段都在「收摺關掉」的狀態下跑。
    localStorage.removeItem('tenki.alert.settings.v1');
  });
  await page.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
}

// ═══════════════════════════════════════════════
// 結果回填（規格 §9b）—— Session 詳情是「之後可回填」的唯一入口
//
// 🔴 為什麼需要這個入口：收束頁只由一次性回程票開啟，在這之前**沒有任何
//    路徑回到一筆過去的決策**。而填寫時機的裁決（founder 2026-09-28）是
//    「收束當下問，但『還沒有結果』是預設」—— 那個裁決假設了回填可行。
//
// 🔴 這一段最重要的兩條：
//   1. 回填只動 `tradeResult`，其餘欄位逐一不變（這一頁是回填，不是重寫）。
//   2. 一筆決策仍然只留一筆紀錄（寫成 push 的話紀律統計立刻失真）。
// ═══════════════════════════════════════════════
console.log('\n── 結果回填（Session 詳情）──');
{
  const TS = Date.now() - 3000; // 3 秒前（同上：不得用小時）
  const SEED = {
    symbol: 'NVDA', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
    contextTag: '跟計畫', judgmentSchema: 'structure_watch_v1',
    reachedReadiness: null, durationSec: 540, marks: 2, events: [],
    awayCount: 1, awayMs: 45000, sameSymbolUpdates: 2,
    originAlertId: 'demo-1', ts: TS, source: 'alert', tradeResult: 'pending',
  };

  async function openDetail(store) {
    await page.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await page.evaluate((s) => {
      localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(s));
    }, store);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    await page.evaluate((ts) => window.openSessionDetail(ts), store[0].ts);
    await page.waitForTimeout(500);
  }

  await openDetail([SEED]);

  const shown = await page.evaluate(() => ({
    hidden: document.getElementById('sdBackfillCell').hasAttribute('hidden'),
    chips: [...document.querySelectorAll('#sdBackfillChips .tp-chip')].map((c) => c.textContent),
    picked: document.querySelectorAll('#sdBackfillChips .tp-chip.picked').length,
    note: document.getElementById('sdBackfillNote').textContent,
  }));
  checkTruthy('詳情表單真的開了、晶片真的長出來（0 顆就是死斷言）', shown.chips.length === 3);
  check('🔴 判定成立並進場的紀錄才有回填', shown.hidden, false);
  check('文案與收束頁同一份（共用模組，不是各寫一份）',
    shown.chips, ['達到目標', '觸及保護價', '打平出場']);
  check('未回填時一顆都不選', shown.picked, 0);
  checkTruthy('未回填時就地說出「還沒填」', shown.note.includes('還沒填'));

  // 點一顆 → 立刻落地（這一頁沒有收尾鍵，記錄不是選項）
  await page.evaluate(() => document.querySelectorAll('#sdBackfillChips .tp-chip')[0].click());
  await page.waitForTimeout(250);
  const after = await page.evaluate(() => ({
    store: JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')),
    picked: [...document.querySelectorAll('#sdBackfillChips .tp-chip')].findIndex((c) => c.classList.contains('picked')),
    note: document.getElementById('sdBackfillNote').textContent,
  }));
  check('🔴 點一顆就寫進那一筆（不必按任何收尾鍵）', after.store[0].tradeResult, 'profit_taken');
  check('畫面同步標記選中的那顆', after.picked, 0);
  check('回填完就不再說「還沒填」', after.note, '');
  check('🔴 一筆決策仍然只留一筆紀錄（回填不得 push）', after.store.length, 1);

  // 🔴 只動 tradeResult —— 這一頁是回填，不是重寫。
  const untouched = await page.evaluate((seed) => {
    const r = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0];
    const changed = Object.keys(seed).filter((k) => JSON.stringify(r[k]) !== JSON.stringify(seed[k]));
    return changed;
  }, SEED);
  check('🔴 除了 tradeResult，其他欄位逐一不變', untouched, ['tradeResult']);

  // 再點同一顆 ＝ 取消 → 回到 pending（不是 null）
  await page.evaluate(() => document.querySelectorAll('#sdBackfillChips .tp-chip')[0].click());
  await page.waitForTimeout(250);
  check('🔴 取消回到 pending，不是 null（交易發生過，只是結果未知）',
    await page.evaluate(() => JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0].tradeResult),
    'pending');

  // 判定不成立的紀錄不該出現回填（結果是推導出來的）
  await openDetail([{ ...SEED, outcomeTag: 'judged_stood_down', tradeResult: 'no_entry' }]);
  check('🔴 判定不成立的紀錄不問結果（整格隱藏）',
    await page.evaluate(() => document.getElementById('sdBackfillCell').hasAttribute('hidden')), true);

  // 回填會讓節奏狀態回溯改變 —— 這是對的，狀態是從紀錄重算的。
  await openDetail([SEED]);
  const beforeState = await page.evaluate(() =>
    window.TENKI_OUTCOME.resolveDayCadence(
      JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')), Date.now()).state);
  await page.evaluate(() => document.querySelectorAll('#sdBackfillChips .tp-chip')[0].click());
  await page.waitForTimeout(250);
  const afterState = await page.evaluate(() =>
    window.TENKI_OUTCOME.resolveDayCadence(
      JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')), Date.now()).state);
  check('回填前是 second_chance（未知 ≠ 贏）', beforeState, 'second_chance');
  check('🔴 回填後節奏狀態回溯改變成 stop_after_win', afterState, 'stop_after_win');

  await page.evaluate(() => localStorage.removeItem('tenki.alert.outcomes.v1'));
}

// ═══════════════════════════════════════════════
// 靜默理由不只一個時，要**全部**講得出來（規格 §9b ②）
//
// 🔴 改寫前 `evaluateDelivery` 是早退 + 單一 `reason` 字串：兩個理由同時成立
//    （決策進行中 ＋ Strain）時，事件鏈只印其中一個，使用者會學到錯的規則
//    （「是因為我在 Strain」），而真正攔住那則快訊的是另一件事。
//
// ⚠️ 刻意**不**為測試把 `evaluateDelivery` 掛到 window（那支檔是封閉 IIFE，
//    什麼都不外露）。改從使用者真正看得到的地方驗：事件鏈那一行。
//    這也順便守住「值對 ≠ 看得見」。
// ⚠️ 必須先確認真的有**兩個**條件成立 —— 只有一個的話，下面那條看不出差別，
//    會是一條死斷言。
// ═══════════════════════════════════════════════
console.log('\n── 靜默理由要講全部 ──');
{
  await page.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);

  // 同時造出「決策進行中」（跨頁標記，**不同標的**才不會走 session_update）
  // 與「Strain 狀態」（一筆新鮮讀數 —— effectiveZone 真讀數優先）。
  await page.evaluate(() => {
    const now = Date.now();
    localStorage.setItem('tenki.v6.activeDecision.v1', JSON.stringify({
      symbol: 'ZZZZ', startedAtMs: now - 60000, expiresAtMs: now + 20 * 60 * 1000,
    }));
    localStorage.setItem('tenki.readiness.reading.v1', JSON.stringify({
      band: 'strain', confidence: 'high', ts: now, evidence: null,
    }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);

  // 前置條件要先證明成立，否則整段是死的。
  const pre = await page.evaluate(() => ({
    marker: !!localStorage.getItem('tenki.v6.activeDecision.v1'),
    strainOn: document.getElementById('setStrainSilent')
      ? document.getElementById('setStrainSilent').checked : null,
  }));
  checkTruthy('前置：決策進行中的標記在（不在就驗不到第一個理由）', pre.marker);
  checkTruthy('前置：Strain 靜默是開著的（預設 on）', pre.strainOn === true);

  await page.evaluate(() => document.getElementById('btnSingle').click());
  await page.waitForTimeout(900);

  const silentLine = await page.evaluate(() => {
    const items = [...document.querySelectorAll('#logList .log-item')];
    const hit = items.reverse().find((n) => {
      const t = n.querySelector('.log-type');
      return t && t.textContent.includes('靜默');
    });
    return hit ? hit.querySelector('.log-detail').textContent : null;
  });
  checkTruthy(`事件鏈真的印了一條靜默（實際：${JSON.stringify(silentLine)}）`, !!silentLine);
  checkTruthy('🔴 兩個理由都講出來了（只講一個，使用者會學到錯的規則）',
    !!silentLine && silentLine.includes('決策進行中') && silentLine.includes('Strain 狀態'));
  // 行為不得變：決策仍然是 silent（面板不浮出）。
  check('🔴 decision 不變 —— 面板仍然沒有浮出',
    await page.evaluate(() => document.getElementById('entrySheet').className.includes('show')), false);

  await page.evaluate(() => {
    localStorage.removeItem('tenki.v6.activeDecision.v1');
    localStorage.removeItem('tenki.readiness.reading.v1');
  });

  // 🔴 還原回 /v3/ —— 下一段吃 v6 的全域。這是我在這支 harness 上**第二次**
  // 忘記還原（上一段已經為此寫了同樣的註解），所以這裡再寫一次：
  // 任何把 page 導去別的路由的區塊，離開前都要導回來。
  await page.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
}

// ═══════════════════════════════════════════════
// 到了停手點就收摺（規格 §9b 階段 C）
//
// 🔴 這是整條路線上**第一次真的改變快訊行為**的改動 —— 前面全是「多一行事實」
//    或「多一個可填的欄位」。所以守得最緊。
//
// 🔴 收摺**不是靜音**：那則快訊真的來了，而且使用者永遠沒有被擋住。
//    一顆可點的晶片，點了面板照樣開。先例是 quiet window 的裁決
//    （「面板仍浮出、加一行脈絡，不硬靜音」）。
// 🔴 只收摺 §6.1 明文的兩個停手點。`day_complete`（額度用完）刻意不收摺 ——
//    domain 自己的註解就說它是「較弱的事實」。
// ═══════════════════════════════════════════════
console.log('\n── 到了停手點就收摺 ──');
{
  // 同上：偏移用秒。這一段走的是真實 UI，產品內部自己讀 Date.now()，
  // 所以沒辦法像上面那樣釘死 now —— 只能把偏移縮到不可能跨 ET 日界。
  const H = 1000; // ＝ 1 秒
  const rec = (offset, result, runnerOutcome) => {
    const r = {
      symbol: 'NVDA', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
      judgmentSchema: 'structure_watch_v1', durationSec: 300,
      ts: Date.now() + offset, source: 'alert', tradeResult: result,
    };
    // ⚠️ 不給就不寫這一欄（見上）。① 那一格靠的就是這個行為。
    if (runnerOutcome !== undefined) r.runnerOutcome = runnerOutcome;
    return r;
  };

  async function fireWith(store) {
    await page.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await page.evaluate((s) => {
      localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(s));
      localStorage.removeItem('tenki.v6.activeDecision.v1');
      localStorage.removeItem('tenki.readiness.reading.v1');
    }, store);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
    await page.evaluate(() => document.getElementById('btnSingle').click());
    await page.waitForTimeout(900);
    return page.evaluate(() => ({
      panelOpen: document.getElementById('entrySheet').className.includes('show'),
      chips: [...document.querySelectorAll('#silentArea .silent-chip')].map((c) => ({
        text: c.textContent, actionable: c.classList.contains('actionable'), tag: c.tagName,
      })),
    }));
  }

  // ① 贏停（§6.1 明文停手點）→ 收摺
  const win = await fireWith([rec(-2 * H, 'profit_taken')]);
  check('🔴 贏停 → 面板不自己浮出', win.panelOpen, false);
  checkTruthy(`🔴 但留下一顆**可點**的晶片（實際：${JSON.stringify(win.chips)}）`,
    win.chips.length === 1 && win.chips[0].actionable && win.chips[0].tag === 'BUTTON');
  checkTruthy('晶片就地說出那個事實（不是只說「已靜默」）',
    win.chips[0] && win.chips[0].text.includes('上一筆達到目標'));
  checkTruthy('🔴 而且給得出一條路（仍要查看）',
    win.chips[0] && win.chips[0].text.includes('仍要查看'));

  // 🔴 點它 → 面板真的開得起來。收摺買的是摩擦，不是封鎖。
  await page.evaluate(() => document.querySelector('#silentArea .silent-chip.actionable').click());
  await page.waitForTimeout(800);
  check('🔴 點了晶片，面板照樣開（使用者永遠沒有被擋住）',
    await page.evaluate(() => document.getElementById('entrySheet').className.includes('show')), true);

  // ② 雙輸熔斷 → 同樣收摺
  const brk = await fireWith([rec(-3 * H, 'stopped_out'), rec(-2 * H, 'stopped_out')]);
  check('🔴 雙輸熔斷 → 收摺', brk.panelOpen, false);
  checkTruthy('熔斷的晶片說出的是熔斷那句事實',
    brk.chips.length === 1 && brk.chips[0].text.includes('兩筆都觸及保護價'));

  // ③ 額度用完（較弱的事實）→ **不**收摺
  const done = await fireWith([rec(-3 * H, 'pending'), rec(-2 * H, 'stopped_out')]);
  check('🔴 額度用完不收摺（domain 自己說它是較弱的事實）', done.panelOpen, true);

  // ④ 還有第二次機會 → 照常浮出
  const second = await fireWith([rec(-2 * H, 'pending')]);
  check('第二次機會仍然照常浮出', second.panelOpen, true);

  // ⑥ runner 還在跑 → 仍然收摺（profit protection mode 就是坐著不動）
  const holding = await fireWith([rec(-2 * H, 'profit_taken', 'still_running')]);
  check('🔴 runner 還在跑 → 收摺', holding.panelOpen, false);
  checkTruthy(`晶片說的是 runner 還在跑（實際：${JSON.stringify(holding.chips)}）`,
    holding.chips.length === 1 && holding.chips[0].text.includes('runner 還在跑'));

  // ⑦ 🔴 runner 被結構打掉 → **不**收摺。
  //    這是這一刀唯一真的改變行為的地方：在這之前 `stop_after_win` 是死胡同，
  //    結構把 runner 打掉之後快訊照樣被藏起來 —— 也就是在他自己的規則允許
  //    出手的時候把快訊收摺。
  const stopped = await fireWith([rec(-2 * H, 'profit_taken', 'structure_failed')]);
  check('🔴 runner 結構失效才出 → 快訊照常浮出（收摺解除）', stopped.panelOpen, true);
  check('🔴 收摺解除時不留收摺晶片', stopped.chips.length, 0);
  // 🔴 解除收摺 ≠ 許可。他的規則有兩個 AND 條件，第二個（事先計劃好的新 setup）
  //    還沒做，所以畫面上那一行只能陳述 runner 已出場這個事實。
  const stoppedLine = await page.evaluate(() => {
    const n = document.getElementById('entryCadence');
    return n ? n.textContent : null;
  });
  check('🔴 事實行說的是 runner 出場那句事實', stoppedLine, '今天第 1 筆 · runner 結構失效才出');
  check('🔴 而且不得把它講成許可',
    ['可以', '再做', '還能', '允許', '建議', '解除'].filter((w) => (stoppedLine || '').includes(w)),
    []);

  // ⑨ 🔴 移動停利出場 → **仍然**收摺（2026-12-17 第五顆晶片）。
  //    它跟 ⑦ 只差一顆晶片，而行為必須完全相反：那個停損是他自己挪上去的，
  //    他的規則講的是結構。放開收摺＝在方法說「坐著別動」的那一天把快訊推回去。
  //    ⚠️ 這一條跟 ⑦ 配成一對才有意義 —— 單獨驗任一邊，都看不出鏡射把
  //    `trailed_out` 寫到哪一側。
  const trailed = await fireWith([rec(-2 * H, 'profit_taken', 'trailed_out')]);
  check('🔴 移動停利出場 → 仍然收摺（跟 ⑦ 只差一顆晶片，行為相反）',
    trailed.panelOpen, false);
  checkTruthy(`晶片說的是贏停那句，不是 runner 那兩句（實際：${JSON.stringify(trailed.chips)}）`,
    trailed.chips.length === 1 && trailed.chips[0].text.includes('上一筆達到目標')
    && !trailed.chips[0].text.includes('runner'));
  checkTruthy('🔴 而且照樣給得出一條路（收摺買摩擦，不是封鎖）',
    trailed.chips[0] && trailed.chips[0].text.includes('仍要查看'));

  // ⑧ 🔴 「沒答」的贏停逐字不變 —— 由 ① 覆蓋（`rec()` 不給第三欄就不寫這一欄）。
  //    這一刀對既有紀錄必須是零影響，而 ① 正是既有紀錄的形狀。

  // ⑤ 關掉設定 → 回到收摺前的行為
  await page.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.evaluate((s) => {
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(s));
    const k = 'tenki.alert.settings.v1';
    const cur = JSON.parse(localStorage.getItem(k) || '{}');
    cur.cadenceCollapse = false;
    localStorage.setItem(k, JSON.stringify(cur));
  }, [rec(-2 * H, 'profit_taken')]);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);
  const toggle = await page.evaluate(() => ({
    checked: document.getElementById('setCadenceCollapse').checked,
  }));
  check('設定讀得回來（關掉就是關掉）', toggle.checked, false);
  await page.evaluate(() => document.getElementById('btnSingle').click());
  await page.waitForTimeout(900);
  check('🔴 關掉設定 → 贏停也照常浮出（這條確認閘門真的由設定控制）',
    await page.evaluate(() => document.getElementById('entrySheet').className.includes('show')), true);

  await page.evaluate(() => {
    localStorage.removeItem('tenki.alert.outcomes.v1');
    localStorage.removeItem('tenki.alert.settings.v1');
  });
  // 🔴 還原回 /v3/ —— 下一段吃 v6 的全域（這支 harness 上我已經忘記兩次）。
  await page.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
}

// ═══════════════════════════════════════════════
// 離開太久：不是接回一個殭屍，是誠實收束
//
// 🔴 這條守的是 resume 最容易做錯的方向。「決策活得過離開」很容易寫成
// 「決策永遠活著」—— 那樣使用者隔天打開 App 會看到一個跑了 14 小時的計時器。
// 超過上限就走既有的 endDecision 寫一筆紀錄：**決策不該憑空消失，
// 也不該假裝還在跑。**
// ═══════════════════════════════════════════════
await page.evaluate(() => {
  localStorage.removeItem('tenki.alert.outcomes.v1');
  window.nextState(); window.nextState();          // idle → ready → running
});
await page.waitForTimeout(1200);
await page.evaluate((k) => {
  const m = JSON.parse(localStorage.getItem(k));
  m.startedAtMs = Date.now() - 40 * 60 * 1000;     // 40 分鐘前（守望上限是 30 分鐘）
  m.expiresAtMs = m.startedAtMs + 30 * 60 * 1000;
  localStorage.setItem(k, JSON.stringify(m));
}, ACTIVE_KEY);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
const stale = await page.evaluate((k) => ({
  running: document.getElementById('fdcb').className.includes('state-running'),
  marker: localStorage.getItem(k),
  store: JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1') || '[]'),
}), ACTIVE_KEY);
check('🔴 超過上限不得接回一個殭屍計時器', stale.running, false);
check('🔴 超過上限的標記要被清掉', stale.marker, null);
check('🔴 而且要留下一筆誠實的紀錄（決策不能憑空消失）', stale.store.length, 1);
checkTruthy(`那筆紀錄說得出它是怎麼結束的（${stale.store[0] && stale.store[0].outcomeTag}）`,
  stale.store.length === 1 && !!stale.store[0].outcomeTag);

// ═══════════════════════════════════════════════
// 真實快訊沒有指名結構：MATCH 欄整欄不出現，並就地說出為什麼
//
// 🔴 為什麼要用 **live 頻道**而不是 demo 按鈕：demo 的 `strategyHint` 是
// 'Mancini'，永遠比對得到，所以「沒有比對到」那一格在 demo 路徑上根本走不到。
// founder 2026-09-24 的真快訊是「ES1! 下穿 7,740.00」—— 沒有 strategyHint、
// 訊息欄也沒有結構名，於是 MATCH 欄頭立在那裡承諾一個它給不出來的值。
// 這一段照真路徑走：塞頻道 id + 攔 /api/alerts，讓產品自己 ingest。
//
// ⚠️ 方向詞（下穿 / 上穿 / 跌破）刻意**不**列入關鍵字：它只說了價格穿過一個
// 數字，沒說這是不是一個 failed breakdown —— 那正是使用者要守望的事。
// 所以「沒有比對到」是**正常情形**，不是壞掉，畫面必須這樣講。
// ═══════════════════════════════════════════════
console.log('\n── 真快訊（沒有指名結構）── ');
{
  const ctx2 = await browser.newContext({
    viewport: { width: 390, height: 700 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  const p2 = await ctx2.newPage();
  const errs2 = [];
  p2.on('pageerror', (e) => errs2.push(e.message));
  // 頻道只是一個 localStorage key —— 有它產品就自動開始輪詢。
  await ctx2.addInitScript(() => {
    localStorage.setItem('tenki.alert.channel', 'harness');
  });
  await p2.route('**/api/channel*', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ bypassQuery: '' }),
  }));
  // 真快訊的形狀：條件是一句方向描述，strategyHint 與 note 都空。
  await p2.route('**/api/alerts*', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ alerts: [{
      id: 'live-nomatch-1', symbol: 'ES1!', condition: '下穿 7,740.00',
      timeframe: '1m', price: 7740, receivedAt: Date.now(),
    }] }),
  }));
  await p2.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  await p2.waitForTimeout(2500);
  checkTruthy('真快訊自己把決策面板浮出來了',
    await p2.evaluate(() => document.getElementById('entrySheet').className.includes('show')));
  await p2.evaluate(() => document.getElementById('btnEngage').click());
  await p2.waitForTimeout(700);

  const nomatch = await p2.evaluate(() => {
    const head = document.querySelector('#tplList .tpl-head');
    const why = document.querySelector('#tplList .tpl-nomatch');
    return {
      headCells: head ? head.children.length : null,
      headLabels: head ? Array.from(head.children).map((c) => c.textContent) : null,
      flags: document.querySelectorAll('#tplList .tpl-flag').length,
      why: why ? why.textContent.trim() : null,
      whyVisible: why ? getComputedStyle(why).display !== 'none' : false,
      rows: document.querySelectorAll('#tplList .tpl-row').length,
    };
  });
  // 🔴 「印一個破折號」被 founder 2026-09-25 否決了：那只是把空白換一個寫法，
  // 欄頭仍然在承諾一個給不出來的值。所以第三欄**整欄不存在**。
  check('🔴 沒有比對到時 MATCH 欄整欄不出現（不是留一欄印「—」）',
    { headCells: nomatch.headCells, headLabels: nomatch.headLabels },
    { headCells: 2, headLabels: ['CODE', 'STRUCTURE'] });
  check('🔴 每一列也沒有那個空欄', nomatch.flags, 0);
  checkTruthy(`而且就地說出為什麼沒有值（${nomatch.why}）`,
    !!nomatch.why && nomatch.whyVisible && nomatch.why.indexOf('沒有指名結構') !== -1);
  // 三個流程照樣全部可選 —— 沒有比對到不代表少一條路。
  check('三個流程照樣都在（沒有比對到不等於不能選）', nomatch.rows, 3);
  // ⚠️ 語氣：陳述事實，不下指示。「請選擇 / 建議你」都是在替使用者決定。
  check('🔴 那句話不得寫成建議語氣', /請選|建議你|應該/.test(nomatch.why || ''), false);

  check('這一段沒有 page error', errs2, []);
  await ctx2.close();
}

// 對照組：同一支渲染器在**真的比對到**的時候必須把第三欄放回來 ——
// 否則上面那幾條可以用「永遠不畫第三欄」造假通過。
//
// ⚠️ 必須開**新的 context**，不能在同一頁再點 demo 按鈕：同標的冷卻
// （`lastSurfacedAtBySymbol`）會把第二則 ES1! 直接吃掉，畫面根本不會重畫，
// 於是「第三欄沒回來」這件事會被誤讀成規則壞了（寫這支時實際踩到）。
//
// 順便驗到中文關鍵字走得通：結構名寫在**條件欄**（不是 strategyHint）也要比對到 ——
// 那正是這一輪改動的重點，真實 TradingView 快訊就是這樣填的。
{
  const ctx3 = await browser.newContext({
    viewport: { width: 390, height: 700 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  const p3 = await ctx3.newPage();
  const errs3 = [];
  p3.on('pageerror', (e) => errs3.push(e.message));
  await ctx3.addInitScript(() => { localStorage.setItem('tenki.alert.channel', 'harness'); });
  await p3.route('**/api/channel*', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ bypassQuery: '' }),
  }));
  await p3.route('**/api/alerts*', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ alerts: [{
      id: 'live-match-1', symbol: 'ES1!', condition: '假跌破 掃低後收回',
      timeframe: '1m', price: 7740, receivedAt: Date.now(),
    }] }),
  }));
  await p3.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  await p3.waitForTimeout(2500);
  await p3.evaluate(() => document.getElementById('btnEngage').click());
  await p3.waitForTimeout(700);
  const matched = await p3.evaluate(() => {
    const head = document.querySelector('#tplList .tpl-head');
    return {
      headLabels: head ? Array.from(head.children).map((c) => c.textContent) : null,
      alerts: Array.from(document.querySelectorAll('#tplList .tpl-flag'))
        .map((f) => f.textContent).filter(Boolean),
      why: !!document.querySelector('#tplList .tpl-nomatch'),
    };
  });
  check('🔴 結構名寫在條件欄也要比對到（strategyHint 是空的）',
    matched.headLabels, ['CODE', 'STRUCTURE', 'MATCH']);
  check('而且只標一列', matched.alerts, ['ALERT']);
  check('比對到就不再說「沒有指名結構」', matched.why, false);
  check('對照組沒有 page error', errs3, []);
  await ctx3.close();
}

// ═══════════════════════════════════════════════
// 「審視」那一段（規格 §1.2：審視 = judgedAt − alertAt）
//
// 🔴 這一段守的是**那個不給數字的分支**。有 alertAt 就相減很容易寫對，
//    難的是：`abandoned_no_judgment` 的 `ts` 不是判定時刻 —— 它是守望撞上限、
//    或使用者終於把 App 打開的那一刻。同一個機制已經把一筆「未判定」印成
//    41:20（decision-outcome.js 的 WATCH_CEILING_SEC 註解）。那筆若也去減
//    alertAt，畫面會印「審視 3:12:40」，而那量的是他隔多久才開 App。
// ═══════════════════════════════════════════════
console.log('\n── 審視（快訊到達 → 判定）──');
{
  // 🔴 先補**紀錄寫入那一跳**。上面驗到 sess 帶著 alertAt、也活過重載，但
  //    「收束的時候有沒有寫進紀錄」沒有任何斷言守著 —— 把 saveV6Outcome 裡那一行
  //    刪掉，整支 harness 依然全綠（反向驗證當場抓到）。下面的畫面斷言是餵
  //    seed 的，繞過了寫入端，所以它們補不了這個洞。
  async function recordWith(alertAt) {
    await page.goto(`${base}/v3/#decision`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3600);                 // v6 的 splash 是 2400ms
    await page.evaluate((at) => {
      localStorage.removeItem('tenki.alert.outcomes.v1');
      setState('running');
      sess.watch = true;                             // 守望才走 judged_* 那套語意
      sess.symbol = 'ES1!';
      if (at !== null) sess.alertAt = at;
    }, alertAt);
    await page.evaluate(() => endDecision('entered'));
    await page.waitForTimeout(900);
    return page.evaluate(() => {
      const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')) || [];
      const r = all[all.length - 1] || null;
      return {
        n: all.length,
        tag: r ? r.outcomeTag : null,
        alertAt: r ? r.alertAt : null,
        hasKey: r ? Object.prototype.hasOwnProperty.call(r, 'alertAt') : null,
      };
    });
  }

  const AT = Date.now() - 95000;
  const withAt = await recordWith(AT);
  checkTruthy(`收束真的寫了一筆（${withAt.n} 筆，${withAt.tag}）`,
    withAt.n === 1 && withAt.tag === 'judged_entered');
  check('🔴 收束時把快訊到達時刻寫進紀錄（整條鏈的終點）', withAt.alertAt, AT);

  const withoutAt = await recordWith(null);
  check('🔴 沒有快訊到達時刻 → **整個欄位不存在**（不是 alertAt: null）',
    withoutAt.hasKey, false);

  await page.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);

  // 純邏輯：判準住在共用模組，先在那裡逐條問清楚。
  const judge = await page.evaluate(() => {
    const O = window.TENKI_OUTCOME;
    const base = { ts: 1000000, judgmentSchema: 'structure_watch_v1' };
    return {
      entered: O.reviewedSec({ ...base, alertAt: 1000000 - 185000, outcomeTag: 'judged_entered' }),
      stood: O.reviewedSec({ ...base, alertAt: 1000000 - 185000, outcomeTag: 'judged_stood_down' }),
      noJudgment: O.reviewedSec({ ...base, alertAt: 1000000 - 185000, outcomeTag: 'abandoned_no_judgment' }),
      manual: O.reviewedSec({ ...base, outcomeTag: 'judged_entered' }),
      negative: O.reviewedSec({ ...base, alertAt: 1000000 + 5000, outcomeTag: 'judged_entered' }),
    };
  });
  check('判定成立並進場 → 算得出來（185 秒）', judge.entered, 185);
  check('判定不成立也算得出來（他看了，只是決定不動）', judge.stood, 185);
  check('🔴 未判定那一筆回 null —— 它的 ts 不是判定時刻，是他終於把 App 打開',
    judge.noJudgment, null);
  check('🔴 手動開的決策沒有 alertAt → null，不是 0 秒', judge.manual, null);
  check('alertAt 晚於判定（時鐘歪了）→ null，不印負數', judge.negative, null);

  // 畫面：Session 詳情那一格。算不出來就**整格不存在**，不印 0:00。
  const ALERT_AT = Date.now() - 3000 - 185000;
  const seed = (extra) => [Object.assign({
    symbol: 'NVDA', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
    judgmentSchema: 'structure_watch_v1', reachedReadiness: null,
    durationSec: 540, marks: 0, events: [], originAlertId: 'demo-1',
    ts: Date.now() - 3000, source: 'alert', tradeResult: 'pending',
  }, extra)];

  async function cellFor(store) {
    await page.evaluate((v) => {
      localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(v));
    }, store);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    await page.evaluate((ts) => window.openSessionDetail(ts), store[0].ts);
    await page.waitForTimeout(400);
    return page.evaluate(() => ({
      hidden: document.getElementById('sdFactReviewedCell').hasAttribute('hidden'),
      text: document.getElementById('sdFactReviewed').textContent,
      label: document.getElementById('sdFactReviewedCell').querySelector('.k').textContent,
    }));
  }

  const withAlert = await cellFor(seed({ alertAt: ALERT_AT }));
  check('🔴 有快訊到達時刻、而且判定過 → 那一格在', withAlert.hidden, false);
  check('標籤就叫「審視」（規格 §1.2 的詞）', withAlert.label, '審視');
  // 🔴 兩端都是觀測到的毫秒 → 印到秒。這跟「等待」刻意不同（那一端是回想的分鐘）。
  check('🔴 印到秒（3:05），不是「約 3 分」', withAlert.text, '3:05');

  const noJudgment = await cellFor(seed({ alertAt: ALERT_AT, outcomeTag: 'abandoned_no_judgment' }));
  check('🔴 未判定那一筆整格不存在（不是印 0:00，也不是印他隔多久才開 App）',
    noJudgment.hidden, true);

  const manual = await cellFor(seed({ originAlertId: null, source: 'v6' }));
  check('🔴 手動開的決策整格不存在', manual.hidden, true);
}

// ═══════════════════════════════════════════════
// 出場時間與「持有」那一段（規格 §1.2 的 closedAt）
//
// 🔴 這一段守的重點跟 alertAt 那一刀同形：**不給數字的那些分支**。
//    ① 結果還是 pending → 部位沒收，沒有出場時刻可言
//    ② 沒有 enteredAt → 持有的另一端不存在，問了也算不出東西
//    ③ 答過了 → 不再問
//    以及那個最容易做錯的：**隔夜持倉必須答得出來**。
// ═══════════════════════════════════════════════
console.log('\n── 出場時間與持有 ──');
{
  await page.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);

  // 純邏輯先問清楚（判準住共用模組）。
  const judge = await page.evaluate(() => {
    const O = window.TENKI_OUTCOME;
    const entered = new Date(2026, 9, 29, 9, 30, 0, 0).getTime();
    const now = new Date(2026, 9, 30, 12, 0, 0, 0).getTime();
    const base = {
      ts: entered - 600e3, outcomeTag: 'judged_entered', tradeResult: 'profit_taken',
      enteredAt: entered, enteredAtSource: 'reported',
    };
    return {
      allows: O.allowsExitTime(base),
      pending: O.allowsExitTime({ ...base, tradeResult: 'pending' }),
      noEntry: O.allowsExitTime({ ...base, enteredAt: undefined }),
      answered: O.allowsExitTime({ ...base, closedAt: now - 1000 }),
      sameDay: O.exitTimeFrom(base, '2026-10-29T10:45', now).ok,
      overnight: O.exitTimeFrom(base, '2026-10-30T00:20', now).ok,
      beforeEntry: O.exitTimeFrom(base, '2026-10-29T09:00', now).reason,
      future: O.exitTimeFrom(base, '2026-10-31T09:00', now).reason,
      timeOnly: O.exitTimeFrom(base, '09:00', now).reason,
      held: O.heldSec({ ...base, closedAt: new Date(2026, 9, 30, 0, 20, 0, 0).getTime() }),
      precBothReported: O.heldPrecision({ ...base, closedAtSource: 'reported' }),
      // 🔴 **兩個方向都要問。** 只問一個方向的話，「只看出場那一端」這個 bug
      //    在 entered=observed / closed=reported 這一半照樣答對 —— 反向驗證
      //    實測：那個破壞弄紅 0 條。有鑑別力的是**另一半**。
      precMixedEnteredCoarse: O.heldPrecision({ ...base, enteredAtSource: 'reported', closedAtSource: 'observed' }),
      precMixedClosedCoarse: O.heldPrecision({ ...base, enteredAtSource: 'observed', closedAtSource: 'reported' }),
      precBothObserved: O.heldPrecision({ ...base, enteredAtSource: 'observed', closedAtSource: 'observed' }),
      noClosed: O.heldSec(base),
    };
  });
  check('結果已填 + 有進場時間 → 問得出來', judge.allows, true);
  check('🔴 結果還是 pending → 不問（部位沒收，沒有出場時刻可言）', judge.pending, false);
  check('🔴 沒有進場時間 → 不問（持有的另一端不存在，問了也算不出東西）', judge.noEntry, false);
  check('答過了就不再問', judge.answered, false);
  check('同一天的出場時間收得下', judge.sameDay, true);
  // 🔴 這條是這一刀最容易做錯的地方：拿「判定那一天」當錨的話，每一筆過夜
  //    持倉都會被判成「比進場還早」—— 一個合法情境被擋在看不懂的錯誤後面。
  check('🔴 隔夜持倉（9:30 進、隔天 00:20 出）收得下', judge.overnight, true);
  check('早於進場 → 擋下來，而且說得出是哪裡不對', judge.beforeEntry, 'before_entry');
  check('未來 → 擋下來', judge.future, 'future');
  check('只給時間不給日期 → 看不懂（這一題收的是 datetime-local）', judge.timeOnly, 'unparsable');
  check('持有算得出來（14 小時 50 分 = 53400 秒）', judge.held, 53400);
  check('兩端都是回想的 → 分鐘精度', judge.precBothReported, 'minute');
  // 🔴 一段時長不會比它最粗的那一端更精確 —— 這跟「等待」只看一端不同。
  //    兩個方向成對存在：拆掉任一條，「只看某一端」的 bug 就有一半溜過去。
  check('🔴 進場回想、出場量到 → 分鐘精度（粗的是進場那端）',
    judge.precMixedEnteredCoarse, 'minute');
  check('🔴 進場量到、出場回想 → 分鐘精度（粗的是出場那端）',
    judge.precMixedClosedCoarse, 'minute');
  check('兩端都是量到的 → 秒精度', judge.precBothObserved, 'second');
  check('沒有出場時間 → 持有是 null，不是 0', judge.noClosed, null);

  // 畫面：問句列與「持有」那一格
  //
  // 🔴 **進場時刻要對齊整分鐘，否則下面那條「約 2 小時 20 分」是 flaky 的。**
  //    `datetime-local` 只到分鐘，所以我們送出去的出場時間會把秒截掉；
  //    而 `Date.now()` 帶著秒。於是持有 = 2:20:00 − (ENTERED 的秒數)，
  //    秒數 ≥ 30 的時候 round 成 139 分 → 印「約 2 小時 19 分」。
  //    實測：第一次跑是綠的（運氣），反向驗證重跑時當場紅，印 2 小時 19 分。
  //    這是 `waitedPrecision` 註解裡那個 `29:22` 的同一個算術，第二次咬人 ——
  //    上次是**產品**印出使用者沒給過的精度，這次是**fixture** 把秒帶進一條
  //    分鐘精度的斷言裡。判準：凡是斷言分鐘精度的時長，fixture 的兩端都要
  //    自己先對齊到整分鐘，不要靠 `Date.now()` 剛好。
  const ENTERED = Math.floor((Date.now() - 3 * 3600e3) / 60000) * 60000;
  const seed = (extra) => [Object.assign({
    symbol: 'NVDA', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
    judgmentSchema: 'structure_watch_v1', reachedReadiness: null,
    durationSec: 540, marks: 0, events: [], originAlertId: 'demo-1',
    ts: ENTERED - 600e3, source: 'alert', tradeResult: 'profit_taken',
    enteredAt: ENTERED, enteredAtSource: 'reported',
  }, extra)];

  async function openWith(store) {
    await page.evaluate((v) => {
      localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(v));
    }, store);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    await page.evaluate((ts) => window.openSessionDetail(ts), store[0].ts);
    await page.waitForTimeout(400);
    return page.evaluate(() => {
      const row = document.getElementById('sdExitTimeRow');
      const cell = document.getElementById('sdFactHeldCell');
      const v = document.getElementById('sdFactHeld');
      const note = document.getElementById('sdExitTimeNote');
      return {
        askHidden: row ? row.hasAttribute('hidden') : null,
        heldHidden: cell ? cell.hasAttribute('hidden') : null,
        held: v ? v.textContent : '(缺持有這一格)',
        note: note ? note.textContent : '(缺說明這一行)',
      };
    });
  }

  const asked = await openWith(seed({}));
  check('🔴 結果填完、有進場時間 → 問句列在', asked.askHidden, false);
  check('還沒答之前，持有那一格不存在', asked.heldHidden, true);

  // 🔴 founder 2026-10-30 實走：iOS 對**空的** time / datetime-local 不畫
  //    `--:--`，那個欄位在他機器上就是一個看不懂的空方框。修法只能放在框
  //    **外面**（預填一個「合理的時間」是 CLAUDE.md 禁止的事）。
  //    ⚠️ 這條守的是**那句話在不在、而且說得出要選日期**，不是某個節點存在 ——
  //    容器只有 Chromium（它會畫 `--:--`），所以 iOS 那個渲染差異我在這裡
  //    **驗不到**；能驗的是「畫面自己有沒有把它講清楚」。
  const exitHint = await page.evaluate(() => {
    const row = document.getElementById('sdExitTimeRow');
    const hint = row ? row.querySelector('.bf-input-hint') : null;
    return hint ? hint.textContent : '(缺提示這一行)';
  });
  checkTruthy(`🔴 出場那格旁邊說得出要選日期和時間（${exitHint}）`,
    /日期/.test(exitHint) && /時間/.test(exitHint));

  const noEntry = await openWith(seed({ enteredAt: undefined, enteredAtSource: undefined }));
  check('🔴 沒有進場時間 → 問句列整列不出現', noEntry.askHidden, true);

  const stillPending = await openWith(seed({ tradeResult: 'pending' }));
  check('🔴 結果還沒填 → 問句列整列不出現', stillPending.askHidden, true);

  // 真的答一次 —— 走的是產品自己的輸入與儲存路徑
  await openWith(seed({}));
  const exitLocal = await page.evaluate((at) => {
    const d = new Date(at);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }, ENTERED + 2 * 3600e3 + 20 * 60e3);
  await page.evaluate((v) => {
    document.getElementById('sdExitTime').value = v;
    document.getElementById('sdExitTimeSave').click();
  }, exitLocal);
  await page.waitForTimeout(600);
  const after = await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'));
    const cell = document.getElementById('sdFactHeldCell');
    const v = document.getElementById('sdFactHeld');
    const row = document.getElementById('sdExitTimeRow');
    return {
      n: store.length,
      closedAt: store[0].closedAt,
      source: store[0].closedAtSource,
      tradeResult: store[0].tradeResult,
      enteredAt: store[0].enteredAt,
      heldHidden: cell ? cell.hasAttribute('hidden') : null,
      held: v ? v.textContent : '(缺持有這一格)',
      askHidden: row ? row.hasAttribute('hidden') : null,
    };
  });
  check('一筆決策仍然只留一筆紀錄', after.n, 1);
  checkTruthy(`🔴 出場時間寫進那一筆（${after.closedAt}）`, typeof after.closedAt === 'number');
  // 🔴 這個數字是使用者回想的，不是 App 量到的 —— 標記不得漏，
  //    否則下游分不出它跟將來「當場按出場」那條路的差別。
  check('🔴 來源標記成 reported（跟將來的 observed 不可混算）', after.source, 'reported');
  check('回填只動 closedAt —— 結果沒被改掉', after.tradeResult, 'profit_taken');
  check('回填只動 closedAt —— 進場時間沒被改掉', after.enteredAt, ENTERED);
  check('🔴 答完持有那一格長出來', after.heldHidden, false);
  // 🔴 回想來的時間只有分鐘精度 → 不准印 m:ss（那會是 140:00）。
  check('🔴 印成人話的分鐘精度，不是 m:ss', after.held, '約 2 小時 20 分');
  check('答過了就不再問', after.askHidden, true);

  // 擋下來的那條路：只說那個時間怎麼了
  await openWith(seed({}));
  await page.evaluate(() => {
    document.getElementById('sdExitTime').value = '2020-01-01T00:00';
    document.getElementById('sdExitTimeSave').click();
  });
  await page.waitForTimeout(300);
  const refused = await page.evaluate(() => ({
    note: document.getElementById('sdExitTimeNote').textContent,
    closedAt: JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0].closedAt,
  }));
  check('🔴 早於進場的時間不准寫進去', refused.closedAt, undefined);
  checkTruthy(`擋下來只說那個時間怎麼了（${refused.note}）`,
    /這比進場的時候還早/.test(refused.note));
}

// ═══════════════════════════════════════════════
// 重設連結：一個**安靜地**破壞性的動作要先講，講完還要留著
//
// 🔴 founder 2026-10-30 實走：按了重設、TradingView 沒有逐則重貼，於是舊 alert
//    繼續 POST 到舊頻道 —— 那條頻道在 Redis 裡還活著（30 天 TTL），所以
//    TradingView 顯示「已送達」而 App 不再輪詢它。**兩邊都不報錯。**
//    這組守的是「按下去之前講了、而且第一下真的沒有換掉頻道」。
// ═══════════════════════════════════════════════
console.log('\n── 重設連結：先講，而且講完要留著 ──');
{
  const ctx4 = await browser.newContext({
    viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  const p4 = await ctx4.newPage();
  const errs4 = [];
  p4.on('pageerror', (e) => errs4.push(e.message));
  await ctx4.addInitScript(() => { localStorage.setItem('tenki.alert.channel', 'old-channel'); });
  await p4.route('**/api/channel*', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ok: true, channelId: 'new-channel', bypassQuery: null }),
  }));
  await p4.route('**/api/alerts*', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ alerts: [] }),
  }));
  await p4.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  await p4.waitForTimeout(2500);
  await p4.evaluate(() => {
    if (document.getElementById('liveBody').hasAttribute('hidden')) {
      document.getElementById('liveToggle').click();
    }
  });
  await p4.waitForTimeout(400);

  // 🔴 讀 DOM 一律容錯 —— 節點不在時要給一條**看得懂的紅字**，不是讓
  //    `getElementById(...).hasAttribute` 以 TypeError 把整支腳本炸掉。
  //    反向驗證 #20（把帶子節點整個拿掉）當場踩到：沒有收尾行、失敗數不可信，
  //    下一個人看到的是「Cannot read properties of null」而不是「帶子不見了」。
  //    PLAYBOOK 早有這條（`getComputedStyle(null)` 那次），我這一刀又犯一次。
  const readReset = () => {
    const warn = document.getElementById('liveResetWarn');
    const btn = document.getElementById('liveReset');
    return {
      ready: !document.getElementById('liveReady')?.hasAttribute('hidden'),
      // null ＝ 這一格根本不存在，跟 true/false 分得開
      noteHidden: warn ? warn.hasAttribute('hidden') : null,
      note: warn ? warn.textContent : '(缺帶子這一格)',
      btn: btn ? btn.textContent : '(缺重設鍵)',
      ch: localStorage.getItem('tenki.alert.channel'),
    };
  };
  const armed0 = await p4.evaluate(readReset);
  checkTruthy('前提：設定面板展開、重設鍵在（0 的話下面全是死斷言）', armed0.ready);
  check('還沒按：帶子不在', armed0.noteHidden, true);
  check('還沒按：鍵還是「重設連結」', armed0.btn, '重設連結');

  // 第一下 —— 只能講話，不准換頻道
  await p4.evaluate(() => document.getElementById('liveReset').click());
  await p4.waitForTimeout(400);
  const armed1 = await p4.evaluate(readReset);
  check('🔴 第一下**不換頻道**（這就是二次確認的全部意義）', armed1.ch, 'old-channel');
  check('第一下把鍵換成「確定重設」', armed1.btn, '確定重設');
  check('第一下就把帶子打開', armed1.noteHidden, false);
  // 🔴 文案的重點是「不會報錯」—— 使用者預期的失敗是看得見的失敗，
  //    而這個失敗的全部危險在於它看起來像成功。少了這句，帶子就只是裝飾。
  checkTruthy('🔴 帶子說得出「不會報錯／安靜地失效」這件事',
    /不會報錯/.test(armed1.note) && /安靜/.test(armed1.note));
  checkTruthy('🔴 帶子說得出要去 TradingView 逐則重貼',
    /TradingView/.test(armed1.note) && /每一則/.test(armed1.note));

  // 第二下 —— 真的換，而且提醒留著
  await p4.evaluate(() => document.getElementById('liveReset').click());
  await p4.waitForTimeout(900);
  const done = await p4.evaluate(readReset);
  check('第二下真的換了頻道', done.ch, 'new-channel');
  check('換完鍵回到「重設連結」（不會卡在確定態）', done.btn, '重設連結');
  // 🔴 提醒**留著**，不是閃一下 —— 使用者按完通常會先去別的地方。
  check('🔴 換完之後提醒還在', done.noteHidden, false);
  checkTruthy('🔴 換完的提醒仍然講得出「每一則都要重貼」',
    /每一則/.test(done.note) && /重貼/.test(done.note));

  // 按複製 ＝ 他正要去重貼 → 提醒收工
  await p4.evaluate(() => document.getElementById('liveCopy')?.click());
  await p4.waitForTimeout(300);
  check('按了複製連結，提醒才收起來', (await p4.evaluate(readReset)).noteHidden, true);

  check('這一段沒有 page error', errs4, []);
  await ctx4.close();
}

// ═══════════════════════════════════════════════
// 推播重綁：樂觀的結論不得靠 fallthrough 拿到
//
// 🔴 舊版在請求**送出之前**就印了「關掉網頁也會收到快訊」，而 rebindPush() 是
//    fire-and-forget（`.catch(() => {})`，連 `r.ok` 都沒看）。重設連結之後，
//    訂閱能不能跟到新連結完全由這次重綁決定 —— 畫面唯一宣告的那件事，
//    正好是它唯一不檢查的那一步。
//
// ⚠️ 這裡餵的是 **500**，不是網路錯誤。那是刻意的：`fetch` 的 reject 只涵蓋
//    網路層，400/404/500 都是「成功的 fetch」—— 舊的 catch 連伺服器說
//    「這個頻道不存在」都接不到。用網路錯誤測的話，這條守不到真正的洞。
// ═══════════════════════════════════════════════
console.log('\n── 推播重綁：沒接上就不准說接上了 ──');
for (const [label, subscribeStatus, mustSay, mustNotSay] of [
  ['重綁失敗（500）', 500, /還沒接到這條連結/, /關掉網頁也會收到快訊/],
  ['重綁成功（200）', 200, /關掉網頁也會收到快訊/, /還沒接到這條連結/],
]) {
  const ctx5 = await browser.newContext({
    viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  const p5 = await ctx5.newPage();
  const errs5 = [];
  p5.on('pageerror', (e) => errs5.push(e.message));
  // 真的 push 訂閱在 headless 裡拿不到（要 VAPID + 推播服務），所以把
  // **產品碼唯一碰到的那兩個介面**換掉：getRegistration / getSubscription。
  // 測到的仍然是真的產品邏輯（誰先宣告、看不看 r.ok），不是加 class 演戲。
  await ctx5.addInitScript(() => {
    localStorage.setItem('tenki.alert.channel', 'push-channel');
    const fakeSub = {
      endpoint: 'https://example.invalid/p/abc',
      keys: { p256dh: 'x', auth: 'y' },
      toJSON() { return { endpoint: this.endpoint, keys: this.keys }; },
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: () => Promise.resolve({}),
        getRegistration: () => Promise.resolve({
          pushManager: { getSubscription: () => Promise.resolve(fakeSub) },
        }),
      },
    });
  });
  await p5.route('**/api/channel*', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ok: true, channelId: 'push-channel', bypassQuery: null }),
  }));
  await p5.route('**/api/alerts*', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ alerts: [] }),
  }));
  await p5.route('**/api/subscribe*', (route) => route.fulfill({
    status: subscribeStatus, contentType: 'application/json',
    body: JSON.stringify({ ok: subscribeStatus === 200 }),
  }));
  await p5.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  await p5.waitForTimeout(2500);
  await p5.evaluate(() => {
    if (document.getElementById('liveBody').hasAttribute('hidden')) {
      document.getElementById('liveToggle').click();
    }
  });
  await p5.waitForTimeout(900);

  const push = await p5.evaluate(() => {
    const row = document.getElementById('livePushRow');
    const btn = document.getElementById('livePushBtn');
    const st = document.getElementById('livePushStatus');
    return {
      rowHidden: row ? row.hasAttribute('hidden') : null,
      btn: btn ? btn.textContent : '(缺推播鍵)',
      status: st ? st.textContent : '(缺推播狀態這一行)',
    };
  });
  checkTruthy(`${label}｜前提：推播列在、而且認得既有訂閱（${push.btn}）`,
    !push.rowHidden && /已開啟/.test(push.btn));
  checkTruthy(`${label}｜說得出該說的（實際：${push.status.slice(0, 24)}…）`,
    mustSay.test(push.status));
  // 🔴 這一條才是守舊 bug 的那條：舊版無論如何都會印那句話。
  check(`🔴 ${label}｜不准說不該說的`, mustNotSay.test(push.status), false);
  check(`${label}｜沒有 page error`, errs5, []);
  await ctx5.close();
}

// ════════════════════════════════════════════════════════════════
// 裝置回報那一個整數（§4 L2 的前提）
// ════════════════════════════════════════════════════════════════
// 🔴 這一段守的是「伺服器**確知**有東西沒記」這條原則在裝置端的那一半。
//    它有三種安靜失效的方式，每一種都不會在畫面上留下痕跡：
//      · 算錯該算哪幾筆（把昨天的、已填的、沒進場的也算進去）
//      · 寫了結果卻沒回報 → 提醒靠一個過期的數字繼續響
//      · 填完了卻不送 0 → 同上，而且那是最該閉嘴的時候
console.log('\n── 裝置回報那一個整數 ──');
{
  const rp = await ctx.newPage();
  const posts = [];
  await rp.route('**/api/open-count*', async (route) => {
    const req = route.request();
    posts.push({ url: req.url(), method: req.method(), body: req.postData() });
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });

  const CH = 'a'.repeat(64);
  const DAY = 24 * 3600 * 1000;
  // 統一 store：今天在等結果 1 筆、今天已填 1 筆、今天沒進場 1 筆、昨天在等 1 筆，
  // 外加一筆**算不出發生時刻**的（沒有 ts／startedAt）。
  const seed = (now) => ([
    { ts: now - 1000, outcomeTag: 'judged_entered', tradeResult: 'pending' },
    { ts: now - 2000, outcomeTag: 'judged_entered', tradeResult: 'win' },
    { ts: now - 3000, outcomeTag: 'judged_stood_down' },
    { ts: now - DAY, outcomeTag: 'judged_entered', tradeResult: 'pending' },
    { outcomeTag: 'judged_entered', tradeResult: 'pending' },
  ]);

  await rp.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  await rp.waitForTimeout(1200);

  const counted = await rp.evaluate(([records, now]) => {
    return window.TENKI_OUTCOME.openRecordCount(records, now);
  }, [seed(Date.now()), Date.now()]);
  // 🔴 四筆裡只有一筆算 —— 已填的、沒進場的、昨天的都不算。
  check('🔴 只算今天、而且真的在等結果的那幾筆', counted, 1);

  // 🔴 算不出時刻 ⇒ 不算進去，也不當成 0。第一版 fixture 每一筆都有 ts，
  //    於是這道守門是空的：把它改成「算不出時刻的 +1」，16 條**全綠**。
  const noTime = await rp.evaluate(([records, now]) => {
    return window.TENKI_OUTCOME.openRecordCount(
      records.filter((r) => typeof r.ts !== 'number'), now);
  }, [seed(Date.now()), Date.now()]);
  check('🔴 算不出發生時刻的不算進去（不知道它屬於哪一天）', noTime, 0);

  const yesterdayOnly = await rp.evaluate(([records, now]) => {
    return window.TENKI_OUTCOME.openRecordCount(
      records.filter((r) => r.ts < now - 12 * 3600 * 1000), now);
  }, [seed(Date.now()), Date.now()]);
  check('   只剩昨天那筆 → 0（不翻舊帳）', yesterdayOnly, 0);

  // ── 沒有頻道 ⇒ 不回報 ──
  posts.length = 0;
  const noChannel = await rp.evaluate(([records]) => {
    localStorage.removeItem('tenki.alert.channel');
    localStorage.setItem(window.TENKI_OUTCOME.STORE_KEY, JSON.stringify(records));
    return window.TENKI_OUTCOME.reportOpenCount();
  }, [seed(Date.now())]);
  await rp.waitForTimeout(200);
  check('🔴 沒有頻道 ⇒ 什麼都不送（沒配對過的人沒有例外）',
    [noChannel, posts.length], [false, 0]);

  // ── 有頻道 ⇒ 送一個整數，而且只送那一個整數 ──
  posts.length = 0;
  const sent = await rp.evaluate((ch) => {
    localStorage.setItem('tenki.alert.channel', ch);
    return window.TENKI_OUTCOME.reportOpenCount();
  }, CH);
  await rp.waitForTimeout(300);
  check('有頻道 → POST 一次', [sent, posts.length, posts[0] && posts[0].method], [true, 1, 'POST']);
  check('   body 就是那一個整數', posts[0] && JSON.parse(posts[0].body), { openCount: 1 });
  checkTruthy('   頻道走 query（跟其他端點同一個契約）',
    posts[0] && posts[0].url.indexOf('ch=' + CH) !== -1);
  // 🔴 送出去的東西裡不得有紀錄本身的任何痕跡。
  check('🔴 body 裡沒有標的／判定／結果／紀錄時間戳',
    posts[0] && ['symbol', 'outcomeTag', 'tradeResult', 'ts'].filter(
      (k) => posts[0].body.indexOf(k) !== -1), []);

  // ── 同值去重 ──
  posts.length = 0;
  const again = await rp.evaluate(() => window.TENKI_OUTCOME.reportOpenCount());
  await rp.waitForTimeout(200);
  check('同一天同一個數字不重送', [again, posts.length], [false, 0]);

  // ── 填完了要送 0 ──
  posts.length = 0;
  const zero = await rp.evaluate(() => {
    const all = window.TENKI_OUTCOME.load();
    all.forEach((r) => { if (r.tradeResult === 'pending') r.tradeResult = 'win'; });
    localStorage.setItem(window.TENKI_OUTCOME.STORE_KEY, JSON.stringify(all));
    return window.TENKI_OUTCOME.reportOpenCount();
  });
  await rp.waitForTimeout(300);
  // 🔴 0 是「都填完了」這個事實，而它正是讓提醒閉嘴的那個事實。
  check('🔴 填完了也要送（0 不是「沒東西好回報」）',
    [zero, posts.length, posts[0] && JSON.parse(posts[0].body).openCount], [true, 1, 0]);

  // ── 伺服器沒收下 → 下一次要重試（不得被去重卡住）──
  await rp.unroute('**/api/open-count*');
  const fails = [];
  await rp.route('**/api/open-count*', async (route) => {
    fails.push(1);
    await route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' });
  });
  const bad = await rp.evaluate(() => {
    const all = window.TENKI_OUTCOME.load();
    all[0].tradeResult = 'pending';
    localStorage.setItem(window.TENKI_OUTCOME.STORE_KEY, JSON.stringify(all));
    return window.TENKI_OUTCOME.reportOpenCount();
  });
  await rp.waitForTimeout(300);
  const retried = await rp.evaluate(() => window.TENKI_OUTCOME.reportOpenCount());
  await rp.waitForTimeout(300);
  check('🔴 沒收下 → 下一個觸發點會再試（去重不得把失敗記成成功）',
    [bad, retried, fails.length], [false, false, 2]);
  await rp.close();
}

console.log('\n── 回報的觸發點：開頁與每一次寫入 ──');
{
  // 開頁：/decision-alert/ 與 /v3/ 各自要在載入時回報一次 —— 那是伺服器
  // 知道「他剛剛填完了」的唯一管道（填完就離開的話沒有別的機會）。
  const CH = 'b'.repeat(64);
  for (const route of ['/decision-alert/', '/v3/']) {
    const op = await ctx.newPage();
    const posts = [];
    await op.route('**/api/open-count*', async (r) => {
      posts.push(r.request().postData());
      await r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    await op.addInitScript(([ch, key]) => {
      localStorage.setItem('tenki.alert.channel', ch);
      localStorage.setItem(key, JSON.stringify([
        { ts: Date.now() - 1000, outcomeTag: 'judged_entered', tradeResult: 'pending' },
      ]));
    }, [CH, 'tenki.alert.outcomes.v1']);
    await op.goto(`${base}${route}`, { waitUntil: 'domcontentloaded' });
    await op.waitForTimeout(2000);
    check(`🔴 ${route} 開頁就回報一次`,
      [posts.length >= 1, posts[0] && JSON.parse(posts[0]).openCount], [true, 1]);
    await op.close();
  }
}
{
  // 寫入：/v3/ 的三個寫入點都要回報。這裡走 patchOutcome（結果晶片按下去
  // 真正呼叫的那一支），所以驗的是真的那條路。
  const CH = 'c'.repeat(64);
  const wp = await ctx.newPage();
  const posts = [];
  await wp.route('**/api/open-count*', async (r) => {
    posts.push(r.request().postData());
    await r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });
  const TS = Date.now() - 5000;
  await wp.addInitScript(([ch, key, ts]) => {
    localStorage.setItem('tenki.alert.channel', ch);
    localStorage.setItem(key, JSON.stringify([
      { ts: ts, outcomeTag: 'judged_entered', tradeResult: 'pending' },
    ]));
  }, [CH, 'tenki.alert.outcomes.v1', TS]);
  await wp.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
  await wp.waitForTimeout(2000);
  posts.length = 0;
  await wp.evaluate((ts) => patchOutcome(ts, { tradeResult: 'win' }), TS);
  await wp.waitForTimeout(400);
  check('🔴 寫了結果就回報（提醒不得靠一個過期的數字響）',
    [posts.length, posts[0] && JSON.parse(posts[0]).openCount], [1, 0]);
  await wp.close();
}
{
  // 🔴 機械性的那一道：**每一個**寫 outcome store 的地方後面都要有回報。
  //    上面那幾條只驗得到今天存在的那些寫入點；下一個人加第六個寫入點時，
  //    畫面不會有任何異狀，而提醒會開始靠一個過期的數字響。
  const files = ['apps/preview/decision-alert.js', 'apps/preview/v6/index.html'];
  const missing = [];
  let sites = 0;
  for (const f of files) {
    const lines = readFileSync(join(repoRoot, f), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/localStorage\.setItem\(OUTCOME_STORE_KEY(_V6)?,/.test(line)) return;
      sites += 1;
      const near = lines.slice(i + 1, i + 3).join('\n');
      if (!/reportOpenCount\(/.test(near)) missing.push(`${f}:${i + 1}`);
    });
  }
  checkTruthy('前提：真的有找到寫入點（找不到的話下一條是空的）', sites >= 5);
  check('🔴 每一個 outcome store 的寫入點後面都接著回報', missing, []);
}

// ════════════════════════════════════════════════════════════════
// Runner 帳本：§4 的「進場之後那一半」（founder 2026-11-03「兩個窄事實」）
// ════════════════════════════════════════════════════════════════
// 🔴 這一組守的是三件會安靜失效的事：
//   · **沒答被存成一個值** —— 取消回報之後欄位必須真的不見，不是留一個 null
//     或退回某個預設值（那會把「他沒告訴我們」變成「他沒做」）
//   · **衝突行不跟著重繪** —— 它吃的是旁邊那兩格剛剛改掉的 `tradeResult`，
//     不重繪的話「還在跑 + 達到目標」要等重新開一次詳情才看得到
//   · **晶片擠成一排** —— 390px 下每顆只剩 ~85px，字疊成三行或溢出，
//     而「一根手指答得完」是這一層的設計前提
console.log('\n── Runner 帳本（Session 詳情）──');
{
  const rl = await ctx.newPage();
  const rlErrors = [];
  rl.on('pageerror', (e) => rlErrors.push(e.message));
  const TS_IN = Date.now() - 6 * 3600e3;
  const TS_OUT = Date.now() - 5 * 3600e3;
  await rl.addInitScript(([key, tIn, tOut]) => {
    if (localStorage.getItem('__rlseeded')) return;
    localStorage.setItem('__rlseeded', '1');
    localStorage.setItem(key, JSON.stringify([
      // 判定不成立那一筆：沒有部位可管 → 整組不該出現
      { ts: tOut, symbol: 'NQ1!', templateId: 'MANCINI_FBD', outcomeTag: 'judged_stood_down',
        tradeResult: 'no_entry', durationSec: 60, marks: 0, events: [] },
      // 進場那一筆：結果還沒填
      { ts: tIn, symbol: 'ES1!', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
        tradeResult: 'pending', durationSec: 90, marks: 0, events: [] },
    ]));
  }, ['tenki.alert.outcomes.v1', TS_IN, TS_OUT]);
  await rl.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
  await rl.waitForTimeout(1800);

  /** 開一筆的詳情，回傳帳本那一塊的狀態。 */
  const openAndRead = async (ts) => rl.evaluate((t) => {
    openSessionDetail(t);
    const rows = document.getElementById('sdRunnerRows');
    const vis = (el) => !!el && !el.hidden && el.getBoundingClientRect().height > 0;
    const chipsOf = (id) => [...document.querySelectorAll(`#${id} .tp-chip`)].map((c) => ({
      label: c.textContent.trim(),
      value: c.getAttribute('data-runner-value'),
      picked: c.classList.contains('picked'),
      right: Math.round(c.getBoundingClientRect().right),
      top: Math.round(c.getBoundingClientRect().top),
      h: Math.round(c.getBoundingClientRect().height),
    }));
    const wrap = document.getElementById('sdRunnerChips');
    const wrap2 = document.getElementById('sdSecondLevelChips');
    const conflict = document.getElementById('sdRunnerConflict');
    return {
      shown: vis(rows),
      // 🔴 **量 `hidden` 這個屬性本身**，不只量看不看得見。這兩列住在
      //    「結果回填」那張卡裡，而那張卡對非進場的紀錄本來就是 hidden ——
      //    所以 `vis()` 在 `allowsRunnerLedger()` 壞掉時照樣是 false，
      //    那條斷言會因為**別人**的閘而綠（反向驗證當場抓到：把適用判準
      //    改成「一律問」，18 條全綠）。
      ownGate: rows ? rows.hidden : '(沒有這個節點)',
      first: chipsOf('sdFirstLevelChips'),
      second: chipsOf('sdSecondLevelChips'),
      runner: chipsOf('sdRunnerChips'),
      wrapRight: wrap ? Math.round(wrap.getBoundingClientRect().right) : null,
      wrap2Right: wrap2 ? Math.round(wrap2.getBoundingClientRect().right) : null,
      conflictShown: vis(conflict),
      conflictText: conflict ? conflict.textContent.trim() : '(沒有這個節點)',
      blockText: rows ? rows.textContent : '',
    };
  }, ts);

  const stood = await openAndRead(TS_OUT);
  check('🔴 判定不成立那一筆 → 整組不存在（沒有部位可管，問了會得到關於不存在的部位的答案）',
    stood.shown, false);
  check('🔴 而且是**它自己**收起來的（不是靠外層那張卡）', stood.ownGate, true);

  const entered = await openAndRead(TS_IN);
  check('🔴 進場那一筆 → 兩列都長出來', entered.shown, true);
  check('第一級那一列是共用模組的三顆（這一頁不自己寫清單）',
    entered.first.map((c) => c.value), ['locked', 'not_locked', 'never_reached']);
  // ── 第二級那一列（2026-12-17，缺口 B）──
  check('第二級那一列是共用模組的三顆（同一組值）',
    entered.second.map((c) => c.value), ['locked', 'not_locked', 'never_reached']);
  check('🔴 但不是同一組字 —— 兩列不得讀起來像同一題問了兩次',
    entered.second.map((c) => c.label), ['又鎖了一段', '沒鎖', '沒走到第二級']);
  checkTruthy(`🔴 第二級那 ${entered.second.length} 顆也都在容器裡（390px 下不得溢出）`,
    entered.second.length > 0
    && entered.second.filter((c) => c.right > entered.wrap2Right + 1).length === 0);
  check('🔴 它排在第一級與 runner 之間（紀錄的時間順序）',
    [entered.first[0].top < entered.second[0].top,
      entered.second[0].top < entered.runner[0].top], [true, true]);
  check('🔴 三列一樣都沒有預設值（沒答的時候一顆都不是選中的）',
    entered.second.filter((c) => c.picked), []);
  check('🔴 問的是鎖了沒，不是鎖了幾成 —— 整塊不得出現百分比或口數',
    /%|％|75|25|10 ?%|口|張|手數/.test(entered.blockText), false);
  check('runner 那一列是共用模組的五顆（順序＝越來越是他自己的手）',
    entered.runner.map((c) => c.value),
    ['structure_failed', 'trailed_out', 'cut_early', 'still_running', 'no_runner']);
  check('🔴 沒答的時候一顆都不是選中的（不給預設值）',
    entered.first.concat(entered.runner).filter((c) => c.picked), []);
  // 🔴 一根手指答得完的前提：每一顆晶片都不得溢出，而且不得擠成一排。
  // ⚠️ 顆數從畫面上量到的那一列算出來，不寫死 —— 2026-12-17 加第五顆時，
  //    寫死「四顆」的那兩條訊息會在它們**正確地變紅**的同時變成謊話。
  check(`🔴 那 ${entered.runner.length} 顆晶片都在容器裡（390px 下不得溢出）`,
    entered.runner.filter((c) => c.right > entered.wrapRight + 1), []);
  check('🔴 而且是 2 欄排下來（擠成一排每顆只剩 ~85px）',
    new Set(entered.runner.map((c) => c.top)).size,
    Math.ceil(entered.runner.length / 2));
  // 🔴 第五顆住在自己那一列、左邊那一格：它不得比別人矮，也不得被切掉。
  check('🔴 每一顆的高度一致（最後一顆沒有被壓扁或換行撐高）',
    new Set(entered.runner.map((c) => c.h)).size, 1);
  check('🔴 文案不得評價，也不得出現任何百分比',
    /應該|建議|沒守|違規|失誤|%/.test(entered.blockText), false);
  check('說得出可以不答', /沒答也可以/.test(entered.blockText), true);

  /** 點一顆晶片。 */
  // ⚠️ **容錯，而且回報找不找得到那顆晶片。** 第一版直接
  //    `querySelector(...).click()`，於是「帳本沒被 openSessionDetail 畫出來」
  //    那個破壞讓它拋 TypeError —— 腳本當場死掉、沒有收尾那一行，
  //    失敗數不可信（PLAYBOOK 已記的第三次同款事故）。
  const tap = async (field, value) => {
    const found = await rl.evaluate(([f, v]) => {
      const node = document.querySelector(`[data-runner-field="${f}"][data-runner-value="${v}"]`);
      if (!node) return false;
      node.click();
      return true;
    }, [field, value]);
    await rl.waitForTimeout(150);
    return found;
  };
  const stored = async (ts) => rl.evaluate((t) => {
    const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')) || [];
    const rec = all.find((r) => r.ts === t) || {};
    const other = all.find((r) => r.ts !== t) || {};
    return {
      hasFirst: 'firstLevelLock' in rec,
      firstLevelLock: rec.firstLevelLock === undefined ? '(沒有這一欄)' : rec.firstLevelLock,
      hasSecond: 'secondLevelLock' in rec,
      secondLevelLock: rec.secondLevelLock === undefined ? '(沒有這一欄)' : rec.secondLevelLock,
      hasRunner: 'runnerOutcome' in rec,
      runnerOutcome: rec.runnerOutcome === undefined ? '(沒有這一欄)' : rec.runnerOutcome,
      tradeResult: rec.tradeResult,
      symbol: rec.symbol,
      otherKeys: Object.keys(other).sort().join(','),
      count: all.length,
    };
  }, ts);

  check('前提：那顆晶片真的點得到（點不到的話下面每一條都不可信）',
    await tap('firstLevelLock', 'locked'), true);
  const afterLock = await stored(TS_IN);
  check('點一下就寫進去了', [afterLock.firstLevelLock, afterLock.hasRunner], ['locked', false]);
  check('🔴 只動那一欄（結果、標的都沒被碰到）',
    [afterLock.tradeResult, afterLock.symbol], ['pending', 'ES1!']);
  check('🔴 別人那一筆一欄都沒被碰到',
    afterLock.otherKeys,
    'durationSec,events,marks,outcomeTag,symbol,templateId,tradeResult,ts');
  check('🔴 仍然只有兩筆紀錄（回填不得 push）', afterLock.count, 2);

  // 🔴 這一條是整組裡最重要的：取消回報之後，那一欄必須**真的不見**。
  //    留一個 null 下來，讀端就得去猜 null 是「沒答」還是「答了沒有」。
  await tap('firstLevelLock', 'locked');
  const afterUndo = await stored(TS_IN);
  check('🔴 再點同一顆 ＝ 取消 → 那一欄被刪掉（不是存一個 null）',
    [afterUndo.hasFirst, afterUndo.firstLevelLock], [false, '(沒有這一欄)']);

  // ── 第二級：寫入、取消、以及兩級之間的幾何矛盾（2026-12-17，缺口 B）──
  // 🔴 成對的兩半：**寫得進去**（晶片真的接上第三欄），而且**取消之後真的
  //    不見**（不是留一個 null）。只驗其中一半的話，把第三欄接到 runner 那
  //    一組值上也會全綠 —— 鏡射那兩條三元鏈的 else 分支正是這樣。
  check('前提：第二級那顆晶片真的點得到', await tap('secondLevelLock', 'locked'), true);
  const afterSecond = await stored(TS_IN);
  // ⚠️ 第一級在上面那條「取消」斷言之後是**沒有這一欄**的狀態 —— 所以這裡
  //    順便驗到了更強的一件事：寫第二級不會把第一級復活。
  check('🔴 第二級寫進自己那一欄（不碰第一級、也不寫進 runner）',
    [afterSecond.secondLevelLock, afterSecond.firstLevelLock, afterSecond.hasRunner],
    ['locked', '(沒有這一欄)', false]);
  await tap('secondLevelLock', 'locked');
  const afterSecondUndo = await stored(TS_IN);
  check('🔴 再點同一顆 ＝ 取消 → 那一欄被刪掉（不是存一個 null）',
    [afterSecondUndo.hasSecond, afterSecondUndo.secondLevelLock],
    [false, '(沒有這一欄)']);

  // 🔴 幾何矛盾：第二級在第一級之外，所以「沒走到第一級」＋第二級有答案
  //    不可能同時成立。這一條也驗了衝突行**當場**重繪（不必重開詳情）。
  await tap('firstLevelLock', 'never_reached');
  await tap('secondLevelLock', 'locked');
  const lvlConflict = await rl.evaluate(() => {
    const c = document.getElementById('sdRunnerConflict');
    return { shown: !c.hidden, text: c.textContent.trim() };
  });
  check('🔴 沒走到第一級卻在第二級有答案 → 衝突行當場出現', lvlConflict.shown, true);
  checkTruthy(`🔴 而且說的是這個矛盾，不是「還在跑」那一句（實際：${lvlConflict.text}）`,
    /第二級在第一級之外/.test(lvlConflict.text));
  check('🔴 衝突只說發生了什麼，不說誰錯',
    /應該|建議|錯|違規|失誤/.test(lvlConflict.text), false);
  // 🔴 反面：第一級沒鎖、第二級鎖了是**說得通**的回報，不得被擋成矛盾。
  await tap('firstLevelLock', 'not_locked');
  const lvlOk = await rl.evaluate(() => !document.getElementById('sdRunnerConflict').hidden);
  check('🔴 第一級沒鎖 + 第二級鎖了 → 不是衝突（價格兩級都走過）', lvlOk, false);
  // 收乾淨：把這一段塞進去的兩欄取消掉，後面那幾條吃的是原本的 fixture。
  await tap('firstLevelLock', 'not_locked');
  await tap('secondLevelLock', 'locked');
  const cleaned = await stored(TS_IN);
  check('前提：這一段自己收乾淨了（後面幾條吃的是原本的 fixture）',
    [cleaned.hasFirst, cleaned.hasSecond], [false, false]);

  // ── 衝突：還在跑 + 已經結束 ──
  await tap('runnerOutcome', 'still_running');
  const running = await rl.evaluate(() => ({
    stored: (JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')) || [])
      .map((r) => r.runnerOutcome).filter(Boolean),
    conflictShown: !document.getElementById('sdRunnerConflict').hidden,
  }));
  check('「還在跑」+ 結果還是 pending → 沒有衝突（這是正常狀態）',
    [running.stored, running.conflictShown], [['still_running'], false]);

  // 點結果晶片 → 衝突行要**當場**出現，不必重新開一次詳情
  await rl.evaluate(() => {
    document.querySelector('#sdBackfillChips [data-trade-result="profit_taken"]').click();
  });
  await rl.waitForTimeout(200);
  const conflicted = await rl.evaluate(() => {
    const c = document.getElementById('sdRunnerConflict');
    return { shown: !c.hidden, text: c.textContent.trim() };
  });
  check('🔴 改了結果之後衝突行當場出現（不必重新開一次詳情）', conflicted.shown, true);
  check('🔴 衝突只說發生了什麼，不說誰錯',
    /不會同時成立/.test(conflicted.text) && !/應該|錯|違規/.test(conflicted.text), true);
  // ── 衝突的另一條路：出場時刻（不是只看 tradeResult）──
  // 🔴 成對的另一半。只餵 `tradeResult` 那一半的話，把 `closedAt` 那條判準
  //    拿掉**18 條全綠**（反向驗證當場抓到）。domain 的單元測試有驗，
  //    但**鏡射**那一份沒有 —— 而畫面吃的是鏡射。
  // ⚠️ fixture 刻意是「結果還是 pending、卻已經有出場時刻」：舊版本寫下的
  //    紀錄真的會長這樣（`undoLaterEntryPatch` 會清掉 `closedAt` 就是為了它）。
  const TS_ODD = Date.now() - 4 * 3600e3;
  await rl.evaluate(([key, ts]) => {
    const all = JSON.parse(localStorage.getItem(key)) || [];
    all.push({
      ts, symbol: 'CL1!', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
      tradeResult: 'pending', closedAt: ts + 600000, runnerOutcome: 'still_running',
      durationSec: 90, marks: 0, events: [],
    });
    localStorage.setItem(key, JSON.stringify(all));
  }, ['tenki.alert.outcomes.v1', TS_ODD]);
  const odd = await openAndRead(TS_ODD);
  check('🔴 「還在跑」碰上出場時刻也是衝突（不是只看結果那一欄）',
    [odd.conflictShown, /不會同時成立/.test(odd.conflictText)], [true, true]);

  check('🔴 這一頁沒有任何 page error（渲染函式一拋，後面每一條斷言都不可信）',
    rlErrors, []);
  await rl.close();
}

// ════════════════════════════════════════════════════════════════
// 詳情頁的「進場前看到的確認」（§7 step 3）—— 寫得進去還要看得到
// ════════════════════════════════════════════════════════════════
// 🔴 這一段的存在理由是一個真的 bug：第一版把這一列塞在「結果回填」那張卡裡，
//    而那張卡 `hidden = outcomeTag !== 'judged_entered'` —— 於是
//    「還沒看到 ＋ 不成立·我不做」（方法論做對的那個配對）在畫面上永遠不存在，
//    而渲染函式還一邊把自己的 `hidden` 設 false、一邊回報成功。
//    所以下面每一條都**同時**量「自己的 hidden」與「真的有高度」。
{
  const cf = await ctx.newPage();
  const cfErrors = [];
  cf.on('pageerror', (e) => cfErrors.push(e.message));
  const T_STOOD = Date.now() - 9 * 3600e3;   // 不成立 + 還沒看到（曾經整張卡不見）
  const T_ENTER = Date.now() - 8 * 3600e3;   // 進場 + Acceptance
  const T_NONE = Date.now() - 7 * 3600e3;    // 進場 + 沒答 → 整張卡不顯示
  await cf.addInitScript(([key, a, b, c]) => {
    if (localStorage.getItem('__cfseeded')) return;
    localStorage.setItem('__cfseeded', '1');
    localStorage.setItem(key, JSON.stringify([
      { ts: a, symbol: 'ES1!', templateId: 'MANCINI_FBD', outcomeTag: 'judged_stood_down',
        tradeResult: 'no_entry', durationSec: 60, marks: 0, events: [],
        anchorPrice: 6851, fbdConfirmation: 'not_yet_seen' },
      { ts: b, symbol: 'ES1!', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
        tradeResult: 'pending', durationSec: 90, marks: 0, events: [],
        anchorPrice: 7223, fbdConfirmation: 'acceptance' },
      { ts: c, symbol: 'ES1!', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
        tradeResult: 'pending', durationSec: 90, marks: 0, events: [], anchorPrice: 7223 },
    ]));
  }, ['tenki.alert.outcomes.v1', T_STOOD, T_ENTER, T_NONE]);
  await cf.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
  await cf.waitForTimeout(1800);
  const readConfirm = async (ts) => cf.evaluate((t) => {
    openSessionDetail(t);
    const row = document.getElementById('sdConfirmRow');
    const r = row ? row.getBoundingClientRect() : null;
    return {
      // 🔴 兩個都量：`hidden` 是**我自己**的閘，高度才證明它真的在畫面上。
      ownHidden: row ? row.hidden : '(沒有這個節點)',
      hasHeight: !!r && r.height > 0,
      text: row ? row.textContent.replace(/\s+/g, ' ').trim() : '',
    };
  }, ts);

  const stood = await readConfirm(T_STOOD);
  check('🔴 「不成立·我不做」那一筆也看得到確認（它自己的閘是開的）', stood.ownHidden, false);
  check('🔴 而且它真的有高度（曾經因為父卡 hidden 而整張不見）', stood.hasHeight, true);
  checkTruthy(`「還沒看到」＋錨點都說出來（${stood.text}）`,
    /還沒看到/.test(stood.text) && /6,851\.00/.test(stood.text));

  const entered = await readConfirm(T_ENTER);
  check('進場那一筆看得到', [entered.ownHidden, entered.hasHeight], [false, true]);
  checkTruthy(`Acceptance ＋ 錨點（${entered.text}）`,
    /Acceptance/.test(entered.text) && /7,223\.00/.test(entered.text));

  const none = await readConfirm(T_NONE);
  check('🔴 沒答 → 整張卡不顯示（不印「—」，也不印「還沒看到」）', none.ownHidden, true);
  check('🔴 而且畫面上真的沒有它', none.hasHeight, false);

  check('🔴 這一頁沒有任何 page error', cfErrors, []);
  await cf.close();
}

// ════════════════════════════════════════════════════════════════
// Session 清單的「下面還有」—— 它報的是事實，不是裝飾
// ════════════════════════════════════════════════════════════════
// founder 2026-11-09 實走：「這個頁面無法上下滑動，最下方 Mancini-FBD 被遮擋」。
// 量出來的是：清單**捲得動**（視窗高 ×筆數每一種組合都捲得動，捲到底也一定
// 脫離底座），但 FDCB 那顆藥丸是**不透明**的（`--fdcb-bg: var(--n-950/900)`），
// 最後一張卡被它切一半 —— 而捲軸是隱藏的，所以畫面讀起來就是「到這裡為止」。
// ⚠️ 照實說：「完全捲不動」那一半**我重現不出來**，所以這一組守的是
//    「看得出還有東西」，不是「它會捲」。
//
// 🔴 要在真機的條件下量：上方安全區（瀏海）在 Chromium 的 `env()` 是 0，
//    不補回來就會多出 59px 的預算 —— 那正是「我這邊看起來沒事」的來源。
console.log('\n── Session 清單的「下面還有」──');
{
  const sp = await ctx.newPage();
  const spErrors = [];
  sp.on('pageerror', (e) => spErrors.push(e.message));
  const now = Date.now();
  // ⚠️ 9 筆不是隨便挑的：2026-11-09 把首屏壓緊之後，393×852 一次就放得下 7 筆
  //    —— 原本的 7 筆種子會讓下面「真的捲得動」那條前提自己垮掉。
  const recs = [0.2, 0.6, 16, 33, 120, 170, 220, 270, 300].map((h, i) => ({
    ts: now - h * 3600e3, symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
    outcomeTag: i % 2 ? 'judged_entered' : 'judged_stood_down',
    tradeResult: i % 2 ? 'profit_taken' : 'no_entry', durationSec: 13 + i, marks: 0, events: [],
  }));
  // 🔴 `addInitScript` **每一次導頁／重載都會再跑一次** —— 少了這個旗標，
  //    下面「只留 3 筆再 reload」會被它覆寫回 9 筆，於是「沒東西可捲」那條
  //    永遠驗不到（實際踩到：它回報還剩 81px）。strip-color 早就記過這一條。
  await sp.addInitScript((rs) => {
    if (localStorage.getItem('__dcseeded')) return;
    localStorage.setItem('__dcseeded', '1');
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(rs));
    localStorage.setItem('tenki.app.onboarded.v1', String(Date.now()));
  }, recs);
  await sp.setViewportSize({ width: 393, height: 852 });
  await sp.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
  await sp.waitForFunction(() => {
    const el = document.getElementById('tenki-splash');
    return !el || el.getBoundingClientRect().height === 0 || getComputedStyle(el).opacity === '0';
  }, null, { timeout: 15000 }).catch(() => {});
  await sp.evaluate(() => document.getElementById('tenki-splash')?.remove());
  await sp.evaluate(() => {
    const st = document.createElement('style');
    st.textContent = ':root{--top-safe:calc(59px + 14px)}';   // iPhone 瀏海
    document.head.appendChild(st);
  });
  // 🔴 這裡原本有一行 `dispatchEvent(new Event('resize'))`，而它正是讓下面
  //    「提示要在」那條**空轉**的原因：`syncSessionMore()` 在渲染當下算出來的
  //    `clientHeight` 還不是最終值，於是提示被收起來，而**沒有任何事件會再叫
  //    它** —— 除了這支 harness 自己補的那一下 resize。
  //    也就是說：斷言測到的是「resize 之後會對」，而使用者永遠不會 resize。
  //    2026-11-10 實測（12 筆）：載入後 hidden=true，而同一瞬間還剩 326px。
  //    拿掉這一行之後它當場紅 → 才是真的在量 founder 會遇到的那件事。
  await sp.waitForTimeout(400);

  const read = () => sp.evaluate(() => {
    const body = document.querySelector('#session-screen .session-body');
    const more = document.getElementById('sessionMore');
    return {
      left: Math.round(body.scrollHeight - body.scrollTop - body.clientHeight),
      more: more ? !more.hidden : null,
      moreHit: more ? getComputedStyle(more).pointerEvents : null,
    };
  });

  // 🔴 首屏到底看得到幾筆 —— 「壓緊一點」買到的就是這個數字（founder 2026-11-09）。
  //    決策紀錄是這個產品會複利的那個資產，第一眼看到幾筆是它的門面。
  //    實測（393×852 含瀏海）：頂部從 194px 壓到 157px → 6 筆變 **7 筆**。
  const firstScreen = await sp.evaluate(() => {
    const body = document.querySelector('#session-screen .session-body');
    const bar = document.querySelector('[class*="fdcb"]');
    const limit = bar.getBoundingClientRect().top;
    const bodyTop = body.getBoundingClientRect().top;
    const list = document.getElementById('sessionList');
    return {
      full: [...document.querySelectorAll('#session-screen .session-item')]
        .filter((c) => { const b = c.getBoundingClientRect();
          return b.top >= bodyTop - 1 && b.bottom <= limit + 0.5; }).length,
      header: Math.round(list.getBoundingClientRect().top - bodyTop),
    };
  });
  checkTruthy(`🔴 首屏（393×852 含瀏海）至少看得到 7 筆完整紀錄（實測 ${firstScreen.full} 筆，頂部 ${firstScreen.header}px）`,
    firstScreen.full >= 7);

  const top = await read();
  checkTruthy(`前提：7 筆在 393×852（含瀏海）真的捲得動（實測還剩 ${top.left}px）`, top.left > 0);
  check('🔴 還有東西沒看到時，提示要在', top.more, true);
  check('提示不得吃掉任何一下點擊', top.moreHit, 'none');

  // 捲到底 → 提示收起來（它是事實，不是裝飾）
  await sp.evaluate(() => {
    const body = document.querySelector('#session-screen .session-body');
    body.scrollTop = body.scrollHeight;
  });
  await sp.waitForTimeout(300);
  const end = await read();
  check(`🔴 捲到底提示就收起來（還剩 ${end.left}px）`, [end.left <= 4, end.more], [true, false]);

  // 捲到底之後，最後一張卡必須完全脫離那顆不透明的底座
  const clear = await sp.evaluate(() => {
    const cards = [...document.querySelectorAll('#session-screen .session-item')];
    const last = cards[cards.length - 1];
    const bar = document.querySelector('[class*="fdcb"]');
    const lb = last.getBoundingClientRect();
    const bb = bar.getBoundingClientRect();
    const hit = document.elementFromPoint(lb.left + lb.width / 2, lb.bottom - 6);
    return { gap: Math.round(bb.top - lb.bottom), self: hit ? hit.className.includes('session-item') : false };
  });
  check(`🔴 捲到底後最後一張卡脫離底座（間距 ${clear.gap}px）`,
    [clear.gap >= 0, clear.self], [true, true]);

  // 東西不多的時候，提示一次都不該出現
  await sp.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'));
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(all.slice(0, 3)));
  });
  await sp.reload({ waitUntil: 'domcontentloaded' });
  await sp.waitForTimeout(2000);
  await sp.evaluate(() => document.getElementById('tenki-splash')?.remove());
  // ⚠️ reload 把上面注入的瀏海樣式沖掉了 —— 不補回來，這一條就是在一個
  //    比真機寬鬆 59px 的世界裡宣告「沒東西可捲」。
  await sp.evaluate(() => {
    const st = document.createElement('style');
    st.textContent = ':root{--top-safe:calc(59px + 14px)}';
    document.head.appendChild(st);
  });
  // 🔴 同上：這裡也不再補 resize，提示必須在**載入當下**就說實話。
  await sp.waitForTimeout(400);
  const few = await read();
  check(`🔴 沒東西可捲時提示不得出現（還剩 ${few.left}px）`, [few.left <= 4, few.more], [true, false]);
  check('這一頁沒有 page error', spErrors, []);
  await sp.close();
}

// ═══════════════════════════════════════════════════
// 使用者看得到的地方不得出現彩色 emoji
//
// 🔴 這不是品味問題，是三件可以講清楚的事：
//   ① emoji 由**作業系統**畫 —— 同一個字在 iOS 是 Apple 的 3D 彩圖、Android 是
//      Noto、Windows 又另一套。一個賣給全球使用者的訂閱產品，它的圖示不能
//      「看使用者的手機而定」，那等於沒有品牌。
//   ② 彩色 emoji 吃不到這個產品的顏色語意（gold=SECURED、cyan=ACTIVE、
//      燒橙=Strain）。一顆紅色 🎯 放在「還沒有資料」的畫面上，顏色本身就在說謊。
//   ③ 這個 repo 本來就有筆畫圖示系統（24×24、fill:none、currentColor）——
//      emoji 是例外不是慣例。
// founder 2026-11-11 實走 Session 空狀態：「會顯示 AI 的小圖示(emoji)
// 這會降低商業價值」。當時全 app 有 24 處，他只看到其中一處。
//
// ⚠️ 只掃**使用者看得到的字串**：註解不算（🔴/⚠️ 是給讀 code 的人看的標記，
//    而且它們是這份 codebase 的語彙）。判準＝該行去掉註解前綴後仍有彩色象形字。
console.log('\n── 使用者看得到的地方不得有彩色 emoji ──');
{
  // 彩色象形區段；刻意**不含** ✓✗▾›─═ 這類排版記號（它們是單色字型字符，
  // 跨平台長得一樣，不是 emoji）。
  const PICTO = /[\u{1F300}-\u{1FAFF}\u{2728}\u{26A1}\u{2764}\u{1F000}-\u{1F0FF}]/u;
  const SKIP = new Set(['🔴', '🟢', '🟡', '⚠']);
  const targets = ['apps/preview/v6/index.html', 'apps/preview/decision-alert.html',
                   'apps/preview/decision-alert.js'];
  // 🔴 **先把註解整段挖掉，再掃** —— 不能只看行首。
  //    第一版用「這一行是不是以 // 或 * 開頭」判斷，結果區塊註解的**續行**
  //    （中文註解常常這樣換行）被當成使用者字串，兩個自己寫的註解立刻誤報。
  //    閘門的形狀要跟證據的形狀對齊：註解是**區段**，不是行。
  //    換成空白保留行號，這樣報出來的位置還是對的。
  const stripComments = (src) => src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
  const offenders = [];
  for (const rel of targets) {
    const text = stripComments(readFileSync(join(repoRoot, rel), 'utf8'));
    text.split('\n').forEach((line, i) => {
      const found = [...line].filter((ch) => PICTO.test(ch) && !SKIP.has(ch));
      if (found.length > 0) offenders.push(`${rel}:${i + 1} ${found.join('')} → ${line.trim().slice(0, 60)}`);
    });
  }
  check(`🔴 三個主要畫面的使用者字串沒有彩色 emoji（掃到 ${offenders.length} 處）`, offenders, []);
}

// ── 底部浮動計時條：收起來要真的離開畫面，顯示時不得蓋住事件鏈 ──
//
// 🔴 **這條 bug 在 env=0 的測試環境裡是看不見的，所以斷言必須自己把 inset 放回去。**
// founder 2026-11-25 實機截圖：畫面底部有一張被裁掉的卡片，右邊露出 `00:00` ——
// 而那一刻根本沒有決策在跑。那是 `.timer-bar` 收起來時沒收乾淨。
//
// 舊碼 `transform: translateY(140%)`：百分比算的是**它自己的高度**，但要離開
// 畫面需要走「高度 ＋ `bottom` 偏移」。在 headless 的 env=0 下 bottom 只有 12px，
// 140%×64=89.6 > 64+12=76 → **剛好清得掉，測試永遠綠**；一到 iPhone
// （inset 34 → bottom 46）就需要 110px，於是漏 20.4px 在畫面上。
// ⚠️ 而且**條越矮露越多**（實測 38px 高時露 30.8px），跟直覺相反。
//
// 第二件事：事件鏈的底部預留舊碼寫死 76px，而這條橫幅有四個子元素，
// 實測高度 **38–110px** 在動 —— 有關鍵價位時蓋住事件鏈最後 25px，而那幾列
// **捲不出來**（它們在捲動容器的下緣之外，不在容器裡面）。
//
// ⚠️ **模擬只設 `--safe-b`，不碰被測的那兩條規則。** 第一版探針用 `!important`
// 蓋掉 transform 與 margin，於是它量的是探針裡的算術 —— 把頁面改回 140% 照樣綠。
// 現在三種破壞（transform 回 140%／margin 回 76px／拿掉 ResizeObserver）
// 都親眼看它紅過才留下這段。
console.log('\n── 底部浮動計時條（收起要離開畫面、顯示不得蓋住事件鏈）──');
{
  const SAFE_BOTTOM = 34;   // iPhone 14/15 Pro 的 home indicator
  const bottomPage = await ctx.newPage();
  await bottomPage.setViewportSize({ width: 393, height: 852 });
  await bottomPage.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  // 只模擬 inset 與關掉轉場（要量的是**停住之後**的幾何，不是動畫中途的位置）
  await bottomPage.addStyleTag({ content: `:root{--safe-b:${SAFE_BOTTOM}px}.timer-bar{transition:none !important}` });
  await bottomPage.waitForTimeout(1200);

  // 🔴 **錨點那一行先問產品，不要自己打字。**
  //    這組 fixture 是寫死的字串，而它守的是**上限類**的東西（收起來露幾
  //    像素、蓋不蓋住事件鏈）—— 一旦 `renderDecisionBar()` 產生的字變長，
  //    這整段就在守一個產品已經不會產生的版面，而且照樣全綠。
  //    2026-12-11 實際發生：錨點加上「· 非接受門檻」之後，fixture 的
  //    `關鍵價位 5,812.25` 只剩真實長度的一半。
  //    所以先種一筆進行中的決策、重載、**讀畫面上真的那一行**，拿它當 fixture。
  const realAnchor = await bottomPage.evaluate(async () => {
    const now = Date.now();
    localStorage.setItem('tenki.v6.activeDecision.v1', JSON.stringify({
      symbol: 'ES1!', name: 'Mancini FBD',
      startedAtMs: now - 30_000, expiresAtMs: now + 30 * 60_000,
      anchorPrice: 5812.25,
    }));
    return true;
  });
  checkTruthy('前提：種得進去那筆進行中的決策', realAnchor === true);
  await bottomPage.reload({ waitUntil: 'domcontentloaded' });
  await bottomPage.addStyleTag({ content: `:root{--safe-b:${SAFE_BOTTOM}px}.timer-bar{transition:none !important}` });
  await bottomPage.waitForTimeout(900);
  const anchorFromProduct = await bottomPage.evaluate(
    () => document.getElementById('watchAnchor').textContent);
  // 🔴 空字串是 renderer 沒跑（或錨點被擋掉）—— 那會讓下面整組 fixture 退回
  //    「沒有錨點」的矮形狀，而這一段的全部意義就是量最高的那一種。
  //    「量不到」必須是硬失敗，不是靜靜走過去。
  checkTruthy(`🔴 真 renderer 產出的錨點行（${JSON.stringify(anchorFromProduct)}）`,
    typeof anchorFromProduct === 'string' && anchorFromProduct.length > 0);
  check('🔴 門檻跟 /v3/ 判定列逐字同一種講法（錨點 + 該商品偏移）',
    anchorFromProduct, '關鍵價位 5,812.25 · 非接受門檻 5,817.25');

  // 四種真實內容組合 → 四種高度。上限類的斷言要用**最壞形**，不是「一般」那個。
  const CASES = [
    ['只有時鐘列', { anchor: '', back: false, update: '' }],
    ['預設（＋回程提示）', { anchor: '', back: true, update: '' }],
    ['有關鍵價位', { anchor: anchorFromProduct, back: true, update: '' }],
    ['再加一行更新', { anchor: anchorFromProduct, back: true, update: '價位再次觸發 · 已聚合' }],
  ];
  const peeks = [];
  const overlaps = [];
  const heights = [];
  for (const [, c] of CASES) {
    const r = await bottomPage.evaluate(async (cc) => {
      const bar = document.getElementById('timerBar');
      document.getElementById('timerLabel').textContent = 'ES1!';
      document.getElementById('watchAnchor').textContent = cc.anchor;
      document.getElementById('timerBack').style.display = cc.back ? '' : 'none';
      const up = document.getElementById('timerUpdate');
      up.textContent = cc.update; up.classList.toggle('show', !!cc.update);
      bar.classList.add('show');
      // 兩幀：讓 ResizeObserver 把 --timer-bar-h 寫上去之後再量
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      const shownTop = bar.getBoundingClientRect().top;
      const h = bar.getBoundingClientRect().height;
      const logBottom = document.querySelector('.log-list').getBoundingClientRect().bottom;
      bar.classList.remove('show');
      const peek = window.innerHeight - bar.getBoundingClientRect().top;
      return { h: +h.toFixed(1), peek: +peek.toFixed(1), gap: +(shownTop - logBottom).toFixed(1) };
    }, c);
    heights.push(r.h);
    // 收起來時**一個像素都不該露**。留 0.5px 是次像素捨入，不是容忍。
    if (r.peek > 0.5) peeks.push(`${r.h}px 高時露 ${r.peek}px`);
    if (r.gap < -0.5) overlaps.push(`${r.h}px 高時蓋住事件鏈 ${-r.gap}px`);
  }
  // 先證明這組 fixture 真的涵蓋到會出事的高度 —— 否則上面兩條是死斷言。
  checkTruthy(`🔴 四種內容真的產生不同高度（${heights.join(' / ')}px），不是同一個形狀量四次`,
    new Set(heights).size === 4 && Math.max(...heights) - Math.min(...heights) > 40);
  check('🔴 計時條收起來時完全離開畫面（四種高度）', peeks, []);
  check('🔴 計時條顯示時不蓋住事件鏈（四種高度）', overlaps, []);
  await bottomPage.close();
}

// ════════════════════════════════════════════════════════════════
// 上限到了「先問一句再收」（founder 2026-12-11）
// ════════════════════════════════════════════════════════════════
// 在這之前，等到上限的那一筆一律靜靜記成「沒有做出判定」＝ 不算紀律。
// 可是「我等了、Acceptance 沒來、所以我不做」正是方法論 §7 第 7 步
// （無觸發 → 不交易）—— 系統運作得最好的樣子被記成了違規。
//
// 兩個入口都要守，而它們的閘不一樣：
//   A. running interval（人就在畫面前）—— 沒有日期閘。
//   B. resumeActiveDecision()（App 被清出記憶體之後回來）—— **只問今天**。
//
// 🔴 這一段最容易靜默壞掉的地方不是「有沒有問」，是**那個數字**：
//    底座印的是 `elapsed`，而 iOS 凍住背景分頁的 setInterval 之後它量的是
//    「他隔多久才把 App 打開」（實測 41:20）。所以下面直接驗畫面上沒有數字。
console.log('\n── 上限到了先問一句再收 ──');
{
  const cp = await ctx.newPage();
  const cpErrors = [];
  cp.on('pageerror', (e) => cpErrors.push(e.message));
  await cp.setViewportSize({ width: 390, height: 700 });
  await cp.goto(`${base}/v3/`, { waitUntil: 'domcontentloaded' });
  await cp.waitForFunction(() => !document.getElementById('tenki-splash'), null, { timeout: 15000 });

  // ── A. 人就在畫面前：真的起跑一筆守望決策，再把起跑時刻往回撥過上限 ──
  // 🔴 不是直接呼叫 askCeilingClosure() —— 那會驗到我自己的函式而不是
  //    「interval 真的會走到那個出口」。往回撥 startedAtMs 是**真 elapsed**
  //    的來源（elapsedNow() 讀它），跟 iOS 回前景時的情況同一個形狀。
  const started = await cp.evaluate(() => {
    // 守望 ＝ Lab 開關開 **且** 當前模板是交易者模板（watchMode() 的兩個條件）。
    localStorage.setItem('tenki.v6.decisionDiscipline.v1', '1');
    localStorage.setItem('tenki.v6.lastTemplate.v1', 'MANCINI_FBD');
    localStorage.removeItem('tenki.alert.outcomes.v1');
    localStorage.removeItem('tenki.v6.activeDecision.v1');
    return true;
  });
  checkTruthy('前提：守望開關打得開', started);
  await cp.reload({ waitUntil: 'domcontentloaded' });
  await cp.waitForFunction(() => !document.getElementById('tenki-splash'), null, { timeout: 15000 });
  const liveOk = await cp.evaluate(() => {
    // idle → ready → running
    window.nextState(); window.nextState();
    return typeof sess !== 'undefined' && !!sess && !!sess.watch;
  });
  check('🔴 前提：這一筆真的是守望模式（否則整段守的是倒數模板）', liveOk, true);

  // ⚠️ 等一拍 interval 再量。`setState('running')` 先跑 renderFdcb()，而那一支在
  //    守望模式下仍然寫倒數模板的段標籤（實測第一秒印 'Observe'）——
  //    一秒後 tickFdcb() 才把它改成守望的字。那一秒的瑕疵是既有的，不在這一刀裡。
  await cp.waitForTimeout(1200);
  const beforeAsk = await cp.evaluate(() => ({
    seg: document.getElementById('fdcbSeg').textContent,
    asked: !!(sess && sess.ceilingAsked),
    noneHidden: document.getElementById('wjNone').hidden,
    qHidden: document.getElementById('wjCeilingQ').hidden,
  }));
  check('還沒到上限時底座照舊', beforeAsk.seg, '結構守望 · 點一下判定');
  check('還沒到上限時沒有那一問', [beforeAsk.asked, beforeAsk.noneHidden, beforeAsk.qHidden],
    [false, true, true]);

  // 往回撥 31 分鐘（上限 30 分）。interval 每秒跑一次，等兩拍。
  await cp.evaluate(() => { sess.startedAtMs -= 31 * 60 * 1000; });
  await cp.waitForTimeout(2300);

  const asked = await cp.evaluate(() => {
    const panel = document.getElementById('watchJudge');
    const q = document.getElementById('wjCeilingQ');
    const none = document.getElementById('wjNone');
    const vis = [...document.querySelectorAll('#watchJudge .wj-btn:not([hidden])')];
    const box = (el) => { const r = el.getBoundingClientRect(); return { h: Math.round(r.height), w: Math.round(r.width) }; };
    return {
      open: panel.classList.contains('open'),
      asked: !!(sess && sess.ceilingAsked),
      qText: q.textContent,
      qLines: q.getClientRects().length,
      qTrunc: q.scrollWidth > q.clientWidth,
      nShown: !none.hidden && none.getBoundingClientRect().height > 0,
      time: document.getElementById('fdcbTime').textContent,
      seg: document.getElementById('fdcbSeg').textContent,
      // 三顆出口的長相：同高、同底色、同邊框粗細 ＝ 等重（公平訂閱那條的同一個精神）
      btnTexts: vis.map((b) => b.textContent),
      heights: vis.map((b) => box(b).h),
      bgs: vis.map((b) => getComputedStyle(b).backgroundColor),
      opacities: vis.map((b) => getComputedStyle(b).opacity),
      // 🔴 等重也包含「沒有一顆被語意色標起來」：三顆的 color 要一樣
      colors: vis.map((b) => getComputedStyle(b).color),
      // 面板不得蓋住底座（它是 bottom 錨定、往上長的）
      panelBottom: Math.round(panel.getBoundingClientRect().bottom),
      dockTop: Math.round(document.getElementById('fdcb').getBoundingClientRect().top),
      // 時鐘真的停了嗎 —— interval 被清掉才算停
      intervalCleared: typeof runningInterval !== 'undefined' && runningInterval === null,
      // 🔴 安全網：還沒答之前標記**不得**被清掉（頁面死掉要靠它收成紀錄）
      markerAlive: !!localStorage.getItem('tenki.v6.activeDecision.v1'),
      marks: sess.marks,
    };
  });
  check('🔴 A. interval 真的走到「先問一句」而不是直接收', [asked.open, asked.asked], [true, true]);
  check('那一問的字就是問「剛剛那一段你做了什麼」', asked.qText, '上限到了 — 剛剛那一段你做了什麼');
  check('🔴 那一問只有 1 行而且沒被截斷（nowrap + ellipsis 會靜默吃尾巴）',
    [asked.qLines, asked.qTrunc], [1, false]);
  check('🔴 第三顆出口真的在畫面上（不是只有 hidden=false）', asked.nShown, true);
  check('三個出口，一個都不少', asked.btnTexts, ['成立 · 我進場了', '不成立 · 我不做', '沒有判定']);
  check('🔴 **畫面上沒有數字** —— elapsed 這時量的是「他隔多久才開 App」', asked.time, '上限到了');
  check('底座那一列說得出下一步在哪裡', asked.seg, '點一下補答');
  check('🔴 時鐘真的停了（interval 清掉，不是只有畫面不更新）', asked.intervalCleared, true);
  check('🔴 三個出口等高（等重）', new Set(asked.heights).size, 1);
  check('🔴 三個出口同底色（沒有一顆被做暗或做亮）', new Set(asked.bgs).size, 1);
  check('🔴 三個出口同不透明度', new Set(asked.opacities).size, 1);
  check('🔴 三個出口同字色（沒有語意色替他的交易打分）', new Set(asked.colors).size, 1);
  checkTruthy(`🔴 那一問的面板不蓋住底座（面板底 ${asked.panelBottom} ≤ 底座頂 ${asked.dockTop}）`,
    asked.panelBottom <= asked.dockTop);
  check('🔴 還沒答之前跨頁標記還活著（頁面死掉的安全網）', asked.markerAlive, true);

  // 🔴 上限之後不得再長出標記：時鐘停了，再記下去的 `t` 會寫一個超過上限的時刻。
  const afterMark = await cp.evaluate(() => { window.logEvent(); return sess.marks; });
  check('🔴 上限那一問掛著時「標記」是惰性的', afterMark, asked.marks);

  // 🔴 補答「不成立 · 我不做」—— 這一筆以前是 0% 紀律，現在是 100%，
  //    而這正是要跟 founder 說清楚的那件事：答題會讓紀律可以回溯取得。
  await cp.evaluate(() => { document.querySelector('#watchJudge .wj-out').click(); });
  await cp.waitForTimeout(600);
  const rec = await cp.evaluate(() => {
    const all = JSON.parse(localStorage.getItem(window.TENKI_OUTCOME.STORE_KEY)) || [];
    const r = all[all.length - 1];
    return {
      tag: r.outcomeTag,
      endedBy: r.endedBy,
      dur: r.durationSec,
      hasDurKey: Object.prototype.hasOwnProperty.call(r, 'durationSec'),
      src: r.judgedAtSource,
      ceiling: window.TENKI_OUTCOME.endedByCeiling(r),
      atCeiling: window.TENKI_OUTCOME.judgedAtCeiling(r),
      disciplined: window.TENKI_OUTCOME.isDisciplined(r.outcomeTag),
      markerGone: !localStorage.getItem('tenki.v6.activeDecision.v1'),
    };
  });
  check('🔴 補答「我不做」記成做出判定（§7 第 7 步，不是違規）', rec.tag, 'judged_stood_down');
  check('🔴 而且它算紀律 —— 答題會讓紀律可以回溯取得', rec.disciplined, true);
  check('🔴 撞上限是時間的事實：endedBy 照樣標 ceiling', rec.endedBy, 'ceiling');
  check('🔴 durationSec 是 null 而不是 41:20（也不是夾到 30:00）', rec.dur, null);
  check('   而且那一欄真的存在（分得出「沒有這一欄」）', rec.hasDurKey, true);
  check('🔴 endedByCeiling() 已經不問 outcomeTag 了', rec.ceiling, true);
  check('🔴 判定來源標成補答（補答 ≠ 當場按，同 enteredAtSource 的紀律）',
    rec.src, 'ceiling_prompt');
  check('🔴 judgedAtCeiling() 認得它', rec.atCeiling, true);
  check('收束之後跨頁標記才清掉', rec.markerGone, true);

  // 🔴 讀端：以前這一筆的副標會印「超過 30:00 未判定」—— 他明明答了「我不做」。
  //    `endedByCeiling` 對「補答過」與「沒答」兩種都真，所以副標不能只問它。
  const sub = await cp.evaluate(() => {
    location.hash = '#session';
    const all = JSON.parse(localStorage.getItem(window.TENKI_OUTCOME.STORE_KEY)) || [];
    openSessionDetail(all[all.length - 1].ts);
    return document.getElementById('sdSubtitle').textContent;
  });
  checkTruthy(`🔴 詳情副標不再說「未判定」（${sub}）`, !/未判定/.test(sub));
  checkTruthy(`🔴 而且它說得出那是上限到了才判定的（${sub}）`, /上限到了才判定/.test(sub));
  checkTruthy(`🔴 不等式照舊 —— 我們知道它超過上限，不知道他考慮了多久（${sub}）`,
    /超過 30:00/.test(sub));

  // ── 「沒有判定」那一顆：合法組合，但不是「補答一個判定」 ──
  await cp.evaluate(() => {
    localStorage.removeItem(window.TENKI_OUTCOME.STORE_KEY);
  });
  await cp.reload({ waitUntil: 'domcontentloaded' });
  await cp.waitForFunction(() => !document.getElementById('tenki-splash'), null, { timeout: 15000 });
  const guard = await cp.evaluate(() => {
    window.nextState(); window.nextState();
    const before = STATES[stateIdx];
    // 🔴 平常按不到那顆，連程式呼叫也要擋 —— 一個「什麼都不是」的出口
    //    如果平常也按得到，它就是逃生門，而逃生門會把判定整個抽空。
    window.judgeWatch('abandoned');
    return { before, after: STATES[stateIdx] };
  });
  check('🔴 沒到上限時 judgeWatch("abandoned") 是惰性的（不是逃生門）',
    [guard.before, guard.after], ['running', 'running']);

  await cp.evaluate(() => { sess.startedAtMs -= 31 * 60 * 1000; });
  await cp.waitForTimeout(2300);
  await cp.evaluate(() => { document.getElementById('wjNone').click(); });
  await cp.waitForTimeout(600);
  const noneRec = await cp.evaluate(() => {
    const all = JSON.parse(localStorage.getItem(window.TENKI_OUTCOME.STORE_KEY)) || [];
    const r = all[all.length - 1];
    return {
      tag: r.outcomeTag, src: r.judgedAtSource,
      atCeiling: window.TENKI_OUTCOME.judgedAtCeiling(r),
      ceiling: window.TENKI_OUTCOME.endedByCeiling(r),
      disciplined: window.TENKI_OUTCOME.isDisciplined(r.outcomeTag),
    };
  });
  check('「沒有判定」寫的是沒有判定（不替他補一個）', noneRec.tag, 'abandoned_no_judgment');
  check('🔴 但它標了來源 —— 他看到那一問並且答了', noneRec.src, 'ceiling_prompt');
  check('🔴 judgedAtCeiling() 回 false：確認沒有判定 ≠ 補答一個判定',
    noneRec.atCeiling, false);
  check('它仍然是上限收的', noneRec.ceiling, true);
  check('🔴 答了「沒有判定」不會因此變成紀律', noneRec.disciplined, false);
  // 🔴 這一筆的副標**應該**還是「未判定」—— 那句話對它是真的。
  //    兩個方向都要驗，不然上面那條只證明了「我把字換掉了」。
  const noneSub = await cp.evaluate(() => {
    location.hash = '#session';
    const all = JSON.parse(localStorage.getItem(window.TENKI_OUTCOME.STORE_KEY)) || [];
    openSessionDetail(all[all.length - 1].ts);
    return document.getElementById('sdSubtitle').textContent;
  });
  checkTruthy(`🔴 答了「沒有判定」的那一筆副標照舊說「未判定」（${noneSub}）`,
    /未判定/.test(noneSub) && !/上限到了才判定/.test(noneSub));

  await cp.close();
  check('🔴 這一頁沒有任何 page error', cpErrors, []);
}

// ── B. resumeActiveDecision()：只問今天 ──
// 🔴 「只算今天」的依據是 §4：隔天他已經想不起來細節，一條會翻舊帳的提醒
//    會變成催辦。判準借 openRecordCount() 用的同一個 resolveTradingDayKey。
console.log('\n── 回來得太晚：上限那一問只問今天 ──');
{
  const mk = (startedAtMs) => ({
    startedAtMs,
    expiresAtMs: startedAtMs + 30 * 60 * 1000,
    symbol: 'ES1!', templateId: 'MANCINI_FBD', name: 'ES1!',
    originAlertId: null, anchorPrice: 6851, alertAt: startedAtMs,
    watch: true, marks: 0, events: [], awayCount: 0, awayMs: 0,
    awayUnbounded: false, hiddenAtMs: null, fbdConfirmation: null,
  });

  const resumeCase = async (ageMs, label) => {
    const rp2 = await ctx.newPage();
    const errs = [];
    rp2.on('pageerror', (e) => errs.push(e.message));
    await rp2.setViewportSize({ width: 390, height: 700 });
    await rp2.addInitScript(([k, ok, m]) => {
      localStorage.setItem('tenki.v6.decisionDiscipline.v1', '1');
      localStorage.setItem('tenki.v6.lastTemplate.v1', 'MANCINI_FBD');
      localStorage.setItem(k, JSON.stringify(m));
      localStorage.removeItem(ok);
    }, ['tenki.v6.activeDecision.v1', 'tenki.alert.outcomes.v1', mk(Date.now() - ageMs)]);
    await rp2.goto(`${base}/v3/`, { waitUntil: 'domcontentloaded' });
    await rp2.waitForFunction(() => !document.getElementById('tenki-splash'), null, { timeout: 15000 });
    await rp2.waitForTimeout(1200);
    const out = await rp2.evaluate(([started, now]) => {
      const all = JSON.parse(localStorage.getItem(window.TENKI_OUTCOME.STORE_KEY)) || [];
      const r = all[all.length - 1] || null;
      return {
        asked: document.getElementById('watchJudge').classList.contains('open')
          && !document.getElementById('wjCeilingQ').hidden,
        // 🔴 兩個日期都印出來。n=2 的平手靜靜選一邊是 PLAYBOOK 擋過的東西。
        startedDay: window.TENKI_OUTCOME.resolveTradingDayKey(started),
        today: window.TENKI_OUTCOME.resolveTradingDayKey(now),
        wrote: !!r,
        tag: r ? r.outcomeTag : null,
        hasSrcKey: r ? Object.prototype.hasOwnProperty.call(r, 'judgedAtSource') : null,
        dur: r ? r.durationSec : null,
      };
    }, [Date.now() - ageMs, Date.now()]);
    await rp2.close();
    check(`${label}：這一頁沒有 page error`, errs, []);
    return out;
  };

  // 今天（31 分鐘前）。⚠️ ET 午夜後 31 分鐘內「overdue 又是今天」不存在 ——
  // 那不是測試的瑕疵而是現實，所以期待值跟著量到的那一天走，兩個日期都印出來。
  const sameDayCase = await resumeCase(31 * 60 * 1000, '今天那一支');
  const expectAsk = sameDayCase.startedDay === sameDayCase.today;
  check(`🔴 31 分鐘前起跑（ET ${sameDayCase.startedDay}，今天 ${sameDayCase.today}）→ ${expectAsk ? '問' : '不問'}`,
    sameDayCase.asked, expectAsk);
  if (expectAsk) {
    check('🔴 還在問的時候**先不寫紀錄**（寫了就等於替他答了）', sameDayCase.wrote, false);
  } else {
    check('不是今天 → 靜靜收成沒有做出判定', sameDayCase.tag, 'abandoned_no_judgment');
  }

  // 前天（48 小時前）—— 這一支跟時鐘無關，一定不是今天。
  const oldCase = await resumeCase(48 * 3600e3, '翻舊帳那一支');
  check(`🔴 48 小時前起跑（ET ${oldCase.startedDay}，今天 ${oldCase.today}）→ 不問，直接收`,
    oldCase.asked, false);
  check('而且它真的被記下來了（決策不得憑空消失）', oldCase.tag, 'abandoned_no_judgment');
  check('🔴 沒答過就沒有 judgedAtSource 這一欄（不寫 null、不寫預設值）',
    oldCase.hasSrcKey, false);
  check('🔴 durationSec 是 null —— 48 小時不是他考慮的時間', oldCase.dur, null);
}


// ═══════════════════════════════════════════════
// 🔴 教練卡不得在決策開始之後還指「進決策前」那道門
//
// 2026-12-12 founder 實機截圖：底座 00:07 正在守望，而教練卡還寫著
// 「要**進決策前**建議重新掃一次」—— 那道門已經在他背後了。
//
// 🔴 兩件事要分開驗，因為它們會各自壞：
//   1. **文案**：跨過 running 之後那個時間指涉不得還在。
//   2. **重算**：改之前 `renderCoachLine()` 只掛在 `renderHeroReading()` 上，
//      而那支不在 `setState()` 的路徑上 —— 所以就算文案改對了，
//      沒有人去重算它的話畫面照樣是舊的那句。
// 🔴 而且要**雙向**驗（running → 非 running 要換回來）。只驗單向的話，
//    把兩種狀態都寫成同一句也會全綠。
// ═══════════════════════════════════════════════
console.log('\n── 教練卡的時間指涉 ──');
{
  const cp = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await cp.addInitScript(() => {
    localStorage.setItem('tenki.readiness.reading.v1', JSON.stringify({
      band: 'clear', confidence: 'high', ts: Date.now() - 44 * 60e3,   // 過了 15 分鐘門檻
      baselineDays: 1, baselineScans: 1,
    }));
    localStorage.setItem('tenki.v6.decisionDiscipline.v1', '1');
    localStorage.setItem('tenki.v6.lastTemplate.v1', 'MANCINI_FBD');
  });
  await cp.goto(`${base}/v3/`, { waitUntil: 'domcontentloaded' });
  await cp.waitForTimeout(3600);

  const read = () => cp.evaluate(() => ({
    coach: (document.getElementById('coachText') || {}).textContent || '',
    running: document.getElementById('fdcb').className.includes('state-running'),
    ctaHidden: (document.getElementById('edgeScanCta') || {}).hidden,
  }));

  const before = await read();
  check('前提：還沒開始決策（對照組的前提，不成立的話下面全是死斷言）', before.running, false);
  checkTruthy(`🔴 還沒開始時照舊指得出那道門（實際：${before.coach}）`,
    before.coach.includes('要進決策前'));

  await cp.evaluate(() => { window.nextState(); window.nextState(); });  // idle → ready → running
  await cp.waitForTimeout(1200);
  const during = await read();
  check('前提：決策真的跑起來了', during.running, true);
  check(`🔴 決策開始之後不得再指「進決策前」（實際：${during.coach}）`,
    during.coach.includes('要進決策前'), false);
  checkTruthy('🔴 但事實那一半要留著（過期是真的，不能連它一起吞掉）',
    during.coach.includes('描述的不一定是現在'));
  // 🔴 拿掉的是時間指涉，不是那條路。動作住在環下面那顆 CTA ——
  //    卡片講事實、CTA 講動作，是這個檔案既有的分工。
  check('🔴 重新掃那條路沒有被關掉（CTA 仍在）', during.ctaHidden, false);

  // ⚠️ 守望模式下 `nextState()` 在 running 只會開關判定列，**不會收束**
  //    （結構守望的定義：收束一定要帶著一個判定）。所以離開 running 要走
  //    真正的出口 —— 按「不成立 · 我不做」。用 nextState 收不掉是對的行為，
  //    不是這條斷言的 bug。
  await cp.evaluate(() => window.judgeWatch('stood_down'));
  await cp.waitForTimeout(1500);
  const after = await read();
  check('前提：已經離開 running', after.running, false);
  checkTruthy(`🔴 離開決策就換回來（雙向，否則兩種都寫同一句也會綠）（實際：${after.coach}）`,
    after.coach.includes('要進決策前'));

  await cp.close();
}

// ═══════════════════════════════════════════════
// 刀 1b：略過也記一筆，而且不得污染任何數字
//
// 🔴 這一段的形狀跟別段不同：它**逐一量畫面上每一個數字**。理由是這一刀的
//    失敗模式不會報錯、也不會變紅 —— 它只會讓某個數字悄悄變大一點。
//    「分母有沒有過濾」在原始碼上看不出對錯，只能種一組已知的紀錄再去讀畫面。
// 🔴 最危險的那一條是 `count - entered - stoodDown`：那個減法會把一筆略過
//    標成「離開時沒有判定」—— 一個他從來沒做過的指控。所以這裡不只比數字，
//    還明文斷言那句話**不出現**。
// ═══════════════════════════════════════════════
console.log('\n── 刀 1b：略過也記一筆（不污染）──');
{
  const T0 = Date.now() - 6 * 60 * 60 * 1000;
  const SEED = [
    // 一筆真的決策：判定成立、進場、結果已填
    { ts: T0, symbol: 'ES1!', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
      judgmentSchema: 'structure_watch_v1', durationSec: 95, marks: 2, events: [],
      source: 'alert', tradeResult: 'profit_taken', enteredAt: T0 + 60000,
      enteredAtSource: 'observed', runnerOutcome: 'still_running' },
    // 一筆判定不成立
    { ts: T0 + 1000, symbol: 'NVDA', templateId: 'MANCINI_FBD', outcomeTag: 'judged_stood_down',
      judgmentSchema: 'structure_watch_v1', durationSec: 42, marks: 0, events: [],
      source: 'alert', tradeResult: 'no_entry' },
    // 兩筆略過（形狀就是 recordDismissal 寫出來的那個）
    { ts: T0 + 2000, symbol: 'SPY', outcomeTag: 'dismissed_at_arrival',
      judgmentSchema: 'structure_watch_v1', source: 'alert',
      flushShape: 'no_elevator', originAlertId: 'a1', alertAt: T0 + 1500, tradeResult: null },
    { ts: T0 + 3000, symbol: 'QQQ', outcomeTag: 'dismissed_at_arrival',
      judgmentSchema: 'structure_watch_v1', source: 'alert',
      flushShape: 'no_elevator', originAlertId: 'a2', alertAt: T0 + 2500, tradeResult: null },
  ];

  // ── Session 頁的每一個數字 ──────────────────────────────
  await page.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  await page.evaluate((seed) => {
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(seed));
  }, SEED);
  // ⚠️ `#session` 這個 hash **不會**渲染 Session 頁 —— 實測第一版就是這樣：
  //    畫面上留著上一段渲染過的內容（1 筆），而 store 裡躺著 4 筆，於是斷言
  //    報的是「決策次數 1」，看起來像過濾過頭。走 App 自己的分頁 API 才會重畫。
  await page.goto(`${base}/v3/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.goTab('session'));
  await page.waitForTimeout(1500);

  const sess = await page.evaluate(() => {
    const t = (id) => (document.getElementById(id) || {}).textContent;
    const rows = Array.from(document.querySelectorAll('#sessionList .session-item'));
    const dismissRow = rows.find((r) => (r.textContent || '').includes('沒出手'));
    return {
      date: t('sessionDate'),
      count: t('statCount'),
      stoodDown: t('statStoodDown'),
      filled: t('statResultFilled'),
      insight: (document.getElementById('sessionInsightBody') || {}).textContent,
      rows: rows.length,
      emptyShown: (document.getElementById('sessionEmpty') || {}).className.includes('show'),
      dismissBadge: dismissRow
        ? (dismissRow.querySelector('.result') || {}).textContent : null,
      dismissTitle: dismissRow
        ? (dismissRow.querySelector('.info .nm') || {}).textContent : null,
      dismissBadgeCls: dismissRow
        ? (dismissRow.querySelector('.result') || {}).className : null,
      // 🔴 用時那一格：略過沒有用時，不得印 0:00
      dismissMeta: dismissRow
        ? Array.from(dismissRow.querySelectorAll('.meta span')).map((n) => n.textContent)
        : null,
    };
  });

  // 🔴 「決策次數」只算決策 —— 4 筆紀錄裡只有 2 筆是決策。
  check('🔴 標題只算決策（4 筆紀錄 → 2 次）', sess.date, '決策紀錄 · 2 次');
  check('🔴 決策次數 = 2（不是 4）', sess.count, '2');
  check('判定不成立 = 1', sess.stoodDown, '1');
  check('結果已填 = 1/1（分母只有進場那些）', sess.filled, '1/1');
  // 🔴 這一條是整段最重要的：減法不得把略過標成「離開時沒有判定」。
  check('🔴 摘要裡沒有「離開時沒有判定」（2 - 1 - 1 = 0）',
    sess.insight.includes('離開時沒有判定'), false);
  checkTruthy(`前提：摘要說的是 2 次決策（實際：${sess.insight}）`,
    sess.insight.includes('2 次決策'));
  checkTruthy('🔴 略過自己一句，而且說得出是 2 則',
    sess.insight.includes('另外看過 2 則快訊沒有出手'));
  // ── 看得見那一半 ──
  check('🔴 四筆都在清單上（混排，不是只顯示決策）', sess.rows, 4);
  check('清單有東西時不出現空狀態', sess.emptyShown, false);
  check('略過那一列的徽章是「沒出手」', sess.dismissBadge, '沒出手');
  // 🔴 略過沒有 templateId，於是 `outcomeMeta` 的 name fallback 成 symbol，
  //    而列名是「symbol · name」—— 兩格同一個字，印出「QQQ · QQQ」。
  //    跟註解裡那個「Health Stress · Health Stress」同一家族，從另一邊進來的。
  check('🔴 列名不得把標的印兩次', sess.dismissTitle, 'QQQ');
  checkTruthy(`🔴 徽章走軸外那個 class（實際：${sess.dismissBadgeCls}）`,
    (sess.dismissBadgeCls || '').includes('noted'));
  // 🔴 `fmtDur(x || 0)` 會印 0:00。那是把「沒發生」講成「用了 0 秒決策」。
  check('🔴 略過那一列的用時是「—」，不是 0:00',
    (sess.dismissMeta || []).includes('0:00'), false);
  checkTruthy(`🔴 而且它真的印了「—」（實際：${JSON.stringify(sess.dismissMeta)}）`,
    (sess.dismissMeta || []).includes('—'));

  // ── Timeline 的每一個數字與每一顆點 ──────────────────────
  await page.evaluate(() => window.goTab('timeline'));
  await page.waitForTimeout(1500);
  const tl = await page.evaluate(() => {
    const circles = Array.from(document.querySelectorAll('#tlStripContent circle'));
    const rows = Array.from(document.querySelectorAll('#tlEventLog .tl-event'));
    const dismissRows = rows.filter((r) => (r.textContent || '').includes('沒有進入決策'));
    const paint = (c) => ({
      fill: c.getAttribute('fill'),
      stroke: c.getAttribute('stroke'),
      // 空心的點不得再掛光暈 —— 小半徑下環的外緣光會把它糊回實心。
      glow: (c.getAttribute('style') || '').includes('drop-shadow'),
    });
    return {
      meta: (document.getElementById('tlStripMeta') || {}).textContent,
      circles: circles.length,
      hollow: circles.filter((c) => c.getAttribute('fill') === 'none').map(paint),
      solid: circles.filter((c) => c.getAttribute('fill') !== 'none').map(paint),
      rows: rows.length,
      dismissDotCls: dismissRows.length
        ? (dismissRows[0].querySelector('.dot') || {}).className : null,
      dismissEdge: dismissRows.length
        ? (dismissRows[0].querySelector('.tl-evt-dur') || {}).textContent : null,
      dismissDotPaint: dismissRows.length ? (() => {
        const d = dismissRows[0].querySelector('.dot');
        const cs = getComputedStyle(d);
        return { bg: cs.backgroundColor, borderW: cs.borderTopWidth, borderC: cs.borderTopColor };
      })() : null,
      legend: Array.from(document.querySelectorAll('.tl-strip-legend span'))
        .map((n) => n.textContent.trim()),
      // 🔴 每一列的版面。`.desc` 被擠窄是這個 card 的既有病：那一格的 class
      //    跟 Today 的大環同名（`.tl-edge`，300px + 光暈 + 旋轉掃光），
      //    於是整列被撐成 281px 高、文字一行一個字。量**高度與 desc 寬**才看得到。
      rowBox: rows.map((r) => {
        const d = r.querySelector('.desc');
        return {
          h: +r.getBoundingClientRect().height.toFixed(1),
          descW: d ? +d.getBoundingClientRect().width.toFixed(1) : 0,
        };
      }),
    };
  });

  checkTruthy(`前提：strip meta 讀得到（實際：${tl.meta}）`, !!tl.meta);
  checkTruthy('🔴 「N 筆」描述的是點數（4 顆點 → 4 筆）', tl.meta.includes('4 筆'));
  checkTruthy('🔴 略過單獨講（2 則沒出手）', tl.meta.includes('2 則沒出手'));
  // 🔴 兩筆決策都做出了判定 → 「未判定」一個都沒有，那一段就不該出現。
  //    不過濾的話那兩筆略過會從這裡冒出來。
  check('🔴 meta 不出現「未判定」（兩筆決策都判定了）',
    tl.meta.includes('未判定'), false);
  check('strip 上四顆點都在', tl.circles, 4);
  check('🔴 其中兩顆是空心（略過）', tl.hollow.length, 2);
  check('🔴 另外兩顆是實心（決策）', tl.solid.length, 2);
  check('🔴 空心的點沒有光暈（否則環外緣會糊回實心）',
    tl.hollow.filter((h) => h.glow).length, 0);
  checkTruthy('實心的點照舊有光暈（雙向，否則兩種都不發光也會綠）',
    tl.solid.every((x) => x.glow));
  check('event log 四列都在', tl.rows, 4);
  checkTruthy(`🔴 略過那一列的點走軸外 class（實際：${tl.dismissDotCls}）`,
    (tl.dismissDotCls || '').includes('noted'));
  check('🔴 event log 的用時也不印 0:00', tl.dismissEdge, '—');
  // 🔴 顏色＋形狀兩個都要。灰已經是「認不得的 tag」的 fallback。
  checkTruthy(`🔴 略過那顆點是空心環（背景透明 · 實際 ${JSON.stringify(tl.dismissDotPaint)}）`,
    tl.dismissDotPaint && /rgba\(0, 0, 0, 0\)|transparent/.test(tl.dismissDotPaint.bg)
      && parseFloat(tl.dismissDotPaint.borderW) > 0);
  // 🔴 顏色不得撞任何已經有主人的語意色（CLAUDE.md 的那張表）。
  const OWNED_1B = ['rgb(52, 199, 89)', 'rgb(0, 180, 216)', 'rgb(194, 112, 61)',
    'rgb(255, 59, 48)', 'rgb(255, 69, 58)'];
  check('🔴 空心環的顏色不是任何語意色',
    OWNED_1B.filter((c) => (tl.dismissDotPaint || {}).borderC === c), []);
  checkTruthy('🔴 圖例補了第三格（否則畫面上多一種點而沒人解釋它）',
    tl.legend.some((t) => t.includes('沒出手')));
  // 🔴 看得見那一半：文字對了不代表版面沒壞。這兩條量的是**每一列的形狀** ——
  //    一列事件是一行字，不是一個 281px 高、把 desc 擠成 28px 的方塊。
  check('🔴 每一列都是一行高（沒有被任何東西撐開）',
    tl.rowBox.filter((b) => b.h > 60).map((b) => b.h), []);
  check('🔴 desc 欄拿得到該有的寬度（擠窄就會一行一個字）',
    tl.rowBox.filter((b) => b.descW < 120).map((b) => b.descW), []);

  // ── 紀律完成率的分母 ──────────────────────────────────
  //
  // 🔴 2 筆決策都算紀律 ⇒ 100%（2/2）。不過濾就是 50%（2/4），而**兩個都是
  //    看起來很合理的數字** —— 這正是為什麼要種一組已知紀錄再去讀畫面。
  await page.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const rate = await page.evaluate(() => {
    const el = document.getElementById('entryDiscipline');
    return el ? el.textContent : null;
  });
  checkTruthy(`前提：泛統計那一行讀得到（實際：${rate}）`, !!rate);
  checkTruthy(`🔴 紀律完成率是 100%（2/2），不是 50%（2/4）（實際：${rate}）`,
    rate.includes('100%') && rate.includes('2/2'));

  // ── 真的走一遍寫入路徑 ────────────────────────────────
  //
  // 🔴 上面全部是**種**出來的。種得出來不代表 App 寫得出來 —— 這一段按真的鈕。
  await page.evaluate(() => localStorage.setItem('tenki.alert.outcomes.v1', '[]'));
  await page.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  // (a) 沒答那一題就略過 → 一筆都不寫
  await page.evaluate(() => document.getElementById('btnSingle').click());
  await page.waitForTimeout(900);
  checkTruthy('前提：第一輪面板真的浮出來了（不成立的話下一條是死斷言）',
    await page.evaluate(() => document.getElementById('entrySheet').className.includes('show')));
  await page.evaluate(() => document.getElementById('btnDismiss').click());
  await page.waitForTimeout(500);
  const afterSilent = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1') || '[]'));
  check('🔴 沒答那一題就略過 → 不寫（替他說話是更糟的那一邊）', afterSilent.length, 0);

  // (b) 答了再略過 → 寫一筆，而且帶著那個答案
  //
  // ⚠️ **必須重載**。同標的冷卻會把第二則 ES1! 抑制掉（事件記錄寫「冷卻抑制」），
  //    面板根本不浮出，於是 btnDismiss 點在一個沒有 pendingAlert 的頁面上 ——
  //    斷言報「答了也沒寫」，而真正的原因在上一輪。冷卻是 in-memory 的，重載即清。
  await page.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.getElementById('btnSingle').click());
  await page.waitForTimeout(900);
  checkTruthy('前提：第二輪面板也浮出來了（冷卻沒有把它吃掉）',
    await page.evaluate(() => document.getElementById('entrySheet').className.includes('show')));
  await page.evaluate(() => {
    const chips = document.querySelectorAll('#entryFlushChips button');
    if (chips[1]) chips[1].click();   // 「不是急跌」
  });
  await page.waitForTimeout(250);
  // ⚠️ `aria-pressed` 要**重新查**，不能拿點擊前那個節點 —— handler 會整組重畫，
  //    手上那顆已經不在文件裡了。第一版同步讀它，拿到 "false" 而紀錄其實寫對了：
  //    一條假紅，而它指的方向（「晶片沒被選起來」）是錯的。
  const picked = await page.evaluate(() => {
    const chips = document.querySelectorAll('#entryFlushChips button');
    return chips[1] ? chips[1].getAttribute('aria-pressed') : null;
  });
  check('前提：那顆晶片真的被選起來了', picked, 'true');
  await page.evaluate(() => document.getElementById('btnDismiss').click());
  await page.waitForTimeout(500);
  const afterAnswered = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1') || '[]'));
  check('🔴 答了再略過 → 寫一筆', afterAnswered.length, 1);
  if (afterAnswered.length === 1) {
    const r = afterAnswered[0];
    check('tag 是軸外那一個', r.outcomeTag, 'dismissed_at_arrival');
    check('🔴 帶著他答的那個形狀', r.flushShape, 'no_elevator');
    // 🔴 這一欄是節奏結構性看不見它的全部理由。
    check('🔴 tradeResult 是 null（節奏看不到這一筆）', r.tradeResult, null);
    // 🔴 0 會被印成 0:00 ——「用了 0 秒決策」。
    check('🔴 沒有寫 durationSec（他沒跑過計時器）', r.durationSec, undefined);
    checkTruthy('有時間戳（清單要排序）', typeof r.ts === 'number' && r.ts > 0);
  }

  // (c) 同一則快訊不會記兩筆（答案記完就清掉）
  const cadenceAfter = await page.evaluate(() => {
    const line = document.getElementById('entryCadence');
    return line ? line.textContent : null;
  });
  // 🔴 節奏那一行**唯讀**，而這一刀之後它仍然不得宣稱今天沒有紀錄 ——
  //    store 裡現在躺著一筆（略過），而那一行量的是進場。
  checkTruthy(`🔴 節奏行不得說「沒有決策紀錄」（實際：${cadenceAfter}）`,
    cadenceAfter === null || !cadenceAfter.includes('決策紀錄'));

  await page.evaluate(() => localStorage.setItem('tenki.alert.outcomes.v1', '[]'));
}


// ═══════════════════════════════════════════════════
// 刀 1：盤前計劃綁定 —— 他自己的那一行，在誘惑那一刻原文讀回來
//
// 🔴 這一段守的錯是**安靜的**：比對長出容差，7047 的快訊會讀回 7042 那一行；
//    只印第一行，第二個做法就消失。兩種都不會讓畫面變紅。
// ⚠️ demo 的單則快訊價位是寫死的 6851（`decision-alert.js` 的 makeAlert 呼叫點），
//    所以種計劃就種在 6851 —— 不需要測試掛勾，走的是真的那顆鈕。
// ═══════════════════════════════════════════════════
{
  console.log('\n── 刀 1：計劃讀回（原文進、原文出）──');

  const PLAN_KEY = 'tenki.trade.plan.v1';
  const DAY_NOTE = '7210-7215 失守，空方持續掌控，直到該平台重新收復。';
  const L1 = 'FBD Re-Test 可以直接掛買，但風險較高。';
  const L2 = '跌破隔夜低點 6851 並形成 FBD，這是可以交易的機會。';

  /** 種一份計劃、重載（清掉同標的冷卻）、按真的鈕讓面板浮出來。 */
  async function surfaceWithPlan(plan) {
    await page.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(([k, p]) => {
      localStorage.removeItem(k);
      if (p) localStorage.setItem(k, JSON.stringify(p));
    }, [PLAN_KEY, plan]);
    await page.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);
    await page.evaluate(() => document.getElementById('btnSingle').click());
    await page.waitForTimeout(900);
    return page.evaluate(() => {
      const box = document.getElementById('entryPlan');
      const day = document.getElementById('entryPlanDay');
      const line = document.querySelector('#entryPlanBody .ep-line');
      const cs = line ? getComputedStyle(line).color : null;
      return {
        surfaced: document.getElementById('entrySheet').className.includes('show'),
        hidden: !box || box.hidden,
        head: document.getElementById('entryPlanHead').textContent,
        lines: [...document.querySelectorAll('#entryPlanBody .ep-line')].map((n) => n.textContent),
        absent: document.querySelector('#entryPlanBody .ep-absent')?.textContent ?? null,
        day: day && !day.hidden ? day.textContent : null,
        color: cs,
        engageDisabled: !!document.getElementById('btnEngage').disabled,
        anchor: document.getElementById('entryAnchor').textContent,
      };
    });
  }

  // ── (a) 命中：同一個價位的兩個做法都要印 ──
  const matched = await surfaceWithPlan({
    date: '2026-12-14',
    header: { note: DAY_NOTE, cancelPrice: 7210 },
    lines: [
      { id: 'a', price: 7085, note: '等待測試 7085，接著重新收復 7096 再進場做多。' },
      { id: 'b', price: 6851, note: L1 },
      { id: 'c', price: 6851, note: L2 },
    ],
  });
  checkTruthy('前提：面板真的浮出來了（不成立的話下面整組是死斷言）', matched.surfaced);
  check('命中時這一塊顯示出來', matched.hidden, false);
  check('標頭帶著計劃的日期', matched.head, '12/14 計劃');
  // 🔴 整組裡最重要的一條。只印第一行＝把另一個做法靜靜藏掉。
  check('🔴 同一個價位的兩個做法都印出來，順序照他寫的', matched.lines, [L1, L2]);
  // 🔴 原文照印 —— 一個字都不准改寫、不准加形容詞。
  check('🔴 讀回的是原文，沒有被改寫', matched.lines.join('|'), [L1, L2].join('|'));
  check('命中時不印缺席那一句', matched.absent, null);
  // 🔴 表頭那句裡的數字要長得跟他打的一樣（`formatLevel` 會印成 7,210.00）。
  check('🔴 管整天那一段印出來，而且解除價位沒有被重新格式化',
    matched.day, DAY_NOTE + '（收復 7210 解除）');
  // 🔴 它記錄、不禁止 —— 跟刀 1 的那一題同一條紅線。
  check('🔴 不擋：進入決策仍然按得下去', matched.engageDisabled, false);

  // 🔴 一律中性灰：gold／cyan／綠／燒橙／紅在這個產品裡都已經有主人，
  //    給這一塊任何一個語意色，就是 TENKI 在替那一行背書。
  //    判準用「三個通道差得夠近」而不是比對某一個色值 —— 後者只擋得住今天這一個顏色。
  {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(matched.color || '');
    checkTruthy(`前提：量得到文字顏色（實際：${matched.color}）`, !!m);
    if (m) {
      const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      checkTruthy(`🔴 計劃原文是中性色，不穿任何語意色（rgb ${r},${g},${b}；色差 ${spread}）`,
        spread <= 24);
    }
  }

  // ── (b) 🔴 沒有容差：6851 + 5 = 6856 不得命中 6851 的快訊 ──
  //
  // 這條是整支 harness 裡**最安靜**的一個錯：有容差的話畫面完全正常，
  // 而他讀到的是另一個價位的承諾。
  const nearMiss = await surfaceWithPlan({
    date: '2026-12-14', header: null,
    lines: [{ id: 'n', price: 6856, note: '這是 6856 的做法，不是 6851 的。' }],
  });
  check('🔴 差 5 點（正好是非接受偏移）不得命中', nearMiss.lines, []);
  checkTruthy('🔴 近失時說的是「不在清單上」，不是讀回隔壁那一行',
    nearMiss.absent !== null && !nearMiss.absent.includes('6856'));

  // ── (c) 有計劃但沒命中 → 中性地講缺席，而且不得帶評價 ──
  const offPlan = await surfaceWithPlan({
    date: '2026-12-14', header: null,
    lines: [{ id: 'z', price: 7085, note: '等待測試 7085。' }],
  });
  check('沒命中時不印任何原文', offPlan.lines, []);
  checkTruthy(`前提：缺席那一句讀得到（實際：${offPlan.absent}）`, !!offPlan.absent);
  // 🔴 它在講**他的清單**，不是在判他的錯。這些字出現任何一個都越線了。
  check('🔴 缺席那一句不得帶評價',
    ['不該', '錯', '違反', '不守', '風險', '建議', '小心', '注意']
      .filter((w) => (offPlan.absent || '').includes(w)), []);
  check('🔴 沒命中也不擋', offPlan.engageDisabled, false);

  // ── (d) 完全沒有計劃 → 整塊不顯示 ──
  //
  // 🔴 跟 (c) 不是同一件事：對一個從沒寫過計劃的人說「不在計劃上」，
  //    是一句沒有來由的指控。
  const noPlan = await surfaceWithPlan(null);
  check('🔴 完全沒有計劃時整塊不顯示（不是印「不在計劃上」）', noPlan.hidden, true);
  check('🔴 沒有計劃時，錨點行照舊 —— 這一刀不得動到既有的東西',
    noPlan.anchor.startsWith('關鍵價位'), true);

  // 收乾淨，別讓計劃漏到後面的斷言。
  await page.evaluate((k) => localStorage.removeItem(k), PLAN_KEY);
}

// ═══════════════════════════════════════════════════
// 刀 2（回讀版）：這條價位他已經做過的決策，在誘惑那一刻讀回來
//
// 🔴 這一段守的錯同樣是**安靜的**：比對長出容差，6856（＝這個錨點的非接受
//    門檻）的紀錄會被讀成「同一條價位」；窗口換成日曆日，凌晨的快訊就看不到
//    昨晚那一筆；沒答確認卻補一句「還沒看到」，紀錄就替他說了他沒說過的話。
//    三種都不會讓畫面變紅。
// ⚠️ demo 的單則快訊是 ES1! @ 6851（`makeAlert` 呼叫點），所以種紀錄就種在
//    那個標的與價位 —— 不需要測試掛勾，走的是真的那顆鈕。
// ═══════════════════════════════════════════════════
{
  console.log('\n── 刀 2：這條價位的上一筆（回讀，不計數）──');

  const OUT_KEY = 'tenki.alert.outcomes.v1';
  // 🔴 TENKI 不得在這一塊說出任何一個判他的字。把清單寫成機器檢查得到的，
  //    不然它只會活在 code review 裡。
  const VERDICT_WORDS = ['又', '再次', '已經', '注意', '小心', '過度', '第2次', '第 2 次'];

  function rec(over = {}) {
    return {
      ts: Date.now() - 3_600_000,
      symbol: 'ES1!',
      anchorPrice: 6851,
      outcomeTag: 'judged_entered',
      templateId: 'MANCINI_FBD',
      source: 'alert',
      ...over,
    };
  }

  /** 種幾筆紀錄、重載（清掉同標的冷卻）、按真的鈕讓面板浮出來。 */
  async function surfaceWithPrior(records) {
    await page.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(([k, r]) => {
      localStorage.removeItem(k);
      if (r) localStorage.setItem(k, JSON.stringify(r));
    }, [OUT_KEY, records]);
    await page.goto(`${base}/decision-alert/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);
    await page.evaluate(() => document.getElementById('btnSingle').click());
    await page.waitForTimeout(900);
    return page.evaluate(() => {
      const box = document.getElementById('entryPrior');
      const line = box ? box.querySelector('.epr-line') : null;
      const plan = document.getElementById('entryPlan');
      const flush = document.getElementById('entryFlush');
      return {
        surfaced: document.getElementById('entrySheet').className.includes('show'),
        hidden: !box || box.hidden,
        head: box ? box.querySelector('.ep-head').textContent : null,
        time: document.getElementById('entryPriorTime').textContent,
        what: document.getElementById('entryPriorWhat').textContent,
        moreHidden: document.getElementById('entryPriorMore').hidden,
        all: box ? box.textContent : '',
        color: line ? getComputedStyle(line).color : null,
        scrollW: line ? line.scrollWidth : 0,
        clientW: line ? line.clientWidth : 0,
        engageDisabled: !!document.getElementById('btnEngage').disabled,
        anchor: document.getElementById('entryAnchor').textContent,
        // DOM 次序：錨點 → 計劃 → 這一塊 → 刀 1 那一題。前三個是事實，第四個是問句。
        afterPlan: !!(plan && box && (plan.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING)),
        beforeFlush: !!(flush && box && (box.compareDocumentPosition(flush) & Node.DOCUMENT_POSITION_FOLLOWING)),
      };
    });
  }

  function clockOf(ms) {
    const d = new Date(ms);
    const pad = (n) => (n < 10 ? '0' : '') + n;
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  // ── (a) 沒有前筆 → 整塊不顯示，而且欄位是空的（不是留著上一次的字）──
  const none = await surfaceWithPrior(null);
  checkTruthy('前提：面板真的浮出來了（不成立的話下面整組是死斷言）', none.surfaced);
  check('🔴 這條價位沒有前筆時，整塊不顯示', none.hidden, true);
  check('🔴 不顯示時欄位也要是空的（不印「—」、不留上一次的字）',
    [none.time, none.what], ['', '']);

  // ── (b) 有一筆、而且他答了確認 → 時刻 + 判定 + 確認 ──
  const oneTs = Date.now() - 3_600_000;
  const one = await surfaceWithPrior([rec({ ts: oneTs, fbdConfirmation: 'acceptance' })]);
  check('有前筆時顯示出來', one.hidden, false);
  check('🔴 標題只指路，不判他', one.head, '這條價位的上一筆');
  check('時刻印的是那一筆的時刻', one.time, clockOf(oneTs));
  // 🔴 逐字走共用模組：在這裡自己寫一份字就會跟判定列、Session 詳情漂開。
  check('🔴 判定與確認逐字走共用模組的 label',
    one.what, '判定成立 · 已進場 · Acceptance');
  check('只有一筆時不印「…」', one.moreHidden, true);
  // 🔴 整組裡最重要的一條。
  check('🔴 這一塊一個判他的字都沒有',
    VERDICT_WORDS.filter((w) => one.all.includes(w)), []);
  // 🔴 TENKI 記錄、不禁止 —— 同刀 1 那一題的既有紅線。
  check('🔴 它不擋「進入決策」', one.engageDisabled, false);
  check('位置在計劃回讀之後、刀 1 那一題之前',
    [one.afterPlan, one.beforeFlush], [true, true]);

  // ── (c) 沒答確認 → 只印判定，**不印「還沒看到」** ──
  //
  // 🔴 「他沒告訴我們」與「他說還沒看到」是兩件事，而第二句配在一筆進場旁邊
  //    就是指控（v6 同一條紅線，搜「沒答就整張卡不顯示」）。
  const noConfirm = await surfaceWithPrior([rec()]);
  check('🔴 沒答確認就只印判定', noConfirm.what, '判定成立 · 已進場');
  check('🔴 而且絕不補一句「還沒看到」', noConfirm.all.includes('還沒看到'), false);

  // ── (d) 兩筆以上 → 印最近那一筆，前綴「…」說還有更早的 ──
  const olderTs = Date.now() - 7_200_000;
  const newerTs = Date.now() - 600_000;
  const two = await surfaceWithPrior([
    rec({ ts: newerTs, outcomeTag: 'judged_stood_down', fbdConfirmation: 'not_yet_seen' }),
    rec({ ts: olderTs, fbdConfirmation: 'acceptance' }),
  ]);
  check('🔴 印的是最近那一筆，不是陣列裡的第一筆', two.time, clockOf(newerTs));
  check('最近那一筆的字也是共用模組的', two.what, '判定不成立 · 未進場 · 還沒看到');
  check('🔴 有更早的就印「…」', two.moreHidden, false);
  // 🔴 「…」只說「還有更早的」。印「第 2 次」就是計數，而計數是刀 3。
  check('🔴 「…」不是次數 —— 畫面上沒有任何數量字',
    /第\s*\d+\s*次|\d+\s*筆/.test(two.all), false);

  // ── (e) 非接受門檻那個價位 → 不算命中 ──
  //
  // 🔴 這一條是整組裡最容易靜默壞掉的：6856 ＝ 6851 + ES 的 5 點偏移。
  //    比對哪天長出容差，它就會以「同一條價位」的身分出現。
  const thr = await surfaceWithPrior([rec({ anchorPrice: 6856 })]);
  check('🔴 非接受門檻（6851+5）那一筆不算同一條價位', thr.hidden, true);
  const frac = await surfaceWithPrior([rec({ anchorPrice: 6851.25 })]);
  check('🔴 差 0.25 也不算', frac.hidden, true);

  // ── (f) 別的商品、別的時間、略過 → 都不算 ──
  const nq = await surfaceWithPrior([rec({ symbol: 'NQ1!' })]);
  check('🔴 別的商品同一個價位不算（ES 的 6851 跟 NQ 的 6851 無關）', nq.hidden, true);
  const es = await surfaceWithPrior([rec({ symbol: 'ES' })]);
  check('🔴 ES 不折成 ES1!（那個映射屬於偏移表，不是這裡）', es.hidden, true);
  const old = await surfaceWithPrior([rec({ ts: Date.now() - 25 * 3_600_000 })]);
  check('🔴 25 小時前那一筆出窗了', old.hidden, true);
  const lastNight = await surfaceWithPrior([rec({ ts: Date.now() - 20 * 3_600_000 })]);
  check('🔴 但 20 小時前那一筆還在 —— 日曆日閘門會把它藏起來（§8.3）',
    lastNight.hidden, false);
  const skipped = await surfaceWithPrior([rec({ outcomeTag: 'dismissed_at_arrival' })]);
  check('🔴 略過不算一筆決策（否則他點幾下略過就能把這個回讀餵滿）',
    skipped.hidden, true);

  // ── (g) 顏色：中性，不穿任何語意色 ──
  //
  // 🔴 紅＝做錯了、綠＝做對了。這一刀的全部價值是它不打分。
  {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(one.color || '');
    const [r, g, b] = m ? [+m[1], +m[2], +m[3]] : [0, 0, 0];
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    checkTruthy(`🔴 回讀那一行是中性色，不穿任何語意色（rgb ${r},${g},${b}；色差 ${spread}）`,
      m && spread <= 40);
  }

  // ── (h) 最壞形：320px、最長的那一組字，不得截斷 ──
  //
  // 🔴 上一輪剛記過：`text-overflow:ellipsis` 從**尾巴**吃起，而尾巴正是
  //    最要緊的那一半。這一行用 flex-wrap 換行而不是截斷，所以守的是
  //    「scrollWidth 沒有超過 clientWidth」。
  // ⚠️ fixture 必須是**最長形**：「判定不成立 · 未進場 · Non-Acceptance Protocol」＋「…」。
  //    2026-12-19 這一行變長了 11 個字元（中文對照 → 方法論原文）—— 最長形
  //    的定義跟著字走，不是跟著上一輪的字串走。
  await page.setViewportSize({ width: 320, height: 700 });
  const narrow = await surfaceWithPrior([
    rec({ ts: newerTs, outcomeTag: 'judged_stood_down', fbdConfirmation: 'non_acceptance_protocol' }),
    rec({ ts: olderTs, fbdConfirmation: 'acceptance' }),
  ]);
  check('320px 最長形仍然印得出最近那一筆', narrow.time, clockOf(newerTs));
  check('320px 最長形的字沒有被改短', narrow.what,
    '判定不成立 · 未進場 · Non-Acceptance Protocol');
  checkTruthy(`🔴 320px 最長形不得截斷（scrollW ${narrow.scrollW} / clientW ${narrow.clientW}）`,
    narrow.clientW > 0 && narrow.scrollW <= narrow.clientW);
  await page.setViewportSize({ width: 390, height: 700 });

  // 收乾淨，別讓種下去的紀錄漏到後面的斷言。
  await page.evaluate((k) => localStorage.removeItem(k), OUT_KEY);
}

check('整條鏈走完沒有任何 page error', pageErrors, []);

await browser.close();
server.close();
console.log(failed === 0 ? '\n🟢 全綠' : `\n🔴 ${failed} 條失敗`);
process.exit(failed === 0 ? 0 : 1);
