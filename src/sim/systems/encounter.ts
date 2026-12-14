// 스토리가 부르는 몬스터(컷신 spawn·despawn). 옛 프롤로그(src/sim/_archive/prologue.legacy.ts)에서 필요한 조각만 옮겼다.
// 몬스터 id는 `dyn:${tag}:${순번}`이라 같은 tag는 한 무리로 치울 수 있다.
import type { GameContent } from '../content/types';
import type { WorldState } from '../core/types';
import { createMonster } from './combatMonsters';
import { maxHpFor } from './difficulty';
import { placeCenter } from './npc';

/** 스토리가 부른 몬스터 id 접두사: `dyn:${tag}:${순번}` */
export const DYN_PREFIX = 'dyn:';
export const dynId = (tag: string, n: number) => `${DYN_PREFIX}${tag}:${n}`;
export const dynTag = (id: string): string | null => (id.startsWith(DYN_PREFIX) ? id.slice(DYN_PREFIX.length).split(':')[0]! : null);

/** tag 무리에서 다음 순번 */
function nextDynIndex(state: WorldState, tag: string): number {
  return Object.keys(state.combat.monsters).filter((id) => dynTag(id) === tag).length;
}

/** 장소에 몬스터 하나 부르기 */
export function spawnAt(state: WorldState, content: GameContent, monster: string, place: string, tag: string): { state: WorldState; id: string } {
  const def = content.monsters?.[monster];
  const c = placeCenter(content, place);
  const id = dynId(tag, nextDynIndex(state, tag));
  if (!def) return { state, id };
  const m = createMonster(id, monster, c.map, c.x, c.y, maxHpFor(def, c.map));
  return { state: { ...state, combat: { ...state.combat, monsters: { ...state.combat.monsters, [id]: m } } }, id };
}

/** tag 무리를 치운다 */
export function despawn(state: WorldState, tag: string): WorldState {
  const monsters = Object.fromEntries(Object.entries(state.combat.monsters).filter(([id]) => dynTag(id) !== tag));
  return { ...state, combat: { ...state.combat, monsters } };
}
