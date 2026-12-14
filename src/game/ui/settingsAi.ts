// 설정 > AI 탭: 로컬 AI 상태·설치·연결, AI 모드 켜기·끄기, 플레이어 API 키(준비 중).
// 데스크탑 앱: 메인 프로세스(electron/localAi)에 설치·연결을 맡기고 진행 상태를 받아 그린다.
// 웹: 자동 설치 없음. 직접 설치 안내 + "연결 확인".
import type { Settings } from '../../settings/settings';
import { desktopLocalAi, type LinkKey, type SetupState, type SpecReport } from '../../ai/desktopBridge';
import { describeSetup, formatBytes } from '../../ai/localStatus';
import { localAiRoute, setWebLocalAiLinked, webLocalAiLinked, webOllamaAdapter, DEFAULT_OLLAMA_MODEL } from '../../ai/config';
import { uiSound } from '../audio/uiSound';
import './settingsAi.css';

type El = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement | null, text?: string) => HTMLElementTagNameMap[K];

export interface AiTabHost {
  el: El;
  panel: HTMLElement;
  getSettings(): Settings;
  save(fn: (s: Settings) => Settings): void;
  /** 탭 전체 다시 그리기(포커스 둘 data-key) */
  redraw(focusKey?: string): void;
  isActive(): boolean;
}

export interface AiTab {
  draw(body: HTMLElement): void;
  /** 확인 창이 열려 있으면 닫고 true(Esc 처리용) */
  closeModal(): boolean;
  /** Tab 순환 범위(확인 창이 열려 있으면 그 안) */
  focusScope(): HTMLElement | null;
  dispose(): void;
}

const MANUAL_URL = 'https://ollama.com/download/windows';
const WEB_LINKS: Record<LinkKey, string> = {
  manual: MANUAL_URL,
  ollamaLicense: 'https://github.com/ollama/ollama/blob/main/LICENSE',
  modelLicense: 'https://ai.google.dev/gemma/docs/gemma_4_license',
  modelCard: 'https://huggingface.co/google/gemma-4-E4B',
};

