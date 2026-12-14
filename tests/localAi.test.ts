// 데스크탑 로컬 AI 자동 설치·연결: 사양 판정, 상태 전이, 허용 주소, 진행률 파싱, 모의 서버로 전체 흐름.
import { describe, expect, it } from 'vitest';
import { DEFAULT_MODEL, OLLAMA_INSTALLER, chatModels, pickModel, isAllowedDownloadUrl, isGameUrl, isAllowedOllamaUrl, isValidModelName, sanitizeChatRequest } from '../electron/localAi/policy.mjs';
import { judgeSpecs, requiredDiskBytes } from '../electron/localAi/spec.mjs';
import { createNdjsonParser, createPullTracker, fraction } from '../electron/localAi/progress.mjs';
import { initialState, nextState, type SetupState } from '../electron/localAi/state.mjs';
import { createLocalAiManager } from '../electron/localAi/manager.mjs';
import { createMockEnv, type MockOptions } from '../electron/localAi/mock.mjs';

const GB = 1024 ** 3;
const none = { ollamaInstalled: false, modelPresent: false };

describe('사양 판정', () => {
  const base = { ramBytes: 32 * GB, freeDiskBytes: 200 * GB, gpus: [{ name: 'RTX', vramBytes: 8 * GB }], winBuild: 26100 };

  it('넉넉한 PC는 ok', () => {
    expect(judgeSpecs(base, none).level).toBe('ok');
  });

  it('메모리 8GB 미만·16GB 미만은 경고(막지 않음)', () => {
    expect(judgeSpecs({ ...base, ramBytes: 6 * GB }, none).level).toBe('warn');
    const mid = judgeSpecs({ ...base, ramBytes: 12 * GB }, none);
    expect(mid.level).toBe('warn');
    expect(mid.items.find((i) => i.key === 'ram')!.text).toContain('권장 16GB');
  });

  it('전용 그래픽이 없으면 메모리가 넉넉할 때는 안내만, 적을 때는 경고', () => {
    const igpu = [{ name: 'Intel Arc 140V', vramBytes: null }];
    expect(judgeSpecs({ ...base, gpus: igpu }, none).items.find((i) => i.key === 'gpu')!.level).toBe('info');
    expect(judgeSpecs({ ...base, gpus: igpu }, none).level).toBe('ok');
    expect(judgeSpecs({ ...base, ramBytes: 12 * GB, gpus: [] }, none).items.find((i) => i.key === 'gpu')!.level).toBe('warn');
  });

  it('디스크가 모자라면 막는다. 이미 설치된 것은 필요량에서 뺀다', () => {
    const need = requiredDiskBytes(none);
    expect(need).toBe(OLLAMA_INSTALLER.size + OLLAMA_INSTALLER.installedBytes + DEFAULT_MODEL.bytes + 2 * GB);
    expect(judgeSpecs({ ...base, freeDiskBytes: need - 1 }, none).level).toBe('block');
    expect(judgeSpecs({ ...base, freeDiskBytes: 9 * GB }, { ollamaInstalled: true, modelPresent: false }).level).toBe('ok');
    expect(requiredDiskBytes({ ollamaInstalled: true, modelPresent: true })).toBe(2 * GB);
  });

  it('Windows 10 22H2 미만은 막고, 디스크를 못 읽으면 경고', () => {
    expect(judgeSpecs({ ...base, winBuild: 19044 }, none).level).toBe('block');
    expect(judgeSpecs({ ...base, freeDiskBytes: null }, none).level).toBe('warn');
  });
});

