import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowDownToLine, Scale } from 'lucide-react';
import { useMovements, useProducts, useStockLevels } from '@/lib/queries';
import { useScope } from '@/lib/scope';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, MOVEMENT_LABEL, num, peso, qty, size, UNIT_LABEL, UNIT_ONE } from '@/lib/format';
import { CategoryBadge, EmptyState, ErrorState, ListSkeleton, PageHeader, QueryState, StatTile } from '@/components/ui';

export default function ProductPage() {
  const { id = '' } = useParams();
  const { canWrite } = useAuth();
  const scope = useScope();
  const products = useProducts();
  const stock = useStockLevels();
  const moves = useMovements({ productId: id, locationIds: scope.locationIds ?? undefined, limit: 200 });

  const product = products.data?.find((p) => p.id === id);
  const levels = useMemo(() => {
    const allowed = scope.locationIds ? new Set(scope.locationIds) : null;
    return (stock.data ?? []).filter((s) => s.product_id === id && (!allowed || allowed.has(s.location_id)));
  }, [stock.data, id, scope.locationIds]);

  if (products.error && !products.data) return <ErrorState error={products.error} onRetry={() => void products.refetch()} />;
  if (!products.data) return <ListSkeleton />;
  if (!product) return <EmptyState title="Product not found" action={<Link to="/stock" className="btn-secondary">Back to stock</Link>} />;

  const onHand = levels.reduce((a, s) => a + s.on_hand, 0);
  const reserved = levels.reduce((a, s) => a + s.reserved, 0);

  return (
    <div>
      <PageHeader
        title={product.name}
        back="/stock"
        sub={[product.sku, product.finish, size(product)].filter(Boolean).join(' · ')}
        actions={
          canWrite && (
            <>
              <Link to={`/receive?product=${product.id}`} className="btn-secondary btn-sm">
                <ArrowDownToLine className="h-4 w-4" aria-hidden />
                <span>Receive</span>
              </Link>
              <Link to={`/adjust?product=${product.id}`} className="btn-secondary btn-sm">
                <Scale className="h-4 w-4" aria-hidden />
                <span>Count</span>
              </Link>
            </>
          )
        }
      />
      <div className="mb-3 flex flex-wrap items-center">
        <CategoryBadge c={product.category} />
        {product.subtype && <span className="chip ml-1 bg-steel-100 text-steel-700">{product.subtype}</span>}
        {product.gauge && <span className="chip ml-1 bg-steel-100 text-steel-700">{product.gauge}</span>}
        {product.is_sample && <span className="chip ml-1 bg-accent-300 text-steel-900">Sample</span>}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Available" value={num(onHand - reserved)} sub={UNIT_LABEL[product.unit]} />
        <StatTile label="On hand" value={num(onHand)} sub={UNIT_LABEL[product.unit]} />
        <StatTile label="Reserved" value={num(reserved)} sub="for orders" />
        <StatTile label="Price" value={peso(product.price)} sub={`per ${UNIT_ONE[product.unit]}`} />
      </div>

      <section className="card mt-3 p-4">
        <h2 className="mb-2 font-bold">Where it is</h2>
        {levels.filter((l) => l.on_hand > 0 || l.reserved > 0).length === 0 ? (
          <p className="py-2 text-sm text-steel-500">No stock</p>
        ) : (
          <ul className="divide-y divide-steel-100">
            {levels
              .filter((l) => l.on_hand > 0 || l.reserved > 0)
              .sort((a, b) => b.on_hand - a.on_hand)
              .map((l) => (
                <li key={l.location_id} className="flex items-center py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-semibold">{scope.locationName(l.location_id)}</span>
                  {l.reserved > 0 && <span className="chip mr-2 flex-none bg-blue-50 text-blue-800">{num(l.reserved)} res.</span>}
                  <span className="flex-none font-bold">{qty(l.on_hand, product.unit)}</span>
                </li>
              ))}
          </ul>
        )}
      </section>

      <section className="mt-3">
        <h2 className="mb-2 font-bold">History</h2>
        <QueryState q={moves} empty={{ when: (d) => d.length === 0, title: 'No movements yet' }}>
          {(list) => (
            <ul className="card divide-y divide-steel-100">
              {list.map((m) => (
                <li key={m.id} className="flex items-center px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {MOVEMENT_LABEL[m.type]} · {m.location?.name}
                    </span>
                    <span className="block truncate text-xs text-steel-500">
                      {fmtDateTime(m.created_at)}
                      {m.note ? ` · ${m.note}` : ''}
                    </span>
                  </span>
                  <span className="ml-2 flex-none text-right">
                    <span className={`block text-sm font-bold ${m.qty > 0 ? 'text-green-700' : 'text-brand-700'}`}>
                      {m.qty > 0 ? '+' : '−'}
                      {num(Math.abs(m.qty))}
                    </span>
                    {m.balance_after !== null && <span className="block text-xs text-steel-500">bal. {num(m.balance_after)}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </QueryState>
      </section>
    </div>
  );
}
