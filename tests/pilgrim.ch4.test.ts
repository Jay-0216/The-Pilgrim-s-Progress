// 천로역정 6단계(후반부): 사심·데마의 은광 → 샛길 초원과 의심의 성(거인 절망, 약속의 열쇠) → 기쁨의 산(망원경)
// → 자만의 나라(무지·작은 믿음·아첨꾼·무신론자) → 마법의 땅(졸음 게이지) → 쁄라·죽음의 강·천성 문.
import { describe, expect, it } from 'vitest';
import { GAME_CONTENT as G, GAME_MAPS } from '../src/content';
import { createWorld, step } from '../src/sim/core/step';
import type { Command, WorldState } from '../src/sim/core/types';
import { codexFlag } from '../src/sim/story/condition';
import { clearedFlag } from '../src/sim/systems/encounter';
import { DROWSE_SLEPT_FLAG, drowseRatio, validateDrowse } from '../src/sim/systems/drowse';
import { validateWorldState } from '../src/save/validate';
import { statusView } from '../src/game/ui/statusView';

const P = 'p1';
const skip = (s: WorldState): WorldState => {
  for (let i = 0; i < 300 && s.story.cutscene; i++) s = step(s, [{ type: 'cutscene_skip', playerId: P, eventId: s.story.cutscene.eventId }], G);
  return s;
};
const tick = (s: WorldState, n = 1, cmds: Command[] = []) => {
  for (let i = 0; i < n; i++) s = step(s, cmds, G);
  return s;
};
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
const through = (s: WorldState, map: string, to: string) => {
  const w = door(map, to);
  return tick(at(s, map, w.x, w.y), 2);
};
const has = (s: WorldState, item: string) => s.inventories[P]!.items.some((i) => i.id === item);
const near = (s: WorldState, place: string, r = 1.5) => {
  const p = s.players[P]!;
  const q = G.places[place]!;
  return p.map === q.map && Math.hypot(p.x - q.x - 0.5, p.y - q.y - 0.5) < r;
};
const alive = (s: WorldState, kind: string) => Object.values(s.combat.monsters).filter((m) => m.kind === kind && m.mode !== 'dead');
const withStage = (seed: number, stage: string, flags: Record<string, boolean> = {}): WorldState => {
  const s = skip(tick(createWorld(seed, G)));
  return { ...s, story: { ...s.story, stage, flags: { ...s.story.flags, companion_hopeful: true, verdict: true, ...flags } } };
};
const give = (s: WorldState, item: string): WorldState => {
  const inv = s.inventories[P]!;
  return { ...s, inventories: { ...s.inventories, [P]: { ...inv, items: [...inv.items, { id: item, count: 1 }] } } };
};
const useItem = (s: WorldState, item: string) => settle(tick(s, 1, [{ type: 'use_item', playerId: P, itemId: item }]));
/** 컷신을 넘기되 고르기에서는 option번 대답 */
const choose = (s: WorldState, option: number): WorldState => {
  for (let i = 0; i < 600 && s.story.cutscene; i++) {
    const cs = s.story.cutscene;
    const a = G.story!.events[cs.eventId]!.actions[cs.index]!;
    const cmd: Command = a.type === 'choice' && cs.picked === undefined ? { type: 'cutscene_choose', playerId: P, eventId: cs.eventId, index: cs.index, option } : { type: 'cutscene_advance', playerId: P, eventId: cs.eventId, index: cs.index };
    s = tick(s, 1, [cmd]);
  }
  return settle(s);
};
const visitChoosing = (s: WorldState, place: string, option: number) => choose(tick(goTo(s, place)), option);

