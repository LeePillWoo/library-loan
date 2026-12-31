# library-loan — 작업 안내

콩이의 도서관(앱 이름) — 안양·의왕 도서관 상호대차 도우미. 패키지명·서명 키·저장소 이름은 그대로. 기획서는 `docs/PLAN.md`, 검증 기록은 `docs/VERIFY.md`, 사용법은 `README.md`.

## 절대 원칙

- **신청은 사용자가 확인 화면에서 "신청"을 한 번 눌렀을 때만 보낸다.** 신청 전 확인 화면에서 보낼 내용을 보여 준다(시험 모드는 0.3.28 에서 없앰). 예외는 주인이 정한 계정별 매주 자동 신청(사용자가 계정마다 직접 켤 때만, 자동 로그인 + 실제 신청 성공 1번 필요). 디버그 기록은 기본 켜짐(`web/src/storage.ts` 의 `DEBUG_DEFAULT` 한 곳), 폰 안에만·개인 값 가림.
- **로그인 정보는 폰 밖으로 안 나간다.** 기본은 앱 안 브라우저의 도서관 로그인 화면에서 사용자가 직접 로그인하고, 앱은 세션 쿠키만 계정별로 암호화 보관함(`Vault.java`, 안드로이드 키스토어 AES-GCM)에 둔다. 자동 로그인(로그인 유지)은 기본 켜짐(끌 수 있음): 아이디·비밀번호를 같은 보관함에 두고(`AutoLoginPlugin.java`, JS 로 다시 꺼낼 수 없음), 세션이 풀리면 묻지 않고 다시 로그인한다(`relogin`, 최대 3번). 끄거나 계정을 지우면 지운다. 세션·계정·비밀번호는 우리 서버·로그·내보내기·문제 내용 복사에 넣지 않는다. 설계는 `docs/SECURITY-REVIEW.md`.
- 웹 브라우저 버전은 안양시 도서관 검색 화면(`anyangSearchUrl`)을 열어 주는 방식 그대로.
- **퍼블릭 저장소.** API 키·집 주소·비밀번호·실제 계정 화면 HTML 등 개인 정보를 커밋하지 않는다. 내 서재 fixture 는 이름·번호를 지어낸 가짜다. 키는 `.env` / `.dev.vars` / Workers secret, 개인 설정은 폰 localStorage. 저장소엔 예시값만.
- **도서관 사이트에 요청을 적게.** 안양 홈페이지를 코드로 읽을 땐 요청 사이에 쉬고, 반복 조회·크롤링을 만들지 않는다.
- 데이터는 각자 폰에 (로그인 없음, 가족이 각자 사용).
- **업데이트해도 계정·로그인 정보·설정은 그대로.** localStorage 열쇠(`ll:v1:*`)·모양, `Vault` 키 별칭·prefs 이름, `appId`·WebView 주소(hostname/scheme)는 바꾸지 않고 칸만 더한다. 옛 값을 지우는 마이그레이션 금지, 바꿔야 하면 읽을 때 옮기고 `tests/upgrade.test.ts` 에 그 판 fixture 를 더한다. 업데이트 뒤 첫 실행은 계정을 조용히 다시 확인하고 안 된 계정만 한 번 안내한다(`src/core/session.ts`).

## 구조

- `src/core/` 순수 함수만 (fetch·DOM 금지). 서버와 웹앱이 같이 import 한다.
  - `advice.ts` 상태표+수령처 → 안내 (규정 반영) / `pickup.ts` 수령처 결정 / `urls.ts` 안양 검색 URL·ISBN
  - `quota.ts` 남은 권수·날짜 / `schedule.ts` 읽을 목록 주차 / `sort.ts` 내 도서관 정렬 / `libraries.ts` 휴관 판정
- `src/sources/` 기본 데이터 소스 = 도서관 홈페이지 (`anyang.ts`, `uiwang.ts`, 파서는 순수 함수 + `tests/fixtures`). 요청은 반드시 `polite.ts` 의 `politeFetch`(사이트별 0.8초 간격)와 캐시를 거친다. 카카오·정보나루는 키 있을 때만, `mock.ts` 는 `MOCK=1` 테스트용
  - 사이트 화면이 바뀌어 파서가 깨지면: 실제 페이지를 한 번 받아 fixture 를 갱신하고 테스트부터 고친다
