// 폰(APK)에서 안양시 도서관 홈페이지와 직접 주고받는 부분. 우리 서버는 거치지 않는다.
// - 로그인: 앱 안 브라우저(InAppBrowser)로 도서관 로그인 화면을 연다. 아이디·비밀번호는 사용자가 그 화면에 직접 넣고,
//   앱은 비밀번호를 보지도 저장하지도 않는다. 로그인 뒤 남는 세션 쿠키만 계정별로 폰에 보관한다.
// - 계정 바꾸기: 앱의 쿠키를 모두 지우고 그 계정의 세션 쿠키를 다시 심는다 (SessionCookies 플러그인, android/…/SessionCookiesPlugin.java)
// - 계정별 세션 쿠키는 localStorage 가 아니라 안드로이드 키스토어로 암호화한 보관함(vault)에 둔다
// - 요청: CapacitorHttp(네이티브 HTTP). 앱 브라우저와 같은 쿠키 저장소를 쓴다. 요청 사이 0.8초 쉰다.
// 웹 브라우저에서는 이 기능을 못 쓴다(다른 사이트 쿠키를 못 다룸) → 홈페이지를 열어 주는 방식 그대로.
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { describePage, diagnosticText, type PageShape } from '../../src/sources/diagnose.ts';
import { text } from '../../src/sources/html.ts';
import { DefaultAndroidWebViewOptions, DefaultWebViewOptions, InAppBrowser } from '@capacitor/inappbrowser';
import { keepUnreadable, type LibraryAccount, type MyLibraryStatus } from '../../src/core/account.ts';
import {
  ANYANG_HOST,
  ANYANG_MYPAGE,
  RESERVATION_URL,
  interloanPopupUrl,
  alerts,
  describeForm,
  formStructureText,
  firstOfEachName,
  isLoginRequired,
  listReadable,
  loginEvidence,
  maskNames,
  maskValue,
  parseApplyForm,
  pickupPlan,
  parseApplyResult,
  parseInterloans,
  type InterloanItem,
  parseLoans,
  parseLoanHistory,
  parseMemberState,
  type PastLoan,
  parseReservations,
  type ApplyResult,
} from '../../src/sources/anyang-mypage.ts';
import { ACTION_NAMES, buildAction, isAnyangUrl, parseActionResult, rowActions, scriptActions, type ActionKind, type ActionRequest } from '../../src/sources/anyang-actions.ts';
import {
  UW_HOST,
  UW_PAGES,
  UW_RESERVE_URL,
  UW_RESERVE_URL2,
  UW_ACTION_PAGES,
  buildUwAction,
  collectionForm,
  collectionLoggedOut,
  isUiwangUrl,
  parseUiwangCollection,
  parseUwForm,
  parseUwResult,
  popupBlock,
  reserveCopy,
  unmannedCopy,
  unmannedPopupUrl,
  uwLoginUrl,
  type UwRef,
  type UwRow,
} from '../../src/sources/uiwang-loan.ts';

import { matchesBook, parseUiwangSearch, uiwangSearchUrl } from '../../src/sources/uiwang.ts';
import { libraryBySiteName, localStamp } from '../../src/core/libraries.ts';
import { memberCardStructure, parseMemberCard } from '../../src/sources/membercard.ts';
import { classifyLoginFailure, isLibraryHost, isReject, LOGIN_RULE, MAX_REJECTS, oldGuess, transientAlert, loginProblemText, shouldAutoRelogin, passwordChangePage, passwordNoticeOnSuccess, vaultKeys, type LoginProblem } from '../../src/core/login-failure.ts';
import { withAccountLease } from './account-lease.ts';

export type Site = 'anyang' | 'uiwang';
export const siteOf = (a: Pick<LibraryAccount, 'site'> | null | undefined): Site => (a?.site === 'uiwang' ? 'uiwang' : 'anyang');

export const isNative = () => Capacitor.isNativePlatform();

/** 네이티브 HTTP 한 번 (앱: CapacitorHttp, 백그라운드 자동 신청: 자바 쪽 AutoHost) */
type NativeRequest = (o: { url: string; method: 'GET' | 'POST'; headers: Record<string, string>; data?: Record<string, string> }) => Promise<{ status: number; url: string; body: string }>;
/**
 * 의왕 서버는 이동할 주소를 http:// 로 준다. 폰의 HTTP 는 https → http 이동을 따라가지 않아 302 와 빈 화면만 남는다
 * → 같은 주소를 https 로 이어서 연다 (도서관 주소만, 브라우저처럼 GET 으로). 이을 것이 없으면 null
 */
