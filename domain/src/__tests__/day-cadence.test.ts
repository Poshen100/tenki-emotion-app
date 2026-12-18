import {
  type DomainTradeResult,
  countsAsTrade,
  isLoss,
  isWin,
  normalizeTradeResult,
} from '../contracts/trade-result';
import type { RunnerOutcome } from '../contracts/runner-ledger';
import {
  DAILY_TRADE_BUDGET,
  DAY_CADENCE_STATES,
  resolveDayCadence,
  resolveTradingDayKey,
} from '../policies/day-cadence';

/** 2026-08-04 10:00 ET (14:00 UTC, EDT) — a normal in-session weekday morning. */
const MORNING_ET = Date.parse('2026-08-04T14:00:00Z');

function rec(result: DomainTradeResult | null, offsetMs = 0) {
  return { ts: MORNING_ET + offsetMs, tradeResult: result };
}

/**
 * A winning first trade carrying a runner report.
 *
 * ⚠️ Omitting `runnerOutcome` must leave the field **absent**, not undefined-
 * valued-but-present, because the whole point of the fall-through is that an
 * unreported ledger is indistinguishable from a record written before the
 * ledger existed.
 */
function win(runnerOutcome?: RunnerOutcome, offsetMs = 0) {
  const base = { ts: MORNING_ET + offsetMs, tradeResult: 'profit_taken' as const };
  return runnerOutcome === undefined ? base : { ...base, runnerOutcome };
}

const MIN = 60_000;

describe('resolveTradingDayKey', () => {
  it('uses the ET calendar day, not UTC', () => {
    // 2026-08-04 21:00 ET = 2026-08-05 01:00 UTC. A UTC key would say the 5th.
    const eveningET = Date.parse('2026-08-05T01:00:00Z');
    expect(resolveTradingDayKey(eveningET)).toBe('2026-08-04');
  });

  it('is DST-aware (EST vs EDT both land on the ET date)', () => {
    // January = EST (UTC-5): 2026-01-15 20:00 ET = 2026-01-16 01:00 UTC
    expect(resolveTradingDayKey(Date.parse('2026-01-16T01:00:00Z'))).toBe('2026-01-15');
    // July = EDT (UTC-4): 2026-07-15 21:00 ET = 2026-07-16 01:00 UTC
    expect(resolveTradingDayKey(Date.parse('2026-07-16T01:00:00Z'))).toBe('2026-07-15');
  });
});

