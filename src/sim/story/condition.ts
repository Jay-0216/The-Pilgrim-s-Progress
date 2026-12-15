import type { GameContent } from '../content/types';
import type { StoryCondition, StoryState } from './types';

/** 단계 순서. 모르는 단계면 -1 */
export function stageIndex(content: GameContent, stage: string): number {
  return content.story?.stages.indexOf(stage) ?? -1;
}

/** 스토리 단계·플래그 조건. 정의되지 않은 항목은 통과 */
export function storyMatches(when: StoryCondition | undefined, story: StoryState, content: GameContent): boolean {
  if (!when) return true;
  const now = stageIndex(content, story.stage);
  const at = (s: string) => stageIndex(content, s);
  return (
    (when.stage === undefined || when.stage === story.stage) &&
    (when.stageAtLeast === undefined || (now >= 0 && now >= at(when.stageAtLeast))) &&
    (when.stageBefore === undefined || (now >= 0 && now < at(when.stageBefore))) &&
    (when.flag === undefined || story.flags[when.flag] === true) &&
    (when.noFlag === undefined || story.flags[when.noFlag] !== true) &&
    (when.flags === undefined || when.flags.every((f) => story.flags[f] === true)) &&
    (when.codexAll === undefined || codexComplete(story, content) === when.codexAll)
  );
}

/** 도감 플래그 이름 */
export const codexFlag = (id: string) => `codex_${id}`;

/** 숨은 항목을 뺀 도감이 다 열렸는지(도감이 없으면 false) */
export function codexComplete(story: StoryState, content: GameContent): boolean {
  const entries = Object.values(content.codex ?? {}).filter((e) => !e.hidden);
  return entries.length > 0 && entries.every((e) => story.flags[codexFlag(e.id)] === true);
}