export function secureRedirect(status: number, location: string | null | undefined, current: string): string | null {
  if (status < 300 || status >= 400 || status === 304 || !location) return null;
  const next = new URL(location, current);
  if (next.protocol === 'http:') next.protocol = 'https:';
  return isLibraryHost(next.href) ? uwCanonical(next.href) : null;
}
/** 의왕 세션 쿠키는 www 에만 있다: www 없는 주소도 www 로 */
const uwCanonical = (url: string) => url.replace(/^https:\/\/uwlib\.or\.kr(?=[/?#]|$)/, UW_HOST);
let nativeRequest: NativeRequest = async (o) => {
  let req: Parameters<NativeRequest>[0] = o;
  for (let hop = 0; ; hop++) {
    const r = await CapacitorHttp.request({ ...req, responseType: 'text', connectTimeout: 15000, readTimeout: 20000 });
    const url = r.url ?? req.url;
    const location = Object.entries(r.headers ?? {}).find(([k]) => k.toLowerCase() === 'location')?.[1];
    const next = hop < 5 ? secureRedirect(r.status, location, url) : null;
    if (!next) return { status: r.status, url, body: typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? '') };
    const { 'Content-Type': _, ...headers } = req.headers;
    req = { url: next, method: 'GET', headers };
  }
};

/** 백그라운드 자동 신청(화면 없는 WebView)에서 플러그인 대신 쓸 것을 끼운다 */
export function useHost(h: { request: NativeRequest; cookies: SessionCookiesPlugin; login: AutoLoginPlugin['login'] }) {
  nativeRequest = h.request;
  SessionCookies = h.cookies;
  AutoLogin = { login: h.login };
}

interface SessionCookiesPlugin {
  get(o: { url: string }): Promise<{ cookie: string }>;
  set(o: { url: string; cookies: string[] }): Promise<void>;
  clear(): Promise<void>;
  vaultSet(o: { key: string; value: string }): Promise<void>;
  vaultGet(o: { key: string }): Promise<{ value: string | null }>;
  vaultRemove(o: { key: string }): Promise<void>;
}
let SessionCookies: SessionCookiesPlugin = registerPlugin<SessionCookiesPlugin>('SessionCookies');

/** 세션 쿠키를 보관할 도메인: 도서관 + 안양시 통합로그인(SSO) */
// newsso: 안양시 통합로그인 세션. 이게 살아 있으면 도서관 세션이 끊겨도 비밀번호 없이 다시 들어간다.
// 이 쿠키는 Path=/sso 라 / 주소로 읽으면 안 보인다 (전에는 한 번도 보관되지 않았다) → /sso/ 로 읽고 심는다
const COOKIE_URLS = [ANYANG_HOST, 'https://www.anyang.go.kr', 'https://newsso.anyang.go.kr/sso/'];
/** 의왕시 도서관: 자체 회원 로그인 (www.uwlib.or.kr 세션 하나) */
const UW_COOKIE_URLS = [UW_HOST];
const cookieUrls = (site: Site) => (site === 'uiwang' ? UW_COOKIE_URLS : COOKIE_URLS);
const libHost = (site: Site) => (site === 'uiwang' ? UW_HOST : ANYANG_HOST);
/** 로그인 화면 주소 (로그인 뒤 내 정보로 돌아옴) */
const loginStart = (site: Site) => (site === 'uiwang' ? uwLoginUrl() : `${ANYANG_MYPAGE.login}?returnUrl=${encodeURIComponent(btoa(new URL(ANYANG_MYPAGE.myInfo).pathname))}`);

/** 마지막으로 '로그인 풀림'으로 본 이유 (진단용, 값 없음) */
let lastExpiry: { at: string; step: string; path: string; why: string } | null = null;

let activeId: string | null = null;
let lastRequest = 0;

// ---------- 로그인하는 동안은 혼자 ----------
// 쿠키 저장소가 하나라, 로그인하는 사이 같은 계정의 다른 일(새로고침 중에 신청 화면 준비 등)이 쿠키를 지우고 심거나
// 손님 쿠키를 받아 오면 막 된 로그인이 사라진다 → 로그인·앱 안 브라우저가 끝날 때까지 다른 요청은 기다린다.
let busy: Promise<void> | null = null;
const flying = new Set<Promise<unknown>>();
const idle = async () => {
  while (busy) await busy;
};
async function alone<T>(fn: () => Promise<T>): Promise<T> {
  // 확인과 잡기 사이에 다른 일이 끼지 않게 여기서 바로 본다
  while (busy) await busy;
  let done = () => {};
  busy = new Promise<void>((r) => (done = r));
  try {
    // 이미 보낸 요청의 늦은 응답이 쿠키를 바꾸지 않게 먼저 끝나기를 기다린다
    await Promise.allSettled([...flying]);
    return await fn();
  } finally {
    busy = null;
    done();
  }
}

async function politeGap() {
  const wait = lastRequest + 800 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequest = Date.now();
}

export interface LibResponse {
  status: number;
  url: string;
  body: string;
}

// 최근 응답의 구조(값 없음)만 기억해 둔다 → "문제 내용 복사"
const recentPages: PageShape[] = [];

/** 로그인 세션 상태 (쿠키 이름·도메인만, 값 없음) */
async function sessionInfo(accountId: string | null): Promise<string> {
  const names = (list: string[]) => list.map((c) => c.split('=')[0]!.trim()).filter(Boolean).join(',') || '-';
  const lines: string[] = [`활성 계정 일치: ${accountId ? activeId === accountId : '-'}`];
  for (const url of [...COOKIE_URLS, ...UW_COOKIE_URLS]) {
    const { cookie } = await SessionCookies.get({ url });
    lines.push(`지금 쿠키 ${new URL(url).host}: ${names(cookie ? cookie.split(/;\s*/) : [])}`);
  }
  if (accountId) {
    const { value } = await SessionCookies.vaultGet({ key: vaultKey(accountId) });
    const saved = value ? (JSON.parse(value) as Record<string, string[]>) : null;
    lines.push(saved ? `보관함: ${Object.entries(saved).map(([u, l]) => `${new URL(u).host}=${names(l)}`).join(' / ')}` : '보관함: 없음');
  }
  lines.push(`마지막 풀림 판정: ${lastExpiry ? `${localStamp(lastExpiry.at).slice(0, 16)} ${lastExpiry.step} ${lastExpiry.path} (${lastExpiry.why})` : '없음'}`);
  lines.push(`재로그인 기록: ${reloginStats()}`);
  lines.push(`브라우저: ${navigator.userAgent.replace(/\d+\.\d+[\d.]*/g, (m) => m.split('.')[0]!)}`);
  return lines.join('\n');
}

/** 문제 내용 복사용 글: 최근 요청들의 화면 구조 + 신청 팝업 폼 구조 + 로그인 세션 상태(값 없음) + 앱 버전 */
export async function diagnosticReport(problem: string, appVersion: string | null, accountId: string | null = activeId): Promise<string> {
  const session = isNative() ? await sessionInfo(accountId).catch(() => '세션 정보를 읽지 못함') : '';
  const forms = Object.values(lastForms);
  return `${diagnosticText({ appVersion, when: localStamp(new Date().toISOString()).slice(0, 16), problem, pages: recentPages.slice(-6) })}\n[단계 기록]\n${flowText()}${forms.length ? `\n${forms.join('\n\n')}` : ''}${session ? `\n[로그인 세션]\n${session}` : ''}`;
}

// ---------- 단계 기록 ('문제 내용 복사'에 늘 들어간다) ----------
// 로그인·신청이 어느 단계에서 왜 멈췄는지: 단계 이름·시각·판정 이유·화면 종류만. 아이디·비밀번호·쿠키·이름·번호·책 제목은 넣지 않는다.
const FLOW_KEY = 'll:v1:flow-log';
interface FlowEntry {
  at: string;
  step: string;
  why: string;
}
const flowEntries = () => JSON.parse(localStorage.getItem(FLOW_KEY) ?? '[]') as FlowEntry[];
export function flow(step: string, why: string) {
  const clean = maskNames(why).replace(/\d{1,3}(\.\d{1,3}){3}|[\w.+-]+@[\w-]+\.[\w.]+|\b[A-Z]{1,4}\d{4,}\b/g, '(가림)').slice(0, 220);
  localStorage.setItem(FLOW_KEY, JSON.stringify([...flowEntries(), { at: new Date().toISOString(), step, why: clean }].slice(-60)));
}
export const flowText = () => flowEntries().slice(-40).map((f) => `${localStamp(f.at).slice(5, 19)} ${f.step}: ${f.why}`).join('\n') || '(없음)';

// ---------- 디버그 기록 (설정에서 켰을 때만 이 폰에 남김, 끄면 지움) ----------
// 비밀번호·쿠키 값·회원번호·사람 이름은 넣지 않는다. 도서관 이름·코드, 책 정보, 주소 경로, 응답 코드·길이, 사이트 문구는 그대로.
const DEBUG_KEY = 'll:v1:debug-log';
const FORMS_KEY = 'll:v1:debug-forms';
export interface DebugEntry {
  at: string;
  step: string;
  path: string;
  status: number | null;
  kind: string;
  length: number;
  messages: string[];
  /** 앱이 내린 판단 (예: 로그인 풀림, 수령처 못 맞춤 → 홈페이지 화면으로) */
  decision?: string;
}
let debugOn = false;
export function setDebug(on: boolean) {
  debugOn = on;
  if (!on) {
    localStorage.removeItem(DEBUG_KEY);
    localStorage.removeItem(FORMS_KEY);
  }
}
export const debugEntries = (): DebugEntry[] => JSON.parse(localStorage.getItem(DEBUG_KEY) ?? '[]') as DebugEntry[];
export const debugForms = (): Record<string, string> => JSON.parse(localStorage.getItem(FORMS_KEY) ?? '{}') as Record<string, string>;
export function debugNote(e: Omit<DebugEntry, 'at'>) {
  if (!debugOn) return;
  const list = [...debugEntries(), { ...e, at: new Date().toISOString() }].slice(-50);
  localStorage.setItem(DEBUG_KEY, JSON.stringify(list));
}
/** 마지막 기록에 앱의 판단을 붙인다 */
export function debugDecision(text: string) {
  if (!debugOn) return;
  const list = debugEntries();
  const t = maskNames(text);
  const last = list[list.length - 1];
  // 마지막 기록이 1분 안이면 거기에 붙이고, 아니면 판단만 따로 한 줄
  if (last && Date.now() - Date.parse(last.at) < 60_000) last.decision = last.decision ? `${last.decision} / ${t}` : t;
  else list.push({ at: new Date().toISOString(), step: '판단', path: '', status: null, kind: 'note', length: 0, messages: [], decision: t });
  while (list.length > 50) list.shift();
  localStorage.setItem(DEBUG_KEY, JSON.stringify(list));
}
const lastForms: Record<string, string> = {};
function keepForm(step: string, html: string) {
  keepText(step, formStructureText(step, describeForm(html)));
}
function keepText(step: string, t: string) {
  lastForms[step] = t;
  if (debugOn) localStorage.setItem(FORMS_KEY, JSON.stringify({ ...debugForms(), [step]: t }));
}
/** 주소 → 경로 + 쿼리(회원 정보 칸 값은 가림) */
function safePath(url: string): string {
  try {
    const u = new URL(url);
    const q = [...u.searchParams.entries()].map(([k, v]) => `${k}=${maskValue(k, v)}`).join('&');
    return `${u.host}${u.pathname}${q ? `?${q}` : ''}`;
  } catch {
    return url.slice(0, 80);
  }
}
const STEP_NAMES: Record<string, string> = { membercard: '회원증(나의정보)', 'apply-popup': '신청팝업', 'apply-submit': '신청전송', reservation: '예약전송', 'action-page': '내서재 버튼 화면', 'action-send': '내서재 버튼 전송' };
const stepName = (s: string) => STEP_NAMES[s] ?? (s.startsWith('mypage:') ? `세션확인·내서재(${s.slice(7).replace(/\.do$/, '')})` : s);

/** 도서관 서버가 오류 화면을 주면 '로그인 풀림'으로 보지 않고 사이트 문제로 멈춘다 (비밀번호를 괜히 다시 보내지 않게) */
function siteUp(r: LibResponse): LibResponse {
  if (r.status < 400) return r;
  debugDecision(`도서관 서버 오류 ${r.status} (로그인 문제 아님)`);
  throw new Error(`도서관 홈페이지에 문제가 있어요 (HTTP ${r.status})`);
}

/** structureOnly: 디버그 기록에 응답 문구를 남기지 않는다 (안양 대출예약 결과: 구조만, anyang-reserve-client.ts) */
export async function http(url: string, opts: { method?: 'GET' | 'POST'; data?: Record<string, string>; referer?: string; ajax?: boolean; step?: string; structureOnly?: boolean } = {}): Promise<LibResponse> {
  await politeGap();
  url = uwCanonical(url);
  // 앱 안 브라우저(로그인한 곳)와 같은 브라우저 이름으로 보낸다. 세션을 브라우저 이름에 묶는 사이트가 있다
  const headers: Record<string, string> = { 'Accept-Language': 'ko-KR,ko;q=0.9', 'User-Agent': navigator.userAgent };
  if (opts.referer) headers.Referer = opts.referer;
  if (opts.ajax) headers['X-Requested-With'] = 'XMLHttpRequest';
  if (opts.method === 'POST') headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
  const step = opts.step ?? 'page';
  const shelf = step.startsWith('mypage:');
  let r;
  while (busy) await busy;
  const sent = nativeRequest({ url, method: opts.method ?? 'GET', headers, data: opts.data });
  flying.add(sent);
  try {
    r = await sent;
  } catch (e) {
    if (!shelf || debugOn) flow(stepName(step), `요청 실패 (${(e as Error).name || '오류'})`);
    debugNote({ step: stepName(step), path: safePath(url), status: null, kind: 'error', length: 0, messages: shelf ? [] : [(e as Error).message] });
    throw e;
  } finally {
    flying.delete(sent);
  }
  const body = r.body;
  if (shelf) return { status: r.status, url: r.url ?? url, body };
  const shape = describePage(step, r.url ?? url, r.status, body);
  if (opts.structureOnly) shape.messages = [];
  recentPages.push(shape);
  if (recentPages.length > 12) recentPages.shift();
  if (step === 'apply-popup' || debugOn) keepForm(stepName(step), body);
  let msgs = alerts(body).map(maskNames);
  if (shape.kind === 'json') msgs = shape.messages;
  else if (shape.kind === 'text' || (shape.kind === 'html' && body.length < 600 && !msgs.length)) msgs = [maskNames(text(body)).slice(0, 160)];
  if (opts.structureOnly) msgs = [];
  debugNote({ step: stepName(step), path: safePath(r.url ?? url), status: r.status, kind: shape.kind, length: body.length, messages: msgs.slice(0, 5) });
  return { status: r.status, url: r.url ?? url, body };
}

/** 지금 앱 쿠키 → 계정에 보관할 값 */
async function captureCookies(site: Site = 'anyang'): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const url of cookieUrls(site)) {
    const { cookie } = await SessionCookies.get({ url });
    out[url] = cookie ? cookie.split(/;\s*/).filter(Boolean) : [];
  }
  return out;
}

const vaultKey = (accountId: string) => vaultKeys(accountId).cookies;

async function saveSession(accountId: string, cookies: Record<string, string[]>) {
  await SessionCookies.vaultSet({ key: vaultKey(accountId), value: JSON.stringify(cookies) });
}

/** 계정의 보관된 세션을 지운다 (계정 삭제·세션 만료) */
export async function forgetSession(accountId: string) {
  await SessionCookies.vaultRemove({ key: vaultKey(accountId) });
  if (activeId === accountId) {
    await SessionCookies.clear();
    activeId = null;
  }
}

/** 앱이 다시 앞으로 올 때: 백그라운드 작업이 쿠키를 바꿨을 수 있으니 다음 요청 때 계정 쿠키를 다시 심는다 */
export function resetActive() {
  activeId = null;
}

/** 계정의 세션을 앱 쿠키로 올린다 (다른 계정 쿠키는 지움). 로그인하는 중이면 끝나기를 기다린다 */
export async function activate(account: LibraryAccount, force = false) {
  await idle();
  if (!force && activeId === account.id) return;
  await alone(async () => {
    // 기다리는 사이 다른 일이 이미 올렸으면 그대로
    if (force || activeId !== account.id) await plant(account);
  });
}

async function plant(account: LibraryAccount) {
  await SessionCookies.clear();
  const { value } = await SessionCookies.vaultGet({ key: vaultKey(account.id) });
  const cookies = value ? (JSON.parse(value) as Record<string, string[]>) : {};
  const planted: string[] = [];
  for (const [url, list] of Object.entries(cookies)) {
    const once = firstOfEachName(list);
    if (once.length) await SessionCookies.set({ url, cookies: once });
    planted.push(`${new URL(url).host}: ${once.map((c) => c.split('=')[0]).join(', ') || '없음'}`);
  }
  activeId = account.id;
  debugNote({ step: '쿠키 심음', path: '(이름·도메인만)', status: null, kind: 'cookie', length: 0, messages: planted.length ? planted : ['보관된 세션 없음'] });
}

