// 효과음 레시피(Web Audio 합성). 이름 → (합성기, 출력, 시작 시각, 옵션) → 끝 시각.
// 표(table.ts)가 키와 레시피를 잇는다. 같은 효과음이 매번 똑같이 들리지 않게 variant·호출 횟수로 높이·밝기를 조금씩 흔든다.
import type { PlayOptions } from '../types';
import { filter, noiseSrc, osc, rng, type Synth } from './core';

export type SfxRecipe = (s: Synth, out: AudioNode, t: number, o: PlayOptions, n: number) => number;

const semis = (p = 0) => Math.pow(2, p / 12);

/** 감쇠 이득 노드(0에서 시작 → peak → 0) */
function shape(s: Synth, peak: number, t: number, attack: number, decay: number): GainNode {
  const g = s.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return g;
}

/** 걸러 낸 노이즈 한 덩어리 */
function burst(s: Synth, out: AudioNode, t: number, o: { kind?: 'white' | 'brown' | 'pink'; type: BiquadFilterType; freq: number; q?: number; to?: number; peak: number; attack: number; decay: number; seed?: number }): number {
  const dur = o.attack + o.decay + 0.02;
  const n = noiseSrc(s, o.kind ?? 'white', t, dur, o.seed ?? t * 17);
  const f = filter(s, o.type, o.freq, o.q ?? 0.8);
  if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + dur);
  n.connect(f).connect(shape(s, o.peak, t, o.attack, o.decay)).connect(out);
  return t + dur;
}

/** 높이가 미끄러지는 톤 */
function tone(s: Synth, out: AudioNode, t: number, o: { type?: OscillatorType; f: number; to?: number; peak: number; attack: number; decay: number; glide?: number }): number {
  const dur = o.attack + o.decay + 0.02;
  const x = osc(s, o.type ?? 'sine', o.f, t, dur);
  if (o.to) x.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide ?? dur));
  x.connect(shape(s, o.peak, t, o.attack, o.decay)).connect(out);
  return t + dur;
}

/** 금속성 울림(비정수배 부분음) */
function metal(s: Synth, out: AudioNode, t: number, f: number, peak: number, decay: number, ratios = [1, 2.76, 5.4, 8.93]): number {
  ratios.forEach((r, i) => tone(s, out, t, { f: f * r, peak: peak / (i + 1), attack: 0.002, decay: decay / (1 + i * 0.6) }));
  return t + decay + 0.05;
}

function step(base: number, kind: 'grass' | 'dirt' | 'wood' | 'sand' | 'stone'): SfxRecipe {
  return (s, out, t, o, n) => {
    const r = rng(n * 31 + 7);
    const p = semis(o.pitch) * (0.9 + r() * 0.2) * (n % 2 ? 1.04 : 0.97);
    const v = o.volume ?? 1;
    switch (kind) {
      case 'grass':
        burst(s, out, t, { type: 'bandpass', freq: base * p, q: 0.9, peak: 0.35 * v, attack: 0.012, decay: 0.09, seed: n });
        return burst(s, out, t + 0.03, { type: 'highpass', freq: 4200 * p, peak: 0.12 * v, attack: 0.01, decay: 0.06, seed: n + 3 });
      case 'dirt':
        tone(s, out, t, { f: 110 * p, to: 70, peak: 0.25 * v, attack: 0.004, decay: 0.07 });
        return burst(s, out, t, { type: 'bandpass', freq: base * p, q: 1.1, peak: 0.3 * v, attack: 0.006, decay: 0.08, seed: n });
      case 'wood':
        tone(s, out, t, { type: 'triangle', f: 190 * p, to: 140, peak: 0.32 * v, attack: 0.002, decay: 0.09 });
        return burst(s, out, t, { type: 'bandpass', freq: base * p, q: 3, peak: 0.25 * v, attack: 0.002, decay: 0.05, seed: n });
      case 'sand':
        return burst(s, out, t, { kind: 'pink', type: 'lowpass', freq: base * p, peak: 0.3 * v, attack: 0.03, decay: 0.13, seed: n });
      case 'stone':
        tone(s, out, t, { f: 150 * p, to: 100, peak: 0.18 * v, attack: 0.002, decay: 0.05 });
        return burst(s, out, t, { type: 'highpass', freq: base * p, peak: 0.28 * v, attack: 0.002, decay: 0.04, seed: n });
    }
  };
}

