// Keeps the in-browser demo engine in step with the SQL rules
// (same scenarios as supabase/tests/db.test.mjs).
import { beforeEach, describe, expect, it } from 'vitest';
import { DemoDbError, RPCS } from './engine';
import { DEMO_USERS, seedState } from './seed';
import { cloneState } from './store';
import type { DemoState } from './types';

let s: DemoState;
let L: Record<string, string>;
let P: Record<string, string>;
const owner = { userId: DEMO_USERS.owner.id };
const staff = { userId: DEMO_USERS.staff.id };
const viewer = { userId: DEMO_USERS.viewer.id };

const items = (rows: [string, number][]) => rows.map(([sku, qty]) => ({ product_id: P[sku], qty }));
const lvl = (sku: string, loc: string) => s.stock_levels.find((l) => l.product_id === P[sku] && l.location_id === L[loc]) ?? { on_hand: 0, reserved: 0 };
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof DemoDbError ? e.message : String(e);
  }
  return 'NO_ERROR';
};
const ledgerMatches = () =>
  s.stock_levels.every(
    (l) => Math.abs(l.on_hand - s.stock_movements.filter((m) => m.product_id === l.product_id && m.location_id === l.location_id).reduce((a, m) => a + m.qty, 0)) < 1e-6,
  );

beforeEach(() => {
  s = seedState(false);
  L = Object.fromEntries(s.locations.map((l) => [l.code, l.id]));
  P = Object.fromEntries(s.products.map((p) => [p.sku, p.id]));
});

