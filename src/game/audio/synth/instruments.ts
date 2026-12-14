// 배경 음악 악기 합성. 어쿠스틱(기타·피아노·리코더·마림바) + 오케스트라(현·금관·합창·팀파니).
// 뜯는·치는 악기는 음마다 버퍼를 한 번 만들어 캐시(카플러스-스트롱, 가산 합성), 지속음 악기는 오실레이터로 그때그때 만든다.
import type { InstrumentId } from '../music/composer';
import { midiToFreq } from '../music/theory';
import { BUFFER_RATE, filter, noiseSrc, osc, playBuffer, rng, toBuffer, type Synth } from './core';

/** 악기별 음량 보정·좌우 위치·잔향 보내기 양 */
export const INSTRUMENT_MIX: Record<InstrumentId, { gain: number; pan: number; wet: number }> = {
  guitar: { gain: 0.55, pan: -0.25, wet: 0.35 },
  piano: { gain: 0.6, pan: 0.12, wet: 0.4 },
  recorder: { gain: 0.32, pan: 0.18, wet: 0.45 },
  flute: { gain: 0.32, pan: 0.15, wet: 0.5 },
  strings: { gain: 0.22, pan: 0, wet: 0.6 },
  pizz: { gain: 0.6, pan: -0.15, wet: 0.35 },
  bass: { gain: 0.75, pan: 0, wet: 0.12 },
  harp: { gain: 0.5, pan: -0.3, wet: 0.6 },
  celesta: { gain: 0.38, pan: 0.25, wet: 0.6 },
  musicbox: { gain: 0.42, pan: 0.15, wet: 0.55 },
  marimba: { gain: 0.55, pan: 0.2, wet: 0.35 },
  brass: { gain: 0.22, pan: 0.08, wet: 0.45 },
  choir: { gain: 0.2, pan: 0, wet: 0.7 },
  reed: { gain: 0.16, pan: 0.2, wet: 0.3 },
  timpani: { gain: 0.8, pan: -0.05, wet: 0.5 },
  kick: { gain: 0.7, pan: 0, wet: 0.1 },
  snare: { gain: 0.45, pan: 0.05, wet: 0.3 },
  shaker: { gain: 0.3, pan: 0.3, wet: 0.2 },
  tamb: { gain: 0.3, pan: -0.3, wet: 0.25 },
  cymbal: { gain: 0.28, pan: 0.1, wet: 0.4 },
  frame: { gain: 0.6, pan: -0.1, wet: 0.3 },
};

// ---------------------------------------------------------------- 버퍼 생성기

/** 카플러스-스트롱 현 뜯기. t60 = 소리가 1/1000로 줄어드는 시간 */
function pluck(freq: number, seconds: number, t60: number, bright: number, seed: number): Float32Array {
  const sr = BUFFER_RATE;
  const n = Math.max(2, Math.round(sr / freq));
  const len = Math.floor(sr * seconds);
  const out = new Float32Array(len);
  const r = rng(seed);
  // 첫 주기: 노이즈를 bright만큼 거칠게(낮으면 둥근 소리)
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    prev = prev + bright * (w - prev);
    out[i] = prev;
  }
  const rho = Math.pow(0.001, 1 / (freq * t60));
  for (let i = n; i < len; i++) out[i] = rho * 0.5 * (out[i - n]! + out[i - n - 1 > 0 ? i - n - 1 : 0]!);
  // 직류 성분 제거 + 끝 페이드
  let x1 = 0, y1 = 0;
  for (let i = 0; i < len; i++) {
    const y = out[i]! - x1 + 0.995 * y1;
    x1 = out[i]!;
    y1 = y;
    out[i] = y;
  }
  fadeTail(out, 0.05);
  return normalize(out);
}

