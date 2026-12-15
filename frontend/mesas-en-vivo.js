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
let displayedTables;
let noticeTimeout;

function isAdmin() {
  const session = window.LPI_AUTH?.readSession?.();
  return Boolean(session?.token && session.role === 'admin');
}

function cameraLabel(table, label) {
  return !label || label === `MESA ${table} EN VIVO` ? `CÁMARA ${Number(table) - 4}` : label;
}

function renderTables(tables, confirmed = true) {
  displayedTables = tables;
  for (const button of tableButtons) {
    const table = button.dataset.liveTable;
    const { label, href, visible, liveState } = tables[table] || {};
    const caption = cameraLabel(table, label);
    const captionNode = button.querySelector('[data-live-caption]');
    if (captionNode.textContent !== caption) captionNode.textContent = caption;
    button.hidden = visible === false;
    let url;
    try {
      if (!button.hidden && href) {
        const parsed = new URL(href);
        if (['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password) url = parsed;
      }
    } catch (_) {}

    const state = !url ? 'offline'
      : confirmed && ['live', 'offline'].includes(liveState) ? liveState
      : 'unknown';
    button.dataset.liveState = state;
    const description = { live: 'en vivo', offline: 'sin transmisión', unknown: 'estado sin confirmar' };
    button.setAttribute('aria-label', `${caption}, ${description[state]}`);

    if (state === 'live') {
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

function showNotice(state) {
  window.clearTimeout(noticeTimeout);
  notice.textContent = state === 'unknown'
    ? 'No pudimos confirmar si este canal está en vivo. ¡Intentá en un rato!'
    : 'este canal no está transmitiendo ahora, intentá en un rato!';
  noticeTimeout = window.setTimeout(() => { notice.textContent = ''; }, NOTICE_MS);
}

for (const button of tableButtons) {
  button.addEventListener('click', event => {
    if (button.dataset.liveState === 'live') return;
    event.preventDefault();
    showNotice(button.dataset.liveState);
  });
  button.addEventListener('keydown', event => {
    if (button.dataset.liveState === 'live' || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    if (!event.repeat) showNotice(button.dataset.liveState);
  });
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
    // Keep the configuration, but stop advertising live streams we can't verify.
    if (displayedTables && !saving && savedRevision === revision) renderTables(displayedTables, false);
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
    const updatedTables = Object.fromEntries(Object.entries(saved).map(([table, item]) => {
      const previous = displayedTables?.[table];
      // A renamed camera can retain its status; a changed link must be checked again.
      const liveState = item.visible && previous?.visible && previous.href === item.href
        ? tableButtons.find(button => button.dataset.liveTable === table)?.dataset.liveState
        : undefined;
      return [table, { ...item, liveState }];
    }));
    renderTables(updatedTables);
    populate(saved);
    setStatus('Configuración guardada.', 'success');
  } catch (error) {
    setStatus(error.message, 'error');
  } finally {
    saving = false;
    fields.disabled = saveButton.disabled = closeButton.disabled = false;
    refreshPublicTables();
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
