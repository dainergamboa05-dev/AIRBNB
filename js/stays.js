// Reservas: calendario, lista por mes y limpieza por salida
import { formatMoney, isActive, nightly, todayISO, parseMoneyToCents } from './domain.js';
import { getState, upsertRecord } from './state.js';
import { openModal, closeModal, showToast, esc } from './ui.js';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
let view = 'cal', month = todayISO().slice(0, 7), open = null;

const short = (d) => `${Number(d.slice(8))} ${MONTHS[d.slice(5, 7) - 1]}`;
const title = (m) => `${MONTHS[m.slice(5) - 1]} ${m.slice(0, 4)}`;
const stays = () => getState().incomes.filter(isActive);
const money = (c) => esc(formatMoney(c, getState().settings.currency || 'MXN'));
const nightsIn = (m) => stays().flatMap(nightly).filter((n) => n.date.startsWith(m));
const total = (m) => money(nightsIn(m).reduce((s, n) => s + n.amountCents, 0));
const cleaningOf = (i) => getState().cleanings.find((c) => isActive(c) && c.date === i.checkOut);
// Una limpieza por fecha de salida
const pending = () => [...new Map(stays().filter((i) => i.checkOut && i.checkOut <= todayISO() && !cleaningOf(i)).map((i) => [i.checkOut, i])).values()]
  .sort((a, b) => b.checkOut.localeCompare(a.checkOut));
const clean = (date, cost, skipped = false) => upsertRecord('cleanings', { date, imputedCostCents: skipped ? 0 : cost, skipped });

function row(i) {
  const c = cleaningOf(i), inD = i.checkIn || i.date, out = i.checkOut;
  const nights = out ? Math.round((Date.parse(out) - Date.parse(inD)) / 86400000) : 0;
  const guest = getState().guests.find((g) => g.id === i.guestId);
  const status = c ? (c.skipped ? ['', 'Sin limpieza'] : ['ok', 'Limpieza hecha']) : out && out <= todayISO() ? ['warn', 'Limpieza pendiente'] : ['', 'Próxima'];
  return `<div class="stay">
    <button type="button" class="stay__main" data-stay="open:${esc(i.id)}" aria-expanded="${open === i.id}">
      <span><strong>${short(inD)}${out ? ` – ${short(out)}` : ''}</strong><small>${esc(guest?.name || i.channel)}${nights ? ` · ${nights} ${nights === 1 ? 'noche' : 'noches'}` : ''}</small></span>
      <span><strong class="tabular">${money(i.amountCents)}</strong><small class="badge-soft ${status[0] ? `badge-soft--${status[0]}` : ''}">${status[1]}</small></span>
    </button>
    ${open === i.id ? `<div class="stay__more">
      <small>${esc(i.channel)}${i.notes ? ` · ${esc(i.notes)}` : ''}${out && inD.slice(0, 7) !== out.slice(0, 7) && !out.endsWith('-01') ? ' · se reparte entre dos meses' : ''}</small>
      <div class="toolbar">
        ${!c && out ? `<button type="button" class="btn btn--sm btn--primary" data-stay="clean:${esc(i.id)}">Limpieza hecha</button><button type="button" class="btn btn--sm btn--ghost" data-stay="skip:${esc(i.id)}">No se necesitó</button>` : ''}
        <button type="button" class="btn btn--sm btn--ghost" data-edit="incomes:${esc(i.id)}">Editar</button>
        <button type="button" class="btn btn--sm btn--ghost" data-delete="incomes:${esc(i.id)}">Eliminar</button>
      </div></div>` : ''}
  </div>`;
}

