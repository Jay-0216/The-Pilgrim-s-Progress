// 상태 변화·전투 이벤트 → 몸 동작(건네기·받기·줍기·먹기·작업·기쁨·놀람). 순수 모듈(Phaser·DOM 없음), sim은 건드리지 않는다.
// 효과음(audio/cues.ts)과 같은 방식: 직전에 본 상태와 지금 상태를 비교해 "무슨 일이 있었나"를 고른다.
// 동작 이름은 동작 표(tools/art/motions.mjs MOTIONS → src/content/motions.json)의 키. 테스트: tests/actionCues.test.ts
import type { GameContent } from '../sim/content/types';
import type { WorldState } from '../sim/core/types';
import type { CombatEvent } from '../sim/systems/combatTypes';

export interface ActionCue {
  /** 플레이어 id 또는 npc id */
  actor: string;
  motion: 'give' | 'take' | 'pickup' | 'eat' | 'work' | 'cheer' | 'startle';
  /** 바라볼 상대(타일 좌표). 없으면 지금 방향 */
  face?: { x: number; y: number };
  /** 머리 위에 잠깐 띄울 아이템 아이콘 */
  items?: string[];
}

/** 건네는 상대를 찾는 거리(타일) */
const PARTNER_RANGE = 4;

/** 가방 아이템 개수 변화 */
function itemDelta(prev: WorldState, next: WorldState, playerId: string): { gained: string[]; lost: string[] } {
  const count = (s: WorldState) => new Map((s.inventories[playerId]?.items ?? []).map((i) => [i.id, i.count]));
  const a = count(prev);
  const b = count(next);
  const gained = [...b].filter(([id, n]) => n > (a.get(id) ?? 0)).map(([id]) => id);
  const lost = [...a].filter(([id, n]) => n > (b.get(id) ?? 0)).map(([id]) => id);
  return { gained, lost };
}

/** 같은 맵에서 가장 가까운 NPC */
function nearestNpc(s: WorldState, playerId: string): string | null {
  const p = s.players[playerId];
  if (!p) return null;
  let best: string | null = null;
  let bestD = PARTNER_RANGE;
  for (const n of Object.values(s.npcs)) {
    if (n.map !== p.map) continue;
    const d = Math.hypot(n.x - p.x, n.y - p.y);
    if (d <= bestD) {
      best = n.id;
      bestD = d;
    }
  }
  return best;
}

/** 주고받기 한 번: 주는 쪽은 내밀고, 받는 쪽은 두 손으로 받으며 머리 위에 아이콘 */
function exchange(s: WorldState, from: string, to: string, items: string[]): ActionCue[] {
  const pos = (id: string) => s.players[id] ?? s.npcs[id];
  const a = pos(from);
  const b = pos(to);
  return [
    { actor: from, motion: 'give', ...(b ? { face: { x: b.x, y: b.y } } : {}) },
    { actor: to, motion: 'take', items, ...(a ? { face: { x: a.x, y: a.y } } : {}) },
  ];
}

export function actionCues(prev: WorldState, next: WorldState, events: readonly CombatEvent[], playerId: string, content: GameContent): ActionCue[] {
  const me = next.players[playerId];
  const before = prev.players[playerId];
  if (!me || !before) return [];
  const out: ActionCue[] = [];
  const { gained, lost } = itemDelta(prev, next, playerId);
  const ate = events.filter((e) => e.type === 'eat' && e.playerId === playerId) as Extract<CombatEvent, { type: 'eat' }>[];
  for (const e of ate) out.push({ actor: playerId, motion: 'eat', items: [e.itemId] });

  const talkingTo = next.dialogues[playerId]?.npcId ?? prev.dialogues[playerId]?.npcId ?? null;
  const cutscene = next.story.cutscene !== null || prev.story.cutscene !== null;

  if (me.map === before.map && (gained.length > 0 || lost.length > 0)) {
    // 컷신·대화에서 물건이 오갈 때만(가방에서 버리기·먹기는 제 동작이 따로 있다)
    if (cutscene || talkingTo) {
      const partner = talkingTo ?? nearestNpc(next, playerId);
      if (gained.length > 0) out.push(...(partner ? exchange(next, partner, playerId, gained) : [{ actor: playerId, motion: 'take' as const, items: gained }]));
      else if (ate.length === 0 && partner) out.push(...exchange(next, playerId, partner, lost));
    }
  }

  // 불에 데어 밀려남 → 깜짝
  if (next.interact.pushes[playerId] && !prev.interact.pushes[playerId]) out.push({ actor: playerId, motion: 'startle' });

  // 대상이 없는 콘텐츠(지워진 NPC)는 버린다
  return out.filter((c) => c.actor === playerId || !!content.npcs[c.actor]);
}
