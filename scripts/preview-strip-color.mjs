/**
 * preview-strip-color.mjs — 迴歸驗證：momentum strip 的顏色必須與紀律完成率一致。
 *
 * 為什麼需要這支：`apps/preview/**` 是 CI 盲區（PLAYBOOK §3），而「條紋顏色」這種
 * 錯誤語法檢查抓不到、只有人眼在手機上看得出來。
 *
 * 2026-08-07 founder 實走查出的實例：結構守望（#219）把 outcomeTag 改名成
 * judged_entered / judged_stood_down / abandoned_no_judgment 之後，`segColor()`
 * 仍在逐一比對舊名，於是 `judged_entered` 掉進 else 分支被畫成 strain 橘
 * (#C2703D) —— 同一筆決策，條紋說「破戒」而正上方的完成率說 100%。
 *
 * 反向驗證過：把 segColor() 改回舊版，本 harness 會失敗並回報 rgb(194,112,61)。
 *
 * 2026-08-09 起也守模板選單的終端機排版與兩條內容紅線（MODE_2 不上畫面、不推薦）。
 * ⚠️ 那次改版把 `.tpl-card` 改名成 `.tpl-row`，本 harness 的選擇器當場失效 ——
 * ⚠️ 那時候 preview harness 沒有進 verify.sh（Playwright 路徑是容器限定），所以它
 * 不會自己喊痛。**2026-08-19 起這支已經進 CI 與 verify.sh**（見 ci.yml 的 preview job）——
 * 但選擇器失效仍然是靜默的，改 preview 的 class 名時還是要一併 grep scripts/*.mjs。
 *
 * 走法：模擬快訊 → 進入決策 → 選 FBD → 立刻「成立 · 我進場了」→ 讀收束頁條紋。
 * Run:  node scripts/preview-strip-color.mjs
 * Exit: 0 = 全綠，1 = 有失敗。
 */
// Playwright 從共用 resolver 拿：CI 走 node_modules、容器退回全域安裝。
// 這一行原本是寫死的 /opt/node22/... 絕對路徑 —— 那就是 harness 進不了 CI 的原因。
import { getChromium, checkFontCanary } from './lib/playwright.mjs';
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

// top-level await：ESM 可以，且必須在任何 chromium.* 之前解析完。
const chromium = await getChromium();

const repoRoot = resolve(new URL('..', import.meta.url).pathname);

const MIME = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};

