// 천로역정 3단계: 멸망의 도시 → 들판 → 낙심의 늪 → 갈림길(세속현자·시내산) → 좁은 문.
// 콘텐츠 검사, 맵 연결(걸어서 닿는지), 이야기 한 바퀴(컷신은 건너뛰기로), 무리 처치 플래그, 화살 들판.
import { describe, expect, it } from 'vitest';
import { GAME_CONTENT as G, GAME_MAPS } from '../src/content';
import type { GameContent } from '../src/sim/content/types';
import { createWorld, step } from '../src/sim/core/step';
import type { Command, WorldState } from '../src/sim/core/types';
import { validateNpc } from '../src/sim/content/validate';
import { validateMonsterDef } from '../src/sim/content/monsters';
import { validateSpawnStages, validateStory } from '../src/sim/story/validate';
import { validateCodex, validateEndings } from '../src/sim/story/endings';
import { codexFlag } from '../src/sim/story/condition';
import { clearedFlag, markCleared } from '../src/sim/systems/encounter';
import { createMonster } from '../src/sim/systems/combatMonsters';
import { relicsOf } from '../src/sim/systems/relics';
import { validateWorldState } from '../src/save/validate';
import { statusView } from '../src/game/ui/statusView';

const P = 'p1';
const skip = (s: WorldState, c: GameContent = G): WorldState => {
  for (let i = 0; i < 50 && s.story.cutscene; i++) s = step(s, [{ type: 'cutscene_skip', playerId: P, eventId: s.story.cutscene.eventId }], c);
  return s;
};
const tick = (s: WorldState, n = 1, cmds: Command[] = []) => {
  for (let i = 0; i < n; i++) s = step(s, cmds, G);
  return s;
};
const goTo = (s: WorldState, place: string): WorldState => {
  const p = G.places[place]!;
  return { ...s, players: { ...s.players, [P]: { ...s.players[P]!, map: p.map, x: p.x + 0.5, y: p.y + 0.5 } } };
};
const has = (s: WorldState, item: string) => s.inventories[P]!.items.some((i) => i.id === item);

describe('3단계 콘텐츠 검사', () => {
  it('스토리·스폰·인물·몬스터·도감·엔딩이 검사를 통과한다', () => {
    expect(validateStory(G)).toEqual([]);
    expect(validateSpawnStages(G)).toEqual([]);
    for (const n of Object.values(G.npcs)) expect(validateNpc(n, G.places), n.id).toEqual([]);
    for (const m of Object.values(G.monsters ?? {})) expect(validateMonsterDef(m), m.id).toEqual([]);
    expect(validateCodex(G)).toEqual([]);
    expect(validateEndings(G)).toEqual([]);
  });
  it('여섯 지역 맵이 있고 인물은 모두 자기 자리에 선다', () => {
    expect(Object.keys(GAME_MAPS)).toEqual(expect.arrayContaining(['city', 'plain', 'slough', 'crossroads', 'sinai', 'gate']));
    for (const n of Object.values(G.npcs)) expect(G.places[n.home], n.id).toBeDefined();
  });
  it('모든 장소·스폰 자리는 맵 안의 걸을 수 있는 칸', () => {
    for (const [name, p] of Object.entries(G.places)) {
      const t = G.maps[p.map]!.tiles;
      expect(t.solid![p.y * t.width + p.x], name).toBe(0);
    }
  });
});

/** 칸 단위 넓이 우선 탐색(충돌 칸은 못 지나감, 문 칸 포함) */
function reachable(map: string, from: { x: number; y: number }): Set<string> {
  const t = G.maps[map]!.tiles;
  const seen = new Set([`${from.x},${from.y}`]);
  const queue = [from];
  while (queue.length) {
    const c = queue.shift()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = c.x + dx, y = c.y + dy;
      if (x < 0 || y < 0 || x >= t.width || y >= t.height || t.solid![y * t.width + x] || seen.has(`${x},${y}`)) continue;
      seen.add(`${x},${y}`);
      queue.push({ x, y });
    }
  }
  return seen;
}

