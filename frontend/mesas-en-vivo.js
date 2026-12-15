import { apiFetch } from './api.js';

const PUBLIC_REFRESH_MS = 10_000;
const PUBLIC_TIMEOUT_MS = 8_000;
const NOTICE_MS = 2_000;
const tableButtons = [...document.querySelectorAll('[data-live-table]')];
const liveTables = document.getElementById('liveTables');
const notice = document.getElementById('liveTablesNotice');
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
let savedRevision = 0;
let refreshing = false;
let saving = false;
let noticeTimeout;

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
    const caption = cameraLabel(table, label);
    const captionNode = button.querySelector('[data-live-caption]');
    if (captionNode.textContent !== caption) captionNode.textContent = caption;
    button.hidden = !tables[table] || visible === false;
    let url;
    try {
      if (!button.hidden && href) {
        const parsed = new URL(href);
        if (['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password) url = parsed;
      }
    } catch (_) {}

    button.dataset.liveState = url ? 'live' : 'offline';
    button.setAttribute('aria-label', `${caption}, ${url ? 'en vivo' : 'sin transmisión'}`);

    if (url) {
      button.href = url.href;
      button.removeAttribute('role');
      button.removeAttribute('tabindex');
    } else {
      button.removeAttribute('href');
      button.setAttribute('role', 'button');
      button.setAttribute('tabindex', '0');
    }
  }
  liveTables.hidden = tableButtons.every(button => button.hidden);
}

function showNotice() {
  window.clearTimeout(noticeTimeout);
  notice.textContent = 'este canal no está transmitiendo ahora, intentá en un rato!';
  noticeTimeout = window.setTimeout(() => { notice.textContent = ''; }, NOTICE_MS);
}

for (const button of tableButtons) {
  button.addEventListener('click', event => {
    if (button.dataset.liveState === 'live') return;
    event.preventDefault();
    showNotice();
  });
  button.addEventListener('keydown', event => {
    if (button.dataset.liveState === 'live' || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    if (!event.repeat) showNotice();
  });
}

function populate(tables) {
  if (rows.some(row => !tables[row.table])) {
    throw new Error('La configuración todavía no incluye todas las cámaras. Volvé a abrir el panel en unos segundos.');
  }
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

async function refreshPublicTables() {
  if (document.hidden || refreshing || saving) return;
  const revision = savedRevision;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), PUBLIC_TIMEOUT_MS);
  refreshing = true;
  try {
    const tables = await requestTables('/api/live-tables', {
      credentials: 'omit',
      signal: controller.signal
    });
    if (!saving && savedRevision === revision) renderTables(tables);
  } catch (_) {
    // Keep the last saved links until the next successful read.
  } finally {
    window.clearTimeout(timeout);
    refreshing = false;
  }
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
    const tables = await requestTables('/api/live-tables/admin');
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
    savedRevision++;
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
refreshPublicTables();
window.setInterval(refreshPublicTables, PUBLIC_REFRESH_MS);
window.addEventListener('online', refreshPublicTables);
window.addEventListener('pageshow', event => { if (event.persisted) refreshPublicTables(); });
document.addEventListener('visibilitychange', refreshPublicTables);
