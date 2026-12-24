// 서버·웹앱이 함께 쓰는 타입. 런타임 의존성 없음 (Workers / Node / 브라우저 공용).

export type City = 'anyang' | 'uiwang';
export type LibraryKind = 'public' | 'small' | 'smart';

export interface TemporaryClosure {
  from: string | null;
  until: string | null;
  note: string;
}

export interface Library {
  id: string;
  name: string;
  city: City;
  kind: LibraryKind;
  /** 도서관 홈페이지 소장정보에 찍히는 이름 (holdings 를 도서관에 연결할 때 씀) */
  siteName?: string | null;
  aliases?: string[];
  /** 정보나루 도서관 코드 (키가 있을 때만 쓰는 선택 소스) */
  libCode?: string | null;
  address: string | null;
  tel: string | null;
  hours: string | null;
  /** 정기 휴관 요일 (예: ["월"], ["금"]) */
  closedDays: string[] | null;
  /** 휴관 안내 원문 (예: "매주 월요일, 법정공휴일") */
  closedText?: string | null;
  temporaryClosure: TemporaryClosure | null;
  /** false 면 안양 상호대차 수령처로 못 씀 (스마트도서관, 의왕 등). 기본 true */
  pickup?: boolean;
  /** 정보 출처 URL */
  sources?: string[];
}

export interface BookCandidate {
  title: string;
  authors: string[];
  publisher: string | null;
  isbn13: string | null;
  isbn10: string | null;
  thumbnail: string | null;
  year: string | null;
  /** 책 소개 (카카오 검색일 때만, 앞부분만 옴) */
  description?: string | null;
}

/** 안양 도서관의 한 권 (앱 안 상호대차·예약 신청에 쓰는 식별자) */
export interface CopyRef {
  bookKey: string;
  regNo: string;
  state: 'available' | 'onLoan' | 'unavailable';
  dueDate: string | null;
  /** 예약 대기 인원 (모르면 null) */
  reservations?: number | null;
  callNo: string | null;
  /** 홈페이지에 상호대차 / 예약 버튼이 있었는지 */
  interloan: boolean;
  reserve: boolean;
}

/** 도서관 한 곳의 소장 상태 */
export type HoldingState =
  | 'available' // 대출가능한 권이 있음
  | 'onLoan' // 소장했지만 모두 대출중(상호대차중 포함) → 안양은 예약 가능
  | 'unavailable' // 소장했지만 대출불가(열람 전용 등)
  | 'notOwned' // 미소장
  | 'unknown'; // 조회 못 함

export interface LibraryHolding {
  libraryId: string;
  state: HoldingState;
  /** 소장 권수 / 대출가능 권수 */
  copies?: number;
  availableCopies?: number;
  /** 대출중인 권 중 가장 빠른 반납예정일 (YYYY-MM-DD) */
  earliestDue?: string | null;
  /** 그 반납예정일 권에 먼저 예약한 사람 수 (홈페이지에 있을 때만) */
  waiting?: number;
  note?: string;
  /** 안양: 권별 식별자 */
  items?: CopyRef[];
  /** 청구기호(서가 위치 번호). 대출가능 권 먼저, 같은 번호는 한 번 */
  callNos?: string[];
  /** 의왕: 권별 표(무인예약·예약 버튼)를 받을 값 (fnCollectionBookList 인자) */
  uw?: { bookKey: string; recKey: string; publishFormCode: string; libCode: string; isbn: string; setYn: string };
}

export type Advice =
  | { kind: 'walkIn'; libraryId: string; message: string }
  | { kind: 'interloan'; sourceLibraryIds: string[]; pickupId: string; message: string }
  | { kind: 'reserveAtPickup'; pickupId: string; walkInAlternatives: string[]; expectedDate: string | null; message: string }
  | { kind: 'uiwangOnly'; libraryIds: string[]; expectedDate: string | null; message: string }
  | { kind: 'reserveOrWatch'; reservableLibraryIds: string[]; watchOnly: boolean; expectedDate: string | null; message: string }
  | { kind: 'wishBook'; message: string };

export type SourceName = 'site' | 'data4library' | 'mock';

export interface AvailabilityResult {
  isbn13: string;
  title: string | null;
  /** 아래 소장이 실제로 어느 책의 것인지 (도서관 목록의 제목·저자·ISBN·표지). 못 찾았으면 null */
  book?: BookCandidate | null;
  holdings: LibraryHolding[];
  /** 의왕 도서관을 조회했는지 (안양에 대출가능이 없거나 사용자가 의왕을 고른 경우에만 조회) */
  uiwangChecked: boolean;
  advice: Advice;
  pickupId: string;
  links: { anyangSearch: string; uiwangSearch: string | null; wishBook: string; chaekbada: string };
  source: SourceName;
  checkedAt: string;
  caveats: string[];
}