describe('맵 연결', () => {
  // 궁수 자리(성 안뜰)는 일부러 닿지 않는다
  const UNREACHABLE = new Set(['archer_1', 'archer_2', 'archer_3']);
  it('각 맵의 첫 도착 자리에서 그 맵의 장소와 문에 걸어서 닿는다', () => {
    const entry: Record<string, string> = { city: 'start', plain: 'plain_west', slough: 'slough_west', crossroads: 'crossroads_west', sinai: 'sinai_foot', gate: 'gate_west' };
    for (const [map, place] of Object.entries(entry)) {
      const from = G.places[place]!;
      const r = reachable(map, from);
      for (const [name, p] of Object.entries(G.places)) if (p.map === map && !UNREACHABLE.has(name) && name !== 'goodwill_spot' && name !== 'gate_inside' && name !== 'gate_east') expect(r.has(`${p.x},${p.y}`), `${map}: ${name}`).toBe(true);
      for (const w of G.maps[map]!.warps) if (!(map === 'gate' && w.x === 43)) expect(r.has(`${w.x},${w.y}`), `${map}: 문 (${w.x},${w.y})`).toBe(true);
    }
    // 좁은 문 안쪽은 벽 너머(선의가 끌어당긴다). 안쪽 길 동쪽 끝이 해석자의 집으로 가는 문
    const inside = reachable('gate', G.places.gate_inside!);
    expect(inside.has(`${G.places.gate_east!.x},${G.places.gate_east!.y}`)).toBe(true);
    expect(inside.has('43,13')).toBe(true);
    expect(inside.has(`${G.places.gate_west!.x},${G.places.gate_west!.y}`)).toBe(false);
  });
  it('늪은 숨은 샘이 막다른 길 끝에 있고, 디딤돌을 지나야 도움에게 닿는다', () => {
    const r = reachable('slough', G.places.slough_west!);
    expect(r.has(`${G.places.hidden_well_spot!.x},${G.places.hidden_well_spot!.y}`)).toBe(true);
    expect(r.has(`${G.places.help_spot!.x},${G.places.help_spot!.y}`)).toBe(true);
  });
});

describe('무리를 다 쓰러뜨리면 cleared_<tag>', () => {
  it('살아 있던 무리가 이번 틱에 다 쓰러지면 켜지고, 남아 있으면 안 켜진다', () => {
    const s = createWorld(1, G);
    const a = createMonster('dyn:boss:0', 'despond', 'city', 10, 10, 50);
    const b = createMonster('dyn:boss:1', 'despond', 'city', 11, 10, 50);
    const before = { ...s, combat: { ...s.combat, monsters: { [a.id]: a, [b.id]: b } } };
    const half = { ...before, combat: { ...before.combat, monsters: { [a.id]: { ...a, mode: 'dead' as const }, [b.id]: b } } };
    expect(markCleared(before, half).story.flags[clearedFlag('boss')]).toBeUndefined();
    const all = { ...half, combat: { ...half.combat, monsters: { [a.id]: { ...a, mode: 'dead' as const } } } };
    expect(markCleared(half, all).story.flags[clearedFlag('boss')]).toBe(true);
  });
});

describe('3단계 이야기 한 바퀴', () => {
  it('새 게임: 멸망의 도시 집 앞에서 크리스천으로 시작하고, 첫 장면에서 짐을 진다', () => {
    let s = createWorld(1, G);
    expect(s.players[P]!.map).toBe('city');
    expect(s.story.heroName).toBe('크리스천');
    s = tick(s);
    expect(s.story.cutscene?.eventId).toBe('opening');
    s = skip(s);
    expect(s.story.stage).toBe('city');
    expect(has(s, 'burden')).toBe(true);
    expect(relicsOf(s.inventories[P], G).noRoll).toBe(true);
    expect(s.story.flags[codexFlag('christian')]).toBe(true);
    expect(statusView(s, G, P).goal).toMatch(/들판/);
  });

  const toCrossroads = () => {
    let s = skip(tick(createWorld(7, G)));
    s = skip(tick(goTo(s, 'evangelist_meet')));
    expect(s.story.stage).toBe('fields');
    expect(s.story.flags.companion_pliable).toBe(true);
    expect(s.npcs.obstinate!.map).toBe('plain');
    s = skip(tick(goTo(s, 'slough_edge')));
    expect(s.story.stage).toBe('slough');
    expect(s.story.flags.companion_pliable).toBe(false);
    expect(s.story.flags.helped_pliable).toBe(true);
    s = skip(tick(goTo(s, 'hidden_well_spot')));
    expect(s.story.flags[codexFlag('hidden_well')]).toBe(true);
    s = skip(tick(goTo(s, 'help_approach')));
    expect(Object.values(s.combat.monsters).some((m) => m.kind === 'despond')).toBe(true);
    // 낙심 덩어리를 쓰러뜨린 것으로 친다
    s = { ...s, combat: { ...s.combat, monsters: {} }, story: { ...s.story, flags: { ...s.story.flags, [clearedFlag('slough_boss')]: true } } };
    s = skip(tick(s));
    expect(s.story.stage).toBe('crossroads');
    expect(s.players[P]!.map).toBe('slough');
    return s;
  };

  it('세속현자를 따라가면 시내산을 들렀다가 전도자에게 꾸중 듣고 돌아온다', () => {
    let s = toCrossroads();
    s = skip(tick(goTo(s, 'wiseman_meet'))); // 건너뛰기는 첫 대답(도덕 마을로)
    expect(s.story.flags.chose_sinai).toBe(true);
    expect(s.story.stage).toBe('sinai');
    expect(s.players[P]!.map).toBe('sinai');
    s = skip(tick(goTo(s, 'sinai_top')));
    expect(s.story.stage).toBe('gate');
    expect(s.players[P]!.map).toBe('crossroads');
    expect(s.npcs.evangelist!.map).toBe('plain');
    s = skip(tick(goTo(s, 'gate_field_entry')));
    expect(Object.values(s.combat.monsters).filter((m) => m.kind === 'archer')).toHaveLength(3);
    s = skip(tick(goTo(s, 'gate_door')));
    expect(Object.values(s.combat.monsters).filter((m) => m.kind === 'archer')).toHaveLength(0);
    expect(s.story.stage).toBe('interpreter');
    expect(s.players[P]!.x).toBeGreaterThan(35);
    expect(has(s, 'burden')).toBe(true); // 짐은 십자가에서 떨어진다(4단계)
    for (const id of ['evangelist', 'obstinate', 'pliable', 'slough', 'help', 'wiseman', 'sinai', 'goodwill', 'wicket_gate', 'word_door']) expect(s.story.flags[codexFlag(id)], id).toBe(true);
    expect(validateWorldState(s)).toEqual([]);
  });

  it('세속현자를 거절하면 곧장 좁은 문 단계로', () => {
    let s = tick(goTo(toCrossroads(), 'wiseman_meet'));
    for (let i = 0; i < 2000 && s.story.cutscene; i++) {
      const cs = s.story.cutscene;
      const a = G.story!.events[cs.eventId]!.actions[cs.index]!;
      const cmd: Command = a.type === 'choice' && cs.picked === undefined ? { type: 'cutscene_choose', playerId: P, eventId: cs.eventId, index: cs.index, option: 1 } : { type: 'cutscene_advance', playerId: P, eventId: cs.eventId, index: cs.index };
      s = tick(s, 1, [cmd]);
    }
    expect(s.story.cutscene).toBeNull();
    expect(s.story.flags.refused_sinai).toBe(true);
    expect(s.story.flags.chose_sinai).toBeUndefined();
    expect(s.story.stage).toBe('gate');
    expect(s.players[P]!.map).toBe('crossroads');
  });
});

