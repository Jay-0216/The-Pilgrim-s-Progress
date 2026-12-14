// 로컬 AI 설치·연결 관리자. 실제 IO(fetch·파일·프로세스·사양 읽기)는 deps로 주입받는다
// → 테스트와 드라이런은 모의 deps(mock.mjs)로 같은 흐름을 그대로 돌린다.
//
// 렌더러가 할 수 있는 일은 ipc.mjs가 노출하는 몇 가지뿐이고, 여기서도 주소·입력을 다시 검사한다.
import { createHash } from 'node:crypto';
import {
  DEFAULT_MODEL,
  MANUAL_INSTALL_URL,
  OLLAMA_INSTALLER,
  OLLAMA_ORIGIN,
  isAllowedDownloadUrl,
  isAllowedOllamaUrl,
  isValidModelName,
  chatModels,
  pickModel,
  sanitizeChatRequest,
  shortModelName,
} from './policy.mjs';
import { judgeSpecs } from './spec.mjs';
import { createNdjsonParser, createPullTracker } from './progress.mjs';
import { initialState, isBusy, nextState } from './state.mjs';

/** 실패 코드 → 플레이어에게 보여 줄 문장 */
export const FAIL_TEXT = Object.freeze({
  consent: '설치 동의가 필요해.',
  spec: '이 PC에서는 설치할 수 없어(사양 점검 참고).',
  network: '내려받지 못했어. 인터넷 연결을 확인하고 다시 시도해 줘.',
  size: '받은 설치 파일 크기가 공식 파일과 달라. 안전을 위해 지웠어.',
  hash: '받은 설치 파일이 공식 파일과 달라(해시 불일치). 안전을 위해 지웠어.',
  signature: '설치 파일의 서명을 확인하지 못했어(Ollama Inc. 서명이 아님). 실행하지 않고 지웠어.',
  installer: '설치가 끝나지 않았어. 설치 창을 닫았거나 오류가 났을 수 있어.',
  start: 'Ollama를 시작하지 못했어. 작업 표시줄의 Ollama 아이콘을 확인하거나 PC를 다시 켠 뒤 시도해 줘.',
  pull: '모델을 받지 못했어. 인터넷 연결과 남은 디스크를 확인하고 다시 시도해 줘(받던 부분은 이어 받아).',
  test: '연결 테스트에 실패했어. 잠시 뒤 다시 시도해 줘.',
  internal: '알 수 없는 오류가 났어.',
});

class Fail extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
  }
}

const MAX_REDIRECTS = 5;
const PROGRESS_EVERY_MS = 200;

/**
 * @param {object} deps
 * @param {typeof fetch} deps.fetch
 * @param {() => Promise<object>} deps.getSpecs  {ramBytes, freeDiskBytes, gpus, winBuild}
 * @param {() => Promise<{appExe?: string, serverExe?: string}|null>} deps.findOllama
 * @param {(file: string) => Promise<{status: string, subject: string}>} deps.readSignature
 * @param {(file: string) => Promise<number>} deps.runInstaller  종료 코드
 * @param {(exe: {appExe?: string, serverExe?: string}) => void} deps.startOllama
 * @param {{ write(path: string): {write(c: Uint8Array): Promise<void>, close(): Promise<void>}, rename(a: string, b: string): Promise<void>, remove(p: string): Promise<void>, exists(p: string): Promise<boolean> }} deps.files
 * @param {string} deps.downloadDir
 * @param {(ms: number) => Promise<void>} [deps.sleep]
 * @param {(msg: string) => void} [deps.log]
 * @param {object} [opts]
 * @param {string} [opts.model]  강제 모델(환경 변수 BLACKOUT_OLLAMA_MODEL). 없으면 플레이어 선택 → 기본 → 설치된 호환 모델 자동
 * deps.loadChoice?(): Promise<string|null>, deps.saveChoice?(name): Promise<void>  플레이어가 고른 모델 저장(선택)
 * @param {typeof OLLAMA_INSTALLER} [opts.installer]  드라이런·테스트에서만 바꾼다
 * @param {number} [opts.startTimeoutMs]
 */
