// MSC(학원 커리큘럼) 탭의 책 카드·텍스트·인쇄 (순수 함수). 퍼플 탭과 같은 모양으로 보여 주려고 만든 값.
// 수업 주차(토요일) 순. 책마다 수업일·신청일·지금 단계(weekplan.ts)와 받는 곳, 책 없는 주는 이유 한 줄.
// 학생 이름·계정 별명은 넣지 않는다 (화면·텍스트·인쇄 모두).
import type { LibraryAccount } from './account.ts';
import { sameTitle } from './same-book.ts';
import type { AcademyGap } from './academy-gaps.ts';
import { weekdayName } from './libraries.ts';
import { md, localDay, type PrintCard, type PrintDoc } from './print-books.ts';
import type { ReadingItem } from './schedule.ts';
import { saturdayOf, STAGE_LABEL, weekPlan, type BookStage, type StageSources } from './weekplan.ts';

const mdw = (iso: string) => `${md(iso)}(${weekdayName(new Date(`${iso}T12:00:00`).getDay())})`;

export interface MscBook {
  title: string;
  isbn13: string | null;
  author: string | null;
  cover: string | null;
  classDate: string | null;
  /** 신청 전이면 신청할 날, 신청했으면 실제로 신청한 날 (직접 빌렸거나 모르면 null) */
  applyDate: string | null;
  stage: BookStage;
  /** 신청일이 지났는데 신청 전 */
  late: boolean;
  /** 상태 글: 신청 전 / 신청 늦음 / 신청됨 / 도착 / 대출중 / 반납 */
  stageText: string;
  /** 받는 곳(상호대차 수령처) 또는 빌린 도서관 */
  place: string | null;
  done: boolean;
}

export interface MscWeek {
  saturday: string;
  /** '12/26(토) 수업' */
  label: string;
  current: boolean;
  books: MscBook[];
  gaps: Array<{ classDate: string; label: string; reason: string }>;
}

/** 받는 곳: 진행 중 상호대차의 수령처 → 대출 중이면 빌린 도서관 */
export function mscPlace(title: string, accounts: Array<Pick<LibraryAccount, 'status'>>): string | null {
  for (const a of accounts) {
    const i = a.status?.interloans.find((x) => x.active && sameTitle(x.title, title));
    if (i?.to) return `받는 곳 ${i.to}`;
  }
  for (const a of accounts) {
    const l = a.status?.loans.find((x) => sameTitle(x.title, title));
    if (l?.library) return `빌린 곳 ${l.library}`;
  }
  return null;
}

/**
 * MSC 탭 책 목록: 학원 커리큘럼에서 온 읽을 목록 책 + 책 없는 주. 이번 주부터 (지난 수업은 뺀다).
 * gaps 는 모든 학생의 책 없는 주 (같은 날 같은 이유는 한 번)
 */
export function mscWeeks(items: ReadingItem[], gaps: AcademyGap[], src: StageSources, today: string, opts: { applyWeekday: number; leadWeeks?: number }): MscWeek[] {
  const thisSat = saturdayOf(today);
  const academy = items.filter((i) => i.source?.kind === 'academy');
  const map = new Map<string, MscWeek>();
  const week = (sat: string) => {
    let w = map.get(sat);
    if (!w) map.set(sat, (w = { saturday: sat, label: `${mdw(sat)} 수업`, current: sat === thisSat, books: [], gaps: [] }));
    return w;
  };
  for (const pw of weekPlan(academy, src, today, opts)) {
    if (!pw.saturday || pw.saturday < thisSat) continue;
    const w = week(pw.saturday);
    for (const b of pw.books)
      w.books.push({
        title: b.item.title,
        isbn13: b.item.isbn13 ?? null,
        author: b.item.authors?.length ? b.item.authors.join(', ') : null,
        cover: b.item.cover ?? null,
        classDate: b.classDate,
        applyDate: b.stage.stage === 'before' ? b.applyDate : (b.stage.requestedAt ?? null),
        stage: b.stage.stage,
        late: b.late,
        stageText: b.late ? '신청 늦음' : STAGE_LABEL[b.stage.stage],
        place: mscPlace(b.item.title, src.accounts),
        done: !!b.item.done,
      });
  }
  const seen = new Set<string>();
  for (const g of gaps) {
    const sat = saturdayOf(g.classDate);
    if (sat < thisSat || seen.has(`${g.classDate}|${g.reason}`)) continue;
    seen.add(`${g.classDate}|${g.reason}`);
    week(sat).gaps.push({ classDate: g.classDate, label: g.label, reason: g.reason });
  }
  return [...map.values()].sort((a, b) => a.saturday.localeCompare(b.saturday));
}

/** 처음·마지막 수업일 'M/D ~ M/D' */
export function mscRange(weeks: MscWeek[]): string {
  const dates = weeks.flatMap((w) => [...w.books.map((b) => b.classDate ?? w.saturday), ...w.gaps.map((g) => g.classDate)]).sort();
  if (!dates.length) return '';
  const a = md(dates[0]!);
  const b = md(dates[dates.length - 1]!);
  return a === b ? a : `${a} ~ ${b}`;
}

/** 카드 칩: 수업일 · 신청일 · 상태 */
export function mscChips(b: MscBook): string[] {
  return [b.classDate ? `수업 ${mdw(b.classDate)}` : null, b.applyDate ? `신청 ${md(b.applyDate)}` : null, b.stageText].filter((x): x is string => !!x);
}

/**
 * 텍스트로 보기 (문자로 보내기 좋게):
 * MSC 커리큘럼 M/D ~ M/D
 * (빈 줄) M/D(토) 책 제목 – 신청일 M/D · 상태 · 받는 곳
 * 책 없는 주: M/D(토) 책 없음 – 이유
 */
export function mscText(weeks: MscWeek[]): string {
  const out = [`MSC 커리큘럼 ${mscRange(weeks)}`.trim()];
  for (const w of weeks) {
    const lines = [
      ...w.books.map((b) => `${mdw(b.classDate ?? w.saturday)} ${b.title} – ${[b.applyDate ? `신청일 ${md(b.applyDate)}` : b.stage === 'before' ? '신청일 미정' : null, b.stageText, b.place].filter(Boolean).join(' · ')}`),
      ...w.gaps.map((g) => `${mdw(g.classDate)} 책 없음 – ${g.reason}`),
    ];
    if (lines.length) out.push(lines.join('\n'));
  }
  return out.join('\n\n');
}

export function mscCard(b: MscBook): PrintCard {
  return { title: b.title, author: b.author, cover: b.cover, chips: mscChips(b), lines: b.place ? [{ name: b.place, text: '', tone: null }] : [], more: 0, note: null };
}

/** 인쇄: 'MSC 커리큘럼 · M/D ~ M/D (확인한 날 M/D)', 수업 주차별 묶음 */
export function mscPrintDoc(weeks: MscWeek[], checkedAt?: string | null): PrintDoc {
  const n = weeks.reduce((s, w) => s + w.books.length, 0);
  const range = mscRange(weeks);
  return {
    title: `MSC 커리큘럼${range ? ` · ${range}` : ''}${checkedAt ? ` (확인한 날 ${md(localDay(checkedAt))})` : ''}`,
    subtitle: [`${weeks.length}주`, `책 ${n}권`].join(' · '),
    groups: weeks.map((w) => ({ label: w.label, cards: w.books.map(mscCard), notes: w.gaps.map((g) => `책 없음 · ${g.reason}`) })),
  };
}