/** 지금 앱 쿠키에 도서관 세션이 있는지 (값은 보지 않음) */
async function hasLibSession(site: Site = 'anyang'): Promise<boolean> {
  const { cookie } = await SessionCookies.get({ url: libHost(site) });
  return /(^|;\s*)JSESSIONID=/.test(cookie ?? '');
}

/**
 * 앱 안 브라우저 옵션. 플러그인 기본값은 열 때마다 캐시·'세션 쿠키'를 지운다(clearSessionCache).
 * 우리가 심은 로그인 쿠키는 세션 쿠키라 그대로 두면 열자마자 로그인이 풀린다.
 */
const WEBVIEW_OPTIONS = {
  ...DefaultWebViewOptions,
  clearCache: false,
  clearSessionCache: false,
  showURL: true,
  closeButtonText: '닫기',
  android: { ...DefaultAndroidWebViewOptions, isIsolated: false, hardwareBack: true },
};

/**
 * 도서관 로그인 화면을 앱 안에서 연다. 로그인을 마치면(내 정보 화면이 열리면) 자동으로 닫히고,
 * 사용자가 닫아도 된다. 닫힌 뒤 세션 쿠키를 읽어 돌려준다. 로그인됐는지는 checkSession 으로 확인.
 */
export function loginInApp(accountId: string, site: Site = 'anyang', startUrl?: string): Promise<void> {
  return withAccountLease(accountId, () => alone(() => loginInAppNow(accountId, site, startUrl)));
}

async function loginInAppNow(accountId: string, site: Site, startUrl?: string): Promise<void> {
  await SessionCookies.clear();
  activeId = null;
  const host = libHost(site);
  const done = new Promise<void>((resolve) => {
    void InAppBrowser.addListener('browserClosed', () => resolve());
    void InAppBrowser.addListener('browserPageNavigationCompleted', (e) => {
      // 로그인 뒤 돌아온 내 정보 화면이면 닫는다
      if (e.url && e.url.startsWith(host) && e.url.includes('/mypage/myInfo.do')) void InAppBrowser.close();
    });
  });
  await InAppBrowser.openInWebView({
    url: startUrl && startUrl.startsWith(`${host}/`) ? startUrl : loginStart(site),
    // 앱과 같은 쿠키 저장소를 써야 로그인 세션을 이어받는다
    options: WEBVIEW_OPTIONS,
  });
  await done;
  InAppBrowser.removeAllListeners();
  if (await hasLibSession(site)) await saveSession(accountId, await captureCookies(site));
  activeId = accountId;
  // 사람이 직접 로그인했으니 비밀번호 문제 안내는 지운다 (내 서재 읽기로 한 번 더 확인)
  problems.set(accountId, null);
}

/** 로그인이 필요 없는 도서관 화면(의왕 등)을 앱 안 브라우저로 연다. 쿠키를 지우지 않는 같은 옵션 */
export async function openPlainInApp(url: string): Promise<void> {
  const closed = new Promise<void>((resolve) => void InAppBrowser.addListener('browserClosed', () => resolve()));
  await InAppBrowser.openInWebView({ url, options: WEBVIEW_OPTIONS });
  await closed;
  InAppBrowser.removeAllListeners();
  // 그 화면이 쿠키를 바꿨을 수 있다(손님 세션, 직접 로그인) → 다음 요청 때 계정 쿠키를 다시 심는다
  resetActive();
  debugNote({ step: '앱 안 화면', path: safePath(url), status: null, kind: 'inapp', length: 0, messages: ['닫음'] });
}

/** 상호대차 신청 팝업을 앱 안 브라우저로 연다 (팝업 구조를 못 읽을 때 사용자가 홈페이지 버튼으로 신청) */
export async function openPopupInApp(account: LibraryAccount, url: string) {
  await openInApp(account, url);
}

/** 로그인해야 보이는 화면: 내 서재, 신청 팝업 */
const NEEDS_LOGIN_PAGE = /\/mypage\/|ApplyPop\.do/;

/**
 * 도서관 화면을 앱 안 브라우저로 연다 (닫힐 때까지 기다림).
 * 열기 직전에 그 계정 쿠키를 심고, 열린 화면이 로그인 화면으로 넘어가면 닫고 자동 재로그인 뒤 한 번 다시 연다.
 */
async function openInAppNow(account: LibraryAccount, url: string, retried = false): Promise<void> {
  const site = siteOf(account);
  url = uwCanonical(url);
  if (!url.startsWith(`${libHost(site)}/`)) throw new Error(site === 'uiwang' ? '의왕시 도서관 주소만 열어요' : '안양시 도서관 주소만 열어요');
  // 로그인해야 보이는 화면은 열기 전에 로그인을 확인한다 ('로그인 후 이용' 알림창을 사용자가 닫지 않아도 되게)
  if (!retried && NEEDS_LOGIN_PAGE.test(url)) {
    try {
      await withSessionNow(account, () => checkSessionNow(account));
    } catch (e) {
      if (e instanceof SessionExpired) throw e;
      debugDecision('열기 전 로그인 확인을 못 함 → 그대로 연다');
    }
  }
  let bounced = false;
  await alone(async () => {
  await plant(account);
  if (!(await hasLibSession(site))) debugDecision('앱 안 화면 열기: 보관된 도서관 세션 쿠키 없음');
  const closed = new Promise<void>((resolve) => void InAppBrowser.addListener('browserClosed', () => resolve()));
  void InAppBrowser.addListener('browserPageNavigationCompleted', (e) => {
    if (bounced || !e.url) return;
    if (e.url.includes('/memberLogin.do') || e.url.includes('newsso.anyang.go.kr')) {
      bounced = true;
      debugDecision(`앱 안 화면이 로그인 화면으로 넘어감 (${safePath(e.url)})${retried ? '' : ' → 닫고 다시 로그인'}`);
      if (!retried) void InAppBrowser.close();
    }
  });
  await InAppBrowser.openInWebView({ url, options: WEBVIEW_OPTIONS });
  await closed;
  InAppBrowser.removeAllListeners();
  debugNote({ step: '앱 안 화면', path: safePath(url), status: null, kind: 'inapp', length: 0, messages: [bounced ? '로그인 화면으로 넘어감' : '닫음'] });
  // 로그인이 살아 있을 때만 바뀐 쿠키를 보관 (풀린 쿠키로 보관함을 덮지 않는다)
  if (!bounced && (await hasLibSession(site))) await saveSession(account.id, await captureCookies(site));
  });
  if (bounced && !retried) {
    const fail = await relogin(account);
    if (fail) throw expiredAfterRelogin(account, fail);
    return openInApp(account, url, true);
  }
}

export class SessionExpired extends Error {
  /** 자동 로그인을 해 봤는데 안 됐을 때 그 이유 */
  autoLoginFailed: string | null = null;
  /** 비밀번호 틀림·정기 변경·보안문자·잠금처럼 사람이 다시 로그인해야 하는 문제 (아니면 null) */
  loginProblem: LoginProblem | null = null;
  /** 비밀번호와 상관없는 실패 (인터넷·도서관 서버·응답 늦음): 나중에 앱이 다시 해 보면 된다 */
  siteTrouble = false;
  constructor() {
    super('도서관 로그인이 끊겼어요. 다시 로그인해 주세요.');
  }
}

// ---------- 자동 로그인 (계정별 선택) ----------
// 아이디·비밀번호는 네이티브 AutoLoginPlugin 이 안드로이드 키스토어로 암호화해 이 폰에만 둔다.
// JS 는 저장할 때 한 번 넘길 뿐 다시 꺼내지 못한다. 서버·진단 복사·내보내기에 들어가지 않는다.
interface AutoLoginPlugin {
  saveCredentials(o: { accountId: string; loginId: string; password: string }): Promise<void>;
  hasCredentials(o: { accountId: string }): Promise<{ saved: boolean }>;
  removeCredentials(o: { accountId: string }): Promise<void>;
  login(o: { accountId: string; startUrl: string }): Promise<{ ok: boolean; reason: string; message?: string; steps?: string; submitted?: boolean }>;
  savedLoginId(o: { accountId: string }): Promise<{ loginId: string | null; error?: string }>;
}
let AutoLogin: Pick<AutoLoginPlugin, 'login'> & Partial<AutoLoginPlugin> = registerPlugin<AutoLoginPlugin>('AutoLogin');

const AutoLoginFull = registerPlugin<AutoLoginPlugin>('AutoLogin');
export const saveAutoLogin = async (accountId: string, loginId: string, password: string) => {
  await AutoLoginFull.saveCredentials({ accountId, loginId, password });
  allowAutoLogin(accountId);
};
export const removeAutoLogin = async (accountId: string) => {
  allowAutoLogin(accountId);
  await AutoLoginFull.removeCredentials({ accountId });
};
export const hasAutoLogin = async (accountId: string) => (await AutoLoginFull.hasCredentials({ accountId })).saved;
/** 저장된 아이디 (비밀번호가 바뀌었을 때 로그인 칸 채우기). 이전 판 플러그인·못 읽으면 null */
export const savedLoginId = async (accountId: string): Promise<string | null> => {
  try {
    const { loginId, error } = await AutoLoginFull.savedLoginId({ accountId });
    if (error === 'vault_format' || error === 'vault_auth_tag') debugDecision(`저장된 로그인 정보 읽기: ${error}`);
    return loginId ?? null;
  } catch {
    return null;
  }
};

// ---------- 로그인 문제 (비밀번호 틀림·정기 변경·보안문자) ----------
// 계정별 마지막 결과를 기억한다. 화면(main.ts)·백그라운드(auto-entry.ts)가 읽어 그 계정에만 알림·배너를 띄운다.
const problems = new Map<string, LoginProblem | null>();
/** 마지막 자동 로그인으로 알게 된 그 계정의 로그인 문제를 꺼낸다 (없으면 null, 이번엔 로그인 안 했으면 undefined). 한 번 꺼내면 비운다 */
export function takeLoginProblem(accountId: string): LoginProblem | null | undefined {
  const v = problems.get(accountId);
  problems.delete(accountId);
  return v;
}

