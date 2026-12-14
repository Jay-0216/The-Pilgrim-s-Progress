// 설정 > AI 탭 상태 표시와 데스크탑 어댑터(렌더러 쪽)
import { describe, expect, it } from 'vitest';
import { describeSetup, formatBytes } from '../src/ai/localStatus';
import { createDesktopOllamaAdapter } from '../src/ai/ollama';
import { REPLY_JSON_SCHEMA } from '../src/ai/reply';
import type { SetupState } from '../src/ai/desktopBridge';
import { sanitizeChatRequest } from '../electron/localAi/policy.mjs';

const st = (phase: SetupState['phase'], extra: Partial<SetupState> = {}): SetupState => ({
  phase,
  progress: null,
  error: null,
  model: 'gemma4:e4b',
  modelLabel: 'Gemma 4 E4B',
  modelSource: 'default',
  installedModels: [],
  ollamaInstalled: false,
  running: false,
  modelPresent: false,
  version: null,
  manualUrl: 'https://ollama.com/download/windows',
  ...extra,
});

describe('AI 탭 상태 표시', () => {
  it('다섯 상태로 묶는다', () => {
    expect(describeSetup(st('ready'), false).kind).toBe('off');
    expect(describeSetup(st('not-installed'), true)).toMatchObject({ kind: 'needs-install', action: '로컬 AI 설치·연결' });
    expect(describeSetup(st('not-running'), true)).toMatchObject({ kind: 'needs-install', badge: '연결 필요' });
    expect(describeSetup(st('no-model'), true).kind).toBe('needs-install');
    expect(describeSetup(st('downloading'), true).kind).toBe('installing');
    expect(describeSetup(st('ready', { version: '0.40.21' }), true)).toMatchObject({ kind: 'ready', badge: '연결됨', title: '모델: Gemma 4 E4B (기본)', action: null });
    expect(describeSetup(st('ready', { modelLabel: 'gemma4-e4b-same', modelSource: 'auto' }), true).title).toBe('모델: gemma4-e4b-same (설치된 모델 자동 선택)');
    // 꺼져 있어도 준비된 로컬 AI가 있으면 알려 준다(켜는 건 플레이어 선택)
    expect(describeSetup(st('ready'), false).detail).toContain('준비돼 있어');
    expect(describeSetup(st('error', { error: { code: 'hash', message: '해시 불일치' } }), true)).toMatchObject({ kind: 'error', detail: '해시 불일치', action: '다시 시도' });
  });

  it('진행률·단계·취소 가능 여부', () => {
    const d = describeSetup(st('pulling', { progress: { done: 3 * 1024 ** 3, total: 6 * 1024 ** 3 } }), true);
    expect(d).toMatchObject({ percent: 50, step: { index: 5, count: 6 }, canCancel: true });
    expect(d.detail).toContain('3.0GB / 6.0GB');
    expect(describeSetup(st('installing'), true).canCancel).toBe(false);
    expect(describeSetup(st('verifying'), true).percent).toBeNull();
  });

  it('크기 표시', () => {
    expect(formatBytes(2027628024)).toBe('1.9GB');
    expect(formatBytes(5 * 1024 ** 2)).toBe('5MB');
  });
});

describe('데스크탑 어댑터', () => {
  it('preload API로 요청하고, 메인 검사를 통과하는 형태로 보낸다', async () => {
    let sent: unknown;
    const a = createDesktopOllamaAdapter({
      ready: async () => true,
      chat: async (req) => {
        sent = req;
        return { ok: true, content: '{"say":"안녕"}' };
      },
    });
    expect(await a.probe()).toBe(true);
    expect(await a.complete([{ role: 'system', content: '너는 몰리' }, { role: 'user', content: '안녕' }])).toBe('{"say":"안녕"}');
    expect(sanitizeChatRequest(sent, 'gemma4:e4b').ok).toBe(true);
    expect(JSON.stringify(REPLY_JSON_SCHEMA).length).toBeLessThan(8000);
  });

  it('메인이 실패를 돌려주면 던지고(시간 초과는 TimeoutError), 연결 실패는 probe false', async () => {
    const timeout = createDesktopOllamaAdapter({ ready: async () => Promise.reject(new Error('x')), chat: async () => ({ ok: false, error: 'timeout' }) });
    expect(await timeout.probe()).toBe(false);
    await expect(timeout.complete([])).rejects.toMatchObject({ name: 'TimeoutError' });
    const net = createDesktopOllamaAdapter({ ready: async () => true, chat: async () => ({ ok: false, error: 'network' }) });
    await expect(net.complete([])).rejects.toThrow('desktop ollama network');
  });
});