describe('demo engine', () => {
  it('full seed with activity is consistent', () => {
    s = seedState(true);
    expect(ledgerMatches()).toBe(true);
    expect(s.orders.length).toBeGreaterThan(0);
    expect(s.transfers.some((t) => t.status === 'in_transit')).toBe(true);
    expect(s.stock_levels.every((l) => l.on_hand >= 0 && l.reserved <= l.on_hand)).toBe(true);
  });

  it('receive merges duplicates and records balance', () => {
    RPCS.receive_stock(s, staff, { p_location_id: L['MAIN-STORE'], p_items: items([['40-PT001', 10], ['40-PT001', 5]]) });
    expect(lvl('40-PT001', 'MAIN-STORE').on_hand).toBe(50);
    expect(s.stock_movements.at(-1)!.balance_after).toBe(50);
  });

  it('role and branch rules', () => {
    expect(code(() => RPCS.receive_stock(s, viewer, { p_location_id: L['MAIN-STORE'], p_items: items([['40-PT001', 1]]) }))).toBe('NOT_ALLOWED');
    expect(code(() => RPCS.receive_stock(s, staff, { p_location_id: L['BR2-STORE'], p_items: items([['40-PT001', 1]]) }))).toBe('NOT_ALLOWED');
    expect(code(() => RPCS.receive_stock(s, owner, { p_location_id: L['BR2-STORE'], p_items: items([['40-PT001', 1]]) }))).toBe('NO_ERROR');
  });

  it('order: reserve, over-commit blocked, reserved stock protected, release', () => {
    const o1 = RPCS.create_order(s, staff, { p_location_id: L['MAIN-STORE'], p_customer_name: 'Juan', p_items: items([['40-PT005', 10]]) });
    expect(s.orders.find((o) => o.id === o1)!.total).toBe(7700);
    RPCS.set_order_status(s, staff, { p_order_id: o1, p_status: 'confirmed' });
    expect(lvl('40-PT005', 'MAIN-STORE')).toMatchObject({ on_hand: 12, reserved: 10 });

    const o2 = RPCS.create_order(s, staff, { p_location_id: L['MAIN-STORE'], p_customer_name: 'Maria', p_items: items([['40-PT005', 5]]) });
    expect(code(() => RPCS.set_order_status(cloneState(s), staff, { p_order_id: o2, p_status: 'confirmed' }))).toBe('INSUFFICIENT_STOCK');
    expect(code(() => RPCS.create_transfer(cloneState(s), staff, { p_from_location_id: L['MAIN-STORE'], p_to_location_id: L['MAIN-WH-A'], p_items: items([['40-PT005', 5]]) }))).toBe('STOCK_RESERVED');
    expect(code(() => RPCS.set_order_status(cloneState(s), staff, { p_order_id: o2, p_status: 'released' }))).toBe('BAD_STATUS');

    RPCS.set_order_status(s, staff, { p_order_id: o1, p_status: 'preparing' });
    RPCS.set_order_status(s, staff, { p_order_id: o1, p_status: 'released' });
    expect(lvl('40-PT005', 'MAIN-STORE')).toMatchObject({ on_hand: 2, reserved: 0 });
    expect(code(() => RPCS.set_order_status(s, staff, { p_order_id: o1, p_status: 'cancelled' }))).toBe('BAD_STATUS');
    expect(s.order_status_history.filter((h) => h.order_id === o1)).toHaveLength(4);
  });

  it('cancel frees reservation; delivery needs address', () => {
    const o = RPCS.create_order(s, owner, { p_location_id: L['MAIN-STORE'], p_customer_name: 'Pedro', p_items: items([['40-PT006', 9]]), p_fulfilment: 'delivery', p_delivery_address: 'Purok 1' });
    RPCS.set_order_status(s, owner, { p_order_id: o, p_status: 'confirmed' });
    RPCS.set_order_status(s, owner, { p_order_id: o, p_status: 'cancelled' });
    expect(lvl('40-PT006', 'MAIN-STORE')).toMatchObject({ on_hand: 9, reserved: 0 });
    expect(code(() => RPCS.create_order(s, owner, { p_location_id: L['MAIN-STORE'], p_customer_name: 'X', p_items: items([['40-PT006', 1]]), p_fulfilment: 'delivery', p_delivery_address: '' }))).toBe('INVALID_INPUT');
  });

  it('transfer: in transit, receive, cancel returns, branch rules', () => {
    const t = RPCS.create_transfer(s, staff, { p_from_location_id: L['MAIN-WH-A'], p_to_location_id: L['MAIN-STORE'], p_items: items([['40-PT001', 20]]) });
    expect(lvl('40-PT001', 'MAIN-WH-A').on_hand).toBe(100);
    RPCS.receive_transfer(s, staff, { p_transfer_id: t });
    expect(lvl('40-PT001', 'MAIN-STORE').on_hand).toBe(55);

    const t2 = RPCS.create_transfer(s, staff, { p_from_location_id: L['MAIN-WH-A'], p_to_location_id: L['BR2-STORE'], p_items: items([['40-PT001', 30]]) });
    expect(code(() => RPCS.receive_transfer(s, staff, { p_transfer_id: t2 }))).toBe('NOT_ALLOWED');
    RPCS.cancel_transfer(s, staff, { p_transfer_id: t2 });
    expect(lvl('40-PT001', 'MAIN-WH-A').on_hand).toBe(100);
    expect(code(() => RPCS.receive_transfer(s, owner, { p_transfer_id: t2 }))).toBe('BAD_STATUS');
    expect(code(() => RPCS.create_transfer(s, staff, { p_from_location_id: L['MAIN-WH-A'], p_to_location_id: L['MAIN-WH-A'], p_items: items([['40-PT001', 1]]) }))).toBe('INVALID_INPUT');
  });

  it('production consumes roll and outputs roofing', () => {
    RPCS.record_production(s, staff, { p_location_id: L['MAIN-YARD'], p_input_product_id: P['COIL-PP-040-RED'], p_input_qty: 500, p_output_product_id: P['RF-RIB-040-RED'], p_output_qty: 100 });
    expect(lvl('COIL-PP-040-RED', 'MAIN-YARD').on_hand).toBe(4300);
    expect(lvl('RF-RIB-040-RED', 'MAIN-YARD').on_hand).toBe(100);
    expect(code(() => RPCS.record_production(s, staff, { p_location_id: L['MAIN-YARD'], p_input_product_id: P['COIL-PP-040-RED'], p_input_qty: 99999, p_output_product_id: P['RF-RIB-040-RED'], p_output_qty: 1 }))).toBe('INSUFFICIENT_STOCK');
  });

  it('adjust sets to count and needs a reason', () => {
    expect(RPCS.adjust_stock(s, owner, { p_location_id: L['MAIN-STORE'], p_product_id: P['40-PT003'], p_counted_qty: 7, p_reason: 'Damaged' })).toBe(-11);
    expect(code(() => RPCS.adjust_stock(s, owner, { p_location_id: L['MAIN-STORE'], p_product_id: P['40-PT003'], p_counted_qty: 7, p_reason: ' ' }))).toBe('INVALID_INPUT');
    expect(code(() => RPCS.adjust_stock(s, owner, { p_location_id: L['MAIN-STORE'], p_product_id: P['40-PT003'], p_counted_qty: -1, p_reason: 'x' }))).toBe('INVALID_INPUT');
  });

  it('bad item input', () => {
    for (const bad of [[], {}, [{ product_id: 'nope', qty: 1 }], [{ product_id: P['40-PT001'], qty: 0 }], [{ product_id: P['40-PT001'], qty: 'abc' }], [{ product_id: P['40-PT001'], qty: -3 }]]) {
      expect(code(() => RPCS.receive_stock(s, owner, { p_location_id: L['MAIN-STORE'], p_items: bad }))).toBe('INVALID_INPUT');
    }
    expect(code(() => RPCS.receive_stock(s, owner, { p_location_id: L['MAIN-STORE'], p_items: [{ product_id: DEMO_USERS.owner.id, qty: 1 }] }))).toBe('NOT_FOUND');
  });

  it('ledger invariant holds after many operations', () => {
    s = seedState(true);
    expect(ledgerMatches()).toBe(true);
  });
});
