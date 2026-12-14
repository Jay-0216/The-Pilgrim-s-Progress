import { SCHEMA_VERSION } from '../sim/core/types';
import { SaveError } from './types';

export type RawState = Record<string, unknown>;
/** 키 n: 버전 n → n+1 변환. 입력을 바꾸지 말고 새 객체를 반환한다 */
export type Migrations = Record<number, (state: RawState) => RawState>;

/**
 * 저장 형식(`pilgrims-progress-save`)의 순차 마이그레이션 표.
 *
 * 개발 중 정책(ARCHITECTURE "저장"): 첫 외부 플레이 빌드 전까지 SCHEMA_VERSION = 1 고정.
 * 상태 모양이 바뀌면 변환을 쓰지 않고 검증기가 옛 개발 저장을 거부한다(새로 시작).
 * 설치 파일 플레이 직전에 v1을 선언하고, 그때부터 모양을 바꿀 때 SCHEMA_VERSION을 올리고 여기에 변환을 더한다
 * (+ validate.ts 슬라이스 고치기 + tests/fixtures/save-v{이전}-*.json 픽스처·변환 테스트).
 */
export const MIGRATIONS: Migrations = {};

export function migrateState(
  raw: RawState,
  migrations: Migrations = MIGRATIONS,
  target: number = SCHEMA_VERSION,
): { from: number; state: RawState } {
  const from = raw.schemaVersion;
  if (typeof from !== 'number' || !Number.isInteger(from) || from < 1) {
    throw new SaveError('corrupt', '저장 데이터에 버전 정보가 없어.');
  }
  if (from > target) {
    throw new SaveError('future_version', `더 새로운 버전(v${from})의 게임에서 만든 저장이야. 게임을 업데이트한 뒤 다시 시도해.`);
  }
  let state = raw;
  for (let v = from; v < target; v++) {
    const migrate = migrations[v];
    if (!migrate) throw new SaveError('corrupt', `v${v} 저장을 변환하는 방법이 없어.`);
    state = migrate(state);
    if (state.schemaVersion !== v + 1) throw new SaveError('corrupt', `v${v} 변환 결과의 버전이 맞지 않아.`);
  }
  return { from, state };
}
