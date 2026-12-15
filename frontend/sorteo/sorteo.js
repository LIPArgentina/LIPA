(() => {
  'use strict';
  // Protege también una copia antigua del HTML que cargue este script nuevo.
  const oldForm = document.querySelector('#raffleForm');
  if (oldForm) {
    oldForm.addEventListener('submit', event => event.preventDefault());
    const closed = document.createElement('p');
    closed.textContent = 'La inscripción al sorteo ya cerró.';
    oldForm.replaceWith(closed);
  }

  const terms = document.querySelector('#termsDialog');
  document.querySelector('#termsButton').addEventListener('click', () => terms.showModal());
  document.querySelector('#closeTerms').addEventListener('click', () => terms.close());
  document.querySelector('#closeTermsTop').addEventListener('click', () => terms.close());
  terms.addEventListener('click', (event) => { if (event.target === terms) terms.close(); });
})();
