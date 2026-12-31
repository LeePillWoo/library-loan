// 제목 앞부분만 견주던 곳들: 시리즈의 다른 권이 섞이거나 빠지지 않는다. 책·계정은 모두 지어낸 값.
import { describe, expect, it } from 'vitest';
import { keepUnreadable, type MyLibraryStatus } from '../src/core/account.ts';
import { isDismissed, missingFromList, planAcademyUpdate, removedAcademyItems, type AcademyBook } from '../src/core/academy.ts';
import { applyBackup } from '../src/core/backup.ts';
import { parseBookList } from '../src/core/batch.ts';
import { filterHistory, type HistoryEntry } from '../src/core/history.ts';
import { pickupWatch } from '../src/core/notify.ts';
import { combineEntries, sourceIndex, sourceTags, type PurpleWeek } from '../src/core/purple.ts';
import { sameTitle, titleFinder } from '../src/core/same-book.ts';
import { buildAction } from '../src/sources/anyang-actions.ts';
import { uiwangCandidates, type UiwangCopy } from '../src/sources/uiwang.ts';

const SPACE = 'Why? : 우주';
const SEA = 'Why? : 바다';

describe('내 서재 취소: 누른 권만', () => {
  // 함수·주소는 tests 의 다른 가짜 화면과 같은 모양 (실제 화면 아님)
  const page = (rows: Array<[string, string | null]>) => `<script>
    function reservationCancelProc(no){ if(!confirm('예약을 취소하시겠습니까?')) return;
      $.ajax({ type:'post', url:'/loan/reservationCancelProc.do', data:{ reservationNo: no }, dataType:'json', success:function(d){ alert(d.msg); } }); }
    </script><table><thead><tr><th>서명</th><th>상태</th><th>취소</th></tr></thead><tbody>
    ${rows.map(([t, no]) => `<tr><td>${t}</td><td>예약</td><td>${no ? `<a href="#" onclick="reservationCancelProc('${no}')">예약취소</a>` : ''}</td></tr>`).join('')}</tbody></table>`;
  const cancel = (rows: Array<[string, string | null]>, title: string) => {
    const r = buildAction(page(rows), title, 'cancelReservation');
    return r.ok ? r.request.fields.reservationNo : null;
  };
  it('같은 시리즈가 나란히 있어도 그 권', () => {
    expect(cancel([[SPACE, 'N1'], [SEA, 'N2']], SEA)).toBe('N2');
    expect(cancel([['만복이네 떡집', 'N1'], ['만복이네 떡집 2', 'N2']], '만복이네 떡집 2')).toBe('N2');
  });
  it('그 권에 취소 버튼이 없거나 목록에 없으면 다른 권을 취소하지 않는다', () => {
    expect(cancel([[SPACE, null], [SEA, 'N2']], SPACE)).toBeNull();
    expect(cancel([['만복이네 떡집', null], ['만복이네 떡집 2', 'N2']], '만복이네 떡집')).toBeNull();
    expect(cancel([['만복이네 떡집 2', 'N2']], '만복이네 떡집')).toBeNull();
  });
});

describe('못 읽은 목록은 0건이 아니다', () => {
  const st = (p: Partial<MyLibraryStatus>): MyLibraryStatus => ({ fetchedAt: '2026-12-24', loans: [], interloans: [], reservations: [], suspendedUntil: null, notes: [], ...p });
  const arrived = st({ interloans: [{ title: SPACE, from: '만안도서관', to: '귀인동', requestedAt: '2026-12-15', status: '도착', active: true }] as MyLibraryStatus['interloans'] });
  it('지난번 내용을 두고, 도착 알림을 다시 하지 않는다', () => {
    const first = pickupWatch('a', arrived, {}, '2026-12-20');
    expect(first.newly).toHaveLength(1);
    const broken = keepUnreadable(arrived, st({ unreadable: ['interloans'] }));
    expect(broken.interloans).toEqual(arrived.interloans);
    const second = pickupWatch('a', broken, first.arrivals, '2026-12-21');
    expect(pickupWatch('a', arrived, second.arrivals, '2026-12-22').newly).toEqual([]);
  });
  it('제대로 읽은 0건은 0건', () => {
    expect(keepUnreadable(arrived, st({ unreadable: ['loans'] })).interloans).toEqual([]);
    expect(keepUnreadable(null, st({ unreadable: ['loans'] })).loans).toEqual([]);
  });
});

