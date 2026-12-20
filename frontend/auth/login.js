import { apiFetch } from "../api.js";

const DATA_PATH = "../data";
const sessionKey = "lpi.session";

const categoryGrid = document.getElementById("categoryGrid");
const teamForm = document.getElementById("teamForm");
const salaForm = document.getElementById("salaForm");
const torneoForm = document.getElementById("torneoForm");
const adminForm = document.getElementById("adminForm");

const teamFormTitle = document.getElementById("teamFormTitle");
const userSelect = document.getElementById("userSelect");
const passwordInput = document.getElementById("passwordInput");
const togglePass = document.getElementById("togglePass");
const teamError = document.getElementById("teamError");

const salaSelect = document.getElementById("salaSelect");
const salaPass = document.getElementById("salaPass");
const toggleSalaPass = document.getElementById("toggleSalaPass");
const salaError = document.getElementById("salaError");
const torneoSelect = document.getElementById("torneoSelect");
const torneoPass = document.getElementById("torneoPass");
const toggleTorneoPass = document.getElementById("toggleTorneoPass");
const torneoError = document.getElementById("torneoError");

const adminPass = document.getElementById("adminPass");
const toggleAdminPass = document.getElementById("toggleAdminPass");
const adminError = document.getElementById("adminError");

const backFromTeam = document.getElementById("backFromTeam");
const backFromSala = document.getElementById("backFromSala");
const backFromTorneo = document.getElementById("backFromTorneo");
const backFromAdmin = document.getElementById("backFromAdmin");

let currentCategory = null;
let currentUsers = [];
let currentSalas = [];
let currentTorneos = [];

const BACKEND_URL = (window.APP_CONFIG?.API_BASE_URL || '').replace(/\/+$/, '');

function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function normalizeUsers(list) {
  return list
    .map((u) => {
      const username = u.username || u.name || u.team || "";
      const slug = (u.slug && u.slug.trim()) ? u.slug.trim() : slugify(username);
      const role = (u.role || "team").toLowerCase();
      return username ? { username, slug, role } : null;
    })
    .filter(Boolean)
    .filter((u) => u.role !== "admin" && u.username.toLowerCase() !== "admin" && u.slug.toLowerCase() !== "admin");
}

function normalizeSalas(list) {
  return list
    .map((s) => {
      const nombre = s.nombre || s.name || s.sala || s.username || "";
      const slug = (s.slug && String(s.slug).trim()) ? String(s.slug).trim() : slugify(nombre);
      const id = s.id || null;
      return nombre ? { id, nombre, slug } : null;
    })
    .filter(Boolean);
}

async function loadUsers(categoria) {
  try {
    const resp = await fetch(`${BACKEND_URL}/api/teams?division=${encodeURIComponent(categoria)}`, {
      cache: "no-store",
      credentials: "omit"
    });

    if (resp.ok) {
      const data = await resp.json();
      if (Array.isArray(data)) return normalizeUsers(data);
      if (Array.isArray(data?.teams)) return normalizeUsers(data.teams);
      if (Array.isArray(data?.users)) return normalizeUsers(data.users);
    }
  } catch (e) {
    console.debug("No se pudo leer equipos desde API:", e?.message || e);
  }

  try {
    const resp = await fetch(`${DATA_PATH}/usuarios.${categoria}.json`, { cache: "no-store" });
    if (resp.ok) {
      const data = await resp.json();
      if (Array.isArray(data)) return normalizeUsers(data);
      if (Array.isArray(data?.users)) return normalizeUsers(data.users);
    }
  } catch (e) {
    console.debug("No se pudo leer usuarios JSON:", e?.message || e);
  }

  const base = `${DATA_PATH}/usuarios.${categoria}.js`;
  delete window.LPI_USERS;

  try {
    await import(`${base}?v=${Date.now()}`);
    if (Array.isArray(window.LPI_USERS)) return normalizeUsers(window.LPI_USERS);
  } catch (e) {
    console.debug("ESM import falló:", e?.message || e);
  }

  try {
    const resp = await fetch(base, { cache: "no-store" });
    if (!resp.ok) throw new Error("fetch usuarios.*.js status " + resp.status);
    const code = await resp.text();
    const evalFn = new Function(code + "\nreturn window.LPI_USERS;");
    const arr = evalFn();
    if (Array.isArray(arr)) return normalizeUsers(arr);
  } catch (e) {
    console.error("Fallback fetch+eval falló:", e);
  }

  return [];
}

