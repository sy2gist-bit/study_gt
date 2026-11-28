# study-guide-template

자료(논문·교과서·스캔본)를 **5탭 학습 앱**으로 바꾸는 템플릿입니다.
학습법 → 원문 읽기 → 학습자료 → 카드 암기(FSRS 간격 반복) → 발표/시험 리허설.

```
[뼈대(renderer)] + [내용(content/*.json)] + [과목 어댑터(adapters/*.json)]
```

`renderer/` 는 어떤 과목인지 전혀 모른 채로 동작합니다. 새 과목은 코드를 고치지 않고
`content/`, `adapters/` 에 JSON 파일을 추가하는 것만으로 늘어납니다.

> 이 저장소는 `암기용_스터디가이드_범용화_지시서.md` 라는 설계 문서를 구현한 것으로
> 시작했지만, **그 문서는 이 저장소에 들어 있지 않습니다**(git 히스토리에도 없음).
> 아래 본문에 남아 있는 "지시서 §N" 표기는 그 문서의 절 번호이며, 실제로 따라갈 기준은
> §"폴더 구조"와 `.claude/skills/study-guide-content/references/` 쪽입니다.

## 어느 판을 쓸지 먼저 고르기

같은 앱을 **두 가지로 배포해 두었습니다.** 전제가 정반대(API 키 vs Claude 로그인)라
먼저 고르고 읽는 편이 빠릅니다.

| | **정적 사이트판** (`renderer/`) | **아티팩트판** (`artifact/`) |
|---|---|---|
| 주소 | https://sy2gist-bit.github.io/study_gt/ | https://claude.ai/artifact/FBi9DQHJzpPigVQAedLhFq |
| 쓰려면 | 아무나 (로그인 불필요) | **Claude 계정으로 로그인** |
| 자료 생성에 필요한 것 | 본인의 **Anthropic API 키** + 크레딧 | 없음 — 보는 사람의 Claude에게 물음 |
| 생성 호출 경로 | 브라우저 → `api.anthropic.com` 직접 | `sample` 기능 |
| 만든 자료 저장 | 그 브라우저의 IndexedDB | 계정에 저장 (`db` 기능) |
| 다른 기기에서 이어보기 | ✗ | ✓ |
| 남과 공유 | ✗ (파일로 넣어 재배포해야 함) | ✓ **만든 사람이 골라서** 공개 |
| 카드 진도 | 브라우저마다 하나 | **사람마다 따로** |
| 콘텐츠 1건 크기 상한 | 없음 | 약 240KB |
| CJK 전용 인코딩 PDF | 지원 (cmap 포함) | 추출 품질 떨어짐 (§"알려진 한계") |
| 로그아웃·권한 거부 시 | 해당 없음 | 읽기 전용으로 내려감 |

둘은 **같은 렌더러 코드**를 씁니다. `render.js`·`blocks.js`·`flashcard.js`·`output.js`·
`style.css`·`pdf-range*.js` 는 공용이고, 저장·생성 계층만 갈아끼운 구조입니다.

## 실행 방법 (로컬)

`fetch()` 로 JSON을 읽어오기 때문에 `file://` 로 `index.html` 을 직접 열면 브라우저
보안 정책(CORS)에 막혀 아무것도 뜨지 않습니다. 반드시 웹 서버로 띄워서 열어야 합니다.

```bash
cd study-guide-template
python -m http.server 8000      # Windows 는 py -m http.server 8000
# 브라우저에서:
#   http://localhost:8000/renderer/index.html                      → 콘텐츠 선택 화면
#   http://localhost:8000/renderer/index.html?content=perca-ceas
#   http://localhost:8000/renderer/index.html?content=perca-cantrell-1982
#   http://localhost:8000/renderer/index.html?content=sci-m2-state-change
```

> Windows 에서 `python3` 는 Microsoft Store 별칭 스텁인 경우가 많아 아무것도 안 하고
> 끝납니다(`exit 9009`). `py` 나 `python` 을 쓰거나, 파이썬이 없으면 PowerShell 의
> `System.Net.HttpListener` 로 간단한 정적 서버를 띄우면 됩니다.

**정적 사이트판은 클로드ai 계정도 백엔드 서버도 필요 없습니다** — 로컬 웹서버나 아무
정적 호스팅이면 됩니다. (아티팩트판은 반대로 Claude 런타임 안에서만 온전히 돌아갑니다.)

Node 로 만든 실제 웹앱에 통합할 때는 `renderer/` 를 그대로 정적 자산으로 서빙하고,
`content=<id>` 쿼리 파라미터 대신 라우팅으로 콘텐츠 id를 넘기면 됩니다.

## 새 자료로 만들기

콘텐츠 선택 화면의 **"+ 새 자료로 만들기"** 카드를 누르면, 받은 자료(PDF, 사진/스캔본
JPG·PNG, TXT, MD — 여러 파일 동시 가능)를 올려 기존 콘텐츠와 똑같은 구조로 학습 자료를
만듭니다. 5단계(원문 구조화 → 과목 어댑터 → 학습 모듈 → 카드 → 학습법·리허설)로
진행되며 화면에 단계가 표시됩니다.

### 책 PDF 를 넣었을 때 — 쪽 범위·챕터 고르기

책 한 권을 통째로 넣으면 추출도 오래 걸리고 결과물도 쓸모가 떨어집니다. 그래서 파일을
고르면 PDF 마다 범위를 정하는 칸이 생깁니다 (PDF 가 아닌 파일에는 안 생깁니다).

| 모드 | 언제 쓰나 |
|---|---|
| **챕터 고르기** | PDF 에 북마크(목차)가 있을 때. 챕터별 **실제 쪽 범위**가 함께 표시됩니다 |
| **쪽 직접 적기** | `120-145, 160, 200-212` 형식. 역순(`10-5`)은 뒤집고, 범위를 넘으면 잘라냅니다 |
| 전체 | 짧은 자료 |

