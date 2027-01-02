# My Dashboard (news-feed) 작업 안내

개인용 웹 대시보드입니다. 뉴스 키워드 모음, 메일, 일정·할 일, 투자, 부동산 실거래가, 아침 푸시 알림을 한곳에서 봅니다.
주소: https://grandaise.github.io/news-feed/ (GitHub Pages, main 브랜치가 바로 배포됨)

> 처음 시작할 때 **`docs/기록.md`** 도 읽으세요. 결정한 것과 이유, 겪은 문제와 해결, 남은 일이 있습니다.
> 개인 데이터와 관련된 기록은 비공개 저장소 my-data의 `docs/기록.md`에 있습니다. 큰 결정이나 문제 해결이 있으면 기록도 함께 고칩니다.

## 작업 규칙
1. 모든 답변과 설명은 **한국어**로 합니다. 사용자는 개발자가 아니므로 결과를 쉬운 말로 설명합니다.
2. 사용자가 **비밀번호, 앱 비밀번호, 토큰, API 키를 직접 입력·처리하지 않습니다.** GitHub Secrets 등록, 토큰 발급은 사용자에게 방법을 안내하고 사용자가 직접 합니다.
3. **회사 메일은 연동하지 않습니다.** 회사 방화벽이 외부 IMAP을 막고 있고 사내 보안 정책 문제가 있어, 바로가기 링크로만 둡니다. 우회 방법도 만들지 않습니다.
4. 이 저장소는 **공개 저장소**입니다. 개인 데이터(일정, 보유 종목, 금액, 메일, 관심 아파트, WBS의 업무·담당자)는 절대 여기에 넣지 않고 비공개 저장소 `grandaise/my-data`에 둡니다.
5. 푸시 알림(ntfy)에는 **총자산·평가금액 같은 절대 금액을 넣지 않습니다.** ntfy 기본 서버는 토픽 이름만 알면 누구나 구독할 수 있어서, 변동률과 증감만 보냅니다.
6. 워크플로 로그를 볼 때는 성공·실패와 건수만 확인하고, 메일 내용이나 계정 정보는 보지 않습니다.
7. 투자 관련 기능은 기록·계산 도구입니다. 투자 권유처럼 보이지 않게 '참고 자료'임을 표시합니다.
8. 수정 후에는 `node --check app.js`(및 바뀐 스크립트)로 문법을 확인하고, 화면이 바뀌면 목업 사이트로 확인한 뒤 배포합니다.

## 구조
| 파일 | 역할 |
|---|---|
| `index.html` | 화면 뼈대. 탭: 홈·뉴스·메일·일정·투자·부동산. 설정 창, 종목 입력 창 |
| `app.js` | 화면 전체 로직 (ES 모듈 하나, 빌드 없음) |
| `app.css` | 애플 스타일 디자인 토큰, 반응형(760px / 1000px / 1200px 기준), 다크 모드 |
| `keywords.json` | 뉴스 키워드 목록 (사이트에서 추가·삭제하면 이 파일이 바뀜) |
| `data/news.json` | 수집된 뉴스 (Google News RSS) |
| `data/guide.json` | 금일 투자 가이드 (전일 거래대금 상위 5종목, 규칙 기반 계산) |
| `holidays.json` | 한국 공휴일·대체공휴일 (휴일엔 알림 07:00, 자산·시장 알림 쉼). 임시공휴일은 여기에 추가 |
| `scripts/fetch.mjs` | 뉴스 수집 |
| `scripts/guide.mjs` | 투자 가이드 계산 (네이버 증권 거래대금 상위·일봉·종목 뉴스) |
| `scripts/notify.mjs` | 아침 알림 ① 오늘 (일정·할 일·뉴스) |
| `scripts/notify-market.mjs` | 아침 알림 ② 자산·시장 (자산 변동률, 가이드 요약, 새로 신고된 실거래) — 평일만 |
| `scripts/daytype.mjs` | 오늘이 휴일인지 판별 |
| `wbs/index.html` | WBS 보드 (`/wbs/`). 화면·스타일·로직이 이 파일 하나에 있음. 보기: WBS 표·간트·칸반·담당자 |
| `portfolio/index.html` | 디자인 포트폴리오 (`/portfolio/`). 화면·스타일·데이터(WORKS 배열)가 이 파일 하나에 있음. 이미지는 `portfolio/images/` |
| `docs/기록.md` | 결정, 문제 해결, 남은 일 |
| `wbs-team/index.html` | 팀원 공용 WBS (`/wbs-team/`). **직접 고치지 않고** `python3 dev/build-team-wbs.py`로 `wbs/index.html`에서 만듦. 개인 WBS 화면을 고치면 이 스크립트도 다시 돌림. 개인 WBS 전용 코드는 `/*personal-only*/…/*/personal-only*/`, `<!--personal-only-->…<!--/personal-only-->`로 감쌈 |
| `wbs-team/fb.js` | 팀 WBS 공통 모듈(Firebase 로그인·Firestore·개인→팀 단방향 동기화). 개인 WBS도 이 파일을 불러 씀 |
| `wbs-team/gantt.js` | '팀WBS전송' 버튼(관리자에게만 보임): 파트 WBS → 마이홈간트 단방향 전송. 버튼·창은 `dev/build-team-wbs.py` 안에 있음. 이 파일을 고치면 그 스크립트의 `gantt.js?v=` 숫자도 바꿈 |
| `wbs-team/firebase-config.js` | Firebase 웹 앱 설정값(공개돼도 되는 값). `null`이면 팀 기능이 꺼짐 |
| `dev/mock.py` | 테스트용 목업 사이트 만들기 (가짜 데이터) |
| `worker/index.js` | **관문**(Cloudflare Worker `mydash-gate`): 구글 로그인 → 허용된 계정이면 세션 발급, 세션으로 GitHub API(news-feed·my-data의 contents·actions만)를 대신 호출하고 Gmail 접근 토큰을 내줌. 설정은 `worker/wrangler.toml`, 배포는 `.github/workflows/deploy-gate.yml`(worker/가 바뀌면 자동) |