async function loadSalas() {
  try {
    const resp = await fetch(`${BACKEND_URL}/api/salas`, {
      cache: "no-store",
      credentials: "omit"
    });

    if (resp.ok) {
      const data = await resp.json();
      if (Array.isArray(data)) return normalizeSalas(data);
      if (Array.isArray(data?.salas)) return normalizeSalas(data.salas);
    }
  } catch (e) {
    console.debug("No se pudo leer salas desde API:", e?.message || e);
  }

  return [];
}

async function loadTorneos() {
  try {
    const resp = await fetch(`${BACKEND_URL}/api/torneo-organizadores`, { cache: "no-store", credentials: "omit" });
    const data = await resp.json().catch(() => ({}));
    const rows = Array.isArray(data?.organizadores) ? data.organizadores : [];
    return rows.map(item => ({
      id: item.id,
      nombre: item.nombre_promocional || item.nombrePromocional || '',
      slug: item.slug || slugify(item.nombre_promocional || item.nombrePromocional || '')
    })).filter(item => item.nombre && item.slug);
  } catch (e) {
    console.debug('No se pudieron leer organizadores:', e?.message || e);
    return [];
  }
}

function showCategoryGrid() {
  categoryGrid.classList.remove("hidden");
  teamForm.classList.add("hidden");
  salaForm.classList.add("hidden");
  torneoForm.classList.add("hidden");
  adminForm.classList.add("hidden");
  teamError.classList.add("hidden");
  salaError.classList.add("hidden");
  torneoError.classList.add("hidden");
  adminError.classList.add("hidden");
  passwordInput.value = "";
  salaPass.value = "";
  torneoPass.value = "";
  adminPass.value = "";
}

async function openTorneos() {
  currentCategory = 'torneos';
  currentTorneos = await loadTorneos();
  currentTorneos.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  torneoSelect.innerHTML = '';
  for (const item of currentTorneos) {
    const option = document.createElement('option');
    option.value = item.slug;
    option.textContent = item.nombre;
    option.dataset.id = String(item.id || '');
    torneoSelect.appendChild(option);
  }
  const last = localStorage.getItem('lpi.lastTorneoSlug');
  if (last && currentTorneos.some(item => item.slug === last)) torneoSelect.value = last;
  torneoError.classList.add('hidden');
  torneoPass.value = '';
  toggleTorneoPass.checked = false;
  torneoPass.type = 'password';
  categoryGrid.classList.add('hidden');
  teamForm.classList.add('hidden');
  salaForm.classList.add('hidden');
  adminForm.classList.add('hidden');
  torneoForm.classList.remove('hidden');
  if (!currentTorneos.length) {
    torneoError.textContent = 'No hay organizadores habilitados';
    torneoError.classList.remove('hidden');
  }
}

async function openTeamCategory(category) {
  currentCategory = category;
  currentUsers = await loadUsers(category);
  currentUsers.sort((a, b) => (a.username || a.name).localeCompare((b.username || b.name), "es"));

  userSelect.innerHTML = "";

  for (const u of currentUsers) {
    const opt = document.createElement("option");
    opt.value = u.slug;
    opt.textContent = u.username;
    userSelect.appendChild(opt);
  }

  const lastCategory = localStorage.getItem("lpi.lastCategory");
  const lastTeamSlug = localStorage.getItem("lpi.lastTeamSlug");

  if (lastCategory === category && lastTeamSlug) {
    const exists = currentUsers.some((u) => u.slug === lastTeamSlug);
    if (exists) userSelect.value = lastTeamSlug;
  }

  teamFormTitle.textContent = `Ingreso: ${capitalize(category)}`;
  teamError.classList.add("hidden");
  passwordInput.value = "";
  togglePass.checked = false;
  passwordInput.type = "password";

  categoryGrid.classList.add("hidden");
  salaForm.classList.add("hidden");
  torneoForm.classList.add("hidden");
  adminForm.classList.add("hidden");
  teamForm.classList.remove("hidden");
}

async function openSalas() {
  currentCategory = "salas";
  currentSalas = await loadSalas();
  currentSalas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  salaSelect.innerHTML = "";

  for (const sala of currentSalas) {
    const opt = document.createElement("option");
    opt.value = sala.slug;
    opt.textContent = sala.nombre;
    if (sala.id) opt.dataset.id = String(sala.id);
    salaSelect.appendChild(opt);
  }

  const lastSalaSlug = localStorage.getItem("lpi.lastSalaSlug");
  if (lastSalaSlug) {
    const exists = currentSalas.some((s) => s.slug === lastSalaSlug);
    if (exists) salaSelect.value = lastSalaSlug;
  }

  salaError.classList.add("hidden");
  salaPass.value = "";
  toggleSalaPass.checked = false;
  salaPass.type = "password";

  categoryGrid.classList.add("hidden");
  teamForm.classList.add("hidden");
  torneoForm.classList.add("hidden");
  adminForm.classList.add("hidden");
  salaForm.classList.remove("hidden");

  if (!currentSalas.length) {
    salaError.textContent = "No hay salas cargadas";
    salaError.classList.remove("hidden");
  }
}