const server = http.createServer((req, res) => {
  let clean = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
  // ⚠️ 這幾條 rewrite 正式站是 vercel.json 在做，本地伺服器要自己補，
  // 而且要**照抄**（含 `(.*)` 那一條），不能只補剛好被斷言用到的路徑。
  //
  // 犯過兩次，都是靜默 404：
  // 1. 少了 `/preview/*` → decision-alert.html 載的 readiness-scan.js /
  //    decision-outcome.js 一直 404，頁面看起來照樣正常（那些模組當時沒被斷言
  //    用到），直到 decision-alert.js 改成硬相依 window.TENKI_OUTCOME 才爆出來。
  // 2. 只補了 `/v3/` 這一個**完全比對**、少了 `/v3/(.*)` → /v3/ 頁面自己的
  //    stardust-scan-takeover.css 404，而那支 CSS 裡有
  //    `#stardust-scan-takeover:not(.active){visibility:hidden}` ——
  //    於是掃描 takeover 整層蓋在 Session 上，截圖看起來像產品壞了。
  //    **差點照著假畫面去修沒壞的東西。**
  // 靜默 404 的測試環境比沒有測試更糟。
  if (clean.startsWith('/preview/')) clean = '/apps' + clean;
  // 3. 少了 `/decision-alert/*` —— 2026-08-20 判定完會導回 `/decision-alert/#result`，
  //    沒有這條 rewrite 就是靜默 404：URL 對、但頁面沒有 #resultSheet，
  //    於是斷言以「等不到收束頁」逾時，看起來像產品壞了。**同一個坑的第三次。**
  if (clean === '/decision-alert' || clean === '/decision-alert/') clean = '/apps/preview/decision-alert.html';
  else if (clean.startsWith('/decision-alert/')) clean = '/apps/preview/' + clean.slice('/decision-alert/'.length);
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

/** tokens.css：--zone-strain #C2703D / --zone-clear #00B4D8 */
const STRAIN = 'rgb(194, 112, 61)';
const CLEAR = 'rgb(0, 180, 216)';

let pass = 0;
let fail = 0;
function checkTruthy2(name, ok) { check(name, !!ok, true); }
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass += 1;
  else fail += 1;
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `\n    got:  ${got}\n    want: ${want}`}`);
}

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
page.on('pageerror', (e) => {
  console.error('[pageerror]', e.message);
  fail += 1;
});

// ═══════════════ 字型金絲雀（必須跑在所有版面斷言之前）═══════════════
// 🔴 這支有好幾條在量**文字寬度**（「一屏放得下」「離環線至少 2px」
//    「斷行不得切在詞中間」）—— 全部是字型的函式。
// 2026-10-10 實際踩到：開發容器換 image 之後 `sans-serif` 變成 Inter，
// 「短視窗(660px)下收束頁一屏放得下」溢出 3px 而紅，**而這支沒有金絲雀，
// 所以那條紅得沒有任何解釋**。隔壁 preview-fdcb 早就有這個區塊了。
console.log('\n── 字型金絲雀 ──');
{
  const { drift, measured } = await checkFontCanary(page);
  measured.forEach((m) => console.log('   ' + m));
  check('字型與基準一致（不一致就不要相信下面的版面斷言）', drift, []);
  if (drift.length) {
    console.log('   ⚠️ 這台機器的字型跟基準不同 —— 先修環境，');
    console.log('      不要去改產品的版面來迎合它。下面每一條量文字寬度的都不算數。');
  }
}

// 🔴 先種一筆**既有**紀錄。理由是這支 harness 的核心斷言就是
// 「momentum strip 本次段落 = 紀律色」（2026-08-07「條紋與完成率互相矛盾」的守門），
// 而 2026-09-09 起 strip 在**只有 1 筆時整條不出現**（一筆畫不出「最近幾次」）——
// 只走一次流程的話 strip 根本不存在，那條斷言會以「找不到選擇器」整支腳本崩掉。
// 種一筆讓 N=2，既保住原本的顏色斷言，也讓下面新增的「N 少於 2 不出現」有對照。
await page.addInitScript(() => {
  // 🔴 `addInitScript` **每一次導頁都會再跑一次** —— 而這條鏈會導到 /v3/ 再導回來。
  // 不擋的話它會在回程時把 /v3/ 剛寫進去的那一筆洗掉，`acceptReturnTicket()`
  // 依 ts 找不到紀錄 → 收束頁根本不開，症狀看起來像「回程壞了」。
  // （同一個坑 scratchpad 的 chain-shot.mjs 也踩過，這裡照抄它的一次性旗標。）
  if (localStorage.getItem('__seeded')) return;
  localStorage.setItem('__seeded', '1');
  localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([{
    symbol: 'ES1!', templateId: 'MANCINI_FBD', outcomeTag: 'judged_entered',
    contextTag: null, reachedReadiness: null, durationSec: 210, marks: 0,
    ts: Date.now() - 3600e3, source: 'alert', originAlertId: 'seed-1',
  }]));
});
await page.goto(`${base}/apps/preview/decision-alert.html`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(400);

await page.click('#btnSingle');
await page.waitForTimeout(600);
await page.click('#btnEngage');
await page.waitForTimeout(400);

// ── 模板選單：終端機讀數 ──
// founder 2026-08-09 點名這一頁「太遜」，要的是彭博終端機。下面守的是它的
// **結構性特徵**（等寬骨架 / 硬邊 / 欄位表頭 / 列編號），以及兩條內容紅線。
const sheetText = await page.$eval('#tplSheet', (n) => n.innerText);

// 🔴 內部 template id 不得上畫面。在 Adam Mancini 的語彙裡「Mode 2」指的是
// **盤整日盤勢**，跟這個模板（Canslim High RS Breakout）完全兩回事 ——
// 先前標題印成「高 RS 突破流程（MODE_2）」，剛好撞上 founder 每天在用的術語。
check('MODE_2 不得出現在任何 user-facing 文字裡', sheetText.includes('MODE_2'), false);
check('顯示的是交易者看得懂的代號（HIGH RS）', sheetText.includes('HIGH RS'), true);

// 交易者本來就有自己的偏好 —— 不推薦，只陳述「這筆快訊標的是這個結構」。
check('不得出現「建議」字樣', sheetText.includes('建議'), false);
check('快訊匹配以中性欄位值呈現（ALERT）', sheetText.includes('ALERT'), true);

// emoji 會有 AI 感（founder 原話）。
// ⚠️ 範圍要涵蓋 U+2B00-2BFF —— ⭐ 是 U+2B50，不在 2600-27BF 裡。
// 反向驗證時把 ⭐建議 加回去，第一版的 regex 沒抓到（自己漏的，當場補上）。
check('模板列不得有 emoji',
  /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u.test(sheetText), false);

// 終端機的骨架：等寬（拉丁與數字欄位）、硬邊、欄位表頭、彭博式列編號。
const term = await page.evaluate(() => {
  const cs = (s) => getComputedStyle(document.querySelector(s));
  return {
    codeMono: /mono/i.test(cs('.tpl-code').fontFamily),
    rowRadius: cs('.tpl-row').borderRadius,
    hasHead: !!document.querySelector('.tpl-head'),
    numbered: [...document.querySelectorAll('.tpl-code')].every((n, i) => n.textContent.startsWith(`${i + 1}) `)),
  };
});
check('代號欄是等寬字', term.codeMono, true);
check('列是硬邊（不是圓角卡片）', term.rowRadius, '0px');
check('有欄位表頭列', term.hasHead, true);
check('每一列都有彭博式編號 N)', term.numbered, true);

// ⚠️ 2026-08-20 起這裡不再是「就地起計時」——
// 選完模板會**交棒到 /v3/ 的決策計時器**，判定完再回到這一頁看收束頁
// （founder：「從 tradingview快訊 - Tenki core快訊 - 導入決策計時器」）。
// 底下所有收束頁的斷言照舊有效，只是要先走完這條鏈才會抵達。
await page.click('.tpl-row'); // 第 1 列 = 快訊標記的 FBD
// ⚠️ 先等導覽真的完成再 waitForFunction —— 點擊會觸發跳頁，
// 而 waitForFunction 若在導覽當下啟動會綁到**舊頁的執行脈絡**，
// 於是明明新頁已經跑起來了它還是逾時（實際踩到：sess 明明有值卻 timeout）。
// ⚠️ 用 try/catch 包起來，等不到就報一條**說得出人話**的失敗。
// 裸的 waitForFunction 逾時會讓整支腳本以 Playwright 的 stack trace 死掉 ——
// 下一個人在 CI 上看到的是「TimeoutError at line 156」，而不是「交棒斷了」。
// 2026-08-20 實際發生過：故意破壞交棒，CI 紅的訊息完全看不出原因。
let handedOff = true;
try {
  await page.waitForURL(/\/v3\//, { timeout: 15000 });
  await page.waitForFunction(
    () => typeof sess !== 'undefined' && sess && !!sess.originAlertId,
    null, { timeout: 15000 },
  );
} catch (e) { handedOff = false; }
check('🔴 選完模板交棒到 /v3/ 的決策計時器（斷了的話底下收束頁的斷言都到不了）', handedOff, true);
if (!handedOff) {
  console.log('\n🔴 交棒沒把決策起跑 —— 底下的收束頁斷言全部無法抵達，先修交棒。');
  await browser.close();
  server.close();
  process.exit(1);
}
await page.waitForTimeout(1200); // 讓守望累積幾秒（快速判定正是要保護的案例）
await page.evaluate(() => window.judgeWatch('entered'));
// 判定完會導回這一頁並開收束頁（同樣先等導覽完成）
let returned = true;
try {
  await page.waitForURL(/decision-alert/, { timeout: 15000 });
  await page.waitForFunction(
    () => document.getElementById('resultSheet')
      && document.getElementById('resultSheet').className.indexOf('show') !== -1,
    null, { timeout: 15000 },
  );
} catch (e) { returned = false; }
check('🔴 判定完回到 /decision-alert/ 並開出收束頁', returned, true);
if (!returned) {
  console.log('\n🔴 回程沒到 —— 底下的收束頁斷言全部無法抵達，先修回程。');
  await browser.close();
  server.close();
  process.exit(1);
}
await page.waitForTimeout(1600); // 收束頁的揭示編排

const rate = (await page.textContent('#resultRate'))?.trim() ?? '';
console.log(`\n紀律完成率文字：「${rate}」`);
check('快速判定進場算紀律（完成率 100%）', /100%/.test(rate), true);

// 🔴 `$eval` 找不到元素會**直接丟例外把整支腳本打死**，而 CI 上看到的是一段
// Playwright stack trace，不是「strip 沒出現」。先問存在，再問顏色。
const segCount = await page.evaluate(() => document.querySelectorAll('#resultStrip .result-seg').length);
check(`momentum strip 有畫出來（${segCount} 段；N≥2 才該出現）`, segCount >= 2, true);
const segBg = segCount
  ? await page.$eval('#resultStrip .result-seg', (n) => getComputedStyle(n).backgroundColor)
  : null;
check('momentum strip 本次段落 = 紀律色', segBg, CLEAR);
check('momentum strip 不得畫成 strain 橘', segBg !== STRAIN, true);

// 只有一筆時整條不出現 —— 一筆畫不出「最近幾次」，而它長得跟正上方那條
// 紀律近況進度條一模一樣（founder 2026-09-09 實走：兩條滿版青條）。
// ⚠️ `[hidden]` 單獨不夠：`.result-strip{display:flex}` 會蓋掉 UA 的 display:none，
// 所以這裡問的是**盒子真的沒了**（w=h=0），不是問 `hidden` 屬性。
const stripOne = await page.evaluate(() => {
  const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1') || '[]');
  window.__restore = all;
  const strip = document.getElementById('resultStrip');
  strip.textContent = '';
  strip.hidden = true;   // 模擬 renderMomentumStrip 在 N<2 時的輸出
  const r = strip.getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height) };
});
check('🔴 只有一筆時 strip 整條不佔版面（[hidden] + display:none 都要有）',
  stripOne, { w: 0, h: 0 });
await page.evaluate(() => { document.getElementById('resultStrip').hidden = false; });

// ── 決策軌跡是「欄位表」，不是散文 ──
//
// founder 2026-09-05 給了彭博終端機的交易確認畫面當參考，要「頂級專業交易者
// 平台」的手感。這一頁改成欄位表之後，**真正讓它讀起來專業的是「對齊」**，
// 不是任何一個樣式字串 —— 所以第一條斷言直接問值欄的左緣在不在同一條線上。
//
// 🔴 反向驗證過：把 .rc-label 的 `width:62px` 改成 `width:auto`，
// 值欄就跟著標籤長短跑掉，這條當場紅 —— 它驗的是對齊本身，不是 CSS 寫法。
const recap = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('#resultRecapList .result-recap-row')];
  const mono = (n) => /mono|menlo|sf ?mono/i.test(getComputedStyle(n).fontFamily);
  return {
    n: rows.length,
    labels: rows.map((r) => r.querySelector('.rc-label')?.textContent ?? null),
    valueLefts: rows.map((r) => Math.round(r.querySelector('.rc-value').getBoundingClientRect().left)),
    // 每一列的「量」都要是等寬；中文標籤/中文值**不得**是等寬。
    numsAllMono: rows.every((r) => [...r.querySelectorAll('.num')].every(mono)),
    labelsAnyMono: rows.some((r) => mono(r.querySelector('.rc-label'))),
    // 純中文的值（例如「判定成立 · 已進場」）不得被丟進等寬
    cjkValueMono: rows.some((r) => {
      const v = r.querySelector('.rc-value');
      const hasNum = !!v.querySelector('.num');
      return !hasNum && /[\u4e00-\u9fff]/.test(v.textContent) && mono(v);
    }),
    waitValue: (rows.find((r) => r.querySelector('.rc-label')?.textContent === '用時')
      ?.querySelector('.rc-value')?.textContent ?? '').trim(),
  };
});
check('🔴 值欄左緣在每一列都對齊同一條線', new Set(recap.valueLefts).size, 1);
check('每一列都有欄位標籤', recap.labels.every((l) => !!l), true);
check('數字與代號走等寬', recap.numsAllMono, true);
// 🔴 這兩條擋的是「整頁丟進 mono」那種偷懶做法 —— 等寬 CJK 會把每個字撐成
// 全形方塊，密度整個垮掉（decision-alert.html:405 那段註解為這件事付過學費）。
check('🔴 中文標籤不得走等寬', recap.labelsAnyMono, false);
check('🔴 純中文的值不得走等寬', recap.cjkValueMono, false);
// 「用了 NN:NN」原本擠在判定那句的尾巴 —— 它是一個量，要有自己的欄位。
// 🔴 這一格叫**用時**，不是「等待」（2026-10-30 改名）：Session 詳情的「等待」
//    是**判定 → 進場**（規格 §1.2），而詳情頁另有一格就叫「用時」，那才是這個
//    數字。同一個詞在兩頁指兩件事是 PLAYBOOK 記過的「兩頁方言不同」家族。
check('用時自成一欄且值是時鐘', /^\d{2}:\d{2}$/.test(recap.waitValue), true);
// 🔴 成對：改名要**兩邊都成立** —— 新名字在、而且舊名字不得還留在畫面上
//    （只驗新名字的話，兩個標籤同時存在也會綠）。
check('🔴 收束頁上不得再出現「等待」這個標籤（它在詳情頁是別的量）',
  recap.labels.includes('等待'), false);

// 完成率是表頭右邊的「量」：大數字走等寬，中文註腳不走。
const rateNode = await page.evaluate(() => {
  const box = document.getElementById('resultRate');
  const num = box.querySelector('.num');
  const sub = box.querySelector('.sub');
  const mono = (n) => n ? /mono|menlo|sf ?mono/i.test(getComputedStyle(n).fontFamily) : null;
  return { numText: num?.textContent ?? null, numMono: mono(num), subMono: mono(sub) };
});
check('完成率的數字走等寬', rateNode.numMono, true);
check('🔴 完成率的中文註腳不得走等寬', rateNode.subMono, false);

// ── 收束頁的主要動作不得沉到摺線下 ──
// founder 2026-08-09 實走：「要下滑一點才會出現儲存按鈕」。
//
// ⚠️ **這兩條守的是「內容塞得進一屏」，不是 iOS 那個視口機制。** 反向驗證過：
// 把 sheet 的 max-height/overflow 拿掉，這兩條**照樣綠** —— 因為 headless
// Chromium 的版面視口就等於視覺視口，而 iOS 的病灶正是「fixed 相對版面視口定位，
// 而 in-app 瀏覽器的工具列把視覺視口壓小」，那個差異在這裡根本重現不了。
// 真正被守住的是**根因**：收束頁在 in-app 瀏覽器的實際高度（≈660px）要一屏放得下。
// （拿掉短視窗壓縮的 media query，第二條會紅 —— 那條驗證過。）
// sheet 的 max-height/overflow 是給更矮的視口（橫向、放大字級）的保險，
// 那一層只有實機能驗。
await page.setViewportSize({ width: 390, height: 660 });
await page.waitForTimeout(400);
const save = await page.evaluate(() => {
  const btn = document.getElementById('btnResultSave');
  const r = btn.getBoundingClientRect();
  const sheet = document.getElementById('resultSheet');
  return {
    完全可見: r.top >= 0 && r.bottom <= window.innerHeight,
    // ⚠️ 捲的是 `#resultScroll` 了（2026-11-03 的 flex 欄改法），
    //    還讀 sheet 的話這個診斷值永遠是 0 —— 看起來像「不用捲」。
    需捲動: (() => { const sc = document.getElementById('resultScroll') || sheet;
      return sc.scrollHeight - sc.clientHeight; })(),
  };
});
check('短視窗(660px)下儲存鈕完全可見（不必先捲動）', save.完全可見, true);
// 🔴 **「一屏放得下」這條已經放寬**（founder 2026-11-02）。
//    2026-10-30 加「下單了嗎」那一列之後，660px 下整頁要捲 32px。當時的解法是
//    自動收起「紀律近況」；founder 11-02 看了實機說「改成只在更矮的視窗才收」，
//    而**量完之後那句話的意思是「不要收」**：一路量到 420px，儲存鈕都還完全
//    可見（sheet 自己有 max-height + 內部捲動）。所以那段自動收起是一段永遠
//    不會跑的程式，整段拆掉了（CLAUDE.md：不得把不能上線的程式留在引擎裡）。
//
//    被守住的**不是**「完全不用捲」，而是上面那條：**儲存鈕不必先捲就按得到**。
//    下面三條把新規則釘死 —— 少了它們，「放寬」就會變成「沒人守」。
check('🔴 660px 下「紀律近況」仍然在（founder 11-02：不要為了不用捲而收掉它）',
  await page.evaluate(() =>
    document.getElementById('resultHistory')?.hasAttribute('hidden') ?? null), false);

