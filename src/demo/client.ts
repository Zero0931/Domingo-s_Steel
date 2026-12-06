/* eslint-disable @typescript-eslint/no-explicit-any */
// A tiny stand-in for the Supabase client, covering exactly the calls this app makes.
// Reads are scoped like the RLS policies in 0002_rls.sql; stock writes go through engine.ts.
import { DemoDbError, RPCS, uuid } from './engine';
import { cloneState, commit, getState, resetDemo, subscribe } from './store';
import { DEMO_USERS } from './seed';
import type { DemoState, TableName } from './types';
import type { AppRole } from '@/types/db';

const SESSION_KEY = 'dst-demo-session';
const LATENCY = 120;
const delay = () => new Promise((r) => setTimeout(r, LATENCY));

type Result<T = any> = { data: T; error: any };

// ── Session ──────────────────────────────────────────────────────────
interface DemoSession {
  access_token: string;
  user: { id: string; email: string };
}
let memSession: DemoSession | null = null;
const authListeners = new Set<(evt: string, s: DemoSession | null) => void>();

function readSession(): DemoSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as DemoSession) : memSession;
  } catch {
    return memSession;
  }
}
function writeSession(s: DemoSession | null) {
  memSession = s;
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* in-memory only */
  }
  for (const l of authListeners) l(s ? 'SIGNED_IN' : 'SIGNED_OUT', s);
}

const me = () => {
  const s = readSession();
  return s ? getState().profiles.find((p) => p.id === s.user.id) ?? null : null;
};

const err = (message: string, code: string, details?: string) => ({ message, code, details: details ?? null, hint: null });
const denied = () => err('new row violates row-level security policy', '42501');

// ── Read scoping (mirrors RLS) ───────────────────────────────────────
function visibleRows(s: DemoState, table: TableName): any[] {
  const p = me();
  if (!p) return [];
  const rows = s[table] as any[];
  if (p.role !== 'staff') return rows;
  const branchOf = new Map(s.locations.map((l) => [l.id, l.branch_id]));
  const mine = (loc: string) => branchOf.get(loc) === p.branch_id;
  switch (table) {
    case 'stock_movements':
    case 'receipts':
    case 'orders':
    case 'production_runs':
      return rows.filter((r) => mine(r.location_id));
    case 'transfers':
      return rows.filter((r) => mine(r.from_location_id) || mine(r.to_location_id));
    case 'order_status_history':
    case 'order_items': {
      const ok = new Set(s.orders.filter((o) => mine(o.location_id)).map((o) => o.id));
      return rows.filter((r) => ok.has(r.order_id));
    }
    default:
      return rows;
  }
}

/** Embeds the related rows the app's select strings ask for. */
function embed(s: DemoState, table: TableName, rows: any[]): any[] {
  const prod = new Map(s.products.map((p) => [p.id, p]));
  const loc = new Map(s.locations.map((l) => [l.id, l]));
  const pick = (o: any, keys: string[]) => (o ? Object.fromEntries(keys.map((k) => [k, o[k]])) : null);
  if (table === 'stock_movements')
    return rows.map((m) => ({ ...m, product: pick(prod.get(m.product_id), ['sku', 'name', 'unit', 'category', 'price']), location: pick(loc.get(m.location_id), ['name', 'code']) }));
  if (table === 'orders')
    return rows.map((o) => ({
      ...o,
      location: pick(loc.get(o.location_id), ['name']),
      items: s.order_items.filter((i) => i.order_id === o.id).map((i) => ({ ...i, product: pick(prod.get(i.product_id), ['sku', 'name', 'unit']) })),
    }));
  if (table === 'transfers')
    return rows.map((t) => ({
      ...t,
      items: s.transfer_items.filter((i) => i.transfer_id === t.id).map((i) => ({ ...i, product: pick(prod.get(i.product_id), ['sku', 'name', 'unit']) })),
    }));
  return rows;
}

const cmp = (a: unknown, b: unknown) => {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  return (a as any) < (b as any) ? -1 : 1;
};

