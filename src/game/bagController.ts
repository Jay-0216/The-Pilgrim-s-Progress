import type { GameContent } from '../sim/content/types';
import { isAction } from './input/keys';
import type { Command, WorldState } from '../sim/core/types';
import { createBagUi, type BagUi } from './ui/bag';
import { bagView } from './ui/bagView';
import { createStatusTab, type StatusTab } from './ui/statusTab';
import { statusView } from './ui/statusView';
import { createCodexTab, type CodexTab } from './ui/codexTab';
import { codexView } from './ui/codexView';

/** 씬이 제공하는 연결 지점 */
export interface BagHost {
  getWorld(): WorldState;
  queue(command: Command): void;
  /** true면 가방을 열지 않는다(대화 중·저장 메뉴 열림) */
  blocked(): boolean;
}

/**
 * 가방 열기/닫기 담당. 열면 set_paused로 게임을 멈추고, 가방 안의 동작은 가방 Command로 보낸다.
 * 상태는 sim에만 있고, 여기서는 프레임마다 bagView(state)·상태 탭을 그린다.
 */
export class BagController {
  private readonly ui: BagUi;
  private open = false;
  private status!: StatusTab;
  private codex!: CodexTab;

  constructor(
    private readonly playerId: string,
    private readonly content: GameContent,
    private readonly host: BagHost,
  ) {
    const pid = playerId;
    this.ui = createBagUi(
      {
        use: (itemId) => host.queue({ type: 'use_item', playerId: pid, itemId }),
        drop: (itemId, count) => host.queue({ type: 'drop_item', playerId: pid, itemId, count }),
        sort: () => host.queue({ type: 'sort_items', playerId: pid }),
        setQuick: (itemId) => host.queue({ type: 'set_quick_food', playerId: pid, itemId }),
        close: () => this.close(),
        // 손에 드는 물건(도구 등)은 아직 없다
        hold: () => {},
        // 쓰는 중요 물건(망원경·약속의 열쇠): 가방을 닫고 쓴다(정지가 풀린 틱에 스토리 use 트리거가 돈다)
        special: (itemId) => (content.items[itemId]?.usable ? '쓰기' : null),
        useSpecial: (itemId) => {
          this.close();
          host.queue({ type: 'use_item', playerId: pid, itemId });
        },
        // 만드는 중(this.ui 전)에도 불리므로 확인한다
        tabChanged: () => {
          if (this.ui) this.update(host.getWorld());
        },
      },
      [
        { id: 'status', label: '상태', mount: (panel) => (this.status = createStatusTab(panel)) },
        { id: 'codex', label: '도감', mount: (panel) => (this.codex = createCodexTab(panel)) },
      ],
    );
    window.addEventListener('keydown', this.onKey);
  }

  isOpen(): boolean {
    return this.open;
  }

  /** 프레임마다 호출 */
  update(world: WorldState): void {
    if (!this.open) return;
    this.ui.render(bagView(world, this.content, this.playerId));
    if (this.ui.tab() === 'status') this.status.render(statusView(world, this.content, this.playerId));
    if (this.ui.tab() === 'codex') this.codex.render(codexView(world, this.content));
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKey);
    this.ui.destroy();
  }

  private onKey = (e: KeyboardEvent) => {
    if (!isAction(e, 'bag')) return;
    if (this.open) {
      e.preventDefault();
      if (!e.repeat) this.close();
      return;
    }
    // 막혀 있으면 Tab은 원래 동작(저장 메뉴 포커스 이동 등)에 맡긴다
    if (e.repeat || this.host.blocked()) return;
    e.preventDefault();
    this.openBag();
  };

  private openBag(): void {
    this.open = true;
    this.host.queue({ type: 'set_paused', paused: true });
    this.update(this.host.getWorld());
  }

  private close(): void {
    if (!this.open) return;
    this.open = false;
    this.ui.render(null);
    this.host.queue({ type: 'set_paused', paused: false });
  }
}
