import { icon } from './icons.js';
import { computeDashboardMetrics, formatMoney, getGuestStayCount, isActive, monthlySummary, todayISO } from './domain.js';

export const NAV_ITEMS = [
  { id: 'dashboard', label: 'Tablero', icon: 'dashboard', bottom: true },
  { id: 'incomes', label: 'Ingresos', icon: 'income', bottom: true },
  { id: 'expenses', label: 'Gastos', icon: 'expense', bottom: true },
  { id: 'inventory', label: 'Inventario', icon: 'box', bottom: true },
  { id: 'payables', label: 'Por pagar', icon: 'hand', bottom: false },
  { id: 'guests', label: 'Huéspedes', icon: 'users', bottom: false },
  { id: 'cleaning', label: 'Limpieza', icon: 'sparkle', bottom: false },
  { id: 'capex', label: 'Inversión', icon: 'building', bottom: false },
  { id: 'settings', label: 'Ajustes', icon: 'settings', bottom: false }
];

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function kpiCard({ iconName, title, value, foot, alt = false }) {
  return `
    <article class="card">
      <div class="card__head">
        <div class="card__title-wrap">
          <span class="icon-badge ${alt ? 'icon-badge--alt' : ''}">${icon(iconName, 18)}</span>
          <h2 class="card__title">${esc(title)}</h2>
        </div>
      </div>
      <div class="kpi__value tabular">${esc(value)}</div>
      <div class="card__foot"><span>${esc(foot)}</span></div>
    </article>
  `;
}

export function renderNavigation(activeRoute) {
  const sidebar = document.getElementById('nav-sidebar');
  const bottom = document.getElementById('nav-bottom');

  sidebar.innerHTML = NAV_ITEMS.map((item) => `
    <button type="button" class="nav-item ${item.id === activeRoute ? 'is-active' : ''}" data-route="${item.id}">
      ${icon(item.icon, 18)}
      <span>${esc(item.label)}</span>
    </button>
  `).join('');

  const bottomItems = NAV_ITEMS.filter((i) => i.bottom);
  bottom.innerHTML = bottomItems.map((item) => `
    <button type="button" class="bottom-nav__btn ${item.id === activeRoute ? 'is-active' : ''}" data-route="${item.id}">
      ${icon(item.icon, 19)}
      <span>${esc(item.label)}</span>
    </button>
  `).join('') + `
    <button type="button" class="bottom-nav__btn ${bottomItems.some((i) => i.id === activeRoute) ? '' : 'is-active'}" data-action="more">
      ${icon('more', 19)}
      <span>Más</span>
    </button>
  `;
}

