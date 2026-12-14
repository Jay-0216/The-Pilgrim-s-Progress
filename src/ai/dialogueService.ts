/**
 * E1. Dialogue Service: 입력 필터 → 어댑터(L1/L2) → 검증기 → 실패 시 L0 폴백.
 * 어댑터는 모델 호출만 한다. 상태·규칙 판단은 여기와 검증기가 한다.
 */
import { filterInput } from './inputFilter';
import { particle } from '../sim/story/text';
import { buildMessages, MAX_TURNS_IN_PROMPT, type ChatMessage, type NpcContext, type Turn } from './prompt';
import { validateReply, type AiReply, type ReplyRejection } from './reply';

export interface DialogueAdapter {
  /** 로그·문서용 이름(예: 'ollama:gemma4') */
  readonly label: string;
  /** 쓸 수 있는지(서버·모델 존재). 던지지 않는다. */
  probe(signal?: AbortSignal): Promise<boolean>;
  /** 모델 원문 응답(JSON 문자열 등). 네트워크 실패면 던진다. */
  complete(messages: ChatMessage[], signal?: AbortSignal): Promise<unknown>;
}

/** off: AI 모드 아님(L0 전용) · checking: 연결 확인 중 · ready · offline: 연결 실패로 L0 전환 */
export type AiStatus = 'off' | 'checking' | 'ready' | 'offline';

export type AskResult =
  /** 입력 필터 차단. AI를 부르지 않았다 */
  | { kind: 'blocked'; message: string }
  | { kind: 'ai'; reply: AiReply }
  /** AI 실패 → L0 대체 대사. offline이면 이후 입력 칸이 비활성으로 바뀐다 */
  | { kind: 'fallback'; reply: AiReply; reason: ReplyRejection | 'network' | 'timeout' | 'unavailable' };

export interface DialogueService {
  readonly label: string;
  status(): AiStatus;
  onStatus(listener: (s: AiStatus) => void): () => void;
  /** 연결 다시 확인 */
  probe(): Promise<AiStatus>;
  /** 대화 한 번(NPC별 최근 턴은 서비스가 들고 있다. 저장하지 않음 — T7) */
  ask(ctx: NpcContext, rawInput: string): Promise<AskResult>;
  /** 대화가 끝나면 그 NPC와의 최근 턴을 비운다 */
  forget(npcId: string): void;
}

export const DEFAULT_TIMEOUT_MS = 30_000;

/** 받침 유무로 조사 고르기(은/는 등) */
export function josa(word: string, withBatchim: string, _without?: string): string {
  // 받침 규칙은 대사 치환과 같은 곳(src/sim/story/text.ts)
  return particle(word, withBatchim);
}

/** L0 대체 대사: AI가 답하지 못할 때 캐릭터를 깨지 않는 짧은 서술. 다음 행동(선택지)을 안내한다. */
export function fallbackReply(npcName: string, offline: boolean): AiReply {
  const say = offline
    ? `(${npcName}${josa(npcName, '은', '는')} 잘 못 알아들은 눈치다. 선택지로 이야기해 보자.)`
    : `(${npcName}${josa(npcName, '이', '가')} 잠시 머뭇거린다. 다르게 말해 볼까?)`;
  return { say, emotion: 'neutral', action: 'say_only' };
}

export function createDialogueService(adapter: DialogueAdapter | null, opts: { timeoutMs?: number } = {}): DialogueService {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let current: AiStatus = adapter ? 'checking' : 'off';
  const listeners = new Set<(s: AiStatus) => void>();
  const history = new Map<string, Turn[]>();

  const set = (s: AiStatus) => {
    if (s === current) return;
    current = s;
    listeners.forEach((l) => l(s));
  };

  const probe = async (): Promise<AiStatus> => {
    if (!adapter) return 'off';
    set('checking');
    const ok = await adapter.probe(AbortSignal.timeout(5_000)).catch(() => false);
    set(ok ? 'ready' : 'offline');
    return current;
  };

  return {
    label: adapter?.label ?? 'L0',
    status: () => current,
    onStatus(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    probe,
    forget: (npcId) => history.delete(npcId),

    async ask(ctx, rawInput) {
      const filtered = filterInput(rawInput);
      if (!filtered.ok) return { kind: 'blocked', message: filtered.message };
      if (!adapter || current !== 'ready') {
        return { kind: 'fallback', reply: fallbackReply(ctx.name, true), reason: 'unavailable' };
      }

      const turns = history.get(ctx.npcId) ?? [];
      const messages = buildMessages(ctx, turns, filtered.text);
      let raw: unknown;
      try {
        raw = await adapter.complete(messages, AbortSignal.timeout(timeoutMs));
      } catch (e) {
        const timeout = e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError');
        // 시간 초과는 모델이 느린 것일 수 있어 연결은 유지, 네트워크 실패는 L0로 전환
        if (!timeout) set('offline');
        return { kind: 'fallback', reply: fallbackReply(ctx.name, !timeout), reason: timeout ? 'timeout' : 'network' };
      }

      const check = validateReply(raw, ctx.name);
      if (!check.ok) return { kind: 'fallback', reply: fallbackReply(ctx.name, false), reason: check.reason };
      history.set(ctx.npcId, [...turns, { player: filtered.text, npc: check.reply.say }].slice(-MAX_TURNS_IN_PROMPT));
      return { kind: 'ai', reply: check.reply };
    },
  };
}
