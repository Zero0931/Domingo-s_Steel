import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, Search } from 'lucide-react';
import { useProductStock } from '@/lib/queries';
import { useScope } from '@/lib/scope';
import { CATEGORY_LABEL, num, peso, qty, size, UNIT_LABEL } from '@/lib/format';
import { downloadCsv, toCsv } from '@/lib/csv';
import { CategoryBadge, PageHeader, QueryState, Tabs } from '@/components/ui';
import type { Category } from '@/types/db';

type CatTab = Category | 'all';

export default function StockPage() {
  const [params, setParams] = useSearchParams();
  const scope = useScope();
  const cat = (params.get('cat') as CatTab) || 'all';
  const loc = params.get('loc') || '';
  const low = params.get('low') === '1';
  const q = params.get('q') || '';

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const locIds = useMemo(() => (loc ? [loc] : scope.locationIds), [loc, scope.locationIds]);
  const stock = useProductStock(locIds, cat === 'all' ? '' : cat);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (stock.data ?? [])
      .filter((r) => r.product.is_active || r.onHand > 0)
      .filter((r) => !low || r.low)
      .filter((r) => !term || `${r.product.sku} ${r.product.name} ${r.product.finish ?? ''}`.toLowerCase().includes(term))
      .sort((a, b) => a.product.category.localeCompare(b.product.category) || a.product.name.localeCompare(b.product.name));
  }, [stock.data, low, q]);

  const exportCsv = () => {
    const locs = loc ? scope.allLocations.filter((l) => l.id === loc) : scope.locations;
    downloadCsv(
      `stock-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        ['SKU', 'Name', 'Category', 'Unit', 'On hand', 'Reserved', 'Available', 'Price', 'Value', ...locs.map((l) => l.name)],
        rows.map((r) => [
          r.product.sku, r.product.name, CATEGORY_LABEL[r.product.category], UNIT_LABEL[r.product.unit],
          r.onHand, r.reserved, r.available, r.product.price, (r.onHand * r.product.price).toFixed(2),
          ...locs.map((l) => r.byLocation[l.id]?.on_hand ?? 0),
        ]),
      ),
    );
  };

  return (
    <div>
      <PageHeader
        title="Stock"
        actions={
          <button className="btn-secondary btn-sm" onClick={exportCsv} disabled={!rows.length}>
            <Download className="h-4 w-4" aria-hidden />
            <span>CSV</span>
          </button>
        }
      />
      <Tabs<CatTab>
        value={cat}
        onChange={(v) => set('cat', v === 'all' ? '' : v)}
        options={[
          { value: 'all', label: 'All' },
          { value: 'pvc', label: 'PVC' },
          { value: 'roll', label: 'Roll' },
          { value: 'roofing', label: 'Roofing' },
        ]}
      />
      <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="relative sm:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-5 w-5 text-steel-400" aria-hidden />
          <input className="input pl-10" placeholder="Search" value={q} onChange={(e) => set('q', e.target.value)} aria-label="Search" />
        </div>
        <select className="input" value={loc} onChange={(e) => set('loc', e.target.value)} aria-label="Location">
          <option value="">All locations</option>
          {scope.locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <label className="flex min-h-[44px] cursor-pointer items-center rounded-lg border border-steel-300 bg-white px-3">
          <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={low} onChange={(e) => set('low', e.target.checked ? '1' : '')} />
          <span className="ml-2 text-sm font-semibold">Low stock only</span>
        </label>
      </div>

      <QueryState q={{ ...stock, data: stock.data ? rows : undefined }} empty={{ when: (d) => d.length === 0, title: 'No items' }}>
        {(list) => (
          <ul className="space-y-2">
            {list.map((r) => {
              const p = r.product;
              const locs = Object.entries(r.byLocation).filter(([, v]) => v.on_hand > 0);
              return (
                <li key={p.id}>
                  <Link to={`/stock/${p.id}`} className="card block p-3 transition-shadow duration-150 hover:shadow-md sm:p-4">
                    <div className="flex items-start">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center">
                          <span className="mr-2 min-w-0 truncate font-semibold">{p.name}</span>
                          <CategoryBadge c={p.category} />
                          {r.low && <span className="chip ml-1 bg-brand-50 text-brand-800">Low</span>}
                          {!p.is_active && <span className="chip ml-1 bg-steel-100 text-steel-600">Inactive</span>}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-steel-500">
                          {[p.sku, p.finish, size(p), peso(p.price)].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <div className="ml-3 flex-none text-right">
                        <div className={`text-lg font-extrabold leading-tight ${r.low ? 'text-brand-700' : ''}`}>{num(r.available)}</div>
                        <div className="text-xs text-steel-500">{UNIT_LABEL[p.unit]} avail.</div>
                      </div>
                    </div>
                    {(locs.length > 0 || r.reserved > 0) && (
                      <div className="mt-2 flex flex-wrap">
                        {r.reserved > 0 && <span className="chip mb-1 mr-1 bg-blue-50 text-blue-800">{qty(r.reserved, p.unit)} reserved</span>}
                        {locs.map(([id, v]) => (
                          <span key={id} className="chip mb-1 mr-1 bg-steel-100 text-steel-700">
                            <span className="truncate">{scope.locationName(id)}</span>
                            <span className="ml-1 font-bold">{num(v.on_hand)}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </QueryState>
    </div>
  );
}
