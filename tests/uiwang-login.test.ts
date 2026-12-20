import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

// 실제 WebView에 주입하는 함수로 페이지 로드 순서를 재현한다.
const java = readFileSync('android/app/src/main/java/io/github/leepillwoo/libraryloan/LoginSession.java', 'utf8');
const script = java.split('UW_SUBMIT = """')[1]!.split('"""')[0]!;
function page() {
  const loginForm = { userId: { value: '' }, password: { value: '' } };
  const location = { origin: 'https://www.uwlib.or.kr', pathname: '/intro/program/memberLogin.do' };
  const document = { loginForm };
  const fnLoginProc = vi.fn();
  const submit = runInNewContext(script, { document, location, fnLoginProc });
  return { loginForm, location, document, fnLoginProc, submit };
}

it('입력 후 사이트의 일반 로그인 함수를 한 번 호출한다', () => {
  const { submit, fnLoginProc, loginForm } = page();
  expect(submit('fake', 'example')).toBe('ok');
  expect(loginForm.userId.value).toBe('fake');
  expect(loginForm.password.value).toBe('example');
  expect(fnLoginProc).toHaveBeenCalledOnce();
});

it('입력칸이 없으면 제출하지 않고 구조 오류를 준다', () => {
  const { submit, document, fnLoginProc } = page();
  Object.assign(document.loginForm, { password: null });
  expect(submit('fake', 'example')).toBe('structure');
  expect(fnLoginProc).not.toHaveBeenCalled();
});

it('출처나 경로가 바뀌면 입력하지 않는다', () => {
  const { submit, location, loginForm, fnLoginProc } = page();
  location.pathname = '/intro/index.do';
  expect(submit('fake', 'example')).toBe('structure');
  location.pathname = '/intro/program/memberLogin.do';
  location.origin = 'https://example.org';
  expect(submit('fake', 'example')).toBe('structure');
  expect(loginForm.password.value).toBe('');
  expect(fnLoginProc).not.toHaveBeenCalled();
});
