import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useProducts, useRpc } from '@/lib/queries';
import { useDefaultLocation, useScope } from '@/lib/scope';
import { useToast } from '@/components/Toast';
import { ItemsEditor, linesToPayload, newLine, validateLines } from '@/components/ItemsEditor';
import { Field, PageHeader } from '@/components/ui';
import type { LineItem } from '@/types/db';

export default function ReceivePage() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const toast = useToast();
  const scope = useScope();
  const products = useProducts();
  const rpc = useRpc<Record<string, unknown>, string>('receive_stock');
  const [location, setLocation] = useDefaultLocation('warehouse');
  const [supplier, setSupplier] = useState('');
  const [refNo, setRefNo] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<LineItem[]>(() => {
    const first = newLine();
    const pid = params.get('product');
    return [pid ? { ...first, product_id: pid } : first];
  });
  const [lineErrors, setLineErrors] = useState<Record<string, string> | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (rpc.isPending) return;
    const le = validateLines(lines, products.data);
    setLineErrors(le);
    if (le || !location) return;
    rpc.mutate(
      {
        p_location_id: location,
        p_items: linesToPayload(lines),
        p_supplier: supplier.trim() || null,
        p_ref_no: refNo.trim() || null,
        p_note: note.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success(`Received into ${scope.locationName(location)}`);
          setLines([newLine()]);
          setRefNo('');
          setNote('');
          nav('/moves?type=receive');
        },
        onError: (err) => toast.error(err),
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader title="Receive stock" back="/" />
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="card space-y-3 p-4">
          <Field label="Into">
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
          <Field label="Supplier">
            {(id) => <input id={id} className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)} maxLength={120} />}
          </Field>
          <Field label="DR / Invoice no.">
            {(id) => <input id={id} className="input" value={refNo} onChange={(e) => setRefNo(e.target.value)} maxLength={60} />}
          </Field>
          <Field label="Note">
            {(id) => <input id={id} className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />}
          </Field>
        </section>
        <section className="card p-4">
          <h2 className="label">Items</h2>
          <ItemsEditor lines={lines} onChange={setLines} locationId={location} errors={lineErrors} />
        </section>
      </div>
      <div className="mt-3">
        <button className="btn-primary w-full sm:w-auto" disabled={rpc.isPending || !location}>
          {rpc.isPending ? 'Saving…' : 'Receive'}
        </button>
      </div>
    </form>
  );
}
