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
    (when.flags === undefined || when.flags.every((f) => story.flags[f] === true))
  );
}