export function createAiTab(host: AiTabHost): AiTab {
  const { el } = host;
  const bridge = desktopLocalAi();
  const route = localAiRoute();
  let setup: SetupState | null = null;
  let report: SpecReport | null = null;
  let reportFor = '';
  let card: HTMLElement | null = null;
  let modal: HTMLElement | null = null;
  let webCheck: 'idle' | 'checking' | 'ok' | 'fail' = 'idle';
  let disposed = false;

  const offState = bridge?.onState((s) => {
    setup = s;
    if (s.phase === 'ready' || s.phase === 'error') void loadSpecs(true);
    paintCard();
  });
  if (bridge) {
    void bridge.check().then((s) => {
      setup = s;
      void loadSpecs();
      paintCard();
    }).catch(() => {});
  }

  async function loadSpecs(force = false) {
    if (!bridge) return;
    const key = setup ? `${setup.ollamaInstalled}:${setup.modelPresent}` : '';
    if (!force && report && reportFor === key) return;
    try {
      report = await bridge.specs();
      reportFor = key;
      paintCard();
    } catch {
      /* 사양을 못 읽어도 설치는 가능 */
    }
  }

  const link = (parent: HTMLElement, key: LinkKey, text: string) => {
    const a = el('a', 'set-link', parent, text);
    a.href = WEB_LINKS[key];
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    if (bridge) {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        void bridge.open(key);
      });
    }
    return a;
  };

  const button = (parent: HTMLElement, cls: string, text: string, key: string, onClick: () => void) => {
    const b = el('button', cls, parent, text);
    b.type = 'button';
    b.dataset.key = key;
    b.addEventListener('click', onClick);
    return b;
  };

  // ---- 상태 카드(진행 중에는 이것만 다시 그린다) ----

  function paintCard() {
    if (disposed || !card || !card.isConnected || !host.isActive()) return;
    const focused = (document.activeElement as HTMLElement | null)?.dataset.key;
    card.replaceChildren();
    if (bridge) drawDesktopCard(card);
    else drawWebCard(card);
    if (focused) card.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus();
  }

  function drawDesktopCard(c: HTMLElement) {
    const aiOn = host.getSettings().aiMode === 'local';
    const ui = describeSetup(setup, aiOn);
    c.className = `ai-card is-${ui.kind}`;
    const head = el('div', 'ai-head', c);
    el('span', `ai-badge is-${ui.kind}`, head, ui.badge);
    el('strong', 'ai-title', head, ui.title);
    if (ui.step) el('span', 'ai-step', head, `${ui.step.index}/${ui.step.count}`);
    if (ui.detail) el('p', 'ai-detail', c, ui.detail);
    if (ui.kind === 'installing') {
      const bar = el('div', `ai-bar${ui.percent == null ? ' is-indeterminate' : ''}`, c);
      bar.setAttribute('role', 'progressbar');
      bar.setAttribute('aria-label', ui.title);
      if (ui.percent != null) bar.setAttribute('aria-valuenow', String(ui.percent));
      const fill = el('span', 'ai-fill', bar);
      fill.style.width = ui.percent == null ? '' : `${ui.percent}%`;
      if (ui.percent != null) el('span', 'ai-pct', c, `${ui.percent}%`);
    }
    if (setup?.dryRun) el('p', 'ai-note', c, '드라이런: 실제로 내려받거나 설치하지 않는 모의 흐름이야.');

    // 설치된 모델 고르기(내려받지 않음)
    if (setup && setup.running && setup.installedModels.length > 0 && ui.kind !== 'installing') drawModelPicker(c, setup);

    // 사양 점검(설치 전·오류 때)
    if (aiOn && report && (ui.kind === 'needs-install' || ui.kind === 'error')) drawSpecs(c, report);

    const acts = el('div', 'ai-actions', c);
    if (aiOn && ui.action) {
      const blocked = report?.judgement.level === 'block';
      const b = button(acts, 'set-btn ai-primary', ui.action, 'ai:install', () => {
        uiSound('select');
        if (setup && (setup.phase === 'not-installed' || setup.phase === 'no-model' || setup.phase === 'cancelled' || (setup.phase === 'error' && (!setup.ollamaInstalled || !setup.modelPresent)))) openConfirm();
        else void startInstall();
      });
      b.disabled = blocked;
    }
    if (ui.canCancel) {
      button(acts, 'set-btn', '취소', 'ai:cancel', () => {
        uiSound('back');
        void bridge!.cancel();
      });
    }
    if (aiOn && (ui.kind === 'ready' || ui.kind === 'error')) {
      button(acts, 'set-btn', '다시 확인', 'ai:recheck', () => {
        uiSound('tick');
        void bridge!.check().then((s) => {
          setup = s;
          paintCard();
        });
      });
    }
    if (ui.kind === 'error') {
      const manual = el('p', 'ai-manual', c);
      manual.append('직접 설치하려면 ');
      link(manual, 'manual', 'Ollama 공식 다운로드');
      manual.append(`에서 설치한 뒤, 명령 프롬프트에 "ollama pull ${setup?.model ?? DEFAULT_OLLAMA_MODEL}"을 입력하고 "다시 확인"을 눌러 줘.`);
    }
  }

  function drawModelPicker(c: HTMLElement, s: SetupState) {
    const row = el('label', 'ai-model', c);
    el('span', 'ai-model-label', row, '모델');
    const select = el('select', 'ai-select', row);
    select.dataset.key = 'ai:model';
    select.disabled = s.modelSource === 'forced';
    const names = s.installedModels.includes(s.model) ? s.installedModels : [s.model, ...s.installedModels];
    for (const name of names) {
      const o = el('option', '', select, s.installedModels.includes(name) ? name : `${name} (받아야 함)`);
      o.value = name;
      o.selected = name === s.model;
    }
    select.addEventListener('change', () => {
      uiSound('tick');
      select.disabled = true;
      void bridge!.setModel(select.value).then((next) => {
        setup = next;
        paintCard();
      });
    });
    el('span', 'ai-model-hint', c, s.modelSource === 'forced' ? '환경 변수로 지정된 모델이라 바꿀 수 없어.' : '이 PC에 이미 받아 둔 모델 중에서 골라. 고르기만 하고 새로 내려받지는 않아.');
  }

  function drawSpecs(c: HTMLElement, r: SpecReport) {
    const box = el('div', `ai-specs is-${r.judgement.level}`, c);
    el('span', 'ai-specs-title', box, 'PC 사양 점검');
    const list = el('ul', 'ai-spec-list', box);
    for (const item of r.judgement.items) {
      const li = el('li', `ai-spec is-${item.level}`, list);
      el('span', 'ai-spec-icon', li, item.level === 'ok' ? '✓' : item.level === 'info' ? 'i' : item.level === 'warn' ? '!' : '✕');
      el('span', '', li, item.text);
    }
    if (r.judgement.level === 'warn') el('p', 'ai-spec-sum', box, '설치는 할 수 있지만 대답이 느릴 수 있어. 느리면 언제든 AI 모드를 끄면 돼.');
    if (r.judgement.level === 'block') el('p', 'ai-spec-sum', box, '이대로는 설치할 수 없어. 위 문제를 해결한 뒤 다시 확인해 줘.');
  }

  function drawWebCard(c: HTMLElement) {
    const aiOn = host.getSettings().aiMode === 'local';
    const linked = webLocalAiLinked() || route === 'dev-proxy';
    const kind = !aiOn ? 'off' : webCheck === 'ok' ? 'ready' : webCheck === 'fail' ? 'error' : 'needs-install';
    c.className = `ai-card is-${kind}`;
    const head = el('div', 'ai-head', c);
    el('span', `ai-badge is-${kind}`, head, { off: '꺼짐', ready: '준비됨', error: '연결 안 됨', 'needs-install': webCheck === 'checking' ? '확인 중' : linked ? '연결 대기' : '직접 설치' }[kind]);
    el('strong', 'ai-title', head, '자동 설치는 데스크탑 앱에서만 돼');
    el('p', 'ai-detail', c, '웹에서는 Ollama를 직접 설치한 뒤 연결해. 연결을 켜기 전에는 이 PC의 로컬 주소로 아무 요청도 보내지 않아.');
    const steps = el('ol', 'ai-steps', c);
    const s1 = el('li', '', steps);
    link(s1, 'manual', 'Ollama 공식 다운로드');
    s1.append('에서 설치');
    el('li', '', steps, `명령 프롬프트에서 "ollama pull ${DEFAULT_OLLAMA_MODEL}" 입력(약 ${formatBytes(6583656264)})`);
    if (route === 'web-direct') el('li', '', steps, `이 게임 주소(${location.origin})를 Ollama가 받도록 환경 변수 OLLAMA_ORIGINS에 넣고 Ollama 다시 켜기(내 PC에서 연 localhost 주소면 필요 없음)`);
    el('li', '', steps, '아래 "연결 확인"');
    if (webCheck === 'fail') el('p', 'ai-detail is-error', c, '127.0.0.1:11434에서 Ollama나 모델을 찾지 못했어. Ollama가 켜져 있는지, 모델을 받았는지 확인해 줘.');
    if (webCheck === 'ok') el('p', 'ai-detail', c, '연결됐어. NPC에게 말을 걸어 봐.');
    const acts = el('div', 'ai-actions', c);
    if (aiOn) {
      const b = button(acts, 'set-btn ai-primary', webCheck === 'checking' ? '확인 중…' : '연결 확인', 'ai:webcheck', () => {
        uiSound('select');
        webCheck = 'checking';
        if (route === 'web-direct') setWebLocalAiLinked(true);
        paintCard();
        void webOllamaAdapter().probe(AbortSignal.timeout(5_000)).then((ok) => {
          webCheck = ok ? 'ok' : 'fail';
          paintCard();
        });
      });
      b.disabled = webCheck === 'checking';
      if (route === 'web-direct' && webLocalAiLinked()) {
        button(acts, 'set-btn', '연결 끊기', 'ai:webunlink', () => {
          uiSound('back');
          setWebLocalAiLinked(false);
          webCheck = 'idle';
          paintCard();
        });
      }
    }
  }

  // ---- 설치 전 확인 창 ----

  async function startInstall() {
    if (!bridge) return;
    setup = await bridge.install(true);
    paintCard();
  }

  function openConfirm() {
    if (!bridge || modal) return;
    const r = report;
    modal = el('div', 'ai-modal', host.panel);
    const box = el('div', 'ai-modal-box', modal);
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'ai-modal-title');
    const h = el('h3', 'ai-modal-title', box, '로컬 AI를 설치할까?');
    h.id = 'ai-modal-title';
    const dl = el('dl', 'ai-facts', box);
    const fact = (k: string, fill: (dd: HTMLElement) => void) => {
      el('dt', '', dl, k);
      fill(el('dd', '', dl));
    };
    const installerBytes = r?.downloads.installerBytes ?? 0;
    const modelBytes = r?.downloads.modelBytes ?? 0;
    if (installerBytes > 0) {
      fact('설치될 프로그램', (dd) => {
        dd.append(`Ollama ${r?.installer.version ?? ''} (Ollama Inc., 공식 설치 파일 · `);
        link(dd, 'ollamaLicense', 'MIT 라이선스');
        dd.append(')');
      });
    }
    fact('AI 모델', (dd) => {
      dd.append(`${r?.model.label ?? 'Gemma 4 E4B'} (Google · `);
      link(dd, 'modelLicense', r?.model.license ?? 'Apache 2.0');
      dd.append(' · ');
      link(dd, 'modelCard', '모델 카드');
      dd.append(')');
    });
    fact('내려받을 크기', (dd) => {
      const parts = [installerBytes > 0 ? `설치 파일 ${formatBytes(installerBytes)}` : '', modelBytes > 0 ? `모델 ${formatBytes(modelBytes)}` : ''].filter(Boolean);
      dd.textContent = `약 ${formatBytes(installerBytes + modelBytes)}${parts.length > 1 ? ` (${parts.join(' + ')})` : ''}`;
    });
    fact('앞으로 쓰는 공간', (dd) => {
      dd.textContent = `디스크 약 ${formatBytes(r ? r.judgement.needDiskBytes - 2 * 1024 ** 3 - installerBytes : modelBytes)}가 계속 쓰여. 대화하는 동안 메모리를 약 6~8GB 써.`;
    });
    const notes = el('ul', 'ai-notes', box);
    el('li', '', notes, 'Ollama는 게임과 별도 프로그램으로 이 PC에 남고, 작업 표시줄에서 백그라운드로 돌아. Windows를 켤 때 같이 켜질 수 있어.');
    el('li', '', notes, '대화는 전부 이 PC 안에서 처리돼. 대화 내용을 인터넷으로 보내지 않아.');
    el('li', '', notes, '지우려면 Windows 설정 > 앱에서 Ollama를 제거하면 돼(모델은 사용자 폴더의 .ollama에 있어).');
    if (installerBytes > 0) el('li', '', notes, '설치 창이 잠깐 뜰 수 있어. Windows가 확인을 물으면 직접 골라 줘.');
    if (r && r.judgement.level !== 'ok') drawSpecs(box, r);
    const acts = el('div', 'ai-actions', box);
    const cancel = button(acts, 'set-btn', '취소', 'ai:modal-cancel', () => {
      uiSound('back');
      closeModal();
    });
    const ok = button(acts, 'set-btn ai-primary', '동의하고 설치', 'ai:modal-ok', () => {
      uiSound('start');
      closeModal();
      void startInstall();
    });
    ok.disabled = r?.judgement.level === 'block';
    (ok.disabled ? cancel : ok).focus();
  }

  function closeModal(): boolean {
    if (!modal) return false;
    modal.remove();
    modal = null;
    host.panel.querySelector<HTMLElement>('[data-key="ai:install"]')?.focus();
    return true;
  }

  return {
    draw(body) {
      const s = host.getSettings();
      el('p', 'set-intro', body, '로컬 AI는 이 PC에서 돌아가는 모델(Ollama)로 NPC 자유 대화에 답해. 끄면 정해진 대사와 선택지만 쓴다.');
      card = el('div', 'ai-card', body);
      paintCard();

      el('h3', 'set-group', body, 'AI 모드');
      const seg = el('div', 'set-seg', body);
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', 'AI 모드');
      for (const [mode, label] of [['local', '로컬 AI'], ['off', '끔']] as const) {
        const on = s.aiMode === mode;
        const b = el('button', `set-seg-btn${on ? ' is-on' : ''}`, seg, label);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(on));
        b.dataset.key = `ai:${mode}`;
        b.addEventListener('click', () => {
          host.save((x) => ({ ...x, aiMode: mode }));
          uiSound('tick');
          host.redraw(`ai:${mode}`);
        });
      }

      el('h3', 'set-group', body, '내 API 키');
      const row = el('div', 'set-row ai-soon', body);
      const text = el('div', 'set-text', row);
      el('span', 'set-label', text, 'Groq API 키');
      el('span', 'set-desc', text, '내 키로 클라우드 AI를 쓰는 기능. 키는 이 PC에만 저장할 거야.');
      el('span', 'ai-pill', row, '준비 중');
    },
    closeModal,
    focusScope: () => (modal ? modal : null),
    dispose() {
      disposed = true;
      offState?.();
      modal?.remove();
      modal = null;
    },
  };
}
