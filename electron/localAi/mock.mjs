// 모의 환경: 가짜 GitHub 다운로드 + 가짜 Ollama 서버 + 가짜 설치 프로그램.
// 실제 네트워크·프로세스·파일을 건드리지 않는다. 단위 테스트와 데스크탑 드라이런(BLACKOUT_LOCALAI_DRYRUN=1)이 쓴다.
import { createHash } from 'node:crypto';
import { DEFAULT_MODEL, OLLAMA_INSTALLER, OLLAMA_ORIGIN } from './policy.mjs';

const enc = new TextEncoder();

/**
 * @param {object} [o]
 * @param {'none'|'installed'|'running'|'ready'} [o.start]  시작 상태
 * @param {number} [o.installerBytes]  가짜 설치 파일 크기
 * @param {number} [o.delayMs]  조각 사이 지연(드라이런에서 진행률이 보이게)
 * @param {boolean} [o.tamper]  받은 파일을 바꿔치기(해시 불일치 시험)
 * @param {string} [o.signer]  서명자 CN(기본 Ollama Inc.)
 * @param {'ok'|'fail'} [o.pull]
 * @param {number} [o.installerExit]
 * @param {string[]} [o.models]  처음 설치된 모델 이름(Ollama 목록 그대로, 예: 'gemma3:4b', 'x:latest')
 * @param {boolean} [o.serverAfterInstall]  설치 프로그램이 서버를 바로 띄우는가(기본 true)
 */
export function createMockEnv(o = {}) {
  const installerBytes = o.installerBytes ?? 256 * 1024;
  const delayMs = o.delayMs ?? 0;
  const body = new Uint8Array(installerBytes).map((_, i) => (i * 31) & 255);
  const installer = { ...OLLAMA_INSTALLER, size: installerBytes, sha256: createHash('sha256').update(body).digest('hex') };
  const start = o.start ?? 'none';
  const sim = {
    installed: start !== 'none',
    running: start === 'running' || start === 'ready',
    models: o.models ? [...o.models] : start === 'ready' ? [DEFAULT_MODEL.name] : [],
    requests: [],
    installerRuns: 0,
    starts: 0,
  };
  const files = new Map();
  const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

  const stream = (chunks, signal) =>
    new ReadableStream({
      async pull(ctrl) {
        if (signal?.aborted) return ctrl.error(signal.reason ?? new DOMException('aborted', 'AbortError'));
        const next = chunks.shift();
        if (next === undefined) return ctrl.close();
        await sleep(delayMs);
        ctrl.enqueue(next);
      },
    });

  const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });

  /** @type {typeof fetch} */
  const fetchMock = async (input, init = {}) => {
    const url = String(input);
    sim.requests.push({ url, method: init.method ?? 'GET', body: init.body });
    if (init.signal?.aborted) throw init.signal.reason ?? new DOMException('aborted', 'AbortError');
    const u = new URL(url);
    if (url === installer.url) {
      return new Response(null, { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/github-production-release-asset/ollama/OllamaSetup.exe?sig=x' } });
    }
    if (u.hostname === 'release-assets.githubusercontent.com') {
      const data = o.tamper ? body.map((b, i) => (i === 0 ? b ^ 1 : b)) : body;
      const chunks = [];
      const step = Math.max(1, Math.ceil(data.length / 40));
      for (let i = 0; i < data.length; i += step) chunks.push(data.slice(i, i + step));
      return new Response(stream(chunks, init.signal), { status: 200 });
    }
    if (u.origin === OLLAMA_ORIGIN) {
      if (!sim.running) throw new TypeError('fetch failed (ECONNREFUSED)');
      if (u.pathname === '/api/version') return json({ version: '0.40.21' });
      if (u.pathname === '/api/tags') return json({ models: sim.models.map((name) => ({ name, model: name })) });
      if (u.pathname === '/api/pull') {
        if (o.pull === 'fail') return new Response(stream([enc.encode('{"status":"pulling manifest"}\n{"error":"pull model manifest: file does not exist"}\n')], init.signal), { status: 200 });
        const total = DEFAULT_MODEL.bytes;
        const lines = ['{"status":"pulling manifest"}'];
        for (let k = 0; k <= 20; k++) lines.push(JSON.stringify({ status: 'pulling abc', digest: 'sha256:abc', total, completed: Math.round((total * k) / 20) }));
        lines.push('{"status":"verifying sha256 digest"}', '{"status":"writing manifest"}', '{"status":"success"}');
        // 줄을 일부러 중간에서 자른 조각으로 보낸다(파서 검사)
        const text = lines.join('\n') + '\n';
        const chunks = [];
        for (let i = 0; i < text.length; i += 37) chunks.push(enc.encode(text.slice(i, i + 37)));
        const s = stream(chunks, init.signal);
        const reader = s.getReader();
        const done = new ReadableStream({
          async pull(ctrl) {
            const r = await reader.read().catch((e) => {
              ctrl.error(e);
              return null;
            });
            if (!r) return;
            if (r.done) {
              sim.models.push(DEFAULT_MODEL.name);
              return ctrl.close();
            }
            ctrl.enqueue(r.value);
          },
        });
        return new Response(done, { status: 200 });
      }
      if (u.pathname === '/api/chat') {
        const req = JSON.parse(String(init.body ?? '{}'));
        if (!sim.models.some((m) => m === req.model || m === `${req.model}:latest`)) return json({ error: 'model not found' }, 404);
        return json({ message: { role: 'assistant', content: JSON.stringify({ say: '(드라이런) 안녕!', emotion: 'happy', action: 'say_only' }) } });
      }
      return json({ error: 'not found' }, 404);
    }
    throw new TypeError(`mock: unexpected url ${url}`);
  };

  const deps = {
    fetch: fetchMock,
    getSpecs: async () => ({ ramBytes: 32 * 1024 ** 3, freeDiskBytes: 200 * 1024 ** 3, gpus: [{ name: 'Mock GPU', vramBytes: 8 * 1024 ** 3 }], winBuild: 26100 }),
    findOllama: async () => (sim.installed ? { appExe: 'C:/mock/ollama app.exe', serverExe: 'C:/mock/ollama.exe' } : null),
    readSignature: async () => ({ status: 'Valid', subject: `CN=${o.signer ?? 'Ollama Inc.'}, O=Ollama Inc., C=CA` }),
    runInstaller: async () => {
      sim.installerRuns++;
      await sleep(delayMs * 20);
      if ((o.installerExit ?? 0) !== 0) return o.installerExit;
      sim.installed = true;
      if (o.serverAfterInstall !== false) sim.running = true;
      return 0;
    },
    startOllama: () => {
      sim.starts++;
      sim.running = true;
    },
    files: {
      write(path) {
        const parts = [];
        files.set(path, parts);
        return { write: async (c) => void parts.push(c), close: async () => {} };
      },
      rename: async (a, b) => {
        files.set(b, files.get(a));
        files.delete(a);
      },
      remove: async (p) => void files.delete(p),
      exists: async (p) => files.has(p),
    },
    downloadDir: 'C:/mock/tmp',
    sleep: (ms) => sleep(Math.min(ms, delayMs || 1)),
  };
  return { deps, installer, sim, files };
}
