# CleanStream Browser APK proof of concept

This is a separate native Android project. It does not modify the CleanStream Base44 app or its backend.

It embeds Mozilla GeckoView and opens the real YouTube mobile website. This build is for testing YouTube browsing and Google sign-in only. Watch/Shorts selection is blocked with a notice; integration with the existing CleanStream player is not included yet.

## Safety and limitations
The bundled media guard is experimental best-effort muting/pausing, not a guarantee of zero audio leakage. Do not treat this build as a safe filtered player. If the guard fails to install, the app displays a warning. Google may reject sign-in in an embedded browser context. Do not use user-agent spoofing to evade Google's restrictions.

## Build
The GitHub Actions workflow builds a debug APK using Gradle 8.13, JDK 17, and Android SDK 36. The APK is uploaded as the workflow artifact named CleanStream-Browser-debug-APK.