// 🔴 放寬之所以安全，靠的是「更矮也按得到」。這條紅了就表示 sheet 的
//    max-height/overflow 那層保險壞了 —— 而那正是 660px 可以捲的全部理由。
await page.setViewportSize({ width: 390, height: 420 });
await page.waitForTimeout(500);
const shortest = await page.evaluate(() => {
  const b = document.getElementById('btnResultSave').getBoundingClientRect();
  return {
    reachable: b.top >= 0 && b.bottom <= window.innerHeight,
    historyHidden: document.getElementById('resultHistory')?.hasAttribute('hidden') ?? null,
  };
});
check('🔴 420px（極矮）下儲存鈕仍然完全可見', shortest.reachable, true);
check('🔴 而且沒有偷偷收掉「紀律近況」', shortest.historyHidden, false);
await page.setViewportSize({ width: 390, height: 660 });
await page.waitForTimeout(300);

// ── 🔴 死區：會溢出但沒有人壓縮的那一段高度 ──
//
// founder 2026-11-09 實走：「這次的決策過程，你給自己…這邊被裁切」。
// 量出來的不是單一機型的事 —— 2026-11-09 掃描（修改前，字型對齊基準後重量）：
//   430x932 → 0px（**只有 Pro Max 放得下**）
//   412x894 → 3px ／ 393x852 → **40px** ／ 374x810 → 77px ／ 358x776 → 106px
// 而壓縮的 media query 要到 ≤740 才生效 —— 中間 110px 是一段「會溢出但沒人壓」
// 的死區，**一般的 iPhone 15/16（852）整個落在裡面**。
// 修法：弧改成跟著視窗連續縮（clamp），並把留白壓縮提前到 ≤930、字級到 ≤820。
// ⚠️ ≤746 仍然會溢出（7–52px）—— 那是 in-app 瀏覽器／1.25 倍以上縮放的範圍，
//    founder 2026-11-02 的裁決是「那一段可以捲，只要儲存鈕按得到」（上面那兩條）。
{
  // 🔴 **要把真機的安全區模擬回來。** 按鈕列的 padding-bottom 吃
  //    `env(safe-area-inset-bottom)`，而 headless Chromium 的那個值是 0 ——
  //    少了它，這幾條量到的是一個**比真機寬鬆 34px 的預算**，於是
  //    「把壓縮門檻退回 740」那個破壞只紅 1 條（852 照樣綠）。
  //    34px 是 home indicator 機型的實值（iPhone X 以後）。
  const IOS_HOME_INDICATOR_PX = 34;
  await page.evaluate((px) => {
    const st = document.createElement('style');
    st.id = '__safearea';
    st.textContent = `#resultSheet .sheet-actions{padding-bottom:${px + 4}px !important}`;
    document.head.appendChild(st);
  }, IOS_HOME_INDICATOR_PX);
  const heights = [932, 894, 852, 810, 776];
  for (const h of heights) {
    await page.setViewportSize({ width: 390, height: h });
    await page.waitForTimeout(260);
    const over = await page.evaluate(() => {
      const sc = document.getElementById('resultScroll');
      return sc ? Math.round(sc.scrollHeight - sc.clientHeight) : null;
    });
    check(`🔴 ${h}px 高的視窗下收束頁一屏放得下（實測溢出 ${over}px）`, over, 0);
  }
  await page.evaluate(() => { document.getElementById('__safearea')?.remove(); });
  await page.setViewportSize({ width: 390, height: 660 });
  await page.waitForTimeout(260);
}

// ── 🔴 放不下的時候，按鈕列不得蓋住最後兩列 ──
//
// founder 2026-11-03 實走截圖：「判定成立已進場的頁面，是不是有點裁到」。
// 量出來的病灶**不是**裁掉，是遮住：`.sheet-actions` 原本是
// `position: sticky; bottom: 0` + 不透明背景，而整張 sheet 自己捲 ——
// 內容一超過一屏，那條按鈕列就浮在捲動區底部，**蓋住「我剛下單了」與三顆
// 結果晶片**（實測 `elementFromPoint` 在「我剛下單了」上回 `btnResultRecord`，
// 三顆晶片直接點不到）。而因為它的背景跟卡片同色，畫面讀起來像
// 「這一頁到這裡就結束了」—— 被蓋住的剛好是這一頁**唯一能點的兩件事**。
//
// 修法：sheet 改成 flex 欄，`#resultScroll` 吃剩下的高度，按鈕列是它的
// **兄弟**而不是它的最後一個小孩。放得下時兩者逐像素相同（量過）；
// 放不下時最後一列被捲動區的邊界切一半 —— 那是全世界都認得的「下面還有」。
{
  const box = await page.evaluate(() => {
    const scroll = document.getElementById('resultScroll');
    const actions = document.querySelector('#resultSheet .sheet-actions');
    const sheet = document.getElementById('resultSheet');
    if (!scroll || !actions) return null;
    const s = scroll.getBoundingClientRect();
    const a = actions.getBoundingClientRect();
    return {
      overflow: Math.round(scroll.scrollHeight - scroll.clientHeight),
      overlap: Math.round(Math.min(s.bottom, a.bottom) - Math.max(s.top, a.top)),
      sheetOverflowY: getComputedStyle(sheet).overflowY,
      actionsPosition: getComputedStyle(actions).position,
    };
  });
  check(`前提：660px 下捲動區真的溢出（實測 ${box && box.overflow}px；不溢出的話下面兩條是空的）`,
    !!box && box.overflow > 0, true);
  // 🔴 這一條就是修法的本質：兩個矩形不得相交。
  check(`🔴 按鈕列與捲動區不得重疊（重疊 ＝ 它正蓋著某一列；實測 ${box && box.overlap}px）`,
    !!box && box.overlap <= 0, true);
  // 成對的另一半：只驗不重疊的話，把捲動還給整張 sheet 也會「不重疊」——
  // 因為那時 `#resultScroll` 根本不捲，而按鈕列又浮回內容上面。
  // ⚠️ 照實說這一條的性質：**它是結構性的，不是行為性的**。反向驗證量過 ——
  //    只把 `position` 改回 sticky（flex 欄留著），四條行為斷言全綠，因為在
  //    flex 欄裡 sticky 黏的是它自己那一格，無害。它擋的是**改回舊形狀的第一步**。
  check('🔴 sheet 自己不捲（捲的是 #resultScroll），按鈕列也不再 sticky',
    box && [box.sheetOverflowY, box.actionsPosition], ['hidden', 'static']);

  // 捲到底之後，這一頁唯一能點的兩件事都要真的點得到。
  const reach = await page.evaluate(() => {
    const scroll = document.getElementById('resultScroll');
    scroll.scrollTop = scroll.scrollHeight;
    const self = (node) => {
      if (!node) return '(沒有這個節點)';
      const b = node.getBoundingClientRect();
      if (b.height === 0) return '(沒有高度)';
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return hit === node ? 'self' : (hit ? (hit.id || hit.className || hit.tagName) : '(點不到)');
    };
    return {
      entered: self(document.getElementById('resultEnteredBtn')),
      chips: [...document.querySelectorAll('#resultTrade .result-chip')].map(self),
    };
  });
  await page.waitForTimeout(200);
  check('🔴 捲到底後「我剛下單了」點得到（不是被按鈕列接走）', reach.entered, 'self');
  check('🔴 三顆結果晶片也都點得到', reach.chips, ['self', 'self', 'self']);
  await page.evaluate(() => { document.getElementById('resultScroll').scrollTop = 0; });
  await page.waitForTimeout(200);
}