// ---------- 자동 로그인 멈춤 (계정 잠김 방지) ----------
// 도서관이 받아 주지 않은 횟수와 이유를 계정별로 이 폰에 남긴다 (값 없음). 앱 화면과 백그라운드가 같이 본다.
// 비밀번호를 새로 넣거나(saveAutoLogin) 로그인이 되면 지운다.
const STOP_KEY = 'll:v1:login-stops';
interface LoginStop {
  rejects: number;
  problem?: LoginProblem | null;
}
const loginStops = () => JSON.parse(localStorage.getItem(STOP_KEY) ?? '{}') as Record<string, LoginStop>;
function setLoginStop(accountId: string, stop: LoginStop | null) {
  const all = loginStops();
  if (!stop && !all[accountId]) return;
  if (stop) all[accountId] = stop;
  else delete all[accountId];
  localStorage.setItem(STOP_KEY, JSON.stringify(all));
}
/** 다시 자동 로그인을 해도 되게 (비밀번호를 새로 넣었거나 사람이 직접 로그인함) */
export const allowAutoLogin = (accountId: string) => {
  lastReason.delete(accountId);
  setLoginStop(accountId, null);
};
/** 앱이 스스로 로그인하기를 멈춘 이유 (사람이 비밀번호를 다시 넣어야 함). 멈추지 않았으면 null. 안양의 예전 '비밀번호 틀림'은 잘못 본 것일 수 있어 한 번 더 해 본다 */
export const loginStopOf = (account: Pick<LibraryAccount, 'id' | 'site'>): LoginProblem | null => {
  const p = loginStops()[account.id]?.problem ?? null;
  return p && oldGuess(p, siteOf(account)) ? null : p;
};

/** 자동 로그인 결과 → 문제 기억. 사람이 손대야 하면 그 문제를 돌려준다 */
function noteLoginResult(accountId: string, site: Site, r: { ok: boolean; reason: string; message?: string; submitted?: boolean }): LoginProblem | null {
  const at = new Date().toISOString();
  if (r.ok) {
    setLoginStop(accountId, null);
    // 로그인은 됐지만 '비밀번호를 바꿀 때가 됐어요' 안내가 떴으면 바꾸는 화면을 알려 준다 (로그인 상태는 그대로)
    const p: LoginProblem | null = passwordNoticeOnSuccess(r.message) ? { kind: 'password_change', at, url: passwordChangePage(site) } : null;
    problems.set(accountId, p);
    return null;
  }
  let kind = classifyLoginFailure(r.reason, r.message);
  const before = loginStops()[accountId]?.rejects ?? 0;
  const rejects = isReject(r.reason, r.submitted !== false) && !transientAlert(r.reason, r.message) ? before + 1 : before;
  if (!kind && rejects >= MAX_REJECTS && rejects > before) {
    // 이유를 모르는 거절이 이어짐 → 비밀번호를 다시 확인받는다
    debugDecision(`도서관이 로그인을 ${rejects}번 받아 주지 않음 → 자동 로그인 멈춤`);
    kind = 'password';
  }
  if (!kind) {
    // 횟수만 고친다: 먼저 적힌 멈춘 이유를 지우면 비밀번호가 틀린 계정이 다시 자동 로그인을 시도한다
    const old = loginStops()[accountId]?.problem;
    if (rejects) setLoginStop(accountId, { rejects, ...(old && { problem: old }) });
    return null;
  }
  const url = r.reason === 'password_change' ? passwordChangePage(site, r.message) : kind === 'password_change' ? passwordChangePage(site) : null;
  const p: LoginProblem = { kind, at, url, rule: LOGIN_RULE };
  problems.set(accountId, p);
  setLoginStop(accountId, { rejects, problem: p });
  return p;
}

/** 로그인이 된 뒤 그 사이트 쿠키만 보관함에 둔다. 쿠키가 하나도 없으면 보관함을 덮지 않는다 (빈 세션으로 지우지 않게) */
async function keepLoggedInSession(accountId: string, site: Site) {
  const cookies = await captureCookies(site);
  if (Object.values(cookies).some((l) => l.length)) await saveSession(accountId, cookies);
  else debugDecision(`로그인은 끝났는데 ${site === 'uiwang' ? '의왕' : '안양'} 쿠키가 하나도 없음 → 보관함은 그대로`);
  if (!(await hasLibSession(site))) debugDecision(`${site === 'uiwang' ? '의왕' : '안양'} 도서관 세션 쿠키(JSESSIONID) 없음`);
}

export const AUTO_LOGIN_REASON: Record<string, string> = {
  no_credentials: '저장된 로그인 정보가 없어요',
  need_password: '로그인이 끊겨 비밀번호가 필요해요',
  login_failed: '로그인 화면에서 넘어가지 못했어요 (보안문자나 비밀번호 변경일 수 있어요)',
  alert: '도서관이 로그인을 거절했어요',
  structure: '로그인 화면 모양이 예상과 달라요',
  site_error: '도서관 로그인 화면을 불러오지 못했어요. 인터넷 연결을 확인해 주세요',
  site_timeout: '의왕도서관에서 응답이 오지 않아요',
  timeout: '30초 안에 끝나지 않았어요',
  cancelled: '취소했어요',
  return_failed: '안양시 통합로그인은 됐는데 도서관 홈페이지가 로그인을 이어받지 못했어요 (비밀번호 문제는 아니에요)',
  webview_gone: '폰이 로그인 창을 닫았어요 (메모리 부족일 수 있어요)',
  not_logged_in: '로그인 뒤에도 도서관 화면에 로그인 표시가 없어요',
  busy: '다른 로그인이 끝나지 않았어요',
  password_change: '도서관이 비밀번호를 바꾸라고 해요',
  consent: '통합회원 약관에 다시 동의해야 해요',
  wrong_password: '아이디나 비밀번호가 맞지 않아요',
  vault_busy: '저장된 로그인 정보를 잠깐 읽지 못했어요',
  vault_format: '저장된 로그인 정보를 읽지 못했어요. 직접 로그인해 주세요',
  vault_auth_tag: '저장된 로그인 정보를 확인하지 못했어요. 직접 로그인해 주세요',
};

// 의왕은 사이트의 알림·화면 원문 대신 네이티브에서 정한 단계명과 결과 코드만 기록한다.
function loginMessages(site: Site, r: Awaited<ReturnType<AutoLoginPlugin['login']>>) {
  if (site === 'uiwang') return [r.steps ?? '', r.reason].filter(Boolean);
  return [r.ok ? `성공${r.message ? ` (${maskNames(r.message)})` : ''}` : `${r.reason}${r.message ? `: ${maskNames(r.message)}` : ''}`, r.steps ?? ''].filter(Boolean);
}

/** 저장된 정보로 다시 로그인해 세션을 보관함에 둔다. 실패 이유를 돌려준다 (성공이면 null) */
export function autoLogin(accountId: string, keepCookies = false, site: Site = 'anyang'): Promise<string | null> {
  return withAccountLease(accountId, () => alone(async () => {
    if (!keepCookies) {
      await SessionCookies.clear();
      activeId = null;
    }
    const r = await AutoLogin.login({ accountId, startUrl: loginStart(site) });
    debugNote({ step: '로그인', path: `${loginPath(site)} (자동, 처음)`, status: null, kind: 'login', length: 0, messages: loginMessages(site, r) });
    noteLoginResult(accountId, site, r);
    flow(`로그인 (${site === 'uiwang' ? '의왕' : '안양'}, 직접 누름)`, loginMessages(site, r).join(' · '));
    if (!r.ok) return [AUTO_LOGIN_REASON[r.reason] ?? r.reason, r.message && !/^https:/.test(r.message) ? r.message : null].filter(Boolean).join(': ');
    await keepLoggedInSession(accountId, site);
    activeId = accountId;
    endRelogin(accountId, null);
    return null;
  }));
}

const loginPath = (site: Site) => (site === 'uiwang' ? 'www.uwlib.or.kr/intro/program/memberLogin.do' : 'lib.anyang.go.kr/intro/memberLogin.do');

// 재로그인 성공·실패 횟수 (진단용, 이 폰에만)
const RELOGIN_KEY = 'll:v1:relogin-stats';
function bumpRelogin(field: 'ok' | 'fail', reason?: string) {
  const st = JSON.parse(localStorage.getItem(RELOGIN_KEY) ?? '{}') as { ok?: number; fail?: number; last?: string };
  st[field] = (st[field] ?? 0) + 1;
  st.last = `${localStamp(new Date().toISOString()).slice(0, 16)} ${field}${reason ? ` ${reason}` : ''}`;
  localStorage.setItem(RELOGIN_KEY, JSON.stringify(st));
}
export const reloginStats = () => localStorage.getItem(RELOGIN_KEY) ?? '{}';

/** 다시 해 봐도 소용없는 실패 (사람이 손대야 함): 비밀번호 틀림·변경, 보안문자·본인인증, 통합로그인도 끊김(정보 없음) */
const NEEDS_PERSON = new Set(['alert', 'login_failed', 'need_password', 'no_credentials', 'cancelled', 'password_change', 'consent', 'wrong_password', 'vault_format', 'vault_auth_tag']);
/** 저장된 정보로는 안 되고 아이디·비밀번호를 새로 받아야 하는 이유 */
const NEEDS_INPUT = new Set(['need_password', 'no_credentials', 'vault_format', 'vault_auth_tag']);
const lastReason = new Map<string, string>();
/** 마지막 자동 로그인이 '아이디·비밀번호를 새로 넣어야 함'으로 끝났는지 */
export const loginNeedsInput = (account: Pick<LibraryAccount, 'id' | 'site'>) => !!loginStopOf(account) || NEEDS_INPUT.has(lastReason.get(account.id) ?? '');
/** 사이트·인터넷·폰 사정으로 못 한 것 (비밀번호와 상관없음) */
const SITE_TROUBLE = new Set(['site_error', 'site_timeout', 'timeout', 'busy', 'vault_busy', 'webview_gone', 'return_failed']);

// 끝난 재로그인 (계정별 횟수와 마지막 결과). 일을 시작한 뒤 다른 일이 이미 다시 로그인했으면 또 하지 않고 그 결과를 쓴다
const relogins = new Map<string, { count: number; fail: string | null }>();
const reloginCount = (id: string) => relogins.get(id)?.count ?? 0;
function endRelogin(id: string, fail: string | null) {
  relogins.set(id, { count: reloginCount(id) + 1, fail });
  return fail;
}

/** 다시 로그인. since: 이 일을 시작할 때의 횟수 — 그 뒤 끝난 재로그인이 있으면 그 결과를 그대로 쓴다. clean: 옛 쿠키 없이 처음부터 */
async function reloginOnce(account: LibraryAccount, since = reloginCount(account.id), clean = false): Promise<string | null> {
  return alone(async () => {
    if (reloginCount(account.id) !== since) return relogins.get(account.id)!.fail;
    return endRelogin(account.id, await reloginNow(account, clean));
  });
}