/** 가산 합성(부분음 [배수, 세기, 감쇠 t60]) + 타건 잡음 */
function additive(freq: number, seconds: number, partials: [number, number, number][], hammer: number, seed: number): Float32Array {
  const sr = BUFFER_RATE;
  const len = Math.floor(sr * seconds);
  const out = new Float32Array(len);
  for (const [mul, amp, t60] of partials) {
    const f = freq * mul;
    if (f >= sr / 2 - 200) continue;
    const w = (2 * Math.PI * f) / sr;
    // 회전 페이저로 sin·exp를 표본마다 계산하지 않는다(음 하나 만드는 데 수 ms)
    const dk = Math.exp(Math.log(0.001) / (t60 * sr));
    const c = Math.cos(w);
    const sn = Math.sin(w);
    let re = 1;
    let im = 0;
    let e = amp;
    for (let i = 0; i < len && e > 1e-5; i++) {
      out[i]! += e * im;
      const nre = re * c - im * sn;
      im = re * sn + im * c;
      re = nre;
      e *= dk;
    }
  }
  if (hammer > 0) {
    const r = rng(seed);
    let p = 0;
    const hl = Math.floor(sr * 0.012);
    for (let i = 0; i < hl; i++) {
      p += 0.3 * (r() * 2 - 1 - p);
      out[i]! += hammer * p * (1 - i / hl);
    }
  }
  // 아주 짧은 어택(딸깍 방지)
  const a = Math.floor(sr * 0.002);
  for (let i = 0; i < a; i++) out[i]! *= i / a;
  fadeTail(out, 0.08);
  return normalize(out);
}

function fadeTail(d: Float32Array, sec: number): void {
  const n = Math.min(d.length, Math.floor(BUFFER_RATE * sec));
  for (let i = 0; i < n; i++) d[d.length - 1 - i]! *= i / n;
}

function normalize(d: Float32Array): Float32Array {
  let m = 0;
  for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]!));
  if (m > 0) for (let i = 0; i < d.length; i++) d[i]! /= m;
  return d;
}

function noteBuffer(s: Synth, inst: InstrumentId, midi: number): AudioBuffer {
  return s.buffer(`${inst}:${midi}`, () => {
    const f = midiToFreq(midi);
    const low = Math.max(0, Math.min(1, (72 - midi) / 36));
    switch (inst) {
      case 'guitar':
        return toBuffer(s.ctx, pluck(f, 2.4, 1.6 + low * 1.4, 0.55, midi * 7 + 1));
      case 'harp':
        return toBuffer(s.ctx, pluck(f, 2.8, 2.2 + low, 0.8, midi * 7 + 2));
      case 'pizz':
        return toBuffer(s.ctx, pluck(f, 0.7, 0.35 + low * 0.3, 0.4, midi * 7 + 3));
      case 'bass':
        return toBuffer(s.ctx, pluck(f, 1.6, 1.2, 0.3, midi * 7 + 4));
      case 'piano': {
        const T = 1.4 + low * 2.4;
        const B = 0.0004;
        const parts: [number, number, number][] = [];
        for (let n = 1; n <= 9; n++) parts.push([n * Math.sqrt(1 + B * n * n), 1 / Math.pow(n, 1.15) * (n === 1 ? 1 : 0.8), T / (1 + 0.55 * (n - 1))]);
        parts.push([1.0012, 0.35, T * 0.9]); // 두 번째 현(맥놀이)
        return toBuffer(s.ctx, additive(f, Math.min(3.2, T + 0.4), parts, 0.25, midi));
      }
      case 'celesta':
        return toBuffer(s.ctx, additive(f, 2.2, [[1, 1, 2], [2, 0.3, 0.9], [3, 0.12, 0.5], [4.16, 0.08, 0.3]], 0.05, midi));
      case 'musicbox':
        // 오르골: 빗살 금속 막대. 기음이 길게 울리고 높은 비정수배 부분음이 '팅' 하고 빨리 사라진다
        return toBuffer(s.ctx, additive(f, 2.2, [[1, 1, 1.9], [2, 0.1, 0.7], [3, 0.05, 0.35], [5.4, 0.16, 0.12], [8.9, 0.05, 0.05]], 0.06, midi));
      case 'marimba':
        return toBuffer(s.ctx, additive(f, 1.2, [[1, 1, 0.9], [3.93, 0.3, 0.2], [9.9, 0.07, 0.06]], 0.15, midi));
      case 'timpani':
        return toBuffer(s.ctx, additive(f, 2, [[1, 1, 1.6], [1.5, 0.5, 1.1], [1.99, 0.35, 0.8], [2.44, 0.2, 0.5], [0.5, 0.25, 0.4]], 1.2, midi));
      default:
        throw new Error(`버퍼 악기 아님: ${inst}`);
    }
  });
}