/** 예고를 보면 비켜서고, 가까우면 치는 봇. 무리가 다 쓰러질 때까지 */
function fight(s: WorldState, kinds: string[], done: string, max = 12000): { s: WorldState; faints: number; phases: Set<number> } {
  let faints = 0;
  const phases = new Set<number>();
  for (let t = 0; t < max && !s.story.flags[done]; t++) {
    const me = s.players[P]!;
    const foes = Object.values(s.combat.monsters).filter((m) => kinds.includes(m.kind) && m.mode !== 'dead' && m.map === me.map);
    if (foes.length === 0) {
      s = skip(tick(s));
      continue;
    }
    for (const f of foes) phases.add(f.phase);
    const m = foes.reduce((a, b) => (Math.hypot(a.x - me.x, a.y - me.y) <= Math.hypot(b.x - me.x, b.y - me.y) ? a : b));
    const dx = m.x - me.x, dy = m.y - me.y, d = Math.hypot(dx, dy) || 1;
    const threat = !!m.pattern && m.stepIndex === 0 && d < 4.2;
    const cmd: Command = threat
      ? { type: 'move', playerId: P, dx: -Math.sign(Math.round(dx)) || 1, dy: Math.sign(Math.round(dx)) === 0 ? 1 : -Math.sign(Math.round(dy)) || 1 }
      : d > 1.6 ? { type: 'move', playerId: P, dx: Math.sign(Math.round(dx)), dy: Math.sign(Math.round(dy)) }
      : { type: 'combat', playerId: P, action: 'attack', aim: { x: dx / d, y: dy / d } };
    const before = s.combat.players[P]!.hp;
    s = skip(tick(s, 1, [cmd]));
    if (s.combat.players[P]!.hp > before + 40) faints++;
  }
  return { s, faints, phases };
}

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
const cut = (r: Set<string>, places: string[]) => {
  for (const p of places) expect(r.has(key(p)), p).toBe(false);
};

describe('6단계 맵', () => {
  it('일곱 맵이 있고, 허영의 시장 동문은 재판이 끝나야 열린다', () => {
    expect(Object.keys(GAME_MAPS)).toEqual(expect.arrayContaining(['lucre', 'mine', 'castle', 'delectable', 'conceit', 'enchanted', 'beulah']));
    const w = door('fair', 'lucre_west');
    expect(w.need).toBe('verdict');
    const s = withStage(2, 'fair', { verdict: false });
    expect(near(through(s, 'fair', 'lucre_west'), 'lucre_west')).toBe(false);
    expect(near(through({ ...s, story: { ...s.story, flags: { ...s.story.flags, verdict: true } } }, 'fair', 'lucre_west'), 'lucre_west')).toBe(true);
  });
  it('이득의 언덕 길: 서쪽에서 은광·기둥·강가·담·샛길 초원·동쪽 끝까지, 숨은 터는 못 간다', () => {
    const r = reaches('lucre', 'lucre_west', ['byends_meet', 'byends_spot', 'demas_meet', 'demas_spot', 'mine_mouth', 'pillar_spot', 'meadow_spot', 'stile_spot', 'stile_back', 'meadow_top', 'lucre_east'], ['fair_east', 'castle_meadow', 'delectable_west']);
    cut(r, ['byends_home', 'money_home']);
    reaches('mine', 'mine_in', ['respawn_mine', 'ghost_1', 'ghost_2', 'ghost_3']);
    expect(G.maps.mine!.warps).toHaveLength(0);
  });
  it('의심의 성: 초원에서 성 안은 막혀 있고, 감옥·복도·마당은 서로 떨어져 있다', () => {
    const out = reaches('castle', 'castle_meadow', ['vain_spot', 'shelter_spot'], ['meadow_top']);
    cut(out, ['cell_in', 'corridor_in', 'yard_in', 'despair_home']);
    const cell = reaches('castle', 'cell_in', ['cell_door', 'cell_hopeful', 'despair_cell']);
    cut(cell, ['corridor_in', 'yard_in']);
    const hall = reaches('castle', 'corridor_in', ['hall_door', 'cellar_spot', 'shade_1', 'shade_2', 'respawn_castle', 'hopeful_corridor']);
    cut(hall, ['yard_in', 'cell_in']);
    const yard = reaches('castle', 'yard_in', ['giant_spot', 'castle_gate', 'hopeful_hall']);
    cut(yard, ['castle_meadow', 'despair_home']);
  });
  it('기쁨의 산·자만의 나라·마법의 땅·쁄라가 서쪽에서 동쪽으로 이어지고, 강은 건널 수 없다', () => {
    reaches('delectable', 'delectable_west', ['shepherds_meet', 'shep_1', 'shep_2', 'shep_3', 'shep_4', 'error_spot', 'caution_spot', 'hell_spot', 'clear_top', 'delectable_east'], ['lucre_east', 'conceit_west']);
    const c = reaches('conceit', 'conceit_west', ['ignorance_meet', 'ignorance_spot', 'lane_spot', 'thief_1', 'thief_2', 'thief_3', 'flatterer_meet', 'flatterer_spot', 'net_spot', 'shining_net', 'fork_back', 'atheist_meet', 'atheist_spot', 'conceit_east'], ['delectable_east', 'enchanted_west']);
    cut(c, ['ignorance_home', 'flatterer_home', 'atheist_home']);
    reaches('enchanted', 'enchanted_west', ['respawn_enchanted', 'enchanted_enter', 'arbor_e1', 'arbor_e2', 'arbor_e3', 'enchanted_end', 'enchanted_east'], ['conceit_east', 'beulah_west']);
    const b = reaches('beulah', 'beulah_west', ['beulah_enter', 'bell_spot', 'river_bank', 'shining_bank_1', 'shining_bank_2', 'ignorance_bank'], ['enchanted_east']);
    cut(b, ['far_bank', 'celestial_gate']);
    reaches('beulah', 'far_bank', ['hopeful_far', 'shining_far_1', 'shining_far_2', 'celestial_gate', 'gate_in', 'city_center']);
  });
});

