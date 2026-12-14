import { loadPodiumResult } from './podio_superliga.js?v=20261214-podios-validados-1';

function debounce(fn, wait = 100){
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

function equalizeTableWidths(){
  const wraps = Array.from(document.querySelectorAll('.table-wrap'));
  if (!wraps.length) return;
  wraps.forEach(w => w.style.width = '');
  if (window.innerWidth <= 980) return;
  const max = Math.max(...wraps.map(w => w.getBoundingClientRect().width));
  wraps.forEach(w => w.style.width = `${Math.ceil(max)}px`);
}

window.addEventListener('load', () => {
  equalizeTableWidths();
  window.addEventListener('resize', debounce(equalizeTableWidths, 120));
  const ro = new ResizeObserver(debounce(equalizeTableWidths, 60));
  document.querySelectorAll('.board').forEach(b => ro.observe(b));
});

let GROUPS = ['A', 'B'];
const cache = { ida: null, vuelta: null };
let selectedEdition = Number(new URLSearchParams(window.location.search).get('edition')) || 6;
let selectedKind = selectedEdition >= 6 ? 'vuelta' : 'ida';
let standingsSteps = [];
let selectedStandingsIndex = -1;
let podiumRefreshId = null;
let podiumRequestId = 0;

function normalizeName(s){
  return (s || '').toString().trim().replace(/\s+/g, ' ');
}

function formatDateDMY(val){
  if (val == null) return '';
  const s = String(val).trim();
  if (!s) return '';
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) {
    const [d,m,y] = s.split('/');
    return `${d.padStart(2,'0')}/${m.padStart(2,'0')}/${y}`;
  }
  const norm = s.replace(/[\.\/]/g,'-');
  let m = norm.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[3].padStart(2,'0')}/${m[2].padStart(2,'0')}/${m[1]}`;
  m = norm.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (m) return `${m[1].padStart(2,'0')}/${m[2].padStart(2,'0')}/${m[3]}`;
  const t = Date.parse(s);
  if (!Number.isNaN(t)){
    const d = new Date(t);
    return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
  }
  return s;
}

function buildDateKey(val){
  const s = String(val || '').trim();
  if (!s) return '';
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2,'0')}-${dmy[1].padStart(2,'0')}`;
  const t = Date.parse(s);
  if (!Number.isNaN(t)) {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }
  return s;
}

const API_BASE = (() => {
  const configured = (window.APP_CONFIG?.API_BASE_URL || '').replace(/\/+$/, '');
  if (configured) return configured + '/api';

  const host = String(window.location.hostname || '').toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  const isStaging = host.includes('staging');

  return (isLocal
    ? 'http://localhost:3000/api'
    : (isStaging
        ? 'https://liga-backend-staging.onrender.com/api'
        : 'https://liga-backend-tt82.onrender.com/api'));
})();

async function fetchFixture(kind){
  const apiUrl = `${API_BASE}/fixture?kind=${encodeURIComponent(kind)}&category=tercera&edition=${encodeURIComponent(selectedEdition)}`;

  try {
    const apiRes = await fetch(apiUrl, { cache: 'no-store' });

    if (apiRes.ok) {
      const apiData = await apiRes.json().catch(() => null);

      if (apiData?.ok && apiData?.data) {
        console.log('✔ API TERCERA');
        cache[kind] = apiData.data;
        return apiData.data;
      }
    }
    if (apiRes.status === 404 && selectedEdition === 6) {
      cache[kind] = { fechas: [] };
      return cache[kind];
    }
  } catch (err) {
    console.warn('fallback JSON', err);
  }

  if (selectedEdition !== 5) {
    cache[kind] = { fechas: [] };
    return cache[kind];
  }

  const file = kind === 'vuelta'
    ? '../fixture/fixture.vuelta.tercera.json'
    : '../fixture/fixture.ida.tercera.json';

  const res = await fetch(file, { cache: 'no-store' });
  const data = await res.json();
  cache[kind] = data;
  return data;
}

