// 사망의 그늘 골짜기의 어둠(DECISIONS 5단계). 그리기와 떨어진 순수 규칙이라 테스트할 수 있다.
import type { WorldState } from '../sim/core/types';

/** 어두운 맵과 그 어둠을 걷어 내는 플래그 */
export const DARK_MAPS: Readonly<Record<string, { clearFlag: string }>> = {
  shadow: { clearFlag: 'dawn' },
};
/** 이 컷신 동안은 빛이 퍼져 어둠이 옅어진다 */
export const LIGHT_EVENTS: ReadonlySet<string> = new Set(['prayer_burst']);
export const DARK_ALPHA = 0.93;
export const LIT_ALPHA = 0.25;

/** 지금 보이는 맵에서 어둠의 짙기(0이면 없음) */
export function darknessAlpha(world: WorldState, shownMap: string): number {
  const dark = DARK_MAPS[shownMap];
  if (!dark || world.story.flags[dark.clearFlag]) return 0;
  const ev = world.story.cutscene?.eventId;
  return ev && LIGHT_EVENTS.has(ev) ? LIT_ALPHA : DARK_ALPHA;
}
