// Demo seed — same SAMPLE data as supabase/migrations/0004_seed.sql,
// plus some back-dated activity so every screen has something to show.
import { applyMovement, create_order, create_transfer, receive_stock, record_production, adjust_stock, set_order_status, uuid } from './engine';
import type { Ctx, DemoState } from './types';
import type { Category, LocationType, Unit } from '@/types/db';

export const DEMO_USERS = {
  owner: { id: 'd0000000-0000-4000-8000-00000000000a', email: 'owner@doming.demo', full_name: 'Owner' },
  staff: { id: 'd0000000-0000-4000-8000-00000000000b', email: 'staff@doming.demo', full_name: 'Staff (Main)' },
  viewer: { id: 'd0000000-0000-4000-8000-00000000000c', email: 'viewer@doming.demo', full_name: 'Viewer' },
} as const;

type P = [sku: string, name: string, cat: Category, subtype: string, finish: string, len: number | null, wid: number | null, thick: number | null, gauge: string | null, unit: Unit, price: number, reorder: number];

const PRODUCTS: P[] = [
  ['40-PT001', 'PVC Partition 40-PT001', 'pvc', 'Partition', 'Light wood', 290, 40, null, null, 'pc', 770, 20],
  ['40-PT003', 'PVC Partition 40-PT003', 'pvc', 'Partition', 'Walnut wood', 290, 40, null, null, 'pc', 770, 20],
  ['40-PT004', 'PVC Partition 40-PT004', 'pvc', 'Partition', 'Oak wood', 290, 40, null, null, 'pc', 770, 20],
  ['40-PT005', 'PVC Partition 40-PT005', 'pvc', 'Partition', 'Gold marble', 290, 40, null, null, 'pc', 770, 20],
  ['40-PT006', 'PVC Partition 40-PT006', 'pvc', 'Partition', 'White marble', 290, 40, null, null, 'pc', 770, 20],
  ['PVC-FL001', 'PVC Flooring FL001', 'pvc', 'Flooring', 'Teak wood', 290, 33, null, null, 'pc', 770, 20],
  ['PVC-FL002', 'PVC Flooring FL002', 'pvc', 'Flooring', 'Honey oak', 290, 33, null, null, 'pc', 770, 20],
  ['PVC-FL003', 'PVC Flooring FL003', 'pvc', 'Flooring', 'White marble', 290, 33, null, null, 'pc', 770, 20],
  ['PVC-FL004', 'PVC Flooring FL004', 'pvc', 'Flooring', 'Grey wood', 290, 33, null, null, 'pc', 770, 20],
  ['COIL-PP-040-RED', 'Pre-painted Coil 0.40mm Red', 'roll', 'Coil', 'Red', null, 91.4, 0.4, 'GA 26', 'kg', 75, 1000],
  ['COIL-PP-040-BLU', 'Pre-painted Coil 0.40mm Blue', 'roll', 'Coil', 'Blue', null, 91.4, 0.4, 'GA 26', 'kg', 75, 1000],
  ['COIL-GI-050', 'GI Coil 0.50mm', 'roll', 'Coil', 'Galvanized', null, 91.4, 0.5, 'GA 24', 'kg', 68, 1000],
  ['RF-RIB-040-RED', 'Rib-type Roofing 0.40mm Red', 'roofing', 'Rib-type', 'Red', null, 76, 0.4, 'GA 26', 'lm', 320, 100],
  ['RF-RIB-040-BLU', 'Rib-type Roofing 0.40mm Blue', 'roofing', 'Rib-type', 'Blue', null, 76, 0.4, 'GA 26', 'lm', 320, 100],
  ['RF-COR-040-GI', 'Corrugated Roofing 0.40mm GI', 'roofing', 'Corrugated', 'Galvanized', null, 80, 0.4, 'GA 26', 'lm', 260, 100],
  ['RF-TILE-040-RED', 'Tile-span Roofing 0.40mm Red', 'roofing', 'Tile-span', 'Red', null, 80, 0.4, 'GA 26', 'lm', 380, 100],
];

const OPENING: [sku: string, loc: string, qty: number][] = [
  ['40-PT001', 'MAIN-STORE', 35], ['40-PT001', 'MAIN-WH-A', 120],
  ['40-PT003', 'MAIN-STORE', 18], ['40-PT003', 'MAIN-WH-A', 80],
  ['40-PT004', 'MAIN-STORE', 40], ['40-PT004', 'MAIN-WH-B', 60],
  ['40-PT005', 'MAIN-STORE', 12], ['40-PT005', 'MAIN-WH-A', 45],
  ['40-PT006', 'MAIN-STORE', 9], ['40-PT006', 'MAIN-WH-B', 30],
  ['PVC-FL001', 'MAIN-STORE', 50], ['PVC-FL001', 'MAIN-WH-A', 150],
  ['PVC-FL002', 'MAIN-STORE', 25], ['PVC-FL002', 'MAIN-WH-B', 90],
  ['PVC-FL003', 'MAIN-STORE', 15],
  ['PVC-FL004', 'MAIN-STORE', 30], ['PVC-FL004', 'MAIN-WH-A', 70],
  ['COIL-PP-040-RED', 'MAIN-YARD', 4800], ['COIL-PP-040-BLU', 'MAIN-YARD', 3200],
  ['COIL-GI-050', 'MAIN-YARD', 2500], ['COIL-GI-050', 'MAIN-WH-B', 800],
  ['RF-RIB-040-RED', 'MAIN-STORE', 240], ['RF-RIB-040-BLU', 'MAIN-STORE', 180],
  ['RF-COR-040-GI', 'MAIN-STORE', 300], ['RF-TILE-040-RED', 'MAIN-STORE', 60],
  ['40-PT001', 'BR2-STORE', 20], ['RF-RIB-040-RED', 'BR2-STORE', 90],
];

