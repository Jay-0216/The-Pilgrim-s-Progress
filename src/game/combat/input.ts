// 전투 입력: 키(설정의 키맵) → 전투 동작. 키 바꾸기는 설정 화면에서(src/settings/keymap.ts).
// 마우스(좌클릭 공격·우클릭 돌진 베기, 커서 방향 조준)와 Space 구르기는 고정 입력(MOUSE_COMBAT).
import type Phaser from 'phaser';
import type { CombatAction } from '../../sim/systems/combatTypes';
import { isAction, typing } from '../input/keys';
import { keyName } from '../settings/runtime';

/** 전투 동작 = 키맵 동작 id(이름이 같다) */
export const COMBAT_ACTIONS: readonly CombatAction[] = ['stance', 'attack', 'roll', 'dash', 'counter', 'eat'];

export function keyLabel(action: CombatAction): string {
  return keyName(action);
}

/** 조준점(타일 좌표). 마우스로 누른 동작만 있다 */
export type Aim = { x: number; y: number };

export interface CombatKeyOptions {
  /** Space를 구르기로 써도 되는지(대화·컷신·창이 열려 있으면 false: 그때 Space는 넘기기·확인) */
  spaceRoll: () => boolean;
}

/**
 * 키를 눌렀을 때 onAction을 부른다(down 이벤트: 틱 없는 프레임에서도 입력을 잃지 않음, DECISIONS T16).
 * 막을지(대화 중 등)는 onAction 쪽에서 판단한다. 반환: 해제 함수
 */
export function bindCombatKeys(onAction: (action: CombatAction) => void, opts?: CombatKeyOptions): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.repeat || typing(e)) return;
    const a = COMBAT_ACTIONS.find((x) => isAction(e, x));
    if (a) return onAction(a);
    if (e.code === 'Space' && !e.ctrlKey && !e.altKey && !e.metaKey && opts?.spaceRoll()) {
      e.preventDefault();
      onAction('roll');
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

/**
 * 마우스: 왼쪽 = 공격, 오른쪽 = 돌진 베기. 조준은 누른 자리(월드 좌표 → 타일).
 * 상호작용 물체(NPC 등) 위를 누르면 그쪽 클릭이 우선이라 공격하지 않는다. 우클릭 메뉴는 끈다
 */
export function bindCombatPointer(scene: Phaser.Scene, tile: number, onAction: (action: CombatAction, aim: Aim) => void): () => void {
  scene.input.mouse?.disableContextMenu();
  const down = (pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
    if (over.length > 0) return;
    const action: CombatAction | null = pointer.button === 0 ? 'attack' : pointer.button === 2 ? 'dash' : null;
    if (!action) return;
    const w = scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
    onAction(action, { x: w.x / tile, y: w.y / tile });
  };
  scene.input.on('pointerdown', down);
  return () => scene.input.off('pointerdown', down);
}
