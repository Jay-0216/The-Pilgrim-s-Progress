// 천로역정 5단계(중반부): 고난의 언덕 → 아름다운 궁전 → 겸손의 골짜기(아볼루온) → 사망의 그늘 골짜기 → 신실 → 허영의 시장(재판·순교·소망).
import { describe, expect, it } from 'vitest';
import { GAME_CONTENT as G, GAME_MAPS } from '../src/content';
import { createWorld, step } from '../src/sim/core/step';
import type { Command, WorldState } from '../src/sim/core/types';
import { codexFlag } from '../src/sim/story/condition';
import { clearedFlag } from '../src/sim/systems/encounter';
import { validateWorldState } from '../src/save/validate';
import { statusView } from '../src/game/ui/statusView';
import { DARK_ALPHA, LIT_ALPHA, darknessAlpha } from '../src/game/darknessRule';

const P = 'p1';
const skip = (s: WorldState): WorldState => {
  for (let i = 0; i < 200 && s.story.cutscene; i++) s = step(s, [{ type: 'cutscene_skip', playerId: P, eventId: s.story.cutscene.eventId }], G);
  return s;
};
const tick = (s: WorldState, n = 1, cmds: Command[] = []) => {
  for (let i = 0; i < n; i++) s = step(s, cmds, G);
  return s;
};
/** 컷신 끝까지(연이어 붙는 auto 이벤트까지) 건너뛴다 */
const settle = (s: WorldState): WorldState => {
  for (let i = 0; i < 10; i++) s = skip(tick(s));
  return s;
};
const at = (s: WorldState, map: string, x: number, y: number): WorldState => ({ ...s, players: { ...s.players, [P]: { ...s.players[P]!, map, x: x + 0.5, y: y + 0.5 } } });
const goTo = (s: WorldState, place: string): WorldState => {
  const p = G.places[place]!;
  return at(s, p.map, p.x, p.y);
};
const visit = (s: WorldState, place: string) => settle(goTo(s, place));
const door = (map: string, to: string) => G.maps[map]!.warps.find((w) => w.to === G.places[to])!;
const has = (s: WorldState, item: string) => s.inventories[P]!.items.some((i) => i.id === item);
const near = (s: WorldState, place: string) => {
  const p = s.players[P]!;
  const q = G.places[place]!;
  return p.map === q.map && Math.hypot(p.x - q.x - 0.5, p.y - q.y - 0.5) < 1.5;
};
const alive = (s: WorldState, kind: string) => Object.values(s.combat.monsters).filter((m) => m.kind === kind && m.mode !== 'dead');
const withStage = (seed: number, stage: string, flags: Record<string, boolean> = {}) => {
  const s = skip(tick(createWorld(seed, G)));
  return { ...s, story: { ...s.story, stage, flags: { ...s.story.flags, ...flags } } };
};
const give = (s: WorldState, item: string): WorldState => {
  const inv = s.inventories[P]!;
  return { ...s, inventories: { ...s.inventories, [P]: { ...inv, items: [...inv.items, { id: item, count: 1 }] } } };
};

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
const key = (place: string) => `${G.places[place]!.x},${G.places[place]!.y}`;
const reaches = (map: string, from: string, places: string[], doors: string[] = []) => {
  const r = reachable(map, G.places[from]!);
  for (const p of places) expect(r.has(key(p)), `${map}: ${from} → ${p}`).toBe(true);
  for (const d of doors) {
    const w = door(map, d);
    expect(r.has(`${w.x},${w.y}`), `${map}: ${from} → 문 ${d}`).toBe(true);
  }
  return r;
};

