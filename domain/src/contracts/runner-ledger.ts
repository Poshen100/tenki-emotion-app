/**
 * @module domain/contracts/runner-ledger
 * @description What the trader reports about **how a position was managed
 * after entry** — three narrow facts, self-reported, no broker feed.
 *
 * Why it exists: every persisted field stops at the entry. `outcomeTag` asks
 * "was a judgment made", `tradeResult` asks "how did it end" — and between
 * those two sits the half of the method `docs/TRADING-METHODOLOGY.md` §4
 * actually spells out (lock ~75% at the first level, keep a runner, and
 * **do not close it voluntarily until the structure fails**). Cutting a
 * runner early, or never locking the first level, was invisible: the record
 * looked identical either way. That gap is why the screen's old
 * 「對齊率 100%」 cell retired (§10 item 7) — a boolean that only measured
 * up to the entry had been named after the whole trade.
 *
 * Founder's ruling, 2026-11-03 (「兩個窄事實」): record exactly two facts,
 * each answerable with one finger. Position adds / averaging down are a third
 * axis and are **deliberately out of v1**.
 *
 * Extended 2026-12-17 (gap B, founder go-ahead) to a third: `secondLevelLock`.
 * The ruling's constraint was never the **count** — it was "one finger, and
 * skippable". §4's second target (lock another part, leave ~10% running) is
 * the other half of the level-to-level exit the first fact already records,
 * and it is answered the same way. What the ruling rules out is still ruled
 * out: no percentage input, no size, no third axis (adds / averaging down).
 *
 * ⛔ **Never ask for 75% / 25% / 10%.** The moment this file stores a size,
 * someone downstream sums them into a position report — and a position report
 * is a broker's job, which this product deliberately does not do.
 *
 * ⚠️ Compliance boundary — the same one `trade-result.ts` carries, and it is
 * stricter here because these two facts are the ones that look most like a
 * grade: they drive **no** score, no streak, no percentage, no "aligned" rate,
 * and no user-facing copy may evaluate them ("you should have held").
 * A record with neither fact reported is **not** a worse record
 * (`docs/DECISION-RECORD-LOOP.md` §4 principle 4).
 *
 * 🔴 **Absence is not a value.** A fact that was not reported means the field
 * does not exist on the record — never `null`, never a default. Writing
 * `firstLevelLock: 'not_locked'` because nobody answered would turn "he did
 * not tell us" into "he did not do it", which is the single most expensive
 * mistake available in this file.
 *
 * 🔴 **None of the three reaches the day cadence.** `policies/day-cadence.ts`
 * reads `runnerOutcome` only, and only to say **where the runner is**. The
 * lock facts say what he did with the part that is already off the table;
 * promoting them would let a backfill hours later change what the alert does.
 */

/**
 * Whether the first level's partial profit was taken.
 *
 * `never_reached` is a first-class answer, not a missing value: price never
 * getting to the first level is a fact about the market, and lumping it in
 * with `not_locked` would read as a discipline lapse for something the trader
 * had no say in.
 */
export const FIRST_LEVEL_LOCKS = ['locked', 'not_locked', 'never_reached'] as const;
export type FirstLevelLock = typeof FIRST_LEVEL_LOCKS[number];

/**
 * Whether the second level's partial profit was taken (§4's second target —
 * lock another part, leave the rest running).
 *
 * The three answers are **the same three** as the first level's, for the same
 * reasons, and a unit test pins them value-identical so the two lists cannot
 * drift apart. They are written out rather than aliased because the preview
 * mirror compares array literals by name (`scripts/preview-drift.mjs`): an
 * alias reads as "this constant is missing" there, which is exactly the kind
 * of silent null-vs-null comparison that harness exists to prevent.
 *
 * ⚠️ `never_reached` carries more weight here than it does at the first
 * level, because it is the **common** answer: price reaching the first target
 * and then turning is an ordinary day, so most records that answer this
 * question at all will answer it this way. It is a fact about the market,
 * never a lapse.
 */
