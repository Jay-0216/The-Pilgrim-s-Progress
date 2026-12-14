// 난이도 곡선(src/sim/systems/difficulty.ts)·주인공 강화·자동 조준·보스 2페이즈 음식 드롭·옛 저장 체력 올리기
import { battleOn } from './helpers';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import type { GameContent } from '../src/sim/content/types';
import { createWorld, step } from '../src/sim/core/step';
import type { Command, WorldState } from '../src/sim/core/types';
import { reconcileCombat } from '../src/sim/systems/combat';
import { PLAYER_MAX_HP } from '../src/sim/systems/combatData';
import type { MonsterDef } from '../src/sim/systems/combatTypes';
import { damageToPlayer, KIND_TUNING, maxHpFor, REGION_DIFFICULTY, stepTicks, tuningFor, type RegionId } from '../src/sim/systems/difficulty';

describe('난이도 표', () => {
  it('지역이 뒤로 갈수록 어려워진다(체력·피해↑, 예고·빈틈·쉬는 틈↓)', () => {
    const order: RegionId[] = ['home', 'ch1', 'ch2', 'ch3'];
    for (let i = 1; i < order.length; i++) {
      const a = REGION_DIFFICULTY[order[i - 1]!];
      const b = REGION_DIFFICULTY[order[i]!];
      expect(b.hp).toBeGreaterThanOrEqual(a.hp);
      expect(b.damage).toBeGreaterThanOrEqual(a.damage);
      expect(b.telegraph).toBeLessThanOrEqual(a.telegraph);
      expect(b.recover).toBeLessThanOrEqual(a.recover);
      expect(b.gap).toBeLessThanOrEqual(a.gap);
    }
    // 고향(프롤로그)은 기본값보다 쉽다
    const home = REGION_DIFFICULTY.home;
    expect(home.hp).toBeLessThan(1);
    expect(home.damage).toBeLessThan(1);
    expect(home.telegraph).toBeGreaterThan(1);
  });

  it('표에 없는 맵은 고향, 종류 배율은 지역 배율에 곱한다', () => {
    const t = tuningFor('dusk', 'village');
    const k = KIND_TUNING.dusk!;
    expect(t.telegraph).toBeCloseTo(REGION_DIFFICULTY.home.telegraph * (k.telegraph ?? 1));
    expect(t.gap).toBe(REGION_DIFFICULTY.home.gap + (k.gap ?? 0));
    expect(tuningFor('shadow_blob', 'nowhere')).toEqual(REGION_DIFFICULTY.home);
  });

  it('슬라임 3종도 난이도 표에 들어간다(고향 배율 적용, 체력이 줄어든다)', () => {
    for (const id of ['slime_green', 'slime_blue', 'slime_big']) {
      const def = CONTENT.monsters![id]!;
      expect(tuningFor(id, 'village')).toEqual(REGION_DIFFICULTY.home);
      expect(maxHpFor(def, 'village')).toBe(Math.max(1, Math.round(def.maxHp * REGION_DIFFICULTY.home.hp)));
    }
  });

  it('최대 체력·단계 길이·피해에 적용된다(허수아비 999는 그대로, 공격 단계 길이는 그대로)', () => {
    const blob = CONTENT.monsters!.shadow_blob!;
    expect(maxHpFor(blob, 'forest_edge')).toBe(Math.round(blob.maxHp * REGION_DIFFICULTY.home.hp));
    expect(maxHpFor(CONTENT.monsters!.scarecrow!, 'forest_edge')).toBe(999);
    const [tele, atk, rec] = blob.phases[0]!.patterns[0]!.steps;
    expect(stepTicks(tele!, 'shadow_blob', 'forest_edge')).toBeGreaterThan(tele!.ticks);
    expect(stepTicks(atk!, 'shadow_blob', 'forest_edge')).toBe(atk!.ticks);
    expect(stepTicks(rec!, 'shadow_blob', 'forest_edge')).toBeGreaterThan(rec!.ticks);
    expect(damageToPlayer(12, 'shadow_blob', 'forest_edge')).toBeLessThan(12);
    expect(damageToPlayer(1, 'shadow_blob', 'forest_edge')).toBe(1);
    expect(damageToPlayer(0, 'shadow_blob', 'forest_edge')).toBe(0);
  });
});

