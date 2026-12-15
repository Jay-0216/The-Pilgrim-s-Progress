// 전투 시스템 진입점. step()이 이동 다음에 한 번 부른다.
// 순서: 맵 진입 리셋 → 명령 → 플레이어 동작 → 몬스터 → 기절·기상.
import type { GameContent, Spawn } from '../content/types';
import type { StoryState } from '../story/types';
import { storyMatches } from '../story/condition';
import { dynTag } from './encounter';
import type { Command, WorldState } from '../core/types';
import { DOWN_TICKS, FAINT_LOSS_RATIO, PLAYER_MAX_HP, RESPAWN_PLACE } from './combatData';
import type { CombatCtx } from './combatDamage';
import { createMonster, DEATH_TICKS, updateMonster } from './combatMonsters';
import { advancePlayer, applyPlayerInput, createPlayerCombat, idleAction, updateAutoStance } from './combatPlayer';
import type { CombatState, Monster, PlayerCombat } from './combatTypes';
import { placeCenter } from './npc';
import { loseFoodOnFaint } from './food';
import { maxHpFor, monsterMaxHp } from './difficulty';

export { canWalk } from './combatPlayer';
export { DEATH_TICKS } from './combatMonsters';

/** 몬스터 id = 맵#스폰 순번. 저장을 읽을 때 같은 스폰과 다시 짝짓는다 */
export const spawnId = (map: string, index: number) => `${map}#${index}`;

/** 스토리가 아직 이 스폰을 열지 않았는지(단계 after). 스토리가 없는 콘텐츠는 늘 열림 */
export function spawnClosed(s: Spawn, content: GameContent, story: StoryState | undefined): boolean {
  if (!content.story || !story) return false;
  return !!s.after && !storyMatches({ stageAtLeast: s.after }, story, content);
}

/** 닫힌 스폰의 몬스터: 이미 사라진 상태(보이지 않고 아무것도 안 함). 맵에 다시 들어오면 그때 다시 본다 */
function closedMonster(m: Monster): Monster {
  return { ...m, hp: 0, mode: 'dead', t: DEATH_TICKS };
}

/** 콘텐츠의 모든 스폰 지점에 몬스터를 새로 만든다. 스토리가 아직 열지 않은 스폰은 사라진 상태로 */
export function spawnMonsters(content: GameContent, onlyMap?: string, story?: StoryState): Record<string, Monster> {
  const out: Record<string, Monster> = {};
  for (const [map, def] of Object.entries(content.maps)) {
    if (onlyMap !== undefined && map !== onlyMap) continue;
    (def.spawns ?? []).forEach((s, i) => {
      const md = content.monsters?.[s.monster];
      if (!md) return;
      const id = spawnId(map, i);
      const m = createMonster(id, s.monster, map, s.x + 0.5, s.y + 0.5, maxHpFor(md, map));
      out[id] = spawnClosed(s, content, story) ? closedMonster(m) : m;
    });
  }
  return out;
}

export function createCombat(content: GameContent, players: WorldState['players'], story?: StoryState): CombatState {
  return {
    players: Object.fromEntries(Object.values(players).map((p) => [p.id, createPlayerCombat(p.map)])),
    monsters: spawnMonsters(content, undefined, story),
    events: [],
  };
}

/**
 * 저장을 읽을 때 지금 콘텐츠와 맞춘다: 플레이어 전투 상태 채우기,
 * 없어진 스폰·종류의 몬스터 제거, 새 스폰 배치.
 */
export function reconcileCombat(state: WorldState, content: GameContent): { combat: CombatState; notes: string[] } {
  const notes: string[] = [];
  const fresh = spawnMonsters(content, undefined, state.story);
  const monsters: Record<string, Monster> = {};
  for (const [id, m] of Object.entries(fresh)) {
    const saved = state.combat.monsters[id];
    // 지도가 바뀌어 자리가 달라진 스폰은 새 자리로
    if (saved && saved.kind === m.kind && saved.spawnX === m.spawnX && saved.spawnY === m.spawnY) monsters[id] = { ...saved, hp: Math.min(saved.hp, monsterMaxHp(content, m)) };
    else {
      monsters[id] = m;
      if (saved) notes.push(`몬스터 ${id} 종류·자리 바뀜`);
    }
  }
  for (const [id, m] of Object.entries(state.combat.monsters)) {
    if (fresh[id]) continue;
    // 스토리가 부른 몬스터(보스 등)는 종류가 남아 있으면 그대로
    if (dynTag(id) !== null && content.monsters?.[m.kind]) monsters[id] = m;
    else notes.push(`몬스터 ${id} 제거(스폰 없음)`);
  }
  const players: Record<string, PlayerCombat> = {};
  for (const p of Object.values(state.players)) {
    const saved = state.combat.players[p.id];
    if (saved) players[p.id] = saved;
    else {
      players[p.id] = createPlayerCombat(p.map);
      notes.push(`${p.id} 전투 상태 새로 만듦`);
    }
  }
  return { combat: { players, monsters, events: [] }, notes };
}

