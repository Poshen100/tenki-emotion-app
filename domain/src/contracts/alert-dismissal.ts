/**
 * @module domain/contracts/alert-dismissal
 * @description An alert the trader looked at, answered the elevator-down
 * question on, and then declined to engage with. Self-reported, like
 * `trade-result`, `runner-ledger`, `fbd-confirmation` and `flush-shape`:
 * there is no market data feed here and there must not be one.
 *
 * Why it exists. `flush-shape` put the question on the arrival panel, but the
 * answer rode the hand-off token — so it only survived when he pressed 進入決策.
 * On the day his method is actually about (no elevator down, so no trade) the
 * natural action is 略過, and that path recorded **nothing**. The planning note
 * claimed the opposite and was wrong; the correction and this cut's full
 * specification are in `docs/research/MANCINI-REVIEW-2026-12.md` §2.1–§2.2.
 *
 * 🔴 **A dismissal is NOT discipline**, and this is the single most important
 * line in the file. "Saw the alert, no elevator down, so I passed" reads like
 * `judged_stood_down` (§7 step 7, 無觸發 → 不交易) — but that tag means he
 * entered the decision, watched the structure and made a call, while this one
 * means he never went in. Counting it would make the discipline-completion
 * rate a number he can fill by tapping 略過, which is the most expensive kind
 * of corruption available here: it looks *better* once it is broken.
 *
 * So a dismissal sits **off the discipline axis entirely** — not disciplined,
 * not undisciplined, and not in the denominator. Its neutral colour on screen
 * says exactly that (`decision-outcome.js`'s `OUTCOME_VIEW`).
 *
 * ⚠️ Compliance boundary, same as its siblings: these records drive no score,
 * no streak, no percentage, no setup grade, and no user-facing copy may
 * evaluate them. Passing on an alert is the method working, not a failure.
 */

/**
 * The outcome tag a dismissal carries.
 *
 * 🔴 Its record must carry `tradeResult: null`. That is not cosmetic: the
 * cadence rules (`policies/day-cadence`) select on `countsAsTrade`, which is
 * false for null, so a dismissal is **structurally invisible** to the win-stop
 * and the two-loss circuit breaker. Every other consumer has to remember to
 * exclude it; this one cannot let it in. Giving a dismissal any other
 * `tradeResult` would hand the day's budget to a decision he never made.
 */
export const DISMISSED_AT_ARRIVAL = 'dismissed_at_arrival';

/**
 * Outcome tags that are **not** a decision, and therefore never belong in a
 * count, a rate, a denominator or a "what happened to the others" subtraction.
 *
 * 🔴 **A denylist, deliberately, and not an allowlist of decision tags.** An
 * allowlist would have to enumerate the legacy semantics too
 * (`stayed_disciplined` / `timed_out` / `broke_discipline` / `no_action_taken`)
 * and anything written before it existed — and every record it forgot would
 * silently stop being counted, which is the same class of bug pointing the
 * other way. Legacy records are real decisions and must keep counting.
 *
 * The cost is that a future second kind of non-decision record has to be added
 * here. That cost is paid by a test pinning this list, and by gates that
 * measure **the numbers on screen** rather than whether this list was
 * consulted (`docs/research/MANCINI-REVIEW-2026-12.md` §2.2).
 */
export const NON_DECISION_TAGS: readonly string[] = [DISMISSED_AT_ARRIVAL];

/**
 * Whether this record is an alert the trader dismissed at the arrival panel.
 *
 * @param outcomeTag - The record's outcome tag.
 * @returns True when the record is a dismissal.
 */
export function isDismissal(outcomeTag: string | null | undefined): boolean {
  return outcomeTag === DISMISSED_AT_ARRIVAL;
}

/**
 * Whether this record is a decision — i.e. whether anything that produces a
 * number may count it.
 *
 * Every rate, count, denominator and subtraction over the decision store goes
 * through this. Read and write paths do **not**: they load the whole array and
 * write it back, so filtering there would delete dismissals from storage.
 *
 * @param outcomeTag - The record's outcome tag (absent and unknown both count,
 *   because a record written before a tag existed is still a decision).
 * @returns True when the record may enter a statistic.
 */
export function countsAsDecision(outcomeTag: string | null | undefined): boolean {
  return !NON_DECISION_TAGS.includes(outcomeTag as string);
}

/**
 * 🔴 **There is deliberately no `isDisciplined`-style function here, and no
 * "dismissal rate", and adding either would be a bug.**
 *
 * A dismissal is not a point on the discipline axis, so it has no position to
 * report. And the obvious tempting metric — how often he passes — is a
 * behavioural grade wearing a statistic's clothes: it would turn "I waited,
 * like my method says" into a number that can go up or down.
 *
 * What these records are *for* is the longitudinal sentence that needs enough
 * of them to not be a lie ("the entries you took on days with no elevator
 * down"). That question gets asked later, with data, per
 * `docs/research/PLAN-BINDING-2026-12.md` §3 — not with a counter now.
 */
