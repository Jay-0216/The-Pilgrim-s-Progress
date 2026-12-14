import { describe, expect, it } from 'vitest';
import { createEnvelope, parseSaveData, parseSaveText } from '../src/save/format';
import { validateWorldState } from '../src/save/validate';
import { createWorld, step } from '../src/sim/core/step';
import { battleOn, withSpawns } from './helpers';

/** 시작 자리 근처에 슬라임 셋 */
const FIELD = withSpawns([{ x: 23, y: 15, monster: 'slime_green' }, { x: 17, y: 12, monster: 'slime_blue' }, { x: 24, y: 19, monster: 'shadow_blob' }]);

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const WORLD = { id: 'w', name: '월드 1' };

describe('저장(전투)', () => {
  it('싸우는 도중 저장 → 불러오기 왕복이 같은 상태', () => {
    let s = battleOn(createWorld(5, FIELD, 'p1', { map: 'placeholder', x: 21.5, y: 15.5 }));
    for (let i = 0; i < 80; i++) s = step(s, i % 4 === 0 ? [{ type: 'combat', playerId: 'p1', action: 'attack' }] : [], FIELD);
    expect(Object.values(s.combat.monsters).some((m) => m.mode !== 'idle')).toBe(true);
    const r = parseSaveText(JSON.stringify(createEnvelope(WORLD, s, new Date())), FIELD, 'p1');
    if (!r.ok) throw new Error(r.message);
    expect(r.envelope.state).toEqual({ ...s, combat: { ...s.combat, events: [] } });
  });
  it('검증기는 잘못된 전투 값을 잡는다', () => {
    const s = clone(createWorld(1, FIELD)) as any;
    s.combat.players.p1.action.kind = 'fly';
    s.combat.players.p1.hp = -5;
    s.combat.monsters['placeholder#0'].mode = 'dance';
    const e = validateWorldState(s).join('\n');
    expect(e).toMatch(/combat\.players\.p1\.action\.kind/);
    expect(e).toMatch(/combat\.players\.p1\.hp/);
    expect(e).toMatch(/combat\.monsters\.placeholder#0\.mode/);
  });
  it('콘텐츠에 없는 스폰의 몬스터는 버리고, 없던 플레이어 전투 상태는 만든다', () => {
    const s = clone(createWorld(1, FIELD)) as any;
    s.combat.monsters['nowhere#3'] = { ...s.combat.monsters['placeholder#0'], id: 'nowhere#3', map: 'nowhere' };
    delete s.combat.players.p1;
    const r = parseSaveData({ ...createEnvelope(WORLD, createWorld(1, FIELD), new Date()), state: s }, FIELD, 'p1');
    if (!r.ok) throw new Error(r.message);
    expect(r.envelope.state.combat.monsters['nowhere#3']).toBeUndefined();
    expect(r.envelope.state.combat.players.p1).toBeDefined();
  });
});
