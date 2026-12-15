// 천로역정 4단계: 해석자의 집(잠긴 문으로 이어진 퍼즐 방 여섯) → 십자가(짐이 떨어짐) → 언덕 아래(잠꾸러기 셋, 형식주의와 위선).
import { describe, expect, it } from 'vitest';
import { GAME_CONTENT as G, GAME_MAPS } from '../src/content';
import { createWorld, step } from '../src/sim/core/step';
import type { Command, WorldState } from '../src/sim/core/types';
import { codexFlag } from '../src/sim/story/condition';
import { clearedFlag } from '../src/sim/systems/encounter';
import { relicsOf } from '../src/sim/systems/relics';
import { validateWorldState } from '../src/save/validate';
import { statusView } from '../src/game/ui/statusView';

const P = 'p1';
const skip = (s: WorldState): WorldState => {
  for (let i = 0; i < 80 && s.story.cutscene; i++) s = step(s, [{ type: 'cutscene_skip', playerId: P, eventId: s.story.cutscene.eventId }], G);
  return s;
};
const tick = (s: WorldState, n = 1, cmds: Command[] = []) => {
  for (let i = 0; i < n; i++) s = step(s, cmds, G);
  return s;
};
const at = (s: WorldState, map: string, x: number, y: number): WorldState => ({ ...s, players: { ...s.players, [P]: { ...s.players[P]!, map, x: x + 0.5, y: y + 0.5 } } });
const goTo = (s: WorldState, place: string): WorldState => {
  const p = G.places[place]!;
  return at(s, p.map, p.x, p.y);
};
const door = (map: string, to: string) => G.maps[map]!.warps.find((w) => w.to === G.places[to])!;
const through = (s: WorldState, map: string, to: string) => {
  const w = door(map, to);
  return skip(tick(at(s, map, w.x, w.y), 2));
};
const has = (s: WorldState, item: string) => s.inventories[P]!.items.some((i) => i.id === item);
const near = (s: WorldState, place: string) => {
  const p = s.players[P]!;
  const q = G.places[place]!;
  return p.map === q.map && Math.hypot(p.x - q.x - 0.5, p.y - q.y - 0.5) < 1.5;
};
const atInterpreter = () => {
  let s = skip(tick(createWorld(5, G)));
  s = { ...s, story: { ...s.story, stage: 'interpreter' } };
  return s;
};

