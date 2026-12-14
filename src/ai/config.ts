/**
 * AI 모드 설정. 로컬 AI(Ollama)에 닿는 길은 실행 환경마다 하나:
 * - desktop   : 데스크탑 앱. preload API → 메인 프로세스 → 127.0.0.1:11434 (자동 설치·연결 포함, 패키지 빌드에서도 동작)
 * - dev-proxy : 웹 개발 서버. 같은 출처 `/ollama` → Vite 프록시 → 127.0.0.1:11434
 * - web-direct: 웹 배포 빌드. 플레이어가 직접 설치하고 설정에서 "연결"을 눌렀을 때만 127.0.0.1:11434에 직접
 *               (그 전에는 로컬 주소로 요청을 하나도 보내지 않는다)
 *
 * `.env.local`(커밋 안 함, 웹 개발·웹 배포용):
 *   VITE_AI_MODE=off            # L0만 쓰고 싶을 때
 *   VITE_OLLAMA_MODEL=gemma4:e4b
 * 데스크탑 앱의 모델은 메인 프로세스가 정한다(BLACKOUT_OLLAMA_MODEL, electron/main.mjs).
 */
import { createDialogueService } from './dialogueService';
import { switchableService, type SwitchableService } from './switchable';
import { createDesktopOllamaAdapter, createOllamaAdapter } from './ollama';
import { desktopLocalAi } from './desktopBridge';

export const DEFAULT_OLLAMA_MODEL = 'gemma4:e4b';
/** 웹 배포 빌드가 직접 연결하는 주소(이 주소 하나만) */
export const WEB_OLLAMA_ORIGIN = 'http://127.0.0.1:11434';
/** 웹 배포 빌드: 플레이어가 연결을 켰는지(이 브라우저에만 기억) */
const WEB_LINK_KEY = 'pilgrims.webLocalAi';

export type AiMode = { kind: 'off' } | { kind: 'local'; model: string };
export type LocalAiRoute = 'desktop' | 'dev-proxy' | 'web-direct';

export function aiMode(env: { VITE_AI_MODE?: string; VITE_OLLAMA_MODEL?: string; [key: string]: unknown }): AiMode {
  if (env.VITE_AI_MODE === 'off') return { kind: 'off' };
  return { kind: 'local', model: env.VITE_OLLAMA_MODEL?.trim() || DEFAULT_OLLAMA_MODEL };
}

export function localAiRoute(): LocalAiRoute {
  if (desktopLocalAi()) return 'desktop';
  return import.meta.env.DEV ? 'dev-proxy' : 'web-direct';
}

export function webLocalAiLinked(): boolean {
  try {
    return localStorage.getItem(WEB_LINK_KEY) === '1';
  } catch {
    return false;
  }
}

export function setWebLocalAiLinked(on: boolean): void {
  try {
    if (on) localStorage.setItem(WEB_LINK_KEY, '1');
    else localStorage.removeItem(WEB_LINK_KEY);
  } catch {
    /* 저장 못 해도 이번 실행엔 영향 없음 */
  }
}

/** 웹 전용 어댑터(개발 프록시 또는 직접 연결) */
export function webOllamaAdapter() {
  const mode = aiMode(import.meta.env);
  const model = mode.kind === 'local' ? mode.model : DEFAULT_OLLAMA_MODEL;
  return createOllamaAdapter({ model, baseUrl: localAiRoute() === 'dev-proxy' ? '/ollama' : WEB_OLLAMA_ORIGIN });
}

/**
 * 게임이 쓰는 Dialogue Service. 로컬 AI를 쓸 수 없으면 어댑터 없이 L0 전용.
 * enabled: 설정의 AI 모드(켜기·끄기). 돌려준 setEnabled로 게임 중에도 바꾼다.
 */
export function createGameDialogueService(enabled = true): SwitchableService {
  const off = () => switchableService(() => createDialogueService(null), false);
  if (aiMode(import.meta.env).kind === 'off') return off();
  const route = localAiRoute();
  if (route === 'desktop') {
    const bridge = desktopLocalAi()!;
    return switchableService(() => {
      const service = createDialogueService(createDesktopOllamaAdapter(bridge));
      void service.probe();
      // 설정에서 설치·연결이 끝나면 새로고침 없이 바로 쓴다
      bridge.onState((s) => {
        if (s.phase === 'ready' && service.status() !== 'ready') void service.probe();
      });
      return service;
    }, enabled);
  }
  return switchableService(() => {
    const inner = webOllamaAdapter();
    // 웹 배포 빌드: 연결을 켜기 전에는 로컬 주소로 아무 요청도 보내지 않는다(켜면 다음 대화 때 다시 확인)
    const gated = route !== 'web-direct' ? inner : {
      label: inner.label,
      probe: (signal?: AbortSignal) => (webLocalAiLinked() ? inner.probe(signal) : Promise.resolve(false)),
      complete: inner.complete,
    };
    const service = createDialogueService(gated);
    void service.probe();
    return service;
  }, enabled);
}
