(() => {
  "use strict";
  const PAGE_CHANNEL = "cleanstream-page";
  const EXTENSION_CHANNEL = "cleanstream-extension";
  const PROTOCOL_VERSION = 1;
  const HANDOFF_TTL_MS = 10 * 60 * 1000;

  function reply(requestId, payload) {
    window.postMessage(
      { channel: EXTENSION_CHANNEL, v: PROTOCOL_VERSION, requestId, payload },
      window.location.origin
    );
  }

  window.addEventListener("message", async event => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.channel !== PAGE_CHANNEL || data.v !== PROTOCOL_VERSION ||
        typeof data.requestId !== "string") return;

    if (data.type === "hello") {
      reply(data.requestId, {
        ok: true,
        protection: "UNVERIFIED",
        reason: "native-browser-guard-is-best-effort",
        checks: ["handoff-id", "video-id"]
      });
      return;
    }
    if (data.type === "status") {
      reply(data.requestId, { ok: true, accepted: true });
      return;
    }
    if (data.type !== "captions") return;

    const payload = data.payload || {};
    const handoffId = payload.handoffId;
    const videoId = payload.videoId;
    if (!/^[a-f0-9]{32}$/.test(handoffId || "") || !/^[A-Za-z0-9_-]{11}$/.test(videoId || "")) {
      reply(data.requestId, { ok: false, reason: "malformed-handoff" });
      return;
    }

    try {
      const key = "cleanstream_handoff_" + handoffId;
      const stored = await browser.storage.local.get(key);
      const record = stored[key];
      if (!record || record.handoffId !== handoffId || record.videoId !== videoId ||
          !Number.isFinite(record.expiresAt) || record.expiresAt < Date.now() ||
          Date.now() - record.issuedAt > HANDOFF_TTL_MS) {
        reply(data.requestId, { ok: false, reason: "browser-captions-unavailable" });
        return;
      }
      const captions = record.captions;
      if (!captions || captions.videoId !== videoId || !Array.isArray(captions.cues) || !captions.cues.length) {
        reply(data.requestId, { ok: false, reason: record.captionError || "browser-captions-unavailable" });
        return;
      }
      reply(data.requestId, { ok: true, ...captions });
    } catch (_) {
      reply(data.requestId, { ok: false, reason: "native-caption-read-failed" });
    }
  });
})();