import { titleKey } from '../../src/core/account.ts';
import type { HistoryEntry } from '../../src/core/history.ts';
import { findMark } from '../../src/core/read-tags.ts';
import { bookRow, coverLookup, type BookRowRef } from './book-row.ts';
import { historyEntryHtml, openHistory, type HistoryCtx } from './history.ts';
import { readerChipFace, readerFilterTags, readMarker } from './read-tags.ts';
import { emptyShelf } from './shelf.ts';

let people = false;
let selected = '';

export function renderJournal(view: HTMLElement, ctx: HistoryCtx, header: string) {
  const { repo, esc } = ctx;
  const accounts = repo.accounts();
  const names = [...new Set([...accounts.map(a => a.nickname), ...readerFilterTags(repo)])];
  if (!names.includes(selected)) selected = names[0] ?? '';
  const reads = repo.reads();
  const marker = readMarker(repo, esc);
  const cover = coverLookup(repo);
  const loans = repo.loanHistory().sort((a, b) => (b.loanDate ?? '').localeCompare(a.loanDate ?? ''));
  const known = new Map(loans.filter(e => e.isbn13).map(e => [titleKey(e.title), e.isbn13]));
  const groups = new Map<string, HistoryEntry[]>();
  for (const e of loans) {
    const key = e.isbn13 || known.get(titleKey(e.title)) || titleKey(e.title);
    const group = groups.get(key) ?? [];
    group.push(e);
    groups.set(key, group);
  }
  const chip = (key: string, label: string, on: boolean) =>
    `<button class="chip${on ? ' on' : ''}" data-journal="${esc(key)}" aria-pressed="${on}">${label}</button>`;
  const dates = (e: HistoryEntry) => [
    e.loanDate ? `${e.loanDate} 대출` : '대출일 미상',
    e.returnedAt ? `${e.returnedAt} 반납 확인` : e.dueDate ? `${e.dueDate} 반납 예정` : '대출 중',
  ].join(' · ');
  const row = (book: BookRowRef, line: string) => bookRow({ ...book, cover: book.cover ?? cover(book.title) }, esc, {
    cls: 'hist-row', sub: `<small>${esc(line)}</small>${marker(book)}`,
  });
  const list = (rows: string[]) => rows.length ? `<ul class="hist-list">${rows.join('')}</ul>` : '<p class="meta">아직 기록이 없어요</p>';
  let body: string;
  if (people && names.length) {
    const ids = new Set(accounts.filter(a => a.nickname === selected).map(a => a.id));
    const borrowed = loans.filter(e => ids.has(e.accountId)).map(e => row(e, dates(e)));
    const byReader = new Map<(typeof reads.marks)[number], HistoryEntry>();
    for (const e of loans) {
      const mark = findMark(reads, e);
      if (mark && !byReader.has(mark)) byReader.set(mark, e);
    }
    const read = reads.marks.filter(m => m.tags.includes(selected)).map(m => {
      const latest = byReader.get(m);
      return latest ? row(latest, dates(latest)) : row(m, m.readAt ? `${m.readAt.slice(0, 10)} 읽음` : '읽음');
    });
    body = `<div class="chips read-filter" role="group" aria-label="가족">${names.map((name, i) =>
      chip(String(i), readerChipFace(repo, name) + esc(name), name === selected)).join('')}</div>
      <h3>빌린 책 · ${borrowed.length}건</h3>${list(borrowed)}
      <h3>읽은 책 · ${read.length}권</h3>${list(read)}`;
  } else {
    body = loans.length ? list([...groups.values()].map(group => {
      const latest = group[0]!;
      return row(latest, `${group.length}회 대출 · ${latest.loanDate ? '최근 ' + latest.loanDate : '대출일 미상'}`);
    })) : emptyShelf('내 서재를 새로 읽으면 빌린 책이 여기에 쌓여요');
  }
  view.innerHTML = `${header}<div class="chips" role="group" aria-label="기록 보기">
    ${chip('books', '책별', !people)}${chip('people', '사람별', people)}</div>
    ${loans.length ? historyEntryHtml(ctx) : ''}${body}`;
  view.querySelector<HTMLElement>('[data-act="loan-history"]')?.addEventListener('click', () => openHistory(ctx));
  view.querySelectorAll<HTMLElement>('[data-journal]').forEach(button => {
    button.onclick = () => {
      const key = button.dataset.journal!;
      people = key !== 'books';
      selected = names[Number(key)] ?? selected;
      renderJournal(view, ctx, header);
      view.querySelector<HTMLElement>(`[data-journal="${key}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
  });
}
