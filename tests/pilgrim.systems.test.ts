// 천로역정 2단계 기본 시스템: 원작 물건 성장(짐·갑옷·쓰는 물건), 갈림길 기록·엔딩 조각, 도감, 동료 전투 보조.
import { describe, expect, it } from 'vitest';
import { CONTENT, GAME_CONTENT } from '../src/content';
import type { GameContent, ItemDef, NpcDef } from '../src/sim/content/types';
import { createWorld, step } from '../src/sim/core/step';
import type { Command, WorldState } from '../src/sim/core/types';
import type { StoryEventDef } from '../src/sim/story/types';
import { relicsOf } from '../src/sim/systems/relics';
import { gainItems, validateItems } from '../src/sim/systems/inventory';
import { hitPlayer, type CombatCtx } from '../src/sim/systems/combatDamage';
import { createMonster } from '../src/sim/systems/combatMonsters';
import { codexComplete, codexFlag } from '../src/sim/story/condition';
import { choiceRecord, codexProgress, epilogueActions, epiloguePieces, validateCodex, validateEndings } from '../src/sim/story/endings';
import { validateStory } from '../src/sim/story/validate';
import { codexView } from '../src/game/ui/codexView';
import { statusView } from '../src/game/ui/statusView';
import { validateWorldState } from '../src/save/validate';
import { battleOn, withSpawns } from './helpers';
import items from '../src/content/items.json';

/** 임시 맵 + 도감·엔딩·동료(지역 맵 없이 시스템만 본다) */
const SYS: GameContent = { ...CONTENT, companions: GAME_CONTENT.companions, codex: GAME_CONTENT.codex, endings: GAME_CONTENT.endings };
const give = (s: WorldState, id: string, c: GameContent = CONTENT): WorldState => ({ ...s, inventories: { ...s.inventories, p1: gainItems(s.inventories.p1!, id, 1, c) } });
const run = (s: WorldState, cmds: Command[], ticks: number, c: GameContent = CONTENT) => {
  for (let i = 0; i < ticks; i++) s = step(s, cmds, c);
  return s;
};
const move = (dx: number, dy: number, runKey = false): Command => ({ type: 'move', playerId: 'p1', dx, dy, ...(runKey ? { run: true } : {}) });

describe('원작 물건 데이터', () => {
  it('items.json은 검사를 통과하고 여섯 가지 원작 물건이 있다', () => {
    expect(validateItems(items as unknown as ItemDef[])).toEqual([]);
    for (const id of ['burden', 'scroll', 'armor', 'leaf', 'promise_key', 'glass']) expect(CONTENT.items[id]).toBeDefined();
    expect(CONTENT.items.leaf!.category).toBe('food');
    expect(CONTENT.items.glass!.usable).toBe(true);
    expect(CONTENT.items.promise_key!.usable).toBe(true);
  });
  it('relic 배율이 이상하면 잡는다', () => {
    const bad = [{ id: 'x', name: 'x', description: 'x', category: 'key', relic: { speed: 0 } }] as ItemDef[];
    expect(validateItems(bad).join()).toMatch(/relic.speed/);
    expect(validateItems([{ id: 'y', name: 'y', description: 'y', category: 'tool', usable: true }] as ItemDef[]).join()).toMatch(/usable/);
  });
});

describe('짐', () => {
  it('지니면 느려지고 달리기·구르기를 못 한다', () => {
    const r = relicsOf({ items: [{ id: 'burden', count: 1 }] }, CONTENT);
    expect(r).toMatchObject({ speed: 0.7, noRoll: true, noRun: true });
    const free = run(createWorld(1, CONTENT), [move(1, 0)], 20);
    const laden = run(give(createWorld(1, CONTENT), 'burden'), [move(1, 0)], 20);
    const start = createWorld(1, CONTENT).players.p1!.x;
    expect(laden.players.p1!.x - start).toBeCloseTo((free.players.p1!.x - start) * 0.7, 5);
    // 달리기 키를 눌러도 짐을 지면 그대로
    const ranLaden = run(give(createWorld(1, CONTENT), 'burden'), [move(1, 0, true)], 20);
    expect(ranLaden.players.p1!.x).toBeCloseTo(laden.players.p1!.x, 5);
  });
  it('구르기 키를 누르면 "짐 때문에 못 한다"는 거절 이벤트', () => {
    let s = battleOn(give(createWorld(1, CONTENT), 'burden'));
    s = step(s, [{ type: 'combat', playerId: 'p1', action: 'roll' }], CONTENT);
    expect(s.combat.events).toContainEqual({ type: 'denied', playerId: 'p1', reason: 'burden' });
    expect(s.combat.players.p1!.action.kind).toBe('idle');
  });
  it('컷신의 take_item으로 짐이 떨어지면 다시 구를 수 있다', () => {
    const drop: StoryEventDef = { id: 'cross', trigger: { on: 'auto' }, actions: [{ type: 'take_item', item: 'burden', count: 1 }] };
    const c: GameContent = { ...CONTENT, story: { stages: ['start'], events: { cross: drop } } };
    let s = give(createWorld(1, c), 'burden', c);
    s = run(s, [], 3, c);
    expect(relicsOf(s.inventories.p1, c).noRoll).toBe(false);
    s = step(battleOn(s), [{ type: 'combat', playerId: 'p1', action: 'roll' }], c);
    expect(s.combat.players.p1!.action.kind).toBe('roll');
  });
  it('상태 탭: 등에 짐, 구르기 못 함, 걸음 70%', () => {
    const v = statusView(give(createWorld(1, CONTENT), 'burden'), CONTENT, 'p1');
    expect(v.equipment).toContainEqual({ slot: '등', name: '짐' });
    expect(v.skills[0]).toMatchObject({ id: 'roll', text: '짐 때문에 못 함' });
    expect(v.buffs).toContainEqual({ id: 'speed', name: '걸음', text: '70%' });
  });
});

