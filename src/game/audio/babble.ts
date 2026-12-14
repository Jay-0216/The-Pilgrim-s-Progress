// NPC 웅얼거림 목소리(동물의 숲식, 순수 계산). 글자 하나 → 짧은 음절 하나의 높이·길이·모음 음색.
// 캐릭터마다 기본 높이·파형·밝기·빠르기가 다르고, 문장 부호에 따라 억양이 바뀐다(물음표는 끝을 올림).
// 테스트: tests/audio.babble.test.ts

export type Wave = 'sine' | 'triangle' | 'square' | 'sawtooth';

export interface VoiceProfile {
  /** 기본 높이(MIDI) */
  base: number;
  /** 글자마다 흔들리는 폭(반음) */
  range: number;
  wave: Wave;
  /** 모음 필터 밝기 배수(1 = 보통) */
  bright: number;
  /** 음절 길이 배수(크면 느릿느릿) */
  slow: number;
  gain: number;
}

/** 캐릭터 목소리. 새 NPC는 여기에 추가(없으면 이름 해시로 기본 목소리) */
export const VOICES: Record<string, VoiceProfile> = {
  // 몰리: 밝고 높은 장사꾼 말투
  molly: { base: 74, range: 7, wave: 'triangle', bright: 1.25, slow: 0.85, gain: 0.9 },
  // 두부 영감: 낮고 무뚝뚝, 느림
  dubu: { base: 47, range: 3, wave: 'square', bright: 0.6, slow: 1.35, gain: 0.75 },
  // 핀: 허세 섞인 중간 높이, 빠름
  fin: { base: 62, range: 6, wave: 'sawtooth', bright: 0.95, slow: 0.8, gain: 0.7 },
  // 단단: 덩치 크고 우렁참
  dandan: { base: 55, range: 5, wave: 'square', bright: 0.85, slow: 1.05, gain: 1 },
  hero_male: { base: 55, range: 5, wave: 'triangle', bright: 0.9, slow: 1, gain: 0.85 },
  hero_female: { base: 67, range: 5, wave: 'triangle', bright: 1.1, slow: 0.95, gain: 0.85 },
};

/** 화자 id → 목소리. hero는 성별·설정(높이 보정)을 반영한다 */
export function voiceFor(speaker: string, hero: { gender: 'male' | 'female' | null; pitch: number }): VoiceProfile {
  if (speaker === 'hero') {
    const v = VOICES[hero.gender === 'female' ? 'hero_female' : 'hero_male']!;
    return { ...v, base: v.base + hero.pitch };
  }
  const known = VOICES[speaker];
  if (known) return known;
  let h = 0;
  for (const c of speaker) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { base: 55 + (h % 14), range: 5, wave: h % 2 ? 'triangle' : 'square', bright: 0.9, slow: 1, gain: 0.8 };
}

/** 모음 → 두 포먼트(Hz) */
const FORMANTS = {
  a: [800, 1250],
  e: [520, 1800],
  i: [320, 2300],
  o: [480, 850],
  u: [340, 780],
  eo: [600, 1000],
  eu: [360, 1450],
} as const;
type Vowel = keyof typeof FORMANTS;
/** 한글 중성 21개 → 모음 */
const JUNG: Vowel[] = ['a', 'e', 'a', 'e', 'eo', 'e', 'eo', 'e', 'o', 'a', 'e', 'e', 'o', 'u', 'eo', 'e', 'i', 'u', 'eu', 'i', 'i'];

function vowelOf(ch: string): { vowel: Vowel; closed: boolean } | null {
  const c = ch.codePointAt(0)!;
  if (c >= 0xac00 && c <= 0xd7a3) {
    const s = c - 0xac00;
    return { vowel: JUNG[Math.floor((s % 588) / 28)]!, closed: s % 28 !== 0 };
  }
  // 낱자 모음·자음(ㅋㅋ 등)
  if (c >= 0x3131 && c <= 0x318e) return { vowel: 'eu', closed: true };
  const lower = ch.toLowerCase();
  if (/[a-z]/.test(lower)) return { vowel: 'aeiou'.includes(lower) ? (lower as Vowel) : 'eo', closed: !'aeiou'.includes(lower) };
  if (/[0-9]/.test(ch)) return { vowel: 'i', closed: true };
  return null;
}

export interface Syllable {
  midi: number;
  /** 초 */
  dur: number;
  gain: number;
  f1: number;
  f2: number;
  /** 음절 동안 끝으로 미끄러지는 높이(반음) */
  glide: number;
}

const SENTENCE_END = /[?？!！.。…~]/;
const PENTA = [0, 2, 4, 7, 9, 12];

function hashChar(c: number, i: number): number {
  let h = Math.imul(c ^ (i * 2654435761), 2246822519) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/**
 * 대사 line의 index번째 글자(코드 포인트 기준)의 음절. 공백·문장 부호면 null(소리 없음).
 * 억양: 문장이 끝으로 갈수록 조금씩 내려감 / `?`는 마지막 세 음절을 올림 / `!`는 높고 크게 / `…`·`.`은 끝을 내림(…는 작게) / `~`는 출렁임.
 */
export function syllable(v: VoiceProfile, line: string, index: number): Syllable | null {
  const chars = [...line];
  const ch = chars[index];
  if (ch === undefined) return null;
  const vo = vowelOf(ch);
  if (!vo) return null;

  // 이 글자가 속한 문장의 끝 부호와, 끝까지 남은 소리 나는 글자 수
  let end = '';
  let after = 0;
  for (let j = index + 1; j < chars.length; j++) {
    const c = chars[j]!;
    if (SENTENCE_END.test(c)) {
      end = c;
      break;
    }
    if (vowelOf(c)) after++;
  }
  let start = index;
  while (start > 0 && !SENTENCE_END.test(chars[start - 1]!)) start--;
  const sofar = chars.slice(start, index).filter((c) => vowelOf(c)).length;

  const h = hashChar(ch.codePointAt(0)!, sofar);
  const step = PENTA[Math.floor(h * PENTA.length)]!;
  let midi = v.base + (step / 12) * v.range - Math.min(3, sofar * 0.18);
  let gain = v.gain;
  let dur = 0.075 * v.slow * (vo.closed ? 0.85 : 1);
  let glide = 0;

  if (end === '?' || end === '？') {
    if (after < 3) midi += (3 - after) * 2;
    if (after === 0) glide = 3;
  } else if (end === '!' || end === '！') {
    midi += 2;
    gain *= 1.15;
  } else if (end === '…' || end === '.' || end === '。') {
    if (after < 2) midi -= (2 - after) * 1.5;
    if (end === '…') {
      gain *= 0.75;
      dur *= 1.2;
    }
    if (after === 0) glide = -1.5;
  } else if (end === '~') {
    glide = after % 2 === 0 ? 2 : -2;
  }
  const [f1, f2] = FORMANTS[vo.vowel];
  return { midi, dur, gain, f1: f1 * v.bright, f2: f2 * v.bright, glide };
}
