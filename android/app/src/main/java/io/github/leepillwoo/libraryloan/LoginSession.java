package io.github.leepillwoo.libraryloan;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.annotation.Nullable;
import org.json.JSONObject;

/**
 * 한 번의 자동 로그인 시도. AutoLoginPlugin(앱 화면)과 AutoHost(백그라운드)가 같이 쓴다.
 * - activity 가 있으면 앱 안 창(Dialog)으로 보여 주고, 없으면 창 없이(화면에 붙이지 않은 WebView) 돌린다.
 * - 아이디·비밀번호는 여기서 Vault 의 cred:<계정> 으로만 읽는다. 밖으로 돌려주지 않고 로그에도 안 남긴다.
 * - 안양: 도서관 → 안양시 통합로그인(SSO). 의왕: 의왕시 도서관 자체 회원 로그인(www.uwlib.or.kr, userId/password).
 *   시작 주소로 어느 쪽인지 정하고, 그 사이트 주소(https) 밖으로는 이동하지 않는다. 웹 페이지에 JS 브리지를 열지 않는다.
 * - 비밀번호가 틀렸거나(알림창), 화면 구조가 다르거나, 30초 안에 끝나지 않으면 실패로 돌려준다.
 * start() 는 메인 스레드에서 불러야 한다. 결과(Callback)도 메인 스레드에서 한 번만 온다.
 */
final class LoginSession {
    static final String LIB_HOST = "https://lib.anyang.go.kr/";
    static final String UW_HOST = "https://www.uwlib.or.kr/";
    private static final String SSO_LOGIN_VIEW = "https://newsso.anyang.go.kr/sso/usr/login/view";

    interface Callback {
        void done(boolean ok, String reason, @Nullable String message);
    }

    private final Context ctx;
    @Nullable private final Activity activity;
    private final String accountId;
    private final String startUrl;
    private final Callback cb;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String loginId;
    private String password;
    private Dialog dialog;
    private WebView web;
    private int attempts = 0;
    private boolean ssoStarted = false;
    private boolean done = false;
    private boolean uiwang = false;
    private int waits = 0;

    /**
     * 한 번에 하나만 로그인한다 (메인 스레드에서만 만짐). 쿠키 저장소가 하나라, 업데이트 직후처럼 앱 화면과
     * 백그라운드 실행이 동시에 로그인하면 서로 쿠키를 덮어 둘 다 실패하고 '로그인 풀림'으로 보였다.
     */
    @Nullable private static LoginSession running = null;

    LoginSession(Context ctx, @Nullable Activity activity, String accountId, String startUrl, Callback cb) {
        this.ctx = ctx;
        this.activity = activity;
        this.accountId = accountId;
        this.startUrl = startUrl;
        this.cb = cb;
    }

    static boolean validId(String id) {
        return id != null && id.matches("[A-Za-z0-9_-]{1,40}");
    }

    static String credKey(String accountId) {
        return "cred:" + accountId;
    }

    /** 자동 로그인을 시작해도 되는 주소: 안양시 도서관 또는 의왕시 도서관 */
    static boolean validStart(String url) {
        return url != null && (url.startsWith(LIB_HOST) || url.startsWith(UW_HOST));
    }

