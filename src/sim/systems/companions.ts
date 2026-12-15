// 동료(천로역정: 신실은 허영의 시장까지, 소망은 그 뒤로 함께 걷는다). 합류하면 스토리 플래그 companion_<id>가 켜지고
// 주인공 뒤를 따라오며(party.ts) 싸움을 돕는다(companionAssist.ts). 순서·대기 장소·보조 수치는 데이터(src/content/companions.json).
// 헤어지면(신실의 순교 등) 컷신이 companion_<id> 플래그를 끈다.
import type { GameContent } from '../content/types';
import type { WorldState } from '../core/types';
import type { BodyPose } from '../story/types';
import type { AssistDef } from './companionAssist';

export interface CompanionsContent {
  /** 합류 순서 */
  order: string[];
  /** 아직 합류 전인 동료가 기다리는 곳(장소 이름), 그때 몸 자세, 만남(meet 트리거) 반경(타일, 기본 3) */
  meet: Record<string, { place: string; pose?: BodyPose; radius?: number }>;
  /** 싸움을 돕는 수치·대사(없는 동료는 따라오기만) */
  assist?: Record<string, AssistDef>;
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
