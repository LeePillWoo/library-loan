// 저장된 책 연결(ISBN) 다시 보기. 옛 규칙으로 다른 책이 붙은 것을 새 규칙(src/core/same-book.ts)으로 찾아 '확인 필요'로 바꾼다.
// - 퍼플: 업데이트 뒤 한 번, 이번 주 책만 다시 찾는다 (purple-sync.ts repairPurple)
// - 읽을 목록: 하루에 많아야 8권, ISBN 으로 도서관 책을 읽어 제목·저자를 견준다. 맞으면 confirmedIsbn 을 적어 다시 묻지 않는다
// 책·주차·읽음·기록은 지우지 않는다. 잘못 붙은 ISBN 도 그대로 두고 표시만 한다(사람이 고르면 바뀜).
import { isPurpleItem } from '../../src/core/purple.ts';
import type { ReadingItem } from '../../src/core/schedule.ts';
import { applyIssue, isSameBook } from '../../src/core/same-book.ts';
import type { Api } from './api.ts';
import { repairPurple } from './purple-sync.ts';
import type { Repo } from './storage.ts';

const PER_DAY = 8;
const needsCheck = (i: ReadingItem) => !i.done && !!i.isbn13 && !i.needsChoice && i.confirmedIsbn !== i.isbn13 && !isPurpleItem(i);

export async function repairLinks(repo: Repo, api: Api, o: { day: string; pickup: string; onUpdate: () => void }): Promise<void> {
  if (!repo.matchRulesDone()) {
    repo.markMatchRulesDone();
    await repairPurple(repo, api, o);
  }
  const seen = repo.dayCache<string[]>('link-check', o.day) ?? [];
  for (const item of repo.readingList().filter((i) => needsCheck(i) && !seen.includes(i.id)).slice(0, PER_DAY - seen.length)) {
    const isbn = item.isbn13!;
    // 못 물어봤으면(인터넷 등) 오늘 확인한 것으로 치지 않고 그만둔다
    const got = (await api.search(isbn)).candidates.find((c) => c.isbn13 === isbn);
    seen.push(item.id);
    repo.setDayCache('link-check', o.day, seen);
    if (!got) continue; // 안양에 없는 책: 신청할 때 다시 본다
    const same = isSameBook({ title: item.title, authors: item.authors }, got);
    // 물어보는 사이 목록이 바뀌었을 수 있으니 지금 목록의 그 항목만 고친다
    repo.saveReadingList(repo.readingList().map((i) => (i.id === item.id && i.isbn13 === isbn && i.title === item.title ? { ...i, ...(same ? { confirmedIsbn: isbn } : { needsChoice: applyIssue(item, got) }) } : i)));
    if (!same) o.onUpdate();
  }
}
