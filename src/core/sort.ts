import type { Library } from './types.ts';

/**
 * 사용자가 고른 "내 도서관" 순서대로 정렬. myIds 가 비어 있으면 전체를 설정 파일 순서로.
 * onlyMine=true 면 내 도서관만 남긴다.
 */
export function sortByMyLibraries<T extends { libraryId: string }>(rows: T[], myIds: string[], onlyMine: boolean): T[] {
  if (!myIds.length) return rows;
  const rank = new Map(myIds.map((id, i) => [id, i]));
  const filtered = onlyMine ? rows.filter((r) => rank.has(r.libraryId)) : rows;
  return [...filtered].sort((a, b) => (rank.get(a.libraryId) ?? 1e6) - (rank.get(b.libraryId) ?? 1e6));
}

export function sortLibraries(libs: Library[], myIds: string[]): Library[] {
  const rows = libs.map((l) => ({ libraryId: l.id, lib: l }));
  return sortByMyLibraries(rows, myIds, false).map((r) => r.lib);
}