describe('resolveDayCadence — §6.1 daily cadence', () => {
  it('no records at all → fresh', () => {
    const out = resolveDayCadence([], MORNING_ET);
    expect(out.state).toBe('fresh');
    expect(out.tradesToday).toBe(0);
  });

  it('first trade taken profit → stop_after_win（贏停規則）', () => {
    const out = resolveDayCadence([rec('profit_taken')], MORNING_ET + 30 * MIN);
    expect(out.state).toBe('stop_after_win');
    expect(out.tradesToday).toBe(1);
  });

  it('first trade stopped out → second_chance（輸的續作）', () => {
    const out = resolveDayCadence([rec('stopped_out')], MORNING_ET + 30 * MIN);
    expect(out.state).toBe('second_chance');
    expect(out.tradesToday).toBe(1);
  });

  it('two stop-outs → circuit_break（雙輸熔斷）', () => {
    const out = resolveDayCadence(
      [rec('stopped_out'), rec('stopped_out', 20 * MIN)],
      MORNING_ET + 30 * MIN,
    );
    expect(out.state).toBe('circuit_break');
    expect(out.tradesToday).toBe(2);
  });

  it('win then loss → day_complete, NOT circuit_break', () => {
    const out = resolveDayCadence(
      [rec('profit_taken'), rec('stopped_out', 20 * MIN)],
      MORNING_ET + 30 * MIN,
    );
    expect(out.state).toBe('day_complete');
    expect(out.tradesToday).toBe(2);
  });

  it('scratch is not a win — it does not trigger 贏停', () => {
    const out = resolveDayCadence([rec('scratch')], MORNING_ET + 30 * MIN);
    expect(out.state).toBe('second_chance');
  });

  it('scratch is not a loss — two scratches never circuit-break', () => {
    const out = resolveDayCadence(
      [rec('scratch'), rec('scratch', 20 * MIN)],
      MORNING_ET + 30 * MIN,
    );
    expect(out.state).toBe('day_complete');
  });

  it('one scratch + one stop-out is not a double loss', () => {
    const out = resolveDayCadence(
      [rec('scratch'), rec('stopped_out', 20 * MIN)],
      MORNING_ET + 30 * MIN,
    );
    expect(out.state).toBe('day_complete');
  });

  it('no_entry never consumes the daily budget（§7 step 7 是紀律，不是交易）', () => {
    const out = resolveDayCadence(
      [rec('no_entry'), rec('no_entry', 10 * MIN), rec('no_entry', 20 * MIN)],
      MORNING_ET + 30 * MIN,
    );
    expect(out.tradesToday).toBe(0);
    expect(out.state).toBe('fresh');
  });

  it('records predating the contract (null result) are not guessed at', () => {
    const out = resolveDayCadence([rec(null), rec(null, 10 * MIN)], MORNING_ET + 30 * MIN);
    expect(out.tradesToday).toBe(0);
    expect(out.state).toBe('fresh');
  });

  it('ignores yesterday — the tally resets on the ET day boundary', () => {
    const yesterday = MORNING_ET - 24 * 60 * MIN;
    const out = resolveDayCadence(
      [
        { ts: yesterday, tradeResult: 'stopped_out' },
        { ts: yesterday + 20 * MIN, tradeResult: 'stopped_out' },
      ],
      MORNING_ET,
    );
    expect(out.tradesToday).toBe(0);
    expect(out.state).toBe('fresh');
  });

  it('a late-evening ET trade still belongs to that ET day, not the next UTC day', () => {
    // 2026-08-04 21:00 ET (= 2026-08-05 01:00 UTC)
    const eveningET = Date.parse('2026-08-05T01:00:00Z');
    const out = resolveDayCadence(
      [{ ts: eveningET, tradeResult: 'profit_taken' }],
      eveningET + 10 * MIN,
    );
    expect(out.tradesToday).toBe(1);
    expect(out.state).toBe('stop_after_win');
  });

  it('orders by timestamp, not array order, when deciding "the first two"', () => {
    // Loss recorded second in the array but FIRST in time → first two are both losses.
    const out = resolveDayCadence(
      [rec('stopped_out', 20 * MIN), rec('stopped_out')],
      MORNING_ET + 30 * MIN,
    );
    expect(out.state).toBe('circuit_break');
  });

  it('over-budget days still just state the fact', () => {
    const out = resolveDayCadence(
      [rec('profit_taken'), rec('scratch', 10 * MIN), rec('scratch', 20 * MIN)],
      MORNING_ET + 30 * MIN,
    );
    expect(out.tradesToday).toBe(3);
    expect(out.state).toBe('day_complete');
  });

  it('exposes the §6.1 daily budget as a named constant', () => {
    expect(DAILY_TRADE_BUDGET).toBe(2);
  });
});

// 前半是節奏語言的紅線（評價／指示），後半直接照 `PROHIBITED_VOCABULARY_ZH`
// 抄過來 —— 這份清單原本漏了它們，於是 `contextZh` 曾經有兩句帶著「獲利」
// 與「停損」出貨（2026-09-26 抓到）。
//
// 🔴 為什麼是手抄而不是 import：`domain` 刻意不相依 `packages/engine`，
//    跨套件的文字檢查住 `scripts/check-vocab.sh`（PLAYBOOK：不要為一條斷言
//    開新的相依邊）。這裡只抄**這個檔案的文案可能撞到**的那幾個。
//
// 模組層宣告：`pending` 那組斷言也要掃同一份清單 —— 兩份清單遲早會漂移，
// 而漂移的那一份會靜靜地少掃幾個詞。
const BANNED = [
  '勝率', '建議', '應該', '休息', '表現', '獲利率', '期望值', '停手吧',
  '獲利', '虧損', '停損', '停利', '買入', '賣出', '交易建議',
];

