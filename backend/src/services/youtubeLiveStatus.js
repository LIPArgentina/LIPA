const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
const CACHE_MS = 20_000;

function videoId(href) {
  try {
    const url = new URL(href);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    let id;
    if (url.hostname === 'youtu.be') {
      id = url.pathname.match(/^\/([\w-]+)\/?$/)?.[1];
    } else if (YOUTUBE_HOSTS.has(url.hostname)) {
      id = url.pathname === '/watch'
        ? url.searchParams.get('v')
        : url.pathname.match(/^\/(?:live|embed)\/([\w-]+)\/?$/)?.[1];
    }
    return VIDEO_ID.test(id || '') ? id : null;
  } catch (_) {
    return null;
  }
}

function createYouTubeLiveStatus({ apiKey = process.env.YOUTUBE_API_KEY, fetcher = globalThis.fetch, now = Date.now } = {}) {
  const key = apiKey?.trim();
  let cache;
  const pending = new Map();

  async function check(ids) {
    const url = new URL('https://www.googleapis.com/youtube/v3/videos');
    url.search = new URLSearchParams({
      part: 'snippet',
      fields: 'items(id,snippet/liveBroadcastContent)',
      id: ids.join(',')
    }).toString();

    try {
      const response = await fetcher(url, {
        headers: { 'X-Goog-Api-Key': key },
        signal: AbortSignal.timeout(3_000),
        redirect: 'error'
      });
      if (!response.ok) return {};
      const body = await response.json();
      if (!Array.isArray(body.items)) return {};
      const items = new Map(body.items.map(item => [item?.id, item?.snippet?.liveBroadcastContent]));
      // IDs not returned by YouTube aren't publicly viewable.
      return Object.fromEntries(ids.map(id => [id, items.get(id) === 'live' ? 'live' : 'offline']));
    } catch (_) {
      // A provider error doesn't confirm that a stream is off or still live.
      return {};
    }
  }

  return async function lookup(hrefs) {
    const ids = [...new Set(hrefs.map(videoId).filter(Boolean))].sort();
    if (!key || !ids.length) return {};
    const signature = ids.join(',');
    if (cache?.signature === signature && now() < cache.expires) return cache.states;
    if (pending.has(signature)) return pending.get(signature);

    const request = check(ids).then(states => {
      cache = { signature, states, expires: now() + CACHE_MS };
      return states;
    }).finally(() => pending.delete(signature));
    pending.set(signature, request);
    return request;
  };
}

module.exports = { createYouTubeLiveStatus, videoId };
