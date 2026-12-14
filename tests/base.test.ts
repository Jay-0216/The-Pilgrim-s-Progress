// 천로역정 1단계 기반: 새 월드 → 임시 맵 걷기 → NPC 대화 → 컷신 엔진 → 저장 왕복.
// 실제 지역·대사는 2단계부터. 여기서는 남겨 둔 기반이 서로 맞물려 도는지만 본다.
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import type { GameContent } from '../src/sim/content/types';
import { createWorld, step, START_MAP } from '../src/sim/core/step';
import type { Command, WorldState } from '../src/sim/core/types';
import type { StoryEventDef } from '../src/sim/story/types';
import { createEnvelope, parseSaveText } from '../src/save/format';
import { validateWorldState } from '../src/save/validate';
import { validateNpc } from '../src/sim/content/validate';
import { validateSpawnStages, validateStory } from '../src/sim/story/validate';
import { GUIDE, withGuide } from './helpers';

const walk = (s: WorldState, dx: number, dy: number, ticks: number, c: GameContent = CONTENT) => {
  const move: Command = { type: 'move', playerId: 'p1', dx, dy };
  for (let i = 0; i < ticks; i++) s = step(s, [move], c);
  return s;
};

describe('새 월드', () => {
  it('임시 맵의 시작 장소에서, 가방에 빵 3개를 들고 시작한다', () => {
    const s = createWorld(1, CONTENT);
    const start = CONTENT.places.start!;
    expect(START_MAP).toBe('placeholder');
    expect(s.players.p1).toMatchObject({ map: 'placeholder', x: start.x + 0.5, y: start.y + 0.5 });
    expect(s.inventories.p1!.items).toEqual([{ id: 'bread', count: 3 }]);
    expect(s.story.stage).toBe('start');
    expect(Object.keys(CONTENT.npcs)).toEqual([]);
    expect(validateWorldState(s)).toEqual([]);
  });
  it('같은 시드·같은 입력이면 같은 결과(결정적)', () => {
    expect(walk(createWorld(5, CONTENT), 1, 1, 40)).toEqual(walk(createWorld(5, CONTENT), 1, 1, 40));
  });
});

describe('콘텐츠 검사기', () => {
  it('지금 콘텐츠(스토리·스폰)와 시험용 길잡이는 검사를 통과한다', () => {
    expect(validateStory(CONTENT)).toEqual([]);
    expect(validateSpawnStages(CONTENT)).toEqual([]);
    expect(validateNpc(GUIDE, CONTENT.places)).toEqual([]);
  });
  it('없는 장소에 사는 NPC는 잡아낸다', () => {
    expect(validateNpc({ ...GUIDE, home: 'nowhere' }, CONTENT.places).join()).toMatch(/nowhere/);
  });
});

describe('임시 맵 걷기', () => {
  it('걸으면 그 방향으로 움직이고, 가장자리 숲(막힌 칸)은 못 넘는다', () => {
    const s0 = createWorld(1, CONTENT);
    const right = walk(s0, 1, 0, 10);
    expect(right.players.p1!.x).toBeGreaterThan(s0.players.p1!.x);
    expect(right.players.p1!.dir).toBe('right');
    // 오래 걸어도 맵 가장자리 두 칸(숲) 안쪽에 멈춘다
    const map = CONTENT.maps.placeholder!.tiles;
    const far = walk(s0, -1, -1, 2000);
    expect(far.players.p1!.x).toBeGreaterThanOrEqual(2);
    expect(far.players.p1!.y).toBeGreaterThanOrEqual(2);
    const farOther = walk(s0, 1, 1, 2000);
    expect(farOther.players.p1!.x).toBeLessThanOrEqual(map.width - 2);
    expect(farOther.players.p1!.y).toBeLessThanOrEqual(map.height - 2);
  });
});

describe('NPC 대화(시험용 길잡이)', () => {
  it('말 걸기 → 줄 넘기기 → 선택지 → 다음 마디 → 끝', () => {
    const C = withGuide();
    const home = C.places.respawn!;
    let s = createWorld(1, C, 'p1', { map: home.map, x: home.x - 0.5, y: home.y + 0.5 });
    s = step(s, [{ type: 'talk', playerId: 'p1', npcId: 'guide' }], C);
    expect(s.dialogues.p1).toMatchObject({ npcId: 'guide', nodeId: 'hello', lineIndex: 0 });
    s = step(s, [{ type: 'advance', playerId: 'p1', nodeId: 'hello', lineIndex: 0 }], C);
    s = step(s, [{ type: 'choose', playerId: 'p1', nodeId: 'hello', choiceId: 'gate' }], C);
    expect(s.dialogues.p1).toMatchObject({ nodeId: 'gate', lineIndex: 0 });
    s = step(s, [{ type: 'end_talk', playerId: 'p1' }], C);
    expect(s.dialogues.p1 ?? null).toBeNull();
  });
});

describe('컷신 엔진', () => {
  it('자동 컷신: 대사 → 아이템 → 단계 바꾸기가 차례로 돈다', () => {
    const ev = {
      id: 'opening',
      trigger: { on: 'auto', stage: 'start' },
      actions: [
        { type: 'narrate', text: '한 사람이 짐을 지고 서 있었다.' },
        { type: 'give_item', item: 'apple', count: 1 },
        { type: 'set_stage', stage: 'road' },
      ],
    } as StoryEventDef;
    const C: GameContent = { ...CONTENT, story: { stages: ['start', 'road'], events: { opening: ev }, speakers: {} } };
    let s = step(createWorld(1, C), [], C);
    expect(s.story.cutscene).toMatchObject({ eventId: 'opening', index: 0 });
    s = step(s, [{ type: 'cutscene_advance', playerId: 'p1', eventId: 'opening', index: 0 }], C);
    for (let i = 0; i < 5 && s.story.cutscene; i++) s = step(s, [], C);
    expect(s.story.cutscene).toBeNull();
    expect(s.story.stage).toBe('road');
    expect(s.inventories.p1!.items).toContainEqual({ id: 'apple', count: 1 });
  });
});

describe('저장 왕복', () => {
  it('걷고 먹은 뒤의 상태를 저장하고 그대로 불러온다', () => {
    let s = walk(createWorld(2, CONTENT), 1, 0, 15);
    s = step(s, [{ type: 'use_item', playerId: 'p1', itemId: 'bread' }], CONTENT);
    const r = parseSaveText(JSON.stringify(createEnvelope({ id: 'w', name: '순례 1' }, s, new Date())), CONTENT, 'p1');
    if (!r.ok) throw new Error(r.message);
    expect(r.envelope.state).toEqual({ ...s, paused: false });
  });
});
