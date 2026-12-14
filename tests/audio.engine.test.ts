import { describe, expect, it } from 'vitest';
import { channelGain, cinematicGain, DEFAULT_SETTINGS, loadSettings, normalizeSettings, saveSettings, SETTINGS_STORAGE_KEY, type KeyValueStore } from '../src/game/audio/settings';
import { allocate, CHANNEL_LIMITS, type ActiveVoice } from '../src/game/audio/voices';
import { fadeFor, pickAmbient, pickMusic, type MusicContext } from '../src/game/audio/director';
import { syllable, voiceFor, VOICES } from '../src/game/audio/babble';
import { SOUNDS } from '../src/game/audio/table';
import { SFX } from '../src/game/audio/synth/sfx';
import { AMBIENT } from '../src/game/audio/synth/ambient';

const memStore = (): KeyValueStore & { data: Record<string, string> } => {
  const data: Record<string, string> = {};
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
};

describe('음량 설정', () => {
  it('범위 밖·모르는 값은 기본값으로 바로잡는다', () => {
    expect(normalizeSettings({ master: 2, music: -1, sfx: 'x', muted: 1 })).toEqual({ master: 1, music: 0, sfx: DEFAULT_SETTINGS.sfx, muted: false });
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('채널 이득 = 전체² × 채널²(환경음·목소리는 효과음 슬라이더를 따름), 음소거면 0', () => {
    const s = { master: 0.5, music: 1, sfx: 0.5, muted: false };
    expect(channelGain(s, 'music')).toBeCloseTo(0.25);
    expect(channelGain(s, 'sfx')).toBeCloseTo(0.0625);
    expect(channelGain(s, 'ambient')).toBeLessThan(channelGain(s, 'sfx'));
    expect(channelGain(s, 'voice')).toBeGreaterThan(0);
    expect(channelGain({ ...s, muted: true }, 'music')).toBe(0);
    expect(channelGain({ ...s, music: 0 }, 'music')).toBe(0);
  });

  it('저장소에 저장하고 다시 읽는다. 깨진 값이면 기본값', () => {
    const st = memStore();
    saveSettings(st, { master: 0.3, music: 0.2, sfx: 0.9, muted: true });
    expect(loadSettings(st)).toEqual({ master: 0.3, music: 0.2, sfx: 0.9, muted: true });
    st.data[SETTINGS_STORAGE_KEY] = '{깨짐';
    expect(loadSettings(st)).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('연출 음량: 기본 설정이면 원래 크기(1), 줄이면 줄고, 음소거면 0', () => {
    const st = memStore();
    expect(cinematicGain(st)).toBeCloseTo(1);
    saveSettings(st, { ...DEFAULT_SETTINGS, master: 0.4 });
    expect(cinematicGain(st)).toBeCloseTo(0.25);
    saveSettings(st, { ...DEFAULT_SETTINGS, muted: true });
    expect(cinematicGain(st)).toBe(0);
  });
});

describe('동시 재생 관리', () => {
  const v = (id: number, key: string, priority: number, startedAt: number, channel: ActiveVoice['channel'] = 'sfx'): ActiveVoice => ({ id, key, channel, priority, startedAt });
  const req = (over: Partial<Parameters<typeof allocate>[1]> = {}) => ({ key: 'hit', channel: 'sfx' as const, priority: 5, maxInstances: 2, minGapMs: 0, now: 1000, ...over });

  it('재호출 간격 안이면 무시', () => {
    expect(allocate([], req({ minGapMs: 100 }), 950)).toEqual({ ok: false, reason: 'gap' });
    expect(allocate([], req({ minGapMs: 100 }), 800).ok).toBe(true);
  });

  it('같은 키 상한이면 가장 오래된 같은 키를 끊는다', () => {
    const a = allocate([v(1, 'hit', 5, 10), v(2, 'hit', 5, 20), v(3, 'slash', 5, 5)], req(), undefined);
    expect(a).toEqual({ ok: true, evict: [1] });
  });

  it('채널 상한: 낮은 우선순위부터 끊고, 다 높으면 새 소리를 버린다', () => {
    const full = Array.from({ length: CHANNEL_LIMITS.sfx }, (_, i) => v(i + 1, `k${i}`, i === 7 ? 1 : 6, i));
    expect(allocate(full, req({ priority: 5 }), undefined)).toEqual({ ok: true, evict: [8] });
    const allHigh = full.map((x) => ({ ...x, priority: 9 }));
    expect(allocate(allHigh, req({ priority: 5 }), undefined)).toEqual({ ok: false, reason: 'priority' });
    // 다른 채널은 상관없다
    expect(allocate(full.map((x) => ({ ...x, channel: 'voice' as const })), req(), undefined)).toEqual({ ok: true, evict: [] });
  });
});

describe('상황 → 음악', () => {
  const base: MusicContext = { map: 'placeholder', hour: 10, season: 'spring', stage: 'road', engaged: false, boss: false, cinematic: false };
  const pick = (o: Partial<MusicContext>) => pickMusic({ ...base, ...o });

  it('맵·시간: 바깥 맵은 낮·밤 곡, 실내는 실내 곡(늦은 밤엔 밤 곡)', () => {
    expect(pick({})).toBe('village_day');
    expect(pick({ hour: 20 })).toBe('village_night');
    expect(pick({ hour: 3 })).toBe('village_night');
    expect(pick({ map: 'some_room' })).toBe('interior');
    expect(pick({ map: 'some_room', hour: 23 })).toBe('village_night');
  });

  it('전투·보스가 맵 음악보다 앞선다', () => {
    expect(pick({ engaged: true })).toBe('battle');
    expect(pick({ engaged: true, boss: true })).toBe('boss');
  });

  it('컷신 요청이 가장 앞(none = 무음), 연출 재생 중엔 무음, 새 시작 컷신(단계 start)은 무음', () => {
    expect(pick({ storyMusic: 'title', engaged: true })).toBe('title');
    expect(pick({ storyMusic: 'none' })).toBeNull();
    expect(pick({ storyMusic: 'auto' })).toBe('village_day');
    expect(pick({ cinematic: true, storyMusic: 'boss' })).toBeNull();
    expect(pick({ intro: true })).toBeNull();
  });

  it('전환 페이드: 전투로는 빠르게, 전투에서 나올 땐 천천히, 같은 곡은 0', () => {
    expect(fadeFor('village_day', 'battle')).toBeLessThan(1);
    expect(fadeFor('battle', 'boss')).toBe(1.6);
    expect(fadeFor('battle', 'village_day')).toBeGreaterThan(2);
    expect(fadeFor('beach', 'beach')).toBe(0);
    expect(fadeFor(null, 'beach')).toBeGreaterThan(0);
  });

  it('환경음: 바깥·실내·밤낮·불·분수 거리', () => {
    const a = (o: Partial<Parameters<typeof pickAmbient>[0]>) => pickAmbient({ map: 'placeholder', hour: 10, fireDist: Infinity, fountainDist: Infinity, raining: false, muted: false, ...o });
    expect(Object.keys(a({}))).toEqual(['amb_birds']);
    expect(Object.keys(a({ hour: 22 }))).toEqual(['amb_crickets']);
    expect(a({ map: 'some_room' })).toEqual({});
    expect(a({ fireDist: 1 }).amb_fire!).toBeGreaterThan(a({ fireDist: 3 }).amb_fire!);
    expect(a({ fireDist: 8 }).amb_fire).toBeUndefined();
    expect(a({ fountainDist: 0 }).amb_fountain).toBeCloseTo(0.2);
    expect(a({ raining: true }).amb_rain).toBeGreaterThan(0);
    expect(a({ muted: true })).toEqual({});
  });
});

describe('소리 표', () => {
  it('합성 키마다 레시피가 있고 채널에 맞다', () => {
    for (const [k, def] of Object.entries(SOUNDS)) {
      if (def.src.kind !== 'synth') continue;
      if (def.channel === 'ambient') expect(AMBIENT[def.src.id], k).toBeDefined();
      else expect(SFX[def.src.id], k).toBeDefined();
    }
  });

  it('요청한 효과음 키가 모두 있다', () => {
    const need = ['step_grass', 'step_dirt', 'step_wood', 'step_sand', 'door', 'bag_open', 'menu_open', 'dialogue_next', 'fire_crackle', 'sit', 'fountain_splash', 'hoe', 'water', 'harvest', 'coin_buy', 'coin_sell', 'slash', 'hurt', 'roll', 'counter', 'telegraph', 'player_down', 'monster_die', 'amb_rain', 'thunder'];
    for (const k of need) expect(SOUNDS[k], k).toBeDefined();
  });
});

describe('웅얼거림 목소리', () => {
  const midis = (line: string, v = VOICES.molly!) => [...line].map((_, i) => syllable(v, line, i)).filter((s) => s !== null).map((s) => s!.midi);

  it('공백·부호는 소리 없음, 한글은 모음에 따라 음색(포먼트)이 다르다', () => {
    expect(syllable(VOICES.fin!, '안 녕?', 1)).toBeNull();
    expect(syllable(VOICES.fin!, '안 녕?', 3)).toBeNull();
    const a = syllable(VOICES.fin!, '가', 0)!;
    const i = syllable(VOICES.fin!, '기', 0)!;
    expect(i.f2).toBeGreaterThan(a.f2);
  });

  it('물음표는 끝을 올리고, 마침표는 내린다', () => {
    const q = midis('정말 그랬어?');
    const d = midis('정말 그랬어.');
    expect(q[q.length - 1]!).toBeGreaterThan(d[d.length - 1]!);
    expect(syllable(VOICES.molly!, '그래?', 1)!.glide).toBeGreaterThan(0);
    expect(syllable(VOICES.molly!, '그래.', 1)!.glide).toBeLessThan(0);
  });

  it('느낌표는 높고 크게, 말줄임표는 작게', () => {
    const v = VOICES.dandan!;
    expect(syllable(v, '좋아!', 0)!.gain).toBeGreaterThan(syllable(v, '좋아', 0)!.gain);
    expect(syllable(v, '글쎄…', 0)!.gain).toBeLessThan(syllable(v, '글쎄', 0)!.gain);
  });

  it('캐릭터마다 높이가 다르고, 주인공은 성별·높이 보정을 반영', () => {
    expect(VOICES.molly!.base).toBeGreaterThan(VOICES.dubu!.base);
    const m = voiceFor('hero', { gender: 'male', pitch: 0 });
    const f = voiceFor('hero', { gender: 'female', pitch: 0 });
    expect(f.base).toBeGreaterThan(m.base);
    expect(voiceFor('hero', { gender: 'male', pitch: 2 }).base).toBe(m.base + 2);
    // 모르는 화자도 목소리가 있다(같은 이름은 같은 목소리)
    expect(voiceFor('stranger', { gender: null, pitch: 0 })).toEqual(voiceFor('stranger', { gender: null, pitch: 0 }));
  });
});
