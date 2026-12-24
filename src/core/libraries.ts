import librariesJson from '../../config/libraries.json' with { type: 'json' };
import smallJson from '../../config/anyang-small-libraries.json' with { type: 'json' };
import type { Library } from './types.ts';

interface SmallLibraryRow {
  idx: string;
  name: string;
  address: string | null;
  tel: string | null;
  operating: string | null;
  hours: string | null;
  interloan: boolean;
}

/** 안양 작은도서관 → Library. 소장 검색에는 안 나오고(공공→작은 방향만) 수령처로만 쓴다. */
export function smallToLibrary(s: SmallLibraryRow, source: string): Library {
  const closed = s.operating && s.operating !== '운영중';
  return {
    id: `anyang-small-${s.idx}`,
    name: s.name,
    city: 'anyang',
    kind: 'small',
    address: s.address ? `안양시 ${s.address}` : null,
    tel: s.tel,
    hours: s.hours,
    closedDays: null,
    closedText: null,
    temporaryClosure: closed ? { from: null, until: null, note: s.operating! } : null,
    pickup: s.interloan,
    sources: [`https://lib.anyang.go.kr/small/smallLibDetail.do?smallLibIdx=${s.idx}`, source],
  };
}

export const PUBLIC_LIBRARIES: Library[] = librariesJson.libraries as Library[];
export const SMALL_LIBRARIES: Library[] = (smallJson.libraries as SmallLibraryRow[]).map((s) => smallToLibrary(s, smallJson.source));
export const LIBRARIES: Library[] = [...PUBLIC_LIBRARIES, ...SMALL_LIBRARIES];

export function libraryById(id: string, libs: Library[] = LIBRARIES): Library | undefined {
  return libs.find((l) => l.id === id);
}

const squash = (s: string) => s.replace(/[\s()·]/g, '');

/** 홈페이지 소장정보에 찍힌 도서관 이름 → Library */
export function libraryBySiteName(name: string, city: Library['city'], libs: Library[] = LIBRARIES): Library | undefined {
  const n = squash(name);
  const pool = libs.filter((l) => l.city === city);
  return (
    pool.find((l) => [l.siteName, l.name, ...(l.aliases ?? [])].some((x) => x && squash(x) === n)) ??
    pool.find((l) => [l.siteName, ...(l.aliases ?? [])].some((x) => x && (n.includes(squash(x)) || squash(x).includes(n))))
  );
}

/** 임시휴관 중인지. until 이 연도("2027")나 날짜("2027-03-01")면 그 전까지 휴관으로 본다. */
export function isTemporarilyClosed(lib: Library, today: Date = new Date()): boolean {
  const c = lib.temporaryClosure;
  if (!c) return false;
  const day = toIsoDate(today);
  if (c.from && day < c.from) return false;
  if (!c.until) return true;
  const until = /^\d{4}$/.test(c.until) ? `${c.until}-01-01` : c.until;
  return day < until;
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
export const weekdayName = (n: number) => WEEKDAYS[((n % 7) + 7) % 7]!;

/** 해당 날짜가 정기 휴관일인지 ("월", "금" 같은 요일 표기만 해석) */
export function isRegularClosedDay(lib: Library, date: Date): boolean {
  if (!lib.closedDays) return false;
  return lib.closedDays.includes(WEEKDAYS[date.getDay()]!);
}

/** 수령처로 쓸 수 있는지: 안양시 소속, 수령 가능, 휴관 아님 */
export function pickupProblem(lib: Library, today: Date = new Date()): string | null {
  if (lib.city !== 'anyang') return '안양시 도서관만 상호대차 수령처가 될 수 있어요';
  if (lib.pickup === false) return '수령처로 쓸 수 없는 도서관이에요';
  if (isTemporarilyClosed(lib, today)) return `휴관 중이에요 (${lib.temporaryClosure?.note ?? ''})`;
  return null;
}

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 저장한 시각(ISO, UTC) → 폰 날짜. 앞 10글자를 자르면 한국 시간 오전 9시 전에는 하루 전이 된다. 날짜만 있으면 그대로 */
export function localDay(at: string): string {
  const d = new Date(at);
  return at.length <= 10 || Number.isNaN(d.getTime()) ? at.slice(0, 10) : toIsoDate(d);
}

/** 저장한 시각(ISO, UTC) → 폰 시각 'YYYY-MM-DD HH:MM:SS' (디버그 기록·문제 내용 글) */
export function localStamp(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  return `${toIsoDate(d)} ${[d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':')}`;
}
