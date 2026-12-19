import { LIBRARIES, libraryBySiteName, toIsoDate } from './libraries.ts';
import type { City, CopyRef, Library, LibraryHolding } from './types.ts';
import type { UwRef } from '../sources/uiwang-loan.ts';

export interface Copy {
  library: string;
  state: 'available' | 'onLoan' | 'unavailable';
  dueDate: string | null;
  /** 그 권의 예약 대기 인원 (홈페이지에 "예약:N명"이 있을 때만) */
  reservations?: number | null;
  /** 안양: 권 식별자·버튼 (앱 안 신청에 씀) */
  bookKey?: string | null;
  regNo?: string | null;
  callNo?: string | null;
  interloanButton?: boolean;
  reserveButton?: boolean;
  /** 의왕: 권별 표를 받을 값 (무인예약·예약) */
  ref?: UwRef | null;
}

/** 설정에 없는 도서관 이름이 나오면 이 접두어로 id 를 만든다 (화면엔 이름만) */
export const UNLISTED = 'unlisted:';

/**
 * 홈페이지의 권별 상태 → 도서관별 상태.
 * 한 권이라도 대출가능 → available, 아니면 대출중 권이 있으면 onLoan(다가오는 가장 빠른 반납예정일), 나머지는 unavailable.
 * 그 도시의 소장 검색 대상 도서관 중 한 권도 없으면 notOwned.
 */
export function aggregateCopies(copies: Copy[], city: City, libs: Library[] = LIBRARIES, todayIso: string = toIsoDate(new Date())): LibraryHolding[] {
  const byId = new Map<string, Copy[]>();
  for (const c of copies) {
    const id = libraryBySiteName(c.library, city, libs)?.id ?? `${UNLISTED}${c.library}`;
    byId.set(id, [...(byId.get(id) ?? []), c]);
  }
  const searchable = libs.filter((l) => l.city === city && (l.city === 'uiwang' || l.kind !== 'small'));
  const out: LibraryHolding[] = searchable.map((l) => holdingFor(l.id, byId.get(l.id) ?? [], todayIso));
  for (const [id, cs] of byId) if (id.startsWith(UNLISTED)) out.push(holdingFor(id, cs, todayIso));
  return out;
}

function holdingFor(libraryId: string, cs: Copy[], todayIso: string): LibraryHolding {
  if (!cs.length) return { libraryId, state: 'notOwned', copies: 0, availableCopies: 0 };
  const available = cs.filter((c) => c.state === 'available').length;
  const dues = cs.filter((c) => c.state === 'onLoan' && c.dueDate).map((c) => c.dueDate!).sort();
  const state = available ? 'available' : cs.some((c) => c.state === 'onLoan') ? 'onLoan' : 'unavailable';
  // 이미 지난(연체) 반납예정일보다 앞으로 올 날짜를 먼저 보여준다. 모두 지났으면 가장 이른 날짜(연체)
  const upcoming = dues.find((d) => d >= todayIso);
  const earliestDue = upcoming ?? dues[0] ?? null;
  // 그 반납예정일 권의 예약 대기 인원 (사이트에 없으면 null)
  const dueCopy = earliestDue ? cs.find((c) => c.state === 'onLoan' && c.dueDate === earliestDue) : undefined;
  const waiting = typeof dueCopy?.reservations === 'number' ? dueCopy.reservations : null;
  // 의왕: 대출가능 권(무인예약) 또는 대출중 권(예약)의 권별 표 값
  const uw = (cs.find((c) => c.ref && c.state === state) ?? cs.find((c) => c.ref))?.ref ?? null;
  const items: CopyRef[] = cs
    .filter((c) => c.bookKey && c.regNo)
    .map((c) => ({
      bookKey: c.bookKey!,
      regNo: c.regNo!,
      state: c.state,
      dueDate: c.dueDate,
      reservations: typeof c.reservations === 'number' ? c.reservations : null,
      callNo: c.callNo ?? null,
      interloan: !!c.interloanButton,
      reserve: !!c.reserveButton,
    }));
  // 청구기호: 대출가능 권 먼저, 같은 번호는 한 번
  const callNos = [...new Set([...cs].sort((x, y) => Number(y.state === 'available') - Number(x.state === 'available')).map((c) => c.callNo?.trim()).filter((x): x is string => !!x))];
  return {
    libraryId,
    state,
    copies: cs.length,
    availableCopies: available,
    earliestDue,
    ...(state === 'onLoan' && waiting !== null ? { waiting } : {}),
    ...(items.length ? { items } : {}),
    ...(uw ? { uw } : {}),
    ...(callNos.length ? { callNos } : {}),
  };
}
