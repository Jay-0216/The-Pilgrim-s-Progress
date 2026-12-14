import type { GameContent, ItemCategory } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import { BAG_CAPACITY } from '../../sim/systems/inventory';
import { bagEatBlock, type BagEatBlock } from '../../sim/systems/food';
import { quickFoodView, type QuickFoodView } from './quickFoodView';
import { assetUrl } from '../assetUrl';

export const CATEGORY_KO: Record<ItemCategory, string> = { food: '음식', material: '재료', tool: '도구', key: '중요' };

export interface BagSlotView {
  id: string;
  name: string;
  description: string;
  /** 표시용 분류 이름 */
  category: string;
  /** CSS용 분류 키 */
  kind: ItemCategory;
  count: number;
  /** 음식 회복량(음식이 아니면 null) */
  heal: number | null;
  icon: string;
  canUse: boolean;
  /** 손에 들고 있는 칸(Enter로 다시 넣는다). 지금은 손에 드는 물건이 없어 늘 false */
  isHeld: boolean;
  canDrop: boolean;
  /** 빠른 음식으로 지정된 칸 */
  isQuick: boolean;
}

/** 가방 화면에 그릴 값. 관계·호감도는 절대 담지 않는다(DECISIONS T14) */
export interface BagView {
  /** 길이 = 칸 수. 빈 칸은 null */
  slots: (BagSlotView | null)[];
  used: number;
  /** 빠른 음식(H) */
  quick: QuickFoodView;
  /** 지금 가방에서 먹을 수 없는 이유(먹을 수 있으면 null) */
  eatBlock: BagEatBlock | null;
}

export function bagView(state: WorldState, content: GameContent, playerId: string): BagView {
  const inv = state.inventories[playerId] ?? { items: [] };
  const slots: (BagSlotView | null)[] = Array.from({ length: BAG_CAPACITY }, (_, i) => {
    const stack = inv.items[i];
    const def = stack && content.items[stack.id];
    if (!stack || !def) return null;
    return {
      id: def.id,
      name: def.name,
      description: def.description,
      category: CATEGORY_KO[def.category],
      kind: def.category,
      count: stack.count,
      heal: def.category === 'food' ? (def.heal ?? 0) : null,
      icon: `assets/${assetUrl(`items/${def.id}.png`)}`,
      canUse: def.category === 'food',
      isHeld: false,
      canDrop: def.category !== 'key',
      isQuick: inv.quickFood === def.id,
    };
  });
  return {
    slots,
    used: slots.filter(Boolean).length,
    quick: quickFoodView(state, content, playerId),
    eatBlock: bagEatBlock(state, playerId),
  };
}

export type NavDir = 'up' | 'down' | 'left' | 'right';

/** 격자 선택 이동. 줄 끝·맨 위아래에서 같은 줄/열의 반대편으로 돈다 */
export function moveSelection(index: number, dir: NavDir, total: number, cols: number): number {
  const rows = Math.ceil(total / cols);
  const r = Math.floor(index / cols);
  const c = index % cols;
  const rowLen = Math.min(cols, total - r * cols);
  if (dir === 'left') return r * cols + ((c - 1 + rowLen) % rowLen);
  if (dir === 'right') return r * cols + ((c + 1) % rowLen);
  let nr = (r + (dir === 'down' ? 1 : -1) + rows) % rows;
  // 마지막 줄이 짧으면 그 열이 있는 줄까지 더 이동
  while (nr * cols + c >= total) nr = (nr + (dir === 'down' ? 1 : -1) + rows) % rows;
  return nr * cols + c;
}
