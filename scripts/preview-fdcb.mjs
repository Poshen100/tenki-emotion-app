/**
 * preview-fdcb.mjs — /v3/ 決策計時器（FDCB）的迴歸驗證。
 *
 * 為什麼需要這支：`apps/preview/**` 是 CI 盲區（PLAYBOOK §3），而底座這種
 * 「狀態機 × 版面 × 文案」交纏的東西，語法檢查一條也抓不到。
 *
 * 2026-08-12 founder 實走報的三句話，每一句底下都有實體 bug：
 *   「決策計時器好像做一半」→ 跑中換模板留下沒清掉的 interval：state 顯示
 *      ready、時鐘繼續跑，到**舊**模板的時長時彈出「完整走完」並往 store 寫
 *      一筆使用者沒跑完的幽靈紀錄。
 *   「各功能都在而且也會遮擋」→ idle 撐滿 58px 去放兩個當下沒有作用的欄位。
 *   「不知道右側的點點按的數字代表什麼意思」→ 三顆沒有名字的圓點，DOM 順序
 *      還是 dot,dot,[+],dot（第三顆亮的點在 + 的右邊），idle 按下去沒有反應，
 *      計數膠囊還亮 --good 綠。
 *
 * ⚠️ 遮擋一律用 elementFromPoint 問瀏覽器，不看 bounding rect（PLAYBOOK §「有版面
 * 不等於看得見」）。而且**在 390x700 驗**：先前那條「說明與圓點都要露出來」是在
 * 844 量出來的縫隙裡排的，founder 的 in-app 瀏覽器只有 ~700 可視高度，同一份
 * 版面在那裡是另一個結果。
 *
 * Run:  node scripts/preview-fdcb.mjs
 * Exit: 0 = 全綠，1 = 有失敗。
 */
// Playwright 從共用 resolver 拿：CI 走 node_modules、容器退回全域安裝。
// 這一行原本是寫死的 /opt/node22/... 絕對路徑 —— 那就是 harness 進不了 CI 的原因。
import { getChromium, checkFontCanary } from './lib/playwright.mjs';
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

// ── 色彩數學（node 端；與 preview-token-scale.mjs / VISUAL-DIRECTION §3.5 同一套）──
// ⚠️ 只吃 #rrggbb 與 rgb(...)：這裡拿到的來源有兩種 —— PNG 畫素（我自己組的 hex）
// 與 getComputedStyle 的 color（一律是 rgb/rgba）。認不得就丟例外，**不要回一個
// 預設值** —— 一個安靜的預設色會讓整條斷言變成永遠綠。
function toRgb(c) {
  if (/^#[0-9a-f]{6}$/i.test(c)) return [1, 3, 5].map((_, k) => parseInt(c.slice(1 + k * 2, 3 + k * 2), 16));
  const m = c.match(/[\d.]+/g);
  if (!m || m.length < 3) throw new Error(`看不懂的顏色：${c}`);
  return m.slice(0, 3).map(Number);
}
const _lin = (v) => ((v /= 255), v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
function contrast(a, b) {
  const L = (c) => { const [r, g, bl] = toRgb(c).map(_lin); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
  const la = L(a), lb = L(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function _lab(c) {
  const [r, g, b] = toRgb(c).map(_lin);
  const X = r * 0.4124 + g * 0.3576 + b * 0.1805;
  const Y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const Z = r * 0.0193 + g * 0.1192 + b * 0.9505;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X / 0.95047), fy = f(Y), fz = f(Z / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
function deltaE(a, b) {
  const A = _lab(a), B = _lab(b);
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

// top-level await：ESM 可以，且必須在任何 chromium.* 之前解析完。
const chromium = await getChromium();

const repoRoot = resolve(new URL('..', import.meta.url).pathname);

const MIME = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};

// ⚠️ 這幾條 rewrite 正式站是 vercel.json 在做，本地要照抄（含 `(.*)` 那條）。
// 靜默 404 的測試環境比沒有測試更糟 —— 犯過兩次，見 preview-strip-color.mjs 的註解。
const server = http.createServer((req, res) => {
  let clean = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
  if (clean.startsWith('/preview/')) clean = '/apps' + clean;
  if (clean === '/v3' || clean === '/v3/') clean = '/apps/preview/v6/index.html';
  else if (clean.startsWith('/v3/')) clean = '/apps/preview/v6/' + clean.slice('/v3/'.length);
  let file = join(repoRoot, clean);
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file) || !file.startsWith(repoRoot)) {
    res.writeHead(404).end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});

await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

/** tokens：--good #34C759 是「跟著流程完成」的語意色，標記計數不得用它 */
const GOOD_GREEN = 'rgb(52, 199, 89)';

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

/**
 * 🔴 圓形容器的溢出，**必須拿圓去問，不能拿方框**。
 *
 * 環心 `.tl-edge-center` 是 `border-radius:50%`。一個盒子「在方框內」與「在圓外」
 * 可以同時成立 —— 尤其是掛在圓下半部的第二行文字，圓在那裡已經收窄了。
 * 2026-08-28 實測：過期文案超出圓 12.5~13.7px，而當時的方框斷言**全綠**。
 * ⚠️ 更糟的是**反向驗證也會一起綠**，因為破壞與斷言共用同一個錯誤幾何。
 *
 * 下面兩處各自在 page.evaluate 裡內聯同一段量法（跨不進去，只能各寫一次）：
 *   逐行取 client rects → 每個矩形的四個角問 hypot(角 − 圓心) − R。
 *
 * 容差是**推導的，不是反推的**：12px 字放在 14px 行盒裡，上下各多約 1px，
 * 所以「角落到圓心」的高估上限約 2~3px → 取 4px。
 * 佐證：本來就沒壞的兩個狀態最差 2.6px（容差內），這次的傷 12.5px 是三倍以上。
 */
const OUTSIDE_CIRCLE_TOL = 4;

const browser = await chromium.launch();

/** 開一頁 /v3/，種好讀數，跳過 splash，停在 Today。 */
async function openV3(height, opts) {
  // readingAgeMs：讀數有多舊。預設 2 分鐘＝新鮮；> 15 分鐘會走「已過期」那條文案。
  const options = Object.assign(
    {
      reading: true, width: 390, readingAgeMs: 120e3, query: '', desktop: false,
      // discipline + lastTemplate：決策紀律模式（結構守望）的兩個前提。
      // `watchMode()` 要 **開關開** 且 **當前模板是交易者模板**，兩個都要種。
      // 預設都關／都不種 —— 其餘段落靠這個隔離維持原本的倒數行為。
      discipline: false, lastTemplate: null,
      // handoff：把快訊交棒信物種進 localStorage（decision-alert.js:1029 那個形狀）。
      // 配 query:'#decision' 就能走完整條「快訊 → /v3/ 自動起跑」的產品路徑 ——
      // 而那正是「Lab 開關」與「這一次怎麼跑」會分岔的唯一一條路。
      handoff: null,
      // 自訂模板清單（種進 localStorage）。預設兩個：一個 6 秒（跑得完）、一個 3:30。
      templates: [
        // ⚠️ 顏色要用 TE_COLORS 裡真的有的值 —— 假資料用 `#00B4D8`（＝ cyan ACTIVE）
        // 會讓「模板色不得撞語義主人」那條斷言紅在**測試佈景**上，而不是產品上。
        { id: 'h6', name: '六秒', durationSec: 6, color: '#EB8BD1', icon: 'heart', segLabel: 'Focus' },
        { id: 'h210', name: '三分半', durationSec: 210, color: '#DB75C0', icon: 'heart', segLabel: 'Focus' },
      ],
    }, opts || {});
  // ⚠️ 桌機視型要關掉 isMobile/hasTouch —— 它們會改變 meta viewport 的處理方式，
  // 而 #232 這一輪要驗的正是「桌機瀏覽器上版面拿到哪一組尺寸」。
  const page = await browser.newPage({
    viewport: { width: options.width, height },
    deviceScaleFactor: options.desktop ? 1 : 2,
    isMobile: !options.desktop, hasTouch: !options.desktop,
  });
  await page.addInitScript((opts) => {
    // 自訂模板：一個 6 秒（跑得完）、一個 3:30（分秒都要顯示對）
    localStorage.setItem('tenki.v6.templates.v1', JSON.stringify(opts.templates));
    localStorage.removeItem('tenki.alert.outcomes.v1');
    localStorage.removeItem('tenki.v6.tplabels.v1');
    // 決策紀律模式預設關，測試隔離；要守望的段落自己開。
    if (opts.discipline) localStorage.setItem('tenki.v6.decisionDiscipline.v1', '1');
    else localStorage.removeItem('tenki.v6.decisionDiscipline.v1');
    if (opts.lastTemplate) localStorage.setItem('tenki.v6.lastTemplate.v1', opts.lastTemplate);
    localStorage.removeItem('tenki.v6.activeDecision.v1');
    if (opts.handoff) {
      localStorage.setItem('tenki.v6.handoff.v1', JSON.stringify(
        Object.assign({ ts: Date.now() }, opts.handoff)));
    } else {
      localStorage.removeItem('tenki.v6.handoff.v1');
    }
    if (opts.reading) {
      localStorage.setItem('tenki.readiness.reading.v1', JSON.stringify({
        band: 'neutral', confidence: 'high', ts: Date.now() - opts.readingAgeMs,
        baselineDays: 1, baselineScans: 1,
      }));
    } else {
      localStorage.removeItem('tenki.readiness.reading.v1');
    }
  }, options);
  // 🔴 擋掉外部 CDN —— 這是「本機綠、CI 紅」的來源。
  // `/v3/` 在 splash 那段 inline script **之前**有四支 blocking 的外部 script
  // （head 的 gsap、以及 three.js + 兩包 mediapipe）。開發容器連不到 cdnjs/jsdelivr
  // （實測 CONNECT tunnel failed, 403），它們立刻失敗、頁面照走 —— **所有斷言都是
  // 在那個前提下寫的、也是在那個前提下反向驗證的**。但 CI runner 連得到：每開一頁
  // 都真的去下載（每個 context 都是冷快取），其中一支卡住，後面的 inline splash
  // script 就不會執行 → splash 永遠不消失 → openV3 逾時。
  // 2026-08-28 CI 實際紅在這裡（430×932 逾時、前一個 414×896 光開頁就花了 28 秒）。
  // 擋掉之後兩邊條件一致，而且快得多。
  await page.route(/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net)/, (r) => r.abort());
  await page.goto(`${base}/v3/${options.query}`, { waitUntil: 'networkidle' }).catch(() => {});
  // ⚠️ splash 自己在 2400ms 後 dismiss，之前它以 z-index:9999 蓋滿整頁 ——
  // 用固定 waitForTimeout 猜這個時間，遮擋斷言就會去問到 splash 而不是版面
  // （第一版實際踩到，回報 other:tenki-splash）。等它真的離開 DOM 才往下走。
  // ⚠️ `waitForFunction(fn, arg, options)` —— timeout 是**第三**個參數。
  // 原本寫成第二個，等於把它當成傳給函式的 arg，逾時默默退回預設的 30 秒；
  // CI 那次紅燈的訊息因此寫「Timeout 30000ms」而不是我們以為的 8 秒。
  await page.waitForFunction(() => !document.getElementById('tenki-splash'), null, { timeout: 8000 });
  await page.evaluate(() => window.goTab('today'));
  await page.waitForTimeout(400);
  return page;
}

const dock = (page) => page.evaluate(() => {
  const f = document.getElementById('fdcb');
  const mark = document.getElementById('fdcbMark');
  const r = f.getBoundingClientRect();
  const ms = getComputedStyle(mark);
  return {
    state: f.className.replace('fdcb ', '').split(' ')[0].replace('state-', ''),
    height: Math.round(r.height),
    reserveVar: getComputedStyle(document.documentElement).getPropertyValue('--fdcb-h').trim(),
    markDisplay: ms.display,
    markLabel: mark.getAttribute('aria-label'),
    markText: mark.innerText.replace(/\s+/g, ' ').trim(),
    markBg: ms.backgroundColor,
    countBg: getComputedStyle(document.getElementById('fdcbMarkN')).backgroundColor,
    countHidden: document.getElementById('fdcbMarkN').hidden,
    chipDur: document.getElementById('fdcbDur').textContent,
    time: document.getElementById('fdcbTime').textContent,
    seg: document.getElementById('fdcbSeg').textContent,
  };
});

// 🔴 兩個會讓「量 running 狀態」的斷言**靜靜地量到 ready** 的陷阱，
// 2026-09-08 才發現，而它們一直都在：
//   ① `selectTmpl` 在 running 時 **hard-return**（擋殭屍計時器）——
//      不先回 idle，第二個模板根本換不過去，而畫面看起來完全正常。
//   ② `selectTmpl` 會排一個 **260ms 後的 `setState('ready')`** ——
//      呼叫端緊接著下的 `setState('running')` 會被那個 timer 覆蓋掉。
//      於是所有「選模板 → 起跑 → 量」的斷言，量到的其實是 ready。
// 這支把兩件事都吃掉，讓呼叫端拿到的是它以為自己拿到的東西。
const pickTmpl = async (page, id) => {
  await page.evaluate(() => window.setState('idle'));
  await page.waitForTimeout(120);
  const found = await page.evaluate((tid) => {
    const el = [...document.querySelectorAll('.tmpl-item')].find((x) => x.dataset.id === tid);
    if (el) window.selectTmpl(el);
    return !!el;
  }, id);
  await page.waitForTimeout(340);   // 等那個 260ms 的 timer 過去再交還控制權
  return found;
};

const outcomes = (page) => page.evaluate(() => {
  try { return JSON.parse(localStorage.getItem(window.TENKI_OUTCOME.STORE_KEY)) || []; }
  catch (e) { return []; }
});

// ═══════════════ 0. 字型金絲雀（必須跑在所有版面斷言之前）═══════════════
// 🔴 下面每一條「幾行 / 在不在圓內」都是文字寬度的函式，而文字寬度是字型的函式。
// 先確認這台機器的字型跟基準對得上 —— 對不上就在這裡明說，
// 不要讓它去翻掉版面斷言，害下一個人以為是版面壞了。
console.log('\n── 字型金絲雀 ──');
{
  const page = await openV3(700);
  // /v3/ 的介面字是自架的 Geist（2026-11-13）；量系統字的基準在這一頁沒有意義。
  const { drift, measured } = await checkFontCanary(page, 'geist');
  // 🔴 **無論過不過都把數字印出來** —— 容差訂得對不對，要靠各環境的真值來判斷，
  //    不是靠感覺。CI 的 log 裡從此就有 runner 的實測值。
  measured.forEach((m) => console.log('   ' + m));
  check('字型與基準一致（不一致就不要相信下面的版面斷言）', drift, []);
  if (drift.length) {
    console.log('   ⚠️ 這台機器的字型跟基準不同 —— 先修環境（CI 應裝 fonts-wqy-zenhei），');
    console.log('      不要去改產品的版面來迎合它。');
  }
  await page.close();
}

// ═══════════════ 1. idle：底座是單行，保留區跟著縮，標記鍵不出現 ═══════════════
console.log('\n── idle 底座（390x700）──');
{
  const page = await openV3(700);
  const d = await dock(page);
  check('idle 底座高度 = 44px（不是 58）', d.height, 44);
  check('保留區變數 --fdcb-h 與底座實高同步', d.reserveVar, '44px');
  check('idle 不出現標記鍵（沒有 session，標記無處可掛）', d.markDisplay, 'none');
  // 舊版：idle 也留著鍵，按下去 logEvent() 直接 return，靜靜地什麼都不做。
  const before = await dock(page);
  await page.evaluate(() => window.logEvent());
  const after = await dock(page);
  check('idle 呼叫 logEvent 不會偷偷長出計數', after.countHidden === before.countHidden, true);

  // 遮擋：捲到底之後，Today 最下面那兩個東西必須真的看得見
  await page.evaluate(() => {
    document.querySelectorAll('.screen.active, .snap').forEach((e) => { e.scrollTop = e.scrollHeight; });
  });
  await page.waitForTimeout(350);
  const vis = await page.evaluate(() => {
    const fdcb = document.getElementById('fdcb');
    const tabbar = document.getElementById('tabbar');
    const seen = (el) => {
      if (!el) return 'missing';
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2) return 'no-box';
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (!top) return 'nothing';
      if (fdcb.contains(top)) return 'fdcb';
      if (tabbar.contains(top)) return 'tabbar';
      return el.contains(top) || el === top ? 'self' : 'other:' + top.className;
    };
    const note = [...document.querySelectorAll('#today-screen *')]
      .find((e) => e.children.length === 0 && (e.textContent || '').includes('示意畫面'));
    const dots = document.querySelector('#today-screen .snap-dots, #today-screen .dots');
    return { note: seen(note), dots: dots ? seen(dots) : 'missing' };
  });
  check('捲到底時「以上四張為示意畫面」不被底座／tab bar 蓋住', vis.note, 'self');
  await page.close();
}

// ═══════════════ 2. running：標記鍵有名字、有計數、不吃語意綠 ═══════════════
console.log('\n── running 的標記鍵 ──');
{
  const page = await openV3(700);
  await page.evaluate(() => { window.nextState(); window.nextState(); });
  await page.waitForTimeout(1300);
  let d = await dock(page);
  check('running 底座長回 58px', d.height, 58);
  check('保留區同步長回', d.reserveVar, '58px');
  check('running 才出現標記鍵', d.markDisplay, 'flex');
  checkTruthy('標記鍵有中文標籤（不是裸圓點）', d.markText.includes('標記'));
  checkTruthy('標記鍵有 aria-label', (d.markLabel || '').includes('標記'));
  check('沒按之前不顯示計數', d.countHidden, true);

  await page.evaluate(() => { window.logEvent(); window.logEvent(); });
  await page.waitForTimeout(150);
  d = await dock(page);
  check('按兩下 → 計數 2', d.markText.replace(/\s/g, ''), '+標記2');
  check('計數不得用 --good 綠（綠是「跟著流程完成」的語意色）', d.countBg === GOOD_GREEN, false);
  check('標記鍵底也不得是語意綠', d.markBg === GOOD_GREEN, false);
  checkTruthy('按下去段標籤會回報記在第幾分幾秒', /^已標記 2 · \d{2}:\d{2}$/.test(d.seg));

  // 計數不得被三顆點的上限吃掉（舊版只有 3 顆 dot）
  await page.evaluate(() => { window.logEvent(); window.logEvent(); window.logEvent(); });
  await page.waitForTimeout(150);
  d = await dock(page);
  check('按到第 5 下計數照樣是 5（舊版只有 3 顆點）', d.markText.replace(/\s/g, ''), '+標記5');

  // 回報訊息過期後段標籤要自己回來。
  // ⚠️ 段標籤是每秒 tick 才重畫的，所以回報實際活 1.6~2.6 秒 —— 用固定
  // waitForTimeout(1900) 會落在兩次 tick 中間，斷言變成偶紅（第一版踩到）。
  // 等條件成立，不要等時間。
  await page.waitForFunction(
    () => document.getElementById('fdcbSeg').textContent.indexOf('已標記') === -1,
    { timeout: 4000 },
  ).catch(() => {});
  d = await dock(page);
  check('回報訊息過期後段標籤回到段名', d.seg, 'Observe');
  await page.close();
}

// ═══════════════ 3. 時長標籤不得說謊 ═══════════════
console.log('\n── 模板時長標籤 ──');
{
  const page = await openV3(700);
  checkTruthy('找得到 3:30 的自訂模板', await pickTmpl(page, 'CUSTOM_h210'));
  await page.waitForTimeout(500);
  const d = await dock(page);
  // 舊版寫死 `${Math.floor(sec/60)}:00` → 這裡會是 '3:00 ▾'，而右邊大字同時寫 3:30。
  check('3:30 的模板，膠囊就要寫 3:30', d.chipDur, '3:30 ▾');
  checkTruthy('大字時鐘與膠囊講同一個時長', d.time.includes('3:30'));
  await page.close();
}

// ═══════════════ 4. 跑中不得換模板 → 不留殭屍計時器、不寫幽靈紀錄 ═══════════════
console.log('\n── 跑中換模板（殭屍計時器 / 幽靈紀錄）──');
{
  const page = await openV3(700);
  await pickTmpl(page, 'CUSTOM_h6');
  await page.waitForTimeout(500);
  await page.evaluate(() => window.nextState());   // ready → running
  await page.waitForTimeout(1200);
  check('六秒模板跑起來了', (await dock(page)).state, 'running');

  await page.evaluate(() => window.openSheet());
  await page.waitForTimeout(200);
  check('running 時模板選單打不開', await page.evaluate(() => document.getElementById('sheet').classList.contains('open')), false);

  // ⚠️ 這裡**不能**用 pickTmpl —— 它會先 setState('idle')，正好拆掉這條要驗的前提
  //    （「running 中直接呼叫 selectTmpl 不得生效」）。這裡要的就是裸呼叫。
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('.tmpl-item')].find((x) => x.dataset.id === 'WORK_FOCUS');
    if (el) window.selectTmpl(el);
  });
  await page.waitForTimeout(400);
  const mid = await dock(page);
  check('running 時 selectTmpl 不生效，state 仍是 running', mid.state, 'running');
  checkTruthy('跑的還是六秒模板', mid.time.includes('0:06'));
  check('running 的膠囊不掛 ▾（那當下換不了模板）', mid.chipDur.includes('▾'), false);

  // 舊版在這裡會：ready 狀態下時鐘繼續跑 → 6 秒後彈出「完整走完」
  //              → store 多出一筆使用者沒跑完的六秒紀錄。
  await page.waitForTimeout(6500);
  const end = await dock(page);
  const recs = await outcomes(page);
  check('六秒跑滿後正常收束', end.state === 'complete' || end.state === 'idle', true);
  check('store 只有這一筆，沒有幽靈紀錄', recs.length, 1);
  check('那一筆記的是真的跑完的六秒模板', recs[0] && recs[0].symbol, '六秒');
  check('收束標記的是 timed_out（跑滿）', recs[0] && recs[0].outcomeTag, 'timed_out');
  await page.close();
}

// ═══════════════ 5. 下游文案：marks 不得留英文 jargon ═══════════════
console.log('\n── 下游文案 ──');
{
  const page = await openV3(700);
  const txt = await page.evaluate(() => {
    // PLAYBOOK：要問「所有 markup 的文字，含目前沒顯示的」——
    // innerText 讀不到別的分頁，textContent 又會把 <script> 原始碼算進來。
    const clone = document.body.cloneNode(true);
    clone.querySelectorAll('script,style').forEach((n) => n.remove());
    return clone.textContent;
  });
  check('user-facing 不再出現英文 "marks"', /\bmarks\b/i.test(txt), false);
  // 🔴 送審紅線：APP_STORE_COMPLIANCE §5.1 禁「交易 / Trade / Trading」出現在
  // 審核可見的任何位置，§6 明訂「交易模式 → 決策模式 / 紀律模式」，
  // 檢查表 #17 是送審 blocker。safe-copy.ts:29 也把 trader/trading 列入禁用。
  // ⚠️ 這裡讀的是**移除 script/style 後**的文字 —— 頁內鏡射的禁用詞清單本來就
  // 含「交易建議」，那是資料不是文案，不該被算進來。
  check('🔴 使用者看得到的文字不得出現「交易」', /交易/.test(txt), false);
  // ⚠️ 「TradingView」是第三方服務的專有名詞，不是交易詞彙 —— 而且
  // TRADINGVIEW-ALERT-SPEC.md §6 的 canonical 面板文案本來就把它當來源標示
  // （「TradingView · <strategyHint>」）。所以先把專有名詞挖掉再問，
  // 否則這條會擋掉一個規格明文允許的東西。
  const txtNoBrand = txt.replace(/TradingView/g, '');
  check('🔴 使用者看得到的文字不得出現 trader/trading（TradingView 這個專有名詞除外）',
    /trad(er|ing)/i.test(txtNoBrand), false);
  checkTruthy('Timeline strip 有解釋點大小的圖例', txt.includes('點越大'));
  await page.close();
}

// ═══════════════ 6. Turning Point 節點 ═══════════════
// founder 2026-08-14：「標記很好按，一下子從 1 按到 5，但這應該是可以快速選擇
// 或是自訂、自己記錄用 —— 這樣才能看到 ——事件節點（掃描狀態）——」。
console.log('\n── Turning Point 節點 ──');
{
  const page = await openV3(700);
  await page.evaluate(() => { window.nextState(); window.nextState(); });
  await page.waitForTimeout(1200);

  // 🔴 快路徑：不碰快選也要能連按到 5。這是 founder 唯一稱讚的地方 ——
  // 加上「選標籤」之後把它弄慢，就是拿舊的去換新的。
  for (let i = 0; i < 5; i++) {
    await page.evaluate(() => window.logEvent());
    await page.waitForTimeout(90);
  }
  const fast = await dock(page);
  check('不碰快選也能連按到 5（快路徑手感沒被換掉）', fast.markText.replace(/\s/g, ''), '+標記5');

  const live = await page.evaluate(() => {
    const el = document.getElementById('tpPicker');
    const fdcb = document.getElementById('fdcb');
    const tabbar = document.getElementById('tabbar');
    const chip = el.querySelector('.tp-chip');
    let hit = 'nochip';
    if (chip) {
      const b = chip.getBoundingClientRect();
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      hit = !top ? 'nothing'
        : fdcb.contains(top) ? 'fdcb'
        : tabbar.contains(top) ? 'tabbar'
        : (el.contains(top) ? 'self' : 'other:' + top.className);
    }
    return {
      open: el.classList.contains('open'),
      chips: [...el.querySelectorAll('.tp-chip')].map((c) => c.textContent),
      chipHit: hit,
      // 同一秒的節點必須併成一顆（否則軌上一顆、計數寫 5）
      ticks: [...document.querySelectorAll('.fdcb-prog .tp-tick')].length,
    };
  });
  check('按完之後快選會滑出來', live.open, true);
  checkTruthy('快選帶的是這個模板自己的轉折點', live.chips.length >= 3);
  // ⚠️ 這一列落在 390x700 下最擠的那一段（底座頂 558）。PLAYBOOK：可視高度是變數，先驗矮的。
  check('快選晶片沒有被底座／tab bar 蓋住（390x700）', live.chipHit, 'self');
  // 🔴 五顆全落在同一秒 → 軌上必須是一顆（大小表示數量），不能是一顆卻宣稱五個
  check('同一秒的節點併成一顆（軌上不得與計數打架）', live.ticks, 1);

  // 選一個標籤 → 只補在剛剛那一顆上
  // 🔴 **範圍要對**：這一行原本是 `document.querySelectorAll('.tp-chip')[0]`
  //    —— 掃整頁拿第一顆。它一直綠著是因為「快選以外的 `.tp-chip` 都是動態生出來的」
  //    （結果回填那幾顆要先開詳情頁才存在），所以 `[0]` 碰巧總是快選裡的。
  //    2026-10-12 加了一顆**靜態**的 `.tp-chip`（詳情頁的「後來我進場了」）之後
  //    `[0]` 變成它 —— 而它是 `hidden`，點了什麼都沒發生，於是**四條完全無關的
  //    斷言一起紅**，而且紅的訊息長得像轉折點功能壞了。
  //    這條斷言要說的是「點快選裡的第一顆標籤」，就讓它那樣問。
  await page.evaluate(() => document.querySelector('#tpPicker .tp-chip').click());
  await page.waitForTimeout(200);
  const afterPick = await dock(page);
  checkTruthy('選完標籤，段標籤回報選了什麼', afterPick.seg.indexOf('已標記 · ') === 0);
  check('選完之後快選自己收走', await page.evaluate(() => document.getElementById('tpPicker').classList.contains('open')), false);

  await page.evaluate(() => window.nextState());
  await page.waitForTimeout(500);
  const rec = (await outcomes(page))[0] || {};
  check('節點隨 outcome 一起落地', Array.isArray(rec.events) && rec.events.length, 5);
  check('marks 仍然寫（既有持久化欄位不得改名/移除）', rec.marks, 5);
  check('沒選標籤的節點是合法的純時間點', rec.events.filter((e) => e.label === null).length, 4);
  checkTruthy('選過的那一顆帶得到標籤', typeof rec.events[4].label === 'string' && rec.events[4].label.length > 0);
  check('節點 type 沿用凍結的六個成員之一', rec.events[0].type, 'mark');
  // 🔴 反造假：節點上不得有 0-100 分
  check('節點不得帶 edgeScore 之類的數字欄位',
    Object.keys(rec.events[0]).filter((k) => /score/i.test(k)).length, 0);
  await page.close();
}

