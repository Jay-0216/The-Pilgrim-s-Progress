import { describe, expect, it, vi } from 'vitest';
import {
  ACTIONS,
  DEFAULT_KEYS,
  actionsFor,
  findConflicts,
  isReserved,
  keyLabel,
  rebind,
  type ActionId,
} from '../src/settings/keymap';
import {
  SETTINGS_STORAGE_KEY,
  SETTINGS_VERSION,
  SettingsStore,
  defaultSettings,
  effectiveVolume,
  sanitizeSettings,
  TEXT_SCALES,
} from '../src/settings/settings';

class FakeStorage {
  data = new Map<string, string>();
  fail = false;
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.fail) throw new Error('quota');
    this.data.set(k, v);
  }
}

describe('키맵 기본값', () => {
  it('모든 동작에 기본 키가 있고 서로 겹치지 않는다', () => {
    for (const a of ACTIONS) expect(DEFAULT_KEYS[a.id][0]).toBeTruthy();
    expect(findConflicts(DEFAULT_KEYS)).toEqual([]);
  });
  it('기본 키는 예약 키가 아니다', () => {
    for (const a of ACTIONS) for (const code of DEFAULT_KEYS[a.id]) if (code) expect(isReserved(code)).toBe(false);
  });
  it('코드 → 동작 찾기(보조 키 포함)', () => {
    expect(actionsFor(DEFAULT_KEYS, 'KeyW')).toEqual(['up']);
    expect(actionsFor(DEFAULT_KEYS, 'ArrowUp')).toEqual(['up']);
    expect(actionsFor(DEFAULT_KEYS, 'KeyZ')).toEqual([]);
    // 달리기: 양쪽 Shift(겹치는 동작 없음)
    expect(DEFAULT_KEYS.run).toEqual(['ShiftLeft', 'ShiftRight']);
    expect(actionsFor(DEFAULT_KEYS, 'ShiftLeft')).toEqual(['run']);
    expect(actionsFor(DEFAULT_KEYS, 'ShiftRight')).toEqual(['run']);
  });
});

describe('키 재지정', () => {
  it('빈 키에 넣으면 충돌 없음', () => {
    const r = rebind(DEFAULT_KEYS, 'attack', 0, 'KeyZ');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.keys.attack[0]).toBe('KeyZ');
    expect(r.conflicts).toEqual([]);
    // 원본은 그대로(불변)
    expect(DEFAULT_KEYS.attack[0]).toBe('KeyJ');
  });

  it('다른 동작의 키를 넣으면 충돌을 알려 주고 findConflicts에도 나온다', () => {
    const r = rebind(DEFAULT_KEYS, 'attack', 0, 'KeyE');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.conflicts).toEqual(['interact']);
    expect(findConflicts(r.keys)).toEqual([{ code: 'KeyE', actions: ['interact', 'attack'] }]);
  });

  it('같은 동작의 다른 칸에 있던 키면 그 칸을 비운다(중복 아님)', () => {
    const r = rebind(DEFAULT_KEYS, 'up', 1, 'KeyW');
    expect(r.ok && r.keys.up).toEqual([null, 'KeyW']);
    expect(r.ok && r.conflicts).toEqual([]);
  });

  it('예약 키(Esc·Enter·Space·숫자 1~4)는 거절', () => {
    for (const code of ['Escape', 'Enter', 'Space', 'Digit1', 'Digit4', 'NumpadEnter']) {
      expect(rebind(DEFAULT_KEYS, 'attack', 0, code)).toMatchObject({ ok: false, reason: 'reserved' });
    }
  });

  it('null이면 칸을 비운다', () => {
    const r = rebind(DEFAULT_KEYS, 'up', 1, null);
    expect(r.ok && r.keys.up).toEqual(['KeyW', null]);
  });

  it('표시 이름', () => {
    expect(keyLabel('KeyW')).toBe('W');
    expect(keyLabel('Digit5')).toBe('5');
    expect(keyLabel('ArrowLeft')).toBe('←');
    expect(keyLabel('Tab')).toBe('Tab');
    expect(keyLabel('ShiftLeft')).toBe('왼쪽 Shift');
    expect(keyLabel(null)).toBe('—');
  });
});

