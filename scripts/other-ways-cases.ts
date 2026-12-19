// 읽을 목록 책 · 책 정보 시트의 '다른 방법' 줄 확인용 가짜 소장 현황 (layout-check·스크린샷이 같이 씀). 값은 지어낸 것.
// /api/availability 를 가로채 ISBN 마다 정해진 답을 준다.
import type { Page } from 'playwright-core';

const PICKUP = 'anyang-manan';
const links = { anyangSearch: 'https://lib.anyang.go.kr/', uiwangSearch: null, wishBook: 'https://lib.anyang.go.kr/', chaekbada: 'https://www.nl.go.kr/' };
const av = (isbn13: string, holdings: unknown[], advice: unknown) => ({ isbn13, title: null, holdings, uiwangChecked: true, advice, pickupId: PICKUP, links, source: 'mock', checkedAt: new Date().toISOString(), caveats: [] });

/** 다른 방법 1개: 큰 상호대차 + 직접 빌리러 가기 */
export const ONE = '9790000000011';
/** 다른 방법 3개: 안양 대출중(큰 버튼 없음) → 무인예약대출 · 대출예약 · 직접 빌리러 가기 */
export const THREE = '9790000000028';
/** 다른 방법 0개: 안양 대출중, 예약도 안 됨 → 줄 없음 */
export const ZERO = '9790000000035';

const RESP: Record<string, unknown> = {
  [ONE]: av(ONE, [{ libraryId: 'anyang-keunsaem', state: 'available', copies: 1, availableCopies: 1 }, { libraryId: PICKUP, state: 'notOwned' }], { kind: 'interloan', sourceLibraryIds: ['anyang-keunsaem'], pickupId: PICKUP, message: '큰샘어린이도서관에 대출가능. 만안도서관으로 상호대차 신청할 수 있어요.' }),
  [THREE]: av(THREE, [{ libraryId: PICKUP, state: 'onLoan', copies: 1, availableCopies: 0, earliestDue: '2026-12-28' }, { libraryId: 'uiwang-naeson', state: 'available', copies: 1, availableCopies: 1 }], { kind: 'reserveAtPickup', pickupId: PICKUP, walkInAlternatives: [], expectedDate: '2026-12-28', message: '만안도서관에서 대출중이에요.' }),
  [ZERO]: av(ZERO, [{ libraryId: 'anyang-seoksu', state: 'onLoan', copies: 1, availableCopies: 0, earliestDue: '2026-12-30' }], { kind: 'reserveOrWatch', reservableLibraryIds: [], watchOnly: true, expectedDate: '2026-12-30', message: '모두 대출중이에요.' }),
};

export const CASES = [
  { isbn: ONE, title: '샬롯의 거미줄', name: '1' },
  { isbn: THREE, title: '책 먹는 여우', name: '3' },
  { isbn: ZERO, title: '몽실 언니', name: '0' },
] as const;

/** 가짜 계정·읽을 목록을 심고 소장 현황을 가로챈다 */
export async function seedOtherWays(page: Page, base: string) {
  await page.route('**/api/availability**', (route) => {
    const isbn = new URL(route.request().url()).searchParams.get('isbn') ?? '';
    return RESP[isbn] ? route.fulfill({ json: RESP[isbn] }) : route.continue();
  });
  await page.route('**/api/bookintro**', (route) => route.fulfill({ json: { description: null, source: null, url: null } }));
  await page.goto(base);
  // tsx 가 함수에 __name 을 끼워 넣어 브라우저에서 깨지므로 문자열로 넘긴다
  const reading = CASES.map((c, i) => ({ id: `r${i}`, title: c.title, isbn13: c.isbn, week: null, order: i }));
  await page.evaluate(`(() => {
    localStorage.clear();
    localStorage.setItem('ll:v1:ui-preview', 'true');
    const set = (k, v) => localStorage.setItem('ll:v1:' + k, JSON.stringify(v));
    set('settings', { weekdayV2: true, defaultPickupId: 'anyang-manan', myLibraryIds: ['anyang-manan', 'anyang-keunsaem', 'uiwang-naeson'], activeAccountId: 'a1' });
    set('accounts', [{ id: 'a1', nickname: '엄마', sessionState: 'ok' }]);
    set('reading', ${JSON.stringify(reading)});
  })()`);
}

/** 읽을 목록에서 그 책을 눌러 책 정보 시트를 연다 */
export async function openCase(page: Page, base: string, title: string) {
  await page.goto(`${base}/#reading`);
  await page.locator('.item-main', { hasText: title }).click();
  await page.waitForSelector('#sheet[open] .summary');
  await page.waitForTimeout(250);
}
