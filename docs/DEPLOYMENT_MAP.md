# DEPLOYMENT_MAP.md

> Last updated: 2026-07-12
> Machine-readable companion: `docs/DEPLOYMENT_MAP.json`
> ⚠️ **改本檔必須同步 `DEPLOYMENT_MAP.json`（反之亦然）** — f21bcd2 曾只改 .md 漏改 .json，漂移了三天才被健檢抓到。

## 🚀 白話版（founder 日常只要記這段）

**主規則：手機上的固定網址，只顯示已 merge 進 `main` 的東西。**

0. **裝到主畫面的那顆 icon 只能是 `https://tenki-emotion-app.vercel.app/app/`**（啟動路由）。
   它自己不是畫面 —— 讀 `tenki.app.onboarded.v1` 決定去 `/preview/`（首次）還是 `/v3/`（回訪）。
   ⚠️ iOS 在「加到主畫面」那一刻就把 manifest 快照了，**改 start_url 不會動到已安裝的 icon**，
   要刪掉重裝才會生效。
1. 手機看效果開這兩個：
   - `https://tenki-emotion-app.vercel.app/v3/` → 最新 v3 UI（Today + 5-Tab）
   - `https://tenki-emotion-app.vercel.app/preview/` → Soul Scan 臉部基線建立（Face ID 式，真實前鏡頭）
   - `https://tenki-emotion-app.vercel.app/story/` → 高質感滾動式敘事 landing page（Hero/Story/Dashboard 預覽，CTA 連回 /preview/ 與 /v3/）🔒 Hero locked（見 SYSTEM.md §8）
2. 根網址 `/` 會 307 redirect 到 `/story/`（Hero 正式門面，隨 `main` 更新）。舊版 apps/web 已退居門面，深層路徑仍由 catch-all `/(.*)` 服務。
3. `apps/mobile` 在任何網址都看不到（RN app，要等實機/TestFlight）。想在手機瀏覽器看到的東西，做在 `apps/preview/`。
4. 分工：**Antigravity（桌機）** 在 `feat/*` 分支做功能畫面 → **Claude Code（手機/雲端）** 開 PR、跑驗證、merge → merge 後 1-2 分鐘固定網址更新。
5. merge 前想先看：手機打開 GitHub PR 頁，Vercel bot 留言裡就有該分支的 preview 連結，點了即看。
6. CI（lint + typecheck + 全部測試）紅燈就不要 merge。

## TL;DR

One domain, multiple routes. The mobile app has no public URL yet.

```
tenki-emotion-app.vercel.app
├── /                         → 307 redirect → /story/  ⭐ Hero front door (apps/web demoted)
├── /app/                     → apps/preview/app.html  ⭐ PWA 啟動路由（manifest start_url，裝 icon 用這個）
├── /v3/                      → apps/preview/v6/       ✨ v3 entry (founder's pick)
├── /preview/                 → apps/preview/soul-enroll.html  ✨ Soul Scan front door (live camera)
├── /preview/v6/              → apps/preview/v6/       🔧 v6 Today (= /v3/, twin path)
├── /preview/soul-enroll.html → apps/preview/          ✨ Soul Scan (direct path, = /preview/)
├── /story/                   → apps/preview/story.html ✨ Cinematic scroll-narrative landing page 🔒 Hero locked
├── /decision-alert/          → apps/preview/decision-alert.html 🔧 外部快訊 → 決策入口 demo（模擬 TradingView 快訊）
├── /plan/                    → apps/preview/trade-plan.html 🔧 盤前計劃清單（原文進、原文出）
├── /finger/                  → apps/preview/finger-baseline.html 🔧 手指 PPG 90 秒基線校準（真相機實走）
├── /drift/                   → apps/preview/drift-alert.html 🔧 Drift Alert 偏移預警 demo（個人決策雷達 flagship）
│     ├── #result             → 判定完的回程收束頁（讀 tenki.alert.return.v1）
│   （快訊選完模板 → 交棒 → /v3/#decision 起跑計時器 → 判定 → 回到上面那條）
```

## Canonical URL Map

