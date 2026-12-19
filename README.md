# 콩이의 도서관

책 이름을 넣으면 안양·의왕 도서관별 소장·대출 상태(실시간, 반납예정일 포함)를 보여 주고, 안양시 도서관 상호대차·예약을 신청한다.

(앱 이름은 '콩이의 도서관'. 저장소 이름·패키지명(applicationId)·서명 키는 업데이트가 이어지도록 그대로 둔다.)
**API 키 없이 동작한다** — 로그인 없이 열리는 안양·의왕 도서관 홈페이지 검색 결과를 직접 읽는다 ([docs/VERIFY.md](docs/VERIFY.md)).

- **안드로이드 앱(APK)**: 가족 계정마다 도서관 로그인 화면에서 한 번 로그인해 두면, 확인 화면에서 "신청"을 한 번 눌러 앱 안에서 신청이 끝난다. 로그인 세션(쿠키)은 그 폰에 계정별로 암호화해 둔다. 세션이 자주 끊기면 계정별로 "자동 로그인"을 켤 수 있고, 그때만 아이디·비밀번호를 폰 안(안드로이드 키스토어)에 암호화해 둔다. 어느 것도 우리 서버로 가지 않는다.
- **설치·업데이트**: 처음 한 번만 https://github.com/LeePillWoo/library-loan/releases/latest/download/library-loan.apk 를 받아 설치('출처를 알 수 없는 앱' 허용). 그다음부터는 앱의 설정 > 앱 버전 > "업데이트 확인"(새 버전이면 설정 탭에 점이 뜸)으로 앱 안에서 받아 설치 화면까지 간다. 0.2.x(apk-0.2.7)는 서명 키가 달라 한 번 지우고 새로 설치해야 한다.
- **웹 브라우저**: 신청 버튼을 누르면 안양시 도서관 홈페이지 검색 화면을 열어 준다 (신청은 홈페이지에서).
- **시험 모드**(처음엔 켜짐): 신청 직전에 멈추고 보낼 주소와 값을 보여 준다. 설정 또는 확인 화면에서 끈다.

## 안드로이드 앱 받기

- 최신 APK: https://github.com/LeePillWoo/library-loan/releases/latest/download/library-loan.apk (main 에 머지될 때마다 GitHub Actions 가 만든다)
- 폰에서 위 링크를 열어 받고, 설치할 때 "출처를 알 수 없는 앱" 설치를 그 브라우저(삼성 인터넷/크롬)에 허용한다.
- debug 서명(공개 키)이라 Play 스토어 앱이 아니다. 새 버전은 같은 링크로 받아 덮어 설치하면 된다 (기록은 그대로).
- 빌드: `.github/workflows/android.yml` (저장소 시크릿 없음). 로컬에서 하려면 Android SDK + `npm run build:web && npx cap sync android && cd android && ./gradlew assembleDebug`.

- 기획서: [docs/PLAN.md](docs/PLAN.md)
- 1차 검증 기록: [docs/VERIFY.md](docs/VERIFY.md)
- 화면 스크린샷 (갤럭시 360x800 / 412x915): [docs/screenshots](docs/screenshots)

## 기능

| 탭 | 하는 일 |
|---|---|
| 찾기 | **이번 주 신청 카드**(기본 매주 수요일) · 제목·저자·ISBN → 후보 → 책 정보 → 도서관별 상태 목록(대출가능 도서관을 누르면 그 책이 선택됨) → 하단 버튼 "OO도서관 책 → 귀인동(꿈드림)으로 신청" / 대출중이면 예약 / 받는 곳에 있으면 직접 대출 안내 → 확인 화면 → 신청 |
| 읽을 목록 | 읽을 책을 주차별로 정리. 추가·수정·삭제·순서 변경, 다 읽음 표시, 바로 찾기 |
| 내 서재 | (앱) 가족 계정 추가·바꾸기, 계정별 대출·상호대차·예약 현황(홈페이지 내 서재에서 읽음), 남은 권수, 연체·정지면 신청 막고 이유 표시, 앱에서 한 신청 결과 기록 · (웹) 직접 적는 기록 |
| 도서관 | 내 도서관 고르기·순서 정하기(상태표 정렬), 주소·전화·개관 시간·휴관일, 기본 수령처 지정 |
| 설정 | 기본 받는 곳, 주간 신청 요일, 시험 모드, 집 주소 메모(폰에만), 서버 주소(앱 기본값: Workers), 데이터 내보내기/가져오기(계정·세션 제외) |

데이터(목록·기록·설정)는 각자 폰의 localStorage 에만 저장된다. 로그인 없음, 가족이 각자 폰에서 따로 쓴다.

**처음 설정값 (가족 요청)** — 모두 앱에서 바꿀 수 있다.
- 검색 대상(내 도서관): 안양 공공도서관(운영 중)만. 도서관 탭에서 별표로 의왕 등 추가·순서 변경
- 수령처: 귀인동(꿈드림)작은도서관 (부림로 14, 월~금 10:00~16:00, 넷째 주 수요일 12~14시 휴관)
- 주간 신청 요일: 수요일. 신청 요일에 앱을 열면 이번 주 책을 한 번 자동 확인 (서버 예약 실행·푸시는 APK 단계에서)
- 안양에 대출가능한 책이 없으면 의왕 도서관도 자동으로 조회해 함께 보여 준다

## 실행

Node 20 이상.

```sh
npm install
npm run dev          # 웹앱 빌드 + 서버 → http://localhost:8787
npm test             # 코어 로직 단위 테스트
npm run typecheck
```

