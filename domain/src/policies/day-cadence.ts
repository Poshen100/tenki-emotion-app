/**
 * @module domain/policies/day-cadence
 * @description Machine-readable form of the daily cadence rules in
 * `docs/TRADING-METHODOLOGY.md` §6.1 — stop after the first win, take a second
 * shot after a loss, stand down after two losses.
 *
 * These are the highest-leverage behavioural rules in the whole method and
 * they were previously unenforceable: nothing persisted said how a decision
 * ended (see `contracts/trade-result`). Without this, a winning first trade
 * was followed by business as usual — the product was helping the trader break
 * their own rule.
 *
 * ⚠️ This policy reports STATE, never instructions. It exists to let a surface
 * state a fact ("today's 2nd decision · the previous one stopped out") and, at
 * most, fold an alert into the silent area. It must never block a decision, and
 * per §10 item 3 (勝率語言已禁) its inputs must never become a win rate.
 *
 * ─── Profit protection mode (founder 2026-12-12) ───
 * A winning first trade is not one state but three, because the method's own
 * rule has a key: "I have to sit on the runner and do nothing all day… I can
 * take a second trade only IF the runner stops out below break-even AND a new,
 * pre-planned setup emerges." Until this read `runnerOutcome`, `stop_after_win`
 * was a dead end — the alert stayed folded even after the structure took the
 * runner out, i.e. the product hid alerts exactly when the method allows a
 * second shot.
 *
 * 🔴 `runner_stopped` is NOT permission to trade. His rule has TWO AND
 * conditions and the second one (a pre-planned setup) landed on 2026-12-14 as
 * a read-only reminder only — the plan is not yet on the record
 * (`docs/research/PLAN-BINDING-2026-12.md` §3 刀 2). So this state may only
 * state the fact that the runner left; releasing the collapse is the whole of
 * its effect, and no copy anywhere may turn it into 「可以再做一筆」.
 *
 * Founder 2026-12-14 supplies a second text of the same cadence table which
 * adds a qualifier the earlier one lacked: 「持有 Runner，停止交易；**只有極少數
 * 情況**會在下午再做一筆」. So the afternoon second trade is rare by his own
 * account, which is independent support for keeping this state mute rather
 * than encouraging. Anyone widening it should have to argue against that line.
 */

import type { RunnerOutcome } from '../contracts/runner-ledger';
import type { DomainTradeResult } from '../contracts/trade-result';
import { countsAsTrade, isLoss, isWin } from '../contracts/trade-result';

/** Timezone the trading day is measured in — the methodology's clock (§6.1). */
export const TRADING_DAY_TZ = 'America/New_York';

/** §6.1 頻率：每天 1–2 筆. Reaching this spends the day's budget. */
export const DAILY_TRADE_BUDGET = 2;

/** A persisted decision, reduced to what the cadence rules need. */
export interface DayCadenceRecord {
  /** When the decision was recorded (Unix ms). */
  ts: number;
  /** Self-reported result, or null for records predating the contract. */
  tradeResult: DomainTradeResult | null;
  /**
   * How the runner ended, when it was reported (`contracts/runner-ledger`).
   *
   * 🔴 Absent is the normal case and must stay absent — see `resolveWinState`
   * for why it may not be read as "no runner".
   */
  runnerOutcome?: RunnerOutcome;
}

/**
 * Where the trader stands in today's cadence.
 *
 * `circuit_break` is deliberately distinct from `day_complete`: two losses is
 * the methodology's explicit stop (§6.1 雙輸熔斷), whereas simply having spent
 * the day's budget is a milder fact.
 *
 * `holding_runner` and `runner_stopped` are the two refinements of
 * `stop_after_win` that the runner ledger can establish; `stop_after_win`
 * remains the state for a win whose runner we cannot locate (`resolveWinState`).
 */
export const DAY_CADENCE_STATES = [
  'fresh',
  'second_chance',
  'stop_after_win',
  'holding_runner',
  'runner_stopped',
  'circuit_break',
  'day_complete',
] as const;
export type DayCadenceState = typeof DAY_CADENCE_STATES[number];

/** Today's cadence position plus a factual line a surface may show verbatim. */
export interface DayCadence {
  /** Decisions that reached the market today (`no_entry` excluded). */
  tradesToday: number;
  state: DayCadenceState;
  /** Factual Chinese context line — states what happened, never what to do. */
  contextZh: string;
}

/**
 * The ET calendar day an instant belongs to.
 *
 * Must NOT reuse `alert-policy`'s `resolveAlertDayKey()` — that one is UTC
 * (`toISOString`), which rolls over at 19:00/20:00 ET and would file an evening
 * trade under tomorrow. §6.1's windows are ET clock times, so the trading day
 * is an ET day. `en-CA` yields YYYY-MM-DD directly; `Intl` handles DST.
 *
 * @param nowMs - Instant to resolve (Unix ms).
 * @returns ET day key in YYYY-MM-DD form.
 */