| URL | Source | Purpose | Status |
|-----|--------|---------|--------|
| `https://tenki-emotion-app.vercel.app/` | 307 → `/story/` | **Hero 正式門面** — root 導向 `/story/` 的 Hero（Read your edge…）。apps/web 已退居，深層路徑仍由 catch-all 服務 | ⭐ Front door |
| `https://tenki-emotion-app.vercel.app/` (legacy) | `apps/web/` | 舊 web prototype v51.1，現僅由 `/(.*)` catch-all 服務深層路徑（root 已導向 Hero） | 🔒 Frozen |
| `https://tenki-emotion-app.vercel.app/app/` | `apps/preview/app.html` | **PWA 啟動路由** — manifest 的 `start_url`，被安裝的就是這個網址。零外部相依（底色 inline，蓋掉 iOS 冷啟動白閃），只做一個判斷：有 `tenki.app.onboarded.v1`（或任一 legacy 使用痕跡）→ `/v3/`，否則 → `/preview/`。storage 讀不到時走 `/v3/` | ⭐ App front door |
| `https://tenki-emotion-app.vercel.app/v3/` | `apps/preview/v6/index.html` | **v3 主入口** — Today + 5-Tab Nav + FDCB,v3 nomenclature 已對齊 (Clear/Neutral/Strain) | ✨ Founder 認可,active dev |
| `https://tenki-emotion-app.vercel.app/preview/` | `apps/preview/soul-enroll.html` | **Soul Scan 臉部基線建立門面**（Face ID 式，真實前鏡頭 + live gates，對應 mobile FSM） | ✨ Front door, active dev |
| `https://tenki-emotion-app.vercel.app/preview/soul-enroll.html` | `apps/preview/soul-enroll.html` | Soul Scan 直接路徑（內容同 `/preview/` 門面） | ✨ Active dev |
| `https://tenki-emotion-app.vercel.app/preview/v6/` | `apps/preview/v6/index.html` | 同 `/v3/`,並列舊路徑保留以避免 share-link 失效 | 🔧 Active dev |
| `https://tenki-emotion-app.vercel.app/preview/brand/` | `apps/preview/brand/index.html` | TENKI 品牌標誌（Resonance Ensō）預覽 — variants / lockups / 使用規則 | ✅ Active |
| `https://tenki-emotion-app.vercel.app/brand/*` | `brand/`（repo 根目錄） | 品牌靜態資產直達（logo/icon/favicon/marketing，vercel.json rewrites） | ✅ Active |
| `https://tenki-emotion-app.vercel.app/story/` | `apps/preview/story.html` | 高質感滾動式敘事 landing page — Hero 進場（🔒 Hero locked，見 SYSTEM.md §8）、ScrollTrigger 產品故事、Login→Dashboard 轉場、嵌入 `/v3/` 的 Dashboard 預覽,CTA 連回 `/preview/` 與 `/v3/` | ✨ Active dev · 🔒 Hero locked |
| `https://tenki-emotion-app.vercel.app/decision-alert/` | `apps/preview/decision-alert.html` | 外部快訊 → 決策入口 demo — 模擬 TradingView 快訊走 delivery policy（zone 閘門/冷卻/聚合）→ Decision Entry Panel → 模板建議 → 浮動決策計時條 → 事件鏈 log；「連接真實快訊」模式輪詢 `/api/alerts`。規格：`docs/TRADINGVIEW-ALERT-SPEC.md` | 🔧 Founder demo |
| `https://tenki-emotion-app.vercel.app/plan/` | `apps/preview/trade-plan.html` | **盤前計劃清單** — 他自己打進來的價位＋原文（🔴 一行＝一個做法，同一個價位可以有兩行），外加一段管整天的表頭。快訊到達同一個價位時 `/decision-alert/` 讀回原文。只存本機、整條免費、TENKI 不排序不評價。契約 `domain/src/contracts/trade-plan.ts`，規格 `docs/research/PLAN-BINDING-2026-12.md` §8 | 🔧 Founder demo |
| `…/v3/#decision` | `apps/preview/v6/index.html` | **從快訊交棒過來的決策計時器入口**（2026-08-20）。讀 `tenki.v6.handoff.v1` 後直接起跑那一筆決策（帶標的、`originAlertId`、關鍵價位），走結構守望而非倒數。規格：`docs/TRADINGVIEW-ALERT-SPEC.md` | 🔧 Founder demo |
| `https://tenki-emotion-app.vercel.app/finger/` | `apps/preview/finger-baseline.html` | **手指 PPG 基線校準**（2026-09-11）— 🔗 **入口：`/v3/` Today 的信心膠囊「信心中 · 提升精度 ›」**；結果頁有「回到 Today」走回去（2026-10-28 接線前這一頁是孤島，產品裡沒有路走得到）。 真的取後鏡頭、90 秒、跑**引擎自己的** PPG pipeline：即時品質 reasons → 三項讀數（讀不到就是「—」並說明理由）→ 這次重複性與雜訊底線。🔴 頁面載的 `apps/preview/engine/` 是 `scripts/build-preview-ppg.mjs` 從 `packages/engine/src` **編出來的**，不是手抄鏡射；改 TS 沒重建，`scripts/preview-finger.mjs` 會紅。⚠️ iOS Safari 無 torch API，訊號較弱，品質門檻不因此放寬。規格：`docs/PHONE-PPG.md` | 🔧 Founder 實走 |
| `https://tenki-emotion-app.vercel.app/drift/` | `apps/preview/drift-alert.html` | **Drift Alert 偏移預警**（2026-09-09，個人決策雷達 flagship）— 把使用者跟他自己比：偏移量 → 證據 X 光（樣本數/天數/provenance/信心理由）→ 校準證明（含「沒有明顯改變」）→ 決策分身 → 決策黑盒子事件鏈。判定全部來自 `apps/preview/drift.js`（engine `intelligence/` 的鏡射，`scripts/preview-drift.mjs` 逐一比對常數）。合成資料，無真實掃描。規格：`docs/DECISION-INTELLIGENCE.md` | 🔧 Founder demo |
| `…/decision-alert/#result` | `apps/preview/decision-alert.html` | **判定完的回程收束頁**（2026-08-20）。讀 `tenki.alert.return.v1` 找出那筆紀錄並開收束頁；**只顯示不落地**（紀錄是計時器那邊寫的）。規格：同上 | 🔧 Founder demo |
| `https://tenki-emotion-app.vercel.app/api/channel` | `api/channel.ts`（serverless function） | 頻道配對端點（POST）— 生成專屬 webhook 連結（capability URL，30 天滑動 TTL）。未來 Premium entitlement 驗證掛載點 | ✅ Active（需 Upstash） |
| `https://tenki-emotion-app.vercel.app/api/alert` | `api/alert.ts`（serverless function） | TradingView webhook 接收端（POST，`?ch=` 頻道驗證，per-channel 暫存 50 筆/24h）。設定：`docs/TRADINGVIEW-SETUP.md` | ✅ Active（需 Upstash） |
| `https://tenki-emotion-app.vercel.app/api/alerts` | `api/alerts.ts`（serverless function） | 裝置輪詢端點（GET，`?ch=&since=`），遞送判定留在裝置端 | ✅ Active（需 Upstash） |
| `https://tenki-emotion-app.vercel.app/api/subscribe` | `api/subscribe.ts`（serverless function） | Web Push 訂閱端點（POST 存、DELETE 移除，`?ch=`）。新快訊時 `api/alert.ts` 主動推播到已訂閱裝置。設定：`docs/TRADINGVIEW-SETUP.md §7`（需 VAPID env） | ✅ Active（需 Upstash + VAPID） |
| `https://tenki-emotion-app.vercel.app/api/open-count` | `api/open-count.ts`（serverless function） | **裝置回報端點**（POST，`?ch=`，body `{ openCount }`，2026-10-30）— 今天還有幾筆決策沒填結果。🔴 這是關於決策**唯一**離開裝置的東西：一個整數＋一個時間戳，沒有標的／結果／判定。存在的理由是收束提醒必須「確知」而不是猜（`docs/DECISION-RECORD-LOOP.md` §4 L2） | ✅ Active（需 Upstash） |
| `https://tenki-emotion-app.vercel.app/api/digest` | `api/digest.ts`（serverless function） | **收束提醒的排程端點**（GET，`Authorization: Bearer $CRON_SECRET`，2026-11-02）— Vercel Cron 每天 UTC 01:00 打一次（＝ ET 20:00／21:00，兩種 DST 下都是收市後的同一個交易日；也是 UTC+8 的早上 9 點）。判準全在 `domain/src/policies/digest-push.ts`；一天最多一則，連續 3 天沒反應就停。深連結 `/v3/#session` | ✅ Active（需 Upstash + VAPID + CRON_SECRET） |
| `https://tenki-emotion-app.vercel.app/api/waitlist` | `api/waitlist.ts`（serverless function） | **搶先名單端點**（POST，body `{ email }`，2026-11-16）— 入口是 `/story/` 頁尾的表單。只存地址與首次送出時間（Upstash hash `tenki:waitlist:v1`），旁邊不放頻道、讀數或來源位址；重複送出回同一個答案。每網路每小時 10 次。規則：`domain/src/policies/waitlist.ts`。名單在 Upstash 主控台的 Data Browser 看那一把 key | ✅ Active（需 Upstash） |

