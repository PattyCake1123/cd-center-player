// SPDX-License-Identifier: GPL-3.0-or-later
package com.cdcenter.player;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;

/** Shows the same player as the web version, but keeps the music in a real folder. The page itself
 *  can't reach the internet: only getShelf() does, and only to fetch a friend's shelf. */
public class MainActivity extends Activity {
  private static final String HOST = "appassets.androidplatform.net", HOME = "https://" + HOST + "/index.html"; // Google reserves this name for apps; it's never a real site
  private static final Pattern PAGE = Pattern.compile("/([\\w-]+\\.(html|js|css|webmanifest)|icons/[\\w-]+\\.png|fonts/[\\w-]+\\.(css|woff2))");
  private static final int MAX_SHELF = 40_000_000;
  private static MainActivity live;

  private WebView web; private Shelf shelf; private ValueCallback<Uri[]> picking;
  private final ExecutorService disk = Executors.newSingleThreadExecutor(), net = Executors.newSingleThreadExecutor();
  private final Map<String, Shelf.Job> jobs = new HashMap<>(); private final Map<String, Object[]> saves = new HashMap<>(); // only used on the disk thread

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved); live = this;
    try {
      File music = getExternalFilesDir(Environment.DIRECTORY_MUSIC); shelf = new Shelf(new File(music != null ? music : getFilesDir(), "CD Center"));
      disk.execute(shelf::tidy);
    } catch (IOException e) {
      new AlertDialog.Builder(this).setMessage("The music folder couldn’t be opened.\n\n" + e.getMessage()).setPositiveButton("Close", (d, w) -> finish()).setCancelable(false).show(); return;
    }
    FrameLayout box = new FrameLayout(this); box.setBackgroundColor(getColor(R.color.bg)); web = new WebView(this); web.setBackgroundColor(getColor(R.color.bg)); box.addView(web); setContentView(box);
    if (Build.VERSION.SDK_INT >= 30) box.setOnApplyWindowInsetsListener((v, in) -> { // keep clear of the status bar, camera and keyboard
      Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime()); v.setPadding(i.left, i.top, i.right, i.bottom); return WindowInsets.CONSUMED; });
    WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
    WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setMediaPlaybackRequiresUserGesture(false); s.setAllowFileAccess(false); s.setAllowContentAccess(true); s.setTextZoom(100);
    web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false); // don't drop the page while it plays in the background
    web.addJavascriptInterface(new Bridge(), "CDNative");
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return serve(r.getUrl()); }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !HOST.equals(r.getUrl().getHost()); }
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onJsConfirm(WebView v, String u, String m, JsResult r) { new AlertDialog.Builder(MainActivity.this).setMessage(m).setPositiveButton("OK", (d, w) -> r.confirm()).setNegativeButton("Cancel", (d, w) -> r.cancel()).setOnCancelListener(d -> r.cancel()).show(); return true; }
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (picking != null) picking.onReceiveValue(null); picking = cb;
        try { startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE), 1); }
        catch (ActivityNotFoundException e) { picking = null; return false; }
        return true;
      }
    });
    web.loadUrl(HOME);
  }
  @Override protected void onActivityResult(int req, int result, Intent d) {
    if (picking == null) return; Uri[] out = null;
    if (result == RESULT_OK && d != null) { ClipData c = d.getClipData(); if (c != null) { out = new Uri[c.getItemCount()]; for (int i = 0; i < out.length; i++) out[i] = c.getItemAt(i).getUri(); } else if (d.getData() != null) out = new Uri[] { d.getData() }; }
    picking.onReceiveValue(out); picking = null;
  }
  @Override public void onBackPressed() {
    if (web == null) { finish(); return; }
    web.evaluateJavascript("(()=>{const b=document.querySelector('#modal:not([hidden]) .close');if(b)b.click();return !!b})()", closed -> { if ("true".equals(closed)) return; if (web.canGoBack()) web.goBack(); else moveTaskToBack(true); });
  }
  @Override protected void onDestroy() {
    if (live == this) { live = null; PlayService.update(this, new JSONObject()); stopService(new Intent(this, PlayService.class)); }
    disk.shutdown(); net.shutdown(); if (web != null) web.destroy(); super.onDestroy();
  }

  // ---------- talking to the page ----------
  private void js(String code) { runOnUiThread(() -> { if (web != null && !isDestroyed()) web.evaluateJavascript(code, null); }); }
  private static String quote(Object v) { String s = v == null ? "null" : v instanceof String ? JSONObject.quote((String) v) : v.toString(); return s.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"); }
  static void media(String action, double seconds) { if (live != null) live.js("CDMedia(" + quote(action) + "," + seconds + ")"); }

  private class Bridge { // everything the page may ask the phone to do
    @JavascriptInterface public void call(int id, String name, String args) {
      try { (name.equals("getShelf") ? net : disk).execute(() -> { // a slow website never holds up the music
        try { js("CDReply(" + id + ",null," + quote(run(name, new JSONArray(args))) + ")"); }
        catch (Exception e) { Log.w("CDPlayer", name, e); js("CDReply(" + id + "," + quote(String.valueOf(e.getMessage())) + ")"); }
      }); } catch (RejectedExecutionException e) { /* closing */ }
    }
    @JavascriptInterface public void media(String json) { runOnUiThread(() -> { try { if (live == MainActivity.this) PlayService.update(MainActivity.this, new JSONObject(json)); } catch (JSONException e) { /* ignore */ } }); }
    @JavascriptInterface public void art(String b64) { byte[] b = Base64.decode(b64, Base64.DEFAULT); Bitmap p = BitmapFactory.decodeByteArray(b, 0, b.length); runOnUiThread(() -> PlayService.art(p)); }
  }
  private Object run(String name, JSONArray a) throws Exception {
    switch (name) {
      case "info": return new JSONObject().put("folder", shelf.root.getPath().replaceFirst("^.*?(?=Android/data/)", "")).put("free", shelf.root.getUsableSpace());
      case "cds": return shelf.list();
      case "begin": { String id = UUID.randomUUID().toString(); jobs.put(id, shelf.begin(a.getJSONObject(0))); return id; }
      case "coverType": return jobs.get(a.getString(0)).coverFile(a.getString(1)) != null;
      case "write": { // "<job>/<song number>" or "<job>/cover"
        String[] to = a.getString(0).split("/"); Shelf.Job job = jobs.get(to[0]); File f = to[1].equals("cover") ? job.coverFile() : job.songFile(Integer.parseInt(to[1]));
        try (FileOutputStream out = new FileOutputStream(f, !a.getBoolean(2))) { out.write(Base64.decode(a.getString(1), Base64.DEFAULT)); } return null;
      }
      case "finish": jobs.get(a.getString(0)).finish(); jobs.remove(a.getString(0)); return null;
      case "abort": { Shelf.Job j = jobs.remove(a.getString(0)); if (j != null) j.abort(); return null; }
      case "remove": shelf.remove(a.getString(0)); return null;
      case "mixtapes": return shelf.mixtapes();
      case "putMix": shelf.saveMix(a.getJSONObject(0).getString("id"), a.getJSONObject(0)); return null;
      case "removeMix": shelf.saveMix(a.getString(0), null); return null;
      case "getShelf": return getShelf(a.getString(0));
      case "saveStart": {
        ContentValues v = new ContentValues(); v.put(MediaStore.Downloads.DISPLAY_NAME, Shelf.cleanName(a.getString(0), 150)); v.put(MediaStore.Downloads.MIME_TYPE, a.getString(1).isEmpty() ? "application/octet-stream" : a.getString(1)); v.put(MediaStore.Downloads.IS_PENDING, 1);
        Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v); if (u == null) throw new IOException("Downloads unavailable");
        String id = UUID.randomUUID().toString(); saves.put(id, new Object[] { u, getContentResolver().openOutputStream(u) }); return id;
      }
      case "saveWrite": ((OutputStream) saves.get(a.getString(0))[1]).write(Base64.decode(a.getString(1), Base64.DEFAULT)); return null;
      case "saveEnd": {
        Object[] s = saves.remove(a.getString(0)); ((OutputStream) s[1]).close();
        if (a.getBoolean(1)) { ContentValues v = new ContentValues(); v.put(MediaStore.Downloads.IS_PENDING, 0); getContentResolver().update((Uri) s[0], v, null, null); } else getContentResolver().delete((Uri) s[0], null, null);
        return null;
      }
      default: throw new IOException("Not allowed");
    }
  }

  // ---------- the page's files ----------
  private static WebResourceResponse reply(int code, String why, String type, InputStream in, Map<String, String> headers) { return new WebResourceResponse(type, type.startsWith("text/") ? "utf-8" : null, code, why, headers, in); }
  private static WebResourceResponse none() { return reply(404, "Not Found", "text/plain", new ByteArrayInputStream(new byte[0]), new HashMap<>()); }
  private WebResourceResponse serve(Uri u) {
    if (!HOST.equals(u.getHost()) || !"https".equals(u.getScheme())) return none(); // the page never gets onto the internet
    String p = String.valueOf(u.getPath());
    try {
      if (p.equals("/song") || p.equals("/cover")) {
        String id = u.getQueryParameter("cd"); File f = p.equals("/song") ? shelf.song(id, Integer.parseInt(u.getQueryParameter("i"))) : shelf.cover(id); if (f == null) return none();
        Map<String, String> h = new HashMap<>(); h.put("x-ext", Shelf.ext(f.getName())); h.put("cache-control", "no-store"); return reply(200, "OK", "application/octet-stream", new FileInputStream(f), h);
      }
      if (!PAGE.matcher(p).matches() || p.contains("..")) return none();
      return reply(200, "OK", type(Shelf.ext(p)), getAssets().open("web" + p), new HashMap<>());
    } catch (IOException | NumberFormatException e) { return none(); }
  }
  private static String type(String ext) { switch (ext) { case "html": return "text/html"; case "js": return "text/javascript"; case "css": return "text/css"; case "png": return "image/png"; case "woff2": return "font/woff2"; case "webmanifest": return "application/manifest+json"; default: return "application/octet-stream"; } }

  // ---------- friends' shelves (see web/share.js) ----------
  private static String getShelf(String address) throws IOException {
    URL url = new URL(address); if (!"https".equals(url.getProtocol())) throw new IOException("Not allowed");
    HttpURLConnection c = (HttpURLConnection) url.openConnection(); c.setConnectTimeout(15000); c.setReadTimeout(30000); // never follows a redirect from https to http
    try {
      if (c.getResponseCode() != 200) throw new IOException("shelf " + c.getResponseCode());
      ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] b = new byte[65536];
      try (InputStream in = c.getInputStream()) { for (int r; (r = in.read(b)) > 0; ) { out.write(b, 0, r); if (out.size() > MAX_SHELF) throw new IOException("too big"); } }
      return new String(out.toByteArray(), StandardCharsets.UTF_8);
    } finally { c.disconnect(); }
  }
}
