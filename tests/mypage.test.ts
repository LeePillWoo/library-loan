import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { accountQuota, duplicateWarnings, titleKey, type LibraryAccount, type MyLibraryStatus } from '../src/core/account.ts';
import {
  alerts,
  isLoginRequired,
  matchPickupOption,
  describeForm,
  formStructureText,
  pickupPlan,
  scriptCopies,
  parseApplyForm,
  parseApplyResult,
  parseInterloans,
  parseLoans,
  parseMemberState,
  parseReservations,
  firstOfEachName,
  listReadable,
  listStructure,
  loginEvidence,
} from '../src/sources/anyang-mypage.ts';
import { cleanPublisher } from '../src/sources/html.ts';
import { parseAnyangHoldings, parseCopyKeys } from '../src/sources/anyang.ts';

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const TODAY = '2026-12-19';

describe('세션 확인', () => {
  it('로그인 없이 내 서재를 열면 오는 실제 응답을 알아본다', () => {
    const html = fx('anyang-login-required.html');
    expect(isLoginRequired(html)).toBe(true);
    expect(alerts(html)).toEqual(['로그인 후 이용이 가능합니다.']);
  });
  it('신청 팝업의 로그인 요구 문구도', () => {
    expect(isLoginRequired('<script>alert("로그인 후 이용가능합니다.");self.close();</script>')).toBe(true);
  });
  it('로그인된 화면은 통과', () => {
    expect(isLoginRequired(fx('mypage-loans.html'))).toBe(false);
  });
});

describe('내 서재 파서 (가짜 화면)', () => {
  it('대출현황: 연체 일수와 반납예정일', () => {
    const loans = parseLoans(fx('mypage-loans.html'), TODAY);
    expect(loans).toHaveLength(2);
    expect(loans[0]).toMatchObject({ title: '소년이 온다 : 한강 장편소설', library: '석수도서관', dueDate: '2026-12-24', overdueDays: 0 });
    expect(loans[1]).toMatchObject({ title: '늑대', dueDate: '2026-12-15', overdueDays: 4 });
  });
  it('빈 목록 행은 버린다', () => {
    expect(parseLoans(fx('mypage-empty.html'), TODAY)).toEqual([]);
  });
  it('상호대차 조회: 진행 중 / 끝남', () => {
    const items = parseInterloans(fx('mypage-interloans.html'));
    expect(items.map((i) => [i.title.split(' :')[0], i.from, i.active])).toEqual([
      ['혼모노', '만안도서관', true],
      ['작별하지 않는다', '삼덕도서관', true],
      ['채식주의자', '박달도서관', false],
    ]);
    expect(items[0]!.to).toBe('귀인동(꿈드림)작은도서관');
  });
  it('예약현황 (목록형)', () => {
    const r = parseReservations(fx('mypage-reservations.html'));
    expect(r).toEqual([
      expect.objectContaining({ title: '급류', library: '호계도서관', reservedAt: '2026-12-16', active: true }),
      expect.objectContaining({ title: '불편한 편의점', active: false }),
    ]);
  });
  it('대출 정지', () => {
    expect(parseMemberState(fx('mypage-myinfo-suspended.html')).suspendedUntil).toBe('2027-01-05');
    expect(parseMemberState(fx('mypage-myinfo-ok.html')).suspendedUntil).toBeNull();
  });
});

