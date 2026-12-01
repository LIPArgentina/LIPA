import { apiFetch } from './api.js';

const tableButtons = [...document.querySelectorAll('[data-live-table]')];
const editButton = document.getElementById('btnLiveTablesAdmin');
const dialog = document.getElementById('liveTablesModal');
const form = document.getElementById('liveTablesForm');
const fields = document.getElementById('liveTablesFields');
const closeButton = document.getElementById('closeLiveTables');
const saveButton = document.getElementById('saveLiveTables');
const status = document.getElementById('liveTablesStatus');
let lastLoad = 0;
let saving = false;

function isAdmin() {
  const session = window.LPI_AUTH?.readSession?.();
  return Boolean(session?.token && session.role === 'admin');
}

function renderLinks(links) {
  for (const button of tableButtons) {
    const href = links[button.dataset.liveTable];
    let url;
    try {
      const parsed = new URL(href);
      if (['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password) url = parsed;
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
}

async function requestLinks(options) {
  const response = await apiFetch('/api/live-tables', { cache: 'no-store', ...options });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.ok || !body.links) {
    if (response.status === 401 || response.status === 403) throw new Error('Necesitás una sesión de administrador para guardar los enlaces.');
    throw new Error(body?.error || 'No se pudieron consultar los enlaces. Intentá nuevamente.');
  }
  return body.links;
}

async function loadLinks() {
  const load = ++lastLoad;
  const links = await requestLinks({ credentials: 'omit' });
  if (load === lastLoad) renderLinks(links);
  return links;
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
  setStatus('Cargando enlaces…');
  dialog.showModal();

  try {
    const links = await loadLinks();
    if (!dialog.open || !isAdmin()) return;
    for (const input of fields.querySelectorAll('input')) input.value = links[input.name] || '';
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
  const links = Object.fromEntries([...fields.querySelectorAll('input')].map(input => [input.name, input.value.trim()]));
  saving = true;
  fields.disabled = saveButton.disabled = closeButton.disabled = true;
  setStatus('Guardando…');
  try {
    const saved = await requestLinks({
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ links })
    });
    lastLoad++;
    renderLinks(saved);
    for (const input of fields.querySelectorAll('input')) input.value = saved[input.name] || '';
    setStatus('Enlaces guardados.', 'success');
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
loadLinks().catch(error => console.warn('Mesas en vivo:', error.message));
