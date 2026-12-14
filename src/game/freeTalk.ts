import type { GameContent } from '../sim/content/types';
import type { WorldState } from '../sim/core/types';
import { fallbackReply, type DialogueService } from '../ai/dialogueService';
import { npcContext } from '../ai/prompt';
import type { FreeTalkPort } from './ui/dialogueBox';

/**
 * 대화창 ↔ Dialogue Service 연결. 프롬프트 재료는 요청 시점의 시뮬 상태에서 읽기만 한다.
 * 이번 단계의 AI 답은 화면 대사로만 쓰이고 시뮬 상태(호감도·기억)를 바꾸지 않는다.
 */
export function createFreeTalk(service: DialogueService, getWorld: () => WorldState, content: GameContent, playerId: string): FreeTalkPort {
  return {
    status: () => service.status(),
    onStatus: (l) => service.onStatus(l),
    end(npcId) {
      service.forget(npcId);
      // 연결이 끊겼던 경우 다음 대화 전에 다시 확인(Ollama를 나중에 켜도 새로고침 없이 복구)
      if (service.status() === 'offline') void service.probe();
    },
    async ask(npcId, text) {
      const ctx = npcContext(getWorld(), content, playerId, npcId);
      if (!ctx) return { kind: 'fallback', reply: fallbackReply('상대', false), reason: 'unavailable' };
      return service.ask(ctx, text);
    },
  };
}
