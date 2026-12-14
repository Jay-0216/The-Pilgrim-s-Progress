import { describe, expect, it, vi } from 'vitest';
import { createDialogueService, type DialogueAdapter } from '../src/ai/dialogueService';
import { switchableService } from '../src/ai/switchable';

const adapter = (ok: boolean): DialogueAdapter => ({ label: 'fake', probe: async () => ok, complete: async () => '{}' });

describe('AI 모드 켜기·끄기(설정)', () => {
  it('끄면 L0(off), 켜면 로컬 AI 서비스를 쓰고 상태를 알린다', async () => {
    let made = 0;
    const s = switchableService(() => (made++, createDialogueService(adapter(true))), false);
    expect(s.status()).toBe('off');
    expect(made).toBe(0); // 꺼져 있으면 연결 시도도 안 한다
    const seen = vi.fn();
    s.onStatus(seen);
    s.setEnabled(true);
    await s.probe();
    expect(s.status()).toBe('ready');
    expect(seen).toHaveBeenCalledWith('ready');
    s.setEnabled(false);
    expect(s.status()).toBe('off');
    expect(seen).toHaveBeenLastCalledWith('off');
    s.setEnabled(true);
    expect(made).toBe(1); // 다시 켜도 같은 서비스
  });
});
