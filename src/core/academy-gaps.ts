// 학원 커리큘럼에서 책이 없는 주 (테스트 주간·휴강·책 미정 등). 순수 함수.
// 사이트 응답에서 itemId "0"(또는 제목 없음) 행은 책이 아니라 그 주의 사정이다. 그냥 빼면 그 주가 목록에서 사라져
// '빠뜨렸나?' 싶으니, 빈 칸으로 남기고 이유를 한 줄로 알려 준다. 응답에 아예 없는 주(같은 과정 안의 빈 주)도 같이.
import { isEmptyRow, nextStartOf, rowClassDate, type AcademyItem, type AcademyResponse } from './academy.ts';
import { mondayOf } from './needby.ts';

export interface AcademyGap {
  /** 그 주 수업일 */
  classDate: string;
  /** 짧은 이름: '테스트 주간', '휴강' … */
  label: string;
  /** 사람에게 보여 줄 한 줄 */
  reason: string;
}

export const DEFAULT_GAP_REASON = '학원 커리큘럼에 이번 주 책이 없어요';

const RULES: Array<{ re: RegExp; label: string; reason: string }> = [
  { re: /테스트|test|레벨\s*평가|진단/i, label: '테스트 주간', reason: '이번 주는 테스트 주간이라 책이 없어요' },
  { re: /시험|평가/, label: '시험 주간', reason: '이번 주는 시험 주간이라 책이 없어요' },
  { re: /휴강|휴원|휴무|쉬는|쉽니다|쉼/, label: '휴강', reason: '이번 주는 휴강이라 책이 없어요' },
  { re: /방학/, label: '방학', reason: '이번 주는 방학이라 책이 없어요' },
  { re: /연휴|명절|추석|설날|공휴일/, label: '연휴', reason: '이번 주는 연휴라 수업 책이 없어요' },
  { re: /특강|행사|발표|보강/, label: '특강', reason: '이번 주는 특강·행사 주간이라 책이 없어요' },
  { re: /미정|추후|공지\s*예정|정해지지/, label: '책 미정', reason: '이번 주 책은 아직 정해지지 않았어요' },
];

const clean = (s: unknown) => (s == null ? '' : String(s).replace(/\s+/g, ' ').trim());

/** 책 없는 행 → 이유. 제목·반 이름·비고 같은 글 칸을 모두 보고, 모르는 글이면 그 글을 괄호로 덧붙인다 */
export function emptyWeekReason(r: Partial<AcademyItem> & Record<string, unknown>): { label: string; reason: string } {
  const texts = Object.entries(r)
    .filter(([k, v]) => typeof v === 'string' && !/img|url|date|year|itemId|amount|saleStatus/i.test(k))
    .map(([, v]) => clean(v))
    .filter(Boolean);
  for (const t of texts) {
    const hit = RULES.find((x) => x.re.test(t));
    if (hit) return { label: hit.label, reason: hit.reason };
  }
  // 제목 칸에 뭔가 적혀 있으면 그대로 (짧게)
  const title = clean(r.title);
  if (title && title !== '0' && !/^[-–—.·\s]+$/.test(title)) {
    const t = title.length > 24 ? `${title.slice(0, 24)}…` : title;
    return { label: t, reason: `이번 주는 책이 없어요 (${t})` };
  }
  return { label: '책 없음', reason: DEFAULT_GAP_REASON };
}

const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
};

/** 같은 과정 안에서 이만큼(주)까지 빈 주는 '응답에 없는 주'로 채운다 (그보다 길면 방학·시즌 사이로 보고 채우지 않음) */
const MAX_HOLE_WEEKS = 3;

/**
 * 응답 → 책 없는 주. 날짜순, 한 주에 하나.
 * - itemId "0"·제목 없는 행: 그 행 글에서 이유
 * - 책 있는 주 사이에 응답에 없는 주(같은 과정, 3주 이하): 기본 안내
 * 그 주에 다른 책이 있으면 빈 칸이 아니다.
 */
