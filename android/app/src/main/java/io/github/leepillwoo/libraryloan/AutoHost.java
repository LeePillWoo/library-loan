package io.github.leepillwoo.libraryloan;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 백그라운드 자동 신청·알림 확인(BackgroundWorker 의 화면 없는 WebView, auto.html)이 쓰는 자바 쪽 도구.
 * 앱 화면의 플러그인(CapacitorHttp, SessionCookies, AutoLogin) 대신 이걸 쓴다. 웹 쪽: web/src/library.ts 의 useHost
 * - HTTP 는 안양시 주소(https, anyang.go.kr / *.anyang.go.kr)와 의왕시 도서관(www.uwlib.or.kr), 퍼플 API(app-api.purpleacademy.co.kr)로만, 리다이렉트도 한 단계씩 같은 검사를 한다
 * - 쿠키는 앱과 같은 CookieManager 를 쓴다
 * - 보관함은 세션 쿠키(cookies:*)와 퍼플 로그인(purple:*, 읽기만)만 열어 준다. 자동 로그인 정보(cred:*)는 JS 로 꺼낼 수 없다
 * - 쿠키·비밀번호는 로그에 남기지 않는다
 * @JavascriptInterface 메서드는 바인더 스레드에서 불린다. WebView 는 메인 스레드에서만 만진다.
 * 비동기 결과는 메인 스레드에서 window.__host(<id>, <json>) 으로 돌려준다.
 */
final class AutoHost {
    static final String CHANNEL_ID = "library-loan";
    static final String EXTRA_NOTICE = "notice_target";

    /** JS 가 finish() 를 부르면 워커에게 알린다 */
    interface Finisher {
        void finished(String json);
    }

    private final Context ctx;
    private final WebView web;
    private final Finisher finisher;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private volatile boolean closed = false;
    /** 지금 도는 자동 로그인 (메인 스레드에서만) */
    @Nullable private LoginSession login = null;
    // JS 가 정한 다음 실행 시각. 실행 중에 바로 예약하면 같은 이름의 '지금 이 작업'이 취소되므로 워커가 끝날 때 건다
    private volatile long nextWeekly = 0L;
    private volatile long nextPurple = 0L;
    /** 신청 도중에 끊겼을 때 대신 띄울 알림 (JSON). 신청 중이 아니면 null */
    private volatile String interruptNotice = null;

    AutoHost(Context ctx, WebView web, Finisher finisher) {
        this.ctx = ctx.getApplicationContext();
        this.web = web;
        this.finisher = finisher;
    }

    /** 워커가 끝날 때, 메인 스레드에서 (JS 에 노출하지 않음) */
    void close() {
        closed = true;
        io.shutdownNow();
        // 남은 로그인이 뒤늦게 쿠키를 심으면 앱 화면이 다른 계정 쿠키로 읽게 된다
        if (login != null) login.cancel();
        login = null;
    }

    long nextWeekly() {
        return nextWeekly;
    }

    long nextPurple() {
        return nextPurple;
    }

    /** 신청 도중이었으면 준비해 둔 알림을 띄운다 (워커가 중간에 멈출 때) */
    void postInterrupted() {
        String json = interruptNotice;
        interruptNotice = null;
        if (json != null) postNotice(json);
    }

    static boolean allowedUrl(@Nullable String url) {
        if (url == null) return false;
        try {
            URL u = new URL(url);
            String host = u.getHost();
            return "https".equals(u.getProtocol()) && host != null && (host.equals("anyang.go.kr") || host.endsWith(".anyang.go.kr") || host.equals("www.uwlib.or.kr") || host.equals("uwlib.or.kr") || host.equals("app-api.purpleacademy.co.kr"));
        } catch (Exception e) {
            return false;
        }
    }

    /** 도서관 서버가 이동할 주소를 http 로 주면(의왕) 같은 주소를 https 로 */
    static URL secure(URL u) throws java.net.MalformedURLException {
        if (!"http".equals(u.getProtocol()) || (u.getPort() != -1 && u.getPort() != 80)) return u;
        URL https = new URL("https", u.getHost(), u.getFile());
        return allowedUrl(https.toString()) ? https : u;
    }

    private void reply(int id, JSONObject result) {
        if (closed) return;
        final String js = "window.__host&&window.__host(" + id + "," + result.toString() + ")";
        main.post(() -> {
            if (!closed) web.evaluateJavascript(js, null);
        });
    }

    private static JSONObject error(String message) {
        JSONObject o = new JSONObject();
        try {
            o.put("error", message == null ? "error" : message);
        } catch (Exception ignored) {}
        return o;
    }

    // ---------- HTTP ----------

    @JavascriptInterface
    public void request(int id, String json) {
        if (closed) return;
        try {
            io.execute(() -> {
                JSONObject result;
                try {
                    result = doRequest(new JSONObject(json));
                } catch (Exception e) {
                    result = error(e.getClass().getSimpleName() + ": " + e.getMessage());
                }
                reply(id, result);
            });
        } catch (Exception e) {
            reply(id, error("closed"));
        }
    }

