package io.github.leepillwoo.libraryloan;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.graphics.Bitmap;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.annotation.Nullable;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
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
        /** submitted: 이번에 아이디·비밀번호를 실제로 보냈는지 (계정 잠김 방지 횟수 세기용) */
        void done(boolean ok, String reason, @Nullable String message, String steps, boolean submitted);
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
    /** 의왕은 처리 화면 이후 내 서재 확인을 한 번만 한다. */
    private boolean verifying = false;
    private boolean procSeen = false;
    /** 지나간 화면 경로 (진단용, 호스트·쿼리 없이 마지막 조각만) */
    private final List<String> trail = new ArrayList<>();
    /** 로그인 뒤 '비밀번호를 바꿀 때가 됐어요' 같은 안내가 떴나 (로그인은 될 수 있음) */
    @Nullable private String pwNotice = null;
    /** 의왕: 로그인 뒤 넘어간 비밀번호 변경 화면, 거절인지 모르는 알림 (내 서재 확인이 안 될 때 이유로 쓴다) */
    @Nullable private String pwPage = null;
    @Nullable private String uwNotice = null;
    /** 안양: 통합로그인이 아이디·비밀번호를 받아 줌. 이 뒤의 실패는 비밀번호 문제가 아니다 */
    private boolean accepted = false;
    /** 화면이 새로 열리기 시작한 횟수와, 마지막으로 우리가 손댄(입력·확인) 때의 횟수. 같은 화면의 '다 열림'이 두 번 와도 헷갈리지 않게 */
    private int moves = 0;
    private int movesAtAction = 0;
    /** 안양: 지나간 화면이 돌려준 서버 오류 (없으면 0) */
    private int serverError = 0;
    private long startedAt = 0;

    /** 비밀번호 바꾸라는 안내 문구 (틀림이 아니라 정기 변경) */
    static final Pattern PW_CHANGE_TEXT = Pattern.compile("비밀번호.{0,30}(변경.{0,12}(필요|하셔야|해\\s*주|바랍|권장|안내|하시기|하세요|대상)|경과|지났|만료)|\\d+\\s*(개월|일)\\s*(이상|동안|이)?.{0,20}(변경|경과)");
    /**
     * 안양 통합로그인: '[…] IP 에서 접속중인 계정입니다. 이전 접속을 종료하고 계속 진행하시겠습니까?'
     * 전에 앱이 만든 로그인이 서버에 남아 있으면 뜬다. 취소하면 화면이 그대로 멈춘다 → 사람이 하듯 '확인'으로 이어 간다.
     */
    static final Pattern DUPLICATE_LOGIN_TEXT = Pattern.compile("접속\\s*중인\\s*계정[\\s\\S]*이전\\s*접속을\\s*종료");
    /**
     * 의왕: 로그인을 받아 주지 않았다는 알림창. 확인한 문구는 '로그인 정보가 올바르지 않거나 가입된 회원이 아닙니다.' 하나고 나머지는 흔한 변형.
     * 여기 없는 알림(회원정보 확인·동의 안내 등)은 로그인이 된 뒤에도 뜰 수 있어 거절로 단정하지 않고 내 서재로 확인한다.
     */
    static final Pattern UW_REJECT_TEXT = Pattern.compile("올바르지|일치하지|맞지\\s*않|틀렸|틀립|잘못|회원이\\s*아닙|존재하지\\s*않|등록되지\\s*않|잠금|잠겼|잠김|횟수|실패|오류|보안\\s*문자|입력");
    /** 비밀번호 변경 화면 주소 */
    static final Pattern PW_CHANGE_URL = Pattern.compile("(?i)(pw|pwd|passw(or)?d)[^?]*(chg|change|modify|update|expire)|(chg|change|modify|update|expire)[^?]*(pw|pwd|passw(or)?d)");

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
        startedAt = android.os.SystemClock.elapsedRealtime();
        uiwang = startUrl.startsWith(UW_HOST);
        // 저장된 정보가 없으면 '통합로그인 세션만으로' 다시 들어가 본다 (비밀번호 화면이 나오면 실패)
        Vault.ReadResult credentials = Vault.read(ctx, credKey(accountId));
        if (credentials.error() != null) {
            report(false, credentials.error(), null);
            return;
        }
        String raw = credentials.value();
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
                report(false, "vault_format", null);
                return;
            }
        }

        if (activity != null) {
            dialog = new Dialog(activity, android.R.style.Theme_DeviceDefault_Light_NoActionBar);
            LinearLayout box = new LinearLayout(activity);
            box.setOrientation(LinearLayout.VERTICAL);
            TextView label = new TextView(activity);
            label.setText(loginId == null ? "도서관 로그인을 이어 가는 중이에요. 몇 초만 기다려 주세요 (화면은 누르지 않아도 돼요)" : "자동으로 로그인하는 중이에요. 몇 초만 기다려 주세요 (화면은 누르지 않아도 돼요)");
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
        // 삼성패스·구글 자동완성이 이 창의 아이디·비밀번호를 저장하겠다고 나서지 않게
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);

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
                // 의왕 서버는 이동할 주소를 http:// 로 준다. 막으면 로그인하고도 화면이 멈추므로 같은 주소를 https 로 연다
                String to = request.getUrl().toString();
                String secure = !request.isForMainFrame() ? null : uiwang ? uiwangHttps(to) : anyangHttps(to);
                if (request.isForMainFrame()) moves++;
                if (secure != null) {
                    view.loadUrl(secure);
                    return true;
                }
                boolean block = !allowed(request.getUrl());
                if (block && !uiwang && request.isForMainFrame()) note("막은 주소");
                return block;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                moves++;
                if (uiwang && url != null && url.startsWith(UW_HOST) && "memberLoginProc.do".equals(Uri.parse(url).getLastPathSegment())) {
                    procSeen = true;
                    step("처리 시작");
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
                // 안양도: 인터넷이 끊겼으면 30초를 기다리지 않고 바로 알린다
                if (request.isForMainFrame()) finish(false, "site_error", null);
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, android.webkit.WebResourceResponse response) {
                if (uiwang && request.isForMainFrame()) finish(false, "site_error", "HTTP " + response.getStatusCode());
                // 안양은 여러 서버를 거친다: 적어 두고, 끝내 로그인이 안 되면 그 이유로 말한다
                else if (request.isForMainFrame() && response.getStatusCode() >= 500) {
                    serverError = response.getStatusCode();
                    note("HTTP " + serverError);
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                // 메모리 부족 등으로 화면 엔진이 죽음. 그대로 두면 앱까지 꺼진다
                finish(false, "webview_gone", null);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (done || url == null) return;
                if (uiwang && !url.equals(view.getUrl())) return;
                if (!uiwang) note(url);
                if ((attempts > 0 || procSeen) && isPwChangeUrl(url)) {
                    if (!uiwang) {
                        if (verifying && moves <= movesAtAction) return;
                        pwPage = pageAddress(url);
                        // 비밀번호는 맞았음: 바꾸라고 권하는 화면일 뿐일 수 있다 → 내 서재가 열리면 그대로 쓴다
                        if (accepted && !verifying) {
                            pwNotice = "비밀번호 변경 화면";
                            verifyAnyang();
                            return;
                        }
                    } else if (!verifying) {
                        // 의왕은 로그인이 된 채로 변경을 권하는 화면일 수 있다 → 내 서재가 열리면 성공 + 안내만
                        pwNotice = "비밀번호 변경 화면";
                        pwPage = pageAddress(url);
                        verifyUiwang();
                        return;
                    }
                    // 비밀번호 정기 변경 화면으로 넘어감 → 사람이 바꿔야 한다 (그 화면 주소를 돌려줘 앱 안 브라우저로 연다)
                    finish(false, "password_change", pageAddress(url));
                    return;
                }
                if (uiwang) {
                    onUiwangPage(view, url);
                    return;
                }
                onAnyangPage(view, url);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                result.confirm();
                if (uiwang && verifying && message != null && message.contains("로그인 후")) {
                    uiwangNotLoggedIn();
                    return true;
                }
                if (!uiwang && verifying) {
                    if (message != null && message.contains("로그인 후")) anyangNotLoggedIn();
                    return true;
                }
                if (attempts == 0 && !procSeen) return true;
                // 비밀번호 정기 변경 안내는 로그인이 된 뒤에도 뜬다 → 기억만 하고 다음 화면을 본다
                if (message != null && PW_CHANGE_TEXT.matcher(message).find()) {
                    pwNotice = message;
                    if (uiwang) verifySoon();
                    return true;
                }
                if (uiwang && message != null && !UW_REJECT_TEXT.matcher(message).find()) {
                    step("안내");
                    uwNotice = message;
                    verifySoon();
                    return true;
                }
                if (!uiwang && accepted) {
                    // 비밀번호는 이미 받아 줬다 → 거절이 아니라 도서관 쪽 안내. 내 서재로 확인한다
                    note("안내");
                    settle(SETTLE_MS);
                    return true;
                }
                // 로그인 버튼을 누른 뒤 뜬 알림창 = 아이디·비밀번호 오류 등
                step("알림");
                finish(false, "alert", message);
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                if (!uiwang && attempts > 0 && message != null && DUPLICATE_LOGIN_TEXT.matcher(message).find()) {
                    note("이전접속종료");
                    result.confirm();
                    return true;
                }
                // '지금 비밀번호를 바꿀까요?' 같은 물음: 자동 로그인은 '나중에'(취소)로 넘기고 안내만 기억한다
                if (message != null && PW_CHANGE_TEXT.matcher(message).find()) pwNotice = message;
                result.cancel();
                return true;
            }
        });
        handler.postDelayed(() -> {
            if (uiwang) finish(false, "site_timeout", attempts == 0 && !procSeen ? "로그인 화면" : "로그인 결과");
            else if (serverError > 0) finish(false, "site_error", "HTTP " + serverError);
            else finish(false, "timeout", null);
        }, 30000);
        if (dialog != null) dialog.show();
        web.loadUrl(startUrl);
        step("화면 요청");
    }

    /** 로그인 뒤 돌아온 화면에 로그아웃 표시가 있으면 성공 */
    private void checkLoggedIn(WebView view) {
        view.evaluateJavascript(
            "(function(){var h=document.documentElement?document.documentElement.innerHTML:'';" +
            "if(/로그아웃|memberLogout|logout\\.do/i.test(h))return 'in';" +
            "if(/로그인\\s*후\\s*이용|로그인이\\s*필요|redirectForm/.test(h))return 'out';return 'unknown';})()",
            r -> {
                if ("\"in\"".equals(r)) finish(true, "ok", pwNotice != null ? "pw_notice: " + pwNotice : null);
                else uiwangNotLoggedIn();
            });
    }

    // ---------- 안양 (통합로그인) ----------

    /** 도서관으로 돌아온 뒤 다음 화면으로 스스로 넘어가기를 기다리는 시간 */
    private static final long SETTLE_MS = 3500;
    /** 통합로그인 쪽에서 아무 움직임이 없을 때 기다리는 시간 */
    private static final long STUCK_MS = 15000;

    enum Step { START_SSO, FILL, FORM_AGAIN, CHECK, SETTLE, NOT_LOGGED_IN, WAIT }

    /**
     * 안양: 다 열린 화면에서 할 일.
     * moved: 마지막으로 우리가 손댄 뒤 새 화면이 열렸는지 (아니면 같은 화면의 '다 열림'이 한 번 더 온 것)
     */
    static Step anyangStep(String url, boolean ssoStarted, boolean submitted, boolean accepted, boolean verifying, boolean moved) {
        if (verifying) {
            if (!moved) return Step.WAIT;
            if (url.startsWith(LIB_HOST + "intro/memberLogin.do") || url.startsWith(SSO_LOGIN_VIEW)) return Step.NOT_LOGGED_IN;
            return url.startsWith(LIB_HOST) ? Step.CHECK : Step.WAIT;
        }
        if (url.startsWith(LIB_HOST + "intro/memberLogin.do")) return !ssoStarted ? Step.START_SSO : moved ? Step.SETTLE : Step.WAIT;
        if (url.startsWith(LIB_HOST)) return submitted || ssoStarted || url.contains("/mypage/myInfo.do") ? Step.CHECK : Step.WAIT;
        if (url.startsWith(SSO_LOGIN_VIEW)) {
            if (!submitted) return Step.FILL;
            if (!moved) return Step.WAIT;
            return accepted ? Step.SETTLE : Step.FORM_AGAIN;
        }
        return Step.WAIT;
    }

    private void onAnyangPage(WebView view, String url) {
        boolean back = url.startsWith(LIB_HOST) && attempts > 0;
        // 통합로그인은 받아 준 사람만 도서관으로 돌려보낸다
        if (back) accepted = true;
        switch (anyangStep(url, ssoStarted, attempts > 0, accepted, verifying, moves > movesAtAction)) {
            case START_SSO:
                // 도서관 로그인 안내 화면 → 안양시 통합 로그인으로 넘어가는 버튼과 같은 동작
                ssoStarted = true;
                movesAtAction = moves;
                view.evaluateJavascript("(function(){if(typeof fnLoginProc==='function'){fnLoginProc();return 'ok';}return 'nofn';})()", r -> {
                    if (r != null && !r.contains("ok")) finish(false, "structure", "memberLogin");
                });
                break;
            case FILL:
                if (loginId == null) {
                    finish(false, "need_password", null);
                    return;
                }
                attempts++;
                movesAtAction = moves;
                fill(view);
                settle(STUCK_MS);
                break;
            case FORM_AGAIN:
                // 통합로그인 화면이 다시 뜸: 비밀번호 틀림·보안문자·변경 안내를 화면 문구로 찾는다
                afterLoginPage(view);
                break;
            case CHECK:
                checkAnyang(view);
                break;
            case SETTLE:
                settle(SETTLE_MS);
                break;
            case NOT_LOGGED_IN:
                anyangNotLoggedIn();
                break;
            default:
                if (attempts > 0 && !verifying) settle(STUCK_MS);
        }
    }

    /**
     * 도서관 화면에 로그아웃 표시가 있을 때만 성공. 표시가 없는 화면은 로그인을 이어받는 중간 화면일 수 있다
     * (전에는 이때 '성공'으로 끝내 창을 닫아서, 이어받기가 끊겨 바로 '로그인 풀림'이 됐다) → 넘어가기를 기다렸다가 내 서재로 확인.
     */
    private void checkAnyang(WebView view) {
        final boolean last = verifying;
        view.evaluateJavascript(
            "(function(){return /로그아웃|memberLogout|logout\\.do/i.test(document.documentElement?document.documentElement.innerHTML:'')?'in':'no';})()",
            r -> {
                if (done) return;
                if ("\"in\"".equals(r)) finish(true, "ok", pwNotice != null ? "pw_notice: " + pwNotice : null);
                else if (last) anyangNotLoggedIn();
                else settle(SETTLE_MS);
            });
    }

    /** 이만큼 새 화면이 안 열리면 같은 WebView 로 내 서재를 열어 확인한다 (한 번만) */
    private void settle(long ms) {
        final int seen = moves;
        handler.postDelayed(() -> {
            if (!done && !verifying && moves == seen) verifyAnyang();
        }, ms);
    }

    private void verifyAnyang() {
        if (done || verifying) return;
        verifying = true;
        movesAtAction = moves;
        note("내 서재 확인");
        web.loadUrl(LIB_HOST + "intro/menu/10074/program/30023/mypage/myInfo.do");
    }

    private void anyangNotLoggedIn() {
        String[] why = anyangFailure(pwPage != null || pwNotice != null, serverError, accepted || attempts == 0);
        finish(false, why[0], "password_change".equals(why[0]) ? pwPage : why[1]);
    }

    /** 내 서재로 확인해도 로그인이 아닐 때의 이유. 통합로그인이 받아 준 뒤라면 비밀번호 문제로 세지 않는다 */
    static String[] anyangFailure(boolean pwChange, int serverError, boolean accepted) {
        if (pwChange) return new String[] {"password_change", null};
        if (serverError > 0) return new String[] {"site_error", "HTTP " + serverError};
        return new String[] {accepted ? "return_failed" : "timeout", null};
    }

    /** 안양시 사이트의 http 주소 → https (http 는 막혀 있어 그대로 두면 화면이 멈춘다). 그 밖의 주소는 null */
    @Nullable
    static String anyangHttps(String url) {
        return url.matches("http://([a-z0-9-]+\\.)*anyang\\.go\\.kr(/.*)?") ? "https" + url.substring(4) : null;
    }

    // 이동 중 다른 문서에 입력하지 않도록 실제 문서의 출처와 경로도 확인한다.
    private static final String UW_SUBMIT = """
        (function(id, pw) {
            if (location.origin !== 'https://www.uwlib.or.kr' || !location.pathname.endsWith('/memberLogin.do')) return 'structure';
            var f = document.loginForm || document.getElementById('loginForm');
            if (!f || !f.userId || !f.password || typeof fnLoginProc !== 'function')
                return 'structure';
            f.userId.value = id;
            f.password.value = pw;
            fnLoginProc();
            return 'ok';
        })
        """;

    private void onUiwangPage(WebView view, String url) {
        if (!url.startsWith(UW_HOST)) {
            finish(false, "structure", null);
            return;
        }
        String page = Uri.parse(url).getLastPathSegment();
        if ("memberLoginProc.do".equals(page)) {
            procSeen = true;
            step("처리 완료");
            // 처리 화면에서 이동이 없으면 같은 WebView 쿠키로 내 서재를 한 번만 확인한다.
            handler.postDelayed(() -> {
                if (!done && url.equals(view.getUrl())) verifyUiwang();
            }, 1500);
        } else if ("memberLogin.do".equals(page)) {
            step("로그인 화면");
            if (verifying) uiwangNotLoggedIn();
            else if (procSeen) verifyUiwang();
            else if (attempts == 0) {
                if (loginId == null) {
                    finish(false, "need_password", null);
                    return;
                }
                attempts++;
                String args = JSONObject.quote(loginId) + "," + JSONObject.quote(password);
                view.evaluateJavascript(UW_SUBMIT + "(" + args + ")", r -> {
                    if (done || procSeen) return;
                    if (!"ok".equals(jsString(r))) {
                        finish(false, "structure", null);
                        return;
                    }
                    step("제출");
                    // 처리가 시작되지 않은 채 같은 화면에 머물면 다음 페이지 이벤트 없이 확인한다.
                    handler.postDelayed(() -> {
                        if (!done && !procSeen && url.equals(view.getUrl())) verifyUiwang();
                    }, 4000);
                });
                // 콜백이 유실되거나 처리 화면 로드가 멎어도 제출은 반복하지 않는다.
                handler.postDelayed(this::verifyUiwang, 15000);
            }
        } else {
            step("로그인 확인");
            checkLoggedIn(view);
        }
    }

    private void verifyUiwang() {
        if (done || verifying) return;
        verifying = true;
        step("내 서재 확인");
        web.loadUrl(UW_HOST + "jungang/program/mypage/myInfo.do");
    }

    /** 알림창 뒤 화면이 스스로 넘어갈 틈을 주고 내 서재를 확인한다 */
    private void verifySoon() {
        handler.postDelayed(this::verifyUiwang, 1500);
    }

    /** 의왕: 확인해 보니 로그인이 안 됨. 앞에서 본 안내가 있으면 그것이 이유 */
    private void uiwangNotLoggedIn() {
        if (pwNotice != null) finish(false, "password_change", pwPage);
        else if (uwNotice != null) finish(false, "alert", uwNotice);
        else finish(false, "not_logged_in", null);
    }

    /** 의왕 사이트의 http 주소 → https (세션 쿠키가 있는 www 로). 그 밖의 주소는 null */
    @Nullable
    static String uiwangHttps(String url) {
        for (String from : new String[] {"http://www.uwlib.or.kr/", "http://uwlib.or.kr/", "https://uwlib.or.kr/"}) {
            if (url.startsWith(from)) return UW_HOST + url.substring(from.length());
        }
        return null;
    }

    private void step(String label) {
        if (uiwang && trail.size() < 10 && (trail.isEmpty() || !label.equals(trail.get(trail.size() - 1)))) trail.add(label);
    }

    /** 로그인 처리 뒤 다시 로그인 화면: 로그아웃 표시가 있으면 성공, 없으면 화면 문구(비밀번호·보안문자·변경 안내)를 이유로 실패 */
    private void afterLoginPage(WebView view) {
        view.evaluateJavascript(
            "(function(){var h=document.documentElement?document.documentElement.innerHTML:'';" +
            "if(/로그아웃|memberLogout|logout\\.do/i.test(h))return 'in';" +
            "var t=(document.body&&document.body.innerText)||'';" +
            "var l=t.split(/\\n+/).map(function(s){return s.trim();}).filter(function(s){return s.length>3&&s.length<120&&/(비밀번호|보안문자|자동입력|잠금|잠겼|일치|올바르지|오류|실패|횟수)/.test(s)&&!/(찾기|재설정|\\(홈페이지\\)|\\(회원증\\)|입력하세요)/.test(s);});" +
            "var cap=!!document.querySelector('img[src*=captcha],img[src*=Captcha],input[name*=captcha],input[name*=Captcha]');" +
            "return (cap?'[보안문자] ':'')+l.slice(0,2).join(' / ');})()",
            r -> {
                if ("\"in\"".equals(r)) {
                    finish(true, "ok", pwNotice != null ? "pw_notice: " + pwNotice : null);
                    return;
                }
                String hint = jsString(r);
                if (pwNotice != null) hint = pwNotice + (hint.isEmpty() ? "" : " / " + hint);
                finish(false, "login_failed", hint.isEmpty() ? null : hint);
            });
    }

    /** evaluateJavascript 결과(JSON 문자열) → 글자 */
    private static String jsString(@Nullable String r) {
        if (r == null || "null".equals(r)) return "";
        try {
            Object v = new org.json.JSONTokener(r).nextValue();
            return v instanceof String ? (String) v : "";
        } catch (Exception e) {
            return "";
        }
    }

    /** 지나간 화면 기록 (진단용): 주소의 마지막 조각만, 쿼리 없이 */
    private void note(String url) {
        try {
            String path = Uri.parse(url).getPath();
            String last = path == null ? "" : path.substring(path.lastIndexOf('/') + 1);
            if (last.isEmpty()) last = "/";
            // 어느 화면에서 얼마나 걸렸는지 (초)
            String entry = last + " " + (android.os.SystemClock.elapsedRealtime() - startedAt) / 1000 + "초";
            if (trail.isEmpty() || !trail.get(trail.size() - 1).startsWith(last + " ")) trail.add(entry);
            while (trail.size() > 12) trail.remove(0);
        } catch (Exception ignored) {}
    }

    static boolean isPwChangeUrl(String url) {
        try {
            String path = Uri.parse(url).getPath();
            return path != null && PW_CHANGE_URL.matcher(path).find();
        } catch (Exception e) {
            return false;
        }
    }

    /** 앱 안 브라우저로 다시 열 주소: https + 허용한 사이트, 쿼리 없이 */
    @Nullable
    private String pageAddress(String url) {
        Uri u = Uri.parse(url);
        if (!allowed(u)) return null;
        return "https://" + u.getHost() + (u.getPath() == null ? "/" : u.getPath());
    }

    private boolean allowed(Uri u) {
        String host = u.getHost();
        if (!"https".equals(u.getScheme()) || host == null) return false;
        if (uiwang) return host.equals("www.uwlib.or.kr") || host.equals("uwlib.or.kr");
        return host.equals("anyang.go.kr") || host.endsWith(".anyang.go.kr");
    }

    private void fill(WebView view) {
        String js =
            "(function(){if(location.origin!=='https://newsso.anyang.go.kr')return 'nofield';" +
            "var i=document.getElementById('login_id'),p=document.getElementById('login_pwd'),code='';" +
            "if(!i||!p)return 'nofield';i.value=" + JSONObject.quote(loginId) + ";p.value=" + JSONObject.quote(password) + ";" +
            "['input','change'].forEach(function(t){i.dispatchEvent(new Event(t,{bubbles:true}));p.dispatchEvent(new Event(t,{bubbles:true}));});" +
            // 사이트가 돌려준 결과 코드만 엿본다 (약관 동의·비밀번호 변경은 알림창 없이 다른 화면으로 넘어가서 알 수 없다)
            "try{var a=loginModule.auth;loginModule.auth=function(u){var d=a(u);code=d&&d.code?String(d.code):'';return d;};}catch(e){}" +
            "if(typeof loginProc==='function'){loginProc();return 'ok:'+code;}return 'nofn';})()";
        view.evaluateJavascript(js, r -> {
            if (done) return;
            String v = jsString(r);
            if (!v.isEmpty() && !v.startsWith("ok")) {
                finish(false, "structure", v);
                return;
            }
            String code = v.startsWith("ok:") ? v.substring(3) : "";
            if (ssoAccepted(code)) accepted = true;
            if (!code.isEmpty()) note(code);
            String stop = ssoStop(code);
            if (stop != null) finish(false, stop, null);
        });
    }

    /** 통합로그인이 아이디·비밀번호를 받아 줬다는 결과 코드 (SS0009 = 다른 곳에서 접속 중, 이어 가기를 물음) */
    static boolean ssoAccepted(String code) {
        return "SS0001".equals(code) || "SS0009".equals(code);
    }

    /** 안양 통합로그인 결과 코드 중 사람이 봐야 하는 것 → 이유. 나머지는 null (그대로 진행하거나 알림창이 이유를 말한다) */
    @Nullable
    static String ssoStop(String code) {
        switch (code) {
            case "SS0004": // 최초 로그인
            case "SS0005": // 초기화된 비밀번호
            case "SS0008": // 90일 지난 비밀번호
                return "password_change";
            case "SS0007": // 약관 재동의
                return "consent";
            case "EAU002": // 비밀번호 틀림 (여러 번). 알림창 없이 시청 화면으로 넘어간다
                return "wrong_password";
            default:
                return null;
        }
    }

    /** 부른 쪽(백그라운드 실행)이 끝났을 때 바로 멈춘다: 앱 화면이 같은 쿠키 저장소를 쓰기 시작한다 */
    void cancel() {
        finish(false, "cancelled", null);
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
        cb.done(ok, reason, m, String.join(" → ", trail), attempts > 0);
    }
}
