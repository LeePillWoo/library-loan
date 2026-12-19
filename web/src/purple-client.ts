// 퍼플아카데미 추천도서 가져오기 (APK 전용, '가져오기'를 눌렀을 때만).
// - 아이디·비밀번호는 폰 키스토어 보관함('purple:<계정 id>')에만. 이 폰에서 퍼플 서버로 바로 보낸다(우리 서버를 거치지 않음).
// - 로그인하면 퍼플 서버가 httpOnly 쿠키를 준다. 네이티브 HTTP(CapacitorHttp)는 앱의 쿠키 저장소를 같이 써서 다음 요청에 저절로 붙는다.
// - 순서: 목록 → 401 이면 /auths/refresh → 그래도 401 이면 저장된 아이디·비밀번호로 조용히 다시 로그인 → 목록.
// - 퍼플 서버 CORS 는 웹 앱 주소만 허용한다. 네이티브 요청엔 CORS 가 없지만, 막힐 때를 대비해 웹 앱과 같은 Origin·Referer 를 붙인다.
// - 실패 원인은 디버그 기록에 구조만(아이디는 가림, 학생 정보·토큰 없음). 백업·문제 내용 복사·서버에는 아이디·비밀번호가 안 들어간다.
import { CapacitorHttp, registerPlugin } from '@capacitor/core';
import { PURPLE_API, PURPLE_LIST_PATH, PURPLE_ORIGIN, parsePurpleList, purpleProblem, purpleShape, type PurpleBook } from '../../src/sources/purple.ts';
import { debugDecision, debugNote } from './library.ts';

interface VaultPlugin {
  vaultSet(o: { key: string; value: string }): Promise<void>;
  vaultGet(o: { key: string }): Promise<{ value: string | null }>;
  vaultRemove(o: { key: string }): Promise<void>;
}
let Vault: VaultPlugin = registerPlugin<VaultPlugin>('SessionCookies');

/** HTTP 한 번. 앱: CapacitorHttp(앱 쿠키 저장소), 백그라운드: AutoHost(자바, 같은 쿠키 저장소) */
type PurpleRequest = (o: { url: string; method: 'GET' | 'POST'; headers: Record<string, string>; json?: unknown }) => Promise<{ status: number; body: string }>;
let http: PurpleRequest = async (o) => {
  const r = await CapacitorHttp.request({ url: o.url, method: o.method, headers: o.headers, data: o.json, responseType: 'text', connectTimeout: 15000, readTimeout: 20000 });
  return { status: r.status, body: typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? '') };
};

/** 백그라운드(화면 없는 WebView, auto-entry.ts)에서 플러그인 대신 쓸 것 */
export function usePurpleHost(h: { request: PurpleRequest; vaultGet: (key: string) => Promise<string | null> }) {
  http = h.request;
  Vault = { vaultGet: async ({ key }) => ({ value: await h.vaultGet(key) }), vaultSet: async () => {}, vaultRemove: async () => {} };
}
const key = (accountId: string) => `purple:${accountId}`;

/** 로그인 응답에 토큰이 같이 오면(쿠키 대신) 메모리에만 둔다 */
const tokens = new Map<string, string>();

interface Secret {
  id: string;
  /** 로그인 유지가 꺼져 있으면 없음 */
  pw?: string;
}

async function readSecret(accountId: string): Promise<Secret | null> {
  const raw = (await Vault.vaultGet({ key: key(accountId) })).value;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Secret;
  } catch {
    return null;
  }
}

/**
 * 퍼플 쿠키는 앱 쿠키 저장소에 하나뿐이라(형제가 각자 계정이면 섞인다) 지금 쿠키가 어느 계정 것인지 적어 둔다.
 * 우리 계정 id(무작위)만 적고 퍼플 아이디는 적지 않는다. 다른 계정이면 목록 전에 먼저 로그인한다.
 */
const OWNER_KEY = 'll:v1:purple-session-owner';
const sessionOwner = () => localStorage.getItem(OWNER_KEY);
const setSessionOwner = (id: string | null) => (id ? localStorage.setItem(OWNER_KEY, id) : localStorage.removeItem(OWNER_KEY));

/** 아이디(+로그인 유지면 비밀번호) 저장. 아이디가 바뀌었을 수 있으니 다음엔 새로 로그인 */
export async function savePurpleSecret(accountId: string, loginId: string, password: string | null): Promise<void> {
  const s: Secret = { id: loginId.trim() };
  if (password) s.pw = password;
  await Vault.vaultSet({ key: key(accountId), value: JSON.stringify(s) });
  if (sessionOwner() === accountId) setSessionOwner(null);
  tokens.delete(accountId);
}
/** 아이디는 그대로 두고 비밀번호만 바꾸거나(로그인 유지 켜기) 지운다(끄기). 아이디가 없으면 false */
export async function setPurplePassword(accountId: string, password: string | null): Promise<boolean> {
  const s = await readSecret(accountId);
  if (!s?.id) return false;
  await Vault.vaultSet({ key: key(accountId), value: JSON.stringify(password ? { id: s.id, pw: password } : { id: s.id }) });
  return true;
}
export async function removePurpleSecret(accountId: string): Promise<void> {
  await Vault.vaultRemove({ key: key(accountId) });
  if (sessionOwner() === accountId) setSessionOwner(null);
  tokens.delete(accountId);
}
/** 같은 아이디 계정 알아보기·구분용 (화면에서 비교만 하고 저장하지 않음) */
export async function purpleLoginOf(accountId: string): Promise<{ login: string; hasPassword: boolean } | null> {
  const s = await readSecret(accountId);
  return s?.id ? { login: s.id, hasPassword: !!s.pw } : null;
}
export async function purpleSecretState(accountId: string): Promise<{ saved: boolean; password: boolean }> {
  const s = await readSecret(accountId);
  return { saved: !!s?.id, password: !!s?.pw };
}


