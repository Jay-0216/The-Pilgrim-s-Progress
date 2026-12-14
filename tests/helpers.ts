import type { WorldState } from '../src/sim/core/types';
import { CONTENT } from '../src/content';
import type { GameContent, NpcDef } from '../src/sim/content/types';
/** 전투하기를 직접 켠 상태(야생 몬스터는 전투하기를 켠 사람에게만 덤빈다. 전투 동작·패턴을 보는 테스트용) */
export function battleOn(s: WorldState): WorldState {
  const players = Object.fromEntries(Object.entries(s.combat.players).map(([id, pc]) => [id, { ...pc, battle: true, pinned: true }]));
  return { ...s, combat: { ...s.combat, players } };
}


/** 실제 콘텐츠의 임시 맵(placeholder)에 몬스터 스폰을 더한 콘텐츠. 몬스터 id는 placeholder#0, #1 … */
export function withSpawns(spawns: { x: number; y: number; monster: string }[], base: GameContent = CONTENT): GameContent {
  const map = base.maps.placeholder!;
  return { ...base, maps: { ...base.maps, placeholder: { ...map, spawns } } };
}

/** 시험용 NPC 하나(평소 자리 = respawn, 주인공 시작 자리 바로 아래). 대사 노드 둘 */
export const GUIDE: NpcDef = {
  id: 'guide',
  name: '길잡이',
  persona: '시험용 길잡이. 짧게 말한다.',
  color: '#c9a227',
  home: 'respawn',
  entries: [{ node: 'hello', priority: 0 }],
  nodes: {
    hello: { lines: ['어서 와.', '어디로 가니?'], choices: [{ id: 'gate', text: '좁은 문으로', next: 'gate' }, { id: 'bye', text: '그만 갈게', leave: true }] },
    gate: { lines: ['저 빛을 따라가.'] },
  },
};

/** 실제 콘텐츠 + 시험용 NPC(GUIDE) */
export function withGuide(base: GameContent = CONTENT): GameContent {
  return { ...base, npcs: { ...base.npcs, guide: GUIDE } };
}
