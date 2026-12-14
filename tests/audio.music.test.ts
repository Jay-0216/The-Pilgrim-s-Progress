import { describe, expect, it } from 'vitest';
import { barPosition, renderBar, sectionStart, songBars, type NoteEvent } from '../src/game/audio/music/composer';
import { SONGS } from '../src/game/audio/music/songs';
import { degreeToSemis, melodyLength, parseChord, parseMelody, SCALES } from '../src/game/audio/music/theory';
import { SOUNDS } from '../src/game/audio/table';
import { MUSIC_KEYS } from '../src/sim/story/types';

describe('음악 이론', () => {
  it('가락 문자열: 도수·옥타브·임시표·쉼표·길이 이어 쓰기', () => {
    const m = parseMelody("5:1 3:.5 4 1':2 | r:1 #7,:1");
    expect(m.map((n) => [n.t, n.dur, n.degree, n.acc])).toEqual([
      [0, 1, 5, 0],
      [1, 0.5, 3, 0],
      [1.5, 0.5, 4, 0],
      [2, 2, 8, 0],
      [4, 1, null, 0],
      [5, 1, 0, 1],
    ]);
    expect(melodyLength(m)).toBe(6);
    expect(() => parseMelody('9:1')).toThrow();
  });

  it('도수 → 반음(옥타브 넘김 포함)', () => {
    expect(degreeToSemis('major', 1)).toBe(0);
    expect(degreeToSemis('major', 8)).toBe(12);
    expect(degreeToSemis('minor', 0)).toBe(-2);
    expect(degreeToSemis('minor', 3)).toBe(3);
  });

  it('화음: 단조 5도는 장3화음, 7음·서스·자리바꿈', () => {
    expect(parseChord('minor', '5').tones).toEqual([7, 11, 14]);
    expect(parseChord('minor', '5m').tones).toEqual([7, 10, 14]);
    expect(parseChord('major', '5^7').tones).toEqual([7, 11, 14, 17]);
    expect(parseChord('major', '1sus').tones).toEqual([0, 5, 7]);
    expect(parseChord('major', '5/7').bass).toBe(11);
  });
});

describe('곡 데이터', () => {
  for (const song of Object.values(SONGS)) {
    describe(song.id, () => {
      it('모든 가락 변주가 구간 길이(마디 × 박)와 같다', () => {
        for (const [name, sec] of Object.entries(song.sections)) {
          const beats = sec.chords.length * song.beats;
          for (const text of [...(sec.melody ?? []), ...(sec.counter ?? [])]) expect(melodyLength(parseMelody(text)), `${song.id} ${name}`).toBeCloseTo(beats, 6);
          for (const c of sec.chords) for (const part of c.split(' ')) expect(() => parseChord(song.mode, part)).not.toThrow();
        }
      });

      it('두 바퀴 동안 모든 음이 마디 안·악기 음역 안이고 매 마디 소리가 난다', () => {
        const total = songBars(song) * song.cycle;
        for (let bar = 0; bar < total; bar++) {
          const notes = renderBar(song, bar);
          expect(notes.length, `bar ${bar}`).toBeGreaterThan(0);
          for (const n of notes) {
            expect(n.t).toBeGreaterThanOrEqual(0);
            expect(n.t).toBeLessThan(song.beats);
            expect(n.midi).toBeGreaterThanOrEqual(24);
            expect(n.midi).toBeLessThanOrEqual(100);
            expect(n.vel).toBeGreaterThan(0);
            expect(n.vel).toBeLessThanOrEqual(1);
          }
        }
      });

      it('주선율은 조성 음계 안(임시표 #7 제외)', () => {
        const scale = new Set(SCALES[song.mode]);
        for (const sec of Object.values(song.sections))
          for (const text of sec.melody ?? []) for (const n of parseMelody(text)) if (n.degree !== null && n.acc === 0) expect(scale.has(((degreeToSemis(song.mode, n.degree) % 12) + 12) % 12)).toBe(true);
      });
    });
  }

  it('같은 마디는 항상 같은 음표(결정적)', () => {
    const s = SONGS.village_day!;
    expect(renderBar(s, 5)).toEqual(renderBar(s, 5));
  });

  it('반복마다 편성이 바뀌어 같은 자리의 마디가 다르게 들린다', () => {
    for (const s of Object.values(SONGS)) {
      const n = songBars(s);
      const sig = (notes: NoteEvent[]) => notes.map((x) => `${x.inst}:${x.midi}:${x.t.toFixed(2)}`).join(',');
      const passes = new Set(Array.from({ length: s.cycle }, (_, p) => sig(renderBar(s, p * n + 1))));
      expect(passes.size, s.id).toBeGreaterThan(1);
    }
  });

  it('마디 위치·구간 처음(이어 듣기)', () => {
    const s = SONGS.village_day!; // A A B A, 8마디씩
    expect(barPosition(s, 9)).toMatchObject({ pass: 0, section: 'A', barInSection: 1, occurrence: 1 });
    expect(barPosition(s, 32 + 17)).toMatchObject({ pass: 1, section: 'B', barInSection: 1 });
    expect(sectionStart(s, 21)).toBe(16);
  });

  it('스토리 음악 키(sim 화이트리스트)마다 곡이 표에 있다', () => {
    for (const k of MUSIC_KEYS) {
      if (k === 'auto' || k === 'none') continue;
      expect(SOUNDS[k]?.channel, k).toBe('music');
    }
    for (const [k, def] of Object.entries(SOUNDS)) if (def.channel === 'music' && def.src.kind === 'song') expect(SONGS[def.src.id], k).toBeDefined();
  });
});
