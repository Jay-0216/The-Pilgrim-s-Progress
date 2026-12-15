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

/** 무리를 다 쓰러뜨렸을 때 켜지는 스토리 플래그(컷신의 spawn tag와 짝). 컷신 조건이 읽는다 */
export const clearedFlag = (tag: string) => `cleared_${tag}`;

/** 살아 있는 dyn 무리 tag들 */
function aliveTags(monsters: WorldState['combat']['monsters']): Set<string> {
  const out = new Set<string>();
  for (const [id, m] of Object.entries(monsters)) {
    const tag = dynTag(id);
    if (tag !== null && m.mode !== 'dead') out.add(tag);
  }
  return out;
}

/**
 * before에 살아 있던 무리가 after에 하나도 안 남으면 cleared_<tag>를 켠다.
 * despawn(컷신이 치움)은 스토리 단계에서 일어나 before에 이미 없으므로 켜지 않는다
 */
export function markCleared(before: WorldState, after: WorldState): WorldState {
  const was = aliveTags(before.combat.monsters);
  if (was.size === 0) return after;
  const now = aliveTags(after.combat.monsters);
  const flags: Record<string, boolean> = {};
  for (const t of was) if (!now.has(t) && after.story.flags[clearedFlag(t)] !== true) flags[clearedFlag(t)] = true;
  return Object.keys(flags).length === 0 ? after : { ...after, story: { ...after.story, flags: { ...after.story.flags, ...flags } } };
}