describe('5단계 맵', () => {
  it('다섯 지역 맵이 있고 십자가 길 동쪽이 언덕 아래로 이어진다', () => {
    expect(Object.keys(GAME_MAPS)).toEqual(expect.arrayContaining(['hill', 'palace', 'humiliation', 'shadow', 'fair']));
    expect(G.maps.cross!.warps.some((w) => w.to === G.places.hill_foot_in)).toBe(true);
  });
  it('언덕: 세 갈래 길 끝과 정자·꼭대기·동쪽 문에 닿고, 겁쟁이 일행이 기다리는 곳은 못 간다', () => {
    const r = reaches('hill', 'hill_foot_in', ['hill_junction', 'formalist_hill', 'hypocrisy_hill', 'danger_end', 'destruction_end', 'arbor_spot', 'arbor_rest', 'hill_top', 'timorous_spot', 'mistrust_spot', 'hill_top_east'], ['cross_east', 'palace_west']);
    for (const p of ['timorous_home', 'mistrust_home']) expect(r.has(key(p)), p).toBe(false);
  });
  it('궁전: 바깥 길에서 사자 우리와 궁전 안은 막혀 있고, 안에서는 방마다 닿는다', () => {
    const out = reaches('palace', 'palace_west', ['lions_meet', 'watchful_spot', 'palace_gate'], ['hall_in']);
    for (const p of ['lion_1', 'lion_2', 'hall_in', 'armory_spot']) expect(out.has(key(p)), p).toBe(false);
    reaches('palace', 'hall_in', ['sisters_meet', 'discretion_spot', 'prudence_spot', 'piety_spot', 'charity_spot', 'study_spot', 'chamber_bed', 'armory_spot', 'palace_exit'], ['humiliation_west']);
  });
  it('골짜기 둘과 허영의 시장이 서쪽에서 동쪽 끝까지 이어진다', () => {
    reaches('humiliation', 'humiliation_west', ['apollyon_meet', 'apollyon_spot', 'humiliation_east'], ['palace_exit', 'shadow_west']);
    reaches('shadow', 'shadow_west', ['shadow_enter', 'shadow_mid1', 'shadow_mid2', 'shadow_mid3', 'dawn_spot', 'shadow_east'], ['humiliation_east', 'fair_west']);
    const r = reaches('fair', 'fair_west', ['faithful_meet', 'faithful_road', 'hero_fall', 'talkative_meet', 'talkative_spot', 'evangelist_fair', 'fair_gate', 'fair_square', 'court_hero', 'court_faithful', 'hategood_spot', 'cage_in', 'cage_faithful', 'letter_spot', 'fair_escape', 'hopeful_meet_spot', 'fair_east'], ['shadow_east']);
    for (const p of ['faithful_home', 'hopeful_home']) expect(r.has(key(p)), p).toBe(false);
  });
});

