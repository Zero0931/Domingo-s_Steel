// Hand-written row types matching supabase/migrations. Keep in sync with the SQL.
// (Once the Supabase project exists, these can be replaced by generated types.)

export type AppRole = 'owner' | 'staff' | 'viewer';
export type Category = 'pvc' | 'roll' | 'roofing';
export type LocationType = 'store' | 'warehouse' | 'yard';
export type MovementType =
  | 'receive'
  | 'sale_release'
  | 'transfer_out'
  | 'transfer_in'
  | 'production_consume'
  | 'production_output'
  | 'adjust'
  | 'return';
export type OrderStatus = 'pending' | 'confirmed' | 'preparing' | 'ready' | 'released' | 'cancelled';
export type TransferStatus = 'draft' | 'in_transit' | 'received' | 'cancelled';
export type Unit = 'pc' | 'sheet' | 'roll' | 'kg' | 'm' | 'lm' | 'box' | 'set';

export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string | null;
  is_active: boolean;
}

export interface Location {
  id: string;
  branch_id: string;
  code: string;
  name: string;
  type: LocationType;
  is_active: boolean;
}

export interface Profile {
  id: string;
  full_name: string;
  role: AppRole;
  branch_id: string | null;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: Category;
  subtype: string | null;
  finish: string | null;
  length_cm: number | null;
  width_cm: number | null;
  thickness_mm: number | null;
  gauge: string | null;
  unit: Unit;
  price: number;
  reorder_level: number;
  specs: Record<string, unknown>;
  is_sample: boolean;
  is_active: boolean;
}

export interface StockLevel {
  product_id: string;
  location_id: string;
  on_hand: number;
  reserved: number;
  updated_at: string;
}

export interface Movement {
  id: number;
  product_id: string;
  location_id: string;
  type: MovementType;
  qty: number;
  balance_after: number | null;
  ref_type: string | null;
  ref_id: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
  product?: Pick<Product, 'sku' | 'name' | 'unit' | 'category' | 'price'> | null;
  location?: Pick<Location, 'name' | 'code'> | null;
}

export interface OrderItem {
  id: string;
  product_id: string;
  qty: number;
  unit_price: number;
  product?: Pick<Product, 'sku' | 'name' | 'unit'> | null;
}

export interface Order {
  id: string;
  order_no: number;
  branch_id: string;
  location_id: string;
  customer_name: string;
  customer_phone: string | null;
  fulfilment: 'pickup' | 'delivery';
  delivery_address: string | null;
  delivery_date: string | null;
  status: OrderStatus;
  stock_reserved: boolean;
  total: number;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  released_at: string | null;
  location?: Pick<Location, 'name'> | null;
  items?: OrderItem[];
}

export interface OrderHistory {
  id: number;
  from_status: OrderStatus | null;
  to_status: OrderStatus;
  note: string | null;
  changed_by: string | null;
  changed_at: string;
}

export interface Transfer {
  id: string;
  transfer_no: number;
  from_location_id: string;
  to_location_id: string;
  status: TransferStatus;
  note: string | null;
  created_by: string | null;
  created_at: string;
  shipped_at: string | null;
  received_at: string | null;
  items?: { qty: number; product_id: string; product?: Pick<Product, 'sku' | 'name' | 'unit'> | null }[];
}

/** One line in an items editor before it is sent to an RPC. */
export interface LineItem {
  key: string;
  product_id: string;
  qty: string;
  unit_price?: string;
}
