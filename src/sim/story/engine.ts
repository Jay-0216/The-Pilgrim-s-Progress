import type { GameContent } from '../content/types';
import type { Command, Npc, WorldState } from '../core/types';
import { canTalk, markTalked } from '../systems/dialogue';
import { findRoute } from '../systems/path';
import { moveNpc } from '../systems/schedule';
import { placeCenter } from '../systems/npc';
import { TICKS_PER_SECOND } from '../systems/time';
import { codexFlag, storyMatches } from './condition';
import { validateHeroName } from './heroName';
import { CAMERA_PLAYER, type Cutscene, type CutsceneAction, type EventTrigger, type StoryEventDef, type StoryState } from './types';
import { gainItems } from '../systems/inventory';
import { despawn, spawnAt } from '../systems/encounter';
import { say } from '../systems/interact';

/** 컷신이 옮긴 NPC 표시. 컷신이 끝나면 집(home)으로 돌아간다(붙잡기 holds가 없으면) */
export const CUTSCENE_PLACE = '@cutscene';
/** hold 액션의 place가 이 값이면 지금 자리에 붙잡는다 */
export const HOLD_HERE_PLACE = '@here';
/** 즉시 액션이 끝없이 이어지는 콘텐츠 실수를 막는 한 틱 처리 상한 */
const MAX_ACTIONS_PER_TICK = 64;
/** meet 트리거 기본 반경(타일) */
const MEET_RADIUS = 3;
const TICK_MS = 1000 / TICKS_PER_SECOND;

export function createStoryState(content: GameContent): StoryState {
  return { stage: content.story?.stages[0] ?? 'start', flags: {}, done: [], heroName: content.story?.hero ?? null, cutscene: null, holds: {} };
}

const msToTicks = (ms: number) => Math.max(0, Math.round(ms / TICK_MS));

/** 장소 칸 중심(맵 포함) */
const center = placeCenter;

function setStory(state: WorldState, story: Partial<StoryState>): WorldState {
  return { ...state, story: { ...state.story, ...story } };
}
function setCutscene(state: WorldState, cutscene: Partial<Cutscene> | null): WorldState {
  return setStory(state, { cutscene: cutscene && state.story.cutscene ? { ...state.story.cutscene, ...cutscene } : null });
}
function setNpc(state: WorldState, id: string, patch: Partial<Npc>): WorldState {
  return { ...state, npcs: { ...state.npcs, [id]: { ...state.npcs[id]!, ...patch } } };
}

/**
 * 컷신이 NPC를 옮기면 그 NPC의 싸움 돕기를 끝낸다. 돕기가 끝날 때 자기가 기억한 자리로 되돌려 놓기 때문에
 * (companionAssist), 그대로 두면 싸움 직후 컷신이 옮긴 자리(감옥 등)를 덮어쓴다.
 */
function endAssist(state: WorldState, id: string): WorldState {
  const a = state.combat.assist?.[id];
  if (!a?.active) return state;
  const monsters = Object.fromEntries(
    Object.entries(state.combat.monsters).map(([mid, m]) => {
      if (m.lure !== undefined && a.lure === mid) {
        const { lure: _l, ...rest } = m;
        return [mid, rest];
      }
      return [mid, m];
    }),
  );
  const done = { ...a, active: false, lure: null, toss: null, flee: 0 };
  return { ...state, combat: { ...state.combat, monsters, assist: { ...state.combat.assist, [id]: done } } };
}

function triggerMatches(t: EventTrigger, state: WorldState, content: GameContent): boolean {
  return (
    storyMatches(t, state.story, content) &&
    (t.lacksItem === undefined || !lacksNothing(state, t.lacksItem)) &&
    (t.hasItem === undefined || lacksNothing(state, t.hasItem))
  );
}

/** 주인공 가방에 그 아이템이 있는지 */
function lacksNothing(state: WorldState, item: string): boolean {
  const pid = Object.keys(state.players).sort()[0];
  return !!pid && (state.inventories[pid]?.items.some((i) => i.id === item) ?? false);
}

/** 아직 실행하지 않았고 조건이 맞는 이벤트(우선순위 높은 순, 동률이면 id 순) */
function candidates(state: WorldState, content: GameContent, on: EventTrigger['on']): StoryEventDef[] {
  const events = Object.values(content.story?.events ?? {});
  return events
    .filter((e) => e.trigger.on === on && !state.story.done.includes(e.id) && triggerMatches(e.trigger, state, content))
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function startEvent(state: WorldState, event: StoryEventDef, playerId: string): WorldState {
  const cutscene: Cutscene = { eventId: event.id, index: 0, timer: -1, playerId, screen: 'clear' };
  return setStory(state, { cutscene, done: event.repeat ? state.story.done : [...state.story.done, event.id] });
}

function heroId(state: WorldState): string | undefined {
  return Object.keys(state.players).sort()[0];
}

/** 두 점을 보는 방향(가로·세로 중 먼 쪽) */
function facing(from: { x: number; y: number }, to: { x: number; y: number }): Npc['dir'] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
}

