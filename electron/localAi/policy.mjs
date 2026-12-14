// 로컬 AI(Ollama) 자동 설치·연결의 고정 정책. 순수 모듈(Electron·Node IO 없음) → vitest로 검사한다.
// 근거·조사 날짜: docs/LOCAL_AI.md "데스크탑 자동 설치".
//
// 보안 원칙
// - 내려받는 주소는 아래 고정 주소 하나뿐이다. 리디렉트는 GitHub 다운로드 호스트(HTTPS)만 따라간다.
// - 받은 파일은 크기·SHA-256(고정값)·Authenticode 서명(Ollama Inc.)이 모두 맞아야 실행한다.
// - 로컬 AI 요청은 http://127.0.0.1:11434 의 정해진 경로만. 렌더러가 보낸 대화 요청은 허용 필드만 다시 만들어 보낸다.

/** 설치 파일 버전 고정(올릴 때: GitHub 릴리스 API의 asset digest·size를 같이 바꾼다) */
export const OLLAMA_INSTALLER = Object.freeze({
  version: '0.40.21',
  url: 'https://github.com/ollama/ollama/releases/download/v0.40.21/OllamaSetup.exe',
  sha256: '613c3d713a2b2e40a24782a96a36748260e147c847d7be2d38a1666752db5cd2',
  size: 2027628024,
  /** Authenticode 서명자(이 PC에 설치된 Ollama 실행 파일로 확인한 값) */
  signerCN: 'Ollama Inc.',
  /** 설치 후 차지하는 크기(공식 문서: 실행 파일 설치에 최소 4GB) */
  installedBytes: 4 * 1024 ** 3,
});

/** 기본 모델. 크기는 registry.ollama.ai 매니페스트 레이어 합계(2026-12-06) */
export const DEFAULT_MODEL = Object.freeze({
  name: 'gemma4:e4b',
  label: 'Gemma 4 E4B',
  bytes: 6583656264,
  license: 'Apache 2.0',
  licenseUrl: 'https://ai.google.dev/gemma/docs/gemma_4_license',
  cardUrl: 'https://huggingface.co/google/gemma-4-E4B',
});

export const OLLAMA_LICENSE_URL = 'https://github.com/ollama/ollama/blob/main/LICENSE';
/** 실패 시 보여 줄 수동 설치 안내(공식) */
export const MANUAL_INSTALL_URL = 'https://ollama.com/download/windows';

export const OLLAMA_ORIGIN = 'http://127.0.0.1:11434';

/** 다운로드 첫 주소와 리디렉트가 갈 수 있는 호스트(전부 HTTPS) */
const DOWNLOAD_HOSTS = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);

/** 내려받기 요청(첫 주소·리디렉트 모두)에 쓸 수 있는 주소인가 */
export function isAllowedDownloadUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return false;
  if (!DOWNLOAD_HOSTS.has(u.hostname)) return false;
  // github.com은 고정 설치 파일 경로만(다른 저장소·파일 금지)
  if (u.hostname === 'github.com') return u.href === OLLAMA_INSTALLER.url;
  return true;
}

const OLLAMA_PATHS = new Set(['/api/version', '/api/tags', '/api/pull', '/api/chat']);

/** 로컬 AI 요청 주소 검사: 127.0.0.1:11434의 정해진 API만 */
export function isAllowedOllamaUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return u.origin === OLLAMA_ORIGIN && !u.username && !u.password && !u.search && !u.hash && OLLAMA_PATHS.has(u.pathname);
}

/** 모델 이름 형식(환경 변수 덮어쓰기 검사용) */
export function isValidModelName(name) {
  return typeof name === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}(:[a-z0-9._-]{1,63})?$/i.test(name);
}

const MAX_MESSAGES = 40;
const MAX_CONTENT = 16000;
const MAX_FORMAT_JSON = 8000;
const ROLES = new Set(['system', 'user', 'assistant']);

/**
 * 렌더러가 보낸 대화 요청을 검사하고 허용 필드만으로 다시 만든다. 모델은 메인이 정한다(렌더러 값 무시).
 * @returns {{ ok: true, body: object } | { ok: false, reason: string }}
 */