## Routing (vercel.json)

```json
{
  "/v3/":          "apps/preview/v6/index.html",
  "/v3/(.*)":      "apps/preview/v6/$1",
  "/story/":        "apps/preview/story.html",
  "/story/(.*)":    "apps/preview/$1",
  "/preview/":      "apps/preview/soul-enroll.html",
  "/preview/(.*)":  "apps/preview/$1",
  "/decision-alert/":     "apps/preview/decision-alert.html",
  "/decision-alert/(.*)": "apps/preview/$1",
  "/finger/":             "apps/preview/finger-baseline.html",
  "/drift/":              "apps/preview/drift-alert.html",
  "/drift/(.*)":          "apps/preview/$1",
  "/":             "apps/web/index.html",
  "/(.*)":         "apps/web/$1"
}
```

The catch-all `/*` → `apps/web/$1` handles legacy asset loading.

### Why `/v3/` is a shadow route (not root yet)

2026-05-11:Founder review 確認 `apps/preview/v6/` 是 v3 設計方向的最佳載體,
根 URL `/` 現在 307 redirect 到 `/story/`(Hero 門面);apps/web 深層 share link 仍由 catch-all `/(.*)` 服務,不會失效。
`/v3/` 作為**影子入口**並列存在 1-2 週,確認 v6 沒有遺漏功能後,再獨立 commit
把 `/` 切到 v6。不切根路由是最小不可逆操作策略。

