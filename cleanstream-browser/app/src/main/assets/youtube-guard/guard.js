(() => {
  "use strict";

  const CLEANSTREAM_WATCH = "https://stream-clean.base44.app/watch/";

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

  const videoIdFromUrl = url => {
    if (!url) return null;
    let id = null;
    if (url.hostname === "youtu.be") {
      id = url.pathname.split("/").filter(Boolean)[0];
    } else if (url.pathname === "/watch") {
      id = url.searchParams.get("v");
    } else if (/^\/(shorts|live|embed)\//.test(url.pathname)) {
      id = url.pathname.split("/")[2];
    }
    return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  };

  const getVideoId = element => {
    let current = element;
    for (let depth = 0; current && depth < 12; depth++, current = current.parentElement) {
      const candidates = [];
      if (current.matches?.("a[href]")) candidates.push(current);
      current.querySelectorAll?.("a[href]").forEach(link => candidates.push(link));
      for (const link of candidates) {
        try {
          const url = new URL(link.href, location.href);
          if (
            url.hostname === "youtube.com" ||
            url.hostname.endsWith(".youtube.com") ||
            url.hostname === "youtu.be"
          ) {
            const id = videoIdFromUrl(url);
            if (id) return id;
          }
        } catch (_) {}
      }

      const dataId = current.getAttribute?.("data-video-id") ||
        current.getAttribute?.("data-videoid");
      if (dataId && /^[a-zA-Z0-9_-]{11}$/.test(dataId)) return dataId;
    }
    return null;
  };

  let handingOff = false;
  const handoff = event => {
    if (handingOff) return;
    const videoId = getVideoId(getElement(event));
    if (!videoId) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();
    handingOff = true;

    // Keep the YouTube source silent while navigation leaves the page.
    mute();
    showNotice("Opening this video in CleanStream…");

    const destination = CLEANSTREAM_WATCH + encodeURIComponent(videoId);
    try {
      location.assign(destination);
    } catch (_) {
      handingOff = false;
      showNotice("CleanStream could not open this video. YouTube playback remains blocked.");
    }
  };

  // Capture the click before YouTube's own SPA navigation handler.
  document.addEventListener("click", handoff, true);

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
