import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { db, fetchAll } from './supabase';
import type {
  Branch,
  Category,
  Location,
  Movement,
  MovementType,
  Order,
  OrderHistory,
  OrderStatus,
  Product,
  Profile,
  StockLevel,
  Transfer,
  TransferStatus,
} from '@/types/db';

export const qk = {
  branches: ['branches'] as const,
  locations: ['locations'] as const,
  products: ['products'] as const,
  stock: ['stock'] as const,
  movements: (f: object) => ['movements', f] as const,
  orders: (f: object) => ['orders', f] as const,
  order: (id: string) => ['order', id] as const,
  transfers: (f: object) => ['transfers', f] as const,
  profiles: ['profiles'] as const,
};

/** Numeric columns come back as strings from PostgREST for `numeric` types. */
const n = (v: unknown) => (v == null ? 0 : Number(v));

const normProduct = (p: Product): Product => ({
  ...p,
  price: n(p.price),
  reorder_level: n(p.reorder_level),
  length_cm: p.length_cm == null ? null : n(p.length_cm),
  width_cm: p.width_cm == null ? null : n(p.width_cm),
  thickness_mm: p.thickness_mm == null ? null : n(p.thickness_mm),
});

export function useBranches() {
  return useQuery({
    queryKey: qk.branches,
    queryFn: async () => {
      const { data, error } = await db().from('branches').select('*').order('name');
      if (error) throw error;
      return data as Branch[];
    },
    staleTime: 5 * 60_000,
  });
}

export function useLocations() {
  return useQuery({
    queryKey: qk.locations,
    queryFn: async () => {
      const { data, error } = await db().from('locations').select('*').order('name');
      if (error) throw error;
      return data as Location[];
    },
    staleTime: 5 * 60_000,
  });
}

export function useProducts() {
  return useQuery({
    queryKey: qk.products,
    queryFn: async () => {
      const rows = await fetchAll<Product>((from, to) =>
        db().from('products').select('*').order('category').order('name').range(from, to),
      );
      return rows.map(normProduct);
    },
    staleTime: 60_000,
  });
}

export function useStockLevels() {
  return useQuery({
    queryKey: qk.stock,
    queryFn: async () => {
      const rows = await fetchAll<StockLevel>((from, to) =>
        db().from('stock_levels').select('*').order('product_id').order('location_id').range(from, to),
      );
      return rows.map((r) => ({ ...r, on_hand: n(r.on_hand), reserved: n(r.reserved) }));
    },
  });
}

export function useProfiles() {
  return useQuery({
    queryKey: qk.profiles,
    queryFn: async () => {
      const { data, error } = await db().from('profiles').select('id, full_name, role, branch_id').order('full_name');
      if (error) throw error;
      return data as Profile[];
    },
    staleTime: 5 * 60_000,
  });
}

export interface MovementFilter {
  productId?: string;
  locationIds?: string[];
  type?: MovementType | '';
  since?: string;
  until?: string;
  limit?: number;
}

const MOVE_SELECT = '*, product:products(sku, name, unit, category, price), location:locations(name, code)';

export async function fetchMovements(f: MovementFilter): Promise<Movement[]> {
  let q = db().from('stock_movements').select(MOVE_SELECT).order('created_at', { ascending: false }).order('id', { ascending: false });
  if (f.productId) q = q.eq('product_id', f.productId);
  if (f.locationIds?.length) q = q.in('location_id', f.locationIds);
  if (f.type) q = q.eq('type', f.type);
  if (f.since) q = q.gte('created_at', f.since);
  if (f.until) q = q.lt('created_at', f.until);
  const { data, error } = await q.limit(f.limit ?? 100);
  if (error) throw error;
  return (data as Movement[]).map((m) => ({
    ...m,
    qty: n(m.qty),
    balance_after: m.balance_after == null ? null : n(m.balance_after),
    product: m.product ? { ...m.product, price: n(m.product.price) } : null,
  }));
}

export function useMovements(f: MovementFilter) {
  return useQuery({
    queryKey: qk.movements(f),
    queryFn: () => fetchMovements(f),
    // Keep the list on screen only when "Load more" raised the limit; never across filters.
    placeholderData: (prev, prevQuery) => {
      const pf = prevQuery?.queryKey[1] as MovementFilter | undefined;
      return pf && JSON.stringify({ ...pf, limit: 0 }) === JSON.stringify({ ...f, limit: 0 }) ? prev : undefined;
    },
  });
}

