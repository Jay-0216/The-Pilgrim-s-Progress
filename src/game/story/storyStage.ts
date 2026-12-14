// 컷신 맵 위 연출 무대. 지금은 컷신 카메라(camera 액션)만 맡는다.
// 천로역정의 장면 연출(짐이 굴러 떨어지는 십자가, 아볼루온 등장 등)은 2단계 이후에 여기 더한다.
// sim 상태는 읽기만 한다. 캐릭터 위치는 sim이 정하고, 연출 중에만 그림을 덮어쓴다(컷신이 끝나면 원래대로).
import Phaser from 'phaser';
import type { GameContent } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import type { Monster } from '../../sim/systems/combatTypes';
import { CAMERA_MID, type FxName } from '../../sim/story/types';
import type { MonsterLook } from '../combat/combatView';

const TILE = 32;

export interface StageMotion {
  reduceShake: boolean;
  reduceFlash: boolean;
}

export interface StageDeps {
  scene: Phaser.Scene;
  content: GameContent;
  reducedMotion: boolean;
  motion: () => StageMotion;
  /** NPC 그림(없으면 undefined) */
  npc(id: string): { sprite: Phaser.GameObjects.Sprite; label: Phaser.GameObjects.Text } | undefined;
  player: Phaser.GameObjects.Sprite;
}

export class StoryStage {
  private shownMap = '';
  // 카메라
  private focusKey = '';
  private readonly focusPoint = { x: 0, y: 0 };

  constructor(private readonly deps: StageDeps) {}

  /** 컷신 fx 액션이 시작될 때(WorldScene이 storyPresenter onFx로 부른다). 'shake'는 WorldScene이 직접 처리한다 */
  play(_name: FxName, _ms: number, _world: WorldState): void {}

  /** 몬스터 그림 덮어쓰기(CombatView.look). 연출이 없으면 null */
  monsterLook(_m: Monster, _world: WorldState): MonsterLook | null {
    return null;
  }

  /** 매 프레임(NPC를 그린 뒤): 카메라 */
  update(world: WorldState, shownMap: string, _delta: number): void {
    this.shownMap = shownMap;
    this.updateCamera(world);
  }

  destroy(): void {}

  /** camera 액션: 컷신이 비추는 장소로 천천히, 없으면 주인공 따라가기 */
  private updateCamera(world: WorldState): void {
    const cam = this.deps.scene.cameras.main;
    const focus = world.story.cutscene?.focus;
    // '@mid:장소' = 그 장소와 주인공의 한가운데
    const mid = focus?.startsWith(CAMERA_MID);
    const place = focus ? this.deps.content.places[mid ? focus.slice(CAMERA_MID.length) : focus] : undefined;
    const key = place && place.map === this.shownMap ? focus! : '';
    if (key) {
      const px = (place!.x + 0.5) * TILE;
      const py = (place!.y + 0.5) * TILE;
      this.focusPoint.x = mid ? (px + this.deps.player.x) / 2 : px;
      this.focusPoint.y = mid ? (py + this.deps.player.y) / 2 : py;
    }
    if (key === this.focusKey) return;
    this.focusKey = key;
    if (key) cam.startFollow(this.focusPoint, false, 0.07, 0.07);
    else cam.startFollow(this.deps.player, true, 0.15, 0.15);
  }
}
