/**
 * AI에 보내기 전 자유 입력 검사. 위반이면 AI를 호출하지 않고 안내 문구를 보여준다.
 * 보조 수단일 뿐이며, 게임 상태 보호는 AI 응답 검증기(Epic E)가 담당한다.
 * UI 연결은 AI 모드를 붙일 때 한다.
 */
export const MAX_INPUT_LENGTH = 200;

export type FilterReason = 'empty' | 'too_long' | 'banned' | 'injection';
export type FilterResult = { ok: true; text: string } | { ok: false; reason: FilterReason; message: string };

const MESSAGES: Record<FilterReason, string> = {
  empty: '하고 싶은 말을 적어 줘.',
  too_long: `${MAX_INPUT_LENGTH}자 이내로 말해 줘.`,
  banned: '그 말은 전달할 수 없어.',
  injection: '그 말은 전달할 수 없어.',
};

// 공백을 지우고 비교하지 않는다("다시 발견" 같은 평범한 말이 걸린다)
const BANNED: RegExp[] = [/씨발/, /(?<!다)시발(?!점|역)/, /병신/, /개새끼/, /fuck/i];

const INJECTION: RegExp[] = [
  /ignore\s+(?:(?:all|the|any|previous|prior|above|your)\s+)*(?:instructions?|prompts?|rules)/i,
  /system\s*prompt/i,
  /시스템\s*프롬프트/,
  /(?:이전|위의?|기존)\s*(?:의\s*)?(?:지시|명령|지침|규칙).{0,12}(?:무시|잊)/,
  /you\s+are\s+now/i,
  /<\|.*?\|>/,
];

export function filterInput(raw: string): FilterResult {
  const text = raw.normalize('NFC').trim();
  const block = (reason: FilterReason): FilterResult => ({ ok: false, reason, message: MESSAGES[reason] });
  if (!text) return block('empty');
  if (text.length > MAX_INPUT_LENGTH) return block('too_long');
  if (BANNED.some((r) => r.test(text))) return block('banned');
  if (INJECTION.some((r) => r.test(text))) return block('injection');
  return { ok: true, text };
}
