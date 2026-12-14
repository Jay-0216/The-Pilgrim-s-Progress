// 렌더러 ↔ 메인 IPC. 채널은 아래 몇 개뿐이고, 모두 게임 창(앱 출처)에서 온 요청만 받는다.
// 임의 명령·임의 주소·임의 파일 경로를 받는 채널은 없다.
import { DEFAULT_MODEL, MANUAL_INSTALL_URL, OLLAMA_LICENSE_URL } from './policy.mjs';

/** 렌더러가 열 수 있는 외부 링크(키로만 고른다) */
export const LINKS = Object.freeze({
  manual: MANUAL_INSTALL_URL,
  ollamaLicense: OLLAMA_LICENSE_URL,
  modelLicense: DEFAULT_MODEL.licenseUrl,
  modelCard: DEFAULT_MODEL.cardUrl,
});

/**
 * @param {object} o
 * @param {Electron.IpcMain} o.ipcMain
 * @param {ReturnType<import('./manager.mjs').createLocalAiManager>} o.manager
 * @param {(url: string) => boolean} o.isTrustedUrl  보낸 프레임 주소 검사
 * @param {(url: string) => void} o.openExternal
 * @param {() => Electron.WebContents[]} o.targets  상태를 알릴 창들
 * @param {boolean} o.dryRun
 */
export function registerLocalAiIpc({ ipcMain, manager, isTrustedUrl, openExternal, targets, dryRun }) {
  const guard = (fn) => (event, ...args) => {
    const url = event.senderFrame?.url ?? '';
    if (!isTrustedUrl(url)) throw new Error('untrusted sender');
    return fn(...args);
  };
  manager.onState((s) => {
    for (const wc of targets()) if (!wc.isDestroyed()) wc.send('localai:state', { ...s, dryRun });
  });
  const withFlag = async (p) => ({ ...(await p), dryRun });

  ipcMain.handle('localai:check', guard(() => withFlag(manager.check())));
  ipcMain.handle('localai:specs', guard(() => manager.specs()));
  // 설치는 오래 걸리니 기다리지 않고 바로 돌려준다(진행은 localai:state 이벤트로)
  ipcMain.handle('localai:install', guard((consent) => {
    void manager.install({ consent: consent === true });
    return { ...manager.getState(), dryRun };
  }));
  ipcMain.handle('localai:cancel', guard(() => manager.cancel()));
  ipcMain.handle('localai:ready', guard(() => manager.ready()));
  ipcMain.handle('localai:set-model', guard((name) => withFlag(manager.setModel(typeof name === 'string' ? name : ''))));
  ipcMain.handle('localai:chat', guard((req) => manager.chat(req)));
  ipcMain.handle('localai:open', guard((key) => {
    if (typeof key === 'string' && Object.hasOwn(LINKS, key)) openExternal(LINKS[key]);
  }));
}
