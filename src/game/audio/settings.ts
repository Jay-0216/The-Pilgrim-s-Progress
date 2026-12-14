// 음량 설정: 기본값·정규화·채널 이득 계산·저장(localStorage). 순수 함수 + 저장소 주입.
import type { AudioSettings, Channel } from './types';
import { isSessionMuted } from './sessionMute';

export const DEFAULT_SETTINGS: AudioSettings = { master: 0.8, music: 0.7, sfx: 0.8, muted: false };
export const SETTINGS_STORAGE_KEY = 'pilgrims.audio.v1';

/** 환경음·목소리는 따로 슬라이더가 없다: 환경음은 효과음 계열(조금 작게), 목소리도 효과음 슬라이더를 따른다 */
const CHANNEL_TRIM: Record<Channel, number> = { music: 1, sfx: 1, ambient: 0.85, voice: 0.9 };

const clamp01 = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

/** 모르는 값·범위 밖 값을 기본값으로 바로잡는다(저장소·설정 화면 입력 모두 이걸 거친다) */
export function normalizeSettings(raw: unknown): AudioSettings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    master: clamp01(o.master, DEFAULT_SETTINGS.master),
    music: clamp01(o.music, DEFAULT_SETTINGS.music),
    sfx: clamp01(o.sfx, DEFAULT_SETTINGS.sfx),
    muted: typeof o.muted === 'boolean' ? o.muted : DEFAULT_SETTINGS.muted,
  };
}

/** 슬라이더 위치(0~1) → 이득. 귀는 로그로 듣기 때문에 제곱 곡선을 쓴다(50%가 대략 절반 크기로 들림) */
export function sliderToGain(v: number): number {
  return v * v;
}

/** 채널 최종 이득(전체 × 채널 슬라이더 × 채널 보정). 덕킹은 엔진이 따로 곱한다 */
export function channelGain(s: AudioSettings, ch: Channel): number {
  if (s.muted) return 0;
  const slider = ch === 'music' ? s.music : s.sfx;
  return sliderToGain(s.master) * sliderToGain(slider) * CHANNEL_TRIM[ch];
}

/** 엔진 버스에 실제로 거는 이득: 이번 세션 음소거(`?mute=1`)면 0, 아니면 채널 이득(설정 저장값은 그대로) */
export function effectiveChannelGain(s: AudioSettings, ch: Channel, sessionMuted: boolean): number {
  return sessionMuted ? 0 : channelGain(s, ch);
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadSettings(store: KeyValueStore | null): AudioSettings {
  try {
    const text = store?.getItem(SETTINGS_STORAGE_KEY);
    return normalizeSettings(text ? JSON.parse(text) : null);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(store: KeyValueStore | null, s: AudioSettings): void {
  try {
    store?.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(s));
  } catch {
    // 저장 실패(사생활 모드 등)는 무시: 이번 실행 동안만 적용된다
  }
}

/**
 * 연출(오프닝 영상·꿈 조각) 음량. 음악과 효과음이 섞인 소리라 둘 중 큰 슬라이더를 쓴다.
 * 엔진을 거치지 않는 소리(영상 요소·연출 전용 AudioContext)가 저장된 설정을 직접 읽는다.
 * 연출은 이미 알맞은 크기로 섞여 있으므로 기본 설정이면 1(원래 크기), 슬라이더를 내리면 그만큼 줄인다(최대 1).
 */
export function cinematicGain(store: KeyValueStore | null = typeof localStorage !== 'undefined' ? localStorage : null, muted = isSessionMuted()): number {
  if (muted) return 0;
  const raw = (s: AudioSettings) => (s.muted ? 0 : sliderToGain(s.master) * sliderToGain(Math.max(s.music, s.sfx)));
  return Math.min(1, raw(loadSettings(store)) / raw(DEFAULT_SETTINGS));
}
