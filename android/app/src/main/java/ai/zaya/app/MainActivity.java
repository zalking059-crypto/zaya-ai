package ai.zaya.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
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

public class MainActivity extends Activity {

    private static final String START_URL = "https://zaya-ai-bq3x.onrender.com/";
    private static final String ORIGIN = "https://zaya-ai-bq3x.onrender.com";
    private static final String HOST = "zaya-ai-bq3x.onrender.com";
    private static final int NAVY = 0xFF101827;

    private WebView web;
    private boolean loadFailed = false;
    private FrameLayout overlay;
    private LinearLayout errorBox;
    private TextView errorText;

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
        s.setUserAgentString(s.getUserAgentString() + " ZAYAApp/1.0");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            s.setSafeBrowsingEnabled(true);
        }

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, false);

        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                String host = u.getHost() == null ? "" : u.getHost();
                String scheme = u.getScheme() == null ? "" : u.getScheme();
                if (host.equals(HOST) || host.endsWith("." + HOST)) {
                    // Google refuses OAuth inside an embedded WebView
                    // (disallowed_useragent), so the Google flow runs in the
                    // device browser and comes back through ai.zaya.app://auth-callback.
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
                // A failed main-frame load also reaches onPageFinished; keep the error card up.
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
     * ai.zaya.app://auth-callback?code=... - the browser finished the Google
     * sign-in. Exchange the one-time code inside the WebView so it gets its own
     * session cookie, then land on the app.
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

        // Error state, hidden until a main-frame load fails.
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

    // Back: close an open drawer/modal inside the site first, then web history, then exit.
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
