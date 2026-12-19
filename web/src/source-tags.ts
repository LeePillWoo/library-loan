// 출처 태그 (직접 빌림·MSC·퍼플·붙여넣기·사진, 여러 개 가능): 내 서재·대출 이력·스케줄에 붙인다.
// 판단은 src/core/purple.ts sourceTags (읽을 목록의 학원 커리큘럼 책, 퍼플 추천 주들의 책과 제목·ISBN 비교)
import { sourceIndex, sourceTags, type SourceTag } from '../../src/core/purple.ts';
import type { Repo } from './storage.ts';

const CLS: Record<SourceTag, string> = { '직접 빌림': 'src-self', MSC: 'src-msc', 퍼플: 'src-purple', 붙여넣기: 'src-paste', 사진: 'src-photo' };

/** 한 화면 그릴 때 한 번 만들어 책마다 부른다 */
export function sourceTagger(repo: Repo): (book: { title: string; isbn13?: string | null }) => string {
  const idx = sourceIndex(repo.readingList(), repo.purpleWeeks());
  return (book) => `<span class="src-tags">${sourceTags(idx, book).map((t) => `<span class="tag ${CLS[t]}">${t}</span>`).join('')}</span>`;
}
