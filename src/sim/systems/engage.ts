// 싸움이 언제 시작되는가(순수). 야생 몬스터는 주인공이 전투하기를 켜지 않으면 먼저 덤비지 않고,
// 이야기상 꼭 해야 하는 싸움(구간 보스·바우 방어전 파도·몰리의 짐 든 들쥐)만 전투하기를 저절로 켠다(DECISIONS NC1~NC3).
import type { GameContent } from '../content/types';
import type { Monster } from './combatTypes';
import { dynTag } from './encounter';

/** 부탁이 부르는 필수 싸움 무리 tag 접두어: 파도(rqw_) · 짐 든 들쥐(rqc_) */
const FORCED_TAGS = ['rqw_', 'rqc_'] as const;

/** 이 몬스터와의 싸움은 시작하면 저절로 전투하기가 켜진다 */
export function isForcedFight(content: GameContent, m: Pick<Monster, 'id' | 'kind'>): boolean {
  if (content.monsters?.[m.kind]?.forced) return true;
  const tag = dynTag(m.id);
  return tag !== null && FORCED_TAGS.some((p) => tag.startsWith(p));
}
