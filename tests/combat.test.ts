import { describe, expect, it } from 'vitest';
import { battleOn } from './helpers';
import { CONTENT } from '../src/content';
import type { GameContent } from '../src/sim/content/types';
import { validateMonsterDef } from '../src/sim/content/monsters';
import { createWorld, step } from '../src/sim/core/step';
import type { Command, WorldState } from '../src/sim/core/types';
import { COMBO, COUNTER, DASH, DOWN_TICKS, PLAYER_MAX_HP, RESPAWN_PLACE, ROLL } from '../src/sim/systems/combatData';
import { maxHpFor } from '../src/sim/systems/difficulty';
import type { CombatAction, CombatEvent, Monster, MonsterDef } from '../src/sim/systems/combatTypes';

/** 가운데가 비고 테두리만 막힌 연습장. 몬스터 정의는 실제 콘텐츠를 쓴다 */
function arena(spawns: { x: number; y: number; monster: string }[], extra: Record<string, MonsterDef> = {}): GameContent {
  extra = { dummy: DUMMY, ...extra };
  const size = 20;
  const blocked = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => x === 0 || y === 0 || x === size - 1 || y === size - 1));
  return {
    maps: { arena: { tiles: { width: size, height: size, blocked }, warps: [], spawns } },
    places: { ...CONTENT.places },
    npcs: {},
    monsters: { ...CONTENT.monsters, ...extra },
    items: CONTENT.items,
  };
}

const combat = (action: CombatAction): Command => ({ type: 'combat', playerId: 'p1', action });
const UNLOCK: Command = { type: 'dev_unlock_skills', playerId: 'p1' };

/** n틱 진행하며 이벤트를 모은다 */
function run(s: WorldState, content: GameContent, n: number, first: Command[] = [], every: Command[] = []) {
  const events: CombatEvent[] = [];
  for (let i = 0; i < n; i++) {
    s = step(s, [...(i === 0 ? first : []), ...every], content);
    events.push(...s.combat.events);
  }
  return { s, events };
}

function world(content: GameContent, x = 10.5, y = 10.5, dir: 'down' | 'right' = 'right'): WorldState {
  const s = createWorld(1, content, 'p1', { map: 'arena', x, y });
  return battleOn({ ...s, players: { p1: { ...s.players.p1!, dir } } });
}
const pc = (s: WorldState) => s.combat.players.p1!;
const mon = (s: WorldState, id = 'arena#0'): Monster => s.combat.monsters[id]!;
/** 맞기만 하는 허수아비(플레이어 판정만 볼 때) */
const DUMMY: MonsterDef = {
  id: 'dummy', name: '허수아비', maxHp: 1000, radius: 0.45, speed: 0, aggroRange: 0, leashRange: 99, movement: 'walk', hurtTicks: 2, weight: 1,
  phases: [{ hpBelow: 1, patterns: [{ id: 'never', minRange: 999, maxRange: 999, cooldown: 0, steps: [{ kind: 'recover', ticks: 1 }] }] }],
};

describe('몬스터 데이터', () => {
  it('콘텐츠의 몬스터(기본 8종 + 천로역정 지역 몬스터)는 검증을 통과하고, 모든 공격 앞에 예고가 있다', () => {
    expect(Object.keys(CONTENT.monsters!)).toEqual(expect.arrayContaining(['scarecrow', 'scarecrow_swing', 'shadow_bat', 'shadow_blob', 'shadow_wolf', 'slime_big', 'slime_blue', 'slime_green', 'mud_blob', 'despond', 'archer']));
    for (const def of Object.values(CONTENT.monsters!)) expect(validateMonsterDef(def), def.id).toEqual([]);
  });
  it('예고 없는 공격·잘못된 페이즈는 거부한다', () => {
    const blob = CONTENT.monsters!.shadow_blob!;
    const bad: MonsterDef = {
      ...blob,
      phases: [{ hpBelow: 1, patterns: [{ id: 'x', minRange: 0, maxRange: 1, cooldown: 0, steps: [{ kind: 'attack', ticks: 2, damage: 1, hitbox: { shape: 'circle', forward: 0, radius: 1 } }] }] }, { hpBelow: 2, patterns: [] }],
    };
    const errors = validateMonsterDef(bad).join('\n');
    expect(errors).toMatch(/예고가 없음/);
    expect(errors).toMatch(/내림차순/);
  });
  it('임시 맵에는 스폰이 없다(새 월드에 몬스터 없음)', () => {
    for (const [id, map] of Object.entries(CONTENT.maps)) expect(map.spawns ?? [], id).toEqual([]);
    expect(createWorld(1, CONTENT).combat.monsters).toEqual({});
  });
});