// ── 端到端：決策真的接到正式站的結果頁 ──
//
// founder 2026-08-09：「怎麼接到正式站的結果頁」。查出來的是 —— 管線早就通了
// （兩邊共用 `tenki.alert.outcomes.v1`），但兩端講不同方言：decision-alert 寫
// 新語意 `judged_entered`，而 /v3/ 的 `isDisciplinedV6()` 只認舊的
// `stayed_disciplined` / `timed_out` → **demo 裡 100%，進到 /v3/ 變 0%**。
//
// 這一組是**真的端到端**，不是分開驗兩邊：Playwright 同一個 context ＝ 同源
// ＝ 共用 localStorage，跟正式站上兩頁同源的情形一致。上面那次決策已經寫進
// store，這裡直接開 /v3/#session 問它把那筆決策歸到哪一類。
//
// 🔴 2026-10-11：這條原本讀「對齊率 100%」。那一格已退場（它對「判定成立並
// 進場」和「判定不成立」都算對齊，所以只要有判定就是 100%）。現在讀的是
// insight 行的**分類計數** —— 方言沒對上時 `judged_entered` 會一路掉進
// 「離開時沒有判定」，那句話會整句變樣，比百分比更貼近這條要守的事。
{
  // 先真的按下「記錄並關閉」—— 決策要**被記錄**才會進統一 store。
  // （這一步先前的 harness 沒做過，所以 store 一直是空的。）
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.click('#btnResultSave');
  await page.waitForTimeout(500);

  const stored = await page.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')) || [];
    return all[all.length - 1] || {};
  });
  check('決策寫進統一 store，用的是新語意 tag', stored.outcomeTag, 'judged_entered');
  check('紀錄標了來源（Session 頁才分得出從哪個入口來）', stored.source, 'alert');

  // 收束之後要有路可走。事件鏈那條小字保留（它是事件的軌跡），
  // 但**不再是唯一的路** —— 見下面的動作列。
  const linkHref = await page.evaluate(() => {
    const a = document.querySelector('#logList .log-link');
    return a ? a.getAttribute('href') : null;
  });
  check('收束後留下通往決策紀錄的路', linkHref, '/v3/#session');

  // ── 交接要看得見（founder 2026-08-09：「好像不想讓人知道似的」） ──
  // 先前唯一的出口是事件鏈裡一列小字。動作列是 flex + .btn{flex:1}，
  // 第二顆按鈕的高度成本是零，所以「不佔高度」從來就不是理由。
  // ⚠️ 只數**看得見的**。第一版數 DOM 節點，反向驗證時我把第二顆留在 DOM 裡設
  // display:none，這條照樣綠 —— 一顆看不見的按鈕正是這一刀要消滅的東西。
  const actions = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('#resultSheet .sheet-actions .btn')]
      .filter((b) => b.getBoundingClientRect().width > 0);
    return btns.map((b) => ({
      id: b.id, text: b.textContent.trim(),
      primary: b.classList.contains('btn-primary'),
      nav: b.classList.contains('btn-nav'),
    }));
  });
  check('收束頁動作列有兩顆看得見的按鈕', actions.length, 2);
  // 🔴 第二顆仍然是主位（最顯眼的那顆），但 2026-09-09 起**不穿可動層琥珀** ——
  // 它只是換一頁，什麼都沒改變。可動層留給上面那三顆會寫進紀錄的自評晶片。
  // 所以這裡同時問「是它」與「不是琥珀」：只問前者，改回琥珀也不會紅。
  check('第二顆是主位導航「查看決策紀錄」',
    actions[1] && actions[1].text === '查看決策紀錄' && actions[1].nav, true);
  check('🔴 而且它不得穿可動層（導航不算改變狀態）',
    actions[1] && actions[1].primary, false);
  // 「紀律近況」本來就是決策紀錄的預覽 —— 它要說得出自己是什麼。
  const previewLabel = await page.textContent('#resultHistory .result-block-label');
  check('紀律近況說得出它就是決策紀錄', /決策紀錄/.test(previewLabel || ''), true);

  // 直接把同一個分頁導到 /v3/ —— 同源，localStorage 跟著走，
  // 與正式站上「走完 demo 再開 /v3/」是同一件事。
  await page.goto(`${base}/v3/#session`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const session = await page.evaluate(() => ({
    insight: document.getElementById('sessionInsightBody').textContent,
    // 🔴 缺的格子讀成一個值，不要拋 —— page.evaluate 一拋就整支 harness
    //    當場死掉，後面所有斷言一條都不會跑，而失敗數會剛好等於環境基線，
    //    報告讀起來像「全部通過」。2026-10-11 反向驗證實證（見 preview-fdcb.mjs）。
    count: (document.getElementById('statCount') || { textContent: '(缺這一格)' })
      .textContent.trim(),
    stood: (document.getElementById('statStoodDown') || { textContent: '(缺這一格)' })
      .textContent.trim(),
  }));
  check('🔴 /v3/ Session 認得快訊決策（算進「判定成立並進場」）',
    /2 次判定成立並進場/.test(session.insight), true);
  check('🔴 而且沒有任何一筆掉進「離開時沒有判定」',
    /沒有判定/.test(session.insight), false);
  check('判定不成立那一格是 0（這兩筆都進場了，它不是一個固定值）', session.stood, '0');
  // 2 筆＝這一輪走的 1 筆 + 開頁時種的 1 筆（種它的理由見檔頭的 addInitScript：
  // momentum strip 在 N<2 時整條不出現，只走一次就沒有 strip 可驗）。
  check('/v3/ Session 看得到那筆決策', session.count, '2');

  // ── 這筆紀錄要**認得出自己是誰** ──
  //
  // ⚠️ 上一刀的教訓：我修好 isDisciplined 讓那個百分比變 100%，就宣告「接通了」。
  // **一個數字對了不等於這筆紀錄被認得。** 同一筆決策當時在 Session 頁長這樣：
  //     ❤️ ES1!  ·  15:23 · 未達 Readiness · 0:04  ·  [已記錄]
  // 四處都錯，而且**沒有一處會報錯** —— 全是 `|| fallback`。
  // 所以斷言要從「百分比對」推進到「這筆紀錄長得對」。
  const row = await page.evaluate(() => {
    const it = document.querySelector('#sessionList .session-item');
    if (!it) return null;
    const badge = it.querySelector('.result');
    return {
      name: it.querySelector('.nm').textContent.trim(),
      meta: it.querySelector('.meta').innerText,
      iconColor: getComputedStyle(it.querySelector('.tmpl-ic')).color,
      badgeText: badge.textContent.trim(),
      badgeCls: badge.className,
    };
  });
  // 🔴 這條守的是第二輪的真傷：紀錄掉進 `|| fallback` 之後，列上只剩 symbol
  // 加一顆灰色心跳（`❤️ ES1! · 未達 Readiness · [已記錄]`，四處全錯、沒有一處報錯）。
  // ⚠️ **fallback 的長相正好就是「只有 ES1!」** —— 所以第十輪把列名改成
  // `ES1! · Mancini FBD` 之後，斷言**不能**放寬成「含 ES1! 就通過」：
  // 那樣掉進 fallback 也會綠，這條就死了。要同時問「有標的」與「流程名還在」。
  check('Session 列說得出哪一檔（快訊決策帶標的）', row && row.name, 'ES1! · Mancini FBD');
  check('🔴 而且流程名還在（沒有掉進 symbol fallback）',
    !!row && row.name.includes('Mancini FBD'), true);
  // FBD 的模板色 2026-09-08 從 `#5E3A87` 換成冷族的 `#1089EB`
  // （舊值對底座只有 1.94:1，而且紫已歸 Premium）。
  // fallback 是中性階 `--n-500`（舊值 `#8E8E93` ＝ iOS 系統灰，同一輪一併退場）。
  check('圖示是模板色，不是 fallback 灰', row && row.iconColor, 'rgb(16, 137, 235)');
  check('圖示不是 fallback 的中性灰', row && row.iconColor !== 'rgb(99, 115, 137)', true);

  // 🔴 誠實紅線：快訊決策沒有 `reachedReadiness` 這個量，
  // 先前 `undefined` 落進 else 分支 → 對一次**判定成立並進場**的決策印「未達」。
  // 那不是排版瑕疵，是謊報。缺欄位就報別的真事實。
  check('🔴 列上不得出現「未達」（這筆根本沒有 readiness 這個量）',
    row && /未達/.test(row.meta), false);
  check('缺欄位時報的是真事實（來源）', row && /快訊決策/.test(row.meta), true);

  check('badge 認得新語意，不是 fallback「已記錄」', row && row.badgeText, '判定成立');
  check('badge 樣式不是 fallback 的 breakeven', row && /\bwin\b/.test(row.badgeCls), true);

  // Timeline 的點：fallback 是 var(--txt-sec) 灰。
  await page.evaluate(() => window.goTab('timeline'));
  await page.waitForTimeout(900);
  const dot = await page.evaluate(() => {
    const c = document.querySelector('#tlStripContent .tl-dot');
    const e = document.querySelector('#tlEventLog .tl-event .desc');
    return { fill: c ? c.getAttribute('fill') : null, desc: e ? e.textContent.trim() : null };
  });
  // ⚠️ 這條守的是「有沒有掉進 fallback」，不是守某一個特定的顏色 ——
  // 2026-09-21 顏色從 `var(--good)` 改成紀律色時它會紅，那是**預期的紅**。
  check('Timeline 的點有 outcome 顏色，不是 fallback 灰', dot.fill, 'var(--zone-clear)');

  // 🔴 真正的不變量：**每一個 tag 的 fill 都由它在紀律那條軸上的位置推出來**，
  // 沒有人被單獨挑色。壞法是「某一個 tag 被挑了一個自己的顏色」——
  // `judged_entered` 綠、`judged_stood_down` 青就是這樣來的（兩個都算紀律）。
  //
  // 🔴 2026-12-13（刀 1b）：這條規則從**兩色**變成**三色**，因為多了一類紀錄是
  //    「不在那條軸上」—— 略過（他看過、答了形狀那一題、然後沒有進入決策）。
  //    它既不是紀律也不是破紀律，所以給它軸上任何一色都是在宣稱一件沒發生的事。
  //    ⚠️ 舊版這兩條會在這一刀上紅，那是**預期的紅**：規則本身換了，不是實作漂了。
  //    （同 2026-09-21 顏色從 `--good` 換成紀律色時上面那條紅的性質。）
  const fillMap = await page.evaluate(() => {
    const O = window.TENKI_OUTCOME;
    const V = O.OUTCOME_VIEW;
    return Object.keys(V).map((tag) => ({
      tag, fill: V[tag].fill, hollow: !!V[tag].hollow,
      disciplined: O.isDisciplined(tag),
      onAxis: O.countsAsDecision(tag),
    }));
  });
  checkTruthy2(`掃得到全部 outcome（${fillMap.length} 個，0 個＝這條是死斷言）`, fillMap.length >= 7);
  const expectFill = (x) => {
    if (!x.onAxis) return 'var(--n-400)';
    return x.disciplined ? 'var(--zone-clear)' : 'var(--zone-strain)';
  };
  const wrong = fillMap.filter((x) => x.fill !== expectFill(x));
  check('🔴 每個 outcome 的顏色都由它在紀律軸上的位置推出來（沒有人被單獨挑色）',
    wrong.map((x) => `${x.tag}=${x.fill}`), []);
  // 三組必須真的分得開 —— 全部同色的話上面那條也會綠
  check('🔴 而且三組真的是三個不同的顏色（軸上兩端 + 軸外）',
    new Set(fillMap.map((x) => x.fill)).size, 3);
  // 🔴 成對的一半：顏色一個人撐不住軸外這個宣稱（灰也是「認不得的 tag」的
  //    fallback），所以軸外那一格要空心 —— 而且**只有它**空心。
  check('🔴 軸外的那些是空心的',
    fillMap.filter((x) => !x.onAxis && !x.hollow).map((x) => x.tag), []);
  check('🔴 軸上的沒有一個是空心的（否則形狀這個區分就沒了）',
    fillMap.filter((x) => x.onAxis && x.hollow).map((x) => x.tag), []);
  check('Timeline 那一列認得出流程與結果', dot.desc, 'Mancini FBD · 判定成立 · 已進場');

  // ══════════════════════════════════════════════════════════════════
  // 🔴 /v3/ Today：畫面不得宣稱沒量到的事
  //
  // 那四張 vitals 卡（Cardiac / Respiration / Autonomic / Energy）的數字
  // 全部由 Math.sin 產生 —— 心率、HRV、呼吸沒有感測器就量不到，目前沒接。
  // 卡頭原本寫 Live / Synced 並用 --good 綠，那是拿動畫在宣稱事實。
  //
  // ⚠️ 這裡每一條都要**同時**問「壞東西不在」與「好東西在」：
  // 只問「Live 不在」的話，頁面沒載成功時它照樣綠。
  // ══════════════════════════════════════════════════════════════════
  await page.evaluate(() => window.goTab('today'));
  await page.waitForTimeout(600);

  const today = await page.evaluate(() => {
    // ⚠️ 「有沒有版面」跟「看不看得到」是兩件事。**遮擋不會改變 bounding rect** ——
    // 這一行原本被固定在底部的 FDCB 底座整片蓋住，只量 rect 的版本照樣綠，
    // 是本機截圖才抓到的。所以再問一次 elementFromPoint：那個點上最上層的元素，
    // 必須就是它自己（或它的子孫）。
    const vis = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0) || getComputedStyle(el).visibility === 'hidden') return false;
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!top && el.contains(top);
    };
    const cards = Array.from(document.querySelectorAll('#snapTrack .vcard'));
    const badges = Array.from(document.querySelectorAll('#snapTrack .metric-status'));
    const note = document.querySelector('.vitals-demo-note');
    return {
      cardCount: cards.length,
      // 每一張卡都必須自己帶著標記 —— 不能只有第一張帶、其他張沒帶
      everyCardMarked: cards.length > 0
        && cards.every((c) => /示意/.test(c.querySelector('.metric-status')?.textContent ?? '')),
      badgeTexts: badges.map((b) => b.textContent.trim()),
      // 標記自己的顏色也不能宣稱事實（綠 = --good、琥珀 = --warn、金 = SECURED）
      badgeColors: badges.map((b) => getComputedStyle(b).color),
      trackText: document.getElementById('snapTrack')?.innerText ?? '',
      noteVisible: vis(note),
      // 說明搬到圓點上方時，把圓點擠到底座下面去了 —— 一個修好換來另一個壞掉。
      // 兩個都鎖住，才不會下次又用其中一個換另一個。
      dotsVisible: vis(document.getElementById('snapDots')),
      noteText: note?.textContent ?? '',
      nsStatus: document.getElementById('nsStatus')?.textContent.trim() ?? '',
      // Hero 的分數槽與它的標籤要一致
      heroScore: document.getElementById('edgeScoreReveal')?.textContent.trim() ?? '',
      heroLabel: document.querySelector('.tl-edge-pr')?.textContent.trim() ?? '',
      fdcbSeg: document.getElementById('fdcbSeg')?.textContent.trim() ?? '',
      // ⚠️ 這一格踩了兩次才對：
      //   `innerText` → FDCB 那顆膠囊在 Today 分頁沒有算版面，讀不到它，
      //     反向驗證時把 'Edge Score · 72' 塞回去**沒有紅**（斷言是死的）。
      //   `textContent` → 連 <script> 的原始碼都算進來，我自己那句
      //     「這裡本來寫死 'Edge Score · 72'」的註解**讓它紅了**（斷言太寬）。
      // 要的是「所有 markup 的文字，含目前沒顯示的」→ 複製一份、把 script/style 拔掉。
      bodyText: (() => {
        const clone = document.body.cloneNode(true);
        clone.querySelectorAll('script,style').forEach((n) => n.remove());
        return clone.textContent;
      })(),
    };
  });

  check('Today 真的載到那四張示意卡（前提，不然下面幾條會空過）', today.cardCount, 4);
  check('🔴 每一張示意卡都自己帶著「示意」標記', today.everyCardMarked, true);
  check('🔴 卡頭不得再宣稱 Live', /\bLive\b/.test(today.trackText), false);
  check('🔴 卡頭不得再宣稱 Synced', /Synced/.test(today.trackText), false);
  // --good 是 #34C759 → rgb(52, 199, 89)；--warn #F5A623 → rgb(245, 166, 35)
  check('🔴 示意標記不得吃已被指派意義的顏色（綠=good／琥珀=warn）',
    today.badgeColors.some((c) => c === 'rgb(52, 199, 89)' || c === 'rgb(245, 166, 35)'), false);
  check('說明那一行看得見（給停下來看的人）', today.noteVisible, true);
  // ⚠️ 這條只跑 390×844 一個尺寸 —— 而 #232 那個 bug（版面活在夾在 844 的 .phone
  // 外框裡，media query 卻量視窗）只在 430×932 / 1280×900 上發作，所以它從沒紅過。
  // 多尺寸版本在 `preview-fdcb.mjs` 的「#232」那一段。這條留著是因為它守的是**另一個**
  // 迴歸：說明行搬到圓點上方時把圓點擠到底座下面（同一個症狀、不同的原因）。
  check('輪播圓點沒有被底座蓋掉（修一個不得換壞另一個）', today.dotsVisible, true);
  check('說明講的是真原因（需要感測器、尚未接上）',
    /感測器/.test(today.noteText) && /尚未接上/.test(today.noteText), true);
  // 「**在**綠色安全區」是對使用者神經系統下的判定；只報區段名稱不是。
  check('🔴 神經系統那行不得對使用者下判定（不以「在」開頭）',
    /^在/.test(today.nsStatus), false);
  check('神經系統那行仍然報得出區段（不是整行消失）',
    /安全區|陷落區|警戒區/.test(today.nsStatus), true);

  check('🔴 頁面上不得出現寫死的 Edge Score · 72',
    /Edge Score\s*·\s*72/.test(today.bodyText), false);
  check('🔴 沒有讀數時 FDCB 不得報一個分數', today.fdcbSeg, '尚無讀數');
  // 🔴 這一條原本比對字面的 '—'。#231 把無讀數狀態設計成「尚未量測」（那是更好的
  // 文案 —— 它說出了正在發生的事），但沒回頭改這條斷言，於是 **main 自己一路紅著**
  // 44/45 沒人發現：本 harness 不在 verify.sh／CI 裡（Playwright 容器限定路徑），
  // 它不會自己喊痛。PLAYBOOK 早就寫過這個盲區，這次是它真的發生。
  // 改成問**意圖**而不是問字形：這一格不准出現任何數字（那才是「契約上沒有分數」
  // 這條紅線真正要守的東西），而且必須有話說、不能整格空白。
  check('🔴 Hero 分數槽不得出現任何數字（契約上就沒有 0-100 分）',
    /\d/.test(today.heroScore), false);
  check('Hero 分數槽有話說（不是整格空白）', today.heroScore.trim().length > 0, true);
  check('🔴 Hero 標籤跟槽裡的東西一致（不掛 Edge Score）', today.heroLabel, '狀態讀數');
}

