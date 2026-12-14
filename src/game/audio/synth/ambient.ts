// 환경음 반복(Web Audio 합성). 계속 도는 노이즈 바탕 + tick()으로 드문드문 예약하는 낱소리(새·귀뚜라미·불꽃 튐).
// 바닷가 파도는 옛 src/game/ambient.ts에서 옮겨 왔다.
import { filter, rng, type Synth } from './core';

export interface AmbientLoop {
  /** 엔진이 주기적으로 부른다: 앞으로 ahead초 안의 낱소리를 예약 */
  tick(now: number, ahead: number): void;
  /** t에 멈춘다(그 뒤 모든 노드 정리) */
  stop(t: number): void;
}

type Builder = (s: Synth, out: AudioNode, t: number) => AmbientLoop;

/** 반복 노이즈 소스(정지할 때까지) */
function loopNoise(s: Synth, kind: 'white' | 'brown' | 'pink', t: number, offset: number, nodes: AudioScheduledSourceNode[]): AudioBufferSourceNode {
  const src = s.ctx.createBufferSource();
  src.buffer = kind === 'white' ? s.white : kind === 'brown' ? s.brown : s.pink;
  src.loop = true;
  s.track(src);
  src.start(t, offset % (src.buffer.duration - 0.1));
  nodes.push(src);
  return src;
}

function lfo(s: Synth, rate: number, depth: number, target: AudioParam, t: number, nodes: AudioScheduledSourceNode[]): void {
  const o = s.ctx.createOscillator();
  o.frequency.value = rate;
  const g = s.ctx.createGain();
  g.gain.value = depth;
  o.connect(g).connect(target);
  s.track(o);
  o.start(t);
  nodes.push(o);
}

/** 정지 함수: 소스를 멈춘다. 연결은 track이 끝날 때 끊는다 */
const stopper = (nodes: AudioScheduledSourceNode[]) => (t: number) => {
  for (const n of nodes) {
    try {
      n.stop(t);
    } catch {
      // 이미 멈춤
    }
  }
};

/** 드문드문 낱소리를 예약하는 반복 */
function sparse(nextGap: (r: () => number) => number, emit: (t: number, r: () => number) => void, seed: number, t0: number): (now: number, ahead: number) => void {
  const r = rng(seed);
  let next = t0 + nextGap(r) * 0.3;
  let stopped = false;
  return (now, ahead) => {
    if (stopped) return;
    if (next < now) next = now + 0.05;
    while (next < now + ahead) {
      emit(next, r);
      next += nextGap(r);
    }
  };
}

const waves: Builder = (s, out, t) => {
  const nodes: AudioScheduledSourceNode[] = [];
  const src = loopNoise(s, 'brown', t, 0, nodes);
  const lp = filter(s, 'lowpass', 650);
  const swell = s.ctx.createGain();
  swell.gain.value = 0.55;
  lfo(s, 1 / 7, 0.4, swell.gain, t, nodes);
  lfo(s, 1 / 7, 350, lp.frequency, t, nodes);
  src.connect(lp).connect(swell).connect(out);
  // 부서지는 거품: 높은 대역, 파도보다 조금 늦게
  const foam = loopNoise(s, 'brown', t + 1.3, 1.3, nodes);
  const hp = filter(s, 'highpass', 1800);
  const fg = s.ctx.createGain();
  fg.gain.value = 0.25;
  lfo(s, 1 / 7, 0.25, fg.gain, t + 1.2, nodes);
  foam.connect(hp).connect(fg).connect(out);
  return { tick() {}, stop: stopper(nodes) };
};

const wind: Builder = (s, out, t) => {
  const nodes: AudioScheduledSourceNode[] = [];
  const src = loopNoise(s, 'pink', t, 0.7, nodes);
  const bp = filter(s, 'bandpass', 500, 0.9);
  lfo(s, 1 / 11, 280, bp.frequency, t, nodes);
  const g = s.ctx.createGain();
  g.gain.value = 0.5;
  lfo(s, 1 / 9, 0.25, g.gain, t, nodes);
  src.connect(bp).connect(g).connect(out);
  // 나뭇잎 바스락(높은 대역, 느리게 출렁)
  const leaves = loopNoise(s, 'white', t, 0.3, nodes);
  const hp = filter(s, 'highpass', 5000);
  const lg = s.ctx.createGain();
  lg.gain.value = 0.04;
  lfo(s, 1 / 5, 0.035, lg.gain, t, nodes);
  leaves.connect(hp).connect(lg).connect(out);
  return { tick() {}, stop: stopper(nodes) };
};

const rain: Builder = (s, out, t) => {
  const nodes: AudioScheduledSourceNode[] = [];
  const src = loopNoise(s, 'pink', t, 1.1, nodes);
  const bp = filter(s, 'bandpass', 2200, 0.5);
  const g = s.ctx.createGain();
  g.gain.value = 0.45;
  src.connect(bp).connect(g).connect(out);
  const low = loopNoise(s, 'brown', t, 2, nodes);
  const lp = filter(s, 'lowpass', 400);
  const lg = s.ctx.createGain();
  lg.gain.value = 0.3;
  low.connect(lp).connect(lg).connect(out);
  // 굵은 빗방울
  const drops = sparse(
    (r) => 0.04 + r() * 0.12,
    (at, r) => {
      const o = s.ctx.createOscillator();
      o.frequency.setValueAtTime(2500 + r() * 2500, at);
      o.frequency.exponentialRampToValueAtTime(1200, at + 0.03);
      const dg = s.ctx.createGain();
      dg.gain.setValueAtTime(0.04 * r(), at);
      dg.gain.exponentialRampToValueAtTime(0.0001, at + 0.03);
      o.connect(dg).connect(out);
      s.track(o, [dg]);
      o.start(at);
      o.stop(at + 0.04);
    },
    31,
    t,
  );
  return { tick: drops, stop: stopper(nodes) };
};