/** 조용히 다시 로그인 (최대 3번, 1·2·4초 쉬고). 성공이면 null, 아니면 사용자에게 보여 줄 이유 한 줄 */
async function reloginNow(account: LibraryAccount, clean: boolean): Promise<string | null> {
  let last = '';
  lastReloginProblem.delete(account.id);
  // 비밀번호 틀림·변경·보안문자로 막힌 계정은 사람이 다시 로그인할 때까지 시도하지 않는다 (계정 잠김 방지)
  lastReason.delete(account.id);
  const stopped = loginStopOf(account) ?? (shouldAutoRelogin(account) ? null : account.loginProblem);
  if (stopped) {
    lastReloginProblem.set(account.id, stopped);
    debugDecision('자동 로그인 건너뜀: 비밀번호를 다시 넣어야 하는 계정');
    flow('재로그인', `건너뜀 (전에 멈춤: ${stopped.kind}, 규칙 ${stopped.rule ?? 1})`);
    return loginProblemText(stopped.kind);
  }
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1000 * 2 ** (i - 1)));
    // 안양: 처음엔 통합로그인 쿠키가 남아 있도록 보관함 쿠키를 그대로 올린 채 들어가고,
    // 안 되면 끊긴 옛 쿠키가 방해했을 수 있으니 쿠키를 비우고 새로 로그인한다
    // 의왕: 통합로그인이 없어 옛 쿠키가 도움이 안 된다 → 처음부터 비우고
    if (i === 0 && !clean && siteOf(account) === 'anyang') await plant(account);
    else {
      await SessionCookies.clear();
      activeId = null;
    }
    const site = siteOf(account);
    const r = await AutoLogin.login({ accountId: account.id, startUrl: loginStart(site) });
    debugNote({ step: '로그인', path: `${loginPath(site)} (자동)`, status: null, kind: 'login', length: 0, messages: loginMessages(site, r) });
    const problem = noteLoginResult(account.id, site, r);
    flow(`재로그인 (${site === 'uiwang' ? '의왕' : '안양'}, ${i + 1}번째)`, loginMessages(site, r).join(' · '));
    if (r.ok) {
      await keepLoggedInSession(account.id, site);
      activeId = account.id;
      bumpRelogin('ok');
      return null;
    }
    last = [AUTO_LOGIN_REASON[r.reason] ?? r.reason, r.message && !/^https:/.test(r.message) ? r.message : null].filter(Boolean).join(': ');
    bumpRelogin('fail', `${site} ${r.reason}`);
    lastReason.set(account.id, r.reason);
    // 비밀번호 틀림·변경·보안문자는 다시 해 봐야 소용없고 계정이 잠길 수 있다 → 바로 멈추고 그 계정에만 알린다
    if (problem) {
      lastReloginProblem.set(account.id, problem);
      return last;
    }
    if (NEEDS_PERSON.has(r.reason) && !transientAlert(r.reason, r.message)) return last;
  }
  return `3번 다시 해 봤지만 안 됐어요 (${last})`;
}

const lastReloginProblem = new Map<string, LoginProblem>();

/** 자동 재로그인이 실패했을 때 던질 오류 (이유 + 로그인 문제) */
function expiredAfterRelogin(account: LibraryAccount, fail: string): SessionExpired {
  const err = new SessionExpired();
  err.autoLoginFailed = fail;
  err.loginProblem = lastReloginProblem.get(account.id) ?? null;
  err.siteTrouble = !err.loginProblem && SITE_TROUBLE.has(lastReason.get(account.id) ?? '');
  return err;
}

/** 세션이 끊겼으면 묻지 않고 다시 로그인해서 하던 일을 이어서 한다. 그래도 안 되면 SessionExpired(이유 포함) */
async function withSessionNow<T>(account: LibraryAccount, fn: () => Promise<T>): Promise<T> {
  let since = reloginCount(account.id);
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof SessionExpired)) throw e;
    const fail = await reloginOnce(account, since);
    if (fail) throw expiredAfterRelogin(account, fail);
  }
  since = reloginCount(account.id);
  try {
    return await fn();
  } catch (again) {
    if (!(again instanceof SessionExpired) || again.autoLoginFailed) throw again;
    // 로그인은 됐다는데 화면엔 여전히 로그인 표시가 없음. 안양은 남아 있던 통합로그인 쿠키로 들어가 도서관 쪽이 이어받지 못했을 수 있다
    // → 쿠키를 비우고 처음부터 딱 한 번 더 (비밀번호는 맞은 상태라 잠기지 않는다)
    flow('재로그인', '됐다는데 도서관 화면은 로그인 안 됨');
    if (siteOf(account) === 'anyang') {
      const fail = await reloginOnce(account, since, true);
      if (fail) throw expiredAfterRelogin(account, fail);
      try {
        return await fn();
      } catch (last) {
        if (last instanceof SessionExpired && !last.autoLoginFailed) {
          last.autoLoginFailed = STILL_OUT;
          last.siteTrouble = true;
        }
        throw last;
      }
    }
    again.autoLoginFailed = STILL_OUT;
    throw again;
  }
}
const STILL_OUT = '다시 로그인했는데 도서관 화면에 로그인 표시가 없어요';

/**
 * 신청을 보내기 직전 로그인 확인 (나의정보 한 쪽 조회만). 풀렸으면 SessionExpired → withSession 이 다시 로그인한다.
 * 보내기 자체는 withSession 으로 감싸지 않는다: 다시 로그인한 뒤 같은 신청을 또 보내면 두 번 신청될 수 있다.
 */
async function checkSessionNow(account: LibraryAccount): Promise<void> {
  const uw = siteOf(account) === 'uiwang';
  await activate(account);
  const r = siteUp(await http(uw ? UW_PAGES.myInfo : ANYANG_MYPAGE.myInfo, { referer: uw ? `${UW_HOST}/jungang/index.do` : `${ANYANG_HOST}/intro/index.do`, step: 'mypage:신청 전 확인' }));
  const ev = r.url.includes('memberLogin.do') ? { state: 'out' as const, why: '로그인 화면으로 넘어감' } : loginEvidence(r.body);
  debugDecision(`신청 전 로그인 확인: ${ev.state === 'in' ? '됨' : ev.state === 'out' ? '안 됨' : '모름'} (${ev.why})`);
  flow('신청 전 로그인 확인', `${ev.state} (${ev.why})`);
  if (ev.state !== 'out') return;
  lastExpiry = { at: new Date().toISOString(), step: 'before-send', path: new URL(r.url).pathname, why: ev.why };
  throw new SessionExpired();
}
/** 신청 직전: 로그인이 살아 있는지 보고, 풀렸으면 저장된 정보로 다시 로그인한다. 안 되면 SessionExpired (보내지 말 것) */
export const ensureSession = (account: LibraryAccount) => withSession(account, () => checkSessionNow(account));

/** 내 서재 4쪽(대출·상호대차·예약·내 정보)을 차례로 읽는다. 세션이 끊겼으면 SessionExpired */
async function readMyLibraryNow(account: LibraryAccount, todayIso: string): Promise<{ status: MyLibraryStatus }> {
  if (siteOf(account) === 'uiwang') return readUiwangLibrary(account, todayIso);
  await activate(account);
  let seenLoggedIn = false;
  const get = async (url: string) => {
    const page = new URL(url).pathname.split('/').pop()!;
    const r = siteUp(await http(url, { referer: `${ANYANG_HOST}/intro/index.do`, step: `mypage:${page}` }));
    const ev = r.url.includes('memberLogin.do') ? { state: 'out' as const, why: '로그인 화면으로 넘어감' } : loginEvidence(r.body);
    debugDecision(`로그인 판정 ${page}: ${ev.state === 'in' ? '됨' : ev.state === 'out' ? '안 됨' : '모름'} (${ev.why})`);
    if (ev.state !== 'in') flow(`내 서재 ${page}`, `로그인 ${ev.state === 'out' ? '안 됨' : '모름'} (${ev.why}, HTTP ${r.status}, ${r.body.length}자)`);
    if (ev.state === 'out') {
      lastExpiry = { at: new Date().toISOString(), step: 'mypage', path: new URL(r.url).pathname, why: ev.why };
      throw new SessionExpired();
    }
    if (ev.state === 'in') seenLoggedIn = true;
    return r.body;
  };
  const loansHtml = await get(ANYANG_MYPAGE.loans);
  const interloanHtml = await get(ANYANG_MYPAGE.interloans);
  const reservationHtml = await get(ANYANG_MYPAGE.reservations);
  const infoHtml = await get(ANYANG_MYPAGE.myInfo);
  // 네 화면 어디에도 로그아웃 표시가 없으면 로그인된 것으로 보지 않는다 (손님 화면을 빈 목록으로 읽는 것 방지)
  if (!seenLoggedIn) {
    lastExpiry = { at: new Date().toISOString(), step: 'mypage', path: 'mypage', why: '내 서재 어디에도 로그아웃 표시 없음' };
    debugDecision('로그인 풀림으로 판단 (로그아웃 표시 없음)');
    throw new SessionExpired();
  }
  const unreadable: Array<'loans' | 'interloans' | 'reservations'> = [];
  const loans = parseLoans(loansHtml, todayIso);
  const reservations = parseReservations(reservationHtml);
  debugDecision(`대출 ${loans.length}건, 예약 ${reservations.length}건`);
  if (!listReadable(loansHtml, loans.length)) unreadable.push('loans');
  const interloans = parseInterloans(interloanHtml);
  if (!listReadable(interloanHtml, interloans.length)) unreadable.push('interloans');
  if (!listReadable(reservationHtml, reservations.length)) unreadable.push('reservations');
  if (unreadable.length) debugDecision(`목록을 못 읽음: ${unreadable.join(', ')}`);
  const member = parseMemberState(infoHtml + loansHtml);
  const result = {
    status: {
      fetchedAt: new Date().toISOString(),
      loans,
      interloans,
      reservations,
      suspendedUntil: member.suspendedUntil,
      notes: member.notes,
      unreadable,
    },
  };
  // 사이트가 세션 쿠키를 새로 줬으면 보관함도 새로 (안양 도메인만: 의왕 쿠키와 섞지 않는다)
  await keepLoggedInSession(account.id, 'anyang');
  flow('내 서재', `읽음${unreadable.length ? ` (못 읽은 목록: ${unreadable.join(', ')})` : ''}`);
  return result;
}

/** 상호대차 신청 내역만 읽는다 (보낸 신청이 들어갔는지 확인용, 조회만). 목록을 못 읽었으면 null, 세션이 끊겼으면 SessionExpired */
async function readInterloansNow(account: LibraryAccount, member?: string): Promise<InterloanItem[] | null> {
  await activate(account);
  // 가족회원 이름으로 신청했으면 그 사람 것을 본다 (화면의 fnChangeUserNo 와 같은 조회)
  const url = member ? `${ANYANG_MYPAGE.interloans}?currentPageNo=1&userNo=${encodeURIComponent(member)}` : ANYANG_MYPAGE.interloans;
  const r = siteUp(await http(url, { referer: `${ANYANG_HOST}/intro/index.do`, step: 'mypage:신청 내역 확인' }));
  const ev = r.url.includes('memberLogin.do') ? { state: 'out' as const, why: '로그인 화면으로 넘어감' } : loginEvidence(r.body);
  if (ev.state === 'out') {
    lastExpiry = { at: new Date().toISOString(), step: 'after-send', path: new URL(r.url).pathname, why: ev.why };
    throw new SessionExpired();
  }
  const found = parseInterloans(r.body);
  const list = ev.state === 'in' && listReadable(r.body, found.length) ? found : null;
  flow('신청 내역 확인', list ? `${list.length}건 읽음` : `목록을 못 읽음 (${ev.why})`);
  return list;
}

