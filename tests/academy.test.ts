import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { academyBooks, academyHash, academyWeeks, diffAcademy, diffSummary, planAcademyUpdate, type AcademyResponse } from '../src/core/academy.ts';

const fx = JSON.parse(readFileSync(new URL('./fixtures/academy-msc.json', import.meta.url), 'utf8')) as AcademyResponse;

describe('학원 커리큘럼 사이트 응답', () => {
  const weeks = academyWeeks(fx);
  const books = academyBooks(weeks);
  it('테스트 행(itemId 0)은 빼고, 주차만 있는 다음 과정은 시작일부터 계산', () => {
    expect(weeks.find((w) => /테스트/.test(w.title))).toBeUndefined();
    expect(weeks[0]).toMatchObject({ classDate: '2027-01-02', title: '톰 소여의 모험', cover: 'https://example.invalid/cover/1.jpg' });
    expect(weeks.at(-1)).toMatchObject({ classDate: '2027-04-03', title: '어린 왕자', next: true });
  });
  it('이어지는 주는 한 권으로, (1/2) 표시는 뗌', () => {
    const b = books.find((x) => x.title === '생각이 크는 인문학 10 생명')!;
    expect(b.classDates).toEqual(['2027-03-13', '2027-03-20']);
    expect(books).toHaveLength(12);
  });
  it('오류 코드는 안내 문구로', () => {
    expect(() => academyWeeks({ error: 'error2' })).toThrow(/검색 결과가 없어요/);
  });
  it('같은 내용이면 해시가 같고, 바뀌면 다르다', () => {
    expect(academyHash(academyBooks(academyWeeks(fx)))).toBe(academyHash(books));
    const changed = books.map((b, i) => (i === 1 ? { ...b, classDate: '2027-01-16', classDates: ['2027-01-16'] } : b));
    expect(academyHash(changed)).not.toBe(academyHash(books));
  });
  it('바뀐 점: 추가·빠짐·날짜 변경·같은 날 다른 책', () => {
    const next = books
      .filter((b) => b.title !== '사기열전')
      .map((b) => (b.title === '궁금했어, 에너지' ? { ...b, classDate: '2027-04-10', classDates: ['2027-04-10'] } : b))
      .map((b) => (b.title === '재미있는 법 이야기' ? { ...b, title: '법은 왜 필요할까', classDates: [b.classDate] } : b));
    next.push({ title: '마당을 나온 암탉', author: '황선미', publisher: '사계절', cover: null, amount: null, classDate: '2027-02-27', classDates: ['2027-02-27'] });
    const d = diffAcademy(books, next);
    expect(d.moved.map((m) => m.book.title)).toEqual(['궁금했어, 에너지']);
    expect(d.replaced.map((r) => [r.from.title, r.to.title])).toEqual([
      ['재미있는 법 이야기', '법은 왜 필요할까'],
      ['사기열전', '마당을 나온 암탉'],
    ]);
    expect(diffSummary(d)).toBe('2권 바뀜, 1권 날짜 변경');
  });
  it('목록 반영: 신청 전 책은 날짜를 바꾸고, 신청한 책은 표시만, 빠진 책은 지우지 않음', () => {
    const items = [
      { id: 'a', title: '궁금했어, 에너지', needBy: '2027-03-27', source: { kind: 'academy' as const, studentId: 's1' } },
      { id: 'b', title: '사기열전', needBy: '2027-02-27', source: { kind: 'academy' as const, studentId: 's1' } },
      { id: 'c', title: '톰 소여의 모험', needBy: '2027-01-02', source: { kind: 'academy' as const, studentId: 's1' } },
    ];
    const next = books.filter((b) => b.title !== '사기열전').map((b) => (b.title === '궁금했어, 에너지' || b.title === '톰 소여의 모험' ? { ...b, classDate: '2027-04-10', classDates: ['2027-04-10'] } : b));
    const plan = planAcademyUpdate(items, 's1', diffAcademy(books, next), (i) => i.id === 'c');
    expect(plan.updates).toEqual([
      { id: 'c', patch: { flag: '커리큘럼이 바뀌었어요: 수업 01-02 → 04-10' } },
      { id: 'a', patch: { needBy: '2027-04-10', classDates: ['2027-04-10'], flag: null } },
      { id: 'b', patch: { flag: '커리큘럼에서 빠짐' } },
    ]);
  });
});

describe('시즌 알림', () => {
  it('다음 시즌 시작일: 응답 값이 있으면 그것, 없으면 마지막 수업 다음 토요일', async () => {
    const { nextSeasonStart } = await import('../src/core/academy.ts');
    expect(nextSeasonStart('2027-02-20', { nextYear: '2027', nextStartDate: '0306' })).toBe('2027-03-06');
    expect(nextSeasonStart('2027-02-20', { nextYear: '2027', nextStartDate: '0102' })).toBe('2027-02-27');
    expect(nextSeasonStart('2027-02-20', null)).toBe('2027-02-27');
    expect(nextSeasonStart('2027-02-18', null)).toBe('2027-02-20');
  });
  it('14일 전 첫 알림, 11일 전 한 번 더, 7일 전 마지막', async () => {
    const { seasonAlertDue } = await import('../src/core/academy.ts');
    const s = '2027-03-06';
    expect(seasonAlertDue(s, '2027-02-19', [])).toBe(null);
    expect(seasonAlertDue(s, '2027-02-20', [])).toBe('first');
    expect(seasonAlertDue(s, '2027-02-21', ['first'])).toBe(null);
    expect(seasonAlertDue(s, '2027-02-23', ['first'])).toBe('again');
    expect(seasonAlertDue(s, '2027-02-24', ['first', 'again'])).toBe(null);
    expect(seasonAlertDue(s, '2027-02-27', ['first', 'again'])).toBe('last');
    expect(seasonAlertDue(s, '2027-02-28', ['first', 'again', 'last'])).toBe(null);
    expect(seasonAlertDue(s, '2027-03-06', [])).toBe(null);
  });
});