function clearFixtureCards(){
  document.querySelectorAll('section.card[data-group]').forEach(section => {
    Array.from(section.children).forEach((child, idx) => {
      if (idx === 0) return;
      child.remove();
    });
  });
}

function ensureFechaBlock(section, fechaIndex, fechaText, isAdjustmentBreak = false){
  const tpl = document.getElementById('tpl-fecha');
  const clone = document.importNode(tpl.content, true);
  clone.querySelector('.h2').textContent = isAdjustmentBreak
    ? 'FECHA LIBRE'
    : `${fechaIndex}ª FECHA`;

  const formattedDate = formatDateDMY(fechaText);
  clone.querySelector('.fecha-text').textContent = formattedDate;

  const encuentrosBtn = clone.querySelector('.encuentros-btn');
  if (encuentrosBtn && isAdjustmentBreak) {
    encuentrosBtn.remove();
  } else if (encuentrosBtn) {
    const params = new URLSearchParams({
      category: 'tercera',
      kind: selectedKind,
      edition: String(selectedEdition),
      date: buildDateKey(fechaText),
      fecha: String(fechaIndex)
    });
    encuentrosBtn.href = `../encuentros/encuentros.html?${params.toString()}`;
  }

  clone.querySelector('.rows').setAttribute('data-fecha', String(fechaIndex));
  section.appendChild(clone);
  return section.querySelector(`.rows[data-fecha="${fechaIndex}"]`);
}

function renderRowsStatic(rowsCont, equipos, originalDate = ''){
  rowsCont.innerHTML = '';
  const list = Array.isArray(equipos) ? equipos : [];
  const total = Math.floor(list.length / 2);

  for (let k = 0; k < total; k++){
    const iL = 2 * k;
    const iV = 2 * k + 1;
    const L = list[iL] || { equipo:'', puntos:'', puntosExtra:'' };
    const V = list[iV] || { equipo:'', puntos:'', puntosExtra:'' };

    const row = document.createElement('div');
    row.className = 'row';
    const reprogramadoPara = L?.reprogramadoPara || V?.reprogramadoPara || '';

    const extraL = document.createElement('div');
    extraL.className = 'score-badge extra-badge';
    extraL.textContent = L.puntosExtra ?? '';

    const puntL = document.createElement('div');
    puntL.className = 'score-badge';
    puntL.textContent = L.puntos ?? '';

    const selL = document.createElement('div');
    selL.className = 'team-name';
    selL.textContent = L.equipo || '';

    const vs = document.createElement('div');
    vs.className = 'vs';
    vs.textContent = 'VS';

    const selV = document.createElement('div');
    selV.className = 'team-name';
    selV.textContent = V.equipo || '';

    const puntV = document.createElement('div');
    puntV.className = 'score-badge';
    puntV.textContent = V.puntos ?? '';

    const extraV = document.createElement('div');
    extraV.className = 'score-badge extra-badge';
    extraV.textContent = V.puntosExtra ?? '';

    row.append(extraL, puntL, selL, vs, selV, puntV, extraV);
    if (reprogramadoPara) {
      const wrapper = document.createElement('div');
      wrapper.className = 'reprogrammed-match';
      const [year, month, day] = String(reprogramadoPara).slice(0, 10).split('-');
      const label = document.createElement('a');
      label.className = 'reprogrammed-match__label';
      label.textContent = `ENCUENTRO REPROGRAMADO PARA EL ${day}/${month}/${year}`;
      const params = new URLSearchParams({
        category: 'tercera',
        kind: selectedKind,
        edition: String(selectedEdition),
        date: String(reprogramadoPara).slice(0, 10),
        reprogramado: '1',
        originalDate: buildDateKey(originalDate),
        local: L?.equipo || '',
        visitante: V?.equipo || ''
      });
      label.href = `../encuentros/encuentros.html?${params.toString()}`;
      label.title = 'Abrir el encuentro reprogramado';
      wrapper.append(label, row);
      rowsCont.append(wrapper);
    } else {
      rowsCont.append(row);
    }
  }
}

