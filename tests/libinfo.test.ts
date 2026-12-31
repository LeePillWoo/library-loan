import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyInfo, closureNotices, closuresAhead, mapLink, openWeekdays, parseClosedDays, parseHours, todayStatus, type LibInfoDoc } from '../src/core/libinfo.ts';
import { libraryById } from '../src/core/libraries.ts';
import { walkInGuide } from '../src/core/walkin.ts';
import { isClosureNotice, parseAnyangIndex, parseCalendar, parseNoticeList, parseUiwangMap } from '../src/sources/libinfo.ts';
import { emptyState, isDue, kst, LIBINFO_KEY, noticeLibs, refreshLibInfo, serveDoc, type KvLike, type LibInfoState } from '../src/sources/libinfo-refresh.ts';
import { createApp } from '../src/server/app.ts';

const fx = (name: string) => readFileSync(`tests/fixtures/libinfo/${name}.html`, 'utf8');
const lib = (id: string) => libraryById(id)!;
const at = (iso: string, hm = '12:00') => new Date(`${iso}T${hm}:00`);

describe('홈페이지 파서', () => {
  it('안양 휴관 달력: 전체 휴관·열람실만 개방', () => {
    const days = parseCalendar(fx('anyang-calendar'));
    expect(days).toEqual([
      { date: '2026-12-07', note: '정기휴관일', room: false },
      { date: '2026-12-14', note: '열람실공사', room: false },
      { date: '2026-12-21', note: '정기휴관일', room: false },
      { date: '2026-12-25', note: '기독탄신일', room: false },
      { date: '2026-12-28', note: '정기휴관일', room: true },
    ]);
  });
  it('의왕 휴관 달력: 자료실 휴관은 room, 범례는 안 읽음', () => {
    const days = parseCalendar(fx('uiwang-calendar'));
    expect(days.map((d) => d.date)).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-25', '2026-12-28']);
    expect(days.find((d) => d.date === '2026-12-21')).toEqual({ date: '2026-12-21', note: '전체휴관일', room: false });
    expect(days.find((d) => d.date === '2026-12-25')?.room).toBe(true);
    expect(parseCalendar(fx('uiwang-small-calendar')).length).toBeGreaterThan(5);
  });
  it('안양 소개 화면: 주소·이용시간·휴관 요일·임시휴관', () => {
    const rows = parseAnyangIndex(fx('anyang-index'));
    expect(rows).toHaveLength(11);
    const seoksu = rows.find((r) => r.name === '석수도서관')!;
    expect(seoksu.addr).toContain('양화로217번길 34');
    expect(seoksu.tel).toBe('031-8045-6104,6106');
    expect(seoksu.closed).toBe('매주 월요일');
    expect(seoksu.temp).toBeNull();
    expect(rows.find((r) => r.name === '평촌도서관')!.temp).toContain('27년 재개관');
    expect(rows.find((r) => r.name === '안양어린이도서관')!.temp).toBeTruthy();
  });
  it('의왕 지도: 좌표·연락처·작은도서관 운영 시간', () => {
    const pub = parseUiwangMap(fx('uiwang-map'));
    expect(pub.map((r) => r.code)).toEqual(['MA', 'MB', 'MC', 'MJ', 'MK']);
    expect(pub[0]!.geo).toEqual([37.34223, 126.96945]);
    expect(pub[0]!.tel).toBe('031-345-3656');
    expect(pub[2]!.closed).toBeNull(); // 사이트 값이 "1" 이면 버림
    const small = parseUiwangMap(fx('uiwang-small-map'));
    const bugok = small.find((r) => r.code === 'ME')!;
    expect(bugok.hours).toBe('화, 수, 목, 금, 토 (09:00~18:00)');
    expect(parseClosedDays(bugok.closed)).toEqual(['월', '일']);
  });
  it('공지 목록: 휴관·운영 시간 공지만', () => {
    const a = parseNoticeList(fx('anyang-notices'));
    expect(a[0]).toMatchObject({ tag: '박달', date: '2026-12-19', postIdx: '43580' });
    const u = parseNoticeList(fx('uiwang-notices')).filter((r) => isClosureNotice(r.title));
    expect(u.map((r) => r.title)).toContain('도서관 운영시간 변경(단축) 안내');
    expect(u.every((r) => !/채용|프로그램/.test(r.title))).toBe(true);
    const short = u.find((r) => r.title.includes('내손ㆍ포일ㆍ백운'))!;
    expect(noticeLibs(short, 'uiwang').sort()).toEqual(['uiwang-baegun', 'uiwang-naeson', 'uiwang-poil']);
    for (const t of ['추석 연휴 상호대차 신청 중지 안내', '상호대차 배송 지연 안내', '상호 대차 서비스 일시 중단 안내', '종무식에 따른 자료실 연장개방 미실시 안내']) expect([t, isClosureNotice(t)]).toEqual([t, true]);
    for (const t of ['상호대차 이용 안내', '예약 프로그램 신청 중지 안내', '지연 작가와의 만남', '2027년 희망도서 신청접수 안내']) expect([t, isClosureNotice(t)]).toEqual([t, false]);
    expect(noticeLibs({ tag: '큰샘 어린이', title: '휴관 안내', date: '', postIdx: '' }, 'anyang')).toEqual(['anyang-keunsaem']);
    expect(noticeLibs({ tag: '공통', title: '안양시 도서관 휴관 안내', date: '', postIdx: '' }, 'anyang')).toEqual([]);
  });
});

