package io.github.leepillwoo.libraryloan;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import java.util.concurrent.TimeUnit;

/**
 * 백그라운드 실행 예약 (WorkManager). 실제 일은 BackgroundWorker 가 auto.html 을 열어 JS 가 한다.
 * - weekly: 사용자가 켠 주간 자동 신청. 한 번짜리로 다음 시각에 예약하고, 실행이 끝나면 JS 가 정한 다음 주 시각으로 다시 예약한다
 * - daily: 반납·도착 알림 확인 (12시간마다)
 * - purple: 퍼플 추천도서 갱신 (매주 월요일 오전 11시, 한 번짜리로 예약하고 JS 가 다음 주를 다시 예약)
 * REPLACE 는 같은 이름의 실행 중인 작업도 취소한다. 그래서 다음 예약은 실행이 끝날 때만 건다 (BackgroundWorker)
 * 시각은 안드로이드가 배터리 사정에 따라 조금 늦출 수 있다.
 */
final class Scheduler {
    static final String WEEKLY = "weekly";
    static final String DAILY = "daily";
    static final String PURPLE = "purple";
    private static final String PREFS = "background";

    private Scheduler() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static Constraints network() {
        return new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
    }

    /** epochMs 에 주간 자동 신청 한 번 예약. 0 이하면 끈다 */
    static void weekly(Context ctx, long epochMs) {
        Context app = ctx.getApplicationContext();
        WorkManager wm = WorkManager.getInstance(app);
        if (epochMs <= 0) {
            wm.cancelUniqueWork(WEEKLY);
            prefs(app).edit().putLong("weeklyAt", 0L).apply();
            return;
        }
        long delay = Math.max(0L, epochMs - System.currentTimeMillis());
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(BackgroundWorker.class)
            .setInputData(new Data.Builder().putString(BackgroundWorker.KEY_MODE, WEEKLY).build())
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            // 앱 화면이 떠 있어 미뤘을 때 (Result.retry) 15분 뒤 다시
            .setBackoffCriteria(BackoffPolicy.LINEAR, 15, TimeUnit.MINUTES)
            .setConstraints(network())
            .build();
        wm.enqueueUniqueWork(WEEKLY, ExistingWorkPolicy.REPLACE, req);
        prefs(app).edit().putLong("weeklyAt", epochMs).apply();
    }

    /** epochMs 에 퍼플 추천도서 갱신 한 번 예약. 0 이하면 끈다 */
    static void purple(Context ctx, long epochMs) {
        Context app = ctx.getApplicationContext();
        WorkManager wm = WorkManager.getInstance(app);
        if (epochMs <= 0) {
            wm.cancelUniqueWork(PURPLE);
            prefs(app).edit().putLong("purpleAt", 0L).apply();
            return;
        }
        long delay = Math.max(0L, epochMs - System.currentTimeMillis());
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(BackgroundWorker.class)
            .setInputData(new Data.Builder().putString(BackgroundWorker.KEY_MODE, PURPLE).build())
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            // 앱 화면이 떠 있어 미뤘을 때 (Result.retry) 15분 뒤 다시
            .setBackoffCriteria(BackoffPolicy.LINEAR, 15, TimeUnit.MINUTES)
            .setConstraints(network())
            .build();
        wm.enqueueUniqueWork(PURPLE, ExistingWorkPolicy.REPLACE, req);
        prefs(app).edit().putLong("purpleAt", epochMs).apply();
    }

    static long purpleAt(Context ctx) {
        return prefs(ctx.getApplicationContext()).getLong("purpleAt", 0L);
    }

    /** 알림 확인 켜기·끄기 */
    static void daily(Context ctx, boolean on) {
        Context app = ctx.getApplicationContext();
        WorkManager wm = WorkManager.getInstance(app);
        if (!on) {
            wm.cancelUniqueWork(DAILY);
        } else {
            PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(BackgroundWorker.class, 12, TimeUnit.HOURS, 2, TimeUnit.HOURS)
                .setInputData(new Data.Builder().putString(BackgroundWorker.KEY_MODE, DAILY).build())
                .setConstraints(network())
                .build();
            wm.enqueueUniquePeriodicWork(DAILY, ExistingPeriodicWorkPolicy.KEEP, req);
        }
        prefs(app).edit().putBoolean("daily", on).apply();
    }

    /** 마지막으로 예약한 주간 실행 시각 (없으면 0) */
    static long weeklyAt(Context ctx) {
        return prefs(ctx.getApplicationContext()).getLong("weeklyAt", 0L);
    }

    static boolean dailyOn(Context ctx) {
        return prefs(ctx.getApplicationContext()).getBoolean("daily", false);
    }
}