function buildFixtureCard(group, fechaIndex, fechaText, equipos, isAdjustmentBreak = false){
  const section = document.createElement('section');
  section.className = `card${isAdjustmentBreak ? ' adjustment-break-card' : ''}`;
  section.setAttribute('data-group', group);
  section.setAttribute(
    'aria-label',
    isAdjustmentBreak
      ? `Fecha libre por reajuste - Grupo ${group}`
      : `Fixture ${fechaIndex}ª fecha - Grupo ${group}`
  );

  const h1 = document.createElement('h1');
  h1.className = 'h1';
  h1.textContent = `GRUPO ${group}`;
  section.appendChild(h1);

  const rowsCont = ensureFechaBlock(section, fechaIndex, fechaText, isAdjustmentBreak);
  if (isAdjustmentBreak) {
    rowsCont.classList.add('adjustment-break-static');
    rowsCont.innerHTML = '<div class="adjustment-break-message">FECHA LIBRE POR REAJUSTE</div>';
  } else {
    renderRowsStatic(rowsCont, equipos, fechaText);
  }
  return section;
}

function renderSelectedFixture(){
  const fx = cache[selectedKind];
  const grid = document.querySelector('.grid');
  if (!fx || !Array.isArray(fx.fechas) || !grid) return;

  grid.innerHTML = '';

  const playedRounds = Object.fromEntries(GROUPS.map(group => [group, 0]));
  fx.fechas.forEach((fechaObj, idx) => {
    const fechaText = fechaObj?.date || fechaObj?.fecha || '';

    GROUPS.forEach(group => {
      const tabla = (fechaObj?.tablas || []).find(
        t => String(t?.grupo || '').toUpperCase() === group
      );
      const isAdjustmentBreak = Boolean(tabla?.fechaLibrePorReajuste);
      if (!isAdjustmentBreak) playedRounds[group] += 1;
      const fechaIndex = isAdjustmentBreak ? idx + 1 : playedRounds[group];
      const card = buildFixtureCard(
        group,
        fechaIndex,
        fechaText,
        tabla?.equipos || [],
        isAdjustmentBreak
      );
      grid.appendChild(card);
    });
  });
}

function fixtureHasReprogrammedMatch(fixture){
  return (fixture?.fechas || []).some(fecha =>
    (fecha?.tablas || []).some(tabla =>
      (tabla?.equipos || []).some(equipo => Boolean(equipo?.reprogramadoPara))
    )
  );
}

window.addEventListener('pageshow', (event) => {
  // Al volver desde encuentros algunos navegadores restauran una copia parcial
  // del DOM. Si falta la marca especial, reconstruimos la vista desde el fixture.
  if (!event.persisted) return;
  window.setTimeout(async () => {
    let fixture = cache[selectedKind];
    if (!fixture) fixture = await fetchFixture(selectedKind).catch(() => null);
    if (fixtureHasReprogrammedMatch(fixture)) {
      renderSelectedFixture();
    }
  }, 50);
});


function collectStandingsEntries(feeds){
  const entries = [];
  (feeds || []).forEach(feed => {
    if (!feed) return;
    const kind = String(feed.kind || '').toLowerCase();
    (feed?.fechas || []).forEach((fecha, idx) => {
      entries.push({
        kind,
        fechaIndex: idx + 1,
        fecha
      });
    });
  });
  return entries;
}

