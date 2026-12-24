package io.github.leepillwoo.libraryloan;

import android.annotation.SuppressLint;
import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.webkit.WebViewAssetLoader;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * 앱을 열지 않아도 돌아가는 주간 자동 신청·알림 확인.
 * 앱 웹 번들의 auto.html 을 창 없는 WebView 로 https://localhost/auto.html 에 연다 (앱 화면과 같은 출처 → 같은 localStorage).
 * 페이지는 AutoHost(자바)로 HTTP·쿠키·자동 로그인·알림을 하고, 끝나면 AutoHost.finish() 를 부른다.
 * 앱 화면이 떠 있으면 아무것도 하지 않는다 (앱이 직접 실행을 권한다). 실패 기록은 JS 가 남긴다.
 */
public class BackgroundWorker extends Worker {
    static final String KEY_MODE = "mode";
    private static final long RUN_LIMIT_MS = 8 * 60 * 1000L;
    private static final long START_GRACE_MS = 5000L;

    public BackgroundWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        // 업데이트 직후엔 안드로이드가 밀린 백그라운드 실행을 앱 화면이 뜨기 직전에 바로 돌린다.
        // 화면이 뜰 틈을 조금 주고, 화면이 떠 있으면 건너뛴다 (화면이 같은 일을 하고, 둘이 겹치면 쿠키가 섞여 로그인이 풀린다)
        try {
            Thread.sleep(START_GRACE_MS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Result.success();
        }
        if (MainActivity.isVisible()) return Result.success();
        String mode = getInputData().getString(KEY_MODE);
        if (!Scheduler.WEEKLY.equals(mode) && !Scheduler.DAILY.equals(mode) && !Scheduler.PURPLE.equals(mode)) mode = Scheduler.DAILY;
        final String runMode = mode;

        final Context ctx = getApplicationContext();
        final Handler main = new Handler(Looper.getMainLooper());
        final CountDownLatch finished = new CountDownLatch(1);
        final WebView[] holder = new WebView[1];
        final AutoHost[] hostHolder = new AutoHost[1];

        main.post(() -> {
            try {
                holder[0] = createWebView(ctx);
                AutoHost host = new AutoHost(ctx, holder[0], json -> finished.countDown());
                hostHolder[0] = host;
                holder[0].addJavascriptInterface(host, "AutoHost");
                holder[0].loadUrl("https://localhost/auto.html?mode=" + Uri.encode(runMode));
            } catch (Throwable t) {
                // WebView 를 못 만들면(업데이트 중 등) 이번은 건너뛴다
                finished.countDown();
            }
        });

        // 도중에 사용자가 앱을 열면 멈춘다 (앱 화면이 쿠키·로그인을 쓴다)
        try {
            long until = System.currentTimeMillis() + RUN_LIMIT_MS;
            while (System.currentTimeMillis() < until && !MainActivity.isVisible()) {
                if (finished.await(250, TimeUnit.MILLISECONDS)) break;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }

        // 정리는 메인 스레드에서. 오래 기다리지는 않는다
        final CountDownLatch cleaned = new CountDownLatch(1);
        main.post(() -> {
            try {
                if (hostHolder[0] != null) hostHolder[0].close();
                WebView w = holder[0];
                if (w != null) {
                    w.removeJavascriptInterface("AutoHost");
                    w.stopLoading();
                    w.destroy();
                }
                CookieManager.getInstance().flush();
            } catch (Throwable ignored) {
            } finally {
                cleaned.countDown();
            }
        });
        try {
            cleaned.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        return Result.success();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private static WebView createWebView(Context ctx) {
        WebView web = new WebView(ctx);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .setDomain("localhost")
            .addPathHandler("/", new PublicAssets(ctx))
            .build();
        web.setWebViewClient(new WebViewClient() {
            @Nullable
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // auto.html 밖으로는 이동하지 않는다
                return true;
            }
        });
        return web;
    }

    /** 앱 번들(assets/public/…)을 https://localhost/… 로 내준다. Capacitor 앱 화면과 같은 주소 */
    private static final class PublicAssets implements WebViewAssetLoader.PathHandler {
        private final Context ctx;

        PublicAssets(Context ctx) {
            this.ctx = ctx;
        }

        @Nullable
        @Override
        public WebResourceResponse handle(@NonNull String path) {
            String p = path;
            int q = p.indexOf('?');
            if (q >= 0) p = p.substring(0, q);
            while (p.startsWith("/")) p = p.substring(1);
            if (p.isEmpty()) p = "index.html";
            if (p.contains("..")) return notFound();
            try {
                InputStream in = ctx.getAssets().open("public/" + p);
                String mime = mimeOf(p);
                boolean text = mime.startsWith("text/") || mime.equals("application/javascript") || mime.equals("application/json") || mime.equals("image/svg+xml");
                return new WebResourceResponse(mime, text ? "UTF-8" : null, in);
            } catch (Exception e) {
                return notFound();
            }
        }

        private static WebResourceResponse notFound() {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
        }

        private static String mimeOf(String p) {
            String l = p.toLowerCase(java.util.Locale.ROOT);
            if (l.endsWith(".html") || l.endsWith(".htm")) return "text/html";
            if (l.endsWith(".js") || l.endsWith(".mjs")) return "application/javascript";
            if (l.endsWith(".css")) return "text/css";
            if (l.endsWith(".json") || l.endsWith(".webmanifest")) return "application/json";
            if (l.endsWith(".svg")) return "image/svg+xml";
            if (l.endsWith(".png")) return "image/png";
            if (l.endsWith(".jpg") || l.endsWith(".jpeg")) return "image/jpeg";
            if (l.endsWith(".webp")) return "image/webp";
            if (l.endsWith(".woff2")) return "font/woff2";
            if (l.endsWith(".woff")) return "font/woff";
            if (l.endsWith(".ttf")) return "font/ttf";
            return "application/octet-stream";
        }
    }
}
