import { describe, expect, it } from 'vitest';
import { parseMuteParam } from '../src/game/audio/sessionMute';
import { channelGain, cinematicGain, DEFAULT_SETTINGS, effectiveChannelGain, saveSettings, SETTINGS_STORAGE_KEY, type KeyValueStore } from '../src/game/audio/settings';

const memStore = (): KeyValueStore & { data: Record<string, string> } => {
  const data: Record<string, string> = {};
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
};

describe('이번 세션만 음소거(?mute=1)', () => {
  it('URL 값 읽기: mute·mute=1·mute=true만 켬', () => {
    expect(parseMuteParam('?mute=1')).toBe(true);
    expect(parseMuteParam('?mute')).toBe(true);
    expect(parseMuteParam('?a=2&mute=TRUE')).toBe(true);
    expect(parseMuteParam('?mute=0')).toBe(false);
    expect(parseMuteParam('?mute=false')).toBe(false);
    expect(parseMuteParam('')).toBe(false);
    expect(parseMuteParam('?muted=1')).toBe(false);
  });

  it('엔진 채널: 세션 음소거면 모든 채널 0, 아니면 설정대로', () => {
    for (const ch of ['music', 'sfx', 'ambient', 'voice'] as const) {
      expect(effectiveChannelGain(DEFAULT_SETTINGS, ch, true)).toBe(0);
      expect(effectiveChannelGain(DEFAULT_SETTINGS, ch, false)).toBe(channelGain(DEFAULT_SETTINGS, ch));
    }
  });

  it('연출(오프닝·꿈·영상) 음량도 0이고, 저장된 설정은 바뀌지 않는다', () => {
    const st = memStore();
    saveSettings(st, { master: 0.6, music: 0.5, sfx: 0.9, muted: false });
    const before = st.data[SETTINGS_STORAGE_KEY];
    expect(cinematicGain(st, true)).toBe(0);
    expect(cinematicGain(st, false)).toBeGreaterThan(0);
    expect(st.data[SETTINGS_STORAGE_KEY]).toBe(before);
  });
});
