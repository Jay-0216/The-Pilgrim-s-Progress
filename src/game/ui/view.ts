import type { GameContent } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import { currentChoices, TALK_RANGE } from '../../sim/systems/dialogue';
import { fillLine } from '../../sim/story/text';

export interface DialogueView {
  npcId: string;
  /** 초상화 그림 이름(NpcDef.look ?? id) */
  look: string;
  name: string;
  color: string;
  text: string;
  nodeId: string;
  lineIndex: number;
  /** 마지막 줄에서만 채워진다 */
  choices: { id: string; text: string }[];
}

export function dialogueView(state: WorldState, content: GameContent, playerId: string): DialogueView | null {
  const d = state.dialogues[playerId];
  if (!d) return null;
  const def = content.npcs[d.npcId]!;
  const node = def.nodes[d.nodeId]!;
  const last = d.lineIndex >= node.lines.length - 1;
  // {hero}·{hero|조사}·{gender|남|여} 치환(대사 시스템 공통 규칙, src/sim/story/text.ts)
  const fill = (t: string) => fillLine(t, state.story.heroName, content.avatar?.default.gender ?? null);
  return {
    npcId: d.npcId,
    look: def.look ?? def.id,
    name: def.name,
    color: def.color,
    text: fill(node.lines[d.lineIndex]!),
    nodeId: d.nodeId,
    lineIndex: d.lineIndex,
    // 콘텐츠 선택지 + 끼워 넣는 "선물하기"(sim이 정한 목록 그대로)
    choices: last ? currentChoices(state, playerId, content).map(({ id, text }) => ({ id, text: fill(text) })) : [],
  };
}

export function nearestTalkable(state: WorldState, playerId: string, skip: readonly string[] = []): string | null {
  const p = state.players[playerId];
  if (!p) return null;
  let best: string | null = null;
  let bestDist = TALK_RANGE;
  for (const n of Object.values(state.npcs)) {
    if (n.map !== p.map || state.combat.assist?.[n.id]?.active || skip.includes(n.id)) continue;
    const d = Math.hypot(p.x - n.x, p.y - n.y);
    if (d <= bestDist) {
      best = n.id;
      bestDist = d;
    }
  }
  return best;
}
