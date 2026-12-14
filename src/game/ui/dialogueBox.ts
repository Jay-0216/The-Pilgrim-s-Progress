import type { Command } from '../../sim/core/types';
import { isAction } from '../input/keys';
import { keyName } from '../settings/runtime';
import type { AiStatus, AskResult } from '../../ai/dialogueService';
import { josa } from '../../ai/dialogueService';
import { MAX_INPUT_LENGTH } from '../../ai/inputFilter';
import type { DialogueView } from './view';
import './dialogue.css';
import { assetUrl } from '../assetUrl';
import { speak } from '../audio';

const TYPE_MS = 28;

/** 자유 대화(AI 모드) 연결점. 없으면 L0 전용(입력 칸 비활성). */
export interface FreeTalkPort {
  status(): AiStatus;
  onStatus(listener: (s: AiStatus) => void): () => void;
  ask(npcId: string, text: string): Promise<AskResult>;
  /** 대화가 끝남: 최근 턴 기억을 비운다 */
  end(npcId: string): void;
}

export interface DialogueUi {
  /** 상태를 그린다. 매 프레임 호출해도 내용이 바뀔 때만 다시 만든다. */
  update(view: DialogueView | null, showPrompt: boolean): void;
  toast(message: string): void;
  /** 캔버스 위치·크기에 오버레이를 맞춘다 */
  layout(rect: DOMRect): void;
  destroy(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  parent.appendChild(node);
  return node;
}

/** UI는 상태를 그리고 Command만 만든다. 게임 규칙은 sim에, AI 응답 검증은 src/ai에 있다. */
export function createDialogueUi(playerId: string, send: (command: Command) => void, freeTalk?: FreeTalkPort): DialogueUi {
  const root = el('div', 'ui-root', document.body);
  const prompt = el('div', 'ui-prompt', root);
  prompt.textContent = '[E] 말 걸기';
  const toast = el('div', 'ui-toast', root);
  toast.setAttribute('role', 'status');

  const box = el('div', 'dlg', root);
  box.setAttribute('role', 'dialog');
  const portrait = el('div', 'dlg-portrait', box);
  const face = el('img', 'dlg-face', portrait);
  face.alt = '';
  const body = el('div', 'dlg-body', box);
  const head = el('div', 'dlg-head', body);
  const name = el('div', 'dlg-name', head);
  const close = el('button', 'dlg-close', head);
  close.type = 'button';
  close.textContent = '닫기 Esc';
  const text = el('div', 'dlg-text', body);
  text.setAttribute('aria-hidden', 'true');
  const spoken = el('div', 'dlg-sr', body);
  spoken.setAttribute('aria-live', 'polite');
  const list = el('div', 'dlg-choices', body);
  const more = el('div', 'dlg-more', body);
  more.textContent = '▼ E / Space';
  const input = el('input', 'dlg-input', body);
  input.type = 'text';
  input.maxLength = MAX_INPUT_LENGTH;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', '직접 말하기 (AI 모드 전용)');

  let view: DialogueView | null = null;
  let key = '';
  let selected = 0;
  let typing: number | undefined;
  let toastTimer: number | undefined;
  /** 지금 화면에 쓰는 대사(L0 줄 또는 AI 답) */
  let lineText = '';
  /** AI가 작별 인사(end_talk)를 했다: 다음 진행 입력이 대화를 닫는다 */
  let pendingEnd = false;
  /** 대기 중인 AI 요청 번호. 화면이 바뀌면 늘려서 늦게 온 답을 버린다 */
  let askSeq = 0;
  let waiting = false;

  const stopTyping = () => {
    window.clearInterval(typing);
    typing = undefined;
  };
  const buttons = () => [...list.querySelectorAll('button')];
  const select = (i: number) => {
    const all = buttons();
    if (all.length === 0) return;
    selected = (i + all.length) % all.length;
    all[selected]!.focus();
  };
  const aiReady = () => freeTalk?.status() === 'ready';

  const finishLine = (focusInput = false) => {
    if (!view) return;
    stopTyping();
    text.textContent = lineText;
    text.classList.remove('dlg-thinking');
    list.hidden = pendingEnd;
    more.hidden = !pendingEnd && view.choices.length > 0;
    if (focusInput && aiReady() && !pendingEnd) input.focus();
    else select(0);
  };
  /** 타이핑 중이면 전체 표시만 하고 true */
  const skipTyping = () => {
    if (typing === undefined) return false;
    finishLine(document.activeElement === input);
    return true;
  };
  const typeLine = (line: string, focusInput: boolean) => {
    stopTyping();
    lineText = line;
    list.hidden = true;
    more.hidden = true;
    text.textContent = '';
    text.classList.remove('dlg-thinking');
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return finishLine(focusInput);
    let n = 0;
    typing = window.setInterval(() => {
      n += 1;
      text.textContent = line.slice(0, n);
      // 웅얼거림 목소리(글자마다, 엔진이 너무 촘촘하면 건너뜀)
      if (view) speak(view.npcId, line, n - 1);
      if (n >= line.length) finishLine(focusInput);
    }, TYPE_MS);
  };

  const advance = () => {
    if (!view || waiting || skipTyping()) return;
    if (pendingEnd) return send({ type: 'end_talk', playerId });
    if (view.choices.length > 0) return;
    send({ type: 'advance', playerId, nodeId: view.nodeId, lineIndex: view.lineIndex });
  };
  const choose = (i: number) => {
    if (!view || waiting || pendingEnd || skipTyping()) return;
    const choice = view.choices[i];
    if (choice) send({ type: 'choose', playerId, nodeId: view.nodeId, choiceId: choice.id });
  };

  const renderInput = () => {
    const s = freeTalk?.status() ?? 'off';
    const who = view ? `${view.name}${josa(view.name, '과', '와')}` : '';
    input.disabled = s !== 'ready' || waiting || pendingEnd;
    input.classList.toggle('dlg-input-on', s === 'ready');
    input.placeholder =
      s === 'off'
        ? 'AI 모드를 켜면 직접 말할 수 있어'
        : s === 'checking'
          ? '로컬 AI 연결 확인 중…'
          : s === 'offline'
            ? '로컬 AI에 연결할 수 없어 · 선택지로 이야기해 줘'
            : waiting
              ? '대답을 기다리는 중…'
              : pendingEnd
                ? `이야기가 끝났어 · ${keyName('interact')}로 닫기`
              : `T 또는 클릭: ${who} 직접 이야기하기 (Enter 보내기)`;
  };
  const unsubscribe = freeTalk?.onStatus(renderInput);

  const submit = async () => {
    if (!view || !freeTalk || waiting || !aiReady()) return;
    const { npcId, name: npcName } = view;
    const seq = ++askSeq;
    waiting = true;
    stopTyping();
    list.hidden = true;
    more.hidden = true;
    text.textContent = '…';
    text.classList.add('dlg-thinking');
    renderInput();
    const said = input.value;
    const result = await freeTalk.ask(npcId, said);
    if (seq !== askSeq) return; // 그 사이 화면이 바뀌었거나 대화가 끝났다
    waiting = false;
    if (result.kind === 'blocked') {
      showToast(result.message);
      renderInput();
      finishLine(true);
      return;
    }
    input.value = '';
    if (result.reply.action === 'end_talk') pendingEnd = true;
    renderInput();
    spoken.textContent = `${npcName}: ${result.reply.say}`;
    typeLine(result.reply.say, true);
  };

  const show = (v: DialogueView) => {
    askSeq += 1;
    waiting = false;
    pendingEnd = false;
    selected = 0;
    box.setAttribute('aria-label', `${v.name}${josa(v.name, '과', '와')} 대화`);
    portrait.style.setProperty('--npc', v.color);
    face.src = `assets/${assetUrl(`portraits/${v.npcId}.png`)}`;
    name.textContent = v.name;
    spoken.textContent = `${v.name}: ${v.text}`;
    list.replaceChildren();
    v.choices.forEach((c, i) => {
      const b = el('button', 'dlg-choice', list);
      b.type = 'button';
      b.textContent = `${i + 1}. ${c.text}`;
      b.addEventListener('focus', () => (selected = i));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        choose(i);
      });
    });
    renderInput();
    typeLine(v.text, false);
  };

  const showToast = (message: string) => {
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toast.hidden = true), 1500);
  };

  close.addEventListener('click', (e) => {
    e.stopPropagation();
    send({ type: 'end_talk', playerId });
  });
  box.addEventListener('click', advance);

  // 입력 칸의 키는 여기서 끝낸다: 게임 키(WASD·E·Space)와 Phaser 키 캡처가 글자 입력을 먹지 않게
  const stop = (e: Event) => e.stopPropagation();
  input.addEventListener('click', stop);
  input.addEventListener('keyup', stop);
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return; // 한글 조합 중 Enter는 조합 확정용
    if (e.key === 'Enter') {
      e.preventDefault();
      void submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      input.blur();
      select(0);
    }
  });

  const onKey = (e: KeyboardEvent) => {
    if (!view) return;
    const digit = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
    const confirm = e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space' || isAction(e, 'interact');
    // 닫기 버튼에 포커스가 있으면 버튼 기본 동작을 쓴다
    if (confirm && e.target === close) return;
    if (isAction(e, 'talk') && !input.disabled) {
      e.preventDefault();
      skipTyping();
      input.focus();
      return;
    }
    if (!digit && !confirm && e.code !== 'Escape' && e.code !== 'ArrowUp' && e.code !== 'ArrowDown') return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Escape') send({ type: 'end_talk', playerId });
    else if (e.code === 'ArrowUp') select(selected - 1);
    else if (e.code === 'ArrowDown') select(selected + 1);
    else if (digit) choose(Number(digit[1]) - 1);
    else if (view.choices.length > 0 && !pendingEnd) choose(selected);
    else advance();
  };
  window.addEventListener('keydown', onKey);

  box.hidden = true;
  prompt.hidden = true;
  toast.hidden = true;
  renderInput();
  let rectKey = '';
  let talkingTo: string | null = null;

  return {
    update(next, showPrompt) {
      view = next;
      prompt.hidden = !showPrompt || next !== null;
      box.hidden = next === null;
      if (!next) {
        if (key) {
          stopTyping();
          askSeq += 1;
          waiting = false;
          input.value = '';
          (document.activeElement as HTMLElement | null)?.blur();
        }
        if (talkingTo) freeTalk?.end(talkingTo);
        talkingTo = null;
        key = '';
        return;
      }
      talkingTo = next.npcId;
      const k = `${next.npcId}:${next.nodeId}:${next.lineIndex}`;
      if (k !== key) {
        // 대화가 열릴 때만 지난 안내를 지운다(대화 중 안내 — 입력 차단 등 — 는 남긴다)
        if (!key) toast.hidden = true;
        key = k;
        show(next);
      }
    },
    toast: showToast,
    layout(rect) {
      const k = `${rect.left},${rect.top},${rect.width},${rect.height}`;
      if (k === rectKey) return;
      rectKey = k;
      Object.assign(root.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      // 게임 기준 해상도(640) 대비 배율
      root.style.setProperty('--u', `${rect.width / 640}px`);
    },
    destroy() {
      stopTyping();
      unsubscribe?.();
      window.removeEventListener('keydown', onKey);
      root.remove();
    },
  };
}