    private JSONObject doRequest(JSONObject o) throws Exception {
        String url = o.optString("url", "");
        String method = "POST".equalsIgnoreCase(o.optString("method", "GET")) ? "POST" : "GET";
        JSONObject headers = o.optJSONObject("headers");
        JSONObject data = o.optJSONObject("data");
        if (!allowedUrl(url)) return error("blocked");

        byte[] body = null;
        // body(문자열)가 있으면 그대로 (퍼플 JSON), 없으면 data 를 폼으로
        if ("POST".equals(method)) body = (o.has("body") && !o.isNull("body") ? o.optString("body", "") : formBody(data)).getBytes(StandardCharsets.UTF_8);

        CookieManager cm = CookieManager.getInstance();
        URL current = new URL(url);
        int hops = 0;
        try {
            while (true) {
                HttpURLConnection conn = (HttpURLConnection) current.openConnection();
                try {
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(20000);
                    conn.setUseCaches(false);
                    conn.setRequestMethod(method);
                    if (headers != null) {
                        Iterator<String> keys = headers.keys();
                        while (keys.hasNext()) {
                            String k = keys.next();
                            // 쿠키·길이·압축은 여기서 정한다
                            if (k.equalsIgnoreCase("Cookie") || k.equalsIgnoreCase("Content-Length") || k.equalsIgnoreCase("Accept-Encoding") || k.equalsIgnoreCase("Host")) continue;
                            if ("GET".equals(method) && k.equalsIgnoreCase("Content-Type")) continue;
                            conn.setRequestProperty(k, headers.optString(k, ""));
                        }
                    }
                    String cookie = cm.getCookie(current.toString());
                    if (cookie != null && !cookie.isEmpty()) conn.setRequestProperty("Cookie", cookie);
                    if (body != null) {
                        if (headers == null || !hasKey(headers, "Content-Type")) {
                            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
                        }
                        conn.setDoOutput(true);
                        conn.setFixedLengthStreamingMode(body.length);
                        try (OutputStream out = conn.getOutputStream()) {
                            out.write(body);
                        }
                    }
                    int code = conn.getResponseCode();
                    storeCookies(cm, current.toString(), conn.getHeaderFields());

                    if (code >= 300 && code < 400 && code != 304) {
                        String loc = conn.getHeaderField("Location");
                        if (loc != null && !loc.isEmpty()) {
                            if (++hops > 10) return error("too_many_redirects");
                            URL next = secure(new URL(current, loc));
                            if (!allowedUrl(next.toString())) return error("blocked");
                            if (code == 303 || ((code == 301 || code == 302) && "POST".equals(method))) {
                                method = "GET";
                                body = null;
                            }
                            current = next;
                            continue;
                        }
                    }

                    InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
                    String text = in == null ? "" : readText(in, charsetOf(conn.getContentType()));
                    JSONObject r = new JSONObject();
                    r.put("status", code);
                    r.put("url", current.toString());
                    r.put("body", text);
                    return r;
                } finally {
                    conn.disconnect();
                }
            }
        } finally {
            cm.flush();
        }
    }

    private static boolean hasKey(JSONObject o, String name) {
        Iterator<String> keys = o.keys();
        while (keys.hasNext()) if (keys.next().equalsIgnoreCase(name)) return true;
        return false;
    }