// ═══════════════ 6b. 判定列開著時的標記（founder 2026-12-14）═══════════════
// 「標記按下去不知道有什麼作用，只是顯示數字」。
//
// 量出來的不是「沒做」，是**做了但被蓋住，而且蓋法會寫假紀錄**：
// `.tp-picker` 與 `.watch-judge` 的 left / right / bottom / z-index 完全相同，
// tpPicker 在 DOM 裡排前面 → 判定列蓋在上面。390x740 實測，快選四顆晶片
// 正中心的 elementFromPoint 回的是 `.wj-btn` —— 憑記憶去點標籤會按到
// 「成立 · 我進場了」，寫下一筆他沒做過的判定並收掉決策。
//
// 🔴 上面第 6 段**早就有**一條 elementFromPoint 遮蔽斷言（「快選晶片沒有被
//    底座／tab bar 蓋住」），它當時列舉了已知的兩個遮蔽者。判定列是後來才
//    搬進同一個座標的，而那條斷言從來沒有在判定列開著的狀態下跑過 ——
//    所以它一路全綠。這一段補的就是那個狀態。
//
// 🔴 守的是**不變量**，不是現在的座標：
//      (i)  判定列開著 → 快選不得 open
//      (ii) 快選 open  → 它的每一顆晶片都必須按得到自己
//    兩條合起來把洞封死，而且將來有人把兩個浮層的座標分開時**不會誤紅**。
console.log('\n── 判定列開著時的標記（守望）──');
{
  const page = await openV3(740, { discipline: true, lastTemplate: 'MANCINI_FBD' });
  await page.evaluate(() => { window.nextState(); window.nextState(); });
  await page.waitForTimeout(1200);
  check('🔴 前提：這一筆真的是守望（否則整段守的是倒數模板）',
    await page.evaluate(() => typeof sess !== 'undefined' && !!sess && !!sess.watch), true);
  check('前提：判定列一開始是關著的',
    await page.evaluate(() => document.getElementById('watchJudge').classList.contains('open')), false);

  /** 快選每一顆晶片的 elementFromPoint 是不是自己。 */
  const chipHits = (p) => p.evaluate(() => {
    const el = document.getElementById('tpPicker');
    return [...el.querySelectorAll('.tp-chip')].map((c) => {
      const b = c.getBoundingClientRect();
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return top === c ? 'self' : 'other:' + (top ? (top.id || top.className) : 'nothing');
    });
  });

  // ── (A) 判定列關著：快選照舊滑出來，而且每一顆晶片都按得到 ──
  await page.evaluate(() => window.logEvent());
  await page.waitForTimeout(400);
  const closed = await page.evaluate(() => ({
    pickerOpen: document.getElementById('tpPicker').classList.contains('open'),
    marksHidden: document.getElementById('wjMarks').hidden,
  }));
  check('判定列關著 → 快選照舊滑出來（快路徑逐位元組不變）', closed.pickerOpen, true);
  const hitsClosed = await chipHits(page);
  checkTruthy('前提：快選真的有晶片可量', hitsClosed.length >= 3);
  check('🔴 不變量：快選 open 時，每一顆晶片都按得到自己',
    hitsClosed.filter((h) => h !== 'self'), []);

  // ── (B) 判定列開著：不得再開快選 ──
  await page.evaluate(() => { window.closeTpPicker(); window.nextState(); });
  await page.waitForTimeout(450);
  check('前提：判定列打開了',
    await page.evaluate(() => document.getElementById('watchJudge').classList.contains('open')), true);
  await page.evaluate(() => window.logEvent());
  await page.waitForTimeout(400);
  const open = await page.evaluate(() => ({
    pickerOpen: document.getElementById('tpPicker').classList.contains('open'),
    judgeOpen: document.getElementById('watchJudge').classList.contains('open'),
    pendingNull: typeof pendingTp === 'undefined' || pendingTp === null,
    marks: sess.marks,
    seg: document.getElementById('fdcbSeg').textContent,
  }));
  check('🔴 判定列開著 → 快選不得 open（那四顆標籤底下是判定鍵）', open.pickerOpen, false);
  check('🔴 兩個浮層不得同時 open', [open.pickerOpen, open.judgeOpen], [false, true]);
  check('🔴 沒有可見的快選就不留 pendingTp（不替下一次準備好貼錯對象）', open.pendingNull, true);
  check('這一下仍然落地（標記照樣 +1）', open.marks, 2);
  checkTruthy('段標籤照樣回報記在第幾分幾秒', /^已標記 2 · \d{2}:\d{2}$/.test(open.seg));

  // ── (C) 回讀列：按下去看得到東西，就在他正在看的那個位置 ──
  const row = await page.evaluate(() => {
    const r = document.getElementById('wjMarks');
    const v = document.getElementById('wjMarksV');
    const jb = document.getElementById('watchJudge').getBoundingClientRect();
    const rb = r.getBoundingClientRect();
    return {
      hidden: r.hidden, text: v.textContent,
      k: r.querySelector('.wm-k').textContent,
      colorV: getComputedStyle(v).color,
      truncated: v.clientWidth > 0 && v.scrollWidth > v.clientWidth,
      insideJudge: rb.top >= jb.top - 0.5 && rb.bottom <= jb.bottom + 0.5,
    };
  });
  check('按下去判定列的回讀列就長出來', row.hidden, false);
  check('它住在判定列裡（不是第三個浮層）', row.insideJudge, true);
  check('有可見的抬頭，不是一串沒頭沒尾的時間', row.k, '標記');
  checkTruthy('兩顆標記都印出來了', (row.text.match(/\d{2}:\d{2}/g) || []).length === 2);
  check('沒有被截斷', row.truncated, false);
  // 🔴 中性灰：這一列是他自己寫下的觀察，不是結果，更不是對這次決策的評價。
  //    用通道離散度量 —— 中性色的 R/G/B 彼此接近，語意色不會。
  const spread = await page.evaluate(() => {
    const c = getComputedStyle(document.getElementById('wjMarksV')).color;
    const n = c.match(/\d+/g).slice(0, 3).map(Number);
    return Math.max(...n) - Math.min(...n);
  });
  checkTruthy('🔴 回讀列是中性色（不得替他的交易打分）· 通道離散 ' + spread, spread <= 40);

  // ── (D) 零標記 → 整列不存在（不印「0 個標記」）──
  const zero = await page.evaluate(() => {
    sess.events = []; sess.marks = 0;
    window.renderWatchMarks();
    const r = document.getElementById('wjMarks');
    return { hidden: r.hidden, text: document.getElementById('wjMarksV').textContent };
  });
  check('🔴 一顆標記都沒有 → 整列不存在，不印「0 個標記」', [zero.hidden, zero.text], [true, '']);
  await page.close();
}

