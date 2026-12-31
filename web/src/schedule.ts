import { isPurpleItem } from '../../src/core/purple.ts';
import { mscPlace } from '../../src/core/msc-view.ts';
import { emptyShelf } from './shelf.ts';
import { bookTitleBtn } from './book-row.ts';
// 읽을 목록 '스케줄' 보기: 수업 토요일 기준 주 리스트 + 위쪽 주 띠(달력 대신 가로 칩).
// 책마다 신청일·지금 단계(신청 전/신청됨/도착/대출중/반납)를 한 줄로. 계산은 src/core/weekplan.ts.
import { sourceTagger } from './source-tags.ts';
import { readBadges } from './read-tags.ts';
import { weekdayName } from '../../src/core/libraries.ts';
import { STAGE_LABEL, satLabel, stageCounts, weekPlan, type BookStage, type PlanBook, type PlanWeek } from '../../src/core/weekplan.ts';
import type { ReadingItem } from '../../src/core/schedule.ts';
import type { Repo } from './storage.ts';
import { mergeGapWeeks } from '../../src/core/academy-gaps.ts';
import { scheduleGapDates, scheduleGapRows } from './academy-weeks.ts';

export interface ScheduleCtx {
  repo: Repo;
  esc: (s: unknown) => string;
  icon: (name: string, cls?: string) => string;
  today: () => string;
  routineWeekday: () => number;
  /** 단계 줄을 누르면 (이 책 이력 시트). 표지·제목은 책 정보 (book-row.ts) */
  openBook: (item: ReadingItem) => void;
  /** 신청 전 책의 '찾기' */
  findBook: (item: ReadingItem) => void;
}

let showPast = false;

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const mdw = (iso: string) => `${md(iso)}(${weekdayName(new Date(`${iso}T12:00:00`).getDay())})`;

export function planFor(ctx: ScheduleCtx): PlanWeek[] {
  const repo = ctx.repo;
  return weekPlan(
    repo.readingList().filter(i => !isPurpleItem(i)),
    { accounts: repo.accounts(), applyLog: repo.applyLog(), history: repo.loanHistory() },
    ctx.today(),
    { applyWeekday: ctx.routineWeekday(), leadWeeks: repo.settings().leadWeeks || 2 },
  );
}

/** 단계는 색 점과 글자를 함께 표시 */
function stageChip(b: PlanBook, esc: ScheduleCtx['esc']): string {
  const st = b.stage.stage;
  const label = b.late ? '신청 늦음' : STAGE_LABEL[st];
  return `<span class="stage ${b.late ? 'late' : st}">${esc(label)}</span>`;
}

function bookLine(b: PlanBook, today: string): string {
  const s = b.stage;
  const who = s.who ? ` · ${s.who}` : '';
  switch (s.stage) {
    case 'before':
      if (!b.applyDate) return '신청일 미정';
      return b.late ? `신청일 ${mdw(b.applyDate)} 지남 · 지금 신청` : b.applyDate === today ? '오늘 신청' : `${mdw(b.applyDate)} 신청`;
    case 'applied':
      return `${s.date ? `${md(s.date)} 신청` : '신청됨'}${who}`;
    case 'arrived':
      return `찾아가기${s.date ? ` ${mdw(s.date)}까지` : ''}${who}`;
    case 'loan':
      return `${s.date ? `반납 ${mdw(s.date)}` : '빌리는 중'}${who}`;
    case 'returned':
      return `${s.date ? `${md(s.date)} 반납 확인` : '반납'}${who}`;
  }
}

