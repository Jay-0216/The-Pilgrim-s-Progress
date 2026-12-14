// 키 입력 → 동작. 모든 게임 키는 설정의 키맵(src/settings/keymap.ts)으로 읽는다.
import { ACTIONS, physicalCode, type ActionId } from '../../settings/keymap';
import { getSettings } from '../settings/runtime';

/** 글자를 쓰는 중이면(자유 대화 입력 칸 등) 게임 키가 아니다 */
export function typing(e: Event): boolean {
  const t = e.target;
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || (t instanceof HTMLElement && t.isContentEditable);
}

/**
 * 전투 중 키 잠금(사용자 요청 2026-12-13: 전투 중 다른 키가 자꾸 눌린다 → 아예 막기).
 * 잠겨 있으면 이동·달리기·전투 키만 먹힌다. 가방·메뉴 등은 무시.
 * WorldScene이 매 프레임 전투하기 상태(컷신 중이 아닐 때)로 켜고 끈다.
 */
let combatLock = false;
export function setCombatKeyLock(on: boolean): void {
  combatLock = on;
}
export function combatKeyLocked(): boolean {
  return combatLock;
}
const COMBAT_ALLOWED: ReadonlySet<ActionId> = new Set<ActionId>(ACTIONS.filter((a) => a.group === 'move' || a.group === 'combat').map((a) => a.id));
/** 전투 중에도 먹히는 동작인가 */
export function allowedInCombat(action: ActionId): boolean {
  return COMBAT_ALLOWED.has(action);
}

/** 그 키 이벤트가 동작의 키인지(Ctrl·Alt·Meta 조합은 아님). 전투 중엔 전투에 쓰는 동작만 */
export function isAction(e: KeyboardEvent, action: ActionId): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (combatLock && !COMBAT_ALLOWED.has(action)) return false;
  return getSettings().keys[action].includes(physicalCode(e));
}

export function isAnyAction(e: KeyboardEvent, actions: readonly ActionId[]): boolean {
  return actions.some((a) => isAction(e, a));
}

/** 누르고 있는 키(이동용). 창이 포커스를 잃으면 모두 뗀 것으로 본다 */
export class HeldKeys {
  private readonly down = new Set<string>();
  private readonly onDown = (e: KeyboardEvent) => {
    if (!typing(e)) this.down.add(physicalCode(e));
  };
  private readonly onUp = (e: KeyboardEvent) => void this.down.delete(physicalCode(e));
  private readonly onBlur = () => this.down.clear();

  constructor() {
    window.addEventListener('keydown', this.onDown);
    window.addEventListener('keyup', this.onUp);
    window.addEventListener('blur', this.onBlur);
  }

  isDown(action: ActionId): boolean {
    return getSettings().keys[action].some((c) => c !== null && this.down.has(c));
  }

  clear(): void {
    this.down.clear();
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onDown);
    window.removeEventListener('keyup', this.onUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
