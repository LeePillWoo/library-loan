// 상호대차: 안양 로그인 이어받기, 결과 읽기, 한 번만 보내기, 계정·도서관 짝. 네이티브 쪽은 가짜(useHost).
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryAccount } from '../src/core/account.ts';
import { listReadable, listStructure, parseApplyResult, parseInterloans } from '../src/sources/anyang-mypage.ts';
import { reasonOf } from '../src/core/run-notice.ts';
import { failReason } from '../src/core/walkin.ts';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
vi.stubGlobal('navigator', { userAgent: 'test', onLine: true });
const lib = await import('../web/src/library.ts');
const { sendInterloan, UNSURE_NOW } = await import('../web/src/apply-once.ts');

const realTimeout = globalThis.setTimeout;
const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const POPUP = fx('apply-popup-anyang.html');
const OUT = '<script>alert("로그인 후 이용가능합니다.");</script>';
const DONE = '<script>alert("신청이 완료 되었습니다.");</script>';
const TODAY = '2026-12-30';
const PICKUP = '귀인동(꿈드림) 작은도서관';
const list = (...titles: string[]) =>
  `<a>로그아웃</a><table><thead><tr><th>서명</th><th>신청일</th><th>상태</th></tr></thead><tbody>${titles.map((t) => `<tr><td>${t}</td><td>2026.12.30</td><td>신청중</td></tr>`).join('')}</tbody></table>${titles.length ? '' : '신청 내역이 없습니다'}`;

let jar = '';
let live = '';
let n = 0;
let logins = 0;
let loginMs = 0;
/** 로그인은 됐다는데 도서관 세션이 이어지지 않은 횟수 */
let halfLogins = 0;
let interloanPage = '';
let posts = 0;
let replies: Array<string | Error> = [];
const vault = new Map<string, string>();
const tick = (ms: number) => new Promise((r) => realTimeout(r, ms));

lib.useHost({
  request: async (o) => {
    await tick(1);
    const ok = !!live && jar === live;
    if (o.method === 'POST') {
      posts++;
      const r = replies.shift() ?? DONE;
      if (r instanceof Error) throw r;
      if (r === OUT) live = '';
      return { status: 200, url: o.url, body: r };
    }
    if (!ok) return { status: 200, url: o.url, body: OUT };
    if (o.url.includes('mutualLoanApplyPop')) return { status: 200, url: o.url, body: POPUP };
    if (o.url.includes('libraryOneLill')) return { status: 200, url: o.url, body: interloanPage };
    return { status: 200, url: o.url, body: '<a>로그아웃</a> 대출중인 도서가 없습니다' };
  },
  cookies: {
    get: async () => ({ cookie: jar ? `JSESSIONID=${jar}` : '' }),
    set: async ({ url, cookies }) => {
      if (url.includes('lib.anyang')) jar = cookies[0]!.split('=')[1]!;
    },
    clear: async () => void (jar = ''),
    vaultGet: async ({ key }) => ({ value: vault.get(key) ?? null }),
    vaultSet: async ({ key, value }) => void vault.set(key, value),
    vaultRemove: async ({ key }) => void vault.delete(key),
  },
  login: async () => {
    logins++;
    const mine = `s${++n}`;
    jar = mine;
    await tick(loginMs);
    if (jar !== mine) return { ok: false, reason: 'login_failed', submitted: true };
    if (halfLogins > 0) halfLogins--;
    else live = mine;
    return { ok: true, reason: 'ok', submitted: true };
  },
});

let seq = 0;
const account = (site: 'anyang' | 'uiwang' = 'anyang'): LibraryAccount => ({ id: `s${++seq}`, nickname: '가짜', sessionState: 'ok', autoLogin: true, site });
const copy = { bookKey: '1', regNo: 'FAKE1' };

beforeEach(() => {
  vi.stubGlobal('setTimeout', (fn: () => void) => realTimeout(fn, 0));
  mem.clear();
  vault.clear();
  jar = live = '';
  logins = loginMs = halfLogins = posts = 0;
  interloanPage = list();
  replies = [];
});

