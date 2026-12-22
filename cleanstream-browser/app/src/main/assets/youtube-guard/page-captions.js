// CleanStream caption observer. Runs in YouTube's MAIN world.
// Observe YouTube's own player response on the actual watch page. Caption
// capture may issue a separate, client-consistent InnerTube request; it is
// optional to the protected handoff and never controls the audio guards.
(() => {
  if (window.__cleanStreamCaptionObserver) return;
  window.__cleanStreamCaptionObserver = true;
  const REQUEST = "cleanstream-caption-request";
  const RESPONSE = "cleanstream-caption-response";
  const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
  const players = new Map();
  const nextResponses = new Map();
  const pending = new Map();
  const captureDiagnostics = new Map();

  function diagnosticsFor(videoId) {
    if (!captureDiagnostics.has(videoId)) {
      captureDiagnostics.set(videoId, {
        initialDataType: "unknown",
        initialDataStringParsed: false,
        nextResponsesSeen: 0,
        nextResponsesWithParams: 0
      });
    }
    return captureDiagnostics.get(videoId);
  }

  function videoIdFromUrl(url) {
    try {
      const u = new URL(url, location.href);
      return u.searchParams.get("v") || (u.pathname.match(/\/(?:shorts|live|embed)\/([\w-]{11})/) || [])[1] || null;
    } catch { return null; }
  }
  function remember(url, data) {
    if (!/\/youtubei\/v1\/player(?:\?|$)/.test(url || "")) return;
    const id = data?.videoDetails?.videoId || data?.videoId || videoIdFromUrl(location.href);
    if (!VIDEO_ID.test(id || "") || !data || typeof data !== "object") return;
    players.set(id, data);
    const waiter = pending.get(id);
    // A player response without caption tracks is not sufficient to finish
    // capture; leave the waiter alive for the following /next transcript data.
    if (waiter && (nextResponses.has(id) || chooseCaptionTrack(data))) {
      clearTimeout(waiter.timer);
      pending.delete(id);
      deliver(id, data, waiter.requestId);
    }
  }
  function transcriptParamsFrom(value, depth = 0) {
    if (!value || typeof value !== "object" || depth > 24) return null;
    const params = value.getTranscriptEndpoint?.params;
    if (typeof params === "string" && params.trim()) return params;
    for (const child of Object.values(value)) {
      const found = transcriptParamsFrom(child, depth + 1);
      if (found) return found;
    }
    return null;
  }

  function rememberNext(url, data, requestBody) {
    if (url && !/\/youtubei\/v1\/next(?:\?|$)/.test(url)) return;
    if (!data || typeof data !== "object") return;
    let request = null;
    try {
      if (typeof requestBody === "string") request = JSON.parse(requestBody);
      else if (requestBody && typeof requestBody === "object") request = requestBody;
    } catch {}
    const id = request?.videoId || data?.currentVideoEndpoint?.watchEndpoint?.videoId || videoIdFromUrl(location.href);
    if (!VIDEO_ID.test(id || "")) return;
    const diagnostic = diagnosticsFor(id);
    if (url) diagnostic.nextResponsesSeen += 1;
    const rawParams = transcriptParamsFrom(data);
    if (rawParams) {
      if (url) diagnostic.nextResponsesWithParams += 1;
      // getTranscriptEndpoint.params is already the opaque value YouTube
      // expects in the JSON request body. It can contain percent escapes
      // (for example %3D padding); decoding it changes the signed/encoded
      // value and can make an otherwise valid transcript request fail.
      nextResponses.set(id, { params: rawParams, responseContext: data.responseContext || null });
      // ytInitialData or /next may arrive after the content script has already
      // requested captions. Wake that request as soon as the endpoint params
      // become available instead of waiting for an unrelated player response.
      const waiter = pending.get(id);
      if (waiter) {
        clearTimeout(waiter.timer);
        pending.delete(id);
        deliver(id, players.get(id) || null, waiter.requestId);
      }
    }
  }

  function rememberGlobal(value, source = "global") {
    if (!value) return;
    let data = value;
    // On YouTube's mobile-web page ytInitialData is commonly a JSON string,
    // not an object. Parse it before looking for transcript endpoint params.
    if (source === "initial-data") {
      const diagnostic = diagnosticsFor(videoIdFromUrl(location.href));
      diagnostic.initialDataType = typeof value;
    }
    if (typeof data === "string") {
      try {
        data = JSON.parse(data);
        if (source === "initial-data") diagnosticsFor(videoIdFromUrl(location.href)).initialDataStringParsed = true;
      } catch { return; }
    }
    if (!data || typeof data !== "object") return;

    // Initial page data can contain the transcript endpoint even when there
    // is no player response. Treat it as /next-style data, not a player.
    try { rememberNext(null, data, null); } catch {}

    const isPlayerResponse = Boolean(
      data.videoDetails || data.captions || data.playabilityStatus
    );
    if (!isPlayerResponse) return;
    const id = data?.videoDetails?.videoId || videoIdFromUrl(location.href);
    if (!VIDEO_ID.test(id || "")) return;
    players.set(id, data);
    const waiter = pending.get(id);
    if (waiter && (nextResponses.has(id) || chooseCaptionTrack(data))) {
      clearTimeout(waiter.timer);
      pending.delete(id);
      deliver(id, data, waiter.requestId);
    }
  }
  function scanGlobals() {
    try { rememberGlobal(window.ytInitialPlayerResponse); } catch {}
    try { rememberGlobal(window.ytplayer?.config?.args?.player_response); } catch {}
    try { rememberGlobal(window.ytplayer?.config?.args?.playerResponse); } catch {}
    try { rememberGlobal(window.ytInitialData, "initial-data"); } catch {}
  }

  // YouTube normally uses fetch, but mobile variants and browser builds may
  // expose the player response through XHR or a page global instead.
  const originalFetch = window.fetch;
  window.fetch = async function(...args) {
    const response = await originalFetch.apply(this, args);
    try {
      const request = args[0];
      const url = typeof request === "string" ? request : request?.url;
      if (url && /\/youtubei\/v1\/player(?:[?]|$)/.test(url)) {
        response.clone().json().then(data => remember(url, data)).catch(() => {});
      } else if (url && /\/youtubei\/v1\/next(?:[?]|$)/.test(url)) {
        response.clone().json().then(data => rememberNext(url, data, args[1]?.body)).catch(() => {});
      }
    } catch {}
    return response;
  };

  const originalXhrOpen = XMLHttpRequest.prototype.open;
  const originalXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    this.__cleanStreamUrl = String(url || "");
    return originalXhrOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function(...args) {
    this.__cleanStreamBody = args[0];
    if (/\/youtubei\/v1\/(?:player|next)(?:[?]|$)/.test(this.__cleanStreamUrl || "")) {
      this.addEventListener("load", () => {
        try {
          if (this.status >= 200 && this.status < 300) {
            const data = JSON.parse(this.responseText);
            if (/\/youtubei\/v1\/player(?:[?]|$)/.test(this.__cleanStreamUrl || "")) {
              remember(this.__cleanStreamUrl, data);
            } else {
              rememberNext(this.__cleanStreamUrl, data, this.__cleanStreamBody);
            }
          }
        } catch {}
      }, { once: true });
    }
    return originalXhrSend.apply(this, args);
  };

  // Some YouTube clients publish the parsed response globally after the
  // network request. Check briefly after page startup and on request arrival.
  const globalScan = setInterval(scanGlobals, 250);
  setTimeout(() => clearInterval(globalScan), 20000);
  scanGlobals();

  function words(text) { return (text || "").split(/\s+/).filter(Boolean); }
  function timedWords(text, start, duration) {
    const parts = words(text), total = parts.reduce((n, w) => n + w.length, 0) || 1;
    const spoken = Math.min(duration, Math.max(0.6, parts.length * 0.34));
    let cursor = 0;
    return parts.map(part => {
      const span = part.length / total * spoken;
      const token = { text: part, start: start + cursor, end: start + cursor + span };
      cursor += span; return token;
    });
  }
  function tokensFromTimedSegments(segments, lineStart, lineEnd) {
    const usable = (segments || []).filter(segment => typeof segment?.utf8 === "string" && segment.utf8);
    const hasOffsets = usable.some(segment => Number.isFinite(Number(segment.tOffsetMs)));
    if (!hasOffsets) {
      const text = usable.map(segment => segment.utf8).join("").replace(/\s+/g, " ").trim();
      return timedWords(text, lineStart, Math.max(0.1, lineEnd - lineStart));
    }
    const tokens = [];
    let cursor = lineStart;
    for (let index = 0; index < usable.length; index += 1) {
      const segment = usable[index];
      const text = segment.utf8.replace(/\s+/g, " ").trim();
      if (!text) continue;
      const rawOffset = Number(segment.tOffsetMs);
      const start = Number.isFinite(rawOffset) ? lineStart + rawOffset / 1000 : cursor;
      const nextOffset = Number(usable[index + 1]?.tOffsetMs);
      const explicitDuration = Number(segment.dDurationMs);
      const nextStart = Number.isFinite(nextOffset) ? lineStart + nextOffset / 1000 : NaN;
      const end = Number.isFinite(explicitDuration) && explicitDuration > 0
        ? start + explicitDuration / 1000
        : Number.isFinite(nextStart) && nextStart > start
          ? nextStart
          : Math.min(lineEnd, start + Math.max(0.12, Math.min(0.65, text.length * 0.035)));
      const parts = words(text);
      if (parts.length <= 1) {
        tokens.push({ text, start, end: Math.max(start + 0.04, end) });
      } else {
        const total = parts.reduce((sum, part) => sum + part.length, 0) || 1;
        let offset = 0;
        for (const part of parts) {
          const span = Math.max(0.04, (end - start) * part.length / total);
          tokens.push({ text: part, start: start + offset, end: start + offset + span });
          offset += span;
        }
      }
      cursor = Math.max(cursor, end);
    }
    return tokens;
  }

  function cuesFromJson3(data) {
    const events = (data?.events || []).filter(event => Array.isArray(event?.segs));
    const lines = events.map(event => ({
      event,
      start: (Number(event.tStartMs) || 0) / 1000
    })).sort((a,b) => a.start-b.start);
    return lines.slice(0,6000).map((line,i) => {
      const gap = (lines[i+1]?.start ?? line.start+2)-line.start;
      const explicitDuration = Number(line.event.dDurationMs);
      const dur = Math.min(12, Math.max(.12,
        Number.isFinite(explicitDuration) && explicitDuration > 0 ? explicitDuration / 1000 : gap));
      const end = line.start + dur;
      const tokens = tokensFromTimedSegments(line.event.segs, line.start, end);
      return { start: line.start, dur, tokens };
    }).filter(cue => cue.tokens.length);
  }
  function cuesFromTimedTextXml(source) {
    const decodeEntities = value => value
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
      .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
    const makeCues = lines => {
      lines = lines.filter(line => Number.isFinite(line.start) && line.start >= 0 && line.text);
      lines.sort((a,b) => a.start-b.start);
      return lines.slice(0,6000).map((line,i) => {
        const gap = (lines[i+1]?.start ?? line.start+2)-line.start;
        const dur = Math.min(8, Math.max(.45, line.dur || gap));
        return { start: line.start, dur, tokens: timedWords(line.text,line.start,dur) };
      });
    };
    try {
      if (typeof DOMParser !== "undefined") {
        const doc = new DOMParser().parseFromString(source, "text/xml");
        if (!doc.querySelector("parsererror")) {
          const srv3 = [...doc.getElementsByTagName("p")];
          const legacy = [...doc.getElementsByTagName("text")];
          const nodes = srv3.length ? srv3 : legacy;
          const lines = nodes.map(node => {
            const raw = (node.textContent || "").replace(/\s+/g, " ").trim();
            const startValue = Number(node.getAttribute(srv3.length ? "t" : "start"));
            const durationValue = Number(node.getAttribute(srv3.length ? "d" : "dur"));
            const start = srv3.length ? startValue / 1000 : startValue;
            const dur = srv3.length ? durationValue / 1000 : durationValue;
            const wordNodes = srv3.length
              ? [...node.children].filter(child => child.localName === "s")
              : [];
            const hasWordOffsets = wordNodes.some(wordNode => wordNode.hasAttribute("t"));
            const tokens = wordNodes.length && hasWordOffsets
              ? wordNodes.map((wordNode, index) => {
                  const text = (wordNode.textContent || "").replace(/\s+/g, " ").trim();
                  const rawOffset = wordNode.getAttribute("t");
                  const nextRawOffset = wordNodes[index + 1]?.getAttribute("t");
                  const offset = rawOffset === null ? NaN : Number(rawOffset);
                  const nextOffset = nextRawOffset === null || nextRawOffset === undefined ? NaN : Number(nextRawOffset);
                  const tokenStart = start + (Number.isFinite(offset) ? offset / 1000 : 0);
                  const tokenEnd = Number.isFinite(nextOffset) && nextOffset > offset
                    ? start + nextOffset / 1000
                    : tokenStart + Math.max(0.12, Math.min(0.65, text.length * 0.035));
                  return { text, start: tokenStart, end: tokenEnd };
                }).filter(token => token.text)
              : null;
            return { start, dur, text: raw, tokens };
          });
          const cues = makeCues(lines).map((cue, index) => ({
            ...cue,
            tokens: lines[index]?.tokens || cue.tokens
          }));
          if (cues.length) return cues;
        }
      }
    } catch {}
    // Recover standard legacy and srv3 cue shapes when DOMParser rejects a
    // timedtext document because of malformed or unsupported XML characters.
    const srv3Matches = [...source.matchAll(/<(?:[\w.-]+:)?p\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?p\s*>/gi)];
    const legacyMatches = [...source.matchAll(/<(?:[\w.-]+:)?text\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?text\s*>/gi)];
    const matches = srv3Matches.length ? srv3Matches : legacyMatches;
    const srv3 = srv3Matches.length > 0;
    const lines = matches.map(match => {
      const attrs = match[1] || "";
      const attr = (source, name) => {
        const found = source.match(new RegExp("(?:^|\\s)" + name + "\\s*=\\s*(['\"])(.*?)\\1", "i"));
        return found ? found[2] : null;
      };
      const startRaw = attr(attrs, srv3 ? "t" : "start");
      const durRaw = attr(attrs, srv3 ? "d" : "dur");
      const inner = match[2] || "";
      const raw = decodeEntities(inner.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
      const startValue = startRaw === null ? NaN : Number(startRaw);
      const durationValue = durRaw === null ? 0 : Number(durRaw);
      const start = srv3 ? startValue / 1000 : startValue;
      const dur = srv3 ? durationValue / 1000 : durationValue;
      const tokens = [];
      if (srv3) {
        const wordMatches = [...inner.matchAll(/<(?:[\w.-]+:)?s\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?s\s*>/gi)];
        const hasWordOffsets = wordMatches.some(wordMatch => attr(wordMatch[1] || "", "t") !== null);
        if (hasWordOffsets) {
          for (let index = 0; index < wordMatches.length; index += 1) {
            const wordMatch = wordMatches[index];
            const offsetRaw = attr(wordMatch[1] || "", "t");
            const nextOffsetRaw = attr(wordMatches[index + 1]?.[1] || "", "t");
            const offset = offsetRaw === null ? 0 : Number(offsetRaw) / 1000;
            const nextOffset = nextOffsetRaw === null ? NaN : Number(nextOffsetRaw) / 1000;
            const text = decodeEntities(wordMatch[2].replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
            if (!text) continue;
            const tokenStart = start + offset;
            const tokenEnd = Number.isFinite(nextOffset) && nextOffset > offset
              ? start + nextOffset
              : tokenStart + Math.max(0.12, Math.min(0.65, text.length * 0.035));
            tokens.push({ text, start: tokenStart, end: tokenEnd });
          }
        }
      }
      return { start, dur, text: raw, tokens: tokens.length ? tokens : null };
    });
    return makeCues(lines).map((cue, index) => ({
      ...cue,
      tokens: lines[index]?.tokens || cue.tokens
    }));
  }

  function ytcfgValue(key) {
    try {
      return window.ytcfg?.get?.(key) ?? window.ytcfg?.data_?.[key] ?? null;
    } catch { return null; }
  }

  async function playerForCaptionClient(videoId, clientName) {
    const hl = ytcfgValue("HL") || "en";
    const gl = ytcfgValue("GL") || "US";
    // Keep client identity, version, device and User-Agent internally
    // consistent. The page's INNERTUBE_API_KEY and clientVersion belong to
    // WEB and must not be reused for IOS/ANDROID requests.
    const clientProfiles = {
      ANDROID: {
        id: "3",
        version: "21.26.364",
        client: {
          clientName: "ANDROID",
          clientVersion: "21.26.364",
          androidSdkVersion: 30,
          userAgent: "com.google.android.youtube/21.26.364 (Linux; U; Android 11) gzip",
          osName: "Android",
          osVersion: "11",
          hl,
          gl
        }
      },
      IOS: {
        id: "5",
        version: "21.26.4",
        client: {
          clientName: "IOS",
          clientVersion: "21.26.4",
          deviceMake: "Apple",
          deviceModel: "iPhone16,2",
          userAgent: "com.google.ios.youtube/21.26.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
          osName: "iPhone",
          osVersion: "18.3.2.22D82",
          hl,
          gl
        }
      }
    };
    const profile = clientProfiles[clientName];
    if (!profile) throw new Error("youtube-client-profile-unsupported");
    // InnerTube accepts client-context requests without the WEB page's API
    // key. Do not pair a WEB key with a different client identity.
    const endpoint = `${location.origin}/youtubei/v1/player?prettyPrint=false`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const response = await originalFetch.call(window, endpoint, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-YouTube-Client-Name": profile.id,
          "X-YouTube-Client-Version": profile.version
        },
        body: JSON.stringify({ videoId, context: { client: profile.client } }),
        signal: controller.signal
      });
      if (!response.ok) {
        const contentType = (response.headers.get("content-type") || "unknown").split(";")[0].slice(0, 32);
        throw new Error(`youtube-${clientName.toLowerCase()}-player-http-${response.status}-${contentType}`);
      }
      const data = await response.json();
      const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      if (!tracks.length) {
        const status = data?.playabilityStatus?.status || "unknown";
        throw new Error(`youtube-${clientName.toLowerCase()}-player-no-tracks-${String(status).toLowerCase()}`);
      }
      return data;
    } catch (error) {
      if (error?.name === "AbortError") throw new Error(`youtube-${clientName.toLowerCase()}-player-timeout`);
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  function findTranscriptList(value, depth = 0) {
    if (!value || typeof value !== "object" || depth > 24) return null;
    if (value.transcriptSegmentListRenderer) return value.transcriptSegmentListRenderer;
    for (const child of Object.values(value)) {
      const found = findTranscriptList(child, depth + 1);
      if (found) return found;
    }
    return null;
  }

  function findTranscriptContinuation(value, depth = 0) {
    if (!value || typeof value !== "object" || depth > 16) return null;
    if (Array.isArray(value.continuations)) {
      for (const item of value.continuations) {
        const token = item?.nextContinuationData?.continuation
          || item?.reloadContinuationData?.continuation
          || item?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
        if (typeof token === "string" && token.length > 10) return token;
      }
    }
    for (const child of Object.values(value)) {
      const found = findTranscriptContinuation(child, depth + 1);
      if (found) return found;
    }
    return null;
  }

  function transcriptCues(data) {
    const list = findTranscriptList(data);
    const segments = (list?.initialSegments || [])
      .map(item => item?.transcriptSegmentRenderer)
      .filter(Boolean)
      .map(item => ({
        start: Number(item.startMs) / 1000,
        end: Number(item.endMs) / 1000,
        text: (item.snippet?.runs || []).map(run => run.text || "").join("").replace(/\s+/g, " ").trim()
      }))
      .filter(item => item.text && Number.isFinite(item.start) && item.start >= 0)
      .sort((a, b) => a.start - b.start);
    const cues = segments.slice(0, 6000).map((segment, index) => {
      const nextStart = segments[index + 1]?.start;
      const dur = Math.min(12, Math.max(0.45,
        Number.isFinite(segment.end) && segment.end > segment.start
          ? segment.end - segment.start
          : (Number.isFinite(nextStart) ? nextStart - segment.start : 2)));
      return { start: segment.start, dur, tokens: timedWords(segment.text, segment.start, dur) };
    });
    return { cues, continuation: findTranscriptContinuation(list) };
  }

  function transcriptRequestConfig() {
    const pageContext = ytcfgValue("INNERTUBE_CONTEXT") || {};
    const configuredClient = pageContext.client || {};
    const clientName = configuredClient.clientName || "WEB";
    const clientVersion = configuredClient.clientVersion || ytcfgValue("INNERTUBE_CLIENT_VERSION");
    const apiKey = ytcfgValue("INNERTUBE_API_KEY");
    if (!apiKey || !clientVersion) throw new Error("youtube-transcript-api-page-config-missing");
    const visitorData = configuredClient.visitorData || ytcfgValue("VISITOR_DATA");
    const context = {
      ...pageContext,
      client: {
        ...configuredClient,
        clientName,
        clientVersion,
        hl: configuredClient.hl || ytcfgValue("HL") || "en",
        gl: configuredClient.gl || ytcfgValue("GL") || "US",
        ...(visitorData ? { visitorData } : {})
      }
    };
    const clientId = ytcfgValue("INNERTUBE_CONTEXT_CLIENT_NAME") || (clientName === "MWEB" ? "2" : "1");
    return { apiKey, clientVersion, clientId: String(clientId), visitorData, context };
  }

  async function captionsFromTranscriptApi(videoId) {
    let next = nextResponses.get(videoId);
    if (!next?.params) {
      try {
        const rawParams = transcriptParamsFrom(window.ytInitialData);
        if (rawParams) next = { params: rawParams };
      } catch {}
    }
    if (!next?.params) throw new Error("youtube-transcript-api-params-unavailable");
    const config = transcriptRequestConfig();
    const endpoint = new URL(`${location.origin}/youtubei/v1/get_transcript`);
    endpoint.searchParams.set("key", config.apiKey);
    endpoint.searchParams.set("prettyPrint", "false");
    endpoint.searchParams.set("v", videoId);
    const headers = {
      "Content-Type": "application/json",
      "X-YouTube-Client-Name": config.clientId,
      "X-YouTube-Client-Version": config.clientVersion
    };
    if (config.visitorData) headers["X-Goog-Visitor-Id"] = config.visitorData;
    const identityToken = ytcfgValue("ID_TOKEN");
    if (typeof identityToken === "string" && identityToken) headers["X-YouTube-Identity-Token"] = identityToken;
    const allCues = [];
    let requestBody = { context: config.context, params: next.params };
    for (let page = 0; page < 12 && allCues.length < 6000; page++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      let data;
      try {
        const response = await originalFetch.call(window, endpoint.toString(), {
          method: "POST",
          credentials: "include",
          headers,
          body: JSON.stringify(requestBody),
          signal: controller.signal
        });
        if (!response.ok) {
          // YouTube's generic 400 often includes a useful structured reason
          // (for example a context/precondition failure). Capture only a
          // bounded, sanitized diagnostic; never log cookies, tokens or params.
          let detail = "";
          try {
            const raw = await response.clone().text();
            let parsedError = null;
            try { parsedError = JSON.parse(raw); } catch {}
            const message = parsedError?.error?.message
              || parsedError?.message
              || (typeof parsedError?.error === "string" ? parsedError.error : "")
              || parsedError?.error?.status
              || raw.slice(0, 180);
            detail = String(message || "").replace(/[\r\n\t]+/g, " ").replace(/[^\x20-\x7E]/g, "").slice(0, 100);
          } catch {}
          const contentType = (response.headers.get("content-type") || "unknown").split(";")[0].slice(0, 24);
          throw new Error(`youtube-transcript-api-http-${response.status}-${contentType}${detail ? "-${detail}" : ""}`);
        }
        data = await response.json();
      } catch (error) {
        if (error?.name === "AbortError") throw new Error("youtube-transcript-api-timeout");
        throw error;
      } finally {
        clearTimeout(timer);
      }
      const parsed = transcriptCues(data);
      allCues.push(...parsed.cues);
      if (!parsed.continuation || !parsed.cues.length) break;
      requestBody = { context: config.context, continuation: parsed.continuation };
    }
    if (!allCues.length) throw new Error("youtube-transcript-api-empty-response");
    return {
      videoId,
      cues: allCues.slice(0, 6000),
      language: config.context.client.hl || "en",
      autoGenerated: false,
      provider: "youtube-browser"
    };
  }

  function chooseCaptionTrack(player) {
    const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    const english = tracks.filter(t => /^en/i.test(t.languageCode || ""));
    // Auto-generated tracks generally preserve more of the spoken wording and
    // word-level offsets than edited human caption tracks.
    return english.find(t => t.kind === "asr") || english.find(t => t.kind !== "asr")
      || tracks.find(t => t.kind === "asr") || tracks.find(t => t.kind !== "asr") || null;
  }

  async function fetchCaptionTrack(videoId, track, clientLabel) {
    if (typeof track?.baseUrl !== "string" || !track.baseUrl.trim()) {
      throw new Error(`youtube-${clientLabel}-caption-url-missing`);
    }
    let url;
    try {
      const rawBaseUrl = track.baseUrl.trim();
      const baseOrigin = rawBaseUrl.startsWith("/") && !rawBaseUrl.startsWith("//")
        ? `${location.origin}/`
        : location.href;
      url = new URL(rawBaseUrl, baseOrigin);
    } catch {
      throw new Error(`youtube-${clientLabel}-caption-url-invalid`);
    }
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || !(host === "youtube.com" || host.endsWith(".youtube.com"))) {
      throw new Error(`youtube-${clientLabel}-caption-url-untrusted`);
    }
    const queryKeys = [...url.searchParams.keys()].sort();
    const trackShape = `path-${url.pathname.split("/").filter(Boolean).join("_") || "root"}-qk-${queryKeys.join(",").slice(0, 80) || "none"}`;
    const response = await originalFetch.call(window, url.toString(), { credentials: "include" });
    const contentType = (response.headers.get("content-type") || "unknown").split(";")[0].slice(0, 48);
    const finalUrl = (() => { try { const u = new URL(response.url); return `${u.hostname}${u.pathname}`.slice(0, 120); } catch { return "unknown"; } })();
    const contentLength = response.headers.get("content-length") || "unknown";
    if (!response.ok) throw new Error(`youtube-${clientLabel}-caption-http-${response.status}-type-${contentType}-${trackShape}`);
    const body = await response.text();
    if (!body.trim()) {
      throw new Error(`youtube-${clientLabel}-caption-empty-http-${response.status}-${contentType}-len-${contentLength}-${trackShape}-at-${finalUrl}`);
    }
    let cues = [];
    try { cues = cuesFromJson3(JSON.parse(body)); }
    catch { cues = cuesFromTimedTextXml(body); }
    if (!cues.length) throw new Error(`youtube-${clientLabel}-caption-unparsed-http-${response.status}-${contentType}-bytes-${body.length}-${trackShape}`);
    return { videoId, cues, language: track.languageCode || "en", autoGenerated: track.kind === "asr", provider: "youtube-browser" };
  }

  async function captionsFromPlayer(videoId, player) {
    const webTrack = chooseCaptionTrack(player);
    const failures = [];
    // Prefer the page's actual caption track. Unlike transcript-panel rows,
    // timedtext can carry per-word offsets and durations, keeping CleanStream's
    // word display and mute windows aligned with YouTube's own caption timing.
    if (webTrack) {
      try { return await fetchCaptionTrack(videoId, webTrack, "web"); }
      catch (error) {
        failures.push(`web-${String(error?.message || "failed").replace(/[^a-z0-9-]/gi, "").slice(0, 96)}`);
      }
    }
    // The transcript-panel API is a useful compatibility source, but it
    // usually supplies line-level rather than per-word timing.
    try { return await captionsFromTranscriptApi(videoId); }
    catch (error) {
      failures.push(`transcript-api-${String(error?.message || "failed").replace(/[^a-z0-9-]/gi, "").slice(0, 96)}`);
    }
    // Alternate player clients remain compatibility fallbacks.
    for (const clientName of ["IOS", "ANDROID"]) {
      try {
        const alternatePlayer = await playerForCaptionClient(videoId, clientName);
        const track = chooseCaptionTrack(alternatePlayer);
        if (track) return await fetchCaptionTrack(videoId, track, clientName.toLowerCase());
        failures.push(`${clientName.toLowerCase()}-no-track`);
      } catch (error) {
        failures.push(`${clientName.toLowerCase()}-${String(error?.message || "failed").replace(/[^a-z0-9-]/gi, "").slice(0, 96)}`);
      }
    }
    if (failures.length) throw new Error(`youtube-caption-clients-failed-${failures.join("_").slice(0, 200)}`);
    const status = player?.playabilityStatus?.status;
    throw new Error(status ? "watch-player-no-caption-tracks-" + String(status).toLowerCase() : "watch-player-no-caption-tracks");
  }
  async function deliver(videoId, player, requestId) {
    let payload;
    try {
      const result = await captionsFromPlayer(videoId, player);
      payload = {
        ok: true,
        ...result,
        debug: `captured-${result.cues?.length || 0}-cues-${result.provider || "unknown"}`
      };
    } catch(error) {
      const paramsAvailable = nextResponses.has(videoId);
      const diagnostic = diagnosticsFor(videoId);
      payload = {
        ok: false,
        reason: String(error?.message || "caption-read-failed").slice(0,220),
        debug: `p${player ? "1" : "0"}-t${paramsAvailable ? "1" : "0"}-n${diagnostic.nextResponsesSeen}-np${diagnostic.nextResponsesWithParams}-i${diagnostic.initialDataType === "string" ? "s" : diagnostic.initialDataType === "object" ? "o" : "?"}${diagnostic.initialDataStringParsed ? "p" : ""}`
      };
    }
    window.postMessage({type:RESPONSE,requestId,payload},location.origin);
  }
  window.addEventListener("message", event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const d=event.data;
    if (!d || d.type!==REQUEST || typeof d.requestId!=="string" || !VIDEO_ID.test(d.videoId||"")) return;
    scanGlobals();
    const player=players.get(d.videoId);
    const hasTranscriptParams = nextResponses.has(d.videoId);
    const hasPlayerTrack = Boolean(chooseCaptionTrack(player));
    if (hasTranscriptParams || hasPlayerTrack) {
      deliver(d.videoId, player || null, d.requestId);
      return;
    }
    // A player response without tracks is common on mobile YouTube. Do not
    // immediately give up: its follow-up /next response often contains the
    // transcript endpoint params. Wait for that response, then fall back to
    // the observed player only after a bounded grace period.
    const old=pending.get(d.videoId); if(old) clearTimeout(old.timer);
    const timer=setTimeout(()=>{
      pending.delete(d.videoId);
      const latestPlayer = players.get(d.videoId);
      if (latestPlayer) deliver(d.videoId, latestPlayer, d.requestId);
      else window.postMessage({type:RESPONSE,requestId:d.requestId,payload:{ok:false,reason:"watch-player-response-not-observed"}},location.origin);
    }, player ? 7000 : 12000);
    pending.set(d.videoId,{requestId:d.requestId,timer});
  });
})();