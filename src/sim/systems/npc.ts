import type { GameContent, Place } from '../content/types';
import type { Npc } from '../core/types';
import { findRoute } from './path';
import { moveNpc } from './schedule';
import { TICKS_PER_SECOND } from './time';

/** 장소 칸의 중심 */
export function placeCenter(content: GameContent, place: string): Place {
  const p = content.places[place]!;
  return { map: p.map, x: p.x + 0.5, y: p.y + 0.5 };
}

/** 컷신이 멈춰 세운 자리(평소 자리로 돌아가지 않음). 붙잡기(holds)에 이 값이면 그 자리에 그대로 둔다 */
export const HOLD_HERE = '@cutscene';

/** 가야 할 장소: 붙잡힌 NPC(holds, 컷신)는 그 장소, 아니면 평소 자리(home) */
function targetPlace(content: GameContent, id: string, holds?: Record<string, string>): string {
  const held = holds?.[id];
  return held !== undefined && (held === HOLD_HERE || content.places[held]) ? held : content.npcs[id]!.home;
}

/** 평소 자리(붙잡힌 NPC는 그 장소)에 바로 배치 */
export function spawnNpcs(content: GameContent, holds?: Record<string, string>): Record<string, Npc> {
  return Object.fromEntries(
    Object.values(content.npcs).map((def) => {
      const held = targetPlace(content, def.id, holds);
      const place = held === HOLD_HERE ? def.home : held;
      return [def.id, { id: def.id, ...placeCenter(content, place), dir: 'down', moving: false, place, path: [] }];
    }),
  );
}

/** 가야 할 장소가 바뀐 NPC는 길을 찾아 걷는다. 붙잡힌 NPC는 그 장소 */
export function updateNpcs(
  npcs: Record<string, Npc>,
  content: GameContent,
  holds?: Record<string, string>,
  /** false를 돌려주는 NPC는 건드리지 않는다(따라오는 동료 등) */
  isActive?: (npc: Npc) => boolean,
): Record<string, Npc> {
  return Object.fromEntries(
    Object.entries(npcs).map(([id, npc]) => {
      if (isActive && !isActive(npc)) return [id, npc];
      if (!content.npcs[id]) return [id, npc];
      const place = targetPlace(content, id, holds);
      if (place === HOLD_HERE) return [id, moveNpc(npc, TICKS_PER_SECOND)];
      const next = place === npc.place ? npc : { ...npc, place, path: findRoute(content, npc, placeCenter(content, place)) };
      return [id, moveNpc(next, TICKS_PER_SECOND)];
    }),
  );
}
