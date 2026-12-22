(() => {
  "use strict";
  const mute = (root = document) => {
    try {
      root.querySelectorAll?.("video,audio").forEach(m => {
        try { m.muted = true; m.defaultMuted = true; m.volume = 0; m.pause(); } catch (_) {}
      });
    } catch (_) {}
  };
  const stop = e => {
    if (e.target instanceof HTMLMediaElement) {
      try { e.target.muted = true; e.target.defaultMuted = true; e.target.volume = 0; e.target.pause(); } catch (_) {}
      e.stopImmediatePropagation();
    }
  };
  document.addEventListener("play", stop, true);
  document.addEventListener("playing", stop, true);
  document.addEventListener("loadeddata", () => mute(), true);
  new MutationObserver(records => records.forEach(r => r.addedNodes.forEach(n => {
    if (n.nodeType === Node.ELEMENT_NODE) mute(n);
  }))).observe(document, { childList: true, subtree: true });
  document.addEventListener("click", e => {
    const a = e.target?.closest?.("a[href]");
    if (!a) return;
    let u; try { u = new URL(a.href, location.href); } catch (_) { return; }
    if ((u.hostname === "youtube.com" || u.hostname.endsWith(".youtube.com") || u.hostname === "youtu.be") &&
        (u.pathname === "/watch" || u.pathname.startsWith("/shorts/"))) {
      e.preventDefault(); e.stopImmediatePropagation();
      alert("Video playback handoff is not included in this test build. This build tests browsing and sign-in only.");
    }
  }, true);
  mute();
})();
