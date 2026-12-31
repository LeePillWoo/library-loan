// 자동 신청이 안 된 책: 직접 가서 빌릴 곳 안내 (순수 함수)
// 1) 안양에 대출가능한 도서관(내 도서관 순서대로) → 오늘 여는지·운영시간·청구기호
// 2) 없으면 의왕 대출가능 도서관 (안양 회원증으로는 책이음 회원 등록·반입 필요)
// 3) 그것도 없으면 가장 빠른 반납예정일
import { PAUSED, isSiteError } from './run-notice.ts';
import { closureOn, dayLabel, hhmm, parseHours, todayStatus, type LibInfo, type LibInfoDoc, type TodayStatus } from './libinfo.ts';
import { isRegularClosedDay, isTemporarilyClosed, libraryById, toIsoDate } from './libraries.ts';
import type { Library, LibraryHolding } from './types.ts';

export interface WalkInGuide {
  kind: 'anyang' | 'uiwang' | 'due' | 'none';
  libraryId: string | null;
  /** 한 줄 안내 */
  text: string;
  /** 도서관 이름·운영시간·청구기호 등 */
  detail: string | null;
}

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

function openText(id: string, today: Date): string {
  const lib = libraryById(id);
  if (!lib) return '';
  if (isTemporarilyClosed(lib, today)) return '임시 휴관 중';
  if (closureOn(lib, undefined, toIsoDate(today))) return '오늘 휴관';
  return lib.hours ? `오늘 열어요 · ${lib.hours}` : '오늘 열어요';
}

export function walkInGuide(holdings: LibraryHolding[], myLibraryIds: string[], today: Date = new Date()): WalkInGuide {
  const rank = (id: string) => {
    const i = myLibraryIds.indexOf(id);
    return i < 0 ? 999 : i;
  };
  const avail = holdings.filter((h) => h.state === 'available');
  const city = (h: LibraryHolding) => libraryById(h.libraryId)?.city;
  const anyang = avail
    .filter((h) => city(h) === 'anyang')
    .filter((h) => {
      const lib = libraryById(h.libraryId);
      return !lib || !isTemporarilyClosed(lib, today);
    })
    .sort((a, b) => {
      // 오늘 여는 곳 먼저, 그다음 내 도서관 순서
      const ca = libraryById(a.libraryId) && isRegularClosedDay(libraryById(a.libraryId)!, today) ? 1 : 0;
      const cb = libraryById(b.libraryId) && isRegularClosedDay(libraryById(b.libraryId)!, today) ? 1 : 0;
      return ca - cb || rank(a.libraryId) - rank(b.libraryId);
    });
  const callNo = (h: LibraryHolding) => h.items?.find((c) => c.state === 'available' && c.callNo)?.callNo ?? null;
  const name = (id: string) => libraryById(id)?.name ?? id;
  if (anyang[0]) {
    const h = anyang[0];
    const c = callNo(h);
    return {
      kind: 'anyang',
      libraryId: h.libraryId,
      text: `${name(h.libraryId)}에 대출가능 · 직접 가서 빌려요`,
      detail: [openText(h.libraryId, today), c ? `청구기호 ${c}` : '', anyang.length > 1 ? `다른 곳: ${anyang.slice(1, 3).map((x) => name(x.libraryId)).join(', ')}` : ''].filter(Boolean).join(' · ') || null,
    };
  }
  const uiwang = avail.filter((h) => city(h) === 'uiwang').sort((a, b) => rank(a.libraryId) - rank(b.libraryId));
  if (uiwang[0]) {
    const h = uiwang[0];
    const c = callNo(h);
    return {
      kind: 'uiwang',
      libraryId: h.libraryId,
      text: `안양엔 없고 의왕 ${name(h.libraryId)}에 대출가능`,
      detail: [openText(h.libraryId, today), c ? `청구기호 ${c}` : '', '안양 회원증으로 빌리려면 책이음 회원이어야 해요(의왕 도서관에서 반입 등록)'].filter(Boolean).join(' · '),
    };
  }
  const dues = holdings.filter((h) => h.earliestDue).sort((a, b) => a.earliestDue!.localeCompare(b.earliestDue!));
  if (dues[0]) {
    const h = dues[0];
    return { kind: 'due', libraryId: h.libraryId, text: `모두 대출중 · ${md(h.earliestDue!)}쯤 ${name(h.libraryId)}에 반납 예정`, detail: h.waiting ? `먼저 예약한 사람 ${h.waiting}명` : null };
  }
  return { kind: 'none', libraryId: null, text: holdings.length ? '지금 빌릴 수 있는 곳이 없어요' : '안양·의왕에 없어요 · 희망도서 신청을 해 보세요', detail: null };
}