function weekHtml(w: PlanWeek, ctx: ScheduleCtx, idx: number): string {
  const { esc } = ctx;
  const today = ctx.today();
  const accounts = ctx.repo.accounts();
  const counts = stageCounts(w.books);
  const order: BookStage[] = ['before', 'applied', 'arrived', 'loan', 'returned'];
  const summary = order
    .filter((k) => counts[k])
    .map((k) => `${STAGE_LABEL[k]} ${counts[k]}`)
    .join(' · ');
  const title = w.saturday ? satLabel(w.saturday) : '날짜 미정';
  const tags = sourceTagger(ctx.repo);
  const reads = readBadges(ctx.repo, esc);
  return `<section class="group sched-week ${w.current ? 'now' : ''} ${w.past ? 'past' : ''}" id="sw-${idx}" aria-label="${esc(title)}">
    <div class="group-head"><h3>${esc(title)}${w.current ? '<span class="tag accent">이번 주</span>' : ''}${w.estimated ? '<span class="tag">예상</span>' : ''}</h3><span class="meta num">${w.books.length ? `${w.books.length}권` : '책 없음'}</span></div>
    <p class="meta sched-sum">${esc(summary)}</p>
    <ul class="rows sched-grid">${w.books
      .map((b) => {
        const place = b.item.source?.kind === 'academy' ? mscPlace(b.item.title, accounts) : null;
        const cls = b.classDate ? '수업 ' + mdw(b.classDate) : '';
        return `<li class="sched-item">
          ${bookTitleBtn({ title: b.item.title, isbn13: b.item.isbn13, authors: b.item.authors, publisher: b.item.publisher, cover: b.item.cover }, esc, { cls: 'sched-main', cover: 'lg' })}
          <button type="button" class="sched-stage" data-sch="open" data-id="${esc(b.item.id)}">
            <span class="sched-status">${stageChip(b, esc)}${tags(b.item)}${reads(b.item)}</span>
            ${cls ? `<small class="class-day">${esc(cls)}</small>` : ''}
            <small>${esc(bookLine(b, today))}${b.item.done ? ' · 다 읽음' : ''}</small>
            ${place ? `<small>${esc(place)}</small>` : ''}
          </button>
          ${b.stage.stage === 'before' && !b.item.done ? `<button class="btn small" data-sch="find" data-id="${esc(b.item.id)}">찾기</button>` : ''}
        </li>`;
      })
      .join('')}${scheduleGapRows(w.saturday, ctx.repo, esc, today)}</ul></section>`;
}

/** 스케줄 보기 본문 (읽을 목록 탭 안) */
export function scheduleHtml(ctx: ScheduleCtx): string {
  const { esc } = ctx;
  // 학원 책 없는 주(테스트 주간 등)도 빈 칸으로
  const weeks = mergeGapWeeks(planFor(ctx), scheduleGapDates(ctx.repo, ctx.today()), ctx.today()) as PlanWeek[];
  if (!weeks.length) return emptyShelf('읽을 목록에 책을 넣으면 주별 일정이 보여요');
  const past = weeks.filter((w) => w.past);
  const shown = weeks.map((w, i) => ({ w, i })).filter(({ w }) => showPast || !w.past);
  const strip = shown
    .filter(({ w }) => w.saturday)
    .map(({ w, i }) => {
      const c = stageCounts(w.books);
      const pending = w.books.filter((b) => b.stage.stage === 'before' && !b.item.done).length;
      return `<a class="wk-chip ${w.current ? 'on' : ''}" href="#sw-${i}" data-sch="jump" data-idx="${i}" ${w.current ? 'aria-current="true"' : ''}>
        <b class="num">${md(w.saturday!)}</b><small>${pending ? `신청 ${pending}` : c.arrived ? `도착 ${c.arrived}` : w.books.length ? `${w.books.length}권` : '책 없음'}</small></a>`;
    })
    .join('');
  return `<div class="wk-strip" role="navigation" aria-label="수업 주 바로가기">${strip}</div>
    ${past.length ? `<button class="link inline sched-past" data-sch="past" aria-expanded="${showPast}">${showPast ? '지난 수업 주 숨기기' : `지난 수업 주 ${past.length}개 보기`}</button>` : ''}
    <p class="meta sched-legend">신청일 = 수업 ${ctx.repo.settings().leadWeeks || 2}주 전 ${weekdayName(ctx.routineWeekday())}요일 (새로 넣는 책부터, 이미 넣은 책은 정해 둔 주에)${weeks.some((w) => w.estimated) ? " · '예상'은 수업일 없이 짐작한 주" : ''}</p>
    ${shown.map(({ w, i }) => weekHtml(w, ctx, i)).join('')}`;
}

export function bindSchedule(view: HTMLElement, ctx: ScheduleCtx, rerender: () => void) {
  const items = () => ctx.repo.readingList();
  view.querySelectorAll<HTMLElement>('[data-sch]').forEach((el) => {
    el.addEventListener('click', (e) => {
      const act = el.dataset.sch;
      if (act === 'jump') {
        e.preventDefault();
        document.getElementById(`sw-${el.dataset.idx}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (act === 'past') {
        showPast = !showPast;
        return rerender();
      }
      const item = items().find((i) => i.id === el.dataset.id);
      if (!item) return;
      if (act === 'open') ctx.openBook(item);
      if (act === 'find') ctx.findBook(item);
    });
  });
  // 처음 열면 이번 주(없으면 다음 주)로 띠를 옮긴다
  const on = view.querySelector<HTMLElement>('.wk-chip.on') ?? view.querySelector<HTMLElement>('.wk-chip');
  on?.parentElement?.scrollTo?.({ left: Math.max(0, on.offsetLeft - 16) });
}
