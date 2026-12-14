import { describe, expect, it } from 'vitest';
import { CONTENT, GAME_CONTENT } from '../src/content';
import type { GameContent } from '../src/sim/content/types';
import { parseSaveText, createEnvelope } from '../src/save/format';
import { createWorld, step } from '../src/sim/core/step';
import type { Command, WorldState } from '../src/sim/core/types';
import { AUTO_BATTLE } from '../src/sim/systems/combatData';
import type { CombatAction, MonsterDef } from '../src/sim/systems/combatTypes';
import type { StoryEventDef } from '../src/sim/story/types';

// 전투하기(전투 모드): 켜야 공격이 나간다. 저절로 켜지는 건 필수 싸움(forced)뿐이고 끝나면 꺼진다. 직접 켠 건 유지.
// 이 파일의 DUMMY는 필수 싸움 몬스터(NC2). 야생(필수 아님) 규칙은 tests/combatRules.test.ts
const DUMMY: MonsterDef = {
  id: 'dummy', name: '허수아비', forced: true, maxHp: 1000, radius: 0.45, speed: 0, aggroRange: 0, leashRange: 99, movement: 'walk', hurtTicks: 2, weight: 1,
  phases: [{ hpBelow: 1, patterns: [{ id: 'never', minRange: 999, maxRange: 999, cooldown: 0, steps: [{ kind: 'recover', ticks: 1 }] }] }],
};
function arena(spawns: { x: number; y: number }[]): GameContent {
  const size = 30;
  const blocked = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => x === 0 || y === 0 || x === size - 1 || y === size - 1));
  return {
    maps: { arena: { tiles: { width: size, height: size, blocked }, warps: [], spawns: spawns.map((s) => ({ ...s, monster: 'dummy' })) } },
    places: { ...CONTENT.places },
    npcs: {},
    monsters: { ...CONTENT.monsters, dummy: DUMMY },
    items: CONTENT.items,
  };
}
const act = (action: CombatAction): Command => ({ type: 'combat', playerId: 'p1', action });
const world = (c: GameContent): WorldState => createWorld(1, c, 'p1', { map: 'arena', x: 10.5, y: 10.5 });
const pc = (s: WorldState) => s.combat.players.p1!;
function run(s: WorldState, c: GameContent, n: number, cmds: Command[] = []): WorldState {
  for (let i = 0; i < n; i++) s = step(s, i === 0 ? cmds : [], c);
  return s;
}

