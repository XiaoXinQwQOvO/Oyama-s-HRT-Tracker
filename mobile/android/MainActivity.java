package quest.mtf.hrt;

import android.app.Activity;
import android.app.AlertDialog;
import android.Manifest;
import android.content.pm.PackageManager;
import android.content.Intent;
import android.content.res.Configuration;
import android.view.Display;
import android.view.WindowManager;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HOME = "__ORIGIN__/";
    private static final int PICK = 1, SAVE = 2, NOTIFICATIONS = 3;
    private JavaScriptReplyProxy permissionReply;
    private WebView web;
    private FrameLayout frame;
    private volatile boolean systemDark;
    private ValueCallback<Uri[]> picker;
    private String exportData;

    @Override public void onCreate(Bundle state) {
        systemDark = nightMode(getResources().getConfiguration());
        setTheme(systemDark ? android.R.style.Theme_Material_NoActionBar
                            : android.R.style.Theme_Material_Light_NoActionBar);
        super.onCreate(state);
        frame = new FrameLayout(this);
        frame.setBackgroundResource(systemDark ? android.R.color.background_dark : android.R.color.background_light);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets edges = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 35) web.setRequestedFrameRate(View.REQUESTED_FRAME_RATE_CATEGORY_HIGH);
        frame.addView(web);
        setContentView(frame);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setTextZoom(100);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            WebSettingsCompat.setWebAuthenticationSupport(settings, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP);
        }
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!request.isForMainFrame() || !HOME.equals(url.buildUpon().fragment(null).build().toString()))
                    return null;
                try {
                    return new WebResourceResponse("text/html", "UTF-8", 200, "OK",
                        Collections.singletonMap("Cache-Control", "no-store"), getAssets().open("index.html"));
                } catch (IOException error) {
                    throw new IllegalStateException(error);
                }
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (HOME.equals(url) || url.startsWith(HOME + "#")) return false;
                Uri uri = Uri.parse(url);
                if ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()) || "mailto".equals(uri.getScheme())) {
                    Intent open = new Intent(Intent.ACTION_VIEW, uri);
                    if (open.resolveActivity(getPackageManager()) != null) startActivity(open);
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                        FileChooserParams params) {
                picker = callback;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                String[] types = params.getAcceptTypes();
                pick.setType(types.length == 1 && types[0].contains("/") ? types[0] : "*/*");
                startActivityForResult(pick, PICK);
                return true;
            }
        });
        web.addJavascriptInterface(new Downloads(), "HrtDownloads");
        web.addJavascriptInterface(new Appearance(), "HrtAppearance");
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "HrtReminders", Collections.singleton(HOME.substring(0, HOME.length() - 1)),
                (view, message, origin, mainFrame, reply) -> {
                    if (mainFrame) handleReminders(message.getData(), reply);
                });
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        web.loadUrl(HOME);
    }

    private void handleReminders(String json, JavaScriptReplyProxy reply) {
        try {
            JSONObject request = new JSONObject(json);
            switch (request.getString("action")) {
                case "request":
                    if (Build.VERSION.SDK_INT >= 33 &&
                            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        permissionReply = reply;
                        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATIONS);
                        return;
                    }
                    reply.postMessage(ReminderReceiver.allowed(this) ? "ok" : "blocked");
                    return;
                case "clear":
                    ReminderReceiver.clear(this);
                    reply.postMessage("ok");
                    return;
                case "replace":
                    reply.postMessage(ReminderReceiver.replace(this, request));
                    return;
            }
        } catch (JSONException error) {
            reply.postMessage("failed");
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == NOTIFICATIONS && permissionReply != null) {
            permissionReply.postMessage(ReminderReceiver.allowed(this) ? "ok" : "blocked");
            permissionReply = null;
        }
    }

    // 保持当前分辨率，优先使用这块屏幕支持的最高刷新率。
    private void requestHighRefreshRate() {
        Display display = getWindowManager().getDefaultDisplay();
        Display.Mode current = display.getMode();
        float rate = current.getRefreshRate();
        for (Display.Mode mode : display.getSupportedModes()) {
            if (mode.getPhysicalWidth() == current.getPhysicalWidth()
                    && mode.getPhysicalHeight() == current.getPhysicalHeight())
                rate = Math.max(rate, mode.getRefreshRate());
        }
        WindowManager.LayoutParams params = getWindow().getAttributes();
        params.preferredRefreshRate = rate;
        getWindow().setAttributes(params);
    }

    private boolean nightMode(Configuration config) {
        return (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    private void updateSystemTheme(Configuration config) {
        systemDark = nightMode(config);
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('hrt:system-theme',{detail:"
            + systemDark + "}))", null);
    }

    public final class Appearance {
        @JavascriptInterface public boolean systemDark() { return systemDark; }

        @JavascriptInterface public void apply(boolean dark, int rgb) {
            runOnUiThread(() -> {
                int color = Color.BLACK | rgb;
                frame.setBackgroundColor(color);
                web.setBackgroundColor(color);
                if (Build.VERSION.SDK_INT >= 30) {
                    int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                              | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    getWindow().getInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
                } else {
                    int light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    if (Build.VERSION.SDK_INT >= 26) light |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : light);
                    getWindow().setStatusBarColor(color);
                    if (Build.VERSION.SDK_INT >= 26) getWindow().setNavigationBarColor(color);
                }
            });
        }
    }

    @Override protected void onResume() {
        super.onResume();
        updateSystemTheme(getResources().getConfiguration());
        requestHighRefreshRate();
    }

    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        updateSystemTheme(configuration);
        requestHighRefreshRate();
    }

    private void back() {
        if (web.canGoBack()) web.goBack();
        else finish();
    }

    @Override public void onBackPressed() { back(); }

    public final class Downloads {
        @JavascriptInterface public void save(String name, String data, String shareLabel, String saveLabel) {
            runOnUiThread(() -> {
                if (name.endsWith(".png") && !shareLabel.isEmpty()) {
                    new AlertDialog.Builder(MainActivity.this).setTitle(name)
                        .setItems(new String[]{shareLabel, saveLabel}, (dialog, item) -> {
                            if (item == 0) startActivity(Intent.createChooser(SharedPicture.send(name, data), shareLabel));
                            else saveFile(name, data);
                        }).show();
                } else saveFile(name, data);
            });
        }
    }

    private void saveFile(String name, String data) {
        exportData = data;
        Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(name.endsWith(".png") ? "image/png" : "application/octet-stream")
            .putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(save, SAVE);
    }

    @Override protected void onActivityResult(int request, int result, Intent intent) {
        super.onActivityResult(request, result, intent);
        if (request == PICK && picker != null) {
            picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, intent));
            picker = null;
        } else if (request == SAVE) {
            String data = exportData;
            exportData = null;
            if (result != RESULT_OK || data == null) return;
            new Thread(() -> {
                try (OutputStream out = getContentResolver().openOutputStream(intent.getData())) {
                    out.write(Base64.decode(data, Base64.DEFAULT));
                } catch (IOException error) {
                    runOnUiThread(() -> Toast.makeText(this, "文件保存失败", Toast.LENGTH_LONG).show());
                }
            }).start();
        }
    }

    @Override public void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
