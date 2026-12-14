import Phaser from 'phaser';
import { GAME_CONTENT } from '../content';
import { openSaveService, SaveController } from './saveController';
import { PLAYER_ID, WorldScene } from './scenes/WorldScene';
import { settingsStore } from './settings/runtime';
import { createTitleScreen, type StartMode } from './title/titleScreen';
import { openSettings } from './ui/settingsPanel';
import type { WorldMeta } from '../save/types';
import './title/title.css';
import { createLoadingScreen } from './ui/loadingScreen';

const SCENE = 'WorldScene';

/**
 * 앱 흐름: 타이틀 → (월드 고르기) → WorldScene → M 메뉴 "타이틀로" → 타이틀.
 * Phaser 게임은 한 번만 만들고, 월드에 들어갈 때 씬을 붙이고 나올 때 뗀다(씬의 DOM UI는 SHUTDOWN에서 정리).
 */
async function main(): Promise<void> {
  settingsStore(); // 글자 크기 등 설정을 첫 화면부터 적용
  const opened = await openSaveService(GAME_CONTENT, PLAYER_ID);

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: 640,
    height: 360,
    backgroundColor: '#03050c',
    pixelArt: true,
    // 소리는 src/game/audio 엔진이 맡는다(Phaser 사운드 매니저가 쓰지 않는 AudioContext를 하나 더 만들지 않게)
    audio: { noAudio: true },
    roundPixels: true,
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, autoRound: true },
  });

  // 불러오는 중 막(짧은 로딩이면 검은 막만)
  const loading = createLoadingScreen();
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, reduced() ? 0 : ms));

  let inGame = false;

  const startWorld = async (world: WorldMeta, mode: StartMode) => {
    loading.cast([]); // 어느 월드인지 읽기 전에는 주인공만
    loading.show();
    await title.hide();
    let save: SaveController;
    try {
      save = await SaveController.start(opened, GAME_CONTENT, world, mode, {
        openSettings: (onClose) => openSettings(onClose),
        toTitle: () => void backToTitle(),
      });
    } catch (e) {
      await title.show();
      title.notice(e instanceof Error ? e.message : '그 저장을 불러오지 못했어.');
      await loading.hide();
      return;
    }
    inGame = true;
    const flags = save.initialWorld()?.story.flags ?? {};
    loading.cast(Object.keys(flags).filter((k) => k.startsWith('companion_') && flags[k]).map((k) => k.slice('companion_'.length)));
    const scene = game.scene.add(SCENE, WorldScene, true, { save }) as Phaser.Scene | null;
    // 씬의 create가 끝나면(그림을 다 불러오면) 막을 걷는다
    await new Promise<void>((resolve) => {
      if (!scene) return resolve();
      scene.events.once(Phaser.Scenes.Events.CREATE, () => resolve());
      window.setTimeout(resolve, 8000); // 실패해도 화면이 영영 검지 않게
    });
    await sleep(120);
    await loading.hide();
    loading.place(null);
    game.canvas.focus?.();
  };

  const backToTitle = async () => {
    if (!inGame) return;
    inGame = false;
    loading.show();
    await loading.covered();
    game.scene.remove(SCENE);
    await title.show();
    await loading.hide();
  };

  const title = createTitleScreen({
    service: opened.service,
    content: GAME_CONTENT,
    warning: opened.warning,
    start: (world, mode) => void startWorld(world, mode),
  });
  await title.show();

  // 개발 중 상태 검사용 (프로덕션 빌드에서는 제거됨)
  if (import.meta.env.DEV) {
    Object.assign(window as unknown as Record<string, unknown>, {
      __game: game,
      __title: title.dev,
      __app: { startWorld, backToTitle, service: opened.service, settings: settingsStore() },
    });
  }
}

void main();
