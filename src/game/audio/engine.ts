// 오디오 엔진: 소리 키 하나로 재생하는 유일한 출구. 채널(음악·효과음·환경음·목소리)·크로스페이드·덕킹·우선순위·동시 재생 상한.
// AudioContext는 첫 사용자 입력(키·클릭·터치) 때 만든다(브라우저 자동재생 정책). 그 전에 요청된 음악·환경음은 기억했다가 켠다.
//
//   소스 ─┬→ (효과음·목소리: 소리마다 이득 노드) ─→ 채널 버스 ─┐
//        └→ (음악: 곡마다 페이더·잔향 페이더) ──→ 음악 버스 → 덕킹 ─┤→ 전체 → 압축기 → 스피커
//   환경음 반복(레이어마다 이득) ───────────────→ 환경음 버스 ─┘
import { syllable, voiceFor, type Syllable } from './babble';
import { barPosition, renderBar, secondsPerBeat, sectionStart, songBars, type InstrumentId, type Song } from './music/composer';
import { SONGS } from './music/songs';
import { midiToFreq } from './music/theory';
import { DEFAULT_SETTINGS, effectiveChannelGain, loadSettings, normalizeSettings, saveSettings, type KeyValueStore } from './settings';
import { AMBIENT, type AmbientLoop } from './synth/ambient';
import { createSynth, filter, impulse, type Synth } from './synth/core';
import { INSTRUMENT_MIX, playNote } from './synth/instruments';
import { SFX } from './synth/sfx';
import { SOUNDS } from './table';
import { CHANNELS, type AudioSettings, type Channel, type PlayOptions, type SoundDef } from './types';
import { allocate, type ActiveVoice } from './voices';

/** 앞으로 몇 초 안의 음표를 미리 예약할지. 창이 가려지면 타이머가 1초로 느려지므로 길게 */
const AHEAD = 0.35;
const AHEAD_HIDDEN = 1.6;
const TICK_MS = 40;
/** 같은 곡으로 이 시간(초) 안에 돌아오면 끊긴 구간부터 이어 튼다 */
const RESUME_SEC = 90;
/** 덕킹(대사·컷신 중 음악 줄이기) 배수 */
export const DUCK_LEVEL = 0.4;
/** 곡 페이더 목표(합성 곡이 효과음보다 4dB쯤 작게 섞여 있어 올려 맞춤. 측정: 사운드 테스트 rmsDb) */
const MUSIC_LEVEL = 1.6;
const MAX_LOG = 80;

interface Voice extends ActiveVoice {
  gain: GainNode;
  end: number;
}

interface Playback {
  key: string;
  song: Song | null;
  fader: GainNode;
  wetFader: GainNode;
  insts: Map<InstrumentId, AudioNode>;
  bar: number;
  nextBarTime: number;
  /** 페이드아웃 끝 시각(이후 예약 중지) */
  stopAt: number | null;
  file?: AudioBufferSourceNode;
  /** 예약한 음표 수(측정용) */
  notes: number;
}

interface AmbientLayer {
  loop: AmbientLoop | null;
  gain: GainNode;
  vol: number;
  file?: AudioBufferSourceNode;
}

export interface EngineStats {
  state: AudioContextState | 'none';
  /** 재생 중인 소스 노드 수(합성 노드 누수 확인용) */
  liveSources: number;
  madeSources: number;
  voices: Record<Channel, number>;
  music: string | null;
  musicBar: number;
  playbacks: number;
  ambient: Record<string, number>;
  bufferCache: number;
  duck: number;
  /** 지금 출력 크기(dBFS, 최근 2048표본). 무음이면 -Infinity */
  peakDb: number;
  rmsDb: number;
}

