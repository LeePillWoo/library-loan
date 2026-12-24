import { expect, it } from 'vitest';
import { parseLoans } from '../src/sources/anyang-mypage.ts';
import { coverQueries } from '../src/core/cover-title.ts';
import { sameTitle } from '../src/core/same-book.ts';
import { detailBook } from '../src/sources/uiwang.ts';
import { MemoryStore, Repo } from '../web/src/storage.ts';

it('삭제한 알림은 다시 추가하지 않고 상태가 바뀌면 표시한다', () => {
  const store = new MemoryStore();
  const repo = new Repo(store);
  const n = { key: 'arrival:1', target: 'library', at: '2026-12-20', title: '예약', text: '준비 중' };
  repo.addNotices([n]);
  repo.markNoticesRead();
  repo.dismissNotice(n);
  const reopened = new Repo(store);
  reopened.addNotices([n]);
  expect(reopened.notices()).toEqual([]);
  const changed = { ...n, text: '도착' };
  reopened.addNotices([changed]);
  expect(reopened.notices()).toEqual([changed]);
});

it('등록번호와 ISBN, 연기 불가 문구를 구분한다', () => {
  const html = '<ul class="article-list"><li><p class="title">예시</p><p>등록번호 : AB1234</p><p>ISBN : 9788936434267</p><p>반납연기 : 예약자가 있어 연기 불가</p><p>대출일 : 2026.12.12</p></li></ul>';
  expect(parseLoans(html, '2026-12-20')[0]).toMatchObject({ regNo: 'AB1234', isbn13: '9788936434267', renewReason: '예약자가 있어 연기 불가' });
});

it('의왕 영문 제목의 따옴표·기호와 공개 상세 링크를 보존한다', () => {
  const html = `<ul class="article-list"><li><p class="title"><a onclick="fnSearchResultDetail(123,456,'BO')">Pug pals : two&apos;s a crowd</a></p><p>저자 : 가상 작가</p><p>대출일 : 2026.12.12</p></li>
    <li><p class="title">Help! A Vampire&#039;s Coming! &amp; &quot;B&#x27;s&quot;</p><p>대출일 : 2026.12.12</p></li></ul>`;
  const rows = parseLoans(html, '2026-12-20');
  expect(rows[0]).toMatchObject({ title: "Pug pals : two's a crowd", authors: ['가상 작가'], detail: { speciesKey: '123', bookKey: '456' } });
  expect(rows[1]?.title).toBe(`Help! A Vampire's Coming! & "B's"`);
  expect(detailBook('<p>ISBN: 0-439-55606-6</p>')).toMatchObject({ isbn13: '9780439556064' });
});

it('시리즈와 부제를 다시 찾되 다른 권은 제외한다', () => {
  const title = 'Heroes in training. 13, Hermes and the horse with wings';
  expect(coverQueries(title)).toContain('Hermes and the horse with wings');
  expect(sameTitle(title, 'Hermes and the Horse with Wings')).toBe(true);
  expect(sameTitle(title, title.replace('13', '12'))).toBe(false);
  expect(sameTitle('별빛 마을 꾹꾹이 식당. 1', '별빛 마을 꾹꾹이 식당 . 1 , 꼬마 북극 여우 손님')).toBe(true);
  expect(sameTitle('예시 1', '예시 2')).toBe(false);
  expect(sameTitle('Help! A Vampire s Coming!', 'HELP! A vAmpire＇s COMING!')).toBe(true);
  expect(coverQueries('Pug pals : two s a crowd')).toEqual(expect.arrayContaining(['Pug pals', "two's a crowd", 'two s a crowd']));
});