describe('갑옷', () => {
  const ctxOf = (s: WorldState): CombatCtx => {
    const combat = JSON.parse(JSON.stringify(s.combat));
    combat.players.p1.invuln = 0;
    return { content: CONTENT, players: { ...s.players }, combat, inventories: s.inventories, events: combat.events, rng: s.rngState };
  };
  it('받는 피해가 60%로 준다(최소 1)', () => {
    const m = createMonster('m', 'shadow_blob', 'placeholder', 22, 15, 30);
    const taken = (ctx: CombatCtx) => ctx.events.filter((e) => e.type === 'hit').map((e) => (e as { damage: number }).damage);
    const bare = ctxOf(createWorld(1, CONTENT));
    hitPlayer(bare, 'p1', m, 20, 0);
    const armored = ctxOf(give(createWorld(1, CONTENT), 'armor'));
    hitPlayer(armored, 'p1', m, 20, 0);
    expect(taken(bare)).toEqual([20]);
    expect(taken(armored)).toEqual([12]);
    const tiny = ctxOf(give(createWorld(1, CONTENT), 'armor'));
    hitPlayer(tiny, 'p1', m, 1, 0);
    expect(taken(tiny)).toEqual([1]);
  });
  it('상태 탭 장비가 전신갑주·말씀의 검으로 바뀐다', () => {
    const v = statusView(give(createWorld(1, CONTENT), 'armor'), CONTENT, 'p1');
    expect(v.equipment).toEqual([
      { slot: '무기', name: '말씀의 검' },
      { slot: '몸', name: '전신갑주' },
    ]);
  });
});

describe('쓰는 물건(use 트리거)', () => {
  const look: StoryEventDef = { id: 'view', trigger: { on: 'use', item: 'glass', place: 'start', radius: 2 }, actions: [{ type: 'narrate', text: '멀리 문이 보인다.' }, { type: 'set_flag', flag: 'saw_gate' }] };
  const c: GameContent = { ...CONTENT, story: { stages: ['start'], events: { view: look } } };
  const use: Command = { type: 'use_item', playerId: 'p1', itemId: 'glass' };
  it('정한 장소 가까이에서 쓰면 컷신이 시작된다', () => {
    expect(validateStory(c)).toEqual([]);
    const s = step(give(createWorld(1, c), 'glass', c), [use], c);
    expect(s.story.cutscene?.eventId).toBe('view');
  });
  it('멀리서 쓰면 혼잣말만 하고 물건은 그대로', () => {
    let s = give(createWorld(1, c), 'glass', c);
    s = run(s, [move(1, 0, false)], 40, c);
    s = step(s, [use], c);
    expect(s.story.cutscene).toBeNull();
    expect(s.interact.bubbles.p1?.text).toMatch(/쓸 곳/);
    expect(s.inventories.p1!.items.some((i) => i.id === 'glass')).toBe(true);
  });
  it('가방에 없으면 아무 일도 없다', () => {
    const s = step(createWorld(1, c), [use], c);
    expect(s.story.cutscene).toBeNull();
  });
  it('검사기: use 트리거는 쓰는 물건만', () => {
    const bad: GameContent = { ...CONTENT, story: { stages: ['start'], events: { x: { id: 'x', trigger: { on: 'use', item: 'bread' }, actions: [{ type: 'wait', ms: 0 }] } } } };
    expect(validateStory(bad).join()).toMatch(/usable/);
  });
});

