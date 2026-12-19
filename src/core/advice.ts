import { LIBRARIES, isTemporarilyClosed, libraryById } from './libraries.ts';
import type { Advice, Library, LibraryHolding } from './types.ts';

/**
 * 도서관별 상태표 + 수령처 → 다음 행동 안내 (기획서 '예외 처리와 리스크' 규정).
 *
 * 1. 수령처에 대출가능 → 직접 가서 빌리기 (상호대차 불가)
 * 2. 수령처에 소장 + 대출중 → 상호대차 불가, 수령처에서 예약 (다른 안양 도서관에 있으면 직접 방문 대안)
 * 3. 다른 안양 도서관에 대출가능 → 상호대차 신청
 * 4. 의왕에만 대출가능 → 책바다(유료) 또는 직접 방문
 * 5. 소장은 있는데 모두 대출중 → 예약(안양) 또는 감시 목록(2차)
 * 6. 어디에도 없음 → 희망도서 신청 안내
 */
export function decideAdvice(
  holdings: LibraryHolding[],
  pickupId: string,
  libs: Library[] = LIBRARIES,
  today: Date = new Date(),
): Advice {
  const lib = (id: string) => libraryById(id, libs);
  const name = (id: string) => lib(id)?.name ?? id;
  const usable = (h: LibraryHolding) => {
    const l = lib(h.libraryId);
    return !!l && !isTemporarilyClosed(l, today);
  };

  const pickupHolding = holdings.find((h) => h.libraryId === pickupId);
  const availableOpen = holdings.filter((h) => h.state === 'available' && usable(h));
  const anyangAvailable = availableOpen.filter((h) => lib(h.libraryId)?.city === 'anyang');
  const uiwangAvailable = availableOpen.filter((h) => lib(h.libraryId)?.city === 'uiwang');

  if (pickupHolding?.state === 'available') {
    return {
      kind: 'walkIn',
      libraryId: pickupId,
      message: `${name(pickupId)}에 대출가능한 책이 있어요. 상호대차 없이 직접 가서 빌리면 돼요.`,
    };
  }

  if (pickupHolding?.state === 'onLoan') {
    const alternatives = anyangAvailable.map((h) => h.libraryId);
    const alt = alternatives.length ? ` 지금 ${alternatives.map(name).join(', ')}에서는 바로 빌릴 수 있어요.` : '';
    return {
      kind: 'reserveAtPickup',
      pickupId,
      walkInAlternatives: alternatives,
      message: `${name(pickupId)}에 같은 책이 있지만 대출중이라 상호대차가 안 돼요. ${name(pickupId)}에서 예약하세요(1인 2권).${alt}`,
    };
  }

  if (anyangAvailable.length) {
    const sources = anyangAvailable.map((h) => h.libraryId);
    return {
      kind: 'interloan',
      sourceLibraryIds: sources,
      pickupId,
      message: `${sources.map(name).join(', ')}에 대출가능. ${name(pickupId)}(으)로 상호대차 신청할 수 있어요 (보통 3~5일).`,
    };
  }

  if (uiwangAvailable.length) {
    const ids = uiwangAvailable.map((h) => h.libraryId);
    return {
      kind: 'uiwangOnly',
      libraryIds: ids,
      message: `의왕(${ids.map(name).join(', ')})에만 대출가능. 안양 상호대차는 안 되니 책바다(택배비 유료, 약 1주) 또는 직접 방문 중 고르세요.`,
    };
  }

  const owned = holdings.filter((h) => h.state === 'onLoan' && usable(h));
  if (owned.length) {
    const reservable = owned.filter((h) => lib(h.libraryId)?.city === 'anyang').map((h) => h.libraryId);
    return {
      kind: 'reserveOrWatch',
      reservableLibraryIds: reservable,
      watchOnly: reservable.length === 0,
      message: reservable.length
        ? `모두 대출중이에요. ${reservable.map(name).join(', ')}에서 예약할 수 있어요 (1인 2권). 감시 목록은 다음 버전에서 지원해요.`
        : '의왕에만 있고 모두 대출중이에요. 나중에 다시 확인하세요 (감시 목록은 다음 버전).',
    };
  }

  const unknown = holdings.some((h) => h.state === 'unknown');
  return {
    kind: 'wishBook',
    message: unknown
      ? '확인된 소장 도서관이 없어요 (일부 도서관은 조회 불가). 홈페이지에서 한 번 더 확인하고, 없으면 희망도서를 신청하세요.'
      : '안양·의왕 어디에도 없어요. 희망도서(비치희망도서) 신청을 해 보세요.',
  };
}