describe('신청 팝업·결과', () => {
  const form = parseApplyForm(fx('apply-popup.html'));
  it('스크립트의 ajax 주소와 숨은 값, 수령처 보기를 읽는다 (비밀번호 칸은 버림)', () => {
    expect(form.submitUrl).toBe('https://lib.anyang.go.kr/mutual/mutualLoanApplyProc.do');
    expect(form.fields).toMatchObject({ bookKey: '85012187', regNo: 'EM0000156205', manageCode: 'MA', smsYn: 'Y', agree: 'Y' });
    expect(form.fields).not.toHaveProperty('pw');
    expect(form.pickupField).toBe('receiptLibCode');
    expect(form.pickupOptions).toHaveLength(3);
  });
  it('수령처 이름 맞추기: 괄호·공백 무시', () => {
    expect(matchPickupOption(form.pickupOptions, '귀인동(꿈드림)작은도서관')?.value).toBe('SL56');
    expect(matchPickupOption(form.pickupOptions, '평촌도서관')).toBeNull();
  });
  it('결과 문구 판단', () => {
    expect(parseApplyResult('{"msg":"상호대차 신청이 완료되었습니다."}')).toMatchObject({ ok: true, message: '상호대차 신청이 완료되었습니다.' });
    expect(parseApplyResult('{"msg":"상호대차 신청 가능 권수를 초과하였습니다."}').ok).toBe(false);
    expect(parseApplyResult('<script>alert("이미 신청한 자료입니다.");</script>')).toMatchObject({ ok: false, message: '이미 신청한 자료입니다.' });
    expect(parseApplyResult('{"result":"Y","msg":"예약되었습니다."}').ok).toBe(true);
    expect(parseApplyResult('{"result":"N","msg":"예약할 수 없는 자료입니다."}').ok).toBe(false);
    expect(parseApplyResult(fx('anyang-login-required.html'))).toMatchObject({ ok: false, loginRequired: true });
  });
});

describe('소장정보 권 식별자', () => {
  it('상호대차 버튼에서 bookKey, regNo', () => {
    expect(parseCopyKeys(`onclick="javascript:fnLibraryOneApplyPop('85012187' ,'EM0000156205')"`)).toEqual({ bookKey: '85012187', regNo: 'EM0000156205', via: 'interloan' });
    expect(parseCopyKeys(`reservationApplyProc('122611429','EM0000180123')`)).toMatchObject({ via: 'reservation' });
    const copies = parseAnyangHoldings(fx('anyang-holdings.html'));
    expect(copies[0]).toMatchObject({ bookKey: '85012187', regNo: 'EM0000156205' });
  });
  it('발행처 끝 구두점 정리 ("Riri:")', () => {
    expect(cleanPublisher('Riri:')).toBe('Riri');
    expect(cleanPublisher(' : ')).toBeNull();
    expect(cleanPublisher('창비')).toBe('창비');
  });
});

const status = (p: Partial<MyLibraryStatus>): MyLibraryStatus => ({ fetchedAt: TODAY, loans: [], interloans: [], reservations: [], suspendedUntil: null, notes: [], ...p });
const loan = (title: string, dueDate = '2026-12-30') => ({ title, library: null, loanDate: null, dueDate, overdueDays: 0, status: null });
const il = (title: string, active = true) => ({ title, from: null, to: null, requestedAt: null, status: null, active });

describe('계정별 남은 권수·막기', () => {
  it('상호대차 3권, 대출 5권에 포함', () => {
    expect(accountQuota(status({}), TODAY)).toMatchObject({ interloanLeft: 3, reservationLeft: 2, interloanBlocks: [] });
    const q = accountQuota(status({ loans: [loan('a'), loan('b'), loan('c')], interloans: [il('d')] }), TODAY);
    expect(q.interloanLeft).toBe(1);
    const full = accountQuota(status({ loans: [loan('a'), loan('b'), loan('c'), loan('e')], interloans: [il('d')] }), TODAY);
    expect(full.interloanLeft).toBe(0);
    expect(full.interloanBlocks[0]).toMatch(/대출 한도 5권/);
    expect(accountQuota(status({ interloans: [il('a'), il('b'), il('c'), il('x', false)] }), TODAY).interloanBlocks[0]).toMatch(/3권까지/);
  });
  it('연체·정지면 막고 이유를 보여준다', () => {
    const q = accountQuota(status({ loans: [loan('늑대', '2026-12-15')] }), TODAY);
    expect(q.interloanBlocks).toEqual(['연체 중인 책이 1권 있어요 (늑대)']);
    expect(q.reservationBlocks).toHaveLength(1);
    expect(accountQuota(status({ suspendedUntil: '2027-01-05' }), TODAY).interloanBlocks[0]).toMatch(/2027-01-05까지/);
    expect(accountQuota(status({ suspendedUntil: '2026-12-01' }), TODAY).interloanBlocks).toEqual([]);
  });
  it('예약 2권', () => {
    const r = (t: string) => ({ title: t, library: null, reservedAt: null, status: null, active: true });
    expect(accountQuota(status({ reservations: [r('a'), r('b')] }), TODAY).reservationBlocks[0]).toMatch(/2권까지/);
  });
});