- **40쪽을 넘고 목차가 있으면** 자동으로 챕터 모드로 들어갑니다.
- 목차가 없으면 챕터 선택지가 비활성화되고 라벨에 "목차 없음"이라고 이유가 적힙니다.
- 40쪽을 넘는데 전체를 고른 상태면 왜 좁혀야 하는지 경고가 뜹니다.
- 목차를 읽는 중에는 "생성 시작"이 막힙니다.

> **쪽 번호는 PDF 파일 앞에서부터 센 쪽입니다** — 책에 인쇄된 쪽 번호가 아닙니다.
> 표지·목차가 앞에 붙어 있으면 그만큼 밀립니다. 챕터 모드는 북마크가 가리키는 실제
> 위치를 쓰므로 이 문제가 없습니다.

### 정적 사이트판에서 — API 키가 필요합니다

**필요한 것: 사용자 본인의 Anthropic API 키 1개.**

1. https://console.anthropic.com 에서 계정을 만들고(클로드ai 구독과는 **별개 시스템**입니다)
   "API Keys" 메뉴에서 키를 발급받습니다. 소액 크레딧을 충전해야 호출이 됩니다(자료
   하나 생성에 보통 몇백 원~1천 원대 수준의 토큰 비용이 듭니다 — 자료 분량에 따라 다름).
2. "새 자료로 만들기" 모달에 그 키를 붙여넣고, 파일을 선택한 뒤 "생성 시작"을 누릅니다.
3. 파일 추출부터 Anthropic API 호출까지 **전부 이 브라우저 안에서** 일어납니다.

보안 모델:

- API 키는 이 브라우저의 IndexedDB에만 저장됩니다. Anthropic의 `messages` 엔드포인트로만
  전송되고(`anthropic-dangerous-direct-browser-access` 헤더로 브라우저 직접 호출을 허용받음),
  그 외 어떤 서버로도 보내지 않습니다 — 이 프로젝트에는 백엔드 서버가 아예 없습니다.
- 이 사이트 링크를 **다른 사람과 공유**하면, 그 사람도 "새 자료로 만들기"를 쓰려면 자기
  API 키를 넣어야 합니다. 한 사람의 키가 다른 사람에게 전달되지 않습니다(각자 브라우저에
  각자 저장) — 반대로 내 키나 내 API 사용량도 남이 볼 수 없습니다.
- API 키는 결제 수단과 연결된 민감한 값입니다. 공용 컴퓨터에서 쓴 뒤에는 브라우저
  데이터(IndexedDB)를 지우는 것을 권장합니다.

### 아티팩트판에서 — 키가 필요 없습니다

링크를 열고 Claude 계정으로 로그인한 상태면 바로 "생성 시작"을 누를 수 있습니다. 모달에
API 키 입력란 자체가 없습니다(`artifact/` 전체에 `apiKey` 문자열이 없습니다). 생성은
**보는 사람 본인의 Claude 사용량**으로 돌아갑니다 — 링크를 만든 사람이 비용을 내지 않습니다.

- 만든 자료는 **기본적으로 나만 보입니다.** 선택 화면의 "공유하기"를 눌러야 링크를 가진
  모두에게 보이고, "✓ 공유 중"을 다시 누르면 내려갑니다. 재배포가 필요 없습니다.
- 남이 공유한 자료에는 누가 공유했는지 이름이 붙습니다.
- 카드 진도는 사람마다 따로 저장돼, 같은 자료를 여럿이 공부해도 서로 섞이지 않습니다.
- 로그인하지 않았거나 권한이 거부되면 **읽기 전용**이 됩니다 — 이미 있는 자료는 공부할
  수 있지만 새로 만들거나 진도를 저장할 수 없습니다.

### 두 판 공통 주의

- 원문에 없는 내용을 지어내지 않도록 각 생성 단계마다 규칙을 강하게 명시하고 있지만,
  AI가 만든 결과이므로 **생성된 학습자료는 실제 시험 전에 원문과 한 번 대조 확인**하는
  것을 권장합니다.
- 스캔본(사진으로 찍은 페이지)은 텍스트 레이어가 거의 없는 PDF 페이지를 자동으로 이미지로
  변환해 보내므로 따로 처리할 필요가 없습니다. 단, 손글씨나 저화질 사진은 인식률이
  떨어질 수 있습니다. 또 이 경로는 `requestAnimationFrame` 에 의존해서, 추출 중에 다른
  탭으로 전환하면 멈췄다가 돌아와야 재개됩니다.

## 온라인에 올리기 (배포)

**현재 배포 상태:** GitHub Pages 와 Claude 아티팩트 양쪽에 올라가 있습니다. 주소는
§"어느 판을 쓸지 먼저 고르기" 표에 있습니다. 아래는 새로 올릴 때의 절차입니다.

**방법 1 — GitHub Pages** (지금 쓰는 방법)

저장소 루트에 `index.html`, `renderer/`, `content/`, `adapters/` 가 나란히 있으면 됩니다.
Settings → Pages → Branch `main`, 루트로 지정하면 끝이고, 이후에는 `git push` 할 때마다
1분 내로 자동 재배포됩니다. 최상위 `index.html`(리디렉션)과 `_redirects` 덕분에 **사이트
최상위 주소만 열어도** 바로 뜹니다 — `/renderer/` 를 붙일 필요가 없습니다.

**방법 2 — Netlify Drop** (계정 없이도 가능)

https://app.netlify.com/drop 에 `study-guide-template` **폴더째로** 드래그 앤 드롭합니다
(안의 파일들만 따로 끌면 구조가 깨져 "Page not found" 가 뜹니다). `_redirects` 가 최상위
리라이트를 처리합니다.

**방법 3 — Claude 아티팩트**

