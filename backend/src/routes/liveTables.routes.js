const express = require('express');
const { requireAdmin } = require('../middleware/auth');

const TABLES = [5, 6, 7, 8];
const MAX_URL_LENGTH = 2048;

function readLinks(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== TABLES.length) {
    throw new Error('Completá los cuatro campos de las mesas 5 a 8. Podés dejarlos vacíos.');
  }

  return Object.fromEntries(TABLES.map(table => {
    const value = Object.hasOwn(input, table) ? input[table] : null;
    if (typeof value === 'string') {
      const href = value.trim();
      if (!href) return [table, ''];
      if (href.length <= MAX_URL_LENGTH && /^https?:\/\//i.test(href) && !/[\s\\]/.test(href)) {
        try {
          const url = new URL(href);
          if (url.hostname && !url.username && !url.password) return [table, url.href];
        } catch (_) {}
      }
    }
    throw new Error(`Mesa ${table}: pegá un enlace completo que empiece con https:// o http://, o dejá el campo vacío.`);
  }));
}

module.exports = function createLiveTablesRouter({ pool = require('../../db') } = {}) {
  const router = express.Router();
  let storageReady;

  function ensureStorage() {
    storageReady ||= pool.query(`
      CREATE TABLE IF NOT EXISTS home_live_table_links (
        table_number SMALLINT PRIMARY KEY CHECK (table_number BETWEEN 5 AND 8),
        href TEXT NOT NULL DEFAULT ''
      )
    `).catch(error => {
      storageReady = null;
      throw error;
    });
    return storageReady;
  }

  router.get('/live-tables', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await ensureStorage();
      const { rows } = await pool.query('SELECT table_number, href FROM home_live_table_links');
      const saved = new Map(rows.map(row => [Number(row.table_number), row.href]));
      const links = Object.fromEntries(TABLES.map(table => [table, saved.get(table) || '']));
      return res.json({ ok: true, links });
    } catch (error) {
      console.error('GET /api/live-tables', error);
      return res.status(500).json({ ok: false, error: 'No se pudieron cargar los enlaces de las mesas.' });
    }
  });

  router.put('/live-tables', requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    let links;
    try {
      links = readLinks(req.body?.links);
    } catch (error) {
      return res.status(400).json({ ok: false, error: error.message });
    }

    try {
      await ensureStorage();
      await pool.query(`
        INSERT INTO home_live_table_links (table_number, href)
        VALUES (5, $1), (6, $2), (7, $3), (8, $4)
        ON CONFLICT (table_number) DO UPDATE SET href = EXCLUDED.href
      `, TABLES.map(table => links[table]));
      return res.json({ ok: true, links });
    } catch (error) {
      console.error('PUT /api/live-tables', error);
      return res.status(500).json({ ok: false, error: 'No se pudieron guardar los enlaces de las mesas.' });
    }
  });

  return router;
};