// ═════════════════════════════════════════════════
// 收束頁環心：文字要在圓裡，而且斷行只准落在分隔點上
//
// founder 2026-09-11 實走：「判定不成立 · 未進場，那個頁面是不是有點裁到了？」
// 量出來的答案分兩半，而**兩半的結論不一樣**：
//   · 幾何上**沒有**跑出環外（逐行四個角對圓心量過，全在圓內）
//   · 壞的是**斷點**：整串在 176px 弧下要約 135px，而環心內容框是
//     176 − padding 22×2 = **132px** —— 差 3px，於是斷成
//     「判定不成立 · 未進」／「場」，一個字孤零零掉在第二行，看起來就是被裁掉。
//
// 🔴 這是第十二輪那條「容器是圓的時候，拿方框當斷言＝那條斷言不存在」的
// **同一條規則沒有掃到這一頁** —— 當時只加在 `/v3/` 的 Hero 環心。
//
// 🔴 第二條不用魔術數字：**最窄的那一行，不得比最短的那一段還窄**。
// 段（segment）是把文案照 ' · ' 拆開之後用 Range 量出來的真實寬度 ——
// 所以「把 word-break 拿掉」會讓末行從「未進場」(45px) 掉成「場」(15px)，當場紅。
// ═════════════════════════════════════════════════
{
  const RING_CASES = [
    ['judged_stood_down', '判定不成立 · 未進場'],
    ['judged_entered', '判定成立 · 已進場'],
    ['abandoned_no_judgment', '沒有做出判定'],
  ];
  // ⚠️ 掃高度要掃**視窗**高度不是裝置高度（PLAYBOOK 2026-09-10）。
  // 932/844 走 176px 弧、700 走短視窗的 128px 弧，兩組都要驗。
  // 🔴 790 是為了量**弧 140 那一階**（≤820 的壓縮層，2026-11-09 新增）。
  //    沒有它的話這組只量過 176 與 128，中間那一階是用內插「推論安全」——
  //    而這個 repo 已經為「只量兩個點就宣稱一條線」付過學費（PLAYBOOK §22）。
  for (const height of [932, 844, 790, 700]) {
    for (const [tag, want] of RING_CASES) {
      const rp = await browser.newPage({ viewport: { width: 390, height }, isMobile: true, hasTouch: true });
      // 走真的產品路徑：紀錄 + 回程票 + `#result`（判定完 /v3/ 就是這樣導回來的）
      await rp.addInitScript((t) => {
        if (localStorage.getItem('__ringSeeded')) return;
        localStorage.setItem('__ringSeeded', '1');
        const ts = Date.now();
        localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([{
          ts, symbol: 'ES1!', templateId: 'MANCINI_FBD', outcomeTag: t,
          durationSec: 314, awayCount: 3, awayMs: 251000, sameSymbolUpdates: 1,
          source: 'alert', originAlertId: 'ring-1',
        }]));
        localStorage.setItem('tenki.alert.return.v1', JSON.stringify({ ts, at: Date.now() }));
      }, tag);
      await rp.goto(`${base}/decision-alert/#result`, { waitUntil: 'domcontentloaded' });
      await rp.waitForTimeout(1800);

      const m = await rp.evaluate(() => {
        const hero = document.querySelector('.result-hero');
        const out = document.getElementById('resultOutcome');
        if (!hero || !out || !out.textContent) return null;
        const hr = hero.getBoundingClientRect();
        const size = hr.width;
        const cx = hr.left + size / 2;
        const cy = hr.top + size / 2;
        // drawResultArc: r = size/2 - 14, lineWidth = 10 → 環線內緣半徑
        const R = size / 2 - 14 - 5;
        const txt = out.textContent;
        const node = out.firstChild;
        const lineRects = [...(() => { const r = document.createRange(); r.selectNodeContents(out); return r.getClientRects(); })()];
        // 每一「段」的真實寬度（照 ' · ' 拆），用 Range 量，不用字數估
        const segW = [];
        let at = 0;
        for (const seg of txt.split(' · ')) {
          const i = txt.indexOf(seg, at);
          const r = document.createRange();
          r.setStart(node, i); r.setEnd(node, i + seg.length);
          segW.push(Math.round(r.getBoundingClientRect().width));
          at = i + seg.length;
        }
        let worst = -Infinity;
        for (const q of lineRects) {
          for (const [x, y] of [[q.left, q.top], [q.right, q.top], [q.left, q.bottom], [q.right, q.bottom]]) {
            worst = Math.max(worst, Math.hypot(x - cx, y - cy) - R);
          }
        }
        return {
          txt, arc: Math.round(size), lines: lineRects.length,
          lineW: lineRects.map((q) => Math.round(q.width)),
          segW, outside: +worst.toFixed(1),
        };
      });

      if (!m) { check(`收束頁環心開得起來（${height} / ${tag}）`, 'missing', 'rendered'); await rp.close(); continue; }
      check(`收束頁環心印對文案（${height} / ${tag}）`, m.txt, want);
      // 🔴 門檻不是「有沒有跑出去」，是「離環線還有多遠」。
      // 行盒比字高，角落距離被高估約 2~3px —— 所以要求**行盒本身再內縮 2px**，
      // 等於墨跡至少離環線 4~5px。這條把 2026-09-11 買到的餘裕鎖住：
      // 當時 128px 弧下 13px 字只剩 0.2px（行盒剛好還在圓內、但字型一變就出去），
      // 改成 12px 之後是 3.1px。只問「在不在圓內」的話，那個 0.2px 是綠的。
      check(`🔴 環心文字離環線至少 2px（${height} / 弧 ${m.arc} / 實測 ${(-m.outside).toFixed(1)}px）`,
        m.outside <= -2, true);
      check(`🔴 斷行不得切在詞中間（${height} / 行寬 ${m.lineW} / 段寬 ${m.segW}）`,
        Math.min(...m.lineW) >= Math.min(...m.segW) - 2, true);
      await rp.close();
    }
  }
}

