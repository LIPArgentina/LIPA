const assert = require('node:assert/strict');
const { test } = require('node:test');
const comp = require('../config/app-config.json');
const { buildAppConfig, sendAppConfig } = require('../src/routes/app-config.routes');

const midnight = Date.parse('2027-01-01T03:00:00.000Z');

test('la portada y la APK se activan a medianoche de Buenos Aires, no de UTC', () => {
  assert.equal(buildAppConfig(Date.parse('2027-01-01T00:00:00Z')).announcement.enabled, false);
  const before = buildAppConfig(midnight - 1);
  assert.deepEqual(before.announcement, comp.announcement);
  assert.equal(before.newYear2027.active, false);
  assert.equal(before.newYear2027.activatesInMs, 1);
  const after = buildAppConfig(midnight);
  assert.equal(after.newYear2027.active, true);
  assert.equal(after.newYear2027.activatesInMs, 0);
  assert.equal(after.announcement.enabled, true);
  assert.equal(after.announcement.url, 'https://lipa.ar/anuncios/ano-nuevo-2027.html?v=1');
  assert.equal(after.minimumVersionCode, before.minimumVersionCode);
  assert.equal(after.updateUrl, before.updateUrl);
});

test('la respuesta no se guarda en caché y no usa fechas de la solicitud', () => {
  const now = Date.now();
  const endpoint = {
    set(key, value) { assert.equal(key, 'Cache-Control'); assert.match(value, /no-store/); return this; },
    json(body) {
      assert.equal(body.newYear2027.active, now >= midnight);
      assert.equal(body.announcement.enabled, body.newYear2027.active);
    }
  };
  sendAppConfig({ query: { now: midnight + 86_400_000 } }, endpoint);
});
