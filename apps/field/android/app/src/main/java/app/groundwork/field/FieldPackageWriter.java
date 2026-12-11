package app.groundwork.field;

import android.annotation.SuppressLint;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;
import java.io.IOException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * The shared visit-package writer (apps/field src/field/files.ts visitPackageText), run in the bundled engine
 * page (assets/google3d.html, which also renders the Google 3D views) in a WebView that is never shown.
 * Web, iPhone and Android packages come from the same code, so they match.
 */
final class FieldPackageWriter {
    private static final Handler ui = new Handler(Looper.getMainLooper());
    private static WebView web;
    private static volatile CountDownLatch ready;

    private FieldPackageWriter() {}

    /** Bridge for the page's "ready" message. */
    private static final class Bridge {
        @JavascriptInterface
        public void post(String json) {
            if (json != null && json.contains("\"ready\"") && ready != null) ready.countDown();
        }
    }

    /** {folder, files: {name: text}, media: [relative paths]}. Blocks; never call it on the main thread. */
    static JSONObject write(Context context, JSONObject visit, JSONObject pack) throws IOException, JSONException {
        if (Looper.myLooper() == Looper.getMainLooper()) throw new IllegalStateException("Write visit packages off the main thread.");
        Context app = context.getApplicationContext();
        if (!Field3DViews.pageBundled(app)) {
            throw new IOException("This build of Field doesn't include its engine page (google3d.html). Build it with npm run build:native.");
        }
        synchronized (FieldPackageWriter.class) {
            if (web == null) start(app);
            try {
                if (!ready.await(30, TimeUnit.SECONDS)) {
                    reset();
                    throw new IOException("Field's engine page didn't start.");
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IOException("Interrupted while writing the visit package.");
            }
            String script = "window.gwFieldPackage(" + JSONObject.quote(visit.toString()) + ", "
                    + (pack == null ? "null" : JSONObject.quote(pack.toString())) + ")";
            final String[] result = new String[1];
            CountDownLatch done = new CountDownLatch(1);
            ui.post(() -> web.evaluateJavascript(script, value -> {
                result[0] = value;
                done.countDown();
            }));
            try {
                if (!done.await(60, TimeUnit.SECONDS)) throw new IOException("Field's engine page took too long to write the package.");
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IOException("Interrupted while writing the visit package.");
            }
            // evaluateJavascript hands back the returned string as a JSON string literal.
            Object text = result[0] == null ? null : new JSONTokener(result[0]).nextValue();
            if (!(text instanceof String)) throw new IOException("Field's engine page gave no package.");
            JSONObject pkg = new JSONObject((String) text);
            if (pkg.has("error")) throw new IOException(pkg.getString("error"));
            if (!pkg.has("folder") || !pkg.has("files")) throw new IOException("Field's engine page gave no package.");
            return pkg;
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private static void start(Context app) {
        ready = new CountDownLatch(1);
        CountDownLatch made = new CountDownLatch(1);
        ui.post(() -> {
            web = new WebView(app);
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setAllowFileAccess(true);
            s.setDomStorageEnabled(false);
            web.addJavascriptInterface(new Bridge(), "GWAndroid");
            web.loadUrl("file:///android_asset/" + Field3DViews.PAGE);
            made.countDown();
        });
        try {
            made.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static void reset() {
        WebView old = web;
        web = null;
        if (old != null) ui.post(old::destroy);
    }
}