function calendar() {
  const [y, m] = month.split('-').map(Number);
  const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const list = stays().filter((i) => i.checkIn && i.checkOut);
  const half = (i, side, start, end) => i ? `<button type="button" class="cal__bar cal__bar--${side}${start ? ' is-start' : ''}${end ? ' is-end' : ''}${i.channel === 'Airbnb' ? '' : ' is-other'}${open === i.id ? ' is-open' : ''}" data-stay="open:${esc(i.id)}" aria-label="Reserva del ${short(i.checkIn)} al ${short(i.checkOut)}"></button>` : '';
  let cells = '<span></span>'.repeat(offset);
  for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
    const day = `${month}-${String(d).padStart(2, '0')}`;
    const leaving = list.find((i) => i.checkIn < day && day <= i.checkOut);
    const staying = list.find((i) => i.checkIn <= day && day < i.checkOut);
    cells += `<div class="cal__day${day === todayISO() ? ' is-today' : ''}"><span>${d}</span>${half(leaving, 'l', false, leaving?.checkOut === day)}${half(staying, 'r', staying?.checkIn === day, false)}</div>`;
  }
  const selected = list.find((i) => i.id === open);
  return `<article class="card">
      <div class="card__head"><button type="button" class="icon-btn" data-stay="move:-1" aria-label="Mes anterior">‹</button>
        <div class="cal__title"><strong>${title(month)}</strong><small>${total(month)} · ${new Set(nightsIn(month).map((n) => n.date)).size} noches</small></div>
        <button type="button" class="icon-btn" data-stay="move:1" aria-label="Mes siguiente">›</button></div>
      <div class="cal">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => `<small>${d}</small>`).join('')}${cells}</div>
    </article>
    ${selected ? `<article class="card">${row(selected)}</article>` : ''}`;
}

function list() {
  const groups = {};
  stays().sort((a, b) => (b.checkIn || b.date).localeCompare(a.checkIn || a.date)).forEach((i) => (groups[(i.checkIn || i.date).slice(0, 7)] ??= []).push(i));
  return Object.entries(groups).map(([m, items]) => `<article class="card"><div class="card__head"><h2 class="card__title">${title(m)}</h2><strong class="tabular">${total(m)}</strong></div><div>${items.map(row).join('')}</div></article>`).join('')
    || '<div class="empty-state">Aún no hay reservas.</div>';
}

export function renderStays() {
  const n = pending().length;
  document.getElementById('view-container').innerHTML = `
    <div class="toolbar">
      ${[['cal', 'Calendario'], ['list', 'Lista']].map(([id, text]) => `<button type="button" class="btn btn--sm ${view === id ? 'btn--primary' : 'btn--ghost'}" data-stay="view:${id}">${text}</button>`).join('')}
      <button type="button" class="btn btn--sm btn--ghost" data-open-modal="income">+ Reserva</button>
      ${n ? `<button type="button" class="btn btn--sm btn--ghost" data-stay="bulk:">Limpiezas pendientes (${n})</button>` : ''}
    </div>
    ${view === 'cal' ? calendar() : list()}`;
}

function bulk() {
  openModal({
    title: 'Limpiezas pendientes',
    bodyHtml: `<form class="stack">
      <div class="field"><label>Costo de cada una (MXN)</label><input name="cost" inputmode="decimal" value="${(getState().settings.baseCleaningCostCents / 100).toFixed(2)}" /></div>
      <small>Desmarca las que no quieras registrar ahora.</small>
      ${pending().map((i) => `<label class="toolbar"><input type="checkbox" name="d" value="${esc(i.checkOut)}" checked /> Salida ${short(i.checkOut)} ${i.checkOut.slice(0, 4)}</label>`).join('')}</form>`,
    footerHtml: '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">Registrar</button>',
    onSubmit: (fd) => {
      const dates = fd.getAll('d');
      dates.forEach((d) => clean(d, parseMoneyToCents(fd.get('cost'))));
      closeModal();
      showToast(`Limpiezas registradas: ${dates.length}`);
    }
  });
}

globalThis.document?.addEventListener?.('click', (e) => {
  const el = e.target.closest('[data-stay]');
  if (!el) return;
  const [act, arg] = el.dataset.stay.split(':');
  if (act === 'bulk') return bulk();
  const item = stays().find((i) => i.id === arg);
  if (act === 'clean') return clean(item.checkOut, getState().settings.baseCleaningCostCents);
  if (act === 'skip') return clean(item.checkOut, 0, true);
  if (act === 'view') view = arg;
  if (act === 'open') open = open === arg ? null : arg;
  if (act === 'move') {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + Number(arg), 1));
    month = d.toISOString().slice(0, 7);
    open = null;
  }
  renderStays();
});
