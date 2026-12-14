// 캐릭터 몸 자세(넘어짐·엎드림·일어나기·잠·기절)를 상태에서 읽는다. 순수 함수, 저장 상태는 늘리지 않는다.
// 자세는 늘 "지금 상태"에서 계산하므로, 그 상태가 끝나면(컷신 끝·시합 끝·기상) 저절로 서 있는 자세로 돌아온다.
//   1) 컷신 pose 액션(story.cutscene.poses) — 컷신이 끝나면 사라진다
//   2) 주인공 기절(전투 down 동작)
import type { GameContent } from '../content/types';
import type { WorldState } from '../core/types';
import type { BodyPose } from '../story/types';

/** 컷신 pose 액션에서 주인공을 가리키는 이름 */
export const HERO_WHO = 'hero';

/**
 * who(NPC id 또는 플레이어 id)의 지금 자세. null이면 평소(서기·걷기·앉기).
 * 플레이어는 컷신에서 'hero'로 부른다.
 */
export function bodyPoseOf(state: WorldState, who: string, content?: GameContent): BodyPose | null {
  const isPlayer = who in state.players;
  const cs = state.story.cutscene;
  const fromCutscene = cs?.poses?.[isPlayer ? HERO_WHO : who];
  if (fromCutscene) return fromCutscene;
  if (isPlayer) return state.combat.players[who]?.action.kind === 'down' ? 'faint' : null;
  // 만나기 전 동료의 대기 자세(companions.json). 만남 컷신이 시작되면(done) 컷신의 pose 액션이 이어받는다 — 첫 액션은 같은 자세로 둔다
  const meet = content?.companions?.meet[who];
  if (meet?.pose && state.story.flags[`companion_${who}`] !== true && !state.story.done.includes(`join_${who}`) && state.npcs[who]?.place === meet.place) return meet.pose;
  return null;
}
