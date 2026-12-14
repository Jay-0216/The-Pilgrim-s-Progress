import { describe, expect, it } from 'vitest';
import { backingScale, MAX_BACKING_PIXELS, MIN_QUALITY, QualityGovernor } from '../src/cinematic/quality';

describe('backingScale', () => {
  it('배율 2 고해상도 화면에서도 픽셀 상한을 넘지 않는다', () => {
    // 2880x1800 화면, 배율 2 → CSS 1440x900 (크래시가 재현된 환경)
    const k = backingScale(1440, 900, 2);
    expect(1440 * k * (900 * k)).toBeLessThanOrEqual(MAX_BACKING_PIXELS + 1);
    for (const [w, h, d] of [[2560, 1440, 1], [1920, 1080, 2], [3840, 2160, 1.5]] as const) {
      const s = backingScale(w, h, d);
      expect(w * s * h * s, `${w}x${h}@${d}`).toBeLessThanOrEqual(MAX_BACKING_PIXELS + 1);
    }
  });
  it('작은 창에서는 DPR(최대 2)을 그대로 쓴다', () => {
    expect(backingScale(800, 450, 1)).toBe(1);
    expect(backingScale(640, 360, 2)).toBe(2);
    expect(backingScale(400, 300, 3)).toBe(2);
  });
  it('품질을 낮추면 비례해서 줄고 바닥이 있다', () => {
    const full = backingScale(1440, 900, 2, 1);
    expect(backingScale(1440, 900, 2, 0.8)).toBeCloseTo(full * 0.8);
    expect(backingScale(1440, 900, 2, 0.1)).toBeCloseTo(full * MIN_QUALITY);
  });
});

describe('QualityGovernor', () => {
  it('무거운 프레임이 이어질 때만 한 단계 낮춘다', () => {
    const g = new QualityGovernor();
    for (let i = 0; i < QualityGovernor.SLOW_FRAMES - 1; i++) expect(g.frame(60)).toBe(false);
    expect(g.frame(16)).toBe(false); // 한 번 가벼우면 다시 센다
    for (let i = 0; i < QualityGovernor.SLOW_FRAMES - 1; i++) g.frame(60);
    expect(g.frame(60)).toBe(true);
    expect(g.quality).toBeCloseTo(0.8);
  });
  it('긴 공백(탭 전환)은 무시하고, 바닥 아래로는 내리지 않는다', () => {
    const g = new QualityGovernor();
    expect(g.frame(5000)).toBe(false);
    for (let i = 0; i < 1000; i++) g.frame(100);
    expect(g.quality).toBe(MIN_QUALITY);
  });
});

describe('holdProgress (길게 눌러 건너뛰기)', () => {
  it('누르지 않으면 0, 누른 시간에 비례하고 HOLD_MS에서 1', async () => {
    const { holdProgress, HOLD_MS } = await import('../src/cinematic/holdSkip');
    expect(holdProgress(null, 1000)).toBe(0);
    expect(holdProgress(1000, 1000 + HOLD_MS / 2)).toBeCloseTo(0.5);
    expect(holdProgress(1000, 1000 + HOLD_MS)).toBe(1);
    expect(holdProgress(1000, 1000 + HOLD_MS * 3)).toBe(1);
    expect(HOLD_MS).toBe(800);
  });
});