describe('사심과 데마의 은광', () => {
  it('은광을 지나치면(첫 대답) 사심이 대신 들어가고 곧장 담 앞 단계로', () => {
    let s = visit(goTo(withStage(3, 'byends'), 'lucre_west'), 'byends_meet');
    expect(s.story.stage).toBe('lucre');
    expect(s.story.flags[codexFlag('byends')]).toBe(true);
    expect(s.npcs.byends!.map).toBe('lucre');
    expect(near({ ...s, players: { ...s.players, [P]: { ...s.players[P]!, ...s.npcs.byends!, map: s.npcs.byends!.map } } }, 'byends_home')).toBe(true);
    s = visit(s, 'demas_meet');
    expect(s.story.flags.refused_mine).toBe(true);
    expect(s.story.flags.silver_mine).toBeUndefined();
    for (const id of ['demas', 'silver_mine']) expect(s.story.flags[codexFlag(id)], id).toBe(true);
    expect(s.story.stage).toBe('stile');
    s = visit(s, 'pillar_spot');
    expect(s.story.flags[codexFlag('lot_pillar')]).toBe(true);
    s = visit(s, 'meadow_spot');
    expect(has(s, 'leaf')).toBe(true);
    expect(validateWorldState(s)).toEqual([]);
  });
  it('은광을 들여다보면 구덩이에 혼자 떨어지고, 망령을 물리쳐야 소망이 끌어올려 준다', () => {
    let s = give(withStage(5, 'lucre'), 'armor');
    s = visitChoosing(s, 'demas_meet', 1);
    expect(s.story.flags.silver_mine).toBe(true);
    expect(s.players[P]!.map).toBe('mine');
    expect(s.story.flags.companion_hopeful).toBe(false);
    expect(alive(s, 'mine_ghost')).toHaveLength(3);
    const r = fight(s, ['mine_ghost'], clearedFlag('mine_ghosts'));
    s = settle(r.s);
    expect(s.story.flags[clearedFlag('mine_ghosts')]).toBe(true);
    expect(r.faints).toBeLessThanOrEqual(1);
    expect(near(s, 'demas_meet')).toBe(true);
    expect(s.story.flags.companion_hopeful).toBe(true);
    expect(s.story.stage).toBe('stile');
  });
});