export interface EngineOptions {
  store?: KeyValueStore | null;
  /** 테스트·오프라인용 컨텍스트 공장 */
  createContext?: () => AudioContext;
  /**
   * 오프라인 검증 모드(OfflineAudioContext로 긴 플레이를 빠르게 흉내 낼 때): 타이머를 걸지 않고 pump()로 직접 돌린다.
   * 컨텍스트 상태와 상관없이 소리를 예약한다.
   */
  offline?: boolean;
  /** 이번 세션만 음소거(`?mute=1`, sessionMute.ts). 설정 저장값은 그대로 두고 출력만 0 */
  sessionMuted?: boolean;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private synth: Synth | null = null;
  private master!: GainNode;
  private buses!: Record<Channel, GainNode>;
  private duckNode!: GainNode;
  private reverb!: ConvolverNode;
  /** 출력 크기 측정(사운드 테스트·검증용) */
  private meter!: AnalyserNode;
  private meterBuf = new Float32Array(2048);
  private settings: AudioSettings;
  private readonly store: KeyValueStore | null;
  private readonly listeners = new Set<(s: AudioSettings) => void>();
  private voices: Voice[] = [];
  private readonly lastPlayed = new Map<string, number>();
  private nextVoiceId = 1;
  private calls = 0;
  private current: Playback | null = null;
  private fading: Playback[] = [];
  private wantMusic: string | null = null;
  private readonly resume = new Map<string, { bar: number; at: number }>();
  private ambient = new Map<string, AmbientLayer>();
  private wantAmbient: Record<string, number> = {};
  private timer: number | undefined;
  private duck = 1;
  private readonly logLines: string[] = [];
  private readonly files = new Map<string, Promise<AudioBuffer | null>>();
  private readonly decoded = new Map<string, AudioBuffer>();
  private hero: { gender: 'male' | 'female' | null; pitch: number } = { gender: null, pitch: 0 };
  private lastVoiceAt = 0;
  private unlockBound = () => this.unlock();
  private readonly createContext: () => AudioContext;
  private readonly offline: boolean;
  private readonly sessionMuted: boolean;

  constructor(opts: EngineOptions = {}) {
    this.store = opts.store ?? null;
    this.offline = opts.offline ?? false;
    this.sessionMuted = opts.sessionMuted ?? false;
    this.settings = loadSettings(this.store);
    this.createContext = opts.createContext ?? (() => new AudioContext({ latencyHint: 'interactive' }));
  }

  // ------------------------------------------------------------ 켜기

  /** 첫 입력에 소리를 켜도록 창 이벤트를 건다(한 번만 필요) */
  attachUnlock(target: Window = window): void {
    for (const ev of ['keydown', 'pointerdown', 'touchstart'] as const) target.addEventListener(ev, this.unlockBound, { capture: true, passive: true });
  }

  /** 사용자 입력 안에서 부른다. 이미 켜져 있으면 다시 깨우기만 */
  unlock(): void {
    if (!this.ctx) {
      try {
        this.build(this.createContext());
      } catch {
        return;
      }
    }
    if (this.ctx!.state === 'suspended' && !this.offline) void this.ctx!.resume();
  }

  get ready(): boolean {
    return this.ctx !== null && (this.offline || this.ctx.state === 'running');
  }

  private build(ctx: AudioContext): void {
    this.ctx = ctx;
    this.synth = createSynth(ctx);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 8;
    comp.ratio.value = 3;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    // 마지막 안전장치: 소리가 한꺼번에 몰려도 찢어지지 않게 거의 벽처럼 누르는 리미터
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.1;
    this.master = ctx.createGain();
    this.master.connect(comp).connect(limiter).connect(ctx.destination);
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 2048;
    limiter.connect(this.meter);
    this.duckNode = ctx.createGain();
    this.duckNode.connect(this.master);
    this.buses = {} as Record<Channel, GainNode>;
    for (const ch of CHANNELS) {
      const g = ctx.createGain();
      g.connect(ch === 'music' ? this.duckNode : this.master);
      this.buses[ch] = g;
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 2.8, 3);
    this.reverb.connect(this.buses.music);
    this.applySettings(0);
    if (!this.offline) this.timer = window.setInterval(() => this.tick(), TICK_MS);
    if (!this.offline) ctx.addEventListener('statechange', () => this.note(`ctx ${ctx.state}`));
    this.note('ctx created');
    if (this.wantMusic) this.startMusic(this.wantMusic, 1.2);
    this.applyAmbient();
  }

  // ------------------------------------------------------------ 설정

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  /** 설정 화면에서 부른다. 값은 0~1(슬라이더 위치), 저장소에 바로 저장한다 */
  setSettings(patch: Partial<AudioSettings>): AudioSettings {
    this.settings = normalizeSettings({ ...this.settings, ...patch });
    saveSettings(this.store, this.settings);
    this.applySettings(0.05);
    for (const l of this.listeners) l(this.getSettings());
    return this.getSettings();
  }

