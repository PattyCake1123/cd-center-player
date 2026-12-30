// SPDX-License-Identifier: GPL-3.0-or-later
package com.cdcenter.player;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.drawable.Icon;
import android.media.*;
import android.media.session.*;
import android.os.*;
import org.json.JSONObject;

/** Keeps music going with the screen off, and shows it on the lock screen. The page does the playing. */
public class PlayService extends Service {
  private static final String CHANNEL = "playing"; private static final int ID = 1, REST = 10 * 60 * 1000;
  private static PlayService live; private static JSONObject now = new JSONObject(); private static Bitmap art; private static boolean starting;

  private MediaSession session; private PowerManager.WakeLock awake; private final Handler main = new Handler(Looper.getMainLooper());
  private final Runnable rest = this::stopSelf; // paused for ten minutes: let the phone put the app away
  private final BroadcastReceiver unplugged = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { MainActivity.media("pause", 0); } };

  /** Called on the main thread whenever the song, position or play state changes. */
  static void update(Context c, JSONObject state) {
    if (!state.optString("title").equals(now.optString("title")) || !state.optString("album").equals(now.optString("album"))) art = null;
    now = state; String s = state.optString("state");
    if (live != null) { if (s.equals("none")) live.stopSelf(); else live.show(); }
    else if (s.equals("playing") && !starting) try { c.startForegroundService(new Intent(c, PlayService.class)); starting = true; } catch (IllegalStateException e) { /* in the background: plays without lock-screen controls */ }
  }
  static void art(Bitmap b) { art = b; if (live != null) live.show(); }

  @Override public void onCreate() {
    live = this; starting = false;
    NotificationChannel ch = new NotificationChannel(CHANNEL, "Now playing", NotificationManager.IMPORTANCE_LOW); ch.setShowBadge(false);
    getSystemService(NotificationManager.class).createNotificationChannel(ch);
    awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "cdcenter:playing"); awake.setReferenceCounted(false);
    session = new MediaSession(this, "CD Center Player");
    session.setCallback(new MediaSession.Callback() {
      @Override public void onPlay() { MainActivity.media("play", 0); }
      @Override public void onPause() { MainActivity.media("pause", 0); }
      @Override public void onStop() { MainActivity.media("stop", 0); }
      @Override public void onSkipToNext() { MainActivity.media("nexttrack", 0); }
      @Override public void onSkipToPrevious() { MainActivity.media("previoustrack", 0); }
      @Override public void onSeekTo(long ms) { MainActivity.media("seekto", ms / 1000.0); }
    });
    session.setActive(true);
    IntentFilter f = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
    if (Build.VERSION.SDK_INT >= 33) registerReceiver(unplugged, f, RECEIVER_NOT_EXPORTED); else registerReceiver(unplugged, f);
  }
  @Override public int onStartCommand(Intent i, int flags, int id) {
    show(); // Android insists on this right after starting, even if playback has already stopped
    if (i != null && i.getAction() != null) MainActivity.media(i.getAction(), 0);
    else if (now.optString("state").equals("none")) stopSelf();
    return START_NOT_STICKY;
  }
  private Notification.Action button(int icon, String label, String action) {
    PendingIntent p = PendingIntent.getService(this, 0, new Intent(this, PlayService.class).setAction(action), PendingIntent.FLAG_IMMUTABLE);
    return new Notification.Action.Builder(Icon.createWithResource(this, icon), label, p).build();
  }
  private void show() {
    boolean playing = now.optString("state").equals("playing"); String title = now.optString("title"), artist = now.optString("artist");
    MediaMetadata.Builder m = new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title).putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
      .putString(MediaMetadata.METADATA_KEY_ALBUM, now.optString("album")).putLong(MediaMetadata.METADATA_KEY_DURATION, (long) (now.optDouble("len", 0) * 1000));
    if (art != null) m.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art);
    session.setMetadata(m.build());
    session.setPlaybackState(new PlaybackState.Builder().setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, (long) (now.optDouble("at", 0) * 1000), playing ? 1 : 0)
      .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO).build());
    Notification n = new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_disc).setContentTitle(title).setContentText(artist).setLargeIcon(art).setVisibility(Notification.VISIBILITY_PUBLIC).setShowWhen(false).setOngoing(playing)
      .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE))
      .addAction(button(android.R.drawable.ic_media_previous, "Previous", "previoustrack"))
      .addAction(playing ? button(android.R.drawable.ic_media_pause, "Pause", "pause") : button(android.R.drawable.ic_media_play, "Play", "play"))
      .addAction(button(android.R.drawable.ic_media_next, "Next", "nexttrack"))
      .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2)).build();
    startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
    main.removeCallbacks(rest);
    if (playing) awake.acquire(); else { if (awake.isHeld()) awake.release(); main.postDelayed(rest, REST); }
  }
  @Override public void onTaskRemoved(Intent i) { stopSelf(); }
  @Override public void onDestroy() { live = null; main.removeCallbacks(rest); unregisterReceiver(unplugged); if (awake.isHeld()) awake.release(); session.release(); }
  @Override public IBinder onBind(Intent i) { return null; }
}
