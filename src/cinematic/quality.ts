/**
 * 연출 캔버스 해상도·품질 관리. 내장 GPU에서 고해상도(배율 2) 화면은 백버퍼가 400만 픽셀을 넘어
 * 매 프레임 GPU가 포화되고, 멈춤이 길어지면 크롬 GPU 프로세스가 죽는다(exit_code=34, 2026-12-06 재현).
 * 그래서 픽셀 수에 상한을 두고, 실제 프레임이 계속 무거우면 해상도를 더 낮춘다.
 */

/** 연출 백버퍼 최대 픽셀 수(약 1690x950). 블룸·그레인이 있어 이 이상은 눈에 띄는 차이가 작다 */
export const MAX_BACKING_PIXELS = 1_600_000;
/** 자동 하향의 바닥(픽셀 상한 대비 배율) */
export const MIN_QUALITY = 0.5;

/** CSS 크기·DPR·품질(0.5~1) → 백버퍼 배율(CSS 1px당 픽셀) */
export function backingScale(cssW: number, cssH: number, dpr: number, quality = 1): number {
  const area = Math.max(1, cssW * cssH);
  const budget = Math.sqrt(MAX_BACKING_PIXELS / area);
  return Math.max(0.25, Math.min(dpr, 2, budget) * Math.min(1, Math.max(MIN_QUALITY, quality)));
}

/**
 * 프레임 시간을 보고 품질을 내린다(올리지는 않는다: 오르내리며 깜빡이는 것보다 안정이 우선).
 * 무거운 프레임(>= SLOW_MS)이 연속 SLOW_FRAMES번이면 한 단계(×0.8) 낮춘다.
 */
export class QualityGovernor {
  static readonly SLOW_MS = 42;
  static readonly SLOW_FRAMES = 20;
  quality = 1;
  private slow = 0;

  /** 프레임 간격(ms)을 넣는다. 품질이 바뀌면 true */
  frame(dtMs: number): boolean {
    // 탭 전환 등으로 생긴 아주 긴 공백은 성능 신호가 아니다
    if (dtMs > 1000) {
      this.slow = 0;
      return false;
    }
    this.slow = dtMs >= QualityGovernor.SLOW_MS ? this.slow + 1 : 0;
    if (this.slow < QualityGovernor.SLOW_FRAMES || this.quality <= MIN_QUALITY) return false;
    this.slow = 0;
    this.quality = Math.max(MIN_QUALITY, this.quality * 0.8);
    return true;
  }
}