export function createLocalAiManager(deps, opts = {}) {
  const forced = opts.model;
  /** 지금 쓰는 모델(설치 목록을 볼 때마다 다시 고른다) */
  let model = forced ?? DEFAULT_MODEL.name;
  let modelSource = forced ? 'forced' : 'missing';
  let installedModels = [];
  let chosen = null;
  let choiceLoaded = false;
  const loadChoice = async () => {
    if (choiceLoaded) return;
    choiceLoaded = true;
    const c = await deps.loadChoice?.().catch(() => null);
    if (isValidModelName(c)) chosen = c;
  };
  const installer = opts.installer ?? OLLAMA_INSTALLER;
  const startTimeoutMs = opts.startTimeoutMs ?? 90_000;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const log = deps.log ?? (() => {});
  const listeners = new Set();
  let state = initialState();
  let info = { ollamaInstalled: false, running: false, modelPresent: false, version: null };
  let abort = null;
  let lastProgressAt = 0;

  const dispatch = (ev) => {
    const next = nextState(state, ev);
    if (next === state) return;
    state = next;
    const view = getState();
    listeners.forEach((l) => l(view));
  };
  const getState = () => ({ ...state, model, modelLabel: model === DEFAULT_MODEL.name ? DEFAULT_MODEL.label : model, modelSource, installedModels, ...info, manualUrl: MANUAL_INSTALL_URL });

  const progress = (done, total, force = false) => {
    const now = Date.now();
    if (!force && now - lastProgressAt < PROGRESS_EVERY_MS) return;
    lastProgressAt = now;
    dispatch({ type: 'progress', done, total });
  };

  // ---- Ollama 로컬 API(127.0.0.1:11434만) ----

  const ollama = async (path, init = {}, timeoutMs = 5_000) => {
    const url = `${OLLAMA_ORIGIN}${path}`;
    if (!isAllowedOllamaUrl(url)) throw new Fail('internal', `blocked ${path}`);
    const signals = [AbortSignal.timeout(timeoutMs)];
    if (init.signal) signals.push(init.signal);
    return deps.fetch(url, { ...init, signal: AbortSignal.any(signals), redirect: 'error' });
  };

  /** 설치 목록으로 쓸 모델을 다시 고르고, 그 모델이 있는지 돌려준다 */
  const hasModel = (tags) => {
    const names = (tags?.models ?? []).map((m) => m?.name ?? m?.model).filter((n) => typeof n === 'string');
    installedModels = chatModels(names);
    const pick = pickModel(names, { forced, chosen: chosen ?? undefined });
    model = pick.model;
    modelSource = pick.source;
    return pick.present;
  };

  /** 지금 상태 읽기(설치·실행·모델) */
  const probe = async () => {
    await loadChoice();
    try {
      const res = await ollama('/api/version', {}, 2_000);
      if (res.ok) {
        const v = await res.json().catch(() => ({}));
        const tags = await (await ollama('/api/tags')).json().catch(() => ({}));
        return { ollamaInstalled: true, running: true, modelPresent: hasModel(tags), version: typeof v.version === 'string' ? v.version : null };
      }
    } catch {
      /* 꺼져 있음 */
    }
    const found = await deps.findOllama().catch(() => null);
    return { ollamaInstalled: !!found, running: false, modelPresent: false, version: null };
  };

  let pendingCheck = null;
  const check = () => {
    if (isBusy(state.phase)) return Promise.resolve(getState());
    if (pendingCheck) return pendingCheck;
    dispatch({ type: 'check-start' });
    pendingCheck = (async () => {
      info = await probe();
      dispatch({ type: 'checked', result: !info.ollamaInstalled ? 'not-installed' : !info.running ? 'not-running' : !info.modelPresent ? 'no-model' : 'ready' });
      pendingCheck = null;
      return getState();
    })();
    return pendingCheck;
  };

  const specs = async () => {
    const raw = await deps.getSpecs();
    const have = { ollamaInstalled: info.ollamaInstalled, modelPresent: info.modelPresent };
    return {
      specs: raw,
      judgement: judgeSpecs(raw, have),
      downloads: {
        // 표시는 늘 실제 공식 설치 파일 크기(드라이런의 모의 파일 크기가 아니라)
        installerBytes: have.ollamaInstalled ? 0 : OLLAMA_INSTALLER.size,
        modelBytes: have.modelPresent ? 0 : DEFAULT_MODEL.bytes,
      },
      installer: { version: installer.version, url: installer.url },
      model: { ...DEFAULT_MODEL, name: model },
    };
  };

  // ---- 설치 단계 ----

  /** 고정 주소에서 받기: 리디렉트마다 허용 호스트 검사, 크기·해시 확인 */
  const download = async (signal) => {
    const file = `${deps.downloadDir}/OllamaSetup-${installer.version}.exe`;
    const part = `${file}.part`;
    await deps.files.remove(part).catch(() => {});
    let url = installer.url;
    let res;
    for (let hop = 0; ; hop++) {
      if (hop > MAX_REDIRECTS || !isAllowedDownloadUrl(url)) throw new Fail('network', `blocked url ${hop}`);
      res = await deps.fetch(url, { redirect: 'manual', signal }).catch((e) => {
        throw signal.aborted ? e : new Fail('network', e?.message);
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new Fail('network', 'redirect without location');
        url = new URL(loc, url).href;
        continue;
      }
      break;
    }
    if (!res.ok || !res.body) throw new Fail('network', `http ${res.status}`);
    const hash = createHash('sha256');
    const out = deps.files.write(part);
    let done = 0;
    try {
      for await (const chunk of res.body) {
        done += chunk.byteLength;
        if (done > installer.size) throw new Fail('size', `${done}`);
        hash.update(chunk);
        await out.write(chunk);
        progress(done, installer.size);
      }
    } catch (e) {
      await out.close().catch(() => {});
      await deps.files.remove(part).catch(() => {});
      throw signal.aborted ? new Fail('cancelled') : e instanceof Fail ? e : new Fail('network', e?.message);
    }
    await out.close();
    progress(done, installer.size, true);
    dispatch({ type: 'step', phase: 'verifying' });
    if (done !== installer.size) {
      await deps.files.remove(part).catch(() => {});
      throw new Fail('size', `${done}`);
    }
    if (hash.digest('hex') !== installer.sha256) {
      await deps.files.remove(part).catch(() => {});
      throw new Fail('hash');
    }
    await deps.files.rename(part, file);
    return file;
  };

  const signedByOllama = async (file) => {
    const sig = await deps.readSignature(file).catch(() => null);
    return !!sig && sig.status === 'Valid' && new RegExp(`(^|,\\s*)CN=${installer.signerCN.replace(/\./g, '\\.')}(,|$)`).test(sig.subject);
  };

  const waitForServer = async (signal) => {
    const until = Date.now() + startTimeoutMs;
    while (Date.now() < until) {
      if (signal.aborted) throw new Fail('cancelled');
      try {
        if ((await ollama('/api/version', { signal }, 2_000)).ok) return true;
      } catch {
        /* 아직 */
      }
      await sleep(1_000);
    }
    return false;
  };

  const pull = async (signal) => {
    const res = await ollama('/api/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, stream: true }), signal }, 24 * 3600_000).catch((e) => {
      throw signal.aborted ? new Fail('cancelled') : new Fail('pull', e?.message);
    });
    if (!res.ok || !res.body) throw new Fail('pull', `http ${res.status}`);
    const parser = createNdjsonParser();
    const tracker = createPullTracker();
    let last = { stage: 'manifest' };
    const take = (events) => {
      for (const ev of events) {
        last = tracker.add(ev);
        if (last.stage === 'error') throw new Fail('pull', last.error);
        if (last.total > 0) progress(last.done, last.total, last.stage === 'success');
      }
    };
    try {
      for await (const chunk of res.body) take(parser.push(chunk));
      take(parser.end());
    } catch (e) {
      throw signal.aborted ? new Fail('cancelled') : e instanceof Fail ? e : new Fail('pull', e?.message);
    }
    if (last.stage !== 'success') throw new Fail('pull', 'no success');
  };

  const chatRaw = async (body, signal, timeoutMs) => {
    const res = await ollama('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }, timeoutMs);
    if (!res.ok) throw new Fail('test', `http ${res.status}`);
    const data = await res.json();
    if (typeof data?.message?.content !== 'string') throw new Fail('test', 'no content');
    return data.message.content;
  };

  /** 동의 → (받기 → 확인 → 설치) → (시작) → (모델 받기) → 연결 테스트. 이미 된 단계는 건너뛴다 */
  const install = async ({ consent } = {}) => {
    if (pendingCheck) await pendingCheck;
    // 아직 한 번도 확인하지 않았으면(처음 상태 checking) 먼저 확인해야 단계 전이가 시작된다
    if (state.phase === 'checking') await check();
    if (isBusy(state.phase)) return getState();
    if (consent !== true) {
      dispatch({ type: 'check-start' });
      dispatch({ type: 'fail', code: 'consent', message: FAIL_TEXT.consent });
      return getState();
    }
    abort = new AbortController();
    const { signal } = abort;
    try {
      info = await probe();
      const { judgement } = await specs();
      if (judgement.level === 'block') {
        dispatch({ type: 'check-start' });
        throw new Fail('spec');
      }
      if (!info.ollamaInstalled) {
        dispatch({ type: 'step', phase: 'downloading' });
        progress(0, installer.size, true);
        const file = await download(signal);
        if (!(await signedByOllama(file))) {
          await deps.files.remove(file).catch(() => {});
          throw new Fail('signature');
        }
        dispatch({ type: 'step', phase: 'installing' });
        log('[localai] running installer');
        const code = await deps.runInstaller(file).catch((e) => {
          throw new Fail('installer', e?.message);
        });
        await deps.files.remove(file).catch(() => {});
        if (code !== 0) throw new Fail('installer', `exit ${code}`);
        info = { ...info, ollamaInstalled: true };
      }
      if (signal.aborted) throw new Fail('cancelled');
      if (!info.running) {
        dispatch({ type: 'step', phase: 'starting' });
        // 설치 직후엔 설치 프로그램이 Ollama를 띄운다. 먼저 잠깐 기다리고, 안 뜨면 직접 시작
        let up = await waitForServer(signal).catch((e) => {
          if (e instanceof Fail) throw e;
          return false;
        });
        if (!up) {
          const exe = await deps.findOllama().catch(() => null);
          const target = exe?.appExe ?? exe?.serverExe;
          if (!target || !(await signedByOllama(target))) throw new Fail('start', 'not found or unsigned');
          deps.startOllama(exe);
          up = await waitForServer(signal);
        }
        if (!up) throw new Fail('start', 'timeout');
        info = { ...info, running: true };
      }
      if (!info.modelPresent) {
        const tags = await (await ollama('/api/tags')).json().catch(() => ({}));
        if (!hasModel(tags)) {
          dispatch({ type: 'step', phase: 'pulling' });
          await pull(signal);
        }
        info = { ...info, modelPresent: true };
      }
      dispatch({ type: 'step', phase: 'testing' });
      // 첫 로딩은 수십 초 걸릴 수 있다
      await chatRaw({ model, messages: [{ role: 'user', content: '안녕' }], stream: false, think: false, keep_alive: '30m', options: { num_predict: 8 } }, signal, 180_000).catch((e) => {
        throw signal.aborted ? new Fail('cancelled') : e instanceof Fail ? e : new Fail('test', e?.message);
      });
      info = await probe(); // 버전 등 최신 정보
      dispatch({ type: 'ready' });
    } catch (e) {
      const code = e instanceof Fail ? e.code : signal.aborted ? 'cancelled' : 'internal';
      log(`[localai] ${e instanceof Error ? e.message : String(e)}`);
      if (code === 'cancelled' || signal.aborted) dispatch({ type: 'cancel' });
      else dispatch({ type: 'fail', code, message: FAIL_TEXT[code] ?? FAIL_TEXT.internal });
    } finally {
      abort = null;
    }
    return getState();
  };

  return {
    getState,
    onState(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    check,
    specs,
    install,
    /** 설치 실행 중(installing)에는 취소하지 않는다(설치 프로그램을 중간에 끊으면 망가질 수 있음) */
    cancel() {
      if (!abort || state.phase === 'installing') return false;
      abort.abort();
      return true;
    },
    /** 게임 대화: 검사한 요청만 /api/chat으로. 모델은 여기서 정한다 */
    async chat(req) {
      const clean = sanitizeChatRequest(req, model);
      if (!clean.ok) return { ok: false, error: `bad-request:${clean.reason}` };
      try {
        return { ok: true, content: await chatRaw(clean.body, undefined, 60_000) };
      } catch (e) {
        return { ok: false, error: e?.name === 'TimeoutError' ? 'timeout' : 'network' };
      }
    },
    /** 설치된 모델 중 하나를 고른다(내려받지 않음). 고른 값은 저장해 다음 실행에도 쓴다 */
    async setModel(name) {
      if (forced || isBusy(state.phase) || !isValidModelName(name) || !installedModels.includes(shortModelName(name))) return getState();
      chosen = shortModelName(name);
      await deps.saveChoice?.(chosen).catch(() => {});
      return check();
    },
    /** 대화 전 연결 확인 + 모델을 메모리에 미리 올리기 */
    async ready() {
      const p = await probe();
      const ok = p.running && p.modelPresent;
      if (ok) void ollama('/api/chat', { method: 'POST', body: JSON.stringify({ model, messages: [], keep_alive: '30m' }) }, 120_000).catch(() => {});
      if (!isBusy(state.phase) && (ok !== (state.phase === 'ready'))) void check();
      return ok;
    },
  };
}