describe('고난의 언덕', () => {
  const atHill = () => {
    let s = withStage(4, 'hill');
    s = { ...s, story: { ...s.story, holds: { formalist: 'formalist_wait', hypocrisy: 'hypocrisy_wait' } } };
    return goTo(give(s, 'scroll'), 'hill_foot_in');
  };
  it('정자에서 잠들면 두루마리를 잃고, 꼭대기에서 알아채 되돌아가 찾아야 동쪽 문이 열린다', () => {
    let s = visit(atHill(), 'hill_junction');
    expect(s.story.flags[codexFlag('hill_difficulty')]).toBe(true);
    expect(s.npcs.formalist!.map).toBe('cross');
    expect(s.story.holds.formalist).toBeUndefined();
    expect(alive(s, 'boulder')).toHaveLength(3);

    s = visit(s, 'arbor_spot'); // 건너뛰면 첫 대답(잠든다)
    expect(s.story.flags.slept_arbor).toBe(true);
    expect(has(s, 'scroll')).toBe(false);
    expect(s.story.flags[codexFlag('word_arbor')]).toBe(true);

    s = visit(s, 'hill_top');
    expect(s.story.flags[codexFlag('timorous')]).toBe(true);
    expect(alive(s, 'boulder')).toHaveLength(0);
    expect(s.story.stage).toBe('scroll_lost');
    expect(statusView(s, G, P).goal).toMatch(/정자/);
    const w = door('hill', 'palace_west');
    expect(near(tick(at(s, 'hill', w.x, w.y), 3), 'palace_west')).toBe(false);

    s = visit(s, 'arbor_spot');
    expect(has(s, 'scroll')).toBe(true);
    expect(s.story.stage).toBe('lions');
    s = tick(at(s, 'hill', w.x, w.y), 2);
    expect(near(s, 'palace_west')).toBe(true);
    expect(validateWorldState(s)).toEqual([]);
  });
  it('두루마리를 읽으며 쉬면 잃지 않고 곧장 사자 단계로', () => {
    let s = visit(atHill(), 'hill_junction');
    s = tick(goTo(s, 'arbor_spot'));
    for (let i = 0; i < 500 && s.story.cutscene; i++) {
      const cs = s.story.cutscene;
      const a = G.story!.events[cs.eventId]!.actions[cs.index]!;
      const cmd: Command = a.type === 'choice' && cs.picked === undefined ? { type: 'cutscene_choose', playerId: P, eventId: cs.eventId, index: cs.index, option: 1 } : { type: 'cutscene_advance', playerId: P, eventId: cs.eventId, index: cs.index };
      s = tick(s, 1, [cmd]);
    }
    s = settle(s);
    expect(s.story.flags.read_arbor).toBe(true);
    expect(s.story.flags.slept_arbor).toBeUndefined();
    expect(has(s, 'scroll')).toBe(true);
    s = visit(s, 'hill_top');
    expect(s.story.stage).toBe('lions');
    expect(s.story.flags.scroll_safe).toBe(true);
  });
  it('굴러오는 돌은 길을 따라 예고하고 친다', () => {
    let s = visit(atHill(), 'hill_junction');
    s = at(s, 'hill', G.places.boulder_1!.x + 1, G.places.boulder_1!.y + 3);
    const hp = s.combat.players[P]!.hp;
    s = tick(s, 200);
    expect(s.combat.players[P]!.hp).toBeLessThan(hp);
  });
});

describe('아름다운 궁전', () => {
  const atLions = () => visit(goTo(withStage(7, 'lions', { scroll_safe: true }), 'palace_west'), 'lions_meet');
  it('사자는 사슬에 묶여 길 가장자리만 닿는다: 한가운데는 안전, 가장자리는 맞는다', () => {
    const s = atLions();
    expect(alive(s, 'lion')).toHaveLength(2);
    const l = G.places.lion_1!;
    const mid = tick(at(s, 'palace', l.x, 15), 200);
    expect(mid.combat.players[P]!.hp).toBe(s.combat.players[P]!.hp);
    const edge = tick(at(s, 'palace', l.x, 14), 200);
    expect(edge.combat.players[P]!.hp).toBeLessThan(s.combat.players[P]!.hp);
    // 사슬: 제자리에서 움직이지 않는다
    for (const [i, m] of alive(edge, 'lion').entries()) {
      const home = G.places[`lion_${i + 1}`]!;
      expect(Math.hypot(m.x - home.x - 0.5, m.y - home.y - 0.5)).toBeLessThan(0.1);
    }
  });
  it('문지기를 지나 자매들을 만나고, 쉬고 나서 무기고에서 갑옷과 반격을 받는다', () => {
    let s = visit(atLions(), 'palace_gate');
    expect(s.story.stage).toBe('palace');
    expect(near(s, 'hall_in')).toBe(true);
    expect(alive(s, 'lion')).toHaveLength(0);
    for (const id of ['watchful', 'palace', 'sisters']) expect(s.story.flags[codexFlag(id)], id).toBe(true);
    // 쉬기 전엔 무기고가 아무 일도 하지 않는다
    s = visit(s, 'armory_spot');
    expect(has(s, 'armor')).toBe(false);
    const exit = door('palace', 'humiliation_west');
    expect(near(tick(at(s, 'palace', exit.x, exit.y), 3), 'humiliation_west')).toBe(false);
    s = visit(s, 'study_spot');
    expect(s.story.flags.palace_study).toBe(true);
    s = visit(s, 'chamber_bed');
    expect(s.story.flags.palace_rested).toBe(true);
    s = visit(s, 'armory_spot');
    expect(has(s, 'armor')).toBe(true);
    expect(s.combat.players[P]!.unlocked.counter).toBe(true);
    expect(s.story.stage).toBe('humiliation');
    s = tick(at(s, 'palace', exit.x, exit.y), 2);
    expect(near(s, 'humiliation_west')).toBe(true);
    expect(validateWorldState(s)).toEqual([]);
  });
});