describe('resolveDayCadence — compliance of the context line', () => {
  it('every state produces a factual line with no advice or evaluation', () => {
    const cases = [
      resolveDayCadence([], MORNING_ET),
      resolveDayCadence([rec('profit_taken')], MORNING_ET + 30 * MIN),
      resolveDayCadence([rec('stopped_out')], MORNING_ET + 30 * MIN),
      resolveDayCadence(
        [rec('stopped_out'), rec('stopped_out', 20 * MIN)],
        MORNING_ET + 30 * MIN,
      ),
      resolveDayCadence(
        [rec('profit_taken'), rec('scratch', 20 * MIN)],
        MORNING_ET + 30 * MIN,
      ),
      resolveDayCadence([win('still_running')], MORNING_ET + 30 * MIN),
      resolveDayCadence([win('structure_failed')], MORNING_ET + 30 * MIN),
    ];
    // 🔴 死斷言防護：每一個狀態都要真的被產出來過。少一格的話下面那個迴圈
    //    會安靜地少掃一句文案 —— 而新狀態正是最可能帶進禁用詞的那一句。
    expect([...new Set(cases.map((c) => c.state))].sort())
      .toEqual([...DAY_CADENCE_STATES].sort());
    for (const out of cases) {
      expect(out.contextZh.length).toBeGreaterThan(0);
      for (const word of BANNED) {
        expect(out.contextZh).not.toContain(word);
      }
    }
  });
});

// ═══════════════════════════════════════════════
// `pending` —— 進場了，結果還沒回填
// ═══════════════════════════════════════════════
// founder 2026-09-28 裁決：收束當下就問結果，但「還沒有結果」是預設且完全正常
// 的選項（部位常常在 30 分鐘決策窗關掉之後好幾小時才平倉）。
//
// 🔴 那個裁決如果存成 `null`，整條規則會**靜默失效** —— `resolveDayCadence`
//    用 `countsAsTrade()` 過濾當天紀錄，而 `countsAsTrade(null)` 是 false，
//    於是那筆決策從計數裡整個消失：額度永遠用不完、面板照樣彈、畫面上看不出
//    任何異狀。`pending` 就是為了擋這件事而存在的。
// @see docs/TRADINGVIEW-ALERT-SPEC.md §9b
describe('pending —— 未回填的結果', () => {
  it('算一筆交易（這是它存在的唯一理由）', () => {
    expect(countsAsTrade('pending')).toBe(true);
  });

  it('既不是贏也不是輸 —— 未知不等於好，也不等於壞', () => {
    expect(isWin('pending')).toBe(false);
    expect(isLoss('pending')).toBe(false);
  });

  it('跟 null 是兩件事：null 不算一筆，pending 算', () => {
    // null ＝ 連有沒有交易都不知道（契約前紀錄／未判定就離開）
    expect(countsAsTrade(null)).toBe(false);
    // pending ＝ 交易發生了，只是結果還沒回填
    expect(countsAsTrade('pending')).toBe(true);
  });

  it('存得回來（不會被 normalize 成 null）', () => {
    expect(normalizeTradeResult('pending')).toBe('pending');
  });

  // ⚠️ 這條是本組的核心：它直接驗「額度會被消耗」。
  // 把 pending 換成 null（也就是回到裁決被誤實作的樣子）→ tradesToday 變 0、
  // state 變 fresh，這條紅。
  it('🔴 一筆未回填的決策仍然消耗當日額度', () => {
    const out = resolveDayCadence([rec('pending')], MORNING_ET + 30 * MIN);
    expect(out.tradesToday).toBe(1);
    expect(out.state).not.toBe('fresh');
  });

  it('一筆 pending → second_chance，不是 stop_after_win（未知 ≠ 贏，第二次機會保持開著）', () => {
    const out = resolveDayCadence([rec('pending')], MORNING_ET + 30 * MIN);
    expect(out.state).toBe('second_chance');
  });

  it('兩筆 pending → day_complete，不是 circuit_break（額度用完是事實，雙輸不是）', () => {
    const out = resolveDayCadence(
      [rec('pending'), rec('pending', 40 * MIN)],
      MORNING_ET + 60 * MIN,
    );
    expect(out.tradesToday).toBe(2);
    expect(out.state).toBe('day_complete');
  });

  it('pending + 停損 → day_complete，不得宣稱一個驗證不了的雙輸', () => {
    const out = resolveDayCadence(
      [rec('pending'), rec('stopped_out', 40 * MIN)],
      MORNING_ET + 60 * MIN,
    );
    expect(out.state).toBe('day_complete');
  });

  it('回填之後節奏狀態會回溯改變（狀態是從紀錄重算的，不能快取）', () => {
    const before = resolveDayCadence([rec('pending')], MORNING_ET + 30 * MIN);
    expect(before.state).toBe('second_chance');
    // 同一筆決策，結果回填成獲利了結之後，贏停規則才成立
    const after = resolveDayCadence([rec('profit_taken')], MORNING_ET + 30 * MIN);
    expect(after.state).toBe('stop_after_win');
  });

  it('contextZh 在 pending 的路徑上仍然只陳述事實', () => {
    const out = resolveDayCadence([rec('pending')], MORNING_ET + 30 * MIN);
    for (const banned of BANNED) {
      expect(out.contextZh).not.toContain(banned);
    }
  });
});

