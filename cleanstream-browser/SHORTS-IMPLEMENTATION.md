# StreamClean Shorts implementation plan

## Product behavior
- Open Shorts from YouTube in a dedicated StreamClean full-screen portrait experience.
- Swipe up for the next Short and swipe down for the previous Short.
- Keep YouTube Home, Search, Library, History, menus, and account navigation native.
- Provide a clear top-left Back/exit control and consistent Android system Back behavior.
- Never allow a swipe transition to bypass the filtering handoff.

## Required playback sequence
1. Resolve and validate the selected Short video ID.
2. Create a fresh handoff ID bound to that video ID and source navigation context.
3. Capture captions and load the user's existing blocked-word settings.
4. Prepare the existing StreamClean player and verify its required muted/prepared state.
5. Start playback only after the existing safety gate passes.
6. On every swipe, repeat the sequence for the next/previous video. Never reuse a prior video's caption cues or handoff identity.
7. If caption capture, player readiness, or safety verification fails, pause/hold and show the existing per-video consent flow. Do not silently play raw YouTube audio.

## Architecture boundary
The Android GeckoView/WebExtension layer can recognize Shorts URLs and preserve the source context, but the swipe feed and full-screen player experience must be implemented in the hosted StreamClean player layer. The APK alone cannot reliably implement a queue of hosted player instances or guarantee that each transition uses fresh captions and filtering state.

## Acceptance tests
- YouTube navigation controls remain usable and are not intercepted as video selections.
- Opening a Short enters the dedicated full-screen StreamClean experience.
- Swipe up advances exactly one Short; swipe down returns exactly one Short.
- Every transition gets a new validated handoff ID and matching video ID.
- Captions and blocked-word matches belong to the active Short only.
- Failed caption/player/silence verification holds playback and offers explicit consent.
- Back and Android system Back return to the previous YouTube browsing context.
- Test portrait and landscape on a physical Android device, including rapid swipes and network delays.

## Current native change
The Android browser adds a top-left Back control alongside the existing toolbar Back and system Back handling. The native APK build validates that change; it does not by itself complete the hosted Shorts feed feature.
