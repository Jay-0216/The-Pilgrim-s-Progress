// 음식 통합(가방이 유일한 원본): 빠른 음식 고르기·지정, 전투 먹기(H), 가방 먹기, 기절 손실
import { battleOn } from './helpers';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import type { GameContent } from '../src/sim/content/types';
import { createWorld, step } from '../src/sim/core/step';
import type { Command, Inventory, WorldState } from '../src/sim/core/types';
import { DOWN_TICKS, PLAYER_MAX_HP } from '../src/sim/systems/combatData';
import type { CombatEvent } from '../src/sim/systems/combatTypes';
import { bagEatBlock, EAT_TICKS, loseFoodOnFaint, nextFood } from '../src/sim/systems/food';
import { STARTING_ITEMS } from '../src/sim/systems/inventory';

const bag = (items: Inventory['items'], quickFood?: string): Inventory => ({ items, ...(quickFood ? { quickFood } : {}) });

function arena(spawns: { x: number; y: number; monster: string }[] = []): GameContent {
  const size = 20;
  const blocked = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => x === 0 || y === 0 || x === size - 1 || y === size - 1));
  return { maps: { arena: { tiles: { width: size, height: size, blocked }, warps: [], spawns } }, places: { ...CONTENT.places }, npcs: {}, monsters: CONTENT.monsters, items: CONTENT.items };
}
const EMPTY = arena();
function world(items: Inventory['items'], hp = 50, quickFood?: string, content = EMPTY): WorldState {
  const s = battleOn(createWorld(1, content, 'p1', { map: 'arena', x: 10.5, y: 10.5 }));
  return {
    ...s,
    inventories: { p1: bag(items, quickFood) },
    combat: { ...s.combat, players: { p1: { ...s.combat.players.p1!, hp } } },
  };
}
const eatH: Command = { type: 'combat', playerId: 'p1', action: 'eat' };
const pc = (s: WorldState) => s.combat.players.p1!;
const items = (s: WorldState) => s.inventories.p1!.items;
function run(s: WorldState, n: number, first: Command[] = [], content = EMPTY) {
  const events: CombatEvent[] = [];
  for (let i = 0; i < n; i++) {
    s = step(s, i === 0 ? first : [], content);
    events.push(...s.combat.events);
  }
  return { s, events };
}

describe('음식 아이템', () => {
  it('주먹밥은 items.json의 음식이고, 새 월드 가방에는 시작 음식(빵)이 있다(전투 음식 칸은 없다)', () => {
    expect(CONTENT.items.rice_ball).toMatchObject({ name: '주먹밥', category: 'food', heal: 35 });
    const w = createWorld(1, CONTENT);
    expect(w.inventories.p1!.items).toEqual([...STARTING_ITEMS]);
    expect(w.inventories.p1!.items.every((i) => CONTENT.items[i.id]?.category === 'food')).toBe(true);
    expect('food' in w.combat.players.p1!).toBe(false);
  });
});

describe('nextFood: H가 먹을 음식', () => {
  it('빠른 음식을 지정하지 않았으면 회복량이 가장 작은 음식(아끼는 쪽)', () => {
    expect(nextFood(bag([{ id: 'bread', count: 1 }, { id: 'rice_ball', count: 2 }, { id: 'apple', count: 1 }]), CONTENT)).toBe('apple');
    expect(nextFood(bag([{ id: 'rice_ball', count: 2 }, { id: 'bread', count: 1 }]), CONTENT)).toBe('bread');
  });
  it('지정한 빠른 음식이 가방에 있으면 그것', () => {
    expect(nextFood(bag([{ id: 'apple', count: 1 }, { id: 'bread', count: 1 }], 'bread'), CONTENT)).toBe('bread');
  });
  it('지정한 음식이 다 떨어졌으면 기본 규칙으로 돌아간다', () => {
    expect(nextFood(bag([{ id: 'bread', count: 1 }, { id: 'rice_ball', count: 1 }], 'apple'), CONTENT)).toBe('bread');
  });
  it('음식이 없으면 null(재료·도구는 먹지 않는다)', () => {
    expect(nextFood(bag([{ id: 'stone', count: 3 }, { id: 'branch', count: 1 }]), CONTENT)).toBeNull();
    expect(nextFood(undefined, CONTENT)).toBeNull();
  });
});

