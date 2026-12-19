import { describe, expect, it } from 'vitest';
import { shortAuthor, similarCard, similarChip, splitSeries } from '../src/core/purple-similar.ts';
import { toSuggestion } from '../src/core/purple-match.ts';

describe('비슷한 책 후보 카드 값', () => {
  it('저자 칸 다듬기', () => {
    expect(shortAuthor('by Nancy Krulik;, illustrated by John ＆ Wendy')).toBe('Nancy Krulik');
    expect(shortAuthor('by Mary Pope Osborne , illustrated by Sal Murdocca')).toBe('Mary Pope Osborne');
    expect(shortAuthor('Story by Cynthia Rylant; Pictures by Suçie Stevenson')).toBe('Cynthia Rylant');
    expect(shortAuthor('수지 클라인 지음')).toBe('수지 클라인');
    expect(shortAuthor(null)).toBeNull();
  });
  it('시리즈·권호·책 제목 나누기', () => {
    expect(splitSeries('Katie Kazoo, switcheroo. 17, Write on!')).toEqual({ series: 'Katie Kazoo, switcheroo', vol: '17', title: 'Write on!' });
    expect(splitSeries('Magic tree house. 2, (The)knight at dawn')).toEqual({ series: 'Magic tree house', vol: '2', title: '(The)knight at dawn' });
    expect(splitSeries('JUNIE B. JONES AND THE STUPID SMELLY Bus. 1')).toEqual({ series: null, vol: '1', title: 'JUNIE B. JONES AND THE STUPID SMELLY Bus' });
    expect(splitSeries('Write on !')).toEqual({ series: null, vol: null, title: 'Write on!' });
  });
  it('카드 한 장: 표지는 후보 그대로, 출판사·연도 한 줄', () => {
    const s = toSuggestion({ title: 'Katie Kazoo, switcheroo. 17, Write on!', authors: ['by Nancy Krulik;, illustrated'], publisher: 'Grosset & Dunlap', isbn13: '9780000000011', isbn10: null, thumbnail: 'https://example.invalid/c.jpg', year: '2009' });
    expect(s.thumbnail).toBe('https://example.invalid/c.jpg');
    expect(similarCard(s)).toMatchObject({ series: 'Katie Kazoo, switcheroo', vol: '17', title: 'Write on!', author: 'Nancy Krulik', pubLine: 'Grosset & Dunlap · 2009' });
  });
  it('소장 칩', () => {
    expect(similarChip(undefined).text).toBe('고르면 소장 확인');
    expect(similarChip('loading')).toEqual({ text: '소장 확인 중', tone: 'wait' });
    expect(similarChip([{ libraryId: 'anyang-manan', state: 'available', due: null, callNos: [] }])).toEqual({ text: '안양 대출가능 1곳', tone: 'ok' });
    expect(similarChip([]).text).toBe('도서관에 없음');
  });
});
