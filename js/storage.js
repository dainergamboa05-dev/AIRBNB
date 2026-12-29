export const STORAGE_KEY = 'vista_alta_control_state_v1';
export const CURRENT_SCHEMA_VERSION = 1;

export function createDefaultState() {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastBackupAt: null,
    settings: {
      theme: 'salvia',
      density: 'comfortable',
      currency: 'MXN',
      baseCleaningCostCents: 25000,
      backupReminderDays: 15,
      channels: ['Airbnb', 'Directa'],
      expenseCategories: [
        'Consumibles y reposición',
        'Servicios y fijos',
        'Mantenimiento y equipamiento',
        'Limpieza (bolsillo)'
      ],
      checklistTemplate: [
        'Camas y blancos listos',
        'Baño y toallas revisados',
        'Pisos y aire acondicionado',
        'Amenidades (aguas, Kisses, papel)',
        'Revisión final y fotos'
      ],
    },
    incomes: [],
    guests: [],
    expenses: [],
    payables: [],
    inventory: [],
    cleanings: [],
    reserves: [],
    replacements: []
  };
}

export function migrateState(raw) {
  const base = createDefaultState();
  if (!raw || typeof raw !== 'object') return base;
  const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};

  // Se descarta la antigua inversión de construcción
  const { capex: _old, stamps, ...rest } = s;
  const { capex: _oldStamp, ...keptStamps } = stamps || {};

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastBackupAt: typeof raw.lastBackupAt === 'string' ? raw.lastBackupAt : null,
    settings: {
      ...base.settings,
      ...rest,
      ...(stamps && { stamps: keptStamps }),
      channels: Array.isArray(s.channels) && s.channels.length ? s.channels : base.settings.channels,
      expenseCategories: Array.isArray(s.expenseCategories) && s.expenseCategories.length ? s.expenseCategories : base.settings.expenseCategories,
      checklistTemplate: Array.isArray(s.checklistTemplate) && s.checklistTemplate.length ? s.checklistTemplate : base.settings.checklistTemplate
    },
    incomes: Array.isArray(raw.incomes) ? raw.incomes : [],
    guests: Array.isArray(raw.guests) ? raw.guests : [],
    expenses: Array.isArray(raw.expenses) ? raw.expenses : [],
    payables: Array.isArray(raw.payables) ? raw.payables : [],
    inventory: Array.isArray(raw.inventory) ? raw.inventory : [],
    cleanings: Array.isArray(raw.cleanings) ? raw.cleanings : [],
    reserves: Array.isArray(raw.reserves) ? raw.reserves : [],
    replacements: Array.isArray(raw.replacements) ? raw.replacements : []
  };
}

export let loadError = false;

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    return migrateState(JSON.parse(raw));
  } catch {
    loadError = true;
    try {
      localStorage.setItem(`${STORAGE_KEY}_copia_${Date.now()}`, localStorage.getItem(STORAGE_KEY));
    } catch { /* sin espacio para la copia */ }
    return createDefaultState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'No se pudo guardar localmente.' };
  }
}