- `src/core/holdings.ts` 권별 상태 → 도서관별 상태(반납예정일, 권 식별자 bookKey/regNo), `routine.ts` 주간 신청(기본 화요일), `needby.ts` 수업일 → 신청일(수업 주 토요일의 N주 전 신청 요일, 기본 2주), `account.ts` 계정별 남은 권수·신청 막기·가족 중복 경고
- **같은 책인지는 `src/core/same-book.ts` 한 곳에서만 정한다**(ISBN 같음 / ISBN 이 다르거나 없으면 제목이 사실상 같고 저자도 맞음. 앞부분만 겹침·다른 권은 아님, 짧은 제목은 저자·시리즈 확인 필요). 점수(`batch.ts`·`purple-match.ts`)는 후보를 줄 세우는 데만 쓴다. 확실하지 않으면 붙이지 않고 `SIMILAR_TEXT` 와 후보를 보여 준다. 검색 첫 결과를 그냥 쓰지 않는다. 앱에서 제목으로 찾기는 `web/src/find-book.ts`. **`titleKey`(부제 앞만 남김)로 같은 책을 정하지 않는다**: 목록에서 찾기는 `titleFinder`, 줄 찾기·검색은 `flatTitle`(내 서재 취소가 다른 권에 걸리지 않게). 못 읽은 목록은 0건이 아니라 지난번 내용(`account.ts` `keepUnreadable`)
  - 소장 조회 응답의 `book` = 그 소장의 도서관 책. 화면·신청 확인은 이 책으로 맞추고(`libraryBook`, ISBN 이 다르면 '다른 판'), 자동 신청·다시 확인은 `wrongBook`(`autorun.ts`)이 이유를 돌려주면 신청하지 않고 `needsChoice` 에 남긴다. 사람이 고른 ISBN 은 `confirmedIsbn`
  - 이미 저장된 연결은 `web/src/repair-links.ts` 가 다시 본다(퍼플은 한 번, 읽을 목록은 하루 8권까지. 목록·기록은 지우지 않음). 규칙을 바꾸면 `api.ts` 의 `MATCH_VERSION` 과 `Repo.matchRulesDone` 의 번호를 올린다
