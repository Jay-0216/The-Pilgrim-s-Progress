// 소리 표: 키 → 채널·원본(합성기 또는 파일 URL)·우선순위. 게임 코드는 이 키로만 소리를 부른다.
// 실제 음원으로 바꿀 때는 src를 { kind: 'url', url: 'audio/....ogg' }로 바꾸면 된다(public/ 기준 경로, 음악·환경음은 loop: true).
import type { SoundDef } from './types';

const sfx = (id: string, label: string, extra: Partial<SoundDef> = {}): SoundDef => ({ channel: 'sfx', src: { kind: 'synth', id }, label, ...extra });
const song = (id: string, label: string): SoundDef => ({ channel: 'music', src: { kind: 'song', id }, label, priority: 10 });
const amb = (id: string, label: string): SoundDef => ({ channel: 'ambient', src: { kind: 'synth', id }, label, priority: 8, maxInstances: 1 });

export const SOUNDS: Record<string, SoundDef> = {
  // ---- 배경 음악
  village_day: song('village_day', '마을 낮(봄) — 리코더·기타·피아노'),
  village_night: song('village_night', '마을 밤 — 첼레스타·피아노 자장가'),
  interior: song('interior', '실내(집·가게) — 피아노 왈츠풍'),
  beach: song('beach', '바닷가 — 플루트·마림바·기타 스트럼'),
  forest_edge: song('forest_edge', '숲 가장자리 — 현·피치카토(긴장)'),
  battle: song('battle', '전투 — 현 오스티나토·금관·팀파니'),
  boss: song('boss', '보스 — 오케스트라·합창'),
  festival: song('festival', '축제 — 리코더·아코디언·탬버린'),
  raid: song('raid', '습격 — 긴박한 현·금관·종'),
  title: song('title', '타이틀(따뜻한 밤 마을) — 손가락 기타·오르골'),
  // 출발(9일차): 예전 타이틀 곡(고향의 밤)
  departure: song('departure', '출발(고향의 밤) — 첼레스타·피아노·현'),

  // ---- 환경음
  amb_waves: amb('waves', '파도'),
  amb_wind: amb('wind', '숲 바람'),
  amb_birds: amb('birds', '새소리(낮)'),
  amb_crickets: amb('crickets', '귀뚜라미(밤)'),
  amb_fire: amb('fire', '모닥불·화로 타닥'),
  amb_fountain: amb('fountain', '분수'),
  amb_rain: amb('rain', '비(날씨 준비)'),

  // ---- 걸음
  step_grass: sfx('step_grass', '걸음: 풀', { gain: 0.5, priority: 1, maxInstances: 2 }),
  step_dirt: sfx('step_dirt', '걸음: 흙', { gain: 0.5, priority: 1, maxInstances: 2 }),
  step_wood: sfx('step_wood', '걸음: 나무', { gain: 0.5, priority: 1, maxInstances: 2 }),
  step_sand: sfx('step_sand', '걸음: 모래', { gain: 0.55, priority: 1, maxInstances: 2 }),
  step_stone: sfx('step_stone', '걸음: 돌', { gain: 0.45, priority: 1, maxInstances: 2 }),

  // ---- 문·상호작용
  door: sfx('door', '문 열고 닫기', { priority: 6, maxInstances: 1, minGapMs: 300 }),
  sit: sfx('sit', '앉기', { priority: 4 }),
  stand: sfx('stand', '일어나기', { priority: 3 }),
  fire_crackle: sfx('fire_crackle', '모닥불 타닥(한 번)', { priority: 4 }),
  fire_hot: sfx('fire_hot', '앗 뜨거(모닥불에 닿음)', { priority: 5, minGapMs: 400 }),
  fountain_splash: sfx('fountain_splash', '분수 첨벙', { priority: 5 }),

  // ---- UI·대화
  ui_move: sfx('ui_move', 'UI: 커서 이동', { gain: 0.8, priority: 2, maxInstances: 2, minGapMs: 40 }),
  ui_confirm: sfx('ui_confirm', 'UI: 결정', { priority: 6 }),
  ui_cancel: sfx('ui_cancel', 'UI: 취소', { priority: 6 }),
  ui_deny: sfx('ui_deny', 'UI: 안 됨', { priority: 5, minGapMs: 200 }),
  menu_open: sfx('menu_open', '메뉴·상점 열기', { priority: 6, minGapMs: 100 }),
  menu_close: sfx('menu_close', '메뉴·상점 닫기', { priority: 6, minGapMs: 100 }),
  bag_open: sfx('bag_open', '가방 열기', { priority: 6, minGapMs: 100 }),
  bag_close: sfx('bag_close', '가방 닫기', { priority: 6, minGapMs: 100 }),
  dialogue_next: sfx('dialogue_next', '대화 넘김', { priority: 4, minGapMs: 60 }),

  // ---- 농사
  hoe: sfx('hoe', '괭이질', { priority: 5 }),
  water: sfx('water', '물 주기', { priority: 5 }),
  plant: sfx('plant', '씨앗 심기', { priority: 4 }),
  harvest: sfx('harvest', '수확', { priority: 6 }),

  // ---- 채집·제작
  mine_rock: sfx('mine_rock', '곡괭이로 바위 캐기', { priority: 6, maxInstances: 2 }),
  chop_wood: sfx('chop_wood', '도끼로 나무 베기', { priority: 6, maxInstances: 2 }),
  tree_shake: sfx('tree_shake', '나무 흔들기', { priority: 5 }),
  gather_spent: sfx('gather_spent', '고갈된 지점 헛스윙', { priority: 3 }),
  tool_break: sfx('tool_break', '도구 부서짐', { priority: 8, maxInstances: 1 }),
  craft: sfx('craft', '제작 완성', { priority: 7, maxInstances: 1 }),
  learn_recipe: sfx('learn_recipe', '레시피 배움', { priority: 7, maxInstances: 1 }),
  // ---- 낚시
  fish_cast: sfx('fish_cast', '낚시: 찌 던지기(휙)', { priority: 5 }),
  fish_plop: sfx('fish_plop', '낚시: 찌가 물에 앉음(퐁)', { priority: 4 }),
  fish_nibble: sfx('fish_nibble', '낚시: 쿡쿡', { priority: 5, minGapMs: 120 }),
  fish_bite: sfx('fish_bite', '낚시: 풍덩!', { priority: 8 }),
  fish_catch: sfx('fish_catch', '낚시: 낚았다(팡파르)', { priority: 8 }),
  fish_escape: sfx('fish_escape', '낚시: 도망감', { priority: 6 }),
  cook: sfx('cook', '불에 굽기(지글)', { priority: 6 }),

  // ---- 상점
  coin_buy: sfx('coin_buy', '사기(동전)', { priority: 7 }),
  coin_sell: sfx('coin_sell', '팔기(동전)', { priority: 7 }),

  // ---- 전투
  slash: sfx('slash', '베기', { priority: 6, maxInstances: 3 }),
  hit: sfx('hit', '몬스터 피격', { priority: 7, maxInstances: 4 }),
  hurt: sfx('hurt', '플레이어 피격', { priority: 9, maxInstances: 2 }),
  roll: sfx('roll', '구르기', { priority: 5 }),
  whoosh: sfx('whoosh', '헛손질·돌진 바람', { priority: 3 }),
  dodge_perfect: sfx('dodge_perfect', '완벽 회피', { priority: 8 }),
  counter: sfx('counter', '반격 성공', { priority: 9 }),
  telegraph: sfx('telegraph', '몬스터 공격 예고', { priority: 8, maxInstances: 3 }),
  monster_die: sfx('monster_die', '몬스터 쓰러짐', { priority: 7 }),
  player_down: sfx('player_down', '플레이어 쓰러짐', { priority: 10, maxInstances: 1 }),
  boss_roar: sfx('boss_roar', '보스 포효(페이즈 전환)', { priority: 9, maxInstances: 1 }),
  eat: sfx('eat', '음식 먹기', { priority: 5 }),

  // ---- 컷신 연출(습격 장면)
  story_flick: sfx('story_flick', '컷신: 손가락 튕기기(툭)', { priority: 8 }),
  story_boom: sfx('story_boom', '컷신: 쾅!', { priority: 9, maxInstances: 2 }),
  story_twinkle: sfx('story_twinkle', '컷신: 별이 됨(띵)', { priority: 8 }),
  story_fall: sfx('story_fall', '컷신: 떨어지는 휘파람', { priority: 7 }),
  story_poof: sfx('story_poof', '컷신: 그림자 연기', { priority: 6, maxInstances: 3 }),

  // ---- 날씨(키만 준비. 날씨 시스템이 생기면 쓴다)
  thunder: sfx('thunder', '천둥', { priority: 8, maxInstances: 2 }),
};

/** 걸음 키(바닥재 → 키) */
export const STEP_KEYS = { grass: 'step_grass', dirt: 'step_dirt', wood: 'step_wood', sand: 'step_sand', stone: 'step_stone' } as const;