// ═══════════════ 6c. 回讀列的最壞形：最窄的機器 + 最長的標籤 ═══════════════
// 🔴 「最多四格」這個常數**自己守不住**：390px 下最壞形是 321px 塞進 321px，
//    剛好；320px 下同一串溢出，而 `text-overflow` 從右邊吃 —— 吃掉的正是
//    **最新**那一顆（判定那一刻最要緊的事），而畫面看起來完全正常。
//    PLAYBOOK：上限／門檻類的斷言要用最壞形，不是「一般」fixture。
console.log('\n── 回讀列的最壞形（320px / 最長標籤）──');
for (const W of [390, 320]) {
  const page = await openV3(740, { width: W, discipline: true, lastTemplate: 'MANCINI_FBD' });
  await page.evaluate(() => { window.nextState(); window.nextState(); });
  await page.waitForTimeout(1200);
  const r = await page.evaluate(() => {
    // MANCINI_FBD 四個標籤裡最長的那幾個，六顆不同時間（> 上限，一定要截）
    sess.events = [62, 185, 402, 733, 980, 1255].map((t, i) => ({
      t, type: 'mark', phase: null,
      // ⚠️ `Acceptance` 是這組裡**最寬**的（10 個拉丁字 > 3 個漢字），所以
      //    2026-12-15 改名之後最壞形換人了 —— fixture 跟著換，否則這條斷言
      //    守的是一個已經不是最壞的形狀（PLAYBOOK：上限類斷言要用最長形）。
      labelId: 'X' + i, label: ['Acceptance', '條件變了', '想提前動', 'Acceptance', '條件變了', '想提前動'][i],
    }));
    sess.marks = sess.events.length;
    window.nextState();                      // 打開判定列（會重畫回讀列）
    const v = document.getElementById('wjMarksV');
    const last = fmtClock(sess.events[sess.events.length - 1].t);
    return {
      text: v.textContent,
      truncated: v.scrollWidth > v.clientWidth,
      hasNewest: v.textContent.indexOf(last) >= 0,
      startsWithEllipsis: v.textContent.indexOf('…') === 0,
      lines: document.getElementById('wjMarks').getClientRects().length,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  // ⚠️ 這兩條**都要有**，而且只有第一條守得住截斷。反向驗證（拿掉那個
  //    量到放得下為止的迴圈）：`truncated` 兩個寬度都紅，而 `hasNewest`
  //    **照樣綠** —— 最新那一顆還在 `textContent` 裡，只是被 CSS 切掉了。
  //    本檔 §6 已記過同一條：ellipsis 的元素要量 `scrollWidth <= clientWidth`，
  //    抓文字的斷言看不見「有東西被藏起來」。
  check(W + 'px：放不下就自己少印幾格，不得截斷', r.truncated, false);
  check(W + 'px：🔴 最新那一顆一定在（截斷只能從最舊那端吃）', r.hasNewest, true);
  check(W + 'px：前面有 `…` 說明還有更早的', r.startsWithEllipsis, true);
  check(W + 'px：仍然是單行', r.lines, 1);
  check(W + 'px：沒有橫向溢出', r.overflowX, false);
  console.log('   ' + W + 'px 實際印出：' + r.text);
  await page.close();
}

// ═══════════════ 7. 沒有讀數時不得假裝量到 ═══════════════
console.log('\n── 無讀數的誠實 ──');
{
  const page = await openV3(700, { reading: false });
  await page.evaluate(() => { window.nextState(); window.nextState(); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.logEvent());
  await page.waitForTimeout(200);
  const t = await page.evaluate(() => {
    const el = document.querySelector('.fdcb-prog .tp-tick');
    return { cls: el ? el.className : null, bg: el ? getComputedStyle(el).backgroundColor : null };
  });
  checkTruthy('沒讀數的節點是 no-reading（空心）', (t.cls || '').indexOf('no-reading') >= 0);
  check('空心節點真的沒有填色', t.bg, 'rgba(0, 0, 0, 0)');
  await page.evaluate(() => window.nextState());
  await page.waitForTimeout(500);
  const rec = (await outcomes(page))[0] || {};
  const ev = (rec.events || [])[0] || {};
  check('沒讀數就四個欄位都 null（不回填預設帶位）',
    [ev.band, ev.confidence, ev.readingTs, ev.staleAtDecision], [null, null, null, null]);
  await page.close();
}

// ═══════════════ 8. 詳情頁的決策軌跡 ═══════════════
console.log('\n── 決策軌跡（Session Detail）──');
{
  const page = await openV3(700);
  const now = Date.now();
  await page.evaluate((now) => {
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([
      { symbol: 'Mancini FBD', templateId: 'MANCINI_FBD', outcomeTag: 'timed_out', contextTag: null,
        reachedReadiness: true, durationSec: 180, marks: 3, ts: now - 3600e3, source: 'v6',
        events: [
          // ⚠️ 這一顆刻意留著舊字「等到了」—— 它是一筆 **2026-12-15 改名之前**
          //    的紀錄（`WAITED` 的字那天改成 `Acceptance`）。下面有一條斷言
          //    守著它不得被改寫：紀錄存的是當時那個字，不是現在的字。
          { t: 18, type: 'mark', phase: 'Observe', labelId: 'WAITED', label: '等到了', band: 'clear', confidence: 'high', readingTs: now - 3900e3, staleAtDecision: false },
          { t: 90, type: 'mark', phase: 'Lock', labelId: null, label: null, band: null, confidence: null, readingTs: null, staleAtDecision: null },
          { t: 171, type: 'mark', phase: 'Extended', labelId: 'HOLD', label: '先不動', band: 'strain', confidence: 'low', readingTs: now - 3900e3, staleAtDecision: true },
        ] },
      // 舊紀錄：只有 marks、沒有 events（節點功能之前跑的）
      { symbol: 'Health Stress', templateId: 'HEALTH_STRESS', outcomeTag: 'stayed_disciplined', contextTag: null,
        reachedReadiness: true, durationSec: 180, marks: 3, ts: now - 7200e3, source: 'v6' },
    ]));
  }, now);
  await page.evaluate(() => window.goTab('session'));
  await page.waitForTimeout(300);

  await page.evaluate((ts) => window.openSessionDetail(ts), now - 3600e3);
  await page.waitForTimeout(400);
  const detail = await page.evaluate(() => ({
    count: document.getElementById('sdTpCount').textContent,
    nodes: [...document.querySelectorAll('.sd-tp-node')].map((n) => ({
      cls: n.className.replace('sd-tp-node ', ''), left: Math.round(parseFloat(n.style.left)),
    })),
    // 🔴 標記列與終點列要分開數。合在一起數的話，「軌跡多了一個終點」與
    //    「多畫了一顆標記」會是同一個數字 —— 而那兩件事完全不同。
    rows: [...document.querySelectorAll('#sdTpList .sd-evt:not(.sd-evt-judgment)')].length,
    judgment: (() => {
      const all = [...document.querySelectorAll('#sdTpList .sd-evt')];
      const j = document.querySelector('#sdTpList .sd-evt-judgment');
      if (!j) return null;
      const d = j.querySelector('.dot');
      const cs = getComputedStyle(d);
      return {
        isLast: all[all.length - 1] === j,
        time: j.querySelector('.time').textContent,
        text: j.querySelector('.tp-label').textContent,
        borderStyle: cs.borderStyle,
        // 中性：R/G/B 彼此接近。語意色（cyan / 燒橙 / 綠 / 金）不會。
        spread: (() => { const n = cs.borderColor.match(/\d+/g).slice(0, 3).map(Number);
          return Math.max(...n) - Math.min(...n); })(),
        connectorAfter: getComputedStyle(d, '::after').display,
      };
    })(),
    // 卡片不得把最後一列裁掉（.sd-body 是 flex column，子項預設會被壓扁）
    clipped: (() => {
      const card = document.querySelector('.sd-tp-card');
      const list = document.getElementById('sdTpList');
      if (!card || !list) return 'missing';
      return list.getBoundingClientRect().bottom > card.getBoundingClientRect().bottom + 1;
    })(),
    states: [...document.querySelectorAll('#sdTpList .state')].map((s) => s.textContent),
    // 舊紀錄那幾顆標籤印出來的字（改名前存的就該印改名前的字）。
    // ⚠️ 量 `.tp-label` 的**第一個文字節點**，不是 `textContent` ——
    //    `.phase` 那個 span 就住在同一個 div 裡，整串讀出來是「等到了Observe」。
    labels: [...document.querySelectorAll('#sdTpList .sd-evt:not(.sd-evt-judgment) .tp-label')]
      .map((n) => (n.firstChild ? n.firstChild.textContent : '')),
  }));
  check('軌上畫得出 3 顆節點', detail.nodes.length, 3);
  // x = t / durationSec：18/180 = 10%、90/180 = 50%、171/180 = 95%
  check('節點位置對應 t / durationSec', detail.nodes.map((n) => n.left), [10, 50, 95]);
  check('節點顏色吃帶位，沒讀數的是空心',
    detail.nodes.map((n) => n.cls), ['band-clear', 'no-reading', 'band-strain']);
  check('逐列軌跡有 3 列標記', detail.rows, 3);
  // 🔴 改名不得回頭改寫歷史（founder 2026-12-15 把 `WAITED` 的字改成
  //    `Acceptance`）。`pickTpLabel()` 存的是 `pendingTp.label = text` 逐字，
  //    而且沒有任何地方由 `labelId` 反查回預設文字 —— 這條斷言就是在釘那件事。
  //    他 12/15 之前標的那一顆，永遠該印著他當時真的看到的字。
  check('🔴 改名前的紀錄照印舊字（存的是當時那個字）', detail.labels[0], '等到了');
  check('🔴 而且畫面上一個 Acceptance 都沒有（改名不得回頭改寫歷史）',
    detail.labels.filter((t) => t.indexOf('Acceptance') >= 0), []);
  // ── 軌跡的終點：判定本身（founder 2026-12-15）──
  // 在這之前「我標了什麼」與「我判了什麼」住在同一頁的兩張卡上，
  // 於是這條軌跡**沒有終點**：一串時刻之後，畫面不說它怎麼收的。
  checkTruthy('🔴 軌跡有終點（最後一列是判定本身）', detail.judgment && detail.judgment.isLast);
  check('終點的時間是 durationSec（180s）', detail.judgment && detail.judgment.time, '03:00');
  check('終點那句走 outcomeTextV6，跟詳情頁頂端同一個來源',
    detail.judgment && detail.judgment.text,
    await page.evaluate(() => window.TENKI_OUTCOME.outcomeView('timed_out').text));
  // 🔴 實線空心環：虛線那顆已經有主人（`.dot.no-reading` ＝ 這顆標記沒有讀數）。
  //    共用同一個長相，畫面就說不出「我標的一刻」與「我怎麼收的」的差別。
  check('終點是實線環，不跟「沒讀數的標記」撞長相',
    detail.judgment && detail.judgment.borderStyle, 'solid');
  checkTruthy('🔴 終點不得吃語意色 · 通道離散 ' + (detail.judgment || {}).spread,
    detail.judgment && detail.judgment.spread <= 40);
  check('終點之後不再有連接線（它是最後一列）',
    detail.judgment && detail.judgment.connectorAfter, 'none');
  check('🔴 卡片不得把最後一列裁掉（flex-shrink 壓扁 + overflow:hidden）', detail.clipped, false);
  checkTruthy('沒讀數的那一列直說「無讀數」', detail.states.some((x) => x === '無讀數'));
  checkTruthy('有讀數的那一列報得出帶位＋信心＋多久', /Clear · 信心高 · .+/.test(detail.states[0]));

  // 舊紀錄：不得說 0、不得出現否定
  await page.evaluate(() => window.closeSessionDetail());
  await page.waitForTimeout(300);
  await page.evaluate((ts) => window.openSessionDetail(ts), now - 7200e3);
  await page.waitForTimeout(300);
  const legacy = await page.evaluate(() => ({
    count: document.getElementById('sdTpCount').textContent,
    text: document.getElementById('sdTpList').textContent,
    judgmentText: (document.querySelector('#sdTpList .sd-evt-judgment .tp-label') || {}).textContent,
  }));
  check('🔴 舊紀錄報的是它真的有的 3 個標記，不是 0', legacy.count, '3 個標記');
  check('舊紀錄不得出現「0 個」這種否定', /0 個/.test(legacy.text), false);
  // 沒有逐一節點的舊紀錄，軌跡照樣要有終點 —— 它怎麼收的是獨立於有沒有標記的事實。
  check('舊紀錄也接得上終點', legacy.judgmentText,
    await page.evaluate(() => window.TENKI_OUTCOME.outcomeView('stayed_disciplined').text));
  await page.close();
}

// ═══════════════ 9. 自訂標籤的禁用詞把關 ═══════════════
console.log('\n── 自訂標籤 compliance ──');
{
  const page = await openV3(700);
  await page.evaluate(() => window.openTpLabelEditor());
  await page.waitForTimeout(300);
  const tryLabel = (text) => page.evaluate((text) => {
    document.getElementById('tplText').value = text;
    document.getElementById('tplScope').value = '';
    window.saveTpLabel();
    return {
      blocked: !document.getElementById('tplWarn').hidden,
      stored: JSON.parse(localStorage.getItem('tenki.v6.tplabels.v1') || '[]').length,
    };
  }, text);
  const zh = await tryLabel('停損點到了');
  check('🔴 中文金融動作詞被擋下', zh.blocked, true);
  check('被擋下的標籤不得落地', zh.stored, 0);
  const en = await tryLabel('buy more');
  check('🔴 英文金融動作詞也被擋下', en.blocked, true);
  const ok = await tryLabel('先深呼吸');
  check('乾淨的標籤存得進去', ok.blocked, false);
  check('存進去了', ok.stored, 1);
  await page.close();
}

// ═══════════════ 10. Hero 讀數不得爆版 ═══════════════
// founder 2026-08-19 實走回報：「尚未量測」斷成「尚未量」/「測」且跑出深色圓外，
// 信心膠囊斷成「信心中 · 提」/「升精度 ›」。
//
// 🔴 這一組是**這三個 PR（#229/#231/#232）都沒有、也正是它們沒被擋下的原因**。
// 環心是環的 62%（vw 的函式，實測 121~129px），而裡面的字級是寫死的 px ——
// 390 剛好塞得下、375 就爆。PLAYBOOK 那條「把元素排進量出來的縫隙」的翻版。
//
// ⚠️ 所以這裡**掃多個寬度**，而且問的是「幾行」與「在不在圓內」這兩個看得見的事實，
// 不是去比對某個寬度下量到的 px。
console.log('\n── Hero 讀數不得爆版 ──');
{
  // ⚠️ 原本只跑 `reading: true/false`，而 openV3 的預設讀數是**新鮮**的 ——
  // 過期那條路 §10 從來沒走過，而 founder 拍到的正是它。三個狀態都要跑。
  const HERO_STATES = [
    { tag: '無讀數', opts: { reading: false } },
    { tag: '新鮮讀數', opts: { reading: true, readingAgeMs: 2 * 60e3 } },
    { tag: '過期讀數', opts: { reading: true, readingAgeMs: 40 * 60e3 } },
  ];
  for (const width of [360, 375, 390, 414]) {
    for (const st of HERO_STATES) {
      const tag = `${width}px ${st.tag}`;
      const page = await openV3(700, Object.assign({ width }, st.opts));
      const h = await page.evaluate(() => {
        const lines = (el) => {
          if (!el || el.hidden) return null;
          const r = document.createRange();
          r.selectNodeContents(el);
          return r.getClientRects().length;
        };
        const ctr = document.querySelector('.tl-edge-center');
        const score = document.getElementById('edgeScoreReveal');
        const zone = document.getElementById('edgeTraceZone');
        const cta = document.getElementById('edgeScanCta');
        const conf = document.getElementById('edgeConfidence');
        const action = (cta && !cta.hidden) ? cta : conf;
        const cr = ctr.getBoundingClientRect();
        // 🔴 圓形容器要問圓，不是問方框（見檔頭 OUTSIDE_CIRCLE_TOL 那段）
        const outsideCircle = (el) => {
          const c = ctr.getBoundingClientRect();
          const cx = c.left + c.width / 2, cy = c.top + c.height / 2, R = c.width / 2;
          const rg = document.createRange(); rg.selectNodeContents(el);
          let out = 0;
          for (const r of rg.getClientRects()) {
            for (const [x, y] of [[r.left, r.top], [r.right, r.top], [r.left, r.bottom], [r.right, r.bottom]]) {
              out = Math.max(out, Math.hypot(x - cx, y - cy) - R);
            }
          }
          return Math.round(out * 10) / 10;
        };
        return {
          text: score.textContent.trim(),
          zoneText: zone.textContent.trim(),
          scoreLines: lines(score),
          // 🔴 方框 → 圓。舊寫法問的是「在不在環心的**方框**裡」，
          // 而環心是圓 —— 兩者可以同時「在方框內」且「在圓外」。
          scoreOut: outsideCircle(score),
          zoneOut: outsideCircle(zone),
          // 圓裡的內容不得高過圓本身
          contentFits: ctr.scrollHeight <= Math.ceil(cr.height) + 1,
          actionText: action ? action.textContent.trim() : null,
          actionLines: lines(action),
        };
      });
      check(`${tag}：讀數「${h.text}」只有 1 行`, h.scoreLines, 1);
      checkTruthy(`${tag}：讀數整個在環心圓內（超出 ${h.scoreOut}px）`,
        h.scoreOut <= OUTSIDE_CIRCLE_TOL);
      checkTruthy(`${tag}：新鮮度那一行整個在環心圓內（「${h.zoneText}」超出 ${h.zoneOut}px）`,
        h.zoneOut <= OUTSIDE_CIRCLE_TOL);
      check(`${tag}：環心裝得下自己的內容`, h.contentFits, true);
      check(`${tag}：動作鍵「${h.actionText}」只有 1 行`, h.actionLines, 1);
      await page.close();
    }
  }
}

// ═════════════════════════════════════════════════
// 決策計時器必須吃牆鐘，不得數 tick
//
// 交易者的常態是**下單根本不在這支手機上**（桌機或券商 APP），所以決策跑到
// 一半頁面被鎖屏／切走是常態。舊版 `elapsed += 1` 數的是 setInterval 的
// callback 次數 —— 那段時間 tick 一次都沒發生，時鐘就少算，而
// saveV6Outcome 又把它當 durationSec 寫進紀錄，於是紀錄跟著說謊。
//
// 🔴 怎麼驗（前兩種寫法都試過，都是**死斷言**）：
//   ✗ 開第二個分頁把它推到背景 —— Playwright 預設帶
//     --disable-background-timer-throttling，新舊碼同樣讀到 00:07。
//   ✗ CDP Page.setWebLifecycleState('frozen') —— 需要頁面先真的 hidden，
//     直接送同樣驗不出差別。
//   ✓ 用忙迴圈把頁面的 JS 執行緒卡住。模擬的是同一件事的本質：
//     **這段時間裡 tick 一次都沒發生**。實測差異：新碼 00:07 / 舊碼 00:03。
// ═════════════════════════════════════════════════
{
  console.log('\n── 計時器吃牆鐘（背景不得少算）──');
  const page = await openV3(700);
  await page.evaluate(() => { window.setState('ready'); window.setState('running'); });
  await page.waitForTimeout(1100);

  const BLOCK_MS = 5000;
  await page.evaluate((ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { /* 卡住 event loop，setInterval 排不進來 */ }
  }, BLOCK_MS);
  await page.waitForTimeout(1100); // 解除封鎖後的下一次 tick

  const seen = await page.evaluate(() => ({
    clockSec: (() => {
      const m = /^(\d\d):(\d\d)/.exec(document.getElementById('fdcbTime').textContent.trim());
      return m ? Number(m[1]) * 60 + Number(m[2]) : null;
    })(),
    trueSec: window.elapsedNow(),
  }));
  // 卡住 5s + 前後各約 1.1s ≈ 7s。允許 ±1s 的取樣誤差，但**不允許掉掉整段封鎖時間**
  // （數 tick 的實作在這裡會是 3 秒左右）。
  checkTruthy(
    `卡住 ${BLOCK_MS}ms 後時鐘沒有少算（實際 ${seen.clockSec}s，真值 ${seen.trueSec}s）`,
    seen.clockSec !== null && Math.abs(seen.clockSec - seen.trueSec) <= 1,
  );
  await page.close();
}

// ═════════════════════════════════════════════════
// 決策期間「離開」的記錄
// 交易者在桌機或券商 APP 下單，離開是常態不是失誤 —— 記錄它是陳述事實，不是扣分。
// ═════════════════════════════════════════════════
{
  console.log('\n── 離開記錄（桌機／券商 APP 下單是常態）──');
  const page = await openV3(700);
  await page.evaluate(async () => {
    window.setState('ready'); window.setState('running');
    const fire = (v) => {
      Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    fire('hidden'); await new Promise((r) => setTimeout(r, 4100)); fire('visible');  // 算
    fire('hidden'); await new Promise((r) => setTimeout(r, 1000)); fire('visible');  // 不算（雜訊）
  });
  const live = await page.evaluate(() => ({ count: sess.awayCount, ms: sess.awayMs }));
  check('離開 4.1 秒記一次；1 秒的雜訊不記', live.count, 1);
  checkTruthy(`離開時長記到了（${live.ms}ms）`, live.ms >= 4000 && live.ms < 5000);

  await page.evaluate(() => window.endDecision('close'));
  await page.waitForTimeout(200);
  const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')).slice(-1)[0]);
  check('離開次數落進紀錄', rec.awayCount, 1);

  // 詳情頁：有欄位 → 該格出現；整排不得橫向溢出、每格 1 行
  const shown = await page.evaluate((ts) => {
    window.goTab('session'); window.openSessionDetail(ts);
    const card = document.querySelector('.sd-facts');
    const cells = [...card.querySelectorAll('.sd-fact')].filter((e) => !e.hidden);
    return {
      n: cells.length,
      overflow: card.scrollWidth > card.clientWidth + 1,
      maxLines: Math.max(...cells.map((c) => c.querySelector('.v').getClientRects().length)),
      away: (document.getElementById('sdFactAway') || {}).textContent,
    };
  }, rec.ts);
  check('詳情頁四格都在', shown.n, 4);
  check('facts 那排沒有橫向溢出', shown.overflow, false);
  check('facts 每格都只有 1 行', shown.maxLines, 1);
  check('離開格顯示次數', shown.away, '1 次');

  // 🔴 舊紀錄沒有 awayCount → 整格不顯示，且不得出現「0 次」
  const legacy = await page.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'));
    const old = Object.assign({}, all[all.length - 1], { ts: Date.now() - 60e3 });
    delete old.awayCount; delete old.awayMs;
    all.push(old);
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(all));
    window.openSessionDetail(old.ts);
    const card = document.querySelector('.sd-facts');
    return {
      hidden: document.getElementById('sdFactAwayCell').hidden,
      n: [...card.querySelectorAll('.sd-fact')].filter((e) => !e.hidden).length,
      text: card.textContent,
      overflow: card.scrollWidth > card.clientWidth + 1,
    };
  });
  check('舊紀錄：離開格整格不顯示', legacy.hidden, true);
  check('舊紀錄：剩下三格', legacy.n, 3);
  check('🔴 舊紀錄不得出現「0 次」（缺欄位就不准說否定）', /0\s*次/.test(legacy.text), false);
  check('舊紀錄三格也不橫向溢出', legacy.overflow, false);
  await page.close();
}

// ═════════════════════════════════════════════════
// 決策紀律模式（Settings opt-in，預設關）
// user-facing 一律「決策紀律」；內部識別字仍是 SessionMode='trader'。
// ═════════════════════════════════════════════════
{
  console.log('\n── 決策紀律模式開關 ──');
  const page = await openV3(700);
  const off = await page.evaluate(() => ({
    on: disciplineOn(), fbd: watchMode('MANCINI_FBD'),
    aria: document.getElementById('labDisciplineTile').getAttribute('aria-pressed'),
  }));
  check('預設關閉', off.on, false);
  check('關閉時交易者模板不走守望', off.fbd, false);
  check('關閉時 aria-pressed=false', off.aria, 'false');

  await page.evaluate(() => window.toggleDisciplineMode());
  const on = await page.evaluate(() => ({
    on: disciplineOn(), fbd: watchMode('MANCINI_FBD'), health: watchMode('HEALTH_STRESS'),
    onCls: document.getElementById('labDisciplineTile').classList.contains('mode-on'),
  }));
  check('開啟後 disciplineOn() 為真', on.on, true);
  check('開啟後交易者模板走守望', on.fbd, true);
  check('🔴 開啟也不影響非交易者模板（Health Stress 仍走倒數）', on.health, false);
  check('開啟後磁磚上 mode-on', on.onCls, true);

  // Lab 版面：多一格不得把格線擠爆
  const lay = await page.evaluate(() => {
    window.goTab('lab');
    const g = document.querySelector('.lab-grid');
    const t = document.getElementById('labDisciplineTile');
    return {
      overflow: g.scrollWidth > g.clientWidth + 1,
      nameLines: t.querySelector('.nm').getClientRects().length,
      fits: t.scrollHeight <= Math.ceil(t.getBoundingClientRect().height) + 1,
    };
  });
  check('Lab 格線沒有橫向溢出', lay.overflow, false);
  check('磁磚標題只有 1 行', lay.nameLines, 1);
  check('磁磚裝得下自己的內容', lay.fits, true);

  // 決策進行中不得切換（與「跑中不得換模板」同一個理由）
  await page.evaluate(() => { window.goTab('today'); window.setState('ready'); window.setState('running'); });
  const before = await page.evaluate(() => disciplineOn());
  await page.evaluate(() => window.toggleDisciplineMode());
  const after = await page.evaluate(() => disciplineOn());
  check('決策進行中切換模式會被擋下', after, before);
  await page.close();
}

// ═════════════════════════════════════════════════
// 交易者模板收在開關後面（送審檢查表 #18）
//
// `Canslim` / `Mancini FBD` 是第三方方法論的名字（O'Neil / Adam Mancini），
// 交易者腦子裡本來就在用 —— 改名等於讓他看不懂自己的流程。
// 但 docs/APP_STORE_COMPLIANCE.md 檢查表 #18 說它們不得出現在可見 UI。
// 解法不是改名，是把它們收到 opt-in 後面：預設安裝（含審核員）看不到。
//
// 🔴 讀的是**移除 script/style 後的整頁文字**，不是「有沒有顯示」——
// `display:none` 的文字仍在 DOM 裡，那樣的 gate 擋不住任何抓文字的東西。
// ═════════════════════════════════════════════════
{
  console.log('\n── 交易者模板收在開關後面 ──');
  const page = await openV3(700);
  const pageText = () => page.evaluate(() => {
    const clone = document.body.cloneNode(true);
    clone.querySelectorAll('script,style').forEach((n) => n.remove());
    return clone.textContent;
  });

  const off = await pageText();
  check('🔴 模式關閉時整頁不得出現 Canslim', /canslim/i.test(off), false);
  check('🔴 模式關閉時整頁不得出現 Mancini', /mancini/i.test(off), false);
  check('🔴 模式關閉時整頁不得出現 FBD', /\bFBD\b/.test(off), false);
  check('模式關閉時模板表只剩日常情境',
    await page.evaluate(() => !document.getElementById('tmplDisciplineGroup')), true);

  await page.evaluate(() => window.toggleDisciplineMode());
  await page.waitForTimeout(200);
  const on = await pageText();
  checkTruthy('開啟後 Canslim 回來了', /canslim/i.test(on));
  checkTruthy('開啟後 Mancini FBD 回來了', /mancini/i.test(on));
  check('開啟後三個交易者模板都在',
    await page.evaluate(() => document.querySelectorAll('#tmplDisciplineGroup .tmpl-item').length), 3);

  // 關回去要真的再消失（不是只在第一次生效）
  await page.evaluate(() => window.toggleDisciplineMode());
  await page.waitForTimeout(200);
  const off2 = await pageText();
  check('關回去之後又消失（來回都要成立）', /canslim/i.test(off2), false);
  await page.close();
}

// ═════════════════════════════════════════════════
// 結構守望：決策紀律模式下，交易者模板改用判定出口而不是倒數
//
// 為什麼不是把 v3 的倒數搬去快訊，而是反過來 —— decision-alert.html:694 記著
// 已經付過的學費：「用時間當紀律指標的結果是：品質最好的 setup 被罰得最重。」
// ═════════════════════════════════════════════════
{
  console.log('\n── 結構守望模式（390x700，刻意驗矮的）──');
  const page = await openV3(700);
  // ⚠️ 走**產品自己的開關**，不要直接寫 localStorage ——
  // 交易者模板現在是開關開了才進 DOM，直接改 storage 不會觸發同步，
  // 於是 querySelector 拿到 undefined（寫這條時實際踩到）。
  // 而且走真實路徑本來就比較誠實：使用者就是這樣打開它的。
  await page.evaluate(() => {
    window.toggleDisciplineMode();
    const el = [...document.querySelectorAll('.tmpl-item')].find((x) => x.dataset.id === 'MANCINI_FBD');
    window.selectTmpl(el);
  });
  await page.waitForTimeout(450);
  await page.evaluate(() => window.setState('running'));
  await page.waitForTimeout(1500);

  const run = await page.evaluate(() => ({
    watch: sess.watch,
    time: document.getElementById('fdcbTime').textContent,
    seg: document.getElementById('fdcbSeg').textContent,
    fill: document.getElementById('fdcbFill').style.width,
    inReadiness: document.getElementById('fdcb').classList.contains('in-readiness'),
  }));
  check('交易者模板在模式開啟時走守望', run.watch, true);
  check('🔴 守望不顯示總長（沒有截止時間這回事）', /\//.test(run.time), false);
  check('🔴 守望不推進填充條', run.fill === '0' || run.fill === '0px' || run.fill === '', true);
  check('守望不進 readiness 段（那是時間判紀律的東西）', run.inReadiness, false);
  checkTruthy(`段標籤說得出這是守望（${run.seg}）`, run.seg.includes('守望'));

  // 點 core：開判定列，而不是收束
  await page.evaluate(() => window.nextState());
  await page.waitForTimeout(420);
  const opened = await page.evaluate(() => ({
    open: document.getElementById('watchJudge').classList.contains('open'),
    running: document.getElementById('fdcb').className.includes('state-running'),
  }));
  check('點 core 開判定列', opened.open, true);
  check('🔴 點 core 不會直接收束（收束必須帶著判定）', opened.running, true);

  // 遮擋：用 elementFromPoint 問瀏覽器，不看 bounding rect
  // 🔴 `:not([hidden])` —— 上限那一問的第三顆出口（#wjNone）平常是 hidden 的。
  //    但「靜靜排除掉」是 PLAYBOOK 擋過的東西，所以下面同時驗那個排除本身：
  //    「平常**正好**兩顆」＋「#wjNone 真的 hidden」。沒撞上限就不該有第三個出口。
  const btns = await page.evaluate(() => [...document.querySelectorAll('#watchJudge .wj-btn:not([hidden])')].map((b) => {
    const r = b.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { txt: b.textContent, lines: b.getClientRects().length, self: b.contains(hit) || b === hit };
  }));
  check('兩個判定出口都在', btns.length, 2);
  check('🔴 沒撞上限時「沒有判定」是 hidden（不是逃生門）',
    await page.evaluate(() => document.getElementById('wjNone').hidden), true);
  btns.forEach((b) => {
    check(`判定鍵「${b.txt}」沒被底座/tabbar 蓋住`, b.self, true);
    check(`判定鍵「${b.txt}」只有 1 行`, b.lines, 1);
  });

  // 判定 → 收束，走共用模組的語意
  await page.evaluate(() => window.judgeWatch('entered'));
  await page.waitForTimeout(300);
  const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')).slice(-1)[0]);
  check('判定成立寫成 judged_entered', rec.outcomeTag, 'judged_entered');
  check('紀錄標上語意版本', rec.judgmentSchema, 'structure_watch_v1');
  checkTruthy('判定算紀律', await page.evaluate((t) => window.TENKI_OUTCOME.isDisciplined(t), rec.outcomeTag));
  check('收束後判定列收起', await page.evaluate(() => document.getElementById('watchJudge').classList.contains('open')), false);

  // 🔴 守望沒有 readiness 這個量 → 寫 null，畫面不得說否定
  check('🔴 守望紀錄的 reachedReadiness 是 null（不是 false）', rec.reachedReadiness, null);
  const detail = await page.evaluate((ts) => {
    window.goTab('session'); window.openSessionDetail(ts);
    return {
      fact: document.getElementById('sdFactReadiness').textContent,
      headline: document.getElementById('sdOutcomeHeadline').textContent,
      negative: /未達|未進入/.test(document.querySelector('.sd-body').textContent),
    };
  }, rec.ts);
  check('🔴 詳情頁不得對守望紀錄印出否定的 readiness', detail.negative, false);
  check('readiness 欄留白', detail.fact, '—');
  checkTruthy(`收束標題說得出判定（${detail.headline}）`, detail.headline.includes('判定'));

  // 對照組：同一個模式下，非交易者模板一個字都不變
  await page.evaluate(() => {
    window.setState('idle');
    const el = [...document.querySelectorAll('.tmpl-item')].find((x) => x.dataset.id === 'HEALTH_STRESS');
    window.selectTmpl(el);
  });
  await page.waitForTimeout(450);
  await page.evaluate(() => window.setState('running'));
  await page.waitForTimeout(1500);
  const ctrl = await page.evaluate(() => ({
    watch: sess.watch,
    time: document.getElementById('fdcbTime').textContent,
    fill: document.getElementById('fdcbFill').style.width,
  }));
  check('🔴 對照組：Health Stress 仍走倒數', ctrl.watch, false);
  checkTruthy(`對照組仍顯示總長（${ctrl.time}）`, ctrl.time.includes('/'));
  checkTruthy(`對照組填充條仍在推進（${ctrl.fill}）`, ctrl.fill !== '0' && ctrl.fill !== '0px' && ctrl.fill !== '');
  await page.close();
}

// ═════════════════════════════════════════════════
// Energy 長條圖不得被截斷
//
// founder 2026-08-20 實走：「體能 長條圖被截斷」。實測 ≤880px 高時
// .bb-bars 被 flex 壓成 33px，而長條仍是 JS 算出來的 53px 絕對高度，
// 上緣整排被 overflow:hidden 削掉 —— 而且**畫面上毫無破綻**。
//
// 🔴 不要用 `card.scrollHeight > card.clientHeight` 當斷言：實測在 bug 存在時
// 它仍然回報 false（壓扁被 .bb-bars 吸收，它自己的 overflow:hidden 又把後果吞掉）。
// **一個「藏起來」的容器會讓上層的溢出偵測說謊** —— 要直接問每一根長條。
//
// 🔴 而且要在**動畫跑動時逐幀量**：待機呼吸會把長條放大到 1.16 倍，
// 靜態量到「剛好放得下」不代表波峰不會被削。
// ═════════════════════════════════════════════════
{
  console.log('\n── Energy 長條圖（不得被截斷）──');
  for (const h of [932, 844, 760, 700, 660]) {
    const page = await openV3(h);
    await page.evaluate(() => {
      const t = document.getElementById('snapTrack');
      t.scrollLeft = t.querySelector('[data-page="3"]').offsetLeft;
    });
    await page.waitForTimeout(2600); // 等進場動畫（scaleY 0.06→1）跑完，進入待機呼吸

    const m = await page.evaluate(() => new Promise((res) => {
      const host = document.getElementById('bbBars');
      let clippedFrames = 0; let maxH = 0; let frames = 0;
      (function f() {
        const hr = host.getBoundingClientRect();
        [...host.children].forEach((x) => {
          const r = x.getBoundingClientRect();
          if (r.top < hr.top - 0.5) clippedFrames++;      // 頂端被容器切掉
          if (r.height > maxH) maxH = r.height;
        });
        if (++frames < 90) requestAnimationFrame(f);
        else res({
          clippedFrames,
          maxH: +maxH.toFixed(1),
          boxH: +hr.height.toFixed(1),
          n: host.children.length,
          shortest: Math.min(...[...host.children].map((x) => x.getBoundingClientRect().height)),
          barsOverflow: host.scrollHeight > host.clientHeight + 1,
        });
      })();
    }));

    check(`${h}px：🔴 沒有任何一根長條被切（90 幀取樣，含呼吸波峰）`, m.clippedFrames, 0);
    checkTruthy(`${h}px：最高的長條放得進容器（${m.maxH} ≤ ${m.boxH}）`, m.maxH <= m.boxH + 0.5);
    check(`${h}px：長條容器自己不溢出`, m.barsOverflow, false);
    check(`${h}px：15 根長條都在`, m.n, 15);
    checkTruthy(`${h}px：最矮的長條仍看得見（${m.shortest.toFixed(1)}px）`, m.shortest >= 6);
    await page.close();
  }
}

// ═════════════════════════════════════════════════
// 環心的新鮮度那一行：可以兩行，但**不准把詞斷成孤字**
//
// founder 2026-08-25 實走截圖：過期狀態的「讀數已過期 · 重新掃一次」在環心裡
// 逐字斷行，390 寬實測 122px + 12px —— 也就是「…重新掃一」/「次」，
// 一個孤字掉到第二行。這一格在此之前**完全沒有斷言**（第三輪補了讀數與動作鍵，
// 漏了它），所以沒有任何東西會喊痛。
//
// 🔴 斷言問的是**意圖**不是行數：這一行本來就放不下一行（環心只有 121~129px），
// 所以不能要求「1 行」；要求的是**每一行都不是孤字**。
// ⚠️ 也不能改用 nowrap —— 那串比環心寬，只會推出圓外（第三輪付過的學費）。
// ═════════════════════════════════════════════════
{
  console.log('\n── 環心新鮮度那一行（過期文案不得斷成孤字）──');
  for (const width of [360, 375, 390, 414]) {
    const page = await openV3(700, { width, readingAgeMs: 40 * 60e3 });
    const m = await page.evaluate(() => {
      const z = document.getElementById('edgeTraceZone');
      const c = document.querySelector('.tl-edge-center');
      const r = document.createRange(); r.selectNodeContents(z);
      const rects = [...r.getClientRects()].map((x) => Math.round(x.width));
      // 🔴 方框 → 圓（見檔頭 OUTSIDE_CIRCLE_TOL）。這一行掛在圓的下半部，
      // 那裡圓已經收窄 —— 方框斷言在傷得最重的時候仍然全綠。
      const cr = c.getBoundingClientRect();
      const cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2, R = cr.width / 2;
      let out = 0;
      for (const x of r.getClientRects()) {
        for (const [px, py] of [[x.left, x.top], [x.right, x.top], [x.left, x.bottom], [x.right, x.bottom]]) {
          out = Math.max(out, Math.hypot(px - cx, py - cy) - R);
        }
      }
      return { text: z.textContent, rects, out: Math.round(out * 10) / 10 };
    });
    checkTruthy(`${width}px：過期時這一行有話說（${m.text}）`, /過期/.test(m.text));
    // 12px 字級下 3 個字約 36px —— 比這更窄的一行就是被斷出來的孤字。
    checkTruthy(`${width}px：🔴 沒有孤字（每行寬度 ${JSON.stringify(m.rects)}）`,
      m.rects.length > 0 && Math.min(...m.rects) >= 36);
    checkTruthy(`${width}px：這一行整個在環心圓內（超出 ${m.out}px）`,
      m.out <= OUTSIDE_CIRCLE_TOL);
    await page.close();
  }
}

// ═════════════════════════════════════════════════
// 「決策進行中」標記（docs/TRADINGVIEW-ALERT-SPEC.md §8）
//
// 跨頁那一半（快訊真的安靜下來）由 preview-decision-chain.mjs 驗 —— 它要開兩個
// page。這裡驗的是**這一頁自己的責任**：標記在 running 時存在、其餘 state 一律
// 消失，而且**自己起跑的決策也算「進行中」**（§8 說的是 Session，不是「快訊來的
// Session」）。⚠️ 交棒那條路會在 acceptHandoff 裡再發佈一次，所以只驗快訊鏈
// 的話，setState 這條路壞掉不會有任何東西喊痛 —— 實測過，真的全綠。
// ═════════════════════════════════════════════════
{
  console.log('\n── 決策進行中標記（自己起跑的決策也算）──');
  const page = await openV3(700);
  const KEY = 'tenki.v6.activeDecision.v1';
  const read = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);

  check('idle 時沒有標記', await read(), null);
  await page.evaluate(() => { window.nextState(); window.nextState(); }); // idle→ready→running
  await page.waitForTimeout(600);
  // ⚠️ 標記不存在時**每一條都要是具名失敗**，不是 TypeError ——
  // 反向驗證時實際踩到：拿掉發佈之後前兩條紅完，第三條讀 m.expiresAtMs 直接把
  // 腳本炸掉，下一個人看到的是 stack trace 而不是「標記沒發佈」。
  const m = (await read()) || {};
  checkTruthy('🔴 自己起跑的決策也要發佈標記（不是只有快訊來的）',
    typeof m.startedAtMs === 'number');
  check('沒有標的就寫 null，不編一個', m.symbol === undefined ? '(沒有標記)' : m.symbol, null);
  checkTruthy('標記自帶到期時間（心跳在背景會說謊，所以不用心跳）',
    typeof m.expiresAtMs === 'number' && m.expiresAtMs > Date.now());
  // 倒數模式的到期＝模板時長＋寬限，**不是**守望那個 30 分鐘上限。
  const dur = await page.evaluate(() => TEMPLATES[currentTmpl].durationSec);
  const span = typeof m.expiresAtMs === 'number' ? (m.expiresAtMs - m.startedAtMs) / 1000 : null;
  checkTruthy(`到期時間貼著這個模板的時長（${span === null ? '沒有標記' : Math.round(span) + 's'} vs ${dur}s）`,
    span !== null && span <= dur + 120);

  await page.evaluate(() => window.nextState());   // running → 收束
  await page.waitForTimeout(600);
  check('🔴 收束後標記一定要消失（留著會靜默吃掉之後每一則快訊）', await read(), null);

  // 🔴 第十輪的閘門：Session 列上「標的 · 流程名」只給**快訊決策**。
  // saveV6Outcome 對自己起跑的決策寫的是 `symbol: session.name`（＝模板名），
  // 所以少了 `source === 'alert'` 這道閘門就會印出「Health Stress · Health Stress」。
  await page.evaluate(() => window.goTab('session'));
  await page.waitForTimeout(600);
  const selfRow = await page.evaluate(() => {
    const nm = document.querySelector('#sessionList .session-item .nm');
    return nm ? nm.textContent.trim() : null;
  });
  checkTruthy(`自己起跑的決策：Session 列有名字（${selfRow}）`, !!selfRow);
  check('🔴 自己起跑的決策不得被印成「模板名 · 模板名」', /(.+) · \1/.test(selfRow || ''), false);
  await page.close();
}

// ═══════════════════════════════════════════════════════════════════════
// #232 —— 「滑動看更多 · Swipe」教學膠囊不得蓋住資料
//
// founder 兩次回報同一顆膠囊：先是蓋住波形圖，改放「卡頭↔圖表中點」之後改成
// 蓋住 HRV 數字。根因不是座標挑錯 —— 是**那張卡從卡頭到波形是滿的**
// （.vhead / .vlabel / .metric-num / canvas 四層連續），卡片裡沒有它能站的地方。
// 所以斷言問的是「有沒有壓到卡片裡的任何一層」，不是「有沒有壓到 #hrvVal」——
// 只盯一個元素的話，把膠囊往左移 20px 就會變綠，而它只是改壓 #hrVal。
//
// 🔴 同時守第二件事：版面活在 `.phone`（高度夾在 844）裡，但那幾條 media query
// 量的是**視窗**。視窗比外框高時版面會拿到一套為更大螢幕設計的尺寸，塞不進外框，
// 輪播圓點整排掉到 FDCB 底座下面。既有那條圓點斷言只跑 390×844，所以從沒紅過 ——
// 這裡改成掃五個尺寸，其中 430×932 與 1280×900 正是會破的那兩個。
// ═══════════════════════════════════════════════════════════════════════
{
  console.log('\n── #232 滑動提示 + 外框／視窗尺寸錯位（掃五個尺寸）──');
  const SIZES = [
    { w: 375, h: 667, name: 'iPhone SE' },
    { w: 390, h: 844, name: 'iPhone 13/14' },
    { w: 414, h: 896, name: 'iPhone XR（外框真的這麼高）' },
    { w: 430, h: 932, name: 'iPhone 16 Pro Max（外框夾在 844）' },
    { w: 1280, h: 900, name: '桌機預覽（外框夾在 844）', desktop: true },
  ];
  // 膠囊自己 33px；上下各留 6px。這兩個數字跟 v6 的 show() 是一組的。
  const HINT_H = 33, CLEAR = 6, NEED = HINT_H + CLEAR * 2;

  for (const s of SIZES) {
    const page = await openV3(s.h, { width: s.w, query: '?hint=1', desktop: !!s.desktop });
    // 提示自己在 ~650ms 後 show()、4800ms 後自動收走。等它真的出現，
    // **不要用固定 timeout 猜** —— 逾時就當作「這個尺寸不顯示」，那本身就是被驗的行為。
    const shown = await page
      .waitForFunction(() => document.getElementById('snapHint').classList.contains('on'),
        { timeout: 6000 })
      .then(() => true).catch(() => false);

    const g = await page.evaluate(() => {
      const hint = document.getElementById('snapHint');
      const dots = document.getElementById('snapDots');
      const dock = document.getElementById('fdcb');
      const db = dots.getBoundingClientRect(), kb = dock.getBoundingClientRect();
      // 🔴 遮擋要問 elementFromPoint，不能只看 rect —— 被底座蓋住不會改變 rect，
      // 只量 rect 的斷言在這個 bug 面前永遠是綠的（PLAYBOOK 記載過同一族）。
      const seenBy = (el) => {
        const r = el.getBoundingClientRect();
        const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return t && el.contains(t) ? true : (t ? (t.id || String(t.className).split(' ')[0] || t.tagName) : 'null');
      };
      // ⚠️ 這一條踩過：膠囊自己是 `pointer-events:none`（要讓滑動穿過去），
      // 而 `elementFromPoint` **會直接跳過**這種元素 —— 所以拿它問膠囊本人，
      // 永遠回不到膠囊，斷言恆紅、而且紅得看起來像版面壞掉。
      // 這裡暫時把它翻成 auto 再問：測的是**視覺堆疊**（有沒有被底座蓋住），
      // 不是它該不該吃點擊。問完就翻回去。
      const hpe = hint.style.pointerEvents;
      hint.style.pointerEvents = 'auto';
      const hintSeen = seenBy(hint);
      hint.style.pointerEvents = hpe;
      const hb = hint.getBoundingClientRect();
      const overlaps = [];
      document.querySelectorAll(
        '#snapTrack .vhead, #snapTrack .vlabel, #snapTrack .metric-num, #snapTrack canvas',
      ).forEach((el) => {
        const b = el.getBoundingClientRect();
        if (!(b.right < hb.left || b.left > hb.right || b.bottom < hb.top || b.top > hb.bottom)) {
          overlaps.push(el.id || String(el.className).split(' ')[0]);
        }
      });
      return {
        band: Math.round((kb.top - db.bottom) * 100) / 100,
        dots: seenBy(dots),
        hint: hintSeen,
        overlaps: [...new Set(overlaps)],
        ring: Math.round(document.querySelector('#today-screen .tl-edge').getBoundingClientRect().height),
      };
    });

    const tag = `${s.name} ${s.w}×${s.h}`;
    // ① 這條在 430×932 / 1280×900 上，修好 media query 之前就是紅的。
    check(`${tag}：輪播圓點沒有被底座蓋掉（環 ${g.ring}px、帶寬 ${g.band}px）`, g.dots, true);
    if (shown) {
      check(`${tag}：🔴 膠囊不得壓到卡片任何一層`, g.overlaps, []);
      check(`${tag}：膠囊顯示了就要真的看得見（不在底座下）`, g.hint, true);
    }
    // ② 帶寬明顯夠就一定要出現；明顯不夠就一定不能出現。
    //    中間那段（NEED ~ NEED+15）刻意不斷言 —— 那是實作的判準，不是產品承諾。
    if (g.band >= NEED + 15) checkTruthy(`${tag}：帶寬夠（${g.band}px）就要教一次手勢`, shown);
    if (g.band < NEED) check(`${tag}：🔴 帶寬不夠（${g.band}px）就不得顯示`, shown, false);
    await page.close();
  }
}

// ═══════════════════════════════════════════════════════════════════════
// 底座的模板名不得被截斷
//
// founder 2026-08-28 實走截圖：底座寫的是「Health Stre…」。
// `.fdcb-tmpl-name{max-width:72px}`（#175 2026-07-11 留下的）——
// 「Health Stress」在容器字型下實測 **70px**，只剩 2px 餘裕，所以**模擬器剛好過、
// 實機（iPhone 的 SF Pro 較寬）就被切**。而「Canslim High RS」需要 89px，
// **任何字型下都被切**。這是 PLAYBOOK「只剩幾 px 餘裕，字型換一下就翻」的同一族。
//
// 🔴 一定要走**產品路徑**（真的把那個模板選起來），不能注入 textContent ——
// 第一次量的時候我就是注入文字，而 renderFdcb() 會把它改回去，
// 於是量到「沒事」**是假的**（文字根本沒換成功）。
// ⚠️ 交易者那三個模板要先開決策紀律模式才進 DOM（第七輪的 gate）。
// ═══════════════════════════════════════════════════════════════════════
{
  console.log('\n── 底座的模板名不得被截斷（走產品路徑選模板）──');
  // 360 是最窄的機型；模板欄變寬是從中間那欄借空間，所以最窄的地方最該驗。
  for (const width of [360, 375, 390]) {
    const page = await openV3(700, { width });
    // 交易者模板是 opt-in 才進 DOM —— 不開就只驗得到三個，等於漏掉最長的那個
    await page.evaluate(() => window.toggleDisciplineMode());
    await page.waitForTimeout(200);
    const ids = await page.evaluate(() => [...document.querySelectorAll('.tmpl-item')].map((x) => x.dataset.id));
    // 🔴 前提：**最長的那個**（Canslim High RS）真的在清單裡。
    // 少了它這一整段會全綠而什麼都沒守到 —— 這是「斷言跑在真的會執行的路徑上」那條。
    // ⚠️ 不要斷言「剛好六個」：openV3 會另外種兩個自訂模板（六秒／三分半）。
    checkTruthy(`${width}px：最長的模板在清單裡（共 ${ids.length} 個）`,
      ids.includes('CANSLIM_HIGH_RS'));

    for (const id of ids) {
      await pickTmpl(page, id);
      await page.waitForTimeout(420); // selectTmpl 260ms 後才 closeSheet + setState
      const m = await page.evaluate(() => {
        const n = document.getElementById('fdcbName');
        const t = document.getElementById('fdcbTime');
        const rg = document.createRange(); rg.selectNodeContents(t);
        return {
          name: n.textContent.trim(),
          need: n.scrollWidth, shown: Math.round(n.getBoundingClientRect().width),
          cut: n.scrollWidth > n.clientWidth + 0.5,
          clockLines: rg.getClientRects().length,
          clockCut: t.scrollWidth > t.clientWidth + 0.5,
        };
      });
      checkTruthy(`${width}px：「${m.name}」沒有被切（需 ${m.need}px、給 ${m.shown}px）`, !m.cut);
      // 模板欄變寬是跟中間那欄借的 —— 借過頭就換時鐘壞掉，兩邊要一起鎖
      check(`${width}px：「${m.name}」時，中間的時鐘仍是 1 行`, m.clockLines, 1);
      checkTruthy(`${width}px：「${m.name}」時，中間的時鐘沒有被切`, !m.clockCut);
      await page.evaluate(() => window.openSheet());
      await page.waitForTimeout(120);
    }
    await page.close();
  }

  // 🔴 上限只在「名字比它長」時才起作用 —— 六個內建名字最長 89px，所以把上限從
  // 72 提到 100 對它們**零成本**（欄位是內容寬，不會因為上限變大就變寬）。
  // 實際驗過：把上限灌到 260px，上面那圈斷言**零條紅**。也就是說上面那組
  // 「中間的時鐘仍是 1 行」**擋不住上限訂太大** —— 它守的是「未來有人取了一個
  // 長到會擠爆中間欄的內建名字」，不是守這一輪的改動。這點必須講明，不然下一個人
  // 會以為那組斷言在保證這件事。
  //
  // 真正會撐開欄位的是**使用者自訂的長名字**。這裡鎖住的是那件事該有的樣子：
  // 它被 ellipsis 是**刻意的** —— 那是使用者自己取的字，不為它把中間欄吃掉。
  //
  // ⚠️ 一併記下（**不是這一輪造成的、也沒有修**）：選完模板會進 ready 狀態，
  // 而 ready 的中間欄印的是「<模板名> · <時長>」。自訂名字太長時那裡會折成兩行 ——
  // 實測 360 寬在 **72px 與 100px 兩個上限下都一樣會折**，所以它跟這個上限無關。
  {
    const LONG = '超長自訂模板名稱測試用不得吃掉中間欄';
    const page = await openV3(700, {
      width: 360,
      templates: [{ id: 'long', name: LONG, durationSec: 180, color: '#CB5FB0', icon: 'heart', segLabel: 'Focus' }],
    });
    // ⚠️ 自訂模板在 sheet 裡的 data-id 是 `CUSTOM_<id>`（customTmplKey），不是裸 id。
    // 用錯 id 時 pickTmpl 只是回 false、底座維持預設模板 —— 下面三條就會**空過**。
    // 所以先把「真的選到了」變成一條具名斷言（第一版就是踩這個踩到假綠）。
    const picked = await pickTmpl(page, 'CUSTOM_long');
    checkTruthy('360px：超長自訂模板真的被選起來了（不然下面三條是空過的）', picked);
    await page.waitForTimeout(420);
    const m = await page.evaluate(() => {
      const n = document.getElementById('fdcbName');
      const t = document.getElementById('fdcbTime');
      const rg = document.createRange(); rg.selectNodeContents(t);
      return {
        cut: n.scrollWidth > n.clientWidth + 0.5,
        nameW: Math.round(n.getBoundingClientRect().width),
        coreW: Math.round(document.querySelector('.fdcb-core').getBoundingClientRect().width),
        clockLines: rg.getClientRects().length,
        clockCut: t.scrollWidth > t.clientWidth + 0.5,
      };
    });
    checkTruthy(`360px：超長的自訂名字被 ellipsis 是刻意的（給 ${m.nameW}px）`, m.cut);
    // ⚠️ 這裡**不**斷言中間欄的行數：ready 狀態的中間欄印的是模板名本身，
    // 自訂名字太長時在任何上限下都會折（實測 72px 與 100px 一樣）——
    // 把一個既有行為寫成斷言，等於把「我沒改壞」講成「我修好了」。
    checkTruthy(`360px：左欄吃掉中間欄之後，中間欄仍有一半以上的空間（${m.coreW}px）`,
      m.coreW >= 150);
    await page.close();
  }
}

// ═══════════════════════════════════════════════════════════════════════
// 底座左欄印的是「這一筆決策的界線」，不是「模板設定了多久」
//
// founder 2026-09-03 實走真實快訊、放了 6 分鐘：底座**同一列**左邊寫「3:00」、
// 中間寫「06:16」。結構守望根本不倒數 —— 它唯一的界線是 WATCH_CEILING_SEC
// （30 分鐘殭屍上限），所以那個 3:00 在守望模式下**不是一個存在的量**。
//
// ⚠️ 這一格的斷言要問**取捨**，不是問字面：
//   守望 → 不得印該模板的倒數時長，要印上限
//   倒數 → 照舊印自己的時長（不得被誤傷）
// 兩邊一起鎖，才擋得住「乾脆全部都印上限」這種把一邊修好、另一邊弄壞的改法。
// ═══════════════════════════════════════════════════════════════════════
{
  console.log('\n── 底座左欄：守望印上限，倒數印時長 ──');
  const page = await openV3(700);

  // ① 倒數模板（預設 Health Stress，3:00）—— 決策紀律模式關著
  const countdown = await page.evaluate(() => ({
    dur: document.getElementById('fdcbDur').textContent.trim(),
    tmplDur: TEMPLATES[currentTmpl].durationSec,
    watch: watchMode(currentTmpl),
  }));
  check('倒數模板不走守望（前提）', countdown.watch, false);
  checkTruthy(`倒數模板照舊印自己的時長（${countdown.dur}）`,
    countdown.dur.startsWith('3:00'));
  checkTruthy('🔴 倒數模板不得被誤傷成「上限」', !countdown.dur.includes('上限'));

  // ② 守望模板 —— 走產品路徑：開決策紀律模式 → 選 Mancini FBD → 起跑
  await page.evaluate(() => {
    window.toggleDisciplineMode();
    const el = [...document.querySelectorAll('.tmpl-item')].find((x) => x.dataset.id === 'MANCINI_FBD');
    window.selectTmpl(el);
  });
  await page.waitForTimeout(500);
  const ready = await page.evaluate(() => ({
    dur: document.getElementById('fdcbDur').textContent.trim(),
    centre: document.getElementById('fdcbTime').textContent.trim(),
    watch: watchMode(currentTmpl),
    tmplDur: TEMPLATES[currentTmpl].durationSec,
    ceiling: WATCH_CEILING_SEC,
  }));
  check('守望模板真的走守望（前提，不然下面全是空過的）', ready.watch, true);
  checkTruthy(`🔴 守望不得印該模板的倒數時長（現在是「${ready.dur}」）`,
    !ready.dur.startsWith('3:00'));
  checkTruthy(`守望印的是上限（${ready.dur}）`, /上限/.test(ready.dur) && /30:00/.test(ready.dur));
  // 同一個謊的第二個出口：ready 狀態中間欄也印同一個界線
  checkTruthy(`🔴 ready 的中間欄也不得印倒數時長（現在是「${ready.centre}」）`,
    !/· 3:00$/.test(ready.centre));
  // ⚠️ 這一格**不能**直接印「上限 30:00」：實測最長的模板名配上它會折成 2 行
  // （既有的「中間的時鐘仍是 1 行」把它擋下來的）。上限由左欄負責，這裡只講跑法。
  checkTruthy(`ready 的中間欄講的是跑法（${ready.centre}）`, /守望/.test(ready.centre));

  // ③ 跑起來、推到超過模板時長 —— founder 截到的正是這一刻
  await page.evaluate(() => window.setState('running'));
  await page.waitForTimeout(1100);
  await page.evaluate(() => { sess.startedAtMs = Date.now() - 376 * 1000; });
  await page.waitForTimeout(1300);
  const run = await page.evaluate(() => ({
    dur: document.getElementById('fdcbDur').textContent.trim(),
    clock: document.getElementById('fdcbTime').textContent.trim(),
    fill: document.getElementById('fdcbFill').style.width,
  }));
  checkTruthy(`🔴 跑到 ${run.clock} 時左欄仍不得寫 3:00（現在是「${run.dur}」）`,
    !run.dur.includes('3:00'));
  checkTruthy(`時鐘真的超過模板時長了（${run.clock}）`, /^0[6-9]:/.test(run.clock));
  // 守望不畫倒數條 —— founder 看到的那條是靜態三段軌，這條鎖住「填充不動」
  check('守望模式的倒數填充不得推進', run.fill === '' || run.fill === '0px' || run.fill === '0', true);
  await page.close();
}

// ═══════════════════════════════════════════════════════════════════════
// 快訊交棒 + 決策紀律模式**關著** —— 設定與事實故意分岔的那條路
//
// founder 2026-09-03 第二批實走：18:23 在 App 內建瀏覽器（開關開著）左欄寫
// 「上限 30:00」✅，18:31 在**主畫面 PWA**（另一個 storage 容器，開關是預設的關）
// 同一個底座寫 `ES1!` / **3:00** / 12:19 · 結構守望 🔴 —— 上一輪的修法只修好一半。
//
// 🔴 為什麼上一組斷言抓不到：它走的是**手動路徑**（toggleDisciplineMode →
// selectTmpl），開關永遠是開的，`watchMode()` 與 `sess.watch` 永遠一致。
// 而 acceptHandoff() 明文寫著「快訊交棒過來的決策一律 sess.watch = true，
// **不看 Lab 那個開關**」—— 會壞的組合是「快訊 + 開關關著」，那條路一次都沒走過。
//
// 所以這一段除了驗畫面，還**直接鎖住那個分岔本身**（sess.watch true 而
// watchMode() false）：哪天有人把兩者統一了，這條會請他先去看 acceptHandoff 的理由。
// ═══════════════════════════════════════════════════════════════════════
{
  console.log('\n── 快訊交棒（決策紀律模式關著）：界線問的是這一次怎麼跑 ──');
  const page = await openV3(700, {
    query: '#decision',
    handoff: { symbol: 'ES1!', templateId: 'MANCINI_FBD', originAlertId: 'a-r15', price: 7677.75 },
  });
  await page.waitForTimeout(600);

  const st = await page.evaluate(() => ({
    state: STATES[stateIdx],
    tmpl: currentTmpl,
    sessWatch: !!(sess && sess.watch),
    setting: watchMode(currentTmpl),
    dur: document.getElementById('fdcbDur').textContent.trim(),
    name: document.getElementById('fdcbName').textContent.trim(),
    seg: document.getElementById('fdcbSeg').textContent.trim(),
    tmplDur: TEMPLATES[currentTmpl].durationSec,
  }));

  // 前提：這條路真的走到了（不然底下全是空過的）
  check('交棒真的起跑了（前提）', st.state, 'running');
  check('交棒帶對模板（前提）', st.tmpl, 'MANCINI_FBD');
  check('底座左欄顯示標的（前提）', st.name, 'ES1!');
  // 🔴 分岔本身：這一次是守望，但 Lab 的設定說不是
  check('🔴 這一次的事實：sess.watch 為真', st.sessWatch, true);
  check('🔴 而設定（watchMode）為假 —— 兩者在快訊這條路上故意不一致', st.setting, false);
  // 畫面要講的是事實，不是設定
  checkTruthy(`🔴 左欄不得印該模板的倒數時長（現在是「${st.dur}」）`, !st.dur.startsWith('3:00'));
  checkTruthy(`左欄印的是上限（${st.dur}）`, /上限/.test(st.dur) && /30:00/.test(st.dur));
  checkTruthy(`段標仍是結構守望（${st.seg}）`, /結構守望/.test(st.seg));

  // 🔴 **收束那一格也在講這一次怎麼跑** —— 同一個矛盾的第三個出口。
  // founder 2026-09-10 用真實 TradingView 快訊實走截到：一筆以
  // 「ES1! / 上限 30:00 / 結構守望」跑完的決策，收束時底座印的是
  // 「Mancini FBD / **3:00** ✓ 判定不成立 · 未進場」——
  // 因為 complete 時 `tmplBoundLabel` 退回問 `watchMode()`（Lab 開關，
  // 主畫面 PWA 裡是預設的關）。
  // complete 是一份**對剛剛發生的事的報告**，報告必須問事實。
  // ⚠️ 判定完會因為 `sess.originAlertId` 導回 `/decision-alert/#result`
  // （那是刻意的：收束頁在那一頁）—— 導走之後這裡就沒有底座可以量了。
  // 這一條要驗的是**complete 那一格印什麼**，不是回程；回程本身在
  // preview-strip-color / preview-decision-chain 各有完整覆蓋。
  // 所以判定前把 originAlertId 拿掉，讓它留在 /v3/ 的 complete 狀態。
  // 🔴 `sess.watch` 一個字都不動 —— 那才是這條在測的東西。
  await page.evaluate(() => { if (sess) sess.originAlertId = null; });
  await page.evaluate(() => window.judgeWatch('stood_down'));
  await page.waitForTimeout(500);
  const done = await page.evaluate(() => ({
    state: STATES[stateIdx],
    sessAlive: !!sess,
    dur: document.getElementById('fdcbDur').textContent.trim(),
  }));
  check('判定完停在 complete（前提）', done.state, 'complete');
  // sess 只有 idle 分支才會被清掉 —— 這條同時鎖住那件事，
  // 因為一旦有人在 complete 之前清掉 sess，上面那條就會退回問設定而沒人發現。
  check('🔴 complete 時 sess 還在（報告要問得到事實）', done.sessAlive, true);
  checkTruthy(`🔴 收束那一格不得印倒數時長（現在是「${done.dur}」）`, !done.dur.startsWith('3:00'));
  checkTruthy(`收束印的是這一次真正的界線（${done.dur}）`, /上限/.test(done.dur) && /30:00/.test(done.dur));

  await page.close();
}

// ═══════════════════════════════════════════════════════════════════════
// 底座上的每一個字都要讀得到 —— 逐模板掃
//
// founder 2026-09-06 實走截圖（Mancini FBD 守望跑到 00:13）：時鐘是紫的。
// 查下去 `.fdcb-time` 吃 `var(--primary)` ＝ **模板的識別色**，於是
// Mancini FBD 的 #5E3A87 壓在底座上只有 **1.94:1**（AA 大字門檻都要 3.0），
// 而 Health Stress 的青是 6.80:1 —— **同一個元件，換個模板就從能讀變成不能讀**。
//
// 🔴 所以這條斷言不是「不准用紫色」，是**逐模板掃過每一個文字節點**。
// 只擋紫色的話，下一個人取一個深色模板色就又破了；而問題的形狀是
// 「顏色綁在『哪一個模板』而不是『這是什麼東西』」。
//
// ⚠️ 背景要**往上走到真的有底色的那一層**再算 —— 子元素多半是透明的，
// 拿元素自己的 background-color 去算會得到 rgba(0,0,0,0)，那是死斷言。
//
// 🔴 **已知涵蓋不到的一塊，先講清楚**：`::before` / `::after` 的 content
// 不是子文字節點，這個掃描看不到它們（例如 ready 狀態時鐘前面那個 ▶）。
// 那些要嘛個別列出來驗，要嘛就別用偽元素放會變色的字。
// 說出涵蓋範圍的邊界，比讓下一個人以為「全掃過了」誠實。
// ═══════════════════════════════════════════════════════════════════════
{
  console.log('\n── 底座文字對比：六個模板 × 三個狀態 ──');
  const page = await openV3(844);
  await page.evaluate(() => window.toggleDisciplineMode());   // 交易者模板才進得了 DOM
  await page.waitForTimeout(300);

  const TEMPLATES = ['CANSLIM_GS', 'CANSLIM_HIGH_RS', 'MANCINI_FBD', 'WORK_FOCUS', 'HEALTH_STRESS', 'EXERCISE'];
  const AA = 4.5;
  const worst = [];

  for (const tid of TEMPLATES) {
    const ok = await pickTmpl(page, tid);
    if (!ok) { check(`前提：找得到模板 ${tid}`, ok, true); continue; }
    await page.waitForTimeout(250);
    for (const state of ['ready', 'running']) {
      if (state === 'running') await page.evaluate(() => window.setState('running'));
      await page.waitForTimeout(state === 'running' ? 1100 : 250);
      const rows = await page.evaluate(() => {
        const lin = (c) => ((c /= 255), c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        const relL = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        const parse = (s) => (s.match(/[\d.]+/g) || []).map(Number);
        // 往上走到第一個不透明的底色 —— 子元素多半 transparent。
        const bgOf = (el) => {
          for (let n = el; n; n = n.parentElement) {
            const c = parse(getComputedStyle(n).backgroundColor);
            if (c.length >= 3 && (c[3] === undefined || c[3] > 0.5)) return c.slice(0, 3);
          }
          return [2, 6, 23];
        };
        const out = [];
        for (const el of document.querySelectorAll('#fdcb *')) {
          const txt = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
          if (!txt) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < 0.15) continue;
          const fg = parse(cs.color).slice(0, 3);
          const a = parse(cs.color)[3];
          const bg = bgOf(el);
          // 半透明前景先合成到底色上，不然算出來會比實際好看。
          const mix = a !== undefined && a < 1 ? fg.map((v, i) => v * a + bg[i] * (1 - a)) : fg;
          const L1 = relL(mix), L2 = relL(bg);
          const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
          out.push({ cls: el.className || el.id, txt: txt.slice(0, 14), ratio: Math.round(ratio * 100) / 100 });
        }
        return out;
      });
      for (const r of rows) if (r.ratio < AA) worst.push({ tid, state, ...r });
    }
    await page.evaluate(() => window.setState('idle'));
    await page.waitForTimeout(200);
  }

  if (worst.length) {
    console.log('   不合格的節點：');
    for (const w of worst.slice(0, 12)) console.log(`     ${w.tid}/${w.state}  ${w.ratio}:1  .${w.cls}  「${w.txt}」`);
  }
  check(`🔴 底座上每個文字對底色 ≥ ${AA}:1（六個模板 × ready/running）`,
    worst.map((w) => `${w.tid}/${w.cls}@${w.ratio}`), []);
  await page.close();
}

// ── 三段軌是結構，不得穿語義色 ──
// seg-obs 原本吃 --sns #FF6B35（交感神經色），跟 --error 只差 ΔE 19.5。
// 軌講的是模板的階段（Observe/Sweet/Extended）—— 結構用骨架色，靠明度分段。
{
  console.log('\n── 三段軌只准用中性階 ──');
  const page = await openV3(844);
  await page.evaluate(() => { window.toggleDisciplineMode(); });
  await pickTmpl(page, 'MANCINI_FBD');
  await page.waitForTimeout(300);
  await page.evaluate(() => window.setState('running'));
  await page.waitForTimeout(1100);
  const segs = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const neutral = ['--n-950', '--n-900', '--n-850', '--n-800', '--n-700',
      '--n-600', '--n-550', '--n-500', '--n-450', '--n-400', '--n-300', '--n-200', '--n-100']
      .map((n) => cs.getPropertyValue(n).trim().toUpperCase());
    const hex = (s) => {
      const c = (s.match(/\d+/g) || []).map(Number);
      return c.length >= 3 ? '#' + c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase() : null;
    };
    return [...document.querySelectorAll('#fdcb .fdcb-prog > span, #fdcb .fdcb-prog > div')]
      .filter((n) => /seg-/.test(n.className))
      .map((n) => ({ cls: n.className, bg: hex(getComputedStyle(n).backgroundColor), inRamp: neutral.includes(hex(getComputedStyle(n).backgroundColor)) }));
  });
  checkTruthy(`三段軌抓得到（${segs.length} 段，抓不到就是死斷言）`, segs.length === 3);
  check('🔴 三段軌的每一段都是中性階（不得是語義色）',
    segs.filter((x) => !x.inRamp).map((x) => `${x.cls}=${x.bg}`), []);
  await page.close();
}

