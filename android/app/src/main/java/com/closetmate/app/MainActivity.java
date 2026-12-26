package com.closetmate.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final int REQ_FILE = 1001;
    private static final String PREFS = "closetmate";
    private static final String KEY_SERVER = "server_url";

    private SharedPreferences prefs;
    private FrameLayout root;
    private WebView webView;
    private LinearLayout errorView;
    private TextView errorText;
    private LinearLayout setupView;
    private EditText urlInput;
    private TextView setupError;
    private ValueCallback<Uri[]> filePathCallback;
    private String serverUrl;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        setContentView(root);
        serverUrl = prefs.getString(KEY_SERVER, null);
        if (TextUtils.isEmpty(serverUrl)) {
            showSetup();
        } else {
            showBrowser(serverUrl);
        }
    }

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }

    private TextView textView(String text, float sizeSp, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp);
        view.setTextColor(color);
        if (bold) {
            view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        }
        return view;
    }

    private void showSetup() {
        root.removeAllViews();
        setupView = new LinearLayout(this);
        setupView.setOrientation(LinearLayout.VERTICAL);
        setupView.setGravity(Gravity.CENTER_HORIZONTAL);
        setupView.setPadding(dp(28), dp(40), dp(28), dp(32));

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(Color.WHITE);
        scroll.addView(setupView);
        root.addView(scroll);

        ImageView icon = new ImageView(this);
        icon.setImageResource(R.mipmap.ic_launcher);
        int iconSize = dp(92);
        setupView.addView(icon, new LinearLayout.LayoutParams(iconSize, iconSize));

        TextView title = textView("Closet Mate", 28, Color.parseColor("#0A84FF"), true);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        titleParams.topMargin = dp(14);
        setupView.addView(title, titleParams);

        TextView subtitle = textView(
            "Your wardrobe, in your pocket.",
            15,
            Color.parseColor("#4B5563"),
            false
        );
        subtitle.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subtitleParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        subtitleParams.topMargin = dp(4);
        subtitleParams.bottomMargin = dp(22);
        setupView.addView(subtitle, subtitleParams);

        TextView help = textView(
            "Start Closet Mate on your PC or server, then enter its address here.\n\n"
                + "On the same Wi-Fi, open the Windows app and use your PC address with port 3737, for example:\n"
                + "http://192.168.1.20:3737\n\n"
                + "In the Android emulator use:\nhttp://10.0.2.2:3737\n\n"
                + "On Windows, allow Closet Mate through the firewall for private networks so your phone can connect.",
            13.5f,
            Color.parseColor("#6B7280"),
            false
        );
        help.setLineSpacing(dp(2), 1f);
        LinearLayout.LayoutParams helpParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        helpParams.bottomMargin = dp(18);
        setupView.addView(help, helpParams);

        urlInput = new EditText(this);
        urlInput.setHint("http://192.168.1.20:3737");
        urlInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        urlInput.setSingleLine(true);
        urlInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        if (!TextUtils.isEmpty(serverUrl)) {
            urlInput.setText(serverUrl);
        }
        setupView.addView(
            urlInput,
            new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        );

        setupError = textView("", 13, Color.parseColor("#DC2626"), false);
        LinearLayout.LayoutParams errorParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        errorParams.topMargin = dp(8);
        setupView.addView(setupError, errorParams);

        Button connect = new Button(this);
        connect.setText("Connect");
        connect.setAllCaps(false);
        connect.setTextColor(Color.WHITE);
        connect.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        connect.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor("#0A84FF")));
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(50)
        );
        buttonParams.topMargin = dp(18);
        setupView.addView(connect, buttonParams);
        connect.setOnClickListener(view -> onConnectClicked());
    }

    private void onConnectClicked() {
        String raw = urlInput.getText().toString().trim();
        String normalized = normalizeServerUrl(raw);
        if (normalized == null) {
            setupError.setText("Enter a valid server address, for example http://192.168.1.20:3737");
            return;
        }
        setupError.setText("");
        serverUrl = normalized;
        prefs.edit().putString(KEY_SERVER, normalized).apply();
        showBrowser(normalized);
    }

    private String normalizeServerUrl(String raw) {
        if (TextUtils.isEmpty(raw)) {
            return null;
        }
        String candidate = raw;
        if (!candidate.startsWith("http://") && !candidate.startsWith("https://")) {
            candidate = "http://" + candidate;
        }
        while (candidate.endsWith("/")) {
            candidate = candidate.substring(0, candidate.length() - 1);
        }
        Uri uri = Uri.parse(candidate);
        String scheme = uri.getScheme();
        if (scheme == null
                || (!scheme.equals("http") && !scheme.equals("https"))
                || TextUtils.isEmpty(uri.getHost())) {
            return null;
        }
        return candidate;
    }

    private void initWebView() {
        if (webView != null) {
            return;
        }
        webView = new WebView(this);
        webView.setBackgroundColor(Color.WHITE);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " ClosetMateAndroid/0.6.1");

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (target == null) {
                    return false;
                }
                String scheme = target.getScheme();
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    String allowedHost = Uri.parse(serverUrl).getHost();
                    String targetHost = target.getHost();
                    if (allowedHost != null && allowedHost.equalsIgnoreCase(targetHost)) {
                        return false;
                    }
                    openExternal(target);
                    return true;
                }
                openExternal(target);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (errorView != null) {
                    errorView.setVisibility(View.GONE);
                }
                if (webView != null) {
                    webView.setVisibility(View.VISIBLE);
                }
            }

            @Override
            public void onReceivedError(
                    WebView view,
                    WebResourceRequest request,
                    WebResourceError error
            ) {
                if (request.isForMainFrame()) {
                    showWebError("Can't reach your Closet Mate server at " + serverUrl
                        + "\n\nCheck that the server is running and that your phone is on the same network."
                        + (error.getDescription() != null ? "\n\n" + error.getDescription() : ""));
                }
            }

            @Override
            @SuppressWarnings("deprecation")
            public void onReceivedError(
                    WebView view,
                    int errorCode,
                    String description,
                    String failingUrl
            ) {
                showWebError("Can't reach your Closet Mate server at " + serverUrl
                    + "\n\n" + description);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    WebChromeClient.FileChooserParams params
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("image/*");
                if (params != null && params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(Intent.createChooser(intent, "Choose a photo"), REQ_FILE);
                } catch (Exception exception) {
                    filePathCallback = null;
                    Toast.makeText(MainActivity.this, "No app can choose photos.", Toast.LENGTH_SHORT).show();
                    return false;
                }
                return true;
            }
        });
    }

    private void showBrowser(String url) {
        initWebView();
        setupView = null;
        root.removeAllViews();

        LinearLayout shell = new LinearLayout(this);
        shell.setOrientation(LinearLayout.VERTICAL);
        shell.setBackgroundColor(Color.WHITE);

        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.WHITE);
        topBar.setPadding(dp(14), 0, dp(6), 0);

        TextView brand = textView("Closet Mate", 17, Color.parseColor("#0A84FF"), true);
        topBar.addView(brand, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        Button serverButton = new Button(this);
        serverButton.setText("Server");
        serverButton.setAllCaps(false);
        serverButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        serverButton.setTextColor(Color.parseColor("#0A84FF"));
        serverButton.setBackgroundColor(Color.TRANSPARENT);
        serverButton.setOnClickListener(view -> showSetup());
        topBar.addView(serverButton, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            dp(40)
        ));
        shell.addView(topBar, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(48)
        ));

        View divider = new View(this);
        divider.setBackgroundColor(Color.parseColor("#E5E7EB"));
        shell.addView(divider, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            1
        ));

        FrameLayout content = new FrameLayout(this);
        if (webView.getParent() instanceof ViewGroup) {
            ((ViewGroup) webView.getParent()).removeView(webView);
        }
        content.addView(webView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        errorView = new LinearLayout(this);
        errorView.setOrientation(LinearLayout.VERTICAL);
        errorView.setGravity(Gravity.CENTER);
        errorView.setPadding(dp(28), dp(28), dp(28), dp(28));
        errorView.setBackgroundColor(Color.WHITE);
        errorText = textView("", 15, Color.parseColor("#4B5563"), false);
        errorText.setGravity(Gravity.CENTER);
        errorView.addView(errorText, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        Button retry = new Button(this);
        retry.setText("Try again");
        retry.setAllCaps(false);
        retry.setTextColor(Color.WHITE);
        retry.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor("#0A84FF")));
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            dp(44)
        );
        retryParams.topMargin = dp(16);
        errorView.addView(retry, retryParams);
        retry.setOnClickListener(view -> {
            errorView.setVisibility(View.GONE);
            if (webView != null) {
                webView.setVisibility(View.VISIBLE);
                webView.loadUrl(webView.getUrl() != null ? webView.getUrl() : serverUrl);
            }
        });
        errorView.setVisibility(View.GONE);
        content.addView(errorView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        shell.addView(content, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        ));
        root.addView(shell, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        webView.setVisibility(View.VISIBLE);
        webView.loadUrl(url);
    }

    private void showWebError(String message) {
        if (errorView == null || errorText == null) {
            return;
        }
        errorText.setText(message);
        if (webView != null) {
            webView.setVisibility(View.GONE);
        }
        errorView.setVisibility(View.VISIBLE);
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) {
            // No app can open this link.
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_FILE) {
            return;
        }
        Uri[] results = null;
        if (resultCode == RESULT_OK && data != null) {
            ClipData clipData = data.getClipData();
            if (clipData != null) {
                results = new Uri[clipData.getItemCount()];
                for (int i = 0; i < clipData.getItemCount(); i += 1) {
                    results[i] = clipData.getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                results = new Uri[] { data.getData() };
            }
        }
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (setupView != null && setupView.getParent() != null) {
            if (!TextUtils.isEmpty(serverUrl)) {
                showBrowser(serverUrl);
            } else {
                super.onBackPressed();
            }
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) {
            webView.onPause();
        }
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
