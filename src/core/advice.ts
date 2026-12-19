import { LIBRARIES, isTemporarilyClosed, libraryById, toIsoDate } from './libraries.ts';
import type { Advice, Library, LibraryHolding } from './types.ts';

/**
 * 도서관별 상태표 + 수령처 → 다음 행동 안내 (기획서 '예외 처리와 리스크' 규정 + 가족 요청).
 *
 * 1. 수령처에 대출가능 → 직접 가서 빌리기 (상호대차 불가)
 * 2. 수령처에 소장 + 대출중 → 상호대차 불가, 수령처에서 예약 (반납예정일 안내)
 * 3. 다른 안양 도서관에 대출가능 → 상호대차 신청
 * 4. 안양엔 대출가능 없음, 의왕에 대출가능 → 안양 반납예정일 + 의왕(책바다·직접 방문) 안내
 * 5. 소장은 있는데 모두 대출중 → 예약(안양), "언제쯤 가능" 안내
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
  const open = (h: LibraryHolding) => {
    const l = lib(h.libraryId);
    return !!l && !isTemporarilyClosed(l, today);
  };
  const city = (h: LibraryHolding) => lib(h.libraryId)?.city;

  const pickupHolding = holdings.find((h) => h.libraryId === pickupId);
  const availableOpen = holdings.filter((h) => h.state === 'available' && open(h));
  const anyangAvailable = availableOpen.filter((h) => city(h) === 'anyang');
  const uiwangAvailable = availableOpen.filter((h) => city(h) === 'uiwang');
  const anyangOnLoan = holdings.filter((h) => h.state === 'onLoan' && open(h) && city(h) === 'anyang');
  const todayIso = toIsoDate(today);
  const due = earliestDue(anyangOnLoan, todayIso);
  const dueText = due ? ` 가장 빠른 반납예정일은 ${md(due.date)}${due.date < todayIso ? '(연체 중)' : ''} (${name(due.libraryId)})이에요.` : '';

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
    const pickupDue = pickupHolding.earliestDue ?? null;
    return {
      kind: 'reserveAtPickup',
      pickupId,
      walkInAlternatives: alternatives,
      expectedDate: pickupDue,
      message: `${name(pickupId)}에 같은 책이 있지만 대출중이라 상호대차가 안 돼요. ${name(pickupId)}에서 예약하세요(1인 2권).${pickupDue ? ` 반납예정일 ${md(pickupDue)}.` : ''}${alt}`,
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
    const anyangPart = anyangOnLoan.length ? `안양은 모두 대출중이에요.${dueText}` : '안양 도서관엔 대출가능한 책이 없어요.';
    return {
      kind: 'uiwangOnly',
      libraryIds: ids,
      expectedDate: due?.date ?? null,
      message: `${anyangPart} 의왕 ${ids.map(name).join(', ')}에는 지금 대출가능해요 (직접 방문 또는 책바다).`,
    };
  }

  const owned = holdings.filter((h) => h.state === 'onLoan' && open(h));
  if (owned.length) {
    const reservable = anyangOnLoan.map((h) => h.libraryId);
    const anyDue = due ?? earliestDue(owned, todayIso);
    return {
      kind: 'reserveOrWatch',
      reservableLibraryIds: reservable,
      watchOnly: reservable.length === 0,
      expectedDate: anyDue?.date ?? null,
      message: reservable.length
        ? `모두 대출중이에요.${dueText} 예약하면 반납 후 받을 수 있어요 (1인 2권).`
        : `안양엔 없고 의왕에서도 모두 대출중이에요.${anyDue ? ` 가장 빠른 반납예정일 ${md(anyDue.date)}.` : ''}`,
    };
  }

  const unknown = holdings.some((h) => h.state === 'unknown');
  const readOnly = holdings.some((h) => h.state === 'unavailable');
  return {
    kind: 'wishBook',
    message: unknown
      ? '확인된 소장 도서관이 없어요 (일부 조회 실패). 홈페이지에서 한 번 더 확인하고, 없으면 희망도서를 신청하세요.'
      : readOnly
        ? '빌릴 수 있는 책이 없어요 (열람 전용 등 대출불가만 있음). 희망도서 신청을 해 보세요.'
        : '안양·의왕 어디에도 없어요. 희망도서(비치희망도서) 신청을 해 보세요.',
  };
}

/** 다가오는 가장 빠른 반납예정일 (오늘 이후 우선, 모두 지났으면 가장 이른 날 = 연체) */
export function earliestDue(holdings: LibraryHolding[], todayIso = '0000-00-00'): { date: string; libraryId: string } | null {
  const all = holdings.filter((h) => h.earliestDue).map((h) => ({ date: h.earliestDue!, libraryId: h.libraryId })).sort((a, b) => a.date.localeCompare(b.date));
  return all.find((d) => d.date >= todayIso) ?? all[0] ?? null;
}

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
