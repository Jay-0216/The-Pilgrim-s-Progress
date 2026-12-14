// 설정의 AI 모드(로컬 AI·끔)를 게임 중에 바꿀 수 있게 L0 서비스와 로컬 AI 서비스를 갈아 끼운다.
import { createDialogueService, type AiStatus, type DialogueService } from './dialogueService';

export interface SwitchableService extends DialogueService {
  setEnabled(on: boolean): void;
}

/** makeOn: 처음 켤 때 한 번만 만든다(꺼져 있으면 로컬 서버에 연결 시도도 하지 않는다) */
export function switchableService(makeOn: () => DialogueService, enabled: boolean): SwitchableService {
  const off = createDialogueService(null);
  let on: DialogueService | null = null;
  let useOn = false;
  const listeners = new Set<(s: AiStatus) => void>();
  const active = () => (useOn && on ? on : off);
  const emit = () => listeners.forEach((l) => l(active().status()));

  const setEnabled = (want: boolean) => {
    if (want === useOn) return;
    useOn = want;
    if (want && !on) {
      on = makeOn();
      on.onStatus((s) => {
        if (useOn) listeners.forEach((l) => l(s));
      });
    }
    emit();
  };
  setEnabled(enabled);

  return {
    get label() {
      return active().label;
    },
    status: () => active().status(),
    onStatus(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    probe: () => active().probe(),
    ask: (ctx, text) => active().ask(ctx, text),
    forget(npcId) {
      off.forget(npcId);
      on?.forget(npcId);
    },
    setEnabled,
  };
}