/**
 * 모바일 회원증: 열 때마다 '나의정보' 화면에서 회원번호를 읽는다 (저장하지 않음, 돌려준 값은 화면에만).
 * 세션이 풀렸으면 SessionExpired → withSession 이 자동 로그인으로 다시 해 본다.
 * 디버그 기록에는 화면 구조(칸 이름·값 모양)만 남긴다. 번호를 못 찾으면 number: null.
 */
async function readMemberCardNow(account: LibraryAccount): Promise<{ number: string | null }> {
  const uw = siteOf(account) === 'uiwang';
  await activate(account);
  const r = await http(uw ? UW_PAGES.myInfo : ANYANG_MYPAGE.myInfo, { referer: uw ? `${UW_HOST}/jungang/index.do` : `${ANYANG_HOST}/intro/index.do`, step: 'membercard' });
  siteUp(r);
  const ev = r.url.includes('memberLogin.do') ? { state: 'out' as const, why: '로그인 화면으로 넘어감' } : loginEvidence(r.body);
  debugDecision(`회원증 로그인 판정: ${ev.state === 'in' ? '됨' : ev.state === 'out' ? '안 됨' : '모름'} (${ev.why})`);
  if (ev.state === 'out') {
    lastExpiry = { at: new Date().toISOString(), step: 'membercard', path: new URL(r.url).pathname, why: ev.why };
    throw new SessionExpired();
  }
  keepText(`회원증 구조 ${uw ? '의왕' : '안양'}`, memberCardStructure(r.body, uw ? '의왕' : '안양'));
  const card = parseMemberCard(r.body);
  debugDecision(card.number ? `회원증 번호 찾음 (${card.source})` : '회원증 번호를 못 찾음');
  if (ev.state === 'in') await saveSession(account.id, await captureCookies(siteOf(account)));
  return { number: card.number };
}

/** 회원증 번호를 못 찾았을 때: 그 계정으로 홈페이지 '나의정보'를 앱 안에서 연다 */
export const openMyInfoInApp = (account: LibraryAccount) => openInApp(account, siteOf(account) === 'uiwang' ? UW_PAGES.myInfo : ANYANG_MYPAGE.myInfo);

/**
 * 홈페이지 '대출이력' 화면 첫 쪽 (지난 대출). 가족 대출 이력을 처음 채울 때 계정마다 한 번만 부른다.
 * 로그인 화면과 읽기 실패는 null, 확인된 빈 목록은 []로 구분한다.
 */
async function readLoanHistoryNow(account: LibraryAccount): Promise<PastLoan[] | null> {
  const uw = siteOf(account) === 'uiwang';
  await activate(account);
  const url = uw ? UW_PAGES.loanHistory : ANYANG_MYPAGE.loanHistory;
  const r = await http(url, { referer: uw ? `${UW_HOST}/jungang/index.do` : `${ANYANG_HOST}/intro/index.do`, step: `mypage:${uw ? '의왕 ' : ''}loanHistoryList.do` });
  const ev = r.url.includes('memberLogin.do') ? { state: 'out' as const } : loginEvidence(r.body);
  if (ev.state === 'out') {
    debugDecision('대출이력: 로그인이 풀려 못 읽음');
    return null;
  }
  const list = parseLoanHistory(r.body);
  if (!listReadable(r.body, list.length)) {
    debugDecision('대출이력: 목록을 못 읽음');
    return null;
  }
  debugDecision(`대출이력: ${list.length}권 읽음`);
  return list;
}

const NOT_ANYANG = '안양 도서관 책은 안양 계정으로 신청해요. 계정을 바꿔 주세요';

export interface ApplyPlan {
  kind: 'interloan' | 'reservation';
  url: string;
  method: 'POST' | 'GET';
  fields: Record<string, string>;
  referer: string;
  /** 사용자에게 보여줄 설명 (수령처 보기 이름 등) */
  notes: string[];
  /** 가족회원 신청: 누구 이름으로 (보기 글자는 화면에만 보여 주고 기록하지 않는다) */
  member: { field: string; options: Array<{ value: string; label: string; selected: boolean }> } | null;
  /** 홈페이지 신청 화면 주소 (앱이 못 보낼 때 앱 안에서 열기) */
  popupUrl: string | null;
}

/** fallback: 앱이 확실히 채우지 못함 → 홈페이지 신청 화면을 앱 안에서 열어 사용자가 고르게 한다 */
export type PrepareResult = { ok: true; plan: ApplyPlan } | { ok: false; reason: string; popupUrl?: string; fallback?: boolean };

/**
 * 상호대차: 신청 팝업을 읽어(조회만, 신청 아님) 보낼 폼을 만든다.
 * 예약: 홈페이지 스크립트와 같은 값(bookKey, regNo)을 만든다.
 */
async function prepareApplyNow(
  account: LibraryAccount,
  kind: 'interloan' | 'reservation',
  copy: { bookKey: string; regNo: string },
  pickupName: string | null,
): Promise<PrepareResult> {
  // 의왕 계정으로 안양 신청 화면을 열면 늘 '로그인 후 이용'이라 의왕에 괜히 다시 로그인한다
  if (siteOf(account) !== 'anyang') return { ok: false, reason: NOT_ANYANG };
  if (kind === 'reservation') {
    // 예약은 읽을 신청 화면이 없어 보내기 전에 로그인만 따로 확인한다
    await checkSessionNow(account);
    return {
      ok: true,
      plan: { kind, url: RESERVATION_URL, method: 'POST', fields: { bookKey: copy.bookKey, regNo: copy.regNo }, referer: `${ANYANG_HOST}/intro/searchResultList.do`, notes: [], member: null, popupUrl: null },
    };
  }
  await activate(account);
  const popupUrl = interloanPopupUrl(copy.bookKey, copy.regNo);
  const r = await http(popupUrl, { referer: `${ANYANG_HOST}/intro/searchResultList.do`, step: 'apply-popup' });
  siteUp(r);
  if (isLoginRequired(r.body)) {
    lastExpiry = { at: new Date().toISOString(), step: 'apply-popup', path: new URL(r.url).pathname, why: '로그인 필요 안내' };
    debugDecision('로그인 풀림 → 다시 로그인');
    flow('신청 화면', '로그인 안 됨');
    throw new SessionExpired();
  }
  const form = parseApplyForm(r.body);
  await keepLoggedInSession(account.id, 'anyang');
  const blocking = form.messages.filter((m) => !/선택하|입력하|확인하|선택해/.test(m));
  // 폼 값은 안양시 도서관 주소로만 보낸다 (팝업 HTML 이 다른 곳을 가리켜도)
  if (form.submitUrl && !form.submitUrl.startsWith(`${ANYANG_HOST}/`)) form.submitUrl = null;
  if (!form.submitUrl) {
    const reason = blocking[0] ?? '신청 화면에서 보낼 주소를 찾지 못했어요';
    debugDecision(`보낼 주소 없음 → 홈페이지 화면으로 (${reason})`);
    flow('신청 화면', `보낼 주소 없음 (${reason})`);
    return { ok: false, reason, popupUrl, fallback: !blocking.length };
  }
  if (blocking.length) {
    debugDecision(`팝업 안내로 멈춤: ${blocking.join(' / ')}`);
    flow('신청 화면', `도서관 안내로 멈춤 (${blocking.join(' / ')})`);
    return { ok: false, reason: blocking.join(' / '), popupUrl };
  }
  const fields: Record<string, string> = { ...form.fields, bookKey: form.fields.bookKey ?? copy.bookKey, regNo: form.fields.regNo ?? copy.regNo };
  const notes: string[] = [];
  // 수령처: 앱이 확실히 채울 수 있을 때만 보낸다. 아니면 홈페이지 신청 화면을 앱 안에서 연다
  const pick = pickupPlan(form, pickupName ?? '');
  if ('reason' in pick) {
    debugDecision(`수령처 못 맞춤 → 홈페이지 화면으로 (${pick.reason})`);
    flow('신청 화면', '받을 도서관을 못 맞춤');
    return { ok: false, reason: pick.reason, popupUrl, fallback: true };
  }
  Object.assign(fields, pick.fields);
  notes.push(`받을 도서관: ${pick.label}`);
  const member = form.memberField && form.memberOptions.length > 1 ? { field: form.memberField, options: form.memberOptions } : null;
  debugDecision(`보낼 준비 됨: 받을 도서관 ${pick.label}${member ? `, 가족회원 ${member.options.length}명 중 선택` : ''}`);
  return { ok: true, plan: { kind, url: form.submitUrl, method: form.method, fields, referer: popupUrl, notes, member, popupUrl } };
}

/** 보내기 전 마지막 확인: 수령처 칸이 비어 있으면 보내지 않는다 */
export function planProblem(plan: ApplyPlan): string | null {
  if (plan.kind !== 'interloan') return null;
  const empty = Object.entries(plan.fields).filter(([k, v]) => !v && /take|apl|recei|pickup/i.test(k) && !/give|send/i.test(k));
  return empty.length ? `받을 도서관 값이 비어 있어요 (${empty.map(([k]) => k).join(', ')})` : null;
}

/** 실제로 보낸다. fallback: 수령처 때문에 거절됨 → 홈페이지 화면으로 */
async function submitApplyNow(account: LibraryAccount, plan: ApplyPlan): Promise<ApplyResult & { fallback?: boolean }> {
  if (!plan.url.startsWith(`${ANYANG_HOST}/`)) return { ok: false, message: '안양시 도서관이 아닌 주소로는 보내지 않아요', loginRequired: false };
  if (siteOf(account) !== 'anyang') return { ok: false, message: NOT_ANYANG, loginRequired: false };
  const problem = planProblem(plan);
  if (problem) return { ok: false, message: problem, loginRequired: false, fallback: true };
  await activate(account);
  const r = await http(plan.url, { method: plan.method, data: plan.fields, referer: plan.referer, ajax: true, step: plan.kind === 'interloan' ? 'apply-submit' : 'reservation' });
  if (r.status >= 400) {
    debugDecision(`서버 오류 ${r.status}`);
    flow('신청 보냄', `HTTP ${r.status}`);
    // 5xx 는 받은 뒤 오류일 수도 있다 → 됐는지 모름 (신청 내역으로 확인)
    return { ok: false, message: `도서관 서버 오류 (HTTP ${r.status})`, loginRequired: false, unclear: r.status >= 500 };
  }
  const res = parseApplyResult(r.body);
  const fallback = !res.ok && !res.unclear && plan.kind === 'interloan' && /수령|받을\s*도서관/.test(res.message);
  flow('신청 보냄', `HTTP ${r.status} · ${res.ok ? '됨' : res.loginRequired ? '로그인 안내' : res.unclear ? '모름' : fallback ? '받을 도서관 거절' : '거절'} · ${r.body.length}자 · ${res.message}`);
  debugDecision(res.ok ? '신청 성공으로 판단' : fallback ? '수령처 거절 → 홈페이지 화면으로' : res.unclear ? '신청 결과를 모름 → 신청 내역으로 확인' : `실패로 판단: ${res.message}`);
  return { ...res, fallback };
}

