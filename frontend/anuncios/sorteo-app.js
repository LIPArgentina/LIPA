(() => {
  const button = document.getElementById('copyPlayLink');
  const status = document.getElementById('playLinkStatus');
  const details = document.getElementById('playLinkDetails');
  const input = document.getElementById('playLink');
  if (!button || !status || !details || !input) return;

  button.addEventListener('click', async () => {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(input.value);
        copied = true;
      }
    } catch (_) {
      // Some Android WebViews do not expose clipboard writes.
    }

    if (!copied) {
      details.open = true;
      input.focus();
      input.select();
      try { copied = document.execCommand('copy'); } catch (_) {}
    }

    status.textContent = copied
      ? 'Enlace copiado. Abrí Chrome y pegalo en la barra de direcciones.'
      : 'Mantené presionado el enlace, elegí Copiar y pegalo en Chrome.';
  });
  button.hidden = false;
})();