    private static String formBody(@Nullable JSONObject data) throws Exception {
        if (data == null) return "";
        StringBuilder sb = new StringBuilder();
        Iterator<String> keys = data.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            if (sb.length() > 0) sb.append('&');
            sb.append(URLEncoder.encode(k, "UTF-8")).append('=').append(URLEncoder.encode(data.optString(k, ""), "UTF-8"));
        }
        return sb.toString();
    }

    private void storeCookies(CookieManager cm, String url, @Nullable Map<String, List<String>> fields) {
        if (fields == null || closed) return;
        for (Map.Entry<String, List<String>> e : fields.entrySet()) {
            if (e.getKey() == null || !e.getKey().equalsIgnoreCase("Set-Cookie") || e.getValue() == null) continue;
            for (String v : e.getValue()) {
                if (v != null && !v.isEmpty()) cm.setCookie(url, v);
            }
        }
    }

    private static final Pattern CHARSET = Pattern.compile("charset\\s*=\\s*\"?([A-Za-z0-9._:-]+)", Pattern.CASE_INSENSITIVE);

    private static Charset charsetOf(@Nullable String contentType) {
        if (contentType != null) {
            Matcher m = CHARSET.matcher(contentType);
            if (m.find()) {
                try {
                    return Charset.forName(m.group(1));
                } catch (Exception ignored) {}
            }
        }
        return StandardCharsets.UTF_8;
    }

    private static String readText(InputStream in, Charset cs) throws Exception {
        try (InputStream s = in) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[16 * 1024];
            int n;
            while ((n = s.read(b)) != -1) buf.write(b, 0, n);
            return new String(buf.toByteArray(), cs);
        }
    }

    // ---------- 쿠키 ----------

    @JavascriptInterface
    public String cookieGet(String url) {
        if (!allowedUrl(url)) return "";
        String c = CookieManager.getInstance().getCookie(url);
        return c == null ? "" : c;
    }

    @JavascriptInterface
    public void cookieSet(String url, String jsonArray) {
        if (!allowedUrl(url) || jsonArray == null) return;
        CookieManager cm = CookieManager.getInstance();
        try {
            JSONArray list = new JSONArray(jsonArray);
            for (int i = 0; i < list.length(); i++) {
                cm.setCookie(url, list.getString(i) + SessionCookiesPlugin.attributes(url));
            }
        } catch (Exception ignored) {
            // 형식이 틀리면 무시 (값은 로그에 남기지 않는다)
        }
        cm.flush();
    }

    @JavascriptInterface
    public void cookieClear(int id) {
        main.post(() -> {
            CookieManager cm = CookieManager.getInstance();
            cm.removeAllCookies(ok -> {
                cm.flush();
                reply(id, new JSONObject());
            });
        });
    }

    // ---------- 보관함 (세션 쿠키만) ----------

    private static boolean allowedKey(String key) {
        return key != null && key.startsWith("cookies:");
    }

    @JavascriptInterface
    public String vaultGet(String key) {
        // 퍼플 로그인(purple:*)은 매주 월요일 추천도서 갱신에서 읽기만 한다
        if (key != null && key.startsWith("purple:")) return Vault.get(ctx, key);
        return allowedKey(key) ? Vault.get(ctx, key) : null;
    }

    @JavascriptInterface
    public void vaultSet(String key, String value) {
        if (!allowedKey(key) || value == null) return;
        try {
            Vault.put(ctx, key, value);
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public void vaultRemove(String key) {
        if (allowedKey(key)) Vault.remove(ctx, key);
    }

    // ---------- 자동 로그인 (창 없이) ----------

    @JavascriptInterface
    public void login(int id, String accountId, String startUrl) {
        if (!LoginSession.validId(accountId) || !LoginSession.validStart(startUrl)) {
            reply(id, loginResult(false, "invalid", null, "", false));
            return;
        }
        main.post(() -> {
            if (closed) return;
            login = new LoginSession(ctx, null, accountId, startUrl, (ok, reason, message, steps, submitted) -> reply(id, loginResult(ok, reason, message, steps, submitted)));
            login.start();
        });
    }

    private static JSONObject loginResult(boolean ok, String reason, @Nullable String message, String steps, boolean submitted) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", ok);
            o.put("reason", reason);
            o.put("submitted", submitted);
            if (!steps.isEmpty()) o.put("steps", steps);
            if (message != null) o.put("message", message);
        } catch (Exception ignored) {}
        return o;
    }

    // ---------- 알림 ----------

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        nm.createNotificationChannel(new NotificationChannel(CHANNEL_ID, "도서관 알림", NotificationManager.IMPORTANCE_DEFAULT));
    }

    @JavascriptInterface
    public void setInterruptNotice(String json) {
        interruptNotice = json == null || json.isEmpty() ? null : json;
    }

    /** 앱 알림 권한과 '도서관 알림' 종류가 모두 켜져 있는지 */
    static boolean canNotify(Context ctx) {
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        NotificationManagerCompat nmc = NotificationManagerCompat.from(ctx);
        if (!nmc.areNotificationsEnabled()) return false;
        ensureChannel(ctx);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        NotificationChannel ch = nmc.getNotificationChannel(CHANNEL_ID);
        return ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    @JavascriptInterface
    public void postNotice(String json) {
        try {
            JSONObject o = new JSONObject(json);
            int nid = o.optInt("id", 1);
            String title = o.optString("title", "도서관 알림");
            String text = o.optString("text", "");
            String target = o.has("target") && !o.isNull("target") ? o.optString("target", null) : null;
            post(ctx, nid, title, text, target);
        } catch (Exception ignored) {}
    }

    static void post(Context ctx, int nid, String title, String text, @Nullable String target) {
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        NotificationManagerCompat nmc = NotificationManagerCompat.from(ctx);
        if (!nmc.areNotificationsEnabled()) return;
        ensureChannel(ctx);

        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (target != null) open.putExtra(EXTRA_NOTICE, target);
        // 알림마다 다른 PendingIntent 가 되도록 요청 번호를 알림 번호로 (extra 만 다르면 같은 것으로 본다)
        PendingIntent pi = PendingIntent.getActivity(ctx, nid, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(pi)
            .setAutoCancel(true);
        try {
            nmc.notify(nid, b.build());
        } catch (SecurityException ignored) {}
    }

    // ---------- 예약·끝 ----------

    @JavascriptInterface
    public void scheduleWeekly(double epochMs) {
        nextWeekly = (long) epochMs;
    }

    @JavascriptInterface
    public void schedulePurple(double epochMs) {
        nextPurple = (long) epochMs;
    }

    @JavascriptInterface
    public void finish(String json) {
        finisher.finished(json == null ? "{}" : json);
    }
}
