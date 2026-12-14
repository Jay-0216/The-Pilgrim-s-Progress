import { describe, expect, it } from 'vitest';
import { withGuide } from './helpers';
import { createWorld, step } from '../src/sim/core/step';
import type { Command } from '../src/sim/core/types';
import { runFixedSteps } from '../src/game/loop';
import { dialogueView, nearestTalkable } from '../src/game/ui/view';

const once: Command = { type: 'set_paused', paused: true };
const held: Command = { type: 'move', playerId: 'p1', dx: 1, dy: 0 };

describe('runFixedSteps', () => {
  it('틱 없는 프레임의 일회성 명령은 다음 틱에 한 번만 적용', () => {
    const seen: Command[][] = [];
    let r = { acc: 0, queued: [once] as Command[] };
    for (let i = 0; i < 7; i++) r = runFixedSteps(r.acc, 16, r.queued, [held], (c) => seen.push(c));
    expect(seen).toEqual([[once, held], [held]]);
    expect(r.queued).toEqual([]);
  });
  it('한 프레임에 여러 틱이어도 queued는 첫 틱만, delta는 250ms 제한', () => {
    const seen: Command[][] = [];
    runFixedSteps(0, 10_000, [once], [held], (c) => seen.push(c));
    expect(seen).toHaveLength(5);
    expect(seen.filter((c) => c.includes(once))).toHaveLength(1);
  });
});

// 길잡이(tests/helpers GUIDE)는 respawn 장소(20,16) 칸 중앙에 선다. 그 왼쪽 한 칸에서 시작
const C = withGuide();
const home = C.places.respawn!;
const near = () => createWorld(1, C, 'p1', { map: home.map, x: home.x - 0.5, y: home.y + 0.5 });

describe('nearestTalkable', () => {
  it('1.5타일 안의 가장 가까운 NPC, 없으면 null', () => {
    expect(nearestTalkable(near(), 'p1')).toBe('guide');
    expect(nearestTalkable(createWorld(1, C, 'p1', { map: home.map, x: home.x - 2.5, y: home.y + 0.5 }), 'p1')).toBeNull();
    // 좌표가 같아도 다른 맵이면 대화 상대가 아니다
    const elsewhere = createWorld(1, C, 'p1', { map: home.map, x: home.x - 0.5, y: home.y + 0.5 });
    expect(nearestTalkable({ ...elsewhere, players: { p1: { ...elsewhere.players.p1!, map: 'other' } } }, 'p1')).toBeNull();
  });
});

describe('dialogueView', () => {
  it('대화가 없으면 null', () => expect(dialogueView(near(), C, 'p1')).toBeNull());
  it('선택지는 마지막 줄에서만, 호감도는 담지 않는다', () => {
    let s = step(near(), [{ type: 'talk', playerId: 'p1', npcId: 'guide' }], C);
    const first = dialogueView(s, C, 'p1')!;
    expect(first).toMatchObject({ name: '길잡이', nodeId: 'hello', lineIndex: 0, choices: [] });
    s = step(s, [{ type: 'advance', playerId: 'p1', nodeId: 'hello', lineIndex: 0 }], C);
    const last = dialogueView(s, C, 'p1')!;
    expect(last.choices.map((c) => c.id)).toEqual(['gate', 'bye']);
    expect(JSON.stringify(last)).not.toContain('affinity');
  });
});
