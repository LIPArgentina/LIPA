const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const script = readFileSync(join(__dirname, '../../frontend/export/planillas_auto.js'), 'utf8');

function runPage(respond, search = '?category=segunda'){
  const nodes = new Map();
  const calls = [];
  const listeners = new Map();
  function node(){
    return {
      children: [],
      addEventListener(){},
      appendChild(child){ this.children.push(child); },
      set innerHTML(value){ this.markup = value; this.children = []; }
    };
  }
  const context = vm.createContext({
    window: { location: { search } },
    document: {
      createElement: node,
      querySelectorAll: () => [],
      querySelector(selector){
        if (!nodes.has(selector)) nodes.set(selector, node());
        return nodes.get(selector);
      },
      addEventListener(event, handler){ listeners.set(event, handler); }
    },
    URLSearchParams,
    console: { error(){} },
    async fetch(url, options){
      calls.push([url, options?.method || 'GET']);
      const data = await respond(url, options);
      return { ok: true, json: async () => data };
    }
  });
  vm.runInContext(script, context);
  return { calls, nodes, start: () => listeners.get('DOMContentLoaded')() };
}

const activeDate = '2026-12-17';
const planillas = ['chuavechito', 'takos-pro', 'the-west', 'alba'].map(team => ({
  team: team + '_segunda', category: 'segunda', planilla: { individuales: ['Jugador'] }
}));

test('genera las dos planillas de las llaves activas y descarta el cruce de septiembre', async () => {
  const page = runPage(url => {
    if (url.includes('/status?')) return { enabled: true };
    if (url.includes('/cruces/cruces?')) return {
      fechaFixture: activeDate,
      source: 'llaves',
      cruces: [
        { local: 'CHUAVECHITO', visitante: 'TAKOS PRO', date: activeDate },
        { local: 'THE WEST', visitante: 'ALBA', date: activeDate },
        { local: 'TAKOS PRO', visitante: 'ALBA', date: '2026-09-21' },
        { local: 'THE WEST', visitante: 'ALBA', date: activeDate }
      ]
    };
    if (url === '/api/admin/planillas') return planillas;
    throw new Error('Fuente inesperada: ' + url);
  });
  await page.start();
  assert.deepEqual(page.calls, [
    ['/api/cruces/status?team=__categoria_segunda__', 'GET'],
    ['/api/cruces/cruces?team=__categoria_segunda__', 'GET'],
    ['/api/admin/planillas', 'GET']
  ]);
  const sheets = page.nodes.get('#grid').children;
  assert.equal(sheets.length, 2);
  assert.match(sheets[0].markup, /CHUAVECHITO vs TAKOS PRO/);
  assert.match(sheets[1].markup, /THE WEST vs ALBA/);
  assert.match(page.nodes.get('#statusMeta').textContent, /Fecha: 2026-12-17 · Cruces detectados: 2 · Completos: 2/);
});

test('sin cruce activo no lee planillas ni vuelve a una fecha anterior', async () => {
  const page = runPage(url => url.includes('/status?') ? { enabled: true } : { fechaFixture: null, cruces: [] });
  await page.start();
  assert.equal(page.calls.length, 2);
  assert.match(page.nodes.get('#grid').markup, /No hay cruces registrados para la fecha activa/);
});

test('sin habilitación no carga planillas; la vista previa de Tercera conserva la autorización', async () => {
  const blocked = runPage(() => ({ enabled: false }));
  await blocked.start();
  assert.equal(blocked.calls.length, 1);
  assert.match(blocked.nodes.get('#grid').markup, /no están habilitados/);

  const preview = runPage((url, options) => {
    if (url.includes('/status?')) return { enabled: false };
    if (url.includes('/generate-planillas')) {
      assert.equal(options.credentials, 'include');
      assert.deepEqual(JSON.parse(options.body), { category: 'tercera', preview: true });
      return { ok: true };
    }
    return { fechaFixture: activeDate, cruces: [] };
  }, '?category=tercera&adminPreview=1');
  await preview.start();
  assert.deepEqual(preview.calls, [
    ['/api/cruces/status?team=__categoria_tercera__', 'GET'],
    ['/api/cruces/generate-planillas', 'POST'],
    ['/api/cruces/cruces?team=__categoria_tercera__', 'GET']
  ]);
});
