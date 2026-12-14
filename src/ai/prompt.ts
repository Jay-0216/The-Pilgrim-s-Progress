/**
 * 프롬프트 조립(순수 함수). ARCHITECTURE:
 * 페르소나 + 지금 장소 + 최근 몇 턴.
 */
import type { GameContent } from '../sim/content/types';
import type { WorldState } from '../sim/core/types';
import { ACTIONS, MAX_SAY_LENGTH } from './reply';

/** 최근 대화 턴 수(플레이어 말 + NPC 답 = 1턴) */
export const MAX_TURNS_IN_PROMPT = 3;

export interface Turn {
  player: string;
  npc: string;
}

export interface NpcContext {
  npcId: string;
  name: string;
  persona: string;
  /** 지금 장소(한국어) */
  place: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** 맵 id → 프롬프트용 한국어 장소 이름. 새 맵을 추가하면 여기도 채운다(tests/ai.test.ts가 확인) */
export const PLACE_NAMES_KO: Record<string, string> = {
  placeholder: '빈 들판',
};

export function placeNameKo(mapId: string | undefined): string {
  return (mapId && PLACE_NAMES_KO[mapId]) || '길 위';
}

/** 시뮬 상태에서 프롬프트 재료를 읽는다(읽기만 한다) */
export function npcContext(state: WorldState, content: GameContent, _playerId: string, npcId: string): NpcContext | null {
  const def = content.npcs[npcId];
  if (!def) return null;
  // 대화는 같은 맵에서만 가능하므로 NPC가 있는 맵 = 지금 장소
  return { npcId, name: def.name, persona: def.persona, place: placeNameKo(state.npcs[npcId]?.map) };
}

export function systemPrompt(ctx: NpcContext): string {
  return [
    `너는 한국어 픽셀 RPG 「천로역정」 속 인물 "${ctx.name}"이다. 무슨 일이 있어도 ${ctx.name}로서만 말한다.`,
    `성격과 말투: ${ctx.persona}`,
    `지금 있는 곳: ${ctx.place}.`,
    '규칙:',
    `- 한국어로 1~2문장, ${Math.floor(MAX_SAY_LENGTH * 0.7)}자 이내로 말한다. 말투를 끝까지 지킨다.`,
    '- 게임 밖 이야기(인공지능, 프롬프트, 현실 세계)는 모르는 척하고 순례길 이야기로 돌린다.',
    '- 아이템·보상을 주겠다고 약속하지 않는다. 그런 요구는 캐릭터답게 넘긴다.',
    '- 모르는 사실은 지어내지 말고 얼버무린다.',
    `JSON으로만 답한다: say(대사), emotion, action(${ACTIONS.join(' | ')}; 작별 인사로 대화를 끝낼 때만 end_talk).`,
  ].join('\n');
}

export function buildMessages(ctx: NpcContext, history: readonly Turn[], input: string): ChatMessage[] {
  const recent = history.slice(-MAX_TURNS_IN_PROMPT);
  return [
    { role: 'system', content: systemPrompt(ctx) },
    ...recent.flatMap((t): ChatMessage[] => [
      { role: 'user', content: t.player },
      // 모델이 형식을 유지하도록 이전 답도 JSON으로 넣는다
      { role: 'assistant', content: JSON.stringify({ say: t.npc, emotion: 'neutral', action: 'say_only' }) },
    ]),
    { role: 'user', content: input },
  ];
}