### 데이터 흐름
- 연결 방법은 두 가지이고, 구글 로그인이 기본입니다.
  - **구글 로그인(관문)**: 사이트 → `관문/auth/login` → 구글 → `관문/auth/callback` → `대시보드#gate=<세션>`. 세션(브라우저 localStorage `gateSession`, 180일)은 관문만 풀 수 있게 암호화된 {이메일, 구글 refresh token}. 사이트의 `gh()`는 세션이 있으면 `관문/gh/repos/…`로 보내고, Gmail은 `관문/auth/gmail-token`에서 1시간짜리 토큰을 받아 Gmail API를 직접 부름(만료되면 자동으로 다시 받음, 구글 창 없음). 관문 주소는 `app.js`·`wbs/index.html`의 `GATE_DEFAULT` = `https://mydash-gate.oneulot.workers.dev`(비어 있으면 구글 로그인 버튼이 숨음). 구글 OAuth 클라이언트의 승인된 리디렉션 URI: `https://mydash-gate.oneulot.workers.dev/auth/callback`.
  - **GitHub 토큰(예비)**: 브라우저에 저장된 fine-grained 토큰(Contents·Actions 읽기/쓰기)으로 GitHub API를 직접 호출.
  - 공개 데이터: 이 저장소 / 개인 데이터: `grandaise/my-data` (data.json, wbs.json, prices.json, history.json, fx.json, apt.json, gcal.json, mail/)
  - 쓰기는 `mutate()` 패턴: 최신 파일과 sha를 받아 고친 뒤 PUT.
- 메일
  - Gmail: 브라우저에서 Google OAuth(`gmail.modify`, 읽음 표시만 바꿈)로 직접 읽음. 토큰은 sessionStorage(1시간).
  - 네이버·다음: my-data의 수집기가 IMAP으로 받아 AES-256-GCM으로 암호화해 저장 → 사이트에서 '메일 암호'(MAIL_KEY와 같은 값)로 복호화. 한 기기에서 맞는 암호가 확인되면 my-data `data.json`의 `settings.mailKey`에도 저장 → 다른 기기는 GitHub 토큰만 넣으면 자동으로 열림(토큰이 곧 메일을 여는 열쇠가 됨. 되돌리려면 이 값을 지우고 MAIL_KEY를 바꿈).
  - 읽음 동기화: 사이트가 `my-data/mail/seen-queue.json`에 id를 모으고 약 10분 뒤 mail.yml 실행 → 수집기가 IMAP에 \Seen 표시, 처리한 id는 `seen-done.json`.
  - 더 많은 메일 보기: Gmail은 바로 더 읽고, 네이버·다음은 `my-data/mail/more.json`에 요청을 남긴 뒤 mail.yml 실행 (1~2분, 요청 후 7일 유지).