export function renderView(route, state, filters) {
  const currency = state.settings.currency || 'MXN';
  const metrics = computeDashboardMetrics(state, filters);
  const container = document.getElementById('view-container');
  const titleEl = document.getElementById('view-title');
  const subEl = document.getElementById('view-subtitle');

  const meta = NAV_ITEMS.find((n) => n.id === route) || NAV_ITEMS[0];
  titleEl.textContent = meta.label;
  subEl.textContent = 'Departamento Vista Alta';

  if (route === 'dashboard') {
    const feedHtml = metrics.recentFeed.length
      ? metrics.recentFeed.slice(0, 12).map((row) => {
          const isInc = row.kind === 'income';
          const guest = isInc ? state.guests.find((g) => g.id === row.data.guestId) : null;
          const title = isInc ? (guest?.name ? `${row.data.channel} · ${guest.name}` : row.data.channel) : row.data.concept;
          const histTag = row.data.isHistorical ? '<span class="tag-hairline">Carga histórica</span>' : '';
          const badge = isInc
            ? '<span class="badge-soft badge-soft--ok">Ingreso</span>'
            : (row.data.paidByThirdParty ? '<span class="badge-soft badge-soft--warn">Tercero</span>' : '<span class="tag-hairline">Gasto</span>');
          const sign = isInc ? '+' : '-';
          return `
            <div class="row-item">
              <div class="row-item__main">
                <span class="row-item__title">${esc(title)}</span>
                <div class="row-item__meta">
                  <span class="tabular">${esc(row.date)}</span>
                  ${histTag}
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                ${badge}
                <strong class="tabular">${sign}${esc(formatMoney(row.data.amountCents, currency))}</strong>
              </div>
            </div>
          `;
        }).join('')
      : '<div class="empty-state"><span>Sin movimientos en el filtro actual.</span><button type="button" class="btn btn--sm btn--ghost" data-action="clear-filters">Limpiar filtros</button></div>';

    const backupAlert = (metrics.backupDaysAgo === null || metrics.backupDaysAgo >= state.settings.backupReminderDays)
      ? `<div class="row-item"><div class="row-item__main"><span class="row-item__title">Respaldo JSON pendiente</span><span class="row-item__meta">${metrics.backupDaysAgo === null ? 'Aún no exportas respaldo' : `Hace ${metrics.backupDaysAgo} días`}</span></div><button type="button" class="btn btn--sm btn--ghost" data-route-jump="settings">Exportar</button></div>`
      : '';

    const stockAlerts = metrics.lowStockItems.map((it) => `
      <div class="row-item">
        <div class="row-item__main">
          <span class="row-item__title">${esc(it.name)}</span>
          <span class="row-item__meta tabular">Stock: ${esc(it.currentUnits)} / Mín: ${esc(it.minUnits)}</span>
        </div>
        <span class="badge-soft badge-soft--warn">Reponer</span>
      </div>
    `).join('');

    container.innerHTML = `
      <section class="toolbar">
        <input type="month" id="filter-month" value="${esc(filters.month || '')}" aria-label="Filtrar por mes" />
        <select id="filter-channel" aria-label="Filtrar por canal">
          <option value="ALL">Todos los canales</option>
          ${state.settings.channels.map((ch) => `<option value="${esc(ch)}" ${filters.channel === ch ? 'selected' : ''}>${esc(ch)}</option>`).join('')}
        </select>
        <input type="search" id="filter-query" value="${esc(filters.query || '')}" placeholder="Buscar concepto o huésped..." />
        <label style="display:flex;align-items:center;gap:6px;font-size:13.5px;">
          <input type="checkbox" id="filter-hist" ${filters.includeHistorical !== false ? 'checked' : ''} />
          Incluir carga histórica
        </label>
        <details ${filters.year || filters.from || filters.to ? 'open' : ''}>
          <summary>Año o rango</summary>
          <div class="toolbar">
            <input type="number" id="range-year" placeholder="Año" value="${esc(filters.year || '')}" aria-label="Año" />
            <label>Desde <input type="date" id="range-from" value="${esc(filters.from || '')}" /></label>
            <label>Hasta <input type="date" id="range-to" value="${esc(filters.to || '')}" /></label>
            <button type="button" class="btn btn--sm btn--primary" data-action="apply-range">Aplicar</button>
          </div>
        </details>
      </section>

      <section class="grid-kpis">
        ${kpiCard({ iconName: 'income', title: 'Ingresos netos', value: formatMoney(metrics.totalIncomeCents, currency), foot: 'Depositado a tarjeta' })}
        ${kpiCard({ iconName: 'expense', title: 'Gastos reales', value: formatMoney(metrics.totalExpenseCents, currency), foot: 'Salida de bolsillo', alt: true })}
        ${kpiCard({ iconName: 'dashboard', title: 'Flujo neto', value: formatMoney(metrics.cashFlowCents, currency), foot: 'Ingresos menos gastos' })}
        ${kpiCard({ iconName: 'sparkle', title: 'Utilidad estimada', value: formatMoney(metrics.operatingProfitCents, currency), foot: `Limpieza imp.: ${formatMoney(metrics.imputedCleaningCents, currency)}` })}
        ${kpiCard({ iconName: 'hand', title: 'Por pagar terceros', value: formatMoney(metrics.pendingPayableCents, currency), foot: `${metrics.pendingPayablesCount} pendientes`, alt: true })}
      </section>

      <article class="card">
        <h2 class="card__title">Resumen por mes</h2>
        <div class="row-list">
          ${monthlySummary(state).map((r) => `
            <div class="row-item tabular">
              <strong>${esc(r.month)}</strong>
              <span>Entró ${formatMoney(r.income, currency)} · Salió ${formatMoney(r.expense, currency)} · <strong>Quedó ${formatMoney(r.left, currency)}</strong></span>
            </div>`).join('') || '<div class="empty-state"><span>Sin movimientos todavía.</span></div>'}
        </div>
      </article>

      <section class="grid-main">
        <article class="card">
          <div class="card__head">
            <div class="card__title-wrap">
              <span class="icon-badge">${icon('income', 18)}</span>
              <h2 class="card__title">Bitácora reciente</h2>
            </div>
            <span class="row-item__meta tabular">${metrics.recentFeed.length} registros</span>
          </div>
          <div class="row-list">${feedHtml}</div>
        </article>

        <div class="stack">
          <article class="card">
            <div class="card__head">
              <div class="card__title-wrap">
                <span class="icon-badge icon-badge--alt">${icon('building', 18)}</span>
                <h2 class="card__title">Recuperación de construcción</h2>
              </div>
              <span class="badge-soft badge-soft--ok tabular">${metrics.recoveryPct.toFixed(1)}%</span>
            </div>
            <div class="progress"><div class="progress__bar" style="width:${metrics.recoveryPct.toFixed(1)}%"></div></div>
            <div class="card__foot tabular">
              <span>Cobrado menos gastos: ${formatMoney(metrics.recoveredCents, currency)}</span>
              <span>Cuota ref.: ${formatMoney(metrics.recoveryQuotaCents, currency)}</span>
            </div>
          </article>

          <article class="card">
            <div class="card__head">
              <div class="card__title-wrap">
                <span class="icon-badge">${icon('alert', 18)}</span>
                <h2 class="card__title">Alertas y avisos</h2>
              </div>
            </div>
            <div class="row-list">
              ${backupAlert}
              ${stockAlerts || '<div class="empty-state"><span>Sin alertas de inventario.</span></div>'}
            </div>
          </article>
        </div>
      </section>
    `;
    return;
  }

  if (route === 'incomes') {
    const list = state.incomes.filter(isActive).sort((a, b) => b.date.localeCompare(a.date));
    container.innerHTML = `
      <article class="card">
        <div class="card__head">
          <h2 class="card__title">Ingresos netos registrados</h2>
          <button type="button" class="btn btn--sm btn--primary" data-open-modal="income">${icon('plus', 16)} Nuevo ingreso</button>
        </div>
        <div class="row-list">
          ${list.length ? list.map((i) => {
            const g = state.guests.find((x) => x.id === i.guestId);
            return `
              <div class="row-item">
                <div class="row-item__main">
                  <span class="row-item__title">${esc(i.channel)}${g ? ` · ${esc(g.name)}` : ''}</span>
                  <div class="row-item__meta"><span class="tabular">${esc(i.date)}</span>${i.isHistorical ? '<span class="tag-hairline">Carga histórica</span>' : ''}${i.notes ? `<span>${esc(i.notes)}</span>` : ''}</div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;">
                  <strong class="tabular">${esc(formatMoney(i.amountCents, currency))}</strong>
                  <button type="button" class="icon-btn" data-edit="incomes:${esc(i.id)}" aria-label="Editar">${icon('edit', 16)}</button>
                  <button type="button" class="icon-btn" data-delete="incomes:${esc(i.id)}" aria-label="Eliminar">${icon('trash', 16)}</button>
                </div>
              </div>
            `;
          }).join('') : '<div class="empty-state"><span>Aún no hay ingresos registrados.</span></div>'}
        </div>
      </article>
    `;
    return;
  }

  if (route === 'expenses') {
    const list = state.expenses.filter(isActive).sort((a, b) => b.date.localeCompare(a.date));
    container.innerHTML = `
      <article class="card">
        <div class="card__head">
          <h2 class="card__title">Gastos operativos</h2>
          <button type="button" class="btn btn--sm btn--primary" data-open-modal="expense">${icon('plus', 16)} Nuevo gasto</button>
        </div>
        <div class="row-list">
          ${list.length ? list.map((e) => `
            <div class="row-item">
              <div class="row-item__main">
                <span class="row-item__title">${esc(e.concept)}</span>
                <div class="row-item__meta"><span class="tabular">${esc(e.date)}</span><span>${esc(e.category)}</span>${e.isHistorical ? '<span class="tag-hairline">Carga histórica</span>' : ''}</div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                ${e.paidByThirdParty ? `<span class="badge-soft badge-soft--warn">Tercero: ${esc(e.thirdPartyName || '')}</span>` : ''}
                <strong class="tabular">${esc(formatMoney(e.amountCents, currency))}</strong>
                <button type="button" class="icon-btn" data-edit="expenses:${esc(e.id)}" aria-label="Editar">${icon('edit', 16)}</button>
                <button type="button" class="icon-btn" data-delete="expenses:${esc(e.id)}" aria-label="Eliminar">${icon('trash', 16)}</button>
              </div>
            </div>
          `).join('') : '<div class="empty-state"><span>Sin gastos registrados.</span></div>'}
        </div>
      </article>
    `;
    return;
  }

  if (route === 'payables') {
    const list = state.payables.filter(isActive);
    container.innerHTML = `
      <article class="card">
        <div class="card__head">
          <h2 class="card__title">Cuentas por pagar a terceros (personal)</h2>
          <span class="badge-soft badge-soft--warn tabular">Pendiente: ${esc(formatMoney(metrics.pendingPayableCents, currency))}</span>
        </div>
        <div class="row-list">
          ${list.length ? list.map((p) => `
            <div class="row-item">
              <div class="row-item__main">
                <span class="row-item__title">${esc(p.personName)} · ${esc(p.concept)}</span>
                <div class="row-item__meta"><span class="tabular">${esc(p.date)}</span>${p.settledDate ? `<span class="tabular">Pagado: ${esc(p.settledDate)}</span>` : ''}</div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                <strong class="tabular">${esc(formatMoney(p.amountCents, currency))}</strong>
                <button type="button" class="btn btn--sm ${p.status === 'pagado' ? 'btn--ghost' : 'btn--primary'}" data-toggle-payable="${esc(p.id)}">
                  ${p.status === 'pagado' ? 'Pagada' : 'Marcar pagada'}
                </button>
                <button type="button" class="icon-btn" data-edit="expenses:${esc(p.expenseId)}" aria-label="Editar gasto ligado">${icon('edit', 16)}</button>
              </div>
            </div>
          `).join('') : '<div class="empty-state"><span>No tienes reembolsos pendientes ni registrados.</span></div>'}
        </div>
      </article>
    `;
    return;
  }

  if (route === 'guests') {
    const list = state.guests.filter(isActive);
    container.innerHTML = `
      <article class="card">
        <div class="card__head">
          <h2 class="card__title">Directorio de huéspedes</h2>
          <button type="button" class="btn btn--sm btn--primary" data-open-modal="guest">${icon('plus', 16)} Nuevo huésped</button>
        </div>
        <div class="row-list">
          ${list.length ? list.map((g) => `
            <div class="row-item">
              <div class="row-item__main">
                <span class="row-item__title">${esc(g.name)}</span>
                <div class="row-item__meta">${g.phone ? `<span>${esc(g.phone)}</span>` : ''}${g.notes ? `<span>${esc(g.notes)}</span>` : ''}</div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                <span class="badge-soft badge-soft--ok tabular">${getGuestStayCount(state, g.id)} estancias</span>
                <button type="button" class="btn btn--sm btn--ghost" data-history="${esc(g.id)}">Historial</button>
                <button type="button" class="icon-btn" data-edit="guests:${esc(g.id)}" aria-label="Editar">${icon('edit', 16)}</button>
                <button type="button" class="icon-btn" data-delete="guests:${esc(g.id)}" aria-label="Eliminar">${icon('trash', 16)}</button>
              </div>
            </div>
          `).join('') : '<div class="empty-state"><span>Sin huéspedes guardados.</span></div>'}
        </div>
      </article>
    `;
    return;
  }

  if (route === 'inventory') {
    const list = state.inventory.filter(isActive);
    container.innerHTML = `
      <article class="card">
        <div class="card__head">
          <h2 class="card__title">Inventario por lotes (baja fricción)</h2>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn--sm btn--ghost" data-action="shopping-list">Lista compras</button>
            <button type="button" class="btn btn--sm btn--primary" data-open-modal="inventory">${icon('plus', 16)} Nuevo lote</button>
          </div>
        </div>
        <div class="row-list">
          ${list.length ? list.map((it) => {
            const isLow = Number(it.currentUnits) <= Number(it.minUnits);
            return `
              <div class="row-item">
                <div class="row-item__main">
                  <span class="row-item__title">${esc(it.name)}</span>
                  <div class="row-item__meta tabular">
                    <span>Stock: ${esc(it.currentUnits)} / Mín: ${esc(it.minUnits)}</span>
                    ${it.checkedAt ? `<span>Revisado: ${esc(it.checkedAt)}</span>` : ''}
                    <span>Paquete: ${esc(formatMoney(it.packCostCents, currency))} (${esc(it.packUnits)} u.)</span>
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  ${isLow ? '<span class="badge-soft badge-soft--warn">Alerta</span>' : '<span class="tag-hairline">OK</span>'}
                  <button type="button" class="btn btn--sm btn--ghost" data-restock="${esc(it.id)}">Reponer lote</button>
                  <button type="button" class="btn btn--sm btn--ghost" data-partial="${esc(it.id)}">Parcial</button>
                  <button type="button" class="btn btn--sm btn--ghost" data-intact="${esc(it.id)}">Sin cambios</button>
                  <button type="button" class="icon-btn" data-delete="inventory:${esc(it.id)}" aria-label="Eliminar">${icon('trash', 16)}</button>
                  <button type="button" class="icon-btn" data-edit="inventory:${esc(it.id)}" aria-label="Editar">${icon('edit', 16)}</button>
                </div>
              </div>
            `;
          }).join('') : '<div class="empty-state"><span>Agrega lotes como cajas de agua, Kisses o papel higiénico.</span></div>'}
        </div>
      </article>
    `;
    return;
  }

  if (route === 'cleaning') {
    const template = state.settings.checklistTemplate;
    const list = state.cleanings.filter(isActive);
    container.innerHTML = `
      <article class="card">
        <div class="card__head">
          <h2 class="card__title">Limpieza exprés</h2>
          <span class="row-item__meta tabular">Base imputada: ${esc(formatMoney(state.settings.baseCleaningCostCents, currency))}</span>
        </div>
        <form id="cleaning-form" class="stack">
          ${template.map((label, idx) => `
            <label style="display:flex;align-items:center;gap:10px;min-height:44px;padding:6px 10px;border-radius:10px;background:var(--bg-subtle);">
              <input type="checkbox" name="chk_${idx}" />
              <span>${esc(label)}</span>
            </label>
          `).join('')}
          <button type="button" class="btn btn--sm btn--ghost" data-action="mark-all">Marcar todo</button>
          <div class="form-grid form-grid--2">
            <div class="field">
              <label for="clean-date">Fecha</label>
              <input id="clean-date" type="date" value="${todayISO()}" required />
            </div>
            <div class="field">
              <label for="clean-imputed">Costo de la limpieza (MXN)</label>
              <input id="clean-imputed" type="text" inputmode="decimal" value="${(state.settings.baseCleaningCostCents / 100).toFixed(2)}" />
            </div>
          </div>
          <label style="display:flex;align-items:center;gap:8px;"><input type="checkbox" id="clean-paid" /> Le pagué a alguien (se registra como gasto; no lo captures aparte)</label>
          <button type="submit" class="btn btn--primary">Registrar limpieza completada</button>
        </form>
      </article>

      <article class="card">
        <h2 class="card__title">Historial reciente de limpieza</h2>
        <div class="row-list">
          ${list.length ? list.slice(0, 10).map((c) => `
            <div class="row-item">
              <div class="row-item__main">
                <span class="row-item__title tabular">${esc(c.date)}</span>
                <span class="row-item__meta">${esc(c.doneCount)}/${esc(c.totalCount)} puntos marcadas</span>
              </div>
              <span class="tabular">${esc(formatMoney(c.imputedCostCents, currency))}</span>
              <button type="button" class="icon-btn" data-edit="cleanings:${esc(c.id)}" aria-label="Editar">${icon('edit', 16)}</button>
              <button type="button" class="icon-btn" data-delete="cleanings:${esc(c.id)}" aria-label="Eliminar">${icon('trash', 16)}</button>
            </div>
          `).join('') : '<div class="empty-state"><span>Sin limpiezas registradas aún.</span></div>'}
        </div>
      </article>
    `;
    return;
  }

  if (route === 'capex') {
    const capex = state.settings.capex;
    container.innerHTML = `
      <article class="card">
        <div class="card__head">
          <h2 class="card__title">Inversión inicial y recuperación (referencia aislada)</h2>
          <span class="badge-soft badge-soft--ok tabular">${metrics.recoveryPct.toFixed(1)}% recuperado</span>
        </div>
        <p class="row-item__meta">Estos montos nunca entran en el flujo de caja mensual ni en los márgenes operativos.</p>
        <p class="tabular">${!metrics.constructionCents ? 'Captura el costo de construcción para ver la estimación.'
          : !metrics.recoveryRemainingCents ? 'Construcción recuperada. La cuota de referencia queda libre.'
          : `Falta ${formatMoney(metrics.recoveryRemainingCents, currency)}. ${metrics.recoveryMonthsLeft ? `Con la cuota de este mes: unos ${metrics.recoveryMonthsLeft} meses. Después, esa cuota quedaría libre.` : 'Aún no hay cuota este mes para estimar el plazo.'}`}</p>
        <form id="capex-form" class="form-grid form-grid--2">
          <div class="field">
            <label for="capex-construction">Costo de construcción (MXN)</label>
            <input id="capex-construction" type="text" inputmode="decimal" value="${(capex.constructionCostCents / 100).toFixed(2)}" />
          </div>
          <div class="field">
            <label for="capex-furniture">Mobiliario estimado histórico (MXN)</label>
            <input id="capex-furniture" type="text" inputmode="decimal" value="${(capex.furnitureEstimatedCents / 100).toFixed(2)}" />
          </div>
          <div class="field">
            <label for="capex-mode">Modo de cuota de referencia</label>
            <select id="capex-mode">
              <option value="porcentaje_ingreso" ${capex.recoveryMode === 'porcentaje_ingreso' ? 'selected' : ''}>Porcentaje sobre ingreso neto</option>
              <option value="monto_mensual_fijo" ${capex.recoveryMode === 'monto_mensual_fijo' ? 'selected' : ''}>Monto fijo mensual (MXN)</option>
            </select>
          </div>
          <div class="field">
            <label for="capex-value">Valor (% o MXN)</label>
            <input id="capex-value" type="text" inputmode="decimal" value="${esc(capex.recoveryValue)}" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="capex-notes">Notas de referencia</label>
            <input id="capex-notes" type="text" value="${esc(capex.notes || '')}" />
          </div>
          <div style="grid-column:1/-1;">
            <button type="submit" class="btn btn--primary">Guardar referencia</button>
          </div>
        </form>
      </article>
    `;
    return;
  }

  // Ajustes y personalización
  const s = state.settings;
  container.innerHTML = `
    <article class="card">
      <h2 class="card__title">Apariencia y preferencias</h2>
      <form id="settings-form" class="form-grid form-grid--2">
        <div class="field">
          <label for="set-theme">Paleta de colores</label>
          <select id="set-theme">
            <option value="salvia" ${s.theme === 'salvia' ? 'selected' : ''}>Crema Salvia</option>
            <option value="lavanda" ${s.theme === 'lavanda' ? 'selected' : ''}>Bruma Lavanda</option>
            <option value="lino" ${s.theme === 'lino' ? 'selected' : ''}>Lino Cálido</option>
            <option value="grafito" ${s.theme === 'grafito' ? 'selected' : ''}>Noche Grafito</option>
          </select>
        </div>
        <div class="field">
          <label for="set-density">Densidad de listas</label>
          <select id="set-density">
            <option value="comfortable" ${s.density === 'comfortable' ? 'selected' : ''}>Cómoda</option>
            <option value="compact" ${s.density === 'compact' ? 'selected' : ''}>Compacta</option>
          </select>
        </div>
        <div class="field">
          <label for="set-cleaning">Costo base imputado limpieza (MXN)</label>
          <input id="set-cleaning" type="text" inputmode="decimal" value="${(s.baseCleaningCostCents / 100).toFixed(2)}" />
        </div>
        <div class="field">
          <label for="set-backup-days">Recordatorio respaldo (días)</label>
          <input id="set-backup-days" type="number" min="1" max="180" value="${esc(s.backupReminderDays)}" />
        </div>
        <div class="field" style="grid-column:1/-1;">
          <label for="set-channels">Canales de ingreso (separados por coma)</label>
          <input id="set-channels" type="text" value="${esc(s.channels.join(', '))}" />
        </div>
        <div class="field" style="grid-column:1/-1;">
          <label for="set-categories">Categorías de gasto (separadas por coma)</label>
          <input id="set-categories" type="text" value="${esc(s.expenseCategories.join(', '))}" />
        </div>
        <div class="field" style="grid-column:1/-1;">
          <label for="set-checklist">Checklist de limpieza (separado por coma)</label>
          <input id="set-checklist" type="text" value="${esc(s.checklistTemplate.join(', '))}" />
        </div>
        <div style="grid-column:1/-1;">
          <button type="submit" class="btn btn--primary">Guardar ajustes</button>
        </div>
      </form>
    </article>

    <article class="card">
      <h2 class="card__title">Respaldo y exportación</h2>
      <div class="toolbar">
        <button type="button" class="btn btn--primary" data-action="export-json">${icon('download', 16)} Exportar JSON</button>
        <label class="btn btn--ghost" style="cursor:pointer;">
          ${icon('upload', 16)} Importar JSON
          <input type="file" id="input-import-json" accept="application/json" class="hidden" />
        </label>
        <button type="button" class="btn btn--ghost" data-action="export-csv">Exportar CSV</button>
        <button type="button" class="btn btn--ghost" onclick="window.print()">Imprimir</button>
        <button type="button" class="btn btn--ghost" data-action="clear-cache">Actualizar archivos</button>
      </div>
      <p class="row-item__meta tabular">Versión 1.2.0 · Último respaldo: ${esc(state.lastBackupAt ? state.lastBackupAt.slice(0, 10) : 'Nunca')}</p>
    </article>
  `;
}

