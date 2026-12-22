(() => {
  "use strict";

  const mute = (root = document) => {
    try {
      root.querySelectorAll?.("video,audio").forEach(media => {
        try {
          media.muted = true;
          media.defaultMuted = true;
          media.volume = 0;
          media.pause();
        } catch (_) {}
      });
    } catch (_) {}
  };

  // GeckoView may suppress JavaScript alert dialogs unless a native prompt
  // delegate is installed. Use an in-page notice so a blocked tap is visible.
  const showNotice = message => {
    let notice = document.getElementById("cleanstream-handoff-notice");
    if (!notice) {
      notice = document.createElement("div");
      notice.id = "cleanstream-handoff-notice";
      Object.assign(notice.style, {
        position: "fixed",
        zIndex: "2147483647",
        top: "env(safe-area-inset-top, 8px)",
        left: "12px",
        right: "12px",
        padding: "14px 16px",
        borderRadius: "12px",
        background: "#191919",
        color: "#fff",
        border: "1px solid #e23b3b",
        boxShadow: "0 8px 30px rgba(0,0,0,.5)",
        font: "14px/1.4 sans-serif",
        textAlign: "left"
      });
      document.documentElement.appendChild(notice);
    }
    notice.textContent = message;
    notice.style.display = "block";
  };

  const getElement = event => {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    for (const item of path) {
      if (item instanceof Element) return item;
    }
    return event.target instanceof Element ? event.target : event.target?.parentElement || null;
  };

  const getVideoUrl = element => {
    let current = element;
    for (let depth = 0; current && depth < 10; depth++, current = current.parentElement) {
      const link = current.matches?.("a[href]") ? current : current.querySelector?.("a[href]");
      if (link?.href) {
        try {
          const url = new URL(link.href, location.href);
          const isYouTube = url.hostname === "youtube.com" ||
            url.hostname.endsWith(".youtube.com") || url.hostname === "youtu.be";
          const isVideo = url.pathname === "/watch" || url.pathname.startsWith("/shorts/") ||
            url.hostname === "youtu.be";
          if (isYouTube && isVideo && (url.searchParams.has("v") || url.hostname === "youtu.be" || url.pathname.startsWith("/shorts/"))) {
            return url;
          }
        } catch (_) {}
      }

      const id = current.getAttribute?.("data-video-id") ||
        current.getAttribute?.("data-videoid");
      if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) {
        return new URL("/watch?v=" + id, "https://m.youtube.com");
      }
    }
    return null;
  };

  const blockVideoSelection = event => {
    const element = getElement(event);
    if (!element) return;
    const url = getVideoUrl(element);
    if (!url) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();
    showNotice("CleanStream caught this video selection. Player handoff is the next integration step. No YouTube video audio will play in this test build.");
    mute();
  };

  // Cover mouse, touch and pointer-driven navigation used by YouTube's mobile UI.
  document.addEventListener("click", blockVideoSelection, true);
  document.addEventListener("pointerup", blockVideoSelection, true);
  document.addEventListener("touchend", blockVideoSelection, { capture: true, passive: false });

  const stopMedia = event => {
    if (event.target instanceof HTMLMediaElement) {
      try {
        event.target.muted = true;
        event.target.defaultMuted = true;
        event.target.volume = 0;
        event.target.pause();
      } catch (_) {}
      event.stopImmediatePropagation();
    }
  };
  document.addEventListener("play", stopMedia, true);
  document.addEventListener("playing", stopMedia, true);
  document.addEventListener("loadeddata", () => mute(), true);

  new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
    if (node.nodeType === Node.ELEMENT_NODE) mute(node);
  }))).observe(document, { childList: true, subtree: true });

  mute();
})();
