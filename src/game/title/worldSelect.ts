// 월드 선택(불러오기) 창. 월드 카드: 외모 미리보기 · 이름 · 주인공 · 날짜·계절 · 플레이 시간.
// 동작: 이어하기 · 이름 바꾸기 · 내보내기 · 삭제(확인) · 새 월드 · 가져오기.
// 키보드: ↑↓ 카드 이동 · ←→ 카드 안 버튼 · Enter 선택 · Esc 닫기(이름 고치기·확인 창이면 그것만 취소).
import type { GameContent } from '../../sim/content/types';
import type { SaveService, WorldSummary } from '../../save/service';
import { SaveError, WORLD_NAME_MAX, type WorldMeta } from '../../save/types';
import { AvatarArt, loadPieceImages } from '../avatar/avatarArt';
import { FRAME_H, FRAME_W } from '../avatar/compose';
import { formatSavedAt } from '../ui/saveMenu';
import { downloadText, worldFileName } from '../saveController';
import { uiSound } from '../audio/uiSound';
import { MAX_WORLD_BYTES } from '../../save/service';
import { particle } from '../../sim/story/text';

export interface WorldSelectDeps {
  service: SaveService;
  content: GameContent;
  /** 월드 시작(저장이 있으면 이어서, 없으면 오프닝부터) */
  play(world: WorldMeta, mode: 'continue' | 'new'): void;
  close(): void;
}

