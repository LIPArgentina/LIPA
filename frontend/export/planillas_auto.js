const API_BASE = (window.APP_CONFIG?.API_BASE_URL || '').replace(/\/+$/, '');
const MATCH_FORMAT = window.LIPA_getMatchFormat?.() || {
  individualCount: 11,
  pairCount: 0,
  pairSize: 2,
  totalPoints: 11,
  captainCount: 2,
  substituteCount: 2
};
const INDIVIDUAL_COUNT = Number(MATCH_FORMAT.individualCount || 11);
const PAIR_COUNT = Number(MATCH_FORMAT.pairCount || 0);
const PAIR_SIZE = Number(MATCH_FORMAT.pairSize || 2);
const CAPTAIN_COUNT = Number(MATCH_FORMAT.captainCount || 2);
const SUBSTITUTE_COUNT = Number(MATCH_FORMAT.substituteCount || 2);
const CATEGORY_KEYS = {
  tercera: '__categoria_tercera__',
  segunda: '__categoria_segunda__'
};

const TEAM_ALIASES = {
  THEWEST: ['THE WEST', 'WEST'],
  ALBA: ['ALBA', 'ALBA POOL'],
  OLDIES: ['OLDIES', 'OLDIES 3RA', 'OLDIES3RA'],
  DOGOSBILLARDS: ['DOGOS BILLARDS', 'DOGOSBILLARDS'],
  PRBAR: ['PR BAR', 'PRBAR'],
  DUCKHUNTER: ['DUCK HUNTER', 'DUCK HUNTERS', 'DUCKHUNTER', 'DUCKHUNTERS'],
  CHUAVECHITO: ['CHUAVECHITO'],
  IMPERIOSUR: ['IMPERIO SUR', 'IMPERIOSUR'],
  BAIRES: ['BAIRES'],
  LOSPATOSDELTREBOL: ['LOS PATOS DEL TREBOL', 'LOSPATOSDELTREBOL'],
  ELTREBOLDEPACHECO: ['EL TREBOL DE PACHECO', 'ELTREBOLDEPACHECO']
};

const state = {
  category: 'tercera',
  adminPreview: false,
  completeSheets: [],
  reloadId: 0
};

const $ = (sel) => document.querySelector(sel);
const grid = $('#grid');
const statusDot = $('#statusDot');
const statusText = $('#statusText');
const statusMeta = $('#statusMeta');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setStatus(kind, text, meta){
  statusDot.className = 'status-dot ' + (kind || '');
  statusText.textContent = text || '';
  statusMeta.textContent = meta || '';
}

function categoryLabel(category){
  return String(category || '').toUpperCase();
}

function normalizeText(value){
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' Y ')
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function compactKey(value){
  return normalizeText(value).replace(/[^A-Z0-9]/g, '');
}

function teamKeyVariants(value){
  const raw = String(value || '');
  const normalized = normalizeText(raw);
  const variants = new Set();
  const compact = compactKey(raw);
  if (compact) variants.add(compact);

  const baseNormalized = normalized
    .replace(/\b(TERCERA|SEGUNDA|PRIMERA|3RA|3ERA|2DA|2NDA|1RA)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const baseCompact = baseNormalized.replace(/[^A-Z0-9]/g, '');
  if (baseCompact) variants.add(baseCompact);

  const slugCompact = compact
    .replace(/(TERCERA|SEGUNDA|PRIMERA|3RA|3ERA|2DA|2NDA|1RA)$/g, '');
  if (slugCompact) variants.add(slugCompact);

  const noDe = baseCompact.replace(/^DE/, '');
  if (noDe) variants.add(noDe);

  for (const [canonical, aliases] of Object.entries(TEAM_ALIASES)) {
    const aliasKeys = [canonical, ...aliases].map((v) => compactKey(v)).filter(Boolean);
    if (aliasKeys.includes(compact) || aliasKeys.includes(baseCompact) || aliasKeys.includes(slugCompact)) {
      aliasKeys.forEach((v) => variants.add(v));
    }
  }

  return [...variants].filter(Boolean);
}

async function fetchJson(url, options){
  const response = await fetch(url, options);
  let data = null;
  try { data = await response.json(); } catch (_) {}
  if (!response.ok) {
    const message = data?.error || data?.message || ('HTTP ' + response.status + ' @ ' + url);
    throw new Error(message);
  }
  return data;
}

async function checkCrucesEnabled(category){
  const team = CATEGORY_KEYS[category];
  if (!team) return false;

  const params = new URLSearchParams({ team });
  const data = await fetchJson(`${API_BASE}/api/cruces/status?` + params.toString(), { cache: 'no-store' });

  return !!data?.enabled;
}

async function authorizeAdminPreview(category){
  return await fetchJson(`${API_BASE}/api/cruces/generate-planillas`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category, preview: true })
  });
}