describe('검 3단 콤보', () => {
  const content = arena([{ x: 11, y: 10, monster: 'dummy' }]);
  it('연타하면 1·2·3타로 이어지고 마지막 타가 가장 세다', () => {
    let s = world(content);
    const dmg: number[] = [];
    const combos: number[] = [];
    for (let i = 0; i < 60; i++) {
      s = step(s, i % 3 === 0 ? [combat('attack')] : [], content);
      for (const e of s.combat.events) {
        if (e.type === 'hit' && e.target === 'monster') dmg.push(e.damage);
        if (e.type === 'swing') combos.push(e.combo);
      }
    }
    expect(combos.slice(0, 3)).toEqual([1, 2, 3]);
    expect(dmg.slice(0, 3)).toEqual([COMBO[0]!.damage, COMBO[1]!.damage, COMBO[2]!.damage]);
    expect(COMBO[2]!.damage).toBeGreaterThan(COMBO[0]!.damage * 2);
  });
  it('마지막 타는 후딜이 커서 구르기로 끊을 수 없다(1타는 끊을 수 있음)', () => {
    const total = (i: number) => COMBO[i]!.startup + COMBO[i]!.active + COMBO[i]!.recovery;
    expect(total(2)).toBeGreaterThan(total(0) * 2);
    // 1타 후딜 중 구르기 → 바로 구른다
    let s = run(world(content), content, COMBO[0]!.startup + COMBO[0]!.active + 1, [combat('attack')]).s;
    s = step(s, [combat('roll')], content);
    expect(pc(s).action.kind).toBe('roll');
    // 3타 후딜 중 구르기 → 무시
    s = world(content);
    s = run(s, content, 40, [], []).s;
    for (let i = 0; i < 25; i++) s = step(s, i % 3 === 0 ? [combat('attack')] : [], content);
    expect(pc(s).action).toMatchObject({ kind: 'attack', combo: 3 });
    s = step(s, [combat('roll')], content);
    expect(pc(s).action.kind).toBe('attack');
  });
  it('콤보 창이 지나면 다시 1타부터', () => {
    let s = run(world(content), content, 20, [combat('attack')]).s;
    const r = run(s, content, 10, [combat('attack')]);
    expect(r.events.find((e) => e.type === 'swing')).toMatchObject({ combo: 1 });
    s = r.s;
  });
  it('공격 중에는 걷지 않는다', () => {
    const s = world(content);
    const x = s.players.p1!.x;
    const r = run(s, content, 3, [combat('attack')], [{ type: 'move', playerId: 'p1', dx: -1, dy: 0 }]);
    expect(r.s.players.p1!.x).toBeGreaterThanOrEqual(x); // 앞(오른쪽)으로 살짝 내딛기만
  });
});

describe('구르기', () => {
  const content = arena([{ x: 12, y: 10, monster: 'shadow_blob' }]);
  it('이동 방향으로 구르고 쿨타임 중에는 다시 못 구른다', () => {
    const s = world(arena([]));
    const r = run(s, arena([]), ROLL.ticks, [combat('roll')], [{ type: 'move', playerId: 'p1', dx: 0, dy: 1 }]);
    expect(r.s.players.p1!.y - s.players.p1!.y).toBeCloseTo(ROLL.speed * ROLL.ticks, 5);
    const again = step(r.s, [combat('roll')], arena([]));
    expect(again.combat.events).toContainEqual({ type: 'denied', playerId: 'p1', reason: 'cooldown' });
    expect(pc(again).action.kind).not.toBe('roll');
  });
  it('무적 시간에 공격이 닿으면 피해 없이 완벽 회피', () => {
    let s = world(content);
    // 방울이 돌진(attack)을 시작할 때까지 기다린 뒤 구른다
    for (let i = 0; i < 100 && !(mon(s).mode === 'pattern' && mon(s).stepIndex === 1); i++) s = step(s, [], content);
    expect(mon(s).stepIndex).toBe(1);
    const r = run(s, content, 10, [combat('roll')], [{ type: 'move', playerId: 'p1', dx: 1, dy: 0 }]);
    expect(pc(r.s).hp).toBe(PLAYER_MAX_HP);
    expect(r.events).toContainEqual({ type: 'perfect_dodge', playerId: 'p1' });
  });
});

