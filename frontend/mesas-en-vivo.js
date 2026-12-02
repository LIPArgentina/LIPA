import { apiFetch } from './api.js';

const tableButtons = [...document.querySelectorAll('[data-live-table]')];
const liveTables = document.getElementById('liveTables');
const editButton = document.getElementById('btnLiveTablesAdmin');
const dialog = document.getElementById('liveTablesModal');
const form = document.getElementById('liveTablesForm');
const fields = document.getElementById('liveTablesFields');
const closeButton = document.getElementById('closeLiveTables');
const saveButton = document.getElementById('saveLiveTables');
const status = document.getElementById('liveTablesStatus');
const rows = [...fields.querySelectorAll('[data-live-table-fields]')].map(row => ({
  table: row.dataset.liveTableFields,
  label: row.querySelector('[data-live-label]'),
  href: row.querySelector('[data-live-href]'),
  visible: row.querySelector('[data-live-visible]')
}));
let lastLoad = 0;
let saving = false;

function isAdmin() {
  const session = window.LPI_AUTH?.readSession?.();
  return Boolean(session?.token && session.role === 'admin');
}

function cameraLabel(table, label) {
  return !label || label === `MESA ${table} EN VIVO` ? `CÁMARA ${Number(table) - 4}` : label;
}

function renderTables(tables) {
  for (const button of tableButtons) {
    const table = button.dataset.liveTable;
    const { label, href, visible } = tables[table] || {};
    button.textContent = cameraLabel(table, label);
    button.hidden = visible === false;
    let url;
    try {
      if (!button.hidden && href) {
        const parsed = new URL(href);
        if (['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password) url = parsed;
      }
    } catch (_) {}

    if (url) {
      button.href = url.href;
      button.removeAttribute('aria-disabled');
      button.removeAttribute('title');
    } else {
      button.removeAttribute('href');
      button.setAttribute('aria-disabled', 'true');
      button.title = 'Sin transmisión disponible';
    }
  }
  liveTables.hidden = tableButtons.every(button => button.hidden);
}

function populate(tables) {
  for (const row of rows) {
    const item = tables[row.table];
    row.label.value = cameraLabel(row.table, item.label);
    row.href.value = item.href;
    row.visible.checked = item.visible;
  }
}

async function requestTables(path, options = {}) {
  const response = await apiFetch(path, { cache: 'no-store', ...options });
  const body = await response.json().catch(() => null);
  if (response.ok && body?.ok && body.tables) return body.tables;
  if (response.ok && body?.ok && body.links && path === '/api/live-tables' && !options.method) {
    return Object.fromEntries(Object.entries(body.links).map(([table, href]) => [table, { href, visible: true }]));
  }
  if (response.status === 401 || response.status === 403) throw new Error('Necesitás una sesión de administrador para cambiar las cámaras.');
  throw new Error(body?.error || 'No se pudo consultar la configuración. Intentá nuevamente.');
}

async function loadTables(admin = false) {
  const load = ++lastLoad;
  const tables = admin
    ? await requestTables('/api/live-tables/admin')
    : await requestTables('/api/live-tables', { credentials: 'omit' });
  if (load === lastLoad) renderTables(tables);
  return tables;
}

function setStatus(message, kind = '') {
  status.textContent = message;
  status.classList.toggle('is-error', kind === 'error');
  status.classList.toggle('is-success', kind === 'success');
}

function syncAdminButton() {
  const allowed = isAdmin();
  editButton.classList.toggle('hidden', !allowed);
  if (!allowed && dialog.open) dialog.close();
}

editButton.addEventListener('click', async () => {
  if (!isAdmin() || dialog.open) return;
  fields.disabled = true;
  saveButton.disabled = true;
  setStatus('Cargando cámaras…');
  dialog.showModal();

  try {
    const tables = await loadTables(true);
    if (!dialog.open || !isAdmin()) return;
    populate(tables);
    fields.disabled = false;
    saveButton.disabled = false;
    setStatus('');
  } catch (error) {
    setStatus(error.message, 'error');
  }
});

closeButton.addEventListener('click', () => dialog.close());
dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (saveButton.disabled || saving || !isAdmin()) return;
  const tables = Object.fromEntries(rows.map(row => [row.table, {
    label: row.label.value.trim(),
    href: row.href.value.trim(),
    visible: row.visible.checked
  }]));
  saving = true;
  fields.disabled = saveButton.disabled = closeButton.disabled = true;
  setStatus('Guardando…');
  try {
    const saved = await requestTables('/api/live-tables', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tables })
    });
    lastLoad++;
    renderTables(saved);
    populate(saved);
    setStatus('Configuración guardada.', 'success');
  } catch (error) {
    setStatus(error.message, 'error');
  } finally {
    saving = false;
    fields.disabled = saveButton.disabled = closeButton.disabled = false;
  }
});

for (const event of ['storage', 'login:success', 'logout:success', 'lpi:session-updated']) {
  window.addEventListener(event, syncAdminButton);
}
syncAdminButton();
loadTables().catch(error => console.warn('Cámaras en vivo:', error.message));
