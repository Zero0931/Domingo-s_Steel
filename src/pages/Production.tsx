import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown } from 'lucide-react';
import { useProducts, useRpc, useStockLevels } from '@/lib/queries';
import { useDefaultLocation, useScope } from '@/lib/scope';
import { isWholeUnit, qty, UNIT_LABEL } from '@/lib/format';
import { useToast } from '@/components/Toast';
import { ProductPicker } from '@/components/ItemsEditor';
import { Field, PageHeader } from '@/components/ui';
import type { Product } from '@/types/db';

/** Roll (raw coil) → Roofing (finished). Consumes input, produces output, same location. */
export default function ProductionPage() {
  const nav = useNavigate();
  const toast = useToast();
  const scope = useScope();
  const products = useProducts();
  const stock = useStockLevels();
  const rpc = useRpc<Record<string, unknown>, string>('record_production');
  const [location, setLocation] = useDefaultLocation('yard');
  const [input, setInput] = useState<Product | null>(null);
  const [output, setOutput] = useState<Product | null>(null);
  const [inQty, setInQty] = useState('');
  const [outQty, setOutQty] = useState('');
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState<'in' | 'out' | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const availAt = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of stock.data ?? []) if (s.location_id === location) m.set(s.product_id, s.on_hand - s.reserved);
    return m;
  }, [stock.data, location]);

  const checkQty = (v: string, p: Product | null) => {
    const n = Number(v);
    if (!v || !Number.isFinite(n) || n <= 0) return 'Enter a quantity';
    if (p && isWholeUnit(p.unit) && !Number.isInteger(n)) return `Whole ${UNIT_LABEL[p.unit]} only`;
    return '';
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (rpc.isPending) return;
    const errs: Record<string, string> = {};
    if (!input) errs.input = 'Pick the roll used';
    if (!output) errs.output = 'Pick the roofing made';
    const qi = checkQty(inQty, input);
    const qo = checkQty(outQty, output);
    if (qi) errs.inQty = qi;
    if (qo) errs.outQty = qo;
    setErrors(errs);
    if (Object.keys(errs).length || !input || !output) return;
    rpc.mutate(
      {
        p_location_id: location,
        p_input_product_id: input.id,
        p_input_qty: Number(inQty),
        p_output_product_id: output.id,
        p_output_qty: Number(outQty),
        p_note: note.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success('Production recorded');
          nav('/moves');
        },
        onError: (err) => toast.error(err),
      },
    );
  };

  const PickButton = ({ p, onClick, invalid, placeholder }: { p: Product | null; onClick: () => void; invalid: boolean; placeholder: string }) => (
    <button type="button" className="input text-left" onClick={onClick} aria-invalid={invalid}>
      {p ? (
        <span className="block min-w-0">
          <span className="block truncate font-semibold">{p.name}</span>
          <span className="block truncate text-xs text-steel-500">
            {p.sku} · {qty(availAt.get(p.id) ?? 0, p.unit)} available
          </span>
        </span>
      ) : (
        <span className="text-steel-400">{placeholder}</span>
      )}
    </button>
  );

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader title="Roll → Roofing" back="/" />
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

        <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-3">
          <div className="label text-orange-800">Used</div>
          <PickButton p={input} onClick={() => setPicking('in')} invalid={!!errors.input} placeholder="Select roll" />
          {errors.input && <p className="mt-1 text-xs font-medium text-red-600">{errors.input}</p>}
          <div className="mt-2 flex items-center">
            <input className="input" inputMode="decimal" placeholder="Qty" value={inQty} onChange={(e) => setInQty(e.target.value.replace(/[^0-9.]/g, ''))} aria-label="Quantity used" aria-invalid={!!errors.inQty} />
            <span className="ml-2 w-14 flex-none truncate text-sm text-steel-500">{input ? UNIT_LABEL[input.unit] : ''}</span>
          </div>
          {errors.inQty && <p className="mt-1 text-xs font-medium text-red-600">{errors.inQty}</p>}
        </div>

        <div className="flex justify-center text-steel-400">
          <ArrowDown className="h-5 w-5" aria-hidden />
        </div>

        <div className="rounded-lg border border-green-200 bg-green-50/50 p-3">
          <div className="label text-green-800">Produced</div>
          <PickButton p={output} onClick={() => setPicking('out')} invalid={!!errors.output} placeholder="Select roofing" />
          {errors.output && <p className="mt-1 text-xs font-medium text-red-600">{errors.output}</p>}
          <div className="mt-2 flex items-center">
            <input className="input" inputMode="decimal" placeholder="Qty" value={outQty} onChange={(e) => setOutQty(e.target.value.replace(/[^0-9.]/g, ''))} aria-label="Quantity produced" aria-invalid={!!errors.outQty} />
            <span className="ml-2 w-14 flex-none truncate text-sm text-steel-500">{output ? UNIT_LABEL[output.unit] : ''}</span>
          </div>
          {errors.outQty && <p className="mt-1 text-xs font-medium text-red-600">{errors.outQty}</p>}
        </div>

        <Field label="Note">
          {(id) => <input id={id} className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Job / customer" />}
        </Field>
        <button className="btn-primary w-full" disabled={rpc.isPending || !location}>
          {rpc.isPending ? 'Saving…' : 'Record'}
        </button>
      </section>

      <ProductPicker
        open={picking !== null}
        onClose={() => setPicking(null)}
        products={products.data ?? []}
        categories={picking === 'in' ? ['roll'] : ['roofing']}
        availAt={availAt}
        onPick={(p) => {
          if (picking === 'in') setInput(p);
          else setOutput(p);
          setPicking(null);
        }}
      />
    </form>
  );
}
