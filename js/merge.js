// Une los datos locales con los de la nube sin perder registros.
const LISTS = ['incomes', 'guests', 'expenses', 'payables', 'inventory', 'cleanings', 'reserves', 'replacements'];

export function canon(value) {
  if (Array.isArray(value)) {
    const items = value.every((x) => x && x.id) ? [...value].sort((a, b) => a.id.localeCompare(b.id)) : value;
    return `[${items.map(canon).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canon(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function mergeStates(local, remote, defaults) {
  if (!remote) return local;
  const out = { ...local };
  for (const name of LISTS) {
    const byId = new Map(local[name].map((x) => [x.id, x]));
    for (const item of remote[name]) {
      const mine = byId.get(item.id);
      // El cambio más reciente gana; los borrados también cuentan como cambio
      if (!mine || (item.updatedAt || '') >= (mine.updatedAt || '')) byId.set(item.id, item);
    }
    out[name] = [...byId.values()];
  }
  // Cada ajuste se fusiona por separado
  const L = local.settings, R = remote.settings;
  const settings = { ...L }, stamps = { ...L.stamps };
  for (const k of Object.keys(R)) {
    if (k === 'stamps' || k === 'updatedAt') continue;
    const a = L.stamps?.[k] || '', b = R.stamps?.[k] || '';
    let useRemote = b > a;
    if (a === b) {
      const def = canon(defaults.settings[k]);
      useRemote = canon(L[k]) === def || (canon(R[k]) !== def && (R.updatedAt || '') >= (L.updatedAt || ''));
    }
    if (useRemote) settings[k] = R[k];
    if (b > a) stamps[k] = b;
  }
  if (Object.keys(stamps).length) settings.stamps = stamps;
  const at = [L.updatedAt, R.updatedAt].filter(Boolean).sort().pop();
  if (at) settings.updatedAt = at;
  out.settings = settings;
  out.lastBackupAt = [local.lastBackupAt, remote.lastBackupAt].filter(Boolean).sort().pop() || null;
  return out;
}