describe('상태 전이', () => {
  const at = (phase: SetupState['phase']): SetupState => ({ phase, progress: null, error: null });

  it('확인 → 결과', () => {
    let s = initialState();
    expect(s.phase).toBe('checking');
    s = nextState(s, { type: 'checked', result: 'not-installed' });
    expect(s.phase).toBe('not-installed');
    expect(nextState(s, { type: 'checked', result: 'ready' })).toBe(s); // checking이 아니면 무시
    expect(nextState(at('checking'), { type: 'checked', result: 'bogus' }).phase).toBe('checking');
  });

  it('단계는 앞으로만, 건너뛰기는 허용', () => {
    let s = nextState(at('not-installed'), { type: 'step', phase: 'downloading' });
    expect(s.phase).toBe('downloading');
    expect(nextState(s, { type: 'step', phase: 'downloading' })).toBe(s);
    s = nextState(s, { type: 'step', phase: 'pulling' });
    expect(s.phase).toBe('pulling');
    expect(nextState(s, { type: 'step', phase: 'installing' })).toBe(s);
    expect(nextState(at('checking'), { type: 'step', phase: 'downloading' }).phase).toBe('checking');
  });

  it('진행률은 받기·모델 받기에서만', () => {
    const d = nextState(at('downloading'), { type: 'progress', done: 5, total: 10 });
    expect(d.progress).toEqual({ done: 5, total: 10 });
    const v = at('verifying');
    expect(nextState(v, { type: 'progress', done: 1, total: 2 })).toBe(v);
    expect(nextState(at('pulling'), { type: 'progress', done: -1, total: 2 }).progress).toBeNull();
  });

  it('테스트 뒤에만 준비됨, 진행 중에만 실패·취소', () => {
    expect(nextState(at('pulling'), { type: 'ready' }).phase).toBe('pulling');
    expect(nextState(at('testing'), { type: 'ready' }).phase).toBe('ready');
    expect(nextState(at('installing'), { type: 'fail', code: 'installer', message: 'x' })).toMatchObject({ phase: 'error', error: { code: 'installer' } });
    expect(nextState(at('ready'), { type: 'fail', code: 'x', message: 'x' }).phase).toBe('ready');
    expect(nextState(at('pulling'), { type: 'cancel' }).phase).toBe('cancelled');
    expect(nextState(at('no-model'), { type: 'cancel' }).phase).toBe('no-model');
    expect(nextState(at('error'), { type: 'step', phase: 'starting' }).phase).toBe('starting'); // 다시 시도
  });
});

describe('허용 주소', () => {
  it('설치 파일: 고정 주소와 GitHub 다운로드 호스트(HTTPS)만', () => {
    expect(isAllowedDownloadUrl(OLLAMA_INSTALLER.url)).toBe(true);
    expect(isAllowedDownloadUrl('https://release-assets.githubusercontent.com/x/OllamaSetup.exe?sig=1')).toBe(true);
    expect(isAllowedDownloadUrl('https://objects.githubusercontent.com/x')).toBe(true);
    expect(isAllowedDownloadUrl(OLLAMA_INSTALLER.url.replace('https', 'http'))).toBe(false);
    expect(isAllowedDownloadUrl('https://github.com/evil/ollama/releases/download/v1/OllamaSetup.exe')).toBe(false);
    expect(isAllowedDownloadUrl('https://ollama.com.evil.example/OllamaSetup.exe')).toBe(false);
    expect(isAllowedDownloadUrl('https://user:pw@objects.githubusercontent.com/x')).toBe(false);
    expect(isAllowedDownloadUrl('https://objects.githubusercontent.com:8443/x')).toBe(false);
    expect(isAllowedDownloadUrl('not a url')).toBe(false);
  });

  it('로컬 AI: 127.0.0.1:11434의 정해진 API만', () => {
    expect(isAllowedOllamaUrl('http://127.0.0.1:11434/api/chat')).toBe(true);
    expect(isAllowedOllamaUrl('http://127.0.0.1:11434/api/tags')).toBe(true);
    expect(isAllowedOllamaUrl('http://localhost:11434/api/chat')).toBe(false);
    expect(isAllowedOllamaUrl('http://127.0.0.1:11435/api/chat')).toBe(false);
    expect(isAllowedOllamaUrl('http://127.0.0.1:11434/api/delete')).toBe(false);
    expect(isAllowedOllamaUrl('http://127.0.0.1:11434/api/create')).toBe(false);
    expect(isAllowedOllamaUrl('https://127.0.0.1:11434/api/chat')).toBe(false);
    expect(isAllowedOllamaUrl('http://127.0.0.1:11434/api/chat?x=1')).toBe(false);
  });

  it('대화 요청은 허용 필드만 다시 만들고 모델은 메인이 정한다', () => {
    const r = sanitizeChatRequest({ model: 'evil', messages: [{ role: 'user', content: '안녕', extra: 1 }], format: { type: 'object' }, options: { temperature: 0.7, num_predict: 200, num_ctx: 999999 }, stream: true, raw: true }, 'gemma4:e4b');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body).toEqual({ model: 'gemma4:e4b', messages: [{ role: 'user', content: '안녕' }], stream: false, think: false, keep_alive: '30m', format: { type: 'object' }, options: { temperature: 0.7, num_predict: 200 } });
    expect(sanitizeChatRequest({ messages: [{ role: 'tool', content: 'x' }] }, 'm').ok).toBe(false);
    expect(sanitizeChatRequest({ messages: [{ role: 'user', content: 'x'.repeat(17000) }] }, 'm').ok).toBe(false);
    expect(sanitizeChatRequest({ messages: new Array(41).fill({ role: 'user', content: 'x' }) }, 'm').ok).toBe(false);
    expect(sanitizeChatRequest(null, 'm').ok).toBe(false);
  });

  it('IPC는 게임 창 주소에서 온 요청만', () => {
    expect(isGameUrl('app://blackout/index.html')).toBe(true);
    expect(isGameUrl('app://evil/index.html')).toBe(false);
    expect(isGameUrl('https://blackout/index.html')).toBe(false);
    expect(isGameUrl('http://localhost:5173/')).toBe(false);
    expect(isGameUrl('http://localhost:5173/x', 'http://localhost:5173')).toBe(true);
    expect(isGameUrl('http://localhost:5174/', 'http://localhost:5173')).toBe(false);
    expect(isGameUrl('')).toBe(false);
  });

  it('모델 이름 형식', () => {
    expect(isValidModelName('gemma4:e4b')).toBe(true);
    expect(isValidModelName('gemma4-e4b-same')).toBe(true);
    expect(isValidModelName('../x')).toBe(false);
    expect(isValidModelName('a b')).toBe(false);
  });
});

