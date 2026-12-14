import type { GameContent } from '../../sim/content/types';
import type { Command, WorldState } from '../../sim/core/types';
import type { CinematicId, FxName } from '../../sim/story/types';
import type { CinematicHandle } from '../../cinematic/types';
import { createStoryOverlay } from './storyOverlay';
import { cutsceneView } from './storyView';

/**
 * 연출 id → 재생기. 천로역정의 연출(오프닝·짐이 떨어지는 십자가 등)은 2단계 이후에 여기 등록한다.
 * 등록되지 않은 연출은 바로 끝난 것으로 친다.
 */
const CINEMATIC_PLAYERS: Partial<Record<CinematicId, () => CinematicHandle>> = {};

export interface StoryPresenter {
  /** 매 프레임: 상태에 맞춰 오버레이·연출을 맞춘다 */
  update(world: WorldState): void;
  layout(rect: DOMRect): void;
  destroy(): void;
}

/**
 * 게임 레이어의 스토리 담당. sim의 컷신 상태를 그리고 입력을 Command로 바꾼다.
 * 연출(`play`)은 끝나면 cutscene_advance를 보낸다.
 */
export function createStoryPresenter(playerId: string, content: GameContent, send: (c: Command) => void, onFx: (name: FxName, ms: number) => void = () => {}): StoryPresenter {
  const overlay = createStoryOverlay({
    advance: (eventId, index) => send({ type: 'cutscene_advance', playerId, eventId, index }),
    choose: (eventId, index, option) => send({ type: 'cutscene_choose', playerId, eventId, index, option }),
    submitName: (name) => send({ type: 'set_hero_name', playerId, name }),
    // 영상 연출(오프닝·꿈)은 자체 건너뛰기가 있다. 그 밖의 컷신은 Esc 길게
    skip: (eventId) => {
      if (!playing) send({ type: 'cutscene_skip', playerId, eventId });
    },
  });
  let playing: { key: string; handle: CinematicHandle } | null = null;
  /** 이미 재생한 연출 액션(eventId:index). 진행 명령이 틱에서 처리되기 전 프레임에 다시 틀지 않게 한다 */
  let lastPlayed = '';
  /** 이미 알린 화면 연출 액션(eventId:index) */
  let lastFx = '';

  return {
    update(world) {
      const view = cutsceneView(world, content);
      if (view?.kind === 'fx' && lastFx !== `${view.eventId}:${view.index}`) {
        lastFx = `${view.eventId}:${view.index}`;
        onFx(view.name, view.ms);
      }
      overlay.update(view?.kind === 'play' ? { ...view, kind: 'busy' } : view);
      // 지금 할 일 안내는 2단계 이후(지역별 목표)에 넣는다
      overlay.hint(null);
      overlay.goal(null);
      if (view?.kind !== 'play') return;
      const key = `${view.eventId}:${view.index}`;
      if (playing?.key === key || lastPlayed === key) return;
      lastPlayed = key;
      playing?.handle.destroy();
      const player = CINEMATIC_PLAYERS[view.id];
      const handle: CinematicHandle = player ? player() : { done: Promise.resolve('finished' as const), destroy() {} };
      playing = { key, handle };
      const { eventId, index } = view;
      void handle.done.then(() => {
        if (playing?.key === key) playing = null;
        send({ type: 'cutscene_advance', playerId, eventId, index });
      });
    },
    layout(rect) {
      overlay.layout(rect);
    },
    destroy() {
      playing?.handle.destroy();
      overlay.destroy();
    },
  };
}