export const SECOND_LEVEL_LOCKS = ['locked', 'not_locked', 'never_reached'] as const;
export type SecondLevelLock = typeof SECOND_LEVEL_LOCKS[number];

/**
 * How the runner ended.
 *
 * `no_runner` is a first-class answer too (the whole position came off at the
 * levels — a plan, not an omission), and `still_running` is what makes this
 * contract reportable **before** the trade is over, which is the normal case:
 * the decision window closes in half an hour, the position can run for days.
 *
 * 🔴 The first three are **three different causes of the same exit**, ordered
 * by how much of it was the trader's own hand:
 *   - `structure_failed` — the structure broke and took the runner out. The
 *     method's own exit.
 *   - `trailed_out` — a trailing stop the trader had moved up took it out.
 *     His hand set the level; the market chose the moment.
 *   - `cut_early` — he closed it while the structure was still intact.
 *
 * `trailed_out` was added 2026-12-17 because without it the method's most
 * common good-day exit had **no honest answer**: the trader who trailed out
 * had to pick between "the structure failed" (false — it hadn't) and "I cut
 * it early" (false — a stop took him out). Forcing that choice corrupted the
 * one distinction `policies/day-cadence.ts` calls load-bearing, because
 * `cut_early` vs `structure_failed` is the green-to-red entrance.
 *
 * ⚠️ It deliberately does NOT get its own day-cadence state. `resolveWinState`
 * only promotes the two outcomes that say **where the runner is**, and a
 * trailing stop is the trader's own decision, not the structure evicting him —
 * so it falls through to the locked side (`stop_after_win`) and the alert
 * collapse stays exactly as it was. See that file's fall-through comment.
 */
export const RUNNER_OUTCOMES = [
  'structure_failed',
  'trailed_out',
  'cut_early',
  'still_running',
  'no_runner',
] as const;
export type RunnerOutcome = typeof RUNNER_OUTCOMES[number];

/** The three facts as they sit on a record. An unreported fact is absent. */
export interface RunnerLedger {
  firstLevelLock?: FirstLevelLock;
  secondLevelLock?: SecondLevelLock;
  runnerOutcome?: RunnerOutcome;
}

/**
 * Whether a decision can carry a runner ledger at all.
 *
 * Only a decision that reached the market can: standing down
 * (`judged_stood_down`) has no position to manage, and leaving without a
 * judgment (`abandoned_no_judgment`) does not even establish that a trade
 * happened. Asking either of them would invite an answer about something
 * that never existed — the same reason `tradeResult` is derived rather than
 * asked for those two (`decision-outcome.js` `defaultTradeResult`).
 *
 * 🔴 It stays true while `tradeResult` is `'pending'`. The runner question is
 * answerable (and most honest) **during** the trade — `still_running` is one
 * of its answers.
 *
 * @param outcomeTag - The record's judgment tag.
 * @returns True when the three facts are meaningful for this record.
 */
export function allowsRunnerLedger(outcomeTag: string | null | undefined): boolean {
  return outcomeTag === 'judged_entered';
}

/** Why a reported ledger contradicts the rest of the record. */
export type RunnerLedgerConflict = 'still_running_but_closed' | 'second_level_without_first';