`artifact/` 는 **단독으로 올라가는 폴더가 아닙니다.** `artifact/index.html` 이 `style.css`,
`blocks.js`, `flashcard.js`, `output.js`, `pdf-range*.js`, `vendor/*` 를 형제 경로로
참조하고 `boot.js` 가 `render.js` 를 주입하므로, `renderer/` 의 파일들과 **한 덩어리로**
올려야 합니다. 게시할 때의 경로 대응은 이렇습니다.

| 게시 경로 | 원본 |
|---|---|
| `index.html`, `runtime.js`, `storage-db.js`, `progress-db.js`, `ingest-sample.js`, `ingest-ui-art.js`, `boot.js` | `artifact/` 의 같은 이름 |
| `style.css`, `blocks.js`, `flashcard.js`, `output.js`, `render.js`, `pdf-range.js`, `pdf-range-ui.js` | `renderer/` 의 같은 이름 |
| `content/*.json`, `adapters/*.json` | 저장소의 같은 경로 |
| `vendor/fsrs.bundle.js`, `vendor/pdfjs/pdf.min.mjs` | `renderer/vendor/` 의 같은 경로 |
| `vendor/pdfjs/pdf-init.mjs` | **`artifact/pdf-init.mjs`** (renderer 것이 아님) |
| `vendor/pdfjs/pdf.worker.min.b64.txt` | `artifact/pdf.worker.min.b64.txt` |

선언해야 하는 기능: `sample`(images 포함), `user`(profile 스코프), `db`. `db` 접근 규칙은
`library` 를 `read: view / write: owner`, `library/{self}` 를 `write: interact` 로 둡니다 —
모두가 공유본을 읽되 자기가 올린 것만 고칠 수 있게 하는 조합입니다.

> **이 조립을 해 주는 스크립트가 저장소에 없습니다 (수동).** 다음에 아티팩트를 갱신할
> 사람이 가장 헤맬 지점입니다. 파일 목록과 기능 선언은 커밋 `da17af8` 본문에도
> 남겨뒀습니다.

## 폴더 구조

```
study-guide-template/
  index.html           사이트 최상위용 리디렉션 페이지 (renderer/ 로 보냄)
  _redirects           Netlify 리라이트 규칙 한 줄
  renderer/            뼈대. 과목 이름이 등장하면 안 됨 (수용 테스트 A). 두 판 공용
    index.html          구조만 (빈 슬롯)
    style.css            카테고리 색은 어댑터가 --cat-color 변수로 주입, CSS는 그 변수만 참조
    render.js             오케스트레이터: content+adapter 로드(정적 파일 → 없으면 저장소) → 탭/진도/네비게이션 구성
    blocks.js              블록 타입 사전 렌더러 (9종) + 콘텐츠 HTML 살균 (§"콘텐츠 HTML 처리")
    progress.js             localStorage 진도 저장 (meta.id 로 네임스페이스 분리) ← 정적 사이트판 전용
    flashcard.js             카드 암기 엔진 + FSRS 간격 반복 (진도는 progress 객체를 통해서만 저장)
    output.js                 발표/시험 리허설 엔진 (타이머·키워드모드·페이스 점)
    storage.js               IndexedDB 레이어 — 콘텐츠/어댑터/API 키 저장 ← 정적 사이트판 전용
    ingest.js                 파일 추출 + Anthropic API 생성 파이프라인 ← 정적 사이트판 전용
    ingest-ui.js               "새 자료로 만들기" 모달 (API 키 입력란 있음) ← 정적 사이트판 전용
    pdf-range.js                PDF 북마크에서 챕터 읽기 + 쪽 범위 문자열 파싱 — 두 판 공용
    pdf-range-ui.js              그 고르기 UI. 스타일을 직접 주입한다(style.css 는 과목 중립이라 안 건드림)
    vendor/fsrs.bundle.js      ts-fsrs v5.4.2 (MIT) 공식 빌드를 그대로 복사 — 직접 구현 안 함
    vendor/pdfjs/               pdfjs-dist v4.10.38 (Apache-2.0) 공식 빌드 — PDF 텍스트/스캔본 추출용
      pdf-init.mjs               단, 이 10줄짜리 로더는 공식 배포물이 아니라 직접 쓴 것
                                 (v4부터 ESM 전용이라 window.pdfjsLib 전역을 만들어줌)
  artifact/            아티팩트판에서 renderer/ 의 저장·생성 계층을 대체하는 파일들
    index.html          아티팩트 진입 페이지 (앱 틀은 <template> 에 두고 boot.js 가 세움)
    runtime.js           db/user/sample 기능을 한 번만 해석해 들고 있는 층. 없으면 읽기 전용으로 내려감
    storage-db.js         storage.js 의 db 판 + 공유 (기본 비공개, "공유" 누른 것만 library/ 로)
    progress-db.js         progress.js 의 db 판. 진도는 사람별 영역이라 소유자도 남의 것을 못 봄
    ingest-sample.js        ingest.js 의 sample 판 — API 키 없이 보는 사람의 Claude 에게 물음
    ingest-ui-art.js         키 입력란 없는 생성 모달 + "만들고 바로 공유" 선택지
    boot.js                   시작 순서: 런타임 해석 → 진도 미리 읽기 → 틀 세우기 → render.js 주입
    pdf-init.mjs               vendor/pdfjs/pdf-init.mjs 자리를 대신함. 워커를 base64 에서 Blob 으로 복원
    pdf.worker.min.b64.txt      그 base64 워커 (약 1.8MB). §"알려진 한계" 참고
  proxy/
    gemini-proxy-worker.js    (보류) Gemini를 나중에 붙일 때 쓸 Cloudflare Workers CORS 프록시 — 지금은 앱에서 쓰지 않음, §"알려진 한계" 참고
  adapters/
    research-paper.json    논문 리뷰 (영어 원문 + 발표 준비)
    science-middle.json    중등 과학 — 새 과목 증명용
  content/
    manifest.json          어떤 콘텐츠가 있는지 목록 (렌더러가 선택 화면을 그릴 때 사용)
    perca-ceas.json         PERCA-CEAS(2026) — 원본 아티팩트를 손실 없이 옮긴 것 (수용 테스트 B)
    sci-m2-state-change.json  중2 과학 '물질의 상태 변화' 샘플 콘텐츠 (수용 테스트 C)
    perca-cantrell-1982.json  PERCA 원조 논문(1982) — study-guide-content 스킬로 생성
  .claude/skills/study-guide-content/
                         자료를 이 저장소의 콘텐츠 JSON 으로 바꾸는 스킬.
                         references/ 에 스키마·블록 타입·어댑터 규칙,
                         scripts/Validate-Content.ps1 에 상호 참조 검증기
```

