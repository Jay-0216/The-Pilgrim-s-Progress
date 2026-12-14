/** 컷신(영상처럼 재생하는 장면)이 끝난 방식 */
export type CinematicEnd = 'finished' | 'skipped';

/** 재생 중인 컷신 손잡이. 천로역정의 컷신(복음전도자·십자가 등)은 다음 단계에서 만든다 */
export interface CinematicHandle {
  done: Promise<CinematicEnd>;
  /** 결과 없이 즉시 정리(씬 종료 등) */
  destroy(): void;
}
