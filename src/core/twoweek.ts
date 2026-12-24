// 같은 책을 2주 연속 읽는 학원 수업 (예: '(1/2)' '(2/2)', 같은 책이 이어지는 주). 순수 함수.
// 첫 주 분은 원래 항목 그대로, 둘째 주 분은 읽을 목록에 '둘째 주' 항목(pair.part 2)을 하나 더 두고
// 둘째 수업일 기준으로 따로 상호대차를 잡는다. 이때 첫 주 책을 보낸 도서관은 빼고 대출가능한 다른 안양 도서관에서.
// 다른 도서관에 없으면 '둘째 주는 첫 주 책을 이어 읽어요' + 반납기한이 둘째 수업보다 빠르면 경고.
// 중복 신청 방지: 같은 제목의 성공한 상호대차(이 폰 기록·내 서재)가 2건이면 둘째 주도 끝난 것으로 본다.
import { titleKey } from './account.ts';
import { libraryById, libraryBySiteName, LIBRARIES, localDay } from './libraries.ts';

export interface PairRef {
  part: 1 | 2;
  /** 짝 항목 id */
  otherId: string;
}

export const isSecondCopy = (i: { pair?: PairRef | null }) => i.pair?.part === 2;

const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
};
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

function sameTitle(a: string, b: string): boolean {
  const x = titleKey(a);
  const y = titleKey(b);
  return !!x && !!y && (x === y || (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x))));
}

// ---------- 읽을 목록: 둘째 주 항목 만들기·맞추기 ----------

export interface PairItem {
  id: string;
  title: string;
  order: number;
  isbn13?: string | null;
  needBy?: string | null;
  classDates?: string[];
  week?: string | null;
  done?: boolean;
  memo?: string | null;
  flag?: string | null;
  needsChoice?: string | null;
  anyEdition?: boolean;
  alternates?: string[];
  source?: { kind: string; studentId?: string } | null;
  pair?: PairRef | null;
}

export const SECOND_MEMO = '둘째 주 분 · 첫 주와 다른 도서관에서 따로 신청';
export const PAIR_GONE_FLAG = '커리큘럼에서 빠짐 (한 주만 읽어요)';

/**
 * 학원 책 중 수업일이 2번 이상인 책에 둘째 주 항목을 만들고, 이미 있으면 첫 주 항목을 따라 맞춘다.
 * - 사람이 둘째 주 항목을 지웠으면(첫 주 항목의 pair 는 남음) 다시 만들지 않는다
 * - 판(ISBN·판 고르기)은 첫 주를 따라간다. 수업일은 둘째 주가 아직 신청 전일 때만 바꾼다
 * - 첫 주 항목이 한 주로 줄면 둘째 주 항목은 지우지 않고 표시만
 * 바뀐 게 없으면 null.
 */
export function syncPairs<T extends PairItem>(
  items: T[],
  opt: { newId: () => string; weekOf: (classDate: string) => string; applied: (item: T) => boolean },
): T[] | null {
  let changed = false;
  const out = items.map((i) => ({ ...i }));
  const byId = new Map(out.map((i) => [i.id, i]));
  const added: T[] = [];
  for (const first of out) {
    if (first.source?.kind !== 'academy' || first.done || first.pair?.part === 2) continue;
    const dates = [...(first.classDates ?? [])].sort();
    const second = first.pair ? byId.get(first.pair.otherId) : undefined;
    if (first.pair && !second) continue; // 사람이 지움
    if (dates.length < 2) {
      if (second && !second.done && second.flag !== PAIR_GONE_FLAG && !opt.applied(second)) {
        second.flag = PAIR_GONE_FLAG;
        changed = true;
      }
      continue;
    }
    const cls = dates[1]!;
    if (!second) {
      const id = opt.newId();
      const copy = {
        ...first,
        id,
        order: first.order + 0.5,
        needBy: cls,
        classDates: [cls],
        week: opt.weekOf(cls),
        memo: SECOND_MEMO,
        flag: null,
        pair: { part: 2, otherId: first.id },
        recheck: null,
        via: null,
        viaAt: null,
      } as T;
      first.pair = { part: 1, otherId: id };
      added.push(copy);
      changed = true;
      continue;
    }
    // 판은 첫 주를 따라
    for (const k of ['title', 'isbn13', 'needsChoice', 'anyEdition', 'alternates'] as const) {
      if (JSON.stringify(second[k] ?? null) !== JSON.stringify(first[k] ?? null)) {
        (second as PairItem)[k] = first[k] as never;
        changed = true;
      }
    }
    if (second.needBy !== cls && !second.done && !opt.applied(second)) {
      second.needBy = cls;
      second.classDates = [cls];
      second.week = opt.weekOf(cls);
      if (second.flag === PAIR_GONE_FLAG) second.flag = null;
      changed = true;
    }
  }
  if (!changed) return null;
  const all = [...out, ...added].sort((a, b) => a.order - b.order);
  return all.map((i, n) => ({ ...i, order: n }));
}

