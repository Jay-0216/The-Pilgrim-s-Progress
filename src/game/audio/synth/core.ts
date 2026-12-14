// 합성 공용 도구: 노이즈·잔향 버퍼, 소스 노드 추적(누수 확인용), 버퍼 캐시.
// Web Audio 전용(테스트는 순수 모듈만 한다).

/** 미리 만든 샘플 버퍼의 표본율. 낮춰서 메모리를 아낀다(재생할 때 컨텍스트 표본율로 바뀜) */
export const BUFFER_RATE = 24000;
/** 음표 버퍼 캐시 상한(넘으면 오래 안 쓴 것부터 버림) */
const CACHE_LIMIT = 160;

export interface Synth {
  readonly ctx: BaseAudioContext;
  readonly white: AudioBuffer;
  readonly brown: AudioBuffer;
  readonly pink: AudioBuffer;
  /** 재생 중(끝나지 않은) 소스 노드 수 */
  live: number;
  /** 지금까지 만든 소스 노드 수 */
  made: number;
  /** 소스를 추적: 끝나면 연결을 끊고 수를 줄인다 */
  track<T extends AudioScheduledSourceNode>(src: T, chain?: AudioNode[]): T;
  /** 이름으로 버퍼 캐시(없으면 make로 만든다) */
  buffer(key: string, make: () => AudioBuffer): AudioBuffer;
  readonly cacheSize: () => number;
}

/** 결정적 의사난수(xorshift). 소리라 시드 RNG 규칙과 무관하지만 매번 같은 소리가 나게 */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function noise(ctx: BaseAudioContext, kind: 'white' | 'brown' | 'pink', seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  const r = rng(kind === 'white' ? 1234567 : kind === 'brown' ? 7654321 : 2468013);
  let last = 0;
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {
    const w = r() * 2 - 1;
    if (kind === 'white') d[i] = w;
    else if (kind === 'brown') {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    } else {
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
  }
  return buf;
}

export function createSynth(ctx: BaseAudioContext): Synth {
  const cache = new Map<string, AudioBuffer>();
  const s: Synth = {
    ctx,
    white: noise(ctx, 'white', 2),
    brown: noise(ctx, 'brown', 4),
    pink: noise(ctx, 'pink', 3),
    live: 0,
    made: 0,
    track(src, chain = []) {
      s.live++;
      s.made++;
      src.onended = () => {
        s.live--;
        src.disconnect();
        for (const n of chain) n.disconnect();
      };
      return src;
    },
    buffer(key, make) {
      let b = cache.get(key);
      if (b) {
        cache.delete(key);
        cache.set(key, b);
        return b;
      }
      b = make();
      cache.set(key, b);
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
      return b;
    },
    cacheSize: () => cache.size,
  };
  return s;
}

/** 잔향 임펄스(스테레오, 지수 감쇠 노이즈) */
export function impulse(ctx: BaseAudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    const r = rng(99 + ch * 31);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // 앞 10ms는 비워 초기 반사를 떼어 놓는다
      d[i] = i < ctx.sampleRate * 0.01 ? 0 : (r() * 2 - 1) * Math.pow(1 - t, decay);
    }
  }
  return buf;
}

/** 노이즈 소스(버퍼 반복 재생, 시작 위치를 흩뜨림) */
export function noiseSrc(s: Synth, kind: 'white' | 'brown' | 'pink', t: number, dur: number, offsetSeed = 0): AudioBufferSourceNode {
  const src = s.ctx.createBufferSource();
  src.buffer = kind === 'white' ? s.white : kind === 'brown' ? s.brown : s.pink;
  src.loop = true;
  const off = ((offsetSeed * 0.6180339) % 1) * (src.buffer.duration - 0.1);
  s.track(src);
  src.start(t, Math.max(0, off));
  src.stop(t + dur);
  return src;
}

export function osc(s: Synth, type: OscillatorType, freq: number, t: number, dur: number): OscillatorNode {
  const o = s.ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  s.track(o);
  o.start(t);
  o.stop(t + dur);
  return o;
}

export function filter(s: Synth, type: BiquadFilterType, freq: number, q = 0.7): BiquadFilterNode {
  const f = s.ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

/** 타격형 엔벨로프(빠른 어택 → 지수 감쇠). 마지막 값을 끝 시각으로 돌려준다 */
export function perc(s: Synth, peak: number, t: number, attack: number, decay: number): { g: GainNode; end: number } {
  const g = s.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return { g, end: t + attack + decay };
}

/** 표본 배열 → 버퍼 */
export function toBuffer(ctx: BaseAudioContext, data: Float32Array, rate = BUFFER_RATE): AudioBuffer {
  const buf = ctx.createBuffer(1, data.length, rate);
  buf.getChannelData(0).set(data);
  return buf;
}

export function playBuffer(s: Synth, buf: AudioBuffer, out: AudioNode, t: number, gain: number, rate = 1): number {
  const src = s.ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = s.ctx.createGain();
  g.gain.value = gain;
  src.connect(g).connect(out);
  s.track(src, [g]);
  src.start(t);
  const end = t + buf.duration / rate;
  src.stop(end + 0.01);
  return end;
}