async function loadActiveCruces(category){
  const params = new URLSearchParams({ team: CATEGORY_KEYS[category] });
  const data = await fetchJson(`${API_BASE}/api/cruces/cruces?` + params.toString(), { cache: 'no-store' });
  const date = String(data?.fechaFixture || '').slice(0, 10);
  const cruces = new Map();

  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Array.isArray(data?.cruces)) {
    for (const match of data.cruces) {
      const local = String(match?.local || '').trim();
      const visitante = String(match?.visitante || '').trim();
      const matchDate = String(match?.date || date).slice(0, 10);
      if (!local || !visitante || matchDate !== date) continue;
      if (compactKey(local) === 'WO' || compactKey(visitante) === 'WO') continue;
      const key = compactKey(local) + '::' + compactKey(visitante);
      if (!cruces.has(key)) cruces.set(key, { local, visitante });
    }
  }

  return { date, source: data?.source, cruces: [...cruces.values()] };
}


async function loadPlanillas(){
  const data = await fetchJson(`${API_BASE}/api/admin/planillas`, { cache: 'no-store' });
  return Array.isArray(data) ? data : [];
}


function buildPlanillaIndex(planillas, category){
  const index = new Map();
  planillas.forEach((item) => {
    const itemCategory = compactKey(item.category || item.division);
    if (itemCategory && itemCategory !== compactKey(category)) return;

    const identity = item.slug_uid || item.team;
    teamKeyVariants(identity).forEach((variant) => {
      if (!index.has(variant)) index.set(variant, item);
    });
  });
  return index;
}

function findPlanilla(index, teamName){
  const variants = teamKeyVariants(teamName);
  for (const variant of variants) {
    if (index.has(variant)) return index.get(variant);
  }
  return null;
}

function text(value){
  return String(value || '').trim();
}

function safeArr(value, expected){
  const arr = Array.isArray(value) ? value.map(text) : [];
  if (typeof expected === 'number') {
    while (arr.length < expected) arr.push('');
    return arr.slice(0, expected);
  }
  return arr;
}

