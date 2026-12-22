# CleanStream Native Browser Caption Test

This is an isolated Android test build using GeckoView. It does not modify the CleanStream Base44 backend or authentication. Package ID: `com.cleanstream.browser.captions`, so it installs beside the earlier test apps.

## Caption handoff

When a video is selected, the native browser opens the real YouTube watch page while its page-level media guard pauses and mutes media. A page-context observer reuses the caption-capture logic already tested in the CleanStream browser prototype. It reads YouTube's own player response and caption track using the signed-in browser session.

The native extension stores a short-lived, video-bound caption payload locally and then opens the existing Base44 `/watch/{videoId}` route with a one-time-format handoff ID. The existing watch page reads the payload through its existing browser-caption message contract. Caption text is not placed in the URL and no Base44 backend/auth changes are required.

If captions cannot be captured or transferred, the watch page remains blocked until the user explicitly accepts unfiltered playback for that video.

## Important limits

This is an experimental test build. The YouTube source-page mute/pause guard is best-effort and is not a system-level media block. Do not treat it as a production guarantee of zero unfiltered audio. The native bridge reports protection as UNVERIFIED rather than claiming that source audio is cryptographically or browser-level blocked. YouTube may change its page structure, and some videos may not expose a usable caption track to the signed-in session.

The first launch of this new package has separate browser data. Sign in to YouTube again in this test app.
