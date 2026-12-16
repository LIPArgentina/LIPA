const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(path.join(__dirname, '../src/routes/sorteo.routes.js'), 'utf8');
const frontend = path.join(__dirname, '../../frontend');
const winner = { participante_id: '42', nombre: 'Nombre de prueba', dni_final: '007', dni: '00000007', video_url: 'https://www.youtube.com/watch?v=12345678901', vigente: true };

function setup() {
  const routes = new Map();
  const queries = [];
  let publication = null;
  const module = { exports: {} };
  const requireAdmin = (req, res, next) => req.admin ? next() : res.status(401).json({ ok: false });
  const router = {
    get(route, ...handlers) { routes.set(`GET ${route}`, handlers); },
    post(route, ...handlers) { routes.set(`POST ${route}`, handlers); }
  };
  const pool = { async query(sql, params) {
    queries.push({ sql, params });
    if (/INSERT INTO sorteo_publicacion/.test(sql)) {
      if (params[0] !== '42') return { rows: [] };
      publication = { ...winner, video_url: params[1] };
      return { rows: [publication] };
    }
    if (/WHERE singleton/.test(sql)) return { rows: publication ? [publication] : [] };
    return { rows: [] };
  } };
  vm.runInNewContext(source, {
    require: id => ({ express: { Router: () => router }, '../../db': pool, '../middleware/auth': { requireAdmin } })[id],
    module, URL, console
  });
  module.exports();
  async function call(key, req = {}) {
    const res = { code: 200, headers: {}, set(k, v) { this.headers[k] = v; }, status(code) { this.code = code; return this; }, json(body) { this.body = JSON.parse(JSON.stringify(body)); return this; } };
    const handlers = routes.get(key);
    await handlers[0](req, res, () => handlers[1](req, res));
    return res;
  }
  return { call, queries, expire: () => { publication.vigente = false; } };
}

test('un formulario viejo recibe 410 antes de cualquier consulta', async () => {
  const { call, queries } = setup();
  const res = await call('POST /sorteo/inscripcion', { body: { nombre: 'Nombre de prueba', dni: '00000007' } });
  assert.equal(res.code, 410);
  assert.match(res.body.error, /cerró/);
  assert.deepEqual(queries, []);
});

test('publicar requiere admin, selección, enlace válido y confirmación explícita', async () => {
  const { call, queries } = setup();
  const key = 'POST /sorteo/admin/ganador';
  const body = { participanteId: '42', videoUrl: winner.video_url, confirmar: true };
  assert.equal((await call(key, { body })).code, 401);
  assert.equal((await call(key, { admin: true, body: { ...body, confirmar: false } })).code, 400);
  assert.equal((await call(key, { admin: true, body: { ...body, videoUrl: 'https://www.youtube.com.ejemplo.com/watch?v=12345678901' } })).code, 400);
  assert.equal((await call(key, { admin: true, body: { ...body, participanteId: '0' } })).code, 400);
  assert.deepEqual(queries, []);
});

test('el aviso pasa de vivo a ganador sin exponer DNI completo, y vence a los 30 días', async () => {
  const { call, queries, expire } = setup();
  const state = 'GET /sorteo/aviso';
  const key = 'POST /sorteo/admin/ganador';
  assert.deepEqual((await call(state)).body, { ok: true, mode: 'live' });
  const body = { participanteId: '42', videoUrl: 'https://youtu.be/12345678901?si=extra', confirmar: true, nombre: 'No usar', dni: '12345678' };
  const response = await call(key, { admin: true, body });
  assert.equal(response.code, 200);
  const insert = queries.find(row => /INSERT INTO sorteo_publicacion/.test(row.sql));
  assert.match(insert.sql, /RIGHT\(dni, 3\)/);
  assert.match(insert.sql, /sorteo_publicacion\.participante_id = EXCLUDED\.participante_id/);
  assert.match(insert.sql, /FROM sorteo_inscriptos WHERE id = \$1/);
  assert.equal(insert.params[0], '42');
  assert.equal(insert.params[1], winner.video_url);
  assert.equal((await call(key, { admin: true, body: { ...body, participanteId: '43' } })).code, 409);
  const publicResponse = await call(state);
  assert.match(publicResponse.headers['Cache-Control'], /no-store/);
  assert.deepEqual(publicResponse.body, { ok: true, mode: 'winner', nombre: winner.nombre, dniFinal: '007', videoUrl: winner.video_url });
  assert.match(queries.at(-1).sql, /INTERVAL '30 days'/);
  expire();
  assert.deepEqual((await call(state)).body, { ok: true, mode: 'finished' });
});