describe('몬스터 상태 머신', () => {
  it('방울: 대기 → 추적 → 예고 → 공격 → 빈틈, 예고가 공격보다 먼저', () => {
    const content = arena([{ x: 14, y: 10, monster: 'shadow_blob' }]);
    let s = world(content);
    const modes: string[] = [mon(s).mode];
    let telegraphTick = -1;
    let hitTick = -1;
    for (let i = 0; i < 120; i++) {
      s = step(s, [], content);
      const m = mon(s);
      const label = m.mode === 'pattern' ? ['telegraph', 'attack', 'recover'][m.stepIndex] ?? 'pattern' : m.mode;
      if (modes[modes.length - 1] !== label) modes.push(label);
      if (telegraphTick < 0 && s.combat.events.some((e) => e.type === 'telegraph')) telegraphTick = i;
      if (hitTick < 0 && s.combat.events.some((e) => e.type === 'hit' && e.target === 'player')) hitTick = i;
    }
    expect(modes.slice(0, 5)).toEqual(['idle', 'chase', 'telegraph', 'attack', 'recover']);
    expect(hitTick - telegraphTick).toBeGreaterThanOrEqual(CONTENT.monsters!.shadow_blob!.phases[0]!.patterns[0]!.steps[0]!.ticks);
    expect(pc(s).hp).toBeLessThan(PLAYER_MAX_HP);
  });
  it('멀리 있으면 가만히, 플레이어가 다른 맵이면 움직이지 않는다', () => {
    const content = arena([{ x: 3, y: 3, monster: 'shadow_blob' }]);
    const s = run(world(content, 17.5, 17.5), content, 30).s;
    expect(mon(s)).toMatchObject({ mode: 'idle', x: 3.5, y: 3.5 });
  });
  it('늑대: 멀면 돌진, 가까우면 3연속 물기(마지막이 가장 셈)', () => {
    const content = arena([{ x: 15, y: 10, monster: 'shadow_wolf' }]);
    const wolf = CONTENT.monsters!.shadow_wolf!.phases[0]!;
    const far = run(world(content, 10.5, 10.5), content, 4).s;
    expect(wolf.patterns[mon(far).pattern as number]!.id).toBe('charge');
    const near = run(world(arena([{ x: 11, y: 10, monster: 'shadow_wolf' }])), arena([{ x: 11, y: 10, monster: 'shadow_wolf' }]), 4).s;
    expect(wolf.patterns[mon(near).pattern as number]!.id).toBe('bite3');
    const bites = wolf.patterns.find((p) => p.id === 'bite3')!.steps.filter((x) => x.kind === 'attack').map((x) => x.damage!);
    expect(bites).toHaveLength(3);
    expect(bites[2]).toBeGreaterThan(bites[0]!);
  });
  it('박쥐는 날아서 맴돌다가 직선 급강하', () => {
    const content = arena([{ x: 13, y: 10, monster: 'shadow_bat' }]);
    let s = world(content);
    let dived = false;
    for (let i = 0; i < 200 && !dived; i++) {
      s = step(s, [], content);
      dived = mon(s).mode === 'pattern' && mon(s).stepIndex === 1;
    }
    expect(dived).toBe(true);
  });
  it('플레이어 공격으로 죽고, 맵에 다시 들어오면 부활한다', () => {
    const content = arena([{ x: 11, y: 10, monster: 'shadow_bat' }]);
    let s = world(content);
    for (let i = 0; i < 60 && mon(s).mode !== 'dead'; i++) s = step(s, i % 3 === 0 ? [combat('attack')] : [], content);
    expect(mon(s).mode).toBe('dead');
    // 다른 맵에 다녀온 것처럼 lastMap을 바꾼다
    s = { ...s, combat: { ...s.combat, players: { p1: { ...pc(s), lastMap: 'elsewhere' } } } };
    s = step(s, [], content);
    expect(mon(s)).toMatchObject({ hp: maxHpFor(CONTENT.monsters!.shadow_bat!, 'arena') });
    expect(mon(s).mode).not.toBe('dead');
  });
});

