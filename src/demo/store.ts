// Demo database state: in memory, persisted to localStorage when available.
import { seedState } from './seed';
import type { DemoState, TableName } from './types';

const KEY = 'dst-demo-v1';
type Listener = (tables: TableName[]) => void;

let state: DemoState | null = null;
const listeners = new Set<Listener>();

function safeGet(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function save() {
  try {
    if (typeof localStorage !== 'undefined' && state) localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* private mode / quota: keep working in memory */
  }
}

function load(): DemoState | null {
  const raw = safeGet();
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as DemoState;
    return s && s.version === 1 && Array.isArray(s.products) ? s : null;
  } catch {
    return null;
  }
}

export function getState(): DemoState {
  if (!state) {
    state = load() ?? seedState();
    save();
  }
  return state;
}

/** Deep copy for all-or-nothing writes (JSON: works on old browsers). */
export const cloneState = (s: DemoState): DemoState => JSON.parse(JSON.stringify(s)) as DemoState;

export function commit(next: DemoState, tables: TableName[]) {
  state = next;
  save();
  notify(tables);
}

export function resetDemo() {
  state = seedState();
  save();
  notify(['products', 'stock_levels', 'stock_movements', 'orders', 'transfers']);
}

export function subscribe(fn: Listener) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function notify(tables: TableName[]) {
  for (const l of listeners) l(tables);
}

// Another tab changed the data → reload and tell this tab.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    const next = load();
    if (next) {
      state = next;
      notify(['products', 'stock_levels', 'stock_movements', 'orders', 'transfers']);
    }
  });
}

/** For tests only. */
export function __setState(s: DemoState | null) {
  state = s;
}