/** 홈페이지 신청 화면을 앱 안에서 열고, 닫힐 때까지 기다린다 */
export async function openPopupAndWait(account: LibraryAccount, url: string): Promise<void> {
  await openInApp(account, url);
}

// ---------- 내 서재 버튼: 반납 연기, 상호대차 취소, 예약 취소 ----------

/** 동작별로 버튼이 있는 내 서재 화면 (안양) */
export const ACTION_PAGES: Record<ActionKind, string> = {
  renew: ANYANG_MYPAGE.loans,
  cancelInterloan: ANYANG_MYPAGE.interloans,
  cancelReservation: ANYANG_MYPAGE.reservations,
  cancelUnmanned: ANYANG_MYPAGE.reservations,
};
/** 계정 도서관에 맞는 화면 (의왕은 대출현황·예약현황) */
export const actionPage = (account: Pick<LibraryAccount, 'site'>, kind: ActionKind) => (siteOf(account) === 'uiwang' ? UW_ACTION_PAGES[kind] : ACTION_PAGES[kind]);

export type PrepareActionResult = { ok: true; request: ActionRequest } | { ok: false; reason: string; pageUrl: string };

/** 그 화면을 한 번 읽어(조회만) 홈페이지 버튼이 보낼 요청을 똑같이 만든다. 확실하지 않으면 홈페이지 화면을 열도록 */
async function prepareActionNow(account: LibraryAccount, kind: ActionKind, title: string): Promise<PrepareActionResult> {
  await activate(account);
  const uw = siteOf(account) === 'uiwang';
  const pageUrl = actionPage(account, kind);
  const where = uw ? '의왕 ' : '';
  const r = await http(pageUrl, { referer: uw ? `${UW_HOST}/jungang/index.do` : `${ANYANG_HOST}/intro/index.do`, step: `${where}action-page` });
  if (isLoginRequired(r.body) || r.url.includes('memberLogin.do')) {
    debugDecision('로그인 풀림 → 다시 로그인');
    throw new SessionExpired();
  }
  keepForm(`${where}${ACTION_NAMES[kind]} 화면`, r.body);
  if (uw) keepText(`의왕 ${ACTION_NAMES[kind]} 버튼 구조`, actionStructure(r.body));
  const built = uw ? buildUwAction(r.body, title, kind) : buildAction(r.body, title, kind, pageUrl);
  if (!built.ok) {
    debugDecision(`${where}${ACTION_NAMES[kind]}: 앱이 못 만듦 → 홈페이지 화면으로 (${built.reason})`);
    return { ok: false, reason: built.reason, pageUrl };
  }
  debugDecision(`${where}${ACTION_NAMES[kind]} 준비 됨: ${built.request.method} ${safePath(built.request.url)} (값 ${Object.keys(built.request.fields).length}개: ${Object.keys(built.request.fields).join(', ')})`);
  return built;
}

/** 버튼 구조만 (함수 이름·인자 개수·보낼 주소 경로·값 이름). 값·제목은 남기지 않는다 */
function actionStructure(html: string): string {
  const rows = rowActions(html).map((r, i) => `줄${i + 1}: ${r.calls.map((c) => `${c.label || '(글자 없음)'}→${c.fn}(${c.args.length})`).join(' ') || '(버튼 없음)'}`);
  const defs = scriptActions(html, UW_HOST + '/').map((d) => `${d.kind} ${d.fn} ${d.method} ${safePath(d.url).split('?')[0]} [${d.fields.map((f) => `${f.name}:${f.source.kind}`).join(', ')}]`);
  return [...rows.slice(0, 20), '— 스크립트 —', ...(defs.length ? defs : ['(반납연기·취소 함수 못 찾음)'])].join('\n');
}

/** 실제로 보낸다 (사용자가 확인을 누른 뒤에만) */
async function runActionNow(account: LibraryAccount, req: ActionRequest): Promise<ApplyResult> {
  const site = siteOf(account);
  const uw = site === 'uiwang';
  if (uw ? !isUiwangUrl(req.url) : !isAnyangUrl(req.url)) return { ok: false, message: uw ? '의왕시 도서관이 아닌 주소로는 보내지 않아요' : '안양시 도서관이 아닌 주소로는 보내지 않아요', loginRequired: false };
  await activate(account);
  const url = req.method === 'GET' ? `${req.url}?${new URLSearchParams(req.fields).toString()}` : req.url;
  const r = await http(url, { method: req.method, data: req.method === 'POST' ? req.fields : undefined, referer: actionPage(account, req.kind), ajax: req.method === 'POST', step: uw ? `의왕 ${ACTION_NAMES[req.kind]} 전송` : 'action-send' });
  if (r.status >= 400) {
    debugDecision(`서버 오류 ${r.status}`);
    return { ok: false, message: `도서관 서버 오류 (HTTP ${r.status})`, loginRequired: false };
  }
  const res = parseActionResult(r.body);
  if (uw) keepText(`의왕 ${ACTION_NAMES[req.kind]} 결과 구조`, resultStructure(r.body));
  debugDecision(res.ok ? `${ACTION_NAMES[req.kind]} 성공으로 판단` : `${ACTION_NAMES[req.kind]} 실패로 판단: ${res.message}`);
  await saveSession(account.id, await captureCookies(site));
  return res;
}

/** 결과 응답 구조만 (JSON 열쇠 이름·alert 개수·글자 수). 사이트 문구에 이름이 섞일 수 있어 값은 남기지 않는다 */
function resultStructure(body: string): string {
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    return `JSON {${Object.keys(j).map((k) => `${k}:${typeof j[k]}`).join(', ')}}`;
  } catch {
    const n = (body.match(/alert\(/g) ?? []).length;
    return `HTML ${body.length}자 · alert ${n}개 · ${/location\.(href|replace|reload)|history\.back/.test(body) ? '이동 스크립트 있음' : '이동 없음'}`;
  }
}

// ---------- 의왕시 도서관 (무인예약대출·도서예약·내 서재) ----------
// 의왕 계정은 의왕 자체 회원 로그인(www.uwlib.or.kr). 세션 쿠키는 안양과 같은 보관함(cookies:<계정>)에, 비밀번호는 같은 키스토어(cred:<계정>)에.
// 신청 순서(사용자가 확인 화면에서 '신청'을 한 번 눌렀을 때만): 권별 표 읽기(조회) → 신청 팝업 읽기(조회) → 보내기.
// 앱이 확실히 채우지 못하면(고를 칸이 있거나 보낼 주소를 못 찾음) 보내지 않고 홈페이지 신청 화면을 앱 안에서 연다.

/** 의왕 계정 내 서재: 대출현황·예약현황(무인예약 포함으로 봄)·내 정보 */
async function readUiwangLibrary(account: LibraryAccount, todayIso: string): Promise<{ status: MyLibraryStatus }> {
  await activate(account);
  let seenLoggedIn = false;
  const get = async (url: string) => {
    const page = new URL(url).pathname.split('/').pop()!;
    const r = siteUp(await http(url, { referer: `${UW_HOST}/jungang/index.do`, step: `mypage:의왕 ${page}` }));
    const ev = r.url.includes('memberLogin.do') ? { state: 'out' as const, why: '로그인 화면으로 넘어감' } : loginEvidence(r.body);
    debugDecision(`의왕 로그인 판정 ${page}: ${ev.state === 'in' ? '됨' : ev.state === 'out' ? '안 됨' : '모름'} (${ev.why})`);
    if (ev.state === 'out') {
      lastExpiry = { at: new Date().toISOString(), step: 'mypage', path: new URL(r.url).pathname, why: ev.why };
      throw new SessionExpired();
    }
    if (ev.state === 'in') seenLoggedIn = true;
    return r.body;
  };
  const loansHtml = await get(UW_PAGES.loans);
  const reservationHtml = await get(UW_PAGES.reservations);
  const infoHtml = await get(UW_PAGES.myInfo);
  if (!seenLoggedIn) {
    lastExpiry = { at: new Date().toISOString(), step: 'mypage', path: 'uiwang mypage', why: '내 서재 어디에도 로그아웃 표시 없음' };
    throw new SessionExpired();
  }
  const unreadable: Array<'loans' | 'interloans' | 'reservations'> = [];
  const loans = parseLoans(loansHtml, todayIso);
  const reservations = parseReservations(reservationHtml);
  debugDecision(`대출 ${loans.length}건, 예약 ${reservations.length}건`);
  if (!listReadable(loansHtml, loans.length)) unreadable.push('loans');
  if (!listReadable(reservationHtml, reservations.length)) unreadable.push('reservations');
  if (unreadable.length) debugDecision('의왕 목록 해석 실패 ' + unreadable.join(', '));
  const member = parseMemberState(infoHtml + loansHtml);
  const status: MyLibraryStatus = {
    fetchedAt: new Date().toISOString(),
    loans,
    interloans: [],
    reservations,
    suspendedUntil: member.suspendedUntil,
    notes: member.notes,
    unreadable,
  };
  await saveSession(account.id, await captureCookies('uiwang'));
  return { status };
}

/** 권별 표를 읽는다 (조회만). 로그인 안내 버튼만 있으면 SessionExpired */
async function uwRows(account: LibraryAccount, ref: UwRef): Promise<UwRow[]> {
  await activate(account);
  const r = await http(UW_PAGES.collection, { method: 'POST', data: collectionForm(ref), referer: UW_PAGES.search, ajax: true, step: '의왕 권별 표' });
  siteUp(r);
  const rows = parseUiwangCollection(r.body);
  if (!rows.length && loginEvidence(r.body).state === 'out') throw new SessionExpired();
  keepText('의왕 권별 표 서비스 칸', rows.map((x) => `${x.manageCode} ${x.loanable ? '대출가능' : '대출중'} ${x.service.kind}${'fn' in x.service ? ` ${x.service.fn}` : ''}`).join('\n') || '(줄 없음)');
  if (collectionLoggedOut(rows)) {
    debugDecision('의왕 권별 표에 로그인 안내 버튼만 있음 → 로그인 풀림');
    throw new SessionExpired();
  }
  return rows;
}

