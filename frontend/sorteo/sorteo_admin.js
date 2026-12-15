(() => {
  'use strict';
  const API_BASE = String(window.APP_CONFIG?.API_BASE_URL || '').replace(/\/+$/, '');
  const body = document.querySelector('#participantsBody');
  const total = document.querySelector('#totalCount');
  const message = document.querySelector('#adminMessage');
  const empty = document.querySelector('#emptyState');
  const search = document.querySelector('#searchInput');
  const winnerForm = document.querySelector('#winnerForm');
  const winnerState = document.querySelector('#winnerState');
  const winnerLabel = document.querySelector('#selectedWinner');
  const winnerVideo = document.querySelector('#winnerVideo');
  const winnerPreview = document.querySelector('#winnerPreview');
  const winnerMessage = document.querySelector('#winnerMessage');
  const previewButton = document.querySelector('#previewWinner');
  const publishButton = document.querySelector('#publishWinner');
  const flyer = window.LipaSorteoAviso;
  let participants = [];
  let selected = null;
  let published = null;
  let preview = null;
  let saving = false;

  function readSession() {
    try { return JSON.parse(localStorage.getItem('lpi.session') || sessionStorage.getItem('lpi.session') || 'null'); }
    catch { return null; }
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  }

  function formatDate(value) {
    if (!value) return '—';
    return new Intl.DateTimeFormat('es-AR', { dateStyle:'short', timeStyle:'short', timeZone:'America/Argentina/Buenos_Aires' }).format(new Date(value));
  }

  function render() {
    const query = search.value.trim().toLocaleLowerCase('es');
    const rows = participants.filter((item) => !query || item.nombre.toLocaleLowerCase('es').includes(query) || item.dni.includes(query));
    body.innerHTML = rows.map((item, index) => {
      const id = String(item.id);
      const isPublished = published && String(published.id) === id;
      const isSelected = selected && String(selected.id) === id;
      return `<tr><td>${index + 1}</td><td>${escapeHtml(item.nombre)}</td><td>${escapeHtml(item.dni)}</td><td>${escapeHtml(formatDate(item.created_at))}</td><td><button type="button" class="winner-pick" data-id="${escapeHtml(id)}" aria-pressed="${Boolean(isSelected)}" ${published && !isPublished ? 'disabled' : ''}>${isPublished ? 'Publicado' : isSelected ? 'Seleccionado' : 'Seleccionar'}</button></td></tr>`;
    }).join('');
    empty.hidden = rows.length > 0;
  }

  async function loadParticipants() {
    const session = readSession();
    if (!session?.token || String(session.role || '').toLowerCase() !== 'admin') {
      const returnPath = `${location.pathname}${location.search}`;
      location.replace(`/auth/login.html?return=${encodeURIComponent(returnPath)}`);
      return;
    }
    message.textContent = '';
    body.innerHTML = '<tr class="loading-row"><td colspan="5">Cargando inscriptos…</td></tr>';
    try {
      const response = await fetch(`${API_BASE}/api/sorteo/admin/inscriptos`, { credentials:'include' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok === false) throw new Error(data.error || data.msg || 'No se pudo cargar el listado.');
      participants = Array.isArray(data.inscriptos) ? data.inscriptos : [];
      total.textContent = String(data.total ?? participants.length);
      published = data.ganador || null;
      if (published) {
        selected = participants.find(item => String(item.id) === String(published.id)) || null;
        winnerVideo.value = published.videoUrl;
        winnerState.textContent = 'Ganador publicado. Podés actualizar el enlace de la grabación, sin cambiar de inscripto.';
        publishButton.textContent = 'Publicar enlace actualizado';
      } else if (selected) {
        selected = participants.find(item => String(item.id) === String(selected.id)) || null;
      }
      updateWinnerForm();
      render();
    } catch (error) {
      body.innerHTML = '';
      total.textContent = '—';
      message.textContent = error.message || 'No se pudo cargar el listado.';
      empty.hidden = false;
    }
  }

  function hidePreview() {
    preview = null;
    winnerPreview.hidden = true;
    winnerMessage.textContent = '';
    winnerMessage.classList.remove('is-success');
  }

  function updateWinnerForm() {
    winnerLabel.textContent = selected?.nombre || 'Ninguno';
    previewButton.disabled = !selected || saving;
    hidePreview();
  }

  body.addEventListener('click', (event) => {
    const pick = event.target.closest('button[data-id]');
    if (!pick || saving) return;
    selected = participants.find(item => String(item.id) === pick.dataset.id) || null;
    updateWinnerForm();
    render();
    if (selected) winnerVideo.focus();
  });

  winnerVideo.addEventListener('input', hidePreview);
  winnerForm.addEventListener('submit', (event) => {
    event.preventDefault();
    hidePreview();
    if (!selected || !flyer || saving) return;
    const videoUrl = flyer.recordingUrl(winnerVideo.value);
    const dniFinal = String(selected.dni || '').slice(-3);
    if (!videoUrl || !/^\d{3}$/.test(dniFinal)) {
      winnerMessage.textContent = 'Revisá el DNI del inscripto y pegá el enlace de un video o vivo de YouTube.';
      return;
    }
    preview = { participanteId: String(selected.id), videoUrl };
    flyer.render(document.querySelector('#winnerFlyer'), { mode: 'winner', nombre: selected.nombre, dniFinal, videoUrl });
    winnerPreview.hidden = false;
  });

  publishButton.addEventListener('click', async () => {
    if (saving || !preview || !selected || preview.participanteId !== String(selected.id) || preview.videoUrl !== flyer.recordingUrl(winnerVideo.value)) return;
    if (!window.confirm(published ? '¿Publicar el enlace actualizado de la grabación?' : `¿Publicar a ${selected.nombre} como ganador en la web y en la app?`)) return;
    saving = true;
    publishButton.disabled = winnerVideo.disabled = previewButton.disabled = true;
    try {
      const response = await fetch(`${API_BASE}/api/sorteo/admin/ganador`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...preview, confirmar: true })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || 'No se pudo publicar el ganador.');
      const wasPublished = Boolean(published);
      published = data.ganador;
      updateWinnerForm();
      render();
      winnerState.textContent = 'Ganador publicado. Podés actualizar el enlace de la grabación, sin cambiar de inscripto.';
      publishButton.textContent = 'Publicar enlace actualizado';
      winnerMessage.textContent = wasPublished ? 'Enlace actualizado.' : 'Ganador publicado en la web y en la app.';
      winnerMessage.classList.add('is-success');
    } catch (error) {
      winnerMessage.textContent = error.message || 'No se pudo publicar el ganador.';
    } finally {
      saving = false;
      publishButton.disabled = winnerVideo.disabled = false;
      previewButton.disabled = !selected;
    }
  });

  search.addEventListener('input', render);
  document.querySelector('#reloadButton').addEventListener('click', loadParticipants);
  loadParticipants();
})();
