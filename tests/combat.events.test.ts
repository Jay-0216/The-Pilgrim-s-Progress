// 전투 이벤트(combat.events)는 "그 틱에 일어난 일"이다. 다음 틱으로 넘어가면 반드시 비어야 한다.
// 회귀: 컷신이 걸린 틱에는 step이 전투를 건너뛰며 지난 틱 이벤트를 그대로 돌려줘서,
// 화면이 마지막 일격(강타 24)·피격 번쩍임·히트스톱을 컷신 내내 매 틱 다시 재생했다(실제 플레이 버그).
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import type { GameContent } from '../src/sim/content/types';
import { createWorld, step } from '../src/sim/core/step';
import type { WorldState } from '../src/sim/core/types';
import type { StoryEventDef } from '../src/sim/story/types';
import type { CombatEvent } from '../src/sim/systems/combatTypes';

const P = 'p1';

/** 걸리자마자 대사에서 멈추는 컷신 하나만 있는 스토리 */
function withWaitingCutscene(): GameContent {
  const ev: StoryEventDef = { id: 'stuck', trigger: { on: 'auto', stage: 'a' }, actions: [{ type: 'narrate', text: '잠깐.' }] } as StoryEventDef;
  return { ...CONTENT, story: { stages: ['a', 'b'], events: { stuck: ev }, speakers: {} } };
}

const HEAVY_KILL: CombatEvent[] = [
  { type: 'hit', target: 'monster', id: 'forest_edge#1', damage: 24, x: 17, y: 7, heavy: true },
  { type: 'monster_dead', monsterId: 'forest_edge#1' },
  { type: 'hit', target: 'player', id: P, damage: 12, x: 17, y: 7, heavy: false },
];

describe('전투 이벤트는 한 틱만 산다', () => {
  it('컷신이 시작된 틱과 이어지는 컷신 틱에서 지난 틱의 전투 이벤트를 다시 내보내지 않는다', () => {
    const C = withWaitingCutscene();
    const base = createWorld(1, C, P, { map: 'placeholder', x: 20.5, y: 15.5 });
    // 직전 틱에 강타로 몬스터를 쓰러뜨렸고(이벤트가 남아 있음), 이번 틱에 컷신이 걸린다
    let s: WorldState = { ...base, story: { ...base.story, stage: 'a', cutscene: null, done: [] }, combat: { ...base.combat, events: HEAVY_KILL } };
    s = step(s, [], C);
    expect(s.story.cutscene?.eventId).toBe('stuck');
    expect(s.combat.events).toEqual([]);
    for (let i = 0; i < 5; i++) {
      s = step(s, [], C);
      expect(s.story.cutscene?.eventId).toBe('stuck');
      expect(s.combat.events).toEqual([]);
    }
  });
});
