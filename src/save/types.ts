import type { WorldState } from '../sim/core/types';

/** 저장 파일·레코드 식별 태그. 다른 JSON과 구별한다 */
export const SAVE_FORMAT = 'pilgrims-progress-save';
/** 우리의 마을(이 코드의 원래 게임) 저장·월드 파일 태그. 이어갈 수 없고 "다른 게임 저장"으로만 안내한다(지우지 않음) */
export const LEGACY_SAVE_FORMAT = 'our-village-save';
export const LEGACY_WORLD_FORMAT = 'our-village-world';

/**
 * 저장 칸: 월드마다 하나(main). 자동 저장과 M 메뉴 저장이 같은 칸을 덮어쓴다.
 * backup = 쓰기 직전의 main(내부용, UI에 안 보임. main이 손상되면 대신 읽는다).
 * 예전(6칸) 기록의 칸 이름은 LEGACY_SLOTS — 읽을 때 가장 최근 것 하나만 main으로 옮긴다.
 */
export const MAIN_SLOT = 'main';
export const BACKUP_SLOT = 'backup';
export type SlotId = typeof MAIN_SLOT | typeof BACKUP_SLOT;
export const LEGACY_SLOTS = ['manual-1', 'manual-2', 'manual-3', 'auto-1', 'auto-2', 'auto-3'] as const;

/** 월드 내보내기 파일 태그(월드 하나 + 저장 하나. v1은 예전 6칸) */
export const WORLD_FORMAT = 'pilgrims-progress-world';
export const WORLD_NAME_MAX = 20;

export interface WorldMeta {
  id: string;
  name: string;
}

/**
 * 저장 단위(IndexedDB 레코드의 data, 내보내기 파일 내용).
 * 버전은 state.schemaVersion 하나만 쓴다(봉투 모양은 고정).
 */
export interface SaveEnvelope {
  format: typeof SAVE_FORMAT;
  /** ISO 시각 */
  savedAt: string;
  world: WorldMeta;
  state: WorldState;
}

export type SaveErrorCode = 'not_json' | 'not_save' | 'future_version' | 'legacy_save' | 'corrupt' | 'too_large' | 'storage' | 'invalid_name' | 'no_world';

/** 옛 버전 저장 안내(카드·가져오기 오류 공통 문구) */
export const LEGACY_SAVE_MESSAGE = '우리의 마을 저장이야. 천로역정에서는 이어서 할 수 없어.';

export class SaveError extends Error {
  constructor(
    readonly code: SaveErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SaveError';
  }
}

export type ParseResult =
  | {
      ok: true;
      envelope: SaveEnvelope;
      /** 원래 버전. SCHEMA_VERSION보다 작으면 변환된 것 */
      fromVersion: number;
      /** 콘텐츠와 맞추며 고친 내용(개발 로그용) */
      notes: string[];
    }
  | { ok: false; code: SaveErrorCode; message: string };
