// Informe económico en PDF (sin nombres de personas ni notas)
import { createPdf } from './pdf.js';
import { formatMoney, isActive, nightly, todayISO, fundBalance, fundSpends, reserveSummary } from './domain.js';
import { getState } from './state.js';
import { openModal, closeModal, showToast } from './ui.js';

const NAMES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const label = (m) => `${NAMES[m.slice(5) - 1]} ${m.slice(0, 4)}`;
const shift = (m, n) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1)).toISOString().slice(0, 7);
const sum = (list) => list.reduce((s, x) => s + x.amountCents, 0);
const group = (list, key) => Object.entries(list.reduce((o, x) => ({ ...o, [x[key]]: (o[x[key]] || 0) + x.amountCents }), {})).sort((a, b) => b[1] - a[1]);

export function buildReport(state, from, to) {
  const money = (c) => formatMoney(c, state.settings.currency || 'MXN');
  const inRange = (x) => x.date.slice(0, 7) >= from && x.date.slice(0, 7) <= to;
  const nights = state.incomes.filter(isActive).flatMap(nightly).filter(inRange);
  const expenses = [...state.expenses.filter(isActive), ...fundSpends(state).filter((x) => x.col === 'replacements').map((x) => ({ ...x, concept: x.name }))]
    .filter(inRange).map((x) => ({ ...x, category: x.category || 'Fondo' })).sort((a, b) => a.date.localeCompare(b.date));
  const calc = (a, b) => {
    const within = (x) => x.date.slice(0, 7) >= a && x.date.slice(0, 7) <= b;
    const n = nights.filter(within), income = sum(n), spent = sum(expenses.filter(within));
    const fund = fundBalance(state, b) - fundBalance(state, shift(a, -1));
    return { income, spent, real: income - spent, fund, free: income - spent - fund, nights: new Set(n.map((x) => x.date)).size };
  };
  const days = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
  const months = [];
  for (let m = from; m <= to && months.length < 240; m = shift(m, 1)) months.push({ m, ...calc(m, m) });
  const total = calc(from, to), totalDays = months.reduce((s, x) => s + days(x.m), 0);
  const fund = reserveSummary(state);
  const pdf = createPdf();

  pdf.text('Vista Alta', 48, 26, true); pdf.space(22);
  pdf.text(`Informe económico · ${label(from)} a ${label(to)}`, 48, 12, false, 0.4); pdf.space(16);
  pdf.text(`Generado el ${todayISO()}`, 48, 9, false, 0.55); pdf.space(16);
  if (to >= todayISO().slice(0, 7)) pdf.paragraph('Nota: el periodo incluye meses sin terminar; sus cifras pueden cambiar.');

  pdf.heading('1. Resumen');
  pdf.table([['Concepto', 130], ['Importe', 110, true], ['', 20], ['Qué significa', 239]], [
    ['Entró', money(total.income), '', 'Dinero recibido por las reservas'],
    ['Gasté', money(total.spent), '', 'Todo lo pagado, incluido lo del Fondo'],
    ['Real', money(total.real), '', 'Entró menos Gasté'],
    ['Fondo', money(total.fund), '', 'Cambio de lo reservado en el periodo'],
    ['Libre', money(total.free), '', 'Real menos Fondo: disponible']
  ]);
  pdf.paragraph(`Por cada 100 pesos que entraron, quedaron libres ${total.income ? Math.round((total.free / total.income) * 100) : 0}. Promedio libre por mes: ${money(Math.round(total.free / months.length))} (${months.length} meses).`);
  pdf.paragraph(`Ocupación: ${total.nights} noches de ${totalDays} (${Math.round((total.nights / totalDays) * 100)}%). Ingreso promedio por noche rentada: ${money(total.nights ? Math.round(total.income / total.nights) : 0)}.`);
  const cleaning = state.cleanings.filter((c) => isActive(c) && inRange(c)).reduce((s, c) => s + (c.imputedCostCents || 0), 0);
  pdf.paragraph(`Valor estimado de las limpiezas propias: ${money(cleaning)} (informativo, no se pagó ni se resta).`);

  pdf.heading('2. Mes por mes');
  pdf.paragraph('Cada reserva se reparte por noches entre los meses que abarca. Un Fondo negativo indica que ese mes se usó más de lo que se apartó.');
  pdf.table([['Mes', 62], ['Entró', 78, true], ['Gasté', 74, true], ['Real', 78, true], ['Fondo', 72, true], ['Libre', 78, true], ['Noches', 57, true]],
    months.map((x) => [label(x.m), money(x.income), money(x.spent), money(x.real), money(x.fund), money(x.free), x.nights]));

  pdf.heading('3. De dónde vino y en qué se fue');
  pdf.table([['Canal de ingreso', 360], ['Importe', 139, true]], group(nights, 'channel').map(([k, v]) => [k, money(v)]));
  pdf.table([['Categoría de gasto', 360], ['Importe', 139, true]], group(expenses, 'category').map(([k, v]) => [k, money(v)]));

  pdf.heading('4. Detalle de reservas');
  const stays = [...nights.reduce((map, n) => map.set(n.id, { ...n, date: n.checkIn || n.date, part: n.amountCents + (map.get(n.id)?.part || 0), count: 1 + (map.get(n.id)?.count || 0) }), new Map()).values()].sort((a, b) => a.date.localeCompare(b.date));
  pdf.table([['Entrada', 90], ['Salida', 90], ['Noches', 60, true], ['', 20], ['Canal', 130], ['Importe', 109, true]],
    stays.map((x) => [x.date, x.checkOut || '-', x.count, '', x.channel, money(x.part)]));

  pdf.heading('5. Detalle de gastos');
  pdf.table([['Fecha', 75], ['Concepto', 190], ['Categoría', 135], ['Fondo', 34], ['Importe', 65, true]],
    expenses.map((x) => [x.date, x.concept, x.category, x.reserveId ? 'Sí' : 'No', money(x.amountCents)]));
  const owed = sum(state.payables.filter((p) => isActive(p) && p.status === 'pendiente'));
  pdf.paragraph(`Pendiente de reembolsar a terceros al día de hoy: ${money(owed)}.`);

  pdf.heading('6. Fondo de mantenimiento y reposición');
  pdf.paragraph('Dinero que se aparta cada mes para cambios futuros. Es una sola bolsa para todos los conceptos.');
  pdf.paragraph(`Saldo actual: ${money(fund.balance)}. Se aparta cada mes para las cosas: ${money(fund.monthly)}, más las amenidades de cada reserva.`, 11, 0.12);
  pdf.paragraph(`Gastado del Fondo: ${money(fund.spent)}. Desgaste de las cosas actuales: ${money(fund.saved)}. Colchón (saldo menos desgaste; negativo significa que falta): ${money(fund.balance - fund.saved)}.`);
  pdf.table([['Concepto', 170], ['Costo estimado', 100, true], ['Cada (años)', 80, true], ['Al mes', 80, true], ['Toca', 69, true]],
    fund.items.map((r) => [r.detail ? `${r.name} · ${r.detail}` : r.name, money(r.amountCents), r.everyYears, money(r.monthly), r.due.slice(0, 7)]));
  pdf.save(`vista-alta-informe-${from}-a-${to}.pdf`);
}

function ask() {
  const state = getState();
  const now = todayISO().slice(0, 7);
  const first = state.incomes.concat(state.expenses).filter(isActive).map((x) => x.checkIn || x.date).sort()[0]?.slice(0, 7) || now;
  openModal({
    title: 'Exportar informe',
    bodyHtml: `<form class="form-grid"><div class="field"><label>Desde</label><input name="from" type="month" required value="${first}" /></div><div class="field"><label>Hasta</label><input name="to" type="month" required value="${now}" /></div></form>`,
    footerHtml: '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">Descargar PDF</button>',
    onSubmit: (fd) => {
      if (fd.get('from') > fd.get('to')) return showToast('Revisa el rango de meses.');
      buildReport(getState(), fd.get('from'), fd.get('to'));
      closeModal();
    }
  });
}

globalThis.document?.addEventListener?.('click', (e) => { if (e.target.closest('[data-report]')) ask(); });
