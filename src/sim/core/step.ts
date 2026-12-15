// 월드 한 틱(순수). 천로역정 1단계 기반: 스토리·대화·사물·가방·이동·전투·문·NPC·동료만 남겼다.
// 우리의 마을의 시계·날씨·농사·건설·상점·관계 등은 걷어냈다(원본은 Jay-0216/blackout).
import type { GameContent, Warp } from '../content/types';
import { SCHEMA_VERSION, type Command, type Player, type WorldState } from './types';
import { TICKS_PER_SECOND } from '../systems/time';
import { npcHolds } from '../systems/companions';
import { applyDialogueCommand } from '../systems/dialogue';
import { movePlayer } from '../systems/movement';
import { spawnNpcs, updateNpcs } from '../systems/npc';
import { createStoryState, storyStep } from '../story/engine';
import { canWalk, createCombat, stepCombat } from '../systems/combat';
import { companionAssistStep } from '../systems/companionAssist';
import { following, partyStep } from '../systems/party';
import { drowseStep, drowseTalk } from '../systems/drowse';
import { applyInventoryCommand, createInventory } from '../systems/inventory';
import { relicsOf } from '../systems/relics';
import { markCleared } from '../systems/encounter';
import { applyInteractCommand, controlPlayers, emptyInteract, reactInteractions, standForCombat } from '../systems/interact';

/** 플레이어 시작 장소(places). 없으면 START_MAP (2.5, 2.5) */
export const PLAYER_SPAWN_PLACE = 'start';
/** 맵을 지정하지 않은 위치의 기본 맵 */
export const START_MAP = 'placeholder';
export function defaultSpawn(content: GameContent): { map: string; x: number; y: number } {
  const p = content.places[PLAYER_SPAWN_PLACE];
  return p ? { map: p.map, x: p.x + 0.5, y: p.y + 0.5 } : { map: START_MAP, x: 2.5, y: 2.5 };
}

export function createWorld(seed: number, content: GameContent, playerId = 'p1', spawn: { x: number; y: number; map?: string } = defaultSpawn(content)): WorldState {
  const players = { [playerId]: { id: playerId, map: spawn.map ?? START_MAP, x: spawn.x, y: spawn.y, dir: 'down' as const, moving: false } };
  const story = createStoryState(content);
  const world: WorldState = {
    schemaVersion: SCHEMA_VERSION,
    seed,
    rngState: seed >>> 0,
    tick: 0,
    paused: false,
    players,
    npcs: {},
    dialogues: {},
    story,
    combat: createCombat(content, players, story),
    inventories: { [playerId]: createInventory(content) },
    interact: emptyInteract(),
  };
  return { ...world, npcs: spawnNpcs(content, npcHolds(world, content)) };
}

/** 문 칸에 들어서면 도착 칸 중심으로 옮긴다. 도착 칸은 문이 아니므로 되돌아가지 않는다. 잠긴 문(need)은 플래그가 켜져야 열린다 */
function enterWarp(p: Player, warps: readonly Warp[], flags: Readonly<Record<string, boolean>>): Player {
  const w = warps.find((v) => v.x === Math.floor(p.x) && v.y === Math.floor(p.y) && (!v.need || flags[v.need]));
  return w ? { ...p, map: w.to.map, x: w.to.x + 0.5, y: w.to.y + 0.5 } : p;
}

function mapPlayers(players: Record<string, Player>, fn: (p: Player) => Player): Record<string, Player> {
  return Object.fromEntries(Object.entries(players).map(([id, p]) => [id, fn(p)]));
}

/**
 * 한 틱 진행. 순수 함수: 입력 state를 변경하지 않고 새 state를 반환한다.
 * DOM/Phaser에 의존하지 않아 Node 서버에서도 그대로 실행 가능.
 */
