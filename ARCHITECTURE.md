# ARCHITECTURE

천로역정 액션 RPG의 코드 구조. 결정과 이유는 DECISIONS.md, 진행은 TASKS.md.

## 1. 레이어 (가장 중요한 원칙)
```
┌ 렌더/입력/UI (Phaser 4 + DOM) ─ src/game/: 씬, 스프라이트, 타일맵, 카메라, HUD, 대화창, 타이틀
│        ▲ 상태 읽기        │ 입력 → Command
├ 시뮬레이션 (순수 TS, Phaser·DOM import 금지) ─ src/sim/
│   step(prev, commands, content) → next · 고정 틱 20Hz · 시드 RNG · WorldState는 JSON 직렬화 가능
├ 서비스 (비동기, 시뮬 밖) ─ src/ai/(로컬 AI 대화), src/save/(IndexedDB 저장)
└ 콘텐츠 데이터 (JSON) ─ src/content/: 맵·몬스터·아이템·스토리·동작
```
- 게임 상태는 `step()`으로만 바뀐다. 키·마우스·UI·AI 답은 모두 `Command`가 된다.
- `Math.random` 금지(`src/sim/core/rng.ts`). 같은 시드·같은 입력이면 같은 결과(tests/base.test.ts).
- AI 답은 화면 대사일 뿐 상태를 바꾸지 않는다(DECISIONS T4).

## 2. 폴더
| 경로 | 내용 |
|---|---|
| `src/sim/core` | `createWorld`·`step`, WorldState·Command 타입, 시드 RNG |
| `src/sim/systems` | 이동·충돌, 대화, NPC 이동, 동료 따라오기(party·companions), 전투(combat*), 동료 전투 보조(companionAssist: 동료마다 `companions.json`의 assist로 치기·유인·치료), 가방·음식, 지닌 물건 효과(relics: 짐·갑옷이 걸음·구르기·달리기·받는 피해·공격을 바꾼다), 사물 사용(interact), 자세(bodyPose), 마법의 땅 졸음 게이지(drowse: 수치는 `src/content/drowse.json`, 상태는 `WorldState.drowse`, 동료와 대화를 열면 줄어든다) |
| `src/sim/story` | 스토리 엔진: 조건·컷신 액션 실행·주인공 이름·검사기. 도감 열기는 `codex` 액션 = 플래그 `codex_<id>`(저장 형식 그대로). 물건 쓰기는 `use` 트리거(가방의 '쓰기'), 되풀이할 이벤트는 `repeat`(use·talk만). 엔딩 조각(`endings.ts`)은 플래그 조건 붙은 narrate 액션 |
| `src/sim/content` | 콘텐츠 타입, Tiled 맵 읽기, 몬스터·NPC 검사기 |
| `src/content` | 콘텐츠 JSON과 묶음(`index.ts`의 `CONTENT`·`GAME_CONTENT`). 도감 `codex.json`, 갈림길 기록·에필로그 `endings.json`, 동료 `companions.json`. 게임 맵 `GAME_MAPS`(`maps/<지역>.json`, 생성물), 인물 `npcs/ch*.json`, 컷신 `events/ch*.json`. `CONTENT`는 임시 맵만 쓰는 기본 테스트용, `GAME_CONTENT`가 실제 게임 |
| `src/game` | Phaser 씬(`scenes/WorldScene.ts`), 전투 화면·HUD, 컷신 표시(story), 소리 합성(audio), 대화·가방·설정·저장 메뉴(ui), 타이틀·월드 선택(title), 어두운 맵의 막(`darkness.ts`, 규칙은 `darknessRule.ts`), 졸음 막대(`ui/drowseHud.ts`) |
| `src/save` | 저장 봉투·검증·마이그레이션·IndexedDB·월드 여러 개 |
| `src/settings` | 설정(음량·키·흔들림·글자 크기·AI 모드)과 키 배치 |
| `src/ai` | 로컬 AI(Ollama) 자유 대화: 프롬프트·입력 거르기·답 정리 |
| `src/cinematic` | 컷신 부품(길게 눌러 건너뛰기, 화질 조절). 옛 오프닝 연출은 걷어냈고, 핵심 장면 컷신(2단계 이후)에서 다시 쓴다 |
| `electron/` | 데스크탑 창·보안·로컬 AI 설치 도우미 |
| `tools/` | `item-icons.mjs`(원작 물건 16px 아이콘), `assetManifest.mjs`(그림 해시 → `src/content/assetVersion.json`), `placeholder-map.mjs`(임시 맵), `maps/`(지역 맵 생성기: `lib.mjs` 글자 범례·자동 타일, `regions/ch*.mjs` 지역별 글자 그림, `build.mjs`. 문에 `need`를 주면 그 스토리 플래그가 켜져야 열리는 잠긴 문) |

## 3. 흐름
1. `src/game/main.ts` → 타이틀(`title/titleScreen.ts`): 이어하기 / 새로 시작 / 월드 선택 / 설정.
2. `WorldScene`: 저장이 있으면 그 상태, 없으면 `createWorld(12345, CONTENT)`. 임시 맵 `placeholder`의 `start` 장소에서 시작.
3. 매 프레임 `runFixedSteps`가 쌓인 Command로 20Hz `step()`을 돌리고, 화면은 두 틱 사이를 보간해 그린다.
4. NPC 그림: 시트가 6장뿐이라 NPC는 `look`(시트 이름)과 `tint`(색)로 겉모습을 고른다.
5. 컷신: `story.json`의 이벤트가 조건(단계·플래그·장소)에 맞으면 시뮬이 액션을 하나씩 진행, `game/story`가 대사·페이드·카메라를 그린다. 지금 `story.json`은 단계 `start` 하나뿐(이야기는 2단계부터).

## 4. 저장
- IndexedDB `pilgrims-progress`: `worlds`(이름·만든 때·마지막 플레이·플레이 시간) · `saves`(키 `월드id/main`, 쓰기 직전 것은 `월드id/backup`) · `backups`.
- 봉투: `{ format: 'pilgrims-progress-save', savedAt, world: {id, name}, state: WorldState }`. 버전은 `state.schemaVersion`(지금 1).
- 읽기: 봉투 확인 → 순차 마이그레이션 → 검증(`validate.ts`, 모르는 필드 거부) → 콘텐츠와 맞추기(없어진 아이템·NPC 정리).
- 개발 중 정책: 첫 외부 플레이 빌드 전까지 `SCHEMA_VERSION = 1` 고정. 상태 모양이 바뀌면 검증기가 옛 개발 저장을 거부한다(새로 시작). 그 뒤부터는 버전을 올리고 `migrate.ts`에 변환 + `validate.ts` + 픽스처 테스트.
- 우리의 마을 저장(`our-village-save`)은 "다른 게임 저장"으로 안내만 한다.

## 5. 테스트
- `npm test`(Vitest). 시뮬·저장·설정·소리 규칙은 Node에서 돈다.
- `tests/base.test.ts`: 새 월드 → 걷기·맵 끝 충돌 → NPC 대화 → 컷신 → 저장 왕복을 한 번에 본다.
- `tests/helpers.ts`: 시험용 NPC `GUIDE`(길잡이)와 `withGuide()`, 몬스터를 임시 맵에 놓는 `withSpawns()`.
- 보스 테스트는 우리의 마을 보스 정의를 `tests/fixtures/bossDusk.json`으로 두고 쓴다(게임 콘텐츠에는 없음).
