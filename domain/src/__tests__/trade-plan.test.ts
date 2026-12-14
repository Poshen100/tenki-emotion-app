import {
  emptyPlan,
  isTradePlanLine,
  matchPlanLines,
  planReadback,
  type TradePlan,
} from '../contracts/trade-plan';

/** 2026-12-13 的計劃裡，7015 真的有兩個做法 —— 固定用它當樣本。 */
function planFixture(): TradePlan {
  return {
    date: '2026-12-14',
    header: {
      note: '7210-7215 失守，空方持續掌控，直到該平台重新收復。',
      cancelPrice: 7210,
    },
    lines: [
      { id: 'l1', price: 7085, note: '等待測試 7085，接著重新收復 7096 再進場做多。' },
      { id: 'l2', price: 7042, note: '可以直接掛買。' },
      { id: 'l3', price: 7042, note: '更安全：等跌破 7031，接著同時收復 7031 和 7042。' },
      { id: 'l4', price: 7015, note: 'FBD Re-Test 可以直接掛買，但風險較高。' },
      { id: 'l5', price: 7015, note: '跌破隔夜低點 7015 並形成 FBD，這是可以交易的機會。' },
    ],
  };
}

describe('emptyPlan', () => {
  it('帶著他標的日期，沒有表頭、沒有行', () => {
    expect(emptyPlan('2026-12-14')).toEqual({ date: '2026-12-14', header: null, lines: [] });
  });
});

describe('isTradePlanLine', () => {
  it('認得一行完整的計劃', () => {
    expect(isTradePlanLine({ id: 'a', price: 7042, note: '可以直接掛買。' })).toBe(true);
  });

  it.each([
    ['沒有 id', { id: '', price: 7042, note: 'x' }],
    ['價格不是數字', { id: 'a', price: '7042', note: 'x' }],
    ['價格是 NaN', { id: 'a', price: Number.NaN, note: 'x' }],
    ['價格是 Infinity', { id: 'a', price: Number.POSITIVE_INFINITY, note: 'x' }],
    ['備註是空的', { id: 'a', price: 7042, note: '   ' }],
    ['根本不是物件', 7042],
    ['是 null', null],
  ])('拒絕：%s', (_label, value) => {
    expect(isTradePlanLine(value)).toBe(false);
  });

  it('🔴 備註是空的就不算一行 —— 沒有話要讀回來的話，就沒有這一刀的價值', () => {
    expect(isTradePlanLine({ id: 'a', price: 7042, note: '' })).toBe(false);
  });
});

describe('matchPlanLines', () => {
  it('精確命中回那一行', () => {
    expect(matchPlanLines(planFixture(), 7085).map((l) => l.id)).toEqual(['l1']);
  });

  it('🔴 一個價位有兩個做法 → 兩行都回，而且照他寫的順序', () => {
    expect(matchPlanLines(planFixture(), 7042).map((l) => l.id)).toEqual(['l2', 'l3']);
    expect(matchPlanLines(planFixture(), 7015).map((l) => l.id)).toEqual(['l4', 'l5']);
  });

  it('🔴 沒有容差：差 1 點就是沒命中', () => {
    expect(matchPlanLines(planFixture(), 7041)).toEqual([]);
    expect(matchPlanLines(planFixture(), 7043)).toEqual([]);
  });

  it('🔴 特別不得把 ES 的 5 點偏移當成容差（7042 + 5 = 7047 不是 7042）', () => {
    expect(matchPlanLines(planFixture(), 7047)).toEqual([]);
    expect(matchPlanLines(planFixture(), 7037)).toEqual([]);
  });

  it('🔴 不回「最接近的那一行」—— 清單上最近的是 7085，但 7090 什麼都不該回', () => {
    expect(matchPlanLines(planFixture(), 7090)).toEqual([]);
  });

  it('沒有計劃、沒有價格、壞掉的價格，一律回空陣列', () => {
    expect(matchPlanLines(null, 7042)).toEqual([]);
    expect(matchPlanLines(undefined, 7042)).toEqual([]);
    expect(matchPlanLines(planFixture(), null)).toEqual([]);
    expect(matchPlanLines(planFixture(), undefined)).toEqual([]);
    expect(matchPlanLines(planFixture(), Number.NaN)).toEqual([]);
  });

  it('清單裡壞掉的列被跳過，不讓它弄壞整次比對', () => {
    const plan = planFixture();
    (plan.lines as unknown[]).push({ id: '', price: 7085, note: '壞的' });
    expect(matchPlanLines(plan, 7085).map((l) => l.id)).toEqual(['l1']);
  });

  it('日期不是閘門 —— 昨天的計劃一樣比對得到（畫面負責把日期顯示出來）', () => {
    const stale = { ...planFixture(), date: '2026-11-01' };
    expect(matchPlanLines(stale, 7085).map((l) => l.id)).toEqual(['l1']);
  });
});

describe('planReadback', () => {
  it('完全沒有計劃 → none，而且不是 off_plan', () => {
    expect(planReadback(null, 7042)).toEqual({ state: 'none', lines: [] });
  });

  it('有計劃、命中 → matched，帶著他的原文', () => {
    const out = planReadback(planFixture(), 7085);
    expect(out.state).toBe('matched');
    expect(out.lines[0]?.note).toBe('等待測試 7085，接著重新收復 7096 再進場做多。');
  });

  it('🔴 有計劃、沒命中 → off_plan，跟「沒有計劃」不是同一件事', () => {
    expect(planReadback(planFixture(), 6500)).toEqual({ state: 'off_plan', lines: [] });
  });

  it('🔴 空的計劃仍然是一份計劃 —— 他開了清單但沒寫，那是 off_plan 不是 none', () => {
    expect(planReadback(emptyPlan('2026-12-14'), 7042).state).toBe('off_plan');
  });

  it('備註原文照回，沒有被改寫、沒有被加形容詞', () => {
    const notes = planReadback(planFixture(), 7015).lines.map((l) => l.note);
    expect(notes).toEqual([
      'FBD Re-Test 可以直接掛買，但風險較高。',
      '跌破隔夜低點 7015 並形成 FBD，這是可以交易的機會。',
    ]);
  });
});