// ═════════════════════════════════════════════════
// 🔴 L1：上一筆還沒填結果，順手帶一下
//
// founder 2026-10-11 的主意（規格 `docs/DECISION-RECORD-LOOP.md` §4）。
// 這一組守的**不是「帶子會不會出現」**，是它的那幾條硬規則：
//   · 不得阻擋、不得搶焦點 —— 忽略它，新快訊的流程逐步不變
//   · 一條帶最多講**一筆**
//   · 填完**就地收起，不跳頁**
//   · 走共用判準（`awaitsResult`），不自己判一次
//   · 不得把人導去**補記那張表單**（補填 ≠ 補記，成本差八倍）
// ═════════════════════════════════════════════════
{
  const rp = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const mk = (ts, symbol, tradeResult) => ({
    ts, symbol, templateId: 'MANCINI_FBD', source: 'alert',
    outcomeTag: 'judged_entered', tradeResult,
    durationSec: 90, marks: 0, events: [], reachedReadiness: null,
  });
  const now = Date.now();
  // 🔴 `addInitScript` **每一次導頁／重載都會再跑一次** —— 少了這個旗標，
  //    重載會把我剛改好的 store 又覆寫回初始值，於是「還有 N 筆」與
  //    「整條帶不存在」兩條永遠驗不到（2026-10-15 實際踩到：兩條紅，
  //    而產品碼是對的）。檔頭那支既有的 addInitScript 早就有這個旗標，
  //    我抄的時候漏了它。
  await rp.addInitScript((rs) => {
    if (localStorage.getItem('__seeded')) return;
    localStorage.setItem('__seeded', '1');
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(rs));
    // 🔴 **順序與結果都是刻意的**（2026-10-15 反向驗證抓到）：
    //    原本是 `[ES1!(pending), NQ1!(profit_taken)]`，而帶子挑「最新的在等的」
    //    ＝ ES1! ＝ **index 0** —— 於是「永遠寫 index 0」那個破壞剛好寫對同一筆，
    //    「只動那一筆」那條斷言**從來沒有機會失敗**。
    //    現在：不在等的那筆排在 index 0，而且給它一個**不同的**結果，
    //    所以寫錯目標一定看得見。
  }, [mk(now - 10800e3, 'NQ1!', 'stopped_out'), mk(now - 7200e3, 'ES1!', 'pending')]);
  await rp.goto(`${base}/apps/preview/decision-alert.html`, { waitUntil: 'domcontentloaded' });
  await rp.waitForTimeout(400);
  await rp.click('#btnSingle');
  await rp.waitForTimeout(600);

  const band = await rp.evaluate(() => {
    const b = document.getElementById('pendingBand');
    const vis = (el) => !!el && !el.hidden && el.getBoundingClientRect().height > 0;
    return {
      shown: vis(b),
      text: document.getElementById('pendingBandText').textContent.trim(),
      chips: [...document.querySelectorAll('#pendingBandChips .result-chip')]
        .map((c) => c.textContent.trim()),
      moreHidden: document.getElementById('pendingBandMore').hidden,
      // 🔴 主動線必須原封不動：新快訊的兩顆按鈕還在、還看得見。
      actions: [...document.querySelectorAll('#entrySheet .sheet-actions .btn')]
        .filter((x) => x.getBoundingClientRect().width > 0).map((x) => x.textContent.trim()),
      // 🔴 帶子不得搶焦點。
      focusInBand: !!(document.activeElement && b.contains(document.activeElement)),
      sheetText: document.getElementById('entrySheet').textContent,
    };
  });
  check('🔴 有一筆在等結果時，快訊面板上長出那條帶', band.shown, true);
  check('帶子講的是那一筆的標的', band.text, 'ES1! 還沒填結果');
  check('🔴 晶片走共用模組的三顆（不自己寫一份清單）',
    band.chips, ['達到目標', '觸及保護價', '打平出場']);
  check('🔴 只有一筆在等 → 不印「還有 N 筆」', band.moreHidden, true);
  check('🔴 新快訊的主動線一步不變（兩顆按鈕都還在）',
    band.actions, ['略過', '進入決策']);
  check('🔴 帶子不得搶焦點', band.focusInBand, false);
  // 🔴 補填 ≠ 補記：這條帶不得把人導去那張表單。
  check('🔴 帶子不得出現「補記」那條路（那是把一下變成八下）',
    /補記/.test(band.sheetText), false);
  check('🔴 不得用倒數／逾期的措辭', /逾期|過期|剩餘|倒數/.test(band.text), false);

  // ── 點一下 → 就地收起、不跳頁、真的寫進 store ──
  await rp.evaluate(() => {
    document.querySelector('#pendingBandChips [data-trade-result="profit_taken"]').click();
  });
  // 🔴 **導頁要從 Playwright 這一側等一下再問。** 原本是在同一個
  //    `evaluate` 裡讀 `location.href` 比對 —— 而 `location.href = …` 之後
  //    導頁是**非同步**的，那一行讀到的還是舊值，所以「不跳頁」那條
  //    **綠得理由不對**：它讀得太早。2026-10-15 反向驗證抓到
  //    （破壞「填完跳頁」時它照樣綠，真正的症狀變成後面 evaluate 拋出去）。
  await rp.waitForTimeout(700);
  const navigated = !rp.url().includes('decision-alert');
  check('🔴 **不跳頁**（跳頁會把人從新快訊上扯走）', navigated, false);
  // ⚠️ 真的被導走的話**先導回來**，否則後面兩個情境會對著 /v3/ 點
  //    `#btnSingle`（那顆在新頁上不存在）→ click timeout → 整支拋掉，
  //    於是失敗數不可信。斷言該紅的已經紅了，剩下的要能跑完才有意義。
  if (navigated) {
    await rp.goto(`${base}/apps/preview/decision-alert.html`, { waitUntil: 'domcontentloaded' });
    await rp.waitForTimeout(400);
  }

  // ⚠️ 真的被導走的話下面讀不到那些元素 —— 容錯，讓該紅的那條去紅，
  //    不要讓行程去死（同 PLAYBOOK：會拋的解參考會無聲拆掉它後面的守門）。
  const after = await rp.evaluate(() => {
    const txt = (sel) => { const n = document.querySelector(sel); return n ? n.textContent.trim() : '(頁面不在了)'; };
    let all = [];
    try { all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1')) || []; } catch (e) { all = []; }
    const find = (sym) => { const r = all.find((x) => x.symbol === sym); return r ? r.tradeResult : '(找不到)'; };
    const band = document.getElementById('pendingBand');
    const sheet = document.getElementById('entrySheet');
    return {
      stored: find('ES1!'),
      // 另一筆**不准被碰到**
      other: find('NQ1!'),
      bandHidden: band ? band.hidden : '(頁面不在了)',
      sheetOpen: sheet ? sheet.classList.contains('show') : '(頁面不在了)',
      log: txt('#logList .log-item .log-type'),
    };
  });
  check('點一下就把結果寫進去了', after.stored, 'profit_taken');
  check('🔴 只動那一筆，別人的結果不准被碰到', after.other, 'stopped_out');
  check('🔴 填完就地收起（沒有別的在等了）', after.bandHidden, true);
  check('🔴 而且面板還開著，新快訊的流程沒有被打斷', after.sheetOpen, true);
  check('🔴 事件鏈上是中文的「結果補填」，不是 fallback 印出的英文 kind',
    after.log, '結果補填');

  // ── 兩筆在等 → 仍然只講一筆，但說得出還有幾筆 ──
  // ⚠️ 帶子在**開面板時**渲染，所以改完 store 要關掉再開一次 ——
  //    直接改 localStorage 不會讓畫面自己更新（那是對的：它不該輪詢）。
  await rp.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'));
    all.forEach((r) => { r.tradeResult = 'pending'; });
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(all));
  });
  // 🔴 **重載，不要用「略過 → 再模擬一則」來讓帶子重畫。**
  //    那條路會撞到同標的冷卻（面板根本沒重開），於是讀到的是上一次渲染的
  //    殘留 —— 而且第三輪那顆 click 會因為面板蓋住而 timeout 把腳本拋掉
  //    （2026-10-15 實際踩到）。`addInitScript` 有 `__seeded` 旗標，
  //    重載不會覆寫我剛改好的 store。
  await rp.reload({ waitUntil: 'domcontentloaded' });
  await rp.waitForTimeout(400);
  await rp.click('#btnSingle');
  await rp.waitForTimeout(600);
  const two = await rp.evaluate(() => ({
    text: document.getElementById('pendingBandText').textContent.trim(),
    chipGroups: document.querySelectorAll('#pendingBandChips').length,
    chips: document.querySelectorAll('#pendingBandChips .result-chip').length,
    more: document.getElementById('pendingBandMore').hidden
      ? '(沒印)' : document.getElementById('pendingBandMore').textContent.trim(),
    href: document.getElementById('pendingBandMore').getAttribute('href'),
  }));
  check('🔴 兩筆在等時，帶子仍然只講一筆（最新的那筆）',
    /^NQ1!|^ES1!/.test(two.text) && two.chips === 3, true);
  check('🔴 而且說得出還有幾筆', two.more, '還有 1 筆 · 到決策紀錄補');
  check('那條路連到 Session 頁', two.href, '/v3/#session');

  // ── 一筆都沒在等 → 整條帶不存在 ──
  await rp.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('tenki.alert.outcomes.v1'));
    all.forEach((r) => { r.tradeResult = 'profit_taken'; });
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify(all));
  });
  await rp.reload({ waitUntil: 'domcontentloaded' });
  await rp.waitForTimeout(400);
  await rp.click('#btnSingle');
  await rp.waitForTimeout(600);
  const none = await rp.evaluate(() => ({
    hidden: document.getElementById('pendingBand').hidden,
    actions: [...document.querySelectorAll('#entrySheet .sheet-actions .btn')]
      .filter((x) => x.getBoundingClientRect().width > 0).length,
  }));
  check('🔴 一筆都沒在等 → 整條帶不存在（不留一個空槽）', none.hidden, true);
  check('而主動線照樣完整', none.actions, 2);

  await rp.close();
}