describe('설정 정리(손상·구버전에도 기본값으로 채운다)', () => {
  const d = defaultSettings({ reducedMotion: false });

  it('기본값', () => {
    expect(d.volume).toEqual({ master: 0.8, music: 0.7, sfx: 0.8 });
    expect(d.reduceShake).toBe(false);
    expect(d.textScale).toBe(1);
    expect(d.aiMode).toBe('local');
    expect(defaultSettings({ reducedMotion: true })).toMatchObject({ reduceShake: true, reduceFlash: true });
  });

  it('쓰레기 값은 기본값으로', () => {
    expect(sanitizeSettings(null, d)).toEqual(d);
    expect(sanitizeSettings('x', d)).toEqual(d);
    const s = sanitizeSettings({ volume: { master: 3, music: -1, sfx: 'a' }, textScale: 7, aiMode: 'cloud', reduceShake: 'yes' }, d);
    expect(s.volume).toEqual({ master: 1, music: 0, sfx: 0.8 });
    expect(s.textScale).toBe(1);
    expect(s.aiMode).toBe('local');
    expect(s.reduceShake).toBe(false);
  });


  it('글자 크기는 가장 가까운 단계로', () => {
    expect(sanitizeSettings({ textScale: 1.16 }, d).textScale).toBe(1.15);
    expect(TEXT_SCALES).toContain(1);
  });

  it('키: 모르는 동작은 버리고, 잘못된·예약 키는 기본값으로, 빠진 동작은 기본값', () => {
    const s = sanitizeSettings({ keys: { attack: ['KeyZ', 'Escape'], up: [42], ghost: ['KeyQ'] } }, d);
    expect(s.keys.attack).toEqual(['KeyZ', null]);
    expect(s.keys.up).toEqual(DEFAULT_KEYS.up);
    expect(s.keys.down).toEqual(DEFAULT_KEYS.down);
    expect('ghost' in s.keys).toBe(false);
    // 달리기 키가 생기기 전의 저장 설정도 Shift 달리기를 받는다
    expect(s.keys.run).toEqual(['ShiftLeft', 'ShiftRight']);
  });
});

