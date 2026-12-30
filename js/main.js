import { itemModal } from './fundview.js';
import { askConfirm } from './polish.js';
import { icon } from './icons.js';
import { getState, subscribe, upsertRecord, softDelete, undoDelete, togglePayableStatus, updateSettings, restoreState, markBackupNow, loadError } from './state.js';
import { parseMoneyToCents, formatMoney, todayISO, isActive, reserveSummary } from './domain.js';
import { downloadJSON, downloadCSV, parseBackupText, syncThemeColorMeta } from './export.js';
import { renderNavigation, renderView, openModal, closeModal, showToast, esc, NAV_ITEMS } from './ui.js';

const THEMES = ['salvia', 'lavanda', 'lino', 'grafito'];
let currentRoute = 'dashboard';
let pendingWorker = null;
let deferredInstallPrompt = null;

const filters = {
  month: todayISO().slice(0, 7),
  channel: 'ALL',
  query: ''
};

function applyVisualSettings() {
  const s = getState().settings;
  document.documentElement.dataset.theme = THEMES.includes(s.theme) ? s.theme : 'salvia';
  document.documentElement.dataset.density = s.density === 'compact' ? 'compact' : 'comfortable';
  syncThemeColorMeta();
}

let renderedRoute = null;
const fields = () => [...document.querySelectorAll('#view-container form :is(input, select)')];
const isDirty = (el) => el.type === 'checkbox' ? el.checked !== el.defaultChecked
  : el.options ? [...el.options].some((o) => o.selected !== o.defaultSelected) : el.value !== el.defaultValue;

function renderAll() {
  const kept = renderedRoute === currentRoute ? fields().filter(isDirty).map((el) => [el.id || el.name, el.value, el.checked]) : [];
  renderedRoute = currentRoute;
  applyVisualSettings();
  renderNavigation(currentRoute);
  renderView(currentRoute, getState(), filters);
  for (const [key, value, checked] of kept) {
    const el = fields().find((f) => (f.id || f.name) === key);
    if (el) Object.assign(el, { value, checked });
  }
}

