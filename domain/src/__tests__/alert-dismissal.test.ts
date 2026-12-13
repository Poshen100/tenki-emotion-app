/**
 * 略過也記一筆（founder 2026-12-13）。
 *
 * 🔴 這支守的重點有三個，依危險程度排序：
 *   1. **舊語意的紀錄仍然算決策。** denylist 寫錯方向（變成 allowlist）
 *      的話，幾個月的既有紀錄會靜默地從每一個分母裡消失。
 *   2. **略過不得算進任何統計。**
 *   3. **這裡不得長出「略過率」。** 那是行為評分穿著統計的衣服。
 */
import * as dismissal from '../contracts/alert-dismissal';
import {
  DISMISSED_AT_ARRIVAL,
  NON_DECISION_TAGS,
  countsAsDecision,
  isDismissal,
} from '../contracts/alert-dismissal';
import { countsAsTrade } from '../contracts/trade-result';
import { resolveDayCadence } from '../policies/day-cadence';

describe('略過這個 tag', () => {
  it('認得自己，不認得別的', () => {
    expect(isDismissal(DISMISSED_AT_ARRIVAL)).toBe(true);
    expect(isDismissal('judged_stood_down')).toBe(false);
    expect(isDismissal('dismissed')).toBe(false);
    expect(isDismissal(null)).toBe(false);
    expect(isDismissal(undefined)).toBe(false);
  });

  it('🔴 清單被釘住 —— 加第二種非決策紀錄時這條會紅，那時候是刻意改它', () => {
    expect([...NON_DECISION_TAGS]).toEqual(['dismissed_at_arrival']);
  });
});

describe('🔴 什麼東西可以進統計', () => {
  it('略過不行', () => {
    expect(countsAsDecision(DISMISSED_AT_ARRIVAL)).toBe(false);
  });

  it('兩個判定出口都行', () => {
    expect(countsAsDecision('judged_entered')).toBe(true);
    expect(countsAsDecision('judged_stood_down')).toBe(true);
  });

  it('未判定就離開**也**算決策 —— 它是這頁唯一真正「沒走完」的那一類', () => {
    // 它不算紀律，但它是一筆真的決策：面板開過、他進去過。
    // 排掉它等於讓「沒走完」從分母裡消失，完成率就永遠是 100%。
    expect(countsAsDecision('abandoned_no_judgment')).toBe(true);
  });

  it('🔴 舊語意的紀錄全部仍然算決策（denylist 存在的全部理由）', () => {
    // 寫成 allowlist 的話，這四個只要漏一個，幾個月的既有紀錄就靜默地
    // 從每一個分母裡消失 —— 而完成率會因此往上跳，看起來像變好了。
    for (const legacy of ['stayed_disciplined', 'timed_out', 'broke_discipline', 'no_action_taken']) {
      expect(countsAsDecision(legacy)).toBe(true);
    }
  });

  it('認不得的、沒有這一欄的，都還是決策（不是我們沒看過就不存在）', () => {
    expect(countsAsDecision('something_from_2027')).toBe(true);
    expect(countsAsDecision(undefined)).toBe(true);
    expect(countsAsDecision(null)).toBe(true);
  });
});

describe('🔴 節奏熔斷結構上看不到略過紀錄', () => {
  it('tradeResult: null → countsAsTrade 為 false（這是那道保證的全部機制）', () => {
    expect(countsAsTrade(null)).toBe(false);
  });

  it('一整天只有略過紀錄 → 仍然是 fresh、0 筆', () => {
    // 🔴 這條不是在測 day-cadence，是在測**它不需要被改**。
    //    哪天有人把略過紀錄的 tradeResult 從 null 改成別的值，這裡會紅。
    const now = Date.UTC(2026, 11, 13, 18, 0, 0);
    const day = resolveDayCadence(
      [
        { ts: now - 3_600_000, tradeResult: null },
        { ts: now - 1_800_000, tradeResult: null },
        { ts: now - 600_000, tradeResult: null },
      ],
      now,
    );
    expect(day.tradesToday).toBe(0);
    expect(day.state).toBe('fresh');
  });

  it('略過不得吃掉贏停之後的那一格', () => {
    const now = Date.UTC(2026, 11, 13, 18, 0, 0);
    const day = resolveDayCadence(
      [
        { ts: now - 7_200_000, tradeResult: 'profit_taken' },
        { ts: now - 600_000, tradeResult: null },
      ],
      now,
    );
    expect(day.tradesToday).toBe(1);
    expect(day.state).toBe('stop_after_win');
  });
});

describe('🔴 刻意沒有的東西', () => {
  it('沒有「略過率」或任何聚合 —— 那是行為評分穿著統計的衣服', () => {
    const names = Object.keys(dismissal);
    expect(names.filter((n) => /rate|score|streak|count[A-Z]*$/i.test(n)
      && n !== 'countsAsDecision')).toEqual([]);
  });

  it('沒有把略過接上紀律軸的任何函式', () => {
    const names = Object.keys(dismissal);
    expect(names.filter((n) => /disciplin/i.test(n))).toEqual([]);
  });
});
