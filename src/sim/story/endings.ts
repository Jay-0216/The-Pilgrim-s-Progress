// 갈림길 기록과 엔딩 에필로그(순수 TS). 선택은 스토리 플래그로 남고(choice 액션·set_flag),
// 엔딩은 늘 같은 본 엔딩(천성 입성) 뒤에 플래그에 맞는 에필로그 조각을 덧붙인다(src/content/endings.json).
import type { GameContent } from '../content/types';
import { codexComplete, codexFlag, storyMatches } from './condition';
import type { CutsceneAction, StoryState } from './types';

/** 지금까지 고른 갈림길(사람이 읽는 줄, endings.json choices 순서) */
export function choiceRecord(story: StoryState, content: GameContent): string[] {
  return Object.entries(content.endings?.choices ?? {})
    .filter(([flag]) => story.flags[flag] === true)
    .map(([, label]) => label);
}

/** 지금 상태에 맞는 에필로그 조각 id(순서대로) */
export function epiloguePieces(story: StoryState, content: GameContent): string[] {
  return (content.endings?.epilogue ?? []).filter((e) => storyMatches(e.when, story, content)).map((e) => e.id);
}

/**
 * 에필로그 조각 → 컷신 액션(조건 붙은 narrate). 스토리 이벤트에 넣으면 실행 때 조건이 다시 걸러진다.
 * (콘텐츠를 만들 때 한 번 부른다. 플래그가 실행 시점에 맞아야 보인다)
 */
export function epilogueActions(content: Pick<GameContent, 'endings'>): CutsceneAction[] {
  return (content.endings?.epilogue ?? []).flatMap((e) => e.lines.map((text) => ({ type: 'narrate' as const, text, when: e.when })));
}

/** 도감 진행: 열린 수 / 전체(숨은 항목 제외) */
export function codexProgress(story: StoryState, content: GameContent): { open: number; total: number; complete: boolean } {
  const entries = Object.values(content.codex ?? {}).filter((e) => !e.hidden);
  const open = entries.filter((e) => story.flags[codexFlag(e.id)] === true).length;
  return { open, total: entries.length, complete: codexComplete(story, content) };
}

/** endings.json 검사(조각 id 중복·빈 줄·플래그 이름) */
export function validateEndings(content: GameContent): string[] {
  const e = content.endings;
  if (!e) return [];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const piece of e.epilogue) {
    if (seen.has(piece.id)) errors.push(`epilogue ${piece.id}: 중복 id`);
    seen.add(piece.id);
    if (piece.lines.length === 0 || piece.lines.some((l) => !l.trim() || l.length > 200)) errors.push(`epilogue ${piece.id}: 줄은 1~200자, 하나 이상`);
  }
  for (const flag of Object.keys(e.choices)) if (!/^[a-z0-9_]+$/.test(flag)) errors.push(`choices ${flag}: 플래그 이름`);
  if (e.hiddenEvent !== undefined && !content.story?.events[e.hiddenEvent]) errors.push(`hiddenEvent ${e.hiddenEvent}: 없는 이벤트`);
  return errors;
}

/** codex.json 검사 */
export function validateCodex(content: GameContent): string[] {
  const errors: string[] = [];
  for (const [id, c] of Object.entries(content.codex ?? {})) {
    if (c.id !== id) errors.push(`codex ${id}: id가 키와 다름`);
    if (!/^[a-z][a-z0-9_]*$/.test(id)) errors.push(`codex ${id}: id는 영문 소문자·숫자·_`);
    if (!['person', 'place', 'thing', 'word'].includes(c.kind)) errors.push(`codex ${id}: 모르는 종류 ${c.kind}`);
    if (!c.name?.trim() || !c.text?.trim()) errors.push(`codex ${id}: 이름·글이 비어 있음`);
  }
  return errors;
}
