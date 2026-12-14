/**
 * 길게 눌러 건너뛰기. Esc·Space를 HOLD_MS 동안 누르고 있거나(또는 안내 버튼을 누르고 있으면) 건너뛴다.
 * 실수로 넘기지 않게 짧게 누르면 아무 일도 없다. 처음 볼 때도 쓸 수 있다.
 * 진행 상태 계산은 순수 함수(holdProgress)로 두어 테스트한다.
 */
export const HOLD_MS = 800;
const KEYS = ['Escape', 'Space'];

/** 누르기 시작한 시각(없으면 null)과 지금 시각 → 0~1 진행도 */
export function holdProgress(downAt: number | null, now: number, holdMs = HOLD_MS): number {
  if (downAt === null) return 0;
  return Math.min(1, Math.max(0, (now - downAt) / holdMs));
}

export interface HoldSkip {
  /** 안내를 보이기 시작(연출이 시작된 뒤) */
  show(): void;
  destroy(): void;
}

const RING = 2 * Math.PI * 15;

/** root 안에 "길게 눌러 건너뛰기" 안내와 원형 진행 표시를 만들고, 다 차면 onSkip을 한 번 부른다 */
export function createHoldSkip(root: HTMLElement, onSkip: () => void): HoldSkip {
  const box = document.createElement('button');
  box.type = 'button';
  box.className = 'cine-hold';
  box.setAttribute('aria-label', '길게 눌러 건너뛰기 (Esc 또는 Space)');
  box.innerHTML =
    '<svg viewBox="0 0 36 36" aria-hidden="true"><circle class="cine-hold-bg" cx="18" cy="18" r="15"/>' +
    `<circle class="cine-hold-fg" cx="18" cy="18" r="15" stroke-dasharray="${RING}" stroke-dashoffset="${RING}"/></svg>` +
    '<span>길게 눌러 건너뛰기</span>';
  box.hidden = true;
  root.appendChild(box);
  const fg = box.querySelector('.cine-hold-fg') as SVGCircleElement;

  let downAt: number | null = null;
  let raf = 0;
  let done = false;
  const tick = () => {
    const p = holdProgress(downAt, performance.now());
    fg.style.strokeDashoffset = String(RING * (1 - p));
    box.classList.toggle('cine-hold-active', downAt !== null);
    if (p >= 1 && !done) {
      done = true;
      onSkip();
      return;
    }
    if (downAt !== null) raf = requestAnimationFrame(tick);
  };
  const press = () => {
    if (done || downAt !== null) return;
    downAt = performance.now();
    box.hidden = false;
    raf = requestAnimationFrame(tick);
  };
  const release = () => {
    downAt = null;
    cancelAnimationFrame(raf);
    tick();
  };
  const onDown = (e: KeyboardEvent) => {
    if (!KEYS.includes(e.code)) return;
    e.preventDefault();
    if (!e.repeat) press();
  };
  const onUp = (e: KeyboardEvent) => {
    if (KEYS.includes(e.code)) release();
  };
  window.addEventListener('keydown', onDown, true);
  window.addEventListener('keyup', onUp, true);
  box.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    press();
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel'] as const) box.addEventListener(type, release);
  window.addEventListener('blur', release);

  return {
    show: () => (box.hidden = false),
    destroy: () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
      window.removeEventListener('blur', release);
      box.remove();
    },
  };
}