  onSettings(cb: (s: AudioSettings) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private applySettings(ramp: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const ch of CHANNELS) {
      const p = this.buses[ch].gain;
      p.cancelScheduledValues(t);
      p.setValueAtTime(p.value, t);
      p.linearRampToValueAtTime(effectiveChannelGain(this.settings, ch, this.sessionMuted), t + ramp);
    }
  }

  /** 주인공 목소리(성별·높이 보정 반음) */
  setHeroVoice(gender: 'male' | 'female' | null, pitch = 0): void {
    this.hero = { gender, pitch };
  }

  // ------------------------------------------------------------ 효과음

  /** 키로 효과음을 낸다. 아직 소리가 안 켜졌으면 조용히 무시 */
  play(key: string, opts: PlayOptions = {}): boolean {
    const def = SOUNDS[key];
    if (!def || def.channel === 'music' || def.channel === 'ambient') return false;
    const ctx = this.ctx;
    if (!ctx || !this.ready || !this.synth) return false;
    const now = ctx.currentTime;
    const n = this.calls++;
    let end: number;
    const v = this.reserve(key, def, now);
    if (!v) return false;
    v.gain.gain.value = (def.gain ?? 1) * (opts.volume ?? 1);
    let out: AudioNode = v.gain;
    if (opts.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = opts.pan;
      p.connect(v.gain);
      out = p;
    }
    if (def.src.kind === 'synth') {
      const recipe = SFX[def.src.id];
      if (!recipe) return false;
      end = recipe(this.synth, out, now + 0.005, opts, n);
    } else if (def.src.kind === 'url') {
      const buf = this.decoded.get(def.src.url);
      if (!buf) {
        void this.load(def.src.url);
        return false;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = Math.pow(2, (opts.pitch ?? 0) / 12);
      src.connect(out);
      this.synth.track(src);
      src.start(now);
      end = now + buf.duration;
    } else return false;
    v.end = end;
    return true;
  }

  /** 우선순위·상한 검사 후 소리 하나 자리(이득 노드)를 만든다 */
  private reserve(key: string, def: SoundDef, now: number): Voice | null {
    const ms = now * 1000;
    const priority = def.priority ?? 5;
    const a = allocate(this.voices, { key, channel: def.channel, priority, maxInstances: def.maxInstances ?? 4, minGapMs: def.minGapMs ?? 0, now: ms }, this.lastPlayed.get(key));
    if (!a.ok) return null;
    for (const id of a.evict) this.release(id, now);
    this.lastPlayed.set(key, ms);
    const gain = this.ctx!.createGain();
    gain.connect(this.buses[def.channel]);
    const v: Voice = { id: this.nextVoiceId++, key, channel: def.channel, priority, startedAt: ms, gain, end: now + 2 };
    this.voices.push(v);
    return v;
  }

  /** 소리 하나를 짧게 줄여 끊는다 */
  private release(id: number, now: number): void {
    const v = this.voices.find((x) => x.id === id);
    if (!v) return;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setValueAtTime(v.gain.gain.value, now);
    v.gain.gain.linearRampToValueAtTime(0, now + 0.03);
    v.end = now + 0.05;
    // 상한 계산에서는 바로 뺀다(정리는 tick이 끝 시각을 보고 한다)
    v.startedAt = -Infinity;
    v.priority = -1;
    v.key = '';
  }

  // ------------------------------------------------------------ 목소리(웅얼거림)

  /** 대사 글자가 하나 나올 때 부른다. 화자 id(NPC id 또는 'hero'), 대사, 글자 위치(코드 포인트) */
  speak(speaker: string, line: string, index: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.ready || !this.synth) return;
    const syl = syllable(voiceFor(speaker, this.hero), line, index);
    if (!syl) return;
    const now = ctx.currentTime;
    // 글자 타이핑(28ms)보다 음절이 길어서 너무 촘촘하면 하나 건너뛴다
    if (now - this.lastVoiceAt < syl.dur * 0.62) return;
    this.lastVoiceAt = now;
    const v = this.reserve('voice', { channel: 'voice', src: { kind: 'synth', id: 'voice' }, label: '', priority: 6, maxInstances: 2 }, now);
    if (!v) return;
    v.end = this.voiceSyllable(voiceFor(speaker, this.hero).wave, syl, v.gain, now + 0.003);
  }