describe('도감', () => {
  it('codex 액션이 플래그를 켜고, 도감 탭이 이름을 보여 준다', () => {
    const ev: StoryEventDef = { id: 'meet', trigger: { on: 'auto' }, actions: [{ type: 'codex', id: 'evangelist' }] };
    const c: GameContent = { ...SYS, story: { stages: ['start'], events: { meet: ev } } };
    expect(validateStory(c)).toEqual([]);
    const s = run(createWorld(1, c), [], 2, c);
    expect(s.story.flags[codexFlag('evangelist')]).toBe(true);
    const v = codexView(s, c);
    const people = v.groups.find((g) => g.kind === 'person')!;
    expect(people.items.find((i) => i.id === 'evangelist')).toMatchObject({ name: '전도자', open: true });
    expect(people.items.find((i) => i.id === 'obstinate')).toMatchObject({ name: '???', open: false });
    expect(v.open).toBe(1);
    expect(validateWorldState(s)).toEqual([]);
  });
  it('숨은 항목은 열기 전엔 목록에 없고, 다 채우기에는 세지 않는다', () => {
    const s = createWorld(1, SYS);
    const all = codexView(s, SYS).groups.flatMap((g) => g.items.map((i) => i.id));
    expect(all).not.toContain('hidden_bell');
    const flags = Object.fromEntries(Object.values(SYS.codex!).filter((e) => !e.hidden).map((e) => [codexFlag(e.id), true]));
    const full = { ...s.story, flags };
    expect(codexComplete(full, SYS)).toBe(true);
    expect(codexProgress(full, SYS).open).toBe(codexProgress(full, SYS).total);
  });
  it('없는 도감 항목을 여는 액션은 검사기가 잡는다', () => {
    const c: GameContent = { ...SYS, story: { stages: ['start'], events: { x: { id: 'x', trigger: { on: 'auto' }, actions: [{ type: 'codex', id: 'nope' }] } } } };
    expect(validateStory(c).join()).toMatch(/없는 도감 항목/);
  });
  it('codex.json은 검사를 통과한다', () => {
    expect(validateCodex(SYS)).toEqual([]);
    expect(Object.keys(SYS.codex!).length).toBeGreaterThan(40);
  });
});

describe('갈림길 기록·엔딩 조각', () => {
  it('고른 갈림길이 순례 기록에 남고, 맞는 에필로그 조각만 고른다', () => {
    const s = createWorld(1, SYS);
    const story = { ...s.story, flags: { chose_sinai: true, bypath: true } };
    expect(choiceRecord(story, SYS)).toEqual(['세속현자의 말을 듣고 시내산 쪽으로 갔다', '샛길 초원으로 담을 넘었다']);
    expect(epiloguePieces(story, SYS)).toEqual(['canon', 'sinai', 'bypath']);
    expect(statusView({ ...s, story }, SYS, 'p1').record).toHaveLength(2);
  });
  it('에필로그 액션은 조건 붙은 narrate라 실행 때 다시 걸러진다', () => {
    const actions = epilogueActions(SYS);
    expect(actions.every((a) => a.type === 'narrate')).toBe(true);
    const ev: StoryEventDef = { id: 'end', trigger: { on: 'auto' }, actions: [{ type: 'set_flag', flag: 'chose_sinai' }, ...actions] };
    const c: GameContent = { ...SYS, story: { stages: ['start'], events: { end: ev, flags: { id: 'flags', trigger: { on: 'enter', place: 'start' }, actions: [{ type: 'set_flag', flag: 'helped_pliable' }, { type: 'set_flag', flag: 'slept_arbor' }, { type: 'set_flag', flag: 'vanity_bought' }, { type: 'set_flag', flag: 'vanity_bold' }, { type: 'set_flag', flag: 'vanity_silent' }, { type: 'set_flag', flag: 'silver_mine' }, { type: 'set_flag', flag: 'bypath' }, { type: 'set_flag', flag: 'flatterer_caught' }, { type: 'set_flag', flag: 'warned_ignorance' }] } } } };
    expect(validateStory(c)).toEqual([]);
    expect(validateEndings(SYS)).toEqual([]);
  });
});

describe('동료가 함께 싸운다', () => {
  const FAITHFUL: NpcDef = {
    id: 'faithful', name: '신실', persona: '순례자', color: '#4a8fe0', home: 'respawn', look: 'dubu',
    entries: [{ node: 'hi', priority: 0 }], nodes: { hi: { lines: ['함께 가세.'] } },
  };
  const base = withSpawns([{ x: 23, y: 15, monster: 'shadow_blob' }], SYS);
  const c: GameContent = { ...base, story: { stages: ['start'], events: {} }, npcs: { faithful: FAITHFUL } };
  const joinedWorld = () => {
    const s = battleOn(createWorld(3, c));
    return { ...s, story: { ...s.story, flags: { companion_faithful: true } as Record<string, boolean> } };
  };
  it('합류한 동료는 주인공을 노리는 적을 친다(쓰러뜨릴 수도 있다)', () => {
    let s = joinedWorld();
    let struck = 0;
    for (let i = 0; i < 400 && s.combat.monsters['placeholder#0']!.mode !== 'dead'; i++) {
      s = step(s, [], c);
      struck += s.combat.events.filter((e) => e.type === 'assist' && e.npc === 'faithful' && e.act === 'poke').length;
    }
    expect(struck).toBeGreaterThan(0);
    expect(s.combat.assist?.faithful?.active ?? false).toBeTypeOf('boolean');
    expect(validateWorldState(s)).toEqual([]);
  });
  it('합류 전이면 돕지 않는다', () => {
    let s = battleOn(createWorld(3, c));
    for (let i = 0; i < 200; i++) s = step(s, [], c);
    expect(s.combat.assist?.faithful).toBeUndefined();
  });
  it('같은 입력이면 같은 결과(결정적)', () => {
    const a = run(joinedWorld(), [], 120, c);
    const b = run(joinedWorld(), [], 120, c);
    expect(a).toEqual(b);
  });
});
