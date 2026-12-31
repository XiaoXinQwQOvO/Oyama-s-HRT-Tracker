package quest.mtf.hrt;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

// 仅向系统登记最近一次提醒，后续时间保存在应用私有存储中，重启后继续排程。
public final class ReminderReceiver extends BroadcastReceiver {
    private static final String CHANNEL = "dose-reminders";
    private static final int NOTICE = 1;

    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE);
    }

    private static PendingIntent alarm(Context context) {
        return PendingIntent.getBroadcast(context, 0, new Intent(context, ReminderReceiver.class),
            PendingIntent.FLAG_IMMUTABLE);
    }

    static boolean allowed(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 24 && !manager.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static void clear(Context context) {
        store(context).edit().clear().apply();
        context.getSystemService(AlarmManager.class).cancel(alarm(context));
        context.getSystemService(NotificationManager.class).cancel(NOTICE);
    }

    static String replace(Context context, JSONObject request) throws JSONException {
        if (!allowed(context)) {
            clear(context);
            return "blocked";
        }
        String title = request.getString("title");
        if (Build.VERSION.SDK_INT >= 26) {
            context.getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_DEFAULT));
        }
        JSONArray entries = request.getJSONArray("entries");
        store(context).edit().putString("title", title).putString("entries", entries.toString()).apply();
        schedule(context, entries.getJSONObject(0).getLong("at"));
        return "ok";
    }

    private static void schedule(Context context, long seconds) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        PendingIntent next = alarm(context);
        if (Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms()) {
            manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, seconds * 1000, next);
        } else {
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, seconds * 1000, next);
        }
    }

    @Override public void onReceive(Context context, Intent intent) {
        SharedPreferences prefs = store(context);
        String saved = prefs.getString("entries", null);
        if (saved == null) return;
        try {
            JSONArray entries = new JSONArray(saved);
            String title = prefs.getString("title", null);
            long now = System.currentTimeMillis() / 1000;
            JSONObject due = null;
            while (entries.length() > 0 && entries.getJSONObject(0).getLong("at") <= now) {
                due = (JSONObject) entries.remove(0);
            }
            if (entries.length() > 0) {
                prefs.edit().putString("entries", entries.toString()).apply();
                schedule(context, entries.getJSONObject(0).getLong("at"));
            } else {
                prefs.edit().clear().apply();
            }
            if (due != null && now - due.getLong("at") <= 3600 && allowed(context)) {
                show(context, title, due.getString("body"));
            }
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    private static void show(Context context, String title, String body) {
        Intent open = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder notice = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(context, CHANNEL)
            : new Notification.Builder(context).setDefaults(Notification.DEFAULT_ALL);
        notice.setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setCategory(Notification.CATEGORY_REMINDER)
            .setContentTitle(title).setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body))
            .setContentIntent(tap).setAutoCancel(true);
        context.getSystemService(NotificationManager.class).notify(NOTICE, notice.build());
    }
}
