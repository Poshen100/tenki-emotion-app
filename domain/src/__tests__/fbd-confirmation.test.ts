/**
 * FBD 進場前的確認（founder 2026-12-11 的黃金法則）。
 *
 * 🔴 這支守的重點有兩個，而且第二個比第一個容易壞：
 *   1. 「沒答」跟「答了某個值」不可以混。
 *   2. **不認識的商品不得退回 5 點。** 5 是 ES 的指數點數字；套到別的合約上
 *      會長出一個看起來很合理、而交易者用眼睛看不出它是錯的門檻。
 */
import * as fbd from '../contracts/fbd-confirmation';
import {
  FBD_CONFIRMATIONS,
  NON_ACCEPTANCE_OFFSET_POINTS,
  allowsFbdConfirmation,
  isFbdConfirmation,
  nonAcceptanceThreshold,
  offsetKeyForSymbol,
  readFbdConfirmation,
} from '../contracts/fbd-confirmation';

describe('適用範圍', () => {
  it('🔴 兩個判定出口**都**帶得了 —— 只收進場那一半就是把選樣偏差寫進 schema', () => {
    // 問題問在判定列上、兩顆按鈕按下去**之前**，所以「不做」那一筆也有答案。
    // 而 not_yet_seen + stood_down 正是方法論成功的那個配對（§7 step 7）——
    // 把它排除掉，留下來的紀錄就只剩他動手的那些。
    expect(allowsFbdConfirmation('judged_entered')).toBe(true);
    expect(allowsFbdConfirmation('judged_stood_down')).toBe(true);
  });

  it('未判定就離開 → 沒有答案可言（面板在問題被答之前就關了）', () => {
    expect(allowsFbdConfirmation('abandoned_no_judgment')).toBe(false);
    expect(allowsFbdConfirmation('timed_out')).toBe(false);
    expect(allowsFbdConfirmation(null)).toBe(false);
    expect(allowsFbdConfirmation(undefined)).toBe(false);
  });
});

describe('值的集合', () => {
  it('三個答案都在，而且「還沒看到」是其中一個正式答案', () => {
    expect(FBD_CONFIRMATIONS).toContain('acceptance');
    expect(FBD_CONFIRMATIONS).toContain('non_acceptance_protocol');
    expect(FBD_CONFIRMATIONS).toContain('not_yet_seen');
  });

  it('acceptance 目前是**一個**值 —— 兩種子類型要等方法論給出定義才拆', () => {
    // founder 原文說「兩種 Acceptance 之一」但沒說是哪兩種。
    // 真的拿到定義時，這條會紅 —— 那時候是**刻意**改它，不是繞過它。
    const acceptanceLike = FBD_CONFIRMATIONS.filter((v) => v.startsWith('acceptance'));
    expect(acceptanceLike).toEqual(['acceptance']);
  });

  it('認得自己的值，不認得別的', () => {
    expect(isFbdConfirmation('not_yet_seen')).toBe(true);
    expect(isFbdConfirmation('seen')).toBe(false);
    expect(isFbdConfirmation(null)).toBe(false);
    expect(isFbdConfirmation(undefined)).toBe(false);
    expect(isFbdConfirmation(5)).toBe(false);
  });
});

describe('🔴 沒答 ≠ 一個值', () => {
  it('沒有這一欄 → 回空物件（不是補一個 not_yet_seen）', () => {
    // 「他沒告訴我們」被寫成「他說還沒看到」的話，這一欄就開始替他回答，
    // 而這一欄存在的唯一理由是那句話是他自己說的。
    expect(readFbdConfirmation({})).toEqual({});
  });

  it('認不出來的值 → 也是空的（舊紀錄、壞掉的 storage）', () => {
    expect(readFbdConfirmation({ fbdConfirmation: 'yes' })).toEqual({});
    expect(readFbdConfirmation({ fbdConfirmation: null })).toEqual({});
  });

  it('答了就帶著', () => {
    expect(readFbdConfirmation({ fbdConfirmation: 'acceptance' }))
      .toEqual({ fbdConfirmation: 'acceptance' });
    expect(readFbdConfirmation({ fbdConfirmation: 'not_yet_seen' }))
      .toEqual({ fbdConfirmation: 'not_yet_seen' });
  });
});

describe('非接受門檻的算術', () => {
  it('ES：收復的低點 + 5（founder 原文 7223 → 7228）', () => {
    expect(nonAcceptanceThreshold(7223, 'ES')).toBe(7228);
  });

  it('連續合約後綴照 founder 自己的快訊形式（ES1!）', () => {
    expect(offsetKeyForSymbol('ES1!')).toBe('ES');
    expect(nonAcceptanceThreshold(7223, 'ES1!')).toBe(7228);
    expect(nonAcceptanceThreshold(7223, ' es1! ')).toBe(7228);
  });

  it('🔴 不認識的商品 → null，**不是** 7228', () => {
    // 這是這支測試真正守的那條。加一個 `?? 5` 進去，這三行會紅。
    expect(nonAcceptanceThreshold(7223, 'NQ')).toBeNull();
    expect(nonAcceptanceThreshold(7223, 'CL')).toBeNull();
    expect(nonAcceptanceThreshold(7223, 'MES')).toBeNull();
  });

  it('🔴 沒有錨點 → null（沿用錨點行「絕不編一個數字出來」那條既有紀律）', () => {
    expect(nonAcceptanceThreshold(null, 'ES')).toBeNull();
    expect(nonAcceptanceThreshold(undefined, 'ES')).toBeNull();
    expect(nonAcceptanceThreshold(Number.NaN, 'ES')).toBeNull();
    expect(nonAcceptanceThreshold(Number.POSITIVE_INFINITY, 'ES')).toBeNull();
  });

  it('沒有標的 → null', () => {
    expect(offsetKeyForSymbol(null)).toBeNull();
    expect(offsetKeyForSymbol('   ')).toBeNull();
    expect(nonAcceptanceThreshold(7223, null)).toBeNull();
    expect(nonAcceptanceThreshold(7223, '')).toBeNull();
  });

  it('偏移表只放有依據的商品', () => {
    expect(NON_ACCEPTANCE_OFFSET_POINTS.ES).toBe(5);
  });
});

describe('🔴 刻意沒有的東西', () => {
  it('沒有 conflict 函式 —— 「還沒看到＋進場了」是合理的回報，不是矛盾', () => {
    // 它是黃金法則點名的那件事，但它**完全說得通**：他做了，他說他做了。
    // 把它標成矛盾等於讓 TENKI 替那筆交易打分，而那是 compliance 紅線。
    // 這條紅了的時候要去讀契約最後那段 docblock，不是去讓它變綠。
    const names = Object.keys(fbd);
    expect(names.filter((n) => n.toLowerCase().includes('conflict'))).toEqual([]);
  });
});