function escapeHtml(value){
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function individualRows(local, visitante){
  const left = safeArr(local?.individuales, INDIVIDUAL_COUNT);
  const right = safeArr(visitante?.individuales, INDIVIDUAL_COUNT);

  return left.map((name, idx) => {
    if(idx === 0){
      return `<tr class="ind-row">
        <td>${escapeHtml(name)}</td>
        <td></td>
        <td class="center-col" rowspan="${INDIVIDUAL_COUNT}">VS.</td>
        <td></td>
        <td>${escapeHtml(right[idx])}</td>
      </tr>`;
    }
    return `<tr class="ind-row">
      <td>${escapeHtml(name)}</td>
      <td></td>
      <td></td>
      <td>${escapeHtml(right[idx])}</td>
    </tr>`;
  }).join('');
}

function doublesRows(localPair, visitantePair){
  const l = safeArr(localPair, PAIR_SIZE);
  const r = safeArr(visitantePair, PAIR_SIZE);
  return `<tr>
    <td>${escapeHtml(l[0])}</td>
    <td rowspan="2"></td>
    <td class="vs-merged" rowspan="2">VS.</td>
    <td rowspan="2"></td>
    <td>${escapeHtml(r[0])}</td>
  </tr>
  <tr>
    <td>${escapeHtml(l[1])}</td>
    <td>${escapeHtml(r[1])}</td>
  </tr>`;
}

function subsRows(items){
  const rows = safeArr(items, SUBSTITUTE_COUNT);
  return rows.map((v) => `<tr><td>${escapeHtml(v)}</td></tr>`).join('');
}

function renderSheet(item, index){
  const localTeam = text(item.localTeamName);
  const visitanteTeam = text(item.visitanteTeamName);
  const localPlan = item.localPlan || {};
  const visitantePlan = item.visitantePlan || {};
  const localCap = safeArr(localPlan.capitan, CAPTAIN_COUNT).filter(Boolean).join(' / ');
  const visitCap = safeArr(visitantePlan.capitan, CAPTAIN_COUNT).filter(Boolean).join(' / ');

  const article = document.createElement('article');
  article.className = 'sheet-shell';
  article.innerHTML = `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title">${escapeHtml(localTeam)} vs ${escapeHtml(visitanteTeam)}</h2>
        <div class="sheet-sub">${escapeHtml(categoryLabel(item.category))}</div>
      </div>
    </div>

    <div class="sheet-viewport">
      <section class="sheet-page">
        <div class="page-meta">
          <span>Categoría: ${escapeHtml(categoryLabel(item.category))}</span>
          <span>Planilla ${index + 1}</span>
        </div>

        <h1 class="league-title">L.I.P.A.</h1>
        <div class="bar"></div>

        <div class="header-grid">
          <div>
            <table class="form" aria-label="Datos de sala local">
              <tr>
                <td class="label-cell">SALA</td>
                <td>${escapeHtml(localTeam)}</td>
              </tr>
              <tr>
                <td class="label-cell">CAPITANÍA</td>
                <td>${escapeHtml(localCap)}</td>
              </tr>
            </table>
          </div>

          <div class="logo-box">
            <img src="../logo_liga.png" alt="Logo Liga" onerror="this.style.display='none';" />
          </div>

          <div>
            <table class="form" aria-label="Datos de sala visitante">
              <tr>
                <td>${escapeHtml(visitanteTeam)}</td>
                <td class="label-cell">SALA</td>
              </tr>
              <tr>
                <td>${escapeHtml(visitCap)}</td>
                <td class="label-cell">CAPITANÍA</td>
              </tr>
            </table>
          </div>
        </div>

        <div class="section">
          <table class="ind-table" aria-label="Partidos individuales">
            <colgroup>
              <col style="width:32.5%">
              <col style="width:5%">
              <col style="width:25%">
              <col style="width:5%">
              <col style="width:32.5%">
            </colgroup>
            <thead class="ind-head">
              <tr>
                <th colspan="2">Nombre y apellido</th>
                <th>Individuales</th>
                <th colspan="2">Nombre y apellido</th>
              </tr>
            </thead>
            <tbody>${individualRows(localPlan, visitantePlan)}</tbody>
          </table>
        </div>

        ${PAIR_COUNT >= 1 ? `<div class="doubles-section">
          <div class="doubles-label">Parejas 1</div>
          <table class="doubles" aria-label="Partidos de parejas 1">
            <colgroup>
              <col style="width:32.5%">
              <col style="width:5%">
              <col style="width:25%">
              <col style="width:5%">
              <col style="width:32.5%">
            </colgroup>
            <tbody>${doublesRows(localPlan.pareja1, visitantePlan.pareja1)}</tbody>
          </table>
        </div>` : ''}

        ${PAIR_COUNT >= 2 ? `<div class="doubles-section">
          <div class="doubles-label">Parejas 2</div>
          <table class="doubles" aria-label="Partidos de parejas 2">
            <colgroup>
              <col style="width:32.5%">
              <col style="width:5%">
              <col style="width:25%">
              <col style="width:5%">
              <col style="width:32.5%">
            </colgroup>
            <tbody>${doublesRows(localPlan.pareja2, visitantePlan.pareja2)}</tbody>
          </table>
        </div>` : ''}

        <div class="result-section">
          <table class="result" aria-label="Resultado final">
            <colgroup>
              <col style="width:42%">
              <col style="width:8%">
              <col style="width:8%">
              <col style="width:42%">
            </colgroup>
            <thead>
              <tr>
                <th>Sala</th>
                <th colspan="2">Resultado Final</th>
                <th>Sala</th>
              </tr>
            </thead>
            <tbody>
              <tr><td></td><td></td><td></td><td></td></tr>
              <tr>
                <td class="tri-left">Triángulos Totales</td>
                <td></td>
                <td></td>
                <td class="tri-right">Triángulos Totales</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="subs">
          <div class="subs-grid">
            <div>
              <table class="subs-table" aria-label="Suplentes local">
                <thead><tr><th>Suplentes</th></tr></thead>
                <tbody>${subsRows(localPlan.suplentes)}</tbody>
              </table>
            </div>
            <div>
              <table class="subs-table" aria-label="Suplentes visitante">
                <thead><tr><th>Suplentes</th></tr></thead>
                <tbody>${subsRows(visitantePlan.suplentes)}</tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="signatures">
          <div class="sig">
            <div class="sig-line"></div>
            <div class="sig-label">Firma local</div>
          </div>
          <div class="sig">
            <div class="sig-line"></div>
            <div class="sig-label">Firma visitante</div>
          </div>
        </div>
      </section>
    </div>
  `;
  return article;
}

function renderEmpty(message){
  grid.innerHTML = `<div class="empty">${escapeHtml(message)}</div>`;
}

function buildCompleteSheets(cruces, planillas, category){
  const index = buildPlanillaIndex(planillas, category);
  const complete = [];
  cruces.forEach((cruce) => {
    const localItem = findPlanilla(index, cruce.local);
    const visitItem = findPlanilla(index, cruce.visitante);
    if (!localItem || !visitItem) return;
    complete.push({
      category,
      localTeamName: cruce.local,
      visitanteTeamName: cruce.visitante,
      localPlan: localItem.planilla || localItem.plan || {},
      visitantePlan: visitItem.planilla || visitItem.plan || {},
      localDbTeam: localItem.team,
      visitanteDbTeam: visitItem.team
    });
  });
  return complete;
}

function renderSheets(sheets){
  grid.innerHTML = '';
  if (!sheets.length) {
    renderEmpty('Todavía no hay cruces completos para mostrar en esta categoría.');
    return;
  }
  sheets.forEach((item, index) => grid.appendChild(renderSheet(item, index)));
}

async function reload(){
  const category = state.category;
  const reloadId = ++state.reloadId;
  state.completeSheets = [];
  setStatus('warn', 'Buscando cruces y planillas...', 'Categoría: ' + categoryLabel(category));
  grid.innerHTML = '';

  try {
    const enabled = await checkCrucesEnabled(category);
    if (reloadId !== state.reloadId) return;
    if (!enabled && state.adminPreview) {
      await authorizeAdminPreview(category);
      if (reloadId !== state.reloadId) return;
    } else if (!enabled) {
      renderEmpty('Los cruces de ' + categoryLabel(category) + ' no están habilitados en este momento.');
      setStatus('warn', 'Cruces no habilitados', 'No se encontró habilitación activa.');
      return;
    }

    const { date, source, cruces } = await loadActiveCruces(category);
    if (reloadId !== state.reloadId) return;
    if (!cruces.length) {
      renderEmpty('No hay cruces registrados para la fecha activa de ' + categoryLabel(category) + '.');
      setStatus('warn', 'No hay cruces para la fecha activa', 'Fecha: ' + (date || 'sin fecha'));
      return;
    }
    const planillas = await loadPlanillas();
    if (reloadId !== state.reloadId) return;
    const completeSheets = buildCompleteSheets(cruces, planillas, category);

    state.completeSheets = completeSheets;

    renderSheets(completeSheets);

    const totalCruces = cruces.length;
    const totalCompletos = completeSheets.length;

    setStatus(
      totalCompletos ? 'ok' : 'warn',
      totalCompletos
        ? ((state.adminPreview && !enabled ? 'Vista previa administrativa: se encontraron ' : 'Se encontraron ') + totalCompletos + ' planilla' + (totalCompletos === 1 ? '' : 's') + ' completa' + (totalCompletos === 1 ? '' : 's'))
        : 'No hay cruces completos todavía',
      (source === 'llaves' ? 'Llaves de la edición activa' : 'Cruces de la edición activa') +
      ' · Fecha: ' + date +
      ' · Cruces detectados: ' + totalCruces +
      ' · Completos: ' + totalCompletos
    );
  } catch (error) {
    if (reloadId !== state.reloadId) return;
    console.error(error);
    renderEmpty(error?.message || 'No se pudieron cargar las planillas automáticas.');
    setStatus('error', 'Error al cargar', error?.message || 'Falló la consulta al backend.');
  }
}

function wireCategoryButtons(){
  document.querySelectorAll('[data-category]').forEach((button) => {
    button.addEventListener('click', async () => {
      const category = button.dataset.category;
      if (!category || state.category === category) return;
      state.category = category;
      document.querySelectorAll('[data-category]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.category === category);
      });
      await reload();
    });
  });
}