const BUFFERED: ReadonlySet<InstrumentId> = new Set(['guitar', 'harp', 'pizz', 'bass', 'piano', 'celesta', 'musicbox', 'marimba', 'timpani']);

// ---------------------------------------------------------------- 타악기

function drum(s: Synth, inst: InstrumentId, out: AudioNode, t: number, vel: number): number {
  const ctx = s.ctx;
  switch (inst) {
    case 'kick': {
      const o = osc(s, 'sine', 130, t, 0.4);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      o.connect(g).connect(out);
      return t + 0.4;
    }
    case 'snare': {
      const n = noiseSrc(s, 'white', t, 0.22, t * 13);
      const bp = filter(s, 'bandpass', 2400, 0.6);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel * 0.8, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      n.connect(bp).connect(g).connect(out);
      const o = osc(s, 'triangle', 190, t, 0.12);
      const og = ctx.createGain();
      og.gain.setValueAtTime(vel * 0.5, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      o.connect(og).connect(out);
      return t + 0.22;
    }
    case 'shaker': {
      const n = noiseSrc(s, 'white', t, 0.09, t * 7);
      const hp = filter(s, 'highpass', 6500);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      n.connect(hp).connect(g).connect(out);
      return t + 0.09;
    }
    case 'tamb': {
      const n = noiseSrc(s, 'white', t, 0.28, t * 5);
      const hp = filter(s, 'bandpass', 7500, 1.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      n.connect(hp).connect(g).connect(out);
      return t + 0.28;
    }
    case 'cymbal': {
      const n = noiseSrc(s, 'white', t, 2, t * 3);
      const hp = filter(s, 'highpass', 4500);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.9);
      n.connect(hp).connect(g).connect(out);
      return t + 2;
    }
    case 'frame': {
      const o = osc(s, 'sine', 95, t, 0.45);
      o.frequency.exponentialRampToValueAtTime(70, t + 0.3);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      o.connect(g).connect(out);
      const n = noiseSrc(s, 'brown', t, 0.08, t * 11);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(vel * 0.5, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      n.connect(ng).connect(out);
      return t + 0.45;
    }
    default:
      return t;
  }
}

// ---------------------------------------------------------------- 지속음 악기

function vibrato(s: Synth, target: AudioParam, t: number, dur: number, rate: number, cents: number, delay: number): void {
  const lfo = osc(s, 'sine', rate, t, dur);
  const g = s.ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(cents, t + delay);
  lfo.connect(g).connect(target);
}

/** 어택·서스테인·릴리스 이득 */
function env(s: Synth, peak: number, t: number, dur: number, attack: number, release: number, sustain = 0.85): GainNode {
  const g = s.ctx.createGain();
  const a = Math.min(attack, dur * 0.5);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.linearRampToValueAtTime(peak * sustain, t + Math.max(a, dur * 0.6));
  g.gain.setValueAtTime(peak * sustain, t + dur);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
  return g;
}

function sustained(s: Synth, inst: InstrumentId, out: AudioNode, t: number, midi: number, dur: number, vel: number): number {
  const f = midiToFreq(midi);
  switch (inst) {
    case 'recorder':
    case 'flute': {
      const rel = 0.12;
      const g = env(s, vel, t, dur, 0.04, rel, 0.9);
      const lp = filter(s, 'lowpass', inst === 'flute' ? 2600 : 3400);
      const o1 = osc(s, inst === 'flute' ? 'sine' : 'triangle', f, t, dur + rel + 0.05);
      const o2 = osc(s, 'sine', f * 2, t, dur + rel + 0.05);
      const g2 = s.ctx.createGain();
      g2.gain.value = inst === 'flute' ? 0.12 : 0.18;
      vibrato(s, o1.detune, t, dur + rel, 5.2, 12, Math.min(0.35, dur * 0.6));
      o1.connect(lp);
      o2.connect(g2).connect(lp);
      // 숨소리
      const n = noiseSrc(s, 'white', t, dur + rel, midi);
      const bp = filter(s, 'bandpass', f * 2, 2);
      const ng = s.ctx.createGain();
      ng.gain.setValueAtTime(0.18, t);
      ng.gain.linearRampToValueAtTime(inst === 'flute' ? 0.08 : 0.04, t + 0.08);
      n.connect(bp).connect(ng).connect(lp);
      lp.connect(g).connect(out);
      return t + dur + rel;
    }
    case 'strings': {
      const attack = Math.min(0.18, Math.max(0.02, dur * 0.25));
      const rel = Math.min(0.4, 0.08 + dur * 0.2);
      const g = env(s, vel, t, dur, attack, rel, 0.92);
      const lp = filter(s, 'lowpass', 1400 + vel * 2600, 0.5);
      for (const det of [-7, 6]) {
        const o = osc(s, 'sawtooth', f, t, dur + rel + 0.05);
        o.detune.value = det;
        vibrato(s, o.detune, t, dur + rel, 5.4 + det * 0.02, 9, 0.25);
        o.connect(lp);
      }
      lp.connect(g).connect(out);
      return t + dur + rel;
    }
    case 'brass': {
      const rel = 0.15;
      const g = env(s, vel, t, dur, 0.05, rel, 0.85);
      const lp = filter(s, 'lowpass', 400, 1.2);
      lp.frequency.setValueAtTime(350, t);
      lp.frequency.linearRampToValueAtTime(700 + vel * 3200, t + 0.07);
      lp.frequency.linearRampToValueAtTime(500 + vel * 1800, t + 0.3);
      for (const det of [-4, 5]) {
        const o = osc(s, 'sawtooth', f, t, dur + rel + 0.05);
        o.detune.value = det;
        vibrato(s, o.detune, t, dur + rel, 5, 7, 0.3);
        o.connect(lp);
      }
      lp.connect(g).connect(out);
      return t + dur + rel;
    }
    case 'choir': {
      const rel = 0.45;
      const g = env(s, vel, t, dur, 0.35, rel, 0.95);
      const mix = s.ctx.createGain();
      for (const det of [-9, 0, 8]) {
        const o = osc(s, 'sawtooth', f, t, dur + rel + 0.05);
        o.detune.value = det;
        vibrato(s, o.detune, t, dur + rel, 4.6 + det * 0.03, 10, 0.4);
        o.connect(mix);
      }
      // '아' 포먼트 두 개
      for (const [ff, q, a] of [[720, 6, 1], [1150, 7, 0.6], [2600, 8, 0.2]] as const) {
        const bp = filter(s, 'bandpass', ff, q);
        const fg = s.ctx.createGain();
        fg.gain.value = a;
        mix.connect(bp).connect(fg).connect(g);
      }
      g.connect(out);
      return t + dur + rel;
    }
    case 'reed': {
      const rel = 0.06;
      const g = env(s, vel, t, dur, 0.02, rel, 0.9);
      const lp = filter(s, 'lowpass', 2800);
      for (const det of [-6, 7]) {
        const o = osc(s, 'square', f, t, dur + rel + 0.05);
        o.detune.value = det;
        o.connect(lp);
      }
      lp.connect(g).connect(out);
      return t + dur + rel;
    }
    default:
      return t;
  }
}

/** 음표 하나를 예약한다. 끝나는 시각(초)을 돌려준다 */
export function playNote(s: Synth, inst: InstrumentId, out: AudioNode, t: number, midi: number, dur: number, vel: number): number {
  const v = vel * INSTRUMENT_MIX[inst].gain;
  if (inst === 'timpani') return playBuffer(s, noteBuffer(s, inst, midi), out, t, v);
  if (BUFFERED.has(inst)) {
    // 뜯는 악기는 박자 길이가 지나면 손으로 막은 것처럼 빨리 줄인다(피아노는 페달처럼 조금 더 둠)
    const buf = noteBuffer(s, inst, midi);
    const src = s.ctx.createBufferSource();
    src.buffer = buf;
    const g = s.ctx.createGain();
    const hold = inst === 'piano' || inst === 'harp' || inst === 'celesta' || inst === 'musicbox' ? dur + 0.6 : dur + 0.15;
    const end = Math.min(t + buf.duration, t + hold + 0.25);
    g.gain.setValueAtTime(v, t);
    g.gain.setValueAtTime(v, Math.max(t, end - 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    src.connect(g).connect(out);
    s.track(src, [g]);
    src.start(t);
    src.stop(end + 0.02);
    return end;
  }
  if (inst === 'kick' || inst === 'snare' || inst === 'shaker' || inst === 'tamb' || inst === 'cymbal' || inst === 'frame') return drum(s, inst, out, t, v);
  return sustained(s, inst, out, t, midi, dur, v);
}