// ═══════════════════════════════════════════════════════════════════════
// 🔴 決策跑著的時候，畫面上**不得有任何顏色因為換了模板而改變**
//
// 底座那一輪修好了紫時鐘，但同一個 bug 在 Today 英雄區還有兩個出口
// （founder 2026-09-07 主畫面 PWA 實機截圖抓到的）：
//   .tl-edge-zone（「剛剛 掃描」）與 .tl-edge-cta（「到 Scan 掃一次 ›」）
//   都吃 var(--primary) ＝ 當下哪一個模板在跑 → Mancini FBD 時 2.34:1。
//   .tl-edge-cta 更糟：**框寫死青、字跟著模板**，兩者必然不一致。
//
// 🔴 所以這條斷言的形狀不是「這幾個元素不准是紫的」，而是
// **「換模板 → 畫面顏色逐項不變」**。前者只擋得住今天這三個元素，
// 後者擋得住整個 bug 家族（那正是它已經復發三次的原因）。
//
// ⚠️ 白名單只有一個：#fdcbFill —— 進度填充**應該**吃模板色，那是刻意保留的。
// 白名單要用 id 逐一列舉，不能用 class 前綴，否則會默默放行一整族。
// ═══════════════════════════════════════════════════════════════════════
{
  console.log('\n── 環境層名單：只有名單上的表面可以隨模板變色 ──');

  /** 決策**真的跑著**、逐一走過五個分頁時，量整屏每個可見元素的四個顏色。 */
  const paintOf = async (page, tid) => {
    // 🔴 pickTmpl 已經吃掉「running 中換不了模板」與「260ms 後被打回 ready」
    //    這兩個陷阱。**在它修好之前，這條斷言其實一直在量 ready 狀態**，
    //    也就是環境層根本沒亮 —— 一條看起來很嚴格、卻從沒走進 running 的斷言。
    await pickTmpl(page, tid);
    await page.evaluate(() => window.setState('running'));
    await page.waitForTimeout(1500);   // 等環境層 1.2s 的淡入走完
    const acc = {};
    for (const tab of ['today', 'scan', 'session', 'timeline', 'lab']) {
      await page.evaluate((t) => window.goTab(t), tab);
      await page.waitForTimeout(450);
      Object.assign(acc, await page.evaluate((tab) => {
        const out = {};
        // 🔴 範圍是**整個 .phone**，只跳過沒在前景的 `.screen`。
        // 第一版寫 `.screen.active *, #fdcb *` —— 反向驗證當場證明它是死的：
        // 把 `.tab.active` 改成吃 `var(--tmpl)`（tabbar 在 .screen 與 #fdcb 之外）
        // **照樣全綠**。一條「名單以外都不准變」的斷言，範圍必須是「全部」，
        // 不是「我想得到的那幾個容器」。
        // 🔴 模板圖示的**內部**不進名單（2026-11-13）。key 帶著節點序號，而
        //    `#fdcbIcon` 裡的 svg 每個模板子節點數不同（舊圖示：Mancini 2 個、
        //    Exercise 1 個）→ **它之後的每一個節點序號都錯開一格**，於是兩邊同一個
        //    key 指到的不是同一個節點：class 不同的 `b[k] === undefined` 直接跳過，
        //    class 相同的則是**拿隔壁那一個來比**。
        //    ⚠️ 它不是完全失效 —— 實測在舊版把 `.tab.active` 改吃 `var(--tmpl)`
        //    仍然會紅（svg 的 key 同名，錯位也撞得到）。漏的是「錯位後 class 對不上」
        //    的那些：進度軌的 seg-obs／seg-sweet 冷暖兩族底色本來就不同，從沒被比到。
        //    換成 Datum Glyphs 之後兩顆剛好都是 2 個子節點，序號對齊，才第一次比到。
        //    把圖示內部排除，序號就不再取決於圖示怎麼畫。
        //    圖示本身的顏色仍然由它的容器 `.ic` 那一格在比。
        const nodes = [...document.querySelectorAll('.phone *')].filter((n) => {
          if (n.closest('#fdcbIcon') && n.id !== 'fdcbIcon') return false;
          const sc = n.closest('.screen');
          return !sc || sc.classList.contains('active');
        });
        nodes.forEach((n, i) => {
          const cs = getComputedStyle(n);
          if (cs.display === 'none' || cs.visibility === 'hidden') return;
          const r = n.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return;
          // key 要含 index —— 只用 class 會讓同 class 的多個元素互相覆蓋，
          // 而覆蓋掉的那個正好可能是壞掉的那個。
          const key = `${tab}/${i}:${n.id || n.className || n.tagName}`;
          out[key] = [cs.color, cs.backgroundColor, cs.borderColor, cs.backgroundImage].join(' | ');
        });
        return out;
      }, tab));
    }
    return acc;
  };

  const page = await openV3(844);
  await page.evaluate(() => window.toggleDisciplineMode());
  await page.waitForTimeout(300);

  // 兩族各取一個（冷 #1089EB vs 暖 #CB5FB0，ΔE 50.3）
  const a = await paintOf(page, 'MANCINI_FBD');
  const b = await paintOf(page, 'EXERCISE');

  // 🔴 **這就是「換模板不得改變畫面顏色」那條規則的替代品**（founder 2026-09-08
  // 指名拿掉它）。舊規則說「什麼都不准變」，而產品同時出貨了一個 1.94:1 的紫時鐘
  // —— 它同時擋住了設計、也沒擋住那個 bug。
  // 新規則不是放寬，是**換一個形狀**：模板色可以變，但只准變在名單上；
  // 名單以外的每一個節點仍然逐項比對。名單要用 id 逐一列舉，不能用 class 前綴。
  const ALLOW = [
    'envWash',    // 環境層：整片深空隨模板染色（這一輪的主體）
    'fdcbFill',   // 倒數填充：這一格唯一真的在講「這一次決策」的東西
  ];
  // 🔴 第二張名單，而且它講的是另一件事：**模式**，不是模板色。
  // 冷族三個模板全是結構守望（一條 30 分鐘的軸，三段同一階），暖族是倒數
  // （觀察段／甜蜜段各一階）。所以這兩段的底色在冷 vs 暖之間本來就不同 ——
  // 那是 `.fdcb-prog.watch-axis` 的設計，不是哪個模板把顏色帶了進來。
  // 這個差異一直都在，只是序號錯位讓上面那條從沒比到它（見 paintOf 的註解）。
  // ⚠️ 放行有條件：兩邊都得是中性階。有人讓它吃 `var(--tmpl)` 這條照樣紅。
  const MODE_RULER = ['seg-obs', 'seg-sweet'];
  const NEUTRAL_RAMP = ['rgb(54, 65, 79)', 'rgb(75, 88, 106)', 'rgb(117, 133, 156)']; // --n-700 / --n-600 / --n-450
  const drift = [];
  for (const k of Object.keys(a)) {
    if (b[k] === undefined || a[k] === b[k]) continue;
    if (ALLOW.some((id) => k.endsWith(`:${id}`))) continue;
    if (MODE_RULER.some((c) => k.endsWith(`:${c}`))) {
      // 兩邊都必須是中性階，否則照樣算漂移 —— 這個例外放行的是「模式」，不是「顏色」。
      const bgOf = (v) => v.split(' | ')[1];
      if (NEUTRAL_RAMP.includes(bgOf(a[k])) && NEUTRAL_RAMP.includes(bgOf(b[k]))) continue;
    }
    drift.push(`${k.replace(/\/\d+:/, '/')}  冷「${a[k]}」 vs 暖「${b[k]}」`);
  }
  if (drift.length) { console.log('   名單外卻跟著模板變色的：'); for (const d of drift.slice(0, 10)) console.log(`     ${d}`); }
  check('🔴 環境層名單以外，五個分頁 + 底座的顏色逐項不變', drift, []);
  checkTruthy(`量得到東西（${Object.keys(a).length} 個節點，0 個就是死斷言）`, Object.keys(a).length > 30);

  // 🔴 名單上的每一個都要**真的**在變 —— 一個沒在變的白名單成員，
  // 代表那個功能壞了而斷言還在幫它掩護（空頭支票）。
  const kaW = Object.keys(a).find((k) => k.endsWith(':envWash'));
  const kbW = Object.keys(b).find((k) => k.endsWith(':envWash'));
  checkTruthy('名單成員 envWash 確實隨模板變色（白名單不得是空頭支票）',
    !!kaW && !!kbW && a[kaW] !== b[kbW]);

  // ⚠️ `#fdcbFill` 要另外量，而理由本身是一個事實：
  // **倒數填充只有倒數模板才有寬度**，守望模式（＝全部三個冷族模板）實測 0px，
  // 寬度 0 的節點會被上面那個掃描濾掉。所以這一條要拿**兩個暖族倒數模板**來比。
  await pickTmpl(page, 'WORK_FOCUS');
  await page.evaluate(() => window.setState('running'));
  await page.waitForTimeout(1200);
  const fillA = await page.evaluate(() => getComputedStyle(document.getElementById('fdcbFill')).backgroundColor);
  await pickTmpl(page, 'EXERCISE');
  await page.evaluate(() => window.setState('running'));
  await page.waitForTimeout(1200);
  const fillB = await page.evaluate(() => getComputedStyle(document.getElementById('fdcbFill')).backgroundColor);
  checkTruthy(`名單成員 fdcbFill 確實隨模板變色（${fillA} vs ${fillB}）`, fillA !== fillB);
  await page.close();
}

// ═══════════════════════════════════════════════════════════════════════
// 模板身分色：六個都要讀得到
// ═══════════════════════════════════════════════════════════════════════
// 🔴 舊的六個身分色沒有一個是乾淨的：三個是同一個 #00B4D8（＝ cyan ACTIVE
// ＝ Clear 帶位）、Mancini 紫對底座 **1.94:1**、Health Stress 就是 --good 綠、
// Exercise 離 error 紅 ΔE 19.5。
// 「模板色可以染環境」這件事成立的前提，是**每一個模板色都讀得到**。
// 這條就是那個前提本身。
{
  console.log('\n── 六個模板身分色都要 ≥ AA ──');
  const page = await openV3(844);
  const colors = await page.evaluate(() => {
    const out = {};
    // TEMPLATES 是 script-scope 的 const，evaluate 裡直接讀得到（同 sess 的做法）。
    for (const k of Object.keys(TEMPLATES)) out[k] = TEMPLATES[k].color;
    return out;
  });
  const DOCK = '#181E26';   // --n-900，底座底色
  const GROUND = '#020617'; // --bg-space
  const OWNERS = {
    'cyan ACTIVE': '#00B4D8', 'gold SECURED': '#FFD46E', 'amber 可動': '#FFA028',
    'neutral 帶位': '#64748B', 'strain 帶位': '#C2703D', 'success 綠': '#34C759',
    'error 紅': '#FF3B30',
  };
  // ⚠️ TEMPLATES 會含 openV3 種進去的自訂模板，所以不是剛好六個。
  // 但**自訂模板抽的也是同一組 TE_COLORS**，所以下面兩條對它們一樣要成立 ——
  // 這正是「使用者不得親手製造撞色」那件事的守門。
  const BUILTIN = ['CANSLIM_GS', 'CANSLIM_HIGH_RS', 'MANCINI_FBD', 'WORK_FOCUS', 'HEALTH_STRESS', 'EXERCISE'];
  check('六個內建模板都在（少一個下面就漏驗一個）',
    BUILTIN.filter((k) => !colors[k]), []);
  const dim = [], collide = [], seen = new Map();
  for (const [k, hex] of Object.entries(colors)) {
    const cd = contrast(hex, DOCK), cg = contrast(hex, GROUND);
    if (cd < 4.5 || cg < 4.5) dim.push(`${k} ${hex} 底座 ${cd.toFixed(2)} / 地面 ${cg.toFixed(2)}`);
    for (const [n, o] of Object.entries(OWNERS)) {
      if (deltaE(hex, o) < 20) collide.push(`${k} ${hex} 撞 ${n}（ΔE ${deltaE(hex, o).toFixed(1)}）`);
    }
    // ⚠️ 「不得兩個同色」**只對六個內建模板成立**。
    // `TE_COLORS` 是一組六色的調色盤，使用者建的自訂模板本來就會抽到跟內建
    // 一樣的顏色 —— 那是設計，不是撞色（分辨靠名字，顏色只講「哪一類」）。
    // 第一版沒分這件事，於是斷言紅在一個完全正確的行為上。
    if (BUILTIN.includes(k)) {
      if (seen.has(hex)) collide.push(`${k} 與 ${seen.get(hex)} 是同一個顏色 ${hex}`);
      seen.set(hex, k);
    }
  }
  if (dim.length) for (const d of dim) console.log(`     ${d}`);
  if (collide.length) for (const d of collide) console.log(`     ${d}`);
  check('🔴 六個模板色對底座與地面都 ≥ 4.5:1', dim, []);
  check('🔴 沒有模板色撞到語義主人；六個內建也沒有兩個同色', collide, []);
  await page.close();
}

