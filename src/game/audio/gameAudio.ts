// 게임 화면의 소리 감독: 매 프레임 월드 상태를 보고 음악·환경음·효과음·덕킹을 엔진에 지시한다.
// WorldScene은 update() 한 번만 부른다(연결 지점 최소화). 판단 규칙은 순수 모듈(director·cues)에 있다.
import type { GameContent } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import type { CombatEvent } from '../../sim/systems/combatTypes';
import surfaces from '../../content/maps/surfaces.json';
import { getAudio } from './index';
import { ambientSources, bossThreat, fadeFor, FIXED_HOUR, musicContext, OUTDOOR_MAPS, pickAmbient, pickMusic } from './director';
import { STEP_MS, surfaceAt, surfaceTable, uiCues, worldCues, type StepMap, type UiFlags } from './cues';
import { STEP_KEYS } from './table';
import { RUN_SPEED_MULTIPLIER } from '../../sim/systems/movement';

const AMBIENT_EVERY_MS = 250;

export interface AudioFrame {
  world: WorldState;
  events: readonly CombatEvent[];
  ui: UiFlags;
  /** 전투 중(engagement.ts) */
  engaged: boolean;
  deltaMs: number;
  /** 달리는 중이면 발소리 간격을 줄인다 */
  running?: boolean;
}

export class GameAudio {
  private prev: WorldState | null = null;
  private prevUi: UiFlags = { bag: false, menu: false };
  private music: string | null | undefined = undefined;
  private stepClock = 0;
  private stepN = 0;
  private ambientClock = AMBIENT_EVERY_MS;
  private readonly table = surfaceTable((surfaces as { steps?: Record<string, number[]> }).steps ?? {});

  constructor(
    private readonly playerId: string,
    private readonly content: GameContent,
    private readonly maps: Record<string, StepMap>,
  ) {}

  update(f: AudioFrame): void {
    const audio = getAudio();
    if (!audio) return;
    const { world } = f;
    const me = world.players[this.playerId];
    if (!me) return;
    const cinematic = this.playingCinematic(world);

    // 음악: 상황 → 키, 바뀌었을 때만 크로스페이드
    const want = pickMusic(musicContext(world, this.playerId, { engaged: f.engaged, boss: f.engaged && bossThreat(world, this.content, this.playerId), cinematic }));
    if (want !== this.music) {
      audio.playMusic(want, fadeFor(this.music ?? null, want));
      this.music = want;
    }
    // 덕킹: 대화창·컷신 대사 중
    const cs = world.story.cutscene;
    const csAction = cs ? this.content.story?.events[cs.eventId]?.actions[cs.index]?.type : undefined;
    audio.setDuck(world.dialogues[this.playerId] !== undefined || csAction === 'say' || csAction === 'narrate');

    // 환경음: 거리 계산이 있으니 가끔만
    this.ambientClock += f.deltaMs;
    if (this.ambientClock >= AMBIENT_EVERY_MS) {
      this.ambientClock = 0;
      audio.setAmbient(pickAmbient({ map: me.map, hour: FIXED_HOUR, ...ambientSources(world, this.content, this.playerId), raining: false, muted: cinematic }));
    }

    const look = this.content.avatar?.default;
    audio.setHeroVoice(look ? (look.gender === 'f' ? 'female' : 'male') : null);

    // 효과음
    for (const c of [...worldCues(this.prev, world, f.events, this.playerId), ...uiCues(this.prevUi, f.ui)]) audio.play(c.key, c.opts);
    this.footsteps(world, f.deltaMs, audio, f.running ? STEP_MS / RUN_SPEED_MULTIPLIER : STEP_MS);
    this.prev = world;
    this.prevUi = { ...f.ui };
  }

  private footsteps(world: WorldState, delta: number, audio: NonNullable<ReturnType<typeof getAudio>>, interval: number): void {
    const me = world.players[this.playerId]!;
    const walking = me.moving && !world.paused && !world.interact.seated[this.playerId] && world.story.cutscene === null;
    if (!walking) {
      // 다시 걷기 시작하면 첫발이 바로 나게
      this.stepClock = interval;
      return;
    }
    this.stepClock += delta;
    if (this.stepClock < interval) return;
    this.stepClock = 0;
    const surface = surfaceAt(this.maps[me.map], this.table, me.x, me.y, OUTDOOR_MAPS.has(me.map));
    audio.play(STEP_KEYS[surface], { variant: this.stepN++ });
  }

  /** 자체 소리가 있는 연출 재생 중 */
  private playingCinematic(world: WorldState): boolean {
    const cs = world.story.cutscene;
    const a = cs ? this.content.story?.events[cs.eventId]?.actions[cs.index] : undefined;
    return a?.type === 'play';
  }
}