export function sanitizeChatRequest(req, model) {
  if (!req || typeof req !== 'object') return { ok: false, reason: 'not-object' };
  const { messages, format, options } = req;
  if (!Array.isArray(messages) || messages.length > MAX_MESSAGES) return { ok: false, reason: 'messages' };
  const clean = [];
  for (const m of messages) {
    if (!m || typeof m !== 'object' || !ROLES.has(m.role) || typeof m.content !== 'string' || m.content.length > MAX_CONTENT) {
      return { ok: false, reason: 'message' };
    }
    clean.push({ role: m.role, content: m.content });
  }
  const body = { model, messages: clean, stream: false, think: false, keep_alive: '30m' };
  if (format !== undefined) {
    if (!format || typeof format !== 'object' || JSON.stringify(format).length > MAX_FORMAT_JSON) return { ok: false, reason: 'format' };
    body.format = JSON.parse(JSON.stringify(format));
  }
  const opt = {};
  if (options && typeof options === 'object') {
    if (typeof options.temperature === 'number' && options.temperature >= 0 && options.temperature <= 2) opt.temperature = options.temperature;
    if (Number.isInteger(options.num_predict) && options.num_predict > 0 && options.num_predict <= 1024) opt.num_predict = options.num_predict;
  }
  body.options = opt;
  return { ok: true, body };
}

export const APP_ORIGIN = 'app://blackout';

/**
 * 게임 창 주소인가(이동 허용·IPC 발신자 검사). devUrl이 있으면 개발 서버 출처, 없으면 app://blackout.
 * app:는 Node URL에서 특수 스킴이 아니라 origin이 "null"이므로 스킴·호스트로 비교한다.
 */
export function isGameUrl(url, devUrl = '') {
  try {
    const u = new URL(url);
    if (devUrl) return u.origin === new URL(devUrl).origin;
    return `${u.protocol}//${u.host}` === APP_ORIGIN && !u.username && !u.password && !u.port;
  } catch {
    return false;
  }
}

/** 기본 모델이 없을 때 자동으로 고를 설치된 모델 순서(앞일수록 우선). 한국어·페르소나 비교 결과 순(docs/LOCAL_AI.md) */
export const FALLBACK_MODELS = Object.freeze([
  { test: (n) => /^gemma4[:\-_.]/i.test(n) || /^gemma4$/i.test(n) },
  { test: (n) => n === 'gemma3:4b' },
  { test: (n) => n === 'qwen3:4b-instruct' },
]);

/** 'x:latest' → 'x' (Ollama는 태그를 생략하면 latest로 저장한다) */
export const shortModelName = (n) => (typeof n === 'string' && n.endsWith(':latest') ? n.slice(0, -':latest'.length) : n);

/** 대화용으로 고를 수 있는 설치 모델(임베딩 전용 모델 제외) */
export function chatModels(installed) {
  return [...new Set((installed ?? []).filter((n) => typeof n === 'string' && isValidModelName(n) && !/embed/i.test(n)).map(shortModelName))];
}

/**
 * 쓸 모델 고르기(순수).
 * forced(환경 변수) → chosen(플레이어가 설정에서 고름, 설치돼 있을 때만) → 기본 gemma4:e4b → 설치된 호환 모델 자동 → 없으면 기본(받아야 함)
 * @returns {{ model: string, source: 'forced'|'chosen'|'default'|'auto'|'missing', present: boolean }}
 */
export function pickModel(installed, { forced, chosen } = {}) {
  const names = chatModels(installed);
  const has = (m) => names.includes(shortModelName(m));
  if (forced) return { model: shortModelName(forced), source: 'forced', present: has(forced) };
  if (chosen && has(chosen)) return { model: shortModelName(chosen), source: 'chosen', present: true };
  if (has(DEFAULT_MODEL.name)) return { model: DEFAULT_MODEL.name, source: 'default', present: true };
  for (const rule of FALLBACK_MODELS) {
    const found = names.find((n) => rule.test(n));
    if (found) return { model: found, source: 'auto', present: true };
  }
  return { model: DEFAULT_MODEL.name, source: 'missing', present: false };
}
