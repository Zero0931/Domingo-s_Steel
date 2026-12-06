import { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { Modal, CategoryBadge } from './ui';
import { useProducts, useStockLevels } from '@/lib/queries';
import { isWholeUnit, num, peso, qty as fmtQty, UNIT_LABEL } from '@/lib/format';
import type { Category, LineItem, Product } from '@/types/db';

let keySeq = 0;
export const newLine = (): LineItem => ({ key: `l${++keySeq}`, product_id: '', qty: '' });

/** Validates lines; returns error per line key, or null when OK. */
export function validateLines(lines: LineItem[], products: Product[] | undefined, opts: { requirePrice?: boolean } = {}) {
  const errors: Record<string, string> = {};
  const byId = new Map((products ?? []).map((p) => [p.id, p]));
  const filled = lines.filter((l) => l.product_id || l.qty);
  if (filled.length === 0) return { _form: 'Add at least one item' } as Record<string, string>;
  for (const l of filled) {
    const p = byId.get(l.product_id);
    const q = Number(l.qty);
    if (!p) errors[l.key] = 'Pick a product';
    else if (!l.qty || !Number.isFinite(q) || q <= 0) errors[l.key] = 'Enter a quantity';
    else if (isWholeUnit(p.unit) && !Number.isInteger(q)) errors[l.key] = `Whole ${UNIT_LABEL[p.unit]} only`;
    else if (q > 1_000_000) errors[l.key] = 'Too large';
    else if (opts.requirePrice && l.unit_price !== undefined && l.unit_price !== '' && !(Number(l.unit_price) >= 0)) errors[l.key] = 'Invalid price';
  }
  return Object.keys(errors).length ? errors : null;
}

export const linesToPayload = (lines: LineItem[], withPrice = false) =>
  lines
    .filter((l) => l.product_id && l.qty)
    .map((l) => ({
      product_id: l.product_id,
      qty: Number(l.qty),
      ...(withPrice && l.unit_price !== undefined && l.unit_price !== '' ? { unit_price: Number(l.unit_price) } : {}),
    }));

interface Props {
  lines: LineItem[];
  onChange: (lines: LineItem[]) => void;
  /** Show available qty at this location. */
  locationId?: string;
  categories?: Category[];
  withPrice?: boolean;
  errors?: Record<string, string> | null;
}

export function ItemsEditor({ lines, onChange, locationId, categories, withPrice, errors }: Props) {
  const products = useProducts();
  const stock = useStockLevels();
  const [pickFor, setPickFor] = useState<string | null>(null);

  const byId = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p])), [products.data]);
  const availAt = useMemo(() => {
    const m = new Map<string, number>();
    if (!locationId) return m;
    for (const s of stock.data ?? []) if (s.location_id === locationId) m.set(s.product_id, s.on_hand - s.reserved);
    return m;
  }, [stock.data, locationId]);

  const update = (key: string, patch: Partial<LineItem>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: string) => onChange(lines.length > 1 ? lines.filter((l) => l.key !== key) : [newLine()]);

  return (
    <div className="space-y-2">
      {lines.map((l, idx) => {
        const p = byId.get(l.product_id);
        const avail = p && locationId ? availAt.get(p.id) ?? 0 : null;
        const err = errors?.[l.key];
        return (
          <div key={l.key} className={`rounded-lg border p-3 ${err ? 'border-red-300 bg-red-50/40' : 'border-steel-200 bg-steel-50/50'}`}>
            <div className="flex items-start">
              <button
                type="button"
                className="input min-w-0 flex-1 text-left"
                onClick={() => setPickFor(l.key)}
                aria-label={`Item ${idx + 1} product`}
              >
                {p ? (
                  <span className="block min-w-0">
                    <span className="block truncate font-semibold">{p.name}</span>
                    <span className="block truncate text-xs text-steel-500">
                      {p.sku}
                      {avail !== null && ` · ${fmtQty(avail, p.unit)} available`}
                    </span>
                  </span>
                ) : (
                  <span className="text-steel-400">Select product</span>
                )}
              </button>
              <button type="button" className="ml-2 flex h-11 w-11 flex-none items-center justify-center rounded-lg text-steel-500 hover:bg-steel-100 hover:text-red-600" onClick={() => remove(l.key)} aria-label="Remove item">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <div className={`mt-2 grid gap-2 ${withPrice ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <div className="min-w-0">
                <label className="sr-only" htmlFor={`${l.key}-q`}>Quantity</label>
                <div className="flex items-center">
                  <input
                    id={`${l.key}-q`}
                    className="input"
                    inputMode="decimal"
                    placeholder="Qty"
                    value={l.qty}
                    aria-invalid={Boolean(err)}
                    onChange={(e) => update(l.key, { qty: e.target.value.replace(/[^0-9.]/g, '') })}
                  />
                  <span className="ml-2 w-14 flex-none truncate text-sm text-steel-500">{p ? UNIT_LABEL[p.unit] : ''}</span>
                </div>
              </div>
              {withPrice && (
                <div className="min-w-0">
                  <label className="sr-only" htmlFor={`${l.key}-p`}>Unit price</label>
                  <input
                    id={`${l.key}-p`}
                    className="input"
                    inputMode="decimal"
                    placeholder={p ? `₱${num(p.price)}` : 'Price'}
                    value={l.unit_price ?? ''}
                    onChange={(e) => update(l.key, { unit_price: e.target.value.replace(/[^0-9.]/g, '') })}
                  />
                </div>
              )}
            </div>
            {err && <p className="mt-1 text-xs font-medium text-red-600">{err}</p>}
          </div>
        );
      })}
      {errors?._form && <p className="text-sm font-medium text-red-600">{errors._form}</p>}
      <button type="button" className="btn-secondary w-full" onClick={() => onChange([...lines, newLine()])}>
        <Plus className="h-4 w-4" aria-hidden />
        <span>Add item</span>
      </button>

      <ProductPicker
        open={pickFor !== null}
        onClose={() => setPickFor(null)}
        products={products.data ?? []}
        categories={categories}
        availAt={locationId ? availAt : undefined}
        onPick={(p) => {
          if (pickFor) update(pickFor, { product_id: p.id });
          setPickFor(null);
        }}
      />
    </div>
  );
}

export function ProductPicker({
  open,
  onClose,
  products,
  categories,
  availAt,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  products: Product[];
  categories?: Category[];
  availAt?: Map<string, number>;
  onPick: (p: Product) => void;
}) {
  const [q, setQ] = useState('');
  // Start every opening with an empty search.
  useEffect(() => {
    if (open) setQ('');
  }, [open]);
  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return products
      .filter((p) => p.is_active && (!categories || categories.includes(p.category)))
      .filter((p) => !term || `${p.sku} ${p.name} ${p.finish ?? ''} ${p.subtype ?? ''}`.toLowerCase().includes(term))
      .slice(0, 100);
  }, [products, categories, q]);

  return (
    <Modal open={open} onClose={onClose} title="Select product">
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-3 h-5 w-5 text-steel-400" aria-hidden />
        <input className="input pl-10" placeholder="Search SKU or name" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </div>
      <ul className="-mx-2 divide-y divide-steel-100">
        {list.map((p) => (
          <li key={p.id}>
            <button type="button" className="flex w-full items-center rounded-lg px-2 py-3 text-left hover:bg-steel-50" onClick={() => onPick(p)}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{p.name}</span>
                <span className="block truncate text-xs text-steel-500">
                  {p.sku} · {peso(p.price)}
                </span>
              </span>
              <span className="ml-2 flex flex-none flex-col items-end">
                <CategoryBadge c={p.category} />
                {availAt && <span className="mt-1 text-xs text-steel-600">{fmtQty(availAt.get(p.id) ?? 0, p.unit)}</span>}
              </span>
            </button>
          </li>
        ))}
        {list.length === 0 && <li className="px-2 py-6 text-center text-sm text-steel-500">No match</li>}
      </ul>
    </Modal>
  );
}