## Mobile App Identity

| Field | Value |
|-------|-------|
| Name | TENKI Core |
| Slug | tenki-core |
| iOS Bundle ID | com.tenki.core |
| Android Package | com.tenki.core |
| URL Scheme | tenki:// |
| Public URL | (retired 2026-07-03 — Expo Web 審查載具退場，無公開網址) |
| EAS / TestFlight | **Not configured** |

## Branch → Deploy Strategy

| Branch Pattern | Vercel Behavior |
|---------------|----------------|
| `main` | Production auto-deploy (all URLs above) |
| `hotfix/*`, `claude/*`, `feat/*` | Preview auto-deploy (unique URL per push) |

Preview URL format: `tenki-emotion-app-<hash>-poshen10s-projects.vercel.app`

## AI Collaboration Rules

1. **"The deployed site"** → ask which route: `/`, `/preview/`, or `/preview/v6/`
2. **Do not modify** `apps/web/` — it's frozen
3. **Do not assume** a public mobile URL exists
4. **Do not invent** Expo share URLs or TestFlight links from the slug
5. **When adding a new URL** → update both this file and `DEPLOYMENT_MAP.json`

## Known Issues

| Route | Issue | Fix |
|-------|-------|-----|
| (none) | | |

## External URLs To Register

| URL | Owner | Source | Purpose | Status |
|-----|-------|--------|---------|--------|
| (none registered yet) | | | | |