- WBS: 대시보드와 같은 토큰으로 `my-data/wbs.json`(projects, tasks)을 읽고 씀. 상태는 예정·제작중·검토중·수정중·완료, 직군은 기획·디자인·퍼블·개발. 프로젝트마다 연도가 있음. 왼쪽 위 제목 메뉴로 대시보드·포트폴리오·My Point와 오감 (네 화면 모두 같은 메뉴, 항목을 바꾸면 `index.html`·`wbs/index.html`·`portfolio/index.html`과 별도 저장소 grandaise/mypoint의 `index.html`까지 모두 고침). My Point(`/mypoint/`)는 네이버페이·링크부 클릭 적립 모음으로, 이 대시보드와 같은 디자인을 씀.
- 팀 WBS: 데이터는 Firebase Firestore(`members`·`projects`·`tasks`·`gone`·`meta`)에만 있음. 로그인은 이메일+비밀번호(메일 인증) 또는 Google, `members`에 등록된 이메일과 관리자만 읽고 씀(보안 규칙 원본: my-data `team-wbs/firestore.rules`). 개인 WBS가 불러오거나 저장할 때마다 관리자 계정으로 팀 데이터와 맞춤: 공유 표시(`team:true`)된 프로젝트와 그 안 업무, `team:true`인 프로젝트 없는 업무만 보냄. 팀 문서의 `_base`(마지막으로 보낸 개인 값)와 비교해 **개인 쪽에서 바뀐 칸만** 씀 → 팀원이 고친 다른 칸은 남음. 팀 수정은 개인 WBS로 오지 않음(단방향). 개인에서 지우면 팀에서도 지우고, 팀원이 지운 개인 항목은 `gone`에 남겨 되살리지 않음.
- 구글 캘린더 '지금 동기화' 버튼: my-data의 gcal.yml을 실행하고 gcal.json이 바뀔 때까지 최대 5분 확인.
- 실거래가: API가 12개월 모두 실패하면 이전 자료를 유지하고 `stale`(마지막 정상 수집 시각)을 남김 → 화면에 안내 문구.
- 금일 자산 변동 가이드(홈: 실거래가 아래 · 투자 탭: 자산 추이와 투자 목록 사이, 칸으로 나눈 요약형): my-data `scripts/movers.mjs`가 시세 수집 때마다 보유 종목 중 ±1% 이상 종목을 골라 뉴스(네이버 종목 뉴스·구글 뉴스·Yahoo)와 증권사 리포트(네이버 리서치 API)를 모아 `movers.json`에 저장. 요약은 기사·리포트 제목과 요약문을 규칙에 따라 정리한 것(AI 요약 아님).
- 환율 변동(투자 탭: 자산 추이와 금일 자산 변동 가이드 사이): my-data `fx.json`(prices.mjs가 Yahoo 일봉으로 만듦)의 달러·100엔 환율을 첫날 대비 등락률(%)로 한 그래프에. 기간은 자산 추이의 기간 버튼을 따라감.
- 매수 기록·배당 기록(종목 창): `holdings[].trades`(날짜·매수/매도·수량·가격·계좌, 날짜 빈 줄 = '기존 보유')가 있으면 수량·평단가·계좌별 보유(`qty`·`avg`·`lots`)를 기록에서 계산해 함께 저장(계좌별 이동평균, 매도는 수량만 줄임 → 수집기·알림은 그대로 qty/avg를 씀). 월별 배당은 지급 월마다 **배당락일 전날까지 산 수량**(`qtyAt`) × (연간 주당 배당금 ÷ 지급 횟수)로 계산하고, `holdings[].divs["YYYY-MM"]`에 입금액(`actual`, 원)이나 고친 배당락일(`ex`)이 있으면 그 값을 씀. 배당락일 기본값: 국내·기타 = 지급 전달 마지막 영업일의 전 영업일, `recordRule:"mid"`(종목 창 '분배 기준일: 매월 15일', 예: TIGER 미국S&P500타겟데일리커버드콜·KODEX 200타겟위클리커버드콜) = 그 달 15일(휴일이면 직전 영업일)의 전 영업일·같은 달 지급, 해외 = Yahoo 배당락 기록(+364일 추정). `divs[ym].qty` = 그 배당락일에 실제 갖고 있던 수량(기록하면 계산값 대신 씀). 매수 기록이 없을 땐 `since`(처음 산 날) 이전 배당락일의 수량을 0으로 봄. 투자 탭 '월별 배당'은 막대 위에 달별 금액(만 원, 입금액 있는 달은 초록, 760px 미만 휴대폰에서는 숨김)을 보여 주고, 막대를 누르면 그 달의 종목별 확정·예상 금액 목록(`monthlyDivs().detail`). 투자 탭 '월별 배당'과 종목 창 '배당 기록'은 연도 버튼(2026년~올해, 기록이 있는 해)으로 그 해 내역을 봄(`divYears`, 투자 탭 선택은 localStorage `divYear`).
- 배당 캘린더: 국내 ETF는 '월말 마지막 영업일 기준일' 규칙, 해외는 Yahoo 배당락 기록을 1년 뒤로 옮겨 추정 (모두 '예상').

