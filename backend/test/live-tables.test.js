const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const createLiveTablesRouter = require('../src/routes/liveTables.routes');

test('conserva los enlaces existentes y permite renombrar, ocultar y restaurar las cámaras solo como admin', async () => {
  const secret = 'live-tables-test-only';
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  let stored = [
    { table_number: 5, href: 'https://example.com/anterior', label: 'MESA 5 EN VIVO' },
    { table_number: 7, href: '', label: 'Transmisión principal', visible: false }
  ];
  let writes = 0;
  let reads = 0;
  let migrated = false;
  const pool = {
    async query(sql, params) {
      if (sql.includes('CREATE TABLE')) return { rows: [] };
      if (sql.includes('ALTER TABLE')) {
        assert.match(sql, /ADD COLUMN IF NOT EXISTS visible BOOLEAN NOT NULL DEFAULT TRUE/);
        assert.match(sql, /DROP CONSTRAINT IF EXISTS home_live_table_links_table_number_check,/);
        assert.match(sql, /ADD CONSTRAINT home_live_table_links_table_number_check CHECK \(table_number BETWEEN 5 AND 10\)/);
        migrated = true;
        return { rows: [] };
      }
      if (sql.startsWith('SELECT')) {
        reads++;
        return { rows: stored };
      }
      assert.match(sql, /\(9, \$13, \$14, \$15\), \(10, \$16, \$17, \$18\)/);
      assert.equal(params.length, 18);
      writes++;
      stored = [5, 6, 7, 8, 9, 10].map((table, i) => ({
        table_number: table, href: params[i * 3], label: params[i * 3 + 1], visible: params[i * 3 + 2]
      }));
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
    const admin = jwt.sign({ role: 'admin' }, secret);
    const team = jwt.sign({ role: 'team', slug: 'test' }, secret);
    const put = (tables, token) => fetch(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
      body: JSON.stringify({ tables })
    });
    const getAdmin = token => fetch(url + '/admin', {
      headers: token ? { authorization: `Bearer ${token}` } : {}
    });

    const [initial, repeated] = await Promise.all([fetch(url), fetch(url)]);
    assert.equal(initial.headers.get('cache-control'), 'no-store');
    assert(migrated);
    const original = await initial.json();
    assert.deepEqual(await repeated.json(), original);
    assert.equal(reads, 1);
    assert.deepEqual(original.links, { 5: 'https://example.com/anterior', 6: '', 7: '', 8: '', 9: '', 10: '' });
    assert.deepEqual(original.tables[5], { href: original.links[5], label: 'CÁMARA 1', visible: true });
    assert.equal(original.tables[6].label, 'CÁMARA 2');
    assert.deepEqual(original.tables[7], { href: '', label: 'Transmisión principal', visible: false });
    assert.deepEqual(original.tables[9], { href: '', label: 'CÁMARA 5', visible: true });
    assert.deepEqual(original.tables[10], { href: '', label: 'CÁMARA 6', visible: true });
    const tables = original.tables;
    assert.equal((await getAdmin()).status, 401);
    assert.equal((await getAdmin(team)).status, 403);
    assert.equal((await put(tables)).status, 401);
    assert.equal((await put(tables, team)).status, 403);
    for (const invalid of [
      { ...tables, 5: { ...tables[5], href: 'javascript:alert(1)' } },
      { ...tables, 8: { ...tables[8], href: 'https://user:password@example.com/live' } },
      { ...tables, 5: { ...tables[5], visible: 'false' } },
      { ...tables, 8: { ...tables[8], label: 'a'.repeat(61) } },
      { ...tables, 8: {}, 4: {} }
    ]) {
      assert.equal((await put(invalid, admin)).status, 400);
    }
    assert.equal(writes, 0);

    const save = await put({
      ...tables,
      5: { ...tables[5], label: '  FINAL EN VIVO  ', visible: false },
      8: { ...tables[8], label: '', href: 'https://example.com/mesa8' },
      9: { ...tables[9], label: 'Semifinal', href: 'https://example.com/camara5' },
      10: { ...tables[10], visible: false, href: 'https://example.com/camara6' }
    }, admin);
    assert.equal(save.status, 200);
    const saved = await save.json();
    assert.deepEqual(saved.tables[5], { label: 'FINAL EN VIVO', visible: false, href: original.links[5] });
    assert.equal(saved.tables[8].label, 'CÁMARA 4');
    assert.deepEqual(saved.tables[7], original.tables[7]);
    const publicData = await (await fetch(url)).json();
    assert.equal(reads, 1);
    assert.deepEqual(publicData.tables[5], { ...saved.tables[5], href: '' });
    assert.equal(publicData.links[5], '');
    assert.deepEqual(publicData.tables[9], { href: 'https://example.com/camara5', label: 'Semifinal', visible: true });
    assert.deepEqual(publicData.tables[10], { href: '', label: 'CÁMARA 6', visible: false });
    assert.equal(saved.tables[10].href, 'https://example.com/camara6');
    assert.deepEqual(await (await getAdmin(admin)).json(), saved);
    const outdated = await fetch(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${admin}` },
      body: JSON.stringify({ links: publicData.links })
    });
    assert.equal(outdated.status, 400);
    saved.tables[5].visible = true;
    assert.equal((await put(saved.tables, admin)).status, 200);
    assert.deepEqual((await (await fetch(url)).json()).tables[5], { ...saved.tables[5] });
    assert.equal(writes, 2);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
  }
});