/** 길 위의 동료(companions.meet)에게 반경 안으로 다가가면 말을 걸지 않아도 만남 컷신이 시작된다. 서로 마주 본다 */
function meetTrigger(state: WorldState, content: GameContent, playerId: string): WorldState | null {
  const meet = content.companions?.meet;
  if (!meet) return null;
  const p = state.players[playerId]!;
  const event = candidates(state, content, 'meet').find((e) => {
    const id = e.trigger.npc!;
    const npc = state.npcs[id];
    return !!npc && npc.map === p.map && Math.hypot(p.x - npc.x, p.y - npc.y) <= (meet[id]?.radius ?? MEET_RADIUS);
  });
  if (!event) return null;
  const id = event.trigger.npc!;
  const npc = state.npcs[id]!;
  const turned = setNpc(state, id, { dir: facing(npc, p), moving: false });
  return startEvent({ ...turned, players: { ...turned.players, [playerId]: { ...p, dir: facing(p, npc), moving: false } } }, event, playerId);
}

function autoTrigger(state: WorldState, content: GameContent): WorldState {
  const playerId = heroId(state);
  if (!playerId) return state;
  const auto = candidates(state, content, 'auto')[0];
  if (auto) return startEvent(state, auto, playerId);
  const met = meetTrigger(state, content, playerId);
  if (met) return met;
  const p = state.players[playerId]!;
  const enter = candidates(state, content, 'enter').find((e) => {
    const c = center(content, e.trigger.place!);
    return p.map === c.map && Math.hypot(p.x - c.x, p.y - c.y) <= (e.trigger.radius ?? 1);
  });
  return enter ? startEvent(state, enter, playerId) : state;
}

