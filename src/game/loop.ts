import type { Command } from '../sim/core/types';
import { TICKS_PER_SECOND } from '../sim/systems/time';

/** 한 틱 길이(ms). 렌더 보간 비율 = 남은 accumulator / TICK_MS */
export const TICK_MS = 1000 / TICKS_PER_SECOND;

/**
 * 고정 틱 실행. 일회성 명령(queued)은 첫 틱에 한 번만 들어가고,
 * 이번 프레임에 틱이 없으면 다음 프레임까지 보관한다. held(이동 등)는 매 틱 적용.
 */
export function runFixedSteps(
  acc: number,
  deltaMs: number,
  queued: Command[],
  held: Command[],
  tick: (commands: Command[]) => void,
): { acc: number; queued: Command[] } {
  let rest = acc + Math.min(deltaMs, 250);
  let pending = queued;
  while (rest >= TICK_MS) {
    tick([...pending, ...held]);
    pending = [];
    rest -= TICK_MS;
  }
  return { acc: rest, queued: pending };
}
