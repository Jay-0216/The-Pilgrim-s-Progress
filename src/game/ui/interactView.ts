import type { GameContent, MapObject } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import { nearestUsable } from '../../sim/systems/interact';
import { nearestTalkable } from './view';
import { following } from '../../sim/systems/party';

/** E 한 번에 할 일. 가까운 NPC가 우선이고, 없으면 사물. 앉아 있으면 일어나기가 먼저 */
export type Action = { type: 'talk'; npcId: string } | { type: 'use'; objectId: string; label: string };

/** 사물 종류(와 문구 키)별 E 안내 문구 */
export function actionLabel(o: MapObject, seated: boolean): string {
  if (seated) return '일어나기';
  if (o.kind === 'seat') return '앉기';
  const key = String(o.props.text ?? '');
  if (key.startsWith('sign')) return '읽기';
  return '살펴보기';
}

export function pickAction(state: WorldState, content: GameContent, playerId: string): Action | null {
  // 컷신 중에는 안내가 대사창 위에 겹치지 않게 없다
  if (state.story.cutscene) return null;
  const seated = state.interact.seated[playerId] !== undefined;
  // 따라오는 동료는 늘 곁에 있어 E를 가로채므로 사물보다 뒤로 미룬다
  const party = following(state, content);
  if (!seated) {
    const npcId = nearestTalkable(state, playerId, party);
    if (npcId) return { type: 'talk', npcId };
  }
  const o = nearestUsable(state, content, playerId);
  if (!o) {
    const npcId = seated ? null : nearestTalkable(state, playerId);
    return npcId ? { type: 'talk', npcId } : null;
  }
  return { type: 'use', objectId: o.id, label: actionLabel(o, seated) };
}