`adapters/`(2개)와 `content/`(3개)에 미리 담겨있는 것은 **정적 예시**일 뿐입니다.
"새 자료로 만들기"로 생성한 콘텐츠·어댑터는 이 폴더의 파일이 아니라 각 판의 저장소에
들어갑니다 — 정적 사이트판은 브라우저의 IndexedDB(`study-loop`), 아티팩트판은 계정별
`db`(`data/users/<나>/store/...`, 공유본은 `library/<만든이>/items/...`)입니다.

## 콘텐츠 HTML 처리

콘텐츠 JSON의 문자열(`original`, `assist`, 카드 `q`/`a`, 블록 `text` 등)은 **의도적으로
`innerHTML` 로 삽입**됩니다 — 본문 안에 `<b>`, `<sub>`, `<i>` 같은 인라인 서식과
`diagram` 블록의 `<svg>` 를 그대로 쓸 수 있어야 하기 때문입니다. 이건 설계이지 실수가
아니므로, 전부 이스케이프하는 방향으로 "고치면" 기존 콘텐츠가 깨집니다.

대신 삽입 직전에 `blocks.js` 의 `sanitizeHtml()` 이 **실행 가능한 것만** 걷어냅니다:

| 제거 | 유지 |
|---|---|
| `<script>`, `<iframe>`, `<object>`, `<embed>`, `<link>`, `<meta>`, `<base>`, `<form>` | `<b>`, `<sub>`, `<i>` 등 서식 태그 |
| `on*` 이벤트 핸들러 속성 (`onerror`, `onload` …) | `<svg>` 도형과 그 속성 (`viewBox`, `fill` …) |
| `javascript:` URL — 비교 전에 공백·제어문자(U+0000–U+001F)·U+FFFD 를 떼어내므로 `java\tscript:` 류 우회도 걸립니다 (`blocks.js:52`) | 표·목록·이미지 등 일반 마크업 |

브라우저 파서(`DOMParser`)로 한 번 훑는 방식이라 정규식 기반 필터보다 우회가 어렵습니다.
`esc()` 는 `&`/`<`/`>` 에 더해 따옴표(`"`, `'`)도 이스케이프합니다 — `figureCard` 의
`imageUri` 처럼 `esc()` 결과가 속성값 안에 들어가는 자리가 있어서입니다.

> U+FFFD 를 함께 떼는 이유: HTML 파서가 원본의 U+0000 을 U+FFFD 로 바꿔놓기 때문에
> 제어문자 범위만으로는 `java<NUL>script:` 가 걸러지지 않습니다. 브라우저가 URL 에서
> U+FFFD 를 떼어내지는 않아 실행으로 이어지지는 않지만, 쓰레기 href 가 남습니다.

**왜 필요한가:** 직접 저작한 `content/*.json` 은 신뢰할 수 있지만, "새 자료로 만들기"로
들어온 **모델 출력도 똑같은 렌더 경로**를 탑니다. 정적 사이트판은 자기 브라우저 안에서
끝나지만, **아티팩트판에서는 남이 공유한 콘텐츠가 내 화면에서 렌더**되므로 삽입 지점을
한 군데로 모아 막아두는 쪽이 맞습니다.

2026-10-01 당시 정적 콘텐츠 **두 개**의 원시-HTML 문자열 **714개(태그 포함 153개)** 를
전부 통과시켜 파서 라운드트립 결과와 비교했을 때 **변경 0건**이었습니다 — 즉 기존 렌더
결과는 그대로입니다. 이후 추가된 `perca-cantrell-1982.json` 은 이 집계에 포함돼 있지
않습니다(해당 콘텐츠는 생성 시점에 별도로 렌더 확인).

> 새 블록 타입을 추가할 때: 콘텐츠 문자열을 `innerHTML` 로 넣는다면 반드시
> `applyNotation()`(내부에서 살균함) 또는 `B.sanitizeHtml()` 을 거치게 하세요.
> 속성값 자리에는 `B.esc()` 를 쓰면 됩니다.

## 수용 테스트 결과

정적 사이트판(`renderer/`) 기준입니다. **아티팩트판은 아직 이 표를 돌리지 않았습니다**
(§"알려진 한계" 참고).

