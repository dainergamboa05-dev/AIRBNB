// Une los datos locales con los de la nube sin perder registros.
const LISTS = ['incomes', 'guests', 'expenses', 'payables', 'inventory', 'cleanings'];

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
  const mine = local.settings.updatedAt || '';
  const theirs = remote.settings.updatedAt || '';
  const useRemote = theirs > mine || (theirs === mine && canon(remote.settings) !== canon(defaults.settings));
  out.settings = useRemote ? remote.settings : local.settings;
  out.lastBackupAt = [local.lastBackupAt, remote.lastBackupAt].filter(Boolean).sort().pop() || null;
  return out;
}
