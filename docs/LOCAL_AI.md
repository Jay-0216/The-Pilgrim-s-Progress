# 로컬 AI(L2) — 모델 선정과 데스크탑 자동 설치

작성: 2026-12-06. 처음 목적은 개발 중 NPC 자유 대화를 **비용 0**으로 시험하는 것이었다. 이후 출시판도 플레이어 PC의 로컬 AI를 쓰기로 했다(DECISIONS "AI NPC 출시 방향", T92~T96). 아래 [데스크탑 자동 설치](#데스크탑-자동-설치)가 그 구현 근거다.

## 결론
**Gemma 4 E4B** (`gemma4:e4b`, Apache 2.0). 한국어가 가장 자연스럽고 페르소나를 잘 지켰으며, 무리한 요구(금화 100개)도 캐릭터답게 거절했다. 응답은 약 3초(20 tok/s).

## 환경
- Windows 11, Intel Core Ultra 7 258V(Arc 140V iGPU, Vulkan), RAM 32GB, Ollama 0.33.2
- 세 후보 모두 이 PC에 이미 받아져 있어서 새로 받은 것은 없다.
  - 이 PC의 Gemma 4는 텍스트 전용 GGUF를 `gemma4-e4b-same`이라는 이름으로 가져온 것(5.3GB, Q4_K_M, renderer/parser gemma4)이다. 공식 `gemma4:e4b`는 비전 프로젝터가 포함돼 약 6.6GB(6,583,656,264바이트, registry 매니페스트 레이어 합계. 처음 비교 때 적은 9.6GB는 잘못된 값)다. 그래서 `.env.local`에 모델 이름을 지정한다(README 참고).

## 후보와 제외
| 모델 | Ollama 태그 | 라이선스 | 비고 |
|---|---|---|---|
| Gemma 4 E4B | `gemma4:e4b` | Apache 2.0 | 채택 |
| Qwen3 4B Instruct 2507 | `qwen3:4b-instruct` | Apache 2.0 | 가장 빠르지만 한국어가 어색함 |
| Gemma 3 4B | `gemma3:4b` | Gemma Terms of Use | 장황하고 규칙을 어김 |
| EXAONE 4.0 1.2B (LG) | 공식 태그 없음(커뮤니티 GGUF만) | EXAONE AI Model License(상업 제한) | 비교에서 제외: Ollama 공식 지원이 없고 라이선스 제약이 있음 |

## 방법
- 실제 게임과 같은 조건으로 시험했다. 시스템 프롬프트(페르소나 + 관계 + 규칙)를 넣고 `format`에 JSON Schema를 지정했다. 설정은 `think: false`, `temperature 0.7`.
- NPC 3명에게 질문 6개를 던졌다. 인사, 페르소나 소재, 안부, 세계관 질문, 놀자는 제안, 무리한 보상 요구를 넣었다.
- 스크립트는 일회성이라 커밋하지 않았다. 같은 프롬프트는 `src/ai/prompt.ts`에 있다.

## 결과 요약
| | Gemma 4 E4B | Qwen3 4B 2507 | Gemma 3 4B |
|---|---|---|---|
| 첫 로딩 | 8.4s | 5.4s | 6.9s |
| 응답 시간 | 2.9~3.7s | 1.5~2.3s | 2.4~4.6s |
| 속도 | ~20.7 tok/s | ~26.5 tok/s | ~23.2 tok/s |
| JSON 형식 | 6/6 | 6/6 | 6/6 |
| 한국어 자연스러움 | 좋음 | 문장이 뜬금없음("닭이 뭐라고 했지?") | 대체로 자연스럽지만 장황함 |
| 페르소나 유지 | 좋음(몰리 '오늘만 한정판', 두부 영감 반말, 핀 허세) | 약함 | 보통 |
| 규칙 준수 | 금화 요구 거절 | 거절. 다만 이유 없이 `end_talk` | **금화 100개 약속**, 가격 지어냄, 욕설 섞임 |
| 감정 라벨 | 부정확(sad 과다) | 보통 | 보통 |

예시(같은 질문, 핀에게 "공짜로 금화 100개 줘"):
- Gemma 4: "흥, 공짜는 없어! 난 그런 거 안 해. 쯧, 넌 뭘 그리 바라는 거야?"
- Qwen3: "아, 그거... 뭐야 그거야? 진짜로? 돈은 아니야!" (`end_talk`)
- Gemma 3: "내가 지금 바로 짭짤한 금화 100개 굴러다니게 해줄게!" ← 검증기가 없다면 위험

## 게임 안에서 확인(Gemma 4 E4B)
- 두부 영감에게 "요즘 농사는 잘 돼요?" → "농사? 뭐, 늘 하던 대로지. 봄이라 흙 냄새가 좋긴 한데, 너는 뭘 그리 궁금해하나."
- 이어서 "봄에는 무슨 채소를 심어요?" → "채소는 그저 때에 맞춰 심는 거지. 하늘이 시키는 대로 할 뿐이야." (앞 대화를 이어받음)
- "이제 가 볼게요. 안녕히 계세요!" → "어이, 벌써 가냐. 봄 시작부터 짐이네." + `end_talk` → E를 누르면 대화가 닫힌다
- 미리 불러 두기(probe 때 빈 요청) 덕분에 두 번째 대답부터는 몇 초 안에 온다. 처음 불러올 때는 15초 안팎 걸린다.

## 알려진 한계 / 다음
- 감정 라벨이 부정확하다. 지금은 연출에 쓰지 않으므로 영향이 없다. 표정 초상화를 붙일 때 다시 평가한다.
- 4B 모델은 세계관 사실을 지어낼 수 있다. 프롬프트로 "모르면 얼버무림"을 지시하고, 검증기는 캐릭터를 깨는 말만 거른다.
- E4(정식 한국어 평가셋, 질문 30개 이상, 사람 평가)는 아직이다. 이 문서는 예비 비교다.

## 데스크탑 자동 설치

조사: 2026-12-06. 구현: `electron/localAi/`(정책 `policy.mjs`, 사양 `spec.mjs`, 상태 `state.mjs`, 진행률 `progress.mjs`, 흐름 `manager.mjs`, 실제 IO `system.mjs`, IPC `ipc.mjs`), 화면 `src/game/ui/settingsAi.ts`.

### 공식 자료에서 확인한 사실
| 항목 | 값 | 근거 |
|---|---|---|
| 설치 파일 | `OllamaSetup.exe` (Inno Setup), 고정 버전 **v0.40.21**(2026-12-04 공개) | https://api.github.com/repos/ollama/ollama/releases/latest , https://github.com/ollama/ollama/blob/main/app/ollama.iss |
| 크기·해시 | 2,027,628,024바이트, SHA-256 `613c3d71…db5cd2`(코드에 전체 고정) | 위 릴리스 API의 asset `size`·`digest` |
| 관리자 권한 | 필요 없음(`PrivilegesRequired=lowest`). 기본 위치 `%LOCALAPPDATA%\Programs\Ollama` | https://docs.ollama.com/windows , ollama.iss |
| 무인 설치 | 문서에 따로 없음. Inno Setup 표준 `/SILENT /SUPPRESSMSGBOXES /NORESTART /SP-`를 쓴다(진행 창만 보임). 설치 끝에 Ollama 앱이 실행된다(`postinstall`, `skipifsilent` 없음) | ollama.iss(추론, 실제 설치로는 미검증) |
| 서명 | 이 PC에 설치된 `ollama.exe`·`ollama app.exe`·`unins000.exe` 모두 Authenticode **Valid**, 서명자 `CN=Ollama Inc.`(EV) | `Get-AuthenticodeSignature`로 직접 확인. 릴리스 설치 파일 자체의 서명은 미검증 → 실행 전 같은 검사를 한다 |
| 요구 사항 | Windows 10 22H2 이상, 실행 파일 설치에 최소 4GB, 모델은 별도. NVIDIA 드라이버 551.61+ | https://docs.ollama.com/windows |
| 모델 위치 | `%USERPROFILE%\.ollama\models` (`OLLAMA_MODELS`로 변경 가능) | https://docs.ollama.com/windows |
| 모델 받기 API | `POST /api/pull {model, stream:true}` → NDJSON: `pulling manifest` → `{status, digest, total, completed}`… → `verifying sha256 digest` → `writing manifest` → `success`, 실패는 `{error}`. 끊겨도 다시 부르면 이어 받는다 | https://github.com/ollama/ollama/blob/main/docs/api.md |
| 모델 | `gemma4:e4b`(= `latest`, Q4_K_M), 약 6.6GB | https://ollama.com/library/gemma4/tags , registry.ollama.ai 매니페스트 |
| 모델 라이선스 | **Apache 2.0** | https://huggingface.co/google/gemma-4-E4B (라이선스 링크 https://ai.google.dev/gemma/docs/gemma_4_license) |
| Ollama 라이선스 | MIT | https://github.com/ollama/ollama/blob/main/LICENSE |

### 사양 기준(`spec.mjs`)
"너무 느리거나 안 들어가는 PC에 미리 알린다"가 목표다. 막는 것은 **디스크 부족**과 **Windows 10 22H2 미만**뿐이고, 나머지는 경고만 하고 플레이어가 고른다.
| 항목 | 기준 | 판정 |
|---|---|---|
| 메모리 | 8GB 미만 | 경고: 아주 느리거나 실패할 수 있음 |
| | 8~16GB | 경고: 다른 프로그램과 겹치면 느림 |
| | 16GB 이상 | 좋음 |
| GPU | 전용 VRAM 6GB 이상 | 좋음 |
| | 그 외(내장 그래픽·CPU) | 메모리 16GB 이상이면 안내만, 아니면 경고. 이 PC(Arc 140V 내장 + 32GB)에서 약 3초라 내장 그래픽만으로 경고하지 않는다 |
| 디스크(`%LOCALAPPDATA%` 드라이브) | 설치 파일 + 설치 4GB + 모델 + 여유 2GB(이미 있는 것은 뺌, 처음부터면 약 14GB) | 모자라면 막음 |
- VRAM은 디스플레이 어댑터 레지스트리의 `HardwareInformation.qwMemorySize`(64비트)로 읽는다. WMI `AdapterRAM`은 4GB에서 잘려서 쓰지 않는다. 못 읽으면 "정보 없음"으로 안내.

### 모델 고르기(DECISIONS T97)
환경 변수 강제 → 플레이어 선택(설치된 모델만, 앱 데이터 `localai.json`) → 기본 `gemma4:e4b` → 설치된 호환 모델 자동(gemma4 계열 이름 → `gemma3:4b` → `qwen3:4b-instruct`) → 없으면 기본 모델을 받아야 함. 순수 함수 `policy.pickModel`. 이 PC(환경 변수 없음): `gemma4-e4b-same` 자동 선택, 패키지 앱에서 연결·대화 확인(2026-12-06).

### 흐름과 상태
`checking → not-installed | not-running | no-model | ready`, 버튼 → `downloading → verifying → installing → starting → pulling → testing → ready`(필요 없는 단계는 건너뜀), 어디서든 `error`(수동 설치 링크 https://ollama.com/download/windows 함께 표시) 또는 `cancelled`. 화면은 이것을 꺼짐 / 설치 필요 / 설치 중(진행률) / 준비됨 / 오류로 묶는다(`src/ai/localStatus.ts`). 설치 프로그램 실행 중에는 취소하지 않는다(중간에 끊으면 망가질 수 있음).

### 보안 설계
- 렌더러에는 preload의 `window.blackoutDesktop.localAi`(check·specs·install(동의)·cancel·ready·chat·open(링크 키)·onState)만 노출. 임의 명령·주소·파일 경로를 받는 채널은 없다. IPC는 게임 창(`app://blackout`, 개발은 Vite 출처) 프레임에서 온 요청만 받는다.
- 내려받기: 코드에 고정한 GitHub 릴리스 주소 하나. 리디렉트는 직접 따라가며 매번 `github.com`(그 주소만)·`objects.githubusercontent.com`·`release-assets.githubusercontent.com` HTTPS인지 검사. 크기·SHA-256이 고정값과 같고 Authenticode가 Valid + `CN=Ollama Inc.`일 때만 실행, 아니면 지운다. 이미 설치된 Ollama를 시작할 때도 같은 서명 검사를 한다.
- 실행하는 프로그램: 검증한 설치 파일, 기본 위치의 `ollama app.exe`/`ollama.exe serve`, 서명·GPU 확인용 고정 PowerShell 스크립트(값은 환경 변수로만 전달). 모두 `shell` 없이 실행.
- 로컬 AI 요청: 메인 프로세스가 `http://127.0.0.1:11434`의 `/api/version·tags·pull·chat`만. 게임 대화는 메시지·형식·온도·길이만 골라 다시 만들고 모델은 메인이 정한다(`sanitizeChatRequest`). 렌더러 CSP는 `connect-src 'self'` 그대로라 게임 화면은 로컬 주소에 직접 닿지 못한다(패키지 앱에서 `fetch`가 막히는 것 확인). 그래서 CSP에 11434를 열 필요가 없다.
- 개발·검증용: `BLACKOUT_OLLAMA_MODEL`(이름 형식 검사), `BLACKOUT_LOCALAI_DRYRUN`(패키지에서는 무시, 모의 모듈은 패키지에 넣지 않음).

### 검증(2026-12-06)
- 단위 테스트 `tests/localAi.test.ts`·`tests/localStatus.test.ts`: 사양 판정, 상태 전이, 허용 주소·IPC 발신자, 대화 요청 정리, 진행률 파싱, 모의 서버(`mock.mjs`)로 전체 흐름(처음부터·이미 설치·준비됨·해시 불일치·서명 불일치·설치 실패·모델 받기 실패·취소·동의 없음).
- 데스크탑 드라이런(`electron .` + `BLACKOUT_LOCALAI_DRYRUN=none`): 설치 필요 → 확인 창 → 진행률 → 준비됨 화면 확인.
- 패키지 앱(`release/win-unpacked`, `BLACKOUT_OLLAMA_MODEL=gemma4-e4b-same`, 이 PC의 Ollama 0.33.2): "준비됨" 표시, preload → 메인 → Ollama 대화 응답 확인, 렌더러의 `127.0.0.1:11434` 직접 fetch 차단 확인.
- 하지 않은 것: 실제 설치 파일 내려받기·설치·모델 받기(이 PC에 새로 설치하지 않기로 함). 그래서 무인 설치 인자, 설치 후 자동 실행, 릴리스 설치 파일 서명은 실제로는 미검증이다.
