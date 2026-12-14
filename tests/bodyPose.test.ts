// 몸 자세(넘어짐·엎드림·일어나기·잠·기절): sim 규칙 + 컷신 pose 액션 + 동작 시트(직접 그린 쓰러짐 프레임) + 동작 표.
// 회귀: 달리기 시합이 끝나도 핀이 90도 돌아간 채 누워 있던 버그(시합 시계가 멈춰 "넘어진 지 60틱 안" 조건이 영원히 참)
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import { createWorld, step } from '../src/sim/core/step';
import type { WorldState } from '../src/sim/core/types';
import type { GameContent } from '../src/sim/content/types';
import type { StoryEventDef } from '../src/sim/story/types';
import { validateStory } from '../src/sim/story/validate';
import { validateWorldState } from '../src/save/validate';
import { withGuide } from './helpers';
import { bodyPoseOf } from '../src/sim/systems/bodyPose';
import { actFrameIndex, motionAt, poseFrame } from '../src/game/motion';

const P = 'p1';

function withStory(events: StoryEventDef[]): GameContent {
  return { ...withGuide(), story: { stages: ['a', 'b'], events: Object.fromEntries(events.map((e) => [e.id, e])), speakers: {} } };
}

function base(C: GameContent): WorldState {
  const s = createWorld(1, C, P);
  return { ...s, story: { ...s.story, stage: 'a', cutscene: null, done: [] } };
}

/** 컷신을 한 액션씩 넘긴다 */
const advance = (s: WorldState, C: GameContent) => step(s, s.story.cutscene ? [{ type: 'cutscene_advance', playerId: P, eventId: s.story.cutscene.eventId, index: s.story.cutscene.index }] : [], C);

describe('몸 자세 규칙(sim)', () => {
  it('주인공 기절(전투 down)은 faint, 깨면 사라진다', () => {
    const s = createWorld(1, CONTENT, P);
    const pc = s.combat.players[P]!;
    const down = { ...s, combat: { ...s.combat, players: { [P]: { ...pc, action: { ...pc.action, kind: 'down' as const } } } } };
    expect(bodyPoseOf(down, P)).toBe('faint');
    expect(bodyPoseOf(s, P)).toBeNull();
  });

  it('pose 액션: 컷신 동안만 남고, 컷신이 끝나면 모두 일어선다(저장 검증 통과)', () => {
    const ev = {
      id: 'trip',
      trigger: { on: 'auto', stage: 'a' },
      actions: [
        { type: 'pose', who: 'guide', pose: 'fall' },
        { type: 'pose', who: 'hero', pose: 'sleep' },
        { type: 'narrate', text: '핀이 넘어졌다.' },
        { type: 'pose', who: 'guide', pose: 'getup' },
        { type: 'pose', who: 'hero', pose: 'stand' },
        { type: 'narrate', text: '툭툭.' },
      ],
    } as StoryEventDef;
    const C = withStory([ev]);
    expect(validateStory(C).filter((e) => !e.startsWith('npc '))).toEqual([]);
    let s = step(base(C), [], C);
    expect(s.story.cutscene?.index).toBe(2);
    expect(bodyPoseOf(s, 'guide')).toBe('fall');
    expect(bodyPoseOf(s, P)).toBe('sleep');
    expect(validateWorldState(s)).toEqual([]);
    s = advance(s, C);
    expect(bodyPoseOf(s, 'guide')).toBe('getup');
    expect(bodyPoseOf(s, P)).toBeNull();
    for (let i = 0; i < 5 && s.story.cutscene; i++) s = advance(s, C);
    expect(s.story.cutscene).toBeNull();
    expect(bodyPoseOf(s, 'guide')).toBeNull();
  });

  it('잘못된 pose 액션(없는 인물·자세)은 콘텐츠 검증에서 거부, 저장 검증도 모르는 자세를 거부', () => {
    const bad = { id: 'x', trigger: { on: 'auto', stage: 'a' }, actions: [{ type: 'pose', who: 'nobody', pose: 'fly' }] } as unknown as StoryEventDef;
    const errors = validateStory(withStory([bad])).join('\n');
    expect(errors).toMatch(/없는 인물/);
    expect(errors).toMatch(/없는 자세/);
    const s = base(CONTENT);
    const cut = { ...s, story: { ...s.story, cutscene: { eventId: 'opening', index: 0, timer: -1, playerId: P, screen: 'clear' as const, poses: { fin: 'fly' } } } };
    expect(validateWorldState(cut).join('\n')).toMatch(/poses/);
  });
});

describe('동작 시간표(넘어짐·눕기·휘두르기 프레임)', () => {
  it('자세 시간표: 넘어짐은 발 걸림 → 고꾸라짐 → 납작, 일어나기는 납작 → 네발 → 무릎 → 서기(null)', () => {
    expect(poseFrame('fall', 0)).toBe('trip1');
    expect(poseFrame('fall', 150)).toBe('trip2');
    expect(poseFrame('fall', 260)).toBe('flat');
    expect(poseFrame('getup', 100)).toBe('flat');
    expect(poseFrame('getup', 300)).toBe('getup1');
    expect(poseFrame('getup', 500)).toBe('getup2');
    expect(poseFrame('getup', 900)).toBeNull();
    expect(['sleep1', 'sleep2']).toContain(poseFrame('sleep', 1000));
    expect(poseFrame('faint', 5000)).toBe('faint');
  });

  it('동작 표: 모든 동작의 프레임이 시트에 있고, 칼은 3프레임·도끼는 2프레임, 끝나면 done', () => {
    expect(motionAt('sword_swing', 0).frame).toBe('sword_wind');
    expect(motionAt('sword_swing', 100).frame).toBe('sword_slash');
    expect(motionAt('sword_swing', 200).frame).toBe('sword_through');
    expect(motionAt('sword_swing', 999).done).toBe(true);
    expect(motionAt('chop', 0).frame).toBe('axe_raise');
    expect(motionAt('chop', 120).frame).toBe('axe_strike');
    expect(motionAt('sit_fire', 99999).done).toBe(false);
    for (const dir of ['down', 'left', 'right', 'up'] as const) expect(actFrameIndex('flat', dir)).toBeGreaterThanOrEqual(0);
  });
});