export interface WorldSelect {
  readonly el: HTMLElement;
  refresh(focusId?: string): Promise<void>;
  /** 키 처리(타이틀이 넘겨준다). 처리했으면 true */
  key(e: KeyboardEvent): boolean;
  destroy(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement | null, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.appendChild(node);
  return node;
}

function btn(parent: HTMLElement, className: string, label: string, onPress: () => void): HTMLButtonElement {
  const b = el('button', `ws-btn ${className}`, parent, label);
  b.type = 'button';
  b.addEventListener('click', onPress);
  return b;
}

export function formatPlayTime(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return '1분 미만';
  const h = Math.floor(min / 60);
  return h > 0 ? `${h}시간 ${min % 60}분` : `${min}분`;
}

function formatWhen(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 종이 인형 조각은 한 번만 불러 둔다 */
let artPromise: Promise<AvatarArt | null> | null = null;
function avatarArt(content: GameContent): Promise<AvatarArt | null> {
  artPromise ??= loadPieceImages(content)
    .then((tex) => new AvatarArt(tex, content))
    .catch(() => null);
  return artPromise;
}

export function createWorldSelect(deps: WorldSelectDeps): WorldSelect {
  const { service, content } = deps;
  const root = el('section', 'ws', null);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'ws-title');
  const head = el('header', 'ws-head', root);
  const title = el('h2', 'ws-title', head, '월드 선택');
  title.id = 'ws-title';
  const headActs = el('div', 'ws-head-acts', head);
  btn(headActs, 'is-ghost', '새 월드', () => void newWorld());
  btn(headActs, 'is-ghost', '가져오기', () => file.click());
  const closeBtn = btn(headActs, 'is-ghost ws-close', '닫기', () => deps.close());
  el('kbd', '', closeBtn, 'Esc');
  const list = el('div', 'ws-list', root);
  list.setAttribute('role', 'list');
  const status = el('div', 'ws-status', root);
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const file = el('input', '', root);
  file.type = 'file';
  file.accept = '.json,application/json';
  file.hidden = true;
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    file.value = '';
    if (f) void importFile(f);
  });

  let worlds: WorldSummary[] = [];
  let busy = false;
  let renaming: string | null = null;
  let confirmBox: HTMLElement | null = null;

  const say = (text: string, kind: 'ok' | 'error' | 'info' = 'info') => {
    status.textContent = text;
    status.className = `ws-status is-${kind}`;
  };
  const errorText = (e: unknown) => (e instanceof SaveError ? e.message : '알 수 없는 문제가 생겼어.');

  const guard = async (fn: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    root.classList.add('is-busy');
    try {
      await fn();
    } catch (e) {
      console.warn('[worlds]', e);
      say(errorText(e), 'error');
      uiSound('deny');
    } finally {
      busy = false;
      root.classList.remove('is-busy');
    }
  };

  const drawAvatar = (canvas: HTMLCanvasElement, w: WorldSummary) => {
    const look = w.latest ? content.avatar?.default : undefined;
    if (!look) return;
    void avatarArt(content).then((art) => {
      if (!art || !canvas.isConnected) return;
      try {
        const sheet = art.canvas(look);
        const g = canvas.getContext('2d')!;
        g.imageSmoothingEnabled = false;
        g.clearRect(0, 0, FRAME_W, FRAME_H);
        g.drawImage(sheet, 0, 0, FRAME_W, FRAME_H, 0, 0, FRAME_W, FRAME_H);
        canvas.classList.add('is-drawn');
      } catch (e) {
        console.warn('[worlds] 미리보기 실패', e);
      }
    });
  };

  const card = (w: WorldSummary, index: number) => {
    const c = el('article', `ws-card${w.corrupt || w.legacy ? ' is-corrupt' : ''}`, list);
    c.setAttribute('role', 'listitem');
    c.dataset.id = w.id;
    c.style.setProperty('--i', String(index));
    const portrait = el('div', 'ws-portrait', c);
    const canvas = el('canvas', 'ws-avatar', portrait);
    canvas.width = FRAME_W;
    canvas.height = FRAME_H;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', w.latest?.heroName ? `${w.latest.heroName}의 모습` : '아직 모습이 없다');
    if (!w.latest || !content.avatar) el('span', 'ws-avatar-empty', portrait, '?');
    drawAvatar(canvas, w);

    const info = el('div', 'ws-info', c);
    if (renaming === w.id) {
      const form = el('form', 'ws-rename', info);
      const input = el('input', 'ws-rename-input', form);
      input.value = w.name;
      input.maxLength = WORLD_NAME_MAX * 2;
      input.setAttribute('aria-label', '새 월드 이름');
      const err = el('span', 'ws-rename-err', form);
      btn(form, 'is-small', '확인', () => form.requestSubmit());
      btn(form, 'is-small is-ghost', '취소', () => ((renaming = null), draw(w.id)));
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        void guard(async () => {
          try {
            await service.renameWorld(w.id, input.value);
          } catch (e) {
            err.textContent = errorText(e);
            uiSound('deny');
            input.focus();
            return;
          }
          renaming = null;
          say('이름을 바꿨어.', 'ok');
          uiSound('select');
          await refresh(w.id);
        });
      });
      input.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Escape') {
          ev.preventDefault();
          renaming = null;
          draw(w.id);
        }
      });
      queueMicrotask(() => (input.focus(), input.select()));
    } else el('h3', 'ws-name', info, w.name);
    const hero = w.latest?.heroName;
    el('p', 'ws-hero', info, w.legacy ? '옛 버전 저장 — 이어할 수 없어(내보내기만 돼)' : w.corrupt ? '저장을 읽을 수 없어(손상)' : !w.latest ? '아직 저장 없음 · 처음부터 시작' : (hero ? `주인공 ${hero}` : '주인공 이름은 아직'));
    const meta = el('p', 'ws-meta', info);
    if (w.latest) el('span', '', meta, formatSavedAt(w.latest));
    el('span', '', meta, `플레이 ${formatPlayTime(w.playMs)}`);
    el('span', '', meta, `마지막 ${formatWhen(w.lastPlayedAt)}`);

    const acts = el('div', 'ws-acts', c);
    acts.dataset.navRow = '';
    const play = btn(acts, 'is-primary', w.latest ? '이어하기' : '시작하기', () => {
      uiSound('start');
      deps.play({ id: w.id, name: w.name }, w.latest ? 'continue' : 'new');
    });
    play.disabled = w.corrupt || w.legacy;
    play.dataset.primary = '';
    btn(acts, '', '이름 바꾸기', () => {
      renaming = w.id;
      uiSound('tick');
      draw();
    });
    btn(acts, '', '내보내기', () =>
      void guard(async () => {
        const text = await service.exportWorld(w.id);
        const name = worldFileName(w.name);
        downloadText(name, text);
        say(`${name} 파일로 내보냈어.`, 'ok');
        uiSound('select');
      }),
    );
    btn(acts, 'is-danger', '삭제', () => confirmDelete(w));

  };

  const draw = (focusId?: string, focusSel = '[data-primary]') => {
    const active = document.activeElement;
    const keep = !focusId && active instanceof HTMLElement && list.contains(active) ? active.textContent : null;
    const keepCard = !focusId && active instanceof HTMLElement ? active.closest<HTMLElement>('.ws-card')?.dataset.id : undefined;
    list.replaceChildren();
    if (worlds.length === 0) {
      const empty = el('div', 'ws-empty', list);
      el('p', '', empty, '아직 월드가 없어. 새 월드로 시작하거나 내보낸 파일을 가져와.');
      btn(empty, 'is-primary', '새 월드로 시작', () => void newWorld()).dataset.primary = '';
    }
    worlds.forEach((w, i) => card(w, i));
    const id = focusId ?? keepCard;
    const target = id ? list.querySelector<HTMLElement>(`.ws-card[data-id="${CSS.escape(id)}"]`) : null;
    if (renaming) return;
    if (target) {
      const same = keep ? [...target.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === keep && !b.disabled) : null;
      (same ?? target.querySelector<HTMLElement>(`${focusSel}:not(:disabled)`) ?? target.querySelector<HTMLElement>('button:not(:disabled)'))?.focus();
    } else if (!list.contains(document.activeElement)) list.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
  };

  const refresh = async (focusId?: string) => {
    try {
      worlds = await service.listWorlds();
    } catch (e) {
      say(errorText(e), 'error');
    }
    draw(focusId);
  };

  const newWorld = () =>
    guard(async () => {
      const world = await service.createWorld();
      uiSound('start');
      deps.play(world, 'new');
    });

  const importFile = (f: File) =>
    guard(async () => {
      if (f.size > MAX_WORLD_BYTES) throw new SaveError('too_large', '파일이 너무 커. 이 게임의 저장 파일이 맞는지 확인해 줘.');
      const r = await service.importWorld(await f.text());
      if (r.notes.length > 0) console.info('[worlds] 가져오며 고친 것:', r.notes);
      say(`‘${r.world.name}’ 월드를 가져왔어.`, 'ok');
      uiSound('select');
      await refresh(r.world.id);
    });

  const confirmDelete = (w: WorldSummary) => {
    uiSound('open');
    const back = document.activeElement as HTMLElement | null;
    confirmBox = el('div', 'ws-confirm-veil', root);
    const box = el('div', 'ws-confirm', confirmBox);
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'ws-confirm-title');
    box.setAttribute('aria-describedby', 'ws-confirm-desc');
    el('h3', '', box, `‘${w.name}’${particle(w.name, '을')} 지울까?`).id = 'ws-confirm-title';
    el('p', '', box, '이 월드의 저장이 사라지고 되돌릴 수 없어. 필요하면 먼저 내보내기로 파일을 받아 둬.').id = 'ws-confirm-desc';
    const acts = el('div', 'ws-confirm-acts', box);
    acts.dataset.navRow = '';
    const close = (focus = true) => {
      confirmBox?.remove();
      confirmBox = null;
      if (focus) back?.focus();
    };
    const cancel = btn(acts, 'is-ghost', '취소', () => (uiSound('back'), close()));
    btn(acts, 'is-danger is-solid', '영구 삭제', () =>
      void guard(async () => {
        close(false);
        await service.deleteWorld(w.id);
        say(`‘${w.name}’${particle(w.name, '을')} 지웠어.`, 'ok');
        uiSound('back');
        const next = worlds[worlds.findIndex((x) => x.id === w.id) + 1] ?? worlds[worlds.findIndex((x) => x.id === w.id) - 1];
        await refresh(next?.id);
      }),
    );
    confirmBox.addEventListener('pointerdown', (e) => {
      if (e.target === confirmBox) close();
    });
    cancel.focus(); // 실수로 Enter를 눌러도 지워지지 않게 취소에 먼저 포커스
  };

  const rows = (): HTMLButtonElement[][] => {
    const scope = confirmBox ?? root;
    return [...scope.querySelectorAll<HTMLElement>('[data-nav-row], .ws-empty, .ws-head-acts')]
      .filter((r) => !confirmBox || confirmBox.contains(r))
      .map((r) => [...r.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)')])
      .filter((r) => r.length > 0);
  };

  return {
    el: root,
    refresh,
    key(e) {
      if (e.target instanceof HTMLInputElement) return false;
      if (e.code === 'Escape') {
        if (confirmBox) {
          confirmBox.remove();
          confirmBox = null;
          uiSound('back');
          draw();
        } else if (renaming) {
          renaming = null;
          draw();
        } else deps.close();
        return true;
      }
      const nav: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
      const d = nav[e.code];
      if (!d) return false;
      const all = rows();
      if (all.length === 0) return true;
      const a = document.activeElement as HTMLButtonElement;
      let r = all.findIndex((row) => row.includes(a));
      let c = r >= 0 ? all[r]!.indexOf(a) : 0;
      if (r < 0) r = 0;
      else if (d[0] !== 0) {
        r = Math.max(0, Math.min(all.length - 1, r + d[0]));
        c = 0;
      } else c = (c + d[1] + all[r]!.length) % all[r]!.length;
      all[r]![c]!.focus();
      all[r]![c]!.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      uiSound('tick');
      return true;
    },
    destroy() {
      root.remove();
    },
  };
}
