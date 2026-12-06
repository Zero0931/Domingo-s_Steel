// In-browser port of the database rules in supabase/migrations
// (0001 trigger apply_stock_movement, 0003 RPCs). KEEP IN SYNC with the SQL:
// any rule change there must be made here too, with a case in demo.test.ts.
import type { MovementType, OrderStatus } from '@/types/db';
import type { Ctx, DemoMovement, DemoState } from './types';

export class DemoDbError extends Error {
  constructor(
    message: string,
    public details?: string,
    public code = 'P0001',
  ) {
    super(message);
    this.name = 'DemoDbError';
  }
}

const fail = (code: string, detail?: string): never => {
  throw new DemoDbError(code, detail);
};

/** RFC4122 v4 without crypto.randomUUID (missing on older browsers). */
export function uuid(): string {
  const b = new Uint8Array(16);
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && c.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => (x + 0x100).toString(16).slice(1)).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** numeric(14,3) rounding so floats never drift. */
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const now = (ctx: Ctx) => ctx.at ?? new Date().toISOString();
const clean = (v: unknown, max = 500): string | null => {
  const s = typeof v === 'string' ? v.trim().slice(0, max) : '';
  return s || null;
};

// ── Permissions (mirror private.can_write_location) ──────────────────
function profileOf(s: DemoState, ctx: Ctx) {
  return s.profiles.find((p) => p.id === ctx.userId) ?? null;
}

export function assertCanWrite(s: DemoState, ctx: Ctx, locationId: unknown) {
  const loc = s.locations.find((l) => l.id === locationId && l.is_active);
  if (!loc) fail('NOT_FOUND', 'Location not found');
  const p = profileOf(s, ctx);
  const ok = p?.role === 'owner' || (p?.role === 'staff' && p.branch_id === loc!.branch_id);
  if (!ok) fail('NOT_ALLOWED', 'No access to this location');
  return loc!;
}

// ── Ledger (mirror private.apply_stock_movement) ─────────────────────
export function applyMovement(
  s: DemoState,
  ctx: Ctx,
  m: { product_id: string; location_id: string; type: MovementType; qty: number; ref_type: string | null; ref_id?: string | null; note?: string | null },
) {
  if (!m.qty) fail('INVALID_INPUT', 'Quantity cannot be 0');
  let lvl = s.stock_levels.find((l) => l.product_id === m.product_id && l.location_id === m.location_id);
  if (!lvl) {
    lvl = { product_id: m.product_id, location_id: m.location_id, on_hand: 0, reserved: 0, updated_at: now(ctx) };
    s.stock_levels.push(lvl);
  }
  const next = r3(lvl.on_hand + m.qty);
  const name = () => s.products.find((p) => p.id === m.product_id)?.name ?? 'Item';
  if (next < 0) fail('INSUFFICIENT_STOCK', `${name()}: ${r3(lvl.on_hand - lvl.reserved)} available`);
  if (next < lvl.reserved) fail('STOCK_RESERVED', `${name()}: ${lvl.reserved} reserved for orders`);
  lvl.on_hand = next;
  lvl.updated_at = now(ctx);
  const row: DemoMovement = {
    id: ++s.seq.movement,
    product_id: m.product_id,
    location_id: m.location_id,
    type: m.type,
    qty: r3(m.qty),
    balance_after: next,
    ref_type: m.ref_type,
    ref_id: m.ref_id ?? null,
    note: m.note ?? null,
    created_by: ctx.userId || null,
    created_at: now(ctx),
  };
  s.stock_movements.push(row);
  return row;
}