describe('샛길 초원과 의심의 성', () => {
  const toCell = (seed = 6) => {
    let s = give(withStage(seed, 'stile'), 'armor');
    s = visit(s, 'stile_spot'); // 첫 대답: 담을 넘는다(책 그대로)
    expect(s.story.flags.bypath).toBe(true);
    expect(s.story.stage).toBe('bypath');
    s = through(s, 'lucre', 'castle_meadow');
    expect(near(s, 'castle_meadow')).toBe(true);
    s = settle(s);
    s = visit(s, 'vain_spot');
    expect(s.story.flags.storm).toBe(true);
    return visit(s, 'shelter_spot');
  };
  it('담을 넘어 비를 피하다 붙잡히고, 감옥에서 기도하다 약속의 열쇠를 떠올린다', () => {
    const s = toCell();
    expect(s.story.stage).toBe('castle_escape');
    expect(near(s, 'cell_in')).toBe(true);
    expect(has(s, 'promise_key')).toBe(true);
    for (const id of ['bypath', 'despair', 'diffidence', 'doubting_castle', 'promise_key']) expect(s.story.flags[codexFlag(id)], id).toBe(true);
    expect(s.story.flags.companion_hopeful).toBe(false);
    expect(s.story.holds.hopeful).toBe('cell_hopeful');
    expect(s.npcs.despair!.map).toBe('castle');
    expect(statusView(s, G, P).goal).toMatch(/열쇠/);
  });
  it('열쇠는 문 곁에서만 듣는다: 감옥 → 복도(그림자들) → 마당(거인이 깬다) → 큰 문으로 빠져나와 담 앞 큰길로', () => {
    let s = toCell();
    s = useItem(s, 'promise_key'); // 감옥 한가운데서는 아무 일 없음
    expect(s.story.flags.castle_cell_open).toBeUndefined();
    s = useItem(goTo(s, 'cell_door'), 'promise_key');
    expect(s.story.flags.castle_cell_open).toBe(true);
    expect(near(s, 'corridor_in')).toBe(true);
    expect(s.story.flags.companion_hopeful).toBe(true);
    expect(s.story.holds.hopeful).toBeUndefined();
    expect(alive(s, 'shade')).toHaveLength(2);
    s = visit(s, 'cellar_spot');
    expect(has(s, 'leaf')).toBe(true);
    s = useItem(goTo(s, 'hall_door'), 'promise_key');
    s = settle(s);
    expect(s.players[P]!.map).toBe('castle');
    expect(s.story.flags.giant_woke).toBe(true);
    expect(alive(s, 'giant_despair')).toHaveLength(1);
    // 쓰러져 복도에서 깨어나도(깨어나는 자리) 복도 끝 문은 몇 번이든 다시 열린다
    s = useItem(goTo(s, 'hall_door'), 'promise_key');
    expect(near(s, 'yard_in')).toBe(true);
    expect(alive(s, 'giant_despair')).toHaveLength(1);
    // 거인을 이기지 않고도 큰 문으로 도망칠 수 있다
    s = useItem(goTo(s, 'castle_gate'), 'promise_key');
    expect(s.story.stage).toBe('delectable');
    expect(near(s, 'stile_back')).toBe(true);
    expect(s.story.flags.road_regained).toBe(true);
    expect(s.story.flags.castle_escaped).toBe(true);
    expect(s.story.flags.giant_beaten).toBeUndefined();
    expect(s.story.flags[codexFlag('word_stile')]).toBe(true);
    expect(alive(s, 'giant_despair')).toHaveLength(0);
    expect(near(through(s, 'lucre', 'delectable_west'), 'delectable_west')).toBe(true);
    expect(validateWorldState(s)).toEqual([]);
  });
  it('거인 절망(두 형태)은 소망과 함께 싸워 이길 수 있다', () => {
    for (const seed of [6, 9]) {
      let s = toCell(seed);
      s = useItem(goTo(s, 'cell_door'), 'promise_key');
      s = settle(useItem(goTo(s, 'hall_door'), 'promise_key'));
      const phases = new Set<number>();
      let faints = 0;
      for (let round = 0; round < 6 && !s.story.flags[clearedFlag('despair')]; round++) {
        const r = fight(s, ['giant_despair'], clearedFlag('despair'), 2500);
        s = r.s;
        faints += r.faints;
        for (const p of r.phases) phases.add(p);
        // 복도에서 깼으면 다시 마당으로
        if (!s.story.flags[clearedFlag('despair')] && near(s, 'respawn_castle', 2)) s = useItem(goTo(s, 'hall_door'), 'promise_key');
      }
      expect(s.story.flags[clearedFlag('despair')], `seed ${seed}`).toBe(true);
      expect([...phases].sort(), `seed ${seed}`).toEqual([0, 1]);
      expect(faints, `seed ${seed}`).toBeLessThanOrEqual(2);
      s = settle(s);
      expect(s.story.flags.giant_beaten).toBe(true);
      s = useItem(goTo(s, 'castle_gate'), 'promise_key');
      expect(s.story.stage).toBe('delectable');
    }
  });
  it('거친 길을 그대로 가면 성을 거치지 않고 기쁨의 산으로, 샛길 초원 문은 닫혀 있다', () => {
    let s = visitChoosing(withStage(4, 'stile'), 'stile_spot', 1);
    expect(s.story.flags.kept_road).toBe(true);
    expect(s.story.flags.road_regained).toBe(true);
    expect(s.story.stage).toBe('delectable');
    expect(near(through(s, 'lucre', 'castle_meadow'), 'castle_meadow')).toBe(false);
    s = visit(goTo(s, 'delectable_west'), 'shepherds_meet');
    // 목자들이 성 이야기를 들려줘 도감은 채울 수 있다
    for (const id of ['doubting_castle', 'despair', 'diffidence', 'promise_key']) expect(s.story.flags[codexFlag(id)], id).toBe(true);
  });
});

