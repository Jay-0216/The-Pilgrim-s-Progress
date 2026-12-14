/**
 * 데스크탑 앱(Electron) preload가 노출하는 로컬 AI API의 타입과 접근자.
 * 웹에서는 window.blackoutDesktop이 없어서 null이다. 구현은 electron/preload.cjs · electron/localAi/.
 */

export type SetupPhase =
  | 'checking'
  | 'not-installed'
  | 'not-running'
  | 'no-model'
  | 'ready'
  | 'error'
  | 'cancelled'
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'starting'
  | 'pulling'
  | 'testing';

export interface SetupState {
  phase: SetupPhase;
  progress: { done: number; total: number } | null;
  error: { code: string; message: string } | null;
  model: string;
  modelLabel: string;
  /** 모델을 고른 방법: 환경 변수 강제 · 플레이어 선택 · 기본 · 설치된 호환 모델 자동 · 없음(받아야 함) */
  modelSource: 'forced' | 'chosen' | 'default' | 'auto' | 'missing';
  /** 대화에 쓸 수 있는 설치 모델 이름 */
  installedModels: string[];
  ollamaInstalled: boolean;
  running: boolean;
  modelPresent: boolean;
  version: string | null;
  manualUrl: string;
  /** 모의 흐름(개발 전용 BLACKOUT_LOCALAI_DRYRUN) */
  dryRun?: boolean;
}

export type SpecLevel = 'ok' | 'warn' | 'block';

export interface SpecReport {
  specs: { ramBytes: number; freeDiskBytes: number | null; gpus: { name: string; vramBytes: number | null }[]; winBuild: number | null };
  judgement: { level: SpecLevel; items: { key: string; level: SpecLevel | 'info'; text: string }[]; needDiskBytes: number };
  downloads: { installerBytes: number; modelBytes: number };
  installer: { version: string; url: string };
  model: { name: string; label: string; bytes: number; license: string; licenseUrl: string; cardUrl: string };
}

export type LinkKey = 'manual' | 'ollamaLicense' | 'modelLicense' | 'modelCard';

export interface DesktopLocalAi {
  check(): Promise<SetupState>;
  specs(): Promise<SpecReport>;
  install(consent: boolean): Promise<SetupState>;
  cancel(): Promise<boolean>;
  setModel(name: string): Promise<SetupState>;
  ready(): Promise<boolean>;
  chat(req: { messages: { role: string; content: string }[]; format?: object; options?: { temperature?: number; num_predict?: number } }): Promise<{ ok: true; content: string } | { ok: false; error: string }>;
  open(key: LinkKey): Promise<void>;
  onState(listener: (s: SetupState) => void): () => void;
}

interface DesktopApi {
  isDesktop: true;
  localAi?: DesktopLocalAi;
}

/** 데스크탑 앱이면 로컬 AI API, 아니면 null */
export function desktopLocalAi(): DesktopLocalAi | null {
  if (typeof window === 'undefined') return null;
  const api = (window as unknown as { blackoutDesktop?: DesktopApi }).blackoutDesktop;
  return api?.localAi ?? null;
}