// ── Items parsing (mirror private.parse_items) ───────────────────────
interface Item {
  product_id: string;
  qty: number;
  unit_price: number | null;
  unit_cost: number | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const toNum = (v: unknown) => (v === null || v === undefined || v === '' ? null : typeof v === 'number' ? v : Number(v));

export function parseItems(s: DemoState, items: unknown): Item[] {
  if (!Array.isArray(items) || items.length === 0) fail('INVALID_INPUT', 'Add at least one item');
  const arr = items as unknown[];
  if (arr.length > 200) fail('INVALID_INPUT', 'Too many items (max 200)');
  const merged = new Map<string, Item>();
  for (const raw of arr) {
    const e = (raw ?? {}) as Record<string, unknown>;
    const pid = String(e.product_id ?? '');
    const qty = toNum(e.qty);
    const price = toNum(e.unit_price);
    const cost = toNum(e.unit_cost);
    if (!UUID_RE.test(pid) || (qty !== null && !Number.isFinite(qty)) || (price !== null && !Number.isFinite(price)) || (cost !== null && !Number.isFinite(cost))) {
      fail('INVALID_INPUT', 'Invalid item or quantity');
    }
    if (qty === null || qty <= 0 || qty > 1_000_000 || (price ?? 0) < 0 || (cost ?? 0) < 0) fail('INVALID_INPUT', 'Quantities must be more than 0');
    const prev = merged.get(pid);
    merged.set(pid, {
      product_id: pid,
      qty: r3((prev?.qty ?? 0) + qty!),
      unit_price: Math.max(prev?.unit_price ?? -1, price ?? -1) < 0 ? null : Math.max(prev?.unit_price ?? -1, price ?? -1),
      unit_cost: Math.max(prev?.unit_cost ?? -1, cost ?? -1) < 0 ? null : Math.max(prev?.unit_cost ?? -1, cost ?? -1),
    });
  }
  for (const pid of merged.keys()) {
    if (!s.products.some((p) => p.id === pid && p.is_active)) fail('NOT_FOUND', 'Product not found or inactive');
  }
  return [...merged.values()];
}

// ── RPCs ─────────────────────────────────────────────────────────────
type Args = Record<string, unknown>;

export function receive_stock(s: DemoState, ctx: Ctx, a: Args): string {
  assertCanWrite(s, ctx, a.p_location_id);
  const location_id = String(a.p_location_id);
  const items = parseItems(s, a.p_items);
  const id = uuid();
  s.receipts.push({
    id, receipt_no: ++s.seq.receipt, location_id,
    supplier: clean(a.p_supplier, 120), ref_no: clean(a.p_ref_no, 60), note: clean(a.p_note),
    created_by: ctx.userId, created_at: now(ctx),
  });
  for (const i of items) {
    s.receipt_items.push({ id: uuid(), receipt_id: id, product_id: i.product_id, qty: i.qty, unit_cost: i.unit_cost });
    applyMovement(s, ctx, { product_id: i.product_id, location_id, type: 'receive', qty: i.qty, ref_type: 'receipt', ref_id: id, note: clean(a.p_supplier, 120) });
  }
  return id;
}

export function create_order(s: DemoState, ctx: Ctx, a: Args): string {
  const loc = assertCanWrite(s, ctx, a.p_location_id);
  const customer = clean(a.p_customer_name, 120);
  if (!customer) fail('INVALID_INPUT', 'Customer name is required');
  const fulfilment = (a.p_fulfilment ?? 'pickup') as string;
  if (fulfilment !== 'pickup' && fulfilment !== 'delivery') fail('INVALID_INPUT', 'Choose pickup or delivery');
  if (fulfilment === 'delivery' && !clean(a.p_delivery_address)) fail('INVALID_INPUT', 'Delivery address is required');
  const items = parseItems(s, a.p_items);

  const id = uuid();
  let total = 0;
  for (const i of items) {
    const price = i.unit_price ?? s.products.find((p) => p.id === i.product_id)!.price;
    s.order_items.push({ id: uuid(), order_id: id, product_id: i.product_id, qty: i.qty, unit_price: price });
    total += i.qty * price;
  }
  s.orders.push({
    id, order_no: ++s.seq.order, branch_id: loc.branch_id, location_id: loc.id,
    customer_name: customer!, customer_phone: clean(a.p_customer_phone, 40),
    fulfilment: fulfilment as 'pickup' | 'delivery', delivery_address: clean(a.p_delivery_address),
    delivery_date: (a.p_delivery_date as string) || null, status: 'pending', stock_reserved: false,
    total: Math.round(total * 100) / 100, note: clean(a.p_note),
    created_by: ctx.userId, created_at: now(ctx), updated_at: now(ctx), released_at: null,
  });
  s.order_status_history.push({ id: ++s.seq.history, order_id: id, from_status: null, to_status: 'pending', note: null, changed_by: ctx.userId, changed_at: now(ctx) });
  return id;
}

/** Mirrors the CASE in public.set_order_status and NEXT_ORDER_STATUS in format.ts. */
const NEXT: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'ready', 'released', 'cancelled'],
  preparing: ['ready', 'released', 'cancelled'],
  ready: ['released', 'cancelled'],
  released: [],
  cancelled: [],
};

const grouped = (rows: { product_id: string; qty: number }[]) => {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.product_id, r3((m.get(r.product_id) ?? 0) + r.qty));
  return [...m.entries()].map(([product_id, qty]) => ({ product_id, qty }));
};

