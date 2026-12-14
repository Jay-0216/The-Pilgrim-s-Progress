import { FOLLOW_PLACE } from '../sim/systems/party';
import type { GameContent } from '../sim/content/types';
import { createWorld } from '../sim/core/step';
import type { WorldState } from '../sim/core/types';
import { spawnNpcs } from '../sim/systems/npc';
import { reconcileCombat } from '../sim/systems/combat';
import { standable } from '../sim/systems/collision';
import { reconcileInteract } from '../sim/systems/interact';
import { npcHolds } from '../sim/systems/companions';
import { migrateState } from './migrate';
import { LEGACY_SAVE_FORMAT, LEGACY_SAVE_MESSAGE, SAVE_FORMAT, SaveError, type ParseResult, type SaveEnvelope, type WorldMeta } from './types';
import { validateWorldState } from './validate';

/** 가져오기 파일 상한. 지금 저장 크기는 수 KB */
export const MAX_SAVE_BYTES = 5 * 1024 * 1024;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * 저장본 만들기. JSON 왕복으로 깊은 복사하면서 직렬화 가능성을 보장한다.
 * paused는 메뉴를 연 순간의 세션 상태라 저장하지 않는다.
 */
export function createEnvelope(world: WorldMeta, state: WorldState, now: Date): SaveEnvelope {
  const copy = JSON.parse(JSON.stringify(state)) as WorldState;
  return { format: SAVE_FORMAT, savedAt: now.toISOString(), world: { id: world.id, name: world.name }, state: { ...copy, paused: false } };
}

export function parseSaveText(text: string, content: GameContent, playerId: string): ParseResult {
  if (text.length > MAX_SAVE_BYTES) return { ok: false, code: 'too_large', message: '파일이 너무 커(최대 5MB). 이 게임의 저장 파일이 맞는지 확인해 줘.' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, code: 'not_json', message: 'JSON 파일이 아니거나 내용이 깨졌어.' };
  }
  return parseSaveData(raw, content, playerId);
}

/** 봉투 확인 → 순차 마이그레이션 → 검증 → 콘텐츠와 맞추기. 입력은 바꾸지 않는다. */
export function parseSaveData(raw: unknown, content: GameContent, playerId: string): ParseResult {
  // 우리의 마을 저장: 깨진 파일이 아니라 "다른 게임 저장"(이어갈 수 없음, 지우지 않음)
  if (isObj(raw) && raw.format === LEGACY_SAVE_FORMAT) return { ok: false, code: 'legacy_save', message: LEGACY_SAVE_MESSAGE };
  if (!isObj(raw) || raw.format !== SAVE_FORMAT || !isObj(raw.state)) {
    return { ok: false, code: 'not_save', message: '이 게임의 저장 파일이 아니야.' };
  }
  try {
    const { from, state } = migrateState(raw.state);
    const errors = validateWorldState(state);
    if (errors.length > 0) throw new SaveError('corrupt', `저장 데이터가 손상됐어 (${errors[0]}${errors.length > 1 ? ` 외 ${errors.length - 1}건` : ''}).`);
    const fixed = reconcileWithContent(state as unknown as WorldState, content, playerId);
    const world = isObj(raw.world) && typeof raw.world.id === 'string' && typeof raw.world.name === 'string' ? { id: raw.world.id, name: raw.world.name } : { id: '', name: '' };
    const savedAt = typeof raw.savedAt === 'string' ? raw.savedAt : '';
    return { ok: true, envelope: { format: SAVE_FORMAT, savedAt, world, state: fixed.state }, fromVersion: from, notes: fixed.notes };
  } catch (e) {
    if (e instanceof SaveError) return { ok: false, code: e.code, message: e.message };
    return { ok: false, code: 'corrupt', message: '저장 데이터를 읽는 중 문제가 생겼어.' };
  }
}

/** 없어진 아이템은 빼고, 가방이 없는 플레이어에게는 빈 가방을 준다 */
function reconcileInventories(state: WorldState, content: GameContent, notes: string[]): WorldState['inventories'] {
  const out: WorldState['inventories'] = {};
  for (const pid of Object.keys(state.players)) {
    const inv = state.inventories[pid];
    if (!inv) {
      notes.push(`${pid}에게 빈 가방을 줌`);
      out[pid] = { items: [] };
      continue;
    }
    const gone = inv.items.filter((i) => !content.items[i.id]);
    for (const i of gone) notes.push(`${pid}의 아이템 ${i.id} x${i.count} 제거(콘텐츠에 없음)`);
    let next = gone.length === 0 ? inv : { ...inv, items: inv.items.filter((i) => content.items[i.id]) };
    if (next.quickFood !== undefined && content.items[next.quickFood]?.category !== 'food') {
      notes.push(`${pid}의 빠른 음식 ${next.quickFood} 해제(음식이 아님)`);
      const { quickFood: _, ...rest } = next;
      next = rest;
    }
    out[pid] = next;
  }
  return out;
}

