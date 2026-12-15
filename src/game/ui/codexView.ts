// 가방 "도감" 탭이 그릴 값(순수 함수). 열린 항목은 이름·글, 닫힌 항목은 ???(숨은 항목은 열기 전엔 목록에도 없다).
import type { CodexEntry, GameContent } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import { codexFlag } from '../../sim/story/condition';
import { codexProgress } from '../../sim/story/endings';

export const CODEX_KIND_KO: Record<CodexEntry['kind'], string> = { person: '인물', place: '장소', thing: '물건', word: '말씀' };
const KIND_ORDER: CodexEntry['kind'][] = ['person', 'place', 'thing', 'word'];

export interface CodexItemView {
  id: string;
  name: string;
  text: string;
  open: boolean;
  hidden: boolean;
}

export interface CodexView {
  open: number;
  total: number;
  complete: boolean;
  groups: { kind: string; label: string; items: CodexItemView[] }[];
}

export function codexView(state: WorldState, content: GameContent): CodexView {
  const entries = Object.values(content.codex ?? {});
  const groups = KIND_ORDER.map((kind) => ({
    kind,
    label: CODEX_KIND_KO[kind],
    items: entries
      .filter((e) => e.kind === kind)
      .map((e) => {
        const open = state.story.flags[codexFlag(e.id)] === true;
        return { id: e.id, name: open ? e.name : '???', text: open ? e.text : '아직 만나지 못했어.', open, hidden: e.hidden === true };
      })
      .filter((v) => v.open || !v.hidden),
  })).filter((g) => g.items.length > 0);
  return { ...codexProgress(state.story, content), groups };
}

/** 이번 틱에 새로 열린 도감 항목(알림용) */
export function newlyOpened(before: WorldState, after: WorldState, content: GameContent): CodexEntry[] {
  if (before.story.flags === after.story.flags) return [];
  return Object.values(content.codex ?? {}).filter((e) => after.story.flags[codexFlag(e.id)] === true && before.story.flags[codexFlag(e.id)] !== true);
}
