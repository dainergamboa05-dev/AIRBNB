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
  const includeHist = filter.includeHistorical !== false;
  const search = (filter.query || '').trim().toLowerCase();

  const incomes = state.incomes.filter((i) => {
    if (!isActive(i)) return false;
    if (!includeHist && i.isHistorical) return false;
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
    if (!includeHist && e.isHistorical) return false;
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

  const capex = state.settings.capex;
  const allTimeIncomeCents = state.incomes.filter(isActive).reduce((s, i) => s + (i.amountCents || 0), 0);
  const constructionCents = capex.constructionCostCents || 0;
  const allTimeExpenseCents = state.expenses.filter(isActive).reduce((s, e) => s + (e.amountCents || 0), 0);
  const recoveredCents = Math.max(0, allTimeIncomeCents - allTimeExpenseCents);
  const recoveryPct = constructionCents > 0 ? Math.min(100, (recoveredCents / constructionCents) * 100) : 0;

  const monthlyNonHistIncome = state.incomes
    .filter((i) => isActive(i) && !i.isHistorical && matchesPeriod(i.date, filter))
    .reduce((s, i) => s + (i.amountCents || 0), 0);

  const recoveryQuotaCents = capex.recoveryMode === 'monto_mensual_fijo'
    ? Math.round((Number(capex.recoveryValue) || 0) * 100)
    : Math.round(monthlyNonHistIncome * ((Number(capex.recoveryValue) || 0) / 100));

  const monthIncome = state.incomes
    .filter((i) => isActive(i) && !i.isHistorical && i.date.startsWith(todayISO().slice(0, 7)))
    .reduce((s, i) => s + (i.amountCents || 0), 0);
  const value = Number(capex.recoveryValue) || 0;
  const monthQuota = capex.recoveryMode === 'monto_mensual_fijo' ? value * 100 : monthIncome * (value / 100);
  const recoveryRemainingCents = Math.max(0, constructionCents - recoveredCents);
  const recoveryMonthsLeft = monthQuota > 0 ? Math.ceil(recoveryRemainingCents / monthQuota) : null;

  const backupDaysAgo = state.lastBackupAt
    ? Math.floor((Date.now() - Date.parse(state.lastBackupAt)) / 86400000)
    : null;

  const recentFeed = [
    ...incomes.map((i) => ({ kind: 'income', date: i.date, createdAt: i.createdAt, data: i })),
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
    allTimeIncomeCents,
    constructionCents,
    recoveryPct,
    recoveryQuotaCents,
    backupDaysAgo,
    recoveryRemainingCents,
    recoveredCents,
    recoveryMonthsLeft,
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
  add(state.incomes, 'income');
  add(state.expenses, 'expense');
  return [...months.values()]
    .sort((a, b) => b.month.localeCompare(a.month))
    .slice(0, limit)
    .map((r) => ({ ...r, left: r.income - r.expense }));
}
