import type { GameContent } from '../sim/content/types';
import { isAction, typing } from './input/keys';
import { createWorld } from '../sim/core/step';
import type { Command, WorldState } from '../sim/core/types';
import { IndexedDbStore, requestPersistence } from '../save/idb';
import { SaveService } from '../save/service';
import { keyName } from './settings/runtime';
import { autosaveReason, type AutosaveReason } from '../save/slots';
import { MemoryStore } from '../save/store';
import { SaveError, type WorldMeta } from '../save/types';
import { createSaveMenuUi, type SaveMenuUi, type SaveMenuView } from './ui/saveMenu';

/** 씬이 제공하는 연결 지점. 상태 교체는 replaceWorld 한 곳에서만 */
export interface WorldHost {
  getWorld(): WorldState;
  replaceWorld(state: WorldState): void;
  queue(command: Command): void;
  /** 다른 화면(가방 등)이 열려 있으면 메뉴를 열지 않는다 */
  overlayOpen?(): boolean;
}

const NO_STORAGE = '브라우저 저장소를 쓸 수 없어 새로고침하면 진행이 사라져. 내보내기로 보관해 줘.';

/** 한 프레임에서 플레이 시간으로 셀 최대 간격(탭이 멈췄다 돌아온 시간은 빼기 위해) */
const MAX_FRAME_MS = 1000;

/** 저장소 열기(실패하면 메모리: 새로고침하면 사라진다는 안내와 함께) */
export async function openSaveService(content: GameContent, playerId: string): Promise<{ service: SaveService; warning: string | null; persisted: Promise<boolean | null> }> {
  try {
    const service = new SaveService(await IndexedDbStore.open(), content, { playerId });
    return { service, warning: null, persisted: requestPersistence() };
  } catch (e) {
    console.warn('[save] 저장소 사용 불가, 메모리로 대체', e);
    return { service: new SaveService(new MemoryStore(), content, { playerId }), warning: NO_STORAGE, persisted: Promise.resolve(null) };
  }
}

/** 타이틀 등 바깥으로 나가는 연결 지점 */
export interface SaveHooks {
  openSettings(onClose: () => void): void;
  toTitle(): void;
}

export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

/** 저장 전 상태 비교용(paused는 저장하지 않으므로 무시) */
function fingerprint(state: WorldState): string {
  return JSON.stringify({ ...state, paused: false });
}

/**
 * 게임 레이어의 저장 담당: 시작 시 불러오기, 오토세이브, 저장 메뉴, 내보내기/가져오기.
 * sim은 모른다. 상태 반영은 WorldHost.replaceWorld로만.
 */
export class SaveController {
  private host: WorldHost | null = null;
  private ui: SaveMenuUi | null = null;
  private menu: Omit<SaveMenuView, 'worldName' | 'menuKey' | 'persisted' | 'warning'> | null = null;
  private prev: WorldState | null = null;
  private lastSaved = '';
  private queueTail: Promise<unknown> = Promise.resolve();
  private persisted: boolean | null = null;

  /** 이번 실행에서 아직 저장소에 더하지 않은 플레이 시간(ms) */
  private unsavedPlayMs = 0;
  private lastFrame: number | null = null;
  private leaving = false;

  private constructor(
    private readonly service: SaveService,
    private readonly world: WorldMeta,
    private readonly initial: WorldState,
    private readonly warning: string | null,
    private readonly hooks: SaveHooks,
  ) {}

