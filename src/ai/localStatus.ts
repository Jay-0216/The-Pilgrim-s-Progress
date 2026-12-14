/**
 * 설정 > AI 탭의 로컬 AI 상태 표시(순수). 메인 프로세스의 세부 단계를 화면의 다섯 상태로 묶는다:
 * 꺼짐 / 설치 필요 / 설치 중(진행률) / 준비됨 / 오류.
 */
import type { SetupState } from './desktopBridge';

export type UiKind = 'off' | 'needs-install' | 'installing' | 'ready' | 'error';

export interface UiStatus {
  kind: UiKind;
  /** 상태 배지 글자 */
  badge: string;
  title: string;
  detail: string;
  /** 0~100, 모르면 null */
  percent: number | null;
  /** 진행 단계 n/전체(설치 중일 때만) */
  step: { index: number; count: number } | null;
  /** 큰 버튼 글자(null이면 버튼 없음) */
  action: string | null;
  canCancel: boolean;
}

type BusyPhase = 'downloading' | 'verifying' | 'installing' | 'starting' | 'pulling' | 'testing';
const STEPS: { phase: BusyPhase; title: string }[] = [
  { phase: 'downloading', title: 'Ollama 설치 파일 받는 중' },
  { phase: 'verifying', title: '설치 파일 확인 중(해시·서명)' },
  { phase: 'installing', title: 'Ollama 설치 중' },
  { phase: 'starting', title: 'Ollama 시작 중' },
  { phase: 'pulling', title: '모델 받는 중' },
  { phase: 'testing', title: '연결 테스트 중' },
];

const GB = 1024 ** 3;
const MB = 1024 ** 2;

export function formatBytes(n: number): string {
  if (n >= GB) return `${(n / GB).toFixed(1)}GB`;
  return `${Math.max(0, Math.round(n / MB))}MB`;
}

const SOURCE_TEXT: Record<SetupState['modelSource'], string> = { forced: '지정됨', chosen: '직접 고름', default: '기본', auto: '설치된 모델 자동 선택', missing: '' };

/** "gemma4-e4b-same (설치된 모델 자동 선택)" */
export function modelText(s: Pick<SetupState, 'modelLabel' | 'modelSource'>): string {
  const src = SOURCE_TEXT[s.modelSource] ?? '';
  return src ? `${s.modelLabel} (${src})` : s.modelLabel;
}

export function describeSetup(s: SetupState | null, aiOn: boolean): UiStatus {
  const base = { percent: null, step: null, canCancel: false } as const;
  if (!aiOn) {
    const avail = s?.phase === 'ready' ? ` 로컬 AI는 준비돼 있어(${modelText(s)}). 아래에서 '로컬 AI'를 고르면 바로 써.` : '';
    return { ...base, kind: 'off', badge: '꺼짐', title: '로컬 AI 꺼짐', detail: `자유 대화는 정해진 대사로 대신 답해.${avail}`, action: null };
  }
  if (!s) return { ...base, kind: 'needs-install', badge: '확인 중', title: '상태 확인 중…', detail: '', action: null };
  const stepIndex = STEPS.findIndex((x) => x.phase === s.phase);
  if (stepIndex >= 0) {
    const p = s.progress;
    const percent = p && p.total > 0 ? Math.min(100, Math.floor((p.done / p.total) * 100)) : null;
    const amount = p && p.total > 0 ? `${formatBytes(p.done)} / ${formatBytes(p.total)}` : '';
    const detail: string = ({
      downloading: amount,
      verifying: '공식 파일과 같은지, Ollama Inc. 서명이 있는지 확인하고 있어.',
      installing: '설치 창이 뜨면 그대로 진행해 줘. Windows가 확인을 물으면 직접 골라 줘.',
      starting: 'Ollama를 켜고 응답을 기다리는 중이야.',
      pulling: amount ? `${s.modelLabel} · ${amount}` : `${s.modelLabel} 준비 중`,
      testing: '모델을 처음 불러올 때는 1분 가까이 걸릴 수 있어.',
    } satisfies Record<BusyPhase, string>)[s.phase as BusyPhase];
    return {
      kind: 'installing',
      badge: '설치 중',
      title: STEPS[stepIndex]!.title,
      detail,
      percent,
      step: { index: stepIndex + 1, count: STEPS.length },
      action: null,
      // 설치 프로그램 실행 중에는 끊지 않는다(중간에 끊으면 망가질 수 있음)
      canCancel: s.phase !== 'installing',
    };
  }
  switch (s.phase) {
    case 'checking':
      return { ...base, kind: 'needs-install', badge: '확인 중', title: '상태 확인 중…', detail: '', action: null };
    case 'not-installed':
      return { ...base, kind: 'needs-install', badge: '설치 필요', title: '로컬 AI가 아직 없어', detail: 'Ollama(로컬 AI 실행 프로그램)와 모델을 이 PC에 설치하면 NPC와 자유롭게 대화할 수 있어.', action: '로컬 AI 설치·연결' };
    case 'not-running':
      return { ...base, kind: 'needs-install', badge: '연결 필요', title: 'Ollama가 꺼져 있어', detail: '설치는 돼 있어. 버튼을 누르면 켜고 연결해.', action: '로컬 AI 연결' };
    case 'no-model':
      return { ...base, kind: 'needs-install', badge: '모델 필요', title: `${s.modelLabel} 모델이 없어`, detail: 'Ollama는 켜져 있어. 모델만 받으면 돼.', action: '모델 받고 연결' };
    case 'cancelled':
      return { ...base, kind: 'needs-install', badge: '취소됨', title: '설치를 멈췄어', detail: '받던 모델은 다음에 이어서 받아.', action: '다시 시작' };
    case 'ready':
      return { ...base, kind: 'ready', badge: '연결됨', title: `모델: ${modelText(s)}`, detail: `로컬 AI 준비됨${s.version ? ` · Ollama ${s.version}` : ''}. NPC에게 말을 걸어 봐.`, action: null };
    case 'error':
    default:
      return { ...base, kind: 'error', badge: '오류', title: '설치·연결에 실패했어', detail: s.error?.message ?? '알 수 없는 오류가 났어.', action: '다시 시도' };
  }
}