| # | 테스트 | 결과 |
|---|---|---|
| A | `grep -riE "perca\|RO2\|ceas\|주하이" renderer/` | 실제 도메인 언급 0건. 걸리는 줄은 전부 `text-transform:uppercase` 안의 `perca` 부분 문자열 오탐입니다 — vendor 제외 6줄, 위 명령 그대로(vendor 포함) 9줄 |
| B | `content/perca-ceas.json` + `adapters/research-paper.json` 렌더 | 5탭·진도·카드 66장·발표 리허설 모두 원본과 동일하게 재현됨 (헤드리스 브라우저로 확인) |
| C | `content/sci-m2-state-change.json` + `adapters/science-middle.json` 렌더 | 같은 5탭 흐름이 중2 과학 내용으로 정상 동작 |
| D | 새 과목 추가 | `science-middle.json` 어댑터 + 콘텐츠 파일 추가만으로 동작, renderer/ JS 0줄 수정 |
| E | 카드 진도 지속 | FSRS 카드 상태(`due`/`stability`/`difficulty`)가 `localStorage` 에 저장되어 새로고침 후에도 유지됨 (콘텐츠 id로 네임스페이스 분리) |
| F | 출처 결속 | 카드에 `sourceSpan`(교과서 p./행) 또는 `conceptId`(학습자료 모듈)가 있으면 "📖 원문 보기" 버튼이 뜨고, 클릭 시 해당 모듈로 자동 스크롤 |
| G | 읽기 수준 | `science-middle` 콘텐츠는 중2가 사전 없이 읽을 수 있는 문장으로 작성 |

## 지시서 §7 "빠진 것" 구현 현황

- **§7.1 간격 반복** — `ts-fsrs`(공식 오픈소스, MIT) 그대로 사용. `renderer/vendor/fsrs.bundle.js` 는 npm의
  `ts-fsrs@5.4.2` UMD 빌드를 그대로 복사한 것이며 수정하지 않았습니다.
- **§7.2 진도 저장 범위** — `progress.js` 가 `meta.id` 로 localStorage 키를 네임스페이스
  분리하므로 콘텐츠가 여러 개여도 서로 섞이지 않습니다.
- **§7.3 출처 결속 UI** — 카드에 한해 구현했습니다 (가장 값어치가 큰 지점). 원문 문단
  자체는 이미 "원문 읽기" 탭이 곧 출처이므로 별도 버튼을 달지 않았습니다.
- **§7.4 자기 설명 입력** — 카드 뒤집기 전에 텍스트 입력 → 뒤집으면 모범답안과 나란히
  비교 표시. 최소 형태로 구현했습니다 (자동 채점은 하지 않음).
- **§7.5 취약 지점 집계** — "다시"를 누른 횟수를 카드별로 집계해 상단에 "가장 약한
  항목 3개"로 노출합니다.

## 수정 이력

### 2026-11-27 — Claude 계정만으로 쓰는 공유판 + 책 PDF 범위 선택

- **아티팩트판 추가** (`da17af8`). API 키 없이, 링크를 받은 Claude 계정 사용자가 바로
  쓸 수 있는 판입니다. 생성은 `sample`, 저장은 `db`, 진도는 사람별 영역으로 바뀌었고,
  만든 자료는 기본 비공개이며 "공유"를 누른 것만 공개됩니다. `renderer/` 의 렌더링
  코드는 손대지 않고 저장·생성 계층만 갈아끼웠습니다.
  접근 규칙은 실제로 걸어 확인했습니다 — 소유자 쓰기 성공, Viewer 권한 읽기 성공,
  Contributor 권한으로 남의 서가 덮어쓰기는 거부. 살아있는 페이지의 화면·생성 동작은
  claude.ai 로그인이 필요해 **미확인**입니다.
- **책 PDF 쪽 범위·챕터 고르기** (`8abaf23`). `pdf-range.js` 가 PDF 북마크에서 챕터와
  실제 쪽 범위를 읽고, `pdf-range-ui.js` 가 고르는 칸을 그립니다. 두 판 공용입니다.
  60쪽(북마크 있음)·50쪽(없음) 테스트 PDF 로 확인: 챕터 5개 범위 정확, 3·4장 선택 시
  28–55쪽 28조각 추출, 흩어진 선택 `5, 12-14, 60` 은 5조각이고 각 조각 본문이 그 쪽
  내용과 일치, 역순·범위초과 처리 정상, 무북마크 PDF 는 선택지 비활성 + 경고.
- **`blocks.js` 의 제어 바이트 제거** (`531a420`). 2026-10-02 에 `sanitizeHtml` 을 넣을 때
  `\u0000-\u001F` 가 이스케이프가 아니라 **날것의 제어 바이트**로 들어가 있었습니다.
  동작은 했지만 소스에 NUL 과 0x1F 가 박혀 있었고, 아티팩트 업로드가 거부되며 드러났습니다.
  같은 자리에 U+FFFD 도 제거 대상으로 넣었습니다. `render.js` 는 `DOMContentLoaded` 뒤에
  주입돼도 부팅하도록 고쳤습니다(아티팩트판이 저장 계층을 먼저 준비하기 때문).

### 2026-10-07 — 콘텐츠 추가: PERCA 원조 논문 (1982)

`study-guide-content` 스킬로 만든 첫 콘텐츠입니다. Cantrell &amp; Stedman (1982),
*Geophys. Res. Lett.* 9(8), 846–849 — 오늘날 PERCA의 출발점이 된 4쪽 레터라
`perca-ceas`(2026)와 나란히 보면 44년의 간극이 드러납니다.

- 6섹션 11문단 · 모듈 7개 · 카드 30장(core 7) · 발표 10분 6구간
- 시각자료 **diagram 3 · table 3 · figureCard 1** — 사슬 반응 고리, 장치 블록도,
  Fig.1 재현 도식을 직접 그렸습니다
- **`sourceSpan` 에 실제 쪽 번호(846–849)를 채웠습니다.** PDF를 직접 읽었기에
  가능했고, 카드를 뒤집으면 `📖 p.846` 처럼 쪽수가 버튼에 뜹니다
- 어댑터는 `research-paper` 재사용 (영어 논문 + 발표 준비로 성격이 같음)

원문 대조 단계에서 **지어낸 곳 하나를 잡아 고쳤습니다** — "시제품이 100초를 택한 것은
절충점"이라고 썼는데 논문에 없는 추론이었습니다. "논문은 100초를 고른 근거를 밝히지
않는다"로 바로잡았습니다. 카드도 처음 42장을 만들었다가 4쪽 분량에 과하다고 보고
중복·저수익 12장을 덜어 30장으로 줄였습니다.