describe('운영 시간·오늘 상태', () => {
  it('여러 모양의 운영 시간', () => {
    expect(parseHours('[열람실] 평일 07시~23시 / 주말 07시~23시 [관외대출실] 평일 09시~21시 / 주말 09시~17시 [어린이실] 평일 09시~18시')).toEqual({ wd: [540, 1260], we: [540, 1020] });
    expect(parseHours('평일(월~목) 10시~19시 / 주말(토~일) 10시~18시')).toEqual({ wd: [600, 1140], we: [600, 1080] });
    expect(parseHours('화~금 : 09:00 ~ 22:00 / 토~일 : 09:00 ~ 18:00')).toEqual({ wd: [540, 1320], we: [540, 1080] });
    expect(parseHours('화, 수, 목, 금, 토 (10:00~17:00)')).toEqual({ wd: [600, 1020], we: [600, 1020] });
    expect(parseHours('자료실 평일 09:00~21:00(어린이실 ~18:00), 주말 09:00~17:00')).toEqual({ wd: [540, 1260], we: [540, 1020] });
    expect(parseHours(lib('uiwang-global').hours)).toEqual({ wd: [540, 1080], we: [540, 1080] });
    expect(parseHours(null)).toBeNull();
  });
  it('영업중 → 곧 닫음 → 마감, 열기 전', () => {
    const l = lib('anyang-manan'); // 금 휴관, 평일 9~21
    expect(todayStatus(l, undefined, at('2027-01-05', '08:30'))?.state).toBe('before');
    expect(todayStatus(l, undefined, at('2027-01-05', '10:00'))).toMatchObject({ state: 'open', label: '영업중', detail: '21:00까지' });
    expect(todayStatus(l, undefined, at('2027-01-05', '20:15'))?.state).toBe('closing');
    expect(todayStatus(l, undefined, at('2027-01-05', '21:00'))?.state).toBe('after');
    expect(todayStatus(l, undefined, at('2027-01-09', '16:30'))?.state).toBe('closing'); // 토요일 17시
    expect(todayStatus(l, undefined, at('2027-01-08'))?.state).toBe('closed'); // 금요일
  });
  it('달력을 확인한 달은 달력대로 (정기 요일이어도 달력에 없으면 연다)', () => {
    const l = lib('anyang-seoksu'); // 월 휴관
    const info = { months: ['2026-12'], off: [['2026-12-14', '열람실공사'], ['2026-12-28', '정기휴관일', 1]] as never };
    expect(todayStatus(l, info, at('2026-12-14'))).toMatchObject({ state: 'closed', detail: '열람실공사' });
    expect(todayStatus(l, info, at('2026-12-28'))?.detail).toContain('자료실 휴관');
    expect(todayStatus(l, info, at('2026-12-22'))?.state).toBe('open');
    // 확인 안 한 달은 정기 요일
    expect(todayStatus(l, info, at('2027-01-04'))?.state).toBe('closed');
  });
  it('임시 휴관', () => {
    const l = applyInfo(lib('anyang-seoksu'), { temp: '공사로 임시 휴관' });
    expect(todayStatus(l, undefined, at('2027-01-05'))).toMatchObject({ state: 'closed', label: '임시 휴관' });
    // 홈페이지에서 임시휴관 표시가 사라지면 config 의 임시휴관도 끈다
    expect(applyInfo(lib('anyang-pyeongchon'), { temp: null }).temporaryClosure).toBeNull();
  });
  it('운영 시간을 모르면 배지 없음 (스마트도서관)', () => {
    expect(todayStatus(lib('anyang-beomgye-smart'), undefined, at('2027-01-05'))).toBeNull();
  });
  it('새달 달력이 아직 없으면 1월 1일은 법정공휴일로 휴관 (달력이 있으면 달력대로)', () => {
    const dec = { months: ['2026-12'], off: [] as never };
    for (const id of ['anyang-hogye', 'uiwang-poil']) {
      expect(todayStatus(lib(id), dec, at('2027-01-01', '10:00'))).toMatchObject({ state: 'closed', detail: '법정공휴일' });
      expect(todayStatus(lib(id), dec, at('2027-01-02', '10:00'))?.state).toBe('open');
      expect(todayStatus(lib(id), { months: ['2027-01'], off: [] }, at('2027-01-01', '10:00'))?.state).toBe('open');
    }
    // 일요일인 공휴일은 연다 (휴관 안내: 일요일 제외)
    expect(todayStatus(lib('anyang-hogye'), dec, at('2027-08-15', '10:00'))?.state).toBe('open');
    // 공휴일에 여는지 모르는 곳은 영업중이라고 하지 않는다
    expect(todayStatus(lib('anyang-small-56'), undefined, at('2027-01-01', '10:30'))).toBeNull();
    const doc: LibInfoDoc = { at: '2026-12-31T00:00:00Z', libs: { 'anyang-hogye': dec }, notices: [] };
    expect(closureNotices(['anyang-hogye'], [lib('anyang-hogye')], doc, '2026-12-31')[0]!.title).toBe('호계도서관 1/1(금) 휴관');
    const have = [{ libraryId: 'anyang-hogye', state: 'available' as const }];
    expect(walkInGuide(have, [], at('2027-01-01')).detail).toContain('오늘 휴관');
    expect(walkInGuide(have, [], at('2027-01-05')).detail).toContain('오늘 열어요');
  });
  it('작은도서관은 운영 시간에 적힌 요일에만 연다', () => {
    const days = (t: string) => openWeekdays(t)?.map((v, i) => (v ? '일월화수목금토'[i] : '')).join('');
    expect(days('월~금 10:00~16:00 (넷째 주 수요일 12~14시 휴관)')).toBe('월화수목금');
    expect(days('월,수~토 15:00~21:00, 일 10:00~18:00')).toBe('일월수목금토');
    expect(days('화~일 10:00~17:00')).toBe('일화수목금토');
    expect(days('평일 10:00~19:00, 주말 10:00~18:00')).toBe('일월화수목금토');
    expect(openWeekdays('10:00~18:00')).toBeNull();
    const l = lib('anyang-small-56'); // 귀인동: 월~금
    expect(todayStatus(l, undefined, at('2027-01-08', '11:00'))?.state).toBe('open');
    expect(todayStatus(l, undefined, at('2027-01-09', '11:00'))).toMatchObject({ state: 'closed', label: '휴관' });
    expect(todayStatus(l, undefined, at('2027-01-10', '11:00'))?.state).toBe('closed');
    // 토요일 시각이 따로 적혀 있는데 못 읽으면 평일 시각으로 말하지 않는다
    expect(todayStatus({ ...l, hours: '월~금 10:00~19:00, 토 10:00~14:30' }, undefined, at('2027-01-09', '16:00'))).toBeNull();
  });
  it('휴관 요일이 바뀌면 원문도 바꾼다', () => {
    const l = applyInfo(lib('anyang-seoksu'), { days: ['화'] });
    expect(l.closedDays).toEqual(['화']);
    expect(l.closedText).toBe('매주 화요일');
    expect(applyInfo(lib('anyang-seoksu'), { days: ['월'] }).closedText).toContain('법정공휴일');
  });
});

