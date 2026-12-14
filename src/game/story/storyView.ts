import type { GameContent } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import { HERO_SPEAKER, type CinematicId, type FxName } from '../../sim/story/types';
import { fillLine, UNKNOWN_HERO } from '../../sim/story/text';
import { fillKeyNames } from '../settings/runtime';

export { UNKNOWN_HERO };

interface Base {
  eventId: string;
  index: number;
  /** 페이드 목표 화면 */
  screen: 'clear' | 'black';
  /** 지금 페이드 중이면 그 길이(ms), 아니면 0(즉시) */
  fadeMs: number;
  /** 같은 액션 안의 몇 번째 줄인가(대답 고른 뒤 반응 대사). 다음 줄에 화면을 다시 그리게 하는 값 */
  sub?: number;
}

export type CutsceneView = Base &
  (
    /** speakerId: NPC id 또는 'hero'(목소리 고르기용), speaker: 보이는 이름 */
    | { kind: 'say'; speaker: string; speakerId: string; hero: boolean; color: string | null; text: string }
    | { kind: 'narrate'; text: string }
    /** 대답 고르기(밤 캠프): 질문과 대답 글 */
    | { kind: 'choice'; question: string; options: string[] }
    | { kind: 'ask_name' }
    | { kind: 'play'; id: CinematicId }
    /** 등장 이름 카드(어스름) */
    | { kind: 'name_card'; name: string; title: string }
    /** 화면 연출(먼 번개·핀 돌진 등). ms = 연출 길이 */
    | { kind: 'fx'; name: FxName; ms: number }
    /** 대기·이동 등: 입력 없이 기다린다 */
    | { kind: 'busy' }
  );

/** 진행 중인 컷신을 UI가 그릴 모양으로. 컷신이 없으면 null */
export function cutsceneView(state: WorldState, content: GameContent): CutsceneView | null {
  const cs = state.story.cutscene;
  if (!cs) return null;
  const a = content.story?.events[cs.eventId]?.actions[cs.index];
  if (!a) return null;
  const hero = state.story.heroName ?? UNKNOWN_HERO;
  const fill = (text: string) => fillKeyNames(fillLine(text, state.story.heroName, content.avatar?.default.gender ?? null));
  const base: Base = { eventId: cs.eventId, index: cs.index, screen: cs.screen, fadeMs: a.type === 'fade' ? a.ms : 0, sub: cs.line ?? 0 };
  switch (a.type) {
    case 'say': {
      const isHero = a.speaker === HERO_SPEAKER;
      const npc = content.npcs[a.speaker];
      const extra = content.story?.speakers?.[a.speaker];
      return { ...base, kind: 'say', speaker: isHero ? hero : (npc?.name ?? extra?.name ?? a.speaker), speakerId: a.speaker, hero: isHero, color: npc?.color ?? extra?.color ?? null, text: fill(a.text) };
    }
    case 'narrate':
      return { ...base, kind: 'narrate', text: fill(a.text) };
    case 'choice': {
      // 고른 뒤에는 반응 대사를 한 줄씩 보여 준다
      const reply = cs.picked === undefined ? null : a.options[cs.picked]?.reply[cs.line ?? 0];
      if (reply) {
        const isHero = reply.speaker === HERO_SPEAKER;
        const npc = content.npcs[reply.speaker];
        const extra = content.story?.speakers?.[reply.speaker];
        return { ...base, kind: 'say', speaker: isHero ? hero : (npc?.name ?? extra?.name ?? reply.speaker), speakerId: reply.speaker, hero: isHero, color: npc?.color ?? extra?.color ?? null, text: fill(reply.text) };
      }
      return { ...base, kind: 'choice', question: fill(a.question), options: a.options.map((o) => fill(o.text)) };
    }
    case 'ask_name':
      return { ...base, kind: 'ask_name' };
    case 'play':
      return { ...base, kind: 'play', id: a.id };
    case 'name_card':
      return { ...base, kind: 'name_card', name: a.name, title: a.title };
    case 'fx':
      return { ...base, kind: 'fx', name: a.name, ms: a.ms };
    default:
      return { ...base, kind: 'busy' };
  }
}
