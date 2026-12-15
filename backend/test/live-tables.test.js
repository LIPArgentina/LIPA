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
        migrated = true;
        return { rows: [] };
      }
      if (sql.startsWith('SELECT')) {
        reads++;
        return { rows: stored };
      }
      assert.equal(params.length, 12);
      writes++;
      stored = [5, 6, 7, 8].map((table, i) => ({
        table_number: table, href: params[i * 3], label: params[i * 3 + 1], visible: params[i * 3 + 2]
      }));
      return { rows: [] };
    }
  };
  const app = express();
  app.use(express.json());
  app.use('/api', createLiveTablesRouter({
    pool,
    lookupLiveStatus: async hrefs => {
      assert(!hrefs.includes(''));
      return { a1234567890: 'live' };
    }
  }));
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
    assert.deepEqual(original.links, { 5: 'https://example.com/anterior', 6: '', 7: '', 8: '' });
    assert.deepEqual(original.tables[5], { href: original.links[5], label: 'CÁMARA 1', visible: true, liveState: 'unknown' });
    assert.equal(original.tables[6].label, 'CÁMARA 2');
    assert.deepEqual(original.tables[7], { href: '', label: 'Transmisión principal', visible: false, liveState: 'offline' });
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
      8: { ...tables[8], label: '', href: 'https://youtu.be/a1234567890' }
    }, admin);
    assert.equal(save.status, 200);
    const saved = await save.json();
    assert.deepEqual(saved.tables[5], { label: 'FINAL EN VIVO', visible: false, href: original.links[5] });
    assert.equal(saved.tables[8].label, 'CÁMARA 4');
    assert.deepEqual(saved.tables[7], { href: '', label: 'Transmisión principal', visible: false });
    const publicData = await (await fetch(url)).json();
    assert.equal(reads, 1);
    assert.deepEqual(publicData.tables[5], { ...saved.tables[5], href: '', liveState: 'offline' });
    assert.equal(publicData.links[5], '');
    assert.equal(publicData.tables[8].liveState, 'live');
    assert.deepEqual(await (await getAdmin(admin)).json(), saved);
    const outdated = await fetch(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${admin}` },
      body: JSON.stringify({ links: publicData.links })
    });
    assert.equal(outdated.status, 400);
    saved.tables[5].visible = true;
    assert.equal((await put(saved.tables, admin)).status, 200);
    assert.deepEqual((await (await fetch(url)).json()).tables[5], { ...saved.tables[5], liveState: 'unknown' });
    assert.equal(writes, 2);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
  }
});
