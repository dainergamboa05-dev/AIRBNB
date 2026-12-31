// Fondo: cosas que se desgastan y amenidades por reserva
import { formatMoney, parseMoneyToCents, todayISO, isActive, fundSpends, reserveSummary } from './domain.js';
import { getState, upsertRecord, updateSettings } from './state.js';
import { openModal, closeModal, showToast, esc } from './ui.js';

const money = (c) => esc(formatMoney(c, getState().settings.currency || 'MXN'));
const field = (label, name, value = '', type = 'text') => `<div class="field"><label>${label}</label><input name="${name}" type="${type}" ${type === 'number' ? 'min="0" step="0.5"' : ''} required value="${esc(value)}" /></div>`;
const footer = '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">Guardar</button>';
const form = (title, html, onSubmit) => openModal({ title, bodyHtml: `<form class="form-grid">${html}</form>`, footerHtml: footer, onSubmit });
const openGroups = new Set();
const total = (list) => list.reduce((s, x) => s + x.cents, 0);
const firstRate = () => (getState().settings.amenities || []).map((r) => r.from).sort()[0];
const groupKey = (r) => r.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
const amenity = () => [...(getState().settings.amenities || [])].sort((a, b) => a.from.localeCompare(b.from)).at(-1);

export function itemModal(item) {
  const current = item ? reserveSummary(getState()).items.find((x) => x.id === item.id) : null;
  const since = current?.since || todayISO();
  form(item ? 'Editar cosa' : 'Nueva cosa', field('Tipo (ej. Aire acondicionado)', 'name', item?.name)
    + `<div class="field"><label>Detalle (opcional: sala, azul…)</label><input name="detail" value="${esc(item?.detail || '')}" /></div>`
    + (item ? '' : '<div class="field"><label>Cantidad</label><input name="qty" type="number" min="1" max="50" step="1" value="1" required /></div>') + field('Costo (MXN)', 'cost', item ? item.amountCents / 100 : '')
    + field('Vida útil total (años)', 'life', item?.everyYears, 'number') + field(current?.changed ? 'Último cambio (se edita en Gastos)' : 'Desde cuándo la tienes', 'since', since, 'date'), (fd) => {
    const amountCents = parseMoneyToCents(fd.get('cost'));
    const everyYears = Number(fd.get('life'));
    if (!amountCents || !everyYears) return showToast('Revisa el costo y la vida útil.');
    const data = { id: item?.id, name: String(fd.get('name')).trim(), detail: String(fd.get('detail') || '').trim(), amountCents, everyYears, startDate: item?.startDate || todayISO() };
    if (fd.get('since') > todayISO()) return showToast('La fecha no puede ser futura.');
    if (!item || fd.get('since') !== since) data.boughtDate = fd.get('since');
    if (item && (amountCents !== item.amountCents || everyYears !== item.everyYears)) {
      const from = todayISO().slice(0, 7);
      const old = item.history || [{ from: item.startDate.slice(0, 7), amountCents: item.amountCents, everyYears: item.everyYears }];
      data.history = [...old.filter((h) => h.from < from), { from, amountCents, everyYears }];
    }
    openGroups.add(groupKey(data));
    for (let n = item ? 1 : Math.min(50, Number(fd.get('qty')) || 1); n > 0; n--) upsertRecord('reserves', { ...data });
    closeModal();
    showToast('Guardado.');
  });
}

