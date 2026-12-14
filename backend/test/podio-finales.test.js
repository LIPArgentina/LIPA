const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const frontend = path.join(__dirname, '../../frontend');
const source = readFileSync(path.join(frontend, 'tablas/podio_superliga.js'), 'utf8');
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const cases = [
  { category: 'tercera', edition: 6, ball: 9, date: '2026-12-15', final: ['OLDIES', 'VICTORIA'], third: ['LOS PATOS DEL TRÉBOL', 'EL TRÉBOL'] },
  { category: 'segunda', edition: 7, ball: 10, date: '2026-12-17', final: ['CHUAVECHITO', 'TAKOS PRO'], third: ['THE WEST', 'ALBA'] }
];

const slug = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replaceAll(' ', '-');

function bracket({ date, final, third }, teamsScored = true, thirdDate = date) {
  function leg([home, away], date) {
    // Even if these scores were entered manually, they cannot unlock the new podium.
    return { date, home: { team: home, puntos: teamsScored ? 7 : 0 }, away: { team: away, puntos: teamsScored ? 4 : 0 } };
  }
  return { rounds: [{ id: 'final', legs: [leg(final, date)] }, { id: 'third', legs: [leg(third, thirdDate)] }] };
}

function match(category, date, [winner, loser], alsoReverse = false) {
  const row = { category, fechaISO: date, tipo: 'cruce', validated: true,
    localName: winner, visitanteName: loser,
    local: { puntosTotales: 7, triangulosTotales: 37 },
    visitante: { puntosTotales: 4, triangulosTotales: 26 } };
  if (alsoReverse) {
    [row.localName, row.visitanteName] = [row.visitanteName, row.localName];
    [row.local, row.visitante] = [row.visitante, row.local];
  }
  return row;
}

async function loadWith(t, config, data, results, { returnedEdition = config.edition } = {}) {
  const requests = [];
  t.mock.method(global, 'fetch', async url => {
    const { pathname, searchParams } = new URL(url);
    requests.push(pathname);
    assert.equal(searchParams.get('category'), config.category);
    if (pathname === '/api/llaves') {
      assert.equal(searchParams.get('edition'), String(config.edition));
      return Response.json({ ok: true, category: config.category, edition: returnedEdition, data });
    }
    assert.equal(pathname, '/api/cruces/results');
    return Response.json({ ok: true, results: results.filter(row => row.fechaISO === searchParams.get('fechaISO')) });
  });
  const previous = global.window;
  global.window = { APP_CONFIG: { API_BASE_URL: 'https://test.invalid' } };
  t.after(() => { global.window = previous; });
  const { loadPodiumResult } = await import(moduleUrl);
  return { run: () => loadPodiumResult(config.category, config.edition), requests };
}

for (const cfg of cases) {
  for (const i of [0, 1]) {
    for (const j of [0, 1]) {
      const [champion, runnerUp] = [cfg.final[i], cfg.final[1 - i]];
      const third = cfg.third[j];
      test(`${cfg.category}: ${champion} / ${runnerUp} / ${third}`, async t => {
        const rows = [match(cfg.category, cfg.date, [champion, runnerUp], true),
          match(cfg.category, cfg.date, [third, cfg.third[1 - j]])];
        const { run, requests } = await loadWith(t, cfg, bracket(cfg, false), rows);
        const result = await run();
        const expected = `/assets/podios/bola-${cfg.ball}-${cfg.category}-1-${slug(champion)}-2-${slug(runnerUp)}-3-${slug(third)}.png`;
        assert.equal(result?.imageSrc, expected);
        assert.equal(existsSync(path.join(frontend, expected.slice(1))), true);
        assert.deepEqual(requests, ['/api/llaves', '/api/cruces/results']);
      });
    }
  }
}

test('marcadores en llaves no alcanzan si el tercer puesto no está validado', async t => {
  const cfg = cases[0];
  const { run } = await loadWith(t, cfg, bracket(cfg), [match(cfg.category, cfg.date, cfg.final),
    { ...match(cfg.category, cfg.date, cfg.third), validated: false }]);
  assert.equal(await run(), null);
});

test('un resultado de otra categoría o de desempate no valida la final', async t => {
  const cfg = cases[1];
  const { run } = await loadWith(t, cfg, bracket(cfg), [match(cfg.category, cfg.date, cfg.third),
    match('tercera', cfg.date, cfg.final), { ...match(cfg.category, cfg.date, cfg.final), tipo: 'desempate' }]);
  assert.equal(await run(), null);
});

test('final y tercer puesto se pueden validar en distintas fechas', async t => {
  const cfg = cases[1];
  const thirdDate = '2026-12-18';
  const { run, requests } = await loadWith(t, cfg, bracket(cfg, false, thirdDate), [
    match(cfg.category, cfg.date, cfg.final), match(cfg.category, thirdDate, cfg.third)
  ]);
  assert.ok(await run());
  assert.deepEqual(requests, ['/api/llaves', '/api/cruces/results', '/api/cruces/results']);
});

test('no se toma una llave devuelta para otra edición', async t => {
  const cfg = cases[1];
  const { run, requests } = await loadWith(t, cfg, bracket(cfg), [], { returnedEdition: 6 });
  await assert.rejects(run);
  assert.deepEqual(requests, ['/api/llaves']);
});

test('la quinta edición de Tercera conserva su podio histórico', async t => {
  const cfg = { ...cases[0], edition: 5, final: ['ANEXO', 'EL TREBOL'], third: ['8910 BALL', 'EL TREBOL DE PACHECO'] };
  const { run, requests } = await loadWith(t, cfg, bracket(cfg), []);
  assert.equal((await run())?.imageSrc, '/assets/podios/podio_anexo_trebol_8910ball_3ra.png');
  assert.deepEqual(requests, ['/api/llaves']);
});
