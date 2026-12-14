import { describe, expect, it } from 'vitest';
import { createWorld, step } from '../src/sim/core/step';
import type { GameContent } from '../src/sim/content/types';
import { PLAYER_SPEED_TILES_PER_SEC, RUN_SPEED_MULTIPLIER, type TileMap } from '../src/sim/systems/movement';
import { TICKS_PER_SECOND } from '../src/sim/systems/time';
import { BODY } from '../src/sim/systems/collision';
import { interpolateWorld, SNAP_TILES } from '../src/game/interp';

const SIZE = 12;
const open: TileMap = {
  width: SIZE,
  height: SIZE,
  blocked: Array.from({ length: SIZE }, (_, y) => Array.from({ length: SIZE }, (_, x) => x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1)),
};
const EMPTY: GameContent = { maps: { placeholder: { tiles: open, warps: [] } }, places: {}, npcs: {}, items: {} };
const start = () => createWorld(1, EMPTY, 'p1', { x: 2.5, y: 5.5 });
const go = (run: boolean | undefined, ticks = 1) => {
  let s = start();
  for (let i = 0; i < ticks; i++) s = step(s, [{ type: 'move', playerId: 'p1', dx: 1, dy: 0, run }], EMPTY);
  return s;
};

describe('달리기(Shift)', () => {
  it('걷기 속도는 그대로(run 없음 = 옛 명령)', () => {
    expect(go(undefined).players.p1!.x - 2.5).toBeCloseTo(PLAYER_SPEED_TILES_PER_SEC / TICKS_PER_SECOND, 9);
    expect(go(false).players.p1!.x).toBe(go(undefined).players.p1!.x);
  });
  it('run이면 1틱에 RUN_SPEED_MULTIPLIER배', () => {
    expect(RUN_SPEED_MULTIPLIER).toBeCloseTo(1.6, 9);
    expect(go(true).players.p1!.x - 2.5).toBeCloseTo((PLAYER_SPEED_TILES_PER_SEC * RUN_SPEED_MULTIPLIER) / TICKS_PER_SECOND, 9);
  });
  it('달려도 벽은 못 뚫고 벽에 붙는다', () => {
    const s = go(true, 80);
    expect(s.players.p1!.x).toBeLessThanOrEqual(SIZE - 1 - BODY.halfW + 1e-9);
    expect(s.players.p1!.x).toBeGreaterThan(SIZE - 1 - BODY.halfW - 0.01);
  });
  it('입력 없이 run만 눌러도 움직이지 않는다', () => {
    const s = step(start(), [{ type: 'move', playerId: 'p1', dx: 0, dy: 0, run: true }], EMPTY);
    expect(s.players.p1!.x).toBe(2.5);
    expect(s.players.p1!.moving).toBe(false);
  });
  it('정지 중에는 달려도 멈춰 있다', () => {
    let s = step(start(), [{ type: 'set_paused', paused: true }], EMPTY);
    s = step(s, [{ type: 'move', playerId: 'p1', dx: 1, dy: 0, run: true }], EMPTY);
    expect(s.players.p1!.x).toBe(2.5);
  });
  it('같은 입력이면 결과가 같다(결정성)', () => {
    expect(JSON.stringify(go(true, 30))).toBe(JSON.stringify(go(true, 30)));
  });
});

describe('렌더 보간(src/game/interp)', () => {
  it('prev→curr 사이를 alpha로 섞는다', () => {
    const prev = start();
    const curr = step(prev, [{ type: 'move', playerId: 'p1', dx: 1, dy: 0, run: true }], EMPTY);
    const half = interpolateWorld(prev, curr, 0.5).players.p1!;
    expect(half.x).toBeCloseTo((prev.players.p1!.x + curr.players.p1!.x) / 2, 9);
    expect(interpolateWorld(prev, curr, 0).players.p1!.x).toBe(prev.players.p1!.x);
    expect(interpolateWorld(prev, curr, 1).players.p1!.x).toBe(curr.players.p1!.x);
    // 시뮬 상태는 건드리지 않는다
    expect(curr.players.p1!.x).toBeGreaterThan(prev.players.p1!.x);
  });
  it('맵이 바뀌거나 크게 순간이동하면 보간하지 않는다', () => {
    const prev = start();
    const far = { ...prev, players: { p1: { ...prev.players.p1!, x: prev.players.p1!.x + SNAP_TILES + 0.1 } } };
    expect(interpolateWorld(prev, far, 0.5).players.p1!.x).toBe(far.players.p1!.x);
    const other = { ...prev, players: { p1: { ...prev.players.p1!, map: 'house', x: 3 } } };
    expect(interpolateWorld(prev, other, 0.5).players.p1!.x).toBe(3);
  });
  it('prev가 없으면 curr 그대로', () => {
    const s = start();
    expect(interpolateWorld(null, s, 0.3)).toBe(s);
  });
});
