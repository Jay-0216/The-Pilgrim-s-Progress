// 게임 전체가 쓰는 설정 한 벌(localStorage). 화면·소리·입력은 여기서 값을 읽고 바뀌면 구독으로 따라간다.
import { SettingsStore, defaultSettings, effectiveVolume, type Settings, type StorageLike } from '../../settings/settings';
import { actionKeyLabel, DEFAULT_KEYS, keyLabel, type ActionId, type KeyMap } from '../../settings/keymap';

let store: SettingsStore | null = null;

function localStorageOrNull(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null; // 사생활 모드 등: 이번 실행 동안만 기억
  }
}

export function settingsStore(): SettingsStore {
  if (!store) {
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    store = new SettingsStore(localStorageOrNull(), defaultSettings({ reducedMotion }));
    applyTextScale(store.get());
    store.subscribe(applyTextScale);
  }
  return store;
}

export function getSettings(): Settings {
  return settingsStore().get();
}

export function onSettings(fn: (s: Settings) => void): () => void {
  return settingsStore().subscribe(fn);
}

/** DOM UI 글자 크기: 각 UI 루트의 font-size에 var(--text-scale)을 곱한다 */
function applyTextScale(s: Settings): void {
  document.documentElement.style.setProperty('--text-scale', String(s.textScale));
}

/** 소리 종류별 실제 음량(전체 × 종류, 0~1) */
export function volumeOf(kind: 'music' | 'sfx'): number {
  return effectiveVolume(getSettings(), kind);
}

/** 동작의 대표 키 이름(안내 문구용, 예: "J") */
export function keyName(action: ActionId): string {
  return actionKeyLabel(getSettings().keys, action);
}

/** 동작의 두 칸 키 이름(예: "; 또는 F"). 보조 칸이 비면 대표 키만 */
export function keyNames(action: ActionId, keys: KeyMap = getSettings().keys): string {
  const names = keys[action].filter((c): c is string => !!c).map((c) => keyLabel(c));
  return names.length > 0 ? [...new Set(names)].join(' 또는 ') : keyLabel(null);
}

/**
 * 대사의 {key:동작}·{keys:동작}을 지금 설정의 키 이름으로(모르는 동작은 그대로).
 * 브라우저 밖(시뮬 테스트)에서는 기본 키로
 */
export function fillKeyNames(text: string): string {
  if (!text.includes('{key')) return text;
  const keys = typeof window === 'undefined' ? DEFAULT_KEYS : getSettings().keys;
  return text.replace(/\{(keys?):([a-zA-Z]+)\}/g, (whole, kind: string, id: string) => {
    if (!(id in keys)) return whole;
    return kind === 'keys' ? keyNames(id as ActionId, keys) : actionKeyLabel(keys, id as ActionId);
  });
}

/**
 * 연출(오프닝 등)이 읽는 공개 지점. src/cinematic/은 이 함수와 onSettings만 쓰면 된다.
 * - musicVolume/sfxVolume: 0~1(전체 음량을 이미 곱했다). 마스터 GainNode에 곱하면 된다.
 * - reduceShake: 화면 흔들림을 끄거나 크게 줄인다. reduceFlash: 흰 섬광·번개 번쩍임을 어둡고 짧게.
 */
export interface CinematicPrefs {
  musicVolume: number;
  sfxVolume: number;
  reduceShake: boolean;
  reduceFlash: boolean;
}

export function cinematicPrefs(): CinematicPrefs {
  const s = getSettings();
  return { musicVolume: effectiveVolume(s, 'music'), sfxVolume: effectiveVolume(s, 'sfx'), reduceShake: s.reduceShake, reduceFlash: s.reduceFlash };
}
