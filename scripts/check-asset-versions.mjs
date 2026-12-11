#!/usr/bin/env node
/**
 * 改了被 `?v=` 引用的 preview 資產，就必須 bump 那個字串。
 *
 * ═══════════════════════════════════════════════
 * 為什麼要有這一道閘
 * ═══════════════════════════════════════════════
 * `docs/PLAYBOOK.md` §6 已經有這條規則（「改 preview JS 必 bump `?v=`」），
 * 而它自己就記著 2026-08-01 漏過一次。2026-12-11 又漏一次：
 * `decision-outcome.js` 加了 FBD 確認的函式，兩個引用它的頁面還寫著 `?v=do17`。
 *
 * 🔴 **後果不是「看不到新功能」，是畫面拋。** 新的 HTML 在頂層就呼叫
 *    `window.TENKI_OUTCOME.nonAcceptanceThreshold()`；回訪者（尤其
 *    「加入主畫面」的 PWA）拿到快取的舊 JS 時那個函式不存在 →
 *    TypeError → 整個判定面板開不起來。
 *
 * 🔴 **而本機、CI、每一支 harness 都不會紅** —— 它們每次都是全新載入。
 *    只有「上次開過這個網址的人」會中，也就是只有 founder 會中。
 *    一條只有真人會踩到的規則，寫第三遍散文不會讓它被遵守；
 *    所以它變成一道閘。
 *
 * ═══════════════════════════════════════════════
 * 判準
 * ═══════════════════════════════════════════════
 * 對每一個在 `apps/preview/**\/*.html` 裡被 `?v=` 引用的資產：
 *   該檔相對 base 有改動  ＋  `?v=` 字串沒變  →  紅。
 *
 * ⚠️ base 是 `origin/main`（取不到就退 `main`）。兩個都取不到時
 *    **跳過並說出來** —— 把「量不到」當成「通過」是這個 repo 的禁區，
 *    但把它當成「失敗」會讓淺 clone 的環境永遠紅。說出口，兩邊都不假裝。
 *
 * ⚠️ base 上不存在的資產（這一輪新增的）跳過：沒有舊版本可供快取，
 *    也就沒有陳舊可言。
 *
 * ⚠️ 同一個資產被多個頁面引用時**每一處都要 bump**。只改一處的話，
 *    另一頁會繼續供舊檔 —— 那正是 2026-12-11 的形狀（兩頁都寫 do17）。
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { globSync } from 'node:fs';
import path from 'node:path';

/** 跑 git，失敗回 null（不讓這道閘自己爆掉）。 */
function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

/** 找一個比較基準。 */
function resolveBase() {
  for (const ref of ['origin/main', 'main']) {
    if (git(['rev-parse', '--verify', '--quiet', ref])) return ref;
  }
  return null;
}

/** `<script src="x.js?v=t">` / `<link href="x.css?v=t">` 的所有引用。 */
const REF = /(?:src|href)="([^"?]+\.(?:js|css))\?v=([A-Za-z0-9_.-]+)"/g;

/**
 * 把 HTML 裡的引用路徑解析成 repo 相對路徑。
 *
 * 絕對路徑 `/preview/x.js` 走 Vercel 的 rewrite → `apps/preview/x.js`。
 * 相對路徑則相對於那個 HTML 自己的目錄。
 */
function resolveAsset(htmlFile, ref) {
  if (ref.startsWith('/preview/')) return path.join('apps/preview', ref.slice('/preview/'.length));
  if (ref.startsWith('/')) return null; // 其他絕對路徑不是 preview 資產，不管
  return path.normalize(path.join(path.dirname(htmlFile), ref));
}

/** 某個檔案在 base 與工作區之間有改動嗎。 */
function changedSince(base, file) {
  // `--quiet` 有差異時以 1 離開，所以用 exit code 判斷。
  try {
    execFileSync('git', ['diff', '--quiet', base, '--', file], { stdio: 'ignore' });
    return false;
  } catch {
    return true;
  }
}

/** 這個檔案在 base 上存在嗎。 */
function existsAtBase(base, file) {
  return git(['cat-file', '-e', `${base}:${file}`]) !== null;
}

const base = resolveBase();
if (base === null) {
  console.log('⚠️  找不到 origin/main 或 main —— 跳過 ?v= 檢查（不是通過，是沒量）。');
  process.exit(0);
}

const htmlFiles = globSync('apps/preview/**/*.html');
/** 資產 → 它在各頁的引用（含目前與 base 的 token）。 */
const refs = new Map();

for (const html of htmlFiles) {
  const now = readFileSync(html, 'utf8');
  const atBase = git(['show', `${base}:${html}`]) ?? '';
  /** 同一份 HTML 在 base 上的 token 表。 */
  const baseTokens = new Map();
  for (const m of atBase.matchAll(REF)) baseTokens.set(m[1], m[2]);

  for (const m of now.matchAll(REF)) {
    const [, ref, token] = m;
    const asset = resolveAsset(html, ref);
    if (asset === null) continue;
    if (!refs.has(asset)) refs.set(asset, []);
    refs.get(asset).push({ html, ref, token, baseToken: baseTokens.get(ref) ?? null });
  }
}

const problems = [];
let audited = 0;

for (const [asset, sites] of [...refs].sort()) {
  if (!existsAtBase(base, asset)) continue;     // 這一輪新增的資產，沒有舊快取
  if (!changedSince(base, asset)) continue;      // 沒改就沒事
  audited += 1;
  for (const s of sites) {
    // base 上沒有這個引用 ＝ 這一處是新加的 <script>，沒有陳舊可言。
    if (s.baseToken === null) continue;
    if (s.baseToken === s.token) {
      problems.push(
        `${asset} 改過了，但 ${s.html} 還寫著 ?v=${s.token}（base 也是 ${s.baseToken}）`,
      );
    }
  }
}

if (problems.length) {
  console.error('\n🔴 改了 preview 資產卻沒 bump ?v= —— 回訪者與 PWA 會拿到舊檔：\n');
  for (const p of problems) console.error('   · ' + p);
  console.error(`
   後果不是「看不到新功能」，是畫面可能直接拋：新 HTML 呼叫舊 JS 沒有的
   函式 → TypeError。本機與 CI 永遠看不到（它們每次都全新載入）。

   修法：把那個 ?v= 換成一個新字串（引用它的**每一處**都要換），
   並提醒 founder 硬重載一次。規則全文見 docs/PLAYBOOK.md §6。
`);
  process.exit(1);
}

console.log(`✓ ?v= 與改動對齊（base ${base}，這一輪動過 ${audited} 個被版號引用的資產）`);
