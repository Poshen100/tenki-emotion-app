import {
  PRIOR_LEVEL_WINDOW_MS,
  priorDecisionsOnLevel,
} from '../contracts/prior-level-decisions';
import type { LevelDecisionRecord } from '../contracts/prior-level-decisions';
import { DISMISSED_AT_ARRIVAL } from '../contracts/alert-dismissal';

const NOW = 1_765_000_000_000;

function rec(over: Partial<LevelDecisionRecord> = {}): LevelDecisionRecord {
  return {
    ts: NOW - 3_600_000,
    symbol: 'ES1!',
    anchorPrice: 6851,
    outcomeTag: 'judged_entered',
    ...over,
  };
}

const QUERY = { symbol: 'ES1!', price: 6851, nowMs: NOW };

describe('priorDecisionsOnLevel', () => {
  it('returns the matching record', () => {
    const r = rec();
    expect(priorDecisionsOnLevel([r], QUERY)).toEqual([r]);
  });

  it('is empty for empty, null or malformed inputs', () => {
    expect(priorDecisionsOnLevel([], QUERY)).toEqual([]);
    expect(priorDecisionsOnLevel(null, QUERY)).toEqual([]);
    expect(priorDecisionsOnLevel(undefined, QUERY)).toEqual([]);
    expect(priorDecisionsOnLevel([rec()], null)).toEqual([]);
    expect(priorDecisionsOnLevel([rec({ ts: Number.NaN })], QUERY)).toEqual([]);
  });

  describe('price', () => {
    it('matches exactly and carries no tolerance', () => {
      // 🔴 6856 is the ES non-acceptance threshold for this anchor. It must not
      //    be borrowed as a lookup tolerance — one number, one meaning.
      expect(priorDecisionsOnLevel([rec({ anchorPrice: 6856 })], QUERY)).toEqual([]);
      expect(priorDecisionsOnLevel([rec({ anchorPrice: 6851.25 })], QUERY)).toEqual([]);
    });

    it('never matches a record with no level, and the three states stay apart', () => {
      // 欄位不存在 ＝ 倒數模式；null ＝ 守望但快訊沒帶價位。Neither is a level.
      const absent: LevelDecisionRecord = { ts: NOW - 60_000, symbol: 'ES1!', outcomeTag: 'judged_entered' };
      expect(priorDecisionsOnLevel([absent], QUERY)).toEqual([]);
      expect(priorDecisionsOnLevel([rec({ anchorPrice: null })], QUERY)).toEqual([]);
    });

    it('is empty when the arriving alert carries no price', () => {
      expect(priorDecisionsOnLevel([rec()], { ...QUERY, price: null })).toEqual([]);
      expect(priorDecisionsOnLevel([rec()], { ...QUERY, price: Number.NaN })).toEqual([]);
      expect(priorDecisionsOnLevel([rec()], { ...QUERY, price: Number.POSITIVE_INFINITY })).toEqual([]);
    });
  });

  describe('symbol', () => {
    it('ignores case and surrounding whitespace', () => {
      const r = rec({ symbol: '  es1!  ' });
      expect(priorDecisionsOnLevel([r], QUERY)).toEqual([r]);
    });

    it('does not match a different instrument at the same price', () => {
      expect(priorDecisionsOnLevel([rec({ symbol: 'NQ1!' })], QUERY)).toEqual([]);
    });

    it('does not fold ES1! onto ES — that mapping belongs to the offset table', () => {
      // ⚠️ Documented asymmetry: a false negative hides a fact he can still find
      //    in /v3/; a false positive would claim two instruments are one level.
      expect(priorDecisionsOnLevel([rec({ symbol: 'ES' })], QUERY)).toEqual([]);
    });

    it('treats a missing symbol on either side as no match', () => {
      expect(priorDecisionsOnLevel([rec({ symbol: null })], QUERY)).toEqual([]);
      expect(priorDecisionsOnLevel([rec({ symbol: '   ' })], QUERY)).toEqual([]);
      expect(priorDecisionsOnLevel([rec()], { ...QUERY, symbol: null })).toEqual([]);
      expect(priorDecisionsOnLevel([rec()], { ...QUERY, symbol: '' })).toEqual([]);
    });

    it('does not pair two unknown instruments with each other', () => {
      // 🔴 The case the early return actually carries. With both sides null,
      //    `normalizeSymbol(rec.symbol) !== symbol` is `null !== null` — false —
      //    so without the guard two records that never said which instrument
      //    they were would be served back as the same level. Found by removing
      //    the guard and watching nothing go red.
      expect(priorDecisionsOnLevel([rec({ symbol: null })], { ...QUERY, symbol: null })).toEqual([]);
      expect(priorDecisionsOnLevel([rec({ symbol: '  ' })], { ...QUERY, symbol: '' })).toEqual([]);
    });
  });

  describe('window', () => {
    it('keeps last night 21:00 for a 03:00 alert — the §8.3 failure mode', () => {
      const lastNight = rec({ ts: NOW - 6 * 3_600_000 });
      expect(priorDecisionsOnLevel([lastNight], QUERY)).toEqual([lastNight]);
    });

    it('excludes the record exactly on the floor, keeps the one just inside', () => {
      expect(priorDecisionsOnLevel([rec({ ts: NOW - PRIOR_LEVEL_WINDOW_MS })], QUERY)).toEqual([]);
      const inside = rec({ ts: NOW - PRIOR_LEVEL_WINDOW_MS + 1 });
      expect(priorDecisionsOnLevel([inside], QUERY)).toEqual([inside]);
    });

    it('excludes a record stamped in the future', () => {
      expect(priorDecisionsOnLevel([rec({ ts: NOW + 1 })], QUERY)).toEqual([]);
    });

    it('is empty when now is not a finite number', () => {
      expect(priorDecisionsOnLevel([rec()], { ...QUERY, nowMs: Number.NaN })).toEqual([]);
    });
  });

  it('excludes dismissals — 略過 is not a decision on the level', () => {
    expect(priorDecisionsOnLevel([rec({ outcomeTag: DISMISSED_AT_ARRIVAL })], QUERY)).toEqual([]);
  });

  it('sorts oldest first so the caller can take the most recent', () => {
    const older = rec({ ts: NOW - 7_200_000 });
    const newer = rec({ ts: NOW - 600_000 });
    expect(priorDecisionsOnLevel([newer, older], QUERY)).toEqual([older, newer]);
  });

  it('returns the records themselves, never a count', () => {
    const out = priorDecisionsOnLevel([rec({ ts: NOW - 7_200_000 }), rec()], QUERY);
    expect(out).toHaveLength(2);
    expect(typeof out[0]).toBe('object');
  });
});
