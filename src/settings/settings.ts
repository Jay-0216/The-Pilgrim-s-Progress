// 게임 설정(월드와 별개, 브라우저 localStorage). 순수 TS: 저장소는 getItem/setItem만 있는 어댑터로 받는다.
import { ACTIONS, DEFAULT_KEYS, isKeyCode, isReserved, V1_DEFAULTS, type ActionId, type KeyMap, type KeySlots } from './keymap';

export const SETTINGS_STORAGE_KEY = 'pilgrims.settings';
/** 2: 전투 조작 재배치(돌진 L·반격 ;/F·꾸미기 V) */
export const SETTINGS_VERSION = 2;
/** 글자 크기 단계(DOM UI 전부에 곱한다) */
export const TEXT_SCALES = [0.9, 1, 1.15, 1.3] as const;
export const TEXT_SCALE_LABEL: Record<number, string> = { 0.9: '작게', 1: '보통', 1.15: '크게', 1.3: '아주 크게' };

export type AiModeSetting = 'local' | 'off';

export interface Settings {
  version: typeof SETTINGS_VERSION;
  /** 0~1 */
  volume: { master: number; music: number; sfx: number };
  keys: KeyMap;
  /** 화면 흔들림 줄이기(전투 카메라 흔들림·오프닝 흔들림) */
  reduceShake: boolean;
  /** 번쩍임 줄이기(전투 화면 번쩍임·번개·오프닝 섬광) */
  reduceFlash: boolean;
  textScale: number;
  /** 로컬 AI(개발 서버의 Ollama) 사용. 배포 빌드에서는 늘 꺼져 있다 */
  aiMode: AiModeSetting;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** reducedMotion: 처음 실행할 때 OS의 "동작 줄이기"를 따라 흔들림·번쩍임 줄이기를 켠다 */
export function defaultSettings(env: { reducedMotion: boolean }): Settings {
  return {
    version: SETTINGS_VERSION,
    volume: { master: 0.8, music: 0.7, sfx: 0.8 },
    keys: DEFAULT_KEYS,
    reduceShake: env.reducedMotion,
    reduceFlash: env.reducedMotion,
    textScale: 1,
    aiMode: 'local',
  };
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const unit = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

function cleanKeys(raw: unknown): KeyMap {
  const src = obj(raw);
  const out = {} as Record<ActionId, KeySlots>;
  for (const a of ACTIONS) {
    const v = src[a.id];
    if (!Array.isArray(v) || !v.some((c) => c === null || isKeyCode(c))) {
      out[a.id] = DEFAULT_KEYS[a.id];
      continue;
    }
    const pick = (c: unknown) => (isKeyCode(c) && !isReserved(c) ? c : null);
    const first = pick(v[0]);
    const second = pick(v[1]);
    out[a.id] = [first, second === first ? null : second];
  }
  return out;
}

/** v1 → v2: 옛 기본값 그대로인 키만 새 기본값으로(사용자가 바꾼 키는 유지) */
export function migrateKeysV1(keys: KeyMap): KeyMap {
  const out = { ...keys } as Record<ActionId, KeySlots>;
  for (const [id, old] of Object.entries(V1_DEFAULTS) as [ActionId, KeySlots][]) {
    const cur = keys[id];
    if (cur[0] === old[0] && cur[1] === old[1]) out[id] = DEFAULT_KEYS[id];
  }
  return out;
}

/** 저장된 값(무엇이든)을 쓸 수 있는 설정으로. 모르는·잘못된 값은 기본값. 옛 버전 키는 옮긴다 */
export function sanitizeSettings(raw: unknown, defaults: Settings): Settings {
  const s = obj(raw);
  const vol = obj(s.volume);
  const scale = typeof s.textScale === 'number' && Number.isFinite(s.textScale)
    ? TEXT_SCALES.reduce((best, x) => (Math.abs(x - (s.textScale as number)) < Math.abs(best - (s.textScale as number)) ? x : best), TEXT_SCALES[1] as number)
    : defaults.textScale;
  return {
    version: SETTINGS_VERSION,
    volume: { master: unit(vol.master, defaults.volume.master), music: unit(vol.music, defaults.volume.music), sfx: unit(vol.sfx, defaults.volume.sfx) },
    keys: 'keys' in s ? (typeof s.version === 'number' && s.version >= 2 ? cleanKeys(s.keys) : migrateKeysV1(cleanKeys(s.keys))) : defaults.keys,
    reduceShake: bool(s.reduceShake, defaults.reduceShake),
    reduceFlash: bool(s.reduceFlash, defaults.reduceFlash),
    textScale: Math.abs(scale - (s.textScale as number)) > 0.2 ? defaults.textScale : scale,
    aiMode: s.aiMode === 'off' || s.aiMode === 'local' ? s.aiMode : defaults.aiMode,
  };
}

export function effectiveVolume(s: Settings, kind: 'music' | 'sfx'): number {
  return s.volume.master * s.volume[kind];
}

/** 설정 한 벌 + 저장 + 구독. 저장 실패(사생활 모드·용량)해도 이번 실행 동안은 값이 유지된다 */
export class SettingsStore {
  private value: Settings;
  private readonly listeners = new Set<(s: Settings) => void>();

  constructor(
    private readonly storage: StorageLike | null,
    private readonly defaults: Settings,
  ) {
    let raw: unknown = null;
    try {
      const text = storage?.getItem(SETTINGS_STORAGE_KEY);
      raw = text ? JSON.parse(text) : null;
    } catch {
      raw = null;
    }
    this.value = raw ? sanitizeSettings(raw, defaults) : defaults;
  }

  get(): Settings {
    return this.value;
  }

  /** 바꾸고 저장. 저장에 실패하면 false(값은 바뀐다) */
  update(fn: (s: Settings) => Settings): boolean {
    this.value = sanitizeSettings(fn(this.value), this.defaults);
    for (const l of this.listeners) l(this.value);
    try {
      this.storage?.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.value));
      return true;
    } catch {
      return false;
    }
  }

  resetKeys(): boolean {
    return this.update((s) => ({ ...s, keys: DEFAULT_KEYS }));
  }

  resetAll(): boolean {
    return this.update(() => this.defaults);
  }

  subscribe(fn: (s: Settings) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