/** 즉시 끝나는 액션의 효과. 시간이 걸리는 액션이면 null */
function applyInstant(state: WorldState, a: CutsceneAction, content: GameContent, skipping: boolean): WorldState | null {
  const cs = state.story.cutscene!;
  switch (a.type) {
    case 'set_flag':
      return setStory(state, { flags: { ...state.story.flags, [a.flag]: a.value ?? true } });
    case 'set_stage':
      return setStory(state, { stage: a.stage });
    case 'music': {
      // auto는 요청 해제(필드를 지워 옛 저장과 같은 모양으로)
      const { music: _old, ...rest } = state.story;
      return { ...state, story: a.key === 'auto' ? rest : { ...rest, music: a.key } };
    }
    case 'npc_face':
      return setNpc(state, a.npc, { dir: a.dir, moving: false });
    case 'npc_warp':
      return setNpc(endAssist(state, a.npc), a.npc, { ...center(content, a.to), path: [], moving: false, place: CUTSCENE_PLACE, ...(a.dir ? { dir: a.dir } : {}) });
    case 'player_warp': {
      const p = state.players[cs.playerId]!;
      return { ...state, players: { ...state.players, [p.id]: { ...p, ...center(content, a.to), moving: false, ...(a.dir ? { dir: a.dir } : {}) } } };
    }
    case 'player_face': {
      const p = state.players[cs.playerId]!;
      return { ...state, players: { ...state.players, [p.id]: { ...p, dir: a.dir } } };
    }
    case 'give_item': {
      const inv = state.inventories[cs.playerId];
      return inv ? { ...state, inventories: { ...state.inventories, [cs.playerId]: gainItems(inv, a.item, a.count, content) } } : state;
    }
    case 'take_item': {
      const inv = state.inventories[cs.playerId];
      if (!inv) return state;
      const have = inv.items.find((i) => i.id === a.item)?.count ?? 0;
      const left = have - Math.min(have, a.count);
      const items = left === 0 ? inv.items.filter((i) => i.id !== a.item) : inv.items.map((i) => (i.id === a.item ? { ...i, count: left } : i));
      return { ...state, inventories: { ...state.inventories, [cs.playerId]: { ...inv, items } } };
    }
    case 'unlock_skill': {
      const pc = state.combat.players[cs.playerId];
      if (!pc) return state;
      return { ...state, combat: { ...state.combat, players: { ...state.combat.players, [cs.playerId]: { ...pc, unlocked: { ...pc.unlocked, [a.skill]: true } } } } };
    }
    case 'spawn':
      return spawnAt(state, content, a.monster, a.place, a.tag).state;
    case 'despawn':
      return despawn(state, a.tag);
    case 'heal': {
      const pc = state.combat.players[cs.playerId];
      return pc ? { ...state, combat: { ...state.combat, players: { ...state.combat.players, [cs.playerId]: { ...pc, hp: pc.maxHp } } } } : state;
    }
    case 'hold': {
      const place = a.place === HOLD_HERE_PLACE ? CUTSCENE_PLACE : a.place;
      return setStory(state, { holds: { ...state.story.holds, [a.npc]: place } });
    }
    case 'release': {
      const holds = { ...state.story.holds };
      if (a.npc) delete holds[a.npc];
      return setStory(state, { holds: a.npc ? holds : {} });
    }
    case 'run':
      // runCutscene·skipCutscene이 직접 처리한다(다른 이벤트로 갈아탐)
      return state;
    case 'pose': {
      const { [a.who]: _old, ...rest } = cs.poses ?? {};
      const poses = a.pose === 'stand' ? rest : { ...rest, [a.who]: a.pose };
      const { poses: _p, ...bare } = cs;
      // 다 일어서면 필드를 지워 옛 저장과 같은 모양으로
      return setStory(state, { cutscene: Object.keys(poses).length > 0 ? { ...bare, poses } : bare });
    }
    case 'codex':
      return setStory(state, { flags: { ...state.story.flags, [codexFlag(a.id)]: true } });
    case 'choice':
      // 건너뛰기는 첫 대답으로(반응 대사는 생략). 이미 고른 뒤(반응 대사 중)면 효과를 또 주지 않는다
      return skipping ? (cs.picked === undefined ? pickOption(state, a, 0) : state) : null;
    case 'name_card':
    case 'fx':
      return skipping || a.ms === 0 ? state : null;
    case 'camera': {
      // 주인공으로 돌아가면 필드를 지운다(옛 저장과 같은 모양)
      const { focus: _old, ...rest } = cs;
      const moved = setStory(state, { cutscene: a.to === CAMERA_PLAYER ? rest : { ...rest, focus: a.to } });
      return skipping || a.ms === 0 ? moved : null;
    }
    case 'npc_move': {
      const npc = state.npcs[a.npc]!;
      const to = center(content, a.to);
      const path = skipping ? [] : findRoute(content, npc, to);
      // 건너뛰기이거나 길이 없으면 바로 도착
      const arrived = path.length === 0 ? { ...to } : {};
      const moved = setNpc(state, a.npc, { ...arrived, path, place: CUTSCENE_PLACE, moving: false });
      return a.wait && path.length > 0 ? null : moved;
    }
    case 'fade':
      return skipping || a.ms === 0 ? setCutscene(state, { screen: a.to }) : null;
    case 'wait':
      return skipping || a.ms === 0 ? state : null;
    case 'ask_name':
      return state.story.heroName !== null ? state : null;
    case 'say': {
      // NPC가 주인공에게 말했으면 만난 것으로 기록(대사를 건너뛰어도 같다)
      const met = state.npcs[a.speaker] ? markTalked(state, a.speaker, cs.playerId) : state;
      return skipping ? met : null;
    }
    case 'narrate':
    case 'play':
      return skipping ? state : null;
  }
}

/** 지금 컷신을 끝내고 다른 이벤트를 처음부터(실행 기록에 넣는다). 없는 이벤트면 컷신만 끝낸다 */
function chainEvent(state: WorldState, content: GameContent, eventId: string): WorldState {
  const cs = state.story.cutscene!;
  const event = content.story?.events[eventId];
  const ended = setCutscene(state, null);
  if (!event) return ended;
  const done = ended.story.done.includes(event.id) ? ended.story.done : [...ended.story.done, event.id];
  return setStory(ended, { cutscene: { eventId: event.id, index: 0, timer: -1, playerId: cs.playerId, screen: cs.screen }, done });
}

function next(state: WorldState): WorldState {
  const { picked: _p, line: _l, ...cs } = state.story.cutscene!;
  return setStory(state, { cutscene: { ...cs, index: cs.index + 1, timer: -1 } });
}

/** 대답 고르기: 고른 대답의 플래그를 켠다(반응 대사는 보여 주는 쪽이 따로 넘긴다) */
function pickOption(state: WorldState, a: Extract<CutsceneAction, { type: 'choice' }>, index: number): WorldState {
  const o = a.options[index]!;
  return o.flag ? setStory(state, { flags: { ...state.story.flags, [o.flag]: true } }) : state;
}

