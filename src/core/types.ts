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
  /** 정보나루 도서관 코드. null 이면 아직 libSrch 로 못 채움 → 상태 'unknown' */
  libCode: string | null;
  /** 안양시 도서관 홈페이지 소장정보 표의 도서관 이름 */
  anyangSiteName: string | null;
  address: string | null;
  tel: string | null;
  hours: string | null;
  /** 정기 휴관 요일 등 (예: ["월"], ["금"]) */
  closedDays: string[] | null;
  temporaryClosure: TemporaryClosure | null;
  /** 정보나루 libSrch 의 휴관일 안내 원문 (예: "매주 월요일, 법정공휴일") */
  closedText?: string | null;
  /** false 면 수령처로 못 씀 (스마트도서관 등). 기본 true */
  pickup?: boolean;
}

export interface BookCandidate {
  title: string;
  authors: string[];
  publisher: string | null;
  isbn13: string | null;
  isbn10: string | null;
  thumbnail: string | null;
  year: string | null;
}

/** 도서관 한 곳의 소장 상태 */
export type HoldingState =
  | 'available' // 소장 + 대출가능
  | 'onLoan' // 소장 + 대출중 (안양은 예약가능)
  | 'notOwned' // 미소장
  | 'unknown'; // 조회 못 함 (코드 없음, API 오류)

export interface LibraryHolding {
  libraryId: string;
  state: HoldingState;
  note?: string;
}

export type Advice =
  | { kind: 'walkIn'; libraryId: string; message: string }
  | { kind: 'interloan'; sourceLibraryIds: string[]; pickupId: string; message: string }
  | { kind: 'reserveAtPickup'; pickupId: string; walkInAlternatives: string[]; message: string }
  | { kind: 'uiwangOnly'; libraryIds: string[]; message: string }
  | { kind: 'reserveOrWatch'; reservableLibraryIds: string[]; watchOnly: boolean; message: string }
  | { kind: 'wishBook'; message: string };

export interface AvailabilityResult {
  isbn13: string;
  holdings: LibraryHolding[];
  advice: Advice;
  pickupId: string;
  links: { anyangSearch: string; wishBook: string; chaekbada: string };
  source: 'data4library' | 'mock';
  /** 정보나루는 보통 전날 기준 → 신청 직전 홈페이지에서 재확인 */
  caveats: string[];
}
