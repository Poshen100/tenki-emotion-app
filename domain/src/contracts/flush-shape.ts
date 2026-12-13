/**
 * @module domain/contracts/flush-shape
 * @description What the trader reports about the move that brought price to
 * the alert level: was it the vertical sell his method requires, or not.
 * Self-reported, like `trade-result`, `runner-ledger` and `fbd-confirmation`:
 * there is no market data feed here and there must not be one.
 *
 * Why it exists. Founder 2026-12-12, quoting his own method verbatim:
 *
 * > I need to see a vertical "elevator down" sell. Then I long when price
 * > flushes a low/shelf of lows for a Failed Breakdown. That is it.
 * > I am only ever doing 1 of two things: 1) waiting for an elevator down
 * > sell. 2) riding my long runner.
 *
 * That is **the** fact deciding whether to act at all, and until this contract
 * existed TENKI asked nothing about it. The anchor line, the non-acceptance
 * threshold and the three confirmation chips all appear at **judgment** time —
 * i.e. after he has already decided to trade. The 2026-12-12 review is mostly
 * the story of a day he did **not** act, and the reason was not a missing
 * confirmation: there was no elevator down
 * (「volatility was lower… I was fine just waiting on the sidelines」).
 * TENKI was completely amnesiac about that kind of day, which is the most
 * common day in his method.
 *
 * This contract does not enforce the rule and does not gate anything. It
 * records what he reports seeing, and lets the record say so afterwards.
 *
 * ⚠️ Compliance boundary — the same one `trade-result.ts`,
 * `runner-ledger.ts` and `fbd-confirmation.ts` carry. These values drive
 * **no** score, no streak, no percentage, no setup grade, and no user-facing
 * copy may evaluate them. TENKI must never call a move an elevator down, say
 * one has now appeared, rank a setup's quality, or say an entry without one
 * was wrong: it does not watch price, and grading the answer would turn a
 * journal field into advice.
 */

/**
 * The shape of the move, in his own method's terms.
 *
 * 🔴 `no_elevator` is a **first-class answer and the one that matters most**,
 * not a failure state and not an absence. It is his own filter working — the
 * part of the 2026-12-12 review he was proudest of — so nothing downstream may
 * colour it, warn on it, or treat it as a reason to withhold anything. Paired
 * with an entry it is a coherent report (see the 🔴 note at the end of this
 * file), and that pairing is the whole reason the answer is worth storing.
 *
 * ⚠️ Deliberately **two** values, not three. The review also lists three kinds
 * of significant low and a shallow-vs-deep flush distinction, and neither gets
 * a value here: he never said which of them changes the go/no-go answer, and
 * splitting on a guess would invent a distinction the method never stated
 * (`DECISION-INTELLIGENCE.md` §1: 不要因為表格有洞就去把它填滿).
 */
export const FLUSH_SHAPES = ['elevator_down', 'no_elevator'] as const;
export type FlushShape = typeof FLUSH_SHAPES[number];

/** The fact as it sits on a record. Unreported means the key is absent. */
export interface FlushShapeReport {
  flushShape?: FlushShape;
}

/**
 * Whether a value is a known shape.
 *
 * @param value - Candidate value.
 * @returns True when it is a known shape.
 */
export function isFlushShape(value: unknown): value is FlushShape {
  return typeof value === 'string' && (FLUSH_SHAPES as readonly string[]).includes(value);
}

/**
 * Reads the fact off a record, keeping only a value this contract knows.
 *
 * An unreported fact, and an unrecognized one, both come back absent — the
 * caller cannot tell them apart and must not need to: either way nothing was
 * reported that this contract can speak for.
 *
 * 🔴 **Never defaults to `no_elevator`.** That default is the single most
 * expensive mistake available in this file: it would turn "he did not tap the
 * chip" into "he says there was no elevator down", and paired with an entry
 * that reads as TENKI accusing him of trading his own setup-less day. Same
 * red line as `runner-ledger.ts`'s absence rule and `fbd-confirmation.ts`'s
 * refusal to fill in `not_yet_seen`.
 *
 * @param record - Any stored record shape.
 * @returns The reported fact, or an empty object.
 */
export function readFlushShape(record: { flushShape?: unknown }): FlushShapeReport {
  return isFlushShape(record.flushShape) ? { flushShape: record.flushShape } : {};
}

/**
 * 🔴 **There is deliberately no `allowsFlushShape()` here, and no conflict
 * function, and adding either would be a bug.**
 *
 * No `allows*`. `fbd-confirmation.ts` needs one because its question lives on
 * the judgment panel, so which outcome tags can carry it is a real
 * restriction. This question is asked on the **arrival panel, before the
 * decision starts**, so every judgment tag can carry it — including
 * `abandoned_no_judgment`, where he answered and then walked away, and that
 * record is not less true for it. A decision he started himself, with no
 * alert, simply never had the question put to it, and that is already visible
 * as the key being absent. A function asserting a restriction that does not
 * exist would be a load-bearing-looking check that bears nothing — CLAUDE.md's
 * 「在註解裡宣稱某條檢查是承重的那道而沒有反向驗證過」, wearing code.
 *
 * No conflict function. `runner-ledger.ts` has `runnerLedgerConflict` because
 * `still_running` and a closed `tradeResult` cannot both be true in the world.
 * The combination that looks wrong here does not reach that bar:
 *
 *   - `no_elevator` + an entry — traded without the precondition. This is the
 *     thing his method exists to prevent, and it is a **completely coherent
 *     report**: he did it, he said he did it. Flagging it would make TENKI
 *     grade the trade, which the compliance boundary above and
 *     `DECISION-INTELLIGENCE.md` §5 both forbid. Counting such records is a
 *     later, longitudinal question, and it needs enough of them to not be a
 *     lie; a contradiction flag is not how it gets asked.
 */
