const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createYouTubeLiveStatus, videoId } = require('../src/services/youtubeLiveStatus');

test('acepta enlaces directos de YouTube y no consulta canales ni hosts ajenos', () => {
  const id = 'a1234567890';
  for (const href of [
    `https://www.youtube.com/watch?v=${id}&t=100`,
    `https://m.youtube.com/live/${id}?si=abc`,
    `https://youtube.com/embed/${id}`,
    `https://youtu.be/${id}?si=abc`
  ]) assert.equal(videoId(href), id);
  for (const href of [
    'https://www.youtube.com/@lipa-arg/live',
    `https://youtube.com.example.org/watch?v=${id}`,
    `https://youtu.be/${id}/otro`,
    'https://youtube.com/watch?v=123',
    `https://user@youtube.com/watch?v=${id}`,
    `ftp://youtu.be/${id}`
  ]) assert.equal(videoId(href), null);
});

test('agrupa cámaras, confirma solo vivos, actualiza al vencer la caché y no conserva vivos si falla YouTube', async () => {
  const links = [
    'https://www.youtube.com/watch?v=a1234567890',
    'https://youtu.be/a1234567890',
    'https://www.youtube.com/live/b1234567890',
    'https://youtu.be/c1234567890',
    'https://example.com/d1234567890'
  ];
  let time = 100;
  let requests = 0;
  let unavailable = false;
  let broadcast = 'live';
  const lookup = createYouTubeLiveStatus({
    apiKey: 'test-only',
    now: () => time,
    async fetcher(url, options) {
      requests++;
      assert.equal(url.origin, 'https://www.googleapis.com');
      assert.equal(url.searchParams.get('id'), 'a1234567890,b1234567890,c1234567890');
      assert.equal(options.headers['X-Goog-Api-Key'], 'test-only');
      assert(!url.searchParams.has('key'));
      if (unavailable) return { ok: false, status: 503 };
      return { ok: true, json: async () => ({ items: [
        { id: 'a1234567890', snippet: { liveBroadcastContent: broadcast } },
        { id: 'b1234567890', snippet: { liveBroadcastContent: 'upcoming' } }
      ] }) };
    }
  });
  const expected = { a1234567890: 'live', b1234567890: 'offline', c1234567890: 'offline' };
  assert.deepEqual(await Promise.all([lookup(links), lookup(links)]), [expected, expected]);
  assert.equal(requests, 1);
  broadcast = 'none';
  assert.deepEqual(await lookup(links), expected);
  time += 20_001;
  assert.deepEqual(await lookup(links), { ...expected, a1234567890: 'offline' });
  unavailable = true;
  time += 20_001;
  assert.deepEqual(await lookup(links), {});
  assert.deepEqual(await lookup(links), {});
  assert.equal(requests, 3);
});

test('sin clave no consulta YouTube ni marca videos como vivos', async () => {
  let calls = 0;
  const lookup = createYouTubeLiveStatus({ apiKey: '', fetcher() { calls++; } });
  assert.deepEqual(await lookup(['https://youtu.be/a1234567890']), {});
  assert.equal(calls, 0);
});
