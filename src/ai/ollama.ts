/**
 * L2(로컬 모델) 어댑터: Ollama `/api/chat`.
 * 브라우저는 같은 출처의 `/ollama` 경로로 요청하고, Vite 개발 서버 프록시가 로컬 Ollama로 넘긴다.
 * 웹 배포 빌드는 127.0.0.1:11434에 직접(플레이어가 연결을 켰을 때만), 데스크탑 앱은 아래 데스크탑 어댑터(config.ts 참고).
 */
import type { DialogueAdapter } from './dialogueService';
import type { ChatMessage } from './prompt';
import { REPLY_JSON_SCHEMA } from './reply';
import type { DesktopLocalAi } from './desktopBridge';

/** 마지막 사용 후 모델을 메모리에 붙잡아 두는 시간 */
const KEEP_ALIVE = '30m';

export interface OllamaOptions {
  model: string;
  /** 기본 '/ollama' (vite.config.ts 프록시) */
  baseUrl?: string;
  fetch?: typeof fetch;
}

export function createOllamaAdapter(opts: OllamaOptions): DialogueAdapter {
  const base = opts.baseUrl ?? '/ollama';
  const f = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  return {
    label: `ollama:${opts.model}`,

    async probe(signal) {
      try {
        const res = await f(`${base}/api/tags`, { signal });
        if (!res.ok) return false;
        const data = (await res.json()) as { models?: { name?: string; model?: string }[] };
        // 태그 생략 시 Ollama는 ':latest'로 저장한다
        const want = opts.model.includes(':') ? opts.model : `${opts.model}:latest`;
        const found = (data.models ?? []).some((m) => m.name === want || m.model === want);
        // 빈 대화로 모델을 미리 메모리에 올린다(첫 대답 지연 감소). 실패해도 무시
        if (found) void f(`${base}/api/chat`, { method: 'POST', body: JSON.stringify({ model: opts.model, messages: [], keep_alive: KEEP_ALIVE }) }).catch(() => {});
        return found;
      } catch {
        return false;
      }
    },

    async complete(messages: ChatMessage[], signal) {
      const res = await f(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          model: opts.model,
          messages,
          stream: false,
          // 사고 모드 끔: 대사 한두 줄에 추론 토큰을 쓰면 느리기만 하다
          think: false,
          format: REPLY_JSON_SCHEMA,
          keep_alive: KEEP_ALIVE,
          options: { temperature: 0.7, num_predict: 200 },
        }),
      });
      if (!res.ok) throw new Error(`ollama ${res.status}`);
      const data = (await res.json()) as { message?: { content?: unknown } };
      return data.message?.content;
    },
  };
}

/**
 * 데스크탑 앱 어댑터: 같은 요청을 preload API로 메인 프로세스에 넘긴다.
 * 메인이 요청을 검사하고 모델을 정한 뒤 127.0.0.1:11434로 보낸다(렌더러는 로컬 주소에 직접 닿지 않는다).
 */
export function createDesktopOllamaAdapter(bridge: Pick<DesktopLocalAi, 'ready' | 'chat'>, label = 'ollama:desktop'): DialogueAdapter {
  return {
    label,
    probe: async () => bridge.ready().catch(() => false),
    async complete(messages: ChatMessage[], signal) {
      const res = await new Promise<Awaited<ReturnType<DesktopLocalAi['chat']>>>((resolve, reject) => {
        // IPC는 중간에 끊을 수 없으니, 서비스의 시간 제한이 오면 결과를 버린다
        signal?.addEventListener('abort', () => reject(signal.reason ?? new DOMException('aborted', 'AbortError')), { once: true });
        bridge.chat({ messages, format: REPLY_JSON_SCHEMA, options: { temperature: 0.7, num_predict: 200 } }).then(resolve, reject);
      });
      if (!res.ok) {
        if (res.error === 'timeout') throw new DOMException('timeout', 'TimeoutError');
        throw new Error(`desktop ollama ${res.error}`);
      }
      return res.content;
    },
  };
}
