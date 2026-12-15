# 프로젝트 규칙 (천로역정 2D 픽셀 액션 RPG)

사용자 글로벌 지침(한국어 반말, 질문 우선, 검증 후 완료 보고)을 따른다. 아래는 이 프로젝트 전용 규칙.

## 기술
- **Phaser 4**(4.x) + TypeScript + Vite + Tiled. **Phaser 3 문법·예제를 그대로 쓰지 말 것**, 불확실하면 공식 문서 확인.
- `src/sim/`은 순수 TS. **Phaser·DOM import 금지**, `Math.random` 금지(시드 RNG 사용). 상태는 JSON 직렬화 가능.
- 모든 입력은 `Command`로. 게임 상태 변경은 `step()`을 통해서만.
- AI(LLM) 출력은 제안일 뿐. 스키마·상태 검증 통과한 행동만 반영. 보상 수치는 코드 표가 결정.
- 개발자 AI API 비용 0 원칙. 키는 코드·로그·커밋에 넣지 않는다.
- 그림은 우리의 마을에서 가져온 생성물 PNG(생성 스크립트는 blackout 저장소에 있고 여기엔 없음). PNG를 바꾸면 `npm run assets`로 해시 표(`src/content/assetVersion.json`)를 다시 쓰고 함께 커밋. 새 그림은 `docs/ASSET_SPEC.md` 규격.
- 맵은 Tiled JSON(`src/content/maps/`). 임시 맵은 `tools/placeholder-map.mjs`, 지역 맵은 `tools/maps/`로 만들고 손으로 고치지 않는다.

## 환경 주의 (Windows)
- 이 PC는 앱 제어 정책이 서명 안 된 네이티브 `.node`를 차단한다. 그래서 **Vite 7 + Vitest 3**을 쓰고 rollup은 `@rollup/wasm-node`로 override(`package.json`). rolldown 기반 Vite 8 / Vitest 5로 올리지 말 것. 정책 우회 시도 금지.

## 명령
- `npm run dev` 개발 서버(5173) · `npm test` · `npm run typecheck` · `npm run build` · `npm run assets` · `npm run map:placeholder` · `npm run maps`(지역 맵)

## 진행 방식
- 단계별로 진행한다(DECISIONS P7, TASKS.md). **사용자가 시작하라고 하기 전에는 다음 단계 코드 작업을 시작하지 않는다.**
- 출처: blackout 저장소 `feat/npc-dialogue`(8bdf3d0). blackout 저장소는 건드리지 않는다.

## 문서
- 결정: `DECISIONS.md` / 구조: `ARCHITECTURE.md` / 진행: `TASKS.md` / 에셋 규격: `docs/ASSET_SPEC.md`
- 중요한 구조·결정이 바뀌면 해당 문서도 함께 갱신. 같은 내용을 여러 곳에 중복 기록하지 않는다.