function openEntityModal(kind, existing = null) {
  const state = getState();
  const buttons = `<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">Guardar</button>`;
  if (kind === 'cleaning') {
    openModal({
      title: 'Editar limpieza',
      bodyHtml: `<form class="form-grid">
        <div class="field"><label>Fecha</label><input name="date" type="date" required value="${esc(existing.date)}" /></div>
        <div class="field"><label>Costo imputado (MXN)</label><input name="cost" inputmode="decimal" value="${(existing.imputedCostCents / 100).toFixed(2)}" /></div></form>`,
      footerHtml: buttons,
      onSubmit: (fd) => {
        upsertRecord('cleanings', { id: existing.id, date: fd.get('date'), imputedCostCents: parseMoneyToCents(fd.get('cost')) });
        closeModal();
        showToast('Limpieza actualizada.');
      }
    });
    return;
  }
  if (kind === 'reserve' || kind === 'replacement') {
    const isItem = kind === 'reserve';
    const field = (label, name, type, value = '') => `<div class="field"><label>${label}</label><input name="${name}" type="${type}" ${type === 'number' ? 'min="0.5" step="0.5"' : ''} required value="${esc(value)}" /></div>`;
    const options = state.reserves.filter(isActive).map((r) => `<option value="${esc(r.id)}" ${existing?.reserveId === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
    if (!isItem && !options) return showToast('Primero agrega un concepto al fondo.');
    openModal({
      title: isItem ? 'Concepto del fondo' : 'Cambio o reposición',
      bodyHtml: `<form class="form-grid">${isItem
        ? field('Concepto (ej. Pintura)', 'name', 'text', existing?.name) + field('Costo estimado (MXN)', 'amount', 'text', existing ? existing.amountCents / 100 : '') + field('Cada cuántos años', 'everyYears', 'number', existing?.everyYears) + field('Apartando desde', 'startDate', 'date', existing?.startDate || todayISO())
        : `<div class="field"><label>Del concepto</label><select name="reserveId">${options}</select></div>` + field('Qué cambiaste', 'name', 'text', existing?.name) + field('Cuánto gastaste (MXN)', 'amount', 'text', existing ? existing.amountCents / 100 : '') + field('Fecha', 'date', 'date', existing?.date || todayISO())}</form>`,
      footerHtml: buttons,
      onSubmit: (fd) => {
        const data = { ...Object.fromEntries(fd), id: existing?.id, amountCents: parseMoneyToCents(fd.get('amount')) };
        delete data.amount;
        if (isItem) data.everyYears = Number(data.everyYears);
        if (data.amountCents <= 0) return showToast('Ingresa un monto mayor a cero.');
        if (isItem && existing && (data.amountCents !== existing.amountCents || data.everyYears !== existing.everyYears)) {
          const from = todayISO().slice(0, 7);
          const old = existing.history || [{ from: existing.startDate.slice(0, 7), amountCents: existing.amountCents, everyYears: existing.everyYears }];
          data.history = [...old.filter((h) => h.from < from), { from, amountCents: data.amountCents, everyYears: data.everyYears }];
        }
        upsertRecord(isItem ? 'reserves' : 'replacements', data);
        closeModal();
        showToast('Guardado.');
      }
    });
    return;
  }
  if (kind === 'reserve') return itemModal(existing);
  if (kind === 'balance') {
    openModal({
      title: 'Ajustar saldo',
      bodyHtml: '<form class="form-grid"><div class="field"><label>¿Cuánto tienes guardado en realidad?</label><input name="real" inputmode="decimal" required /></div></form>',
      footerHtml: buttons,
      onSubmit: (fd) => {
        const adjust = parseMoneyToCents(fd.get('real')) - reserveSummary(getState()).balance;
        if (adjust) upsertRecord('replacements', { name: 'Ajuste de saldo', date: todayISO(), amountCents: 0, adjust, reserveId: null });
        closeModal();
      }
    });
    return;
  }
  if (kind === 'partial') {
    const history = (existing.restocks || []).slice(-5).reverse()
      .map((r) => `<li>${esc(r.date)}: +${esc(r.units)} u. · ${formatMoney(r.costCents)}</li>`).join('');
    openModal({
      title: `Reposición parcial: ${existing.name}`,
      bodyHtml: `<form class="form-grid">
        <div class="field"><label>Unidades que agregas</label><input name="units" type="number" min="1" required /></div>
        <div class="field"><label>Costo de esta compra (MXN)</label><input name="cost" inputmode="decimal" /></div></form>
        <p>Últimas reposiciones</p><ul>${history || '<li>Sin registros.</li>'}</ul>`,
      footerHtml: buttons,
      onSubmit: (fd) => {
        const units = Number(fd.get('units'));
        if (!(units > 0)) return showToast('Indica cuántas unidades.');
        restock(existing, units, parseMoneyToCents(fd.get('cost')));
        closeModal();
      }
    });
    return;
  }

  if (kind === 'income') {
    openModal({
      title: existing ? 'Editar ingreso neto' : 'Nuevo ingreso neto',
      bodyHtml: `
        <form class="form-grid">
          <div class="field"><label>Monto neto depositado (MXN)</label><input name="amount" type="text" inputmode="decimal" required value="${existing ? (existing.amountCents / 100).toFixed(2) : ''}" /></div>
          <div class="field"><label>Entrada (3 pm)</label><input name="checkIn" type="date" required value="${existing?.checkIn || existing?.date || todayISO()}" /></div>
          <div class="field"><label>Salida (12 pm)</label><input name="checkOut" type="date" required value="${existing?.checkOut || new Date(Date.parse(existing?.date || todayISO()) + 86400000).toISOString().slice(0, 10)}" /></div>
          <div class="field"><label>Canal</label><select name="channel">${[...new Set([...state.settings.channels, existing?.channel].filter(Boolean))].map((c) => `<option value="${esc(c)}" ${existing?.channel === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
          <div class="field"><label>Huésped (opcional)</label><input name="guestName" autocomplete="off" placeholder="Escribe o elige" value="${esc(state.guests.find((g) => g.id === existing?.guestId)?.name || '')}" /><div class="picker hidden"></div></div>
          <div class="field"><label>Notas</label><input name="notes" type="text" value="${esc(existing?.notes || '')}" /></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">Guardar</button>`,
      onSubmit: async (fd) => {
        const amountCents = parseMoneyToCents(fd.get('amount'));
        if (amountCents <= 0) return showToast('Ingresa un monto mayor a cero.');
        if (fd.get('checkOut') <= fd.get('checkIn')) return showToast('La salida debe ser después de la entrada.');
        const clash = state.incomes.find((i) => isActive(i) && i.id !== existing?.id && i.checkIn && fd.get('checkIn') < i.checkOut && fd.get('checkOut') > i.checkIn);
        if (clash && !(await askConfirm(`Se encima con la reserva del ${clash.checkIn} al ${clash.checkOut}. ¿Guardar de todos modos?`))) return;
        const guestName = String(fd.get('guestName') || '').trim();
        const same = (g) => isActive(g) && g.name.toLowerCase() === guestName.toLowerCase();
        const current = state.guests.find((g) => g.id === existing?.guestId);
        const guest = !guestName ? null : current && same(current) ? current
          : state.guests.find(same) || upsertRecord('guests', { name: guestName, phone: '', notes: '' });
        upsertRecord('incomes', {
          id: existing?.id,
          amountCents,
          date: fd.get('checkIn'),
          checkIn: fd.get('checkIn'),
          checkOut: fd.get('checkOut'),
          channel: String(fd.get('channel') || state.settings.channels[0]),
          guestId: guest?.id || null,
          notes: String(fd.get('notes') || '').trim()
        });
        closeModal();
        showToast('Ingreso guardado.');
      }
    });
    return;
  }

  if (kind === 'expense') {
    openModal({
      title: existing ? 'Editar gasto' : 'Nuevo gasto operativo',
      bodyHtml: `
        <form class="form-grid">
          <div class="field"><label>Concepto</label><input name="concept" type="text" required value="${esc(existing?.concept || '')}" placeholder="Ej. Aguas, Kisses, CFE" /></div>
          <div class="field"><label>Monto (MXN)</label><input name="amount" type="text" inputmode="decimal" required value="${existing ? (existing.amountCents / 100).toFixed(2) : ''}" /></div>
          <div class="field"><label>Fecha</label><input name="date" type="date" required value="${existing?.date || todayISO()}" /></div>
          <div class="field"><label>¿Se paga con el Fondo?</label><select name="reserveId"><option value="">No</option><option value="amen" ${existing?.reserveId === 'amen' ? 'selected' : ''}>Sí: Amenidades</option>${state.reserves.filter((r) => isActive(r) && (!r.endDate || r.id === existing?.reserveId)).map((r) => `<option value="${esc(r.id)}" ${existing?.reserveId === r.id ? 'selected' : ''}>Sí: ${esc(r.name)}</option>`).join('')}</select></div>
          <div class="field"><label>Categoría</label><select name="category">${[...new Set([...state.settings.expenseCategories, existing?.category].filter(Boolean))].map((c) => `<option value="${esc(c)}" ${existing?.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
          <label style="display:flex;align-items:center;gap:8px;"><input name="paidByThirdParty" type="checkbox" ${existing?.paidByThirdParty ? 'checked' : ''} /> Pagado por tercero (crea cuenta por pagar)</label>
          <div class="field"><label>¿Quién pagó?</label><input name="thirdPartyName" type="text" value="${esc(existing?.thirdPartyName || '')}" placeholder="Ej. Dulce María" /></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">Guardar</button>`,
      onSubmit: async (fd) => {
        const amountCents = parseMoneyToCents(fd.get('amount'));
        const concept = String(fd.get('concept') || '').trim();
        if (!concept || amountCents <= 0) return showToast('Completa concepto y monto.');
        const paidByThirdParty = fd.get('paidByThirdParty') === 'on';
        const thirdPartyName = String(fd.get('thirdPartyName') || '').trim();
        if (paidByThirdParty && !thirdPartyName) return showToast('Indica quién pagó por tercero.');
        const paid = existing && state.payables.find((p) => p.expenseId === existing.id && !p.deletedAt && p.status === 'pagado');
        const changed = paid && (!paidByThirdParty || amountCents !== existing.amountCents || concept !== existing.concept
          || thirdPartyName !== existing.thirdPartyName || fd.get('date') !== existing.date);
        if (changed && !(await askConfirm('Este gasto ya fue reembolsado. ¿Guardar el cambio de todos modos?'))) return;
        const reserveId = fd.get('reserveId') || null;
        const available = reserveSummary(state).balance + (existing?.reserveId ? existing.amountCents : 0);
        upsertRecord('expenses', {
          id: existing?.id,
          reserveId,
          concept,
          amountCents,
          date: String(fd.get('date') || todayISO()),
          category: String(fd.get('category') || state.settings.expenseCategories[0]),
          paidByThirdParty,
          thirdPartyName: paidByThirdParty ? thirdPartyName : ''
        });
        closeModal();
        showToast(reserveId && amountCents > available ? `El Fondo quedó en ${formatMoney(available - amountCents)}.` : 'Gasto guardado.');
      }
    });
    return;
  }

  if (kind === 'guest') {
    openModal({
      title: existing ? 'Editar huésped' : 'Nuevo huésped',
      bodyHtml: `
        <form class="form-grid">
          <div class="field"><label>Nombre</label><input name="name" type="text" required value="${esc(existing?.name || '')}" /></div>
          <div class="field"><label>Teléfono</label><input name="phone" type="tel" value="${esc(existing?.phone || '')}" /></div>
          <div class="field"><label>Notas</label><input name="notes" type="text" value="${esc(existing?.notes || '')}" /></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">Guardar</button>`,
      onSubmit: (fd) => {
        const name = String(fd.get('name') || '').trim();
        if (!name) return showToast('Escribe el nombre del huésped.');
        upsertRecord('guests', { id: existing?.id, name, phone: String(fd.get('phone') || '').trim(), notes: String(fd.get('notes') || '').trim() });
        closeModal();
        showToast('Huésped guardado.');
      }
    });
    return;
  }

  if (kind === 'inventory') {
    openModal({
      title: existing ? 'Editar lote' : 'Nuevo lote de consumibles',
      bodyHtml: `
        <form class="form-grid">
          <div class="field"><label>Insumo</label><input name="name" type="text" required value="${esc(existing?.name || '')}" placeholder="Ej. Caja aguas 500ml" /></div>
          <div class="field"><label>Unidades actuales</label><input name="currentUnits" type="number" min="0" required value="${existing?.currentUnits ?? 0}" /></div>
          <div class="field"><label>Umbral mínimo alerta</label><input name="minUnits" type="number" min="0" required value="${existing?.minUnits ?? 6}" /></div>
          <div class="field"><label>Unidades por lote</label><input name="packUnits" type="number" min="1" required value="${existing?.packUnits ?? 24}" /></div>
          <div class="field"><label>Costo del paquete (MXN)</label><input name="packCost" type="text" inputmode="decimal" required value="${existing ? (existing.packCostCents / 100).toFixed(2) : '0.00'}" /></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">Guardar</button>`,
      onSubmit: (fd) => {
        const name = String(fd.get('name') || '').trim();
        if (!name) return showToast('Indica el nombre del insumo.');
        upsertRecord('inventory', {
          id: existing?.id,
          name,
          currentUnits: Number(fd.get('currentUnits') || 0),
          minUnits: Number(fd.get('minUnits') || 0),
          packUnits: Math.max(1, Number(fd.get('packUnits') || 1)),
          packCostCents: parseMoneyToCents(fd.get('packCost'))
        });
        closeModal();
        showToast('Lote guardado.');
      }
    });
  }
}

function restock(item, units, costCents) {
  upsertRecord('inventory', {
    ...item,
    currentUnits: Number(item.currentUnits) + units,
    restocks: [...(item.restocks || []), { date: todayISO(), units, costCents }]
  });
  if (costCents > 0) {
    const cats = getState().settings.expenseCategories;
    upsertRecord('expenses', { concept: `Reposición: ${item.name}`, amountCents: costCents, date: todayISO(), category: cats[0], reserveId: 'amen', paidByThirdParty: false, thirdPartyName: '' });
  }
  showToast(`Repuesto +${units} ${item.name}.`);
}

function openQuickCapture() {
  openModal({
    title: 'Captura rápida',
    bodyHtml: `
      <div class="stack">
        <button type="button" class="btn btn--primary" data-quick-open="income">Registrar ingreso neto</button>
        <button type="button" class="btn btn--ghost" data-quick-open="expense">Registrar gasto / tercero</button>
        <button type="button" class="btn btn--ghost" data-quick-open="guest">Agregar huésped</button>
        <button type="button" class="btn btn--ghost" data-quick-open="inventory">Agregar lote de inventario</button>
      </div>
    `,
    footerHtml: `<button type="button" class="btn btn--ghost" data-close-modal>Cerrar</button>`
  });
}

function setupEvents() {
  document.getElementById('brand-icon').innerHTML = '<img src="./icons/icon-192.png" alt="" width="38" height="38" style="border-radius:11px">';
  document.getElementById('btn-theme-cycle').innerHTML = icon('palette', 18);
  document.getElementById('fab-quick').innerHTML = icon('plus', 24);
  document.getElementById('btn-modal-close').innerHTML = icon('close', 18);

  document.addEventListener('click', (e) => {
    const routeBtn = e.target.closest('[data-route], [data-route-jump]');
    if (routeBtn) {
      currentRoute = routeBtn.dataset.route || routeBtn.dataset.routeJump;
      closeModal();
      renderAll();
      return;
    }

    if (e.target.closest('#btn-quick-add, #fab-quick')) return openQuickCapture();
    if (e.target.closest('[data-close-modal], #btn-modal-close')) return closeModal();

    const quickOpen = e.target.closest('[data-quick-open]');
    if (quickOpen) {
      closeModal();
      return openEntityModal(quickOpen.dataset.quickOpen);
    }

    const openMod = e.target.closest('[data-open-modal]');
    if (openMod) return openEntityModal(openMod.dataset.openModal);

    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const [col, id] = editBtn.dataset.edit.split(':');
      const item = getState()[col].find((x) => x.id === id);
      const types = { incomes: 'income', expenses: 'expense', guests: 'guest', inventory: 'inventory', cleanings: 'cleaning', reserves: 'reserve', replacements: 'replacement' };
      if (item) openEntityModal(types[col], item);
      return;
    }

    const delBtn = e.target.closest('[data-delete]');
    if (delBtn) {
      const [col, id] = delBtn.dataset.delete.split(':');
      const thing = col === 'reserves' && getState().reserves.find((r) => r.id === id);
      if (thing && thing.startDate.slice(0, 7) < todayISO().slice(0, 7)) {
        upsertRecord('reserves', { id, endDate: todayISO() });
        return showToast('Eliminada. Lo guardado se queda en el Fondo.');
      }
      const token = softDelete(col, id);
      showToast('Registro eliminado.', () => undoDelete(token));
      return;
    }

    const payBtn = e.target.closest('[data-toggle-payable]');
    if (payBtn) {
      togglePayableStatus(payBtn.dataset.togglePayable);
      showToast('Estado de reembolso actualizado.');
      return;
    }

    const restockBtn = e.target.closest('[data-restock]');
    if (restockBtn) {
      const it = getState().inventory.find((x) => x.id === restockBtn.dataset.restock);
      if (it) restock(it, Number(it.packUnits || 1), it.packCostCents || 0);
      return;
    }

    const extra = e.target.closest('[data-partial], [data-intact], [data-history]');
    if (extra) {
      const { partial, intact, history } = extra.dataset;
      const state = getState();
      const item = state.inventory.find((x) => x.id === (partial || intact));
      if (partial) openEntityModal('partial', item);
      else if (intact) {
        upsertRecord('inventory', { ...item, checkedAt: todayISO() });
        showToast('Marcado sin cambios.');
      } else {
        const rows = state.incomes.filter((i) => isActive(i) && i.guestId === history)
          .sort((x, y) => y.date.localeCompare(x.date))
          .map((i) => `<li>${esc(i.date)} · ${esc(i.channel)} · ${formatMoney(i.amountCents)}</li>`).join('');
        openModal({
          title: 'Historial del huésped',
          bodyHtml: `<ul>${rows || '<li>Sin ingresos vinculados.</li>'}</ul>`,
          footerHtml: `<button type="button" class="btn btn--primary" data-close-modal>Listo</button>`
        });
      }
      return;
    }

    const actBtn = e.target.closest('[data-action]');
    if (actBtn) {
      const act = actBtn.dataset.action;
      if (act.startsWith('period-')) {
        filters.from = filters.to = '';
        filters.month = act === 'period-month' ? todayISO().slice(0, 7) : '';
        filters.year = act === 'period-year' ? todayISO().slice(0, 4) : '';
        renderAll();
      } else if (act === 'apply-range') {
        for (const k of ['year', 'from', 'to']) filters[k] = document.getElementById(`range-${k}`).value;
        filters.month = filters.year || filters.from || filters.to ? '' : todayISO().slice(0, 7);
        renderAll();
      } else if (act === 'mark-all') {
        document.querySelectorAll('#cleaning-form input[type="checkbox"]').forEach((b) => { b.checked = true; });
      } else if (act === 'more') {
        openModal({
          title: 'Más secciones',
          bodyHtml: `<div class="stack">${NAV_ITEMS.filter((i) => !i.bottom).map((i) => `<button type="button" class="btn btn--ghost" data-route="${i.id}">${icon(i.icon, 18)} ${i.label}</button>`).join('')}</div>`,
          footerHtml: `<button type="button" class="btn btn--ghost" data-close-modal>Cerrar</button>`
        });
      } else if (act === 'clear-filters') {
        filters.month = filters.year = filters.from = filters.to = '';
        filters.channel = 'ALL';
        filters.query = '';
        renderAll();
      } else if (act === 'export-json') {
        downloadJSON(getState());
        markBackupNow();
        showToast('Respaldo JSON descargado.');
      } else if (act === 'export-csv') {
        downloadCSV(getState());
        showToast('CSV exportado.');
      } else if (act === 'shopping-list') {
        const low = getState().inventory.filter((x) => isActive(x) && Number(x.currentUnits) <= Number(x.minUnits));
        const text = low.length ? low.map((x) => `- ${x.name} (actual: ${x.currentUnits}, mín: ${x.minUnits})`).join('\n') : 'Todo el inventario está por encima del mínimo.';
        openModal({
          title: 'Lista de compras sugerida',
          bodyHtml: `<pre style="white-space:pre-wrap;font-size:14px;">${esc(text)}</pre>`,
          footerHtml: `<button type="button" class="btn btn--primary" data-close-modal>Listo</button><button type="button" class="btn btn--ghost" id="btn-copy">Copiar</button>`
        });
        document.getElementById('btn-copy').onclick = () => navigator.clipboard.writeText(text)
          .then(() => showToast('Lista copiada.'), () => showToast('No se pudo copiar.'));
      } else if (act === 'clear-cache') {
        const worker = navigator.serviceWorker?.controller;
        if (!worker) return showToast('Recarga la app e inténtalo de nuevo.');
        const channel = new MessageChannel();
        channel.port1.onmessage = (msg) => {
          if (msg.data) window.location.reload();
          else showToast('Sin conexión: se conserva la copia actual.');
        };
        worker.postMessage({ type: 'REFRESH_CACHE' }, [channel.port2]);
      }
    }
  });

  document.getElementById('btn-theme-cycle').addEventListener('click', () => {
    const idx = THEMES.indexOf(getState().settings.theme);
    const next = THEMES[(idx + 1) % THEMES.length];
    updateSettings({ theme: next });
    showToast(`Paleta: ${next}`);
  });

  document.addEventListener('input', (e) => {
    const keys = { 'filter-month': 'month', 'filter-channel': 'channel', 'filter-query': 'query' };
    const key = keys[e.target.id];
    if (!key) return;
    const { id, selectionStart } = e.target;
    filters[key] = e.target.value;
    if (key === 'month') filters.year = filters.from = filters.to = '';
    renderView(currentRoute, getState(), filters);
    // La vista se vuelve a dibujar: devolver el cursor al filtro
    const el = document.getElementById(id);
    el.focus();
    if (selectionStart != null) el.setSelectionRange(selectionStart, selectionStart);
  });

  document.addEventListener('change', (e) => {
    if (e.target.name === 'checkIn' && e.target.value) {
      // Conserva las noches ya elegidas; por defecto, una
      const out = e.target.form.elements.checkOut;
      const nights = Date.parse(out.value) - Date.parse(e.target.dataset.prev || e.target.defaultValue);
      out.value = new Date(Date.parse(e.target.value) + (nights > 0 ? nights : 86400000)).toISOString().slice(0, 10);
      e.target.dataset.prev = e.target.value;
    }
    if (e.target.id === 'input-import-json' && e.target.files?.[0]) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const preview = parseBackupText(String(reader.result || ''));
          openModal({
            title: 'Previsualizar respaldo JSON',
            bodyHtml: `<p>Ingresos: <strong>${preview.counts.incomes}</strong> · Gastos: <strong>${preview.counts.expenses}</strong> · Huéspedes: <strong>${preview.counts.guests}</strong> · Por pagar: <strong>${preview.counts.payables}</strong></p>`,
            footerHtml: `<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="button" class="btn btn--primary" id="btn-confirm-import">Aplicar respaldo</button>`
          });
          document.getElementById('btn-confirm-import').onclick = () => {
            restoreState(preview.state);
            closeModal();
            showToast('Respaldo restaurado.');
          };
        } catch (err) {
          showToast(err.message || 'JSON inválido.');
        }
      };
      reader.readAsText(e.target.files[0]);
    }
  });

  document.addEventListener('submit', (e) => {
    if (e.target.id === 'cleaning-form') {
      e.preventDefault();
      const boxes = [...e.target.querySelectorAll('input[type="checkbox"]:not(#clean-paid)')];
      const paid = document.getElementById('clean-paid').checked;
      const date = document.getElementById('clean-date').value || todayISO();
      const cost = parseMoneyToCents(document.getElementById('clean-imputed').value);
      if (paid && cost <= 0) return showToast('Escribe cuánto pagaste.');
      const doneCount = boxes.filter((b) => b.checked).length;
      e.target.reset();
      upsertRecord('cleanings', {
        date,
        doneCount,
        totalCount: boxes.length,
        imputedCostCents: paid ? 0 : cost
      });
      if (paid) {
        const cats = getState().settings.expenseCategories;
        upsertRecord('expenses', {
          concept: 'Limpieza pagada',
          amountCents: cost,
          date,
          category: cats.find((c) => c.startsWith('Limpieza')) || cats[0],
          paidByThirdParty: false,
          thirdPartyName: ''
        });
      }
      showToast('Limpieza registrada.');
    }
    if (e.target.id === 'settings-form') {
      e.preventDefault();
      const splitCsv = (id, fallback) => {
        const arr = document.getElementById(id).value.split(',').map((x) => x.trim()).filter(Boolean);
        return arr.length ? arr : fallback;
      };
      updateSettings({
        theme: document.getElementById('set-theme').value,
        density: document.getElementById('set-density').value,
        baseCleaningCostCents: parseMoneyToCents(document.getElementById('set-cleaning').value),
        backupReminderDays: Math.max(1, Number(document.getElementById('set-backup-days').value) || 15),
        channels: splitCsv('set-channels', ['Airbnb', 'Directa']),
        expenseCategories: splitCsv('set-categories', ['Consumibles y reposición']),
        checklistTemplate: splitCsv('set-checklist', ['Revisión general'])
      });
      showToast('Ajustes guardados.');
    }
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const btn = document.getElementById('btn-install-desktop');
    btn.classList.remove('hidden');
    btn.onclick = async () => {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      btn.classList.add('hidden');
    };
  });
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) {
      pendingWorker = reg.waiting;
      document.getElementById('update-banner').classList.remove('hidden');
    }
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          pendingWorker = nw;
          document.getElementById('update-banner').classList.remove('hidden');
        }
      });
    });
  });

  document.getElementById('btn-apply-update').addEventListener('click', () => {
    if (!pendingWorker) return window.location.reload();
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
    pendingWorker.postMessage({ type: 'SKIP_WAITING' });
  });
}