// ═══════════════════════════════════════════════════════════════════════
// 環境層：**量畫素**，不是量 CSS 宣告
// ═══════════════════════════════════════════════════════════════════════
// 🔴 環境層是三層 color-mix 漸層疊在 .phone 的星雲上，再疊 #cosmos 星點。
// 「它到底多亮」不是任何一條 CSS 宣告回答得了的問題 —— getComputedStyle 讀到的是
// **宣告**（`color-mix(... 30% ...)`），不是**結果**。
// 這個 repo 已經為「斷言看的東西跟使用者看的東西不是同一個」付過很多次學費，
// 所以這條直接解 PNG 去看畫素（scripts/lib/png.mjs）。
//
// 守兩件事：
//   ① 地面被染色之後，**不得靠近任何一個帶位色** —— 否則整片背景就在
//      宣稱「你是 Neutral」。這跟「顏色也會宣稱事實」是同一條紅線。
//   ② 壓在地面上的每一段文字仍然 ≥ 4.5:1。量法是**把文字藏起來再拍**，
//      拿到它底下真正的背景，而不是拿 CSS 推出來的合成值。
{
  console.log('\n── 環境層：染色強度不得越線 ──');
  // 🔴 這條守的是**我授權自己染多深**，而它是一個要講清楚的涵蓋邊界。
  //
  // 我原本寫的是「解 PNG 去看畫素」——理由是對的（環境層是三層 color-mix 疊在
  // 星雲上，`getComputedStyle` 回的是宣告不是結果）。但實作連續三版都失敗，
  // 而失敗的原因每一次都一樣：**要量「地面」就得先把前景藏乾淨，
  // 而「前景」這個名單是我手寫的，每一版都漏**
  //（先漏 sheet/toast，再漏 tabbar；把 dump 存下來看才發現 tabbar 還亮著）。
  // 那正是同一輪稍早被反向驗證判死的那條斷言的同一個毛病。
  //
  // 所以改成量**我控制得到的那一層本身**：`#envWash` 宣告的每一個 rgba 停點，
  // 合成到 `--bg-space` 上。這條答得了「我把地面染多深」，
  // **答不了**「加上星空與其他圖層之後畫面實際長怎樣」——後者留給 founder 實走。
  // 誠實地守一件事，比宣稱守住一件其實沒守到的事有用。
  const page = await openV3(844);
  await page.evaluate(() => window.toggleDisciplineMode());
  await page.waitForTimeout(300);
  const GROUND = '#020617';
  const over = (fg, bg, a) => {
    const F = toRgb(fg), B = toRgb(bg);
    return '#' + [0, 1, 2].map((i) => Math.round(F[i] * a + B[i] * (1 - a)).toString(16).padStart(2, '0')).join('');
  };
  const dim = [];
  let stops = 0;
  for (const tid of ['MANCINI_FBD', 'EXERCISE']) {
    await pickTmpl(page, tid);
    await page.evaluate(() => window.setState('running'));
    await page.waitForTimeout(1400);
    const bgi = await page.evaluate(() => getComputedStyle(document.getElementById('envWash')).backgroundImage);
    // 只取 rgba(...) / color(srgb ... / α) 的顏色停點 —— **不要**把字串裡的數字
    // 全當顏色抓（`ellipse 125% 55% at 50% 100%` 那些百分比會被算進去，
    // 這個洞這個月出現過三次）。
    const groups = bgi.match(/(rgba?\([^)]*\)|color\(srgb[^)]*\))/g) || [];
    for (const g of groups) {
      const nums = (g.match(/[\d.]+/g) || []).map(Number);
      if (nums.length < 4) continue;              // 不透明或解析不出 alpha 的跳過
      const isSrgb = g.startsWith('color(');
      const rgb = isSrgb
        ? `#${nums.slice(0, 3).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`
        : `rgb(${nums.slice(0, 3).join(',')})`;
      const a = nums[3];
      if (a <= 0.001) continue;
      stops++;
      const composite = over(rgb, GROUND, a);
      // `--n-400` 是躺在地面上的次要文字色；它壓在最深的那一層 wash 上仍要過 AA。
      // 🔴 **這是唯一會綁住手的那一條**，實測：α0.27 → 4.91:1（過），
      // α0.40 → 3.86:1（紅）。所以「染多深」這件事真正的上限是可讀性，不是色相。
      //
      // ⚠️ 我原本還寫了第二條「複合色離帶位色 ΔE ≥ 25」，**已經拿掉**：
      // 它在任何 α 下都是 30 以上，永遠不會紅 —— 而它想守的事**上游已經守住了**：
      // wash 就是模板色的低透明度版本，而「模板色離每個語義主人 ≥ ΔE 20」
      // 那條斷言已經涵蓋帶位色。一條永遠不紅的斷言不是保險，是裝飾。
      const c = contrast('#8897AD', composite);
      if (c < 4.5) dim.push(`${tid} 停點 α${a} → ${composite}，--n-400 只有 ${c.toFixed(2)}:1`);
    }
  }
  checkTruthy(`解析得到顏色停點（${stops} 個，0 個就是死斷言）`, stops >= 4);
  if (dim.length) for (const d of dim.slice(0, 6)) console.log(`     ${d}`);
  check('🔴 --n-400 壓在最深的一層 wash 上仍要 ≥ 4.5:1', dim, []);
  await page.close();
}

// ── 這一輪修好的三顆，逐模板量對比 ──
// ⚠️ 背景要往上走到第一個不透明的祖先再算（子元素多半 transparent，
//    拿元素自己的 background-color 去算會得到 rgba(0,0,0,0)，那是死斷言）。
{
  console.log('\n── 環心新鮮度 / Scan CTA / 信心膠囊：六個模板都要讀得到 ──');
  const page = await openV3(844);
  await page.evaluate(() => window.toggleDisciplineMode());
  await page.waitForTimeout(300);
  const TEMPLATES = ['CANSLIM_GS', 'CANSLIM_HIGH_RS', 'MANCINI_FBD', 'WORK_FOCUS', 'HEALTH_STRESS', 'EXERCISE'];
  const bad = [];
  for (const tid of TEMPLATES) {
    await pickTmpl(page, tid);
    await page.evaluate(() => window.setState('running'));
    await page.waitForTimeout(700);
    // 新鮮讀數 → 信心膠囊；過期讀數 → CTA。兩顆互斥，所以兩種都要走一次。
    for (const stale of [false, true]) {
      await page.evaluate((st) => {
        const raw = JSON.parse(localStorage.getItem('tenki.readiness.reading.v1'));
        raw.ts = Date.now() - (st ? 20 * 60e3 : 60e3);
        localStorage.setItem('tenki.readiness.reading.v1', JSON.stringify(raw));
        window.renderHeroReading();
      }, stale);
      await page.waitForTimeout(250);
      const rows = await page.evaluate(() => {
        const lin = (c) => ((c /= 255), c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        const relL = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        const parse = (s) => (s.match(/[\d.]+/g) || []).map(Number);
        const bgOf = (el) => {
          for (let n = el; n; n = n.parentElement) {
            const c = parse(getComputedStyle(n).backgroundColor);
            if (c.length >= 3 && (c[3] === undefined || c[3] > 0.5)) return c.slice(0, 3);
          }
          return [2, 6, 23];
        };
        const out = [];
        for (const id of ['edgeTraceZone', 'edgeScanCta', 'edgeConfidence']) {
          const el = document.getElementById(id);
          if (!el || el.hidden) continue;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const fg = parse(cs.color).slice(0, 3), al = parse(cs.color)[3], bg = bgOf(el);
          const mix = al !== undefined && al < 1 ? fg.map((v, i) => v * al + bg[i] * (1 - al)) : fg;
          const L1 = relL(mix), L2 = relL(bg);
          out.push({ id, ratio: Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100 });
        }
        return out;
      });
      // ⚠️ 抓不到任何一顆＝死斷言，要當場說出來而不是靜靜通過。
      checkTruthy(`${tid}/${stale ? '過期' : '新鮮'}：至少量到一顆膠囊`, rows.length > 0);
      for (const r of rows) if (r.ratio < 4.5) bad.push(`${tid}/${stale ? 'stale' : 'fresh'}/${r.id}@${r.ratio}`);
    }
    await page.evaluate(() => window.setState('idle'));
    await page.waitForTimeout(200);
  }
  check('🔴 三顆都 ≥ 4.5:1（六個模板 × 新鮮/過期）', bad, []);
  await page.close();
}

// ═══════════════════════════════════════════════════════════════════════
// 🔴 gold ＝ SECURED，所以**沒有在講「已鎖定」的東西不准長得像 gold**
//
// CLAUDE.md：「顏色也會宣稱事實：gold = SECURED、cyan = ACTIVE…
// 沒有讀數就不准上 gold」。而 2026-09-07 實機截圖抓到的正是這條的違例：
// 信心膠囊 #E8B45A 與 --gold-secured #FFD46E 只差 **ΔE 12.2**（肉眼幾乎同一色），
// 內容卻是「你的讀數精度**還不夠**，去提升」—— 跟「已鎖定 ✓」正好相反。
//
// 🔴 為什麼要獨立這一條：上面兩條都抓不到它。
//   對比守門：#E8B45A 有 10.67:1，**過**。
//   換模板守門：它不吃 --primary，**過**。
// 一個顏色可以完全可讀、完全穩定，而且**在說謊**。
// 那是「顏色宣稱事實」這條紅線唯一的機器版本。
//
// 允許名單要**逐一列舉並寫明它憑什麼是 SECURED**，不得用前綴放行一整族。
// ═══════════════════════════════════════════════════════════════════════
{
  console.log('\n── 只有真的在講 SECURED 的東西才准長得像 gold ──');
  const page = await openV3(844);
  const hits = await page.evaluate(() => {
    // CIELAB ΔE76，跟 tokens 那支守門同一套數學。
    const lin = (c) => ((c /= 255), c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const lab = (rgb) => {
      const [r, g, b] = rgb.map(lin);
      const X = r * 0.4124564 + g * 0.3575761 + b * 0.1804375;
      const Y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750;
      const Z = r * 0.0193339 + g * 0.1191920 + b * 0.9503041;
      const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29);
      const [fx, fy, fz] = [f(X / 0.95047), f(Y), f(Z / 1.08883)];
      return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
    };
    const de = (p, q) => Math.hypot(...lab(p).map((v, i) => v - lab(q)[i]));
    const parse = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const goldStr = getComputedStyle(document.documentElement).getPropertyValue('--gold-secured').trim();
    const gm = goldStr.replace('#', '').match(/../g).map((h) => parseInt(h, 16));
    // 這些是**真的**在講 SECURED 的，逐一列舉：
    const ALLOW = (el) => el.classList.contains('calibrated');   // 精度校準完成 ＝ 已鎖定
    const out = [];
    for (const el of document.querySelectorAll('#today-screen *, #fdcb *')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (ALLOW(el)) continue;
      for (const prop of ['color', 'backgroundColor', 'borderTopColor']) {
        const c = parse(cs[prop]);
        if (c.length < 3) continue;
        if (c[3] !== undefined && c[3] < 0.5) continue;   // 幾乎透明的不算宣稱
        const d = de(c.slice(0, 3), gm);
        if (d < 20) out.push(`${el.id || el.className || el.tagName}.${prop} ΔE${d.toFixed(1)}`);
      }
    }
    return out;
  });
  if (hits.length) { console.log('   長得像 gold 但沒在講 SECURED 的：'); for (const h of hits.slice(0, 8)) console.log(`     ${h}`); }
  check('🔴 沒有在講 SECURED 的元素，不得與 --gold-secured ΔE < 20', hits, []);

  // 允許名單不得是空頭支票：.calibrated 真的要是 gold，否則這個例外沒有意義。
  // 🔴 `.tl-edge-conf` 有 `transition:all 0.6s` —— 加完 class **立刻**讀
  // getComputedStyle 拿到的是**過渡中的當下值**，不是目標值。
  // 第一版就是這樣：明明已經改成 gold，卻讀回 rgb(177,188,206)（＝過渡起點
  // --n-300），看起來像「我的 CSS 沒生效」。等它跑完再讀。
  await page.evaluate(() => {
    const el = document.getElementById('edgeConfidence');
    el.hidden = false; el.classList.add('calibrated');
  });
  await page.waitForTimeout(800);
  const calib = await page.evaluate(() => {
    const el = document.getElementById('edgeConfidence');
    const c = getComputedStyle(el).color;
    el.classList.remove('calibrated');
    return c;
  });
  checkTruthy(`允許名單是真的：.calibrated 確實是 gold（${calib}）`, /255,\s*212,\s*110/.test(calib));
  await page.close();
}

// ═══════════════════════════════════════════════════════════════════════
// 🔴 琥珀只准標「這裡可以動手」——**每一個穿琥珀的節點都必須是可點的**
//
// founder 2026-09-05 拍板 amber #FFA028 當「可動層」，2026-09-07 鋪上。
// 這條擋的不是今天的樣子，是**它慢慢變成一個裝飾色**那個未來 ——
// 這個 repo 已經為「顏色沒有主人」付過很多次學費（--warning / --sns / 五種 cyan）。
//
// 判準：可點 ＝ button / [role=button] / a / onclick / cursor:pointer。
// ⚠️ 祖先可點也算（例：`.tl-edge-cta` 裡的文字節點），所以要往上找。
// ⚠️ 只掃**看得見**的節點：display:none 的東西沒有在宣稱任何事。
// ═══════════════════════════════════════════════════════════════════════
{
  console.log('\n── 琥珀只出現在可以動手的東西上 ──');
  const page = await openV3(844);
  await page.evaluate(() => window.setState('running'));
  await page.waitForTimeout(900);
  // 🔴 掃過**每一個分頁**，不是只有 Today。⚠️ `.screen` 是用 opacity:0 藏的，
  // 不是 display:none —— 只問 display 會讓五個分頁的元素每次都被算進來
  // （我第一版的清單就是這樣，五個分頁數字一模一樣）。所以下面用 `.active` 判斷。
  const SURFACES = ['today', 'scan', 'session', 'timeline', 'lab'];
  const bad = { out: [], ringDots: [] };
  for (const tab of SURFACES) {
    await page.evaluate((t) => window.goTab(t), tab);
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
    const amber = getComputedStyle(document.documentElement).getPropertyValue('--amber-400').trim();
    const m = amber.replace('#', '').match(/../g).map((h) => parseInt(h, 16));
    const near = (s) => {
      const c = (s.match(/[\d.]+/g) || []).map(Number);
      if (c.length < 3) return false;
      // ⚠️ 切點從 0.25 降到 0.15：Lab 磁磚的邊是 alpha 0.22，看得見卻被舊切點濾掉
      //    —— 一個「看得見但守門看不到」的區間，正是這一系列踩過最多次的形狀。
      if (c[3] !== undefined && c[3] < 0.15) return false;   // 幾乎透明的不算宣稱
      return Math.hypot(c[0] - m[0], c[1] - m[1], c[2] - m[2]) < 40;
    };
    const clickable = (el) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (n.tagName === 'BUTTON' || n.tagName === 'A') return true;
        if (n.getAttribute && (n.getAttribute('role') === 'button' || n.hasAttribute('onclick'))) return true;
        if (getComputedStyle(n).cursor === 'pointer') return true;
      }
      return false;
    };
    const out = [], ringDots = [];
    for (const el of document.querySelectorAll('#today-screen *, #fdcb *')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const hit = ['color', 'backgroundColor', 'borderTopColor'].filter((k) => near(cs[k]));
      if (!hit.length || clickable(el)) continue;
      // 🔴 **一個逐項列舉、而且會自己長不大的例外**：英雄環上有兩顆純裝飾的點
      // （.ring-dot，pointer-events:none、沒有任何語義），其中 outer 寫死 #F5A623
      // ＝ --warning，而 --warning 與可動層琥珀正常視覺 ΔE 7.5、綠色盲 0.6。
      // 環是世界 A 的鎖定資產，這一輪不動它 —— 但也**不默默放行**：
      // 它被單獨數出來，下面那條斷言鎖死「例外就是這兩顆」，多一顆就紅。
      if (el.closest('.tl-edge')) { ringDots.push(el.className); continue; }
      out.push(`${el.id || el.className || el.tagName}(${hit.join(',')})`);
    }
      return { out, ringDots };
    });
    bad.out.push(...r.out.map((x) => `${tab}/${x}`));
    bad.ringDots.push(...r.ringDots);
  }
  // 環上那顆裝飾點每個分頁都會被數到一次（環住在 Today，但 #today-screen
  // 在其他分頁只是 opacity:0…不，它有 .active 判斷，所以只會出現一次）。去重。
  bad.ringDots = [...new Set(bad.ringDots)];
  if (bad.out.length) { console.log('   穿琥珀但點不下去的：'); for (const x of bad.out.slice(0, 8)) console.log(`     ${x}`); }
  check('🔴 每一個穿琥珀的可見節點都是可點的（環上的裝飾點除外，見下）', bad.out, []);
  // 例外清單自己也要被鎖住 —— 不然它會慢慢變成一張放行整族的空頭支票。
  check('🔴 環上穿暖色的裝飾點就是已知的那一顆，沒有長出第二顆',
    bad.ringDots.sort(), ['ring-dot outer revealed']);

  // 🔴 反面也要驗：琥珀**真的有出現**。否則這條在「一個琥珀都沒有」時也全綠 ——
  // 那正是它要守的東西不見了的情況（死斷言）。
  // 🔴 種一筆紀錄，否則 Session / Timeline 在 harness 裡是空清單 ——
  // 「這一面鋪了沒」在一個空清單上問不出答案。
  await page.evaluate(() => {
    const k = window.TENKI_OUTCOME.STORE_KEY;
    localStorage.setItem(k, JSON.stringify([{
      symbol: 'ES1!', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
      contextTag: null, reachedReadiness: null, durationSec: 392, marks: 2,
      ts: Date.now() - 3600e3, source: 'alert', originAlertId: 'a-guard',
    }]));
  });
  const countOn = (tab) => page.evaluate((t) => window.goTab(t), tab)
    .then(() => page.waitForTimeout(600))
    .then(() => page.evaluate(() => {
      const amber = getComputedStyle(document.documentElement).getPropertyValue('--amber-400').trim();
      const m = amber.replace('#', '').match(/../g).map((h) => parseInt(h, 16));
      let n = 0, clicks = 0;
      // 🔴 **不含 #fdcb**：底座浮在每一個分頁上，把它算進來這條就永遠 ≥3，
      //    等於在測「底座存在嗎」而不是「這一面鋪了沒」。
      //    2026-09-08 的反向驗證證實了這件事：把 Lab 磁磚的琥珀整個拿掉，
      //    lab 從 10 掉到 3，而斷言（n > 0）**照樣綠**。
      // 🔴 `backgroundImage` 一定要一起讀 —— 漸層住在那裡。
      //    少了它，`.scan-button`（全 app 最大的一顆琥珀）會被數成 0，
      //    而這已經是同一個漏洞在這一輪的**第三次**（發光計數、動作盤點、這裡）。
      const cols = (str) => (str.match(/rgba?\([^)]*\)/g) || []).map((t) => (t.match(/[\d.]+/g) || []).map(Number));
      for (const el of document.querySelectorAll('.screen.active *')) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        if (cs.cursor === 'pointer' || el.tagName === 'BUTTON' || el.tagName === 'A' || el.hasAttribute('onclick')) clicks++;
        const all = [...cols(cs.color), ...cols(cs.backgroundColor), ...cols(cs.borderTopColor), ...cols(cs.backgroundImage)];
        if (all.some((c) => c.length >= 3 && !(c[3] !== undefined && c[3] < 0.15)
          && Math.hypot(c[0] - m[0], c[1] - m[1], c[2] - m[2]) < 40)) n++;
      }
      return { n, clicks };
    }));
  // 🔴 反面斷言必須跟上面那條掃**同一個範圍**，否則它是在替一件它沒量過的事背書。
  // 第一版只掃 #today-screen，卻寫在一條掃五個分頁的斷言旁邊 —— 那正是
  //「量測方式看不到什麼」那條 PLAYBOOK 的又一個實例，這次的受害者是我自己的反面斷言。
  // 🔴 判準不是「每一面都要有琥珀」，而是**「有動作的面才要有」** ——
  // Timeline 實測 **0 個可點元素**（純閱讀面），要求它上琥珀是我把規則套錯。
  // 寫成雙向的等價式，這條就會自己修正：哪天 Timeline 長出一顆按鈕而沒鋪，它會紅。
  for (const tab of SURFACES) {
    const { n, clicks } = await countOn(tab);
    check(`${tab}：有動作就有可動層（可點 ${clicks} / 穿琥珀 ${n}）`, clicks > 0 === n > 0, true);
  }
  await page.close();
}

// ── 琥珀填色塊上的字，一律要 ≥ 4.5:1 ──
// 🔴 這條是為了擋**我自己剛剛犯的那個錯**：把 TAP TO SCAN 換成琥珀球時，
// 標籤留著白字 —— 實測 **2.0:1**，而我自己在 tokens.css 寫著「填色塊上的字用
// 深空色，不是白色」。截圖上看起來還「讀得到」是因為有 text-shadow 在描邊，
// 那不是對比。⚠️ 白字 + 描邊會讓肉眼過關而數字不過關 —— 所以這條要用量的。
{
  console.log('\n── 琥珀填色塊上的字 ──');
  const page = await openV3(844);
  await page.evaluate(() => window.goTab('scan'));
  await page.waitForTimeout(700);
  const rows = await page.evaluate(() => {
    const lin = (c) => ((c /= 255), c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const relL = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const P = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const cs0 = getComputedStyle(document.documentElement);
    const amber = cs0.getPropertyValue('--amber-400').trim().replace('#', '').match(/../g).map((h) => parseInt(h, 16));
    const out = [];
    // 目前的琥珀填色塊：掃描球的標籤。（外框式的不算 —— 它們的字壓在地面上。）
    for (const sel of ['.scan-button .txt']) {
      const el = document.querySelector(sel);
      if (!el) { out.push({ sel, ratio: 0, note: '找不到（死斷言）' }); continue; }
      const fg = P(getComputedStyle(el).color).slice(0, 3);
      const L1 = relL(fg), L2 = relL(amber);
      out.push({ sel, ratio: Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100 });
    }
    return out;
  });
  for (const r of rows) console.log(`   ${r.sel}  ${r.ratio}:1 ${r.note || ''}`);
  check('🔴 琥珀填色塊上的字 ≥ 4.5:1（白字只有 2.0，這條擋的是我自己犯過的錯）',
    rows.filter((r) => r.ratio < 4.5).map((r) => `${r.sel}@${r.ratio}`), []);
  await page.close();
}

// ═══════════════════════════════════════════════════════════════════════
// 🔴 樣式表裡不得存在「跟可動層琥珀很像但不是它」的顏色
//
// 為什麼要有這一條，而不是靠上面那條 runtime 掃描：
// **runtime 掃描只看得到「此刻畫面上真的存在」的元素。** 條件狀態看不到 ——
// 其他 outcome tag 的徽章、其他帶位、錯誤狀態、`::before/::after`。
// 2026-09-08 實測證明了這個邊界：把 `--warning #F5A623` 放回 `.result.no_trade`
// 之後，runtime 掃描**照樣全綠** —— 因為 `no_trade` 這個 class
// **從來沒有被套用過**（decision-outcome.js 只吐 win / loss / breakeven）。
//
// 所以改成掃**樣式表本身**：每一條 CSS 規則裡宣告的每一個顏色，
// 不管它此刻有沒有匹配到任何元素。判準是數值的（ΔE），不是字面的 ——
// 換個寫法（#F5A623 → rgb(245,166,35)）照樣抓得到。
//
// 門檻 ΔE < 12：`--warning` 離琥珀 7.5（綠色盲下 0.6，等於同一個顏色），
// 而 `--amber-500` 離 base 是 8.5 —— 所以自家的階要逐一列舉放行。
// ═══════════════════════════════════════════════════════════════════════
{
  console.log('\n── 樣式表裡不得有琥珀的近似色（連沒被套用的規則也算）──');
  const page = await openV3(844);
  const hits = await page.evaluate(() => {
    const lin = (c) => ((c /= 255), c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const lab = (rgb) => {
      const [r, g, b] = rgb.map(lin);
      const X = r * 0.4124564 + g * 0.3575761 + b * 0.1804375;
      const Y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750;
      const Z = r * 0.0193339 + g * 0.1191920 + b * 0.9503041;
      const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29);
      const [fx, fy, fz] = [f(X / 0.95047), f(Y), f(Z / 1.08883)];
      return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
    };
    const de = (p, q) => Math.hypot(...lab(p).map((v, i) => v - lab(q)[i]));
    const cs0 = getComputedStyle(document.documentElement);
    const hx = (n) => cs0.getPropertyValue(n).trim().replace('#', '').match(/../g).map((h) => parseInt(h, 16));
    const amber = hx('--amber-400');
    // 自家的階：逐一列舉放行，不用前綴。
    const OK = ['--amber-400', '--amber-500', '--amber-600', '--amber-800', '--amber-950']
      .map((n) => hx(n).join(','));
    const out = [];
    for (const sheet of document.styleSheets) {
      let rules; try { rules = sheet.cssRules; } catch (e) { continue; }
      const walk = (list) => {
        for (const r of list) {
          // 🔴 `if (r.cssRules)` 是錯的：支援 CSS nesting 的瀏覽器上，**一般的
          // CSSStyleRule 也有 `cssRules`**（一個空的 CSSRuleList，而空 list 是
          // truthy）—— 於是每一條普通規則都被當成容器遞迴進去、自己的宣告一行都
          // 沒被看到。實測 903 條頂層規則只走到 93 個葉節點，而那 93 個是
          // keyframe/font-face 這類真的沒有 cssRules 的。
          // 這條掃描因此**從寫下的那天起就幾乎沒在掃東西**，而它的活性檢查
          // （另外數 `sheet.cssRules.length`）照樣綠 —— 活性檢查量的不是同一個東西。
          if (r.cssRules && r.cssRules.length) walk(r.cssRules);
          if (!r.style) continue;
          const txt = r.cssText;
          for (const m of txt.matchAll(/#([0-9a-fA-F]{6})\b|rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) {
            const c = m[1]
              ? m[1].match(/../g).map((h) => parseInt(h, 16))
              : [+m[2], +m[3], +m[4]];
            if (OK.includes(c.join(','))) continue;
            const d = de(c, amber);
            if (d < 12) out.push(`${r.selectorText || '?'} → ${m[0]} ΔE${d.toFixed(1)}`);
          }
        }
      };
      walk(rules);
    }
    return [...new Set(out)];
  });
  // 🔴 具名例外 —— 修好 walk 之後這條第一次真的掃到東西，而它掃出來的三個
  // **都不是違規**，是這條規則的範圍寫得比它想守的事大：
  //   · `:root` ＝ `tokens.css` 的 `--warning:#F5A623` **宣告**。它在 v6 上
  //     消費者為 0（僅 `styles.css` 那個沒有路由的頁面用了 2 處）——
  //     一個沒人用的宣告不會在畫面上跟誰撞。⚠️ 它是下一輪的退場候選。
  //   · `.ring-outer-wrap` / `.ring-dot.outer` ＝ **Hero 巨環的 conic 漸層**。
  //     琥珀那條規則守的是「可以動手」這個語義不被別人借用，而那是**儀器世界**
  //     的事；巨環是世界 A 的大面積漸層，掃過金色不等於在說「這裡可以按」。
  //     這跟星塵那條「守的是整顆球的主色，不是每一顆粒子」是同一個判準 ——
  //     把大面積漸層的每一個停點都擋在語義色外面，可用色域會只剩一小段弧。
  // ⚠️ 名單要**雙向**：名單外的要紅，名單裡的也要真的還在（不然是空頭支票）。
  const AMBER_EXEMPT = [':root', '.ring-outer-wrap', '.ring-dot.outer'];
  const amberStray = hits.filter((h) => !AMBER_EXEMPT.some((x) => h.startsWith(x + ' ')));
  if (amberStray.length) { console.log('   跟琥珀撞的：'); for (const h of amberStray.slice(0, 8)) console.log(`     ${h}`); }
  check('🔴 樣式表裡沒有與 --amber-400 ΔE < 12 的其他顏色（具名例外除外）', amberStray, []);
  checkTruthy(`具名例外都還在（${hits.length} 條命中，0 條＝這條是死斷言）`, hits.length >= 3);
  // 掃得到東西嗎 —— cssRules 讀不到（跨來源）時上面會靜靜回 []，那是死斷言。
  const ruleCount = await page.evaluate(() => {
    let n = 0;
    for (const sh of document.styleSheets) { try { n += sh.cssRules.length; } catch (e) { /* 跨來源 */ } }
    return n;
  });
  checkTruthy(`讀得到樣式表（${ruleCount} 條規則，0 條＝這條是死斷言）`, ruleCount > 200);
  await page.close();
}

// ═════════════════════════════════════════════════
// 浮在底座上方的覆蓋列：底下的東西不得透出來
//
// founder 2026-09-10 實走截圖：判定列的兩顆按鈕之間，
// 「以上四張為示意畫面 · …」那一行從縫隙透出來 —— 看起來就是字壓在字上。
//
// 🔴 根因不是座標挑錯，是**抄了一半**：`.watch-judge` 的註解寫著
// 「位置與收合方式抄 .tp-picker」，但 .tp-picker 之所以能站在那個座標上，
// 靠的是它有一塊不透明底板；判定列抄了座標、沒抄底板。
//
// 而那個座標**本來就會撞**。實測 390 寬 × 15 個可視高度（640…932），
// 兩條覆蓋列與「示意說明／輪播圓點／vitals 卡」的垂直交集：
//   640 / 660 / 680 / 700 / 720 / 740 / 760 / 780 / 800 / 896 / 932 → 撞（2~42px）
//   820 / 844 / 852 / 874                                          → 不撞
// 也就是說「不撞」只發生在 820~874 這一小段 —— 那是設計高度 844 的**巧合**，
// 不是保證。而 Safari／in-app 瀏覽器的可視高度會落在 700~780
// （iPhone 的 852/932 是**裝置**高度，扣掉網址列與工具列才是視窗高度）——
// 那正好是撞得最兇的一段，也是為什麼 founder 看得到、我先前只掃裝置高度看不到。
//
// 🔴 這條**不能**用 elementFromPoint 寫。一個沒有背景的 div 仍然會吃到
// hit test（pointer-events 不看背景透不透明）—— 改壞了它照樣綠，是死斷言。
// 要問的是那個真正讓覆蓋成立的性質：**背景不透明**。
// ═════════════════════════════════════════════════
for (const h of [700, 740, 844, 932]) {
  console.log(`\n── 覆蓋列不得透出底下的內容（390x${h}）──`);
  const page = await openV3(h);
  await page.evaluate(() => {
    window.toggleDisciplineMode();
    window.selectTmpl([...document.querySelectorAll('.tmpl-item')].find((x) => x.dataset.id === 'MANCINI_FBD'));
  });
  await page.waitForTimeout(450);
  await page.evaluate(() => window.setState('running'));
  await page.waitForTimeout(900);
  // 兩條列同時打開：這條斷言問的是「有沒有底板」，不是「哪一條先出現」。
  await page.evaluate(() => {
    window.logEvent();
    document.getElementById('watchJudge').classList.add('open');
  });
  await page.waitForTimeout(500);

  const layers = await page.evaluate(() => {
    const flow = ['.vitals-demo-note', '.snap-dots', '.vcard', '.snap-track']
      .map((s) => document.querySelector(s)).filter(Boolean)
      .map((e) => ({ name: (e.className || '').toString().split(' ')[0], r: e.getBoundingClientRect() }));
    const overlaps = (a, c) => Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 0
      && Math.min(a.right, c.right) - Math.max(a.left, c.left) > 0;
    const alphaOf = (bg) => {
      if (!bg || bg === 'transparent') return 0;
      const m = bg.match(/rgba?\(([^)]+)\)/);
      if (!m) return 0;
      const parts = m[1].split(',').map((x) => parseFloat(x));
      return parts.length > 3 ? parts[3] : 1;
    };
    const out = [];
    // 🔴 掃的是「所有壓在內容上的高層」，不是一份寫死的名單 ——
    // 下一條覆蓋列加進來時，這條要自動守到它。
    for (const e of document.querySelectorAll('.phone *')) {
      const cs = getComputedStyle(e);
      if (cs.position !== 'absolute' && cs.position !== 'fixed') continue;
      if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
      const z = parseInt(cs.zIndex, 10);
      if (!(z >= 45)) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      const hit = flow.filter((f) => overlaps(r, f.r)).map((f) => f.name);
      if (!hit.length) continue;
      out.push({
        who: e.id || (e.className || '').toString().split(' ')[0],
        bg: cs.backgroundColor, alpha: alphaOf(cs.backgroundColor), covers: hit.join('/'),
      });
    }
    return out;
  });

  // 掃得到東西嗎 —— 一條掃不到目標的斷言是裝飾品，不是保險。
  // ⚠️ 但 844 **本來就掃不到**：它落在 820~874 那段不撞的巧合裡（見上表），
  //    所以它不能拿來當「這條斷言活著」的證據。活性證明交給會撞的那三個高度；
  //    844 仍然跑底板檢查 —— 哪天它也開始撞，這條會自動守到。
  const names = layers.map((l) => l.who);
  if (h !== 844) {
    checkTruthy(`掃得到壓在內容上的覆蓋層（${names.join(', ') || '無'}）`, layers.length >= 2);
    checkTruthy('判定列在名單裡（它就是這一輪壞掉的那條）', names.includes('watchJudge'));
  } else {
    // 不對 844 斷言「必須不撞」—— 那會在別人合理地調版面時變成假紅。
    // 它撞了也沒關係：底板檢查會接住它。這裡只把事實印出來。
    console.log(`   844 壓在內容上的覆蓋層：${names.join(', ') || '無'}（設計高度剛好不撞）`);
  }
  for (const l of layers) {
    check(`🔴 「${l.who}」壓在 ${l.covers} 上，背景必須不透明（${l.bg}）`, l.alpha, 1);
  }
  await page.close();
}

// ═════════════════════════════════════════════════
// 校準台的歸屬規則：過期的讀數不算，而且要說得出「為什麼不算」
//
// founder 2026-09-10 實走：Baseline 寫「最近讀數 · Clear · 49 小時前 校準」，
// 而一筆用它跑完的決策被歸給 Clear（實測 attributed:1 excluded:0）。
// 那張圖問的是「我按下判定那一刻在什麼狀態」—— 49 小時前量的東西答不出來。
// `staleAtDecision` 那個旗標寫進去了、沒有人讀。
//
// 🔴 這條同時鎖住兩件事：
//   ① 過期的不得歸屬（那是誠實紅線）
//   ② 「沒有讀數」與「讀數已過期」要分開回（合成一句＝把不知道講成沒發生）
// ═════════════════════════════════════════════════
{
  console.log('\n── 校準台：過期讀數不得歸屬帶位 ──');
  const page = await openV3(844);
  const sum = await page.evaluate(() => {
    const now = Date.now();
    const mk = (tag, reading) => ({ ts: now, outcomeTag: tag, templateId: 'MANCINI_FBD', readingAtDecision: reading });
    const recs = [
      // 新鮮讀數 → 歸得出來
      mk('judged_entered', { band: 'clear', confidence: 'high', ts: now - 60e3, evidence: null, staleAtDecision: false }),
      // 過期讀數 → 不得歸屬（founder 的 49 小時）
      mk('judged_entered', { band: 'clear', confidence: 'high', ts: now - 49 * 36e5, evidence: null, staleAtDecision: true }),
      // 完全沒有讀數（2026-09-08 之前的舊紀錄）
      mk('judged_stood_down', undefined),
    ];
    const s = window.TENKI_OUTCOME.disciplineByBand(recs);
    return {
      why: recs.map((r) => window.TENKI_OUTCOME.bandExclusionReason(r)),
      bands: recs.map((r) => window.TENKI_OUTCOME.bandOfRecord(r)),
      attributed: s.attributed, excluded: s.excluded,
      noReading: s.excludedNoReading, stale: s.excludedStale, total: s.total,
      clearTotal: s.stats.filter((x) => x.band === 'clear')[0].total,
    };
  });
  check('🔴 過期的讀數歸不出帶位', sum.bands[1], null);
  check('新鮮的讀數照樣歸得出來（不得誤傷）', sum.bands[0], 'clear');
  check('沒有讀數的仍然是 no_reading', sum.why[2], 'no_reading');
  check('🔴 過期的理由是 stale，不是 no_reading（兩件事不得合成一句）', sum.why[1], 'stale');
  check('可歸屬只剩那一筆新鮮的', sum.attributed, 1);
  check('Clear 那一欄只算新鮮的那一筆', sum.clearTotal, 1);
  check('排除數分得開：沒讀數 1', sum.noReading, 1);
  check('排除數分得開：已過期 1', sum.stale, 1);
  check('三個桶加起來等於總數（沒有人被漏掉或重複算）', sum.attributed + sum.noReading + sum.stale, sum.total);

  // 畫面真的把兩個理由分開講 —— 只驗回傳值等於沒驗到 founder 看到的東西
  const foot = await page.evaluate(() => {
    const now = Date.now();
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([
      { ts: now, outcomeTag: 'judged_entered', templateId: 'MANCINI_FBD',
        readingAtDecision: { band: 'clear', confidence: 'high', ts: now - 49 * 36e5, evidence: null, staleAtDecision: true } },
      { ts: now - 1e6, outcomeTag: 'judged_stood_down', templateId: 'MANCINI_FBD' },
    ]));
    window.goTab('lab');
    window.renderLab();
    return document.getElementById('calFoot').textContent;
  });
  checkTruthy(`畫面說得出「沒有讀數」（${foot.slice(0, 40)}…）`, foot.includes('1 筆決策當下沒有讀數'));
  checkTruthy('畫面說得出「讀數已過期」', foot.includes('1 筆決策當下的讀數已過期'));
  // 🔴 邀請語要對得上：他掃過了、只是太久以前，「先掃一次再進決策」對他是假的
  checkTruthy('有過期紀錄時邀請語改成「進決策前先掃一次」', foot.includes('進決策前先掃一次'));
  await page.close();
}