export function academyGaps(data: AcademyResponse): AcademyGap[] {
  if (data.error) return [];
  const nextStart = nextStartOf(data);
  const rows: Array<{ date: string; next: boolean; empty: boolean; r: AcademyItem }> = [];
  for (const c of data.crcl ?? []) {
    const r = c?.result;
    if (!r) continue;
    const date = rowClassDate(r, nextStart);
    if (date) rows.push({ date, next: !r.classDate, empty: isEmptyRow(r), r });
  }
  const bookWeeks = new Set(rows.filter((x) => !x.empty).map((x) => mondayOf(x.date)));
  const out = new Map<string, AcademyGap>();
  for (const x of rows) {
    const wk = mondayOf(x.date);
    if (!x.empty || bookWeeks.has(wk) || out.has(wk)) continue;
    out.set(wk, { classDate: x.date, ...emptyWeekReason(x.r as AcademyItem & Record<string, unknown>) });
  }
  // 응답에 아예 없는 주 (같은 과정 안, 수업 요일은 앞 주와 같게)
  for (const season of [false, true]) {
    const dates = [...new Set(rows.filter((x) => x.next === season).map((x) => x.date))].sort();
    for (let i = 1; i < dates.length; i++) {
      const gapWeeks = Math.round((Date.parse(`${dates[i]}T00:00:00Z`) - Date.parse(`${dates[i - 1]}T00:00:00Z`)) / (7 * 864e5)) - 1;
      if (gapWeeks < 1 || gapWeeks > MAX_HOLE_WEEKS) continue;
      for (let k = 1; k <= gapWeeks; k++) {
        const d = addDays(dates[i - 1]!, 7 * k);
        const wk = mondayOf(d);
        if (!bookWeeks.has(wk) && !out.has(wk)) out.set(wk, { classDate: d, label: '책 없음', reason: DEFAULT_GAP_REASON });
      }
    }
  }
  return [...out.values()].sort((a, b) => a.classDate.localeCompare(b.classDate));
}

/** 오늘 이후(오늘 포함) 빈 주만 */
export const upcomingGaps = (gaps: AcademyGap[] | null | undefined, today: string) => (gaps ?? []).filter((g) => g.classDate >= today);

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

/** 확인하기 결과에 붙일 짧은 글: "책 없는 주: 12/26 테스트 주간, 1/9 휴강" */
export function gapNote(gaps: AcademyGap[]): string {
  if (!gaps.length) return '';
  const shown = gaps.slice(0, 3).map((g) => `${md(g.classDate)} ${g.label}`);
  return `책 없는 주: ${shown.join(', ')}${gaps.length > 3 ? ` 외 ${gaps.length - 3}주` : ''}`;
}

/** 스케줄(수업 토요일 기준 주)에 빈 주 끼워 넣기: 그 주가 없으면 책 0권인 주를 만든다 */
export function mergeGapWeeks<W extends { saturday: string | null; books: unknown[]; current: boolean; past: boolean; estimated: boolean }>(
  weeks: W[],
  gapDates: string[],
  today: string,
): Array<W | { saturday: string; books: never[]; current: boolean; past: boolean; estimated: boolean }> {
  const satOf = (iso: string) => addDays(mondayOf(iso), 5);
  const thisSat = satOf(today);
  const have = new Set(weeks.map((w) => w.saturday));
  const extra = [...new Set(gapDates.map(satOf))].filter((s) => !have.has(s)).map((s) => ({ saturday: s, books: [] as never[], current: s === thisSat, past: s < thisSat, estimated: false }));
  if (!extra.length) return weeks;
  const dated = [...weeks.filter((w) => w.saturday), ...extra].sort((a, b) => a.saturday!.localeCompare(b.saturday!));
  return [...dated, ...weeks.filter((w) => !w.saturday)];
}
