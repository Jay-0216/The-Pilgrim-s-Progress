import type { Gender } from '../core/avatarTypes';

/** 이름이 아직 없을 때 주인공 표기 */
export const UNKNOWN_HERO = '???';
/** 고향 마을 이름을 짓기 전 `{village}` 표기(✅ 그 전까지는 이름 없이 "마을/우리 마을") */
export const UNNAMED_VILLAGE = '우리 마을';

// ---------------------------------------------------------------- 받침

/** 끝소리: 받침 없음 / 받침(ㄹ 아님) / ㄹ 받침. 조사 고르기에 필요한 것만 */
export type Coda = 'none' | 'final' | 'rieul';

/** 숫자 끝자리 읽는 소리(일·이·삼…)의 받침 */
const DIGIT_CODA: Coda[] = ['final', 'rieul', 'none', 'final', 'none', 'none', 'final', 'rieul', 'rieul', 'none'];
/** 끝이 0이면 자릿수 읽기: 십(ㅂ)·백(ㄱ)·천(ㄴ)·만(ㄴ), 그 이상은 '영'으로 본다 */
const ZEROS_CODA: Coda[] = ['final', 'final', 'final', 'final', 'final'];

/**
 * 단어 끝소리. 한글(완성형·자모), 숫자(읽는 소리), 영문(간단 규칙)을 본다.
 * 영문 규칙: l → ㄹ, m·n·ng·b·ck로 끝나면 받침(Tom 톰, Bob 밥, Jack 잭), 나머지는 받침 없음(Mia 미아, Kate 케이트, Mark 마크).
 * 정확하지 않을 수 있는 추측 규칙이다(이름 규칙상 한글·영문·숫자만 들어온다).
 */
export function codaOf(word: string): Coda {
  const w = word.trim();
  const ch = w[w.length - 1];
  if (!ch) return 'none';
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    return jong === 0 ? 'none' : jong === 8 ? 'rieul' : 'final';
  }
  // 한글 자모만 쓴 이름(ㄱ~ㅎ = 받침처럼, ㅏ~ㅣ = 모음)
  if (code >= 0x3131 && code <= 0x314e) return ch === 'ㄹ' ? 'rieul' : 'final';
  if (code >= 0x314f && code <= 0x3163) return 'none';
  if (/[0-9]/.test(ch)) {
    if (ch !== '0') return DIGIT_CODA[Number(ch)]!;
    const zeros = w.length - w.replace(/0+$/, '').length;
    if (zeros === w.length) return 'final'; // 영
    return ZEROS_CODA[zeros - 1] ?? 'final';
  }
  const lower = w.toLowerCase();
  if (/[a-z]$/.test(lower)) {
    if (lower.endsWith('l')) return 'rieul';
    if (/(m|n|ng|b|ck)$/.test(lower)) return 'final';
    return 'none';
  }
  return 'final';
}

// ---------------------------------------------------------------- 조사

/**
 * 조사 짝: [받침 있을 때, 받침 없을 때]. 대사에는 받침 있는 쪽을 쓴다(`{hero|이라}`).
 * 받침 없는 쪽으로 써도 되는 것은 헷갈리지 않는 것만(가·는·를·와·로·예요). '야'는 부름(아/야)·서술(이야/야)이 겹쳐서 받지 않는다.
 * 목록에 없어도 '이'로 시작하면 서술격 조사로 보고 받침 없을 때 '이'를 뺀다(이라고·이라는·이지만…).
 */
const PAIRS: [string, string][] = [
  ['이', '가'],
  ['은', '는'],
  ['을', '를'],
  ['과', '와'],
  ['아', '야'],
  ['으로', '로'],
  ['으로서', '로서'],
  ['으로써', '로써'],
  ['이에요', '예요'],
  ['이었', '였'],
  ['이여', '여'],
];
const BY_FINAL = new Map(PAIRS);
const BY_NONE = new Map(PAIRS.filter(([, n]) => n !== '야' && n !== '여' && n !== '였').map(([f, n]) => [n, f]));

/** 조사가 우리가 아는 꼴인지(콘텐츠 검사용) */
export function knownParticle(p: string): boolean {
  return BY_FINAL.has(p) || BY_NONE.has(p) || (p.startsWith('이') && p.length >= 2) || p.startsWith('으');
}

/** 단어 끝소리에 맞는 조사. 모르는 꼴이면 그대로 */
export function particle(word: string, written: string): string {
  const withFinal = BY_NONE.get(written) ?? written;
  const coda = codaOf(word);
  const pair = BY_FINAL.get(withFinal);
  // (으)로: ㄹ 받침은 받침 없는 쪽(서울로, 칼로)
  if (withFinal.startsWith('으로')) return coda === 'final' ? withFinal : withFinal.slice(1);
  if (coda !== 'none') return withFinal;
  if (pair !== undefined) return pair;
  if (withFinal.startsWith('이') && withFinal.length >= 2) return withFinal.slice(1);
  return withFinal;
}

/** 단어 + 맞는 조사 */
export function withParticle(word: string, written: string): string {
  return word + particle(word, written);
}

// ---------------------------------------------------------------- 대사 치환

/** {hero} · {hero|조사} · {gender|남|여} (·{gender|남|여|조사}) */
const TOKEN = /\{([^{}]*)\}/g;

/**
 * 대사 치환.
 * - `{hero}` 주인공 이름, `{hero|이라}` 이름 + 받침에 맞는 조사(재윤이라 / 하루라)
 * - `{gender|총각|아가씨}` 성별 호칭(성별 미정이면 앞쪽: 지금까지의 대사가 남자 주인공 기준), `{gender|형|누나|이}` 호칭 + 조사
 * 모르는 표시는 그대로 둔다(콘텐츠 테스트가 badPlaceholders로 잡는다).
 */
export function fillLine(text: string, heroName: string | null, gender: Gender | null): string {
  return text.replace(TOKEN, (whole, body: string) => {
    const parts = body.split('|');
    if (parts[0] === 'hero' && parts.length <= 2) {
      const name = heroName ?? UNKNOWN_HERO;
      return parts.length === 2 ? withParticle(name, parts[1]!) : name;
    }
    if (parts[0] === 'gender' && (parts.length === 3 || parts.length === 4)) {
      const word = gender === 'f' ? parts[2]! : parts[1]!;
      return parts.length === 4 ? withParticle(word, parts[3]!) : word;
    }
    return whole;
  });
}

/** 대사에 쓴 치환 표시가 올바른지(콘텐츠 검사용). 잘못된 {…} 목록 */
export function badPlaceholders(text: string): string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const parts = m[1]!.split('|');
    const ok =
      (parts[0] === 'hero' && (parts.length === 1 || (parts.length === 2 && knownParticle(parts[1]!)))) ||
      (parts[0] === 'gender' && parts.length >= 3 && parts.length <= 4 && parts[1]! !== '' && parts[2]! !== '' && (parts.length === 3 || knownParticle(parts[3]!))) ||
      // 조작 키 이름(설정의 키맵을 따른다): {key:attack} 대표 키, {keys:counter} 두 칸 모두. 화면이 바꾼다(src/game/settings/runtime.ts fillKeyNames)
      (parts.length === 1 && /^keys?:[a-zA-Z]+$/.test(parts[0]!));
    if (!ok) bad.push(m[0]);
  }
  // 짝이 안 맞는 중괄호
  const rest = text.replace(TOKEN, '');
  if (/[{}]/.test(rest)) bad.push(rest.match(/[{}][^{}]*/)![0]);
  return bad;
}
