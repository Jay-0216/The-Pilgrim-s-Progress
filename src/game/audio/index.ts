// 게임 소리 공개 API. 다른 모듈은 이 파일만 가져다 쓴다(엔진 내부·합성기는 몰라도 된다).
//
// 설정 화면(타이틀 세션) 연결:
//   import { getAudioSettings, setAudioSettings, onAudioSettingsChange, playMusic, sfx } from '../audio';
//   슬라이더 초깃값 = getAudioSettings().master / .music / .sfx (0~1)
//   슬라이더 움직임 → setAudioSettings({ music: 0.5 })  (바로 적용·저장)
//   타이틀 화면 음악 → playMusic('title'), 메뉴 커서·결정·취소 → sfx('ui_move' | 'ui_confirm' | 'ui_cancel')
import { AudioEngine } from './engine';
import { isSessionMuted } from './sessionMute';
import type { AudioSettings, PlayOptions } from './types';
import { getSettings, onSettings } from '../settings/runtime';
import type { Settings } from '../../settings/settings';

let engine: AudioEngine | null = null;

/** 엔진(처음 부를 때 만들고 첫 입력에 소리를 켜도록 건다). 브라우저가 아니면 null */
export function getAudio(): AudioEngine | null {
  if (engine) return engine;
  if (typeof window === 'undefined') return null;
  engine = new AudioEngine({ store: safeStorage(), sessionMuted: isSessionMuted() });
  engine.attachUnlock(window);
  bindSettingsVolume(engine);
  if (import.meta.env.DEV) (window as unknown as { __audio?: AudioEngine }).__audio = engine;
  return engine;
}

/** 설정 화면(pilgrims.settings)의 음량이 원본: 처음 값과 바뀔 때마다 엔진에 넣는다 */
function bindSettingsVolume(e: AudioEngine): void {
  const apply = (s: Settings) => e.setSettings({ master: s.volume.master, music: s.volume.music, sfx: s.volume.sfx });
  apply(getSettings());
  onSettings(apply);
}

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** 현재 음량 설정(0~1) */
export function getAudioSettings(): AudioSettings {
  return getAudio()?.getSettings() ?? { master: 0.8, music: 0.7, sfx: 0.8, muted: false };
}

/** 음량 설정 바꾸기(일부만 줘도 됨). 바로 적용하고 localStorage에 저장한다 */
export function setAudioSettings(patch: Partial<AudioSettings>): AudioSettings {
  return getAudio()?.setSettings(patch) ?? getAudioSettings();
}

/** 설정이 바뀔 때 알림(다른 화면의 슬라이더 맞추기). 해제 함수를 돌려준다 */
export function onAudioSettingsChange(cb: (s: AudioSettings) => void): () => void {
  return getAudio()?.onSettings(cb) ?? (() => {});
}

/** 효과음(table.ts의 키) */
export function sfx(key: string, opts?: PlayOptions): void {
  getAudio()?.play(key, opts);
}

/** 배경 음악 바꾸기(table.ts의 음악 키, null = 무음). 게임 화면에서는 상황 감독(gameAudio)이 정하므로 타이틀 등 바깥 화면에서만 쓴다 */
export function playMusic(key: string | null, fade = 1.5): void {
  getAudio()?.playMusic(key, fade);
}

/** 대사 글자 하나가 나올 때(웅얼거림). speaker = NPC id 또는 'hero' */
export function speak(speaker: string, line: string, index: number): void {
  getAudio()?.speak(speaker, line, index);
}

export type { AudioSettings, PlayOptions };