export interface UwPlan {
  kind: 'unmanned' | 'uwReserve';
  url: string;
  method: 'GET' | 'POST';
  fields: Record<string, string>;
  referer: string;
  /** 신청 화면 안내 (보관 기간 등) */
  notes: string[];
  regNo: string;
  manageCode: string;
  /** 홈페이지 신청 화면 (앱이 못 보낼 때 앱 안에서 열기) */
  popupUrl: string | null;
}
export type UwPrepare = { ok: true; plan: UwPlan } | { ok: false; reason: string; popupUrl?: string; fallback?: boolean };

/** 무인예약 준비 (조회만): 권별 표 → 그 기기 도서관의 대출가능 권 → 신청 팝업 → 보낼 폼 */
async function prepareUnmannedNow(account: LibraryAccount, ref: UwRef, manageCode: string): Promise<UwPrepare> {
  const rows = await uwRows(account, ref);
  const copy = unmannedCopy(rows, manageCode);
  if (!copy || copy.service.kind !== 'unmanned') {
    const any = rows.find((x) => x.manageCode === manageCode);
    const reason = !any ? '이 도서관에 이 책이 없어요' : any.loanable ? '무인예약 버튼이 없어요 (무인예약 대상이 아닌 자료일 수 있어요)' : '방금 다른 사람이 빌려 갔어요';
    debugDecision(`의왕 무인예약 권 없음: ${reason}`);
    return { ok: false, reason };
  }
  const popupUrl = unmannedPopupUrl(copy.service.manageCode, copy.service.regNo);
  const p = await http(popupUrl, { referer: UW_PAGES.search, step: '의왕 무인예약 팝업' });
  keepForm('의왕 무인예약 팝업', p.body);
  if (p.url.includes('memberLogin.do') || loginEvidence(p.body).state === 'out') throw new SessionExpired();
  const block = popupBlock(p.body);
  if (block) {
    debugDecision(`의왕 무인예약 팝업 안내로 멈춤: ${maskNames(block)}`);
    return { ok: false, reason: block, popupUrl };
  }
  const form = parseUwForm(p.body);
  if (!form.action || !isUiwangUrl(form.action)) {
    debugDecision('의왕 무인예약: 보낼 주소를 못 찾음 → 홈페이지 화면으로');
    return { ok: false, reason: '신청 화면에서 보낼 주소를 찾지 못했어요', popupUrl, fallback: true };
  }
  if (form.choices.length) {
    debugDecision(`의왕 무인예약: 골라야 할 칸 ${form.choices.map((c) => c.name).join(',')} → 홈페이지 화면으로`);
    return { ok: false, reason: '신청 화면에서 골라야 할 것이 있어요', popupUrl, fallback: true };
  }
  const fields: Record<string, string> = { ...form.fields, regNo: form.fields.regNo ?? copy.service.regNo, manageCode: form.fields.manageCode ?? copy.service.manageCode };
  for (const a of form.agrees) fields[a] = 'Y';
  debugDecision(`의왕 무인예약 보낼 준비 됨: ${safePath(form.action)} (값 ${Object.keys(fields).length}개, 동의 ${form.agrees.length}개)`);
  return { ok: true, plan: { kind: 'unmanned', url: form.action, method: form.method, fields, referer: popupUrl, notes: form.messages, regNo: copy.regNo, manageCode, popupUrl } };
}

/** 의왕 도서예약 준비 (조회만): 권별 표 → 그 도서관 대출중 권의 예약 버튼 값 */
async function prepareUwReserveNow(account: LibraryAccount, ref: UwRef, manageCode: string): Promise<UwPrepare> {
  const rows = await uwRows(account, ref);
  const copy = reserveCopy(rows, manageCode);
  if (!copy || copy.service.kind !== 'reserve') {
    const any = rows.filter((x) => x.manageCode === manageCode);
    const reason = !any.length ? '이 도서관에 이 책이 없어요' : any.some((x) => x.loanable) ? '지금 대출가능해서 예약할 수 없어요 (바로 빌리세요)' : any.every((x) => x.reservationMax != null && (x.reservations ?? 0) >= x.reservationMax) ? '예약이 꽉 찼어요 (한 권에 3명까지)' : '예약 버튼이 없어요';
    debugDecision(`의왕 예약 권 없음: ${reason}`);
    return { ok: false, reason };
  }
  const s = copy.service;
  const url = /LoanReservationApplyProc/i.test(s.fn) ? UW_RESERVE_URL2 : UW_RESERVE_URL;
  return {
    ok: true,
    plan: { kind: 'uwReserve', url, method: 'POST', fields: { regCode: s.regCode, regNo: s.regNo, manageCode: s.manageCode, publishFormCode: s.publishFormCode }, referer: UW_PAGES.search, notes: [], regNo: copy.regNo, manageCode, popupUrl: null },
  };
}

/** 실제로 보낸다 (사용자가 확인 화면에서 '신청'을 누른 뒤에만) */
async function submitUwNow(account: LibraryAccount, plan: UwPlan): Promise<{ ok: boolean; message: string; loginRequired: boolean; unclear?: boolean }> {
  if (!isUiwangUrl(plan.url)) return { ok: false, message: '의왕시 도서관이 아닌 주소로는 보내지 않아요', loginRequired: false };
  await activate(account);
  const r = await http(plan.url, { method: plan.method, data: plan.fields, referer: plan.referer, ajax: plan.kind === 'uwReserve', step: plan.kind === 'unmanned' ? '의왕 무인예약 전송' : '의왕 예약 전송' });
  // 5xx 는 신청이 들어간 뒤에 난 오류일 수도 있다 (안양과 같음)
  if (r.status >= 400) return { ok: false, message: `도서관 서버 오류 (HTTP ${r.status})`, loginRequired: false, ...(r.status >= 500 && { unclear: true }) };
  const res = parseUwResult(r.body);
  debugDecision(res.ok ? '의왕 신청 성공으로 판단' : res.unclear ? '의왕 신청 결과를 모름' : `의왕 신청 실패로 판단: ${maskNames(res.message)}`);
  if (!res.loginRequired) await saveSession(account.id, await captureCookies('uiwang'));
  return res;
}

/** 서버 결과에 권별 표 값이 없을 때(예전 캐시): 폰에서 의왕 검색을 한 번 해서 그 도서관 권의 값을 찾는다 */
async function findUwRefNow(account: LibraryAccount, book: { title: string; authors: string[]; isbn13: string | null }, libraryId: string): Promise<UwRef | null> {
  await activate(account);
  const r = await http(uiwangSearchUrl(book.title), { referer: `${UW_HOST}/jungang/index.do`, step: '의왕 검색' });
  const same = parseUiwangSearch(r.body).items.filter((c) => matchesBook(c, book));
  const hit = same.find((c) => c.ref && libraryBySiteName(c.library, 'uiwang')?.id === libraryId) ?? same.find((c) => c.ref);
  return hit?.ref ?? null;
}

/** 의왕 홈페이지 화면을 그 계정 로그인으로 앱 안에서 연다 (앱이 못 할 때) */
export const openUiwangInApp = (account: LibraryAccount, url: string) => openInApp(account, url);

// ---------- 비밀번호 바꾸기 (도서관이 정기 변경을 요구할 때) ----------

/**
 * 도서관 비밀번호 변경 화면을 그 계정 로그인으로 앱 안 브라우저에서 연다 (닫힐 때까지 기다림).
 * 주소는 안양시·의왕시 도서관 사이트(https)만. 바꾼 뒤 새 비밀번호를 앱에 다시 저장하는 건 화면(main.ts)이 묻는다.
 */
export function openPasswordChangeInApp(account: LibraryAccount, url: string): Promise<void> {
  if (!isLibraryHost(url)) return Promise.reject(new Error('도서관 주소만 열어요'));
  return withAccountLease(account.id, () => alone(async () => {
    const site = siteOf(account);
    await plant(account);
    const closed = new Promise<void>((resolve) => void InAppBrowser.addListener('browserClosed', () => resolve()));
    await InAppBrowser.openInWebView({ url, options: WEBVIEW_OPTIONS });
    await closed;
    InAppBrowser.removeAllListeners();
    debugNote({ step: '비밀번호 변경 화면', path: safePath(url), status: null, kind: 'inapp', length: 0, messages: ['닫음'] });
    if (await hasLibSession(site)) await saveSession(account.id, await captureCookies(site));
  }));
}

// ---------- 한 번에 한 계정 (쿠키 저장소가 하나라 안양·의왕·가족 계정이 겹치면 서로 로그인을 끊는다) ----------
export const readMyLibrary = (account: LibraryAccount, todayIso: string) => withAccountLease(account.id, async () => ({ status: keepUnreadable(account.status, (await readMyLibraryNow(account, todayIso)).status) }));
export const readMemberCard = (account: LibraryAccount) => withAccountLease(account.id, () => readMemberCardNow(account));
export const readLoanHistory = (account: LibraryAccount) => withAccountLease(account.id, () => readLoanHistoryNow(account));
export const prepareApply = (account: LibraryAccount, kind: 'interloan' | 'reservation', copy: { bookKey: string; regNo: string }, pickupName: string | null) =>
  withAccountLease(account.id, () => prepareApplyNow(account, kind, copy, pickupName));
export const submitApply = (account: LibraryAccount, plan: ApplyPlan) => withAccountLease(account.id, () => submitApplyNow(account, plan));
export const readInterloans = (account: LibraryAccount, member?: string) => withAccountLease(account.id, () => readInterloansNow(account, member));
export const prepareAction = (account: LibraryAccount, kind: ActionKind, title: string) => withAccountLease(account.id, () => prepareActionNow(account, kind, title));
export const runAction = (account: LibraryAccount, req: ActionRequest) => withAccountLease(account.id, () => runActionNow(account, req));
export const prepareUnmanned = (account: LibraryAccount, ref: UwRef, manageCode: string) => withAccountLease(account.id, () => prepareUnmannedNow(account, ref, manageCode));
export const prepareUwReserve = (account: LibraryAccount, ref: UwRef, manageCode: string) => withAccountLease(account.id, () => prepareUwReserveNow(account, ref, manageCode));
export const submitUw = (account: LibraryAccount, plan: UwPlan) => withAccountLease(account.id, () => submitUwNow(account, plan));
export const findUwRef = (account: LibraryAccount, book: { title: string; authors: string[]; isbn13: string | null }, libraryId: string) =>
  withAccountLease(account.id, () => findUwRefNow(account, book, libraryId));
export const openInApp = (account: LibraryAccount, url: string, retried = false) => withAccountLease(account.id, () => openInAppNow(account, url, retried));
export const relogin = (account: LibraryAccount) => withAccountLease(account.id, () => reloginOnce(account));
export const withSession = <T>(account: LibraryAccount, fn: () => Promise<T>) => withAccountLease(account.id, () => withSessionNow(account, fn));
