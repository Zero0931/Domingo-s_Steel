import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, ChevronRight } from 'lucide-react';
import { useMovements, useOrders, useProductStock, useTransfers } from '@/lib/queries';
import { useScope } from '@/lib/scope';
import { CATEGORIES, CATEGORY_LABEL, docNo, fmtDateTime, MOVEMENT_LABEL, ORDER_STATUS_LABEL, peso, pesoShort, qty, startOfToday } from '@/lib/format';
import { CategoryBadge, ErrorState, PageHeader, Skeleton, StatTile } from '@/components/ui';
import type { Category, OrderStatus } from '@/types/db';

const OPEN: OrderStatus[] = ['pending', 'confirmed', 'preparing', 'ready'];
const CAT_BAR: Record<Category, string> = { pvc: 'bg-cat-pvc', roll: 'bg-cat-roll', roofing: 'bg-cat-roofing' };

export function DashboardPage() {
  const scope = useScope();
  const stock = useProductStock(scope.locationIds);
  const today = useMemo(() => startOfToday(), []);
  const todayMoves = useMovements({ locationIds: scope.locationIds ?? undefined, since: today, limit: 1000 });
  const recent = useMovements({ locationIds: scope.locationIds ?? undefined, limit: 8 });
  const orders = useOrders({ statuses: OPEN, locationIds: scope.locationIds ?? undefined });
  const transfers = useTransfers({ statuses: ['in_transit'] });

  const totals = useMemo(() => {
    const rows = stock.data ?? [];
    const byCat = Object.fromEntries(CATEGORIES.map((c) => [c, { value: 0, items: 0, low: 0 }])) as Record<Category, { value: number; items: number; low: number }>;
    let value = 0;
    for (const r of rows) {
      const v = r.onHand * r.product.price;
      value += v;
      byCat[r.product.category].value += v;
      if (r.onHand > 0) byCat[r.product.category].items += 1;
      if (r.low) byCat[r.product.category].low += 1;
    }
    const low = rows.filter((r) => r.low).sort((a, b) => a.available - b.available);
    // Stock value per location
    const byLoc = new Map<string, number>();
    for (const r of rows) for (const [loc, l] of Object.entries(r.byLocation)) byLoc.set(loc, (byLoc.get(loc) ?? 0) + l.on_hand * r.product.price);
    const locs = scope.locations.map((l) => ({ id: l.id, name: l.name, value: byLoc.get(l.id) ?? 0 })).sort((a, b) => b.value - a.value);
    return { value, byCat, low, locs };
  }, [stock.data, scope.locations]);

  const flow = useMemo(() => {
    let inV = 0, outV = 0, inN = 0, outN = 0;
    for (const m of todayMoves.data ?? []) {
      // Internal moves (transfers, roll→roofing) are not business in/out.
      if (m.type.startsWith('transfer_') || m.type.startsWith('production_')) continue;
      const v = Math.abs(m.qty) * (m.product?.price ?? 0);
      if (m.qty > 0) { inV += v; inN++; } else { outV += v; outN++; }
    }
    return { inV, outV, inN, outN };
  }, [todayMoves.data]);

  const visibleTransfers = useMemo(() => {
    const ids = scope.locationIds ? new Set(scope.locationIds) : null;
    return (transfers.data ?? []).filter((t) => !ids || ids.has(t.from_location_id) || ids.has(t.to_location_id));
  }, [transfers.data, scope.locationIds]);

  const orderCounts = useMemo(() => {
    const c: Partial<Record<OrderStatus, number>> = {};
    for (const o of orders.data ?? []) c[o.status] = (c[o.status] ?? 0) + 1;
    return c;
  }, [orders.data]);

  if (stock.error && !stock.data) return <ErrorState error={stock.error} onRetry={stock.refetch} />;
  const loading = !stock.data;
  const maxCat = Math.max(1, ...CATEGORIES.map((c) => totals.byCat[c].value));
  const maxLoc = Math.max(1, ...totals.locs.map((l) => l.value));

  return (
    <div>
      <PageHeader title="Overview" />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {loading ? (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[88px] rounded-xl" />)
        ) : (
          <>
            <StatTile label="Stock value" value={pesoShort(totals.value)} sub="at selling price" />
            <StatTile label="Low stock" value={totals.low.length} tone={totals.low.length ? 'warn' : 'good'} sub="items" to="/stock?low=1" />
            <StatTile label="Open orders" value={orders.data?.length ?? '—'} to="/orders" />
            <StatTile label="In transit" value={visibleTransfers.length} sub="transfers" to="/transfers" />
          </>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="card min-w-0 p-4">
          <div className="flex items-center text-xs font-semibold uppercase tracking-wide text-green-700">
            <ArrowDownLeft className="mr-1 h-4 w-4 flex-none" aria-hidden />
            <span className="truncate">In today</span>
          </div>
          <div className="mt-1 truncate text-xl font-extrabold">{todayMoves.data ? pesoShort(flow.inV) : '…'}</div>
          <div className="truncate text-xs text-steel-500">{flow.inN} movements</div>
        </div>
        <div className="card min-w-0 p-4">
          <div className="flex items-center text-xs font-semibold uppercase tracking-wide text-brand-700">
            <ArrowUpRight className="mr-1 h-4 w-4 flex-none" aria-hidden />
            <span className="truncate">Out today</span>
          </div>
          <div className="mt-1 truncate text-xl font-extrabold">{todayMoves.data ? pesoShort(flow.outV) : '…'}</div>
          <div className="truncate text-xs text-steel-500">{flow.outN} movements</div>
        </div>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-3 font-bold">By category</h2>
          <div className="space-y-3">
            {CATEGORIES.map((c) => (
              <Link key={c} to={`/stock?cat=${c}`} className="block rounded-lg p-1 hover:bg-steel-50">
                <div className="flex items-center justify-between text-sm">
                  <span className="min-w-0 truncate font-semibold">{CATEGORY_LABEL[c]}</span>
                  <span className="ml-2 flex-none font-semibold">{loading ? '…' : pesoShort(totals.byCat[c].value)}</span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-steel-100">
                  <div
                    className={`h-full origin-left rounded-full ${CAT_BAR[c]} transition-transform duration-500 ease-out`}
                    style={{ transform: `scaleX(${loading ? 0 : totals.byCat[c].value / maxCat})` }}
                  />
                </div>
                <div className="mt-1 truncate text-xs text-steel-500">
                  {totals.byCat[c].items} in stock{totals.byCat[c].low ? ` · ${totals.byCat[c].low} low` : ''}
                </div>
              </Link>
            ))}
          </div>
        </section>

        <section className="card p-4">
          <h2 className="mb-3 font-bold">By location</h2>
          <div className="space-y-3">
            {totals.locs.map((l) => (
              <Link key={l.id} to={`/stock?loc=${l.id}`} className="block rounded-lg p-1 hover:bg-steel-50">
                <div className="flex items-center justify-between text-sm">
                  <span className="min-w-0 truncate font-semibold">{l.name}</span>
                  <span className="ml-2 flex-none font-semibold">{pesoShort(l.value)}</span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-steel-100">
                  <div className="h-full origin-left rounded-full bg-steel-700 transition-transform duration-500 ease-out" style={{ transform: `scaleX(${l.value / maxLoc})` }} />
                </div>
              </Link>
            ))}
            {loading && <Skeleton className="h-24" />}
          </div>
        </section>

        <section className="card p-4">
          <SectionHead title="Low stock" to="/stock?low=1" />
          {loading ? (
            <Skeleton className="h-24" />
          ) : totals.low.length === 0 ? (
            <p className="py-4 text-center text-sm text-steel-500">All good</p>
          ) : (
            <ul className="divide-y divide-steel-100">
              {totals.low.slice(0, 6).map((r) => (
                <li key={r.product.id}>
                  <Link to={`/stock/${r.product.id}`} className="flex items-center py-2 hover:bg-steel-50">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{r.product.name}</span>
                      <span className="block truncate text-xs text-steel-500">Reorder at {qty(r.product.reorder_level, r.product.unit)}</span>
                    </span>
                    <span className="ml-2 flex-none text-sm font-bold text-brand-700">{qty(r.available, r.product.unit)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-4">
          <SectionHead title="Orders" to="/orders" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {OPEN.map((s) => (
              <Link key={s} to={`/orders?status=${s}`} className="min-w-0 rounded-lg bg-steel-50 p-3 text-center hover:bg-steel-100">
                <div className="text-xl font-extrabold">{orders.data ? orderCounts[s] ?? 0 : '…'}</div>
                <div className="truncate text-xs font-semibold text-steel-600">{ORDER_STATUS_LABEL[s]}</div>
              </Link>
            ))}
          </div>
          {visibleTransfers.length > 0 && (
            <div className="mt-4">
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-steel-500">In transit</div>
              <ul className="divide-y divide-steel-100">
                {visibleTransfers.slice(0, 4).map((t) => (
                  <li key={t.id} className="flex items-center py-2 text-sm">
                    <span className="mr-2 flex-none font-mono text-xs text-steel-500">{docNo('TR', t.transfer_no)}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {scope.locationName(t.from_location_id)} → {scope.locationName(t.to_location_id)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      <section className="card mt-3 p-4">
        <SectionHead title="Latest movements" to="/moves" />
        {recent.error && !recent.data ? (
          <ErrorState error={recent.error} onRetry={() => void recent.refetch()} />
        ) : !recent.data ? (
          <Skeleton className="h-32" />
        ) : recent.data.length === 0 ? (
          <p className="py-4 text-center text-sm text-steel-500">No movements yet</p>
        ) : (
          <ul className="divide-y divide-steel-100">
            {recent.data.map((m) => (
              <li key={m.id} className="flex items-center py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{m.product?.name}</span>
                  <span className="block truncate text-xs text-steel-500">
                    {MOVEMENT_LABEL[m.type]} · {m.location?.name} · {fmtDateTime(m.created_at)}
                  </span>
                </span>
                <span className="ml-2 flex flex-none flex-col items-end">
                  <span className={`text-sm font-bold ${m.qty > 0 ? 'text-green-700' : 'text-brand-700'}`}>
                    {m.qty > 0 ? '+' : '−'}
                    {qty(Math.abs(m.qty), m.product?.unit)}
                  </span>
                  {m.product && <CategoryBadge c={m.product.category} />}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="mt-3 text-center text-xs text-steel-400">Total {peso(totals.value)}</p>
    </div>
  );
}

function SectionHead({ title, to }: { title: string; to: string }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <h2 className="font-bold">{title}</h2>
      <Link to={to} className="flex items-center text-sm font-semibold text-brand-700">
        All
        <ChevronRight className="h-4 w-4" aria-hidden />
      </Link>
    </div>
  );
}
