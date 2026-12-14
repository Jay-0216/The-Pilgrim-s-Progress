// 타이틀 소리(Web Audio 합성): 바람 · 파도 · 먼 천둥. 외부 음원 없음.
// 바람·파도는 음악 음량, 천둥은 효과음 음량을 따른다. 첫 사용자 입력 전에는 만들지 않는다(sharedAudio가 null).
import { sharedAudio } from '../audio/uiSound';
import { getAudio } from '../audio';
import { onSettings, volumeOf } from '../settings/runtime';

export interface TitleAudio {
  /** 첫 입력 뒤 호출. 이미 켜져 있으면 다시 키울 뿐 */
  start(): boolean;
  /** 페이드아웃(오프닝 다시 보기·게임 시작) */
  pause(): void;
  /** 번개 뒤 몇 초 지나 먼 천둥. strength 0~1, pan -1~1 */
  thunder(strength: number, pan: number): void;
  /** 확인용: 지금 목표 음량(바람·파도, 천둥). 아직 소리가 없으면 null */
  levels(): { bed: number; sfx: number } | null;
  destroy(): void;
}

const BED = 0.55;

function noise(ctx: AudioContext, seconds: number, brown: boolean): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let last = 0;
    let seed = 0x9e3779b9 ^ (ch * 7919);
    for (let i = 0; i < len; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const w = ((seed >>> 0) / 4294967296) * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w * 0.5;
    }
  }
  return buf;
}

export function createTitleAudio(): TitleAudio {
  let ctx: AudioContext | null = null;
  let bed: GainNode | null = null;
  let sfx: GainNode | null = null;
  let brown: AudioBuffer | null = null;
  let playing = false;
  const sources: AudioScheduledSourceNode[] = [];

  const setLevels = (fade = 0.4) => {
    if (!ctx || !bed || !sfx) return;
    const now = ctx.currentTime;
    for (const [node, v] of [[bed, playing ? BED * volumeOf('music') : 0], [sfx, volumeOf('sfx')]] as const) {
      node.gain.cancelScheduledValues(now);
      node.gain.setValueAtTime(node.gain.value, now);
      node.gain.linearRampToValueAtTime(v, now + fade);
    }
  };
  const offSettings = onSettings(() => setLevels(0.15));

  const loopSource = (buf: AudioBuffer) => {
    const src = ctx!.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    sources.push(src);
    return src;
  };
  const lfo = (hz: number, depth: number, target: AudioParam, offset = 0) => {
    const o = ctx!.createOscillator();
    o.frequency.value = hz;
    const g = ctx!.createGain();
    g.gain.value = depth;
    o.connect(g).connect(target);
    o.start(ctx!.currentTime + offset);
    sources.push(o);
  };

  const build = () => {
    const c = ctx!;
    bed = c.createGain();
    bed.gain.value = 0;
    bed.connect(c.destination);
    sfx = c.createGain();
    sfx.gain.value = volumeOf('sfx');
    sfx.connect(c.destination);
    brown = noise(c, 6, true);
    const white = noise(c, 4, false);

    // 바람: 띠 필터를 천천히 움직이는 흰 소음
    const wind = loopSource(white);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 420;
    bp.Q.value = 0.8;
    const wg = c.createGain();
    wg.gain.value = 0.12;
    lfo(0.07, 240, bp.frequency);
    lfo(0.11, 0.06, wg.gain, 0.7);
    wind.connect(bp).connect(wg).connect(bed);
    wind.start();

    // 파도: 저역 소음이 7초마다 밀려왔다 빠진다 + 높은 거품
    const sea = loopSource(brown);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    const swell = c.createGain();
    swell.gain.value = 0.45;
    lfo(1 / 7.5, 0.35, swell.gain);
    lfo(1 / 7.5, 300, lp.frequency);
    sea.connect(lp).connect(swell).connect(bed);
    sea.start();
    const foam = loopSource(white);
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2400;
    const fg = c.createGain();
    fg.gain.value = 0.05;
    lfo(1 / 7.5, 0.05, fg.gain, 1.2);
    foam.connect(hp).connect(fg).connect(bed);
    foam.start(c.currentTime, 1.3);
  };

  return {
    start() {
      // 타이틀 곡(따뜻한 밤 마을)을 파도·바람 위에 깐다. 게임 소리 엔진은 이 입력으로 켜지고(같은 곡이면 그대로),
      // 이번 세션 음소거(?mute=1)는 엔진이 따로 지킨다
      const engine = getAudio();
      engine?.unlock();
      engine?.playMusic('title', 2.5);
      const c = sharedAudio();
      if (!c) return false;
      if (!ctx) {
        ctx = c;
        build();
      }
      playing = true;
      setLevels(2.5);
      return true;
    },
    pause() {
      playing = false;
      setLevels(0.6);
      getAudio()?.playMusic(null, 0.6);
    },
    thunder(strength, pan) {
      if (!ctx || !sfx || !brown || !playing) return;
      const c = ctx;
      // 멀수록 늦고 낮다: 0.8~2.6초 뒤
      const delay = 0.8 + (1 - strength) * 1.8;
      const t = c.currentTime + delay;
      const src = c.createBufferSource();
      src.buffer = brown;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(260 + strength * 200, t);
      lp.frequency.exponentialRampToValueAtTime(90, t + 4);
      const g = c.createGain();
      const peak = 0.9 * (0.4 + 0.6 * strength);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak * 0.6, t + 0.08);
      g.gain.linearRampToValueAtTime(peak * 0.35, t + 0.4);
      g.gain.linearRampToValueAtTime(peak, t + 0.7);
      g.gain.exponentialRampToValueAtTime(0.001, t + 4.5);
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan * 0.7));
      src.connect(lp).connect(g).connect(p).connect(sfx);
      src.start(t, Math.random() * 2);
      src.stop(t + 4.6);
    },
    levels() {
      if (!ctx || !bed || !sfx) return null;
      return { bed: playing ? BED * volumeOf('music') : 0, sfx: volumeOf('sfx') };
    },
    destroy() {
      offSettings();
      for (const s of sources) {
        try {
          s.stop();
        } catch {
          /* 이미 멈춤 */
        }
      }
      bed?.disconnect();
      sfx?.disconnect();
    },
  };
}