function tokenOf(body: string): string | null {
  try {
    const o = JSON.parse(body) as Record<string, unknown>;
    const d = (o.data && typeof o.data === 'object' ? o.data : o) as Record<string, unknown>;
    const t = d.accessToken ?? d.token ?? o.accessToken;
    return typeof t === 'string' && t.length > 10 ? t : null;
  } catch {
    return null;
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(step: 'login' | 'refresh' | 'list', accountId: string, path: string, method: 'GET' | 'POST', data: unknown, secrets: string[], origin = true): Promise<{ status: number; body: string }> {
  const url = `${PURPLE_API}${path}`;
  const headers: Record<string, string> = { Accept: 'application/json, text/plain, */*' };
  if (origin) Object.assign(headers, { Origin: PURPLE_ORIGIN, Referer: `${PURPLE_ORIGIN}/` });
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  const t = tokens.get(accountId);
  if (t && step !== 'login') headers.Authorization = `Bearer ${t}`;
  let status = 0;
  let body = '';
  try {
    const r = await http({ url, method, headers, json: data });
    status = r.status;
    body = r.body;
  } catch (e) {
    debugNote({ step: `퍼플 ${step}`, path: new URL(url).host + new URL(url).pathname, status: null, kind: 'error', length: 0, messages: [String((e as Error)?.message ?? e).slice(0, 80)] });
    return { status: 0, body: '' };
  }
  const s = purpleShape(step, url, status, body, secrets);
  debugNote({ step: `퍼플 ${step}${origin ? '' : ' (Origin 없이)'}`, path: s.path, status: s.status, kind: s.kind, length: s.length, messages: s.messages });
  // Origin 을 붙였는데 막히면 한 번만 빼고 다시
  if (status === 403 && origin) {
    debugDecision('퍼플 403 → Origin·Referer 없이 한 번 더');
    await wait(300);
    return call(step, accountId, path, method, data, secrets, false);
  }
  return { status, body };
}

async function login(accountId: string, loginId: string, password: string): Promise<void> {
  const r = await call('login', accountId, '/auths/login', 'POST', { loginId, password }, [loginId]);
  if (r.status < 200 || r.status >= 300) {
    debugDecision(`퍼플 로그인 실패 (${r.status})`);
    throw new Error(purpleProblem(r.status, 'login'));
  }
  const t = tokenOf(r.body);
  if (t) tokens.set(accountId, t);
  else tokens.delete(accountId);
  setSessionOwner(accountId);
}

/**
 * 추천도서 목록을 가져온다. 로그인 유지가 꺼져 있으면 password 를 이번에만 받아 쓴다(저장 안 함).
 * 비밀번호가 필요한데 없으면 'need-password' 를 던진다.
 */
export async function fetchPurpleBooks(accountId: string, passwordOnce?: string): Promise<PurpleBook[]> {
  const secret = await readSecret(accountId);
  if (!secret?.id) throw new Error('퍼플 아이디를 다시 넣어 주세요');
  const secrets = [secret.id];
  const list = () => call('list', accountId, PURPLE_LIST_PATH, 'GET', undefined, secrets);
  const password = passwordOnce ?? secret.pw;
  // 이번에 비밀번호를 받았거나 지금 쿠키가 다른 계정 것이면 먼저 로그인
  let r: { status: number; body: string };
  const mine = sessionOwner() === accountId;
  if (!passwordOnce && !mine && !password) {
    debugDecision('퍼플 쿠키가 다른 계정 것 · 로그인 유지 꺼짐 → 비밀번호 묻기');
    throw new Error('need-password');
  }
  if (passwordOnce || !mine) {
    await login(accountId, secret.id, password!);
    r = await list();
  } else {
    r = await list();
    if (r.status === 401) {
      await wait(300);
      const f = await call('refresh', accountId, '/auths/refresh', 'POST', {}, secrets);
      if (f.status >= 200 && f.status < 300) {
        const t = tokenOf(f.body);
        if (t) tokens.set(accountId, t);
        await wait(300);
        r = await list();
      }
    }
    if (r.status === 401) {
      if (!password) {
        debugDecision('퍼플 세션 없음 · 로그인 유지 꺼짐 → 비밀번호 묻기');
        throw new Error('need-password');
      }
      debugDecision('퍼플 세션 없음 → 저장된 정보로 다시 로그인');
      await wait(300);
      await login(accountId, secret.id, password);
      await wait(300);
      r = await list();
    }
  }
  if (r.status < 200 || r.status >= 300) {
    debugDecision(`퍼플 목록 실패 (${r.status})`);
    throw new Error(purpleProblem(r.status, 'list'));
  }
  try {
    return parsePurpleList(r.body);
  } catch (e) {
    debugDecision(`퍼플 목록을 못 읽음: ${(e as Error).message}`);
    throw e;
  }
}
