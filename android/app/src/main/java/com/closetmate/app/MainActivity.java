package com.closetmate.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.text.TextUtils;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Offline Closet Mate app. The full wardrobe UI is bundled in assets/app/index.html.
 * All data (items, photos, outfits, categories) is stored on the phone in IndexedDB.
 * No server, PC, account or internet connection is needed.
 */
public class MainActivity extends Activity {
    private static final int REQ_FILE = 1001;
    private static final int REQ_CAMERA = 1002;
    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String APP_URL = "https://" + APP_HOST + "/index.html";

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private File cameraFile;
    private volatile byte[] cameraCapture;

    @Override
    @SuppressWarnings("deprecation")
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        setContentView(root);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.WHITE);
        root.addView(webView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUserAgentString(settings.getUserAgentString() + " ClosetMateAndroid/0.6.5");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            settings.setForceDark(WebSettings.FORCE_DARK_OFF);
        }

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && APP_HOST.equalsIgnoreCase(uri.getHost())) {
                    return serveAsset(uri);
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (target != null && APP_HOST.equalsIgnoreCase(target.getHost())) {
                    return false;
                }
                // The app works offline. Do not open other websites inside it.
                return true;
            }
        });

        webView.addJavascriptInterface(new CameraBridge(), "ClosetMateCamera");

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

        webView.loadUrl(APP_URL);
    }

    private WebResourceResponse serveAsset(Uri uri) {
        String path = uri.getPath();
        if (TextUtils.isEmpty(path) || "/".equals(path)) {
            path = "/index.html";
        }
        // Cross-origin isolation lets the on-device background remover use
        // multi-threaded WebAssembly. Without it, it runs in one thread slower.
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-cache");
        headers.put("Cross-Origin-Opener-Policy", "same-origin");
        headers.put("Cross-Origin-Embedder-Policy", "require-corp");
        headers.put("Cross-Origin-Resource-Policy", "same-origin");
        // The photo just taken with the camera app, kept in memory for the page.
        if (path.startsWith("/__camera/photo")) {
            byte[] photo = cameraCapture;
            if (photo != null && photo.length > 0) {
                return new WebResourceResponse(
                    "image/jpeg",
                    null,
                    200,
                    "OK",
                    headers,
                    new ByteArrayInputStream(photo)
                );
            }
            return textResponse("Not found", 404, "Not Found", headers);
        }
        if (path.contains("..")) {
            return textResponse("Not found", 404, "Not Found", headers);
        }
        String assetPath = "app" + path;
        try {
            InputStream stream = getAssets().open(assetPath);
            String mime = mimeFor(assetPath);
            String encoding = isTextMime(mime) ? "utf-8" : null;
            return new WebResourceResponse(mime, encoding, 200, "OK", headers, stream);
        } catch (IOException exception) {
            return textResponse("Not found", 404, "Not Found", headers);
        }
    }

    private WebResourceResponse textResponse(
            String body,
            int statusCode,
            String reason,
            Map<String, String> headers
    ) {
        return new WebResourceResponse(
            "text/plain",
            "utf-8",
            statusCode,
            reason,
            headers,
            new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8))
        );
    }

    private boolean isTextMime(String mime) {
        return mime.startsWith("text/")
            || mime.equals("application/javascript")
            || mime.equals("application/json")
            || mime.equals("image/svg+xml");
    }

    private String mimeFor(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".wasm")) return "application/wasm";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    private class CameraBridge {
        @JavascriptInterface
        public void takePhoto() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    launchCamera();
                }
            });
        }
    }

    /**
     * Opens the phone camera app and saves the photo in the app cache.
     * The app does not declare the CAMERA permission, so the camera app takes
     * the photo itself and no runtime permission prompt is needed.
     */
    private void launchCamera() {
        if (filePathCallback != null) {
            return;
        }
        clearCameraTemp();
        try {
            File dir = new File(getCacheDir(), "camera");
            if (!dir.exists() && !dir.mkdirs()) {
                throw new IOException("camera cache missing");
            }
            cameraFile = new File(dir, "capture_" + System.currentTimeMillis() + ".jpg");
            Uri outputUri = FileProvider.getUriForFile(
                this,
                getPackageName() + ".fileprovider",
                cameraFile
            );
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, outputUri);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.setClipData(ClipData.newRawUri("photo", outputUri));
            startActivityForResult(intent, REQ_CAMERA);
        } catch (Exception exception) {
            clearCameraTemp();
            Toast.makeText(MainActivity.this, "No camera app is available on this phone.", Toast.LENGTH_SHORT).show();
        }
    }

    private static byte[] readFileBytes(File file) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        InputStream in = new FileInputStream(file);
        try {
            byte[] buffer = new byte[16384];
            int count;
            while ((count = in.read(buffer)) != -1) {
                out.write(buffer, 0, count);
            }
            return out.toByteArray();
        } finally {
            try {
                in.close();
            } catch (IOException ignored) {
                // Nothing else to do.
            }
        }
    }

    private void deliverCameraPhoto() {
        if (webView == null) {
            return;
        }
        webView.evaluateJavascript(
            "(function(){ if (window.onCameraPhoto) { window.onCameraPhoto(); return 'ok'; } return 'none'; })()",
            null
        );
    }

    private void clearCameraTemp() {
        if (cameraFile != null) {
            if (cameraFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                cameraFile.delete();
            }
            cameraFile = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
            "(function(){ return window.onAndroidBack ? window.onAndroidBack() : 'exit'; })()",
            new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String value) {
                    if (value == null || value.contains("exit")) {
                        finish();
                    }
                }
            }
        );
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_CAMERA) {
            byte[] photo = null;
            if (resultCode == RESULT_OK && cameraFile != null && cameraFile.exists() && cameraFile.length() > 0) {
                try {
                    photo = readFileBytes(cameraFile);
                } catch (IOException exception) {
                    photo = null;
                }
            }
            clearCameraTemp();
            if (photo != null && photo.length > 0) {
                cameraCapture = photo;
                deliverCameraPhoto();
            } else if (resultCode == RESULT_OK) {
                Toast.makeText(MainActivity.this, "The photo was not saved. Please try again.", Toast.LENGTH_SHORT).show();
            }
            return;
        }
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
    protected void onPause() {
        super.onPause();
        if (webView != null) {
            webView.onPause();
        }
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
        cameraCapture = null;
        clearCameraTemp();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