  /**
   * 월드 하나로 게임 시작. continue: 그 월드의 가장 최근 저장(없거나 모두 손상이면 새로 시작), new: 처음부터(오프닝).
   * 저장소 오류가 나도 게임은 시작한다(새 상태).
   */
  static async start(
    opened: { service: SaveService; warning: string | null; persisted: Promise<boolean | null> },
    content: GameContent,
    world: WorldMeta,
    mode: 'continue' | 'new',
    hooks: SaveHooks,
  ): Promise<SaveController> {
    const { service } = opened;
    let warning = opened.warning;
    let latest: Awaited<ReturnType<SaveService['loadLatest']>> = null;
    try {
      await service.touchWorld(world.id);
      if (mode === 'continue') latest = await service.loadLatest(world.id);
    } catch (e) {
      console.warn('[save] 불러오기 실패, 새로 시작', e);
      warning ??= e instanceof SaveError ? e.message : NO_STORAGE;
    }
    if (latest && latest.notes.length > 0) console.info('[save] 콘텐츠에 맞춰 고침:', latest.notes);
    if (latest?.fromBackup) warning ??= '마지막 저장이 손상돼서 그 직전 저장으로 불러왔어.';
    const initial = latest?.envelope.state ?? createWorld(randomSeed(), content, service.playerId);
    const controller = new SaveController(service, world, initial, warning, hooks);
    if (latest) controller.lastSaved = fingerprint(initial);
    void opened.persisted.then((p) => (controller.persisted = p));
    return controller;
  }

  initialWorld(): WorldState {
    return this.initial;
  }

  attach(host: WorldHost): void {
    this.host = host;
    this.prev = host.getWorld();
    this.ui = createSaveMenuUi({
      save: () => this.run(() => this.saveNow()),
      exportFile: () => this.run(() => this.exportFile()),
      openSettings: () => this.openSettings(),
      toTitle: () => this.run(() => this.toTitle()),
      close: () => this.closeMenu(),
    });
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('visibilitychange', this.onVisibility);
    if (this.warning) this.ui.badge(this.warning, 'error');
  }

  /** 지금 월드 id(사진 저장소 키에 쓴다) */
  worldId(): string {
    return this.world.id;
  }

  isMenuOpen(): boolean {
    return this.menu !== null;
  }

  /** 프레임마다 호출. 하루 넘김·대화 종료를 감지해 오토세이브 */
  observe(world: WorldState): void {
    const now = performance.now();
    // 정지·메뉴 중이 아니면 플레이 시간으로 센다
    if (this.lastFrame !== null && !world.paused) this.unsavedPlayMs += Math.min(MAX_FRAME_MS, now - this.lastFrame);
    this.lastFrame = now;
    const prev = this.prev;
    this.prev = world;
    if (!prev || prev === world) return;
    const reason = autosaveReason(prev, world, this.service.playerId);
    if (reason) void this.autosave(reason);
  }

