package com.cleanstream.browser

import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ImageView
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.WindowCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.WebExtension

class MainActivity : ComponentActivity() {
    private lateinit var runtime: GeckoRuntime
    private lateinit var session: GeckoSession
    private lateinit var title: TextView
    private lateinit var progress: ProgressBar
    private lateinit var back: Button
    private lateinit var root: LinearLayout
    private lateinit var toolbar: LinearLayout
    private var canBack = false
    private var isWebFullscreen = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.rgb(15, 15, 15)
        window.navigationBarColor = Color.rgb(15, 15, 15)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
            show(androidx.core.view.WindowInsetsCompat.Type.statusBars() or
                androidx.core.view.WindowInsetsCompat.Type.navigationBars())
        }
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(15, 15, 15))
        }
        toolbar = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(25, 25, 25))
            setPadding(dp(8), dp(4), dp(8), dp(4))
        }
        val brandRow = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(38)
        }
        val logo = ImageView(this).apply {
            setImageResource(R.drawable.streamclean_logo)
            contentDescription = "StreamClean"
            scaleType = android.widget.ImageView.ScaleType.FIT_CENTER
        }
        brandRow.addView(logo, LinearLayout.LayoutParams(dp(32), dp(32)).apply {
            marginEnd = dp(8)
        })
        val brand = TextView(this).apply {
            text = "StreamClean"
            textSize = 16f
            maxLines = 1
            includeFontPadding = false
            setTextColor(Color.WHITE)
            setPadding(dp(4), dp(4), dp(4), dp(4))
        }
        val settings = button("Settings") { session.loadUri(SETTINGS) }
        brandRow.addView(brand, LinearLayout.LayoutParams(0, -2, 1f))
        brandRow.addView(settings)

        val navRow = LinearLayout(this).apply {
            gravity = Gravity.CENTER
            orientation = LinearLayout.HORIZONTAL
            minimumHeight = dp(44)
        }
        back = button("‹  Back") { if (canBack) session.goBack() }
        val forward = button("Forward  ›") { session.goForward() }
        val reload = button("↻  Reload") { session.reload() }
        val home = button("⌂  YouTube") { session.loadUri(HOME) }
        navRow.addView(back, LinearLayout.LayoutParams(0, dp(44), 1f))
        navRow.addView(forward, LinearLayout.LayoutParams(0, dp(44), 1f))
        navRow.addView(reload, LinearLayout.LayoutParams(0, dp(44), 1f))
        navRow.addView(home, LinearLayout.LayoutParams(0, dp(44), 1f))
        toolbar.addView(brandRow)
        toolbar.addView(navRow)
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            visibility = View.GONE
        }
        title = TextView(this).apply {
            text = "Starting YouTube…"
            textSize = 11f
            setTextColor(Color.LTGRAY)
            setPadding(dp(10), dp(5), dp(10), dp(5))
            maxLines = 1
            setSingleLine(true)
        }
        val view = GeckoView(this)
        root.addView(toolbar)
        root.addView(progress, LinearLayout.LayoutParams(-1, 3))
        root.addView(title)
        root.addView(view, LinearLayout.LayoutParams(-1, 0, 1f))
        // Android 15+ enforces edge-to-edge for modern target SDKs. Apply the
        // system-bar and display-cutout insets to the native root so neither
        // the toolbar nor YouTube's bottom navigation sits under system UI.
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val safe = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            if (isWebFullscreen) {
                view.setPadding(0, 0, 0, 0)
            } else {
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            }
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(root)
        setContentView(root)

        runtime = GeckoRuntime.create(this)
        session = GeckoSession()
        session.open(runtime)
        // GeckoView reports web fullscreen requests to the host app. The host
        // must hide its own browser chrome and Android system bars; otherwise
        // the page's fullscreen element is clipped to the browser viewport.
        session.contentDelegate = object : GeckoSession.ContentDelegate {
            override fun onFullScreen(session: GeckoSession, fullScreen: Boolean) {
                isWebFullscreen = fullScreen
                toolbar.visibility = if (fullScreen) View.GONE else View.VISIBLE
                progress.visibility = if (fullScreen) View.GONE else View.GONE
                title.visibility = if (fullScreen) View.GONE else View.VISIBLE
                val controller = WindowCompat.getInsetsController(window, window.decorView)
                controller.systemBarsBehavior =
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                if (fullScreen) {
                    controller.hide(WindowInsetsCompat.Type.systemBars())
                    root.setPadding(0, 0, 0, 0)
                } else {
                    controller.show(WindowInsetsCompat.Type.systemBars())
                    ViewCompat.requestApplyInsets(root)
                }
            }
        }
        // YouTube's iframe autoplay request is handled by GeckoView, not by
        // playerVars alone. Grant autoplay only for the allowlisted browser
        // session domains. CleanPlayer still verifies mute before playVideo().
        session.permissionDelegate = object : GeckoSession.PermissionDelegate {
            override fun onContentPermissionRequest(
                session: GeckoSession,
                perm: GeckoSession.PermissionDelegate.ContentPermission
            ): GeckoResult<Int>? {
                val host = Uri.parse(perm.uri).host?.lowercase().orEmpty()
                val allowedHost = DOMAINS.any { host == it || host.endsWith(".$it") }
                val autoplayPermission =
                    perm.permission == GeckoSession.PermissionDelegate.PERMISSION_AUTOPLAY_INAUDIBLE ||
                    perm.permission == GeckoSession.PermissionDelegate.PERMISSION_AUTOPLAY_AUDIBLE
                val value = if (allowedHost && autoplayPermission) {
                    GeckoSession.PermissionDelegate.ContentPermission.VALUE_ALLOW
                } else {
                    GeckoSession.PermissionDelegate.ContentPermission.VALUE_DENY
                }
                return GeckoResult.fromValue(value)
            }
        }
        session.navigationDelegate = object : GeckoSession.NavigationDelegate {
            override fun onLoadRequest(
                session: GeckoSession,
                request: GeckoSession.NavigationDelegate.LoadRequest
            ): GeckoResult<AllowOrDeny> {
                val host = Uri.parse(request.uri).host?.lowercase().orEmpty()
                val allowed = DOMAINS.any { host == it || host.endsWith(".$it") }
                return GeckoResult.fromValue(if (allowed) AllowOrDeny.ALLOW else AllowOrDeny.DENY)
            }
            override fun onCanGoBack(session: GeckoSession, value: Boolean) {
                canBack = value
                runOnUiThread { back.isEnabled = value }
            }
            override fun onLocationChange(
                session: GeckoSession,
                url: String?,
                perms: MutableList<GeckoSession.PermissionDelegate.ContentPermission>,
                hasUserGesture: Boolean
            ) {
                runOnUiThread { title.text = (url ?: "YouTube").substringBefore('?').take(100) }
            }
        }
        session.progressDelegate = object : GeckoSession.ProgressDelegate {
            override fun onPageStart(session: GeckoSession, url: String) {
                runOnUiThread { progress.visibility = View.VISIBLE }
            }
            override fun onPageStop(session: GeckoSession, success: Boolean) {
                runOnUiThread { progress.visibility = View.GONE }
            }
            override fun onProgressChange(session: GeckoSession, value: Int) {
                runOnUiThread { progress.progress = value }
            }
        }
        view.setSession(session)
        runtime.webExtensionController.ensureBuiltIn(
            "resource://android/assets/youtube-guard/",
            "youtube-guard@cleanstream.local"
        ).accept(
            { extension: WebExtension? ->
                if (extension == null) {
                    runOnUiThread {
                        title.text = "WARNING: guard unavailable. Do not play videos."
                        session.loadUri(HOME)
                    }
                } else {
                    android.util.Log.i("StreamCleanBrowser", "Guard installed: ${extension.id}")
                    runOnUiThread {
                        title.text = "Experimental guard installed. Testing YouTube…"
                        session.loadUri(HOME)
                    }
                }
            },
            { error: Throwable? ->
                if (error != null) {
                    android.util.Log.e("StreamCleanBrowser", "Guard install failed", error)
                }
                runOnUiThread {
                    title.text = "WARNING: guard failed. Do not play videos."
                    session.loadUri(HOME)
                }
            }
        )
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (isWebFullscreen) {
                    session.exitFullScreen()
                } else if (canBack) {
                    session.goBack()
                } else {
                    finish()
                }
            }
        })
    }

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()

    private fun button(label: String, action: () -> Unit) =
        Button(this).apply {
            text = label
            textSize = 12f
            isAllCaps = false
            minWidth = 0
            minimumWidth = dp(48)
            minHeight = 0
            minimumHeight = dp(44)
            setPadding(dp(3), 0, dp(3), 0)
            includeFontPadding = false
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(48, 48, 48)))
            contentDescription = label
            setOnClickListener { action() }
        }

    override fun onResume() {
        super.onResume()
        if (::session.isInitialized) session.setActive(true)
    }
    override fun onPause() {
        if (::session.isInitialized) session.setActive(false)
        super.onPause()
    }
    override fun onDestroy() {
        if (::session.isInitialized) session.close()
        super.onDestroy()
    }

    companion object {
        private const val HOME = "https://m.youtube.com/"
        private const val SETTINGS = "https://stream-clean.base44.app/blocklist"
        private val DOMAINS = setOf(
            "youtube.com", "youtu.be", "youtube-nocookie.com", "ytimg.com",
            "ggpht.com", "google.com", "gstatic.com", "googleusercontent.com",
            "googleapis.com", "googlevideo.com", "base44.app", "base44.com"
        )
    }
}
