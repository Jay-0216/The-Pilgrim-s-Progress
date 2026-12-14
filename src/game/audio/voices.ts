// 동시 재생 관리(순수): 채널 상한·키별 상한·재호출 간격·우선순위 끊기.
import type { Channel } from './types';

/** 채널별 동시 재생 상한 */
export const CHANNEL_LIMITS: Record<Channel, number> = { music: 2, sfx: 20, ambient: 10, voice: 3 };

export interface ActiveVoice {
  id: number;
  key: string;
  channel: Channel;
  priority: number;
  startedAt: number;
}

export interface VoiceRequest {
  key: string;
  channel: Channel;
  priority: number;
  maxInstances: number;
  minGapMs: number;
  now: number;
}

export type Allocation = { ok: false; reason: 'gap' | 'priority' } | { ok: true; evict: number[] };

/**
 * 새 소리를 틀어도 되는지와, 틀려면 끊어야 할 소리 id들.
 * 1) 같은 키가 minGapMs 안에 또 오면 무시 2) 같은 키 상한이면 가장 오래된 같은 키를 끊음
 * 3) 채널 상한이면 우선순위가 가장 낮은(같으면 오래된) 소리를 끊되, 그게 새 소리보다 높으면 새 소리를 버림
 */
export function allocate(active: readonly ActiveVoice[], req: VoiceRequest, lastPlayed: number | undefined): Allocation {
  if (lastPlayed !== undefined && req.minGapMs > 0 && req.now - lastPlayed < req.minGapMs) return { ok: false, reason: 'gap' };
  const evict: number[] = [];
  const same = active.filter((v) => v.key === req.key).sort((a, b) => a.startedAt - b.startedAt);
  if (same.length >= req.maxInstances) evict.push(...same.slice(0, same.length - req.maxInstances + 1).map((v) => v.id));
  const inChannel = active.filter((v) => v.channel === req.channel && !evict.includes(v.id));
  const limit = CHANNEL_LIMITS[req.channel];
  if (inChannel.length >= limit) {
    const victims = [...inChannel].sort((a, b) => a.priority - b.priority || a.startedAt - b.startedAt).slice(0, inChannel.length - limit + 1);
    if (victims.some((v) => v.priority > req.priority)) return { ok: false, reason: 'priority' };
    evict.push(...victims.map((v) => v.id));
  }
  return { ok: true, evict };
}
