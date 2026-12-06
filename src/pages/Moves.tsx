import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { fetchMovements, useMovements, useProfiles } from '@/lib/queries';
import { useScope } from '@/lib/scope';
import { CATEGORY_LABEL, fmtDateTime, MOVEMENT_LABEL, num, UNIT_LABEL } from '@/lib/format';
import { downloadCsv, toCsv } from '@/lib/csv';
import { useToast } from '@/components/Toast';
import { PageHeader, QueryState } from '@/components/ui';
import type { MovementType } from '@/types/db';

const RANGES = { today: 'Today', '7d': '7 days', '30d': '30 days', all: 'All time' } as const;
type Range = keyof typeof RANGES;

const sinceFor = (r: Range) => {
  if (r === 'all') return undefined;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (r === '7d') d.setDate(d.getDate() - 6);
  if (r === '30d') d.setDate(d.getDate() - 29);
  return d.toISOString();
};

export default function MovesPage() {
  const [params, setParams] = useSearchParams();
  const scope = useScope();
  const profiles = useProfiles();
  const toast = useToast();
  const range = (params.get('range') as Range) || '7d';
  const type = (params.get('type') as MovementType) || '';
  const loc = params.get('loc') || '';
  const [limit, setLimit] = useState(100);
  const [exporting, setExporting] = useState(false);

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
    setLimit(100);
  };

  const filter = useMemo(
    () => ({ since: sinceFor(range), type, locationIds: loc ? [loc] : scope.locationIds ?? undefined, limit }),
    [range, type, loc, scope.locationIds, limit],
  );
  const moves = useMovements(filter);
  const who = (id: string | null) => (id ? profiles.data?.find((p) => p.id === id)?.full_name || '—' : 'System');

  const exportCsv = async () => {
    setExporting(true);
    try {
      const rows = await fetchMovements({ ...filter, limit: 10000 });
      downloadCsv(
        `movements-${new Date().toISOString().slice(0, 10)}.csv`,
        toCsv(
          ['Date', 'Type', 'SKU', 'Product', 'Category', 'Location', 'Qty', 'Unit', 'Balance after', 'Note', 'By'],
          rows.map((m) => [
            new Date(m.created_at).toLocaleString('en-PH'), MOVEMENT_LABEL[m.type], m.product?.sku, m.product?.name,
            m.product ? CATEGORY_LABEL[m.product.category] : '', m.location?.name, m.qty,
            m.product ? UNIT_LABEL[m.product.unit] : '', m.balance_after, m.note, who(m.created_by),
          ]),
        ),
      );
    } catch (e) {
      toast.error(e);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Movements"
        actions={
          <button className="btn-secondary btn-sm" onClick={() => void exportCsv()} disabled={exporting || !moves.data?.length}>
            <Download className="h-4 w-4" aria-hidden />
            <span>{exporting ? 'Exporting…' : 'CSV'}</span>
          </button>
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <select className="input" value={range} onChange={(e) => set('range', e.target.value === '7d' ? '' : e.target.value)} aria-label="Date range">
          {Object.entries(RANGES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select className="input" value={type} onChange={(e) => set('type', e.target.value)} aria-label="Type">
          <option value="">All types</option>
          {Object.entries(MOVEMENT_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select className="input" value={loc} onChange={(e) => set('loc', e.target.value)} aria-label="Location">
          <option value="">All locations</option>
          {scope.locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>

      <QueryState q={moves} empty={{ when: (d) => d.length === 0, title: 'No movements' }}>
        {(list) => (
          <>
            <ul className="card divide-y divide-steel-100">
              {list.map((m) => (
                <li key={m.id}>
                  <Link to={`/stock/${m.product_id}`} className="flex items-center px-3 py-3 hover:bg-steel-50 sm:px-4">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{m.product?.name}</span>
                      <span className="block truncate text-xs text-steel-500">
                        {MOVEMENT_LABEL[m.type]} · {m.location?.name} · {who(m.created_by)}
                      </span>
                      <span className="block truncate text-xs text-steel-400">
                        {fmtDateTime(m.created_at)}
                        {m.note ? ` · ${m.note}` : ''}
                      </span>
                    </span>
                    <span className="ml-2 flex-none text-right">
                      <span className={`block font-bold ${m.qty > 0 ? 'text-green-700' : 'text-brand-700'}`}>
                        {m.qty > 0 ? '+' : '−'}
                        {num(Math.abs(m.qty))}
                      </span>
                      <span className="block text-xs text-steel-500">{m.product ? UNIT_LABEL[m.product.unit] : ''}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {list.length >= limit && (
              <button className="btn-secondary mt-3 w-full" onClick={() => setLimit((l) => l + 100)} disabled={moves.isFetching}>
                {moves.isFetching ? 'Loading…' : 'Load more'}
              </button>
            )}
          </>
        )}
      </QueryState>
    </div>
  );
}
