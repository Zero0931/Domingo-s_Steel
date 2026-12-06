// Shapes of the in-browser demo database. Mirrors supabase/migrations tables.
import type { AppRole, Branch, Location, Movement, Order, OrderHistory, OrderItem, Product, StockLevel, Transfer } from '@/types/db';

export interface DemoProfile {
  id: string;
  full_name: string;
  role: AppRole;
  branch_id: string | null;
  email: string;
  created_at: string;
}

export type DemoMovement = Omit<Movement, 'product' | 'location'>;
export type DemoOrder = Omit<Order, 'location' | 'items'>;
export type DemoOrderItem = Omit<OrderItem, 'product'> & { order_id: string };
export type DemoHistory = OrderHistory & { order_id: string };
export type DemoTransfer = Omit<Transfer, 'items'> & { shipped_by: string | null; received_by: string | null };
export interface DemoTransferItem {
  id: string;
  transfer_id: string;
  product_id: string;
  qty: number;
}
export interface DemoReceipt {
  id: string;
  receipt_no: number;
  location_id: string;
  supplier: string | null;
  ref_no: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
}
export interface DemoReceiptItem {
  id: string;
  receipt_id: string;
  product_id: string;
  qty: number;
  unit_cost: number | null;
}
export interface DemoProductionRun {
  id: string;
  run_no: number;
  location_id: string;
  input_product_id: string;
  input_qty: number;
  output_product_id: string;
  output_qty: number;
  note: string | null;
  created_by: string | null;
  created_at: string;
}

export interface DemoState {
  version: 1;
  seq: { movement: number; order: number; transfer: number; receipt: number; run: number; history: number };
  branches: (Branch & { created_at: string })[];
  locations: (Location & { created_at: string })[];
  profiles: DemoProfile[];
  products: (Product & { created_at: string; updated_at: string })[];
  stock_levels: StockLevel[];
  stock_movements: DemoMovement[];
  receipts: DemoReceipt[];
  receipt_items: DemoReceiptItem[];
  orders: DemoOrder[];
  order_items: DemoOrderItem[];
  order_status_history: DemoHistory[];
  transfers: DemoTransfer[];
  transfer_items: DemoTransferItem[];
  production_runs: DemoProductionRun[];
}

export type TableName = Exclude<keyof DemoState, 'version' | 'seq'>;

/** Who is acting, and when. `at` lets the seed back-date sample activity. */
export interface Ctx {
  userId: string;
  at?: string;
}
