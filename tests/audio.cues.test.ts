import { describe, expect, it } from 'vitest';
import { CONTENT, GAME_CONTENT, TILED_MAPS } from '../src/content';
import surfaces from '../src/content/maps/surfaces.json';
import { createWorld, step } from '../src/sim/core/step';
import type { WorldState } from '../src/sim/core/types';
import type { GameContent } from '../src/sim/content/types';
import { surfaceAt, surfaceTable, uiCues, worldCues, type StepMap } from '../src/game/audio/cues';
import { validateStory } from '../src/sim/story/validate';
import { validateWorldState } from '../src/save/validate';

const P = 'p1';
const keys = (c: { key: string }[]) => c.map((x) => x.key);
const world = () => createWorld(1, CONTENT, P);
const withPlayer = (s: WorldState, patch: Partial<WorldState['players'][string]>): WorldState => ({ ...s, players: { ...s.players, [P]: { ...s.players[P]!, ...patch } } });

describe('상태 변화 → 효과음', () => {
  it('처음 프레임(prev 없음)은 상태 변화 소리를 내지 않는다', () => {
    expect(worldCues(null, world(), [], P)).toEqual([]);
  });

  it('맵이 바뀌면 문 소리, 앉기·일어나기', () => {
    const a = world();
    expect(keys(worldCues(a, withPlayer(a, { map: 'shop' }), [], P))).toContain('door');
    const seated = { ...a, interact: { ...a.interact, seated: { [P]: { object: 'x', fromX: 0, fromY: 0 } } } };
    expect(keys(worldCues(a, seated, [], P))).toEqual(['sit']);
    expect(keys(worldCues(seated, a, [], P))).toEqual(['stand']);
  });

  it('분수 첨벙·모닥불 뜨거움', () => {
    const a = world();
    const splash = { ...a, interact: { ...a.interact, bubbles: { [P]: { text: '첨벙', until: 99, fx: 'splash' } } } };
    expect(keys(worldCues(a, splash, [], P))).toEqual(['fountain_splash']);
    const hot = { ...a, interact: { ...a.interact, pushes: { [P]: { dx: 1, dy: 0, ticks: 4 } } } };
    expect(keys(worldCues(a, hot, [], P))).toEqual(['fire_hot']);
  });

  it('전투 이벤트: 내 것만, 몬스터 피격은 위치로 좌우', () => {
    const a = world();
    const cues = worldCues(a, a, [
      { type: 'swing', playerId: P, combo: 2 },
      { type: 'swing', playerId: 'p2', combo: 1 },
      { type: 'hit', target: 'monster', id: 'm', damage: 3, x: a.players[P]!.x + 8, y: 0, heavy: true },
      { type: 'hit', target: 'player', id: P, damage: 3, x: 0, y: 0, heavy: false },
      { type: 'counter', playerId: P, monsterId: 'm' },
      { type: 'down', playerId: P },
      { type: 'monster_dead', monsterId: 'none' },
    ], P);
    expect(keys(cues)).toEqual(['slash', 'hit', 'hurt', 'counter', 'player_down', 'monster_die']);
    expect(cues[0]!.opts?.variant).toBe(2);
    expect(cues[1]!.opts).toMatchObject({ variant: 1, pan: 1 });
  });

  it('구르기가 시작될 때 한 번', () => {
    const a = world();
    const pc = a.combat.players[P]!;
    const rolling = { ...a, combat: { ...a.combat, players: { [P]: { ...pc, action: { ...pc.action, kind: 'roll' as const } } } } };
    expect(keys(worldCues(a, rolling, [], P))).toEqual(['roll']);
    expect(keys(worldCues(rolling, rolling, [], P))).toEqual([]);
  });

  it('창 열고 닫기', () => {
    const closed = { bag: false, menu: false, shop: false, decor: false };
    expect(keys(uiCues(closed, { ...closed, bag: true }))).toEqual(['bag_open']);
    expect(keys(uiCues({ ...closed, menu: true }, closed))).toEqual(['menu_close']);
    expect(uiCues(closed, closed)).toEqual([]);
  });
});

describe('걸음 바닥재', () => {
  const table = surfaceTable((surfaces as { steps: Record<string, number[]> }).steps);
  const maps = TILED_MAPS as unknown as Record<string, StepMap>;

  it('바닥재 표가 생성물에 있다(npm run assets)', () => {
    for (const k of ['grass', 'dirt', 'wood', 'sand', 'stone']) expect((surfaces as { steps: Record<string, number[]> }).steps[k]!.length, k).toBeGreaterThan(0);
  });

  it('임시 맵의 풀밭 바닥은 풀 소리', () => {
    const m = maps.placeholder!;
    const seen: Record<string, number> = {};
    for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
      const k = surfaceAt(m, table, x + 0.5, y + 0.5, true);
      seen[k] = (seen[k] ?? 0) + 1;
    }
    expect(seen.grass).toBeGreaterThan(500);
  });

  it('맵 밖·모르는 맵은 바깥이면 흙, 실내면 나무', () => {
    expect(surfaceAt(undefined, table, 0, 0, true)).toBe('dirt');
    expect(surfaceAt(maps.placeholder, table, -5, -5, false)).toBe('wood');
  });
});

describe('컷신 음악 요청(music 액션)', () => {
  const content: GameContent = {
    ...GAME_CONTENT,
    story: {
      stages: GAME_CONTENT.story!.stages,
      events: {
        m: { id: 'm', trigger: { on: 'auto' }, actions: [{ type: 'music', key: 'festival' }, { type: 'set_flag', flag: 'music_set' }] },
        off: { id: 'off', trigger: { on: 'auto', flag: 'music_set' }, actions: [{ type: 'wait', ms: 100 }, { type: 'music', key: 'auto' }] },
      },
    },
  };

  it('즉시 적용되어 컷신이 끝나도 남고, auto로 해제된다. 저장 검증도 통과', () => {
    let s = createWorld(1, content, P);
    s = step(s, [], content);
    expect(s.story.music).toBe('festival');
    expect(validateWorldState(s)).toEqual([]);
    for (let i = 0; i < 10; i++) s = step(s, [], content);
    expect(s.story.music).toBeUndefined();
    expect('music' in s.story).toBe(false);
  });

  it('없는 음악 키는 콘텐츠 검증에서 거부', () => {
    const bad: GameContent = { ...content, story: { stages: GAME_CONTENT.story!.stages, events: { x: { id: 'x', trigger: { on: 'auto' }, actions: [{ type: 'music', key: 'disco' as 'auto' }] } } } };
    expect(validateStory(bad).join()).toContain('없는 음악');
    // 이 묶음의 이벤트 두 개만 두면 프롤로그 NPC 대사가 쓰는 플래그(shop_burning 등)를 켜는 이벤트가 빠진다
    const withGame: GameContent = { ...content, story: { ...GAME_CONTENT.story!, events: { ...GAME_CONTENT.story!.events, ...content.story!.events } } };
    expect(validateStory(withGame)).toEqual([]);
  });
});