// ═════════════════════════════════════════════════
// `--good` 綠：不得「單獨承載」一個事實
//
// §3.8 量到的決定性事實：`#34C759` 在三種色盲下**同時**撞掉四個主人 ——
// gold 10.2（紅色盲）/ Clear 12.5（藍黃盲）/ Strain 12.5（綠色盲）/
// amber 13.5（紅色盲），而 §3.6 ③ 的門檻是 20。
// → 它可以當表面，不能當宣稱。
//
// 🔴 **2026-09-24 founder 把規則改掉了**（不是開例外）。原本寫成
// 「綠只准出現在 `.baseline-flow`」—— 那是**用位置代替判準**，而位置不是理由。
// 現在的判準是**資訊由誰承載**，驗法一句話就講得完：
//
//     把顏色全部拿掉，這個元件還說得出同一件事嗎？
//
//   · 說不出 → 顏色是唯一的訊號（一顆沒有字的點、一個純色塊在宣稱分類／好壞）
//     → **不准用綠**，因為它在色盲下同時塌向四個主人
//   · 說得出 → 資訊在位置／數量／旁邊的字上，顏色只是外觀 → **可以用**
//
// 兩個實例正好落在兩邊：
//   · Timeline 的點：洗成灰就什麼都沒說 → 不准（2026-09-21 收掉）
//   · 壓力條：洗成灰仍然是「5 格亮 3 格」→ 可以（2026-09-24 放行）
//     ⚠️ 而且它的三階在色盲下本來就會互相塌（seg3×seg5 紅色盲 ΔE 5.5）——
//        那在這裡不構成問題，**正因為訊息是位置不是顏色**。同一組值換到
//        「只剩顏色在講話」的地方立刻不可用。
//
// 🔴 這條仍然是**名單型**的：「顏色有沒有在單獨承載一件事」機器判斷不出來，
// 所以不假裝偵測 —— 改成要求把決定寫下來，而**名單的每一列都要說得出
// 它為什麼過得了上面那個問句**。新增一個用法就會紅，逼下一個人回來回答它。
// ⚠️ 而且要**雙向**：名單外的要紅，名單本身也要真的還掃得到東西。
// ═════════════════════════════════════════════════
{
  console.log('\n── --good 綠只准留在 onboarding 流程狀態 ──');
  const page = await openV3(844);
  const hits = await page.evaluate(() => {
    const GREEN = [52, 199, 89];
    const near = (c) => Math.abs(c[0] - GREEN[0]) < 12 && Math.abs(c[1] - GREEN[1]) < 12 && Math.abs(c[2] - GREEN[2]) < 12;
    // 🔴 掃的是 CSS 規則不是渲染中的節點 —— baseline flow 與 Timeline 有一半
    // 的東西要走到特定狀態才長出來，只掃當下的 DOM 會漏掉它們（那才是死斷言）。
    const out = [];
    const walk = (rules) => {
      for (const r of rules) {
        // 🔴 見上面那條註解：不能用 `if (r.cssRules)` 當「這是容器」的判準。
        if (r.cssRules && r.cssRules.length) walk(r.cssRules);
        const txt = r.style && r.style.cssText;
        if (!txt) continue;
        // `var(--good)` 與寫死的 #34C759 / rgba(52,199,89,…) 都要抓
        const usesGood = /var\(\s*--good\s*\)/.test(txt)
          || [...txt.matchAll(/#([0-9a-fA-F]{6})\b|rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)]
            .some((m) => near(m[1] ? m[1].match(/../g).map((h) => parseInt(h, 16)) : [+m[2], +m[3], +m[4]]));
        if (usesGood) out.push((r.selectorText || '?') + '\u0000' + txt);
      }
    };
    for (const sh of document.styleSheets) { try { walk(sh.cssRules); } catch (e) { /* 跨來源 */ } }
    return [...new Set(out)];
  });
  // `:root` 只放行 `--good` **這一條宣告**。E 組（baseline flow）還在用它，
  // 所以宣告必須留著；一個宣告不會在畫面上宣稱任何事。
  // 🔴 但**不能整條 `:root` 規則放行** —— 第一版就是那樣寫的，結果反向驗證
  // （把綠塞回 `--fdcb-complete`）**沒有紅**：新的綠 token 藏在同一條 `:root` 裡，
  // 被我自己的例外蓋掉了。例外要精確到「哪一個宣告」，不是「哪一條規則」。
  // ⚠️ 這條掃的是 **CSS 規則**，掃不到 JS 畫進 canvas 的顏色
  //    （`drawWave(..., '#34C759', ...)` 的示意波形就在範圍外）——
  //    範圍講清楚，才不會變成一條宣稱比掃描大的斷言。那三條示意波形是一組
  //    **分類色**（HR / HRV / 呼吸各一條、各自有標題），不是好壞判斷，
  //    這一輪刻意沒動：動它等於改 Today 的長相，那要 founder 先看過。
  const GREEN_RE = /var\(\s*--good\s*\)|#34C759\b|rgba?\(\s*5[0-9]\s*,\s*19[0-9]\s*,\s*8[0-9]/i;
  // 🔴 `:root` 分開處理：**宣告不是宣稱**，所以綠 token 可以存在；
  // 會出事的是「又多了一個綠 token」——那正是下一個人繞過這條規則的方式
  // （反向驗證就是這樣抓到的：把綠塞回 `--fdcb-complete` 時，第一版例外沒紅）。
  // 所以改成鎖住**綠 token 的名單本身**。
  const greenTokens = [];
  const strays = hits.map((h) => {
    const [sel, txt] = h.split('\u0000');
    // 名單：每一列都附「拿掉顏色還說得出同一件事嗎」的答案
    //   · .baseline-flow  → 說得出（每一步都有字：ready / done / 品質）
    //   · .stress-bar .seg.on → 說得出（5 格亮 3 格，數量就是訊息）
    if (/\.baseline-flow/.test(sel)) return null;
    if (/\.stress-bar\s+\.seg\.on/.test(sel)) return null;
    if (/^:root\b/.test(sel)) {
      for (const decl of (txt || '').split(';')) {
        const m = decl.match(/^\s*(--[\w-]+)\s*:(.*)$/);
        if (m && GREEN_RE.test(m[2])) greenTokens.push(m[1]);
      }
      return null;
    }
    return sel;
  }).filter(Boolean);
  // `--good`（v6 私有）與 `--success`（tokens.css）是同一個綠的兩份宣告。
  // 兩份本身就是 §3.2 那條「同一個顏色兩個名字」的債，但退場是另一輪的事 ——
  // 這裡先把名單鎖住：多一個就紅。
  check('🔴 綠 token 就這兩個（多一個＝有人又開了一條路）',
    [...new Set(greenTokens)].sort(), ['--good', '--success']);
  if (strays.length) { console.log('   名單外吃到綠的：'); for (const h of strays.slice(0, 10)) console.log(`     ${h}`); }
  check('🔴 綠沒有單獨承載事實（名單：baseline flow / 壓力條）', strays, []);
  // 反向：名單本身要真的掃得到，否則上面那條是「掃不到東西所以全綠」
  checkTruthy(`掃得到吃綠的規則（${hits.length} 條，0 條＝這條是死斷言）`, hits.length >= 5);
  await page.close();
}

// ═════════════════════════════════════════════════
// 守望模式的軌 = 30 分鐘的經過時間軸：**固定的尺 + 會動的指針**
//
// founder 2026-09-24：「希望可以從長條的分段顏色快速看出時間」。
// 第一版用三段的亮暗切換，founder 2026-09-28 實走之後仍然讀不出來，量出兩個原因：
//   ① 走過(--n-600) 對 還沒到(--n-800) 的對比只有 **1.87:1** → 看得到指針、看不到尺。
//   ② 第三段佔 66.7%（30 分鐘裡的 20 分鐘）→ 12:00 與 25:00 長得一模一樣，
//      而**這一條換什麼顏色都救不了**：三個離散格子表示不了一個連續量。
// 於是三段退回去只當刻度（同一階），位置交給指針。founder 從四版裡挑的 D。
//
// 🔴 段寬仍然照**時間比例**（10% / 23.33% / 66.67%），不是等分。
// 🔴 `#fdcbFill` 仍然是 0 —— 守望不畫倒數填充那條規則沒有放寬。
// 🔴 指針是軌上唯一的非中性色（cyan = ACTIVE = 這筆決策正在跑）；
//    三段刻度仍然由既有那條「三段軌只准用中性階」守著。
// ═════════════════════════════════════════════════
{
  console.log('\n── 守望三段軌 = 經過時間軸 ──');
  const page = await openV3(844);
  await page.evaluate(() => {
    window.toggleDisciplineMode();
    window.selectTmpl([...document.querySelectorAll('.tmpl-item')].find((x) => x.dataset.id === 'MANCINI_FBD'));
  });
  await page.waitForTimeout(450);
  await page.evaluate(() => window.setState('running'));
  await page.waitForTimeout(700);

  const read = async (sec) => page.evaluate((s) => {
    sess.startedAtMs = Date.now() - s * 1000;
    elapsed = s;
    tickFdcb();
    const q = (k) => document.querySelector('.fdcb-prog .' + k);
    const needle = document.querySelector('.fdcb-prog .wb-needle');
    return {
      fill: document.getElementById('fdcbFill').style.width,
      w: ['seg-obs', 'seg-sweet', 'seg-ext'].map((k) => q(k).style.width),
      // 刻度的底色：三段必須**完全一樣**，任何一段自己變亮就是回到舊設計
      segBg: ['seg-obs', 'seg-sweet', 'seg-ext'].map((k) => getComputedStyle(q(k)).backgroundColor),
      needleLeft: needle ? needle.style.left : null,
      needleBg: needle ? getComputedStyle(needle).backgroundColor : null,
    };
  }, sec);

  // 段寬：3 / 7 / 20 分之於 30 分
  const at5 = await read(5);
  // ⚠️ 讀回來的是 CSSOM **正規化過**的值：寫進去 `10.00%`、讀出來是 `10%`
  //    （`23.33%` / `66.67%` 沒有尾隨零所以原樣）。期待值照它實際回什麼寫。
  check('🔴 段寬照時間比例（0–3 分 / 3–10 分 / 10–30 分）', at5.w, ['10%', '23.33%', '66.67%']);

  // 🔴 尺是**固定**的：三段同一階。這條就是「不要回到舊設計」的鎖 ——
  //    舊版靠 wb-past/wb-now 讓某一段變亮，而那正是 founder 讀不出來的東西。
  check('🔴 三段刻度是同一階（尺不會自己變亮暗）',
    new Set(at5.segBg).size, 1);
  // 🔴 指針是軌上唯一的非中性色，而且就是 cyan-400（ACTIVE）。
  const cyan400 = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--cyan-400').trim());
  checkTruthy(`指針是 --cyan-400（${at5.needleBg} / token ${cyan400}）`,
    !!at5.needleBg && at5.needleBg !== at5.segBg[0]);

  // 指針位置：連續，所以 18:00 跟 28:30 必須是**不同的值** ——
  // 那正是三個離散格子答不出來的那一段（兩者都落在第 3 段裡）。
  const seen = [];
  for (const [sec, label] of [[5, '00:05'], [160, '02:40'], [390, '06:30'], [1080, '18:00'], [1710, '28:30']]) {
    const r = await read(sec);
    const want = (Math.min(sec / (30 * 60), 1) * 100).toFixed(2).replace(/\.?0+$/, '') + '%';
    check(`🔴 ${label} 指針落在 ${want}`, r.needleLeft, want);
    seen.push(r.needleLeft);
    // 🔴 這條是原本那條規則，換了外觀之後仍然要成立
    check(`🔴 ${label} 守望仍然不推進填充條`, r.fill === '0' || r.fill === '0px' || r.fill === '', true);
  }
  check('🔴 五個時間點的指針位置全都不同（連續量，不是三格）',
    new Set(seen).size, 5);
  // 超過上限要夾住，不得跑出軌外
  const over = await read(30 * 60 + 600);
  check('🔴 超過 30 分鐘上限時指針夾在 100%', over.needleLeft, '100%');

  // 🔴 **同一條軌上不得有兩把尺。**
  // `.tp-tick`（標記）原本一律用 `tmpl.durationSec` 定位，而守望的軌是 30 分鐘 ——
  // 同一個 t=600s，標記會畫在 100%（Mancini FBD 是 10 分鐘），指針在 33.33%。
  // 兩個東西指著同一個時刻卻站在不同位置，而且兩邊各自看都很正常、沒有東西會報錯。
  // 這條把兩個分母綁在一起：標記的位置必須等於「指針在同一個 t 的位置」。
  const marks = await page.evaluate(() => {
    sess.events = [{ t: 600, band: 'neutral' }];   // 10 分鐘整 → 30 分鐘尺上的 33.33%
    sess.startedAtMs = Date.now() - 900 * 1000;
    elapsed = 900;
    tickFdcb();
    renderLiveNodes();
    const tick = document.querySelector('.fdcb-prog .tp-tick');
    return {
      tickLeft: tick ? tick.style.left : null,
      needleLeft: document.querySelector('.fdcb-prog .wb-needle').style.left,
      tmplDur: TEMPLATES[currentTmpl].durationSec,
    };
  });
  checkTruthy(`守望模板的倒數時長確實不是 30 分（${marks.tmplDur}s，一樣的話這條驗不到東西）`,
    marks.tmplDur !== 30 * 60);
  check('🔴 守望模式下標記跟指針用同一把尺（t=600 → 33.33%）',
    marks.tickLeft, '33.3333%');
  check('🔴 而 t=900 的指針在 50%（兩者同一個分母 1800）', marks.needleLeft, '50%');

  // 倒數模板不得被誤傷：軌要回到模板的三階段（等分），且填充照常推進
  await page.evaluate(() => {
    window.setState('idle');
    window.toggleDisciplineMode();           // 關掉決策紀律模式 → 走倒數
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('.tmpl-item')].find((x) => x.dataset.id === 'HEALTH_STRESS');
    if (el) window.selectTmpl(el);
  });
  await page.waitForTimeout(450);
  await page.evaluate(() => window.setState('running'));
  await page.waitForTimeout(1200);
  const cd = await page.evaluate(() => ({
    axis: document.querySelector('.fdcb-prog').classList.contains('watch-axis'),
    w: [...document.querySelectorAll('.fdcb-prog .seg-obs, .fdcb-prog .seg-sweet, .fdcb-prog .seg-ext')].map((n) => n.style.width),
    fill: document.getElementById('fdcbFill').style.width,
    needle: !!document.querySelector('.fdcb-prog .wb-needle'),
    watch: !!(window.sess && sess.watch),
  }));
  check('倒數模板不是守望（前提成立，否則下面幾條是空的）', cd.watch, false);
  check('🔴 倒數模板的軌回到模板三階段（等分）', cd.w, ['33%', '33%', '34%']);
  check('🔴 倒數模板不掛時間軸的 class', cd.axis, false);
  // 🔴 指針要整個拿掉，不是藏起來 —— 倒數模板有自己的填充條，
  //    留一根指針在上面等於同一條軌上有兩個位置指示。
  check('🔴 倒數模板沒有指針', cd.needle, false);
  checkTruthy(`倒數模板照常推進填充條（${cd.fill}）`, cd.fill !== '0' && cd.fill !== '0px' && cd.fill !== '');
  await page.close();
}

// ═════════════════════════════════════════════════
// 🔴 「結果還沒填」必須在**列表上**看得見
//
// founder 2026-10-09 實走：他前一天掃描、等了快一小時、照計劃進場走完，
// 回來看 Session 是四列長得一模一樣的完成品 —— 其中三列其實是 `pending`。
// 他的結論是「後面這一段沒有記錄到」。
// 真相是：§9b 的回填機制早就做好了（#272/#273/#275），但
//   · 列表一個字都沒講
//   · insight 行說「N 次跟著流程走完」，讀起來像全部做完了
//   · 收束頁的三選一**只由一次性回程票打開** —— 判定完直接離開就再也不會被問
// 也就是：機制存在，但它的**可見範圍**小於它的宣稱（本檔反覆記載的同一個家族）。
//
// ⚠️ 這組斷言守的是「看得見」，不是「存得對」—— 存得對由 day-cadence 那組守。
// ═════════════════════════════════════════════════
{
  console.log('\n── 結果還沒填：列表上要看得見 ──');
  const page = await openV3(844);
  const now = Date.now();
  // 三種紀錄各一筆：在等的、不在等的（推導出 no_entry）、已經填過的。
  await page.evaluate((now) => {
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([
      { ts: now - 300e3, symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
        outcomeTag: 'judged_entered', tradeResult: 'pending',
        durationSec: 17, marks: 0, events: [], reachedReadiness: null },
      { ts: now - 600e3, symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
        // 🔴 **刻意不給 tradeResult**。給 'no_entry' 的話，就算 awaitsResult 完全
        // 不看 outcomeTag 也照樣擋得掉 —— 那條主斷言就變成在驗一件它沒在驗的事。
        // 反向驗證（把 outcomeTag 檢查拿掉）當場證明了這點：主斷言照樣綠，
        // 只有下面那條舊紀錄的紅。缺欄位才逼得出「判定不成立不該被催」這條規則。
        outcomeTag: 'judged_stood_down',
        durationSec: 80, marks: 0, events: [], reachedReadiness: null },
      { ts: now - 900e3, symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
        outcomeTag: 'judged_entered', tradeResult: 'profit_taken',
        durationSec: 14, marks: 0, events: [], reachedReadiness: null },
    ]));
    window.goTab('session');
  }, now);
  await page.waitForTimeout(700);

  const list = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#sessionList .session-item')];
    return {
      n: rows.length,
      marks: rows.map((r) => !!r.querySelector('.needs-result')),
      text: (rows.find((r) => r.querySelector('.needs-result')) || {}).textContent || '',
      insight: document.getElementById('sessionInsightBody').textContent,
      overflow: document.getElementById('sessionList').scrollWidth
        > document.getElementById('sessionList').clientWidth + 1,
    };
  });
  check('三筆都畫出來了（0 筆＝下面全是死斷言）', list.n, 3);
  // 🔴 只有 judged_entered + pending 那一筆在等。判定不成立是**推導**出來的
  //    `no_entry`，它沒有在等任何人 —— 對它催填等於問一個不存在的問題。
  check('🔴 只有「進場了但結果未知」那一筆帶記號', list.marks, [true, false, false]);
  checkTruthy(`記號說得出要幹嘛（${list.text.replace(/\s+/g, ' ').trim().slice(-14)}）`,
    /結果還沒填/.test(list.text) && /點進去/.test(list.text));
  check('🔴 insight 行要把「還有幾次沒填」講出來', /還有\s*1\s*次的結果沒填/.test(list.insight), true);
  check('列表不得橫向溢出', list.overflow, false);

  // 🔴 結果不得上語意色（§9b 硬規則 2）—— 記號與它的圓點都必須是中性階。
  // ⚠️ 記號不存在時要回一條**看得懂的紅字**，不是讓 getComputedStyle(null) 把整支
  //    harness 以 stack trace 炸掉 —— 下一個人看到的會是「TypeError」而不是
  //    「記號不見了」。反向驗證（拿掉記號）當場踩到這件事，它抓得對。
  //    本檔早有同一條教訓：裸的 waitForFunction 逾時會讓腳本以 stack trace 死掉。
  const tone = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const ramp = ['--n-950', '--n-900', '--n-850', '--n-800', '--n-700', '--n-600',
      '--n-550', '--n-500', '--n-450', '--n-400', '--n-300', '--n-200', '--n-100']
      .map((n) => cs.getPropertyValue(n).trim().toUpperCase());
    const hex = (v) => {
      const c = (v.match(/\d+/g) || []).map(Number);
      return c.length >= 3 ? '#' + c.slice(0, 3)
        .map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase() : null;
    };
    const el = document.querySelector('#sessionList .needs-result');
    if (!el) return { missing: true, ramp };
    const dot = getComputedStyle(el, '::before');
    return {
      missing: false,
      color: hex(getComputedStyle(el).color),
      border: hex(dot.borderTopColor),
      // 空心 ＝ 還沒有東西（沿用 .tp-tick.no-reading 的語彙）
      hollow: dot.backgroundColor === 'rgba(0, 0, 0, 0)' || dot.backgroundColor === 'transparent',
      ramp,
    };
  });
  check('🔴 待填記號的字是中性階（結果不得上語意色）',
    tone.missing ? '記號不存在' : tone.ramp.includes(tone.color), true);
  check('🔴 它的圓點也是中性階',
    tone.missing ? '記號不存在' : tone.ramp.includes(tone.border), true);
  check('🔴 圓點是空心的（空心＝還沒有東西，沿用既有語彙）',
    tone.missing ? '記號不存在' : tone.hollow, true);

  // 🔴 填完之後記號必須消失 —— 一個永遠在的提醒就不是提醒。
  await page.evaluate((ts) => {
    const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'));
    all.find((r) => r.ts === ts).tradeResult = 'profit_taken';
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(all));
    window.goTab('today'); window.goTab('session');
  }, now - 300e3);
  await page.waitForTimeout(600);
  const after = await page.evaluate(() => ({
    marks: [...document.querySelectorAll('#sessionList .session-item')]
      .map((r) => !!r.querySelector('.needs-result')),
    insight: document.getElementById('sessionInsightBody').textContent,
  }));
  check('🔴 填完之後記號消失', after.marks, [false, false, false]);
  check('🔴 而且 insight 行也不再提', /還有/.test(after.insight), false);

  // 🔴 契約之前的舊紀錄（根本沒有 tradeResult 這一欄）不得被催 ——
  //    那是「我們沒存」，不是「你沒填」。但它如果是 judged_entered，
  //    就**確實**還不知道結果，該算在等。這一條把那個分界釘住。
  const legacy = await page.evaluate((now) => {
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([
      { ts: now - 100e3, symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
        outcomeTag: 'judged_entered', durationSec: 9, marks: 0, events: [], reachedReadiness: null },
      { ts: now - 200e3, symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
        outcomeTag: 'abandoned_no_judgment', durationSec: 9, marks: 0, events: [], reachedReadiness: null },
    ]));
    window.goTab('today'); window.goTab('session');
    return null;
  }, now);
  await page.waitForTimeout(600);
  const legacyMarks = await page.evaluate(() =>
    [...document.querySelectorAll('#sessionList .session-item')]
      .map((r) => !!r.querySelector('.needs-result')));
  check('🔴 沒有 tradeResult 欄的舊紀錄：judged_entered 算在等，abandoned 不算',
    legacyMarks, [true, false]);
  await page.close();
}

