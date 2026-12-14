// 작곡기(순수): 곡 데이터(songs.ts) + 마디 번호 → 그 마디의 음표 목록.
// 같은 마디 번호는 항상 같은 결과(결정적). 반복(pass)마다 악기·옥타브·편성·가락 변주가 바뀌어 지루하지 않게 한다.
import { degreeToSemis, nearest, parseChord, parseMelody, voiceChord, type Chord, type MelodyNote, type Mode } from './theory';

export type InstrumentId =
  | 'guitar'
  | 'piano'
  | 'recorder'
  | 'flute'
  | 'strings'
  | 'pizz'
  | 'bass'
  | 'harp'
  | 'celesta'
  | 'musicbox'
  | 'marimba'
  | 'brass'
  | 'choir'
  | 'reed'
  | 'timpani'
  | 'kick'
  | 'snare'
  | 'shaker'
  | 'tamb'
  | 'cymbal'
  | 'frame';

export const DRUMS: ReadonlySet<InstrumentId> = new Set(['timpani', 'kick', 'snare', 'shaker', 'tamb', 'cymbal', 'frame']);

export interface Section {
  /** 마디별 화음. 한 마디에 여러 개면 공백으로 나눠 같은 길이로 쪼갠다(`2 5`) */
  chords: string[];
  /** 주선율. 반복마다 [pass % 길이] 변주를 쓴다 */
  melody?: string[];
  /** 대선율 */
  counter?: string[];
}

interface PartBase {
  /** 악기. 배열이면 반복마다 바꿔 낀다 */
  inst: InstrumentId | InstrumentId[];
  vel: number;
  /** 켜지는 반복(pass % cycle). 없으면 항상 */
  passes?: number[];
  /** 켜지는 구간 이름. 없으면 전부 */
  sections?: string[];
  /** 반복마다 옥타브 이동 */
  octaves?: number[];
  /** 구간 안 이 마디들에서만(심벌 등) */
  onBars?: number[];
  /** 연주 손맛(시간 흔들림·세기 흔들림). 기본 true, 타악기·오스티나토는 false 권장 */
  human?: boolean;
}

export type Part = PartBase &
  (
    | { role: 'melody' | 'counter'; /** 으뜸음(key)에서 반음 */ offset: number; /** 온음계 화성(-2 = 3도 아래) */ harmony?: number; /** 음 길이 비율(스타카토 < 1) */ legato?: number }
    /** 분산화음. pattern = 쌓은 화음 음 번호(0 = 가장 낮은 음, 화음 수를 넘으면 한 옥타브 위), -1 쉼표. steps = 한 박의 칸 수 */
    | { role: 'arp'; center: number; pattern: number[]; steps: number; len?: number }
    /** 기타 스트럼: 박 위치 목록, 위아래 번갈아 긁는다 */
    | { role: 'strum'; center: number; hits: number[]; len?: number }
    /** 화음을 길게(현·합창·오르간). split이면 화음 조각마다, 아니면 마디 전체 */
    | { role: 'pad'; center: number; beats?: number[]; len?: number }
    /** 베이스: [박, 음(0 베이스·1 5도·2 옥타브·3 3도), 길이] */
    | { role: 'bass'; center: number; pattern: [number, number, number][] }
    /** 타악기 격자: '.' 쉼, 'o' 약, 'x' 보통, 'X' 강. 길이 / 박 = 한 박 칸 수. fill은 구간 마지막 마디 */
    | { role: 'drum'; grid: string; fill?: string; pitch?: number }
  );

export interface Song {
  id: string;
  title: string;
  /** 으뜸음 MIDI(4옥타브 근처) */
  key: number;
  mode: Mode;
  bpm: number;
  /** 한 마디 박 수 */
  beats: number;
  form: string[];
  sections: Record<string, Section>;
  parts: Part[];
  /** 변주 주기(반복 몇 번마다 처음 편성으로 돌아오는지) */
  cycle: number;
  /** 반복마다 조옮김(반음) */
  transpose?: number[];
  /** 음악 버스 잔향 양(0~1) */
  reverb?: number;
}

