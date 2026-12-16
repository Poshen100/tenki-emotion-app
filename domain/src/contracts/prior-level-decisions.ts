/**
 * @module domain/contracts/prior-level-decisions
 * @description The decisions he has already made on **this same price level**,
 * read back to him at the moment a fresh alert arrives on it.
 *
 * Why it exists. Founder 2026-12-15 named the loss chain the product is for:
 *
 * > 太急著進場，FOMO 造成過早進場，甚至可能不是 FBD，或是還沒等到 acceptance
 * > 先停損，**再次符合後進場，過度交易**，賠錢。
 *
 * The bolded part — re-entering the same level after being stopped out — was
 * the one link with no surface at all. Not for want of data: `anchorPrice` has
 * been on every watch record since the structure-watch cut. What was missing
 * was that nobody ever read it back.
 *
 * 🔴 **This reads back; it does not count.** No tally, no "2nd time today", no
 * rate, no distribution. The whole longitudinal layer is 刀 3 and founder
 * 2026-12-11 said not to write it yet. A count is also the one thing that
 * would turn his own record into a scoreboard, and a scoreboard at the moment
 * of temptation is a different product.
 *
 * 🔴 **It cannot tell the two cases apart, and must not pretend to.** A price
 * legitimately carries two methods (`trade-plan.ts`: founder's 2026-12-13 plan
 * writes 7042, 6960 and 7015 twice each), so a second decision on one level is
 * either over-trading or the plan's *other* setup executed as written. TENKI
 * does not know which. He does, instantly, the moment he sees his own earlier
 * record — which is exactly why this cut reads back instead of adding a
 * `planLineId` field it would have to interrogate him to fill.
 *
 * ⚠️ Compliance boundary, same as its siblings (`trade-result`,
 * `runner-ledger`, `fbd-confirmation`, `flush-shape`, `alert-dismissal`):
 * this drives no score, no streak and no percentage, and no user-facing copy
 * may evaluate it. Surfaces must not add 「又」「再次」「已經」「注意」 or any
 * other word that reads as a verdict — the value is that the sentence on
 * screen is **his own record**, not TENKI's opinion of it.
 *
 * Full specification: `docs/research/PLAN-BINDING-2026-12.md` §9.
 */

import { countsAsDecision } from './alert-dismissal';

/**
 * How far back a prior decision on the level is still shown.
 *
 * 🔴 **A rolling window, deliberately not a calendar or trading day.**
 * `PLAN-BINDING-2026-12.md` §8.3 already recorded the failure mode once: ES
 * trades overnight, so a day boundary hides last night's 21:00 decision from a
 * 03:00 alert — the exact moment it is worth seeing. The three options were
 * compared by what they do to that alert:
 *
 * | approach | the 03:00 ES alert sees |
 * |---|---|
 * | calendar / trading-day gate | nothing — last night's decision vanishes |
 * | rolling 24h | it, with its timestamp beside it |
 * | no window at all | a 6851 from three weeks ago, as "the same level" |
 *
 * 🔴 This is a **display bound, not a claim about trading days.** The surface
 * prints the timestamp next to the record (§9.3), so the reader can always see
 * how old it is and the window cannot lie about it.
 *
 * ⚠️ Single source. Do not re-derive 24h anywhere else; import this.
 */
export const PRIOR_LEVEL_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * The parts of a stored decision record this contract reads.
 *
 * Narrow on purpose, like `DayCadenceRecord`: every field here is one the
 * record already carries, and this cut adds none.
 */
export interface LevelDecisionRecord {
  /** When the decision was recorded (Unix ms). */
  ts: number;
  /** The instrument the alert carried, when it carried one. */
  symbol?: string | null;
  /**
   * The level this decision watched.
   *
   * 🔴 Three states are distinguishable and must stay that way: the field
   * being **absent** means a countdown decision with no anchor concept at all,
   * `null` means a watch decision whose alert carried no price, and a number
   * is the level. Only the third can match.
   */
  anchorPrice?: number | null;
  /** The judgment, or null for records predating the contract. */
  outcomeTag?: string | null;
  /** What he saw before entering, when he answered (`fbd-confirmation`). */
  fbdConfirmation?: string;
}

/** What the arriving alert knows about itself. */
export interface PriorLevelQuery {
  /** The instrument the alert carried. */
  symbol: string | null | undefined;
  /** The price the alert carried. */
  price: number | null | undefined;
  /** Now, as Unix ms. */
  nowMs: number;
}

/**
 * Normalise an instrument for comparison: trimmed and upper-cased, nothing more.
 *
 * 🔴 Deliberately **not** `offsetKeyForSymbol`. That function folds `ES1!` and
 * ` es1! ` onto `ES` because the non-acceptance offset table is keyed that way;
 * borrowing it here would make one mapping mean two things, which is the trap
 * `trade-plan.ts` already refuses for the 5-point offset.
 *
 * ⚠️ The consequence is accepted and asymmetric on purpose: `ES` and `ES1!`
 * do **not** match, so the surface shows nothing. A false negative hides a
 * fact he can still find in `/v3/`; a false positive would claim two different
 * instruments are one level. In practice both sides come from the same alert
 * pipeline, so they agree — but see §9.2 for the real-hardware check.
 */
function normalizeSymbol(symbol: string | null | undefined): string | null {
  if (typeof symbol !== 'string') return null;
  const t = symbol.trim().toUpperCase();
  return t === '' ? null : t;
}

/**
 * The decisions already made on this level, oldest first.
 *
 * 🔴 Exact price equality — no tolerance, no "closest line". Same rule as
 * `matchPlanLines`, and for the same reason. ⚠️ In particular do not reach for
 * `NON_ACCEPTANCE_OFFSET_POINTS`: that 5 was measured for the danger band's
 * upper edge and the protocol's trigger line.
 *
 * 🔴 Both symbols must be present and equal. `null` on either side is not a
 * match: ES's 6851 and NQ's 6851 are unrelated, and "I do not know which
 * instrument" may not be read as "the same one".
 *
 * 🔴 Dismissals are excluded via `countsAsDecision` — tapping 略過 is not a
 * decision on the level, and letting it in here would let him populate this
 * readback without ever having traded.
 *
 * @param records - Stored decision records, in any order.
 * @param query - What the arriving alert carries.
 * @returns Matching records sorted oldest to newest; empty when none match.
 */
export function priorDecisionsOnLevel(
  records: readonly LevelDecisionRecord[] | null | undefined,
  query: PriorLevelQuery | null | undefined,
): LevelDecisionRecord[] {
  if (!Array.isArray(records) || !query) return [];
  const symbol = normalizeSymbol(query.symbol);
  if (symbol === null) return [];
  const { price, nowMs } = query;
  if (typeof price !== 'number' || !Number.isFinite(price)) return [];
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return [];
  const floor = nowMs - PRIOR_LEVEL_WINDOW_MS;
  return records
    .filter((rec) => {
      if (!rec || typeof rec.ts !== 'number' || !Number.isFinite(rec.ts)) return false;
      if (rec.ts <= floor || rec.ts > nowMs) return false;
      if (typeof rec.anchorPrice !== 'number' || !Number.isFinite(rec.anchorPrice)) return false;
      if (rec.anchorPrice !== price) return false;
      if (normalizeSymbol(rec.symbol) !== symbol) return false;
      return countsAsDecision(rec.outcomeTag);
    })
    .sort((a, b) => a.ts - b.ts);
}
