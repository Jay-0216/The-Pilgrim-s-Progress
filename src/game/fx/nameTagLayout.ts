// 머리 위 이름표가 뒤(위)에 선 다른 사람의 몸을 덮는지(순수). 덮으면 그 이름표는 숨긴다.

/** 발 위치(월드 px) */
export interface Feet {
  x: number;
  y: number;
}

/** 이름표 아래 끝이 발에서 이만큼 위 */
export const TAG_LIFT = 40;
const TAG_H = 12;
const BODY_H = 44;
const HALF_W = 16;

/** `me`의 이름표가 `others` 중 누군가(me보다 뒤에 선 사람)의 몸과 겹치는가 */
export function tagCovers(me: Feet, others: readonly Feet[]): boolean {
  const bottom = me.y - TAG_LIFT;
  const top = bottom - TAG_H;
  return others.some((o) => o.y < me.y && Math.abs(o.x - me.x) < HALF_W && o.y > top && o.y - BODY_H < bottom);
}
