/**
 * @module domain/contracts/fbd-confirmation
 * @description What the trader reports **seeing** before a Failed Breakdown
 * entry — the one fact that stood between the alert and the judgment and was
 * never on screen. Self-reported, like `trade-result` and `runner-ledger`:
 * there is no market data feed here and there must not be one.
 *
 * Why it exists. `docs/TRADING-METHODOLOGY.md` §7 lists seven steps, and the
 * alert is step 2 ("等待價格接近" — the doorbell, explicitly **not** the setup).
 * Entry is step 4. Between them sits step 3, the structure confirmation — and
 * founder 2026-12-11 stated the golden rule that governs it:
 *
 * > 如果你只是在價格重新收復重要低點時，就急著進場做多，最後很可能會虧損。
 * > 進場之前，一定要先看到以下兩種確認條件之一。
 *
 * So the alert fires at the **start of the window where acting is premature**,
 * and the decision panel asked the step-4 question (`judged_entered` /
 * `judged_stood_down`) with nothing having asked the step-3 one. The trader's
 * own rule lived entirely in his head during exactly the minutes when, by his
 * account of why this product exists (§0: 「情緒非常緊張或太急躁」), it is
 * hardest to hold.
 *
 * This contract does not enforce the rule. It records whether the confirmation
 * was seen, and lets the record say so afterwards.
 *
 * ⚠️ Compliance boundary — the same one `trade-result.ts` and
 * `runner-ledger.ts` carry. These values drive **no** score, no streak, no
 * percentage, no "followed the rule" rate, and no user-facing copy may
 * evaluate them. TENKI must never say a confirmation is sufficient, that one
 * has now appeared, or that an entry without one was wrong: it does not watch
 * price, and grading the answer would turn a journal field into advice.
 */

/**
 * Which confirmation the trader reports having seen, in his own method's terms.
 *
 * `not_yet_seen` is a **first-class answer and the most important one**, not a
 * missing value. Paired with `judged_stood_down` it is the methodology working
 * exactly as written (§7 step 7: 無觸發 → 不交易). Paired with
 * `judged_entered` it is the situation the golden rule names. Those two
 * readings are opposite, which is precisely why the pairing must be stored
 * rather than collapsed into one flag.
 *
 * ⚠️ `acceptance` is deliberately **one** value. Founder's text says
 * 「兩種 Acceptance 之一」 — two kinds — but does not say what the two are.
 * Splitting it on a guess would invent a distinction the method never stated;
 * the sub-kinds get values when they get definitions
 * (`DECISION-INTELLIGENCE.md` §1: 不要因為表格有洞就去把它填滿).
 *
 * Founder 2026-12-13 supplies a **second, independent** text that again treats
 * Acceptance as one thing (「明確的 Acceptance」) and still names no sub-kinds,
 * so the single value now has two sources behind it and the rule above stands.
 * That text does give the bar — 「清楚、明顯、讓你一眼就能辨認出來」 — and
 * states that his default is `non_acceptance_protocol` whenever that bar is not
 * met. 🔴 That prior must stay **out of the surface**: it is a fact about which
 * answer is common, not a recommended one. Preselecting a chip, ordering them to
 * hint, or styling one as expected would make TENKI answer the question it asked
 * him, which the compliance boundary at the top of this file forbids.
 */
/**
 * How each value is **named on screen** (founder 2026-12-19
 * 「確認晶片的命名統一」). The labels themselves live in the preview mirror
 * (`apps/preview/decision-outcome.js`), because this layer has no copy — but
 * the rule that generates them belongs next to the values:
 *
 * > A term the **method** names keeps the method's own words, verbatim and in
 * > full. A thing the method does not name is written in Chinese.
 *
 * - `acceptance` → `Acceptance`
 * - `non_acceptance_protocol` → `Non-Acceptance Protocol`
 * - `not_yet_seen` → 「還沒看到」 — neither confirmation was seen, and the
 *   method gives that state no name of its own.
 *
 * The rule is founder 2026-12-15's reasoning about the waiting mark, applied
 * to all three: `Acceptance` stayed English because 「它是方法裡的專有名詞」.
 * The second chip had carried his **Chinese gloss** instead
 * (§3.1's table, and his own `Non-Acceptance Protocol（非接受確認機制）`) —
 * a gloss is not a name, so the row spoke two languages at once.
 *
 * ⛔ Never shorten it to `Non-Acceptance` to fit a layout. He writes all three
 * words every time; abbreviating renames his method, which is the same red line
 * as paraphrasing it into plain Chinese. If a surface cannot fit the term, the
 * surface gives way — measured 2026-12-19, none has to.
 */
