// '비슷한 책 찾기' 후보 카드에 쓸 값 (순수 함수). 화면은 web/src/purple-similar.ts.
// 후보마다: 제목(권호 따로)·저자·출판사·발행년도·시리즈, 소장 칩.
import { purpleBadge, type PurpleHolding, type PurpleSuggestion } from './purple.ts';

/** 저자 칸 다듬기: 'by Nancy Krulik;, illustrated by John & Wendy' → 'Nancy Krulik' */
export function shortAuthor(a: string | null | undefined): string | null {
  if (!a) return null;
  const first = a.split(/;|,\s*(?:illustrated|pictures|ill\.|그림|옮김)|\s+illustrated\b/i)[0]!;
  return first.replace(/^\s*(?:by|written by|story by|created by)\s+/i, '').replace(/\s*(지음|저|글)\s*$/, '').replace(/[\s,]+$/, '').trim() || null;
}

/** 제목을 시리즈·권호·책 제목으로 나눈다: 'Katie Kazoo, switcheroo. 17, Write on!' → { series: 'Katie Kazoo, switcheroo', vol: '17', title: 'Write on!' } */
export function splitSeries(title: string): { series: string | null; vol: string | null; title: string } {
  const t = title.replace(/\s+([.,:;!?])/g, '$1').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s{2,}/g, ' ').trim();
  const m = t.match(/^(.+?)[.\s#]\s*(\d{1,3})\s*[,:]\s*(.+)$/);
  if (m) return { series: m[1]!.replace(/[.\s]+$/, ''), vol: String(Number(m[2])), title: m[3]! };
  const end = t.match(/^(.+?)[.,\s]+(\d{1,3})$/);
  if (end) return { series: null, vol: String(Number(end[2])), title: end[1]! };
  return { series: null, vol: null, title: t };
}

/** 카드 한 장 값 */
export function similarCard(s: PurpleSuggestion) {
  const sp = splitSeries(s.title);
  return {
    ...sp,
    author: shortAuthor(s.authors[0]),
    pubLine: [s.publisher, s.year].filter(Boolean).join(' · '),
  };
}

/** 소장 칩: 확인 전 / 확인 중 / 결과(퍼플 배지와 같은 말) */
export function similarChip(h: PurpleHolding[] | 'loading' | 'error' | undefined): { text: string; tone: 'ok' | 'wait' | 'none' } {
  if (h === undefined) return { text: '고르면 소장 확인', tone: 'none' };
  if (h === 'loading') return { text: '소장 확인 중', tone: 'wait' };
  if (h === 'error') return { text: '소장 확인 못 함', tone: 'none' };
  return purpleBadge({ status: 'found', holdings: h } as Parameters<typeof purpleBadge>[0]);
}
