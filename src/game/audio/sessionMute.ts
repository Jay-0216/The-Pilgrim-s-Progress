// 이번 세션만 음소거(검증·자동 확인용): URL에 `?mute=1`이 있으면 모든 소리를 0으로.
// 설정 저장값(pilgrims.audio.v1·pilgrims.settings)은 건드리지 않는다 → 다음에 ?mute 없이 열면 원래대로.
// 소리가 나가는 길 세 곳이 이 값을 본다: AudioEngine(게임 음악·효과음), cinematicGain(오프닝·꿈 연출·영상), sharedAudio(타이틀·메뉴).

/** `?mute`, `?mute=1`, `?mute=true` → true. `?mute=0`/`false`나 없으면 false */
export function parseMuteParam(search: string): boolean {
  const v = new URLSearchParams(search).get('mute');
  if (v === null) return false;
  return v === '' || v === '1' || v.toLowerCase() === 'true';
}

let cached: boolean | null = null;

/** 페이지를 연 주소 기준(처음 한 번 읽고 기억) */
export function isSessionMuted(): boolean {
  if (cached === null) cached = typeof location !== 'undefined' && parseMuteParam(location.search);
  return cached;
}
