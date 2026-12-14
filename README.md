# 천로역정 (The Pilgrim's Progress)

존 버니언 『천로역정』 1부를 따라가는 2D 탑다운 픽셀 액션 RPG. 웹 우선(Phaser 4), 데스크탑은 Electron.

지금은 **1단계(기반 옮기기)** 까지다. 「우리의 마을」(blackout 저장소 `feat/npc-dialogue`, 커밋 8bdf3d0)에서 UI와 기반 시스템만 가져왔다. 게임을 켜면 타이틀 → 임시 풀밭 맵에서 걷고, 가방을 열고, 전투 조작을 해 볼 수 있다. 이야기·지역·인물은 2단계부터 넣는다(TASKS.md).

## 실행
Node.js 20 이상(개발은 22에서 확인).
```bash
npm install
npm run dev        # 개발 서버 http://localhost:5173
npm test           # 테스트(Vitest)
npm run typecheck  # 타입 검사
npm run build      # 웹 빌드 → dist/
npm run desktop:dev   # 데스크탑 창으로 실행(Electron, 첫 실행 때 약 360MB 내려받음)
```
- `npm run assets`: `public/assets`의 PNG가 바뀌면 캐시용 해시 표(`src/content/assetVersion.json`)를 다시 쓴다.
- `npm run map:placeholder`: 임시 맵(`src/content/maps/placeholder.json`)을 다시 만든다.
- 소리는 파일 없이 코드(Web Audio)로 합성한다. 브라우저 정책 때문에 첫 키·클릭 뒤에 켜진다. 주소에 `?mute=1`을 붙이면 이번 세션만 소리가 꺼진다.

## 조작(기본값, 설정에서 바꿀 수 있음)
- **이동** WASD/방향키, Shift 누르고 있으면 달리기
- **말 걸기·사용** E, **가방** B 또는 Tab, **메뉴** M(저장·설정·월드 내보내기·타이틀로), **정지** P
- **전투**: J 공격(3단 콤보) · K 구르기 · L 돌진 베기 · ; 또는 F 반격 · H 빠른 음식 먹기. 마우스는 좌클릭 공격, 우클릭 돌진 베기, Space 구르기
- 돌진 베기·반격은 원래 이야기 속에서 배우는 기술이라 지금은 개발 서버에서 **F2**로 해금한다
- 컷신 대사는 E/Space/Enter로 넘기고, Esc를 길게 누르면 건너뛴다

## 로컬 AI로 NPC와 자유 대화(선택)
플레이어 PC의 Ollama + Gemma 4 E4B로 답한다(개발자 비용 0). 데스크탑 앱은 설정 > AI에서 설치·연결, 웹 개발 서버는 Ollama를 켜고 `ollama pull gemma4:e4b` 뒤 `npm run dev`. 자세한 것은 [docs/LOCAL_AI.md](docs/LOCAL_AI.md). AI 답은 화면 대사일 뿐 게임 상태를 바꾸지 않는다.

## 데스크탑 앱(Windows)
```bash
npm run desktop:preview  # 웹 빌드 후 패키징 없이 Electron으로 실행
npm run desktop:build    # release/ 에 설치 파일(PilgrimsProgress-Setup-*.exe)·portable exe
```
- 저장은 `%APPDATA%\PilgrimsProgress`(개발은 `PilgrimsProgress-dev`). 우리의 마을 저장과 섞이지 않는다.
- 검증용: `PILGRIMS_PROFILE=test`로 실행하면 `%APPDATA%\PilgrimsProgress-test`를 쓰고 소리가 꺼진다.
- 코드 서명이 없어 다른 PC에서는 SmartScreen 경고가 뜰 수 있다.

## 문서
- [ARCHITECTURE.md](ARCHITECTURE.md) 구조 · [DECISIONS.md](DECISIONS.md) 결정 · [TASKS.md](TASKS.md) 진행 · [docs/ASSET_SPEC.md](docs/ASSET_SPEC.md) 그림 규격 · [docs/COMBAT.md](docs/COMBAT.md) 전투(우리의 마을 기준 문서) · [CLAUDE.md](CLAUDE.md) 작업 규칙
