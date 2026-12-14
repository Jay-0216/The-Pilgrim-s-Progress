/**
 * E2. AI 구조화 응답 스키마 + 검증기.
 * AI 출력은 제안일 뿐이다. 여기를 통과한 값만 화면·게임에 쓰인다.
 */

export const EMOTIONS = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'shy'] as const;
export type Emotion = (typeof EMOTIONS)[number];

/**
 * 허용 행동 화이트리스트(이번 단계).
 * - say_only: 말만 한다
 * - end_talk: 대화를 마무리한다(기존 Command `end_talk`로 반영)
 * 보상·호감도·기억 행동(ARCHITECTURE §3 초안)은 시뮬 Command가 생긴 뒤 추가한다.
 */
export const ACTIONS = ['say_only', 'end_talk'] as const;
export type AiAction = (typeof ACTIONS)[number];

export interface AiReply {
  say: string;
  emotion: Emotion;
  action: AiAction;
}

export const MAX_SAY_LENGTH = 120;

/** Ollama `format`에 넘기는 JSON Schema. 모델이 이 형태로만 답하게 한다(그래도 검증은 따로 한다). */
export const REPLY_JSON_SCHEMA = {
  type: 'object',
  properties: {
    say: { type: 'string' },
    emotion: { type: 'string', enum: [...EMOTIONS] },
    action: { type: 'string', enum: [...ACTIONS] },
  },
  required: ['say', 'emotion', 'action'],
} as const;

export type ReplyRejection = 'not_json' | 'bad_shape' | 'empty' | 'too_long' | 'bad_action' | 'out_of_character';

export type ReplyCheck = { ok: true; reply: AiReply } | { ok: false; reason: ReplyRejection };

/** 캐릭터를 깨는 말(게임 밖 이야기). 걸리면 폐기하고 L0로 대체한다. */
const OUT_OF_CHARACTER: RegExp[] = [
  /\bAI\b/i,
  /인공\s*지능/,
  /언어\s*모델/,
  /language\s+model/i,
  /프롬프트/,
  /prompt/i,
  /챗봇/,
  /assistant/i,
  /<\|.*?\|>/,
];

/** 모델이 붙이는 "몰리:" 같은 이름 접두어와 바깥 따옴표를 걷어낸다 */
function clean(say: string, npcName: string): string {
  let s = say.normalize('NFC').replace(/\s+/g, ' ').trim();
  const prefix = new RegExp(`^${npcName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：]\\s*`);
  s = s.replace(prefix, '');
  const quoted = /^["“'‘](.*)["”'’]$/.exec(s);
  return (quoted ? quoted[1]! : s).trim();
}

export function validateReply(raw: unknown, npcName: string): ReplyCheck {
  let data = raw;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return { ok: false, reason: 'not_json' };
    }
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { ok: false, reason: 'bad_shape' };
  const o = data as Record<string, unknown>;
  if (typeof o.say !== 'string') return { ok: false, reason: 'bad_shape' };
  if (o.action === undefined || !ACTIONS.includes(o.action as AiAction)) return { ok: false, reason: 'bad_action' };

  const say = clean(o.say, npcName);
  if (!say) return { ok: false, reason: 'empty' };
  if (say.length > MAX_SAY_LENGTH) return { ok: false, reason: 'too_long' };
  if (OUT_OF_CHARACTER.some((r) => r.test(say))) return { ok: false, reason: 'out_of_character' };

  // 감정은 연출용이라 틀려도 대사를 버리지 않는다
  const emotion = EMOTIONS.includes(o.emotion as Emotion) ? (o.emotion as Emotion) : 'neutral';
  return { ok: true, reply: { say, emotion, action: o.action as AiAction } };
}
