// 로컬 AI 설치·연결 상태 전이(순수). 메인 프로세스가 가진 하나의 상태를 렌더러에 그대로 보낸다.
//
//   checking ─checked→ not-installed | not-running | no-model | ready
//   (대기 상태) ─step→ downloading → verifying → installing → starting → pulling → testing ─ready→ ready
//   (진행 중) ─fail→ error · ─cancel→ cancelled
// 단계는 앞으로만 간다(필요 없는 단계는 건너뛴다). 잘못된 사건은 무시하고 같은 상태를 돌려준다.

export const BUSY_STEPS = Object.freeze(['downloading', 'verifying', 'installing', 'starting', 'pulling', 'testing']);
export const IDLE_PHASES = Object.freeze(['not-installed', 'not-running', 'no-model', 'ready', 'error', 'cancelled']);

export const isBusy = (phase) => BUSY_STEPS.includes(phase);

/** @returns {{ phase: string, progress: {done:number,total:number}|null, error: {code:string,message:string}|null }} */
export function initialState() {
  return { phase: 'checking', progress: null, error: null };
}

export function nextState(s, ev) {
  switch (ev.type) {
    case 'check-start':
      return isBusy(s.phase) ? s : { phase: 'checking', progress: null, error: null };
    case 'checked':
      if (s.phase !== 'checking' || !['not-installed', 'not-running', 'no-model', 'ready'].includes(ev.result)) return s;
      return { phase: ev.result, progress: null, error: null };
    case 'step': {
      const to = BUSY_STEPS.indexOf(ev.phase);
      if (to < 0 || s.phase === 'checking') return s;
      const from = BUSY_STEPS.indexOf(s.phase);
      if (from >= 0 && to <= from) return s;
      return { phase: ev.phase, progress: null, error: null };
    }
    case 'progress':
      if (s.phase !== 'downloading' && s.phase !== 'pulling') return s;
      if (!Number.isFinite(ev.done) || !Number.isFinite(ev.total) || ev.done < 0 || ev.total < 0) return s;
      return { ...s, progress: { done: ev.done, total: ev.total } };
    case 'ready':
      return s.phase === 'testing' ? { phase: 'ready', progress: null, error: null } : s;
    case 'fail':
      if (!isBusy(s.phase) && s.phase !== 'checking') return s;
      return { phase: 'error', progress: null, error: { code: String(ev.code), message: String(ev.message) } };
    case 'cancel':
      return isBusy(s.phase) ? { phase: 'cancelled', progress: null, error: null } : s;
    default:
      return s;
  }
}