function calcRowsFromEntries(entries){
  const puntos = Object.fromEntries(GROUPS.map(g => [g, Object.create(null)]));
  const triangulos = Object.fromEntries(GROUPS.map(g => [g, Object.create(null)]));
  const triangulosContra = Object.fromEntries(GROUPS.map(g => [g, Object.create(null)]));
  const ju = Object.fromEntries(GROUPS.map(g => [g, Object.create(null)]));

  (entries || []).forEach(entry => {
    const fecha = entry?.fecha;
    (fecha?.tablas || []).forEach(tabla => {
      const g = String(tabla?.grupo || '').toUpperCase();
      if (!GROUPS.includes(g)) return;

      const equipos = (tabla?.equipos || []).map(e => ({
        equipo: e?.equipo || '',
        puntos: parseInt(e?.puntos ?? 0, 10) || 0,
        puntosExtra: parseInt(e?.puntosExtra ?? 0, 10) || 0
      }));

      equipos.forEach(it => {
        const key = normalizeName(it.equipo);
        if (!key || key.toUpperCase() === 'WO') return;

        if (!puntos[g][key]) puntos[g][key] = { equipo: it.equipo, pts: 0 };
        puntos[g][key].pts += it.puntos;
        triangulos[g][key] = (triangulos[g][key] || 0) + it.puntosExtra;
      });

      for (let i = 0; i < equipos.length; i += 2){
        const A = equipos[i];
        const B = equipos[i + 1];
        if (!A || !B) continue;

        const aK = normalizeName(A.equipo);
        const bK = normalizeName(B.equipo);
        if (!aK || !bK) continue;
        if (aK.toUpperCase() === 'WO' || bK.toUpperCase() === 'WO') continue;

        triangulosContra[g][aK] = (triangulosContra[g][aK] || 0) + B.puntosExtra;
        triangulosContra[g][bK] = (triangulosContra[g][bK] || 0) + A.puntosExtra;

        if (A.puntos === 0 && B.puntos === 0 && A.puntosExtra === 0 && B.puntosExtra === 0) continue;

        ju[g][aK] = (ju[g][aK] || 0) + 1;
        ju[g][bK] = (ju[g][bK] || 0) + 1;
      }
    });
  });

  const result = {};
  GROUPS.forEach(g => {
    const maxRows = selectedEdition >= 6 ? (g === 'A' ? 7 : 6) : 4;
    result[g] = Object.values(puntos[g])
      .sort((a, b) =>
        (b.pts - a.pts) ||
        ((triangulos[g][normalizeName(b.equipo)] || 0) - (triangulos[g][normalizeName(a.equipo)] || 0)) ||
        ((triangulosContra[g][normalizeName(a.equipo)] || 0) - (triangulosContra[g][normalizeName(b.equipo)] || 0)) ||
        String(a.equipo).localeCompare(String(b.equipo))
      )
      .slice(0, maxRows)
      .map((r, i) => ({
        pos: i + 1,
        equipo: r.equipo,
        ju: (ju[g][normalizeName(r.equipo)] || ''),
        tr: (triangulos[g][normalizeName(r.equipo)] || 0),
        pts: r.pts
      }));
  });

  return result;
}

function buildStandingsSteps(){
  const idaEntries = collectStandingsEntries(cache.ida ? [{ ...cache.ida, kind: 'ida' }] : []);
  const vueltaEntries = collectStandingsEntries(cache.vuelta ? [{ ...cache.vuelta, kind: 'vuelta' }] : []);
  const ordered = [...idaEntries, ...vueltaEntries];

  standingsSteps = ordered.map((entry, idx) => ({
    index: idx,
    label: `Fecha ${entry.fechaIndex} ${entry.kind}`,
    result: calcRowsFromEntries(ordered.slice(0, idx + 1))
  }));

  standingsSteps.push({
    index: ordered.length,
    label: 'Tabla final',
    result: calcRowsFromEntries(ordered)
  });

  selectedStandingsIndex = standingsSteps.length ? standingsSteps.length - 1 : -1;
}

function fillBoard(boardEl, data){
  if (!boardEl) return;
  const rows = boardEl.querySelectorAll('.row[role="row"]');
  rows.forEach((row, i) => {
    const d = data[i] || { pos:'', equipo:'', ju:'', tr:'', pts:'' };
    const set = (name, value) => {
      const el = row.querySelector(`[data-field="${name}"]`);
      if (el) el.textContent = value ?? '';
    };
    set('pos', d.pos);
    set('team', d.equipo);
    set('ju', d.ju);
    set('tr', d.tr);
    set('pts', d.pts);
  });
}


