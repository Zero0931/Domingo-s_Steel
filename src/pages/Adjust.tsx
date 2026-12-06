import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useProducts, useRpc, useStockLevels } from '@/lib/queries';
import { useDefaultLocation, useScope } from '@/lib/scope';
import { isWholeUnit, num, qty, UNIT_LABEL } from '@/lib/format';
import { useToast } from '@/components/Toast';
import { ProductPicker } from '@/components/ItemsEditor';
import { Field, PageHeader } from '@/components/ui';

const REASONS = ['Physical count', 'Damaged', 'Lost / missing', 'Found', 'Data entry fix'];

/** Physical count: set the system qty to what is actually on the shelf. */
export default function AdjustPage() {
  const [params] = useSearchParams();
  const toast = useToast();
  const scope = useScope();
  const products = useProducts();
  const stock = useStockLevels();
  const rpc = useRpc<Record<string, unknown>, number>('adjust_stock');
  const [location, setLocation] = useDefaultLocation('store');
  const [productId, setProductId] = useState(params.get('product') ?? '');
  const [counted, setCounted] = useState('');
  const [reason, setReason] = useState(REASONS[0]);
  const [detail, setDetail] = useState('');
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');

  const product = products.data?.find((p) => p.id === productId) ?? null;
  const level = stock.data?.find((s) => s.product_id === productId && s.location_id === location);
  const system = level?.on_hand ?? 0;
  const delta = counted === '' ? null : Number(counted) - system;

  const availAt = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of stock.data ?? []) if (s.location_id === location) m.set(s.product_id, s.on_hand);
    return m;
  }, [stock.data, location]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (rpc.isPending) return;
    const n = Number(counted);
    if (!product) return setError('Pick a product');
    if (counted === '' || !Number.isFinite(n) || n < 0) return setError('Enter the counted quantity');
    if (isWholeUnit(product.unit) && !Number.isInteger(n)) return setError(`Whole ${UNIT_LABEL[product.unit]} only`);
    if (delta === 0) return setError('Count matches the system');
    setError('');
    rpc.mutate(
      {
        p_location_id: location,
        p_product_id: product.id,
        p_counted_qty: n,
        p_reason: [reason, detail.trim()].filter(Boolean).join(': '),
      },
      {
        onSuccess: (d) => {
          toast.success(`Adjusted ${Number(d) > 0 ? '+' : ''}${num(Number(d))} ${UNIT_LABEL[product.unit]}`);
          setCounted('');
          setDetail('');
        },
        onError: (err) => toast.error(err),
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader title="Stock count" back="/" />
      <section className="card mx-auto max-w-xl space-y-3 p-4">
        <Field label="Location">
          {(id) => (
            <select id={id} className="input" value={location} onChange={(e) => setLocation(e.target.value)}>
              {scope.writableLocations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div>
          <span className="label">Product</span>
          <button type="button" className="input text-left" onClick={() => setPicking(true)}>
            {product ? (
              <span className="block min-w-0">
                <span className="block truncate font-semibold">{product.name}</span>
                <span className="block truncate text-xs text-steel-500">{product.sku}</span>
              </span>
            ) : (
              <span className="text-steel-400">Select product</span>
            )}
          </button>
        </div>
        {product && (
          <div className="grid animate-fade-in grid-cols-2 gap-3">
            <div className="rounded-lg bg-steel-50 p-3">
              <div className="label">System</div>
              <div className="truncate text-xl font-extrabold">{qty(system, product.unit)}</div>
            </div>
            <div className="rounded-lg bg-steel-50 p-3">
              <div className="label">Difference</div>
              <div className={`truncate text-xl font-extrabold ${delta === null || delta === 0 ? '' : delta > 0 ? 'text-green-700' : 'text-brand-700'}`}>
                {delta === null || !Number.isFinite(delta) ? '—' : `${delta > 0 ? '+' : ''}${num(delta)}`}
              </div>
            </div>
          </div>
        )}
        <Field label="Counted">
          {(id) => <input id={id} className="input" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value.replace(/[^0-9.]/g, ''))} />}
        </Field>
        <Field label="Reason">
          {(id) => (
            <select id={id} className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
              {REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Details">
          {(id) => <input id={id} className="input" value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={300} />}
        </Field>
        {error && (
          <p className="text-sm font-medium text-red-600" role="alert">
            {error}
          </p>
        )}
        <button className="btn-primary w-full" disabled={rpc.isPending || !location}>
          {rpc.isPending ? 'Saving…' : 'Save count'}
        </button>
      </section>
      <ProductPicker
        open={picking}
        onClose={() => setPicking(false)}
        products={products.data ?? []}
        availAt={availAt}
        onPick={(p) => {
          setProductId(p.id);
          setPicking(false);
        }}
      />
    </form>
  );
}
