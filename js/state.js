import { loadState, saveState } from './storage.js';
export { loadError } from './storage.js';
import { makeId, todayISO } from './domain.js';

let _state = loadState();
const _listeners = new Set();

export function getState() {
  return _state;
}

export function subscribe(fn) {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

function commit() {
  const result = saveState(_state);
  _listeners.forEach((fn) => fn(_state));
  if (!result.ok) setTimeout(() => window.dispatchEvent(new CustomEvent('va:save-error')), 0);
}

export function replaceState(nextState) {
  _state = nextState;
  commit();
}

export function updateSettings(patch) {
  const now = new Date().toISOString();
  const stamps = { ..._state.settings.stamps };
  for (const k of Object.keys(patch)) {
    if (JSON.stringify(patch[k]) !== JSON.stringify(_state.settings[k])) stamps[k] = now;
  }
  _state = { ..._state, settings: { ..._state.settings, ...patch, stamps, updatedAt: now } };
  commit();
}

// Restaurar: el respaldo gana también frente a la nube
export function restoreState(backup) {
  const now = new Date().toISOString();
  const next = { ...backup };
  for (const [name, list] of Object.entries(backup)) {
    if (!Array.isArray(list)) continue;
    const ids = new Set(list.map((x) => x.id));
    next[name] = [
      ...list.map((x) => ({ ...x, updatedAt: now })),
      ..._state[name].filter((x) => !ids.has(x.id)).map((x) => ({ ...x, deletedAt: x.deletedAt || now, updatedAt: now }))
    ];
  }
  const stamps = Object.fromEntries(Object.keys(backup.settings).filter((k) => k !== 'stamps').map((k) => [k, now]));
  next.settings = { ...backup.settings, stamps, updatedAt: now };
  replaceState(next);
}

export function upsertRecord(collection, payload) {
  const now = new Date().toISOString();
  const list = [..._state[collection]];
  let record;

  if (payload.id) {
    const idx = list.findIndex((x) => x.id === payload.id);
    if (idx >= 0) {
      record = { ...list[idx], ...payload, updatedAt: now };
      list[idx] = record;
    }
  }
  if (!record) {
    record = {
      ...payload,
      id: makeId(collection.slice(0, 3)),
      createdAt: now,
      updatedAt: now,
      deletedAt: null
    };
    list.unshift(record);
  }

  _state = { ..._state, [collection]: list };

  // Sincronización Gasto -> Cuenta por pagar a tercero (sin doble conteo)
  if (collection === 'expenses') {
    const payables = [..._state.payables];
    const pIdx = payables.findIndex((p) => p.expenseId === record.id && !p.deletedAt);
    if (record.paidByThirdParty && record.thirdPartyName) {
      if (pIdx >= 0) {
        payables[pIdx] = {
          ...payables[pIdx],
          personName: record.thirdPartyName,
          concept: record.concept,
          amountCents: record.amountCents,
          date: record.date,
          updatedAt: now
        };
      } else {
        payables.unshift({
          id: makeId('pay'),
          expenseId: record.id,
          personName: record.thirdPartyName,
          concept: record.concept,
          amountCents: record.amountCents,
          date: record.date,
          status: 'pendiente',
          settledDate: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null
        });
      }
      _state = { ..._state, payables };
    } else if (pIdx >= 0) {
      payables[pIdx] = { ...payables[pIdx], deletedAt: now, updatedAt: now };
      _state = { ..._state, payables };
    }
  }

  commit();
  return record;
}

export function softDelete(collection, id) {
  const now = new Date().toISOString();
  const list = _state[collection].map((x) => (x.id === id ? { ...x, deletedAt: now, updatedAt: now } : x));
  const next = { ..._state, [collection]: list };

  let linkedPayableId = null;
  if (collection === 'expenses') {
    const linked = _state.payables.find((p) => p.expenseId === id && !p.deletedAt);
    if (linked) {
      linkedPayableId = linked.id;
      next.payables = _state.payables.map((p) =>
        p.id === linked.id ? { ...p, deletedAt: now, updatedAt: now } : p
      );
    }
  }

  _state = next;
  commit();
  return { collection, id, linkedPayableId };
}

export function undoDelete(token) {
  if (!token) return;
  const now = new Date().toISOString();
  const list = _state[token.collection].map((x) =>
    x.id === token.id ? { ...x, deletedAt: null, updatedAt: now } : x
  );
  const next = { ..._state, [token.collection]: list };
  if (token.linkedPayableId) {
    next.payables = _state.payables.map((p) =>
      p.id === token.linkedPayableId ? { ...p, deletedAt: null, updatedAt: now } : p
    );
  }
  _state = next;
  commit();
}

export function togglePayableStatus(id) {
  const now = new Date().toISOString();
  const payables = _state.payables.map((p) => {
    if (p.id !== id) return p;
    const isPaid = p.status === 'pagado';
    return {
      ...p,
      status: isPaid ? 'pendiente' : 'pagado',
      settledDate: isPaid ? null : todayISO(),
      updatedAt: now
    };
  });
  _state = { ..._state, payables };
  commit();
}

export function markBackupNow() {
  _state = { ..._state, lastBackupAt: new Date().toISOString() };
  commit();
}
