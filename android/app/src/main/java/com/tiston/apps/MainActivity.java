package com.tiston.apps;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The pages are bundled in the app. Only the app list and its images are fetched
 * from the website, so new apps appear without a Play Store update.
 */
public class MainActivity extends Activity {
    private static final String SITE = "https://tistontech.github.io/tiston-apps/";
    private static final String HOST = "appassets.androidplatform.net";
    private static final String LIST = "apps.json";
    private static final int TIMEOUT_MS = 8000;
    private static final int MAX_BYTES = 12 * 1024 * 1024;
    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(getResources().getColor(R.color.navy));
        root.addView(web);
        // Android 15+ draws apps edge to edge, so keep the page clear of the system bars.
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets i) {
                v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(),
                        i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
                return i.consumeSystemWindowInsets();
            }
        });
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                return HOST.equals(u.getHost()) ? respond(u) : null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return openOutside(Uri.parse(url));
            }
        });
        if (state == null || web.restoreState(state) == null) {
            web.loadUrl("https://" + HOST + "/index.html");
        }
    }

    /** Runs on a WebView background thread. */
    private WebResourceResponse respond(Uri u) {
        String path = u.getPath() == null ? "" : u.getPath().replaceFirst("^/", "");
        if (path.isEmpty()) path = "index.html";
        try {
            InputStream in;
            if (path.equals(LIST)) in = openList(u.getQuery() != null);
            else in = openFile(path);
            String type = mime(path);
            boolean binary = type.startsWith("image") || type.startsWith("video");
            return new WebResourceResponse(type, binary ? null : "UTF-8", in);
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null,
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    private InputStream openList(boolean fresh) throws IOException {
        File saved = new File(getFilesDir(), LIST);
        // A Play Store update carries a newer bundled list than an old saved one.
        if (saved.exists() && saved.lastModified() < installedAt()) saved.delete();
        if (fresh) {
            try {
                byte[] data = download(LIST);
                if (new JSONObject(new String(data, "UTF-8")).getJSONArray("apps").length() > 0) {
                    save(saved, data);
                    return new ByteArrayInputStream(data);
                }
            } catch (IOException | JSONException e) {
                // Offline or a broken list: keep showing the last good one.
            }
        }
        return saved.exists() ? new FileInputStream(saved) : getAssets().open(LIST);
    }

    private InputStream openFile(String path) throws IOException {
        try {
            return getAssets().open(path);
        } catch (IOException notBundled) {
            if (!path.matches("(logos|screenshots|media)/[\\w-]+\\.(webp|png|jpg|mp4)")) throw notBundled;
        }
        // Image names are never reused, so a saved copy stays correct.
        File saved = new File(getCacheDir(), path.replace('/', '_'));
        if (!saved.exists()) save(saved, download(path));
        return new FileInputStream(saved);
    }

    private long installedAt() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).lastUpdateTime;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    private static byte[] download(String path) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(SITE + path).openConnection();
        c.setConnectTimeout(TIMEOUT_MS);
        c.setReadTimeout(TIMEOUT_MS);
        c.setUseCaches(false);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            InputStream in = c.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            int n;
            while ((n = in.read(buffer)) > 0) {
                out.write(buffer, 0, n);
                if (out.size() > MAX_BYTES) throw new IOException("Too large");
            }
            return out.toByteArray();
        } finally {
            c.disconnect();
        }
    }

    /** Writes to a temporary file first, so a half-written file is never used. */
    private static void save(File target, byte[] data) throws IOException {
        File temp = File.createTempFile("part", null, target.getParentFile());
        try (FileOutputStream out = new FileOutputStream(temp)) {
            out.write(data);
        }
        if (!temp.renameTo(target)) {
            temp.delete();
            throw new IOException("Could not save " + target.getName());
        }
    }

    /** Google Play, email and share links open outside the app. */
    private boolean openOutside(Uri u) {
        if (HOST.equals(u.getHost())) return false;
        Intent intent;
        if ("share".equals(u.getScheme())) {
            Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT, u.getQueryParameter("text"));
            intent = Intent.createChooser(send, "Share app");
        } else if ("https".equals(u.getScheme()) || "mailto".equals(u.getScheme())) {
            intent = new Intent(Intent.ACTION_VIEW, u);
        } else {
            return true;
        }
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app found to open this link", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg")) return "image/jpeg";
        if (p.endsWith(".mp4")) return "video/mp4";
        return "application/octet-stream";
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
