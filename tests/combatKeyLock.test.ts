// 전투 중 키 잠금: 전투 중엔 이동·전투 키만 먹히고, 가방·메뉴 같은 키는 무시된다.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { allowedInCombat, isAction, setCombatKeyLock } from '../src/game/input/keys';
import { ACTIONS, DEFAULT_KEYS, type ActionId } from '../src/settings/keymap';

const press = (code: string) => ({ code, key: '', ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: null }) as unknown as KeyboardEvent;
const keyOf = (a: ActionId) => DEFAULT_KEYS[a][0]!;

beforeAll(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', { documentElement: { style: { setProperty() {} } } });
});
afterAll(() => vi.unstubAllGlobals());
afterEach(() => setCombatKeyLock(false));

describe('전투 중 키 잠금', () => {
  it('잠그지 않으면 모든 동작이 평소대로 먹힌다', () => {
    for (const a of ACTIONS) expect(isAction(press(keyOf(a.id)), a.id)).toBe(true);
  });

  it('전투 중엔 이동·달리기·전투 키만 먹힌다', () => {
    setCombatKeyLock(true);
    for (const a of ACTIONS) {
      const ok = a.group === 'move' || a.group === 'combat';
      expect(allowedInCombat(a.id)).toBe(ok);
      expect(isAction(press(keyOf(a.id)), a.id)).toBe(ok);
    }
  });

  it('전투 근처에서 자주 잘못 눌리는 키(가방·메뉴·정지·말 걸기)는 막힌다', () => {
    setCombatKeyLock(true);
    for (const a of ['bag', 'menu', 'pause', 'interact'] as ActionId[]) {
      expect(isAction(press(keyOf(a)), a)).toBe(false);
    }
    // 전투하기 끄기(I)·공격·구르기는 그대로
    expect(isAction(press(keyOf('stance')), 'stance')).toBe(true);
    expect(isAction(press(keyOf('attack')), 'attack')).toBe(true);
    expect(isAction(press(keyOf('roll')), 'roll')).toBe(true);
  });

  it('전투가 끝나 잠금을 풀면 다시 먹힌다', () => {
    setCombatKeyLock(true);
    expect(isAction(press(keyOf('bag')), 'bag')).toBe(false);
    setCombatKeyLock(false);
    expect(isAction(press(keyOf('bag')), 'bag')).toBe(true);
  });
});