describe('SettingsStore', () => {
  it('저장하고 다시 읽는다', () => {
    const storage = new FakeStorage();
    const a = new SettingsStore(storage, defaultSettings({ reducedMotion: false }));
    a.update((s) => ({ ...s, volume: { ...s.volume, music: 0.25 }, textScale: 1.3 }));
    const b = new SettingsStore(storage, defaultSettings({ reducedMotion: false }));
    expect(b.get().volume.music).toBe(0.25);
    expect(b.get().textScale).toBe(1.3);
    expect(JSON.parse(storage.data.get(SETTINGS_STORAGE_KEY)!).version).toBe(SETTINGS_VERSION);
  });

  it('바뀌면 구독자에게 알린다(해제 가능)', () => {
    const store = new SettingsStore(null, defaultSettings({ reducedMotion: false }));
    const fn = vi.fn();
    const off = store.subscribe(fn);
    store.update((s) => ({ ...s, reduceFlash: true }));
    expect(fn).toHaveBeenCalledWith(expect.objectContaining({ reduceFlash: true }));
    off();
    store.update((s) => ({ ...s, reduceFlash: false }));
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('저장소가 실패해도 값은 바뀌고 오류를 알려 준다', () => {
    const storage = new FakeStorage();
    storage.fail = true;
    const store = new SettingsStore(storage, defaultSettings({ reducedMotion: false }));
    const ok = store.update((s) => ({ ...s, reduceShake: true }));
    expect(ok).toBe(false);
    expect(store.get().reduceShake).toBe(true);
  });

  it('손상된 저장 문자열은 기본값', () => {
    const storage = new FakeStorage();
    storage.data.set(SETTINGS_STORAGE_KEY, '{broken');
    const store = new SettingsStore(storage, defaultSettings({ reducedMotion: false }));
    expect(store.get()).toEqual(defaultSettings({ reducedMotion: false }));
  });

  it('기본값 복원(키만 / 전체)', () => {
    const store = new SettingsStore(null, defaultSettings({ reducedMotion: false }));
    store.update((s) => {
      const r = rebind(s.keys, 'attack', 0, 'KeyZ');
      return r.ok ? { ...s, keys: r.keys, textScale: 1.3 } : s;
    });
    store.resetKeys();
    expect(store.get().keys).toEqual(DEFAULT_KEYS);
    expect(store.get().textScale).toBe(1.3);
  });
});

describe('적용 값', () => {
  it('음량 = 전체 × 종류', () => {
    const s = { ...defaultSettings({ reducedMotion: false }), volume: { master: 0.5, music: 0.5, sfx: 1 } };
    expect(effectiveVolume(s, 'music')).toBeCloseTo(0.25);
    expect(effectiveVolume(s, 'sfx')).toBeCloseTo(0.5);
  });
});

// 타입만 확인(ActionId가 export되는지)
const _a: ActionId = 'attack';
void _a;

describe('설정 v1 → v2: 전투 조작 재배치', () => {
  const env = { reducedMotion: false };
  it('새 기본값: 한 줄 J·K·L·; + H, 반격 보조 F. 기본값끼리는 안 겹친다', () => {
    expect(DEFAULT_KEYS.attack[0]).toBe('KeyJ');
    expect(DEFAULT_KEYS.roll[0]).toBe('KeyK');
    expect(DEFAULT_KEYS.dash[0]).toBe('KeyL');
    expect(DEFAULT_KEYS.counter).toEqual(['Semicolon', 'KeyF']);
    expect(DEFAULT_KEYS.eat[0]).toBe('KeyH');
    expect(findConflicts(DEFAULT_KEYS)).toEqual([]);
  });
  it('옛 기본값 그대로인 키는 새 기본값으로 옮긴다', () => {
    const v1 = { version: 1, keys: { ...DEFAULT_KEYS, dash: ['KeyU', null], counter: ['KeyI', null] } };
    const s = sanitizeSettings(v1, defaultSettings(env));
    expect(s.version).toBe(SETTINGS_VERSION);
    expect(s.keys.dash).toEqual(['KeyL', null]);
    expect(s.keys.counter).toEqual(['Semicolon', 'KeyF']);
  });
  it('사용자가 바꾼 키는 그대로 두고, 겹치면 겹침 경고로 보인다', () => {
    // 먹기를 L로 바꿔 쓰던 사용자: 돌진은 새 기본 L로 옮겨져 둘이 겹친다
    const v1 = { version: 1, keys: { ...DEFAULT_KEYS, dash: ['KeyU', null], counter: ['KeyO', null], eat: ['KeyL', null] } };
    const s = sanitizeSettings(v1, defaultSettings(env));
    expect(s.keys.counter).toEqual(['KeyO', null]);
    expect(s.keys.eat).toEqual(['KeyL', null]);
    expect(findConflicts(s.keys).map((c) => c.code)).toContain('KeyL');
  });
  it('v2로 저장된 키는 옮기지 않는다(옛 기본값과 같아도 사용자가 고른 것)', () => {
    const v2 = { version: 2, keys: { ...DEFAULT_KEYS, dash: ['KeyU', null] } };
    expect(sanitizeSettings(v2, defaultSettings(env)).keys.dash).toEqual(['KeyU', null]);
  });
});

describe('대사의 키 이름 표시', () => {
  it('{key:x}는 대표 키, {keys:x}는 두 칸 모두(브라우저 밖은 기본 키), 모르는 동작은 그대로', async () => {
    const { fillKeyNames } = await import('../src/game/settings/runtime');
    expect(fillKeyNames('기본 베기는 {key:attack}!')).toBe('기본 베기는 J!');
    expect(fillKeyNames('닿기 직전에 {keys:counter}.')).toBe('닿기 직전에 ; 또는 F.');
    expect(fillKeyNames('{key:nope}')).toBe('{key:nope}');
  });
  it('대사 검사기는 키 표시를 허용한다', async () => {
    const { badPlaceholders } = await import('../src/sim/story/text');
    expect(badPlaceholders('{key:dash} 키를 누르면 · {keys:counter}')).toEqual([]);
  });
});