function renderStandings(){
  if (!standingsSteps.length) return;
  const safeIndex = Math.max(0, Math.min(selectedStandingsIndex, standingsSteps.length - 1));
  selectedStandingsIndex = safeIndex;
  const step = standingsSteps[safeIndex];
  const result = step?.result || {};

  GROUPS.forEach(g => {
    fillBoard(document.querySelector(`[data-group-board="${g}"]`), result[g] || []);
  });

  syncStandingsControls();
  equalizeTableWidths();
}

function syncStandingsControls(){
  const select = document.getElementById('standingsStep');
  const prev = document.getElementById('standingsPrev');
  const next = document.getElementById('standingsNext');

  if (select){
    const currentValue = String(selectedStandingsIndex);
    if (select.value !== currentValue) select.value = currentValue;
  }

  if (prev) prev.disabled = selectedStandingsIndex <= 0;
  if (next) next.disabled = selectedStandingsIndex >= standingsSteps.length - 1;
}

function populateStandingsControls(){
  const select = document.getElementById('standingsStep');
  if (!select) return;

  select.innerHTML = '';
  standingsSteps.forEach((step, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = step.label;
    select.appendChild(opt);
  });

  syncStandingsControls();
}

function setStandingsStep(index){
  if (!standingsSteps.length) return;
  const safeIndex = Math.max(0, Math.min(Number(index) || 0, standingsSteps.length - 1));
  selectedStandingsIndex = safeIndex;
  renderStandings();
}

function setActive(kind){
  document.querySelectorAll('.pill-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-fixture') === kind);
  });
}

function fixtureHasDates(kind){
  return Array.isArray(cache[kind]?.fechas) && cache[kind].fechas.length > 0;
}

function selectAvailableFixture(){
  if (fixtureHasDates(selectedKind)) return;

  const fallbackKind = selectedKind === 'ida' ? 'vuelta' : 'ida';
  if (!fixtureHasDates(fallbackKind)) return;

  selectedKind = fallbackKind;
  try { localStorage.setItem('fixture_kind', selectedKind); } catch(_) {}
}

async function renderPodium(){
  const mount = document.getElementById('podioSuperligaMount');
  if (!mount) return;

  const requestId = ++podiumRequestId;
  const edition = selectedEdition;
  if (mount.dataset.edition !== String(edition)) {
    mount.hidden = true;
    mount.replaceChildren();
    mount.dataset.edition = String(edition);
  }

  const result = await loadPodiumResult('tercera', edition).catch(() => null);
  if (requestId !== podiumRequestId || edition !== selectedEdition) return;
  if (!result) {
    mount.hidden = true;
    mount.replaceChildren();
    return;
  }

  if (mount.querySelector('img')?.getAttribute('src') !== result.imageSrc) {
    const img = document.createElement('img');
    img.src = result.imageSrc;
    img.alt = result.imageAlt;
    mount.replaceChildren(img);
  }
  mount.hidden = false;
}

function startPodiumRefresh(){
  renderPodium();
  if (podiumRefreshId) clearInterval(podiumRefreshId);
  podiumRefreshId = setInterval(renderPodium, 30000);
}

async function switchFixture(kind){
  selectedKind = kind;
  try { localStorage.setItem('fixture_kind', kind); } catch(_) {}
  if (!cache[kind]) await fetchFixture(kind);
  renderSelectedFixture();
  setActive(kind);
}

