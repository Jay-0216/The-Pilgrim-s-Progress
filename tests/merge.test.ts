import { describe, expect, it } from 'vitest';
import { CONTENT, PLAYER_SPAWN } from '../src/content';
import { createWorld } from '../src/sim/core/step';
import { createEnvelope, parseSaveData } from '../src/save/format';
import { withGuide } from './helpers';

const C = withGuide();

const spawn = CONTENT.places[PLAYER_SPAWN]!;
const blocked = (map: string, x: number, y: number) => C.maps[map]!.tiles.blocked[Math.floor(y)]?.[Math.floor(x)] ?? true;

describe('맵과 저장의 결합', () => {
  it('새 월드는 맵의 플레이어 시작점에서 시작한다', () => {
    expect(createWorld(1, CONTENT).players.p1).toMatchObject({ map: spawn.map, x: spawn.x + 0.5, y: spawn.y + 0.5 });
  });
  it('저장한 NPC가 벽 안이거나 없는 장소면 지금 자리로 다시 배치한다', () => {
    const w = createWorld(1, C);
    const wall = { x: 0.5, y: 0.5 };
    expect(blocked(w.npcs.guide!.map, wall.x, wall.y)).toBe(true);
    const old = { ...w, npcs: { ...w.npcs, guide: { ...w.npcs.guide!, ...wall, place: 'shop_old', path: [{ x: 1.5, y: 0.5 }] } } };
    const r = parseSaveData(createEnvelope({ id: 'w', name: 'w' }, old, new Date(0)), C, 'p1');
    if (!r.ok) throw new Error(r.message);
    expect(r.envelope.state.npcs.guide).toEqual(w.npcs.guide);
  });
});