describe('아볼루온(갑옷을 입고 혼자)', () => {
  it('예고를 보고 물러났다가 붙어 치는 봇이 세 형태를 다 넘겨 쓰러뜨린다', () => {
    for (const seed of [1, 3]) {
      let s = give(withStage(seed, 'humiliation'), 'armor');
      s = visit(goTo(s, 'humiliation_west'), 'apollyon_meet');
      const boss = () => alive(s, 'apollyon')[0];
      expect(boss()).toBeDefined();
      const phases = new Set<number>();
      let faints = 0;
      for (let t = 0; t < 12000 && !s.story.flags[clearedFlag('apollyon')]; t++) {
        const me = s.players[P]!;
        const m = boss();
        if (!m) break;
        phases.add(m.phase);
        const dx = m.x - me.x, dy = m.y - me.y, d = Math.hypot(dx, dy);
        const threat = !!m.pattern && m.stepIndex === 0 && d < 4.2;
        const cmd: Command = threat
          ? { type: 'move', playerId: P, dx: -Math.sign(Math.round(dx)) || 1, dy: Math.sign(Math.round(dx)) === 0 ? 1 : -Math.sign(Math.round(dy)) || 1 }
          : d > 1.6 ? { type: 'move', playerId: P, dx: Math.sign(Math.round(dx)), dy: Math.sign(Math.round(dy)) }
          : { type: 'combat', playerId: P, action: 'attack', aim: { x: dx / d, y: dy / d } };
        const before = s.combat.players[P]!.hp;
        s = skip(tick(s, 1, [cmd]));
        if (s.combat.players[P]!.hp > before + 40) faints++;
      }
      expect(s.story.flags[clearedFlag('apollyon')], `seed ${seed}`).toBe(true);
      expect([...phases].sort(), `seed ${seed}`).toEqual([0, 1, 2]);
      expect(faints, `seed ${seed}`).toBeLessThanOrEqual(2);
      s = settle(s);
      expect(s.story.stage).toBe('shadow');
      expect(has(s, 'leaf')).toBe(true);
    }
  });
});

describe('사망의 그늘 골짜기', () => {
  it('들어서면 모든 기도를 받고, 악한 것은 칼로 못 베지만 기도로는 몇 번이든 물리친다. 새벽이 오면 어둠이 걷힌다', () => {
    let s = visit(goTo(withStage(5, 'shadow'), 'shadow_west'), 'shadow_enter');
    expect(has(s, 'prayer')).toBe(true);
    expect(darknessAlpha(s, 'shadow')).toBe(DARK_ALPHA);
    expect(darknessAlpha(s, 'fair')).toBe(0);
    for (const [mid, n] of [['shadow_mid1', 2], ['shadow_mid2', 2]] as const) {
      s = visit(s, mid);
      expect(alive(s, 'fiend'), mid).toHaveLength(n);
      s = tick(s, 1, [{ type: 'use_item', playerId: P, itemId: 'prayer' }]);
      expect(s.story.cutscene?.eventId).toBe('prayer_burst');
      expect(darknessAlpha(s, 'shadow')).toBe(LIT_ALPHA);
      s = settle(s);
      expect(alive(s, 'fiend'), mid).toHaveLength(0);
      expect(has(s, 'prayer')).toBe(true);
    }
    s = visit(s, 'shadow_mid3');
    s = visit(s, 'dawn_spot');
    expect(alive(s, 'fiend')).toHaveLength(0);
    expect(s.story.flags.dawn).toBe(true);
    expect(darknessAlpha(s, 'shadow')).toBe(0);
    expect(s.story.stage).toBe('faithful');
    // 골짜기를 지나면 기도는 아무 일도 하지 않는다
    s = tick(s, 1, [{ type: 'use_item', playerId: P, itemId: 'prayer' }]);
    expect(s.story.cutscene).toBeNull();
  });
});

