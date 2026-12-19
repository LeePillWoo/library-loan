// 안드로이드 뒤로가기(폰 아래 버튼). 순수 판단만 여기, 실행은 main.ts.
// 1) 열린 게 있으면 가장 위 하나만 닫기 (바텀시트 → 펼친 상세)  2) 하위 화면이면 이전 화면으로
// 3) 첫 탭(찾기)이 아니면 찾기 탭으로  4) 찾기에서: "한 번 더 누르면 종료" 안내, 2초 안에 다시 누르면 종료
// 앱 안 브라우저(도서관 화면)는 플러그인이 자체로 뒤로가기·닫기를 한다(hardwareBack).
export type BackStep = 'closeSheet' | 'closeDetails' | 'leaveBatch' | 'searchUp' | 'homeTab' | 'confirmExit' | 'exit';

export interface BackState {
  sheetOpen: boolean;
  openDetails: number;
  batch: boolean;
  tab: string;
  /** 찾기 탭 깊이: 0 처음, 1 후보 목록, 2 책 상세 */
  searchDepth: number;
  lastBackAt: number;
  now: number;
}

export const EXIT_WINDOW_MS = 2000;

export function backStep(s: BackState): BackStep {
  if (s.sheetOpen) return 'closeSheet';
  if (s.openDetails > 0) return 'closeDetails';
  if (s.batch) return 'leaveBatch';
  if (s.tab === 'search' && s.searchDepth > 0) return 'searchUp';
  if (s.tab !== 'search') return 'homeTab';
  return s.now - s.lastBackAt <= EXIT_WINDOW_MS ? 'exit' : 'confirmExit';
}
