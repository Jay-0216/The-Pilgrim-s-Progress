export type BusyPhase = 'downloading' | 'verifying' | 'installing' | 'starting' | 'pulling' | 'testing';
export type Phase = 'checking' | 'not-installed' | 'not-running' | 'no-model' | 'ready' | 'error' | 'cancelled' | BusyPhase;
export interface SetupState { phase: Phase; progress: { done: number; total: number } | null; error: { code: string; message: string } | null }
export type SetupEvent =
  | { type: 'check-start' }
  | { type: 'checked'; result: string }
  | { type: 'step'; phase: string }
  | { type: 'progress'; done: number; total: number }
  | { type: 'ready' }
  | { type: 'fail'; code: string; message: string }
  | { type: 'cancel' };
export declare const BUSY_STEPS: readonly BusyPhase[];
export declare const IDLE_PHASES: readonly Phase[];
export declare function isBusy(phase: string): boolean;
export declare function initialState(): SetupState;
export declare function nextState(s: SetupState, ev: SetupEvent): SetupState;
