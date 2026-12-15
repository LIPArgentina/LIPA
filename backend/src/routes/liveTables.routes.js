const express = require('express');
const { requireAdmin } = require('../middleware/auth');

const TABLES = [5, 6, 7, 8, 9, 10];
const TABLE_RANGE = `CHECK (table_number BETWEEN ${TABLES[0]} AND ${TABLES.at(-1)})`;
const TABLE_VALUES = TABLES.map((table, i) => `(${table}, $${3 * i + 1}, $${3 * i + 2}, $${3 * i + 3})`).join(', ');
const MAX_URL_LENGTH = 2048;
const MAX_LABEL_LENGTH = 60;
const PUBLIC_CACHE_MS = 3000;

function cameraLabel(table, label) {
  return !label || label === `MESA ${table} EN VIVO` ? `CÁMARA ${table - 4}` : label;
}

function readSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== TABLES.length) {
    throw new Error('Recargá la portada antes de guardar la configuración de las cámaras.');
  }

  return Object.fromEntries(TABLES.map(table => {
    const item = Object.hasOwn(input, table) ? input[table] : null;
    const camera = `Cámara ${table - 4}`;
    if (!item || typeof item.label !== 'string' || typeof item.visible !== 'boolean') {
      throw new Error(`${camera}: revisá el nombre y la visibilidad.`);
    }
    const label = cameraLabel(table, item.label.trim());
    if (label.length > MAX_LABEL_LENGTH || /[\u0000-\u001f\u007f]/.test(label)) {
      throw new Error(`${camera}: usá un nombre de hasta ${MAX_LABEL_LENGTH} caracteres.`);
    }

    const href = typeof item.href === 'string' ? item.href.trim() : null;
    if (href === '') return [table, { label, visible: item.visible, href }];
    if (href && href.length <= MAX_URL_LENGTH && /^https?:\/\//i.test(href) && !/[\s\\]/.test(href)) {
      try {
        const url = new URL(href);
        if (url.hostname && !url.username && !url.password) return [table, { label, visible: item.visible, href: url.href }];
      } catch (_) {}
    }
    throw new Error(`${camera}: pegá un enlace completo que empiece con https:// o http://, o dejá el campo vacío.`);
  }));
}

function responseFor(tables, admin) {
  const items = Object.fromEntries(TABLES.map(table => {
    const item = tables[table];
    return [table, admin || item.visible ? item : { ...item, href: '' }];
  }));
  const links = Object.fromEntries(TABLES.map(table => [table, items[table].href]));
  return { ok: true, tables: items, links };
}

module.exports = function createLiveTablesRouter({ pool = require('../../db') } = {}) {
  const router = express.Router();
  let storageReady;
  let publicCache = null;
  let publicLoad = null;

  function ensureStorage() {
    storageReady ||= pool.query(`
      CREATE TABLE IF NOT EXISTS home_live_table_links (
        table_number SMALLINT PRIMARY KEY ${TABLE_RANGE},
        href TEXT NOT NULL DEFAULT ''
      )
    `).then(() => pool.query(`
      ALTER TABLE home_live_table_links
        ADD COLUMN IF NOT EXISTS label TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS visible BOOLEAN NOT NULL DEFAULT TRUE,
        DROP CONSTRAINT IF EXISTS home_live_table_links_table_number_check,
        ADD CONSTRAINT home_live_table_links_table_number_check ${TABLE_RANGE}
    `)).catch(error => {
      storageReady = null;
      throw error;
    });
    return storageReady;
  }

  async function loadStoredTables() {
    await ensureStorage();
    const { rows } = await pool.query('SELECT table_number, href, label, visible FROM home_live_table_links');
    const saved = new Map(rows.map(row => [Number(row.table_number), row]));
    return Object.fromEntries(TABLES.map(table => {
      const row = saved.get(table);
      return [table, {
        href: row?.href || '',
        label: cameraLabel(table, row?.label),
        visible: row?.visible !== false
      }];
    }));
  }

  function cachePublic(data) {
    publicCache = { data, until: Date.now() + PUBLIC_CACHE_MS };
  }

  function loadPublicTables() {
    if (publicCache?.until > Date.now()) return publicCache.data;
    if (publicLoad) return publicLoad;
    const pending = loadStoredTables().then(tables => {
      // A save can replace the snapshot while this SELECT is in progress.
      if (publicLoad !== pending && publicCache) return publicCache.data;
      const data = responseFor(tables, false);
      cachePublic(data);
      return data;
    }).finally(() => {
      if (publicLoad === pending) publicLoad = null;
    });
    publicLoad = pending;
    return pending;
  }

  function readTables(admin) {
    return async (_req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        return res.json(admin ? responseFor(await loadStoredTables(), true) : await loadPublicTables());
      } catch (error) {
        console.error('GET /api/live-tables', error);
        return res.status(500).json({ ok: false, error: 'No se pudieron cargar los enlaces de las cámaras.' });
      }
    };
  }

  router.get('/live-tables', readTables(false));
  router.get('/live-tables/admin', requireAdmin, readTables(true));

  router.put('/live-tables', requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    let tables;
    try {
      tables = readSettings(req.body?.tables);
    } catch (error) {
      return res.status(400).json({ ok: false, error: error.message });
    }

    try {
      await ensureStorage();
      await pool.query(`
        INSERT INTO home_live_table_links (table_number, href, label, visible)
        VALUES ${TABLE_VALUES}
        ON CONFLICT (table_number) DO UPDATE SET
          href = EXCLUDED.href, label = EXCLUDED.label, visible = EXCLUDED.visible
      `, TABLES.flatMap(table => [tables[table].href, tables[table].label, tables[table].visible]));
      publicLoad = null;
      cachePublic(responseFor(tables, false));
      return res.json(responseFor(tables, true));
    } catch (error) {
      console.error('PUT /api/live-tables', error);
      return res.status(500).json({ ok: false, error: 'No se pudieron guardar los enlaces de las cámaras.' });
    }
  });

  return router;
};