describe('학원 커리큘럼', () => {
  const book = (title: string): AcademyBook => ({ title, author: null, publisher: null, cover: null, amount: null, classDate: '2027-01-02', classDates: ['2027-01-02'] });
  const item = (title: string) => ({ id: title, title, needBy: '2027-01-02', classDates: ['2027-01-02'], source: { kind: 'academy' as const, studentId: 's1' } });
  it('같은 수업일에 다른 권으로 바뀌면 새 책으로 알려 준다', () => {
    expect(missingFromList([book(SEA)], [item(SPACE)], 's1').map((b) => b.title)).toEqual([SEA]);
    expect(missingFromList([book('Why? 바다')], [item('Why? 우주')], 's1')).toHaveLength(1);
    expect(missingFromList([book('마당을 나온 암탉')], [item('마당을 나온 암탉 : 황선미 동화')], 's1')).toEqual([]);
  });
  it('지운 권만 빼고, 옛 표시(제목 없음)도 읽는다', () => {
    const gone = removedAcademyItems([item(SPACE)], [], 's1');
    expect([isDismissed(book(SPACE), gone), isDismissed(book(SEA), gone)]).toEqual([true, false]);
    const old = [{ key: 'why우주', classDates: ['2027-01-02'] }];
    expect([isDismissed(book(SPACE), old), isDismissed(book(SEA), old)]).toEqual([true, false]);
  });
  it('날짜가 바뀐 권만 고친다', () => {
    const plan = planAcademyUpdate([item(SPACE), item(SEA)], 's1', { added: [], removed: [book(SEA)], moved: [], replaced: [] }, () => false);
    expect(plan.updates.map((u) => u.id)).toEqual([SEA]);
  });
});

describe('찾기·태그·목록', () => {
  it('출처 태그는 그 권에만', () => {
    const idx = sourceIndex([{ title: SPACE, source: { kind: 'academy' } }], []);
    expect(sourceTags(idx, { title: SPACE })).toEqual(['MSC']);
    expect(sourceTags(idx, { title: SEA })).toEqual(['직접 빌림']);
  });
  it('두 아이의 퍼플 추천을 합칠 때 다른 권이 빠지지 않는다', () => {
    const wk = (id: string, titles: string[]) => ({ accountId: id, week: '2026-12-21', fetchedAt: '', entries: titles.map((t) => ({ book: { kplbn: `${id}${t}`, title: t, author: 'Kim' }, match: null, status: 'none', holdings: [] })) }) as unknown as PurpleWeek;
    expect(combineEntries([wk('a', ['Max : One', 'Same Book']), wk('b', ['Max : Two', 'Same Book'])]).map((e) => e.book.title)).toEqual(['Max : One', 'Same Book', 'Max : Two']);
  });
  it('여러 권 붙여넣기: 부제가 다르면 둘 다, 똑같은 줄은 한 번', () => {
    expect(parseBookList(`${SPACE}\n${SEA}\n${SPACE}`).map((e) => e.title)).toEqual([SPACE, SEA]);
  });
  it('의왕 검색: ISBN 없는 다른 권을 합치지 않는다', () => {
    const c = (title: string) => ({ title, authors: '가나다', publisher: '예림당', isbn13: null, year: null, kind: '도서' }) as unknown as UiwangCopy;
    expect(uiwangCandidates([c(SPACE), c(SEA), c(SPACE)]).map((x) => x.title)).toEqual([SPACE, SEA]);
  });
  it('대출 이력 검색은 부제로도 찾고 다른 권은 빼기', () => {
    const e = (title: string) => ({ id: title, accountId: 'a', site: 'anyang', title, library: null, loanDate: null, dueDate: null, seenAt: '' }) as HistoryEntry;
    const q = (s: string) => filterHistory([e(SPACE), e(SEA)], { q: s }, '2026-12-24').map((x) => x.title);
    expect([q('우주'), q('why 바다'), q('Why?')]).toEqual([[SPACE], [SEA], [SPACE, SEA]]);
  });
  it('빠른 찾기는 same-book 규칙과 같은 답', () => {
    const all = [SPACE, SEA, 'Why?', 'Why? (우주)', '만복이네 떡집', '만복이네 떡집 1', '만복이네 떡집. 2, 장군이네 떡집', '장군이네 떡집', '어린 왕자 = The Little Prince', 'The Little Prince', '마당을 나온 암탉 : 황선미 동화', '마당을 나온 암탉',
      'Cam Jansen and the mystery of the stolen diamonds', 'The mystery of the stolen diamonds', 'Junie B. Jones and the stupid smelly bus. 1', 'Junie B. Jones and the stupid smelly bus', 'Dog man. 2, Unleashed', 'Dog Man Unleashed', 'Dog Man : Unleashed', 'Unleashed', '구름빵 (개정판)', '구름빵',
      'Magic Tree House 1 Dinosaurs Before Dark', 'Magic tree house. 1, Dinosaurs before dark', 'Magic Tree House : Dinosaurs Before Dark', 'Dinosaurs Before Dark', 'Magic Tree House'];
    for (const a of all) for (const b of all) expect([a, b, titleFinder([a])(b)]).toEqual([a, b, sameTitle(a, b)]);
  });
});

it('백업 합치기: 커리큘럼 판·책 이력도 없는 것만 더하고 두 번 합쳐도 그대로', () => {
  const d = (events: unknown[]) => ({ settings: null, reading: [], records: [], watch: [], history: { academy: [], events, students: [] } });
  const [a, b] = [{ key: 'why우주', at: '2026-12-01' }, { key: 'why바다', at: '2026-12-05' }];
  const once = applyBackup(d([a]), d([a, b]), 'merge').data;
  expect(once.history!.events).toEqual([b, a]);
  expect(applyBackup(once, d([a, b]), 'merge').data).toEqual(once);
});
