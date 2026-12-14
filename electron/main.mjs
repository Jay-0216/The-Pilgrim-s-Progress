// 「천로역정」 데스크탑(Electron) 메인 프로세스.
// 게임 코드는 웹과 같다. 이 파일은 창·보안·파일 제공만 맡는다.
//
// - 개발: VITE_DEV_SERVER_URL(예: http://localhost:5173)을 연다 → Vite 프록시(/ollama)와 HMR을 그대로 쓴다.
// - 패키지: dist/를 `app://pilgrims/` 사용자 프로토콜로 제공한다. file://보다 출처가 고정돼
//   IndexedDB 저장이 안정적이고, 절대 경로(/assets/...)도 그대로 동작한다.
// - 로컬 AI(Ollama): 렌더러는 preload의 좁은 API(window.blackoutDesktop.localAi)로만 요청하고,
//   메인 프로세스가 검사한 뒤 127.0.0.1:11434에 보낸다(electron/localAi/). 렌더러 CSP는 connect-src 'self' 그대로.
import { app, BrowserWindow, protocol, shell, session, net, screen, ipcMain } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ensureOnScreen } from './windowBounds.mjs';
import { createLocalAiManager } from './localAi/manager.mjs';
import { registerLocalAiIpc } from './localAi/ipc.mjs';
import { realDeps } from './localAi/system.mjs';
import { isGameUrl, isValidModelName } from './localAi/policy.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEV_URL = process.env.VITE_DEV_SERVER_URL || '';
const IS_DEV = !app.isPackaged && DEV_URL !== '';
const DIST_DIR = path.join(__dirname, '..', 'dist');
const APP_HOST = 'pilgrims';
const APP_ORIGIN = `app://${APP_HOST}`;
const WINDOW_TITLE = '천로역정'; // 창 제목
const APP_DIR = 'PilgrimsProgress';
// 앱 데이터 폴더: %APPDATA%\PilgrimsProgress (개발은 PilgrimsProgress-dev). 우리의 마을(OurVillage) 폴더와 따로라 저장이 섞이지 않는다.
// 검증·실험용: 환경 변수 PILGRIMS_PROFILE=test → %APPDATA%\PilgrimsProgress-test (사용자 저장을 건드리지 않는다)
const PROFILE = (process.env.PILGRIMS_PROFILE || '').replace(/[^a-zA-Z0-9_-]/g, '');
const dataDir = PROFILE ? `${APP_DIR}-${PROFILE}` : app.isPackaged ? APP_DIR : `${APP_DIR}-dev`;
app.setName(APP_DIR);
// 작업 표시줄 묶음·고정 아이콘이 설치 바로가기(electron-builder appId)와 같게
if (process.platform === 'win32') app.setAppUserModelId('com.pilgrimsprogress.game');
app.setPath('userData', path.join(app.getPath('appData'), dataDir));

// 엄격한 CSP. 원격 콘텐츠는 어디서도 불러오지 않는다.
// style-src 'unsafe-inline': index.html의 <style>과 DOM UI의 style 속성 때문.
const CSP_PROD = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
].join('; ');
// 개발: Vite HMR 웹소켓만 더 허용(같은 출처 /ollama 프록시는 'self').
const devWs = DEV_URL ? DEV_URL.replace(/^http/, 'ws') : '';
const CSP_DEV = CSP_PROD.replace("connect-src 'self'", `connect-src 'self' ${devWs}`);

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

/** 앱 안에서 열어도 되는 주소인가(그 외 이동·새 창은 막는다). 로컬 AI IPC도 이 주소의 프레임만 받는다 */
const isAppUrl = (url) => isGameUrl(url, IS_DEV ? DEV_URL : '');

/** 외부 링크는 기본 브라우저로. http(s)만 허용 */
function openExternalSafe(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' || u.protocol === 'http:') void shell.openExternal(u.toString());
  } catch {
    /* 잘못된 주소는 무시 */
  }
}

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    const { host, pathname } = new URL(request.url);
    if (host !== APP_HOST) return new Response('not found', { status: 404 });
    const rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
    const file = path.normalize(path.join(DIST_DIR, rel));
    // dist 밖으로 나가는 경로(../) 거절
    if (file !== DIST_DIR && !file.startsWith(DIST_DIR + path.sep)) return new Response('forbidden', { status: 403 });
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response('not found', { status: 404 });
    // Range 요청을 그대로 넘겨 영상(opening.webm) 탐색·부분 로드가 되게 한다(206 응답)
    const range = request.headers.get('range');
    const res = await net.fetch(pathToFileURL(file).toString(), range ? { headers: { range } } : undefined);
    const headers = new Headers(res.headers);
    headers.set('Content-Security-Policy', CSP_PROD);
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(res.body, { status: res.status, headers });
  });
}

function hardenSession() {
  const ses = session.defaultSession;
  // 개발 서버 응답에 CSP 붙이기(패키지는 프로토콜 처리기에서 붙인다)
  if (IS_DEV) {
    ses.webRequest.onHeadersReceived((details, callback) => {
      const headers = { ...details.responseHeaders, 'Content-Security-Policy': [CSP_DEV] };
      callback({ responseHeaders: headers });
    });
  }
  // 권한 요청은 전체 화면만 허용(카메라·마이크·위치·알림 등 거절)
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'fullscreen'));
  ses.setPermissionCheckHandler((_wc, permission) => permission === 'fullscreen');
}