describe('기술: 돌진 베기·반격', () => {
  const content = arena([{ x: 13, y: 10, monster: 'shadow_blob' }]);
  const target = arena([{ x: 13, y: 10, monster: 'dummy' }]);
  it('해금 전에는 못 쓰고, 개발용 해금 명령으로 켠다', () => {
    let s = world(target);
    s = step(s, [combat('dash')], target);
    expect(s.combat.events).toContainEqual({ type: 'denied', playerId: 'p1', reason: 'locked' });
    s = step(s, [UNLOCK], target);
    expect(pc(s).unlocked).toEqual({ dash: true, counter: true });
    s = step(s, [combat('dash')], target);
    expect(pc(s).action.kind).toBe('dash');
    expect(pc(s).cooldowns.dash).toBeGreaterThan(DASH.cooldown - 3);
  });
  it('돌진 베기는 파고들며 베고, 헛치면 빈틈이 더 길다', () => {
    const s = step(world(target), [UNLOCK], target);
    const hitRun = run(s, target, 30, [combat('dash')]);
    expect(hitRun.events.some((e) => e.type === 'hit' && e.target === 'monster' && e.damage === DASH.damage)).toBe(true);
    const ticksBusy = (r: { s: WorldState }, st: WorldState) => {
      let t = 0;
      let x = st;
      x = step(x, [combat('dash')], target);
      while (pc(x).action.kind === 'dash') {
        x = step(x, [], target);
        t++;
      }
      void r;
      return t;
    };
    const empty = arena([{ x: 2, y: 2, monster: 'shadow_blob' }]);
    // world()가 이미 전투하기를 켠 상태
    const whiffWorld = step(world(empty), [UNLOCK], empty);
    let w = step(whiffWorld, [combat('dash')], empty);
    let whiffTicks = 0;
    while (pc(w).action.kind === 'dash') {
      w = step(w, [], empty);
      whiffTicks++;
    }
    expect(whiffTicks).toBeGreaterThan(ticksBusy(hitRun, s));
  });
  it('반격: 공격이 닿기 직전에 쓰면 피해 없이 막고 큰 피해 + 경직', () => {
    let s = step(world(content), [UNLOCK], content);
    for (let i = 0; i < 100 && !(mon(s).mode === 'pattern' && mon(s).stepIndex === 1); i++) s = step(s, [], content);
    const r = run(s, content, 8, [combat('counter')]);
    expect(pc(r.s).hp).toBe(PLAYER_MAX_HP);
    expect(r.events).toContainEqual({ type: 'counter', playerId: 'p1', monsterId: 'arena#0' });
    expect(r.events.some((e) => e.type === 'hit' && e.target === 'monster' && e.damage === COUNTER.damage)).toBe(true);
    expect(mon(r.s).mode === 'stagger' || mon(r.s).mode === 'dead').toBe(true);
  });
  it('반격 실패(아무것도 안 닿음)면 빈틈이 생긴다', () => {
    const s = step(world(target), [UNLOCK], target);
    const r = run(s, target, COUNTER.window + 2, [combat('counter')]);
    expect(r.events).toContainEqual({ type: 'whiff', playerId: 'p1', action: 'counter' });
    expect(pc(r.s).action.kind).toBe('counter'); // 아직 못 움직임
  });
});

describe('피해·회복·기절', () => {
  const content = arena([{ x: 12, y: 10, monster: 'shadow_wolf' }]);
  it('맞으면 체력이 줄고, 잠깐 무적이며 밀려난다', () => {
    let s = world(content);
    const x0 = s.players.p1!.x;
    for (let i = 0; i < 120 && pc(s).hp === PLAYER_MAX_HP; i++) s = step(s, [], content);
    expect(pc(s).hp).toBeLessThan(PLAYER_MAX_HP);
    expect(pc(s).invuln).toBeGreaterThan(0);
    expect(pc(s).action.kind).toBe('hurt');
    s = run(s, content, 3).s;
    expect(s.players.p1!.x).not.toBe(x0);
  });
  // 음식 먹기(H)·취소는 tests/food.test.ts(가방이 음식의 원본)
  it('체력 0 → 쓰러짐 → 되살아나는 자리(respawn)에서 깨어남(체력 회복·가방 음식 일부 잃음)', () => {
    let s = world(content);
    s = { ...s, combat: { ...s.combat, players: { p1: { ...pc(s), hp: 1 } } }, inventories: { p1: { ...s.inventories.p1!, items: [{ id: 'rice_ball', count: 10 }] } } };
    for (let i = 0; i < 200 && pc(s).action.kind !== 'down'; i++) s = step(s, [], content);
    expect(pc(s).action.kind).toBe('down');
    const r = run(s, content, DOWN_TICKS + 1);
    expect(r.events).toContainEqual({ type: 'wake', playerId: 'p1', lost: [{ id: 'rice_ball', count: 1 }] });
    const spot = CONTENT.places[RESPAWN_PLACE]!;
    expect(r.s.players.p1).toMatchObject({ map: spot.map, x: spot.x + 0.5, y: spot.y + 0.5 });
    expect(pc(r.s).hp).toBe(PLAYER_MAX_HP);
    expect(r.s.inventories.p1!.items).toEqual([{ id: 'rice_ball', count: 9 }]);
  });
});