- `src/core/batch.ts` 여러 권 식별(점수: 제목·권차·부제·저자·출판사), `curriculum.ts` 커리큘럼 사진 표 복원(OCR 줄 위치), `academy.ts` 학원 커리큘럼 사이트 응답·차이·시즌 알림 날짜, `walkin.ts` 자동 신청 실패 시 직접 빌릴 곳·직접 빌리러 가기 목록(`walkInOptions`: 지금 열린 곳 → 내 도서관 순서, 시트는 `web/src/walkin-ui.ts`)
- 학원 커리큘럼(`web/src/academy-*.ts`, APK 전용): '확인하기'를 눌렀을 때만 폰에서 사이트로 묻는다(매일 자동 조회 없음). 학생 이름·전화는 보관함 `msc:<id>` 에만, 백업·디버그·서버에 넣지 않는다
- 학원 책 없는 주·2주 연속 책: `src/core/academy-gaps.ts`(itemId 0·빠진 주 → 빈 칸 + 이유, 학생 `gaps`에 저장, 읽을 목록·스케줄에 점선 칸), `src/core/twoweek.ts`(같은 책 2주 → 둘째 주 항목 `pair.part 2`, 첫 주 도서관 빼고 따로 상호대차 / 다른 곳 대출중이면 다시 확인 / 첫 주 도서관에만 있으면 '이어 읽기' + 반납기한 경고. `autoapply`·`auto-entry` 다시 확인·`weekplan` 단계가 이걸 씀), 화면 연결 `web/src/academy-weeks.ts`
- 퍼플아카데미 추천도서(APK 전용, 읽을 목록 학원 카드의 [MSC | 퍼플]): 파서 `src/sources/purple.ts`(비공식 API, 가짜 fixture `tests/fixtures/purple`), 요청 `web/src/purple-client.ts`(폰에서 CapacitorHttp 로 직접, 아이디·비밀번호는 보관함 `purple:<id>`, 401 → refresh → 조용한 재로그인), 가져오기+소장 찾기 `web/src/purple-sync.ts`(버튼·백그라운드 공용), 화면 `web/src/purple-ui.ts`, 순수 함수 `src/core/purple.ts`(소장 범위·배지·복사 글·출처 태그). **퍼플 책은 상호대차·자동 신청·다시 확인 대상이 아니다**: 안양 모든 도서관 + 의왕 글로벌도서관 소장만 보여 준다(배지 → 도서관별 상태·반납예정일·청구기호, 즐겨찾기 도서관 먼저). 매주 월요일 오전 11시 백그라운드(`auto-entry.ts` mode=purple, `Scheduler.PURPLE`)가 가져와 알림, 지난 주는 '지난 추천'으로 접음, '텍스트로 보기'(도서관별 글을 가운데 팝업에, 안에 [복사], 개인 정보 없음). ISBN 이 없어 제목 + 저자 성으로 도서관 책을 찾는다(`src/core/purple-match.ts`: 문장부호·관사·시리즈 권호 무시, 안양 검색어 많아야 3번 → 없으면 의왕 `/api/search?src=uiwang`). 그래도 없으면 '비슷한 책 찾기'(`web/src/purple-similar.ts`)에서 사람이 고르고 `purple-picks`(kplbn 별)로 기억. 판이 여럿이면 '판 고르기'(`web/src/purple-edition.ts`, 이 판만/모든 판 합쳐, `purple-picks` 에 기억). 출처 태그(직접 빌림·MSC·퍼플·붙여넣기·사진, 읽을 목록 `source.kind`)는 `web/src/source-tags.ts` 로 내 서재·대출 이력·스케줄에. 학원(MSC) 책은 안양만 자동 신청, 의왕은 보여 주기만
- 안양 대출예약(APK): `src/sources/anyang-reserve.ts`(홈페이지 버튼과 같은 `POST /loan/reservationApplyProc.do {bookKey, regNo}`, 예약할 권·칩 대상·결과 갈래·디버그엔 구조만), 보내기 `web/src/anyang-reserve-client.ts`, 시트 `web/src/anyang-reserve-ui.ts`(누구 이름으로·남은 예약 수). 찾기 결과·책 정보의 안양 '대출중' 줄(`loanRule.anyangReserve`, 읽을 목록 책은 비움)을 누르면 연다
- 학원 카드 [MSC | 퍼플] 는 예전 알약형 두 칸 탭 그대로(`web/src/reading-tabs.ts`, `web/public/reading-tabs.css`: 고른 칸 아래 짧은 밑줄만 더함, 카드 제목 없이 탭이 맨 위). 두 탭은 같은 모양: 탭 아래 오른쪽 작은 [텍스트로 보기] · [인쇄], 계정·학생 줄의 시각 옆 작은 새로고침 아이콘(가져오기·지금 확인하기, 도는 동안 회전, 끝나면 '방금'), 같은 책 카드(`web/src/book-card.ts`, 칩만 다름: MSC 수업일·신청일·상태, 퍼플 단계·F/NF·장르·AR·Lexile·WC). MSC 카드·글·인쇄 값은 `src/core/msc-view.ts`(이번 주부터 수업 주차 순, 책 없는 주 한 줄, 학생 이름·계정 별명 없음). 텍스트 팝업은 `web/src/text-popup.ts` 공용
- 책 카드 인쇄(퍼플·MSC 공용): 값 `src/core/print-books.ts`(제목 '퍼플 추천 도서 · M/D 주 (가져온 날 M/D)' / 'MSC 커리큘럼 · M/D ~ M/D (확인한 날 M/D)', 화면 묶음·순서 그대로), 화면 `web/src/print-books.ts`(숨긴 `.print-sheet` + `web/public/print-books.css` 의 `@media print`, A4 세로 한 줄 두 권, 흑백용 기호). APK 는 `PrintPlugin.java`(WebView `createPrintDocumentAdapter` → 안드로이드 인쇄 서비스, 학원노트와 같은 방식), 웹은 `window.print()`. 미리보기 PDF/PNG 는 `scripts/screenshots-purple.ts`
- `src/sources/uiwang-loan.ts` 의왕 무인예약대출(내손 MB·글로벌 MC)·예약: 소장 표·팝업 폼·결과 파서, 기기·보관 규칙. 의왕 내 서재 반납연기·예약 취소·무인예약 취소는 `buildUwAction`(안양 `anyang-actions.ts` 읽기를 의왕 주소로만, 화면 `UW_ACTION_PAGES`). 의왕 규정(도서관마다 5권·7일 1회 연장·예약 2·무인예약 3)은 `config/rules.json` 의 `uiwang` 칸 → `rulesFor(site)`·`accountQuota`. `src/core/loanrule.ts` 대출 규칙(직접 빌릴 책: 무인예약 → 예약, 읽을 목록 책: 예약 숨김·반납예정일 뒤 다시 확인·수업 마감 경고). 로그인 뒤 화면은 가짜 fixture 라 실제와 다르면 fixture 부터 고친다
- 도서관 정보 자동 갱신: `src/sources/libinfo.ts`(휴관 달력·안양 소개·의왕 지도·공지 파서, fixture `tests/fixtures/libinfo`), `libinfo-refresh.ts`(Workers cron 10분마다, 할 때가 된 일만 4개씩, KV `LIBINFO` 한 열쇠, 하루 25쪽 안팎), `/api/libinfo`. `src/core/libinfo.ts` 오늘 상태(영업중·곧 닫음·휴관)·다가오는 휴관·내 도서관 휴관 알림·길찾기(`geo:` 지도 앱). 앱은 `web/src/libinfo-ui.ts`(배지·정보 시트), 저장된 값으로 먼저 그리고 3시간에 한 번 뒤에서 받음
- 책 정보 팝업: `web/src/bookinfo.ts`(바텀시트, 검색 후보·읽을 목록·내 서재 제목을 누르면), 값은 `src/core/bookinfo.ts`(판·도서관별 상태 줄·할 일 버튼). 버튼은 기존 확인 화면으로만 가고(신청은 거기서 '신청'), 다른 기능은 `bookInfoHooks` 에 동작을 넣는다(직접 빌리러 가기 연결됨). 책소개는 카카오 키 없이 `/api/bookintro`(안양 상세 화면 책소개, 안양에 없으면 의왕 상세 '도서소개', 출처 표시, 하루 캐시), 표지가 없으면 `/api/cover`(안양 → 의왕 목록 → Open Library, 출처 표시)
- 모바일 회원증 모아보기(APK): `src/core/barcode.ts`(CODE128·CODE39 SVG), `src/sources/membercard.ts`(나의정보 → 회원번호, 디버그엔 구조만), 화면 `web/src/membercard-ui.ts`(도서관 > 계정 시트 → 가운데 팝업), `CardScreenPlugin.java`(팝업 동안 밝기 최대·가로로 보기). 회원번호는 저장하지 않고 열 때마다 읽는다(조사 근거 `docs/VERIFY.md`). 고르는 화면은 도서관 → 사람(계정 하나뿐인 도서관은 줄 바로, 마지막에 연 곳은 '최근' 표시만, 자동으로 열지 않음), 순서는 길게 눌러 끌어 옮김(공용 `web/src/drag-sort.ts`, `HapticPlugin.java`, 순서·같은 사람 묶음 `src/core/cardpick.ts`). 앱 아이콘 길게 누르기 '회원증'(`res/xml/shortcuts.xml`, `libraryloan://card`)도 이 화면
- 자동 신청 결과 알림: `src/core/run-notice.ts` `runNotice`(실행 한 번 = 폰 알림 한 건, 성공·일부·못 함 모두. 이유 갈래 `RunReason`, 잠금 화면용이라 사이트 문구는 넣지 않음), `noticeForRun`(autorun.ts, 주간·다시 확인·'지금 신청하기' 공용), 끊김·시간 초과는 `guarded`(auto-entry.ts) + 자바 `setInterruptNotice`, 신청 요일이 지났는데 못 돌았으면 `runMissedNotice`. 다음 주 예약은 실행이 끝난 뒤에만 건다(`BackgroundWorker.scheduleNext`, 실행 중 `REPLACE` 는 자기 자신을 취소). 안양 조회 실패(`unknown`)는 '없음'으로 말하지 않는다(`anyangUnknown`)
- 스케줄·대출 이력: `src/core/weekplan.ts`(수업 토요일 기준 주, 책 단계 신청 전/신청됨/도착/대출중/반납), `src/core/history.ts`(내 서재를 읽을 때마다 대출을 이 폰에 쌓고 빠지면 반납, `Repo.updateAccount` 에서 합침. 계정마다 처음 한 번만 홈페이지 대출이력 화면을 읽어 `seedLoanHistory` 로 채움, 파서 `parseLoanHistory` 는 가짜 fixture 기준). 화면 `web/src/schedule.ts`(읽을 목록 '스케줄', `#reading?view=schedule`), `web/src/history.ts`(내 서재 → 가족 대출 이력 시트)
- 읽음 체크·읽은 사람 태그: `src/core/read-tags.ts`(같은 책 = same-book.ts 규칙, 부제·권차까지 권별. 새 체크는 `v: 2` 에 전체 제목·저자·ISBN·등록번호를 적음. 옛 체크(`v` 없음)는 제목·ISBN 으로 어느 권인지 알면 그 권에만, 모르면 예전처럼 앞 제목이 같은 책에 모두 보이고, 한 권에서 바꾸면 옛 체크는 두고 그 권 것만 따로 적음(끄면 `off`). 지우거나 나누지 않음, 태그 이름 바꾸기·지우기·합치기, 백업 합치기. 읽을 목록 합치기는 `backup.ts` `mergeReading`: `surelySame` 일 때만 한 번, 모르면 둘 다), 화면 `web/src/read-tags.ts`(내 서재 대출 중·대출 이력·책 정보에 원형 토글 + 칩, 읽을 목록·스케줄엔 칩만, 설정 '태그 관리'). 읽음 ↔ 읽을 목록 '다 읽음' 같이 맞춤. 저장 `read-marks`·`read-tags`, 백업엔 넣고 진단·서버엔 안 넣음
- 로그인 관리(설정 > 로그인 관리, `#settings?view=accounts`): 화면 `web/src/accounts-ui.ts`(안양·의왕·퍼플·학원 계정을 아바타 '같은 사람' 묶음별로, 상태 칩·마지막 확인·다시 로그인·수정·지우기·사람 순서(카드를 길게 눌러 끌기, drag-sort.ts by pointer)·자동 로그인 스위치. 내 서재·학원 카드에서 링크), 상태 `src/core/session.ts`(`LoginStatus` ok/off/expired/needPassword/checking/none, 비밀번호 확인 필요는 `loginProblem`(login-failure.ts), 퍼플 실패도 같은 말로), 묶음·순서·중복 `src/core/people.ts`. 같은 서비스 + 같은 아이디는 새로 만들지 않고 원래 계정을 고친다(보관함 값을 꺼내 비교만: 도서관 `savedLoginId`, 퍼플 아이디, 학원 이름+번호. 화면엔 아이디 일부만). 이미 생긴 중복은 앱 시작 때 `web/src/account-dedupe.ts` 로 합침(책·이력·아바타·신청 기록 옮기고 보관함 열쇠 정리, 회귀 fixture `tests/fixtures/upgrade/duplicates-store.json`)
- 책 한 줄 공용 `web/src/book-row.ts`: 표지 `bookCover`(콩이를 깔고 그림을 얹음, 못 받으면 그림만 빠짐), 제목 버튼 `bookTitleBtn`·`bookInfoData`(data-bi-* → main.ts 가 문서 전체에서 한 번 받아 책 정보 시트), `bookRow`, 저장된 표지 찾기 `coverLookup`. 책이 나오는 화면(찾기·읽을 목록·스케줄·내 서재·대출 이력·퍼플·자동 신청 결과·직접 빌리러 가기·여러 권 넣기)은 표지를 따로 만들지 않고 이걸 쓴다
- 순서 바꾸기는 모두 공용 `web/src/drag-sort.ts` `dragSort(목록, { onOrder })`(항목은 `data-sort-id` 직속 자식, 길게 눌러 떠오르면 끌기, 다른 줄이 비켜 줌, 화면 끝 자동 스크롤, 안 움직이고 떼면 `onHold`, 막을 땐 `canStart`). 화살표 버튼은 쓰지 않고 키보드·스크린리더용 '위로/아래로 옮기기'는 숨은 버튼(`moveButtons`). 읽을 목록은 주(ul)마다 따로라 같은 주 안 순서만 바뀜(`reorderWithin`), 여러 권 넣기 카드는 `reorderCards`
- `web/src/back.ts` 안드로이드 뒤로가기 순서(다이얼로그·시트 → 펼친 상세 → 이전 화면 → 찾기 탭 → 두 번 눌러 종료). `web/src/dialog.ts` 짧은 확인·입력은 가운데 다이얼로그(`ask()` 가 `confirm()` 대신, `openSheet(html, { center: true })`), 긴 목록·선택은 바텀시트
- 로그인 단추는 어디서나 `loginAccount(id)` 하나: 저장된 정보가 있으면 묻지 않고 로그인, 사람이 봐야 할 때만 입력 창(`useSavedLogin`, `retypeLogin`). 거절 횟수·멈춤은 `library.ts` 의 `ll:v1:login-stops`. 신청 보내기(POST)는 `withSession` 으로 감싸지 않는다: `ensureSession`/준비 단계에서 로그인 확인 → 한 번만 보냄. 상호대차만 `web/src/apply-once.ts` `sendInterloan`: 응답이 '로그인하세요'일 때만 신청 내역에 없는 것을 확인하고 한 번 더, 응답을 못 받았거나 모르는 문구면(`unclear`) 내역만 확인하고 또 보내지 않음
- 안양 자동 로그인 창(`LoginSession.java` `anyangStep`): 로그아웃 표시를 본 뒤에만 성공(중간 화면에서 닫지 않음), 통합로그인이 받아 준 뒤의 실패 `return_failed` 는 비밀번호 거절로 세지 않음. 로그인·앱 안 브라우저 동안 다른 요청은 기다림(`library.ts` `alone`). 단계 기록 `flow()`(`ll:v1:flow-log`, 백그라운드도 남김, 개인 값 없음)는 '문제 내용 복사'·디버그 기록에 들어감. 안양 신청은 안양 계정으로만
- 로그인 실패 가르기 `src/core/login-failure.ts`(비밀번호 틀림·정기 변경·보안문자·잠금 → 그 계정만 알림 + 배너 `web/src/login-problem-ui.ts`, 막힌 계정은 조용한 재로그인 안 함, 비밀번호 변경 화면은 앱 안 브라우저 `openPasswordChangeInApp`), 계정별 요청은 한 번에 한 계정 `web/src/account-lease.ts`(쿠키 저장소가 하나라 안양·의왕이 서로 로그인을 끊지 않게). 의왕 자동 로그인 상태 판단은 `LoginSession.java` `onUiwangPage`(안양 통합로그인과 별개: 쿠키는 `JSESSIONID` 하나, 모르는 알림·비밀번호 변경 화면은 거절로 보지 않고 내 서재를 열어 확인, 서버가 주는 http 이동은 https 로. 회귀 `tests/uiwang-session.test.ts`)
- `src/sources/anyang-mypage.ts` 로그인 후 화면 파서(내 서재·신청 팝업·신청 결과). 실제 구조를 모르는 부분이라 머리글 이름으로 일반적으로 읽는다. 실제 화면과 다르면 fixture(가짜 값)를 실제 구조로 바꾸고 테스트부터 고친다
- `web/src/library.ts` 앱(APK)에서만: 앱 안 로그인(InAppBrowser), 세션 쿠키 저장·교체(`android/.../SessionCookiesPlugin.java`), 네이티브 HTTP(CapacitorHttp, 0.8초 간격)로 내 서재 읽기·신청
- `src/server/app.ts` Hono 라우트 (`/api/search`, `/api/availability`, `/api/config`, `/api/libinfo`, gzip). `worker.ts`(Workers, `scheduled` = 도서관 정보 갱신), `node.ts`(내 PC, `LIBINFO_REFRESH=1` 일 때만 갱신)
- `web/src/` 웹앱. `storage.ts` 의 `KeyValueStore`/`Repo` 를 거쳐서만 저장한다 (나중에 서버 동기화·IndexedDB 로 교체할 자리)
- `config/*.json` 도서관·운영시간·휴관(출처 URL 포함)·작은도서관·처음 설정값(`pickup.json`: 수령처 귀인동(꿈드림), 화요일, 안양만)·규정. 규정이 바뀌면 `rules.json` 만 고친다. 처음 설정값은 기본값일 뿐 사용자가 앱에서 바꾼다

