import { describe, expect, it } from 'vitest';
import { ensureOnScreen, isVisibleOnSomeDisplay } from '../electron/windowBounds.mjs';

const primary = { x: 0, y: 0, width: 1920, height: 1040 };
const right = { x: 1920, y: 0, width: 1280, height: 984 };

describe('데스크탑 창 위치 안전장치', () => {
  it('화면 안의 창은 그대로 둔다', () => {
    const b = { x: 320, y: 180, width: 1280, height: 720 };
    expect(ensureOnScreen(b, [primary], primary)).toEqual(b);
  });

  it('화면 밖(x=-3000) 창은 주 화면 가운데로 옮긴다', () => {
    const b = { x: -3000, y: 50, width: 1280, height: 720 };
    expect(ensureOnScreen(b, [primary], primary)).toEqual({ x: 320, y: 160, width: 1280, height: 720 });
  });

  it('조금만 걸친 창(잡을 수 없음)도 옮긴다', () => {
    const b = { x: 1900, y: 100, width: 1280, height: 720 };
    expect(isVisibleOnSomeDisplay(b, [primary])).toBe(false);
    expect(ensureOnScreen(b, [primary], primary).x).toBe(320);
  });

  it('보조 모니터 위의 창은 그대로, 그 모니터가 빠지면 주 화면으로', () => {
    const b = { x: 2000, y: 100, width: 1280, height: 720 };
    expect(ensureOnScreen(b, [primary, right], primary)).toEqual(b);
    expect(ensureOnScreen(b, [primary], primary)).toEqual({ x: 320, y: 160, width: 1280, height: 720 });
  });

  it('주 화면보다 큰 창은 작업 영역에 맞게 줄인다', () => {
    const small = { x: 0, y: 0, width: 1024, height: 600 };
    const b = { x: -5000, y: -5000, width: 1280, height: 720 };
    expect(ensureOnScreen(b, [small], small)).toEqual({ x: 0, y: 0, width: 1024, height: 600 });
  });
});