/** 실패 이유를 사람 말로 */
export function failReason(note: string): string {
  if (/로그인/.test(note)) return '로그인이 풀려서 못 했어요';
  if (PAUSED.test(note)) return '도서관이 지금은 신청을 받지 않아요';
  if (/한도|권수|초과/.test(note)) return '신청 가능한 권수를 넘었어요';
  if (/중복|이미/.test(note)) return '이미 신청했거나 빌린 책이에요';
  if (/앱에서 마무리/.test(note)) return '받을 도서관을 앱이 못 골랐어요. 앱에서 마무리해 주세요';
  if (isSiteError(note)) return '도서관 사이트 연결이 안 됐어요';
  return note || '신청이 안 됐어요';
}

// ---------- 직접 빌리러 가기 (책 정보·찾기 결과에서) ----------
// 대출가능한 도서관을 '지금 열린 곳 → 오늘 늦게 여는 곳 → 오늘은 닫은 곳' 순으로, 같은 순위면 내 도서관 순서(= 가까운 곳으로 고른 순서),
// 그다음 안양 먼저(의왕은 책이음 회원이어야 함). 운영 시간·휴관은 도서관 정보 자동 갱신 값(src/core/libinfo.ts)으로 본다.

export interface WalkInOption {
  libraryId: string;
  name: string;
  city: 'anyang' | 'uiwang';
  status: TodayStatus | null;
  /** "지금 열려 있어요 · 21:00까지", "오늘 13:00에 열어요", "오늘 휴관 · 12/22(화) 09:00에 열어요" */
  when: string;
  /** 대출가능한 권의 청구기호 (중복 없이) */
  callNos: string[];
  availableCopies: number | null;
  /** 의왕: 책이음 안내 */
  note: string | null;
}

/** 지금 열림(곧 닫음 포함) → 오늘 늦게 엶 → 오늘은 닫음 */
const OPEN_RANK: Record<string, number> = { open: 0, closing: 0, before: 1, after: 2, closed: 2 };

/** 오늘이 아니면 다음에 여는 날 (2주 안) */
export function nextOpenDay(lib: Library, info: LibInfo | undefined, now: Date): { date: string; at: string | null } | null {
  const hours = parseHours(lib.hours);
  for (let i = 1; i <= 14; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 12);
    const iso = toIsoDate(d);
    if (closureOn(lib, info, iso)) continue;
    const span = hours ? (d.getDay() === 0 || d.getDay() === 6 ? hours.we : hours.wd) : null;
    return { date: iso, at: span ? hhmm(span[0]) : null };
  }
  return null;
}

export function walkInOptions(holdings: LibraryHolding[], libs: Library[], doc: LibInfoDoc | null | undefined, myLibraryIds: string[], now: Date = new Date()): WalkInOption[] {
  const rank = (id: string) => {
    const i = myLibraryIds.indexOf(id);
    return i < 0 ? 999 : i;
  };
  const out: Array<WalkInOption & { r: number[] }> = [];
  for (const h of holdings) {
    if (h.state !== 'available') continue;
    const lib = libs.find((l) => l.id === h.libraryId);
    if (!lib || lib.kind === 'smart') continue;
    const info = doc?.libs[lib.id];
    if (isTemporarilyClosed(lib, now)) continue;
    const st = todayStatus(lib, info, now);
    let when: string;
    if (!st) when = '운영 시간은 도서관 정보에서 확인해 주세요';
    else if (st.state === 'open' || st.state === 'closing') when = `지금 열려 있어요 · ${st.detail}`;
    else if (st.state === 'before') when = `오늘 ${st.label}`;
    else {
      const next = nextOpenDay(lib, info, now);
      const head = st.state === 'closed' ? `오늘 ${st.label}` : '오늘은 문 닫았어요';
      when = next ? `${head} · ${dayLabel(next.date)}${next.at ? ` ${next.at}에` : ''} 열어요` : head;
    }
    const callNos = [...new Set((h.items ?? []).filter((c) => c.state === 'available' && c.callNo).map((c) => c.callNo!))];
    out.push({
      libraryId: lib.id,
      name: lib.name,
      city: lib.city,
      status: st,
      when,
      callNos,
      availableCopies: h.availableCopies ?? null,
      note: lib.city === 'uiwang' ? '책이음 회원증 필요' : null,
      r: [st ? OPEN_RANK[st.state]! : 1, rank(lib.id), lib.city === 'anyang' ? 0 : 1],
    });
  }
  out.sort((a, b) => a.r[0]! - b.r[0]! || a.r[1]! - b.r[1]! || a.r[2]! - b.r[2]! || a.name.localeCompare(b.name, 'ko'));
  return out.map(({ r: _r, ...o }) => o);
}