test('la página pública no tiene formulario y los tres avisos reutilizan el mismo módulo', () => {
  const read = file => readFileSync(path.join(frontend, file), 'utf8');
  const page = read('sorteo/sorteo.html');
  assert.doesNotMatch(page, /<form|name="dni"|name="nombre"/);
  assert.match(page, /15 de diciembre de 2026/);
  assert.match(page, /Bases y condiciones/);
  assert.equal([...page.matchAll(/src="assets\/beast-\d{2}\.webp"/g)].length, 8);
  for (const file of ['sorteo/sorteo.html', 'sorteo/sorteo_admin.html', 'index.html', 'anuncios/sorteo-app.html']) assert.match(read(file), /aviso\.js\?v=3/);
  assert.match(read('sorteo/aviso.js'), /youtube\.com\/@lipa-arg/);
  assert.match(read('sorteo/aviso.js'), /Javier al 11 5161-0569/);
  assert.doesNotMatch(read('anuncios/sorteo-app.html'), /Copiar enlace|<video/);
  assert.match(read('anuncios/sorteo-app.html'), /data-raffle-app-notice/);
  assert.doesNotMatch(page, /data-raffle-app-notice/);
});

test('el flyer se actualiza con la foto correcta y solo muestra el sufijo del DNI', () => {
  const makeNode = tag => ({ tag, dataset: {}, children: [], append(...parts) { this.children.push(...parts); }, replaceChildren(...parts) { this.children = parts; } });
  const window = {};
  const DateForSorteo = class extends Date { static now() { return Date.parse('2026-12-15T17:30:00-03:00'); } };
  vm.runInNewContext(readFileSync(path.join(frontend, 'sorteo/aviso.js'), 'utf8'), {
    window, URL, Date: DateForSorteo, document: { createElement: makeNode, querySelectorAll: () => [] }
  });
  const mount = makeNode('div');
  const renderer = window.LipaSorteoAviso;
  renderer.render(mount, { mode: 'live' });
  assert.match(JSON.stringify(mount.children), /Hoy, alrededor de las 20:00 — Sorteo en vivo/);
  assert.match(JSON.stringify(mount.children), /beast-05\.webp/);
  assert.match(JSON.stringify(mount.children), /youtube\.com\/@lipa-arg/);
  renderer.render(mount, { mode: 'winner', nombre: 'Nombre de prueba', dniFinal: '007', dni: '00000007', videoUrl: winner.video_url });
  assert.match(JSON.stringify(mount.children), /beast-02\.webp/);
  assert.match(JSON.stringify(mount.children), /DNI terminado en 007/);
  assert.doesNotMatch(JSON.stringify(mount.children), /00000007|Hoy, alrededor/);
});

test('la grabación es un enlace externo en web y en Sorteo LIPA, no en el popup nativo', () => {
  const makeNode = tag => ({ tag, dataset: {}, children: [], append(...parts) { this.children.push(...parts); }, replaceChildren(...parts) { this.children = parts; } });
  const window = {};
  vm.runInNewContext(readFileSync(path.join(frontend, 'sorteo/aviso.js'), 'utf8'), {
    window, URL, document: { createElement: makeNode, querySelectorAll: () => [] }
  });
  const state = { mode: 'winner', nombre: 'Nombre de prueba', dniFinal: '007', videoUrl: 'https://youtube.com/live/cYREs3CuEGs' };
  const web = makeNode('div');
  window.LipaSorteoAviso.render(web, state);
  const link = mount => mount.children[0].children[1].children.find(node => node.tag === 'a');
  assert.equal(link(web).href, 'https://www.youtube.com/watch?v=cYREs3CuEGs');
  assert.equal(link(web).target, '_blank');
  assert.equal(link(web).rel, 'noopener noreferrer');

  window.AndroidBridge = {};
  const app = makeNode('div');
  window.LipaSorteoAviso.render(app, state);
  assert.equal(link(app).href, link(web).href);
  assert.equal(link(app).target, '_self');

  delete window.AndroidBridge;
  const popup = makeNode('main');
  popup.dataset.raffleAppNotice = '';
  window.LipaSorteoAviso.render(popup, state);
  assert.equal(link(popup), undefined);
  assert.match(JSON.stringify(popup.children), /Cerrá este aviso y entrá a SORTEO LIPA para ver la grabación en YouTube/);
});