### 배포할 때
- `index.html`의 `app.css?v=…`, `app.js?v=…`를 **매번 새 숫자(YYYYMMDDHHMM)로 바꿉니다.** 안 바꾸면 휴대폰에 예전 파일이 남습니다.
- main에 푸시하면 1~2분 뒤 사이트에 반영됩니다. 뉴스 수집 봇이 자주 커밋하므로 푸시 전 `git pull --rebase`.
- 커밋 메시지는 한국어로, 무엇이 바뀌었는지 사용자 관점으로 씁니다.

### 화면 확인 (목업)
```bash
python3 dev/mock.py
python3 -m http.server 8765 -d .mock
```
→ http://localhost:8765/#home. 가짜 개인 데이터로 모든 탭이 뜹니다(메일 탭, WBS 보드 제외). 사용자 기기는 **아이폰 12 Pro Max(428×926)**라서 모바일 폭과 PC 폭(1280·1440) 둘 다 확인합니다. 끝나면 서버를 끕니다.

## 예약 작업 (한국시간)
| 시각 | 작업 | 위치 |
|---|---|---|
| 04:17 | 아파트 실거래가 | my-data `apt.yml` |
| 04:47 시작 → 평일 **05:50** / 휴일 **07:00** | 뉴스 수집 후 아침 알림 ①② | `morning-notify.yml` |
| 05:07 | 시세 + 자산 기록 | my-data `prices.yml` |
| 05:30 (평일) | 투자 가이드 | `invest-guide.yml` |
| 수시 | 뉴스 수집 | `fetch-news.yml` |
| 07~23시 매시 | 메일 수집 | my-data `mail.yml` |
| 평일 장중 매시, 07:00·22:00 | 시세 | my-data `prices.yml` |
| 2시간마다 | 구글 캘린더 | my-data `gcal.yml` |

GitHub 예약 실행은 수십 분 늦게 시작될 수 있어서, 시간이 중요한 작업은 미리 시작해 목표 시각까지 기다립니다.

### 이 저장소의 Secrets (값은 사용자만 앎)
`NTFY_TOPIC`, `MY_DATA_DEPLOY_KEY`(my-data 읽기 전용 배포 키)
관문 배포용: `CLOUDFLARE_API_TOKEN`(Workers 편집 권한), `CLOUDFLARE_ACCOUNT_ID`, `GATE_GITHUB_TOKEN`(관문이 쓰는 fine-grained 토큰: news-feed·my-data의 Contents·Actions Read and write), `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`(Gmail에 쓰던 OAuth 클라이언트, 승인된 리디렉션 URI에 `관문/auth/callback` 추가), `ALLOWED_EMAIL`(로그인 허용 구글 계정). 배포 때 Worker Secrets로 들어감. 세션 열쇠는 GOOGLE_CLIENT_SECRET·GATE_GITHUB_TOKEN에서 만들어서, 둘 중 하나를 바꾸면 모든 기기가 로그아웃됨.

## 사용자 정보·선호
- 기기: 아이폰 12 Pro Max, PC 브라우저. 모바일 화면이 깨지지 않는 것이 중요합니다.
- 관심 키워드: 현대리바트, 한샘, 신세계까사(가구 업계), 비트코인, 이더리움, JEPQ 등.
- 코인 시세는 업비트가 아니라 **빗썸** 기준입니다.
- 관심 아파트는 같은 평형의 A·B·C 타입을 하나로 묶어서 봅니다. 단지 정보는 my-data의 `CLAUDE.md`에 있습니다.
- 디자인: 애플 사이트 느낌, 제목 로고 글꼴만 S-Core Dream Bold, 본문은 Pretendard.
- 메일 답장·보내기는 '다음 단계'로 미뤄 둔 상태입니다 (요청이 있을 때만 진행).