// ── Catalog writes (owner only, like the RLS write policies) ─────────
const WRITABLE: Partial<Record<TableName, 'owner'>> = { branches: 'owner', locations: 'owner', products: 'owner', profiles: 'owner' };
const UNIQUE: Partial<Record<TableName, string>> = { products: 'sku', branches: 'code', locations: 'code' };

function defaults(table: TableName, row: any) {
  const now = new Date().toISOString();
  if (table === 'products') return { id: uuid(), specs: {}, is_sample: false, is_active: true, subtype: null, finish: null, length_cm: null, width_cm: null, thickness_mm: null, gauge: null, reorder_level: 0, created_at: now, updated_at: now, ...row };
  if (table === 'locations' || table === 'branches') return { id: uuid(), is_active: true, created_at: now, ...row };
  return { id: uuid(), ...row };
}

// ── Query builder ────────────────────────────────────────────────────
class Query implements PromiseLike<Result> {
  private op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
  private filters: ((r: any) => boolean)[] = [];
  private orders: [string, boolean][] = [];
  private from_: number | null = null;
  private to_: number | null = null;
  private lim: number | null = null;
  private single = false;
  private payload: any = null;
  private conflict = '';

  constructor(private table: TableName) {}

  select() {
    return this;
  }
  eq(c: string, v: unknown) {
    this.filters.push((r) => String(r[c]) === String(v));
    return this;
  }
  in(c: string, vs: unknown[]) {
    const set = new Set(vs.map(String));
    this.filters.push((r) => set.has(String(r[c])));
    return this;
  }
  gte(c: string, v: unknown) {
    this.filters.push((r) => cmp(r[c], v) >= 0);
    return this;
  }
  lt(c: string, v: unknown) {
    this.filters.push((r) => cmp(r[c], v) < 0);
    return this;
  }
  order(c: string, o?: { ascending?: boolean }) {
    this.orders.push([c, o?.ascending !== false]);
    return this;
  }
  range(a: number, b: number) {
    this.from_ = a;
    this.to_ = b;
    return this;
  }
  limit(n: number) {
    this.lim = n;
    return this;
  }
  maybeSingle() {
    this.single = true;
    return this;
  }
  insert(p: any) {
    this.op = 'insert';
    this.payload = p;
    return this;
  }
  update(p: any) {
    this.op = 'update';
    this.payload = p;
    return this;
  }
  upsert(p: any, o?: { onConflict?: string }) {
    this.op = 'upsert';
    this.payload = p;
    this.conflict = o?.onConflict ?? 'id';
    return this;
  }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, bad?: ((e: any) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return this.run().then(ok, bad);
  }

  private async run(): Promise<Result> {
    await delay();
    try {
      return this.op === 'select' ? this.read() : this.write();
    } catch (e) {
      return { data: null, error: e instanceof DemoDbError ? err(e.message, e.code, e.details) : err(String((e as Error)?.message ?? e), 'DEMO') };
    }
  }

  private read(): Result {
    const s = getState();
    let rows = visibleRows(s, this.table).filter((r) => this.filters.every((f) => f(r)));
    if (this.orders.length) {
      rows = rows.slice().sort((a, b) => {
        for (const [c, asc] of this.orders) {
          const d = cmp(a[c], b[c]);
          if (d) return asc ? d : -d;
        }
        return 0;
      });
    }
    if (this.from_ !== null) rows = rows.slice(this.from_, (this.to_ ?? rows.length) + 1);
    if (this.lim !== null) rows = rows.slice(0, this.lim);
    const data = JSON.parse(JSON.stringify(embed(s, this.table, rows)));
    return { data: this.single ? data[0] ?? null : data, error: null };
  }