describe('신실과 허영의 시장', () => {
  it('신실이 합류하고, 시장에서 붙잡혀 재판을 받고, 신실이 순교한 뒤 소망이 합류한다', () => {
    let s = goTo(withStage(8, 'faithful', { dawn: true }), 'fair_west');
    s = visit(s, 'faithful_meet');
    expect(s.story.flags.companion_faithful).toBe(true);
    expect(s.story.flags[codexFlag('faithful')]).toBe(true);
    s = tick(s, 60);
    expect(s.npcs.faithful!.map).toBe('fair');

    s = visit(s, 'talkative_meet');
    expect(s.story.flags.talkative_done).toBe(true);
    s = visit(s, 'evangelist_fair');
    expect(s.story.stage).toBe('fair');
    expect(s.npcs.evangelist!.map).not.toBe('fair');

    s = visit(s, 'fair_gate');
    expect(s.story.flags[codexFlag('vanity_fair')]).toBe(true);
    s = visit(s, 'fair_square');
    expect(s.story.flags.vanity_refused).toBe(true);
    expect(alive(s, 'fair_guard')).toHaveLength(4);

    s = { ...s, combat: { ...s.combat, monsters: {} }, story: { ...s.story, flags: { ...s.story.flags, [clearedFlag('fair_guards')]: true } } };
    s = settle(s);
    expect(s.story.flags.vanity_bold).toBe(true);
    expect(s.story.flags.verdict).toBe(true);
    expect(s.story.stage).toBe('byends');
    expect(s.story.flags.companion_faithful).toBe(false);
    expect(s.story.flags.companion_hopeful).toBe(true);
    for (const id of ['hategood', 'hopeful']) expect(s.story.flags[codexFlag(id)], id).toBe(true);
    expect(near(s, 'fair_escape')).toBe(true);
    s = tick(s, 80);
    const f = s.npcs.faithful!;
    expect(Math.hypot(f.x - G.places.faithful_home!.x - 0.5, f.y - G.places.faithful_home!.y - 0.5)).toBeLessThan(2);
    expect(Math.hypot(s.npcs.hopeful!.x - s.players[P]!.x, s.npcs.hopeful!.y - s.players[P]!.y)).toBeLessThan(4);

    s = visit(s, 'letter_spot');
    expect(s.story.flags[codexFlag('hidden_letter')]).toBe(true);
    expect(validateWorldState(s)).toEqual([]);
  });
  it('시장 경비병 넷은 신실과 함께라면 단순한 봇도 물리친다', () => {
    let s = goTo(withStage(2, 'fair', { dawn: true, talkative_done: true, companion_faithful: true }), 'fair_gate');
    s = visit(s, 'fair_square');
    let lowest = 999;
    for (let t = 0; t < 4000 && !s.story.flags[clearedFlag('fair_guards')]; t++) {
      const me = s.players[P]!;
      const list = alive(s, 'fair_guard');
      if (!list.length) break;
      const m = list.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0]!;
      const dx = m.x - me.x, dy = m.y - me.y, d = Math.hypot(dx, dy);
      const threat = list.some((g) => g.pattern && g.stepIndex === 0 && Math.hypot(g.x - me.x, g.y - me.y) < 2.6);
      const cmd: Command = threat
        ? { type: 'move', playerId: P, dx: -Math.sign(Math.round(dx)) || 1, dy: -Math.sign(Math.round(dy)) }
        : d > 1.2 ? { type: 'move', playerId: P, dx: Math.sign(Math.round(dx)), dy: Math.sign(Math.round(dy)) }
        : { type: 'combat', playerId: P, action: 'attack', aim: { x: dx / d, y: dy / d } };
      s = tick(s, 1, [cmd]);
      if (s.story.cutscene?.eventId !== 'fair_capture') s = skip(s);
      lowest = Math.min(lowest, s.combat.players[P]!.hp);
    }
    expect(s.story.flags[clearedFlag('fair_guards')]).toBe(true);
    expect(lowest).toBeGreaterThan(0);
  });
});