/** 맵을 다시 들어오면 그 맵 스폰 몬스터를 처음 상태로(죽은 것도 부활, 스토리가 닫은 스폰은 사라진 채). 스토리가 부른 몬스터는 그대로 */
function resetMap(ctx: CombatCtx, map: string, story: StoryState): void {
  const fresh = spawnMonsters(ctx.content, map, story);
  for (const [id, m] of Object.entries(fresh)) ctx.combat.monsters[id] = m;
}

/** 쓰러진 뒤: 깨어나는 장소(없으면 그 자리), 체력 회복, 회복 아이템 일부 잃음, 몬스터 재배치 */
function wake(state: WorldState, ctx: CombatCtx, playerId: string): WorldState {
  const pc = ctx.combat.players[playerId]!;
  const p = ctx.players[playerId]!;
  // 그 맵의 깨어나는 자리(respawn_<맵>)가 먼저, 없으면 공통 respawn, 그것도 없으면 그 자리
  const local = `${RESPAWN_PLACE}_${p.map}`;
  const at = ctx.content.places[local] ? local : ctx.content.places[RESPAWN_PLACE] ? RESPAWN_PLACE : null;
  const place = at ? placeCenter(ctx.content, at) : { map: p.map, x: p.x, y: p.y };
  const inv = ctx.inventories[playerId];
  const { inv: kept, lost } = inv ? loseFoodOnFaint(inv, FAINT_LOSS_RATIO, ctx.content) : { inv, lost: [] };
  if (kept) ctx.inventories[playerId] = kept;
  ctx.players[playerId] = { ...p, ...place, dir: 'down', moving: false };
  ctx.combat.players[playerId] = {
    ...pc,
    hp: pc.maxHp,
    action: idleAction(),
    invuln: 0,
    cooldowns: { roll: 0, dash: 0, counter: 0 },
    comboWindow: 0,
    nextCombo: 1,
    knock: { vx: 0, vy: 0, ticks: 0 },
    lastMap: place.map,
  };
  // 스토리가 부른 무리(보스 등)는 그대로 두고 스폰 몬스터만 새로 깐다
  const called = Object.fromEntries(Object.entries(ctx.combat.monsters).filter(([id]) => dynTag(id) !== null));
  ctx.combat.monsters = { ...spawnMonsters(ctx.content, undefined, state.story), ...called };
  ctx.events.push({ type: 'wake', playerId, lost });
  return { ...state, dialogues: {} };
}

/**
 * 전투 한 틱. 이동이 끝난 state를 받아 플레이어 위치(구르기·넉백)·전투 상태를 바꾼 새 state를 돌려준다.
 * moves: 이번 틱의 이동 입력(구르기 방향).
 */
export function stepCombat(
  state: WorldState,
  commands: readonly Command[],
  content: GameContent,
  moves: ReadonlyMap<string, { dx: number; dy: number }>,
): WorldState {
  // 이 틱 전용 깊은 복사(작은 상태라 비용이 낮다). 아래 함수들은 ctx를 직접 바꾼다.
  // (structuredClone은 DOM API라 쓰지 않는다. JSON 왕복은 직렬화 가능성도 함께 보장)
  const combat = JSON.parse(JSON.stringify({ ...state.combat, events: [] })) as CombatState;
  const ctx: CombatCtx = { content, players: { ...state.players }, combat, inventories: { ...state.inventories }, events: combat.events, rng: state.rngState };

  for (const p of Object.values(ctx.players)) {
    const pc = (combat.players[p.id] ??= createPlayerCombat(p.map));
    if (pc.lastMap !== p.map) {
      resetMap(ctx, p.map, state.story);
      pc.lastMap = p.map;
    }
  }

  for (const id of Object.keys(ctx.players)) updateAutoStance(ctx, id);

  for (const c of commands) {
    if (c.type === 'combat') applyPlayerInput(ctx, c.playerId, { action: c.action, aim: c.aim, move: moves.get(c.playerId) ?? { dx: 0, dy: 0 } });
    if (c.type === 'dev_unlock_skills') {
      const pc = combat.players[c.playerId];
      if (pc) pc.unlocked = { dash: true, counter: true };
    }
  }

  for (const id of Object.keys(ctx.players)) advancePlayer(ctx, id);

  // 몬스터는 플레이어가 있는 맵에서만 움직인다
  const active = new Set(Object.values(ctx.players).map((p) => p.map));
  for (const m of Object.values(combat.monsters)) if (active.has(m.map)) updateMonster(ctx, m);

  let next: WorldState = { ...state, rngState: ctx.rng };
  for (const [id, pc] of Object.entries(combat.players)) {
    if (pc.action.kind !== 'down' || pc.action.t < DOWN_TICKS) continue;
    next = wake(next, ctx, id);
  }
  // 가방이 그대로면 같은 객체를 돌려준다(먹기·기절 손실이 없는 틱에 다른 시스템의 "안 바뀜" 비교가 깨지지 않게)
  const invChanged = Object.keys(ctx.inventories).some((k) => ctx.inventories[k] !== state.inventories[k]);
  return { ...next, players: ctx.players, combat, inventories: invChanged ? ctx.inventories : state.inventories };
}

/** 렌더: 죽은 몬스터를 아직 그려야 하는지(사라지는 연출 중) */
export function monsterVisible(m: Monster): boolean {
  return m.mode !== 'dead' || m.t < DEATH_TICKS;
}

export { PLAYER_MAX_HP };
