import type { SetupState } from './state.mjs';
import type { Specs, SpecItem, SpecLevel } from './spec.mjs';
export interface ManagerState extends SetupState { model: string; modelLabel: string; modelSource: 'forced' | 'chosen' | 'default' | 'auto' | 'missing'; installedModels: string[]; ollamaInstalled: boolean; running: boolean; modelPresent: boolean; version: string | null; manualUrl: string }
export declare const FAIL_TEXT: Readonly<Record<string, string>>;
export interface LocalAiManager {
  getState(): ManagerState;
  onState(listener: (s: ManagerState) => void): () => void;
  check(): Promise<ManagerState>;
  specs(): Promise<{ specs: Specs; judgement: { level: SpecLevel; items: SpecItem[]; needDiskBytes: number }; downloads: { installerBytes: number; modelBytes: number }; installer: { version: string; url: string }; model: Record<string, unknown> }>;
  install(o?: { consent?: boolean }): Promise<ManagerState>;
  cancel(): boolean;
  setModel(name: string): Promise<ManagerState>;
  chat(req: unknown): Promise<{ ok: true; content: string } | { ok: false; error: string }>;
  ready(): Promise<boolean>;
}
export declare function createLocalAiManager(deps: any, opts?: { model?: string; installer?: any; startTimeoutMs?: number }): LocalAiManager;
