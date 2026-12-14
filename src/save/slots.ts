import type { WorldState } from '../sim/core/types';

export type AutosaveReason = 'dialogue' | 'cutscene' | 'map';

/** 틱 전후 상태로 오토세이브 시점을 판단(대화·컷신이 끝날 때, 다른 맵으로 옮길 때) */
export function autosaveReason(prev: WorldState, next: WorldState, playerId: string): AutosaveReason | null {
  if (prev.dialogues[playerId] && !next.dialogues[playerId]) return 'dialogue';
  if (prev.story.cutscene && !next.story.cutscene) return 'cutscene';
  const a = prev.players[playerId];
  const b = next.players[playerId];
  if (a && b && a.map !== b.map) return 'map';
  return null;
}