### 2026-10-06 — PERCA 콘텐츠 버그 2건 수정 + 출처 결속 복구

`.claude/skills/study-guide-content/` 스킬을 만들면서 함께 넣은 검증 스크립트를
기존 콘텐츠에 처음 돌려봤더니 실제 버그가 나왔습니다.

- **학습법 5단계 링크가 화면을 통째로 비우던 버그** (`content/perca-ceas.json`)
  `{"tab": "script", ...}` 로 돼 있었는데 `script` 는 탭이 아니라 moduleCategory
  id 입니다. `render.js` 의 `showTab("script")` 가 어느 패널과도 맞지 않아 5개를
  **전부** `hidden` 으로 만들어, 그 링크를 누르면 헤더만 남고 본문이 사라졌습니다
  (브라우저로 확인: 보이는 패널 0개). 라벨이 "발표 리허설 탭 열기"였으므로
  `"tab": "output"` 으로 고쳤습니다.
- **`m2` 의 `equation` 블록에 `num`·`meaning` 이 둘 다 `null`** 이라 빈 `<div>` 가
  렌더됐습니다. 채웠습니다 — 내용은 지어내지 않고 `expr` 자체의 주석(`← 순환 고리
  (매 회전 NO2 1개 생성)`)과 바로 위 그림 캡션에 이미 있는 말로만 썼습니다.
- **카드 66장의 `conceptId` 를 전부 채웠습니다.** 전까지 0/66이라 "📖 원문 보기"
  버튼이 하나도 뜨지 않았습니다 — 수용 테스트 F가 `sci-m2` 에서만 참이고 논문
  콘텐츠에서는 거짓이었던 셈입니다. 기준은 "이 카드를 틀렸을 때 어디로 돌아가
  읽어야 가장 도움이 되는가"로 잡았습니다: 반응식·용어 21장→`m5b`, 숫자 15장→`m4`,
  전문가 질문 8장→`m9b`, 수식 7장→`m5`, 그림 해석 6장→`m6`, 한계 4장→`m8`,
  비교표 2장→`m7`, 증폭 원리 2장→`m2`, 배경 1장→`m1`.

207KB JSON 을 통째로 재직렬화하면 전체가 바뀌므로 원문 텍스트를 정밀 치환했습니다 —
실제 변경은 69줄(conceptId 66 + tab 1 + num 1 + meaning 1)뿐입니다.

> `sourceSpan` 은 여전히 `{page: null}` 입니다(아래 "알려진 한계" 참고). 원본
> 아티팩트에 쪽 인용이 없어 지어내지 않았고, `conceptId` 만으로도 출처 결속
> 버튼은 정상 동작합니다.

### 2026-10-02 — "새 자료로 만들기" 오류 메시지 정비

`fetch` 를 가짜 Claude 응답으로 바꿔 생성 파이프라인 전체를 점검하던 중, 실패 경로 두
곳에서 날것의 JS 오류가 모달에 그대로 노출되는 것을 발견해 고쳤습니다. 나머지 실패
경로는 모두 사람이 읽을 한국어 안내였는데 이 둘만 튀었습니다.

- **어댑터 결정 단계(2/5)의 누락된 가드** (`ingest.js`)
  `choice === "existing"` 쪽에는 "존재하지 않는 어댑터 id를 골랐습니다" 가드가 있었지만,
  `else` 쪽에는 아무 검사도 없었습니다. 게다가 `else` 는 `choice` 가 없거나 오타여도
  들어오는 **기본 분기**라, 모델이 스키마를 벗어나면 `adapterResolved` 가
  `undefined`/문자열이 되어 `Cannot set properties of undefined (setting '_isNew')`
  같은 TypeError가 사용자에게 그대로 보였습니다. 어댑터가 객체인지, `id` 가 문자열인지
  확인하고 각각 무엇이 잘못됐는지 알려주도록 했습니다. `id` 를 따로 보는 이유는 그 값이
  IndexedDB의 `keyPath` 이자 콘텐츠가 어댑터를 찾는 열쇠여서, 없으면 저장도 조회도
  조용히 깨지기 때문입니다.
- **JSON 재파싱이 두 번 실패할 때** (`ingest.js`)
  `SyntaxError: Unexpected token 'J' …` 가 그대로 올라왔습니다. `TOO_LONG_MSG` 옆에
  `BAD_JSON_MSG` 를 두고 톤을 맞췄습니다. 원인 파악용으로 원래 오류와 응답 앞부분
  500자는 `console.warn` 에 남깁니다(`blocks.js` 가 알 수 없는 블록 타입을 다루는 방식과 동일).

점검하면서 확인한 정상 동작: 5단계 호출 순서, 요청 헤더 4종, 잘림 재시도
(8192→16384→32768→64000 후 포기), JSON 1회 실패 후 복구, 중단(`AbortError`),
API 오류 전달, IndexedDB 저장·재조회, 생성 어댑터의 탭 라벨·카테고리·표기 규칙 적용.

스캔본 PDF 폴백(텍스트 25자 미만 → 페이지를 이미지로 렌더링)도 확인했습니다. 한 PDF
안에서 페이지별로 갈라지는 것까지 정상입니다 — 2페이지 테스트 PDF에서 긴 텍스트가 있는
1쪽은 텍스트 조각으로, 짧은 2쪽은 952×1347 PNG(scale 1.6)로 변환되어 Anthropic 요청에
각각 `text` 블록과 `image`(base64/png) 블록으로 실렸습니다.

