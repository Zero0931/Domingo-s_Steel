import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown } from 'lucide-react';
import { useProducts, useRpc } from '@/lib/queries';
import { useDefaultLocation, useScope } from '@/lib/scope';
import { useToast } from '@/components/Toast';
import { ItemsEditor, linesToPayload, newLine, validateLines } from '@/components/ItemsEditor';
import { Field, PageHeader } from '@/components/ui';
import type { LineItem } from '@/types/db';

export default function NewTransferPage() {
  const nav = useNavigate();
  const toast = useToast();
  const scope = useScope();
  const products = useProducts();
  const rpc = useRpc<Record<string, unknown>, string>('create_transfer');
  const [from, setFrom] = useDefaultLocation('warehouse');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<LineItem[]>([newLine()]);
  const [lineErrors, setLineErrors] = useState<Record<string, string> | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Destinations: any active location (other branches included), except source.
  const destinations = scope.allLocations.filter((l) => l.id !== from);
  const branchName = (id: string) => scope.branches.find((b) => b.id === id)?.name ?? '';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (rpc.isPending) return;
    const errs: Record<string, string> = {};
    if (!from) errs.from = 'Pick a source';
    if (!to) errs.to = 'Pick a destination';
    else if (to === from) errs.to = 'Must differ from source';
    const le = validateLines(lines, products.data);
    setErrors(errs);
    setLineErrors(le);
    if (Object.keys(errs).length || le) return;
    rpc.mutate(
      { p_from_location_id: from, p_to_location_id: to, p_items: linesToPayload(lines), p_note: note.trim() || null, p_ship: true },
      {
        onSuccess: () => {
          toast.success('Transfer shipped');
          nav('/transfers', { replace: true });
        },
        onError: (err) => toast.error(err),
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader title="New transfer" back="/transfers" />
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="card space-y-3 p-4">
          <Field label="From" error={errors.from}>
            {(id) => (
              <select id={id} className="input" value={from} onChange={(e) => setFrom(e.target.value)} aria-invalid={!!errors.from}>
                {scope.writableLocations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="flex justify-center text-steel-400">
            <ArrowDown className="h-5 w-5" aria-hidden />
          </div>
          <Field label="To" error={errors.to}>
            {(id) => (
              <select id={id} className="input" value={to} onChange={(e) => setTo(e.target.value)} aria-invalid={!!errors.to}>
                <option value="">Select…</option>
                {destinations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                    {scope.branches.length > 1 ? ` (${branchName(l.branch_id)})` : ''}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Note">
            {(id) => <input id={id} className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Truck / driver" />}
          </Field>
        </section>
        <section className="card p-4">
          <h2 className="label">Items</h2>
          <ItemsEditor lines={lines} onChange={setLines} locationId={from} errors={lineErrors} />
        </section>
      </div>
      <div className="mt-3">
        <button className="btn-primary w-full sm:w-auto" disabled={rpc.isPending || !scope.writableLocations.length}>
          {rpc.isPending ? 'Saving…' : 'Ship transfer'}
        </button>
      </div>
    </form>
  );
}