function wireToolbar(){
  $('#btnRefresh').addEventListener('click', reload);
  $('#btnPdfZip').addEventListener('click', () => exportAllSheets('pdf'));
  $('#btnJpgZip').addEventListener('click', () => exportAllSheets('jpg'));
}

document.addEventListener('DOMContentLoaded', async () => {
  const params = new URLSearchParams(window.location.search);
  const requestedCategory = String(params.get('category') || '').toLowerCase();
  state.adminPreview = params.get('adminPreview') === '1';
  if (CATEGORY_KEYS[requestedCategory]) state.category = requestedCategory;
  document.querySelectorAll('[data-category]').forEach((button) => {
    button.classList.toggle('active', button.dataset.category === state.category);
  });
  wireCategoryButtons();
  wireToolbar();
  await reload();
});


function slugify(value){
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function sheetFileName(item, ext){
  const left = slugify(item.localTeamName || 'local');
  const right = slugify(item.visitanteTeamName || 'visitante');
  const cat = slugify(item.category || state.category || 'categoria');
  return `planilla-${cat}-${left}-vs-${right}.${ext}`;
}

async function clonePageForCapture(pageEl){
  const clone = pageEl.cloneNode(true);
  clone.style.transform = 'none';
  clone.style.transformOrigin = 'top left';
  clone.style.width = '793.701px';
  clone.style.minHeight = '1122.52px';
  clone.style.position = 'fixed';
  clone.style.left = '-10000px';
  clone.style.top = '0';
  clone.style.zIndex = '-1';
  clone.style.margin = '0';
  clone.style.background = '#fff';
  clone.style.boxShadow = 'none';
  clone.style.border = '1px solid #000';
  document.body.appendChild(clone);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return clone;
}

async function renderSheetCanvas(sheetShell){
  const pageEl = sheetShell.querySelector('.sheet-page');
  if (!pageEl) throw new Error('No se encontró la planilla para exportar.');

  const clone = await clonePageForCapture(pageEl);
  try {
    const canvas = await html2canvas(clone, {
      backgroundColor: '#ffffff',
      scale: 2,
      useCORS: true,
      logging: false,
      width: 794,
      height: 1123,
      windowWidth: 794,
      windowHeight: 1123
    });
    return canvas;
  } finally {
    clone.remove();
  }
}

function downloadBlob(blob, filename){
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function exportSheetAsPdf(sheetShell, item){
  const canvas = await renderSheetCanvas(sheetShell);
  const imgData = canvas.toDataURL('image/png');
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  });
  pdf.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  pdf.save(sheetFileName(item, 'pdf'));
}