> **알아둘 것 — 백그라운드 탭에서 멈춥니다.** pdf.js의 `page.render()` 는
> `requestAnimationFrame` 으로 구동되는데, 브라우저는 백그라운드 탭에서 rAF를 아예
> 발생시키지 않습니다(`document.hidden === true`). 그래서 **스캔본 PDF 추출 중에
> 사용자가 다른 탭으로 전환하면 그 자리에서 멈추고, 돌아와야 재개됩니다.** 생성이
> 몇 분 걸리는 작업이라 탭을 떠나기 쉬운 상황이므로 걸릴 만합니다. 텍스트 PDF·이미지
> 파일·텍스트 파일 경로는 rAF를 쓰지 않아 영향이 없습니다. 고치려면 렌더링을
> `OffscreenCanvas` + 워커로 옮기거나, 진행 중에는 탭을 떠나지 말라고 안내하면 됩니다.
> (위 검증은 rAF를 `setTimeout` 으로 대체해 pdf.js 코드 경로는 그대로 두고 구동만
> 시키는 방식으로 했습니다.)

### 2026-09-22 — 버그 수정 및 정리

- **카드 암기 탭에서 스페이스바 뒤집기가 동작하지 않던 버그** (`flashcard.js`)
  `_bindActions()` 가 생성자에서 한 번, 첫 `render()` 에서 툴바 버튼(섞기/진행 초기화)을
  만들면서 또 한 번 호출돼 `document` keydown 리스너가 두 개 붙었습니다. 스페이스 한 번에
  `_flip()` 이 두 번 실행돼 카드가 제자리로 돌아왔습니다 — 클릭 뒤집기와 `1`/`2` 키는
  `_rate()` 의 `if (!this.flipped) return` 가드 덕에 멀쩡해서 눈에 잘 안 띄었습니다.
  전역 리스너용 `_bindActions()` 와 툴바 전용 `_bindToolbarActions()` 로 분리해 각각
  한 번씩만 붙도록 고쳤습니다. (수정 전 `_flip` 2회 → 수정 후 1회, 브라우저로 확인)
- **키워드 암송 모드에서 표기 규칙이 적용되지 않던 문제** (`output.js`)
  `applyNotation(k, {})` 로 빈 어댑터를 넘기고 있어 화학식 아래첨자 변환이 빠졌습니다
  (바로 아래 대본 분기는 어댑터를 제대로 넘기고 있었음). `map` 의 `thisArg` 로 어댑터를
  넘기도록 고쳤습니다.
- **DB 버전을 올릴 때마다 사용자 콘텐츠가 지워지던 문제** (`storage.js`)
  `onupgradeneeded` 가 `oldVersion` 을 보지 않고 `contents` 스토어를 무조건 지우고 다시
  만들고 있었습니다. 잘못된 keyPath 수리는 v1→v2 경로에서만 필요하므로
  `event.oldVersion < 2` 조건을 달았습니다. 사용자가 만든 콘텐츠는 이 DB에만 있고 복구
  경로가 없어서(아래 §"알려진 한계" 참고) 앞으로 `DB_VERSION` 을 올려도 보존됩니다.
- **콘텐츠 선택 화면의 부제 처리** (`render.js`)
  길이와 무관하게 `…` 이 붙었고, 이스케이프한 **뒤에** 자르고 있어 `&amp;` 같은 엔티티가
  중간에서 끊길 수 있었습니다. 자르기를 이스케이프보다 먼저 하고, 120자를 넘을 때만
  말줄임표를 붙입니다.
- **콘텐츠 HTML 삽입 경로 정리** (`blocks.js`, `render.js`)
  `sanitizeHtml()` 도입, `esc()` 가 따옴표까지 이스케이프. 자세한 내용과 설계 의도는
  위 §"콘텐츠 HTML 처리" 참고.
- **중첩된 낡은 사본 제거** — `study-guide-template/study-guide-template/` 안에 하루 전
  스냅샷이 통째로(205개 파일, 3.9MB) 들어 있어 삭제했습니다. `README.md`·`ingest.js`·
  `ingest-ui.js` 세 개만 구버전이고 나머지는 바이트 단위로 동일했습니다.
- **git 저장소 초기화** — 이 폴더는 이제 git으로 관리됩니다(`main` 브랜치). 벤더링한
  공식 빌드의 바이트를 보존하려고 `core.autocrlf=false` 를 저장소에 설정했습니다.
  (이 시점에는 원격이 없었습니다. 이후 `origin` 을
  `https://github.com/sy2gist-bit/study_gt.git` 로 연결하고 GitHub Pages 를 켰습니다.)

## 알려진 한계 (다음 작업자를 위한 메모)

### 두 판 공통

- **`content/perca-ceas.json` 의 `sourceSpan` 은 96개 전부 `null`** 입니다. 원본 아티팩트
  자체에 페이지·행 인용이 없었기 때문에(직접 저작한 요약 자료) 없는 값을 지어내지
  않았습니다. 반면 `content/perca-cantrell-1982.json` 은 41개 전부 채워져 있습니다
  (원문 PDF를 직접 읽고 만들어서, 846–848쪽). perca-ceas 쪽은 "📖 원문 보기" 가
  `conceptId` 로만 동작합니다.
- **`math-middle` 등 LaTeX 표기 어댑터**는 스키마 예시만 있고 실제 구현(KaTeX 연동 등)은
  하지 않았습니다. `notation.render` 값 중 `chemical-subscript` 만 동작합니다.
- **자기 설명 입력의 자동 비교/채점**은 없습니다 (사람이 눈으로 비교).
- **모듈 m7(비교표 해설)과 m10(발표 대본)**은 원본 HTML에 표/블록 구조가 없어(설명 문장
  형태였음) `prose` 블록으로 옮겼습니다 — 내용을 지어내지 않고 있는 그대로 보존한 결과입니다.
- 생성 파이프라인은 원문에 없는 내용을 지어내지 말라는 규칙을 프롬프트에 강하게 넣고
  있지만, 결국 AI가 만든 결과라 사람이 손댄 콘텐츠만큼의 정확도는 보장하지 못합니다.