export function renderFund(container) {
  const state = getState();
  const f = reserveSummary(state);
  const moves = [...fundSpends(state), ...state.replacements.filter((x) => isActive(x) && x.adjust).map((x) => ({ ...x, col: 'replacements' }))].sort((a, b) => b.date.localeCompare(a.date));
  const small = (attr, text) => `<button type="button" class="btn btn--sm btn--ghost" ${attr}>${text}</button>`;
  container.innerHTML = `
    <article class="card">
      <div class="sum"><span>Tienes</span><strong class="kpi__value">${money(f.balance)}</strong></div>
      <div class="sum sum--line"><span>Gastado</span><strong>${money(f.spent)}</strong></div>
      <div class="sum"><span>Desgaste</span><strong>${money(f.saved)}</strong></div>
      <div class="sum"><span>${f.balance - f.saved < 0 ? 'Te falta' : 'Colchón'}</span><strong>${money(f.balance - f.saved)}</strong></div>
      <small class="row-item__meta">Se apartan ${money(f.monthly)} al mes, más las amenidades de cada reserva.</small>
      <div class="toolbar">${small('data-open-modal="balance"', 'Ajustar saldo')}</div>
    </article>
    <article class="card">
      <div class="card__head"><h2 class="card__title">Amenidades</h2><button type="button" class="btn btn--sm btn--primary" data-fund="amenity">${amenity() ? 'Cambiar costo' : 'Poner costo'}</button></div>
      <div class="sum"><span>Costo por reserva</span><strong>${money(amenity()?.cents || 0)}</strong></div>
      <div class="sum"><span>Este mes (${f.amenMonth.length} ${f.amenMonth.length === 1 ? 'reserva' : 'reservas'})</span><strong>${money(total(f.amenMonth))}</strong></div>
      <div class="sum"><span>Acumulado (${f.amen.length} ${f.amen.length === 1 ? 'reserva' : 'reservas'})</span><strong>${money(total(f.amen))}</strong></div>
      <div class="sum"><span>Comprado con el Fondo</span><strong>${money(total(fundSpends(state).filter((x) => x.reserveId === 'amen').map((x) => ({ cents: x.amountCents }))))}</strong></div>
      <small class="row-item__meta">${amenity() ? `Cuenta cada reserva (no las noches) con entrada desde ${esc(firstRate())} y hasta hoy.` : 'Pon el costo para que cada reserva lo sume al Fondo.'}</small>
    </article>
    <article class="card">
      <div class="card__head"><h2 class="card__title">Mis cosas</h2><button type="button" class="btn btn--sm btn--primary" data-open-modal="reserve">Agregar</button></div>
      <div>${Object.entries(f.items.reduce((g, r) => ((g[groupKey(r)] ??= []).push(r), g), {})).sort(([a], [b]) => a.localeCompare(b, 'es')).map(([key, units]) => `<details class="group" data-group="${esc(key)}" ${openGroups.has(key) ? 'open' : ''}>
        <summary><div class="sum"><strong>${esc(units[0].name)}${units.length > 1 ? ` (${units.length})` : ''}</strong><span>${money(units.reduce((s, r) => s + r.amountCents, 0))}</span></div>
          <small class="row-item__meta">Desgaste ${money(units.reduce((s, r) => s + r.saved, 0))} · ${money(units.reduce((s, r) => s + r.monthly, 0))}/mes</small></summary>
        ${[...units].reverse().map((r, n) => `<div class="thing">
          <div class="sum"><span>${esc(r.detail || `Unidad ${n + 1}`)}</span><span>${money(r.amountCents)}</span></div>
          <small class="row-item__meta">Desde ${esc(r.since)} · vida útil ${r.everyYears} ${r.everyYears === 1 ? 'año' : 'años'}</small>
          <div class="bar"><i style="width:${Math.min(100, r.wear)}%"></i></div>
          <small class="row-item__meta">${r.wear >= 100 ? 'Cumplió su vida útil' : `${r.wear}% de desgaste`} · ${money(r.saved)} · ${money(r.monthly)}/mes</small>
          <div class="toolbar">${small(`data-fund="change:${esc(r.id)}"`, 'La cambié')}${small(`data-edit="reserves:${esc(r.id)}"`, 'Editar')}${small(`data-delete="reserves:${esc(r.id)}"`, 'Eliminar')}</div>
        </div>`).join('')}
      </details>`).join('') || '<div class="empty-state">Agrega televisión, pintura, toallas…</div>'}</div>
    </article>
    <article class="card">
      <h2 class="card__title">Usado del Fondo</h2>
      <div class="row-list">${moves.map((x) => `<div class="row-item"><div class="row-item__main"><span class="row-item__title">${esc(x.name)}</span><span class="row-item__meta">${esc(x.date)} · ${x.adjust ? `ajuste ${money(x.adjust)}` : money(x.amountCents)}</span></div>${small(`data-delete="${x.col}:${esc(x.id)}"`, 'Eliminar')}</div>`).join('') || '<div class="empty-state">Sin movimientos.</div>'}</div>
    </article>`;
}

// Recuerda qué grupos están abiertos al redibujar
globalThis.document?.addEventListener?.('toggle', (e) => {
  const key = e.target.dataset?.group;
  if (key) openGroups[e.target.open ? 'add' : 'delete'](key);
}, true);

globalThis.document?.addEventListener?.('click', (e) => {
  const el = e.target.closest('[data-fund]');
  if (!el) return;
  const [act, id] = el.dataset.fund.split(':');
  if (act === 'amenity') {
    return form('Amenidades', field('Costo por reserva (MXN)', 'cost', (amenity()?.cents || 0) / 100) + field('Cuenta desde', 'from', amenity() ? todayISO() : `${todayISO().slice(0, 7)}-01`, 'date'), (fd) => {
      const from = fd.get('from');
      updateSettings({ amenities: [...(getState().settings.amenities || []).filter((r) => r.from < from), { from, cents: parseMoneyToCents(fd.get('cost')) }] });
      closeModal();
    });
  }
  const item = getState().reserves.find((r) => r.id === id);
  form(`Cambié: ${item.name}${item.detail ? ` · ${item.detail}` : ''}`, field('Cuánto costó (MXN)', 'cost') + field('Fecha', 'date', todayISO(), 'date'), (fd) => {
    const amountCents = parseMoneyToCents(fd.get('cost'));
    if (!amountCents) return showToast('Ingresa lo que costó.');
    upsertRecord('expenses', { concept: `Cambio: ${item.name}${item.detail ? ` · ${item.detail}` : ''}`, category: getState().settings.expenseCategories[0], amountCents, date: fd.get('date'), reserveId: id, paidByThirdParty: false, thirdPartyName: '' });
    closeModal();
    showToast('Cambio registrado.');
  });
});