// ══════════════════════════════════════════════════════════════
// 收束頁的「期間離開」：次數是真的，時長不一定
// ══════════════════════════════════════════════════════════════
// founder 2026-10-27 截圖：`期間離開 1 次 · 4922:05`（82 小時）。
// iOS 把 App 清出記憶體之後回來，那段量到的是「隔多久才開 App」。
// /v3/ 的 accrueAway 認出來就不累加、改立 `awayUnbounded` 旗子，
// 這裡驗讀端有沒有照著說 —— **而且不得夾一個上限值充數**。
for (const [label, rec, want] of [
  ['超過上限的那段離開', { awayCount: 1, awayMs: 0, awayUnbounded: true }, '1 次 · 時長不可知'],
  ['正常的離開照舊印時長', { awayCount: 3, awayMs: 251000, awayUnbounded: false }, '3 次 · 04:11'],
  ['舊紀錄沒有這一欄 → 行為不變', { awayCount: 2, awayMs: 65000 }, '2 次 · 01:05'],
]) {
  // ⚠️ 這支沒有 `ctx` —— 分頁一律從 `browser.newPage()` 開（第 619/699 行同形）。
  const rp = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await rp.addInitScript((r) => {
    const ts = Date.now();
    localStorage.setItem('tenki.alert.outcomes.v1', JSON.stringify([Object.assign({
      ts, symbol: 'ES1!', templateId: 'MANCINI_FBD', outcomeTag: 'judged_stood_down',
      durationSec: 314, sameSymbolUpdates: 1, source: 'alert', originAlertId: 'away-1',
    }, r)]));
    localStorage.setItem('tenki.alert.return.v1', JSON.stringify({ ts, at: Date.now() }));
  }, rec);
  await rp.goto(`${base}/decision-alert/#result`, { waitUntil: 'domcontentloaded' });
  await rp.waitForTimeout(1200);
  // 🔴 依**標籤**找那一列再讀值 —— 不拿整段 textContent 比字串。
  //    呈現改版時前者會老實地紅，後者會變成一條默默失效的死斷言
  //    （decision-chain.mjs:461 已經被這件事咬過一次）。
  const got = await rp.evaluate(() => {
    const row = [...document.querySelectorAll('#resultRecapList .result-recap-row')]
      .find((r) => r.querySelector('.rc-label')?.textContent === '期間離開');
    return row ? (row.querySelector('.rc-value')?.textContent ?? '').trim() : null;
  });
  check(`🔴 ${label}`, got, want);
  // 夾值會變成「他離開了剛好 30:00」的謊 —— 那正是這次拒絕的做法。
  if (rec.awayUnbounded) check('   而且不得夾一個上限值充數', /30:00/.test(got || ''), false);
  await rp.close();
}