describe('빠른 음식 지정(set_quick_food)', () => {
  const set = (itemId: string | null): Command => ({ type: 'set_quick_food', playerId: 'p1', itemId });
  it('가방에 있는 음식만 지정되고, null이면 해제', () => {
    let s = world([{ id: 'apple', count: 1 }, { id: 'stone', count: 1 }, { id: 'bread', count: 1 }]);
    s = step(s, [set('bread')], EMPTY);
    expect(s.inventories.p1!.quickFood).toBe('bread');
    expect(step(s, [set('stone')], EMPTY).inventories.p1!.quickFood).toBe('bread');
    expect(step(s, [set('rice_ball')], EMPTY).inventories.p1!.quickFood).toBe('bread'); // 가방에 없음
    s = step(s, [set(null)], EMPTY);
    expect('quickFood' in s.inventories.p1!).toBe(false);
  });
  it('가방이 열려(정지) 있어도 처리된다', () => {
    let s = step(world([{ id: 'apple', count: 1 }]), [{ type: 'set_paused', paused: true }], EMPTY);
    s = step(s, [set('apple')], EMPTY);
    expect(s.inventories.p1!.quickFood).toBe('apple');
  });
});

describe('전투 중 먹기(H)', () => {
  it('짧은 먹는 동작이 끝나야 가방에서 1개 줄고 체력이 오른다', () => {
    const s0 = world([{ id: 'rice_ball', count: 2 }]);
    const mid = run(s0, EAT_TICKS - 2, [eatH]);
    expect(pc(mid.s).action.kind).toBe('eat');
    expect(items(mid.s)).toEqual([{ id: 'rice_ball', count: 2 }]);
    const r = run(s0, EAT_TICKS + 1, [eatH]);
    expect(pc(r.s).hp).toBe(85);
    expect(items(r.s)).toEqual([{ id: 'rice_ball', count: 1 }]);
    expect(r.events).toContainEqual({ type: 'eat', playerId: 'p1', heal: 35, itemId: 'rice_ball' });
  });
  it('지정 안 했으면 회복량이 작은 사과부터, 지정했으면 그 음식', () => {
    const plain = run(world([{ id: 'rice_ball', count: 1 }, { id: 'apple', count: 1 }]), EAT_TICKS + 1, [eatH]).s;
    expect(items(plain)).toEqual([{ id: 'rice_ball', count: 1 }]);
    expect(pc(plain).hp).toBe(65);
    const quick = run(world([{ id: 'rice_ball', count: 1 }, { id: 'apple', count: 1 }], 50, 'rice_ball'), EAT_TICKS + 1, [eatH]).s;
    expect(items(quick)).toEqual([{ id: 'apple', count: 1 }]);
  });
  it('회복은 최대 체력까지만', () => {
    const r = run(world([{ id: 'bread', count: 1 }], PLAYER_MAX_HP - 10), EAT_TICKS + 1, [eatH]);
    expect(pc(r.s).hp).toBe(PLAYER_MAX_HP);
    expect(r.events).toContainEqual({ type: 'eat', playerId: 'p1', heal: 10, itemId: 'bread' });
  });
  it('음식이 없으면 no_food, 체력이 가득이면 full_hp로 거부하고 동작을 시작하지 않는다', () => {
    const none = step(world([{ id: 'stone', count: 1 }]), [eatH], EMPTY);
    expect(none.combat.events).toContainEqual({ type: 'denied', playerId: 'p1', reason: 'no_food' });
    expect(pc(none).action.kind).toBe('idle');
    const full = step(world([{ id: 'apple', count: 1 }], PLAYER_MAX_HP), [eatH], EMPTY);
    expect(full.combat.events).toContainEqual({ type: 'denied', playerId: 'p1', reason: 'full_hp' });
    expect(items(full)).toEqual([{ id: 'apple', count: 1 }]);
  });
  it('먹다가 맞으면 취소되고 가방은 그대로', () => {
    const content = arena([{ x: 12, y: 10, monster: 'shadow_wolf' }]);
    let s = world([{ id: 'rice_ball', count: 3 }], 60, undefined, content);
    s = { ...s, players: { p1: { ...s.players.p1!, dir: 'right' } } };
    const m = () => s.combat.monsters['arena#0']!;
    for (let i = 0; i < 100 && !(m().mode === 'pattern' && m().stepIndex === 0); i++) s = step(s, [], content);
    const r = run(s, 40, [eatH], content);
    expect(r.events.some((e) => e.type === 'hit' && e.target === 'player')).toBe(true);
    expect(r.events.some((e) => e.type === 'eat')).toBe(false);
    expect(items(r.s)).toEqual([{ id: 'rice_ball', count: 3 }]);
  });
  it('먹는 도중 가방에서 음식이 사라지면 아무것도 먹지 않고 끝난다', () => {
    let s = step(world([{ id: 'apple', count: 1 }]), [eatH], EMPTY);
    s = { ...s, inventories: { p1: bag([]) } };
    const r = run(s, EAT_TICKS + 1);
    expect(pc(r.s).hp).toBe(50);
    expect(pc(r.s).action.kind).toBe('idle');
    expect(r.events.some((e) => e.type === 'eat')).toBe(false);
  });
});