describe('페이즈(보스용 데이터 구조)', () => {
  const boss: MonsterDef = {
    id: 'test_boss', name: '시험 보스', maxHp: 100, radius: 0.5, speed: 1, aggroRange: 8, leashRange: 20, movement: 'walk', hurtTicks: 4, weight: 1,
    phases: [
      { hpBelow: 1, patterns: [{ id: 'slow', minRange: 0, maxRange: 1, cooldown: 99, steps: [{ kind: 'telegraph', ticks: 20, area: { shape: 'circle', forward: 0, radius: 2 } }, { kind: 'attack', ticks: 2, damage: 5, hitbox: { shape: 'circle', forward: 0, radius: 2 } }, { kind: 'recover', ticks: 30 }] }] },
      {
        hpBelow: 0.5, speedMul: 1.5,
        enter: { id: 'roar', minRange: 0, maxRange: 99, cooldown: 0, steps: [{ kind: 'recover', ticks: 15 }] },
        patterns: [{ id: 'fast', minRange: 0, maxRange: 3, cooldown: 10, steps: [{ kind: 'telegraph', ticks: 8, area: { shape: 'cone', radius: 3, angle: 60 } }, { kind: 'attack', ticks: 2, damage: 9, hitbox: { shape: 'cone', radius: 3, angle: 60 } }, { kind: 'recover', ticks: 10 }] }],
      },
    ],
  };
  it('체력 50% 이하가 되면 2페이즈로 넘어가 진입 패턴부터', () => {
    expect(validateMonsterDef(boss)).toEqual([]);
    const content = arena([{ x: 11, y: 10, monster: 'test_boss' }], { test_boss: boss });
    let s = world(content);
    s = { ...s, combat: { ...s.combat, monsters: { 'arena#0': { ...mon(s), hp: 44, mode: 'chase', t: 0, target: 'p1' } } } };
    const r = run(s, content, 10, [combat('attack')]);
    expect(r.events).toContainEqual({ type: 'phase', monsterId: 'arena#0', phase: 1 });
    expect(mon(r.s)).toMatchObject({ phase: 1, mode: 'pattern', pattern: 'enter' });
  });
});

describe('결정성', () => {
  it('같은 시드·같은 입력이면 전투 결과가 같다', () => {
    const field = arena([{ x: 14, y: 6, monster: 'slime_green' }, { x: 6, y: 14, monster: 'shadow_wolf' }, { x: 14, y: 14, monster: 'shadow_bat' }]);
    const play = () => {
      let s = battleOn(createWorld(99, field, 'p1', { map: 'arena', x: 10.5, y: 10.5 }));
      s = step(s, [UNLOCK], field);
      const actions: CombatAction[] = ['attack', 'roll', 'attack', 'dash', 'counter', 'attack'];
      for (let i = 0; i < 600; i++) {
        const cmds: Command[] = [{ type: 'move', playerId: 'p1', dx: Math.sign(Math.sin(i / 20)), dy: i % 200 < 100 ? 1 : -1 }];
        if (i % 7 === 0) cmds.push(combat(actions[(i / 7) % actions.length]!));
        s = step(s, cmds, field);
      }
      return s;
    };
    const a = play();
    expect(JSON.stringify(a)).toBe(JSON.stringify(play()));
    // 전투가 실제로 일어났는지
    expect(Object.values(a.combat.monsters).some((m) => m.mode !== 'idle') || pc(a).hp < PLAYER_MAX_HP).toBe(true);
  });
});
