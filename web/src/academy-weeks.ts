// 학원 커리큘럼 주 단위 보조 (APK·웹 공용 화면 조각):
// - 책 없는 주(테스트 주간·휴강 등)를 읽을 목록·스케줄에 빈 칸으로 (계산은 src/core/academy-gaps.ts)
// - 2주 연속 읽는 책의 둘째 주 항목 만들기·맞추기 (계산은 src/core/twoweek.ts)
import { upcomingGaps, type AcademyGap } from '../../src/core/academy-gaps.ts';
import { applyDateFor, mondayOf } from '../../src/core/needby.ts';
import { weekLabel, weekStart, type ReadingItem, type WeekGroup } from '../../src/core/schedule.ts';
import { isSecondCopy, secondCopyInfo, syncPairs } from '../../src/core/twoweek.ts';
import { saturdayOf } from '../../src/core/weekplan.ts';
import { studentName } from './academy-client.ts';
import { newId, type Repo } from './storage.ts';

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const mdw = (iso: string) => `${md(iso)}(${DOW[new Date(`${iso}T12:00:00`).getDay()]})`;

export interface StudentGap extends AcademyGap {
  studentId: string;
  name: string;
}

/** 모든 학생의 다가오는 책 없는 주 */
export function studentGaps(repo: Repo, today: string): StudentGap[] {
  return repo
    .students()
    .flatMap((s) => upcomingGaps(s.gaps, today).map((g) => ({ ...g, studentId: s.id, name: studentName(s.id) ?? (s.nickname?.trim() || '학생') })))
    .sort((a, b) => a.classDate.localeCompare(b.classDate));
}

/** 수업일 → 읽을 목록의 주(신청일이 든 주, 지났으면 이번 주). batch-ui·academy-ui 와 같은 규칙 */
export function applyWeekOf(classDate: string, today: string, weekday: number, lead: number): string {
  const wk = mondayOf(applyDateFor(classDate, weekday, lead));
  const now = weekStart(today);
  return wk < now ? now : wk;
}

type Esc = (s: unknown) => string;

function gapLi(g: StudentGap, esc: Esc, many: boolean): string {
  return `<li class="gap-card" aria-label="${esc(`${md(g.classDate)} 수업 책 없음`)}">
    <span class="gap-date num">${esc(mdw(g.classDate))}</span>
    <span class="gap-copy"><b>책 없는 주${g.label !== '책 없음' ? ` · ${esc(g.label)}` : ''}</b><small>${many ? `${esc(g.name)} · ` : ''}${esc(g.reason)}</small></span>
  </li>`;
}

/** 읽을 목록(신청 주별): 빈 주만 있는 주도 묶음으로 넣는다 */
export function withGapGroups(groups: WeekGroup[], repo: Repo, today: string, weekday: number): WeekGroup[] {
  const lead = repo.settings().leadWeeks || 2;
  const weeks = new Set(studentGaps(repo, today).map((g) => applyWeekOf(g.classDate, today, weekday, lead)));
  const have = new Set(groups.map((g) => g.week));
  const extra = [...weeks].filter((w) => !have.has(w)).map((w) => ({ week: w, label: weekLabel(w), items: [] as ReadingItem[] }));
  if (!extra.length) return groups;
  const dated = [...groups.filter((g) => g.week), ...extra].sort((a, b) => a.week!.localeCompare(b.week!));
  return [...dated, ...groups.filter((g) => !g.week)];
}

/** 읽을 목록 한 주 묶음 끝에 붙일 빈 칸 */
export function readingGapRows(week: string | null, repo: Repo, esc: Esc, today: string, weekday: number): string {
  if (!week) return '';
  const lead = repo.settings().leadWeeks || 2;
  const all = studentGaps(repo, today);
  const many = new Set(all.map((g) => g.studentId)).size > 1;
  return all
    .filter((g) => applyWeekOf(g.classDate, today, weekday, lead) === week)
    .map((g) => gapLi(g, esc, many))
    .join('');
}

/** 스케줄(수업 토요일 주) 칸 */
export function scheduleGapRows(saturday: string | null, repo: Repo, esc: Esc, today: string): string {
  if (!saturday) return '';
  const all = studentGaps(repo, today);
  const many = new Set(all.map((g) => g.studentId)).size > 1;
  return all
    .filter((g) => saturdayOf(g.classDate) === saturday)
    .map((g) => gapLi(g, esc, many))
    .join('');
}

/** 스케줄에 끼워 넣을 빈 주 수업일들 */
export const scheduleGapDates = (repo: Repo, today: string) => studentGaps(repo, today).map((g) => g.classDate);

/**
 * 2주 연속 책의 둘째 주 항목을 만들고 맞춘다. 바뀌었을 때만 저장. 읽을 목록을 그리기 전·자동 신청 전에 부른다.
 */
export function ensurePairs(repo: Repo, today: string, weekday: number): boolean {
  const items = repo.readingList();
  if (!items.some((i) => i.source?.kind === 'academy' && (i.classDates?.length ?? 0) > 1) && !items.some((i) => i.pair)) return false;
  const lead = repo.settings().leadWeeks || 2;
  const accounts = repo.accounts();
  const log = repo.applyLog();
  const next = syncPairs(items, {
    newId,
    weekOf: (d) => applyWeekOf(d, today, weekday, lead),
    applied: (i) => !!i.done || (isSecondCopy(i) && secondCopyInfo(i, accounts, log, today).done),
  });
  if (!next) return false;
  repo.saveReadingList(next);
  return true;
}