/** 창·작업 표시줄 아이콘(public/assets/logo/village-icon-*.png). 지금은 파일이 없어 기본 아이콘. 패키지 exe 아이콘은 electron/build/icon.ico(우리의 마을 것 그대로) */
function findIcon() {
  const base = app.isPackaged || !IS_DEV ? DIST_DIR : path.join(__dirname, '..', 'public');
  for (const size of [256, 128, 64]) {
    const p = path.join(base, 'assets', 'logo', `village-icon-${size}.png`);
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

/** 창이 어떤 모니터에도 안 보이면(화면 밖·뽑힌 모니터) 주 화면 가운데로 */
function keepOnScreen(win) {
  if (win.isFullScreen() || win.isMaximized()) return;
  const bounds = win.getNormalBounds();
  const areas = screen.getAllDisplays().map((d) => d.workArea);
  const next = ensureOnScreen(bounds, areas, screen.getPrimaryDisplay().workArea);
  if (next !== bounds) win.setBounds(next);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 960,
    minHeight: 540,
    resizable: true,
    fullscreenable: true,
    title: WINDOW_TITLE,
    icon: findIcon(),
    backgroundColor: '#1b1a24',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      devTools: IS_DEV,
    },
  });
  if (!IS_DEV) win.removeMenu();
  // 검증 프로필(PILGRIMS_PROFILE=test)은 소리를 내지 않는다(백그라운드 확인이 사용자에게 들리지 않게)
  if (PROFILE === 'test') win.webContents.setAudioMuted(true);

  // 제목은 항상 WINDOW_TITLE(문서 <title>이 바뀌어도)
  win.on('page-title-updated', (e) => e.preventDefault());
  // 첫 그림이 준비되면 띄운다. 가려지거나 최소화로 시작하면 이 신호가 안 오는 때가 있어, 늦어도 몇 초 안에는 띄운다
  let shown = false;
  const reveal = () => {
    if (shown || win.isDestroyed()) return;
    shown = true;
    keepOnScreen(win);
    win.show();
  };
  win.once('ready-to-show', reveal);
  win.webContents.once('did-finish-load', () => setTimeout(reveal, 1500));
  setTimeout(reveal, 8000);

  // 키: F11 전체 화면 전환. 개발 전용: F5/Ctrl+R 새로고침, F12 개발자 도구
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    } else if (IS_DEV && (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r'))) {
      win.webContents.reload();
      event.preventDefault();
    } else if (IS_DEV && input.key === 'F12') {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  // 앱 밖으로의 이동·새 창 금지 → 외부 링크는 기본 브라우저
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isAppUrl(url)) openExternalSafe(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (isAppUrl(url)) return;
    e.preventDefault();
    openExternalSafe(url);
  });
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());

  void win.loadURL(IS_DEV ? DEV_URL : `${APP_ORIGIN}/index.html`);
  return win;
}

/**
 * 로컬 AI 설치·연결. 환경 변수(개발·검증용):
 * - BLACKOUT_OLLAMA_MODEL=이름  기본 gemma4:e4b 대신 쓸 모델(이미 받아 둔 모델로 시험할 때)
 * - BLACKOUT_LOCALAI_DRYRUN=none|installed|running|ready  패키지가 아닐 때만. 네트워크·설치 없이 모의 흐름
 */
async function setupLocalAi() {
  const envModel = (process.env.BLACKOUT_OLLAMA_MODEL || '').trim();
  const model = isValidModelName(envModel) ? envModel : undefined;
  const dryRunStart = app.isPackaged ? '' : (process.env.BLACKOUT_LOCALAI_DRYRUN || '').trim();
  const dryRun = dryRunStart !== '';
  const log = (m) => console.log(m);
  let manager;
  if (dryRun) {
    const { createMockEnv } = await import('./localAi/mock.mjs');
    const start = ['none', 'installed', 'running', 'ready'].includes(dryRunStart) ? dryRunStart : 'none';
    const env = createMockEnv({ start, delayMs: 60, installerBytes: 4 * 1024 * 1024 });
    manager = createLocalAiManager({ ...env.deps, log }, { installer: env.installer, startTimeoutMs: 5_000 });
    log(`[localai] DRY RUN (start=${start})`);
  } else {
    const deps = await realDeps(path.join(app.getPath('temp'), 'BLACKOUT-localai'), log, path.join(app.getPath('userData'), 'localai.json'));
    manager = createLocalAiManager(deps, model ? { model } : {});
  }
  registerLocalAiIpc({
    ipcMain,
    manager,
    isTrustedUrl: isAppUrl,
    openExternal: openExternalSafe,
    targets: () => BrowserWindow.getAllWindows().map((w) => w.webContents),
    dryRun,
  });
}

// 두 번 실행 방지(같은 IndexedDB를 두 창이 함께 쓰지 않게)
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      keepOnScreen(win);
      if (!win.isVisible()) win.show();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    if (!IS_DEV) registerAppProtocol();
    hardenSession();
    // IPC 처리기를 창보다 먼저 등록(게임이 바로 상태를 물어도 되게)
    await setupLocalAi().catch((e) => console.error('[localai] setup failed', e));
    const win = createWindow();
    // 모니터가 빠지거나 해상도가 바뀌면 창 위치를 다시 확인
    const recheck = () => {
      if (!win.isDestroyed()) keepOnScreen(win);
    };
    screen.on('display-removed', recheck);
    screen.on('display-metrics-changed', recheck);
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
