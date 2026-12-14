export interface Specs { ramBytes: number; freeDiskBytes: number | null; gpus: { name: string; vramBytes: number | null }[]; winBuild: number | null }
export type SpecLevel = 'ok' | 'warn' | 'block';
export interface SpecItem { key: string; level: SpecLevel | 'info'; text: string }
export declare const SPEC_RULES: Readonly<{ ramBadGB: number; ramOkGB: number; vramGoodGB: number; diskMarginGB: number; minWinBuild: number }>;
export declare function requiredDiskBytes(have: { ollamaInstalled: boolean; modelPresent: boolean }): number;
export declare function judgeSpecs(specs: Specs, have: { ollamaInstalled: boolean; modelPresent: boolean }): { level: SpecLevel; items: SpecItem[]; needDiskBytes: number };