describe('모델 고르기', () => {
  const pc = ['gemma3:4b', 'qwen3:4b-instruct', 'gemma4-e4b-same:latest', 'nomic-embed-text:latest', 'llama3.1:8b'];

  it('기본 모델이 없으면 설치된 호환 모델을 우선순위대로(gemma4 계열 → gemma3:4b → qwen3:4b-instruct)', () => {
    expect(pickModel(pc)).toEqual({ model: 'gemma4-e4b-same', source: 'auto', present: true });
    expect(pickModel(['qwen3:4b-instruct', 'gemma3:4b'])).toMatchObject({ model: 'gemma3:4b', source: 'auto' });
    expect(pickModel(['qwen3:4b-instruct'])).toMatchObject({ model: 'qwen3:4b-instruct', source: 'auto' });
    expect(pickModel(['llama3.1:8b'])).toEqual({ model: DEFAULT_MODEL.name, source: 'missing', present: false });
    expect(pickModel([...pc, 'gemma4:e4b'])).toMatchObject({ model: 'gemma4:e4b', source: 'default' });
  });

  it('플레이어 선택(설치된 것만) · 환경 변수 강제', () => {
    expect(pickModel(pc, { chosen: 'llama3.1:8b' })).toMatchObject({ model: 'llama3.1:8b', source: 'chosen' });
    expect(pickModel(pc, { chosen: 'gone:1b' }).source).toBe('auto');
    expect(pickModel(pc, { forced: 'x:1b' })).toEqual({ model: 'x:1b', source: 'forced', present: false });
    expect(pickModel(pc, { forced: 'gemma3:4b' }).present).toBe(true);
  });

  it('고를 수 있는 목록: 임베딩 모델 제외, :latest 생략', () => {
    expect(chatModels(pc)).toEqual(['gemma3:4b', 'qwen3:4b-instruct', 'gemma4-e4b-same', 'llama3.1:8b']);
  });
});