  private voiceSyllable(wave: OscillatorType, syl: Syllable, out: GainNode, t: number): number {
    const s = this.synth!;
    const ctx = s.ctx;
    const f = midiToFreq(syl.midi);
    const o = ctx.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(f, t);
    if (syl.glide) o.frequency.exponentialRampToValueAtTime(f * Math.pow(2, syl.glide / 12), t + syl.dur);
    const env = ctx.createGain();
    const peak = 0.32 * syl.gain;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.008);
    env.gain.setValueAtTime(peak, t + syl.dur * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, t + syl.dur);
    const f1 = filter(s, 'bandpass', syl.f1, 4);
    const f2 = filter(s, 'bandpass', syl.f2, 5);
    const g2 = ctx.createGain();
    g2.gain.value = 0.6;
    const body = filter(s, 'lowpass', 1800);
    const bg = ctx.createGain();
    bg.gain.value = 0.35;
    o.connect(f1).connect(env);
    o.connect(f2).connect(g2).connect(env);
    o.connect(body).connect(bg).connect(env);
    env.connect(out);
    s.track(o, [f1, f2, g2, body, bg, env]);
    o.start(t);
    o.stop(t + syl.dur + 0.02);
    return t + syl.dur + 0.03;
  }

  // ------------------------------------------------------------ 덕킹

  /** 대사·컷신 중에 음악을 줄인다(on) / 되돌린다 */
  setDuck(on: boolean): void {
    const level = on ? DUCK_LEVEL : 1;
    if (level === this.duck) return;
    this.duck = level;
    this.note(`duck ${on ? 'on' : 'off'}`);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const p = this.duckNode.gain;
    p.cancelScheduledValues(t);
    p.setValueAtTime(p.value, t);
    p.linearRampToValueAtTime(level, t + (on ? 0.25 : 0.8));
  }

  // ------------------------------------------------------------ 음악

  /** 음악 바꾸기(같은 키면 아무것도 안 함). null = 무음. fade = 크로스페이드 초 */
  playMusic(key: string | null, fade = 1.5): void {
    if (key !== null && SOUNDS[key]?.channel !== 'music') {
      this.note(`music ? ${key} (모르는 키)`);
      return;
    }
    if (key === this.wantMusic) return;
    this.note(`music ${this.wantMusic ?? '∅'} → ${key ?? '∅'} (${fade.toFixed(1)}s)`);
    this.wantMusic = key;
    if (!this.ctx) return;
    this.fadeOutCurrent(fade);
    if (key) this.startMusic(key, fade);
  }

  get musicKey(): string | null {
    return this.wantMusic;
  }

  private fadeOutCurrent(fade: number): void {
    const pb = this.current;
    if (!pb || !this.ctx) return;
    const t = this.ctx.currentTime;
    const end = t + Math.max(0.05, fade);
    for (const p of [pb.fader.gain, pb.wetFader.gain]) {
      p.cancelScheduledValues(t);
      p.setValueAtTime(p.value, t);
      p.linearRampToValueAtTime(0, end);
    }
    pb.stopAt = end;
    if (pb.song) this.resume.set(pb.key, { bar: pb.bar, at: t });
    pb.file?.stop(end + 0.05);
    this.fading.push(pb);
    this.current = null;
  }

  private startMusic(key: string, fade: number): void {
    const ctx = this.ctx!;
    const def = SOUNDS[key]!;
    const t = ctx.currentTime;
    const fader = ctx.createGain();
    const wetFader = ctx.createGain();
    fader.connect(this.buses.music);
    wetFader.connect(this.reverb);
    const song = def.src.kind === 'song' ? (SONGS[def.src.id] ?? null) : null;
    const wetAmount = song?.reverb ?? 0.3;
    for (const [p, target] of [[fader.gain, def.src.kind === 'song' ? MUSIC_LEVEL : 1], [wetFader.gain, wetAmount]] as const) {
      p.setValueAtTime(0, t);
      p.linearRampToValueAtTime(target, t + Math.max(0.05, fade));
    }
    // 최근에 듣던 곡이면 그 구간 처음부터 이어서
    let bar = 0;
    const r = this.resume.get(key);
    if (song && r && t - r.at < RESUME_SEC) bar = sectionStart(song, r.bar + 1) % (songBars(song) * song.cycle);
    const pb: Playback = { key, song, fader, wetFader, insts: new Map(), bar, nextBarTime: t + 0.08, stopAt: null, notes: 0 };
    this.current = pb;
    if (def.src.kind === 'url') {
      const url = def.src.url;
      void this.load(url).then((buf) => {
        if (!buf || this.current !== pb || !this.ctx) return;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = def.src.kind === 'url' && def.src.loop !== false;
        src.connect(fader);
        this.synth!.track(src);
        src.start();
        pb.file = src;
      });
    }
  }

  /** 곡 재생: 앞으로 ahead초 안에 시작하는 마디를 예약한다 */
  private scheduleSong(pb: Playback, now: number, ahead: number): void {
    const song = pb.song;
    if (!song || !this.synth) return;
    const spb = secondsPerBeat(song);
    const barSec = song.beats * spb;
    // 창이 오래 멈췄다 돌아오면 밀린 마디를 몰아서 치지 않고 지금부터 다시
    if (pb.nextBarTime < now - 0.25) pb.nextBarTime = now + 0.05;
    while (pb.nextBarTime < now + ahead) {
      if (pb.stopAt !== null && pb.nextBarTime > pb.stopAt) return;
      const t0 = pb.nextBarTime;
      for (const e of renderBar(song, pb.bar)) {
        const out = this.instBus(pb, e.inst);
        playNote(this.synth, e.inst, out, t0 + e.t * spb, e.midi, e.dur * spb, e.vel);
        pb.notes++;
      }
      pb.bar += 1;
      pb.nextBarTime += barSec;
    }
  }

  /** 곡 안 악기별 입구(좌우 위치 → 마른 소리 페이더 + 잔향 페이더) */
  private instBus(pb: Playback, inst: InstrumentId): AudioNode {
    let n = pb.insts.get(inst);
    if (n) return n;
    const ctx = this.ctx!;
    const mix = INSTRUMENT_MIX[inst];
    const pan = ctx.createStereoPanner();
    pan.pan.value = mix.pan;
    pan.connect(pb.fader);
    const wet = ctx.createGain();
    wet.gain.value = mix.wet;
    pan.connect(wet).connect(pb.wetFader);
    pb.insts.set(inst, pan);
    n = pan;
    return n;
  }

  // ------------------------------------------------------------ 환경음

  /** 환경음 레이어 목표(키 → 0~1). 없는 레이어는 천천히 줄여 끈다 */
  setAmbient(layers: Record<string, number>): void {
    const same = Object.keys(layers).length === Object.keys(this.wantAmbient).length && Object.entries(layers).every(([k, v]) => Math.abs((this.wantAmbient[k] ?? -1) - v) < 0.02);
    if (same) return;
    this.wantAmbient = { ...layers };
    this.applyAmbient();
  }

  private applyAmbient(): void {
    const ctx = this.ctx;
    if (!ctx || !this.synth) return;
    const t = ctx.currentTime;
    for (const [key, vol] of Object.entries(this.wantAmbient)) {
      const def = SOUNDS[key];
      if (!def || def.channel !== 'ambient') continue;
      const target = vol * (def.gain ?? 1);
      let layer = this.ambient.get(key);
      if (!layer) {
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, t);
        gain.connect(this.buses.ambient);
        layer = { loop: null, gain, vol: 0 };
        if (def.src.kind === 'synth') layer.loop = AMBIENT[def.src.id]?.(this.synth, gain, t) ?? null;
        else if (def.src.kind === 'url') {
          const l = layer;
          void this.load(def.src.url).then((buf) => {
            if (!buf || this.ambient.get(key) !== l || !this.ctx) return;
            const src = this.ctx.createBufferSource();
            src.buffer = buf;
            src.loop = true;
            src.connect(l.gain);
            this.synth!.track(src);
            src.start();
            l.file = src;
          });
        }
        this.ambient.set(key, layer);
        this.note(`ambient + ${key}`);
      }
      if (Math.abs(layer.vol - target) > 0.01) {
        const p = layer.gain.gain;
        p.cancelScheduledValues(t);
        p.setValueAtTime(p.value, t);
        p.linearRampToValueAtTime(target, t + 1.2);
        layer.vol = target;
      }
    }
    for (const [key, layer] of this.ambient) {
      if (key in this.wantAmbient) continue;
      const p = layer.gain.gain;
      p.cancelScheduledValues(t);
      p.setValueAtTime(p.value, t);
      p.linearRampToValueAtTime(0, t + 1.5);
      layer.loop?.stop(t + 1.6);
      layer.file?.stop(t + 1.6);
      const g = layer.gain;
      window.setTimeout(() => g.disconnect(), 1900);
      this.ambient.delete(key);
      this.note(`ambient - ${key}`);
    }
  }

  // ------------------------------------------------------------ 주기 작업

  /** 오프라인 검증 모드에서 주기 작업을 직접 돌린다 */
  pump(): void {
    this.tick();
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || !this.ready) return;
    const now = ctx.currentTime;
    const ahead = typeof document !== 'undefined' && document.hidden ? AHEAD_HIDDEN : AHEAD;
    if (this.current) this.scheduleSong(this.current, now, ahead);
    for (const pb of this.fading) this.scheduleSong(pb, now, ahead);
    // 다 줄어든 곡 정리(잔향 꼬리까지 기다린 뒤 연결을 끊는다)
    this.fading = this.fading.filter((pb) => {
      if (pb.stopAt !== null && now > pb.stopAt + 3.5) {
        pb.fader.disconnect();
        pb.wetFader.disconnect();
        for (const n of pb.insts.values()) n.disconnect();
        return false;
      }
      return true;
    });
    for (const layer of this.ambient.values()) layer.loop?.tick(now, ahead);
    // 끝난 소리 자리 정리
    this.voices = this.voices.filter((v) => {
      if (now > v.end + 0.1) {
        v.gain.disconnect();
        return false;
      }
      return true;
    });
  }

  // ------------------------------------------------------------ 파일 음원

  /** 파일 음원 미리 받기(표에서 url인 소리) */
  load(url: string): Promise<AudioBuffer | null> {
    let p = this.files.get(url);
    if (p) return p;
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    p = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => {
        this.decoded.set(url, buf);
        return buf;
      })
      .catch((e: unknown) => {
        this.note(`load fail ${url}: ${String(e)}`);
        return null;
      });
    this.files.set(url, p);
    return p;
  }

  // ------------------------------------------------------------ 측정·기록

  stats(): EngineStats {
    const voices = { music: 0, sfx: 0, ambient: 0, voice: 0 } as Record<Channel, number>;
    for (const v of this.voices) if (v.key) voices[v.channel]++;
    const ambient: Record<string, number> = {};
    for (const [k, l] of this.ambient) ambient[k] = Math.round(l.vol * 100) / 100;
    return {
      state: this.ctx?.state ?? 'none',
      liveSources: this.synth?.live ?? 0,
      madeSources: this.synth?.made ?? 0,
      voices,
      music: this.current?.key ?? null,
      musicBar: this.current?.song ? barPosition(this.current.song, this.current.bar).barInSong : 0,
      playbacks: (this.current ? 1 : 0) + this.fading.length,
      ambient,
      bufferCache: this.synth?.cacheSize() ?? 0,
      duck: this.duck,
      ...this.level(),
    };
  }

  private level(): { peakDb: number; rmsDb: number } {
    if (!this.ctx) return { peakDb: -Infinity, rmsDb: -Infinity };
    this.meter.getFloatTimeDomainData(this.meterBuf);
    let peak = 0;
    let sum = 0;
    for (const v of this.meterBuf) {
      peak = Math.max(peak, Math.abs(v));
      sum += v * v;
    }
    const db = (x: number) => Math.round(20 * Math.log10(x) * 10) / 10;
    return { peakDb: db(peak), rmsDb: db(Math.sqrt(sum / this.meterBuf.length)) };
  }

  /** 전환 기록(최근 80줄) */
  log(): string[] {
    return [...this.logLines];
  }

  private note(line: string): void {
    const t = this.ctx ? this.ctx.currentTime.toFixed(2) : '-';
    this.logLines.push(`[${t}] ${line}`);
    if (this.logLines.length > MAX_LOG) this.logLines.shift();
  }

  dispose(): void {
    window.clearInterval(this.timer);
    for (const ev of ['keydown', 'pointerdown', 'touchstart'] as const) window.removeEventListener(ev, this.unlockBound, { capture: true });
    void this.ctx?.close();
    this.ctx = null;
    this.synth = null;
    this.current = null;
    this.fading = [];
    this.ambient.clear();
    this.voices = [];
  }
}

export { DEFAULT_SETTINGS };
