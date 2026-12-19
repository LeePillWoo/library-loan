# library-loan — 작업 안내

안양·의왕 도서관 상호대차 도우미. 기획서는 `docs/PLAN.md`, 검증 기록은 `docs/VERIFY.md`, 사용법은 `README.md`.

## 절대 원칙

- **신청 버튼은 사용자가 누른다.** 자동 신청, 도서관 로그인·비밀번호 저장, 신청 팝업 자동 클릭을 만들지 않는다. 앱은 안양시 도서관 검색 결과 페이지(`anyangSearchUrl`)를 열어 줄 뿐이다.
- **퍼블릭 저장소.** API 키·집 주소 등 개인 정보를 커밋하지 않는다. 키는 `.env` / `.dev.vars` / Workers secret, 개인 설정은 폰 localStorage. 저장소엔 예시값만.
- **도서관 사이트에 요청을 적게.** 안양 홈페이지를 코드로 읽을 땐 요청 사이에 쉬고, 반복 조회·크롤링을 만들지 않는다.
- 데이터는 각자 폰에 (로그인 없음, 가족이 각자 사용).

## 구조

- `src/core/` 순수 함수만 (fetch·DOM 금지). 서버와 웹앱이 같이 import 한다.
  - `advice.ts` 상태표+수령처 → 안내 (규정 반영) / `pickup.ts` 수령처 결정 / `urls.ts` 안양 검색 URL·ISBN
  - `quota.ts` 남은 권수·날짜 / `schedule.ts` 읽을 목록 주차 / `sort.ts` 내 도서관 정렬 / `libraries.ts` 휴관 판정
- `src/sources/` 외부 API (카카오, 정보나루) + `mock.ts` (키 없을 때)
- `src/server/app.ts` Hono 라우트 (`/api/search`, `/api/availability`, `/api/config`). `worker.ts`(Workers), `node.ts`(내 PC)
- `web/src/` 웹앱. `storage.ts` 의 `KeyValueStore`/`Repo` 를 거쳐서만 저장한다 (나중에 서버 동기화·IndexedDB 로 교체할 자리)
- `config/*.json` 도서관·휴관·수령처 기본값·규정. 규정이 바뀌면 `rules.json` 만 고친다

## 실행·테스트

```sh
npm run dev            # 웹 빌드 + Node 서버 http://localhost:8787 (키 없으면 샘플 모드)
npm test               # 전체 단위 테스트
npx vitest run tests/pickup.test.ts   # 작은 수정은 관련 테스트만
npm run typecheck
npm run screenshots    # dev 서버 띄운 상태에서 360x800 / 412x915 스크린샷 → docs/screenshots
```

코어 로직을 바꾸면 해당 테스트를 같이 고친다.

## 화면 기준

갤럭시 세로 360~412px. 하단 탭, 터치 영역 최소 44px, 한 손 조작. 가로·데스크톱은 깨지지만 않으면 된다.
프런트는 정적 빌드(`web/dist`)이고 서버 주소는 설정값이다 → 나중에 Capacitor/TWA 로 APK 감싸기.

## 2차 (아직 만들지 않음, 자리만)

- 감시·알림·루틴 예약 실행: `worker.ts` 의 `scheduled`, `wrangler.toml` 의 `[triggers]`
- `/api/watch`, `/api/routines`, MCP 서버(`/mcp`): `app.ts` 주석 위치
- 안양 홈페이지 소장정보를 실시간 소스로 쓰기: `docs/VERIFY.md` 참고