/** 그 자리에 설 수 없음(맵 밖·벽·기물 충돌 상자). 정밀 충돌 기준 */
function blockedAt(content: GameContent, mapId: string, x: number, y: number): boolean {
  const map = content.maps[mapId]?.tiles;
  return !map || !standable(map, x, y);
}

/**
 * 저장 시점과 지금 콘텐츠(맵·NPC·대사)가 다를 수 있으니 실행 가능한 상태로 맞춘다.
 * 없어진 NPC 제거, 새 NPC 배치, 끊긴 대화 닫기, 막힌 곳의 플레이어를 시작 위치로.
 */
function reconcileWithContent(state: WorldState, content: GameContent, playerId: string): { state: WorldState; notes: string[] } {
  const notes: string[] = [];
  const player = state.players[playerId];
  if (!player) throw new SaveError('corrupt', '저장 데이터에 플레이어 정보가 없어.');

  const land = content;
  const spawned = spawnNpcs(content, npcHolds(state, content));
  const npcs = Object.fromEntries(
    Object.keys(content.npcs).map((id) => {
      const saved = state.npcs[id];
      if (!saved) notes.push(`NPC ${id} 새로 배치`);
      // 맵이 바뀌어 벽 속이거나 장소가 사라졌으면 집 장소로 다시 배치
      else if (
        blockedAt(land, saved.map, saved.x, saved.y) ||
        // 따라오는 동료(@follow)의 자리는 지도 장소가 아니다: 저장한 자리 그대로
        (saved.place !== FOLLOW_PLACE && !content.places[saved.place]) ||
        saved.path.some((s) => s.map !== undefined && !content.maps[s.map])
      )
        notes.push(`NPC ${id} 집 장소로 옮김(맵 변경)`);
      else return [id, saved];
      return [id, spawned[id]!];
    }),
  );
  for (const id of Object.keys(state.npcs)) if (!content.npcs[id]) notes.push(`NPC ${id} 제거(콘텐츠에 없음)`);

  const dialogues = Object.fromEntries(
    Object.entries(state.dialogues).filter(([pid, d]) => {
      const node = content.npcs[d.npcId]?.nodes[d.nodeId];
      const valid = node !== undefined && d.lineIndex < node.lines.length && npcs[d.npcId] !== undefined && state.players[pid] !== undefined;
      if (!valid) notes.push(`${pid}의 대화(${d.npcId}/${d.nodeId}) 닫음`);
      return valid;
    }),
  );

  // 앉은 자리(의자 위)는 충돌 상자 안이므로 위치 검사 전에 의자부터 확인한다
  const seatFix = reconcileInteract(state, land);
  notes.push(...seatFix.notes);
  const seated = seatFix.state.interact.seated[playerId] !== undefined;
  let players = seatFix.state.players;
  if (!seated && blockedAt(land, player.map, players[playerId]!.x, players[playerId]!.y)) {
    const start = createWorld(state.seed, content, playerId).players[playerId]!;
    players = { ...players, [playerId]: { ...player, map: start.map, x: start.x, y: start.y } };
    notes.push('플레이어를 시작 위치로 옮김(맵 밖·벽)');
  }

  // 진행 중이던 컷신의 이벤트·위치가 지금 콘텐츠에 없으면 컷신을 닫는다(실행 기록은 남긴다)
  let story = state.story;
  const cs = story.cutscene;
  if (cs && (!content.story?.events[cs.eventId]?.actions[cs.index] || !state.players[cs.playerId])) {
    story = { ...story, cutscene: null };
    notes.push(`컷신(${cs.eventId}) 닫음(콘텐츠에 없음)`);
  }

  const combat = reconcileCombat({ ...seatFix.state, players }, content);
  notes.push(...combat.notes);
  return {
    state: {
      ...seatFix.state,
      npcs,
      dialogues,
      players,
      story,
      combat: combat.combat,
      inventories: reconcileInventories(state, content, notes),
    },
    notes,
  };
}