/**
 * 진행 중인 컷신을 한 틱 실행. 즉시 액션은 이어서 처리하고,
 * 시간이 걸리는 액션에서 멈춘다. 이벤트가 끝나면 cutscene을 비운다.
 */
function runCutscene(state: WorldState, content: GameContent): WorldState {
  let s = state;
  for (let guard = 0; guard < MAX_ACTIONS_PER_TICK; guard++) {
    const cs = s.story.cutscene;
    if (!cs) return s;
    const actions = content.story?.events[cs.eventId]?.actions ?? [];
    const a = actions[cs.index];
    if (!a) return setCutscene(s, null);

    if (cs.timer >= 0) {
      // 시간 액션 진행 중
      if (a.type === 'npc_move') {
        if (s.npcs[a.npc]!.path.length > 0) return s;
      } else if (cs.timer > 1) {
        return setCutscene(s, { timer: cs.timer - 1 });
      }
      s = next(s);
      continue;
    }

    // 조건이 안 맞는 액션은 건너뛴다(앞 밤에 고른 대답에 따라 나오는 대사)
    if (a.when && !storyMatches(a.when, s.story, content)) {
      s = next(s);
      continue;
    }
    if (a.type === 'run') {
      s = chainEvent(s, content, a.event);
      continue;
    }
    const done = applyInstant(s, a, content, false);
    if (done) {
      s = next(done);
      continue;
    }
    // 시간이 걸리는 액션 시작
    if (a.type === 'npc_move') {
      const npc = s.npcs[a.npc]!;
      const to = center(content, a.to);
      s = setNpc(s, a.npc, { path: findRoute(content, npc, to), place: CUTSCENE_PLACE });
      return setCutscene(s, { timer: 0 });
    }
    if (a.type === 'say' && s.npcs[a.speaker]) s = markTalked(s, a.speaker, s.story.cutscene!.playerId);
    if (a.type === 'fade') s = setCutscene(s, { screen: a.to });
    if (a.type === 'camera') s = applyInstant(s, a, content, true)!;
    if (a.type === 'fade' || a.type === 'wait' || a.type === 'name_card' || a.type === 'fx' || a.type === 'camera') return setCutscene(s, { timer: msToTicks(a.ms) });
    return s; // say·narrate·play·ask_name·choice: 명령을 기다린다
  }
  return s;
}

function skipCutscene(state: WorldState, content: GameContent): WorldState {
  let s = state;
  for (;;) {
    const cs = s.story.cutscene;
    if (!cs) return s;
    const a = content.story?.events[cs.eventId]?.actions[cs.index];
    if (!a) return setCutscene(s, null);
    if (a.type === 'ask_name' && s.story.heroName === null) return setCutscene(s, { timer: -1 });
    if (a.when && !storyMatches(a.when, s.story, content)) {
      s = next(s);
      continue;
    }
    if (a.type === 'run') {
      s = chainEvent(s, content, a.event);
      continue;
    }
    s = next(applyInstant(setCutscene(s, { timer: -1 }), a, content, true)!);
  }
}

function currentAction(state: WorldState, content: GameContent): CutsceneAction | undefined {
  const cs = state.story.cutscene;
  return cs ? content.story?.events[cs.eventId]?.actions[cs.index] : undefined;
}

function applyCommand(state: WorldState, c: Command, content: GameContent): WorldState {
  const cs = state.story.cutscene;
  if (!cs) return state;
  const a = currentAction(state, content);
  if (c.type === 'cutscene_advance') {
    if (c.eventId !== cs.eventId || c.index !== cs.index) return state;
    // 대답을 고른 뒤 반응 대사: 한 줄씩 넘기고 끝나면 다음 액션
    if (a?.type === 'choice') {
      const lines = cs.picked === undefined ? 0 : a.options[cs.picked]!.reply.length;
      if (cs.picked === undefined) return state;
      return (cs.line ?? 0) + 1 >= lines ? next(state) : setCutscene(state, { line: (cs.line ?? 0) + 1 });
    }
    const waiting = a?.type === 'say' || a?.type === 'narrate' || a?.type === 'play';
    return waiting ? next(state) : state;
  }
  if (c.type === 'cutscene_choose') {
    if (a?.type !== 'choice' || c.eventId !== cs.eventId || c.index !== cs.index || c.playerId !== cs.playerId || cs.picked !== undefined) return state;
    if (!Number.isInteger(c.option) || !a.options[c.option]) return state;
    const picked = pickOption(state, a, c.option);
    return a.options[c.option]!.reply.length === 0 ? next(picked) : setCutscene(picked, { picked: c.option, line: 0 });
  }
  if (c.type === 'cutscene_skip') return c.eventId === cs.eventId ? skipCutscene(state, content) : state;
  if (c.type === 'set_hero_name' && a?.type === 'ask_name' && state.story.heroName === null) {
    const r = validateHeroName(c.name);
    return r.ok ? next(setStory(state, { heroName: r.name })) : state;
  }
  return state;
}

