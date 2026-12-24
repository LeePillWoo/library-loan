package io.github.leepillwoo.libraryloan;

import static org.junit.Assert.*;

import org.junit.Test;

public class LoginSessionTest {
    // 문구·결과 코드는 newsso.anyang.go.kr 로그인 화면의 공개 스크립트(login.js) 그대로 (2026-12-24)
    @Test
    public void onlyTheDuplicateLoginQuestionIsAccepted() {
        assertTrue(LoginSession.DUPLICATE_LOGIN_TEXT.matcher("[192.0.2.1] IP 에서 접속중인 계정입니다.\n\n이전 접속을 종료하고 계속 진행하시겠습니까?").find());
        assertFalse(LoginSession.DUPLICATE_LOGIN_TEXT.matcher("동일한 권한을 소유한 관리자가 접속중입니다.\n\n접속중인 관리자의 접속을 종료하고 계속 진행하시겠습니까?").find());
        assertFalse(LoginSession.DUPLICATE_LOGIN_TEXT.matcher("비밀번호를 지금 변경하시겠습니까?").find());
    }

    @Test
    public void codesThatNeedAPersonStop() {
        assertEquals("password_change", LoginSession.ssoStop("SS0008"));
        assertEquals("consent", LoginSession.ssoStop("SS0007"));
        assertEquals("wrong_password", LoginSession.ssoStop("EAU002"));
        assertNull(LoginSession.ssoStop("SS0001"));
        assertNull(LoginSession.ssoStop("SS0009"));
        assertNull(LoginSession.ssoStop(""));
    }

    @Test
    public void cookiesArePlantedOnTheirOwnPath() {
        assertEquals("; Path=/; Secure", SessionCookiesPlugin.attributes("https://lib.anyang.go.kr"));
        assertEquals("; Path=/sso; Secure", SessionCookiesPlugin.attributes("https://newsso.anyang.go.kr/sso/"));
    }
}

    @Test
    public void uiwangHttpAddressesOpenAsHttps() throws Exception {
        assertEquals("https://www.uwlib.or.kr/intro/index.do?a=1", LoginSession.uiwangHttps("http://www.uwlib.or.kr/intro/index.do?a=1"));
        assertEquals("https://www.uwlib.or.kr/intro/index.do", LoginSession.uiwangHttps("http://uwlib.or.kr/intro/index.do"));
        assertNull(LoginSession.uiwangHttps("https://www.uwlib.or.kr/intro/index.do"));
        assertNull(LoginSession.uiwangHttps("http://www.uwlib.or.kr.example.org/"));
        assertEquals("https://www.uwlib.or.kr/a?b=1", AutoHost.secure(new java.net.URL("http://www.uwlib.or.kr/a?b=1")).toString());
        assertEquals("http://example.org/", AutoHost.secure(new java.net.URL("http://example.org/")).toString());
    }

    @Test
    public void onlyRealRejectionsStopUiwangLogin() {
        // 2026-12 에 확인한 문구
        assertTrue(LoginSession.UW_REJECT_TEXT.matcher("로그인 정보가 올바르지 않거나 가입된 회원이 아닙니다.").find());
        // 로그인 뒤에도 뜰 수 있는 안내 (지어낸 예) → 내 서재로 확인
        assertFalse(LoginSession.UW_REJECT_TEXT.matcher("회원정보를 최신으로 바꿔 주세요.").find());
        assertTrue(LoginSession.PW_CHANGE_TEXT.matcher("비밀번호를 변경한 지 2개월이 지났습니다.").find());
        assertTrue(LoginSession.PW_CHANGE_URL.matcher("/intro/menu/10009/program/30039/memberPwdModifyCheck.do").find());
    }
}