subscribe(() => renderAll());
window.addEventListener('va:save-error', () => showToast('No se pudo guardar. Exporta un respaldo JSON ahora.'));
if (loadError) showToast('No se pudieron leer tus datos. Se guardó una copia; no captures nada y pide ayuda.');
setupEvents();
registerSW();
renderAll();

// Lista corta de huéspedes, en orden alfabético
function showGuests(input, query) {
  const box = input.nextElementSibling;
  const text = query.trim().toLowerCase();
  const names = getState().guests.filter((g) => isActive(g) && g.name.toLowerCase().includes(text)).map((g) => g.name).sort((a, b) => a.localeCompare(b, 'es'));
  const isNew = text && !names.some((n) => n.toLowerCase() === text);
  box.innerHTML = names.map((n) => `<button type="button" data-pick="${esc(n)}">${esc(n)}</button>`).join('')
    + (isNew ? `<button type="button" data-pick="${esc(query.trim())}">+ Nuevo huésped: ${esc(query.trim())}</button>` : '');
  box.classList.toggle('hidden', !box.innerHTML);
}
document.addEventListener('focusin', (e) => { if (e.target.name === 'guestName') showGuests(e.target, ''); });
document.addEventListener('input', (e) => { if (e.target.name === 'guestName') showGuests(e.target, e.target.value); });
document.addEventListener('click', (e) => {
  const pick = e.target.closest('[data-pick]');
  if (!pick) return;
  pick.parentElement.previousElementSibling.value = pick.dataset.pick;
  pick.parentElement.classList.add('hidden');
});
