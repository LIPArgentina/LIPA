const baseConfig = require('../../config/app-config.json');

const START_AT = '2027-01-01T00:00:00-03:00';
const START_MS = Date.parse(START_AT);

function buildAppConfig(now = Date.now()) {
  const active = now >= START_MS;
  return {
    ...baseConfig,
    announcement: active
      ? { enabled: true, type: 'web', url: 'https://lipa.ar/anuncios/ano-nuevo-2027.html?v=1' }
      : { ...baseConfig.announcement },
    newYear2027: { active, startsAt: START_AT, activatesInMs: Math.max(0, START_MS - now) }
  };
}

function sendAppConfig(_req, res) {
  return res.set('Cache-Control', 'no-store, max-age=0').json(buildAppConfig());
}

module.exports = { buildAppConfig, sendAppConfig };
