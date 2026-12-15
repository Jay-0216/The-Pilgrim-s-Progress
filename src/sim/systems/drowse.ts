// 마법의 땅 졸음 게이지(6단계). 정해진 맵에서는 가만히 있으면 빨리, 걸으면 천천히 졸음이 차오른다.
// 함께 걷는 동료에게 말을 걸면(이야기를 나누면) 졸음이 가신다. 다 차면 잠들어 그 맵의 깨어나는 자리로 돌아가고
// 플래그 drowse_slept가 켜진다(첫 잠은 스토리 이벤트가 설명한다). 규칙 수치는 데이터(src/content/drowse.json).
import type { GameContent } from '../content/types';
import type { WorldState } from '../core/types';
import { placeCenter } from './npc';
import { joined } from './companions';

export interface DrowseContent {
  /** 졸린 맵 → 이 플래그가 켜지면 더는 졸리지 않다 */
  maps: Record<string, { clearFlag: string }>;
  /** 다 차는 값 */
  max: number;
  /** 한 틱에 오르는 양: 가만히 / 걸음 / 달림 */
  idle: number;
  walk: number;
  run: number;
  /** 동료에게 말을 걸면 줄어드는 양 */
  talkRelief: number;
  /** 정자(장소 이름) 반경 안에서는 오르는 양이 이 배수 */
  traps?: { place: string; radius: number; mul: number }[];
}

export const DROWSE_SLEPT_FLAG = 'drowse_slept';
const RESPAWN = 'respawn';

const active = (state: WorldState, content: GameContent, map: string): boolean => {
  const m = content.drowse?.maps[map];
  return !!m && state.story.flags[m.clearFlag] !== true;
};

/** 졸음 비율(0~1). 졸린 맵이 아니면 null(HUD를 숨긴다) */
export function drowseRatio(state: WorldState, content: GameContent, playerId: string): number | null {
  const p = state.players[playerId];
  if (!p || !content.drowse || !active(state, content, p.map)) return null;
  return Math.min(1, (state.drowse?.[playerId] ?? 0) / content.drowse.max);
}

/**
 * 한 틱. step()이 걷기·전투·문 뒤에 부른다(컷신·대화·정지 틱에는 부르지 않는다).
 * runs: 이번 틱에 달리기 키를 누른 플레이어.
 */
export function drowseStep(state: WorldState, content: GameContent, runs: ReadonlySet<string>): WorldState {
  const def = content.drowse;
  if (!def) return state;
  const levels: Record<string, number> = {};
  let s = state;
  for (const p of Object.values(state.players)) {
    if (!active(state, content, p.map)) continue;
    let v = state.drowse?.[p.id] ?? 0;
    let rate = p.moving ? (runs.has(p.id) ? def.run : def.walk) : def.idle;
    for (const t of def.traps ?? []) {
      const q = content.places[t.place];
      if (q && q.map === p.map && Math.hypot(p.x - q.x - 0.5, p.y - q.y - 0.5) <= t.radius) rate *= t.mul;
    }
    v += rate;
    if (v >= def.max) {
      // 잠듦: 그 맵의 깨어나는 자리로, 게이지는 비운다
      const at = content.places[`${RESPAWN}_${p.map}`] ? placeCenter(content, `${RESPAWN}_${p.map}`) : { map: p.map, x: p.x, y: p.y };
      s = {
        ...s,
        players: { ...s.players, [p.id]: { ...s.players[p.id]!, ...at, moving: false, dir: 'down' } },
        story: { ...s.story, flags: { ...s.story.flags, [DROWSE_SLEPT_FLAG]: true } },
      };
      v = 0;
    }
    levels[p.id] = Math.round(v * 100) / 100;
  }
  if (Object.keys(levels).length === 0) {
    if (!s.drowse) return s;
    const { drowse: _gone, ...rest } = s;
    return rest;
  }
  return { ...s, drowse: levels };
}

/**
 * 동료와 이야기를 시작하면 졸음이 가신다. 대화가 열린 틱(step()이 대화 중이라 일찍 돌아가는 곳)에서 부른다:
 * prev에 없던 대화가 next에 생겼고 그 상대가 함께 걷는 동료면 줄인다.
 */
export function drowseTalk(prev: WorldState, next: WorldState, content: GameContent): WorldState {
  const def = content.drowse;
  if (!def || !next.drowse) return next;
  let levels = next.drowse;
  for (const [pid, d] of Object.entries(next.dialogues)) {
    if (prev.dialogues[pid] || !joined(next, d.npcId) || levels[pid] === undefined) continue;
    levels = { ...levels, [pid]: Math.max(0, levels[pid] - def.talkRelief) };
  }
  return levels === next.drowse ? next : { ...next, drowse: levels };
}

/** drowse.json 검사: 맵·깨어나는 자리·정자 장소·수치 */
export function validateDrowse(content: GameContent): string[] {
  const d = content.drowse;
  if (!d) return [];
  const errors: string[] = [];
  for (const map of Object.keys(d.maps)) {
    if (!content.maps[map]) errors.push(`drowse: 없는 맵 ${map}`);
    if (!content.places[`${RESPAWN}_${map}`]) errors.push(`drowse: ${map}에 깨어나는 자리 ${RESPAWN}_${map} 없음`);
  }
  for (const t of d.traps ?? []) {
    const q = content.places[t.place];
    if (!q) errors.push(`drowse: 없는 정자 장소 ${t.place}`);
    else if (!d.maps[q.map]) errors.push(`drowse: 정자 ${t.place}가 졸린 맵 밖`);
    if (!(t.radius > 0) || !(t.mul > 0)) errors.push(`drowse: 정자 ${t.place} 반경·배수는 0보다 커야`);
  }
  if (!(d.max > 0)) errors.push('drowse: max는 0보다 커야');
  for (const k of ['idle', 'walk', 'run', 'talkRelief'] as const) if (!(d[k] >= 0)) errors.push(`drowse: ${k}는 0 이상`);
  return errors;
}
