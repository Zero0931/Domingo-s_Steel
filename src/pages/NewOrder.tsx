import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { useProducts, useRpc } from '@/lib/queries';
import { useDefaultLocation, useScope } from '@/lib/scope';
import { peso } from '@/lib/format';
import { useToast } from '@/components/Toast';
import { ItemsEditor, linesToPayload, newLine, validateLines } from '@/components/ItemsEditor';
import { Field, PageHeader } from '@/components/ui';
import type { LineItem } from '@/types/db';

const schema = z
  .object({
    location: z.string().min(1, 'Pick a location'),
    customer: z.string().trim().min(1, 'Required').max(120),
    phone: z.string().trim().max(40).regex(/^[0-9+\-() ]*$/, 'Numbers only'),
    fulfilment: z.enum(['pickup', 'delivery']),
    address: z.string().trim().max(500),
    date: z.string(),
  })
  .refine((v) => v.fulfilment === 'pickup' || v.address.length > 0, { path: ['address'], message: 'Required for delivery' });

export default function NewOrderPage() {
  const nav = useNavigate();
  const toast = useToast();
  const scope = useScope();
  const products = useProducts();
  const rpc = useRpc<Record<string, unknown>, string>('create_order');

  const [location, setLocation] = useDefaultLocation('store');
  const [form, setForm] = useState({
    customer: '',
    phone: '',
    fulfilment: 'pickup' as 'pickup' | 'delivery',
    address: '',
    date: '',
    note: '',
  });
  const [lines, setLines] = useState<LineItem[]>([newLine()]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lineErrors, setLineErrors] = useState<Record<string, string> | null>(null);

  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const values = { ...form, location };

  const total = useMemo(() => {
    const byId = new Map((products.data ?? []).map((p) => [p.id, p]));
    return lines.reduce((sum, l) => {
      const p = byId.get(l.product_id);
      const price = l.unit_price ? Number(l.unit_price) : p?.price ?? 0;
      return sum + (Number(l.qty) || 0) * (Number.isFinite(price) ? price : 0);
    }, 0);
  }, [lines, products.data]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (rpc.isPending) return;
    const parsed = schema.safeParse(values);
    const le = validateLines(lines, products.data, { requirePrice: true });
    setLineErrors(le);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    if (le) return;
    rpc.mutate(
      {
        p_location_id: location,
        p_customer_name: form.customer.trim(),
        p_items: linesToPayload(lines, true),
        p_customer_phone: form.phone.trim() || null,
        p_fulfilment: form.fulfilment,
        p_delivery_address: form.fulfilment === 'delivery' ? form.address.trim() : null,
        p_delivery_date: form.date || null,
        p_note: form.note.trim() || null,
      },
      {
        onSuccess: (id) => {
          toast.success('Order created');
          nav(`/orders/${id}`, { replace: true });
        },
        onError: (err) => toast.error(err),
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader title="New order" back="/orders" />
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="card space-y-3 p-4">
          <Field label="Customer" error={errors.customer}>
            {(id) => <input id={id} className="input" value={form.customer} onChange={(e) => set('customer', e.target.value)} aria-invalid={!!errors.customer} maxLength={120} />}
          </Field>
          <Field label="Phone" error={errors.phone}>
            {(id) => <input id={id} className="input" inputMode="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} aria-invalid={!!errors.phone} maxLength={40} />}
          </Field>
          <Field label="Fulfil from" error={errors.location}>
            {(id) => (
              <select id={id} className="input" value={location} onChange={(e) => setLocation(e.target.value)} aria-invalid={!!errors.location}>
                {scope.writableLocations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Fulfilment">
            {(['pickup', 'delivery'] as const).map((f) => (
              <button
                type="button"
                key={f}
                role="radio"
                aria-checked={form.fulfilment === f}
                className={form.fulfilment === f ? 'btn-primary' : 'btn-secondary'}
                onClick={() => set('fulfilment', f)}
              >
                {f === 'pickup' ? 'Pick-up' : 'Delivery'}
              </button>
            ))}
          </div>
          {form.fulfilment === 'delivery' && (
            <div className="animate-fade-in space-y-3">
              <Field label="Address" error={errors.address}>
                {(id) => <textarea id={id} className="input" rows={2} value={form.address} onChange={(e) => set('address', e.target.value)} aria-invalid={!!errors.address} maxLength={500} />}
              </Field>
              <Field label="Delivery date">
                {(id) => <input id={id} type="date" className="input" value={form.date} onChange={(e) => set('date', e.target.value)} />}
              </Field>
            </div>
          )}
          <Field label="Note">
            {(id) => <input id={id} className="input" value={form.note} onChange={(e) => set('note', e.target.value)} maxLength={500} />}
          </Field>
        </section>

        <section className="card p-4">
          <h2 className="label">Items</h2>
          <ItemsEditor lines={lines} onChange={setLines} locationId={location} withPrice errors={lineErrors} />
        </section>
      </div>

      <div className="sticky bottom-[72px] z-10 mt-3 md:bottom-0">
        <div className="card flex items-center p-3 shadow-lg">
          <div className="min-w-0 flex-1">
            <div className="text-xs text-steel-500">Total</div>
            <div className="truncate text-lg font-extrabold">{peso(total)}</div>
          </div>
          <button className="btn-primary ml-3 flex-none" disabled={rpc.isPending || !scope.writableLocations.length}>
            {rpc.isPending ? 'Saving…' : 'Create order'}
          </button>
        </div>
      </div>
    </form>
  );
}