// ═════════════════════════════════════════════════
// 🔴 補記一筆 —— 「這件事發生過，但不是在 App 裡跑的」
//
// founder 2026-10-09：「我昨天…依照計劃進場完成，但是後面這一段就沒有記錄到。
// 我今天才補進去看長這樣。」他那四筆全是**今天**的時間戳、用時 5~80 秒，
// 而真正的交易橫跨一小時 —— 因為在這之前，建檔的唯一方式是**現在跑一次**。
//
// 🔴 這一組守的不是「表單能不能填」，是**它不得捏造**：
//    用時要 null 不是 0、時間要印日期不是假時刻、補記不得被推導成任何統計數字。
//    （2026-10-11 起「平均用時」整格退場 —— 守的事情沒變，守的對象從
//     「別把補記算進平均」變成「那個平均不准回來」。）
// ═════════════════════════════════════════════════
{
  console.log('\n── 補記一筆：不得捏造 ──');
  const page = await openV3(844);

  // ── 寫入端：不知道的欄位一律不寫 ──
  const rec = await page.evaluate(() => {
    localStorage.setItem('tenki.alert.outcomes.v1', '[]');
    window.goTab('session');
    window.openBackfill();
    document.getElementById('bfDate').value = '2026-10-08';
    document.getElementById('bfSymbol').value = 'ES1!';
    window.bfPickJudge('entered');
    window.bfSave();
    return JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0];
  });
  check('🔴 用時是 null，不是 0（0 會被讀成「一次 0 秒的決策」）', rec.durationSec, null);
  check('🔴 時間戳標成只精確到天', rec.tsPrecision, 'day');
  check('來源標成補記', rec.source, 'backfill');
  check('🔴 readiness 是 null（守望沒有這個量，不是「未達」）', rec.reachedReadiness, null);
  check('🔴 當時有沒有讀數不知道 → null，不猜', rec.readingAtDecision, null);
  check('🔴 離開次數**整個欄位不存在**（不是 0）', 'awayCount' in rec, false);
  check('判定存成既有語意的 tag', rec.outcomeTag, 'judged_entered');
  check('結果沒挑 → pending（算一筆，但不是贏也不是輸）', rec.tradeResult, 'pending');
  // 🔴 補記那一天的時間戳必須落在**所選日期的 ET 交易日**：使用者挑「10/8」
  //    指的是 10/8 那個盤，不是他當地的 10/8（台北與 ET 差一整個日界）。
  const dayKey = await page.evaluate((ts) =>
    window.TENKI_OUTCOME.resolveTradingDayKey(ts), rec.ts);
  check('🔴 時間戳落在所選日期的 ET 交易日', dayKey, '2026-10-08');

  // ── 讀端：列表三格都不得說謊 ──
  const row = await page.evaluate(() => {
    const r = document.querySelector('#sessionList .session-item');
    return {
      meta: [...r.querySelectorAll('.meta span:not(.sep)')].map((n) => n.textContent),
      title: r.querySelector('.nm').textContent,
      insight: document.getElementById('sessionInsightBody').textContent,
      statLabels: [...document.querySelectorAll('#sessionStats .lbl')].map((n) => n.textContent.trim()),
      statText: document.getElementById('sessionStats').textContent,
      // 🔴 `getElementById(...).textContent` 在那一格被改名／拿掉時會拋，
      //    而 page.evaluate 一拋就**整支 harness 當場死掉** —— 後面所有斷言
      //    （含守這件事的那幾條）一條都不會跑，失敗數剛好等於環境基線，
      //    於是報告看起來像「沒事」。2026-10-11 反向驗證實證：破壞④把這一格
      //    改名成 `statPace`，harness 在這一行炸掉，而我差點讀成「守門有洞」。
      //    缺的格子要變成一個**讀得出來的值**，讓標籤那條斷言去紅。
      filled: (document.getElementById('statResultFilled') || { textContent: '(缺這一格)' })
        .textContent.trim(),
    };
  });
  check('🔴 用時那一格是「—」，不得是 0:00', row.meta[2], '—');
  check('🔴 類型那一格說得出自己是補記', row.meta[1], '補記');
  check('🔴 時間那一格印日期、不印一個不知道的時刻', /^\d+\/\d+$/.test(row.meta[0]), true);
  check('標的印得出來（補記的 symbol 是使用者打的，不是模板名）',
    /ES1!/.test(row.title), true);
  // 🔴 「平均用時」整格已退場（2026-10-11）。先前這裡守的是「補記不得混進
  //    分子也不得混進分母」；格子沒了之後那條謊**結構上就說不出來**，所以守門
  //    改成守「它不准回來」—— 而且不是按 id 問（換個 id 就繞過去了），
  //    是問這一列**有沒有任何一格長成時間**。
  check('🔴 統計列的三格就是這三個名字（「平均用時」不准回來）',
    row.statLabels, ['決策次數', '判定不成立', '結果已填']);
  check('🔴 而且整列沒有任何一格長成 m:ss（任何從用時推導的數字都算）',
    /\d+:\d\d/.test(row.statText), false);
  check('🔴 insight 行整句不提平均用時', /平均用時/.test(row.insight), false);
  check('🔴 insight 行整句不提對齊率（它量不到「照不照計劃走」）',
    /對齊/.test(row.insight), false);
  // 只有一筆補記、結果還沒填 → 「0/1」。分母是**進場筆數**，不是總筆數。
  check('🔴 結果已填：補記那筆算進分母、但沒填就不算進分子', row.filled, '0/1');

  // ── 結果已填的分母只數進場的那些 ──
  // 加一筆真的跑完、結果也填了的 → 1/2。
  // （先前這裡放的是「平均 1:00 不是 0:30」，同一組 fixture 改問新的那一格。）
  const filled2 = await page.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'));
    all.push({ ts: Date.now(), symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
      outcomeTag: 'judged_entered', tradeResult: 'profit_taken', durationSec: 60,
      marks: 0, events: [], reachedReadiness: null });
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(all));
    window.goTab('today'); window.goTab('session');
    // 同上：缺的格子讀成一個值，不要拋。
    const el = document.getElementById('statResultFilled');
    return el ? el.textContent.trim() : '(缺這一格)';
  });
  check('🔴 一筆已填 + 一筆在等 → 1/2', filled2, '1/2');

  // ── 詳情頁：從 durationSec 推導的東西整個退場 ──
  const detail = await page.evaluate((ts) => {
    window.openSessionDetail(ts);
    return {
      segHidden: document.getElementById('sdSegCard').hidden,
      factDur: document.getElementById('sdFactDur').textContent,
      sub: document.getElementById('sdSubtitle').textContent,
      awayHidden: document.getElementById('sdFactAwayCell').hidden,
    };
  }, rec.ts);
  check('🔴 節奏卡片整張不出現（它整張都是從用時推導的）', detail.segHidden, true);
  check('🔴 用時那一格是「—」', detail.factDur, '—');
  check('🔴 副標不得印「0:00 用時」', /0:00/.test(detail.sub), false);
  check('副標說得出這是補記', /補記/.test(detail.sub), true);
  check('離開格整格不顯示（欄位不存在）', detail.awayHidden, true);

  // ── 不成立那條路：不問結果，而且存出來是推導的 no_entry ──
  const stood = await page.evaluate(() => {
    localStorage.setItem('tenki.alert.outcomes.v1', '[]');
    window.openBackfill();
    window.bfPickJudge('stood_down');
    const hidden = document.getElementById('bfResultField').hidden;
    window.bfSave();
    const r = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0];
    return { hidden, tag: r.outcomeTag, result: r.tradeResult, hasSymbol: 'symbol' in r };
  });
  check('🔴 判定不成立時不問結果（那條路的結果是推導的）', stood.hidden, true);
  check('存成 judged_stood_down', stood.tag, 'judged_stood_down');
  check('🔴 結果推導成 no_entry，不是 pending', stood.result, 'no_entry');
  check('🔴 沒打標的就**不寫這個欄位**（空字串會讓讀端誤判有值）', stood.hasSymbol, false);

  // ── 沒選判定不得存 ──
  const guard = await page.evaluate(() => {
    localStorage.setItem('tenki.alert.outcomes.v1', '[]');
    window.openBackfill();
    const disabled = document.getElementById('bfSubmit').disabled;
    window.bfSave();   // 直接呼叫也不該寫進去
    return { disabled, n: JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')).length };
  });
  check('沒選判定時「記下來」是停用的', guard.disabled, true);
  check('🔴 而且直接呼叫 bfSave 也寫不進去（不是只靠 UI 擋）', guard.n, 0);

  // ── 不得補記未來 ──
  const max = await page.evaluate(() => {
    window.openBackfill();
    const d = new Date();
    const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0');
    return { max: document.getElementById('bfDate').max, today };
  });
  check('🔴 日期上限是今天 —— 還沒發生的不是紀錄，是計畫', max.max, max.today);

  // 🔴 決策紀律模式關著時，交易者模板一個 option 都不准進 DOM。
  //    `display:none` 的文字仍然讀得到（送審截圖工具／輔助技術／我們自己的斷言）
  //    —— docs/APP_STORE_COMPLIANCE.md 送審檢查表 #18，主模板表走的就是這條。
  // ⚠️ 掃的是**補記表單這棵子樹**，不是 `document.body` ——
  //    第一版掃整頁，而同一段前面才塞過一筆 `templateId: MANCINI_FBD` 的紀錄，
  //    Session 列表那一列的標題當然印著「Mancini FBD」。那是**使用者自己的
  //    歷史紀錄**，不是這張表單在提供選項，兩件事不能用同一條斷言掃。
  //    （整頁那條另有既有斷言在守，而它掃的是一個沒有這種紀錄的頁面。）
  const gated = await page.evaluate(() => {
    const on = window.disciplineOn();
    window.openBackfill();
    const opened = document.getElementById('bfSheet').textContent;
    // ⚠️ 數量要在**表單還開著**的時候數 —— `closeBackfill()` 會把 option 清空
    //    （那正是上面那條「關掉之後不得留下殘字」在驗的事）。
    //    第一版在關閉之後才數，量到 0，活性斷言自己紅了。它抓得對。
    const n = document.getElementById('bfTemplate').options.length;
    window.closeBackfill();
    return {
      on, n,
      hasTrader: /Canslim|Mancini|FBD/.test(opened),
      closed: document.getElementById('bfSheet').textContent,
    };
  });
  check('前提：決策紀律模式是關著的（開著的話下一條驗不到東西）', gated.on, false);
  check('🔴 模式關著時，補記表單裡不得出現交易者模板', gated.hasTrader, false);
  check('🔴 關掉表單後 option 也清空（開著時關模式不得留下殘字）',
    /Canslim|Mancini|FBD/.test(gated.closed), false);

  // 開啟模式之後才拿得到 —— 否則上面那條可以靠「永遠不列任何模板」造假通過。
  const onList = await page.evaluate(() => {
    window.toggleDisciplineMode();
    window.openBackfill();
    const t = document.getElementById('bfTemplate').textContent;
    const n = document.getElementById('bfTemplate').options.length;
    window.closeBackfill();
    window.toggleDisciplineMode();
    return { t, n };
  });
  check('🔴 開啟模式之後交易者模板要回來（否則上一條是假綠）',
    /Mancini/.test(onList.t), true);
  // 🔴 關著時**不是空的**，只是少了交易者那三個 —— 不然「永遠不列任何東西」
  //    也能讓上面那條綠，而那是一張沒得選的表單。
  checkTruthy(`關著時仍然列得出日常流程（${gated.n} 個，開著是 ${onList.n} 個）`,
    gated.n > 0 && onList.n === gated.n + 3);
  await page.close();
}

// ═════════════════════════════════════════════════
// 🔴 統計列換掉的那兩格 —— 「名字比量到的東西大」
//
// founder 2026-10-09 的截圖裡那一列是：對齊率 100% · 決策次數 4 · 平均用時 0:29。
// 而他那天真正做的事是「掃描 → 等了快一個小時 → 依計劃進場 → 完成」。
//   · 「平均用時 0:29」量的是按鈕之間的秒數，對一個等了一小時的人說 29 秒。
//   · 「對齊率 100%」對**判定成立並進場**和**判定不成立**都算對齊，
//     所以只要做出判定就是 100%；而它的名字聽起來涵蓋「照不照計劃走」
//     —— 進場之後的事（提早砍 runner、沒鎖 75%、加碼攤平）一欄都沒記，
//     docs/TRADING-METHODOLOGY.md §7 自己寫著這件事。
//
// 這一組守的是**換上去的三格各自獨立、而且真的會動**，
// 以及那兩個舊數字（含任何從用時推導的數字）不准從別的 id 回來。
// ═════════════════════════════════════════════════
{
  console.log('\n── 統計列：三格都要真的會動 ──');
  const page = await openV3(844);

  const seed = (recs) => page.evaluate((rs) => {
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(rs));
    window.goTab('today'); window.goTab('session');
  }, recs);
  // 🔴 一格都不准直接 `.textContent` —— 見上面那段註解：那一格被改名之後
  //    這裡會拋，而拋掉的代價是**整支 harness 不再跑**，報告讀起來像全綠。
  const readStats = () => page.evaluate(() => {
    const txt = (id) => {
      const el = document.getElementById(id);
      return el ? el.textContent.trim() : '(缺這一格)';
    };
    return {
      count: txt('statCount'),
      stood: txt('statStoodDown'),
      filled: txt('statResultFilled'),
      labels: [...document.querySelectorAll('#sessionStats .lbl')].map((n) => n.textContent.trim()),
      statText: document.getElementById('sessionStats').textContent,
      insight: document.getElementById('sessionInsightBody').textContent,
    };
  });

  const now = Date.now();
  const mk = (tag, result, durationSec, i) => ({
    ts: now - i * 3600e3, symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
    outcomeTag: tag, tradeResult: result, durationSec, marks: 0, events: [],
    reachedReadiness: null,
  });

  // 四筆：2 進場（1 已填 / 1 在等）、1 判定不成立、1 離開時沒有判定。
  // ⚠️ 這組 fixture 下舊的對齊率是 75% —— 它會動，但**動的不是這件事**：
  //    「有一筆是看了沒做」在 75% 裡面完全看不出來（4 筆全進場時它是 100%，
  //    而 3 進場 + 1 不成立時它**也是** 100%）。
  await seed([
    mk('judged_entered', 'profit_taken', 120, 1),
    mk('judged_entered', 'pending', 90, 2),
    mk('judged_stood_down', 'no_entry', 30, 3),
    mk('abandoned_no_judgment', null, 45, 4),
  ]);
  await page.waitForTimeout(800);   // countUpEl 跑 550ms
  const a = await readStats();
  check('🔴 統計列的三格就是這三個名字', a.labels,
    ['決策次數', '判定不成立', '結果已填']);
  check('決策次數數的是全部', a.count, '4');
  check('🔴 判定不成立自己有一格（舊的 75% 裡看不出有這一筆）', a.stood, '1');
  check('🔴 結果已填的分母只數進場的那些（1/2，不是 1/4）', a.filled, '1/2');
  // 🔴 這組 fixture 的每一筆都**有** durationSec（120/90/30/45）——
  //    所以這條不是「沒資料所以印不出時間」，是「有資料也不准推成統計數字」。
  check('🔴 四筆都有用時，統計列仍然沒有任何一格長成 m:ss', /\d+:\d\d/.test(a.statText), false);
  check('🔴 統計列不得再出現「對齊率」或「平均用時」',
    /對齊|平均用時/.test(a.statText), false);
  check('insight 行逐類講出來（2 進場 / 1 不成立）',
    /4<\/b> 次決策|4 次決策/.test(a.insight) && /2 次判定成立並進場/.test(a.insight)
      && /1 次判定不成立/.test(a.insight), true);
  check('🔴 離開時沒有判定那一筆用減法推得出來（不是默默消失）',
    /另有 1 次離開時沒有判定/.test(a.insight), true);
  check('在等結果的那一筆照舊講得出來', /還有 1 次的結果沒填/.test(a.insight), true);

  // 第二組：全部判定不成立 → 這一格要跟著動，而「結果已填」沒有分母。
  await seed([
    mk('judged_stood_down', 'no_entry', 20, 1),
    mk('judged_stood_down', 'no_entry', 25, 2),
  ]);
  await page.waitForTimeout(800);
  const b = await readStats();
  check('🔴 判定不成立那一格真的跟著 fixture 動（1 → 2）', b.stood, '2');
  check('🔴 一筆都沒進場時「結果已填」是「—」，不是「0/0」', b.filled, '—');
  check('insight 行不印一句沒發生的事（沒有「離開時沒有判定」）',
    /離開時沒有判定/.test(b.insight), false);

  // 第三組：「在等結果」有**三種寫法** —— `pending` / `null` / 欄位根本不存在。
  // 🔴 三種都必須算「在等」。自己比 `r.tradeResult !== 'pending'` 的話，
  //    後兩種會被算成「已填」—— 又一次把「不知道」講成「做完了」。
  //    （讀端走 `awaitsResult()`，這條就是在驗它真的走了那個判準。）
  await seed([
    mk('judged_entered', 'profit_taken', 120, 1),
    mk('judged_entered', null, 90, 2),
    (() => { const r = mk('judged_entered', 'pending', 60, 3); delete r.tradeResult; return r; })(),
  ]);
  await page.waitForTimeout(800);
  const c = await readStats();
  check('🔴 `null` 與「欄位不存在」都算在等結果（1/3，不是 3/3）', c.filled, '1/3');
  check('insight 行數得出在等的有 2 筆', /還有 2 次的結果沒填/.test(c.insight), true);

  // ── Timeline：同一個百分比在那張卡上也退場了 ──
  const tl = await page.evaluate(() => {
    window.goTab('timeline');
    return {
      meta: document.getElementById('tlStripMeta').textContent.trim(),
      legend: document.querySelector('.tl-strip-legend').textContent,
    };
  });
  check('🔴 Timeline meta 不再印百分比對齊', /%|對齊/.test(tl.meta), false);
  // 承上一組 fixture（3 筆全是進場 → 0 筆未判定）。
  check('0 筆未判定時不印那一句（只講筆數）', tl.meta, '3 筆');
  check('🔴 圖例講的是它量得到的那句話（有判定／未判定）',
    /有判定/.test(tl.legend) && /未判定/.test(tl.legend) && !/對齊/.test(tl.legend), true);

  // 有一筆未判定時才印，而且印的是**計數**不是百分比。
  const tl2 = await page.evaluate((rs) => {
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(rs));
    window.goTab('today'); window.goTab('timeline');
    return document.getElementById('tlStripMeta').textContent.trim();
  }, [
    { ts: now - 3600e3, symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
      outcomeTag: 'judged_entered', tradeResult: 'profit_taken', durationSec: 120,
      marks: 0, events: [], reachedReadiness: null },
    { ts: now - 7200e3, symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
      outcomeTag: 'abandoned_no_judgment', tradeResult: null, durationSec: 45,
      marks: 0, events: [], reachedReadiness: null },
  ]);
  check('🔴 有未判定的那筆時才印，而且印計數（2 筆 · 1 次未判定）', tl2, '2 筆 · 1 次未判定');

  await page.close();
}

// ═════════════════════════════════════════════════
// 🔴 判定後來改了 —— 「先不動，後來還是照計劃進場」
//
// founder 2026-10-09 的那一天：掃描 → 標「先不動」→ 等快一小時 → 依計劃進場
// → 完成。而填結果那一格只在 `judged_entered` 出現，所以**它在他那一筆上是
// 隱藏的** —— 判定在當時是終局的。founder 2026-10-12 裁決：算一筆，判定可以改。
//
// 🔴 這一組守的是**改寫一筆已存在的紀錄而不說謊**：
//    原始判定留得住、按錯收得回來、翻了之後整頁跟著翻、不捏造進場時間。
// ═════════════════════════════════════════════════
{
  console.log('\n── 判定後來改了：改寫紀錄而不說謊 ──');
  const page = await openV3(844);

  // 🔴 **把這一段的時鐘釘死在當天 14:00，不要用 `Date.now()`。**
  //
  // 2026-10-15 00:28 UTC 的 CI 實際踩到：這裡原本是 `Date.now()`，判定取
  // 「一小時前」—— 在午夜後的第一個小時，那會落到**前一天**。而
  // `entryTimeFrom()` 是把 `HH:MM` 解在**判定那一天**的（它的註解寫明刻意
  // 只認同一天），於是下面那個本來要當「未來」的 `23:59` 探針變成**前一天的
  // 23:59**，已經過去了 → 合法 → 被寫進去，一口氣翻掉 4 條斷言。
  // （當時實測 23:59 − 23:36 = 23 分，正好就是紅燈印的「約 23 分」。）
  //
  // 🔴 這一段需要同時成立三件事，而**在每天開頭的半小時內它們湊不齊**：
  //    判定要在同一天、要已經過去 30 分鐘、而且當天的 23:59 還沒到。
  //    所以不是挑一個更好的探針時刻就能修 —— 得把時鐘本身釘住。
  //
  // 只釘 `Date.now`（不動 `Date` 建構子）：`entryTimeFrom` 拿它比「是不是未來」，
  // 而日期換算走的是 `new Date(rec.ts)`，兩邊因此仍然一致。
  const pinned = new Date();
  pinned.setHours(14, 0, 0, 0);
  const now = pinned.getTime();
  await page.evaluate((t) => { Date.now = () => t; }, now);
  const stood = {
    // 🔴 對齊到整分。使用者答的進場時間只有分鐘精度（秒被歸零），
    //    所以判定時刻帶著秒的話，相減的結果會差那個零頭 ——
    //    斷言就只能寫成範圍，而範圍斷言守不住四捨五入的方向。
    ts: Math.floor((now - 3600e3) / 60000) * 60000,
    symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
    outcomeTag: 'judged_stood_down', tradeResult: 'no_entry', durationSec: 120,
    marks: 0, events: [], reachedReadiness: null,
  };
  const seed = (recs) => page.evaluate((rs) => {
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(rs));
    window.goTab('today'); window.goTab('session');
  }, recs);

  // ── 入口只長在該長的地方 ──
  const gates = await seed([stood]).then(() => page.evaluate((ts) => {
    const out = {};
    window.openSessionDetail(ts);
    out.onStoodDown = !document.getElementById('sdLaterEntryCell').hidden;
    out.resultCellBefore = !document.getElementById('sdBackfillCell').hidden;
    window.closeSessionDetail();
    // 離開時沒有判定那一條路**刻意不收** —— 連有沒有看過都不確定。
    const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'));
    all[0].outcomeTag = 'abandoned_no_judgment';
    all[0].tradeResult = null;
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(all));
    window.goTab('today'); window.goTab('session');
    window.openSessionDetail(ts);
    out.onAbandoned = !document.getElementById('sdLaterEntryCell').hidden;
    window.closeSessionDetail();
    return out;
  }, stood.ts));
  check('🔴 「後來我進場了」只長在判定不成立那一筆上', gates.onStoodDown, true);
  check('🔴 而且那時候「這筆的結果」還沒出現（先問進場、再問結果）',
    gates.resultCellBefore, false);
  check('🔴 離開時沒有判定那一筆上不得出現（刻意不收這條路）',
    gates.onAbandoned, false);

  // ── 翻過去：欄位對、而且整頁跟著翻 ──
  const flipped = await seed([stood]).then(() => page.evaluate((ts) => {
    window.openSessionDetail(ts);
    document.getElementById('sdLaterEntryBtn').click();
    const rec = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0];
    return {
      tag: rec.outcomeTag,
      original: rec.originalOutcomeTag,
      result: rec.tradeResult,
      // 🔴 按下按鈕的那一刻**不是他進場的時刻**（可能收盤後才回來按）。
      hasEnteredAt: 'enteredAt' in rec,
      badge: document.getElementById('sdResult').textContent.trim(),
      headline: document.getElementById('sdOutcomeHeadline').textContent.trim(),
      resultCell: !document.getElementById('sdBackfillCell').hidden,
      says: document.getElementById('sdLaterEntryQ').textContent.trim(),
      btn: document.getElementById('sdLaterEntryBtn').textContent.trim(),
    };
  }, stood.ts));
  check('判定翻成 judged_entered', flipped.tag, 'judged_entered');
  check('🔴 原始判定留在紀錄上（少了它這筆就說不出當時判了什麼）',
    flipped.original, 'judged_stood_down');
  check('🔴 結果變 pending，不是 null（null 會讓它從當日計數裡消失）',
    flipped.result, 'pending');
  check('🔴 **不捏造進場時間** —— enteredAt 整個欄位不存在',
    flipped.hasEnteredAt, false);
  check('🔴 徽章跟著翻（不得一邊說判定不成立、一邊問交易結果）',
    flipped.badge, '判定成立');
  check('headline 也跟著翻', /已進場/.test(flipped.headline), true);
  check('🔴 翻完「這筆的結果」那一格長出來了', flipped.resultCell, true);
  check('🔴 而且頁面說得出判定改過', flipped.says, '當時判定不成立 · 後來進場');
  check('還收得回來（按錯不是不可逆的）', flipped.btn, '其實沒進場');

  // ── 收回去：欄位要**消失**，不是留一個空值 ──
  const undone = await page.evaluate((ts) => {
    document.getElementById('sdLaterEntryBtn').click();
    const rec = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0];
    return {
      tag: rec.outcomeTag,
      hasOriginal: 'originalOutcomeTag' in rec,
      result: rec.tradeResult,
      says: document.getElementById('sdLaterEntryQ').textContent.trim(),
      resultCell: !document.getElementById('sdBackfillCell').hidden,
    };
  }, stood.ts);
  check('收回去之後判定回到不成立', undone.tag, 'judged_stood_down');
  check('🔴 originalOutcomeTag **整個欄位消失**（留空值的話畫面會繼續說改過）',
    undone.hasOriginal, false);
  check('結果推導回 no_entry', undone.result, 'no_entry');
  check('那一格回到問句', undone.says, '後來還是進場了？');
  check('「這筆的結果」又收起來了', undone.resultCell, false);

  // ── 填了結果之後：收回的路關起來，但**那句話要留著** ──
  const filled = await page.evaluate((ts) => {
    document.getElementById('sdLaterEntryBtn').click();          // 再翻過去
    const chip = document.querySelector('#sdBackfillChips [data-trade-result="profit_taken"]');
    // 🔴 晶片不在就**回報它不在**，不要拋。反向驗證破壞①（讓結果晶片
    //    等進場時間）會讓這一格整個不出現 —— 第一版直接 `chip.click()`，
    //    於是整支 harness 在這裡炸掉，那一輪的失敗數變成不可信，
    //    而「結果晶片不等這一題」那條守門一條都沒跑。
    //    ⚠️ 這是本 session **第三次**同一類坑，而且規則是我幾小時前自己
    //    寫進 PLAYBOOK 的 —— 「記得小心」顯然不是一個有效的控制。
    if(!chip) return { noChip: true };
    chip.click();                                                 // 填結果
    return {
      noChip: false,
      result: JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0].tradeResult,
      cellShown: !document.getElementById('sdLaterEntryCell').hidden,
      // 🔴 **收起來的那一格裡的字不算「說得出」。** 破壞⑥（填完結果整格
      //    收起來）讓「仍然顯示」紅了，而這一條**照樣綠** —— 因為
      //    `renderLaterEntry()` 在 `cell.hidden` 時提早 return，
      //    `sdLaterEntryQ` 還留著上一次算出來的那句話，`textContent` 讀得到。
      //    綠得對、理由錯：一個藏起來的元素說不出任何話。
      //    所以讀之前先問整格看不看得見。
      says: document.getElementById('sdLaterEntryCell').hidden
        ? '(整格收起來了)'
        : document.getElementById('sdLaterEntryQ').textContent.trim(),
      btnHidden: document.getElementById('sdLaterEntryBtn').hidden,
    };
  }, stood.ts);
  check('🔴 前提：結果晶片在（不在的話下面四條驗不到東西）', filled.noChip, false);
  check('結果填進去了', filled.result, 'profit_taken');
  check('🔴 填了結果之後那一格**仍然顯示**（資料裡記著，螢幕上就不准消失）',
    filled.cellShown, true);
  check('🔴 而且仍然說得出判定改過', filled.says, '當時判定不成立 · 後來進場');
  check('🔴 但收回的按鈕收起來了（已經有結果了）', filled.btnHidden, true);

  // ── 統計列要跟著動：幽靈「判定不成立」不得留在那裡 ──
  // ── 「大概幾點進的」—— 問一句，而且可略過 ──
  //
  // founder 2026-10-12：要問。規格 §2 的紅線沒變：**不知道的人仍然是一下
  // 點完** —— 所以這一組守的是「翻判定那一下不等這一題」＋「略過就沒有
  // 這個欄位」＋「兩個邊界都擋」＋「這個數字標得出自己是回想來的」。
  const et = await page.evaluate(() => {
    // 回到還在等結果的狀態（上面那一段已經填了 profit_taken）
    const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'));
    all[0].tradeResult = 'pending';
    delete all[0].enteredAt;
    delete all[0].enteredAtSource;
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(all));
    window.openSessionDetail(all[0].ts);
    const out = { asks: !document.getElementById('sdEntryTimeRow').hidden };
    // 結果晶片在這一題還沒答的時候就已經在了 —— 一下點完那條路沒被卡住。
    out.resultCellReady = !document.getElementById('sdBackfillCell').hidden;
    out.waitedCell = !document.getElementById('sdFactWaitedCell').hidden;
    return out;
  });
  check('🔴 翻完之後會問「大概幾點進的」', et.asks, true);
  check('🔴 而且結果晶片不等這一題（一下點完那條路沒被卡住）',
    et.resultCellReady, true);
  check('🔴 還沒答之前「等待」整格不存在（不印 0:00）', et.waitedCell, false);

  // 兩個邊界：不得早於判定、不得是未來
  const bounds = await page.evaluate((ts) => {
    const set = (v) => { document.getElementById('sdEntryTime').value = v; };
    const click = () => document.getElementById('sdEntryTimeSave').click();
    const note = () => document.getElementById('sdEntryTimeNote').textContent.trim();
    const stored = () => 'enteredAt' in JSON.parse(
      localStorage.getItem('tenki.alert.outcomes.v1'))[0];
    const d = new Date(ts);
    const hh = (n) => String(n).padStart(2, '0');
    const out = {};
    // 判定時刻的前一分鐘
    const before = new Date(ts - 60e3);
    set(hh(before.getHours()) + ':' + hh(before.getMinutes()));
    click();
    out.beforeNote = note(); out.beforeWrote = stored();
    // 23:59 —— 判定釘在當天 13:00（見上方 `pinned`），所以當天的 23:59
    // **保證**還沒到。⚠️ 這句話以前是靠 `Date.now()` 碰運氣成立的。
    set('23:59'); click();
    out.futureNote = note(); out.futureWrote = stored();
    // 看不懂的
    set(''); click();
    out.badNote = note(); out.badWrote = stored();
    void d;
    return out;
  }, stood.ts);
  check('🔴 比判定還早的時間不收，而且說得出為什麼',
    bounds.beforeNote, '這比判定的時候還早');
  check('🔴 而且真的沒寫進去', bounds.beforeWrote, false);
  // ⚠️ 這兩條是走 UI 的「未來」探針。它們能成立是因為上面把頁面端的
  //    `Date.now` 釘在當天 14:00（main 的修法）—— 沒有那個釘法，
  //    這兩條在每天開頭的半小時內會整組翻掉。
  check('🔴 還沒到的時間不收（還沒發生的不是紀錄）',
    bounds.futureNote, '這個時間還沒到');
  check('🔴 而且真的沒寫進去', bounds.futureWrote, false);
  check('看不懂的時間不收', bounds.badNote, '看不懂這個時間');
  check('🔴 而且真的沒寫進去', bounds.badWrote, false);

  // 🔴 同一條規則**再用純函式問一次**，把 `now` 當參數注入。
  //    上面那兩條走 UI、靠頁面端的時鐘釘法成立；這兩條完全不碰時鐘，
  //    所以就算哪天有人拆了那個釘法，規則本身仍然有人守。
  const futureRule = await page.evaluate(() => {
    const OUT = window.TENKI_OUTCOME;
    const base = Date.UTC(2026, 0, 15, 12, 0, 0);
    const rec = { ts: base, outcomeTag: 'judged_entered' };
    const hh = (n) => String(n).padStart(2, '0');
    const later = new Date(base + 3600e3);
    const hhmm = hh(later.getHours()) + ':' + hh(later.getMinutes());
    return {
      rejected: OUT.entryTimeFrom(rec, hhmm, base),
      accepted: OUT.entryTimeFrom(rec, hhmm, base + 2 * 3600e3),
    };
  });
  check('🔴 還沒到的時間不收（now 釘死，不吃 harness 幾點跑）',
    futureRule.rejected.reason, 'future');
  // 🔴 活性：同一個時間，把 now 往後推就收得進去。
  //    少了這一條，「永遠拒絕」也能讓上一條綠。
  check('🔴 而 now 往後推之後同一個時間就收（上一條不是永遠拒絕）',
    futureRule.accepted.ok, true);

  // 答得出來：欄位 + 來源標記 + 等待那一格
  const answered = await page.evaluate((ts) => {
    const d = new Date(ts + 30 * 60e3);   // 判定後 30 分鐘
    const hh = (n) => String(n).padStart(2, '0');
    document.getElementById('sdEntryTime').value = hh(d.getHours()) + ':' + hh(d.getMinutes());
    document.getElementById('sdEntryTimeSave').click();
    const rec = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0];
    return {
      source: rec.enteredAtSource,
      hasAt: typeof rec.enteredAt === 'number',
      waited: document.getElementById('sdFactWaited').textContent.trim(),
      waitedCell: !document.getElementById('sdFactWaitedCell').hidden,
      asksAgain: !document.getElementById('sdEntryTimeRow').hidden,
    };
  }, stood.ts);
  check('進場時間寫進去了', answered.hasAt, true);
  check('🔴 標得出這個數字是**使用者回想的**（不是 App 量到的）',
    answered.source, 'reported');
  // 🔴 「約 30 分」而不是「30:00」—— 使用者答的是 `HH:MM`，
  //    印成 m:ss 就是在宣稱一個他從來沒給過的精度。
  //    這一條原本寫 '30:00'，實際跑出 '29:22'（判定時刻的秒數零頭）——
  //    錯的不是斷言，是那一格。
  check('🔴 等待那一格長出來，而且印到**分**不是秒', answered.waited, '約 30 分');
  check('等待那一格顯示', answered.waitedCell, true);
  check('答過了就不再問', answered.asksAgain, false);

  // 🔴 收回「後來我進場了」之後，進場時間必須跟著消失 ——
  //    留著的話這筆紀錄會同時說「我沒進場」跟「我 10:28 進場」。
  const afterUndo = await page.evaluate((ts) => {
    document.getElementById('sdLaterEntryBtn').click();   // 其實沒進場
    const rec = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0];
    return {
      tag: rec.outcomeTag,
      hasAt: 'enteredAt' in rec,
      hasSource: 'enteredAtSource' in rec,
      waitedCell: !document.getElementById('sdFactWaitedCell').hidden,
    };
  }, stood.ts);
  check('收回之後判定回到不成立', afterUndo.tag, 'judged_stood_down');
  check('🔴 進場時間整個欄位跟著消失（不得同時說沒進場又說幾點進場）',
    afterUndo.hasAt, false);
  check('🔴 來源標記也跟著消失', afterUndo.hasSource, false);
  check('等待那一格也收起來', afterUndo.waitedCell, false);

  // 🔴 補記的紀錄**不問** —— 判定時刻本身只知道哪一天，等待算不出來，
  //    問到了也只是多騷擾一次。
  const dayPrec = await page.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'));
    all[0].outcomeTag = 'judged_entered';
    all[0].originalOutcomeTag = 'judged_stood_down';
    all[0].tradeResult = 'pending';
    all[0].tsPrecision = 'day';
    all[0].source = 'backfill';
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(all));
    window.openSessionDetail(all[0].ts);
    return {
      asks: !document.getElementById('sdEntryTimeRow').hidden,
      laterCell: !document.getElementById('sdLaterEntryCell').hidden,
    };
  });
  check('🔴 只知道哪一天的紀錄不問進場時間（等待的另一端不存在）',
    dayPrec.asks, false);
  check('但「當時判定不成立 · 後來進場」那句話照舊留著', dayPrec.laterCell, true);

  // ⚠️ 上面那幾段把這一筆翻來翻去（還加了 tsPrecision/source），
  //    而下面那三條統計斷言要的是「翻過判定、結果已填」那個狀態。
  //    **明確地把它放回那個狀態**，不要指望上一段剛好留對 ——
  //    共用 fixture 被前一段改掉是這支 harness 已經踩過的坑。
  await page.evaluate(() => {
    window.closeSessionDetail();
    const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'));
    all[0].outcomeTag = 'judged_entered';
    all[0].originalOutcomeTag = 'judged_stood_down';
    all[0].tradeResult = 'profit_taken';
    delete all[0].tsPrecision;
    delete all[0].source;
    delete all[0].enteredAt;
    delete all[0].enteredAtSource;
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(all));
    window.goTab('today'); window.goTab('session');
  });
  await page.waitForTimeout(800);   // countUpEl 跑 550ms
  const stats = await page.evaluate(() => {
    const txt = (id) => {
      const el = document.getElementById(id);
      return el ? el.textContent.trim() : '(缺這一格)';
    };
    return { count: txt('statCount'), stood: txt('statStoodDown'), filled: txt('statResultFilled') };
  });
  check('🔴 還是一筆決策（算一筆，不是兩筆 —— founder 2026-10-12 裁決）',
    stats.count, '1');
  check('🔴 判定不成立那一格回到 0（幽靈不得留在統計上）', stats.stood, '0');
  check('🔴 結果已填 1/1', stats.filled, '1/1');

  await page.close();
}