describe('휴관 알림·길찾기', () => {
  const doc: LibInfoDoc = { at: '2026-12-22T00:00:00Z', libs: { 'anyang-seoksu': { months: ['2026-12'], off: [['2026-12-25', '기독탄신일'], ['2026-12-28', '정기휴관일']] } }, notices: [] };
  it('정기 요일이 아닌 휴관만 3일 전부터, 같은 열쇠는 한 번', () => {
    const libs = [lib('anyang-seoksu'), lib('anyang-manan')];
    expect(closureNotices(['anyang-seoksu'], libs, doc, '2026-12-20')).toEqual([]);
    const n = closureNotices(['anyang-seoksu'], libs, doc, '2026-12-23');
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ key: 'libclosed:anyang-seoksu:2026-12-25', title: '석수도서관 12/25(금) 휴관', target: 'libinfo:anyang-seoksu' });
    expect(n[0]!.text).toContain('기독탄신일');
    expect(closuresAhead(lib('anyang-seoksu'), doc.libs['anyang-seoksu'], '2026-12-23', 7).map((c) => c.date)).toEqual(['2026-12-25', '2026-12-28']);
  });
  it('임시 휴관 중인 내 도서관', () => {
    const libs = [applyInfo(lib('anyang-seoksu'), { temp: '임시 휴관' })];
    expect(closureNotices(['anyang-seoksu'], libs, doc, '2026-12-23')[0]!.title).toBe('석수도서관 임시 휴관');
  });
  it('지도 앱: 앱은 geo:, 웹은 카카오맵', () => {
    expect(mapLink(lib('uiwang-naeson'), { geo: [37.38766, 126.98205] }, true)).toMatch(/^geo:37.38766,126.98205\?q=/);
    expect(mapLink(lib('anyang-seoksu'), undefined, true)).toBe(`geo:0,0?q=${encodeURIComponent('안양시 만안구 양화로217번길 34')}`);
    expect(mapLink(lib('anyang-seoksu'), undefined, false)).toMatch(/^https:\/\/map\.kakao\.com\//);
  });
});