describe('안양 재로그인', () => {
  it('같은 계정의 두 일이 함께 풀린 세션을 만나도 한 번만 로그인하고 둘 다 된다', async () => {
    const a = account();
    loginMs = 60;
    await Promise.all([lib.withSession(a, () => lib.readMyLibrary(a, TODAY)), tick(3).then(() => lib.withSession(a, () => lib.readMemberCard(a)))]);
    expect(logins).toBe(1);
    expect(mem.get('ll:v1:login-stops')).toBeUndefined();
  });

  it('로그인됐다는데 도서관 화면은 풀려 있으면 쿠키를 비우고 한 번 더 (단추를 누르지 않아도 되게)', async () => {
    const a = account();
    halfLogins = 1;
    const r = await lib.withSession(a, () => lib.readMyLibrary(a, TODAY));
    expect(r.status.loans).toEqual([]);
    expect(logins).toBe(2);
  });

  it('그래도 안 되면 비밀번호 문제로 세지 않고 사이트 문제로 남긴다. 더 되풀이하지 않는다', async () => {
    const a = account();
    halfLogins = 9;
    const e = await lib.withSession(a, () => lib.readMyLibrary(a, TODAY)).catch((x) => x as InstanceType<typeof lib.SessionExpired>);
    expect(e).toMatchObject({ siteTrouble: true, loginProblem: null });
    expect(logins).toBe(2);
    expect(lib.loginNeedsInput(a)).toBe(false);
  });

  it('단계 기록에는 단계와 이유만 남는다', async () => {
    const a = account();
    await lib.withSession(a, () => lib.readMyLibrary(a, TODAY));
    lib.flow('시험', '홍길동님 1234567890 SK0000012345 a@b.co.kr 1.2.3.4');
    const t = lib.flowText();
    expect(t).toContain('재로그인 (안양, 1번째): 성공');
    expect(t).not.toMatch(/홍길동|1234567890|SK0000012345|a@b|1\.2\.3\.4|JSESSIONID/);
  });
});

describe('상호대차 보내기', () => {
  const run = async (a: LibraryAccount) => {
    const prepare = () => lib.prepareApply(a, 'interloan', copy, PICKUP);
    const prep = await lib.withSession(a, prepare);
    if (!prep.ok) throw new Error(prep.reason);
    return sendInterloan(a, prep.plan, { title: '가짜 책 1', today: TODAY }, prepare);
  };

  it('도서관이 됐다고 하면 한 번 보내고 끝', async () => {
    expect(await run(account())).toMatchObject({ ok: true });
    expect(posts).toBe(1);
  });

  it('보내는 사이 로그인이 풀리면 다시 로그인하고, 내역에 없을 때만 한 번 더 보낸다', async () => {
    replies = [OUT];
    expect(await run(account())).toMatchObject({ ok: true });
    expect(posts).toBe(2);
    expect(logins).toBe(2);
  });

  it('내역에 이미 있으면 또 보내지 않는다', async () => {
    replies = [OUT];
    interloanPage = list('가짜 책 1');
    expect(await run(account())).toMatchObject({ ok: true });
    expect(posts).toBe(1);
  });

  it('다른 권의 신청은 이 책으로 보지 않는다', async () => {
    replies = [new Error('timeout')];
    interloanPage = list('가짜 책 2');
    expect(await run(account())).toMatchObject({ ok: false, unclear: true });
    expect(posts).toBe(1);
  });

  it('응답을 못 받으면 내역에서 확인한다. 못 찾거나 못 읽으면 또 보내지 않는다', async () => {
    replies = [new Error('timeout')];
    interloanPage = list('가짜 책 1');
    expect(await run(account())).toMatchObject({ ok: true });
    replies = [new Error('timeout')];
    interloanPage = '<a>로그아웃</a><div>알 수 없는 모양</div>';
    expect(await run(account())).toMatchObject({ ok: false, unclear: true, message: UNSURE_NOW });
    expect(posts).toBe(2);
  });

  it('로그인 안내가 왔는데 내역을 못 읽으면 또 보내지 않는다', async () => {
    replies = [OUT];
    interloanPage = '<a>로그아웃</a><div>알 수 없는 모양</div>';
    expect(await run(account())).toMatchObject({ ok: false, loginRequired: true });
    expect(posts).toBe(1);
  });

  it('도서관이 거절하면 내역을 보지도, 또 보내지도 않는다', async () => {
    replies = ['<script>alert("신청 가능 권수를 초과하였습니다.");</script>'];
    expect(await run(account())).toMatchObject({ ok: false, message: '신청 가능 권수를 초과하였습니다.' });
    expect(posts).toBe(1);
  });

  it('모르는 문구가 오면 내역에서 확인하고, 없으면 신청 내역을 보라고만 한다 (또 보내지도, 도서관 신청 화면으로 넘기지도 않음)', async () => {
    replies = ['<script>alert("수령 도서관으로 배송될 예정입니다.");</script>'];
    const r = await run(account());
    expect(r).toMatchObject({ ok: false, unclear: true, message: UNSURE_NOW });
    expect(r.fallback).toBeFalsy();
    expect(posts).toBe(1);
    replies = ['<script>alert("수령 도서관으로 배송될 예정입니다.");</script>'];
    interloanPage = list('가짜 책 1');
    expect(await run(account())).toMatchObject({ ok: true });
    expect(posts).toBe(2);
  });

  it('받을 도서관을 고르라는 거절은 도서관 신청 화면으로 넘긴다', async () => {
    replies = ['<script>alert("받을 도서관을 선택해 주세요.");</script>'];
    expect(await run(account())).toMatchObject({ ok: false, fallback: true });
    expect(posts).toBe(1);
  });

  it('의왕 계정으로는 안양 신청 화면을 열지도, 의왕에 다시 로그인하지도 않는다', async () => {
    const a = account('uiwang');
    expect(await lib.withSession(a, () => lib.prepareApply(a, 'interloan', copy, PICKUP))).toMatchObject({ ok: false, reason: expect.stringContaining('안양 계정') });
    expect(logins).toBe(0);
  });
});

