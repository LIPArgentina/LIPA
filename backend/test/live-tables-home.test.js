const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../../frontend/mesas-en-vivo.js'), 'utf8')
  .replace(/^import [^\n]*\n/, '');
const numbers = ['5', '6', '7', '8'];

function node(props = {}) {
  return Object.assign({
    attrs: {},
    listeners: {},
    classList: { toggle() {} },
    setAttribute(name, value) { this.attrs[name] = value; },
    removeAttribute(name) { delete this.attrs[name]; if (name === 'href') delete this.href; },
    addEventListener(event, handler) { this.listeners[event] = handler; }
  }, props);
}

function openHome(apiFetch, admin = false) {
  let tick;
  let now = 0;
  let timerId = 0;
  const timers = new Map();
  const buttons = numbers.map(table => {
    const caption = node();
    return node({ dataset: { liveTable: table }, caption, querySelector: () => caption });
  });
  const rows = numbers.map(table => {
    const fields = { '[data-live-label]': {}, '[data-live-href]': {}, '[data-live-visible]': {} };
    return { dataset: { liveTableFields: table }, querySelector: selector => fields[selector] };
  });
  const ids = {
    liveTables: node(),
    liveTablesNotice: node({ textContent: '' }),
    btnLiveTablesAdmin: node(),
    liveTablesModal: node({ showModal() { this.open = true; }, close() { this.open = false; } }),
    liveTablesForm: node(),
    liveTablesFields: node({ querySelectorAll: () => rows }),
    saveLiveTables: node(),
    closeLiveTables: node(),
    liveTablesStatus: node()
  };
  const document = node({ hidden: false, querySelectorAll: () => buttons, getElementById: id => ids[id] });
  const window = node({
    LPI_AUTH: { readSession: () => admin ? { role: 'admin', token: 'fixture' } : null },
    setInterval(fn, ms) { assert.equal(ms, 10_000); tick = fn; },
    setTimeout(callback, delay) {
      timers.set(++timerId, { callback, deadline: now + delay });
      return timerId;
    },
    clearTimeout(id) { timers.delete(id); }
  });
  vm.runInNewContext(script, { window, document, URL, AbortController, apiFetch });
  const advance = elapsed => {
    now += elapsed;
    for (const [id, timer] of timers) {
      if (timer.deadline > now) continue;
      timers.delete(id);
      timer.callback();
    }
  };
  return { ids, rows, buttons, document, tick, advance };
}

test('a los visitantes se les actualizan los botones sin recargar ni alterar el editor del admin', async () => {
  let tables = Object.fromEntries(numbers.map(table => [table, { label: 'CÁMARA ' + (Number(table) - 4), href: '', visible: false }]));
  let offline = false;
  const apiFetch = async (endpoint, options) => {
    if (offline) throw new Error('Sin conexión');
    if (options.method === 'PUT') tables = JSON.parse(options.body).tables;
    const result = structuredClone(tables);
    if (endpoint === '/api/live-tables' && !options.method) {
      for (const item of Object.values(result)) {
        if (!item.visible) item.href = '';
        item.liveState = item.href ? 'live' : 'offline';
      }
    }
    return { ok: true, json: async () => ({ ok: true, tables: result }) };
  };
  const editor = openHome(apiFetch, true);
  const visitor = openHome(apiFetch);
  await new Promise(setImmediate);
  assert.equal(visitor.ids.liveTables.hidden, true);

  await editor.ids.btnLiveTablesAdmin.listeners.click();
  const [row] = editor.rows;
  row.querySelector('[data-live-label]').value = 'Final en vivo';
  row.querySelector('[data-live-href]').value = 'https://example.com/primera';
  row.querySelector('[data-live-visible]').checked = true;
  await editor.ids.liveTablesForm.listeners.submit({ preventDefault() {} });
  assert.equal(visitor.ids.liveTables.hidden, true);
  await visitor.tick();
  assert.equal(visitor.ids.liveTables.hidden, false);
  assert.equal(visitor.buttons[0].caption.textContent, 'Final en vivo');
  assert.equal(visitor.buttons[0].href, 'https://example.com/primera');

  row.querySelector('[data-live-label]').value = 'Borrador sin guardar';
  tables[5].href = 'https://example.com/segunda';
  await editor.tick();
  assert.equal(editor.buttons[0].href, 'https://example.com/segunda');
  assert.equal(row.querySelector('[data-live-label]').value, 'Borrador sin guardar');
  offline = true;
  await visitor.tick();
  assert.equal(visitor.buttons[0].caption.textContent, 'Final en vivo');
  assert.equal(visitor.buttons[0].href, undefined);
  assert.equal(visitor.buttons[0].dataset.liveState, 'unknown');
  offline = false;
  await visitor.tick();
  assert.equal(visitor.buttons[0].href, 'https://example.com/segunda');

  tables[5].visible = false;
  visitor.document.hidden = true;
  await visitor.tick();
  assert.equal(visitor.buttons[0].hidden, false);
  visitor.document.hidden = false;
  await visitor.document.listeners.visibilitychange();
  assert.equal(visitor.buttons[0].hidden, true);
  assert.equal(visitor.ids.liveTables.hidden, true);
  assert.equal(visitor.buttons[0].href, undefined);
});

test('solo una cámara confirmada abre su enlace; el aviso de las demás dura dos segundos', async () => {
  const href = 'https://youtu.be/a1234567890';
  let liveState = 'offline';
  const { ids, buttons, tick, advance } = openHome(async () => ({
    ok: true,
    json: async () => ({ ok: true, tables: { 5: { href, visible: true, liveState } } })
  }));
  await new Promise(setImmediate);
  const button = buttons[0];
  const toast = ids.liveTablesNotice;
  let prevented = 0;
  const click = () => button.listeners.click({ preventDefault() { prevented++; } });
  assert.equal(button.href, undefined);
  assert.equal(button.attrs.role, 'button');
  click();
  assert.equal(prevented, 1);
  assert.equal(toast.textContent, 'este canal no está transmitiendo ahora, intentá en un rato!');
  advance(1999);
  assert.notEqual(toast.textContent, '');
  button.listeners.keydown({ key: ' ', preventDefault() { prevented++; } });
  assert.equal(prevented, 2);
  advance(1999);
  assert.notEqual(toast.textContent, '');
  advance(1);
  assert.equal(toast.textContent, '');

  liveState = 'live';
  await tick();
  assert.equal(button.dataset.liveState, 'live');
  assert.equal(button.href, href);
  assert.equal(button.attrs.role, undefined);
  click();
  assert.equal(prevented, 2);
  assert.equal(toast.textContent, '');

  liveState = 'offline';
  await tick();
  assert.equal(button.dataset.liveState, 'offline');
  assert.equal(button.href, undefined);
});
