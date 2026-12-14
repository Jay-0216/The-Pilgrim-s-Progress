export interface MockOptions { start?: 'none' | 'installed' | 'running' | 'ready'; installerBytes?: number; delayMs?: number; tamper?: boolean; signer?: string; pull?: 'ok' | 'fail'; installerExit?: number; models?: string[]; serverAfterInstall?: boolean }
export declare function createMockEnv(o?: MockOptions): {
  deps: any;
  installer: { version: string; url: string; sha256: string; size: number; signerCN: string; installedBytes: number };
  sim: { installed: boolean; running: boolean; models: string[]; requests: { url: string; method: string; body: unknown }[]; installerRuns: number; starts: number };
  files: Map<string, Uint8Array[]>;
};