describe('기쁨의 산', () => {
  it('목자들이 망원경을 주고, 맑음 언덕 꼭대기에서 써야 천성 문이 보이고 동쪽 길이 열린다', () => {
    let s = visit(goTo(withStage(8, 'delectable', { castle_escaped: true }), 'delectable_west'), 'shepherds_meet');
    expect(has(s, 'glass')).toBe(true);
    for (const id of ['shepherds', 'delectable']) expect(s.story.flags[codexFlag(id)], id).toBe(true);
    expect(near(through(s, 'delectable', 'conceit_west'), 'conceit_west')).toBe(false);
    s = useItem(goTo(s, 'shepherds_meet'), 'glass');
    expect(s.story.flags.gate_seen).toBeUndefined();
    for (const p of ['error_spot', 'caution_spot', 'hell_spot']) s = visit(s, p);
    s = useItem(goTo(s, 'clear_top'), 'glass');
    expect(s.story.flags.gate_seen).toBe(true);
    expect(s.story.flags[codexFlag('glass')]).toBe(true);
    expect(s.story.stage).toBe('conceit');
    expect(near(through(s, 'delectable', 'conceit_west'), 'conceit_west')).toBe(true);
  });
});

describe('자만의 나라', () => {
  it('무지에게 일러 주고, 골목 강도를 물리치고, 아첨꾼의 그물에서 꾸짖음을 듣고, 무신론자를 지나 마법의 땅으로', () => {
    let s = give(withStage(10, 'conceit', { gate_seen: true }), 'armor');
    s = visit(goTo(s, 'conceit_west'), 'ignorance_meet');
    expect(s.story.flags.warned_ignorance).toBe(true);
    expect(s.story.flags[codexFlag('ignorance')]).toBe(true);
    expect(s.npcs.ignorance!.map).toBe('conceit');
    s = visit(s, 'lane_spot');
    expect(alive(s, 'thief')).toHaveLength(3);
    // 강도를 물리치기 전엔 아첨꾼이 나오지 않는다
    s = visit(s, 'flatterer_meet');
    expect(s.story.flags[codexFlag('flatterer')]).toBeUndefined();
    s = goTo(s, 'lane_spot');
    const r = fight(s, ['thief'], clearedFlag('thieves'));
    s = settle(r.s);
    expect(r.faints).toBeLessThanOrEqual(1);
    expect(s.story.flags[codexFlag('littlefaith')]).toBe(true);
    s = visit(s, 'flatterer_meet'); // 첫 대답: 따라간다(책 그대로)
    expect(s.story.flags.flatterer_caught).toBe(true);
    expect(s.story.flags.flatterer_done).toBe(true);
    expect(near(s, 'fork_back')).toBe(true);
    expect(s.npcs.shining_1!.map).not.toBe('conceit');
    expect(s.story.holds.shining_1).toBeUndefined();
    expect(near(through(s, 'conceit', 'enchanted_west'), 'enchanted_west')).toBe(false);
    s = visit(s, 'atheist_meet');
    expect(s.story.flags[codexFlag('atheist')]).toBe(true);
    expect(s.story.stage).toBe('enchanted');
    expect(near(through(s, 'conceit', 'enchanted_west'), 'enchanted_west')).toBe(true);
    expect(validateWorldState(s)).toEqual([]);
  });
  it('쪽지를 펴 보면 아첨꾼을 따라가지 않는다', () => {
    let s = withStage(11, 'conceit', { lane_done: true });
    s = visitChoosing(s, 'flatterer_meet', 1);
    expect(s.story.flags.refused_flatterer).toBe(true);
    expect(s.story.flags.flatterer_caught).toBeUndefined();
    expect(s.story.flags.flatterer_done).toBe(true);
    expect(near(s, 'flatterer_meet')).toBe(true);
  });
});

