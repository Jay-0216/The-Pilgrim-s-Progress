// NPC 대화(순수). 조건은 스토리 조건(StoryCondition)만 본다.
// 우리의 마을의 호감도·관계·소문·선물·장사 선택지는 걷어냈다.
import type { Choice, Condition, GameContent, NpcDef } from '../content/types';
import type { Command, Dialogue, Direction, WorldState } from '../core/types';
import { nextRandom } from '../core/rng';
import { storyMatches } from '../story/condition';

export const TALK_RANGE = 1.5;

function matches(when: Condition | undefined, state: WorldState, content: GameContent): boolean {
  return !when || storyMatches(when, state.story, content);
}

/** 지금 보이는(고를 수 있는) 선택지. 조건(when)이 없으면 늘 보인다 */
export function visibleChoices(state: WorldState, content: GameContent, _playerId: string, _npcId: string, choices: readonly Choice[] | undefined): Choice[] {
  return (choices ?? []).filter((c) => matches(c.when, state, content));
}

/** 조건에 맞는 항목 중 우선순위 최고. 동률일 때만 RNG를 소비한다. */
function pickEntry(def: NpcDef, state: WorldState, content: GameContent): { node: string; rngState: number } | null {
  const ok = def.entries.filter((e) => matches(e.when, state, content));
  if (!ok.length) return null;
  const top = Math.max(...ok.map((e) => e.priority));
  const best = ok.filter((e) => e.priority === top);
  if (best.length === 1) return { node: best[0]!.node, rngState: state.rngState };
  const r = nextRandom(state.rngState);
  return { node: best[Math.floor(r.value * best.length)]!.node, rngState: r.state };
}

function facing(dx: number, dy: number): Direction {
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}

function setDialogue(state: WorldState, playerId: string, dialogue: Dialogue | null): WorldState {
  const dialogues = { ...state.dialogues };
  if (dialogue) dialogues[playerId] = dialogue;
  else delete dialogues[playerId];
  return { ...state, dialogues };
}

/** 대화한 것으로 기록(컷신에서 NPC가 말을 건 경우). 관계가 없어 지금은 아무것도 바꾸지 않는다 */
export function markTalked(state: WorldState, _npcId: string, _playerId: string): WorldState {
  return state;
}

/** 플레이어가 그 NPC에게 말을 걸 수 있는 거리인지 */
export function canTalk(state: WorldState, playerId: string, npcId: string): boolean {
  const player = state.players[playerId];
  const npc = state.npcs[npcId];
  // 싸움을 돕는 중인 동료에게는 말을 걸 수 없다(E가 전투 중 대화로 새지 않게)
  if (state.combat.assist?.[npcId]?.active) return false;
  return !!player && !!npc && npc.map === player.map && Math.hypot(player.x - npc.x, player.y - npc.y) <= TALK_RANGE;
}

function startTalk(state: WorldState, playerId: string, npcId: string, content: GameContent): WorldState {
  const player = state.players[playerId];
  const npc = state.npcs[npcId];
  const def = content.npcs[npcId];
  if (!player || !npc || !def || state.dialogues[playerId]) return state;
  if (!canTalk(state, playerId, npcId)) return state;
  const entry = pickEntry(def, state, content);
  if (!entry) return state;
  const turned = { ...state, rngState: entry.rngState, npcs: { ...state.npcs, [npcId]: { ...npc, dir: facing(player.x - npc.x, player.y - npc.y), moving: false } } };
  return setDialogue(turned, playerId, { npcId, nodeId: entry.node, lineIndex: 0 });
}

/** 대화가 자연스럽게 끝날 때 이어 갈 대화(NpcDef.afterTalk). 없으면 null(대화 끝). 같은 노드는 다시 잇지 않는다 */
function afterTalk(state: WorldState, current: Dialogue, content: GameContent): Dialogue | null {
  const after = content.npcs[current.npcId]!.afterTalk;
  if (!after || current.nodeId === after.node) return null;
  return matches(after.when, state, content) ? { npcId: current.npcId, nodeId: after.node, lineIndex: 0 } : null;
}

/** 지금 대화 노드 마지막 줄의 선택지. 대화창과 choose 처리가 같은 목록을 본다 */
export function currentChoices(state: WorldState, playerId: string, content: GameContent): Choice[] {
  const current = state.dialogues[playerId];
  const node = current && content.npcs[current.npcId]?.nodes[current.nodeId];
  if (!current || !node) return [];
  return visibleChoices(state, content, playerId, current.npcId, node.choices);
}

export function applyDialogueCommand(state: WorldState, command: Command, content: GameContent): WorldState {
  if (command.type === 'talk') return startTalk(state, command.playerId, command.npcId, content);
  if (command.type !== 'advance' && command.type !== 'choose' && command.type !== 'end_talk') return state;

  const { playerId } = command;
  const current = state.dialogues[playerId];
  if (!current) return state;
  if (command.type === 'end_talk') return setDialogue(state, playerId, null);

  const node = content.npcs[current.npcId]!.nodes[current.nodeId]!;
  if (command.nodeId !== current.nodeId) return state;
  const last = current.lineIndex >= node.lines.length - 1;

  if (command.type === 'advance') {
    if (command.lineIndex !== current.lineIndex) return state;
    if (!last) return setDialogue(state, playerId, { ...current, lineIndex: current.lineIndex + 1 });
    return currentChoices(state, playerId, content).length ? state : setDialogue(state, playerId, afterTalk(state, current, content));
  }

  const choice = last ? currentChoices(state, playerId, content).find((c) => c.id === command.choiceId) : undefined;
  if (!choice) return state;
  const next = choice.next ? { npcId: current.npcId, nodeId: choice.next, lineIndex: 0 } : choice.leave ? null : afterTalk(state, current, content);
  return setDialogue(state, playerId, next);
}