describe('가족 중복 신청 경고', () => {
  const accounts: LibraryAccount[] = [
    { id: 'mom', nickname: '엄마', status: status({ interloans: [il('혼모노 : 성해나 소설')] }) },
    { id: 'kid', nickname: '첫째', status: status({}) },
  ];
  it('다른 계정이 진행 중인 상호대차', () => {
    expect(duplicateWarnings({ title: '혼모노' }, 'kid', accounts)).toEqual(['엄마: 이미 상호대차 신청한 책이에요']);
    expect(duplicateWarnings({ title: '급류' }, 'kid', accounts)).toEqual([]);
  });
  it('이 앱의 신청 기록도 본다', () => {
    const log = [{ accountId: 'kid', title: '급류', isbn13: '9791', at: TODAY, ok: true, kind: 'interloan' as const }];
    expect(duplicateWarnings({ title: '급류', isbn13: '9791' }, 'mom', accounts, log)).toEqual(['첫째: 이 앱으로 신청한 기록이 있어요']);
  });
  it('제목 비교는 부제·공백 무시', () => {
    expect(titleKey('소년이 온다 : 한강 장편소설')).toBe(titleKey('소년이온다'));
  });
});

describe('홈 요약', async () => {
  const { homeSummary, dLabel } = await import('../src/core/account.ts');
  it('빌린 책·가까운 반납·오는 중·예약', () => {
    const s = homeSummary({
      fetchedAt: '',
      suspendedUntil: null,
      notes: [],
      loans: [
        { title: 'a', library: null, loanDate: null, dueDate: '2026-12-28', overdueDays: 0, status: null },
        { title: 'b', library: null, loanDate: null, dueDate: '2026-12-22', overdueDays: 0, status: null },
      ],
      interloans: [
        { title: 'c', from: null, to: null, requestedAt: '2026-12-18', status: '발송', active: true },
        { title: 'd', from: null, to: null, requestedAt: '2026-12-15', status: '도착', active: true },
        { title: 'e', from: null, to: null, requestedAt: '2026-12-01', status: '대출', active: false },
      ],
      reservations: [{ title: 'f', library: null, reservedAt: null, status: null, active: true }],
    });
    expect(s).toEqual({ loans: 2, nearestDue: '2026-12-22', incoming: 2, arrived: 1, earliestRequest: '2026-12-18', reservations: 1 });
    expect(dLabel('2026-12-19', '2026-12-22')).toBe('D-3');
    expect(dLabel('2026-12-19', '2026-12-19')).toBe('오늘');
    expect(dLabel('2026-12-19', '2026-12-17')).toBe('연체 2일');
  });
});