export function set_order_status(s: DemoState, ctx: Ctx, a: Args): null {
  const o = s.orders.find((x) => x.id === a.p_order_id);
  if (!o) return fail('NOT_FOUND', 'Order not found');
  assertCanWrite(s, ctx, o.location_id);
  const to = a.p_status as OrderStatus;
  if (!NEXT[o.status]?.includes(to)) fail('BAD_STATUS', `Cannot move from ${o.status} to ${to}`);
  const items = grouped(s.order_items.filter((i) => i.order_id === o.id));
  const from = o.status;

  if (to === 'confirmed') {
    for (const i of items) {
      let lvl = s.stock_levels.find((l) => l.product_id === i.product_id && l.location_id === o.location_id);
      if (!lvl) {
        lvl = { product_id: i.product_id, location_id: o.location_id, on_hand: 0, reserved: 0, updated_at: now(ctx) };
        s.stock_levels.push(lvl);
      }
      const avail = r3(lvl.on_hand - lvl.reserved);
      if (avail < i.qty) fail('INSUFFICIENT_STOCK', `${s.products.find((p) => p.id === i.product_id)?.name}: ${avail} available`);
      lvl.reserved = r3(lvl.reserved + i.qty);
      lvl.updated_at = now(ctx);
    }
    o.stock_reserved = true;
  }

  if (to === 'released') {
    for (const i of items) {
      if (o.stock_reserved) {
        const lvl = s.stock_levels.find((l) => l.product_id === i.product_id && l.location_id === o.location_id)!;
        lvl.reserved = r3(lvl.reserved - i.qty);
      }
      applyMovement(s, ctx, { product_id: i.product_id, location_id: o.location_id, type: 'sale_release', qty: -i.qty, ref_type: 'order', ref_id: o.id, note: o.customer_name });
    }
    o.stock_reserved = false;
    o.released_at = now(ctx);
  }

  if (to === 'cancelled' && o.stock_reserved) {
    for (const i of items) {
      const lvl = s.stock_levels.find((l) => l.product_id === i.product_id && l.location_id === o.location_id)!;
      lvl.reserved = r3(lvl.reserved - i.qty);
    }
    o.stock_reserved = false;
  }

  o.status = to;
  o.updated_at = now(ctx);
  s.order_status_history.push({ id: ++s.seq.history, order_id: o.id, from_status: from, to_status: to, note: clean(a.p_note), changed_by: ctx.userId, changed_at: now(ctx) });
  return null;
}

export function ship_transfer(s: DemoState, ctx: Ctx, a: Args): null {
  const t = s.transfers.find((x) => x.id === a.p_transfer_id);
  if (!t) return fail('NOT_FOUND', 'Transfer not found');
  assertCanWrite(s, ctx, t.from_location_id);
  if (t.status !== 'draft') fail('BAD_STATUS', `Transfer is ${t.status}`);
  for (const i of grouped(s.transfer_items.filter((x) => x.transfer_id === t.id))) {
    applyMovement(s, ctx, { product_id: i.product_id, location_id: t.from_location_id, type: 'transfer_out', qty: -i.qty, ref_type: 'transfer', ref_id: t.id });
  }
  t.status = 'in_transit';
  t.shipped_at = now(ctx);
  t.shipped_by = ctx.userId;
  return null;
}

export function create_transfer(s: DemoState, ctx: Ctx, a: Args): string {
  assertCanWrite(s, ctx, a.p_from_location_id);
  if (!s.locations.some((l) => l.id === a.p_to_location_id && l.is_active)) fail('NOT_FOUND', 'Destination not found');
  if (a.p_from_location_id === a.p_to_location_id) fail('INVALID_INPUT', 'From and To must differ');
  const items = parseItems(s, a.p_items);
  const id = uuid();
  s.transfers.push({
    id, transfer_no: ++s.seq.transfer, from_location_id: String(a.p_from_location_id), to_location_id: String(a.p_to_location_id),
    status: 'draft', note: clean(a.p_note), created_by: ctx.userId, created_at: now(ctx),
    shipped_at: null, shipped_by: null, received_at: null, received_by: null,
  });
  for (const i of items) s.transfer_items.push({ id: uuid(), transfer_id: id, product_id: i.product_id, qty: i.qty });
  if (a.p_ship !== false) ship_transfer(s, ctx, { p_transfer_id: id });
  return id;
}