## 실행·테스트

```sh
npm run dev            # 웹 빌드 + Node 서버 http://localhost:8787 (도서관 홈페이지 실시간, 키 불필요. MOCK=1 이면 샘플)
npm test               # 전체 단위 테스트
npx vitest run tests/pickup.test.ts   # 작은 수정은 관련 테스트만
npm run typecheck
npm run screenshots    # dev 서버 띄운 상태에서 360x800 / 412x915 스크린샷 → docs/screenshots (앱 화면은 가짜 계정으로 미리보기)
npx cap sync android   # 웹 빌드 후 안드로이드 프로젝트에 복사 (APK 는 CI 에서)
```

코어 로직을 바꾸면 해당 테스트를 같이 고친다.

## 화면 기준

갤럭시 세로 360~412px. 하단 탭, 터치 영역 최소 44px, 한 손 조작. 가로·데스크톱은 깨지지만 않으면 된다.
프런트는 정적 빌드(`web/dist`)이고 Capacitor 가 APK 로 감싼다(`android/`, `capacitor.config.json`). APK 는 `.github/workflows/android.yml` 이 만든다. 고정 배포 키(Actions secret `ANDROID_KEYSTORE_BASE64`/`ANDROID_KEYSTORE_PASSWORD`, 저장소엔 없음)로 서명하고, main 머지 때 태그 `v0.3.<실행번호>`, 파일 `library-loan.apk` 로 Release 한다. 앱 안 업데이트(`web/src/update.ts`, `AppUpdatePlugin.java`)가 이 태그·파일 이름 규칙과 같은 서명에 기댄다. 직전 릴리스와 인증서가 다르면 CI 가 멈춘다. 릴리스 노트 '바뀐 점'은 머지 커밋 본문의 `바뀐 점:` 아래 `- ` 줄들(없으면 PR 제목 한 줄)로 만든다. 가족이 읽을 쉬운 말로 쓰고 PR 번호·개발 용어는 넣지 않는다(머지: `gh pr merge --squash --body-file`). 앱 업데이트 화면은 이 부분만 보여 준다(`changeNotes`). 서버 주소 기본값은 `web/public/config.js`(Workers).
화면 방향(가족 요청 '이쁘게, 소녀감성'): 상큼한 파스텔, 메인은 민트 한 가지(상단 배너, 버튼은 진한 민트 #0d7a63), 보조 레몬·코랄, 큼직한 둥근 카드, 마스코트 토끼 '콩이'(`web/src/mascot.ts`, 직접 그린 SVG), 제목만 Jua 글꼴. 상태는 칩(대출가능 민트, 대출중 피치). 이모지·무의미한 그라데이션·글로우 금지. 새 UI 는 기존 컴포넌트·크기·색 토큰(`style.css` 의 `.btn`·`.link`·`.icon-btn`·`.tag`, `book-row.ts`)을 재사용하고, 새 버튼은 기본 작은 보조 버튼(`.link` 아이콘 + 짧은 글자, 큰 채움 버튼은 화면의 주 동작 하나만). 머지 전 unslop 스킬로 기존 화면과 어긋난 버튼 크기·굵기·색을 점검한다. 신청 버튼은 화면 하단 고정(탭바 위). UX 점검 기록 `docs/UX-REVIEW.md`.

## 2차 (아직 만들지 않음, 자리만)

- 감시·알림·루틴 예약 실행: `worker.ts` 의 `scheduled`(지금은 도서관 정보 갱신만), `wrangler.toml` 의 `[triggers]` (`core/routine.ts` 를 그대로 씀)
- `/api/watch`, `/api/routines`, MCP 서버(`/mcp`): `app.ts` 주석 위치