/** ISO time `days` ago at hour:minute local. */
const ago = (days: number, hour = 9, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};

export function seedState(withActivity = true): DemoState {
  const created = ago(10);
  const s: DemoState = {
    version: 1,
    seq: { movement: 0, order: 0, transfer: 0, receipt: 0, run: 0, history: 0 },
    branches: [],
    locations: [],
    profiles: [],
    products: [],
    stock_levels: [],
    stock_movements: [],
    receipts: [],
    receipt_items: [],
    orders: [],
    order_items: [],
    order_status_history: [],
    transfers: [],
    transfer_items: [],
    production_runs: [],
  };

  const main = uuid();
  const br2 = uuid();
  s.branches.push(
    { id: main, code: 'MAIN', name: 'Main Branch', address: null, is_active: true, created_at: created },
    { id: br2, code: 'BR2', name: 'Branch 2', address: null, is_active: true, created_at: created },
  );
  const L: Record<string, string> = {};
  const locs: [string, string, string, LocationType][] = [
    [main, 'MAIN-STORE', 'Main Store', 'store'],
    [main, 'MAIN-WH-A', 'Warehouse A', 'warehouse'],
    [main, 'MAIN-WH-B', 'Warehouse B', 'warehouse'],
    [main, 'MAIN-YARD', 'Roll-forming Yard', 'yard'],
    [br2, 'BR2-STORE', 'Branch 2 Store', 'store'],
  ];
  for (const [branch_id, code, name, type] of locs) {
    L[code] = uuid();
    s.locations.push({ id: L[code], branch_id, code, name, type, is_active: true, created_at: created });
  }

  s.profiles.push(
    { ...DEMO_USERS.owner, role: 'owner', branch_id: main, created_at: created },
    { ...DEMO_USERS.staff, role: 'staff', branch_id: main, created_at: created },
    { ...DEMO_USERS.viewer, role: 'viewer', branch_id: main, created_at: created },
  );

  const P: Record<string, string> = {};
  for (const [sku, name, category, subtype, finish, length_cm, width_cm, thickness_mm, gauge, unit, price, reorder_level] of PRODUCTS) {
    P[sku] = uuid();
    s.products.push({
      id: P[sku], sku, name, category, subtype, finish, length_cm, width_cm, thickness_mm, gauge, unit, price, reorder_level,
      specs: {}, is_sample: true, is_active: true, created_at: created, updated_at: created,
    });
  }

  const sys: Ctx = { userId: '', at: ago(7, 8) };
  for (const [sku, loc, qty] of OPENING) {
    applyMovement(s, sys, { product_id: P[sku], location_id: L[loc], type: 'receive', qty, ref_type: 'opening', note: 'Opening stock (sample)' });
  }
  if (!withActivity) return s;

  const owner = (days: number, h: number, m = 0): Ctx => ({ userId: DEMO_USERS.owner.id, at: ago(days, h, m) });
  const staff = (days: number, h: number, m = 0): Ctx => ({ userId: DEMO_USERS.staff.id, at: ago(days, h, m) });
  const it = (rows: [string, number][]) => rows.map(([sku, qty]) => ({ product_id: P[sku], qty }));

  receive_stock(s, staff(5, 10), { p_location_id: L['MAIN-WH-A'], p_items: it([['40-PT004', 60], ['PVC-FL003', 40]]), p_supplier: 'Supplier ABC Steel Corp.', p_ref_no: 'DR-88812' });
  record_production(s, staff(4, 14), { p_location_id: L['MAIN-YARD'], p_input_product_id: P['COIL-PP-040-RED'], p_input_qty: 850, p_output_product_id: P['RF-RIB-040-RED'], p_output_qty: 160, p_note: 'Job: Santos residence' });

  const o1 = create_order(s, staff(3, 11), { p_location_id: L['MAIN-STORE'], p_customer_name: 'Maria Santos', p_items: it([['PVC-FL001', 25]]), p_customer_phone: '0917 555 0101' });
  set_order_status(s, staff(3, 11, 5), { p_order_id: o1, p_status: 'confirmed' });
  set_order_status(s, staff(3, 15), { p_order_id: o1, p_status: 'released' });

  create_transfer(s, staff(2, 9), { p_from_location_id: L['MAIN-WH-A'], p_to_location_id: L['MAIN-STORE'], p_items: it([['40-PT001', 40], ['PVC-FL001', 30]]), p_note: 'Truck 2' });
  create_transfer(s, owner(1, 16), { p_from_location_id: L['MAIN-WH-A'], p_to_location_id: L['BR2-STORE'], p_items: it([['40-PT003', 15]]) });

  const o2 = create_order(s, staff(1, 10), {
    p_location_id: L['MAIN-STORE'], p_customer_name: 'Juan Dela Cruz Construction', p_items: it([['40-PT005', 10], ['RF-RIB-040-RED', 120]]),
    p_customer_phone: '0917 123 4567', p_fulfilment: 'delivery', p_delivery_address: 'Purok 3, Brgy. San Isidro', p_delivery_date: ago(-2).slice(0, 10),
  });
  set_order_status(s, staff(1, 10, 10), { p_order_id: o2, p_status: 'confirmed' });

  adjust_stock(s, owner(1, 17), { p_location_id: L['MAIN-STORE'], p_product_id: P['40-PT006'], p_counted_qty: 7, p_reason: 'Damaged: storm' });
  create_order(s, staff(0, 9), { p_location_id: L['MAIN-STORE'], p_customer_name: 'Pedro Reyes', p_items: it([['40-PT006', 3], ['RF-COR-040-GI', 24]]) });

  return s;
}
