const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const createLiveTablesRouter = require('../src/routes/liveTables.routes');

test('las mesas 5 a 8 son públicas y sus enlaces solo los puede cambiar un administrador', async () => {
  const secret = 'live-tables-test-only';
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  let stored = [];
  let writes = 0;
  const pool = {
    async query(sql, params) {
      if (sql.includes('CREATE TABLE')) return { rows: [] };
      if (sql.startsWith('SELECT')) return { rows: stored };
      assert.match(sql, /VALUES \(5, \$1\), \(6, \$2\), \(7, \$3\), \(8, \$4\)/);
      writes++;
      stored = params.map((href, i) => ({ table_number: i + 5, href }));
      return { rows: [] };
    }
  };
  const app = express();
  app.use(express.json());
  app.use('/api', createLiveTablesRouter({ pool }));
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
    const url = `http://127.0.0.1:${server.address().port}/api/live-tables`;
    const empty = { 5: '', 6: '', 7: '', 8: '' };
    const admin = jwt.sign({ role: 'admin' }, secret);
    const team = jwt.sign({ role: 'team', slug: 'test' }, secret);
    const put = (links, token) => fetch(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
      body: JSON.stringify({ links })
    });

    const initial = await fetch(url);
    assert.equal(initial.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await initial.json(), { ok: true, links: empty });
    assert.equal((await put(empty)).status, 401);
    assert.equal((await put(empty, team)).status, 403);
    for (const invalid of [
      { ...empty, 5: 'javascript:alert(1)' },
      { ...empty, 8: 'https://user:password@example.com/live' },
      { ...empty, 5: 'example.com/live' },
      { ...empty, 8: {} },
      { 4: '', 5: '', 6: '', 7: '' }
    ]) {
      assert.equal((await put(invalid, admin)).status, 400);
    }
    assert.equal(writes, 0);

    const links = { ...empty, 5: 'https://example.com/mesa5?directo=1', 8: 'https://example.com/mesa8' };
    const save = await put({ ...links, 8: `  ${links[8]}  ` }, admin);
    assert.equal(save.status, 200);
    assert.deepEqual(await save.json(), { ok: true, links });
    assert.deepEqual(await (await fetch(url)).json(), { ok: true, links });

    assert.equal((await put(empty, admin)).status, 200);
    assert.deepEqual(await (await fetch(url)).json(), { ok: true, links: empty });
    assert.equal(writes, 2);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
  }
});
