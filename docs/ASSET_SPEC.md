# ASSET_SPEC — 이미지 규격

> **천로역정 메모(2026-12-14)**: 이 저장소에는 그림 생성 스크립트(`tools/art`, `tools/map`)가 없다. 아래에서 "원본"으로 적힌 스크립트는 blackout 저장소에 있다. 남은 그림은 타일셋 `village.png`, 주인공(`avatar/`, `sprites/player*`, `portraits/player.png`), 몬스터 시트, 아이템 5개(`items/`), UI(`ui/icons.png`, `fx/slash.png`)뿐이고, 계절 타일셋·마을 맵·로고는 없다. 그림을 바꾸면 `npm run assets`로 해시 표만 다시 쓴다. 파일 규격(칸 크기·행 순서·표식 색)은 그대로 유효하다.

## 현재 에셋: Claude 제작 버전 (F3)
지금 게임에 들어간 그림은 Claude가 `tools/` 스크립트로 만든 픽셀 아트다(완성 에셋으로 사용 가능, 임시 도형 아님). GPT 에셋은 **아래 "게임이 읽는 파일" 규격만 지키면 파일 교체만으로** 들어간다.

| 파일 | 규격 | 원본(소스 데이터) |
|---|---|---|
| `public/assets/sprites/<id>.png` (player, molly, dubu, fin) | 프레임 **32x48**, 5열(idle, walk1~4) × 4행(down, left, right, up) = 160x192, 투명 배경, 발바닥 = 프레임 위에서 46px, 발 그림자 포함 | `tools/art/characters.mjs` 머리·몸통 템플릿 + 팔/다리/망토/검 절차 합성 |
| `public/assets/portraits/<id>.png` | 40x40, 둥근 카드 배경 포함. 대화창이 6em으로 확대(pixelated) | 같은 파일의 `buildPortrait` (정면 상반신) |
| `public/assets/tilesets/village.png` | 32x32 타일, 16열 그리드, 간격·여백 0 | `tools/art/tiles.mjs` |
| `public/assets/tilesets/village_{spring,summer,autumn,winter}.png` | `village.png`와 **같은 크기·같은 타일 번호**(바깥 타일만 계절 그림). 게임은 계절에 맞는 장을 쓴다(`village.png`는 Tiled 편집·미리보기용). 용량: 봄 55.9KB · 여름 55.1KB · 가을 63.4KB · 겨울 96.4KB(기본 55.1KB, 합계 +271KB) | `tools/art/seasons.mjs`(기본 타일셋 → 계절 색 변환·장식). GPT 에셋으로 바꿀 때도 4장 모두 같은 그리드로 |
| `src/content/maps/weatherTiles.json` | 날씨 연출이 쓰는 타일 gid(실내 창문: 창 유리 안에만 비·눈이 보인다. 유리 = 타일 안 (9,8) 14x14px) | `tools/build-assets.mjs` |
| `src/content/maps/village.json` | Tiled JSON(1.10), 40x30, 타일셋 내장(외부 .tsx 불가 — Phaser 제약) | `tools/map/village.mjs` |
| `src/content/maps/{player_home,molly_home,dubu_home,shop,inn}.json` | 실내 Tiled JSON, 같은 타일셋 | `tools/map/interiors.mjs` (그림: `tools/art/interior.mjs`) |

재생성: `npm run assets` (결정적: 다시 돌려도 바이트 동일). 확대 미리보기·맵 전체 렌더: `npm run assets -- --preview <폴더>`.

**캐시 무효화(필수)**: `npm run assets`는 마지막에 `public/assets`의 모든 파일 내용 해시(sha1 앞 10자)를 `src/content/assetVersion.json`에 쓴다(`tools/assetManifest.mjs`). 게임 코드는 에셋 경로를 반드시 `assetUrl('tilesets/village.png')`(`src/game/assetUrl.ts`)로 감싸 `?v=해시`를 붙인다. 맵 JSON은 번들에 들어가 바로 바뀌는데 타일셋 PNG가 브라우저 캐시에 남으면 타일 번호가 어긋나 그림이 뒤섞이기 때문이다. 에셋을 다시 만들면 새로고침 한 번으로 맞는 그림이 나온다. 생성물과 매니페스트는 함께 커밋한다. `tests/assetVersion.test.ts`가 매니페스트와 실제 파일 해시가 같은지, `src/game`의 `.png` 경로가 모두 `assetUrl`을 거치는지 확인한다. GPT 에셋으로 파일만 바꿀 때도 `npm run assets`(또는 `node -e "import('./tools/assetManifest.mjs').then(m=>m.writeAssetManifest('.'))"`)로 매니페스트를 다시 쓴다.