export const FBD_CONFIRMATIONS = [
  'acceptance',
  'non_acceptance_protocol',
  'not_yet_seen',
] as const;
export type FbdConfirmation = typeof FBD_CONFIRMATIONS[number];

/** The fact as it sits on a record. Unreported means the key is absent. */
export interface FbdConfirmationReport {
  fbdConfirmation?: FbdConfirmation;
}

/**
 * Whether a record can carry this fact at all.
 *
 * Both judged exits can, and that is load-bearing: the question is asked in
 * the judgment panel, before either button is pressed, so standing down
 * carries an answer too. Restricting it to `judged_entered` would mean the
 * stored set only ever contains the times he acted — **selection bias built
 * into the schema**, and it would delete the one pairing that shows the
 * method succeeding.
 *
 * `abandoned_no_judgment` cannot: the panel closed without the question being
 * answered, so there is nothing to carry (same reason `tradeResult` is null
 * there rather than derived).
 *
 * @param outcomeTag - The record's judgment tag.
 * @returns True when the fact is meaningful for this record.
 */
export function allowsFbdConfirmation(outcomeTag: string | null | undefined): boolean {
  return outcomeTag === 'judged_entered' || outcomeTag === 'judged_stood_down';
}

/**
 * Whether a value is a known confirmation.
 *
 * @param value - Candidate value.
 * @returns True when it is a known confirmation.
 */
export function isFbdConfirmation(value: unknown): value is FbdConfirmation {
  return typeof value === 'string' && (FBD_CONFIRMATIONS as readonly string[]).includes(value);
}

/**
 * Reads the fact off a record, keeping only a value this contract knows.
 *
 * An unreported fact, and an unrecognized one, both come back absent — the
 * caller cannot tell them apart and must not need to: either way nothing was
 * reported that this contract can speak for.
 *
 * @param record - Any stored record shape.
 * @returns The reported fact, or an empty object.
 */
export function readFbdConfirmation(record: {
  fbdConfirmation?: unknown;
}): FbdConfirmationReport {
  return isFbdConfirmation(record.fbdConfirmation)
    ? { fbdConfirmation: record.fbdConfirmation }
    : {};
}

/**
 * Points above the reclaimed low that the Non-Acceptance Protocol requires,
 * per instrument. Founder 2026-12-11, for ES: 「向上超過 5 點，並且在其上方
 * 維持幾分鐘」 — matching §3 module 3's worked example (7405 + 5 = 7410), and
 * again 2026-12-13 (7323 + 5 = 7328).
 *
 * ⚠️ **This number means two things at once, and a reader who knows only one of
 * them will misjudge any change to it.** Founder 2026-12-13: 「重要低點上方 5 點，
 * 是 Failed Breakdown 最危險的區域，也是大部分虧損發生的地方。」 So the span
 * `low .. low + offset` is the danger band, and the offset is simultaneously its
 * upper edge and the protocol's trigger line. That is why the protocol is the
 * answer when the read is unclear: it is not a second opinion, it is **waiting
 * until price is out of the band**. Inside the band the only confirmation
 * available is `acceptance`, because the protocol has not triggered yet.
 * See `docs/TRADING-METHODOLOGY.md` §3.1 〈危險區，以及兩個協定的位置關係〉.
 *
 * 🔴 **Per instrument, and never inferred.** 5 is an ES index-point figure. An
 * instrument absent from this map has **no known offset**, so
 * `nonAcceptanceThreshold` returns null and the surface shows nothing — it does
 * not fall back to 5. That fallback is CLAUDE.md's 「量不到就填一個合理的預設值」
 * wearing a different hat: a plausible-looking threshold on the wrong contract
 * is worse than no threshold, because the trader cannot tell it is wrong by
 * looking at it. Adding an instrument means knowing its figure, not scaling 5.
 */
export const NON_ACCEPTANCE_OFFSET_POINTS: Readonly<Record<string, number>> = {
  ES: 5,
};

