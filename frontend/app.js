
const sessionKey = "lpi.session";

const $ = (sel, root = document) => root.querySelector(sel);


const btnAdminEquipos = $("#btnAdminEquipos");
const btnBanner = $("#btnBanner");
const btnSorteoAdmin = $("#btnSorteoAdmin");


function readSession() {
  try {
    return JSON.parse(localStorage.getItem(sessionKey) || "null");
  } catch {
    return null;
  }
}

function openLoginWindow() {
  const url = "./auth/login.html";
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
  const width = 460;
  const height = 760;
  const left = Math.max(0, Math.round((window.screen.width - width) / 2));
  const top = Math.max(0, Math.round((window.screen.height - height) / 2));


  if (isMobile) {
    window.location.href = url;
    return;
  }

  const popup = window.open(
    url,
    "lpi_login",
    `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
  );


  if (!popup || popup.closed || typeof popup.closed === "undefined") {
    window.location.href = url;
    return;
  }

  try {
    popup.focus();
  } catch {}
}

function bindLoginButton() {
  const btnIngresar = $("#btnIngresar");
  if (!btnIngresar) return;

  btnIngresar.addEventListener("click", (ev) => {
    ev.preventDefault();
    openLoginWindow();
  });
}

function wireIncomingAuthEvents() {
  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    const data = event.data || {};
    if (data.type === "lpi:auth-success") {
      const incomingSession = data.session;
      if (incomingSession?.token) {
        try {
          localStorage.setItem(sessionKey, JSON.stringify(incomingSession));
        } catch {}
      }
      renderSession(readSession() || incomingSession || null);
      window.dispatchEvent(new Event("login:success"));
    }
  });

  window.addEventListener("storage", (event) => {
    if (event.key === sessionKey) {
      renderSession(readSession());
    }
  });
}


document.addEventListener("DOMContentLoaded", () => {
  renderSession(readSession());
  wireIncomingAuthEvents();
});


function renderSession(sess) {
  const box = $("#sessionBox");
  const brandCta = $(".brand__cta");
  const defaultCta = "INGRESÁ PARA GESTIONAR TUS JUGADORES Y PRÓXIMOS ENCUENTROS";

  if (!box) return;

  if (!sess) {
    document.querySelector(".actions")?.classList.remove("actions--torneo");
    box.innerHTML = `
      <button id="btnIngresar" class="btn btn-primary">Ingresar</button>
    `;
    bindLoginButton();

    if (btnAdminEquipos) {
      btnAdminEquipos.classList.add("hidden");
      btnAdminEquipos.removeAttribute("href");
    }

    if (btnBanner) btnBanner.classList.add("hidden");
    if (btnSorteoAdmin) btnSorteoAdmin.classList.add("hidden");
    if (brandCta) brandCta.textContent = defaultCta;
    return;
  }

  box.innerHTML = `
    <button id="btnLogout" class="btn btn-ghost btn-sm">Cerrar sesión</button>
  `;

  const role = (sess.role || "").toLowerCase();
  document.querySelector(".actions")?.classList.toggle("actions--torneo", role === "torneo" || sess.category === "torneos");

  if (btnAdminEquipos) {
    btnAdminEquipos.classList.remove("btn-admin-salas");
    btnAdminEquipos.classList.remove("btn-admin-team");
    btnAdminEquipos.classList.remove("btn-admin-torneo");
  }

  if (role === "admin") {
    if (btnAdminEquipos) {
      btnAdminEquipos.textContent = "Administrar equipos";
      btnAdminEquipos.href = "./admin.html";
      btnAdminEquipos.classList.add("btn-admin-team");
      btnAdminEquipos.classList.remove("hidden");
    }

    if (btnBanner) btnBanner.classList.remove("hidden");
    if (btnSorteoAdmin) btnSorteoAdmin.classList.remove("hidden");
    if (brandCta) brandCta.textContent = "Hola, Admin!";
  } else if (role === "sala") {
    const slug = sess.slug || localStorage.getItem("lpi.lastSalaSlug") || "";
    const token = sess.token || "";

    if (btnAdminEquipos && slug) {
      const params = new URLSearchParams();
      params.set("sala", slug);
      if (token) params.set("token", token);

      btnAdminEquipos.textContent = "Administrar sala";
      btnAdminEquipos.href = `./salas/admin_salas.html?${params.toString()}`;
      btnAdminEquipos.classList.add("btn-admin-salas");
      btnAdminEquipos.classList.remove("hidden");
    } else if (btnAdminEquipos) {
      btnAdminEquipos.classList.add("hidden");
      btnAdminEquipos.removeAttribute("href");
    }

    if (btnBanner) btnBanner.classList.add("hidden");
    if (btnSorteoAdmin) btnSorteoAdmin.classList.add("hidden");
    if (brandCta) brandCta.textContent = `Hola, ${sess.displayName || "Sala"}!`;
  } else if (role === "torneo" || sess.category === "torneos") {
    if (btnAdminEquipos) {
      btnAdminEquipos.textContent = "Administrar torneo";
      btnAdminEquipos.href = window.LPI_AUTH.tournamentHome(sess);
      btnAdminEquipos.classList.add("btn-admin-torneo");
      btnAdminEquipos.classList.remove("hidden");
    }
    if (btnBanner) btnBanner.classList.add("hidden");
    if (btnSorteoAdmin) btnSorteoAdmin.classList.add("hidden");
    if (brandCta) brandCta.textContent = `Hola, ${sess.displayName || "Organizador"}!`;
  } else {
    const slug =
      sess.slug ||
      localStorage.getItem("teamSlug") ||
      sessionStorage.getItem("teamSlug");

    if (btnAdminEquipos && slug) {
      btnAdminEquipos.textContent = "Administrar equipo";
      btnAdminEquipos.href = `./templates/plantilla.html?team=${encodeURIComponent(slug)}`;
      btnAdminEquipos.classList.add("btn-admin-team");
      btnAdminEquipos.classList.remove("hidden");
    } else if (btnAdminEquipos) {
      btnAdminEquipos.classList.add("hidden");
      btnAdminEquipos.removeAttribute("href");
    }

    if (btnBanner) btnBanner.classList.add("hidden");
    if (btnSorteoAdmin) btnSorteoAdmin.classList.add("hidden");
    if (brandCta) brandCta.textContent = `Hola, ${sess.displayName || "Equipo"}!`;
  }

  wireSessionActions();
}

function wireSessionActions() {
  $("#btnLogout")?.addEventListener("click", async () => {
    if (window.LPI_AUTH?.logout) await window.LPI_AUTH.logout();
    else localStorage.removeItem(sessionKey);
    renderSession(null);
    window.dispatchEvent(new Event("logout:success"));
  });

  btnAdminEquipos?.addEventListener("click", (ev) => {
    const href = btnAdminEquipos.getAttribute("href");
    if (!href) return;

    ev.preventDefault();
    window.location.href = href;
  });
}