function openAdmin() {
  adminError.classList.add("hidden");
  adminPass.value = "";
  toggleAdminPass.checked = false;
  adminPass.type = "password";

  categoryGrid.classList.add("hidden");
  teamForm.classList.add("hidden");
  salaForm.classList.add("hidden");
  torneoForm.classList.add("hidden");
  adminForm.classList.remove("hidden");
}

function establishSession({ role, displayName, slug, category, token, refreshToken, sessionExpiresAt, salaId, torneoOrganizadorId }) {
  const sess = {
    role,
    displayName,
    slug,
    category,
    token,
    refreshToken: refreshToken || '',
    sessionExpiresAt: sessionExpiresAt || '',
    salaId: salaId || null,
    torneoOrganizadorId: torneoOrganizadorId || null,
    ts: Date.now()
  };
  localStorage.setItem(sessionKey, JSON.stringify(sess));

  if (role === "sala" && slug) localStorage.setItem("lpi.lastSalaSlug", slug);
  else if (slug) localStorage.setItem("lpi.lastTeamSlug", slug);
  if (category) localStorage.setItem("lpi.lastCategory", category);

  return sess;
}

function redirectAfterLogin(sess) {
  const params = new URLSearchParams(window.location.search);
  let returnPath = params.get('return') || '';
  if (!returnPath) {
    try { returnPath = sessionStorage.getItem('lpi.auth.returnUrl') || ''; } catch (_) {}
  }
  if (returnPath.startsWith('/') && !returnPath.startsWith('//') && !/\/auth\/login\.html/i.test(returnPath)) {
    try { sessionStorage.removeItem('lpi.auth.returnUrl'); } catch (_) {}
    window.location.href = returnPath;
    return;
  }

  const role = (sess?.role || "").toLowerCase();
  const slug = sess?.slug;
  const token = sess?.token || "";

  if (role === "admin") {
    window.location.href = "../admin.html";
    return;
  }

  if (role === "sala") {
    const params = new URLSearchParams();
    if (slug) params.set("sala", slug);
    if (token) params.set("token", token);
    window.location.href = `../salas/admin_salas.html${params.toString() ? "?" + params.toString() : ""}`;
    return;
  }

  if (role === 'torneo') {
    window.location.href = window.LPI_AUTH.tournamentHome(sess);
    return;
  }

  if (slug) {
    window.location.href = `../templates/plantilla.html?team=${encodeURIComponent(slug)}`;
    return;
  }

  window.location.href = "../index.html";
}

function notifyParent(sess) {
  try {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage({ type: "lpi:auth-success", session: sess }, window.location.origin);
      return true;
    }
  } catch (e) {
    console.warn("No se pudo avisar a la ventana principal:", e);
  }
  return false;
}

function finishLogin(sess) {
  const hasParent = notifyParent(sess);
  if (hasParent) {
    setTimeout(() => {
      try { window.close(); } catch {}
      setTimeout(() => redirectAfterLogin(sess), 300);
    }, 120);
    return;
  }
  redirectAfterLogin(sess);
}

async function submitTeamLogin(ev) {
  ev.preventDefault();

  const selectedSlug = userSelect.value;
  const selectedUser = currentUsers.find((u) => u.slug === selectedSlug);

  if (!selectedUser) {
    teamError.textContent = "Seleccioná un usuario válido";
    teamError.classList.remove("hidden");
    return;
  }

  try {
    const res = await apiFetch("/api/team/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug: selectedSlug, password: passwordInput.value })
    });

    if (!res.ok) {
      teamError.textContent = "Usuario o contraseña incorrecta";
      teamError.classList.remove("hidden");
      return;
    }

    const data = await res.json().catch(() => ({}));
    teamError.classList.add("hidden");

    const sess = establishSession({
      role: selectedUser.role ?? "user",
      displayName: selectedUser.username,
      slug: selectedUser.slug,
      category: currentCategory,
      token: data.token || "",
      refreshToken: data.refreshToken || "",
      sessionExpiresAt: data.sessionExpiresAt || ""
    });

    finishLogin(sess);
  } catch {
    teamError.textContent = "No se pudo iniciar sesión";
    teamError.classList.remove("hidden");
  }
}