/** 두세 음짜리 짧은 UI 음(나무 실로폰 느낌) */
function blips(notes: number[], gap: number, peak: number, type: OscillatorType = 'triangle', decay = 0.12): SfxRecipe {
  return (s, out, t, o) => {
    let end = t;
    notes.forEach((m, i) => {
      const f = 440 * Math.pow(2, (m - 69) / 12) * semis(o.pitch);
      end = tone(s, out, t + i * gap, { type, f, peak: peak * (o.volume ?? 1), attack: 0.004, decay });
      tone(s, out, t + i * gap, { type: 'sine', f: f * 4, peak: peak * 0.12 * (o.volume ?? 1), attack: 0.002, decay: decay * 0.4 });
    });
    return end;
  };
}

export const SFX: Record<string, SfxRecipe> = {
  // ---- 걸음
  step_grass: step(2600, 'grass'),
  step_dirt: step(900, 'dirt'),
  step_wood: step(700, 'wood'),
  step_sand: step(1700, 'sand'),
  step_stone: step(3200, 'stone'),

  // ---- 문·상호작용
  door: (s, out, t) => {
    // 삐걱(낮은 톱니파를 떨며) → 딸깍 → 닫히는 쿵
    const c = osc(s, 'sawtooth', 95, t, 0.4);
    c.frequency.linearRampToValueAtTime(150, t + 0.3);
    const lfo = osc(s, 'square', 28, t, 0.4);
    const lg = s.ctx.createGain();
    lg.gain.value = 18;
    lfo.connect(lg).connect(c.frequency);
    const bp = filter(s, 'bandpass', 900, 4);
    c.connect(bp).connect(shape(s, 0.18, t, 0.05, 0.32)).connect(out);
    metal(s, out, t + 0.33, 1800, 0.08, 0.08);
    tone(s, out, t + 0.38, { f: 90, to: 55, peak: 0.45, attack: 0.003, decay: 0.18 });
    return burst(s, out, t + 0.38, { kind: 'brown', type: 'lowpass', freq: 500, peak: 0.4, attack: 0.003, decay: 0.15 });
  },
  sit: (s, out, t) => {
    burst(s, out, t, { type: 'bandpass', freq: 1500, to: 700, peak: 0.25, attack: 0.05, decay: 0.15 });
    return tone(s, out, t + 0.12, { type: 'triangle', f: 160, to: 120, peak: 0.25, attack: 0.003, decay: 0.12 });
  },
  stand: (s, out, t) => burst(s, out, t, { type: 'bandpass', freq: 800, to: 1800, peak: 0.22, attack: 0.04, decay: 0.16 }),
  fire_crackle: (s, out, t, _o, n) => {
    const r = rng(n * 13 + 5);
    let end = t;
    for (let i = 0; i < 6; i++) end = burst(s, out, t + r() * 0.5, { type: 'highpass', freq: 2000 + r() * 3000, peak: 0.25 + r() * 0.3, attack: 0.001, decay: 0.01 + r() * 0.03, seed: n + i });
    return end;
  },
  fire_hot: (s, out, t, o, n) => {
    SFX.fire_crackle!(s, out, t, o, n);
    return burst(s, out, t, { type: 'highpass', freq: 3500, peak: 0.25, attack: 0.02, decay: 0.5 });
  },
  fountain_splash: (s, out, t, _o, n) => {
    const r = rng(n * 19 + 1);
    burst(s, out, t, { type: 'bandpass', freq: 2500, to: 700, q: 0.6, peak: 0.45, attack: 0.01, decay: 0.35 });
    let end = t;
    for (let i = 0; i < 5; i++) end = tone(s, out, t + 0.1 + r() * 0.35, { f: 1200 + r() * 1500, to: 2500 + r() * 1500, peak: 0.08, attack: 0.002, decay: 0.05, glide: 0.04 });
    return Math.max(end, t + 0.4);
  },

  // ---- UI
  ui_move: blips([84], 0, 0.1, 'triangle', 0.05),
  ui_confirm: blips([79, 86], 0.06, 0.16),
  ui_cancel: blips([74, 67], 0.06, 0.13),
  ui_deny: (s, out, t) => {
    tone(s, out, t, { type: 'square', f: 140, peak: 0.08, attack: 0.005, decay: 0.12 });
    return tone(s, out, t + 0.1, { type: 'square', f: 120, peak: 0.08, attack: 0.005, decay: 0.15 });
  },
  menu_open: blips([72, 76, 79], 0.045, 0.13),
  menu_close: blips([79, 74], 0.05, 0.11),
  bag_open: (s, out, t) => {
    // 천 가방 부스럭 + 단추 딸깍
    burst(s, out, t, { type: 'bandpass', freq: 1200, to: 2600, q: 0.8, peak: 0.3, attack: 0.04, decay: 0.16 });
    return blips([76, 83], 0.05, 0.1)(s, out, t + 0.12, {}, 0);
  },
  bag_close: (s, out, t) => {
    burst(s, out, t, { type: 'bandpass', freq: 2400, to: 1000, q: 0.8, peak: 0.28, attack: 0.03, decay: 0.14 });
    return tone(s, out, t + 0.12, { type: 'triangle', f: 180, peak: 0.2, attack: 0.002, decay: 0.08 });
  },
  dialogue_next: (s, out, t, o) => tone(s, out, t, { type: 'triangle', f: 1046 * semis(o.pitch), to: 880, peak: 0.09 * (o.volume ?? 1), attack: 0.002, decay: 0.05 }),

  // ---- 농사
  hoe: (s, out, t, _o, n) => {
    tone(s, out, t, { f: 120, to: 60, peak: 0.5, attack: 0.002, decay: 0.14 });
    burst(s, out, t, { kind: 'brown', type: 'lowpass', freq: 700, peak: 0.6, attack: 0.002, decay: 0.12, seed: n });
    return burst(s, out, t + 0.05, { type: 'bandpass', freq: 1800, peak: 0.2, attack: 0.01, decay: 0.15, seed: n + 1 });
  },
  water: (s, out, t, _o, n) => {
    // 물뿌리개: 졸졸 흐르는 고음 노이즈를 빠르게 떨고, 방울 몇 개
    const dur = 0.75;
    const src = noiseSrc(s, 'white', t, dur, n);
    const bp = filter(s, 'bandpass', 3200, 1.4);
    const g = shape(s, 0.3, t, 0.08, dur - 0.1);
    const trem = osc(s, 'sine', 17, t, dur);
    const tg = s.ctx.createGain();
    tg.gain.value = 600;
    trem.connect(tg).connect(bp.frequency);
    src.connect(bp).connect(g).connect(out);
    const r = rng(n + 11);
    for (let i = 0; i < 6; i++) tone(s, out, t + 0.1 + r() * 0.6, { f: 1500 + r() * 1200, to: 2600 + r() * 800, peak: 0.06, attack: 0.002, decay: 0.04, glide: 0.03 });
    return t + dur;
  },
  plant: (s, out, t) => {
    burst(s, out, t, { kind: 'brown', type: 'lowpass', freq: 500, peak: 0.35, attack: 0.005, decay: 0.08 });
    return burst(s, out, t + 0.1, { kind: 'brown', type: 'lowpass', freq: 450, peak: 0.3, attack: 0.005, decay: 0.08 });
  },
  harvest: (s, out, t) => {
    // 뽑는 "뽁" + 잎 부스럭 + 반짝 화음
    tone(s, out, t, { f: 320, to: 900, peak: 0.35, attack: 0.003, decay: 0.09, glide: 0.06 });
    burst(s, out, t, { type: 'bandpass', freq: 2200, peak: 0.2, attack: 0.01, decay: 0.12 });
    return blips([84, 88, 91], 0.06, 0.1, 'sine', 0.25)(s, out, t + 0.1, {}, 0);
  },

  // ---- 채집·제작
  mine_rock: (s, out, t, o, n) => {
    // 곡괭이가 바위를 때리는 "깡": 짧은 금속음 + 돌 부서지는 잡음
    metal(s, out, t, 1650 * semis(o.pitch), 0.22, 0.18, [1, 2.1, 3.7]);
    tone(s, out, t, { f: 180, to: 90, peak: 0.35, attack: 0.002, decay: 0.08 });
    return burst(s, out, t + 0.01, { type: 'bandpass', freq: 2600, q: 0.9, peak: 0.4, attack: 0.002, decay: 0.16, seed: n });
  },
  chop_wood: (s, out, t, o, n) => {
    // 도끼가 나무에 박히는 "턱": 낮은 통 울림 + 나무 결 잡음
    tone(s, out, t, { type: 'triangle', f: 210 * semis(o.pitch), to: 120, peak: 0.5, attack: 0.002, decay: 0.12 });
    burst(s, out, t, { kind: 'pink', type: 'bandpass', freq: 900, q: 1.2, peak: 0.45, attack: 0.002, decay: 0.1, seed: n });
    return burst(s, out, t + 0.04, { type: 'highpass', freq: 3000, peak: 0.12, attack: 0.005, decay: 0.08, seed: n + 3 });
  },
  tree_shake: (s, out, t, _o, n) => {
    // 잎 부스럭(떨리는 고음 잡음)
    let end = t;
    for (let i = 0; i < 4; i++) end = burst(s, out, t + i * 0.07, { type: 'bandpass', freq: 3400 + i * 300, q: 0.8, peak: 0.18, attack: 0.01, decay: 0.09, seed: n + i });
    return end;
  },
  gather_spent: (s, out, t) => metal(s, out, t, 1200, 0.1, 0.1, [1, 2.4]),
  tool_break: (s, out, t, _o, n) => {
    // 뚝 부러짐 + 쇠붙이 떨어지는 소리
    burst(s, out, t, { type: 'highpass', freq: 1800, peak: 0.5, attack: 0.001, decay: 0.05, seed: n });
    tone(s, out, t, { type: 'square', f: 420, to: 140, peak: 0.12, attack: 0.001, decay: 0.12 });
    metal(s, out, t + 0.18, 900, 0.14, 0.3, [1, 2.76, 5.4]);
    return metal(s, out, t + 0.32, 1100, 0.08, 0.25, [1, 2.76, 5.4]);
  },
  craft: (s, out, t, _o, n) => {
    // 뚝딱뚝딱 망치 두 번 + 완성 반짝 화음
    tone(s, out, t, { f: 260, to: 140, peak: 0.35, attack: 0.002, decay: 0.07 });
    burst(s, out, t, { kind: 'pink', type: 'bandpass', freq: 1200, peak: 0.25, attack: 0.002, decay: 0.06, seed: n });
    tone(s, out, t + 0.16, { f: 300, to: 160, peak: 0.35, attack: 0.002, decay: 0.07 });
    burst(s, out, t + 0.16, { kind: 'pink', type: 'bandpass', freq: 1400, peak: 0.25, attack: 0.002, decay: 0.06, seed: n + 1 });
    return blips([79, 84, 88, 91], 0.06, 0.1, 'triangle', 0.25)(s, out, t + 0.34, {}, 0);
  },
  learn_recipe: blips([72, 76, 79, 84], 0.08, 0.1, 'sine', 0.3),

  // ---- 상점
  coin_buy: (s, out, t) => {
    metal(s, out, t, 2100, 0.16, 0.25, [1, 1.52, 2.43]);
    metal(s, out, t + 0.09, 2350, 0.13, 0.25, [1, 1.52, 2.43]);
    return burst(s, out, t, { type: 'highpass', freq: 5000, peak: 0.08, attack: 0.002, decay: 0.08 }) + 0.2;
  },
  coin_sell: (s, out, t) => {
    let end = t;
    [2000, 2400, 2800].forEach((f, i) => (end = metal(s, out, t + i * 0.08, f, 0.14, 0.3, [1, 1.52, 2.43])));
    blips([88, 91, 96], 0.07, 0.08, 'sine', 0.3)(s, out, t + 0.22, {}, 0);
    return end + 0.3;
  },

  // ---- 전투
  slash: (s, out, t, o, n) => {
    const combo = o.variant ?? 1;
    const p = semis(o.pitch) * (0.95 + rng(n + 3)() * 0.1);
    burst(s, out, t, { type: 'bandpass', freq: 700 * p * (1 + combo * 0.25), to: 3800 * p, q: 1.2, peak: 0.95 + combo * 0.1, attack: 0.02, decay: 0.12 + combo * 0.02, seed: n });
    return tone(s, out, t + 0.02, { type: 'sine', f: 2400 * p, peak: 0.07, attack: 0.002, decay: 0.15 });
  },
  hit: (s, out, t, o, n) => {
    const heavy = (o.variant ?? 0) > 0;
    tone(s, out, t, { f: heavy ? 150 : 190, to: 55, peak: heavy ? 0.7 : 0.55, attack: 0.002, decay: heavy ? 0.22 : 0.14 });
    burst(s, out, t, { type: 'lowpass', freq: heavy ? 1800 : 2600, peak: heavy ? 0.6 : 0.45, attack: 0.001, decay: 0.08, seed: n });
    return burst(s, out, t + 0.01, { kind: 'pink', type: 'bandpass', freq: 600, q: 2, peak: 0.25, attack: 0.005, decay: 0.12, seed: n + 2 });
  },
  hurt: (s, out, t, o) => {
    const v = o.volume ?? 1;
    tone(s, out, t, { f: 110, to: 50, peak: 0.6 * v, attack: 0.002, decay: 0.2 });
    burst(s, out, t, { kind: 'brown', type: 'lowpass', freq: 900, peak: 0.6 * v, attack: 0.002, decay: 0.15 });
    // 불협 두 음
    tone(s, out, t + 0.02, { type: 'square', f: 233, peak: 0.06 * v, attack: 0.005, decay: 0.2 });
    return tone(s, out, t + 0.02, { type: 'square', f: 247, peak: 0.06 * v, attack: 0.005, decay: 0.2 });
  },
  roll: (s, out, t) => {
    burst(s, out, t, { type: 'bandpass', freq: 500, to: 1600, q: 0.7, peak: 0.35, attack: 0.05, decay: 0.2 });
    return tone(s, out, t + 0.18, { f: 100, to: 65, peak: 0.3, attack: 0.003, decay: 0.12 });
  },
  whoosh: (s, out, t, o) => burst(s, out, t, { type: 'bandpass', freq: 400 * semis(o.pitch), to: 2200 * semis(o.pitch), q: 1, peak: 0.55, attack: 0.04, decay: 0.15 }),
  dodge_perfect: (s, out, t) => {
    burst(s, out, t, { type: 'bandpass', freq: 600, to: 5000, q: 1.5, peak: 0.3, attack: 0.05, decay: 0.25 });
    return blips([91, 98, 103], 0.04, 0.09, 'sine', 0.5)(s, out, t + 0.05, {}, 0);
  },
  counter: (s, out, t) => {
    // 쨍! 막아 치는 금속음 + 반짝
    metal(s, out, t, 1250, 0.4, 0.9);
    burst(s, out, t, { type: 'highpass', freq: 3000, peak: 0.4, attack: 0.001, decay: 0.06 });
    return blips([96, 103], 0.05, 0.08, 'sine', 0.4)(s, out, t + 0.06, {}, 0) + 0.3;
  },
  telegraph: (s, out, t, o) => {
    // 올라가는 경고음(떨림) + 낮은 으르렁
    const x = osc(s, 'triangle', 330, t, 0.42);
    x.frequency.exponentialRampToValueAtTime(620, t + 0.35);
    const trem = osc(s, 'square', 16, t, 0.42);
    const tg = s.ctx.createGain();
    tg.gain.value = 0.5;
    const g = shape(s, 0.13 * (o.volume ?? 1), t, 0.03, 0.38);
    trem.connect(tg).connect(g.gain);
    x.connect(g).connect(out);
    return burst(s, out, t, { kind: 'brown', type: 'lowpass', freq: 300, peak: 0.2, attack: 0.08, decay: 0.3 });
  },
  monster_die: (s, out, t) => {
    tone(s, out, t, { type: 'sawtooth', f: 420, to: 60, peak: 0.18, attack: 0.01, decay: 0.55 });
    burst(s, out, t + 0.05, { type: 'bandpass', freq: 1500, to: 300, peak: 0.35, attack: 0.05, decay: 0.5 });
    return blips([79, 76, 72], 0.07, 0.06, 'sine', 0.3)(s, out, t + 0.2, {}, 0);
  },
  player_down: (s, out, t) => {
    tone(s, out, t, { f: 90, to: 35, peak: 0.7, attack: 0.002, decay: 0.5 });
    burst(s, out, t, { kind: 'brown', type: 'lowpass', freq: 600, peak: 0.7, attack: 0.002, decay: 0.4 });
    return blips([67, 63, 60, 55], 0.18, 0.12, 'triangle', 0.5)(s, out, t + 0.3, {}, 0);
  },
  boss_roar: (s, out, t) => {
    const dur = 1.6;
    for (const f of [55, 82, 58]) {
      const x = osc(s, 'sawtooth', f, t, dur);
      x.frequency.linearRampToValueAtTime(f * 0.8, t + dur);
      const lfo = osc(s, 'sine', 7, t, dur);
      const lg = s.ctx.createGain();
      lg.gain.value = f * 0.06;
      lfo.connect(lg).connect(x.frequency);
      const lp = filter(s, 'lowpass', 900, 2);
      x.connect(lp).connect(shape(s, 0.22, t, 0.25, dur - 0.3)).connect(out);
    }
    return burst(s, out, t, { kind: 'pink', type: 'bandpass', freq: 700, q: 0.8, peak: 0.5, attack: 0.2, decay: dur - 0.2 });
  },
  eat: (s, out, t, _o, n) => {
    burst(s, out, t, { type: 'bandpass', freq: 1800, q: 1.5, peak: 0.3, attack: 0.005, decay: 0.06, seed: n });
    burst(s, out, t + 0.16, { type: 'bandpass', freq: 1500, q: 1.5, peak: 0.28, attack: 0.005, decay: 0.06, seed: n + 1 });
    return blips([79, 84], 0.07, 0.07, 'sine', 0.2)(s, out, t + 0.3, {}, 0);
  },

  // ---- 낚시
  fish_cast: (s, out, t, o) => {
    // 휙(줄 풀리는 바람) + 릴 딸깍
    burst(s, out, t, { type: 'bandpass', freq: 900, to: 2600, q: 1.2, peak: 0.28 * (o.volume ?? 1), attack: 0.02, decay: 0.22 });
    for (let i = 0; i < 4; i++) tone(s, out, t + 0.03 + i * 0.035, { type: 'square', f: 2400, peak: 0.03, attack: 0.001, decay: 0.012 });
    return t + 0.3;
  },
  fish_plop: (s, out, t, o) => {
    // 퐁: 아래로 미끄러지는 짧은 사인 + 물 튐
    tone(s, out, t, { f: 520 * semis(o.pitch), to: 180, peak: 0.3 * (o.volume ?? 1), attack: 0.003, decay: 0.12, glide: 0.08 });
    return burst(s, out, t, { type: 'highpass', freq: 3200, peak: 0.08, attack: 0.002, decay: 0.05 });
  },
  fish_nibble: (s, out, t, _o, n) => {
    // 쿡쿡: 아주 작은 퐁 두 번
    const p = 1 + (n % 3) * 0.04;
    tone(s, out, t, { f: 700 * p, to: 380, peak: 0.16, attack: 0.002, decay: 0.05, glide: 0.04 });
    return tone(s, out, t + 0.09, { f: 640 * p, to: 360, peak: 0.12, attack: 0.002, decay: 0.05, glide: 0.04 });
  },
  fish_bite: (s, out, t, o) => {
    // 풍덩!: 낮은 퐁 + 물보라 노이즈
    const v = o.volume ?? 1;
    tone(s, out, t, { f: 260, to: 70, peak: 0.55 * v, attack: 0.004, decay: 0.25, glide: 0.18 });
    burst(s, out, t, { type: 'lowpass', freq: 2600, to: 700, peak: 0.5 * v, attack: 0.005, decay: 0.35 });
    return burst(s, out, t + 0.05, { type: 'highpass', freq: 4000, peak: 0.18 * v, attack: 0.01, decay: 0.25, seed: 9 });
  },
  fish_catch: (s, out, t) => {
    // 물 튐 + 올라가는 실로폰 팡파르
    burst(s, out, t, { type: 'bandpass', freq: 1800, q: 0.8, peak: 0.3, attack: 0.005, decay: 0.18 });
    return blips([72, 76, 79, 84], 0.075, 0.13, 'triangle', 0.22)(s, out, t + 0.08, {}, 0) + 0.1;
  },
  fish_escape: (s, out, t) => {
    // 촤르륵 + 내려가는 두 음
    burst(s, out, t, { type: 'bandpass', freq: 2200, to: 600, q: 1, peak: 0.25, attack: 0.01, decay: 0.3 });
    return blips([67, 62], 0.12, 0.08, 'sine', 0.22)(s, out, t + 0.12, {}, 0);
  },
  cook: (s, out, t, _o, n) => {
    // 지글지글: 짧은 고역 노이즈 여러 번
    let end = t;
    for (let i = 0; i < 6; i++) end = burst(s, out, t + i * 0.07, { type: 'highpass', freq: 3500 + (i % 3) * 600, peak: 0.12, attack: 0.004, decay: 0.06, seed: n * 7 + i });
    return end;
  },

  // ---- 컷신 연출(습격 장면, src/game/story/storyStage.ts)
  story_flick: (s, out, t) => {
    // 툭: 손가락 튕기는 작고 마른 소리
    tone(s, out, t, { type: 'triangle', f: 1400, to: 600, peak: 0.25, attack: 0.001, decay: 0.05 });
    return burst(s, out, t, { type: 'bandpass', freq: 3200, q: 2, peak: 0.3, attack: 0.001, decay: 0.04 });
  },
  story_boom: (s, out, t, o) => {
    // 쾅!: 낮은 쿵 + 터지는 노이즈 + 짧은 금속 울림
    const v = o.volume ?? 1;
    const p = semis(o.pitch);
    tone(s, out, t, { f: 120 * p, to: 38, peak: 0.85 * v, attack: 0.002, decay: 0.45, glide: 0.3 });
    burst(s, out, t, { kind: 'brown', type: 'lowpass', freq: 900 * p, to: 200, peak: 0.9 * v, attack: 0.002, decay: 0.5 });
    burst(s, out, t, { type: 'highpass', freq: 2500, peak: 0.35 * v, attack: 0.001, decay: 0.08, seed: 5 });
    return metal(s, out, t + 0.01, 520 * p, 0.12 * v, 0.4, [1, 2.3, 3.9]);
  },
  story_twinkle: (s, out, t) => {
    // 띵~: 맑은 종소리 + 반짝이는 고음
    metal(s, out, t, 1568, 0.22, 1.4, [1, 2, 3.01, 4.2]);
    return blips([100, 107], 0.09, 0.06, 'sine', 0.6)(s, out, t + 0.05, {}, 0) + 0.6;
  },
  story_fall: (s, out, t) => tone(s, out, t, { type: 'sine', f: 1900, to: 300, peak: 0.16, attack: 0.05, decay: 0.75, glide: 0.8 }),
  story_poof: (s, out, t, o, n) => {
    // 그림자 연기: 낮게 훅 + 바람
    tone(s, out, t, { type: 'sawtooth', f: 90 * semis(o.pitch), to: 50, peak: 0.12, attack: 0.03, decay: 0.35 });
    return burst(s, out, t, { kind: 'pink', type: 'bandpass', freq: 500 * semis(o.pitch), to: 1600, q: 0.8, peak: 0.45, attack: 0.06, decay: 0.4, seed: n });
  },

  // ---- 날씨(날씨 시스템이 생기면 쓴다)
  thunder: (s, out, t, o, n) => {
    const v = o.volume ?? 1;
    burst(s, out, t, { type: 'highpass', freq: 1200, peak: 0.5 * v, attack: 0.002, decay: 0.25, seed: n });
    burst(s, out, t + 0.05, { kind: 'brown', type: 'lowpass', freq: 400, to: 120, peak: 0.9 * v, attack: 0.08, decay: 3, seed: n + 1 });
    return burst(s, out, t + 0.4, { kind: 'brown', type: 'lowpass', freq: 200, peak: 0.6 * v, attack: 0.3, decay: 2.5, seed: n + 2 });
  },
};
