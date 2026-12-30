// SPDX-License-Identifier: GPL-3.0-or-later
package com.cdcenter.player;

import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.regex.Pattern;

/** The music folder: the same layout and rules as desktop/folder.js, one ordinary folder per CD.
 *  Only file names found inside a CD's own folder are ever used, never paths from outside. */
class Shelf {
  static final List<String> AUDIO = Arrays.asList("mp3", "m4a", "mp4", "aac", "ogg", "oga", "opus", "wav", "flac", "webm");
  private static final Pattern HEX = Pattern.compile("#[0-9a-fA-F]{6}"), HIDDEN = Pattern.compile("\\.(adding|gone|old)-[0-9a-f-]{36}"),
    KEPT = Pattern.compile("(?i)(con|prn|aux|nul|com\\d|lpt\\d)(\\..*)?"); // names Windows keeps for itself, in case the folder is copied to a PC

  static class Song { String file, title, ext; double secs; }
  static class Cd { File dir; String id, title, artist, genre, cover; int year; boolean explicit; long added; JSONArray colors; List<Song> songs = new ArrayList<>(); }

  final File root;
  private final Map<String, Cd> where = new LinkedHashMap<>();
  Shelf(File root) throws IOException { this.root = root; Files.createDirectories(root.toPath()); }

