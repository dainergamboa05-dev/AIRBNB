// Promedio mensual entre dos meses
import { formatMoney, isActive, nightly, todayISO, fundBalance, fundSpends, reserveAside } from './domain.js';
import { getState } from './state.js';

let from = '', to = '';
const NAMES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const label = (m) => `${NAMES[m.slice(5) - 1]} ${m.slice(0, 4)}`;
const shift = (m, n) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1)).toISOString().slice(0, 7);

function monthData(state, m) {
  const sum = (list) => list.reduce((s, x) => s + x.amountCents, 0);
  const inMonth = (x) => isActive(x) && x.date.startsWith(m);
  const nights = state.incomes.filter(isActive).flatMap(nightly).filter((n) => n.date.startsWith(m));
  const income = sum(nights);
  const paid = sum(state.expenses.filter(inMonth)) + sum(fundSpends(state).filter((x) => x.col === 'replacements' && inMonth(x)));
  const adjust = state.replacements.filter((x) => inMonth(x) && x.adjust).reduce((s, x) => s + x.adjust, 0);
  const aside = reserveAside(state, m);
  // Lo pagado con el Fondo no cuenta en Gasté: ya está en el apartado
  const spent = paid + fundBalance(state, m) - fundBalance(state, shift(m, -1)) - aside - adjust;
  return { m, income, spent, aside, free: income - spent - aside, nights: new Set(nights.map((n) => n.date)).size, days: new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate() };
}

export function averageCard(state) {
  const first = state.incomes.filter(isActive).map((i) => i.checkIn || i.date).sort()[0];
  const start = from || (first ? (first.endsWith('-01') ? first.slice(0, 7) : shift(first.slice(0, 7), 1)) : '');
  const end = to || shift(todayISO().slice(0, 7), -1);
  const months = [];
  for (let m = start; m && m <= end && months.length < 120; m = shift(m, 1)) months.push(monthData(state, m));
  const total = (k) => months.reduce((s, x) => s + x[k], 0);
  const avg = (k) => formatMoney(Math.round(total(k) / months.length), state.settings.currency || 'MXN');
  const ranked = [...months].sort((a, b) => b.free - a.free);
  const fundStart = state.reserves.filter(isActive).map((r) => r.startDate.slice(0, 7)).sort()[0];
  return `<article class="card" id="avg-card">
    <h2 class="card__title">Promedio mensual</h2>
    <div class="toolbar"><label>Desde <input type="month" id="avg-from" value="${start}" /></label><label>Hasta <input type="month" id="avg-to" value="${end}" /></label></div>
    ${!months.length ? '<small class="row-item__meta">Elige un rango. Se necesita al menos un mes.</small>' : `
    <div class="sum"><span>Entró</span><strong>${avg('income')}</strong></div>
    <div class="sum"><span>Gasté</span><strong>− ${avg('spent')}</strong></div>
    <div class="sum"><span>Fondo</span><strong>− ${avg('aside')}</strong></div>
    <div class="sum sum--line"><span>Libre al mes</span><strong class="kpi__value">${avg('free')}</strong></div>
    <small class="row-item__meta">${months.length} ${months.length === 1 ? 'mes' : 'meses'} · Ocupación ${Math.round((total('nights') / total('days')) * 100)}% · Mejor: ${label(ranked[0].m)} · Más bajo: ${label(ranked.at(-1).m)}</small>
    <small class="row-item__meta">Aquí Gasté no incluye lo pagado con el Fondo.${fundStart && fundStart > start ? ` El Fondo empezó en ${label(fundStart)}: antes no se resta.` : ''}</small>`}
  </article>`;
}

globalThis.document?.addEventListener?.('change', (e) => {
  if (e.target.id !== 'avg-from' && e.target.id !== 'avg-to') return;
  if (e.target.id === 'avg-from') from = e.target.value;
  else to = e.target.value;
  document.getElementById('avg-card').outerHTML = averageCard(getState());
});