describe('자동 갱신 (cron)', () => {
  const memKv = (init?: LibInfoState): KvLike & { data: Map<string, string>; puts: number } => {
    const data = new Map<string, string>(init ? [[LIBINFO_KEY, JSON.stringify(init)]] : []);
    const kv = {
      data,
      puts: 0,
      async get(k: string) {
        return data.get(k) ?? null;
      },
      async put(k: string, v: string) {
        kv.puts++;
        data.set(k, v);
      },
    };
    return kv;
  };
  const pages = (url: string) => {
    if (url.includes('/intro/index.do')) return fx('anyang-index');
    if (url.includes('30019/calendar.do')) return fx('anyang-calendar');
    if (url.includes('smallLibraryMap')) return fx('uiwang-small-map');
    if (url.includes('libraryMap')) return fx('uiwang-map');
    if (url.includes('30065/calendar.do')) return fx('uiwang-small-calendar');
    if (url.includes('calendar.do')) return fx('uiwang-calendar');
    if (url.includes('uwlib') && url.includes('bbsPostList')) return fx('uiwang-notices');
    if (url.includes('bbsPostList')) return fx('anyang-notices');
    return 'nope';
  };
  const fetched: string[] = [];
  const fakeFetch = async (url: string) => {
    fetched.push(url);
    return new Response(pages(url));
  };

  it('한 번에 budget 개만, 하루 한 번 (한국 4시 넘어서)', async () => {
    const kv = memKv();
    const now = new Date('2026-12-19T01:00:00Z'); // 한국 10시
    let runs = 0;
    for (; runs < 30; runs++) {
      const r = await refreshLibInfo(kv, { now, fetchFn: fakeFetch, budget: 4 });
      if (!r.changed) break;
      expect(r.ran.length + r.failed.length).toBeLessThanOrEqual(4);
    }
    // 첫날 전부 하고 나면 같은 날은 아무것도 안 함
    const total = fetched.length;
    expect(total).toBeGreaterThan(20);
    expect(total).toBeLessThanOrEqual(47); // 15일 넘어 다음 달 달력까지 (날마다는 이번 달만)
    expect(new Set(fetched).size).toBe(total);
    expect((await refreshLibInfo(kv, { now: new Date('2026-12-19T09:00:00Z'), fetchFn: fakeFetch })).changed).toBe(false);
    // 다음 날 한국 3시엔 아직, 4시 넘어서 달력부터
    expect((await refreshLibInfo(kv, { now: new Date('2026-12-19T18:30:00Z'), fetchFn: fakeFetch })).changed).toBe(false);
    const next = await refreshLibInfo(kv, { now: new Date('2026-12-19T19:30:00Z'), fetchFn: fakeFetch, budget: 50 });
    expect(next.ran.every((id) => /^cal:.*:2026-12$/.test(id) || id.endsWith('notices'))).toBe(true);
    expect(next.ran.length).toBe(9 + 5 + 7 + 2);

    const doc = serveDoc(JSON.parse(kv.data.get(LIBINFO_KEY)!), now);
    expect(doc.at).toBeTruthy();
    // 임시휴관 도서관은 달력을 안 봄, 안양 공공은 홈페이지 값
    expect(doc.libs['anyang-pyeongchon']?.temp).toContain('재개관');
    expect(doc.libs['anyang-pyeongchon']?.off).toBeUndefined();
    expect(doc.libs['anyang-seoksu']).toMatchObject({ days: ['월'], months: ['2026-12'], off: [['2026-12-21', '정기휴관일'], ['2026-12-25', '기독탄신일'], ['2026-12-28', '정기휴관일', 1]] });
    expect(doc.libs['uiwang-naeson']?.geo).toEqual([37.38766, 126.98205]);
    expect(doc.libs['uiwang-bugok']?.hours).toBe('화, 수, 목, 금, 토 (09:00~18:00)');
    expect(doc.notices.some((n) => n.city === 'uiwang' && n.url.startsWith('https://www.uwlib.or.kr/'))).toBe(true);
    // 응답에 내부 기록(jobs)은 안 나감
    expect(JSON.stringify(doc)).not.toContain('jobs');
  }, 20_000);

  it('실패하면 1시간 뒤 다시', async () => {
    const kv = memKv();
    const now = new Date('2026-12-19T01:00:00Z');
    const r = await refreshLibInfo(kv, { now, fetchFn: async () => new Response('x', { status: 500 }), budget: 2 });
    expect(r.failed).toHaveLength(2);
    const st = JSON.parse(kv.data.get(LIBINFO_KEY)!) as LibInfoState;
    const job = { id: r.failed[0]![0], kind: 'info' as const, url: '', apply() {} };
    expect(isDue(job, st.jobs[job.id], new Date(now.getTime() + 30 * 60e3))).toBe(false);
    expect(isDue(job, st.jobs[job.id], new Date(now.getTime() + 61 * 60e3))).toBe(true);
  });

  it('한국 시각', () => {
    expect(kst(new Date('2026-12-31T16:00:00Z'))).toMatchObject({ date: '2027-01-01', month: '2027-01', hour: 1 });
    expect(serveDoc(emptyState())).toEqual({ at: null, libs: {}, notices: [] });
  });
});