/**
 * The two contradictions this contract can actually defend.
 *
 * `still_running` says a position is open. A closed `tradeResult`, or a
 * `closedAt`, says it is not. Both cannot be true, and the honest move is to
 * **show the conflict** rather than pick a side or quietly drop one of them
 * (CLAUDE.md: two sources that disagree get "訊號衝突", never an average).
 *
 * The second one is geometric: the second level sits beyond the first, so
 * price cannot have reached it while the first was `never_reached`. Two
 * answers about the same path disagree, and again the honest move is to say so.
 *
 * ⚠️ Only one is returned. `still_running_but_closed` wins because it is the
 * one that makes the rest of the record unreadable (is this trade open or
 * not); the level one is a mis-tap in one of two adjacent rows. The screen
 * has a single conflict line, so a precedence had to exist — it is stated
 * here rather than left to whichever `if` happened to come first.
 *
 * ⚠️ **Deliberately only these two.** The combinations that look wrong but are
 * not, so that nobody "fixes" them into conflicts later:
 *   - `never_reached` + `structure_failed` — price never got to the first
 *     level and then the structure broke. That is a normal losing trade.
 *   - `not_locked` + `no_runner` — the whole position came off at once,
 *     without a partial. Against the method, but a coherent report.
 *   - `locked` + `no_runner` — locked the first level and closed the rest
 *     there too. §4 allows level-to-level exits that simply finish early.
 *   - first `not_locked` + second `locked` — he skipped the partial at the
 *     first target and took one at the second. Price passed both; nothing
 *     about that is incoherent, and it is **not** a lapse to flag.
 *   - both `never_reached` — price never got to either. The ordinary shape
 *     of a trade that went against him from the start.
 *
 * @param ledger - The reported facts.
 * @param record - The surrounding record's closing facts.
 * @returns The conflict, or null when the report is coherent.
 */
export function runnerLedgerConflict(
  ledger: RunnerLedger,
  record: { tradeResult?: string | null; closedAt?: number | null },
): RunnerLedgerConflict | null {
  if (ledger.runnerOutcome === 'still_running') {
    const closedResult =
      record.tradeResult === 'profit_taken' ||
      record.tradeResult === 'stopped_out' ||
      record.tradeResult === 'scratch';
    const hasClosedAt = typeof record.closedAt === 'number' && Number.isFinite(record.closedAt);
    if (closedResult || hasClosedAt) return 'still_running_but_closed';
  }
  // 🔴 Both facts must be **reported** for this to be a contradiction. An
  // absent first level is "he did not tell us", which contradicts nothing.
  if (ledger.firstLevelLock === 'never_reached' && ledger.secondLevelLock !== undefined
    && ledger.secondLevelLock !== 'never_reached') {
    return 'second_level_without_first';
  }
  return null;
}

/**
 * Whether a value is one this contract knows.
 *
 * 🔴 Used to **reject** a stored value from an older or hostile write, not to
 * coerce it: an unknown value stays unknown (the caller drops the field),
 * it does not become the first enum member.
 *
 * @param value - Candidate value.
 * @returns True when it is a known `firstLevelLock`.
 */
export function isFirstLevelLock(value: unknown): value is FirstLevelLock {
  return typeof value === 'string' && (FIRST_LEVEL_LOCKS as readonly string[]).includes(value);
}

/**
 * Whether a value is a known `secondLevelLock`.
 *
 * @param value - Candidate value.
 * @returns True when it is a known `secondLevelLock`.
 */
export function isSecondLevelLock(value: unknown): value is SecondLevelLock {
  return typeof value === 'string' && (SECOND_LEVEL_LOCKS as readonly string[]).includes(value);
}

/**
 * Whether a value is a known `runnerOutcome`.
 *
 * @param value - Candidate value.
 * @returns True when it is a known `runnerOutcome`.
 */
export function isRunnerOutcome(value: unknown): value is RunnerOutcome {
  return typeof value === 'string' && (RUNNER_OUTCOMES as readonly string[]).includes(value);
}

/**
 * Reads the ledger off a record, keeping only values this contract knows.
 *
 * @param record - Any stored record shape.
 * @returns The reported facts; an unreported or unrecognized one is absent.
 */
export function readRunnerLedger(record: {
  firstLevelLock?: unknown;
  secondLevelLock?: unknown;
  runnerOutcome?: unknown;
}): RunnerLedger {
  const ledger: RunnerLedger = {};
  if (isFirstLevelLock(record.firstLevelLock)) ledger.firstLevelLock = record.firstLevelLock;
  if (isSecondLevelLock(record.secondLevelLock)) ledger.secondLevelLock = record.secondLevelLock;
  if (isRunnerOutcome(record.runnerOutcome)) ledger.runnerOutcome = record.runnerOutcome;
  return ledger;
}
