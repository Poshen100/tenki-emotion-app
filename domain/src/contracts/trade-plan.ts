/**
 * @module domain/contracts/trade-plan
 * @description The trader's **own** pre-market plan, transcribed by him in his
 * own words, and read back to him unchanged when an alert arrives at one of
 * those prices.
 *
 * Why it exists. `docs/TRADING-METHODOLOGY.md` §6 states his only entry
 * formula: 價格進入「計畫好的區域」＋ 出現「我的 edge」→ 才進場. TENKI already
 * records the right half (the alert, the judgment, the result, the runner, the
 * state). The left half — **which planned line this is** — has had no field at
 * all, so a planned setup and a level his own plan tells him to skip render
 * identically (`docs/research/PLAN-BINDING-2026-12.md` §0).
 *
 * This contract is the **list** and the **lookup**, nothing else. The two
 * narrow facts that would land on a decision record (`planLineId`,
 * `conditionMet`) are a later knife and are deliberately absent here: this one
 * does not touch the record schema.
 *
 * ⚠️ Compliance boundary — the same one `trade-plan`'s neighbours carry
 * (`runner-ledger.ts`, `trade-result.ts`, `fbd-confirmation.ts`). TENKI is a
 * **dumb transcriber** of this list. It must never rank lines, score them,
 * attach adjectives, say a price is good or bad, or imply that acting off-plan
 * was wrong. It reads his sentence back and stops. Ranking the lines would make
 * TENKI a signal system, violating CLAUDE.md's first hard rule.
 */

/**
 * One line of the plan: a price, and what **he** wrote next to it.
 *
 * 🔴 `note` is verbatim. Rewording it into TENKI's own phrasing destroys the
 * entire value of the feature, which is that the sentence read back at the
 * moment of temptation is **his own commitment**, not our paraphrase of it.
 *
 * ⚠️ A line is a **method**, not a price. Founder 2026-12-13's plan carries
 * 7042 two ways (「直接掛買」 and 「跌破 7031 後同時收復 7031 和 7042」), 6960
 * two ways (direct bid, or skip while knifing and wait for flush + reclaim),
 * and 7015 as two different setups entirely (FBD Re-Test 「風險較高」 and a
 * break-then-FBD 「可以交易」). So duplicate prices are **legal and expected**,
 * and `matchPlanLines` returns all of them — see its own note.
 */
export interface TradePlanLine {
  /** Stable id for this line, assigned when it is created. */
  id: string;
  /** The price he typed. */
  price: number;
  /** His own words for this line, stored and displayed verbatim. */
  note: string;
}

/**
 * The part of the plan that governs the **whole day** rather than any one line.
 *
 * Founder 2026-12-13 wrote two such sentences — 「7210–7215 失守，空方持續掌控，
 * 直到該平台重新收復」 and 「當 ES 位於多個重要支撐平台下方時，我絕不會只是因為
 * 價格來到支撐就直接買進」 — and wrote them **once**, not copied onto each of the
 * nine lines. Copying them onto every line would misrepresent how he wrote it;
 * dropping them would lose the sentence most worth reading back at the exact
 * moment price reaches a support and his hand is itching.
 */
export interface TradePlanHeader {
  /** His own words, verbatim. */
  note: string;
  /**
   * The level whose reclaim cancels the header, when he named one.
   *
   * 🔴 Null when he did not write one. **Never inferred** from the lines: the
   * header's cancelling level is a fact he states or does not, and deriving a
   * plausible one is CLAUDE.md's 「量不到就填一個合理的預設值」 in another hat.
   */
  cancelPrice: number | null;
}

/** A whole day's plan as he typed it. */
export interface TradePlan {
  /**
   * The session this plan is for, `YYYY-MM-DD`, as **he** marks it.
   *
   * 🔴 This is shown, **not** used as a gate — see `matchPlanLines`.
   */
  date: string;
  /** The day-level sentences, or null when he wrote none. */
  header: TradePlanHeader | null;
  /** The actionable lines. */
  lines: TradePlanLine[];
}

/** An empty plan for a given date. */
export function emptyPlan(date: string): TradePlan {
  return { date, header: null, lines: [] };
}

/**
 * Whether a value is a usable plan line.
 *
 * @param value - Candidate value.
 * @returns True when it carries an id, a finite price and a non-empty note.
 */
export function isTradePlanLine(value: unknown): value is TradePlanLine {
  if (!value || typeof value !== 'object') return false;
  const line = value as Partial<TradePlanLine>;
  return (
    typeof line.id === 'string' &&
    line.id !== '' &&
    typeof line.price === 'number' &&
    Number.isFinite(line.price) &&
    typeof line.note === 'string' &&
    line.note.trim() !== ''
  );
}

/**
 * Every line of the plan written at exactly this price.
 *
 * 🔴 **Exact equality. No tolerance, no nearest-match, no snapping.** A price
 * that is not on the list returns an empty array, and the surface then shows
 * that it is not on the list — it never shows the closest line instead. This is
 * the same rule the anchor row already follows
 * (`decision-alert.html`: 「沒有 price 就整行不顯示，絕不編一個數字出來」).
 *
 * ⚠️ In particular, do **not** reach for `NON_ACCEPTANCE_OFFSET_POINTS` as a
 * tolerance. That 5 was measured for the danger band's upper edge and the
 * protocol's trigger line (`fbd-confirmation.ts`, `docs/TRADING-METHODOLOGY.md`
 * §3.1); borrowing it for lookup would be one number quietly meaning three
 * things, and nobody downstream could tell which one moved.
 *
 * 🔴 **Returns an array, never one line.** A price legitimately carries two
 * methods, and showing only the first would hide the other one silently —
 * the same shape of bug as a gate with two exits that both just return.
 *
 * @param plan - The stored plan, or null when none exists.
 * @param price - The price the alert carried.
 * @returns Matching lines in the order he wrote them; empty when none match.
 */
export function matchPlanLines(
  plan: TradePlan | null | undefined,
  price: number | null | undefined,
): TradePlanLine[] {
  if (!plan || !Array.isArray(plan.lines)) return [];
  if (typeof price !== 'number' || !Number.isFinite(price)) return [];
  return plan.lines.filter((line) => isTradePlanLine(line) && line.price === price);
}

/**
 * What the alert surface should say about the plan, as a tagged state.
 *
 * Three states, and the third is **not** the same as the second: having no plan
 * at all is silence, while having a plan that does not list this price is a
 * fact worth reading back. Collapsing them would either accuse a man who never
 * wrote a plan, or hide the absence from a man who did.
 *
 * 🔴 `off_plan` is a statement about **his list**, not about the market and not
 * about him. The copy that renders it must stay neutral: it says the price is
 * not on the list, never that taking it would be a mistake.
 *
 * @param plan - The stored plan, or null when none exists.
 * @param price - The price the alert carried.
 * @returns `none` with no plan, `matched` with lines, `off_plan` otherwise.
 */
export function planReadback(
  plan: TradePlan | null | undefined,
  price: number | null | undefined,
): { state: 'none' | 'matched' | 'off_plan'; lines: TradePlanLine[] } {
  if (!plan) return { state: 'none', lines: [] };
  const lines = matchPlanLines(plan, price);
  if (lines.length > 0) return { state: 'matched', lines };
  return { state: 'off_plan', lines: [] };
}
