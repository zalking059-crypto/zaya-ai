package ai.zaya.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {

    private static final String START_URL = "https://zaya-ai-bq3x.onrender.com/";
    private static final String ORIGIN = "https://zaya-ai-bq3x.onrender.com";
    private static final String HOST = "zaya-ai-bq3x.onrender.com";
    private static final int NAVY = 0xFF101827;

    private static final int REQ_FILE_CHOOSER = 1001;
    private static final int REQ_MIC = 1002;

    /** What the site accepts: photos for "attach a picture", text files to read. */
    private static final String[] PICKER_MIME_TYPES = new String[] {
            "image/*",
            "text/*",
            "application/pdf",
            "application/json",
            "text/csv",
            "text/plain"
    };

    private WebView web;
    private boolean loadFailed = false;
    private FrameLayout overlay;
    private LinearLayout errorBox;
    private TextView errorText;

    /** Pending <input type="file"> request from the page. */
    private ValueCallback<Uri[]> filePathCallback;

    /** Pending getUserMedia request, held while the runtime permission is asked. */
    private PermissionRequest pendingWebPermission;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setTheme(R.style.AppTheme);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(NAVY);

        web = new WebView(this);
        web.setBackgroundColor(NAVY);
        FrameLayout.LayoutParams wlp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        root.addView(web, wlp);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " ZAYAApp/1.1");
        s.setSupportMultipleWindows(false);
        // The page uploads with a file input and reads the bytes itself, so the
        // WebView must be allowed to hand it a content:// or file:// uri.
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            s.setSafeBrowsingEnabled(true);
        }

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, false);

        web.setWebChromeClient(new WebChromeClient() {
            // target=_blank / window.open links stay in the app instead of being
            // handed to another application.
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, android.os.Message resultMsg) {
                WebView.HitTestResult result = view.getHitTestResult();
                String data = result != null ? result.getExtra() : null;
                if (data != null) {
                    view.loadUrl(data);
                    return false;
                }
                return false;
            }

            /**
             * <input type="file"> - the site's paperclip button. A WebView does
             * nothing here unless the app opens a picker itself, which is exactly
             * why uploading worked in the browser and not in the app.
             */
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;

                Intent content = new Intent(Intent.ACTION_GET_CONTENT);
                content.addCategory(Intent.CATEGORY_OPENABLE);
                content.setType("*/*");
                content.putExtra(Intent.EXTRA_MIME_TYPES, PICKER_MIME_TYPES);
                content.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false);

                // "Photos" straight from the gallery when the device has one.
                Intent gallery = new Intent(Intent.ACTION_PICK);
                gallery.setType("image/*");

                Intent chooser = Intent.createChooser(content, getString(R.string.pick_file));
                try {
                    chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] { gallery });
                } catch (Exception ignored) { }

                try {
                    startActivityForResult(chooser, REQ_FILE_CHOOSER);
                } catch (ActivityNotFoundException e) {
                    filePathCallback = null;
                    Toast.makeText(MainActivity.this, R.string.no_file_picker, Toast.LENGTH_LONG).show();
                    return false;
                }
                return true;
            }

            /** getUserMedia from the page: the mic needs a real runtime grant. */
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                boolean wantsAudio = false;
                for (String res : request.getResources()) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                        wantsAudio = true;
                        break;
                    }
                }
                if (!wantsAudio) {
                    request.deny();
                    return;
                }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                    return;
                }
                pendingWebPermission = request;
                requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, REQ_MIC);
            }
        });

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                String host = u.getHost() == null ? "" : u.getHost();
                String scheme = u.getScheme() == null ? "" : u.getScheme();
                if (host.equals(HOST) || host.endsWith("." + HOST)) {
                    if (u.getPath() != null && u.getPath().startsWith("/auth/google")) {
                        openInBrowser(u.buildUpon().appendQueryParameter("app", "1").build());
                        return true;
                    }
                    return false; // keep inside the app
                }
                if (scheme.equals("http") || scheme.equals("https")
                        || scheme.equals("mailto") || scheme.equals("tel")) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, u));
                    } catch (ActivityNotFoundException ignored) { }
                    return true;
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                loadFailed = false;
                hideError();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!loadFailed) hideOverlay();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame() && isSiteUrl(request.getUrl())) {
                    loadFailed = true;
                    showError(getString(R.string.offline_title));
                }
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (failingUrl != null && isSiteUrl(Uri.parse(failingUrl))) {
                    loadFailed = true;
                    showError(getString(R.string.offline_title));
                }
            }
        });

        buildOverlay(root);
        setContentView(root);

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(START_URL);
        }
        handleAppLink(getIntent());
    }

    /** Picker result -> back into the page's file input. */
    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE_CHOOSER) {
            if (filePathCallback == null) {
                super.onActivityResult(requestCode, resultCode, data);
                return;
            }
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    List<Uri> uris = new ArrayList<>();
                    for (int i = 0; i < count; i += 1) {
                        uris.add(data.getClipData().getItemAt(i).getUri());
                    }
                    result = uris.toArray(new Uri[0]);
                } else if (data.getData() != null) {
                    result = new Uri[] { data.getData() };
                }
            }
            filePathCallback.onReceiveValue(result);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    /** Answer the page's getUserMedia request once the user decides. */
    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_MIC) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (pendingWebPermission != null) {
                if (granted) {
                    pendingWebPermission.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                } else {
                    pendingWebPermission.deny();
                }
                pendingWebPermission = null;
            }
            if (!granted) {
                Toast.makeText(this, R.string.mic_denied, Toast.LENGTH_LONG).show();
            }
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    /** Open a URL in the device browser (Chrome), not inside the WebView. */
    private void openInBrowser(Uri url) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, url);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            showError(getString(R.string.no_browser));
        }
    }

    /**
     * ai.zaya.app://auth-callback?code=... - kept for older installs; the server
     * side of Google sign-in is retired, so this only reports the error path.
     */
    private void handleAppLink(Intent intent) {
        if (intent == null || intent.getData() == null) return;
        Uri data = intent.getData();
        if (!"ai.zaya.app".equals(data.getScheme())) return;
        String code = data.getQueryParameter("code");
        String error = data.getQueryParameter("error");
        if (code != null && !code.isEmpty()) {
            web.loadUrl(ORIGIN + "/auth/app-exchange?code=" + Uri.encode(code));
        } else if (error != null && !error.isEmpty()) {
            web.loadUrl(ORIGIN + "/?login_error=" + Uri.encode(error));
        }
        setIntent(null);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleAppLink(intent);
    }

    private void buildOverlay(FrameLayout root) {
        overlay = new FrameLayout(this);
        overlay.setBackgroundColor(NAVY);

        LinearLayout center = new LinearLayout(this);
        center.setOrientation(LinearLayout.VERTICAL);
        center.setGravity(android.view.Gravity.CENTER);
        FrameLayout.LayoutParams clp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        overlay.addView(center, clp);

        android.widget.ImageView logo = new android.widget.ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher);
        LinearLayout.LayoutParams llp = new LinearLayout.LayoutParams(dp(96), dp(96));
        center.addView(logo, llp);

        TextView name = new TextView(this);
        name.setText(R.string.app_name);
        name.setTextColor(0xFFFFFFFF);
        name.setTextSize(20f);
        name.setGravity(android.view.Gravity.CENTER);
        LinearLayout.LayoutParams nlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        nlp.topMargin = dp(18);
        center.addView(name, nlp);

        ProgressBar bar = new ProgressBar(this);
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(dp(36), dp(36));
        blp.topMargin = dp(22);
        center.addView(bar, blp);

        errorBox = new LinearLayout(this);
        errorBox.setOrientation(LinearLayout.VERTICAL);
        errorBox.setGravity(android.view.Gravity.CENTER);
        errorBox.setVisibility(View.GONE);
        overlay.addView(errorBox, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        errorText = new TextView(this);
        errorText.setTextColor(0xFFCBD5E1);
        errorText.setTextSize(15f);
        errorText.setGravity(android.view.Gravity.CENTER);
        errorText.setPadding(dp(32), 0, dp(32), dp(16));
        errorBox.addView(errorText);

        Button retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                hideError();
                overlay.setVisibility(View.VISIBLE);
                web.loadUrl(START_URL);
            }
        });
        errorBox.addView(retry);

        root.addView(overlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private boolean isSiteUrl(Uri u) {
        if (u == null || u.getHost() == null) return false;
        String host = u.getHost();
        return host.equals(HOST) || host.endsWith("." + HOST);
    }

    private void hideOverlay() {
        if (overlay != null && overlay.getVisibility() == View.VISIBLE) {
            overlay.setVisibility(View.GONE);
        }
    }

    private void showError(String message) {
        if (overlay == null) return;
        overlay.setVisibility(View.VISIBLE);
        errorText.setText(message);
        errorBox.setVisibility(View.VISIBLE);
    }

    private void hideError() {
        if (errorBox != null) errorBox.setVisibility(View.GONE);
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    @Override
    public void onBackPressed() {
        final String js = "(function(){"
                + "var sb=document.querySelector('.sidebar.is-open,.sidebar.open,.drawer.is-open');"
                + "if(sb){var b=document.querySelector('[data-action=\"close-sidebar\"],#sidebarClose');"
                + "if(b){b.click();return 'closed';}}"
                + "var m=document.querySelector('.modal:not(.hidden):not(.is-hidden)');"
                + "if(m){var c=m.querySelector('[data-action=\"close-settings\"],.modal-close,.close');"
                + "if(c){c.click();return 'closed';}}"
                + "return 'none';})()";
        web.evaluateJavascript(js, value -> {
            boolean handled = value != null && value.contains("closed");
            if (handled) return;
            String url = web.getUrl();
            boolean atHome = url == null || url.equals(START_URL) || url.equals("https://zaya-ai-bq3x.onrender.com");
            if (!atHome && web.canGoBack()) {
                web.goBack();
            } else {
                finish();
            }
        });
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.setWebChromeClient(null);
            web.destroy();
        }
        super.onDestroy();
    }
}