function reachable(map: string, from: { x: number; y: number }, t = G.maps[map]!.tiles): Set<string> {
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

describe('4단계 맵', () => {
  it('해석자의 집과 십자가 맵이 있고, 좁은 문 안쪽 길이 해석자의 집 마당으로 이어진다', () => {
    expect(Object.keys(GAME_MAPS)).toEqual(expect.arrayContaining(['interpreter', 'cross']));
    expect(G.maps.gate!.warps.some((w) => w.to === G.places.interp_yard)).toBe(true);
  });
  it('방은 서로 막혀 있고, 방마다 그 방의 장소와 다음 문에 걸어서 닿는다', () => {
    const rooms: [string, string[], string][] = [
      ['interp_yard', ['interp_front'], 'gate_east'],
      ['r1_in', ['interp_r1_spot', 'respawn_interpreter'], 'r2_in'],
      ['r2_in', ['jug_spot', 'r2_center', 'interp_r2_spot', 'r2_dust_1', 'r2_dust_2', 'r2_dust_3', 'r2_dust_4'], 'r3_in'],
      ['r3_in', ['passion_spot', 'patience_spot', 'interp_r3_spot'], 'r4_in'],
      ['r4_in', ['quencher_spot', 'oil_spot', 'oil_man_spot', 'interp_r4_spot'], 'r5_in'],
      ['r5_in', ['r5_guard_1', 'r5_guard_2', 'r5_guard_3', 'valiant_spot', 'interp_r5_spot', 'palace_door'], 'r6_in'],
      ['r6_in', ['caged_spot', 'dreamer_spot', 'interp_r6_spot'], 'cross_west'],
    ];
    for (const [entry, inside, next] of rooms) {
      const r = reachable('interpreter', G.places[entry]!);
      for (const p of inside) expect(r.has(key(p)), `${entry}: ${p}`).toBe(true);
      const w = door('interpreter', next);
      expect(r.has(`${w.x},${w.y}`), `${entry} → ${next}`).toBe(true);
      for (const [other] of rooms) if (other !== entry) expect(r.has(key(other)), `${entry}에서 ${other}`).toBe(false);
    }
  });
  it('불 방의 기름 붓는 자리는 앞쪽에서 곧장 갈 수 없고 동쪽 끝 틈으로 돌아가야 한다', () => {
    const t = G.maps.interpreter!.tiles;
    const gap = 22 * t.width + 47;
    expect(t.solid![gap]).toBe(0);
    const closed = { ...t, solid: t.solid!.map((v, i) => (i === gap ? 1 : v)) };
    expect(reachable('interpreter', G.places.r4_in!).has(key('oil_spot'))).toBe(true);
    expect(reachable('interpreter', G.places.r4_in!, closed).has(key('oil_spot'))).toBe(false);
  });
  it('십자가 길: 서쪽 입구에서 십자가·무덤 입구·언덕 아래·동쪽 끝까지, 빛나는 이들이 기다리는 곳은 못 간다', () => {
    const r = reachable('cross', G.places.cross_west!);
    for (const p of ['cross_spot', 'sepulchre', 'shining_1', 'shining_2', 'shining_3', 'sleepers_meet', 'simple_spot', 'formalist_meet', 'formalist_drop', 'formalist_wait', 'hypocrisy_wait', 'cross_east']) expect(r.has(key(p)), p).toBe(true);
    for (const p of ['shining_home_1', 'formalist_home', 'hypocrisy_home']) expect(r.has(key(p)), p).toBe(false);
  });
});

describe('해석자의 집', () => {
  it('잠긴 문은 플래그가 켜지기 전엔 밟아도 그대로다', () => {
    let s = skip(tick(goTo(atInterpreter(), 'interp_front')));
    expect(near(s, 'r1_in')).toBe(true);
    s = { ...s, story: { ...s.story, flags: { ...s.story.flags, interp_r1: false } } };
    const w = door('interpreter', 'r2_in');
    s = tick(at(s, 'interpreter', w.x, w.y), 3);
    expect(Math.floor(s.players[P]!.x)).toBe(w.x);
    s = { ...s, story: { ...s.story, flags: { ...s.story.flags, interp_r1: true } } };
    s = tick(s, 1);
    expect(near(s, 'r2_in')).toBe(true);
  });

  it('여섯 방을 차례로 풀고 십자가 길로 나간다', () => {
    let s = skip(tick(goTo(atInterpreter(), 'interp_front')));
    expect(s.story.flags[codexFlag('interpreter')]).toBe(true);
    expect(s.story.flags.interp_r1).toBe(true);

    // ② 먼지 방: 먼지는 칼로 베이지 않는다 → 물동이를 찾아 뿌린다
    s = through(s, 'interpreter', 'r2_in');
    expect(s.npcs.interpreter!.x).toBeGreaterThan(26);
    const dust = () => Object.values(s.combat.monsters).filter((m) => m.kind === 'dust' && m.mode !== 'dead');
    expect(dust()).toHaveLength(4);
    let locked = tick(at(s, 'interpreter', door('interpreter', 'r3_in').x, 8), 2);
    expect(near(locked, 'r3_in')).toBe(false);
    s = skip(tick(goTo(s, 'jug_spot')));
    expect(has(s, 'water_jug')).toBe(true);
    s = tick(goTo(s, 'r2_center'), 1, [{ type: 'use_item', playerId: P, itemId: 'water_jug' }]);
    s = skip(s);
    expect(has(s, 'water_jug')).toBe(false);
    expect(dust()).toHaveLength(0);
    expect(s.story.flags.interp_r2).toBe(true);

    // ③ 성급과 참음: 건너뛰면 첫 대답(참음)
    s = through(s, 'interpreter', 'r3_in');
    expect(s.story.flags.r3_patience).toBe(true);
    expect(s.story.flags.interp_r3).toBe(true);

    // ④ 불 방: 벽 뒤를 찾아야 서쪽 문이 열린다
    s = through(s, 'interpreter', 'r4_in');
    expect(s.story.flags.fire_seen).toBe(true);
    locked = tick(at(s, 'interpreter', 36, 26), 2);
    expect(near(locked, 'r5_in')).toBe(false);
    s = skip(tick(goTo(s, 'oil_spot')));
    expect(s.story.flags[codexFlag('word_fire')]).toBe(true);
    expect(s.story.flags.interp_r4).toBe(true);

    // ⑤ 궁전 문: 무장한 자 셋(싸움은 따로 시험), 다 쓰러뜨리면 노래
    s = through(s, 'interpreter', 'r5_in');
    expect(Object.values(s.combat.monsters).filter((m) => m.kind === 'palace_guard')).toHaveLength(3);
    s = { ...s, combat: { ...s.combat, monsters: {} }, story: { ...s.story, flags: { ...s.story.flags, [clearedFlag('palace_guards')]: true } } };
    s = skip(tick(s));
    expect(s.story.flags.interp_r5).toBe(true);

    // ⑥ 쇠창살과 꿈 → 십자가 단계
    s = through(s, 'interpreter', 'r6_in');
    expect(s.story.flags.interp_r6).toBe(true);
    expect(s.story.stage).toBe('cross');
    expect(has(s, 'burden')).toBe(true);
    s = through(s, 'interpreter', 'cross_west');
    expect(s.players[P]!.map).toBe('cross');
    expect(validateWorldState(s)).toEqual([]);
  });
});

describe('십자가와 언덕 아래', () => {
  const atCross = () => {
    let s = skip(tick(createWorld(9, G)));
    s = { ...s, story: { ...s.story, stage: 'cross' } };
    return goTo(s, 'cross_west');
  };
  it('십자가 앞에서 짐이 떨어지고, 두루마리를 받고, 달리기·구르기·돌진이 열린다', () => {
    let s = atCross();
    expect(relicsOf(s.inventories[P], G).noRun).toBe(true);
    s = skip(tick(goTo(s, 'cross_spot')));
    expect(has(s, 'burden')).toBe(false);
    expect(has(s, 'scroll')).toBe(true);
    const r = relicsOf(s.inventories[P], G);
    expect(r.noRun || r.noRoll).toBeFalsy();
    expect(s.combat.players[P]!.unlocked.dash).toBe(true);
    for (const id of ['cross', 'shining_ones', 'scroll']) expect(s.story.flags[codexFlag(id)], id).toBe(true);
    expect(s.story.stage).toBe('hill');
    expect(statusView(s, G, P).goal).toMatch(/고난의 언덕/);
    // 빛나는 이들은 떠났다
    expect(s.npcs.shining_1!.x).toBeLessThan(G.places.shining_home_1!.x + 2);
    expect(s.npcs.shining_1!.y).toBeLessThan(7);

    // 짐이 없으니 같은 거리를 더 빨리 걷는다
    const before = s.players[P]!.x;
    s = tick(s, 20, [{ type: 'move', playerId: P, dx: 1, dy: 0 }]);
    expect(s.players[P]!.x - before).toBeGreaterThan(3.5);

    s = skip(tick(goTo(s, 'sleepers_meet')));
    expect(s.story.flags[codexFlag('sleepers')]).toBe(true);
    s = skip(tick(goTo(s, 'formalist_meet')));
    expect(s.story.flags[codexFlag('formalist')]).toBe(true);
    s = tick(s, 200);
    expect(s.npcs.formalist!.map).toBe('cross');
    expect(Math.round(s.npcs.formalist!.x - 0.5)).toBe(G.places.formalist_wait!.x);
    expect(validateWorldState(s)).toEqual([]);
  });
});

describe('궁전 문지기(짐을 진 채로)', () => {
  it('예고를 보고 물러났다가 붙어 치는 단순한 봇이 셋을 다 쓰러뜨린다', () => {
    for (const seed of [2, 6]) {
      let s = createWorld(seed, G);
      s = skip(tick(s));
      s = { ...s, story: { ...s.story, stage: 'interpreter', flags: { ...s.story.flags, interp_r1: true, interp_r2: true, interp_r3: true, interp_r4: true } } };
      s = skip(tick(goTo(s, 'r5_in')));
      let lowest = 100;
      for (let t = 0; t < 3000 && !s.story.flags[clearedFlag('palace_guards')]; t++) {
        const me = s.players[P]!;
        const alive = Object.values(s.combat.monsters).filter((m) => m.kind === 'palace_guard' && m.mode !== 'dead');
        const m = alive.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0]!;
        const dx = m.x - me.x, dy = m.y - me.y, d = Math.hypot(dx, dy);
        const threat = alive.some((g) => g.pattern && g.stepIndex === 0 && Math.hypot(g.x - me.x, g.y - me.y) < 2.6);
        const cmd: Command = threat
          ? { type: 'move', playerId: P, dx: -Math.sign(Math.round(dx)) || 1, dy: -Math.sign(Math.round(dy)) }
          : d > 1.2 ? { type: 'move', playerId: P, dx: Math.sign(Math.round(dx)), dy: Math.sign(Math.round(dy)) }
          : { type: 'combat', playerId: P, action: 'attack', aim: { x: dx / d, y: dy / d } };
        s = skip(tick(s, 1, [cmd]));
        lowest = Math.min(lowest, s.combat.players[P]!.hp);
      }
      expect(s.story.flags[clearedFlag('palace_guards')], `seed ${seed}`).toBe(true);
      s = skip(tick(s));
      expect(s.story.flags.interp_r5).toBe(true);
      expect(lowest, `seed ${seed}`).toBeGreaterThan(0);
    }
  });
});