describe('가방에서 먹기(Enter = use_item)', () => {
  const use = (itemId: string): Command => ({ type: 'use_item', playerId: 'p1', itemId });
  it('전투와 같은 회복 규칙: 고른 음식 1개, 최대 체력까지', () => {
    const s = step(world([{ id: 'bread', count: 2 }], PLAYER_MAX_HP - 10), [use('bread')], EMPTY);
    expect(pc(s).hp).toBe(PLAYER_MAX_HP);
    expect(items(s)).toEqual([{ id: 'bread', count: 1 }]);
  });
  it('체력이 가득이면 먹지 않는다(이유: full_hp)', () => {
    const w = world([{ id: 'apple', count: 1 }], PLAYER_MAX_HP);
    expect(bagEatBlock(w, 'p1')).toBe('full_hp');
    expect(items(step(w, [use('apple')], EMPTY))).toEqual([{ id: 'apple', count: 1 }]);
  });
  it('몬스터가 노리고 있거나 동작 중이면 가방으로는 못 먹는다(이유: in_combat, H로 먹어야 함)', () => {
    const content = arena([{ x: 12, y: 10, monster: 'shadow_wolf' }]);
    let s = world([{ id: 'apple', count: 1 }], 50, undefined, content);
    for (let i = 0; i < 100 && s.combat.monsters['arena#0']!.mode !== 'chase' && s.combat.monsters['arena#0']!.mode !== 'pattern'; i++) s = step(s, [], content);
    expect(bagEatBlock(s, 'p1')).toBe('in_combat');
    expect(items(step(s, [use('apple')], content))).toEqual([{ id: 'apple', count: 1 }]);
    const eating = step(world([{ id: 'apple', count: 2 }]), [eatH], EMPTY);
    expect(bagEatBlock(eating, 'p1')).toBe('in_combat');
  });
  it('평소(체력이 덜 참)에는 막지 않는다', () => {
    expect(bagEatBlock(world([{ id: 'apple', count: 1 }], 50), 'p1')).toBeNull();
  });
});

describe('기절하면 가방의 음식을 일부 잃는다', () => {
  it('음식 칸마다 10%(내림), 음식이 아닌 것은 그대로, 다 잃은 칸은 빈다', () => {
    const r = loseFoodOnFaint(bag([{ id: 'apple', count: 25 }, { id: 'rice_ball', count: 3 }, { id: 'stone', count: 30 }, { id: 'bread', count: 1 }]), 0.1, CONTENT);
    expect(r.lost).toEqual([{ id: 'apple', count: 2 }]);
    expect(r.inv.items).toEqual([{ id: 'apple', count: 23 }, { id: 'rice_ball', count: 3 }, { id: 'stone', count: 30 }, { id: 'bread', count: 1 }]);
    const all = loseFoodOnFaint(bag([{ id: 'apple', count: 1 }]), 1, CONTENT);
    expect(all.inv.items).toEqual([]);
  });
  it('쓰러졌다 깨어나면 wake 이벤트에 잃은 음식이 담기고 가방이 줄어 있다', () => {
    const content = arena([{ x: 12, y: 10, monster: 'shadow_wolf' }]);
    let s = world([{ id: 'rice_ball', count: 10 }, { id: 'apple', count: 5 }], 1, undefined, content);
    for (let i = 0; i < 200 && pc(s).action.kind !== 'down'; i++) s = step(s, [], content);
    expect(pc(s).action.kind).toBe('down');
    const r = run(s, DOWN_TICKS + 1, [], content);
    expect(r.events).toContainEqual({ type: 'wake', playerId: 'p1', lost: [{ id: 'rice_ball', count: 1 }] });
    expect(items(r.s)).toEqual([{ id: 'rice_ball', count: 9 }, { id: 'apple', count: 5 }]);
  });
});