describe('/api/libinfo', () => {
  it('KV 값을 줄여서, gzip 으로', async () => {
    const state: LibInfoState = { ...emptyState(), at: '2026-12-19T01:00:00Z', libs: { 'anyang-seoksu': { base: { days: ['월'] }, cal: { '2099-01': [{ date: '2099-01-05', note: '정기휴관일', room: false }] } } } };
    const env = { LIBINFO: { get: async () => JSON.stringify(state), put: async () => {} } } as never;
    const res = await createApp().request('/api/libinfo', { headers: { 'Accept-Encoding': 'gzip' } }, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(res.headers.get('cache-control')).toContain('max-age');
    const body = (await new Response(res.body!.pipeThrough(new DecompressionStream('gzip'))).json()) as LibInfoDoc;
    expect(body.libs['anyang-seoksu']).toEqual({ days: ['월'], months: ['2099-01'], off: [['2099-01-05', '정기휴관일']] });
  });
  it('Workers 는 직접 줄이지 않는다 (Cloudflare 가 손님에 맞춰 줄임)', async () => {
    const res = await createApp({ gzip: false }).request('/api/config', { headers: { 'Accept-Encoding': 'gzip' } }, { MOCK: '1' } as never);
    expect(res.headers.get('content-encoding')).toBeNull();
  });
  it('저장된 값이 없으면 빈 문서', async () => {
    const res = await createApp().request('/api/libinfo', {}, {} as never);
    expect(await res.json()).toEqual({ at: null, libs: {}, notices: [] });
  });
  it('/api/config 도서관은 빈 칸을 뺀다', async () => {
    const res = await createApp().request('/api/config', {}, { MOCK: '1' } as never);
    const body = (await res.json()) as { libraries: Array<Record<string, unknown>> };
    expect(body.libraries.some((l) => 'siteName' in l || Object.values(l).includes(null))).toBe(false);
  });
});

describe('임시 휴관 글 중복 없애기', async () => {
  const { closureReason, statusDetail } = await import('../web/src/libinfo-ui.ts');
  it('이유·기간만', () => {
    expect(closureReason('임시휴관(임시자료실 운영 종료), 2027년 재개관 예정')).toBe('임시자료실 운영 종료, 2027년 재개관 예정');
    expect(closureReason('임시 휴관')).toBe('');
    expect(closureReason('리모델링 공사로 임시 휴관')).toBe('리모델링 공사로');
  });
  it('배지와 같은 말은 안 붙임, 임시 휴관이면 이유', () => {
    const base = lib('anyang-bisan');
    expect(statusDetail({ state: 'closed', label: '임시 휴관', detail: '임시 휴관' }, { ...base, temporaryClosure: { from: null, until: null, note: '임시 휴관' } })).toBe('');
    expect(statusDetail({ state: 'closed', label: '임시 휴관', detail: 'x' }, { ...base, temporaryClosure: { from: null, until: '2027', note: '임시휴관(임시자료실 운영 종료), 2027년 재개관 예정' } })).toBe('임시자료실 운영 종료, 2027년 재개관 예정');
    expect(statusDetail({ state: 'open', label: '영업중', detail: '21:00까지' }, base)).toBe('21:00까지');
  });
});