  layout(rect: DOMRect): void {
    this.ui?.layout(rect);
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKey);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.ui?.destroy();
  }

  // ---- 입력 ----

  private settingsOpen = false;

  private openSettings(): void {
    if (this.settingsOpen || !this.menu) return;
    this.settingsOpen = true;
    this.ui?.suspend(true);
    this.hooks.openSettings(() => {
      this.settingsOpen = false;
      this.ui?.suspend(false);
      this.draw(); // 메뉴 키 이름 등이 바뀌었을 수 있다
    });
  }

  private onKey = (e: KeyboardEvent) => {
    if (this.settingsOpen || this.leaving) return;
    if (!isAction(e, 'menu') || e.repeat || typing(e) || !this.host) return;
    if (this.menu) return this.closeMenu();
    // Esc는 대화 닫기 전용이라 메뉴는 M. 대화 중에는 열지 않는다
    if (this.host.getWorld().dialogues[this.service.playerId] || this.host.overlayOpen?.()) return;
    void this.openMenu();
  };

  private onVisibility = () => {
    if (document.visibilityState === 'hidden') void this.autosave('hidden');
  };

  // ---- 메뉴 ----

  private async openMenu(): Promise<void> {
    this.host!.queue({ type: 'set_paused', paused: true });
    this.menu = { info: null, loaded: false, busy: true, status: null };
    this.draw();
    await this.refresh();
  }

  private closeMenu(): void {
    if (!this.menu) return;
    this.menu = null;
    this.ui?.render(null);
    this.host?.queue({ type: 'set_paused', paused: false });
  }

  private draw(): void {
    if (!this.menu || !this.ui) return;
    this.ui.render({ ...this.menu, worldName: this.world.name, menuKey: keyName('menu'), persisted: this.persisted, warning: this.warning });
  }

  private async refresh(): Promise<void> {
    let info = this.menu?.info ?? null;
    let status = this.menu?.status ?? null;
    try {
      info = await this.serial(() => this.service.saveInfo(this.world.id));
    } catch (e) {
      status = { kind: 'error', text: this.messageOf(e) };
    }
    if (!this.menu) return;
    this.menu = { ...this.menu, info, loaded: true, status, busy: false };
    this.draw();
  }

  /** 메뉴 작업 하나: 처리 중 표시 → 실행 → 결과 메시지 → 슬롯 새로고침. 처리 중에는 다른 입력 무시 */
  private run(action: () => Promise<string>): void {
    if (!this.menu || this.menu.busy) return;
    this.menu = { ...this.menu, busy: true, status: null };
    this.draw();
    action()
      .then((text) => ({ kind: 'ok' as const, text }))
      .catch((e: unknown) => ({ kind: 'error' as const, text: this.messageOf(e) }))
      .then(async (status) => {
        if (!this.menu) return;
        this.menu = { ...this.menu, status };
        await this.refresh();
      });
  }

  private messageOf(e: unknown): string {
    if (e instanceof SaveError) return e.message;
    console.error('[save]', e);
    return '알 수 없는 문제가 생겼어. 내보내기로 백업해 두는 걸 추천해.';
  }

  // ---- 동작 ----

  /** 저장소 작업은 순서대로(오토세이브와 메뉴 작업이 섞여도 뒤집히지 않게) */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queueTail.then(fn, fn);
    this.queueTail = next.catch(() => undefined);
    return next;
  }

  private async autosave(reason: AutosaveReason | 'hidden'): Promise<void> {
    if (!this.host) return;
    const state = this.host.getWorld();
    const print = fingerprint(state);
    if (print === this.lastSaved) return void this.flushPlayTime();
    try {
      await this.serial(() => this.service.save(this.world, state));
      this.lastSaved = print;
      await this.flushPlayTime();
      if (reason !== 'hidden') this.ui?.badge('자동 저장됨');
    } catch (e) {
      this.ui?.badge(`자동 저장 실패: ${this.messageOf(e)}`, 'error');
    }
  }

  /** M 메뉴 저장: 자동 저장과 같은 칸을 덮어쓴다 */
  private async saveNow(): Promise<string> {
    const state = this.host!.getWorld();
    await this.serial(() => this.service.save(this.world, state));
    this.lastSaved = fingerprint(state);
    await this.flushPlayTime();
    return '저장했어.';
  }

  /** 쌓인 플레이 시간을 월드 레코드에 더한다 */
  private async flushPlayTime(): Promise<void> {
    const ms = this.unsavedPlayMs;
    if (ms < 1) return;
    this.unsavedPlayMs = 0;
    await this.serial(() => this.service.addPlayTime(this.world.id, ms)).catch((e) => {
      this.unsavedPlayMs += ms;
      console.warn('[save] 플레이 시간 저장 실패', e);
    });
  }

  /** 지금 진행을 자동 저장한 뒤 월드 전체(모든 칸)를 파일로 */
  private async exportFile(): Promise<string> {
    await this.autosave('hidden');
    const text = await this.serial(() => this.service.exportWorld(this.world.id));
    const name = worldFileName(this.world.name);
    downloadText(name, text);
    return `${name} 파일로 내보냈어. 타이틀의 불러오기에서 가져올 수 있어.`;
  }

  /** 자동 저장(실패하면 타이틀로 가지 않고 알린다) → 타이틀 */
  private async toTitle(): Promise<string> {
    const state = this.host!.getWorld();
    if (fingerprint(state) !== this.lastSaved) {
      await this.serial(() => this.service.save(this.world, state));
      this.lastSaved = fingerprint(state);
    }
    await this.flushPlayTime();
    this.leaving = true;
    window.setTimeout(() => this.hooks.toTitle(), 0);
    return '자동 저장했어. 타이틀로 가는 중…';
  }


}

/** 내보내기 파일 이름: pilgrims-<월드>-<날짜시각>.json */
export function worldFileName(worldName: string, d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  return `pilgrims-${worldName.replace(/[\\/:*?"<>|\s]+/g, '') || 'world'}-${stamp}.json`;
}

export function downloadText(name: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