async function submitSalaLogin(ev) {
  ev.preventDefault();

  const selectedSlug = salaSelect.value;
  const selectedSala = currentSalas.find((s) => s.slug === selectedSlug);

  if (!selectedSala) {
    salaError.textContent = "Seleccioná una sala válida";
    salaError.classList.remove("hidden");
    return;
  }

  try {
    const res = await apiFetch("/api/sala/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: selectedSala.slug,
        salaId: selectedSala.id,
        password: salaPass.value
      })
    });

    if (!res.ok) {
      salaError.textContent = "Sala o contraseña incorrecta";
      salaError.classList.remove("hidden");
      return;
    }

    const data = await res.json().catch(() => ({}));
    salaError.classList.add("hidden");

    const sess = establishSession({
      role: "sala",
      displayName: data.displayName || selectedSala.nombre,
      slug: data.slug || selectedSala.slug,
      salaId: data.salaId || selectedSala.id || null,
      category: "salas",
      token: data.token || "",
      refreshToken: data.refreshToken || "",
      sessionExpiresAt: data.sessionExpiresAt || ""
    });

    finishLogin(sess);
  } catch {
    salaError.textContent = "No se pudo iniciar sesión";
    salaError.classList.remove("hidden");
  }
}

async function submitTorneoLogin(ev) {
  ev.preventDefault();
  const selected = currentTorneos.find(item => item.slug === torneoSelect.value);
  if (!selected) {
    torneoError.textContent = 'Seleccioná un organizador válido';
    torneoError.classList.remove('hidden');
    return;
  }
  try {
    const res = await apiFetch('/api/torneo-organizador/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: selected.id, slug: selected.slug, password: torneoPass.value })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      torneoError.textContent = data.error || data.msg || 'Organizador o contraseña incorrecta';
      torneoError.classList.remove('hidden');
      return;
    }
    localStorage.setItem('lpi.lastTorneoSlug', data.slug || selected.slug);
    const sess = establishSession({
      role: 'torneo', displayName: data.displayName || selected.nombre,
      slug: data.slug || selected.slug, category: 'torneos', token: data.token || '',
      refreshToken: data.refreshToken || '', sessionExpiresAt: data.sessionExpiresAt || '',
      torneoOrganizadorId: data.torneoOrganizadorId
    });
    sess.mustChangePassword = Boolean(data.mustChangePassword);
    localStorage.setItem(sessionKey, JSON.stringify(sess));
    finishLogin(sess);
  } catch {
    torneoError.textContent = 'No se pudo iniciar sesión';
    torneoError.classList.remove('hidden');
  }
}

async function submitAdminLogin(ev) {
  ev.preventDefault();

  try {
    const res = await apiFetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: adminPass.value })
    });

    if (!res.ok) {
      adminError.textContent = "Contraseña incorrecta";
      adminError.classList.remove("hidden");
      return;
    }

    const data = await res.json().catch(() => ({}));
    adminError.classList.add("hidden");

    const sess = establishSession({
      role: "admin",
      displayName: "Admin",
      slug: null,
      category: "admin",
      token: data.token || "",
      refreshToken: data.refreshToken || "",
      sessionExpiresAt: data.sessionExpiresAt || ""
    });

    finishLogin(sess);
  } catch {
    adminError.textContent = "No se pudo iniciar sesión";
    adminError.classList.remove("hidden");
  }
}

function capitalize(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

categoryGrid.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-category]");
  if (!btn) return;

  const category = btn.dataset.category;
  if (category === "admin") {
    openAdmin();
    return;
  }

  if (category === "salas") {
    await openSalas();
    return;
  }
  if (category === 'torneos') {
    await openTorneos();
    return;
  }

  await openTeamCategory(category);
});

teamForm.addEventListener("submit", submitTeamLogin);
salaForm.addEventListener("submit", submitSalaLogin);
torneoForm.addEventListener('submit', submitTorneoLogin);
adminForm.addEventListener("submit", submitAdminLogin);

if (new URLSearchParams(window.location.search).get('reason') === 'expired') {
  const notice = document.getElementById('sessionNotice');
  if (notice) notice.hidden = false;
}

togglePass.addEventListener("change", () => {
  passwordInput.type = togglePass.checked ? "text" : "password";
});

toggleSalaPass.addEventListener("change", () => {
  salaPass.type = toggleSalaPass.checked ? "text" : "password";
});
toggleTorneoPass.addEventListener('change', () => {
  torneoPass.type = toggleTorneoPass.checked ? 'text' : 'password';
});

toggleAdminPass.addEventListener("change", () => {
  adminPass.type = toggleAdminPass.checked ? "text" : "password";
});

backFromTeam.addEventListener("click", showCategoryGrid);
backFromSala.addEventListener("click", showCategoryGrid);
backFromTorneo.addEventListener('click', showCategoryGrid);
backFromAdmin.addEventListener("click", showCategoryGrid);

document.addEventListener("DOMContentLoaded", showCategoryGrid);