describe('신청 팝업 (실기기 구조: takeLibrary + aplLibCode + 가족회원)', () => {
  const html = fx('apply-popup-anyang.html');
  const form = parseApplyForm(html);
  it('받을 도서관 칸과 스크립트가 옮겨 담는 숨은 칸을 찾는다', () => {
    expect(form.submitUrl).toBe('https://lib.anyang.go.kr/mutual/mutualLoanApplyPopProc.do');
    expect(form.pickupField).toBe('takeLibrary');
    expect(form.copies).toEqual({ aplLibCode: 'takeLibrary' });
    expect(form.fields).toMatchObject({ regNo: 'EM0000156205', bookKey: '85012187', giveLibCode: 'MA', appendixYn: 'N' });
    expect(form.fields).not.toHaveProperty('takeLibrary');
  });
  it('수령처: 괄호 뒤 공백도 무시하고 맞추고, aplLibCode 도 같이 채운다 (보내는 도서관은 그대로)', () => {
    const p = pickupPlan(form, '귀인동(꿈드림)작은도서관');
    expect(p).toEqual({ fields: { takeLibrary: 'SA56', aplLibCode: 'SA56' }, label: '귀인동(꿈드림) 작은도서관' });
  });
  it('스크립트를 못 읽어도 빈 aplLibCode 는 채운다', () => {
    const noScript = parseApplyForm(html.replace(/<script>[\s\S]*<\/script>/, ''));
    expect(noScript.copies).toEqual({});
    expect(pickupPlan(noScript, '귀인동(꿈드림)작은도서관')).toMatchObject({ fields: { takeLibrary: 'SA56', aplLibCode: 'SA56' } });
  });
  it('가족회원: 누구 이름으로 (기본 = 선택된 사람)', () => {
    expect(form.memberField).toBe('searchUserNo');
    expect(form.memberOptions.map((o) => o.selected)).toEqual([true, false, false]);
    expect(form.fields.searchUserNo).toBe('900001');
  });
  it('수령처 목록이 비었거나(스크립트가 채움) 애매하면 앱이 채우지 않는다', () => {
    const empty = parseApplyForm(html.replace(/<option value="[^"]+">[^<]+<\/option>/g, ''));
    expect(pickupPlan(empty, '귀인동(꿈드림)작은도서관')).toEqual({ reason: '수령처 목록을 홈페이지가 나중에 불러오는 구조예요' });
    expect('reason' in pickupPlan(form, '작은도서관')).toBe(true);
    expect('reason' in pickupPlan(form, '평촌도서관')).toBe(true);
  });
  it('폼 구조 복사: 도서관 이름·코드는 그대로, 가족 이름·회원번호는 가림', () => {
    const t = formStructureText('apply-popup', describeForm(html));
    expect(t).toContain('SA56 = 귀인동(꿈드림) 작은도서관');
    expect(t).toContain('select searchUserNo#searchUserNo (가족회원 신청)');
    expect(t).toContain('가족회원 1');
    expect(t).not.toMatch(/홍길동|홍길순|홍동이|900001|900002/);
    expect(t).toContain('mutualLoanApplyPopProc.do');
    expect(t).toContain('$("#aplLibCode").val($("#takeLibrary").val());');
    expect(t).toMatch(/표1: 머리글 \[신청도서 \| 보내는도서관 \| 받을 도서관 \| 부록신청 \| 가족회원 신청\]/);
  });
  it('scriptCopies: 여러 꼴', () => {
    expect(scriptCopies(`document.getElementById("a").value = document.getElementById("b").value;`)).toEqual({ a: 'b' });
    expect(scriptCopies(`frm.a.value = frm.b.value;`)).toEqual({ a: 'b' });
    expect(scriptCopies(`$("input[name=a]").val($("#b option:selected").val())`)).toEqual({ a: 'b' });
    expect(scriptCopies(`$.ajax({url:"/x.do", data: { aplLibCode: $("#takeLibrary").val(), regNo: $("#regNo").val() }})`)).toEqual({ aplLibCode: 'takeLibrary' });
  });
});
describe('로그인 판정·목록 읽기 (v0.3.28)', () => {
  // 로그인 안 된 채 내 서재를 열면 오는 실제 응답 (공개, 개인 값 없음)
  const guest = `<script type="text/javascript">alert("로그인 후 이용이 가능합니다.");</script>
<form name="redirectForm" id="redirectForm" method="get" action="/intro/memberLogin.do" target="_top"><input type="hidden" name="returnUrl" value="L2ludHJv" /></form>`;
  it('손님 화면은 안 됨, 로그아웃 표시는 됨, 둘 다 없으면 모름', () => {
    expect(loginEvidence(guest).state).toBe('out');
    expect(loginEvidence('<a href="/intro/memberLogout.do">로그아웃</a><table></table>').state).toBe('in');
    expect(loginEvidence('<div>도서관</div>').state).toBe('unknown');
    expect(loginEvidence('<input id="login_id"><input name="login_pwd">').state).toBe('out');
  });
  it('목록: 줄이 있거나 없다는 안내가 있으면 읽은 것', () => {
    expect(listReadable(fx('mypage-loans.html'))).toBe(true);
    expect(listReadable(fx('mypage-empty.html'))).toBe(true);
    expect(listReadable('<div class="mylist"><p>알 수 없는 모양</p></div>')).toBe(false);
  });
  it('목록 구조 요약에는 라벨만, 이름·번호는 없음', () => {
    const t = listStructure(fx('mypage-interloans.html')).join('\n');
    expect(t).toMatch(/표1/);
    expect(t).not.toMatch(/홍길동|900001/);
  });
  it('같은 이름 쿠키는 첫 번째만 다시 심는다', () => {
    expect(firstOfEachName(['JSESSIONID=a', 'WMONID=1', 'JSESSIONID=b'])).toEqual(['JSESSIONID=a', 'WMONID=1']);
  });
});