describe('진행률 파싱', () => {
  it('조각난 줄을 이어 붙이고 깨진 줄은 건너뛴다', () => {
    const p = createNdjsonParser();
    expect(p.push('{"status":"pull')).toEqual([]);
    expect(p.push('ing manifest"}\n{bad}\n{"status":"a"}')).toEqual([{ status: 'pulling manifest' }]);
    expect(p.end()).toEqual([{ status: 'a' }]);
  });

  it('여러 레이어를 합쳐 전체 진행률을 만든다', () => {
    const t = createPullTracker();
    expect(t.add({ status: 'pulling manifest' }).stage).toBe('manifest');
    t.add({ status: 'pulling a', digest: 'a', total: 100 });
    let p = t.add({ status: 'pulling b', digest: 'b', total: 300, completed: 150 });
    expect(p).toMatchObject({ done: 150, total: 400, stage: 'download' });
    p = t.add({ status: 'pulling a', digest: 'a', total: 100, completed: 100 });
    expect(fraction(p)).toBeCloseTo(250 / 400);
    // 진행이 뒤로 가는 줄은 무시
    p = t.add({ status: 'pulling a', digest: 'a', total: 100, completed: 10 });
    expect(p.done).toBe(250);
    expect(t.add({ status: 'verifying sha256 digest' }).stage).toBe('verify');
    p = t.add({ status: 'success' });
    expect(p).toMatchObject({ stage: 'success', done: 400, total: 400 });
  });

  it('오류 줄', () => {
    const t = createPullTracker();
    expect(t.add({ error: 'pull model manifest: file does not exist' })).toMatchObject({ stage: 'error', error: 'pull model manifest: file does not exist' });
    expect(fraction(null)).toBeNull();
  });
});

