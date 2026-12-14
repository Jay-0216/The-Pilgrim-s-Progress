// 음식 규칙. 가방(inventories[p].items)이 음식의 유일한 원본이고, 회복량은 items.json의 heal이다.
// 전투 먹기(H, combatPlayer.ts) · 가방 먹기(use_item, inventory.ts의 회복 훅) · 빠른 음식 지정 · 기절 손실이
// 모두 이 파일의 규칙을 쓴다(DECISIONS T41).
// 가방 핵심 규칙(inventory.ts)과 맞물리지 않도록 inventory.ts를 런타임 import하지 않는다(타입만).
import type { GameContent } from '../content/types';
import type { Command, Inventory, ItemStack, WorldState } from '../core/types';
import type { FoodEater } from './inventory';

/** 먹는 동작(빈틈, 틱). 끝까지 먹어야 회복·소모, 맞으면 취소 */
export const EAT_TICKS = 16;

/** 음식이면 회복량, 아니면 0 */
export function foodHeal(content: GameContent, itemId: string): number {
  const def = content.items[itemId];
  return def?.category === 'food' ? (def.heal ?? 0) : 0;
}

const has = (inv: Inventory, itemId: string) => inv.items.some((i) => i.id === itemId && i.count > 0);

/**
 * H(빠른 먹기)가 먹을 음식. 지정한 빠른 음식이 가방에 있으면 그것,
 * 아니면 회복량이 가장 작은 음식(아끼는 쪽, 같으면 가방 앞 칸). 없으면 null
 */
export function nextFood(inv: Inventory | undefined, content: GameContent): string | null {
  if (!inv) return null;
  if (inv.quickFood && foodHeal(content, inv.quickFood) > 0 && has(inv, inv.quickFood)) return inv.quickFood;
  let best: string | null = null;
  for (const s of inv.items) {
    const heal = foodHeal(content, s.id);
    if (heal > 0 && s.count > 0 && (best === null || heal < foodHeal(content, best))) best = s.id;
  }
  return best;
}

/** 1개 덜어낸 가방(0이 되면 칸이 빈다) */
export function takeOne(inv: Inventory, itemId: string): Inventory {
  const items = inv.items.flatMap((i) => (i.id !== itemId ? [i] : i.count > 1 ? [{ ...i, count: i.count - 1 }] : []));
  return { ...inv, items };
}

/**
 * 가방에서 먹을 수 없는 이유. full_hp: 체력이 가득 / in_combat: 몬스터가 노리고 있거나 동작 중(가방은 시간을 멈추므로
 * 싸우는 중에는 빈틈이 있는 H로만 먹는다) / no_body: 전투 상태가 없음
 */
export type BagEatBlock = 'full_hp' | 'in_combat' | 'no_body';
export function bagEatBlock(state: WorldState, playerId: string): BagEatBlock | null {
  const pc = state.combat.players[playerId];
  const p = state.players[playerId];
  if (!pc || !p) return 'no_body';
  if (pc.action.kind !== 'idle' || pc.knock.ticks > 0) return 'in_combat';
  const threatened = Object.values(state.combat.monsters).some(
    (m) => m.map === p.map && m.target === playerId && (m.mode === 'chase' || m.mode === 'pattern' || m.mode === 'hurt' || m.mode === 'stagger'),
  );
  if (threatened) return 'in_combat';
  if (pc.hp >= pc.maxHp) return 'full_hp';
  return null;
}

/** 가방 먹기의 회복 훅(inventory.ts useItem 기본값). 먹을 수 없으면 null → 아이템을 쓰지 않는다 */
export const healFromBag: FoodEater = (state, playerId, heal) => {
  if (bagEatBlock(state, playerId)) return null;
  const pc = state.combat.players[playerId]!;
  const hp = Math.min(pc.maxHp, pc.hp + heal);
  return { ...state, combat: { ...state.combat, players: { ...state.combat.players, [playerId]: { ...pc, hp } } } };
};

/** 기절 때 잃기: 음식 칸마다 비율만큼(내림). 음식이 아닌 것은 그대로 */
export function loseFoodOnFaint(inv: Inventory, ratio: number, content: GameContent): { inv: Inventory; lost: ItemStack[] } {
  const lost: ItemStack[] = [];
  const items = inv.items.flatMap((s) => {
    const n = foodHeal(content, s.id) > 0 ? Math.floor(s.count * ratio) : 0;
    if (n === 0) return [s];
    lost.push({ id: s.id, count: n });
    return s.count > n ? [{ ...s, count: s.count - n }] : [];
  });
  return { inv: lost.length === 0 ? inv : { ...inv, items }, lost };
}

/** 빠른 음식 지정(가방에 있는 음식만). itemId null이면 해제. 다른 명령은 그대로 통과 */
export function applyFoodCommand(state: WorldState, c: Command, content: GameContent): WorldState {
  if (c.type !== 'set_quick_food') return state;
  const inv = state.inventories[c.playerId];
  if (!inv) return state;
  let next: Inventory;
  if (c.itemId === null) {
    if (inv.quickFood === undefined) return state;
    const { quickFood: _, ...rest } = inv;
    next = rest;
  } else {
    if (foodHeal(content, c.itemId) <= 0 || !has(inv, c.itemId) || inv.quickFood === c.itemId) return state;
    next = { ...inv, quickFood: c.itemId };
  }
  return { ...state, inventories: { ...state.inventories, [c.playerId]: next } };
}
