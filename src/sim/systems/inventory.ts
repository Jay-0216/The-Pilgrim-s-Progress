import type { GameContent, ItemCategory, ItemDef } from '../content/types';
import type { Command, Inventory, ItemStack, WorldState } from '../core/types';
import { applyFoodCommand, healFromBag } from './food';
import { validateRelic } from './relics';

/** 가방 칸 수(6열 x 4행) */
export const BAG_CAPACITY = 24;
/** 한 칸에 쌓을 수 있는 최대 개수 */
export const MAX_STACK = 99;
/** 정렬 순서이자 유효한 분류 목록 */
export const CATEGORY_ORDER: readonly ItemCategory[] = ['food', 'material', 'tool', 'key'];
/** 새 월드의 시작 아이템. 콘텐츠에 없는 아이템은 빠진다. 짐(burden)은 첫 컷신이 지운다(시스템 테스트엔 짐이 없게) */
export const STARTING_ITEMS: readonly ItemStack[] = [{ id: 'bread', count: 3 }];

/**
 * 음식의 회복 효과를 적용하는 자리. 회복한 상태를 돌려주고, 먹을 수 없으면(예: 체력이 가득) null.
 * 실제 회복(전투 체력)과 막는 규칙은 food.ts의 healFromBag.
 */
export type FoodEater = (state: WorldState, playerId: string, heal: number) => WorldState | null;

export function createInventory(content: GameContent): Inventory {
  return { items: STARTING_ITEMS.filter((i) => content.items[i.id]).map((i) => ({ ...i })) };
}

export function itemCount(inv: Inventory, itemId: string): number {
  return inv.items.find((i) => i.id === itemId)?.count ?? 0;
}

const validCount = (n: number) => Number.isInteger(n) && n > 0;

/** 이 아이템을 몇 개 더 받을 수 있는지 */
export function roomFor(inv: Inventory, itemId: string, content: GameContent): number {
  if (!content.items[itemId]) return 0;
  const slot = inv.items.find((i) => i.id === itemId);
  if (slot) return MAX_STACK - slot.count;
  return inv.items.length < BAG_CAPACITY ? MAX_STACK : 0;
}

/** 받을 수 있는 만큼만 넣는다. 같은 종류는 그 칸에, 새 종류는 맨 뒤 칸에. 못 받으면 같은 객체 */
export function gainItems(inv: Inventory, itemId: string, count: number, content: GameContent): Inventory {
  if (!validCount(count)) return inv;
  const n = Math.min(count, roomFor(inv, itemId, content));
  if (n === 0) return inv;
  const has = inv.items.some((i) => i.id === itemId);
  const items = has ? inv.items.map((i) => (i.id === itemId ? { ...i, count: i.count + n } : i)) : [...inv.items, { id: itemId, count: n }];
  return { ...inv, items };
}

/** 개수를 줄인다(0이 되면 칸을 비우고 뒤 칸이 당겨진다). 중요 아이템은 버릴 수 없다 */
export function dropItems(inv: Inventory, itemId: string, count: number, content: GameContent): Inventory {
  if (!validCount(count) || content.items[itemId]?.category === 'key') return inv;
  return removeItems(inv, itemId, count);
}

function removeItems(inv: Inventory, itemId: string, count: number): Inventory {
  const have = itemCount(inv, itemId);
  if (have === 0) return inv;
  const left = have - Math.min(count, have);
  const items = left === 0 ? inv.items.filter((i) => i.id !== itemId) : inv.items.map((i) => (i.id === itemId ? { ...i, count: left } : i));
  return { ...inv, items };
}

/** 분류(음식→재료→도구→중요) → items.json 정의 순서 → id. 이미 정렬돼 있으면 같은 객체 */
export function sortItems(inv: Inventory, content: GameContent): Inventory {
  const order = Object.keys(content.items);
  const key = (s: ItemStack): [number, number] => {
    const def = content.items[s.id];
    return [def ? CATEGORY_ORDER.indexOf(def.category) : CATEGORY_ORDER.length, def ? order.indexOf(s.id) : order.length];
  };
  const items = [...inv.items].sort((a, b) => {
    const [ca, oa] = key(a);
    const [cb, ob] = key(b);
    return ca - cb || oa - ob || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
  return items.every((s, i) => s === inv.items[i]) ? inv : { ...inv, items };
}

/** 아이템 사용. 지금은 음식 먹기만: 회복 훅이 받아들이면 1개 줄인다 */
export function useItem(state: WorldState, playerId: string, itemId: string, content: GameContent, eat: FoodEater = healFromBag): WorldState {
  const inv = state.inventories[playerId];
  const def = content.items[itemId];
  if (!inv || def?.category !== 'food' || itemCount(inv, itemId) === 0) return state;
  const fed = eat(state, playerId, def.heal ?? 0);
  if (!fed) return state;
  return { ...fed, inventories: { ...fed.inventories, [playerId]: removeItems(fed.inventories[playerId] ?? inv, itemId, 1) } };
}

function withInventory(state: WorldState, playerId: string, fn: (inv: Inventory) => Inventory): WorldState {
  const inv = state.inventories[playerId];
  if (!inv) return state;
  const next = fn(inv);
  return next === inv ? state : { ...state, inventories: { ...state.inventories, [playerId]: next } };
}

/** 가방 명령 하나를 적용. 다른 명령은 그대로 통과 */
export function applyInventoryCommand(state: WorldState, c: Command, content: GameContent): WorldState {
  switch (c.type) {
    case 'gain_item':
      return withInventory(state, c.playerId, (inv) => gainItems(inv, c.itemId, c.count, content));
    case 'drop_item':
      return withInventory(state, c.playerId, (inv) => dropItems(inv, c.itemId, c.count, content));
    case 'set_quick_food':
      return applyFoodCommand(state, c, content);
    case 'sort_items':
      return withInventory(state, c.playerId, (inv) => sortItems(inv, content));
    case 'use_item':
      return useItem(state, c.playerId, c.itemId, content);
    default:
      return state;
  }
}

/** items.json 검사. 오류 목록(빈 배열이면 통과) */
export function validateItems(defs: readonly ItemDef[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const d of defs) {
    const err = (m: string) => errors.push(`${d.id}: ${m}`);
    if (!/^[a-z][a-z0-9_]*$/.test(d.id)) err('id는 영문 소문자·숫자·_');
    if (seen.has(d.id)) err('중복 id');
    seen.add(d.id);
    if (!d.name?.trim()) err('이름이 비어 있음');
    if (!d.description?.trim()) err('설명이 비어 있음');
    if (!CATEGORY_ORDER.includes(d.category)) err(`분류 ${String(d.category)}는 ${CATEGORY_ORDER.join('·')} 중 하나`);
    if (d.category === 'food' && !(Number.isInteger(d.heal) && d.heal! > 0)) err('음식은 회복량(heal, 양의 정수)이 필요');
    if (d.category !== 'food' && d.heal !== undefined) err('회복량은 음식만 가진다');
    if (d.relic) for (const m of validateRelic(d.relic)) err(m);
    if (d.usable && d.category !== 'key') err('쓰기(usable)는 중요 물건만');
  }
  return errors;
}
