// 동료(천로역정: 전도자에게 길을 들은 뒤 신실·소망이 함께 걷는다). 합류하면 스토리 플래그 companion_<id>가 켜지고
// 주인공 뒤를 따라오며(party.ts) 싸움을 돕는다(finAssist.ts). 순서·대기 장소는 데이터(src/content/companions.json).
import type { GameContent } from '../content/types';
import type { WorldState } from '../core/types';
import type { BodyPose } from '../story/types';

export interface CompanionsContent {
  /** 합류 순서 */
  order: string[];
  /** 아직 합류 전인 동료가 기다리는 곳(장소 이름), 그때 몸 자세, 만남(meet 트리거) 반경(타일, 기본 3) */
  meet: Record<string, { place: string; pose?: BodyPose; radius?: number }>;
}

export const joined = (state: WorldState, id: string): boolean => state.story.flags[`companion_${id}`] === true;

/** 컷신이 붙잡은 NPC(story.holds)에, 아직 합류 전인 동료의 대기 장소를 얹은 붙잡기 표. 컷신 붙잡기가 우선 */
export function npcHolds(state: WorldState, content: GameContent): Record<string, string> {
  const meet = content.companions?.meet;
  if (!meet) return state.story.holds;
  const pending: Record<string, string> = {};
  for (const [id, m] of Object.entries(meet)) if (!joined(state, id) && content.npcs[id] && content.places[m.place]) pending[id] = m.place;
  return { ...pending, ...state.story.holds };
}