export function receive_transfer(s: DemoState, ctx: Ctx, a: Args): null {
  const t = s.transfers.find((x) => x.id === a.p_transfer_id);
  if (!t) return fail('NOT_FOUND', 'Transfer not found');
  assertCanWrite(s, ctx, t.to_location_id);
  if (t.status !== 'in_transit') fail('BAD_STATUS', `Transfer is ${t.status}`);
  for (const i of grouped(s.transfer_items.filter((x) => x.transfer_id === t.id))) {
    applyMovement(s, ctx, { product_id: i.product_id, location_id: t.to_location_id, type: 'transfer_in', qty: i.qty, ref_type: 'transfer', ref_id: t.id });
  }
  t.status = 'received';
  t.received_at = now(ctx);
  t.received_by = ctx.userId;
  return null;
}

export function cancel_transfer(s: DemoState, ctx: Ctx, a: Args): null {
  const t = s.transfers.find((x) => x.id === a.p_transfer_id);
  if (!t) return fail('NOT_FOUND', 'Transfer not found');
  assertCanWrite(s, ctx, t.from_location_id);
  if (t.status !== 'draft' && t.status !== 'in_transit') fail('BAD_STATUS', `Transfer is ${t.status}`);
  if (t.status === 'in_transit') {
    for (const i of grouped(s.transfer_items.filter((x) => x.transfer_id === t.id))) {
      applyMovement(s, ctx, { product_id: i.product_id, location_id: t.from_location_id, type: 'transfer_in', qty: i.qty, ref_type: 'transfer', ref_id: t.id, note: 'Transfer cancelled' });
    }
  }
  t.status = 'cancelled';
  return null;
}

export function record_production(s: DemoState, ctx: Ctx, a: Args): string {
  assertCanWrite(s, ctx, a.p_location_id);
  const inQty = toNum(a.p_input_qty);
  const outQty = toNum(a.p_output_qty);
  if (!inQty || !outQty || !(inQty > 0) || !(outQty > 0)) fail('INVALID_INPUT', 'Quantities must be more than 0');
  if (a.p_input_product_id === a.p_output_product_id) fail('INVALID_INPUT', 'Input and output must differ');
  const active = (id: unknown) => s.products.some((p) => p.id === id && p.is_active);
  if (!active(a.p_input_product_id) || !active(a.p_output_product_id)) fail('NOT_FOUND', 'Product not found or inactive');
  const id = uuid();
  const location_id = String(a.p_location_id);
  s.production_runs.push({
    id, run_no: ++s.seq.run, location_id,
    input_product_id: String(a.p_input_product_id), input_qty: inQty!, output_product_id: String(a.p_output_product_id), output_qty: outQty!,
    note: clean(a.p_note), created_by: ctx.userId, created_at: now(ctx),
  });
  applyMovement(s, ctx, { product_id: String(a.p_input_product_id), location_id, type: 'production_consume', qty: -inQty!, ref_type: 'production', ref_id: id });
  applyMovement(s, ctx, { product_id: String(a.p_output_product_id), location_id, type: 'production_output', qty: outQty!, ref_type: 'production', ref_id: id });
  return id;
}

export function adjust_stock(s: DemoState, ctx: Ctx, a: Args): number {
  assertCanWrite(s, ctx, a.p_location_id);
  if (!clean(a.p_reason)) fail('INVALID_INPUT', 'Reason is required');
  const counted = toNum(a.p_counted_qty);
  if (counted === null || !Number.isFinite(counted) || counted < 0) fail('INVALID_INPUT', 'Count cannot be negative');
  if (!s.products.some((p) => p.id === a.p_product_id)) fail('NOT_FOUND', 'Product not found');
  const lvl = s.stock_levels.find((l) => l.product_id === a.p_product_id && l.location_id === a.p_location_id);
  const delta = r3(counted! - (lvl?.on_hand ?? 0));
  if (delta !== 0) {
    applyMovement(s, ctx, { product_id: String(a.p_product_id), location_id: String(a.p_location_id), type: 'adjust', qty: delta, ref_type: 'adjustment', note: clean(a.p_reason) });
  }
  return delta;
}

export const RPCS = {
  receive_stock,
  create_order,
  set_order_status,
  create_transfer,
  ship_transfer,
  receive_transfer,
  cancel_transfer,
  record_production,
  adjust_stock,
} as const;

/** Which tables each RPC can change (for change notifications). */
export const RPC_TABLES = ['stock_levels', 'stock_movements', 'orders', 'transfers'] as const;