describe('화살 들판(짐을 진 채로)', () => {
  it('길을 따라 걷기만 해도 문까지 살아서 닿는다(가끔은 맞는다)', () => {
    let s = createWorld(3, G);
    s = skip(tick(s));
    s = { ...s, story: { ...s.story, stage: 'gate' } };
    s = skip(tick(goTo(s, 'gate_field_entry')));
    const door = G.places.gate_door!;
    let lowest = 100;
    let hits = 0;
    for (let i = 0; i < 400 && s.story.stage === 'gate'; i++) {
      const p = s.players[P]!;
      const dx = door.x + 0.5 - p.x;
      const dy = door.y + 0.5 - p.y;
      s = tick(s, 1, [{ type: 'move', playerId: P, dx: Math.abs(dx) > 0.1 ? Math.sign(dx) : 0, dy: Math.abs(dy) > 0.1 ? Math.sign(dy) : 0 }]);
      hits += s.combat.events.filter((e) => e.type === 'hit' && e.target === 'player').length;
      lowest = Math.min(lowest, s.combat.players[P]!.hp);
      s = skip(s);
    }
    expect(s.story.stage).toBe('interpreter');
    expect(lowest).toBeGreaterThan(0);
    expect(hits).toBeLessThan(8);
  });
});

describe('낙심 덩어리(늪의 보스)', () => {
  it('짐을 지고도, 예고를 보면 물러나고 빈틈에 붙어 치는 단순한 봇이 이긴다', () => {
    for (const seed of [1, 4]) {
      let s = skip(tick(createWorld(seed, G)));
      s = { ...s, story: { ...s.story, stage: 'slough' } };
      s = skip(tick(goTo(s, 'help_approach')));
      const def = G.monsters!.despond!;
      for (let t = 0; t < 2400 && !s.story.flags[clearedFlag('slough_boss')]; t++) {
        const m = Object.values(s.combat.monsters).find((x) => x.kind === 'despond')!;
        const me = s.players[P]!;
        const dx = m.x - me.x, dy = m.y - me.y, d = Math.hypot(dx, dy);
        const st = m.pattern ? def.phases.flatMap((ph) => [...ph.patterns, ...(ph.enter ? [ph.enter] : [])]).find((p) => p.id === m.pattern)?.steps[m.stepIndex] : undefined;
        const cmd: Command = st && st.kind !== 'recover'
          ? { type: 'move', playerId: P, dx: -Math.sign(dx), dy: -Math.sign(dy) }
          : d > 1.2 ? { type: 'move', playerId: P, dx: Math.sign(Math.round(dx)), dy: Math.sign(Math.round(dy)) }
          : { type: 'combat', playerId: P, action: 'attack', aim: { x: dx / d, y: dy / d } };
        s = tick(s, 1, [cmd]);
      }
      expect(s.story.flags[clearedFlag('slough_boss')], `seed ${seed}`).toBe(true);
      expect(s.combat.players[P]!.hp).toBeGreaterThan(30);
      s = skip(tick(s));
      expect(s.story.stage).toBe('crossroads');
    }
  });
});
