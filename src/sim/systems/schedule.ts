import type { Direction, Npc } from '../core/types';

export const NPC_SPEED_TILES_PER_SEC = 2;

function facing(dx: number, dy: number): Direction {
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}

/** 경로를 따라 한 틱 이동 */
export function moveNpc(npc: Npc, ticksPerSecond: number, speed = NPC_SPEED_TILES_PER_SEC): Npc {
  let { x, y, dir, map } = npc;
  const path = [...npc.path];
  let budget = speed / ticksPerSecond;
  let moved = false;
  while (budget > 1e-9 && path.length > 0) {
    const target = path[0]!;
    // 문 통과: 다른 맵의 도착 칸으로 바로 옮긴다(이동 거리를 쓰지 않음)
    if (target.map !== undefined) {
      map = target.map;
      ({ x, y } = target);
      path.shift();
      moved = true;
      continue;
    }
    const dx = target.x - x;
    const dy = target.y - y;
    const dist = Math.hypot(dx, dy);
    if (dist <= budget + 1e-9) {
      ({ x, y } = target);
      path.shift();
      budget -= dist;
    } else {
      x += (dx / dist) * budget;
      y += (dy / dist) * budget;
      budget = 0;
    }
    if (dist > 1e-9) {
      dir = facing(dx, dy);
      moved = true;
    }
  }
  return { ...npc, map, x, y, dir, path, moving: moved };
}
