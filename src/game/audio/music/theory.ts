// 음악 이론 도우미(순수). 곡 데이터는 조성 안의 "음계 도수"로 적고, 여기서 MIDI 번호로 바꾼다.

export type Mode = 'major' | 'minor';

/** 음계(으뜸음 기준 반음). minor는 자연단음계. 이끎음은 가락에서 #7, 화음에서는 5도 화음을 장3화음으로 올려 쓴다 */
export const SCALES: Record<Mode, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
};

/** 도수(1~7, 0 이하·8 이상은 옥타브를 넘김) → 으뜸음 기준 반음 */
export function degreeToSemis(mode: Mode, degree: number): number {
  const i = degree - 1;
  const oct = Math.floor(i / 7);
  const idx = ((i % 7) + 7) % 7;
  return SCALES[mode][idx]! + oct * 12;
}

export interface MelodyNote {
  /** 박 단위 시작(마디 안이 아니라 가락 전체 기준) */
  t: number;
  dur: number;
  /** null이면 쉼표 */
  degree: number | null;
  /** 반음 변화(#: +1, b: -1) */
  acc: number;
}

/**
 * 가락 문자열 파서. 토큰은 공백으로 나누고 `|`(마디 표시)는 무시한다.
 * 토큰: `[#|b]도수[' 또는 , 여러 개]:길이` (길이는 박, 생략하면 앞 길이) / 쉼표 `r:길이`
 * 예: `5:1 3:.5 4:.5 1':2 r:1 #7,:1`
 */
export function parseMelody(text: string): MelodyNote[] {
  const out: MelodyNote[] = [];
  let t = 0;
  let last = 1;
  for (const tok of text.split(/\s+/)) {
    if (!tok || tok === '|') continue;
    const m = /^(r|([#b]?)([1-7])([',]*))(?::(\d*\.?\d+))?$/.exec(tok);
    if (!m) throw new Error(`가락 토큰을 읽을 수 없음: ${tok}`);
    const dur = m[5] !== undefined ? Number(m[5]) : last;
    if (!(dur > 0)) throw new Error(`길이가 0 이하: ${tok}`);
    last = dur;
    if (m[1] === 'r') out.push({ t, dur, degree: null, acc: 0 });
    else {
      const marks = m[4] ?? '';
      const oct = [...marks].reduce((n, c) => n + (c === "'" ? 1 : -1), 0);
      out.push({ t, dur, degree: Number(m[3]) + oct * 7, acc: m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0 });
    }
    t += dur;
  }
  return out;
}

export function melodyLength(notes: readonly MelodyNote[]): number {
  const last = notes[notes.length - 1];
  return last ? last.t + last.dur : 0;
}

export interface Chord {
  /** 으뜸음 기준 반음: 근음·3음·5음(·7음) */
  tones: number[];
  /** 베이스 음(반음). 자리바꿈(`/`)이 없으면 근음 */
  bass: number;
  degree: number;
}

/**
 * 화음 기호(조성 안 도수). `1` `6` `5^7`(7음 추가) `4sus`(3음 대신 4음) `5/7`(베이스를 7도로) `1add9`.
 * 단조의 5도 화음은 장3화음(이끎음)으로 올린다. `5m`이면 그대로 단3화음.
 */
export function parseChord(mode: Mode, text: string): Chord {
  const m = /^([1-7])(m)?(\^7)?(sus)?(add9)?(?:\/([1-7]))?$/.exec(text);
  if (!m) throw new Error(`화음 기호를 읽을 수 없음: ${text}`);
  const d = Number(m[1]);
  const root = degreeToSemis(mode, d);
  let third = degreeToSemis(mode, d + 2);
  const fifth = degreeToSemis(mode, d + 4);
  if (mode === 'minor' && d === 5 && !m[2]) third += 1;
  if (m[4]) third = degreeToSemis(mode, d + 3);
  const tones = [root, third, fifth];
  if (m[3]) tones.push(degreeToSemis(mode, d + 6));
  if (m[5]) tones.push(degreeToSemis(mode, d + 8));
  const bass = m[6] ? degreeToSemis(mode, Number(m[6])) : root;
  return { tones, bass: ((bass % 12) + 12) % 12, degree: d };
}

/** 가장 가까운 옥타브로 옮긴 음(목소리 진행을 부드럽게) */
export function nearest(pitchClassSemis: number, center: number): number {
  const pc = ((pitchClassSemis % 12) + 12) % 12;
  let best = pc;
  let bestD = Infinity;
  for (let o = -1; o <= 11; o++) {
    const p = pc + o * 12;
    const dd = Math.abs(p - center);
    if (dd < bestD) {
      best = p;
      bestD = dd;
    }
  }
  return best;
}

/** 화음을 center(MIDI) 근처에 겹치지 않게 쌓는다(아래→위 정렬) */
export function voiceChord(chord: Chord, key: number, center: number): number[] {
  const notes = chord.tones.map((s) => nearest(key + s, center));
  return [...new Set(notes)].sort((a, b) => a - b);
}

export const midiToFreq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