// ══════════════════════════════════════════════════════════════
// 🔴 過期的讀數不得穿 SECURED／ACTIVE 的顏色（2026-12-12 founder 實機截圖）
//
// 那一屏同時在說兩件相反的事：圓心寫「讀數已過期」、教練卡寫「描述的不一定
// 是現在」，而環是全飽和的金→綠→青、「Clear」穿著帶位色 cyan。
// `stale` 當時算出來了，卻只被用在三個地方（圓心那行字、CTA、信心膠囊）——
// **顏色從來沒被問過**，而顏色在這個產品裡會宣稱事實
// （CLAUDE.md：gold = SECURED、cyan = ACTIVE）。
//
// 🔴 這一段一定要有**新鮮的對照組**。只驗過期那一邊的話，哪天整個環被改壞
//    （兩種狀態都灰）它照樣全綠 —— 那就是一條死斷言。
// ══════════════════════════════════════════════════════════════
console.log('\n── 🔴 過期讀數的顏色 ──');
{
  const BAND_CLEAR = 'rgb(0, 180, 216)';   // BAND_COLOR_V6.clear #00B4D8
  const probe = async (ageMs) => {
    const sp = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await sp.addInitScript((age) => {
      localStorage.setItem('tenki.readiness.reading.v1', JSON.stringify({
        band: 'clear', confidence: 'high', ts: Date.now() - age,
        baselineDays: 1, baselineScans: 1,
      }));
    }, ageMs);
    await sp.goto(`${base}/v3/`, { waitUntil: 'domcontentloaded' });
    await sp.waitForTimeout(3600);   // splash AUTO_DISMISS_AT = 2400ms
    const got = await sp.evaluate(() => {
      const edge = document.querySelector('.tl-edge');
      const score = document.getElementById('edgeScoreReveal');
      const wrap = document.querySelector('.ring-outer-wrap');
      const cs = (el) => el ? getComputedStyle(el) : null;
      return {
        staleClass: !!edge && edge.classList.contains('stale-reading'),
        noReadingClass: !!edge && edge.classList.contains('no-reading'),
        scoreText: score ? score.textContent.trim() : null,
        scoreColor: score ? cs(score).color : null,
        zoneText: (document.getElementById('edgeTraceZone') || {}).textContent || null,
        ringOpacity: wrap ? Number(cs(wrap).opacity) : null,
        ringFilter: wrap ? cs(wrap).filter : null,
      };
    });
    await sp.close();
    return got;
  };

  const fresh = await probe(60e3);          // 1 分鐘前 —— 新鮮
  const stale = await probe(44 * 60e3);     // 44 分鐘前 —— 過了 15 分鐘門檻

  // ── 前提：兩邊都真的量到東西，而且真的分成了兩種狀態 ──
  checkTruthy2(`新鮮那一邊量得到環（opacity=${fresh.ringOpacity}）`, fresh.ringOpacity !== null);
  check('🔴 新鮮的讀數不帶 stale-reading', fresh.staleClass, false);
  check('🔴 過期的讀數帶 stale-reading', stale.staleClass, true);
  // 過期 ≠ 沒有讀數 —— 兩件事分開講，class 名也不得混用。
  check('🔴 過期不得被當成「沒有讀數」', stale.noReadingClass, false);

  // ── 字留著（它是事實），顏色拿掉（它是現在式的宣稱）──
  check('過期時「Clear」這個字仍然在（讀數是發生過的事實）', stale.scoreText, 'Clear');
  check('圓心仍然說得出它過期了', (stale.zoneText || '').trim(), '讀數已過期');
  check('🔴 新鮮時才穿帶位色（對照組，否則下面那條是死斷言）', fresh.scoreColor, BAND_CLEAR);
  check(`🔴 過期時不得穿帶位色（實際 ${stale.scoreColor}）`, stale.scoreColor === BAND_CLEAR, false);
  // 🔴 退回去的那個顏色也不得是語彙裡有主人的任何一個。
  //    gold = SECURED、cyan = ACTIVE、綠 = success、燒橙 = Strain。
  const OWNED = ['rgb(0, 180, 216)', 'rgb(194, 112, 61)', 'rgb(52, 199, 89)'];
  check(`🔴 而且退回去的顏色沒有主人（實際 ${stale.scoreColor}）`,
    OWNED.includes(stale.scoreColor), false);

  // ── 環真的降下來了 ──
  checkTruthy2(`🔴 過期時環降下來（新鮮 ${fresh.ringOpacity} → 過期 ${stale.ringOpacity}）`,
    stale.ringOpacity !== null && fresh.ringOpacity !== null
    && stale.ringOpacity < fresh.ringOpacity - 0.2);
  checkTruthy2(`🔴 而且降的是彩度不只是透明度（實際 ${stale.ringFilter}）`,
    /saturate/.test(stale.ringFilter || ''));
  check('新鮮時環不降彩度（對照組）', /saturate\(0\.15\)/.test(fresh.ringFilter || ''), false);
}

console.log(`\n${fail === 0 ? '🟢' : '🔴'} pass=${pass} fail=${fail}`);
await browser.close();
server.close();
process.exit(fail === 0 ? 0 : 1);
