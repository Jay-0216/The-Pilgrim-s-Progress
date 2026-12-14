import { describe, expect, it } from 'vitest';
import { follow, stackBubbles, stackLifts } from '../src/game/fx/bubbleLayout';

describe('말풍선 따라가기', () => {
  it('±1도트 떨림에는 움직이지 않는다(걸을 때 글자가 떨리던 버그)', () => {
    let x = 100;
    for (let i = 0; i < 60; i++) {
      const next = follow(x, 100 + (i % 2 ? 1 : -1), 1.6);
      expect(next).toBe(x);
      x = next;
    }
  });
  it('한 방향으로 걸으면 되돌아가지 않고 slack 거리로 따라간다', () => {
    let x = 0;
    for (let i = 1; i <= 100; i++) {
      const next = follow(x, i * 2 + (i % 2 ? 1 : -1), 1.6);
      expect(next).toBeGreaterThanOrEqual(x);
      x = next;
    }
    expect(Math.abs(x - 199)).toBeLessThanOrEqual(1.6);
  });
});

describe('말풍선 쌓기', () => {
  const box = (x: number, y: number) => ({ x, y, w: 100, h: 20 });
  it('안 겹치면 제자리', () => {
    expect(stackLifts([box(0, 100), box(200, 100)], 4)).toEqual([0, 0]);
  });
  it('겹치면 위로 쌓고, 셋이어도 서로 안 겹친다', () => {
    const b = [box(0, 100), box(20, 104), box(40, 98)];
    const top = stackLifts(b, 4).map((l, i) => b[i]!.y - l).sort((p, q) => p - q);
    expect(top[1]! - top[0]!).toBeGreaterThanOrEqual(24);
    expect(top[2]! - top[1]!).toBeGreaterThanOrEqual(24);
  });
});

describe('말풍선은 다른 사람 몸을 덮지 않는다', () => {
  it('뒤에 선 동료 위로 올리고, 말하는 사람 자신의 몸은 무시한다', () => {
    const hero = { id: 'hero', x: 100, y: 200, w: 22, h: 54 };
    const fin = { id: 'fin', x: 100, y: 168, w: 22, h: 54 };
    const bubble = { x: 100, y: 156, w: 160, h: 30 }; // 주인공 머리 위(발 200 - 44)
    const [lift] = stackLifts([bubble], 5, [hero, fin], ['hero']);
    expect(bubble.y - lift!).toBeLessThanOrEqual(fin.y - fin.h - 5);
    expect(stackLifts([bubble], 5, [hero], ['hero'])[0]).toBe(0);
  });
});

describe('사람이 위로 줄지어 있으면 옆으로', () => {
  it('maxLift를 넘게 올라가야 하면 옆으로 비키고 겹치지 않는다', () => {
    const column = [1, 2, 3].map((n) => ({ id: `c${n}`, x: 100, y: 200 - 32 * n, w: 40, h: 54 }));
    const bubble = { x: 100, y: 156, w: 160, h: 30 };
    const [p] = stackBubbles([bubble], 5, column, ['hero'], 70);
    expect(p!.lift).toBeLessThanOrEqual(70);
    expect(Math.abs(p!.dx)).toBeGreaterThan(0);
    const x = bubble.x + p!.dx;
    for (const c of column) expect(Math.abs(c.x - x) >= (c.w + bubble.w) / 2 || bubble.y - p!.lift <= c.y - c.h || bubble.y - p!.lift - bubble.h >= c.y).toBe(true);
  });
});