const fountain: Builder = (s, out, t) => {
  const nodes: AudioScheduledSourceNode[] = [];
  const src = loopNoise(s, 'white', t, 0.4, nodes);
  const bp = filter(s, 'bandpass', 1500, 0.6);
  lfo(s, 0.7, 250, bp.frequency, t, nodes);
  const g = s.ctx.createGain();
  g.gain.value = 0.22;
  src.connect(bp).connect(g).connect(out);
  const plinks = sparse(
    (r) => 0.08 + r() * 0.25,
    (at, r) => {
      const o = s.ctx.createOscillator();
      o.frequency.setValueAtTime(900 + r() * 1400, at);
      o.frequency.exponentialRampToValueAtTime(1800 + r() * 1400, at + 0.05);
      const dg = s.ctx.createGain();
      dg.gain.setValueAtTime(0.03 + r() * 0.03, at);
      dg.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
      o.connect(dg).connect(out);
      s.track(o, [dg]);
      o.start(at);
      o.stop(at + 0.07);
    },
    47,
    t,
  );
  return { tick: plinks, stop: stopper(nodes) };
};

const fire: Builder = (s, out, t) => {
  const nodes: AudioScheduledSourceNode[] = [];
  // 불길 웅웅
  const src = loopNoise(s, 'brown', t, 0.9, nodes);
  const lp = filter(s, 'lowpass', 380);
  const g = s.ctx.createGain();
  g.gain.value = 0.5;
  lfo(s, 0.4, 0.15, g.gain, t, nodes);
  src.connect(lp).connect(g).connect(out);
  // 타닥: 짧은 고음 노이즈 튐
  const pops = sparse(
    (r) => 0.05 + r() * r() * 0.6,
    (at, r) => {
      const n = s.ctx.createBufferSource();
      n.buffer = s.white;
      const hp = filter(s, 'bandpass', 1800 + r() * 4000, 1.2);
      const dg = s.ctx.createGain();
      const len = 0.004 + r() * 0.02;
      dg.gain.setValueAtTime(0.1 + r() * 0.35, at);
      dg.gain.exponentialRampToValueAtTime(0.0001, at + len);
      n.connect(hp).connect(dg).connect(out);
      s.track(n, [hp, dg]);
      n.start(at, r() * 1.5);
      n.stop(at + len + 0.01);
    },
    53,
    t,
  );
  return { tick: pops, stop: stopper(nodes) };
};

const birds: Builder = (s, out, t) => {
  // 짹짹: 위로 휘는 짧은 사인 두세 개 묶음, 몇 초 간격
  const chirps = sparse(
    (r) => 1.2 + r() * 4,
    (at, r) => {
      const n = 1 + Math.floor(r() * 3);
      const base = 2600 + r() * 1800;
      const pan = s.ctx.createStereoPanner();
      pan.pan.value = r() * 1.6 - 0.8;
      pan.connect(out);
      for (let i = 0; i < n; i++) {
        const st = at + i * (0.09 + r() * 0.05);
        const o = s.ctx.createOscillator();
        o.frequency.setValueAtTime(base, st);
        o.frequency.exponentialRampToValueAtTime(base * (1.3 + r() * 0.3), st + 0.05);
        o.frequency.exponentialRampToValueAtTime(base * 0.9, st + 0.08);
        const g = s.ctx.createGain();
        g.gain.setValueAtTime(0.0001, st);
        g.gain.linearRampToValueAtTime(0.08 + r() * 0.06, st + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, st + 0.08);
        o.connect(g).connect(pan);
        s.track(o, i === n - 1 ? [g, pan] : [g]);
        o.start(st);
        o.stop(st + 0.09);
      }
    },
    61,
    t,
  );
  return { tick: chirps, stop() {} };
};

const crickets: Builder = (s, out, t) => {
  // 귀뚜라미: 높은 사인을 빠르게 끊어 "찌르르" 하는 묶음을 반복
  const calls = sparse(
    (r) => 0.6 + r() * 1.4,
    (at, r) => {
      const f = 4200 + r() * 600;
      const pulses = 3 + Math.floor(r() * 4);
      const o = s.ctx.createOscillator();
      o.frequency.value = f;
      const g = s.ctx.createGain();
      g.gain.setValueAtTime(0, at);
      const amp = 0.04 + r() * 0.04;
      for (let i = 0; i < pulses; i++) {
        const st = at + i * 0.045;
        g.gain.setValueAtTime(0, st);
        g.gain.linearRampToValueAtTime(amp, st + 0.008);
        g.gain.linearRampToValueAtTime(0, st + 0.03);
      }
      const pan = s.ctx.createStereoPanner();
      pan.pan.value = r() * 1.4 - 0.7;
      o.connect(g).connect(pan).connect(out);
      s.track(o, [g, pan]);
      o.start(at);
      o.stop(at + pulses * 0.045 + 0.05);
    },
    71,
    t,
  );
  return { tick: calls, stop() {} };
};

export const AMBIENT: Record<string, Builder> = { waves, wind, rain, fountain, fire, birds, crickets };
