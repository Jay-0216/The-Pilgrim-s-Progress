import { describe, expect, it } from 'vitest';
import { tagCovers } from '../src/game/fx/nameTagLayout';

describe('이름표 겹침', () => {
  const me = { x: 100, y: 200 };
  it('바로 뒤(위)에 선 사람을 덮으면 숨긴다', () => {
    expect(tagCovers(me, [{ x: 102, y: 168 }])).toBe(true);
  });
  it('앞에 선 사람·옆으로 떨어진 사람·멀리 뒤에 선 사람은 상관없다', () => {
    expect(tagCovers(me, [{ x: 100, y: 232 }, { x: 132, y: 168 }, { x: 100, y: 100 }])).toBe(false);
  });
});
