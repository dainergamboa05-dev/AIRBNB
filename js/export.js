import { CURRENT_SCHEMA_VERSION, migrateState } from './storage.js';
import { isActive, todayISO } from './domain.js';

export function buildBackupPayload(state) {
  return {
    app: 'Vista Alta Control',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    counts: {
      incomes: state.incomes.filter(isActive).length,
      expenses: state.expenses.filter(isActive).length,
      guests: state.guests.filter(isActive).length,
      payables: state.payables.filter(isActive).length,
      inventory: state.inventory.filter(isActive).length,
      cleanings: state.cleanings.filter(isActive).length
    },
    data: state
  };
}

export function downloadJSON(state) {
  const payload = buildBackupPayload(state);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vista-alta-respaldo-${todayISO()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function parseBackupText(text) {
  const parsed = JSON.parse(text);
  const candidate = parsed && parsed.data ? parsed.data : parsed;
  if (!candidate || typeof candidate !== 'object' || !Array.isArray(candidate.incomes)) {
    throw new Error('El archivo no corresponde a un respaldo válido de Vista Alta Control.');
  }
  const migrated = migrateState(candidate);
  return {
    exportedAt: parsed.exportedAt || null,
    counts: {
      incomes: migrated.incomes.filter(isActive).length,
      expenses: migrated.expenses.filter(isActive).length,
      guests: migrated.guests.filter(isActive).length,
      payables: migrated.payables.filter(isActive).length,
      inventory: migrated.inventory.filter(isActive).length,
      cleanings: migrated.cleanings.filter(isActive).length
    },
    state: migrated
  };
}

export function downloadCSV(state) {
  const rows = [['Tipo', 'Fecha', 'Canal/Categoria', 'Concepto/Notas', 'Monto_MXN', 'Carga_Historica', 'Tercero', 'Entrada', 'Salida']];
  state.incomes.filter(isActive).forEach((i) => {
    rows.push(['Ingreso', i.date, i.channel, i.notes || '', (i.amountCents / 100).toFixed(2), i.isHistorical ? 'Si' : 'No', '', i.checkIn || '', i.checkOut || '']);
  });
  state.expenses.filter(isActive).forEach((e) => {
    rows.push(['Gasto', e.date, e.category, `${e.concept} ${e.notes || ''}`.trim(), (e.amountCents / 100).toFixed(2), e.isHistorical ? 'Si' : 'No', e.paidByThirdParty ? e.thirdPartyName : '', '', '']);
  });

  const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vista-alta-movimientos-${todayISO()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function syncThemeColorMeta() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const color = getComputedStyle(document.documentElement).getPropertyValue('--theme-color').trim();
  if (color) meta.setAttribute('content', color);
}