    void start() {
        if (!validId(accountId) || !validStart(startUrl)) {
            report(false, "invalid", null);
            return;
        }
        if (running != null && running != this) {
            // 다른 로그인이 끝날 때까지 1초씩 기다린다 (최대 40초, 한 번은 30초 안에 끝남)
            if (waits++ < 40) handler.postDelayed(this::start, 1000);
            else report(false, "busy", null);
            return;
        }
        running = this;
        uiwang = startUrl.startsWith(UW_HOST);
        // 저장된 정보가 없으면 '통합로그인 세션만으로' 다시 들어가 본다 (비밀번호 화면이 나오면 실패)
        String raw = Vault.get(ctx, credKey(accountId));
        if (raw == null && Vault.has(ctx, credKey(accountId))) {
            // 저장돼 있는데 지금 못 읽음 (키스토어 일시 오류). 비밀번호 없이 들어가 '비밀번호 필요'로 끝내지 않는다
            report(false, "vault_busy", null);
            return;
        }
        if (raw != null) {
            try {
                JSONObject o = new JSONObject(raw);
                loginId = o.getString("id");
                password = o.getString("pw");
            } catch (Exception e) {
                report(false, "cred_unreadable", "저장된 로그인 정보를 읽지 못했어요");
                return;
            }
        }

        if (activity != null) {
            dialog = new Dialog(activity, android.R.style.Theme_DeviceDefault_Light_NoActionBar);
            LinearLayout box = new LinearLayout(activity);
            box.setOrientation(LinearLayout.VERTICAL);
            TextView label = new TextView(activity);
            label.setText(loginId == null ? "도서관 로그인을 이어 가는 중이에요" : "도서관에 자동으로 로그인하는 중이에요");
            label.setTextSize(16);
            label.setPadding(48, 48, 48, 24);
            box.addView(label);
            web = new WebView(activity);
            box.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            dialog.setContentView(box);
            dialog.setOnCancelListener(d -> finish(false, "cancelled", null));
        } else {
            // 백그라운드: 창에 붙이지 않은 WebView (보이지 않음)
            web = new WebView(ctx);
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !allowed(request.getUrl());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (done || url == null) return;
                if (uiwang) {
                    onUiwangPage(view, url);
                    return;
                }
                if (url.startsWith(LIB_HOST + "intro/memberLogin.do")) {
                    // 도서관 로그인 안내 화면 → 안양시 통합 로그인으로 넘어가는 버튼과 같은 동작
                    if (!ssoStarted) {
                        ssoStarted = true;
                        view.evaluateJavascript("(function(){if(typeof fnLoginProc==='function'){fnLoginProc();return 'ok';}return 'nofn';})()", r -> {
                            if (r != null && !r.contains("ok")) finish(false, "structure", "memberLogin");
                        });
                    } else if (attempts > 0) {
                        finish(false, "login_failed", null);
                    }
                } else if (url.startsWith(LIB_HOST) && (url.contains("/mypage/myInfo.do") || attempts > 0)) {
                    // 로그인 뒤 도서관으로 돌아옴. 화면에 로그아웃 표시가 있을 때만 성공으로 본다
                    // (앱도 내 서재를 읽어 한 번 더 확인한다)
                    checkLoggedIn(view);
                } else if (url.startsWith(SSO_LOGIN_VIEW)) {
                    if (loginId == null) {
                        finish(false, "need_password", null);
                    } else if (attempts == 0) {
                        attempts++;
                        fill(view);
                    } else {
                        finish(false, "login_failed", null);
                    }
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                result.confirm();
                // 로그인 버튼을 누른 뒤 뜬 알림창 = 아이디·비밀번호 오류 등
                if (attempts > 0) finish(false, "alert", message);
                return true;
            }
        });
        handler.postDelayed(() -> finish(false, "timeout", null), 30000);
        if (dialog != null) dialog.show();
        web.loadUrl(startUrl);
    }

    /** 로그인 뒤 돌아온 화면에 로그아웃 표시가 있으면 성공 */
    private void checkLoggedIn(WebView view) {
        view.evaluateJavascript(
            "(function(){var h=document.documentElement?document.documentElement.innerHTML:'';" +
            "if(/로그아웃|memberLogout|logout\\.do/i.test(h))return 'in';" +
            "if(/로그인\\s*후\\s*이용|로그인이\\s*필요|redirectForm/.test(h))return 'out';return 'unknown';})()",
            r -> {
                if ("\"in\"".equals(r)) finish(true, "ok", null);
                else if ("\"out\"".equals(r)) finish(false, "not_logged_in", null);
                // 모르겠으면(조각 화면 등) 앱의 내 서재 확인에 맡긴다
                else finish(true, "ok", "unverified");
            });
    }

    /** 의왕: 로그인 화면(memberLogin.do)에서 아이디·비밀번호를 넣고 홈페이지의 fnLoginProc() 를 부른다 */
    private void onUiwangPage(WebView view, String url) {
        if (!url.startsWith(UW_HOST)) return;
        if (url.contains("memberLogin.do")) {
            if (loginId == null) finish(false, "need_password", null);
            else if (attempts == 0) {
                attempts++;
                String js =
                    "(function(){var f=document.loginForm||document.getElementById('loginForm');var i=document.getElementById('userId'),p=document.getElementById('password');" +
                    "if(!f||!i||!p)return 'nofield';i.value=" + JSONObject.quote(loginId) + ";p.value=" + JSONObject.quote(password) + ";" +
                    "if(typeof fnLoginProc==='function'){fnLoginProc();return 'ok';}return 'nofn';})()";
                view.evaluateJavascript(js, r -> {
                    if (r != null && !r.contains("ok")) finish(false, "structure", r);
                });
            } else finish(false, "login_failed", null);
        } else if (url.contains("memberLoginProc.do")) {
            // 로그인 처리 중 (다음 화면을 기다림)
        } else if (url.contains("/mypage/") || attempts > 0) {
            checkLoggedIn(view);
        }
    }

    private boolean allowed(Uri u) {
        String host = u.getHost();
        if (!"https".equals(u.getScheme()) || host == null) return false;
        if (uiwang) return host.equals("www.uwlib.or.kr") || host.equals("uwlib.or.kr");
        return host.equals("anyang.go.kr") || host.endsWith(".anyang.go.kr");
    }

    private void fill(WebView view) {
        String js =
            "(function(){var i=document.getElementById('login_id'),p=document.getElementById('login_pwd');" +
            "if(!i||!p)return 'nofield';i.value=" + JSONObject.quote(loginId) + ";p.value=" + JSONObject.quote(password) + ";" +
            "['input','change'].forEach(function(t){i.dispatchEvent(new Event(t,{bubbles:true}));p.dispatchEvent(new Event(t,{bubbles:true}));});" +
            "if(typeof loginProc==='function'){loginProc();return 'ok';}return 'nofn';})()";
        view.evaluateJavascript(js, r -> {
            if (r != null && !r.contains("ok")) finish(false, "structure", r);
        });
    }

    private void finish(boolean ok, String reason, @Nullable String message) {
        if (done) return;
        done = true;
        handler.removeCallbacksAndMessages(null);
        CookieManager.getInstance().flush();
        try {
            if (dialog != null) dialog.dismiss();
        } catch (Exception ignored) {}
        if (web != null) {
            web.stopLoading();
            web.destroy();
            web = null;
        }
        // 메모리에 든 비밀번호를 빨리 놓는다
        loginId = null;
        password = null;
        report(ok, reason, message);
    }

    private void report(boolean ok, String reason, @Nullable String message) {
        done = true;
        if (running == this) running = null;
        String m = message == null ? null : (message.length() > 120 ? message.substring(0, 120) : message);
        cb.done(ok, reason, m);
    }
}