// ═══════════════════════════════════════════════
// Profit protection mode —— 贏了那一天的三種狀態（founder 2026-12-12）
// ═══════════════════════════════════════════════
// 方法論的原話：贏了就坐在 runner 上整天不動，除非 runner **被掃出場**
// 且有事先計劃好的新 setup。在這之前 `stop_after_win` 是個死胡同：結構把
// runner 打掉之後，快訊照樣被收摺 —— 也就是在方法論允許出手的時候把快訊藏起來。
//
// 🔴 這一組最重要的兩條是 `cut_early` 與「沒答」：兩者都**留在 stop_after_win**。
//    規則說的是 runner 被掃出場，不是他自己砍掉的；而沒答就是沒答。
describe('resolveDayCadence — profit protection mode', () => {
  it('runner 還在跑 → holding_runner（坐著不動，這就是 profit protection mode）', () => {
    const out = resolveDayCadence([win('still_running')], MORNING_ET + 30 * MIN);
    expect(out.state).toBe('holding_runner');
    expect(out.contextZh).toBe('今天第 1 筆 · runner 還在跑');
  });

  it('結構失效才出 → runner_stopped（第二筆的條件之一成立）', () => {
    const out = resolveDayCadence([win('structure_failed')], MORNING_ET + 30 * MIN);
    expect(out.state).toBe('runner_stopped');
    expect(out.contextZh).toBe('今天第 1 筆 · runner 結構失效才出');
  });

  it('🔴 結構還在就自己出了 → 仍然 stop_after_win（規則說的是被掃出場）', () => {
    const out = resolveDayCadence([win('cut_early')], MORNING_ET + 30 * MIN);
    expect(out.state).toBe('stop_after_win');
  });

  it('🔴 沒留 runner → stop_after_win（沒有東西可以停損出場）', () => {
    const out = resolveDayCadence([win('no_runner')], MORNING_ET + 30 * MIN);
    expect(out.state).toBe('stop_after_win');
  });

  it('🔴 沒報告 runner → stop_after_win，文案逐字不變（沒答 ≠ 一個值）', () => {
    const out = resolveDayCadence([win()], MORNING_ET + 30 * MIN);
    expect(out.state).toBe('stop_after_win');
    // 既有紀錄（契約之前寫的、或他就是沒回答）行為與文案都不得改變
    expect(out.contextZh).toBe('今天第 1 筆 · 上一筆達到目標');
  });

  it('🔴 holding_runner / runner_stopped 的文案都不宣稱「可以再做一筆」', () => {
    const lines = [
      resolveDayCadence([win('still_running')], MORNING_ET + 30 * MIN).contextZh,
      resolveDayCadence([win('structure_failed')], MORNING_ET + 30 * MIN).contextZh,
    ];
    // 他的規則有**兩個** AND 條件，第二個（事先計劃好的 setup）還沒做。
    for (const line of lines) {
      for (const word of ['可以', '可', '再做', '還能', '允許', '解除']) {
        expect(line).not.toContain(word);
      }
    }
  });

  it('runner 報告只在第一筆是贏的時候有分量（輸的那一筆照樣 second_chance）', () => {
    const out = resolveDayCadence(
      [{ ts: MORNING_ET, tradeResult: 'stopped_out', runnerOutcome: 'structure_failed' }],
      MORNING_ET + 30 * MIN,
    );
    expect(out.state).toBe('second_chance');
  });

  it('🔴 兩筆之後 runner 報告不再改變狀態（第二筆開始走筆數規則）', () => {
    const out = resolveDayCadence(
      [win('still_running'), rec('stopped_out', 20 * MIN)],
      MORNING_ET + 30 * MIN,
    );
    expect(out.state).toBe('day_complete');
  });
});