export function step(prev: WorldState, commands: readonly Command[], content: GameContent): WorldState {
  // 전투 이벤트는 "그 틱에 일어난 일"이다. 지난 틱 것을 먼저 비운다(컷신 틱에 마지막 일격이 다시 재생되지 않게)
  const cleared = prev.combat.events.length > 0 ? { ...prev, combat: { ...prev.combat, events: [] } } : prev;
  // 가방 명령(빠른 음식 지정 포함)은 정지(가방 창) 중에도 처리한다
  const state = commands.reduce((s, c) => applyInventoryCommand(s, c, content), cleared);
  let paused = state.paused;
  for (const c of commands) if (c.type === 'set_paused') paused = c.paused;
  const frozen = paused;

  // 메뉴 정지 중에는 스토리·대화·사물 명령도 무시. 컷신 중에는 이동이 멈춘다
  const story = frozen ? { state, commands, cutscene: false } : storyStep(state, commands, content);
  if (story.cutscene) return { ...story.state, paused };
  const talked = frozen ? state : story.commands.reduce((s, c) => applyInteractCommand(applyDialogueCommand(s, c, content), c, content), story.state);

  if (frozen || Object.keys(talked.dialogues).length > 0) {
    return {
      ...drowseTalk(story.state, talked, content),
      paused,
      players: mapPlayers(talked.players, (p) => ({ ...p, moving: false })),
      combat: { ...talked.combat, events: [] },
      npcs: Object.fromEntries(Object.entries(talked.npcs).map(([id, n]) => [id, { ...n, moving: false }])),
    };
  }

  const inputs = new Map<string, { dx: number; dy: number }>();
  const runs = new Set<string>();
  for (const c of story.commands) {
    if (c.type !== 'move') continue;
    inputs.set(c.playerId, { dx: c.dx, dy: c.dy });
    if (c.run === true) runs.add(c.playerId);
  }

  // 앉아 있으면 전투 키는 일어나기만, 이동 입력도 일어나기만. 밀려나는 중이면 입력을 바꾼다(src/sim/systems/interact.ts)
  const stood = standForCombat(talked, story.commands);
  const ctl = controlPlayers(stood.state, inputs);
  // 걷기 → 전투(구르기·넉백·기절 기상) → 문 순서. 전투 동작 중에는 걷기 입력을 받지 않는다
  const walked = mapPlayers(ctl.state.players, (p) => {
    const i = ctl.inputs.get(p.id) ?? { dx: 0, dy: 0 };
    const map = content.maps[p.map];
    // 이번 틱에 전투 동작을 시작하면 그 틱은 걷지 않는다(구르기 거리 일정)
    const acting = stood.commands.some((c) => c.type === 'combat' && c.playerId === p.id);
    if (!map || acting || !canWalk(ctl.state.combat.players[p.id])) return { ...p, moving: false };
    const relics = relicsOf(stood.state.inventories[p.id], content);
    const run = runs.has(p.id) && !stood.state.interact.pushes[p.id] && !relics.noRun;
    return movePlayer(p, i.dx, i.dy, map.tiles, TICKS_PER_SECOND, run, relics.speed);
  });
  const fought = stepCombat({ ...ctl.state, paused, players: walked }, stood.commands, content, ctl.inputs);
  const players = mapPlayers(fought.players, (p) => enterWarp(p, content.maps[p.map]?.warps ?? [], fought.story.flags));

  // 따라오는 동료는 집·붙잡기 대신 partyStep이 움직인다
  const party = new Set(following(fought, content));
  const npcMoved = { ...fought, tick: talked.tick + 1, players, npcs: updateNpcs(fought.npcs, content, npcHolds(fought, content), (n) => !party.has(n.id)) };
  // 동료 전투 보조: NPC 이동 뒤에 자리를 덮어쓴다(src/sim/systems/companionAssist.ts)
  const moved = drowseStep(companionAssistStep(partyStep(npcMoved, content), content), content, runs);
  return reactInteractions(ctl.state, markCleared(ctl.state, moved), content);
}