/**
 * Normalizes a TradingView-style symbol to a key of the offset map.
 *
 * Handles the continuous-contract suffix only (`ES1!` → `ES`), because that is
 * the form founder's own alerts use (§7 note: 「ES1! 關鍵價位 alert」).
 * Anything else is returned uppercased and will simply miss the map.
 *
 * ⚠️ It must stay this dumb. Stripping more (a leading venue, a trailing month
 * code) would start mapping **different contracts onto one offset**, which is
 * the silent-wrongness this file's 🔴 rule above exists to prevent.
 *
 * @param symbol - Symbol as the alert carried it.
 * @returns The lookup key, or null when there is no symbol.
 */
export function offsetKeyForSymbol(symbol: string | null | undefined): string | null {
  if (typeof symbol !== 'string') return null;
  const trimmed = symbol.trim().toUpperCase();
  if (trimmed === '') return null;
  return trimmed.endsWith('1!') ? trimmed.slice(0, -2) : trimmed;
}

/**
 * The price the Non-Acceptance Protocol measures against: the reclaimed low
 * plus that instrument's offset.
 *
 * This is **arithmetic on two things already known** — the anchor the alert
 * carried and a documented constant — not a market observation and not a
 * prediction. It says where the trader's own rule puts its line, nothing about
 * whether price is there.
 *
 * 🔴 Returns null, never a guess, when either input is missing: no anchor
 * (the alert carried no price) or no offset for that instrument. The surface
 * then shows no threshold, matching the anchor line's existing rule
 * (`decision-alert.html`: 「沒有 price 就整行不顯示，絕不編一個數字出來」).
 *
 * ⚠️ The protocol also requires price to **hold** above this line for some
 * minutes. That half is deliberately absent from this contract and must not be
 * added as a timer or a countdown: `docs/TRADING-METHODOLOGY.md` §7 item 7
 * already rejected turning waiting into a figure (「把等待做成統計數字，等於把
 * 拆掉的計時器從另一個方向裝回去」), and §6 item 6 has the measurement that
 * forced it — an 11-second judgment scored as 0% discipline while §2.2 ranks
 * fast failure as the **highest** quality FBD. The holding is something the
 * trader observes and reports with `non_acceptance_protocol`; it is not
 * something TENKI counts down.
 *
 * @param anchorPrice - The significant low the alert carried.
 * @param symbol - Symbol as the alert carried it.
 * @returns The threshold price, or null when it cannot be computed.
 */
export function nonAcceptanceThreshold(
  anchorPrice: number | null | undefined,
  symbol: string | null | undefined,
): number | null {
  if (typeof anchorPrice !== 'number' || !Number.isFinite(anchorPrice)) return null;
  const key = offsetKeyForSymbol(symbol);
  if (key === null) return null;
  const offset = NON_ACCEPTANCE_OFFSET_POINTS[key];
  if (typeof offset !== 'number') return null;
  return anchorPrice + offset;
}

/**
 * 🔴 **There is deliberately no conflict function here, and adding one would
 * be a bug.** `runner-ledger.ts` has `runnerLedgerConflict` because
 * `still_running` and a closed `tradeResult` cannot both be true in the world.
 * Nothing in this contract reaches that bar. The combinations that look wrong
 * and are not:
 *
 *   - `not_yet_seen` + `judged_entered` — entered without confirmation. This is
 *     the golden rule's named failure, and it is a **completely coherent
 *     report**: he did it, he said he did it. Flagging it would make TENKI
 *     grade the trade, which §5 of `DECISION-INTELLIGENCE.md` and the
 *     compliance boundary above both forbid. Counting such records is a later,
 *     longitudinal question (and needs enough of them to not be a lie); a
 *     contradiction flag is not how it gets asked.
 *   - `non_acceptance_protocol` + `judged_stood_down` — saw the confirmation
 *     and still passed. §6 lists disqualifiers that outlive a valid structure
 *     (outside the planned zone, wrong market mode, the day's cadence spent).
 *   - any confirmation on a record whose `anchorPrice` is null — the trader
 *     knows his own level even when the alert carried no price. TENKI lacking
 *     the number is a gap in TENKI's data, and reporting it as the trader's
 *     incoherence would be **asserting our own ignorance as his error**.
 */
