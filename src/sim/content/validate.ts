import type { GameContent, NpcDef } from './types';

/** NPC 정의 검사(집 장소·대화 노드 참조·선택지). 오류 목록(빈 배열이면 통과) */
export function validateNpc(def: NpcDef, places: GameContent['places']): string[] {
  const errors: string[] = [];
  const err = (m: string) => errors.push(`${def.id}: ${m}`);

  if (!places[def.home]) err(`없는 집 장소 ${def.home}`);
  if (!def.entries.some((e) => !e.when)) err('조건 없는 기본 항목이 필요');
  for (const e of def.entries) if (!def.nodes[e.node]) err(`항목이 없는 노드 ${e.node} 참조`);
  if (def.afterTalk && !def.nodes[def.afterTalk.node]) err(`afterTalk가 없는 노드 ${def.afterTalk.node} 참조`);

  for (const [id, node] of Object.entries(def.nodes)) {
    if (node.lines.length === 0 || node.lines.some((l) => !l.trim())) err(`${id}: 빈 대사`);
    const choices = node.choices ?? [];
    // 조건(when) 붙은 선택지는 가려질 수 있어 하나 더 허용
    if (choices.length > 5 || choices.filter((c) => !c.when).length > 4) err(`${id}: 선택지는 4개 이하(조건 선택지 포함 5개)`);
    if (new Set(choices.map((c) => c.id)).size !== choices.length) err(`${id}: 중복 선택지 id`);
    for (const c of choices) if (c.next && !def.nodes[c.next]) err(`${id}: 선택지가 없는 노드 ${c.next} 참조`);
  }
  return errors;
}