// ═════════════════════════════════════════════════
// 🔴 founder 2026-10-15 的截圖上兩件「畫面知道、但沒說」
//
// ① 一筆「未判定」印著 **41:20**，而旁邊寫著「上限 30:00」。
//    iOS 凍住背景的 `setInterval` → 回來才收束 → `elapsed` 已經超過上限，
//    而那個數字量到的是「他隔多久才開 App」，不是「他考慮了多久」。
// ② 清單時間看起來亂序（19:49 → 09:44 → 21:19 → 21:45 → 11:19）。
//    排序沒壞（`ts` 降冪），壞的是標籤：非補記的紀錄只印 `HH:MM`，
//    **日期就在 `ts` 裡，畫面只是沒說。**
// ═════════════════════════════════════════════════
{
  console.log('\n── 畫面知道但沒說：上限用時 + 跨日日期 ──');
  const page = await openV3(844);

  const CEIL = 30 * 60;
  const now = Date.now();
  const mk = (over) => ({
    ts: now - 2 * 3600e3, symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
    outcomeTag: 'abandoned_no_judgment', tradeResult: null,
    durationSec: over, marks: 0, events: [], reachedReadiness: null,
  });
  const seed = (recs) => page.evaluate((rs) => {
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(rs));
    window.goTab('today'); window.goTab('session');
  }, recs);

  // ── ① 舊紀錄（沒有 endedBy）也要被認出來 —— 推導，不改寫 store ──
  const legacy = await seed([mk(41 * 60 + 20)]).then(() => page.evaluate((ts) => {
    const cell = (r) => [...r.querySelectorAll('.meta span:not(.sep)')].map((n) => n.textContent);
    const row = document.querySelector('#sessionList .session-item');
    window.openSessionDetail(ts);
    return {
      listDur: cell(row)[2],
      factDur: document.getElementById('sdFactDur').textContent.trim(),
      sub: document.getElementById('sdSubtitle').textContent.trim(),
      segHidden: document.getElementById('sdSegCard').hidden,
      // store 一個位元組都不准被改寫
      stored: JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'))[0].durationSec,
    };
  }, now - 2 * 3600e3));
  check('🔴 超過上限的舊紀錄印「超過 30:00」，不印 41:20', legacy.listDur, '超過 30:00');
  check('🔴 也不印「—」（那會把我們真的知道的那件事一起丟掉）',
    legacy.listDur === '—', false);
  check('詳情那一格同一句話', legacy.factDur, '超過 30:00');
  check('🔴 副標不得印「補記」（它從來沒被補記過）', /補記/.test(legacy.sub), false);
  check('副標說得出它是未判定', /超過 30:00 未判定/.test(legacy.sub), true);
  check('節奏卡片不出現（它整張都是從用時推導的）', legacy.segHidden, true);
  check('🔴 **推導，不改寫 store** —— 舊紀錄原值原封不動', legacy.stored, 41 * 60 + 20);

  // 🔴 **寫入端產生的那個形狀也要驗。** 上面幾條餵的都是**舊**紀錄
  //    （`durationSec` 裡有數字、沒有 `endedBy`），而新寫進去的長相相反：
  //    `durationSec: null` + `endedBy: 'ceiling'`。只驗舊形狀的話，
  //    寫入端改壞了這裡一聲都不吭。
  //    ⚠️ 誠實說清楚這條驗的是**讀端對新形狀的處理**；真的跑滿 30 分鐘的
  //    寫入路徑在 harness 裡跑不動，`endedBy` 那一欄是靠推導以外的保險。
  const fresh = await seed([{
    ...mk(null), endedBy: 'ceiling', durationSec: null,
  }]).then(() => page.evaluate((ts) => {
    window.openSessionDetail(ts);
    const row = document.querySelector('#sessionList .session-item');
    return {
      listDur: [...row.querySelectorAll('.meta span:not(.sep)')].map((n) => n.textContent)[2],
      sub: document.getElementById('sdSubtitle').textContent.trim(),
      segHidden: document.getElementById('sdSegCard').hidden,
    };
  }, now - 2 * 3600e3));
  check('🔴 新形狀（durationSec:null + endedBy）也印「超過 30:00」',
    fresh.listDur, '超過 30:00');
  check('新形狀的副標一樣說得出未判定', /超過 30:00 未判定/.test(fresh.sub), true);
  check('新形狀也不畫節奏卡片', fresh.segHidden, true);

  // ── 剛好等於上限不算超過（邊界）──
  const atCeil = await seed([mk(CEIL)]).then(() => page.evaluate(() => {
    const row = document.querySelector('#sessionList .session-item');
    return [...row.querySelectorAll('.meta span:not(.sep)')].map((n) => n.textContent)[2];
  }));
  check('🔴 剛好 30:00 不算超過（印 30:00，不印「超過」）', atCeil, '30:00');

  // ── 判定成立的紀錄就算用時很長也不得被當成上限收的 ──
  const longEntered = await seed([{
    ...mk(50 * 60), outcomeTag: 'judged_entered', tradeResult: 'pending',
  }]).then(() => page.evaluate(() => {
    const row = document.querySelector('#sessionList .session-item');
    return [...row.querySelectorAll('.meta span:not(.sep)')].map((n) => n.textContent)[2];
  }));
  check('🔴 只認「未判定」那一條路（判定成立的長紀錄照印原值）',
    longEntered, '50:00');

  // ── ② 跨日：不是今天就把日期印出來 ──
  const days = await page.evaluate((base) => {
    const mkAt = (ts, dur) => ({
      ts, symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
      outcomeTag: 'judged_stood_down', tradeResult: 'no_entry',
      durationSec: dur, marks: 0, events: [], reachedReadiness: null,
    });
    const today = new Date(base);
    today.setHours(9, 44, 0, 0);
    const older = new Date(base);
    older.setDate(older.getDate() - 2);
    older.setHours(21, 19, 0, 0);
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([
      mkAt(today.getTime(), 73), mkAt(older.getTime(), 314),
    ]));
    window.goTab('today'); window.goTab('session');
    const rows = [...document.querySelectorAll('#sessionList .session-item')];
    const when = (r) => [...r.querySelectorAll('.meta span:not(.sep)')].map((n) => n.textContent)[0];
    return {
      today: when(rows[0]),
      older: when(rows[1]),
      expectOlder: (older.getMonth() + 1) + '/' + older.getDate() + ' 21:19',
    };
  }, now);
  check('🔴 今天的紀錄只印時刻（不要每一列都掛一個今天的日期）', days.today, '09:44');
  check('🔴 不是今天的就把日期印出來（清單才不會看起來像排錯）',
    days.older, days.expectOlder);

  // ── ④ 寫端：離開超過上限就不累加（founder 2026-10-27 的 4922:05）──
  // 🔴 這一條走的是**真正出事的那條路徑**：App 被 iOS 清出記憶體（`hiddenAtMs`
  //    留在標記裡沒被結算），三天後重開 → `resumeActiveDecision()` 補記那一段。
  //    先前這裡無條件 `sess.awayMs += now - m.hiddenAtMs`，於是三天變成「離開時長」。
  //    ⚠️ 收束頁那幾條（preview-strip-color）只驗**讀端**（fixture 直接給
  //    `awayUnbounded`）—— 把上限拿掉它們一條都不會紅。寫端要自己有人守。
  {
    const ap = await openV3(700);
    const tid = await ap.evaluate(() => Object.keys(TEMPLATES)[0]);
    const THREE_DAYS = 3 * 24 * 3600 * 1000;
    const t0 = Date.now() - THREE_DAYS;
    await ap.addInitScript((snap) => {
      localStorage.setItem('tenki.v6.activeDecision.v1', JSON.stringify(snap));
      localStorage.setItem('tenki.alert.outcomes.v1', '[]');
    }, {
      templateId: tid, startedAtMs: t0, expiresAtMs: t0 + 60e3,
      watch: true, symbol: 'ES1!', events: [],
      awayCount: 0, awayMs: 0, hiddenAtMs: t0 + 5e3,
    });
    await ap.reload({ waitUntil: 'load' });
    await ap.waitForTimeout(1500);
    const rec = await ap.evaluate(() => {
      const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1') || '[]');
      return all[all.length - 1] || null;
    });
    checkTruthy('🔴 接回來就被上限收掉，而且真的寫了一筆（不是憑空消失）', !!rec);
    const r = rec || {};
    // 次數是真的 —— 他**確實**離開了，那件事不該被抹掉。
    check('🔴 離開次數照記（上限管的是時長，不是次數）', r.awayCount, 1);
    check('🔴 超過上限的那段不累加進 awayMs（4922:05 的成因）', r.awayMs, 0);
    check('🔴 而且明說「時長不可知」，不是沉默地寫 0', r.awayUnbounded, true);
    // 🔴 不得夾到上限充數 —— 那會變成「他離開了剛好 30:00」的謊。
    check('🔴 不是夾到 30:00，是根本不寫', r.awayMs >= 30 * 60 * 1000, false);
    // 順便把既有行為一起釘住：上限收的那一筆不寫 elapsed。
    check('上限收的那一筆 durationSec 仍是 null', r.durationSec, null);
    await ap.close();
  }

  // ── ③ 紀錄要說得出自己**什麼時候發生**，不是什麼時候被寫下來 ──
  // founder 2026-10-27 的截圖：最上面那筆印 08:47，而那是他重開 App 的時刻。
  // `ts` 是收掉的那一刻（而且是這筆的 id），`startedAt` 才是起點。
  const occ = await page.evaluate((base) => {
    const mkAt = (ts, startedAt) => ({
      ts, startedAt, symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
      outcomeTag: 'abandoned_no_judgment', tradeResult: 'no_entry',
      durationSec: null, endedBy: 'ceiling', marks: 0, events: [], reachedReadiness: null,
    });
    // 兩天前起跑、剛剛才被收掉 —— 就是被 iOS 清掉記憶體那一筆的形狀。
    const started = new Date(base);
    started.setDate(started.getDate() - 2);
    started.setHours(20, 58, 0, 0);
    // 另一筆：昨天起跑、昨天收掉（它應該排在上面那筆**下面**）。
    const y = new Date(base);
    y.setDate(y.getDate() - 1);
    y.setHours(14, 23, 0, 0);
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([
      mkAt(base, started.getTime()),            // 收掉＝現在，起跑＝兩天前
      mkAt(y.getTime(), y.getTime()),           // 兩者同一天
    ]));
    window.goTab('today'); window.goTab('session');
    const rows = [...document.querySelectorAll('#sessionList .session-item')];
    const when = (r) => [...r.querySelectorAll('.meta span:not(.sep)')].map((n) => n.textContent)[0];
    return {
      first: when(rows[0]), second: when(rows[1]),
      expectStarted: (started.getMonth() + 1) + '/' + started.getDate() + ' 20:58',
      expectY: (y.getMonth() + 1) + '/' + y.getDate() + ' 14:23',
    };
  }, now);
  // ⚠️ **順序**：A 的 `ts` 最新（今天收掉）但 `startedAt` 最舊（兩天前起跑），
  //    B 兩者都是昨天。依 `ts` 排 → A 在上；依 `occurredAt` 排 → **B 在上**。
  //    所以「B 在上」正是這支排序有沒有換尺的分水嶺。
  //    🔴 第一版我把期待值寫反了 —— 那等於**斷言壞掉的行為**，而且會全綠。
  check('🔴 排序走 occurredAt：ts 最新、但起跑最早的那筆排在下面',
    occ.first, occ.expectY);
  // 🔴 這一條要是紅的，畫面就是在宣稱一件它不知道的事：
  //    A 印的必須是兩天前的起跑時刻，不是今天這個「被寫下來」的時刻。
  check('🔴 印的是決策**發生**的時刻（startedAt），不是被寫下來的時刻（ts）',
    occ.second, occ.expectStarted);

  // 舊紀錄沒有 startedAt → 退回 ts，行為必須逐位元組不變。
  const legacyOcc = await page.evaluate((base) => {
    const t = new Date(base); t.setDate(t.getDate() - 3); t.setHours(11, 19, 0, 0);
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([{
      ts: t.getTime(), symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
      outcomeTag: 'judged_stood_down', tradeResult: 'no_entry',
      durationSec: 90, marks: 0, events: [], reachedReadiness: null,
    }]));
    window.goTab('today'); window.goTab('session');
    const row = document.querySelector('#sessionList .session-item');
    return {
      got: [...row.querySelectorAll('.meta span:not(.sep)')].map((n) => n.textContent)[0],
      want: (t.getMonth() + 1) + '/' + t.getDate() + ' 11:19',
    };
  }, now);
  check('🔴 沒有 startedAt 的舊紀錄退回 ts（行為不變）', legacyOcc.got, legacyOcc.want);

  // 🔴 補記那一支**不受影響**：它只知道哪一天，印日期、不得印時刻。
  const bf = await page.evaluate(() => {
    localStorage.setItem('tenki.alert.outcomes.v1', '[]');
    window.openBackfill();
    document.getElementById('bfDate').value = '2026-10-08';
    window.bfPickJudge('stood_down');
    window.bfSave();
    const row = document.querySelector('#sessionList .session-item');
    return [...row.querySelectorAll('.meta span:not(.sep)')].map((n) => n.textContent)[0];
  });
  check('🔴 補記那一支照舊只印日期（它沒有時刻可印）', /^\d+\/\d+$/.test(bf), true);

  await page.close();
}

// ═════════════════════════════════════════════════
// 🔴 今日節奏列 —— 獲利保護模式那一天唯一會說話的那一行
//
// `resolveDayCadence()` 七態從 2026-10-27 就算對了，但它只有兩個消費端：
// 抵達面板的 `entryCadence` 與快訊收摺清單。而「持有 Runner、整天什麼都不做」
// 那一天按定義**不會有新快訊通過收摺** —— 於是方法論裡最難守的那一天，
// 今日面一句話都沒有（`docs/research/MANCINI-FLOW-2026-12.md` §4.1）。
//
// 這一組守三件事：
//  (a) 七個狀態各印各的話，**逐字**（文案的正本在 domain，這裡不得有第二份）。
//  (b) 不該出現的時候整列不在（fresh／只有略過／只有 no_entry）。
//  (c) 它**沒有被蓋住**。這一條是用實測換來的：插進 `.snap` 會把後面每一個
//      nth-child 往後推一格，而入場動畫的 `translateY(20px)` 於是留在這一列上，
//      `.snap-track` 蓋掉它下緣 12px —— 四條 nth-child 規則一條都沒紅。
// ═════════════════════════════════════════════════
{
  console.log('\n── 今日節奏列：七態、逐字、不得被蓋住 ──');
  const page = await openV3(844);

  const REC = { symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert',
    outcomeTag: 'judged_entered', durationSec: 9, marks: 0, events: [], reachedReadiness: null };
  // 種紀錄 → 切出去再切回來（`renderHeroReading()` 是今日面的重算入口）→ 讀那一列。
  const show = (recs) => page.evaluate(async (payload) => {
    const now = Date.now();
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(
      payload.map((r) => Object.assign({}, r, { ts: now - r.agoSec * 1000 }))));
    window.goTab('session'); window.goTab('today');
    await new Promise((r) => setTimeout(r, 60));
    const row = document.getElementById('dayCadence');
    const txt = document.getElementById('dayCadenceText');
    return { hidden: !row || row.hidden, text: txt ? txt.textContent : null,
      color: txt ? getComputedStyle(txt).color : null };
  }, recs);

  // ── (b) 不該出現的三種 ──
  check('🔴 今天什麼都沒有：整列不在', (await show([])).hidden, true);
  check('🔴 只有略過：整列不在（略過不消耗節奏）',
    (await show([{ agoSec: 100, symbol: 'ES1!', outcomeTag: 'alert_dismissed' }])).hidden, true);
  check('🔴 只有「不成立·我不做」：整列不在（紀律不是交易）',
    (await show([Object.assign({}, REC, { agoSec: 100, tradeResult: 'no_entry' })])).hidden, true);

  // ── (a) 七態逐字 ──
  const WIN = (runnerOutcome) => [Object.assign({}, REC,
    { agoSec: 100, tradeResult: 'profit_taken' }, runnerOutcome ? { runnerOutcome } : {})];
  const cases = [
    ['stop_after_win', WIN(null), '今天第 1 筆 · 上一筆達到目標'],
    ['holding_runner', WIN('still_running'), '今天第 1 筆 · runner 還在跑'],
    ['runner_stopped', WIN('structure_failed'), '今天第 1 筆 · runner 結構失效才出'],
    ['second_chance', [Object.assign({}, REC, { agoSec: 100, tradeResult: 'stopped_out' })],
      '今天第 1 筆 · 已收束'],
    ['circuit_break', [Object.assign({}, REC, { agoSec: 200, tradeResult: 'stopped_out' }),
      Object.assign({}, REC, { agoSec: 100, tradeResult: 'stopped_out' })],
      '今天 2 筆 · 兩筆都觸及保護價'],
    ['day_complete', [Object.assign({}, REC, { agoSec: 200, tradeResult: 'profit_taken' }),
      Object.assign({}, REC, { agoSec: 100, tradeResult: 'stopped_out' })],
      '今天已完成 2 筆'],
  ];
  for (const [name, recs, want] of cases) {
    const got = await show(recs);
    check(`🔴 ${name} 逐字`, got.text, want);
    check(`${name} 是中性色（不得穿帶位色）`, got.color, 'rgb(177, 188, 206)');
  }

  // 🔴 `cut_early` 落在**鎖住**那一側 —— 他自己砍掉的 runner 不得被說成
  //    「結構失效才出」。那個差別就是 day-cadence.ts 註解裡的綠轉紅入口。
  check('🔴 自己砍掉的 runner 退回 stop_after_win，不得講成結構失效',
    (await show(WIN('cut_early'))).text, '今天第 1 筆 · 上一筆達到目標');
  // 🔴 `trailed_out`（2026-12-17 新增的第五顆）停在**同一側**，而且是比較難的
  //    那一格：確實有一個停損把他帶出場，所以它看起來最像 `structure_failed`，
  //    但那個停損的位置是他自己挪上去的。升級它＝在方法說「坐著別動」的
  //    那一天放開快訊收摺。這一條是它唯一真正會壞的地方。
  check('🔴 移動停利出場停在鎖住那一側（不得被讀成結構失效）',
    (await show(WIN('trailed_out'))).text, '今天第 1 筆 · 上一筆達到目標');
  check('🔴 而且那一句裡不得出現「結構」或 runner（它不是 runner 狀態那兩句）',
    /結構|runner/.test((await show(WIN('trailed_out'))).text), false);
  check('🔴 沒答 runner 的那一筆也退回 stop_after_win（absence 不是值）',
    (await show(WIN(null))).text, '今天第 1 筆 · 上一筆達到目標');

  await page.close();
}

{
  console.log('\n── 今日節奏列：最長形不得被蓋住、不得換行 ──');
  // 最長形＝`runner_stopped`（「今天第 1 筆 · runner 結構失效才出」，混中英最寬）。
  // ⚠️ 入場動畫是 1.0s 延遲 + 0.6s —— 幾何要等它落定才量，不然量到的是
  //    translateY(20px) 那一格（這一條就是這樣被抓到的）。
  for (const width of [320, 390]) {
    const page = await openV3(844, { width });
    await page.evaluate(() => {
      const now = Date.now();
      localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([{
        symbol: 'ES1!', templateId: 'MANCINI_FBD', source: 'alert', outcomeTag: 'judged_entered',
        durationSec: 9, marks: 0, events: [], reachedReadiness: null,
        ts: now - 100e3, tradeResult: 'profit_taken', runnerOutcome: 'structure_failed' }]));
      window.goTab('session'); window.goTab('today');
    });
    await page.waitForTimeout(2200);
    const geo = await page.evaluate(() => {
      const row = document.getElementById('dayCadence');
      const txt = document.getElementById('dayCadenceText');
      const track = document.querySelector('#today-screen .snap-track');
      const r = row.getBoundingClientRect();
      const tr = txt.getBoundingClientRect();
      const hit = document.elementFromPoint(tr.left + tr.width / 2, tr.top + tr.height / 2);
      return {
        lines: txt.getClientRects().length,
        overflowX: row.scrollWidth > row.clientWidth,
        pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        covered: !(hit === txt || txt.contains(hit)),
        hit: hit ? hit.tagName + '.' + String(hit.className).split(' ')[0] : null,
        gapToTrack: Math.round(track.getBoundingClientRect().top - r.bottom),
        transform: getComputedStyle(row).transform,
      };
    });
    check(`🔴 ${width}px 最長形只有 1 行`, geo.lines, 1);
    check(`${width}px 不得橫向溢出`, geo.overflowX, false);
    check(`${width}px 整頁不得橫向溢出`, geo.pageOverflow, false);
    check(`🔴 ${width}px 文字沒有被蓋住（實際命中 ${geo.hit}）`, geo.covered, false);
    check(`🔴 ${width}px 入場動畫落定後不得殘留位移`, geo.transform, 'matrix(1, 0, 0, 1, 0, 0)');
    checkTruthy(`${width}px 與輪播之間留著 flex gap（實際 ${geo.gapToTrack}px）`,
      geo.gapToTrack >= 6);

    // 🔴 插進 `.snap` 會把 nth-child 全部往後推一格。實測 `.snap-dots` 從 1.45s
    //    掉到 0s（圓點比卡片還早出現）而四條 nth-child 規則一條都沒紅 ——
    //    所以現在用 class 釘住，這一條守住它不再漂走。
    const delays = await page.evaluate(() => {
      const d = (sel) => getComputedStyle(document.querySelector('#today-screen ' + sel)).animationDelay;
      return { coach: d('.coach-card'), cadence: d('.day-cadence'), track: d('.snap-track'),
        note: d('.vitals-demo-note'), dots: d('.snap-dots') };
    });
    check(`🔴 ${width}px 入場節奏沒有被這一列往後推`, delays,
      { coach: '1s', cadence: '1s', track: '1.15s', note: '1.3s', dots: '1.45s' });
    await page.close();
  }
}

{
  console.log('\n── 今日節奏列：同一頁判定完就更新，不必切分頁 ──');
  // 🔴 `endDecision` 先 `saveV6Outcome` 才 `setState('complete')`，而使用者就停在
  //    今日面 —— 不在 setState 重算，那一行要等他切出去再切回來才會出現。
  const page = await openV3(844, { discipline: true, lastTemplate: 'MANCINI_FBD' });
  check('守望模式真的開著', await page.evaluate(() => !!(window.watchMode && window.watchMode())), true);
  const before = await page.evaluate(() => document.getElementById('dayCadence').hidden);
  check('判定之前：整列不在', before, true);
  await page.evaluate(() => { window.setState('ready'); window.setState('running'); });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.judgeWatch('entered'));
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => ({
    hidden: document.getElementById('dayCadence').hidden,
    text: document.getElementById('dayCadenceText').textContent,
    tab: document.querySelector('.screen.active').id,
  }));
  check('🔴 判定之後同一頁就印出來了（沒有切過分頁）', after.hidden, false);
  check('🔴 而且印的是 pending 那一格的話', after.text, '今天第 1 筆 · 已收束');
  check('全程停在今日面', after.tab, 'today-screen');
  await page.close();
}

await browser.close();
server.close();
console.log(failed === 0 ? '\n🟢 全綠' : `\n🔴 ${failed} 條失敗`);
process.exit(failed === 0 ? 0 : 1);