export interface NoteEvent {
  /** 마디 시작 기준 박 */
  t: number;
  dur: number;
  midi: number;
  vel: number;
  inst: InstrumentId;
}

export interface BarPosition {
  pass: number;
  section: string;
  /** 구간 안 마디 번호 */
  barInSection: number;
  sectionBars: number;
  /** 곡 한 바퀴 안 마디 번호 */
  barInSong: number;
  /** 이 구간이 형식(form) 안에서 몇 번째로 나왔는지(A A B A의 두 번째 A = 1) */
  occurrence: number;
}

export function songBars(song: Song): number {
  return song.form.reduce((n, s) => n + song.sections[s]!.chords.length, 0);
}

export function barPosition(song: Song, bar: number): BarPosition {
  const total = songBars(song);
  const pass = Math.floor(bar / total);
  let rest = bar - pass * total;
  const barInSong = rest;
  const seen: Record<string, number> = {};
  for (const name of song.form) {
    const n = song.sections[name]!.chords.length;
    const occurrence = seen[name] ?? 0;
    if (rest < n) return { pass, section: name, barInSection: rest, sectionBars: n, barInSong, occurrence };
    seen[name] = occurrence + 1;
    rest -= n;
  }
  throw new Error('마디 위치 계산 실패');
}

/** 그 마디가 속한 구간의 첫 마디(이어 듣기를 구간 처음부터 하려고) */
export function sectionStart(song: Song, bar: number): number {
  return bar - barPosition(song, bar).barInSection;
}

/** 결정적 해시 → 0~1 */
export function hash01(a: number, b = 0): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const melodyCache = new Map<string, MelodyNote[]>();
function melodyOf(text: string): MelodyNote[] {
  let m = melodyCache.get(text);
  if (!m) melodyCache.set(text, (m = parseMelody(text)));
  return m;
}

const pick = <T>(v: T | T[], pass: number): T => (Array.isArray(v) ? v[pass % v.length]! : v);

/** 마디 안 화음 조각들 */
function barChords(song: Song, section: Section, barInSection: number): { chord: Chord; start: number; len: number }[] {
  const parts = section.chords[barInSection]!.split(/\s+/).filter(Boolean);
  const len = song.beats / parts.length;
  return parts.map((c, i) => ({ chord: parseChord(song.mode, c), start: i * len, len }));
}