  // ---------- small helpers ----------
  static String ext(String n) { int i = n == null ? -1 : n.lastIndexOf('.'); return i < 1 ? "" : n.substring(i + 1).toLowerCase(Locale.ROOT); }
  static String imageType(String ext) { switch (ext) { case "jpg": case "jpeg": return "image/jpeg"; case "png": return "image/png"; case "webp": return "image/webp"; default: return null; } }
  private static boolean plain(Object o) { return o instanceof String && !((String) o).isEmpty() && !((String) o).matches("(?s).*[/\\\\:\\x00].*") && !o.equals(".") && !o.equals(".."); }
  private static String text(Object v, String or, int max) { String s = v instanceof String || v instanceof Number ? v.toString().trim() : ""; return s.isEmpty() ? or : s.substring(0, Math.min(max, s.length())); }
  static String cleanName(String s, int max) {
    String n = (s == null ? "" : s).replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]+", " ").replaceAll("\\s+", " ").trim();
    if (n.length() > max) n = n.substring(0, Character.isHighSurrogate(n.charAt(max - 1)) ? max - 1 : max);
    n = n.replaceAll("^[. ]+|[. ]+$", ""); if (n.isEmpty()) n = "Untitled";
    return KEPT.matcher(n).matches() ? "_" + n : n;
  }
  static String read(File f) throws IOException { return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8); }
  private static void replace(File to, String text) throws IOException { // never leaves a half-written file
    File tmp = new File(to.getPath() + ".new"); Files.write(tmp.toPath(), text.getBytes(StandardCharsets.UTF_8));
    Files.move(tmp.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING);
  }
  private static void move(File a, File b) throws IOException { Files.move(a.toPath(), b.toPath()); }
  private static void wipe(File f) { File[] in = Files.isSymbolicLink(f.toPath()) ? null : f.listFiles(); if (in != null) for (File x : in) wipe(x); f.delete(); }
  private File hidden(String kind) { return new File(root, "." + kind + "-" + UUID.randomUUID()); }

  // ---------- reading ----------
  private static Cd readInfo(File dir) { // null unless it's a CD folder; nothing in the file is trusted
    try {
      JSONObject j = new JSONObject(read(new File(dir, "cdcenter.json")));
      JSONArray list = j.optJSONArray("songs"); if (!"cdcenter-cd".equals(j.opt("format")) || list == null) return null;
      Cd c = new Cd(); c.dir = dir;
      for (int i = 0; i < Math.min(500, list.length()); i++) {
        JSONObject s = list.optJSONObject(i); if (s == null || !plain(s.opt("file")) || !AUDIO.contains(ext(s.optString("file")))) continue;
        Song x = new Song(); x.file = s.getString("file"); x.ext = ext(x.file); x.title = text(s.opt("title"), "Untitled", 200);
        double secs = s.optDouble("seconds", 0); x.secs = secs > 0 && secs < 1e6 ? secs : 0; c.songs.add(x);
      }
      if (c.songs.isEmpty()) return null;
      c.id = text(j.opt("id"), "cd-" + dir.getName(), 80); c.title = text(j.opt("title"), "Untitled CD", 200); c.artist = text(j.opt("artist"), "Unknown artist", 200);
      c.genre = text(j.opt("genre"), "", 60); c.year = j.optInt("year", 0); c.explicit = Boolean.TRUE.equals(j.opt("explicit")); c.added = j.optLong("added", 0);
      JSONArray k = j.optJSONArray("colors");
      c.colors = k != null && k.length() == 2 && HEX.matcher(k.optString(0)).matches() && HEX.matcher(k.optString(1)).matches() ? k : new JSONArray().put("#ff71ce").put("#01cdfe");
      c.cover = plain(j.opt("cover")) && imageType(ext(j.optString("cover"))) != null ? j.getString("cover") : null;
      return c;
    } catch (IOException | JSONException e) { return null; }
  }
  private List<File> folders() { List<File> out = new ArrayList<>(); File[] all = root.listFiles(); if (all != null) { Arrays.sort(all); for (File f : all) if (f.isDirectory()) out.add(f); } return out; }
  private void scan() {
    where.clear();
    for (File f : folders()) if (!f.getName().startsWith(".")) { Cd c = readInfo(f); if (c != null && !where.containsKey(c.id)) where.put(c.id, c); }
  }
  /** Clears up after being closed halfway through adding or removing a CD. */
  synchronized void tidy() {
    scan();
    for (File f : folders()) {
      if (!HIDDEN.matcher(f.getName()).matches()) continue;
      if (!f.getName().startsWith(".old-")) { wipe(f); continue; }
      Cd c = readInfo(f); if (c == null) continue;
      try { if (where.containsKey(c.id)) clearOld(c, where.get(c.id).dir); else { move(f, freeDir(c.artist, c.title)); scan(); } } catch (IOException e) { /* next time */ } // no new copy landed: keep the old one
    }
    scan();
  }
  private File freeDir(String artist, String title) {
    String base = cleanName(artist, 60) + " - " + cleanName(title, 60);
    for (int n = 1; ; n++) { File d = new File(root, n == 1 ? base : base + " (" + n + ")"); if (!d.exists()) return d; }
  }
  /** Deletes a replaced CD's own files. Anything else someone kept in that folder moves to the new one. */
  private void clearOld(Cd c, File to) throws IOException {
    new File(c.dir, "cdcenter.json").delete(); if (c.cover != null) new File(c.dir, c.cover).delete(); for (Song s : c.songs) new File(c.dir, s.file).delete();
    File[] rest = c.dir.listFiles(); if (rest != null) for (File f : rest) { File t = new File(to, f.getName()); if (t.exists()) t = new File(to, UUID.randomUUID().toString().substring(0, 8) + " " + f.getName()); move(f, t); }
    Files.delete(c.dir.toPath());
  }

  synchronized JSONArray list() throws JSONException {
    scan(); JSONArray out = new JSONArray();
    for (Cd c : where.values()) {
      long bytes = 0; JSONArray songs = new JSONArray();
      for (Song s : c.songs) { bytes += new File(c.dir, s.file).length(); songs.put(new JSONObject().put("title", s.title).put("secs", s.secs).put("ext", s.ext)); }
      File art = c.cover == null ? null : new File(c.dir, c.cover);
      out.put(new JSONObject().put("id", c.id).put("title", c.title).put("artist", c.artist).put("genre", c.genre).put("year", c.year == 0 ? JSONObject.NULL : c.year).put("explicit", c.explicit)
        .put("added", c.added > 0 ? c.added : c.dir.lastModified()).put("colors", c.colors).put("cover", art != null && art.isFile() && art.length() < 20_000_000 ? imageType(ext(c.cover)) : JSONObject.NULL).put("bytes", bytes).put("songs", songs));
    }
    return out;
  }
  synchronized File song(String id, int i) { Cd c = where.get(id); if (c == null || i < 0 || i >= c.songs.size()) return null; File f = new File(c.dir, c.songs.get(i).file); return f.isFile() ? f : null; }
  synchronized File cover(String id) { Cd c = where.get(id); if (c == null || c.cover == null) return null; File f = new File(c.dir, c.cover); return f.isFile() ? f : null; }

  // ---------- adding ----------
  /** Files go to a hidden temporary folder, which only becomes the CD once everything is there. */
  class Job {
    private final File tmp = hidden("adding"); private final JSONObject cd; private final JSONArray songs = new JSONArray(); private String cover;
    Job(JSONObject cd) throws IOException, JSONException {
      this.cd = cd; JSONArray in = cd.getJSONArray("songs"); if (in.length() == 0 || cd.optString("id").isEmpty()) throw new IOException("bad CD");
      for (int i = 0; i < Math.min(500, in.length()); i++) {
        JSONObject s = in.getJSONObject(i); String e = AUDIO.contains(s.optString("ext")) ? s.optString("ext") : "mp3"; double secs = s.optDouble("secs", 0);
        songs.put(new JSONObject().put("file", String.format(Locale.ROOT, "%02d %s.%s", i + 1, cleanName(s.optString("title"), 80), e)).put("title", s.optString("title")).put("seconds", secs > 0 && secs < 1e6 ? Math.round(secs) : 0));
      }
      Files.createDirectory(tmp.toPath());
    }
    File songFile(int i) throws JSONException { return new File(tmp, songs.getJSONObject(i).getString("file")); }
    /** Null when it isn't a kind of picture we keep. */
    File coverFile(String type) { String e = "image/jpeg".equals(type) ? "jpg" : "image/png".equals(type) ? "png" : "image/webp".equals(type) ? "webp" : null; if (e == null) return null; cover = "cover." + e; return new File(tmp, cover); }
    File coverFile() { return cover == null ? null : new File(tmp, cover); }
    void abort() { wipe(tmp); }
    void finish() throws IOException, JSONException { synchronized (Shelf.this) {
      for (int i = 0; i < songs.length(); i++) if (!songFile(i).isFile()) throw new IOException("Missing song " + (i + 1));
      JSONArray colors = cd.optJSONArray("colors"); int year = cd.optInt("year", 0); long added = cd.optLong("added", 0);
      replace(new File(tmp, "cdcenter.json"), new JSONObject().put("format", "cdcenter-cd").put("version", 1).put("id", cd.getString("id")).put("title", cd.optString("title")).put("artist", cd.optString("artist"))
        .put("genre", cd.isNull("genre") ? "" : cd.optString("genre")).put("year", year == 0 ? JSONObject.NULL : year).put("colors", colors == null ? JSONObject.NULL : colors).put("explicit", cd.optBoolean("explicit"))
        .put("added", added > 0 ? added : System.currentTimeMillis()).put("cover", cover == null ? JSONObject.NULL : cover).put("songs", songs).toString(2));
      scan();
      Cd old = where.get(cd.getString("id")); File was = null;
      if (old != null) { was = old.dir; File aside = hidden("old"); move(was, aside); old.dir = aside; }
      File dir = freeDir(cd.optString("artist"), cd.optString("title"));
      try { move(tmp, dir); } catch (IOException e) { if (old != null) move(old.dir, was); throw e; }
      if (old != null) try { clearOld(old, dir); } catch (IOException e) { /* tidy() finishes the job next time */ }
      scan();
    } }
  }
  Job begin(JSONObject cd) throws IOException, JSONException { return new Job(cd); }

  synchronized void remove(String id) throws IOException { scan(); Cd c = where.get(id); if (c == null) return; File gone = hidden("gone"); move(c.dir, gone); where.remove(id); wipe(gone); }

  // ---------- mixtapes ----------
  private File mixFile() { return new File(root, "mixtapes.json"); }
  synchronized JSONArray mixtapes() throws IOException {
    if (!mixFile().isFile()) return new JSONArray();
    String raw = read(mixFile()); JSONArray out = new JSONArray();
    try {
      JSONArray all = new JSONArray(raw);
      for (int i = 0; i < all.length(); i++) { JSONObject m = all.optJSONObject(i); if (m != null && m.opt("id") instanceof String && m.opt("name") instanceof String && m.optJSONArray("songs") != null) out.put(m); }
      return out;
    } catch (JSONException e) { move(mixFile(), new File(root, "mixtapes damaged " + System.currentTimeMillis() + ".json")); return new JSONArray(); } // kept, not overwritten
  }
  synchronized void saveMix(String id, JSONObject mix) throws IOException, JSONException { // mix = null removes it
    if (id.isEmpty()) throw new IOException("bad mixtape");
    JSONArray now = mixtapes(), out = new JSONArray();
    for (int i = 0; i < now.length(); i++) if (!id.equals(now.getJSONObject(i).getString("id"))) out.put(now.getJSONObject(i));
    if (mix != null) out.put(mix);
    replace(mixFile(), out.toString(2));
  }
}