const ORDER_SELECT = '*, location:locations(name), items:order_items(id, product_id, qty, unit_price, product:products(sku, name, unit))';

const normOrder = (o: Order): Order => ({
  ...o,
  total: n(o.total),
  items: o.items?.map((i) => ({ ...i, qty: n(i.qty), unit_price: n(i.unit_price) })),
});

export function useOrders(f: { statuses?: OrderStatus[]; locationIds?: string[]; limit?: number }) {
  return useQuery({
    queryKey: qk.orders(f),
    queryFn: async () => {
      let q = db().from('orders').select(ORDER_SELECT).order('created_at', { ascending: false });
      if (f.statuses?.length) q = q.in('status', f.statuses);
      if (f.locationIds?.length) q = q.in('location_id', f.locationIds);
      const { data, error } = await q.limit(f.limit ?? 200);
      if (error) throw error;
      return (data as Order[]).map(normOrder);
    },
  });
}

export function useOrder(id: string) {
  return useQuery({
    queryKey: qk.order(id),
    queryFn: async () => {
      const [o, h] = await Promise.all([
        db().from('orders').select(ORDER_SELECT).eq('id', id).maybeSingle(),
        db().from('order_status_history').select('*').eq('order_id', id).order('changed_at'),
      ]);
      if (o.error) throw o.error;
      if (h.error) throw h.error;
      return { order: o.data ? normOrder(o.data as Order) : null, history: (h.data ?? []) as OrderHistory[] };
    },
  });
}

const TRANSFER_SELECT = '*, items:transfer_items(qty, product_id, product:products(sku, name, unit))';

export function useTransfers(f: { statuses?: TransferStatus[]; limit?: number }) {
  return useQuery({
    queryKey: qk.transfers(f),
    queryFn: async () => {
      let q = db().from('transfers').select(TRANSFER_SELECT).order('created_at', { ascending: false });
      if (f.statuses?.length) q = q.in('status', f.statuses);
      const { data, error } = await q.limit(f.limit ?? 200);
      if (error) throw error;
      return (data as Transfer[]).map((t) => ({ ...t, items: t.items?.map((i) => ({ ...i, qty: n(i.qty) })) }));
    },
  });
}

/** Calls a stock RPC and refreshes everything that depends on stock. */
export function useRpc<TArgs extends Record<string, unknown>, TResult = unknown>(fn: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: TArgs) => {
      const { data, error } = await db().rpc(fn, args);
      if (error) throw error;
      return data as TResult;
    },
    onSettled: () => invalidateStock(qc),
  });
}

export function invalidateStock(qc: ReturnType<typeof useQueryClient>) {
  for (const key of ['stock', 'movements', 'orders', 'order', 'transfers']) {
    void qc.invalidateQueries({ queryKey: [key] });
  }
}

// ── Derived data ─────────────────────────────────────────────────────
export interface ProductStock {
  product: Product;
  onHand: number;
  reserved: number;
  available: number;
  byLocation: Record<string, { on_hand: number; reserved: number }>;
  low: boolean;
}

/** Joins products with stock levels limited to the given locations. */
export function useProductStock(locationIds: string[] | null, category?: Category | '') {
  const products = useProducts();
  const stock = useStockLevels();
  const data = useMemo(() => {
    if (!products.data || !stock.data) return undefined;
    const allowed = locationIds ? new Set(locationIds) : null;
    const map = new Map<string, ProductStock>();
    for (const p of products.data) {
      if (category && p.category !== category) continue;
      map.set(p.id, { product: p, onHand: 0, reserved: 0, available: 0, byLocation: {}, low: false });
    }
    for (const s of stock.data) {
      if (allowed && !allowed.has(s.location_id)) continue;
      const ps = map.get(s.product_id);
      if (!ps) continue;
      ps.onHand += s.on_hand;
      ps.reserved += s.reserved;
      ps.byLocation[s.location_id] = { on_hand: s.on_hand, reserved: s.reserved };
    }
    for (const ps of map.values()) {
      ps.available = ps.onHand - ps.reserved;
      ps.low = ps.product.is_active && ps.product.reorder_level > 0 && ps.available <= ps.product.reorder_level;
    }
    return [...map.values()];
  }, [products.data, stock.data, locationIds, category]);

  return {
    data,
    isLoading: products.isLoading || stock.isLoading,
    error: products.error ?? stock.error,
    refetch: () => {
      void products.refetch();
      void stock.refetch();
    },
  };
}
