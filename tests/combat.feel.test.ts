import { describe, expect, it } from 'vitest';
import { FEEL, TimeFeel } from '../src/game/combat/feel';
import { COMBAT_ACTIONS } from '../src/game/combat/input';
import { ACTIONS } from '../src/settings/keymap';
import { combatMessage } from '../src/game/combat/messages';
import { CONTENT } from '../src/content';

describe('타격감 시간 조절', () => {
  it('몬스터 타격 → 히트스톱 동안 시뮬 시간 0, 이후 정상', () => {
    const f = new TimeFeel({ reducedMotion: false, playerId: 'p1' });
    const req = f.react([{ type: 'hit', target: 'monster', id: 'm', damage: 24, x: 0, y: 0, heavy: true }]);
    expect(req.shake).toBeDefined();
    expect(f.scale(50)).toBe(0);
    expect(f.scale(50)).toBe(0); // 90ms
    expect(f.scale(50)).toBe(50);
  });
  it('반격·완벽 회피 → 슬로우, 줄어든 동작이면 흔들림이 약하다', () => {
    const f = new TimeFeel({ reducedMotion: false, playerId: 'p1' });
    f.react([{ type: 'counter', playerId: 'p1', monsterId: 'm' }]);
    expect(f.scale(100)).toBeCloseTo(100 * FEEL.slowScale);
    const calm = new TimeFeel({ reducedMotion: true, playerId: 'p1' });
    const a = new TimeFeel({ reducedMotion: false, playerId: 'p1' }).react([{ type: 'hit', target: 'player', id: 'p1', damage: 10, x: 0, y: 0, heavy: false }]);
    const b = calm.react([{ type: 'hit', target: 'player', id: 'p1', damage: 10, x: 0, y: 0, heavy: false }]);
    expect(b.shake!.intensity).toBeLessThan(a.shake!.intensity);
    expect(b.flash!.ms).toBeLessThan(a.flash!.ms);
  });
});

describe('설정: 흔들림·번쩍임 줄이기', () => {
  const hurt = [{ type: 'hit', target: 'player', id: 'p1', damage: 10, x: 0, y: 0, heavy: false }] as const;
  it('흔들림 줄이기는 흔들림만 약하게', () => {
    let motion = { reduceShake: false, reduceFlash: false };
    const f = new TimeFeel({ reducedMotion: false, playerId: 'p1', motion: () => motion });
    const a = f.react([...hurt]);
    motion = { reduceShake: true, reduceFlash: false };
    const b = f.react([...hurt]);
    expect(b.shake!.intensity).toBeLessThan(a.shake!.intensity / 2);
    expect(b.flash).toEqual(a.flash);
  });
  it('번쩍임 줄이기는 화면 번쩍임을 없앤다(반격 포함)', () => {
    const f = new TimeFeel({ reducedMotion: false, playerId: 'p1', motion: () => ({ reduceShake: false, reduceFlash: true }) });
    expect(f.react([...hurt]).flash).toBeUndefined();
    expect(f.react([{ type: 'counter', playerId: 'p1', monsterId: 'm' }]).flash).toBeUndefined();
  });
});

describe('입력·문구', () => {
  it('전투 동작은 모두 키 설정 표에 있다(키 충돌은 settings 테스트가 본다)', () => {
    for (const a of COMBAT_ACTIONS) expect(ACTIONS.some((x) => x.id === a)).toBe(true);
  });
  it('해금 안 된 기술 안내는 개발 빌드에서만 F2를 알려 준다', () => {
    const e = { type: 'denied', playerId: 'p1', reason: 'locked' } as const;
    expect(combatMessage(e, 'p1', true)).toMatch(/F2/);
    expect(combatMessage(e, 'p1', false)).not.toMatch(/F2/);
    expect(combatMessage({ type: 'denied', playerId: 'p1', reason: 'cooldown' }, 'p1', true)).toBeNull();
  });
});

describe('기절 안내: 잃은 가방 음식', () => {
  it('잃은 음식 이름과 개수를 적고, 안 잃었으면 덧붙이지 않는다', () => {
    const lost = combatMessage({ type: 'wake', playerId: 'p1', lost: [{ id: 'rice_ball', count: 1 }, { id: 'apple', count: 2 }] }, 'p1', false, CONTENT.items);
    expect(lost).toMatch(/주먹밥 1개, 사과 2개를 잃었다/);
    expect(combatMessage({ type: 'wake', playerId: 'p1', lost: [] }, 'p1', false, CONTENT.items)).not.toMatch(/잃었다/);
  });
});
