// Ollama /api/pull 진행률 스트림(NDJSON) 해석. 순수 모듈.
// 한 줄 = JSON 하나: {"status":"pulling manifest"} → {"status":"pulling <digest>","digest","total","completed"}…
// → "verifying sha256 digest" → "writing manifest" → "success". 실패면 {"error":"..."}.

/** 바이트 조각을 받아 완성된 줄(JSON 객체)만 돌려준다. 깨진 줄은 건너뛴다 */
export function createNdjsonParser() {
  const decoder = new TextDecoder();
  let rest = '';
  const parseLines = (text, flush) => {
    rest += text;
    const lines = rest.split('\n');
    rest = flush ? '' : lines.pop() ?? '';
    const out = [];
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      try {
        const v = JSON.parse(t);
        if (v && typeof v === 'object') out.push(v);
      } catch {
        /* 깨진 줄 무시 */
      }
    }
    return out;
  };
  return {
    /** @param {Uint8Array|string} chunk */
    push: (chunk) => parseLines(typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }), false),
    end: () => parseLines(decoder.decode(), true),
  };
}

/**
 * 레이어별 진행을 모아 전체 진행률을 만든다.
 * @returns {{ add(ev: object): { done: number, total: number, stage: 'manifest'|'download'|'verify'|'success'|'error', error?: string } }}
 */
export function createPullTracker() {
  const layers = new Map();
  let stage = 'manifest';
  let error;
  const snapshot = () => {
    let done = 0;
    let total = 0;
    for (const l of layers.values()) {
      done += Math.min(l.completed, l.total);
      total += l.total;
    }
    return error ? { done, total, stage, error } : { done, total, stage };
  };
  return {
    add(ev) {
      if (typeof ev.error === 'string') {
        stage = 'error';
        error = ev.error;
        return snapshot();
      }
      const status = typeof ev.status === 'string' ? ev.status : '';
      if (typeof ev.digest === 'string' && Number.isFinite(ev.total) && ev.total > 0) {
        const prev = layers.get(ev.digest);
        const completed = Number.isFinite(ev.completed) ? ev.completed : prev?.completed ?? 0;
        layers.set(ev.digest, { total: ev.total, completed: Math.max(prev?.completed ?? 0, completed) });
        if (stage === 'manifest') stage = 'download';
      }
      if (status === 'success') {
        stage = 'success';
        for (const l of layers.values()) l.completed = l.total;
      } else if (status.startsWith('verifying') || status.startsWith('writing') || status.startsWith('removing')) {
        if (stage !== 'success') stage = 'verify';
      }
      return snapshot();
    },
  };
}

/** 0~1 진행률(전체 크기를 모르면 null) */
export function fraction(p) {
  if (!p || !(p.total > 0)) return null;
  return Math.max(0, Math.min(1, p.done / p.total));
}
