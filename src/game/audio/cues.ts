// 상태 변화·전투 이벤트 → 효과음 키(순수). 게임 코드는 소리를 직접 부르지 않고, 여기서 "무슨 일이 있었나"를 보고 고른다.
// 테스트: tests/audio.cues.test.ts
import type { WorldState } from '../../sim/core/types';
import type { CombatEvent } from '../../sim/systems/combatTypes';
import type { PlayOptions } from './types';

export interface Cue {
  key: string;
  opts?: PlayOptions;
}

/** 소리를 내는 UI 창 열림 상태(씬이 매 프레임 넘긴다) */
export interface UiFlags {
  bag: boolean;
  menu: boolean;
}

/** 플레이어 기준 좌우 위치(-1~1) */
const panFrom = (me: { x: number }, x: number) => Math.max(-1, Math.min(1, (x - me.x) / 8));

/** 한 프레임(여러 틱)의 상태 변화 → 효과음 */
export function worldCues(prev: WorldState | null, next: WorldState, events: readonly CombatEvent[], playerId: string): Cue[] {
  const out: Cue[] = [];
  const me = next.players[playerId];
  if (!me) return out;
  const pm = prev?.players[playerId];
  const cutscene = next.story.cutscene !== null;

  if (prev && pm) {
    // 문: 맵이 바뀜(컷신 순간이동은 빼고)
    if (pm.map !== me.map && !cutscene && prev.story.cutscene === null) out.push({ key: 'door' });
    // 앉기·일어나기
    const wasSeated = !!prev.interact.seated[playerId];
    const seated = !!next.interact.seated[playerId];
    if (!wasSeated && seated) out.push({ key: 'sit' });
    if (wasSeated && !seated) out.push({ key: 'stand' });
    // 분수 물 튀김: 내 말풍선이 새로 생겼고 fx가 splash
    const b = next.interact.bubbles[playerId];
    const pb = prev.interact.bubbles[playerId];
    if (b && b.fx === 'splash' && (!pb || pb.until !== b.until)) out.push({ key: 'fountain_splash' });
    // 모닥불에 데어 밀려남
    if (next.interact.pushes[playerId] && !prev.interact.pushes[playerId]) out.push({ key: 'fire_hot' });
    // 굽기: 내 말풍선이 새로 생겼고 fx가 cook
    if (b && b.fx === 'cook' && (!pb || pb.until !== b.until)) out.push({ key: 'cook' });
    // 대화 넘김: 대화가 열리거나 줄이 바뀜
    const d = next.dialogues[playerId];
    const pd = prev.dialogues[playerId];
    if (d && (!pd || pd.nodeId !== d.nodeId || pd.lineIndex !== d.lineIndex)) out.push({ key: 'dialogue_next' });
    // 컷신 대사 넘김
    const cs = next.story.cutscene;
    const pcs = prev.story.cutscene;
    if (cs && (!pcs || pcs.eventId !== cs.eventId || pcs.index !== cs.index) && pcs) out.push({ key: 'dialogue_next', opts: { volume: 0.7 } });
    // 구르기·돌진(동작이 새로 시작됨)
    const act2 = next.combat.players[playerId]?.action.kind;
    const pact2 = prev.combat.players[playerId]?.action.kind;
    if (act2 === 'roll' && pact2 !== 'roll') out.push({ key: 'roll' });
    if (act2 === 'dash' && pact2 !== 'dash') out.push({ key: 'whoosh', opts: { pitch: 3 } });
  }

  for (const e of events) {
    switch (e.type) {
      case 'swing':
        if (e.playerId === playerId) out.push({ key: 'slash', opts: { variant: e.combo } });
        break;
      case 'hit': {
        if (e.target === 'player') {
          if (e.id === playerId) out.push({ key: 'hurt', opts: { volume: e.heavy ? 1.15 : 1 } });
        } else out.push({ key: 'hit', opts: { variant: e.heavy ? 1 : 0, pan: panFrom(me, e.x) } });
        break;
      }
      case 'perfect_dodge':
        if (e.playerId === playerId) out.push({ key: 'dodge_perfect' });
        break;
      case 'counter':
        if (e.playerId === playerId) out.push({ key: 'counter' });
        break;
      case 'whiff':
        if (e.playerId === playerId) out.push({ key: 'whoosh' });
        break;
      case 'telegraph': {
        const m = next.combat.monsters[e.monsterId];
        if (m && m.map === me.map) out.push({ key: 'telegraph', opts: { pan: panFrom(me, m.x) } });
        break;
      }
      case 'monster_dead': {
        const m = next.combat.monsters[e.monsterId];
        out.push({ key: 'monster_die', opts: m ? { pan: panFrom(me, m.x) } : undefined });
        break;
      }
      case 'phase':
        out.push({ key: 'boss_roar' });
        break;
      case 'eat':
        if (e.playerId === playerId) out.push({ key: 'eat' });
        break;
      case 'down':
        if (e.playerId === playerId) out.push({ key: 'player_down' });
        break;
      case 'denied':
        if (e.playerId === playerId) out.push({ key: 'ui_deny' });
        break;
      case 'wake':
        break;
    }
  }
  return out;
}

/** 창 열고 닫기 */
export function uiCues(prev: UiFlags, next: UiFlags): Cue[] {
  const out: Cue[] = [];
  if (next.bag !== prev.bag) out.push({ key: next.bag ? 'bag_open' : 'bag_close' });
  if (next.menu !== prev.menu) out.push({ key: next.menu ? 'menu_open' : 'menu_close' });
  return out;
}

// ---------------------------------------------------------------- 걸음 소리 바닥재

export type Surface = 'grass' | 'dirt' | 'wood' | 'sand' | 'stone';
export const SURFACES: readonly Surface[] = ['grass', 'dirt', 'wood', 'sand', 'stone'];

/** Tiled 맵에서 필요한 부분만 */
export interface StepMap {
  width: number;
  height: number;
  layers: { name: string; data?: number[] }[];
}

/** 타일 gid → 바닥재 표(surfaces.json의 steps) */
export function surfaceTable(steps: Record<string, number[]>): Map<number, Surface> {
  const t = new Map<number, Surface>();
  for (const s of SURFACES) for (const gid of steps[s] ?? []) t.set(gid, s);
  return t;
}

/**
 * 발 위치의 바닥재. deco 층(선착장 나무판 등)이 바닥재면 그걸, 아니면 ground 층.
 * 모르는 타일이면 실내는 나무, 바깥은 흙으로 친다.
 */
export function surfaceAt(map: StepMap | undefined, table: Map<number, Surface>, x: number, y: number, outdoor: boolean): Surface {
  const fallback: Surface = outdoor ? 'dirt' : 'wood';
  if (!map) return fallback;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return fallback;
  const i = ty * map.width + tx;
  for (const name of ['deco', 'ground']) {
    const gid = map.layers.find((l) => l.name === name)?.data?.[i];
    const s = gid ? table.get(gid) : undefined;
    if (s) return s;
  }
  return fallback;
}

/** 걸음 간격(ms). 걷기 애니메이션 한 바퀴(4프레임 × 120ms)에 두 걸음 */
export const STEP_MS = 240;
