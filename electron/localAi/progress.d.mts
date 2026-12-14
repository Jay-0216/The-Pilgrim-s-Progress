export interface PullProgress { done: number; total: number; stage: 'manifest' | 'download' | 'verify' | 'success' | 'error'; error?: string }
export declare function createNdjsonParser(): { push(chunk: Uint8Array | string): Record<string, unknown>[]; end(): Record<string, unknown>[] };
export declare function createPullTracker(): { add(ev: Record<string, unknown>): PullProgress };
export declare function fraction(p: { done: number; total: number } | null | undefined): number | null;