describe('신청 결과 읽기', () => {
  const said = (m: string) => parseApplyResult(`<script>alert("${m}");</script>`);
  it.each(['신청이 완료 되었습니다.', '상호대차 신청이 정상적으로 완료되었습니다.', '신청을 완료하였습니다.', '신청하였습니다.', '정상적으로 처리되었습니다.', '성공적으로 처리되었습니다.', '신청이 완료되었습니다. 도착 후 3일 안에 대출하지 않으면 이용이 제한됩니다.'])('됨: %s', (m) => {
    expect(said(m).ok).toBe(true);
  });
  it.each(['이미 신청하였습니다.', '신청이 완료되지 않았습니다.', '신청에 실패하였습니다.', '연체 중이라 신청할 수 없습니다.', '신청이 취소되었습니다.', '상호대차 신청 중지 기간입니다.'])('안 됨: %s', (m) => {
    expect(said(m)).toMatchObject({ ok: false });
    expect(said(m).unclear).toBeUndefined();
  });
  it('문구 없는 응답은 실패가 아니라 모름', () => {
    expect(parseApplyResult('')).toMatchObject({ ok: false, unclear: true });
    expect(parseApplyResult('<html><body>처리 화면</body></html>')).toMatchObject({ ok: false, unclear: true });
  });
  it.each(['상호대차 신청 내용이 저장소로 전달됩니다.', '수령 도서관으로 배송될 예정입니다.', '신청 결과를 확인해 주세요.'])('모르는 문구도 실패가 아니라 모름: %s', (m) => {
    expect(said(m)).toMatchObject({ ok: false, unclear: true, message: m });
    expect(parseApplyResult(JSON.stringify({ msg: m }))).toMatchObject({ ok: false, unclear: true });
    expect(parseApplyResult(JSON.stringify({ result: 'S', msg: m }))).toMatchObject({ ok: false, unclear: true });
    // 결과 값이 분명하면 그대로
    expect(parseApplyResult(JSON.stringify({ result: 'N', msg: m })).unclear).toBeUndefined();
    expect(parseApplyResult(JSON.stringify({ result: 'Y', msg: m })).ok).toBe(true);
  });
  it.each(['받을 도서관을 선택해 주세요.', '수령도서관을 선택하세요.', '유의사항에 동의해 주세요.', '1인 3권까지 신청 가능합니다.', '정회원만 신청 가능합니다.', '신청 대상 자료가 아닙니다.', '잘못된 접근입니다.', '이미 신청한 자료입니다.'])('분명한 거절은 그대로 실패: %s', (m) => {
    expect(said(m).ok).toBe(false);
    expect(said(m).unclear).toBeUndefined();
    expect(parseApplyResult(m).unclear).toBeUndefined();
  });
  it('알림창 없이 화면만 왔으면 메뉴의 취소·제한 같은 글자를 거절로 읽지 않는다', () => {
    expect(parseApplyResult('<html><a>로그아웃</a><a>상호대차 신청 취소</a><p>이용 제한 안내</p></html>')).toMatchObject({ ok: false, unclear: true });
  });
  it('도서관이 신청을 쉬는 때는 책·로그인 문제와 다른 말로', () => {
    expect(reasonOf('상호대차 신청 중지 기간입니다.')).toBe('paused');
    expect(failReason('시스템 점검 중입니다')).toContain('받지 않아요');
    expect(reasonOf('로그인이 풀렸어요')).toBe('login');
  });
});

describe('상호대차 조회 읽기', () => {
  const html = fx('mypage-interloans-cards.html');
  it('표가 아닌 목록도 읽는다. 메뉴는 책으로 보지 않는다', () => {
    expect(parseInterloans(html)).toEqual([
      expect.objectContaining({ title: '가짜 그림책 1', from: '석수도서관', to: '귀인동(꿈드림)작은도서관', requestedAt: '2026-12-30', active: true }),
      expect.objectContaining({ title: '가짜 그림책 2', requestedAt: '2026-12-01', active: false }),
    ]);
  });
  it('빈 목록과 못 읽은 것을 가른다', () => {
    expect(listReadable('<a>로그아웃</a><p>상호대차 신청 내역이 없습니다.</p>', 0)).toBe(true);
    expect(listReadable('<a>로그아웃</a><ul><li>모르는 모양</li></ul>', 0)).toBe(false);
  });
  it('구조 기록엔 항목 이름만 남고 값은 없다', () => {
    const s = listStructure(html).join('\n');
    expect(s).toMatch(/항목 이름: .*신청일자/);
    expect(s).not.toMatch(/가짜 그림책|2026|FAKE/);
  });
});