export function resolveTradingDayKey(nowMs: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TRADING_DAY_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(nowMs));
}

/**
 * Which flavour of the win-stop a winning first trade sits in.
 *
 * 🔴 Only the two outcomes that say **where the runner is** get their own
 * state. `trailed_out`, `cut_early`, `no_runner` and an **unreported** ledger
 * all stay `stop_after_win`, whose line claims nothing about a runner. Mapping them
 * onto `holding_runner` would put 「runner 還在跑」 on screen for a runner he
 * closed himself, never had, or never told us about — `runner-ledger.ts`'s
 * "absence is not a value" applies to copy too, because a state's line is a
 * claim.
 *
 * 🔴 The fall-through is the **locked** side on purpose. `runner_stopped` is
 * the only state that releases the alert collapse, so anything this cannot
 * establish keeps today's behaviour byte for byte.
 *
 * ⚠️ `cut_early` staying locked is the load-bearing line: the rule says the
 * runner *stops out*, not that he cut it. That distinction is the green-to-red
 * entrance, and the existing field already tells the two apart.
 *
 * ⚠️ `trailed_out` (added 2026-12-17) stays locked for the same reason and it
 * is the harder call: a trailing stop *did* take him out, so it looks like
 * `structure_failed`. It is not — he chose where that stop sat, and his rule
 * names the structure, not his own stop. Promoting it would release the alert
 * collapse on a day the method says to sit still.
 *
 * @param runnerOutcome - The reported runner outcome, or undefined.
 * @returns The win-stop state this report supports.
 */
function resolveWinState(runnerOutcome: RunnerOutcome | undefined): DayCadenceState {
  if (runnerOutcome === 'still_running') return 'holding_runner';
  if (runnerOutcome === 'structure_failed') return 'runner_stopped';
  return 'stop_after_win';
}

function contextFor(state: DayCadenceState, tradesToday: number): string {
  switch (state) {
    case 'fresh':
      // 🔴 This line used to read 「今天還沒有決策紀錄」 — false whenever today
      // holds records that did not reach the market. Two stood-down decisions
      // (`no_entry`) leave `tradesToday` at 0, and the surface then told him he
      // had no record of today at all, having just written two. The filter
      // above is `countsAsTrade`, so the only thing this state knows is that
      // nothing today says he entered — so that is all it may say. An
      // alert he dismissed is the same shape, which is how this was found
      // (`docs/research/MANCINI-REVIEW-2026-12.md` §2.2).
      // ⚠️ A legacy record with `tradeResult: null` is unknowable either way;
      // 「沒有進場的紀錄」 stays true for it because no record claims an entry.
      return '今天還沒有進場的紀錄';
    case 'stop_after_win':
      return '今天第 1 筆 · 上一筆達到目標';
    case 'holding_runner':
      return '今天第 1 筆 · runner 還在跑';
    case 'runner_stopped':
      return '今天第 1 筆 · runner 結構失效才出';
    case 'second_chance':
      return '今天第 1 筆 · 已收束';
    case 'circuit_break':
      return '今天 2 筆 · 兩筆都觸及保護價';
    default:
      return '今天已完成 ' + String(tradesToday) + ' 筆';
  }
}

/**
 * Resolves today's cadence position from the decision history.
 *
 * Only today's ET records count, and only ones that reached the market —
 * standing down (`no_entry`) is discipline, not a trade, so it never spends the
 * daily budget. Records are ordered by timestamp before "the first two" is
 * decided, so caller-side array order cannot change the verdict.
 *
 * @param records - All persisted decisions (any order, any day).
 * @param nowMs - Current time (Unix ms).
 * @returns Today's cadence state, trade count, and a factual context line.
 */
export function resolveDayCadence(
  records: readonly DayCadenceRecord[],
  nowMs: number,
): DayCadence {
  const today = resolveTradingDayKey(nowMs);
  const todays = records
    .filter(
      (record) =>
        countsAsTrade(record.tradeResult) && resolveTradingDayKey(record.ts) === today,
    )
    .slice()
    .sort((a, b) => a.ts - b.ts);

  const tradesToday = todays.length;
  let state: DayCadenceState;
  if (tradesToday === 0) {
    state = 'fresh';
  } else if (tradesToday === 1) {
    // 贏停規則 only fires on an actual win; a scratch leaves the second shot open.
    state = isWin(todays[0].tradeResult)
      ? resolveWinState(todays[0].runnerOutcome)
      : 'second_chance';
  } else if (isLoss(todays[0].tradeResult) && isLoss(todays[1].tradeResult)) {
    state = 'circuit_break';
  } else {
    state = 'day_complete';
  }

  return { tradesToday, state, contextZh: contextFor(state, tradesToday) };
}
