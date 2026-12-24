package com.guichaguri.trackplayer.service;

/**
 * Process-wide playback flag.
 *
 * CarWith's keep-alive service lives in the app module and needs to know
 * whether audio is still running before it gives up its foreground slot. The
 * React Native module's own bindings are not accessible from there, so the
 * player publishes the state through this tiny holder.
 */
public final class PlaybackStatus {

    /** True while TrackPlayer is playing or buffering. */
    public static volatile boolean playing = false;

    /** True while the CarWith virtual display is attached (car page visible). */
    public static volatile boolean carVisible = false;

    /**
     * True between MusicService.onCreate and onDestroy. A Binder object can
     * outlive its service in-process, so JS must check this flag before
     * trusting its cached "player initialized" state.
     */
    public static volatile boolean serviceAlive = false;

    private PlaybackStatus() {
    }
}
