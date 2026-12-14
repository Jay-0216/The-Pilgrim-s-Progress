// BLACKOUT 데스크탑 preload (sandbox: CommonJS, Node API 없음).
// 렌더러에는 contextBridge로 "좁은" 함수만 노출한다(ipcRenderer 통째로·임의 채널·임의 명령 금지).
const { contextBridge, ipcRenderer } = require('electron');

const LINK_KEYS = ['manual', 'ollamaLicense', 'modelLicense', 'modelCard'];

const localAi = Object.freeze({
  /** 상태 다시 확인(설치·실행·모델) */
  check: () => ipcRenderer.invoke('localai:check'),
  /** PC 사양과 판정, 내려받을 크기 */
  specs: () => ipcRenderer.invoke('localai:specs'),
  /** 설치·연결 시작. consent가 true일 때만 진행한다 */
  install: (consent) => ipcRenderer.invoke('localai:install', consent === true),
  cancel: () => ipcRenderer.invoke('localai:cancel'),
  /** 설치된 모델 중 하나 고르기(내려받지 않음) */
  setModel: (name) => ipcRenderer.invoke('localai:set-model', String(name)),
  /** 대화 전 연결 확인(모델 미리 올리기 포함) */
  ready: () => ipcRenderer.invoke('localai:ready'),
  /** 대화 한 번: {messages, format, options}만. 메인이 다시 검사한다 */
  chat: (req) => ipcRenderer.invoke('localai:chat', req),
  /** 고정 외부 링크 열기(키로만) */
  open: (key) => (LINK_KEYS.includes(key) ? ipcRenderer.invoke('localai:open', key) : Promise.resolve()),
  onState: (listener) => {
    const handler = (_e, s) => listener(s);
    ipcRenderer.on('localai:state', handler);
    return () => ipcRenderer.removeListener('localai:state', handler);
  },
});

contextBridge.exposeInMainWorld('blackoutDesktop', Object.freeze({ isDesktop: true, localAi }));