function applyEditionLayout(){
  GROUPS = selectedEdition >= 6 ? ['A', 'B'] : ['A', 'B', 'C', 'D'];
  document.getElementById('tables')?.classList.toggle('two-group-layout', selectedEdition >= 6);
  document.getElementById('tables')?.classList.toggle('four-group-layout', selectedEdition < 6);
  document.querySelectorAll('[data-group-board]').forEach(board => {
    const group = board.getAttribute('data-group-board');
    const rowCount = selectedEdition >= 6 ? (group === 'A' ? 7 : 6) : 4;
    while (board.querySelectorAll('.row[role="row"]').length < rowCount) {
      const row = document.createElement('div');
      row.className = 'row';
      row.setAttribute('role', 'row');
      row.innerHTML = '<div class="square" data-field="pos"></div><div class="pill white" data-field="team"></div><div class="square" data-field="ju"></div><div class="square" data-field="tr"></div><div class="square" data-field="pts"></div>';
      board.appendChild(row);
    }
    Array.from(board.querySelectorAll('.row[role="row"]')).forEach((row, index) => {
      row.hidden = index >= rowCount;
      row.classList.toggle('edition-hidden-row', index >= rowCount);
      const team = row.querySelector('[data-field="team"]');
      if (!team) return;
      team.classList.remove('yellow', 'white');
      const classified = selectedEdition >= 6 ? index < 4 : index < 2;
      team.classList.add(classified ? 'yellow' : 'white');
    });
  });
  document.querySelectorAll('[data-group-board], section.card[data-group]').forEach(el => {
    const group = el.getAttribute('data-group-board') || el.getAttribute('data-group');
    const wrapper = el.matches('[data-group-board]') ? el.closest('.poster') : el;
    if (wrapper) wrapper.hidden = !GROUPS.includes(group);
  });
  document.querySelectorAll('.edition-option').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.edition) === selectedEdition);
  });
  const url = new URL(window.location.href);
  url.searchParams.set('edition', String(selectedEdition));
  window.history.replaceState({}, '', url);
}

async function switchEdition(edition){
  selectedEdition = Number(edition) || 6;
  cache.ida = null;
  cache.vuelta = null;
  applyEditionLayout();
  renderPodium();
  await Promise.all([fetchFixture('ida'), fetchFixture('vuelta')]);
  selectAvailableFixture();
  buildStandingsSteps();
  populateStandingsControls();
  renderStandings();
  renderSelectedFixture();
  setActive(selectedKind);
  window.dispatchEvent(new CustomEvent('tournament:edition-changed', { detail: { edition: selectedEdition } }));
}

async function init(){
  applyEditionLayout();
  selectedKind = selectedEdition >= 6 ? 'vuelta' : 'ida';
  try { localStorage.setItem('fixture_kind', selectedKind); } catch(_) {}
  document.querySelectorAll('.pill-btn[data-fixture]').forEach(btn => {
    btn.addEventListener('click', () => {
      const kind = btn.getAttribute('data-fixture') || 'ida';
      switchFixture(kind).catch(err => {
        console.error(err);
        alert(err.message || String(err));
      });
    });
  });
  document.querySelectorAll('.edition-option').forEach(btn => {
    btn.addEventListener('click', () => switchEdition(btn.dataset.edition).catch(err => {
      console.error(err);
      alert('No se pudo cambiar la edición.');
    }));
  });

  const select = document.getElementById('standingsStep');
  const prev = document.getElementById('standingsPrev');
  const next = document.getElementById('standingsNext');

  if (select){
    select.addEventListener('change', () => setStandingsStep(select.value));
  }
  if (prev){
    prev.addEventListener('click', () => setStandingsStep(selectedStandingsIndex - 1));
  }
  if (next){
    next.addEventListener('click', () => setStandingsStep(selectedStandingsIndex + 1));
  }

  startPodiumRefresh();
  try {
    await Promise.all([fetchFixture('ida'), fetchFixture('vuelta')]);
    selectAvailableFixture();
    buildStandingsSteps();
    populateStandingsControls();
    renderStandings();
    renderSelectedFixture();
    setActive(selectedKind);
  } catch (err) {
    console.error(err);
    alert('No se pudieron cargar los fixtures de tercera en formato JSON.');
  }
}

window.addEventListener('DOMContentLoaded', init);
