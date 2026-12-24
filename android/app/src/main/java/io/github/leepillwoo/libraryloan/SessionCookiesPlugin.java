package io.github.leepillwoo.libraryloan;

import android.webkit.CookieManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

/**
 * 도서관 로그인 세션 쿠키를 계정별로 저장·교체하기 위한 아주 작은 플러그인.
 * CapacitorCookies.getCookies 는 document.cookie 를 읽어서 HttpOnly 세션 쿠키(JSESSIONID)를 못 본다.
 * 비밀번호는 다루지 않는다(자동 로그인은 AutoLoginPlugin). 쿠키 문자열만 읽고 쓴다.
 * 계정별로 보관하는 쿠키는 vault* 로 안드로이드 키스토어(AES-GCM, 키는 기기 밖으로 못 나감)로 암호화해 앱 전용 저장소에 둔다.
 */
@CapacitorPlugin(name = "SessionCookies")
public class SessionCookiesPlugin extends Plugin {

    /** url 에 보내질 쿠키 전체 ("a=1; b=2"), HttpOnly 포함 */
    @PluginMethod
    public void get(PluginCall call) {
        String url = call.getString("url");
        if (url == null) {
            call.reject("url 필요");
            return;
        }
        String cookie = CookieManager.getInstance().getCookie(url);
        JSObject ret = new JSObject();
        ret.put("cookie", cookie == null ? "" : cookie);
        call.resolve(ret);
    }

    /** url 에 "name=value" 쿠키들을 심는다 (세션 쿠키로) */
    @PluginMethod
    public void set(PluginCall call) {
        String url = call.getString("url");
        JSArray list = call.getArray("cookies");
        if (url == null || list == null) {
            call.reject("url, cookies 필요");
            return;
        }
        CookieManager cm = CookieManager.getInstance();
        try {
            for (int i = 0; i < list.length(); i++) {
                cm.setCookie(url, list.getString(i) + attributes(url));
            }
        } catch (JSONException e) {
            call.reject("cookies 형식 오류");
            return;
        }
        cm.flush();
        call.resolve();
    }

    /** 쿠키를 심을 때 붙일 속성. 경로는 url 의 경로 (안양 통합로그인은 Path=/sso 쿠키라 / 로 심으면 같은 이름이 둘이 된다) */
    static String attributes(String url) {
        String path = null;
        try {
            path = java.net.URI.create(url).getPath();
        } catch (IllegalArgumentException ignored) {}
        if (path == null) path = "";
        while (path.endsWith("/")) path = path.substring(0, path.length() - 1);
        return "; Path=" + (path.isEmpty() ? "/" : path) + "; Secure";
    }

    /** 앱의 모든 쿠키를 지운다 (계정 바꾸기·새 계정 로그인 전에) */
    @PluginMethod
    public void clear(PluginCall call) {
        CookieManager cm = CookieManager.getInstance();
        cm.removeAllCookies(ok -> {
            cm.flush();
            call.resolve();
        });
    }

    // ---------- 암호화 보관함 (계정별 세션 쿠키). 자동 로그인 정보(cred:*)는 JS 로 꺼낼 수 없다 ----------
    // msc:* 학원 학생 이름·전화, purple:* 퍼플아카데미 아이디·비밀번호 (폰에서 퍼플 서버로 직접 로그인할 때만 꺼냄)
    private static boolean allowedKey(String key) {
        return key != null && (key.startsWith("cookies:") || key.startsWith("msc:") || key.startsWith("purple:"));
    }

    @PluginMethod
    public void vaultSet(PluginCall call) {
        String key = call.getString("key");
        String value = call.getString("value");
        if (!allowedKey(key) || value == null) {
            call.reject("key, value 필요");
            return;
        }
        try {
            Vault.put(getContext(), key, value);
            call.resolve();
        } catch (Exception e) {
            call.reject("보관하지 못했어요");
        }
    }

    @PluginMethod
    public void vaultGet(PluginCall call) {
        String key = call.getString("key");
        JSObject ret = new JSObject();
        ret.put("value", allowedKey(key) ? Vault.get(getContext(), key) : null);
        call.resolve(ret);
    }

    @PluginMethod
    public void vaultRemove(PluginCall call) {
        String key = call.getString("key");
        if (allowedKey(key)) Vault.remove(getContext(), key);
        call.resolve();
    }
}