### 주인공 종이 인형 레이어 (A15)
주인공은 고정 시트(`sprites/player.png`, 기본 외모 참고용으로 계속 생성)가 아니라 레이어를 게임에서 합성한다(DECISIONS T76·T77).

| 파일 | 규격 | 원본 |
|---|---|---|
| `public/assets/avatar/<조각>.png` | **192x768**: 열 6(idle·walk1~4·앉기) × 32px, 행 16 = 띠 4(다리·몸통·팔·머리) × 방향 4(down·left·right·up) × 48px. 조각 = `body`, `hair_<모양>`(+모자 밑 `hair_<모양>_hat`), 옷 아이템 id | `tools/art/avatar.mjs` |
| `public/assets/avatar/shadow.png` | 32x48 한 칸, 발 그림자(모든 칸 공통) | 같은 파일 |
| `public/assets/items/<옷 id>.png` | 16x16 옷 아이콘(레이어 색·모양에서 생성) | `buildClothingIcon` |
| `src/content/avatarArt.json` | 모자가 머리카락을 누르는지(`cutsHair`) | 생성물 |

- 합성 순서: 띠마다 몸 → 하의 → 신발 → 상의 → 머리카락 → 모자, 그다음 칸마다 외곽선(#2e2130, 불투명 픽셀의 상하좌우 빈칸), 마지막에 그림자 위에 올린다. 띠를 나누는 이유: 옆모습은 팔이 몸통 위, 정면은 몸통 아래 줄(바지)이 다리 위.
- 외곽선·그림자는 레이어에 넣지 않는다(합성 뒤 한 번). 레이어는 불투명 픽셀만.
- 피부(`body`)는 표식 색 `#f7d3b0 #dba985 #f2a5a0`, 머리카락은 `#7a4b2c #58321d #a8714a`로 그린다(= 기본 외모 색). 게임이 `avatar.json`의 색 3개로 바꿔 칠하므로 **표식 색을 다른 곳에 쓰면 안 된다**.
- 기하는 `characters.mjs`와 같다: 머리 템플릿 16폭 기준(턱 행 = 프레임 27행), 몸통 12폭 x=10(상의 0~7행, 하의 8행부터), 팔 3폭, 다리 4폭. 하의 `legs`(엉덩이부터 덮는 다리 행 수), 신발 `rows`(다리 끝 몇 행), 모자 `cut`(모자를 쓰면 머리카락 템플릿 위 3행을 지움).
- 빌드는 기본 외모(복숭아 피부·부스스 밤색·여행자 셔츠·청바지·가죽 신)를 합성해 기존 player 시트와 **픽셀이 하나라도 다르면 멈춘다**. GPT 레이어로 바꿀 때도 이 규격(띠·표식 색)을 지키면 코드 변경 없이 들어간다.

### 동작 시트 (Z9c)
휘두르기·앉기·요리·낚시·쓰러짐처럼 **자세가 있는 동작**은 걷기 시트와 별개의 시트에 프레임을 따로 그린다. 통째 회전·기울이기 트윈은 쓰지 않는다(도구도 손에 그려진 프레임).

| 파일 | 규격 | 원본 |
|---|---|---|
| `public/assets/sprites/<id>_act.png` (player·molly·dubu·fin·dandan·ondol·bau) | 칸 **48x48**, 열 = `src/content/motions.json`의 `frames` 순서, 행 4(down, left, right, up). 서 있는 그림은 걷기 칸(32폭)을 가운데(x+8)에 둔 것과 같은 기준: 가운데 x 24, 발 바닥 y 45(원점 y 46). 누운 그림은 down·right 행 = 머리 오른쪽, left·up 행 = 왼쪽 | `tools/art/motions.mjs` — 걷기와 같은 머리·몸통 템플릿 + 포즈 표 `POSES`(팔·다리·도구 위치). 누운 프레임은 `tools/art/lying.mjs`·`lyingParts.mjs`(아래 「누운 자세」) |
| `public/assets/avatar/act/<조각>.png`, `act/shadow.png` | 주인공 레이어용. 가로 48×프레임수, 세로 48×띠 6×방향 4. 띠 순서 `back`(먼 팔·망토·베개·바닥에 퍼진 머리카락·뒷면 도구) → `legs` → `torso` → `head` → `arm`(가까운 팔) → `prop`(도구·이불). 그림자는 프레임·방향마다 달라 시트 한 장으로 | 같은 파일 `pieceKit`. 기본 외모 합성이 `player_act.png`와 거의 같아야 빌드가 통과(허용 60px: 겹친 팔·발의 앞뒤 순서 차이) |
| `src/content/motions.json` | `frames`(열 순서) · `motions`(동작 → [프레임, ms] 목록, `loop`) · `rodTips`(낚싯줄 나가는 곳, 발 기준 오프셋) | `MOTIONS`·`motionData` |

- 프레임(33): 칼 3(wind·slash·through) · 도끼 2 · 곡괭이 2 · 괭이 2 · 물뿌리개 2 · 씨뿌리기 2 · 맞음 1 · 바닥 앉기 3(idle·warm·poke) · 요리 3 · 낚시 4(back·cast·wait·reel) · 넘어짐 2(trip1·2) · 일어남 2(getup1·2) · 엎드림 2(flat·wiggle) · 기절 1 · 잠 2.
- 동작(`MOTIONS`): `sword_swing`·`chop`·`mine`·`till`·`water`·`sow`·`hurt`·`sit_fire`(루프)·`cook`(루프)·`fish_cast`·`fish_wait`·`fish_reel`·`fall`·`down`(루프)·`getup`·`sleep`(루프)·`faint`. 동작 ↔ 프레임 매핑을 바꾸려면 `MOTIONS`만 고치면 된다.
- 새 프레임: `POSES`에 한 줄(손 위치 `[앞, 위]`, 도구 `tool`+`ang`, 몸 낮춤 `dy`·기울임 `lean`, 다리 `legs`) 추가 → `npm run assets`. 앞·뒷모습은 같은 값에서 투영해 자동으로 만들고, 어색하면 `v: { down: {…}, up: {…} }`로 방향별 덮어쓴다.
- 누운 그림의 눈 감기는 머리 템플릿의 눈 글자(`e`·`w`) 덩어리에서 맨 아랫줄만 남겨 만든다.

#### 누운 자세 (flat·wiggle·faint·sleep1/2·trip2·getup1)
서 있는 그림을 눕히거나 돌리지 않고, 탑다운에서 내려다본 몸을 부품으로 조립한다. 좌표는 머리 오른쪽 기준(왼쪽 행은 좌우 반전).
- **머리**: 얼굴이 화면을 보게 둔 걷기 머리 템플릿(엎드림은 뒤통수)을 행 단위로 살짝 기울인다. 기절·넘어짐은 벌어진 입.
- **윗몸·골반**: 누운 전용 템플릿 `lyingParts.mjs`(윗몸 12x12, 골반 n x 12, 세로 = 먼 어깨 → 가까운 옆구리 그늘). 주인공 상의 7·하의 6종은 `front`(반듯이)·`back`(엎드림) 두 장, NPC는 `NPC_LYING`(핀의 깔린 망토·바우의 등 방패 포함). **새 옷·새 NPC를 더하면 이 표에도 넣어야 한다**(없으면 빌드가 멈춘다).
- **팔다리**: `LYING_POSES`의 관절 경로(엉덩이-무릎-발, 어깨-손). 색·반바지·장화 길이는 걷기와 같은 키트를 따른다.
- **바닥**: 퍼진 머리카락(`HAIR_SPREAD` 길이 0~3, 머리색을 따라감), 잠은 베개 + 몸 모양 이불, 그림자는 머리+몸 두 타원.
- GPT 에셋으로 교체할 때는 위 `<id>_act.png`(또는 레이어) 규격만 지키면 코드 변경 없이 들어간다.

### 캐릭터 프레임 32x48 결정 (32x32와 비교)
같은 머리 템플릿으로 32x32 압축판(몸통 6행·다리 5행)과 32x48판을 잔디 위에 나란히 그려 비교했다. 32x32는 머리가 키의 절반을 넘어 몸통·다리가 3~4px로 눌리고, 두부의 밀짚모자 챙·핀의 망토와 검·몰리의 앞치마 치마가 겹쳐 읽히지 않았다. 32x48은 캐릭터 키가 약 35px(타일 1.1개)로 타일 대비 과하지 않으면서 모자·머리 장식이 들어갈 위쪽 여백이 남는다. → **32x48 확정** (DECISIONS T18).

### 캐릭터 그리는 법(템플릿)
- 머리(정면·옆·뒤)와 몸통은 한 글자 = 한 픽셀인 문자열 배열. 글자는 캐릭터 팔레트 키(`s` 피부, `h` 머리카락, `c` 상의 …, 파일 머리 주석 참고), `.`는 투명. 오른쪽은 왼쪽을 좌우 반전.
- 걷기 4프레임: 몸 위아래 1px 흔들림, 디딤발/든발(다리 길이 2px 차), 팔 흔들기. 외곽선(#2e2130)은 마지막에 자동으로 두른다.
- 성격 표현: 플레이어(갈색 머리·주황 셔츠·등가방), 몰리(주황 올림머리·분홍 블라우스·흰 앞치마·보라 치마), 두부 영감(밀짚모자·흰 눈썹과 수염·실눈·멜빵 작업복), 핀(삐죽 금발·씩 웃는 얼굴·빨간 튜닉·파란 망토·등에 멘 검).

### 맵 구조 (Tiled에서 열어 편집 가능)
- 레이어: `ground`(잔디·흙길·광장·물·밭 지형) / `deco`(캐릭터 아래: 벽·나무 줄기·울타리·작물·소품·숲) / `overhead`(캐릭터 위: 지붕·나무 잎·가로등 머리) / `collision`(숨김, 빈칸 아님 = 칸 전체 막힘: 물·숲·실내 벽) / `places`(이름 있는 점 오브젝트 = NPC 일과 장소·`player_home` 시작점) / `warps`(문) / `colliders`(숨김, px 직사각형 = 그림 모양 충돌 상자, 원본 `tools/art/tiles.mjs` `COLLIDERS`) / `interactables`(px 직사각형, type = 사물 종류: hot·seat·crop·flower·look·bed). 그림을 바꾸면 그 물건의 `COLLIDERS` 상자도 그림 아랫부분(바닥 닿는 곳)에 맞춰 고친다.
- 지형 경계: 흙길·광장·물·밭·숲마다 8방향 이웃 조합 47종 타일을 모두 만들어 둔다. 손 편집 시 경계 타일은 직접 골라야 한다(Tiled 지형 브러시 메타데이터는 아직 없음 — TASKS F4).
- 건물: 지붕 맨 윗줄은 통과 가능(뒤로 지나가면 지붕에 가려짐), 나머지 지붕·벽은 막힘. 문 앞 한 칸이 장소 점.
- 문: 건물 맨 아랫줄의 문 칸은 통과 가능하고 `warps` 레이어(점, 속성 `to`)에 있다. 실내는 행0 천장 끝 · 행1~2 벽면(벽지·징두리) · 바닥 · 마지막 행 아래벽, 아래벽의 현관 매트 한 칸이 출구. 벽면 물건(창문·책장·벽난로 등)은 벽면 행에만, 바닥 물건은 바닥에만 놓도록 생성기가 검사한다.
- **주의**: 맵 원본은 지금 `tools/map/village.mjs`·`tools/map/interiors.mjs`다. Tiled에서 고친 뒤 `npm run assets`를 돌리면 덮어써진다(DECISIONS T22).

---

# GPT 이미지 제작 규격 (초안, 사전 테스트 후 확정)

기준: 32x32 타일, 탑다운(3/4 뷰), 스타듀·동숲 느낌의 밝고 따뜻한 픽셀아트.
**중요**: GPT는 진짜 픽셀 격자가 아닌 "픽셀 느낌" 이미지를 만든다. 받은 파일은 `tools/`의 복원·정렬 후처리를 거쳐야 게임에 쓸 수 있다. 후처리 전 원본은 `assets_raw/`에 보관(수정 이력 기록 = 저작권 대비).

## 공통 규칙
- 스타일: 아웃라인 있는 픽셀아트, 부드러운 파스텔 팔레트, 안티앨리어싱·그라데이션·블러 금지
- 팔레트: 전체 약 32색 이내로 통일(최종 팔레트는 사전 테스트 후 확정)
- 광원: 왼쪽 위에서 비춤
- 배경: 투명 PNG 요청. 투명이 불안정하면 순수 마젠타(#FF00FF) 단색 배경 → 후처리에서 제거
- 생성은 가능한 큰 해상도(예: 캐릭터 시트 1024 이상)로 받고 후처리에서 32px 격자로 복원

## 사전 테스트 (해상도·스타일 확정용) — 먼저 이것만 요청
| # | 요청 | 확인할 것 |
|---|---|---|
| T-1 | 캐릭터 1명(플레이어), 4방향 idle 각 1컷 | 방향 일관성, 격자 복원 성공 여부 |
| T-2 | 같은 캐릭터 걷기 4프레임 × 아래 방향 | 프레임 간 크기·기준선 정렬 |
| T-3 | 타일 6종(잔디, 흙길, 물, 돌바닥, 나무 바닥, 울타리) | 이음새(타일링) |
| T-4 | NPC 3명 + 타일 3종 한 장면 | 스타일 일치 |
평가: 복원 성공률, 4방향/프레임 일관성, 후처리 수정 시간. (캐릭터 프레임은 32x48로 확정됨 — 위 참고)

## A. 캐릭터 스프라이트시트 (플레이어·NPC 공통)
- 프레임: 32x48 (확정)
- 방향: 아래(front), 위(back), 왼쪽, 오른쪽 4방향
- 애니메이션: idle 1 + walk 4 → 방향당 5프레임
- 시트 레이아웃: 가로 5열(idle, walk1~4) × 세로 4행(down, left, right, up) = 160x192px
- 앉은 포즈: `<id>_sit.png` 가로 4열(down, left, right, up) × 1행 = 128x48px. 몸을 5px 낮추고 다리를 접는다. 발 기준점은 걷기 시트와 같다
- 동작 시트(`<id>_act.png`)는 아래 "동작 시트" 절. 쓰러짐·눕기도 그 시트의 직접 그린 프레임이다(예전 회전 합성 `poseSheet.ts`는 없어짐)
- 발 기준점: 모든 프레임에서 가로 중앙, 위에서 46px(아래 2px는 그림자 여유)
- 후속: 공격 4프레임, 도구 사용, 감정(표정 아이콘은 별도 UI 에셋)
- 게임 적용: `this.load.spritesheet(key, path, {frameWidth: 32, frameHeight: 48})`, 행=방향, 열=프레임
- 프롬프트 초안(영어):
  > Pixel art character sprite sheet, top-down 3/4 view RPG, cute cozy farming-sim style, clean 1px dark outline, flat shading, limited pastel palette, no anti-aliasing, no gradients. Single character: [설명]. Grid of 5 columns × 4 rows: columns = idle, walk1, walk2, walk3, walk4; rows = facing down, facing left, facing right, facing up. Each cell identical size, character feet aligned to the same baseline and centered. Transparent background.

## B. 타일셋
- 타일 32x32, 이음새 없이 타일링, 지형 전환(autotile)은 후속
- 1차: 잔디, 흙길, 물, 돌바닥, 나무 바닥, 울타리 (+ 계절 변형은 후속)
- 게임 적용: Tiled 타일셋(32x32) → Phaser 타일맵 로드
- 프롬프트 초안: `Seamless tileable 32x32 pixel art tile, top-down RPG, [지형], cozy farming-sim palette, no anti-aliasing, flat colors, tile edges must connect when repeated.`

## C. 건물·오브젝트
- 건물은 32px 배수(예: 집 128x128), 투명 배경, 입구 위치 명시
- 오브젝트(나무, 바위, 상자, 가구)는 32/64px 단위

## D. 아이템 아이콘
- 32x32, 투명 배경, 인벤토리·드롭 공용

## E. UI 그래픽
- 대화창·버튼·패널은 9-slice 가능한 프레임 + 별도 아이콘. 구체 규격은 UI 설계(Phase 4 이후) 때 정의

## 후처리 파이프라인 (tools/에 구현 예정)
1. 격자 감지·정렬 → 2. 팔레트 양자화 → 3. 32px 블록 대표색 다운스케일 → 4. 프레임 크기·발 기준점 검증 → 5. 타일 이음새 검사 → 6. 스프라이트시트 합치기
- 후보 도구: proper-pixel-art(MIT), Spritefusion Pixel Snapper(MIT), 수작업 보정

## 에셋 교체 정책
지금은 Claude 제작 에셋(위)을 쓴다. GPT 이미지가 오면 규격 검증(크기, 프레임 정렬, 팔레트, 투명 배경) 후 같은 경로의 파일을 교체한다. 타일셋을 바꿀 때는 타일 번호가 맵 JSON과 맞아야 하므로 맵도 함께 갱신한다.
