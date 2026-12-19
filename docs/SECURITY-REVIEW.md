# 보안 점검 (2026-12-19)

범위: 저장소(현재 트리와 git 기록), 안드로이드 앱(세션·자동 로그인·WebView·업데이트), 서버(Cloudflare Workers `src/server/app.ts`).
등급: **높음** = 이번에 바로 고침, **중간** = 이번에 고침, **낮음** = 기록만 해 둠.

## 요약

| 등급 | 항목 | 상태 |
|---|---|---|
| 높음 | APK 서명 키(debug.keystore)가 퍼블릭 저장소에 있었음 | 고침: 고정 키를 Actions secret 으로, 저장소에서 삭제 |
| 높음 | 계정별 세션 쿠키가 localStorage 에 평문 | 고침: 안드로이드 키스토어 암호화 보관함 |
| 중간 | 업데이트 파일 출처 검사 | 고침: 이 저장소 릴리스 주소·HTTPS·파일 이름만 허용 (JS·네이티브 두 번) |
| 중간 | 서버 CORS 가 `*` | 고침: 앱 주소(https://localhost)만 |
| 중간 | 서버 입력 길이 제한 없음 | 고침: 검색어 100자, 제목 200자, 저자 5명 등 |
| 중간 | 서버 오류 응답에 내부 오류 내용(`detail`) | 고침: 로그에만 |
| 중간 | 신청 팝업 HTML 이 가리키는 다른 주소로 폼을 보낼 수 있었음 | 고침: `https://lib.anyang.go.kr/` 로만 보냄 |
| 중간 | 자동 로그인(새 기능) 설계 | 아래 설계대로 만듦 |
| 낮음 | 작은도서관 목록에 공공 연락처(전화) | 시 홈페이지 공개 정보. 그대로 둠 |
| 낮음 | 서버 요청 횟수 제한(rate limit) 없음 | 캐시 + 사이트별 0.8초 간격으로 도서관 사이트 부담은 막힘. 남용이 보이면 Workers Rate Limiting 추가 |
| 낮음 | npm audit | 0건 (`npm audit`, `--omit=dev` 모두) |

## 저장소·기록

- `git grep` 과 `git log --all -p` 로 집 주소, 실제 계정 정보, 쿠키 값(JSESSIONID=…), 비밀번호, API 키(KakaoAK, 정보나루), 메일, 휴대폰 번호, 개인키를 찾음.
  - 나온 것: 작은도서관 공공 주소·전화(시 홈페이지 공개 목록) 뿐. 개인 정보 없음.
  - 내 서재 fixture 는 지어낸 이름·번호. `anyang-login-required.html` 은 로그인 전 공개 응답.
- **높음 · 서명 키**: `android/app/debug.keystore` 가 저장소에 있어서 누구나 같은 서명의 APK 를 만들 수 있었다. 0.2.x 는 이 키로 서명됐다.
  - 고침: 새 고정 키를 만들어 GitHub Actions secret (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`) 에만 두고 파일은 삭제했다. 원본은 저장소 밖 PC 폴더에 백업(경로는 저장소에 적지 않음, 주인에게 따로 알림).
  - 새 인증서 SHA-256: `BC:71:C1:B7:EB:6C:32:08:7C:4B:50:AA:1C:CF:69:17:3F:B2:69:A1:FB:29:96:ED:74:33:0C:35:EB:D6:D8:9C`
  - CI 는 릴리스 전에 직전 `v*` 릴리스의 인증서와 비교해 다르면 멈춘다.
  - 0.2.x 사용자는 키가 달라 한 번 지우고 새로 설치해야 한다. 그다음부터는 덮어쓰기 업데이트.
  - 옛 키는 기록(history)에 남아 있지만 이제 어떤 릴리스에도 쓰이지 않는다.

## 앱 (APK)

### 세션 쿠키 — 높음, 고침
- 전: 계정별 세션 쿠키를 웹 localStorage 에 JSON 으로 둠 (루팅·백업·WebView 디버깅으로 읽힐 수 있음).
- 후: `Vault.java` — 안드로이드 키스토어의 AES-256-GCM 키(기기 밖으로 못 나감)로 암호화해 앱 전용 SharedPreferences 에 둔다. `allowBackup=false`.
  - JS 는 `SessionCookies.vaultSet/vaultGet` 으로 `cookies:<계정>` 키만 다룰 수 있다.
  - 예전 판의 평문 쿠키는 처음 열 때 지우고 "로그인 필요"로 바꾼다.

### 자동 로그인 — 설계 (주인 요청: 로그인은 항상 유지)
- 계정을 로그인할 때 "로그인 유지(자동 로그인)"가 **기본 켜짐**. 끄면 도서관 로그인 화면에서 직접 하고 세션만 보관한다. 내 서재 계정 카드에서 언제든 끄면 바로 지운다.
- 세션이 풀리면 묻지 않고 다시 로그인해 하던 일(내 서재 읽기·신청)을 이어 한다. 최대 3번(1·2·4초 쉬고). 비밀번호 오류·보안문자·본인인증·3번 실패 때만 사용자에게 이유 한 줄로 알린다. 저장된 정보가 없으면 안양시 통합로그인(newsso) 세션 쿠키만으로 다시 들어가 본다.
- 재로그인 성공·실패 횟수와 마지막 이유 코드만 진단에 남긴다(값 없음).
- 저장: `AutoLoginPlugin.saveCredentials` → `Vault` 에 `cred:<계정>` 으로 암호화. **JS 로 다시 꺼내는 메서드가 없다** (SessionCookies 보관함도 `cookies:` 접두어만 허용).
- 쓰임: 내 서재 읽기·신청 준비에서 세션이 끊겼을 때(`withSession`) 한 번만:
  1. 네이티브가 앱 안 창(WebView)으로 도서관 로그인 → 안양시 통합 로그인(`newsso.anyang.go.kr`)을 연다.
  2. 아이디·비밀번호 칸(`login_id`, `login_pwd`)에 값을 넣고 로그인 버튼과 같은 함수를 부른다.
  3. 도서관으로 돌아오면 성공, 앱이 내 서재를 읽어 확인한다.
  4. 알림창(비밀번호 오류 등), 로그인 화면으로 되돌아옴(보안문자 등), 화면 구조가 다름, 30초 초과 → 실패. 앱은 수동 로그인 화면을 연다.
- 그 창은 `https://*.anyang.go.kr` 밖으로 이동하지 않고, 파일 접근 끔, 혼합 콘텐츠 막음, JS 브리지 없음.
- 지움: 끄기, 계정 지우기 → 바로 삭제.
- 서버·로그·내보내기·문제 내용 복사 어디에도 들어가지 않는다.
- 남은 위험: 잠금 해제된 폰을 남이 쓰면 앱으로 신청할 수 있다(세션만 둘 때와 같음). 비밀번호 칸이 키보드 보안 프로그램으로 바뀌면 자동 로그인이 실패하고 수동으로 넘어간다(정보는 안 샌다).

### WebView — 확인
- 앱 WebView 는 번들 파일만 연다. 외부 링크는 시스템 브라우저로 (Capacitor 기본, `allowNavigation` 없음).
- `allowMixedContent: false`. release 빌드라 WebView 디버깅 꺼짐.
- 도서관 로그인·팝업은 `@capacitor/inappbrowser` 의 별도 창. 앱의 JS 브리지(플러그인)는 그 창 페이지에 노출되지 않는다.
- FileProvider 는 `cache/updates/` 한 곳만 공유(전에는 더 넓었음).

### 앱 안 업데이트 — 중간, 고침
- 최신 정보: `api.github.com/repos/LeePillWoo/library-loan/releases/latest`.
- `parseLatestRelease`: 태그 `v숫자.숫자…`만, 초안·사전 릴리스 거절, 파일 이름 `library-loan.apk`, 주소가 `https://github.com/LeePillWoo/library-loan/releases/download/` 로 시작해야 함.
- 네이티브 `AppUpdatePlugin` 이 같은 접두어를 다시 검사하고, 리다이렉트는 HTTPS 만 최대 5번 따라간다.
- 설치는 안드로이드 설치 화면에서 사용자가 누른다. 안드로이드가 설치된 앱과 서명이 같은지 검사하므로, 다른 키로 만든 APK 는 덮어 설치되지 않는다.

### 앱 안 신청 — 중간, 고침
- 신청 팝업 HTML 에서 읽은 보낼 주소가 `https://lib.anyang.go.kr/` 가 아니면 쓰지 않는다(`prepareApply`, `submitApply` 두 곳).
- 신청은 여전히 확인 화면의 "신청" 한 번으로만, 시험 모드 기본 켬.

### 문제 내용 복사 (진단)
- 최근 응답의 구조만: 경로(쿼리는 이름만), 상태, 종류·길이, 폼 칸 이름·종류, select 보기 이름, 표 머리글, 스크립트 속 `.do` 경로, alert 문구(번호·메일 가림), JSON 키.
- 칸 값·표 내용(책 제목, 날짜, 이름, 회원번호)은 넣지 않는다. 테스트: `tests/diagnose.test.ts`.

## 서버 (Workers)

- **열린 프록시 아님**: 요청 주소는 코드에 고정된 `lib.anyang.go.kr`, `www.uwlib.or.kr`(그리고 키가 있을 때 카카오·정보나루)뿐. 사용자 입력은 검색어·ISBN 으로만 들어가고 `URLSearchParams`/고정 경로로 인코딩된다. ISBN 은 형식 검사 후에만 쓴다.
- **CORS — 중간, 고침**: `*` → `https://localhost`, `capacitor://localhost`(앱)만. 웹앱은 같은 주소라 필요 없음. 다른 곳에 올리면 `CORS_ORIGINS` 로 더함. GET 만.
- **입력 — 중간, 고침**: 검색어 100자, ISBN 20자, 제목 200자, 저자 60자×5명, 도서관 id 40자.
- **오류 — 중간, 고침**: 응답에서 `detail` 을 뺌.
- 도서관 사이트 부담: 사이트별 0.8초 간격(`politeFetch`)과 캐시. 서버는 로그인·신청을 하지 않는다.
- 테스트: `tests/server.test.ts`.
