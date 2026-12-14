// 메뉴 소리(Web Audio 합성, 외부 음원 없음). 효과음 음량을 따른다.
// 브라우저 자동재생 정책: 첫 사용자 입력 전에는 AudioContext를 만들지 않는다(그 전 호출은 조용히 무시).
import { volumeOf } from '../settings/runtime';
import { isSessionMuted } from './sessionMute';

let ctx: AudioContext | null = null;
let gestured = false;

function markGesture(): void {
  gestured = true;
  window.removeEventListener('pointerdown', markGesture, true);
  window.removeEventListener('keydown', markGesture, true);
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', markGesture, true);
  window.addEventListener('keydown', markGesture, true);
}

/** 타이틀·메뉴가 같이 쓰는 오디오 컨텍스트. 첫 입력 전이면 null */
export function sharedAudio(): AudioContext | null {
  if (!gestured || isSessionMuted()) return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export type UiSound = 'tick' | 'select' | 'back' | 'open' | 'deny' | 'start';

/** 음 하나: 주파수, 길이(초), 시작 지연, 파형, 크기 */
const NOTES: Record<UiSound, [number, number, number, OscillatorType, number][]> = {
  tick: [[1320, 0.05, 0, 'triangle', 0.18]],
  select: [[880, 0.08, 0, 'triangle', 0.22], [1320, 0.12, 0.05, 'triangle', 0.18]],
  back: [[660, 0.08, 0, 'triangle', 0.18], [440, 0.12, 0.05, 'triangle', 0.14]],
  open: [[523, 0.1, 0, 'sine', 0.2], [784, 0.16, 0.06, 'sine', 0.16]],
  deny: [[220, 0.12, 0, 'square', 0.08], [196, 0.14, 0.07, 'square', 0.07]],
  start: [[392, 0.5, 0, 'sine', 0.2], [587, 0.6, 0.08, 'sine', 0.16], [784, 0.9, 0.16, 'sine', 0.14]],
};

export function uiSound(kind: UiSound): void {
  const vol = volumeOf('sfx');
  if (vol <= 0) return;
  const ac = sharedAudio();
  if (!ac) return;
  const t0 = ac.currentTime + 0.005;
  for (const [freq, dur, delay, type, gain] of NOTES[kind]) {
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const t = t0 + delay;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain * vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
}
