# CleanStream Browser APK proof of concept

This is a separate native Android project. It does not modify the CleanStream Base44 app's authentication or backend. The handoff test uses package ID `com.cleanstream.browser.handoff` and is installed alongside the earlier `CleanStream Browser` proof of concept, so the earlier app and its sign-in data remain untouched.

It embeds Mozilla GeckoView and opens the real YouTube mobile website. Google/YouTube sign-in has been confirmed working on the test device.

## Video handoff

The browser guard intercepts detected YouTube video, Shorts, and live-video link taps and navigates to the existing CleanStream watch route at `https://stream-clean.base44.app/watch/{videoId}`. The existing Base44 watch page and CleanPlayer handle caption retrieval, the user's blocklist, timed muting, watch history, and playlists.

The CleanPlayer now attempts to mute the YouTube player immediately when it becomes ready. If it cannot establish the muted state, it does not mark the player ready. If captions are unavailable, the existing watch page requires per-video consent before mounting the unfiltered player.

## Safety and limitations

This is still an experimental proof of concept, not a production guarantee of zero unfiltered audio. The browser guard is best-effort and the new handoff has not yet been validated on the physical device. YouTube can change its mobile page structure, and some cards or playback paths may not be detected. Verify each test manually. If the handoff fails, do not assume the video is filtered.

The guard is installed only in the top-level YouTube browsing page, not in the embedded YouTube player iframe used by CleanPlayer. This is intentional: the guard must not block the CleanStream player itself.

## Build

GitHub Actions builds a debug APK using Gradle 8.13, JDK 17, and Android SDK 36. The APK is uploaded as the workflow artifact named `CleanStream-Browser-debug-APK`.