  private write(): Result {
    const p = me();
    if (!p || WRITABLE[this.table] !== p.role) return { data: null, error: denied() };
    const next = cloneState(getState());
    const rows = next[this.table] as any[];
    const uniq = UNIQUE[this.table];
    const checkUnique = (row: any) => {
      if (uniq && rows.some((r) => r !== row && r[uniq] === row[uniq])) {
        throw new DemoDbError(`duplicate key value violates unique constraint "${this.table}_${uniq}_key"`, undefined, '23505');
      }
    };

    if (this.op === 'update') {
      const targets = rows.filter((r) => this.filters.every((f) => f(r)));
      for (const r of targets) {
        if (this.table === 'profiles' && r.role === 'owner' && this.payload.role && this.payload.role !== 'owner' && !rows.some((x) => x !== r && x.role === 'owner')) {
          throw new DemoDbError('LAST_OWNER');
        }
        Object.assign(r, this.payload, this.table === 'products' ? { updated_at: new Date().toISOString() } : {});
        checkUnique(r);
      }
    } else {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload];
      for (const item of list) {
        const existing = this.op === 'upsert' ? rows.find((r) => r[this.conflict] === item[this.conflict]) : undefined;
        if (existing) Object.assign(existing, item, this.table === 'products' ? { updated_at: new Date().toISOString() } : {});
        else {
          const row = defaults(this.table, item);
          rows.push(row);
          checkUnique(row);
        }
      }
    }
    commit(next, [this.table]);
    return { data: null, error: null };
  }
}

// ── Realtime stand-in ────────────────────────────────────────────────
interface Chan {
  handlers: { table: string; cb: () => void }[];
  unsub?: () => void;
  on: (type: string, filter: { table: string }, cb: () => void) => Chan;
  subscribe: (cb?: (status: string) => void) => Chan;
}

function channel(): Chan {
  const ch: Chan = {
    handlers: [],
    on(_type, filter, cb) {
      ch.handlers.push({ table: filter.table, cb });
      return ch;
    },
    subscribe(cb) {
      ch.unsub = subscribe((tables) => {
        for (const h of ch.handlers) if (tables.includes(h.table as TableName)) h.cb();
      });
      setTimeout(() => cb?.('SUBSCRIBED'), 50);
      return ch;
    },
  };
  return ch;
}

// ── Client ───────────────────────────────────────────────────────────
export const demoClient = {
  from: (table: string) => new Query(table as TableName),

  async rpc(name: string, args: Record<string, unknown>): Promise<Result> {
    await delay();
    const fn = (RPCS as Record<string, (s: DemoState, c: { userId: string }, a: Record<string, unknown>) => unknown>)[name];
    const p = me();
    if (!fn) return { data: null, error: err(`Unknown function ${name}`, 'PGRST202') };
    if (!p) return { data: null, error: err('permission denied', '42501') };
    const next = cloneState(getState()); // all-or-nothing, like a DB transaction
    try {
      const data = fn(next, { userId: p.id }, args ?? {});
      commit(next, ['stock_levels', 'stock_movements', 'orders', 'transfers']);
      return { data, error: null };
    } catch (e) {
      return { data: null, error: e instanceof DemoDbError ? err(e.message, e.code, e.details) : err('Something went wrong', 'DEMO') };
    }
  },

  auth: {
    async getSession() {
      const s = readSession();
      // Drop a session whose profile no longer exists (e.g. after reset).
      const valid = s && getState().profiles.some((p) => p.id === s.user.id) ? s : null;
      return { data: { session: valid }, error: null };
    },
    onAuthStateChange(cb: (evt: string, s: DemoSession | null) => void) {
      authListeners.add(cb);
      return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } };
    },
    async signInWithPassword({ email }: { email: string; password: string }) {
      await delay();
      const p = getState().profiles.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
      if (!p) return { data: null, error: err('Invalid login credentials', '400') };
      writeSession({ access_token: 'demo', user: { id: p.id, email: p.email } });
      return { data: {}, error: null };
    },
    async signOut() {
      writeSession(null);
      return { error: null };
    },
  },

  channel,
  async removeChannel(ch: Chan) {
    ch.unsub?.();
    return 'ok';
  },
};

/** One-tap demo login. */
export function signInAsRole(role: AppRole) {
  const u = DEMO_USERS[role];
  writeSession({ access_token: 'demo', user: { id: u.id, email: u.email } });
}

export function resetDemoData() {
  resetDemo();
  writeSession(null);
}