/** 한 마디의 음표. 반복 변주·조옮김 포함 */
export function renderBar(song: Song, bar: number): NoteEvent[] {
  const pos = barPosition(song, bar);
  const section = song.sections[pos.section]!;
  const cyc = pos.pass % song.cycle;
  const key = song.key + (song.transpose?.[cyc] ?? 0);
  const chords = barChords(song, section, pos.barInSection);
  const chordAt = (t: number) => chords.find((c) => t >= c.start - 1e-9 && t < c.start + c.len - 1e-9) ?? chords[0]!;
  const isLastBar = pos.barInSection === pos.sectionBars - 1;
  const out: NoteEvent[] = [];

  song.parts.forEach((part, pi) => {
    if (part.passes && !part.passes.includes(cyc)) return;
    if (part.sections && !part.sections.includes(pos.section)) return;
    if (part.onBars && !part.onBars.includes(pos.barInSection)) return;
    const inst = pick(part.inst, cyc);
    const oct = (part.octaves ? part.octaves[cyc % part.octaves.length]! : 0) * 12;
    const human = part.human ?? !DRUMS.has(inst);
    let n = 0;
    const push = (t: number, dur: number, midi: number, vel: number) => {
      const i = n++;
      const jt = human ? (hash01(bar * 97 + pi, i) - 0.5) * 0.04 : 0;
      const jv = human ? 0.88 + hash01(bar * 89 + pi, i + 1000) * 0.2 : 1;
      out.push({ t: Math.max(0, t + jt), dur, midi: midi + oct, vel: Math.min(1, vel * jv), inst });
    };

    switch (part.role) {
      case 'melody':
      case 'counter': {
        const list = part.role === 'melody' ? section.melody : section.counter;
        if (!list?.length) return;
        // 변주: 반복 횟수 + 형식 안 등장 순서(A A B A의 두 A가 다르게)
        const notes = melodyOf(list[(pos.pass + pos.occurrence) % list.length]!);
        const from = pos.barInSection * song.beats;
        for (const note of notes) {
          if (note.degree === null || note.t < from - 1e-9 || note.t >= from + song.beats - 1e-9) continue;
          const deg = note.degree + (part.harmony ?? 0);
          const midi = key + part.offset + degreeToSemis(song.mode, deg) + note.acc;
          // 강박은 조금 세게
          const strong = (note.t - from) % song.beats === 0 ? 1 : (note.t - from) % 1 === 0 ? 0.92 : 0.85;
          push(note.t - from, note.dur * (part.legato ?? 0.95), midi, part.vel * strong);
        }
        return;
      }
      case 'arp': {
        const total = song.beats * part.steps;
        for (let s = 0; s < total; s++) {
          const idx = part.pattern[s % part.pattern.length]!;
          if (idx < 0) continue;
          const t = s / part.steps;
          const c = chordAt(t);
          const v = voiceChord(c.chord, key, key + part.center);
          const midi = v[idx % v.length]! + Math.floor(idx / v.length) * 12;
          push(t, (part.len ?? 1.5) / part.steps, midi, part.vel * (s % part.steps === 0 ? 1 : 0.8));
        }
        return;
      }
      case 'strum': {
        part.hits.forEach((t, i) => {
          const c = chordAt(t);
          const v = voiceChord(c.chord, key, key + part.center);
          // 기타 보이싱: 아래에 베이스 음 하나 + 화음
          const notes = [nearest(key + c.chord.bass, key + part.center - 9), ...v, v[0]! + 12];
          const down = i % 2 === 0;
          const order = down ? notes : [...notes].reverse().slice(0, 4);
          order.forEach((m, k) => push(t + k * 0.022, part.len ?? 1, m, part.vel * (down ? 1 : 0.7) * (k === 0 ? 1 : 0.85)));
        });
        return;
      }
      case 'pad': {
        const beats = part.beats ?? chords.map((c) => c.start);
        beats.forEach((t, i) => {
          const c = chordAt(t);
          const end = part.beats ? (beats[i + 1] ?? song.beats) : c.start + c.len;
          for (const m of voiceChord(c.chord, key, key + part.center)) push(t, (part.len ?? end - t) * 0.98, m, part.vel);
        });
        return;
      }
      case 'bass': {
        for (const [t, kind, dur] of part.pattern) {
          if (t >= song.beats) continue;
          const c = chordAt(t);
          const root = nearest(key + c.chord.bass, key + part.center);
          const third = nearest(key + c.chord.tones[1]!, root + 4);
          const midi = kind === 1 ? root + 7 : kind === 2 ? root + 12 : kind === 3 ? third : root;
          push(t, dur, midi, part.vel * (t === 0 ? 1 : 0.85));
        }
        return;
      }
      case 'drum': {
        const grid = isLastBar && part.fill ? part.fill : part.grid;
        const per = grid.length / song.beats;
        for (let s = 0; s < grid.length; s++) {
          const ch = grid[s];
          if (ch === '.' || ch === undefined) continue;
          const v = ch === 'X' ? 1 : ch === 'x' ? 0.75 : 0.45;
          // 팀파니는 지정 음이 없으면 그 박 화음의 베이스 음을 친다
          const pitch = part.pitch ?? (inst === 'timpani' ? nearest(key + chordAt(s / per).chord.bass, key - 19) : key - 24);
          push(s / per, 1 / per, pitch, part.vel * v);
        }
        return;
      }
    }
  });
  return out.sort((a, b) => a.t - b.t);
}

/** 곡의 박 길이(초) */
export const secondsPerBeat = (song: Song) => 60 / song.bpm;
