/**
 * 「這一波是急跌下來的嗎」—— 快訊到達時的那道前閘（founder 2026-12-12）。
 *
 * 🔴 這支守的重點有兩個，而且第二個比第一個貴：
 *   1. 「沒答」跟「答了某個值」不可以混。
 *   2. **沒答不得退回 `no_elevator`。** 那會把「他沒點那顆晶片」變成
 *      「他說沒有急跌」—— 配上一筆進場，就等於 TENKI 指控他亂做。
 */
import * as flush from '../contracts/flush-shape';
import { FLUSH_SHAPES, isFlushShape, readFlushShape } from '../contracts/flush-shape';

describe('值的集合', () => {
  it('兩個答案都在，而且「不是急跌」是其中一個正式答案', () => {
    expect(FLUSH_SHAPES).toContain('elevator_down');
    expect(FLUSH_SHAPES).toContain('no_elevator');
  });

  it('🔴 目前就是**兩**個值 —— 低點的三種定義、沖刷深淺都還沒拿到 go/no-go 的定義', () => {
    // 回顧裡還有「顯著低點的三種定義」與「沖刷 <10 點」兩組分類，
    // 但他沒說哪一種會改變「要不要出手」這個答案。拿到定義時這條會紅 ——
    // 那時候是**刻意**改它，不是繞過它。
    expect(FLUSH_SHAPES).toHaveLength(2);
  });

  it('認得自己的值，不認得別的', () => {
    expect(isFlushShape('elevator_down')).toBe(true);
    expect(isFlushShape('no_elevator')).toBe(true);
    expect(isFlushShape('elevator')).toBe(false);
    expect(isFlushShape('vertical')).toBe(false);
    expect(isFlushShape(null)).toBe(false);
    expect(isFlushShape(undefined)).toBe(false);
    expect(isFlushShape(false)).toBe(false);
    expect(isFlushShape(0)).toBe(false);
  });
});

describe('🔴 沒答 ≠ 一個值', () => {
  it('沒有這一欄 → 回空物件（**不是**補一個 no_elevator）', () => {
    // 這是這支測試真正守的那條。加一個 `?? 'no_elevator'` 進去，這裡會紅。
    expect(readFlushShape({})).toEqual({});
  });

  it('認不出來的值 → 也是空的（舊紀錄、壞掉的 storage）', () => {
    expect(readFlushShape({ flushShape: 'yes' })).toEqual({});
    expect(readFlushShape({ flushShape: null })).toEqual({});
    expect(readFlushShape({ flushShape: false })).toEqual({});
  });

  it('答了就帶著 —— 兩個值都一樣帶', () => {
    expect(readFlushShape({ flushShape: 'elevator_down' }))
      .toEqual({ flushShape: 'elevator_down' });
    expect(readFlushShape({ flushShape: 'no_elevator' }))
      .toEqual({ flushShape: 'no_elevator' });
  });
});

describe('🔴 刻意沒有的東西', () => {
  it('沒有 allows 函式 —— 這一題問在決策**開始之前**，每個判定出口都帶得了', () => {
    // fbd-confirmation 需要 allows，因為它的問題在判定列上。這一題在抵達面板，
    // 所以連 abandoned_no_judgment 都帶得了（他答完就走開，那筆紀錄不因此變假）。
    // 「他自己起跑、沒有快訊」那種決策是**這一欄不存在**，已經看得出來了。
    const names = Object.keys(flush);
    expect(names.filter((n) => n.toLowerCase().startsWith('allows'))).toEqual([]);
  });

  it('沒有 conflict 函式 —— 「不是急跌＋進場了」是合理的回報，不是矛盾', () => {
    // 它正是他方法論要防的那件事，但它**完全說得通**：他做了，他說他做了。
    // 把它標成矛盾等於讓 TENKI 替那筆交易打分，而那是 compliance 紅線。
    // 這條紅了的時候要去讀契約最後那段 docblock，不是去讓它變綠。
    const names = Object.keys(flush);
    expect(names.filter((n) => n.toLowerCase().includes('conflict'))).toEqual([]);
  });

  it('沒有任何聚合（率／分數／連續天數）', () => {
    const names = Object.keys(flush);
    expect(names.filter((n) => /rate|score|streak|grade|quality/i.test(n))).toEqual([]);
  });
});
