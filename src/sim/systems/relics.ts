// 지닌 물건의 효과(천로역정 성장 = 원작 물건뿐, 레벨업 없음). 순수 TS.
// 짐: 느려지고 구르기·달리기를 못 한다(십자가에서 떨어지면 풀린다). 갑옷: 받는 피해가 준다.
// 효과는 items.json의 relic 칸. 같은 물건을 여러 개 들어도 한 번만 친다.
import type { GameContent, RelicEffect } from '../content/types';
import type { Inventory } from '../core/types';

export interface Relics {
  speed: number;
  noRoll: boolean;
  noRun: boolean;
  damageTaken: number;
  attack: number;
}

export const NO_RELICS: Readonly<Relics> = { speed: 1, noRoll: false, noRun: false, damageTaken: 1, attack: 1 };

/** 가방 속 물건 효과를 모은다(배율은 곱, 금지는 하나라도 있으면) */
export function relicsOf(inv: Inventory | undefined, content: GameContent): Relics {
  if (!inv) return NO_RELICS;
  let r: Relics = NO_RELICS;
  for (const s of inv.items) {
    const e: RelicEffect | undefined = content.items[s.id]?.relic;
    if (!e || s.count <= 0) continue;
    r = {
      speed: r.speed * (e.speed ?? 1),
      noRoll: r.noRoll || e.noRoll === true,
      noRun: r.noRun || e.noRun === true,
      damageTaken: r.damageTaken * (e.damageTaken ?? 1),
      attack: r.attack * (e.attack ?? 1),
    };
  }
  return r;
}

/** relic 칸 검사(배율은 0 초과 3 이하) */
export function validateRelic(e: RelicEffect): string[] {
  const errors: string[] = [];
  for (const k of ['speed', 'damageTaken', 'attack'] as const) {
    const v = e[k];
    if (v !== undefined && !(typeof v === 'number' && v > 0 && v <= 3)) errors.push(`relic.${k}는 0보다 크고 3 이하`);
  }
  return errors;
}
