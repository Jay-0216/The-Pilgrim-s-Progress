// 렌더 보간: 시뮬은 20Hz 고정 틱이라 그대로 그리면 50ms마다 위치가 뚝뚝 끊긴다.
// 직전 틱 상태(prev)와 지금 틱 상태(curr)를 accumulator 비율(alpha)로 섞어 "그리기 전용" 상태를 만든다.
// 시뮬 상태는 건드리지 않는다(결정성·저장 형식 그대로). 순수 함수(Phaser·DOM 없음).
import type { WorldState } from '../sim/core/types';

/** 한 틱에 이보다 많이 움직였으면 순간이동(문·워프·컷신 배치·불러오기)으로 보고 보간하지 않는다(타일) */
export const SNAP_TILES = 1.5;

interface Pos {
  map: string;
  x: number;
  y: number;
}

function lerpPos<T extends Pos>(a: Pos | undefined, b: T, alpha: number): T {
  if (!a || a.map !== b.map) return b;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return b;
  if (Math.hypot(dx, dy) > SNAP_TILES) return b;
  return { ...b, x: a.x + dx * alpha, y: a.y + dy * alpha };
}

function lerpAll<T extends Pos>(prev: Record<string, Pos>, curr: Record<string, T>, alpha: number): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [id, b] of Object.entries(curr)) out[id] = lerpPos(prev[id], b, alpha);
  return out;
}

/**
 * 그리기용 상태: 플레이어·NPC·몬스터 위치만 prev→curr 사이로 섞는다. 나머지는 curr 그대로.
 * alpha는 0~1(남은 accumulator / 틱 길이). prev가 없거나 같은 객체면 curr를 돌려준다.
 */
export function interpolateWorld(prev: WorldState | null, curr: WorldState, alpha: number): WorldState {
  if (!prev || prev === curr) return curr;
  const a = Math.min(1, Math.max(0, alpha));
  if (a === 1) return curr;
  return {
    ...curr,
    players: lerpAll(prev.players, curr.players, a),
    npcs: lerpAll(prev.npcs, curr.npcs, a),
    combat: { ...curr.combat, monsters: lerpAll(prev.combat.monsters, curr.combat.monsters, a) },
  };
}
