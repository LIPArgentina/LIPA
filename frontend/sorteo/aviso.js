(() => {
  'use strict';
  const CHANNEL = 'https://www.youtube.com/@lipa-arg';
  const DRAW_DAY_START = Date.parse('2026-12-15T00:00:00-03:00');
  const DRAW_DAY_END = Date.parse('2026-12-16T00:00:00-03:00');

  function recordingUrl(value) {
    try {
      const url = new URL(String(value || '').trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
      const parts = url.pathname.split('/').filter(Boolean);
      const code = url.hostname === 'youtu.be' && parts.length === 1 ? parts[0]
        : ['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname)
          ? (url.pathname === '/watch' ? url.searchParams.get('v') : parts.length === 2 && parts[0] === 'live' ? parts[1] : '')
          : '';
      return /^[\w-]{11}$/.test(code || '') ? `https://www.youtube.com/watch?v=${code}` : '';
    } catch { return ''; }
  }

  function el(tag, css, text) {
    const node = document.createElement(tag);
    if (css) node.className = css;
    if (text) node.textContent = text;
    return node;
  }

  function render(mount, state) {
    const winner = state.mode === 'winner';
    const finished = state.mode === 'finished';
    const video = winner ? recordingUrl(state.videoUrl) : '';
    if (winner && (typeof state.nombre !== 'string' || !state.nombre.trim() || !/^\d{3}$/.test(state.dniFinal) || !video)) return false;

    const now = Date.now();
    const today = now >= DRAW_DAY_START && now < DRAW_DAY_END;
    const heading = winner ? `¡Felicitaciones a ${state.nombre}, DNI terminado en ${state.dniFinal}, ganador del sorteo del taco de salto y apertura de LIPA!`
      : finished ? 'Sorteo finalizado'
        : today ? 'Hoy, alrededor de las 20:00 — Sorteo en vivo'
          : now < DRAW_DAY_START ? 'Martes 15 de diciembre, alrededor de las 20:00 — Sorteo en vivo' : 'Sorteo LIPA — 15 de diciembre';
    const signature = JSON.stringify([state.mode, heading, video]);
    if (mount.dataset.raffleVersion === signature) return true;
    mount.dataset.raffleVersion = signature;

    const card = el('article', `raffle-promo${winner ? ' raffle-promo--winner' : ''}`);
    const visual = el('div', 'raffle-promo__visual');
    const prize = el('img', 'raffle-promo__prize');
    prize.src = winner ? '/sorteo/assets/beast-02.webp' : '/sorteo/assets/beast-05.webp';
    prize.alt = winner ? 'Dos piezas del taco Little Monster BEAST cruzadas' : 'Las tres piezas del taco Little Monster BEAST';
    prize.width = prize.height = 800;
    visual.append(prize);
    const copy = el('div', 'raffle-promo__copy');
    const logo = el('img', 'raffle-promo__logo');
    logo.src = '/logo_liga.png';
    logo.alt = 'Escudo de LIPA';
    const title = el('h2', 'raffle-promo__title', winner ? '' : heading);
    if (winner) {
      title.append('¡Felicitaciones a ', el('strong', '', state.nombre), `, DNI terminado en ${state.dniFinal}, ganador del sorteo del taco de salto y apertura de LIPA!`);
    }
    copy.append(logo, el('p', 'raffle-promo__kicker', winner ? 'Ganador del sorteo' : 'Sorteo LIPA'), title);
    if (winner) {
      copy.append(el('p', 'raffle-promo__contact', 'Para coordinar el retiro del premio, comunicate con Javier al 11 5161-0569.'));
    } else {
      copy.append(el('p', 'raffle-promo__contact', 'Inscripciones cerradas · Little Monster BEAST'));
    }
    if (!finished && mount.dataset.raffleAppNotice !== undefined) {
      const hint = el('p', 'raffle-promo__contact', winner
        ? 'Cerrá este aviso y entrá a SORTEO LIPA para ver la grabación en YouTube.'
        : 'Cerrá este aviso y entrá a SORTEO LIPA para abrir el canal en YouTube.');
      copy.append(hint);
    } else if (!finished) {
      const action = el('a', 'raffle-promo__action', winner ? 'Ver la grabación en YouTube' : 'Ir al canal de LIPA en YouTube');
      action.href = winner ? video : CHANNEL;
      // En la pantalla normal de la app, el WebView delega el enlace HTTPS a Android.
      action.target = window.AndroidBridge ? '_self' : '_blank';
      action.rel = 'noopener noreferrer';
      copy.append(action);
    }
    card.append(visual, copy);
    mount.replaceChildren(card);
    return true;
  }

  function connect(mount, { onReady } = {}) {
    const API_BASE = String(window.APP_CONFIG?.API_BASE_URL || '').replace(/\/+$/, '');
    let active = true;
    let running = false;
    let initialized = false;
    async function refresh() {
      if (!active || running || document.hidden) return;
      running = true;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      try {
        const response = await fetch(`${API_BASE}/api/sorteo/aviso`, { cache: 'no-store', credentials: 'omit', signal: controller.signal });
        const data = await response.json();
        if (!response.ok || !data.ok || !['live', 'winner', 'finished'].includes(data.mode)) throw new Error('Aviso no disponible');
        if (!active) return;
        if (render(mount, data) && !initialized) {
          initialized = true;
          onReady?.(data);
        }
      } catch {
        // Si la API falla, no se reemplaza un resultado ya mostrado por el aviso del vivo.
        if (active && !initialized && !mount.firstElementChild) render(mount, { mode: 'live' });
      } finally { clearTimeout(timeout); running = false; }
    }
    refresh();
    const timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }

  window.LipaSorteoAviso = { render, connect, recordingUrl };
  document.querySelectorAll('[data-raffle-notice]').forEach(mount => connect(mount));
})();