async function exportSheetAsJpg(sheetShell, item){
  const canvas = await renderSheetCanvas(sheetShell);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.96));
  if (!blob) throw new Error('No se pudo generar la imagen JPG.');
  downloadBlob(blob, sheetFileName(item, 'jpg'));
}

async function exportAllSheets(kind){
  const shells = Array.from(document.querySelectorAll('.sheet-shell'));
  if (!shells.length || !state.completeSheets.length) {
    setStatus('warn', 'No hay planillas para exportar', 'Primero cargá una categoría con cruces completos.');
    return;
  }

  const label = kind === 'pdf' ? 'PDFs' : 'JPGs';
  setStatus('warn', 'Preparando descargas...', `Generando ${state.completeSheets.length} archivo(s) ${label} individuales`);

  try {
    for (let i = 0; i < shells.length; i++) {
      const shell = shells[i];
      const item = state.completeSheets[i];
      if (kind === 'pdf') {
        await exportSheetAsPdf(shell, item);
      } else {
        await exportSheetAsJpg(shell, item);
      }
      await sleep(350);
    }

    setStatus('ok', `Descarga iniciada: ${label}`, `Se generaron ${shells.length} archivo(s) individuales.`);
  } catch (error) {
    console.error(error);
    setStatus('error', 'No se pudieron exportar las planillas', error?.message || 'Error al generar los archivos.');
  }
}