키 없이 도서관 홈페이지를 실시간으로 조회한다 (같은 사이트 요청 간격 0.8초, 결과 10분~1시간 캐시). 테스트용 샘플 모드는 `MOCK=1 npm run dev`.

### 폰에서 확인하기

1. PC 와 폰을 같은 와이파이에 연결하고 `npm run dev`.
2. PC IP 확인 (PowerShell `ipconfig` → IPv4 주소, 예: 192.168.0.10).
3. 폰 브라우저(삼성 인터넷/크롬)에서 `http://192.168.0.10:8787` 열기. Windows 방화벽이 물으면 '개인 네트워크' 허용.
4. 홈 화면에 추가: 크롬 메뉴 → "홈 화면에 추가". (서비스 워커·설치는 https 에서만 완전히 동작 → 밖에서 쓰려면 아래 Tunnel)
5. 집 밖에서: `cloudflared tunnel --url http://localhost:8787` 로 임시 https 주소를 받아 폰에서 연다 (무료, 포트 개방 없음).

### Cloudflare Workers

배포된 서버: https://library-loan.deciduous-carver.workers.dev (앱의 기본 서버 주소)

```sh
npm run dev:worker   # wrangler dev (로컬). 키는 .dev.vars 에
npx wrangler secret put DATA4LIBRARY_AUTH_KEY
npx wrangler secret put KAKAO_REST_API_KEY
npx wrangler deploy
```

`npm install` 이 workerd 설치 스크립트를 막았다면 `npm install-scripts approve workerd` 후 다시 설치.

## API 키 (선택)

**없어도 된다.** 기본 데이터 소스는 도서관 홈페이지다. 키가 생기면 카카오는 책 검색(표지·후보)에, 정보나루는 `HOLDINGS_SOURCE=data4library` 일 때 소장 확인에 쓴다.
키는 `.env`(Node) 또는 `.dev.vars`(wrangler) 에 넣는다. `.env.example` 참고. **절대 커밋하지 말 것 (퍼블릭 저장소).**

### 도서관 정보나루 (소장·대출 상태, 도서관 목록) — 선택

1. https://www.data4library.kr 회원가입 후 로그인
2. 마이페이지 → 인증키 발급 신청 (사용 목적 간단히)
3. 보통 다음 날 승인 → 마이페이지에서 키 확인 → `DATA4LIBRARY_AUTH_KEY=`
4. 하루 500회 기본, 서버 IP 등록 시 30,000회
5. 키를 넣은 뒤 `npm run fetch:libraries` → `config/libraries.json` 에 도서관 코드·주소·전화·운영시간이 채워진다 (휴관 정보는 손으로 관리)

### 카카오 책 검색 (제목 → ISBN 후보, 표지) — 선택

1. https://developers.kakao.com 로그인 → 내 애플리케이션 → 애플리케이션 추가
2. 앱 키 → **REST API 키** 복사 → `KAKAO_REST_API_KEY=`
3. 없으면 정보나루 srchBooks 로 검색한다

## 구조

```
config/            도서관 목록·운영시간·휴관(libraries.json, 출처 URL 포함), 안양 작은도서관(anyang-small-libraries.json),
                   처음 설정값(pickup.json), 규정·링크(rules.json)
src/core/          순수 로직 (상태 판정, 수령처, URL, 남은 권수, 주차) — 서버·웹앱 공용
src/sources/       안양·의왕 도서관 홈페이지 파서(anyang.ts, uiwang.ts), 내 서재·신청 팝업·신청 결과 파서(anyang-mypage.ts),
                   요청 간격·캐시(polite.ts), 정보나루·카카오(선택)·샘플
src/server/        Hono 앱(app.ts), Workers 진입점(worker.ts), Node 실행(node.ts)
web/src/           웹앱 (TypeScript, esbuild 로 web/dist 에 정적 빌드). library.ts = 앱(APK)에서 도서관과 직접 주고받는 부분
android/           Capacitor 안드로이드 프로젝트. SessionCookiesPlugin.java = 계정별 세션 쿠키 읽기·심기
web/public/        index.html, style.css, manifest, 서비스 워커, 아이콘
scripts/           웹 빌드, 작은도서관 목록 수집, 정보나루 코드 받기, 안양 사이트 검증, 스크린샷
tests/             코어 단위 테스트 (vitest)
```

정적 빌드(`web/dist`)를 Capacitor 가 APK 로 감싼다. 서버 주소 기본값은 `web/public/config.js` (앱 설정이 우선).

## 앱 안 신청은 이렇게 돈다

1. 내 서재 탭에서 계정 이름(예: 엄마)을 추가하면 앱 안 브라우저로 안양시 도서관 로그인 화면이 열린다 (안양시 통합회원 로그인). 사용자가 직접 로그인한다.
2. 로그인을 마치면 앱이 그 브라우저의 세션 쿠키만 계정에 보관한다. 계정을 바꾸면 앱의 쿠키를 비우고 그 계정 쿠키를 심는다.
3. 앱이 그 세션으로 내 서재(대출현황·상호대차조회·예약현황·나의정보)를 읽어 남은 권수와 연체·정지를 계산한다. 세션이 끊겼으면("로그인 후 이용이 가능합니다") 다시 로그인을 띄운다.
4. 신청: 확인 화면에서 신청을 누르면 상호대차 신청 팝업(`/mutual/mutualLoanApplyPop.do`)을 읽어 폼 값과 수령처 보기를 채워 보낸다. 예약은 홈페이지와 같은 `/loan/reservationApplyProc.do` 로 보낸다. 사이트 문구로 성공·실패를 판단해 기록한다.
5. 신청 팝업 구조를 못 읽으면 그 팝업을 앱 안 브라우저로 열어 홈페이지 버튼으로 신청하게 한다.
