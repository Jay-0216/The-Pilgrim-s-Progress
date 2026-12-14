import { describe, expect, it } from 'vitest';
import { LOADING_CAST, LOADING_TIMING, castFor, holdBeforeHide } from '../src/game/ui/loadingTiming';

describe('불러오는 중 막', () => {
  // 만나기 전 동료는 나오지 않는다. 지금은 동료가 없어 글만 보인다(동료는 다음 단계에서 채운다)
  it('보여 줄 동료가 없으면 null, 있으면 만난 동료만 번갈아 나오고 대사는 각자 돌아간다', () => {
    expect(LOADING_CAST).toEqual([]);
    expect(castFor(0)).toBeNull();
    const list = [
      { npc: 'a', name: '가', always: true, lines: ['가1', '가2', '가3'] },
      { npc: 'b', name: '나', lines: ['나1', '나2', '나3'] },
    ];
    expect([0, 1, 2].map((n) => castFor(n, [], list)!.npc)).toEqual(['a', 'a', 'a']);
    expect([0, 1, 2, 3].map((n) => castFor(n, ['b'], list)!.npc)).toEqual(['a', 'b', 'a', 'b']);
    expect(castFor(0, ['b'], list)!.line).not.toBe(castFor(2, ['b'], list)!.line);
    expect(castFor(0, [], list)!.line).not.toBe(castFor(1, [], list)!.line);
  });
  it('짧은 로딩: 등장 전에 끝나면 기다리지 않는다(억지로 늘리지 않음)', () => {
    expect(holdBeforeHide({ shownAt: 0, revealedAt: null }, 200)).toBe(0);
  });
  it('등장했으면 최소 표시 시간만큼은 보여 준다(깜빡임 방지)', () => {
    const r = LOADING_TIMING.revealAfterMs;
    expect(holdBeforeHide({ shownAt: 0, revealedAt: r }, r + 100)).toBe(LOADING_TIMING.minVisibleMs - 100);
    expect(holdBeforeHide({ shownAt: 0, revealedAt: r }, r + 5000)).toBe(0);
  });
});