describe('설치 흐름(모의 서버)', () => {
  const make = (o: MockOptions = {}) => {
    const env = createMockEnv(o);
    const m = createLocalAiManager(env.deps, { installer: env.installer, startTimeoutMs: 200 });
    const phases: string[] = [];
    m.onState((s) => {
      if (phases[phases.length - 1] !== s.phase) phases.push(s.phase);
    });
    return { env, m, phases };
  };

  it('처음부터: 받기 → 확인 → 설치 → 시작 → 모델 받기 → 테스트 → 준비됨', async () => {
    const { env, m, phases } = make();
    expect((await m.check()).phase).toBe('not-installed');
    const s = await m.install({ consent: true });
    expect(s.phase).toBe('ready');
    expect(phases).toEqual(['checking', 'not-installed', 'downloading', 'verifying', 'installing', 'starting', 'pulling', 'testing', 'ready']);
    expect(env.sim.installerRuns).toBe(1);
    // 리디렉트를 따라가 받았고, 다 받은 설치 파일은 지웠다
    expect(env.sim.requests.some((r) => r.url.startsWith('https://release-assets.githubusercontent.com/'))).toBe(true);
    expect(env.files.size).toBe(0);
    // 모든 요청은 허용 주소로만
    for (const r of env.sim.requests) expect(isAllowedDownloadUrl(r.url) || isAllowedOllamaUrl(r.url)).toBe(true);
  });

  it('동의 없이는 아무것도 받지 않는다', async () => {
    const { env, m } = make();
    const s = await m.install({});
    expect(s).toMatchObject({ phase: 'error', error: { code: 'consent' } });
    expect(env.sim.requests.filter((r) => r.url.startsWith('https://'))).toEqual([]);
  });

  it('해시가 다르면 실행하지 않고 지운다', async () => {
    const { env, m } = make({ tamper: true });
    const s = await m.install({ consent: true });
    expect(s).toMatchObject({ phase: 'error', error: { code: 'hash' } });
    expect(env.sim.installerRuns).toBe(0);
    expect(env.files.size).toBe(0);
  });

  it('서명자가 Ollama Inc.가 아니면 실행하지 않는다', async () => {
    const { env, m } = make({ signer: 'Ollama Inc. Fake' });
    expect((await m.install({ consent: true })).error?.code).toBe('signature');
    expect(env.sim.installerRuns).toBe(0);
  });

  it('설치 프로그램이 실패하면 오류와 수동 설치 링크', async () => {
    const { m } = make({ installerExit: 2 });
    const s = await m.install({ consent: true });
    expect(s).toMatchObject({ phase: 'error', error: { code: 'installer' }, manualUrl: 'https://ollama.com/download/windows' });
  });

  it('설치돼 있지만 꺼져 있으면 직접 시작한다', async () => {
    const { env, m, phases } = make({ start: 'installed' });
    expect((await m.check()).phase).toBe('not-running');
    expect((await m.install({ consent: true })).phase).toBe('ready');
    expect(env.sim.starts).toBe(1);
    expect(phases).not.toContain('downloading');
  });

  it('이미 준비됨이면 테스트만', async () => {
    const { env, m, phases } = make({ start: 'ready' });
    expect((await m.check()).phase).toBe('ready');
    expect((await m.install({ consent: true })).phase).toBe('ready');
    expect(phases).toEqual(['checking', 'ready', 'testing', 'ready']);
    expect(env.sim.requests.some((r) => r.url.endsWith('/api/pull'))).toBe(false);
  });

  it('모델 받기 오류', async () => {
    const { m } = make({ start: 'running', pull: 'fail' });
    expect((await m.install({ consent: true })).error?.code).toBe('pull');
  });

  it('모델 받기 중 취소', async () => {
    const { m } = make({ start: 'running', delayMs: 5 });
    const run = m.install({ consent: true });
    await new Promise<void>((r) => {
      const off = m.onState((s) => {
        if (s.phase === 'pulling' && s.progress) {
          off();
          r();
        }
      });
    });
    expect(m.cancel()).toBe(true);
    expect((await run).phase).toBe('cancelled');
  });

  it('Ollama가 돌고 호환 모델이 있으면 아무것도 받지 않고 바로 준비됨', async () => {
    const { env, m } = make({ start: 'running', models: ['gemma3:4b', 'gemma4-e4b-same:latest'] });
    const s = await m.check();
    expect(s).toMatchObject({ phase: 'ready', model: 'gemma4-e4b-same', modelSource: 'auto', installedModels: ['gemma3:4b', 'gemma4-e4b-same'] });
    expect((await m.install({ consent: true })).phase).toBe('ready');
    expect(env.sim.requests.some((r) => r.url.endsWith('/api/pull') || r.url.startsWith('https://'))).toBe(false);
    const chat = env.sim.requests.filter((r) => r.url.endsWith('/api/chat')).map((r) => JSON.parse(String(r.body)).model);
    expect(chat).toEqual(['gemma4-e4b-same']);
  });

  it('설정에서 설치된 모델로 바꾸고(저장) 없는 모델은 거절', async () => {
    const saved: string[] = [];
    const env = createMockEnv({ start: 'running', models: ['gemma3:4b', 'gemma4-e4b-same:latest'] });
    const m = createLocalAiManager({ ...env.deps, saveChoice: async (n: string) => void saved.push(n), loadChoice: async () => null }, { installer: env.installer });
    await m.check();
    expect((await m.setModel('gemma3:4b'))).toMatchObject({ phase: 'ready', model: 'gemma3:4b', modelSource: 'chosen' });
    expect(saved).toEqual(['gemma3:4b']);
    expect((await m.setModel('llama3:70b')).model).toBe('gemma3:4b');
    // 다음 실행: 저장한 선택을 읽는다
    const m2 = createLocalAiManager({ ...env.deps, loadChoice: async () => 'gemma3:4b' }, { installer: env.installer });
    expect((await m2.check()).model).toBe('gemma3:4b');
  });

  it('게임 대화는 검사한 요청만 넘기고 모델은 메인 값', async () => {
    const { env, m } = make({ start: 'ready' });
    const r = await m.chat({ model: 'other', messages: [{ role: 'user', content: '안녕' }] });
    expect(r.ok).toBe(true);
    const sent = JSON.parse(String(env.sim.requests.at(-1)!.body));
    expect(sent.model).toBe(DEFAULT_MODEL.name);
    expect((await m.chat({ messages: 'x' })).ok).toBe(false);
  });
});