describe('마법의 땅 졸음', () => {
  const enter = () => visit(goTo(withStage(12, 'enchanted', { atheist_met: true }), 'enchanted_west'), 'enchanted_enter');
  it('졸음 규칙(drowse.json)이 검사를 통과한다', () => {
    expect(validateDrowse(G)).toEqual([]);
    expect(validateDrowse({ ...G, drowse: { ...G.drowse!, maps: { nowhere: { clearFlag: 'x' } }, traps: [{ place: 'arbor_e1', radius: 0, mul: 2 }] } }).length).toBeGreaterThanOrEqual(3);
  });
  it('가만히 서 있으면 졸음이 차 잠들고, 입구에서 깬다', () => {
    let s = enter();
    expect(s.story.flags[codexFlag('enchanted')]).toBe(true);
    s = at(s, 'enchanted', 30, 9);
    s = tick(s, 10);
    const r = drowseRatio(s, G, P)!;
    expect(r).toBeGreaterThan(0);
    expect(r).toBeLessThan(0.1);
    s = tick(s, Math.ceil(G.drowse!.max / G.drowse!.idle));
    expect(s.story.flags[DROWSE_SLEPT_FLAG]).toBe(true);
    expect(near(s, 'respawn_enchanted')).toBe(true);
    s = settle(s);
    expect(drowseRatio(s, G, P)!).toBeLessThan(0.05);
    expect(validateWorldState(s)).toEqual([]);
  });
  it('걸으면 천천히 차고, 정자 곁에서는 빨리 찬다', () => {
    const s = at(enter(), 'enchanted', 30, 9);
    const walk = tick(s, 20, [{ type: 'move', playerId: P, dx: 1, dy: 0 }]);
    const idle = tick(s, 20);
    expect(walk.drowse![P]!).toBeLessThan(idle.drowse![P]!);
    const arbor = tick(goTo(s, 'arbor_e1'), 20);
    expect(arbor.drowse![P]!).toBeGreaterThan(idle.drowse![P]! * 3);
  });
  it('소망에게 말을 걸면 졸음이 가신다', () => {
    let s = at(enter(), 'enchanted', 30, 9);
    s = { ...s, drowse: { [P]: 800 }, npcs: { ...s.npcs, hopeful: { ...s.npcs.hopeful!, map: 'enchanted', x: 31.5, y: 9.5, moving: false, path: [] } } };
    s = tick(s, 1, [{ type: 'talk', playerId: P, npcId: 'hopeful' }]);
    expect(s.dialogues[P]?.npcId).toBe('hopeful');
    expect(s.drowse![P]!).toBeLessThanOrEqual(800 - G.drowse!.talkRelief + G.drowse!.idle * 2);
  });
  it('끝까지 가면 졸음이 걷히고 쁄라로 가는 문이 열린다', () => {
    let s = enter();
    expect(near(through(s, 'enchanted', 'beulah_west'), 'beulah_west')).toBe(false);
    s = visit(s, 'enchanted_end');
    expect(s.story.flags.enchanted_done).toBe(true);
    expect(s.story.flags[codexFlag('word_awake')]).toBe(true);
    expect(s.story.stage).toBe('beulah');
    s = tick(s, 3);
    expect(drowseRatio(s, G, P)).toBeNull();
    expect(s.drowse).toBeUndefined();
    expect(near(through(s, 'enchanted', 'beulah_west'), 'beulah_west')).toBe(true);
  });
});

describe('쁄라·죽음의 강·천성 문', () => {
  it('강가에서 빛나는 이들을 만나 강을 건너고, 문 앞에서 두루마리를 내고 성에 들어간다', () => {
    let s = give(withStage(13, 'beulah', { enchanted_done: true }), 'scroll');
    s = visit(goTo(s, 'beulah_west'), 'beulah_enter');
    expect(s.story.flags[codexFlag('beulah')]).toBe(true);
    s = visit(s, 'bell_spot');
    expect(s.story.flags[codexFlag('hidden_bell')]).toBe(true);
    s = visit(s, 'river_bank');
    expect(s.story.flags[codexFlag('river')]).toBe(true);
    expect(s.story.stage).toBe('gate');
    expect(near(s, 'far_bank')).toBe(true);
    expect(s.npcs.shining_1!.map).toBe('beulah');
    s = visit(s, 'celestial_gate');
    expect(s.story.stage).toBe('ending');
    expect(s.story.flags.entered_city).toBe(true);
    expect(s.story.flags[codexFlag('celestial')]).toBe(true);
    expect(has(s, 'scroll')).toBe(false);
    expect(near(s, 'gate_in')).toBe(true);
    expect(validateWorldState(s)).toEqual([]);
  });
});

describe('6단계 콘텐츠', () => {
  it('엔딩 갈림길 플래그는 모두 어떤 대답이 켠다', () => {
    const set = new Set<string>();
    for (const e of Object.values(G.story!.events)) for (const a of e.actions) if (a.type === 'choice') for (const o of a.options) if (o.flag) set.add(o.flag);
    for (const f of Object.keys(G.endings!.choices)) expect(set.has(f), f).toBe(true);
  });
});