/** 빈 연습장 */
function arena(spawns: { x: number; y: number; monster: string }[], extra: Record<string, MonsterDef> = {}): GameContent {
  const size = 20;
  const blocked = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => x === 0 || y === 0 || x === size - 1 || y === size - 1));
  return {
    maps: { arena: { tiles: { width: size, height: size, blocked }, warps: [], spawns } },
    places: { retry: { map: 'arena', x: 10, y: 16 } },
    npcs: {},
    monsters: { ...CONTENT.monsters, ...extra },
    items: CONTENT.items,
  };
}
const DUMMY: MonsterDef = {
  id: 'dummy', name: '허수아비', maxHp: 1000, radius: 0.45, speed: 0, aggroRange: 0, leashRange: 99, movement: 'walk', hurtTicks: 2, weight: 1,
  phases: [{ hpBelow: 1, patterns: [{ id: 'never', minRange: 999, maxRange: 999, cooldown: 0, steps: [{ kind: 'recover', ticks: 1 }] }] }],
};
const attack = (aim?: { x: number; y: number }): Command => ({ type: 'combat', playerId: 'p1', action: 'attack', ...(aim ? { aim } : {}) });

function world(C: GameContent, dir: 'up' | 'down' | 'left' | 'right' = 'up'): WorldState {
  const s = createWorld(1, C, 'p1', { map: 'arena', x: 10.5, y: 10.5 });
  return battleOn({ ...s, players: { p1: { ...s.players.p1!, dir } } });
}

describe('자동 조준(키보드)', () => {
  it('바라보는 쪽에서 비스듬히 있는 가까운 적 쪽으로 방향을 돌린다', () => {
    // 위를 보는데 적은 오른쪽 위 대각선
    const C = arena([{ x: 11, y: 9, monster: 'dummy' }], { dummy: DUMMY });
    const s = step(world(C, 'up'), [attack()], C);
    const a = s.combat.players.p1!.action;
    expect(a.ax).toBeGreaterThan(0.5);
    expect(a.ay).toBeLessThan(-0.5);
    // 그대로 휘두르면 맞는다
    let t = s;
    let hit = false;
    for (let i = 0; i < 8; i++) {
      t = step(t, [], C);
      hit ||= t.combat.events.some((e) => e.type === 'hit' && e.target === 'monster');
    }
    expect(hit).toBe(true);
  });

  it('등 뒤의 적이나 너무 먼 적에게는 돌리지 않는다', () => {
    const behind = arena([{ x: 10, y: 12, monster: 'dummy' }], { dummy: DUMMY });
    expect(step(world(behind, 'up'), [attack()], behind).combat.players.p1!.action).toMatchObject({ ax: 0, ay: -1 });
    const far = arena([{ x: 10, y: 5, monster: 'dummy' }], { dummy: DUMMY });
    expect(step(world(far, 'up'), [attack()], far).combat.players.p1!.action).toMatchObject({ ax: 0, ay: -1 });
  });

  it('마우스 조준(aim)은 커서 방향 그대로(보정 없음), 미리 누른 다음 타도 그때 커서 방향', () => {
    const C = arena([{ x: 11, y: 9, monster: 'dummy' }], { dummy: DUMMY });
    let s = step(world(C, 'up'), [attack({ x: 6.5, y: 10.5 })], C);
    expect(s.combat.players.p1!.action).toMatchObject({ ax: -1, ay: 0 });
    // 1타 중에 아래를 눌러 둔다 → 2타는 아래로
    s = step(s, [attack({ x: 10.5, y: 15.5 })], C);
    for (let i = 0; i < 12 && s.combat.players.p1!.action.combo !== 2; i++) s = step(s, [], C);
    // 1타 내딛기로 조금 움직였으니 거의 아래
    expect(s.combat.players.p1!.action.combo).toBe(2);
    expect(s.combat.players.p1!.action.ay).toBeGreaterThan(0.99);
    expect(s.players.p1!.dir).toBe('down');
  });
});

describe('주인공 강화', () => {
  it('시작 체력 120', () => {
    expect(createWorld(1, CONTENT).combat.players.p1!.maxHp).toBe(PLAYER_MAX_HP);
    expect(PLAYER_MAX_HP).toBe(120);
  });
  it('저장을 맞춰도 최대 체력·체력은 그대로', () => {
    const s = createWorld(1, CONTENT);
    const fresh = reconcileCombat({ ...s, combat: { ...s.combat, players: { p1: { ...s.combat.players.p1!, maxHp: 105, hp: 50 } } } }, CONTENT);
    expect(fresh.combat.players.p1).toMatchObject({ maxHp: 105, hp: 50 });
    expect(fresh.notes).toEqual([]);
  });
});