// ---------- 신청: 둘째 주 분 ----------

export interface SecondCopyInput {
  /** 첫 주 책이 이미 신청·대출됨 */
  first: boolean;
  /** 둘째 주 분까지 이미 신청됨 (같은 책 성공 2건) */
  done: boolean;
  /** 첫 주 책을 보낸(빌린) 도서관 — 둘째 주는 여기서 빼고 고른다 */
  excludeLibraryIds: string[];
  /** 첫 주 책 반납기한 (빌리는 중일 때) */
  firstDue: string | null;
  /** 둘째 수업일 */
  classDate: string | null;
}

type AccountLike = {
  status?: {
    interloans: Array<{ title: string; active: boolean; from: string | null }>;
    loans: Array<{ title: string; library: string | null; dueDate: string | null }>;
  } | null;
};
type LogLike = { title: string; ok: boolean; test?: boolean; at: string; kind?: string; libraryName?: string | null };

const libId = (name: string | null | undefined): string | null => {
  if (!name) return null;
  return libraryBySiteName(name, 'anyang')?.id ?? LIBRARIES.find((l) => l.name === name)?.id ?? null;
};

/**
 * 둘째 주 항목을 신청할 때 볼 것. 최근 120일 안의 같은 제목 성공 상호대차 기록과 가족 내 서재(진행 중 상호대차·대출) 중 많은 쪽을 센다.
 */
export function secondCopyInfo(item: { title: string; needBy?: string | null }, accounts: AccountLike[], applyLog: LogLike[], today: string): SecondCopyInput {
  const since = addDays(today, -120);
  const same = (t: string) => sameTitle(t, item.title);
  const logs = applyLog.filter((e) => e.ok && !e.test && (e.kind ?? 'interloan') === 'interloan' && localDay(e.at) >= since && same(e.title));
  const active = accounts.flatMap((a) => a.status?.interloans.filter((i) => i.active && same(i.title)) ?? []);
  const loans = accounts.flatMap((a) => a.status?.loans.filter((l) => same(l.title)) ?? []);
  const count = Math.max(logs.length, active.length + loans.length);
  const ids = [...logs.map((l) => libId(l.libraryName)), ...active.map((i) => libId(i.from)), ...loans.map((l) => libId(l.library))].filter((x): x is string => !!x && libraryById(x)?.city === 'anyang');
  const firstDue = loans.map((l) => l.dueDate).filter((d): d is string => !!d).sort()[0] ?? null;
  return { first: count >= 1, done: count >= 2, excludeLibraryIds: [...new Set(ids)], firstDue, classDate: item.needBy ?? null };
}

/** 다른 도서관에 없을 때 안내 (반납기한이 둘째 수업보다 빠르면 경고) */
export function continueNote(info: Pick<SecondCopyInput, 'firstDue' | 'classDate'>): string {
  const base = '둘째 주는 첫 주 책을 이어 읽어요';
  if (!info.firstDue) return `${base} (반납기한을 확인해 주세요)`;
  if (info.classDate && info.firstDue < info.classDate)
    return `${base} · 반납기한 ${md(info.firstDue)}이 둘째 수업(${md(info.classDate)})보다 빨라요. 연장하거나 그 전에 다 읽어 주세요`;
  return `${base} (반납기한 ${md(info.firstDue)})`;
}
export const isContinueNote = (s: string | null | undefined) => !!s && s.startsWith('둘째 주는 첫 주 책을 이어 읽어요');

/** 다시 확인할 때 둘째 주 분은 첫 주 도서관을 빼고 본다 (그 도서관만 대출가능이면 '대출가능'이 아니다) */
export const withoutLibraries = <H extends { libraryId: string }>(holdings: H[], exclude: string[]) => holdings.filter((h) => !exclude.includes(h.libraryId));

/** 첫 주 책을 이어 읽기로 정해진 둘째 주 분 (다시 확인하지 않는다) */
export const secondCopySettled = (i: { pair?: PairRef | null; flag?: string | null }) => isSecondCopy(i) && isContinueNote(i.flag);
