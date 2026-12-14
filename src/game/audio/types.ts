// 오디오 공용 타입. 이 폴더의 순수 모듈(settings·voices·director·cues·babble·music/*)은 Web Audio·DOM을 쓰지 않는다(테스트 가능).

/** 소리 채널. 채널마다 음량·동시 재생 상한이 따로 있다 */
export type Channel = 'music' | 'sfx' | 'ambient' | 'voice';
export const CHANNELS: readonly Channel[] = ['music', 'sfx', 'ambient', 'voice'];

/** 설정 화면이 다루는 음량(0~1, 슬라이더 위치 그대로). 실제 이득은 settings.ts가 곡선을 씌운다 */
export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  /** 전체 음소거(창이 가려질 때 등) */
  muted: boolean;
}

/**
 * 소리 원본. 합성기 이름이나 파일 URL 중 하나. 나중에 실제 음원으로 바꿀 때는 표(table.ts)의 src만 url로 바꾼다.
 * - synth: synth/sfx.ts·synth/ambient.ts의 레시피 이름
 * - song: music/songs.ts의 곡 데이터(합성 배경 음악)
 * - url: public/ 아래 파일(ogg·mp3·wav). loop면 반복
 */
export type SoundSource = { kind: 'synth'; id: string } | { kind: 'song'; id: string } | { kind: 'url'; url: string; loop?: boolean };

export interface SoundDef {
  channel: Channel;
  src: SoundSource;
  /** 기본 음량(0~1) */
  gain?: number;
  /** 0~10. 상한에 걸리면 낮은 것부터 끊는다. 기본 5 */
  priority?: number;
  /** 같은 키 동시 재생 상한. 기본 4 */
  maxInstances?: number;
  /** 같은 키를 이 간격(ms) 안에 다시 부르면 무시 */
  minGapMs?: number;
  /** 사운드 테스트 화면 설명 */
  label: string;
}

/** 효과음 재생 옵션 */
export interface PlayOptions {
  /** 음량 배수 */
  volume?: number;
  /** 반음 단위 높이 변화 */
  pitch?: number;
  /** -1(왼쪽) ~ 1(오른쪽) */
  pan?: number;
  /** 레시피별 변형 번호(콤보 단수 등) */
  variant?: number;
}
