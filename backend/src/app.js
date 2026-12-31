const pool = require("../db");
const express = require('express');
const path = require('path');
const fs = require('fs');
const cookieParser = require('cookie-parser');
const cors = require('cors');


const helmet = require('helmet');
const rateLimit = require('express-rate-limit');



const createApiRouter = require('./routes/index');
const crucesDbRouter = require('./routes/cruces.routes.db');
const { ensureSiteStatsTable } = require('./routes/stats.routes');
const { ensureSorteoTable } = require('./routes/sorteo.routes');
const { requireAdmin } = require('./middleware/auth');
const { sendAppConfig } = require('./routes/app-config.routes');

const app = express();

ensureSiteStatsTable().catch((err) => {
  console.error('Error inicializando tabla de estadísticas:', err);
});

ensureSorteoTable().catch((err) => {
  console.error('Error inicializando tabla del sorteo:', err);
});

app.set('trust proxy', 1);

app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());





const allowedOrigins = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'https://lipa.ar',
  'https://www.lipa.ar',
  process.env.FRONTEND_URL,
].filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);

      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error('Origen no permitido por CORS: ' + origin));
    },
    credentials: true,
  })
);





app.use(helmet());

const isLocalRequest = (req) => {
  const ip = String(req.ip || '');
  const host = String(req.hostname || '');
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    ip === '::1' ||
    ip === '127.0.0.1' ||
    ip === '::ffff:127.0.0.1'
  );
};

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  // En la sede, muchos visores comparten IP y consultan la grilla continuamente.
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req,res) => res.locals.lecturaVisor === true,
  skip: (req) => {
    if (isLocalRequest(req)) return true;


    if (req.path.startsWith('/team/')) return true;
    if (req.path.startsWith('/auth/')) return true;


    if (req.method === 'GET') {
      if (req.path === '/live-tables') return true;
      if (req.path.startsWith('/fixture')) return true;
      if (req.path.startsWith('/llaves')) return true;
      if (req.path.startsWith('/admin/planillas')) return true;
      if (req.path.startsWith('/cruces/status')) return true;
      if (req.path.startsWith('/cruces/match-status')) return true;
      if (req.path.startsWith('/cruces/lock-status')) return true;
      if (req.path.startsWith('/teams')) return true;
      // Estas lecturas ya requieren sesión de administrador. El visor de
      // fotos puede solicitar varias miniaturas y no debe consumir el cupo
      // global destinado a proteger operaciones sensibles.
      if (req.path === '/pictures/admin/teams') return true;
      if (req.path === '/pictures/admin/list') return true;
      if (req.path === '/pictures/admin/thumb') return true;
    }

    return false;
  },
});

app.use('/api', limiter);





const ROOT = path.resolve(__dirname, '../../');
const DATA_DIR = path.join(ROOT, 'backend', 'data');
const FRONTEND_DIR = path.join(ROOT, 'frontend');
const FRONTEND_DATA = path.join(FRONTEND_DIR, 'data');
const FRONTEND_EQUIPOS = path.join(FRONTEND_DIR, 'equipos');
const FRONTEND_TEMPLATES = path.join(FRONTEND_DIR, 'templates');
const FRONTEND_FECHA = path.join(FRONTEND_DIR, 'fecha');
const PICTURES_DIR = process.env.PICTURES_DIR
  ? path.resolve(process.env.PICTURES_DIR)
  : path.join(ROOT, 'backend', 'data', 'pictures');

app.locals.FRONTEND_DIR = FRONTEND_DIR;





[
  DATA_DIR,
  FRONTEND_DIR,
  FRONTEND_DATA,
  FRONTEND_EQUIPOS,
  FRONTEND_TEMPLATES,
  FRONTEND_FECHA,
  PICTURES_DIR,
].forEach((dir) => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});





app.get('/api/health-direct', (req, res) => {
  res.json({ ok: true, source: 'app.js-direct' });
});

app.get('/api/app-config', sendAppConfig);
app.get('/app-config.json', sendAppConfig);

app.use('/api/cruces', crucesDbRouter);

app.use(
  '/api',
  createApiRouter({
    ROOT,
    DATA_DIR,
    FRONTEND_DIR,
    FRONTEND_DATA,
    FRONTEND_EQUIPOS,
    FRONTEND_TEMPLATES,
    FRONTEND_FECHA,
    PICTURES_DIR,
  })
);





app.use(express.static(FRONTEND_DIR));
app.use('/frontend', express.static(FRONTEND_DIR));
app.use('/templates', express.static(FRONTEND_TEMPLATES));
app.use('/fecha', express.static(FRONTEND_FECHA));

app.use('/pictures', express.static(PICTURES_DIR, {
  maxAge: '1d',
  setHeaders: (res) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
}));





app.get("/test-db", requireAdmin, async (req, res) => {
  try {
    const result = await pool.query("SELECT NOW()");
    res.json({
      ok: true,
      now: result.rows[0].now
    });
  } catch (err) {
    console.error("Error DB:", err);
    res.status(500).json({
      ok: false,
      error: "DB error"
    });
  }
});





app.get("/init-db", requireAdmin, async (req, res) => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS equipos (
        id SERIAL PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        nombre TEXT NOT NULL,
        password_hash TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS jugadores (
        id SERIAL PRIMARY KEY,
        nombre TEXT NOT NULL,
        dni TEXT,
        fecha_nacimiento DATE,
        foto_path TEXT,
        nombre_normalizado TEXT,
        equipo_id INTEGER REFERENCES equipos(id) ON DELETE SET NULL,
        dorsal TEXT,
        orden INTEGER,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS jugador_equipos (
        id SERIAL PRIMARY KEY,
        jugador_id INTEGER NOT NULL REFERENCES jugadores(id) ON DELETE CASCADE,
        equipo_id INTEGER NOT NULL REFERENCES equipos(id) ON DELETE CASCADE,
        categoria TEXT NOT NULL,
        activo BOOLEAN NOT NULL DEFAULT true,
        desde DATE DEFAULT CURRENT_DATE,
        hasta DATE,
        orden INTEGER,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
    `);
    await pool.query(`ALTER TABLE jugador_equipos ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT true`);
    await pool.query(`ALTER TABLE jugador_equipos ADD COLUMN IF NOT EXISTS desde DATE DEFAULT CURRENT_DATE`);
    await pool.query(`ALTER TABLE jugador_equipos ADD COLUMN IF NOT EXISTS hasta DATE`);
    await pool.query(`ALTER TABLE jugador_equipos ADD COLUMN IF NOT EXISTS orden INTEGER`);
    await pool.query(`ALTER TABLE jugador_equipos ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW()`);
    await pool.query(`ALTER TABLE jugador_equipos ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW()`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS planillas (
        id SERIAL PRIMARY KEY,
        equipo_id INTEGER REFERENCES equipos(id) ON DELETE CASCADE,
        datos JSONB NOT NULL,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS usuarios (
        id SERIAL PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    res.json({
      ok: true,
      message: "Base de datos inicializada correctamente"
    });
  } catch (err) {
    console.error("Error init-db:", err);
    res.status(500).json({
      ok: false,
      error: err.message
    });
  }
});





app.get('*', (req, res) => {
  res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

module.exports = app;