// ═══════════════════════════════════════════════════════════
// `fresh` 的那一句（2026-12-13）
//
// 🔴 它原本是「今天還沒有決策紀錄」，而這個狀態的判準是 `countsAsTrade` ——
//    兩筆判定不成立（`no_entry`）照樣讓 `tradesToday` 是 0，於是畫面在他
//    剛寫完兩筆紀錄之後告訴他今天什麼紀錄都沒有。被略過的快訊是同一個形狀，
//    這也是它被發現的方式（`docs/research/MANCINI-REVIEW-2026-12.md` §2.2）。
// ⚠️ 這裡釘的是「那句話不得宣稱一件它不知道的事」，不是某一種措辭 ——
//    所以斷言分兩半：狀態逐字不變、而那句話不得再說「沒有紀錄」。
// ═══════════════════════════════════════════════════════════
describe('resolveDayCadence — fresh 的那一句不得否認已經存在的紀錄', () => {
  it('🔴 今天兩筆判定不成立 → 狀態仍是 fresh（額度沒動用，行為不變）', () => {
    const out = resolveDayCadence(
      [rec('no_entry', -2 * 60 * MIN), rec('no_entry', -60 * MIN)],
      MORNING_ET,
    );
    expect(out.state).toBe('fresh');
    expect(out.tradesToday).toBe(0);
  });

  it('🔴 但那句話不得說「今天還沒有決策紀錄」—— 他今天寫了兩筆', () => {
    const out = resolveDayCadence(
      [rec('no_entry', -2 * 60 * MIN), rec('no_entry', -60 * MIN)],
      MORNING_ET,
    );
    expect(out.contextZh).not.toContain('決策紀錄');
    expect(out.contextZh).not.toContain('沒有紀錄');
  });

  it('⚠️ 一筆都沒有的那一天也走同一句 —— 兩種情形共用一句，所以它必須對兩者都真', () => {
    const none = resolveDayCadence([], MORNING_ET);
    const stoodDown = resolveDayCadence([rec('no_entry', -60 * MIN)], MORNING_ET);
    expect(none.state).toBe('fresh');
    expect(stoodDown.state).toBe('fresh');
    expect(none.contextZh).toBe(stoodDown.contextZh);
  });

  it('🔴 移動停利出場停在鎖住那一側（2026-12-17）', () => {
    // 它看起來最像 `structure_failed`（確實有一個停損把他帶出場），但那個
    // 停損的位置是**他自己**挪上去的 —— 他的規則說的是結構，不是他的停損。
    // 升級它就等於在方法說「坐著別動」的那一天放開快訊收摺。
    const trailed = resolveDayCadence([win('trailed_out')], MORNING_ET);
    expect(trailed.state).toBe('stop_after_win');
    expect(trailed.contextZh).toBe(resolveDayCadence([win()], MORNING_ET).contextZh);
    expect(trailed.contextZh).not.toContain('結構');
    expect(trailed.contextZh).not.toContain('runner');
  });

  it('🔴 兩個鎖利欄位完全不影響日界節奏（2026-12-17，缺口 B）', () => {
    // 它們說的是「已經下桌的那部分怎麼處理」，不是 runner 在哪裡。
    // 讓它們影響節奏，等於讓幾小時後的回填回頭改變快訊的行為。
    const plain = resolveDayCadence([win()], MORNING_ET);
    for (const lock of ['locked', 'not_locked', 'never_reached'] as const) {
      for (const field of ['firstLevelLock', 'secondLevelLock'] as const) {
        const out = resolveDayCadence(
          [{ ...win(), [field]: lock }] as never, MORNING_ET,
        );
        expect([out.state, out.contextZh]).toEqual([plain.state, plain.contextZh]);
      }
    }
  });

  it('🔴 五個 runner 結局裡，只有兩個會換掉狀態', () => {
    const states = (['structure_failed', 'trailed_out', 'cut_early',
      'still_running', 'no_runner'] as const)
      .map((o) => resolveDayCadence([win(o)], MORNING_ET).state);
    expect(states).toEqual([
      'runner_stopped', 'stop_after_win', 'stop_after_win',
      'holding_runner', 'stop_after_win',
    ]);
  });

  it('🔴 那一句仍然只陳述事實，不下指示', () => {
    const line = resolveDayCadence([], MORNING_ET).contextZh;
    for (const word of ['可以', '應該', '建議', '請', '去', '最好']) {
      expect(line).not.toContain(word);
    }
  });
});
