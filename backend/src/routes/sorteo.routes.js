const express = require('express');
const pool = require('../../db');
const { requireAdmin } = require('../middleware/auth');

async function ensureSorteoTable() {
  await pool.query(`CREATE TABLE IF NOT EXISTS sorteo_inscriptos (
    id BIGSERIAL PRIMARY KEY, nombre TEXT NOT NULL, dni TEXT NOT NULL UNIQUE,
    device_hash TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await pool.query(`ALTER TABLE sorteo_inscriptos ADD COLUMN IF NOT EXISTS device_hash TEXT`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_sorteo_inscriptos_device_hash ON sorteo_inscriptos (device_hash) WHERE device_hash IS NOT NULL`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_sorteo_inscriptos_created_at ON sorteo_inscriptos (created_at DESC)`);
}

let winnerSchema;
function ensurePublicationTable() {
  if (!winnerSchema) {
    winnerSchema = ensureSorteoTable().then(() => pool.query(`CREATE TABLE IF NOT EXISTS sorteo_publicacion (
      singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
      participante_id BIGINT NOT NULL REFERENCES sorteo_inscriptos(id),
      nombre TEXT NOT NULL, dni_final TEXT NOT NULL CHECK (dni_final ~ '^[0-9]{3}$'),
      video_url TEXT NOT NULL, publicado_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`)).catch(error => { winnerSchema = null; throw error; });
  }
  return winnerSchema;
}

function recordingUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    const parts = url.pathname.split('/').filter(Boolean);
    const code = url.hostname === 'youtu.be' && parts.length === 1 ? parts[0]
      : ['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname)
        ? (url.pathname === '/watch' ? url.searchParams.get('v') : parts.length === 2 && parts[0] === 'live' ? parts[1] : '')
        : '';
    return /^[\w-]{11}$/.test(code || '') ? `https://www.youtube.com/watch?v=${code}` : '';
  } catch { return ''; }
}

function publicWinner(row) {
  return { nombre: row.nombre, dniFinal: row.dni_final, videoUrl: row.video_url };
}

function noStore(res) {
  res.set('Cache-Control', 'private, no-store');
}

module.exports = function createSorteoRouter() {
  const router = express.Router();

  // Se cierra también en el servidor: ni una pestaña vieja ni la APK pueden inscribir.
  router.post('/sorteo/inscripcion', (_req, res) => {
    noStore(res);
    return res.status(410).json({ ok: false, error: 'La inscripción al sorteo ya cerró.' });
  });

  router.get('/sorteo/aviso', async (_req, res) => {
    noStore(res);
    try {
      await ensurePublicationTable();
      const { rows: [row] } = await pool.query(`SELECT nombre, dni_final, video_url,
        publicado_at > NOW() - INTERVAL '30 days' AS vigente FROM sorteo_publicacion WHERE singleton`);
      if (!row) return res.json({ ok: true, mode: 'live' });
      if (!row.vigente) return res.json({ ok: true, mode: 'finished' });
      return res.json({ ok: true, mode: 'winner', ...publicWinner(row) });
    } catch (error) {
      console.error('sorteo announcement error:', error.code || error.name);
      return res.status(503).json({ ok: false, error: 'No se pudo consultar el aviso del sorteo.' });
    }
  });

  router.get('/sorteo/admin/inscriptos', requireAdmin, async (_req, res) => {
    noStore(res);
    try {
      await ensurePublicationTable();
      const [{ rows }, { rows: [winner] }] = await Promise.all([
        pool.query(`SELECT id, nombre, dni, created_at FROM sorteo_inscriptos ORDER BY created_at DESC, id DESC`),
        pool.query(`SELECT participante_id, nombre, dni_final, video_url FROM sorteo_publicacion WHERE singleton`)
      ]);
      return res.json({ ok: true, total: rows.length, inscriptos: rows,
        ganador: winner ? { id: winner.participante_id, ...publicWinner(winner) } : null });
    } catch (error) {
      console.error('sorteo admin list error:', error.code || error.name);
      return res.status(500).json({ ok: false, error: 'No se pudo cargar el listado de inscriptos.' });
    }
  });

  router.post('/sorteo/admin/ganador', requireAdmin, async (req, res) => {
    noStore(res);
    const id = String(req.body?.participanteId ?? '');
    const videoUrl = recordingUrl(req.body?.videoUrl);
    if (req.body?.confirmar !== true || !/^[1-9][0-9]{0,17}$/.test(id) || !videoUrl) {
      return res.status(400).json({ ok: false, error: 'Seleccioná un inscripto, agregá el enlace de la grabación de YouTube y confirmá la publicación.' });
    }
    try {
      await ensurePublicationTable();
      const { rows: [row] } = await pool.query(`INSERT INTO sorteo_publicacion (participante_id, nombre, dni_final, video_url)
        SELECT id, nombre, RIGHT(dni, 3), $2 FROM sorteo_inscriptos WHERE id = $1 AND dni ~ '^[0-9]{7,9}$'
        ON CONFLICT (singleton) DO UPDATE SET video_url = EXCLUDED.video_url
          WHERE sorteo_publicacion.participante_id = EXCLUDED.participante_id
        RETURNING participante_id, nombre, dni_final, video_url`, [id, videoUrl]);
      if (!row) return res.status(409).json({ ok: false, error: 'El inscripto no existe o ya se publicó otro ganador.' });
      return res.json({ ok: true, ganador: { id: row.participante_id, ...publicWinner(row) } });
    } catch (error) {
      console.error('sorteo winner publication error:', error.code || error.name);
      return res.status(500).json({ ok: false, error: 'No se pudo publicar el ganador.' });
    }
  });

  return router;
};

module.exports.ensureSorteoTable = ensureSorteoTable;