/** talk 명령 중 컷신으로 바뀐 것 */
function talkTrigger(state: WorldState, c: Command, content: GameContent): WorldState | null {
  if (c.type !== 'talk' || state.story.cutscene || state.dialogues[c.playerId]) return null;
  if (!canTalk(state, c.playerId, c.npcId)) return null;
  const event = candidates(state, content, 'talk').find((e) => e.trigger.npc === c.npcId);
  if (!event) return null;
  const p = state.players[c.playerId]!;
  const npc = state.npcs[c.npcId]!;
  const dx = p.x - npc.x;
  const dy = p.y - npc.y;
  const dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
  return startEvent(setNpc(state, c.npcId, { dir, moving: false }), event, c.playerId);
}

/** use_item 명령 중 컷신으로 바뀐 것(망원경·열쇠 같은 쓰는 물건). 물건이 가방에 있어야 한다 */
function useTrigger(state: WorldState, c: Command, content: GameContent): WorldState | null {
  if (c.type !== 'use_item' || state.story.cutscene || state.dialogues[c.playerId]) return null;
  const def = content.items[c.itemId];
  const p = state.players[c.playerId];
  if (!def?.usable || !p || !(state.inventories[c.playerId]?.items.some((i) => i.id === c.itemId) ?? false)) return null;
  const event = candidates(state, content, 'use').find((e) => {
    if (e.trigger.item !== c.itemId) return false;
    if (e.trigger.place === undefined) return true;
    const at = content.places[e.trigger.place];
    return !!at && at.map === p.map && Math.hypot(at.x + 0.5 - p.x, at.y + 0.5 - p.y) <= (e.trigger.radius ?? 1) + 0.5;
  });
  return event ? startEvent(state, event, c.playerId) : null;
}

export interface StoryTick {
  state: WorldState;
  /** 스토리가 처리하지 않은 명령(일반 대화·이동 등) */
  commands: readonly Command[];
  /** true면 이번 틱은 컷신이 진행됐다: 시간·이동을 멈춘다 */
  cutscene: boolean;
}

/**
 * 스토리 한 틱. step()이 정지가 아닐 때 대화 처리 전에 부른다.
 * 1) 스토리 명령 처리 2) talk 트리거 3) auto/enter 트리거 4) 컷신 실행
 */
export function storyStep(state: WorldState, commands: readonly Command[], content: GameContent): StoryTick {
  let s = state;
  const rest: Command[] = [];
  for (const c of commands) {
    if (c.type === 'cutscene_advance' || c.type === 'cutscene_choose' || c.type === 'cutscene_skip' || c.type === 'set_hero_name') {
      s = applyCommand(s, c, content);
      continue;
    }
    const talked = talkTrigger(s, c, content) ?? useTrigger(s, c, content);
    if (talked) s = talked;
    else {
      // 쓰는 물건인데 지금 일어날 일이 없으면 혼잣말로 알린다
      if (c.type === 'use_item' && content.items[c.itemId]?.usable && !s.story.cutscene && s.players[c.playerId]) s = say(s, c.playerId, '…지금은 쓸 곳이 없는 것 같아.');
      rest.push(c);
    }
  }

  if (!s.story.cutscene && Object.keys(s.dialogues).length === 0) s = autoTrigger(s, content);
  if (!s.story.cutscene) return { state: s, commands: rest, cutscene: state.story.cutscene !== null };

  s = runCutscene(s, content);
  // 컷신이 움직이는 NPC만 걷는다(나머지는 정지)
  const npcs = Object.fromEntries(
    Object.entries(s.npcs).map(([id, n]) => [id, n.place === CUTSCENE_PLACE && n.path.length > 0 ? moveNpc(n, TICKS_PER_SECOND) : { ...n, moving: false }]),
  );
  const players = Object.fromEntries(Object.entries(s.players).map(([id, p]) => [id, { ...p, moving: false }]));
  return { state: { ...s, npcs, players }, commands: [], cutscene: true };
}
