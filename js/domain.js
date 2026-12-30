export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseMoneyToCents(input) {
  let clean = String(input ?? '').replace(/[^\d,.-]/g, '');
  // 1,500 o 1,500.00: la coma separa miles. 250,50: la coma es decimal.
  if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(clean)) clean = clean.replace(/,/g, '');
  else clean = clean.replace(',', '.');
  const num = Number(clean);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export function formatMoney(cents, currency = 'MXN') {
  const value = (Number(cents) || 0) / 100;
  try {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(value);
  } catch {
    return `$${value.toFixed(2)} ${currency}`;
  }
}

export function makeId(prefix = 'id') {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function isActive(item) {
  return Boolean(item) && !item.deletedAt;
}

export function matchesPeriod(dateStr, filter = {}) {
  if (!dateStr) return false;
  if (filter.month && !dateStr.startsWith(filter.month)) return false;
  if (filter.year && !dateStr.startsWith(filter.year)) return false;
  if (filter.from && dateStr < filter.from) return false;
  if (filter.to && dateStr > filter.to) return false;
  return true;
}

export function computeDashboardMetrics(state, filter = {}) {
  const search = (filter.query || '').trim().toLowerCase();

  const incomes = state.incomes.flatMap(nightly).filter((i) => {
    if (!isActive(i)) return false;
    if (filter.channel && filter.channel !== 'ALL' && i.channel !== filter.channel) return false;
    if (!matchesPeriod(i.date, filter)) return false;
    if (search) {
      const guest = state.guests.find((g) => g.id === i.guestId);
      const hay = `${i.channel} ${i.notes || ''} ${guest?.name || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const expenses = state.expenses.filter((e) => {
    if (!isActive(e)) return false;
    if (!matchesPeriod(e.date, filter)) return false;
    if (search) {
      const hay = `${e.category} ${e.concept} ${e.notes || ''} ${e.thirdPartyName || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const cleanings = state.cleanings.filter((c) => {
    if (!isActive(c)) return false;
    return matchesPeriod(c.date, filter);
  });

  const totalIncomeCents = incomes.reduce((s, i) => s + (i.amountCents || 0), 0);
  const totalExpenseCents = expenses.reduce((s, e) => s + (e.amountCents || 0), 0);
  const cashFlowCents = totalIncomeCents - totalExpenseCents;
  const imputedCleaningCents = cleanings.reduce((s, c) => s + (c.imputedCostCents || 0), 0);
  const operatingProfitCents = cashFlowCents - imputedCleaningCents;

  const pendingPayables = state.payables.filter((p) => isActive(p) && p.status === 'pendiente');
  const pendingPayableCents = pendingPayables.reduce((s, p) => s + (p.amountCents || 0), 0);

  const lowStockItems = state.inventory.filter((it) => isActive(it) && Number(it.currentUnits) <= Number(it.minUnits));

  const backupDaysAgo = state.lastBackupAt
    ? Math.floor((Date.now() - Date.parse(state.lastBackupAt)) / 86400000)
    : null;

  const recentFeed = [
    ...[...incomes.reduce((map, n) => map.set(n.id, { ...n, date: n.checkIn || n.date, amountCents: n.amountCents + (map.get(n.id)?.amountCents || 0) }), new Map()).values()].map((i) => ({ kind: 'income', date: i.date, createdAt: i.createdAt, data: i })),
    ...expenses.map((e) => ({ kind: 'expense', date: e.date, createdAt: e.createdAt, data: e }))
  ].sort((a, b) => (b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || '')));

  return {
    totalIncomeCents,
    totalExpenseCents,
    cashFlowCents,
    imputedCleaningCents,
    operatingProfitCents,
    pendingPayableCents,
    pendingPayablesCount: pendingPayables.length,
    lowStockCount: lowStockItems.length,
    lowStockItems,
    backupDaysAgo,
    recentFeed
  };
}

export function getGuestStayCount(state, guestId) {
  return state.incomes.filter((i) => isActive(i) && i.guestId === guestId).length;
}

export function monthlySummary(state, limit = 12) {
  const months = new Map();
  const add = (list, key) => list.filter(isActive).forEach((x) => {
    const month = x.date.slice(0, 7);
    const row = months.get(month) || { month, income: 0, expense: 0 };
    row[key] += x.amountCents || 0;
    months.set(month, row);
  });
  add(state.incomes.flatMap(nightly), 'income');
  add(state.expenses, 'expense');
  add(state.replacements.filter((x) => x.reserveId), 'expense');
  return [...months.values()]
    .sort((a, b) => b.month.localeCompare(a.month))
    .slice(0, limit)
    .map((r) => ({ ...r, left: r.income - r.expense }));
}

// Reparte el ingreso entre las noches de la estancia (el día de salida no cuenta)
export function nightly(i) {
  const start = Date.parse(i.checkIn), n = Math.round((Date.parse(i.checkOut) - start) / 86400000);
  if (!(n > 0)) return [i];
  const part = (k) => Math.round((i.amountCents * k) / n);
  return Array.from({ length: n }, (_, k) => ({ ...i, date: new Date(start + k * 86400000).toISOString().slice(0, 10), amountCents: part(k + 1) - part(k) }));
}

// Fondo: una sola alcancía
export function fundSpends(state) {
  return [...state.expenses.map((x) => ({ ...x, col: 'expenses', name: x.concept })), ...state.replacements.map((x) => ({ ...x, col: 'replacements' }))]
    .filter((x) => isActive(x) && x.reserveId);
}
const idx = (d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
// Cuota vigente en cada mes: los cambios no afectan lo ya apartado
const rate = (r, m) => {
  const v = [...(r.history || [])].reverse().find((h) => idx(h.from) <= m) || r.history?.[0] || r;
  return v.amountCents / (v.everyYears * 12);
};

// Saldo al cierre de un mes. Nunca baja de cero: lo que falte salió de tu bolsillo
export function fundBalance(state, until = '9999-12') {
  const items = state.reserves.filter(isActive);
  const spends = fundSpends(state);
  const adjusts = state.replacements.filter((x) => isActive(x) && x.adjust);
  const all = [...items.map((r) => r.startDate), ...spends.map((x) => x.date), ...adjusts.map((x) => x.date)].map(idx);
  const today = idx(todayISO());
  const last = Math.min(idx(until), Math.max(today, ...all));
  let balance = 0;
  for (let m = Math.min(...all); m <= last; m++) {
    if (m <= today) balance += items.reduce((s, r) => s + (idx(r.startDate) <= m ? rate(r, m) : 0), 0);
    balance += adjusts.filter((x) => idx(x.date) === m).reduce((s, x) => s + x.adjust, 0);
    balance = Math.max(0, balance - spends.filter((x) => idx(x.date) === m).reduce((s, x) => s + x.amountCents, 0));
  }
  return Math.round(balance);
}

export const reserveAside = (state, month) => idx(month) > idx(todayISO()) ? 0
  : Math.round(state.reserves.filter(isActive).reduce((s, r) => s + (idx(r.startDate) <= idx(month) ? rate(r, idx(month)) : 0), 0));

export function reserveSummary(state) {
  const items = state.reserves.filter(isActive).map((r) => {
    const last = fundSpends(state).filter((x) => x.reserveId === r.id).sort((a, b) => b.date.localeCompare(a.date))[0];
    const due = new Date(Date.parse(last?.date || r.startDate) + r.everyYears * 365.25 * 86400000).toISOString().slice(0, 10);
    return { ...r, monthly: Math.round(r.amountCents / (r.everyYears * 12)), due, over: last?.amountCents > r.amountCents };
  });
  return { items, monthly: items.reduce((s, x) => s + x.monthly, 0), balance: fundBalance(state, todayISO().slice(0, 7)) };
}
