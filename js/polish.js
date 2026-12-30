// Detalles de app nativa: botón atrás, transiciones, confirmaciones y estado de la nube.
import { icon } from './icons.js';

const $ = (id) => document.getElementById(id);
const modal = $('modal-backdrop');
const title = $('view-title');
const modalOpen = () => !modal.classList.contains('hidden');
const isDeep = () => modalOpen() || title.textContent !== 'Tablero' || Boolean($('confirm'));

// Botón "atrás": cierra lo abierto, luego vuelve al Tablero y al final sale
let armed = false;
let ignore = false;
function syncHistory() {
  if (isDeep() && !armed) { history.pushState({ deep: true }, ''); armed = true; }
  else if (!isDeep() && armed) { armed = false; ignore = true; history.back(); }
}
window.addEventListener('popstate', () => {
  if (ignore) { ignore = false; syncHistory(); return; }
  armed = false;
  if ($('confirm')) $('confirm').querySelector('[data-no]').click();
  else if (modalOpen()) $('btn-modal-close').click();
  else document.querySelector('#nav-bottom [data-route="dashboard"]').click();
  setTimeout(syncHistory);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if ($('confirm')) $('confirm').querySelector('[data-no]').click();
  else if (modalOpen()) $('btn-modal-close').click();
});

new MutationObserver(syncHistory).observe(modal, { attributes: true, attributeFilter: ['class'] });
let last = title.textContent;
new MutationObserver(() => {
  if (title.textContent !== last) {
    last = title.textContent;
    const view = $('view-container');
    view.classList.remove('view-in');
    void view.offsetWidth; // reinicia la animación
    view.classList.add('view-in');
    window.scrollTo(0, 0);
  }
  syncHistory();
}).observe(title, { childList: true, characterData: true, subtree: true });

export function askConfirm(message) {
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.id = 'confirm';
    box.className = 'confirm';
    box.innerHTML = `<div class="confirm__panel" role="alertdialog" aria-modal="true" aria-label="Confirmar">
      <p></p><div class="toolbar"><button type="button" class="btn btn--ghost" data-no>Cancelar</button>
      <button type="button" class="btn btn--primary" data-yes>Guardar</button></div></div>`;
    box.querySelector('p').textContent = message;
    const done = (answer) => { box.remove(); syncHistory(); resolve(answer); };
    box.querySelector('[data-no]').onclick = () => done(false);
    box.querySelector('[data-yes]').onclick = () => done(true);
    document.body.appendChild(box);
    syncHistory();
  });
}

// Nube: icono arriba en lugar de una barra fija
const cloud = $('btn-cloud');
const panel = $('sync-panel');
const status = $('sync-status');
cloud.innerHTML = icon('cloud', 18);
cloud.addEventListener('click', () => panel.classList.toggle('hidden'));
new MutationObserver(() => {
  const text = status.textContent;
  cloud.dataset.state = text === 'Sincronizado' ? 'ok' : 'warn';
  cloud.title = text;
  if (/permiso|No se sincronizó/.test(text)) panel.classList.remove('hidden');
}).observe(status, { childList: true, characterData: true, subtree: true });
