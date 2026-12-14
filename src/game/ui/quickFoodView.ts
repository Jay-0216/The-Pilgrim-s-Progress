// 빠른 음식(H) 표시값. 전투 HUD의 음식 칸과 가방 화면이 같이 쓴다. Phaser 의존 없음.
import type { GameContent } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import { nextFood } from '../../sim/systems/food';
import { itemCount } from '../../sim/systems/inventory';
import { josa } from './bag';
import { assetUrl } from '../assetUrl';

export interface QuickFoodView {
  /** 지금 H를 누르면 먹을 음식(없으면 null) */
  next: { id: string; name: string; heal: number; count: number; icon: string } | null;
  /** 가방에서 지정한 빠른 음식 id(지정 안 했으면 null) */
  designated: string | null;
  /** 지정한 음식 이름(콘텐츠에 없으면 id) */
  designatedName: string | null;
  /** 지정했지만 다 떨어져 다른 음식을 먹는 중 */
  fallback: boolean;
}

export function quickFoodView(state: WorldState, content: GameContent, playerId: string): QuickFoodView {
  const inv = state.inventories[playerId];
  const id = nextFood(inv, content);
  const def = id ? content.items[id] : undefined;
  const designated = inv?.quickFood ?? null;
  return {
    next: id && def && inv ? { id, name: def.name, heal: def.heal ?? 0, count: itemCount(inv, id), icon: `assets/${assetUrl(`items/${id}.png`)}` } : null,
    designated,
    designatedName: designated ? (content.items[designated]?.name ?? designated) : null,
    fallback: designated !== null && id !== designated,
  };
}

/** 빠른 음식 안내 한 줄(가방 화면) */
export function quickFoodHint(v: QuickFoodView): string {
  if (!v.next) return v.designated ? `${v.designatedName}도, 다른 음식도 없어` : '먹을 음식이 없어';
  if (v.designated === null) return '지정 안 함 · 회복량이 작은 음식부터 먹어';
  if (v.fallback) return `${josa(v.designatedName!, '이', '가')} 떨어져서 대신 먹어`;
  return '지정함';
}
