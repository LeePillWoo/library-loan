package io.github.leepillwoo.libraryloan;

import android.app.Dialog;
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
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

/**
 * 자동 로그인 (계정별로 사용자가 켰을 때만).
 * - 아이디·비밀번호는 Vault(안드로이드 키스토어 AES-GCM)에 cred:<계정> 으로만 둔다. JS 로 다시 꺼내는 메서드는 없다.
 * - 세션이 끊기면 이 플러그인이 안양시 로그인 화면을 앱 안 창으로 열고, 아이디·비밀번호 칸을 채워 로그인 버튼을 누른다.
 * - 안양시 주소(https, *.anyang.go.kr) 밖으로는 이동하지 않는다. 웹 페이지에 JS 브리지를 열지 않는다.
 * - 비밀번호가 틀렸거나(알림창), 화면 구조가 다르거나, 30초 안에 끝나지 않으면 실패로 돌려주고, 앱은 수동 로그인 화면을 연다.
 */
@CapacitorPlugin(name = "AutoLogin")
public class AutoLoginPlugin extends Plugin {
    private static final String LIB_HOST = "https://lib.anyang.go.kr/";
    private static final String SSO_LOGIN_VIEW = "https://newsso.anyang.go.kr/sso/usr/login/view";

    private static String credKey(String accountId) {
        return "cred:" + accountId;
    }

    private static boolean validId(String id) {
        return id != null && id.matches("[A-Za-z0-9_-]{1,40}");
    }

    @PluginMethod
    public void saveCredentials(PluginCall call) {
        String accountId = call.getString("accountId");
        String loginId = call.getString("loginId");
        String password = call.getString("password");
        if (!validId(accountId) || loginId == null || loginId.isEmpty() || password == null || password.isEmpty()) {
            call.reject("아이디와 비밀번호를 넣어 주세요");
            return;
        }
        try {
            JSONObject o = new JSONObject();
            o.put("id", loginId);
            o.put("pw", password);
            Vault.put(getContext(), credKey(accountId), o.toString());
            call.resolve();
        } catch (Exception e) {
            call.reject("저장하지 못했어요");
        }
    }

    @PluginMethod
    public void hasCredentials(PluginCall call) {
        String accountId = call.getString("accountId");
        JSObject ret = new JSObject();
        ret.put("saved", validId(accountId) && Vault.has(getContext(), credKey(accountId)));
        call.resolve(ret);
    }

    @PluginMethod
    public void removeCredentials(PluginCall call) {
        String accountId = call.getString("accountId");
        if (validId(accountId)) Vault.remove(getContext(), credKey(accountId));
        call.resolve();
    }

    @PluginMethod
    public void login(PluginCall call) {
        String accountId = call.getString("accountId");
        String startUrl = call.getString("startUrl", "");
        if (!validId(accountId) || startUrl == null || !startUrl.startsWith(LIB_HOST)) {
            call.reject("잘못된 요청");
            return;
        }
        // 저장된 정보가 없으면 '통합로그인 세션만으로' 다시 들어가 본다 (비밀번호 화면이 나오면 실패)
        String raw = Vault.get(getContext(), credKey(accountId));
        String id = null;
        String pw = null;
        if (raw != null) {
            try {
                JSONObject o = new JSONObject(raw);
                id = o.getString("id");
                pw = o.getString("pw");
            } catch (Exception e) {
                call.reject("저장된 로그인 정보를 읽지 못했어요");
                return;
            }
        }
        final String loginId = id;
        final String password = pw;
        getActivity().runOnUiThread(() -> new Session(call, startUrl, loginId, password).start());
    }

    /** 한 번의 자동 로그인 시도 */
    private class Session {
        private final PluginCall call;
        private final String startUrl;
        private final String loginId;
        private final String password;
        private final Handler handler = new Handler(Looper.getMainLooper());
        private Dialog dialog;
        private WebView web;
        private int attempts = 0;
        private boolean ssoStarted = false;
        private boolean done = false;

        Session(PluginCall call, String startUrl, String loginId, String password) {
            this.call = call;
            this.startUrl = startUrl;
            this.loginId = loginId;
            this.password = password;
        }

        void start() {
            dialog = new Dialog(getActivity(), android.R.style.Theme_DeviceDefault_Light_NoActionBar);
            LinearLayout box = new LinearLayout(getActivity());
            box.setOrientation(LinearLayout.VERTICAL);
            TextView label = new TextView(getActivity());
            label.setText(loginId == null ? "도서관 로그인을 이어 가는 중이에요" : "도서관에 자동으로 로그인하는 중이에요");
            label.setTextSize(16);
            label.setPadding(48, 48, 48, 24);
            box.addView(label);
            web = new WebView(getActivity());
            box.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            dialog.setContentView(box);
            dialog.setOnCancelListener(d -> finish(false, "cancelled", null));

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
                        // 로그인 뒤 도서관으로 돌아옴. 진짜 로그인됐는지는 앱이 내 서재를 읽어 확인한다
                        finish(true, "ok", null);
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
            dialog.show();
            web.loadUrl(startUrl);
        }

        private boolean allowed(Uri u) {
            String host = u.getHost();
            return "https".equals(u.getScheme()) && host != null && (host.equals("anyang.go.kr") || host.endsWith(".anyang.go.kr"));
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

        private void finish(boolean ok, String reason, String message) {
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
            }
            JSObject ret = new JSObject();
            ret.put("ok", ok);
            ret.put("reason", reason);
            if (message != null) ret.put("message", message.length() > 120 ? message.substring(0, 120) : message);
            call.resolve(ret);
        }
    }
}