export function openModal({ title, bodyHtml, footerHtml, onSubmit }) {
  const backdrop = document.getElementById('modal-backdrop');
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = bodyHtml;
  document.getElementById('modal-footer').innerHTML = footerHtml;
  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden', 'false');

  const form = document.getElementById('modal-body').querySelector('form');
  const submitBtn = document.getElementById('modal-footer').querySelector('[type="submit"]');
  if (submitBtn && form) {
    submitBtn.onclick = () => form.requestSubmit();
    form.onsubmit = (e) => {
      e.preventDefault();
      if (onSubmit) onSubmit(new FormData(form), form);
    };
  }
}

export function closeModal() {
  const backdrop = document.getElementById('modal-backdrop');
  backdrop.classList.add('hidden');
  backdrop.setAttribute('aria-hidden', 'true');
}

const toastQueue = [];
let toast = null;

// Un solo aviso a la vez, siempre en el mismo lugar
export function showToast(message, undoCallback = null) {
  if (!undoCallback && (toast?.message === message || toastQueue.some((t) => t.message === message))) return;
  toastQueue.push({ message, undoCallback });
  if (toastQueue.length > 3) toastQueue.shift();
  if (!toast) nextToast();
  else if (!toast.undoCallback) toast.close(900);
}

function nextToast() {
  const item = toastQueue.shift();
  if (!item) { toast = null; return; }
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(item.message)}</span>`;
  let timer;
  let closed = false;
  const close = (delay) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (closed) return;
      closed = true;
      el.classList.add('toast--out');
      setTimeout(() => { el.remove(); nextToast(); }, 220);
    }, delay);
  };
  if (item.undoCallback) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn--sm btn--ghost';
    btn.textContent = 'Deshacer';
    btn.onclick = () => { btn.disabled = true; item.undoCallback(); close(0); };
    el.appendChild(btn);
  }
  toast = { ...item, close };
  document.getElementById('toast-region').appendChild(el);
  close(item.undoCallback ? 5000 : toastQueue.length ? 1500 : 2800);
}