describe('전투하기(전투 모드)', () => {
  it('생활 모드(멀리 적 없음)에서는 공격·돌진·반격이 안 나가고 denied(life_mode)', () => {
    const c = arena([{ x: 25, y: 25 }]);
    for (const a of ['attack', 'dash', 'counter'] as const) {
      const s = step(step(world(c), [{ type: 'dev_unlock_skills', playerId: 'p1' }], c), [act(a)], c);
      expect(pc(s).action.kind, a).toBe('idle');
      expect(s.combat.events, a).toContainEqual({ type: 'denied', playerId: 'p1', reason: 'life_mode' });
    }
    // 구르기는 생활 모드에서도 된다
    expect(pc(step(world(c), [act('roll')], c)).action.kind).toBe('roll');
  });
  it('몬스터가 range 안에 들어오면 같은 틱에 저절로 켜지고 공격이 나간다', () => {
    const c = arena([{ x: 13, y: 10 }]);
    const s = step(world(c), [act('attack')], c);
    expect(pc(s).battle).toBe(true);
    expect(pc(s).pinned).toBe(false);
    expect(s.combat.events).toContainEqual({ type: 'stance', playerId: 'p1', on: true, auto: true });
    expect(pc(s).action.kind).toBe('attack');
  });
  it('range 밖이면 안 켜진다', () => {
    const c = arena([{ x: 10 + AUTO_BATTLE.range + 3, y: 10 }]);
    expect(pc(run(world(c), c, 5)).battle).toBe(false);
  });
  it('적이 없어지면 calmTicks 뒤 저절로 꺼진다(그 전엔 유지)', () => {
    const c = arena([{ x: 13, y: 10 }]);
    let s = run(world(c), c, 2);
    expect(pc(s).battle).toBe(true);
    s = { ...s, combat: { ...s.combat, monsters: {} } };
    s = run(s, c, AUTO_BATTLE.calmTicks - 2);
    expect(pc(s).battle).toBe(true);
    s = run(s, c, 4);
    expect(pc(s).battle).toBe(false);
  });
  it('직접 켠(고정) 전투 모드는 잠잠해도 안 꺼진다. 한 번 더 누르면 꺼진다', () => {
    const c = arena([]);
    let s = run(world(c), c, 1, [act('stance')]);
    expect(pc(s)).toMatchObject({ battle: true, pinned: true });
    s = run(s, c, AUTO_BATTLE.calmTicks * 2);
    expect(pc(s).battle).toBe(true);
    s = run(s, c, 1, [act('stance')]);
    expect(pc(s)).toMatchObject({ battle: false, pinned: false, quiet: 0 });
  });
  /** 적이 곁에 있어 자동으로 켜진 뒤 I로 끈 상태 */
  function turnedOff(c: GameContent): WorldState {
    const s = run(world(c), c, 2);
    expect(pc(s)).toMatchObject({ battle: true, pinned: false });
    return step(s, [act('stance')], c);
  }
  it('자동으로 켜진 걸 한 번 누르면 꺼지고, 적이 곁에 있어도 다시 안 켜진다', () => {
    const c = arena([{ x: 13, y: 10 }]);
    let s = turnedOff(c);
    expect(s.combat.events).toContainEqual({ type: 'stance', playerId: 'p1', on: false, auto: false, quiet: true });
    s = run(s, c, AUTO_BATTLE.quietTicks - 5);
    expect(pc(s).battle).toBe(false);
  });
  it('quietTicks가 지나면 다시 자동으로 켜진다', () => {
    const c = arena([{ x: 13, y: 10 }]);
    const s = run(turnedOff(c), c, AUTO_BATTLE.quietTicks + 1);
    expect(pc(s)).toMatchObject({ battle: true, pinned: false, quiet: 0 });
  });
  it('그때 곁에 있던 몬스터가 쓰러지면 일찍 풀려 새 위협에는 켜진다', () => {
    const c = arena([{ x: 13, y: 10 }, { x: 25, y: 25 }]);
    let s = turnedOff(c);
    const [near, far] = Object.values(s.combat.monsters);
    s = { ...s, combat: { ...s.combat, monsters: { [near!.id]: { ...near!, mode: 'dead', hp: 0 }, [far!.id]: far! } } };
    s = run(s, c, 1);
    expect(pc(s)).toMatchObject({ battle: false, quiet: 0 });
    s = { ...s, combat: { ...s.combat, monsters: { ...s.combat.monsters, [far!.id]: { ...far!, x: 12, y: 10 } } } };
    expect(pc(run(s, c, 1)).battle).toBe(true);
  });
  it('꺼 둔 중에도 실제로 맞으면 바로 켜진다', () => {
    const slime: MonsterDef = {
      ...DUMMY,
      phases: [{ hpBelow: 1, patterns: [{ id: 'poke', minRange: 0, maxRange: 5, cooldown: 0, steps: [{ kind: 'telegraph', ticks: 10, area: { shape: 'circle', forward: 0, radius: 4 } }, { kind: 'attack', ticks: 2, damage: 5, hitbox: { shape: 'circle', forward: 0, radius: 4 } }, { kind: 'recover', ticks: 20 }] }] }],
      aggroRange: 8,
    };
    const base = arena([{ x: 13, y: 10 }]);
    const c: GameContent = { ...base, monsters: { ...base.monsters, dummy: slime } };
    let s = step(step(world(c), [], c), [act('stance')], c);
    expect(pc(s)).toMatchObject({ battle: false });
    for (let i = 0; i < 60 && pc(s).hp === pc(s).maxHp; i++) s = step(s, [], c);
    expect(pc(s).hp).toBeLessThan(pc(s).maxHp);
    expect(pc(s)).toMatchObject({ battle: true, quiet: 0 });
  });
  it('꺼 둔 중에 다시 누르면 직접 켠다(멈춤 해제)', () => {
    const c = arena([{ x: 13, y: 10 }]);
    const s = step(turnedOff(c), [act('stance')], c);
    expect(pc(s)).toMatchObject({ battle: true, pinned: true, quiet: 0 });
  });
  it('컷신 중에는 자동 전환·입력을 무시한다', () => {
    // 걸리자마자 대사에서 멈추는 컷신 하나만 있는 스토리
    const ev = { id: 'stuck', trigger: { on: 'auto', stage: 'a' }, actions: [{ type: 'narrate', text: '잠깐.' }] } as StoryEventDef;
    const C: GameContent = { ...GAME_CONTENT, story: { stages: ['a'], events: { stuck: ev }, speakers: {} } };
    const w0 = createWorld(7, C);
    let s = step({ ...w0, story: { ...w0.story, stage: 'a' } }, [], C); // 컷신 중
    expect(s.story.cutscene).not.toBeNull();
    const p = s.players.p1!;
    const m = { id: 'near', kind: Object.keys(GAME_CONTENT.monsters ?? {})[0]!, map: p.map, x: p.x + 1, y: p.y, spawnX: p.x + 1, spawnY: p.y, hp: 50, mode: 'idle', t: 0, phase: 0, pattern: null, stepIndex: 0, target: null } as never;
    s = { ...s, combat: { ...s.combat, monsters: { near: m } } };
    s = step(s, [act('stance'), act('attack')], C);
    expect(s.story.cutscene).not.toBeNull();
    expect(pc(s)).toMatchObject({ battle: false, pinned: false });
  });
  it('저장 왕복에서 전투 모드가 유지된다', () => {
    const c = CONTENT;
    let s = createWorld(1, c);
    s = step(s, [act('stance')], c);
    const text = JSON.stringify(createEnvelope({ id: 'w', name: 'w' }, s, new Date()));
    const r = parseSaveText(text, c, 'p1');
    if (!r.ok) throw new Error(r.message);
    expect(r.envelope.state.combat.players.p1).toMatchObject({ battle: true, pinned: true });
    // 직접 꺼 둔(자동 켜짐 멈춤) 상태도 왕복
    const off = { ...s, combat: { ...s.combat, players: { p1: { ...pc(s), battle: false, pinned: false, quiet: 120, quietFoes: ['placeholder#0'] } } } };
    const r1 = parseSaveText(JSON.stringify(createEnvelope({ id: 'w', name: 'w' }, off, new Date())), c, 'p1');
    if (!r1.ok) throw new Error(r1.message);
    expect(r1.envelope.state.combat.players.p1).toMatchObject({ quiet: 120, quietFoes: ['placeholder#0'] });
  });
});