- **스캔본 추출은 백그라운드 탭에서 멈춥니다.** pdf.js 의 페이지 렌더링이
  `requestAnimationFrame` 으로 구동되는데 브라우저는 백그라운드 탭에서 이를 발생시키지
  않습니다. 돌아오면 재개됩니다. 텍스트 PDF·이미지·텍스트 파일 경로는 영향 없습니다.
- `vendor/pdfjs/` 는 `pdfjs-dist@4.10.38`(Apache-2.0) 공식 빌드를 그대로 복사한 것입니다.
  다만 그 안의 `pdf-init.mjs` 는 **공식 배포물이 아니라 직접 쓴 10줄짜리 로더**입니다
  (v4부터 ESM 전용이라 `window.pdfjsLib` 전역을 만들어주는 용도). pdf.js 자체 코드는
  수정하지 않았습니다.

### 정적 사이트판만의 한계

- **생성한 콘텐츠는 그 브라우저에만 저장**됩니다(IndexedDB). 다른 기기·다른 브라우저에서
  이어 보려면 같은 브라우저를 계속 쓰거나, 완성된 콘텐츠를 `content/`·`adapters/` 에
  파일로 옮겨 재배포해야 합니다. (아티팩트판은 계정별 저장이라 이 제약이 없습니다.)
- 진도도 `localStorage` 라 브라우저마다 따로입니다. 서버로 옮긴다면 교체 지점은
  **`progress.js` 하나**입니다 — `get`/`set` 두 메서드로 분리돼 있고, `flashcard.js` 는
  `localStorage` 를 직접 부르지 않고 전부 이 객체를 거칩니다.
- **Gemini(Google)·OpenAI 연동은 보류 상태입니다.** Gemini는 Anthropic과 달리 브라우저
  직접 호출(CORS)을 지원하지 않아 프록시 서버가 필요한데(구글 공식 문서도 클라이언트
  앱은 백엔드 프록시를 두라고 명시), 이 조건을 다시 검토하기로 하고 보류했습니다.
  만들어 검증까지 해둔 Cloudflare Workers 프록시 코드는 `proxy/gemini-proxy-worker.js`
  에 남아 있습니다 — 다시 붙이려면 `renderer/ingest.js`·`ingest-ui.js` 에 엔진 선택
  로직을 되살리면 됩니다. (아티팩트판은 `sample` 고정이라 해당 없습니다.)

### 아티팩트판만의 한계

- **콘텐츠 1건이 약 240KB 를 넘으면 저장·공유가 거부됩니다** (플랫폼 문서 상한 256KiB,
  `runtime.js` 에서 여유를 두고 240KB 로 막음). `content/perca-ceas.json` 이 207,865바이트로
  이미 한도의 85% 입니다 — 그보다 긴 자료는 범위를 나눠 만들어야 합니다.
  진도 문서가 한도를 넘는 경우에는 `console.warn` 만 남고 **조용히 저장이 건너뛰어집니다.**
- **Claude 로그인이 전제입니다.** 로그아웃 상태나 권한 거부 시 읽기는 되지만 저장·공유가
  거부되고 진도는 메모리에만 남습니다(새로고침하면 사라짐).
- **PDF cmap 과 기본 글꼴이 빠져 있습니다.** 아티팩트가 `.bcmap`·`.pfb` 확장자를 서빙하지
  않아 함께 올릴 수 없습니다. CJK 전용 인코딩(CID)으로 글자를 담은 PDF 의 텍스트 추출
  품질에만 영향이 있고, 영문 논문과 스캔본은 무관합니다. 그런 PDF 는 정적 사이트판으로.
- **pdf.js 워커를 base64 `.txt` 로 우회해 싣고 있습니다.** minify 된 번들 안에 ESC 등
  제어 바이트가 있어 텍스트 파일로 업로드되지 않기 때문입니다. 번들 자체는 한 바이트도
  고치지 않았고, `artifact/pdf-init.mjs` 가 Blob 으로 되돌려 씁니다.
- **수용 테스트를 아직 돌리지 않았습니다.** 접근 규칙은 실제로 걸어 확인했지만, 화면
  렌더와 생성 동작은 claude.ai 로그인이 필요해 미확인입니다.
- **게시용 파일 조립 스크립트가 없습니다 (수동).** §"온라인에 올리기" 방법 3의 대응표를
  보고 직접 맞춰야 합니다.

## 새 과목을 추가하려면

1. `adapters/<과목id>.json` 작성 — `tabLabels`, `cardCategories`, `moduleCategories`, `notation` 채우기.
   필드별 의미는 `.claude/skills/study-guide-content/references/adapters.md` 참고.
2. `content/<콘텐츠id>.json` 작성 — 스키마는
   `.claude/skills/study-guide-content/references/content-schema.md`, 블록 타입 9종은
   같은 폴더의 `blocks.md` 에 있습니다. `sourceSpan` 은 값을 지어내지 말고 정말 있는
   근거만 채울 것.
3. `content/manifest.json` 에 `{ "id": "...", "adapter": "..." }` 한 줄 추가.
4. **검증기를 돌린다** — 카드가 없는 모듈을 가리키거나 어댑터에 없는 카테고리를 쓰는
   식의 어긋남은 앱에서 조용히 깨져 눈으로는 안 보입니다. 2026-10-06 에 이 스크립트가
   실제 버그 2건을 잡았습니다.
   ```
   powershell -NoProfile -ExecutionPolicy Bypass -File .claude/skills/study-guide-content/scripts/Validate-Content.ps1 -ContentId <콘텐츠id>
   ```
5. `renderer/` 안의 어떤 파일도 건드리지 않는다 — 건드렸다면 설계가 잘못된 것.
